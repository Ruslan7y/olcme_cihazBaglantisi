// Fotoğraftan gerçek görünüm: bir duvarın fotoğrafı 4 köşesinden düzeltilir ve 3B modelde o duvara kaplanır.
// Fotoğrafı olmayan duvarlar, çekilen duvarların ortalama rengini alır. Telefon ve bilgisayar ortak kullanır.
import * as THREE from 'three';
import { rectify } from './geometry.js';
import { loadImage } from './ui.js';

const cache = new Map();
/** Düzeltilmiş duvar resmi. q: sol üst, sağ üst, sağ alt, sol alt (0-1). Sonuç: {canvas, color} */
export async function flatten(id, src, q, wM, hM, max = 1024) {
  const key = `${id}|${q.flat().map((v) => v.toFixed(4))}|${wM.toFixed(2)}x${hM.toFixed(2)}|${max}`;
  if (cache.has(key)) return cache.get(key);
  const job = (async () => {
    const img = await loadImage(src), a = wM / hM, W = Math.round(a >= 1 ? max : max * a), H = Math.round(a >= 1 ? max / a : max);
    const canvas = rectify(img, q.map(([x, y]) => [x * img.width, y * img.height]), Math.max(256, W), Math.max(256, H));
    return { canvas, color: wallColor(canvas) };
  })();
  cache.set(key, job); if (cache.size > 40) cache.delete(cache.keys().next().value);
  job.catch(() => cache.delete(key)); return job;
}
/** Duvarın boya rengi: her kanalın ortancası (kapı, eşya ve gölgeden az etkilenir). */
function wallColor(c) {
  const s = document.createElement('canvas'); s.width = s.height = 32; const g = s.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 32, 32);
  const d = g.getImageData(0, 0, 32, 20).data, ch = [[], [], []]; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) for (let k = 0; k < 3; k++) ch[k].push(d[i + k]);
  return ch[0].length ? ch.map((l) => l.sort((a, b) => a - b)[l.length >> 1]) : null;
}
const V = (x, y, z) => new THREE.Vector3(x, z, -y);
let wood;
/** Ahşap zemin dokusu (kodla üretilir, 1,2 x 1,2 m). */
function woodTex() {
  if (wood) return wood; const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647), n = 8, w = 512 / n;
  for (let i = 0; i < n; i++) for (let j = -1, off = r() * 256; j < 3; j++) { const L = 58 + r() * 7; g.fillStyle = `hsl(${29 + r() * 4} ${34 + r() * 6}% ${L}%)`; const y = j * 256 + off; g.fillRect(i * w, y, w, 256); for (let k = 0; k < 26; k++) { g.fillStyle = `hsla(26 40% ${28 + r() * 20}% / .07)`; g.fillRect(i * w + r() * w, y + r() * 200, 1 + r() * 1.6, 30 + r() * 120); } g.fillStyle = 'rgba(70,45,22,.28)'; g.fillRect(i * w, y, 1.4, 256); g.fillRect(i * w, y, w, 1.4); }
  wood = c; return c;
}
const texOf = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

/** Zemin / tavan dokusu. box: bütün oda tek fotoğraftan geldiyse doku odanın köşesinden başlar, tekrar etmez. */
function spread(p, r) { const t = texOf(p.canvas); t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.repeat.set(1 / p.w, 1 / p.d); if (p.box) t.offset.set(-Math.min(...r.verts.map((v) => v[0])) / p.w, -Math.min(...r.verts.map((v) => v[1])) / p.d); return t; }

/** Fotoğrafı olan odaların kaplamalarını hazırlar. rooms: docRoom çıktıları, blob(id) -> dataURL. */
export async function loadLooks(doc, rooms, blob) {
  const out = new Map();
  await Promise.all(rooms.map(async (r) => {
    const parts = {}, cols = [];
    await Promise.all(doc.list(`x/${r.id}/`).map(async ([part, x]) => {
      const i = r.edges.findIndex((e) => e.id === part); const flat = part === 'floor' || part === 'ceil'; if (!flat && i < 0) return;
      const src = await blob(x.p); if (!src) return;
      try { const f = await flatten(x.p, src, x.q, flat ? x.w : r.sol.L[i], flat ? x.d : r.h, x.box ? 2048 : 1024); parts[part] = { ...f, w: x.w, d: x.d, box: x.box }; if (!flat && f.color) cols.push(f.color); } catch { /* bozuk foto */ }
    }));
    const color = cols.length ? [0, 1, 2].map((k) => cols.reduce((s, c) => s + c[k], 0) / cols.length) : null;
    if (Object.keys(parts).length) out.set(r.id, { parts, color });
  }));
  return out;
}

