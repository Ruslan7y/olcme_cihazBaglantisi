// Saha kuralları: girişler, mahremiyet alanları, karşı ışık, gece görüşü, montaj kontrolleri.
import { pointInPolygon, seesPoint, inFrame, DEG } from './geometry.js';

// Kamera görmemesi gereken alanlar (etiket adına göre; 4 dilde)
const PRIVATE_WORDS = ['wc', 'tuvalet', 'banyo', 'duş', 'dus', 'lavabo', 'soyunma', 'giyinme', 'hamam', 'mescit',
  'toilet', 'bath', 'shower', 'restroom', 'locker', 'changing', 'туалет', 'ванн', 'душ', 'раздевал', 'tualet', 'vanna', 'duş otağı'];

const WET_WORDS = ['wc', 'tuvalet', 'banyo', 'duş', 'lavabo', 'mutfak', 'bath', 'kitchen', 'toilet', 'shower', 'ванн', 'кухн', 'туалет', 'mətbəx', 'hamam'];
/** Islak hacim (karo zemin) bölgeleri: banyo, WC, mutfak etiketli alanlar. */
export function wetRegions(model, grid) {
  const out = [];
  for (const l of model.labels || []) {
    const t = String(l.text || '').toLocaleLowerCase('tr');
    if (!WET_WORDS.some((w) => t.includes(w))) continue;
    const cells = regionCells(grid, l.x, l.y, Math.max(20, (l.area || 10) * 1.6), model.doors);
    if (cells && cells.length) out.push({ W: grid.W, H: grid.H, cell: grid.cell, x0: grid.x0, y0: grid.y0, cells });
  }
  return out;
}

export function isPrivateName(text) {
  const s = ` ${String(text || '').toLocaleLowerCase('tr')} `;
  return PRIVATE_WORDS.some((w) => (w.length <= 3 ? new RegExp(`[^\\p{L}]${w}[^\\p{L}]`, 'u').test(s) : s.includes(w)));
}

const BED_WORDS = ['yatak', 'çocuk od', 'bebek od', 'bedroom', 'спальн', 'детск', 'yataq', 'uşaq ot'];
export function isBedroom(text) { const s = String(text || '').toLocaleLowerCase('tr'); return BED_WORDS.some((w) => s.includes(w)); }

const cellOf = (grid, x, y) => {
  const gx = Math.floor((x - grid.x0) / grid.cell), gy = Math.floor((grid.y0 + grid.H * grid.cell - y) / grid.cell);
  return gx < 0 || gy < 0 || gx >= grid.W || gy >= grid.H ? -1 : gy * grid.W + gx;
};
const xyOf = (grid, i) => [grid.x0 + ((i % grid.W) + 0.5) * grid.cell, grid.y0 + grid.H * grid.cell - (((i / grid.W) | 0) + 0.5) * grid.cell];

/** Kapı boşluklarının hücreleri: alan doldurulurken kapılar kapalı sayılır, bölge koridora taşmaz. */
export function doorCells(grid, doors) {
  const s = new Set();
  for (const d of doors || []) {
    const L = Math.hypot(d.x2 - d.x1, d.y2 - d.y1), n = Math.max(1, Math.ceil((L / grid.cell) * 2));
    for (let k = 0; k <= n; k++) {
      const c = cellOf(grid, d.x1 + ((d.x2 - d.x1) * k) / n, d.y1 + ((d.y2 - d.y1) * k) / n);
      if (c >= 0) for (const j of [c, c - 1, c + 1, c - grid.W, c + grid.W]) s.add(j);
    }
  }
  return s;
}

