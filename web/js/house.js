// Gerçekçi bina: dokular, tavan / döşeme, çatı, cephe, bahçe, merdiven gövdesi. Bütün dokular kodla üretilir.
import * as THREE from 'three';
import { stairSpec, stairSteps, toWorld } from './stairs.js';
import { pointInPolygon } from './geometry.js';

const V = (x, y, h = 0) => new THREE.Vector3(x, h, -y);
const cache = {};
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

/** Doku: canvas + tekrar boyu (m). */
export function tex(key, size, repeatM, draw, srgb = true) {
  if (!cache[key]) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    draw(c.getContext('2d'), size, seeded(key.length * 7919 + 13));
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.userData = { repeatM, shared: true };
    cache[key] = t;
  }
  return cache[key];
}
const noise = (g, n, r, count, a, lo, hi, s = 2) => { for (let k = 0; k < count; k++) { const v = Math.round(lo + r() * (hi - lo)); g.fillStyle = `rgba(${v},${v},${v},${a})`; g.fillRect(r() * n, r() * n, 1 + r() * s, 1 + r() * s); } };

export const T = {
  plaster: () => tex('plaster', 512, 2, (g, n, r) => { g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); noise(g, n, r, 9000, 0.10, 190, 255, 3); noise(g, n, r, 2500, 0.07, 120, 190, 2); }),
  panel: () => tex('panel', 256, 1, (g, n) => { g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); for (let i = 0; i < 8; i++) { const x = (i * n) / 8; const q = g.createLinearGradient(x, 0, x + n / 8, 0); q.addColorStop(0, 'rgba(0,0,0,.28)'); q.addColorStop(0.15, 'rgba(255,255,255,0)'); q.addColorStop(0.85, 'rgba(255,255,255,0)'); q.addColorStop(1, 'rgba(0,0,0,.18)'); g.fillStyle = q; g.fillRect(x, 0, n / 8, n); } }),
  roofTile: () => tex('rooftile', 512, 1.6, (g, n, r) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, n, n);
    const R = 5, C = 7, h = n / R, w = n / C;
    for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) {
      const v = 0.78 + r() * 0.22; const x = j * w, y = i * h, q = g.createLinearGradient(x, 0, x + w, 0), c = (k) => `rgb(${Math.round(255 * v * k)},${Math.round(250 * v * k)},${Math.round(245 * v * k)})`;
      q.addColorStop(0, c(0.55)); q.addColorStop(0.35, c(1)); q.addColorStop(0.7, c(0.92)); q.addColorStop(1, c(0.5)); g.fillStyle = q; g.fillRect(x, y, w, h);
      const s = g.createLinearGradient(0, y, 0, y + h); s.addColorStop(0, 'rgba(0,0,0,.35)'); s.addColorStop(0.18, 'rgba(0,0,0,0)'); g.fillStyle = s; g.fillRect(x, y, w, h);
    }
  }),
  gravel: () => tex('gravel', 512, 2, (g, n, r) => { g.fillStyle = '#b9b6ae'; g.fillRect(0, 0, n, n); for (let k = 0; k < 6000; k++) { const v = Math.round(130 + r() * 100); g.fillStyle = `rgb(${v},${v - 3},${v - 9})`; g.beginPath(); g.arc(r() * n, r() * n, 1.5 + r() * 3, 0, 7); g.fill(); } }),
  asphalt: () => tex('asphalt', 512, 4, (g, n, r) => { g.fillStyle = '#54575a'; g.fillRect(0, 0, n, n); noise(g, n, r, 14000, 0.25, 50, 150, 2); }),
  paving: () => tex('paving', 512, 1.2, (g, n, r) => { g.fillStyle = '#8f8b84'; g.fillRect(0, 0, n, n); const c = 4, w = n / c; for (let i = 0; i < c; i++) for (let j = -1; j < c; j++) { const v = 0.88 + r() * 0.16, x = j * w + (i % 2) * w / 2; g.fillStyle = `rgb(${Math.round(196 * v)},${Math.round(190 * v)},${Math.round(180 * v)})`; g.fillRect(x + 2, i * w + 2, w - 4, w - 4); if (j < 0 && i % 2) g.fillRect(x + n + 2, i * w + 2, w - 4, w - 4); } noise(g, n, r, 4000, 0.12, 90, 230); }),
  lawn: () => tex('lawn', 1024, 7, (g, n, r) => {
    g.fillStyle = '#6f9150'; g.fillRect(0, 0, n, n);
    for (let k = 0; k < 26000; k++) { const x = r() * n, y = r() * n, l = 3 + r() * 6, v = r(); g.strokeStyle = `rgba(${Math.round(80 + v * 85)},${Math.round(115 + v * 75)},${Math.round(50 + v * 45)},.55)`; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - l); g.stroke(); }
  }),
  leaf: () => tex('leaf', 256, 1, (g, n, r) => { g.fillStyle = '#4f7a38'; g.fillRect(0, 0, n, n); for (let k = 0; k < 2600; k++) { const v = r(); g.fillStyle = `rgba(${Math.round(55 + v * 95)},${Math.round(95 + v * 95)},${Math.round(35 + v * 50)},.8)`; g.save(); g.translate(r() * n, r() * n); g.rotate(r() * 6.3); g.beginPath(); g.ellipse(0, 0, 5, 2.2, 0, 0, 7); g.fill(); g.restore(); } }),
  bark: () => tex('bark', 128, 0.6, (g, n, r) => { g.fillStyle = '#6d5140'; g.fillRect(0, 0, n, n); for (let k = 0; k < 160; k++) { g.fillStyle = `rgba(${r() > 0.5 ? '40,26,18' : '140,110,88'},.35)`; g.fillRect(r() * n, r() * n, 2 + r() * 3, 14 + r() * 40); } }),
};
/** Dokunun metre ölçekli kopyası (UV metre cinsinden verildiğinde). */
export function mtex(t) { const c = t.clone(); c.needsUpdate = true; const k = 1 / t.userData.repeatM; c.repeat.set(k, k); return c; }

