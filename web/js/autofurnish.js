// Otomatik döşeme: oda adına (ya da büyüklüğüne) göre eşyaları gerçek kurallarla yerleştirir.
// Kurallar: sırtı duvara, kapı önü ve kapı kanadı boş, pencere önüne yüksek eşya konmaz, eşyalar çakışmaz, geçiş kalır.
import { pointInPolygon, polygonArea } from './geometry.js';
import { ITEMS, newItem, furnPoly } from './furniture.js';

const KINDS = [
  ['banyo', /banyo|bath|duş|dus\b|vanna|ванн|hamam/], ['wc', /\bwc\b|tuvalet|toilet|туалет|tualet|lavabo/], ['mutfak', /mutfak|kitchen|mətbəx|кух/],
  ['cocuk', /çocuk|cocuk|bebek|uşaq|kid|child|детск/], ['calisma', /çalışma|calisma|ofis|office|study|büro|oфис|офис|iş otağ/], ['yatak', /yatak|bed|yataq|спальн/],
  ['salon', /salon|oturma|living|qonaq|гостин|lounge/], ['koridor', /koridor|hol|antre|giriş|giris|hall|corridor|entry|dəhliz|корид/], ['satis', /satış|satis|mağaza|dükkan|dükkân|shop|store$/], ['depo', /depo|ambar|anbar|storage|ware|kiler|склад/],
];
export function roomKind(name) { const s = String(name || '').toLocaleLowerCase('tr'); for (const [k, r] of KINDS) if (r.test(s)) return k; return null; }

/** Adı olmayan odaların türünü büyüklükten tahmin eder. rooms: [{poly, name?}] */
export function guessKinds(rooms) {
  const info = rooms.map((r) => { const xs = r.poly.map((p) => p[0]), ys = r.poly.map((p) => p[1]); return { r, a: polygonArea(r.poly), narrow: Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) }; });
  const has = new Set(info.map((i) => roomKind(i.r.name)).filter(Boolean));
  const rest = info.filter((i) => !roomKind(i.r.name)).sort((a, b) => b.a - a.a);
  const kind = new Map(info.map((i) => [i.r, roomKind(i.r.name)]));
  rest.forEach((i) => {
    let k;
    if (i.a > 90) k = 'depo'; else if (i.a < 3) k = 'wc'; else if (i.narrow < 1.7) k = 'koridor';
    else if (!has.has('salon') && i.a > 14) k = 'salon'; else if (i.a < 7.5) k = has.has('banyo') ? null : 'banyo';
    else if (!has.has('mutfak') && i.a < 17) k = 'mutfak'; else k = has.has('yatak') ? 'cocuk' : 'yatak';
    if (k) has.add(k); kind.set(i.r, k);
  });
  return kind;
}

const sat = (P, Q) => { // ayrık eksen: çakışıyor mu
  for (const [A, B] of [[P, Q], [Q, P]]) for (let i = 0; i < A.length; i++) {
    const [ax, ay] = A[i], [bx, by] = A[(i + 1) % A.length], nx = by - ay, ny = ax - bx;
    const p = (S) => { let lo = Infinity, hi = -Infinity; for (const [x, y] of S) { const d = x * nx + y * ny; lo = Math.min(lo, d); hi = Math.max(hi, d); } return [lo, hi]; };
    const [a, b] = p(A), [c, d] = p(B); if (b <= c + 1e-6 || d <= a + 1e-6) return false;
  }
  return true;
};

