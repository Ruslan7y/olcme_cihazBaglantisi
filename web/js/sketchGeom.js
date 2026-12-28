// Kroki geometrisi: serbest çizgiyi duvarlara çevirir, eksik duvar boylarını hesaplar. Bilgisayar ve telefon ortak kullanır.
import { segDist } from './segdist.js';

const EPS = 1e-9;

/** Ramer-Douglas-Peucker sadeleştirme. */
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  let idx = -1, md = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const { d } = segDist(pts[i][0], pts[i][1], ax, ay, bx, by);
    if (d > md) { md = d; idx = i; }
  }
  if (md <= eps) return [pts[0], pts[pts.length - 1]];
  return [...rdp(pts.slice(0, idx + 1), eps).slice(0, -1), ...rdp(pts.slice(idx), eps)];
}

/** Serbest çizgiyi dik (ya da 45°) açılı kapalı kenar listesine çevirir. */
export function strokeToEdges(points, allow45 = false) {
  if (points.length < 8) return null;
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const [x, y] of points) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  const diag = Math.hypot(maxx - minx, maxy - miny);
  if (diag < 0.3) return null;
  let pts = rdp(points, diag * 0.045);
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < diag * 0.25) pts = pts.slice(0, -1);
  if (pts.length < 3) return null;
  const step = allow45 ? Math.PI / 4 : Math.PI / 2;
  let edges = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    const a = Math.round(Math.atan2(by - ay, bx - ax) / step) * step;
    const dir = [Math.round(Math.cos(a) * 1e6) / 1e6, Math.round(Math.sin(a) * 1e6) / 1e6];
    const len = (bx - ax) * dir[0] + (by - ay) * dir[1];
    if (len > 0) edges.push({ dir, sketch: len, len: null });
  }
  // aynı yöndeki ardışık kenarları birleştir, çok kısa kenarları at
  for (let pass = 0; pass < 6; pass++) {
    const per = edges.reduce((s, e) => s + e.sketch, 0);
    edges = edges.filter((e) => e.sketch > per * 0.025);
    const out = [];
    for (const e of edges) {
      const last = out[out.length - 1];
      if (last && Math.abs(last.dir[0] - e.dir[0]) < EPS && Math.abs(last.dir[1] - e.dir[1]) < EPS) last.sketch += e.sketch;
      else out.push({ ...e });
    }
    if (out.length > 1) {
      const f = out[0], l = out[out.length - 1];
      if (Math.abs(f.dir[0] - l.dir[0]) < EPS && Math.abs(f.dir[1] - l.dir[1]) < EPS) { f.sketch += l.sketch; out.pop(); }
    }
    edges = out;
  }
  if (edges.length < 3) return null;
  edges.origin = pts[0];
  return edges;
}

/** Kenar uzunluklarını çözer: ölçülenler sabit, diğerleri kapanış koşulundan hesaplanır. */
export function solveEdges(edges) {
  const meas = edges.filter((e) => e.len > 0 && e.sketch > 0).map((e) => e.len / e.sketch).sort((a, b) => a - b);
  const k = meas.length ? meas[Math.floor(meas.length / 2)] : 1;
  const L = edges.map((e) => (e.len > 0 ? e.len : e.sketch * k));
  const status = edges.map((e) => (e.len > 0 ? 'measured' : 'estimated'));
  const closure = [0, 0];
  let ok = true;
  for (const ax of [0, 1]) {
    const free = [], fixed = [];
    edges.forEach((e, i) => {
      const c = e.dir[ax];
      if (Math.abs(c) < EPS) return;
      if (!(e.len > 0) && Math.abs(Math.abs(c) - 1) < EPS) free.push(i); else fixed.push(i);
    });
    const fixedSum = fixed.reduce((s, i) => s + L[i] * edges[i].dir[ax], 0);
    if (!free.length) { closure[ax] = fixedSum; continue; }
    const need = -fixedSum;
    const cur = free.reduce((s, i) => s + L[i] * edges[i].dir[ax], 0);
    const base = free.reduce((s, i) => s + L[i], 0) || 1;
    const delta = need - cur;
    for (const i of free) {
      L[i] += Math.sign(edges[i].dir[ax]) * delta * (L[i] / base);
      if (L[i] < 0.05) ok = false;
      if (free.length === 1) status[i] = 'computed';
    }
  }
  const verts = [[0, 0]];
  for (let i = 0; i < edges.length - 1; i++) {
    const [x, y] = verts[i];
    verts.push([x + edges[i].dir[0] * L[i], y + edges[i].dir[1] * L[i]]);
  }
  const gap = Math.hypot(closure[0], closure[1]);
  return { L, status, verts, gap, ok: ok && gap < 0.02, k };
}

export function signedArea(v) {
  let s = 0;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) s += (v[j][0] * v[i][1]) - (v[i][0] * v[j][1]);
  return s / 2;
}
