// Altyapı: kablo güzergâhı, kabin konumu, NVR / PoE / disk / UPS boyutlandırma.
//
// Kablo güzergâhı (gerçek kurulum mantığı):
// - Kablolar tavan seviyesinde, mümkünse duvar diplerindeki kablo kanalı/tavasından gider; açık alan ortası
//   biraz daha "pahalı" sayılır. Dik açılı (4 yönlü) güzergâh ve dönüş cezası düzgün, uygulanabilir hatlar verir.
// - Duvar geçişi (delik) ek maliyet olarak sayılır; dış çevre boru/kanal olarak daha pahalıdır.
// - Kablolar sırayla, en uzaktan başlayarak çekilir; kullanılmış hatlar ucuzlatılır, böylece ortak ana tava
//   (trunk) oluşur.
// - Her hat için: yatay uzunluk + tavana çıkış/iniş + servis payları. ANSI/TIA-568: kalıcı hat ≤ 90 m,
//   kanal (yama kabloları dahil) ≤ 100 m. 90 m'yi aşan kameralar için ara PoE switch konumu önerilir.

export const LINK_MAX = 90;          // kalıcı hat (m)
export const CHANNEL_MAX = 100;      // yama kabloları dahil (m)
export const BOX_M = 305;            // Cat6 kutu (m)
const PATCH = 2 * 1.5;               // iki uçta yama kablosu (m)

// Hikvision K serisi PoE NVR'lar (veri sayfası değerleri; fiyatlar tahmini, düzenlenebilir)
export const NVRS = [
  { id: 'DS-7608NXI-K1/8P', ch: 8, poePorts: 8, poeBudget: 75, bw: 80, sata: 1, maxTB: 16, baseW: 10, price: 6500 },
  { id: 'DS-7616NXI-K2/16P', ch: 16, poePorts: 16, poeBudget: 200, bw: 160, sata: 2, maxTB: 16, baseW: 15, price: 11000 },
  { id: 'DS-7732NXI-K4/16P', ch: 32, poePorts: 16, poeBudget: 200, bw: 256, sata: 4, maxTB: 16, baseW: 20, price: 19000 },
];
// Güvenlik diski (tahmini fiyat ₺)
export const HDDS = [[2, 2600], [4, 3900], [6, 5600], [8, 7200], [10, 9100], [12, 10600], [14, 12600], [16, 14200]];
const HDD_W = 6.5; // çalışırken tipik tüketim (W, yaklaşık)

// ------------------------------------------------------------------ kablo ızgarası
/** Kapsama ızgarasından daha kaba bir güzergâh ızgarası üretir: 0 dış, 1 iç, 2 duvar, 3 dış çevre. */
export function routingGrid(grid) {
  const span = Math.max(grid.W, grid.H) * grid.cell;
  const rc = Math.max(0.25, Math.min(1.0, span / 160));
  const k = Math.max(1, Math.round(rc / grid.cell));
  const cell = k * grid.cell;
  const W = Math.ceil(grid.W / k), H = Math.ceil(grid.H / k);
  const type = new Uint8Array(W * H);
  for (let gy = 0; gy < H; gy++) {
    for (let gx = 0; gx < W; gx++) {
      let wall = 0, inn = 0, out3 = 0, n = 0;
      for (let y = gy * k; y < Math.min(grid.H, (gy + 1) * k); y++) {
        for (let x = gx * k; x < Math.min(grid.W, (gx + 1) * k); x++) {
          const m = grid.mask[y * grid.W + x]; n++;
          if (m === 2) wall++; else if (m === 1) inn++; else if (m === 3) out3++;
        }
      }
      type[gy * W + gx] = wall ? 2 : inn * 2 >= n ? 1 : out3 * 2 >= n ? 3 : inn ? 1 : 0;
    }
  }
  // duvara komşu iç hücreler (kablo kanalı güzergâhı)
  const nearWall = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (type[i] !== 1 && type[i] !== 3) continue;
    const x = i % W, y = (i / W) | 0;
    for (let dy = -1; dy <= 1 && !nearWall[i]; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < W && yy < H && type[yy * W + xx] === 2) { nearWall[i] = 1; break; }
    }
  }
  return { W, H, cell, x0: grid.x0, top: grid.y0 + grid.H * grid.cell, type, nearWall };
}

