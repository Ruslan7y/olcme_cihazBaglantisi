// Uygulama: durum yönetimi ve tüm panellerin birbirine bağlanması.
import { Viewer } from './viewer3d.js';
import { call, whenReady } from './bridge.js';
import { $, $$, h, fmt, toast, busy, ask, confirmBox, debounce, pickFiles, readFileAsDataURL, shrinkImage } from './ui.js';
import { buildGrid, computeCoverage, rasterCamera, chebDist, doriClass, DORI, BLIND_COLOR } from './coverage.js';
import { wallsToSegs, viewSegs, seesPoint, pointInPolygon, uid, clamp, groundBand, pixelDensity, groundDistFor, focalPx, decisionFocal, DEG } from './geometry.js';
import { getCatalog, getModel, loadCatalog, upsertModel, removeModel, mergeModels, defaultTilt, DEFAULT_CATALOG } from './catalog.js';
import { CATEGORIES, TYPES, catOf, icon } from './icons.js';
import { PhotoEditor, photoToModel } from './photoSource.js';
import { RoomsEditor, roomsToModel } from './roomsSource.js';
import { SketchMeasureEditor } from './sketchMeasure.js';
import { hub, deviceDialog } from './measure.js';
import { autoPlace, autoTilt } from './autoplace.js';
import { bill, planImage, reportHTML, doriDistances } from './report.js';
import { traceOutline } from './outline.js';
import { stairHole, stairPoly, stairSpec, fromRect } from './stairs.js';
import { ITEMS, FURN_CATS, newItem, furnPoly, furnTall } from './furniture.js';
import { roomKind, guessKinds, furnishRoom } from './autofurnish.js';
import { History } from './history.js';
import { TEMPLATES, templateRooms } from './templates.js';
import { startI18n, setLang, getLang, onLang, LANGS, t, translateHTML } from './i18n.js';
import { evalPlates, solvePlate, PLATE_PX } from './anpr.js';
import { routingGrid, routeCables, autoCabinet, suggestSwitches, distanceField, sizeSystem, LINK_MAX, BOX_M } from './infra.js';
import { SmartHome, freshSmart, parsePrice } from './smartui.js';
import { Phone } from './phone.js';
import { FieldTests } from './testsui.js';
import { Team } from './teamui.js';
import { privacyZones, entrances as listEntrances, entranceCells, nightModel, backlightIssues, lowMounts, lightSources, wetRegions, evalEntranceFaces, solveEntrance, ENTRY_H, withRacks, resolveDoors, doorCells } from './site.js';

const UNITS = [['0.001', 'mm'], ['0.01', 'cm'], ['1', 'm'], ['0.0254', 'inç'], ['0.3048', 'ft']];
const SOURCE_TEXT = { dxf: 'AutoCAD çizimi', photo: 'Fotoğraf + ölçü', rooms: 'Oda oda ölçüm' };

// Altyapı birim fiyatları (₺, tahmini; kullanıcı düzenler)
const DEFAULT_PRICES = {
  cat6Box: 4200, trayM: 55, laborM: 20, rj45: 15, hole: 150, installCam: 1000,
  sw8: 3500, sw16: 6500, sw24: 9000, upsPerVA: 5.5, nvr8: 6500, nvr16: 11000, nvr32: 19000,
};
const PRICE_LABELS = {
  cat6Box: 'Cat6 kablo kutusu (305 m)', trayM: 'Kablo kanalı / tava (m)', laborM: 'Kablo çekme işçiliği (m)', rj45: 'RJ45 konnektör',
  hole: 'Duvar geçişi (adet)', installCam: 'Kamera montajı (adet)', sw8: '8 port PoE switch', sw16: '16 port PoE switch',
  sw24: '24 port PoE switch', upsPerVA: 'UPS (₺ / VA)', nvr8: '8 kanal NVR', nvr16: '16 kanal NVR', nvr32: '32 kanal NVR',
};

function freshState() {
  return {
    name: 'Yeni proje',
    source: null,
    dxf: null,
    cameras: [],
    selectedId: null,
    walkPos: null,
    analysis: { targetH: 1.0, requiredPpm: 62, closeGap: 6, cell: 'auto', showCoverage: true, showLines: true, outdoor: 0, privacy: true, bedrooms: false, noWifi: false, night: false, entrances: [], plates: [], racks: [], furniture: [], stairs: [], zones: [], smart: [], target: 95 },
    look: { wall: '#e9e2d3', roof: 'oto', roofColor: '#a4553a', type: 'oto' },
    report: { days: 30, hours: 24, motionPct: 100, cabinet: null, cabinetAuto: true, showCables: true, cabinetFloorId: null, prices: { ...DEFAULT_PRICES }, customer: { name: '', phone: '', address: '' }, company: '', kdv: 20, discount: 0 },
    smart: freshSmart(),
    floors: [{ id: 'f1', name: 'Zemin kat', h: 3 }],
    floorId: 'f1',
    floorStore: {}, // etkin olmayan katların verisi
  };
}

let S = freshState();
let model = null, grid = null, segs = new Float64Array(0), cov = null;
// saha ve altyapı (türetilmiş)
let site = { privacy: null, entrances: [], plates: [] }, platePending = null, entrancePending = null, rackPending = null, R = null, cabling = null, remoteSw = [], sys = null, cabinetEff = null;
const effModel = (id) => (S.analysis.night ? nightModel(getModel(id)) : getModel(id));
let mainView = '3d';
let tool = 'orbit';
let status = { desktop: false, oda_path: null };
let selModelId = localStorage.getItem('kys_model') || 'dome-4mp-28';
let catFilter = localStorage.getItem('kys_cat') || 'hepsi';

const catColor = (m) => catOf(m.category).color;
const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------------ bileşenler
const viewer = new Viewer($('#view3d'));
const photoEd = new PhotoEditor($('#editorHost'), () => {});
const roomsEd = new RoomsEditor($('#editorHost'), $('#roomsPanel'), () => {
  if (!S.source && roomsEd.state.rooms.length) S.source = 'rooms';
  if (S.source === 'rooms') rebuildSoon();
  updateSteps();
}, {
  openSketch: (room) => openSketch(room),
  on3d: () => showRooms3d(),
});
const sketchEd = new SketchMeasureEditor($('#editorHost'), {
  onSave: (data, { next } = {}) => {
    const attached = roomsEd.upsertPolyRoom(data);
    if (!S.source) S.source = 'rooms';
    if (next) {
      toast(attached ? 'Oda kaydedildi ve komşu duvara yapıştırıldı. Sıradaki odayı çizin.' : 'Oda kaydedildi. Sıradaki odayı çizin.', 'ok');
      openSketch(null);
    } else {
      setMainView('rooms');
      toast(attached ? 'Oda kaydedildi ve komşu duvara yapıştırıldı.' : 'Oda kaydedildi.', 'ok');
    }
  },
  onCancel: () => setMainView('rooms'),
});
photoEd.show(false);
roomsEd.show(false);
sketchEd.show(false);

function openSketch(room) {
  setTab('plan', false);
  showSourcePanel('rooms', false);
  setMainView('sketch');
  const ctx = roomsEd.state.rooms.filter((r) => !room || r.id !== room.id).map((r) => ({ name: r.name, poly: roomsEd.polyOf(r) }));
  sketchEd.open(room, ctx);
}

const recomputeSoon = debounce(() => recompute(), 50);
const rebuildSoon = debounce(() => rebuildModel({ quiet: true }), 250);

// ------------------------------------------------------------------ model kurma
function buildDxfModel(d = S.dxf) {
  const f = d.factor;
  const walls = [], lines = [];
  for (const l of d.plan.layers) {
    const mode = d.modes[l.name];
    const sg = d.plan.segments[l.name];
    if (!sg || mode === 'hidden') continue;
    if (mode === 'wall') {
      for (let i = 0; i < sg.length; i += 4) walls.push({ x1: sg[i] * f, y1: sg[i + 1] * f, x2: sg[i + 2] * f, y2: sg[i + 3] * f, h: d.height, t: d.thick });
    } else {
      const a = new Float32Array(sg.length);
      for (let i = 0; i < sg.length; i++) a[i] = sg[i] * f;
      lines.push({ color: l.color, segs: a });
    }
  }
  if (!walls.length) throw new Error('Duvar katmanı seçilmedi. Katman listesinden en az bir katmanı "Duvar" yapın.');
  const solids = dxfShapes(d).filter((s) => s.kind === 'solid').map((s) => s.poly);
  // kapı ve pencere boşlukları: lento, parapet, cam ve kapı kanadı; ızgarada kapalı sayılır
  const glass = [], doors = [], closers = [], gaps = [], H = d.height, DT = Math.min(2.1, H - 0.05);
  for (const o of d.plan.openings || []) {
    const g = { x1: o.x1 * f, y1: o.y1 * f, x2: o.x2 * f, y2: o.y2 * f, t: clamp(o.t * f, 0.07, 0.5) }, w = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
    if (o.kind === 'opening') { if (w < 3.4) gaps.push(g); continue; }
    closers.push(g);
    if (H - DT > 0.06) walls.push({ ...g, z: DT, h: H - DT, kind: 'lintel' });
    if (o.kind === 'door') doors.push({ ...g, width: w, hinge: o.hinge && [...o.hinge.slice(0, 4).map((v) => v * f), o.hinge[4]] });
    else { const sill = Math.min(0.9, H * 0.4); walls.push({ ...g, h: sill, kind: 'sill' }); glass.push({ ...g, z: sill, h: DT - sill }); }
  }
  const fills = (d.plan.fills || []).map((q) => ({ x1: q[0] * f, y1: q[1] * f, x2: q[2] * f, y2: q[3] * f, t: q[4] * f, h: H }));
  const labels = [...(d.plan.texts || []).map(([x, y, text]) => ({ x: x * f, y: y * f, text, area: 12 })), ...(d.labels || [])];
  return { walls, lines, solids, glass, doors, closers, gaps, fills, labels, areas: null, floorImage: null, bounds: (([ox, oy]) => ({ minx: ox * f, miny: oy * f, maxx: (d.plan.size[0] + ox) * f, maxy: (d.plan.size[1] + oy) * f }))(d.plan.origin || [0, 0]) };
}

/**
 * Duvar katmanlarındaki dar kapalı şekiller. Kolon boyutundakiler, çok ince olanlar ve raf katmanındakiler
 * kendiliğinden engeldir. Koridor da olabilecek olanlar (ask) varsayılan olarak ODA sayılır, böylece kör nokta
 * gizlenmez; kullanıcı plan panelinden engele çevirebilir.
 */
function dxfShapes(d) {
  const out = [], f = d.factor;
  for (const [name, list] of Object.entries(d.plan.solids || {})) {
    if (d.modes[name] !== 'wall') continue;
    const rack = /(^|[^\p{L}])(raf(lar.*|[ıi])?|racks?|racking|shelf|shelves|shelving|regale?)([^\p{L}]|$)/iu.test(name);
    list.forEach((flat, idx) => {
      const poly = [];
      for (let i = 0; i < flat.length; i += 2) poly.push([flat[i] * f, flat[i + 1] * f]);
      const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
      const a = Math.max(...xs) - Math.min(...xs), b = Math.max(...ys) - Math.min(...ys);
      const min = Math.min(a, b), max = Math.max(a, b);
      if (min > 1.5) return;
      const ask = !rack && min >= 0.75 && max > 1.2;
      const key = `${name}#${idx}`;
      out.push({ key, name, poly, min, max, ask, kind: ask ? (d.solidModes?.[key] === 'solid' ? 'solid' : 'room') : 'solid' });
    });
  }
  return out;
}

function renderShapeList(box) {
  const d = S.dxf;
  box.innerHTML = '';
  const list = dxfShapes(d).filter((s) => s.ask);
  if (!list.length) return;
  const set = (items, kind) => {
    d.solidModes = { ...d.solidModes };
    for (const s of items) d.solidModes[s.key] = kind;
    rebuildModel(); renderShapeList(box);
  };
  const rows = list.map((s) => {
    const sel = h('select', {}, h('option', { value: 'room', selected: s.kind === 'room' }, 'Oda / koridor'), h('option', { value: 'solid', selected: s.kind === 'solid' }, 'Engel'));
    sel.onchange = () => set([s], sel.value);
    return h('div', { class: 'layer' },
      h('button', { title: 'Planda göster', onclick: () => { setMainView('3d'); viewer.setOutline(s.poly); } }, '👁'),
      h('span', { class: 'lname', title: s.name }, `${fmt(s.max, 1)} × ${fmt(s.min, 1)} m`), sel);
  });
  box.append(h('h4', {}, 'Oda mı, engel mi?'),
    h('div', { class: 'warn-text small' }, '⚠ Bu dar kapalı alanlar koridor da olabilir, raf da. Şimdilik oda sayılıyor ve kapsamaya dahil. Raf ya da dolap olanları "Engel" yapın.'),
    list.length > 1 ? h('div', { class: 'row' }, h('button', { class: 'small', onclick: () => set(list, 'room') }, 'Hepsi oda'), h('button', { class: 'small', onclick: () => set(list, 'solid') }, 'Hepsi engel')) : null,
    h('div', { class: 'layers' }, ...rows));
}

function rebuildModel({ fit = false, quiet = false } = {}) {
  try {
    if (S.source === 'dxf' && S.dxf) model = buildDxfModel();
    else if (S.source === 'photo') model = photoEd.toModel();
    else if (S.source === 'rooms') model = roomsEd.toModel();
    else model = null;
  } catch (e) {
    if (!quiet) toast(e.message, 'warn', 4500);
    return false;
  }
  if (model) model = dressModel(model, S.analysis, S.floorId);
  if (!model) {
    grid = null; cov = null;
    viewer.groundDz = 0; viewer.setScene({ walls: [], lines: [], bounds: { minx: 0, miny: 0, maxx: 10, maxy: 10 } });
    viewer.setFurniture([]); updateContext(); smart.draw();
    viewer.setCoverage(null);
    renderAll();
    return false;
  }
  const af = S.floors.find((q) => q.id === S.floorId); // kat yüksekliği duvardan alçak olamaz
  if (af && (+af.h || 3) < wallHeight(model) + 0.18) { af.h = +(wallHeight(model) + 0.2).toFixed(2); model.stairs.forEach((q) => { q.H = af.h; }); }
  rebuildGrid();
  viewer.groundDz = floorElev(S.floorId);
  viewer.look = S.look; viewer.site = { industrial: isIndustrial(model) };
  viewer.setScene(model);
  viewer.setWetFloors(!model.areas && model.labels?.length ? wetRegions(model, grid) : []);
  viewer.setFloorImage(model.floorImage);
  viewer.setLinesVisible(S.analysis.showLines);
  // tam duvarlar görüşü keser; lento, parapet, alçak raf ve yüksek eşya yalnız arkasındaki bölümü gizler; cam kesmez
  segs = viewSegs(model);
  viewer.setLabels((model.labels || []).filter((l) => !(site.privacy?.zones || []).some((z) => Math.hypot(z.x - l.x, z.y - l.y) < 0.3)));
  viewer.setFurniture(S.analysis.furniture, selObj?.kind === 'furn' ? selObj.id : null);
  smart.draw(); contextSoon();
  recompute();
  if (fit) { viewer.view('3d'); $('#autoHeight').value = mountDefault(); }
  if (mainView === '3d') $('#emptyState').hidden = true;
  renderRackList();
  renderAll();
  return true;
}

/** Tavana göre montaj yüksekliği. */
function mountDefault() { return +clamp(wallHeight() - 0.3, 2.2, 6).toFixed(2); }

const isIndustrial = (m) => (S.look.type === 'oto' ? wallHeight(m) > 4.2 : S.look.type === 'depo');

/** Ham plana kat verilerini giydirir: raflar, eşyalar, merdivenler, alttan gelen merdivenin boşluğu, özel bölgeler. */
function dressModel(m, d, floorId) {
  const k = S.floors.findIndex((f) => f.id === floorId), H = (f) => +f?.h || 3, wh = wallHeight(m);
  if (d.racks?.length) m = withRacks(m, d.racks.map((r) => ({ ...r, h: Math.min(r.h, wh) })));
  const below = k > 0 ? S.floors[k - 1] : null, bd = below ? (below.id === S.floorId ? S.analysis : S.floorStore[below.id]) : null;
  const old = (m.stairs || []).filter((q) => q.dir).map((q, i) => fromRect(q, `foto${i}`));
  const stairs = [...old, ...(d.stairs || [])].map((q) => ({ ...q, H: H(S.floors[k]) }));
  const holes = (bd?.stairs || []).map((q) => stairHole(q, H(below)));
  const tall = (d.furniture || []).filter((it) => furnTall(it) > 1).map((it) => ({ poly: furnPoly(it), h: Math.min(furnTall(it), wh) }));
  return { ...m, stairs, holes, tall, zones: d.zones || [], solids: [...(m.solids || []), ...holes, ...tall.map((q) => q.poly)] };
}

/** Bir model için kapsama ızgarası, mahremiyet maskesi ve kablo güzergâh ızgarası. */
function makeGrid(m) {
  const b = m.bounds;
  const size = Math.max(b.maxx - b.minx, b.maxy - b.miny) + 2 * (S.analysis.outdoor || 0);
  const cell = S.analysis.cell === 'auto' ? clamp(size / 450, 0.05, 0.5) : parseFloat(S.analysis.cell);
  const t = m.walls.length ? m.walls.reduce((s, w) => s + (w.t || 0.1), 0) / m.walls.length : 0.1;
  const opt = { cell, closeGap: S.analysis.closeGap, areas: m.areas, solids: m.solids, wallThick: t, outdoor: S.analysis.outdoor || 0, closers: m.closers && [...m.closers, ...(m.gaps || [])] };
  let g = buildGrid(m.walls.filter((w) => !w.kind), b, opt);
  if (m.closers?.length > 2) { // kapı ve pencereler biliniyorsa boşluk kapatma küçük tutulur: avlu ve veranda iç alan sayılmaz
    const tight = buildGrid(m.walls.filter((w) => !w.kind), b, { ...opt, closeGap: Math.min(1.0, opt.closeGap) });
    if (!tight.leak && tight.interiorCount * tight.cell ** 2 > 0.6 * g.interiorCount * g.cell ** 2) g = tight;
  }
  m.outline = traceOutline(g);
  m.outside = (x, y) => { const gx = Math.floor((x - g.x0) / g.cell), gy = Math.floor((g.y0 + g.H * g.cell - y) / g.cell); if (gx < 0 || gy < 0 || gx >= g.W || gy >= g.H) return true; const q = g.mask[gy * g.W + gx]; return q === 0 || q === 3; };
  if (!m.areas && m.doors?.length) m.doors = resolveDoors(m.doors, g);
  if (m.gaps?.length) { // dış duvarda çizimi tanınmayan boşluk: pencere sayılır
    const wh = Math.max(...m.walls.map((w) => (w.z || 0) + w.h)), top = Math.min(2.1, wh - 0.05), sill = Math.min(0.9, wh * 0.4);
    for (const w of resolveDoors(m.gaps, g)) { if (!w.exterior) continue; const q = { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, t: w.t }; m.walls.push({ ...q, h: sill, kind: 'sill' }, { ...q, z: top, h: wh - top, kind: 'lintel' }); m.glass.push({ ...q, z: sill, h: top - sill }); }
    m.gaps = null;
  }
  return { grid: g, privacy: S.analysis.privacy ? privacyZones(m, g, { bedrooms: !!S.analysis.bedrooms }) : null, R: routingGrid(g) };
}

function rebuildGrid() {
  if (!model) return;
  const mg = makeGrid(model);
  grid = mg.grid; site.privacy = mg.privacy; R = mg.R;
  floorCache.clear();
}

function recompute() {
  if (!grid) return;
  cov = computeCoverage(grid, segs, S.cameras, effModel, { targetH: S.analysis.targetH, requiredPpm: S.analysis.requiredPpm, exclude: site.privacy?.any ? site.privacy.mask : null });
  evalEntrances();
  site.plates = evalPlates(S.analysis.plates || [], S.cameras, effModel, segs, { night: S.analysis.night });
  renderPlateList();
  setSiteMarks();
  infraSoon();
  viewer.setCoverage(cov.canvas, grid);
  viewer.setCoverageVisible(S.analysis.showCoverage);
  viewer.setOutline(S.selectedId ? cov.polys[S.selectedId] : null);
  renderStats();
  renderCamList();
  updateSteps();
  tests.check();
  if (viewer.walk.on) updateWalkHud(S.walkPos);
}

function refreshCameras() {
  viewer.setCameras(S.cameras, getModel, S.selectedId, catColor);
  const cam = S.cameras.find((c) => c.id === S.selectedId);
  viewer.setPreview($('#chkPreview').checked && !!cam && mainView === '3d', cam, cam && getModel(cam.modelId));
  viewer.setPreviewPhoto(cam?.photo || null);
  viewer.setMarker('cabinet', cabinetEff, '#7c3aed', t('NVR / Kabin'));
}

// ------------------------------------------------------------------ saha kuralları ve altyapı
/** Girişlerde yüz tanımlama (≥250 px/m) sağlanıyor mu: giriş çevresindeki 1 m'lik alanın en az yarısı. */
function evalEntrances() {
  site.entrances = model ? evalEntranceFaces(listEntrances(model, S.analysis.entrances), grid, S.cameras, effModel, segs, decisionFocal) : [];
  renderEntranceList();
}

function renderEntranceList() {
  const box = $('#entranceList');
  if (!box) return;
  box.innerHTML = '';
  if (!site.entrances.length) { box.append(h('div', {}, 'Giriş yok. Dış kapılar oda çiziminden otomatik gelir; AutoCAD planında "Giriş ekle" ile işaretleyin.')); return; }
  site.entrances.forEach((e, k) => {
    const manualIdx = e.auto ? -1 : S.analysis.entrances.findIndex((m) => m.x === e.x && m.y === e.y);
    const state = e.ok ? 'yüz tanımlanıyor' : e.noDir ? 'içeri giriş yönü belirtilmedi' : e.turned ? 'kamera yüzü karşıdan görmüyor' : e.steep ? 'kamera çok yukarıdan bakıyor (dikey açı >30°)' : 'yüz tanımlanmıyor';
    box.append(h('div', { class: 'ent-item' },
      h('span', { class: e.ok ? 'ent-ok' : 'ent-bad' }, `${e.ok ? '✓' : '!'} ${e.name} ${k + 1}: ${state} (%${fmt(e.pct, 0)})`),
      h('span', {},
        manualIdx >= 0 ? h('button', { title: 'Giriş yönünü ayarla', onclick: () => {
          setMainView('3d'); setTool('entrance');
          entrancePending = { x: e.x, y: e.y, idx: manualIdx };
          $('#hint').textContent = t('Şimdi içeri giren kişinin yürüyeceği yöne tıklayın (Esc: vazgeç)');
        } }, '🧭') : null,
        e.ok || e.noDir ? null : h('button', { title: 'Bu giriş için yüz kamerası öner', onclick: () => suggestEntranceCam(k) }, '✨'),
        manualIdx >= 0 ? h('button', { title: 'Kaldır', onclick: () => { S.analysis.entrances.splice(manualIdx, 1); recompute(); } }, '✕') : h('span', { class: 'muted small' }, 'kapı'))));
  });
}

function setSiteMarks() {
  viewer.setSiteMarks(site.entrances.map((e, k) => ({ ...e, name: `${t(e.name)} ${k + 1}` })), site.privacy?.zones || [], site.plates);
}

function renderPlateList() {
  const box = $('#plateList');
  if (!box) return;
  box.innerHTML = '';
  if (!site.plates.length) { box.append(h('div', {}, 'Plaka noktası yok. Otopark / bariyer girişinde aracın plakasının duracağı yere tıklayın, sonra aracın gidiş yönüne ikinci kez tıklayın.')); return; }
  site.plates.forEach((p, k) => {
    const b = p.best;
    const info = p.ok ? `${camName(b.camId)} okuyor: ${Math.round(b.px)} px, yatay ${Math.round(b.hAng)}°, dikey ${Math.round(b.vAng)}°` : (b ? `En iyi ${camName(b.camId)}: ${b.why.join(', ')}` : 'Kamera yok');
    box.append(h('div', { class: 'ent-item' },
      h('span', { class: p.ok ? 'ent-ok' : 'ent-bad' }, `${p.ok ? '✓' : '!'} ${p.name}: ${info}`),
      h('span', {},
        p.ok ? null : h('button', { title: 'Bu plaka için kamera öner', onclick: () => suggestPlateCam(k) }, '✨'),
        h('button', { title: 'Kaldır', onclick: () => { S.analysis.plates.splice(k, 1); recompute(); } }, '✕'))));
  });
}

