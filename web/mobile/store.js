// Telefondaki kayıtlar (IndexedDB): projeler ve fotoğraflar internet olmadan da durur.
let dbp;
const db = () => (dbp ||= new Promise((ok, no) => { const r = indexedDB.open('kamera-olcu', 1); r.onupgradeneeded = () => { r.result.createObjectStore('proje'); r.result.createObjectStore('foto'); r.result.createObjectStore('ayar'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
const tx = async (s, mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction(s, mode), q = f(t.objectStore(s)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); };
export const get = (s, k) => tx(s, 'readonly', (o) => o.get(k));
export const put = (s, k, v) => tx(s, 'readwrite', (o) => o.put(v, k));
export const del = (s, k) => tx(s, 'readwrite', (o) => o.delete(k));
export const all = (s) => tx(s, 'readonly', (o) => o.getAll());
export const keys = (s) => tx(s, 'readonly', (o) => o.getAllKeys());
