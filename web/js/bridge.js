// Masaüstü (pywebview) ile web sürümü arasındaki köprü.
// Masaüstünde Python fonksiyonları çağrılır; tarayıcıda (site sürümü) aynı işler tarayıcı içinde yapılır.

export const isDesktop = () => !!(window.pywebview && window.pywebview.api);

export function whenReady(timeout = 2500) {
  return new Promise((resolve) => {
    if (isDesktop()) return resolve(true);
    window.addEventListener('pywebviewready', () => resolve(true), { once: true });
    setTimeout(() => resolve(isDesktop()), timeout);
  });
}

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept;
    inp.onchange = () => resolve(inp.files[0] || null);
    inp.click();
  });
}

const web = {
  async get_status() { return { desktop: false, oda_path: null }; },
  async open_plan() {
    // Web sürümünde DWG/DXF okuma bir sunucu servisi gerektirir; şimdilik örnek plan açılır.
    const plan = await (await fetch('demo/ornek_plan.json')).json();
    return { ok: true, path: 'ornek_plan.dxf', plan, demo: true };
  },
  async load_plan() { return web.open_plan(); },
  async choose_oda() { return { cancelled: true }; },
  async open_url(url) { window.open(url, '_blank'); return true; },
  async autosave(content) { try { localStorage.setItem('kys_autosave', content); } catch { /* yer yok */ } return true; },
  async load_autosave() { try { return localStorage.getItem('kys_autosave'); } catch { return null; } },
  async clear_autosave() { try { localStorage.removeItem('kys_autosave'); } catch { /* yok say */ } return true; },
  async new_project() { return true; },
  async get_pref(k) { try { return JSON.parse(localStorage.getItem(`kys_pref_${k}`) || 'null'); } catch { return null; } },
  async set_pref(k, v) { try { localStorage.setItem(`kys_pref_${k}`, JSON.stringify(v)); } catch { /* yer yok */ } return true; },
  async relay_start() { return { error: 'web' }; },
  async save_project(content, name) { download(`${name}.kyp`, content, 'application/json'); return { ok: true }; },
  async open_project() {
    const f = await pickFile('.kyp,.json');
    if (!f) return { cancelled: true };
    return { ok: true, path: f.name, content: await f.text() };
  },
  async save_report(html, name) { download(`${name}.html`, html, 'text/html'); return { ok: true }; },
  async load_catalog() {
    try { return JSON.parse(localStorage.getItem('kys_catalog') || 'null'); } catch { return null; }
  },
  async save_catalog(items) {
    try { localStorage.setItem('kys_catalog', JSON.stringify(items)); } catch { /* yok say */ }
    return true;
  },
};

export async function call(name, ...args) {
  if (isDesktop()) return window.pywebview.api[name](...args);
  return web[name](...args);
}