/** Okunamayan plaka noktası için en ucuz uygun kamerayı ekler. */
function renderRackList() {
  const box = $('#rackList');
  if (!box) return;
  box.innerHTML = '';
  const rs = S.analysis.racks || [];
  if (!rs.length) { box.append(h('div', {}, 'Raf yok. Depo raflarını, istif alanlarını ve büyük makineleri buraya çizin: görüşü keser, kapsama alanından düşülür. AutoCAD planında raf katmanını "Duvar / engel" yapmak da yeterlidir.')); return; }
  const wh = model ? wallHeight(model) : 99;
  rs.forEach((r, k) => {
    const L = Math.hypot(r.x2 - r.x1, r.y2 - r.y1);
    box.append(h('div', { class: 'ent-item' },
      h('span', {}, `R${k + 1}: ${fmt(L, 1)} × ${fmt(r.w, 1)} m, ${fmt(Math.min(r.h, wh), 1)} m`),
      h('button', { title: 'Kaldır', onclick: () => { S.analysis.racks.splice(k, 1); rebuildModel(); } }, '✕')));
  });
}

function suggestPlateCam(k, quiet = false) {
  const p = S.analysis.plates[k];
  if (!p) return null;
  const so = autoSiteOpts(3.5);
  // plaka dışarıdaysa dış mekân (IP67, IR'li) modeller; içerideyse hepsi
  const outside = maskAt(p.x, p.y) !== 1;
  let models = getCatalog().filter((m) => m.hfov < 359.9 && !m.wifi && (!outside || m.category === 'dis'));
  if (!models.length) models = getCatalog().filter((m) => m.hfov < 359.9 && !m.wifi);
  const cam = solvePlate(p, models.map((m) => (S.analysis.night ? nightModel(m) : m)), segs, {
    mountH: 3.5, night: S.analysis.night,
    okAt: (x, y) => maskAt(x, y) !== 2,
    cost: (m, x, y) => (+m.price || 3000) + (so.cableLen ? so.cablePrice * so.cableLen(x, y) : 0),
  });
  if (!cam) { if (!quiet) toast(`${p.name}: uygun konum bulunamadı (yer, açı ya da çözünürlük yetmiyor).`, 'warn', 6000); return null; }
  const c = { id: uid('cam'), name: uniqueName('LPR'), ...cam, auto: true };
  S.cameras.push(c);
  S.selectedId = c.id;
  if (maskAt(c.x, c.y) !== 1 && !S.analysis.outdoor) { S.analysis.outdoor = 6; $('#chkOutdoor').checked = true; $('#outdoorRow').hidden = false; rebuildGrid(); }
  if (!quiet) { refreshCameras(); recompute(); renderCamForm(); toast(`${c.name} eklendi (${getModel(c.modelId).name}) — ${p.name} plakasını okuyor.`, 'ok', 5000); }
  return c;
}

/** Giriş için yüz kamerası konumu (baş hizasına yakın montaj, girişe karşıdan bakar). */
function entranceCamFor(e) {
  const so = autoSiteOpts(ENTRY_H);
  const models = getCatalog().filter((m) => m.hfov < 359.9 && m.category !== 'dis');
  const mh = Math.min(ENTRY_H, wallHeight() - 0.2);
  return solveEntrance(e, (models.length ? models : getCatalog()).map((m) => (S.analysis.night ? nightModel(m) : m)), segs, decisionFocal, {
    mountH: +mh.toFixed(2), veto: seesPrivate,
    okAt: (x, y) => maskAt(x, y) === 1 && !(site.privacy?.any && so.exclude && so.exclude(x, y)),
    cost: (m, x, y) => (+m.price || 3000) + (so.cableLen && !m.wifi ? so.cablePrice * so.cableLen(x, y) : 0),
  });
}

function suggestEntranceCam(k, quiet = false) {
  const e = site.entrances[k];
  if (!e) return null;
  const cam = entranceCamFor(e);
  if (!cam) { if (!quiet) toast(`${t(e.name)} ${k + 1}: uygun konum bulunamadı (girişin önünde yeterli boş alan yok).`, 'warn', 6000); return null; }
  const c = { id: uid('cam'), name: uniqueName('G'), ...cam, auto: true };
  S.cameras.push(c);
  S.selectedId = c.id;
  if (!quiet) { refreshCameras(); recompute(); renderCamForm(); toast(`${c.name} eklendi (${getModel(c.modelId).name}, ${c.height} m) — girişte yüz tanımlıyor.`, 'ok', 5000); }
  return c;
}

const infraSoon = debounce(() => updateInfra(), 350);

function cabinetFor(cams, Rx = R, mx = model) {
  if (!S.report.cabinetAuto && S.report.cabinet) return S.report.cabinet;
  const R = Rx;
  const c = autoCabinet(R, cams);
  if (c) return c;
  if (S.report.cabinet) return S.report.cabinet;
  // kablolu kamera yoksa: plan merkezine en yakın duvar dibi
  const b = mx.bounds, cx = (b.minx + b.maxx) / 2, cy = (b.miny + b.maxy) / 2;
  let best = null;
  for (let i = 0; i < R.type.length; i++) {
    if (R.type[i] !== 1 || !R.nearWall[i]) continue;
    const x = R.x0 + ((i % R.W) + 0.5) * R.cell, y = R.top - (((i / R.W) | 0) + 0.5) * R.cell;
    const d = Math.hypot(x - cx, y - cy);
    if (!best || d < best.d) best = { x, y, d };
  }
  return best ? { x: +best.x.toFixed(2), y: +best.y.toFixed(2) } : { x: cx, y: cy };
}

function camsForRouting() { return S.cameras.map((c) => ({ ...c, wifi: !!getModel(c.modelId).wifi })); }

/** Kablo güzergâhı, ara switch, NVR/disk/PoE/UPS boyutlandırma; ardından denetim ve teklif.
 *  Çok katlı binada: kabin bir kattadır; diğer katların kabloları aynı x,y'deki dikey hatta (şaft) iner/çıkar. */
let building = null; // { floors: [ctx], allCams, combined, remoteAll, riser }
function updateInfra() {
  const others = otherFloorCtxs();
  if (!model) R = null;
  if (!R && !others.some((c) => c.cams.length)) { cabling = null; remoteSw = []; sys = null; building = null; viewer.setCables(null); renderInfra(); renderAudit(); renderBom(); return; }
  // kabin katı: kullanıcının seçtiği, yoksa planı olan ilk kat
  const hasPlan = (id) => (id === S.floorId ? !!R : others.some((c) => c.floor.id === id));
  const cabFloorId = hasPlan(S.report.cabinetFloorId) ? S.report.cabinetFloorId : (S.floors.find((f) => hasPlan(f.id)) || S.floors[0]).id;
  const cabCtx = cabFloorId === S.floorId ? null : others.find((c) => c.floor.id === cabFloorId);
  const cams = camsForRouting();
  const anyCams = S.cameras.length || others.some((c) => c.cams.length);
  if (cabCtx) cabinetEff = anyCams || S.report.cabinet ? cabinetFor(cabCtx.cams.map((c) => ({ ...c, wifi: !!getModel(c.modelId).wifi })), cabCtx.R, cabCtx.model) : null;
  else cabinetEff = anyCams || S.report.cabinet ? cabinetFor(cams) : null;
  const elevCab = floorElev(cabFloorId);
  const routeFor = (Rx, cs, m, fid) => {
    if (!cabinetEff || !Rx || !cs.some((c) => !c.wifi)) return { cb: null, rsw: [] };
    const onCab = fid === cabFloorId;
    const ceil = wallHeight(m);
    const cb = routeCables(Rx, cs, cabinetEff, { ceilH: ceil, cabinetH: onCab ? 1.0 : ceil, extra: onCab ? 0 : Math.abs(floorElev(fid) - elevCab) + 1 });
    return { cb, rsw: suggestSwitches(Rx, cb) };
  };
  ({ cb: cabling, rsw: remoteSw } = routeFor(R, cams, model, S.floorId));
  for (const c of others) { const r = routeFor(c.R, c.cams.map((x) => ({ ...x, wifi: !!getModel(x.modelId).wifi })), c.model, c.floor.id); c.cabling = r.cb; c.remoteSw = r.rsw; }
  const allCams = [...S.cameras, ...others.flatMap((c) => c.cams)];
  sys = sizeSystem(allCams, getModel, S.report);
  // bina toplamı: tüm katların hatları + dikey şaft
  const multi = S.floors.length > 1;
  const elevs = S.floors.map((f) => floorElev(f.id));
  const riserLen = multi ? Math.max(...elevs) - Math.min(...elevs) : 0;
  const parts = [cabling, ...others.map((c) => c.cabling)].filter(Boolean);
  const combined = parts.length ? {
    routes: parts.flatMap((p) => p.routes), trayLen: parts.reduce((a, p) => a + p.trayLen, 0) + riserLen,
    holes: parts.reduce((a, p) => a + p.holes, 0) + (multi ? S.floors.length - 1 : 0),
  } : null;
  const remoteAll = [...remoteSw, ...others.flatMap((c) => c.remoteSw || [])];
  building = { others, allCams, combined, remoteAll, riserLen, cabFloorId };
  viewer.setCables(cabling, wallHeight(), S.cameras, cabFloorId === S.floorId ? cabinetEff : null, remoteSw);
  viewer.setCablesVisible(S.report.showCables);
  viewer.setMarker('cabinet', cabFloorId === S.floorId ? cabinetEff : null, '#7c3aed', t('NVR / Kabin'));
  if (cabFloorId !== S.floorId && cabinetEff) viewer.setMarker('riser', null);
  if (viewer.buildingOn) showBuilding(true);
  renderInfra(); renderAudit(); renderBom(); renderFloorBar();
}

// ------------------------------------------------------------------ katlar
const floorCache = new Map();
function floorElev(id) { let e = 0; for (const f of S.floors) { if (f.id === id) return e; e += +f.h || 3; } return e; }
function floorName(id = S.floorId) { return S.floors.find((f) => f.id === id)?.name || ''; }
function activeFloorData() {
  return { source: S.source, dxf: S.dxf, rooms: roomsEd.getState(), photo: photoEd.getState(), cameras: S.cameras, entrances: S.analysis.entrances || [], plates: S.analysis.plates || [], racks: S.analysis.racks || [], furniture: S.analysis.furniture || [], stairs: S.analysis.stairs || [], zones: S.analysis.zones || [], smart: S.analysis.smart || [], walkPos: S.walkPos };
}

/** Etkin olmayan bir katın modeli, ızgarası ve kapsaması (önbellekli). */
function floorCtx(f) {
  const d = S.floorStore[f.id];
  if (!d || !d.source) return null;
  const key = JSON.stringify([S.analysis.requiredPpm, S.analysis.night, S.analysis.privacy, S.analysis.bedrooms, S.analysis.closeGap, S.analysis.outdoor, S.analysis.cell, S.analysis.targetH, d.cameras.length, d.racks, d.furniture, d.stairs, d.zones, S.floors.map((q) => q.h), S.floors.map((q) => (q.id === S.floorId ? S.analysis : S.floorStore[q.id])?.stairs)]);
  const hit = floorCache.get(f.id);
  if (hit && hit.key === key) return hit;
  let m;
  try { m = d.source === 'dxf' && d.dxf ? buildDxfModel(d.dxf) : d.source === 'rooms' ? roomsToModel(d.rooms) : d.source === 'photo' ? photoToModel(d.photo) : null; } catch { m = null; }
  if (!m) return null;
  m = dressModel(m, d, f.id);
  const { grid: g, privacy, R: Rx } = makeGrid(m);
  const sg = viewSegs(m);
  const cv = computeCoverage(g, sg, d.cameras, effModel, { targetH: S.analysis.targetH, requiredPpm: S.analysis.requiredPpm, exclude: privacy?.any ? privacy.mask : null });
  const ents = evalEntranceFaces(listEntrances(m, d.entrances || []), g, d.cameras, effModel, sg, decisionFocal);
  const plates = evalPlates(d.plates || [], d.cameras, effModel, sg, { night: S.analysis.night });
  const ctx = { key, floor: f, model: m, grid: g, segs: sg, R: Rx, privacy, cov: cv, cams: d.cameras, entrances: ents, plates };
  floorCache.set(f.id, ctx);
  return ctx;
}
function otherFloorCtxs() { return S.floors.filter((f) => f.id !== S.floorId).map(floorCtx).filter(Boolean); }

function emptyFloorData() { return { source: null, dxf: null, rooms: null, photo: null, cameras: [], entrances: [], plates: [], racks: [], furniture: [], stairs: [], zones: [], smart: [], walkPos: null }; }

let loading = 0; // proje ya da kat değişirken telefonlara yarım bilgi gönderilmesin
async function switchFloor(id) { loading++; try { return await switchFloor0(id); } finally { loading--; } }
async function switchFloor0(id) {
  if (id === S.floorId || !S.floors.some((f) => f.id === id)) return;
  if (viewer.walk.on) exitWalk();
  S.floorStore[S.floorId] = activeFloorData();
  const d = S.floorStore[id] || emptyFloorData();
  delete S.floorStore[id];
  S.floorId = id;
  S.source = d.source; S.dxf = d.dxf; S.cameras = d.cameras || []; S.walkPos = d.walkPos || null; S.selectedId = null;
  S.analysis.entrances = d.entrances || []; S.analysis.plates = d.plates || []; S.analysis.racks = d.racks || [];
  for (const k of ['furniture', 'stairs', 'zones', 'smart']) S.analysis[k] = d[k] || [];
  smart.stop(true); smart.sel = null;
  selObj = null;
  roomsEd.setState(d.rooms);
  await photoEd.setState(d.photo || null);
  floorCache.clear();
  renderDxfPanel();
  $$('.src-cards button').forEach((b) => b.classList.toggle('active', b.dataset.src === S.source));
  $$('.src-panel').forEach((p) => (p.hidden = true));
  if (S.source) showSourcePanel(S.source, false); else $('.src-cards').classList.remove('compact');
  setMainView('3d');
  if (!rebuildModel({ fit: true })) { cov = null; cabling = null; updateInfra(); }
  refreshCameras(); renderCamForm(); renderFloorBar();
  toast(`${floorName()} açıldı.`, 'ok');
}

async function addFloor() {
  const n = S.floors.length;
  const r = await ask({
    title: 'Kat ekle',
    fields: [
      { key: 'name', label: 'Kat adı', value: n === 1 ? '1. kat' : `${n}. kat` },
      { key: 'h', label: 'Kat yüksekliği (döşemeden döşemeye, m)', type: 'number', step: 0.1, value: S.floors[n - 1]?.h || 3 },
      { key: 'copy', label: 'Bulunduğum katın planını kopyala (kameralar hariç)', type: 'checkbox', value: !!model },
    ],
  });
  if (!r) return;
  const id = uid('f');
  S.floors.push({ id, name: r.name || `${n}. kat`, h: clamp(+r.h || 3, 2, 12) });
  const cur = activeFloorData();
  S.floorStore[id] = r.copy && cur.source ? { ...JSON.parse(JSON.stringify({ ...cur, cameras: [], entrances: [], plates: [], furniture: [], stairs: [], zones: [], smart: [], walkPos: null })), dxf: cur.dxf ? { ...cur.dxf, modes: { ...cur.dxf.modes } } : null } : emptyFloorData();
  await switchFloor(id);
  if (!S.source) { setTab('plan'); toast('Yeni katın planını ekleyin: AutoCAD dosyası ya da oda çizimi.', 'ok', 5000); }
}

async function deleteFloor() {
  if (S.floors.length < 2) return;
  if (!(await confirmBox('Katı sil', `"${floorName()}" ve kameraları silinsin mi?`, 'Sil'))) return;
  const id = S.floorId;
  const next = S.floors.find((f) => f.id !== id).id;
  S.floorStore[id] = null;
  await switchFloor(next);
  S.floors = S.floors.filter((f) => f.id !== id);
  delete S.floorStore[id];
  if (S.report.cabinetFloorId === id) S.report.cabinetFloorId = null;
  floorCache.clear(); updateInfra();
}

function renderFloorBar() {
  const sel = $('#floorSel');
  if (!sel) return;
  sel.innerHTML = '';
  for (const f of S.floors) sel.append(h('option', { value: f.id, selected: f.id === S.floorId }, f.name));
  $('#floorDel').hidden = S.floors.length < 2;
  $('#btnBuilding').hidden = S.floors.length < 2;
  $('#btnBuilding').classList.toggle('on', !!viewer.buildingOn);
  const cf = $('#cabFloor');
  if (cf) {
    cf.innerHTML = '';
    for (const f of S.floors) cf.append(h('option', { value: f.id, selected: f.id === (building?.cabFloorId || S.floors[0].id) }, f.name));
    cf.closest('label').hidden = S.floors.length < 2;
  }
}

/** Tüm bina görünümü: katlar üst üste, kapsama haritaları, kameralar ve dikey kablo şaftı. */
function showBuilding(on) {
  if (!on) { viewer.setBuilding(null); renderFloorBar(); return; }
  const list = S.floors.map((f) => {
    if (f.id === S.floorId) return model ? { name: f.name, elev: floorElev(f.id), walls: model.walls, bounds: model.bounds, cams: S.cameras, cov: cov && { canvas: cov.canvas, grid }, active: true } : null;
    const c = floorCtx(f);
    return c ? { name: f.name, elev: floorElev(f.id), walls: c.model.walls, bounds: c.model.bounds, cams: c.cams, cov: { canvas: c.cov.canvas, grid: c.grid }, active: false } : { name: f.name, elev: floorElev(f.id), walls: [], bounds: null, cams: [], empty: true };
  }).filter(Boolean);
  const top = Math.max(...S.floors.map((f) => floorElev(f.id) + (+f.h || 3)));
  viewer.setBuilding(list, cabinetEff ? { x: cabinetEff.x, y: cabinetEff.y, top } : null);
  renderFloorBar();
}

/** Izgarada bir noktanın türü: 0 dış, 1 iç, 2 duvar, 3 izlenen dış çevre. */
function maskAt(x, y) {
  if (!grid) return 1;
  const gx = Math.floor((x - grid.x0) / grid.cell), gy = Math.floor((grid.y0 + grid.H * grid.cell - y) / grid.cell);
  if (gx < 0 || gy < 0 || gx >= grid.W || gy >= grid.H) return 0;
  return grid.mask[gy * grid.W + gx];
}

function wallHeight(m = model) { return m?.walls?.length ? Math.max(...m.walls.slice(0, 500).map((w) => (w.z || 0) + (w.h || 3))) : 3; }

// ------------------------------------------------------------------ katlar üst üste, çatı, bahçe
function updateContext() {
  if (!model) { viewer.setContext([], { garden: false }); return; }
  const e0 = floorElev(S.floorId);
  const list = S.floors.map((f) => {
    const act = f.id === S.floorId, m = act ? model : floorCtx(f)?.model;
    return m ? { dz: floorElev(f.id) - e0, H: +f.h || 3, model: m, furniture: act ? S.analysis.furniture : S.floorStore[f.id].furniture, wallH: wallHeight(m), active: act } : null;
  }).filter(Boolean);
  const b = { minx: Infinity, miny: Infinity, maxx: -Infinity, maxy: -Infinity }, g0 = list[0].model;
  for (const l of list) for (const p of l.model.outline?.outer || []) for (const [x, y] of p) { b.minx = Math.min(b.minx, x); b.miny = Math.min(b.miny, y); b.maxx = Math.max(b.maxx, x); b.maxy = Math.max(b.maxy, y); }
  const ext = (g0.doors || []).filter((d) => d.exterior && !d.garage).map((d) => ({ x: (d.x1 + d.x2) / 2, y: (d.y1 + d.y2) / 2, dir: d.dir, w: Math.hypot(d.x2 - d.x1, d.y2 - d.y1) }));
  // ana giriş: koridora / hole en yakın dış kapı, yoksa en geniş olan
  const hall = (g0.labels || []).find((l) => roomKind(l.text) === 'koridor');
  ext.sort((p, q) => (hall ? Math.hypot(p.x - hall.x, p.y - hall.y) - Math.hypot(q.x - hall.x, q.y - hall.y) : q.w - p.w));
  viewer.setContext(list, { industrial: isIndustrial(g0), bounds: Number.isFinite(b.minx) ? b : null, entry: ext[0] });
}
const contextSoon = debounce(updateContext, 120);

function toggleReal(on = !viewer.real) {
  if (!model) return;
  if (viewer.buildingOn) showBuilding(false);
  if (on) { updateContext(); if (tool !== 'orbit') setTool('orbit'); }
  if (on) smart.stop(true);
  viewer.setReal(on); smart.draw(); $('#btnReal').classList.toggle('active', on);
  if (on) viewer.viewStreet(floorElev(S.floorId)); else viewer.view('3d');
  $('#legend').hidden = on || !model;
}

// ------------------------------------------------------------------ eşya, merdiven, özel bölge
let selObj = null, furnType = null, furnCat = FURN_CATS[0], zonePending = null, stairShape = 'U';
const objList = (k) => S.analysis[{ furn: 'furniture', stair: 'stairs' }[k]];
const objById = (o) => (o ? objList(o.kind)?.find((q) => q.id === o.id) : null);

/** Duvara dayalı eşyayı en yakın duvarın önüne oturtur ve odaya döndürür. */
function snapFurn(it, reach = 0.7) {
  if (!ITEMS[it.type].wall || !model) return it;
  let best = null;
  const lines = model.walls.filter((w) => !w.rack && w.kind !== 'lintel');
  for (const w of lines) {
    const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (L < 0.3) continue;
    const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, q = clamp((it.x - w.x1) * ux + (it.y - w.y1) * uy, 0, L), side = Math.sign((it.x - w.x1) * -uy + (it.y - w.y1) * ux) || 1;
    const d = Math.hypot(it.x - w.x1 - ux * q, it.y - w.y1 - uy * q); if (d > reach + it.d / 2 || (best && d >= best.d)) continue;
    const nx = -uy * side, ny = ux * side, off = (w.t || 0.1) / 2 + it.d / 2 + 0.012;
    best = { d, x: w.x1 + ux * q + nx * off, y: w.y1 + uy * q + ny * off, rot: Math.round((Math.atan2(ny, nx) / DEG - 90 + 720) % 360) };
  }
  if (best) { it.x = +best.x.toFixed(3); it.y = +best.y.toFixed(3); it.rot = best.rot; }
  return it;
}

function drawFurn() { viewer.setFurniture(S.analysis.furniture, selObj?.kind === 'furn' ? selObj.id : null); }
function objChanged(kind) {
  if (kind === 'stair') { rebuildModel(); return; }
  const tall = S.analysis.furniture.some((it) => furnTall(it) > 1);
  if (tall || model?.tall?.length) rebuildModel(); else drawFurn();
}
function selectObj(o) { selObj = o; if (smart.sel) { smart.sel = null; smart.draw(); } drawFurn(); renderObjForm(); if (o) setTab('items', false); }

viewer.on('objpick', (o) => { if (tool !== 'orbit') return; if (o.kind === 'dev') { onDevPick?.(o.id); return; } if (S.selectedId) selectCam(null); selectObj(o); });
viewer.on('objdrag', (o, d) => {
  if (o.kind === 'dev') { onDevDrag?.(o.id, d); return; }
  const it = objById(o); if (!it) return;
  o.x0 ??= it.x; o.y0 ??= it.y;
  it.x = +(o.x0 + d.dx).toFixed(3); it.y = +(o.y0 + d.dy).toFixed(3);
  if (o.kind === 'furn') { snapFurn(it, 0.18); drawFurn(); }
});
viewer.on('objdragend', (o) => { if (o.kind === 'dev') { onDevDrag?.(o.id, null); return; } objChanged(o.kind); renderObjForm(); });
const onDevPick = (id) => smart.pick(id), onDevDrag = (id, d) => smart.drag(id, d);

function rotateObj(deg) { const it = objById(selObj); if (!it) return; it.rot = ((((+it.rot || 0) + (selObj.kind === 'stair' ? Math.sign(deg) * 90 : deg)) % 360) + 360) % 360; objChanged(selObj.kind); renderObjForm(); }
function deleteObj() { if (!selObj) return; const k = { furn: 'furniture', stair: 'stairs' }[selObj.kind]; S.analysis[k] = S.analysis[k].filter((q) => q.id !== selObj.id); const kind = selObj.kind; selObj = null; objChanged(kind); renderObjForm(); }

function renderObjForm() {
  const box = $('#objForm'); if (!box) return; box.innerHTML = '';
  const it = objById(selObj); if (!it) return;
  const st = selObj.kind === 'stair', num = (k, label, step = 0.05, min = 0.2) => { const n = h('input', { type: 'number', step, min, value: it[k] }); n.onchange = () => { it[k] = Math.max(min, parseFloat(n.value) || it[k]); objChanged(selObj.kind); }; return h('label', { class: 'inline' }, label, n); };
  const sp = st ? stairSpec(it, S.floors.find((f) => f.id === S.floorId).h) : null;
  const col = h('input', { type: 'color', value: it.color || '#8a97a3' }); col.oninput = () => { it.color = col.value; drawFurn(); };
  const shape = h('select', {}, h('option', { value: 'U', selected: it.shape === 'U' }, 'U (dönüşlü)'), h('option', { value: 'duz', selected: it.shape === 'duz' }, 'Düz')); shape.onchange = () => { it.shape = shape.value; objChanged('stair'); renderObjForm(); };
  box.append(h('div', { class: 'box' }, h('b', {}, st ? 'Merdiven' : ITEMS[it.type].name),
    st ? h('div', { class: 'muted small' }, `${sp.n} basamak · rıht ${fmt(sp.rise * 100, 1)} cm · basamak ${fmt(sp.run * 100, 0)} cm · kapladığı yer ${fmt(sp.W, 2)} × ${fmt(sp.D, 2)} m`) : null,
    st ? h('div', { class: 'grid2' }, h('label', { class: 'inline' }, 'Biçim', shape), num('width', 'Kol genişliği (m)', 0.05, 0.7)) : h('div', { class: 'grid3' }, num('w', 'En (m)'), num('d', 'Derinlik (m)'), num('h', 'Yükseklik (m)')),
    h('div', { class: 'row wrap' }, h('button', { onclick: () => rotateObj(st ? 90 : 90) }, '⟲ 90° çevir'), st ? null : h('button', { onclick: () => rotateObj(15) }, '15°'),
      st ? null : h('label', { class: 'inline' }, 'Renk', col), st ? null : h('button', { onclick: () => { const c = { ...it, id: uid('es'), x: it.x + 0.5, y: it.y + 0.3 }; S.analysis.furniture.push(c); selectObj({ kind: 'furn', id: c.id }); objChanged('furn'); } }, 'Kopyala'), h('button', { class: 'danger', onclick: deleteObj }, 'Sil')),
    h('div', { class: 'hint' }, 'Taşımak için 3B görünümde sürükleyin. R: çevir · Del: sil')));
}

