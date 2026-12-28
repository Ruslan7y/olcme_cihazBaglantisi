// Kapsama ve kör nokta analizi.
// Plan, hücrelere (ör. 5-20 cm) bölünür. Önce izlenecek iç alan bulunur, sonra her kameranın
// duvar engelli görüş çokgeni bu ızgaraya işlenir ve her hücre için en iyi piksel yoğunluğu (px/m) tutulur.
import { visibilityPolygon, pixelDensity, inFrame, maxAzimuth, lowShadows, footprint } from './geometry.js';

// EN 62676-4 DORI seviyeleri (px/m)
export const DORI = [
  { key: 'ident', name: 'Teşhis', min: 250, color: [21, 128, 61] },
  { key: 'recog', name: 'Tanıma', min: 125, color: [74, 180, 90] },
  { key: 'observe', name: 'Gözlem', min: 62, color: [160, 205, 60] },
  { key: 'detect', name: 'Algılama', min: 25, color: [240, 200, 45] },
  { key: 'weak', name: 'Yetersiz (<25)', min: 0.0001, color: [245, 140, 50] },
];
export const BLIND_COLOR = [214, 48, 49];

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w); c.height = Math.max(1, h);
  return c;
}

/**
 * Izgara + iç alan maskesi.
 * mask: 0 = dış, 1 = iç (izlenecek), 2 = duvar.
 * areas verilirse (oda oda kurulum) iç alan doğrudan odalardır. Verilmezse duvarların içi
 * "dışarıdan su doldurma" (flood fill) ile bulunur; kapı boşlukları closeGap kadar kapatılır.
 */