const shapeOf = (poly, holes = []) => {
  const s = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) if (h.every(([x, y]) => { const cx = h.reduce((a, q) => a + q[0], 0) / h.length, cy = h.reduce((a, q) => a + q[1], 0) / h.length; return pointInPolygon(x + (cx - x) * 0.04, y + (cy - y) * 0.04, poly); })) s.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  return s;
};
/** Yatay çokgen yüzey (UV metre). */
export function flatPoly(poly, holes, z, mat) {
  const g = new THREE.ShapeGeometry(shapeOf(poly, holes)); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.position.y = z; m.receiveShadow = true; return m;
}
/** Döşeme / tavan plağı: z0–z1 arası dolu. */
export function slab(poly, holes, z0, z1, mat) {
  const g = new THREE.ExtrudeGeometry(shapeOf(poly, holes), { depth: Math.max(0.02, z1 - z0), bevelEnabled: false }); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.position.y = z0; m.castShadow = m.receiveShadow = true; return m;
}

const box = (w, h, d, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.copy(V(x, y, z)); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; return m; };
const std = (color, roughness = 0.8, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });

// ------------------------------------------------------------------ merdiven
export function stairMesh(st, H) { return mergeMeshes(_stairMesh(st, H)); }
function _stairMesh(st, H) {
  const g = new THREE.Group(), sp = stairSpec(st, H), ry = (+st.rot || 0) * Math.PI / 180;
  const tread = std('#a9784f', 0.55), body = std('#eceae5', 0.9), rail = std('#3a3f45', 0.4, { metalness: 0.6 }), hand = std('#8a5a36', 0.5);
  const put = (u0, u1, v0, v1, z0, z1, mat) => { const [x, y] = toWorld(st, sp, (u0 + u1) / 2, (v0 + v1) / 2); g.add(box(u1 - u0, z1 - z0, v1 - v0, mat, x, y, (z0 + z1) / 2, ry)); };
  const steps = stairSteps(sp);
  for (const s of steps) {
    const th = s.landing ? 0.18 : sp.rise + 0.1;
    put(s.u0, s.u1, s.v0, s.v1, Math.max(0, s.z - 0.035 - th), s.z - 0.035, body);          // taşıyıcı
    put(s.u0, s.u1, s.landing ? s.v0 : s.v0 - (s.u0 === 0 && sp.shape === 'U' ? 0 : 0.03), s.landing ? s.v1 : s.v1 + (s.u0 === 0 && sp.shape === 'U' ? 0.03 : 0), s.z - 0.035, s.z, tread); // basamak
  }
  const bar = (a, b, r, mat) => { const d = b.clone().sub(a), L = d.length(); if (L < 1e-3) return; const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 8), mat); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); m.castShadow = true; g.add(m); };
  const P = (u, v, z) => { const [x, y] = toWorld(st, sp, u, v); return V(x, y, z); };
  /** Eğik korkuluk: her basamakta dikme, üstte küpeşte. */
  const railing = (list) => { for (let i = 0; i < list.length; i++) { const [u, v, z] = list[i]; bar(P(u, v, z), P(u, v, z + 0.92), i === 0 || i === list.length - 1 ? 0.022 : 0.011, rail); if (i) { const [a, b, c] = list[i - 1]; bar(P(a, b, c + 0.92), P(u, v, z + 0.92), 0.026, hand); } } };
  if (sp.shape === 'duz') { for (const u of [0.04, sp.W - 0.04]) railing(steps.map((s) => [u, (s.v0 + s.v1) / 2, s.z])); }
  else {
    railing(steps.filter((s) => !s.landing && s.u0 > 0).map((s) => [sp.fw + 0.13, (s.v0 + s.v1) / 2, s.z]));
    railing(steps.filter((s) => !s.landing && s.u0 === 0).map((s) => [sp.fw - 0.03, (s.v0 + s.v1) / 2, s.z]));
  }
  // üst katta boşluk korkuluğu
  const flat = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.round(L / 0.12)); railing(Array.from({ length: n + 1 }, (_, k) => [u0 + ((u1 - u0) * k) / n, v0 + ((v1 - v0) * k) / n, H])); };
  if (sp.shape === 'U') { flat(sp.fw + 0.05, 0, sp.W, 0); flat(0, 0.0 + sp.exitV, 0, sp.D); flat(sp.W, 0, sp.W, sp.D); flat(0, sp.D, sp.W, sp.D); }
  else { const o = Math.max(0, Math.floor((H - 0.25 - 2.05) / sp.rise) * sp.run); flat(0, o, 0, sp.D); flat(sp.W, o, sp.W, sp.D); flat(0, o, sp.W, o); }
  return g;
}

