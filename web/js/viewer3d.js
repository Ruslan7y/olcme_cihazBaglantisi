// 3B görüntüleyici (three.js): duvarlar, zemin çizgileri, kapsama haritası, kameralar ve kamera önizlemesi.
// Plan koordinatı (x, y) -> dünya koordinatı (x, yükseklik, -y)
import * as THREE from 'three';
import { LEAF_OPEN } from './fieldtests.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DEG, pointInPolygon } from './geometry.js';
import { T, mtex, envTex, flatPoly, slab, stairMesh, roofMesh, gardenMesh, skyTex } from './house.js';
import { stairHole, stairHeight, stairBarriers } from './stairs.js';
import { furnMesh, ITEMS, newItem } from './furniture.js';

const W3 = (x, y, h = 0) => new THREE.Vector3(x, h, -y);

function hexToRgb(hex) {
  const n = parseInt(String(hex || '#888888').replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function textSprite(text, color = '#1f2937') {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const fs = 44;
  g.font = `600 ${fs}px Segoe UI, Arial, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + 28;
  c.width = w; c.height = fs + 22;
  g.font = `600 ${fs}px Segoe UI, Arial, sans-serif`;
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.strokeStyle = color; g.lineWidth = 4;
  g.beginPath(); g.roundRect(2, 2, w - 4, c.height - 4, 14); g.fill(); g.stroke();
  g.fillStyle = color; g.textBaseline = 'middle';
  g.fillText(text, 14, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  const k = 0.0062;
  s.scale.set(c.width * k, c.height * k, 1);
  s.renderOrder = 10;
  return s;
}

function disposeGroup(group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach((m) => { if (m.userData.shared) return; if (m.map && !m.map.userData.shared) m.map.dispose(); m.dispose(); });
    }
  });
  group.clear();
}

// ------------------------------------------------------------------ malzeme dokuları (prosedürel, dosya gerektirmez)
const _tex = {};
function canvasTex(key, size, draw, repeatM) {
  if (!_tex[key]) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.userData.repeatM = repeatM;
    _tex[key] = t;
  }
  return _tex[key];
}
const rnd = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** Parke: 1 m'lik dokuda 6 tahta sırası, kaydırmalı derzler. */
const woodTex = () => canvasTex('wood', 512, (g, n) => {
  const r = rnd(7);
  const rows = 6, rh = n / rows;
  for (let i = 0; i < rows; i++) {
    let x = -r() * n * 0.5;
    while (x < n) {
      const L = n * (0.45 + r() * 0.4);
      const v = 0.9 + r() * 0.18;
      g.fillStyle = `rgb(${Math.round(196 * v)},${Math.round(160 * v)},${Math.round(118 * v)})`;
      g.fillRect(x, i * rh, L, rh);
      g.strokeStyle = 'rgba(80,50,20,0.10)'; g.lineWidth = 1;
      for (let k = 0; k < 5; k++) { const yy = i * rh + r() * rh; g.beginPath(); g.moveTo(x, yy); g.lineTo(x + L, yy + (r() - 0.5) * 4); g.stroke(); }
      g.fillStyle = 'rgba(70,45,20,0.35)'; g.fillRect(x, i * rh, 2, rh);
      x += L;
    }
    g.fillStyle = 'rgba(70,45,20,0.30)'; g.fillRect(0, i * rh, n, 2);
  }
}, 1.2);
/** Seramik: 60 cm karo, açık derz. */
const tileTex = () => canvasTex('tile', 256, (g, n) => {
  g.fillStyle = '#e9edf1'; g.fillRect(0, 0, n, n);
  const r = rnd(3);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const v = 0.97 + r() * 0.05; g.fillStyle = `rgb(${Math.round(226 * v)},${Math.round(232 * v)},${Math.round(238 * v)})`; g.fillRect(i * n / 2 + 2, j * n / 2 + 2, n / 2 - 4, n / 2 - 4); }
}, 1.2);
/** Beton / epoksi zemin (depo): hafif lekeli. */
const concreteTex = () => canvasTex('concrete', 512, (g, n) => {
  g.fillStyle = '#c9ccce'; g.fillRect(0, 0, n, n);
  const r = rnd(11);
  for (let k = 0; k < 2500; k++) { const v = Math.round(185 + r() * 40); g.fillStyle = `rgba(${v},${v},${v + 3},0.25)`; g.fillRect(r() * n, r() * n, 2 + r() * 5, 2 + r() * 5); }
  g.strokeStyle = 'rgba(90,95,100,0.35)'; g.lineWidth = 2; g.strokeRect(0, 0, n, n);
}, 6);
const INDUSTRIAL = ['depo', 'ambar', 'antrepo', 'garaj', 'otopark', 'üretim', 'imalat', 'atölye', 'fabrika', 'hangar', 'sevkiyat', 'rampa',
  'warehouse', 'storage', 'garage', 'parking', 'workshop', 'factory', 'склад', 'гараж', 'цех', 'парков', 'anbar', 'qaraj', 'emalatxana'];
const WET = ['wc', 'tuvalet', 'banyo', 'duş', 'lavabo', 'mutfak', 'bath', 'kitchen', 'toilet', 'shower', 'ванн', 'кухн', 'туалет', 'mətbəx', 'hamam'];

/** Ölçek için basit insan figürü (1,75 m). */
function makeAvatar() {
  // 1,80 m boyunda kişi: gövde 0–1,50 m, baş merkezi 1,68 m (göz hizası)
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: '#2563eb' });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 1.12, 6, 14), mat);
  body.position.y = 0.75;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), new THREE.MeshLambertMaterial({ color: '#fcd34d' }));
  head.position.y = 1.68;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 10), new THREE.MeshLambertMaterial({ color: '#f97316' }));
  nose.rotation.z = -Math.PI / 2; nose.position.set(0.18, 1.68, 0);
  g.add(body, head, nose);
  return g;
}

/** Kamera tipine göre basit 3B gövde (+X yönüne bakar). */
function camHead(type, color, id) {
  const g = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: '#f1f5f9' });
  const acc = new THREE.MeshLambertMaterial({ color });
  const dark = new THREE.MeshLambertMaterial({ color: '#0b1020' });
  const add = (geo, mat, x = 0, y = 0, z = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.z = rz; m.userData.camId = id;
    g.add(m); return m;
  };
  const lens = (x, r = 0.035) => add(new THREE.CylinderGeometry(r, r, 0.02, 16), dark, x, 0, 0, Math.PI / 2);
  if (type === 'bullet') {
    add(new THREE.CylinderGeometry(0.055, 0.062, 0.3, 18), white, 0.08, 0, 0, Math.PI / 2);
    add(new THREE.BoxGeometry(0.36, 0.014, 0.14), acc, 0.1, 0.075, 0);
    add(new THREE.BoxGeometry(0.03, 0.09, 0.03), acc, -0.06, -0.06, 0);
    lens(0.235, 0.04);
  } else if (type === 'turret') {
    add(new THREE.SphereGeometry(0.085, 20, 14), white, 0.02, 0, 0);
    add(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 24), acc, 0, 0.09, 0);
    lens(0.1);
  } else if (type === 'ptz') {
    add(new THREE.SphereGeometry(0.12, 22, 16), white, 0, 0, 0);
    add(new THREE.CylinderGeometry(0.06, 0.08, 0.12, 18), acc, 0, 0.15, 0);
    add(new THREE.BoxGeometry(0.1, 0.06, 0.16), dark, 0.07, 0, 0);
    lens(0.125, 0.03);
  } else if (type === 'cube') {
    add(new THREE.BoxGeometry(0.11, 0.13, 0.11), white, 0, 0, 0);
    add(new THREE.BoxGeometry(0.02, 0.13, 0.11), acc, -0.06, 0, 0);
    lens(0.06, 0.03);
  } else if (type === 'fisheye') {
    add(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 28), acc, 0, 0.02, 0);
    const d = add(new THREE.SphereGeometry(0.1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), dark, 0, 0, 0);
    d.rotation.x = Math.PI;
  } else { // dome
    add(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 26), acc, 0, 0.07, 0);
    add(new THREE.SphereGeometry(0.1, 20, 14), white, 0.01, 0, 0);
    lens(0.1, 0.03);
  }
  return g;
}

function segDistPt(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function segsCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(d) < 1e-12) return false;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
  return t > 0 && t < 1 && u > 0 && u < 1;
}

export class Viewer {
  constructor(container) {
    this.el = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // gölgeler yalnız sahne değişince yeniden hesaplanır
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = skyTex(false);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.pmrem.fromEquirectangular(envTex()).texture;
    this.scene.environmentIntensity = 0.45;
    this.night = false;
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 5000);
    this.camera.position.set(20, 25, 25);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;

    this.hemi = new THREE.HemisphereLight(0xf8f9ff, 0xb3aa9c, 1.15);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xfff3e0, 1.9);
    sun.position.set(40, 80, 25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun, sun.target);
    this.sun = sun;

    this.groups = {};
    for (const k of ['floor', 'walls', 'lines', 'coverage', 'cams', 'markers', 'outline', 'cables', 'sitemarks', 'building', 'furn', 'context', 'real', 'smart']) {
      this.groups[k] = new THREE.Group();
      this.scene.add(this.groups[k]);
    }
    this.bounds = { minx: 0, miny: 0, maxx: 10, maxy: 10 };
    this.look = { wall: '#e9e2d3', roof: 'oto', roofColor: '#a4553a' };
    this.groundDz = 0; this.levelsInfo = [];
    this.mode = 'orbit';
    this.handlers = {};
    this.preview = { enabled: false, cam: null, model: null, big: false };
    this._buildPreviewBox(container);
    this.previewCam = new THREE.PerspectiveCamera(55, 16 / 9, 0.03, 500);
    this.raycaster = new THREE.Raycaster();
    this.floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._down = null;
    this._drag = null;

    const cv = this.renderer.domElement;
    cv.addEventListener('pointerdown', (e) => this._onDown(e));
    cv.addEventListener('pointermove', (e) => this._onMove(e));
    window.addEventListener('pointerup', (e) => this._onUp(e));
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    // yürüme modu (birinci şahıs)
    this.walk = { on: false, placed: false, x: 0, y: 0, yaw: 90, pitch: 0, eye: 1.68, z: 0, zs: 0, vx: 0, vy: 0, dist: 0, keys: new Set(), levels: [], lastEmit: 0 };
    this.avatar = makeAvatar();
    this.avatar.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.avatar.visible = false;
    this.scene.add(this.avatar);
    const typing = () => ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
    window.addEventListener('keydown', (e) => {
      if (!this.walk.on || typing() || !document.getElementById('modal').hidden) return;
      this.walk.keys.add(e.code);
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.walk.keys.delete(e.code));
    window.addEventListener('blur', () => this.walk.keys.clear());
    let last = performance.now();
    const loop = () => {
      requestAnimationFrame(loop);
      const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      if (this.walk.on) this._walkStep(dt, now); else this.controls.update();
      this.render();
    };
    loop();
  }

  on(name, fn) { this.handlers[name] = fn; }
  _emit(name, ...a) { if (this.handlers[name]) this.handlers[name](...a); }

  resize() {
    const w = this.el.clientWidth || 800, h = this.el.clientHeight || 600;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    if (this.shift && w > 900) this.camera.setViewOffset(w, h, this.shift, 0, w, h); else this.camera.clearViewOffset(); // telefon açıkken sahne sola kayar
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ çizim
  /** Etkin katın modeli. m.outline: dış hat çokgenleri, m.outside(x, y): nokta dışarıda mı, m.holes: döşeme boşlukları. */
  setScene(m) {
    this.bounds = m.bounds || this.bounds;
    for (const k of ['walls', 'lines', 'floor']) disposeGroup(this.groups[k]);
    this._buildFloor(this.groups.walls, this.groups.floor, m);
    for (const l of m.lines || []) this.groups.lines.add(this._lineMesh(l));
    this._ground();
    this._fitSun();
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Bir katın duvar, kapı, cam, merdiven ve zemini. */
  _buildFloor(gw, gf, m) {
    const walls = (m.walls || []).filter((w) => !w.rack), look = this.look;
    if (m.racks?.length) gw.add(this._rackMesh(m.racks));
    if (walls.length) {
      gw.add(this._wallMesh(walls.concat((m.fills || []).map((f) => ({ ...f, fill: true }))), { outside: m.outside, color: look.wall }));
      gw.add(this._wallEdges(m.fills?.length ? m.fills : walls));
    }
    if (m.glass?.length) gw.add(this._glassMesh(m.glass));
    if (gw === this.groups.walls) { this.doorG = null; this.doorList = m.doors; this.extClosed = false; }
    if (m.doors?.length) { const dg = this._doorMesh(m.doors); gw.add(dg); if (gw === this.groups.walls) this.doorG = dg; }
    for (const st of m.stairs || []) { const o = stairMesh(st, st.H); o.traverse((q) => { q.userData.pick = { kind: 'stair', id: st.id }; }); gw.add(o); }
    this._floor(gf, m);
  }

  /** Katlar: etkin katın altındakiler her zaman, hepsi gerçekçi görünümde / gezintide görünür.
   *  list: [{dz, model, furniture, top: bool, H, wallH, active}] ; site: {entry, industrial, outer} */
  setContext(list, site = {}) {
    disposeGroup(this.groups.context); disposeGroup(this.groups.real);
    this.levelsInfo = list; this.site = site;
    const ceil = new THREE.MeshStandardMaterial({ color: '#f7f6f2', roughness: 0.95, emissive: '#fffaf0', emissiveIntensity: this.night ? 0.05 : 0.3 });
    for (const f of list) {
      if (!f.model) continue;
      if (!f.active) {
        const g = new THREE.Group(); g.position.y = f.dz; g.userData.dz = f.dz;
        this._buildFloor(g, g, f.model);
        for (const it of f.furniture || []) g.add(furnMesh(it));
        this.groups.context.add(g);
      }
      // tavan + kat döşemesi (üst katın merdiven boşluğuyla)
      const next = list.find((q) => Math.abs(q.dz - f.dz - f.H) < 0.01), g = new THREE.Group(); g.position.y = f.dz;
      const band = new THREE.MeshStandardMaterial({ color: this.look.wall, roughness: 0.95 });
      for (const p of f.model.outline?.outer || []) g.add(slab(p, [...(f.model.outline.holes || []), ...(next?.model?.holes || [])], f.wallH, next ? f.H - 0.012 : f.wallH + 0.18, [ceil, band]));
      if (!next && f.model.outline) g.add(roofMesh(f.model.outline.outer, f.wallH + 0.18, { style: this.look.roof, color: this.look.roofColor, industrial: site.industrial }).translateY(0));
      this.groups.real.add(g);
    }
    if (site.garden !== false && site.bounds) { const g = gardenMesh(site.bounds, null, site.entry, { industrial: site.industrial }); g.position.y = -(this.groundDz || 0); this.groups.real.add(g); }
    this.groups.real.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) o.receiveShadow = true; });
    this._applyReal();
  }

  /** Gerçekçi görünüm: çatı, tavan, bahçe, bütün katlar ve eşyalar; ölçüm işaretleri gizlenir. */
  setReal(on) { this.real = !!on; this._applyReal(); }
  _applyReal() {
    const on = !!(this.real || this.walk?.on), G = this.groups; if (this.photoG) this.photoG.visible = !this.buildingOn;
    G.real.visible = !!on;
    for (const g of G.context.children) g.visible = on || g.userData.dz < -0.01;
    if (this.buildingOn) { G.context.visible = false; G.real.visible = false; G.furn.visible = false; return; }
    G.context.visible = true; G.furn.visible = true;
    const marks = !on || !!this.showMarks;
    this.renderer.shadowMap.needsUpdate = true;
    G.lines.visible = marks && this.linesOn !== false; G.coverage.visible = marks && this.covOn !== false; G.markers.visible = !on || !!this.showMarks; G.sitemarks.visible = !on || !!this.showMarks; G.cables.visible = marks && this.cabOn !== false && (!on || !!this.showMarks); G.outline.visible = !on;
    if (G.labels) G.labels.visible = !on;
    G.cams.traverse((o) => { if (o.isSprite || o.isLine || o.isLineSegments || o.userData.ring) o.visible = !on; });
    G.walls.traverse((o) => { if (o.isLineSegments) o.visible = !on; });
    G.context.traverse((o) => { if (o.isLineSegments) o.visible = !on; });
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
  }

  /** Fotoğraftan kaplanan duvar ve zeminler (yalnız etkin kat). */
  setPhotoLayer(g) { this.photoG = g; if (g) this.scene.add(g); this._applyReal(); }

  setFurniture(list, selId = null) {
    this.renderer.shadowMap.needsUpdate = true;
    disposeGroup(this.groups.furn);
    for (const it of list || []) {
      const g = furnMesh(it); g.traverse((o) => { o.userData.pick = { kind: 'furn', id: it.id }; });
      this.groups.furn.add(g);
      if (it.id === selId) this.groups.furn.add(this._selBox(it));
    }
  }
  setFurnGhost(it) {
    const old = this.groups.markers.getObjectByName('fghost');
    if (old) { disposeGroup(old); this.groups.markers.remove(old); }
    if (!it) return;
    const g = new THREE.Group(); g.name = 'fghost'; g.add(furnMesh(it), this._selBox(it)); this.groups.markers.add(g);
  }

  /** Simülasyonda ölçüm işaretleri (kapsama, kablo, etiket) gizlenir. */
  setMarksVisible(on) { this.simMode = !on; this._applyReal(); if (on) { if (this.groups.labels) this.groups.labels.visible = true; this.groups.cams.traverse((o) => { if (o.isSprite || o.isLine || o.isLineSegments || o.userData.ring) o.visible = true; }); } }

  /** Eşya / cihaz kataloğu için küçük resim. */
  thumb(type) { const b = ITEMS[type]; return this.thumbOf(type, () => furnMesh({ ...newItem(type, 0, 0), id: 't' }), b); }
  thumbOf(type, make, b = null) {
    this._th = this._th || {};
    if (this._th[type]) return this._th[type];
    const r = this.renderer, S = 180, H = 124, sc = new THREE.Scene(), rt = new THREE.WebGLRenderTarget(S, H, { samples: 4, type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace });
    sc.background = new THREE.Color('#f8fafc'); sc.environment = this.scene.environment; sc.environmentIntensity = 0.6;
    sc.add(new THREE.HemisphereLight(0xffffff, 0xb8b8b0, 1.5)); const d = new THREE.DirectionalLight(0xffffff, 1.9); d.position.set(3, 6, -5); sc.add(d);
    const m = make(); sc.add(m);
    if (!b) { const bx = new THREE.Box3().setFromObject(m), c0 = bx.getCenter(new THREE.Vector3()), s = bx.getSize(new THREE.Vector3()); m.position.sub(c0); m.position.y += s.y / 2; const g = new THREE.Group(); sc.add(g); g.add(m); g.rotation.y = Math.PI; b = { w: s.x, h: s.y, d: s.z }; }
    const R = Math.hypot(b.w, b.d, b.h) / 2, c = new THREE.PerspectiveCamera(28, S / H, 0.01, 200), D = (R / Math.sin(14 * DEG)) * 0.86; c.position.set(D * 0.5, b.h / 2 + D * 0.42, -D * 0.76); c.lookAt(0, b.h / 2, 0);
    const tm = r.toneMapping; r.toneMapping = THREE.NoToneMapping; r.setRenderTarget(rt); r.clear(); r.render(sc, c);
    const px = new Uint8Array(S * H * 4); r.readRenderTargetPixels(rt, 0, 0, S, H, px); r.setRenderTarget(null); r.toneMapping = tm; rt.dispose();
    const cv = document.createElement('canvas'); cv.width = S; cv.height = H; const g = cv.getContext('2d'), im = g.createImageData(S, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < S; x++) { const a = ((H - 1 - y) * S + x) * 4, o = (y * S + x) * 4; for (let k = 0; k < 3; k++) im.data[o + k] = px[a + k]; im.data[o + 3] = 255; }
    g.putImageData(im, 0, 0); disposeGroup(m);
    return (this._th[type] = cv.toDataURL('image/jpeg', 0.86));
  }

  /** Dış görünüm için sokak tarafından bakış. */
  viewStreet(elev = 0) {
    const { cx, cy, size } = this._center(), e = this.site?.entry, a = e ? (e.dir + 180 - 32) * DEG : -120 * DEG, D = size * 1.35 + 9;
    this.controls.target.set(cx, 1.4 - elev + (this.levelsInfo?.length || 1) * 0.6, -cy);
    this.camera.position.set(cx + Math.cos(a) * D, 5.5 + size * 0.28 - elev, -(cy + Math.sin(a) * D)); this.controls.update();
  }

  _selBox(it) {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(it.w + 0.06, it.h + 0.04, it.d + 0.06)), new THREE.LineBasicMaterial({ color: '#f97316', depthTest: false }));
    e.position.copy(W3(it.x, it.y, it.h / 2)); e.rotation.y = (it.rot || 0) * DEG; e.renderOrder = 9;
    const a = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.22, 12), new THREE.MeshBasicMaterial({ color: '#f97316', depthTest: false })); a.position.set(0, 0.05 - it.h / 2, -(it.d / 2 + 0.2)); a.rotation.x = -Math.PI / 2; a.renderOrder = 9; e.add(a);
    return e;
  }

  /** Güneş gölgesi kamerasını plana oturt. */
  _fitSun() {
    const { minx, miny, maxx, maxy } = this.bounds;
    const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, R = Math.max(maxx - minx, maxy - miny) / 2 + 8;
    const c = this.sun.shadow.camera;
    c.left = -R; c.right = R; c.top = R; c.bottom = -R; c.near = 1; c.far = 400;
    c.updateProjectionMatrix();
    this.sun.position.set(cx + R * 0.6, R * 2.2, -cy + R * 0.9);
    this.sun.target.position.set(cx, 0, -cy);
  }

  /** Palet rafları: turuncu dikmeler, mavi kirişler, katlarda paletli koliler (InstancedMesh). */
  _rackMesh(racks) {
    const g = new THREE.Group();
    const up = [], beam = [], box = [];
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    const put = (arr, x, y, z, sx, sy, sz, yaw) => { arr.push(new THREE.Matrix4().compose(W3(x, y, z), Q.clone().setFromAxisAngle(Y, yaw), new THREE.Vector3(sx, sy, sz))); };
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const r of racks) {
      const L = Math.hypot(r.x2 - r.x1, r.y2 - r.y1);
      if (L < 0.3) continue;
      const ux = (r.x2 - r.x1) / L, uy = (r.y2 - r.y1) / L, nx = -uy, ny = ux, yaw = Math.atan2(uy, ux);
      const bays = Math.max(1, Math.round(L / 2.7)), bw = L / bays, H = r.h || 5, hw = (r.w || 1.1) / 2 - 0.04;
      const levels = []; for (let z = 0.15; z < H - 0.3; z += 1.6) levels.push(z);
      for (let b = 0; b <= bays; b++) {
        const px = r.x1 + ux * b * bw, py = r.y1 + uy * b * bw;
        for (const s of [-1, 1]) put(up, px + nx * hw * s, py + ny * hw * s, H / 2, 0.08, H, 0.08, yaw);
      }
      for (const z of levels) {
        for (const s of [-1, 1]) put(beam, (r.x1 + r.x2) / 2 + nx * hw * s, (r.y1 + r.y2) / 2 + ny * hw * s, z + 0.06, L, 0.12, 0.05, yaw);
        for (let b = 0; b < bays; b++) for (let k = 0; k < 2; k++) {
          if (rnd() < 0.18) continue; // boş göz
          const c = (b + 0.25 + k * 0.5) * bw, bh = 0.7 + rnd() * 0.7;
          if (z + 0.12 + bh > H) continue;
          put(box, r.x1 + ux * c, r.y1 + uy * c, z + 0.12 + bh / 2, bw * 0.42, bh, (r.w || 1.1) * 0.85, yaw);
        }
      }
    }
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mk = (arr, color, rough, cols) => {
      if (!arr.length) return;
      const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: rough < 0.6 ? 0.35 : 0 }), arr.length);
      arr.forEach((m, i) => { im.setMatrixAt(i, m); if (cols) im.setColorAt(i, cols[i % cols.length]); });
      im.castShadow = true; im.receiveShadow = true;
      g.add(im);
    };
    mk(up, '#f97316', 0.45);
    mk(beam, '#1d4ed8', 0.45);
    mk(box, '#ffffff', 0.9, ['#c8a06a', '#b98b52', '#d6b483', '#a97b45', '#cbb08a'].map((c) => new THREE.Color(c)));
    return g;
  }

  /** Mimari görünüm için duvar üst kenar çizgileri. */
  _wallEdges(walls) {
    const pts = [];
    for (const w of walls) {
      const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = Math.hypot(dx, dy);
      if (L < 1e-6) continue;
      const t = Math.max(0.01, w.t || 0.1) / 2, h = (w.z || 0) + (w.h || 3) + 0.002;
      const nx = (-dy / L) * t, ny = (dx / L) * t;
      const P = [[w.x1 + nx, w.y1 + ny], [w.x2 + nx, w.y2 + ny], [w.x2 - nx, w.y2 - ny], [w.x1 - nx, w.y1 - ny]].map(([x, y]) => W3(x, y, h));
      pts.push(P[0], P[1], P[3], P[2]);
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#475569', transparent: true, opacity: 0.55 }));
  }

  /** Hırsız senaryosunda dış kapı kapalı çizilir. */
  setExtClosed(on) { if (!!this.extClosed === !!on || !this.doorG) return; this.extClosed = !!on; const o = this.doorG; if (!o?.parent) return; const p = o.parent; disposeGroup(o); p.remove(o); this.doorG = this._doorMesh(this.doorList || []); p.add(this.doorG); this.renderer.shadowMap.needsUpdate = true; }
  /** Kapı kanatları: ahşap panel, iç tarafa ~70° açık; kasa çizgisi. */
  _doorMesh(doors) {
    const g = new THREE.Group();
    const leafMat = new THREE.MeshStandardMaterial({ color: '#c9a37a', roughness: 0.6 }), extMat = new THREE.MeshStandardMaterial({ color: '#5a3b28', roughness: 0.5 }), knob = new THREE.MeshStandardMaterial({ color: '#b9a06a', metalness: 0.8, roughness: 0.3 });
    const frameMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.6 });
    for (const d of doors) {
      const W = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
      if (W < 0.4 || W > 2.2) continue;
      const ux = (d.x2 - d.x1) / W, uy = (d.y2 - d.y1) / W;
      // iç taraf: ix,iy noktasına doğru
      let nx = -uy, ny = ux;
      let ox = d.x1, oy = d.y1, sx = ux, sy = uy; // menteşe ucu ve kanat yönü
      if (d.hinge) { // çizimdeki menteşe ve açılış yönü
        if (Math.hypot(d.hinge[0] - d.x2, d.hinge[1] - d.y2) < Math.hypot(d.hinge[0] - d.x1, d.hinge[1] - d.y1)) { ox = d.x2; oy = d.y2; sx = -ux; sy = -uy; }
        if ((d.hinge[2] - ox) * nx + (d.hinge[3] - oy) * ny < 0) { nx = -nx; ny = -ny; }
      } else if (d.ix !== undefined && ((d.ix - (d.x1 + d.x2) / 2) * nx + (d.iy - (d.y1 + d.y2) / 2) * ny) < 0) { nx = -nx; ny = -ny; }
      const open = (d.exterior && this.extClosed ? 0 : LEAF_OPEN) * DEG;
      const dirx = sx * Math.cos(open) + nx * Math.sin(open), diry = sy * Math.cos(open) + ny * Math.sin(open);
      const lw = d.hinge?.[4] > 1 || W > 1.35 ? W / 2 - 0.02 : W - 0.04; // çift kanat
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(lw, 2.05, 0.04), d.exterior ? extMat : leafMat);
      const cx = ox + dirx * lw / 2, cy = oy + diry * lw / 2;
      if (lw < W / 2) { const l2 = leaf.clone(), ax = -sx * Math.cos(open) + nx * Math.sin(open), ay = -sy * Math.cos(open) + ny * Math.sin(open); l2.position.copy(W3(ox + sx * W + ax * lw / 2, oy + sy * W + ay * lw / 2, 1.03)); l2.rotation.y = Math.atan2(ay, ax); g.add(l2); }
      for (const q of [-1, 1]) { const kb = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 8), knob); kb.position.copy(W3(ox + dirx * (lw - 0.07) - diry * 0.05 * q, oy + diry * (lw - 0.07) + dirx * 0.05 * q, 1.02)); g.add(kb); }
      leaf.position.copy(W3(cx, cy, 1.03));
      leaf.rotation.y = Math.atan2(diry, dirx);
      leaf.castShadow = true;
      g.add(leaf);
      // kasa (iki dikme)
      for (const [x, y] of [[d.x1, d.y1], [d.x2, d.y2]]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.1, (d.t || 0.1) + 0.05), frameMat);
        post.position.copy(W3(x, y, 1.05));
        post.rotation.y = Math.atan2(uy, ux);
        g.add(post);
      }
    }
    return g;
  }

  /** Gece görünümü: koyu gökyüzü, loş ortam ışığı. */
  setNight(on) {
    this.night = !!on;
    this.scene.background?.dispose(); this.scene.environment?.dispose();
    this.scene.background = skyTex(this.night);
    this.scene.environment = this.pmrem.fromEquirectangular(envTex()).texture;
    this.scene.environmentIntensity = on ? 0.12 : 0.45;
    this.hemi.intensity = on ? 0.3 : 1.15;
    this.hemi.color.set(on ? '#8aa0d0' : '#f4f8ff');
    this.sun.intensity = on ? 0.15 : 1.9;
    this.sun.color.set(on ? '#9fb3ff' : '#fff3e0');
    this.renderer.toneMappingExposure = on ? 1.25 : 1.05;
  }

  /** Duvarlar: iç yüzler açık, dış yüzler cephe renginde; UV metre ölçekli sıva dokusu. */
  _wallMesh(walls, { outside = null, color = '#e9e2d3' } = {}) {
    const pos = [], nor = [], col = [], uv = [], IN = new THREE.Color('#f4f2ec'), OUT = new THREE.Color(color), TOP = new THREE.Color('#6b7280');
    const quad = (p, q, r2, s2, c, L, h, z) => { const n = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(r2, p)).normalize(); const U = [[0, z], [L, z], [L, z + h], [0, z + h]], P = [p, q, r2, s2]; for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(P[k].x, P[k].y, P[k].z); nor.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); uv.push(...U[k]); } };
    for (const w of walls) {
      const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 1e-6) continue;
      const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, t = Math.max(0.01, w.t || 0.1) / 2, h = w.h || 3, z = w.z || 0, nx = -uy * t, ny = ux * t;
      const n = outside && L > 1.2 ? Math.ceil(L / 0.6) : 1;
      for (const s of [1, -1]) {
        let a = 0, cur = null;
        const flush = (b) => { if (b <= a) return; const A = [w.x1 + ux * a + nx * s, w.y1 + uy * a + ny * s], B = [w.x1 + ux * b + nx * s, w.y1 + uy * b + ny * s]; const [P, Q] = s < 0 ? [A, B] : [B, A]; quad(W3(...P, z), W3(...Q, z), W3(...Q, z + h), W3(...P, z + h), cur ? OUT : IN, b - a, h, z); a = b; };
        for (let k = 0; k < n; k++) { const m = ((k + 0.5) / n) * L, o = outside ? outside(w.x1 + ux * m + (nx / t) * (t + 0.14) * s, w.y1 + uy * m + (ny / t) * (t + 0.14) * s) : false; if (cur === null) cur = o; if (o !== cur) { flush((k / n) * L); cur = o; } }
        flush(L);
      }
      const C = [[w.x1 + nx, w.y1 + ny], [w.x2 + nx, w.y2 + ny], [w.x2 - nx, w.y2 - ny], [w.x1 - nx, w.y1 - ny]], eo = outside && w.kind ? OUT : IN;
      for (const [i, k, e] of [[1, 2, 1], [3, 0, 0]]) if (w.kind || !outside || !outside((e ? w.x2 : w.x1) + ux * (e ? 0.12 : -0.12), (e ? w.y2 : w.y1) + uy * (e ? 0.12 : -0.12)) || w.t > 0.16) quad(W3(...C[k], z), W3(...C[i], z), W3(...C[i], z + h), W3(...C[k], z + h), eo, 2 * t, h, z);
      quad(W3(...C[3], z + h), W3(...C[2], z + h), W3(...C[1], z + h), W3(...C[0], z + h), w.kind === 'sill' ? IN : TOP, L, 2 * t, 0);
      if (z > 0) quad(W3(...C[0], z), W3(...C[1], z), W3(...C[2], z), W3(...C[3], z), IN, L, 2 * t, 0);
    }
    const g = new THREE.BufferGeometry();
    for (const [k, a, n] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['uv', uv, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, map: mtex(this.site?.industrial ? T.panel() : T.plaster()), side: THREE.DoubleSide, roughness: 0.95 }));
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  /** Cam pencereler: yarı saydam mavi panel + çerçeve. */
  _glassMesh(glass) {
    const g = new THREE.Group();
    const pos = [], frame = [];
    for (const w of glass) {
      const z0 = w.z || 0, z1 = z0 + (w.h || 1);
      const A = W3(w.x1, w.y1, z0), B = W3(w.x2, w.y2, z0), C = W3(w.x2, w.y2, z1), D = W3(w.x1, w.y1, z1);
      for (const v of [A, B, C, A, C, D]) pos.push(v.x, v.y, v.z);
      const M0 = W3((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2, z0), M1 = W3((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2, z1);
      frame.push(A, B, B, C, C, D, D, A, M0, M1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    const pane = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#a5d8f3', transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    pane.renderOrder = 2;
    g.add(pane);
    // PVC doğrama: kenar ve orta kayıt kutuları
    const fm = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.5 });
    for (let k = 0; k < frame.length; k += 2) {
      const a = frame[k], b = frame[k + 1];
      const L = a.distanceTo(b);
      if (L < 1e-3) continue;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, L), fm);
      bar.position.copy(a.clone().add(b).multiplyScalar(0.5));
      bar.lookAt(b);
      g.add(bar);
    }
    return g;
  }

  /** Alan adları (ör. Mutfak) 3B'de zemin üstünde etiket. */
  setLabels(list) {
    if (!this.groups.labels) { this.groups.labels = new THREE.Group(); this.scene.add(this.groups.labels); }
    disposeGroup(this.groups.labels);
    for (const lb of list || []) {
      const sp = textSprite(lb.text, '#0f172a');
      sp.scale.multiplyScalar(1.3);
      sp.position.copy(W3(lb.x, lb.y, 0.4));
      this.groups.labels.add(sp);
    }
  }

  _lineMesh({ color, segs }) {
    let [r, g, b] = hexToRgb(color);
    if (0.3 * r + 0.59 * g + 0.11 * b > 0.82) [r, g, b] = [0.3, 0.33, 0.38]; // beyaz çizgiler açık zeminde görünmez
    const pos = new Float32Array((segs.length / 4) * 6);
    for (let i = 0, o = 0; i < segs.length; i += 4, o += 6) {
      pos[o] = segs[i]; pos[o + 1] = 0.015; pos[o + 2] = -segs[i + 1];
      pos[o + 3] = segs[i + 2]; pos[o + 4] = 0.015; pos[o + 5] = -segs[i + 3];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(r, g, b) }));
  }

  /** Çim zemin (en alt katın kotunda). */
  _ground() {
    const { minx, miny, maxx, maxy } = this.bounds, ext = Math.max(maxx - minx, maxy - miny) + 240;
    const t = T.lawn().clone(); t.needsUpdate = true; t.repeat.set(ext / 7, ext / 7);
    const g = new THREE.Mesh(new THREE.PlaneGeometry(ext, ext).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: 1 }));
    g.position.set((minx + maxx) / 2, -0.03 - this.groundDz, -(miny + maxy) / 2);
    g.receiveShadow = true; this.groups.floor.add(g);
    this.scene.fog = new THREE.Fog(this.night ? '#1b2740' : '#dfeaf3', ext * 0.35 + 60, ext * 0.75 + 160);
  }

  _floor(group, m) {
    const { areas, labels = [], bounds, holes = [], outline } = m;
    const mat = (tx, rough = 0.85) => new THREE.MeshStandardMaterial({ map: mtex(tx), roughness: rough });
    const kind = (inL, area) => {
      const has = (W) => inL.some((l) => W.some((w) => String(l.text || '').toLocaleLowerCase('tr').includes(w)));
      if (inL.length && inL.every((l) => WET.some((w) => String(l.text || '').toLocaleLowerCase('tr').includes(w)))) return tileTex();
      return area > 250 || has(INDUSTRIAL) || (!inL.length && this.site?.industrial) ? concreteTex() : woodTex();
    };
    const polys = areas?.length ? areas : outline?.outer;
    if (polys?.length) {
      for (const poly of polys) {
        let pa = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) pa += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
        group.add(flatPoly(poly, [...holes, ...(areas?.length ? [] : outline.holes)], 0, mat(kind(areas?.length ? labels.filter((l) => pointInPolygon(l.x, l.y, poly)) : [], Math.abs(pa / 2)), 0.62)));
      }
      return;
    }
    if (!bounds) return;
    const w = bounds.maxx - bounds.minx, d = bounds.maxy - bounds.miny;
    const g = flatPoly([[bounds.minx, bounds.miny], [bounds.minx + w, bounds.miny], [bounds.minx + w, bounds.miny + d], [bounds.minx, bounds.miny + d]], [], 0, mat(concreteTex()));
    group.add(g);
  }

  /** Islak hacim (banyo/WC/mutfak) zeminini, kapsama ızgarasındaki oda bölgesine göre karo yap. */
  setWetFloors(regions) {
    for (const o of [...this.groups.floor.children]) if (o.userData.wetRegion) { this.groups.floor.remove(o); o.geometry.dispose(); o.material.dispose(); }
    for (const rg of regions || []) {
      const c = document.createElement('canvas');
      c.width = rg.W; c.height = rg.H;
      const g = c.getContext('2d');
      const img = g.createImageData(rg.W, rg.H);
      for (const i of rg.cells) { const o = i * 4; img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; img.data[o + 3] = 255; }
      g.putImageData(img, 0, 0);
      const alpha = new THREE.CanvasTexture(c);
      alpha.magFilter = THREE.NearestFilter;
      const w = rg.W * rg.cell, h = rg.H * rg.cell;
      const t = tileTex().clone(); t.needsUpdate = true; t.repeat.set(w / 1.2, h / 1.2);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ map: t, alphaMap: alpha, transparent: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -1 }));
      m.position.set(rg.x0 + w / 2, 0.002, -(rg.y0 + h / 2));
      m.receiveShadow = true;
      m.userData.wetRegion = true;
      this.groups.floor.add(m);
    }
  }

  setCoverage(canvas, grid) {
    disposeGroup(this.groups.coverage);
    if (!canvas || !grid) return;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    const w = grid.W * grid.cell, h = grid.H * grid.cell;
    const geo = new THREE.PlaneGeometry(w, h);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    mesh.position.set(grid.x0 + w / 2, 0.008, -(grid.y0 + h / 2));
    mesh.renderOrder = 1;
    this.groups.coverage.add(mesh);
  }

  /** Fotoğraftan kurulan planda fotoğrafı zemine serer. */
  setFloorImage(info) {
    const old = this.groups.floor.getObjectByName('photo');
    if (old) { this.groups.floor.remove(old); old.geometry.dispose(); old.material.map?.dispose(); old.material.dispose(); }
    if (!info) return;
    const tex = new THREE.TextureLoader().load(info.src);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(info.w, info.h);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.55 }));
    m.name = 'photo';
    m.position.set(info.w / 2, 0.004, -info.h / 2);
    this.groups.floor.add(m);
  }

  /** Kesit görünümü: duvarlar alçaltılır, iç mekân ve kapsama haritası görünür. */
  setCutaway(on) { this.groups.walls.scale.y = on ? 0.3 : 1; if (this.photoG) this.photoG.scale.y = on ? 0.3 : 1; }

  setCoverageVisible(v) { this.covOn = v; this._applyReal(); }
  setLinesVisible(v) { this.linesOn = v; this._applyReal(); }

  setOutline(poly) {
    disposeGroup(this.groups.outline);
    if (!poly || poly.length < 3) return;
    const pts = poly.map(([x, y]) => W3(x, y, 0.03));
    pts.push(pts[0].clone());
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    this.groups.outline.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#0f62fe' })));
  }

  /** Kamera nesneleri: tipe göre gövde, montaj direği, görüş piramidi, isim etiketi. */
  setCameras(cameras, getModel, selectedId, colorOf = () => '#1e3a8a') {
    disposeGroup(this.groups.cams);
    this.renderer.shadowMap.needsUpdate = true;
    for (const cam of cameras) {
      const model = getModel(cam.modelId);
      const sel = cam.id === selectedId;
      const color = sel ? '#f97316' : colorOf(model);
      const g = new THREE.Group();
      g.position.copy(W3(cam.x, cam.y, cam.height));
      const fisheye = model.hfov >= 359.9;
      const head = new THREE.Group();
      head.rotation.order = 'YZX';
      head.rotation.y = cam.yaw * DEG;
      head.rotation.z = -(fisheye ? 90 : cam.tilt) * DEG;
      if (fisheye) g.add(camHead('fisheye', color, cam.id));
      else head.add(camHead(model.type || 'dome', color, cam.id));
      // görüş piramidi (2.5 m uzunluğunda gösterim)
      if (!fisheye) {
        const L = Math.min(2.5, model.range);
        const a = Math.hypot(model.hfov, model.vfov) / 2 * DEG, k = Math.sin(a) / (a / DEG), th = (model.hfov / 2) * k, tv = (model.vfov / 2) * k, tx = Math.cos(a);
        const corners = [[tx, tv, -th], [tx, tv, th], [tx, -tv, th], [tx, -tv, -th]].map(([x, y, z]) => new THREE.Vector3(x, y, z).multiplyScalar(L));
        const fr = [];
        for (const c of corners) fr.push(new THREE.Vector3(0, 0, 0), c);
        for (let i = 0; i < 4; i++) fr.push(corners[i], corners[(i + 1) % 4]);
        head.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(fr), new THREE.LineBasicMaterial({ color, transparent: true, opacity: sel ? 0.95 : 0.55 })));
      }
      g.add(head);
      const pole = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -cam.height, 0)]),
        new THREE.LineDashedMaterial({ color: '#64748b', dashSize: 0.12, gapSize: 0.08 }));
      pole.computeLineDistances();
      g.add(pole);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.24, 24), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -cam.height + 0.02;
      ring.userData.camId = cam.id; ring.userData.ring = true;
      g.add(ring);
      const label = textSprite(cam.name, color);
      label.position.y = 0.45;
      g.add(label);
      g.traverse((o) => { if (o.isMesh && !o.material.transparent) o.castShadow = true; });
      this.groups.cams.add(g);
    }
    if (this.real || this.walk?.on) this._applyReal();
  }

  /** Fare altındaki yerleştirme noktası: önce duvar, yoksa zemin. Duvara tıklanırsa kamera duvarın bakılan yüzüne konur. */
  pickAt(ndc) {
    this.raycaster.setFromCamera(ndc, this.camera);
    const ray = this.raycaster.ray;
    const fp = new THREE.Vector3();
    const floorOk = !!ray.intersectPlane(this.floorPlane, fp);
    const hits = this.raycaster.intersectObjects(this.groups.walls.children, false);
    let hd = new THREE.Vector2(ray.direction.x, -ray.direction.z);
    if (hd.length() < 1e-6) hd = new THREE.Vector2(1, 0);
    hd.normalize();
    if (hits.length && (!floorOk || hits[0].distance < ray.origin.distanceTo(fp))) {
      const h = hits[0].point;
      return { x: h.x - hd.x * 0.15, y: -h.z - hd.y * 0.15, wall: true, hitH: h.y, faceYaw: (Math.atan2(-hd.y, -hd.x) * 180) / Math.PI };
    }
    if (!floorOk) return null;
    return { x: fp.x, y: -fp.z, wall: false, hitH: 0, faceYaw: (Math.atan2(-hd.y, -hd.x) * 180) / Math.PI };
  }

  pick(e) { return this.pickAt(this._ndc(e)); }

  /** Yerleştirme önizlemesi (hayalet kamera). */
  setGhost(p, ok = true, height = 2.7) {
    const old = this.groups.markers.getObjectByName('ghost');
    if (old) { disposeGroup(old); this.groups.markers.remove(old); }
    if (!p) return;
    const color = ok ? '#16a34a' : '#f97316';
    const g = new THREE.Group();
    g.name = 'ghost';
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75 }));
    ball.position.y = height;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, height, 0)]), new THREE.LineBasicMaterial({ color }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.3, 24), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
    g.add(ball, line, ring);
    g.position.copy(W3(p.x, p.y, 0));
    this.groups.markers.add(g);
  }

  /** Kablo tavaları (tavan seviyesinde, kalınlık = kablo sayısı), iniş hatları ve ara switch'ler. */
  setCables(cabling, ceilH = 3, cams = [], cabinet = null, switches = []) {
    disposeGroup(this.groups.cables);
    if (!cabling) return;
    const y = Math.max(0.5, ceilH - 0.08);
    const box = (a, b, w, color, hy = y) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 1e-3) return;
      const m = new THREE.Mesh(new THREE.BoxGeometry(L, 0.035, w), new THREE.MeshBasicMaterial({ color }));
      m.position.copy(W3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, hy));
      m.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
      this.groups.cables.add(m);
    };
    for (const t of cabling.trays) box(t.a, t.b, 0.05 + 0.012 * Math.min(t.n, 12), '#0284c7');
    for (const r of cabling.routes) {
      if (r.ok) continue;
      for (let k = 1; k < r.pts.length; k++) box(r.pts[k - 1], r.pts[k], 0.05, '#dc2626', y + 0.03);
    }
    const drop = (x, yy, h0, color) => {
      const g = new THREE.BufferGeometry().setFromPoints([W3(x, yy, h0), W3(x, yy, y)]);
      this.groups.cables.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color })));
    };
    const byId = Object.fromEntries(cams.map((c) => [c.id, c]));
    for (const r of cabling.routes) {
      const c = byId[r.camId];
      if (!c) continue;
      drop(c.x, c.y, c.height, r.ok ? '#0284c7' : '#dc2626');
      const last = r.pts[r.pts.length - 2] || r.pts[0];
      box(last, [c.x, c.y], 0.04, r.ok ? '#0284c7' : '#dc2626');
    }
    if (cabinet) {
      drop(cabinet.x, cabinet.y, 1.2, '#7c3aed');
      const first = cabling.routes[0]?.pts[1];
      if (first) box([cabinet.x, cabinet.y], first, 0.08, '#0284c7');
    }
    for (const sw of switches) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.3), new THREE.MeshLambertMaterial({ color: '#16a34a' }));
      m.position.copy(W3(sw.x, sw.y, y - 0.12));
      this.groups.cables.add(m);
      const lbl = textSprite('PoE switch', '#16a34a');
      lbl.position.copy(W3(sw.x, sw.y, y + 0.45));
      this.groups.cables.add(lbl);
    }
  }

  setCablesVisible(v) { this.cabOn = v; this._applyReal(); }

  /** Tüm bina görünümü: katlar kat yüksekliğine göre üst üste; null ile normal görünüme dönülür. */
  setBuilding(floors, riser = null) {
    disposeGroup(this.groups.building);
    const on = !!floors;
    this.buildingOn = on;
    const hide = ['walls', 'lines', 'coverage', 'cams', 'markers', 'outline', 'cables', 'sitemarks', 'furn', 'context', 'real', 'smart'];
    if (on && !this._saveVis) this._saveVis = Object.fromEntries(hide.map((k) => [k, this.groups[k].visible]));
    if (!on) { if (this._saveVis) { for (const k of hide) this.groups[k].visible = this._saveVis[k]; this._saveVis = null; } if (this.groups.labels) this.groups.labels.visible = true; return; }
    for (const k of hide) this.groups[k].visible = false;
    if (this.groups.labels) this.groups.labels.visible = false;
    let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, top = 0;
    for (const f of floors) {
      const g = new THREE.Group();
      g.position.y = f.elev;
      if (f.walls.length) {
        const wm = this._wallMesh(f.walls);
        if (!f.active) { wm.material.transparent = true; wm.material.opacity = 0.55; wm.material.depthWrite = false; }
        g.add(wm, this._wallEdges(f.walls));
      }
      const b = f.bounds;
      if (b) {
        minx = Math.min(minx, b.minx); miny = Math.min(miny, b.miny); maxx = Math.max(maxx, b.maxx); maxy = Math.max(maxy, b.maxy);
        // döşeme
        const slab = new THREE.Mesh(new THREE.BoxGeometry(b.maxx - b.minx + 0.4, 0.18, b.maxy - b.miny + 0.4),
          new THREE.MeshStandardMaterial({ color: f.active ? '#e2e8f0' : '#cbd5e1', transparent: !f.active, opacity: f.active ? 1 : 0.6, roughness: 0.9 }));
        slab.position.set((b.minx + b.maxx) / 2, -0.1, -(b.miny + b.maxy) / 2);
        slab.receiveShadow = true;
        g.add(slab);
      }
      if (f.cov?.canvas && f.cov.grid) {
        const gr = f.cov.grid, w = gr.W * gr.cell, hh = gr.H * gr.cell;
        const tex = new THREE.CanvasTexture(f.cov.canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.NearestFilter;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hh).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: f.active ? 1 : 0.8 }));
        m.position.set(gr.x0 + w / 2, 0.02, -(gr.y0 + hh / 2));
        g.add(m);
      }
      for (const c of f.cams || []) {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#7c2d12', emissiveIntensity: 0.4 }));
        ball.position.copy(W3(c.x, c.y, c.height));
        g.add(ball);
      }
      const lbl = textSprite(f.empty ? `${f.name} (plan yok)` : `${f.name} · ${f.cams.length} kamera`, f.active ? '#1d4ed8' : '#334155');
      const lx = b ? b.maxx + 1.2 : 0, ly = b ? b.maxy : 0;
      lbl.position.copy(W3(lx, ly, 1.2));
      g.add(lbl);
      this.groups.building.add(g);
      top = Math.max(top, f.elev + 3);
    }
    if (riser) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, riser.top, 12), new THREE.MeshStandardMaterial({ color: '#0284c7' }));
      pipe.position.copy(W3(riser.x, riser.y, riser.top / 2));
      this.groups.building.add(pipe);
      const s = textSprite('Kablo şaftı / NVR', '#0284c7');
      s.position.copy(W3(riser.x, riser.y, riser.top + 0.6));
      this.groups.building.add(s);
    }
    if (Number.isFinite(minx)) {
      const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, size = Math.max(maxx - minx, maxy - miny, top);
      this.controls.target.set(cx, top / 2, -cy);
      this.camera.position.set(cx + size * 1.1, top / 2 + size * 0.9, -cy + size * 1.2);
      this.controls.update();
    }
  }

  /** Giriş noktaları (yüz tanımlama istenen yerler) ve mahremiyet alanı etiketleri. */
  setSiteMarks(entrances = [], privacy = [], plates = []) {
    disposeGroup(this.groups.sitemarks);
    for (const p of plates) {
      const col = p.ok ? '#16a34a' : '#dc2626';
      // plaka: 52×11 cm, 0,5 m yükseklikte, hareket yönüne dik
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.02), new THREE.MeshStandardMaterial({ color: '#f8fafc', emissive: p.ok ? '#14532d' : '#7f1d1d', emissiveIntensity: 0.25 }));
      plate.position.copy(W3(p.x, p.y, 0.5));
      plate.rotation.y = (p.dir + 90) * DEG;
      this.groups.sitemarks.add(plate);
      // yön oku (araç hareketi)
      const a = p.dir * DEG, L = 2.2;
      const tip = [p.x + Math.cos(a) * L, p.y + Math.sin(a) * L];
      const pts = [W3(p.x - Math.cos(a) * L, p.y - Math.sin(a) * L, 0.05), W3(tip[0], tip[1], 0.05),
        W3(tip[0], tip[1], 0.05), W3(tip[0] - Math.cos(a - 0.5) * 0.6, tip[1] - Math.sin(a - 0.5) * 0.6, 0.05),
        W3(tip[0], tip[1], 0.05), W3(tip[0] - Math.cos(a + 0.5) * 0.6, tip[1] - Math.sin(a + 0.5) * 0.6, 0.05)];
      this.groups.sitemarks.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: col })));
      const sp = textSprite(`🚗 ${p.name}`, col);
      sp.position.copy(W3(p.x, p.y, 1.3));
      this.groups.sitemarks.add(sp);
    }
    for (const e of entrances) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.0, 40), new THREE.MeshBasicMaterial({ color: e.ok ? '#16a34a' : '#f59e0b', side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(W3(e.x, e.y, 0.035));
      this.groups.sitemarks.add(ring);
      const s = textSprite(`🚪 ${e.name}`, e.ok ? '#16a34a' : '#b45309');
      s.position.copy(W3(e.x, e.y, 1.1));
      this.groups.sitemarks.add(s);
    }
    for (const z of privacy) {
      const s = textSprite(`🔒 ${z.name}`, '#7c3aed');
      s.position.copy(W3(z.x, z.y, 1.4));
      this.groups.sitemarks.add(s);
    }
  }

  setMarker(name, pos, color = '#7c3aed', label = '') {
    const old = this.groups.markers.getObjectByName(name);
    if (old) { disposeGroup(old); this.groups.markers.remove(old); }
    if (!pos) return;
    const g = new THREE.Group();
    g.name = name;
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.2, 0.5), new THREE.MeshLambertMaterial({ color }));
    box.position.y = 0.6;
    g.add(box);
    if (label) { const s = textSprite(label, color); s.position.y = 1.6; g.add(s); }
    g.position.copy(W3(pos.x, pos.y, 0));
    this.groups.markers.add(g);
  }

  // ------------------------------------------------------------------ görünüm
  _center() {
    const { minx, miny, maxx, maxy } = this.bounds;
    return { cx: (minx + maxx) / 2, cy: (miny + maxy) / 2, size: Math.max(maxx - minx, maxy - miny, 4) };
  }

  view(kind) {
    const { cx, cy, size } = this._center();
    const target = W3(cx, cy, 0);
    this.controls.target.copy(target);
    const dist = (size / (2 * Math.tan((this.camera.fov * DEG) / 2))) * 1.25;
    if (kind === 'sim') { // kapı tarafından, eğik kuşbakışı
      const e = this.site?.entry, a = e && !(this.groundDz > 0.5) ? (e.dir + 180 - 28) * DEG : -60 * DEG, D = size * 0.95 + 5; if (e) target.lerp(W3(e.x, e.y, 0), 0.25); target.x += Math.cos(a) * size * 0.2; target.z -= Math.sin(a) * size * 0.2; this.controls.target.copy(target);
      this.camera.position.set(target.x + Math.cos(a) * D * 0.72, D * 0.95, target.z - Math.sin(a) * D * 0.72); this.camera.lookAt(target); this.controls.update(); return;
    }
    if (kind === 'top') {
      this.camera.position.set(cx, dist * 1.05, -cy + 0.001);
    } else {
      const d = new THREE.Vector3(0.45, 1.0, 0.75).normalize().multiplyScalar(dist * 1.1);
      this.camera.position.set(cx + d.x, d.y, -cy + d.z);
    }
    this.camera.lookAt(target);
    this.controls.update();
  }

  // ------------------------------------------------------------------ kamera önizleme
  setPreview(enabled, cam = null, model = null) {
    this.preview = { ...this.preview, enabled, cam, model };
    if (!(enabled && cam && model)) this.pvBox.hidden = true;
  }

  /** Seçili kameranın canlı görüntüsü için çerçeve, başlık ve çevirme düğmeleri. */
  _buildPreviewBox(container) {
    const box = document.createElement('div');
    box.className = 'pv-box';
    box.hidden = true;
    const btn = (a, label, title) => `<button data-a="${a}" title="${title}">${label}</button>`;
    box.innerHTML = `<div class="pv-bar"><span class="pv-live">● </span><b class="pv-name"></b><span class="pv-lbl">Canlı görüntü</span>
      <span class="pv-btns">${btn('left', '⟲', 'Sola çevir (← / Q)')}${btn('right', '⟳', 'Sağa çevir (→ / E)')}${btn('up', '▲', 'Yukarı kaldır (↑)')}${btn('down', '▼', 'Aşağı eğ (↓)')}${btn('big', '⛶', 'Büyüt / küçült')}${btn('close', '✕', 'Kapat')}</span></div>
      <div class="pv-frame" title="Sürükleyerek kamerayı çevirin"><img class="pv-photo" alt="" hidden></div>
      <div class="pv-info"></div>
      <label class="pv-mix" hidden><span>Model</span><input type="range" min="0" max="100" value="50"><span>Saha fotoğrafı</span></label>`;
    container.append(box);
    this.pvBox = box;
    this.pvFrame = box.querySelector('.pv-frame');
    this.pvName = box.querySelector('.pv-name');
    this.pvInfo = box.querySelector('.pv-info');
    this.pvPhoto = box.querySelector('.pv-photo');
    this.pvMix = box.querySelector('.pv-mix');
    this.pvMix.querySelector('input').addEventListener('input', (e) => { this._mix = e.target.value / 100; this.pvPhoto.style.opacity = String(this._mix); });
    this.pvMix.addEventListener('pointerdown', (e) => e.stopPropagation());
    box.querySelectorAll('button').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const a = b.dataset.a;
      if (a === 'big') { this.preview.big = !this.preview.big; return; }
      this._emit('preview', a, e.shiftKey ? 3 : 1);
    }));
    let drag = null;
    this.pvFrame.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; this.pvFrame.setPointerCapture(e.pointerId); e.stopPropagation(); });
    this.pvFrame.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) < 2) return;
      drag = { x: e.clientX, y: e.clientY };
      this._emit('preview', 'drag', dx, dy);
    });
    const end = () => { if (drag) { drag = null; this._emit('preview', 'dragend'); } };
    this.pvFrame.addEventListener('pointerup', end);
    this.pvFrame.addEventListener('pointercancel', end);
    box.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  }

  _layoutPreview(w, h, aspect) {
    const big = this.preview.big;
    const barH = 34, infoH = 22 + (this.pvMix && !this.pvMix.hidden ? 26 : 0);
    const maxW = big ? w - 28 : Math.min(480, Math.max(220, w * 0.36));
    const maxH = big ? h - 28 - barH - infoH : h * 0.46;
    let pw = maxW, ph = pw / aspect;
    if (ph > maxH) { ph = maxH; pw = ph * aspect; }
    pw = Math.round(pw); ph = Math.round(ph);
    const key = `${pw}x${ph}`;
    if (this._pvKey !== key) {
      this._pvKey = key;
      this.pvBox.style.width = `${pw}px`;
      this.pvFrame.style.height = `${ph}px`;
    }
    return { pw, ph, px: w - 14 - pw, py: h - 14 - barH - ph };
  }

  render() {
    const r = this.renderer;
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (this.simMode) { for (const k of ['lines', 'coverage', 'markers', 'outline', 'cables', 'sitemarks', 'labels']) if (this.groups[k]) this.groups[k].visible = false; this.groups.cams.traverse((o) => { if (o.isSprite || o.isLine || o.isLineSegments || o.userData.ring) o.visible = false; }); }
    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
    r.render(this.scene, this.camera);
    const { enabled, cam, model } = this.preview;
    if (!enabled || !cam || !model || this.walk.on) { if (!this.pvBox.hidden) this.pvBox.hidden = true; return; }
    const aspect = model.hfov >= 359.9 ? 1 : model.resW / model.resH;
    const { pw, ph, px, py } = this._layoutPreview(w, h, aspect);
    if (this.pvBox.hidden) this.pvBox.hidden = false;
    if (this.pvName.textContent !== cam.name) this.pvName.textContent = cam.name || '';
    const info = model.hfov >= 359.9 ? `360° · ${model.name}` : `Yön ${Math.round(cam.yaw)}° · Eğim ${Math.round(cam.tilt)}° · ${model.hfov}°×${model.vfov}°`;
    if (this._pvInfo !== info) { this._pvInfo = info; this.pvInfo.textContent = info; }
    const pc = this._aimCam(cam, model, aspect);
    const camsVis = this.groups.cams.visible;
    this.groups.cams.visible = false;
    this.groups.outline.visible = false;
    const hidden = [];
    this.groups.markers.traverse((o) => { if (o.isSprite && o.visible) { o.visible = false; hidden.push(o); } });
    r.setScissorTest(true);
    r.setScissor(px, py, pw, ph);
    r.setViewport(px, py, pw, ph);
    this._renderLens(pc, model);
    r.setScissorTest(false);
    for (const o of hidden) o.visible = true;
    this.groups.cams.visible = camsVis;
    this.groups.outline.visible = true;
  }

  /** Önizleme kamerasını gerçek kameranın konum, yön, eğim ve görüş açısına göre ayarlar. */
  _aimCam(cam, model, aspect) {
    const pc = this.previewCam;
    const L = this._lens(model);
    pc.aspect = L ? L.tx / L.ty : aspect;
    pc.fov = L ? (2 * Math.atan(L.ty)) / DEG : 150;
    pc.updateProjectionMatrix();
    pc.position.copy(W3(cam.x, cam.y, cam.height));
    const tilt = (model.hfov >= 359.9 ? 89.9 : cam.tilt) * DEG, yaw = cam.yaw * DEG;
    const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(tilt), -Math.sin(tilt), -Math.sin(yaw) * Math.cos(tilt));
    pc.up.set(0, 1, 0);
    pc.lookAt(pc.position.clone().add(dir));
    return pc;
  }

  /** Lensin çerçevesini kapsayan düz (perspektif) görüntünün yarı genişlikleri; balıkgözünde null. */
  _lens(m) {
    if (m.hfov >= 359.9 || Math.hypot(m.hfov, m.vfov) / 2 > 82) return null;
    let tx = 0, ty = 0;
    for (let k = 0; k <= 10; k++) for (const [h, v] of [[m.hfov / 2, (m.vfov / 20) * k], [(m.hfov / 20) * k, m.vfov / 2]]) {
      const a = Math.hypot(h, v) * DEG, t = Math.tan(a) / (a / DEG);
      tx = Math.max(tx, h * t); ty = Math.max(ty, v * t);
    }
    return { tx, ty };
  }

  /** Sahneyi, hesaplarla aynı lens modeliyle (eşit açılı) çizer: görüntünün kenarı, kapsama haritasının kenarıdır. */
  _renderLens(pc, model) {
    const r = this.renderer, L = this._lens(model);
    if (!L) { r.render(this.scene, pc); return; }
    if (!this._lensQ) {
      const rt = new THREE.WebGLRenderTarget(1280, 720, { type: THREE.HalfFloatType, samples: 4 });
      const mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: rt.texture }, fov: { value: new THREE.Vector2() }, ext: { value: new THREE.Vector2() } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `uniform sampler2D map; uniform vec2 fov; uniform vec2 ext; varying vec2 vUv;
          void main(){ vec2 a = (vUv - 0.5) * fov; float r = max(length(a), 1e-5);
            vec2 p = a * (tan(r) / r) / ext; gl_FragColor = vec4(texture2D(map, p * 0.5 + 0.5).rgb, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        depthTest: false, depthWrite: false,
      });
      const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      q.frustumCulled = false;
      const sc = new THREE.Scene(); sc.add(q);
      this._lensQ = { rt, mat, sc, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
    }
    const { rt, mat, sc, cam } = this._lensQ;
    const w = 1280, hh = Math.max(256, Math.min(1600, Math.round((w * L.ty) / L.tx)));
    if (rt.height !== hh) rt.setSize(w, hh);
    mat.uniforms.fov.value.set(model.hfov * DEG, model.vfov * DEG);
    mat.uniforms.ext.value.set(L.tx, L.ty);
    r.setRenderTarget(rt); r.clear(); r.render(this.scene, pc); r.setRenderTarget(null);
    r.render(sc, cam);
  }

  /** Bir kameranın gördüğü görüntünün resmi (rapor için). */
  cameraShot(cam, model, w = 480, { coverage = false } = {}) {
    const aspect = model.hfov >= 359.9 ? 1 : model.resW / model.resH;
    const r = this.renderer, pr = r.getPixelRatio();
    const cw = this.el.clientWidth, ch = this.el.clientHeight;
    let vw = Math.min(w, cw), vh = Math.round(vw / aspect);
    if (vh > ch) { vh = ch; vw = Math.round(vh * aspect); }
    const pc = this._aimCam(cam, model, aspect);
    const vis = { cams: this.groups.cams.visible, cov: this.groups.coverage.visible, cab: this.groups.cables.visible, marks: this.groups.sitemarks.visible, out: this.groups.outline.visible };
    const sprites = [];
    this.groups.markers.traverse((o) => { if (o.isSprite && o.visible) { o.visible = false; sprites.push(o); } });
    if (this.groups.labels) this.groups.labels.traverse((o) => { if (o.isSprite && o.visible) { o.visible = false; sprites.push(o); } });
    this.groups.cams.visible = false; this.groups.outline.visible = false; this.groups.coverage.visible = coverage;
    this.groups.cables.visible = false; this.groups.sitemarks.visible = false;
    r.setScissorTest(true);
    r.setScissor(0, 0, vw, vh); r.setViewport(0, 0, vw, vh);
    this._renderLens(pc, model);
    r.setScissorTest(false);
    const c = document.createElement('canvas');
    c.width = Math.round(vw * pr); c.height = Math.round(vh * pr);
    const src = r.domElement;
    c.getContext('2d').drawImage(src, 0, src.height - c.height, c.width, c.height, 0, 0, c.width, c.height);
    Object.assign(this.groups.cams, { visible: vis.cams }); this.groups.coverage.visible = vis.cov;
    this.groups.cables.visible = vis.cab; this.groups.sitemarks.visible = vis.marks; this.groups.outline.visible = vis.out;
    for (const o of sprites) o.visible = true;
    this.render();
    return c.toDataURL('image/jpeg', 0.85);
  }

  /** Canlı görüntünün üstüne sahadan çekilmiş fotoğraf (saydamlık kaydırıcısıyla karşılaştırma). */
  setPreviewPhoto(src) {
    this.pvPhoto.hidden = !src;
    this.pvMix.hidden = !src;
    if (src && this.pvPhoto.src !== src) this.pvPhoto.src = src;
    this.pvPhoto.style.opacity = String(this._mix ?? 0.5);
  }

  snapshot() {
    this.render();
    return this.renderer.domElement.toDataURL('image/jpeg', 0.9);
  }

  // ------------------------------------------------------------------ fare etkileşimi
  setMode(mode) {
    this.mode = mode;
    const tool = mode !== 'orbit';
    this.controls.mouseButtons = tool
      ? { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.renderer.domElement.style.cursor = tool ? 'crosshair' : '';
  }

  _ndc(e) {
    const rc = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
  }

  floorPoint(e) {
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const p = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.floorPlane, p)) return null;
    return { x: p.x, y: -p.z };
  }

  _pickCamera(e) {
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const hits = this.raycaster.intersectObjects(this.groups.cams.children, true);
    for (const h of hits) if (h.object.userData.camId) return h.object.userData.camId;
    return null;
  }

  // ------------------------------------------------------------------ yürüme modu
  /** pos: {x, y, yaw, z}; levels: [{z, H, segs (duvar), low (alçak engel), stairs, inside}] – kotlar etkin kata göre. */
  enterWalk(pos, levels, eye = 1.68) {
    const w = this.walk;
    if (!w.on) this._saved = { p: this.camera.position.clone(), t: this.controls.target.clone() };
    Object.assign(w, { on: true, placed: true, x: pos.x, y: pos.y, z: pos.z || 0, zs: pos.z || 0, vx: 0, vy: 0, dist: 0, yaw: pos.yaw ?? w.yaw, pitch: -0.05, levels, eye });
    this.controls.enabled = false;
    this.camera.fov = 58; // göze yakın bakış: oda ne küçük ne uzun görünür
    this.camera.updateProjectionMatrix();
    this.avatar.visible = false;
    this.renderer.domElement.style.cursor = 'grab';
    this._applyReal();
    this._walkStep(0, 0, true);
  }

  exitWalk() {
    const w = this.walk;
    if (!w.on) return;
    w.on = false; w.keys.clear();
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
    if (this._saved) { this.camera.position.copy(this._saved.p); this.controls.target.copy(this._saved.t); }
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.controls.target);
    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = '';
    this._updAvatar(); this._applyReal();
  }

  /** (x, y)'de, z kotundan yürünerek basılabilecek zemin kotu; yoksa null (boşluk). */
  _groundAt(x, y, z) {
    const L = this.walk.levels || [];
    for (const l of L) for (const st of l.stairs || []) { const h = stairHeight(st, st.H, x, y); if (h !== null && Math.abs(l.z + h - z) < 0.5) return l.z + h; }
    let best = null;
    for (const l of L) { if (Math.abs(l.z - z) > 0.5) continue; if (l.inside && !l.inside(x, y)) continue; if ((l.holes || []).some((p) => pointInPolygon(x, y, p))) continue; if (best === null || Math.abs(l.z - z) < Math.abs(best - z)) best = l.z; }
    return best;
  }

  _blocked(x0, y0, x1, y1) {
    const w = this.walk, r = 0.22;
    const hit = (ax, ay, bx, by) => {
      if (Math.max(ax, bx) < Math.min(x0, x1) - 0.5 || Math.min(ax, bx) > Math.max(x0, x1) + 0.5 || Math.max(ay, by) < Math.min(y0, y1) - 0.5 || Math.min(ay, by) > Math.max(y0, y1) + 0.5) return false;
      const d1 = segDistPt(x1, y1, ax, ay, bx, by);
      return segsCross(x0, y0, x1, y1, ax, ay, bx, by) || (d1 < r && d1 < segDistPt(x0, y0, ax, ay, bx, by) - 1e-9);
    };
    for (const l of w.levels || []) {
      const rel = w.z - l.z;
      if (rel > -0.6 && rel < l.H - 0.6) { const a = l.segs; for (let i = 0; i < a.length; i += 4) if (hit(a[i], a[i + 1], a[i + 2], a[i + 3])) return true; }
      if (rel > -0.4 && rel < 0.5) { const a = l.low || []; for (let i = 0; i < a.length; i += 4) if (hit(a[i], a[i + 1], a[i + 2], a[i + 3])) return true; }
      for (const st of l.stairs || []) for (const [ax, ay, bx, by, lo, hi] of stairBarriers(st, st.H)) if (rel > lo && rel < hi && hit(ax, ay, bx, by)) return true;
    }
    return this._groundAt(x1, y1, w.z) === null;
  }

  _walkStep(dt, now, force = false) {
    const w = this.walk, k = w.keys;
    let f = 0, st = 0, turn = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
    if (k.has('KeyD')) st += 1;
    if (k.has('KeyA')) st -= 1;
    if (k.has('ArrowLeft') || k.has('KeyQ')) turn += 1;
    if (k.has('ArrowRight') || k.has('KeyE')) turn -= 1;
    w.yaw = (w.yaw + turn * 80 * dt + 360) % 360;
    // gerçek insan hızı: yürüme 1,35 m/sn, hızlı yürüme 2,4 m/sn; yumuşak kalkış ve duruş
    const n = Math.hypot(f, st) || 1, sp = (k.has('ShiftLeft') || k.has('ShiftRight') ? 2.4 : 1.35) * (f || st ? 1 : 0), th = w.yaw * DEG;
    const tx = ((Math.cos(th) * f + Math.sin(th) * st) / n) * sp, ty = ((Math.sin(th) * f - Math.cos(th) * st) / n) * sp, e = 1 - Math.exp(-dt * 9);
    w.vx += (tx - w.vx) * e; w.vy += (ty - w.vy) * e;
    if (Math.hypot(w.vx, w.vy) < 0.02) w.vx = w.vy = 0;
    const steps = Math.max(1, Math.ceil((Math.hypot(w.vx, w.vy) * dt) / 0.06));
    let moved = false;
    for (let q = 0; q < steps; q++) {
      const dx = (w.vx * dt) / steps, dy = (w.vy * dt) / steps;
      if (!dx && !dy) break;
      const ok = (a, b) => { if (this._blocked(w.x, w.y, w.x + a, w.y + b)) return false; w.x += a; w.y += b; w.z = this._groundAt(w.x, w.y, w.z) ?? w.z; w.dist += Math.hypot(a, b); moved = true; return true; };
      if (!(ok(dx, dy) || (dx && ok(dx, 0)) || (dy && ok(0, dy)))) { w.vx = w.vy = 0; break; }
    }
    w.zs += (w.z - w.zs) * (1 - Math.exp(-dt * 12));
    const bob = Math.sin((w.dist / 0.72) * Math.PI) * 0.016; // adım boyu ~72 cm
    this.camera.position.set(w.x, w.zs + w.eye + Math.abs(bob), -w.y);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(w.pitch, th - Math.PI / 2, 0);
    if (force || ((moved || turn) && now - w.lastEmit > 120)) { w.lastEmit = now; this._emit('walkmove', { x: w.x, y: w.y, z: w.z, yaw: w.yaw, dist: w.dist }); }
  }

  _updAvatar() {
    const w = this.walk;
    this.avatar.visible = w.placed && !w.on;
    this.avatar.position.copy(W3(w.x, w.y, w.z || 0));
    this.avatar.rotation.y = w.yaw * DEG;
  }

  /** Ekranın ortasındaki noktada yerleştirme (yürüme modunda nişan). */
  centerPick() { return this.pickAt(new THREE.Vector2(0, 0)); }

  _onDown(e) {
    if (this.walk.on) {
      if (e.button === 0) { this._look = { x: e.clientX, y: e.clientY }; this.renderer.domElement.style.cursor = 'grabbing'; }
      return;
    }
    if (e.button !== 0) return;
    this._down = { x: e.clientX, y: e.clientY };
    if (this.mode !== 'orbit') return;
    const id = this._pickCamera(e);
    if (id) {
      this._drag = { id, moved: false };
      this.controls.enabled = false;
      this._emit('pick', id);
      return;
    }
    const o = this._pickObject(e);
    if (o) { this._drag = { ...o, obj: true, moved: false, start: this.floorPoint(e) }; this.controls.enabled = false; this._emit('objpick', o); }
  }

  /** Eşya, merdiven ya da akıllı ev cihazı seçimi (duvar arkasındakiler seçilmez). */
  _pickObject(e) {
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const hits = this.raycaster.intersectObjects([this.groups.smart, this.groups.furn, this.groups.walls], true);
    for (const h of hits) { if (h.object.isLine || h.object.isLineSegments || h.object.isSprite) continue; return h.object.userData.pick || null; }
    return null;
  }

  _onMove(e) {
    if (this.walk.on) {
      if (!this._look) return;
      const w = this.walk;
      w.yaw = (w.yaw - (e.clientX - this._look.x) * 0.25 + 360) % 360;
      w.pitch = Math.max(-1.2, Math.min(1.2, w.pitch - (e.clientY - this._look.y) * 0.004));
      this._look = { x: e.clientX, y: e.clientY };
      this._walkStep(0, performance.now());
      return;
    }
    const p = this.floorPoint(e);
    if (this._drag && p) {
      if (this._drag.obj) {
        const s = this._drag.start; if (!s || (!this._drag.moved && Math.hypot(p.x - s.x, p.y - s.y) < 0.06)) return;
        this._drag.moved = true; this._emit('objdrag', this._drag, { dx: p.x - s.x, dy: p.y - s.y, x: p.x, y: p.y }); return;
      }
      this._drag.moved = true;
      this._emit('drag', this._drag.id, p);
      return;
    }
    if (p) this._emit('hover', p, e);
  }

  _onUp(e) {
    if (this._look) { this._look = null; this.renderer.domElement.style.cursor = this.walk.on ? 'grab' : ''; this._emit('walkmove', { x: this.walk.x, y: this.walk.y, z: this.walk.z, yaw: this.walk.yaw, dist: this.walk.dist }); return; }
    if (e.button !== 0 || !this._down) return;
    const moved = Math.hypot(e.clientX - this._down.x, e.clientY - this._down.y) > 4;
    this._down = null;
    if (this._drag) {
      const d = this._drag;
      this._drag = null;
      this.controls.enabled = true;
      if (d.obj) { if (d.moved) this._emit('objdragend', d); return; }
      if (d.moved) this._emit('dragend', d.id);
      return;
    }
    if (moved || e.target !== this.renderer.domElement) return;
    const p = this.floorPoint(e);
    if (p) this._emit('click', p, e);
  }
}
