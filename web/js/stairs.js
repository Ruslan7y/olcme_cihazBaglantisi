// Merdivenler: gerçek ölçülü düz ve U (dönüşlü) merdiven. Bir kattan üsttekine çıkar; üst döşemede boşluk açar.
// Merdiven {id, x, y (ayak izinin merkezi), rot (0/90/180/270), shape: 'U'|'duz', width}. H: kattan kata yükseklik.
// Yerel eksen: u sağa (0..W), v çıkış yönüne (0..D). Giriş v = 0'dadır.

export const RISE = 0.175, RUN = 0.28; // hedef rıht / basamak (m); 2r + b = 63 cm (konfor kuralı)

export function stairSpec(st, H) {
  const fw = Math.max(0.7, +st.width || 1.0);
  const n = Math.max(3, Math.round(H / RISE)), rise = H / n;
  if (st.shape === 'duz') {
    const D = (n - 1) * RUN;
    return { shape: 'duz', n, rise, run: RUN, fw, W: fw, D };
  }
  const n1 = Math.ceil(n / 2), n2 = n - n1, L1 = (n1 - 1) * RUN;
  return { shape: 'U', n, rise, run: RUN, fw, W: 2 * fw + 0.1, D: L1 + fw, n1, n2, L1, exitV: L1 - (n2 - 1) * RUN };
}

const cs = (rot) => { const a = ((((+rot || 0) % 360) + 360) % 360) * Math.PI / 180; return [Math.round(Math.cos(a)), Math.round(Math.sin(a))]; };

export function toWorld(st, sp, u, v) {
  const [c, s] = cs(st.rot), a = u - sp.W / 2, b = v - sp.D / 2;
  return [st.x + a * c - b * s, st.y + a * s + b * c];
}
export function toLocal(st, sp, x, y) {
  const [c, s] = cs(st.rot), a = x - st.x, b = y - st.y;
  return [a * c + b * s + sp.W / 2, -a * s + b * c + sp.D / 2];
}

/** Basamaklar: yerel dikdörtgen + üst kot. */
export function stairSteps(sp) {
  const out = [];
  if (sp.shape === 'duz') {
    for (let i = 1; i < sp.n; i++) out.push({ u0: 0, u1: sp.W, v0: (i - 1) * sp.run, v1: i * sp.run, z: i * sp.rise });
    return out;
  }
  for (let i = 1; i < sp.n1; i++) out.push({ u0: sp.fw + 0.1, u1: sp.W, v0: (i - 1) * sp.run, v1: i * sp.run, z: i * sp.rise });
  out.push({ u0: 0, u1: sp.W, v0: sp.L1, v1: sp.D, z: sp.n1 * sp.rise, landing: true });
  for (let k = 1; k < sp.n2; k++) out.push({ u0: 0, u1: sp.fw, v0: sp.L1 - k * sp.run, v1: sp.L1 - (k - 1) * sp.run, z: (sp.n1 + k) * sp.rise });
  return out;
}

/** Yürürken ayağın bastığı kot; ayak izi dışındaysa null. */
export function stairHeight(st, H, x, y) {
  const sp = stairSpec(st, H), [u, v] = toLocal(st, sp, x, y);
  if (u < 0 || v < 0 || u > sp.W || v > sp.D) return null;
  const ramp = (t, a, b) => a + (b - a) * Math.max(0, Math.min(1, t));
  if (sp.shape === 'duz') return ramp(v / sp.D, sp.rise, H - sp.rise);
  if (v >= sp.L1) return sp.n1 * sp.rise;
  if (u > sp.fw + 0.05) return ramp(v / sp.L1, sp.rise, sp.n1 * sp.rise);
  if (v < sp.exitV) return H;
  return ramp((sp.L1 - v) / Math.max(0.01, sp.L1 - sp.exitV), sp.n1 * sp.rise, H - sp.rise);
}

const rectW = (st, sp, u0, v0, u1, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => toWorld(st, sp, u, v));
export function stairPoly(st, H) { const sp = stairSpec(st, H); return rectW(st, sp, 0, 0, sp.W, sp.D); }

/** Üst kat döşemesindeki boşluk: baş yüksekliği (2 m) gereken bölüm. */
export function stairHole(st, H) {
  const sp = stairSpec(st, H);
  if (sp.shape === 'duz') return rectW(st, sp, 0, Math.max(0, (Math.floor((H - 0.25 - 2.05) / sp.rise)) * sp.run), sp.W, sp.D);
  return rectW(st, sp, 0, 0, sp.W, sp.D);
}

/** Geçilemeyen kenarlar (duvar yanı, korkuluk): [x1, y1, x2, y2, alt kot, üst kot] – alt kata göre. */
export function stairBarriers(st, H) {
  const sp = stairSpec(st, H), out = [];
  const add = (u0, v0, u1, v1, lo, hi) => { const [a, b] = toWorld(st, sp, u0, v0), [c, d] = toWorld(st, sp, u1, v1); out.push([a, b, c, d, lo, hi]); };
  if (sp.shape === 'duz') {
    const open = Math.max(0, (Math.floor((H - 0.25 - 2.05) / sp.rise)) * sp.run);
    add(0, 0, 0, sp.D, -0.2, H - 0.4); add(sp.W, 0, sp.W, sp.D, -0.2, H - 0.4);
    add(0, open, 0, sp.D, H - 0.4, H + 1); add(sp.W, open, sp.W, sp.D, H - 0.4, H + 1);
    add(0, sp.D, sp.W, sp.D, -0.2, H - 0.6);
    add(0, open, sp.W, open, H - 0.3, H + 1);
    return out;
  }
  add(0, 0, 0, sp.D, -0.2, H + 1); add(sp.W, 0, sp.W, sp.D, -0.2, H + 1); add(0, sp.D, sp.W, sp.D, -0.2, H + 1);
  add(sp.fw + 0.05, 0, sp.fw + 0.05, sp.L1, -0.2, H + 1);
  add(0, sp.exitV, sp.fw, sp.exitV, -0.2, H - 0.6);
  add(sp.fw, 0, sp.W, 0, H * 0.5, H + 1);
  return out;
}

/** Eski sürümde / fotoğrafta bulunan dikdörtgen merdiveni yeni biçime çevirir. */
export function fromRect(s, id) {
  const rot = { up: 0, left: 90, down: 180, right: 270 }[s.dir] ?? 0;
  const across = rot % 180 ? s.d : s.w;
  return { id, x: s.x + s.w / 2, y: s.y + s.d / 2, rot, shape: across > 1.7 ? 'U' : 'duz', width: across > 1.7 ? Math.max(0.7, (across - 0.1) / 2) : Math.max(0.7, across) };
}
