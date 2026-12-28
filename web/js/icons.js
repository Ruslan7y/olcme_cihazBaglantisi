// Çizgi ikonlar (24x24, renk: currentColor). Kamera tipleri, kategoriler ve yardımcı ikonlar.
const P = {
  dome: '<path d="M3.5 9h17"/><path d="M6 9v1.2a6 6 0 0 0 12 0V9"/><circle cx="12" cy="12.6" r="2.1"/><path d="M8 5.5h8"/>',
  bullet: '<path d="M3 4.5h8"/><path d="M7 4.5v4"/><rect x="4" y="8.5" width="12.5" height="6" rx="2"/><path d="M16.5 9.5l3.5-1v6.5l-3.5-1"/><path d="M4.5 8.5l13-1.6"/>',
  turret: '<path d="M4 5.5h16"/><path d="M7 5.5v2.5a5 5 0 0 0 10 0V5.5"/><circle cx="12" cy="13.5" r="5"/><circle cx="12" cy="14.2" r="2"/>',
  fisheye: '<path d="M3 9.5h18"/><path d="M4.5 9.5a7.5 4.5 0 0 0 15 0"/><circle cx="12" cy="11.6" r="1.6"/><path d="M7.2 12.8l-1.2 1.6M16.8 12.8l1.2 1.6"/>',
  ptz: '<path d="M12 2.5v3"/><rect x="7.5" y="5.5" width="9" height="3" rx="1"/><circle cx="12" cy="14.5" r="6"/><circle cx="12" cy="15.5" r="2.3"/><path d="M6.5 12.5h11"/>',
  cube: '<rect x="6" y="3.5" width="12" height="12" rx="2.5"/><circle cx="12" cy="9.5" r="3"/><circle cx="12" cy="9.5" r="1"/><path d="M12 15.5v3.5M8.5 20.5h7"/>',
  // kategoriler
  ev: '<path d="M3 11.5L12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5.5h4V20"/>',
  dis: '<circle cx="17.5" cy="6" r="2.6"/><path d="M17.5 1.6v1M21.9 6h-1M13.1 6h1M20.6 2.9l-.7.7M14.4 2.9l.7.7"/><path d="M2.5 21h19"/><path d="M4 21v-9l5-3 5 3v9"/><path d="M7.5 21v-4.5h3V21"/>',
  depo: '<path d="M2.5 21V9.5L12 4l9.5 5.5V21"/><path d="M6 21v-8h12v8"/><path d="M6 15.7h12M6 18.4h12"/>',
  hepsi: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  person: '<circle cx="12" cy="4.5" r="2.2"/><path d="M12 7.5v7"/><path d="M8 10.5l4-2 4 2"/><path d="M12 14.5l-3 6.5M12 14.5l3 6.5"/>',
};

export const CATEGORIES = [
  { id: 'ev', name: 'Ev / iç mekân', short: 'Ev', color: '#0891b2' },
  { id: 'dis', name: 'Dış mekân', short: 'Dış mekân', color: '#16a34a' },
  { id: 'depo', name: 'Depo / işyeri', short: 'Depo', color: '#d97706' },
];

export const TYPES = [
  ['dome', 'Dome'], ['bullet', 'Bullet'], ['turret', 'Turret (göz küresi)'],
  ['fisheye', 'Balıkgözü 360°'], ['ptz', 'PTZ (döner)'], ['cube', 'Küp (ev tipi)'],
];

export function catOf(id) { return CATEGORIES.find((c) => c.id === id) || CATEGORIES[2]; }

export function iconSvg(name, size = 20) {
  const body = P[name] || P.dome;
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

export function icon(name, size = 20, color = null) {
  const s = document.createElement('span');
  s.className = 'ico-wrap';
  if (color) s.style.color = color;
  s.innerHTML = iconSvg(name, size);
  return s;
}
