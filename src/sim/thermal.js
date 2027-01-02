// Heat, fire, corrosion and frost on the dent grid (2 x 2 x 2 voxels per cell) of one vessel. Only touched cells cost anything.
// Writes vessel.surface (heat, char, corrosion, frost) and vessel.soft (per chunk strength), eats voxels when cells melt, burn or dissolve.
import { clamp, toLocal, toWorld, dirToLocal } from './math.js';
export const AMBIENT = 20;
/** What can burn in a cell. ign: deg C at which it lights; load: fuel; use: fuel per second at full fire; hot, top: how fast and how far it heats itself; send: what neighbours get of it; k: conduction; eat: voxels it loses while burning; soak: how fast heat from outside warms it.
    A ship is steel: what burns is what people brought into her. Paint on a bare plate goes out by itself, a furnished cabin does not. */
export const STUFF = [
  { name: 'bare',    ign: 9999, load: 0,   use: .01,   hot: 0,   top: 0,   send: 0,   k: .035, eat: 0,   soak: 1 },
  { name: 'paint',   ign: 430,  load: .10, use: .010,  hot: 55,  top: 540, send: .15, k: .035, eat: 0,   soak: 1 },
  { name: 'planks',  ign: 350,  load: .22, use: .0060, hot: 70,  top: 660, send: .24, k: .018, eat: 0,   soak: 1.8 }, // timber laid on a steel deck
  { name: 'cabin',   ign: 340,  load: .85, use: .0058, hot: 95,  top: 820, send: .36, k: .012, eat: 0,   soak: 1.6 }, // panels, bedding, carpet, paper, plastics
  { name: 'machine', ign: 380,  load: .50, use: .0050, hot: 110, top: 880, send: .50, k: .020, eat: 0,   soak: 1.2 }, // oil in the lagging, cables
  { name: 'cargo',   ign: 335,  load: 1.1, use: .0052, hot: 90,  top: 840, send: .34, k: .011, eat: 0,   soak: 1.5 },
  { name: 'timber',  ign: 300,  load: 1.6, use: .0110, hot: 95,  top: 800, send: 2.2, k: .010, eat: 2.6, soak: 2.4 },
  { name: 'plastic', ign: 360,  load: .9,  use: .0140, hot: 105, top: 780, send: 1.7, k: .010, eat: 4.2, soak: 2.2 } ];
const BARE = 0, PAINT = 1, PLANKS = 2, CABIN = 3, MACH = 4, CARGO = 5, TIMBER = 6, GRP = 7, CROWD = 150; // CROWD: burning cells of one ship from which on fire spreads more slowly
const SHARE = [0, .5, 1, .55, 1, 1, .6, .2, 0, 1]; // of the load, by structure: empty hull deck bulkhead superstructure machine funnel keel ice cargo
/** What a room holds, by its name. */
export function roomStuff(r) { const n = r?.name || ''; if (r?.content || /tank|void|peak|bottom|ballast|casks|pontoon|column|dome|reactor/i.test(n) && !/cabin|mess/i.test(n)) return BARE; if (/engine|boiler|machin|generator|turbine|dynamo|pump|thruster|pod|steering|motor|workshop|winch|fuel|casing/i.test(n)) return MACH; if (/hold|store|cargo|net|laundry|locker|hangar|magazine/i.test(n)) return CARGO; return CABIN; }
const MELT = 1330, a3 = [0, 0, 0], b3 = [0, 0, 0];
/** Plate temperature at which a surface gives off as much as `kw` kW per m2 bring in, above ambient. */
const balance = kw => Math.pow(kw * 1.764e10, .25) - 293;
const steelStrength = T => T < 380 ? 1 : T < 620 ? 1 - (T - 380) / 240 * .5 : T < 850 ? .5 - (T - 620) / 230 * .4 : T < 1100 ? .1 - (T - 850) / 250 * .08 : .02;

/** What a vessel is made of. Wooden and plastic hulls burn and melt away; steel only loses its paint, fittings and strength. */
export function materialOf(bp) { const m = bp.material || bp.hullMaterial; if (m === 'wood' || bp.kind === 'sailship' || bp.wood) return 'wood'; if (m === 'plastic' || bp.kind === 'speedboat' || bp.kind === 'skiff') return 'plastic'; if (bp.kind === 'iceberg' || m === 'ice') return 'ice'; return 'steel'; }

