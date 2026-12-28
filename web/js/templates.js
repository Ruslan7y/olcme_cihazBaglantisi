// Hazır planlar: kullanıcı en yakınını seçer, sonra odaların ölçülerini kendi evine göre değiştirir.
import { uid } from './geometry.js';

const H = 2.7;
/** [ad, tür, x, y, en, boy, kapılar [kenar, konum, genişlik], pencereler [kenar, konum, genişlik]] */
const PLANS = {
  '1+1': { name: '1+1 ev', size: '≈ 61 m²', rooms: [
    ['Koridor', 'koridor', 0, 3.4, 7.4, 1.2, [['W', 0.1, 1]], []],
    ['Salon', 'oda', 0, 4.6, 4.4, 3.6, [['S', 1.6, 0.9]], [['N', 1.2, 2]]],
    ['Mutfak', 'oda', 4.4, 4.6, 3, 3.6, [['S', 1, 0.9]], [['N', 0.9, 1.2]]],
    ['Yatak odası', 'oda', 0, 0, 4.8, 3.4, [['N', 1.9, 0.9]], [['S', 1.6, 1.6]]],
    ['Banyo', 'oda', 4.8, 0, 2.6, 3.4, [['N', 0.8, 0.8]], []],
  ] },
  '2+1': { name: '2+1 ev', size: '≈ 86 m²', rooms: [
    ['Koridor', 'koridor', 0, 3.6, 10, 1.2, [['W', 0.1, 1]], []],
    ['Salon', 'oda', 0, 4.8, 6, 3.8, [['S', 2.4, 0.9]], [['N', 1.8, 2.4]]],
    ['Mutfak', 'oda', 6, 4.8, 4, 3.8, [['S', 1.5, 0.9]], [['N', 1.4, 1.2]]],
    ['Yatak odası', 'oda', 0, 0, 4, 3.6, [['N', 1.5, 0.9]], [['S', 1.2, 1.6]]],
    ['Banyo', 'oda', 4, 0, 2.3, 3.6, [['N', 0.7, 0.8]], []],
    ['Çocuk odası', 'oda', 6.3, 0, 3.7, 3.6, [['N', 1.3, 0.9]], [['S', 1.1, 1.5]]],
  ] },
  '3+1': { name: '3+1 ev', size: '≈ 116 m²', rooms: [
    ['Koridor', 'koridor', 0, 3.8, 13, 1.3, [['W', 0.15, 1]], []],
    ['Salon', 'oda', 0, 5.1, 6, 3.8, [['S', 2.4, 0.9]], [['N', 1.6, 2.6]]],
    ['Mutfak', 'oda', 6, 5.1, 3.6, 3.8, [['S', 1.3, 0.9]], [['N', 1.2, 1.2]]],
    ['Çalışma odası', 'oda', 9.6, 5.1, 3.4, 3.8, [['S', 1.2, 0.9]], [['N', 1, 1.4]]],
    ['Yatak odası', 'oda', 0, 0, 4.2, 3.8, [['N', 1.6, 0.9]], [['S', 1.3, 1.6]]],
    ['Banyo', 'oda', 4.2, 0, 2.4, 3.8, [['N', 0.8, 0.8]], []],
    ['WC', 'oda', 6.6, 0, 1.5, 3.8, [['N', 0.35, 0.8]], []],
    ['Çocuk odası', 'oda', 8.1, 0, 4.9, 3.8, [['N', 2, 0.9]], [['S', 1.6, 1.6]]],
  ] },
  dukkan: { name: 'Dükkân', size: '≈ 96 m²', rooms: [
    ['Satış alanı', 'oda', 0, 0, 8, 9, [['S', 3.2, 1.6]], [['S', 0.4, 2.4], ['S', 5.2, 2.4]]],
    ['Depo', 'oda', 0, 9, 6, 3, [['S', 2.5, 0.9]], []],
    ['WC', 'oda', 6, 9, 2, 3, [['S', 0.6, 0.8]], []],
  ] },
};

export const TEMPLATES = Object.entries(PLANS).map(([id, p]) => ({ id, name: p.name, size: p.size }));

export function templateRooms(id) {
  const labels = [];
  const rooms = PLANS[id].rooms.map(([name, kind, x, y, w, d, doors, wins]) => {
    const r = { id: uid('oda'), name, kind, x, y, w, d, h: H, photos: [], doors: [
      ...doors.map(([side, pos, width]) => ({ id: uid('k'), side, pos, width })),
      ...wins.map(([side, pos, width]) => ({ id: uid('k'), type: 'window', side, pos, width, sill: 0.9, top: 2.1 })),
    ] };
    labels.push({ id: uid('ad'), x: x + w / 2, y: y + d / 2, text: name, area: w * d, room: r.id });
    return r;
  });
  return { rooms, inner: [], labels, height: H, total: { w: null, d: null } };
}
