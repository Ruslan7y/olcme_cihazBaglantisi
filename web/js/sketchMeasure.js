// "Çizerek ölç": odanın kaba krokisi elle çizilir, sonra duvarlar sırayla ölçülür.
// Her ölçüm (elle, klavye modlu ya da Bluetooth lazer metreden) etkin duvara yazılır ve sıradaki duvara geçilir.
// Ölçülmemiş duvarlar, oda kapanacak şekilde otomatik hesaplanır (her eksende tek bilinmeyen kaldıysa kesin sonuç).
import { Canvas2D, segDist } from './editor2d.js';
import { h, toast, fmt } from './ui.js';
import { hub, parseMeasurement, deviceDialog } from './measure.js';
import { t } from './i18n.js';
import { strokeToEdges, solveEdges, signedArea } from './sketchGeom.js';
export { strokeToEdges, solveEdges };

export class SketchMeasureEditor {
  constructor(container, { onSave, onCancel }) {
    this.onSave = onSave; this.onCancel = onCancel;
    this.root = h('div', { class: 'editor sketch' });
    this.bar = h('div', { class: 'editor-bar' });
    this.hint = h('div', { class: 'editor-hint' });
    const body = h('div', { class: 'sketch-body' });
    this.stage = h('div', { class: 'editor-stage' });
    this.side = h('div', { class: 'sketch-side' });
    body.append(this.stage, this.side);
    this.root.append(this.bar, body, this.hint);
    container.append(this.root);
    this.cv = new Canvas2D(this.stage);
    this.cv.draw = (g) => this._draw(g);
    this.allow45 = false;
    this.reset();
    this._buildBar();
    this._bind();
    hub.on((v, src) => this._onMeasure(v, src));
    hub.onStatus(() => this._renderDevice());
  }

  reset(room = null, context = []) {
    this.context = context || [];
    this.editId = room?.id || null;
    this.anchor = room ? room.anchor : null;
    this.origin = room?.anchor ? [...room.anchor] : this._freeSpot();
    this.edges = room ? room.edges.map((e) => ({ ...e })) : [];
    this.doors = room ? room.doors.map((d) => ({ ...d })) : [];
    this.meta = { name: room?.name || 'Oda', kind: room?.kind || 'oda', h: room?.h || 2.8, photos: room?.photos || [] };
    this.phase = this.edges.length ? 'measure' : 'draw';
    this.active = 0;
    this.doorStep = null;
    this.stroke = null;
    this.solved = this.edges.length ? solveEdges(this.edges) : null;
  }

  /** context: diğer odaların çokgenleri ve adları (çizimde referans olarak gösterilir). */
  open(room = null, context = []) {
    this.reset(room, context);
    this.root.hidden = false;
    this.cv.resize();
    if (this.solved) this._fit(); else this._fitDraw();
    this._renderSide(); this._setHint();
  }

  _ctxBounds() {
    const pts = this.context.flatMap((c) => c.poly);
    if (!pts.length) return null;
    return { minx: Math.min(...pts.map((p) => p[0])), maxx: Math.max(...pts.map((p) => p[0])), miny: Math.min(...pts.map((p) => p[1])), maxy: Math.max(...pts.map((p) => p[1])) };
  }

  _freeSpot() {
    const b = this._ctxBounds();
    return b ? [b.maxx + 1, b.miny] : [0, 0];
  }

  _fitDraw() {
    const b = this._ctxBounds();
    if (b) this.cv.fit(b.minx - 1, b.miny - 2, b.maxx + 9, b.maxy + 2, 40);
    else this.cv.fit(-1, -1, 9, 7);
  }

  show(v) { this.root.hidden = !v; if (v) this.cv.resize(); }