// ------------------------------------------------------------------ çatı
const COLORS = { roof: '#a4553a', metal: '#7f8a92' };
/** Dış hattın üstüne çatı. style: 'kirma' (dört yana eğimli) | 'besik' (iki yana) | 'duz' | 'oto'. */
export function roofMesh(outer, z, { style = 'oto', color = COLORS.roof, industrial = false } = {}) {
  const g = new THREE.Group();
  for (const poly of outer) {
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    const o = industrial ? 0.25 : 0.55, x0 = Math.min(...xs) - o, x1 = Math.max(...xs) + o, y0 = Math.min(...ys) - o, y1 = Math.max(...ys) + o;
    let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
    const fill = Math.abs(a / 2) / ((x1 - x0 - 2 * o) * (y1 - y0 - 2 * o));
    let s = style; if (s === 'oto') s = fill < 0.88 ? 'duz' : industrial ? 'besik' : 'kirma';
    if (s === 'duz') {
      g.add(flatPoly(poly, [], z + 0.04, std('#ffffff', 1, { map: mtex(T.gravel()) })));
      const pm = std('#e7e3da', 0.9), cap = std('#c9c5bc', 0.7);
      poly.forEach(([ax, ay], i) => { const [bx, by] = poly[(i + 1) % poly.length], L = Math.hypot(bx - ax, by - ay); if (L < 0.05) return; const r = Math.atan2(by - ay, bx - ax); g.add(box(L + 0.12, 0.45, 0.14, pm, (ax + bx) / 2, (ay + by) / 2, z + 0.225, r)); g.add(box(L + 0.2, 0.05, 0.24, cap, (ax + bx) / 2, (ay + by) / 2, z + 0.47, r)); });
      continue;
    }
    const W = x1 - x0, D = y1 - y0, alongX = W >= D, span = Math.min(W, D), h = (span / 2) * Math.tan((industrial ? 8 : 28) * Math.PI / 180), run = s === 'besik' ? 0 : span / 2;
    const R0 = alongX ? [x0 + run, (y0 + y1) / 2] : [(x0 + x1) / 2, y0 + run], R1 = alongX ? [x1 - run, (y0 + y1) / 2] : [(x0 + x1) / 2, y1 - run];
    const A = [x0, y0], B = [x1, y0], C = [x1, y1], E = [x0, y1];
    const faces = alongX ? [[A, B, R1, R0], [C, E, R0, R1]] : [[B, C, R1, R0], [E, A, R0, R1]];
    const ends = alongX ? [[B, C, R1], [E, A, R0]] : [[A, B, R0], [C, E, R1]];
    const pos = [], uv = [], gp = [];
    const pt = (p) => { const r = p === R0 || p === R1; return V(p[0], p[1], z + (r ? h : 0)); };
    const poly3 = (f, arr, uvs) => { const q = f.map(pt), ex = q[1].clone().sub(q[0]).normalize(), nn = ex.clone().cross(q[2].clone().sub(q[0])).normalize(), ey = nn.clone().cross(ex); const uvp = q.map((v) => { const d = v.clone().sub(q[0]); return [d.dot(ex), d.dot(ey)]; }); for (let i = 1; i < q.length - 1; i++) for (const k of [0, i, i + 1]) { arr.push(q[k].x, q[k].y, q[k].z); uvs?.push(uvp[k][0], uvp[k][1]); } };
    faces.forEach((f) => poly3(f, pos, uv));
    if (s === 'besik') ends.forEach((f) => poly3(f, gp)); else ends.forEach((f) => poly3(f, pos, uv));
    const mk = (p, u, mat) => { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); if (u) b.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); b.computeVertexNormals(); const m = new THREE.Mesh(b, mat); m.castShadow = m.receiveShadow = true; return m; };
    g.add(mk(pos, uv, std(industrial ? COLORS.metal : color, industrial ? 0.45 : 0.85, { map: mtex(industrial ? T.panel() : T.roofTile()), side: THREE.DoubleSide, metalness: industrial ? 0.4 : 0 })));
    if (gp.length) g.add(mk(gp, null, std(industrial ? '#cfd6da' : '#efe9dd', 0.9, { side: THREE.DoubleSide })));
    // saçak: alın tahtası ve alt kaplama
    const f = std('#f3f1ec', 0.7);
    g.add(box(W, 0.18, 0.05, f, (x0 + x1) / 2, y0, z - 0.07), box(W, 0.18, 0.05, f, (x0 + x1) / 2, y1, z - 0.07), box(0.05, 0.18, D, f, x0, (y0 + y1) / 2, z - 0.07), box(0.05, 0.18, D, f, x1, (y0 + y1) / 2, z - 0.07));
    const sof = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), f); sof.position.copy(V((x0 + x1) / 2, (y0 + y1) / 2, z - 0.02)); g.add(sof);
    // oluk ve iniş boruları
    if (!industrial) { const p = std('#d8d5ce', 0.5, { metalness: 0.2 }); for (const [x, y] of [[x0 + 0.42, y0 + 0.42], [x1 - 0.42, y1 - 0.42]]) g.add(box(0.08, z, 0.08, p, x, y, z / 2 - 0.05)); const [cx, cy] = [(R0[0] * 2 + R1[0]) / 3 + (alongX ? 0 : 0.7), (R0[1] * 2 + R1[1]) / 3 + (alongX ? 0.7 : 0)]; g.add(box(0.6, 1.4, 0.6, std('#b08b74', 0.95), cx, cy, z + h - 0.1), box(0.72, 0.08, 0.72, std('#8d8a84', 0.8), cx, cy, z + h + 0.62)); }
  }
  return g;
}

