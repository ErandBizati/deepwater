// What is going on in the city, as one list. Reports from everywhere (a blast, a fallen house, a fire, shots, a monster) that belong together become one incident with a place, a danger area, a severity 1..5 and a state.
// rising -> running -> clearing -> over. Nothing in here knows about people, cars or three.js, so it can be tested alone.
const { hypot, min, max } = Math;
/** kind: [danger radius m, load] for one report of this size. Load adds up to the severity. */
export const REPORT = {
  explosion: s => [12 + 11 * s, min(9, .5 + .55 * s)], collapse: s => [24 + s * 1.2, 1.4 + s / 14], fire: s => [14 + 5 * Math.sqrt(max(0, s)), .25 + min(2, s / 40)], crash: s => [16, .45 * max(.5, min(3, s))], shots: () => [55, .28],
  attack: () => [45, .55], monster: s => [55 + 5 * s, 3.4 + s * .25], flood: s => [max(80, s), 6], nuke: s => [420 * Math.cbrt(max(.05, s)), 16], quake: s => [260, 5 + s], hurt: () => [10, .3], storm: s => [max(60, s), 4], falling: s => [20 + s, 1],
};
const STEP = [1.1, 3, 7, 14], levelOf = l => { let n = 1; for (const s of STEP) if (l >= s) n++; return n; };
/** What shapes the danger most, for people and for whoever is sent. */
const RANK = { nuke: 9, flood: 8, monster: 7, attack: 6, shots: 6, quake: 5, storm: 5, collapse: 4, falling: 4, explosion: 3, fire: 2, crash: 1, hurt: 0 };
export class Incident {
  constructor(id, kind, pos, r, t) { Object.assign(this, { id, kind, pos: [pos[0], pos[1] || 0, pos[2]], r, load: 0, level: 1, top: 1, state: 'rising', born: t, last: t, grew: t, since: t, calm: 0, by: null, fire: 0, hurt: 0, foes: 0, falling: false, kinds: { [kind]: 1 }, n: 0, work: 0 }); }
  /** Not yet safe to walk in. */
  get hot() { return this.state === 'rising' || this.state === 'running'; }
  has(...k) { return k.some(q => this.kinds[q]); }
}
export class Incidents {
  constructor({ cap = 8, onNew = null, onOver = null } = {}) { this.cap = cap; this.list = []; this.t = 0; this.id = 0; this.onNew = onNew; this.onOver = onOver; }
  clear() { this.list.length = 0; this.t = 0; }
  /** The incident this place belongs to; more = metres beyond the danger area. */
  at(pos, more = 0) { let b = null, bd = 1e9; for (const q of this.list) { const d = hypot(q.pos[0] - pos[0], q.pos[2] - pos[2]) - q.r - more; if (d < 0 && d < bd) { bd = d; b = q; } } return b; }
  report(kind, pos, size = 1, by = null) {
    const f = REPORT[kind]; if (!f || !pos || !Number.isFinite(pos[0] + pos[2])) return null; size = Number.isFinite(size) ? max(0, size) : 1; const [r, load] = f(size), wide = kind === 'nuke' || kind === 'flood'; let q = null, bd = 1e9;
    for (const i of this.list) { const d = hypot(i.pos[0] - pos[0], i.pos[2] - pos[2]), reach = max(i.r, r) * .8 + min(i.r, r) * .5 + 25; if (d < reach && d < bd || by && i.by === by && d < 400 && d < bd) { bd = d; q = i; } }
    if (!q && this.list.length >= this.cap) { const w = this.list.reduce((a, b) => (b.hot ? 100 : 0) + b.load < (a.hot ? 100 : 0) + a.load ? b : a); if (w.hot && w.load >= load) { let n = null; bd = 1e9; for (const i of this.list) { const d = hypot(i.pos[0] - pos[0], i.pos[2] - pos[2]); if (d < bd) { bd = d; n = i; } } if (bd < 500) q = n; else return null; } else this.end(w); }
    if (!q) { q = new Incident(++this.id, kind, pos, r, this.t); this.list.push(q); q.fresh = true; } else if (!q.hot) { q.state = 'running'; q.since = this.t; q.calm = 0; }
    q.n++; q.kinds[kind] = (q.kinds[kind] || 0) + 1; q.last = this.t; if (by) q.by = by; if (RANK[kind] > RANK[q.kind]) { q.kind = kind; if (wide || kind === 'monster') { q.pos = [pos[0], pos[1] || 0, pos[2]]; } }
    const d = hypot(q.pos[0] - pos[0], q.pos[2] - pos[2]); if (!q.fresh && d > 1 && !q.has('nuke', 'flood', 'monster')) { const w = load / (q.load + load); q.pos[0] += (pos[0] - q.pos[0]) * w; q.pos[2] += (pos[2] - q.pos[2]) * w; } const cover = hypot(q.pos[0] - pos[0], q.pos[2] - pos[2]) + r; q.r = max(q.r, wide ? cover : min(cover, 320)); /* many small things in one place count less and less */ q.load += load * (kind === 'nuke' ? 1 : 6 / (6 + q.kinds[kind] - 1)); this.level(q); if (q.fresh) { q.fresh = false; this.onNew?.(q); } return q;
  }
  level(q) { const l = levelOf(q.load); if (l > q.level) { q.grew = this.t; q.level = l; } q.top = max(q.top, q.level); }
  end(q) { const i = this.list.indexOf(q); if (i < 0) return; this.list.splice(i, 1); q.state = 'over'; this.onOver?.(q); }
  /** probe(q): looks at the place and sets q.fire (MW), q.hurt, q.foes, q.falling, q.work; one incident is asked per turn. */
  step(dt, probe = null) {
    if (!this.list.length) return; this.t += dt; if ((this.ask = (this.ask || 0) - dt) <= 0) { this.ask = max(.2, 1 / this.list.length); this.turn = ((this.turn || 0) + 1) % this.list.length; const q = this.list[this.turn]; probe?.(q); if (q.fire > 0) { const l = .8 + q.fire / 12; if (l > q.load) { q.load = l; this.level(q); } } }
    for (let i = this.list.length; i--;) { const q = this.list[i], busy = q.fire > .4 || q.foes > 0 || q.falling; if (busy) q.last = this.t; const quiet = this.t - q.last, hold = q.level < 2 ? 9 : 16;
      if (q.hot) { if (quiet > hold) { q.state = 'clearing'; q.since = this.t; } else if (q.state === 'rising' && this.t - q.grew > 10) { q.state = 'running'; q.since = this.t; } }
      else { if (busy) { q.state = 'running'; q.since = this.t; continue; } const t = this.t - q.since; if (t > (q.level < 2 ? 14 : 35 + 10 * q.level) && !(q.work > 0 && t < (q.hurt > 0 || q.care ? 600 : 240))) this.end(q); } }
  }
}