/** Odaların iç yüzleri. all: fotoğrafsız odalar da çizilir (telefon). inset: duvar yüzünün içeri kayması (m). */
export function roomLayer(rooms, looks, { all = false, inset = 0, doorTop = 2.1, holesOf = null } = {}) {
  const G = new THREE.Group();
  for (const r of rooms) {
    const look = looks.get(r.id); if (!look && !all) continue;
    const paint = look?.color ? new THREE.Color().setRGB(...look.color.map((c) => c / 255), THREE.SRGBColorSpace) : new THREE.Color('#f3f1ec'), n = r.verts.length;
    for (let i = 0; i < n; i++) {
      const A = r.verts[i], e = r.edges[i], L = r.sol.L[i], nx = -e.dir[1], ny = e.dir[0]; if (!(L > 0.05)) continue;
      const t0 = Math.min(inset, L / 3), s = new THREE.Shape(); s.moveTo(t0, 0); s.lineTo(L - t0, 0); s.lineTo(L - t0, r.h); s.lineTo(t0, r.h); s.closePath();
      const wall = new THREE.Group(); wall.userData = { p: V(A[0], A[1], 1), n: V(nx, ny, 0) }; G.add(wall);
      const extra = [], part = look?.parts[e.id], holes = (holesOf ? holesOf(r, i) : r.open.filter((o) => o.side === i).map((o) => ({ a: o.pos, b: o.pos + o.width, type: o.type, sill: o.sill, top: o.top })));
      for (const o of holes) { // fotoğraflı duvarda pencere fotoğraftaki gibi kalır
        const win = o.type === 'window'; if (part && (win || all)) continue;
        const a = Math.max(t0 + 0.01, o.a), b = Math.min(L - t0 - 0.01, o.b), z0 = win ? Math.max(0.02, o.sill ?? 0.9) : 0.001, z1 = Math.min(r.h - 0.02, win ? o.top ?? 2.1 : doorTop); if (b - a < 0.05 || z1 <= z0) continue;
        const p = new THREE.Path(); p.moveTo(a, z0); p.lineTo(a, z1); p.lineTo(b, z1); p.lineTo(b, z0); p.closePath(); s.holes.push(p);
        if (all) { const ds = new THREE.Shape(); ds.moveTo(a, z0); ds.lineTo(b, z0); ds.lineTo(b, z1); ds.lineTo(a, z1); ds.closePath(); extra.push([ds, win ? '#b9d8ea' : '#a98158']); }
      }
      const face = (shape, mat) => { // duvar düzlemindeki şekil -> dünya; yüzü içeri bakar, dışarıdan bakınca ön duvarlar görünmez
        const g = new THREE.ShapeGeometry(shape), pos = g.attributes.position, uv = g.attributes.uv;
        for (let k = 0; k < pos.count; k++) { const t = pos.getX(k), z = pos.getY(k), p = V(A[0] + e.dir[0] * t + nx * inset, A[1] + e.dir[1] * t + ny * inset, z); uv.setXY(k, 1 - t / L, z / r.h); pos.setXYZ(k, p.x, p.y, p.z); }
        g.computeVertexNormals(); if (new THREE.Vector3().fromBufferAttribute(g.attributes.normal, 0).dot(V(nx, ny, 0)) < 0) { const ix = g.index.array; for (let k = 0; k < ix.length; k += 3) [ix[k], ix[k + 1]] = [ix[k + 1], ix[k]]; g.computeVertexNormals(); }
        const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.userData = { room: r.id, edge: e.id, photo: !!part }; wall.add(m);
      };
      // telefonda fotoğraf ışıklandırılmaz, çekildiği gibi görünür
      face(s, part ? (all ? new THREE.MeshBasicMaterial({ map: texOf(part.canvas) }) : new THREE.MeshStandardMaterial({ map: texOf(part.canvas), roughness: 0.95 })) : new THREE.MeshStandardMaterial({ color: paint, roughness: 0.95 }));
      if (all) { // duvarın kesit kalınlığı ve süpürgelik
        const T = 0.11, box = (t, z, len, dn, hz, d, col) => { const m = new THREE.Mesh(new THREE.BoxGeometry(len, hz, d), new THREE.MeshStandardMaterial({ color: col, roughness: 0.9 })); m.position.copy(V(A[0] + e.dir[0] * t + nx * dn, A[1] + e.dir[1] * t + ny * dn, z)); m.rotation.y = Math.atan2(e.dir[1], e.dir[0]); m.userData.cap = z > 1; wall.add(m); };
        box(L / 2, r.h + 0.012, L + 2 * T, -T / 2, 0.024, T, '#3a4756'); if (!part) { let t = 0; for (const o of [...holes.filter((o) => o.type !== 'window').sort((x, y) => x.a - y.a), { a: L, b: L }]) { if (o.a - t > 0.05) box((t + o.a) / 2, 0.045, o.a - t, 0.008, 0.09, 0.016, '#ffffff'); t = Math.max(t, o.b); } }
      }
      for (const [q, c] of extra) face(q, new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
    }
    if (all) { const s = new THREE.Shape(r.verts.map(([x, y]) => new THREE.Vector2(x, y))), g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2); const cl = look?.parts.ceil, m = new THREE.Mesh(g, new THREE.MeshBasicMaterial(cl ? { map: spread(cl, r), side: THREE.BackSide } : { color: '#f7f6f3', side: THREE.BackSide })); m.position.y = r.h; m.userData = { ceiling: true }; m.visible = false; G.add(m); }
    const fl = look?.parts.floor;
    if (fl || all) {
      const s = new THREE.Shape(r.verts.map(([x, y]) => new THREE.Vector2(x, y))), g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2);
      let mat;
      if (fl) mat = fl.box && all ? new THREE.MeshBasicMaterial({ map: spread(fl, r) }) : new THREE.MeshStandardMaterial({ map: spread(fl, r), roughness: 0.7 }); else { const t = texOf(woodTex()); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 1.2, 1 / 1.2); mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.75 }); }
      const m = new THREE.Mesh(g, mat); m.position.y = all ? 0 : 0.004; m.receiveShadow = true; m.userData = { room: r.id, floor: true }; G.add(m);
    }
  }
  return G;
}
export function freeLayer(g) { g?.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } }); g?.parent?.remove(g); }
