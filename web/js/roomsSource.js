// Oda oda kurulum: kat planı yoksa ev / depo / işletme odalar ve koridorlar ölçülerek kurulur.
// İki tür oda vardır: dikdörtgen (form ile ölçü) ve çokgen ("Çizerek ölç" ile duvar duvar ölçülmüş).
// Yeni dikdörtgen oda, mevcut bir odanın duvarına tıklanarak o duvarın dışına bitişik eklenir.
// Bir odadaki kapı, ona bitişik (paralel, 30 cm'den yakın) komşu odanın duvarında da otomatik boşluk açar.
import { markExteriorDoors } from './site.js';
import { Canvas2D, segDist } from './editor2d.js';
import { h, ask, toast, fmt, pickFiles, readFileAsDataURL, shrinkImage, confirmBox, busy, safeImg } from './ui.js';
import { uid, pointInPolygon } from './geometry.js';
import { hub, parseMeasurement, deviceDialog } from './measure.js';
import { t } from './i18n.js';

const SIDES = { S: 'Alt (güney)', N: 'Üst (kuzey)', W: 'Sol (batı)', E: 'Sağ (doğu)' };
const OPP = { S: 'N', N: 'S', W: 'E', E: 'W' };
const WALL_T = 0.1;
const NEAR = 0.3; // komşu duvar sayılma mesafesi (m)

/** Odanın kenarları: başlangıç, yön, uzunluk, içe bakan normal, anahtar (S/N/W/E ya da kenar no). */
export function roomEdges(r) {
  if (r.poly) {
    const v = r.poly, n = v.length;
    return v.map(([ax, ay], i) => {
      const [bx, by] = v[(i + 1) % n];
      const len = Math.hypot(bx - ax, by - ay) || 1e-9;
      const dx = (bx - ax) / len, dy = (by - ay) / len;
      return { key: i, ax, ay, bx, by, dx, dy, len, nx: -dy, ny: dx }; // saat yönü tersi: iç taraf solda
    });
  }
  const e = (key, ax, ay, dx, dy, len, nx, ny) => ({ key, ax, ay, bx: ax + dx * len, by: ay + dy * len, dx, dy, len, nx, ny });
  return [
    e('S', r.x, r.y, 1, 0, r.w, 0, 1), e('N', r.x, r.y + r.d, 1, 0, r.w, 0, -1),
    e('W', r.x, r.y, 0, 1, r.d, 1, 0), e('E', r.x + r.w, r.y, 0, 1, r.d, -1, 0),
  ];
}

export function roomPoly(r) {
  return r.poly ? r.poly : [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.d], [r.x, r.y + r.d]];
}

function roomBounds(r) {
  const p = roomPoly(r);
  return { minx: Math.min(...p.map((q) => q[0])), maxx: Math.max(...p.map((q) => q[0])), miny: Math.min(...p.map((q) => q[1])), maxy: Math.max(...p.map((q) => q[1])) };
}

export const DOOR_TOP = 2.1;
export const WIN_DEFAULT = { width: 1.2, sill: 0.9, top: 2.1 };
const isWin = (o) => o.type === 'window';

/** Tüm odalardaki kapıların dünya koordinatındaki doğru parçaları (bitişik odanın duvarını da açar). */
export function doorSegments(rooms) {
  const out = [];
  for (const r of rooms) {
    const edges = roomEdges(r);
    for (const d of r.doors || []) {
      if (isWin(d)) continue;
      const e = edges.find((q) => q.key === d.side);
      if (!e) continue;
      const a = Math.max(0, d.pos), b = Math.min(e.len, d.pos + d.width);
      if (b <= a) continue;
      out.push({ room: r.id, key: d.side, x1: e.ax + e.dx * a, y1: e.ay + e.dy * a, x2: e.ax + e.dx * b, y2: e.ay + e.dy * b, dx: e.dx, dy: e.dy, width: d.width });
    }
  }
  return out;
}

/** Kenar üzerindeki açıklıklar: kendi kapı/pencereleri + bitişik odadaki kapıların izdüşümü. [{a,b,type,sill,top}] */
export function edgeOpenings(r, e, doorSegs) {
  const out = [];
  for (const o of r.doors || []) {
    if (String(o.side) !== String(e.key)) continue;
    const a = Math.max(0, o.pos), b = Math.min(e.len, o.pos + o.width);
    if (b > a + 1e-3) out.push({ a, b, type: o.type || 'door', sill: o.sill ?? WIN_DEFAULT.sill, top: o.top ?? WIN_DEFAULT.top });
  }
  for (const s of doorSegs) {
    if (s.room === r.id) continue;
    if (Math.abs(s.dx * e.dy - s.dy * e.dx) > 0.02) continue; // paralel değil
    const mx = (s.x1 + s.x2) / 2 - e.ax, my = (s.y1 + s.y2) / 2 - e.ay;
    if (Math.abs(mx * e.nx + my * e.ny) > NEAR) continue; // uzak
    const t1 = (s.x1 - e.ax) * e.dx + (s.y1 - e.ay) * e.dy, t2 = (s.x2 - e.ax) * e.dx + (s.y2 - e.ay) * e.dy;
    const a = Math.max(0, Math.min(t1, t2)), b = Math.min(e.len, Math.max(t1, t2));
    if (b > a + 1e-3) out.push({ a, b, type: 'door' });
  }
  return out.sort((p, q) => p.a - q.a);
}

/** Açıklıklar çıkarılmış tam yükseklikteki duvar parçaları. */
export function piecesFrom(len, openings) {
  const out = [];
  let t = 0;
  for (const o of openings) { if (o.a > t + 1e-3) out.push([t, o.a]); t = Math.max(t, o.b); }
  if (len > t + 1e-3) out.push([t, len]);
  return out;
}

/** Bir doğru boyunca duvarları, lento / parapet parçalarını ve camları üretir. */
function emitLine(walls, glass, ax, ay, dx, dy, len, openings, H, doors = null) {
  const seg = (a, b, extra) => ({ x1: ax + dx * a, y1: ay + dy * a, x2: ax + dx * b, y2: ay + dy * b, t: WALL_T, ...extra });
  for (const [a, b] of piecesFrom(len, openings)) walls.push(seg(a, b, { h: H }));
  for (const o of openings) {
    if (o.type === 'window') {
      const sill = Math.max(0, Math.min(o.sill, H - 0.2)), top = Math.max(sill + 0.1, Math.min(o.top, H));
      if (sill > 0.01) walls.push(seg(o.a, o.b, { h: sill, kind: 'sill' }));
      if (H - top > 0.01) walls.push(seg(o.a, o.b, { z: top, h: H - top, kind: 'lintel' }));
      glass.push({ ...seg(o.a, o.b, {}), z: sill, h: top - sill });
    } else {
      if (doors) doors.push(seg(o.a, o.b, { width: o.b - o.a }));
      if (o.b - o.a <= 2.0 && H - DOOR_TOP > 0.05) walls.push(seg(o.a, o.b, { z: DOOR_TOP, h: H - DOOR_TOP, kind: 'lintel' }));
    }
  }
}

export function roomsToModel(state) {
  const rooms = state.rooms;
  if (!rooms.length) throw new Error('Henüz oda eklenmedi.');
  const walls = [], areas = [], glass = [], rawDoors = [];
  const doorSegs = doorSegments(rooms);
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const r of rooms) {
    for (const e of roomEdges(r)) {
      const ox = (e.nx * WALL_T) / 2, oy = (e.ny * WALL_T) / 2; // duvar oda içine kaydırılır (komşu duvarla çakışmasın)
      emitLine(walls, glass, e.ax + ox, e.ay + oy, e.dx, e.dy, e.len, edgeOpenings(r, e, doorSegs), r.h || 2.8, rawDoors);
    }
    areas.push(roomPoly(r));
    const b = roomBounds(r);
    minx = Math.min(minx, b.minx); miny = Math.min(miny, b.miny); maxx = Math.max(maxx, b.maxx); maxy = Math.max(maxy, b.maxy);
  }
  // iç duvarlar
  const hMax = Math.max(...rooms.map((r) => r.h || 2.8));
  for (const iw of state.inner || []) {
    const L = Math.hypot(iw.x2 - iw.x1, iw.y2 - iw.y1);
    if (L < 0.05) continue;
    emitLine(walls, glass, iw.x1, iw.y1, (iw.x2 - iw.x1) / L, (iw.y2 - iw.y1) / L, L, innerOpenings(iw, L), iw.h || hMax, rawDoors);
  }
  const doors = markExteriorDoors(rawDoors, areas);
  return { walls, glass, doors, lines: [], areas, bounds: { minx, miny, maxx, maxy }, floorImage: null, rooms, labels: [...(state.labels || []), ...autoLabels(state)] };
}

