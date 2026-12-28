// Akıllı ev cihazlarının 3B gövdeleri, simülasyon görüntüleri (ışık, perde, siren, duman, su, haberleşme) ve kişi.
import * as THREE from 'three';
import { DEVICES } from './smart.js';

const D = Math.PI / 180, V = (x, y, h = 0) => new THREE.Vector3(x, h, -y);
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, ...o });
const COL = { Merkez: '#7c3aed', Aydınlatma: '#f59e0b', Güvenlik: '#dc2626', Emniyet: '#ea580c', Konfor: '#0d9488', 'Dış mekân': '#16a34a' };
export const ICON = { hub: '📡', hubHA: '📡', anahtar: '💡', anahtarL: '💡', priz: '🔌', hareket: '👁', hareketD: '👁', kapi: '🚪', siren: '📢', kilit: '🔒', duman: '🔥', su: '💧', isi: '🌡', vana: '♨️', klima: '❄️', perde: '🪟', panjur: '🪟', sulama: '🌱' };
export const devColor = (t) => COL[DEVICES[t].cat] || '#2563eb';
const rbox = (w, h, d, r) => { const s = new THREE.Shape(), a = w / 2, b = h / 2; r = Math.min(r, a, b); s.moveTo(-a + r, -b); s.lineTo(a - r, -b); s.absarc(a - r, -b + r, r, -Math.PI / 2, 0); s.lineTo(a, b - r); s.absarc(a - r, b - r, r, 0, Math.PI / 2); s.lineTo(-a + r, b); s.absarc(-a + r, b - r, r, Math.PI / 2, Math.PI); s.lineTo(-a, -b + r); s.absarc(-a + r, -b + r, r, Math.PI, 1.5 * Math.PI); const bv = Math.min(0.003, d / 5); const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * bv, bevelEnabled: true, bevelThickness: bv, bevelSize: bv, bevelSegments: 2, curveSegments: 6 }); g.translate(0, 0, bv); return g; };

