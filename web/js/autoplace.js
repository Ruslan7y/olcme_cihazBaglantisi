// Otomatik yerleştirme optimizasyonu: "en düşük maliyetle en az kör nokta".
//
// 1) Aday konumlar: duvar boyunca her ~1.5 m'de duvardan 35 cm içeride (dış çevre açıksa dışarıda da);
//    balıkgözü için tavanda düzenli aralıklı noktalar.
// 2) Her konum için tek bir 360° görünürlük taraması yapılır; her (model, yön) seçeneğinin gerekli
//    px/m seviyesinde gördüğü hücreler bu taramadan süzülür (hızlı).
// 3) Maliyet ağırlıklı açgözlü küme örtme (lazy greedy): her adımda "yeni görülen alan / maliyet" oranı en
//    yüksek seçenek eklenir. Maliyet = kamera fiyatı + kamera başına kurulum (kablo, işçilik).
// 4) Budama: hedef sağlandıktan sonra katkısı gereksiz kalan kameralar çıkarılır.
// 5) Yerel iyileştirme: her kamera için yakın konum / yön / daha ucuz model denenir; kapsama düşmeden
//    maliyet azalıyorsa ya da aynı maliyetle kapsama artıyorsa değiştirilir.
// Gerçek saha kuralları:
// - Mahremiyet alanları (WC, banyo, soyunma) hedef değildir ve onları gören seçenekler elenir.
// - Girişlerde yüz tanımlama (≥250 px/m) aranır; giriş hücreleri bu seviyede görülürse ek ağırlık alır.
// - Maliyete kablo dahildir: kabinden güzergâh uzunluğu × ₺/m; 90 m'yi aşan hat için ara switch maliyeti.
import { buildGrid, rasterCamera } from './coverage.js';
import { focalPx, decisionFocal, rangeAt, pixelDensity, uid } from './geometry.js';
import { facingLight } from './site.js';

const pause = () => new Promise((r) => setTimeout(r, 0));
const wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

/** Modelin varsayılan eğimi: görüntünün üst kenarı yatayın ~3° altında kalacak şekilde. */
export function autoTilt(m) {
  return m.hfov >= 359.9 ? 90 : Math.round(Math.min(45, Math.max(8, m.vfov / 2 + 3)));
}

/** Montaj yüksekliğine göre eğim: görüntünün üst kenarı, istenen seviyenin bittiği mesafeye (dReq) bakar.
 *  Böylece depo gibi yüksek montajlarda kameranın altında kör halka kalmaz, alçak montajda autoTilt'e eşittir. */
export function heightTilt(m, mountH, targetH, dReq) {
  if (m.hfov >= 359.9) return 90;
  const h = mountH - targetH, base = autoTilt(m);
  if (h <= 0.05 || !(dReq > 0)) return base;
  const up = Math.atan2(h, dReq) * 180 / Math.PI;
  return Math.round(Math.min(80, Math.max(base, up + m.vfov / 2)));
}

class Heap { // en büyük üstte
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(o) { const a = this.a; a.push(o); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].ub >= a[i].ub) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l].ub > a[m].ub) m = l; if (r < a.length && a[r].ub > a[m].ub) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top;
  }
  peek() { return this.a[0]; }
}