// ------------------------------------------------------------------ bahçe
/** Doğal görünümlü ağaç: gövde + üst üste yaprak kümeleri. */
export function treeMesh(h = 5, seed = 1) {
  const r = seeded(seed * 97 + 11), g = new THREE.Group();
  const tr = new THREE.Mesh(new THREE.CylinderGeometry(h * 0.018, h * 0.035, h * 0.5, 9), std('#ffffff', 1, { map: T.bark() })); tr.position.y = h * 0.25; tr.castShadow = true; g.add(tr);
  const mat = std(new THREE.Color().setHSL(0.26 + r() * 0.05, 0.25, 0.72), 1, { map: T.leaf() });
  for (let i = 0; i < 16; i++) {
    const s = h * (0.085 + r() * 0.07), geo = new THREE.IcosahedronGeometry(s, 2), p = geo.attributes.position, sd = seeded(seed * 31 + i + 1), m0 = new Map();
    for (let k = 0; k < p.count; k++) { const key = `${p.getX(k).toFixed(3)},${p.getY(k).toFixed(3)},${p.getZ(k).toFixed(3)}`; if (!m0.has(key)) m0.set(key, 0.82 + sd() * 0.36); const f = m0.get(key); p.setXYZ(k, p.getX(k) * f, p.getY(k) * f * 0.85, p.getZ(k) * f); }
    geo.computeVertexNormals();
    const a = i * 2.4 + r(), R = i === 8 ? 0 : h * (0.05 + r() * 0.15), m = new THREE.Mesh(geo, mat);
    m.position.set(Math.cos(a) * R, h * (i === 8 ? 0.86 : 0.55 + r() * 0.24), Math.sin(a) * R); m.castShadow = true; g.add(m);
  }
  return g;
}