  _buildBar() {
    const b = (label, fn, cls = '') => h('button', { class: cls, onclick: fn }, label);
    const chk = h('input', { type: 'checkbox' });
    chk.onchange = () => { this.allow45 = chk.checked; };
    this.bar.append(
      b('Yeniden çiz', () => { this.edges = []; this.doors = []; this.solved = null; this.phase = 'draw'; this._fitDraw(); this._renderSide(); this._setHint(); }),
      b('▭ Dikdörtgen oda', () => this._rect()),
      h('label', { class: 'check bar-check' }, chk, ' 45° duvarlara izin ver'),
      b('Ölçüm cihazı…', () => deviceDialog()),
      b('Sığdır', () => this._fit()),
    );
  }

  _rect() {
    this.edges = [[1, 0], [0, 1], [-1, 0], [0, -1]].map((dir, i) => ({ dir, sketch: i % 2 ? 3 : 4, len: null }));
    this.doors = []; this.active = 0; this.phase = 'measure';
    if (!this.editId) this.origin = this._freeSpot();
    this._resolve(true);
  }

  _fit() {
    if (!this.solved) return;
    const v = this._world(this.solved.verts);
    const xs = v.map((p) => p[0]), ys = v.map((p) => p[1]);
    this.cv.fit(Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1, 50);
  }

  _resolve(fit = false) {
    this.solved = solveEdges(this.edges);
    if (fit) this._fit(); else this.cv.redraw();
    this._renderSide(); this._setHint();
  }

  _setHint() {
    if (this.phase === 'draw') { this.hint.textContent = 'Odanın kaba şeklini tek seferde çizin (fare, kalem ya da parmak). Ölçü önemli değil; duvarlar dik açıya oturtulur. Ya da "Dikdörtgen oda".'; return; }
    const n = this.edges.length;
    this.hint.textContent = this.doorStep
      ? `Kapı ölçümü: ${this.doorStep === 'pos' ? 'duvarın başlangıç noktasından (yeşil) kapı kenarına mesafe' : 'kapı genişliği'}`
      : `Duvar ${this.active + 1}/${n} seçili (turuncu): yeşil noktadan ok yönünde ölçün. Başka duvarı ölçmek için çizimde o duvara dokunun. Ölçülmeyen duvarlar otomatik hesaplanır.`;
  }

