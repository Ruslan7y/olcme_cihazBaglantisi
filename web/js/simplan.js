// Senaryoların hesabı: kişinin yürüyeceği yol, sensörlerin onu gerçekten gördüğü an, kameraların görüşü ve olay sırası.
import { DEVICES, isSeen } from './smart.js';
import { wallsToSegs, pointInPolygon } from './geometry.js';

/** Duvar ve eşyalardan kaçınan en kısa yürüme yolu (10 cm ızgara, Dijkstra). */
export function walkPath(m, low, a, b, pad = 6) {
  const c = 0.1, B = m.bounds, x0 = Math.min(B.minx, a.x, b.x) - pad, y0 = Math.min(B.miny, a.y, b.y) - pad, W = Math.ceil((Math.max(B.maxx, a.x, b.x) + pad - x0) / c), H = Math.ceil((Math.max(B.maxy, a.y, b.y) + pad - y0) / c);
  if (W * H > 4e6) return null;
  const blk = new Uint8Array(W * H), mark = (sg, r, v) => { for (let k = 0; k < sg.length; k += 4) { const [ax, ay, bx, by] = [sg[k], sg[k + 1], sg[k + 2], sg[k + 3]], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9; const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - x0) / c)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + r - x0) / c)), j0 = Math.max(0, Math.floor((Math.min(ay, by) - r - y0) / c)), j1 = Math.min(H - 1, Math.ceil((Math.max(ay, by) + r - y0) / c)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const X = x0 + i * c, Y = y0 + j * c, t = Math.max(0, Math.min(1, ((X - ax) * dx + (Y - ay) * dy) / L2)); if ((X - ax - t * dx) ** 2 + (Y - ay - t * dy) ** 2 < r * r) blk[j * W + i] = Math.max(blk[j * W + i], v); } } };
  const walls = wallsToSegs(m.walls.filter((w) => w.kind !== 'lintel').concat(m.glass || []));
  mark(walls, 0.45, 1); mark(low, 0.2, 2); mark(walls, 0.24, 3);
  const cell = (p) => { let i = Math.round((p.x - x0) / c), j = Math.round((p.y - y0) / c), bst = null; for (let r = 0; r < 12 && !bst; r++) for (let q = -r; q <= r; q++) for (let s = -r; s <= r; s++) { if (Math.max(Math.abs(q), Math.abs(s)) !== r) continue; const k = (j + q) * W + i + s; if (j + q >= 0 && j + q < H && i + s >= 0 && i + s < W && blk[k] < 2 && !bst) bst = k; } return bst; };
  const s = cell(a), e = cell(b); if (s === null || e === null || s === undefined || e === undefined) return null;
  const dist = new Float64Array(W * H).fill(Infinity), prev = new Int32Array(W * H).fill(-1), heap = [[0, s]]; dist[s] = 0;
  const push = (n) => { heap.push(n); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[i][0] <= heap[k][0]) break; [heap[i], heap[k]] = [heap[k], heap[i]]; i = k; } } return t; };
  const COST = [1, 2.5, 7];
  while (heap.length) { const [d, k] = pop(); if (d > dist[k]) continue; if (k === e) break; const i = k % W, j = (k - i) / W; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { if (!q && !p) continue; const I = i + p, J = j + q; if (I < 0 || J < 0 || I >= W || J >= H) continue; const n = J * W + I; if (blk[n] === 3) continue; const nd = d + (q && p ? 1.4142 : 1) * COST[blk[n]]; if (nd < dist[n]) { dist[n] = nd; prev[n] = k; push([nd, n]); } } }
  if (!Number.isFinite(dist[e])) return null;
  const cells = []; for (let k = e; k !== -1; k = prev[k]) cells.push(k); cells.reverse();
  const P = (k) => ({ x: x0 + (k % W) * c, y: y0 + Math.floor(k / W) * c });
  const free = (k1, k2) => { const p = P(k1), q = P(k2), n = Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 0.05), lim = Math.max(blk[k1], blk[k2]); for (let i = 1; i < n; i++) { const X = Math.round((p.x + ((q.x - p.x) * i) / n - x0) / c), Y = Math.round((p.y + ((q.y - p.y) * i) / n - y0) / c); if (blk[Y * W + X] > lim) return false; } return true; };
  const out = [cells[0]]; let i = 0; while (i < cells.length - 1) { let j = Math.min(cells.length - 1, i + 120); while (j > i + 1 && !free(cells[i], cells[j])) j--; out.push(cells[j]); i = j; }
  return out.map(P);
}

