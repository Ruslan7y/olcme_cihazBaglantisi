// Örnek telefon ekranı: evdeki ışık, perde, kilit ve ısıtmayı 3B evde canlı değiştirir, senaryoları başlatır,
// kameraların hesaplanan görüntüsünü ve bildirimleri gösterir. Gerçek cihaza bağlı değildir.
import { h, fmt, toast } from './ui.js';
import { SCENARIOS } from './smart.js';

const ALARM = { hirsiz: 'Güvenlik alarmı', yangin: 'Duman alarmı', su: 'Su kaçağı' };
export const PRESETS = [
  { id: 'ac', icon: '☀️', name: 'Hepsini aç' }, { id: 'kapat', icon: '🌑', name: 'Hepsini kapat' },
  { id: 'film', icon: '🎬', name: 'Film' }, { id: 'uyku', icon: '😴', name: 'Uyku' },
];
/** Hazır ayarların etkisi (ekrandan bağımsız). dev: {id, type, lamp, outLamp, room}; living: salonun adı. */
export function applyPreset(id, st, devs, living) {
  const n = { ...st, lamps: { ...st.lamps }, curt: { ...st.curt } };
  for (const d of devs) {
    if (d.lamp) n.lamps[d.id] = id === 'ac' ? 1 : id === 'film' ? (d.room === living ? 0.2 : 0) : 0;
    if (d.win) n.curt[d.id] = id === 'ac' || id === 'kapat' ? n.curt[d.id] ?? 0 : 1;
  }
  if (id === 'uyku') { n.locked = true; n.armed = true; n.temp = 18; }
  return n;
}

export class Phone {
  /** a: {devs(), cams(), shot(cam, w), smart, viewer, begin(), end(), clock()} */
  constructor(a) { this.a = a; this.open = false; this.tab = 'ev'; this.notes = []; this.unread = 0; this.el = h('div', { id: 'phone', hidden: true }); document.querySelector('#view3d').parentNode.append(this.el); this.st = this.fresh(); this.shots = {}; }
  fresh() { return { lamps: {}, curt: {}, locked: true, armed: false, temp: 21, night: true }; }
  get sim() { return this.a.smart.sim; }

  show() {
    if (this.open) { this.close(); return; }
    if (!this.a.devs().length) { toast('Önce "Akıllı evi benim için tasarla" ile cihazları yerleştirin.', 'warn'); return; }
    this.open = true; this.shots = {}; this.el.hidden = false; document.body.classList.add('phoning'); this.a.begin(); this.a.viewer.setNight(this.st.night); this.a.smart.draw(); this.render();
    clearInterval(this.timer); this.timer = setInterval(() => { if (this.tab === 'kamera' && (this._n = (this._n || 0) + 1) % 3 === 0) this.refreshCams(); const c = this.el.querySelector('.ph-clock'); if (c) c.textContent = this.a.clock(); }, 500);
  }
  close() { if (!this.open) return; this.open = false; clearInterval(this.timer); this.el.hidden = true; document.body.classList.remove('phoning'); if (this.sim) this.a.smart.stop(true); this.a.end(); this.a.smart.draw(); }

  /** 3B katman yeniden çizilince telefondaki durumu geri uygular. */
  apply(layer) {
    const devs = this.a.devs(), pr = new Map(devs.filter((d) => d.lamp).map((d, i) => [d.id, 100 - i]));
    layer.startSim(pr); for (const d of devs) { if (d.lamp) layer.lamp(d.id, this.st.lamps[d.id] ?? 0, true); if (d.win) layer.curtain(d.id, this.st.curt[d.id] ?? 0, true); if (d.type === 'kilit') layer.led(d.id, this.st.locked ? '#ef4444' : '#22c55e'); }
  }
  _live(fn) { if (this.sim) this.a.smart.stop(true); fn(); this.sync(); this.render(); }
  sync() { const L = this.a.smart.layer; for (const d of this.a.devs()) { if (d.lamp) L.lamp(d.id, this.st.lamps[d.id] ?? 0); if (d.win) L.curtain(d.id, this.st.curt[d.id] ?? 0); if (d.type === 'kilit') L.led(d.id, this.st.locked ? '#ef4444' : '#22c55e'); } }

