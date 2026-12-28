// Çok dilli arayüz: Türkçe (kaynak), English, Русский, Azərbaycanca.
// Arayüz metinleri Türkçe yazılır; bu modül ekrandaki her metni (sonradan eklenenler dahil) sözlükten çevirir.
// Kamera ve oda adları gibi kullanıcı verileri sözlükte olmadığı için olduğu gibi kalır.
import { DICT as D0, PATTERNS as P0 } from './i18n_dict.js';
import { EXTRA, EXTRA_PATTERNS } from './i18n_ek.js';
const DICT = { ...EXTRA, ...D0 }, PATTERNS = [...P0, ...EXTRA_PATTERNS];

export const LANGS = [['tr', 'Türkçe'], ['en', 'English'], ['ru', 'Русский'], ['az', 'Azərbaycanca']];
const IDX = { en: 0, ru: 1, az: 2 };
const LOCALE = { tr: 'tr-TR', en: 'en-US', ru: 'ru-RU', az: 'az-Latn-AZ' };

let lang = (() => { try { return localStorage.getItem('kys_lang') || 'tr'; } catch { return 'tr'; } })();
const listeners = new Set();

export const getLang = () => lang;
export const locale = () => LOCALE[lang] || 'tr-TR';
export const onLang = (fn) => listeners.add(fn);

/** Tek bir metni çevirir (bulunamazsa olduğu gibi döner). */
export function t(s) {
  if (lang === 'tr' || s === null || s === undefined) return s;
  const str = String(s);
  const key = str.trim();
  if (!key) return str;
  const i = IDX[lang];
  const hit = DICT[key];
  if (hit && hit[i]) return str.replace(key, hit[i]);
  for (const [re, outs] of PATTERNS) {
    const m = key.match(re);
    if (!m) continue;
    const out = outs[i].replace(/%t(\d)/g, (_, n) => t(m[+n] || '')).replace(/\$(\d)/g, (_, n) => m[+n] ?? '');
    return str.replace(key, out);
  }
  return str;
}

// ---------------------------------------------------------------- otomatik DOM çevirisi
const orig = new WeakMap();   // metin düğümü -> özgün (Türkçe) metin
const shown = new WeakMap();  // metin düğümü -> bizim yazdığımız metin
const ATTRS = ['title', 'placeholder', 'label'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA']);

function applyText(node) {
  const cur = node.nodeValue;
  if (shown.get(node) !== cur) orig.set(node, cur); // uygulama yeni (Türkçe) metin yazdı
  const v = t(orig.get(node));
  shown.set(node, v);
  if (cur !== v) node.nodeValue = v;
}

function applyAttrs(el) {
  for (const a of ATTRS) {
    if (!el.hasAttribute(a)) continue;
    const cur = el.getAttribute(a);
    const key = `data-i18n-${a}`;
    if (el.getAttribute(`${key}-shown`) !== cur) el.setAttribute(key, cur);
    const v = t(el.getAttribute(key));
    el.setAttribute(`${key}-shown`, v);
    if (cur !== v) el.setAttribute(a, v);
  }
}

function walk(root) {
  if (root.nodeType === 3) { if (!SKIP.has(root.parentNode?.nodeName)) applyText(root); return; }
  if (root.nodeType !== 1 || SKIP.has(root.nodeName) || root.classList?.contains('no-i18n')) return;
  applyAttrs(root);
  for (const c of root.childNodes) walk(c);
}

let busy = false;
const obs = new MutationObserver((muts) => {
  if (busy) return;
  busy = true;
  try {
    for (const m of muts) {
      if (m.type === 'characterData') { if (!SKIP.has(m.target.parentNode?.nodeName)) applyText(m.target); }
      else if (m.type === 'attributes') { if (ATTRS.includes(m.attributeName)) applyAttrs(m.target); }
      else for (const n of m.addedNodes) walk(n);
    }
  } finally { busy = false; }
});

export function startI18n() {
  document.documentElement.lang = lang;
  walk(document.body);
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

export function setLang(l) {
  lang = l;
  try { localStorage.setItem('kys_lang', l); } catch { /* yok */ }
  document.documentElement.lang = l;
  busy = true;
  try { walk(document.body); } finally { busy = false; }
  for (const fn of listeners) fn(l);
}

/** Rapor gibi bağımsız HTML metinlerini çevirir. */
export function translateHTML(html) {
  if (lang === 'tr') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const w = (n) => {
    if (n.nodeType === 3) { const v = t(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; return; }
    if (n.nodeType !== 1 || SKIP.has(n.nodeName)) return;
    for (const c of n.childNodes) w(c);
  };
  w(doc.body);
  doc.title = t(doc.title);
  doc.documentElement.lang = lang;
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}
