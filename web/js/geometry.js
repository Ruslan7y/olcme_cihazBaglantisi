// Geometri yardımcıları: görüş çokgeni (visibility polygon), homografi, nokta-çokgen testleri.
// Tüm plan koordinatları metre cinsindendir: x doğu (sağ), y kuzey (yukarı).

export const DEG = Math.PI / 180;

export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
export function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }

/** Duvar listesinden (obje dizisi) düz Float64Array [x1,y1,x2,y2,...] üretir. */
export function wallsToSegs(walls) {
  const a = new Float64Array(walls.length * 4);
  walls.forEach((w, i) => { a[i * 4] = w.x1; a[i * 4 + 1] = w.y1; a[i * 4 + 2] = w.x2; a[i * 4 + 3] = w.y2; });
  return a;
}

/** Kameranın menzil karesine giren duvar parçalarını seçer (hız için ön eleme). */
function nearbySegs(segs, cx, cy, r) {
  const out = [];
  const x0 = cx - r, x1 = cx + r, y0 = cy - r, y1 = cy + r;
  for (let i = 0; i < segs.length; i += 4) {
    const ax = segs[i], ay = segs[i + 1], bx = segs[i + 2], by = segs[i + 3];
    if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
    out.push(ax, ay, bx, by);
  }
  return out;
}

/** (cx,cy)'den açı yönünde ışın; en yakın duvar kesişimine kadar olan uzaklık (en fazla maxT). */
function castRay(cx, cy, dx, dy, segs, maxT) {
  let best = maxT;
  for (let i = 0; i < segs.length; i += 4) {
    const ax = segs[i], ay = segs[i + 1];
    const ex = segs[i + 2] - ax, ey = segs[i + 3] - ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;            // paralel
    const fx = ax - cx, fy = ay - cy;
    const t = (fx * ey - fy * ex) / den;            // ışın üzerindeki uzaklık
    if (t <= 1e-6 || t >= best) continue;
    const u = (fx * dy - fy * dx) / den;            // duvar üzerindeki oran
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    best = t;
  }
  return best;
}

/**
 * Görüş çokgeni: kameradan, yatay görüş açısı içinde, duvarlar tarafından kesilen alan.
 * Algoritma (açısal tarama / ray casting):
 *   1) Görüş açısı içinde sık aralıklı ışınlar + yakındaki duvar uçlarına (±ε) ışınlar atılır.
 *   2) Her ışın en yakın duvarda ya da menzilde durur.
 *   3) Işın uçları açıya göre sıralanıp kamera noktasıyla birlikte çokgen oluşturur.
 * yaw: bakış yönü (derece, 0 = doğu, saat yönünün tersi). hfov >= 360 ise tam daire.
 */