/** Cihaz gövdesi: +Z yüzü odaya bakar, arkası (z = 0) duvarda. */
function body(type) {
  const g = new THREE.Group(), W = mat('#fafafa'), G = mat('#d5d9de'), B = mat('#1f2937', { roughness: 0.3 }), add = (geo, m, x = 0, y = 0, z = 0, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); g.add(o); return o; };
  const cyl = (r, h, r2 = r) => new THREE.CylinderGeometry(r2, r, h, 28), led = (c, x, y, z, r = 0.004) => { const o = add(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.5 }), x, y, z); o.userData.led = true; return o; };
  switch (type) {
    case 'hub': add(rbox(0.085, 0.085, 0.024, 0.02), W); add(new THREE.TorusGeometry(0.02, 0.0018, 8, 28), new THREE.MeshStandardMaterial({ color: '#60a5fa', emissive: '#3b82f6', emissiveIntensity: 1.2 }), 0, 0, 0.0245); break;
    case 'hubHA': { add(rbox(0.112, 0.112, 0.03, 0.012), mat('#4ade80', { transparent: true, opacity: 0.55 })); add(rbox(0.098, 0.098, 0.022, 0.006), mat('#b9c1c9', { metalness: 0.7 }), 0, 0, 0.004); add(rbox(0.028, 0.075, 0.014, 0.003), mat('#20242a', { metalness: 0.5 }), 0.078, -0.01, 0.006); add(cyl(0.005, 0.11), B, 0.078, 0.075, 0.013); led('#ffffff', -0.04, -0.045, 0.031); led('#22c55e', -0.03, -0.045, 0.031); break; }
    case 'anahtar': case 'anahtarL': add(rbox(0.082, 0.082, 0.009, 0.006), W); add(rbox(0.058, 0.058, 0.005, 0.003), mat('#ffffff'), 0, 0, 0.009, -0.05); led('#38bdf8', 0, -0.022, 0.0165, 0.0018); break;
    case 'priz': add(rbox(0.082, 0.082, 0.009, 0.006), W); add(cyl(0.027, 0.05), W, 0, 0, 0.034, Math.PI / 2); add(cyl(0.021, 0.004), G, 0, 0, 0.0595, Math.PI / 2); for (const s of [-1, 1]) add(cyl(0.0024, 0.002), B, 0.0095 * s, 0, 0.062, Math.PI / 2); led('#22c55e', 0, 0.022, 0.056, 0.002); break;
    case 'hareket': add(rbox(0.04, 0.04, 0.02, 0.008), W); add(new THREE.SphereGeometry(0.0155, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat('#f1f5f9', { transparent: true, opacity: 0.85 }), 0, 0, 0.02, Math.PI / 2); add(cyl(0.012, 0.012), G, 0, -0.024, 0.008); break;
    case 'hareketD': add(rbox(0.076, 0.076, 0.03, 0.01), mat('#20242a')); add(new THREE.SphereGeometry(0.026, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat('#e5e7eb', { transparent: true, opacity: 0.9 }), 0, -0.005, 0.03, Math.PI / 2); add(rbox(0.076, 0.006, 0.05, 0.002), mat('#20242a'), 0, 0.037, 0); break;
    case 'kapi': add(rbox(0.028, 0.055, 0.014, 0.005), W); add(rbox(0.012, 0.038, 0.012, 0.003), W, 0.026, -0.005, 0); led('#ef4444', 0, 0.018, 0.0145, 0.0016); break;
    case 'siren': add(rbox(0.08, 0.08, 0.032, 0.012), mat('#dc2626')); for (let i = -3; i <= 3; i++) add(rbox(0.04, 0.002, 0.002, 0.0008), mat('#7f1d1d'), 0, i * 0.006 - 0.008, 0.032); { const o = add(rbox(0.05, 0.008, 0.004, 0.003), new THREE.MeshStandardMaterial({ color: '#fecaca', emissive: '#ff2020', emissiveIntensity: 0.2 }), 0, 0.027, 0.031); o.userData.flash = true; } break;
    case 'kilit': add(cyl(0.0295, 0.055), mat('#c9ced4', { metalness: 0.85, roughness: 0.25 }), 0, 0, 0.03, Math.PI / 2); add(cyl(0.031, 0.012), mat('#aab1b9', { metalness: 0.85, roughness: 0.3 }), 0, 0, 0.061, Math.PI / 2); { const o = led('#22c55e', 0, 0, 0.068, 0.006); o.userData.lock = true; } break;
    case 'duman': { const q = add(cyl(0.054, 0.028, 0.06), W, 0, 0, 0); q.position.y = -0.014; const p = add(cyl(0.03, 0.012, 0.045), G); p.position.y = -0.033; led('#ef4444', 0.03, -0.029, 0, 0.003); break; }
    case 'su': { const q = add(cyl(0.024, 0.02, 0.023), W); q.position.y = 0.011; led('#38bdf8', 0, 0.022, 0, 0.003); break; }
    case 'isi': add(rbox(0.043, 0.043, 0.014, 0.01), W); add(rbox(0.034, 0.03, 0.002, 0.003), mat('#c7d2c4', { roughness: 0.2 }), 0, 0.001, 0.0135); add(rbox(0.018, 0.012, 0.001, 0.001), B, 0, 0.003, 0.0158); break;
    case 'vana': add(cyl(0.012, 0.03), mat('#c8ccd1', { metalness: 0.9, roughness: 0.25 }), 0, 0, 0.012, Math.PI / 2); add(cyl(0.028, 0.07), W, 0, 0, 0.06, Math.PI / 2); add(cyl(0.024, 0.003), B, 0, 0, 0.096, Math.PI / 2); led('#fb923c', 0, 0, 0.098, 0.004); break;
    case 'klima': add(cyl(0.036, 0.012, 0.032), B, 0, 0, 0.012, Math.PI / 2); add(new THREE.SphereGeometry(0.034, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat('#0b1020', { roughness: 0.1 }), 0, 0, 0.018, Math.PI / 2); break;
    case 'panjur': add(rbox(0.082, 0.082, 0.009, 0.006), W); for (const s of [-1, 1]) { add(rbox(0.05, 0.024, 0.004, 0.003), mat('#ffffff'), 0, 0.015 * s, 0.009); add(new THREE.ConeGeometry(0.004, 0.006, 3), G, 0, 0.015 * s, 0.0145, 0, s < 0 ? Math.PI : 0); } break;
    case 'perde': add(rbox(0.05, 0.06, 0.05, 0.012), W); break;
    case 'sulama': add(rbox(0.1, 0.075, 0.046, 0.015), B); add(cyl(0.013, 0.04), mat('#c9a24b', { metalness: 0.9, roughness: 0.3 }), 0, 0.055, 0.023); add(cyl(0.013, 0.04), B, 0, -0.055, 0.023); led('#22c55e', 0.03, 0.02, 0.047, 0.004); break;
    default: add(rbox(0.06, 0.06, 0.02, 0.006), W);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  return g;
}

const badges = {};
function badge(type, warn) {
  const k = `${type}${warn ? '!' : ''}`;
  if (!badges[k]) { const c = document.createElement('canvas'); c.width = c.height = 96; const g = c.getContext('2d'); g.fillStyle = warn ? '#dc2626' : '#fff'; g.strokeStyle = devColor(type); g.lineWidth = 8; g.beginPath(); g.arc(48, 48, 41, 0, 7); g.fill(); g.stroke(); g.font = '44px "Segoe UI Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#0f172a'; g.fillText(ICON[type] || '•', 48, 51); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; badges[k] = t; }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: badges[k], depthTest: false, transparent: true })); s.renderOrder = 20; s.scale.setScalar(0.3); s.userData.badge = true; return s;
}

