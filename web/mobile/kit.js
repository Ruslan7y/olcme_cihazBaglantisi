// Telefon arayüzünün ortak parçaları: simgeler, alttan açılan pencere, sayı tuşları, dokunmatik tuval.
import { h, fmt, toast } from '../js/ui.js';
import { parseMeasurement } from '../js/measure.js';

const P = {
  stair: 'M4 20h4v-4h4v-4h4V8h4V4M4 20h16V4', turn: 'M20 11a8 8 0 10-2.3 5.7M20 5v6h-6', chair: 'M7 3v10h10M7 13v8M17 13v8M7 17h10M17 13V9', paint: 'M4 4h13v6H4zM17 7h3v5h-9v3M9.5 15h3v6h-3z', copy: 'M8 8h12v12H8zM16 8V4H4v12h4', back: 'M15 5l-7 7 7 7', pen: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3', rect: 'M4 6h16v12H4z', cam: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z', cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9', team: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 6.5M18 14a6.5 6.5 0 013.5 6',
  plan: 'M4 4h16v16H4zM4 12h7M11 4v5M11 15v5M15 12h5', undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 010 12h-3', fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', bt: 'M7 7l10 10-5 4V3l5 4L7 17', del: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5', prev: 'M14 6l-6 6 6 6', next: 'M10 6l6 6-6 6', door: 'M6 21V3h12v18M3 21h18M14.5 12v1.5', win: 'M4 4h16v16H4zM12 4v16M4 12h16', text: 'M5 6V4h14v2M12 4v16M9 20h6', line: 'M5 19L19 5M3 17l4 4M17 3l4 4', wall: 'M4 7l16-3v16L4 17zM4 12l16-.5M10 6v5.8M15 12v6.5', qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2', plus: 'M12 5v14M5 12h14', ok: 'M5 12.5l4.5 4.5L19 7', walk: 'M12 6a2 2 0 100-4 2 2 0 000 4zM12 8l-1 6 3 3 1 5M11 14l-3 7M12 9l4 3M11 10l-3 3', layers: 'M12 4l9 5-9 5-9-5zM3 14l9 5 9-5', img: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9.5h.01', edit: 'M4 20h16M6 15l9-9 3 3-9 9H6z', off: 'M3 3l18 18M8.5 8.700A9 9 0 004 11M12 7c3 0 6 1.5 8 4M7.5 14.5a6.5 6.5 0 014-1.900M12 19h.01',
};
export function ico(n) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', P[n]); s.append(p); return s; }
/** Paneli doldurur; boş parçalar (null) yazıya dönüşmesin diye atlanır. */
export const fill = (el, ...c) => el.replaceChildren(...c.flat().filter((q) => q !== null && q !== undefined && q !== false && q !== ''));
export const btn = (icon, label, fn, cls = '') => h('button', { class: `tool ${cls}`, onclick: fn, 'aria-label': label }, ico(icon), h('span', {}, label));