/** Bahçe duvarı / çit, kapı, yürüyüş yolu, araç yolu, çalı ve ağaçlar. entry: {x, y, dir} – ana giriş (dir: içeri yön). */
export function gardenMesh(bounds, outer, entry, { industrial = false, margin = 6 } = {}) {
  const g = new THREE.Group();
  const x0 = bounds.minx - margin, x1 = bounds.maxx + margin, y0 = bounds.miny - margin, y1 = bounds.maxy + margin;
  const a = entry ? (entry.dir + 180) * Math.PI / 180 : -Math.PI / 2, ex = entry ? entry.x : (x0 + x1) / 2, ey = entry ? entry.y : bounds.miny;
  const dx = Math.round(Math.cos(a)), dy = Math.round(Math.sin(a)); // dışarı yön (eksene oturtulmuş)
  const gx = dx ? (dx > 0 ? x1 : x0) : ex, gy = dy ? (dy > 0 ? y1 : y0) : ey, gw = industrial ? 5 : 1.4;
  const wall = std('#ffffff', 0.95, { map: mtex(T.plaster()), color: '#ddd6c8' }), cap = std('#9a958b', 0.8), bars = std('#2f3438', 0.45, { metalness: 0.6 });
  const side = (ax, ay, bx, by) => {
    const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L, r = Math.atan2(uy, ux);
    const s = (gx - ax) * ux + (gy - ay) * uy, on = Math.abs((gx - ax) * uy - (gy - ay) * ux) < 0.01 && s > 0 && s < L;
    for (const [p, q] of on ? [[0, s - gw / 2], [s + gw / 2, L]] : [[0, L]]) {
      if (q - p < 0.1) continue; const m = (p + q) / 2;
      g.add(box(q - p, 0.6, 0.2, wall, ax + ux * m, ay + uy * m, 0.3, r), box(q - p, 0.05, 0.28, cap, ax + ux * m, ay + uy * m, 0.62, r));
      const n = Math.max(1, Math.round((q - p) / 0.14)), im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.018, 0.95, 0.018), bars, n + 1);
      for (let k = 0; k <= n; k++) { const t = p + ((q - p) * k) / n; im.setMatrixAt(k, new THREE.Matrix4().setPosition(V(ax + ux * t, ay + uy * t, 1.1))); }
      im.castShadow = true; g.add(im);
      for (const zz of [0.75, 1.5]) g.add(box(q - p, 0.035, 0.03, bars, ax + ux * m, ay + uy * m, zz, r));
    }
    if (on) for (const t of [s - gw / 2, s + gw / 2]) g.add(box(0.35, 1.75, 0.35, wall, ax + ux * t, ay + uy * t, 0.875, r), box(0.45, 0.07, 0.45, cap, ax + ux * t, ay + uy * t, 1.78, r));
  };
  side(x0, y0, x1, y0); side(x1, y0, x1, y1); side(x1, y1, x0, y1); side(x0, y1, x0, y0);
  const plane = (cx, cy, w, d, z, mat) => { const p = new THREE.PlaneGeometry(w, d); const u = p.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * w, u.getY(i) * d); p.rotateX(-Math.PI / 2); const m = new THREE.Mesh(p, mat); m.position.copy(V(cx, cy, z)); m.receiveShadow = true; g.add(m); };
  const pave = std('#ffffff', 0.95, { map: mtex(T.paving()) }), asph = std('#ffffff', 0.95, { map: mtex(T.asphalt()) });
  const L = Math.hypot(gx - ex, gy - ey);
  if (industrial) plane((x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0, -0.012, asph);
  else plane((gx + ex) / 2, (gy + ey) / 2, dx ? L : 1.5, dx ? 1.5 : L, -0.008, pave);
  // sokak
  const W = x1 - x0 + 40, D = y1 - y0 + 40;
  if (dx) { plane(gx + dx * 1.2, (y0 + y1) / 2, 2.2, D, -0.012, pave); plane(gx + dx * 5.5, (y0 + y1) / 2, 6.4, D, -0.014, asph); } else { plane((x0 + x1) / 2, gy + dy * 1.2, W, 2.2, -0.012, pave); plane((x0 + x1) / 2, gy + dy * 5.5, W, 6.4, -0.014, asph); }
  if (!industrial) {
    const r = seeded(77), inside = (x, y) => x > bounds.minx - 1.8 && x < bounds.maxx + 1.8 && y > bounds.miny - 1.8 && y < bounds.maxy + 1.8;
    const onPath = (x, y) => (dx ? Math.abs(y - ey) < 1.8 && (x - ex) * dx > -1 : Math.abs(x - ex) < 1.8 && (y - ey) * dy > -1);
    let k = 0;
    for (const [x, y] of [[x0 + 2, y0 + 2], [x1 - 2, y0 + 2.2], [x1 - 2.1, y1 - 2], [x0 + 2.2, y1 - 2.1], [(x0 + x1) / 2 + 3, y1 - 1.9], [x0 + 1.9, (y0 + y1) / 2 + 2.5]]) { k++; if (inside(x, y) || onPath(x, y) || (x - ex) * dx + (y - ey) * dy > 0.5) continue; const t = treeMesh(3.4 + r() * 1.6, k); t.position.copy(V(x, y, 0)); g.add(t); }
    const bush = std('#c9d8b5', 1, { map: T.leaf() }), bg = new THREE.IcosahedronGeometry(0.4, 2);
    for (let i = 0; i < 26; i++) { const s = r() * 4, x = s < 1 ? x0 + 0.7 : s < 2 ? x1 - 0.7 : x0 + r() * (x1 - x0), y = s >= 3 ? y0 + 0.7 : s >= 2 ? y1 - 0.7 : y0 + r() * (y1 - y0); if (onPath(x, y)) continue; const m = new THREE.Mesh(bg, bush); m.scale.set(0.9 + r() * 0.5, 0.8 + r() * 0.4, 0.9 + r() * 0.5); m.position.copy(V(x, y, 0.25)); m.castShadow = true; g.add(m); }
  }
  void outer;
  return mergeMeshes(g);
}

