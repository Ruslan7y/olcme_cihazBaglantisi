// Fotoğraf + ölçü ile plan çıkarma.
// 1) Plan/kroki fotoğrafı yüklenir  2) 4 köşe ile perspektif düzeltilir (isteğe bağlı gerçek en-boy ile)
// 3) İki nokta + gerçek mesafe ile ölçek verilir  4) Duvarlar otomatik önerilir / elle çizilir-düzeltilir
// Duvarlar görüntü pikselinde saklanır, 3B'ye aktarırken metreye çevrilir.
import { Canvas2D, segDist } from './editor2d.js';
import { rectify } from './geometry.js';
import { h, ask, toast, busy, pickFiles, readFileAsDataURL, shrinkImage, loadImage, fmt } from './ui.js';

/** Basit duvar algılama: koyu piksellerden uzun yatay/dikey bantlar bulunur (çoğu plan diktir). */
export function detectWalls(img) {
  const k = Math.min(1, 1200 / Math.max(img.width, img.height));
  const W = Math.round(img.width * k), H = Math.round(img.height * k);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  // gri ton + Otsu eşiği
  const gray = new Uint8Array(W * H), hist = new Array(256).fill(0);
  for (let i = 0; i < gray.length; i++) {
    const a = d[i * 4 + 3];
    const v = a < 10 ? 255 : Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
    gray[i] = v; hist[v]++;
  }
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = gray.length - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; thr = t; }
  }
  const dark = (x, y) => gray[y * W + x] < Math.min(thr, 170);
  const minLen = Math.max(12, Math.round(Math.max(W, H) * 0.035));
  const maxThick = Math.max(4, Math.round(Math.max(W, H) * 0.03));

  const scan = (horizontal) => {
    const A = horizontal ? H : W, B = horizontal ? W : H;
    const bands = [], active = [];
    for (let a = 0; a < A; a++) {
      const runs = [];
      let s = -1;
      for (let b = 0; b <= B; b++) {
        const on = b < B && (horizontal ? dark(b, a) : dark(a, b));
        if (on && s < 0) s = b;
        if (!on && s >= 0) { if (b - s >= minLen) runs.push([s, b]); s = -1; }
      }
      const next = [];
      for (const [r0, r1] of runs) {
        const m = active.find((bd) => bd.last === a - 1 && Math.min(bd.e, r1) - Math.max(bd.s, r0) > 0.5 * Math.min(bd.e - bd.s, r1 - r0));
        if (m) { m.last = a; m.a1 = a; m.s = Math.min(m.s, r0); m.e = Math.max(m.e, r1); next.push(m); }
        else { const nb = { a0: a, a1: a, s: r0, e: r1, last: a }; bands.push(nb); next.push(nb); }
      }
      active.length = 0; active.push(...next);
    }
    return bands
      .filter((bd) => bd.a1 - bd.a0 + 1 <= maxThick)
      .map((bd) => {
        const m = (bd.a0 + bd.a1 + 1) / 2;
        return horizontal ? { x1: bd.s, y1: m, x2: bd.e, y2: m } : { x1: m, y1: bd.s, x2: m, y2: bd.e };
      });
  };
  const segs = [...scan(true), ...scan(false)];
  return segs.map((s) => ({ x1: s.x1 / k, y1: s.y1 / k, x2: s.x2 / k, y2: s.y2 / k }));
}

