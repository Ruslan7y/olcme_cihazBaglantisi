// Ortak belge ile program arasındaki çeviri: belgedeki odalar <-> "Oda oda" bölümünün odaları.
import { solveEdges, signedArea } from '../sketchGeom.js';

export const CONFLICT = 0.01; // iki kişinin ölçüsü bundan fazla farklıysa uyarılır (m)
const near = (a, b, e = 1e-6) => a === b || (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= e);
export const rid = (p) => `${p}${Math.random().toString(36).slice(2, 10)}`;

/** Bir duvarın ölçüsü: en son yazılan geçerli; farklı kişilerin uyuşmayan ölçüleri ayrıca verilir. */
export function wallMeasure(doc, room, edge) {
  const all = doc.list(`r/${room}/m/${edge}/`).filter(([, v]) => v.v > 0).map(([who, v, e]) => ({ who, v: v.v, s: v.s, t: e.t })).sort((a, b) => b.t - a.t);
  if (!all.length) return null;
  return { ...all[0], all, conflict: all.some((q) => Math.abs(q.v - all[0].v) > CONFLICT) };
}

/** Belgedeki oda: kenarlar, çözülmüş köşeler, açıklıklar. Bozuk ya da eksikse null. */
export function docRoom(doc, id) {
  const info = doc.get(`r/${id}/info`), shape = doc.get(`r/${id}/shape`), pos = doc.get(`r/${id}/pos`) || [0, 0];
  if (!info || !Array.isArray(shape) || shape.length < 3) return null;
  const meas = shape.map((e) => wallMeasure(doc, id, e.id));
  const edges = shape.map((e, i) => ({ id: e.id, dir: e.dir, sketch: e.sketch, len: meas[i]?.v ?? null }));
  const sol = solveEdges(edges);
  const verts = sol.verts.map(([x, y]) => [x + pos[0], y + pos[1]]);
  const idx = new Map(shape.map((e, i) => [e.id, i]));
  const open = doc.list(`r/${id}/o/`).filter(([, o]) => idx.has(o.e)).map(([oid, o]) => ({ id: oid, ...o, side: idx.get(o.e) }));
  const look = doc.get(`r/${id}/look`);
  return { id, look, name: info.name, kind: info.kind || 'oda', h: info.h || 2.8, floor: info.floor || 'f1', pos, edges, meas, sol, verts, open, area: Math.abs(signedArea(sol.verts)) };
}
export const docRoomIds = (doc) => doc.list('r/').filter(([k]) => k.endsWith('/info')).map(([k]) => k.slice(0, -5));
export const docRooms = (doc, floor = null) => docRoomIds(doc).map((id) => docRoom(doc, id)).filter((r) => r && (!floor || r.floor === floor));
export function docFloors(doc) { const l = doc.list('f/').map(([id, f]) => ({ id, ...f })).sort((a, b) => (a.i || 0) - (b.i || 0)); return l.length ? l : [{ id: 'f1', name: 'Zemin kat', h: 3, i: 0 }]; }

/** Belgedeki oda -> programın çokgen odası. */
export function toProgramRoom(r) {
  return { id: r.id, name: r.name, kind: r.kind, h: r.h, poly: r.verts.map((v) => [...v]), edges: r.edges.map((e) => ({ id: e.id, dir: e.dir, sketch: e.sketch, len: e.len })),
    doors: r.open.map((o) => ({ id: o.id, side: o.side, pos: o.pos, width: o.width, ...(o.type === 'window' ? { type: 'window', sill: o.sill ?? 0.9, top: o.top ?? 2.1 } : {}), ...(o.est ? { est: true } : {}) })), photos: [] };
}

/** Programın odası (dikdörtgen ya da çokgen) -> ortak biçim: {info, pos, edges[{id,dir,sketch,len}], open[]}. ids: önceki kenar kimlikleri. */
export function fromProgramRoom(room, prev = null) {
  let edges, pos, doors = (room.doors || []).map((d) => ({ ...d, id: d.id || (d.id = rid('k')) }));
  if (room.poly) {
    pos = [...room.poly[0]];
    const n = room.poly.length, src = room.edges?.length === n ? room.edges : room.poly.map(([ax, ay], i) => { const [bx, by] = room.poly[(i + 1) % n], L = Math.hypot(bx - ax, by - ay) || 1e-9; return { dir: [(bx - ax) / L, (by - ay) / L], sketch: L, len: L }; });
    edges = src.map((e, i) => ({ id: e.id || prev?.edges[i]?.id || rid('d'), dir: e.dir, sketch: e.sketch, len: e.len > 0 ? e.len : null }));
    if (room.edges?.length === n) room.edges.forEach((e, i) => { e.id = edges[i].id; });
  } else {
    pos = [room.x, room.y];
    const same = prev && prev.edges.length === 4 && prev.rect, D = [[1, 0], [0, 1], [-1, 0], [0, -1]], K = ['S', 'E', 'N', 'W'];
    edges = D.map((dir, i) => ({ id: same ? prev.edges[i].id : rid('d'), dir, sketch: i % 2 ? room.d : room.w, len: i % 2 ? room.d : room.w }));
    doors = doors.map((d) => { const i = K.indexOf(d.side), L = i % 2 ? room.d : room.w; return { ...d, side: i, pos: i >= 2 ? L - d.pos - d.width : d.pos }; });
  }
  return { rect: !room.poly, info: { name: room.name || 'Oda', kind: room.kind || 'oda', h: room.h || 2.8 }, pos, edges,
    open: doors.filter((d) => edges[d.side]).map((d) => ({ id: d.id, type: d.type || 'door', e: edges[d.side].id, pos: d.pos, width: d.width, ...(d.type === 'window' ? { sill: d.sill ?? 0.9, top: d.top ?? 2.1 } : {}), ...(d.est ? { est: true } : {}) })) };
}

