// "Analiz" adımındaki güvenlik testleri ve montaj föyü (arayüz tarafı).
import * as THREE from 'three';
import { $, h, fmt, esc, toast, ask, safeImg } from './ui.js';
import { doorLeaves, withLeaves, hiddenPaths, failureTest, ipPlan, validBase, wallPosition, SEEN_MIN, WALK_V } from './fieldtests.js';

const ST = { yes: ['✓', 'ok', 'yakalanır'], short: ['!', 'warn', 'çok kısa görünür'], no: ['✕', 'fail', 'hiç görünmeden girilir'], none: ['–', 'info', 'ulaşılamıyor'] };

export class FieldTests {
  /** a: ana uygulamanın verdiği erişim. */
  constructor(a) { this.a = a; this.g = new THREE.Group(); a.viewer.scene.add(this.g); this.key = ''; }
  _stamp() { const a = this.a, S = a.S(); return JSON.stringify([S.floorId, S.cameras.map((c) => [c.id, c.modelId, c.x, c.y, c.height, c.yaw, c.tilt]), a.modelStamp(), S.analysis.furniture.length, S.analysis.targetH, S.analysis.requiredPpm, S.analysis.night]); }
  /** Plan ya da kamera değişince eski sonuç gösterilmez. */
  check() { if ((this.path || this.fail || this.door) && this._stamp() !== this.key) { this.path = this.fail = this.door = null; this.doorOn = false; this.off = null; this.clear(); this.render(); } }
  clear() { for (const o of [...this.g.children]) { o.geometry?.dispose(); o.material?.dispose(); this.g.remove(o); } }

