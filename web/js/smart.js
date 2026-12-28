// Zigbee akıllı ev: gerçek ürün kataloğu, otomatik tasarım, ağ (mesh) hesabı ve malzeme.
// Ürün değerleri üretici / yetkili satıcı sayfalarından alınmıştır (src). Fiyat KATALOGDA YOKTUR: şirketin fiyat
// listesinden girilir; girilmeyen ürün teklifte "fiyat girilmedi" olarak gösterilir, uydurulmaz.
import { seesPoint, pointInPolygon } from './geometry.js';

const H = 'https://help.sonoff.tech/docs/';
/** role: hub | router (şebeke beslemeli, ağı uzatır) | end (uç cihaz). eco: 'ewelink' SONOFF ağ geçidiyle çalışır, 'z2m' Home Assistant + Zigbee2MQTT gerekir.
 *  z: montaj yüksekliği (m); mains: 230 V bağlantı; out: dış mekâna uygun. */
export const DEVICES = {
  hub: { cat: 'Merkez', name: 'Zigbee ağ geçidi', brand: 'SONOFF', model: 'ZBBridge-P', role: 'hub', direct: 10, eco: 'ewelink', z: 1.5, wall: true, power: '5 V DC, 1 A (USB)', specs: ['En çok 128 cihaz', 'Doğrudan en çok 26 cihaz (10 uç + 16 yönlendirici)', 'İnternet kesilse de yerel senaryolar çalışır', 'Dahili sesli uyarı'], src: 'https://sonoff.tech/en-pt/products/sonoff-zigbee-bridge-pro' },
  hubHA: { cat: 'Merkez', name: 'Akıllı ev merkezi + Zigbee USB', brand: 'Home Assistant / SONOFF', model: 'Green + ZBDongle-E', role: 'hub', direct: 21, eco: 'z2m', z: 1.5, wall: true, power: '12 V DC, 1 A (adaptör)', specs: ['Bütün katalogdaki markalar birlikte çalışır (Zigbee2MQTT)', 'Doğrudan 21 cihaz (varsayılan yazılım); fazlası yönlendiricilerden bağlanır', 'Veri evde kalır, internet kesilse de çalışır', 'Modeme Ethernet kablosu gerekir'], src: 'https://green.home-assistant.io/resources/Green_v1.1_Datasheet.pdf', src2: 'https://sonoff.tech/en-fr/products/sonoff-zigbee-3-0-usb-dongle-plus-zbdongle-e' },
  anahtar: { cat: 'Aydınlatma', name: 'Aydınlatma modülü (buat içi)', brand: 'SONOFF', model: 'ZBMINIR2', role: 'router', eco: 'ewelink', z: 1.1, mains: true, power: '100–240 V, en çok 10 A / 2400 W', specs: ['Nötr hattı gerekir', 'Mevcut anahtarın arkasına girer: 39,5 × 33 × 16,8 mm', 'Ağı uzatır (en çok 64 uç cihaz)'], src: `${H}zbminir2/` },
  anahtarL: { cat: 'Aydınlatma', name: 'Aydınlatma modülü (nötrsüz)', brand: 'SONOFF', model: 'ZBMINIL2', role: 'end', eco: 'ewelink', z: 1.1, mains: true, power: '100–240 V, en çok 6 A', specs: ['Nötr hattı olmayan eski tesisat için', 'Ağı uzatmaz (uç cihaz)', '39,5 × 32 × 18,4 mm'], src: `${H}zbminil2/` },
  priz: { cat: 'Aydınlatma', name: 'Akıllı priz (enerji ölçer)', brand: 'SONOFF', model: 'S60ZBTPF', role: 'router', eco: 'ewelink', z: 0.35, mains: true, plug: true, power: '250 V, en çok 16 A / 4000 W', specs: ['Enerji tüketimini ölçer', 'Aşırı yük koruması', 'Ağı uzatır (en çok 64 uç cihaz)'], src: `${H}s60zbtpf/` },
  hareket: { cat: 'Güvenlik', name: 'Hareket sensörü (iç)', brand: 'SONOFF', model: 'SNZB-03P', role: 'end', eco: 'ewelink', z: 2.1, power: '1 × CR2477, 3 yılı aşkın', bat: ['CR2477', 1], range: 6, fov: 110, specs: ['Algılama 6 m, 110°', 'İç mekân; dış mekâna uygun değil'], src: `${H}snzb-03p/` },
  hareketD: { cat: 'Güvenlik', name: 'Hareket sensörü (dış)', brand: 'Philips Hue', model: 'Outdoor Sensor', role: 'end', eco: 'z2m', out: true, z: 2.4, power: '2 × AA', bat: ['AA', 2], range: 10, fov: 160, specs: ['Algılama 10 m (üretici), 160° (satıcı verisi)', 'IP54', 'Ağı uzatmaz'], src: 'https://www.philips-hue.com/en-us/p/hue-outdoor-sensor/046677570989/specifications' },
  kapi: { cat: 'Güvenlik', name: 'Kapı / pencere sensörü', brand: 'SONOFF', model: 'SNZB-04P', role: 'end', eco: 'ewelink', z: 1.9, power: '1 × CR2477, 5 yılı aşkın', bat: ['CR2477', 1], specs: ['Mıknatıs aralığı < 20 mm', 'Sökülme (tamper) uyarısı'], src: `${H}snzb-04p/` },
  siren: { cat: 'Güvenlik', name: 'İç siren', brand: 'HEIMAN', model: 'HS2WD-E', role: 'router', eco: 'z2m', z: 0.35, mains: true, plug: true, power: '110–240 V + yedek pil', specs: ['95 dB (1 m)', 'Elektrik kesilince yedek pille çalışır', 'Işıklı uyarı'], src: 'https://www.domadoo.fr/en/devices/5714-heiman-zigbee-30-smart-indoor-siren.html' },
  kilit: { cat: 'Güvenlik', name: 'Akıllı kapı kilidi', brand: 'Danalock', model: 'V3 (Zigbee)', role: 'end', eco: 'z2m', z: 1.05, power: '4 × CR123A, ~9000 çevrim', bat: ['CR123A', 4], specs: ['Kapının iç yüzüne takılır', 'Silindirin uyumu yerinde kontrol edilmelidir'], src: 'https://csa-iot.org/csa_product/danalock-v3-btzbe/' },
  duman: { cat: 'Emniyet', name: 'Duman dedektörü', brand: 'HEIMAN', model: 'HS1SA-E', role: 'end', eco: 'z2m', z: 99, power: '1 × CR123A, 3 yıl', bat: ['CR123A', 1], specs: ['EN 14604', '85 dB (3 m)', 'Tavana, odanın ortasına'], src: 'https://www.domadoo.fr/en/peripheriques/6291-heiman-zigbee-30-smart-smoke-detector-en14604-certified.html' },
  su: { cat: 'Emniyet', name: 'Su kaçağı sensörü', brand: 'SONOFF', model: 'SNZB-05P', role: 'end', eco: 'ewelink', z: 0.02, power: '1 × CR2477', bat: ['CR2477', 1], specs: ['0,5 mm su seviyesini algılar', 'IP67', 'Yere konur'], src: `${H}snzb-05p/` },
  isi: { cat: 'Konfor', name: 'Sıcaklık ve nem sensörü', brand: 'SONOFF', model: 'SNZB-02P', role: 'end', eco: 'ewelink', z: 1.5, power: '1 × CR2477, 4 yıla kadar', bat: ['CR2477', 1], specs: ['±0,2 °C, ±%2 bağıl nem'], src: `${H}snzb-02p/` },
  vana: { cat: 'Konfor', name: 'Radyatör termostatı', brand: 'SONOFF', model: 'TRVZB', role: 'end', eco: 'ewelink', z: 0.55, power: '3 × AA alkalin', bat: ['AA', 3], specs: ['Bağlantı M30 × 1,5 mm', 'Açık pencere algılayınca ısıtmayı keser'], src: `${H}trvzb` },
  klima: { cat: 'Konfor', name: 'Klima / TV kumandası (kızılötesi)', brand: 'MOES', model: 'UFO-R11', role: 'end', eco: 'z2m', z: 1.2, power: '2 × AAA', bat: ['AAA', 2], specs: ['Kızılötesi erişim ≤ 8 m, duvardan geçmez', '38 kHz kumandalı cihazlar'], src: 'https://moeshouse.com/products/zigbee-smart-ir-remote-control' },
  perde: { cat: 'Konfor', name: 'Perde motoru', brand: 'SONOFF', model: 'ZBCurtain', role: 'end', eco: 'ewelink', z: 2.35, power: 'Şarjlı pil 4000 mAh (USB-C)', specs: ['Perde ≤ 8 kg, ray ≤ 3,5 m', 'Mevcut raya takılır, kablo istemez'], src: 'https://sonoff.tech/en-es/blogs/news/sonoff-zigbee-smart-curtain-motor' },
  panjur: { cat: 'Konfor', name: 'Panjur / kepenk modülü', brand: 'SONOFF', model: 'MINI-ZBRBS', role: 'router', eco: 'ewelink', z: 1.1, mains: true, power: '100–240 V, en çok 1 A motor', specs: ['Var olan panjur motorunu akıllandırır', 'Ağı uzatır'], src: `${H}MINIZBRBS` },
  sulama: { cat: 'Dış mekân', name: 'Bahçe sulama vanası', brand: 'SONOFF', model: 'SWV-BSP', role: 'end', eco: 'ewelink', out: true, z: 0.6, power: '4 × AA', bat: ['AA', 4], specs: ['3/4" bahçe musluğuna takılır', '0,06–0,8 MPa, IP55', 'Bahçe sulaması içindir, ana su hattı vanası değildir'], src: `${H}swv-bsp-nh` },
};
export const DEV_CATS = [...new Set(Object.values(DEVICES).map((d) => d.cat))];
for (const k of ['anahtar', 'anahtarL', 'priz', 'hareket', 'hareketD', 'kapi', 'siren', 'kilit', 'isi', 'vana', 'klima', 'perde', 'panjur', 'sulama']) DEVICES[k].wall = true;