function renderItemsPanel() {
  const chips = $('#furnCats'); if (!chips) return; chips.innerHTML = '';
  for (const c of FURN_CATS) chips.append(h('button', { class: c === furnCat ? 'on' : '', onclick: () => { furnCat = c; renderItemsPanel(); } }, c));
  const g = $('#furnGrid'); g.innerHTML = '';
  for (const [k, it] of Object.entries(ITEMS)) {
    if (it.cat !== furnCat) continue;
    g.append(h('button', { class: k === furnType && tool === 'furn' ? 'sel' : '', title: `${fmt(it.w, 2)} × ${fmt(it.d, 2)} × ${fmt(it.h, 2)} m`, onclick: () => { if (!model) { toast('Önce planı ekleyin.', 'warn'); return; } furnType = k; setMainView('3d'); if (viewer.real) toggleReal(false); setTool('furn'); renderItemsPanel(); } }, h('img', { src: viewer.thumb(k) }), it.name));
  }
  renderObjForm(); renderZoneList();
}

/** Odaları bulup adına / büyüklüğüne göre döşer. */
function autoFurnish() {
  if (!model) { toast('Önce planı ekleyin.', 'warn'); return; }
  const doors = model.doors || [], ops = [...doors.map((d) => ({ ...d, window: false })), ...(model.glass || []).map((d) => ({ ...d, window: true }))];
  const rooms = planRooms(doors);
  const kinds = guessKinds(rooms), avoid = [...(model.holes || []), ...(model.stairs || []).map((q) => stairPoly(q, q.H))], inset = model.areas && !roomsEd.state.inner?.length ? 0.1 : 0.02;
  const out = [];
  for (const q of rooms) { const k = kinds.get(q); if (k) out.push(...furnishRoom(q, k, ops, { inset, avoid })); }
  S.analysis.furniture = [...S.analysis.furniture.filter((it) => !it.auto), ...out.map((it) => ({ ...it, id: uid('es'), auto: true }))];
  selObj = null; rebuildModel(); renderItemsPanel();
  toast(out.length ? `${rooms.length} oda döşendi (${out.length} eşya).` : 'Eşya konacak uygun oda bulunamadı.', out.length ? 'ok' : 'warn');
}

/** Planın odaları: {name, poly}. */
function planRooms(doors = model.doors || []) {
  if (model.areas && !roomsEd.state.inner?.length) return model.rooms.map((q, i) => ({ name: (model.labels || []).find((l) => l.room === q.id)?.text || q.name, poly: model.areas[i] }));
  return regionRooms(doors);
}

/** En yakın duvar yüzü (akıllı ev cihazları için). */
function snapWall(x, y, reach = 1.2) {
  let best = null; const ops = [...(model.doors || []), ...(model.glass || [])];
  for (const w of model.walls) {
    const L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (w.rack || w.kind || L < 0.15) continue;
    const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, q = clamp((x - w.x1) * ux + (y - w.y1) * uy, Math.min(0.05, L / 2), Math.max(L - 0.05, L / 2)), side = Math.sign((x - w.x1) * -uy + (y - w.y1) * ux) || 1, px = w.x1 + ux * q, py = w.y1 + uy * q;
    const d = Math.hypot(x - px, y - py); if (d > reach || (best && d >= best.d)) continue;
    if (ops.some((o) => { const l = Math.hypot(o.x2 - o.x1, o.y2 - o.y1), dx = (o.x2 - o.x1) / l, dy = (o.y2 - o.y1) / l, a = (px - o.x1) * dx + (py - o.y1) * dy; return a > 0 && a < l && Math.abs((px - o.x1) * -dy + (py - o.y1) * dx) < 0.1; })) continue;
    const nx = -uy * side, ny = ux * side, off = (w.t || 0.1) / 2 + 0.01;
    best = { d, x: px + nx * off, y: py + ny * off, rot: Math.round((Math.atan2(ny, nx) / DEG + 360) % 360) };
  }
  return best;
}

/** Kapılar kapalı sayılarak birbirinden ayrı odalar (ızgaradan). */
function regionRooms(doors) {
  const seen = new Uint8Array(grid.mask.length), out = [], c2 = grid.cell ** 2, shut = doorCells(grid, [...doors, ...(model.closers || [])]);
  const ok = (k) => k >= 0 && k < seen.length && !seen[k] && grid.mask[k] === 1 && !shut.has(k);
  for (let i = 0; i < grid.mask.length; i++) {
    if (!ok(i)) continue;
    const cells = [i]; seen[i] = 1;
    for (let q = 0; q < cells.length; q++) { const c = cells[q], cx = c % grid.W; for (const k of [cx ? c - 1 : -1, cx < grid.W - 1 ? c + 1 : -1, c - grid.W, c + grid.W]) if (ok(k)) { seen[k] = 1; cells.push(k); } }
    if (cells.length * c2 < 1.3) continue;
    const m = new Uint8Array(grid.mask.length); for (const k of cells) m[k] = 1;
    const poly = traceOutline({ ...grid, mask: m }, 1).outer[0]; if (!poly) continue;
    const lb = (model.labels || []).find((l) => { const gx = Math.floor((l.x - grid.x0) / grid.cell), gy = Math.floor((grid.y0 + grid.H * grid.cell - l.y) / grid.cell); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (m[(gy + a) * grid.W + gx + b]) return true; return false; });
    out.push({ name: lb?.text, poly });
  }
  return out;
}

// ------------------------------------------------------------------ akıllı ev
let companyPrices = null; // bu bilgisayarda saklanan şirket fiyat listesi
const withCompanyPrices = (q) => { if (companyPrices) { q.cat = { ...companyPrices.cat, ...q.cat }; q.install ??= companyPrices.install ?? null; } return q; };
const smart = new SmartHome({
  S: () => S, model: () => model, viewer, segs: () => segs, tool: () => tool, floorElev, snapWall, wallH: () => wallHeight(),
  rooms: () => planRooms(), camModel: (id) => (viewer.night ? nightModel(getModel(id)) : getModel(id)), inset: () => (model.areas && !roomsEd.state.inner?.length ? 0.1 : 0),
  fullSegs: (id) => { const m = id === S.floorId ? model : floorCtx(S.floors.find((f) => f.id === id))?.model; return m ? wallsToSegs(m.walls.filter((w) => !w.kind && !w.rack)) : new Float64Array(0); },
  lowSegs: () => S.analysis.furniture.filter((it) => !ITEMS[it.type]?.flat).flatMap((it) => furnPoly(it, 0).flatMap((p, i, a) => [p[0], p[1], ...a[(i + 1) % a.length]])),
  openTab: () => { if (S.selectedId) selectCam(null); selObj = null; drawFurn(); setTab('smart', false); }, startPlace: () => { setMainView('3d'); if (viewer.real) toggleReal(false); setTool('dev'); },
  savePref: (k, v) => { companyPrices = JSON.parse(JSON.stringify(v)); call('set_pref', k, v); }, changed: () => { updateSteps(); renderBom(); renderAudit(); },
  realOff: () => toggleReal(false), beforeSim: () => { if (viewer.walk.on) exitWalk(); if (viewer.buildingOn) showBuilding(false); setMainView('3d'); setTool('orbit'); selectCam(null); selObj = null; drawFurn(); viewer.setMarksVisible(false); $('#legend').hidden = true; },
  simView: () => viewer.view('sim'), afterSim: () => { viewer.setMarksVisible(true); $('#legend').hidden = mainView !== '3d' || !model; },
});
const phone = smart.phone = new Phone({
  smart, viewer, devs: () => S.analysis.smart || [], rooms: () => smart.rooms(), cams: () => S.cameras, shot: (c, w) => viewer.cameraShot(c, effModel(c.modelId), w),
  begin: () => { if (viewer.real) toggleReal(false); smart.a.beforeSim(); viewer.shift = 165; viewer.resize(); viewer.view('sim'); }, end: () => { viewer.shift = 0; viewer.resize(); viewer.setNight(!!S.analysis.night); smart.a.afterSim(); smart.render(); },
  clock: () => new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
});
const tests = new FieldTests({
  S: () => S, model: () => model, viewer, segs: () => segs, cov: () => cov, grid: () => grid, getModel, camModel: (id) => effModel(id), rooms: () => smart.rooms(), lowSegs: () => smart.a.lowSegs(),
  modelStamp: () => (model ? [model.walls.length, (model.doors || []).length, model.walls.reduce((q, w) => q + w.x1 * 3 + w.y1 * 5 + w.x2 * 7 + w.y2 * 11, 0).toFixed(2)] : null),
  isOut: (x, y) => { const v = maskAt(x, y); return v === 0 || v === 3; },
  exclude: () => (site.privacy?.any ? site.privacy.mask : null), entries: () => (S.floors[0].id === S.floorId ? listEntrances(model, S.analysis.entrances).filter((e) => e.dir !== undefined && !e.noDir) : []),
  faces: (cams, sg = segs) => evalEntranceFaces(listEntrances(model, S.analysis.entrances), grid, cams, effModel, sg, decisionFocal),
  coverWith: (sg) => computeCoverage(grid, sg, S.cameras, effModel, { targetH: S.analysis.targetH, requiredPpm: S.analysis.requiredPpm, exclude: site.privacy?.any ? site.privacy.mask : null }), showCov: (c) => { viewer.setCoverage((c || cov).canvas, grid); viewer.setCoverageVisible(S.analysis.showCoverage); if (c) setMainView('3d'); }, view3d: () => { setMainView('3d'); viewer.view('top'); },
  previewWithout: (id) => { const c = id ? computeCoverage(grid, segs, S.cameras.filter((q) => q.id !== id), effModel, { targetH: S.analysis.targetH, requiredPpm: S.analysis.requiredPpm, exclude: site.privacy?.any ? site.privacy.mask : null }) : cov; viewer.setCoverage(c.canvas, grid); viewer.setCoverageVisible(S.analysis.showCoverage); setMainView('3d'); },
  allCams: () => { const out = []; for (const f of S.floors) { const cur = f.id === S.floorId, cs = cur ? S.cameras : S.floorStore[f.id]?.cameras || [], m = cur ? model : floorCtx(f)?.model, rs = cur ? smart.rooms() : []; for (const c of cs) out.push({ ...c, label: camName(c.id), room: rs.find((r) => pointInPolygon(c.x, c.y, r.poly))?.name || (S.floors.length > 1 ? f.name : ''), walls: m?.walls.filter((w) => w.kind !== 'lintel'), img: cur ? viewer.cameraShot(c, effModel(c.modelId), 420) : '' }); } return out; },
  routes: () => new Map((building?.combined?.routes || cabling?.routes || []).map((r) => [r.camId, r])), sys: () => sys,
  plan: () => planImage(model, null, grid, S.cameras, getModel, cabinetEff, { cabling, remoteSw, entrances: site.entrances, plates: site.plates, names: smart.rooms().filter((r) => r.name).map((r) => ({ name: r.name, x: r.c[0], y: r.c[1] })) }),
  saveSheet: async (html) => { const r = await call('save_report', translateHTML(html), `${S.name || 'proje'}_montaj_foyu`); if (r?.ok) toast(status.desktop ? 'Montaj föyü kaydedildi ve tarayıcıda açıldı. Çıktı almak için: Yazdır.' : 'Montaj föyü indirildi.', 'ok', 6000); },
});

function renderZoneList() {
  const box = $('#zoneList'); if (!box) return; box.innerHTML = '';
  (S.analysis.zones || []).forEach((z, k) => box.append(h('div', { class: 'ent-item' }, h('span', {}, `🔒 ${z.name} (${fmt((z.x1 - z.x0) * (z.y1 - z.y0), 1)} m²)`), h('button', { title: 'Kaldır', onclick: () => { S.analysis.zones.splice(k, 1); rebuildModel(); renderZoneList(); } }, '✕'))));
  const sl = $('#stairList'); sl.innerHTML = '';
  (S.analysis.stairs || []).forEach((q, k) => sl.append(h('div', { class: 'ent-item' }, h('span', {}, `Merdiven ${k + 1} (${q.shape === 'U' ? 'dönüşlü' : 'düz'})`), h('button', { onclick: () => selectObj({ kind: 'stair', id: q.id }) }, 'Düzenle'))));
}

async function placeStair(p) {
  const k = S.floors.findIndex((f) => f.id === S.floorId), id = uid('m');
  // yön: çıkışta üstte en çok boşluk kalan yön; ayak izi bina içinde olmalı
  let best = null;
  for (const rot of [0, 90, 180, 270]) for (const dx of [0, -0.4, 0.4, -0.9, 0.9]) for (const dy of [0, -0.4, 0.4, -0.9, 0.9]) {
    const st = { id, x: +(p.x + dx).toFixed(2), y: +(p.y + dy).toFixed(2), rot, shape: stairShape, width: 0.95 }, H = +S.floors[k].h || 3, poly = stairPoly(st, H);
    let hit = 0, n = 0; const sp = stairSpec(st, H);
    for (let a = 0; a <= 8; a++) for (let b = 0; b <= 8; b++) { const x = poly[0][0] + ((poly[1][0] - poly[0][0]) * a) / 8 + ((poly[3][0] - poly[0][0]) * b) / 8, y = poly[0][1] + ((poly[1][1] - poly[0][1]) * a) / 8 + ((poly[3][1] - poly[0][1]) * b) / 8; n++; if (maskAt(x, y) !== 1) hit++; }
    const fr = (u, v) => { const c = Math.cos(rot * DEG), s2 = Math.sin(rot * DEG), a = u - sp.W / 2, b = v - sp.D / 2; return maskAt(st.x + a * c - b * s2, st.y + a * s2 + b * c) === 1 ? 0 : 1; };
    const c = hit * 3 + (fr(sp.W - 0.5, -0.5) + fr(sp.W - 0.5, -0.9)) * 12 + (stairShape === 'U' ? fr(0.5, -0.5) * 12 : fr(0.5, sp.D + 0.5) * 12) + Math.hypot(dx, dy);
    if (!best || c < best.c) best = { c, st, hit };
  }
  S.analysis.stairs = [...(S.analysis.stairs || []), best.st];
  setTool('orbit'); rebuildModel(); selectObj({ kind: 'stair', id });
  if (best.hit > 4) toast('Merdiven buraya tam sığmıyor; daha geniş bir yere sürükleyin ya da biçimini değiştirin.', 'warn', 6000);
  if (k === S.floors.length - 1 && (await confirmBox('Üst kat eklensin mi?', 'Merdivenin çıkacağı bir üst kat yok. Bu katın planı kopyalanarak yeni kat eklenebilir.', 'Üst kat ekle'))) {
    const nid = uid('f'), cur = activeFloorData(), n = S.floors.length;
    S.floors.push({ id: nid, name: `${n}. kat`, h: +S.floors[k].h || 3 });
    S.floorStore[nid] = { ...JSON.parse(JSON.stringify({ ...cur, cameras: [], entrances: [], plates: [], furniture: [], stairs: [], zones: [], smart: [], racks: [], walkPos: null })) };
    if (S.floorStore[nid].source === 'rooms') for (const q of S.floorStore[nid].rooms.rooms) q.doors = q.doors.filter((d) => d.type === 'window' || !isOuterDoor(q, d));
    renderFloorBar(); rebuildModel(); toast('Üst kat eklendi. Üstteki kat seçiciden geçip odalarını düzenleyebilirsiniz.', 'info', 5000);
  }
}
/** Üst kata kopyalanırken sokağa açılan kapılar alınmaz. */
function isOuterDoor(room, d) {
  const x = d.side === 'W' ? room.x : d.side === 'E' ? room.x + room.w : room.x + d.pos + d.width / 2, y = d.side === 'S' ? room.y : d.side === 'N' ? room.y + room.d : room.y + d.pos + d.width / 2;
  return (model.doors || []).some((q) => q.exterior && Math.hypot((q.x1 + q.x2) / 2 - x, (q.y1 + q.y2) / 2 - y) < 0.35);
}

function bindItems() {
  $('#btnFurnish').onclick = autoFurnish;
  $('#btnFurnClear').onclick = () => { S.analysis.furniture = []; selObj = null; rebuildModel(); renderItemsPanel(); };
  for (const [id, sh] of [['#btnStairU', 'U'], ['#btnStairD', 'duz']]) $(id).onclick = () => { if (!model) { toast('Önce planı ekleyin.', 'warn'); return; } stairShape = sh; setMainView('3d'); if (viewer.real) toggleReal(false); setTool('stair'); };
  $('#btnFloorUp').onclick = () => (model ? addFloor() : toast('Önce zemin katın planını ekleyin.', 'warn'));
  $('#btnZone').onclick = () => { if (!model) { toast('Önce planı ekleyin.', 'warn'); return; } setMainView('3d'); if (viewer.real) toggleReal(false); setTool('zone'); };
  $('#btnReal').onclick = () => toggleReal();
  const lk = () => { S.look = { ...S.look, wall: $('#lookWall').value, roof: $('#lookRoof').value, roofColor: $('#lookRoofC').value, type: $('#lookType').value }; rebuildModel(); };
  for (const id of ['#lookWall', '#lookRoof', '#lookRoofC', '#lookType']) $(id).onchange = lk;
  $('#walkCov').onclick = () => { viewer.showMarks = !viewer.showMarks; viewer._applyReal(); $('#walkCov').classList.toggle('active', !!viewer.showMarks); };
}

// ------------------------------------------------------------------ görünümler, adımlar
function setMainView(v) {
  if (v !== '3d' && viewer.walk.on) exitWalk();
  mainView = v;
  document.body.classList.toggle('sketching', v === 'sketch');
  document.body.classList.toggle('editing', v !== '3d');
  $('#view3d').hidden = v !== '3d';
  photoEd.show(v === 'photo');
  roomsEd.show(v === 'rooms');
  sketchEd.show(v === 'sketch');
  $('#dock').hidden = v !== '3d' || !model;
  $('#legend').hidden = v !== '3d' || !model;
  $('#hint').hidden = v !== '3d';
  $('#btnBackTo3d').hidden = v === '3d' || v === 'sketch' || !model;
  $('#btnEditor').hidden = !(S.source === 'photo' || S.source === 'rooms');
  $('#emptyState').hidden = !(v === '3d' && !model);
  if (v === '3d') viewer.resize();
  refreshCameras();
}