export async function autoPlace({
  walls, segs, bounds, areas, solids, closeGap, outdoor = 0, existing = [], keepExisting = true, getModel,
  models, mountH, tilt = null, requiredPpm, targetPct, maxCams, budget = 0, perCamCost = 0, targetH, onProgress,
  exclude = null, entranceZones = [], cableLen = null, cablePrice = 0, extenderCost = 2500, lights = [], minGainM2 = 1, veto = null, cache = {},
}) {
  const size = Math.max(bounds.maxx - bounds.minx, bounds.maxy - bounds.miny) + 2 * (outdoor || 0);
  const cell = Math.min(1, Math.max(0.2, size / 180));
  const grid = buildGrid(walls, bounds, { cell, closeGap, areas, solids, wallThick: 0.1, outdoor });
  const { W, H, mask, x0, y0 } = grid;
  const top = y0 + H * cell;
  // mahremiyet maskesi kapsama ızgarası farklı olabileceği için noktadan örneklenir
  const priv = new Uint8Array(mask.length);
  if (exclude) {
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] !== 1) continue;
      const wx = x0 + ((i % W) + 0.5) * cell, wy = y0 + H * cell - (((i / W) | 0) + 0.5) * cell;
      if (exclude(wx, wy)) priv[i] = 1;
    }
  }
  const isT = (i) => !priv[i] && (mask[i] === 1 || (outdoor > 0 && mask[i] === 3));
  // giriş bölgeleri (yüz tanımlama istenen hücreler)
  const eZone = new Int16Array(mask.length).fill(-1);
  const zoneN = entranceZones.map(() => 0);
  entranceZones.forEach((z, k) => {
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] !== 1 && mask[i] !== 3) continue;
      const wx = x0 + ((i % W) + 0.5) * cell, wy = y0 + H * cell - (((i / W) | 0) + 0.5) * cell;
      if (Math.hypot(wx - z.x, wy - z.y) <= z.r) { eZone[i] = k; zoneN[k]++; }
    }
  });
  const eCnt = new Uint16Array(mask.length);
  const zoneHit = zoneN.map(() => 0);
  const EW = 6; // giriş hücresi ağırlığı
  const addIdent = (cells) => { for (const i of cells) if (eCnt[i]++ === 0) zoneHit[eZone[i]]++; };
  const remIdent = (cells) => { for (const i of cells) if (--eCnt[i] === 0) zoneHit[eZone[i]]--; };
  const entrancesOk = () => zoneN.every((n, k) => n === 0 || zoneHit[k] >= n * 0.5);
  let total = 0;
  for (let i = 0; i < mask.length; i++) if (isT(i)) total++;
  total = total || 1;
  const cnt = new Uint16Array(mask.length);
  let covN = 0;
  const addCells = (cells) => { for (const i of cells) if (cnt[i]++ === 0 && isT(i)) covN++; };
  const remCells = (cells) => { for (const i of cells) if (--cnt[i] === 0 && isT(i)) covN--; };
  const pct = () => (100 * covN) / total;
  const vis = { stepDeg: 1, endpoints: false };

  if (keepExisting) {
    for (const cam of existing) {
      const m = getModel(cam.modelId);
      const cells = [];
      const ids = [];
      rasterCamera(grid, cam, m, segs, targetH, (i, d) => {
        const ppm = pixelDensity(m, d, cam.height, targetH);
        if (ppm >= requiredPpm) cells.push(i);
        if (eZone[i] >= 0 && pixelDensity({ ...m, dori: null }, d, cam.height, targetH) >= 250 && ppm >= 250) ids.push(i);
      }, vis);
      addCells(cells); addIdent(ids);
    }
  }
  const startPct = pct();

  // ---- modeller
  const M = [];
  for (const m of models) {
    const fish = m.hfov >= 359.9;
    const s = focalPx(m) / requiredPpm, hh = Math.max(0, mountH - targetH);
    const dP = s > hh ? Math.sqrt(s * s - hh * hh) : 0;
    const t = fish ? 90 : (tilt ?? heightTilt(m, mountH, targetH, Math.min(dP, m.range)));
    // bakış yönünden sapma açısına göre (0,5° adım) yerde görünen en yakın / en uzak mesafe
    const near = new Float32Array(362).fill(Infinity), far = new Float32Array(362);
    for (let k = 0; k <= 361; k++) { const r = rangeAt({ yaw: 0, tilt: t, height: mountH }, m, k / 2, targetH); if (r) { near[k] = r[0]; far[k] = r[1]; } }
    const center = fish ? [0, m.range] : [near[0], far[0]];
    const dmax = Math.min(center[1], dP, m.range), dmin = center[0];
    if (!(dmax > dmin + 0.3)) continue;
    const sI = decisionFocal(m) / 250;
    const dIdent = Math.min(sI > hh ? Math.sqrt(sI * sI - hh * hh) : 0, m.range);
    M.push({ m, fish, tilt: t, near, far, dmax: Math.max(...far), dReq: Math.min(dP, m.range), dIdent, cost: (+m.price || 3000) + perCamCost, out: m.category === 'dis' });
  }
  if (!M.length) throw new Error('Seçilen modeller bu yükseklik ve seviyede alan göremiyor.');
  const anyOut = M.some((q) => q.out), anyFish = M.some((q) => q.fish), anyWall = M.some((q) => !q.fish);
  const Rmax = Math.max(...M.map((q) => q.dmax));

  // ---- aday konumlar
  const kindAt = (x, y) => {
    const gx = Math.floor((x - x0) / cell), gy = Math.floor((top - y) / cell);
    return gx >= 0 && gy >= 0 && gx < W && gy < H ? mask[gy * W + gx] : 0;
  };
  const seen = new Set();
  const P = [];
  const addPos = (x, y, normal, ceil) => {
    const k = kindAt(x, y);
    if (k !== 1 && !(k === 3 && outdoor > 0 && anyOut)) return;
    const key = `${ceil ? 'c' : 'w'}${Math.round(x / 0.75)}_${Math.round(y / 0.75)}`;
    if (seen.has(key)) return;
    seen.add(key); P.push({ x, y, kind: k, normal, ceil });
  };
  const off = 0.35;
  if (anyWall) {
    for (const w of walls) {
      const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = Math.hypot(dx, dy);
      if (L < 0.3) continue;
      const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
      const nDeg = (Math.atan2(ny, nx) * 180) / Math.PI;
      const n = Math.max(1, Math.round(L / 1.5));
      for (let k = 0; k <= n; k++) {
        const t = Math.min(L - off, Math.max(off, (L * k) / n));
        const px = w.x1 + ux * t, py = w.y1 + uy * t;
        addPos(px + nx * off, py + ny * off, nDeg, false);
        addPos(px - nx * off, py - ny * off, nDeg + 180, false);
      }
    }
  }
  let wallP = P.filter((p) => !p.ceil);
  if (wallP.length > 260) { const s = wallP.length / 260; wallP = Array.from({ length: 260 }, (_, i) => wallP[Math.floor(i * s)]); }
  let ceilP = [];
  if (anyFish) {
    const step = Math.max(1.5, Math.min(4, size / 22));
    const clear = (x, y) => [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].every(([a, b]) => kindAt(x + a, y + b) === 1);
    for (let y = bounds.miny + step / 2; y < bounds.maxy; y += step) {
      for (let x = bounds.minx + step / 2; x < bounds.maxx; x += step) if (clear(x, y)) addPos(x, y, 0, true);
    }
    ceilP = P.filter((p) => p.ceil);
    if (ceilP.length > 90) { const s = ceilP.length / 90; ceilP = Array.from({ length: 90 }, (_, i) => ceilP[Math.floor(i * s)]); }
  }
  const pos = [...wallP, ...ceilP];
  for (const q of pos) {
    const L = cableLen ? cableLen(q.x, q.y) : 0;
    q.cable = Number.isFinite(L) ? L : 0;
    q.extra = cablePrice * q.cable + (q.cable > 90 ? extenderCost : 0);
  }

  // ---- her konum için tek 360° tarama
  const scan = { hfov: 360, vfov: 180, range: Rmax };
  // aynı planda tekrar çağrılırsa (eksik tamamlama) taramalar yeniden yapılmaz
  const reuse = cache.scans && cache.scans.length === pos.length;
  for (let p = 0; p < pos.length; p++) {
    const q = pos[p];
    if (reuse) { Object.assign(q, cache.scans[p]); continue; }
    const idx = [], dist = [], ang = [];
    rasterCamera(grid, { x: q.x, y: q.y, yaw: 0, tilt: 90, height: mountH }, scan, segs, targetH, (i, d) => {
      const gx = i % W, gy = (i / W) | 0;
      const wx = x0 + (gx + 0.5) * cell, wy = top - (gy + 0.5) * cell;
      idx.push(i); dist.push(d); ang.push((Math.atan2(wy - q.y, wx - q.x) * 180) / Math.PI);
    }, vis);
    q.idx = Int32Array.from(idx); q.dist = Float32Array.from(dist); q.ang = Float32Array.from(ang);
    if (p % 15 === 14) { onProgress?.(`Görüş alanları hesaplanıyor… %${Math.round((100 * p) / pos.length)}`); await pause(); }
  }

  if (!reuse) cache.scans = pos.map((q) => ({ idx: q.idx, dist: q.dist, ang: q.ang }));
  // ince ızgarada mahremiyet denetimi: seçilen kamera özel alanı hiç görmemeli
  const vetoed = new Map();
  const bad = (o) => {
    if (!veto) return false;
    const k = `${o.p}|${o.mi}|${o.yaw}`;
    if (!vetoed.has(k)) { const q = pos[o.p], mq = M[o.mi]; vetoed.set(k, veto({ id: 'v', x: +q.x.toFixed(2), y: +q.y.toFixed(2), yaw: Math.round((o.yaw + 360) % 360), tilt: mq.tilt, height: mountH, modelId: mq.m.id }, mq.m)); }
    return vetoed.get(k);
  };

  // ---- seçenekler
  const allowed = (q, mq) => (q.ceil ? mq.fish : !mq.fish) && (q.kind === 3 ? mq.out : (!mq.out || M.every((z) => z.out)));
  const yawsFor = (q, mq) => (mq.fish ? [0] : Array.from({ length: 13 }, (_, k) => wrap(q.normal + (k - 6) * 15)));
  const optsAt = (p) => {
    const q = pos[p], out = [];
    for (let mi = 0; mi < M.length; mi++) {
      if (!allowed(q, M[mi])) continue;
      for (const yaw of yawsFor(q, M[mi])) {
        // karşı ışığa (pencere / dış kapı) bakan yön cezalandırılır: kamera fiyatının %25'i
        const glare = lights.length && facingLight(q.x, q.y, yaw, M[mi].m, lights, segs) ? 0.25 * M[mi].cost : 0;
        out.push({ p, mi, yaw, cost: M[mi].cost + (M[mi].m.wifi ? 0 : q.extra) + glare });
      }
    }
    return out;
  };
  // Kazanç = yeni görülen hedef hücre + EW × (yüz tanımlama seviyesinde yeni görülen giriş hücresi).
  // Mahremiyet alanını gören seçenek geçersizdir (-1).
  const evalOpt = (o, collect, ident) => {
    const q = pos[o.p], mq = M[o.mi];
    const { idx, dist, ang } = q;
    let g = 0, ge = 0, pv = 0;
    for (let k = 0; k < idx.length; k++) {
      const d = dist[k];
      if (d > mq.dmax) continue;
      if (!mq.fish) { const b = Math.round(Math.abs(wrap(ang[k] - o.yaw)) * 2); if (d < mq.near[b] || d > mq.far[b]) continue; }
      const i = idx[k];
      if (priv[i]) { if (++pv > 1) return -1; continue; }
      if (eZone[i] >= 0 && d <= mq.dIdent) { if (ident) ident.push(i); if (eCnt[i] === 0) ge++; }
      if (d > mq.dReq) continue;
      if (collect) collect.push(i);
      if (cnt[i] === 0 && isT(i)) g++;
    }
    return g + EW * ge;
  };
  const cellsOf = (o) => { const c = [], e = []; evalOpt(o, c, e); return { cells: Int32Array.from(c), ident: Int32Array.from(e) }; };

  const heap = new Heap();
  for (let p = 0; p < pos.length; p++) {
    for (const o of optsAt(p)) { const g = evalOpt(o); if (g > 0) { o.ub = g / o.cost; heap.push(o); } }
    if (p % 25 === 24) { onProgress?.(`Seçenekler değerlendiriliyor… %${Math.round((100 * p) / pos.length)}`); await pause(); }
  }

  // ---- maliyet ağırlıklı açgözlü seçim
  const minGain = Math.max(3, Math.round(minGainM2 / (cell * cell))); // en az bu kadar yeni alan
  const placed = [];
  const spent = () => placed.reduce((s, c) => s + c.cost, 0);
  const tooClose = (x, y, skip) => placed.some((c) => c !== skip && Math.hypot(pos[c.p].x - x, pos[c.p].y - y) < 0.8);
  while (placed.length < maxCams && (pct() < targetPct || !entrancesOk()) && heap.size) {
    const o = heap.pop();
    const q = pos[o.p];
    if (tooClose(q.x, q.y)) continue;
    if (budget > 0 && spent() + o.cost > budget) continue;
    const g = evalOpt(o);
    if (g < minGain) continue;
    o.ub = g / o.cost;
    if (heap.size && heap.peek().ub > o.ub) { heap.push(o); continue; }
    if (bad(o)) continue;
    const c = { ...o, ...cellsOf(o) };
    addCells(c.cells); addIdent(c.ident);
    placed.push(c);
    onProgress?.(`${placed.length} kamera seçildi · kapsama %${pct().toFixed(1)}`);
    if (placed.length % 3 === 0) await pause();
  }

  // ---- budama: gereksiz kameraları çıkar
  const uniqueOf = (c) => { let u = 0; for (const i of c.cells) if (cnt[i] === 1 && isT(i)) u++; return u; };
  const uniqueIdent = (c) => { let u = 0; for (const i of c.ident) if (eCnt[i] === 1) u++; return u; };
  const metTarget = pct() >= targetPct;
  for (let changed = true; changed;) {
    changed = false;
    const order = placed.map((c) => ({ c, u: uniqueOf(c) })).sort((a, b) => a.u - b.u || b.c.cost - a.c.cost);
    for (const { c, u } of order) {
      if (uniqueIdent(c) > 0) continue; // bir girişi tanımlayan tek kamera
      const after = (100 * (covN - u)) / total;
      if (u < minGain || (metTarget && after >= targetPct)) {
        remCells(c.cells); remIdent(c.ident); placed.splice(placed.indexOf(c), 1); changed = true; break;
      }
    }
  }

  // ---- yerel iyileştirme
  onProgress?.('Yerleşim iyileştiriliyor…');
  await pause();
  const tol = Math.max(2, Math.round(total * 0.002));
  const near = pos.map((q) => pos.map((r, j) => (Math.hypot(r.x - q.x, r.y - q.y) <= 2.0 ? j : -1)).filter((j) => j >= 0));
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    for (const c of placed) {
      remCells(c.cells); remIdent(c.ident);
      const gOld = evalOpt(c);
      let best = { o: c, g: gOld, cost: c.cost };
      for (const p of near[c.p]) {
        if (p !== c.p && tooClose(pos[p].x, pos[p].y, c)) continue;
        for (const o of optsAt(p)) {
          if (budget > 0 && spent() - c.cost + o.cost > budget) continue;
          const g = evalOpt(o);
          if (g < 0) continue;
          const better = (o.cost <= best.cost && g > best.g + tol) || (o.cost < best.cost - 1 && g >= best.g - tol && g >= gOld - tol);
          if (!better || bad(o)) continue;
          if (o.cost <= best.cost && g > best.g + tol) best = { o, g, cost: o.cost };
          else if (o.cost < best.cost - 1 && g >= best.g - tol && g >= gOld - tol) best = { o, g, cost: o.cost };
        }
      }
      if (best.o !== c) { Object.assign(c, best.o); Object.assign(c, cellsOf(c)); improved = true; }
      addCells(c.cells); addIdent(c.ident);
    }
    if (!improved) break;
    await pause();
  }

  const byModel = {};
  const cameras = placed.map((c) => {
    const q = pos[c.p], mq = M[c.mi];
    byModel[mq.m.id] = (byModel[mq.m.id] || 0) + 1;
    return {
      id: uid('cam'), x: +q.x.toFixed(2), y: +q.y.toFixed(2), yaw: Math.round((c.yaw + 360) % 360),
      tilt: mq.tilt, height: mountH, modelId: mq.m.id, auto: true,
    };
  });
  const camCost = placed.reduce((s, c) => s + (+M[c.mi].m.price || 3000), 0);
  const cableCost = placed.reduce((s, c) => s + (M[c.mi].m.wifi ? 0 : pos[c.p].extra), 0);
  const installCost = perCamCost * placed.length;
  return {
    cameras, pct: pct(), startPct, cost: camCost + installCost + cableCost, camCost, installCost, cableCost, byModel,
    total: total * cell * cell, entrancesOk: entrancesOk(),
  };
}