/** Etiketli bir alanın hücreleri: etiketten başlayıp duvarlara kadar doldurma (en fazla maxArea m²). */
export function regionCells(grid, x, y, maxArea = 80, doors = null) {
  const shut = doorCells(grid, doors);
  let s = cellOf(grid, x, y);
  if (s < 0) return [];
  if (grid.mask[s] !== 1) {
    // etiket duvar üzerine düştüyse yakındaki iç hücreyi bul
    const r = Math.ceil(0.5 / grid.cell);
    let found = -1;
    for (let dy = -r; dy <= r && found < 0; dy++) for (let dx = -r; dx <= r; dx++) {
      const j = s + dy * grid.W + dx;
      if (j >= 0 && j < grid.mask.length && grid.mask[j] === 1) { found = j; break; }
    }
    if (found < 0) return [];
    s = found;
  }
  const maxN = maxArea / (grid.cell * grid.cell);
  const seen = new Uint8Array(grid.mask.length);
  const out = [s];
  seen[s] = 1;
  for (let k = 0; k < out.length; k++) {
    if (out.length > maxN) return null; // kapı boşluğundan taştı
    const i = out[k], x0 = i % grid.W;
    for (const j of [i - 1, i + 1, i - grid.W, i + grid.W]) {
      if (j < 0 || j >= grid.mask.length || seen[j]) continue;
      if ((j === i - 1 && x0 === 0) || (j === i + 1 && x0 === grid.W - 1)) continue;
      seen[j] = 1;
      if (grid.mask[j] === 1 && !shut.has(j)) out.push(j);
    }
  }
  return out;
}

/** Mahremiyet alanları: adı WC/banyo/soyunma vb. olan etiketler → hücre maskesi. */
export function privacyZones(model, grid, { bedrooms = false } = {}) {
  const zones = [];
  const mask = new Uint8Array(grid.mask.length);
  for (const l of model.labels || []) {
    if (!isPrivateName(l.text) && !(bedrooms && isBedroom(l.text))) continue;
    let cells = regionCells(grid, l.x, l.y, Math.max(20, (l.area || 10) * 1.6), model.doors);
    if (!cells) { // kapı boşluğundan taştıysa etiket çevresinde 1,5 m daire
      const r = 1.5, c = [];
      for (let i = 0; i < grid.mask.length; i++) {
        if (grid.mask[i] !== 1) continue;
        const [x, y] = xyOf(grid, i);
        if (Math.hypot(x - l.x, y - l.y) <= r) c.push(i);
      }
      cells = c;
    }
    for (const i of cells) mask[i] = 1;
    zones.push({ name: l.text, x: l.x, y: l.y, cells: cells.length, area: cells.length * grid.cell * grid.cell });
  }
  // kullanıcının işaretlediği özel bölgeler (dikdörtgen)
  for (const z of model.zones || []) {
    let n = 0;
    for (let i = 0; i < grid.mask.length; i++) { if (grid.mask[i] !== 1 && grid.mask[i] !== 3) continue; const [x, y] = xyOf(grid, i); if (x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1) { if (!mask[i]) n++; mask[i] = 1; } }
    zones.push({ name: z.name, x: (z.x0 + z.x1) / 2, y: (z.y0 + z.y1) / 2, cells: n, area: n * grid.cell * grid.cell, rect: z });
  }
  return { zones, mask, any: zones.length > 0 };
}

/** Girişler: dış kapılar (oda çiziminden) + kullanıcının işaretlediği noktalar. */
export function entrances(model, manual = []) {
  const out = [];
  for (const d of model.doors || []) if (d.exterior) out.push({ x: d.ix, y: d.iy, dir: Number.isFinite(d.dir) ? d.dir : null, name: d.name || 'Giriş', auto: true });
  for (const m of manual) out.push({ x: m.x, y: m.y, dir: Number.isFinite(m.dir) ? m.dir : null, name: m.name || 'Giriş', auto: false });
  return out;
}

/** Giriş bölgesi hücreleri (giriş noktası çevresinde r yarıçap). */
export function entranceCells(grid, e, r = 1.0) {
  const out = [];
  const R = Math.ceil(r / grid.cell);
  const c = cellOf(grid, e.x, e.y);
  if (c < 0) return out;
  const cx = c % grid.W, cy = (c / grid.W) | 0;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const x = cx + dx, y = cy + dy;
    if (x < 0 || y < 0 || x >= grid.W || y >= grid.H) continue;
    const i = y * grid.W + x;
    if ((grid.mask[i] === 1 || grid.mask[i] === 3) && Math.hypot(dx, dy) * grid.cell <= r) out.push(i);
  }
  return out;
}

/** Gece analizi için model: menzil, IR / beyaz ışık menziliyle sınırlanır. */
export function nightModel(m) {
  if (!m.ir) return m;
  return { ...m, range: Math.min(m.range, m.ir) };
}

