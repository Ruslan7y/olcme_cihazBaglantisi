// Plan ekranı: odalar parmakla çizilir, duvara dokunulur, ölçü yazılır. Ölçüyü alan duvardan sonra sıradakine geçilir.
import { Canvas2D, segDist } from '../js/editor2d.js';
import { strokeToEdges, signedArea } from '../js/sketchGeom.js';
import { h, fmt, toast } from '../js/ui.js';
import { docRooms, docRoom, newRoom, writeMeasure, snapDelta, rid, docFloors } from '../js/sync/plan.js';
import { pointInPolygon } from '../js/geometry.js';
import { ITEMS, FURN_CATS, newItem, furnPoly } from '../js/furniture.js';
import { FLOORS, WALLS, floorCanvas } from '../js/phototex.js';
import { thumbs } from './thumbs.js';
import { stairPoly, stairSpec, stairSteps, toWorld } from '../js/stairs.js';
import { ico, btn, sheet, form, confirm, tag } from './kit.js';
import { sim, SRC, openDevices, measureInput } from './device.js';

// Teknik çizim görünümü: beyaz kâğıt, koyu çizgi, tek vurgu rengi (seçili duvar)
export const COL = { active: '#1f5fd6', ink: '#1a2533', soft: '#5b6878', faint: '#a3aebb', paper: '#ffffff', sim: '#7450b8', bad: '#c4362f', door: '#2b7a4b', win: '#2f86b5' };
const centroid = (v) => { let a = 0, x = 0, y = 0; for (let i = 0, j = v.length - 1; i < v.length; j = i++) { const c = v[j][0] * v[i][1] - v[i][0] * v[j][1]; a += c; x += (v[j][0] + v[i][0]) * c; y += (v[j][1] + v[i][1]) * c; } const p = Math.abs(a) > 1e-6 ? [x / (3 * a), y / (3 * a)] : v[0]; return pointInPolygon(p[0], p[1], v) ? p : [(v[0][0] + v[2][0]) / 2, (v[0][1] + v[2][1]) / 2]; };

