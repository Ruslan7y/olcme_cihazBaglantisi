// Telefon bağlantısı: QR ile katılım, onay, canlı eşitleme ve fotoğraftan kaplama (bilgisayar tarafı).
import { call } from './bridge.js';
import { h, fmt, toast, loadImage, debounce, confirmBox } from './ui.js';
import { Doc } from './sync/doc.js';
import { Link, token, b64u, unb64u, inviteLink } from './sync/client.js';
import { rid, docRoom, docRooms, docFloors, toProgramRoom, fromProgramRoom, roomChanges } from './sync/plan.js';
import { roomEdges, doorSegments, edgeOpenings } from './roomsSource.js';
import { loadLooks, roomLayer, freeLayer } from './phototex.js';
import { ITEMS } from './furniture.js';
import { drawMarks, photoLines } from './photomarks.js';

const ROLE = { owner: 'Proje sahibi', editor: 'Ölçebilir', viewer: 'Yalnız izler', pending: 'Onay bekliyor' };
/** Odalardan ayrı duran parçalar: belge öneki -> programdaki liste. */
const THINGS = [['s/', 'stairs'], ['e/', 'furniture']];
const thingKey = (floor, { id, H, x0, y0, ...s }) => { void id; void H; void x0; void y0; const o = { ...s, floor, x: +(+s.x).toFixed(3), y: +(+s.y).toFixed(3), rot: +s.rot || 0 }; return JSON.stringify(Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => [k, o[k]])); };
const thingVal = (k) => Object.fromEntries(JSON.parse(k));
const mark = (s) => `${s.length}:${s.slice(-32)}`;

export class Team {
  /** a: {S(), roomsEd, viewer, floorRooms(id), putFloorRooms(id, rooms), addFloor(f), model(), cams(id), rebuild(), history} */
  constructor(a) {
    this.a = a; this.rec = null; this.link = null; this.blobs = new Map(); this.base = new Map(); this.sbase = new Map(); this.lock = 0; this.feed = [];
    this.btn = h('button', { id: 'btnTeam', class: 'ghost', title: 'Telefonla ölçü almak için bağla', onclick: () => this.dialog() }, '📱 ', this.lbl = h('span', {}, 'Telefon bağla')); document.querySelector('#btnDevice').before(this.btn);
    this.live = h('div', { id: 'teamLive', hidden: true }); document.querySelector('#view3d').parentNode.append(this.live);
    this.lookSoon = debounce(() => this.looks(), 300); setInterval(() => this.scan(), 500);
  }
  get on() { return !!this.link; }

  // ------------------------------------------------------------ kayıt
  /** Proje dosyasına yazılan bölüm: anahtarlar yazılmaz, onlar yalnız bu bilgisayarda durur. */
  save() {
    if (!this.rec) return null; const use = new Set(this.doc.list('x/').map(([, x]) => x.p)), L = this.link;
    return { room: this.rec.room, member: this.rec.member, dump: this.doc.dump(), queue: L ? L.queue : this.rec.queue, since: L ? L.since : this.rec.since, ph: this.rec.ph, blobs: Object.fromEntries([...use].filter((id) => this.blobs.has(id)).map((id) => [id, this.blobs.get(id)])) };
  }
  /** Başka proje açılınca ya da yeni projede çağrılır: eski bağlantı kapanır, odalar kimsede silinmez. */
  async load(t) {
    this.stop(); this.rec = null; this.doc = null; this.base.clear(); this.sbase.clear(); this.blobs.clear(); this.clearLooks(); if (!t?.room || !Array.isArray(t.dump)) { this.draw(); return; }
    const sec = await call('get_pref', `ekip_${t.room}`).catch(() => null); this.rec = { ...t, ...sec, ph: t.ph || {} }; this.doc = new Doc(t.member, t.dump); for (const [k, v] of Object.entries(t.blobs || {})) this.blobs.set(k, v);
    this._rebase(); this.lookSoon(); this.draw(); if (sec?.auto) this.start(sec.mode, sec.url, sec.access, true);
  }
  _rebase() { this.base.clear(); this.sbase.clear(); for (const [p, k] of THINGS) for (const f of this.a.S().floors) for (const s of this.a.things(f.id, k)) if (this.doc.get(p + s.id)) this.sbase.set(p + s.id, thingKey(f.id, s)); for (const f of this.a.S().floors) for (const r of this.a.floorRooms(f.id) || []) if (this.doc.get(`r/${r.id}/info`)) this.base.set(r.id, { floor: f.id, ...fromProgramRoom(r, null) }); this.floors = new Map(this.a.S().floors.map((f) => [f.id, `${f.name}|${f.h}`])); }