/** Alttan açılan pencere. make(close) içeriği döndürür. Geri tuşu kapatır. */
const stack = [];
export function sheet(make, onClose) {
  const bg = h('div', { class: 'sheet-bg' }), box = h('div', { class: 'sheet', role: 'dialog' }); let done = false;
  const close = () => { if (done) return; done = true; stack.splice(stack.indexOf(close), 1); bg.classList.remove('in'); setTimeout(() => bg.remove(), 200); onClose?.(); };
  bg.onclick = (e) => { if (e.target === bg) close(); };
  box.append(h('div', { class: 'grip' }), make(close)); bg.append(box); document.body.append(bg); stack.push(close); requestAnimationFrame(() => bg.classList.add('in')); return close;
}
export const closeTop = () => { const c = stack[stack.length - 1]; c?.(); return !!c; };
/** Soru penceresi: alanlar [{key, label, value, num, options}] -> değerler ya da null */
export function form(title, fields, okText = 'Kaydet', note = '') {
  return new Promise((res) => { let out = null; sheet((close) => {
    const els = fields.map((f) => { const el = f.options ? h('select', {}, ...f.options.map(([v, l]) => h('option', { value: v, selected: v === f.value }, l))) : h('input', { value: f.value ?? '', inputmode: f.num ? 'decimal' : 'text', placeholder: f.ph || '', maxlength: 80 }); return [f, el]; });
    const go = () => { const o = {}; for (const [f, el] of els) { if (f.num) { const v = typed(el.value.trim()); if (f.opt && !el.value.trim()) { o[f.key] = null; continue; } if (!v) { toast(`${f.label}: değer anlaşılamadı`, 'warn'); el.focus(); return; } o[f.key] = v; } else o[f.key] = el.value.trim(); } out = o; close(); };
    return h('div', { class: 'stack' }, h('h2', {}, title), note ? h('p', {}, note) : null, ...els.map(([f, el]) => { el.onkeydown = (e) => { if (e.key === 'Enter') go(); }; return h('label', {}, f.label, el); }), h('div', { class: 'row end' }, h('button', { onclick: close }, 'Vazgeç'), h('button', { class: 'pri', onclick: go }, okText)));
  }, () => res(out)); });
}
export const confirm = (title, note, okText) => form(title, [], okText, note).then((v) => !!v);

/** Yazılan sayıyı metreye çevirir: 3,45 -> 3,45 m; 30'dan büyük tam sayı santimetre, dört haneli sayı milimetre sayılır. */
export function typed(s) { if (/^\d{2,3}$/.test(s) && +s > 30) return parseMeasurement(`${s} cm`); if (/^\d{4,5}$/.test(s)) return parseMeasurement(`${s} mm`); return parseMeasurement(s, 'm'); }
/** Büyük tuşlu sayı girişi. */
export function keypad(onEnter, label = 'Yaz') {
  let s = ''; const out = h('output', {}, ''), hint = h('small', {}, '3,45 ya da 345');
  const draw = () => { out.textContent = s || '0,00'; out.classList.toggle('bos', !s); const v = s && typed(s); hint.textContent = v ? `= ${fmt(v, 3)} m` : '3,45 ya da 345'; go.disabled = !v; };
  const key = (k) => h('button', { onclick: () => { if (k === '⌫') s = s.slice(0, -1); else if (k === ',') { if (!s.includes(',')) s = `${s || '0'},`; } else if (s.length < 7) s += k; draw(); }, 'aria-label': k === '⌫' ? 'Sil' : k }, k);
  const go = h('button', { class: 'pri', onclick: () => { const v = typed(s); if (v) { s = ''; draw(); onEnter(v); } } }, label);
  const el = h('div', { class: 'keypad' }, h('div', { class: 'row' }, h('div', { class: 'kp-out' }, out, hint), go), h('div', { class: 'keys' }, ...['1', '2', '3', '⌫', '4', '5', '6', ',', '7', '8', '9', '0'].map(key))); draw(); return el;
}

