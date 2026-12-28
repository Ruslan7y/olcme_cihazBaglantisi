// Kamera Ölçü: telefon uygulaması. Projeler telefonda durur, QR ile bilgisayara bağlanınca canlı eşitlenir.
import { h, toast, loadImage } from '../js/ui.js';
import { hub } from '../js/measure.js';
import { Doc } from '../js/sync/doc.js';
import { Link, token, readInvite, b64u, unb64u } from '../js/sync/client.js';
import { docRooms, docFloors } from '../js/sync/plan.js';
import * as db from './store.js';
import { ico, sheet, closeTop, form, confirm } from './kit.js';
import { sim, native, openDevices } from './device.js';
import { PlanView } from './planview.js';
import { PhotosView } from './photos.js';

const PAL = ['#a8436a', '#2f7d4f', '#8f6200', '#2a6f97', '#6b4fa0', '#a8521f', '#14746f', '#9c3a3a'];
const root = document.getElementById('app');
let me = null, P = null; // P: açık proje

// ------------------------------------------------------------------ açık proje
class Project {
  constructor(rec) {
    this.rec = rec; this.doc = new Doc(rec.member, rec.dump); this.hub = hub; this.floor = rec.floor || 'f1'; this.tab = 'plan'; this.undoS = []; this.link = null;
    this.plan = new PlanView(this); this.photos = new PhotosView(this); this.v3 = null; this.off = [hub.on((v, s) => this._measure(v, s)), hub.onStatus(() => { this.plan.dockDraw(); this._bar(); })]; this._ui(); if (rec.conf) this._connect();
    sim.expect = () => (this.tab === 'plan' ? this.plan._expect() : null);
  }
  canEdit() { return this.link?.role !== 'viewer'; }
  device() { return hub.status.state === 'connected' && !hub.status.sim; }
  get name() { return this.doc.get('meta/name') || this.rec.name; }
  who(id) { const u = this.doc.get(`u/${id}`) || this.link?.members.find((m) => m.id === id); return u ? { name: u.name, color: u.color } : { name: 'Biri', color: '#6b7888' }; }
  peers() { return this.link ? [...this.link.here].map(([id, d]) => ({ ...this.who(id), ...d, id })) : []; }

  /** Değişiklik: fn(doc) işlemleri döndürür; geri alınabilir, kaydedilir, gönderilir. */
  edit(fn, undoable = true) {
    if (!this.canEdit()) { toast('Bu projede yalnız izleme yetkiniz var.', 'warn'); return; } const D = this.doc; D.trace = []; let ops; try { ops = fn(D); } finally { if (undoable && D.trace.length) { this.undoS.push(D.trace); if (this.undoS.length > 60) this.undoS.shift(); } D.trace = null; }
    this._send(ops); this.refresh();
  }
  _send(ops) { if (this.link) this.link.push(ops); this.save(); }
  undo() { const t = this.undoS.pop(); if (!t) { toast('Geri alınacak bir şey yok'); return; } const first = new Map(); for (const [k, v] of t) if (!first.has(k)) first.set(k, v); this.edit((D) => [...first].map(([k, v]) => D.set(k, v)), false); }
  refresh() { this._name(); this.plan.update(); if (this.tab === 'foto') this.photos.update(); if (this.tab === '3b') { clearTimeout(this.t3); this.t3 = setTimeout(() => this.v3?.update(), 250); } }
  setFloor(f) { this.floor = f; this.presence(); this.save(); }
  save() { clearTimeout(this.ts); this.ts = setTimeout(() => this.saveNow(), 350); }
  async saveNow() { clearTimeout(this.ts); const L = this.link; Object.assign(this.rec, { name: this.name, dump: this.doc.dump(), floor: this.floor, at: Date.now(), queue: L ? L.queue : this.rec.queue, wait: L ? L.wait : this.rec.wait, since: L ? L.since : this.rec.since, rooms: docRooms(this.doc).length }); if (L?.role) this.rec.role = L.role; await db.put('proje', this.rec.id, this.rec).catch(() => toast('Telefonda yer kalmadı, kayıt yapılamadı!', 'error', 8000)); }