  // ------------------------------------------------------------ bağlan
  async start(mode = 'lan', url = '', access = '', quiet = false) {
    let ws = url, ips = null;
    if (mode === 'lan') { const r = await call('relay_start').catch((e) => ({ error: String(e) })); if (r.error) { if (!quiet) toast(r.error === 'web' ? 'Aynı Wi-Fi bağlantısı yalnız Windows programında çalışır.' : `Bağlantı açılamadı: ${r.error}`, 'error', 6000); return false; } ips = r.ips; this.port = r.port; ws = `ws://127.0.0.1:${r.port}`; }
    else { ws = url.trim().replace(/^http/, 'ws').replace(/\/+$/, ''); if (!/^wss?:\/\/[^\s/]+/.test(ws)) ws = `wss://${ws}`; if (!/^wss?:\/\/[^\s/]+\.[^\s/]+|^ws:\/\/(localhost|127\.)/.test(ws)) { toast('Sunucu adresi anlaşılamadı. Örnek: wss://olcu.sirketim.com', 'warn', 5000); return false; } }
    if (this.link) this.stop();
    if (!this.rec?.key) { const old = this.doc, m = this.rec?.member || token(9); this.rec = { room: token(12), key: b64u(window.nacl.randomBytes(32)), owner: token(24), invite: token(12), secret: token(24), member: m, queue: [], since: 0, ph: this.rec?.ph || {} }; this.doc = new Doc(m, old?.dump()); this.fresh = true; }
    if (this.rec.sent && this.rec.sent !== `${mode}|${mode === 'net' ? ws : ''}`) this.fresh = true; // başka sunucuya geçildi: her şey yeniden gönderilir
    if (this.fresh) { this.rec.since = 0; this.rec.queue = []; }
    Object.assign(this.rec, { mode, url: mode === 'net' ? ws : '', access, auto: true, sent: `${mode}|${mode === 'net' ? ws : ''}` }); this.ips = ips; this.ip = this.ip && ips?.includes(this.ip) ? this.ip : ips?.[0]; this._keep();
    const c = this.rec; this.link = new Link({ doc: this.doc, conf: { url: ws, room: c.room, key: unb64u(c.key), member: c.member, secret: c.secret, owner: c.owner, invite: c.invite, access }, me: { name: this.a.S().report.company ? `Bilgisayar (${this.a.S().report.company})` : 'Bilgisayar', color: '#33475f', dev: 'bilgisayar' }, queue: c.queue, since: c.since, waiting: [], blobs: { get: async (i) => this.blobs.get(i), put: async (i, d) => { this.blobs.set(i, d); } },
      on: { status: () => { this.draw(); this.redraw?.(); }, change: (k, from) => this.apply(k, from), members: (l) => { const p = l.find((m) => m.role === 'pending' && m.on); if (p && !this.asked?.has(p.id)) { (this.asked ||= new Set()).add(p.id); toast(`${p.name} projeye katılmak istiyor. "Telefon bağla" ekranından onaylayın.`, 'warn', 9000); } this.draw(); this.redraw?.(); }, here: () => this.draw(), blob: () => this.lookSoon(), refused: (code, msg) => toast(msg, 'warn', 6000),
        synced: () => { if (this.fresh) { this.fresh = false; const D = this.doc; if (D.m.size) this.link.push(D.dump().filter((e) => e[1] !== null)); for (const [id] of this.blobs) this.link.addBlob(id, this.blobs.get(id)); } if (!this.doc.get(`u/${c.member}`)) this.link.push([this.doc.set(`u/${c.member}`, { name: 'Bilgisayar', color: '#33475f' })]); this.scan(); this.draw(); } } }).start();
    this.draw(); return true;
  }
  _keep() { const { key, owner, invite, secret, mode, url, access, auto, sent, room } = this.rec; call('set_pref', `ekip_${room}`, { key, owner, invite, secret, mode, url, access, auto, sent }); }
  stop(forget = false) { if (this.link) { this.rec.queue = this.link.queue; this.rec.since = this.link.since; this.link.stop(); this.link = null; } if (forget && this.rec) { this.rec.auto = false; this._keep(); } this.draw(); }