export class Thermal {
  constructor(V) {
    const bp = this.bp = V.bp, D = this.D = V.dentDims, n = this.n = D[0] * D[1] * D[2]; this.V = V; this.c2 = bp.cell * 2; this.kindOf = materialOf(bp); this.H = V.hull;
    this.T = new Float32Array(n); this.fuel = new Float32Array(n); this.burn = new Float32Array(n); this.corr = new Float32Array(n); this.frost = new Float32Array(n); this.char = new Float32Array(n); this.eat = new Float32Array(n); // T is degrees above ambient
    this.stuff = new Uint8Array(n); this.load0 = new Float32Array(n); this.feet = null; this.footT = 0; this.held = 0; this.solids = new Uint8Array(n); this.main = new Uint8Array(n); this.inAct = new Uint8Array(n); this.act = new Int32Array(1024); this.nAct = 0; this.burning = 0; this.hot = 0; this.frosted = 0; this.killed = 0;
    this.step2 = [1, -1, D[0], -D[0], D[0] * D[1], -D[0] * D[1]]; this.at = 0; this.acc = 0; this.passT = 0; this.soften = new Float32Array(this.H.nC); this.softSeen = new Uint8Array(this.H.nC); this.softMin = 1; this.cook = this.fuse = null; this.rooms = null;
    if (!V.surface || V.surface.length !== 4 * n) { V.surface = new Uint8Array(4 * n); V.surfVersion = 0; } if (!V.soft) V.soft = new Float32Array(this.H.nC).fill(1); this.surf = V.surface;
    const { nx, ny, nz, mat } = bp, I = V.integrity, nxy = nx * ny, N = nxy * nz, sp = this.H.space0 || V.space, steel = this.kindOf === 'steel', all = this.kindOf === 'wood' ? TIMBER : this.kindOf === 'plastic' ? GRP : BARE, RS = steel ? (bp.rooms || []).map(roomStuff) : null, deck = steel && /liner|battleship/.test(bp.kind) ? PLANKS : PAINT, RANK = [0, 1, 2, 5, 3, 4, 6, 7];
    for (let k = 0, v = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, v++) { const m = mat[v]; if (!m || !I[v]) continue; const c = (i >> 1) + D[0] * ((j >> 1) + D[1] * (k >> 1)); this.solids[c]++; let k0 = all, f = 0; if (steel) { k0 = m === 9 ? CARGO : m === 5 ? MACH : m === 7 || m === 8 ? BARE : PAINT; if (m === 2 && j < ny - 1 && !mat[v + nx] && sp[v + nx] === -1) k0 = deck; /* a weather deck: what lies below it only gets the heat that comes through */ else if (k0 === PAINT) for (let q = 0; q < 6; q++) { const w = q === 0 ? (i ? v - 1 : -1) : q === 1 ? (i < nx - 1 ? v + 1 : -1) : q === 2 ? (j ? v - nx : -1) : q === 3 ? (j < ny - 1 ? v + nx : -1) : q === 4 ? v - nxy : v + nxy; if (w < 0 || w >= N || mat[w]) continue; const r = sp[w], t = r >= 0 ? RS[r] : PAINT; if (RANK[t] > RANK[k0]) k0 = t; } }
      f = STUFF[k0].load * (steel ? SHARE[m] : m === 8 ? 0 : 1); if (f >= this.fuel[c]) { this.fuel[c] = f; this.main[c] = m; this.stuff[c] = k0; } else if (!this.main[c]) { this.main[c] = m; this.stuff[c] = k0; } }
    this.load0.set(this.fuel);
    this.version = V.version; this.dirtySurf();
  }
  dirtySurf() { this.V.surfVersion = (this.V.surfVersion || 0) + 1; }
  /** Repair or reset of the vessel: forget everything. */
  reset() { for (const a of [this.T, this.burn, this.corr, this.frost, this.char, this.eat, this.inAct]) a.fill(0); this.fuel.set(this.load0); this.held = 0; this.nAct = 0; this.surf.fill(0); this.V.soft.fill(1); this.burning = this.hot = this.frosted = 0; this.cook = this.fuse = null; this.dirtySurf(); }
  wake(c) { if (this.inAct[c]) return; this.inAct[c] = 1; if (this.nAct === this.act.length) { const a = new Int32Array(this.act.length * 2); a.set(this.act); this.act = a; } this.act[this.nAct++] = c; }
  cellOfVoxel(v) { const { nx, ny } = this.bp, D = this.D; return ((v % nx) >> 1) + D[0] * (((((v / nx) | 0) % ny) >> 1) + D[1] * (((v / (nx * ny)) | 0) >> 1)); }
  cellAt(lx, ly, lz) { const O = this.bp.origin, D = this.D, i = Math.floor((lx - O[0]) / this.c2), j = Math.floor((ly - O[1]) / this.c2), k = Math.floor((lz - O[2]) / this.c2); return i < 0 || j < 0 || k < 0 || i >= D[0] || j >= D[1] || k >= D[2] ? -1 : i + D[0] * (j + D[1] * k); }
  centre(c, o) { const D = this.D, O = this.bp.origin, s = this.c2; o[0] = O[0] + (c % D[0] + .5) * s; o[1] = O[1] + (((c / D[0]) | 0) % D[1] + .5) * s; o[2] = O[2] + (((c / (D[0] * D[1])) | 0) + .5) * s; return o; }
  firstVoxel(c) { const D = this.D, { nx, ny } = this.bp; return (c % D[0]) * 2 + nx * ((((c / D[0]) | 0) % D[1]) * 2 + ny * ((c / (D[0] * D[1])) | 0) * 2); }
  bodyOf(c) { const V = this.V, { nx, ny, nz } = this.bp, v = this.firstVoxel(c), N = nx * ny * nz; for (let q = 0; q < 8; q++) { const u = v + (q & 1) + (q & 2 ? nx : 0) + (q & 4 ? nx * ny : 0); if (u < N && V.integrity[u]) return V.bodies[V.owner[u]]; } return null; }
  /** Pull the cell towards temperature `to` (deg C) at `rate` per second. */
  touch(c, to, rate, dt) { if (c < 0) return; const t = to - AMBIENT; this.T[c] += (t - this.T[c]) * Math.min(.9, rate * dt); this.wake(c); }
  add(c, dT) { this.T[c] = clamp(this.T[c] + dT, -210, 3200); this.wake(c); }
  ignite(c) { if (c < 0 || this.burn[c] || this.fuel[c] < .04 || !this.solids[c] || this.frost[c] > .4) return false; this.burn[c] = .05; const g = STUFF[this.stuff[c]].ign; if (this.T[c] < g) this.T[c] = Math.min(g, 480); this.wake(c); return true; }
  /** Heat falling on a cell from flames beside it, in kW per m2: 12 for a big fire some metres off, 50 to 100 inside the flames. Warms it towards the temperature at which it gives off as much again. */
  expose(c, kw, dt) { if (c < 0 || !(kw > 1) || !this.solids[c]) return; const t = this.T[c], to = balance(kw); if (t < to) { this.T[c] = Math.min(to, t + kw * .22 * STUFF[this.stuff[c]].soak * dt); this.wake(c); } }
  /** Remove `amount` integrity units from the voxels of a cell. Returns the voxels destroyed. */
  erode(c, amount) {
    const V = this.V, { nx, ny, nz } = this.bp, v0 = this.firstVoxel(c), i0 = v0 % nx, j0 = ((v0 / nx) | 0) % ny, k0 = (v0 / (nx * ny)) | 0; let n = 0, left = 0;
    for (let k = k0; k < Math.min(nz, k0 + 2); k++) for (let j = j0; j < Math.min(ny, j0 + 2); j++) for (let i = i0; i < Math.min(nx, i0 + 2); i++) { const v = i + nx * (j + ny * k); if (!V.integrity[v]) continue; const a = amount * (.35 + 1.3 * Math.random()), q = (a | 0) + (Math.random() < a % 1 ? 1 : 0); if (!q) { left++; continue; } if (V.damage(v, q)) n++; else left++; }
    this.solids[c] = left; this.killed += n; this.changed = true; return n;
  }