export function buildGrid(walls, bounds, { cell, closeGap = 6, areas = null, solids = null, wallThick = 0.1, outdoor = 0, closers = null } = {}) {
  const pad = Math.max(closeGap, outdoor) + 1;
  const x0 = bounds.minx - pad, y0 = bounds.miny - pad;
  const x1 = bounds.maxx + pad, y1 = bounds.maxy + pad;
  const W = Math.ceil((x1 - x0) / cell), H = Math.ceil((y1 - y0) / cell);
  const tx = (x) => (x - x0) / cell;
  const ty = (y) => (y0 + H * cell - y) / cell; // satır 0 = en kuzey

  const raster = (width, polys) => {
    const c = makeCanvas(W, H);
    const g = c.getContext('2d');
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = '#000'; g.fillStyle = '#000';
    if (polys) {
      for (const p of polys) {
        g.beginPath();
        p.forEach(([x, y], i) => (i ? g.lineTo(tx(x), ty(y)) : g.moveTo(tx(x), ty(y))));
        g.closePath(); g.fill();
      }
    } else {
      g.lineWidth = width;
      g.beginPath();
      for (const w of walls) { g.moveTo(tx(w.x1), ty(w.y1)); g.lineTo(tx(w.x2), ty(w.y2)); }
      g.stroke();
    }
    const d = g.getImageData(0, 0, W, H).data;
    const out = new Uint8Array(W * H);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 90 ? 1 : 0;
    return out;
  };

  const rasterLines = (list, width) => {
    const c = makeCanvas(W, H), g = c.getContext('2d');
    g.lineCap = 'round'; g.lineWidth = width; g.beginPath();
    for (const w of list) { g.moveTo(tx(w.x1), ty(w.y1)); g.lineTo(tx(w.x2), ty(w.y2)); }
    g.stroke();
    const d = g.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 90 ? 1 : 0;
    return out;
  };
  const thin = raster(Math.max(1, wallThick / cell));
  const mask = new Uint8Array(W * H);
  let leak = false;

  // dolu engeller (kolon, raf): içleri duvar sayılır
  if (solids && solids.length) {
    const sol = raster(0, solids);
    for (let i = 0; i < thin.length; i++) if (sol[i]) thin[i] = 1;
  }
  if (areas && areas.length) {
    const inside = raster(0, areas);
    for (let i = 0; i < mask.length; i++) mask[i] = thin[i] ? 2 : inside[i] ? 1 : 0;
  } else {
    // Morfolojik kapama: duvarlar R kadar genişletilip sonra R kadar daraltılır. Böylece 2R'den dar
    // boşluklar (kapılar, yükleme kapıları) kapanır, dış sınır ise ilk haline döner. Kapanmış duvar
    // haritasında dışarıdan doldurma yapılır; ulaşılamayan her şey binanın içidir.
    const R = Math.max(1, Math.ceil(closeGap / 2 / cell));
    // bilinen kapı / pencere boşlukları kapalı sayılır: iç alan dışarı taşmaz
    const shut = closers?.length ? rasterLines(closers, Math.max(1.5, wallThick / cell)) : null;
    if (shut) for (let i = 0; i < shut.length; i++) if (thin[i]) shut[i] = 1;
    const dW = chebDist(shut || thin, W, H, R + 1, true);               // duvara uzaklık
    const dil = new Uint8Array(W * H);
    for (let i = 0; i < dil.length; i++) dil[i] = dW[i] <= R ? 1 : 0;
    const dN = chebDist(dil, W, H, R + 1, false);               // genişletilmiş alanın dışına uzaklık
    const closed = new Uint8Array(W * H);
    for (let i = 0; i < closed.length; i++) closed[i] = thin[i] || shut?.[i] || dN[i] > R ? 1 : 0;
    const outside = new Uint8Array(W * H);
    const q = new Int32Array(W * H);
    let qh = 0, qt = 0;
    const push = (i) => { if (!outside[i] && !closed[i]) { outside[i] = 1; q[qt++] = i; } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (qh < qt) {
      const i = q[qh++], x = i % W;
      if (x > 0) push(i - 1);
      if (x < W - 1) push(i + 1);
      if (i >= W) push(i - W);
      if (i < W * (H - 1)) push(i + W);
    }
    let interior = 0;
    for (let i = 0; i < mask.length; i++) {
      mask[i] = thin[i] ? 2 : outside[i] ? 0 : 1;
      if (mask[i] === 1) interior++;
    }
    // Dış duvarda çok büyük boşluk varsa iç alan bulunamaz -> duvarların kapladığı dikdörtgeni kullan
    if (interior < 0.02 * W * H) {
      leak = true;
      const bx0 = Math.floor(tx(bounds.minx)), bx1 = Math.ceil(tx(bounds.maxx));
      const by0 = Math.floor(ty(bounds.maxy)), by1 = Math.ceil(ty(bounds.miny));
      for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) {
        const i = y * W + x;
        if (mask[i] === 0) mask[i] = 1;
      }
    }
  }
  openInterior(mask, W, H, Math.max(1, Math.round(0.15 / cell)));
  // Dış çevre: binanın etrafındaki 'outdoor' metrelik şerit de izlenir (mask = 3)
  let outdoorCount = 0;
  if (outdoor > 0) {
    const bld = new Uint8Array(W * H);
    for (let i = 0; i < bld.length; i++) bld[i] = mask[i] ? 1 : 0;
    const R = Math.ceil(outdoor / cell);
    const d = chebDist(bld, W, H, R + 1, true);
    for (let i = 0; i < mask.length; i++) if (mask[i] === 0 && d[i] <= R) { mask[i] = 3; outdoorCount++; }
  }
  let interiorCount = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] === 1) interiorCount++;
  return { x0, y0, cell, W, H, mask, interiorCount, outdoorCount, leak };
}

/** Chebyshev (8 komşu) uzaklığı: src=true ise maskedeki hücrelere, false ise maske dışındaki hücrelere uzaklık; en fazla max. */
export function chebDist(m, W, H, max, src) {
  const N = m.length;
  const d = new Int32Array(N).fill(max + 1);
  const q = new Int32Array(N);
  let qh = 0, qt = 0;
  for (let i = 0; i < N; i++) if ((m[i] === 1) === src) { d[i] = 0; q[qt++] = i; }
  while (qh < qt) {
    const i = q[qh++], nd = d[i] + 1;
    if (nd > max) continue;
    const x = i % W, y = (i - x) / W;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= W || (!dx && !dy)) continue;
        const j = yy * W + xx;
        if (d[j] > nd) { d[j] = nd; q[qt++] = j; }
      }
    }
  }
  return d;
}