/** Ad verilmemiş odalarda oda adı etiket sayılır: "Banyo" adlı oda da mahremiyet alanıdır. */
function autoLabels(state) {
  const used = state.labels || [];
  return state.rooms.filter((r) => r.name && !used.some((l) => l.room === r.id || pointInPolygon(l.x, l.y, roomPoly(r))))
    .map((r) => { const [x, y] = labelPoint(r); return { x, y, text: r.name, area: Math.abs(polyArea(roomPoly(r))), room: r.id }; });
}

/** Etiket için çokgenin içinde, kenarlardan en uzak (yaklaşık) nokta. */
function labelPoint(r) {
  const poly = roomPoly(r), b = roomBounds(r);
  if (!r.poly) return [(b.minx + b.maxx) / 2, (b.miny + b.maxy) / 2];
  let best = [poly[0][0], poly[0][1]], bd = -1;
  for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) {
    const x = b.minx + ((b.maxx - b.minx) * i) / 12, y = b.miny + ((b.maxy - b.miny) * j) / 12;
    if (!pointInPolygon(x, y, poly)) continue;
    let d = Infinity;
    for (let k = 0; k < poly.length; k++) {
      const [ax, ay] = poly[k], [bx, by] = poly[(k + 1) % poly.length];
      d = Math.min(d, segDist(x, y, ax, ay, bx, by).d);
    }
    if (d > bd) { bd = d; best = [x, y]; }
  }
  return best;
}

export function innerOpenings(iw, L) {
  return (iw.doors || []).map((o) => ({ a: Math.max(0, o.pos), b: Math.min(L, o.pos + o.width), type: o.type || 'door', sill: o.sill ?? WIN_DEFAULT.sill, top: o.top ?? WIN_DEFAULT.top }))
    .filter((o) => o.b > o.a + 1e-3).sort((p, q) => p.a - q.a);
}

function innerPieces(iw, L) { return piecesFrom(L, innerOpenings(iw, L)); }

function rayHit(px, py, dx, dy, segs, skip) {
  let best = Infinity;
  for (const s of segs) {
    if (s === skip) continue;
    const ex = s.bx - s.ax, ey = s.by - s.ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const fx = s.ax - px, fy = s.ay - py;
    const t = (fx * ey - fy * ex) / den, u = (fx * dy - fy * dx) / den;
    if (t > 0.05 && t < best && u >= -1e-6 && u <= 1 + 1e-6) best = t;
  }
  return best;
}

function polyArea(p) {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]);
  return a / 2;
}

function moveRoom(r, dx, dy) {
  if (r.poly) r.poly = r.poly.map(([x, y]) => [x + dx, y + dy]);
  else { r.x += dx; r.y += dy; }
}

export class RoomsEditor {
  constructor(container, panel, onChange, { openSketch, on3d } = {}) {
    this.onChange = onChange;
    this.openSketch = openSketch;
    this.on3d = on3d;
    this.selInner = null;
    this.mtarget = 'pos';
    hub.on((v) => this._onMeasure(v));
    this.panel = panel;
    this.root = h('div', { class: 'editor' });
    this.bar = h('div', { class: 'editor-bar' });
    this.hint = h('div', { class: 'editor-hint' });
    this.stage = h('div', { class: 'editor-stage' });
    this.root.append(this.bar, this.stage, this.hint);
    container.append(this.root);
    this.cv = new Canvas2D(this.stage);
    this.cv.draw = (g) => this._draw(g);
    this.state = { rooms: [], inner: [], height: 2.8, total: { w: null, d: null } };
    this.sel = null;
    this.mode = 'none';
    this.hover = null;
    this.drag = null;
    this.bar.append(
      h('button', { class: 'primary', onclick: () => this.openSketch?.(null) }, '✎ Oda / dış hat çiz'),
      h('button', { onclick: () => this.startInner() }, '┃ İç duvar'),
      h('button', { onclick: () => this.startOpening('door') }, '🚪 Kapı'),
      h('button', { onclick: () => this.startOpening('window') }, '🪟 Pencere'),
      h('button', { onclick: () => this.startLabel() }, '🏷 Alana ad ver'),
      h('button', { onclick: () => this.addRoom('oda') }, '+ Oda (form)'),
      h('button', { onclick: () => this.addRoom('koridor') }, '+ Koridor (form)'),
      h('button', { onclick: () => this.fit() }, 'Sığdır'),
    );
    this._bind();
    this.renderPanel();
    this._setHint();
  }

  show(v) { this.root.hidden = !v; if (v) { this.cv.resize(); this.fit(); } }

  getState() { return JSON.parse(JSON.stringify(this.state)); }
  setState(s) {
    this.state = { rooms: [], inner: [], height: 2.8, total: { w: null, d: null }, ...(s || {}) };
    if (!this.state.inner) this.state.inner = [];
    this.sel = this.state.rooms[0]?.id || null;
    this.selInner = null;
    this.renderPanel(); this.fit();
  }

  room(id) { return this.state.rooms.find((r) => r.id === id); }
  polyOf(r) { return roomPoly(r); }

  /** Tüm duvar çizgileri (oda kenarları + iç duvarlar) ve açıklıkları. */
  _wallLines() {
    const out = [];
    const ds = doorSegments(this.state.rooms);
    for (const r of this.state.rooms) for (const e of roomEdges(r)) {
      out.push({ owner: r, inner: null, key: e.key, ax: e.ax, ay: e.ay, dx: e.dx, dy: e.dy, len: e.len, nx: e.nx, ny: e.ny, openings: edgeOpenings(r, e, ds), list: r.doors });
    }
    for (const iw of this.state.inner) {
      const L = Math.hypot(iw.x2 - iw.x1, iw.y2 - iw.y1) || 1e-9;
      out.push({ owner: iw, inner: iw, key: null, ax: iw.x1, ay: iw.y1, dx: (iw.x2 - iw.x1) / L, dy: (iw.y2 - iw.y1) / L, len: L, nx: -(iw.y2 - iw.y1) / L, ny: (iw.x2 - iw.x1) / L, openings: innerOpenings(iw, L), list: iw.doors });
    }
    return out;
  }