/** openings: [{x1, y1, x2, y2, window}] ; inset: oda çizgisinden duvar yüzüne uzaklık. */
export function furnishRoom(room, kind, openings, { inset = 0.1, avoid = [] } = {}) {
  let poly = room.poly;
  let area2 = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) area2 += (poly[i][0] - poly[j][0]) * (poly[i][1] + poly[j][1]);
  if (area2 > 0) poly = [...poly].reverse(); // saat yönünün tersi: iç taraf solda
  const edges = poly.map(([ax, ay], i) => {
    const [bx, by] = poly[(i + 1) % poly.length], L = Math.hypot(bx - ax, by - ay) || 1e-9, dx = (bx - ax) / L, dy = (by - ay) / L, nx = -dy, ny = dx;
    const ops = openings.map((o) => { const f = (x, y) => [(x - ax) * dx + (y - ay) * dy, (x - ax) * nx + (y - ay) * ny]; const [s1, n1] = f(o.x1, o.y1), [s2, n2] = f(o.x2, o.y2); return { a: Math.min(s1, s2), b: Math.max(s1, s2), n: Math.max(Math.abs(n1), Math.abs(n2)), w: o.window }; }).filter((o) => o.n < 0.4 && o.b > 0.05 && o.a < L - 0.05);
    return { ax, ay, dx, dy, nx, ny, L, ops, rot: (Math.atan2(dy, dx) * 180) / Math.PI };
  });
  const keep = []; // kapı önleri
  for (const e of edges) for (const o of e.ops) if (!o.w) { const q = (s, n) => [e.ax + e.dx * s + e.nx * n, e.ay + e.dy * s + e.ny * n]; keep.push([q(o.a - 0.08, 0), q(o.b + 0.08, 0), q(o.b + 0.08, Math.min(1.0, o.b - o.a + 0.05)), q(o.a - 0.08, Math.min(1.0, o.b - o.a + 0.05))]); }
  const placed = [], out = [];
  const inside = (P) => P.every(([x, y]) => pointInPolygon(x, y, poly)) && [0.25, 0.5, 0.75].every((t) => P.every(([x, y], i) => { const [u, v] = P[(i + 1) % 4]; return pointInPolygon(x + (u - x) * t, y + (v - y) * t, poly); }));
  const free = (it, gap = 0.02) => { const P = furnPoly(it, -0.01); return inside(P) && !keep.some((k) => sat(P, k)) && !avoid.some((k) => sat(P, k)) && !placed.some((q) => sat(furnPoly(it, gap), q)); };
  const add = (it) => { out.push(it); if (!ITEMS[it.type].flat) placed.push(furnPoly(it)); return it; };
  /** Duvara dayalı en iyi yer. score(e, s, it) yüksekse tercih edilir. */
  const wall = (type, { w = ITEMS[type].w, d = ITEMS[type].d, score = () => 0, extra = {}, front = 0 } = {}) => {
    let best = null; const tall = (ITEMS[type].tall || 0) > 1 || type === 'tv';
    for (const e of edges) for (let s = w / 2 + inset; s <= e.L - w / 2 - inset + 1e-6; s += Math.max(0.05, Math.min(0.1, (e.L - w - 2 * inset) / 3 || 0.1))) {
      if (e.ops.some((o) => (!o.w || tall) && o.a < s + w / 2 && o.b > s - w / 2)) continue;
      const n = inset + d / 2 + 0.01, it = newItem(type, e.ax + e.dx * s + e.nx * n, e.ay + e.dy * s + e.ny * n, e.rot, { w, d, ...extra });
      if (!free(it)) continue;
      if (front) { const f = newItem(type, e.ax + e.dx * s + e.nx * (inset + d + front / 2), e.ay + e.dy * s + e.ny * (inset + d + front / 2), e.rot, { w: w * 0.7, d: front }); if (!inside(furnPoly(f)) || placed.some((q) => sat(furnPoly(f), q))) continue; }
      const c = score(e, s, it) - (Math.abs(s - e.L / 2) / e.L) * 0.2;
      if (!best || c > best.c) best = { c, it, e, s };
    }
    if (best) { add(best.it); return best; } return null;
  };
  const at = (type, x, y, rot, extra = {}, gap = 0.02) => { const it = newItem(type, x, y, rot, extra); return ITEMS[type].flat ? (inside(furnPoly(it, -0.02)) ? add(it) : null) : free(it, gap) ? add(it) : null; };
  const ahead = (b, dist, side = 0) => [b.it.x + b.e.nx * dist + b.e.dx * side, b.it.y + b.e.ny * dist + b.e.dy * side];
  const corner = (e, s, it) => -Math.min(s - it.w / 2, e.L - s - it.w / 2);
  const area = polygonArea(poly);
  const doorDist = (it) => Math.min(9, ...keep.map((k) => Math.hypot(it.x - (k[0][0] + k[1][0]) / 2, it.y - (k[0][1] + k[1][1]) / 2)));

  if (kind === 'salon') {
    const big = area > 17, b = wall(big ? 'kanepe3' : 'kanepe2', { front: 1.6, score: (e, s, it) => doorDist(it) * 0.3 + e.L * 0.1 });
    if (b) {
      // televizyon: kanepenin tam karşısındaki duvar
      const opp = (e, s, it) => { const vx = it.x - b.it.x, vy = it.y - b.it.y, f = vx * b.e.nx + vy * b.e.ny, l = Math.abs(vx * b.e.dx + vy * b.e.dy); return e.nx * b.e.nx + e.ny * b.e.ny < -0.9 ? 5 - l : f > 0.5 ? -l : -9; };
      const tv = wall('tv', { w: big ? 1.9 : 1.6, score: opp });
      at('hali', ...ahead(b, b.it.d / 2 + 0.75), b.it.rot, { w: big ? 2.6 : 2.0, d: 1.6 }); at('sehpa', ...ahead(b, b.it.d / 2 + 0.72), b.it.rot);
      const s2 = wall('berjer', { score: (e, s, it) => { const [x, y] = ahead(b, 1.2); const d = Math.hypot(it.x - x, it.y - y); return d < 1.3 ? -5 : -d + (tv && Math.abs(e.nx * b.e.nx + e.ny * b.e.ny) < 0.1 ? 1 : 0); } }); void s2;
      if (area > 19) { let best = null; const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]); for (let x = Math.min(...xs) + 0.9; x < Math.max(...xs) - 0.8; x += 0.25) for (let y = Math.min(...ys) + 0.9; y < Math.max(...ys) - 0.8; y += 0.25) for (const rot of [0, 90]) for (const w of [2.0, 1.6]) { const it = newItem('masa', x, y, rot, { w }); if (!free(it, 0.35)) continue; const d = Math.hypot(x - b.it.x, y - b.it.y) + w * 0.6 - (0.6 / (0.3 + doorDist(it))); if (!best || d > best.d) best = { d, it }; } if (best) add(best.it); }
    }
    wall('kitaplik', { w: 1.0, score: corner }); wall('bitki', { score: corner }); if (big) wall('lambader', { score: (e, s, it) => (b ? -Math.hypot(it.x - b.it.x, it.y - b.it.y) : corner(e, s, it)) });
  } else if (kind === 'mutfak') {
    // tezgâh: en uzun kapısız duvar parçası
    let best = null;
    for (const e of edges) { const bl = e.ops.filter((o) => !o.w).map((o) => [o.a - 0.05, o.b + 0.05]).sort((p, q) => p[0] - q[0]); let t = inset; const spans = []; for (const [a, z] of bl) { spans.push([t, a]); t = Math.max(t, z); } spans.push([t, e.L - inset]); for (const [a, z] of spans) { const win = e.ops.some((o) => o.w && o.a > a && o.b < z), L = z - a, sc = Math.min(L, 4.4) + (win ? 0.7 : 0); if (L > 1.2 && (!best || sc > best.sc)) best = { sc, e, a, z }; } }
    if (best) {
      const e = best.e; let { a, z } = best; const L = z - a, fr = L > 2.4 ? 0.74 : 0, len = Math.min(4.2, L - fr);
      const put = (type, s, w, d, extra) => { const n = inset + d / 2 + 0.01, it = newItem(type, e.ax + e.dx * s + e.nx * n, e.ay + e.dy * s + e.ny * n, e.rot, { w, d, ...extra }); return free(it) ? add(it) : null; };
      const wins = e.ops.filter((o) => o.w).map((o) => [o.a - a - fr - 0.04, o.b - a - fr + 0.04]); let t = 0; const upper = []; for (const [p, q] of wins) { if (p > t) upper.push([t, Math.min(len, p)]); t = Math.max(t, q); } if (t < len) upper.push([t, len]);
      const n = Math.max(1, Math.round(len / 0.6)), wc = wins[0] ? (wins[0][0] + wins[0][1]) / 2 : len * 0.3, sink = Math.max(0, Math.min(n - 1, Math.floor((wc / len) * n))), hob = n >= 4 ? (sink >= n / 2 ? Math.max(0, sink - 2) : Math.min(n - 1, sink + 2)) : -1;
      if (fr) put('buzdolabi', a + 0.37, 0.7, 0.68, {});
      if (!put('mutfak', a + fr + len / 2, len, 0.6, { upper, sink, hob })) { const w = len * 0.7; put('mutfak', a + fr + w / 2, w, 0.6, { upper: [[0, w]] }); }
      if (!fr) wall('buzdolabi', { score: corner });
    }
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]); let m = null;
    for (let x = Math.min(...xs) + 0.7; x < Math.max(...xs) - 0.6; x += 0.2) for (let y = Math.min(...ys) + 0.7; y < Math.max(...ys) - 0.6; y += 0.2) for (const rot of [0, 90]) { const it = newItem('mutfakmasa', x, y, rot); if (!free(it, 0.25)) continue; const c = doorDist(it) + (out[1] ? Math.hypot(x - out[out.length > 1 ? 1 : 0].x, y - out[out.length > 1 ? 1 : 0].y) * 0.6 : 0); if (!m || c > m.c) m = { c, it }; }
    if (m) add(m.it);
  } else if (kind === 'yatak') {
    const b = wall('yatakc', { front: 0.6, score: (e, s, it) => doorDist(it) * 0.4 - (e.ops.some((o) => o.w) ? 1 : 0) });
    if (b) for (const s of [-1, 1]) at('komodin', b.it.x + b.e.dx * s * (b.it.w / 2 + 0.28) - b.e.nx * (b.it.d / 2 - 0.2), b.it.y + b.e.dy * s * (b.it.w / 2 + 0.28) - b.e.ny * (b.it.d / 2 - 0.2), b.it.rot);
    for (const w of [2.4, 1.8, 1.2]) if (wall('gardirop', { w, front: 0.55, score: corner })) break;
    if (b) at('hali', ...ahead(b, 0.7), b.it.rot, { w: 2.4, d: 1.5 });
  } else if (kind === 'cocuk') {
    const b = wall('yatakt', { score: (e, s, it) => corner(e, s, it) + doorDist(it) * 0.3 }); wall('calisma', { front: 0.1, score: (e) => (e.ops.some((o) => o.w) ? 1 : 0) }); wall('gardirop', { w: 1.2, front: 0.5, score: corner }); wall('kitaplik', { w: 0.8, score: corner }); void b;
  } else if (kind === 'calisma') {
    wall('calisma', { front: 0.1, score: (e, s, it) => (e.ops.some((o) => o.w) ? 1 : 0) + doorDist(it) * 0.2 }); if (area > 14) wall('calisma', { front: 0.1 }); wall('kitaplik', { w: area > 9 ? 1.6 : 1.0, score: corner }); if (area > 11) wall('kanepe2', { front: 0.6 }); wall('bitki', { score: corner });
  } else if (kind === 'banyo') {
    if (area > 6.5 && !wall('kuvet', { score: corner })) wall('dus', { score: (e, s, it) => corner(e, s, it) * 3 + doorDist(it) }); else if (area <= 6.5) wall('dus', { score: (e, s, it) => corner(e, s, it) * 3 + doorDist(it) });
    wall('klozet', { front: 0.45, score: (e, s, it) => doorDist(it) * 0.3 }); if (!wall('lavabo', { front: 0.5, score: (e, s, it) => -doorDist(it) * 0.2 - (e.ops.some((o) => o.w) ? 1 : 0) })) wall('lavabo', { w: 0.55, d: 0.4 }); if (area > 5) wall('camasir', { score: corner });
  } else if (kind === 'wc') { wall('klozet', { front: 0.4, score: (e, s, it) => doorDist(it) }); wall('lavabo', { w: 0.5, d: 0.36, front: 0.3 }); }
  else if (kind === 'koridor') { if (area > 5) wall('portmanto', { score: (e, s, it) => -doorDist(it), front: 0.65 }); }
  else if (kind === 'satis') { wall('tezgah', { front: 0.8, score: (e, s, it) => -Math.abs(doorDist(it) - 2.5) }); for (let i = 0; i < 5; i++) wall('dolap', { front: 0.8, score: corner }); wall('bitki', { score: corner }); }
  else if (kind === 'depo' && area < 90) { for (let i = 0; i < 4; i++) wall('raf', { w: 1.8, d: 0.6, front: 0.9, extra: { h: 2.2 }, score: corner }) || wall('raf', { w: 1.2, d: 0.45, front: 0.7, extra: { h: 2.0 }, score: corner }); if (area > 14) wall('palet'); }
  return out;
}