// ------------------------------------------------------------------ Zigbee ağı
// Yol kaybı: serbest uzay (2,44 GHz) + geçilen her tuğla iç duvar 8 dB, kat döşemesi 15 dB (tipik değerler).
// İzin verilen en büyük kayıp, üreticinin "iç mekânda 30 m" beyanının ITU-R P.1238 konut modelindeki (N = 28) karşılığıdır: ≈ 81 dB.
export const LOSS_MAX = 81, WALL_DB = 8, SLAB_DB = 15;
const fspl = (d) => 20 * Math.log10(Math.max(0.5, d)) + 40.2;
function wallsBetween(a, b, segs) { // birbirine 30 cm'den yakın çizgiler aynı duvarın iki yüzüdür
  const t = [], d1x = b.x - a.x, d1y = b.y - a.y, L = Math.hypot(d1x, d1y);
  for (let k = 0; k < segs.length; k += 4) {
    const x1 = segs[k], y1 = segs[k + 1], ex = segs[k + 2] - x1, ey = segs[k + 3] - y1, den = d1x * ey - d1y * ex; if (Math.abs(den) < 1e-12) continue;
    const s = ((x1 - a.x) * ey - (y1 - a.y) * ex) / den, u = ((x1 - a.x) * d1y - (y1 - a.y) * d1x) / den; if (s > 0.001 && s < 0.999 && u >= 0 && u <= 1) t.push(s * L);
  }
  t.sort((p, q) => p - q); let n = 0, last = -9; for (const v of t) if (v - last > 0.3) { n++; last = v; } return n;
}
/** devs: [{id, type, x, y, zAbs, floor, segs}]. Her cihazın bağlandığı yol. */
export function meshNetwork(devs) {
  const hub = devs.find((d) => DEVICES[d.type].role === 'hub'), routers = devs.filter((d) => DEVICES[d.type].role === 'router');
  const loss = (a, b) => { const d = Math.hypot(a.x - b.x, a.y - b.y, a.zAbs - b.zAbs), fl = Math.abs(a.floor - b.floor); return fspl(d) + WALL_DB * (fl ? Math.max(0, Math.min(wallsBetween(a, b, a.segs), wallsBetween(a, b, b.segs))) : wallsBetween(a, b, a.segs)) + SLAB_DB * fl; };
  const res = new Map(); if (!hub) return { hub: null, links: res, lost: devs.map((d) => d.id), direct: 0, hops: 0 };
  res.set(hub.id, { parent: null, hops: 0, loss: 0 });
  // en az kayıplı yol (yönlendiriciler üzerinden)
  const cost = new Map([[hub.id, 0]]), done = new Set(), all = [hub, ...routers];
  for (;;) {
    let cur = null; for (const n of all) if (!done.has(n.id) && cost.has(n.id) && (!cur || cost.get(n.id) < cost.get(cur.id))) cur = n;
    if (!cur) break; done.add(cur.id);
    for (const n of routers) { if (done.has(n.id)) continue; const l = loss(cur, n); if (l > LOSS_MAX) continue; const c = cost.get(cur.id) + 12 + Math.max(0, l - 60); if (c < (cost.get(n.id) ?? Infinity)) { cost.set(n.id, c); res.set(n.id, { parent: cur.id, hops: res.get(cur.id).hops + 1, loss: l }); } }
  }
  let endDirect = 0;
  const ends = devs.filter((d) => DEVICES[d.type].role === 'end').map((e) => ({ e, l: loss(hub, e) })).sort((p, q) => p.l - q.l);
  for (const { e } of ends) {
    let b = null; for (const n of all) { if (!res.has(n.id) || (n === hub && endDirect >= DEVICES[hub.type].direct)) continue; const l = loss(n, e); if (l <= LOSS_MAX && (!b || l < b.l)) b = { n, l }; }
    if (b) { if (b.n === hub) endDirect++; res.set(e.id, { parent: b.n.id, hops: res.get(b.n.id).hops + 1, loss: b.l }); }
  }
  return { hub, links: res, lost: devs.filter((d) => !res.has(d.id)).map((d) => d.id), endDirect, hops: Math.max(0, ...[...res.values()].map((r) => r.hops)) };
}

