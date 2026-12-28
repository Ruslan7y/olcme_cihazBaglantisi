// Gerçek Android'de (emülatör) deneme: uygulama açılır, davetle katılır, oda ölçülür, bilgisayar tarafı görür, kamera ve 3B açılır.
import { _android } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8' }), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), PKG = 'com.vss.kameraolcu';
const until = async (f, what, ms = 40000) => { const t = Date.now(); while (!(await Promise.race([f(), sleep(ms).then(() => { throw new Error(`cevap yok: ${what}`); })]))) { if (Date.now() - t > ms) throw new Error(`olmadı: ${what}`); await sleep(200); } };
globalThis.window = globalThis.self = globalThis; globalThis.document = { addEventListener() {}, removeEventListener() {} }; globalThis.addEventListener = globalThis.removeEventListener = () => {};
vm.runInThisContext(readFileSync('web/lib/nacl.min.js', 'utf8').replace('"undefined"!=typeof module&&module.exports?module.exports:', '')); nacl.setPRNG((x, n) => crypto.getRandomValues(x.subarray(0, n)));
const { Doc } = await import('../../web/js/sync/doc.js'), { Link, token, inviteLink } = await import('../../web/js/sync/client.js'), P = await import('../../web/js/sync/plan.js');
mkdirSync('goruntu', { recursive: true }); const srv = spawn('python3', ['core/relay.py', '--port', '8765', '--data', mkdtempSync(`${tmpdir()}/r-`)], { stdio: 'inherit' }); await sleep(2000);
const dump = () => { try { execFileSync('sh', ['-c', 'timeout 20 adb exec-out screencap -p > goruntu/hata.png; timeout 30 adb logcat -d > goruntu/log.txt']); console.log(execFileSync('sh', ['-c', 'grep -E "FATAL|KameraOlcu|chromium|Camera.*[Ee]rror| E cr_|DEBUG  |Killing" goruntu/log.txt | tail -60'], { encoding: 'utf8' })); } catch { /* yok */ } };
setTimeout(() => { console.error('süre doldu'); dump(); process.exit(1); }, 330000);
let device;
try {
  const key = nacl.randomBytes(32), room = token(), invite = token(), member = token(9), blobs = new Map();
  const pc = new Link({ doc: new Doc(member), conf: { url: 'ws://127.0.0.1:8765', room, key, member, secret: token(), invite, owner: token() }, me: { name: 'Bilgisayar' }, blobs: { get: async (i) => blobs.get(i), put: async (i, d) => blobs.set(i, d) } }).start(); await until(() => pc.state === 'on', 'bilgisayar tarafı');
  pc.push([pc.doc.set('meta/name', 'Emülatör denemesi')]);
  adb('install', '-r', 'android/cikti/KameraOlcu.apk'); for (const p of ['CAMERA', 'ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'BLUETOOTH_SCAN', 'BLUETOOTH_CONNECT']) adb('shell', 'pm', 'grant', PKG, `android.permission.${p}`);
  const link = inviteLink({ url: 'ws://10.0.2.2:8765', room, key, invite, name: 'Emülatör denemesi' }).split('#')[1];
  adb('logcat', '-c'); adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', `kameraolcu://j?d=${link}`, PKG);
  [device] = await _android.devices(); const wv = await device.webView({ pkg: PKG }), p = await wv.page(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); const shot = async (n) => device.screenshot({ path: `goruntu/${n}.png` });
  console.log('WebView', await p.evaluate(() => navigator.userAgent), 'güvenli', await p.evaluate(() => isSecureContext));
  await p.locator('.sheet input').waitFor(); await shot('1-ilk'); await p.locator('.sheet input').fill('Telefon'); await p.locator('.sheet .pri').click();
  await until(() => pc.members.some((m) => m.name === 'Telefon' && m.role === 'pending'), 'telefon onay bekliyor'); await shot('2-onay'); pc.member(pc.members.find((m) => m.name === 'Telefon').id, 'editor');
  await until(() => p.evaluate(() => window.__proje?.link?.state === 'on'), 'telefon bağlandı');
  const c = await p.locator('.stage canvas').boundingBox(), dpr = await p.evaluate(() => devicePixelRatio), off = await p.evaluate(() => 0);
  await p.getByRole('button', { name: 'Oda çiz' }).click(); await sleep(500);
  const S = [[0.25, 0.3], [0.75, 0.3], [0.75, 0.65], [0.25, 0.65], [0.25, 0.31]].map(([x, y]) => [c.x + c.width * x, c.y + c.height * y]);
  await p.evaluate((pts) => { const el = document.querySelector('.stage canvas'), b = el.getBoundingClientRect(), f = (t, x, y) => el.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 1, pointerType: 'pen', button: 0, bubbles: true })); el.setPointerCapture = () => {}; f('pointerdown', ...pts[0]); for (let i = 1; i < pts.length; i++) for (let k = 1; k <= 10; k++) f('pointermove', pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * k) / 10, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * k) / 10); f('pointerup', ...pts[0]); void b; }, S);
  await p.locator('.sheet').getByRole('button', { name: 'Salon' }).click(); await sleep(600);
  await p.getByRole('button', { name: 'Ölçüm cihazı' }).click(); await sleep(400); await shot('3-cihaz'); await p.locator('.card.sim input').fill('4,20'); await p.locator('.card.sim .pri').click(); await sleep(500);
  for (let i = 0; i < 2; i++) { await p.locator('.shot').click(); await sleep(400); } await shot('4-plan');
  await until(() => { const r = P.docRooms(pc.doc)[0]; return r?.meas.filter(Boolean).length === 2; }, 'ölçüler bilgisayarda'); const r = P.docRooms(pc.doc)[0]; console.log('oda', r.name, r.sol.L, r.meas.map((m) => m?.s)); assert.ok(r.sol.ok);
  await p.evaluate(() => { const P = __proje, r = P.plan.list[0]; P.camera(r.id, r.edges[2].id); }); await p.locator('.camera').waitFor();
  const cam = await until(() => p.evaluate(() => document.querySelector('.camera video')?.videoWidth > 0), 'kamera görüntüsü', 20000).then(() => true, () => false); console.log('kamera', cam ? 'açıldı' : 'emülatörde görüntü vermedi'); await sleep(1500); await shot('5-kamera');
  if (cam) await p.getByRole('button', { name: 'Çek' }).click(); else await p.evaluate(async () => { window.__onBack(); const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d'); g.fillStyle = '#cfd8c8'; g.fillRect(0, 0, 1200, 900); g.fillStyle = '#8a5a33'; g.fillRect(800, 300, 220, 560); const P = __proje, r = P.plan.list[0], id = 'pdeneme1', d = c.toDataURL('image/jpeg', 0.8); await P.addBlob(id, d); P.edit((D) => [D.set(`p/${id}`, { room: r.id, e: r.edges[2].id, w: 1200, h: 900, by: D.actor, at: Date.now(), th: d })]); await P.go('foto'); P.photos.edit(id); });
  await sleep(2500);
  await p.getByRole('button', { name: 'Duvara kapla' }).click(); await sleep(500); await shot('6-kose'); await p.getByRole('button', { name: '3B eve kapla' }).click(); await sleep(3000); await p.getByRole('button', { name: 'Geç', exact: true }).click(); await sleep(500);
  const pid = pc.doc.list('p/')[0][0]; assert.match(await pc.blob(pid) || '', /^data:image\/jpeg/); await p.getByRole('button', { name: '3B', exact: true }).click(); await sleep(5000); await shot('7-uc-boyut');
  // uygulama kapanıp açılınca proje durmalı, geri tuşu ana ekrana dönmeli
  adb('shell', 'am', 'force-stop', PKG); await sleep(1500); adb('shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`); await sleep(4000); const w2 = await device.webView({ pkg: PKG }), q = await w2.page(); await q.locator('.proj').first().waitFor(); await shot('8-ana'); await q.locator('.proj').first().click(); await until(() => q.evaluate(() => window.__proje?.link?.state === 'on' && __proje.plan.list.length === 1), 'yeniden açılış'); adb('shell', 'input', 'keyevent', '4'); await until(() => q.locator('.home').count(), 'geri tuşu');
  await q.evaluate(() => { window.Yerel.bleScan(); }); await sleep(2500); const log = adb('logcat', '-d', '-s', 'AndroidRuntime:E'); assert.ok(!log.includes(PKG), log); assert.deepEqual(errs, []); void dpr; void off; console.log('Android denemesi geçti');
} catch (e) { console.error(e); dump(); process.exitCode = 1; } finally { await Promise.race([device?.close().catch(() => {}), sleep(5000)]); srv.kill(); setTimeout(() => process.exit(), 500); }