  // -------------------------------------------------------------- senaryo olayları
  begin(id, start) {
    this.simId = id; this.pics = 0; const st = this.st; for (const d of this.a.devs()) { if (d.lamp) st.lamps[d.id] = start.lamps && !d.outLamp ? 1 : 0; if (d.win) st.curt[d.id] = start.curt || 0; }
    if (id === 'gelis' || id === 'hirsiz' || id === 'gece') st.armed = id !== 'gece'; if (id === 'gelis' || id === 'hirsiz') st.locked = true; if (this.open) this.render();
  }
  event(e) {
    const st = this.st, id = this.simId; if (!e.ok) return;
    for (const l of e.lamps || []) st.lamps[l.id] = l.v; if (e.curt !== undefined) for (const d of e.to) st.curt[d.id] = e.curt; if (e.led) st.locked = e.led[1] === '#ef4444';
    if (/^Tam alarm kuruldu|^Çevre alarmı/.test(e.text)) st.armed = true; if (/alarm kapandı/.test(e.text)) st.armed = false;
    const q = /(\d+) °C/.exec(e.text); if (q) st.temp = +q[1];
    const important = ALARM[id] ? e.from || e.cams || e.siren : /kilit|alarm|Kapı sensörü/i.test(e.text);
    if (important) { const n = { t: this.a.clock(), title: ALARM[id] || SCENARIOS.find((s) => s.id === id)?.name || 'Ev', text: e.text, alarm: !!ALARM[id], cams: e.cams || null }; if (e.cams) this.wait = { n, id: e.cams[0], t: this.sim?.t ?? 0 }; this.notes.unshift(n); this.notes.length = Math.min(this.notes.length, 40); if (this.tab !== 'bildirim') this.unread++; if (this.open) this.banner(n); }
    if (this.open) this.render();
  }
  /** Bildirimin görüntüsü: kişi kapıya yaklaşırken, kaydeden kameradan alınır. */
  tick() { const w = this.wait, s = this.sim; if (!w || !s) return; if (s.t < w.t + 2.4) return; this.wait = null; const c = this.a.cams().find((x) => x.id === w.id); if (c && this.open) { w.n.img = this.a.shot(c, 460); this.render(); } }
  banner(n) { this.ban = n; clearTimeout(this.banT); this.banT = setTimeout(() => { this.ban = null; if (this.open) this.render(); }, 4500); }

