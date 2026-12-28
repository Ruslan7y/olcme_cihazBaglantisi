// Ortak proje belgesi. Aynı anda birden çok kişi değiştirebilir: her bilgi (bir duvarın ölçüsü, bir kapı...)
// ayrı bir kayıttır, kayıtlar hangi sırayla gelirse gelsin herkeste aynı sonuca ulaşılır.
//   Kayıt: anahtar -> {v: değer, t: zaman, a: yazan}   Aynı anahtarda en yeni kayıt geçerlidir.
// Anahtarlar:
//   meta/name                         proje adı
//   f/<kat>                           {name, h, i}
//   r/<oda>/info                      {name, kind, h, floor}      (null = silindi)
//   r/<oda>/pos                       [x, y]  ilk köşe
//   r/<oda>/shape                     [{id, dir, sketch}]  (saat yönünün tersi)
//   r/<oda>/m/<duvar>/<kişi>          {v: metre, s: kaynak}       herkesin ölçüsü ayrı durur
//   r/<oda>/o/<açıklık>               {type, e: duvar, pos, width, sill, top, est}
//   r/<oda>/look                      {w: duvar rengi, f: zemin}
//   e/<eşya>                         {floor, type, x, y, rot, w, d, h, color}
//   s/<merdiven>                     {floor, x, y, rot, shape, width}
//   x/<oda>/<duvar|floor>             {p: foto, q: 4 köşe (0-1), w, d}   fotoğraftan kaplama
//   p/<foto>                          {room, e, w, h, by, at, th, note}
//   p/<foto>/l/<çizgi>                {k, a, b, c, v, s, txt}
//   u/<kişi>                          {name, color}
//   bg/<kat>, cams/<kat>              bilgisayardan gelen salt okunur plan ve kameralar
export class Doc {
  constructor(actor, dump = null) { this.actor = actor; this.m = new Map(); this.last = 0; if (dump) this.load(dump); }
  load(dump) { for (const [k, v, t, a] of dump) { this.m.set(k, { v, t, a }); this.last = Math.max(this.last, t); } }
  dump() { return [...this.m].map(([k, e]) => [k, e.v, e.t, e.a]); }
  get(k) { return this.m.get(k)?.v ?? null; }
  entry(k) { return this.m.get(k) || null; }
  /** Yerel değişiklik: kaydı yazar, gönderilecek işlemi döndürür. */
  set(k, v) { this.trace?.push([k, this.get(k)]); this.last = Math.max(this.last + 1, Date.now()); const op = [k, v ?? null, this.last, this.actor]; this.m.set(k, { v: op[1], t: op[2], a: op[3] }); return op; }
  /** Başkasından gelen işlem. Belge değiştiyse true. */
  apply(op) {
    if (!Array.isArray(op) || typeof op[0] !== 'string' || !Number.isFinite(op[2]) || typeof op[3] !== 'string') return false;
    const [k, v, t, a] = op, cur = this.m.get(k);
    this.last = Math.max(this.last, t);
    if (cur && (cur.t > t || (cur.t === t && cur.a >= a))) return false;
    this.m.set(k, { v, t, a }); return true;
  }
  /** Önekle başlayan, silinmemiş kayıtlar: [[kalan anahtar, değer, kayıt]] */
  list(prefix) { const out = []; for (const [k, e] of this.m) if (k.startsWith(prefix) && e.v !== null) out.push([k.slice(prefix.length), e.v, e]); return out; }
}