const toCell = (R, x, y) => {
  const gx = Math.max(0, Math.min(R.W - 1, Math.floor((x - R.x0) / R.cell)));
  const gy = Math.max(0, Math.min(R.H - 1, Math.floor((R.top - y) / R.cell)));
  return gy * R.W + gx;
};
const cellXY = (R, i) => [R.x0 + ((i % R.W) + 0.5) * R.cell, R.top - (((i / R.W) | 0) + 0.5) * R.cell];

/** En yakın iç hücre (kamera ya da kabin duvar hücresine düşerse). */
function snapInterior(R, i) {
  if (R.type[i] === 1 || R.type[i] === 3) return i;
  const x0 = i % R.W, y0 = (i / R.W) | 0;
  for (let r = 1; r < 6; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = x0 + dx, y = y0 + dy;
      if (x < 0 || y < 0 || x >= R.W || y >= R.H) continue;
      const j = y * R.W + x;
      if (R.type[j] === 1 || R.type[j] === 3) return j;
    }
  }
  return i;
}

// Basit ikili yığın (öncelik kuyruğu)
class PQ {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; k.push(key); v.push(val);
    let i = k.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= k[i]) break; [k[p], k[i]] = [k[i], k[p]]; [v[p], v[i]] = [v[i], v[p]]; i = p; }
  }
  pop() {
    const k = this.k, v = this.v, top = v[0];
    this.lastKey = k[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      k[0] = lk; v[0] = lv; let i = 0;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < k.length && k[l] < k[m]) m = l; if (r < k.length && k[r] < k[m]) m = r; if (m === i) break; [k[m], k[i]] = [k[i], k[m]]; [v[m], v[i]] = [v[i], v[m]]; i = m; }
    }
    return top;
  }
}

const DX = [1, 0, -1, 0], DY = [0, -1, 0, 1];
const PEN = 1.5;   // duvar geçişi (delik) eşdeğer cezası (m)
const TURN = 0.4;  // dönüş cezası (m)

function stepCost(R, from, to, reuse) {
  const t = R.type[to], c = R.cell;
  let base;
  if (t === 1) base = R.nearWall[to] ? c : c * 1.25;
  else if (t === 3) base = c * 1.5;
  else if (t === 2) base = c + (R.type[from] !== 2 ? PEN : 0);
  else base = c * 3;
  return reuse && reuse[to] ? base * 0.55 : base;
}

/** Yönlü Dijkstra: kaynaktan hedefe dik açılı en ucuz güzergâh (hücre dizisi). */
function routeOne(R, src, dst, reuse) {
  const N = R.W * R.H, S = N * 4;
  const dist = new Float64Array(S).fill(Infinity);
  const prev = new Int32Array(S).fill(-1);
  const pq = new PQ();
  for (let d = 0; d < 4; d++) { dist[src * 4 + d] = 0; pq.push(0, src * 4 + d); }
  let end = -1;
  while (pq.size) {
    const s = pq.pop();
    if (pq.lastKey > dist[s]) continue; // eski kayıt
    const i = s >> 2, d = s & 3, ds = dist[s];
    if (i === dst) { end = s; break; }
    const x = i % R.W, y = (i / R.W) | 0;
    for (let nd = 0; nd < 4; nd++) {
      if (nd === ((d + 2) & 3)) continue;
      const xx = x + DX[nd], yy = y + DY[nd];
      if (xx < 0 || yy < 0 || xx >= R.W || yy >= R.H) continue;
      const j = yy * R.W + xx;
      const c = ds + stepCost(R, i, j, reuse) + (nd !== d ? TURN : 0);
      const t = j * 4 + nd;
      if (c < dist[t]) { dist[t] = c; prev[t] = s; pq.push(c, t); }
    }
  }
  if (end < 0) return null;
  const cells = [];
  for (let s = end; s >= 0; s = prev[s]) { const i = s >> 2; if (cells[cells.length - 1] !== i) cells.push(i); }
  return cells.reverse();
}