  runPath() {
    const a = this.a, S = a.S(), m = a.model(); if (!m || !S.cameras.length) { toast('Önce plan ve kamera ekleyin.', 'warn'); return; }
    const doors = a.entries(); if (!doors.length) { toast('Bu test için planda bir dış kapı gerekir. Analiz → Saha kuralları → "Giriş ekle" ile yönüyle birlikte işaretleyin.', 'warn', 7000); return; }
    const rooms = a.rooms().filter((r) => r.area > 1); if (!rooms.length) { toast('Planda oda bulunamadı.', 'warn'); return; }
    const r = hiddenPaths({ model: m, low: a.lowSegs(), segs: a.segs(), cams: S.cameras.map((c) => ({ cam: c, model: a.camModel(c.modelId) })), doors, rooms: rooms.map((q, i) => ({ ...q, name: q.name || `Alan ${i + 1}` })), isOut: a.isOut, segsOut: withLeaves(a.segs(), doorLeaves((m.doors || []).filter((d) => d.exterior), 0)), h: S.analysis.targetH || 1, ppm: S.analysis.requiredPpm });
    if (r.error) { toast(r.error, 'warn', 6000); return; }
    const o = { no: 0, short: 1, yes: 2, none: 3 }; r.rooms.sort((p, q) => o[p.ok] - o[q.ok] || p.seen - q.seen); this.path = r; this.key = this._stamp(); this.show(0); this.render();
  }
  show(k) {
    const r = this.path.rooms[k]; this.sel = k; this.clear(); if (!r?.path.length) return; this.a.view3d();
    const bar = (s) => { let i = 0; while (i < r.path.length - 1) { let j = i; const v = r.path[i].s; while (j < r.path.length - 1 && r.path[j + 1].s === v) j++; const e = Math.min(j + 1, r.path.length - 1); if (e === i) break; if (v === s && e > i) { const pts = r.path.slice(i, e + 1).map((p) => new THREE.Vector3(p.x, 0.14, -p.y)); const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.min(500, pts.length * 2), 0.055, 8), new THREE.MeshBasicMaterial({ color: s ? '#16a34a' : '#dc2626', depthTest: false, transparent: true })); m.renderOrder = 30; this.g.add(m); } i = e; } };
    bar(true); bar(false);
    const dot = (p, c, R = 0.16) => { const m = new THREE.Mesh(new THREE.SphereGeometry(R, 20, 14), new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true })); m.position.set(p.x, 0.2, -p.y); m.renderOrder = 31; this.g.add(m); };
    dot(r.path[0], '#0f172a'); dot(r.path[r.path.length - 1], '#7c3aed'); if (r.first) dot(r.first, '#f59e0b', 0.2);
  }
  runFail() {
    const a = this.a, S = a.S(); if (!a.cov() || !S.cameras.length) { toast('Önce plan ve kamera ekleyin.', 'warn'); return; }
    this.fail = failureTest({ grid: a.grid(), cov: a.cov(), cams: S.cameras.map((c) => ({ cam: c, model: a.camModel(c.modelId) })), segs: a.segs(), h: S.analysis.targetH, exclude: a.exclude() });
    const base = a.faces(S.cameras); for (const f of this.fail) { const n = a.faces(S.cameras.filter((c) => c.id !== f.id)); f.doors = base.map((e, i) => (e.ok && !n[i].ok ? e.name : null)).filter(Boolean); }
    this.base = a.cov().stats.coveragePct; this.key = this._stamp(); this.render();
  }
  runDoor() {
    const a = this.a, S = a.S(), lv = doorLeaves(a.model()?.doors); if (!a.cov() || !S.cameras.length) { toast('Önce plan ve kamera ekleyin.', 'warn'); return; } if (!lv.length) { toast('Planda kapı bulunamadı.', 'warn'); return; }
    const sg = withLeaves(a.segs(), lv), c = a.coverWith(sg), b = a.cov(), f0 = a.faces(S.cameras), f1 = a.faces(S.cameras, sg);
    this.door = { n: lv.length, cov: c, before: b.stats, after: c.stats, cams: S.cameras.map((q) => ({ id: q.id, name: q.name, lost: b.perCam[q.id] - c.perCam[q.id], of: b.perCam[q.id] })).sort((p, q) => q.lost - p.lost), ent: f0.map((e, i) => ({ name: e.name, a: e.ok, b: f1[i].ok })) }; this.key = this._stamp(); this.doorOn = true; this.off = null; a.showCov(c); a.view3d(); this.render();
  }
  toggleOff(id) { this.doorOn = false; this.off = this.off === id ? null : id; this.a.previewWithout(this.off); this.render(); }

  render() {
    const p = $('#pathBox'), f = $('#failBox'), o = $('#doorBox'); if (!p) return; p.innerHTML = ''; f.innerHTML = ''; o.innerHTML = '';
    if (this.door) {
      const d = this.door, k = d.before.coveragePct - d.after.coveragePct, bad = d.ent.filter((e) => e.a && !e.b);
      o.append(h('div', { class: `aud ${k > 3 || bad.length ? 'warn' : 'ok'}` }, `Bütün kapılar açık kalırsa kapsama %${fmt(d.before.coveragePct, 1)} yerine %${fmt(d.after.coveragePct, 1)} olur.`), ...bad.map((e) => h('div', { class: 'aud fail' }, `✕ ${e.name}: açık kapı kanadı yüzü gizliyor.`)),
        h('table', { class: 'tbl' }, h('tr', {}, h('th', {}, 'Kamera'), h('th', {}, 'Kapıların gizlediği'), h('th', {}, 'Kendi alanı')), ...d.cams.map((c) => h('tr', {}, h('td', {}, c.name), h('td', {}, `${fmt(c.lost, 1)} m²`), h('td', {}, `${fmt(c.of, 1)} m²`)))),
        h('button', { onclick: () => { this.doorOn = !this.doorOn; this.off = null; this.a.showCov(this.doorOn ? d.cov : null); this.render(); } }, this.doorOn ? 'Normal haritaya dön' : 'Açık kapı haritasını göster'),
        h('div', { class: 'hint' }, `${d.n} kapı kanadı 70° açık ve 2,05 m yüksek kabul edildi. Kameranın önüne kanat geliyorsa kamerayı kapının öbür yanına alın.`));
    }
    if (this.path) {
      const l = this.path.rooms, n = (k) => l.filter((r) => r.ok === k).length, worst = l[0];
      p.append(h('div', { class: `aud ${worst.ok === 'no' ? 'fail' : worst.ok === 'short' ? 'warn' : 'ok'}` }, worst.ok === 'no' ? `✕ ${n('no')} odaya hiçbir kameraya görünmeden girilebiliyor.` : worst.ok === 'short' ? `! ${n('short')} odaya yalnız çok kısa süre görünerek girilebiliyor.` : '✓ Hiçbir odaya kameralara yakalanmadan girilemiyor.'),
        h('table', { class: 'tbl' }, h('tr', {}, h('th', {}, 'Hedef oda'), h('th', {}, 'Görülme'), h('th', {}, 'Yol'), h('th', {}, 'Sonuç')), ...l.map((r, k) => h('tr', { class: `click ${k === this.sel ? 'on' : ''}`, onclick: () => { this.show(k); this.render(); } }, h('td', {}, r.name), h('td', {}, r.ok === 'none' ? '-' : `${fmt(r.seen, 1)} sn`), h('td', {}, r.ok === 'none' ? '-' : `${fmt(r.len, 1)} m`), h('td', { class: `aud ${ST[r.ok][1]}` }, `${ST[r.ok][0]} ${ST[r.ok][2]}`)))),
        h('div', { class: 'hint' }, 'Satıra basınca yol 3B görünümde çizilir. Yeşil: kamera görüyor, kırmızı: görmüyor, turuncu nokta: ilk görüldüğü yer.'),
        h('div', { class: 'hint' }, `Kabul: kişi kameraların yerini biliyor, dış kapıdan giriyor ve ${fmt(WALK_V, 1)} m/sn yürüyor; ${SEEN_MIN} sn'den kısa görülme yeterli sayılmaz. Pencereden giriş hesaba katılmaz.`),
        h('button', { class: 'link', onclick: () => { this.path = null; this.clear(); this.render(); } }, 'Yolu kaldır'));
    }
    if (this.fail) {
      const w = this.fail[0];
      f.append(h('div', { class: `aud ${w.lost > 5 || w.doors.length ? 'warn' : 'ok'}` }, `En kritik kamera: ${w.name}. Bozulursa kapsama %${fmt(this.base, 1)} yerine %${fmt(w.pct, 1)} olur.`),
        h('table', { class: 'tbl' }, h('tr', {}, h('th', {}, 'Kamera'), h('th', {}, 'Kaybolan alan'), h('th', {}, 'Kalan kapsama'), h('th', {}, '')), ...this.fail.map((r) => h('tr', {}, h('td', {}, r.name, r.doors.length ? h('div', { class: 'aud fail small' }, 'girişte yüz tanınmaz') : null), h('td', {}, `${fmt(r.lost, 1)} m²`), h('td', {}, `%${fmt(r.pct, 1)}`), h('td', {}, h('button', { class: this.off === r.id ? 'primary' : '', onclick: () => this.toggleOff(r.id) }, this.off === r.id ? 'Geri al' : 'Göster'))))),
        h('div', { class: 'hint' }, 'Kaybolan alan: yalnız bu kameranın gördüğü yer. "Göster" haritayı o kamera yokmuş gibi çizer; projeyi değiştirmez.'));
    }
  }
  reportHTML() {
    this.check(); let o = ''; const cl = { ok: 'ok', warn: 'wrn', fail: 'bad', info: '' };
    if (this.path) o += `<h2>Gizli yol testi</h2><table><tr><th>Hedef oda</th><th class="r">Görülme süresi</th><th class="r">Yol</th><th>Sonuç</th></tr>${this.path.rooms.map((r) => `<tr><td>${esc(r.name)}</td><td class="r">${fmt(r.seen, 1)} sn</td><td class="r">${fmt(r.len, 1)} m</td><td class="${cl[ST[r.ok][1]]}">${ST[r.ok][2]}</td></tr>`).join('')}</table>`;
    if (this.fail) o += `<h2>Kamera arızası testi</h2><table><tr><th>Bozulan kamera</th><th class="r">Kaybolan alan</th><th class="r">Kalan kapsama</th></tr>${this.fail.map((r) => `<tr><td>${esc(r.name)}${r.doors.length ? ' <span class="bad">girişte yüz tanınmaz</span>' : ''}</td><td class="r">${fmt(r.lost, 1)} m²</td><td class="r">%${fmt(r.pct, 1)}</td></tr>`).join('')}</table>`;
    if (this.door) o += `<h2>Açık kapı testi</h2><p>Bütün kapılar açıkken kapsama %${fmt(this.door.after.coveragePct, 1)} (normalde %${fmt(this.door.before.coveragePct, 1)}).</p>`;
    return o;
  }

  // -------------------------------------------------------------- montaj föyü
  async sheet() {
    const a = this.a, S = a.S(), all = a.allCams(); if (!all.length) { toast('Önce plan ve kamera ekleyin.', 'warn'); return; }
    const v = await ask({ title: 'Montaj föyü', text: 'Kurulum ekibinin sahada elinde tutacağı liste hazırlanır.', ok: 'Hazırla', fields: [{ key: 'base', label: 'Kamera ağının ilk üç bölümü', value: S.report.ipBase || '192.168.1', hint: 'Örnek: 192.168.1 yazılırsa kayıt cihazı 192.168.1.100, kameralar 192.168.1.101 ve sonrası olur.' }, { key: 'team', label: 'Kurulumu yapacak kişi (isteğe bağlı)', value: S.report.team || '' }] });
    if (!v) return; const base = String(v.base || '').trim().replace(/\.$/, ''); if (!validBase(base)) { toast('Yerel ağ adresi yazın: 192.168.x, 10.x.x ya da 172.16–31.x', 'warn', 6000); return; }
    S.report.ipBase = base; S.report.team = v.team; await a.saveSheet(this.sheetHTML(all, base, v.team));
  }
  sheetHTML(all, base, team) {
    const a = this.a, S = a.S(), ip = ipPlan(all, base), box = '<span class="k"></span>', rt = a.routes(), sys = a.sys(), date = new Date().toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' });
    const card = (c, i) => { const m = a.getModel(c.modelId), w = c.walls ? wallPosition(c, c.walls) : null, r = rt.get(c.id), pos = w ? `En yakın duvara ${fmt(w.d, 2)} m; o duvarın uçlarına ${fmt(w.a, 2)} m ve ${fmt(w.b, 2)} m` : '-';
      return `<div class="c"><div class="hd"><b>${esc(c.label)}</b> ${esc(m.name)}${c.room ? ` · ${esc(c.room)}` : ''}</div><div class="bd"><img src="${safeImg(c.img)}"><table>
<tr><td>Yer</td><td>${pos}</td><td>Yükseklik</td><td><b>${fmt(c.height, 2)} m</b></td></tr>
<tr><td>Eğim (aşağı)</td><td><b>${m.hfov >= 359.9 ? '-' : `${Math.round(c.tilt)}°`}</b></td><td>Yön (plan, sağ = 0°)</td><td>${m.hfov >= 359.9 ? '360°' : `${Math.round(((c.yaw % 360) + 360) % 360)}°`}</td></tr>
<tr><td>Kablo</td><td>${r ? `${fmt(r.link, 1)} m Cat6, ${r.holes} duvar geçişi` : m.wifi ? 'Wi-Fi' : '-'}</td><td>NVR portu</td><td>${r ? i + 1 : '-'}</td></tr>
<tr><td>IP adresi</td><td><b>${ip.cams.get(c.id)}</b></td><td>Seri no</td><td class="ln"></td></tr>
<tr><td colspan="4">${box} Takıldı ${box} Yön ayarlandı ${box} Kablo testi ${box} Görüntü geldi ${box} Şifre değiştirildi ${box} Gece kontrolü</td></tr></table></div></div>`; };
    return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>${esc(S.name)} - Montaj föyü</title><style>
body{font:13.5px/1.4 'Segoe UI',Arial,sans-serif;color:#0f172a;max-width:1000px;margin:20px auto;padding:0 20px}h1{margin:0;font-size:24px}h2{font-size:17px;margin:18px 0 6px}.m{color:#64748b}
.c{border:1px solid #cbd5e1;border-radius:8px;margin:10px 0;page-break-inside:avoid;overflow:hidden}.hd{background:#eff5ff;padding:6px 10px;font-size:15px}.bd{display:flex;gap:10px;padding:8px}.bd img{width:240px;align-self:center;border-radius:5px}.bd table{flex:1;border-collapse:collapse}
td{border-bottom:1px solid #e2e8f0;padding:5px 7px}td.ln{min-width:90px;border-bottom:1px solid #64748b}.k{display:inline-block;width:13px;height:13px;border:1.5px solid #334155;border-radius:2px;margin:0 3px 0 8px;vertical-align:-2px}img.p{width:100%;border:1px solid #cbd5e1;border-radius:8px}.s{display:flex;gap:40px;margin-top:26px}.s div{flex:1;border-top:1px solid #334155;padding-top:4px}
@media print{body{margin:0}}</style></head><body><h1>Montaj föyü</h1><div class="m">${esc(S.name)} · ${date} · ${all.length} kamera${team ? ` · Kurulum: ${esc(team)}` : ''}</div>
<h2>Kamera yerleri</h2><img class="p" src="${safeImg(a.plan())}">
<h2>Kayıt cihazı</h2><table style="width:100%;border-collapse:collapse"><tr><td>Cihaz</td><td>${sys ? esc(sys.nvr.id) : '-'}</td><td>IP adresi</td><td><b>${ip.nvr}</b></td><td>Disk</td><td>${sys ? `${sys.disk.count} × ${sys.disk.tb} TB` : '-'}</td></tr><tr><td colspan="6">${box} Dolap takıldı ${box} Disk tanındı ${box} Saat ayarlandı ${box} Kayıt başladı ${box} Şifre değiştirildi</td></tr></table>
<h2>Kameralar</h2>${all.map(card).join('')}
<p class="m">IP adresleri öneridir; modemde bu aralık kullanılıyorsa başka bir aralık seçin. Şifreleri bu kâğıda yazmayın.</p><div class="s"><div>Kurulumu yapan / imza</div><div>Teslim alan / imza</div></div></body></html>`;
  }
}
