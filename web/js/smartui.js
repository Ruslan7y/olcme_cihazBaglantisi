// "Akıllı ev" adımı: tasarım, cihaz yerleştirme, Zigbee ağ kontrolü, fiyat listesi, canlı senaryolar ve rapor bölümü.
import { $, h, fmt, esc, toast, ask, confirmBox, pickFiles } from './ui.js';
import { uid, seesPoint } from './geometry.js';
import { DEVICES, DEV_CATS, SCENARIOS, designFloor, meshNetwork, LOSS_MAX, WALL_DB, SLAB_DB } from './smart.js';
import { SmartLayer, ICON, devBody, devColor } from './smart3d.js';
import { planScenario } from './simplan.js';
import { doorLeaves, withLeaves } from './fieldtests.js';
import { roomKind, guessKinds } from './autofurnish.js';
import { polygonArea, pointInPolygon } from './geometry.js';

export const freshSmart = () => ({ opts: { hub: 'ha', heat: 'radyator', curtain: true, lock: true, garden: true, neutral: true }, cat: {}, install: null, showNet: false });
const num = (v) => { if (v === null || v === undefined || String(v).trim() === '') return null; let s = String(v).replace(/[^\d.,-]/g, ''); if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else if (/\.\d{3}(\D|$)/.test(s) || /,\d{3}/.test(s)) s = s.replace(/[.,](?=\d{3})/g, ''); const n = parseFloat(s); return Number.isFinite(n) && n >= 0 ? n : null; };
export const parsePrice = num;

export class SmartHome {
  /** a: ana uygulamanın verdiği erişim (S, viewer, model, regionRooms …). */
  constructor(a) { this.a = a; this.layer = new SmartLayer(a.viewer); this.sel = null; this.type = null; this.cat = DEV_CATS[0]; this.sim = null; this.last = performance.now(); this._loop(); }
  get S() { return this.a.S(); }
  get list() { return (this.S.analysis.smart ||= []); }
  info(type) { const d = DEVICES[type], o = this.S.smart.cat[type]; return o?.model || o?.brand ? { ...d, brand: o.brand || d.brand, model: o.model || d.model, own: true, price: o.price ?? null } : { ...d, price: o?.price ?? null }; }
  /** Bütün katların cihazları. */
  all() { const S = this.S; return S.floors.flatMap((f, k) => (f.id === S.floorId ? this.list : S.floorStore[f.id]?.smart || []).map((d) => ({ ...d, floor: k, floorId: f.id, floorName: f.name }))); }

  // -------------------------------------------------------------- ağ
  net() {
    const S = this.S, e = this.a.floorElev, segs = new Map();
    const devs = this.all().map((d) => { if (!segs.has(d.floorId)) segs.set(d.floorId, this.a.fullSegs(d.floorId)); return { ...d, zAbs: e(d.floorId) + d.z, segs: segs.get(d.floorId) }; });
    const n = meshNetwork(devs); n.devs = devs; n.byId = new Map(devs.map((d) => [d.id, d])); void S; return n;
  }

  // -------------------------------------------------------------- görünüm
  draw() {
    if (this.sim) return; const m = this.a.model(); if (!m) { this.layer.set([]); return; }
    const n = this.network = this.net(), tab = !$('#tab-smart')?.hidden;
    this.layer.set(this.list, { selId: this.sel, lost: new Set(n.hub ? n.lost : []), wallH: this.a.wallH(), badges: tab && !this.a.viewer.real && !this.phone?.open });
    if (this.phone?.open) { this.phone.apply(this.layer); return; }
    if (tab && this.S.smart.showNet && n.hub) { const S = this.S, e0 = this.a.floorElev(S.floorId), links = []; for (const [id, l] of n.links) { const a = n.byId.get(id), b = n.byId.get(l.parent); if (b && (a.floorId === S.floorId || b.floorId === S.floorId)) links.push({ a: [a.x, a.y, a.zAbs - e0], b: [b.x, b.y, b.zAbs - e0], q: (LOSS_MAX - l.loss) / LOSS_MAX * 2.2 }); } this.layer.network(links); }
  }
  changed() { this.draw(); this.render(); this.a.changed(); }