/**
 * Morfolojik açma: ~30 cm'den dar iç şeritleri (çift çizgili duvarların arası, duvar boşlukları)
 * izlenecek alandan çıkarır; yoksa duvar içleri "kör nokta" sayılırdı.
 */
function openInterior(mask, W, H, r) {
  const N = mask.length;
  const dist = new Int32Array(N).fill(-1);
  let q = new Int32Array(N), qt = 0;
  for (let i = 0; i < N; i++) if (mask[i] !== 1) { dist[i] = 0; q[qt++] = i; }
  let qh = 0;
  while (qh < qt) {
    const i = q[qh++], x = i % W, d = dist[i];
    if (d > r) continue;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < N - W ? i + W : -1]) {
      if (j >= 0 && dist[j] < 0) { dist[j] = d + 1; q[qt++] = j; }
    }
  }
  // aşındırılmış çekirdek: sınırdan r'den uzak iç hücreler (dist -1 = çok uzak)
  const keep = new Uint8Array(N);
  const reach = new Int32Array(N).fill(-1);
  qt = 0;
  for (let i = 0; i < N; i++) if (mask[i] === 1 && (dist[i] < 0 || dist[i] > r)) { keep[i] = 1; reach[i] = 0; q[qt++] = i; }
  qh = 0;
  while (qh < qt) {
    const i = q[qh++], x = i % W;
    if (reach[i] >= r) continue;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i >= W ? i - W : -1, i < N - W ? i + W : -1]) {
      if (j >= 0 && mask[j] === 1 && reach[j] < 0) { reach[j] = reach[i] + 1; keep[j] = 1; q[qt++] = j; }
    }
  }
  for (let i = 0; i < N; i++) if (mask[i] === 1 && !keep[i]) mask[i] = 2;
}

/** Kameranın gördüğü hücreleri tarar; her biri için cb(i, mesafe) çağırır. Hücre, 3B'de görüntü çerçevesinin içindeyse,
 *  menzildeyse ve göz hattını duvar / lento / parapet / raf kesmiyorsa görülür. */
export function rasterCamera(grid, cam, model, segs, targetH, cb, visOpts) {
  const az = maxAzimuth(cam, model), full = az >= 180;
  const poly = visibilityPolygon(cam.x, cam.y, cam.yaw, full ? 360 : 2 * az, model.range, segs, visOpts);
  const dz = targetH - cam.height;
  const shadow = lowShadows(cam.x, cam.y, cam.height, targetH, model.range, segs);
  const { x0, y0, cell, W, H, mask } = grid;
  const top = y0 + H * cell;
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  for (const [x, y] of poly) {
    const px = (x - x0) / cell, py = (top - y) / cell;
    minx = Math.min(minx, px); maxx = Math.max(maxx, px); miny = Math.min(miny, py); maxy = Math.max(maxy, py);
  }
  const bx = Math.max(0, Math.floor(minx)), by = Math.max(0, Math.floor(miny));
  const bw = Math.min(W, Math.ceil(maxx) + 1) - bx, bh = Math.min(H, Math.ceil(maxy) + 1) - by;
  if (bw <= 0 || bh <= 0) return poly;
  const c = makeCanvas(bw, bh);
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.beginPath();
  poly.forEach(([x, y], k) => {
    const px = (x - x0) / cell - bx, py = (top - y) / cell - by;
    k ? g.lineTo(px, py) : g.moveTo(px, py);
  });
  g.closePath(); g.fill();
  const d = g.getImageData(0, 0, bw, bh).data;
  for (let yy = 0; yy < bh; yy++) {
    for (let xx = 0; xx < bw; xx++) {
      if (d[(yy * bw + xx) * 4 + 3] < 128) continue;
      const gx = bx + xx, gy = by + yy, i = gy * W + gx;
      if (mask[i] !== 1 && mask[i] !== 3) continue;
      const wx = x0 + (gx + 0.5) * cell, wy = top - (gy + 0.5) * cell;
      const ddx = wx - cam.x, ddy = wy - cam.y, dd = Math.hypot(ddx, ddy);
      if (dd > model.range || !inFrame(cam, model, ddx, ddy, dz)) continue;
      if (shadow && shadow(ddx, ddy, dd)) continue;
      cb(i, dd);
    }
  }
  return poly;
}