/** Fotoğraf üzerinde yakınlaştırma, kaydırma ve sürükleme. draw(g, k) 0-1 koordinatını ekrana çeviren at() ile çizer. */
export class PhotoCanvas {
  constructor(img, { draw, down, move, up, tap }) {
    this.img = img; this.fn = { draw, down, move, up, tap }; this.cv = h('canvas', { class: 'photo-cv' }); this.g = this.cv.getContext('2d'); this.z = 1; this.px = 0; this.py = 0; this.pt = new Map();
    this.cv.addEventListener('pointerdown', (e) => { this.cv.setPointerCapture(e.pointerId); this.pt.set(e.pointerId, [e.offsetX, e.offsetY]); if (this.pt.size === 2) { this.fn.up?.(null); this.act = null; const [a, b] = [...this.pt.values()]; this.pin = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], z: this.z, px: this.px, py: this.py }; } else if (this.pt.size === 1) { this.act = this.fn.down?.(this.un(e.offsetX, e.offsetY), [e.offsetX, e.offsetY]) ? 'fn' : 'pan'; this.moved = 0; this.at0 = [e.offsetX, e.offsetY]; } this.draw(); });
    this.cv.addEventListener('pointermove', (e) => { const p = this.pt.get(e.pointerId); if (!p) return; const n = [e.offsetX, e.offsetY]; this.pt.set(e.pointerId, n);
      if (this.pin && this.pt.size > 1) { const [a, b] = [...this.pt.values()], c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], q = this.pin, z = Math.min(8, Math.max(1, (q.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / q.d)), k = z / q.z, W = this.w / 2, H = this.h / 2; this.z = z; this.px = c[0] - W - (q.c[0] - W - q.px) * k; this.py = c[1] - H - (q.c[1] - H - q.py) * k; }
      else if (this.act === 'fn') { this.finger = n; this.fn.move?.(this.un(...n), n); } else if (this.act === 'pan' && this.z > 1) { this.px += n[0] - p[0]; this.py += n[1] - p[1]; }
      this.moved = Math.max(this.moved || 0, Math.hypot(n[0] - (this.at0?.[0] ?? n[0]), n[1] - (this.at0?.[1] ?? n[1]))); this.draw(); });
    const end = (e) => { if (!this.pt.delete(e.pointerId)) return; if (this.pt.size) return; this.pin = null; const a = this.act; this.act = null; this.finger = null; if (a === 'fn') this.fn.up?.(this.un(e.offsetX, e.offsetY), this.moved < 8); else if (a === 'pan' && this.moved < 8) this.fn.tap?.(this.un(e.offsetX, e.offsetY)); this.draw(); };
    this.cv.addEventListener('pointerup', end); this.cv.addEventListener('pointercancel', end);
    new ResizeObserver(() => this.size()).observe(this.cv);
  }
  size() { const r = Math.min(3, devicePixelRatio || 1), w = this.cv.clientWidth, H = this.cv.clientHeight; if (!w || !H) return; this.w = w; this.h = H; this.cv.width = w * r; this.cv.height = H * r; this.g.setTransform(r, 0, 0, r, 0, 0); this.draw(); }
  get k() { return Math.min(this.w / this.img.width, this.h / this.img.height) * this.z; }
  at([x, y]) { const k = this.k; return [this.w / 2 + this.px + (x - 0.5) * this.img.width * k, this.h / 2 + this.py + (y - 0.5) * this.img.height * k]; }
  un(sx, sy) { const k = this.k, c = (v) => Math.min(1, Math.max(0, v)); return [c((sx - this.w / 2 - this.px) / (this.img.width * k) + 0.5), c((sy - this.h / 2 - this.py) / (this.img.height * k) + 0.5)]; }
  draw() {
    if (!this.w) return; const g = this.g; g.clearRect(0, 0, this.w, this.h); const [x, y] = this.at([0, 0]), k = this.k; g.imageSmoothingQuality = 'high'; g.drawImage(this.img, x, y, this.img.width * k, this.img.height * k); this.fn.draw?.(g, this);
    if (this.loupe) { // parmağın altını gösteren büyüteç
      const R = 58, f = this.finger, cx = f && f[0] < 150 && f[1] < 150 ? this.w - R - 12 : R + 12, cy = R + 12, p = this.at(this.loupe), Z = 2.6; g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); g.fillStyle = '#000'; g.fillRect(cx - R, cy - R, 2 * R, 2 * R); g.drawImage(this.img, cx + (x - p[0]) * Z, cy + (y - p[1]) * Z, this.img.width * k * Z, this.img.height * k * Z);
      g.strokeStyle = '#1f5fd6'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx - 5, cy); g.moveTo(cx + 5, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy - 5); g.moveTo(cx, cy + 5); g.lineTo(cx, cy + R); g.stroke(); g.restore(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
    }
  }
}
export { tag } from '../js/photomarks.js';
