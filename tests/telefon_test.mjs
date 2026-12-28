// Telefon bağlantısı: aynı anda çok kişi, kopma, çakışma, onay ve yetki. Gerçek sunucu (core/relay.py) çalıştırılır.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const req = createRequire(import.meta.url);
const vm = await import('node:vm');
globalThis.self = globalThis; globalThis.window = globalThis; globalThis.document = { addEventListener() {}, removeEventListener() {} };
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
vm.runInThisContext(readFileSync(new URL('../web/lib/nacl.min.js', import.meta.url), 'utf8').replace('"undefined"!=typeof module&&module.exports?module.exports:', ''));
globalThis.nacl.setPRNG((x, n) => crypto.getRandomValues(x.subarray(0, n)));
const { Doc } = await import('../web/js/sync/doc.js');
const { Link, token, seal, unseal, inviteLink, readInvite } = await import('../web/js/sync/client.js');
const P = await import('../web/js/sync/plan.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what, ms = 8000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error(`olmadı: ${what}`); await sleep(15); } };
const PORT = 18765, dir = mkdtempSync(`${tmpdir()}/relay-`);
const boot = async () => { const p = spawn('python3', ['core/relay.py', '--host', '127.0.0.1', '--port', PORT, '--data', dir], { stdio: ['ignore', 'ignore', 'pipe'] }); p.err = ''; p.stderr.on('data', (d) => { p.err += d; }); for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) return p; } catch { /* bekle */ } await sleep(60); } throw new Error(p.err); };
let srv = await boot();
const key = nacl.randomBytes(32), room = token(), owner = token(), invite = token(), url = `ws://127.0.0.1:${PORT}`;
const mk = (name, extra = {}) => { const store = new Map(), member = extra.member || token(9), log = [], doc = extra.doc || new Doc(member); const l = new Link({ doc, conf: { url, room, key, member, secret: token(), invite, ...extra.conf }, me: { name }, blobs: { get: async (i) => store.get(i), put: async (i, d) => store.set(i, d) }, on: { refused: (c) => log.push(c) } }); l.log = log; return l; };
const stop = (l) => l.stop();
try {
  // --- davet kodu
  const link = inviteLink({ url, room, key, invite, name: 'Deneme evi' }), inv = readInvite(link);
  assert.equal(inv.room, room); assert.deepEqual([...inv.key], [...key]); assert.equal(readInvite('https://ornek.com'), null);
  assert.equal(unseal(key, 'x', seal(key, 'y', 1)), null, 'tür karışmamalı');
  // --- sahip + onay
  const pc = mk('Bilgisayar', { conf: { owner } }).start(); await until(() => pc.state === 'on', 'sahip bağlandı'); assert.equal(pc.role, 'owner');
  const ali = mk('Ali').start(); await until(() => ali.state === 'pending', 'onay bekliyor');
  pc.push([pc.doc.set('meta/name', 'Ev')]); await sleep(150); assert.equal(ali.doc.get('meta/name'), null, 'onaysız cihaz veri görmemeli');
  await until(() => pc.members.some((m) => m.name === 'Ali' && m.role === 'pending'), 'bekleyen listesi');
  pc.member(ali.conf.member, 'editor'); await until(() => ali.state === 'on' && ali.doc.get('meta/name') === 'Ev', 'onay sonrası veri');
  pc.setApprove(false); await sleep(100);
  const veli = mk('Veli').start(), ayse = mk('Ayşe').start(); await until(() => veli.state === 'on' && ayse.state === 'on', 'onaysız katılım');
  const bad = mk('Yabancı', { conf: { invite: 'yanlis-davet-kodu' } }).start(); await until(() => bad.state === 'refused', 'yanlış davet'); assert.equal(bad.log[0], 'davet_gecersiz');
  // --- aynı anda ölçüm
  const E4 = () => [[1, 0], [0, 1], [-1, 0], [0, -1]].map((dir, i) => ({ dir, sketch: i % 2 ? 3 : 4, len: null }));
  const r = P.newRoom(ali.doc, { edges: E4(), origin: [0, 0], name: 'Salon' }); ali.push(r.ops);
  await until(() => [pc, veli, ayse].every((l) => P.docRoom(l.doc, r.id)), 'oda herkeste');
  const ed = P.docRoom(ali.doc, r.id).edges.map((e) => e.id);
  ali.push(P.writeMeasure(ali.doc, r.id, ed[0], 5.21)); veli.push(P.writeMeasure(veli.doc, r.id, ed[1], 3.48)); ayse.push(P.writeMeasure(ayse.doc, r.id, ed[0], 5.36));
  const same = () => { const s = (l) => JSON.stringify([...l.doc.m].sort(([a], [b]) => (a < b ? -1 : 1))); return [veli, ayse, ali].every((l) => s(l) === s(pc)); };
  await until(() => same() && P.docRoom(pc.doc, r.id).meas[0]?.all.length === 2, 'üç ölçü herkeste');
  let R = P.docRoom(pc.doc, r.id); assert.ok(R.meas[0].conflict, 'uyuşmazlık görünmeli'); assert.ok(R.sol.ok);
  pc.push(P.writeMeasure(pc.doc, r.id, ed[0], 5.21, 'onay', true)); await until(() => same(), 'çözüldü'); R = P.docRoom(ali.doc, r.id); assert.ok(!R.meas[0].conflict); assert.equal(R.edges[0].len, 5.21); assert.ok(Math.abs(R.area - 5.21 * 3.48) < 1e-6);
  // --- bağlantı koparken ölçüm, sunucu yeniden başlar
  srv.kill(); await until(() => ali.state !== 'on' && veli.state !== 'on', 'koptu');
  ali.push([ali.doc.set(`r/${r.id}/info`, { name: 'Büyük salon', kind: 'oda', h: 2.9, floor: 'f1' })]); veli.push([veli.doc.set(`r/${r.id}/o/k1`, { type: 'door', e: ed[2], pos: 0.4, width: 0.9 })]);
  assert.equal(ali.pending, 1); srv = await boot(); for (const l of [pc, ali, veli, ayse]) { l.tries = 0; l._open(); }
  await until(() => same() && !ali.pending && !veli.pending, 'kopma sonrası eşitlendi', 25000);
  R = P.docRoom(ayse.doc, r.id); assert.equal(R.name, 'Büyük salon'); assert.equal(R.open.length, 1);
  // --- yoğun kullanım: 3 kişi 300 değişiklik + rastgele kopmalar
  for (let i = 0; i < 100; i++) { for (const l of [ali, veli, ayse]) { l.push([l.doc.set(`p/f${i % 17}`, { n: i, by: l.me.name })]); if (Math.random() < 0.03) l.ws?.close(); } if (i % 5 === 0) await sleep(8); }
  for (const l of [ali, veli, ayse]) l.tries = 0;
  await until(() => same() && [ali, veli, ayse].every((l) => !l.pending), 'yoğun kullanım eşit', 30000);
  // --- fotoğraf
  const pic = `data:image/jpeg;base64,${'A'.repeat(900000)}`; await ali.addBlob('foto1', pic); await until(() => !ali.pending, 'foto gönderildi'); assert.equal(await veli.blob('foto1'), pic);
  // --- yalnız izleme ve çıkarma
  pc.member(veli.conf.member, 'viewer'); await until(() => veli.role === 'viewer', 'izleyici'); veli.push([veli.doc.set('meta/name', 'Bozuldu')]); await until(() => veli.log.includes('yalniz_izleme'), 'yazma reddedildi'); assert.equal(pc.doc.get('meta/name'), 'Ev');
  pc.member(ayse.conf.member, 'removed'); await until(() => ayse.state === 'refused', 'çıkarıldı'); const yeni = token(); pc.setInvite(yeni); await sleep(100);
  const eski = mk('Eski kod').start(); await until(() => eski.state === 'refused', 'eski QR geçersiz'); ali.member(pc.conf.member, 'removed'); await until(() => ali.log.includes('yetki_yok'), 'yetki');
  // --- sunucuda okunur içerik kalmamalı
  const raw = ['telefon.db', 'telefon.db-wal'].map((f) => { try { return readFileSync(`${dir}/${f}`).toString('latin1'); } catch { return ''; } }).join(''); assert.ok(!raw.includes('salon') && !raw.includes('Büyük') && !raw.includes('5.21'), 'sunucuda düz metin olmamalı');
  // --- kötü istekler
  for (const p of ['/../core/relay.py', '/%2e%2e/core/relay.py', '/js/../../app.py']) { const q = await fetch(`http://127.0.0.1:${PORT}${p}`); assert.notEqual(q.status, 200, p); }
  // --- çevirme: dikdörtgen oda <-> belge
  const rect = { id: 'o9', name: 'Oda', kind: 'oda', x: 2, y: 1, w: 4, d: 3, h: 2.7, doors: [{ side: 'N', pos: 0.5, width: 0.9 }, { side: 'W', pos: 1, width: 1.2, type: 'window', sill: 0.8, top: 2 }], photos: [] };
  const D = new Doc('t'), now = P.fromProgramRoom(rect); P.roomChanges(D, 'f1', 'o9', null, now); const back = P.docRoom(D, 'o9'); assert.ok(Math.abs(back.area - 12) < 1e-9);
  const [k, w] = back.open; const at = (o) => { const v = back.verts[o.side], e = back.edges[o.side]; return [v[0] + e.dir[0] * o.pos, v[1] + e.dir[1] * o.pos]; };
  assert.deepEqual(at(k).map((q) => +q.toFixed(6)), [3.4, 4]); assert.deepEqual(at(w).map((q) => +q.toFixed(6)), [2, 3.2]);
  const prog = P.toProgramRoom(back), again = P.fromProgramRoom(prog); assert.equal(P.roomChanges(D, 'f1', 'o9', P.fromProgramRoom(P.toProgramRoom(back)), again).length, 0, 'gidiş dönüşte değişiklik olmamalı');
  const s = P.snapDelta({ id: 'a', verts: [[6.4, 1.2], [9, 1.2], [9, 4], [6.4, 4]] }, [{ id: 'o9', verts: back.verts }]); assert.ok(Math.abs(s[0] + 0.4) < 1e-9 && Math.abs(s[1] + 0.2) < 1e-9 || Math.abs(s[1]) < 1e-9, `yapışma ${s}`);
  [pc, ali, veli, ayse].forEach(stop); console.log('telefon bağlantısı: bütün testler geçti');
} catch (e) { console.error(e); console.error(srv.err); process.exitCode = 1; } finally { srv.kill(); setTimeout(() => process.exit(), 100); }