// ------------------------------------------------------------------ otomatik tasarım
/** ctx: {rooms: [{name, kind, poly}], doors, glass, wallH, segs, isIn(x, y), isOut(x, y), ground: bool, first: bool}. opts: {heat, curtain, lock, garden, neutral} */
export function designFloor(ctx, opts) {
  const out = [], add = (type, x, y, o = {}) => { out.push({ type, x: +x.toFixed(2), y: +y.toFixed(2), z: Math.min(DEVICES[type].z, ctx.wallH - 0.06), rot: 0, ...o }); };
  const inRoom = (r, x, y) => pointInPolygon(x, y, r.poly);
  const mid = (d) => [(d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2], len = (d) => Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
  const cen = (r) => { if (r._c) return r._c; return (r._c = cen0(r)); };
  const cen0 = (r) => { let a = 0, x = 0, y = 0; r.poly.forEach(([px, py], i) => { const [qx, qy] = r.poly[(i + 1) % r.poly.length], c = px * qy - qx * py; a += c; x += (px + qx) * c; y += (py + qy) * c; }); const p = [x / (3 * a), y / (3 * a)]; if (inRoom(r, ...p)) return p; const xs = r.poly.map((q) => q[0]), ys = r.poly.map((q) => q[1]); let b = [r.poly[0][0], r.poly[0][1]], bd = -1; for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) { const X = Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * i) / 12, Y = Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * j) / 12; if (!inRoom(r, X, Y)) continue; const d = Math.min(...r.poly.map(([u, v]) => Math.hypot(u - X, v - Y))); if (d > bd) { bd = d; b = [X, Y]; } } return b; };
  /** Kapı / pencerenin oda tarafındaki noktası ve içeri yönü. */
  const side = (r, d, k = 0.35) => { const [mx, my] = mid(d), L = len(d) || 1, nx = -(d.y2 - d.y1) / L, ny = (d.x2 - d.x1) / L; for (const s of [1, -1]) if (inRoom(r, mx + nx * k * s, my + ny * k * s)) return { x: mx, y: my, nx: nx * s, ny: ny * s, ux: (d.x2 - d.x1) / L, uy: (d.y2 - d.y1) / L, L }; return null; };
  const deg = (x, y) => Math.round((Math.atan2(y, x) * 180) / Math.PI);
  /** Odanın duvarında, kapı ve pencereye denk gelmeyen, başka cihaza yapışmayan en yakın nokta. */
  const onWall = (r, x, y) => {
    let b = null; const P = r.poly, n = P.length, inset = (ctx.inset || 0) + 0.03;
    for (let i = 0; i < n; i++) { const [ax, ay] = P[i], [bx, by] = P[(i + 1) % n], L = Math.hypot(bx - ax, by - ay); if (L < 0.4) continue; const ux = (bx - ax) / L, uy = (by - ay) / L; let nx = -uy, ny = ux; if (!inRoom(r, ax + ux * L / 2 + nx * 0.05, ay + uy * L / 2 + ny * 0.05)) { nx = -nx; ny = -ny; }
      for (let q = 0.2; q <= L - 0.2 + 1e-9; q += 0.1) { const X = ax + ux * q, Y = ay + uy * q; if ([...ctx.doors, ...ctx.glass].some((d) => { const l = len(d), dx = (d.x2 - d.x1) / l, dy = (d.y2 - d.y1) / l, a = Math.max(0, Math.min(l, (X - d.x1) * dx + (Y - d.y1) * dy)); return Math.hypot(X - d.x1 - dx * a, Y - d.y1 - dy * a) < 0.32; })) continue;
        const X2 = X + nx * inset, Y2 = Y + ny * inset; if (out.some((o) => Math.hypot(o.x - X2, o.y - Y2) < 0.3)) continue; const c = Math.hypot(X - x, Y - y); if (!b || c < b.c) b = { c, x: X2, y: Y2, rot: deg(nx, ny) }; } }
    return b || { x, y, rot: 0 };
  };
  const addW = (type, r, x, y, o = {}) => { const p = onWall(r, x, y); add(type, p.x, p.y, { rot: p.rot, room: r.name || r.kind || 'Oda', ...o }); };
  let hubAt = null;
  for (const r of ctx.rooms) {
    const [cx, cy] = cen(r), doors = ctx.doors.map((d) => ({ d, s: side(r, d) })).filter((q) => q.s), wins = ctx.glass.map((d) => ({ d, s: side(r, d) })).filter((q) => q.s), k = r.kind, room = r.name || k || 'Oda';
    const wet = k === 'banyo' || k === 'wc';
    // aydınlatma: kapının yanındaki anahtar buatı + tavan armatürü
    const dr = doors.sort((a, b) => (b.d.exterior ? 1 : 0) - (a.d.exterior ? 1 : 0))[0];
    let sx = cx, sy = cy, srot = 0;
    if (dr) { const { s } = dr; for (const q of [1, -1]) { const X = s.x + s.ux * q * (s.L / 2 + 0.18) + s.nx * ((dr.d.t || 0.1) / 2 + 0.02), Y = s.y + s.uy * q * (s.L / 2 + 0.18) + s.ny * ((dr.d.t || 0.1) / 2 + 0.02); if (inRoom(r, X + s.nx * 0.12, Y + s.ny * 0.12)) { sx = X; sy = Y; srot = deg(s.nx, s.ny); break; } } }
    add(opts.neutral === false ? 'anahtarL' : 'anahtar', sx, sy, { rot: srot, room, lamp: [+cx.toFixed(2), +cy.toFixed(2)] });
    // hareket sensörü: kapıyı en iyi gören üst köşe
    if (['koridor', 'salon', 'mutfak', 'satis', 'depo', 'calisma'].includes(k)) {
      let best = null; const n = r.poly.length;
      for (let i = 0; i < n; i++) { const [px, py] = r.poly[i], a = Math.atan2(cy - py, cx - px); for (const da of [0, 0.5, -0.5]) { const X = px + Math.cos(a + da) * 0.26, Y = py + Math.sin(a + da) * 0.26; if (!inRoom(r, X, Y)) continue; const rot = deg(cx - X, cy - Y), pir = { x: X, y: Y, yaw: rot, tilt: 10, height: 2.1 }; let c = 0; for (const { s } of doors) if (seesPoint(pir, PIR(DEVICES.hareket), s.x + s.nx * 0.6, s.y + s.ny * 0.6, 1, ctx.segs)) c += 3; for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) { const X2 = cx + u * 1.1, Y2 = cy + v * 1.1; if (inRoom(r, X2, Y2) && seesPoint(pir, PIR(DEVICES.hareket), X2, Y2, 1, ctx.segs)) c += 0.3; } if (!best || c > best.c) best = { c, X, Y, rot }; } }
      if (best) add('hareket', best.X, best.Y, { rot: best.rot, room });
    }
    if (wet || k === 'mutfak') { let b = null; for (const [px, py] of r.poly) { const X = px + Math.sign(cx - px) * 0.3, Y = py + Math.sign(cy - py) * 0.3, d = dr ? Math.hypot(X - dr.s.x, Y - dr.s.y) : 1; if (inRoom(r, X, Y) && (!b || d > b.d)) b = { d, X, Y }; } if (b) add('su', b.X, b.Y, { room }); }
    if (['koridor', 'salon', 'yatak', 'cocuk', 'calisma', 'depo', 'satis'].includes(k)) add('duman', cx + 0.35, cy + 0.2, { z: ctx.wallH - 0.03, room });
    if (['salon', 'yatak', 'cocuk'].includes(k)) addW('isi', r, sx, sy, { z: 1.5 });
    if (k === 'salon') addW('priz', r, cx, cy, {});
    for (const { d, s } of wins) {
      if (opts.curtain && ['salon', 'yatak', 'cocuk', 'calisma'].includes(k) && s.L <= 3.5) add('perde', s.x + s.nx * 0.16, s.y + s.ny * 0.16, { rot: deg(s.nx, s.ny), room, win: [d.x1, d.y1, d.x2, d.y2, s.nx, s.ny] });
      if (opts.heat === 'radyator' && !wet && k !== 'koridor' && d === wins[0].d) add('vana', s.x + s.ux * Math.min(0.5, s.L / 2) + s.nx * 0.16, s.y + s.uy * Math.min(0.5, s.L / 2) + s.ny * 0.16, { room, rot: deg(s.nx, s.ny) });
      if (ctx.ground) add('kapi', d.x1 + (s.nx) * 0.1 + s.ux * 0.1, d.y1 + s.ny * 0.1 + s.uy * 0.1, { room, rot: deg(s.nx, s.ny), what: 'pencere', at: [s.x, s.y] });
    }
    if (opts.heat === 'klima' && ['salon', 'yatak', 'cocuk', 'calisma', 'satis'].includes(k)) addW('klima', r, cx, cy + 0.6, {});
    if (k === 'koridor' || k === 'satis') hubAt = hubAt || { r, cx, cy };
  }
  const ext = ctx.doors.filter((d) => d.exterior);
  if (ctx.ground) ext.forEach((d, i) => {
    const [mx, my] = mid(d), L = len(d), a = (d.dir * Math.PI) / 180, nx = Math.cos(a), ny = Math.sin(a), ux = (d.x2 - d.x1) / L, uy = (d.y2 - d.y1) / L;
    add('kapi', mx + ux * (L / 2 - 0.12) + nx * 0.1, my + uy * (L / 2 - 0.12) + ny * 0.1, { room: 'Dış kapı', rot: d.dir, what: 'kapi', at: [mx, my], z: 1.95 });
    if (opts.lock && i === 0) add('kilit', mx - ux * (L / 2 - 0.09) + nx * 0.09, my - uy * (L / 2 - 0.09) + ny * 0.09, { room: 'Dış kapı', rot: d.dir, at: [mx, my] });
    if (opts.garden) { add('hareketD', mx + ux * (L / 2 + 0.35) - nx * 0.28, my + uy * (L / 2 + 0.35) - ny * 0.28, { room: 'Dış mekân', rot: (d.dir + 180) % 360 }); if (i === 0) add(opts.neutral === false ? 'anahtarL' : 'anahtar', mx - ux * (L / 2 + 0.3) + nx * 0.1, my - uy * (L / 2 + 0.3) + ny * 0.1, { room: 'Dış aydınlatma', rot: d.dir, lamp: [+(mx - nx * 0.35 - ux * (L / 2 + 0.3)).toFixed(2), +(my - ny * 0.35 - uy * (L / 2 + 0.3)).toFixed(2)], outLamp: true }); }
  });
  const h = hubAt || (ctx.rooms[0] && { r: ctx.rooms[0], cx: cen(ctx.rooms[0])[0], cy: cen(ctx.rooms[0])[1] });
  if (h) { if (ctx.first) addW(opts.hub === 'ewelink' ? 'hub' : 'hubHA', h.r, h.cx, h.cy); addW('siren', h.r, h.cx, h.cy); if (!ctx.first) addW('priz', h.r, h.cx, h.cy); }
  return out;
}