function setTab(t, switchView = true) {
  $$('#steps button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  $$('.tab').forEach((p) => (p.hidden = p.id !== `tab-${t}`));
  if (switchView && t !== 'plan' && mainView !== '3d') setMainView('3d');
  if (t === 'report') renderBom();
  if (t === 'cams') renderModelPicker();
  if (t === 'items') renderItemsPanel();
  tests.g.visible = t === 'analysis';
  if (t !== 'smart') { phone.close(); smart.stop(true); }
  smart.draw(); if (t === 'smart') smart.render();
  updateSteps();
}

function updateSteps() {
  const done = { plan: !!model, items: !!(S.analysis.furniture?.length || S.analysis.stairs?.length), smart: !!S.analysis.smart?.length, cams: S.cameras.length > 0, analysis: !!cov && S.cameras.length > 0 && cov.stats.coveragePct >= 80, report: false };
  $$('#steps button').forEach((b) => b.classList.toggle('done', !!done[b.dataset.tab] && !b.classList.contains('active')));
}

function showSourcePanel(src, switchView = true) {
  $$('.src-cards button').forEach((b) => b.classList.toggle('active', b.dataset.src === src));
  $('.src-cards').classList.toggle('compact', !!src);
  $$('.src-panel').forEach((p) => (p.hidden = p.id !== `src-${src}`));
  if (!switchView) return;
  if (src === 'photo') setMainView('photo');
  else if (src === 'rooms') setMainView(roomsEd.state.rooms.length ? 'rooms' : 'rooms');
  else setMainView('3d');
}

async function useSource(src) {
  if (S.source && S.source !== src && model) {
    const ok = await confirmBox('Plan kaynağı değişiyor', `Mevcut 3B model "${SOURCE_TEXT[src]}" kaynağından yeniden kurulacak. Kameralar korunur.`, 'Devam');
    if (!ok) return false;
  }
  S.source = src;
  return true;
}

async function showRooms3d() {
  try { roomsEd.toModel(); } catch (e) { toast(e.message, 'warn'); return; }
  if (!(await useSource('rooms'))) return;
  setMainView('3d');
  if (rebuildModel({ fit: true })) { toast('Odalar 3B modele aktarıldı. Şimdi kameraları yerleştirin.', 'ok'); setTab('cams'); }
}

function setTool(t) {
  tool = t;
  if (t !== 'plate') platePending = null;
  if (t !== 'entrance') entrancePending = null;
  if (t !== 'rack') rackPending = null;
  viewer.setMode(t === 'orbit' ? 'orbit' : 'tool');
  if (t !== 'place') viewer.setGhost(null);
  if (t !== 'furn') viewer.setFurnGhost(null);
  if (t !== 'zone') zonePending = null;
  const hints = {
    orbit: model ? 'Sol tuş: döndür · Sağ tuş: kaydır · Tekerlek: yakınlaştır · Kamerayı sürükleyerek taşıyın · C: kamera koy · G: içeri gir' : '',
    place: 'Kameranın konacağı yere tıklayın: duvara tıklarsanız duvara monte edilir, zemine tıklarsanız tavana asılır (Esc: vazgeç)',
    aim: 'Fareyi kameranın bakacağı yöne çevirip tıklayın (Esc: bitir)',
    cabinet: 'NVR / kabin konumuna tıklayın (Esc: vazgeç)',
    entrance: 'Giriş noktasına (kapının hemen içine) tıklayın (Esc: vazgeç)',
    plate: 'Plakanın duracağı noktaya tıklayın (bariyer / otopark girişi) (Esc: vazgeç)',
    furn: 'Eşyanın konacağı yere tıklayın; duvara dayanan eşyalar kendiliğinden döner (Shift: art arda koy · Esc: vazgeç)',
    dev: 'Cihazın yerine tıklayın; duvar cihazları en yakın duvara oturur (Shift: art arda koy · Esc: vazgeç)',
    stair: 'Merdivenin yerine tıklayın. Yönü boşluğa göre seçilir; sonra sürükleyip çevirebilirsiniz (Esc: vazgeç)',
    zone: 'Özel bölgenin bir köşesine tıklayın (Esc: vazgeç)',
    rack: 'Rafın bir ucuna tıklayın, sonra diğer ucuna (orta çizgisi boyunca) (Esc: vazgeç)',
  };
  $('#hint').textContent = hints[t] || '';
  $('#btnAddCam').classList.toggle('active', t === 'place');
  $('#dockAdd').classList.toggle('active', t === 'place');
}

// ------------------------------------------------------------------ DWG / DXF
async function refreshStatus() {
  try { status = await call('get_status'); } catch { status = { desktop: false }; }
  $('#envChip').textContent = status.desktop ? 'Masaüstü' : 'Web';
  const el = $('#odaStatus');
  el.innerHTML = '';
  if (!status.desktop) {
    el.append(h('span', { class: 'muted small' }, 'Web sürümünde dosya okuma kapalı; "Plan dosyası seç" örnek planı açar.'));
  } else if (status.oda_path) {
    el.append(h('span', { class: 'ok-text small' }, '✓ DWG dönüştürücü hazır'));
  } else {
    el.append(h('span', { class: 'muted small' }, 'DXF dosyaları doğrudan açılır. DWG için dönüştürücü gerekir: '),
      h('button', { class: 'link', onclick: () => odaDialog(null) }, 'kur / seç'));
  }
}

async function odaDialog(path) {
  const url = status.oda_url || 'https://www.opendesign.com/guestfiles/oda_file_converter';
  const retry = async (close) => {
    await refreshStatus();
    if (!status.oda_path) { toast('ODA File Converter hâlâ bulunamadı. Kurulumu bitirdiyseniz "ODAFileConverter.exe seç" ile yerini gösterin.', 'warn', 7000); return; }
    close(true);
    toast('Dönüştürücü bulundu.', 'ok');
    if (path) { busy(true, 'DWG dönüştürülüyor ve okunuyor…'); try { handlePlan(await call('load_plan', path)); } finally { busy(false); } }
  };
  await ask({
    title: 'DWG dönüştürücü gerekli',
    text: `DWG dosyalarını açmak için bilgisayarda ücretsiz <b>ODA File Converter</b> kurulu olmalı; program onu arka planda kullanır. Bilgisayarınızda bulunamadı.<br><br>
      <b>1)</b> "İndirme sayfasını aç" → <i>Windows 10 or later (x64)</i> satırındaki <b>Download</b> ile .msi dosyasını indirin.<br>
      <b>2)</b> İndirilen dosyayı çalıştırıp kurulumu bitirin (Next → Install → Finish).<br>
      <b>3)</b> Buraya dönüp <b>Tekrar dene</b>'ye basın. Bulunamazsa <b>ODAFileConverter.exe seç</b> ile genelde <i>C:\\Program Files\\ODA\\ODAFileConverter …</i> klasöründeki dosyayı gösterin.<br><br>
      <span class="muted small">Not: ODA'nın ücretsiz sürümü üye olmayanlar için ticari olmayan kullanım içindir. Alternatif: AutoCAD'de <i>Farklı Kaydet → DXF</i> ile kaydedip DXF'i açın.</span>`,
    ok: null, cancel: 'Kapat',
    extraButtons: [
      { label: 'İndirme sayfasını aç', onClick: () => call('open_url', url) },
      { label: 'Tekrar dene', onClick: retry },
      {
        label: 'ODAFileConverter.exe seç',
        onClick: async (close) => {
          const r = await call('choose_oda');
          if (r?.error) { toast(r.error, 'error'); return; }
          if (!r?.ok) return;
          close(true);
          await refreshStatus();
          toast('Dönüştürücü kaydedildi.', 'ok');
          if (path) { busy(true, 'DWG dönüştürülüyor ve okunuyor…'); try { handlePlan(await call('load_plan', path)); } finally { busy(false); } }
        },
      },
    ],
  });
}

async function openPlan() {
  if (!(await useSource('dxf'))) return;
  busy(true, 'Plan okunuyor…');
  let res;
  try { res = await call('open_plan'); } catch (e) { res = { error: 'load_failed', message: String(e) }; }
  busy(false);
  handlePlan(res);
}

function handlePlan(res) {
  if (!res || res.cancelled) return;
  if (res.error === 'oda_missing') { odaDialog(res.path); return; }
  if (res.error) {
    ask({ title: 'Plan açılamadı', text: esc(res.message || res.error) + '<br><br><span class="muted small">DWG ise: dosyayı AutoCAD\'de kapatıp tekrar deneyin ya da AutoCAD\'de <i>Farklı Kaydet → DXF</i> ile kaydedip DXF\'i açın.</span>', ok: 'Tamam', cancel: null });
    return;
  }
  if (res.plan.plans?.length > 1) { choosePlans(res); return; }
  applyPlan(res.plan, res);
}

const dxfData = (plan) => ({ plan, factor: plan.units.factor, modes: Object.fromEntries(plan.layers.map((l) => [l.name, l.suggested])), height: 2.8, thick: 0.05, file: plan.file });

function applyPlan(plan, res = {}) {
  delete plan.plans; clearFloorObjects(true);
  S.source = 'dxf';
  S.dxf = dxfData(plan);
  if (!S.name || S.name === 'Yeni proje') { S.name = plan.file.replace(/\.(dxf|dwg)$/i, ''); $('#projName').value = S.name; }
  renderDxfPanel();
  showSourcePanel('dxf');
  if (rebuildModel({ fit: true })) {
    if (unitProblem(S.dxf)) toast(unitProblem(S.dxf), 'warn', 9000);
    else if (plan.units.source === 'fixed') toast(`Dosyadaki çizim birimi yanlıştı; duvar kalınlığı ve kapılardan düzeltildi. Plan ${fmt(plan.size[0] * plan.units.factor, 1)} × ${fmt(plan.size[1] * plan.units.factor, 1)} m.`, 'info', 6500);
    else if (plan.units.source === 'guess') toast('Çizim birimi dosyada yazmıyor, tahmin edildi. Plan boyutunu kontrol edin.', 'warn', 6000);
    else toast(`${plan.file} açıldı.${res.demo ? ' (örnek plan)' : ''}`, 'ok');
  }
}

/** Aynı dosyada birden çok çizim (kat planları, cephe, kesit): hangisinin hangi kat olduğu sorulur. */
async function choosePlans(res) {
  const all = res.plan.plans.slice(0, 9), plans = all.filter((p) => p.isPlan);
  const NAMES = ['Zemin kat', '1. kat', '2. kat', '3. kat', '4. kat'], picks = new Map();
  let k = 0; all.forEach((p) => picks.set(p, p.isPlan && k < NAMES.length ? k++ : -1));
  const cards = all.map((p) => {
    const cv = h('canvas', { width: 320, height: 220 }), g = cv.getContext('2d'), z = Math.min(300 / p.size[0], 200 / p.size[1]), ox = (320 - p.size[0] * z) / 2, oy = (220 + p.size[1] * z) / 2;
    for (const l of [...p.layers].reverse()) { if (l.suggested === 'hidden') continue; const q = p.segments[l.name]; g.strokeStyle = l.suggested === 'wall' ? '#0f172a' : '#cbd5e1'; g.lineWidth = l.suggested === 'wall' ? 1.6 : 0.6; g.beginPath(); for (let i = 0; i < Math.min(q.length, 80000); i += 4) { g.moveTo(ox + q[i] * z, oy - q[i + 1] * z); g.lineTo(ox + q[i + 2] * z, oy - q[i + 3] * z); } g.stroke(); }
    const sel = h('select', {}, h('option', { value: -1, selected: picks.get(p) < 0 }, 'Kullanma'), ...NAMES.map((n, i) => h('option', { value: i, selected: picks.get(p) === i }, n)));
    sel.onchange = () => picks.set(p, +sel.value);
    return h('div', { class: 'pc' }, cv, h('div', {}, `${fmt(p.size[0] * p.units.factor, 1)} × ${fmt(p.size[1] * p.units.factor, 1)} m${p.doors ? ` · ${p.doors} kapı` : ''}`), sel);
  });
  const ok = await new Promise((done) => {
    const modal = $('#modal'), close = (v) => { modal.hidden = true; modal.innerHTML = ''; done(v); };
    modal.innerHTML = '';
    modal.append(h('div', { class: 'modal-card', style: { maxWidth: '760px', width: '92vw' } }, h('h3', {}, 'Bu dosyada birden çok çizim var'),
      h('p', { class: 'muted small' }, plans.length > 1 ? 'Kat planlarını buldum ve sıraladım. Yanlışsa altından düzeltin; cephe ve kesitleri "Kullanma" bırakın.' : 'Kat planını seçtim. Yanlışsa altından düzeltin.'), h('div', { class: 'plan-cards' }, ...cards),
      h('div', { class: 'modal-buttons' }, h('button', { onclick: () => close(false) }, 'İptal'), h('button', { class: 'primary', onclick: () => close(true) }, 'Aç'))));
    modal.hidden = false;
  });
  if (!ok) return;
  const chosen = [...picks].filter(([, i]) => i >= 0).sort((a, b) => a[1] - b[1]);
  if (!chosen.length) { toast('En az bir kat planı seçin.', 'warn'); return; }
  applyPlan(alignPlan(chosen[0][0], null), res);
  for (const [p] of chosen.slice(1)) {
    const id = uid('f'), n = S.floors.length, q = alignPlan(p, chosen[0][0]);
    delete q.plans;
    S.floors.push({ id, name: `${n}. kat`, h: 3 });
    S.floorStore[id] = { ...emptyFloorData(), source: 'dxf', dxf: dxfData(q) };
  }
  renderFloorBar(); updateInfra(); contextSoon();
}

/** Üst katı zemin katın üstüne oturtur: iki planın duvarlarının en çok çakıştığı kaydırma bulunur. */
function alignPlan(p, base) {
  if (!base) return p;
  const pts = (q) => { const f = q.units.factor, out = []; for (const l of q.layers) { if (l.suggested !== 'wall') continue; const a = q.segments[l.name]; for (let i = 0; i < a.length; i += 4) { const L = Math.hypot(a[i + 2] - a[i], a[i + 3] - a[i + 1]) * f; for (let t = 0; t < L; t += 0.25) out.push([(a[i] + ((a[i + 2] - a[i]) * t) / L) * f, (a[i + 1] + ((a[i + 3] - a[i + 1]) * t) / L) * f]); } } return out; };
  const A = pts(base), B = pts(p), C = 0.2, set = new Map();
  for (const [x, y] of A) { const k = `${Math.round(x / C)},${Math.round(y / C)}`; set.set(k, 1); }
  let best = { n: -1, dx: 0, dy: 0 };
  const step = Math.max(1, Math.floor(B.length / 500)), S2 = B.filter((_, i) => i % step === 0);
  for (let dx = -8; dx <= 8; dx += C) for (let dy = -8; dy <= 8; dy += C) { let n = 0; for (const [x, y] of S2) if (set.has(`${Math.round((x + dx) / C)},${Math.round((y + dy) / C)}`)) n++; if (n > best.n) best = { n, dx, dy }; }
  const f = p.units.factor, ox = best.dx / f, oy = best.dy / f, sh = (a) => a.map((v, i) => v + (i % 2 ? oy : ox)), q = { ...p, segments: {}, solids: {} };
  for (const k in p.segments) q.segments[k] = sh(p.segments[k]);
  for (const k in p.solids) q.solids[k] = p.solids[k].map(sh);
  q.openings = p.openings.map((o) => ({ ...o, x1: o.x1 + ox, y1: o.y1 + oy, x2: o.x2 + ox, y2: o.y2 + oy, hinge: o.hinge && [...sh(o.hinge.slice(0, 4)), o.hinge[4]] }));
  q.fills = p.fills.map((a) => [...sh(a.slice(0, 4)), a[4]]); q.texts = p.texts.map(([x, y, t2]) => [x + ox, y + oy, t2]); q.origin = [ox, oy];
  return q;
}

async function openDemo() {
  if (!(await useSource('dxf'))) return;
  const plan = await (await fetch('demo/ornek_plan.json')).json();
  handlePlan({ ok: true, plan, demo: true });
}

function unitProblem(d) {
  const size = Math.max(d.plan.size[0], d.plan.size[1]) * d.factor;
  if (size < 3) return '⚠ Plan 3 metreden küçük görünüyor. Çizim birimi büyük olasılıkla yanlış: "Birim ve yükseklik" bölümünden düzeltin.';
  if (size > 1000) return '⚠ Plan 1 kilometreden büyük görünüyor. Çizim birimi büyük olasılıkla yanlış: "Birim ve yükseklik" bölümünden düzeltin.';
  return '';
}

function renderDxfPanel() {
  const box = $('#dxfBody');
  box.innerHTML = '';
  const d = S.dxf;
  if (!d) return;
  const unit = h('select', {}, ...UNITS.map(([v, l]) => h('option', { value: v, selected: Math.abs(parseFloat(v) - d.factor) < 1e-9 }, l)));
  const dims = h('div', { class: 'dims' });
  const unitWarn = h('div', { class: 'warn-text small' });
  const updDims = () => {
    dims.textContent = `📏 Plan boyutu: ${fmt(d.plan.size[0] * d.factor, 2)} × ${fmt(d.plan.size[1] * d.factor, 2)} m`;
    const msg = unitProblem(d);
    unitWarn.textContent = msg; unitWarn.hidden = !msg;
  };
  unit.onchange = () => { d.factor = parseFloat(unit.value); updDims(); rebuildModel({ fit: true }); renderShapeList(shapes); };
  updDims();
  const height = h('input', { type: 'number', step: 0.1, min: 0.5, value: d.height });
  height.onchange = () => { d.height = parseFloat(height.value) || 3; rebuildModel(); };
  const thick = h('input', { type: 'number', step: 1, min: 1, value: Math.round(d.thick * 100) });
  thick.onchange = () => { d.thick = (parseFloat(thick.value) || 5) / 100; rebuildModel(); };
  const shapes = h('div', {});
  renderShapeList(shapes);
  const list = h('div', { class: 'layers' });
  for (const l of d.plan.layers) {
    const sel = h('select', {}, h('option', { value: 'wall', selected: d.modes[l.name] === 'wall' }, 'Duvar / engel'),
      h('option', { value: 'line', selected: d.modes[l.name] === 'line' }, 'Zeminde çizgi'),
      h('option', { value: 'hidden', selected: d.modes[l.name] === 'hidden' }, 'Gizle'));
    sel.onchange = () => { d.modes[l.name] = sel.value; rebuildModel(); renderShapeList(shapes); };
    list.append(h('div', { class: 'layer' }, h('span', { class: 'sw', style: { background: l.color } }), h('span', { class: 'lname', title: l.name }, l.name), h('span', { class: 'muted small' }, l.count), sel));
  }
  box.append(h('div', { class: 'file' }, '📄 ', d.file), dims, unitWarn,
    d.plan.units.source === 'guess' ? h('div', { class: 'warn-text small' }, '⚠ Birim dosyada yok, tahmin edildi. Boyut gerçekçi değilse birimi değiştirin.') : '',
    h('h4', {}, 'Katmanlar'),
    h('div', { class: 'muted small' }, 'Program duvar katmanlarını kendisi seçti. Görüşü kesen her şeyi (duvar, kolon, raf) "Duvar / engel" yapın.'),
    list, shapes,
    h('details', { class: 'adv' }, h('summary', {}, 'Birim ve yükseklik'),
      h('div', { class: 'grid3' }, h('label', { class: 'inline' }, 'Çizim birimi', unit), h('label', { class: 'inline' }, 'Duvar yük. (m)', height), h('label', { class: 'inline' }, 'Çizgi kal. (cm)', thick))));
}

// ------------------------------------------------------------------ kamera modeli seçici
function renderModelPicker() {
  const tabs = $('#catTabs');
  tabs.innerHTML = '';
  const cats = [{ id: 'hepsi', short: 'Hepsi', color: '#2563eb' }, ...CATEGORIES];
  for (const c of cats) {
    const b = h('button', { class: catFilter === c.id ? 'on' : '', style: { '--c': c.color }, onclick: () => { catFilter = c.id; localStorage.setItem('kys_cat', c.id); renderModelPicker(); } },
      icon(c.id, 22, c.color), c.short);
    tabs.append(b);
  }
  const grid2 = $('#modelGrid');
  grid2.innerHTML = '';
  const list = getCatalog().filter((m) => catFilter === 'hepsi' || m.category === catFilter);
  if (!list.some((m) => m.id === selModelId) && list.length) selModelId = list[0].id;
  for (const m of list) {
    grid2.append(h('button', {
      class: `model-card${m.id === selModelId ? ' sel' : ''}`, title: m.name,
      onclick: () => { selModelId = m.id; localStorage.setItem('kys_model', m.id); renderModelPicker(); },
    }, icon(m.type, 26, catColor(m)), h('b', {}, m.name),
    h('small', {}, `${m.hfov >= 359.9 ? '360°' : `${m.hfov}°`} · ${Math.round((m.resW * m.resH) / 1e6)} MP · ${m.range} m`)));
  }
}

function catalogOptions(sel, value) {
  sel.innerHTML = '';
  for (const c of CATEGORIES) {
    const og = h('optgroup', { label: c.name });
    for (const m of getCatalog().filter((x) => x.category === c.id)) og.append(h('option', { value: m.id, selected: m.id === value }, m.name));
    sel.append(og);
  }
}

// ------------------------------------------------------------------ kameralar
function uniqueName(prefix = 'K') {
  for (let k = S.cameras.length + 1; ; k++) if (!S.cameras.some((c) => c.name === `${prefix}${k}`)) return `${prefix}${k}`;
}

function newCamera(p, extra = {}) {
  const m = getModel(selModelId);
  return {
    id: uid('cam'), name: uniqueName(), modelId: m.id, x: +p.x.toFixed(2), y: +p.y.toFixed(2),
    height: +clamp(wallHeight() - 0.3, 2.2, 6).toFixed(2), yaw: 0, tilt: defaultTilt(m), ...extra,
  };
}

/** Kamera eklendikten sonra konum kontrolü ve dış mekân çevresi. */
function afterAdd(cam) {
  const m = getModel(cam.modelId);
  const where = maskAt(cam.x, cam.y);
  if (m.category === 'dis' && !S.analysis.outdoor) {
    S.analysis.outdoor = 6;
    $('#chkOutdoor').checked = true; $('#outdoorRow').hidden = false; $('#outdoorM').value = 6;
    rebuildGrid();
    toast('Dış mekân kamerası eklendi: binanın çevresindeki 6 m\'lik şerit de analize katıldı.', 'ok', 5000);
  } else if (m.category !== 'dis' && (where === 0 || where === 3)) {
    toast(`${cam.name} bina dışında kaldı. İç mekân kamerasıysa içeri taşıyın ya da "Dış mekân" kategorisinden model seçin.`, 'warn', 6000);
  }
}

function selectCam(id) {
  if (id && selObj) { selObj = null; drawFurn(); renderObjForm(); }
  S.selectedId = id;
  refreshCameras();
  viewer.setOutline(id && cov ? cov.polys[id] : null);
  renderCamList();
  renderCamForm();
}

function camById(id) { return S.cameras.find((c) => c.id === id); }

function deleteCam(id) {
  S.cameras = S.cameras.filter((c) => c.id !== id);
  if (S.selectedId === id) S.selectedId = null;
  refreshCameras(); recompute(); renderCamForm();
}

/** Seçili kamerayı çevirir (dYaw: sola +, sağa −) ve eğimini değiştirir. */
/** Kameranın konacağı noktadan sahada çekilmiş fotoğraf. */
async function addCamPhoto(c) {
  const files = await pickFiles('image/*');
  if (!files?.length) return;
  c.photo = await shrinkImage(await readFileAsDataURL(files[0]), 1280, 0.82);
  refreshCameras(); renderCamForm();
  toast('Fotoğraf eklendi. Canlı görüntüdeki kaydırıcıyla model ve fotoğrafı karşılaştırın.', 'ok', 5000);
}

function turnSel(dYaw = 0, dTilt = 0) {
  const c = camById(S.selectedId);
  if (!c) return;
  const m = getModel(c.modelId);
  if (dYaw) c.yaw = Math.round((((c.yaw + dYaw) % 360) + 360) % 360);
  if (dTilt && m.hfov < 359.9) c.tilt = clamp(Math.round(c.tilt + dTilt), 0, 90);
  c.auto = false;
  refreshCameras(); recomputeSoon(); updateFormValues();
}

viewer.on('preview', (a, v, w) => {
  if (a === 'left') turnSel(10 * v);
  else if (a === 'right') turnSel(-10 * v);
  else if (a === 'up') turnSel(0, -3 * v);
  else if (a === 'down') turnSel(0, 3 * v);
  else if (a === 'drag') turnSel(-v * 0.25, w * 0.15);
  else if (a === 'close') { $('#chkPreview').checked = false; refreshCameras(); }
});

function startPlace() {
  if (!model) { toast('Önce 1. adımda planı ekleyin.', 'warn'); return; }
  if (viewer.walk.on) exitWalk();
  setTab('cams');
  setMainView('3d');
  setTool(tool === 'place' ? 'orbit' : 'place');
}

viewer.on('click', (p, e) => {
  if (tool === 'place') {
    const pk = viewer.pick(e) || { ...p, wall: false };
    const cam = newCamera(pk, pk.wall ? { yaw: Math.round((pk.faceYaw + 360) % 360) } : {});
    S.cameras.push(cam);
    S.selectedId = cam.id;
    afterAdd(cam);
    refreshCameras(); recompute(); renderCamForm();
    setTool('aim');
  } else if (tool === 'aim') {
    setTool('orbit'); renderCamForm();
  } else if (tool === 'cabinet') {
    const pk = viewer.pick(e) || p;
    S.report.cabinet = { x: +pk.x.toFixed(2), y: +pk.y.toFixed(2) };
    S.report.cabinetAuto = false;
    setTool('orbit'); bindCabMode(); updateInfra();
  } else if (tool === 'plate') {
    const pk = viewer.pick(e) || p;
    if (!platePending) { platePending = { x: +pk.x.toFixed(2), y: +pk.y.toFixed(2) }; $('#hint').textContent = t('Şimdi aracın gidiş yönüne tıklayın (Esc: vazgeç)'); return; }
    const dir = Math.round(Math.atan2(pk.y - platePending.y, pk.x - platePending.x) / DEG);
    S.analysis.plates = S.analysis.plates || [];
    S.analysis.plates.push({ ...platePending, dir, name: `P${S.analysis.plates.length + 1}` });
    platePending = null;
    setTool('orbit'); recompute();
  } else if (tool === 'rack') {
    const pk = viewer.pick(e) || p;
    if (!rackPending) { rackPending = { x: +pk.x.toFixed(2), y: +pk.y.toFixed(2) }; $('#hint').textContent = t('Şimdi rafın diğer ucuna tıklayın (Esc: vazgeç)'); return; }
    let x2 = pk.x, y2 = pk.y;
    // eksene yakın çizilen rafı eksene oturt
    const ang = Math.atan2(y2 - rackPending.y, x2 - rackPending.x) / DEG;
    const snap = Math.round(ang / 90) * 90;
    if (Math.abs(ang - snap) < 6) { const L = Math.hypot(x2 - rackPending.x, y2 - rackPending.y); x2 = rackPending.x + Math.cos(snap * DEG) * L; y2 = rackPending.y + Math.sin(snap * DEG) * L; }
    if (Math.hypot(x2 - rackPending.x, y2 - rackPending.y) < 0.5) { toast('Raf en az 0,5 m uzunlukta olmalı.', 'warn'); return; }
    S.analysis.racks = S.analysis.racks || [];
    S.analysis.racks.push({ x1: rackPending.x, y1: rackPending.y, x2: +x2.toFixed(2), y2: +y2.toFixed(2), w: clamp(parseFloat($('#rackW').value) || 1.1, 0.3, 5), h: clamp(parseFloat($('#rackH').value) || 6, 0.5, 30) });
    rackPending = null;
    setTool('rack'); // art arda raf çizilebilsin
    rebuildModel();
  } else if (tool === 'furn') {
    const pk = viewer.pick(e) || p, it = snapFurn({ id: uid('es'), ...newItem(furnType, pk.x, pk.y, 0) });
    S.analysis.furniture.push(it); if (!e.shiftKey) setTool('orbit');
    selectObj({ kind: 'furn', id: it.id }); objChanged('furn'); renderItemsPanel();
  } else if (tool === 'dev') {
    smart.place(viewer.pick(e) || p); if (!e.shiftKey) setTool('orbit'); smart.render();
  } else if (tool === 'stair') {
    placeStair(viewer.pick(e) || p);
  } else if (tool === 'zone') {
    if (!zonePending) { zonePending = p; $('#hint').textContent = t('Şimdi karşı köşeye tıklayın (Esc: vazgeç)'); return; }
    const z = { x0: Math.min(p.x, zonePending.x), y0: Math.min(p.y, zonePending.y), x1: Math.max(p.x, zonePending.x), y1: Math.max(p.y, zonePending.y) };
    if (z.x1 - z.x0 < 0.3 || z.y1 - z.y0 < 0.3) return;
    zonePending = null; setTool('orbit');
    ask({ title: 'Özel bölge', text: 'Kameralar bu bölgeyi izlemez; otomatik yerleşim bu bölgeyi gören yönleri seçmez.', fields: [{ key: 'name', label: 'Ad', value: `Özel bölge ${(S.analysis.zones || []).length + 1}` }], ok: 'Ekle' }).then((v) => { if (!v) return; S.analysis.zones = [...(S.analysis.zones || []), { id: uid('oz'), name: v.name || 'Özel bölge', ...z }]; S.analysis.privacy = true; $('#chkPrivacy').checked = true; rebuildModel(); renderZoneList(); });
  } else if (tool === 'entrance') {
    const pk = viewer.pick(e) || p;
    if (!entrancePending) { entrancePending = { x: +pk.x.toFixed(2), y: +pk.y.toFixed(2) }; $('#hint').textContent = t('Şimdi içeri giren kişinin yürüyeceği yöne tıklayın (Esc: vazgeç)'); return; }
    if (Math.hypot(pk.x - entrancePending.x, pk.y - entrancePending.y) < 0.1) return;
    const dir = Math.round(Math.atan2(pk.y - entrancePending.y, pk.x - entrancePending.x) / DEG);
    if (entrancePending.idx !== undefined) S.analysis.entrances[entrancePending.idx].dir = dir;
    else S.analysis.entrances.push({ ...entrancePending, dir, name: 'Giriş' });
    entrancePending = null;
    setTool('orbit'); recompute();
  }
});
viewer.on('hover', (p, e) => {
  if (tool === 'furn') { const pk = viewer.pick(e) || p; viewer.setFurnGhost(snapFurn({ id: 'g', ...newItem(furnType, pk.x, pk.y, 0) })); return; }
  if (tool === 'zone' && zonePending) { viewer.setOutline([[zonePending.x, zonePending.y], [p.x, zonePending.y], [p.x, p.y], [zonePending.x, p.y]]); return; }
  if (tool === 'place') {
    const pk = viewer.pick(e);
    if (!pk) { viewer.setGhost(null); return; }
    const m = getModel(selModelId);
    const w = maskAt(pk.x, pk.y);
    const ok = m.category === 'dis' ? true : (w === 1 || w === 2);
    viewer.setGhost(pk, ok, clamp(wallHeight() - 0.3, 2.2, 6));
    return;
  }
  if (tool !== 'aim') return;
  const cam = camById(S.selectedId);
  if (!cam) return;
  const pk = viewer.pick(e) || p;
  if (Math.hypot(pk.x - cam.x, pk.y - cam.y) < 0.15) return;
  cam.yaw = Math.round(((Math.atan2(pk.y - cam.y, pk.x - cam.x) * 180) / Math.PI + 360) % 360);
  refreshCameras(); recomputeSoon(); updateFormValues();
});
viewer.on('pick', (id) => { if (tool === 'orbit') { selectCam(id); setTab('cams'); } });
viewer.on('drag', (id, p) => {
  const cam = camById(id);
  if (!cam) return;
  cam.x = +p.x.toFixed(2); cam.y = +p.y.toFixed(2);
  refreshCameras(); recomputeSoon(); updateFormValues();
});
viewer.on('dragend', (id) => { renderCamForm(); const c = camById(id); if (c) afterAdd(c); });

function renderCamList() {
  const list = $('#camList');
  list.innerHTML = '';
  if (!S.cameras.length) return;
  for (const c of S.cameras) {
    const m = getModel(c.modelId);
    const area = cov?.perCam?.[c.id];
    list.append(h('div', { class: `list-item${c.id === S.selectedId ? ' sel' : ''}`, onclick: () => selectCam(c.id) },
      icon(m.type, 20, catColor(m)), h('b', {}, c.name), h('span', { class: 'muted small' }, m.name),
      h('span', { class: 'right muted small' }, area !== undefined ? `${fmt(area, 1)} m²` : '')));
  }
}

const formRefs = {};
function renderCamForm() {
  const box = $('#camForm');
  box.innerHTML = '';
  const c = camById(S.selectedId);
  if (!c) return;
  const m = getModel(c.modelId);
  const fisheye = m.hfov >= 359.9;
  const name = h('input', { value: c.name });
  name.onchange = () => { c.name = name.value || c.name; refreshCameras(); renderCamList(); };
  const modelSel = h('select');
  catalogOptions(modelSel, c.modelId);
  modelSel.onchange = () => {
    c.modelId = modelSel.value;
    const nm = getModel(c.modelId);
    if (nm.hfov >= 359.9) c.tilt = 90;
    afterAdd(c);
    refreshCameras(); recompute(); renderCamForm();
  };
  const dori = h('div', { class: 'fov-card' });
  const renderDori = () => {
    dori.innerHTML = '';
    const th = S.analysis.targetH;
    if (fisheye) {
      dori.append(h('div', { class: 'fov-row' }, h('b', {}, 'Görüş alanı'), h('span', {}, 'Tavandan aşağı bakar, çevresini 360° görür.')));
    } else {
      const wAt5 = 2 * 5 * Math.tan((m.hfov / 2) * DEG);
      const band = groundBand(c.height, th, c.tilt, m.vfov, m.range);
      dori.append(
        h('div', { class: 'fov-row' }, h('b', {}, `Yatay ${m.hfov}°`), h('span', {}, `Önündeki yelpazenin genişliği: 5 m uzakta ≈ ${fmt(wAt5, 1)} m genişlik görür.`)),
        h('div', { class: 'fov-row' }, h('b', {}, `Dikey ${m.vfov}°`), h('span', {}, `Eğim ${Math.round(c.tilt)}° ile ${fmt(th, 1)} m yükseklikte ${fmt(band.dmin, 1)} m – ${fmt(Math.min(band.dmax, m.range), 1)} m arası görünür; kameranın dibindeki ${fmt(band.dmin, 1)} m görünmez.`)));
    }
    const what = { ident: 'yüz, kimlik', recog: 'tanıdık kişiyi tanır', observe: 'ne yaptığı', detect: 'biri var mı' };
    for (const l of DORI.slice(0, 4)) {
      const d = groundDistFor(m, l.min, c.height, th);
      dori.append(h('div', { class: 'dori-row' }, h('span', { class: 'sw', style: { background: `rgb(${l.color})` } }),
        h('span', {}, `${l.name} (${what[l.key] || ''})`), h('b', {}, `≤ ${fmt(d, 1)} m`)));
    }
    dori.append(h('div', { class: 'src' }, m.ref ? `Kaynak: ${m.ref} veri sayfası. DORI mesafeleri görüntü merkezi içindir; kenarlarda daha kısadır.` : 'Yatay açı ve çözünürlükten hesaplandı.'));
  };
  formRefs._fov = renderDori;
  const slider = (key, label, min, max, step, unit) => {
    const r = h('input', { type: 'range', min, max, step, value: c[key] });
    const n = h('input', { type: 'number', min, max, step, value: c[key], class: 'num' });
    const set = (v) => { c[key] = v; r.value = v; n.value = v; refreshCameras(); recomputeSoon(); renderDori(); };
    r.oninput = () => set(parseFloat(r.value));
    n.onchange = () => set(clamp(parseFloat(n.value) || 0, min, max));
    formRefs[key] = { r, n };
    return h('div', { class: 'slider' }, h('span', {}, label), r, n, h('span', { class: 'unit' }, unit));
  };
  const num = (key, label) => {
    const n = h('input', { type: 'number', step: 0.05, value: c[key] });
    n.onchange = () => { c[key] = parseFloat(n.value) || 0; refreshCameras(); recompute(); };
    formRefs[key] = { n };
    return h('label', { class: 'inline' }, label, n);
  };
  renderDori();
  box.append(h('div', { class: 'box' },
    h('div', { class: 'row' }, icon(m.type, 26, catColor(m)), h('label', { class: 'inline grow' }, 'Seçili kamera', name)),
    h('label', {}, h('span', {}, 'Model'), modelSel),
    slider('height', 'Yükseklik', 0.5, 12, 0.05, 'm'),
    slider('yaw', 'Yön', 0, 359, 1, '°'),
    fisheye ? h('div', { class: 'muted small' }, 'Balıkgözü kamera tavana, aşağı bakacak şekilde varsayılır.') : slider('tilt', 'Eğim', 0, 90, 1, '°'),
    fisheye ? null : h('div', { class: 'rot-row' },
      h('button', { title: 'Sola çevir (← / Q)', onclick: (e) => turnSel(e.shiftKey ? 30 : 10) }, '⟲ Sola'),
      h('button', { title: 'Sağa çevir (→ / E)', onclick: (e) => turnSel(e.shiftKey ? -30 : -10) }, 'Sağa ⟳'),
      h('button', { title: 'Yukarı kaldır (↑)', onclick: () => turnSel(0, -3) }, '▲'),
      h('button', { title: 'Aşağı eğ (↓)', onclick: () => turnSel(0, 3) }, '▼'),
      h('span', { class: 'muted small' }, 'Taşımak için 3B görünümde kamerayı sürükleyin.')),
    dori,
    h('div', { class: 'cam-photo' },
      c.photo ? h('img', { src: c.photo, title: 'Canlı görüntüde kaydırıcıyla karşılaştırın' }) : null,
      h('button', { onclick: () => addCamPhoto(c) }, c.photo ? '📷 Fotoğrafı değiştir' : '📷 Sahadan fotoğraf ekle'),
      c.photo ? h('button', { title: 'Fotoğrafı kaldır', onclick: () => { delete c.photo; refreshCameras(); renderCamForm(); } }, '✕') : null),
    c.photo ? null : h('div', { class: 'muted small' }, 'Keşifte kamera noktasından telefonla çekilen fotoğrafı ekleyin; canlı görüntünün üstünde saydamlıkla karşılaştırılır ve rapora girer.'),
    h('details', { class: 'adv' }, h('summary', {}, 'Konum (m)'), h('div', { class: 'grid2' }, num('x', 'X'), num('y', 'Y'))),
    h('div', { class: 'row wrap' },
      h('button', { onclick: () => setTool('aim') }, '🎯 Yön ver'),
      h('button', { onclick: () => { const k = { ...c, id: uid('cam'), name: uniqueName(), x: c.x + 0.5, y: c.y + 0.5 }; S.cameras.push(k); selectCam(k.id); recompute(); } }, 'Kopyala'),
      h('button', { class: 'danger', onclick: () => deleteCam(c.id) }, 'Sil'))));
}

function updateFormValues() {
  const c = camById(S.selectedId);
  if (!c) return;
  formRefs._fov?.();
  for (const [k, ref] of Object.entries(formRefs)) {
    if (k.startsWith('_') || c[k] === undefined) continue;
    if (ref.r) ref.r.value = c[k];
    if (ref.n && document.activeElement !== ref.n) ref.n.value = c[k];
  }
}

function renderCatalog() {
  renderModelPicker();
  const box = $('#catalogList');
  box.innerHTML = '';
  for (const m of getCatalog()) {
    const c = catOf(m.category);
    box.append(h('div', { class: 'cat-item' },
      icon(m.type, 24, c.color),
      h('div', {}, h('b', {}, m.name), ' ', h('span', { class: 'cat-badge', style: { background: c.color } }, c.short),
        h('div', { class: 'muted small' }, `${m.resW}×${m.resH} · ${m.hfov}°×${m.vfov}° · ${m.range} m · ${m.bitrate} Mbps · ${money(+m.price || 0)}`),
        m.ref ? h('div', { class: 'muted small' }, `Kaynak: ${m.ref}`) : null),
      h('button', { class: 'icon', title: 'Düzenle', onclick: () => editModel(m) }, '✎'),
      h('button', { class: 'icon', title: 'Sil', onclick: async () => {
        if (S.cameras.some((x) => x.modelId === m.id)) { toast('Bu model kullanımda, önce kameraları değiştirin.', 'warn'); return; }
        await removeModel(m.id); renderCatalog();
      } }, '✕')));
  }
  const asel = $('#autoModel'), av = asel.value || 'auto';
  catalogOptions(asel, av);
  asel.prepend(h('option', { value: 'auto', selected: av === 'auto' }, '⭐ Otomatik: en uygun model ve maliyet'));
  if (av === 'auto') asel.value = 'auto';
}

async function editModel(m) {
  const isNew = !m;
  m = m || { id: uid('model'), name: 'Yeni model', category: catFilter === 'hepsi' ? 'depo' : catFilter, type: 'dome', resW: 2560, resH: 1440, hfov: 90, vfov: 50, range: 30, bitrate: 3 };
  const r = await ask({
    title: isNew ? 'Yeni kamera modeli' : 'Modeli düzenle',
    fields: [
      { key: 'name', label: 'Ad', value: m.name },
      { key: 'category', label: 'Kategori', type: 'select', value: m.category, options: CATEGORIES.map((c) => [c.id, c.name]) },
      { key: 'type', label: 'Tip', type: 'select', value: m.type, options: TYPES },
      { key: 'resW', label: 'Yatay çözünürlük (px)', type: 'number', value: m.resW },
      { key: 'resH', label: 'Dikey çözünürlük (px)', type: 'number', value: m.resH },
      { key: 'hfov', label: 'Yatay görüş açısı (°) – 360 = balıkgözü', type: 'number', value: m.hfov },
      { key: 'vfov', label: 'Dikey görüş açısı (°)', type: 'number', value: m.vfov },
      { key: 'range', label: 'Menzil (m)', type: 'number', value: m.range },
      { key: 'bitrate', label: 'Kayıt bit hızı (Mbps)', type: 'number', step: 0.1, value: m.bitrate },
      { key: 'dori', label: 'Üretici DORI (m): Algılama, Gözlem, Tanıma, Tanımlama – boşsa açıdan hesaplanır', value: (m.dori || []).join(', ') },
      { key: 'price', label: 'Birim fiyat (₺)', type: 'number', step: 50, value: m.price ?? 3000 },
      { key: 'ref', label: 'Kaynak / referans model', value: m.ref || '' },
    ],
    ok: 'Kaydet',
  });
  if (!r) return;
  const dori = String(r.dori || '').split(/[,;\s]+/).map(parseFloat).filter((v) => v > 0);
  const nm = { ...m, ...r, hfov: clamp(r.hfov || 90, 5, 360), vfov: clamp(r.vfov || 50, 3, 180), dori: dori.length >= 3 ? dori : undefined };
  await upsertModel(nm);
  renderCatalog(); refreshCameras(); recompute(); renderCamForm();
}

// ------------------------------------------------------------------ yürüme modu
function entrancePos() {
  // planın güney ortasına en yakın, duvardan en az 40 cm uzak iç nokta; kuzeye bakar
  const b = model.bounds;
  const { W, H, mask, cell, x0, y0 } = grid;
  const notIn = new Uint8Array(W * H);
  for (let i = 0; i < notIn.length; i++) notIn[i] = mask[i] === 1 ? 0 : 1;
  const need = Math.ceil(0.4 / cell);
  const d = chebDist(notIn, W, H, need + 1, true);
  const tx = (b.minx + b.maxx) / 2, ty = b.miny, top = y0 + H * cell;
  let best = null, bd = Infinity;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 1 || d[i] < need) continue;
    const x = x0 + ((i % W) + 0.5) * cell, y = top - (Math.floor(i / W) + 0.5) * cell;
    const dd = Math.hypot(x - tx, y - ty);
    if (dd < bd) { bd = dd; best = { x, y, yaw: 90 }; }
  }
  return best || { x: tx, y: (b.miny + b.maxy) / 2, yaw: 90 };
}