/** Tek kaynaklı yönsüz Dijkstra: her hücrenin kabine güzergâh mesafesi (m). */
export function distanceField(R, src) {
  const N = R.W * R.H;
  const dist = new Float64Array(N).fill(Infinity);
  const pq = new PQ();
  dist[src] = 0; pq.push(0, src);
  while (pq.size) {
    const i = pq.pop();
    if (pq.lastKey > dist[i]) continue;
    const x = i % R.W, y = (i / R.W) | 0;
    for (let nd = 0; nd < 4; nd++) {
      const xx = x + DX[nd], yy = y + DY[nd];
      if (xx < 0 || yy < 0 || xx >= R.W || yy >= R.H) continue;
      const j = yy * R.W + xx;
      const c = dist[i] + stepCost(R, i, j, null);
      if (c < dist[j]) { dist[j] = c; pq.push(c, j); }
    }
  }
  return dist;
}

/** Hücre dizisini köşe noktalarından oluşan sade bir çizgiye çevirir. */
function polyline(R, cells) {
  const pts = [];
  for (let k = 0; k < cells.length; k++) {
    const a = cells[k - 1], b = cells[k], c = cells[k + 1];
    if (a === undefined || c === undefined || (b - a) !== (c - b)) pts.push(cellXY(R, b));
  }
  return pts;
}

/**
 * Kablo güzergâhlarını hesaplar.
 * cams: [{id, x, y, height, wifi}], cabinet: {x, y}, ceilH: tavan yüksekliği (m)
 */
export function routeCables(R, cams, cabinet, { ceilH = 3, cabinetH = 1.0, switches = null, extra = 0 } = {}) {
  const src = snapInterior(R, toCell(R, cabinet.x, cabinet.y));
  const reuse = new Uint8Array(R.W * R.H);
  const order = cams.filter((c) => !c.wifi)
    .map((c) => ({ c, d: Math.abs(c.x - cabinet.x) + Math.abs(c.y - cabinet.y) }))
    .sort((a, b) => b.d - a.d);
  const routes = [];
  const edgeLoad = new Map(); // "i-j" -> kablo sayısı
  for (const { c } of order) {
    const dst = snapInterior(R, toCell(R, c.x, c.y));
    const cells = routeOne(R, src, dst, reuse) || [src, dst];
    let horiz = 0, holes = 0;
    for (let k = 1; k < cells.length; k++) {
      const a = cells[k - 1], b = cells[k];
      horiz += R.cell;
      if (R.type[b] === 2 && R.type[a] !== 2) holes++;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      edgeLoad.set(key, (edgeLoad.get(key) || 0) + 1);
      reuse[a] = 1; reuse[b] = 1;
    }
    // uç düzeltmesi: hücre merkezinden kamera/kabin noktasına
    const [ex, ey] = cellXY(R, dst), [sx, sy] = cellXY(R, src);
    horiz += Math.abs(ex - c.x) + Math.abs(ey - c.y) + Math.abs(sx - cabinet.x) + Math.abs(sy - cabinet.y);
    const up = Math.max(0.3, ceilH - cabinetH), down = Math.max(0.3, ceilH - (c.height || ceilH));
    const link = horiz * 1.05 + up + down + 2.0 + 0.5 + extra; // %5 güzergâh payı + kabin servis payı 2 m + kamera 0,5 m (+ katlar arası şaft)
    const pts = polyline(R, cells);
    pts[0] = [cabinet.x, cabinet.y];
    pts.push([c.x, c.y]);
    routes.push({ camId: c.id, cells, pts, horiz, link, channel: link + PATCH, holes, ok: link <= LINK_MAX });
  }
  // Ortak tava / kanal: benzersiz kenarlar
  let trayLen = 0, maxBundle = 0;
  const trays = [];
  for (const [key, n] of edgeLoad) {
    const [a, b] = key.split('-').map(Number);
    trayLen += R.cell;
    maxBundle = Math.max(maxBundle, n);
    trays.push({ a: cellXY(R, a), b: cellXY(R, b), n });
  }
  // duvar delikleri: ortak hatlarda bir kez sayılır
  const holeSet = new Set();
  for (const r of routes) for (let k = 1; k < r.cells.length; k++) {
    const a = r.cells[k - 1], b = r.cells[k];
    if (R.type[b] === 2 && R.type[a] !== 2) holeSet.add(b);
  }
  void switches;
  return { routes, trays: mergeTrays(trays), trayLen, maxBundle, holes: holeSet.size, cabinetCell: src };
}