/** a→b doğrusu tam yükseklikteki bir duvarla kesişiyor mu (segs: x1,y1,x2,y2 dizisi). */
export function blocked(ax, ay, bx, by, segs) {
  const d1x = bx - ax, d1y = by - ay;
  for (let k = 0; k < segs.length; k += 4) {
    const x1 = segs[k], y1 = segs[k + 1], d2x = segs[k + 2] - x1, d2y = segs[k + 3] - y1;
    const den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((x1 - ax) * d2y - (y1 - ay) * d2x) / den, u = ((x1 - ax) * d1y - (y1 - ay) * d1x) / den;
    if (t > 0.01 && t < 0.99 && u >= 0 && u <= 1) return true;
  }
  return false;
}

/** Işık kaynakları: pencereler ve dış kapılar (orta noktaları). */
export function lightSources(model) {
  return [...(model.glass || []).map((g) => ({ x: (g.x1 + g.x2) / 2, y: (g.y1 + g.y2) / 2, kind: 'Pencere' })),
    ...(model.doors || []).filter((d) => d.exterior).map((d) => ({ x: (d.x1 + d.x2) / 2, y: (d.y1 + d.y2) / 2, kind: 'Dış kapı' }))];
}

/** Kamera bu konum ve yönle, görüntüsünün orta yarısında bir ışık kaynağına bakıyor mu? */
export function facingLight(x, y, yaw, m, lights, segs) {
  if (m.hfov >= 359.9) return null;
  for (const g of lights) {
    const d = Math.hypot(g.x - x, g.y - y);
    if (d < 0.5 || d > Math.min(m.range, 20)) continue;
    const ang = Math.atan2(g.y - y, g.x - x) / DEG;
    const off = Math.abs(((ang - yaw + 540) % 360) - 180);
    if (off > m.hfov / 4) continue;
    if (blocked(x, y, g.x, g.y, segs)) continue;
    return { kind: g.kind, dist: d };
  }
  return null;
}

/** Karşı ışık: kamera, görüşünün orta bölgesinde bir pencereye / cam kapıya / dış kapıya bakıyorsa. */
export function backlightIssues(cameras, getModel, model, segs) {
  const lights = lightSources(model);
  const out = [];
  for (const c of cameras) {
    const hit = facingLight(c.x, c.y, c.yaw, getModel(c.modelId), lights, segs);
    if (hit) out.push({ camId: c.id, ...hit });
  }
  return out;
}

/** Montaj yüksekliği: kolay erişilebilen (sabotaja açık) kameralar. */
export function lowMounts(cameras, getModel, outdoorMask) {
  return cameras.filter((c) => {
    const m = getModel(c.modelId);
    const out = m.category === 'dis' || (outdoorMask && outdoorMask(c.x, c.y) === 3);
    return c.height < (out ? 3.0 : 2.4);
  }).map((c) => ({ camId: c.id, height: c.height }));
}

/** AutoCAD planındaki kapılar: hangileri dışarı açılıyor ve içeri yönü ne (ızgaradan). */
export function resolveDoors(doors, grid) {
  const out = (x, y) => { const i = cellOf(grid, x, y); return i < 0 || grid.mask[i] === 0 || grid.mask[i] === 3; };
  return doors.map((d) => {
    const mx = (d.x1 + d.x2) / 2, my = (d.y1 + d.y2) / 2, L = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) || 1, nx = -(d.y2 - d.y1) / L, ny = (d.x2 - d.x1) / L, k = (d.t || 0.1) / 2 + 0.45;
    const a = out(mx + nx * k, my + ny * k), b = out(mx - nx * k, my - ny * k), s = a ? -1 : 1;
    return { ...d, exterior: a !== b, ix: mx + nx * s, iy: my + ny * s, dir: Math.round(Math.atan2(ny * s, nx * s) / DEG) };
  });
}

