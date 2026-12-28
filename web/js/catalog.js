// Kamera modeli kataloğu (kategori + tip). Değerler Hikvision veri sayfalarından alınmıştır (ref alanı);
// kullanıcı düzenleyebilir.
// hfov/vfov: yatay/dikey görüş açısı (°), resW/resH: çözünürlük, range: menzil (m), bitrate: H.265 kayıt (Mbps).
// dori: üreticinin EN 62676-4 DORI mesafeleri [Algılama, Gözlem, Tanıma, Tanımlama] (m, görüntü merkezi).
//   Verilmişse piksel yoğunluğu bu değerlerden kalibre edilir (geniş açılı lenslerin merkez çözünürlüğü,
//   açıdan hesaplanandan ~%30 yüksektir). Verilmemişse yatay açı ve çözünürlükten hesaplanır.
// price: tahmini birim fiyat (₺) – optimizasyon için; kendi fiyatlarınızı girin.
// poeW: veri sayfasındaki en yüksek PoE tüketimi (W), poe: 'af' (802.3af) | 'at' (802.3at, PoE+) | null (Wi-Fi/adaptör)
// ir: gece aydınlatma menzili (m), light: 'ir' | 'white' (ColorVu beyaz ışık)
// category: ev | dis | depo     type: dome | bullet | turret | fisheye | ptz | cube
import { call } from './bridge.js';
export { focalPx } from './geometry.js';

export const SPEC_VER = 3;

export const DEFAULT_CATALOG = [
  // Ev / iç mekân
  { id: 'cube-2mp-wifi', category: 'ev', type: 'cube', name: 'Küp kamera 2MP (Wi-Fi)', resW: 1920, resH: 1080, hfov: 110, vfov: 58, range: 10, bitrate: 1, price: 1500, ref: '', poeW: 0, poe: null, ir: 10, light: 'ir', wifi: true },
  { id: 'dome-2mp-28', category: 'ev', type: 'dome', name: 'Dome 2MP 2.8 mm', resW: 1920, resH: 1080, hfov: 107, vfov: 57, range: 30, bitrate: 2, price: 2200, dori: [44, 17, 9, 4], ref: 'Hikvision DS-2CD2123G2-I (2.8 mm)', poeW: 7.5, poe: 'af', ir: 30, light: 'ir' },
  { id: 'turret-4mp-28', category: 'ev', type: 'turret', name: 'Turret 4MP 2.8 mm', resW: 2688, resH: 1520, hfov: 103, vfov: 55, range: 30, bitrate: 3, price: 3200, dori: [67, 26, 13, 6], ref: 'Hikvision 4MP G2 2.8 mm (DS-2CD2343G2 sınıfı)', poeW: 6.5, poe: 'af', ir: 30, light: 'ir' },
  { id: 'fish-5mp-360', category: 'ev', type: 'fisheye', name: 'Balıkgözü 5MP 360° (salon)', resW: 2560, resH: 1920, hfov: 360, vfov: 180, range: 8, bitrate: 3, price: 7500, dori: [21, 8, 4, 2], ref: 'Hikvision DS-2CD2955G0-ISU (1.05 mm)', poeW: 7.5, poe: 'af', ir: 8, light: 'ir' },
  // Dış mekân
  { id: 'bullet-4mp-28', category: 'dis', type: 'bullet', name: 'Bullet 4MP 2.8 mm (IR 60 m)', resW: 2688, resH: 1520, hfov: 103, vfov: 55, range: 60, bitrate: 3, price: 3300, dori: [67, 26, 13, 6], ref: 'Hikvision DS-2CD2T43G2-2I (2.8 mm)', poeW: 9.5, poe: 'af', ir: 60, light: 'ir' },
  { id: 'bullet-4mp-6', category: 'dis', type: 'bullet', name: 'Bullet 4MP 6 mm (IR 60 m)', resW: 2688, resH: 1520, hfov: 52, vfov: 28, range: 60, bitrate: 3, price: 3500, dori: [120, 47, 24, 12], ref: 'Hikvision DS-2CD2T43G2-2I (6 mm)', poeW: 9.5, poe: 'af', ir: 60, light: 'ir' },
  { id: 'bullet-8mp-28', category: 'dis', type: 'bullet', name: 'Bullet 8MP (4K) 2.8 mm', resW: 3840, resH: 2160, hfov: 102, vfov: 52, range: 40, bitrate: 6, price: 6500, dori: [96, 38, 19, 10], ref: 'Hikvision DS-2CD2087G2-LU (2.8 mm)', poeW: 8.5, poe: 'af', ir: 40, light: 'white' },
  { id: 'vari-4mp-12', category: 'dis', type: 'bullet', name: 'Varifokal 4MP 2.8–12 mm (tele uç)', resW: 2688, resH: 1520, hfov: 29, vfov: 16, range: 60, bitrate: 3, price: 7000, dori: [200, 79, 40, 20], ref: 'Hikvision DS-2CD2643G2-IZS / 2743G2-IZS (12 mm)', poeW: 15, poe: 'at', ir: 60, light: 'ir' },
  { id: 'ptz-4mp-25x', category: 'dis', type: 'ptz', name: 'PTZ 4MP 25x (geniş uç)', resW: 2560, resH: 1440, hfov: 55, vfov: 33, range: 100, bitrate: 4, price: 22000, ref: 'Hikvision DS-2DE4A425IW-DE (4.8 mm)', poeW: 18, poe: 'at', ir: 50, light: 'ir' },
  // Depo / işyeri
  { id: 'dome-4mp-28', category: 'depo', type: 'dome', name: 'Dome 4MP 2.8 mm', resW: 2688, resH: 1520, hfov: 103, vfov: 55, range: 30, bitrate: 3, price: 3200, dori: [67, 26, 13, 6], ref: 'Hikvision DS-2CD2143G2-I (2.8 mm)', poeW: 6.5, poe: 'af', ir: 30, light: 'ir' },
  { id: 'dome-4mp-4', category: 'depo', type: 'dome', name: 'Dome 4MP 4 mm', resW: 2688, resH: 1520, hfov: 84, vfov: 45, range: 30, bitrate: 3, price: 3200, dori: [80, 31, 16, 8], ref: 'Hikvision DS-2CD2143G2-I (4 mm)', poeW: 6.5, poe: 'af', ir: 30, light: 'ir' },
  { id: 'bullet-4mp-4-kor', category: 'depo', type: 'bullet', name: 'Bullet 4MP 4 mm koridor modu (raf arası)', resW: 1520, resH: 2688, hfov: 45, vfov: 84, range: 60, bitrate: 3, price: 3400, dori: [80, 31, 16, 8], ref: 'Hikvision DS-2CD2T43G2-2I (4 mm, 9:16 koridor)', poeW: 9.5, poe: 'af', ir: 60, light: 'ir' },
  { id: 'fish-12mp-360', category: 'depo', type: 'fisheye', name: 'Balıkgözü 12MP 360°', resW: 4000, resH: 3072, hfov: 360, vfov: 180, range: 12, bitrate: 6, price: 18000, ref: '', poeW: 12.95, poe: 'af', ir: 10, light: 'ir' },
];

