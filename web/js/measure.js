// Ölçüm cihazı merkezi: tüm kaynaklardan gelen ölçüler (metre) tek bir olay akışına düşer.
//  1) Elle giriş           - her cihazda çalışır
//  2) Klavye modu (HID)    - ölçüyü klavye gibi yazan lazer metreler (iPad dahil her yerde)
//  3) Masaüstü Bluetooth   - Python + bleak (Windows exe)
//  4) Web Bluetooth        - Chrome/Edge (Android, Windows, macOS) web sürümü
// Bilinen profiller: Leica DISTO, Bosch GLM/PLR. Diğerleri: metin ayrıştırma + öğrenme modu.
import { call, isDesktop } from './bridge.js';
import { h, toast, fmt, esc } from './ui.js';

export const LEICA_SERVICE = '3ab10100-f831-4395-b29d-570977d5bf94';
const LEICA_DISTANCE = '3ab10101-f831-4395-b29d-570977d5bf94';
export const BOSCH_SERVICE = '02a6c0d0-0451-4000-b000-fb3210111989';
export const BOSCH_CHAR = '02a6c0d1-0451-4000-b000-fb3210111989';
// Web Bluetooth yalnızca önceden bildirilen servislere erişebilir: yaygın seri/veri servisleri
const GENERIC_SERVICES = [
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART
  '0000ffe0-0000-1000-8000-00805f9b34fb', '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ffb0-0000-1000-8000-00805f9b34fb', '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb', '0000fee7-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip seri
  '0000180a-0000-1000-8000-00805f9b34fb',
];
const UNIT_M = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254, inch: 0.0254, '"': 0.0254, ft: 0.3048 };
const MIN_M = 0.005, MAX_M = 500;
const ok = (v) => v !== null && v !== undefined && Number.isFinite(v) && v >= MIN_M && v <= MAX_M;