  _bind() {
    const cv = this.cv.cv;
    cv.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' && this.cv.touches > 1) { this.stroke = null; this.cv.redraw(); return; }
      if (e.button !== 0) return;
      const [x, y] = this.cv.toWorld(e.offsetX, e.offsetY);
      if (this.phase === 'draw') { this.stroke = [[x, y]]; cv.setPointerCapture(e.pointerId); return; }
      // duvar seç: duvara ya da ölçü etiketine dokun (parmakla rahat basılsın diye geniş alan)
      const best = this._edgeAt(e.offsetX, e.offsetY);
      if (best >= 0) {
        this.active = best; this.doorStep = null;
        this.cv.redraw(); this._renderSide(); this._setHint();
        this._flashWall();
      }
    });
    cv.addEventListener('pointermove', (e) => {
      if (this.phase === 'measure' && !this.stroke) {
        const hv = this._edgeAt(e.offsetX, e.offsetY);
        if (hv !== this.hover) { this.hover = hv; cv.style.cursor = hv >= 0 ? 'pointer' : ''; this.cv.redraw(); }
        return;
      }
      if (!this.stroke || this.cv.touches > 1) return;
      this.stroke.push(this.cv.toWorld(e.offsetX, e.offsetY));
      this.cv.redraw();
    });
    cv.addEventListener('pointerup', () => {
      if (!this.stroke) return;
      const edges = strokeToEdges(this.stroke, this.allow45);
      this.stroke = null;
      if (!edges) { toast('Şekil anlaşılamadı. Odanın çevresini tek çizgide, kapalı olarak çizin.', 'warn'); this.cv.redraw(); return; }
      this.edges = edges; this.doors = []; this.active = 0; this.phase = 'measure';
      if (!this.editId) this.origin = [...edges.origin];
      this._resolve(true);
      toast(`${edges.length} duvar tanındı. Şimdi duvarları sırayla ölçün.`, 'ok');
    });
    window.addEventListener('keydown', (e) => {
      if (this.root.hidden || this.phase !== 'measure') return;
      const a = document.activeElement;
      if (!document.getElementById('modal').hidden) return;
      if (a !== this.input && !['INPUT', 'SELECT', 'TEXTAREA'].includes(a?.tagName) && /^[0-9.,]$/.test(e.key)) this.input?.focus();
    }, true);
  }

  _onMeasure(v, src) {
    if (this.root.hidden || this.phase !== 'measure') return;
    if (this.doorStep) {
      if (this.doorStep === 'pos') { this.pendingDoor = { side: this.active, pos: v }; this.doorStep = 'width'; }
      else {
        this.doors.push({ ...this.pendingDoor, width: v });
        this.doorStep = null;
        toast(`Kapı eklendi (${fmt(v, 2)} m).`, 'ok');
      }
      this._resolve(); return;
    }
    this.edges[this.active].len = v;
    const n = this.edges.length;
    // sıradaki ölçülmemiş duvar (kullanıcı kapattıysa seçili duvarda kal)
    let next = this.active;
    if (this.autoNext !== false) for (let k = 1; k <= n; k++) { const j = (this.active + k) % n; if (!(this.edges[j].len > 0)) { next = j; break; } }
    const first = this.edges.filter((e) => e.len > 0).length === 1;
    this.active = next;
    this._resolve(first);
    if (src === 'bluetooth') this._flash();
  }

  /** Ekran noktasına en yakın duvar (duvar çizgisi ya da etiketi, 40 px içinde). */
  _edgeAt(sx, sy) {
    if (!this.solved) return -1;
    const v = this._world(this.solved.verts).map(([x, y]) => this.cv.toScreen(x, y));
    let best = -1, bd = 40;
    for (let i = 0; i < v.length; i++) {
      const [ax, ay] = v[i], [bx, by] = v[(i + 1) % v.length];
      let { d } = segDist(sx, sy, ax, ay, bx, by);
      const lb = this.labelPos?.[i];
      if (lb) d = Math.min(d, Math.hypot(sx - lb[0], sy - lb[1]) * 0.7);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  _flashWall() { this._pulse = performance.now(); const tick = () => { this.cv.redraw(); if (performance.now() - this._pulse < 500) requestAnimationFrame(tick); }; tick(); }

  _world(verts) { const [ox, oy] = this.origin || [0, 0]; return verts.map(([x, y]) => [x + ox, y + oy]); }

  _flash() { this.root.classList.add('flash'); setTimeout(() => this.root.classList.remove('flash'), 350); }

  _renderDevice() {
    if (!this.devBox) return;
    const s = hub.status;
    this.devBox.innerHTML = '';
    this.devBox.append(
      h('span', { class: s.state === 'connected' ? 'ok-text' : s.state === 'unknown' ? 'warn-text' : 'muted' },
        s.state === 'connected' ? `● ${s.device || 'Cihaz'} bağlı` : s.state === 'unknown' ? '● Veri tanınmadı (öğretin)' : '● Cihaz yok: elle / klavye modu'),
      h('button', { class: 'link', onclick: () => deviceDialog() }, 'değiştir'));
  }

  _renderSide() {
    const S = this.side;
    S.innerHTML = '';
    if (this.phase === 'draw') {
      S.append(h('h4', {}, 'Çizerek ölç'),
        h('ol', { class: 'steps' }, h('li', {}, 'Odanın kaba şeklini çizin'), h('li', {}, 'Lazer metre ya da şerit metreyle duvarları sırayla ölçün'), h('li', {}, 'Kapıları ölçün, odayı kaydedin')),
        h('div', { class: 'muted small' }, 'Ölçüler Bluetooth lazer metreden, klavye modundan ya da elle girilebilir.'));
      this.devBox = h('div', { class: 'dev-status' }); S.append(this.devBox); this._renderDevice();
      return;
    }
    const n = this.edges.length;
    const sol = this.solved;
    const label = this.doorStep === 'pos' ? 'Kapıya mesafe (başlangıçtan)' : this.doorStep === 'width' ? 'Kapı genişliği' : `Seçili: Duvar ${this.active + 1} / ${n}`;
    this.input = h('input', { class: 'meas-input', type: 'text', inputmode: 'decimal', placeholder: `ölçü (${hub.unit})`, autocomplete: 'off' });
    const apply = () => {
      const v = parseMeasurement(this.input.value, hub.unit);
      if (!v) { toast('Ölçü anlaşılamadı.', 'warn'); this.input.select(); return; }
      this.input.value = '';
      hub.emit(v, 'manual');
    };
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); apply(); } });
    const last = hub.last ? h('div', { class: 'muted small' }, `Son ölçüm: ${fmt(hub.last.value, 3)} m (${{ bluetooth: 'Bluetooth', manual: 'elle/klavye' }[hub.last.source] || hub.last.source})`) : null;
    this.devBox = h('div', { class: 'dev-status' });
    S.append(
      h('div', { class: 'meas-head' }, label),
      h('div', { class: 'row' }, this.input, h('button', { class: 'primary', onclick: apply }, 'Uygula')),
      h('div', { class: 'muted small' }, 'Ölçeceğin duvara çizimde dokun; cihazdan gelen ölçü o duvara yazılır.'),
      last, this.devBox,
      (() => { const c = h('input', { type: 'checkbox', checked: this.autoNext !== false }); c.onchange = () => { this.autoNext = c.checked; }; return h('label', { class: 'check small' }, c, ' Ölçümden sonra sıradaki duvara geç'); })(),
      h('div', { class: 'row' },
        h('button', { onclick: () => { this.active = (this.active - 1 + n) % n; this.doorStep = null; this._resolve(); } }, '◀'),
        h('button', { onclick: () => { this.active = (this.active + 1) % n; this.doorStep = null; this._resolve(); } }, '▶'),
        h('button', { onclick: () => { this.edges[this.active].len = null; this._resolve(); } }, 'Ölçüyü sil'),
        h('button', { onclick: () => { this.doorStep = this.doorStep ? null : 'pos'; this._renderSide(); this._setHint(); this.cv.redraw(); }, class: this.doorStep ? 'active' : '' }, this.doorStep ? 'Kapıyı iptal' : '+ Kapı')),
    );
    this._renderDevice();
    // kenar listesi
    const tbl = h('div', { class: 'edge-list' });
    this.edges.forEach((e, i) => {
      const st = sol.status[i];
      tbl.append(h('div', { class: `edge-row ${i === this.active ? 'sel' : ''}`, onclick: () => { this.active = i; this.doorStep = null; this._resolve(); } },
        h('span', {}, `Duvar ${i + 1}`),
        h('b', { class: st }, `${st === 'estimated' ? '≈ ' : ''}${fmt(sol.L[i], 2)} m`),
        h('span', { class: 'muted small' }, { measured: 'ölçüldü', computed: 'hesaplandı', estimated: 'tahmini' }[st])));
    });
    S.append(tbl);
    if (this.doors.length) {
      S.append(h('h5', {}, 'Kapılar'));
      this.doors.forEach((d, i) => S.append(h('div', { class: 'edge-row' }, h('span', {}, `Duvar ${d.side + 1}`), h('span', {}, `${fmt(d.pos, 2)} m'den ${fmt(d.width, 2)} m`),
        h('button', { class: 'icon', onclick: () => { this.doors.splice(i, 1); this._resolve(); } }, '✕'))));
    }
    const area = Math.abs(signedArea(sol.verts));
    S.append(h('div', { class: sol.ok ? 'ok-text small' : 'warn-text small' },
      sol.ok ? `✓ Oda kapanıyor · alan ${fmt(area, 2)} m²` : sol.gap >= 0.02 ? `⚠ Ölçüler kapanmıyor: ${fmt(sol.gap * 100, 1)} cm fark. Bir duvarı yeniden ölçün ya da ölçüsünü silin.` : '⚠ Ölçüler bu şekle uymuyor (negatif duvar). Ölçüleri kontrol edin.'));
    const name = h('input', { value: this.meta.name });
    name.oninput = () => { this.meta.name = name.value; };
    const kind = h('select', {}, h('option', { value: 'oda', selected: this.meta.kind === 'oda' }, 'Oda'), h('option', { value: 'koridor', selected: this.meta.kind === 'koridor' }, 'Koridor'));
    kind.onchange = () => { this.meta.kind = kind.value; };
    const hh = h('input', { type: 'number', step: 0.01, value: this.meta.h });
    hh.onchange = () => { this.meta.h = parseFloat(hh.value) || 2.8; };
    S.append(h('div', { class: 'grid2' }, h('label', { class: 'inline' }, 'Ad', name), h('label', { class: 'inline' }, 'Tür', kind), h('label', { class: 'inline' }, 'Tavan (m)', hh)),
      h('div', { class: 'row' }, h('button', { onclick: () => this.onCancel?.() }, 'İptal'), h('button', { class: 'primary grow', onclick: () => this._save(false) }, this.editId ? 'Odayı güncelle' : 'Kaydet ve bitir')),
      this.editId ? null : h('button', { class: 'block accent', onclick: () => this._save(true) }, '＋ Kaydet ve yanına yeni oda çiz'));
    setTimeout(() => { if (!this.root.hidden && document.getElementById('modal').hidden) this.input?.focus(); }, 30);
  }

  _save(next = false) {
    const sol = this.solved;
    if (!sol?.ok) { toast('Oda kapanmıyor; önce ölçüleri düzeltin.', 'warn'); return; }
    let verts = sol.verts.map(([x, y]) => [x, y]);
    let edges = this.edges.map((e, i) => ({ dir: e.dir, sketch: e.sketch, len: e.len, L: sol.L[i] }));
    let doors = this.doors.map((d) => ({ ...d }));
    const n = verts.length;
    if (signedArea(verts) < 0) { // saat yönündeyse tersine çevir (iç normal hesabı için saat yönünün tersi)
      const L = edges.map((e) => e.L);
      verts = [verts[0], ...verts.slice(1).reverse()];
      edges = edges.slice().reverse().map((e) => ({ ...e, dir: [-e.dir[0], -e.dir[1]] }));
      doors = doors.map((d) => ({ ...d, side: n - 1 - d.side, pos: L[d.side] - d.pos - d.width }));
    }
    this.onSave?.({
      id: this.editId, name: this.meta.name || 'Oda', kind: this.meta.kind, h: this.meta.h, photos: this.meta.photos,
      poly: verts, edges: edges.map(({ dir, sketch, len }) => ({ dir, sketch, len })), doors, anchor: this.origin,
    }, { next });
  }

  _draw(g) {
    this.cv.grid(1);
    // diğer odalar (referans)
    for (const c of this.context) {
      g.fillStyle = 'rgba(100,116,139,0.13)'; g.strokeStyle = '#94a3b8'; g.lineWidth = 3;
      g.beginPath(); c.poly.forEach(([x, y], i) => { const [a, b] = this.cv.toScreen(x, y); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); g.fill(); g.stroke();
      const xs = c.poly.map((p) => p[0]), ys = c.poly.map((p) => p[1]);
      const [lx, ly] = this.cv.toScreen((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
      g.fillStyle = '#64748b'; g.font = '600 12px Segoe UI, Arial'; g.textAlign = 'center'; g.fillText(c.name, lx, ly); g.textAlign = 'left';
    }
    if (this.stroke) {
      g.strokeStyle = '#1d4ed8'; g.lineWidth = 3; g.lineJoin = 'round';
      g.beginPath();
      this.stroke.forEach(([x, y], i) => { const [a, b] = this.cv.toScreen(x, y); i ? g.lineTo(a, b) : g.moveTo(a, b); });
      g.stroke();
      return;
    }
    if (!this.solved) {
      g.fillStyle = '#94a3b8'; g.font = '16px Segoe UI, Arial'; g.textAlign = 'center';
      g.fillText(t(this.context.length ? 'Yeni odayı mevcut odaların yanına çizin' : 'Odanın şeklini buraya çizin'), this.cv.el.clientWidth / 2, 40);
      g.textAlign = 'left';
      return;
    }
    const { L, status } = this.solved;
    const verts = this._world(this.solved.verts);
    const S = (p) => this.cv.toScreen(p[0], p[1]);
    g.fillStyle = 'rgba(59,130,246,0.10)';
    g.beginPath(); verts.forEach((p, i) => { const [a, b] = S(p); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); g.fill();
    const n = verts.length;
    const ccw = signedArea(verts) > 0;
    for (let i = 0; i < n; i++) {
      const A = verts[i], B = verts[(i + 1) % n];
      const [ax, ay] = S(A), [bx, by] = S(B);
      const st = status[i], act = i === this.active;
      if (!act && i === this.hover) { g.strokeStyle = 'rgba(249,115,22,0.35)'; g.lineWidth = 16; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); }
      if (act && this._pulse && performance.now() - this._pulse < 500) { g.strokeStyle = 'rgba(249,115,22,0.3)'; g.lineWidth = 22; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); }
      g.setLineDash(st === 'estimated' ? [8, 6] : []);
      g.strokeStyle = act ? '#f97316' : st === 'measured' ? '#1d4ed8' : st === 'computed' ? '#334155' : '#d97706';
      g.lineWidth = act ? 8 : 4;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      g.setLineDash([]);
      // dışa doğru etiket
      const e = this.edges[i];
      const out = ccw ? [e.dir[1], -e.dir[0]] : [-e.dir[1], e.dir[0]];
      const mx = (A[0] + B[0]) / 2 + out[0] * (22 / this.cv.scale), my = (A[1] + B[1]) / 2 + out[1] * (22 / this.cv.scale);
      const [lx, ly] = this.cv.toScreen(mx, my);
      this.labelPos = this.labelPos || [];
      this.labelPos[i] = [lx, ly];
      const txt = `${act ? `${i + 1} · ` : ''}${st === 'estimated' ? '≈' : ''}${fmt(L[i], 2)} m`;
      g.font = '600 13px Segoe UI, Arial';
      const w = g.measureText(txt).width + 12;
      g.fillStyle = act ? '#f97316' : st === 'measured' ? '#1d4ed8' : st === 'computed' ? '#475569' : '#fff7ed';
      g.beginPath(); g.roundRect(lx - w / 2, ly - 11, w, 22, 6); g.fill();
      g.fillStyle = st === 'estimated' && !act ? '#b45309' : '#fff';
      g.fillText(txt, lx - w / 2 + 6, ly + 5);
      if (act) { // başlangıç noktası ve yön oku
        g.fillStyle = '#16a34a'; g.beginPath(); g.arc(ax, ay, 8, 0, Math.PI * 2); g.fill();
        const t = 0.6, px = ax + (bx - ax) * t, py = ay + (by - ay) * t, ang = Math.atan2(by - ay, bx - ax);
        g.fillStyle = '#f97316'; g.beginPath();
        g.moveTo(px + Math.cos(ang) * 12, py + Math.sin(ang) * 12);
        g.lineTo(px + Math.cos(ang + 2.5) * 12, py + Math.sin(ang + 2.5) * 12);
        g.lineTo(px + Math.cos(ang - 2.5) * 12, py + Math.sin(ang - 2.5) * 12);
        g.fill();
      }
    }
    // kapılar
    for (const d of this.doors) {
      const A = verts[d.side], e = this.edges[d.side];
      const p0 = [A[0] + e.dir[0] * d.pos, A[1] + e.dir[1] * d.pos], p1 = [p0[0] + e.dir[0] * d.width, p0[1] + e.dir[1] * d.width];
      const [a, b] = S(p0), [c, dd] = S(p1);
      g.strokeStyle = '#ffffff'; g.lineWidth = 9; g.beginPath(); g.moveTo(a, b); g.lineTo(c, dd); g.stroke();
      g.strokeStyle = '#16a34a'; g.lineWidth = 2; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(a, b); g.lineTo(c, dd); g.stroke(); g.setLineDash([]);
    }
  }
}