export function visibilityPolygon(cx, cy, yawDeg, hfovDeg, range, segs, { stepDeg = 0.25, endpoints = true } = {}) {
  const near = nearbySegs(segs, cx, cy, range);
  const full = hfovDeg >= 359.9;
  const half = full ? Math.PI : (hfovDeg * DEG) / 2;
  const yaw = yawDeg * DEG;
  const start = full ? -Math.PI : yaw - half;
  const span = full ? 2 * Math.PI : 2 * half;
  const step = stepDeg * DEG;

  const angles = [];
  const n = Math.max(8, Math.ceil(span / step));
  for (let k = 0; k <= n; k++) angles.push(start + (span * k) / n);

  // Duvar uçlarına ışın (köşelerde keskin gölge için). Çok kalabalık planlarda atlanır.
  if (endpoints && near.length / 4 < 2500) {
    const eps = 1e-4;
    for (let i = 0; i < near.length; i += 2) {
      const px = near[i], py = near[i + 1];
      if (Math.hypot(px - cx, py - cy) > range) continue;
      const a = Math.atan2(py - cy, px - cx);
      for (const d of [-eps, 0, eps]) {
        let rel = a + d - start;
        rel = ((rel % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if (rel <= span) angles.push(start + rel);
      }
    }
    angles.sort((p, q) => p - q);
  }

  const pts = [];
  if (!full) pts.push([cx, cy]);
  let lastA = null;
  for (const a of angles) {
    if (lastA !== null && a - lastA < 1e-7) continue;
    lastA = a;
    const dx = Math.cos(a), dy = Math.sin(a);
    const t = castRay(cx, cy, dx, dy, near, range);
    pts.push([cx + dx * t, cy + dy * t]);
  }
  return pts;
}

/** Bir noktadan diğerine duvar engeli var mı (görüş hattı)? */
export function lineOfSight(ax, ay, bx, by, segs) {
  const d = Math.hypot(bx - ax, by - ay);
  if (d < 1e-9) return true;
  const near = nearbySegs(segs, (ax + bx) / 2, (ay + by) / 2, d / 2 + 0.01);
  return castRay(ax, ay, (bx - ax) / d, (by - ay) / d, near, d) >= d - 1e-6;
}

export function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polygonArea(poly) {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return Math.abs(s / 2);
}

/** Montaj yüksekliği ve eğime göre zeminde (hedef yüksekliğinde) görülen en yakın/en uzak mesafe. */
export function groundBand(mountH, targetH, tiltDeg, vfovDeg, range) {
  const h = mountH - targetH;
  if (h <= 0.01) return { dmin: 0, dmax: range };
  const lower = (tiltDeg + vfovDeg / 2) * DEG;     // görüntünün alt kenarı (yataydan aşağı)
  const upper = (tiltDeg - vfovDeg / 2) * DEG;     // görüntünün üst kenarı
  const dmin = lower >= Math.PI / 2 - 1e-6 ? 0 : h / Math.tan(lower);
  const dmax = upper <= 1e-6 ? range : Math.min(range, h / Math.tan(upper));
  return { dmin: Math.max(0, dmin), dmax: Math.max(0, dmax) };
}

/** Odak uzaklığının piksel karşılığı: px/m = fpx / eğik mesafe. */
export function focalPx(m) {
  if (m.dori && m.dori.length >= 3 && m.dori.every((v) => v > 0)) {
    const [D, O, R] = m.dori;
    return (D * 25 + O * 62.5 + R * 125) / 3;
  }
  if (m.hfov >= 359.9) return m.resW / Math.PI;
  return m.resW / (2 * Math.tan((m.hfov * Math.PI) / 360));
}

/**
 * Geçti / kaldı kararları (plaka okuma, yüz tanımlama) için odak. Üreticinin DORI değerleri görüntü merkezi
 * içindir ve geniş açılı lenslerde geometrik hesaptan ~%50 yüksek çıkar; kararlar ikisinin küçüğüyle verilir.
 */
export function decisionFocal(m) {
  return Math.min(focalPx(m), focalPx({ ...m, dori: null }));
}

/** Piksel yoğunluğu (px/m) = odak (px) / eğik mesafe. Üretici DORI değerleri varsa onlara göre kalibre edilir. */
export function pixelDensity(model, groundDist, mountH, targetH) {
  const slant = Math.hypot(groundDist, Math.max(0, mountH - targetH));
  if (slant < 0.05) return 99999;
  return focalPx(model) / slant;
}

/** Belirli px/m seviyesine ulaşılan en uzak yer mesafesi (m). */
export function groundDistFor(model, ppm, mountH, targetH) {
  const s = focalPx(model) / ppm, h = Math.max(0, mountH - targetH);
  return s > h ? Math.sqrt(s * s - h * h) : 0;
}

// ---------------------------------------------------------------- Homografi (fotoğraf düzeltme)

function solve(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    if (Math.abs(A[c][c]) < 1e-12) throw new Error('Köşe noktaları geçersiz (aynı doğru üzerinde olabilir).');
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
  return x;
}

/** src[i] -> dst[i] dönüşümünü yapan 3x3 homografi (4 nokta çifti). */
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyH(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

/** Perspektifi düzeltilmiş (kuşbakışı) görüntü üretir. corners: sol-üst, sağ-üst, sağ-alt, sol-alt. */
export function rectify(img, corners, outW, outH) {
  const srcC = document.createElement('canvas');
  srcC.width = img.width; srcC.height = img.height;
  const sctx = srcC.getContext('2d');
  sctx.drawImage(img, 0, 0);
  const sdata = sctx.getImageData(0, 0, img.width, img.height).data;
  const dst = [[0, 0], [outW, 0], [outW, outH], [0, outH]];
  const Hinv = homography(dst, corners); // çıkış pikselinden kaynak piksele
  const out = document.createElement('canvas');
  out.width = outW; out.height = outH;
  const octx = out.getContext('2d');
  const od = octx.createImageData(outW, outH);
  const W = img.width, Hh = img.height;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const [sx, sy] = applyH(Hinv, x + 0.5, y + 0.5);
      const o = (y * outW + x) * 4;
      if (sx < 0 || sy < 0 || sx >= W - 1 || sy >= Hh - 1) { od.data[o + 3] = 0; continue; }
      // çift doğrusal (bilinear) örnekleme
      const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      const i00 = (y0 * W + x0) * 4, i10 = i00 + 4, i01 = i00 + W * 4, i11 = i01 + 4;
      for (let c = 0; c < 3; c++) {
        od.data[o + c] = (sdata[i00 + c] * (1 - fx) + sdata[i10 + c] * fx) * (1 - fy) +
                         (sdata[i01 + c] * (1 - fx) + sdata[i11 + c] * fx) * fy;
      }
      od.data[o + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

// ---------------------------------------------------------------- Gerçek 3B görüş
// Lens modeli: eşit açılı (f-theta). Görüntüdeki uzaklık, optik eksenle yapılan açıyla orantılıdır.
// Güvenlik kameralarının geniş açılı lensleri düz (rectilinear) değildir: bu model, veri sayfalarındaki
// yatay / dikey / çapraz açı üçlüsüne ve DORI mesafelerine düz lens formülünden daha yakındır.

/** Yön vektörünün (dx, dy, dz) görüntüdeki yatay ve dikey açısı (°). Merkez = 0, 0; sağ ve yukarı +. */
export function imageAngles(cam, dx, dy, dz) {
  const y = cam.yaw * DEG, t = cam.tilt * DEG;
  const cy = Math.cos(y), sy = Math.sin(y), ct = Math.cos(t), st = Math.sin(t);
  const along = dx * cy + dy * sy;           // bakış yönündeki yatay bileşen
  const right = dx * sy - dy * cy;
  const fwd = along * ct - dz * st;
  const up = along * st + dz * ct;
  const rho = Math.hypot(right, up);
  const ang = Math.atan2(rho, fwd) / DEG;
  if (rho < 1e-12) return { h: 0, v: fwd >= 0 ? 0 : 180 };
  return { h: (ang * right) / rho, v: (ang * up) / rho };
}

/** Yön, kameranın görüntü çerçevesinin içinde mi? (Balıkgözü: tavandan aşağıya bakan yarım küre.) */
export function inFrame(cam, m, dx, dy, dz) {
  if (m.hfov >= 359.9) return dz <= 1e-9;
  const a = imageAngles(cam, dx, dy, dz);
  return Math.abs(a.h) <= m.hfov / 2 + 1e-9 && Math.abs(a.v) <= m.vfov / 2 + 1e-9;
}

/** Çerçevenin, bakış yönünden yatayda en fazla kaç derece saptığı (eğik kamerada hfov/2'den büyüktür). */
export function maxAzimuth(cam, m) {
  if (m.hfov >= 359.9) return 180;
  if (inFrame(cam, m, 0, 0, -1) || inFrame(cam, m, 0, 0, 1)) return 180;
  const H = m.hfov / 2, V = m.vfov / 2, t = cam.tilt * DEG;
  let best = 0;
  const probe = (h, v) => {
    const ang = Math.hypot(h, v) * DEG, k = ang < 1e-9 ? 0 : Math.sin(ang) / (ang / DEG);
    const right = h * k, up = v * k, fwd = Math.cos(ang);
    best = Math.max(best, Math.abs(Math.atan2(right, fwd * Math.cos(t) + up * Math.sin(t)) / DEG));
  };
  for (let k = -20; k <= 20; k++) { probe(H, (V * k) / 20); probe((H * k) / 20, V); probe((H * k) / 20, -V); }
  return Math.min(180, best + 1);
}

/** Bakış yönünden 'off' derece sapan doğrultuda, targetH düzleminde görünen en yakın ve en uzak yer mesafesi. */
export function rangeAt(cam, m, off, targetH) {
  const h = cam.height - targetH, a = (cam.yaw + off) * DEG, cx = Math.cos(a), cy = Math.sin(a);
  const R = m.range;
  if (Math.abs(h) < 0.01) return inFrame(cam, m, cx, cy, 0) ? [0, R] : null;
  const s = Math.sign(h);
  const see = (p) => inFrame(cam, m, Math.cos(p * DEG) * cx, Math.cos(p * DEG) * cy, -s * Math.sin(p * DEG));
  const p0 = Math.atan2(Math.abs(h), R) / DEG; // menzil sınırındaki açı
  const N = 90;
  let lo = null, hi = null;
  for (let k = 0; k <= N; k++) { const p = p0 + ((90 - p0) * k) / N; if (see(p)) { if (lo === null) lo = p; hi = p; } }
  if (lo === null) return null;
  const st = (90 - p0) / N;
  const refine = (inP, outP) => { for (let k = 0; k < 14; k++) { const q = (inP + outP) / 2; if (see(q)) inP = q; else outP = q; } return inP; };
  if (lo > p0) lo = refine(lo, lo - st);
  if (hi < 90) hi = refine(hi, Math.min(90, hi + st));
  const d = (p) => (p >= 90 - 1e-9 ? 0 : Math.abs(h) / Math.tan(p * DEG));
  return [d(hi), Math.min(R, d(lo))];
}

// ---------------------------------------------------------------- Kısmi yükseklikte engeller
// segs.low = [x1, y1, x2, y2, z0, z1, ...]: kapı üstü lento, pencere altı parapet, tavana ulaşmayan raf.
/** Modeldeki görüş engelleri: tam yükseklikteki duvarlar + (segs.low) kısmi engeller. */
export function viewSegs(model) {
  const full = [], low = [];
  let top = 0;
  for (const w of model.walls) if (!w.rack && !w.kind) top = Math.max(top, (w.z || 0) + (w.h || 3));
  for (const w of model.walls) {
    if (w.kind || (w.rack && top && (w.h || 0) < top - 0.02)) { const z = w.z || 0; low.push(w.x1, w.y1, w.x2, w.y2, z, z + (w.h || 0)); } else full.push(w);
  }
  // yüksek eşyalar (buzdolabı, gardırop, kitaplık…): kenarları kısmi engeldir
  for (const { poly, h } of model.tall || []) poly.forEach(([ax, ay], i) => { const [bx, by] = poly[(i + 1) % poly.length]; low.push(ax, ay, bx, by, 0, h); });
  const segs = wallsToSegs(full);
  segs.low = Float64Array.from(low);
  return segs;
}

/** t uzaklığında z0–z1 arasını kaplayan engelin arkasında kalan (d1, d2) yer mesafesi aralığı; yoksa null. */
export function shadowSpan(t, z0, z1, H, zt) {
  // Göz hattının engel hizasındaki yüksekliği: L(d) = H + (zt - H)·t/d ; d = t'de zt, sonsuzda H
  const D = zt - H;
  let a = t, b = Infinity;
  const at = (z) => (t * D) / (z - H); // L(d) = z olan uzaklık
  if (Math.abs(D) < 1e-9) return z0 < H && H < z1 ? [t, Infinity] : null;
  if (D < 0) { // kamera hedeften yukarıda: L, zt'den H'ye yükselir
    if (z1 <= zt || z0 >= H) return null;
    if (z0 > zt) a = at(z0);
    if (z1 < H) b = at(z1);
  } else {
    if (z0 >= zt || z1 <= H) return null;
    if (z1 < zt) a = at(z1);
    if (z0 > H) b = at(z0);
  }
  return b > a ? [a, b] : null;
}

/** Bir kameranın kısmi engellerden oluşan gölgeleri: açı dilimi başına aralıklar. */
export function lowShadows(cx, cy, H, zt, range, segs, bins = 2880) {
  const low = segs?.low;
  if (!low || !low.length) return null;
  const out = new Array(bins);
  let any = false;
  const w = (2 * Math.PI) / bins;
  for (let i = 0; i < low.length; i += 6) {
    const ax = low[i] - cx, ay = low[i + 1] - cy, bx = low[i + 2] - cx, by = low[i + 3] - cy, z0 = low[i + 4], z1 = low[i + 5];
    if (!shadowSpan(1, z0, z1, H, zt)) continue;
    const a0 = Math.atan2(ay, ax);
    let da = Math.atan2(by, bx) - a0;
    if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
    const s = da < 0 ? a0 + da : a0, n0 = Math.ceil(s / w - 0.5), n1 = Math.floor((s + Math.abs(da)) / w - 0.5);
    const ex = bx - ax, ey = by - ay;
    for (let n = n0; n <= n1; n++) {
      const a = (n + 0.5) * w, dx = Math.cos(a), dy = Math.sin(a), den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = (ax * ey - ay * ex) / den;
      if (t <= 1e-6 || t > range) continue;
      const sp = shadowSpan(t, z0, z1, H, zt);
      if (!sp || sp[0] > range) continue;
      const k = ((n % bins) + bins) % bins;
      (out[k] = out[k] || []).push(sp[0], sp[1]);
      any = true;
    }
  }
  if (!any) return null;
  return (dx, dy, d) => {
    let k = Math.floor(Math.atan2(dy, dx) / w);
    if (k < 0) k += bins;
    const l = out[k >= bins ? 0 : k];
    if (!l) return false;
    for (let i = 0; i < l.length; i += 2) if (d > l[i] && d < l[i + 1]) return true;
    return false;
  };
}

/** İki nokta arasında (yükseklikleriyle) tam ya da kısmi bir engel var mı? */
export function sightBlocked(ax, ay, az, bx, by, bz, segs) {
  const d1x = bx - ax, d1y = by - ay;
  const hit = (S, k, st) => {
    const x1 = S[k], y1 = S[k + 1], d2x = S[k + 2] - x1, d2y = S[k + 3] - y1;
    const den = d1x * d2y - d1y * d2x;
    if (Math.abs(den) < 1e-12) return false;
    const t = ((x1 - ax) * d2y - (y1 - ay) * d2x) / den, u = ((x1 - ax) * d1y - (y1 - ay) * d1x) / den;
    if (t <= 1e-6 || t >= 1 - 1e-6 || u < 0 || u > 1) return false;
    if (st === 4) return true;
    const z = az + (bz - az) * t;
    return z > S[k + 4] && z < S[k + 5];
  };
  for (let k = 0; k < segs.length; k += 4) if (hit(segs, k, 4)) return true;
  const low = segs.low;
  if (low) for (let k = 0; k < low.length; k += 6) if (hit(low, k, 6)) return true;
  return false;
}

/** Kamera (x, y, z) noktasını görüyor mu: menzil + görüntü çerçevesi + engeller. Bütün kararların ortak kuralı. */
export function seesPoint(cam, m, x, y, z, segs) {
  const dx = x - cam.x, dy = y - cam.y;
  if (Math.hypot(dx, dy) > m.range) return false;
  return inFrame(cam, m, dx, dy, z - cam.height) && !(segs && sightBlocked(cam.x, cam.y, cam.height, x, y, z, segs));
}

/** Seçili kameranın targetH düzleminde gördüğü alanın sınırı (3B'de çizmek için). */
export function footprint(cam, m, segs, targetH) {
  const A = maxAzimuth(cam, m), full = A >= 180;
  const N = Math.max(24, Math.ceil(A * 2));
  const poly = visibilityPolygon(cam.x, cam.y, cam.yaw, full ? 360 : 2 * A, m.range, segs, { stepDeg: 0.5, endpoints: false });
  void N;
  const far = [], near = [];
  for (const [x, y] of poly) {
    const dx = x - cam.x, dy = y - cam.y, t = Math.hypot(dx, dy);
    if (t < 1e-6) continue;
    const r = rangeAt(cam, m, Math.atan2(dy, dx) / DEG - cam.yaw, targetH);
    if (!r || r[0] >= t) continue;
    const e = Math.min(t, r[1]);
    far.push([cam.x + (dx / t) * e, cam.y + (dy / t) * e]);
    near.push([cam.x + (dx / t) * r[0], cam.y + (dy / t) * r[0]]);
  }
  if (!far.length) return [];
  return near.some(([x, y]) => Math.hypot(x - cam.x, y - cam.y) > 0.02) ? [...far, ...near.reverse()] : full ? far : [[cam.x, cam.y], ...far];
}