/** Yolu zaman örneklerine çevirir. */
export function timeline(pts, v, t0 = 0) {
  const s = [{ t: t0, ...pts[0], s: 0 }]; let t = t0, d = 0;
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(L / 0.1)); for (let k = 1; k <= n; k++) { d += L / n; t += L / n / v; s.push({ t, x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, s: d }); } }
  return s;
}

/**
 * Senaryoyu planlar. ctx: {devs, model, low, segs, rooms:[{name, kind, poly, c}], door: {x, y, dir}, cams: [{id, name, sees(x, y)}], wallH}
 * Dönen: {duration, person: {kind, track}, events: [{t, text, from, to, ok, fx}], start}
 */
export function planScenario(id, ctx) {
  const { devs, rooms, door } = ctx, ev = [], T = (type) => devs.filter((d) => [].concat(type).includes(d.type)), one = (type, near) => { const l = T(type); return near ? l.sort((a, b) => Math.hypot(a.x - near.x, a.y - near.y) - Math.hypot(b.x - near.x, b.y - near.y))[0] : l[0]; };
  const hub = one(['hub', 'hubHA']), relays = T(['anahtar', 'anahtarL']), inLamps = relays.filter((d) => !d.outLamp), outLamps = relays.filter((d) => d.outLamp), curt = T('perde'), sirens = T('siren'), lock = one('kilit'), vals = T('vana'), irs = T('klima'), plugs = T('priz');
  const near = (l, p) => [...l].sort((a, b) => Math.hypot(a.lamp[0] - p.x, a.lamp[1] - p.y) - Math.hypot(b.lamp[0] - p.x, b.lamp[1] - p.y))[0];
  const add = (t, text, o = {}) => ev.push({ t, text, ok: true, ...o }), miss = (t, text, need) => ev.push({ t, text, ok: false, need });
  const room = (k) => rooms.filter((r) => k.includes(r.kind)).sort((a, b) => b.area - a.area)[0];
  const living = room(['salon', 'satis', 'depo']) || [...rooms].sort((a, b) => b.area - a.area)[0], bed = room(['yatak', 'cocuk']) || living, hall = room(['koridor']);
  const R = (door?.dir || 0) * Math.PI / 180, n = { x: Math.cos(R), y: Math.sin(R) }, at = (k) => ({ x: door.x + n.x * k, y: door.y + n.y * k });
  const lampIn = (r) => (r ? near(inLamps.filter((l) => pointInPolygon(l.lamp[0], l.lamp[1], r.poly)), { x: r.c[0], y: r.c[1] }) : null), low = ctx.low || [], path = (a, b) => walkPath(ctx.model, low, a, b), C = (r) => ({ x: r.c[0], y: r.c[1] });
  const act = (list, a) => list.filter(Boolean).map((d) => ({ id: d.id, ...a }));
  /** Yol boyunca her hareket sensörünün kişiyi ilk gördüğü an. */
  const seen = (track, list) => list.map((d) => ({ d, p: track.find((q) => isSeen(d, q.x, q.y, ctx.segs)) })).filter((q) => q.p).sort((a, b) => a.p.t - b.p.t);
  const dist = (d, p) => Math.hypot(d.x - p.x, d.y - p.y).toFixed(1).replace('.', ',');
  const start = { lamps: 0, lampIds: [], curtains: 0 }; let person = null, dur = 14;
  const comfort = (t) => { if (vals.length || irs.length) add(t, `${vals.length ? 'Radyatörler' : 'Klima'} konfor sıcaklığına (21 °C) geçti.`, { from: hub, to: [...vals, ...irs] }); else miss(t, 'Isıtma / soğutma kendiliğinden ayarlanırdı.', 'Radyatör termostatı ya da klima kumandası'); };

  if (id === 'gelis' || id === 'cikis' || id === 'hirsiz') { if (!door) return { error: 'Bu senaryo için planda bir dış kapı gerekir. Planda dış duvara kapı ekleyin ya da Analiz bölümünden giriş işaretleyin.' }; }
  if (id === 'gelis') {
    const p1 = path(at(-5.5), at(0.6)), p2 = path(at(0.6), C(living)); if (!p1 || !p2) return { error: 'Dış kapıdan salona yürünebilir bir yol bulunamadı.' };
    const a = timeline(p1, 1.25, 0.5), td = a[a.length - 1].t, b = timeline(p2, 1.2, td + 1.6), track = [...a, ...b]; person = { kind: 'ev', track };
    const ex = seen(a, T('hareketD'))[0]; if (ex && outLamps.length) add(ex.p.t, `Bahçe sensörü sizi ${dist(ex.d, ex.p)} m'den gördü; dış ışık yandı.`, { from: ex.d, to: outLamps, lamps: act(outLamps, { v: 1 }) }); else miss(1.5, 'Kapıya yaklaşırken dış ışık yanardı.', 'Dış hareket sensörü + dış aydınlatma modülü');
    if (lock) add(td - 0.9, 'Akıllı kilit, telefonunuzu tanıyıp kapıyı açtı.', { from: hub, to: [lock], led: [lock.id, '#22c55e'] }); else miss(td - 0.9, 'Kapı anahtarsız açılırdı.', 'Akıllı kapı kilidi');
    const ds = one('kapi', door), er = rooms.find((q) => pointInPolygon(at(0.7).x, at(0.7).y, q.poly)), hl = er ? lampIn(er) : near(inLamps, at(1.2)); if (ds) add(td + 0.4, 'Kapı sensörü kapının açıldığını bildirdi; alarm kapandı, giriş ışığı yandı.', { from: ds, to: [hl], lamps: act([hl], { v: 1 }) }); else miss(td + 0.4, 'Kapı açılınca giriş ışığı yanardı.', 'Kapı sensörü');
    const lit = new Set([hl?.id]), used = new Set(); for (const q of seen(b, T('hareket'))) { const l = lampIn(rooms.find((r) => r.name === q.d.room || r.kind === q.d.room) || living); if (used.has(q.d.id)) continue; used.add(q.d.id); if (l && !lit.has(l.id)) { lit.add(l.id); add(q.p.t, `${q.d.room}: hareket sensörü sizi ${dist(q.d, q.p)} m'den algıladı; ışık yandı.`, { from: q.d, to: [l], lamps: act([l], { v: 1 }) }); } }
    const te = track[track.length - 1].t, ll = lampIn(living); if (ll && !lit.has(ll.id)) add(te - 1, `${ll.room}: ışık yandı.`, { from: hub, to: [ll], lamps: act([ll], { v: 1 }) });
    if (curt.length) add(te + 0.6, `Hava karardığı için ${curt.length} perde kapandı.`, { from: hub, to: curt, curt: 1 }); else miss(te + 0.6, 'Perdeler kapanırdı.', 'Perde motoru');
    comfort(te + 1.8); if (outLamps.length) add(te + 3.2, 'Dışarıda hareket kalmadı; dış ışık söndü.', { from: hub, to: outLamps, lamps: act(outLamps, { v: 0 }) }); dur = te + 6;
  } else if (id === 'gece') {
    start.lamps = 1;
    add(1.2, '"İyi geceler" dediniz ya da başucundaki düğmeye bastınız.', { from: hub, to: [] });
    if (inLamps.length) add(2.2, `Evdeki ${inLamps.length} ışık tek seferde söndü.`, { from: hub, to: inLamps, lamps: act(inLamps, { v: 0 }) });
    if (curt.length) add(3.4, `${curt.length} perde kapandı.`, { from: hub, to: curt, curt: 1 });
    const ks = T('kapi'); if (ks.length) add(4.8, `${ks.length} kapı ve pencere sensörü denetlendi: hepsi kapalı.`, { from: ks[0], to: [hub] }); else miss(4.8, 'Açık kalan kapı ve pencere haber verilirdi.', 'Kapı / pencere sensörü');
    if (lock) add(6, 'Dış kapı kilitlendi.', { from: hub, to: [lock], led: [lock.id, '#ef4444'] }); else miss(6, 'Dış kapı kilitlenirdi.', 'Akıllı kapı kilidi');
    if (vals.length || irs.length) add(7.2, 'Isıtma gece sıcaklığına (18 °C) indi.', { from: hub, to: [...vals, ...irs] });
    add(8.4, 'Çevre alarmı kuruldu; içerideki hareket sensörleri alarm vermez, yalnız ışık yakar.', { from: hub, to: [...T('hareketD'), ...ks.slice(0, 6)] });
    const bath = room(['banyo', 'wc']); if (bath && bed) { const p = path(C(bed), C(bath)); if (p) { const tr = timeline(p, 0.9, 11); person = { kind: 'ev', track: tr }; const s = seen(tr, T('hareket'))[0], hl = s && lampIn(rooms.find((r) => r.name === s.d.room || r.kind === s.d.room)); if (s && hl) { add(s.p.t, `Gece kalktınız: ${s.d.room} sensörü ${dist(s.d, s.p)} m'den gördü, ışık %15 kısık yandı.`, { from: s.d, to: [hl], lamps: act([hl], { v: 0.15 }) }); add(tr[tr.length - 1].t + 3, 'Hareket kalmadı; ışık yine söndü.', { from: hub, to: [hl], lamps: act([hl], { v: 0 }) }); } else miss(12, 'Gece kalkınca yolunuz loş aydınlanırdı.', 'Koridora hareket sensörü ve aydınlatma modülü'); dur = tr[tr.length - 1].t + 6; } }
  } else if (id === 'cikis') {
    start.lamps = 1; const p1 = path(C(living), at(0.6)), p2 = path(at(0.6), at(-5)); if (!p1 || !p2) return { error: 'Salondan dış kapıya yürünebilir bir yol bulunamadı.' };
    const a = timeline(p1, 1.25, 1), td = a[a.length - 1].t, b = timeline(p2, 1.25, td + 1), te = b[b.length - 1].t; person = { kind: 'ev', track: [...a, ...b] };
    const ds = one('kapi', door); if (ds) add(td + 1.2, 'Kapı sensörü: kapı açıldı, çıktınız.', { from: ds, to: [hub] }); else miss(td + 1.2, 'Çıktığınız kendiliğinden anlaşılırdı.', 'Kapı sensörü');
    if (lock) add(td + 2.6, 'Kapı arkanızdan kilitlendi.', { from: hub, to: [lock], led: [lock.id, '#ef4444'] }); else miss(td + 2.6, 'Kapı arkanızdan kilitlenirdi.', 'Akıllı kapı kilidi');
    if (inLamps.length) add(td + 3.8, `Açık kalan ${inLamps.length} ışık söndü.`, { from: hub, to: inLamps, lamps: act(inLamps, { v: 0 }) });
    if (plugs.length) add(td + 5, 'Akıllı prizlerdeki TV ve lambalar bekleme tüketimiyle birlikte kapandı.', { from: hub, to: plugs });
    if (vals.length || irs.length) add(td + 6.2, vals.length ? 'Radyatörler ekonomi sıcaklığına (16 °C) indi.' : 'Açık unutulan klima kapandı.', { from: hub, to: [...vals, ...irs] });
    add(td + 7.4, `Tam alarm kuruldu: ${T(['hareket', 'hareketD']).length} hareket, ${T('kapi').length} kapı/pencere sensörü nöbette.`, { from: hub, to: T(['hareket', 'hareketD', 'kapi']).slice(0, 14) }); dur = Math.max(te, td + 7.4) + 4;
  } else if (id === 'hirsiz') {
    const p1 = path(at(-7), at(-0.55)); if (!p1) return { error: 'Dış kapıya ulaşan bir yol bulunamadı.' };
    const a = timeline(p1, 0.8, 0.5), td = a[a.length - 1].t, away = timeline([...p1].reverse(), 3.2, td + 4.2); person = { kind: 'hirsiz', track: [...a, ...away], run: td + 4.2 };
    const ex = seen(a, T('hareketD'))[0]; if (ex) add(ex.p.t, `Bahçe sensörü ${dist(ex.d, ex.p)} m'de birini gördü; dış ışıklar yandı, telefona "Bahçede hareket var" bildirimi gitti.`, { from: ex.d, to: outLamps, lamps: act(outLamps, { v: 1 }) }); else miss(1.5, 'Kişi daha bahçedeyken fark edilirdi.', 'Dış hareket sensörü');
    const cs = ctx.cams.map((c) => ({ c, p: a.find((q) => c.sees(q.x, q.y)) })).filter((q) => q.p).sort((x, y) => x.p.t - y.p.t); if (cs.length) add(cs[0].p.t + 0.3, `${cs.map((q) => q.c.name).slice(0, 4).join(', ')} kamerası kişiyi kayda aldı; görüntü telefona gönderildi.`, { cams: cs.map((q) => q.c.id) }); else miss(td - 1, 'Kapıya yaklaşan kişi kayda alınırdı.', 'Dış kapıyı ve bahçeyi gören bir kamera');
    const ds = one('kapi', door); if (ds) { add(td + 1.4, 'Kapı zorlandı: kapı sensörü alarm verdi.', { from: ds, to: [hub], ring: [ds.x, ds.y, ds.z] }); if (sirens.length) add(td + 2.2, `${sirens.length} siren çalıyor (95 dB), evin bütün ışıkları yandı.`, { from: hub, to: [...sirens, ...inLamps], siren: true, lamps: act(inLamps, { v: 1 }) }); else miss(td + 2.2, 'Siren çalar, hırsız kaçardı.', 'Siren'); } else miss(td + 1.4, 'Kapının zorlandığı anlaşılırdı.', 'Kapı sensörü');
    add(td + 4.4, sirens.length && ds ? 'Hırsız içeri giremeden kaçıyor; ev sahibinin telefonuna alarm bildirimi gitti.' : 'Hırsız uzaklaştı.', {}); dur = away[away.length - 1].t + 3;
  } else if (id === 'yangin') {
    const src = room(['mutfak']) || living, sm = one('duman', C(src)); start.smoke = C(src);
    if (sm) { const t = 3 + Math.hypot(sm.x - src.c[0], sm.y - src.c[1]) * 0.6; add(1, `${src.name || 'Mutfak'}: duman çıkmaya başladı.`, {}); add(t, `En yakın duman dedektörü (${sm.room}) dumanı algıladı ve 85 dB ile öttü.`, { from: sm, to: [hub], ring: [sm.x, sm.y, sm.z] }); if (sirens.length) add(t + 1, 'Bütün sirenler çalıyor; herkes uyanıyor.', { from: hub, to: sirens, siren: true }); if (inLamps.length) add(t + 2, 'Kaçış yolu için bütün ışıklar yandı.', { from: hub, to: inLamps, lamps: act(inLamps, { v: 1 }) }); if (curt.length) add(t + 2.8, 'Perdeler açıldı.', { from: hub, to: curt, curt: 0 }); if (lock) add(t + 3.4, 'Kapı kilidi açıldı; dışarı çıkış serbest.', { from: hub, to: [lock], led: [lock.id, '#22c55e'] }); else miss(t + 3.4, 'Kapı kilidi kendiliğinden açılırdı.', 'Akıllı kapı kilidi'); if (irs.length || plugs.length) add(t + 4.2, 'Klima ve akıllı prizler kapatıldı (dumanı yaymasın).', { from: hub, to: [...irs, ...plugs] });
      if (door && bed) { const p = path(C(bed), at(-3.5)); if (p) { const tr = timeline(p, 1.7, t + 3); person = { kind: 'ev', track: tr }; dur = tr[tr.length - 1].t + 4; } } add(t + 5, 'Telefona bildirim gitti. İtfaiyeyi (112) aramak ev sahibine aittir.', {}); dur = Math.max(dur, t + 9); } else { add(1, 'Duman çıkmaya başladı.', {}); miss(4, 'Duman algılanıp bütün ev uyarılırdı.', 'Duman dedektörü'); dur = 9; }
    start.curt = 1;
  } else if (id === 'su') {
    const w = T('su'), s = w[0]; if (!s) { miss(2, 'Su kaçağı birkaç saniyede haber verilirdi.', 'Su kaçağı sensörü'); dur = 7; } else { const wr = rooms.find((q) => q.name === s.room || q.kind === s.room), wa = wr ? Math.atan2(wr.c[1] - s.y, wr.c[0] - s.x) : 0; start.water = { x: s.x + Math.cos(wa) * 0.45, y: s.y + Math.sin(wa) * 0.45 }; add(0.8, `${s.room}: yere su sızıyor.`, {}); add(4, 'Sensör 0,5 mm suyu algıladı.', { from: s, to: [hub], ring: [s.x, s.y, 0.1] }); if (sirens.length) add(5, 'Siren kısa kısa öttü.', { from: hub, to: sirens, siren: 2.5 }); const l = lampIn(rooms.find((r) => r.name === s.room || r.kind === s.room)); if (l) add(6, `${l.room} ışığı yandı; yeri hemen görürsünüz.`, { from: hub, to: [l], lamps: act([l], { v: 1 }) }); add(7.4, 'Telefona "Su kaçağı" bildirimi gitti; evde değilseniz komşunuzu arayabilirsiniz.', {}); add(9, 'Suyun kendiliğinden kesilmesi istenirse ana hatta ayrıca motorlu vana gerekir (listede yoktur).', {}); dur = 13; }
  }
  if (!hub) ev.unshift({ t: 0, text: 'Zigbee merkezi yok: cihazlar birbirine komut gönderemez.', ok: false, need: 'Zigbee merkezi' });
  ev.sort((a, b) => a.t - b.t); for (const e of ev) { e.to = (e.to || []).filter(Boolean); } return { duration: dur, person, events: ev, start };
}
void DEVICES;