/** Listeden küçük resim için tek cihaz. */
export function devBody(type) { const g = body(type); if (type === 'duman' || type === 'su') { const q = new THREE.Group(); g.rotation.x = type === 'duman' ? -Math.PI / 2 : Math.PI / 2; q.add(g); return q; } return g; }

function lampMesh(outdoor) {
  const g = new THREE.Group(), glow = new THREE.MeshStandardMaterial({ color: '#fffaf0', emissive: '#ffe2ad', emissiveIntensity: 0, roughness: 0.6 });
  if (outdoor) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 0.1), mat('#22262b')); const q = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 20), glow); q.position.y = -0.12; g.add(b, q); }
  else { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.02, 40), mat('#e7e5e0')); r.position.y = 0.045; const q = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.06, 40), glow); g.add(r, q); }
  g.userData.glow = glow; return g;
}

function curtainMesh(win) {
  const [x1, y1, x2, y2, nx, ny] = win, L = Math.hypot(x2 - x1, y2 - y1) + 0.5, g = new THREE.Group(), H = 2.28;
  const fold = (w) => { const n = 60, geo = new THREE.PlaneGeometry(1, H, n, 1), p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) + 0.5; p.setX(i, u); p.setZ(i, Math.sin(u * w * 22) * 0.028); } geo.computeVertexNormals(); return geo; };
  const m = new THREE.MeshStandardMaterial({ color: '#c9b79c', roughness: 0.95, side: THREE.DoubleSide });
  const a = new THREE.Mesh(fold(L / 2), m), b = new THREE.Mesh(fold(L / 2), m); a.position.set(-L / 2, H / 2 + 0.03, 0); b.position.set(L / 2, H / 2 + 0.03, 0);
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, L + 0.1, 10), mat('#8b8f95', { metalness: 0.7 })); rail.rotation.z = Math.PI / 2; rail.position.y = H + 0.05;
  g.add(a, b, rail); g.position.copy(V((x1 + x2) / 2 + nx * 0.17, (y1 + y2) / 2 + ny * 0.17)); g.rotation.y = Math.atan2(y2 - y1, x2 - x1);
  const set = (closed) => { const w = L * (0.13 + 0.37 * closed); a.scale.x = w; b.scale.x = -w; }; set(0); g.userData.set = set; a.castShadow = b.castShadow = true; return g;
}

/** Yürüyen kişi. */
export function personMesh(kind) {
  const g = new THREE.Group(), th = kind === 'hirsiz', skin = mat('#e0ac86'), top = mat(th ? '#17181c' : '#2f6db5', { roughness: 0.9 }), pant = mat(th ? '#1e2025' : '#3b4252', { roughness: 0.9 }), hair = mat(th ? '#0c0d10' : '#4a2f1f', { roughness: 1 });
  const add = (geo, m, x, y, z, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
  add(new THREE.CapsuleGeometry(0.16, 0.38, 6, 16), top, 0, 1.18, 0).scale.set(0.8, 1, 1.15); add(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 12), skin, 0, 1.5, 0); add(new THREE.SphereGeometry(0.105, 20, 16), skin, 0, 1.63, 0).scale.set(1, 1.18, 0.92);
  add(new THREE.SphereGeometry(0.112, 20, 12, 0, Math.PI * 2, 0, th ? 1.75 : 1.45), hair, -0.012, 1.655, 0).scale.set(1.02, 1.15, 0.98);
  const limb = (z, y, len, r, m, foot) => { const p = new THREE.Group(); p.position.set(0, y, z); g.add(p); add(new THREE.CapsuleGeometry(r, len, 5, 12), m, 0, -len / 2 - r * 0.4, 0, p); if (foot) add(new THREE.BoxGeometry(0.24, 0.07, 0.09), mat('#15171a'), 0.05, -y + 0.035, 0, p); else add(new THREE.SphereGeometry(0.042, 12, 10), th ? hair : skin, 0, -len - 0.1, 0, p); return p; };
  const l = [limb(0.09, 0.88, 0.62, 0.072, pant, true), limb(-0.09, 0.88, 0.62, 0.072, pant, true)], a = [limb(0.225, 1.4, 0.44, 0.045, top), limb(-0.225, 1.4, 0.44, 0.045, top)];
  g.userData.step = (s, amp = 0.55) => { const q = Math.sin(s) * amp; l[0].rotation.z = q; l[1].rotation.z = -q; a[0].rotation.z = -q * 0.8; a[1].rotation.z = q * 0.8; };
  return g;
}