/** Merdiven algılama: eşit aralıklı, eş boylu en az 6 paralel çizgi (basamaklar). */
export function detectStairs(img) {
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const W = Math.round(img.width * k), H = Math.round(img.height * k);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const dark = (x, y) => 0.299 * d[(y * W + x) * 4] + 0.587 * d[(y * W + x) * 4 + 1] + 0.114 * d[(y * W + x) * 4 + 2] < 190;
  const big = Math.max(W, H), minLen = big * 0.025, maxLen = big * 0.15;
  const out = [];
  for (const horizontal of [true, false]) {
    const A = horizontal ? H : W, B = horizontal ? W : H, lines = [];
    for (let a = 0; a < A; a++) {
      let s = -1;
      for (let b = 0; b <= B; b++) {
        const on = b < B && (horizontal ? dark(b, a) : dark(a, b));
        if (on && s < 0) s = b;
        if (!on && s >= 0) {
          if (b - s >= minLen && b - s <= maxLen) {
            const m = lines.find((l) => a - l.a1 <= 1 && Math.abs(l.s - s) < 5 && Math.abs(l.e - b) < 5);
            if (m) m.a1 = a; else lines.push({ a0: a, a1: a, s, e: b });
          }
          s = -1;
        }
      }
    }
    const thin = lines.filter((l) => l.a1 - l.a0 < big * 0.006).map((l) => ({ p: (l.a0 + l.a1) / 2, s: l.s, e: l.e })).sort((x, y) => x.p - y.p);
    const used = new Set();
    for (let i = 0; i < thin.length; i++) {
      if (used.has(i)) continue;
      const first = thin[i], len = first.e - first.s, chain = [i];
      let last = first, gap = 0;
      for (let j = i + 1; j < thin.length; j++) {
        const t = thin[j], dp = t.p - last.p;
        if (used.has(j) || Math.abs(t.s - first.s) > len * 0.15 || Math.abs(t.e - first.e) > len * 0.15) continue;
        if (dp < big * 0.008) continue;
        if (dp > len * 0.6 || (gap && Math.abs(dp - gap) > Math.max(2.5, gap * 0.25))) break;
        gap = gap || dp; last = t; chain.push(j);
      }
      if (chain.length < 6) continue;
      chain.forEach((j) => used.add(j));
      const p0 = first.p / k, p1 = last.p / k, s = first.s / k, e = first.e / k, n = chain.length;
      out.push(horizontal ? { x: s, y: p0, w: e - s, h: p1 - p0, dir: 'up', n } : { x: p0, y: s, w: p1 - p0, h: e - s, dir: 'right', n });
    }
  }
  return out;
}

const inStair = (st, x, y, m) => x >= st.x - m && x <= st.x + st.w + m && y >= st.y - m && y <= st.y + st.h + m;

export class PhotoEditor {
  constructor(container, onChange) {
    this.onChange = onChange;
    this.root = h('div', { class: 'editor' });
    this.bar = h('div', { class: 'editor-bar' });
    this.hint = h('div', { class: 'editor-hint' });
    this.stage = h('div', { class: 'editor-stage' });
    this.root.append(this.bar, this.stage, this.hint);
    container.append(this.root);
    this.cv = new Canvas2D(this.stage);
    this.cv.draw = (g) => this._draw(g);
    this.state = { img: null, imgW: 0, imgH: 0, ppm: null, walls: [], stairs: [], height: 2.8 };
    this.imgEl = null;
    this.tool = 'none';
    this.pts = [];
    this.mouse = null;
    this.sel = -1;
    this._buildBar();
    this._bindMouse();
    this._setHint();
  }

  _buildBar() {
    const b = (label, fn, cls = '') => h('button', { class: cls, onclick: fn }, label);
    this.btn = {
      load: b('Fotoğraf yükle', () => this.load(), 'primary'),
      corners: b('1 · Perspektif düzelt', () => this.setTool('corners')),
      scale: b('2 · Ölçek ver', () => this.setTool('scale')),
      detect: b('3 · Duvarları bul', () => this.detect()),
      draw: b('Duvar çiz', () => this.setTool('draw')),
      stair: b('Merdiven çiz', () => this.setTool('stair')),
      flip: b('Merdiven yönü', () => this.turnStair()),
      select: b('Seç / sil', () => this.setTool('select')),
      length: b('Uzunluk düzelt', () => this.fixLength()),
      clear: b('Duvarları temizle', () => { this.state.walls = []; this.state.stairs = []; this.sel = -1; this.selStair = -1; this._changed(); }),
      fit: b('Sığdır', () => this.fit()),
    };
    this.bar.append(...Object.values(this.btn));
  }

  show(v) { this.root.hidden = !v; if (v) { this.cv.resize(); if (this.imgEl) this.fit(); } }

  getState() { return { ...this.state, walls: this.state.walls.map((w) => ({ ...w })), stairs: this.state.stairs.map((s) => ({ ...s })) }; }

  async setState(s) {
    this.state = { img: null, imgW: 0, imgH: 0, ppm: null, walls: [], stairs: [], height: 2.8, ...(s || {}) };
    this.imgEl = this.state.img ? await loadImage(this.state.img) : null;
    this.sel = -1; this.selStair = -1; this.pts = [];
    this.fit(); this._setHint();
  }

