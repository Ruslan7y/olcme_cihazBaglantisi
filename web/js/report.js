// Malzeme listesi, depolama / NVR / switch / kablo tahmini ve HTML rapor.
import { DORI } from './coverage.js';
import { focalPx, DEG } from './geometry.js';
import { fmt, safeImg } from './ui.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function doriDistances(model) {
  // px/m eşiğine ulaşılan en uzak eğik mesafe (m)
  return DORI.slice(0, 4).map((l) => {
    const d = focalPx(model) / l.min;
    return { name: l.name, ppm: l.min, d };
  });
}

/** Malzeme ve altyapı hesabı. */
export function bill(cameras, getModel, { days = 30, hours = 24, cabinet = null, bounds = null } = {}) {
  const byModel = new Map();
  let storageGB = 0, cable = 0;
  const cab = cabinet || (bounds ? { x: (bounds.minx + bounds.maxx) / 2, y: (bounds.miny + bounds.maxy) / 2 } : { x: 0, y: 0 });
  const perCam = cameras.map((c) => {
    const m = getModel(c.modelId);
    const e = byModel.get(m.id) || { model: m, count: 0 };
    e.count++; byModel.set(m.id, e);
    const gb = (m.bitrate * 3600 * hours * days) / 8 / 1000; // Mbps -> GB
    storageGB += gb;
    // Kaba kablo tahmini: kabinden dik açılı (Manhattan) güzergah + %15 pay + iniş + 3 m servis payı
    const len = (Math.abs(c.x - cab.x) + Math.abs(c.y - cab.y)) * 1.15 + c.height + 3;
    cable += len;
    return { cam: c, model: m, gb, cable: len };
  });
  const n = cameras.length;
  const nvr = [4, 8, 16, 32, 64, 128].find((k) => k >= n) || Math.ceil(n / 64) * 64;
  const ports = n <= 8 ? [8] : n <= 16 ? [16] : n <= 24 ? [24] : Array(Math.ceil(n / 24)).fill(24);
  const tb = (storageGB * 1.1) / 1000; // %10 pay
  const hdd = [2, 4, 6, 8, 10, 12, 16, 20].find((s) => s >= tb);
  const disks = hdd ? `1 × ${hdd} TB` : `${Math.ceil(tb / 20)} × 20 TB`;
  return {
    models: [...byModel.values()], perCam, days, hours, storageGB, storageTB: tb, disks, nvr,
    switches: ports, poeW: n * 8, cable, cableBoxes: Math.ceil(cable / 305), cabinet: cab,
  };
}