/** Akıllı ev katmanı: cihazlar, armatürler, perdeler, ağ çizgileri ve simülasyon etkileri. */
export class SmartLayer {
  constructor(viewer) { this.v = viewer; this.g = viewer.groups.smart; this.items = new Map(); this.fx = []; this.lights = []; this.pulses = []; }
  _clear(o) { o.traverse((q) => { if (q.isSprite) q.material.dispose(); else if (q.isMesh || q.isLine || q.isPoints) { q.geometry.dispose(); (Array.isArray(q.material) ? q.material : [q.material]).forEach((m) => m.dispose()); } }); o.removeFromParent(); }
  /** devs: bu kattaki cihazlar; extra: ağ durumu {lost:Set}. */
  set(devs, { selId = null, lost = new Set(), wallH = 2.8, badges: bd = true } = {}) {
    for (const c of [...this.g.children]) this._clear(c);
    this.items.clear(); this.fx = []; this.pulses = []; this.lights = []; this.net = null; this.person = null;
    for (const d of devs) {
      const g = new THREE.Group(), b = body(d.type); b.rotation.y = (d.rot + 90) * D; b.position.copy(V(d.x, d.y, d.z)); g.add(b);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })); hit.position.copy(b.position); hit.userData.pick = { kind: 'dev', id: d.id }; g.add(hit);
      const s = badge(d.type, lost.has(d.id)); s.position.copy(V(d.x, d.y, Math.max(d.z, 0.15) + 0.24)); s.visible = bd; g.add(s);
      const it = { d, g, b, s };
      if (d.lamp) { it.lamp = lampMesh(d.outLamp); it.lamp.position.copy(V(d.lamp[0], d.lamp[1], d.outLamp ? 2.15 : wallH - 0.09)); g.add(it.lamp); it.level = it.want = 0; }
      if (d.win) { it.cur = curtainMesh(d.win); g.add(it.cur); it.closed = it.wantC = 0; }
      if (d.id === selId) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 8, 40), new THREE.MeshBasicMaterial({ color: '#f97316', depthTest: false })); r.position.copy(b.position); r.rotation.x = Math.PI / 2; r.renderOrder = 19; g.add(r); }
      this.g.add(g); this.items.set(d.id, it);
    }
    this.v.renderer.shadowMap.needsUpdate = true;
  }
  showBadges(on) { for (const it of this.items.values()) it.s.visible = on; }
  /** Zigbee bağlantı çizgileri. links: [{a:[x,y,z], b:[x,y,z], q: 0..1}] */
  network(links) {
    if (this.net) { this._clear(this.net); this.net = null; } if (!links?.length) return;
    const p = [], c = [], G = new THREE.Color('#16a34a'), Y = new THREE.Color('#f59e0b'); for (const l of links) { p.push(...V(...l.a).toArray(), ...V(...l.b).toArray()); const q = l.q > 0.25 ? G : Y; c.push(q.r, q.g, q.b, q.r, q.g, q.b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    this.net = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.85 })); this.net.renderOrder = 15; this.g.add(this.net);
  }

  // -------------------------------------------------------------- simülasyon
  startSim(prior) { // gerçek ışık: en çok 8 armatür (ekran kartı sınırı); diğerleri yalnız parlar
    const l = [...this.items.values()].filter((i) => i.lamp).sort((a, b) => (prior.get(b.d.id) || 0) - (prior.get(a.d.id) || 0));
    for (const it of l.slice(0, 8)) { const p = new THREE.PointLight('#ffd9a0', 0, it.d.outLamp ? 9 : 8, 1.6); p.position.copy(it.lamp.position); p.position.y -= it.d.outLamp ? 0.2 : 0.12; p.castShadow = true; p.shadow.mapSize.set(512, 512); p.shadow.bias = -0.004; p.shadow.radius = 3; p.shadow.camera.near = 0.08; it.light = p; this.g.add(p); this.lights.push(it); it.lamp.traverse((o) => { o.castShadow = false; }); }
    this.v.renderer.shadowMap.needsUpdate = true;
  }
  lamp(id, level, now = false) { const it = this.items.get(id); if (it?.lamp) { it.want = level; if (now) it.level = level; } }
  curtain(id, closed, now = false) { const it = this.items.get(id); if (it?.cur) { it.wantC = closed; if (now) it.closed = closed; } }
  led(id, color) { this.items.get(id)?.b.traverse((o) => { if (o.userData.led || o.userData.lock) { o.material.color.set(color); o.material.emissive.set(color); } }); }
  siren(id, on) { const it = this.items.get(id); if (it) it.siren = on; }
  /** Cihazlar arasında ilerleyen komut. */
  pulse(from, to, color = '#2563eb', t0 = 0) {
    const geo = new THREE.BufferGeometry().setFromPoints([V(...from), V(...to)]), ln = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthTest: false })); ln.renderOrder = 21;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 10), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true })); dot.renderOrder = 22; dot.visible = false; this.g.add(ln, dot); this.pulses.push({ ln, dot, a: V(...from), b: V(...to), t: -t0 });
  }
  ring(p, color) { const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthTest: false })); m.position.copy(V(...p)); m.rotation.x = -Math.PI / 2; m.renderOrder = 18; this.g.add(m); this.fx.push({ kind: 'ring', m, t: 0 }); }
  smoke(x, y, wallH) { const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: '#6b7280', transparent: true, opacity: 0.22, depthWrite: false, roughness: 1 }); for (let i = 0; i < 26; i++) { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 2), m); s.userData.p = i / 26; g.add(s); } g.position.copy(V(x, y)); this.g.add(g); this.fx.push({ kind: 'smoke', m: g, t: 0, H: wallH }); }
  water(x, y) { const m = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ color: '#7cc4ee', transparent: true, opacity: 0.65, roughness: 0.05, metalness: 0.1 })); m.rotation.x = -Math.PI / 2; m.position.copy(V(x, y, 0.025)); m.scale.setScalar(0.05); this.g.add(m); this.fx.push({ kind: 'water', m, t: 0 }); }
  setPerson(p, kind) { if (!p) { if (this.person) { this._clear(this.person); this.person = null; } return; } if (!this.person) { this.person = personMesh(kind); this.g.add(this.person); } this.person.position.copy(V(p.x, p.y)); this.person.rotation.y = p.yaw; this.person.userData.step(p.s * 4.4, p.moving ? (p.run ? 0.8 : 0.5) : 0); }
  tick(dt, time) {
    const k = 1 - Math.exp(-dt * 5);
    for (const it of this.items.values()) {
      if (it.lamp) { it.level += (it.want - it.level) * k; it.lamp.userData.glow.emissiveIntensity = it.level * 2.2; if (it.light) it.light.intensity = it.level * (it.d.outLamp ? 9 : 10); }
      if (it.cur) { it.closed += (it.wantC - it.closed) * Math.min(1, dt * 1.3); it.cur.userData.set(it.closed); }
      if (it.siren) { const on = Math.sin(time * 16) > 0; it.b.traverse((o) => { if (o.userData.flash) o.material.emissiveIntensity = on ? 6 : 0.3; }); it.next = (it.next || 0) - dt; if (it.next <= 0) { it.next = 0.55; this.ring([it.d.x, it.d.y, it.d.z + 0.05], '#ef4444'); } }
    }
    for (const p of [...this.pulses]) { p.t += dt; const u = p.t / 0.7; if (u < 0) continue; p.dot.visible = u < 1; p.dot.position.lerpVectors(p.a, p.b, Math.min(1, u)); p.ln.material.opacity = u < 1 ? 0.8 : Math.max(0, 0.8 - (u - 1) * 0.7); if (u > 2.2) { this._clear(p.ln); this._clear(p.dot); this.pulses.splice(this.pulses.indexOf(p), 1); } }
    for (const f of [...this.fx]) {
      f.t += dt;
      if (f.kind === 'ring') { const u = f.t / 1.6; f.m.scale.setScalar(0.2 + u * 3.2); f.m.material.opacity = 0.7 * (1 - u); if (u >= 1) { this._clear(f.m); this.fx.splice(this.fx.indexOf(f), 1); } }
      if (f.kind === 'smoke') f.m.children.forEach((s, i) => { const u = (f.t * 0.16 + s.userData.p) % 1, up = Math.min(1, u * 1.7), a = i * 2.4, sp = 0.12 + Math.max(0, u - 0.55) * 3.2; s.visible = f.t > s.userData.p * 3; s.position.set(Math.cos(a) * sp, 0.4 + up * (f.H - 0.75), Math.sin(a) * sp); s.scale.setScalar(0.5 + u * 1.8); });
      if (f.kind === 'water') f.m.scale.setScalar(Math.min(0.42, 0.05 + f.t * 0.06));
    }
  }
}
