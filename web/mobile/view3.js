// 3B ekranı: ölçülen odalar ve fotoğraftan kaplanan duvarlar. Dışarıdan bakılır ya da içine girilir.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { h, toast } from '../js/ui.js';
import { docRooms, docFloors, toProgramRoom } from '../js/sync/plan.js';
import { roomEdges, doorSegments, edgeOpenings } from '../js/roomsSource.js';
import { stairMesh } from '../js/house.js';
import { loadLooks, roomLayer, freeLayer } from '../js/phototex.js';
import { pointInPolygon } from '../js/geometry.js';
import { ico, btn } from './kit.js';

export class View3 {
  constructor(app) {
    this.app = app; this.wrap = h('div', { class: 'stage three' }); this.dock = h('div', { class: 'dock' }); this.el = h('section', { class: 'page v3' }, h('div', { class: 'stage-wrap' }, this.wrap), this.dock);
  }
  _init() {
    const r = this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' }); r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); r.toneMapping = THREE.NoToneMapping; this.wrap.append(r.domElement);
    this.s = new THREE.Scene(); this.s.background = new THREE.Color('#e8ecf0'); this.s.add(new THREE.HemisphereLight('#ffffff', '#e4ded4', 2.7)); const d = new THREE.DirectionalLight('#fff4e2', 1.0); d.position.set(3, 7, 4.5); this.s.add(d);
    this.c = new THREE.PerspectiveCamera(50, 1, 0.05, 300); this.o = new OrbitControls(this.c, r.domElement); this.o.maxPolarAngle = 1.5; this.o.addEventListener('change', () => this.render());
    new ResizeObserver(() => this.size()).observe(this.wrap); this._look();
  }
  size() { const w = this.wrap.clientWidth, H = this.wrap.clientHeight; if (!w || !H || !this.r) return; this.r.setSize(w, H); this.c.aspect = w / H; if (this.inside) this._fov(); this.c.updateProjectionMatrix(); this.render(); }
  /** Bakan kişiye sırtı dönük duvarlar gizlenir: odanın içi her yönden görünür. */
  render() { if (!this.r) return; const c = this.c.position; for (const w of this.g?.children || []) if (w.userData.ceiling) w.visible = !!this.inside; else if (w.userData.n) { for (const m of w.children) if (m.userData.cap) m.visible = !this.inside; w.visible = !!this.inside || (c.x - w.userData.p.x) * w.userData.n.x + (c.z - w.userData.p.z) * w.userData.n.z > 0; } this.r.render(this.s, this.c); }
  async show() { if (!this.r) { try { this._init(); } catch { this.wrap.replaceChildren(h('div', { class: 'empty' }, h('b', {}, '3B bu telefonda açılamadı'))); return; } } this.size(); await this.update(); }
  async update() {
    if (!this.r) return; const run = (this.run = {}), rooms = docRooms(this.app.doc, this.app.floor).filter((r) => r.sol.L.every((l) => l > 0)); this.rooms = rooms; const looks = await loadLooks(this.app.doc, rooms, (id) => this.app.blob(id)); if (run !== this.run) return;
    freeLayer(this.g); const pr = rooms.map(toProgramRoom), seg = doorSegments(pr); this.g = roomLayer(rooms, looks, { all: true, holesOf: (r, i) => { const q = pr[rooms.indexOf(r)]; return edgeOpenings(q, roomEdges(q)[i], seg); } }); // komşu odadaki kapı bu odadan da görünür
    const fh = docFloors(this.app.doc).find((f) => f.id === this.app.floor)?.h || 3; for (const [, s] of this.app.doc.list('s/')) if (s.floor === this.app.floor) this.g.add(stairMesh(s, fh)); this.s.add(this.g); this.n = [...looks.values()].reduce((s, l) => s + Object.keys(l.parts).length, 0);
    const key = rooms.map((r) => r.id).join(); if (key !== this.key) { this.key = key; if (this.inside && !rooms.some((r) => r.id === this.inside)) this.inside = null; this.wantFit = true; } if (this.n && !this.hadPhoto) { this.hadPhoto = true; this.wantFit = true; } if (this.wantFit && !this.inside) { this.wantFit = false; this.fit(); } const go = rooms.find((r) => r.id === this.app.enterNext); if (go) { this.app.enterNext = null; const e = go.edges[1]; this.yaw = Math.atan2(e.dir[1], e.dir[0]); this.enter(go); const p = go.verts[0], w = go.edges[0], L = go.sol.L; this.c.position.set(p[0] + w.dir[0] * L[0] / 2 + e.dir[0] * 0.05, Math.min(1.6, go.h * 0.55), -(p[1] + w.dir[1] * L[0] / 2 + e.dir[1] * 0.05)); this.c.fov = 74; this.c.updateProjectionMatrix(); this._aim(); }
    this._dock(); this.render();
  }
  fit() { const v = this.rooms.flatMap((r) => r.verts); if (!v.length) return; const X = v.map((p) => p[0]), Y = v.map((p) => p[1]), cx = (Math.min(...X) + Math.max(...X)) / 2, cy = (Math.min(...Y) + Math.max(...Y)) / 2, R = Math.max(Math.max(...X) - Math.min(...X), Math.max(...Y) - Math.min(...Y), 3); this.inside = null; this.o.enabled = true; this.c.fov = 50; this.c.updateProjectionMatrix(); this.o.target.set(cx, 0.8, -cy); { // fotoğraflı duvar varsa ona karşıdan bakılır; ev ekrana sığacak kadar uzaklaşılır
      const w = this.g?.children.find((q) => q.userData.n && q.children[0]?.userData.photo)?.userData.n, a = w ? Math.atan2(w.z, w.x) - 0.45 : 0.95, k = R * (this.c.aspect < 0.8 ? 2 : 1.3) + 1.5; this.c.position.set(cx + Math.cos(a) * k * 0.72, 0.8 + k * 0.8, -cy + Math.sin(a) * k * 0.72); } this.o.update(); this.render(); }
  enter(r) { let p = [r.verts.reduce((s, v) => s + v[0], 0) / r.verts.length, r.verts.reduce((s, v) => s + v[1], 0) / r.verts.length]; if (!pointInPolygon(p[0], p[1], r.verts)) { const e = r.edges[0], a = r.verts[0]; p = [a[0] + e.dir[0] * r.sol.L[0] / 2 - e.dir[1] * 0.8, a[1] + e.dir[1] * r.sol.L[0] / 2 + e.dir[0] * 0.8]; } this.inside = r.id; this.o.enabled = false; this.yaw = this.yaw ?? 0; this.pitch = 0; this._fov(); this.c.position.set(p[0], 1.6, -p[1]); this._aim(); this._dock(); }
  _fov() { this.c.fov = Math.min(100, Math.max(60, (Math.atan(Math.tan(0.6) / this.c.aspect) * 360) / Math.PI)); this.c.updateProjectionMatrix(); }
  _aim() { const q = Math.cos(this.pitch); this.c.lookAt(this.c.position.x + Math.cos(this.yaw) * q, this.c.position.y + Math.sin(this.pitch), this.c.position.z - Math.sin(this.yaw) * q); this.render(); }
  _look() { // içerideyken: sürükle = bak, yere dokun = oraya git
    const el = this.r.domElement; let a = null; el.addEventListener('pointerdown', (e) => { if (this.inside) a = { x: e.clientX, y: e.clientY, m: 0, ox: e.offsetX, oy: e.offsetY }; });
    el.addEventListener('pointermove', (e) => { if (!a) return; const dx = e.clientX - a.x, dy = e.clientY - a.y; a.m += Math.abs(dx) + Math.abs(dy); a.x = e.clientX; a.y = e.clientY; this.yaw += dx * 0.005; this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch + dy * 0.005)); this._aim(); });
    const up = () => { const q = a; a = null; if (!q || q.m > 8) return; const R = new THREE.Raycaster(); R.setFromCamera(new THREE.Vector2((q.ox / el.clientWidth) * 2 - 1, 1 - (q.oy / el.clientHeight) * 2), this.c); const hit = R.intersectObjects(this.g.children, true).find((k) => k.object.isMesh); if (!hit?.object.userData.floor) return; const to = hit.point, from = this.c.position.clone(), t0 = performance.now(); this.inside = hit.object.userData.room; const st = (t) => { const k = Math.min(1, (t - t0) / 450), s = k * k * (3 - 2 * k); this.c.position.x = from.x + (to.x - from.x) * s; this.c.position.z = from.z + (to.z - from.z) * s; this._aim(); if (k < 1) requestAnimationFrame(st); }; requestAnimationFrame(st); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', () => { a = null; });
  }
  _dock() {
    const D = this.dock; if (!this.rooms.length) { D.replaceChildren(h('div', { class: 'hint' }, h('b', {}, 'Önce plan ekranında oda çizin'))); return; }
    D.replaceChildren(h('small', { class: 'dim' }, this.inside ? 'Sürükleyerek etrafa bakın, yere dokunarak yürüyün.' : this.n ? 'Fotoğrafını kapladığınız duvarlar gerçek görüntüsüyle.' : 'Duvarları gerçek görüntüsüyle görmek için fotoğraf çekip "Duvara kapla" deyin.'),
      h('div', { class: 'chips scroll-x' }, this.inside ? h('button', { onclick: () => { this.fit(); this._dock(); } }, ico('cube'), 'Dışarıdan bak') : null, ...this.rooms.map((r) => h('button', { class: this.inside === r.id ? 'on' : '', onclick: () => this.enter(r) }, ico('walk'), r.name))));
  }
}