/** Metin ölçüyü metreye çevirir: "3.45", "3,45", "345 cm", "11' 4 1/2\"", "59 9/16\"" ... */
export function parseMeasurement(text, defaultUnit = 'm') {
  if (text === null || text === undefined) return null;
  let s = String(text).replace(/[’′]/g, "'").replace(/[”″]/g, '"').replace(/[\x00\r\n\t;]/g, ' ').trim();
  if (!s) return null;
  // "1.234,56" / "1,234.56": sondaki ondalık ayracıdır
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else s = s.replace(',', '.');
  let m = s.match(/^(\d+(?:\.\d+)?)\s*'\s*(?:(\d+(?:\.\d+)?)?(?:\s*(\d+)\s*\/\s*(\d+))?\s*"?)?$/);
  if (m && s.includes("'")) {
    let inch = parseFloat(m[2] || 0);
    if (m[3]) inch += parseFloat(m[3]) / parseFloat(m[4]);
    const v = parseFloat(m[1]) * 0.3048 + inch * 0.0254;
    return ok(v) ? v : null;
  }
  m = s.match(/^(\d+(?:\.\d+)?)?(?:\s*(\d+)\s*\/\s*(\d+))?\s*("|in|inch)$/i);
  if (m && (m[1] || m[2])) {
    const v = (parseFloat(m[1] || 0) + (m[2] ? parseFloat(m[2]) / parseFloat(m[3]) : 0)) * 0.0254;
    return ok(v) ? v : null;
  }
  m = s.match(/(-?\d+(?:\.\d+)?)\s*(mm|cm|m|ft|inch|in)?\b/i);
  if (!m) return null;
  const v = parseFloat(m[1]) * (UNIT_M[(m[2] || defaultUnit || 'm').toLowerCase()] ?? 1);
  return ok(v) ? v : null;
}

// ---------------------------------------------------------------- ikili veri çözümleme (web)
const TYPES = {
  f32le: [4, (d, o) => d.getFloat32(o, true)], f32be: [4, (d, o) => d.getFloat32(o, false)],
  u16le: [2, (d, o) => d.getUint16(o, true)], u16be: [2, (d, o) => d.getUint16(o, false)],
  u32le: [4, (d, o) => d.getUint32(o, true)], u32be: [4, (d, o) => d.getUint32(o, false)],
  i32le: [4, (d, o) => d.getInt32(o, true)],
};
const SCALES = [1, 0.001, 0.0001, 0.01, 0.00005, 0.0254, 0.3048, 0.1];
const hex = (dv, n) => [...new Uint8Array(dv.buffer, dv.byteOffset, Math.min(n, dv.byteLength))].map((b) => b.toString(16).padStart(2, '0')).join('');

export function decodeAscii(dv) {
  const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
  if ([...bytes].some((b) => b > 126 || (b < 9 && b !== 0))) return null;
  const txt = String.fromCharCode(...bytes);
  return /\d/.test(txt) ? parseMeasurement(txt) : null;
}

export function decodeProfile(profile, uuid, dv) {
  if (profile === 'leica' && uuid === LEICA_DISTANCE && dv.byteLength >= 4) { const v = dv.getFloat32(0, true); return ok(v) ? v : null; }
  if (profile === 'bosch' && dv.byteLength >= 11 && dv.getUint8(0) === 0xc0 && dv.getUint8(1) === 0x55 && dv.getUint8(2) === 0x10) {
    const v = dv.getFloat32(7, true); return ok(v) ? v : null;
  }
  return null;
}

export function decodeWith(dec, uuid, dv) {
  if (dec.char && dec.char !== uuid) return null;
  if (dec.type === 'ascii') return decodeAscii(dv);
  const [size, read] = TYPES[dec.type];
  if (dv.byteLength < dec.offset + size) return null;
  if (dec.prefix && hex(dv, dec.prefix.length / 2) !== dec.prefix) return null;
  const v = read(dv, dec.offset) * dec.scale;
  return ok(v) ? v : null;
}

const LEARN_SAMPLES = 3, LEARN_WINDOW = 5;

/** Bu ölçümü açıklayabilen bütün çözümleyiciler: anahtar -> görülen ilk iki baytlar. */
function learnCandidates(packets, value) {
  const tol = Math.max(0.002, value * 0.001);
  const out = new Map();
  const add = (key, dv) => { if (!out.has(key)) out.set(key, new Set()); out.get(key).add(hex(dv, 2)); };
  for (const { uuid, dv } of packets.slice(-LEARN_WINDOW)) {
    const a = decodeAscii(dv);
    if (a !== null && Math.abs(a - value) <= tol) add([uuid, 'ascii', 0, 1].join('|'), dv);
    for (const [t, [size, read]] of Object.entries(TYPES)) {
      for (let o = 0; o + size <= dv.byteLength; o++) {
        const raw = read(dv, o);
        for (const sc of SCALES) {
          const v = raw * sc;
          if (Number.isFinite(v) && Math.abs(v - value) <= tol) add([uuid, t, o, sc].join('|'), dv);
        }
      }
    }
  }
  return out;
}

/** Öğrenme oturumu: aynı çözümleyici birbirinden farklı 3 ölçümün hepsini açıklamadan kaydedilmez. */
export class Learner {
  constructor() { this.reset(); }
  reset() { this.values = []; this.cands = null; }
  add(packets, value) {
    if (!packets.length) return { error: 'Yeni veri gelmedi. Cihazda bir ölçüm yapıp ekrandaki değeri tekrar girin.' };
    if (this.values.some((v) => Math.abs(value - v) < 0.05)) return { error: 'Bu ölçü öncekine çok yakın. En az 5 cm farklı bir mesafe ölçün.' };
    const fresh = learnCandidates(packets, value);
    if (!fresh.size) return { error: 'Son paketlerde bu değer bulunamadı. Cihazda yeni bir ölçüm yapıp ekrandaki değeri tekrar girin.' };
    let merged = fresh;
    if (this.cands) {
      merged = new Map();
      for (const [k, heads] of this.cands) if (fresh.has(k)) merged.set(k, new Set([...heads, ...fresh.get(k)]));
      if (!merged.size) { this.reset(); return { error: 'Ölçümler aynı formatla açıklanamadı, öğrenme sıfırlandı. Baştan başlayın ya da klavye modunu kullanın.' }; }
    }
    this.values.push(value);
    this.cands = merged;
    if (this.values.length < LEARN_SAMPLES) return { ok: true, done: false, step: this.values.length };
    const rank = (k) => { const [, t, o] = k.split('|'); return (t === 'ascii' ? 0 : 1e6) + (t.startsWith('f32') ? 0 : 1e5) + o * 10 - (TYPES[t]?.[0] || 0); };
    const key = [...merged.keys()].sort((a, b) => rank(a) - rank(b))[0];
    const [char, type, o, sc] = key.split('|');
    const dec = type === 'ascii' ? { char, type, v: 2 } : { char, type, offset: +o, scale: +sc, v: 2 };
    if (type !== 'ascii' && +o >= 2 && merged.get(key).size === 1) dec.prefix = [...merged.get(key)][0];
    this.reset();
    return { ok: true, done: true, decoder: dec };
  }
}

export function guessProfile(name) {
  const n = (name || '').toLowerCase();
  if (/disto|leica/.test(n)) return 'leica';
  if (/glm|plr|bosch|zamo/.test(n)) return 'bosch';
  return 'generic';
}

// ---------------------------------------------------------------- merkez
export const hub = {
  unit: localStorage.getItem('kys_unit') || 'm',
  listeners: new Set(),
  last: null,
  status: { state: 'none', device: null, message: '' },
  statusListeners: new Set(),
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  onStatus(fn) { this.statusListeners.add(fn); return () => this.statusListeners.delete(fn); },
  emit(value, source = 'manual') {
    if (!ok(value)) return false;
    this.last = { value, source, at: Date.now() };
    for (const fn of this.listeners) fn(value, source);
    return true;
  },
  setStatus(st) {
    this.status = { ...this.status, ...st };
    for (const fn of this.statusListeners) fn(this.status);
    if (st.state === 'unknown') toast('Cihazdan gelen veri tanınmadı: "Öğret" ile bir kez öğretin.', 'warn', 5000);
  },
  setUnit(u) { this.unit = u; try { localStorage.setItem('kys_unit', u); } catch { /* yok */ } },
};

// Python (masaüstü) tarafından çağrılır
window.__kysMeasure = (p) => hub.emit(p.value, p.source || 'bluetooth');
window.__kysBleStatus = (st) => hub.setStatus(st);

// ---------------------------------------------------------------- Web Bluetooth
const web = { device: null, profile: 'generic', packets: [], chars: [], learner: new Learner() };

function webDecoders() { try { return JSON.parse(localStorage.getItem('kys_ble_decoders') || '{}'); } catch { return {}; } }

async function webConnect() {
  const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [LEICA_SERVICE, BOSCH_SERVICE, ...GENERIC_SERVICES] });
  web.device = device;
  web.profile = guessProfile(device.name);
  web.packets = [];
  web.learner.reset();
  device.addEventListener('gattserverdisconnected', () => hub.setStatus({ state: 'disconnected', message: 'Bağlantı koptu.' }));
  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();
  let n = 0;
  for (const s of services) {
    if (s.uuid === LEICA_SERVICE) web.profile = 'leica';
    if (s.uuid === BOSCH_SERVICE) web.profile = 'bosch';
    let chars = [];
    try { chars = await s.getCharacteristics(); } catch { continue; }
    for (const c of chars) {
      if (!(c.properties.notify || c.properties.indicate)) continue;
      try {
        await c.startNotifications();
        c.addEventListener('characteristicvaluechanged', (e) => onWebData(c.uuid, e.target.value));
        web.chars.push(c); n++;
      } catch { /* atla */ }
    }
  }
  if (web.profile === 'bosch') {
    try {
      const s = await server.getPrimaryService(BOSCH_SERVICE);
      const c = await s.getCharacteristic(BOSCH_CHAR);
      await c.writeValue(new Uint8Array([0xc0, 0x55, 0x02, 0x01, 0x00, 0x1a]));
    } catch { /* yok say */ }
  }
  if (!n) throw new Error('Cihaz bu tarayıcıya veri kanalı açmadı. Klavye modunu deneyin.');
  hub.setStatus({ state: 'connected', device: device.name || 'Cihaz', message: 'Bağlandı. Cihazda ölçüm yapın.', profile: web.profile, learned: !!webDecoders()[device.name] });
}

function onWebData(uuid, dv) {
  let v = decodeProfile(web.profile, uuid, dv);
  let dec = webDecoders()[web.device?.name];
  if (dec && dec.type !== 'ascii' && dec.v !== 2) dec = null; // eski sürümün tek ölçümle öğrendiği format
  if (v === null && dec) v = decodeWith(dec, uuid, dv);
  if (v === null && web.profile === 'generic') v = decodeAscii(dv);
  if (v !== null) { hub.emit(v, 'bluetooth'); return; }
  web.packets.push({ uuid, dv: new DataView(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength)) });
  if (web.packets.length > 30) web.packets.shift();
  if (web.profile === 'generic' && !dec) hub.setStatus({ state: 'unknown', message: 'Çözülemeyen veri geldi.' });
}