  fit() {
    if (this.imgEl) this.cv.fit(0, -this.state.imgH, this.state.imgW, 0, 30);
    else this.cv.redraw();
  }

  _changed() { this.cv.redraw(); this._setHint(); this.onChange?.(); }

  async load() {
    const [file] = await pickFiles('image/*');
    if (!file) return;
    busy(true, 'Fotoğraf hazırlanıyor…');
    try {
      const data = await shrinkImage(await readFileAsDataURL(file), 2400);
      this.imgEl = await loadImage(data);
      this.state = { ...this.state, img: data, imgW: this.imgEl.width, imgH: this.imgEl.height, ppm: null, walls: [], stairs: [] };
      this.sel = -1;
      this.fit();
      this.setTool('corners');
      toast('Fotoğraf yüklendi. Planın 4 köşesine sırayla tıklayın (perspektif düzeltme).');
    } catch (e) { toast(e.message, 'error'); }
    busy(false);
    this._changed();
  }

  setTool(t) {
    if (!this.imgEl && t !== 'none') { toast('Önce bir fotoğraf yükleyin.', 'warn'); return; }
    this.tool = t; this.pts = [];
    for (const [k, el] of Object.entries(this.btn)) el.classList.toggle('active', k === t || (k === 'corners' && t === 'corners'));
    this.cv.cv.style.cursor = t === 'none' ? '' : 'crosshair';
    this._setHint(); this.cv.redraw();
  }

  _setHint() {
    const s = this.state;
    const scale = s.ppm ? `Ölçek: 1 m = ${fmt(s.ppm, 1)} px` : 'Ölçek verilmedi';
    const msg = {
      none: this.imgEl ? 'Bir araç seçin. Tekerlek: yakınlaştır, sağ/orta tuş sürükle: kaydır.' : 'Plan ya da kroki fotoğrafı yükleyerek başlayın.',
      corners: `Planın köşelerine sırayla tıklayın: sol üst → sağ üst → sağ alt → sol alt (${this.pts.length}/4). Düzgün çekilmişse bu adımı atlayabilirsiniz.`,
      scale: `Gerçek uzunluğunu bildiğiniz bir duvarın iki ucuna tıklayın (${this.pts.length}/2).`,
      draw: 'Tıklayarak duvar çizin. Çift tık / Enter / sağ tık: bitir. Shift: dik açı. Uçlara otomatik yapışır.',
      stair: `Merdivenin iki karşı köşesine tıklayın (${this.pts.length}/2).`,
      select: 'Duvara tıklayıp seçin. Delete: sil, "Uzunluk düzelt": gerçek ölçüyü gir.',
    }[this.tool];
    this.hint.textContent = `${msg}   ·   ${scale}   ·   Duvar: ${s.walls.length}   ·   Merdiven: ${s.stairs.length}`;
  }

  // görüntü pikseli <-> ekran
  _ps(x, y) { return this.cv.toScreen(x, -y); }
  _pw(sx, sy) { const [x, y] = this.cv.toWorld(sx, sy); return [x, -y]; }

  _snap(x, y, shift) {
    const tol = 12 / this.cv.scale;
    let best = null, bd = tol;
    for (const w of this.state.walls) for (const [px, py] of [[w.x1, w.y1], [w.x2, w.y2]]) {
      const d = Math.hypot(px - x, py - y);
      if (d < bd) { bd = d; best = [px, py]; }
    }
    if (best) return best;
    if (shift && this.pts.length) {
      const [lx, ly] = this.pts[this.pts.length - 1];
      return Math.abs(x - lx) > Math.abs(y - ly) ? [x, ly] : [lx, y];
    }
    return [x, y];
  }