/** Aynı doğrultudaki ardışık tava parçalarını birleştirir (çizim için). */
function mergeTrays(trays) {
  const key = (p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
  const out = [];
  const used = new Set();
  const byPt = new Map();
  trays.forEach((t, i) => { for (const p of [t.a, t.b]) { const k = key(p); if (!byPt.has(k)) byPt.set(k, []); byPt.get(k).push(i); } });
  trays.forEach((t, i) => {
    if (used.has(i)) return;
    used.add(i);
    let a = t.a, b = t.b;
    const horiz = Math.abs(a[1] - b[1]) < 1e-6;
    const extend = (end, other) => {
      for (;;) {
        const next = (byPt.get(key(end)) || []).find((j) => !used.has(j) && trays[j].n === t.n &&
          (horiz ? Math.abs(trays[j].a[1] - trays[j].b[1]) < 1e-6 : Math.abs(trays[j].a[0] - trays[j].b[0]) < 1e-6));
        if (next === undefined) return end;
        used.add(next);
        const q = trays[next];
        end = key(q.a) === key(end) ? q.b : q.a;
        void other;
      }
    };
    b = extend(b, a); a = extend(a, b);
    out.push({ a, b, n: t.n });
  });
  return out;
}

/** Kabin için toplam kablo boyunu en aza indiren konum (duvar dibindeki iç hücreler arasından). */
export function autoCabinet(R, cams) {
  const wired = cams.filter((c) => !c.wifi);
  if (!wired.length) return null;
  const camCells = wired.map((c) => snapInterior(R, toCell(R, c.x, c.y)));
  const cand = [];
  for (let i = 0; i < R.type.length; i++) if (R.type[i] === 1 && R.nearWall[i]) cand.push(i);
  if (!cand.length) return null;
  // ağırlık merkezine yakın adaylar + düzenli örnekleme
  const cx = wired.reduce((s, c) => s + c.x, 0) / wired.length, cy = wired.reduce((s, c) => s + c.y, 0) / wired.length;
  const sorted = cand.map((i) => { const [x, y] = cellXY(R, i); return { i, d: Math.hypot(x - cx, y - cy) }; }).sort((a, b) => a.d - b.d);
  const pick = sorted.slice(0, 25).map((o) => o.i);
  const step = Math.max(1, Math.floor(cand.length / 25));
  for (let k = 0; k < cand.length; k += step) pick.push(cand[k]);
  let best = null;
  for (const i of new Set(pick)) {
    const D = distanceField(R, i);
    let sum = 0, over = 0;
    for (const j of camCells) { const d = D[j]; sum += d; if (d > LINK_MAX - 8) over += d; }
    const score = sum + over * 3;
    if (!best || score < best.score) best = { i, score };
  }
  const [x, y] = cellXY(R, best.i);
  return { x: +x.toFixed(2), y: +y.toFixed(2) };
}

/**
 * 90 m'yi aşan hatlar için ara PoE switch konumları. Switch'ler güzergâh üzerine, önceki noktadan ~70 m
 * ileriye konur; kameraya kalan hat 85 m'nin altına inene kadar zincirlenir. Aynı güzergâhı paylaşan
 * kameralar mevcut switch'i kullanır. (Switch beslemesi için uplink: fiber ya da ayrı Cat6 hat.)
 */
export function suggestSwitches(R, cabling) {
  const STEP = 70, REST = 85;
  const far = cabling.routes.filter((r) => !r.ok).sort((a, b) => b.link - a.link);
  const sws = []; // { cell, x, y, cams: [] }
  const extra = (r) => r.link - (r.cells.length - 1) * R.cell; // dikey iniş + servis payları
  for (const r of far) {
    const at = (k) => k * R.cell; // güzergâh boyunca kabinden mesafe
    // bu güzergâh üzerindeki en uzak mevcut switch
    let lastIdx = 0, lastSw = null;
    r.cells.forEach((c, k) => { const sw = sws.find((w) => w.cell === c); if (sw && k > lastIdx) { lastIdx = k; lastSw = sw; } });
    const total = (r.cells.length - 1) * R.cell;
    while (total - at(lastIdx) + extra(r) > REST) {
      const target = Math.min(r.cells.length - 1, lastIdx + Math.round(STEP / R.cell));
      const cell = r.cells[target];
      let sw = sws.find((w) => w.cell === cell);
      if (!sw) { const [x, y] = cellXY(R, cell); sw = { cell, x: +x.toFixed(2), y: +y.toFixed(2), cams: [] }; sws.push(sw); }
      lastIdx = target; lastSw = sw;
      if (target === r.cells.length - 1) break;
    }
    if (lastSw) lastSw.cams.push(r.camId);
  }
  return sws.map((w) => ({ x: w.x, y: w.y, cams: w.cams }));
}

// ------------------------------------------------------------------ cihaz boyutlandırma
/**
 * Kayıt, bant genişliği, PoE, disk, NVR, switch ve UPS hesabı.
 * opts: { days, hours, motionPct }
 */
export function sizeSystem(cameras, getModel, { days = 30, hours = 24, motionPct = 100 } = {}) {
  const n = cameras.length;
  let bwMbps = 0, poeW = 0, atCount = 0, wifiCount = 0;
  const perCam = cameras.map((c) => {
    const m = getModel(c.modelId);
    bwMbps += +m.bitrate || 0;
    if (m.wifi) wifiCount++;
    else { poeW += +m.poeW || 0; if (m.poe === 'at') atCount++; }
    const tb = ((+m.bitrate || 0) * 3600 * hours * days * (motionPct / 100)) / 8 / 1e6; // Mbps → TB
    return { cam: c, model: m, tb };
  });
  const needTB = perCam.reduce((s, p) => s + p.tb, 0) * 1.1; // %10 dosya sistemi / yedek payı

  // NVR: kanal, gelen bant genişliği ve disk yuvası yeten en küçük model (gerekirse birden fazla)
  let nvr = NVRS.find((v) => v.ch >= n && v.bw >= bwMbps && v.sata * v.maxTB >= needTB);
  let nvrCount = 1;
  if (!nvr) {
    nvr = NVRS[NVRS.length - 1];
    nvrCount = Math.max(Math.ceil(n / nvr.ch), Math.ceil(bwMbps / nvr.bw), Math.ceil(needTB / (nvr.sata * nvr.maxTB)), 1);
  }
  // Diskler: en az sayıda, sonra en küçük boyut
  const slots = nvr.sata * nvrCount;
  let disk = null;
  for (let cnt = 1; cnt <= slots && !disk; cnt++) {
    const d = HDDS.find(([tb]) => tb * cnt >= needTB);
    if (d) disk = { count: cnt, tb: d[0], price: d[1] };
  }
  if (!disk) disk = { count: slots, tb: 16, price: HDDS[HDDS.length - 1][1], short: true };
  const retentionDays = needTB > 0 ? (days * (disk.count * disk.tb)) / needTB : days;

  // PoE: NVR portları (port sayısı ve bütçe sınırına kadar), kalanlar harici PoE switch
  const wired = n - wifiCount;
  const nvrPorts = nvr.poePorts * nvrCount, nvrBudget = nvr.poeBudget * nvrCount;
  let onNvr = 0, onNvrW = 0;
  const sortedW = perCam.filter((p) => !p.model.wifi).map((p) => +p.model.poeW || 0).sort((a, b) => a - b);
  for (const w of sortedW) { if (onNvr < nvrPorts && onNvrW + w <= nvrBudget) { onNvr++; onNvrW += w; } }
  const extCams = wired - onNvr;
  const extW = poeW - onNvrW;
  const switches = [];
  if (extCams > 0) {
    let left = extCams;
    while (left > 0) { const p = left > 16 ? 24 : left > 8 ? 16 : 8; switches.push(p); left -= p; }
  }
  const switchBudget = Math.ceil((extW * 1.2) / 10) * 10; // %20 pay

  // UPS (yaklaşık): NVR + diskler + PoE yükü, %85 verim, güç katsayısı 0,6
  const loadW = nvr.baseW * nvrCount + disk.count * HDD_W + poeW / 0.85 + switches.length * 10;
  const va = loadW / 0.6;
  const ups = [600, 1000, 1500, 2000, 3000, 6000].find((v) => v >= va * 1.25) || Math.ceil((va * 1.25) / 1000) * 1000;

  return {
    n, wired, wifiCount, bwMbps, poeW, atCount, needTB, days, hours, motionPct,
    nvr, nvrCount, disk, retentionDays, onNvr, onNvrW, extCams, extW, switches, switchBudget, loadW, ups, perCam,
  };
}