// ---------------------------------------------------------------- ortak eylemler
export async function learn(value) {
  if (isDesktop()) return call('ble_learn', value);
  if (!web.device) return { error: 'Önce bir cihaza bağlanın.' };
  const res = web.learner.add(web.packets, value);
  if (res.error) return res;
  web.packets = [];
  if (!res.done) return res;
  const all = webDecoders(); all[web.device.name] = res.decoder;
  localStorage.setItem('kys_ble_decoders', JSON.stringify(all));
  hub.setStatus({ state: 'connected', learned: true, message: 'Cihaz öğrenildi.' });
  return { ok: true, done: true };
}

export async function disconnect() {
  if (isDesktop()) return call('ble_disconnect');
  try { web.device?.gatt?.disconnect(); } catch { /* yok */ }
  web.device = null;
  hub.setStatus({ state: 'disconnected', device: null, message: 'Bağlantı kapatıldı.' });
  return { ok: true };
}

/** Cihaz bağlama penceresi: masaüstünde tarama listesi, tarayıcıda Web Bluetooth seçici, yoksa klavye modu yardımı. */
export async function deviceDialog() {
  const st = await call('get_status').catch(() => ({}));
  const modal = document.getElementById('modal');
  const card = h('div', { class: 'modal-card wide' });
  const close = () => { modal.hidden = true; modal.innerHTML = ''; };
  const unitSel = h('select', {}, ...[['m', 'metre'], ['cm', 'santimetre'], ['mm', 'milimetre'], ['in', 'inç'], ['ft', 'feet']].map(([v, l]) => h('option', { value: v, selected: hub.unit === v }, l)));
  unitSel.onchange = () => hub.setUnit(unitSel.value);
  const statusLine = h('div', { class: 'small' });
  const showStatus = () => {
    const s = hub.status;
    statusLine.innerHTML = s.state === 'connected' ? `<span class="ok-text">● Bağlı: <b>${esc(s.device || '')}</b> ${s.profileName ? `(${esc(s.profileName)})` : ''}${s.learned ? ' · öğrenildi' : ''}</span>`
      : s.state === 'unknown' ? `<span class="warn-text">● ${esc(s.device || 'Cihaz')} bağlı, veri tanınmadı → aşağıdan öğretin</span>`
        : '<span class="muted">● Bluetooth cihaz bağlı değil</span>';
  };
  showStatus();
  const off = hub.onStatus(showStatus);
  const list = h('div', { class: 'list dev-list' });
  const btRow = h('div', { class: 'row wrap' });
  const ble = st.desktop ? !!st.ble : !!navigator.bluetooth;
  if (st.desktop && st.ble) {
    btRow.append(h('button', {
      class: 'primary',
      onclick: async (e) => {
        e.target.disabled = true; e.target.textContent = 'Taranıyor…';
        const r = await call('ble_scan');
        e.target.disabled = false; e.target.textContent = 'Yeniden tara';
        list.innerHTML = '';
        if (r.error) { list.append(h('div', { class: 'warn-text small' }, r.error)); return; }
        if (!r.devices.length) list.append(h('div', { class: 'muted small' }, 'Cihaz bulunamadı. Lazer metrenin Bluetooth\'unu açın (çoğunda Bluetooth tuşuna basılı tutulur).'));
        for (const d of r.devices) {
          list.append(h('div', { class: 'list-item' }, h('b', {}, d.name), h('span', { class: 'muted small' }, ` ${d.profile !== 'generic' ? `· ${d.profile === 'leica' ? 'Leica' : 'Bosch'} profili` : ''} · ${d.rssi ?? ''} dBm`),
            h('button', {
              class: 'right', onclick: async (ev) => {
                ev.target.textContent = 'Bağlanıyor…';
                const c = await call('ble_connect', d.address, d.name, 'auto');
                ev.target.textContent = 'Bağlan';
                if (c.error) toast(c.error, 'error', 6000); else toast(`${d.name} bağlandı.`, 'ok');
              },
            }, 'Bağlan')));
        }
      },
    }, 'Bluetooth cihazlarını tara'));
  } else if (!st.desktop && navigator.bluetooth) {
    btRow.append(h('button', {
      class: 'primary',
      onclick: async () => { try { await webConnect(); toast('Bağlandı.', 'ok'); } catch (e) { if (e.name !== 'NotFoundError') toast(e.message, 'error', 6000); } },
    }, 'Bluetooth cihazı seç'));
  }
  btRow.append(h('button', { onclick: () => disconnect() }, 'Bağlantıyı kes'));
  const learnIn = h('input', { type: 'text', placeholder: 'örn. 2.345' });
  card.append(
    h('h3', {}, 'Ölçüm cihazı'),
    statusLine,
    h('label', {}, h('span', {}, 'Birimsiz gelen değerlerin birimi (klavye modu / elle giriş)'), unitSel),
    h('h4', {}, '1 · Bluetooth ile bağlan'),
    ble ? h('div', { class: 'muted small' }, 'Leica DISTO ve Bosch GLM/PLR modelleri otomatik tanınır. Diğer markalar bağlanır; ölçü metin olarak geliyorsa doğrudan, değilse bir kez "öğretme" ile çalışır.')
      : h('div', { class: 'warn-text small' }, st.desktop ? 'Bluetooth kütüphanesi bulunamadı.' : 'Bu tarayıcı Bluetooth desteklemiyor (iPhone/iPad Safari gibi). Aşağıdaki klavye modunu kullanın.'),
    btRow, list,
    h('h4', {}, 'Tanınmayan cihaza öğret'),
    h('div', { class: 'muted small' }, 'Cihazda bir ölçüm yapın, ekranında gördüğünüz değeri yazın. Bunu 3 farklı mesafeyle tekrarlayın; program üçünü de doğru okuyan formatı kaydeder.'),
    h('div', { class: 'row' }, learnIn, h('button', {
      onclick: async () => {
        const v = parseMeasurement(learnIn.value, hub.unit);
        if (!v) { toast('Geçerli bir ölçü girin.', 'warn'); return; }
        const r = await learn(v);
        if (r?.error) { toast(r.error, 'error', 6000); return; }
        learnIn.value = '';
        if (r?.done === false) toast(r.step === 1 ? 'Ölçüm 1/3 alındı. Farklı bir mesafe ölçüp değerini yazın.' : 'Ölçüm 2/3 alındı. Son bir farklı mesafe daha ölçün.', 'info', 6000);
        else toast('Cihaz öğrenildi.', 'ok');
      },
    }, 'Öğret')),
    h('h4', {}, '2 · Klavye modu (Bluetooth\'suz bağlantı)'),
    h('div', { class: 'muted small', html: 'Birçok lazer metre "klavye modu / HID" ile bilgisayara, tablete ya da iPad\'e <b>klavye gibi</b> bağlanır ve ölçüyü yazıp Enter\'a basar. Cihazı işletim sisteminin Bluetooth ayarlarından klavye olarak eşleştirin; "Çizerek ölç" ekranında ölçüm kutusu hep odaktadır, ölçüler kendiliğinden duvara düşer.' }),
    h('h4', {}, '3 · Elle giriş'),
    h('div', { class: 'muted small' }, 'Her cihazda çalışır: ölçüyü kutuya yazıp Enter. "3,45", "345 cm", "11\' 4 1/2\\"" biçimleri anlaşılır.'),
    h('div', { class: 'modal-buttons' }, h('button', { class: 'primary', onclick: () => { off(); close(); } }, 'Kapat')),
  );
  modal.innerHTML = '';
  modal.append(card);
  modal.hidden = false;
}

export function formatM(v) { return v === null || v === undefined ? '-' : `${fmt(v, 2)} m`; }