/** Yürürken geçilemeyenler: duvarlar, parapet, cam, dolu engeller; ayrıca (low) eşyalar. */
function walkLevel(m, furniture, dz, floor, active) {
  const walk = m.walls.filter((w) => w.kind !== 'lintel').concat(m.glass || []), base = wallsToSegs(walk), extra = [], low = [];
  const hs = new Set([...(m.holes || []), ...(m.tall || []).map((q) => q.poly)]);
  const ring = (p, to) => p.forEach((a, i) => { const q = p[(i + 1) % p.length]; to.push(a[0], a[1], q[0], q[1]); });
  for (const p of m.solids || []) if (!hs.has(p)) ring(p, extra);
  for (const it of furniture || []) if (!ITEMS[it.type]?.flat && it.type !== 'agac') ring(furnPoly(it, -0.03), low);
  const segsAll = new Float64Array(base.length + extra.length); segsAll.set(base); segsAll.set(extra, base.length);
  return { z: dz, H: +floor.h || 3, segs: segsAll, low, stairs: m.stairs || [], holes: m.holes || [], inside: dz + floorElev(S.floorId) > 0.5 ? (x, y) => !m.outside(x, y) : null, floor, active };
}

function walkLevels() {
  const e0 = floorElev(S.floorId);
  return S.floors.map((f) => {
    if (f.id === S.floorId) return walkLevel(model, S.analysis.furniture, 0, f, true);
    const c = floorCtx(f); return c ? walkLevel(c.model, S.floorStore[f.id].furniture, floorElev(f.id) - e0, f, false) : null;
  }).filter(Boolean);
}

function enterWalk() {
  if (!model || !grid) { toast('Önce 1. adımda planı ekleyin.', 'warn'); return; }
  smart.stop(true); setMainView('3d');
  setTool('orbit'); smart.layer.showBadges(false);
  updateContext();
  const pos = S.walkPos && !(S.walkPos.z > 0.1) && maskAt(S.walkPos.x, S.walkPos.y) === 1 ? { ...S.walkPos, z: 0 } : entrancePos();
  viewer.enterWalk(pos, walkLevels(), 1.68); // 1,80 m boyunda kişinin göz hizası
  $('#walkHud').hidden = false;
  $('#dock').hidden = true;
  $('#legend').hidden = true;
  $('#hint').hidden = true;
  updateWalkHud({ ...pos, dist: 0 });
}

function exitWalk() {
  viewer.exitWalk(); smart.draw();
  $('#walkHud').hidden = true;
  $('#dock').hidden = !model || mainView !== '3d';
  $('#legend').hidden = !model || mainView !== '3d';
  $('#hint').hidden = mainView !== '3d';
}

/** Kişinin durduğu noktayı hangi kameraların, hangi seviyede gördüğü. */
function updateWalkHud(p) {
  if (!p) return;
  S.walkPos = { x: p.x, y: p.y, z: p.z || 0, yaw: p.yaw };
  const el = $('#walkSeen'), e0 = floorElev(S.floorId), seen = [];
  const lv = S.floors.reduce((b, f) => (Math.abs(floorElev(f.id) - e0 - (p.z || 0)) < Math.abs(floorElev(b.id) - e0 - (p.z || 0)) ? f : b), S.floors[0]);
  const ctx = lv.id === S.floorId ? { cams: S.cameras, segs } : floorCtx(lv);
  for (const c of ctx?.cams || []) {
    const m = effModel(c.modelId);
    if (!seesPoint(c, m, p.x, p.y, S.analysis.targetH, ctx.segs)) continue;
    const l = doriClass(pixelDensity(m, Math.hypot(p.x - c.x, p.y - c.y), c.height, S.analysis.targetH));
    if (l) seen.push(`${c.name} (${t(l.name)})`);
  }
  $('#walkInfo').textContent = `${lv.name} · ${fmt(p.dist || 0, 1)} m · ${Math.round((p.dist || 0) / 0.72)} adım`;
  const any = ctx?.cams?.length;
  el.className = seen.length ? '' : any ? 'blind' : 'none';
  el.textContent = seen.length ? `👁 Burada sizi görenler: ${seen.join(', ')}` : any ? '⚠ Burası kör nokta: hiçbir kamera sizi görmüyor' : '';
}

viewer.on('walkmove', (p) => updateWalkHud(p));

function placeFromWalk() {
  const pk = viewer.centerPick();
  if (!pk) { toast('Bir duvara ya da zemine bakın.', 'warn'); return; }
  const p = viewer.walk;
  if (Math.abs(p.z) > 0.6) { toast('Kamera, seçili kata eklenir. Bu kata kamera koymak için üstten katı seçin.', 'warn', 5000); return; }
  const wallH = wallHeight();
  // duvarda yükseğe bakıldıysa o yükseklik, göz hizasına bakıldıysa standart montaj yüksekliği; zemine bakıldıysa tavan
  const height = pk.wall ? (pk.hitH >= 2.2 ? Math.min(pk.hitH, wallH - 0.1) : clamp(wallH - 0.3, 2.2, 6)) : wallH - 0.1;
  let x = pk.x, y = pk.y;
  if (!pk.wall) { /* zemine bakıldıysa tavana as */ }
  const dist = Math.max(0.5, Math.hypot(p.x - x, p.y - y));
  const m = getModel(selModelId);
  const yaw = Math.round(((Math.atan2(p.y - y, p.x - x) * 180) / Math.PI + 360) % 360);
  const tilt = m.hfov >= 359.9 ? 90 : Math.round(clamp((Math.atan2(height - 1.0, dist) * 180) / Math.PI + 5, 5, 70));
  const cam = newCamera({ x, y }, { height: +height.toFixed(2), yaw, tilt });
  S.cameras.push(cam);
  S.selectedId = cam.id;
  afterAdd(cam);
  refreshCameras(); recompute(); renderCamForm();
  toast(`${cam.name} eklendi (${m.name}); size doğru bakıyor.`, 'ok');
}

// ------------------------------------------------------------------ analiz
function renderStats() {
  const box = $('#statsBox');
  box.innerHTML = '';
  const leg = $('#legend');
  leg.innerHTML = '';
  if (!cov) { box.append(h('div', { class: 'lead' }, 'Analiz için önce planı ekleyin ve kamera yerleştirin.')); leg.hidden = true; return; }
  const st = cov.stats;
  const req = DORI.find((l) => l.min === S.analysis.requiredPpm) || DORI[2];
  const ring = h('div', { class: 'ring', style: { '--p': Math.round(st.coveragePct) } });
  box.append(h('div', { class: 'cards' },
    h('div', { class: 'card big' }, ring, h('div', {}, h('span', {}, 'İç mekân kapsaması'), h('b', {}, `%${fmt(st.coveragePct, 1)}`))),
    h('div', { class: 'card bad' }, h('span', {}, 'Kör nokta'), h('b', {}, `${fmt(st.blindArea, 1)} m²`)),
    h('div', { class: 'card' }, h('span', {}, `${req.name} seviyesinde`), h('b', {}, `%${fmt(st.requiredPct, 1)}`)),
    st.outdoorArea > 0 ? h('div', { class: 'card' }, h('span', {}, 'Dış çevre kapsaması'), h('b', {}, `%${fmt(st.outdoorPct, 1)}`)) : null,
    h('div', { class: 'card' }, h('span', {}, 'İzlenen iç alan'), h('b', {}, `${fmt(st.interiorArea, 1)} m²`))));
  if (grid.leak) box.append(h('div', { class: 'warn-text small' }, '⚠ İç alan otomatik bulunamadı (dış duvarda çok geniş boşluk). Gelişmiş ayarlardan "Kapı boşluğu kapatma" değerini artırın.'));
  const tbl = h('details', { class: 'adv' }, h('summary', {}, 'Seviyelere göre alan'));
  const lv = h('div', { class: 'levels' });
  for (const l of DORI) lv.append(h('div', { class: 'lv' }, h('span', { class: 'sw', style: { background: `rgb(${l.color})` } }), h('span', {}, `${l.name}${l.key !== 'weak' ? ` (≥${l.min} px/m)` : ''}`), h('b', {}, `${fmt(st.levels[l.key], 1)} m²`)));
  lv.append(h('div', { class: 'lv' }, h('span', { class: 'sw', style: { background: `rgb(${BLIND_COLOR})` } }), h('span', {}, 'Kör nokta'), h('b', {}, `${fmt(st.blindArea, 1)} m²`)));
  lv.append(h('div', { class: 'lv' }, h('span', {}), h('span', { class: 'muted' }, 'Birden fazla kameranın gördüğü'), h('b', {}, `${fmt(st.multiArea, 1)} m²`)));
  tbl.append(lv);
  box.append(tbl);
  leg.hidden = mainView !== '3d' || viewer.walk.on;
  leg.append(h('div', { class: 'leg-title' }, `Kapsama %${fmt(st.coveragePct, 1)} · Kör nokta ${fmt(st.blindArea, 1)} m²`));
  for (const l of DORI.slice(0, 4)) leg.append(h('span', { class: 'lv' }, h('span', { class: 'sw', style: { background: `rgb(${l.color})` } }), l.name));
  leg.append(h('span', { class: 'lv' }, h('span', { class: 'sw', style: { background: `rgb(${BLIND_COLOR})` } }), 'Kör nokta'));
}

function bindAnalysis() {
  const a = S.analysis;
  a.entrances = a.entrances || [];
  a.plates = a.plates || [];
  a.racks = a.racks || [];
  for (const k of ['furniture', 'stairs', 'zones', 'smart']) a[k] = a[k] || [];
  bindQuote();
  $('#lookWall').value = S.look.wall; $('#lookRoof').value = S.look.roof; $('#lookRoofC').value = S.look.roofColor; $('#lookType').value = S.look.type;
  S.report.prices = { ...DEFAULT_PRICES, ...(S.report.prices || {}) };
  $('#chkPrivacy').checked = a.privacy !== false;
  $('#chkBedrooms').checked = !!a.bedrooms;
  $('#chkNight').checked = !!a.night;
  viewer.setNight(!!a.night);
  $('#repDays').value = S.report.days; $('#repHours').value = S.report.hours; $('#repMotion').value = S.report.motionPct || 100;
  $('#chkCables').checked = S.report.showCables !== false;
  $('#priceBox').innerHTML = '';
  bindCabMode();
  const req = $('#reqLevel');
  req.innerHTML = '';
  for (const l of DORI.slice(0, 4)) req.append(h('option', { value: l.min, selected: l.min === a.requiredPpm }, `${l.name} (≥${l.min} px/m)`));
  req.onchange = () => { a.requiredPpm = parseFloat(req.value); recompute(); };
  $('#targetH').value = a.targetH;
  $('#targetH').onchange = () => { a.targetH = parseFloat($('#targetH').value) || 0; recompute(); renderCamForm(); };
  $('#closeGap').value = a.closeGap;
  $('#closeGap').onchange = () => { a.closeGap = parseFloat($('#closeGap').value) || 0; rebuildGrid(); recompute(); };
  $('#cellSize').value = a.cell;
  $('#cellSize').onchange = () => { a.cell = $('#cellSize').value; rebuildGrid(); recompute(); };
  $('#chkCoverage').checked = a.showCoverage;
  $('#chkCoverage').onchange = () => { a.showCoverage = $('#chkCoverage').checked; viewer.setCoverageVisible(a.showCoverage); };
  $('#chkLines').checked = a.showLines;
  $('#chkLines').onchange = () => { a.showLines = $('#chkLines').checked; viewer.setLinesVisible(a.showLines); };
  $('#chkOutdoor').checked = a.outdoor > 0;
  $('#outdoorRow').hidden = !(a.outdoor > 0);
  $('#outdoorM').value = a.outdoor || 6;
  $('#chkOutdoor').onchange = () => { a.outdoor = $('#chkOutdoor').checked ? parseFloat($('#outdoorM').value) || 6 : 0; $('#outdoorRow').hidden = !a.outdoor; rebuildGrid(); recompute(); };
  $('#outdoorM').onchange = () => { if ($('#chkOutdoor').checked) { a.outdoor = parseFloat($('#outdoorM').value) || 6; rebuildGrid(); recompute(); } };
}