const LEGACY_TYPE = { dome: 'dome', bullet: 'bullet', fisheye: 'fisheye', ptz: 'ptz', cube: 'cube', turret: 'turret' };

/** Eski sürüm katalog kayıtlarına kategori ve tip ekler. */
function migrate(m) {
  const d = DEFAULT_CATALOG.find((x) => x.id === m.id);
  // eski sürümün tahmini değerlerini veri sayfası değerleriyle değiştir
  if (d && (m.specVer || 0) < SPEC_VER) m = { ...m, ...d, name: m.name || d.name };
  if (m.price === undefined) m = { ...m, price: d?.price ?? 3000 };
  m = { ...m, specVer: SPEC_VER };
  const type = LEGACY_TYPE[String(m.type || '').toLowerCase()] || d?.type || (m.hfov >= 359.9 ? 'fisheye' : 'dome');
  return { ...m, type, category: m.category || d?.category || 'depo' };
}

let deleted = new Set(); // kullanıcının sildiği varsayılan modeller
let catalog = DEFAULT_CATALOG.map((m) => ({ ...m }));

export function getCatalog() { return catalog; }
export function getModel(id) { return catalog.find((m) => m.id === id) || catalog.find((m) => m.id === 'dome-4mp-28') || catalog[0]; }
export function defaultTilt(m) { return m.hfov >= 359.9 ? 90 : m.type === 'bullet' ? 15 : m.type === 'ptz' ? 10 : 25; }

export async function loadCatalog() {
  try {
    const saved = await call('load_catalog');
    if (Array.isArray(saved) && saved.length) {
      catalog = saved.filter((m) => m.id !== '__deleted').map(migrate);
      // yeni sürümde eklenen varsayılan modelleri de ekle (kullanıcının sildikleri hariç)
      const gone = saved.find((m) => m.id === '__deleted')?.ids || [];
      deleted = new Set(gone);
      for (const d of DEFAULT_CATALOG) if (!deleted.has(d.id) && !catalog.some((c) => c.id === d.id)) catalog.push({ ...d });
    }
  } catch { /* varsayılan katalog kalır */ }
  return catalog;
}

export async function saveCatalog() {
  try { await call('save_catalog', deleted.size ? [...catalog, { id: '__deleted', ids: [...deleted] }] : catalog); } catch { /* yok say */ }
}

export function upsertModel(m) {
  deleted.delete(m.id);
  const i = catalog.findIndex((x) => x.id === m.id);
  if (i >= 0) catalog[i] = migrate(m); else catalog.push(migrate(m));
  return saveCatalog();
}

export function removeModel(id) {
  if (catalog.length <= 1) return Promise.resolve();
  catalog = catalog.filter((m) => m.id !== id);
  if (DEFAULT_CATALOG.some((d) => d.id === id)) deleted.add(id);
  return saveCatalog();
}

/** Projeden gelen modelleri (katalogda yoksa) kataloğa ekler. */
export function mergeModels(models) {
  for (const m of models || []) if (!catalog.some((c) => c.id === m.id)) catalog.push(migrate(m));
}
