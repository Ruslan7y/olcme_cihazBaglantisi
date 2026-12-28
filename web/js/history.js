// Geri al / yinele ve otomatik kayıt. Durumun metin kopyaları tutulur; plan ve fotoğraf gibi büyük, değişmeyen
// parçalar tekrar tekrar kopyalanmaz (depoda bir kez saklanır).
export class History {
  constructor({ capture, restore, onChange, max = 80 }) {
    this.capture = capture; this.restore = restore; this.onChange = onChange; this.max = max;
    this.list = []; this.at = -1; this.store = []; this.objId = new WeakMap(); this.strId = new Map(); this.lock = false;
  }

  _snap() {
    const key = (v) => {
      const obj = typeof v === 'object', m = obj ? this.objId : this.strId;
      let id = m.get(v);
      if (id === undefined) { id = this.store.push(v) - 1; m.set(v, id); }
      return `\u0001ref:${id}`;
    };
    return JSON.stringify(this.capture(), (k, v) => (k === 'plan' && v && typeof v === 'object') || (typeof v === 'string' && v.length > 4000) ? key(v) : v);
  }

  reset() { this.list = [this._snap()]; this.at = 0; this.onChange?.(this, false); }

  /** Durum değiştiyse yeni bir adım ekler. */
  tick() {
    if (this.lock || this.at < 0) return false;
    const s = this._snap();
    if (s === this.list[this.at]) return false;
    this.list.length = this.at + 1;
    this.list.push(s);
    if (this.list.length > this.max) this.list.shift();
    this.at = this.list.length - 1;
    this.onChange?.(this, true);
    return true;
  }

  get canUndo() { return this.at > 0; }
  get canRedo() { return this.at < this.list.length - 1; }

  async go(d) {
    if (this.lock) return false;
    this.tick();
    if (d < 0 ? !this.canUndo : !this.canRedo) return false;
    this.lock = true;
    try {
      this.at += d;
      await this.restore(JSON.parse(this.list[this.at], (k, v) => (typeof v === 'string' && v.startsWith('\u0001ref:') ? this.store[+v.slice(5)] : v)));
      this.list[this.at] = this._snap(); // yükleme sırasında eklenen varsayılanlar yeni adım sayılmasın
    } finally { this.lock = false; }
    this.onChange?.(this, true);
    return true;
  }
}
