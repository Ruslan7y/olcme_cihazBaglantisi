// Gizli yol, IP planı, kapı kanadı: bilinen cevaplı örnekler + bağımsız yeniden ölçüm
import assert from 'node:assert';
import { hiddenPaths, seenBy, doorLeaves, withLeaves, ipPlan, validBase, wallPosition, WALK_V, LEAF_H } from '../web/js/fieldtests.js';
import { seesPoint } from '../web/js/geometry.js';
globalThis.MutationObserver ??= class { observe() {} }; // Node'da yok; phone.js yalnız hesap için yükleniyor
const { applyPreset } = await import('../web/js/phone.js');
const W = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, t: 0.1, h: 2.7 }), M = { id: 'd', hfov: 100, vfov: 90, range: 30, resW: 2688, resH: 1520 };
// oda 10 x 6; dış kapı solda (y 2.5-3.5); ortadaki perde duvarı yolu ikiye ayırır (üstten ve alttan geçiş)
const walls = [W(0, 0, 10, 0), W(10, 0, 10, 6), W(10, 6, 0, 6), W(0, 6, 0, 3.5), W(0, 2.5, 0, 0), W(3, 1.2, 3, 4.8)], model = { walls, bounds: { minx: 0, miny: 0, maxx: 10, maxy: 6 } }, segs = Float64Array.from(walls.flatMap((w) => [w.x1, w.y1, w.x2, w.y2]));
const base = { model, segs, doors: [{ x: 0, y: 3, dir: 0 }], rooms: [{ name: 'A', c: [9, 3], poly: [[0, 0], [10, 0], [10, 6], [0, 6]] }] };
// 1) kamera yoksa hiç görülmez, yol en kısa yola yakındır
let r = hiddenPaths({ ...base, cams: [] }).rooms[0]; assert.equal(r.ok, 'no'); assert.equal(r.seen, 0); assert(r.len > 11 && r.len < 13.5, r.len);
// 2) her yeri gören tavan kamerası: yolun içerideki bölümü görülür
const all = { cam: { id: 'k', x: 9.8, y: 3, height: 2.5, yaw: 180, tilt: 25 }, model: M }; r = hiddenPaths({ ...base, cams: [all] }).rooms[0]; assert.equal(r.ok, 'yes'); assert(r.first && r.first.cams[0] === 'k');
// 3) yalnız üst geçidi gören kamera: yol alttan dolaşır ve görülmez
const up = { cam: { id: 'u', x: 3, y: 5.9, height: 2.5, yaw: 270, tilt: 40 }, model: { ...M, range: 2 } }; r = hiddenPaths({ ...base, cams: [up] }).rooms[0]; const x3 = r.path.find((p) => p.x >= 3); assert.equal(r.ok, 'no'); assert(x3.y < 1.2, `alttan geçmeli: ${x3.y}`);
// 4) görülme süresi, yol 1 cm aralıkla yeniden ölçülünce aynı çıkar; yol duvar kesmez
let far = 0; for (let k = 0; k < 60; k++) {
  const R = (a, b) => a + Math.random() * (b - a), cam = { cam: { id: 'r', x: R(3.2, 9.8), y: R(0.2, 5.8), height: R(2.2, 3), yaw: R(0, 360), tilt: R(15, 45) }, model: { ...M, hfov: R(50, 110), vfov: R(40, 80) } }, q = hiddenPaths({ ...base, cams: [cam] }).rooms[0]; let s = 0;
  for (let i = 1; i < q.path.length; i++) { const a = q.path[i - 1], b = q.path[i], L = Math.hypot(b.x - a.x, b.y - a.y); for (let j = 0; j < 14; j++) { const t = (j + 0.5) / 14; if (seenBy([cam], a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, segs).length) s += L / 14; } for (const w of walls) { const d = (px, py) => (w.x2 - w.x1) * (py - w.y1) - (w.y2 - w.y1) * (px - w.x1), e = (px, py) => (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x); assert(!(d(a.x, a.y) * d(b.x, b.y) < 0 && e(w.x1, w.y1) * e(w.x2, w.y2) < 0), 'yol duvarı kesiyor'); } }
  far = Math.max(far, Math.abs(s / WALK_V - q.seen));
} assert(far < 0.4, `süre farkı ${far}`);
// 5) kapı kanadı: 1 m kapı, 90° açık; arkası görülmez, 2,05 m'nin üstünden bakan kamera uzağı görür
const [l] = doorLeaves([{ x1: 0, y1: 0, x2: 1, y2: 0 }], 90); assert(Math.abs(l.x2) < 1e-9 && Math.abs(l.y2 - 0.96) < 1e-9); const no = withLeaves(new Float64Array(0), [l]), c = { x: -2, y: 0.5, height: 2.5, yaw: 0, tilt: 30 };
assert.equal(seesPoint(c, M, 0.5, 0.5, 1, no), false); assert.equal(seesPoint(c, M, 0.5, 0.5, 1, new Float64Array(0)), true); assert.equal(seesPoint({ ...c, height: 6, tilt: 60 }, M, 1.5, 0.5, 1, no), 6 - 5 * (2 / 3.5) > LEAF_H);
// 6) IP planı ve yer ölçüsü
const ip = ipPlan([{ id: 'a' }, { id: 'b' }], '192.168.5'); assert.equal(ip.nvr, '192.168.5.100'); assert.equal(ip.cams.get('b'), '192.168.5.102'); for (const [s, v] of [['192.168.1', true], ['10.0.0', true], ['172.20.1', true], ['172.40.1', false], ['8.8.8', false], ['192.168.300', false], ['192.168', false]]) assert.equal(validBase(s), v, s);
const wp = wallPosition({ x: 2, y: 0.35 }, walls); assert(Math.abs(wp.d - 0.35) < 1e-9 && Math.abs(wp.a - 2) < 1e-9 && Math.abs(wp.b - 8) < 1e-9);
// 7) telefon hazır ayarları
const dv = [{ id: 'l1', lamp: [0, 0], room: 'Salon' }, { id: 'l2', lamp: [0, 0], room: 'Mutfak' }, { id: 'p', win: [0], room: 'Salon' }], s0 = { lamps: { l1: 1, l2: 1 }, curt: {}, locked: false, armed: false, temp: 22 };
const f = applyPreset('film', s0, dv, 'Salon'); assert.deepEqual([f.lamps.l1, f.lamps.l2, f.curt.p, s0.lamps.l1], [0.2, 0, 1, 1]); const u = applyPreset('uyku', s0, dv, 'Salon'); assert(u.locked && u.armed && u.temp === 18 && !u.lamps.l1);
console.log('güvenlik testleri: tamam; en büyük süre farkı', far.toFixed(2), 'sn');