export class PlanView {
  /** app: {doc, edit(fn), canEdit(), floor, link, peers(), who(id), photoOf(room, edge)} */
  constructor(app) {
    this.app = app; this.sel = null; this.st = null; this.fu = null; this.add = null; this.mode = 'sec'; this.stroke = null; this.edit0 = null;
    this.stage = h('div', { class: 'stage' }); this.dock = h('div', { class: 'dock' }); this.info = h('div', { class: 'plan-info' });
    this.el = h('section', { class: 'page plan' }, h('div', { class: 'stage-wrap' }, this.stage, this.info, h('div', { class: 'float' }, h('button', { 'aria-label': 'Geri al', onclick: () => app.undo() }, ico('undo')), h('button', { 'aria-label': 'Sığdır', onclick: () => this.fit() }, ico('fit')))), this.dock);
    this.cv = new Canvas2D(this.stage); let hh = 0; new ResizeObserver(() => { const v = this.stage.clientHeight; if (v && Math.abs(v - hh) > 30) { hh = v; if (this.sel && this.room) this.fit(this.room); } }).observe(this.stage); this.cv.draw = (g, w, H) => this.draw(g, w, H); this._bind();
  }
  show() { this.cv.resize(); if (!this.fitted) this.fit(); this.update(); }
  rooms() { return docRooms(this.app.doc, this.app.floor); }
  stairs() { return this.app.doc.list('s/').filter(([k, s]) => !k.includes('/') && s.floor === this.app.floor).map(([id, s]) => ({ id, ...s })); }
  items() { return this.app.doc.list('e/').filter(([, s]) => s.floor === this.app.floor && ITEMS[s.type]).map(([id, s]) => ({ id, ...s })); }
  get H() { return docFloors(this.app.doc).find((f) => f.id === this.app.floor)?.h || 3; }
  update() { if (this.fu && !this.items().some((s) => s.id === this.fu)) this.fu = null; if (this.st && !this.stairs().some((s) => s.id === this.st)) this.st = null; this.list = this.rooms(); if (this.sel && !this.list.some((r) => r.id === this.sel.room)) this.sel = null; if (this.sel?.edge && !this.room?.edges.some((e) => e.id === this.sel.edge)) this.sel.edge = null; this.cv.redraw(); this.dockDraw(); }
  get room() { return this.sel && this.list?.find((r) => r.id === this.sel.room); }
  bg() { return this.app.doc.get(`bg/${this.app.floor}`); }
  fit(room = null) {
    const pts = (room ? [room] : this.list || this.rooms()).flatMap((r) => r.verts); if (!room) for (const [a, b, c, d] of this.bg()?.w || []) pts.push([a, b], [c, d]);
    if (!pts.length) { this.cv.fit(-1, -1, 9, 9, 30); return; } this.fitted = true;
    const X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]); this.cv.fit(Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y), 64);
  }
  select(room, edge = null, op = null) { this.mode = 'sec'; this.st = this.fu = this.add = null; this.sel = room ? { room, edge, op } : null; this.step = op ? 'pos' : null; this.update(); this.app.presence(); }

  // ------------------------------------------------------------ dokunma
  /** Dokunulan kapı ya da pencere. */
  _hitOpen(sx, sy) {
    let best = null; for (const r of this.list) for (const o of r.open) { const A = r.verts[o.side], d = r.edges[o.side].dir, P = (t) => this.cv.toScreen(A[0] + d[0] * t, A[1] + d[1] * t), p = P(o.pos), q = P(o.pos + o.width), k = segDist(sx, sy, ...p, ...q).d - (this.sel?.op === o.id ? 10 : 0); if (k < 18 && (!best || k < best.k)) best = { k, r, o }; } return best;
  }
  _hitItem(w) { const l = this.items().filter((s) => pointInPolygon(w[0], w[1], furnPoly(s, 10 / this.cv.scale))); return l.find((s) => s.id === this.fu) || l.sort((a, b) => a.w * a.d - b.w * b.d)[0]; }
  _hitStair(w) { return this.stairs().find((s) => pointInPolygon(w[0], w[1], stairPoly(s, this.H))); }
  _hit(sx, sy) {
    const S = (p) => this.cv.toScreen(p[0], p[1]); let best = null;
    for (const r of this.list) for (let i = 0; i < r.verts.length; i++) { const [ax, ay] = S(r.verts[i]), [bx, by] = S(r.verts[(i + 1) % r.verts.length]); let d = segDist(sx, sy, ax, ay, bx, by).d; const lb = this.labels?.get(r.edges[i].id); if (lb && Math.abs(sx - lb[0]) < 34 && Math.abs(sy - lb[1]) < 18) d = 0; if (this.sel?.room === r.id) d -= 8; if (d < 26 && (!best || d < best.d)) best = { d, room: r.id, edge: r.edges[i].id }; }
    return best;
  }
  _bind() {
    const cv = this.cv.cv, C = this.cv;
    cv.addEventListener('pointerdown', (e) => {
      if (C.touches > 1) { this.stroke = null; this.g0 = null; C.redraw(); return; }
      const w = C.toWorld(e.offsetX, e.offsetY); cv.setPointerCapture(e.pointerId);
      if (this.mode === 'ciz') { this.stroke = [w]; return; }
      if (!this.add && this.app.canEdit()) { // seçili kapı ya da merdiven sürüklenir
        const op = this.sel?.op && this._hitOpen(e.offsetX, e.offsetY); if (op && op.o.id === this.sel.op) { this.g0 = { x: e.offsetX, y: e.offsetY, w, op: op.o, r: op.r, moved: false }; return; }
        const f = this.fu && this._hitItem(w); if (f && f.id === this.fu) { this.g0 = { x: e.offsetX, y: e.offsetY, w, fu: f, moved: false }; return; }
        const s = this.st && this._hitStair(w); if (s && s.id === this.st) { this.g0 = { x: e.offsetX, y: e.offsetY, w, st: s, moved: false }; return; }
      }
      const r = this.room, inside = r && !this.sel.edge && this.app.canEdit() && pointInPolygon(w[0], w[1], r.verts);
      this.g0 = { x: e.offsetX, y: e.offsetY, ox: C.ox, oy: C.oy, w, drag: inside ? r : null, moved: false };
    });
    cv.addEventListener('pointermove', (e) => {
      if (C.touches > 1) return; if (this.stroke) { this.stroke.push(C.toWorld(e.offsetX, e.offsetY)); C.redraw(); return; }
      const q = this.g0; if (!q) return; const dx = e.offsetX - q.x, dy = e.offsetY - q.y; if (!q.moved && Math.hypot(dx, dy) < 9) return; q.moved = true;
      if (q.op) { const w = C.toWorld(e.offsetX, e.offsetY), d = q.r.edges[q.op.side].dir, L = q.r.sol.L[q.op.side], t = q.op.pos + (w[0] - q.w[0]) * d[0] + (w[1] - q.w[1]) * d[1]; this.mvOp = { id: q.op.id, pos: Math.round(Math.max(0, Math.min(L - q.op.width, t)) * 100) / 100 }; }
      else if (q.fu) { const w = C.toWorld(e.offsetX, e.offsetY); this.mvFu = { ...q.fu, x: q.fu.x + w[0] - q.w[0], y: q.fu.y + w[1] - q.w[1] }; }
      else if (q.st) { const w = C.toWorld(e.offsetX, e.offsetY); this.mvSt = { ...q.st, x: q.st.x + w[0] - q.w[0], y: q.st.y + w[1] - q.w[1] }; }
      else if (q.drag) { const w = C.toWorld(e.offsetX, e.offsetY); this.shift = { id: q.drag.id, d: [w[0] - q.w[0], w[1] - q.w[1]] }; } else { C.ox = q.ox + dx; C.oy = q.oy + dy; } C.redraw();
    });
    const up = (e) => {
      if (this.stroke) { const s = this.stroke; this.stroke = null; this._stroke(s); return; }
      const q = this.g0; this.g0 = null; if (!q) return;
      if (this.mvOp) { const m = this.mvOp, k = `r/${q.r.id}/o/${m.id}`; this.mvOp = null; const v = this.app.doc.get(k); if (v) this.app.edit((D) => [D.set(k, { ...v, pos: m.pos })]); this.update(); return; }
      if (this.mvFu) { const m = this.mvFu; this.mvFu = null; this._setItem(m, {}, true); return; }
      if (this.mvSt) { const { id, ...s } = this._stairSnap(this.mvSt); this.mvSt = null; this.app.edit((D) => [D.set(`s/${id}`, s)]); this.update(); return; }
      if (this.shift) { const r = this.list.find((k) => k.id === this.shift.id), d = this.shift.d; this.shift = null; if (r) { const v = r.verts.map(([x, y]) => [x + d[0], y + d[1]]), s = snapDelta({ id: r.id, verts: v }, this.list, 14 / C.scale + 0.15) || [0, 0]; this.app.edit((D) => [D.set(`r/${r.id}/pos`, [r.pos[0] + d[0] + s[0], r.pos[1] + d[1] + s[1]])]); } return; }
      if (q.moved || e.type === 'pointercancel') return;
      if (this.add) { this._place(q); return; }
      const it = this._hitItem(q.w); if (it) { this.select(null); this.fu = it.id; this.update(); return; }
      const op = this._hitOpen(q.x, q.y); if (op) { this.select(op.r.id, op.r.edges[op.o.side].id, op.o.id); return; }
      const hit = this._hit(q.x, q.y); if (hit && !(this.st && this._hitStair(q.w))) { this.select(hit.room, hit.edge); return; }
      const sr = this._hitStair(q.w); if (sr) { this.sel = null; this.select(null); this.st = sr.id; this.update(); return; }
      if (hit) { this.select(hit.room, hit.edge); return; }
      const r = this.list.find((k) => pointInPolygon(q.w[0], q.w[1], k.verts)); this.select(r?.id || null);
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  _stroke(pts) {
    const e = strokeToEdges(pts, this.diag); if (!e) { toast('Şekil anlaşılamadı. Odanın çevresini tek çizgide, başladığınız yere dönerek çizin.', 'warn', 4500); this.cv.redraw(); return; }
    this._add(e, e.origin);
  }
  async _add(edges, origin, dim = null) {
    this.mode = 'sec'; this.cv.redraw(); const n = this.list.length + 1;
    const names = ['Salon', 'Mutfak', 'Yatak odası', 'Koridor', 'Banyo', 'Giriş', 'Depo', 'Ofis']; let name = null;
    await new Promise((res) => sheet((close) => { const inp = h('input', { placeholder: `Oda ${n}`, maxlength: 40 }); const go = (v) => { name = v || inp.value.trim() || `Oda ${n}`; close(); }; return h('div', { class: 'stack' }, h('h2', {}, 'Odanın adı'), h('div', { class: 'chips' }, ...names.map((q) => h('button', { onclick: () => go(this.list.some((r) => r.name === q) ? `${q} ${this.list.filter((r) => r.name.startsWith(q)).length + 1}` : q) }, q))), inp, h('button', { class: 'pri', onclick: () => go() }, 'Tamam')); }, res));
    if (!name) { this.update(); return; }
    let id; const last = this.list[this.list.length - 1]?.h || 2.8;
    this.app.edit((D) => { const r = newRoom(D, { edges, origin, name, kind: /koridor/i.test(name) ? 'koridor' : 'oda', h: last, floor: this.app.floor }); id = r.id; const R = docRoom(D, id), s = snapDelta(R, this.list); if (s) r.ops.push(D.set(`r/${id}/pos`, [R.pos[0] + s[0], R.pos[1] + s[1]])); if (dim?.w) r.ops.push(...writeMeasure(D, id, R.edges[0].id, dim.w)); if (dim?.d) r.ops.push(...writeMeasure(D, id, R.edges[1].id, dim.d)); return r.ops; });
    this.update(); const R = this.list.find((r) => r.id === id); this.fitted = true; const nx = R.sol.status.indexOf('estimated'); this.select(id, nx >= 0 ? R.edges[nx].id : null); this.fit(R);
  }
  // ------------------------------------------------------------ kapı, pencere, merdiven ekleme
  _place(q) {
    const type = this.add; if (ITEMS[type]) { const id = rid('e'), it = this._itemSnap(newItem(type, q.w[0], q.w[1]), true); this.add = null; this.app.edit((D) => [D.set(`e/${id}`, { ...it, floor: this.app.floor })]); this.fu = id; this.update(); return; }
    if (type === 'stair') { const s = this._stairFit(q.w), id = rid('m'); this.add = null; this.app.edit((D) => [D.set(`s/${id}`, s)]); this.st = id; this.update(); if (s.bad) toast('Merdiven buraya tam sığmıyor. Sürükleyin, döndürün ya da biçimini değiştirin.', 'warn', 5000); return; }
    let hit = this._hit(q.x, q.y); if (!hit) { const r = this.list.find((k) => pointInPolygon(q.w[0], q.w[1], k.verts)); if (r) { let b = null; r.verts.forEach((v, i) => { const n = r.verts[(i + 1) % r.verts.length], d = segDist(q.w[0], q.w[1], ...v, ...n).d; if (!b || d < b.d) b = { d, i }; }); hit = { room: r.id, edge: r.edges[b.i].id }; } }
    if (!hit) { toast('Bir duvara dokunun.', 'warn'); return; } const r = this.list.find((k) => k.id === hit.room), i = r.edges.findIndex((e) => e.id === hit.edge), A = r.verts[i], d = r.edges[i].dir; this.add = null; this.sel = { room: r.id, edge: hit.edge, op: null }; this._addOpen(type, (q.w[0] - A[0]) * d[0] + (q.w[1] - A[1]) * d[1]);
  }
  /** Eşya odanın dışına taşmaz; sırtı duvara gelen eşya (dolap, kanepe...) yakındaki duvara kendisi yaslanır. */
  _itemSnap(it, first = false) {
    const r = this.list.find((k) => pointInPolygon(it.x, it.y, k.verts)); it = { ...it }; if (r) {
      if (ITEMS[it.type].wall) { let b = null; r.verts.forEach((a, i) => { const e = r.edges[i].dir, L = r.sol.L[i], n = [-e[1], e[0]], t = (it.x - a[0]) * e[0] + (it.y - a[1]) * e[1], d = (it.x - a[0]) * n[0] + (it.y - a[1]) * n[1]; if (t < 0 || t > L || d < 0) return; if (!b || d < b.d) b = { d, n, a, e, t, L }; }); if (b && b.d < it.d / 2 + (first ? 1.2 : 0.35)) { const t = b.L > it.w + 0.2 ? Math.min(b.L - it.w / 2 - 0.1, Math.max(it.w / 2 + 0.1, b.t)) : b.L / 2, d = it.d / 2 + 0.11; it.rot = (Math.round((Math.atan2(-b.n[0], b.n[1]) * 180) / Math.PI) + 360) % 360; it.x = b.a[0] + b.e[0] * t + b.n[0] * d; it.y = b.a[1] + b.e[1] * t + b.n[1] * d; } }
      const p = furnPoly(it); for (const [k, n] of [[0, 'x'], [1, 'y']]) { const a = Math.min(...p.map((v) => v[k])), b = Math.max(...p.map((v) => v[k])), A = Math.min(...r.verts.map((v) => v[k])) + 0.1, B = Math.max(...r.verts.map((v) => v[k])) - 0.1; if (b - a <= B - A) it[n] += a < A ? A - a : b > B ? B - b : 0; }
    }
    it.x = +it.x.toFixed(3); it.y = +it.y.toFixed(3); return it;
  }
  _setItem(s, m, snap = false) { let { id, ...v } = { ...s, ...m }; if (snap) v = this._itemSnap(v); this.app.edit((D) => [D.set(`e/${id}`, v)]); this.update(); }
  /** Eşya kataloğu: resme dokunulur, sonra plandaki yerine dokunulur. */
  pickItem() {
    if (!this.list.length) { toast('Önce oda ekleyin.', 'warn'); return; } let cat = this.cat || FURN_CATS[0]; sheet((close) => {
      const chips = h('div', { class: 'chips scroll-x' }), grid = h('div', { class: 'cat-grid' }); const draw = () => { this.cat = cat; chips.replaceChildren(...FURN_CATS.map((c) => h('button', { class: c === cat ? 'on' : '', onclick: () => { cat = c; draw(); } }, c))); grid.replaceChildren(...Object.entries(ITEMS).filter(([, o]) => o.cat === cat).map(([k, o]) => { const im = h('img', { alt: '' }); thumbs(k).then((u) => { if (u) im.src = u; }); return h('button', { onclick: () => { this.select(null); this.add = k; this.update(); close(); } }, im, h('b', {}, o.name), h('small', {}, `${fmt(o.w, 2)} × ${fmt(o.d, 2)} m`)); })); }; draw(); return h('div', { class: 'stack' }, h('h2', {}, 'Eşya ekle'), chips, grid);
    });
  }
  /** Duvar rengi ve zemin. */
  lookSheet(id) {
    const r = docRoom(this.app.doc, id); if (!r) return; const cur = { w: r.look?.w || WALLS[0][0], f: r.look?.f || 'ahsap' }; let all = false; sheet((close) => {
      const box = h('div', { class: 'stack' }), save = () => { const ids = all ? docRooms(this.app.doc).map((q) => q.id) : [id]; this.app.edit((D) => ids.map((q) => D.set(`r/${q}/look`, { ...cur }))); }; const c = h('input', { type: 'checkbox' }); c.onchange = () => { all = c.checked; };
      const own = h('input', { type: 'color', value: cur.w, 'aria-label': 'Başka renk' }); own.onchange = () => { cur.w = own.value; draw(); };
      const draw = () => { own.value = cur.w; box.replaceChildren(h('h2', {}, `${r.name}: renk ve zemin`), h('h3', {}, 'Duvar rengi'), h('div', { class: 'swatches' }, ...WALLS.map(([v, n]) => h('button', { class: v === cur.w ? 'on' : '', 'aria-label': n, title: n, style: { background: v }, onclick: () => { cur.w = v; draw(); } })), own), h('h3', {}, 'Zemin'), h('div', { class: 'floors' }, ...Object.entries(FLOORS).map(([k, o]) => { const cv = h('canvas'); cv.width = cv.height = 96; cv.getContext('2d').drawImage(floorCanvas(k), 0, 0, 512, 512, 0, 0, 96, 96); return h('button', { class: k === cur.f ? 'on' : '', onclick: () => { cur.f = k; draw(); } }, cv, o.name); })), h('label', { class: 'chk' }, c, ' Bütün odalara uygula'), h('div', { class: 'row end' }, h('button', { onclick: close }, 'Vazgeç'), h('button', { class: 'pri', onclick: () => { save(); close(); } }, 'Uygula'))); }; draw(); return box;
    });
  }
  /** Merdiveni dokunulan yere, odaların içinde kalacak yönde koyar. */
  _stairFit(w) {
    const inside = (x, y) => this.list.some((r) => pointInPolygon(x, y, r.verts)), none = !this.list.length; let best = null;
    for (const shape of ['U', 'duz']) for (const rot of [0, 90, 180, 270]) for (const dx of [0, -0.4, 0.4, -0.9, 0.9]) for (const dy of [0, -0.4, 0.4, -0.9, 0.9]) { const s = { floor: this.app.floor, x: +(w[0] + dx).toFixed(2), y: +(w[1] + dy).toFixed(2), rot, shape, width: 0.95 }, p = stairPoly(s, this.H); let out = 0; if (!none) for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) { const f = (k) => p[0][k] + ((p[1][k] - p[0][k]) * (a * 0.98 + 0.04)) / 4.05 + ((p[3][k] - p[0][k]) * (b * 0.98 + 0.04)) / 4.05; if (!inside(f(0), f(1))) out++; } const c = out * 3 + Math.hypot(dx, dy) + (shape === 'duz' ? 1.5 : 0); if (!best || c < best.c) best = { c, out, s }; }
    const s = this._stairSnap(best.s); if (best.out > 1) s.bad = true; return s;
  }
  /** Merdivenin kenarı duvara 30 cm'den yakınsa duvara yaslanır. */
  _stairSnap(s) {
    const { bad, ...st } = s; void bad; const home = this.list.find((r) => pointInPolygon(st.x, st.y, r.verts)); if (home) { // bulunduğu odanın dışına taşmaz
      const q = stairPoly(st, this.H); for (const [k, n] of [[0, 'x'], [1, 'y']]) { const a = Math.min(...q.map((v) => v[k])), b = Math.max(...q.map((v) => v[k])), A = Math.min(...home.verts.map((v) => v[k])), B = Math.max(...home.verts.map((v) => v[k])); if (b - a <= B - A + 1e-6) st[n] += a < A ? A - a : b > B ? B - b : 0; }
    }
    const p = stairPoly(st, this.H), X = [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0]))], Y = [Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1]))]; let dx = null, dy = null; const near = (d, c) => Math.abs(d) < 0.3 && (c === null || Math.abs(d) < Math.abs(c));
    for (const r of this.list) r.verts.forEach((a, i) => { const e = r.edges[i].dir, b = r.verts[(i + 1) % r.verts.length]; if (Math.abs(e[0]) < 1e-6 && Math.min(a[1], b[1]) < Y[1] && Math.max(a[1], b[1]) > Y[0]) { const d = a[0] - (e[1] < 0 ? X[0] : X[1]); if (near(d, dx)) dx = d; } if (Math.abs(e[1]) < 1e-6 && Math.min(a[0], b[0]) < X[1] && Math.max(a[0], b[0]) > X[0]) { const d = a[1] - (e[0] > 0 ? Y[0] : Y[1]); if (near(d, dy)) dy = d; } });
    st.x = +(st.x + (dx || 0)).toFixed(3); st.y = +(st.y + (dy || 0)).toFixed(3); return st;
  }
  _setStair(s, m) { const { id, ...v } = { ...s, ...m }; this.app.edit((D) => [D.set(`s/${id}`, this._stairSnap(v))]); this.update(); }
  async _rect() { const v = await form('Dikdörtgen oda', [{ key: 'w', label: 'En (m)', num: true, opt: true, ph: 'boş bırakırsanız sonra ölçersiniz' }, { key: 'd', label: 'Boy (m)', num: true, opt: true, ph: 'boş bırakırsanız sonra ölçersiniz' }], 'Devam'); if (!v) return; const p = this.cv.toWorld(this.cv.el.clientWidth / 2, this.cv.el.clientHeight / 2), X = this.list.flatMap((r) => r.verts.map((v) => v[0])), Y = this.list.flatMap((r) => r.verts.map((v) => v[1])); const e = [[1, 0], [0, 1], [-1, 0], [0, -1]].map((dir, i) => ({ dir, sketch: i % 2 ? v.d || (v.w ? v.w * 0.75 : 3) : v.w || (v.d ? v.d * 1.3 : 4), len: null })); this._add(e, X.length ? [Math.max(...X) + 0.1, Math.min(...Y)] : [p[0] - 2, p[1] - 1.5], v); }

  // ------------------------------------------------------------ ölçü
  _expect() { const r = this.room; if (!r || !this.sel.edge) return null; if (this.sel.op) { const o = r.open.find((q) => q.id === this.sel.op); return o ? { v: o[this.step] || 0.9, sure: true } : null; } const i = r.edges.findIndex((e) => e.id === this.sel.edge), any = r.edges.some((e) => e.len > 0); return any ? { v: r.sol.L[i], sure: r.sol.status[i] !== 'estimated' } : null; }
  measure(v, src) {
    const r = this.room; if (!r) { toast('Önce ölçtüğünüz duvara dokunun.', 'warn'); return; } if (!this.app.canEdit()) return;
    if (!this.sel.edge) { toast('Ölçü geldi: hangi duvar? Duvara dokunup tekrar ölçün.', 'warn'); return; }
    if (this.sel.op) { const o = this.app.doc.get(`r/${r.id}/o/${this.sel.op}`); if (!o) return; const n = { ...o, [this.step]: v }; delete n.est; this.app.edit((D) => [D.set(`r/${r.id}/o/${this.sel.op}`, n)]); const S = o.type === 'window' ? ['pos', 'width', 'sill', 'top'] : ['pos', 'width'], k = S.indexOf(this.step) + 1; if (k < S.length) this.step = S[k]; else { this.sel.op = null; this.step = null; toast('Kaydedildi', 'ok'); } this.update(); return; }
    const first = !r.edges.some((e) => e.len > 0), id = this.sel.edge; this.app.edit((D) => writeMeasure(D, r.id, id, v, src === 'manual' ? 'elle' : src)); this.flash = { id, at: performance.now() }; this.update();
    const R = this.room, n = R.edges.length, i = R.edges.findIndex((e) => e.id === id); let nx = null; for (let k = 1; k < n; k++) { const j = (i + k) % n; if (R.sol.status[j] === 'estimated') { nx = j; break; } }
    if (nx !== null) this.sel.edge = R.edges[nx].id; else if (first === false && R.sol.ok) toast(`${R.name} tamam: ${fmt(R.area, 2)} m²`, 'ok');
    if (first) this.fit(R); this.update(); this.app.presence(); this._anim();
  }
  _anim() { const f = () => { this.cv.redraw(); if (this.flash && performance.now() - this.flash.at < 600) requestAnimationFrame(f); }; f(); }
  _addOpen(type, at = null) {
    const r = this.room, id = this.sel.edge, i = r.edges.findIndex((e) => e.id === id), L = r.sol.L[i], w = Math.min(type === 'window' ? 1.2 : 0.9, L * 0.6), o = rid('k');
    this.app.edit((D) => [D.set(`r/${r.id}/o/${o}`, { type, e: id, pos: +Math.max(0, Math.min(L - w, at === null ? (L - w) / 2 : at - w / 2)).toFixed(3), width: +w.toFixed(3), est: true, ...(type === 'window' ? { sill: 0.9, top: 2.1 } : {}) })]); this.sel.op = o; this.step = 'pos'; this.update();
  }

  // ------------------------------------------------------------ alt panel
  dockDraw() {
    const D = this.dock, A = this.app, r = this.room, can = A.canEdit(), fl = docFloors(A.doc); D.className = 'dock'; this.info.replaceChildren();
    const area = this.list.reduce((s, q) => s + q.area, 0), simN = this.list.flatMap((q) => q.meas).filter((m) => m?.s === 'deneme').length;
    this.info.append(h('button', { class: 'pill', onclick: () => this._floors() }, ico('layers'), fl.find((f) => f.id === A.floor)?.name || 'Kat'), ...(this.list.length ? [h('span', { class: 'pill' }, `${this.list.length} oda · ${fmt(area, 1)} m²`)] : []), ...(simN ? [h('span', { class: 'pill sim' }, `${simN} deneme ölçüsü`)] : []));
    if (A.link?.state === 'pending') { D.replaceChildren(h('div', { class: 'hint' }, h('b', {}, 'Onay bekleniyor'), h('span', {}, 'Bilgisayardaki kişi "Telefon bağla" ekranından sizi onaylayınca plan burada açılacak.'))); return; }
    if (this.mode === 'ciz') { const c = h('input', { type: 'checkbox', checked: !!this.diag }); c.onchange = () => { this.diag = c.checked; }; D.replaceChildren(h('div', { class: 'hint' }, h('b', {}, 'Odanın çevresini parmağınızla çizin'), h('span', {}, 'Tek çizgide, başladığınız noktaya dönün. Eğri olması önemli değil.')), h('div', { class: 'row' }, h('label', { class: 'chk' }, c, ' Eğik duvar var'), h('button', { onclick: () => { this.mode = 'sec'; this.stroke = null; this.update(); } }, 'Vazgeç'))); return; }
    if (this.add) { const N = { door: ['Kapı', 'Kapının olduğu duvara dokunun.'], window: ['Pencere', 'Pencerenin olduğu duvara dokunun.'], stair: ['Merdiven', 'Merdivenin olacağı yere dokunun.'] }[this.add] || [ITEMS[this.add].name, 'Odada koyacağınız yere dokunun.']; D.replaceChildren(h('div', { class: 'head' }, h('div', { class: 'hint' }, h('b', {}, `${N[0]} ekle`), h('span', {}, N[1])), h('button', { onclick: () => { this.add = null; this.update(); } }, 'Vazgeç'))); return; }
    const it = this.fu && this.items().find((q) => q.id === this.fu); if (it) {
      D.replaceChildren(h('div', { class: 'head' }, h('div', {}, h('b', {}, ITEMS[it.type].name), h('small', {}, `${fmt(it.w, 2)} × ${fmt(it.d, 2)} m · yükseklik ${fmt(it.h, 2)} m`)), h('button', { class: 'x', 'aria-label': 'Kapat', onclick: () => { this.fu = null; this.update(); } }, '✕')),
        can ? h('div', { class: 'tools' }, btn('turn', 'Döndür', () => this._setItem(it, { rot: ((it.rot || 0) + 90) % 360 })), btn('copy', 'Çoğalt', () => { const id = rid('e'), { id: o, ...v } = it, a = ((it.rot || 0) * Math.PI) / 180; void o; const n = this._itemSnap({ ...v, x: it.x + Math.cos(a) * (it.w + 0.08), y: it.y + Math.sin(a) * (it.w + 0.08) }); this.app.edit((d) => [d.set(`e/${id}`, n)]); this.fu = id; this.update(); }), btn('edit', 'Ölçü', async () => { const v = await form(ITEMS[it.type].name, [{ key: 'w', label: 'En (m)', value: fmt(it.w, 2), num: true }, { key: 'd', label: 'Derinlik (m)', value: fmt(it.d, 2), num: true }, { key: 'h', label: 'Yükseklik (m)', value: fmt(it.h, 2), num: true }]); if (v) this._setItem(it, { w: Math.min(12, v.w), d: Math.min(12, v.d), h: Math.min(8, v.h) }, true); }), btn('del', 'Sil', () => { A.edit((d) => [d.set(`e/${it.id}`, null)]); this.fu = null; this.update(); })) : null, can ? h('small', { class: 'dim' }, 'Taşımak için tutup sürükleyin.') : null); return;
    }
    const s = this.st && this.stairs().find((q) => q.id === this.st); if (s) {
      const sp = stairSpec(s, this.H), k = fl.findIndex((f) => f.id === A.floor);
      D.replaceChildren(h('div', { class: 'head' }, h('div', {}, h('b', {}, 'Merdiven'), h('small', {}, `${s.shape === 'U' ? 'Dönüşlü' : 'Düz'} · ${sp.n} basamak · en ${fmt(sp.fw, 2)} m · kat yüksekliği ${fmt(this.H, 2)} m`)), h('button', { class: 'x', 'aria-label': 'Kapat', onclick: () => { this.st = null; this.update(); } }, '✕')),
        can ? h('div', { class: 'tools' }, btn('turn', 'Döndür', () => this._setStair(s, { rot: ((s.rot || 0) + 90) % 360 })), btn('stair', s.shape === 'U' ? 'Düz yap' : 'Dönüşlü yap', () => this._setStair(s, { shape: s.shape === 'U' ? 'duz' : 'U' })), btn('edit', 'Eni', async () => { const v = await form('Merdiven eni', [{ key: 'w', label: 'Bir kolun eni (m)', value: fmt(sp.fw, 2), num: true }]); if (v) this._setStair(s, { width: Math.min(3, Math.max(0.7, v.w)) }); }), btn('del', 'Sil', () => { A.edit((d) => [d.set(`s/${s.id}`, null)]); this.st = null; this.update(); })) : null,
        can ? h('small', { class: 'dim' }, 'Taşımak için merdiveni tutup sürükleyin.') : null, can && k === fl.length - 1 ? h('button', { onclick: () => this._newFloor() }, ico('plus'), 'Çıktığı üst katı ekle') : ''); return;
    }
    if (!r) {
      if (this.bg()) { D.replaceChildren(h('div', { class: 'hint' }, h('b', {}, 'Bilgisayardaki plan'), h('span', {}, 'Bu katın planı bilgisayarda hazırlanmış, buradan yalnız görülür. Telefondan ölçü almak için yeni kat açın.')), can ? h('div', { class: 'tools flat' }, btn('stair', 'Merdiven', () => { this.add = 'stair'; this.update(); })) : ''); return; }
      D.replaceChildren(...(this.list.length ? [] : [h('div', { class: 'hint' }, h('b', {}, can ? 'İlk odayı ekleyin' : 'Henüz oda yok'), can ? h('span', {}, 'Odanın kaba şeklini çizin, sonra duvarları sırayla ölçün.') : null)]), can ? h('div', { class: 'tools' }, btn('pen', 'Oda çiz', () => { this.mode = 'ciz'; this.sel = null; this.update(); }, 'pri'), btn('rect', 'Dikdörtgen', () => this._rect()), btn('cam', 'Fotoğraf', () => A.camera())) : '', can && this.list.length ? h('div', { class: 'tools flat' }, ...[['door', 'door', 'Kapı'], ['window', 'win', 'Pencere'], ['stair', 'stair', 'Merdiven']].map(([t, i, n]) => btn(i, n, () => { this.add = t; this.update(); })), btn('chair', 'Eşya', () => this.pickItem())) : ''); return;
    }
    if (!this.sel.edge) {
      const put = (t) => () => { const id = r.id; this.add = t; this.sel = { room: id, edge: null, op: null }; this.update(); }; const left = r.sol.status.filter((s) => s === 'estimated').length, nx = r.edges[r.sol.status.indexOf('estimated')] || r.edges[0];
      D.replaceChildren(h('div', { class: 'head' }, h('div', {}, h('b', {}, r.name), h('small', {}, `${fmt(r.area, 2)} m² · tavan ${fmt(r.h, 2)} m · ${left ? 'ölçülecek duvar var' : 'ölçüler tamam'}`)), h('button', { class: 'x', 'aria-label': 'Kapat', onclick: () => this.select(null) }, '✕')), this._warn(r),
        h('div', { class: 'tools' }, can ? btn('line', 'Ölç', () => this.select(r.id, nx.id), 'pri') : null, can ? btn('edit', 'Ad, tavan', () => this._edit(r)) : null, btn('cam', 'Fotoğraf', () => A.camera(r.id)), can ? btn('del', 'Sil', async () => { if (await confirm(`${r.name} silinsin mi?`, 'Oda, ölçüleri ve kapıları herkesten silinir. Geri al düğmesiyle dönebilirsiniz.', 'Sil')) { A.edit((d) => [d.set(`r/${r.id}/info`, null)]); this.select(null); } }) : null),
        can ? h('div', { class: 'tools flat' }, btn('door', 'Kapı', put('door')), btn('win', 'Pencere', put('window')), btn('chair', 'Eşya', () => this.pickItem()), btn('paint', 'Renk, zemin', () => this.lookSheet(r.id))) : null, can ? h('small', { class: 'dim' }, 'Odayı taşımak için içinden tutup sürükleyin.') : null); return;
    }
    const i = r.edges.findIndex((e) => e.id === this.sel.edge), m = r.meas[i], st = r.sol.status[i], n = r.edges.length, go = (d) => this.select(r.id, r.edges[(i + d + n) % n].id), op = this.sel.op && r.open.find((o) => o.id === this.sel.op);
    const LBL = { pos: 'Yeşil noktadan uzaklık', width: 'Genişlik', sill: 'Yerden alt kenar', top: 'Yerden üst kenar' };
    D.classList.add('measure');
    const headL = op ? h('div', {}, h('b', {}, op.type === 'window' ? 'Pencere' : 'Kapı'), h('small', {}, `${r.name} · duvar ${i + 1}`)) : h('div', {}, h('b', {}, `Duvar ${i + 1}`, h('i', {}, ` / ${n}`)), h('small', {}, r.name));
    const val = op ? h('div', { class: 'val' }, `${op.est ? '≈ ' : ''}${fmt(op[this.step], 2)} m`, h('small', {}, LBL[this.step])) : h('div', { class: `val ${st} ${m?.s === 'deneme' ? 'sim' : ''}` }, `${st === 'estimated' ? '≈ ' : ''}${fmt(r.sol.L[i], 3)} m`, h('small', {}, m ? `${SRC[m.s] || 'ölçüldü'}${m.who !== A.doc.actor ? ` · ${A.who(m.who).name}` : ''}` : st === 'computed' ? 'diğer duvarlardan hesaplandı' : 'henüz ölçülmedi'));
    const opens = r.open.filter((o) => o.side === i);
    D.replaceChildren(h('div', { class: 'head' }, op ? null : h('button', { class: 'nav', 'aria-label': 'Önceki duvar', onclick: () => go(-1) }, ico('prev')), headL, val, op ? null : h('button', { class: 'nav', 'aria-label': 'Sonraki duvar', onclick: () => go(1) }, ico('next')), h('button', { class: 'x', 'aria-label': 'Kapat', onclick: () => (op ? ((this.sel.op = null), this.update()) : this.select(r.id)) }, '✕')),
      op && can ? h('small', { class: 'dim' }, 'Duvar boyunca sürükleyebilir ya da ölçüsünü yazabilirsiniz.') : null,
      op ? h('div', { class: 'chips' }, ...(op.type === 'window' ? ['pos', 'width', 'sill', 'top'] : ['pos', 'width']).map((k) => h('button', { class: this.step === k ? 'on' : '', onclick: () => { this.step = k; this.update(); } }, `${{ pos: 'Uzaklık', width: 'Genişlik', sill: 'Alt', top: 'Üst' }[k]} ${fmt(op[k], 2)}`)), can ? h('button', { onclick: () => { A.edit((d) => [d.set(`r/${r.id}/o/${op.id}`, null)]); this.sel.op = null; this.update(); } }, 'Sil') : null) : this._conflict(r, i) || this._warn(r),
      ...(can ? [this._input(), op ? '' : h('div', { class: 'tools flat' }, btn('door', 'Kapı', () => this._addOpen('door')), btn('win', 'Pencere', () => this._addOpen('window')), btn('cam', 'Fotoğraf', () => A.camera(r.id, this.sel.edge)), m ? btn('del', 'Ölçüyü sil', () => { A.edit((d) => writeMeasure(d, r.id, this.sel.edge, null)); this.update(); }) : btn('bt', A.device() ? 'Cihaz bağlı' : 'Metre bağla', openDevices))] : []),
      opens.length && !op ? h('div', { class: 'chips' }, ...opens.map((o) => h('button', { onclick: () => { this.sel.op = o.id; this.step = 'pos'; this.update(); } }, ico(o.type === 'window' ? 'win' : 'door'), `${o.est ? '≈ ' : ''}${fmt(o.width, 2)} m`))) : '');
  }
  _input() { return measureInput(this.app, () => this.update()); }
  _warn(r) { if (r.sol.ok || !r.edges.some((e) => e.len > 0)) return ''; return h('div', { class: 'warn' }, r.sol.gap >= 0.02 ? `Ölçüler kapanmıyor: ${fmt(r.sol.gap * 100, 1)} cm fark var. Bir duvarı yeniden ölçün.` : 'Ölçüler bu şekle uymuyor. Son ölçüyü kontrol edin.'); }
  _conflict(r, i) { const m = r.meas[i]; if (!m?.conflict) return null; return h('div', { class: 'warn' }, 'Bu duvar farklı ölçüldü. Doğru olanı seçin:', h('div', { class: 'chips' }, ...m.all.map((q) => h('button', { disabled: !this.app.canEdit(), onclick: () => { this.app.edit((d) => writeMeasure(d, r.id, r.edges[i].id, q.v, q.s === 'deneme' ? 'deneme' : 'onay', true)); this.update(); } }, `${this.app.who(q.who).name}: ${fmt(q.v, 3)} m`)))); }
  async _edit(r) { const v = await form('Oda bilgileri', [{ key: 'name', label: 'Ad', value: r.name }, { key: 'h', label: 'Tavan yüksekliği (m)', value: fmt(r.h, 2), num: true }, { key: 'kind', label: 'Tür', value: r.kind, options: [['oda', 'Oda'], ['koridor', 'Koridor']] }]); if (v) { this.app.edit((d) => [d.set(`r/${r.id}/info`, { name: v.name || r.name, kind: v.kind, h: v.h, floor: r.floor })]); this.update(); } }
  _floors() { const A = this.app, fl = docFloors(A.doc); sheet((close) => h('div', { class: 'stack' }, h('h2', {}, 'Katlar'), ...fl.map((f) => h('button', { class: `item ${f.id === A.floor ? 'on' : ''}`, onclick: () => { A.setFloor(f.id); this.sel = null; this.update(); this.fit(); close(); } }, ico('layers'), h('span', {}, f.name), h('small', {}, `${docRooms(A.doc, f.id).length} oda`))), A.canEdit() ? h('button', { onclick: () => { close(); this._newFloor(); } }, ico('plus'), 'Kat ekle') : null)); }
  async _newFloor() { const A = this.app, fl = docFloors(A.doc); { { const v = await form('Yeni kat', [{ key: 'name', label: 'Kat adı', value: `${fl.length}. kat` }, { key: 'h', label: 'Kat yüksekliği (m)', value: '3,00', num: true }]); if (!v) return; const id = rid('f'); A.edit((d) => [...(d.list('f/').length ? [] : [d.set('f/f1', { name: 'Zemin kat', h: 3, i: 0 })]), d.set(`f/${id}`, { name: v.name || 'Kat', h: v.h, i: Math.max(...fl.map((f) => f.i || 0)) + 1 })]); A.setFloor(id); this.sel = this.st = null; this.update(); this.fit(); } } }

  // ------------------------------------------------------------ çizim
  _drawItem(g, S, s) {
    const on = s.id === this.fu, p = furnPoly(s).map(S), flat = ITEMS[s.type].flat, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); g.fillStyle = on ? '#dfe9fc' : flat ? '#f3ebe4' : '#ece7df'; g.fill(); g.strokeStyle = on ? COL.active : '#9a8f80'; g.lineWidth = on ? 3 : 1.5; g.stroke();
    if (!flat) { const a = mid(p[0], p[3]), b = mid(p[1], p[2]), k = 0.12; g.lineWidth = on ? 3 : 2.5; g.beginPath(); g.moveTo(p[0][0] + (p[3][0] - p[0][0]) * k, p[0][1] + (p[3][1] - p[0][1]) * k); g.lineTo(p[1][0] + (p[2][0] - p[1][0]) * k, p[1][1] + (p[2][1] - p[1][1]) * k); g.stroke(); void a; void b; } // kalın çizgi: eşyanın arkası
    const c = mid(p[0], p[2]), w = Math.max(...p.map((q) => q[0])) - Math.min(...p.map((q) => q[0])), t = ITEMS[s.type].name.split(/ \(| \+| \//)[0]; g.font = '11px system-ui, Roboto, sans-serif'; if (g.measureText(t).width < w - 6) { g.fillStyle = on ? COL.active : '#6b6257'; g.textAlign = 'center'; g.fillText(t, c[0], c[1] + 4); g.textAlign = 'left'; }
  }
  _drawStair(g, S, s) {
    const on = s.id === this.st, sp = stairSpec(s, this.H), P = (u, v) => S(toWorld(s, sp, u, v)), R = (a, b, c, d) => { g.beginPath(); [[a, b], [c, b], [c, d], [a, d]].forEach((q, i) => (i ? g.lineTo(...P(...q)) : g.moveTo(...P(...q)))); g.closePath(); };
    R(0, 0, sp.W, sp.D); g.fillStyle = on ? '#dfe9fc' : '#fff'; g.fill(); g.strokeStyle = on ? COL.active : COL.soft; g.lineWidth = 1.2; for (const q of stairSteps(sp)) { R(q.u0, q.v0, q.u1, q.v1); g.stroke(); } g.lineWidth = on ? 3.5 : 2; R(0, 0, sp.W, sp.D); g.stroke();
    // çıkış yönü oku
    const path = sp.shape === 'duz' ? [[sp.W / 2, 0.15], [sp.W / 2, sp.D - 0.2]] : [[sp.W - sp.fw / 2, 0.15], [sp.W - sp.fw / 2, sp.D - sp.fw / 2], [sp.fw / 2, sp.D - sp.fw / 2], [sp.fw / 2, sp.exitV + 0.1]], q = path.map((k) => P(...k)), e = q[q.length - 1], b = q[q.length - 2], a = Math.atan2(e[1] - b[1], e[0] - b[0]); g.strokeStyle = g.fillStyle = on ? COL.active : COL.ink; g.lineWidth = 2; g.beginPath(); q.forEach((k, i) => (i ? g.lineTo(...k) : g.moveTo(...k))); g.stroke(); g.beginPath(); g.moveTo(e[0] + Math.cos(a) * 9, e[1] + Math.sin(a) * 9); g.lineTo(e[0] + Math.cos(a + 2.3) * 8, e[1] + Math.sin(a + 2.3) * 8); g.lineTo(e[0] + Math.cos(a - 2.3) * 8, e[1] + Math.sin(a - 2.3) * 8); g.fill();
  }
  draw(g, W, H) {
    const C = this.cv, S = (p) => C.toScreen(p[0], p[1]); if (!(C.scale > 0)) return;
    let st = 1; while (st * C.scale < 26) st *= 5; for (const [q, col] of [[st / 5, '#f2f4f7'], [st, '#e3e8ee']]) { if (q * C.scale < 9) continue; g.strokeStyle = col; g.lineWidth = 1; g.beginPath(); const [x0, y1] = C.toWorld(0, 0), [x1, y0] = C.toWorld(W, H); for (let x = Math.ceil(x0 / q) * q; x <= x1; x += q) { const [a] = S([x, 0]); g.moveTo(a, 0); g.lineTo(a, H); } for (let y = Math.ceil(y0 / q) * q; y <= y1; y += q) { const [, b] = S([0, y]); g.moveTo(0, b); g.lineTo(W, b); } g.stroke(); }
    const bg = this.bg(); if (bg) { g.strokeStyle = COL.ink; g.lineWidth = 2; g.beginPath(); for (const [a, b, c, d] of bg.w) { g.moveTo(...S([a, b])); g.lineTo(...S([c, d])); } g.stroke(); }
    this.labels = new Map(); const peers = this.app.peers().filter((p) => p.tab === 'plan' && p.room);
    const tags = [], placed = [], late = [];
    const order = [...(this.list || [])].sort((a, b) => (a.id === this.sel?.room) - (b.id === this.sel?.room));
    for (const r of order) {
      const on = r.id === this.sel?.room, d = this.shift?.id === r.id ? this.shift.d : [0, 0], v = r.verts.map(([x, y]) => [x + d[0], y + d[1]]), pt = v.map(S);
      g.beginPath(); pt.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fillStyle = on ? '#eaf1fd' : '#f6f8fa'; g.fill();
      for (let i = 0; i < pt.length; i++) {
        const a = pt[i], b = pt[(i + 1) % pt.length], e = r.edges[i], s = r.sol.status[i], m = r.meas[i], act = on && this.sel.edge === e.id, who = peers.find((p) => p.edge === e.id);
        if (who) { g.strokeStyle = who.color; g.globalAlpha = 0.45; g.lineWidth = 15; g.lineCap = 'round'; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.globalAlpha = 1; }
        const fl = this.flash?.id === e.id ? Math.max(0, 1 - (performance.now() - this.flash.at) / 600) : 0; if (fl) { g.strokeStyle = `rgba(31,95,214,${fl * 0.45})`; g.lineWidth = 8 + 20 * (1 - fl); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
        g.setLineDash(s === 'estimated' ? [7, 6] : []); g.strokeStyle = act ? COL.active : m?.conflict ? COL.bad : s === 'estimated' ? COL.faint : COL.ink; g.lineWidth = act ? 6 : on ? 4 : 3.2; g.lineCap = 'round'; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.setLineDash([]);
        for (const o of r.open.filter((q) => q.side === i).map((q) => (this.mvOp?.id === q.id ? { ...q, pos: this.mvOp.pos } : q))) late.push(() => { const L = r.sol.L[i] || 1, P = (t) => [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L], p = P(o.pos), q = P(o.pos + o.width), hot = on && this.sel.op === o.id; g.lineCap = 'butt'; g.strokeStyle = on ? '#eaf1fd' : '#f6f8fa'; g.lineWidth = act ? 9 : 7; g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); g.strokeStyle = hot ? COL.active : o.type === 'window' ? COL.win : COL.door; g.lineWidth = o.type === 'window' ? 3 : 2; if (o.type === 'window') { g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); } else { const R = Math.hypot(q[0] - p[0], q[1] - p[1]), an = Math.atan2(q[1] - p[1], q[0] - p[0]); g.beginPath(); g.arc(p[0], p[1], R, an - Math.PI / 2, an); g.stroke(); g.beginPath(); g.moveTo(...p); g.lineTo(p[0] + Math.cos(an - Math.PI / 2) * R, p[1] + Math.sin(an - Math.PI / 2) * R); g.stroke(); } });
        if (act) { g.fillStyle = '#2b9a5b'; g.beginPath(); g.arc(a[0], a[1], 8, 0, 7); g.fill(); const an = Math.atan2(b[1] - a[1], b[0] - a[0]), x = a[0] + (b[0] - a[0]) * 0.72, y = a[1] + (b[1] - a[1]) * 0.72; g.fillStyle = COL.active; g.beginPath(); g.moveTo(x + Math.cos(an) * 13, y + Math.sin(an) * 13); g.lineTo(x + Math.cos(an + 2.4) * 13, y + Math.sin(an + 2.4) * 13); g.lineTo(x + Math.cos(an - 2.4) * 13, y + Math.sin(an - 2.4) * 13); g.fill(); }
      }
      for (const p of pt) { g.fillStyle = '#fff'; g.strokeStyle = on ? COL.ink : COL.soft; g.lineWidth = 2; g.beginPath(); g.arc(p[0], p[1], on ? 4.5 : 3, 0, 7); g.fill(); g.stroke(); }
      if (!this.sel || on || C.scale > 45) for (let i = 0; i < pt.length; i++) {
        const a = pt[i], b = pt[(i + 1) % pt.length], e = r.edges[i], act = on && this.sel.edge === e.id, len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 40 && !act) continue; tags.push({ r, i, e, act, on, len, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n: [-e.dir[1], -e.dir[0]], vert: Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]) });
      }
      const c = S(centroid(v)), ww = Math.max(...pt.map((p) => p[0])) - Math.min(...pt.map((p) => p[0])); if (ww > 110) { placed.push([c[0], c[1] + 4, r.name.length * 8 + 8, 38]); g.textAlign = 'center'; g.fillStyle = COL.ink; g.font = '600 14px system-ui, Roboto, sans-serif'; g.fillText(r.name, c[0], c[1] - 1); g.fillStyle = COL.soft; g.font = '12px system-ui, Roboto, sans-serif'; g.fillText(`${fmt(r.area, 1)} m²`, c[0], c[1] + 15); g.textAlign = 'left'; }
      const pr = peers.filter((p) => p.room === r.id); pr.forEach((p, k) => tag(g, c[0], c[1] + 36 + k * 24, p.name, p.color, '#fff', 12));
    }
    late.forEach((f) => f()); for (const s of this.items()) this._drawItem(g, S, this.mvFu?.id === s.id ? this.mvFu : s); for (const r of order) for (const o of r.open) { const A = r.verts[o.side], d = r.edges[o.side].dir, m = S([A[0] + d[0] * (o.pos + o.width / 2) - d[1] * o.width * 0.4, A[1] + d[1] * (o.pos + o.width / 2) + d[0] * o.width * 0.4]), z = Math.max(14, o.width * C.scale); if (o.type !== 'window') placed.push([...m, z, z]); } for (const s of this.stairs()) this._drawStair(g, S, this.mvSt?.id === s.id ? this.mvSt : s);
    // ölçü etiketleri: önce odanın içi, yer yoksa dışı denenir; üst üste binecekse yazılmaz (seçili duvar hep yazılır)
    for (const q of tags.sort((a, b) => b.act - a.act || b.on - a.on || b.len - a.len)) {
      const { r, i, e, act } = q, s = r.sol.status[i], m = r.meas[i], text = `${s === 'estimated' ? '≈ ' : ''}${fmt(r.sol.L[i], 2)}`, px = q.on ? 13 : 12, w = text.length * px * 0.58 + 16, hh = px + 12, off = q.vert ? w / 2 + 7 : 18; let at = null;
      for (const k of q.on ? [-1, 1] : [1]) { const x = q.m[0] + q.n[0] * off * k, y = q.m[1] + q.n[1] * off * k; if (!placed.some((b) => Math.abs(b[0] - x) < (b[2] + w) / 2 && Math.abs(b[1] - y) < (b[3] + hh) / 2)) { at = [x, y]; break; } }
      if (!at && act) at = [q.m[0] + q.n[0] * off, q.m[1] + q.n[1] * off]; if (!at) continue; placed.push([...at, w, hh]); this.labels.set(e.id, at);
      // dolu etiket = ölçüldü, açık etiket = hesaplandı ya da tahmini
      const solid = act || m; tag(g, ...at, text, act ? COL.active : m?.conflict ? COL.bad : m?.s === 'deneme' ? COL.sim : m ? COL.ink : '#e4e9ef', solid ? '#fff' : COL.soft, px);
    }
    for (const c of this.app.doc.get(`cams/${this.app.floor}`) || []) { const p = S([c.x, c.y]), y = (-c.yaw * Math.PI) / 180, f = (Math.min(c.hfov, 359) * Math.PI) / 360, R = Math.min(70, 2.2 * C.scale); g.fillStyle = 'rgba(214,140,20,.16)'; g.beginPath(); g.moveTo(...p); g.arc(p[0], p[1], R, y - f, y + f); g.fill(); g.fillStyle = '#b26a00'; g.beginPath(); g.arc(p[0], p[1], 6, 0, 7); g.fill(); if (C.scale > 28) { g.font = '600 11px system-ui, Roboto, sans-serif'; g.fillText(c.name, p[0] + 9, p[1] - 7); } }
    if (this.stroke?.length > 1) { g.strokeStyle = COL.active; g.lineWidth = 4; g.lineJoin = g.lineCap = 'round'; g.beginPath(); this.stroke.forEach((p, i) => (i ? g.lineTo(...S(p)) : g.moveTo(...S(p)))); g.stroke(); }
  }
}