  _bindMouse() {
    const cv = this.cv.cv;
    cv.addEventListener('pointermove', (e) => {
      this.mouse = this._pw(e.offsetX, e.offsetY);
      this.shift = e.shiftKey;
      if (this.tool === 'draw' || this.tool === 'stair' || this.tool === 'scale' || this.tool === 'corners') this.cv.redraw();
    });
    cv.addEventListener('pointerup', (e) => {
      if (e.button === 2 && !this.cv.lastPanMoved && this.tool === 'draw') { this.pts = []; this.cv.redraw(); }
    });
    cv.addEventListener('click', (e) => this._click(e));
    cv.addEventListener('dblclick', () => { if (this.tool === 'draw') { this.pts = []; this.cv.redraw(); } });
    window.addEventListener('keydown', (e) => {
      if (this.root.hidden || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      if (e.key === 'Enter' || e.key === 'Escape') { this.pts = []; this.cv.redraw(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel >= 0) {
        this.state.walls.splice(this.sel, 1); this.sel = -1; this._changed();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.selStair >= 0) {
        this.state.stairs.splice(this.selStair, 1); this.selStair = -1; this._changed();
      }
    });
  }

  async _click(e) {
    if (!this.imgEl) return;
    let [x, y] = this._pw(e.offsetX, e.offsetY);
    if (this.tool === 'corners') {
      this.pts.push([x, y]);
      this._setHint(); this.cv.redraw();
      if (this.pts.length === 4) await this._doRectify();
    } else if (this.tool === 'scale') {
      this.pts.push([x, y]);
      this._setHint(); this.cv.redraw();
      if (this.pts.length === 2) {
        const [[ax, ay], [bx, by]] = this.pts;
        const px = Math.hypot(bx - ax, by - ay);
        const r = await ask({ title: 'Ölçek', text: `Seçilen iki nokta arası ${fmt(px, 0)} piksel.`, fields: [{ key: 'm', label: 'Gerçek mesafe (metre)', type: 'number', step: 0.01, value: '' }] });
        if (r && r.m > 0) { this.state.ppm = px / r.m; toast(`Ölçek ayarlandı: 1 m = ${fmt(this.state.ppm, 1)} px`, 'ok'); }
        this.setTool('none'); this._changed();
      }
    } else if (this.tool === 'draw') {
      [x, y] = this._snap(x, y, e.shiftKey);
      if (this.pts.length) {
        const [lx, ly] = this.pts[this.pts.length - 1];
        if (Math.hypot(x - lx, y - ly) > 2 / this.cv.scale) this.state.walls.push({ x1: lx, y1: ly, x2: x, y2: y });
      }
      this.pts.push([x, y]);
      this._changed();
    } else if (this.tool === 'stair') {
      this.pts.push([x, y]);
      if (this.pts.length === 2) {
        const [[ax, ay], [bx, by]] = this.pts;
        const st = { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
        if (st.w > 4 && st.h > 4) this.state.stairs.push({ ...st, dir: st.h >= st.w ? 'up' : 'right', n: 14 });
        this.pts = [];
      }
      this._changed();
    } else if (this.tool === 'select') {
      let best = -1, bd = 8 / this.cv.scale;
      this.state.walls.forEach((w, i) => { const { d } = segDist(x, y, w.x1, w.y1, w.x2, w.y2); if (d < bd) { bd = d; best = i; } });
      this.sel = best;
      this.selStair = best >= 0 ? -1 : this.state.stairs.findIndex((st) => inStair(st, x, y, 0));
      this.cv.redraw();
    }
  }

  async _doRectify() {
    const r = await ask({
      title: 'Perspektif düzeltme',
      text: 'İşaretlediğiniz dörtgenin gerçek ölçülerini biliyorsanız girin; ölçek de otomatik ayarlanır. Bilmiyorsanız boş bırakın.',
      fields: [
        { key: 'w', label: 'Gerçek en (sol üst → sağ üst), m', type: 'number', step: 0.01 },
        { key: 'h', label: 'Gerçek boy (sağ üst → sağ alt), m', type: 'number', step: 0.01 },
      ],
      ok: 'Düzelt',
    });
    if (!r) { this.setTool('none'); return; }
    const P = this.pts;
    let outW, outH, ppm = null;
    if (r.w > 0 && r.h > 0) {
      ppm = 2000 / Math.max(r.w, r.h);
      outW = Math.round(r.w * ppm); outH = Math.round(r.h * ppm);
    } else {
      const L = (a, b) => Math.hypot(P[b][0] - P[a][0], P[b][1] - P[a][1]);
      outW = Math.round((L(0, 1) + L(3, 2)) / 2); outH = Math.round((L(0, 3) + L(1, 2)) / 2);
      const k = Math.min(1, 2400 / Math.max(outW, outH)); outW = Math.round(outW * k); outH = Math.round(outH * k);
    }
    busy(true, 'Perspektif düzeltiliyor…');
    await new Promise((res) => setTimeout(res, 30));
    try {
      const out = rectify(this.imgEl, P, outW, outH);
      const data = out.toDataURL('image/jpeg', 0.9);
      this.imgEl = await loadImage(data);
      this.state = { ...this.state, img: data, imgW: outW, imgH: outH, walls: [], stairs: [], ppm };
      this.fit();
      toast(ppm ? 'Düzeltildi ve ölçek ayarlandı.' : 'Düzeltildi. Şimdi 2. adım: ölçek verin.', 'ok');
    } catch (e) { toast(e.message, 'error'); }
    busy(false);
    this.setTool(ppm ? 'none' : 'scale');
    this._changed();
  }

  detect() {
    if (!this.imgEl) { toast('Önce bir fotoğraf yükleyin.', 'warn'); return; }
    busy(true, 'Duvarlar aranıyor…');
    setTimeout(() => {
      const found = detectWalls(this.imgEl);
      const stairs = detectStairs(this.imgEl);
      // basamak çizgileri duvar sayılmasın
      this.state.walls = found.filter((w) => !stairs.some((st) => inStair(st, w.x1, w.y1, 4) && inStair(st, w.x2, w.y2, 4)
        && (st.dir === 'up' ? Math.abs(w.y1 - w.y2) < 1 : Math.abs(w.x1 - w.x2) < 1)));
      this.state.stairs = stairs;
      this.selStair = -1;
      busy(false);
      toast(`${this.state.walls.length} duvar, ${stairs.length} merdiven önerildi. Yanlışları "Seç / sil" ile silin, eksikleri "Duvar çiz" ile ekleyin.`, 'ok', 5000);
      this.setTool('select');
      this._changed();
    }, 30);
  }

  turnStair() {
    const st = this.state.stairs[this.selStair] || (this.state.stairs.length === 1 ? this.state.stairs[0] : null);
    if (!st) { toast('Önce "Seç / sil" ile bir merdiven seçin.', 'warn'); return; }
    const order = ['up', 'right', 'down', 'left'];
    st.dir = order[(order.indexOf(st.dir) + 1) % 4];
    this._changed();
  }

  async fixLength() {
    if (this.sel < 0) { toast('Önce "Seç / sil" ile bir duvar seçin.', 'warn'); return; }
    if (!this.state.ppm) { toast('Önce ölçek verin.', 'warn'); return; }
    const w = this.state.walls[this.sel];
    const cur = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) / this.state.ppm;
    const r = await ask({ title: 'Duvar uzunluğu', fields: [{ key: 'm', label: 'Gerçek uzunluk (m)', type: 'number', step: 0.01, value: cur.toFixed(2) }] });
    if (!r || !(r.m > 0)) return;
    const k = (r.m * this.state.ppm) / Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    w.x2 = w.x1 + (w.x2 - w.x1) * k; w.y2 = w.y1 + (w.y2 - w.y1) * k;
    this._changed();
  }

  _draw(g) {
    this.cv.grid(100);
    if (!this.imgEl) {
      g.fillStyle = '#64748b'; g.font = '16px Segoe UI, Arial'; g.textAlign = 'center';
      g.fillText('Plan veya kroki fotoğrafı yükleyin', this.cv.el.clientWidth / 2, this.cv.el.clientHeight / 2);
      g.textAlign = 'left';
      return;
    }
    const [sx, sy] = this._ps(0, 0);
    g.globalAlpha = 0.85;
    g.drawImage(this.imgEl, sx, sy, this.state.imgW * this.cv.scale, this.state.imgH * this.cv.scale);
    g.globalAlpha = 1;
    // duvarlar
    this.state.walls.forEach((w, i) => {
      const [ax, ay] = this._ps(w.x1, w.y1), [bx, by] = this._ps(w.x2, w.y2);
      g.strokeStyle = i === this.sel ? '#f97316' : '#2563eb';
      g.lineWidth = i === this.sel ? 5 : 3;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      g.fillStyle = '#1e3a8a';
      g.fillRect(ax - 2.5, ay - 2.5, 5, 5); g.fillRect(bx - 2.5, by - 2.5, 5, 5);
      if (this.state.ppm && (i === this.sel || this.cv.scale * Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 70)) {
        const m = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) / this.state.ppm;
        this._label(g, (ax + bx) / 2, (ay + by) / 2, `${fmt(m, 2)} m`);
      }
    });
    // merdivenler (ok çıkış yönünü gösterir)
    this.state.stairs.forEach((st, i) => {
      const [ax, ay] = this._ps(st.x, st.y), w = st.w * this.cv.scale, hh = st.h * this.cv.scale;
      g.fillStyle = i === this.selStair ? 'rgba(249,115,22,.3)' : 'rgba(22,163,74,.25)';
      g.strokeStyle = i === this.selStair ? '#f97316' : '#16a34a'; g.lineWidth = 2;
      g.fillRect(ax, ay, w, hh); g.strokeRect(ax, ay, w, hh);
      g.fillStyle = '#14532d'; g.font = 'bold 22px Arial'; g.textAlign = 'center';
      g.fillText({ up: '↑', down: '↓', left: '←', right: '→' }[st.dir], ax + w / 2, ay + hh / 2 + 8);
      g.textAlign = 'left';
    });
    // araç önizlemesi
    const P = this.pts;
    if (P.length) {
      g.strokeStyle = '#f97316'; g.lineWidth = 2; g.setLineDash(this.tool === 'draw' ? [] : [6, 4]);
      g.beginPath();
      P.forEach(([x, y], i) => { const [a, b] = this._ps(x, y); i ? g.lineTo(a, b) : g.moveTo(a, b); });
      if (this.mouse) {
        let [mx, my] = this.mouse;
        if (this.tool === 'draw') [mx, my] = this._snap(mx, my, this.shift);
        const [a, b] = this._ps(mx, my); g.lineTo(a, b);
        if (this.tool === 'draw' && this.state.ppm) {
          const [lx, ly] = P[P.length - 1];
          this._label(g, a + 14, b - 14, `${fmt(Math.hypot(mx - lx, my - ly) / this.state.ppm, 2)} m`);
        }
      }
      if (this.tool === 'corners' && P.length === 4) g.closePath();
      g.stroke(); g.setLineDash([]);
      P.forEach(([x, y], i) => {
        const [a, b] = this._ps(x, y);
        g.fillStyle = '#f97316'; g.beginPath(); g.arc(a, b, 6, 0, Math.PI * 2); g.fill();
        if (this.tool === 'corners') { g.fillStyle = '#fff'; g.font = 'bold 10px Arial'; g.fillText(String(i + 1), a - 3, b + 3.5); }
      });
    }
  }

  _label(g, x, y, text) {
    g.font = '600 12px Segoe UI, Arial';
    const w = g.measureText(text).width + 10;
    g.fillStyle = 'rgba(255,255,255,0.92)'; g.fillRect(x - w / 2, y - 9, w, 18);
    g.fillStyle = '#0f172a'; g.fillText(text, x - w / 2 + 5, y + 4);
  }

  toModel() { return photoToModel(this.state); }
}

/** 3B modele aktarım: piksel -> metre (y ekseni kuzeye döndürülür). */
export function photoToModel(s) {
  if (!s.img) throw new Error('Fotoğraf yüklenmedi.');
  if (!s.ppm) throw new Error('Ölçek verilmedi (2. adım).');
  if (!s.walls.length) throw new Error('Hiç duvar yok. "Duvarları bul" veya "Duvar çiz" kullanın.');
  const k = 1 / s.ppm, H = s.imgH;
  const walls = s.walls.map((w) => ({ x1: w.x1 * k, y1: (H - w.y1) * k, x2: w.x2 * k, y2: (H - w.y2) * k, h: s.height, t: 0.12 }));
  const stairs = (s.stairs || []).map((st) => ({ x: st.x * k, y: (H - st.y - st.h) * k, w: st.w * k, d: st.h * k, dir: st.dir, n: st.n, h: s.height }));
  return {
    walls, stairs, lines: [], areas: null,
    bounds: { minx: 0, miny: 0, maxx: s.imgW * k, maxy: H * k },
    floorImage: { src: s.img, w: s.imgW * k, h: H * k },
  };
}
