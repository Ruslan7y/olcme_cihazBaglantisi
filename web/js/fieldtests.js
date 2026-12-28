// Güvenlik testleri: gizli yol (kameralara en az görünerek içeri girme) ve kamera arızası. Ekrandan bağımsız hesap.
import { seesPoint, wallsToSegs, pixelDensity, pointInPolygon } from './geometry.js';
import { rasterCamera } from './coverage.js';

export const LEAF_OPEN = 70, LEAF_H = 2.05; // çizimdeki kapı kanadı: 70° açık, 2,05 m yüksek
export const WALK_V = 1.0;   // dikkatli yürüyen kişi (m/sn)
export const SEEN_MIN = 2;   // bu süreden kısa görülme "yakalandı" sayılmaz (sn) – programın kabulü
const SEEN_W = 60;           // görülen 1 m, görülmeyen 60 m kadar pahalıdır: önce görünmemek, sonra kısa yol

/** Kişinin (x, y) noktasında hangi kameralarca en az `ppm` netlikte görüldüğü. */
export function seenBy(cams, x, y, segs, h = 1, ppm = 62) {
  const out = [];
  for (const { cam, model } of cams) {
    const d = Math.hypot(x - cam.x, y - cam.y); if (d > model.range) continue;
    if (pixelDensity(model, d, cam.height, h) >= ppm && seesPoint(cam, model, x, y, h, segs)) out.push(cam.id);
  }
  return out;
}

/**
 * Bütün dış kapılardan başlayıp her odaya, kameralara en kısa süre görünerek giden yol.
 * ctx: {model, low, segs, cams: [{cam, model}], doors: [{x, y, dir}], rooms: [{name, c, poly}], h, ppm}
 * Dönen: {rooms: [{name, ok: 'yes'|'short'|'no'|'none', seen, len, path: [{x, y, s}], first}]}
 */
export function hiddenPaths({ model, low = [], segs, cams, doors, rooms, h = 1, ppm = 62, isOut = null, segsOut = null }) {
  const c = 0.1, B = model.bounds, x0 = B.minx - 2.6, y0 = B.miny - 2.6, W = Math.ceil((B.maxx + 2.6 - x0) / c), H = Math.ceil((B.maxy + 2.6 - y0) / c), N = W * H;
  if (N > 3e6) return { error: 'Plan bu test için çok büyük.' };
  const blk = new Uint8Array(N), mark = (sg, r) => {
    for (let k = 0; k < sg.length; k += 4) {
      const ax = sg[k], ay = sg[k + 1], dx = sg[k + 2] - ax, dy = sg[k + 3] - ay, L2 = dx * dx + dy * dy || 1e-9;
      const i0 = Math.max(0, Math.floor((Math.min(ax, ax + dx) - r - x0) / c)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, ax + dx) + r - x0) / c)), j0 = Math.max(0, Math.floor((Math.min(ay, ay + dy) - r - y0) / c)), j1 = Math.min(H - 1, Math.ceil((Math.max(ay, ay + dy) + r - y0) / c));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const X = x0 + i * c, Y = y0 + j * c, t = Math.max(0, Math.min(1, ((X - ax) * dx + (Y - ay) * dy) / L2)); if ((X - ax - t * dx) ** 2 + (Y - ay - t * dy) ** 2 < r * r) blk[j * W + i] = 1; }
    }
  };
  mark(wallsToSegs(model.walls.filter((w) => w.kind !== 'lintel').concat(model.glass || [])), 0.24); mark(low, 0.2);
  const seen = new Int8Array(N).fill(-1), X = (k) => x0 + (k % W) * c, Y = (k) => y0 + Math.floor(k / W) * c;
  const who = (x, y) => seenBy(cams, x, y, segsOut && isOut?.(x, y) ? segsOut : segs, h, ppm); // kişi dışarıdayken dış kapı kapalıdır
  const isSeen = (k) => { if (seen[k] < 0) seen[k] = who(X(k), Y(k)).length ? 1 : 0; return seen[k]; };
  const free = (x, y) => { const i = Math.round((x - x0) / c), j = Math.round((y - y0) / c); for (let r = 0; r < 10; r++) for (let q = -r; q <= r; q++) for (let p = -r; p <= r; p++) { if (Math.max(Math.abs(p), Math.abs(q)) !== r) continue; const k = (j + q) * W + i + p; if (i + p >= 0 && i + p < W && j + q >= 0 && j + q < H && !blk[k]) return k; } return -1; };
  // başlangıç: her dış kapının 2 m önü
  const cost = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), heap = [];
  const push = (n) => { heap.push(n); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[i][0] <= heap[k][0]) break; [heap[i], heap[k]] = [heap[k], heap[i]]; i = k; } } return t; };
  for (const d of doors) { const a = (d.dir || 0) * Math.PI / 180, s = free(d.x - Math.cos(a) * 2, d.y - Math.sin(a) * 2); if (s >= 0) { cost[s] = 0; push([0, s]); } }
  if (!heap.length) return { error: 'Dış kapı bulunamadı.' };
  while (heap.length) {
    const [d, k] = pop(); if (d > cost[k]) continue; const i = k % W, j = (k - i) / W, sk = isSeen(k);
    for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
      if (!q && !p) continue; const I = i + p, J = j + q; if (I < 0 || J < 0 || I >= W || J >= H) continue; const n = J * W + I; if (blk[n]) continue;
      if (q && p && (blk[j * W + I] || blk[J * W + i])) continue;
      const L = (q && p ? Math.SQRT2 : 1) * c, nd = d + L * (1 + (SEEN_W * (sk + isSeen(n))) / 2); if (nd < cost[n] - 1e-12) { cost[n] = nd; prev[n] = k; push([nd, n]); }
    }
  }
  const out = rooms.map((r) => {
    // odada en ucuz erişilen nokta değil, odanın içine gerçekten girilmiş nokta: merkez ya da merkeze en yakın boş yer
    const e = free(r.c[0], r.c[1]); if (e < 0 || !Number.isFinite(cost[e])) return { name: r.name, ok: 'none', seen: 0, len: 0, path: [] };
    const cells = []; for (let k = e; k !== -1; k = prev[k]) cells.push(k); cells.reverse();
    let len = 0, sl = 0, first = null; const path = cells.map((k, i) => { if (i) { const L = Math.hypot(X(k) - X(cells[i - 1]), Y(k) - Y(cells[i - 1])); len += L; sl += L * (seen[k] + seen[cells[i - 1]]) / 2; } const s = !!seen[k]; if (s && !first) first = { x: X(k), y: Y(k), at: len, cams: who(X(k), Y(k)) }; return { x: X(k), y: Y(k), s }; });
    const t = sl / WALK_V; return { name: r.name, ok: t < 0.05 ? 'no' : t < SEEN_MIN ? 'short' : 'yes', seen: t, len, path, first, inRoom: pointInPolygon(X(e), Y(e), r.poly) };
  });
  return { rooms: out };
}

