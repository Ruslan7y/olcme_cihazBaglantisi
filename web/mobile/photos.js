// Fotoğraf ekranı: çek, üstüne ölçü çizgisi koy, cihazdan ya da elle ölç. Duvarın 4 köşesi işaretlenirse 3B'ye kaplanır.
import { h, fmt, toast, loadImage, shrinkImage, readFileAsDataURL, pickFiles, busy } from '../js/ui.js';
import { docRooms, docRoom, rid, newRoom, writeMeasure } from '../js/sync/plan.js';
import { flatten } from '../js/phototex.js';
import { drawMarks, photoLines, tag } from '../js/photomarks.js';
import { ico, btn, sheet, form, confirm, PhotoCanvas } from './kit.js';
import { measureInput } from './device.js';

const COLS = ['#ffffff', '#ffd24a', '#7fd1ff', '#ff8a80'];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Uygulama içi kamera; izin yoksa telefonun kendi kamerası ya da galeri. */
export function takePhoto() {
  return new Promise((res) => {
    const vid = h('video', { autoplay: true, playsinline: true, muted: true }), box = h('div', { class: 'camera' }); let stream, done = false;
    const end = (v) => { if (done) return; done = true; stream?.getTracks().forEach((t) => t.stop()); box.remove(); window.__onBack = null; res(v); };
    const fromFile = async (cap) => { const f = cap ? await new Promise((ok) => { const i = h('input', { type: 'file', accept: 'image/*', capture: 'environment' }); i.onchange = () => ok(i.files[0]); i.oncancel = () => ok(null); i.click(); }) : (await pickFiles('image/*'))[0]; if (f) end(await shrinkImage(await readFileAsDataURL(f), 1920, 0.85)); };
    const shoot = () => { if (!vid.videoWidth) return; const k = Math.min(1, 1920 / Math.max(vid.videoWidth, vid.videoHeight)), c = h('canvas'); c.width = vid.videoWidth * k; c.height = vid.videoHeight * k; c.getContext('2d').drawImage(vid, 0, 0, c.width, c.height); navigator.vibrate?.(20); end(c.toDataURL('image/jpeg', 0.86)); };
    box.append(vid, h('div', { class: 'cam-tip' }, 'Duvarı karşıdan çekin, dört köşesi görünsün'), h('div', { class: 'cam-bar' }, h('button', { 'aria-label': 'Galeri', onclick: () => fromFile(false) }, ico('img')), h('button', { class: 'shutter', 'aria-label': 'Çek', onclick: shoot }), h('button', { 'aria-label': 'Kapat', onclick: () => end(null) }, '✕')));
    document.body.append(box); window.__onBack = () => { end(null); return true; };
    const no = () => { vid.remove(); box.classList.add('nocam'); box.prepend(h('div', { class: 'stack' }, h('p', {}, 'Kamera bu ekrandan açılamadı.'), h('button', { class: 'pri', onclick: () => fromFile(true) }, 'Telefonun kamerasını aç'), h('button', { onclick: () => fromFile(false) }, 'Galeriden seç'))); };
    if (!navigator.mediaDevices?.getUserMedia) no(); else navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1440 } } }).then((s) => { stream = s; if (done) s.getTracks().forEach((t) => t.stop()); else vid.srcObject = s; }).catch(no);
  });
}