  // -------------------------------------------------------------- tasarım
  rooms() { const r = this.a.rooms(), kinds = guessKinds(r); return r.map((q) => { let a = 0, x = 0, y = 0; q.poly.forEach(([px, py], i) => { const [u, v] = q.poly[(i + 1) % q.poly.length], c = px * v - u * py; a += c; x += (px + u) * c; y += (py + v) * c; }); let c = [x / (3 * a), y / (3 * a)]; if (!pointInPolygon(c[0], c[1], q.poly)) { const t = q.poly; c = [(t[0][0] + t[2 % t.length][0]) / 2, (t[0][1] + t[2 % t.length][1]) / 2]; } return { name: q.name, poly: q.poly, kind: kinds.get(q) || roomKind(q.name), area: polygonArea(q.poly), c }; }); }
  async design() {
    if (!this.a.model()) { toast('Önce planı ekleyin.', 'warn'); return; }
    const o = this.S.smart.opts;
    const v = await ask({ title: 'Akıllı evi tasarla', text: 'Cihazlar odalara göre kendiliğinden yerleştirilir. Sonra her birini sürükleyebilir ya da silebilirsiniz.', ok: 'Tasarla', fields: [
      { key: 'heat', label: 'Isıtma / soğutma', type: 'select', value: o.heat, options: [['radyator', 'Radyatör (kombi / merkezi)'], ['klima', 'Klima'], ['yok', 'Kontrol edilmesin']] },
      { key: 'neutral', label: 'Anahtar buatlarında nötr hattı', type: 'select', value: o.neutral ? '1' : '0', options: [['1', 'Var'], ['0', 'Yok (eski tesisat)']], hint: 'Bilmiyorsanız elektrikçi baktıktan sonra değiştirin. Nötr yoksa 6 A sınırlı nötrsüz modül kullanılır ve bu modül ağı uzatmaz.' },
      { key: 'hub', label: 'Merkez', type: 'select', value: o.hub, options: [['ha', 'Home Assistant (bütün markalar)'], ['ewelink', 'SONOFF ağ geçidi (yalnız SONOFF kesin uyumlu)']] },
      { key: 'curtain', label: 'Perde motorları', type: 'checkbox', value: o.curtain }, { key: 'lock', label: 'Akıllı kapı kilidi', type: 'checkbox', value: o.lock }, { key: 'garden', label: 'Dış güvenlik (bahçe sensörü ve ışığı)', type: 'checkbox', value: o.garden }] });
    if (!v) return; Object.assign(o, v, { neutral: v.neutral === '1' || v.neutral === true });
    const S = this.S, m = this.a.model(), old = this.list.length; if (old && !(await confirmBox('Yeniden tasarla', 'Bu kattaki otomatik cihazlar yenilenecek; elle eklediğiniz cihazlar kalacak.', 'Devam'))) return;
    S.analysis.smart = this.list.filter((d) => !d.auto); const k = S.floors.findIndex((f) => f.id === S.floorId), rooms = this.rooms(), hubElsewhere = this.all().some((d) => DEVICES[d.type].role === 'hub');
    const out = designFloor({ rooms, doors: m.doors || [], glass: m.glass || [], wallH: this.a.wallH(), segs: this.a.segs(), ground: k === 0, first: !hubElsewhere, inset: this.a.inset() }, o);
    S.analysis.smart.push(...out.map((d) => ({ ...d, id: uid('ak'), auto: true }))); this._meshFix(); this.sel = null; this.changed(); toast(`${out.length} cihaz yerleştirildi.`, 'ok');
  }
  /** Ağa ulaşamayan cihaz varsa, aralarına yönlendirici priz ekler (en çok 4). */
  _meshFix() {
    for (let g = 0; g < 4; g++) { const n = this.net(); if (!n.hub || !n.lost.length) return; const e = n.byId.get(n.lost.find((id) => n.byId.get(id).floorId === this.S.floorId)); if (!e) return; const near = n.devs.filter((d) => n.links.has(d.id) && d.floorId === e.floorId && DEVICES[d.type].role !== 'end').sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))[0]; if (!near) return;
      const p = this.a.snapWall((near.x + e.x) / 2, (near.y + e.y) / 2); this.list.push({ id: uid('ak'), type: 'priz', x: p.x, y: p.y, z: 0.35, rot: p.rot, room: 'Ağ güçlendirme', auto: true }); }
  }
  place(p) {
    const D = DEVICES[this.type], q = D.wall ? this.a.snapWall(p.x, p.y) : { x: p.x, y: p.y, rot: 0 }, r = this.rooms().find((r2) => pointInPolygon(q.x, q.y, r2.poly) || pointInPolygon(p.x, p.y, r2.poly));
    const d = { id: uid('ak'), type: this.type, x: +q.x.toFixed(2), y: +q.y.toFixed(2), z: Math.min(D.z, this.a.wallH() - 0.03), rot: q.rot, room: r?.name || (r ? r.kind || 'Oda' : 'Dış mekân') };
    if (/^anahtar/.test(this.type)) { if (r) d.lamp = r.c.map((v) => +v.toFixed(2)); else { const a = q.rot * Math.PI / 180; d.lamp = [+(q.x + Math.cos(a) * 0.12).toFixed(2), +(q.y + Math.sin(a) * 0.12).toFixed(2)]; d.outLamp = true; } }
    if (this.type === 'perde') { const w = (this.a.model().glass || []).map((g) => ({ g, d: Math.hypot((g.x1 + g.x2) / 2 - p.x, (g.y1 + g.y2) / 2 - p.y) })).sort((a, b) => a.d - b.d)[0]; if (w && w.d < 3 && r) { const g = w.g, L = Math.hypot(g.x2 - g.x1, g.y2 - g.y1); let nx = -(g.y2 - g.y1) / L, ny = (g.x2 - g.x1) / L; if ((r.c[0] - g.x1) * nx + (r.c[1] - g.y1) * ny < 0) { nx = -nx; ny = -ny; } if (L > 3.5) { toast('Bu pencere 3,5 m rayı aşıyor; perde motoru uygun değil.', 'warn'); return; } Object.assign(d, { win: [g.x1, g.y1, g.x2, g.y2, nx, ny], x: +((g.x1 + g.x2) / 2 + nx * 0.16).toFixed(2), y: +((g.y1 + g.y2) / 2 + ny * 0.16).toFixed(2) }); } else { toast('Perde motoru için bir pencerenin önüne tıklayın.', 'warn'); return; } }
    this.list.push(d); this.sel = d.id; this.changed();
  }
  pick(id) { if (this.sim) return; this.sel = id; this.a.openTab(); this.draw(); this.render(); }
  drag(id, p) {
    const d = this.list.find((q) => q.id === id); if (!d || this.sim) return; if (!p) { this._from = null; const r = this.rooms().find((r2) => pointInPolygon(d.x, d.y, r2.poly)); if (r) d.room = r.name || r.kind || 'Oda'; d.auto = false; this.changed(); return; }
    this._from ||= { x: d.x, y: d.y }; let q = { x: this._from.x + p.dx, y: this._from.y + p.dy, rot: d.rot }; if (DEVICES[d.type].wall && !d.win) { const s = this.a.snapWall(q.x, q.y, 0.7); if (s) q = s; } if (!d.win) { d.x = +q.x.toFixed(2); d.y = +q.y.toFixed(2); d.rot = q.rot; } this.draw();
  }
  remove(id = this.sel) { if (!id) return; this.S.analysis.smart = this.list.filter((d) => d.id !== id); this.sel = null; this.changed(); }

  // -------------------------------------------------------------- panel
  render() {
    const box = $('#smartBox'); if (!box || $('#tab-smart').hidden) return; box.innerHTML = '';
    const n = this.network || this.net(), all = this.all(), S = this.S; this._form();
    // senaryolar
    const sc = $('#scenGrid'); sc.innerHTML = ''; for (const s of SCENARIOS) sc.append(h('button', { class: this.sim?.id === s.id ? 'sel' : '', disabled: !all.length, onclick: () => this.play(s.id) }, h('span', { class: 'sc-ico' }, s.icon), s.name));
    $('#scenHint').textContent = all.length ? 'Bir senaryoya basın: kişi evde yürür, sensörler onu gördükçe sistem canlı çalışır.' : 'Önce cihazları yerleştirin; sonra sistemin birlikte nasıl çalıştığını buradan canlı izletin.';
    // katalog
    const ch = $('#devCats'); ch.innerHTML = ''; for (const c of DEV_CATS) ch.append(h('button', { class: c === this.cat ? 'on' : '', onclick: () => { this.cat = c; this.render(); } }, c));
    const g = $('#devGrid'); g.innerHTML = ''; for (const [k, d] of Object.entries(DEVICES)) if (d.cat === this.cat) g.append(h('button', { class: this.type === k && this.a.tool() === 'dev' ? 'sel' : '', title: `${this.info(k).brand} ${this.info(k).model}\n${d.specs.join('\n')}`, onclick: () => { if (!this.a.model()) { toast('Önce planı ekleyin.', 'warn'); return; } this.type = k; this.a.startPlace(); this.render(); } }, h('img', { src: this.a.viewer.thumbOf(`dev_${k}`, () => devBody(k)) }), d.name));
    // ağ
    if (all.length) {
      const items = this.audit(); box.append(h('div', { class: 'box' }, h('h4', {}, 'Zigbee ağı'), h('div', { class: 'small' }, `${all.length} cihaz · ${n.devs.filter((d) => DEVICES[d.type].role === 'router').length} yönlendirici · en çok ${n.hops} atlama`),
        ...items.map((i) => h('div', { class: `aud ${i.status}` }, `${{ ok: '✓', warn: '!', fail: '✕', info: 'i' }[i.status]} ${i.title}`, i.detail ? h('div', { class: 'muted small' }, i.detail) : null)),
        h('label', { class: 'check' }, (() => { const c = h('input', { type: 'checkbox', checked: S.smart.showNet }); c.onchange = () => { S.smart.showNet = c.checked; this.draw(); }; return c; })(), ' Ağ bağlantılarını 3B göster'),
        h('div', { class: 'hint' }, `Hesap: serbest uzay kaybı + her iç duvar ${WALL_DB} dB + kat döşemesi ${SLAB_DB} dB; sınır ${LOSS_MAX} dB (üreticinin iç mekân 30 m beyanı). Sahada mutlaka ölçülür.`)));
      const by = {}; for (const d of all) (by[S.floors.length > 1 ? `${d.floorName} · ${d.room}` : d.room] ||= []).push(d);
      box.append(h('details', { class: 'adv box', open: this.openList }, (() => { const s = h('summary', {}, `Yerleştirilen cihazlar (${all.length})`); s.onclick = () => { this.openList = !this.openList; }; return s; })(), ...Object.entries(by).map(([r, l]) => h('div', {}, h('b', { class: 'small' }, r), ...l.map((d) => h('div', { class: 'ent-item' }, h('span', {}, `${ICON[d.type]} ${DEVICES[d.type].name}${n.hub && n.lost.includes(d.id) ? ' ⚠' : ''}`), d.floorId === S.floorId ? h('button', { onclick: () => this.pick(d.id) }, 'Seç') : null))))));
    }
    this._prices(box);
    if (all.length) box.append(h('button', { class: 'link', onclick: async () => { if (await confirmBox('Cihazları kaldır', 'Bu kattaki bütün akıllı ev cihazları kaldırılsın mı?', 'Kaldır')) { S.analysis.smart = []; this.sel = null; this.changed(); } } }, 'Bu kattaki bütün cihazları kaldır'));
  }
  _form() {
    const f = $('#devForm'); f.innerHTML = ''; const d = this.list.find((q) => q.id === this.sel); if (!d) return; const i = this.info(d.type), l = this.network?.links.get(d.id), p = l && this.network.byId.get(l.parent);
    const z = h('input', { type: 'number', step: 0.05, min: 0, max: this.a.wallH(), value: d.z }); z.onchange = () => { d.z = Math.max(0, Math.min(this.a.wallH(), parseFloat(z.value) || 0)); this.changed(); };
    f.append(h('div', { class: 'box' }, h('b', {}, `${ICON[d.type]} ${i.name}`), h('div', { class: 'muted small' }, `${i.brand} ${i.model} · ${d.room}`), h('ul', { class: 'spec' }, h('li', {}, i.power), ...(i.own ? [h('li', {}, 'Ürün değiştirildi: teknik değerleri kendi veri sayfasından doğrulayın.')] : i.specs.map((s) => h('li', {}, s)))),
      h('div', { class: 'small' }, DEVICES[d.type].role === 'hub' ? 'Ağın merkezi' : p ? `Ağ yolu: ${DEVICES[p.type].name} (${p.room}) · ${Math.round(l.loss)} dB / ${LOSS_MAX} dB` : this.network?.hub ? '⚠ Ağa ulaşamıyor: araya bir akıllı priz ya da modül koyun.' : '⚠ Zigbee merkezi yok.'),
      h('div', { class: 'grid2' }, h('label', { class: 'inline' }, 'Yükseklik (m)', z)), h('div', { class: 'row wrap' }, i.wall ? null : h('button', { onclick: () => { d.rot = (d.rot + 90) % 360; this.changed(); } }, '⟲ 90° çevir'), DEVICES[d.type].range ? h('button', { onclick: () => { d.rot = (d.rot + 15) % 360; this.changed(); } }, '⟲ 15° çevir') : null, h('button', { class: 'danger', onclick: () => this.remove() }, 'Sil')), h('div', { class: 'hint' }, 'Taşımak için 3B görünümde sürükleyin.')));
  }
  /** Ağ ve uyumluluk denetimi. */
  audit() {
    const all = this.all(); if (!all.length) return []; const n = this.network = this.net(), out = [], add = (status, title, detail = '') => out.push({ status, title, detail }), has = (t) => all.some((d) => d.type === t);
    if (!n.hub) { add('fail', 'Zigbee merkezi yok', 'Merkez olmadan cihazlar çalışmaz. "Merkez" bölümünden ekleyin.'); return out; }
    if (all.filter((d) => DEVICES[d.type].role === 'hub').length > 1) add('warn', 'Birden fazla merkez var', 'Bir evde tek Zigbee merkezi kullanılır; diğerini kaldırın.');
    if (n.lost.length) add('fail', `${n.lost.length} cihaz ağa ulaşamıyor`, n.lost.slice(0, 5).map((id) => { const d = n.byId.get(id); return `${DEVICES[d.type].name} (${d.room})`; }).join(', ')); else add('ok', 'Bütün cihazlar ağa ulaşıyor');
    if (all.length > 128) add('warn', `${all.length} cihaz var`, 'SONOFF ağ geçidi en çok 128 cihaz destekler.');
    const z = [...new Set(all.filter((d) => DEVICES[d.type].eco === 'z2m' && DEVICES[d.type].role !== 'hub' && !this.info(d.type).own).map((d) => `${DEVICES[d.type].brand} ${DEVICES[d.type].model}`))];
    if (n.hub.type === 'hub' && z.length) add('warn', 'Bu cihazlar SONOFF ağ geçidiyle garanti edilmez', `${z.join(', ')}. Home Assistant merkezi seçin ya da SONOFF uyumluluk listesine bakın.`);
    if (has('anahtar')) add('info', 'Aydınlatma modülleri nötr hattı ister', 'Buatlarda nötr yoksa nötrsüz modülü seçin. 230 V bağlantısını yetkili elektrikçi yapar.');
    if (n.hub.type === 'hubHA') add('info', 'Merkeze modemden Ethernet kablosu çekilir', 'Zigbee USB, merkezden 1 m kadar uzatma kablosuyla uzağa konursa sinyal bozulması azalır.');
    if (this.S.floors[0].id && !has('duman')) add('warn', 'Duman dedektörü yok', 'Can güvenliği için her katta en az bir tane önerilir.');
    return out;
  }

  // -------------------------------------------------------------- fiyat listesi
  used() { const m = new Map(); for (const d of this.all()) m.set(d.type, (m.get(d.type) || 0) + 1); return m; }
  savePrices() { this.a.savePref('smart_prices', { cat: this.S.smart.cat, install: this.S.smart.install }); this.a.changed(); }
  _prices(box) {
    const S = this.S, u = this.used(), c = S.smart.cat, tb = h('table', { class: 'tbl' }, h('tr', {}, h('th', {}, 'Ürün'), h('th', {}, 'Adet'), h('th', {}, 'Birim fiyat (₺)')));
    for (const [k, d] of Object.entries(DEVICES)) { const i = this.info(k), inp = h('input', { type: 'text', inputmode: 'decimal', class: 'price', value: i.price === null ? '' : fmt(i.price, i.price % 1 ? 2 : 0), placeholder: 'girilmedi' }); inp.onchange = () => { const v = num(inp.value); c[k] = { ...c[k], price: v }; inp.value = v === null ? '' : fmt(v, v % 1 ? 2 : 0); this.savePrices(); };
      tb.append(h('tr', { class: u.get(k) ? '' : 'dim' }, h('td', {}, d.name, h('br'), h('button', { class: 'link small', title: 'Şirketinizin kullandığı marka / model ile değiştirin', onclick: async () => { const v = await ask({ title: d.name, text: 'Şirketinizin kullandığı ürünü yazın. Boş bırakırsanız katalogdaki ürün kullanılır.', fields: [{ key: 'brand', label: 'Marka', value: i.brand }, { key: 'model', label: 'Model', value: i.model }] }); if (!v) return; const same = (v.brand === d.brand || !v.brand) && (v.model === d.model || !v.model); c[k] = { price: c[k]?.price ?? null, ...(same ? {} : { brand: v.brand, model: v.model }) }; this.savePrices(); this.render(); } }, `${i.brand} ${i.model} ✎`)), h('td', {}, u.get(k) || '-'), h('td', {}, inp))); }
    const ins = h('input', { type: 'text', inputmode: 'decimal', class: 'price', value: S.smart.install === null ? '' : fmt(S.smart.install, 0), placeholder: 'girilmedi' }); ins.onchange = () => { S.smart.install = num(ins.value); this.savePrices(); };
    tb.append(h('tr', {}, h('td', {}, 'Kurulum ve ayar (cihaz başına)'), h('td', {}, this.all().length || '-'), h('td', {}, ins)));
    const miss = [...u.keys()].filter((k) => this.info(k).price === null).length;
    const d = h('details', { class: 'adv box', open: this.openPrice }, (() => { const s = h('summary', {}, `Şirket fiyat listesi${u.size ? (miss ? ` (${miss} ürünün fiyatı eksik)` : ' ✓') : ''}`); s.onclick = () => { this.openPrice = !this.openPrice; }; return s; })(), h('div', { class: 'muted small' }, 'Fiyatlar bir kez girilir, bu bilgisayarda saklanır ve bütün projelerde kullanılır. KDV hariç girin.'), h('div', { class: 'row wrap' }, h('button', { onclick: () => this.importPrices() }, 'Dosyadan al (CSV)'), h('button', { onclick: () => this.pastePrices() }, "Excel'den yapıştır")), tb); box.append(d);
  }
  /** "model ; fiyat" satırlarını okur. Dönen: {n, unknown} */
  applyPrices(text) {
    const norm = (s) => String(s).toLocaleLowerCase('tr').replace(/[^a-z0-9çğıöşü]/g, ''), c = this.S.smart.cat; let n = 0; const unknown = [];
    for (const raw of text.split(/\r?\n/)) { const cells = raw.includes('\t') ? raw.split('\t') : raw.includes(';') ? raw.split(';') : raw.split(/,(?=\s*"?\D)|,(?=\s*"?[\d.]+(?:,\d{1,2})?"?\s*(?:₺|TL)?\s*$)/); const q = cells.map((s) => s.trim().replace(/^"|"$/g, '')); if (q.length < 2) continue; const nums = q.map((s, i) => (i && /^[^A-Za-zÇĞİÖŞÜçğıöşü]*\d[\d.,\s]*(₺|tl|try)?$/i.test(s.trim()) ? num(s) : null)); const li = nums.reduce((b, v, i) => (v !== null ? i : b), -1); if (li < 0) continue; const name = norm(q.slice(0, li).join(' '));
      const hit = Object.keys(DEVICES).map((k) => ({ k, m: norm(this.info(k).model) })).filter((e) => e.m.length > 3 && name.includes(e.m)).sort((a, b) => b.m.length - a.m.length)[0]; if (hit) { c[hit.k] = { ...c[hit.k], price: nums[li] }; n++; } else unknown.push(q[0]); }
    if (n) this.savePrices(); return { n, unknown };
  }
  _priceResult(r) { this.openPrice = true; this.render(); toast(r.n ? `${r.n} fiyat alındı.${r.unknown.length ? ` Eşleşmeyen: ${r.unknown.slice(0, 4).join(', ')}` : ''}` : 'Eşleşen ürün bulunamadı. Satırda ürün modeli ve fiyat olmalı.', r.n && !r.unknown.length ? 'ok' : 'warn', 6000); }
  async importPrices() { const [f] = await pickFiles('.csv,.txt,.tsv'); if (!f) return; const b = new Uint8Array(await f.arrayBuffer()); let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder('windows-1254').decode(b); } this._priceResult(this.applyPrices(t)); }
  pastePrices() {
    const m = $('#modal'), ta = h('textarea', { rows: 10, placeholder: 'ZBMINIR2\t450\nSNZB-03P\t520' }), close = () => { m.hidden = true; m.innerHTML = ''; }; m.innerHTML = '';
    m.append(h('div', { class: 'modal-card' }, h('h3', {}, "Excel'den yapıştır"), h('p', { class: 'muted' }, 'Excel\'de model ve fiyat sütunlarını seçip kopyalayın, buraya yapıştırın. Her satırda model ve fiyat olmalı.'), ta, h('div', { class: 'row end' }, h('button', { onclick: close }, 'İptal'), h('button', { class: 'primary', onclick: () => { const r = this.applyPrices(ta.value); close(); this._priceResult(r); } }, 'Al')))); m.hidden = false; ta.focus();
  }
  /** Teklif satırları; fiyatı olmayan satırda unit = null. */
  quoteLines() { const out = [...this.used()].map(([k, q]) => { const i = this.info(k); return { name: `${i.name} — ${i.brand} ${i.model}`, qty: q, unit: i.price, total: i.price === null ? null : i.price * q, smart: true }; }), n = this.all().length; if (n) out.push({ name: 'Akıllı ev kurulum ve ayarı', qty: n, unit: this.S.smart.install, total: this.S.smart.install === null ? null : this.S.smart.install * n, smart: true }); return out; }

  // -------------------------------------------------------------- simülasyon
  play(id) {
    this.stop(true); const S = this.S, m = this.a.model(); if (!m || !this.all().length) return; if (this.a.viewer.real) this.a.realOff(); this.a.viewer.showMarks = false; const sc = SCENARIOS.find((s) => s.id === id), cur = this.all().filter((d) => d.floorId === S.floorId);
    const doors = (m.doors || []).filter((d) => d.exterior), hall = this.rooms(), hk = hall.find((r) => r.kind === 'koridor'); doors.sort((a, b) => { const f = (d) => (hk ? Math.hypot((d.x1 + d.x2) / 2 - hk.c[0], (d.y1 + d.y2) / 2 - hk.c[1]) : 0) + (d.garage ? 50 : 0); return f(a) - f(b); });
    const en = (S.analysis.entrances || []).find((e) => e.dir !== undefined), er = en && en.dir * Math.PI / 180, d0 = S.floors[0].id !== S.floorId ? null : doors[0] || (en ? { x1: en.x - Math.cos(er) * 0.6, x2: en.x - Math.cos(er) * 0.6, y1: en.y - Math.sin(er) * 0.6, y2: en.y - Math.sin(er) * 0.6, dir: en.dir } : null), all = this.all(), shut = withLeaves(this.a.segs(), [...doorLeaves((m.doors || []).filter((d) => !d.exterior)), ...doorLeaves((m.doors || []).filter((d) => d.exterior), 0)]), cams = S.cameras.map((c) => ({ id: c.id, name: c.name, sees: (x, y) => seesPoint(c, this.a.camModel(c.modelId), x, y, 1, id === 'hirsiz' ? shut : this.a.segs()) }));
    const plan = planScenario(id, { devs: S.floors.length > 1 ? [...cur, ...all.filter((d) => d.floorId !== S.floorId).map((d) => ({ ...d, away: true, x: d.x + 1e4 }))] : cur, model: m, low: this.a.lowSegs(), segs: this.a.segs(), rooms: hall, door: d0 && { x: (d0.x1 + d0.x2) / 2, y: (d0.y1 + d0.y2) / 2, dir: d0.dir }, cams, wallH: this.a.wallH() });
    if (plan.error) { toast(S.floors[0].id !== S.floorId && /dış kapı/.test(plan.error) ? 'Bu senaryo giriş katında oynatılır. Üstten zemin katı seçin.' : plan.error, 'warn', 6000); return; }
    // zemin katta olmayan cihazların konum hilesi yalnız uzaklık sıralaması içindir; çizimde gösterilmez
    this.a.beforeSim(); this.sel = null; const pr = new Map(), ev = plan.events; ev.forEach((e) => (e.lamps || []).forEach((l, i) => pr.set(l.id, Math.max(pr.get(l.id) || 0, 100 / (e.lamps.length + i * 0.1)))));
    this.layer.set(this.list, { wallH: this.a.wallH(), badges: false }); if (sc.night !== this.a.viewer.night) this.a.viewer.setNight(sc.night); this.layer.startSim(pr);
    for (const d of this.list) { if (d.lamp) this.layer.lamp(d.id, plan.start.lamps && !d.outLamp ? 1 : 0, true); if (d.win) this.layer.curtain(d.id, plan.start.curt || 0, true); if (d.type === 'kilit') this.layer.led(d.id, id === 'gelis' || id === 'hirsiz' ? '#ef4444' : '#22c55e'); }
    if (plan.start.smoke) this.layer.smoke(plan.start.smoke.x, plan.start.smoke.y, this.a.wallH()); if (plan.start.water) this.layer.water(plan.start.water.x, plan.start.water.y);
    this.a.viewer.setExtClosed(id === 'hirsiz'); this.sim = { id, sc, plan, t: 0, i: 0, q: [], here: new Set(this.list.map((d) => d.id)), speed: 1 }; this.phone?.begin(id, plan.start); document.body.classList.add('simming'); this._hud(); this.render(); this.a.simView();
  }
  stop(quiet = false) { if (!this.sim) return; this.sim = null; document.body.classList.remove('simming'); this.a.viewer.setExtClosed(false); this.layer.setPerson(null); const nt = this.phone?.open ? this.phone.st.night : !!this.S.analysis.night; if (this.a.viewer.night !== nt) this.a.viewer.setNight(nt); $('#simHud').hidden = true; this.draw(); if (!quiet) { this.render(); if (this.phone?.open) this.phone.render(); else this.a.afterSim(); } }
  _hud() {
    const b = $('#simHud'), s = this.sim; b.hidden = false; b.innerHTML = '';
    b.append(h('div', { class: 'sim-head' }, h('span', { class: 'sc-ico' }, s.sc.icon), h('b', {}, s.sc.name), h('span', { class: 'grow' }), h('button', { id: 'simPause', title: 'Duraklat / sürdür', onclick: () => { s.pause = !s.pause; $('#simPause').textContent = s.pause ? '▶' : '⏸'; } }, '⏸'), h('button', { title: 'Baştan oynat', onclick: () => this.play(s.id) }, '↻'), h('button', { onclick: () => this.stop() }, 'Kapat ✕')), h('div', { class: 'sim-bar' }, h('i', { id: 'simBar' })), h('div', { id: 'simLog' }), h('div', { class: 'sim-gain', hidden: true, id: 'simGain' }, `💡 ${s.sc.gain}`));
  }
  _event(e) {
    const L = this.layer, s = this.sim, vis = (d) => d && s.here.has(d.id), P = (d) => [d.x, d.y, Math.max(0.1, d.z)], hub = this.list.find((d) => DEVICES[d.type].role === 'hub');
    if (vis(e.from)) L.ring(P(e.from), e.ok ? '#2563eb' : '#f59e0b'); if (e.ring) L.ring(e.ring, '#ef4444');
    if (e.from && vis(e.from) && hub && e.from.id !== hub.id) L.pulse(P(e.from), P(hub), '#7c3aed'); for (const d of e.to || []) if (vis(d) && hub && d.id !== hub.id) L.pulse(P(hub), P(d), devColor(d.type), e.from?.id === hub.id ? 0 : 0.7);
    const q = () => { if (this.sim !== s) return; for (const l of e.lamps || []) L.lamp(l.id, l.v); if (e.curt !== undefined) for (const d of e.to) L.curtain(d.id, e.curt); if (e.led) L.led(...e.led); if (e.siren) for (const d of (e.to || []).filter((x) => x.type === 'siren')) { L.siren(d.id, true); if (typeof e.siren === 'number') s.q.push([s.t + e.siren, () => L.siren(d.id, false)]); } }; s.q.push([s.t + (e.from ? 0.6 : 0), q]);
    if (e.cams) this.a.viewer.flashCams?.(e.cams); this.phone?.event(e);
    const log = $('#simLog'); log.append(h('div', { class: `sim-ev ${e.ok ? '' : 'miss'}` }, h('span', { class: 't' }, `${fmt(e.t, 0)} sn`), h('div', {}, e.text, e.ok ? null : h('div', { class: 'need' }, `Gerekli: ${e.need} (planda yok)`)))); while (log.children.length > 4) log.firstChild.remove();
  }
  _loop() {
    const f = () => { requestAnimationFrame(f); const n = performance.now(), dt = Math.min(0.1, (n - this.last) / 1000); this.last = n; this.step(dt); }; requestAnimationFrame(f);
  }
  step(dt) {
    const s = this.sim; if (!s) { if (this.phone?.open) this.layer.tick(dt, performance.now() / 1000); return; } if (s.pause) return; s.t += dt; const { plan } = s; while (s.i < plan.events.length && plan.events[s.i].t <= s.t) this._event(plan.events[s.i++]); for (const x of s.q.filter((y) => y[0] <= s.t)) { s.q.splice(s.q.indexOf(x), 1); x[1](); }
    const tr = plan.person?.track; if (tr) { if (s.t < tr[0].t - (s.id === 'gece' ? 0 : 99) || (s.id === 'hirsiz' && s.t > tr[tr.length - 1].t + 0.5)) this.layer.setPerson(null); else { let k = s.k || 0; while (k < tr.length - 1 && tr[k + 1].t <= s.t) k++; s.k = k; const a = tr[k], b = tr[Math.min(k + 1, tr.length - 1)], u = b.t > a.t ? Math.max(0, Math.min(1, (s.t - a.t) / (b.t - a.t))) : 0, dx = b.x - a.x, dy = b.y - a.y, mv = Math.hypot(dx, dy) > 1e-4 && s.t < tr[tr.length - 1].t && s.t > tr[0].t && b.t - a.t < 0.6; if (mv) { const w = Math.atan2(dy, dx); s.yaw = s.yaw === undefined ? w : s.yaw + Math.atan2(Math.sin(w - s.yaw), Math.cos(w - s.yaw)) * Math.min(1, dt * 9); } this.layer.setPerson({ x: a.x + dx * u, y: a.y + dy * u, yaw: s.yaw ?? 0, s: a.s + (b.s - a.s) * u, moving: mv, run: plan.person.run && s.t > plan.person.run }, plan.person.kind); } }
    this.layer.tick(dt, s.t); this.phone?.tick(); const bar = $('#simBar'); if (bar) bar.style.width = `${Math.min(100, (100 * s.t) / plan.duration)}%`; if (s.t > plan.duration && !s.done) { s.done = true; $('#simGain').hidden = false; for (const it of this.layer.items.values()) it.siren = false; }
  }

  // -------------------------------------------------------------- rapor
  reportHTML() {
    const all = this.all(); if (!all.length) return ''; const n = this.net(), u = this.used(), multi = this.S.floors.length > 1, au = this.audit();
    const bat = new Map(); for (const d of all) { const b = DEVICES[d.type].bat; if (b && !this.info(d.type).own) bat.set(b[0], (bat.get(b[0]) || 0) + b[1]); }
    const byRoom = new Map(); for (const d of all) { const k = multi ? `${d.floorName} · ${d.room}` : d.room; (byRoom.get(k) || byRoom.set(k, new Map()).get(k)).set(d.type, (byRoom.get(k).get(d.type) || 0) + 1); }
    const rows = [...u].map(([k, q]) => { const i = this.info(k); return `<tr><td><b>${esc(i.name)}</b><br><span class="muted">${esc(i.brand)} ${esc(i.model)}</span></td><td class="r">${q}</td><td>${esc(i.power)}</td><td>${i.own ? 'Şirket ürünü; teknik değerleri veri sayfasına bakınız.' : esc(i.specs.join(' · '))}</td></tr>`; }).join('');
    const has = (t) => u.has(t), auto = [
      ['🏠', 'Eve geliş', 'Bahçe / kapı / hareket sensörü', ['ışıklar', has('kilit') && 'kilit', has('perde') && 'perdeler', (has('vana') || has('klima')) && 'ısıtma']], ['🌙', 'Gece modu', 'Düğme, telefon ya da saat', ['bütün ışıklar kapanır', has('kilit') && 'kapı kilitlenir', 'çevre alarmı kurulur']], ['🚗', 'Evden çıkış', 'Dış kapı sensörü', ['ışıklar kapanır', (has('vana') || has('klima')) && 'ısıtma düşer', 'alarm kurulur']],
      (has('hareketD') || has('kapi')) && ['🚨', 'Hırsız alarmı', 'Bahçe sensörü, kapı / pencere sensörü', [has('siren') && 'siren', 'ışıklar', 'kamera kaydı', 'telefon bildirimi']], has('duman') && ['🔥', 'Duman', 'Duman dedektörü', [has('siren') && 'siren', 'kaçış yolu ışıkları', has('kilit') && 'kapı kilidi açılır']], has('su') && ['💧', 'Su kaçağı', 'Su kaçağı sensörü', ['telefon bildirimi', has('siren') && 'siren']]].filter(Boolean).map(([i, t, a, b]) => `<tr><td>${i} <b>${t}</b></td><td>${a}</td><td>${b.filter(Boolean).join(', ')}</td></tr>`).join('');
    return `<h2>Akıllı ev sistemi (Zigbee)</h2><p>${all.length} cihaz, ${n.devs.filter((d) => DEVICES[d.type].role === 'router').length} yönlendirici. ${n.hub ? (n.lost.length ? `<span class="bad">${n.lost.length} cihaz hesaba göre ağa ulaşamıyor.</span>` : '<span class="ok">Hesaba göre bütün cihazlar ağa ulaşıyor.</span>') : '<span class="bad">Merkez eklenmemiş.</span>'}</p>
<h3>Sistemler birlikte nasıl çalışır</h3><table><tr><th>Senaryo</th><th>Başlatan</th><th>Kendiliğinden olanlar</th></tr>${auto}</table>
<h3>Cihazlar</h3><table><tr><th>Ürün</th><th class="r">Adet</th><th>Besleme</th><th>Özellik</th></tr>${rows}</table>
<h3>Odalara göre dağılım</h3><table><tr><th>Yer</th><th>Cihazlar</th></tr>${[...byRoom].map(([r, m]) => `<tr><td>${esc(r)}</td><td>${[...m].map(([k, q]) => `${q > 1 ? `${q} × ` : ''}${esc(DEVICES[k].name)}`).join(', ')}</td></tr>`).join('')}</table>
<h3>Elektrik ve besleme</h3><ul><li>230 V modüller (buat içi): ${all.filter((d) => DEVICES[d.type].mains && !DEVICES[d.type].plug).length} adet${has('anahtar') ? '; anahtar buatında nötr hattı gerekir' : ''}.</li><li>Boş priz gereken cihazlar: ${all.filter((d) => DEVICES[d.type].plug || DEVICES[d.type].role === 'hub').length} adet.</li>${has('hubHA') ? '<li>Merkeze modemden bir Ethernet (Cat6) hattı.</li>' : ''}${bat.size ? `<li>Piller: ${[...bat].map(([k, q]) => `${q} × ${k}`).join(', ')}.</li>` : ''}</ul>
${au.filter((a) => a.status === 'warn' || a.status === 'fail').map((a) => `<p class="warn"><b>${esc(a.title)}</b>${a.detail ? `: ${esc(a.detail)}` : ''}</p>`).join('')}
<p class="muted">Ürün değerleri üretici ve satıcı sayfalarından alınmıştır. Zigbee erişimi hesaptır (her iç duvar ${WALL_DB} dB, döşeme ${SLAB_DB} dB); kurulumdan önce sahada ölçülmelidir. 230 V bağlantılarını yetkili elektrikçi yapmalıdır.</p>`;
  }
}