/** Hareket sensörünü kamera hesabıyla aynı geometride değerlendirmek için model. */
export const PIR = (d) => ({ hfov: d.fov, vfov: 80, range: d.range, resW: 1, resH: 1 });
export const isSeen = (dev, x, y, segs, z = 1) => { const d = DEVICES[dev.type]; return !!d.range && seesPoint({ x: dev.x, y: dev.y, height: dev.z, yaw: dev.rot, tilt: 12 }, PIR(d), x, y, z, segs); };


// ------------------------------------------------------------------ senaryolar
// Her adım: {t: saniye, need: cihaz türü | null, text, act}. act, simülatörün uyguladığı eylemdir.
export const SCENARIOS = [
  { id: 'gelis', name: 'Eve geliş (akşam)', icon: '🏠', night: true, gain: 'Karanlıkta anahtar aramazsınız; eller doluyken ışık, kilit, perde ve ısıtma kendiliğinden hazırlanır.' },
  { id: 'gece', name: 'Gece modu', icon: '🌙', night: true, gain: 'Tek dokunuşla ev kapanır. Gece kalkınca yalnız koridor ışığı kısık yanar, kimse uyanmaz.' },
  { id: 'cikis', name: 'Evden çıkış', icon: '🚗', night: false, gain: 'Açık unutulan ışık ve ısıtma kapanır, alarm kurulur; enerji tasarrufu ve güven sağlar.' },
  { id: 'hirsiz', name: 'Hırsız alarmı', icon: '🚨', night: true, gain: 'Kişi daha içeri girmeden bahçede fark edilir; ışık ve siren caydırır, kamera görüntüsü telefona gelir.' },
  { id: 'yangin', name: 'Duman algılandı', icon: '🔥', night: true, gain: 'Kaçış yolu aydınlanır, kapı kilidi açılır; evde yokken de haberiniz olur.' },
  { id: 'su', name: 'Su kaçağı', icon: '💧', night: false, gain: '0,5 mm su birikince haber verir; parke, mobilya ve alt kat zarar görmeden müdahale edilir.' },
];
