// Yakınlaştırılabilir / kaydırılabilir 2B çizim tuvali (fotoğraf ve oda editörleri için ortak taban).
// Dünya koordinatı: x sağa, y yukarı. Ekran: piksel.
export class Canvas2D {
  constructor(container) {
    this.el = container;
    this.cv = document.createElement('canvas');
    this.cv.className = 'editor-canvas';
    container.append(this.cv);
    this.g = this.cv.getContext('2d');
    this.scale = 20; this.ox = 0; this.oy = 0; // ekran = (x*scale+ox, -y*scale+oy)
    this.draw = () => {};
    this._pan = null;
    this.cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const k = Math.exp(-e.deltaY * 0.0015);
      const [wx, wy] = this.toWorld(e.offsetX, e.offsetY);
      this.scale = Math.min(5000, Math.max(0.02, this.scale * k));
      this.ox = e.offsetX - wx * this.scale;
      this.oy = e.offsetY + wy * this.scale;
      this.redraw();
    }, { passive: false });
    // dokunmatik: iki parmakla yakınlaştır / kaydır
    this.pointers = new Map();
    const pinchStart = () => {
      const [a, b] = [...this.pointers.values()];
      this._pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, s: this.scale, ox: this.ox, oy: this.oy };
    };
    this.cv.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') {
        this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
        if (this.pointers.size === 2) pinchStart();
      }
    });
    this.cv.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pointers.size < 2 || !this._pinch) return;
      const [a, b] = [...this.pointers.values()];
      const p = this._pinch;
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      const wx = (p.cx - p.ox) / p.s, wy = -(p.cy - p.oy) / p.s;
      this.scale = Math.min(5000, Math.max(0.02, p.s * (d / p.d)));
      this.ox = cx - wx * this.scale; this.oy = cy + wy * this.scale;
      this.redraw();
    });
    const endTouch = (e) => { this.pointers.delete(e.pointerId); if (this.pointers.size < 2) this._pinch = null; };
    this.cv.addEventListener('pointerup', endTouch);
    this.cv.addEventListener('pointercancel', endTouch);
    this.cv.addEventListener('pointerdown', (e) => {
      if (e.button === 1 || e.button === 2) {
        this._pan = { x: e.clientX, y: e.clientY, ox: this.ox, oy: this.oy, moved: false, button: e.button };
        this.cv.setPointerCapture(e.pointerId);
      }
    });
    this.cv.addEventListener('pointermove', (e) => {
      if (!this._pan) return;
      const dx = e.clientX - this._pan.x, dy = e.clientY - this._pan.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) this._pan.moved = true;
      this.ox = this._pan.ox + dx; this.oy = this._pan.oy + dy;
      this.redraw();
    });
    this.cv.addEventListener('pointerup', () => { this.lastPanMoved = this._pan?.moved; this._pan = null; });
    this.cv.addEventListener('contextmenu', (e) => e.preventDefault());
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  get panning() { return !!this._pan; }
  get touches() { return this.pointers.size; }

  resize() {
    const r = window.devicePixelRatio || 1;
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.cv.width = w * r; this.cv.height = h * r;
    this.cv.style.width = `${w}px`; this.cv.style.height = `${h}px`;
    this.g.setTransform(r, 0, 0, r, 0, 0);
    if (this._pendingFit) this.fit(...this._pendingFit);
    else this.redraw();
  }

  toScreen(x, y) { return [x * this.scale + this.ox, -y * this.scale + this.oy]; }
  toWorld(sx, sy) { return [(sx - this.ox) / this.scale, -(sy - this.oy) / this.scale]; }

  fit(minx, miny, maxx, maxy, margin = 40) {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    this._pendingFit = [minx, miny, maxx, maxy, margin];
    if (w < margin * 2 + 10 || h < margin * 2 + 10) return; // görünür değil: gösterildiğinde sığdırılır
    this._pendingFit = null;
    const bw = Math.max(maxx - minx, 1e-3), bh = Math.max(maxy - miny, 1e-3);
    this.scale = Math.min((w - margin * 2) / bw, (h - margin * 2) / bh);
    this.ox = (w - bw * this.scale) / 2 - minx * this.scale;
    this.oy = (h + bh * this.scale) / 2 + miny * this.scale;
    this.redraw();
  }

  redraw() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    this.g.clearRect(0, 0, w, h);
    this.draw(this.g, w, h);
  }

  /** Arka plana metre ızgarası çizer. */
  grid(step = 1) {
    const g = this.g, w = this.el.clientWidth, h = this.el.clientHeight;
    if (!(this.scale > 0) || !Number.isFinite(this.scale)) return;
    let s = step;
    while (s * this.scale < 18 && s < 1e7) s *= 5;
    const [x0, y1] = this.toWorld(0, 0), [x1, y0] = this.toWorld(w, h);
    g.strokeStyle = '#e3e7ec'; g.lineWidth = 1;
    g.beginPath();
    for (let x = Math.floor(x0 / s) * s; x <= x1; x += s) { const [sx] = this.toScreen(x, 0); g.moveTo(sx, 0); g.lineTo(sx, h); }
    for (let y = Math.floor(y0 / s) * s; y <= y1; y += s) { const [, sy] = this.toScreen(0, y); g.moveTo(0, sy); g.lineTo(w, sy); }
    g.stroke();
  }
}

export { segDist } from './segdist.js';