const sameOpen = (a, b) => a && b && a.type === b.type && a.e === b.e && near(a.pos, b.pos) && near(a.width, b.width) && near(a.sill ?? 0, b.sill ?? 0) && near(a.top ?? 0, b.top ?? 0) && !!a.est === !!b.est;
const sameShape = (a, b) => a.length === b.length && a.every((e, i) => e.id === b[i].id && near(e.dir[0], b[i].dir[0]) && near(e.dir[1], b[i].dir[1]));

/** Programda yapılan değişiklik (now), son eşitlenen hâle (base) göre: yalnız değişen kayıtlar belgeye yazılır. */
export function roomChanges(doc, floor, id, base, now) {
  const ops = [], P = `r/${id}`, set = (k, v) => ops.push(doc.set(`${P}/${k}`, v));
  if (!now) { if (doc.get(`${P}/info`)) set('info', null); return ops; }
  if (!base || base.info.name !== now.info.name || base.info.kind !== now.info.kind || !near(base.info.h, now.info.h)) set('info', { ...now.info, floor });
  if (!base || !near(base.pos[0], now.pos[0], 1e-4) || !near(base.pos[1], now.pos[1], 1e-4)) set('pos', now.pos);
  if (!base || !sameShape(base.edges, now.edges)) set('shape', now.edges.map(({ id: e, dir, sketch }) => ({ id: e, dir, sketch })));
  for (const e of now.edges) {
    const b = base?.edges.find((q) => q.id === e.id);
    if (b ? near(b.len ?? 0, e.len ?? 0) : !(e.len > 0)) continue;
    ops.push(...writeMeasure(doc, id, e.id, e.len, 'pc'));
  }
  for (const o of now.open) { const b = base?.open.find((q) => q.id === o.id); if (!sameOpen(b, o)) { const { id: oid, ...v } = o; set(`o/${oid}`, v); } }
  for (const o of base?.open || []) if (!now.open.some((q) => q.id === o.id)) set(`o/${o.id}`, null);
  return ops;
}

/** Ölçü yazar. v boşsa duvarın bütün ölçüleri silinir. only: uyuşmazlık çözülürken diğer ölçüler de kaldırılır. */
export function writeMeasure(doc, room, edge, v, s = 'elle', only = false) {
  const P = `r/${room}/m/${edge}/`, ops = [];
  if (!(v > 0) || only) for (const [who] of doc.list(P)) if (!(v > 0) || who !== doc.actor) ops.push(doc.set(P + who, null));
  if (v > 0) ops.push(doc.set(P + doc.actor, { v: Math.round(v * 1e5) / 1e5, s }));
  return ops;
}

/** Yeni oda (çizimden). edges: strokeToEdges çıktısı; saat yönündeyse çevrilir. */
export function newRoom(doc, { edges, origin, name, kind = 'oda', h = 2.8, floor = 'f1' }) {
  const id = rid('o'), sol = solveEdges(edges); let list = edges, o = origin;
  if (signedArea(sol.verts) < 0) { list = [...edges].reverse().map((e) => ({ ...e, dir: [-e.dir[0] + 0, -e.dir[1] + 0] })); }
  const shape = list.map((e) => ({ id: rid('d'), dir: e.dir, sketch: Math.round(e.sketch * 1000) / 1000 }));
  return { id, ops: [doc.set(`r/${id}/info`, { name, kind, h, floor }), doc.set(`r/${id}/shape`, shape), doc.set(`r/${id}/pos`, o)] };
}

/** Odayı en yakın karşılıklı duvara yapıştırmak için kayma miktarı ya da null. rooms: [{id, verts}] */
export function snapDelta(room, others, tol = 0.9) {
  const E = (v) => v.map(([ax, ay], i) => { const [bx, by] = v[(i + 1) % v.length], L = Math.hypot(bx - ax, by - ay) || 1e-9, dx = (bx - ax) / L, dy = (by - ay) / L; return { ax, ay, bx, by, dx, dy, L, nx: -dy, ny: dx }; });
  const mine = E(room.verts), rest = others.filter((q) => q.id !== room.id).flatMap((q) => E(q.verts)); let best = null;
  for (const e of mine) for (const o of rest) {
    if (Math.abs(e.dx * o.dy - e.dy * o.dx) > 0.02 || e.nx * o.nx + e.ny * o.ny > -0.9) continue;
    const d = (o.ax - e.ax) * e.nx + (o.ay - e.ay) * e.ny; if (Math.abs(d) > tol) continue;
    const t1 = (o.ax - e.ax) * e.dx + (o.ay - e.ay) * e.dy, t2 = (o.bx - e.ax) * e.dx + (o.by - e.ay) * e.dy;
    if (Math.min(e.L, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)) < 0.3) continue;
    if (!best || Math.abs(d) < Math.abs(best.d)) best = { d, e, t1, t2 };
  }
  if (!best) return null;
  let dx = best.e.nx * best.d, dy = best.e.ny * best.d;
  // köşeler de yakınsa hizala
  const lo = Math.min(best.t1, best.t2), hi = Math.max(best.t1, best.t2) - best.e.L, s = Math.abs(lo) < Math.abs(hi) ? lo : hi;
  if (Math.abs(s) < 0.45) { dx += best.e.dx * s; dy += best.e.dy * s; }
  return [dx, dy];
}
