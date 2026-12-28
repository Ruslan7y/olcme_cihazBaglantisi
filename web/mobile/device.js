// Ölçüm cihazları: Android uygulamasının Bluetooth'u, klavye gibi yazan metreler ve deneme cihazı.
import { hub, parseMeasurement, decodeProfile, decodeWith, decodeAscii, guessProfile, Learner, BOSCH_SERVICE, BOSCH_CHAR, deviceDialog } from '../js/measure.js';
import { h, toast, fmt } from '../js/ui.js';
import { unb64, b64 } from '../js/sync/client.js';
import { sheet, ico, keypad } from './kit.js';

export const native = window.Yerel || null; // Android kabuğu
const S = { found: new Map(), dev: null, profile: 'generic', packets: [], learner: new Learner() };
const decoders = () => { try { return JSON.parse(localStorage.getItem('kys_ble_decoders') || '{}'); } catch { return {}; } };
let refresh = () => {};

window.__ble = (m) => {
  if (typeof m === 'string') m = JSON.parse(m);
  if (m.t === 'found') { S.found.set(m.addr, m); refresh(); }
  else if (m.t === 'scan') { S.scanning = m.on; refresh(); }
  else if (m.t === 'error') { S.busy = false; toast(m.msg, 'warn', 5000); refresh(); }
  else if (m.t === 'connected') {
    S.busy = false; sim.on = false; S.dev = m; S.packets = []; S.learner.reset(); const sv = m.services || []; S.profile = sv.includes(BOSCH_SERVICE) ? 'bosch' : guessProfile(m.name);
    if (S.profile === 'bosch') native.bleWrite(BOSCH_SERVICE, BOSCH_CHAR, b64(new Uint8Array([0xc0, 0x55, 0x02, 0x01, 0x00, 0x1a])));
    hub.setStatus({ state: 'connected', device: m.name || 'Ölçüm cihazı' }); toast(`${m.name || 'Cihaz'} bağlandı`, 'ok'); refresh();
  } else if (m.t === 'disconnected') { S.busy = false; if (S.dev) toast('Ölçüm cihazının bağlantısı koptu', 'warn'); S.dev = null; hub.setStatus({ state: 'none', device: null }); refresh(); }
  else if (m.t === 'data') {
    const u = unb64(m.b), dv = new DataView(u.buffer), dec = decoders()[S.dev?.name]; let v = decodeProfile(S.profile, m.uuid, dv);
    if (v === null && dec) v = decodeWith(dec, m.uuid, dv); if (v === null && S.profile === 'generic') v = decodeAscii(dv);
    if (v !== null) { hub.emit(v, 'bluetooth'); return; }
    S.packets.push({ uuid: m.uuid, dv }); if (S.packets.length > 30) S.packets.shift();
    if (S.profile === 'generic' && !dec && hub.status.state !== 'unknown') { hub.setStatus({ state: 'unknown' }); refresh(); }
  }
};

/** Deneme cihazı: ilk değeri kullanıcı verir, sonraki okumalar çizimin oranına ve küçük bir sapmaya göre üretilir. Gerçek ölçü değildir. */
export const sim = {
  on: false, base: 4.2, first: true, expect: null, // expect(): {v, sure} seçili duvarın çizimden beklenen boyu
  start(v) { if (S.dev) native?.bleClose(); this.on = true; this.base = v; this.first = true; hub.setStatus({ state: 'connected', device: 'Deneme cihazı', sim: true }); },
  stop() { this.on = false; hub.setStatus({ state: 'none', device: null, sim: false }); },
  read() {
    const r = () => (Math.random() + Math.random() + Math.random()) / 1.5 - 1, e = this.expect?.(); let v;
    if (this.first || !e?.v) v = this.base * (1 + (this.first ? 0 : r() * 0.04)) + r() * 0.002; else v = e.v * (1 + (e.sure ? 0 : r() * 0.02)) + r() * 0.002;
    this.first = false; v = Math.max(0.05, Math.round(v * 1000) / 1000); hub.emit(v, 'deneme'); return v;
  },
};
export const SRC = { bluetooth: 'cihazdan', klavye: 'cihazdan', manual: 'elle yazıldı', elle: 'elle yazıldı', deneme: 'deneme ölçüsü', pc: 'bilgisayardan', onay: 'onaylandı', foto: 'fotoğraftan' };

/** Ölçü girişi: cihaz varsa "ölç" düğmesi ya da bekleme yazısı, istenirse sayı tuşları. */
let keysOpen = false;
export function measureInput(app, redraw) {
  const dev = app.device(), pad = () => keypad((v) => hub.emit(v, 'manual')); if (!sim.on && !dev) return pad();
  const tg = h('button', { onclick: () => { keysOpen = !keysOpen; redraw(); } }, keysOpen ? 'Tuşları gizle' : 'Elle yaz');
  return h('div', { class: 'stack tight' }, h('div', { class: 'row' }, sim.on ? h('button', { class: 'shot', onclick: () => sim.read() }, ico('line'), 'Ölç', h('small', {}, 'deneme')) : h('div', { class: 'wait' }, `${hub.status.device}: ölçüm bekleniyor`), tg), keysOpen ? pad() : null);
}