/** Odaların dış kapılarını bulur: kapı ortasının bir yanı hiçbir odanın içinde değilse dış kapıdır. */
export function markExteriorDoors(doors, areas) {
  const inside = (x, y) => areas.some((p) => pointInPolygon(x, y, p));
  const seen = [];
  const out = [];
  for (const d of doors) {
    const mx = (d.x1 + d.x2) / 2, my = (d.y1 + d.y2) / 2;
    if (seen.some(([x, y]) => Math.hypot(x - mx, y - my) < 0.3)) continue;
    seen.push([mx, my]);
    const L = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) || 1;
    const nx = -(d.y2 - d.y1) / L, ny = (d.x2 - d.x1) / L;
    const a = inside(mx + nx * 0.4, my + ny * 0.4), b = inside(mx - nx * 0.4, my - ny * 0.4);
    const exterior = a !== b;
    const s = a ? 1 : -1; // iç taraf
    out.push({ ...d, exterior, ix: mx + nx * s * 1.0, iy: my + ny * s * 1.0, dir: Math.round(Math.atan2(ny * s, nx * s) / DEG) });
  }
  return out;
}

// ---------------------------------------------------------------- Giriş: yüz tanımlama geometrisi
// Yüz tanımlama için piksel yoğunluğu tek başına yetmez; kamera yüze çok yukarıdan bakarsa görüntüde
// başın tepesi görünür. Hikvision DeepinView kılavuzu: yüzün kameraya göre aşağı/yukarı açısı < 30°,
// önerilen depresyon açısı ~10–20°, kamera baş hizasından en çok ~1,5 m yukarıda.
// FACE_MAX_H: kişinin yürüdüğü yönde bakan yüz ile kameraya doğrultu arasındaki en büyük yatay açı.
export const FACE_Z = 1.6, FACE_PPM = 250, FACE_MAX_V = 30, FACE_MAX_H = 45, ENTRY_H = 2.7;
const angD = (a, b) => { const d = Math.abs((((a - b) % 360) + 540) % 360 - 180); return d; };

/** Bir kameranın (x, y) noktasındaki yüzü tanımlayıp tanımlayamadığı. */
export function faceCheck(cam, m, x, y, segs, focal, dir = null) {
  const dx = x - cam.x, dy = y - cam.y, d = Math.hypot(dx, dy);
  const hh = cam.height - FACE_Z;
  const v = Math.atan2(Math.max(0, hh), Math.max(d, 0.05)) / DEG;
  const ppm = focal / Math.max(0.05, Math.hypot(d, hh));
  if (d > m.range || !inFrame(cam, m, dx, dy, FACE_Z - cam.height)) return { ok: false, ppm, v };
  if (segs && !seesPoint(cam, m, x, y, FACE_Z, segs)) return { ok: false, ppm, v };
  // içeri giren kişi 'dir' yönüne bakar: kamera yüzün önünde olmalı, ensesini görmesi yetmez
  if (dir !== null && d > 0.05 && angD(Math.atan2(-dy, -dx) / DEG, dir) > FACE_MAX_H) return { ok: false, ppm, v, turned: ppm >= FACE_PPM };
  return { ok: ppm >= FACE_PPM && v <= FACE_MAX_V, ppm, v, steep: ppm >= FACE_PPM && v > FACE_MAX_V };
}

/** Girişlerin durumu: giriş çevresindeki hücrelerin yüzde kaçında yüz tanımlanıyor (yoğunluk + açı). */
export function evalEntranceFaces(list, grid, cameras, getModel, segs, focalPx) {
  const W = grid.W, top = grid.y0 + grid.H * grid.cell;
  return list.map((e) => {
    const cells = entranceCells(grid, e, 1.0);
    const near = cameras.map((c) => ({ c, m: getModel(c.modelId) })).filter(({ c, m }) => Math.hypot(c.x - e.x, c.y - e.y) <= Math.min(m.range, focalPx(m) / FACE_PPM) + 1.5);
    const noDir = e.dir === null || e.dir === undefined;
    let ok = 0, steep = 0, turned = 0;
    for (const i of cells) {
      const x = grid.x0 + ((i % W) + 0.5) * grid.cell, y = top - (((i / W) | 0) + 0.5) * grid.cell;
      let good = false, st = false, tu = false;
      if (noDir) continue; // yön bilinmeden "yüz tanımlanıyor" denemez
      for (const { c, m } of near) { const r = faceCheck(c, m, x, y, segs, focalPx(m), e.dir); if (r.ok) { good = true; break; } if (r.steep) st = true; if (r.turned) tu = true; }
      if (good) ok++; else if (st) steep++; else if (tu) turned++;
    }
    const n = cells.length;
    return { ...e, cells: n, pct: n ? (100 * ok) / n : 0, ok: n > 0 && ok / n >= 0.5, steep: n > 0 && ok / n < 0.5 && steep / n >= 0.5, turned: n > 0 && ok / n < 0.5 && turned / n >= 0.5, noDir };
  });
}

