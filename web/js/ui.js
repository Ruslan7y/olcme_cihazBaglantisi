// Küçük arayüz yardımcıları: kısa yol seçiciler, bildirim, form penceresi.
import { locale } from './i18n.js';

export const $ = (s, root = document) => root.querySelector(s);
export const $$ = (s, root = document) => [...root.querySelectorAll(s)];

export function h(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) e.style.setProperty(sk, String(sv)); else e.style[sk] = sv; }
    }
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Yalnızca gömülü (data:) raster resimlere izin verir; proje dosyasından gelen başka her şey boş döner. */
export const safeImg = (s) => (typeof s === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(s) ? s : '');

export function fmt(n, d = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return '-';
  return Number(n).toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });
}

let toastTimer;
/** Köşede kısa bildirim. Başarı bildirimleri küçük ve kısadır; çizim yaparken hiç gösterilmez. */
export function toast(msg, kind = 'info', ms = 3200) {
  if (kind === 'ok') { if (document.body.classList.contains('editing')) return; ms = Math.min(ms, 1800); }
  const t = $('#toast');
  t.textContent = msg;
  t.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), ms);
}

export function busy(on, msg = 'İşleniyor…') {
  const b = $('#busy');
  $('#busyText').textContent = msg;
  b.hidden = !on;
}

/**
 * Form penceresi. fields: [{key,label,type:'number'|'text'|'select'|'checkbox'|'note',value,step,min,max,options:[[v,label]],hint}]
 * Sonuç: değerler nesnesi ya da iptalde null.
 */
export function ask({ title, text = '', fields = [], ok = 'Tamam', cancel = 'İptal', extraButtons = [] }) {
  return new Promise((resolve) => {
    const modal = $('#modal');
    const body = h('div', { class: 'modal-card' });
    body.append(h('h3', {}, title));
    if (text) body.append(h('p', { class: 'muted', html: text }));
    const inputs = {};
    for (const f of fields) {
      if (f.type === 'note') { body.append(h('p', { class: 'note' }, f.label)); continue; }
      let inp;
      if (f.type === 'select') {
        inp = h('select', {}, ...f.options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(f.value) }, l)));
      } else if (f.type === 'checkbox') {
        inp = h('input', { type: 'checkbox', checked: !!f.value });
      } else {
        inp = h('input', { type: f.type || 'text', value: f.value ?? '', step: f.step, min: f.min, max: f.max, placeholder: f.placeholder });
      }
      inputs[f.key] = { el: inp, f };
      const row = f.type === 'checkbox'
        ? h('label', { class: 'check' }, inp, ' ', f.label)
        : h('label', {}, h('span', {}, f.label), inp);
      body.append(row);
      if (f.hint) body.append(h('div', { class: 'hint' }, f.hint));
    }
    const close = (val) => { modal.hidden = true; modal.innerHTML = ''; document.removeEventListener('keydown', key); resolve(val); };
    const collect = () => {
      const out = {};
      for (const [k, { el, f }] of Object.entries(inputs)) {
        if (f.type === 'checkbox') out[k] = el.checked;
        else if (f.type === 'number') out[k] = el.value === '' ? null : parseFloat(String(el.value).replace(',', '.'));
        else out[k] = el.value;
      }
      return out;
    };
    const key = (e) => {
      if (e.key === 'Escape') close(null);
      if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); close(collect()); }
    };
    const btns = h('div', { class: 'modal-buttons' });
    for (const b of extraButtons) btns.append(h('button', { onclick: () => b.onClick(close) }, b.label));
    if (cancel) btns.append(h('button', { onclick: () => close(null) }, cancel));
    if (ok) btns.append(h('button', { class: 'primary', onclick: () => close(collect()) }, ok));
    body.append(btns);
    modal.innerHTML = '';
    modal.append(body);
    modal.hidden = false;
    document.addEventListener('keydown', key);
    const first = body.querySelector('input,select');
    if (first) setTimeout(() => first.focus(), 30);
  });
}

export function confirmBox(title, text, ok = 'Evet') {
  return ask({ title, text: esc(text), ok, cancel: 'Vazgeç' }).then((v) => v !== null);
}

export function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Görsel açılamadı'));
    img.src = src;
  });
}

/** Büyük fotoğrafları küçültüp JPEG dataURL'e çevirir. */
export async function shrinkImage(dataUrl, maxSide = 2400, quality = 0.88) {
  const img = await loadImage(dataUrl);
  const k = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

export function pickFiles(accept, multiple = false) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept; inp.multiple = multiple;
    inp.onchange = () => resolve([...inp.files]);
    inp.click();
  });
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
