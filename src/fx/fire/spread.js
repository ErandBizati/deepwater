// How fire moves: one model for rooms, trees, grass, vehicles, props, people and spilled fuel. No three.js, no game objects: runs in node (test/fire-spread.test.mjs) and can be ported as it stands.
// A node is something that can burn as a whole (a room, a tree crown, four metres of grass). Burning nodes send out heat (kW per m2): radiation from the middle of their flame in all directions,
// hot gas inside the leaning plume above them, and for rooms the ways through doors, stairs, floors and windows. A node that has taken in enough of it lights. Wind and slope need no special rule:
// the wind lays the flame over, and what lies uphill is closer to it. Quantities are physical; `pace` in the table below is how much faster than life each kind burns, so a house takes minutes, not an hour.
export const KIND = { ROOM: 0, TREE: 1, GRASS: 2, VEHICLE: 3, PROP: 4, PERSON: 5, FUEL: 6, AWNING: 7, ROOF: 8 };
//            q: MW at full burn (rooms: per m2 of floor)  s: seconds of fuel at full burn  grow: s to full burn  crit: kW/m2 below which it never lights  need: kJ/m2 above that until it does  wet: how much rain and sap slow it  brand: burning bits it throws
export const FUELS = [
  { q: .24, s: 100, grow: 48, pass: 3.5, crit: 12, need: 400, wet: .2, brand: .5 }, { q: 5, s: 34, grow: 8, crit: 12, need: 420, wet: 1, brand: 1 }, { q: .9, s: 11, grow: 2.6, crit: 8.2, need: 150, wet: 2.2, brand: .15 },
  { q: 5, s: 150, grow: 45, crit: 14, need: 620, wet: .5, brand: .2 }, { q: .7, s: 70, grow: 14, crit: 11, need: 300, wet: .6, brand: .2 }, { q: .25, s: 40, grow: 3, crit: 9, need: 120, wet: .6, brand: 0 },
  { q: 6, s: 40, grow: 3, crit: 4, need: 25, wet: .1, brand: .05 }, { q: .8, s: 22, grow: 4, crit: 9, need: 110, wet: .8, brand: .5 }, { q: 1.6, s: 120, grow: 25, crit: 13, need: 500, wet: .8, brand: .8 } ];
export const COLD = 0, WARM = 1, BURN = 2, EMBER = 3, SPENT = 4;
const CELL = 8, key = (i, k) => (i + 32768) * 65536 + (k + 32768), ROUND = .25, ZONE = 24;
/** Flame height in metres for Q megawatts over a bed of width D (Heskestad's correlation). */
export const flameHeight = (Q, D) => Q > 0 ? Math.max(.25 * D + .1, .235 * Math.pow(Q * 1000, .4) - 1.02 * D * .8) : 0;
const rnd = n => { n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d); n = Math.imul(n ^ n >>> 12, 0x297a2d39); return ((n ^ n >>> 15) >>> 0) / 4294967296; };

