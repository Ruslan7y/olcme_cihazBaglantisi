// Canlı bağlantı: değişiklikleri şifreler, gönderir, başkalarınınkini alır.
// Bağlantı yokken değişiklikler kuyrukta bekler, bağlanınca kendiliğinden gider.
const nacl = () => window.nacl;
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
export const unb64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
export const b64u = (u) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/'));
export const token = (n = 18) => b64u(nacl().randomBytes(n));

/** kind mesajın türüdür: şifreli bir kutu başka bir yere taşınamaz. */
export function seal(key, kind, data) { const n = nacl().randomBytes(24), box = nacl().secretbox(enc.encode(JSON.stringify([kind, data])), n, key), u = new Uint8Array(24 + box.length); u.set(n); u.set(box, 24); return b64(u); }
export function unseal(key, kind, box) {
  try { const u = unb64(box), m = nacl().secretbox.open(u.subarray(24), u.subarray(0, 24), key); if (!m) return null; const [k, d] = JSON.parse(dec.decode(m)); return k === kind ? d : null; } catch { return null; }
}

/** QR içeriği. Anahtar # işaretinden sonra olduğu için sunucuya hiç gönderilmez. */
export function inviteLink({ url, room, key, invite, name }) { return `${url.replace(/^ws/, 'http').replace(/\/$/, '')}/j#${b64u(enc.encode(JSON.stringify({ u: url, r: room, k: b64u(key), i: invite, n: name })))}`; }
export function readInvite(text) {
  try {
    const h = String(text).trim().split(/#|[?&]d=/).pop(), o = JSON.parse(dec.decode(unb64u(h))), key = unb64u(o.k);
    if (!/^wss?:\/\//.test(o.u) || !o.r || key.length !== 32) return null;
    return { url: o.u, room: o.r, key, invite: o.i, name: o.n || '' };
  } catch { return null; }
}

export const REFUSED = {
  dolu: 'Bu projede yer kalmadı.', cok_deneme: 'Çok fazla deneme yapıldı. Bir dakika sonra tekrar deneyin.', gecersiz: 'Bağlantı bilgisi geçersiz.', proje_yok: 'Bu proje sunucuda bulunamadı. Bilgisayardan yeni QR kod açın.',
  sunucu_sifresi: 'Sunucu şifresi yanlış ya da eksik.', kimlik: 'Bu cihaz tanınmadı.', cikarildi: 'Proje sahibi bu cihazı projeden çıkardı.', davet_gecersiz: 'QR kodun süresi dolmuş. Bilgisayardan yeni kodu okutun.',
  onay_bekliyor: 'Bilgisayardan onay bekleniyor.', yalniz_izleme: 'Bu projede yalnız izleme yetkiniz var.', yetki_yok: 'Bunu yalnız proje sahibi yapabilir.', proje_dolu: 'Projenin sunucudaki yeri doldu.', bilinmeyen: 'Sunucu sürümü eski.',
};

export class Link {
  /** o: {doc, conf:{url, room, key, member, secret, invite, owner?, access?}, me:{name, color, dev}, queue, blobs:{get,put}, on:{status, change, members, here, blob, refused, queue}} */
  constructor(o) {
    Object.assign(this, { doc: o.doc, conf: o.conf, me: o.me, blobs: o.blobs, on: o.on || {} });
    this.queue = o.queue || []; this.wait = o.waiting || []; this.since = o.since || 0;
    this.state = 'off'; this.role = null; this.members = []; this.here = new Map(); this.tries = 0; this.asked = new Map(); this.stopped = true;
  }
  _st(s) { if (this.state === s) return; this.state = s; this.on.status?.(s); }
  start() { this.stopped = false; this._open(); this._net = () => { if (this.state !== 'on' && this.state !== 'pending') { this.tries = 0; this._open(); } }; window.addEventListener('online', this._net); document.addEventListener('visibilitychange', this._vis = () => { if (!document.hidden) this._net(); }); return this; }
  stop() { this.stopped = true; clearTimeout(this.timer); clearInterval(this.pinger); window.removeEventListener('online', this._net); document.removeEventListener('visibilitychange', this._vis); const w = this.ws; this.ws = null; w?.close(); this._st('off'); }

  _open() {
    if (this.stopped || (this.ws && this.ws.readyState <= 1)) return;
    clearTimeout(this.timer); this._st('connecting');
    let ws; try { ws = new WebSocket(this.conf.url); } catch { this._st('error'); return; }
    this.ws = ws; this.ahead = new Set(); const c = this.conf;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', room: c.room, member: c.member, secret: c.secret, invite: c.invite, owner: c.owner, access: c.access, name: seal(c.key, 'name', this.me), since: this.since }));
    ws.onmessage = (e) => { if (this.ws === ws) { this.heard = Date.now(); this._msg(JSON.parse(e.data)); } };
    ws.onclose = () => { if (this.ws !== ws) return; this.ws = null; clearInterval(this.pinger); this.here.clear(); this.members = this.members.map((m) => ({ ...m, on: false })); if (this.stopped) return; this._st('waiting'); this.timer = setTimeout(() => this._open(), Math.min(15000, 600 * 1.7 ** this.tries++) * (0.8 + Math.random() * 0.4)); };
    clearInterval(this.pinger); this.heard = Date.now();
    this.pinger = setInterval(() => { if (Date.now() - this.heard > 32000) { const w = this.ws; w?.close(); w?.onclose?.(); return; } this._send({ t: 'ping' }); }, 12000);
  }
  _send(m) { if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify(m)); return true; } return false; }

  _msg(m) {
    const K = this.conf.key;
    if (m.t === 'op') {
      this._saw(m.seq);
      const ops = unseal(K, 'op', m.box); if (!Array.isArray(ops)) return;
      const keys = ops.filter((o) => this.doc.apply(o)).map((o) => o[0]); if (keys.length) { if (this.loading) this.loading.push(...keys); else this.on.change?.(keys, m.from); }
    } else if (m.t === 'welcome') { this.role = m.role; this.approve = !!m.approve; this.tries = 0; if (m.role === 'pending') this._st('pending'); else this.loading = []; }
    else if (m.t === 'synced') { const k = this.loading || []; this.loading = null; this._st('on'); if (k.length) this.on.change?.(k, null); this.on.synced?.(); this._flush(true); }
    else if (m.t === 'role') { this.role = m.role; this.on.status?.(this.state); }
    else if (m.t === 'ack') { this._saw(m.seq); this.queue = this.queue.filter((q) => q.id !== m.id); this.on.queue?.(); if (!this.queue.length) this.on.status?.(this.state); }
    else if (m.t === 'members') { this.members = m.list.map((q) => ({ ...q, ...(unseal(K, 'name', q.name) || { name: '?' }), id: q.id, role: q.role })); for (const id of [...this.here.keys()]) if (!this.members.find((q) => q.id === id)?.on) this.here.delete(id); this.on.members?.(this.members); }
    else if (m.t === 'here') { const d = unseal(K, 'here', m.box); if (d) { this.here.set(m.from, { ...d, at: Date.now() }); this.on.here?.(); } }
    else if (m.t === 'blobok') { this.wait = this.wait.filter((id) => id !== m.id); this.on.queue?.(); this.sending = null; this._blobs(); }
    else if (m.t === 'blobnew') this.on.blob?.(m.id, null);
    else if (m.t === 'blobdata') { const d = m.box && unseal(K, `blob:${m.id}`, m.box); if (d) this.blobs.put(m.id, d); const w = this.asked.get(m.id) || []; this.asked.delete(m.id); w.forEach((f) => f(d || null)); }
    else if (m.t === 'refused') { if (m.final) { this.stopped = true; this._st('refused'); } this.on.refused?.(m.code, REFUSED[m.code] || m.code, !!m.final); }
  }
  /** Yalnız eksiksiz gelen sıraya kadar ilerlenir: arada bir işlem kaldıysa yeniden bağlanınca tekrar istenir. */
  _saw(seq) { if (seq <= this.since) return; this.ahead ||= new Set(); this.ahead.add(seq); while (this.ahead.delete(this.since + 1)) this.since++; }

  /** Yerel değişiklikleri gönder. ops: Doc.set çıktıları. */
  push(ops) { if (!ops.length) return; const q = { id: token(9), ops }; this.queue.push(q); this.on.queue?.(); if (this.state === 'on') this._post(q); }
  _post(q) { this._send({ t: 'op', id: q.id, box: seal(this.conf.key, 'op', q.ops) }); }
  _flush() { if (this.role === 'viewer') return; for (const q of this.queue) this._post(q); this.sending = null; this._blobs(); }
  presence(d) { if (this.state === 'on') this._send({ t: 'here', box: seal(this.conf.key, 'here', d) }); }

  async addBlob(id, data) { await this.blobs.put(id, data); this.wait.push(id); this.on.queue?.(); this._blobs(); }
  async _blobs() {
    if (this.state !== 'on' || this.sending || !this.wait.length || this.role === 'viewer') return;
    const id = this.sending = this.wait[0], d = await this.blobs.get(id);
    if (!d) { this.wait = this.wait.filter((q) => q !== id); this.sending = null; this._blobs(); return; }
    if (!this._send({ t: 'blob', id, box: seal(this.conf.key, `blob:${id}`, d) })) this.sending = null;
  }
  async blob(id) {
    const d = await this.blobs.get(id); if (d) return d;
    if (this.state !== 'on') return null;
    return new Promise((ok) => { const w = this.asked.get(id); if (w) { w.push(ok); return; } this.asked.set(id, [ok]); this._send({ t: 'getblob', id }); setTimeout(() => { const l = this.asked.get(id); if (l) { this.asked.delete(id); l.forEach((f) => f(null)); } }, 30000); });
  }
  member(id, role) { this._send({ t: 'member', id, role }); }
  setInvite(code) { this.conf.invite = code; this._send({ t: 'invite', code }); }
  setApprove(on) { this.approve = on; this._send({ t: 'approve', on }); }
  get pending() { return this.queue.length + this.wait.length; }
}
