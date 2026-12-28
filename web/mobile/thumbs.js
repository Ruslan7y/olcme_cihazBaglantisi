// Eşya kataloğunun küçük resimleri: 3B modelden bir kez çizilir, saklanır.
import * as THREE from 'three';
import { ITEMS, newItem, furnMesh } from '../js/furniture.js';

const cache = new Map(); let r, scene, cam, queue = Promise.resolve();
export function thumbs(type) { if (!cache.has(type)) cache.set(type, (queue = queue.then(() => new Promise((ok) => setTimeout(() => { try { ok(draw(type)); } catch { ok(null); } }, 0))))); return cache.get(type); }
function draw(type) {
  if (!r) { r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(220, 165); scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight('#fff', '#d8d2c8', 2.6)); const d = new THREE.DirectionalLight('#fff', 1.6); d.position.set(2, 5, -4); scene.add(d); cam = new THREE.PerspectiveCamera(30, 4 / 3, 0.05, 60); }
  const o = ITEMS[type], g = furnMesh({ ...newItem(type, 0, 0), id: 't' }), R = Math.hypot(o.w, o.d, o.h) / 2, k = (R / Math.sin((15 * Math.PI) / 180)) * 0.96; scene.add(g); cam.position.set(k * 0.5, o.h / 2 + k * 0.42, -k * 0.75); cam.lookAt(0, o.h / 2, 0); r.render(scene, cam); scene.remove(g); return r.domElement.toDataURL('image/png');
}