export class Spread {
  constructor(cap = 65536, seed = 7) {
    this.cap = cap; const f = () => new Float32Array(cap); this.x = f(); this.y = f(); this.z = f(); this.r = f(); this.q = f(); this.fuel = f(); this.heat = f(); this.rec = f(); this.b = f(); this.wet = f(); this.char = f(); this.Q = f(); this.t = f(); this.life = f(); this.soil = f();
    this.kind = new Uint8Array(cap); this.state = new Uint8Array(cap); this.own = new Int32Array(cap); this.ix = new Int32Array(cap); this.side = new Uint8Array(cap); this.next = new Int32Array(cap); this.told = new Uint8Array(cap);
    this.owners = []; this.hash = new Map(); this.zones = new Set(); this.want = []; this.burn = []; this.warm = []; this.events = []; this.n = 0; this.s = seed; this.env = { wx: 0, wz: 0, rain: 0, air: 1, power: 1 }; this.at = 0; this.acc = 0; this.clock = 0; this.MW = 0; this.lit = 0; this.free = []; this.phase = this.cur = this.h = this.mw = 0;
  }
  rand() { this.s = (this.s * 1664525 + 1013904223) >>> 0; return this.s / 4294967296; }
  /** An object with several nodes. rooms: { nx, ny, nz, bx, by, bz, core, wood, open } adds the ways through doors, stairs, floors and windows. */
  owner(o) { this.owners.push(o); return this.owners.length - 1; }
  add(kind, x, y, z, { r = 1, q = 1, fuel = 1, wet = 0, own = -1, ix = 0, side = 0, soil = 1 } = {}) {
    let i = this.free.pop(); if (i === undefined) { if (this.n >= this.cap) return -1; i = this.n++; }
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.r[i] = r; this.q[i] = FUELS[kind].q * q; this.fuel[i] = 1; this.life[i] = FUELS[kind].s * fuel; this.heat[i] = this.rec[i] = this.b[i] = this.char[i] = this.Q[i] = this.t[i] = 0; this.wet[i] = wet; this.kind[i] = kind; this.state[i] = COLD; this.own[i] = own; this.ix[i] = ix; this.side[i] = side; this.soil[i] = soil; this.told[i] = 0;
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL)), h = this.hash.get(k); this.next[i] = h === undefined ? -1 : h; this.hash.set(k, i); return i;
  }
  _unhash(i) { const k = key(Math.floor(this.x[i] / CELL), Math.floor(this.z[i] / CELL)); let h = this.hash.get(k); if (h === i) { if (this.next[i] < 0) this.hash.delete(k); else this.hash.set(k, this.next[i]); return; } while (h !== undefined && h >= 0) { if (this.next[h] === i) { this.next[h] = this.next[i]; return; } h = this.next[h]; } }
  /** Things that drive or walk take their node along. */
  move(i, x, y, z) { if (Math.floor(x / CELL) === Math.floor(this.x[i] / CELL) && Math.floor(z / CELL) === Math.floor(this.z[i] / CELL)) { this.x[i] = x; this.y[i] = y; this.z[i] = z; return; } this._unhash(i); this.x[i] = x; this.y[i] = y; this.z[i] = z; const k = key(Math.floor(x / CELL), Math.floor(z / CELL)), h = this.hash.get(k); this.next[i] = h === undefined ? -1 : h; this.hash.set(k, i); }
  remove(i) { if (this.state[i] === 255) return; this._unhash(i); for (const L of [this.burn, this.warm]) { const p = L.indexOf(i); if (p >= 0) { L[p] = L[L.length - 1]; L.pop(); } } this.state[i] = 255; this.Q[i] = 0; this.b[i] = 0; this.free.push(i); }
  /** Calls fn(i, distance) for every node within r. */
  around(x, y, z, r, fn) { for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) for (let c = Math.floor((z - r) / CELL); c <= Math.floor((z + r) / CELL); c++) { let i = this.hash.get(key(a, c)); if (i === undefined) continue; for (; i >= 0; i = this.next[i]) { const d = Math.hypot(this.x[i] - x, this.y[i] - y, this.z[i] - z); if (d <= r) fn(i, d); } } }
  /** Asks the game to say what stands within r: it answers by add() for each zone in `want` (a square of ZONE metres). */
  need(x, z, r) { for (let a = Math.floor((x - r) / ZONE); a <= Math.floor((x + r) / ZONE); a++) for (let c = Math.floor((z - r) / ZONE); c <= Math.floor((z + r) / ZONE); c++) { const k = key(a, c); if (!this.zones.has(k)) { this.zones.add(k); this.want.push(a * ZONE, c * ZONE); } } }
  ignite(i, b = .06) { const s = this.state[i]; if (s === BURN || s === SPENT || s === 255 || this.fuel[i] <= .02 || this.env.air < .1) return false; if (s === WARM) { const p = this.warm.indexOf(i); if (p >= 0) { this.warm[p] = this.warm[this.warm.length - 1]; this.warm.pop(); } } this.state[i] = BURN; this.b[i] = b; this.heat[i] = 1; this.burn.push(i); this.lit++; this.events.push(1, i); const D = this.q[i]; this.need(this.x[i], this.z[i], 9 + 5 * Math.sqrt(D)); return true; }
  /** Heat from outside the model (torch, blast, burning ship): kW/m2 for dt seconds on everything within r. */
  expose(x, y, z, r, kw, dt) { let n = 0; this.around(x, y, z, r, (i, d) => { this.give(i, kw * (1 - .6 * d / r) * dt / ROUND); n++; }); return n; }
  give(i, f) { const s = this.state[i]; if (s === COLD) { this.state[i] = WARM; this.warm.push(i); this.rec[i] = f; } else if (s === WARM || s === BURN) this.rec[i] += f; }
  /** Water: kg per m2 on everything within r. Returns the heat it took out of burning things (steam), in MW. */
  douse(x, y, z, r, kg) { let st = 0; this.around(x, y, z, r, i => { const s = this.state[i]; if (s === 255) return; this.wet[i] = Math.min(6, this.wet[i] + kg); if (s === BURN) { st += Math.min(this.Q[i], kg * 2.2 / this.r[i]); this.b[i] -= kg * .55 / Math.sqrt(Math.max(1, this.q[i])); if (this.b[i] <= .03) this.quench(i); } this.heat[i] = Math.max(0, this.heat[i] - kg * .4); }); return st; }
  quench(i) { if (this.state[i] !== BURN) return; this.state[i] = this.fuel[i] > .08 ? EMBER : SPENT; this.b[i] = 0; this.Q[i] = 0; this.t[i] = 0; this.heat[i] = 0; const p = this.burn.indexOf(i); if (p >= 0) { this.burn[p] = this.burn[this.burn.length - 1]; this.burn.pop(); } this.events.push(3, i); }
  /** Moves fire on by dt seconds; the work of a quarter of a second is spread over the calls. events: [1 lit | 2 flashed over | 3 went out | 4 a third weaker, node]. */
  step(dt, ms = Infinity) { // ms: the longest this call may take; what is left waits for the next one
    this.acc += dt; this.clock += dt; const B = this.burn, end = ms === Infinity ? 0 : performance.now() + ms; let c = 0;
    if (!this.phase) { const n0 = B.length, to = this.acc >= ROUND ? n0 : Math.min(n0, Math.ceil(n0 * this.acc / ROUND)); for (; this.at < to; this.at++) { if (end && (++c & 3) === 0 && performance.now() > end) return; this._send(B[this.at]); } if (this.acc < ROUND) return; this.h = Math.min(1.2, this.acc); this.acc = 0; this.at = 0; this.mw = 0; this.phase = 1; this.cur = B.length - 1; }
    if (this.phase === 1) { if (!this._grow(this.h, end)) return; this.phase = 2; this.cur = this.warm.length - 1; }
    if (this._warm(this.h, end)) this.phase = 0;
  }
  /** What one burning node gives to everything around it. */
  _send(i) {
    const Q = this.Q[i]; if (Q < .004) return; const { x, y, z, r, state, own, env, kind } = this, k = kind[i], o = own[i], W = o >= 0 ? this.owners[o] : null, inside = k === 0; let X = x[i], Y = y[i], Z = z[i], q = Q; const w = Math.hypot(env.wx, env.wz);
    if (inside) { this._rooms(i, W); if (!this.side[i] || this.b[i] < .55) return; q = Q * .30; const s = this.side[i], fx = (s & 2 ? 1 : 0) - (s & 1 ? 1 : 0), fz = (s & 8 ? 1 : 0) - (s & 4 ? 1 : 0), a = fx * W.bx * .6, b = fz * W.bz * .6; X += W.c * a + W.s * b; Z += -W.s * a + W.c * b; } // a room only shines out of its windows
    const D = inside ? 2 : r[i] * 2, H = flameHeight(q, D), lean = Math.min(1.7, w * .42 / Math.sqrt(1 + H)), lx = w ? env.wx / w * lean : 0, lz = w ? env.wz / w * lean : 0, my = H * .42, mx = X + lx * my, mz = Z + lz * my, reach = Math.min(46, Math.sqrt(q * 300 / (12.57 * 2.2)) + 2 + H * lean), P = q * 330 / 12.57;
    for (let a = Math.floor((X - reach) / CELL), a1 = Math.floor((X + reach) / CELL); a <= a1; a++) for (let c = Math.floor((Z - reach) / CELL), c1 = Math.floor((Z + reach) / CELL); c <= c1; c++) {
      let j = this.hash.get(key(a, c)); if (j === undefined) continue; for (; j >= 0; j = this.next[j]) { const s = state[j]; if (s > BURN || j === i || o >= 0 && own[j] === o && kind[j] === 0 && inside) continue; if (kind[j] === 0 && !this.side[j]) continue;
        let dx = x[j] - mx, dy = y[j] - Y - my, dz = z[j] - mz; const R = r[j], d = Math.max(.35, Math.sqrt(dx * dx + dy * dy + dz * dz) - R * .8 - D * .2); let f = P / (d * d); if (f > 90) f = 90; // radiation
        const up = y[j] - Y; if (up > .3) { const px = x[j] - X - lx * up, pz = z[j] - Z - lz * up, wd = D * .5 + .16 * up + R; if (px * px + pz * pz < wd * wd) f += up < H ? 55 : 55 * Math.pow(H / up, 1.67); } else if (up > -1.2) { const px = x[j] - X, pz = z[j] - Z, dd = Math.sqrt(px * px + pz * pz), al = w ? (px * env.wx + pz * env.wz) / (w * (dd || 1)) : 0, tip = D * .5 + R + H * lean * Math.max(0, al) * .8; if (dd < tip + .4) f += 14 + 26 * Math.max(0, al) * Math.min(1, w / 8); } // contact, and flames laid on the ground by the wind
        if (kind[j] === 0) f *= k === 2 && !this.owners[own[j]]?.wood ? .15 : .55; /* burning grass blackens a stone wall, it does not light the room behind it */ if (f > 1.5) this.give(j, f); } }
    // burning bits carried off by the draught, far with the wind
    const br = FUELS[k].brand; if (br && Q > 1.5 && w > 1 && this.rand() < br * (inside ? Math.min(1, Math.max(0, (this.t[i] - 45) / 75)) : 1) /* a room throws burning bits out only once it has burnt through */ * ROUND * .02 * Math.min(4, Math.sqrt(Q)) * Math.min(2, w / 6) * env.power) { const d = (4 + 34 * this.rand() ** 2) * Math.min(2.2, w / 5) * (inside ? 1.2 : 1), a = (this.rand() - .5) * .7, ux = env.wx / w, uz = env.wz / w, tx = X + (ux - uz * a) * d, tz = Z + (uz + ux * a) * d; this.need(tx, tz, 4); this.events.push(5, i); this.spots ||= []; if (this.spots.length < 60) this.spots.push(tx, tz, Y, this.clock + d / w); }
  }
  /** Ways inside a building: doors and thin walls sideways, the stairwell and light floors upward, flames out of the window to the window above, embers down. */
  _rooms(i, W) {
    const b = this.b[i], full = b > .55 ? 1 : 0, base = W.first, c = this.ix[i], nx = W.nx, L = nx * W.nz, X = c % nx, Zc = ((c / nx) | 0) % W.nz, J = (c / L) | 0, sh = W.shaft(X, Zc), hot = b * b;
    const to = (e, f) => { const j = base[e]; if (j >= 0 && this.state[j] <= BURN && f > .5) this.give(j, f > 12 ? 12 + (f - 12) * FUELS[0].pass : f); };
    for (let f = 0; f < 4; f++) { const a = X + (f === 0 ? -1 : f === 1 ? 1 : 0), e = Zc + (f === 2 ? -1 : f === 3 ? 1 : 0); if (a < 0 || e < 0 || a >= nx || e >= W.nz) continue; const cc = a + nx * (e + W.nz * J), door = rnd(Math.min(c, cc) * 131 + (f >> 1) * 7 + W.seed); to(cc, hot * (W.open ? 34 : door < .5 ? 27 : door < .8 ? 19 : W.wood ? 16 : full * Math.min(15, 4 + this.t[i] * .12))); }
    if (J < W.ny - 1) { const up = c + L; to(up, hot * (sh ? 46 : W.wood ? 10 + Math.min(26, this.t[i] * .45) : full * Math.min(14.5, this.t[i] * .09)) + (this.side[i] ? full * (b - .4) * 42 : 0)); if (sh) for (let k = 2; k < 6 && J + k < W.ny; k++) to(c + L * k, hot * 34 / k); }
    if (J > 0) to(c - L, sh ? hot * 13 : W.wood ? hot * 13.4 * Math.min(1, this.t[i] / 40) : full * Math.min(13, this.t[i] * .07));
  }
  _grow(h, due = 0) {
    const { env, burn, state, kind, b, fuel, wet, Q, q, t, char, rec, side } = this; let mw = this.mw, c = 0;
    for (let n = Math.min(this.cur, burn.length - 1); n >= 0; n--) { if (due && (++c & 63) === 0 && performance.now() > due) { this.cur = n; this.mw = mw; return false; } const i = burn[n], F = FUELS[kind[i]], room = kind[i] === 0, back = Math.min(1.5, rec[i] / 30); rec[i] = 0; t[i] += h;
      if (env.rain > 0 && (!room || !side[i])) { if (!room) wet[i] = Math.min(3, wet[i] + env.rain * h * .05); }
      let g = b[i] / F.grow * 3 * (1 - b[i]) + .012 / F.grow * 3; if (room && b[i] > .45 && b[i] < .97) g *= 3.2; // hot smoke under the ceiling lights everything at once
      b[i] += h * (g * (1 + back) * env.power - (b[i] * wet[i] * .16 * F.wet + (room ? 0 : env.rain * (kind[i] === KIND.TREE ? .13 : .035) * F.wet)) - (env.air < .9 ? (1 - env.air) * .5 : 0)); if (wet[i] > 0) wet[i] = Math.max(0, wet[i] - h * (.03 + .10 * b[i])); if (b[i] > 1) b[i] = 1;
      if (room && b[i] > .55 && !(this.told[i] & 1)) { this.told[i] |= 1; this.events.push(2, i); }
      const left = fuel[i]; fuel[i] -= h * b[i] / this.life[i] * (.7 + .3 * env.power); const end = left < .3 ? .15 + .85 * left / .3 : 1; char[i] = Math.min(1, Math.max(char[i], (1 - fuel[i]) * 1.5)); Q[i] = q[i] * b[i] * end; mw += Q[i];
      const st = (1 - fuel[i]) * 3 | 0; if (st > (this.told[i] >> 1)) { this.told[i] = this.told[i] & 1 | st << 1; this.events.push(4, i); }
      if (b[i] <= .02 || fuel[i] <= .004) { state[i] = fuel[i] > .08 ? EMBER : SPENT; Q[i] = 0; b[i] = 0; t[i] = 0; this.heat[i] = 0; burn[n] = burn[burn.length - 1]; burn.pop(); this.events.push(3, i); } }
    this.MW = mw; const S = this.spots; if (S) for (let a = S.length - 4; a >= 0; a -= 4) if (this.clock >= S[a + 3]) { this._land(S[a], S[a + 1], S[a + 2]); S.splice(a, 4); } return true;
  }
  /** A burning bit comes down: dry grass, litter, awnings and wooden roofs may take it, a tiled one does not. */
  _land(x, z, y) { let best = -1, bd = 4; for (let a = Math.floor((x - 4) / CELL); a <= Math.floor((x + 4) / CELL); a++) for (let c = Math.floor((z - 4) / CELL); c <= Math.floor((z + 4) / CELL); c++) { let i = this.hash.get(key(a, c)); if (i === undefined) continue; for (; i >= 0; i = this.next[i]) { const d = Math.hypot(this.x[i] - x, this.z[i] - z) - this.r[i]; if (d < bd && this.state[i] < BURN && this.y[i] < y + 25) { bd = d; best = i; } } } if (best < 0) return; const W = this.owners[this.own[best]], roof = !W || this.kind[best] ? 1 : W.wood ? 1 : .12; const F = [.10, .22, .45, .03, .18, .02, .9, .5, .3][this.kind[best]]; if (this.rand() < F * roof / (1 + 2.5 * this.wet[best]) * (1 - .8 * this.env.rain)) this.ignite(best, .03); }
  _warm(h, end = 0) {
    const { warm, state, rec, heat, wet, kind, env } = this; let c = 0; for (let n = Math.min(this.cur, warm.length - 1); n >= 0; n--) { if (end && (++c & 63) === 0 && performance.now() > end) { this.cur = n; return false; } const i = warm[n]; if (state[i] !== WARM) { warm[n] = warm[warm.length - 1]; warm.pop(); continue; } const F = FUELS[kind[i]], f = rec[i]; rec[i] = 0; if (env.rain > 0 && kind[i]) wet[i] = Math.max(env.rain * 1.8, Math.min(3, wet[i] + env.rain * h * .05)); /* it has rained before the fire came */
      if (f > F.crit * .6 && wet[i] > 0) wet[i] = Math.max(0, wet[i] - h * f * .0035 / F.wet); const over = f - F.crit * (1 + .25 * wet[i] * F.wet);
      if (over > 0) heat[i] += h * over / (F.need * (1 + 1.6 * wet[i] * F.wet)) * env.power; else heat[i] -= h * (.012 + .02 * env.rain);
      if (heat[i] >= 1) { warm[n] = warm[warm.length - 1]; warm.pop(); state[i] = COLD; this.ignite(i); } else if (heat[i] <= 0) { heat[i] = 0; state[i] = COLD; warm[n] = warm[warm.length - 1]; warm.pop(); } } return true;
  }
  clear() { this.n = 0; this.hash.clear(); this.zones.clear(); this.owners.length = this.want.length = this.burn.length = this.warm.length = this.events.length = this.free.length = 0; if (this.spots) this.spots.length = 0; this.MW = this.lit = this.at = this.acc = this.phase = 0; }
}
/** Rooms of a building as nodes. b: { x, y, z, yaw, W, D, nx, ny, nz, bx, by, bz, mat, seed, has, core, open }. Returns the owner record (first: node per cell or -1). */
export function addBuilding(S, b, { fuel = 1, wet = 0, ref = b } = {}) {
  const { nx, ny, nz, bx, by, bz } = b, c = Math.cos(b.yaw), s = Math.sin(b.yaw), core = b.core, has = (i, j, k) => i >= 0 && k >= 0 && j >= 0 && i < nx && k < nz && j < ny && (!b.has || b.has(i, j, k)), si = core ? (core[0] + core[2]) >> 1 : nx >> 1, sk = core ? (core[1] + core[3]) >> 1 : nz >> 1;
  const W = { ref, nx, ny, nz, bx, by, bz, c, s, seed: b.seed | 0, wood: b.mat === 'wood' || b.mat === 'shed', open: b.mat === 'shed', first: new Int32Array(nx * ny * nz).fill(-1), shaft: (i, k) => i === si && k === sk, burnt: 0 }, o = S.owner(W); W.id = o;
  for (let j = 0, q = 0; j < ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++, q++) { if (!has(i, j, k) || b.open && !j) continue; const lx = (i + .5) * bx - b.W / 2, lz = (k + .5) * bz - b.D / 2, side = (has(i - 1, j, k) ? 0 : 1) | (has(i + 1, j, k) ? 0 : 2) | (has(i, j, k - 1) ? 0 : 4) | (has(i, j, k + 1) ? 0 : 8), v = rnd(q * 37 + W.seed * 11);
    const n = S.add(0, b.x + c * lx + s * lz, b.y + j * by + by * .35, b.z - s * lx + c * lz, { r: Math.min(bx, bz) * .5, q: bx * bz * (.75 + .5 * v), fuel: fuel * (.7 + .7 * rnd(q * 91 + W.seed)) * (W.shaft(i, k) ? .5 : 1), wet, own: o, ix: q, side }); if (n < 0) return W; W.first[q] = n; }
  return W;
}
