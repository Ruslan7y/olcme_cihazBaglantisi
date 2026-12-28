// Plaka okuma (ANPR / LPR) noktaları.
//
// Hikvision ANPR kurulum kılavuzlarına göre:
// - Plaka genişliği görüntüde yeterli piksel olmalı (2MP: 100–200 px, 4MP: 135–270 px). Burada en az
//   130 px alınır; 52 cm'lik Türk/AB plakası için bu 250 px/m'ye denk gelir (EN 62676-4 Teşhis seviyesi).
// - Kameranın plakaya bakış doğrusu ile aracın hareket yönü arasındaki yatay açı 30°'yi geçmemeli.
// - Dikey (eğim) açısı 30°'yi geçmemeli.
// - Gece okuma için plaka, kameranın IR menzili içinde olmalı.
import { decisionFocal, imageAngles, sightBlocked, DEG } from './geometry.js';

export const PLATE_W = 0.52;      // m (TR / AB plakası)
export const PLATE_PX = 130;      // plaka genişliği boyunca en az piksel
export const PLATE_PPM = PLATE_PX / PLATE_W; // 250 px/m
export const MAX_H = 30, MAX_V = 30;
export const PLATE_Z = 0.5;       // plaka yüksekliği (m)

const angDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/** Bir kameranın bir plaka noktasını okuyup okuyamayacağı ve nedenleri. */
export function checkPlate(cam, m, p, segs, { night = false } = {}) {
  const dx = p.x - cam.x, dy = p.y - cam.y, d = Math.hypot(dx, dy);
  const res = { camId: cam.id, ok: false, d, px: 0, hAng: 0, vAng: 0, why: [] };
  if (d < 0.5) { res.why.push('çok yakın'); return res; }
  const hh = Math.max(0, cam.height - PLATE_Z);
  const slant = Math.hypot(d, hh);
  res.px = (decisionFocal(m) / slant) * PLATE_W;
  res.vAng = Math.atan2(hh, d) / DEG;
  // araç önü ya da arkası: kameradan plakaya doğrultu ile hareket ekseni arasındaki açı
  const bearing = Math.atan2(-dy, -dx) / DEG; // plakadan kameraya
  res.hAng = Math.min(angDiff(bearing, p.dir), angDiff(bearing, p.dir + 180));
  const fish = m.hfov >= 359.9;
  if (!fish) {
    const a = imageAngles(cam, dx, dy, PLATE_Z - cam.height);
    if (Math.abs(a.h) > m.hfov / 2) res.why.push('görüş alanı dışında');
    if (Math.abs(a.v) > m.vfov / 2) res.why.push('dikey görüş dışında');
  }
  if (res.px < PLATE_PX) res.why.push(`plaka ${Math.round(res.px)} px (en az ${PLATE_PX})`);
  if (res.hAng > MAX_H) res.why.push(`yatay açı ${Math.round(res.hAng)}° (en çok ${MAX_H}°)`);
  if (res.vAng > MAX_V) res.why.push(`dikey açı ${Math.round(res.vAng)}° (en çok ${MAX_V}°)`);
  if (d > m.range) res.why.push('menzil dışında');
  if (night && m.ir && d > m.ir) res.why.push(`gece IR menzili ${m.ir} m`);
  if (segs && sightBlocked(cam.x, cam.y, cam.height, p.x, p.y, PLATE_Z, segs)) res.why.push('duvar arkasında');
  res.ok = res.why.length === 0;
  return res;
}

/** Tüm kameralara göre plaka noktalarının durumu. */
export function evalPlates(plates, cameras, getModel, segs, opts) {
  return plates.map((p) => {
    const checks = cameras.map((c) => checkPlate(c, getModel(c.modelId), p, segs, opts));
    const okCam = checks.find((r) => r.ok);
    const best = okCam || checks.sort((a, b) => b.px - a.px)[0] || null;
    return { ...p, ok: !!okCam, best };
  });
}

/**
 * Okunamayan plaka noktası için en ucuz kamera önerisi: aracın önünde ve arkasında, hareket eksenine
 * ±30° içinde, eğim ≤30° olacak uzaklıkta direk/duvar konumları; plakaya doğrultulmuş yön ve eğim.
 * okAt(x, y): konum kullanılabilir mi (duvar içi değil). cost(m, x, y): kamera + kablo maliyeti.
 */
export function solvePlate(p, models, segs, { mountH = 3.5, okAt = () => true, cost = (m) => +m.price || 0, night = false } = {}) {
  let best = null;
  const hh = Math.max(0.5, mountH - PLATE_Z);
  const dMinV = hh / Math.tan(MAX_V * DEG) + 0.2;
  for (const m of models) {
    if (m.hfov >= 359.9) continue;
    const sMax = (decisionFocal(m) * PLATE_W) / PLATE_PX;
    const dMaxPx = sMax > hh ? Math.sqrt(sMax * sMax - hh * hh) : 0;
    const dMax = Math.min(dMaxPx, m.range, night && m.ir ? m.ir : Infinity, 40);
    if (dMax < dMinV) continue;
    for (const side of [0, 180]) {
      for (let a = -25; a <= 25; a += 5) {
        const ang = (p.dir + side + a) * DEG;
        for (let d = dMinV; d <= dMax; d += 0.5) {
          const x = p.x + Math.cos(ang) * d, y = p.y + Math.sin(ang) * d;
          if (!okAt(x, y)) continue;
          const yaw = (Math.atan2(p.y - y, p.x - x) / DEG + 360) % 360;
          const tilt = Math.round(Math.atan2(hh, d) / DEG);
          const cam = { id: 'tmp', x, y, height: mountH, yaw, tilt };
          if (!checkPlate(cam, m, p, segs, { night }).ok) continue;
          const c = cost(m, x, y) + Math.abs(a) * 2; // eşit maliyette eksene yakın olan
          if (!best || c < best.cost) best = { cost: c, cam: { x: +x.toFixed(2), y: +y.toFixed(2), height: mountH, yaw: Math.round(yaw), tilt, modelId: m.id } };
          break; // bu doğrultuda en yakın geçerli uzaklık yeterli
        }
      }
    }
  }
  return best?.cam || null;
}