export class PhotosView {
  constructor(app) { this.app = app; this.el = h('section', { class: 'page photos' }); this.open = null; }
  list() { return this.app.doc.list('p/').filter(([k]) => !k.includes('/')).map(([id, p]) => ({ id, ...p })).sort((a, b) => b.at - a.at); }
  show() { this.update(); }
  update() { if (this.ed) { this.ed.refresh(); return; } this.grid(); }
  grid() {
    const A = this.app, L = this.list(), rooms = docRooms(A.doc); this.el.className = 'page photos';
    const card = (p) => { const n = photoLines(A.doc, p.id), left = n.filter((l) => l.k === 'line' && !l.v).length, tex = A.doc.list(`x/${p.room}/`).some(([, x]) => x.p === p.id); return h('button', { class: 'ph', onclick: () => this.edit(p.id) }, h('img', { src: /^data:image\//.test(p.th || '') ? p.th : '', alt: '' }), h('span', {}, left ? `${left} ölçü bekliyor` : n.length ? `${n.length} işaret` : 'İşaret yok'), tex ? h('i', { title: '3B kaplandı' }, ico('cube')) : null); };
    const groups = [...rooms.map((r) => [r.name, L.filter((p) => p.room === r.id)]), ['Odasız', L.filter((p) => !rooms.some((r) => r.id === p.room))]].filter(([, q]) => q.length);
    this.el.replaceChildren(h('div', { class: 'scroll' }, ...(L.length ? groups.flatMap(([n, q]) => [h('h3', {}, n), h('div', { class: 'ph-grid' }, ...q.map(card))]) : [h('div', { class: 'empty' }, ico('cam'), h('b', {}, 'Henüz fotoğraf yok'), h('p', {}, 'Kapının ya da duvarın fotoğrafını çekin, üzerine çizgi koyup ölçüsünü yazın. Dört köşesini işaretlediğiniz duvar 3B evde aynen görünür.'))])), A.canEdit() ? h('button', { class: 'fab', onclick: () => A.camera() }, ico('cam'), 'Fotoğraf çek') : '');
  }
  /** Yeni fotoğraf: çek, odaya bağla, düzenleyiciyi aç. */
  async add(room = null, edge = null) {
    const src = await takePhoto(); if (!src) return; busy(true, 'Kaydediliyor…');
    const im = await loadImage(src), c = h('canvas'), k = 220 / Math.max(im.width, im.height); c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); busy(false);
    if (!room) { const R = docRooms(this.app.doc, this.app.floor); if (R.length === 1) room = R[0].id; else if (R.length) await new Promise((res) => sheet((close) => h('div', { class: 'stack' }, h('h2', {}, 'Hangi oda?'), ...R.map((r) => h('button', { class: 'item', onclick: () => { room = r.id; close(); } }, ico('plan'), h('span', {}, r.name))), h('button', { onclick: close }, 'Odasız kaydet')), res)); }
    const id = rid('p'); await this.app.addBlob(id, src); this.app.edit((D) => [D.set(`p/${id}`, { room, e: edge, w: im.width, h: im.height, by: D.actor, at: Date.now(), th: c.toDataURL('image/jpeg', 0.6) })]);
    this.app.go('foto'); this.edit(id);
  }
  async edit(id) {
    busy(true, 'Fotoğraf açılıyor…'); const src = await this.app.blob(id); busy(false); if (!src || !/^data:image\//.test(src)) { toast('Fotoğraf henüz bu telefona gelmedi. Bağlantı kurulunca tekrar deneyin.', 'warn', 4500); return; }
    this.ed?.close(true); this.ed = new Editor(this, id, await loadImage(src), src); this.app.presence();
  }
  back() { if (!this.ed) return false; this.ed.close(); return true; }
  measure(v, src) { if (this.ed) this.ed.measure(v, src); else toast('Önce fotoğraftaki bir çizgiye dokunun.', 'warn'); }
}

class Editor {
  constructor(view, id, img, src) {
    Object.assign(this, { view, app: view.app, id, img, src, col: COLS[0], tool: 'line', sel: null }); this.dock = h('div', { class: 'dock' });
    this.pc = new PhotoCanvas(img, { draw: (g) => this._draw(g), down: (p, s) => this._down(p, s), move: (p) => this._move(p), up: (p, tap) => this._up(p, tap), tap: (p) => this._tap(p) });
    view.el.className = 'page photos editing'; view.el.replaceChildren(h('div', { class: 'stage-wrap dark' }, this.pc.cv, h('div', { class: 'float left' }, h('button', { 'aria-label': 'Geri', onclick: () => this.close() }, ico('back'))), h('div', { class: 'float' }, h('button', { 'aria-label': 'Geri al', onclick: () => this.app.undo() }, ico('undo')), this.app.canEdit() ? h('button', { 'aria-label': 'Fotoğrafı sil', onclick: () => this._remove() }, ico('del')) : null)), this.dock); this.refresh();
    const L = this.lines(); if (!L.length && !this.app.canEdit()) this.tool = null;
  }
  get p() { return this.app.doc.get(`p/${this.id}`); }
  lines() { return photoLines(this.app.doc, this.id); }
  line() { return this.lines().find((l) => l.id === this.sel); }
  close(silent) { this.view.ed = null; if (!silent) { this.view.grid(); this.app.presence(); } }
  async _remove() { if (await confirm('Fotoğraf silinsin mi?', 'Üzerindeki ölçüler ve 3B kaplaması da kaldırılır.', 'Sil')) { const { id } = this; this.app.edit((D) => [D.set(`p/${id}`, null), ...D.list('x/').filter(([, x]) => x.p === id).map(([k]) => D.set(`x/${k}`, null))]); this.close(); } }
  refresh() { if (!this.p) { this.close(); return; } if (this.sel && !this.line()) this.sel = null; this.pc.draw(); this._dock(); }

  _draw(g) {
    const at = (p) => this.pc.at(p), L = this.lines();
    if (this.box) { this._drawBox(g, at); return; }
    if (this.quad) {
      const q = this.quad.map(at); g.fillStyle = 'rgba(31,95,214,.18)'; g.beginPath(); q.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fill(); g.strokeStyle = '#1f5fd6'; g.lineWidth = 3; g.stroke();
      q.forEach((p, i) => { g.fillStyle = this.drag === i ? '#fff' : '#1f5fd6'; g.strokeStyle = '#fff'; g.beginPath(); g.arc(p[0], p[1], 13, 0, 7); g.fill(); g.stroke(); }); return;
    }
    drawMarks(g, L.map((l) => (l.id === this.mv?.id ? { ...l, ...this.mv.set } : l)), at, { sel: this.sel }); if (this.now) drawMarks(g, [this.now], at);
  }
  _near(p, s) { let b = null; for (const l of this.lines()) { for (const e of l.k === 'text' ? ['a'] : ['a', 'b']) { const d = dist(this.pc.at(l[e]), s); if (d < 26 && (!b || d < b.d)) b = { d, l, e }; } } return b; }
  _hit(s) { let b = null; for (const l of this.lines()) { const a = this.pc.at(l.a), q = l.b ? this.pc.at(l.b) : a, dx = q[0] - a[0], dy = q[1] - a[1], t = Math.max(0, Math.min(1, ((s[0] - a[0]) * dx + (s[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))), d = dist([a[0] + dx * t, a[1] + dy * t], s); if (d < 24 && (!b || d < b.d)) b = { d, l }; } return b?.l; }
  _down(p, s) {
    if (!this.app.canEdit()) return false; this.s0 = s;
    if (this.quad) { const d = this.quad.map((q) => dist(this.pc.at(q), s)), i = d.indexOf(Math.min(...d)); if (d[i] > 60) return false; this.drag = i; this.pc.loupe = this.quad[i]; return true; }
    const n = this.sel && this._near(p, s); if (n && n.l.id === this.sel) { this.mv = { id: n.l.id, e: n.e, set: { [n.e]: p } }; this.pc.loupe = p; return true; }
    if (this.tool === 'text') return true; if (this.tool !== 'line') return false;
    this.now = { k: 'line', a: p, b: p, c: this.col }; this.pc.loupe = p; return true;
  }
  _move(p) { if (this.quad && this.drag !== undefined) this.quad[this.drag] = p; else if (this.mv) this.mv.set = { [this.mv.e]: p }; else if (this.now) this.now.b = p; else return; this.pc.loupe = p; }
  _up(p, tap) {
    this.pc.loupe = null; const now = this.now, mv = this.mv; this.now = this.mv = null; if (this.quad) { this.drag = undefined; return; } if (!p) return;
    if (tap) { const l = this._hit(this.s0); if (l) { this.sel = l.id; this.refresh(); } else if (this.tool === 'text') this._text(p); else { this.sel = null; this.refresh(); } return; }
    if (mv) { const l = this.lines().find((q) => q.id === mv.id); if (l) { const { id, ...v } = l; this.app.edit((D) => [D.set(`p/${this.id}/l/${id}`, { ...v, ...mv.set })]); } this.refresh(); return; }
    if (now && dist(this.pc.at(now.a), this.pc.at(now.b)) > 22) { const id = rid('l'); this.app.edit((D) => [D.set(`p/${this.id}/l/${id}`, { k: 'line', a: now.a, b: now.b, c: now.c, v: null })]); this.sel = this.lines().find((l) => l.k === 'line' && !l.v)?.id || id; this.refresh(); }
  }
  _tap(p) { const l = this._hit(this.pc.at(p)); this.sel = l?.id || null; this.refresh(); }
  async _text(p) { const v = await form('Not ekle', [{ key: 'txt', label: 'Yazı', ph: 'Örneğin: priz yerden 30 cm' }], 'Ekle'); if (v?.txt) this.app.edit((D) => [D.set(`p/${this.id}/l/${rid('l')}`, { k: 'text', a: p, c: this.col, txt: v.txt })]); this.refresh(); }
  measure(v, src) {
    const l = this.line(); if (!l || l.k !== 'line') { toast('Önce ölçtüğünüz çizgiye dokunun.', 'warn'); return; } if (!this.app.canEdit()) return;
    const { id, ...q } = l; this.app.edit((D) => [D.set(`p/${this.id}/l/${id}`, { ...q, v, s: src === 'manual' ? 'elle' : src })]); const nx = this.lines().find((k) => k.k === 'line' && !k.v); if (nx) this.sel = nx.id; else toast('Bütün çizgiler ölçüldü', 'ok'); this.refresh();
  }

  _dock() {
    const D = this.dock, A = this.app, can = A.canEdit(), l = this.line(); D.className = 'dock';
    this.view.el.classList.remove('quad'); if (!this.quad) this.box = null; if (this.quad) { if (this.box) this._boxDock(); else this._quadDock(); return; }
    if (l && can) {
      D.classList.add('measure'); const val = l.k === 'text' ? h('div', {}, h('b', {}, l.txt)) : h('div', { class: `val ${l.v ? 'measured' : 'estimated'} ${l.s === 'deneme' ? 'sim' : ''}` }, l.v ? `${fmt(l.v, 3)} m` : 'Ölçü bekliyor', h('small', {}, 'Çizginin ucunu sürükleyerek düzeltebilirsiniz'));
      D.replaceChildren(h('div', { class: 'head' }, val, h('button', { class: 'x', 'aria-label': 'Sil', onclick: () => { A.edit((d) => [d.set(`p/${this.id}/l/${l.id}`, null)]); this.sel = null; this.refresh(); } }, ico('del')), h('button', { class: 'x', 'aria-label': 'Kapat', onclick: () => { this.sel = null; this.refresh(); } }, '✕')),
        l.k === 'line' ? measureInput(A, () => this.refresh()) : ''); return;
    }
    const T = (t, i, n) => btn(i, n, () => { this.tool = this.tool === t ? null : t; this.refresh(); }, this.tool === t ? 'on' : '');
    D.replaceChildren(h('small', { class: 'dim' }, this.tool === 'line' ? 'Ölçülecek yerin iki ucu arasında parmağınızı sürükleyin.' : this.tool === 'text' ? 'Not eklemek için fotoğrafa dokunun.' : 'Bir çizgiye dokunun ya da araç seçin.'), can ? h('div', { class: 'tools' }, T('line', 'line', 'Ölçü çizgisi'), T('text', 'text', 'Not'), btn('wall', 'Duvara kapla', () => this._startQuad(), this.lines().some((q) => q.v) ? '' : 'pri'), h('div', { class: 'cols' }, ...COLS.map((c) => h('button', { class: c === this.col ? 'on' : '', style: { background: c }, 'aria-label': 'Renk', onclick: () => { this.col = c; this.refresh(); } })))) : '', can && this.lines().some((q) => q.v) ? h('button', { class: 'pri', onclick: () => this._startBox() }, ico('cube'), 'Bu ölçülerden 3B oda yap') : '');
  }

  // ------------------------------------------------------------ ölçülerden oda
  /** Çizgilerin yönünden tahmin: dik = yükseklik, yatay (en alttaki) = en, eğik = derinlik. Kullanıcı onaylar. */
  _guess() {
    const W = this.img.width, H = this.img.height, L = this.lines().filter((l) => l.k === 'line').map((l) => ({ ...l, dx: Math.abs(l.a[0] - l.b[0]) * W, dy: Math.abs(l.a[1] - l.b[1]) * H, low: Math.max(l.a[1], l.b[1]) }));
    const ver = L.filter((l) => l.dy > 3 * l.dx).sort((a, b) => a.a[0] - b.a[0]), hor = L.filter((l) => l.dx > 3 * l.dy).sort((a, b) => b.low - a.low), dia = L.filter((l) => l.dy <= 3 * l.dx && l.dx <= 3 * l.dy).sort((a, b) => (b.v || 0) - (a.v || 0)); return { ver, hor, dia, h: ver.find((l) => l.v), w: hor.find((l) => l.v), d: dia.find((l) => l.v) };
  }
  async _startBox() {
    const q = this._guess(), n = docRooms(this.app.doc, this.app.floor).length, f = (l) => (l ? fmt(l.v, 2) : '');
    if (this.app.doc.get(`bg/${this.app.floor}`)) { toast('Bu katta bilgisayardan gelen bir plan var. Plan ekranından yeni kat ekleyin.', 'warn', 5000); return; }
    const v = await form('Ölçülerden 3B oda', [{ key: 'name', label: 'Ad', value: n ? `Oda ${n + 1}` : 'Koridor' }, { key: 'w', label: 'En: soldan sağa (m)', value: f(q.w), num: true, ph: 'Örneğin 1,00' }, { key: 'd', label: 'Boy: size en uzak yere kadar (m)', value: f(q.d), num: true, ph: 'Örneğin 25,00' }, { key: 'h', label: 'Yükseklik (m)', value: f(q.h), num: true, ph: 'Örneğin 3,00' }], 'Devam', 'Çizgilerinize bakarak doldurdum. Yanlış olanı düzeltin, eksik olanı yazın.'); if (!v) return;
    const src = (l, val) => (l && Math.abs(l.v - val) < 0.006 ? l.s || 'elle' : 'elle'); this.dim = { ...v, name: v.name || 'Oda', sw: src(q.w, v.w), sd: src(q.d, v.d) };
    // ön çerçeve ölçü çizgilerinden, arka çerçeve eğik çizginin uzak ucundan başlar
    let x0 = 0.1, x1 = 0.9, y0 = 0.1, y1 = 0.92; const V = q.ver; if (V.length > 1) { const a = V[0], b = V[V.length - 1]; x0 = (a.a[0] + a.b[0]) / 2; x1 = (b.a[0] + b.b[0]) / 2; y0 = Math.min(a.a[1], a.b[1], b.a[1], b.b[1]); y1 = Math.max(a.low, b.low); } else if (q.w) { x0 = Math.min(q.w.a[0], q.w.b[0]); x1 = Math.max(q.w.a[0], q.w.b[0]); y1 = q.w.low; if (V[0]) y0 = Math.min(V[0].a[1], V[0].b[1]); }
    if (x1 - x0 < 0.08) { x0 = 0.1; x1 = 0.9; } if (y1 - y0 < 0.08) { y0 = 0.1; y1 = 0.92; }
    const far = q.d && (q.d.a[1] < q.d.b[1] ? q.d.a : q.d.b), k = q.d ? 0.2 : 0.4, bw = (x1 - x0) * k, bh = (y1 - y0) * k, cx = far ? Math.min(x1 - bw / 2, Math.max(x0 + bw / 2, far[0])) : (x0 + x1) / 2, by = far ? Math.max(y0 + bh, Math.min(y1, far[1])) : (y0 + y1) / 2 + bh / 2;
    this.sel = null; this.box = true; this.quad = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [cx - bw / 2, by - bh], [cx + bw / 2, by - bh], [cx + bw / 2, by], [cx - bw / 2, by]]; this.refresh();
  }
  _drawBox(g, at) {
    const q = this.quad.map(at), poly = (I, fill, line) => { g.beginPath(); I.forEach((i, k) => (k ? g.lineTo(...q[i]) : g.moveTo(...q[i]))); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (line) { g.strokeStyle = line; g.lineWidth = 3; g.stroke(); } };
    poly([3, 2, 6, 7], 'rgba(31,95,214,.22)'); poly([0, 3, 7, 4], 'rgba(31,95,214,.10)'); poly([2, 1, 5, 6], 'rgba(31,95,214,.10)'); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.5; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(...q[i]); g.lineTo(...q[i + 4]); g.stroke(); } poly([0, 1, 2, 3], null, '#1f5fd6'); poly([4, 5, 6, 7], 'rgba(214,132,20,.25)', '#d68414');
    q.forEach((p, i) => { g.fillStyle = this.drag === i ? '#fff' : i < 4 ? '#1f5fd6' : '#d68414'; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.arc(p[0], p[1], i < 4 ? 12 : 9, 0, 7); g.fill(); g.stroke(); });
  }
  _boxDock() {
    this.view.el.classList.add('quad'); const D = this.dim;
    this.dock.replaceChildren(h('div', { class: 'head' }, h('div', {}, h('b', {}, 'Çerçeveleri yerine oturtun'), h('small', {}, `${D.name} · ${fmt(D.w, 2)} × ${fmt(D.d, 2)} m · yükseklik ${fmt(D.h, 2)} m`))),
      h('div', { class: 'key' }, h('span', {}, h('i', { style: { background: '#1f5fd6' } }), 'Mavi: size yakın taraftaki açıklık'), h('span', {}, h('i', { style: { background: '#d68414' } }), 'Turuncu: en uzaktaki duvar')), h('small', { class: 'dim' }, 'Köşeleri sürükleyin. İki parmakla fotoğrafı yakınlaştırabilirsiniz.'),
      h('div', { class: 'row end' }, h('button', { onclick: () => { this.quad = null; this.refresh(); } }, 'Vazgeç'), h('button', { class: 'pri', onclick: () => this._applyBox() }, ico('cube'), '3B odayı oluştur')));
  }
  _applyBox() {
    const [f0, f1, f2, f3, b0, b1, b2, b3] = this.quad.map((p) => p.map((v) => +v.toFixed(5))), conv = (q) => q.every(([x, y], i) => { const [a, b] = q[(i + 1) % 4], [c, d] = q[(i + 2) % 4]; return (a - x) * (d - b) - (b - y) * (c - a) > 1e-6; });
    // odanın içinden bakışa göre: sol üst, sağ üst, sağ alt, sol alt
    const Q = { back: [b0, b1, b2, b3], right: [b1, f1, f2, b2], left: [f0, b0, b3, f3], floor: [b3, b2, f2, f3] };
    if (!conv([f0, f1, f2, f3]) || !conv(Q.back) || !conv(Q.right) || !conv(Q.left) || !conv(Q.floor)) { toast('Turuncu çerçeve mavinin içinde kalmalı ve köşeler birbirini geçmemeli.', 'warn', 5000); return; }
    const A = this.app, V = this.dim, R = docRooms(A.doc, A.floor), X = R.flatMap((r) => r.verts.map((p) => p[0])), Y = R.flatMap((r) => r.verts.map((p) => p[1])), at = X.length ? [Math.max(...X) + 1, Math.min(...Y)] : [0, 0]; let id;
    A.edit((D) => {
      const n = newRoom(D, { edges: [[1, 0], [0, 1], [-1, 0], [0, -1]].map((dir, i) => ({ dir, sketch: i % 2 ? V.d : V.w, len: null })), origin: at, name: V.name, kind: V.d > 3 * V.w ? 'koridor' : 'oda', h: V.h, floor: A.floor }), ops = n.ops; id = n.id; const e = D.get(`r/${id}/shape`).map((q) => q.id), tx = (k, q, more = {}) => ops.push(D.set(`x/${id}/${k}`, { p: this.id, q, box: true, ...more }));
      ops.push(...writeMeasure(D, id, e[0], V.w, V.sw), ...writeMeasure(D, id, e[1], V.d, V.sd)); if (V.w > 0.5) ops.push(D.set(`r/${id}/o/${rid('k')}`, { type: 'door', e: e[0], pos: 0.05, width: +(V.w - 0.1).toFixed(3) }));
      tx(e[1], Q.right); tx(e[2], Q.back); tx(e[3], Q.left); tx('floor', Q.floor, { w: V.w, d: V.d }); if (conv([b0, b1, f1, f0].reverse())) tx('ceil', [b0, b1, f1, f0], { w: V.w, d: V.d });
      ops.push(D.set(`p/${this.id}`, { ...D.get(`p/${this.id}`), room: id, e: e[2] })); return ops;
    });
    this.quad = this.box = null; A.enterNext = id; toast(`${V.name} 3B olarak oluşturuldu`, 'ok'); A.go('3b');
  }

  // ------------------------------------------------------------ 3B kaplama
  _startQuad() {
    let r = docRoom(this.app.doc, this.p.room); if (!r) { const R = docRooms(this.app.doc, this.app.floor); if (!R.length) { if (this.lines().some((q) => q.v)) this._startBox(); else toast('Önce en, boy ve yüksekliği ölçün ya da Plan ekranında odayı çizin.', 'warn', 5000); return; } sheet((close) => h('div', { class: 'stack' }, h('h2', {}, 'Bu fotoğraf hangi odadan?'), ...R.map((q) => h('button', { class: 'item', onclick: () => { this.app.edit((D) => [D.set(`p/${this.id}`, { ...this.p, room: q.id })]); close(); this._startQuad(); } }, ico('plan'), h('span', {}, q.name))))); return; }
    const old = this.app.doc.list(`x/${r.id}/`).find(([, x]) => x.p === this.id); this.sel = null; this.part = old?.[0] || (r.edges.some((e) => e.id === this.p.e) ? this.p.e : r.edges[0].id); this.fw = old?.[1].w || 1; this.fd = old?.[1].d || 1;
    this.quad = old ? old[1].q.map((q) => [...q]) : [[0.12, 0.12], [0.88, 0.12], [0.88, 0.85], [0.12, 0.85]]; this.refresh();
  }
  _quadDock() {
    this.view.el.classList.add('quad');
    const A = this.app, r = docRoom(A.doc, this.p.room); if (!r) { this.quad = null; this.refresh(); return; } const has = (k) => A.doc.get(`x/${r.id}/${k}`), map = h('canvas', { class: 'minimap' });
    const chip = (k, n) => h('button', { class: this.part === k ? 'on' : '', onclick: () => { this.part = k; this.refresh(); } }, n, has(k) ? ' ✓' : '');
    this.dock.replaceChildren(h('div', { class: 'head' }, h('div', {}, h('b', {}, this.part === 'floor' ? 'Zemini işaretle' : 'Duvarın dört köşesini işaretle'), h('small', {}, this.part === 'floor' ? 'Ölçüsünü bildiğiniz bir dikdörtgen seçin: bir ya da birkaç karo.' : `Mavi noktaları duvarın köşelerine sürükleyin. ${r.name}`)), map),
      h('div', { class: 'chips scroll-x' }, ...r.edges.map((e, i) => chip(e.id, `Duvar ${i + 1} · ${fmt(r.sol.L[i], 2)} m`)), chip('floor', 'Zemin')),
      this.part === 'floor' ? h('button', { onclick: async () => { const v = await form('İşaretlenen alanın gerçek ölçüsü', [{ key: 'w', label: 'En (m)', value: fmt(this.fw, 2), num: true }, { key: 'd', label: 'Boy (m)', value: fmt(this.fd, 2), num: true }]); if (v) { this.fw = v.w; this.fd = v.d; this.refresh(); } } }, `Gerçek ölçüsü: ${fmt(this.fw, 2)} × ${fmt(this.fd, 2)} m`) : '',
      h('div', { class: 'row end' }, has(this.part) ? h('button', { onclick: () => { A.edit((D) => [D.set(`x/${r.id}/${this.part}`, null)]); this.quad = null; this.refresh(); } }, 'Kaldır') : null, h('button', { onclick: () => { this.quad = null; this.refresh(); } }, 'Vazgeç'), h('button', { class: 'pri', onclick: () => this._apply(r) }, '3B eve kapla')));
    requestAnimationFrame(() => { // hangi duvar olduğu küçük planda görünsün
      const d = devicePixelRatio || 1, g = map.getContext('2d'), W = 84, H = 60; map.width = W * d; map.height = H * d; g.scale(d, d); const X = r.verts.map((v) => v[0]), Y = r.verts.map((v) => v[1]), mx = Math.min(...X), my = Math.min(...Y), k = Math.min((W - 12) / (Math.max(...X) - mx), (H - 12) / (Math.max(...Y) - my)), P = ([x, y]) => [6 + (x - mx) * k, H - 6 - (y - my) * k];
      g.beginPath(); r.verts.forEach((v, i) => (i ? g.lineTo(...P(v)) : g.moveTo(...P(v)))); g.closePath(); g.fillStyle = this.part === 'floor' ? '#1f5fd6' : '#eef1f5'; g.fill(); g.strokeStyle = '#7c8896'; g.lineWidth = 2; g.stroke(); const i = r.edges.findIndex((e) => e.id === this.part); if (i >= 0) { g.strokeStyle = '#1f5fd6'; g.lineWidth = 5; g.beginPath(); g.moveTo(...P(r.verts[i])); g.lineTo(...P(r.verts[(i + 1) % r.verts.length])); g.stroke(); }
    });
  }
  async _apply(r) {
    const q = this.quad, s = q.map(([x, y], i) => { const [a, b] = q[(i + 1) % 4], [c, d] = q[(i + 2) % 4]; return (a - x) * (d - b) - (b - y) * (c - a); }); if (!s.every((v) => v > 1e-4)) { toast('Köşelerin sırası karıştı: sol üst, sağ üst, sağ alt, sol alt olmalı.', 'warn', 4500); return; }
    const part = this.part, val = { p: this.id, q: q.map((p) => p.map((v) => +v.toFixed(5))), ...(part === 'floor' ? { w: this.fw, d: this.fd } : {}) }; this.app.edit((D) => [D.set(`x/${r.id}/${part}`, val)]); this.quad = null; this.refresh();
    if (part === 'floor') { toast('Zemin 3B eve kaplandı', 'ok'); return; } const i = r.edges.findIndex((e) => e.id === part); busy(true, 'Duvar düzleştiriliyor…'); const f = await flatten(this.id, this.src, val.q, r.sol.L[i], r.h).catch(() => null); busy(false); if (f) this._mark(r, i, f.canvas);
  }
  /** Düzeltilmiş duvar üzerinde kapı ve pencere işaretleme: yer ve boy fotoğraftan hesaplanır (tahmini). */
  _mark(r, i, canvas) {
    const A = this.app, L = r.sol.L[i], e = r.edges[i]; sheet((close) => {
      const boxes = [...r.open.filter((o) => o.side === i).map((o) => ({ id: o.id, type: o.type, x0: 1 - (o.pos + o.width) / L, x1: 1 - o.pos / L, y0: 1 - (o.type === 'window' ? o.top : 2.1) / r.h, y1: o.type === 'window' ? 1 - o.sill / r.h : 1, old: true }))]; let type = 'door', cur = null; const list = h('div', { class: 'chips' }), ty = h('div', { class: 'chips' });
      const pc = new PhotoCanvas(canvas, { down: (p) => { cur = { type, x0: p[0], y0: p[1], x1: p[0], y1: p[1] }; pc.loupe = p; return true; }, move: (p) => { cur.x1 = p[0]; cur.y1 = p[1]; pc.loupe = p; }, up: (p) => { pc.loupe = null; const b = cur; cur = null; if (!p || !b) return; const n = { type: b.type, x0: Math.min(b.x0, b.x1), x1: Math.max(b.x0, b.x1), y0: Math.min(b.y0, b.y1), y1: Math.max(b.y0, b.y1) }; if ((n.x1 - n.x0) * L < 0.2 || (n.y1 - n.y0) * r.h < 0.2) return; if (n.type === 'door') n.y1 = 1; boxes.push(n); draw(); }, draw: (g) => { for (const b of [...boxes, cur].filter(Boolean)) { const a = pc.at([b.x0, b.y0]), c = pc.at([b.x1, b.type === 'door' ? 1 : b.y1]); g.strokeStyle = b.type === 'window' ? '#2f86b5' : '#2b9a5b'; g.lineWidth = 3; g.strokeRect(a[0], a[1], c[0] - a[0], c[1] - a[1]); tag(g, (a[0] + c[0]) / 2, (a[1] + c[1]) / 2, `≈ ${fmt(Math.abs(b.x1 - b.x0) * L, 2)} × ${fmt(Math.abs((b.type === 'door' ? 1 : b.y1) - b.y0) * r.h, 2)}`, '#1a2533', '#fff', 12); } } });
      const draw = () => { ty.replaceChildren(...[['door', 'Kapı'], ['window', 'Pencere']].map(([k, n]) => h('button', { class: type === k ? 'on' : '', onclick: () => { type = k; draw(); } }, ico(k === 'door' ? 'door' : 'win'), n))); list.replaceChildren(...boxes.map((b, k) => h('button', { onclick: () => { boxes.splice(k, 1); draw(); } }, `${b.type === 'window' ? 'Pencere' : 'Kapı'} ${k + 1} ✕`))); pc.draw(); }; setTimeout(draw, 0);
      const save = () => { A.edit((D) => { const ops = []; for (const o of r.open.filter((q) => q.side === i)) if (!boxes.some((b) => b.id === o.id)) ops.push(D.set(`r/${r.id}/o/${o.id}`, null)); for (const b of boxes) if (!b.old) ops.push(D.set(`r/${r.id}/o/${rid('k')}`, { type: b.type, e: e.id, pos: +((1 - b.x1) * L).toFixed(3), width: +((b.x1 - b.x0) * L).toFixed(3), est: true, ...(b.type === 'window' ? { sill: +((1 - b.y1) * r.h).toFixed(3), top: +((1 - b.y0) * r.h).toFixed(3) } : {}) })); return ops; }); close(); toast('Duvar 3B eve kaplandı', 'ok'); };
      return h('div', { class: 'stack mark' }, h('h2', {}, 'Kapı ve pencereleri işaretle'), h('p', {}, 'Üstlerine kutu çizin; yeri ve boyu fotoğraftan hesaplanır. Bunlar tahminidir, metreyle ölçünce kesinleşir.'), ty, h('div', { class: 'mark-cv' }, pc.cv), list, h('div', { class: 'row end' }, h('button', { onclick: close }, 'Geç'), h('button', { class: 'pri', onclick: save }, 'Kaydet')));
    });
  }
}