/** Bulutlu gökyüzü (ufka doğru açılan) – eşit dikdörtgen izdüşümlü. */
export function skyTex(night) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d'), q = g.createLinearGradient(0, 0, 0, 512), r = seeded(5);
  if (night) { q.addColorStop(0, '#050914'); q.addColorStop(0.5, '#1b2740'); q.addColorStop(1, '#0d1526'); } else { q.addColorStop(0, '#3f7fc4'); q.addColorStop(0.32, '#86b6e4'); q.addColorStop(0.5, '#dfeaf3'); q.addColorStop(0.52, '#c9d6c0'); q.addColorStop(1, '#9fb087'); }
  g.fillStyle = q; g.fillRect(0, 0, 1024, 512);
  if (night) for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.7})`; g.fillRect(r() * 1024, r() * 235, 1, 1); }
  else for (let i = 0; i < 20; i++) { const x = r() * 1024, y = 95 + r() * 110, s = 0.5 + (205 - y) / 130; for (let k = 0; k < 16; k++) { const X = x + (r() - 0.5) * 130 * s, Y = y + (r() - 0.5) * 16 * s, R = (10 + r() * 22) * s, w = g.createRadialGradient(X, Y, 0, X, Y, R); w.addColorStop(0, 'rgba(255,255,255,.30)'); w.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = w; g.fillRect(X - R, Y - R, 2 * R, 2 * R); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; return t;
}

/** Yansıma ve dolaylı ışık için nötr ortam (renk bulaştırmaz). */
export function envTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 32; const g = c.getContext('2d'), q = g.createLinearGradient(0, 0, 0, 32);
  q.addColorStop(0, '#ffffff'); q.addColorStop(0.45, '#eef1f4'); q.addColorStop(0.55, '#d9d3c9'); q.addColorStop(1, '#a89f92'); g.fillStyle = q; g.fillRect(0, 0, 64, 32); g.fillStyle = '#fff'; g.fillRect(8, 6, 10, 6); g.fillRect(40, 5, 12, 7);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; return t;
}

/** Aynı malzemeli parçaları tek ağda birleştirir (çok daha az çizim çağrısı). */
export function mergeMeshes(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), by = new Map(), keep = [];
  root.traverse((o) => { if (!o.isMesh || o === root) return; if (o.isInstancedMesh || Array.isArray(o.material)) { keep.push(o); return; } const k = `${o.material.uuid}|${o.castShadow}`; if (!by.has(k)) by.set(k, []); by.get(k).push(o); });
  const out = [], v = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const list of by.values()) {
    const pos = [], nor = [], uv = [];
    for (const o of list) {
      const m = inv.clone().multiply(o.matrixWorld); nm.getNormalMatrix(m);
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, flip = m.determinant() < 0;
      for (let i = 0; i < P.count; i++) { const k = flip ? i - (i % 3) + (2 - (i % 3)) : i; v.fromBufferAttribute(P, k).applyMatrix4(m); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(N, k).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); if (U) uv.push(U.getX(k), U.getY(k)); else uv.push(0, 0); }
      o.geometry.dispose();
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(g, list[0].material); m.castShadow = list[0].castShadow; m.receiveShadow = true; out.push(m);
  }
  for (const o of keep) { const m = inv.clone().multiply(o.matrixWorld); o.removeFromParent(); m.decompose(o.position, o.quaternion, o.scale); out.push(o); }
  root.clear(); for (const m of out) root.add(m);
  return root;
}