export function doriClass(ppm) {
  for (const l of DORI) if (ppm >= l.min) return l;
  return null;
}

/** Tüm kameralar için kapsama hesabı ve renkli harita. */
export const PRIVACY_COLOR = [139, 92, 246];

/** exclude: izlenmemesi gereken (mahremiyet) hücreler; kapsama hesabına girmez, kameranın görmesi ihlal sayılır. */
export function computeCoverage(grid, segs, cameras, getModel, { targetH = 1.0, requiredPpm = 62, exclude = null } = {}) {
  const { W, H, mask, cell } = grid;
  const best = new Float32Array(W * H);
  const count = new Uint8Array(W * H);
  const perCam = {};
  const polys = {};
  const privacyHits = {};
  for (const cam of cameras) {
    const model = getModel(cam.modelId);
    let n = 0, pv = 0;
    polys[cam.id] = footprint(cam, model, segs, targetH);
    rasterCamera(grid, cam, model, segs, targetH, (i, d) => {
      if (exclude && exclude[i]) { pv++; return; }
      const ppm = pixelDensity(model, d, cam.height, targetH);
      if (ppm > best[i]) best[i] = ppm;
      if (count[i] < 255) count[i]++;
      n++;
    });
    perCam[cam.id] = n * cell * cell;
    if (pv) privacyHits[cam.id] = pv * cell * cell;
  }

  const canvas = makeCanvas(W, H);
  const g = canvas.getContext('2d');
  const img = g.createImageData(W, H);
  const levels = Object.fromEntries(DORI.map((l) => [l.key, 0]));
  let covered = 0, required = 0, multi = 0, outCovered = 0, excluded = 0;
  const hasCams = cameras.length > 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 3) { // dış çevre: ayrı sayılır, daha soluk gösterilir
      const o = i * 4, ppm = best[i];
      const l = ppm > 0 ? doriClass(ppm) : null;
      if (l) outCovered++;
      const col = l ? l.color : BLIND_COLOR;
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = l ? 120 : (hasCams ? 70 : 0);
      continue;
    }
    if (mask[i] !== 1) continue;
    const o = i * 4;
    if (exclude && exclude[i]) { // mahremiyet alanı: mor, sayılmaz
      excluded++;
      img.data[o] = PRIVACY_COLOR[0]; img.data[o + 1] = PRIVACY_COLOR[1]; img.data[o + 2] = PRIVACY_COLOR[2]; img.data[o + 3] = 110;
      continue;
    }
    const ppm = best[i];
    let col, a;
    if (ppm > 0) {
      covered++;
      if (ppm >= requiredPpm) required++;
      if (count[i] > 1) multi++;
      const l = doriClass(ppm);
      levels[l.key]++;
      col = l.color; a = 175;
    } else if (hasCams) { col = BLIND_COLOR; a = 165; }
    else { col = [120, 140, 170]; a = 45; }
    img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = a;
  }
  g.putImageData(img, 0, 0);
  const a2 = cell * cell;
  const total = grid.interiorCount - excluded;
  return {
    canvas, best, count, polys, perCam, privacyHits,
    stats: {
      privacyArea: excluded * a2,
      interiorArea: total * a2,
      coveredArea: covered * a2,
      blindArea: (total - covered) * a2,
      requiredArea: required * a2,
      multiArea: multi * a2,
      coveragePct: total ? (100 * covered) / total : 0,
      outdoorArea: (grid.outdoorCount || 0) * a2,
      outdoorPct: grid.outdoorCount ? (100 * outCovered) / grid.outdoorCount : 0,
      requiredPct: total ? (100 * required) / total : 0,
      levels: Object.fromEntries(Object.entries(levels).map(([k, v]) => [k, v * a2])),
    },
  };
}
