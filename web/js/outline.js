// Binanın dış hattı: kapsama ızgarasındaki maskeden (iç + duvar hücreleri) çokgen çıkarılır.
import { polygonArea } from './geometry.js';

function simplify(p, eps) {
  if (p.length < 4) return p;
  const keep = new Uint8Array(p.length);
  let b = 0, bd = -1;
  p.forEach(([x, y], i) => { const d = Math.hypot(x - p[0][0], y - p[0][1]); if (d > bd) { bd = d; b = i; } });
  const rec = (i, j) => {
    const [ax, ay] = p[i % p.length], [bx, by] = p[j % p.length], L = Math.hypot(bx - ax, by - ay) || 1e-9;
    let m = -1, md = eps;
    for (let k = i + 1; k < j; k++) { const [x, y] = p[k % p.length]; const d = Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / L; if (d > md) { md = d; m = k; } }
    if (m >= 0) { keep[m % p.length] = 1; rec(i, m); rec(m, j); }
  };
  keep[0] = 1; keep[b] = 1; rec(0, b); rec(b, p.length);
  return p.filter((_, i) => keep[i]);
}

/** Dış hat çokgenleri (saat yönünün tersi), büyükten küçüğe. */
export function traceOutline(grid, minArea = 2) {
  const { W, H, mask, cell, x0, y0 } = grid, top = y0 + H * cell;
  const on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && (mask[y * W + x] === 1 || mask[y * W + x] === 2);
  const next = new Map(); // köşe -> [köşe]; dolu hücre solda kalacak yönde kenarlar
  const key = (x, y) => y * (W + 1) + x;
  const add = (a, b) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!on(x, y)) continue;
    if (!on(x, y - 1)) add(key(x + 1, y), key(x, y));
    if (!on(x, y + 1)) add(key(x, y + 1), key(x + 1, y + 1));
    if (!on(x - 1, y)) add(key(x, y), key(x, y + 1));
    if (!on(x + 1, y)) add(key(x + 1, y + 1), key(x + 1, y));
  }
  const out = [];
  while (next.size) {
    const s = next.keys().next().value, loop = [];
    let c = s;
    do {
      loop.push(c);
      const l = next.get(c); if (!l) break;
      const n = l.pop(); if (!l.length) next.delete(c);
      c = n;
    } while (c !== s);
    if (loop.length < 8) continue;
    const pts = loop.map((k) => [x0 + (k % (W + 1)) * cell, top - Math.floor(k / (W + 1)) * cell]);
    let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
    a = a / 2; // pozitif: saat yönünün tersi değilse işaret aşağıda düzeltilir
    const poly = simplify(pts, cell * 1.6);
    if (poly.length < 3 || polygonArea(poly) < minArea) continue;
    out.push({ poly, area: polygonArea(poly), sign: Math.sign(a) });
  }
  out.sort((p, q) => q.area - p.area);
  const s0 = out[0]?.sign; // en büyük halka dıştadır; ters yönlü olanlar avlu deliğidir
  return { outer: out.filter((o) => o.sign === s0).map((o) => o.poly), holes: out.filter((o) => o.sign !== s0).map((o) => o.poly) };
}