/** Her kamera tek tek bozulsaydı kaybolacak alan. Kapsama dizileri (cov.count) yeniden kullanılır. */
export function failureTest({ grid, cov, cams, segs, h, exclude = null }) {
  const a = grid.cell * grid.cell, total = cov.stats.interiorArea, base = cov.stats.coveredArea;
  return cams.map(({ cam, model }) => {
    let only = 0; rasterCamera(grid, cam, model, segs, h, (i) => { if (grid.mask[i] === 1 && !(exclude && exclude[i]) && cov.count[i] === 1) only++; });
    const lost = only * a; return { id: cam.id, name: cam.name, lost, pct: total ? (100 * (base - lost)) / total : 0 };
  }).sort((p, q) => q.lost - p.lost);
}

/** Kurulum ekibi için IP planı: kayıt cihazı .100, kameralar .101'den başlar. */
export function ipPlan(cams, base = '192.168.1') { return { nvr: `${base}.100`, cams: new Map(cams.map((c, i) => [c.id, `${base}.${101 + i}`])) }; }
export const validBase = (s) => /^(10|172|192)(\.\d{1,3}){2}$/.test(s) && s.split('.').every((v) => +v <= 255) && (/^10\./.test(s) || /^192\.168\./.test(s) || (/^172\./.test(s) && +s.split('.')[1] >= 16 && +s.split('.')[1] <= 31));

/** Kameranın takılacağı yer: en yakın duvara uzaklık ve o duvarın iki ucuna mesafe. */
export function wallPosition(cam, walls) {
  let b = null;
  for (const w of walls) { const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = Math.hypot(dx, dy); if (L < 0.3) continue; const t = Math.max(0, Math.min(L, ((cam.x - w.x1) * dx + (cam.y - w.y1) * dy) / L)), d = Math.hypot(cam.x - w.x1 - (dx * t) / L, cam.y - w.y1 - (dy * t) / L); if (!b || d < b.d) b = { d, a: t, b: L - t, L }; }
  return b;
}

/** Kapı kanatlarının plandaki çizgileri (3B görünümdekiyle aynı yer). open: açıklık (derece). */
export function doorLeaves(doors, open = LEAF_OPEN) {
  const out = [], a = open * Math.PI / 180;
  for (const d of doors || []) {
    const W = Math.hypot(d.x2 - d.x1, d.y2 - d.y1); if (W < 0.4 || W > 2.2) continue; const ux = (d.x2 - d.x1) / W, uy = (d.y2 - d.y1) / W; let nx = -uy, ny = ux, ox = d.x1, oy = d.y1, sx = ux, sy = uy;
    if (d.hinge) { if (Math.hypot(d.hinge[0] - d.x2, d.hinge[1] - d.y2) < Math.hypot(d.hinge[0] - d.x1, d.hinge[1] - d.y1)) { ox = d.x2; oy = d.y2; sx = -ux; sy = -uy; } if ((d.hinge[2] - ox) * nx + (d.hinge[3] - oy) * ny < 0) { nx = -nx; ny = -ny; } }
    else if (d.ix !== undefined && (d.ix - (d.x1 + d.x2) / 2) * nx + (d.iy - (d.y1 + d.y2) / 2) * ny < 0) { nx = -nx; ny = -ny; }
    const dbl = d.hinge?.[4] > 1 || W > 1.35, L = dbl ? W / 2 - 0.02 : W - 0.04, c = Math.cos(a), s = Math.sin(a), add = (x, y, vx, vy) => out.push({ x1: x, y1: y, x2: x + (vx * c + nx * s) * L, y2: y + (vy * c + ny * s) * L, ext: !!d.exterior });
    add(ox, oy, sx, sy); if (dbl) add(ox + sx * W, oy + sy * W, -sx, -sy);
  }
  return out;
}
/** Görüş engellerine kapı kanatlarını ekler; duvar listesi değişmez. */
export function withLeaves(segs, leaves) {
  const o = Float64Array.from(segs), lo = [...(segs.low || [])]; for (const l of leaves) lo.push(l.x1, l.y1, l.x2, l.y2, 0, LEAF_H); o.low = Float64Array.from(lo); return o;
}