// Klavye gibi yazan metreler: rakamlar toplanır, Enter gelince ölçü sayılır
let buf = '', bt;
document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || !document.getElementById('modal').hidden) return;
  if (/^[0-9.,'"/ a-z]$/i.test(e.key)) { buf += e.key; clearTimeout(bt); bt = setTimeout(() => { buf = ''; }, 1500); }
  else if ((e.key === 'Enter' || e.key === 'Tab') && buf) { e.preventDefault(); const v = parseMeasurement(buf, hub.unit); buf = ''; if (v) hub.emit(v, 'klavye'); }
}, true);
hub.on((v, src) => { if (src !== 'manual') navigator.vibrate?.(35); });

export function openDevices() {
  sheet((close) => {
    const box = h('div', { class: 'stack' });
    const draw = () => {
      const inp = h('input', { inputmode: 'decimal', value: fmt(sim.base, 2), 'aria-label': 'İlk ölçü' }), learnIn = h('input', { inputmode: 'decimal', placeholder: 'Ekrandaki değer, m' });
      box.replaceChildren(...[
        h('h2', {}, 'Ölçüm cihazı'),
        S.dev ? h('div', { class: 'card ok' }, h('b', {}, S.dev.name || 'Cihaz'), h('span', {}, hub.status.state === 'unknown' ? 'Bağlı, verisi tanınmadı' : 'Bağlı. Cihazda ölçüm yapın.'), h('button', { onclick: () => native.bleClose() }, 'Ayır')) : null,
        S.dev && hub.status.state === 'unknown' ? h('div', { class: 'card' }, h('b', {}, 'Cihazı öğret'), h('span', {}, `Bir ölçüm yapın, cihazın ekranındaki değeri yazın. Üç farklı mesafeyle tekrarlayın. (${S.learner.values.length}/3)`), h('div', { class: 'row' }, learnIn, h('button', { class: 'pri', onclick: () => { const v = parseMeasurement(learnIn.value, 'm'); if (!v) return toast('Değer anlaşılamadı', 'warn'); const r = S.learner.add(S.packets, v); if (r.error) return toast(r.error, 'warn', 6000); S.packets = []; if (r.done) { localStorage.setItem('kys_ble_decoders', JSON.stringify({ ...decoders(), [S.dev.name]: r.decoder })); hub.setStatus({ state: 'connected' }); toast('Cihaz öğrenildi', 'ok'); } draw(); } }, 'Ekle'))) : null,
        native ? h('div', { class: 'card' }, h('b', {}, 'Bluetooth metre'), h('span', {}, 'Metrenin Bluetooth düğmesini açın, sonra arayın.'),
          h('button', { class: 'pri', disabled: S.scanning, onclick: () => { S.found.clear(); native.bleScan(); } }, S.scanning ? 'Aranıyor…' : 'Cihaz ara'),
          ...[...S.found.values()].sort((a, b) => b.rssi - a.rssi).map((d) => h('button', { class: 'item', onclick: () => { S.busy = true; native.bleConnect(d.addr); toast('Bağlanıyor…'); } }, ico('bt'), h('span', {}, d.name), h('small', {}, guessProfile(d.name) !== 'generic' ? 'tanınan model' : ''))))
          : navigator.bluetooth ? h('div', { class: 'card' }, h('b', {}, 'Bluetooth metre'), h('button', { class: 'pri', onclick: () => { close(); deviceDialog(); } }, 'Cihaz seç'))
            : h('div', { class: 'card' }, h('b', {}, 'Bluetooth metre'), h('span', {}, 'Bu tarayıcı Bluetooth metreye bağlanamaz. Klavye gibi yazan bir metreyi telefonun Bluetooth ayarından eşleştirebilir ya da ölçüyü elle yazabilirsiniz.')),
        h('div', { class: 'card sim' }, h('b', {}, 'Deneme cihazı'), h('span', {}, 'Metreniz yokken uygulamayı denemek için. İlk değeri siz verirsiniz, sonraki ölçüler buna yakın üretilir. Bu ölçüler gerçek değildir ve planda mor görünür.'),
          h('div', { class: 'row' }, inp, h('button', { class: 'pri', onclick: () => { const v = parseMeasurement(inp.value, 'm'); if (!v) return toast('Değer anlaşılamadı', 'warn'); sim.start(v); close(); toast('Deneme cihazı hazır. Duvar seçip "Ölç" düğmesine basın.', 'ok'); } }, sim.on ? 'Güncelle' : 'Başlat')),
          sim.on ? h('button', { onclick: () => { sim.stop(); draw(); } }, 'Deneme cihazını kapat') : null),
      ].filter(Boolean));
    };
    refresh = draw; draw(); return box;
  }, () => { refresh = () => {}; native?.bleStop(); });
}