/** Otomatik modda aday modeller: iç mekân modelleri, dış çevre açıksa dış mekân modelleri de. */
function autoModels() {
  const v = $('#autoModel').value;
  if (v !== 'auto') return [getModel(v)];
  // seçili kategori sekmesi (Ev / Depo) iç mekân adaylarını belirler; "Hepsi"nde tüketici Wi-Fi küp kameralar hariç
  const inCat = (m) => (catFilter === 'ev' || catFilter === 'depo' ? m.category === catFilter : m.category !== 'dis' && m.type !== 'cube');
  return getCatalog().filter((m) => !(S.analysis.noWifi && m.wifi)).filter((m) => (m.category === 'dis' ? S.analysis.outdoor > 0 || catFilter === 'dis' : inCat(m)));
}

const PRIV_TOL = 0.02; // m²: ızgara yuvarlamasından büyük her görüş ihlal sayılır
/** Kamera mahremiyet alanını görüyor mu (analiz ızgarasında, kapı aralıkları dahil)? */
function seesPrivate(cam, m) {
  const pm = site.privacy?.any ? site.privacy.mask : null;
  if (!pm) return false;
  let n = 0;
  rasterCamera(grid, cam, m, segs, S.analysis.targetH, (i) => { if (pm[i]) n++; });
  return n * grid.cell * grid.cell > PRIV_TOL;
}

/** Optimizasyona saha kuralları: mahremiyet, girişlerde yüz tanımlama, kablo maliyeti. */
function autoSiteOpts(mountH) {
  const pv = site.privacy?.any ? site.privacy : null;
  const exclude = pv ? (x, y) => {
    const gx = Math.floor((x - grid.x0) / grid.cell), gy = Math.floor((grid.y0 + grid.H * grid.cell - y) / grid.cell);
    return gx >= 0 && gy >= 0 && gx < grid.W && gy < grid.H && pv.mask[gy * grid.W + gx] === 1;
  } : null;
  // yüksek montajda (depo) yüz tanımlanamaz: girişlere sonradan baş hizasında ayrı kamera eklenir
  const entranceZones = mountH > 3.5 ? [] : (model ? listEntrances(model, S.analysis.entrances) : []).map((e) => ({ x: e.x, y: e.y, r: 1.0 }));
  let cableLen = null;
  if (R) {
    const cab = cabinetFor(camsForRouting());
    const gx = Math.max(0, Math.min(R.W - 1, Math.floor((cab.x - R.x0) / R.cell))), gy = Math.max(0, Math.min(R.H - 1, Math.floor((R.top - cab.y) / R.cell)));
    const D = distanceField(R, gy * R.W + gx);
    const ceil = wallHeight();
    cableLen = (x, y) => {
      const cx = Math.max(0, Math.min(R.W - 1, Math.floor((x - R.x0) / R.cell))), cy = Math.max(0, Math.min(R.H - 1, Math.floor((R.top - y) / R.cell)));
      return D[cy * R.W + cx] * 1.05 + Math.max(0.3, ceil - 1) + Math.max(0.3, ceil - mountH) + 2.5;
    };
  }
  const p = S.report.prices;
  return { veto: seesPrivate, exclude, entranceZones, cableLen, cablePrice: p.cat6Box / BOX_M + p.laborM + p.trayM * 0.5, extenderCost: p.sw8, lights: model ? lightSources(model) : [] };
}

/** Optimizasyon kaba ızgarada çalışır; sonuç ince ızgarada ölçülür ve hedefin altındaysa eksik kalan yer tamamlanır. */
async function placeToTarget(opts, target) {
  opts = { ...opts, cache: {} };
  const res = await autoPlace(opts);
  const base = opts.keepExisting ? opts.existing : [];
  const exclude = site.privacy?.any ? site.privacy.mask : null;
  const real = () => computeCoverage(grid, segs, [...base, ...res.cameras], effModel, { targetH: opts.targetH, requiredPpm: opts.requiredPpm, exclude }).stats.requiredPct;
  let got = real();
  for (let k = 0; k < 4 && got < target && res.cameras.length < opts.maxCams; k++) {
    const add = await autoPlace({ ...opts, existing: [...base, ...res.cameras], keepExisting: true, maxCams: 1, targetPct: 100, minGainM2: 0.4,
      budget: opts.budget > 0 ? opts.budget - res.cost : 0 });
    if (!add.cameras.length || (opts.budget > 0 && opts.budget - res.cost <= 0)) break;
    res.cameras.push(...add.cameras);
    const now = real();
    if (now <= got + 0.05) { res.cameras.splice(-add.cameras.length); break; }
    got = now;
    for (const f of ['cost', 'camCost', 'installCost', 'cableCost']) res[f] += add[f];
    for (const [id, n] of Object.entries(add.byModel)) res.byModel[id] = (res.byModel[id] || 0) + n;
  }
  res.realPct = got;
  return res;
}

async function runAuto() {
  if (!model) { toast('Önce bir plan açın.', 'warn'); return; }
  const tiltV = $('#autoTilt').value.trim();
  const opts = {
    walls: model.walls, segs, bounds: model.bounds, areas: model.areas, solids: model.solids, closeGap: S.analysis.closeGap,
    outdoor: S.analysis.outdoor || 0, existing: S.cameras, keepExisting: $('#autoKeep').checked, getModel, models: autoModels(),
    mountH: parseFloat($('#autoHeight').value) || 2.8, tilt: tiltV === '' ? null : clamp(parseFloat(tiltV) || 0, 0, 90),
    // optimizasyon ızgarası analizden biraz kaba olduğu için hedefe küçük bir pay eklenir
    requiredPpm: S.analysis.requiredPpm, targetPct: Math.min(100, (parseFloat($('#autoTarget').value) || 95) + 1),
    maxCams: parseInt($('#autoMax').value, 10) || 16, targetH: S.analysis.targetH,
    budget: parseFloat($('#autoBudget').value) || 0, perCamCost: parseFloat($('#autoInstall').value) || 0,
    onProgress: (tx) => { $('#busyText').textContent = t(tx); },
    ...autoSiteOpts(parseFloat($('#autoHeight').value) || 2.8),
  };
  if (S.analysis.night) opts.models = opts.models.map(nightModel);
  busy(true, 'Aday konumlar hazırlanıyor…');
  await new Promise((r) => setTimeout(r, 30));
  try {
    const res = await placeToTarget(opts, parseFloat($('#autoTarget').value) || 95);
    if (!opts.keepExisting) S.cameras = [];
    for (const c of res.cameras) { c.name = uniqueName('A'); S.cameras.push(c); }
    // plaka okuma noktaları: okunamayanlara özel kamera
    const pl = evalPlates(S.analysis.plates || [], S.cameras, effModel, segs, { night: S.analysis.night });
    pl.forEach((p, k) => { if (!p.ok) { const c = suggestPlateCam(k, true); if (c) { res.cameras.push(c); res.byModel[c.modelId] = (res.byModel[c.modelId] || 0) + 1; } } });
    // girişler: yüz tanımlanmayanlara baş hizasına yakın ayrı kamera
    site.entrances = evalEntranceFaces(listEntrances(model, S.analysis.entrances), grid, S.cameras, effModel, segs, decisionFocal);
    site.entrances.forEach((e, k) => { if (!e.ok && !e.noDir) { const c = suggestEntranceCam(k, true); if (c) { res.cameras.push(c); res.byModel[c.modelId] = (res.byModel[c.modelId] || 0) + 1; } } });
    S.selectedId = res.cameras[0]?.id || S.selectedId;
    refreshCameras(); recompute(); renderCamForm(); renderBom();
    renderAutoResult(res);
    toast(res.cameras.length ? `${res.cameras.length} kamera önerildi.` : 'Yeni kamera kapsamayı artırmıyor ya da hedef zaten sağlanmış.', res.cameras.length ? 'ok' : 'warn', 5000);
  } catch (e) { toast(`Otomatik yerleştirme hatası: ${e.message}`, 'error'); }
  busy(false);
}

// ------------------------------------------------------------------ senaryo karşılaştırma
let scenarios = [];

/** Bir kamera yerleşiminin bütün göstergeleri: kapsama, girişler, plakalar, gece, kablo, cihazlar, teklif. */
function evaluateLayout(cams) {
  const exclude = site.privacy?.any ? site.privacy.mask : null;
  const base = computeCoverage(grid, segs, cams, effModel, { targetH: S.analysis.targetH, requiredPpm: S.analysis.requiredPpm, exclude });
  const recog = computeCoverage(grid, segs, cams, effModel, { targetH: S.analysis.targetH, requiredPpm: 125, exclude });
  const night = computeCoverage(grid, segs, cams, (id) => nightModel(getModel(id)), { targetH: S.analysis.targetH, requiredPpm: S.analysis.requiredPpm, exclude });
  const ents = evalEntranceFaces(listEntrances(model, S.analysis.entrances), grid, cams, effModel, segs, decisionFocal);
  const entOk = ents.filter((e) => e.ok).length;
  const pl = evalPlates(S.analysis.plates || [], cams, effModel, segs, { night: S.analysis.night });
  const rc = cams.map((c) => ({ ...c, wifi: !!getModel(c.modelId).wifi }));
  const cab = cabinetFor(rc);
  const cb = rc.some((c) => !c.wifi) ? routeCables(R, rc, cab, { ceilH: wallHeight() }) : null;
  const rsw = cb ? suggestSwitches(R, cb) : [];
  const sy = sizeSystem(cams, getModel, S.report);
  const total = quoteLines(cams, sy, cb, rsw).reduce((a, l) => a + l.total, 0);
  return { cams, base: base.stats, recog: recog.stats, night: night.stats, ents: ents.length, entOk, plates: pl.length, platesOk: pl.filter((p) => p.ok).length, cable: cableTotals(cb), sys: sy, total, privacy: Object.keys(base.privacyHits || {}).length };
}

async function runScenarios() {
  if (!model) { toast('Önce bir plan açın.', 'warn'); return; }
  const all = autoModels();
  const hi = all.filter((m) => !m.wifi && m.resW * m.resH >= 2560 * 1440);
  const defs = [
    { key: 'eko', name: 'Ekonomik', target: 90, models: all, note: '%90 kapsama, en ucuz modeller' },
    { key: 'den', name: 'Dengeli', target: 95, models: all, note: '%95 kapsama' },
    { key: 'yuk', name: 'Yüksek güvenlik', target: 99, models: hi.length ? hi : all, ppm: Math.max(125, S.analysis.requiredPpm), note: '%99, tanıma seviyesi, 4MP+' },
  ];
  busy(true, 'Senaryolar hesaplanıyor…');
  await new Promise((r) => setTimeout(r, 30));
  scenarios = [];
  try {
    for (const d of defs) {
      $('#busyText').textContent = `${t(d.name)}…`;
      const mountH = parseFloat($('#autoHeight').value) || 2.8;
      const res = await placeToTarget({
        walls: model.walls, segs, bounds: model.bounds, areas: model.areas, solids: model.solids, closeGap: S.analysis.closeGap,
        outdoor: S.analysis.outdoor || 0, existing: [], keepExisting: false, getModel,
        models: S.analysis.night ? d.models.map(nightModel) : d.models, mountH, tilt: null,
        requiredPpm: d.ppm || S.analysis.requiredPpm, targetPct: d.target + 1, maxCams: Math.max(parseInt($('#autoMax').value, 10) || 16, 24),
        targetH: S.analysis.targetH, budget: 0, perCamCost: S.report.prices.installCam, ...autoSiteOpts(mountH),
      }, d.target);
      const cams = res.cameras.map((c, k) => ({ ...c, name: `${d.key === 'eko' ? 'E' : d.key === 'den' ? 'D' : 'Y'}${k + 1}` }));
      // plaka noktaları
      for (const p of S.analysis.plates || []) {
        if (evalPlates([p], cams, effModel, segs, { night: S.analysis.night })[0].ok) continue;
        const so = autoSiteOpts(3.5);
        const outside = maskAt(p.x, p.y) !== 1;
        const ms = getCatalog().filter((m) => m.hfov < 359.9 && !m.wifi && (!outside || m.category === 'dis'));
        const pc = solvePlate(p, ms, segs, { mountH: 3.5, night: S.analysis.night, okAt: (x, y) => maskAt(x, y) !== 2, cost: (m, x, y) => (+m.price || 3000) + (so.cableLen ? so.cablePrice * so.cableLen(x, y) : 0) });
        if (pc) cams.push({ id: uid('cam'), name: `LPR${cams.length + 1}`, ...pc, auto: true });
      }
      for (const e of evalEntranceFaces(listEntrances(model, S.analysis.entrances), grid, cams, effModel, segs, decisionFocal)) {
        if (e.ok || e.noDir) continue;
        const ec = entranceCamFor(e);
        if (ec) cams.push({ id: uid('cam'), name: `G${cams.length + 1}`, ...ec, auto: true });
      }
      scenarios.push({ ...d, ...evaluateLayout(cams) });
      await new Promise((r) => setTimeout(r, 0));
    }
    renderScenarios();
  } catch (e) { toast(`Senaryo hatası: ${e.message}`, 'error'); }
  busy(false);
}

function renderScenarios() {
  const box = $('#scenBox');
  box.innerHTML = '';
  if (!scenarios.length) return;
  const bestOf = (f, max = true) => { const v = scenarios.map(f); const b = max ? Math.max(...v) : Math.min(...v); return v.map((x) => x === b); };
  const row = (label, f, fmtf, max) => {
    const best = max === undefined ? scenarios.map(() => false) : bestOf(f, max);
    return h('tr', {}, h('td', {}, label), ...scenarios.map((sc, k) => h('td', { class: best[k] ? 'best' : '' }, fmtf(f(sc), sc))));
  };
  const lvl = DORI.find((l) => l.min === S.analysis.requiredPpm) || DORI[2];
  box.append(h('table', { class: 'tbl scen-tbl' },
    h('tr', {}, h('th', {}, ''), ...scenarios.map((sc) => h('th', { title: t(sc.note) }, sc.name))),
    row('Kamera', (sc) => sc.cams.length, (v) => String(v), false),
    row(`Kapsama (${lvl.name})`, (sc) => sc.base.requiredPct, (v) => `%${fmt(v, 1)}`, true),
    row('Tanıma seviyesi (≥125)', (sc) => sc.recog.requiredPct, (v) => `%${fmt(v, 1)}`, true),
    row('Kör nokta', (sc) => sc.base.blindArea, (v) => `${fmt(v, 1)} m²`, false),
    row('Gece kapsama', (sc) => sc.night.coveragePct, (v) => `%${fmt(v, 1)}`, true),
    sc0Has('ents') ? row('Girişte yüz', (sc) => sc.entOk, (v, sc) => `${v}/${sc.ents}`, true) : null,
    sc0Has('plates') ? row('Plaka okuma', (sc) => sc.platesOk, (v, sc) => `${v}/${sc.plates}`, true) : null,
    row('Kablo', (sc) => sc.cable.total, (v) => `${fmt(v, 0)} m`, false),
    row('NVR / disk', (sc) => 0, (v, sc) => `${sc.sys.nvr.ch} kanal · ${sc.sys.disk.count}×${sc.sys.disk.tb} TB`),
    row('Toplam teklif', (sc) => sc.total, (v) => money(v), false),
    h('tr', {}, h('td', {}), ...scenarios.map((sc, k) => h('td', {}, h('button', { class: 'small primary', onclick: () => applyScenario(k) }, 'Uygula'))))));
  box.append(h('div', { class: 'hint' }, 'Yeşil: o satırdaki en iyi değer. Fiyatlar birim fiyat tablosundan; "Uygula" mevcut kameraları seçilen senaryoyla değiştirir.'));
}
function sc0Has(k) { return scenarios.some((sc) => sc[k] > 0); }

async function applyScenario(k) {
  const sc = scenarios[k];
  if (!sc) return;
  if (S.cameras.length && !(await confirmBox(t('Senaryoyu uygula'), t('Mevcut kameralar seçilen senaryonun kameralarıyla değiştirilsin mi?'), t('Uygula')))) return;
  S.cameras = sc.cams.map((c) => ({ ...c }));
  S.selectedId = S.cameras[0]?.id || null;
  refreshCameras(); recompute(); renderCamForm(); renderBom();
  toast(`${t(sc.name)} senaryosu uygulandı: ${S.cameras.length} kamera, ${money(sc.total)}.`, 'ok', 5000);
}

function money(v) { return `${fmt(v, Math.abs(v % 1) > 0.004 ? 2 : 0)} ₺`; }

function renderAutoResult(res) {
  const box = $('#autoResult');
  box.innerHTML = '';
  if (!res || !res.cameras.length) return;
  const st = cov?.stats;
  const covPct = st ? st.requiredPct : res.pct;
  box.append(h('div', { class: 'auto-res' },
    h('div', { class: 'ar-big' },
      h('div', {}, h('b', {}, String(S.cameras.length)), h('span', {}, 'kamera')),
      h('div', {}, h('b', {}, `%${fmt(covPct, 1)}`), h('span', {}, 'kapsama')),
      h('div', {}, h('b', {}, st ? `${fmt(st.blindArea, 1)} m²` : `%${fmt(100 - covPct, 1)}`), h('span', {}, 'kör nokta')),
      h('div', {}, h('b', {}, money(res.cost)), h('span', {}, 'tahmini maliyet'))),
    h('div', { class: 'muted small' }, `Kameralar ${money(res.camCost)} + kurulum ${money(res.installCost)} + kablo ${money(res.cableCost || 0)}`),
    res.entrancesOk === false ? h('div', { class: 'muted small' }, '⚠ Bazı girişlerde yüz tanımlama sağlanamadı (kamera sınırı / bütçe).') : null,
    h('div', { class: 'chips' }, ...Object.entries(res.byModel).map(([id, n]) => { const m = getModel(id); return h('span', { class: 'chip' }, icon(m.type, 14, catColor(m)), ` ${n} × ${m.name}`); })),
    h('div', { class: 'muted small' }, 'Kapsama, seçili seviyeye (analiz ayarları) göre hesaplanır. Bir kamerayı taşımak için 3B görünümde sürükleyin; yönünü kamera panelinden çevirin.')));
}

// ------------------------------------------------------------------ rapor
function nvrPrice(nv) { const p = S.report.prices; return nv.ch <= 8 ? p.nvr8 : nv.ch <= 16 ? p.nvr16 : p.nvr32; }
function swPrice(ports) { const p = S.report.prices; return ports <= 8 ? p.sw8 : ports <= 16 ? p.sw16 : p.sw24; }
function camName(id) {
  const c = S.cameras.find((x) => x.id === id);
  if (c) return S.floors.length > 1 ? `${floorName()} / ${c.name}` : c.name;
  for (const f of S.floors) {
    const o = S.floorStore[f.id]?.cameras?.find((x) => x.id === id);
    if (o) return `${f.name} / ${o.name}`;
  }
  return '?';
}

function cableTotals(cb) {
  if (cb === undefined) cb = cabling;
  if (!cb) return { total: 0, boxes: 0, tray: 0, longest: 0, holes: 0, over: [] };
  const total = cb.routes.reduce((a, r) => a + r.link, 0);
  return {
    total, boxes: Math.ceil(total / BOX_M), tray: cb.trayLen, holes: cb.holes,
    longest: Math.max(0, ...cb.routes.map((r) => r.link)), over: cb.routes.filter((r) => !r.ok),
  };
}

/** Altyapı özeti: kabin, kablo, NVR, disk, PoE, UPS. */
function renderInfra() {
  const box = $('#infraBox');
  if (!box) return;
  box.innerHTML = '';
  if (!building?.allCams.length || !sys) { box.append(h('div', { class: 'muted small' }, 'Kamera eklendikçe kablo güzergâhı ve cihaz seçimi burada hesaplanır.')); return; }
  const ct = cableTotals(building.combined);
  if (S.floors.length > 1) box.append(h('div', { class: 'muted small' }, `Bina toplamı: ${S.floors.length} kat, ${building.allCams.length} kamera, dikey şaft ${fmt(building.riserLen, 1)} m (NVR: ${floorName(building.cabFloorId)})`));
  const nv = sys.nvr;
  box.append(h('div', { class: 'infra-grid' },
    h('div', {}, h('b', {}, `${fmt(ct.total, 0)} m`), h('span', {}, `Cat6 kablo · ${ct.boxes} kutu`)),
    h('div', {}, h('b', {}, `${fmt(ct.tray, 0)} m`), h('span', {}, `kablo kanalı / tava · ${ct.holes} duvar geçişi`)),
    h('div', {}, h('b', { class: ct.longest > LINK_MAX ? 'ent-bad' : '' }, `${fmt(ct.longest, 1)} m`), h('span', {}, `en uzun hat (sınır ${LINK_MAX} m)`)),
    h('div', {}, h('b', {}, `${sys.nvrCount > 1 ? `${sys.nvrCount} × ` : ''}${nv.id}`), h('span', {}, `${nv.ch} kanal · ${nv.bw} Mbps · ${nv.sata} disk yuvası`)),
    h('div', {}, h('b', {}, `${sys.disk.count} × ${sys.disk.tb} TB`), h('span', {}, `gerekli ${fmt(sys.needTB, 1)} TB · ~${fmt(sys.retentionDays, 0)} gün kayıt`)),
    h('div', {}, h('b', {}, `${fmt(sys.poeW, 1)} W`), h('span', {}, `PoE yükü · NVR'de ${sys.onNvr} kamera / ${nv.poeBudget * sys.nvrCount} W`)),
    h('div', {}, h('b', {}, `${fmt(sys.bwMbps, 0)} Mbps`), h('span', {}, `toplam kayıt bant genişliği`)),
    h('div', {}, h('b', {}, sys.switches.length ? sys.switches.map((p) => `${p}p`).join(' + ') : '—'), h('span', {}, sys.switches.length ? `kabinde ek PoE switch · ≥${sys.switchBudget} W` : 'ek switch gerekmiyor')),
    h('div', {}, h('b', {}, `${sys.ups} VA`), h('span', {}, `UPS (yaklaşık, ~${fmt(sys.loadW, 0)} W yük)`))));
  const rsAll = building.remoteAll;
  if (rsAll.length) box.append(h('div', { class: 'muted small' }, `90 m'yi aşan hatlar için ${rsAll.length} ara PoE switch önerildi (3B'de yeşil kutu): ${rsAll.map((w) => w.cams.map(camName).join(', ')).join(' · ')}`));
  if (building.combined) {
    const rows = [...building.combined.routes].sort((a, b) => b.link - a.link).map((r) => h('tr', { class: 'click', onclick: () => { if (S.cameras.some((c) => c.id === r.camId)) selectCam(r.camId); } },
      h('td', {}, camName(r.camId)), h('td', {}, `${fmt(r.link, 1)} m`), h('td', {}, String(r.holes)), h('td', { class: r.ok ? 'ent-ok' : 'ent-bad' }, r.ok ? '✓' : `> ${LINK_MAX} m`)));
    box.append(h('details', { class: 'adv' }, h('summary', {}, 'Kamera kablo listesi'),
      h('table', { class: 'tbl' }, h('tr', {}, h('th', {}, 'Kamera'), h('th', {}, 'Kalıcı hat'), h('th', {}, 'Duvar geçişi'), h('th', {}, 'Durum')), ...rows),
      h('div', { class: 'hint' }, 'Hat = yatay güzergâh (+%5) + tavana çıkış ve iniş + servis payları. ANSI/TIA-568: kalıcı hat ≤ 90 m, yama kablolarıyla kanal ≤ 100 m.')));
  }
}