  // -------------------------------------------------------------- ekranlar
  render() {
    if (!this.open) return; const top = this.el.querySelector('.ph-body')?.scrollTop || 0; this.el.innerHTML = '';
    const tabs = [['ev', '🏠', 'Ev'], ['kamera', '📷', 'Kameralar'], ['bildirim', '🔔', 'Bildirimler']], go = (t) => { this.tab = t; if (t === 'bildirim') this.unread = 0; this.big = null; this.render(); };
    const body = h('div', { class: 'ph-body' }); this[`_${this.tab}`](body);
    this.el.append(...[h('div', { class: 'ph-top' }, h('span', { class: 'ph-clock' }, this.a.clock()), h('i', {}), h('button', { class: 'ph-x', title: 'Telefonu kapat', onclick: () => this.close() }, '✕')),
      this.ban ? h('div', { class: `ph-ban ${this.ban.alarm ? 'al' : ''}`, onclick: () => { this.ban = null; go('bildirim'); } }, h('b', {}, this.ban.title), h('div', {}, this.ban.text)) : null,
      body, h('div', { class: 'ph-note' }, 'Örnek ekran · gerçek cihaza bağlı değildir'),
      h('div', { class: 'ph-nav' }, ...tabs.map(([k, i, n]) => h('button', { class: this.tab === k ? 'on' : '', onclick: () => go(k) }, h('span', {}, i, k === 'bildirim' && this.unread ? h('em', {}, String(this.unread)) : null), n)))].filter(Boolean));
    body.scrollTop = top; if (this.tab === 'kamera') { clearTimeout(this.fill); this.fill = setTimeout(() => this.open && this.refreshCams(), 30); }
  }
  _ev(b) {
    const st = this.st, devs = this.a.devs(), lamps = devs.filter((d) => d.lamp), cur = devs.filter((d) => d.win), lock = devs.find((d) => d.type === 'kilit'), heat = devs.some((d) => d.type === 'vana' || d.type === 'klima'), on = lamps.filter((d) => (st.lamps[d.id] ?? 0) > 0).length;
    b.append(h('div', { class: 'ph-h' }, h('b', {}, 'Evim'), h('small', {}, `${on} / ${lamps.length} ışık açık`)),
      h('div', { class: 'ph-two' },
        lock ? h('button', { class: `ph-card ${st.locked ? 'on' : ''}`, onclick: () => this._live(() => { st.locked = !st.locked; }) }, h('span', {}, st.locked ? '🔒' : '🔓'), h('b', {}, 'Dış kapı'), h('small', {}, st.locked ? 'Kilitli' : 'Açık')) : null,
        h('button', { class: `ph-card ${st.armed ? 'on red' : ''}`, onclick: () => this._live(() => { st.armed = !st.armed; }) }, h('span', {}, '🛡️'), h('b', {}, 'Alarm'), h('small', {}, st.armed ? 'Kurulu' : 'Kapalı')),
        h('button', { class: `ph-card ${st.night ? 'on dark' : ''}`, onclick: () => { st.night = !st.night; if (!this.sim) this.a.viewer.setNight(st.night); this.render(); } }, h('span', {}, st.night ? '🌙' : '☀️'), h('b', {}, 'Görünüm'), h('small', {}, st.night ? 'Gece' : 'Gündüz')),
        heat ? h('div', { class: 'ph-card' }, h('span', {}, '🌡️'), h('b', {}, `${st.temp} °C`), h('div', { class: 'ph-pm' }, h('button', { onclick: () => { st.temp = Math.max(15, st.temp - 1); this.render(); } }, '−'), h('button', { onclick: () => { st.temp = Math.min(27, st.temp + 1); this.render(); } }, '+'))) : null),
      h('div', { class: 'ph-t' }, 'Hazır ayarlar'), h('div', { class: 'ph-chips' }, ...PRESETS.map((p) => h('button', { onclick: () => this._live(() => { this.st = applyPreset(p.id, this.st, devs, this.living()); }) }, h('span', {}, p.icon), p.name))),
      h('div', { class: 'ph-t' }, 'Senaryoyu dene'), h('div', { class: 'ph-chips' }, ...SCENARIOS.map((s) => h('button', { class: this.sim?.id === s.id ? 'on' : '', onclick: () => this.a.smart.play(s.id) }, h('span', {}, s.icon), s.name))),
      h('div', { class: 'ph-t' }, 'Işıklar'), h('div', { class: 'ph-list' }, ...lamps.map((d) => { const v = st.lamps[d.id] ?? 0; const r = h('input', { type: 'range', min: 5, max: 100, value: Math.round((v || 1) * 100), disabled: !v }); r.oninput = () => { st.lamps[d.id] = r.value / 100; this.sync(); }; return h('div', { class: v ? 'on' : '' }, h('span', { class: 'nm' }, `💡 ${d.room}`), r, h('button', { class: `sw ${v ? 'on' : ''}`, title: 'Aç / kapat', onclick: () => this._live(() => { st.lamps[d.id] = v ? 0 : 1; }) }, h('i', {}))); })));
    if (cur.length) b.append(h('div', { class: 'ph-t' }, 'Perdeler'), h('div', { class: 'ph-list' }, ...cur.map((d) => { const v = st.curt[d.id] ?? 0, r = h('input', { type: 'range', min: 0, max: 100, value: Math.round((1 - v) * 100), title: 'Perde açıklığı' }); r.oninput = () => { st.curt[d.id] = 1 - r.value / 100; this.sync(); }; return h('div', {}, h('span', { class: 'nm' }, `🪟 ${d.room}`), r); })));
  }
  living() { const c = this.a.rooms().filter((r) => r.kind === 'salon')[0] || [...this.a.rooms()].sort((x, y) => y.area - x.area)[0]; return c?.name || c?.kind || ''; }
  _kamera(b) {
    const cs = this.a.cams(); b.append(h('div', { class: 'ph-h' }, h('b', {}, 'Kameralar'), h('small', {}, cs.length ? `${cs.length} kamera` : '')));
    if (!cs.length) { b.append(h('div', { class: 'ph-empty' }, 'Bu katta kamera yok. "Kameralar" adımından ekleyin.')); return; }
    const one = this.big && cs.find((c) => c.id === this.big); if (one) b.append(h('button', { class: 'ph-back', onclick: () => { this.big = null; this.render(); } }, '‹ Bütün kameralar'));
    b.append(h('div', { class: one ? 'ph-cams one' : 'ph-cams' }, ...(one ? [one] : cs).map((c) => h('div', { class: 'ph-cam', onclick: () => { this.big = c.id; this.render(); } }, h('img', this.shots[c.id] ? { 'data-cam': c.id, src: this.shots[c.id] } : { 'data-cam': c.id }), h('span', {}, h('i', {}), c.name)))), h('div', { class: 'ph-empty' }, 'Görüntüler 3B modelden hesaplanır; senaryo sırasında yürüyen kişi de görünür.'));
  }
  refreshCams() { const im = [...this.el.querySelectorAll('img[data-cam]')]; if (!im.length) return;
    let e = im.find((x) => !x.getAttribute('src')); if (!e) { this._k = ((this._k ?? -1) + 1) % im.length; e = im[this._k]; } const c = this.a.cams().find((x) => x.id === e.dataset.cam); if (c) { e.src = this.shots[c.id] = this.a.shot(c, this.big ? 480 : 260); }
    if (im.some((x) => !x.getAttribute('src'))) { clearTimeout(this.fill); this.fill = setTimeout(() => this.open && this.tab === 'kamera' && this.refreshCams(), 60); } }
  _bildirim(b) {
    b.append(h('div', { class: 'ph-h' }, h('b', {}, 'Bildirimler'), this.notes.length ? h('button', { class: 'ph-back', onclick: () => { this.notes = []; this.render(); } }, 'Temizle') : null));
    if (!this.notes.length) b.append(h('div', { class: 'ph-empty' }, 'Bildirim yok. Hırsız, duman ya da su kaçağı senaryosunu başlatın.'));
    for (const n of this.notes) b.append(h('div', { class: `ph-ntf ${n.alarm ? 'al' : ''}` }, h('div', {}, h('b', {}, n.title), h('small', {}, n.t)), h('p', {}, n.text), n.img ? h('img', { src: n.img }) : null, n.cams ? h('button', { onclick: () => { this.tab = 'kamera'; this.big = n.cams[0]; this.render(); } }, 'Canlı görüntüye bak') : null));
  }
}
void fmt;
