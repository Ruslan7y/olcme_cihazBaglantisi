// Fotoğraf üzerindeki ölçü çizgileri: telefon ekranı ve bilgisayardaki rapor aynı çizimi kullanır.
import { fmt } from './ui.js';

export function tag(g, x, y, text, bg, fg = '#fff', px = 13) { g.font = `600 ${px}px system-ui, Roboto, sans-serif`; const w = g.measureText(text).width + 14, H = px + 10; g.fillStyle = bg; g.beginPath(); g.roundRect(x - w / 2, y - H / 2, w, H, 7); g.fill(); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + 0.5); g.textAlign = 'left'; g.textBaseline = 'alphabetic'; return [w, H]; }

/** Fotoğrafın üzerine ölçü çizgilerini çizer. at: [0-1] -> ekran. Rapor ve ekran ortak kullanır. */
export function drawMarks(g, lines, at, { sel = null, s = 1 } = {}) {
  for (const l of lines) {
    const a = at(l.a), on = l.id === sel;
    if (l.k === 'text') { tag(g, a[0], a[1], l.txt, '#fff', '#1a2533', 14 * s); continue; }
    const b = at(l.b), an = Math.atan2(b[1] - a[1], b[0] - a[0]), T = 9 * s;
    for (const [c, w] of [['rgba(16,24,34,.55)', 6 * s], [l.c, (on ? 4 : 3) * s]]) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(...a); g.lineTo(...b); for (const p of [a, b]) { g.moveTo(p[0] - Math.sin(an) * T, p[1] + Math.cos(an) * T); g.lineTo(p[0] + Math.sin(an) * T, p[1] - Math.cos(an) * T); } g.stroke(); }
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (on) { g.strokeStyle = '#1f5fd6'; g.lineWidth = 3 * s; const w = 78 * s; g.beginPath(); g.roundRect(mx - w / 2, my - 17 * s, w, 34 * s, 10 * s); g.stroke(); }
    tag(g, mx, my, l.v ? `${fmt(l.v, 2)} m` : on ? 'ölçün' : '– –', l.v ? (l.s === 'deneme' ? '#7450b8' : '#1a2533') : '#fff', l.v ? '#fff' : '#1a2533', 14 * s);
  }
}
export const photoLines = (doc, id) => doc.list(`p/${id}/l/`).map(([k, v]) => ({ id: k, ...v }));
