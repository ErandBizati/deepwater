// What the player set for the interface and the feel of the game: kept in this game's own browser profile (a cookie, as in core/prefs.js), sent nowhere. Test pages always start from the standard values.
const KEY = 'deepwater-ui', NUM = { sense: [.2, 3, 1], fov: [.8, 1.35, 1], shake: [0, 1.5, 1], bloom: [0, 2, 1], grain: [0, 2, 1], crowd: [0, 1.6, 1], traffic: [0, 1.6, 1], clicks: [0, 1, .7], voices: [0, 1, 0], size: [.8, 1.3, 1] };
export const STARTS = ['ship', 'city', 'beach'];
const list = (l, n) => Array.isArray(l) ? [...new Set(l.filter(x => typeof x === 'string' && /^[\w:-]{1,40}$/.test(x)))].slice(0, n) : [];
export class UiPrefs {
  constructor() { this.subs = []; this.stamp = 0; const q = typeof location === 'undefined' ? null : new URLSearchParams(location.search); this.keep = !!q && (!q.has('test') || q.has('prefs')); let o = {}; if (this.keep) try { const m = document.cookie.split('; ').find(c => c.startsWith(KEY + '=')); if (m) o = JSON.parse(decodeURIComponent(m.slice(KEY.length + 1))) || {}; } catch { o = {}; } this.read(o); if (q && STARTS.includes(q.get('begin'))) this.start = q.get('begin'); }
  read(o) { for (const k in NUM) { const [a, b, d] = NUM[k], v = o[k]; this[k] = typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; } this.invertY = o.invertY === true; this.start = STARTS.includes(o.start) ? o.start : 'ship'; this.favs = list(o.favs, 14); this.recent = list(o.recent, 14); this.ahead = o.ahead === true; }
  set(k, v) { if (this[k] === v) return; this[k] = v; this.save(); for (const f of this.subs) f(k, v); }
  on(f) { this.subs.push(f); }
  reset() { const { favs, recent, start, ahead } = this; this.read({ favs, recent, start, ahead }); this.save(); for (const f of this.subs) for (const k of [...Object.keys(NUM), 'invertY']) f(k, this[k]); }
  has(id) { return this.favs.includes(id); }
  star(id) { this.favs = this.has(id) ? this.favs.filter(x => x !== id) : [id, ...this.favs].slice(0, 14); this.stamp++; this.save(); }
  used(id) { if (this.recent[0] === id) return; this.recent = [id, ...this.recent.filter(x => x !== id)].slice(0, 14); this.save(); }
  save() { if (!this.keep) return; clearTimeout(this.t); this.t = setTimeout(() => { const o = { start: this.start, invertY: this.invertY, ahead: this.ahead, favs: this.favs, recent: this.recent }; for (const k in NUM) if (this[k] !== NUM[k][2]) o[k] = this[k]; try { document.cookie = `${KEY}=${encodeURIComponent(JSON.stringify(o))}; max-age=31536000; path=/; SameSite=Strict`; } catch { /* then it holds until the game is closed */ } }, 300); }
}