  // ------------------------------------------------------------ bilgisayardaki değişiklik -> herkese
  scan() {
    if (!this.link || this.link.state === 'pending' || this.lock || this.a.busy() || this.a.roomsEd.drag) return; const D = this.doc, S = this.a.S(), ops = [];
    if (D.get('meta/name') !== S.name && S.name !== this.nameWas) { ops.push(D.set('meta/name', S.name)); } this.nameWas = S.name; this.floors ||= new Map();
    S.floors.forEach((f, i) => { const k = `${f.name}|${f.h}`; if (this.floors.get(f.id) !== k || !D.get(`f/${f.id}`)) { ops.push(D.set(`f/${f.id}`, { name: f.name, h: +f.h || 3, i })); this.floors.set(f.id, k); } });
    for (const id of [...this.floors.keys()]) if (!S.floors.some((f) => f.id === id)) { this.floors.delete(id); if (D.get(`f/${id}`)) ops.push(D.set(`f/${id}`, null)); }
    const seen = new Set();
    for (const f of S.floors) {
      for (const r of this.a.floorRooms(f.id) || []) { if (seen.has(r.id)) r.id = rid('o'); /* kat kopyalanınca aynı kimlik iki katta kalmasın */ seen.add(r.id); const b = this.base.get(r.id) || null, now = { floor: f.id, ...fromProgramRoom(r, b) }; ops.push(...roomChanges(D, f.id, r.id, b, now)); this.base.set(r.id, now); }
      const cams = this.a.cams(f.id).slice(0, 200), ck = `cams/${f.id}`; if (JSON.stringify(D.get(ck) || []) !== JSON.stringify(cams)) ops.push(D.set(ck, cams));
    }
    for (const [p, kind] of THINGS) {
      const ss = new Set(); for (const f of S.floors) for (const q of this.a.things(f.id, kind)) { if (!q.id || ss.has(q.id)) q.id = rid('e'); ss.add(q.id); const k = thingKey(f.id, q); if (this.sbase.get(p + q.id) !== k) { ops.push(D.set(p + q.id, thingVal(k))); this.sbase.set(p + q.id, k); } }
      for (const id of [...this.sbase.keys()]) if (id.startsWith(p) && !ss.has(id.slice(2))) { ops.push(D.set(id, null)); this.sbase.delete(id); }
    }
    const bg = this.a.plan(); if (bg) { const k = `bg/${S.floorId}`, had = D.get(k); if (bg.w ? had?.n !== bg.n : had) ops.push(D.set(k, bg.w ? bg : null)); }
    for (const [id, b] of [...this.base]) if (!seen.has(id)) { ops.push(...roomChanges(D, b.floor, id, b, null)); this.base.delete(id); }
    if (ops.length) { this.link.push(ops); this.lookSoon(); }
  }