/** Kapsama haritası + duvarlar + kameraların bulunduğu üstten plan resmi. */
export function planImage(model, cov, grid, cameras, getModel, cabinet, { cabling = null, remoteSw = [], entrances = [], plates = [], names = [] } = {}) {
  const maxSide = 1500;
  const k = Math.min(maxSide / grid.W, maxSide / grid.H, 12);
  const c = document.createElement('canvas');
  c.width = Math.round(grid.W * k); c.height = Math.round(grid.H * k);
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingEnabled = false;
  if (cov) g.drawImage(cov.canvas, 0, 0, c.width, c.height);
  const top = grid.y0 + grid.H * grid.cell;
  const P = (x, y) => [((x - grid.x0) / grid.cell) * k, ((top - y) / grid.cell) * k];
  g.strokeStyle = '#1f2937'; g.lineWidth = Math.max(1.5, 0.1 / grid.cell * k);
  g.lineCap = 'round';
  g.beginPath();
  for (const w of model.walls) { const [a, b] = P(w.x1, w.y1), [u, v] = P(w.x2, w.y2); g.moveTo(a, b); g.lineTo(u, v); }
  g.stroke();
  // kablo tavaları (kalınlık = kablo sayısı) ve 90 m'yi aşan hatlar
  if (cabling) {
    g.lineCap = 'butt';
    for (const tr of cabling.trays) {
      const [a, b] = P(tr.a[0], tr.a[1]), [u, v] = P(tr.b[0], tr.b[1]);
      g.strokeStyle = 'rgba(2,132,199,0.85)'; g.lineWidth = 2 + Math.min(tr.n, 10) * 0.6;
      g.beginPath(); g.moveTo(a, b); g.lineTo(u, v); g.stroke();
    }
    g.setLineDash([6, 4]);
    for (const r of cabling.routes) {
      if (r.ok) continue;
      g.strokeStyle = '#dc2626'; g.lineWidth = 2;
      g.beginPath();
      r.pts.forEach(([x, y], k) => { const [a, b] = P(x, y); if (k) g.lineTo(a, b); else g.moveTo(a, b); });
      g.stroke();
    }
    g.setLineDash([]);
  }
  for (const e of entrances) {
    const [x, y] = P(e.x, e.y);
    g.strokeStyle = e.ok ? '#16a34a' : '#f59e0b'; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, Math.max(8, (1.0 / grid.cell) * k), 0, Math.PI * 2); g.stroke();
  }
  for (const pl of plates) {
    const [x, y] = P(pl.x, pl.y);
    const a = -pl.dir * DEG, L = Math.max(18, (2 / grid.cell) * k);
    g.strokeStyle = pl.ok ? '#16a34a' : '#dc2626'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x - Math.cos(a) * L, y - Math.sin(a) * L); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke();
    g.fillStyle = '#ffffff'; g.fillRect(x - 12, y - 5, 24, 10); g.strokeRect(x - 12, y - 5, 24, 10);
    g.fillStyle = '#0f172a'; g.font = '600 12px Segoe UI, Arial'; g.fillText(pl.name, x + 14, y + 4);
  }
  for (const sw of remoteSw) {
    const [x, y] = P(sw.x, sw.y);
    g.fillStyle = '#16a34a'; g.fillRect(x - 6, y - 6, 12, 12);
  }
  g.font = '600 15px Segoe UI, Arial'; g.fillStyle = '#94a3b8'; g.textAlign = 'center';
  for (const q of names) { const [x, y] = P(q.x, q.y); g.fillText(q.name, x, y); }
  g.textAlign = 'left'; g.font = '600 13px Segoe UI, Arial';
  for (const cam of cameras) {
    const [x, y] = P(cam.x, cam.y);
    const m = getModel(cam.modelId);
    g.fillStyle = '#1e3a8a';
    g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill();
    if (m.hfov < 359.9) {
      const a = -cam.yaw * DEG;
      g.strokeStyle = '#1e3a8a'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 18, y + Math.sin(a) * 18); g.stroke();
    }
    g.fillStyle = '#0f172a'; g.fillText(cam.name, x + 9, y - 8);
  }

  if (cabinet) {
    const [x, y] = P(cabinet.x, cabinet.y);
    g.fillStyle = '#7c3aed'; g.fillRect(x - 7, y - 7, 14, 14);
    g.fillText('NVR', x + 10, y + 4);
  }
  // plan çevresine kırp (ızgaranın kapı-kapatma payı boşluğunu at)
  const pad = (grid.outdoorCount ? 7.5 : 1.5);
  const b = model.bounds;
  const [ax, ay] = P(b.minx - pad, b.maxy + pad), [bx, by] = P(b.maxx + pad, b.miny - pad);
  const sx = Math.max(0, Math.floor(ax)), sy = Math.max(0, Math.floor(ay));
  const sw = Math.min(c.width, Math.ceil(bx)) - sx, sh = Math.min(c.height, Math.ceil(by)) - sy;
  if (sw > 20 && sh > 20 && (sw < c.width || sh < c.height)) {
    const o = document.createElement('canvas');
    o.width = sw; o.height = sh;
    o.getContext('2d').drawImage(c, sx, sy, sw, sh, 0, 0, sw, sh);
    return o.toDataURL('image/png');
  }
  return c.toDataURL('image/png');
}

