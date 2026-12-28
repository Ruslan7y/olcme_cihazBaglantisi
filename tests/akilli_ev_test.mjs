// Akıllı ev: ağ hesabı elle hesaplanan değerlerle, yürüme yolu duvardan geçmiyor mu
import assert from 'node:assert';
import { meshNetwork, LOSS_MAX, DEVICES } from '../web/js/smart.js';
import { walkPath, timeline } from '../web/js/simplan.js';
const no = new Float64Array(0), D = (id, type, x, y, z = 1, floor = 0, segs = no) => ({ id, type, x, y, zAbs: z, floor, segs });
// 1) açık alanda 10 m: 20·log10(10) + 40,2 = 60,2 dB
let n = meshNetwork([D('h', 'hub', 0, 0), D('a', 'kapi', 10, 0)]); assert(Math.abs(n.links.get('a').loss - 60.2) < 0.01);
// 2) iki duvar: +16 dB ; aynı duvarın iki yüzü (20 cm) tek sayılır
const w2 = Float64Array.from([3, -5, 3, 5, 3.2, -5, 3.2, 5, 6, -5, 6, 5]); n = meshNetwork([D('h', 'hub', 0, 0, 1, 0, w2), D('a', 'kapi', 10, 0, 1, 0, w2)]); assert(Math.abs(n.links.get('a').loss - 76.2) < 0.01);
// 3) sınırı aşan cihaz kopuk; araya priz konunca bağlanır
const w4 = Float64Array.from([2, -5, 2, 5, 4, -5, 4, 5, 6, -5, 6, 5, 8, -5, 8, 5]); const far = [D('h', 'hub', 0, 0, 1, 0, w4), D('a', 'kapi', 10, 0, 1, 0, w4)];
assert.deepEqual(meshNetwork(far).lost, ['a']); n = meshNetwork([...far, D('p', 'priz', 5, 0, 1, 0, w4)]); assert.equal(n.lost.length, 0); assert.equal(n.links.get('a').parent, 'p'); assert.equal(n.hops, 2);
// 4) uç cihaz yönlendirici olamaz
assert.equal(meshNetwork([...far, D('k', 'kapi', 5, 0, 1, 0, w4)]).lost.length, 1);
// 5) merkeze doğrudan uç cihaz sınırı
const many = [D('h', 'hub', 0, 0), ...Array.from({ length: 12 }, (_, i) => D(`e${i}`, 'kapi', 1 + i * 0.1, 0))]; assert.equal(meshNetwork(many).lost.length, 12 - DEVICES.hub.direct);
// 6) kat döşemesi +15 dB
n = meshNetwork([D('h', 'hub', 0, 0, 1), D('a', 'kapi', 0, 0, 4, 1)]); assert(Math.abs(n.links.get('a').loss - (20 * Math.log10(3) + 40.2 + 15)) < 0.01);
// 7) yol: 0,9 m kapıdan geçer, duvarı kesmez
const W = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, t: 0.1, h: 2.7 }), walls = [W(0, 0, 8, 0), W(8, 0, 8, 6), W(8, 6, 0, 6), W(0, 6, 0, 0), W(4, 0, 4, 2.5), W(4, 3.4, 4, 6)], m = { walls, bounds: { minx: 0, miny: 0, maxx: 8, maxy: 6 } };
const p = walkPath(m, [], { x: 1, y: 1 }, { x: 7, y: 5 }); assert(p); const X = p.map((a, i) => [a, p[i + 1]]).slice(0, -1).filter(([a, b]) => (a.x - 4) * (b.x - 4) < 0).map(([a, b]) => a.y + ((4 - a.x) / (b.x - a.x)) * (b.y - a.y)); for (const y of X) assert(y > 2.6 && y < 3.3, `kapı ekseni ${y}`);
assert.equal(walkPath({ ...m, walls: [...walls, W(4, 2.5, 4, 3.4)] }, [], { x: 1, y: 1 }, { x: 7, y: 5 }), null);
const t = timeline([{ x: 0, y: 0 }, { x: 3, y: 4 }], 1.25, 2); assert(Math.abs(t.at(-1).t - 6) < 1e-9 && Math.abs(t.at(-1).s - 5) < 1e-9);
for (const [k, d] of Object.entries(DEVICES)) assert(d.src?.startsWith('https://') && !('price' in d), k);
console.log('akıllı ev: tamam; sınır', LOSS_MAX, 'dB');
