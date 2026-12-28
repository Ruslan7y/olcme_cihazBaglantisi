// Eşya kataloğu: gerçek ölçülü, ayrıntılı (döşeme, ahşap, mermer dokulu) modeller. Hepsi kodla üretilir; dosya gerekmez.
// Yerel eksen: x sağ, y ön taraf (duvara sırtı -y), z yükseklik.
import * as THREE from 'three';
import { tex, treeMesh, mergeMeshes } from './house.js';

const noise = (g, n, r, k, a, lo, hi, s = 2) => { for (let i = 0; i < k; i++) { const v = Math.round(lo + r() * (hi - lo)); g.fillStyle = `rgba(${v},${v},${v},${a})`; g.fillRect(r() * n, r() * n, 1 + r() * s, 1 + r() * s); } };
const F = {
  fabric: () => tex('fabric', 256, 0.35, (g, n, r) => { g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); for (let i = 0; i < n; i += 4) { g.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.07})`; g.fillRect(i, 0, 2, n); g.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.07})`; g.fillRect(0, i, n, 2); } noise(g, n, r, 1800, 0.12, 120, 255); }),
  wood: () => tex('woodgrain', 512, 1.1, (g, n, r) => { g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); for (let k = 0; k < 190; k++) { const y = r() * n, a = 0.03 + r() * 0.08; g.strokeStyle = `rgba(70,40,15,${a})`; g.lineWidth = 0.6 + r() * 2.4; g.beginPath(); g.moveTo(0, y); const o = r() * 9; g.bezierCurveTo(n * 0.3, y + o, n * 0.6, y - o, n, y); g.stroke(); } }),
  marble: () => tex('marble', 512, 1.4, (g, n, r) => { g.fillStyle = '#f3f2ef'; g.fillRect(0, 0, n, n); for (let k = 0; k < 26; k++) { g.strokeStyle = `rgba(110,112,120,${0.06 + r() * 0.17})`; g.lineWidth = 0.6 + r() * 3; let x = r() * n, y = r() * n; g.beginPath(); g.moveTo(x, y); for (let i = 0; i < 9; i++) { x += (r() - 0.3) * 90; y += (r() - 0.35) * 90; g.lineTo(x, y); } g.stroke(); } }),
  rug: () => tex('rug', 512, 0, (g, n) => { g.fillStyle = '#efe6d6'; g.fillRect(0, 0, n, n); const c = ['#8c3b34', '#2f4a63', '#c7a15a']; [0, 26, 50].forEach((o, i) => { g.strokeStyle = c[i]; g.lineWidth = i ? 5 : 16; g.strokeRect(o + 10, o + 10, n - 2 * o - 20, n - 2 * o - 20); }); for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const x = 100 + i * 78, y = 100 + j * 78; g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = c[(i + j) % 3]; g.fillRect(-19, -19, 38, 38); g.fillStyle = '#efe6d6'; g.fillRect(-9, -9, 18, 18); g.restore(); } }),
  books: () => tex('books', 512, 0, (g, n, r) => { g.fillStyle = '#4a3a2c'; g.fillRect(0, 0, n, n); let x = 4; while (x < n - 8) { const w = 12 + r() * 22, h = n * (0.68 + r() * 0.27); g.fillStyle = `hsl(${Math.round(r() * 360)},${Math.round(22 + r() * 30)}%,${Math.round(30 + r() * 38)}%)`; g.fillRect(x, n - h, w - 2, h); g.fillStyle = 'rgba(255,240,200,.45)'; g.fillRect(x + 2, n - h * 0.8, w - 6, 5); x += w; } }),
  screen: () => tex('screen', 512, 0, (g, n) => { const q = g.createLinearGradient(0, 0, n, n); q.addColorStop(0, '#0f2c52'); q.addColorStop(0.5, '#2a6f9e'); q.addColorStop(1, '#e79a5b'); g.fillStyle = q; g.fillRect(0, 0, n, n); g.fillStyle = 'rgba(8,20,35,.85)'; g.beginPath(); g.moveTo(0, n); g.lineTo(0, n * 0.7); g.lineTo(n * 0.25, n * 0.45); g.lineTo(n * 0.45, n * 0.72); g.lineTo(n * 0.7, n * 0.4); g.lineTo(n, n * 0.75); g.lineTo(n, n); g.fill(); }),
};
const scaled = (t, m) => { const c = t.clone(); c.needsUpdate = true; c.repeat.set(1 / m, 1 / m); return c; };
const _m = new Map();
/** Paylaşılan malzeme (aynı renk bir kez üretilir). */
function mat(kind, color = '#ffffff') {
  const k = `${kind}|${color}`;
  if (_m.has(k)) return _m.get(k);
  const S = (o) => new THREE.MeshStandardMaterial({ color, ...o });
  const m = {
    fabric: () => S({ map: scaled(F.fabric(), 0.35), roughness: 1 }), wood: () => S({ map: scaled(F.wood(), 1.1), roughness: 0.55 }), lacquer: () => S({ roughness: 0.32 }),
    marble: () => S({ map: scaled(F.marble(), 1.4), roughness: 0.22 }), metal: () => S({ roughness: 0.28, metalness: 0.85 }), steel: () => S({ roughness: 0.35, metalness: 0.6 }), plastic: () => S({ roughness: 0.6 }),
    ceramic: () => S({ roughness: 0.12 }), black: () => S({ color: '#111417', roughness: 0.25 }), glass: () => S({ color: '#bfe0ee', transparent: true, opacity: 0.28, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false }),
    mirror: () => S({ color: '#cfdde4', roughness: 0.05, metalness: 0.9 }), rug: () => S({ map: F.rug(), roughness: 1 }), books: () => S({ map: F.books(), roughness: 0.9 }),
    screen: () => new THREE.MeshStandardMaterial({ map: F.screen(), emissive: '#ffffff', emissiveMap: F.screen(), emissiveIntensity: 0.55, roughness: 0.2 }), water: () => S({ color: '#8cc7dd', transparent: true, opacity: 0.6, roughness: 0.05 }), glow: () => S({ emissive: color, emissiveIntensity: 0.8 }),
  }[kind]();
  m.userData.shared = true; _m.set(k, m); return m;
}
/** Kenarları yuvarlatılmış kutu; UV metre ölçeklidir. */
function rgeo(w, h, d, r = 0.02) {
  r = Math.max(0.002, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
  const a = w / 2 - r, b = d / 2 - r, s = new THREE.Shape(), q = Math.min(r * 1.5, a, b);
  s.moveTo(-a + q, -b); s.lineTo(a - q, -b); s.quadraticCurveTo(a, -b, a, -b + q); s.lineTo(a, b - q); s.quadraticCurveTo(a, b, a - q, b); s.lineTo(-a + q, b); s.quadraticCurveTo(-a, b, -a, b - q); s.lineTo(-a, -b + q); s.quadraticCurveTo(-a, -b, -a + q, -b);
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: r > 0.03 ? 4 : 2, curveSegments: 5 });
  g.rotateX(-Math.PI / 2); g.translate(0, -(h / 2 - r), 0); return g;
}