export function reportHTML({ project, sourceText, stats, required, cameras, getModel, bom, planPng, view3d, rooms, perCamArea, leak, labels = [], infra = null, views = [], floors = null, smartHTML = '', totals = null, customer = null, company = '' }) {
  const date = new Date().toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' });
  const lv = DORI.map((l) => `<tr><td><span class="sw" style="background:rgb(${l.color.join(',')})"></span>${esc(l.name)}</td><td>${l.key === 'weak' ? '&lt; 25' : `≥ ${l.min}`}</td><td>${fmt(stats.levels[l.key], 1)} m²</td></tr>`).join('');
  const camRows = cameras.map((c) => {
    const m = getModel(c.modelId);
    return `<tr><td>${esc(c.name)}</td><td>${esc(m.name)}</td><td>${fmt(c.x, 2)} ; ${fmt(c.y, 2)}</td><td>${fmt(c.height, 2)} m</td><td>${Math.round(c.yaw)}°</td><td>${m.hfov >= 359.9 ? '-' : `${Math.round(c.tilt)}°`}</td><td>${fmt(perCamArea[c.id] || 0, 1)} m²</td></tr>`;
  }).join('');
  const bomRows = bom.models.map((e) => `<tr><td>${esc(e.model.name)}</td><td>${esc(e.model.resW)}×${esc(e.model.resH)}, ${esc(e.model.hfov)}°</td><td>${e.count}</td></tr>`).join('');
  const roomHtml = rooms && rooms.some((q) => q.photos.length) ? `<h2>Odalar ve fotoğraflar</h2>${rooms.map((r) => `
    <div class="room"><h3>${esc(r.name)} <small>${esc(r.kind)} · ${r.poly ? `${r.poly.length} duvar, ölçülü` : `${fmt(r.w, 2)} × ${fmt(r.d, 2)} m`} · tavan ${fmt(r.h, 2)} m</small></h3>
    <div class="photos">${r.photos.map(safeImg).filter(Boolean).map((p) => `<img src="${p}">`).join('') || '<span class="muted">Fotoğraf eklenmedi.</span>'}</div></div>`).join('')}` : '';
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>${esc(project)} - Kamera Yerleşim Raporu</title>
<style>
body{font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;max-width:1000px;margin:24px auto;padding:0 24px;line-height:1.45}
h1{margin:0 0 4px;font-size:26px}h2{margin-top:28px;border-bottom:2px solid #e2e8f0;padding-bottom:4px;font-size:19px}
.muted{color:#64748b}.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:14px 0}
.card{border:1px solid #e2e8f0;border-radius:8px;padding:10px}.card b{display:block;font-size:22px}
table{border-collapse:collapse;width:100%;font-size:13.5px}td,th{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left}th{background:#f8fafc}
.sw{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}
table.cust{margin:14px 0}table.cust td{vertical-align:top;border:1px solid #e2e8f0;width:50%}tr.sec td{background:#f8fafc}
img.plan{width:100%;border:1px solid #e2e8f0;border-radius:8px}.photos{display:flex;flex-wrap:wrap;gap:8px}.photos img{height:150px;border-radius:6px}
.warn{background:#fff7ed;border:1px solid #fdba74;padding:8px 12px;border-radius:6px}
.views{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}.view{page-break-inside:avoid}.pair{display:flex;gap:6px;margin-top:4px}.pair img{width:100%;min-width:0;flex:1;border-radius:6px;border:1px solid #e2e8f0}
.ok{color:#15803d}.bad{color:#b91c1c}.wrn{color:#b45309}td.r,th.r{text-align:right;white-space:nowrap}tr.tot td{font-weight:700;border-top:2px solid #94a3b8}
.st{display:inline-block;width:18px;height:18px;border-radius:50%;color:#fff;text-align:center;font-size:12px;line-height:18px;font-weight:700;margin-right:6px}
.st-ok{background:#16a34a}.st-warn{background:#f59e0b}.st-fail{background:#dc2626}.st-info{background:#64748b}
@media print{body{margin:0}h2{page-break-after:avoid}.room{page-break-inside:avoid}}
</style></head><body>
<h1>${esc(project)}</h1><div class="muted">Kamera yerleşimi ve kör nokta analizi · ${date} · Kaynak: ${esc(sourceText)}</div>
${company || customer?.name || customer?.address || customer?.phone ? `<table class="cust"><tr><td>${company ? `<span class="muted">Hazırlayan</span><br><b>${esc(company)}</b>` : ''}</td><td><span class="muted">Müşteri</span><br><b>${esc(customer?.name || '-')}</b>${customer?.phone ? `<br>${esc(customer.phone)}` : ''}${customer?.address ? `<br>${esc(customer.address)}` : ''}</td></tr></table>` : ''}
${cameras.length ? `<div class="cards">
<div class="card"><span class="muted">Kapsama</span><b>%${fmt(stats.coveragePct, 1)}</b></div>
<div class="card"><span class="muted">${esc(required.name)} seviyesi (≥${required.min} px/m)</span><b>%${fmt(stats.requiredPct, 1)}</b></div>
<div class="card"><span class="muted">Kör nokta</span><b>${fmt(stats.blindArea, 1)} m²</b></div>
<div class="card"><span class="muted">Kamera</span><b>${cameras.length}</b></div></div>` : ''}
${leak ? '<p class="warn">Not: İç alan otomatik bulunamadı (dış duvarda geniş boşluk). Hesap, planın kapladığı dikdörtgen üzerinden yapıldı.</p>' : ''}
${cameras.length ? `<h2>Kapsama haritası</h2><img class="plan" src="${safeImg(planPng)}">
<p class="muted">Kırmızı alanlar hiçbir kameranın görmediği kör noktalardır. Renkler EN 62676-4 DORI seviyelerine göre piksel yoğunluğunu gösterir. İzlenen alan: ${fmt(stats.interiorArea, 1)} m², birden fazla kameranın gördüğü alan: ${fmt(stats.multiArea, 1)} m².</p>
<table><tr><th>Seviye</th><th>px/m</th><th>Alan</th></tr>${lv}<tr><td><span class="sw" style="background:rgb(214,48,49)"></span>Kör nokta</td><td>0</td><td>${fmt(stats.blindArea, 1)} m²</td></tr></table>` : `<h2>Plan</h2><img class="plan" src="${safeImg(planPng)}">`}
${floors ? `<h2>Katlar</h2><table><tr><th>Kat</th><th class="r">Kot</th><th class="r">Kamera</th><th class="r">Kapsama</th><th class="r">Kör nokta</th></tr>${floors.map((f) => `<tr><td>${esc(f.name)}</td><td class="r">+${fmt(f.elev, 2)} m</td><td class="r">${f.empty ? '-' : f.cams}</td><td class="r">${f.empty ? 'plan yok' : `%${fmt(f.stats.requiredPct, 1)}`}</td><td class="r">${f.empty ? '-' : `${fmt(f.stats.blindArea, 1)} m²`}</td></tr>`).join('')}</table>
${floors.filter((f) => !f.empty).map((f) => `<h3>${esc(f.name)}</h3><img class="plan" src="${safeImg(f.png)}">`).join('')}` : ''}
${view3d ? `<h2>3B görünüm</h2><img class="plan" src="${safeImg(view3d)}">` : ''}
${cameras.length ? `<h2>Kameralar</h2><table><tr><th>Ad</th><th>Model</th><th>Konum (x ; y)</th><th>Yükseklik</th><th>Yön</th><th>Eğim</th><th>Kapsadığı alan</th></tr>${camRows}</table>` : ''}
${views.length ? `<h2>Kamera görüntüleri</h2><p class="muted">Her kameranın konumu, yönü, eğimi ve görüş açısıyla 3B modelden hesaplanan görüntüsü${views.some((v) => v.photo) ? '; sağda sahada çekilen fotoğraf' : ''}.</p>
<div class="views">${views.map((v) => `<div class="view"><b>${esc(v.name)}</b> <span class="muted">${esc(v.model)}</span><div class="pair"><img src="${safeImg(v.img)}">${safeImg(v.photo) ? `<img src="${safeImg(v.photo)}">` : ''}</div></div>`).join('')}</div>` : ''}
${infra ? infraHTML(infra, cameras, getModel, smartHTML, totals) : `<h2>Malzeme listesi</h2><table><tr><th>Kamera modeli</th><th>Özellik</th><th>Adet</th></tr>${bomRows}</table>`}
<p class="muted">Kamera, NVR ve disk özellikleri Hikvision veri sayfalarından alınmıştır; fiyatlar tahminidir. Araç öneri üretir, keşfin yerine geçmez: mobilya, cam, aydınlatma ve kolonlar planda görünmeyebilir; kablo güzergâhı sahada doğrulanmalıdır.</p>
${labels.length ? `<h2>Alanlar</h2><table><tr><th>Alan</th><th>Büyüklük</th></tr>${labels.map((l) => `<tr><td>${esc(l.text)}</td><td>${fmt(l.area || 0, 1)} m²</td></tr>`).join('')}</table>` : ''}
${roomHtml}
</body></html>`;
}


const money = (v) => `${fmt(v, Math.abs(v % 1) > 0.004 ? 2 : 0)} ₺`, money2 = (v) => `${fmt(v, 2)} ₺`;

/** Rapor bölümleri: denetim, altyapı (kablo, NVR, disk, PoE, UPS), kablo listesi, teklif. */
function infraHTML(inf, cameras, getModel, smartHTML = '', tot = null) {
  const { sys, cabling, remoteSw, totals, quote, audit, entrances, privacy, plates = [] } = inf;
  const ic = { ok: '✓', warn: '!', fail: '✕', info: 'i' };
  const n = (k) => audit.filter((a) => a.status === k).length;
  const auditRows = audit.map((a) => `<tr><td><span class="st st-${a.status}">${ic[a.status]}</span>${esc(a.title)}${a.detail ? `<br><span class="muted">${esc(a.detail)}</span>` : ''}</td></tr>`).join('');
  const sysRows = sys ? `
<tr><td>NVR</td><td>${sys.nvrCount > 1 ? `${sys.nvrCount} × ` : ''}${esc(sys.nvr.id)} — ${sys.nvr.ch} kanal, ${sys.nvr.bw} Mbps gelen bant, ${sys.nvr.poePorts} PoE port (≤${sys.nvr.poeBudget} W), ${sys.nvr.sata} disk yuvası</td></tr>
<tr><td>Kayıt</td><td>${fmt(sys.bwMbps, 0)} Mbps toplam · ${esc(sys.days)} gün × ${esc(sys.hours)} saat · kayıt oranı %${esc(sys.motionPct)} → ${fmt(sys.needTB, 2)} TB (%10 pay dahil)</td></tr>
<tr><td>Disk</td><td>${sys.disk.count} × ${sys.disk.tb} TB güvenlik diski → ~${fmt(sys.retentionDays, 0)} gün kayıt</td></tr>
<tr><td>PoE</td><td>Toplam ${fmt(sys.poeW, 1)} W (veri sayfası en yüksek değerleri) · NVR üzerinde ${sys.onNvr} kamera ${fmt(sys.onNvrW, 1)} W${sys.extCams ? ` · kabinde ek PoE switch (${sys.switches.map((p) => `${p} port`).join(' + ')}, ≥${sys.switchBudget} W)` : ''}${sys.atCount ? ` · ${sys.atCount} kamera PoE+ (802.3at)` : ''}</td></tr>
<tr><td>UPS</td><td>${sys.ups} VA (yaklaşık ${fmt(sys.loadW, 0)} W yük için)</td></tr>` : '';
  const cabRows = cabling ? [...cabling.routes].sort((a, b) => b.link - a.link).map((r) => `<tr><td>${esc(inf.camName(r.camId))}</td><td class="r">${fmt(r.horiz, 1)} m</td><td class="r">${fmt(r.link, 1)} m</td><td class="r">${r.holes}</td><td class="${r.ok ? 'ok' : 'bad'}">${r.ok ? 'uygun' : '90 m üstü → ara switch'}</td></tr>`).join('') : '';
  const qRow = (l) => `<tr><td>${esc(l.name)}${l.note ? `<br><span class="muted">${esc(l.note)}</span>` : ''}</td><td class="r">${fmt(l.qty, 0)}</td><td class="r">${l.unit === null ? '<span class="wrn">fiyat girilmedi</span>' : money(l.unit)}</td><td class="r">${l.unit === null ? '-' : money(l.total)}</td></tr>`, sec = (t, l) => (l.length ? `<tr class="sec"><td colspan="4"><b>${t}</b></td></tr>${l.map(qRow).join('')}` : ''), qRows = sec('Kamera sistemi', quote.filter((l) => !l.smart)) + sec('Akıllı ev', quote.filter((l) => l.smart));
  const sum = (t, v, c = '') => `<tr class="${c}"><td>${t}</td><td></td><td></td><td class="r">${money2(v)}</td></tr>`, pc = (v) => fmt(v, v % 1 ? 1 : 0);
  const ent = entrances.length ? `<p>Girişler: ${entrances.map((e) => `${esc(e.name)} — <span class="${e.ok ? 'ok' : 'bad'}">${e.ok ? 'yüz tanımlanıyor' : 'yüz tanımlanamıyor'}</span> (%${fmt(e.pct, 0)})`).join(' · ')}</p>` : '';
  const plt = plates.length ? `<h3>Plaka okuma noktaları</h3><table><tr><th>Nokta</th><th>Durum</th><th>Kamera</th><th class="r">Plaka genişliği</th><th class="r">Yatay / dikey açı</th></tr>${plates.map((p) => `<tr><td>${esc(p.name)}</td><td class="${p.ok ? 'ok' : 'bad'}">${p.ok ? 'okunuyor' : 'okunamıyor'}</td><td>${p.best ? esc(inf.camName(p.best.camId)) : '-'}</td><td class="r">${p.best ? `${Math.round(p.best.px)} px` : '-'}</td><td class="r">${p.best ? `${Math.round(p.best.hAng)}° / ${Math.round(p.best.vAng)}°` : '-'}</td></tr>`).join('')}</table><p class="muted">Ölçüt (Hikvision ANPR kılavuzları): 52 cm plaka için en az 130 px (≈250 px/m), plakaya bakış ile araç yönü arasındaki yatay açı ve dikey açı en çok 30°.</p>` : '';
  const prv = privacy.length ? `<p>Mahremiyet alanları (izlenmez): ${privacy.map((z) => esc(z.name)).join(', ')}</p>` : '';
  return `
<h2>Proje denetimi</h2>
<p><span class="ok">✓ ${n('ok')} uygun</span> · <span class="wrn">! ${n('warn')} uyarı</span> · <span class="bad">✕ ${n('fail')} hata</span></p>
<table>${auditRows}</table>${ent}${prv}${plt}
<h2>Altyapı</h2>
<table>${sysRows}
<tr><td>Kablo</td><td>${fmt(totals.total, 0)} m Cat6 (${totals.boxes} × 305 m kutu) · ${fmt(totals.tray, 0)} m kanal / tava · ${totals.holes} duvar geçişi · en uzun hat ${fmt(totals.longest, 1)} m${remoteSw.length ? ` · ${remoteSw.length} ara PoE switch` : ''}</td></tr>
</table>
${cabRows ? `<h3>Kamera kablo listesi</h3><table><tr><th>Kamera</th><th class="r">Yatay güzergâh</th><th class="r">Kalıcı hat</th><th class="r">Duvar geçişi</th><th>Durum</th></tr>${cabRows}</table>
<p class="muted">Güzergâh tavan seviyesinde, duvar diplerindeki kanal/tava boyunca dik açılarla hesaplanmıştır; ortak hatlar tek tavada birleşir (plan resminde mavi, kalınlık kablo sayısını gösterir). Kalıcı hat = yatay güzergâh (+%5) + tavana çıkış/iniş + servis payları. ANSI/TIA-568'e göre kalıcı hat en fazla 90 m, yama kablolarıyla kanal en fazla 100 m olabilir.</p>` : ''}
${smartHTML}
<h2>Teklif</h2>
<table><tr><th>Kalem</th><th class="r">Adet</th><th class="r">Birim</th><th class="r">Tutar</th></tr>${qRows}${sum('Ara toplam', tot.sub)}${tot.disc ? sum(`İndirim (%${pc(tot.discPct)})`, -tot.disc) : ''}${sum(`KDV (%${pc(tot.kdvPct)})`, tot.kdv)}${sum('Genel toplam', tot.total, 'tot')}</table>${tot.missing ? `<p class="warn">${tot.missing} kalemin fiyatı girilmedi; toplam bu kalemleri içermez.</p>` : ''}`;
}