/** Proje denetimi: gerçek sahada sorun çıkaracak noktaların kontrol listesi. */
function auditItems() {
  if (!model || !cov) return [];
  const items = [];
  const add = (status, title, detail = '', camIds = []) => items.push({ status, title, detail, camIds });
  const st = cov.stats;
  const target = parseFloat($('#autoTarget')?.value) || 95;
  const lvl = DORI.find((l) => l.min === S.analysis.requiredPpm) || DORI[2];
  add(st.requiredPct >= target ? 'ok' : st.requiredPct >= target - 10 ? 'warn' : 'fail', `Kapsama: %${fmt(st.requiredPct, 1)} (${lvl.name} seviyesi, hedef %${target})`, `Kör nokta ${fmt(st.blindArea, 1)} m²`);
  // girişler
  if (!site.entrances.length) add('warn', 'Giriş tanımlı değil', 'Girişte yüz tanımlama kontrol edilemedi. Analiz → Saha kuralları → "Giriş ekle".');
  for (const e of site.entrances) {
    if (e.ok) add('ok', `${e.name}: yüz tanımlanıyor (≥250 px/m, dikey açı ≤30°)`, `Giriş alanının %${fmt(e.pct, 0)}'i tanımlama seviyesinde görülüyor.`);
    else if (e.noDir) add('warn', `${e.name}: içeri giriş yönü belirtilmedi`, 'Yüz tanımlama kontrolü için Analiz → Girişler listesinde 🧭 düğmesiyle yönü verin.');
    else if (e.turned) add('fail', `${e.name}: kamera yüzü karşıdan görmüyor`, 'Kamera içeri giren kişiyi arkadan ya da fazla yandan görüyor. Kamerayı kişinin karşısına koyun (✨ ile önerilir).');
    else if (e.steep) add('fail', `${e.name}: kamera yüze çok yukarıdan bakıyor`, `Çözünürlük yeterli ama dikey açı 30°'yi aşıyor; görüntüde başın tepesi görünür. Girişe ~${ENTRY_H} m yüksekliğe ayrı bir kamera koyun (✨ ile önerilir).`);
    else add('fail', `${e.name}: yüz tanımlanamıyor`, `Giriş alanının %${fmt(e.pct, 0)}'i tanımlama seviyesinde görülüyor.`);
  }
  // yüksek montaj: kameranın altında görülmeyen halka
  const ring = [];
  for (const c of S.cameras) {
    const m = getModel(c.modelId);
    if (m.hfov >= 359.9) continue;
    const b = groundBand(c.height, S.analysis.targetH, c.tilt, m.vfov, m.range);
    if (b.dmin <= 2.5) continue;
    // halkanın başka kameralarca görülmeyen kısmı
    const { W, H, cell, x0, y0, mask } = grid, top = y0 + H * cell, R0 = Math.ceil(b.dmin / cell);
    const cx = Math.floor((c.x - x0) / cell), cy = Math.floor((top - c.y) / cell);
    let blind = 0;
    for (let yy = Math.max(0, cy - R0); yy <= Math.min(H - 1, cy + R0); yy++) for (let xx = Math.max(0, cx - R0); xx <= Math.min(W - 1, cx + R0); xx++) {
      const i = yy * W + xx;
      if (mask[i] === 1 && Math.hypot(xx - cx, yy - cy) * cell < b.dmin && cov.best[i] < S.analysis.requiredPpm) blind++;
    }
    if (blind * cell * cell >= 2) ring.push({ c, d: b.dmin, blind: blind * cell * cell, need: Math.round(Math.min(80, Math.atan2(c.height - S.analysis.targetH, 1.0) / DEG - m.vfov / 2)) });
  }
  if (ring.length) add('warn', `${ring.length} kameranın altında görülmeyen alan var`, `${ring.map((r) => `${camName(r.c.id)}: ${fmt(r.d, 1)} m, ${fmt(r.blind, 1)} m² kör (eğim ${r.c.tilt}°, ~${Math.max(r.c.tilt, r.need)}° önerilir)`).join(', ')}. Yüksek montajda kamerayı daha aşağı eğin ya da alçaltın.`, ring.map((r) => r.c.id));
  // plaka okuma
  for (const p of site.plates) {
    const b = p.best;
    add(p.ok ? 'ok' : 'fail', `Plaka ${p.name}: ${p.ok ? `okunuyor (${camName(b.camId)}, ${Math.round(b.px)} px)` : 'okunamıyor'}`, p.ok ? `Yatay ${Math.round(b.hAng)}°, dikey ${Math.round(b.vAng)}° (sınır 30°)` : (b ? `${camName(b.camId)}: ${b.why.join(', ')}` : 'Kamera yok'), b ? [b.camId] : []);
  }
  // mahremiyet
  const ph = Object.keys(cov.privacyHits || {}).filter((id) => cov.privacyHits[id] > PRIV_TOL);
  if (ph.length) add('fail', 'Mahremiyet ihlali: kamera WC / banyo / soyunma alanını görüyor', ph.map((id) => `${camName(id)} (${fmt(cov.privacyHits[id], 1)} m²)`).join(', '), ph);
  else if (site.privacy?.zones.length) add('ok', 'Mahremiyet alanları korunuyor', site.privacy.zones.map((z) => z.name).join(', '));
  // kablo (tüm bina)
  const ct = cableTotals(building?.combined ?? cabling);
  if (building?.combined) {
    if (ct.over.length) add('fail', `${ct.over.length} kablo hattı 90 m sınırını aşıyor`, `${ct.over.map((r) => `${camName(r.camId)} ${fmt(r.link, 0)} m`).join(', ')} → ara PoE switch önerildi.`, ct.over.map((r) => r.camId));
    else add('ok', `Tüm kablo hatları 90 m sınırı içinde (en uzun ${fmt(ct.longest, 1)} m)`);
  }
  if (sys) {
    const nv = sys.nvr;
    add(sys.bwMbps <= nv.bw * sys.nvrCount ? 'ok' : 'fail', `NVR bant genişliği: ${fmt(sys.bwMbps, 0)} / ${nv.bw * sys.nvrCount} Mbps`);
    add(sys.disk.short ? 'fail' : sys.retentionDays >= S.report.days ? 'ok' : 'warn', `Kayıt süresi: ~${fmt(sys.retentionDays, 0)} gün (istenen ${S.report.days})`, `${sys.disk.count} × ${sys.disk.tb} TB, gerekli ${fmt(sys.needTB, 1)} TB`);
    add('ok', `PoE bütçesi: NVR ${fmt(sys.onNvrW, 1)} / ${nv.poeBudget * sys.nvrCount} W${sys.extCams ? `, ek switch ${fmt(sys.extW, 1)} W` : ''}`, sys.atCount ? `${sys.atCount} kamera PoE+ (802.3at) ister; NVR portları af/at destekler.` : '');
    if (sys.wifiCount) add('info', `${sys.wifiCount} Wi-Fi kamera: priz gerekir`, 'Kablo hesabına girmez; sahada Wi-Fi sinyalini ölçün.');
  }
  // gece
  const night = computeCoverage(grid, segs, S.cameras, (id) => nightModel(getModel(id)), { targetH: S.analysis.targetH, requiredPpm: S.analysis.requiredPpm, exclude: site.privacy?.any ? site.privacy.mask : null });
  const drop = st.coveragePct - night.stats.coveragePct;
  const limited = S.cameras.filter((c) => { const m = getModel(c.modelId); return m.ir && m.ir < Math.min(m.range, 30); });
  add(drop > 5 ? 'warn' : 'ok', `Gece kapsaması: %${fmt(night.stats.coveragePct, 1)} (gündüz %${fmt(st.coveragePct, 1)})`, drop > 5 ? `IR menzili kısa kameralar: ${limited.map((c) => `${c.name} (${getModel(c.modelId).ir} m)`).join(', ')}` : 'IR / ışık menzilleri yeterli.', drop > 5 ? limited.map((c) => c.id) : []);
  // karşı ışık
  const bl = backlightIssues(S.cameras, getModel, model, segs);
  if (bl.length) add('warn', `${bl.length} kamera pencereye / dış kapıya bakıyor (karşı ışık)`, `${bl.map((b) => `${camName(b.camId)}: ${b.kind} ${fmt(b.dist, 1)} m`).join(', ')}. Gündüz siluet görüntü riski: yönü değiştirin ya da WDR'yi açın.`, bl.map((b) => b.camId));
  else add('ok', 'Karşı ışık riski görülmedi');
  // montaj
  const low = lowMounts(S.cameras, getModel, maskAt);
  if (low.length) add('warn', `${low.length} kamera kolay erişilebilir yükseklikte`, `${low.map((l) => `${camName(l.camId)} ${fmt(l.height, 1)} m`).join(', ')} — iç mekân ≥2,4 m, dış mekân ≥3 m önerilir.`, low.map((l) => l.camId));
  // gereksiz kamera
  const redundant = [];
  const entSet = new Set(site.entrances.flatMap((e) => entranceCells(grid, e, 1.0)));
  for (const c of S.cameras) {
    let u = 0, guardsEntrance = false;
    const m = effModel(c.modelId);
    rasterCamera(grid, c, m, segs, S.analysis.targetH, (i, d) => {
      if (cov.count[i] === 1 && grid.mask[i] === 1) u++;
      if (entSet.has(i) && pixelDensity({ ...m, dori: null }, d, c.height, S.analysis.targetH) >= 250) guardsEntrance = true;
    });
    if (!guardsEntrance && u * grid.cell * grid.cell < 1) redundant.push(c.id);
  }
  if (redundant.length) add('warn', `${redundant.length} kameranın tek başına gördüğü alan 1 m²'den az`, `${redundant.map(camName).join(', ')} çıkarılabilir ya da başka yöne çevrilebilir.`, redundant);
  // diğer katlar (özet)
  for (const c of building?.others || []) {
    const st2 = c.cov.stats, nm = c.floor.name;
    add(st2.requiredPct >= target ? 'ok' : st2.requiredPct >= target - 10 ? 'warn' : 'fail', `[${nm}] Kapsama: %${fmt(st2.requiredPct, 1)} (${lvl.name} seviyesi, hedef %${target})`, `Kör nokta ${fmt(st2.blindArea, 1)} m²`);
    const ph2 = Object.keys(c.cov.privacyHits || {}).filter((id) => c.cov.privacyHits[id] > PRIV_TOL);
    if (ph2.length) add('fail', `[${nm}] Mahremiyet ihlali: kamera WC / banyo / soyunma alanını görüyor`, ph2.map(camName).join(', '));
    for (const e of c.entrances) add(e.ok ? 'ok' : 'fail', `[${nm}] ${e.name}: ${e.ok ? 'yüz tanımlanıyor (≥250 px/m)' : 'yüz tanımlanamıyor'}`);
    for (const p of c.plates) add(p.ok ? 'ok' : 'fail', `[${nm}] Plaka ${p.name}: ${p.ok ? `okunuyor (${camName(p.best.camId)}, ${Math.round(p.best.px)} px)` : 'okunamıyor'}`);
  }
  for (const i of smart.audit()) add(i.status, `Akıllı ev: ${i.title}`, i.detail);
  return items;
}

function renderAudit() {
  const box = $('#auditBox');
  if (!box) return;
  box.innerHTML = '';
  if (!model || !cov || !(S.cameras.length || building?.allCams.length)) { box.append(h('div', { class: 'muted small' }, 'Kamera ekleyince proje otomatik denetlenir.')); return; }
  const items = auditItems();
  const n = (k) => items.filter((i) => i.status === k).length;
  box.append(h('div', { class: 'audit-score' }, h('span', { class: 'ent-ok' }, `✓ ${n('ok')} uygun`), h('span', { class: 'ent-bad' }, `! ${n('warn')} uyarı`), h('span', { style: { color: '#dc2626' } }, `✕ ${n('fail')} hata`)));
  const ic = { ok: '✓', warn: '!', fail: '✕', info: 'i' };
  box.append(h('ul', { class: 'audit' }, ...items.map((it) => h('li', { class: `${it.status}${it.camIds.length ? ' click' : ''}`, onclick: it.camIds.length ? () => { selectCam(it.camIds[0]); setTab('cams'); } : null },
    h('span', { class: 'ic' }, ic[it.status]), h('div', {}, it.title, it.detail ? h('small', {}, it.detail) : null)))));
}

/** Teklif kalemleri (adet × birim fiyat). Varsayılan: binanın bütün katları. */
function quoteLines(cams = building?.allCams || S.cameras, sysQ = sys, cabling = building?.combined, remoteSw = building?.remoteAll || [], withSmart = true) {
  const sys = sysQ;
  const p = S.report.prices;
  const lines = [];
  const add = (name, qty, unit, note = '') => { if (qty > 0) lines.push({ name, qty, unit, total: qty * unit, note }); };
  if (!cams.length) return withSmart ? smart.quoteLines() : lines; // kamera yoksa altyapı kalemi de yok
  const b = bill(cams, getModel, { ...S.report, bounds: model?.bounds });
  for (const e of b.models) add(e.model.name, e.count, +e.model.price || 0, e.model.ref || '');
  if (sys) {
    add(`NVR ${sys.nvr.id}`, sys.nvrCount, nvrPrice(sys.nvr));
    add(`Güvenlik diski ${sys.disk.tb} TB`, sys.disk.count, sys.disk.price);
    for (const ports of sys.switches) add(`${ports} port PoE switch (kabin)`, 1, swPrice(ports));
    add('Ara PoE switch (90 m üstü hatlar)', remoteSw.length, p.sw8);
    add(`UPS ${sys.ups} VA`, 1, Math.round(sys.ups * p.upsPerVA));
  }
  const ct = cableTotals(cabling);
  add('Cat6 kablo (305 m kutu)', ct.boxes, p.cat6Box);
  add('Kablo kanalı / tava (m)', Math.ceil(ct.tray), p.trayM);
  add('Kablo çekme işçiliği (m)', Math.ceil(ct.total), p.laborM);
  add('RJ45 konnektör', (sys ? sys.wired : 0) * 2, p.rj45);
  add('Duvar geçişi', ct.holes, p.hole);
  add('Kamera montajı', cams.length, p.installCam);
  if (withSmart) lines.push(...smart.quoteLines());
  return lines;
}

function renderBom() {
  const box = $('#bomBox');
  if (!box) return;
  box.innerHTML = '';
  const lines = quoteLines(), q = quoteTotals(lines);
  if (!lines.length) { box.append(h('div', { class: 'muted small' }, 'Kamera ve akıllı ev cihazı eklendikçe malzeme listesi ve teklif burada oluşur.')); renderPrices(); return; }
  const row = (l) => h('tr', {}, h('td', {}, l.name), h('td', {}, fmt(l.qty, 0)), h('td', {}, l.unit === null ? h('span', { class: 'noprice' }, 'fiyat girilmedi') : money(l.unit)), h('td', {}, l.unit === null ? '-' : money(l.total)));
  const sec = (t, list) => (list.length ? [h('tr', { class: 'sec' }, h('td', { colspan: 4 }, t)), ...list.map(row)] : []);
  const sum = (t, v, cls = '') => h('tr', { class: cls }, h('td', { colspan: 3 }, t), h('td', {}, money(v)));
  box.append(h('table', { class: 'tbl quote' }, h('tr', {}, h('th', {}, 'Kalem'), h('th', {}, 'Adet'), h('th', {}, 'Birim'), h('th', {}, 'Tutar')),
    ...sec('Kamera sistemi', lines.filter((l) => !l.smart)), ...sec('Akıllı ev', lines.filter((l) => l.smart)),
    sum('Ara toplam', q.sub), q.disc ? sum(`İndirim (%${fmt(q.discPct, q.discPct % 1 ? 1 : 0)})`, -q.disc) : null, sum(`KDV (%${fmt(q.kdvPct, q.kdvPct % 1 ? 1 : 0)})`, q.kdv), sum('Genel toplam', q.total, 'total')));
  if (q.missing) box.append(h('div', { class: 'warn-text small' }, `⚠ ${q.missing} kalemin fiyatı girilmedi; toplam bu kalemleri içermez.`));
  box.append(h('div', { class: 'hint' }, 'Kamera ve altyapı fiyatları tahminidir, "Birim fiyatlar"dan güncelleyin. Akıllı ev fiyatları şirket fiyat listesinden gelir (4. adım).'));
  renderPrices();
}

/** İndirim ve KDV: her satır ₺'ye yuvarlanmaz, yalnız toplamlar kuruşa yuvarlanır. */
function quoteTotals(lines) {
  const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100, sub = r2(lines.reduce((a, l) => a + (l.total || 0), 0)), discPct = clamp(+S.report.discount || 0, 0, 100), kdvPct = clamp(+S.report.kdv || 0, 0, 100);
  const disc = r2((sub * discPct) / 100), net = r2(sub - disc), kdv = r2((net * kdvPct) / 100);
  return { sub, discPct, disc, net, kdvPct, kdv, total: r2(net + kdv), missing: lines.filter((l) => l.unit === null).length };
}
function bindQuote() {
  const q = S.report, c = (q.customer ||= { name: '', phone: '', address: '' });
  for (const [id, o, k] of [['#qName', c, 'name'], ['#qPhone', c, 'phone'], ['#qAddr', c, 'address'], ['#qCompany', q, 'company']]) { const e = $(id); e.value = o[k] || ''; e.oninput = () => { o[k] = e.value; if (id === '#qCompany') call('set_pref', 'company', e.value); }; }
  for (const [id, k] of [['#qDisc', 'discount'], ['#qKdv', 'kdv']]) { const e = $(id); e.value = q[k] ?? 0; e.onchange = () => { q[k] = clamp(parseFloat(e.value) || 0, 0, 100); e.value = q[k]; renderBom(); }; }
}

function renderPrices() {
  const box = $('#priceBox');
  if (!box || box.childElementCount) return;
  const p = S.report.prices;
  for (const [k, label] of Object.entries(PRICE_LABELS)) {
    const inp = h('input', { type: 'number', step: k === 'upsPerVA' ? 0.5 : 50, min: 0, value: p[k] });
    inp.onchange = () => { p[k] = parseFloat(inp.value) || 0; renderBom(); };
    box.append(h('label', { class: 'inline' }, label, inp));
  }
}

function bindCabMode() {
  $$('#cabMode button').forEach((b) => b.classList.toggle('on', (b.dataset.m === 'auto') === !!S.report.cabinetAuto));
}

/** Çok katlı rapor: her kat için kapsama planı ve özet. */
function floorReports() {
  return S.floors.map((f) => {
    if (f.id === S.floorId) return model && cov ? { name: f.name, elev: floorElev(f.id), stats: cov.stats, cams: S.cameras.length, png: planImage(model, cov, grid, S.cameras, getModel, building?.cabFloorId === f.id ? cabinetEff : null, { cabling, remoteSw, entrances: site.entrances, plates: site.plates }) } : { name: f.name, elev: floorElev(f.id), empty: true };
    const c = floorCtx(f);
    if (!c) return { name: f.name, elev: floorElev(f.id), empty: true };
    return { name: f.name, elev: floorElev(f.id), stats: c.cov.stats, cams: c.cams.length, png: planImage(c.model, c.cov, c.grid, c.cams, getModel, building?.cabFloorId === f.id ? cabinetEff : null, { cabling: c.cabling, remoteSw: c.remoteSw || [], entrances: c.entrances, plates: c.plates }) };
  });
}

/** Bütün katların toplam göstergeleri (tek katta o katın kendisi). */
function buildingStats() {
  const all = [cov.stats, ...(building?.others || []).map((c) => c.cov.stats)];
  if (all.length === 1) return cov.stats;
  const s = {}, sum = (k) => all.reduce((a, x) => a + (x[k] || 0), 0);
  for (const k of ['privacyArea', 'interiorArea', 'coveredArea', 'blindArea', 'requiredArea', 'multiArea', 'outdoorArea']) s[k] = sum(k);
  s.coveragePct = s.interiorArea ? (100 * s.coveredArea) / s.interiorArea : 0;
  s.requiredPct = s.interiorArea ? (100 * s.requiredArea) / s.interiorArea : 0;
  s.levels = Object.fromEntries(DORI.map((l) => [l.key, all.reduce((a, x) => a + (x.levels[l.key] || 0), 0)]));
  return s;
}

async function makeReport() {
  if (!model || !cov) { toast('Önce bir plan açın.', 'warn'); return; }
  if (viewer.walk.on) exitWalk();
  busy(true, 'Rapor hazırlanıyor…');
  await new Promise((r) => setTimeout(r, 30));
  try {
    const prev = viewer.preview;
    viewer.setPreview(false);
    const wasReal = viewer.real; if (wasReal) toggleReal(false);
    const shot = viewer.snapshot();
    // her kameranın gördüğü görüntü (en fazla 24) + varsa saha fotoğrafı
    const views = S.cameras.slice(0, 24).map((c) => ({ name: c.name, model: getModel(c.modelId).name, img: viewer.cameraShot(c, effModel(c.modelId), 420), photo: c.photo || null }));
    viewer.preview = prev;
    updateInfra(); // bekleyen değişiklikler rapora girsin
    const b = bill(building?.allCams || S.cameras, getModel, { ...S.report, bounds: model.bounds });
    const lines = quoteLines();
    const html = reportHTML({
      views,
      floors: S.floors.length > 1 ? floorReports() : null,
      infra: { sys, cabling: building?.combined ?? cabling, remoteSw: building?.remoteAll ?? remoteSw, totals: cableTotals(building?.combined ?? cabling), cabinet: cabinetEff, camName, quote: lines, audit: auditItems(), entrances: site.entrances, privacy: site.privacy?.zones || [], plates: site.plates },
      project: S.name, sourceText: SOURCE_TEXT[S.source] || '-', stats: buildingStats(),
      required: DORI.find((l) => l.min === S.analysis.requiredPpm) || DORI[2],
      cameras: S.floors.length > 1 ? (building?.allCams || S.cameras).map((c) => ({ ...c, name: camName(c.id) })) : S.cameras, getModel, bom: b,
      planPng: planImage(model, cov, grid, S.cameras, getModel, cabinetEff, { cabling, remoteSw, entrances: site.entrances, plates: site.plates }),
      view3d: shot, smartHTML: team.reportHTML() + tests.reportHTML() + smart.reportHTML(), totals: quoteTotals(lines), customer: S.report.customer, company: S.report.company, rooms: S.source === 'rooms' ? model.rooms : null, perCamArea: Object.assign({}, cov.perCam, ...(building?.others || []).map((c) => c.cov.perCam)), leak: grid.leak, labels: model.labels || [],
    });
    const r = await call('save_report', translateHTML(html), `${S.name || 'proje'}_rapor`);
    if (r?.ok) toast(status.desktop ? 'Rapor kaydedildi ve tarayıcıda açıldı. PDF için: Yazdır → PDF olarak kaydet.' : 'Rapor indirildi.', 'ok', 6000);
  } catch (e) { toast(`Rapor hatası: ${e.message}`, 'error'); }
  busy(false);
}

// ------------------------------------------------------------------ proje kaydet / aç
function serialize() {
  const allCams = [...S.cameras, ...Object.values(S.floorStore).flatMap((d) => d?.cameras || [])];
  const used = [...new Set(allCams.map((c) => c.modelId))].map((id) => getModel(id));
  return JSON.stringify({
    app: 'KameraYerlesim', version: 2, savedAt: new Date().toISOString(),
    name: S.name, source: S.source, dxf: S.dxf, photo: photoEd.getState(), rooms: roomsEd.getState(),
    cameras: S.cameras, analysis: S.analysis, report: S.report, look: S.look, smart: S.smart, walkPos: S.walkPos, models: used,
    floors: S.floors, floorId: S.floorId, floorStore: S.floorStore, team: team.save(),
  });
}

async function saveProject(saveAs = false) {
  busy(true, 'Kaydediliyor…');
  const r = await call('save_project', serialize(), S.name || 'proje', saveAs);
  busy(false);
  if (r?.ok) { dirty = false; call('clear_autosave'); toast('Proje kaydedildi.', 'ok'); }
  else if (r?.error) toast(r.error, 'error');
}

async function openProject() {
  if (dirty && !(await confirmBox('Proje aç', 'Kaydedilmemiş değişiklikler kaybolabilir. Devam edilsin mi?'))) return;
  const r = await call('open_project');
  if (!r || r.cancelled) return;
  if (r.error) { toast(r.error, 'error'); return; }
  busy(true, 'Proje açılıyor…');
  try {
    const pj = JSON.parse(r.content); await team.load(null); await loadState(pj); await team.load(pj.team);
    setMainView('3d');
    history.reset(); dirty = false; call('clear_autosave');
    toast('Proje açıldı.', 'ok');
  } catch (e) { toast(`Proje açılamadı: ${e.message}`, 'error'); }
  busy(false);
}

/** Kaydedilmiş bir durumu yükler (proje açma, geri alma, otomatik kayıttan dönme). */
async function loadState(p, o) { loading++; try { return await loadState0(p, o); } finally { loading--; } }
async function loadState0(p, { fit = true } = {}) {
  if (p.app !== 'KameraYerlesim') throw new Error('Bu bir kamera projesi dosyası değil.');
  if (viewer.walk.on) exitWalk();
  mergeModels(p.models);
  smart.stop(true);
  const sel = S.selectedId;
  S = { ...freshState(), name: p.name, source: p.source, dxf: p.dxf, cameras: p.cameras || [], walkPos: p.walkPos || null, look: { ...freshState().look, ...p.look },
    analysis: { ...freshState().analysis, ...p.analysis }, report: { ...freshState().report, ...p.report }, smart: withCompanyPrices({ ...freshSmart(), ...p.smart, opts: { ...freshSmart().opts, ...p.smart?.opts } }),
    floors: p.floors?.length ? p.floors : freshState().floors, floorId: p.floorId || (p.floors?.[0]?.id ?? 'f1'), floorStore: p.floorStore || {} };
  if (S.cameras.some((c) => c.id === sel)) S.selectedId = sel;
  floorCache.clear(); renderFloorBar();
  $('#projName').value = S.name;
  await photoEd.setState(p.photo || null);
  roomsEd.setState(p.rooms);
  $('#photoHeight').value = photoEd.state.height;
  renderDxfPanel();
  bindAnalysis();
  renderCatalog();
  $$('.src-panel').forEach((q) => (q.hidden = true));
  if (S.source) showSourcePanel(S.source, false);
  if (!rebuildModel({ fit, quiet: !fit })) updateInfra();
  setMainView(mainView);
  renderCamForm(); renderItemsPanel();
}