  // ------------------------------------------------------------ telefondan gelen değişiklik -> program
  apply(keys, from) {
    this.pend = [...(this.pend || []), ...keys]; if (from) this._feed(keys, from); clearTimeout(this.at); this.at = setTimeout(() => this._apply(), 40);
  }
  _apply() {
    if (this.a.busy() || this.a.roomsEd.drag) { this.at = setTimeout(() => this._apply(), 200); return; } const keys = this.pend || []; this.pend = null; if (!keys.length || !this.doc) return; this.lock++;
    try {
      const D = this.doc, S = this.a.S(); if (keys.includes('meta/name') && D.get('meta/name')) { S.name = this.nameWas = D.get('meta/name'); document.querySelector('#projName').value = S.name; }
      for (const f of docFloors(D)) if (!S.floors.some((q) => q.id === f.id)) this.a.addFloor(f); else { const q = S.floors.find((k) => k.id === f.id); if (keys.includes(`f/${f.id}`)) { q.name = f.name; q.h = f.h; this.a.addFloor(null); } }
      this.floors = new Map(S.floors.map((f) => [f.id, `${f.name}|${f.h}`]));
      const ids = new Set(keys.filter((k) => k.startsWith('r/')).map((k) => k.split('/')[1])), touched = new Set();
      for (const id of ids) {
        const r = docRoom(D, id), was = this.base.get(id), fid = r?.floor || was?.floor; if (!fid) continue; const list = this.a.floorRooms(fid, !!r); if (!list) { if (!this.warned) { this.warned = true; toast('Telefondan çizilen oda bu kata eklenemedi: katta AutoCAD ya da fotoğraf planı var. Yeni bir kat açın.', 'warn', 7000); } continue; }
        const i = list.findIndex((q) => q.id === id); touched.add(fid);
        if (!r) { if (i >= 0) list.splice(i, 1); this.base.delete(id); continue; }
        const n = toProgramRoom(r); if (i >= 0) { n.photos = list[i].photos || []; Object.keys(list[i]).forEach((k) => delete list[i][k]); Object.assign(list[i], n); } else list.push(n);
        this.base.set(id, { floor: fid, ...fromProgramRoom(i >= 0 ? list[i] : n, null) });
      }
      for (const f of touched) this.a.putFloorRooms(f);
      for (const [p, kind] of THINGS) if (keys.some((k) => k.startsWith(p))) {
        const all = D.list(p).filter(([, q]) => kind !== 'furniture' || ITEMS[q.type]); for (const id of [...this.sbase.keys()]) if (id.startsWith(p)) this.sbase.delete(id);
        for (const f of S.floors) { const l = all.filter(([, q]) => q.floor === f.id).map(([id, { floor, ...q }]) => { void floor; return { ...q, id }; }), K = (x) => JSON.stringify(x.map((q) => q.id + thingKey(f.id, q)).sort()); l.forEach((q) => this.sbase.set(p + q.id, thingKey(f.id, q))); if (K(l) !== K(this.a.things(f.id, kind))) this.a.putThings(f.id, kind, l); }
      }
      if (keys.some((k) => k.startsWith('p/')) || ids.size) this._photos(); if (keys.some((k) => /^(x|r|p)\//.test(k))) this.lookSoon(); this.a.history(); this.redraw?.();
    } finally { this.lock--; }
  }
  _feed(keys, from) {
    const who = this.link.members.find((m) => m.id === from)?.name || 'Telefon'; let t = null; const m = keys.map((k) => k.match(/^r\/([^/]+)\/m\/([^/]+)\//)).find(Boolean);
    if (m) { const r = docRoom(this.doc, m[1]), i = r?.edges.findIndex((e) => e.id === m[2]); if (r && i >= 0 && r.meas[i]) t = `${r.name}, duvar ${i + 1}: ${fmt(r.meas[i].v, 3)} m${r.meas[i].s === 'deneme' ? ' (deneme)' : ''}`; } else if (keys.some((k) => /^x\//.test(k))) t = 'duvar fotoğrafı 3B eve kaplandı'; else if (keys.some((k) => /^p\/[^/]+$/.test(k))) t = 'fotoğraf ekledi'; else if (keys.some((k) => /\/shape$/.test(k))) t = 'yeni oda çizdi'; else if (keys.some((k) => /\/o\//.test(k))) t = 'kapı ya da pencere ekledi'; else if (keys.some((k) => k.startsWith('s/'))) t = 'merdiveni düzenledi'; else if (keys.some((k) => k.startsWith('e/'))) t = 'eşyaları düzenledi'; else if (keys.some((k) => /\/look$/.test(k))) t = 'renk ve zemin seçti';
    if (t) { this.feed.unshift({ who, t, at: Date.now() }); this.feed.length = Math.min(this.feed.length, 4); this.draw(); clearTimeout(this.ft); this.ft = setTimeout(() => { this.feed = []; this.draw(); }, 9000); }
  }
  /** Telefonda çekilen fotoğraflar, üzerindeki ölçülerle birlikte odanın fotoğraflarına (ve rapora) girer. */
  _photos = debounce(async () => {
    const D = this.doc, ph = this.rec?.ph; if (!ph) return; const live = new Set(), rooms = () => this.a.S().floors.flatMap((f) => this.a.floorRooms(f.id) || []); let ch = false;
    for (const [id, p] of D.list('p/').filter(([k]) => !k.includes('/'))) {
      live.add(id); const lines = photoLines(D, id), sig = JSON.stringify([p.room, lines]); if (ph[id]?.sig === sig && rooms().some((r) => r.id === p.room && r.photos.some((s) => mark(s) === ph[id].f))) continue;
      const src = await this.getBlob(id); if (!src || this.doc !== D) continue; const im = await loadImage(src).catch(() => null); if (!im) continue; const k = Math.min(1, 1400 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; const g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height); drawMarks(g, lines, ([x, y]) => [x * c.width, y * c.height], { s: c.width / 640 }); const out = c.toDataURL('image/jpeg', 0.84);
      this._drop(ph[id]); const r = rooms().find((q) => q.id === p.room); if (r) { r.photos.push(out); ph[id] = { sig, f: mark(out) }; ch = true; } else delete ph[id];
    }
    for (const id of Object.keys(ph)) if (!live.has(id)) { this._drop(ph[id]); delete ph[id]; ch = true; } if (ch) { this.a.roomsEd.renderPanel(); this.a.roomsEd.cv.redraw(); this.a.history(); }
  }, 500);
  _drop(e) { if (!e) return; for (const f of this.a.S().floors) for (const r of this.a.floorRooms(f.id) || []) { const i = r.photos.findIndex((s) => mark(s) === e.f); if (i >= 0) r.photos.splice(i, 1); } }
  async getBlob(id) { return this.blobs.get(id) || (this.link ? this.link.blob(id) : null); }

  // ------------------------------------------------------------ fotoğraftan kaplama
  clearLooks() { freeLayer(this.layer); this.layer = null; }
  async looks() {
    const run = (this.run = {}); if (!this.doc) { this.clearLooks(); return; } const fid = this.a.S().floorId, list = this.a.floorRooms(fid) || [], rooms = docRooms(this.doc, fid).filter((r) => (r.look || this.doc.list(`x/${r.id}/`).some(([, x]) => !x.box)) && list.some((q) => q.id === r.id)), looks = await loadLooks(this.doc, rooms, (id) => this.getBlob(id)); if (run !== this.run) return; this.clearLooks(); if (!rooms.length) return;
    const seg = doorSegments(list), holesOf = (r, i) => { const q = list.find((k) => k.id === r.id), e = q && roomEdges(q)[i]; return e ? edgeOpenings(q, e, seg) : []; };
    this.layer = roomLayer(rooms, looks, { inset: 0.104, holesOf }); this.layer.name = 'foto'; this.a.viewer.setPhotoLayer(this.layer);
  }

  // ------------------------------------------------------------ rapor ve uyarılar
  issues() {
    if (!this.doc) return null; const sim = [], bad = [], open = [], est = [];
    for (const r of docRooms(this.doc)) { r.meas.forEach((m, i) => { const n = `${r.name}, duvar ${i + 1}`; if (m?.s === 'deneme') sim.push(n); if (m?.conflict) bad.push(n); }); if (!r.sol.ok && r.edges.some((e) => e.len > 0)) open.push(r.name); for (const o of r.open) if (o.est) est.push(`${r.name}: ${o.type === 'window' ? 'pencere' : 'kapı'}`); }
    return { sim, bad, open, est };
  }
  reportHTML() {
    const q = this.issues(); if (!q) return ''; const e = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), L = [];
    if (q.sim.length) L.push(`<b>${q.sim.length} ölçü deneme cihazından geldi, gerçek değildir:</b> ${e(q.sim.join('; '))}`); if (q.bad.length) L.push(`<b>İki kişinin farklı ölçtüğü duvarlar:</b> ${e(q.bad.join('; '))}`); if (q.open.length) L.push(`<b>Ölçüleri kapanmayan odalar:</b> ${e(q.open.join('; '))}`); if (q.est.length) L.push(`<b>Yeri ve boyu tahmini olan açıklıklar:</b> ${e(q.est.join('; '))}`);
    return L.length ? `<h2>Saha ölçüsü uyarıları</h2><ul>${L.map((l) => `<li>${l}</li>`).join('')}</ul>` : '';
  }

  // ------------------------------------------------------------ ekran
  draw() {
    const L = this.link, on = (L?.members || []).filter((m) => m.on && m.id !== this.rec?.member && m.role !== 'pending'), wait = (L?.members || []).filter((m) => m.role === 'pending'); this.btn.className = `ghost ${L ? (L.state === 'on' ? 'team-on' : 'team-wait') : ''}`; this.lbl.textContent = !L ? 'Telefon bağla' : L.state !== 'on' ? 'Bağlanıyor…' : wait.length ? `Onay bekleyen ${wait.length}` : on.length ? `${on.length} telefon bağlı` : 'Telefon bekleniyor';
    const rows = on.map((m) => { const d = L.here.get(m.id) || {}, r = d.room && this.doc && docRoom(this.doc, d.room), i = r && d.edge ? r.edges.findIndex((e) => e.id === d.edge) : -1; return h('div', {}, h('i', { style: { background: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#94a3b8' } }), h('b', {}, m.name), h('span', {}, d.tab === 'foto' ? 'fotoğrafta' : d.tab === '3b' ? '3B görünümde' : r ? `${r.name}${i >= 0 ? `, duvar ${i + 1}` : ''}` : 'planda')); });
    this.live.hidden = !rows.length; this.live.replaceChildren(...rows, ...this.feed.slice(0, 3).map((f) => h('p', {}, h('b', {}, f.who), ` ${f.t}`)));
  }
  async _qr(text) { if (!window.qrcode) await new Promise((ok) => { const s = h('script', { src: 'lib/qrcode.js' }); s.onload = s.onerror = ok; document.head.append(s); }); const q = window.qrcode(0, 'L'); q.addData(text); q.make(); const n = q.getModuleCount(), k = Math.max(3, Math.floor(300 / (n + 8))), c = h('canvas', { class: 'qr' }); c.width = c.height = (n + 8) * k; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000'; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * k, (y + 4) * k, k, k); return c; }
  linkText() { const c = this.rec, url = c.mode === 'net' ? c.url : `ws://${this.ip}:${this.port}`; return inviteLink({ url, room: c.room, key: unb64u(c.key), invite: c.invite, name: this.a.S().name }); }
  dialog() {
    const modal = document.querySelector('#modal'), card = h('div', { class: 'modal-card team-card' }); modal.replaceChildren(card); modal.hidden = false; const close = () => { this.redraw = null; modal.hidden = true; modal.replaceChildren(); };
    const seq = { n: 0 }; const draw = async () => {
      const my = ++seq.n, L = this.link, c = this.rec; if (modal.hidden) return;
      if (!L) {
        const url = h('input', { type: 'text', placeholder: 'wss://olcu.sirketim.com', value: c?.url || '' }), pass = h('input', { type: 'text', placeholder: 'yoksa boş bırakın', value: c?.access || '' });
        card.replaceChildren(h('h3', {}, 'Telefon bağla'), h('p', { class: 'muted' }, 'Telefonda çizilen oda, ölçü ve fotoğraflar anında buraya gelir. Aynı projeye birden fazla kişi bağlanabilir.'),
          h('div', { class: 'team-ways' }, h('div', {}, h('b', {}, 'Aynı Wi-Fi'), h('span', {}, 'Telefon ve bilgisayar aynı ağda. Ek kurulum gerekmez.'), h('button', { class: 'primary', onclick: async (e) => { e.target.disabled = true; await this.start('lan'); draw(); } }, 'Bağlantıyı aç')), h('div', {}, h('b', {}, 'İnternet üzerinden'), h('span', {}, 'Telefon başka yerde olabilir. Şirketinizin bağlantı sunucusu gerekir (kurulumu: SUNUCU.md).'), url, h('label', {}, h('span', {}, 'Sunucu şifresi'), pass), h('button', { onclick: async () => { if (await this.start('net', url.value, pass.value.trim())) draw(); } }, 'Sunucuya bağlan'))),
          h('div', { class: 'modal-buttons' }, h('button', { onclick: close }, 'Kapat'))); return;
      }
      const text = this.linkText(), qr = await this._qr(text), q = this.issues(); if (my !== seq.n || !this.link) return; const me = c.member, act = (m, r) => () => { L.member(m.id, r); if (r === 'removed') this.newInvite(); };
      const list = L.members.filter((m) => m.id !== me).sort((a, b) => (b.role === 'pending') - (a.role === 'pending') || b.on - a.on).map((m) => h('div', { class: `tm r-${m.role}` }, h('i', { class: m.on ? 'on' : '' }), h('div', {}, h('b', {}, m.name), h('small', {}, m.role === 'pending' ? 'Katılmak istiyor' : `${ROLE[m.role]} · ${m.on ? 'bağlı' : 'bağlı değil'}`)), m.role === 'pending' ? [h('button', { class: 'primary', onclick: act(m, 'editor') }, 'Onayla'), h('button', { onclick: act(m, 'removed') }, 'Reddet')] : [h('button', { onclick: act(m, m.role === 'editor' ? 'viewer' : 'editor') }, m.role === 'editor' ? 'Yalnız izlesin' : 'Ölçebilsin'), h('button', { onclick: async () => { const y = await confirmBox('Telefonu çıkar', `${m.name} projeden çıkarılsın mı? QR kod da değişir.`, 'Çıkar'); if (y) act(m, 'removed')(); this.dialog(); } }, 'Çıkar')]));
      const ap = h('input', { type: 'checkbox', checked: !!L.approve }); ap.onchange = () => L.setApprove(ap.checked);
      card.replaceChildren(h('h3', {}, 'Telefon bağla'), h('div', { class: 'team-grid' }, h('div', { class: 'team-qr' }, qr, h('ol', {}, h('li', {}, 'Telefonun kamerasıyla ya da Kamera Ölçü uygulamasıyla kodu okutun.'), h('li', {}, 'Gelen isteği bu ekrandan onaylayın.')), this.ips?.length > 1 ? h('label', {}, h('span', {}, 'Kod açılmazsa başka adres deneyin'), (() => { const s = h('select', {}, ...this.ips.map((i) => h('option', { value: i, selected: i === this.ip }, i))); s.onchange = () => { this.ip = s.value; draw(); }; return s; })()) : null, h('div', { class: 'row' }, h('button', { onclick: () => copy(text) }, 'Adresi kopyala'), h('button', { onclick: () => { this.newInvite(); draw(); toast('Eski QR kod artık çalışmaz.', 'ok'); } }, 'Kodu yenile'))),
        h('div', { class: 'team-list' }, h('div', { class: `team-st ${L.state === 'on' ? 'ok' : ''}` }, L.state === 'on' ? (c.mode === 'net' ? 'İnternet üzerinden bağlı' : 'Aynı Wi-Fi için açık') : 'Bağlanıyor…'), ...(list.length ? list : [h('p', { class: 'muted' }, 'Henüz telefon bağlanmadı. Telefonlar gelince burada görünür.')]), h('label', { class: 'check' }, ap, ' Yeni telefonları ben onaylayayım'),
          q && q.sim.length + q.bad.length + q.open.length ? h('div', { class: 'team-warn' }, q.sim.length ? h('div', {}, `${q.sim.length} ölçü deneme cihazından, gerçek değil.`) : null, q.bad.length ? h('div', {}, `Farklı ölçülen: ${q.bad.join('; ')}`) : null, q.open.length ? h('div', {}, `Kapanmayan oda: ${q.open.join('; ')}`) : null) : null,
          c.mode === 'lan' ? h('small', { class: 'muted' }, 'Telefon bağlanamazsa: aynı Wi-Fi\'de olduğundan emin olun ve Windows güvenlik duvarı sorarsa "İzin ver" deyin.') : null)),
      h('div', { class: 'modal-buttons' }, h('button', { onclick: async () => { this.stop(true); draw(); } }, 'Bağlantıyı kapat'), h('button', { class: 'primary', onclick: close }, 'Tamam')));
    };
    this.redraw = debounce(draw, 80); draw();
  }
  newInvite() { this.rec.invite = token(12); this.link.setInvite(this.rec.invite); this._keep(); this.redraw?.(); }
}
async function copy(t) { try { await navigator.clipboard.writeText(t); } catch { const a = h('textarea', {}, t); document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); } toast('Adres kopyalandı.', 'ok'); }