class Kit {
  constructor(g) { this.g = g; }
  /** Kutu: genişlik, yükseklik, derinlik, malzeme, merkez x, y(ön), alt kot z, köşe yarıçapı. */
  box(w, h, d, m, x, y, z, r = 0.008) { const o = new THREE.Mesh(r ? rgeo(w, h, d, r) : new THREE.BoxGeometry(w, h, d), m); o.position.set(x, z + h / 2, -y); return this._(o); }
  cyl(r, h, m, x, y, z, r2 = r, n = 24) { const o = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, h, n), m); o.position.set(x, z + h / 2, -y); return this._(o); }
  ball(r, m, x, y, z, sx = 1, sy = 1, sz = 1) { const o = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), m); o.scale.set(sx, sz, sy); o.position.set(x, z, -y); return this._(o); }
  /** Dikey düzlem (ön yüz +y). */
  face(w, h, m, x, y, z) { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.position.set(x, z + h / 2, -y); o.rotation.y = Math.PI; return this._(o); }
  _(o) { o.castShadow = !o.material.transparent; o.receiveShadow = true; this.g.add(o); return o; }
}
const legs = (k, w, d, h, m, r = 0.02, inset = 0.06) => { for (const x of [-1, 1]) for (const y of [-1, 1]) k.cyl(r * 0.75, h, m, x * (w / 2 - inset), y * (d / 2 - inset), 0, r, 12); };