// ------------------------------------------------------------------ geri al, otomatik kayıt
let dirty = false;
const history = new History({
  capture: () => { const p = JSON.parse(JSON.stringify({ analysis: S.analysis, report: S.report, look: S.look, smart: S.smart })); return {
    app: 'KameraYerlesim', name: S.name, source: S.source, dxf: S.dxf, photo: photoEd.getState(), rooms: roomsEd.getState(), cameras: S.cameras,
    ...p, floors: S.floors, floorId: S.floorId, floorStore: S.floorStore }; },
  restore: (p) => loadState(p, { fit: false }),
  onChange: (hs, changed) => {
    $('#btnUndo').disabled = !hs.canUndo; $('#btnRedo').disabled = !hs.canRedo;
    if (changed) { dirty = true; autosaveSoon(); }
  },
});
const autosaveSoon = debounce(() => { if (dirty) call('autosave', serialize()).catch(() => {}); }, 1500);

async function undo(d) {
  if (!$('#busy').hidden || !$('#modal').hidden) return;
  if (await history.go(d)) toast(d < 0 ? 'Geri alındı.' : 'Yinelendi.', 'ok', 1500);
}

function startHistory() {
  let down = false;
  window.addEventListener('pointerdown', () => { down = true; }, true);
  for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, () => { down = false; }, true);
  history.reset();
  setInterval(() => { if (!down && $('#busy').hidden) history.tick(); }, 600);
}

/** Program kaydedilmeden kapandıysa son hali önerir. */
async function offerAutosave() {
  const text = await call('load_autosave').catch(() => null);
  if (!text) return;
  let p; try { p = JSON.parse(text); } catch { return; }
  const n = (p.cameras || []).length + Object.values(p.floorStore || {}).reduce((a, d) => a + (d?.cameras?.length || 0), 0);
  if (!p.source && !n) return;
  const when = new Date(p.savedAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
  const ok = await confirmBox('Kaydedilmemiş çalışma bulundu', `"${esc(p.name)}" · ${when} · ${n} kamera`, 'Kaldığım yerden devam et');
  if (!ok) { call('clear_autosave'); return; }
  try { await loadState(p); await team.load(p.team); history.reset(); dirty = true; toast('Çalışmanız geri yüklendi.', 'ok'); } catch (e) { toast(e.message, 'error'); }
}

// ------------------------------------------------------------------ kolay kurulum
/** Hazır plan: ev ya da dükkân; sonra odaların ölçüleri değiştirilir. */
/** Plan değişince eski plana göre konmuş nesneler kaldırılır (Ctrl+Z ile geri gelir). autoOnly: yalnız otomatik eşya ve cihazlar. */
function clearFloorObjects(autoOnly = false) {
  const keep = (l) => (autoOnly ? (l || []).filter((o) => !o.auto) : []);
  S.analysis.furniture = keep(S.analysis.furniture); S.analysis.smart = keep(S.analysis.smart);
  if (!autoOnly) { for (const k of ['entrances', 'plates', 'racks', 'stairs', 'zones']) S.analysis[k] = []; S.cameras = []; S.selectedId = null; S.walkPos = null; }
  selObj = null; smart.sel = null;
}

async function chooseTemplate() {
  if (S.source && model && !(await confirmBox('Hazır plan', 'Bu katın planı, kameraları ve eşyaları seçilen hazır planla değiştirilecek. Devam edilsin mi?', 'Devam'))) return;
  const r = await ask({
    title: 'Hazır plan seç', text: 'Size en yakın planı seçin. Sonra bir odaya tıklayıp ölçülerini kendi evinize göre değiştirebilirsiniz.',
    fields: [{ key: 'id', label: 'Plan', type: 'select', value: '2+1', options: TEMPLATES.map((x) => [x.id, `${x.name} (${x.size})`]) }], ok: 'Aç',
  });
  if (!r) return;
  clearFloorObjects();
  S.source = 'rooms';
  roomsEd.setState(templateRooms(r.id));
  setTab('plan', false);
  showSourcePanel('rooms');
  rebuildModel({ fit: true });
  toast('Hazır plan açıldı. Ölçüleri düzeltin, sonra "Kameralar" adımına geçin.', 'ok', 6000);
}

/** Tek ekranda birkaç soru, sonra tam otomatik yerleşim. */
async function easySetup() {
  if (!model) { toast('Önce 1. adımda planı ekleyin.', 'warn'); return; }
  const wh = wallHeight();
  const r = await ask({
    title: 'Kameraları benim için yerleştir',
    text: 'Program en az kör nokta ve en düşük maliyetle kameraları kendisi yerleştirir. Sonra istediğinizi sürükleyip değiştirebilirsiniz.',
    fields: [
      { key: 'place', label: 'Burası neresi?', type: 'select', value: catFilter === 'depo' || wh > 4 ? 'depo' : 'ev', options: [['ev', 'Ev'], ['depo', 'İşyeri / dükkân / depo']] },
      { key: 'ppm', label: 'Kameralar neyi göstersin?', type: 'select', value: '62', options: [['62', 'Kişinin ne yaptığını (önerilen)'], ['125', 'Tanıdık kişiyi ayırt etmeyi'], ['25', 'Yalnızca biri var mı (en ucuz)']] },
      { key: 'hedef', label: 'Ne kadar kapsasın?', type: 'select', value: '90', options: [['80', 'Ekonomik: az kamera, ana alanlar (%80)'], ['90', 'Dengeli (%90)'], ['95', 'En az kör nokta: daha çok kamera (%95)']] },
      { key: 'bed', label: 'Yatak ve çocuk odalarını izleme (özel alan)', type: 'checkbox', value: true },
      { key: 'wifi', label: 'Kablosuz (Wi-Fi) kameralar da olabilir (priz gerekir)', type: 'checkbox', value: false },
      { key: 'out', label: 'Binanın dış çevresini de izle', type: 'checkbox', value: S.analysis.outdoor > 0 },
      { key: 'budget', label: 'Bütçe (₺, 0 = sınırsız)', type: 'number', step: 500, value: +$('#autoBudget').value || 0 },
    ], ok: 'Yerleştir',
  });
  if (!r) return;
  if (S.cameras.length && !(await confirmBox('Kameralar değişecek', 'Bu kattaki mevcut kameralar silinip yeniden yerleştirilsin mi?', 'Yerleştir'))) return;
  Object.assign(S.analysis, { requiredPpm: +r.ppm, privacy: true, bedrooms: !!r.bed, noWifi: !r.wifi, outdoor: r.out ? S.analysis.outdoor || 6 : 0 });
  catFilter = r.place; localStorage.setItem('kys_cat', catFilter);
  bindAnalysis(); renderCatalog();
  $('#autoTarget').value = r.hedef; $('#autoModel').value = 'auto'; $('#autoKeep').checked = false; $('#autoTilt').value = '';
  $('#autoBudget').value = Math.max(0, r.budget || 0); $('#autoHeight').value = mountDefault();
  rebuildModel({ quiet: true });
  setTab('analysis');
  await runAuto();
}

async function newProject() {
  if ((model || S.cameras.length) && !(await confirmBox('Yeni proje', 'Kaydedilmemiş değişiklikler kaybolabilir. Devam edilsin mi?'))) return;
  if (viewer.walk.on) exitWalk();
  await team.load(null);
  S = freshState();
  call('new_project'); call('clear_autosave');
  model = null; grid = null; cov = null;
  floorCache.clear(); if (viewer.buildingOn) showBuilding(false); renderFloorBar();
  viewer.walk.placed = false; viewer._updAvatar();
  $('#projName').value = S.name;
  await photoEd.setState(null);
  roomsEd.setState(null);
  $('#dxfBody').innerHTML = '';
  $$('.src-cards button').forEach((b) => b.classList.remove('active'));
  $('.src-cards').classList.remove('compact');
  $$('.src-panel').forEach((p) => (p.hidden = true));
  rebuildModel();
  setTab('plan');
  setMainView('3d');
  refreshCameras(); renderCamForm(); bindAnalysis();
  history.reset(); dirty = false;
}

function helpDialog() {
  const k = (keys, text) => [h('span', {}, ...keys.map((x) => h('kbd', {}, x))), h('span', {}, text)];
  const modal = $('#modal');
  const card = h('div', { class: 'modal-card' },
    h('h3', {}, 'Nasıl kullanılır?'),
    h('ol', { class: 'steps' },
      h('li', {}, h('b', {}, 'Plan: '), 'AutoCAD dosyası açın, ya da odaları çizip lazer metreyle ölçün.'),
      h('li', {}, h('b', {}, 'Kameralar: '), 'Kategori ve model seçin, plana tıklayın ya da "İçeri gir" ile yürüyerek koyun. Kameraya tıklayınca sağ üstte o an ne gördüğü canlı görünür; sürükleyerek taşıyın, ⟲ ⟳ ile çevirin.'),
      h('li', {}, h('b', {}, 'Analiz: '), 'Kırmızı alanlar kör noktadır. "Optimize et" en düşük maliyetle en az kör noktayı veren yerleşimi kurar.'),
      h('li', {}, h('b', {}, 'Rapor: '), 'Kablo planı, cihazlar, denetim ve teklifle birlikte PDF alınabilen rapor oluşturun.'),
      h('li', {}, h('b', {}, 'Katlar: '), 'Üst bardaki "＋ Kat" ile kat ekleyin; "🏢 Bina" tüm katları üst üste gösterir.')),
    h('h4', {}, 'Kısayollar'),
    h('div', { class: 'keys' },
      ...k(['C'], 'Plana kamera koy'), ...k(['G'], 'İçeri gir (yürüme modu)'),
      ...k(['W', 'A', 'S', 'D'], 'Yürü (yürüme modunda)'), ...k(['K'], 'Baktığın yere kamera koy'),
      ...k(['←', '→'], 'Seçili kamerayı sola / sağa çevir (Shift: 15°)'), ...k(['↑', '↓'], 'Seçili kamerayı yukarı / aşağı eğ'),
      ...k(['Del'], 'Seçili kamerayı sil'), ...k(['Esc'], 'İşlemi bitir / modu kapat'), ...k(['Ctrl', 'S'], 'Projeyi kaydet'), ...k(['Ctrl', 'Z'], 'Geri al'), ...k(['Ctrl', 'Y'], 'Yinele')),
    h('div', { class: 'modal-buttons' }, h('button', { class: 'primary', onclick: () => { modal.hidden = true; modal.innerHTML = ''; } }, 'Tamam')));
  modal.innerHTML = ''; modal.append(card); modal.hidden = false;
}

// ------------------------------------------------------------------ genel
function renderAll() {
  renderCamList();
  renderStats();
  refreshCameras();
  updateSteps();
  if (!$('#tab-report').hidden) renderBom();
  $('#btnEditor').hidden = !(S.source === 'photo' || S.source === 'rooms');
  $('#legend').hidden = mainView !== '3d' || !model;
  $('#dock').hidden = mainView !== '3d' || !model || viewer.walk.on;
}

function bindUI() {
  $$('#steps button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
  $$('button.next').forEach((b) => (b.onclick = () => setTab(b.dataset.next)));
  $$('.src-cards button').forEach((b) => (b.onclick = () => showSourcePanel(b.dataset.src)));
  $('#projName').oninput = () => { S.name = $('#projName').value; };
  $('#btnNew').onclick = newProject;
  $('#btnHelp').onclick = helpDialog;
  $('#btnDevice').onclick = () => deviceDialog();
  const devChip = () => { const st = hub.status.state; $('#btnDevice').classList.toggle('on', st === 'connected'); $('#btnDevice').classList.toggle('unk', st === 'unknown'); $('#btnDevice').title = st === 'connected' ? `Bağlı: ${hub.status.device}` : 'Lazer metre bağla'; };
  hub.onStatus(devChip); devChip();
  $('#btnOpenProj').onclick = openProject;
  $('#btnSaveProj').onclick = () => saveProject();
  $('#btnSaveAs').onclick = () => saveProject(true);
  $('#btnUndo').onclick = () => undo(-1);
  $('#btnRedo').onclick = () => undo(1);
  $('#btnEasy').onclick = easySetup;
  $('#chkBedrooms').onchange = () => { S.analysis.bedrooms = $('#chkBedrooms').checked; rebuildModel({ quiet: true }); };
  for (const id of ['#btnTemplate', '#btnEmptyTemplate']) $(id).onclick = chooseTemplate;
  $('#btnOpenPlan').onclick = openPlan;
  $('#btnDemoPlan').onclick = openDemo;
  $('#btnEmptyDxf').onclick = () => { setTab('plan'); showSourcePanel('dxf'); openPlan(); };
  $('#btnEmptyPhoto').onclick = () => { setTab('plan'); showSourcePanel('photo'); };
  $('#btnEmptyRooms').onclick = () => { setTab('plan'); showSourcePanel('rooms'); };
  $('#btnEmptyDemo').onclick = () => { setTab('plan'); openDemo(); };
  $('#btnPhotoEditor').onclick = () => setMainView('photo');
  $('#photoHeight').onchange = () => { photoEd.state.height = parseFloat($('#photoHeight').value) || 2.8; if (S.source === 'photo') rebuildModel(); };
  $('#btnPhoto3d').onclick = async () => {
    photoEd.state.height = parseFloat($('#photoHeight').value) || 2.8;
    try { photoEd.toModel(); } catch (e) { toast(e.message, 'warn', 4500); return; }
    if (!(await useSource('photo'))) return;
    setMainView('3d');
    if (rebuildModel({ fit: true })) { toast('Fotoğraftaki plan 3B modele aktarıldı.', 'ok'); setTab('cams'); }
  };
  $('#roomsHeight').onchange = () => { roomsEd.state.height = parseFloat($('#roomsHeight').value) || 2.8; };
  $('#btnBackTo3d').onclick = () => {
    if (S.source === 'photo' && mainView === 'photo') rebuildModel({ quiet: true });
    if (S.source === 'rooms' && mainView === 'rooms') rebuildModel({ quiet: true });
    setMainView('3d');
  };
  $('#btnEditor').onclick = () => { setTab('plan', false); setMainView(S.source); };
  $$('#dock [data-view]').forEach((b) => (b.onclick = () => { if (viewer.walk.on) exitWalk(); viewer.view(b.dataset.view); }));
  $('#btnAddCam').onclick = startPlace;
  $('#dockAdd').onclick = startPlace;
  $('#btnWalk').onclick = enterWalk;
  $('#dockWalk').onclick = enterWalk;
  $('#walkPlace').onclick = placeFromWalk;
  $('#walkExit').onclick = exitWalk;
  $('#chkPreview').onchange = refreshCameras;
  $('#btnCut').onclick = () => { const on = !$('#btnCut').classList.contains('active'); $('#btnCut').classList.toggle('active', on); viewer.setCutaway(on); };
  $('#btnNewModel').onclick = () => editModel(null);
  $('#btnResetCatalog').onclick = async () => {
    if (!(await confirmBox('Kataloğu sıfırla', 'Katalog varsayılan modellere döndürülsün mü? Kullanımdaki özel modeller korunur.'))) return;
    const used = new Set(S.cameras.map((c) => c.modelId));
    for (const m of [...getCatalog()]) if (!used.has(m.id)) await removeModel(m.id);
    for (const m of DEFAULT_CATALOG) await upsertModel({ ...m });
    renderCatalog();
  };
  bindItems();
  $('#btnSmart').onclick = () => smart.design();
  $('#btnAuto').onclick = runAuto;
  $('#btnClearAuto').onclick = () => { S.cameras = S.cameras.filter((c) => !c.auto); S.selectedId = null; refreshCameras(); recompute(); renderCamForm(); };
  $('#btnCabinet').onclick = () => { if (!model) return; setMainView('3d'); setTool('cabinet'); };
  $('#repDays').onchange = () => { S.report.days = parseFloat($('#repDays').value) || 30; updateInfra(); };
  $('#repHours').onchange = () => { S.report.hours = clamp(parseFloat($('#repHours').value) || 24, 1, 24); updateInfra(); };
  $('#repMotion').onchange = () => { S.report.motionPct = clamp(parseFloat($('#repMotion').value) || 100, 5, 100); updateInfra(); };
  $('#chkCables').onchange = () => { S.report.showCables = $('#chkCables').checked; viewer.setCablesVisible(S.report.showCables); };
  $$('#cabMode button').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.m === 'auto') { S.report.cabinetAuto = true; bindCabMode(); updateInfra(); }
  }));
  $('#btnScen').onclick = () => runScenarios();
  $('#floorSel').onchange = () => switchFloor($('#floorSel').value);
  $('#floorAdd').onclick = () => addFloor();
  $('#floorDel').onclick = () => deleteFloor();
  $('#btnBuilding').onclick = () => { if (viewer.buildingOn) { showBuilding(false); viewer.view('3d'); } else { setMainView('3d'); showBuilding(true); } };
  $('#cabFloor').onchange = () => { S.report.cabinetFloorId = $('#cabFloor').value; floorCache.clear(); updateInfra(); };
  $('#btnEntrance').onclick = () => { if (!model) return; setMainView('3d'); setTool('entrance'); };
  $('#btnPlate').onclick = () => { if (!model) return; setMainView('3d'); setTool('plate'); };
  $('#btnRack').onclick = () => { if (!model) return; setMainView('3d'); setTool('rack'); };
  $('#chkPrivacy').onchange = () => { S.analysis.privacy = $('#chkPrivacy').checked; rebuildGrid(); recompute(); };
  $('#chkNight').onchange = () => { S.analysis.night = $('#chkNight').checked; viewer.setNight(S.analysis.night); recompute(); };
  $('#btnReport').onclick = makeReport;
  $('#btnSheet').onclick = () => { updateInfra(); tests.sheet(); };
  $('#btnPhone').onclick = () => phone.show();
  $('#btnPath').onclick = () => tests.runPath();
  $('#btnFail').onclick = () => tests.runFail();
  $('#btnDoor').onclick = () => tests.runDoor();

  window.addEventListener('keydown', (e) => {
    const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName) || !$('#modal').hidden;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject(e.shiftKey); return; }
    if ((e.ctrlKey || e.metaKey) && !typing && mainView !== 'sketch') {
      const k = e.key.toLowerCase();
      if (k === 'z' || k === 'y') { e.preventDefault(); undo(k === 'y' || e.shiftKey ? 1 : -1); return; }
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (typing || mainView !== '3d') return;
    if (e.key === 'Escape') {
      if (viewer.walk.on) exitWalk();
      else if (smart.sim) smart.stop();
      else if (phone.open) phone.close();
      else if (tool !== 'orbit') { setTool('orbit'); renderCamForm(); }
      return;
    }
    if (viewer.walk.on) { if (e.code === 'KeyK') placeFromWalk(); return; }
    if (smart.sel && !$('#tab-smart').hidden && e.key === 'Delete') { smart.remove(); return; }
    if (selObj && !S.selectedId) {
      if (e.key === 'Delete') { deleteObj(); return; }
      if (e.code === 'KeyR') { rotateObj(e.shiftKey ? 15 : 90); return; }
    }
    if (e.key === 'Delete' && S.selectedId) deleteCam(S.selectedId);
    if (S.selectedId) {
      const k = e.shiftKey ? 3 : 1;
      const map = { ArrowLeft: [5, 0], KeyQ: [5, 0], ArrowRight: [-5, 0], KeyE: [-5, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] };
      const mv = map[e.code];
      if (mv) { e.preventDefault(); turnSel(mv[0] * k, mv[1] * k); return; }
    }
    if (e.code === 'KeyC') startPlace();
    if (e.code === 'KeyG') enterWalk();
  });
}

function bindLang() {
  const sel = $('#langSel');
  sel.innerHTML = '';
  for (const [code, name] of LANGS) sel.append(h('option', { value: code, selected: code === getLang() }, name));
  sel.onchange = () => { setLang(sel.value); call('set_pref', 'lang', sel.value); };
  onLang(() => {
    renderDxfPanel(); renderCatalog(); renderCamForm(); renderAll(); bindAnalysis();
    renderInfra(); renderAudit(); renderBom(); renderEntranceList(); smart.render();
    if (cov) setSiteMarks();
    renderPlateList(); renderRackList();
    roomsEd.renderPanel(); roomsEd.cv.redraw(); sketchEd.cv.redraw(); if (sketchEd.solved) sketchEd._renderSide();
    refreshStatus();
  });
}

async function start() {
  startI18n();
  bindLang();
  bindUI();
  renderFloorBar();
  await whenReady();
  await loadCatalog();
  companyPrices = await call('get_pref', 'smart_prices').catch(() => null); withCompanyPrices(S.smart);
  const comp = await call('get_pref', 'company').catch(() => null); if (comp) S.report.company = comp;
  const pl = await call('get_pref', 'lang').catch(() => null);
  if (pl && pl !== getLang()) { $('#langSel').value = pl; setLang(pl); }
  renderCatalog();
  bindAnalysis();
  await refreshStatus();
  window.addEventListener('pywebviewready', refreshStatus);
  setMainView(mainView); // açılışta başka görünüme geçildiyse onu koru
  setTool('orbit');
  renderAll();
  renderBom();
  startHistory();
  if (new URLSearchParams(location.search).has('demo')) openDemo();
  else await offerAutosave();
}

// ------------------------------------------------------------------ telefon bağlantısı
const team = new Team({
  S: () => S, roomsEd, viewer, busy: () => loading > 0 || history.lock,
  // Katın oda listesi; katta başka tür plan varsa null. create: boş kata oda bölümü açılır.
  floorRooms: (id, create = false) => { if (id === S.floorId) return S.source === 'rooms' ? roomsEd.state.rooms : !S.source ? roomsEd.state.rooms : null; const d = S.floorStore[id]; if (!d) return null; if (d.source && d.source !== 'rooms') return null; if (!d.rooms && create) d.rooms = { rooms: [], inner: [], height: 2.8, total: { w: null, d: null } }; return d.rooms?.rooms || (create ? null : []); },
  putFloorRooms: (id) => {
    if (id !== S.floorId) { const d = S.floorStore[id]; if (d) d.source = d.rooms?.rooms.length ? 'rooms' : null; floorCache.clear(); contextSoon(); return; }
    const first = !S.source && roomsEd.state.rooms.length; if (first) { S.source = 'rooms'; showSourcePanel('rooms', false); setMainView('3d'); } if (roomsEd.sel && !roomsEd.room(roomsEd.sel)) roomsEd.sel = null;
    roomsEd.renderPanel(); roomsEd.cv.redraw(); if (first) rebuildModel({ quiet: true, fit: true }); else rebuildSoon(); updateSteps();
  },
  things: (id, k) => (id === S.floorId ? S.analysis[k] : S.floorStore[id]?.[k]) || [],
  putThings: (id, k, list) => { const kind = { stairs: 'stair', furniture: 'furn' }[k]; if (id === S.floorId) { S.analysis[k] = list; if (selObj?.kind === kind && !list.some((q) => q.id === selObj.id)) selectObj(null); rebuildSoon(); renderItemsPanel(); } else { (S.floorStore[id] ||= emptyFloorData())[k] = list; floorCache.clear(); rebuildSoon(); } },
  addFloor: (f) => { if (f) { S.floors.push({ id: f.id, name: f.name, h: f.h }); S.floorStore[f.id] = emptyFloorData(); } floorCache.clear(); renderFloorBar(); },
  plan: () => { if (!S.source || S.source === 'rooms') return { w: null }; if (!model) return null; const w = model.walls.filter((q) => !q.kind).slice(0, 3000).map((q) => [q.x1, q.y1, q.x2, q.y2].map((v) => +v.toFixed(2))); return { n: `${w.length}:${w[0]}:${w[w.length - 1]}`, w }; },
  cams: (id) => ((id === S.floorId ? S.cameras : S.floorStore[id]?.cameras) || []).map((c) => ({ name: c.name, x: +c.x.toFixed(2), y: +c.y.toFixed(2), yaw: Math.round(c.yaw), hfov: Math.round(getModel(c.modelId).hfov), h: c.height })),
  history: () => { if (history.at >= 0 && !history.lock) { history.list = [history._snap()]; history.at = 0; dirty = true; autosaveSoon(); $('#btnUndo').disabled = $('#btnRedo').disabled = true; } }, // geri al başkasının ölçüsünü silmesin
});

start();

// test / hata ayıklama için
window.__app = {
  sketchEd, hub, handlePlan, viewer, photoEd, roomsEd, rebuildModel, recompute, selectCam, refreshCameras, setMainView, runAuto, setTab,
  enterWalk, exitWalk, placeFromWalk, maskAt,
  history, undo, serialize, loadState, chooseTemplate, easySetup, templateRooms, makeReport, quoteLines, updateInfra,
  smart, phone, tests, team, quoteTotals, planRooms, parsePrice, updateContext, toggleReal, autoFurnish, placeStair, walkLevels, floorCtx, choosePlans, selectObj,
  get sys() { return sys; }, get building() { return building; }, get segs() { return segs; }, get site() { return site; },
  switchFloor, addFloor, showBuilding, runScenarios,
  get S() { return S; }, get model() { return model; }, get cov() { return cov; }, get grid() { return grid; },
  setModel(id) { selModelId = id; catFilter = 'hepsi'; renderModelPicker(); },
};