  /** Tıklanan noktanın içinde bulunduğu, duvarlarla çevrili alan: ağırlık merkezi ve alanı (kapılar kapalı sayılır). */
  _region(x, y) {
    if (!this.state.rooms.length) return null;
    const b = roomsToModel(this.state).bounds;
    const k = Math.min(20, 1600 / Math.max(b.maxx - b.minx, b.maxy - b.miny, 1));
    const W = Math.ceil((b.maxx - b.minx) * k) + 4, H = Math.ceil((b.maxy - b.miny) * k) + 4;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const P = (px, py) => [(px - b.minx) * k + 2, (b.maxy - py) * k + 2];
    g.fillStyle = '#fff';
    for (const r of this.state.rooms) { g.beginPath(); roomPoly(r).forEach(([px, py], i) => { const [u, v] = P(px, py); i ? g.lineTo(u, v) : g.moveTo(u, v); }); g.closePath(); g.fill(); }
    g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath();
    for (const l of this._wallLines()) { const [u, v] = P(l.ax, l.ay), [u2, v2] = P(l.ax + l.dx * l.len, l.ay + l.dy * l.len); g.moveTo(u, v); g.lineTo(u2, v2); }
    g.stroke();
    const d = g.getImageData(0, 0, W, H).data;
    const [sx, sy] = P(x, y).map(Math.floor);
    const white = (i) => d[i * 4] > 200;
    let start = sy * W + sx;
    if (sx < 0 || sy < 0 || sx >= W || sy >= H || !white(start)) return null;
    const seen = new Uint8Array(W * H), q = [start];
    seen[start] = 1;
    let n = 0, mx = 0, my = 0;
    while (q.length) {
      const i = q.pop(), px = i % W, py = (i - px) / W;
      n++; mx += px; my += py;
      for (const j of [px > 0 ? i - 1 : -1, px < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && !seen[j] && white(j)) { seen[j] = 1; q.push(j); }
    }
    let cx = mx / n, cy = my / n;
    // ağırlık merkezi alanın dışına düşerse (L biçimi) tıklanan noktayı kullan
    const ci = Math.round(cy) * W + Math.round(cx);
    if (!seen[ci]) { cx = sx; cy = sy; }
    return { x: b.minx + (cx - 2) / k, y: b.maxy - (cy - 2) / k, area: n / (k * k) };
  }

  _refreshLabels() {
    for (const lb of this.state.labels || []) { const r = this._region(lb.x, lb.y); if (r) lb.area = r.area; }
  }

  _labelAt(sx, sy) {
    for (const lb of this.state.labels || []) {
      const [x, y] = this.cv.toScreen(lb.x, lb.y);
      if (Math.abs(sx - x) < 60 && Math.abs(sy - y) < 16) return lb;
    }
    return null;
  }

  /** Alana ad ver: tıklanan noktada yazı kutusu açılır. */
  editLabel(x, y, existing = null) {
    const reg = existing ? { x: existing.x, y: existing.y, area: existing.area } : this._region(x, y);
    if (!reg) { toast('Bir odanın içine tıklayın.', 'warn'); return; }
    this.stage.querySelector('.label-input')?.remove();
    const [sx, sy] = this.cv.toScreen(reg.x, reg.y);
    const inp = h('input', { class: 'label-input', value: existing?.text || '', placeholder: 'Alanın adı (ör. Mutfak)' });
    Object.assign(inp.style, { left: `${sx - 90}px`, top: `${sy - 16}px` });
    this.stage.append(inp);
    const born = performance.now();
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
    let done = false;
    const finish = (save) => {
      if (done) return; done = true;
      const text = inp.value.trim();
      inp.remove();
      if (!save) return;
      if (!this.state.labels) this.state.labels = [];
      if (existing) {
        if (text) existing.text = text; else this.state.labels = this.state.labels.filter((q) => q !== existing);
      } else if (text) {
        const room = this.state.rooms.find((r) => pointInPolygon(reg.x, reg.y, roomPoly(r)));
        this.state.labels.push({ id: uid('ad'), x: reg.x, y: reg.y, text, area: reg.area, room: room?.id });
      }
      this.mode = 'none'; this.cv.cv.style.cursor = '';
      this._changed();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); e.stopPropagation(); });
    inp.addEventListener('blur', () => {
      if (performance.now() - born < 400) { setTimeout(() => inp.focus(), 0); return; } // tıklamanın kalanı odağı çalmasın
      finish(true);
    });
  }

  // ------------------------------------------------------------------ kapı / pencere
  startOpening(type) {
    if (!this.state.rooms.length) { toast('Önce odayı çizin.', 'warn'); return; }
    this.mode = 'opening'; this.openType = type; this.hover = null; this.cv.cv.style.cursor = 'crosshair';
    this._setHint(); this.cv.redraw();
  }

  startLabel() {
    if (!this.state.rooms.length) { toast('Önce odayı çizin.', 'warn'); return; }
    this.mode = 'label'; this.cv.cv.style.cursor = 'text'; this._setHint();
  }

  /** İmlecin altındaki duvarda açıklık önizlemesi. */
  _openingPreview(x, y) {
    const tol = 22 / this.cv.scale;
    let best = null, bd = tol;
    for (const l of this._wallLines()) {
      const { d, t } = segDist(x, y, l.ax, l.ay, l.ax + l.dx * l.len, l.ay + l.dy * l.len);
      if (d < bd) { bd = d; best = { l, t: t * l.len }; }
    }
    if (!best) return null;
    const w = this.openType === 'window' ? WIN_DEFAULT.width : 0.9;
    const width = Math.min(w, best.l.len - 0.1);
    const pos = Math.max(0.05, Math.min(best.l.len - width - 0.05, Math.round((best.t - width / 2) / 0.05) * 0.05));
    return { l: best.l, pos, width };
  }

  _openingAt(x, y) {
    const tol = 12 / this.cv.scale;
    for (const l of this._wallLines()) {
      for (const o of l.list || []) {
        if (!l.inner && String(o.side) !== String(l.key)) continue;
        const a = [l.ax + l.dx * o.pos, l.ay + l.dy * o.pos], b = [l.ax + l.dx * (o.pos + o.width), l.ay + l.dy * (o.pos + o.width)];
        if (segDist(x, y, a[0], a[1], b[0], b[1]).d < tol) return { l, o };
      }
    }
    return null;
  }

  _addOpening(pv) {
    const o = { id: uid('ac'), type: this.openType, pos: +pv.pos.toFixed(2), width: +pv.width.toFixed(2) };
    if (this.openType === 'window') Object.assign(o, { sill: WIN_DEFAULT.sill, top: WIN_DEFAULT.top });
    if (!pv.l.inner) o.side = pv.l.key;
    pv.l.list.push(o);
    this.selOpen = { o, owner: pv.l.owner };
    this.selInner = null; this.sel = null; this.mtarget = 'opos';
    toast(this.openType === 'window' ? 'Pencere eklendi. Konumunu ve genişliğini ölçerek düzeltebilirsiniz.' : 'Kapı eklendi. Konumunu ve genişliğini ölçerek düzeltebilirsiniz.', 'ok', 4500);
    this._changed();
  }

  // ------------------------------------------------------------------ iç duvarlar
  _allSegs() {
    const out = [];
    for (const r of this.state.rooms) for (const e of roomEdges(r)) out.push({ ...e, room: r.id });
    for (const iw of this.state.inner) {
      const L = Math.hypot(iw.x2 - iw.x1, iw.y2 - iw.y1) || 1e-9;
      out.push({ key: iw.id, inner: iw, ax: iw.x1, ay: iw.y1, bx: iw.x2, by: iw.y2, dx: (iw.x2 - iw.x1) / L, dy: (iw.y2 - iw.y1) / L, len: L, nx: -(iw.y2 - iw.y1) / L, ny: (iw.x2 - iw.x1) / L });
    }
    return out;
  }

  startInner() {
    if (!this.state.rooms.length) { toast('Önce odanın / evin dış hattını çizin.', 'warn'); return; }
    this.mode = 'inner'; this.hover = null; this.cv.cv.style.cursor = 'crosshair';
    this._setHint(); this.cv.redraw();
  }

  /** İmlecin altındaki duvardan, imleç tarafına dik uzanan iç duvar önizlemesi. */
  _innerPreview(x, y) {
    const segs = this._allSegs();
    const tol = 22 / this.cv.scale;
    let host = null, bd = tol, bt = 0;
    for (const sg of segs) {
      const { d, t } = segDist(x, y, sg.ax, sg.ay, sg.bx, sg.by);
      if (d < bd) { bd = d; host = sg; bt = t * sg.len; }
    }
    if (!host) return null;
    bt = Math.round(bt / 0.05) * 0.05; // 5 cm adım
    const side = (x - host.ax) * host.nx + (y - host.ay) * host.ny >= 0 ? 1 : -1;
    const dx = host.nx * side, dy = host.ny * side;
    const sx = host.ax + host.dx * bt, sy = host.ay + host.dy * bt;
    let L = rayHit(sx, sy, dx, dy, segs, host);
    if (!Number.isFinite(L)) L = 3;
    return { host, t: bt, side, x1: sx, y1: sy, x2: sx + dx * L, y2: sy + dy * L, len: L };
  }

  _hostKey(host) { return host.inner ? { inner: host.inner.id } : { room: host.room, edge: host.key }; }

  _hostOf(iw) {
    const segs = this._allSegs();
    if (iw.host?.inner) return segs.find((q) => q.inner && q.inner.id === iw.host.inner);
    return segs.find((q) => q.room === iw.host?.room && q.key === iw.host?.edge);
  }

  /** Ölçülen konum / uzunluğa göre iç duvarı yeniden kurar. */
  _rebuildInner(iw) {
    const host = this._hostOf(iw);
    if (!host) return;
    const t = Math.max(0, Math.min(host.len, iw.t));
    const dx = host.nx * iw.side, dy = host.ny * iw.side;
    iw.x1 = host.ax + host.dx * t; iw.y1 = host.ay + host.dy * t;
    let L = iw.fixedLen;
    if (!(L > 0)) { L = rayHit(iw.x1, iw.y1, dx, dy, this._allSegs().filter((q) => q.inner !== iw), host); if (!Number.isFinite(L)) L = 3; }
    iw.x2 = iw.x1 + dx * L; iw.y2 = iw.y1 + dy * L;
  }

  _innerAt(x, y) {
    const tol = 10 / this.cv.scale;
    let best = null, bd = tol;
    for (const iw of this.state.inner) { const { d } = segDist(x, y, iw.x1, iw.y1, iw.x2, iw.y2); if (d < bd) { bd = d; best = iw; } }
    return best;
  }

  _onMeasure(v) {
    if (this.root.hidden) return;
    if (this.selOpen) {
      const o = this.selOpen.o;
      if (this.mtarget === 'owidth') { o.width = v; this.mtarget = 'opos'; } else { o.pos = v; this.mtarget = 'owidth'; }
      this._changed(); return;
    }
    const iw = this.state.inner.find((q) => q.id === this.selInner);
    if (!iw) return;
    const L = Math.hypot(iw.x2 - iw.x1, iw.y2 - iw.y1);
    if (this.mtarget === 'pos') { iw.t = v; this._rebuildInner(iw); this.mtarget = 'doorPos'; toast(`İç duvar başlangıç köşesinden ${fmt(v, 2)} m'ye taşındı.`, 'ok'); }
    else if (this.mtarget === 'len') { iw.fixedLen = v; this._rebuildInner(iw); this.mtarget = 'doorPos'; }
    else if (this.mtarget === 'doorPos') { this.pendingDoor = Math.min(v, L); this.mtarget = 'doorW'; }
    else if (this.mtarget === 'doorW') { iw.doors.push({ pos: this.pendingDoor ?? 0.3, width: v }); this.mtarget = 'doorPos'; toast('Kapı eklendi.', 'ok'); }
    this._changed();
  }

  fit() {
    if (!this.state.rooms.length) { this.cv.fit(-5, -5, 5, 5); return; }
    const b = roomsToModel(this.state).bounds;
    this.cv.fit(b.minx - 1, b.miny - 1, b.maxx + 1, b.maxy + 1, 50);
  }

  _changed(panel = true) { this._refreshLabels(); this.cv.redraw(); if (panel) this.renderPanel(); this._setHint(); this.onChange?.(); }

  _removeOpening() {
    const { o, owner } = this.selOpen;
    owner.doors = (owner.doors || []).filter((q) => q !== o);
    this.selOpen = null; this._changed();
  }

  _setHint() {
    const n = this.state.rooms.length;
    this.hint.textContent = this.mode === 'opening'
      ? (this.openType === 'window' ? 'Pencerenin konacağı yerde duvara tıklayın (Esc: vazgeç).' : 'Kapının konacağı yerde duvara tıklayın (Esc: vazgeç).')
      : this.mode === 'label'
      ? 'Adlandırmak istediğiniz alanın içine tıklayın (Esc: vazgeç).'
      : this.mode === 'inner'
      ? 'İç duvarın başlayacağı duvara tıklayın: duvar karşı duvara kadar dik uzanır. Fareyi duvarın hangi tarafına götürürseniz o yöne uzar (Esc: vazgeç).'
      : this.mode === 'attach'
      ? 'Yeni odanın bitişeceği duvara tıklayın (Esc: vazgeç).'
      : n ? 'Bir alana çift tıklayarak ad verin · Odayı sürükleyin: bırakınca komşu duvarlara hizalanır · Tekerlek / iki parmak: yakınlaştır, sağ tuş: kaydır.'
        : '"Çizerek ölç" ile odayı çizip lazer metreyle ölçün ya da form ile ilk odayı ekleyin.';
  }

  /** Çizerek ölç editöründen gelen çokgen odayı ekler / günceller. */
  upsertPolyRoom(data) {
    const existing = data.id ? this.room(data.id) : null;
    const room = existing || { id: uid('oda'), doors: [], photos: [] };
    Object.assign(room, { name: data.name, kind: data.kind, h: data.h, poly: data.poly, edges: data.edges, doors: data.doors, photos: data.photos || room.photos || [] });
    delete room.x; delete room.y; delete room.w; delete room.d;
    // konum: çizildiği yer (ilk köşe = anchor); yeni odalar en yakın komşu duvara yapıştırılır
    const [ax, ay] = data.anchor || [0, 0];
    moveRoom(room, ax - room.poly[0][0], ay - room.poly[0][1]);
    if (!existing) this.state.rooms.push(room);
    const attached = !existing && this.state.rooms.length > 1 ? this._attachSnap(room) : false;
    this._snap(room);
    this.sel = room.id;
    this._changed(); this.fit();
    return attached;
  }

  /** Yeni odayı, karşılıklı paralel en yakın komşu duvara (1,2 m içinde) yapıştırır. */
  _attachSnap(r, tol = 1.2) {
    const mine = roomEdges(r);
    const others = this.state.rooms.filter((q) => q !== r).flatMap((q) => roomEdges(q));
    let best = null;
    for (const e of mine) for (const o of others) {
      if (Math.abs(e.dx * o.dy - e.dy * o.dx) > 0.02 || e.nx * o.nx + e.ny * o.ny > -0.9) continue;
      const d = (o.ax - e.ax) * e.nx + (o.ay - e.ay) * e.ny; // komşu çizginin e'ye uzaklığı (iç normal yönünde)
      if (Math.abs(d) > tol) continue;
      const t1 = (o.ax - e.ax) * e.dx + (o.ay - e.ay) * e.dy, t2 = (o.bx - e.ax) * e.dx + (o.by - e.ay) * e.dy;
      const ov = Math.min(e.len, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2));
      if (ov < 0.3) continue;
      if (!best || Math.abs(d) < Math.abs(best.d)) best = { d, e };
    }
    if (!best) return false;
    moveRoom(r, best.e.nx * best.d, best.e.ny * best.d);
    return true;
  }

  async addRoom(kind) {
    if (!this.state.rooms.length) {
      const r = await ask({
        title: kind === 'koridor' ? 'İlk koridor' : 'İlk oda (giriş)',
        text: 'Odanın iç ölçülerini girin. Sonraki odalar bu odanın duvarlarına bitiştirilecek.',
        fields: [
          { key: 'name', label: 'Ad', value: kind === 'koridor' ? 'Koridor' : 'Giriş' },
          { key: 'w', label: 'En (soldan sağa), m', type: 'number', step: 0.01, value: kind === 'koridor' ? 6 : 4 },
          { key: 'd', label: 'Boy (aşağıdan yukarı), m', type: 'number', step: 0.01, value: kind === 'koridor' ? 1.5 : 3.5 },
          { key: 'h', label: 'Tavan yüksekliği, m', type: 'number', step: 0.01, value: this.state.height },
        ],
      });
      if (!r || !(r.w > 0) || !(r.d > 0)) return;
      const room = { id: uid('oda'), name: r.name || 'Oda 1', kind, x: 0, y: 0, w: r.w, d: r.d, h: r.h || this.state.height, doors: [], photos: [] };
      this.state.rooms.push(room);
      this.sel = room.id;
      this._changed(); this.fit();
      return;
    }
    this.mode = 'attach';
    this.pendingKind = kind;
    this.cv.cv.style.cursor = 'crosshair';
    this._setHint(); this.cv.redraw();
  }

  async _attach(A, e) {
    // kenarın dış yönü -> S/N/W/E
    const s = e.ny > 0.99 ? 'S' : e.ny < -0.99 ? 'N' : e.nx > 0.99 ? 'W' : e.nx < -0.99 ? 'E' : null;
    if (!s) { toast('Eğik duvara oda eklenemez; "Çizerek ölç" kullanın.', 'warn'); this.mode = 'none'; this._setHint(); return; }
    const kind = this.pendingKind;
    const isCor = kind === 'koridor';
    const n = this.state.rooms.filter((r) => r.kind === kind).length + 1;
    const r = await ask({
      title: `${isCor ? 'Koridor' : 'Oda'} ekle → "${A.name}" ${SIDES[s].toLowerCase()} duvarına`,
      text: `Bağlanılan duvar ${fmt(e.len, 2)} m. Konumlar bu duvarın ${s === 'S' || s === 'N' ? 'sol' : 'alt'} ucundan ölçülür.`,
      fields: [
        { key: 'name', label: 'Ad', value: isCor ? `Koridor ${n}` : `Oda ${this.state.rooms.length + 1}` },
        { key: 'width', label: 'Duvar boyunca genişlik, m', type: 'number', step: 0.01, value: Math.min(e.len, isCor ? e.len : 4).toFixed(2) },
        { key: 'depth', label: 'Derinlik (duvardan dışarı), m', type: 'number', step: 0.01, value: isCor ? 1.5 : 3.5 },
        { key: 'offset', label: 'Kaydırma (duvar başından), m', type: 'number', step: 0.01, value: 0, hint: 'Negatif olabilir: oda duvarın başından önce başlıyorsa.' },
        { key: 'h', label: 'Tavan yüksekliği, m', type: 'number', step: 0.01, value: A.h || this.state.height },
        { key: 'doorPos', label: 'Kapı konumu (yeni odanın kenarından), m', type: 'number', step: 0.01, value: 0.3 },
        { key: 'doorW', label: 'Kapı genişliği, m', type: 'number', step: 0.01, value: 0.9 },
        { key: 'full', label: 'Kapı yerine tam açık geçiş (duvar yok)', type: 'checkbox', value: isCor },
      ],
      ok: 'Ekle',
    });
    this.mode = 'none'; this.cv.cv.style.cursor = ''; this.hover = null;
    if (!r || !(r.width > 0) || !(r.depth > 0)) { this._changed(false); return; }
    const off = r.offset || 0;
    const x0 = Math.min(e.ax, e.bx), y0 = Math.min(e.ay, e.by);
    const base = { id: uid('oda'), name: r.name, kind, h: r.h || this.state.height, doors: [], photos: [] };
    let room;
    if (s === 'S') room = { ...base, x: x0 + off, y: e.ay - r.depth, w: r.width, d: r.depth };
    if (s === 'N') room = { ...base, x: x0 + off, y: e.ay, w: r.width, d: r.depth };
    if (s === 'W') room = { ...base, x: e.ax - r.depth, y: y0 + off, w: r.depth, d: r.width };
    if (s === 'E') room = { ...base, x: e.ax, y: y0 + off, w: r.depth, d: r.width };
    // kapı yeni odanın ortak duvarına konur; komşu odanın duvarı otomatik açılır
    room.doors.push({ id: uid('k'), side: OPP[s], pos: r.full ? 0 : Math.max(0, r.doorPos || 0), width: r.full ? r.width : Math.max(0.3, r.doorW || 0.9) });
    const ov = this.state.rooms.find((q) => {
      const a = roomBounds(q), b = roomBounds(room);
      return Math.min(a.maxx, b.maxx) - Math.max(a.minx, b.minx) > 0.05 && Math.min(a.maxy, b.maxy) - Math.max(a.miny, b.miny) > 0.05;
    });
    if (ov) toast(`Uyarı: "${room.name}", "${ov.name}" ile üst üste biniyor. Ölçüleri kontrol edin.`, 'warn', 5000);
    this.state.rooms.push(room);
    this.sel = room.id;
    this._changed(); this.fit();
  }

  _findWall(x, y) {
    const tol = 10 / this.cv.scale;
    let best = null, bd = tol;
    for (const r of this.state.rooms) for (const e of roomEdges(r)) {
      const { d } = segDist(x, y, e.ax, e.ay, e.bx, e.by);
      const inside = (x - e.ax) * e.nx + (y - e.ay) * e.ny > 0; // ortak duvarda tıklanan tarafın odası
      const score = d - (inside ? tol * 0.3 : 0);
      if (score < bd) { bd = score; best = { room: r, edge: e }; }
    }
    return best;
  }

  _roomAt(x, y) {
    for (let i = this.state.rooms.length - 1; i >= 0; i--) if (pointInPolygon(x, y, roomPoly(this.state.rooms[i]))) return this.state.rooms[i];
    return null;
  }

  /** Bırakılan odayı komşu duvar çizgilerine hizalar (30 cm içinde). */
  _snap(r) {
    const mine = roomEdges(r);
    const others = this.state.rooms.filter((q) => q !== r).flatMap((q) => roomEdges(q));
    let bx = null, by = null;
    for (const e of mine) {
      for (const o of others) {
        if (Math.abs(e.dx) < 1e-6 && Math.abs(o.dx) < 1e-6) { const d = o.ax - e.ax; if (Math.abs(d) < NEAR && (bx === null || Math.abs(d) < Math.abs(bx))) bx = d; }
        if (Math.abs(e.dy) < 1e-6 && Math.abs(o.dy) < 1e-6) { const d = o.ay - e.ay; if (Math.abs(d) < NEAR && (by === null || Math.abs(d) < Math.abs(by))) by = d; }
      }
    }
    if (bx !== null || by !== null) moveRoom(r, bx || 0, by || 0);
  }

  _bind() {
    const cv = this.cv.cv;
    cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.cv.touches > 1) return;
      const [x, y] = this.cv.toWorld(e.offsetX, e.offsetY);
      if (this.mode === 'attach') {
        const w = this._findWall(x, y);
        if (w) this._attach(w.room, w.edge);
        return;
      }
      if (this.mode === 'inner') {
        const pv = this._innerPreview(x, y);
        if (!pv) return;
        const iw = { id: uid('ic'), x1: pv.x1, y1: pv.y1, x2: pv.x2, y2: pv.y2, t: pv.t, side: pv.side, host: this._hostKey(pv.host), doors: [],
          room: (this.state.rooms.find((r) => pointInPolygon((pv.x1 + pv.x2) / 2, (pv.y1 + pv.y2) / 2, roomPoly(r))) || {}).id };
        this.state.inner.push(iw);
        this.selInner = iw.id; this.sel = null; this.mtarget = 'pos';
        this.mode = 'none'; this.hover = null; this.cv.cv.style.cursor = '';
        this._changed();
        toast('İç duvar eklendi. Yerini kesinleştirmek için başlangıç köşesine uzaklığı ölçün.', 'ok', 5000);
        return;
      }
      if (this.mode === 'opening') {
        const pv = this._openingPreview(x, y);
        if (!pv) { toast('Bir duvarın üzerine tıklayın.', 'warn'); return; }
        this.mode = 'none'; this.hover = null; this.preview = null; this.cv.cv.style.cursor = '';
        this._addOpening(pv);
        return;
      }
      if (this.mode === 'label') { this.editLabel(x, y); return; }
      const lb = this._labelAt(e.offsetX, e.offsetY);
      if (lb) { this.editLabel(lb.x, lb.y, lb); return; }
      const op = this._openingAt(x, y);
      if (op) { this.selOpen = { o: op.o, owner: op.l.owner }; this.selInner = null; this.sel = null; this.mtarget = 'opos'; this.renderPanel(); this.cv.redraw(); return; }
      this.selOpen = null;
      const iwHit = this._innerAt(x, y);
      if (iwHit) { this.selInner = iwHit.id; this.sel = null; this.mtarget = 'pos'; this.renderPanel(); this.cv.redraw(); return; }
      this.selInner = null;
      const r = this._roomAt(x, y);
      this.sel = r ? r.id : null;
      if (r) { this.drag = { r, lx: x, ly: y, moved: false }; cv.setPointerCapture(e.pointerId); }
      this.renderPanel(); this.cv.redraw();
    });
    cv.addEventListener('pointermove', (e) => {
      const [x, y] = this.cv.toWorld(e.offsetX, e.offsetY);
      if (this.mode === 'attach') { this.hover = this._findWall(x, y); this.cv.redraw(); return; }
      if (this.mode === 'inner') { this.preview = this._innerPreview(x, y); this.cv.redraw(); return; }
      if (this.mode === 'opening') { this.preview = this._openingPreview(x, y); this.cv.redraw(); return; }
      if (this.drag && this.cv.touches <= 1) {
        const ddx = x - this.drag.lx, ddy = y - this.drag.ly;
        moveRoom(this.drag.r, ddx, ddy);
        for (const iw of this.state.inner) if (iw.room === this.drag.r.id) { iw.x1 += ddx; iw.x2 += ddx; iw.y1 += ddy; iw.y2 += ddy; }
        for (const lb of this.state.labels || []) if (lb.room === this.drag.r.id) { lb.x += ddx; lb.y += ddy; }
        this.drag.lx = x; this.drag.ly = y; this.drag.moved = true;
        this.cv.redraw();
      }
    });
    cv.addEventListener('dblclick', (e) => {
      if (this.mode !== 'none') return;
      const [x, y] = this.cv.toWorld(e.offsetX, e.offsetY);
      this.editLabel(x, y);
    });
    cv.addEventListener('pointerup', () => {
      if (this.drag?.moved) {
        const r = this.drag.r;
        const snap = (v) => Math.round(v / 0.01) * 0.01;
        if (!r.poly) { r.x = snap(r.x); r.y = snap(r.y); }
        this._snap(r);
        this._changed();
      }
      this.drag = null;
    });
    window.addEventListener('keydown', (e) => {
      if (this.root.hidden) return;
      if (e.key === 'Escape' && this.mode !== 'none') { this.mode = 'none'; this.hover = null; this.preview = null; this.cv.cv.style.cursor = ''; this._setHint(); this.cv.redraw(); }
      if ((e.key === 'Delete') && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) {
        if (this.selOpen) { this._removeOpening(); return; }
        if (this.selInner) { this.state.inner = this.state.inner.filter((q) => q.id !== this.selInner); this.selInner = null; this._changed(); }
      }
    });
  }

  _draw(g) {
    this.cv.grid(1);
    const S = (x, y) => this.cv.toScreen(x, y);
    // oda dolguları ve seçim
    for (const r of this.state.rooms) {
      const poly = roomPoly(r);
      g.fillStyle = r.kind === 'koridor' ? 'rgba(250,204,21,0.22)' : 'rgba(59,130,246,0.12)';
      g.beginPath(); poly.forEach(([x, y], i) => { const [a, b] = S(x, y); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); g.fill();
      if (r.id === this.sel) {
        g.strokeStyle = '#f97316'; g.lineWidth = 2; g.setLineDash([6, 4]);
        g.beginPath(); poly.forEach(([x, y], i) => { const [a, b] = S(x, y); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); g.stroke(); g.setLineDash([]);
      }
    }
    // duvarlar, kapılar, pencereler
    const lw = Math.max(2.5, WALL_T * this.cv.scale);
    for (const l of this._wallLines()) {
      const sel = l.inner && l.inner.id === this.selInner;
      const P = (t) => S(l.ax + l.dx * t, l.ay + l.dy * t);
      g.strokeStyle = sel ? '#f97316' : '#334155'; g.lineWidth = sel ? lw + 1.5 : lw; g.lineCap = 'butt';
      g.beginPath();
      for (const [a, b] of piecesFrom(l.len, l.openings)) { const [p, q] = P(a), [u, v] = P(b); g.moveTo(p, q); g.lineTo(u, v); }
      g.stroke();
      for (const o of l.openings) {
        const [p, q] = P(o.a), [u, v] = P(o.b);
        const isSel = this.selOpen && Math.abs(this.selOpen.o.pos - o.a) < 1e-6 && (l.list || []).includes(this.selOpen.o);
        if (o.type === 'window') {
          const nx = -(v - q), ny = u - p, nl = Math.hypot(nx, ny) || 1, k = lw / 2 / nl;
          g.strokeStyle = isSel ? '#f97316' : '#0ea5e9'; g.lineWidth = isSel ? 3 : 2;
          g.beginPath();
          for (const f of [-1, 0, 1]) { g.moveTo(p + nx * k * f, q + ny * k * f); g.lineTo(u + nx * k * f, v + ny * k * f); }
          g.stroke();
        } else {
          // kapı kanadı: menteşe açıklığın başında, oda içine doğru 90° açık
          const r = Math.hypot(u - p, v - q);
          const sn = [l.nx, -l.ny]; // dünya normalini ekrana çevir (y ters)
          const a1 = Math.atan2(v - q, u - p), a2 = Math.atan2(sn[1], sn[0]);
          let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
          g.strokeStyle = isSel ? '#f97316' : '#16a34a'; g.lineWidth = isSel ? 2.5 : 1.5;
          g.beginPath(); g.moveTo(p, q); g.lineTo(p + Math.cos(a2) * r, q + Math.sin(a2) * r); g.stroke();
          g.setLineDash([4, 3]); g.beginPath(); g.arc(p, q, r, a1, a2, d < 0); g.stroke(); g.setLineDash([]);
        }
        if (isSel) { g.fillStyle = '#16a34a'; const [ox, oy] = P(0); g.beginPath(); g.arc(ox, oy, 6, 0, Math.PI * 2); g.fill(); }
      }
      if (l.inner && (sel || this.cv.scale * l.len > 60)) {
        const [mx, my] = P(l.len / 2);
        const txt = `${fmt(l.len, 2)} m`;
        g.font = '600 12px Segoe UI, Arial'; const w = g.measureText(txt).width + 10;
        g.fillStyle = sel ? '#f97316' : 'rgba(255,255,255,.9)'; g.fillRect(mx - w / 2 + 12, my - 9, w, 18);
        g.fillStyle = sel ? '#fff' : '#0f172a'; g.fillText(txt, mx - w / 2 + 17, my + 4);
        if (sel) { const [sx, sy] = P(0); g.fillStyle = '#16a34a'; g.beginPath(); g.arc(sx, sy, 6, 0, Math.PI * 2); g.fill(); }
      }
    }
    // oda adları (alan etiketi olmayan odalarda)
    for (const r of this.state.rooms) {
      const hasLabel = (this.state.labels || []).some((lb) => lb.room === r.id);
      const [cx, cy] = S(...labelPoint(r));
      g.textAlign = 'center';
      g.font = hasLabel ? '600 11px Segoe UI, Arial' : '600 13px Segoe UI, Arial';
      g.fillStyle = hasLabel ? '#94a3b8' : '#0f172a';
      g.fillText(t(r.name), cx, hasLabel ? cy + 30 : cy - 4);
      if (!hasLabel) {
        g.font = '12px Segoe UI, Arial'; g.fillStyle = '#475569';
        const dims = r.poly ? `${fmt(Math.abs(polyArea(roomPoly(r))), 1)} m²` : `${fmt(r.w, 2)} × ${fmt(r.d, 2)} m`;
        g.fillText(`${dims}${r.photos.length ? `  ·  📷 ${r.photos.length}` : ''}`, cx, cy + 13);
      }
      g.textAlign = 'left';
    }
    // alan etiketleri
    for (const lb of this.state.labels || []) {
      const [x, y] = S(lb.x, lb.y);
      g.textAlign = 'center';
      g.font = '700 14px Segoe UI, Arial'; g.fillStyle = '#0f172a'; g.fillText(lb.text, x, y);
      g.font = '12px Segoe UI, Arial'; g.fillStyle = '#475569'; g.fillText(`${fmt(lb.area || 0, 1)} m²`, x, y + 15);
      g.textAlign = 'left';
    }
    // kapı / pencere önizlemesi
    if (this.mode === 'opening' && this.preview) {
      const { l, pos, width } = this.preview;
      const [p, q] = S(l.ax + l.dx * pos, l.ay + l.dy * pos), [u, v] = S(l.ax + l.dx * (pos + width), l.ay + l.dy * (pos + width));
      g.strokeStyle = this.openType === 'window' ? '#0ea5e9' : '#16a34a'; g.lineWidth = lw + 6; g.globalAlpha = 0.6;
      g.beginPath(); g.moveTo(p, q); g.lineTo(u, v); g.stroke(); g.globalAlpha = 1;
      g.font = '600 12px Segoe UI, Arial';
      const txt = t(`${this.openType === 'window' ? 'Pencere' : 'Kapı'} ${fmt(width, 2)} m · başlangıca ${fmt(pos, 2)} m`);
      const w = g.measureText(txt).width + 12;
      g.fillStyle = 'rgba(15,23,42,.85)'; g.fillRect((p + u) / 2 + 10, (q + v) / 2 - 26, w, 20); g.fillStyle = '#fff'; g.fillText(txt, (p + u) / 2 + 16, (q + v) / 2 - 12);
    }
    if (this.mode === 'inner' && this.preview) {
      const pv = this.preview;
      const [a, b] = S(pv.x1, pv.y1), [c, d] = S(pv.x2, pv.y2);
      g.strokeStyle = '#f97316'; g.lineWidth = 4; g.setLineDash([8, 5]); g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#f97316'; g.beginPath(); g.arc(a, b, 6, 0, Math.PI * 2); g.fill();
      g.font = '600 12px Segoe UI, Arial';
      const t1 = t(`başlangıca ${fmt(pv.t, 2)} m · uzunluk ${fmt(pv.len, 2)} m`); const w = g.measureText(t1).width + 12;
      g.fillStyle = 'rgba(15,23,42,.85)'; g.fillRect((a + c) / 2 + 12, (b + d) / 2 - 10, w, 20); g.fillStyle = '#fff'; g.fillText(t1, (a + c) / 2 + 18, (b + d) / 2 + 4);
    }
    if (this.mode === 'attach' && this.hover) {
      const e = this.hover.edge;
      const [p, q] = S(e.ax, e.ay), [u, v] = S(e.bx, e.by);
      g.strokeStyle = '#f97316'; g.lineWidth = 6; g.beginPath(); g.moveTo(p, q); g.lineTo(u, v); g.stroke();
    }
  }

  // ------------------------------------------------------------------ yan panel
  renderPanel() {
    const P = this.panel;
    P.innerHTML = '';
    const st = this.state;
    const has = st.rooms.length > 0, hasIn = st.inner.length > 0;
    const step = (n, done, title, desc, ...btns) => h('div', { class: `gstep${done ? ' done' : ''}` },
      h('i', {}, done ? '✓' : n), h('div', {}, h('b', {}, title), h('div', { class: 'muted small' }, desc), btns.length ? h('div', { class: 'row wrap' }, ...btns) : null));
    P.append(h('div', { class: 'guide' },
      step(1, has, 'Dış hattı çiz ve ölç', 'Evin / odanın çevresini kabaca çizin, duvarları lazer metreyle ölçün. Ayrı odalar da tek tek çizilebilir.',
        h('button', { class: has ? '' : 'primary', onclick: () => this.openSketch?.(null) }, has ? '✎ Yeni oda çiz' : '✎ Çizmeye başla')),
      step(2, hasIn, 'İç duvarları ekle', 'Bir duvara tıklayın; iç duvar karşı duvara kadar uzanır. Sonra yerini lazer metreyle ölçün.',
        h('button', { class: has && !hasIn ? 'primary' : '', disabled: !has, onclick: () => this.startInner() }, '┃ İç duvar ekle')),
      step(3, this._hasOpenings(), 'Kapı, pencere ve alan adları', 'Kapı ya da pencerenin konacağı yerde duvara tıklayın. Bir alana çift tıklayarak ad verin.',
        h('button', { disabled: !has, onclick: () => this.startOpening('door') }, '🚪 Kapı'),
        h('button', { disabled: !has, onclick: () => this.startOpening('window') }, '🪟 Pencere'),
        h('button', { disabled: !has, onclick: () => this.startLabel() }, '🏷 Ad ver')),
      step(4, false, '3B modele geç', 'Bitince kameraları yerleştirmeye geçin.',
        h('button', { class: has ? 'primary' : '', disabled: !has, onclick: () => this.on3d?.() }, '3B modele geç →'))));
    P.append(h('details', { class: 'adv' }, h('summary', {}, 'Form ile oda ekle (ölçüleri yazarak)'),
      h('div', { class: 'row' },
        h('button', { class: 'grow', onclick: () => this.addRoom('oda') }, has ? '+ Oda' : '+ İlk oda'),
        h('button', { class: 'grow', onclick: () => this.addRoom('koridor') }, '+ Koridor'))));
    if (this.selOpen) P.append(this._openingForm(this.selOpen));
    const iw = st.inner.find((q) => q.id === this.selInner);
    if (iw) P.append(this._innerForm(iw));
    const list = h('div', { class: 'list' });
    for (const r of st.rooms) {
      const dims = r.poly ? `${r.poly.length} duvar` : `${fmt(r.w, 2)}×${fmt(r.d, 2)} m`;
      list.append(h('div', { class: `list-item${r.id === this.sel ? ' sel' : ''}`, onclick: () => { this.sel = r.id; this.renderPanel(); this.cv.redraw(); } },
        h('b', {}, r.name), h('span', { class: 'muted' }, ` ${r.kind} · ${dims}${r.photos.length ? ` · 📷${r.photos.length}` : ''}`)));
    }
    if (st.rooms.length) P.append(list);
    const r = this.room(this.sel);
    if (r) P.append(this._roomForm(r));
    if (st.rooms.length) {
      const b = roomsToModel(st).bounds;
      const gw = b.maxx - b.minx, gd = b.maxy - b.miny;
      const chk = h('div', { class: 'box' }, h('h4', {}, 'Toplam ölçü kontrolü'),
        h('div', { class: 'muted small' }, `Odaların kapladığı alan: ${fmt(gw, 2)} × ${fmt(gd, 2)} m`));
      const inW = h('input', { type: 'number', step: 0.01, value: st.total.w ?? '', placeholder: 'en' });
      const inD = h('input', { type: 'number', step: 0.01, value: st.total.d ?? '', placeholder: 'boy' });
      const res = h('div', { class: 'small' });
      const upd = () => {
        st.total.w = parseFloat(inW.value) || null; st.total.d = parseFloat(inD.value) || null;
        const msgs = [];
        if (st.total.w) msgs.push(`en farkı ${fmt(gw - st.total.w, 2)} m`);
        if (st.total.d) msgs.push(`boy farkı ${fmt(gd - st.total.d, 2)} m`);
        const bad = (st.total.w && Math.abs(gw - st.total.w) / st.total.w > 0.02) || (st.total.d && Math.abs(gd - st.total.d) / st.total.d > 0.02);
        res.textContent = msgs.length ? `${bad ? '⚠ ' : '✓ '}${msgs.join(', ')}${bad ? ' (%2\'den fazla, ölçüleri kontrol edin)' : ''}` : '';
        res.className = `small ${bad ? 'warn-text' : 'ok-text'}`;
      };
      inW.oninput = upd; inD.oninput = upd; upd();
      chk.append(h('div', { class: 'row' }, h('label', { class: 'inline' }, 'Ölçülen dış en', inW), h('label', { class: 'inline' }, 'boy', inD)), res);
      P.append(chk);
    }
  }

  _hasOpenings() {
    return this.state.rooms.some((r) => (r.doors || []).length) || this.state.inner.some((q) => (q.doors || []).length);
  }

  _openingForm({ o, owner }) {
    const isW = o.type === 'window';
    const T = { opos: 'Duvar başından (yeşil nokta) uzaklık', owidth: isW ? 'Pencere genişliği' : 'Kapı genişliği' };
    const inp = h('input', { class: 'meas-input', type: 'text', inputmode: 'decimal', placeholder: `ölçü (${hub.unit})` });
    const apply = () => { const v = parseMeasurement(inp.value, hub.unit); if (!v) { toast('Ölçü anlaşılamadı.', 'warn'); return; } inp.value = ''; hub.emit(v, 'manual'); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); apply(); } });
    const tgt = (k, label) => h('button', { class: this.mtarget === k ? 'active' : '', onclick: () => { this.mtarget = k; this.renderPanel(); } }, label);
    const num = (label, key, step = 0.05) => {
      const n = h('input', { type: 'number', step, value: (+o[key]).toFixed(2) });
      n.onchange = () => { const v = parseFloat(n.value); if (v >= 0) { o[key] = v; this._changed(); } };
      return h('label', { class: 'inline' }, label, n);
    };
    const box = h('div', { class: 'box' },
      h('h4', {}, isW ? '🪟 Pencere' : '🚪 Kapı'),
      h('div', { class: 'grid2' }, num('Başlangıca uzaklık (m)', 'pos'), num('Genişlik (m)', 'width'),
        isW ? num('Parapet yüksekliği (m)', 'sill') : null, isW ? num('Üst kenar (m)', 'top') : null),
      h('div', { class: 'meas-head' }, T[this.mtarget] || T.opos),
      h('div', { class: 'row' }, inp, h('button', { class: 'primary', onclick: apply }, 'Uygula')),
      h('div', { class: 'row wrap' }, tgt('opos', 'Konum'), tgt('owidth', 'Genişlik'),
        h('button', { onclick: () => { o.type = isW ? 'door' : 'window'; if (!isW) Object.assign(o, { sill: o.sill ?? WIN_DEFAULT.sill, top: o.top ?? WIN_DEFAULT.top }); this._changed(); } }, isW ? 'Kapıya çevir' : 'Pencereye çevir'),
        h('button', { class: 'danger', onclick: () => this._removeOpening() }, 'Sil')));
    if (this.mtarget !== 'opos' && this.mtarget !== 'owidth') this.mtarget = 'opos';
    setTimeout(() => { if (!this.root.hidden && document.getElementById('modal').hidden && !this.stage.querySelector('.label-input')) inp.focus(); }, 30);
    return box;
  }

  _innerForm(iw) {
    const L = Math.hypot(iw.x2 - iw.x1, iw.y2 - iw.y1);
    const host = this._hostOf(iw);
    const T = { pos: 'Başlangıç köşesine uzaklık', len: 'Duvar uzunluğu', doorPos: 'Kapı: duvar başından kapıya mesafe', doorW: 'Kapı genişliği' };
    const inp = h('input', { class: 'meas-input', type: 'text', inputmode: 'decimal', placeholder: `ölçü (${hub.unit})` });
    const apply = () => { const v = parseMeasurement(inp.value, hub.unit); if (!v) { toast('Ölçü anlaşılamadı.', 'warn'); return; } inp.value = ''; hub.emit(v, 'manual'); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); apply(); } });
    const tgt = (k, label) => h('button', { class: this.mtarget === k ? 'active' : '', onclick: () => { this.mtarget = k; this.renderPanel(); } }, label);
    const box = h('div', { class: 'box' },
      h('h4', {}, `İç duvar · ${fmt(L, 2)} m`),
      h('div', { class: 'muted small' }, `Başlangıç (yeşil nokta) bağlı duvarın köşesinden ${fmt(iw.t, 2)} m${host ? ` · bağlı duvar ${fmt(host.len, 2)} m` : ''}. ${iw.fixedLen ? 'Uzunluk ölçüldü.' : 'Karşı duvara kadar uzanıyor.'}`),
      h('div', { class: 'meas-head' }, T[this.mtarget]),
      h('div', { class: 'row' }, inp, h('button', { class: 'primary', onclick: apply }, 'Uygula')),
      h('div', { class: 'muted small' }, 'Ölçü lazer metreden de gelebilir. Neyi ölçtüğünüzü seçin:'),
      h('div', { class: 'row wrap' }, tgt('pos', 'Konum'), tgt('len', 'Uzunluk'),
        h('button', { onclick: () => this.startOpening('door') }, '🚪 Kapı'), h('button', { onclick: () => this.startOpening('window') }, '🪟 Pencere'),
        h('button', { class: 'link', onclick: () => deviceDialog() }, 'cihaz')),
      iw.doors.length ? h('div', { class: 'small' }, ...iw.doors.map((d, i) => h('div', { class: 'edge-row' }, h('span', {}, `Kapı ${i + 1}`), h('span', {}, `${fmt(d.pos, 2)} m'den ${fmt(d.width, 2)} m`),
        h('button', { class: 'icon', onclick: () => { iw.doors.splice(i, 1); this._changed(); } }, '✕')))) : null,
      h('div', { class: 'row' },
        iw.fixedLen ? h('button', { onclick: () => { iw.fixedLen = null; this._rebuildInner(iw); this._changed(); } }, 'Karşı duvara uzat') : null,
        h('button', { class: 'danger', onclick: () => { this.state.inner = this.state.inner.filter((q) => q !== iw); this.selInner = null; this._changed(); } }, 'Sil')));
    setTimeout(() => { if (!this.root.hidden && document.getElementById('modal').hidden) inp.focus(); }, 30);
    return box;
  }

  _roomForm(r) {
    const box = h('div', { class: 'box' });
    const num = (label, key, step = 0.01) => {
      const inp = h('input', { type: 'number', step, value: +(+r[key]).toFixed(3) });
      inp.onchange = () => { const v = parseFloat(inp.value); if (!Number.isNaN(v)) { r[key] = v; this._changed(false); } };
      return h('label', { class: 'inline' }, label, inp);
    };
    const name = h('input', { value: r.name });
    name.onchange = () => { r.name = name.value; this._changed(); };
    const kind = h('select', {}, h('option', { value: 'oda', selected: r.kind === 'oda' }, 'Oda'), h('option', { value: 'koridor', selected: r.kind === 'koridor' }, 'Koridor'));
    kind.onchange = () => { r.kind = kind.value; this._changed(); };
    box.append(h('h4', {}, 'Seçili oda'),
      h('div', { class: 'row' }, h('label', { class: 'inline grow' }, 'Ad', name), h('label', { class: 'inline' }, 'Tür', kind)));
    const edges = roomEdges(r);
    if (r.poly) {
      box.append(h('div', { class: 'grid2' }, num('Yükseklik', 'h')),
        h('div', { class: 'muted small' }, `Duvarlar: ${edges.map((e) => fmt(e.len, 2)).join(' · ')} m`),
        h('button', { onclick: () => this.openSketch?.({ ...r, anchor: r.poly[0] }) }, '✎ Ölçüleri düzenle'));
    } else {
      box.append(h('div', { class: 'grid2' }, num('X (m)', 'x'), num('Y (m)', 'y'), num('En (m)', 'w'), num('Boy (m)', 'd'), num('Yükseklik', 'h')));
    }
    // kapılar
    box.append(h('h5', {}, 'Kapılar / geçişler'));
    const sideOpts = r.poly ? edges.map((e) => [e.key, `Duvar ${e.key + 1} (${fmt(e.len, 2)} m)`]) : Object.entries(SIDES);
    for (const d of r.doors) {
      const sSel = h('select', {}, ...sideOpts.map(([k, v]) => h('option', { value: k, selected: String(d.side) === String(k) }, v)));
      sSel.onchange = () => { d.side = r.poly ? parseInt(sSel.value, 10) : sSel.value; this._changed(false); };
      const pos = h('input', { type: 'number', step: 0.01, value: +d.pos.toFixed(3), title: 'Kenar başından konum (m)' });
      pos.onchange = () => { d.pos = parseFloat(pos.value) || 0; this._changed(false); };
      const wid = h('input', { type: 'number', step: 0.01, value: +d.width.toFixed(3), title: 'Genişlik (m)' });
      wid.onchange = () => { d.width = parseFloat(wid.value) || 0.9; this._changed(false); };
      box.append(h('div', { class: 'door-row' }, sSel, pos, wid,
        h('button', { class: 'icon', title: 'Sil', onclick: () => { r.doors = r.doors.filter((x) => x !== d); this._changed(); } }, '✕')));
    }
    box.append(h('div', { class: 'muted small' }, 'Duvar · konum (m) · genişlik (m). Bitişik odanın duvarı da otomatik açılır.'),
      h('button', { onclick: () => { r.doors.push({ id: uid('k'), side: r.poly ? 0 : 'S', pos: 0.3, width: 0.9 }); this._changed(); } }, '+ Kapı / geçiş'));
    // fotoğraflar
    box.append(h('h5', {}, `Fotoğraflar (${r.photos.length})`));
    const ph = h('div', { class: 'thumbs' });
    r.photos.forEach((src, i) => {
      ph.append(h('div', { class: 'thumb' },
        h('img', { src: safeImg(src), onclick: () => ask({ title: `${r.name} · fotoğraf ${i + 1}`, text: `<img class="big" src="${safeImg(src)}">`, ok: 'Kapat', cancel: null }) }),
        h('button', { class: 'icon', onclick: () => { r.photos.splice(i, 1); this._changed(); } }, '✕')));
    });
    box.append(ph, h('button', {
      onclick: async () => {
        const files = await pickFiles('image/*', true);
        if (!files.length) return;
        busy(true, 'Fotoğraflar ekleniyor…');
        for (const f of files) r.photos.push(await shrinkImage(await readFileAsDataURL(f), 1400, 0.82));
        busy(false);
        this._changed();
      },
    }, '+ Fotoğraf ekle'));
    box.append(h('div', { class: 'row', style: { marginTop: '10px' } }, h('button', {
      class: 'danger',
      onclick: async () => {
        if (!(await confirmBox('Odayı sil', `"${r.name}" silinsin mi?`))) return;
        const links = new Set(r.doors.map((d) => d.link).filter(Boolean));
        this.state.rooms = this.state.rooms.filter((q) => q !== r);
        for (const q of this.state.rooms) q.doors = q.doors.filter((d) => !d.link || !links.has(d.link));
        this.sel = this.state.rooms[0]?.id || null;
        this._changed();
      },
    }, 'Odayı sil')));
    return box;
  }

  toModel() { return roomsToModel(this.state); }
}