function sofa(k, it, seats) {
  const f = mat('fabric', it.color || '#8a97a3'), f2 = mat('fabric', '#d9b98a'), wd = mat('wood', '#7a5436'), { w, d } = it, arm = 0.2;
  legs(k, w, d, 0.12, wd, 0.028, 0.1);
  k.box(w - 0.06, 0.22, d - 0.06, f, 0, 0, 0.12, 0.05);
  k.box(w - 2 * arm + 0.04, 0.5, 0.2, f, 0, -d / 2 + 0.13, 0.3, 0.08);
  for (const s of [-1, 1]) k.box(arm, 0.42, d - 0.05, f, s * (w / 2 - arm / 2), 0, 0.2, 0.075);
  const sw = (w - 2 * arm) / seats;
  for (let i = 0; i < seats; i++) { const x = -w / 2 + arm + sw * (i + 0.5); k.box(sw - 0.02, 0.17, d - 0.3, f, x, 0.09, 0.31, 0.06); const b = k.box(sw - 0.05, 0.4, 0.17, f, x, -d / 2 + 0.29, 0.44, 0.075); b.rotation.x = -0.16; }
  for (const s of seats > 1 ? [-1, 1] : [1]) { const p = k.box(0.42, 0.4, 0.13, f2, s * (w / 2 - arm - 0.24), -d / 2 + 0.42, 0.47, 0.06); p.rotation.set(-0.28, 0, s * 0.14); }
}
function chair(k, wood = '#8b623f', seat = '#c9bda8', x = 0, y = 0, rot = 0) {
  const g = new THREE.Group(), q = new Kit(g), wd = mat(wood === '#e9e7e2' ? 'lacquer' : 'wood', wood), f = mat('fabric', seat);
  for (const a of [-1, 1]) { q.box(0.035, 0.44, 0.035, wd, a * 0.19, 0.18, 0, 0.008); const l = q.box(0.035, 0.92, 0.035, wd, a * 0.19, -0.2, 0, 0.008); l.rotation.x = 0.05; }
  q.box(0.44, 0.07, 0.44, f, 0, 0, 0.42, 0.03);
  for (let i = 0; i < 3; i++) q.box(0.37, 0.07, 0.02, wd, 0, -0.215 - i * 0.008, 0.57 + i * 0.12, 0.008);
  g.position.set(x, 0, -y); g.rotation.y = rot; k.g.add(g);
}
function bed(k, it, dbl) {
  const { w, d } = it, wd = mat('wood', it.color || '#9a6f4a'), sh = mat('fabric', '#fbfaf7'), du = mat('fabric', dbl ? '#7f93a6' : '#d98f6c'), hb = mat('fabric', dbl ? '#b9ab97' : '#e8d9c0');
  k.box(w, 0.24, d - 0.08, wd, 0, 0.04, 0.08, 0.02); k.box(w + 0.06, 1.05, 0.09, hb, 0, -d / 2 + 0.05, 0.06, 0.035);
  for (let i = 0; i < (dbl ? 5 : 3); i++) { const n = dbl ? 5 : 3, p = (w - 0.04) / n; k.box(p - 0.015, 0.62, 0.05, hb, -w / 2 + 0.02 + p * (i + 0.5), -d / 2 + 0.11, 0.46, 0.022); }
  k.box(w - 0.06, 0.24, d - 0.18, sh, 0, 0.05, 0.32, 0.06);
  k.box(w + 0.02, 0.13, d * 0.62, du, 0, d * 0.16, 0.49, 0.055); k.box(w + 0.03, 0.05, 0.28, sh, 0, -d * 0.13, 0.57, 0.022);
  for (const s of dbl ? [-1, 1] : [0]) { const p = k.box(dbl ? w * 0.42 : 0.62, 0.15, 0.42, sh, s * w * 0.24, -d / 2 + 0.4, 0.55, 0.07); p.rotation.x = -0.18; }
}
function kitchen(k, it) {
  const { w, d } = it, door = mat('lacquer', it.color || '#eef0ee'), wd = mat('wood', '#a97c52'), top = mat('marble', '#ffffff'), st = mat('metal', '#c6ccd0'), bl = mat('black'), kick = mat('plastic', '#3a3d40');
  k.box(w, 0.1, d - 0.08, kick, 0, -0.04, 0, 0); k.box(w, 0.76, d - 0.03, wd, 0, -0.015, 0.1, 0);
  const n = Math.max(1, Math.round(w / 0.6)), p = w / n, L = -w / 2;
  const hob = it.hob ?? (n >= 4 ? n - 2 : -1), sink = it.sink ?? (n >= 2 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const x = L + p * (i + 0.5);
    if (i === hob) { k.box(p - 0.008, 0.6, 0.02, bl, x, d / 2 - 0.02, 0.17, 0.004); k.box(p - 0.1, 0.02, 0.025, st, x, d / 2 + 0.01, 0.68, 0.006); k.box(p - 0.008, 0.07, 0.022, st, x, d / 2 - 0.02, 0.785, 0.004); }
    else if (i % 3 === 2) for (let q = 0; q < 3; q++) { k.box(p - 0.008, 0.242, 0.02, door, x, d / 2 - 0.02, 0.112 + q * 0.248, 0.005); k.box(0.16, 0.012, 0.02, st, x, d / 2, 0.3 + q * 0.248, 0.004); }
    else { k.box(p - 0.008, 0.74, 0.02, door, x, d / 2 - 0.02, 0.112, 0.005); k.box(0.012, 0.16, 0.02, st, x + (i % 2 ? -1 : 1) * (p / 2 - 0.05), d / 2, 0.62, 0.004); }
  }
  k.box(w + 0.01, 0.04, d, top, 0, 0, 0.86, 0.006); k.box(w, 0.55, 0.012, mat('marble', '#f4f1ea'), 0, -d / 2 + 0.007, 0.9, 0);
  const sx = L + p * (sink + 0.5);
  k.box(0.5, 0.006, 0.4, st, sx, 0.02, 0.899, 0.002); k.box(0.42, 0.004, 0.32, mat('steel', '#6d757a'), sx, 0.02, 0.904, 0.002); k.cyl(0.013, 0.28, st, sx, -0.22, 0.9); const sp = k.box(0.022, 0.022, 0.18, st, sx, -0.14, 1.17, 0.008); sp.rotation.x = 0.1;
  if (hob >= 0) { const hx = L + p * (hob + 0.5); k.box(p - 0.03, 0.008, 0.5, bl, hx, 0, 0.9, 0.003); for (const a of [-1, 1]) for (const b of [-1, 1]) k.cyl(0.07 + (a + b) * 0.008, 0.006, mat('steel', '#4b5257'), hx + a * p * 0.21, b * 0.12, 0.907); }
  // üst dolaplar: [başlangıç, bitiş] (pencere önü boş bırakılır)
  for (const [a, b] of it.upper || [[0, w]]) {
    const c = Math.max(1, Math.round((b - a) / 0.6)), q = (b - a) / c; if (b - a < 0.35) continue;
    k.box(b - a, 0.72, 0.33, wd, L + (a + b) / 2, -d / 2 + 0.165, 1.45, 0);
    for (let i = 0; i < c; i++) { const x = L + a + q * (i + 0.5), over = hob >= 0 && Math.abs(x - (L + p * (hob + 0.5))) < q / 2; if (over) { k.box(q - 0.01, 0.12, 0.42, st, x, -d / 2 + 0.21, 1.38, 0.01); } k.box(q - 0.008, 0.71, 0.018, door, x, -d / 2 + 0.34, 1.455, 0.005); k.box(0.012, 0.14, 0.018, st, x + (i % 2 ? -1 : 1) * (q / 2 - 0.05), -d / 2 + 0.355, 1.5, 0.004); }
    k.box(b - a - 0.04, 0.008, 0.02, mat('glow', '#ffe3b0'), L + (a + b) / 2, -d / 2 + 0.2, 1.44, 0);
  }
}
const plant = (k, h) => { k.cyl(0.13, 0.28, mat('ceramic', '#e6e1d8'), 0, 0, 0, 0.18); k.cyl(0.165, 0.01, mat('plastic', '#4a3526'), 0, 0, 0.27); const lf = mat('lacquer', '#3f7a45'); for (let i = 0; i < 15; i++) { const a = i * 2.4, t = 0.35 + (i % 5) * 0.13, L = h * 0.55, o = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), lf); o.scale.set(0.07, L / 2, 0.012); const g = new THREE.Group(); o.position.y = L / 2; g.add(o); g.position.set(0, 0.28 + (i % 3) * h * 0.12, 0); g.rotation.set(0, a, 0); o.parent.children[0].rotation.x = 0; const w = new THREE.Group(); w.rotation.z = t; w.add(g.children[0]); g.add(w); o.castShadow = true; k.g.add(g); } };