  async blob(id) { return this.link ? this.link.blob(id) : (await db.get('foto', id)) || null; }
  async addBlob(id, d) { if (this.link) await this.link.addBlob(id, d); else { await db.put('foto', id, d); (this.rec.wait ||= []).push(id); } this.save(); }
  _measure(v, src) { if (!document.getElementById('modal').hidden) return; if (this.tab === 'foto') this.photos.measure(v, src); else if (this.tab === 'plan') this.plan.measure(v, src); else toast('Ölçü almak için plan ekranını açın.', 'warn'); }
  presence() { this.link?.presence({ tab: this.tab, room: this.tab === 'plan' ? this.plan.sel?.room : null, edge: this.tab === 'plan' ? this.plan.sel?.edge : null, floor: this.floor }); }

  _connect() {
    const c = this.rec.conf; this.link = new Link({ doc: this.doc, conf: { ...c, key: unb64u(c.key), member: this.rec.member }, me: { name: me.name, color: me.color, dev: 'telefon' }, queue: this.rec.queue, waiting: this.rec.wait, since: this.rec.since, blobs: { get: (id) => db.get('foto', id), put: (id, d) => db.put('foto', id, d) },
      on: { status: () => { this._bar(); if (this.tab === 'ekip') this._team(); this.plan.dockDraw(); }, change: (keys) => { this.save(); this.refresh(); this._note(keys); }, members: () => { this._bar(); this.plan.cv.redraw(); if (this.tab === 'ekip') this._team(); }, here: () => this.plan.cv.redraw(), queue: () => { this._bar(); this.save(); }, blob: () => { if (this.tab !== 'plan') this.refresh(); },
        synced: () => { const u = this.doc.get(`u/${this.rec.member}`); if (this.link.role !== 'viewer' && (u?.name !== me.name || u?.color !== me.color)) this.link.push([this.doc.set(`u/${this.rec.member}`, me)]); if (!docFloors(this.doc).some((f) => f.id === this.floor)) this.floor = docFloors(this.doc)[0].id; if (!this.plan.fitted) this.plan.fit(); this.presence(); this.save(); },
        refused: (code, msg) => { toast(msg, 'warn', 6000); if (code === 'yalniz_izleme') this.link.queue = []; } } }).start();
  }
  _note(keys) { const k = keys.find((q) => /^r\/[^/]+\/m\//.test(q)); if (k && keys.length < 4) { const [, r, , e] = k.split('/'), R = this.plan.list.find((q) => q.id === r), i = R?.edges.findIndex((q) => q.id === e), who = k.split('/')[4]; if (R && R.meas[i] && who !== this.doc.actor) { this.plan.flash = { id: e, at: performance.now() }; this.plan._anim(); } } }

  // -------------------------------------------------------------- iskelet
  _ui() {
    this.top = h('header', { class: 'bar' }); this.main = h('main', {}); this.nav = h('nav', { class: 'tabs' }, ...[['plan', 'plan', 'Plan'], ['foto', 'cam', 'Fotoğraf'], ['3b', 'cube', '3B'], ['ekip', 'team', 'Ekip']].map(([t, i, n]) => h('button', { 'data-t': t, onclick: () => this.go(t) }, ico(i), h('span', {}, n))));
    this.team = h('section', { class: 'page team' }); this.title = h('b', {}); this.stat = h('span', { class: 'stat' }); this.av = h('div', { class: 'avatars' });
    this.top.append(h('button', { class: 'ic', 'aria-label': 'Projeler', onclick: () => home() }, ico('back')), h('div', { class: 'ttl', onclick: () => this._rename() }, this.title, this.stat), this.av, this.devB = h('button', { class: 'ic', 'aria-label': 'Ölçüm cihazı', onclick: openDevices }, ico('bt')));
    root.replaceChildren(this.top, this.main, this.nav); this._name(); this._bar(); this.go('plan');
  }
  async go(t) { if (this.tab === 'foto' && t !== 'foto') this.photos.ed?.close(true); this.tab = t; this.nav.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === t)); this.presence(); if (t === 'plan') { this.main.replaceChildren(this.plan.el); this.plan.show(); } else if (t === 'foto') { this.main.replaceChildren(this.photos.el); this.photos.show(); } else if (t === '3b') { const { View3 } = await import('./view3.js'); if (this.tab !== '3b') return; this.v3 ||= new View3(this); this.main.replaceChildren(this.v3.el); this.v3.show(); } else { this.main.replaceChildren(this.team); this._team(); } }
  camera(room = null, edge = null) { if (this.canEdit()) this.photos.add(room, edge); }
  _name() { this.title.textContent = this.name; }
  _bar() {
    const L = this.link, s = L?.state, n = L?.pending || 0; const [cls, tx] = !L ? ['', 'Yalnız bu telefonda'] : s === 'on' ? (L.role === 'viewer' ? ['on', 'Canlı · yalnız izleme'] : n ? ['send', `Gönderiliyor (${n})`] : ['on', 'Canlı']) : s === 'pending' ? ['send', 'Bilgisayardan onay bekleniyor'] : s === 'refused' ? ['bad', 'Bağlantı kapatıldı'] : ['off', n ? `Bağlantı yok · ${n} değişiklik bekliyor` : 'Bağlanıyor…'];
    this.stat.className = `stat ${cls}`; this.stat.textContent = tx; this.av.replaceChildren(...(L?.members || []).filter((m) => m.on && m.id !== this.rec.member && m.role !== 'pending').slice(0, 4).map((m) => h('i', { style: { background: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#6b7888' }, title: m.name }, (m.name || '?')[0].toLocaleUpperCase('tr')))); const D = hub.status; this.devB.className = `ic ${D.sim ? 'sim' : D.state === 'connected' ? 'on' : ''}`;
  }
  async _rename() { if (!this.canEdit()) return; const v = await form('Proje adı', [{ key: 'name', label: 'Ad', value: this.name }]); if (v?.name) this.edit((D) => [D.set('meta/name', v.name)]); }
  _team() {
    const L = this.link, R = { owner: 'Proje sahibi', editor: 'Ölçebilir', viewer: 'Yalnız izler', pending: 'Onay bekliyor' };
    const txt = !L ? 'Bu proje yalnız bu telefonda. Bilgisayardaki programda "Telefon bağla" düğmesine basıp çıkan QR kodu okutun.' : L.state === 'on' ? 'Canlı bağlantı açık. Yaptığınız her ölçü herkesin ekranında hemen görünür.' : L.state === 'pending' ? 'Bilgisayardaki kişi sizi onaylayınca proje açılacak.' : L.state === 'refused' ? 'Bilgisayardan yeni QR kodu okutun.' : 'Şu an bağlantı yok. Çalışmaya devam edin; ölçüler telefonda saklanıyor, bağlantı gelince kendiliğinden gönderilir.';
    this.team.replaceChildren(h('div', { class: 'scroll' }, h('div', { class: `card big ${L?.state === 'on' ? 'ok' : ''}` }, h('b', {}, this.stat.textContent), h('span', {}, txt), h('button', { class: L?.state === 'on' ? '' : 'pri', onclick: scan }, ico('qr'), 'QR kod okut')),
      L?.members.length ? h('h3', {}, 'Bu projedekiler') : null, ...(L?.members || []).map((m) => h('div', { class: 'item' }, h('i', { class: 'dot', style: { background: m.on ? '#2b9a5b' : '#b6c0cc' } }), h('span', {}, m.name, m.id === this.rec.member ? ' (siz)' : ''), h('small', {}, `${m.dev === 'bilgisayar' ? 'bilgisayar · ' : ''}${R[m.role] || ''}`))),
      h('h3', {}, 'Bu telefon'), h('button', { class: 'item', onclick: profile }, h('i', { class: 'dot', style: { background: me.color } }), h('span', {}, me.name), h('small', {}, 'adı değiştir')), h('button', { class: 'item danger', onclick: async () => { if (await confirm('Proje bu telefondan kaldırılsın mı?', L ? 'Bilgisayardaki proje ve diğer kişiler etkilenmez.' : 'Bu proje yalnız bu telefonda. Kaldırınca geri getirilemez.', 'Kaldır')) { const id = this.rec.id, ph = this.photos.list().map((p) => p.id); this.close(false); await db.del('proje', id); for (const p of ph) await db.del('foto', p); home(); } } }, ico('del'), h('span', {}, 'Projeyi bu telefondan kaldır'))));
  }
  async close(save = true) { this.off.forEach((f) => f()); this.link?.stop(); this.v3?.r?.dispose(); this.v3?.r?.forceContextLoss?.(); clearTimeout(this.t3); if (save) await this.saveNow(); else clearTimeout(this.ts); if (P === this) P = null; }
}

// ------------------------------------------------------------------ ana ekran
async function home() {
  if (P) await P.close(); const L = (await db.all('proje')).sort((a, b) => b.at - a.at);
  root.replaceChildren(h('div', { class: 'home' }, h('div', { class: 'brand' }, h('div', { class: 'logo' }, ico('line')), h('div', {}, h('h1', {}, 'Kamera Ölçü'), h('p', {}, `Merhaba ${me.name}`)), h('button', { class: 'ic', 'aria-label': 'Adım', onclick: async () => { await profile(); home(); } }, h('i', { class: 'dot lg', style: { background: me.color } }))),
    h('button', { class: 'big-btn pri', onclick: scan }, ico('qr'), h('span', {}, h('b', {}, 'Bilgisayara bağlan'), h('small', {}, 'Programdaki QR kodu okutun'))), h('button', { class: 'big-btn', onclick: fresh }, ico('plus'), h('span', {}, h('b', {}, 'Yeni ölçüm'), h('small', {}, 'Bağlantısız başlayın, sonra bağlarsınız'))),
    L.length ? h('h3', {}, 'Projeler') : null, ...L.map((r) => h('button', { class: 'item proj', onclick: () => open(r) }, ico('plan'), h('span', {}, h('b', {}, r.name), h('small', {}, `${r.rooms || 0} oda · ${new Date(r.at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}`)), h('small', {}, (r.queue?.length || 0) + (r.wait?.length || 0) && r.conf ? 'gönderilecek var' : r.conf ? 'bağlı proje' : 'yalnız telefonda')))));
}
function open(rec) { P = new Project(rec); window.__proje = P; }
async function fresh() { const v = await form('Yeni ölçüm', [{ key: 'name', label: 'Proje adı', ph: 'Örneğin: Yıldız Sitesi daire 5' }], 'Başla'); if (!v) return; const rec = { id: token(9), member: token(9), name: v.name || 'Yeni ölçüm', at: Date.now(), dump: [] }; const D = new Doc(rec.member); D.set('meta/name', rec.name); D.set('f/f1', { name: 'Zemin kat', h: 3, i: 0 }); D.set(`u/${rec.member}`, me); rec.dump = D.dump(); await db.put('proje', rec.id, rec); if (P) await P.close(); open(rec); }
async function profile() { const v = await form('Adınız', [{ key: 'name', label: 'Ekipteki herkes bu adı görür', value: me?.name || '' }]); if (v?.name) { me = { name: v.name.slice(0, 24), color: me?.color || PAL[Math.floor(Math.random() * PAL.length)] }; await db.put('ayar', 'ben', me); if (P?.link) { P.link.me = { ...me, dev: 'telefon' }; P.edit((D) => [D.set(`u/${P.rec.member}`, me)], false); P._team(); } } }

/** QR içeriğiyle projeye katıl. Aynı proje telefonda varsa yalnız adresi ve kodu yenilenir. */
async function join(text) {
  const inv = readInvite(text); if (!inv) { toast('Bu QR kod programdan gelmiyor. Bilgisayarda "Telefon bağla" ekranındaki kodu okutun.', 'warn', 5000); return; }
  const all = await db.all('proje'); let rec = all.find((r) => r.conf?.room === inv.room); const conf = { url: inv.url, room: inv.room, key: b64u(inv.key), invite: inv.invite }; let from = null;
  if (P && !P.rec.conf && docRooms(P.doc).length && !rec) { if (await confirm('Bu ölçümü bağlansın mı?', `"${P.name}" içindeki odalar ve fotoğraflar "${inv.name || 'bilgisayardaki proje'}" projesine eklenecek.`, 'Ekle ve bağlan')) from = P; }
  if (from) { await from.saveNow(); rec = from.rec; await from.close(); rec.conf = { ...conf, secret: token(24) }; rec.queue = [{ id: token(9), ops: rec.dump.filter(([k, v]) => k !== 'meta/name' && !k.startsWith('f/f1') && v !== null) }]; rec.since = 0; rec.dump = rec.dump.filter(([k]) => k !== 'meta/name' && k !== 'f/f1'); }
  else { if (P) await P.close(); if (rec) { const nk = rec.role === 'removed'; rec.conf = { ...rec.conf, ...conf, ...(nk ? { secret: token(24) } : {}) }; } else rec = { id: token(9), member: token(9), name: inv.name || 'Proje', at: Date.now(), dump: [], since: 0, conf: { ...conf, secret: token(24) } }; }
  await db.put('proje', rec.id, rec); open(rec);
}
async function scan() {
  if (!window.jsQR) await new Promise((ok) => { const s = h('script', { src: '../lib/jsQR.js' }); s.onload = s.onerror = ok; document.head.append(s); });
  const vid = h('video', { playsinline: true, muted: true, autoplay: true }), box = h('div', { class: 'camera scan' }); let stream, done = false; const end = (v) => { if (done) return; done = true; stream?.getTracks().forEach((t) => t.stop()); box.remove(); window.__onBack = null; if (v) join(v); };
  window.__onBack = () => { end(); return true; }; const paste = async () => { const v = await form('Bağlantı adresi', [{ key: 'u', label: 'Programdaki "Adresi kopyala" ile aldığınız metin' }], 'Bağlan'); if (v?.u) end(v.u); };
  box.append(vid, h('div', { class: 'frame' }), h('div', { class: 'cam-tip' }, 'Bilgisayardaki QR kodu çerçeveye alın'), h('div', { class: 'cam-bar' }, h('button', { class: 'wide', onclick: paste }, 'Adresi yapıştır'), h('button', { 'aria-label': 'Kapat', onclick: () => end() }, '✕'))); document.body.append(box);
  if (!navigator.mediaDevices?.getUserMedia) { box.classList.add('nocam'); paste(); return; }
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }); if (done) { stream.getTracks().forEach((t) => t.stop()); return; } vid.srcObject = stream; } catch { box.classList.add('nocam'); toast('Kamera izni verilmedi. İzin verin ya da adresi yapıştırın.', 'warn', 5000); return; }
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), loop = () => { if (done) return; if (vid.videoWidth) { const k = Math.min(1, 720 / vid.videoWidth); c.width = vid.videoWidth * k; c.height = vid.videoHeight * k; g.drawImage(vid, 0, 0, c.width, c.height); const q = window.jsQR?.(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' }); if (q?.data) { if (readInvite(q.data)) { navigator.vibrate?.(60); end(q.data); return; } } } setTimeout(loop, 120); }; loop();
}

// ------------------------------------------------------------------ başlangıç
/** Android geri tuşu. false dönerse uygulama kapanır. */
window.__back = () => { if (window.__onBack?.()) return true; if (closeTop()) return true; if (P) { if (P.photos.ed && P.tab === 'foto') { if (P.photos.ed.quad) { P.photos.ed.quad = null; P.photos.ed.refresh(); } else P.photos.back(); } else if (P.tab !== 'plan') P.go('plan'); else if (P.plan.mode === 'ciz' || P.plan.sel || P.plan.st || P.plan.fu || P.plan.add) P.plan.select(null); else home(); return true; } return false; };
window.__invite = (t) => join(t);
window.__join = join; window.__takeHook = loadImage;
document.addEventListener('visibilitychange', () => { if (document.hidden) P?.saveNow(); }); window.addEventListener('pagehide', () => P?.saveNow());
addEventListener('popstate', () => { if (window.__back()) history.pushState(1, ''); });
(async () => {
  if (!native) history.pushState(1, ''); navigator.storage?.persist?.().catch(() => {});
  me = await db.get('ayar', 'ben').catch(() => null);
  if (!me) { root.replaceChildren(h('div', { class: 'home first' }, h('div', { class: 'logo xl' }, ico('line')), h('h1', {}, 'Kamera Ölçü'), h('p', {}, 'Odayı çizin, ölçün, fotoğrafını çekin. Plan aynı anda bilgisayarda oluşur.'))); while (!me) await profile(); }
  const inv = native?.takeInvite?.() || (location.hash.length > 20 ? location.hash : ''); if (inv) { if (location.hash) history.replaceState(null, '', location.pathname); await home(); join(inv); } else home();
})();