  /** env: { sea(x,z), time, rain, gravity }; out: { melt(c, n), fire(c), steam(c, k), wood(c) } callbacks take the cell index. */
  step(dt, env, out) {
    this.acc += dt; this.passT += dt; if (!this.nAct) { this.passT = 0; return; }
    const per = Math.max(400, Math.ceil(this.nAct / 4)); let left = Math.min(per, 2600); if (this.at === 0) { this.dtPass = Math.min(.25, this.passT); this.passT = 0; this.nBurn = this.nHot = this.nFrost = 0; }
    const { V, T, D, fuel, burn, corr, frost, char, act, solids, surf, step2 } = this, h = this.dtPass, dent = V.dent, lim = V.maxDent || 1.6 * this.bp.cell * 1.6, wood = this.kindOf === 'wood', plastic = this.kindOf === 'plastic', ice = this.kindOf === 'ice'; let sagged = false, i = this.at;
    const b0 = V.bodies[0], many = V.bodies.length > 1; let M = b0.matrix, gx = -M[1], gy = -M[5], gz = -M[9], swept = V.version !== this.version, held = this.held, crowd = (this.burning < CROWD ? 1 : Math.max(.05, 1 - (this.burning - CROWD) / (CROWD * 2))) * (1 - .88 * held); if ((this.footT += dt) > .5) { /* damage control: doors shut, hoses run out. A fire of a few rooms is held and put out in a minute or two; one that has grown beyond that is lost ground */ const m = wood ? .75 : plastic ? 0 : 1; const hands = this.hands ||= 24 + Math.min(44, this.solids.reduce((a, b) => a + (b > 0), 0) / 260); this.held = this.burning < hands ? Math.min(m, held + this.footT / (wood ? 34 : 13)) : this.burning > hands * 1.7 ? Math.max(0, held - this.footT / 25) : held; this.masts(this.footT); this.footT = 0; } if (this.broke) { this.broke = false; V.glassVersion++; }
    for (; i < this.nAct && left > 0; i++, left--) {
      const c = act[i]; if (many) { const b = this.bodyOf(c); if (b) { M = b.matrix; gx = -M[1]; gy = -M[5]; gz = -M[9]; } }
      if (swept || (i & 15) === 0) this.recount(c); if (!solids[c]) { T[c] *= .8; burn[c] = 0; if (T[c] < 5) { this.write(c); this.drop(i); i--; } continue; }
      let t = T[c]; const X = c % D[0], Y = ((c / D[0]) | 0) % D[1], Z = (c / (D[0] * D[1])) | 0;
      this.centre(c, a3); const wy = M[1] * a3[0] + M[5] * a3[1] + M[9] * a3[2] + M[13];
      // conduction, strongest where it glows
      const Z0 = STUFF[this.stuff[c]]; let flow = 0; const k = (t > 700 && !wood && !plastic ? .035 : Z0.k) * h; for (let d = 0; d < 6; d++) { if (d === 0 && X === D[0] - 1 || d === 1 && X === 0 || d === 2 && Y === D[1] - 1 || d === 3 && Y === 0 || d === 4 && Z === D[2] - 1 || d === 5 && Z === 0) continue; const e = c + step2[d]; if (!solids[e]) continue; const q = (t - T[e]) * k; flow -= q; T[e] += q; if (Math.abs(T[e]) > 12) this.wake(e); } t += flow;
      // radiation and air
      const K = (t + 293) * .000773, r4 = K * K * K * K; t -= h * (t > 0 ? 15 * r4 + .006 * t : .05 * t);
      // sea or flood water quenches
      let wet = false; if (wy < 3 && ((i + env.tick) & 3) === 0 || t > 60 && wy < 6) { toWorld(M, a3[0], a3[1], a3[2], b3); wet = b3[1] < env.sea(b3[0], b3[2]) - .3 && this.outside(c); if (!wet && V.waterLevelAt) { const L = V.waterLevelAt(a3[0], a3[1], a3[2]); wet = L > b3[1]; } } if (wet) { if (t > 130 && Math.random() < h * 3) out.steam(this, c, Math.min(1, t / 700)); if (t > 0) t *= Math.exp(-1.6 * h); if (burn[c]) burn[c] = 0; if (frost[c] > 0) frost[c] -= h * .05; }
      // fire: a cell flames up over seconds, feeds itself, heats what is above and beside it, and dies for want of fuel
      if (burn[c] > 0) {
        const fl = fuel[c], sp = Z0.send * crowd; this.nBurn++; burn[c] = Math.min(1, burn[c] + h * (wood || plastic ? .35 : .16)); const b = burn[c] * Math.min(1, fl * 6), use = h * Z0.use * burn[c] * (1 + 1.6 * held); if (b > .55 && this.stuff[c] === CABIN && V.glass && !V.glass[c] && this.outside(c)) this.pane(c); fuel[c] = Math.max(0, fl - use); char[c] = Math.min(1, char[c] + h * .05 * b); if (t < Z0.top) t += h * Z0.hot * b; t -= h * env.rain * 28; if (held > .45 && Math.random() < h * held * .032) { /* a hose has got to it */ burn[c] = 0; t = Math.min(t, 140); if (Math.random() < .5) out.steam(this, c, .5); }
        if (Y < D[1] - 1) { const e = c + D[0]; if (solids[e] && T[e] < 640) { T[e] += h * 42 * sp * b; this.wake(e); } } const e = c + step2[(Math.random() * 6) | 0]; if (e >= 0 && e < this.n && solids[e] && T[e] < 500) { T[e] += h * 60 * sp * b; this.wake(e); }
        // flames cross air: up to the deck or ceiling above, laid over by the wind; under a ceiling the hot smoke runs sideways and lights the whole room
        if (b > .4 && ((c + env.tick) & 3) === 0) { const under = Y < D[1] - 1 && !solids[c + D[0]]; if (under) { const wx = env.wx || 0, wz = env.wz || 0, lx = (M[0] * wx + M[1] * 0 + M[2] * wz) * .10, lz = (M[8] * wx + M[10] * wz) * .10; let roof = 0; for (let q = 2; q < 6 && Y + q < D[1]; q++) { const i2 = Math.round(X + lx * q), k2 = Math.round(Z + lz * q); if (i2 < 0 || k2 < 0 || i2 >= D[0] || k2 >= D[2]) break; const u = i2 + D[0] * (Y + q + D[1] * k2); if (!solids[u]) continue; roof = q; if (T[u] < 700) { T[u] += h * 4 * 78 * b / q * Math.min(2, sp); this.wake(u); } break; }
          const reach = roof ? 3 : 2, w = Math.sqrt(lx * lx + lz * lz), a = roof || w < .15 ? Math.random() * 6.283 : Math.atan2(lz, lx) + (Math.random() - .5) * 1.6, i3 = Math.round(X + Math.cos(a) * reach), k3 = Math.round(Z + Math.sin(a) * reach); if (i3 >= 0 && k3 >= 0 && i3 < D[0] && k3 < D[2]) { const u = i3 + D[0] * (Y + D[1] * k3); if (solids[u] && T[u] < 520) { T[u] += h * 4 * (roof ? 85 : 30 + 40 * Math.min(1, w)) * b * Math.min(1.6, sp * 1.2); this.wake(u); } } } }
        if (fuel[c] <= .002 || t < 150 || frost[c] > .5) { burn[c] = 0; }
        if (Z0.eat && b > .3 && (wy > 1.1 || !this.outside(c))) { /* what the sea washes stays: she burns down to the waterline */ if (this.erode(c, h * Z0.eat * b)) out.wood(this, c); } else if (t > 740 && fuel[c] < this.load0[c] * .45 && (c * 2654435761 >>> 0) < 3.0e8 && this.main[c] !== 5) this.erode(c, h * 5); /* here and there a plate burns through */
      } else if (t > Z0.ign && !wet && fuel[c] > .04 && Math.random() < h * (t - Z0.ign + 20) * .0022 * crowd) { burn[c] = .05; out.ignite(this, c); }
      if (t > 190) char[c] = Math.min(1, char[c] + h * (t - 180) * .00022);
      if (plastic && t > 230 && (burn[c] <= 0 || t > 800)) { if (this.erode(c, h * (t - 210) * (t > 800 ? 1.2 : .03))) out.wood(this, c); }
      if (ice && t > 2) { if (this.erode(c, h * Math.min(160, t) * .9)) out.steam(this, c, .4); t -= h * t * .5; }
      // steel sags while soft: droops with gravity, more in the middle of a hot patch
      const sag = t > 600 ? (t > 1000 ? 1 : (t - 600) / 400) : 0; if (sag > 0 && !wood) { this.nHot++; const s = h * sag * sag * .075 * this.c2, p = c * 3, w = .7 + .6 * ((c * 2654435761 >>> 0) / 4294967296); if (t > 1000 || dent[p] * gx + dent[p + 1] * gy + dent[p + 2] * gz < this.c2 * (.05 + .45 * sag) * w) { /* a compartment fire lets a deck hang through by some decimetres; only a melt lets it run */ dent[p] = clamp(dent[p] + gx * s * w, -lim, lim); dent[p + 1] = clamp(dent[p + 1] + gy * s * w, -lim, lim); dent[p + 2] = clamp(dent[p + 2] + gz * s * w, -lim, lim); V.mark(X * 2, Y * 2, Z * 2); V.mark(Math.min(this.bp.nx - 1, X * 2 + 1), Math.min(this.bp.ny - 1, Y * 2 + 1), Math.min(this.bp.nz - 1, Z * 2 + 1)); sagged = true; if (t > 1000) this.quick = true; } }
      else if (t > 330) this.nHot++;
      // creep rupture near lava heat, outright melting above
      if (t > 930 && !wood) { const a = h * (t > MELT ? 90 + (t - MELT) * .5 : 45 + (t - 930) * .14), n = this.erode(c, a); if (n) { out.melt(this, c, n, t); t -= t > 1000 ? 25 * n : 0; } }
      if (corr[c] > 0 && this.eat[c] > 0) { const a = Math.min(this.eat[c], h * 70); this.eat[c] -= a; const n = this.erode(c, a); if (n) out.dissolve(this, c, n); }
      if (frost[c] > 0) { this.nFrost++; if (t > -20) frost[c] = Math.max(0, frost[c] - h * (.012 + Math.max(0, t) * .004)); }
      T[c] = t; this.write(c); this.strength(c, t, wood, plastic);
      if ((burn[c] > 0 || t > 560) && (this.V.bp.explosive || this.hasOil)) out.near(this, c, t);
      if (Math.abs(t) < 9 && !burn[c] && !this.eat[c] && frost[c] <= 0) { T[c] = 0; this.write(c); this.drop(i); i--; }
    }
    if (sagged) this.sagged = true; if ((this.changed || this.sagged) && (this.verT = (this.verT || 0) - dt) <= 0) { V.version++; this.verT = this.quick ? .1 : .35; this.changed = this.sagged = this.quick = false; } // others rebuild geometry on this: ten times a second is plenty, for a plain fire three
    if (i >= this.nAct) { this.at = 0; this.version = V.version; this.burning = this.nBurn; this.hot = this.nHot; this.frosted = this.nFrost; this.flushSoft(); this.dirtySurf(); } else this.at = i;
  }
  /** Is there nothing between a point and a cell? A spark on the deck does not light the hold below it. */
  sees(x, y, z, c) { this.centre(c, a3); const dx = a3[0] - x, dy = a3[1] - y, dz = a3[2] - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz), n = Math.ceil(d / this.c2 * 2), c0 = this.cellAt(x, y, z); for (let q = 1; q < n; q++) { const e = this.cellAt(x + dx * q / n, y + dy * q / n, z + dz * q / n); if (e >= 0 && e !== c && e !== c0 && this.solids[e]) return false; } return !(dy < -.6 * this.c2 && c0 >= 0 && this.solids[c0]); }
  /** The room behind it has flashed over: the pane goes, on this cell and the one above and below. */
  pane(c) { const G = this.V.glass; for (const e of [c, c - this.D[0], c + this.D[0]]) if (e >= 0 && e < this.n) G[e] = 255; this.broke = true; this.centre(c, a3); this.V.say?.('glass', a3[0], a3[1], a3[2], .35, .4, this.bodyOf(c)); }
  /** Masts, funnels and derricks stand on a few plates: when a fire has them red hot for a minute or so they buckle and topple.js lets the rest fall. */
  masts(dt) { const V = this.V; if (!this.hot || this.kindOf !== 'steel' || !(V.upN > 0) || !V.ups) return; for (const u of V.ups) { let t = 0, n = 0; for (const v of u.foot) if (V.integrity[v]) { t += this.T[this.cellOfVoxel(v)]; n++; } if (!n || (t /= n) < 560) continue; const a = dt * (t - 540) * .022; for (const v of u.foot) if (V.integrity[v]) { const q = a * (.5 + Math.random()); V.damage(v, (q | 0) + (Math.random() < q % 1 ? 1 : 0)); } this.changed = true; } }
  drop(i) { const c = this.act[i]; this.inAct[c] = 0; this.act[i] = this.act[--this.nAct]; }
  recount(c) { const V = this.V, { nx, ny, nz } = this.bp, v0 = this.firstVoxel(c), i0 = v0 % nx, j0 = ((v0 / nx) | 0) % ny, k0 = (v0 / (nx * ny)) | 0; let n = 0; for (let k = k0; k < Math.min(nz, k0 + 2); k++) for (let j = j0; j < Math.min(ny, j0 + 2); j++) for (let i = i0; i < Math.min(nx, i0 + 2); i++) if (V.integrity[i + nx * (j + ny * k)]) n++; this.solids[c] = n; return n; }
  outside(c) { // any voxel of the cell or next to it open to the sea?
    const V = this.V, { nx, ny, nz } = this.bp, v0 = this.firstVoxel(c), i0 = v0 % nx, j0 = ((v0 / nx) | 0) % ny, k0 = (v0 / (nx * ny)) | 0;
    for (let q = 0; q < 8; q++) { const i = i0 + (q & 1 ? 2 : -1), j = j0 + (q & 2 ? 1 : 0), k = k0 + (q & 4 ? 1 : 0), i2 = i0 + (q & 1), k2 = k0 + (q & 4 ? 2 : -1); if (i < 0 || i >= nx || k2 < 0 || k2 >= nz || j >= ny) return true; if (k < nz && V.space[i + nx * (j + ny * k)] === -1) return true; if (i2 < nx && V.space[i2 + nx * (j + ny * k2)] === -1) return true; } return false;
  }
  write(c) { const s = this.surf, q = c * 4, t = this.T[c]; s[q] = t > 0 ? Math.min(255, t * .1723) : 0; s[q + 1] = this.char[c] * 255; s[q + 2] = Math.min(255, this.corr[c] * 255); s[q + 3] = Math.min(255, this.frost[c] * 255); }
  strength(c, t, wood, plastic) {
    const q = this.H.chunkOf, v0 = this.firstVoxel(c), { nx, ny, nz } = this.bp, N = nx * ny * nz; let ch = -1; for (let e = 0; e < 8 && ch < 0; e++) { const v = v0 + (e & 1) + (e & 2 ? nx : 0) + (e & 4 ? nx * ny : 0); if (v < N && this.V.integrity[v]) ch = q[v]; } if (ch < 0) return;
    let s = wood ? 1 - .6 * this.char[c] : plastic ? clamp(1 - t / 260, .05, 1) : steelStrength(t); s *= (1 - .75 * Math.min(1, this.corr[c])) * (1 - .45 * Math.min(1, this.frost[c])); if (s > .995 && !this.softSeen[ch]) return; this.softSeen[ch] = 1; this.soften[ch] += (1 - s) * this.solids[c];
  }
  flushSoft() { const S = this.V.soft, a = this.soften, n0 = this.H.solid0; let m = 1; for (let q = 0; q < a.length; q++) { if (!this.softSeen[q]) { if (S[q] < 1) S[q] = Math.min(1, S[q] + .05); continue; } S[q] = clamp(1 - a[q] / Math.max(1, n0[q]), .02, 1); if (S[q] < m) m = S[q]; a[q] = 0; this.softSeen[q] = 0; } this.softMin = m; }
  /** Thermal pulse of a distant source: chars, heats and lights exactly the cells the light falls on; whatever stands in between keeps its paint. q: { b, src: world point, J(r) J/cm2, at, hits }. Resumable like bake. */
  flash(q, budget, sea = -1e9) {
    const { solids, D, T, fuel, char, n, V } = this, W = D[0], H = D[1], WH = W * H, N = D[2], many = V.bodies.length > 1, b = q.b, wood = this.kindOf === 'wood'; if (this.kindOf === 'ice') return true;
    if (!q.l) { q.l = V.toRest ? V.toRest(b, q.src[0], q.src[1], q.src[2], [0, 0, 0]) : toLocal(b.matrix, q.src[0], q.src[1], q.src[2], [0, 0, 0]); q.lit = 0; } const l = q.l, m = b.matrix; let c = q.at;
    for (; c < n; c++) {
      if (--budget < 0) { q.at = c; return false; } if (solids[c] < 1) continue; const x = c % W, y = ((c / W) | 0) % H, z = (c / WH) | 0; this.centre(c, a3); if (m[1] * a3[0] + m[5] * a3[1] + m[9] * a3[2] + m[13] < sea + .2 || many && this.bodyOf(c) !== b) continue;
      const dx = l[0] - a3[0], dy = l[1] - a3[1], dz = l[2] - a3[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, s = 1 / Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)); let X = x + .5, Y = y + .5, Z = z + .5, lit = true;
      for (let k = 0; k < 220; k++) { X += dx * s; Y += dy * s; Z += dz * s; budget--; if (X < 0 || Y < 0 || Z < 0 || X >= W || Y >= H || Z >= N) break; if (solids[(X | 0) + W * ((Y | 0) + H * (Z | 0))] > (k ? 1 : 2)) { lit = false; break; } } if (!lit) continue;
      const at = (i, j, k) => i < 0 || j < 0 || k < 0 || i >= W || j >= H || k >= N ? 0 : solids[i + W * (j + H * k)] ? 1 : 0, gx = at(x - 1, y, z) - at(x + 1, y, z), gy = at(x, y - 1, z) - at(x, y + 1, z), gz = at(x, y, z - 1) - at(x, y, z + 1), gl = Math.sqrt(gx * gx + gy * gy + gz * gz), cos = gl ? (gx * dx + gy * dy + gz * dz) / gl / d : .6; if (cos < .04) continue;
      const J = q.J(d) * (.3 + .7 * cos), r = ((c * 2654435761 >>> 0) / 4294967296); q.lit++; char[c] = Math.min(1, char[c] + J / 42 * (.72 + .5 * r)); if (J > 9 && q.hits.length < 70 && Math.random() < .035) q.hits.push([a3[0], a3[1], a3[2], J]);
      if (J > 24 || wood && J > 14) { T[c] = Math.min(2600, T[c] + Math.min(1500, J * 8.5)); if (fuel[c] > .04 && Math.random() < (wood ? Math.min(.8, J / 60) : Math.min(.3, J / 480))) this.ignite(c); this.wake(c); } this.write(c);
    }
    q.at = c; this.dirtySurf(); return true;
  }
  /** Radiant flash or hot gas: heats exposed cells within radius. Work is resumable: returns false until finished. */
  bake(J, budget) {
    const { T, solids, D } = this, { pos, radius, celsius } = J; if (!J.loc) { J.loc = []; J.at = 0; J.l = null; } let b = this.V.bodies[0]; for (const e of this.V.bodies) if (e.alive && e.mass > b.mass) b = e; const l = J.l || (J.l = this.V.toRest ? this.V.toRest(b, pos[0], pos[1], pos[2], [0, 0, 0]) : toLocal(b.matrix, pos[0], pos[1], pos[2], [0, 0, 0])); if (!J.box) { const O = this.bp.origin, s = this.c2, lo = a => clamp(Math.floor((l[a] - radius - O[a]) / s), 0, D[a]), hi = a => clamp(Math.ceil((l[a] + radius - O[a]) / s), 0, D[a]); J.box = [lo(0), hi(0), lo(1), hi(1), lo(2), hi(2)]; J.j = J.box[2]; J.k = J.box[4]; }
    const B = J.box, w = Math.max(1, B[1] - B[0]); while (J.k < B[5]) { for (; J.j < B[3]; J.j++) { if ((budget -= w) < 0) return false; let c = B[0] + D[0] * (J.j + D[1] * J.k); for (let i = B[0]; i < B[1]; i++, c++) { if (!solids[c]) continue; this.centre(c, a3); const dx = l[0] - a3[0], dy = l[1] - a3[1], dz = l[2] - a3[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d > radius) continue; let vis = 1; if (d > this.c2 * 1.5) { const s = 1.05 / Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)); for (let q = 1; q < 4 && vis; q++) { const e = this.cellAt(a3[0] + dx * s * q * this.c2, a3[1] + dy * s * q * this.c2, a3[2] + dz * s * q * this.c2); if (e >= 0 && solids[e] > 1) vis = 0; } } if (!vis) continue;
        const f = 1 - (d / radius) ** 2; if (J.dT) { const t = J.dT * (J.flat ? 1 : f); T[c] = Math.min(2600, T[c] + t); this.char[c] = Math.min(1, this.char[c] + J.char * (J.flat ? 1 : f)); if (T[c] > 330 && this.fuel[c] > .04 && Math.random() < .5) this.ignite(c); } else if (J.frost) { if (T[c] < 40) this.frost[c] = Math.max(this.frost[c], Math.min(J.frost, this.frost[c] + J.frost * J.rate)); T[c] += (celsius - AMBIENT - T[c]) * J.rate; } else T[c] += (celsius - AMBIENT - T[c]) * f * (J.rate ?? 1); this.write(c); this.wake(c); } } J.j = B[2]; J.k++; } this.dirtySurf(); return true;
  }
}