/** cat: mobilya grubu; wall: sırtı duvara; tall: kameranın görüşünü kesebilecek dolu yükseklik (m). */
export const ITEMS = {
  kanepe3: { name: 'Kanepe (3 kişilik)', cat: 'Salon', w: 2.2, d: 0.95, h: 0.84, wall: true, build: (k, it) => sofa(k, it, 3) },
  kanepe2: { name: 'Kanepe (2 kişilik)', cat: 'Salon', w: 1.65, d: 0.92, h: 0.84, wall: true, build: (k, it) => sofa(k, it, 2) },
  berjer: { name: 'Berjer', cat: 'Salon', w: 0.95, d: 0.88, h: 0.84, build: (k, it) => sofa(k, { color: '#b5835a', ...it }, 1) },
  sehpa: { name: 'Orta sehpa', cat: 'Salon', w: 1.1, d: 0.6, h: 0.42, build: (k, it) => { k.box(it.w, 0.035, it.d, mat('marble'), 0, 0, 0.385, 0.012); k.box(it.w - 0.12, 0.025, it.d - 0.12, mat('wood', '#8b623f'), 0, 0, 0.13, 0.008); legs(k, it.w, it.d, 0.385, mat('metal', '#b08d57'), 0.014, 0.05); k.box(0.24, 0.03, 0.17, mat('lacquer', '#2f4a63'), -0.2, 0.05, 0.42, 0.004); k.box(0.21, 0.025, 0.15, mat('lacquer', '#c9beab'), -0.19, 0.05, 0.45, 0.004); k.cyl(0.05, 0.14, mat('ceramic', '#e8e4dc'), 0.28, 0, 0.42, 0.035); } },
  tv: { name: 'TV ünitesi + televizyon', cat: 'Salon', w: 1.9, d: 0.42, h: 1.35, wall: true, build: (k, it) => { const wd = mat('wood', it.color || '#a27650'), l = mat('lacquer', '#f1f1ee'); k.box(it.w, 0.4, it.d, wd, 0, 0, 0.12, 0.01); for (let i = 0; i < 3; i++) { const p = it.w / 3; k.box(p - 0.02, 0.34, 0.02, i === 1 ? wd : l, -it.w / 2 + p * (i + 0.5), it.d / 2, 0.15, 0.006); } legs(k, it.w, it.d, 0.12, mat('black'), 0.018); k.box(1.45, 0.83, 0.045, mat('black'), 0, -0.1, 0.62, 0.01); k.face(1.41, 0.79, mat('screen'), 0, -0.076, 0.64); k.box(0.5, 0.02, 0.22, mat('black'), 0, -0.08, 0.52, 0.006); k.box(0.06, 0.12, 0.05, mat('black'), 0, -0.1, 0.52, 0.01); k.box(0.9, 0.06, 0.08, mat('fabric', '#26292d'), 0, 0.08, 0.52, 0.02); } },
  masa: { name: 'Yemek masası + sandalyeler', cat: 'Salon', w: 2.0, d: 1.9, h: 0.92, build: (k, it) => { const wd = mat('wood', it.color || '#8b5e3c'); const L = Math.max(1.2, it.w - 0.2); k.box(L, 0.045, 0.9, wd, 0, 0, 0.715, 0.018); for (const x of [-1, 1]) for (const y of [-1, 1]) k.box(0.07, 0.715, 0.07, wd, x * (L / 2 - 0.09), y * 0.36, 0, 0.01); k.box(L - 0.2, 0.08, 0.03, wd, 0, 0.36, 0.63, 0.004); k.box(L - 0.2, 0.08, 0.03, wd, 0, -0.36, 0.63, 0.004); const n = L > 1.6 ? 3 : 2; for (let i = 0; i < n; i++) { const x = -L / 2 + (L / n) * (i + 0.5); chair(k, '#8b5e3c', '#cfc4b1', x, 0.62, 0); chair(k, '#8b5e3c', '#cfc4b1', x, -0.62, Math.PI); } k.cyl(0.05, 0.18, mat('ceramic', '#6d8a96'), 0, 0, 0.76, 0.075); k.box(L * 0.7, 0.004, 0.3, mat('fabric', '#e6dcc9'), 0, 0, 0.76, 0); } },
  tekmasa: { name: 'Masa', cat: 'Salon', w: 1.6, d: 0.8, h: 0.75, build: (k, it) => { k.box(it.w, 0.04, it.d, mat('wood', it.color || '#b98d61'), 0, 0, 0.71, 0.012); legs(k, it.w, it.d, 0.71, mat('steel', '#5d666c'), 0.03, 0.08); } },
  sandalye: { name: 'Sandalye', cat: 'Salon', w: 0.46, d: 0.5, h: 0.92, build: (k, it) => chair(k, it.color || '#8b623f') },
  kitaplik: { name: 'Kitaplık', cat: 'Salon', w: 1.2, d: 0.32, h: 2.0, wall: true, tall: 2.0, build: (k, it) => { const wd = mat('wood', it.color || '#8f6844'), H = it.h; for (const s of [-1, 1]) k.box(0.025, H, it.d, wd, s * (it.w / 2 - 0.012), 0, 0, 0); k.box(it.w, H, 0.01, wd, 0, -it.d / 2 + 0.005, 0, 0); const n = 5; for (let i = 0; i <= n; i++) k.box(it.w, 0.025, it.d, wd, 0, 0, Math.min(H - 0.025, 0.04 + (i * (H - 0.065)) / n), 0); for (let i = 0; i < n; i++) { const z = 0.066 + (i * (H - 0.065)) / n, b = mat('books'); k.box(it.w * (0.45 + 0.1 * (i % 3)), 0.27, it.d * 0.65, b, (i % 2 ? -1 : 1) * it.w * 0.14, -0.02, z, 0); } k.cyl(0.05, 0.16, mat('ceramic', '#c4704f'), it.w * 0.34, 0, 0.066 + (H - 0.065) / n, 0.03); } },
  hali: { name: 'Halı', cat: 'Salon', w: 2.4, d: 1.6, h: 0.02, flat: true, build: (k, it) => { const o = new THREE.Mesh(new THREE.BoxGeometry(it.w, 0.014, it.d), [mat('fabric', '#8c3b34'), mat('fabric', '#8c3b34'), mat('rug'), mat('fabric'), mat('fabric'), mat('fabric')]); o.position.y = 0.012; o.receiveShadow = true; k.g.add(o); } },
  bitki: { name: 'Saksı bitkisi', cat: 'Salon', w: 0.5, d: 0.5, h: 1.2, build: (k, it) => plant(k, it.h) },
  lambader: { name: 'Lambader', cat: 'Salon', w: 0.42, d: 0.42, h: 1.6, build: (k, it) => { k.cyl(0.15, 0.02, mat('metal', '#a98f63'), 0, 0, 0); k.cyl(0.011, it.h - 0.25, mat('metal', '#a98f63'), 0, 0, 0.02); k.cyl(0.21, 0.27, mat('glow', '#f5e6c8'), 0, 0, it.h - 0.28, 0.14); } },
  mutfak: { name: 'Mutfak dolabı ve tezgâh', cat: 'Mutfak', w: 3.0, d: 0.6, h: 2.17, wall: true, build: kitchen },
  buzdolabi: { name: 'Buzdolabı', cat: 'Mutfak', w: 0.7, d: 0.68, h: 1.86, wall: true, tall: 1.86, build: (k, it) => { const s = mat('steel', '#c3c9cd'), m = mat('metal', '#8e979d'); k.box(it.w, it.h, it.d - 0.06, s, 0, -0.03, 0.02, 0.015); k.box(it.w - 0.006, it.h * 0.64, 0.05, s, 0, it.d / 2 - 0.03, 0.03, 0.012); k.box(it.w - 0.006, it.h * 0.34, 0.05, s, 0, it.d / 2 - 0.03, 0.036 + it.h * 0.65, 0.012); k.box(0.02, 0.55, 0.03, m, -it.w / 2 + 0.06, it.d / 2 + 0.015, 0.55, 0.008); k.box(0.02, 0.3, 0.03, m, -it.w / 2 + 0.06, it.d / 2 + 0.015, 1.27, 0.008); } },
  mutfakmasa: { name: 'Mutfak masası (4 kişilik)', cat: 'Mutfak', w: 1.2, d: 1.8, h: 0.92, build: (k, it) => { k.box(it.w, 0.035, 0.75, mat('wood', it.color || '#c79a6b'), 0, 0, 0.725, 0.014); legs(k, it.w, 0.75, 0.725, mat('lacquer', '#f0efec'), 0.028, 0.07); for (const x of [-0.29, 0.29]) { chair(k, '#e9e7e2', '#9fb0a4', x, 0.56, 0); chair(k, '#e9e7e2', '#9fb0a4', x, -0.56, Math.PI); } } },
  yatakc: { name: 'Çift kişilik yatak', cat: 'Yatak odası', w: 1.65, d: 2.12, h: 1.1, wall: true, build: (k, it) => bed(k, it, true) },
  yatakt: { name: 'Tek kişilik yatak', cat: 'Yatak odası', w: 0.95, d: 2.05, h: 1.1, wall: true, build: (k, it) => bed(k, it, false) },
  komodin: { name: 'Komodin', cat: 'Yatak odası', w: 0.45, d: 0.4, h: 0.5, wall: true, build: (k, it) => { const wd = mat('wood', it.color || '#9a6f4a'); k.box(it.w, 0.4, it.d, wd, 0, 0, 0.1, 0.01); for (const z of [0.12, 0.31]) { k.box(it.w - 0.03, 0.17, 0.018, mat('lacquer', '#efeeea'), 0, it.d / 2, z, 0.005); k.box(0.1, 0.01, 0.018, mat('metal', '#b08d57'), 0, it.d / 2 + 0.015, z + 0.12, 0.004); } legs(k, it.w, it.d, 0.1, wd, 0.016, 0.04); k.cyl(0.05, 0.16, mat('ceramic', '#d9cdbb'), 0, 0, 0.5, 0.02); k.cyl(0.12, 0.15, mat('glow', '#f6e7c9'), 0, 0, 0.65, 0.08); } },
  gardirop: { name: 'Gardırop', cat: 'Yatak odası', w: 1.8, d: 0.6, h: 2.15, wall: true, tall: 2.15, build: (k, it) => { const wd = mat('wood', it.color || '#a67d55'), n = Math.max(2, Math.round(it.w / 0.5)), p = it.w / n; k.box(it.w, it.h, it.d - 0.03, wd, 0, -0.015, 0, 0.006); for (let i = 0; i < n; i++) { const x = -it.w / 2 + p * (i + 0.5); k.box(p - 0.008, it.h - 0.1, 0.02, i === 1 ? mat('mirror') : mat('lacquer', '#f1efea'), x, it.d / 2 - 0.02, 0.07, 0.004); k.box(0.014, 0.32, 0.02, mat('metal', '#a98f63'), x + (i % 2 ? -1 : 1) * (p / 2 - 0.04), it.d / 2, 0.95, 0.005); } } },
  calisma: { name: 'Çalışma masası + koltuk', cat: 'Çalışma', w: 1.4, d: 1.25, h: 1.2, wall: true, build: (k, it) => { const wd = mat('wood', it.color || '#b98d61'), bl = mat('black'), st = mat('metal', '#5d666c'), y = -it.d / 2 + 0.33; k.box(it.w, 0.035, 0.65, wd, 0, y, 0.71, 0.01); for (const s of [-1, 1]) { k.box(0.045, 0.71, 0.045, st, s * (it.w / 2 - 0.06), y - 0.26, 0, 0.006); k.box(0.045, 0.71, 0.045, st, s * (it.w / 2 - 0.06), y + 0.26, 0, 0.006); } k.box(0.4, 0.5, 0.5, mat('lacquer', '#eeedea'), it.w / 2 - 0.29, y, 0.1, 0.01); k.box(0.6, 0.36, 0.025, bl, -0.12, y - 0.15, 0.86, 0.008); k.face(0.57, 0.33, mat('screen'), -0.12, y - 0.136, 0.875); k.box(0.04, 0.14, 0.03, st, -0.12, y - 0.17, 0.745, 0.006); k.box(0.22, 0.012, 0.16, st, -0.12, y - 0.14, 0.745, 0.005); k.box(0.42, 0.018, 0.13, bl, -0.12, y + 0.12, 0.745, 0.005); const f = mat('fabric', '#33404c'), cy = y + 0.62; for (let i = 0; i < 5; i++) { const a = i * 1.257, l = k.box(0.3, 0.03, 0.045, st, Math.cos(a) * 0.15 - 0.12, cy + Math.sin(a) * 0.15, 0.06, 0.008); l.rotation.y = a; k.ball(0.028, bl, Math.cos(a) * 0.29 - 0.12, cy + Math.sin(a) * 0.29, 0.03); } k.cyl(0.028, 0.34, st, -0.12, cy, 0.08); k.box(0.48, 0.08, 0.46, f, -0.12, cy, 0.42, 0.035); const b = k.box(0.45, 0.58, 0.06, f, -0.12, cy + 0.23, 0.56, 0.03); b.rotation.x = 0.13; for (const s of [-1, 1]) k.box(0.05, 0.03, 0.26, bl, -0.12 + s * 0.26, cy + 0.03, 0.64, 0.01); } },
  lavabo: { name: 'Banyo dolabı + lavabo + ayna', cat: 'Banyo', w: 0.8, d: 0.48, h: 1.95, wall: true, build: (k, it) => { const l = mat('lacquer', it.color || '#6f8790'), c = mat('ceramic', '#fdfdfc'), st = mat('metal', '#cfd4d8'); k.box(it.w, 0.48, it.d - 0.03, l, 0, -0.015, 0.32, 0.01); for (const s of [-1, 1]) { k.box(it.w / 2 - 0.01, 0.46, 0.018, l, (s * it.w) / 4, it.d / 2 - 0.02, 0.33, 0.005); k.box(0.012, 0.14, 0.018, st, s * 0.04, it.d / 2, 0.55, 0.004); } k.box(it.w + 0.02, 0.05, it.d, c, 0, 0, 0.8, 0.018); k.ball(0.2, mat('ceramic', '#e9eced'), 0, 0.03, 0.853, 1.05, 0.75, 0.06); k.cyl(0.013, 0.13, st, 0, -0.17, 0.85); k.box(0.02, 0.018, 0.13, st, 0, -0.11, 0.965, 0.006); k.box(it.w, 0.75, 0.03, mat('mirror'), 0, -it.d / 2 + 0.02, 1.15, 0.008); k.box(it.w * 0.8, 0.03, 0.06, mat('glow', '#fff3da'), 0, -it.d / 2 + 0.05, 1.93, 0.01); } },
  klozet: { name: 'Klozet', cat: 'Banyo', w: 0.38, d: 0.66, h: 0.8, wall: true, build: (k, it) => { const c = mat('ceramic', '#fdfdfc'); k.box(0.38, 0.38, 0.17, c, 0, -it.d / 2 + 0.085, 0.4, 0.035); k.box(0.22, 0.36, 0.42, c, 0, -0.02, 0, 0.07); k.ball(0.19, c, 0, 0.1, 0.34, 1, 1.3, 0.55); k.ball(0.185, mat('ceramic', '#f3f3f1'), 0, 0.1, 0.43, 1, 1.28, 0.12); k.cyl(0.025, 0.012, mat('metal', '#cfd4d8'), 0, -it.d / 2 + 0.085, 0.78); } },
  dus: { name: 'Duşakabin', cat: 'Banyo', w: 0.9, d: 0.9, h: 2.0, wall: true, build: (k, it) => { const g = mat('glass'), st = mat('metal', '#cfd4d8'), { w, d, h } = it; k.box(w, 0.09, d, mat('ceramic', '#fbfbfa'), 0, 0, 0, 0.025); k.box(w - 0.02, h - 0.1, 0.01, g, 0, d / 2 - 0.02, 0.09, 0); k.box(0.01, h - 0.1, d - 0.04, g, w / 2 - 0.02, 0, 0.09, 0); for (const [x, y] of [[-w / 2 + 0.015, d / 2 - 0.02], [w / 2 - 0.02, d / 2 - 0.02], [w / 2 - 0.02, -d / 2 + 0.015]]) k.box(0.025, h - 0.08, 0.025, st, x, y, 0.09, 0.004); k.box(w, 0.025, 0.025, st, 0, d / 2 - 0.02, h - 0.02, 0.004); k.box(0.025, 0.025, d, st, w / 2 - 0.02, 0, h - 0.02, 0.004); k.cyl(0.011, 1.1, st, 0, -d / 2 + 0.05, 0.95); k.cyl(0.11, 0.015, st, 0, -d / 2 + 0.28, 2.0); k.box(0.02, 0.02, 0.26, st, 0, -d / 2 + 0.16, 2.02, 0.004); } },
  kuvet: { name: 'Küvet', cat: 'Banyo', w: 1.7, d: 0.75, h: 0.58, wall: true, build: (k, it) => { const c = mat('ceramic', '#fcfcfb'); k.box(it.w, 0.55, it.d, c, 0, 0, 0, 0.06); k.box(it.w - 0.16, 0.02, it.d - 0.16, mat('water'), 0, 0, 0.545, 0.008); k.cyl(0.015, 0.13, mat('metal', '#cfd4d8'), -it.w / 2 + 0.07, 0, 0.55); } },
  camasir: { name: 'Çamaşır makinesi', cat: 'Banyo', w: 0.6, d: 0.58, h: 0.85, wall: true, build: (k, it) => { k.box(it.w, it.h, it.d, mat('lacquer', '#f4f5f5'), 0, 0, 0, 0.012); const r = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.028, 12, 36), mat('metal', '#c0c6ca')); r.position.set(0, 0.42, -it.d / 2 - 0.005); k._(r); const gl = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 12), mat('black')); gl.scale.z = 0.25; gl.position.set(0, 0.42, -it.d / 2); k._(gl); k.box(it.w - 0.03, 0.1, 0.01, mat('steel', '#dfe3e5'), 0, it.d / 2 + 0.002, 0.73, 0.003); k.cyl(0.03, 0.02, mat('metal', '#aeb5ba'), 0.17, it.d / 2, 0.77).rotation.x = Math.PI / 2; } },
  portmanto: { name: 'Portmanto / vestiyer', cat: 'Antre', w: 1.1, d: 0.35, h: 2.0, wall: true, tall: 0, build: (k, it) => { const wd = mat('wood', it.color || '#8f6844'), l = mat('lacquer', '#efeeea'); k.box(it.w, 0.45, it.d, l, 0, 0, 0, 0.008); k.box(it.w, 0.05, it.d, mat('fabric', '#9a8f7f'), 0, 0, 0.45, 0.02); k.box(it.w, 1.4, 0.025, wd, 0, -it.d / 2 + 0.013, 0.5, 0.004); k.box(it.w, 0.03, 0.26, wd, 0, -0.045, 1.9, 0.006); for (let i = 0; i < 5; i++) k.box(0.02, 0.05, 0.07, mat('metal', '#3a3f45'), -it.w / 2 + (it.w / 5) * (i + 0.5), -it.d / 2 + 0.06, 1.6, 0.006); k.box(0.42, 0.75, 0.1, mat('fabric', '#44566b'), -it.w * 0.2, -it.d / 2 + 0.1, 0.88, 0.045); } },
  raf: { name: 'Çelik depo rafı', cat: 'Depo', w: 2.7, d: 0.8, h: 2.4, tall: 2.4, build: (k, it) => { const up = mat('steel', '#2f62a8'), bm = mat('steel', '#e07a2f'), n = Math.max(2, Math.round(it.h / 0.8)); for (const x of [-1, 1]) for (const y of [-1, 1]) k.box(0.06, it.h, 0.06, up, x * (it.w / 2 - 0.03), y * (it.d / 2 - 0.03), 0, 0); for (let i = 0; i < n; i++) { const z = 0.12 + (i * (it.h - 0.5)) / (n - 1); for (const y of [-1, 1]) k.box(it.w - 0.1, 0.09, 0.04, bm, 0, y * (it.d / 2 - 0.03), z, 0); k.box(it.w - 0.08, 0.02, it.d - 0.08, mat('steel', '#aab2b8'), 0, 0, z + 0.09, 0); for (let q = 0; q < 4; q++) { if ((i * 3 + q) % 5 === 4) continue; const bw = it.w / 4 - 0.12, bh = 0.26 + ((i + q * 2) % 3) * 0.09; k.box(bw, bh, it.d * 0.7, mat('plastic', ['#c19a6b', '#b58b5a', '#cba878'][(i + q) % 3]), -it.w / 2 + (it.w / 4) * (q + 0.5), 0, z + 0.11, 0.006); k.box(0.05, bh + 0.002, it.d * 0.7 + 0.002, mat('plastic', '#d9c49a'), -it.w / 2 + (it.w / 4) * (q + 0.5), 0, z + 0.11, 0); } } } },
  palet: { name: 'Palet + koliler', cat: 'Depo', w: 1.2, d: 0.8, h: 1.15, tall: 1.15, build: (k, it) => { const w = mat('wood', '#c49a6c'); for (let i = 0; i < 5; i++) k.box(it.w, 0.02, 0.12, w, 0, -it.d / 2 + 0.06 + i * 0.17, 0.12, 0); for (const y of [-1, 0, 1]) k.box(it.w, 0.1, 0.09, w, 0, y * (it.d / 2 - 0.05), 0.02, 0); for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) for (let y = 0; y < 2; y++) k.box(0.385, 0.33, 0.385, mat('plastic', ['#c19a6b', '#b88f5f', '#caa77a'][(x + y + z) % 3]), (x - 1) * 0.395, (y - 0.5) * 0.395, 0.14 + z * 0.335, 0.006); } },
  tezgah: { name: 'Satış / kasa tezgâhı', cat: 'İşyeri', w: 1.8, d: 0.65, h: 1.05, build: (k, it) => { k.box(it.w, 1.0, it.d, mat('wood', it.color || '#a67d55'), 0, 0, 0, 0.012); k.box(it.w + 0.06, 0.04, it.d + 0.06, mat('marble'), 0, 0, 1.0, 0.012); k.box(0.34, 0.24, 0.03, mat('black'), -0.4, 0, 1.12, 0.008); k.box(0.05, 0.1, 0.05, mat('steel', '#777f85'), -0.4, 0, 1.04, 0.006); k.box(0.36, 0.09, 0.38, mat('plastic', '#33383d'), 0.35, -0.05, 1.04, 0.01); } },
  dolap: { name: 'Vitrin / dolap', cat: 'İşyeri', w: 1.0, d: 0.4, h: 1.9, wall: true, tall: 1.9, build: (k, it) => { const wd = mat('wood', it.color || '#8f6844'); k.box(it.w, 0.55, it.d, wd, 0, 0, 0, 0.008); k.box(it.w, it.h - 0.55, 0.015, wd, 0, -it.d / 2 + 0.008, 0.55, 0); for (const s of [-1, 1]) k.box(0.02, it.h - 0.55, it.d, wd, s * (it.w / 2 - 0.01), 0, 0.55, 0); for (let i = 0; i < 4; i++) k.box(it.w - 0.04, 0.012, it.d - 0.04, i === 3 ? wd : mat('glass'), 0, 0, 0.9 + i * ((it.h - 0.92) / 3), 0); k.box(it.w - 0.04, it.h - 0.58, 0.008, mat('glass'), 0, it.d / 2 - 0.01, 0.56, 0); for (let i = 0; i < 6; i++) k.cyl(0.05, 0.16, mat('ceramic', ['#c4704f', '#6d8a96', '#d9b98a'][i % 3]), -0.3 + (i % 3) * 0.3, 0, i < 3 ? 0.56 : 0.912, 0.035); } },
  araba: { name: 'Otomobil', cat: 'Dış mekân', w: 1.82, d: 4.4, h: 1.45, out: true, tall: 1.3, build: (k, it) => { const p = new THREE.MeshStandardMaterial({ color: it.color || '#3e5c7e', roughness: 0.22, metalness: 0.45 }), bl = mat('black'); const prof = new THREE.Shape(); [[-2.15, 0.32], [-2.2, 0.62], [-2.05, 0.8], [-1.2, 0.92], [-0.55, 1.4], [0.85, 1.43], [1.65, 0.98], [2.12, 0.92], [2.2, 0.6], [2.12, 0.32]].forEach(([a, b], i) => (i ? prof.lineTo(a, b) : prof.moveTo(a, b))); const body = new THREE.Mesh(new THREE.ExtrudeGeometry(prof, { depth: it.w - 0.22, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.09, bevelSegments: 4 }), p); body.rotation.y = -Math.PI / 2; body.position.set(it.w / 2 - 0.11, 0, 0); k._(body); const win = new THREE.Shape(); [[-1.08, 0.97], [-0.5, 1.36], [0.8, 1.385], [1.45, 1.0]].forEach(([a, b], i) => (i ? win.lineTo(a, b) : win.moveTo(a, b))); const wg = new THREE.Mesh(new THREE.ExtrudeGeometry(win, { depth: it.w - 0.02, bevelEnabled: false }), bl); wg.rotation.y = -Math.PI / 2; wg.position.set(it.w / 2 - 0.01, 0, 0); k._(wg); for (const x of [-1, 1]) for (const y of [-1.35, 1.35]) { const t = k.cyl(0.33, 0.22, bl, x * (it.w / 2 - 0.12), y, 0.22); t.rotation.z = Math.PI / 2; const r = k.cyl(0.2, 0.23, mat('metal', '#b9bfc4'), x * (it.w / 2 - 0.115), y, 0.215, 0.2, 10); r.rotation.z = Math.PI / 2; } for (const x of [-1, 1]) { k.box(0.34, 0.12, 0.06, mat('glow', '#fff7e0'), x * 0.62, 2.2, 0.62, 0.02); k.box(0.34, 0.11, 0.06, mat('glow', '#c92a2a'), x * 0.62, -2.2, 0.72, 0.02); } } },
  agac: { name: 'Ağaç', cat: 'Dış mekân', w: 1.6, d: 1.6, h: 5, out: true, build: (k, it) => k.g.add(treeMesh(it.h, 3 + Math.round((it.x || 0) * 7 + (it.y || 0) * 3) % 50)) },
  bahce: { name: 'Bahçe masası + sandalyeler', cat: 'Dış mekân', w: 1.5, d: 2.0, h: 0.9, out: true, build: (k, it) => { const w = mat('wood', '#a77b52'); for (let i = 0; i < 7; i++) k.box(it.w, 0.025, 0.11, w, 0, -0.39 + i * 0.13, 0.7, 0.004); for (const x of [-1, 1]) for (const y of [-1, 1]) k.box(0.06, 0.7, 0.06, w, x * (it.w / 2 - 0.08), y * 0.36, 0, 0.004); for (const x of [-0.36, 0.36]) { chair(k, '#a77b52', '#e4ddcf', x, 0.66, 0); chair(k, '#a77b52', '#e4ddcf', x, -0.66, Math.PI); } } },
};
export const FURN_CATS = [...new Set(Object.values(ITEMS).map((i) => i.cat))];

export function newItem(type, x, y, rot = 0, extra = {}) { const b = ITEMS[type]; return { type, x: +x.toFixed(3), y: +y.toFixed(3), rot, w: b.w, d: b.d, h: b.h, ...extra }; }

/** Eşyanın 3B modeli (konumlandırılmış). */
export function furnMesh(it) {
  const g = new THREE.Group(), def = ITEMS[it.type];
  if (!def) return g;
  def.build(new Kit(g), it);
  mergeMeshes(g);
  g.position.set(it.x, 0, -it.y); g.rotation.y = ((+it.rot || 0) * Math.PI) / 180;
  g.userData.furnId = it.id;
  return g;
}

/** Plandaki dört köşe. grow: kenar payı (m). */
export function furnPoly(it, grow = 0) {
  const a = ((+it.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), w = it.w / 2 + grow, d = it.d / 2 + grow;
  return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([u, v]) => [it.x + u * c - v * s, it.y + u * s + v * c]);
}
/** Kameranın görüşünü kesen eşya yüksekliği (yoksa 0). */
export const furnTall = (it) => (ITEMS[it.type]?.tall ? it.h : 0);