/** Tanımlanmayan bir giriş için en ucuz yüz kamerası: baş hizasına yakın (ENTRY_H) montaj, girişe bakar.
 *  Aday, giriş çevresindeki (1 m) örnek noktaların en az %70'inde yüzü tanımlamalı. */
export function solveEntrance(e, models, segs, focalPx, { mountH = ENTRY_H, okAt = () => true, cost = (m) => +m.price || 0, r = 1.0, veto = null } = {}) {
  let best = null;
  if (e.dir === null || e.dir === undefined) return null;
  const hh = Math.max(0.3, mountH - FACE_Z);
  const dMinV = hh / Math.tan(FACE_MAX_V * DEG);
  const pts = [];
  for (let dy = -r; dy <= r + 1e-6; dy += 0.25) for (let dx = -r; dx <= r + 1e-6; dx += 0.25) if (Math.hypot(dx, dy) <= r && okAt(e.x + dx, e.y + dy)) pts.push([e.x + dx, e.y + dy]);
  if (!pts.length) pts.push([e.x, e.y]);
  for (const m of models) {
    if (m.hfov >= 359.9) continue;
    const f = focalPx(m), s = f / FACE_PPM;
    const dMax = Math.min(s > hh ? Math.sqrt(s * s - hh * hh) : 0, m.range);
    if (dMax < dMinV + 0.3) continue;
    for (let a = 0; a < 360; a += 15) {
      for (let d = dMinV; d <= dMax; d += 0.25) {
        const x = e.x + Math.cos(a * DEG) * d, y = e.y + Math.sin(a * DEG) * d;
        if (!okAt(x, y)) continue;
        if (segs && blocked(x, y, e.x, e.y, segs)) break;
        const yaw = (Math.atan2(e.y - y, e.x - x) / DEG + 360) % 360;
        const tilt = Math.round(Math.atan2(hh, d) / DEG);
        const cam = { x, y, height: mountH, yaw, tilt };
        let ok = 0;
        for (const [px, py] of pts) if (faceCheck(cam, m, px, py, null, f, e.dir).ok) ok++;
        if (ok < pts.length * 0.7) continue;
        ok = 0;
        for (const [px, py] of pts) if (faceCheck(cam, m, px, py, segs, f, e.dir).ok) ok++;
        if (ok < pts.length * 0.7) continue;
        const c = cost(m, x, y) + d * 10;
        if (best && c >= best.cost) continue;
        if (veto && veto({ ...cam, x: +x.toFixed(2), y: +y.toFixed(2), yaw: Math.round(yaw) }, m)) continue;
        best = { cost: c, cam: { x: +x.toFixed(2), y: +y.toFixed(2), height: mountH, yaw: Math.round(yaw), tilt, modelId: m.id } };
      }
    }
  }
  return best?.cam || null;
}

// ---------------------------------------------------------------- Raflar / dolu engeller
/** Raf: orta çizgisi (x1,y1)-(x2,y2), derinliği w, yüksekliği h. Dikdörtgen köşeleri. */
export function rackPoly(r) {
  const L = Math.hypot(r.x2 - r.x1, r.y2 - r.y1) || 1, nx = -(r.y2 - r.y1) / L * r.w / 2, ny = (r.x2 - r.x1) / L * r.w / 2;
  return [[r.x1 + nx, r.y1 + ny], [r.x2 + nx, r.y2 + ny], [r.x2 - nx, r.y2 - ny], [r.x1 - nx, r.y1 - ny]];
}

/** Modele rafları ekler: kenarları görüşü kesen duvar, içi dolu engel (kapsama alanından düşülür). */
export function withRacks(model, racks) {
  if (!model || !racks || !racks.length) return model;
  const walls = model.walls.slice(), solids = (model.solids || []).slice();
  for (const r of racks) {
    const p = rackPoly(r);
    solids.push(p);
    for (let k = 0; k < 4; k++) { const a = p[k], b = p[(k + 1) % 4]; walls.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], h: r.h, t: 0.04, rack: true }); }
  }
  return { ...model, walls, solids, racks: [...(model.racks || []), ...racks] };
}
