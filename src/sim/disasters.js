// Disasters: lightning, storms, tornado, hurricane, tsunami, meteors, volcano and the rest. DESIGN2.md section D.
// No three.js here: visuals live in src/fx/disaster*.js behind the small `fx` interface, so this runs in node with a stub G.
import { clamp, toWorld, toLocal, len3 } from './math.js';
const G0 = 9.81, RHO = 1025, TAU = Math.PI * 2;
const sst = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const hyp = (x, y) => Math.sqrt(x * x + y * y);
/** Level 1..10 on a geometric scale: value a at level 1, b at level 10. */
const geo = (l, a, b) => a * Math.pow(b / a, (l - 1) / 9);
const lin = (l, a, b) => a + (b - a) * (l - 1) / 9;
export const WORDS = ['', 'mild', 'light', 'moderate', 'strong', 'dangerous', 'severe', 'violent', 'extreme', 'catastrophic', 'apocalyptic'];

const I = { bolt: '<path d="M13 2 5 13h6l-2 9 9-12h-6z"/>', twister: '<path d="M3 4h18M5 8h14M8 12h9M10 16h5M11 20h2"/>' };
export const TOOLS = [
  { id: 'lightning', name: 'Lightning', group: 'disasters', icon: I.bolt, power: { label: 'Bolt power', min: 1, max: 10, def: 5, unit: '' }, hint: 'Click a ship or the sea to call down a bolt. Hold for a barrage.' },
  { id: 'disaster', name: 'Disaster', group: 'disasters', icon: I.twister, power: { label: 'Intensity', min: 1, max: 10, def: 5, unit: '' }, hint: 'Click where it should happen: 1 is mild, 10 is apocalyptic. Hold and drag to steer a tornado or whirlpool. "Stop all" calms everything.',
    kinds: [['tornado', 'Tornado', 'From a thin waterspout to a wedge that throws ships'], ['tsunami', 'Tsunami', 'A wall of water rolls in from the open sea'], ['hurricane', 'Hurricane', 'Eyewall, calm eye, then the wind turns'], ['storm', 'Lightning storm', 'Bolts hunt for the tallest masts'],
      ['meteor', 'Meteor', 'One rock, from football size to city killer'], ['shower', 'Meteor shower', 'A sky full of burning rocks'], ['maelstrom', 'Maelstrom', 'A whirlpool that swallows ships'], ['volcano', 'Volcano', 'Breaks the surface with lava, bombs and an ash column'],
      ['rogue', 'Rogue wave', 'A single wall of water, beam on'], ['hail', 'Hail', 'Pea size up to boulders of ice'], ['ice', 'Ice storm', 'Ice piles up until ships turn over'], ['quake', 'Seaquake', 'Shocks from the sea floor, then a wave'], ['methane', 'Methane blowout', 'Gas robs the sea of its lift'], ['solar', 'Solar storm', 'Aurora, and every ship goes dark'], ['stop', 'Stop all', 'Ends every disaster and restores the weather']] },
];

const l3 = [0, 0, 0], w3 = [0, 0, 0], v3 = [0, 0, 0], u3 = [0, 0, 0], F = [0, 0, 0], T = [0, 0, 0];
const NOFX = new Proxy({}, { get: (o, k) => k === 'cloudBase' ? () => 620 : () => null });

export class Disasters {
  constructor(G, fx) {
    this.G = G; this.fx = fx || NOFX; this.active = []; this.q = []; this.rocks = []; this.dark = []; this.fires = []; this.ice = []; this.seed = 90210; this.nid = 1; this.w = null; this.ms = 0; this.pressed = null; this.used = {};
    this.force = (b, V, dt) => this._force(b, V, dt); this.group = fx?.group; this.fxGroup = fx?.fxGroup;
    this.tools = {
      lightning: { press: c => { this.zapT = 0; this.zap(c); }, hold: (c, dt) => { this.zapT += dt; if (this.zapT > 0.45) { this.zapT = this.rnd() * 0.2; this.zap(c, true); } }, release: () => {} },
      disaster: { press: c => this._press(c), hold: c => { const e = this.pressed, p = c.hit?.point; if (e && p && e.def.steer && e.t > .25 && this.active.includes(e)) { e.tx = p[0]; e.tz = p[2]; e.follow = null; e.steered = true; } }, release: () => { this.pressed = null; } },
    };
  }
  rnd() { let s = this.seed |= 0; s = s + 0x6D2B79F5 | 0; this.seed = s; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  rr(a, b) { return a + (b - a) * this.rnd(); }
  after(t, fn, e = null) { this.q.push({ t, fn, e }); }
  sea(x, z) { const h = this.G.ocean.heightAt(x, z); return Number.isFinite(h) ? h : 0; }
  floor(x, z) { return this.G.terrain?.heightAt?.(x, z) ?? -140; }
  emit(type, pos, strength, extra) { const e = this.G.world.emit(type, pos, strength); if (e && extra) Object.assign(e, extra); return e; }
  shake(p, r) { this.G.rig?.shake?.(p, r); }
  rumble(rate, dt) { const c = this.G.camera?.position; if (c && dt > 0 && this.G.rig) this.G.rig.shakeAmt = Math.min(1.2, (this.G.rig.shakeAmt || 0) + rate * dt); } // continuous shaking, independent of the frame rate

  // ------------------------------------------------------------------------------------------------ public API
  /** start(kind, {x, z, level, vessel}) -> running event. Kinds are the ids of the `disaster` tool. */
  start(kind, o = {}) {
    const def = DEFS[kind]; if (!def) return null; const l = clamp(Number.isFinite(o.level) ? o.level : 5, 1, 10); let { x, z } = o; if (!Number.isFinite(x) || !Number.isFinite(z)) [x, , z] = this._ahead();
    if (def.single) for (const e of [...this.active]) if (e.kind === kind) this._end(e); if (this.active.length >= 8) this._end(this.active[0]);
    const e = { id: this.nid++, kind, def, l, x, z, tx: x, tz: z, follow: o.vessel || this.near(x, z, 260), t: 0, s: 0, fade: 1, dur: lin(l, def.dur[0], def.dur[1]), waves: [], ending: false };
    e.sky = def.weather ? def.weather(l) : null; this.active.push(e); def.start?.(this, e); return e;
  }
  /** Winds a running event (or every event of a kind) down over a few seconds. */
  stop(e) { if (typeof e === 'string') { for (const x of this.active) if (x.kind === e) this.stop(x); return; } if (e && !e.ending) { e.ending = true; for (const w of e.waves) this._drop(w, e.def.out || 4); this.q = this.q.filter(q => q.e !== e); } }
  stopAll() { for (const e of this.active) this.stop(e); this.q.length = 0; for (const r of this.rocks) if (r.kind === 'meteor') r.life = 0; }
  /** Wind of every disaster at a point, m/s, on top of the weather wind. For people, smoke and loose things. */
  windAt(x, y, z, o = [0, 0, 0]) { let a = 0, b = 0, c = 0; for (const e of this.active) if (e.def.wind) { e.def.wind(this, e, x, y, z, u3); a += u3[0]; b += u3[1]; c += u3[2]; } o[0] = a; o[1] = b; o[2] = c; return o; }
  /** Removes everything at once and puts the weather back. Never throws. */
  clear() {
    for (const e of this.active) { try { for (const w of e.waves) this._drop(w, 0); e.def.end?.(this, e); } catch {} } this.active.length = this.q.length = this.rocks.length = this.dark.length = this.ice.length = 0; this.pressed = null;
    for (const f of this.fires) try { f.em.remove(); } catch {} this.fires.length = 0; try { this.fx.clear?.(); } catch {}
    const L = this.G.world?.forces, i = L ? L.indexOf(this.force) : -1; if (i >= 0) L.splice(i, 1);
    if (this.w) { const b = this.w.base; this.w = null; try { this.G.env.windDir = b.windDir; this.G.actions?.setWeather({ storm: b.storm, cloudCover: b.cloudCover, wind: b.wind, timeOfDay: b.timeOfDay }); } catch {} }
  }
  handle() {}

  // ------------------------------------------------------------------------------------------------ frame
  step(dt) {
    if (!this.active.length && !this.w && !this.q.length && !this.rocks.length && !this.dark.length && !this.fires.length && !this.ice.length) { this.ms *= .95; return; }
    const t0 = performance.now(), G = this.G, Q = this.q; for (const q of Q) q.t -= dt; for (let i = 0; i < Q.length; i++) if (Q[i].t <= 0) { const q = Q[i]; Q.splice(i--, 1); q.fn(); if (this.q !== Q) break; }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i]; if (!e) continue; e.t += dt; if (e.follow && !G.world.vessels.includes(e.follow)) e.follow = null; if (e.t > e.dur && !e.ending) this.stop(e);
      if (e.ending) e.fade -= dt / (e.def.out || 4); e.s = sst(0, e.def.in || 3, e.t) * clamp(e.fade, 0, 1); if (e.fade <= 0) { this._end(e); continue; } e.def.step?.(this, e, dt);
    }
    if (this.rocks.length) this._rocks(dt); if (this.dark.length) this._blackout(dt); if (this.fires.length) this._fires(dt); if (this.ice.length) this._ice(dt);
    const L = G.world.forces; if (L) { const on = this.active.some(e => e.def.force) || this.ice.length > 0, i = L.indexOf(this.force); if (on && i < 0) L.push(this.force); else if (!on && i >= 0) L.splice(i, 1); }
    for (const e of this.active) if (e.def.loose || e.def.wind) this._loose(e, dt); this._weather(dt); this.ms += (performance.now() - t0 - this.ms) * 0.05;
  }
  update(dt, camera, real) { this.fx.update(dt, camera, this, real); }
  _end(e) { const i = this.active.indexOf(e); if (i < 0) return; this.active.splice(i, 1); this.q = this.q.filter(q => q.e !== e); for (const w of e.waves) this._drop(w, 2); e.def.end?.(this, e); }
  _drop(w, fade) { try { w?.remove?.(fade); } catch {} }
  /** Long wave through the ocean module; returns its handle or null. */
  wave(e, o) { const h = this.G.ocean.addWave?.(o) || null; this.used.addWave = !!h; if (h && e) { let n = 0; for (const w of e.waves) if (w.alive !== false) e.waves[n++] = w; e.waves.length = n; e.waves.push(h); } return h; }

  // ------------------------------------------------------------------------------------------------ weather: ramps in small steps, remembers what the player had
  _weather(dt) {
    const G = this.G, env = G.env; let want = null; for (const e of this.active) if (e.sky && !e.ending) { want = want || {}; const S = e.skyNow || e.sky; for (const k in S) want[k] = k === 'windDir' || k === 'timeOfDay' ? S[k] : Math.max(want[k] ?? -1, S[k]); }
    if (!want && !this.w) return; if (!this.w) { this.w = { base: {}, last: {}, own: {}, t: 0 }; for (const k of WK) this.w.base[k] = this.w.last[k] = env[k]; }
    const w = this.w; w.t -= dt; for (const k of WK) if (Math.abs(env[k] - w.last[k]) > 1e-6) { w.base[k] = w.last[k] = env[k]; w.own[k] = true; } // the player moved a slider: that value is theirs now
    if (w.t > 0) return; w.t = 0.13; const set = {}; let moving = false;
    for (const k of WK) { const a = env[k], b = w.own[k] || !want || want[k] === undefined ? w.base[k] : want[k]; let d = b - a; if (k === 'windDir') d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) < 1e-4) continue; moving = true; const s = WSTEP[k], n = Math.abs(d) <= s ? b : a + Math.sign(d) * s; if (k === 'windDir') env.windDir = n; else set[k] = n; w.last[k] = n; }
    if (moving) G.actions?.setWeather(set); else if (!want) this.w = null;
  }

  // ------------------------------------------------------------------------------------------------ forces on hulls and loose things
  _force(b, V, dt) { // called by the world for every body, every substep
    F[0] = F[1] = F[2] = T[0] = T[1] = T[2] = 0; let cap = 0; for (const e of this.active) if (e.def.force && e.s > 0) { e.def.force(this, e, b, V, dt); cap = Math.max(cap, e.def.cap || 12); }
    for (const c of this.ice) if (c.V === V && b.index === c.b) { toWorld(b.M, b.com[0], c.y, c.z, w3); this.at(b, w3[0], w3[1], w3[2], 0, -c.m * G0, 0); cap = Math.max(cap, 20); }
    const f = len3(F[0], F[1], F[2]), m = b.mass + (b.floodMass || 0); if (!(f > 0) || !Number.isFinite(f + T[0] + T[1] + T[2])) return; const k = Math.min(1, cap * m / f), tq = len3(T[0], T[1], T[2]), kt = Math.min(k, cap * 0.35 * m * b.radius / (tq || 1));
    b.force(F[0] * k, F[1] * k, F[2] * k); b.torque(T[0] * kt, T[1] * kt, T[2] * kt);
  }
  at(b, px, py, pz, fx, fy, fz) { const x = px - b.pos[0], y = py - b.pos[1], z = pz - b.pos[2]; F[0] += fx; F[1] += fy; F[2] += fz; T[0] += y * fz - z * fy; T[1] += z * fx - x * fz; T[2] += x * fy - y * fx; }
  /** Air drag of a wind field on the part of a hull above the water, station by station. */
  blow(e, b, flow, gain = 1) {
    const M = b.M, L = b.max[0] - b.min[0], B = b.max[2] - b.min[2], n = clamp(Math.ceil(L / 24), 1, 12), seg = L / n, ax = M[0], ay = M[1], az = M[2];
    for (let i = 0; i < n; i++) {
      toWorld(M, b.min[0] + (i + 0.5) * seg, b.com[1], (b.min[2] + b.max[2]) / 2, w3); const x = w3[0], z = w3[2], h = b.grid(b.gh, x, z), lo = Math.max(h, b.wMinY), ex = b.wMaxY - lo; if (ex <= 0) continue; const y = lo + ex * 0.45;
      flow(this, e, x, y, z, u3); b.velAt(x, y, z, v3); const rx = u3[0] - v3[0], ry = u3[1] - v3[1], rz = u3[2] - v3[2], sp = len3(rx, ry, rz); if (sp < 0.5) continue;
      const along = rx * ax + ry * ay + rz * az, q = 0.66 * sp * gain, S = ex * seg * 0.62, E = ex * B * 0.62 / n, P = seg * B * 0.7, air = clamp(1.2 - (h - b.wMinY) / 4, 0.15, 1); // the sea holds on to a floating hull from below
      this.at(b, x, y, z, q * ((rx - along * ax) * S + along * ax * E), q * ry * P * air, q * ((rz - along * az) * S + along * az * E));
    }
  }
  /** Water current on the wet part of a hull: relaxes her toward the flow at each station, so she also turns with it. */
  current(e, b, flow, rate, arm = 0) { // arm 1: pushes at the height of her centre of mass, so the stream carries her without tipping her over
    const M = b.M, L = b.max[0] - b.min[0], n = clamp(Math.ceil(L / 24), 2, 10), m = b.mass / n; for (let i = 0; i < n; i++) {
      toWorld(M, b.min[0] + (i + 0.5) * L / n, b.com[1], 0, w3); const x = w3[0], z = w3[2], h = b.grid(b.gh, x, z), wet = clamp((h - b.wMinY) / Math.max(1, (b.wMaxY - b.wMinY) * 0.3), 0, 1); if (wet <= 0) continue;
      flow(this, e, x, h, z, u3); if (u3[0] === 0 && u3[1] === 0 && u3[2] === 0) continue; b.velAt(x, h, z, v3); const k = m * rate * wet; this.at(b, x, lin(1 + arm * 9, b.wMinY + 0.4 * (h - b.wMinY), b.pos[1]), z, (u3[0] - v3[0]) * k, u3[1] * m * wet, (u3[2] - v3[2]) * k);
    }
  }
  _loose(e, dt) { // crates, cargo and wreckage
    const W = this.G.world, D = e.def; for (let n = 0; n < 2; n++) { const L = n ? W.debris : W.props; for (let i = 0; i < L.length; i++) {
      const p = L[i]; if (!p.alive) continue; const x = p.p[0], y = p.p[1], z = p.p[2]; if (D.near && !D.near(e, x, z)) continue;
      if (D.wind && !(p.sub > 0.9)) { D.wind(this, e, x, y, z, u3); const s = p.size, a = s ? Math.max(s[0] * s[1], s[1] * s[2], s[0] * s[2]) : 1, rx = u3[0] - p.vel[0], ry = u3[1] - p.vel[1], rz = u3[2] - p.vel[2], sp = len3(rx, ry, rz); if (sp > 3) { const k = 1 - Math.exp(-0.9 * sp * a / p.mass * dt * (1 - 0.7 * (p.sub || 0))); p.vel[0] += rx * k; p.vel[1] += ry * k; p.vel[2] += rz * k; if (k > 0.002) { p.still = 0; const t = sp * dt * 0.06; p.ang[0] += (this.rnd() - .5) * t; p.ang[1] += (this.rnd() - .5) * t; p.ang[2] += (this.rnd() - .5) * t; } } }
      if (D.loose) D.loose(this, e, p, dt);
    } }
  }

  // ------------------------------------------------------------------------------------------------ shared actions
  near(x, z, r = 1e9) { let best = null, bd = r; for (const V of this.G.world.vessels) for (const b of V.bodies) { if (!b.alive) continue; const d = hyp(b.pos[0] - x, b.pos[2] - z) - b.radius * 0.5; if (d < bd) { bd = d; best = V; } } return best; }
  main(V) { let b = V.bodies[0]; for (const x of V.bodies) if (x.alive && (!b.alive || x.mass > b.mass)) b = x; return b; }
  _ahead() { const s = this.G.selected; if (s && this.G.world.vessels.includes(s.vessel)) { const b = this.main(s.vessel); return [b.pos[0], 0, b.pos[2]]; } const c = this.G.camera; if (!c) return [0, 0, 0]; const e = c.matrixWorld.elements, l = hyp(e[8], e[10]) || 1; return [c.position.x - e[8] / l * 250, 0, c.position.z - e[10] / l * 250]; }
  /** Highest solid spot of a vessel near a world point (lightning likes masts and funnels). */
  highest(V, x, z, reach) {
    let best = null, bq = -1e9; const bp = V.bp, c = bp.cell, O = bp.origin, { nx, ny, nz } = bp, st = reach > 6 ? Math.max(1, Math.round(2 / c)) : 1;
    for (const b of V.bodies) { if (!b.alive || b.M[5] < 0.3) continue; toLocal(b.M, x, b.pos[1], z, l3); const i0 = Math.max(0, Math.floor((l3[0] - reach - O[0]) / c)), i1 = Math.min(nx - 1, Math.floor((l3[0] + reach - O[0]) / c)), k0 = Math.max(0, Math.floor((l3[2] - reach - O[2]) / c)), k1 = Math.min(nz - 1, Math.floor((l3[2] + reach - O[2]) / c)), LX = l3[0], LZ = l3[2];
      for (let k = k0; k <= k1; k += st) for (let i = i0; i <= i1; i += st) for (let j = ny - 1; j >= 0; j--) { const v = i + nx * (j + ny * k); if (!V.integrity[v] || V.owner[v] !== b.index) continue; const X = O[0] + (i + .5) * c, Y = O[1] + (j + 1) * c, Z = O[2] + (k + .5) * c, q = Y - 0.35 * hyp(X - LX, Z - LZ); if (q > bq) { bq = q; best = { V, b, v, X, Y, Z }; } break; } }
    if (best) best.point = toWorld(best.b.M, best.X, best.Y, best.Z, [0, 0, 0]); return best;
  }
  /** A piece that broke off this very frame has no effective mass yet; a second blast would divide by zero (Body.updateInverse) and send NaN through the hull. */
  _massed() { for (const V of this.G.world.vessels) for (const b of V.bodies) if (b.alive && !(b.effM[0] > 0)) { const m = Math.max(b.mass, 1), i = .4 * m * Math.max(b.radius, 1) ** 2; b.effM.fill(m); if (!(b.I[0] + b.effI[0] > 0)) b.effI.fill(i); } }
  boom(p, r, k) { this._massed(); return this.G.world.explode(p, r, k); }
  hit(pos, dir, energy, radius, o = {}) { this._massed(); const s = { pos, dir, energy, impulse: o.impulse || 0, radius, mat: o.mat || 'rock', vessel: o.hit?.vessel, body: o.hit?.body }; if (o.hit && !o.hit.vessel && o.hit.kind) return this.G.solids?.strike?.(s, o.hit); return this.G.world.strike?.(s); }
  /** Heat and fire: the substances system when it is there, else a plain burning emitter that rides on the hull. */
  heat(pos, radius, celsius, fire) {
    const S = this.G.substances; if (S?.heat) { this.used.substances = true; S.heat({ pos, radius, celsius }); if (fire) S.ignite?.(pos, radius); return; } this.used.substances = false; if (!fire) return;
    const E = this.G.effects; if (!E?.addEmitter || this.fires.length > 9) return; const V = this.near(pos[0], pos[2], 40), b = V && this.main(V); if (!b) return; toLocal(b.M, pos[0], pos[1], pos[2], l3); const s = clamp(radius * 0.7, 0.5, 4), l = l3.slice(); for (const kind of ['fire', 'smoulder']) { const em = E.addEmitter({ kind, pos: pos.slice(), size: s, rate: 1 }); if (em) this.fires.push({ em, V, b, l, t: 25 + 10 * radius }); }
  }
  _fires(dt) { for (let i = this.fires.length - 1; i >= 0; i--) { const f = this.fires[i]; f.t -= dt; toWorld(f.b.matrix, f.l[0], f.l[1], f.l[2], w3); const p = f.em.pos; if (p.set) p.set(w3[0], w3[1], w3[2]); if (f.t <= 0 || !f.b.alive || !this.G.world.vessels.includes(f.V) || w3[1] < this.sea(w3[0], w3[2])) { f.em.remove(); this.fires.splice(i, 1); } } }
  /** Lights out: power is held at zero, flickers, then comes back by itself. */
  blackout(V, s) { const d = this.dark.find(x => x.V === V); if (d) d.t = Math.max(d.t, s); else this.dark.push({ V, t: s, k: this.rnd() * 9 }); }
  _blackout(dt) { for (let i = this.dark.length - 1; i >= 0; i--) { const d = this.dark[i]; d.t -= dt; if (d.t <= 0 || !this.G.world.vessels.includes(d.V)) { this.dark.splice(i, 1); continue; } if (d.t > 1.2 || Math.sin(d.t * 41 + d.k) + Math.sin(d.t * 17) < .6) d.V.power = 0; else d.V.power = Math.max(d.V.power, .5); } }
  /** Tears fittings and light plating off the top of a ship and hands them to the wind. */
  rip(V, x, z, reach, n, vel) {
    const W = this.G.world; let done = 0; for (let t = 0; t < n; t++) { const h = this.highest(V, x + this.rr(-reach, reach), z + this.rr(-reach, reach), 2.2); if (!h) continue; const p = h.point, m = V.bp.mat[h.v]; if (p[1] < this.sea(p[0], p[2]) + 0.5 || m === 1 || m === 7 || m === 2 && this.rnd() < .8) continue;
      if (V.damage(h.v, 255)) { done++; const c = V.bp.cell, s = this.rr(0.6, 1.5) * c; W.addDebris(m, p, [0, this.rnd(), 0, 1], [s, 0.12 * c, s * this.rr(.4, 1)], [vel[0] * .4, Math.max(4, vel[1] * .5), vel[2] * .4], 300 * s * s); } } return done;
  }
  spray(x, z, k) { const w = this.G.waterFx, y = this.sea(x, z); if (w?.splash) w.splash({ pos: [x, y, z], vel: [0, 4 + 5 * k, 0], radius: .6 + 1.6 * k, energy: 3e4 * k ** 2.6 }); else this.G.effects?.handle?.({ type: 'splash', pos: [x, y, z], strength: clamp(k, 0.1, 4) }); }

  // ------------------------------------------------------------------------------------------------ lightning
  zap(c, held) { const l = clamp(c.power || 5, 1, 10), h = c.hit; let p; if (h) p = h.point; else p = [c.o[0] + c.d[0] * 700, 0, c.o[2] + c.d[2] * 700]; if (held) p = [p[0] + this.rr(-3, 3) * l, p[1], p[2] + this.rr(-3, 3) * l]; this.strikeAt(p, l, h?.vessel || null); }
  /** One bolt to a point, or to the tallest thing near it. Level 1..10. */
  strikeAt(p, level, vessel = null) {
    const G = this.G, l = clamp(level, 1, 10); if (!vessel) vessel = this.near(p[0], p[2], 12 + 4 * l); const top = vessel && G.world.vessels.includes(vessel) ? this.highest(vessel, p[0], p[2], lin(l, 9, 24)) : null; let q = [p[0], 0, p[2]]; if (top) q = top.point; else q[1] = Math.max(this.sea(q[0], q[2]), this.floor(q[0], q[2]));
    const lead = 0.12, base = this.fx.cloudBase() || 620, from = [q[0] + this.rr(-1, 1) * base * 0.28, base + 60, q[2] + this.rr(-1, 1) * base * 0.28]; this.fx.bolt({ from, to: q, level: l, lead, strokes: Math.round(lin(l, 1, 6)), seed: this.rnd() });
    if (l >= 9.5) for (let i = 0; i < 4; i++) { const a = this.rnd() * TAU, d = this.rr(12, 70), x = q[0] + Math.cos(a) * d, z = q[2] + Math.sin(a) * d; this.fx.bolt({ from: [from[0] + this.rr(-90, 90), from[1], from[2] + this.rr(-90, 90)], to: [x, Math.max(this.sea(x, z), this.floor(x, z)), z], level: 6, lead: lead + i * 0.05, strokes: 3, seed: this.rnd() }); this.after(lead + i * .05, () => { G.ocean.disturb?.(x, z, 3, -0.8); this.spray(x, z, 0.8); }); }
    this.after(lead, () => this._struck(q, l, top)); return q;
  }
  _struck(q, l, top) {
    const G = this.G, W = G.world, ship = !!top && W.vessels.includes(top.V) && top.b.alive, p = ship ? toWorld(top.b.M, top.X, top.Y, top.Z, [0, 0, 0]) : q;
    this.emit('lightning', p, geo(l, 0.4, 2), { level: l, vessel: ship ? top.V : null, radius: geo(l, 2, 25) }); this.shake(p, geo(l, 1.5, 30)); this.fx.struck({ pos: p, level: l, ship });
    if (ship) {
      this.blackout(top.V, geo(l, 0.4, 25)); this.heat(p, geo(l, 0.7, 7), geo(l, 350, 1500), l >= 3.5); if (l >= 2) this.hit(p, [0, -1, 0], geo(l, 6e4, 2.5e8), geo(l, 0.4, 5.5), { mat: 'plasma', hit: { vessel: top.V, body: top.b.index } }); if (l >= 4) this.boom([p[0], p[1] - geo(l, .2, 2), p[2]], geo(l, 0.9, 8.5), 0.9);
    } else if (this.floor(p[0], p[2]) < p[1] - 0.05) { G.ocean.disturb?.(p[0], p[2], geo(l, 1, 7), -geo(l, 0.3, 1.2)); this.spray(p[0], p[2], geo(l, 0.3, 2.6)); if (l >= 7) this.wave(null, { kind: 'ring', x: p[0], z: p[2], height: geo(l, .2, 2.4), length: 14, width: 12, speed: 8, life: 14 }); }
  }

  // ------------------------------------------------------------------------------------------------ flying rocks: meteors, lava bombs, big hail
  rock(o) { if (this.rocks.length >= 420) return null; const r = { p: o.p.slice(), v: o.v.slice(), r: o.r, kind: o.kind, heat: o.heat || 0, g: o.g ?? G0, t: 0, life: o.life || 30, spin: this.rnd() * 6, a: this.rnd() * 6, id: this.nid++, trail: 0, d: [0, -1, 0] }; this.rocks.push(r); return r; }
  _rocks(dt) {
    const L = this.rocks, W = this.G.world; for (let i = L.length - 1; i >= 0; i--) {
      const r = L[i], p = r.p, v = r.v, d = r.d; r.t += dt; v[1] -= r.g * dt; const sp = len3(v[0], v[1], v[2]) || 1, step = sp * dt; let hit = null, dead = r.t > r.life; d[0] = v[0] / sp; d[1] = v[1] / sp; d[2] = v[2] / sp;
      for (let a = 0; a < W.vessels.length && !hit; a++) { const B = W.vessels[a].bodies; for (let c = 0; c < B.length; c++) { const b = B[c]; if (b.alive && len3(b.pos[0] - p[0], b.pos[1] - p[1], b.pos[2] - p[2]) < b.radius + r.r + step + 5) { hit = W.raycast(p, d, step + r.r); if (hit && !hit.vessel) hit = null; break; } } }
      if (!hit && p[1] < 230 && this.G.city?.pick && this.floor(p[0], p[2]) > -6) { const h = this.G.city.pick(p, d, step + r.r); if (h) hit = { point: h.point, normal: h.normal, dist: h.dist, kind: 'building', ref: h.building, mat: h.building.mat }; }
      if (hit) { this._land(r, hit.point, hit); dead = true; } else {
        p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt; r.a += r.spin * dt; if (r.kind === 'lava') r.heat = Math.max(0.25, r.heat - dt * 0.07);
        if (p[1] < 60) { const s = this.sea(p[0], p[2]), g = this.floor(p[0], p[2]); if (p[1] < Math.max(s, g)) { p[1] = Math.max(s, g); this._land(r, p, null, g > s); dead = true; } } }
      if (dead) { const j = L.indexOf(r); if (j >= 0) { L[j] = L[L.length - 1]; L.pop(); } }
    }
  }
  _land(r, p, h, ground) {
    const G = this.G, W = G.world, sp = len3(r.v[0], r.v[1], r.v[2]) || 1, dir = r.d.slice(), m = 4.19 * r.r ** 3 * (r.kind === 'hail' ? 910 : 2900), E = 0.5 * m * sp * sp, wet = !h && !ground;
    if (r.kind === 'meteor') {
      const R = 1.2 * Math.cbrt(E / 4e6), rb = clamp(R, 1.2, 42); this.emit('meteor', p, clamp(R / 8, 0.1, 6), { radius: R, energy: E, size: r.r }); const cat = r.big >= 7 && this._cataclysm(p, r.big, R, wet); if (!cat) this.fx.impact({ pos: p, radius: R, sea: wet, dir }); this.shake(p, R * 1.4);
      if (h) this.hit(p, dir, E, r.r * 1.3, { hit: h, impulse: m * sp * 0.5 }); this.boom([p[0] + dir[0] * rb * .15, p[1] + dir[1] * rb * .15, p[2] + dir[2] * rb * .15], rb, 1); this.heat(p, Math.min(rb * .8, 14), 1200, true);
      if (cat) return;
      if (wet) { G.ocean.disturb?.(p[0], p[2], clamp(R, 1, 30), -1.2); this.spray(p[0], p[2], clamp(R / 5, .3, 6)); if (R > 6) { this.wave(null, { kind: 'hole', x: p[0], z: p[2], height: R * 0.5, width: R * 1.3, rings: false }); this.wave(null, { kind: 'ring', x: p[0], z: p[2], height: clamp(R * 0.32, 1, 40), length: clamp(R * 2.6, 18, 190), width: R * 1.5, speed: clamp(9 + R * .22, 9, 34), life: clamp(20 + R * .5, 20, 70) }); } }
      if (R > 28) this.front(p, R);
    } else if (r.kind === 'lava') {
      this.fx.burst({ pos: p, kind: 'lava', size: r.r }); if (h) { this.hit(p, dir, E * 0.5, r.r, { hit: h, impulse: m * sp * .4 }); this.heat(p, r.r * 2.2, 1150, true); if (r.r > 0.5) G.substances?.emit?.('lava', [p[0], p[1] + r.r, p[2]], [0, 1, 0], r.r * 2); } else if (wet) { G.ocean.disturb?.(p[0], p[2], r.r * 1.6, -0.6); if (r.r > 0.7 || this.rnd() < .4) this.spray(p[0], p[2], clamp(r.r * .8, .2, 2.5)); this.fx.burst({ pos: p, kind: 'steam', size: r.r * 2 }); }
    } else { this.fx.burst({ pos: p, kind: 'ice', size: r.r }); if (h) { this.hit(p, dir, E * 3, Math.max(r.r, .12), { hit: h, impulse: m * sp * .6, mat: 'ice' }); if (E > 2e4 && this.rnd() < .5) this.emit('impact', p, clamp(r.r, .1, .8)); } else if (wet) { G.ocean.disturb?.(p[0], p[2], r.r * 1.5 + .4, -clamp(r.r, .1, .8)); this.fx.burst({ pos: p, kind: 'plop', size: r.r }); if (r.r > .3) this.spray(p[0], p[2], r.r); } }
  }
  /** The largest impacts: fireball, cloud and shock front come from the weapons system, the thrown sea from the water effects, spread over the next seconds. */
  _cataclysm(p, l, R, wet) {
    const G = this.G, W = G.weapons, x = p[0], z = p[2], k = geo((l - 7) * 3 + 1, .55, 1); wet = wet || this.floor(x, z) < -6; /* straight through a ship and into the sea */ if (!W?.detonate || !W.show || W.clouds?.list.length >= 2 || W.show.list.length >= 2) return false;
    W.detonate({ x, z, yieldKt: geo((l - 7) * 3 + 1, .6, 9), burst: 'surface' }); this.fx.crater?.({ x, z, k, wet }); if (!wet) return true; const F = G.waterFx;
    if (F?.column) { this.after(.12, () => F.column({ pos: [x, 0, z], radius: 62 * k, height: 410 * k })); for (let i = 0; i < 9; i++) this.after(.3 + i * .07, () => { const a = (i + this.rnd() * .6) / 9 * TAU, d = this.rr(95, 135) * k; F.column({ pos: [x + Math.cos(a) * d, 0, z + Math.sin(a) * d], radius: this.rr(24, 34) * k, height: this.rr(130, 240) * k }); }); this.after(1.4, () => F.surge?.({ pos: [x, 0, z], radius: 170 * k, strength: 1.2 })); }
    const deep = clamp(-this.floor(x, z) / 60, .1, 1); this.after(1.1, () => this.wave(null, { kind: 'ring', x, z, height: 115 * k * deep, length: 300 * k, width: 340 * k, speed: 40, life: 80, grow: 1.6, foam: 1.7 })); this.after(5.5, () => this.wave(null, { kind: 'ring', x, z, height: 50 * k * deep, length: 190 * k, width: 240 * k, speed: 34, life: 65, grow: 2.5 })); return true;
  }
  /** Airblast of a very large impact: handed to the weapons system, which owns shock fronts. */
  front(p, R) { const W = this.G.world; if (!this.G.weapons || !W.fronts) return; W.fronts.push({ x: p[0], y: p[1], z: p[2], r: R * .3, prevR: 0, t: 0, yieldKt: R ** 3 / 9e4, speed: 520, peakAt: r => 3.2e5 * Math.pow(R * 1.5 / Math.max(r, R * .5), 1.7), heatAt: r => 60 * (R / Math.max(r, R * .5)) ** 2 }); }

  // ------------------------------------------------------------------------------------------------ icing
  _ice(dt) {
    for (let i = this.ice.length - 1; i >= 0; i--) { const c = this.ice[i]; let off = !this.G.world.vessels.includes(c.V) || !c.V.bodies[c.b]?.alive; if (!off) { if (this.active.includes(c.e) && !c.e.ending) c.th = Math.min(c.max, c.th + c.max * dt / 58 * c.e.s); else { c.th -= c.max * dt / 26; off = c.th <= 0; } c.m = Math.max(0, c.th) * c.area * 900; } if (off) { this.fx.iceOff(c); this.ice.splice(i, 1); } }
  }

  // ------------------------------------------------------------------------------------------------ tool
  _press(c) {
    const kind = c.kind || 'tornado', l = clamp(c.power || 5, 1, 10), G = this.G; if (kind === 'stop') { const n = this.active.length; this.stopAll(); G.hud?.toast?.(n ? 'Calming down' : 'Nothing is running'); return; }
    const p = c.hit?.point; this.pressed = this.start(kind, { x: p?.[0], z: p?.[2], level: l, vessel: c.hit?.vessel });
  }
}
const WK = ['storm', 'cloudCover', 'wind', 'timeOfDay', 'windDir'], WSTEP = { storm: 0.015, cloudCover: 0.015, wind: 0.55, timeOfDay: 0.045, windDir: 0.03 }; // larger steps make the sky drop its history

// ==================================================================================================== the events
const zero = o => { o[0] = o[1] = o[2] = 0; return o; }, ax2 = [0, 0];
const mid = (l, a, b) => (geo(l, a, b) + lin(l, a, b)) / 2; // between even steps and even ratios: level 5 already bites
/** Centre line of a funnel at height y (leans back and snakes). The shader has the same formula. */
export function funnelAxis(e, y, o) { const h = clamp(y / e.H, 0, 1.2), t = e.t, a = e.R * 0.9 + 14; o[0] = e.x + e.leanX * h * h + a * h * Math.sin(h * 3.1 - t * 0.55 + e.ph); o[1] = e.z + e.leanZ * h * h + a * h * Math.cos(h * 2.6 - t * 0.47 + e.ph * 1.7); return o; }
function twist(D, e, x, y, z, o) { // vortex: swirl, inflow near the sea, strong updraft in the core
  funnelAxis(e, y, ax2); const dx = x - ax2[0], dz = z - ax2[1], r = hyp(dx, dz) || 1e-3, R = e.R * (1 + 0.9 * clamp(y / e.H, 0, 1)), q = r / R; if (q > 14 || y > e.H * 1.3) return zero(o);
  const vt = e.v * e.s * (q < 1 ? q : Math.pow(q, -0.78)) * (1 - sst(9, 14, q)), vi = vt * 0.42 * (1 - 0.8 * sst(0, 6 * e.R + 20, y)), up = e.v * e.s * 0.62 * Math.exp(-q * q * 0.55) * (0.35 + 0.65 * sst(0, 25, y)) * (1 - sst(.8, 1.2, y / e.H)), k = 1 / r;
  o[0] = (-dz * vt - dx * vi) * k; o[1] = up; o[2] = (dx * vt - dz * vi) * k; return o;
}
function openSea(D, e) { let best = 0, bh = 1e9; for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; let h = 0; for (let d = 200; d <= 1400; d += 200) h += Math.max(-60, D.floor(e.x - Math.cos(a) * d, e.z - Math.sin(a) * d)); if (h < bh) { bh = h; best = a; } } return best; } // deepest approach to the target
const whirl = (e, r) => { let v = 0; for (let i = 0; i < 2; i++) { const a0 = .26 * (i ? e.W : e.R), u = r / a0; v += G0 * 1.6 * (i ? e.A : e.a) * u * u * Math.pow(1 + u * u, -1.8); } return Math.sqrt(v); }; // speed that keeps the water on the slope of the bowl
const track = (e, D) => { if (e.follow) { const b = D.main(e.follow); e.tx = b.pos[0]; e.tz = b.pos[2]; } };
function crest(D, e, dt) { // torn spray along a moving wave front, near the viewer
  for (const f of e.front) f.s += Math.min(e.sp, f.w?.cNow || 1e9) * dt; const c = D.G.camera?.position; if (e.ending || !c || !D.used.addWave) return;
  for (const f of e.front) { const side = (c.x - e.x) * -e.dz + (c.z - e.z) * e.dx; f.n = (f.n || 0) + lin(e.l, 6, 46) * dt; while (f.n > 1) { f.n--; const s = side + D.rr(-1, 1) * 420, x = e.x + e.dx * f.s - e.dz * s, z = e.z + e.dz * f.s + e.dx * s, y = D.sea(x, z); if (y > f.h * .35) D.fx.puff(x, y, z, e.dx * e.sp * .9, D.rr(1, 5) + f.h * .06, e.dz * e.sp * .9, 1.5 + f.h * .13, 2.6, D.rr(1.4, 3), 'spray', .5); } }
}
const wavePush = { // the mass of water behind a big crest carries hulls along
  wind(D, e, x, y, z, o) { zero(o); let a = 0; for (const f of e.front) { const s = (x - e.x) * e.dx + (z - e.z) * e.dz - f.s; if (s > -f.L * 1.2 && s < f.L * .6) a = Math.max(a, f.h * (1 - clamp(Math.abs(s) / f.L, 0, 1))); } const v = Math.min(e.sp * .85, a * .8); o[0] = e.dx * v; o[2] = e.dz * v; return o; },
};

export const DEFS = {
  storm: { dur: [45, 80], in: 6, out: 4, weather: l => ({ storm: lin(l, .5, 1), cloudCover: 1, wind: lin(l, 9, 27) }),
    step(D, e, dt) { e.n = (e.n ?? 5) - dt; if (e.n > 0 || e.ending) return; e.n = D.rr(.4, 1.6) * 60 / mid(e.l, 6, 170); const L = D.G.world.vessels, V = L.length && D.rnd() < lin(e.l, .3, .72) ? L[D.rnd() * L.length | 0] : null, lv = clamp(e.l * D.rr(.65, 1.15), 1, 9.4);
      if (V && D.main(V).pos[1] > -20) { const b = D.main(V), a = D.rr(-.5, .5) * (b.max[0] - b.min[0]); D.strikeAt([b.pos[0] + b.M[0] * a, 0, b.pos[2] + b.M[2] * a], lv, V); } else { const a = D.rnd() * TAU, d = D.rr(40, 900); D.strikeAt([e.x + Math.cos(a) * d, 0, e.z + Math.sin(a) * d], lv); } } },

  tornado: { dur: [55, 130], in: 7, out: 6, steer: true, cap: 26, weather: l => ({ storm: lin(l, .3, .97), cloudCover: lin(l, .8, 1), wind: lin(l, 9, 26) }), wind: twist, near: (e, x, z) => hyp(x - e.x, z - e.z) < e.R * 12 + 60,
    start(D, e) { const l = e.l; e.R = geo(l, 4.5, 120); e.v = geo(l, 26, 150); e.H = (D.fx.cloudBase() || 620) + 40; e.ph = D.rnd() * 6; const a = D.rnd() * TAU, d = e.R * 3 + geo(l, 45, 230); e.x = e.tx + Math.cos(a) * d; e.z = e.tz + Math.sin(a) * d; e.hd = a + Math.PI; e.leanX = -Math.cos(e.hd) * e.H * .25; e.leanZ = -Math.sin(e.hd) * e.H * .25; e.sp = geo(l, 5, 17); e.dust = e.rt = 0; D.fx.funnel(e); e.hw = D.wave(e, { kind: 'hump', x: e.x, z: e.z, height: 0.01, width: e.R * 1.5, foam: .8, grow: 1 }); },
    step(D, e, dt) {
      if (!e.steered) track(e, D); const dx = e.tx - e.x, dz = e.tz - e.z, d = hyp(dx, dz), w = Math.atan2(dz, dx) + (e.steered ? .15 : .7) * Math.sin(e.t * .31 + e.ph) + (e.steered ? 0 : .4) * Math.sin(e.t * .77), a = Math.atan2(Math.sin(w - e.hd), Math.cos(w - e.hd)); e.hd += clamp(a, -1, 1) * Math.min(1, dt * (e.steered ? 2.4 : d > e.R * 5 ? .9 : .28)); const sp = e.sp * (e.steered ? 2.6 * clamp(d / (e.R + 30), 0.1, 1) : 1) * (.45 + .55 * e.s); e.x += Math.cos(e.hd) * sp * dt; e.z += Math.sin(e.hd) * sp * dt;
      const k = 1 - Math.exp(-dt * .25); e.leanX += (-Math.cos(e.hd) * e.H * .28 - e.leanX) * k; e.leanZ += (-Math.sin(e.hd) * e.H * .28 - e.leanZ) * k; e.over = D.floor(e.x, e.z) > -0.5; if (e.hw) { const o = e.hw.o; o.x = e.x; o.z = e.z; o.height = e.over ? .01 : geo(e.l, .5, 9) * e.s; }
      if (!e.over) { e.dust += dt * lin(e.l, 14, 34) * e.s; while (e.dust > 1) { e.dust--; const b = D.rnd() * TAU, r = e.R * D.rr(.5, 1.7); D.G.ocean.disturb?.(e.x + Math.cos(b) * r, e.z + Math.sin(b) * r, D.rr(.12, .4) * e.R + 1, D.rr(-.7, .3)); } }
      if (e.l >= 4 && (e.rt -= dt) < 0) { e.rt = .25; for (const V of D.G.world.vessels) { const b = D.main(V); if (hyp(b.pos[0] - e.x, b.pos[2] - e.z) > b.radius + e.R * 2.2 || b.wMaxY < -2) continue; const cx = clamp(e.x, b.pos[0] - b.radius, b.pos[0] + b.radius), cz = clamp(e.z, b.pos[2] - b.radius, b.pos[2] + b.radius); twist(D, e, cx + e.R * .7, 15, cz, u3); if (hyp(u3[0], u3[2]) > 38) { D.rip(V, cx, cz, Math.min(e.R * 1.3 + 4, 60), Math.round(geo(e.l, .8, 16)), u3.slice()); if (D.rnd() < .3) D.emit('groan', b.pos, .8); } } }
      if (e.l >= 7 && D.rnd() < dt * lin(e.l, .05, .5)) { const b = D.rnd() * TAU, r = e.R * D.rr(3, 8); D.strikeAt([e.x + Math.cos(b) * r, 0, e.z + Math.sin(b) * r], 5); }
    },
    force(D, e, b) { if (hyp(b.pos[0] - e.x, b.pos[2] - e.z) > e.R * 12 + b.radius) return; D.blow(e, b, twist, 1.15); const lift = e.l > 3 ? G0 * lin(e.l, .1, 1.85) * e.s : 0; if (!lift) return; // the core also sucks hulls up: far stronger than real, on purpose
      const L = b.max[0] - b.min[0], n = clamp(Math.ceil(L / 24), 1, 12); for (let i = 0; i < n; i++) { toWorld(b.M, b.min[0] + (i + .5) * L / n, b.com[1], 0, w3); funnelAxis(e, w3[1], ax2); const q = hyp(w3[0] - ax2[0], w3[2] - ax2[1]) / (e.R * 1.25), k = Math.exp(-q * q) * (1 - sst(e.H * .22, e.H * .5, w3[1])); if (k > .01) D.at(b, w3[0], w3[1], w3[2], 0, lift * k * b.mass / n, 0); } },
    end(D, e) { D.fx.funnelOff(e); } },

  hurricane: { single: true, dur: [55, 135], in: 10, out: 8, cap: 10, weather: l => ({ storm: lin(l, .45, 1), cloudCover: 1, wind: geo(l, 14, 34) }),
    start(D, e) { e.v = mid(e.l, 17, 92); e.dir = e.dir0 = D.G.env.windDir; e.n = 2; e.gust = 1; e.ln = 4; e.eye = e.rt = 0; D.fx.gale(e); },
    step(D, e, dt) { // from level 5 up the eye passes over in the middle of the event, and the wind comes back from the other side
      const u = e.t / e.dur, eye = e.l >= 5 ? sst(.40, .45, u) * (1 - sst(.60, .64, u)) : 0; e.eye = eye; if (e.l >= 5) e.dir = e.dir0 + Math.PI * sst(.44, .6, u); e.gust = (.78 + .22 * Math.sin(e.t * .9) * Math.sin(e.t * .37 + 2) + .25 * Math.max(0, Math.sin(e.t * .53 + 1)) ** 6) * (1 - .93 * eye);
      const N = e.skyNow = e.skyNow || {}; N.windDir = e.dir; N.storm = e.sky.storm * (1 - .8 * eye); N.cloudCover = 1 - .5 * eye; N.wind = e.sky.wind * (1 - .55 * eye);
      if ((e.n -= dt) < 0 && !e.ending) { // two trains that overlap: the main sea down the wind, a steeper one across it
        e.n = 13; e.k = (e.k || 0) + 1; const cross = e.k % 2 === 0, h = mid(e.l, 1.6, 20) * (cross ? .55 : 1), L = clamp(h * (cross ? 9 : 9.6), 34, 260), sp = Math.sqrt(1.56 * L); track(e, D); const a = e.dir + (cross ? (e.k % 4 ? .75 : -.7) : D.rr(-.16, .16)), d = clamp(sp * 11, 60, 230), n = Math.round(clamp(900 / L, 4, 12));
        D.wave(e, { kind: 'swell', x: e.tx - Math.cos(a) * d, z: e.tz - Math.sin(a) * d, dirX: Math.cos(a), dirZ: Math.sin(a), height: h, length: L, width: 1500, speed: sp, life: 46, grow: e.k < 3 ? 6 : 11, count: n, foam: 1.25 }); }
      if (e.l >= 4 && (e.ln -= dt) < 0) { e.ln = D.rr(1, 7) * lin(e.l, 3, .8); if (eye < .5) { const a = D.rnd() * TAU, d = D.rr(150, 1200); D.strikeAt([e.x + Math.cos(a) * d, 0, e.z + Math.sin(a) * d], 4); } }
      if (e.l >= 7 && (e.rt -= dt) < 0) { e.rt = .5; const v = [Math.cos(e.dir) * e.v * e.gust * e.s, 6, Math.sin(e.dir) * e.v * e.gust * e.s]; if (hyp(v[0], v[2]) > 48) for (const V of D.G.world.vessels) { const b = D.main(V); if (b.wMaxY > 3) D.rip(V, b.pos[0], b.pos[2], b.radius * .8, Math.round(lin(e.l, -6, 5)), v); } }
    },
    wind(D, e, x, y, z, o) { const v = e.v * e.s * e.gust * clamp(.62 + .1 * Math.log(1 + Math.max(0, y)), .62, 1.15), t = .12 * Math.sin(x * .011 + e.t * .7) + .1 * Math.sin(z * .013 - e.t * .9); o[0] = Math.cos(e.dir + t) * v; o[1] = 0; o[2] = Math.sin(e.dir + t) * v; return o; },
    force(D, e, b) { D.blow(e, b, e.def.wind, 1); }, end(D, e) { D.fx.galeOff(e); } },

  tsunami: { single: true, dur: [74, 135], in: 1, out: 5, cap: 9,
    start(D, e) {
      e.h = mid(e.l, 2.2, 66); const a = openSea(D, e), n = e.l >= 9 ? 3 : e.l >= 6 ? 2 : 1, sp = e.sp = lin(e.l, 24, 46), T = lin(e.l, 26, 44), d = sp * T; e.eta = T; e.dx = Math.cos(a); e.dz = Math.sin(a); e.front = []; 
      for (let i = 0; i < n; i++) { const h = e.h * (i === 0 ? 1 : i === 1 ? .7 : .5), off = d + i * sp * 17, L = clamp(h * 5, 60, 330); e.front.push({ s: -off, h, L, w: D.wave(e, { kind: 'tsunami', x: e.x - e.dx * off, z: e.z - e.dz * off, dirX: e.dx, dirZ: e.dz, height: h, length: L, width: lin(e.l, 2600, 6000), speed: sp, life: T + 75 + i * 17, grow: 9 }) }); }
      if (e.l >= 3) e.ebb = D.wave(e, { kind: 'hump', x: e.x - e.dx * d * .25, z: e.z - e.dz * d * .25, height: -Math.min(e.h * .3, 17), width: clamp(d * .62, 300, 1300), grow: T * .55, foam: 0 }); // the trough that runs ahead: shallows fall dry
      e.pre = lin(e.l, .15, 1.2); D.emit('quake', [e.x - e.dx * d, 0, e.z - e.dz * d], e.l / 5); },
    step(D, e, dt) { if (e.t < 5) D.rumble(e.pre * (1 - e.t / 5), dt); if (e.ebb && e.front[0].s > -e.sp * 9) { D._drop(e.ebb, 9); e.ebb = null; } crest(D, e, dt); }, flow: wavePush.wind, force(D, e, b) { D.current(e, b, wavePush.wind, .45); } },

  rogue: { dur: [28, 40], in: 1, out: 3, cap: 9,
    start(D, e) { track(e, D); e.x = e.tx; e.z = e.tz; e.h = mid(e.l, 5, 52); let a = D.G.env.windDir; if (e.follow) { const M = D.main(e.follow).M; a = Math.atan2(M[2], M[0]) + Math.PI / 2; if (D.floor(e.x - Math.cos(a) * 350, e.z - Math.sin(a) * 350) > D.floor(e.x + Math.cos(a) * 350, e.z + Math.sin(a) * 350)) a += Math.PI; } const L = clamp(e.h * 7, 55, 300), sp = e.sp = clamp(Math.sqrt(1.56 * L), 9, 22), d = sp * 13; e.dx = Math.cos(a); e.dz = Math.sin(a); e.front = [{ s: -d, h: e.h, L, w: D.wave(e, { kind: 'rogue', x: e.x - e.dx * d, z: e.z - e.dz * d, dirX: e.dx, dirZ: e.dz, height: e.h, length: L, width: clamp(e.h * 22, 260, 900), speed: sp, life: 34, grow: 7 }) }]; },
    step(D, e, dt) { crest(D, e, dt); }, flow: wavePush.wind, force(D, e, b) { D.current(e, b, wavePush.wind, .3); } },

  maelstrom: { dur: [55, 150], in: 9, out: 9, steer: true, cap: 7, weather: l => l >= 5 ? { storm: lin(l, .1, .7), cloudCover: .95 } : null, near: (e, x, z) => hyp(x - e.x, z - e.z) < e.R * 4,
    start(D, e) { // two whirlpool waves on one centre: W wide and shallow, w narrow and deep. A, a: their depths
      e.R = mid(e.l, 20, 330); if (e.follow) { const b = D.main(e.follow), d = e.R * .62 + b.radius * .3; let best = 1e9, q = 0; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU + D.rnd() * .5, h = D.floor(b.pos[0] + Math.cos(a) * d, b.pos[2] + Math.sin(a) * d); if (h < best) { best = h; q = a; } } e.x = b.pos[0] + Math.cos(q) * d; e.z = b.pos[2] + Math.sin(q) * d; }
      const room = clamp(-D.floor(e.x, e.z) / 125, .12, 1); e.a = mid(e.l, 2.2, 88) * room; e.A = mid(e.l, 1.2, 62) * room; e.W = e.R * 3; e.tx = e.x; e.tz = e.z; e.fo = 0;
      e.hw = D.wave(e, { kind: 'whirlpool', x: e.x, z: e.z, height: e.a, width: e.R, grow: 11, foam: .3 }); e.hw2 = D.wave(e, { kind: 'whirlpool', x: e.x, z: e.z, height: e.A, width: e.W, grow: 13, foam: .12 }); e.v = whirl(e, e.R * .26); D.fx.whirl(e); },
    step(D, e, dt) {
      if (e.steered) { const k = Math.min(1, dt * 12 / (hyp(e.tx - e.x, e.tz - e.z) + 12)); e.x += (e.tx - e.x) * k; e.z += (e.tz - e.z) * k; for (const h of [e.hw, e.hw2]) if (h) { h.o.x = e.x; h.o.z = e.z; } }
      e.fo += dt * lin(e.l, 9, 46) * e.s; while (e.fo > 1) { e.fo--; const q = D.rnd(), a = D.rnd() * TAU, r = e.R * (.05 + .5 * q * q), x = e.x + Math.cos(a) * r, z = e.z + Math.sin(a) * r, v = whirl(e, r) * .8; D.fx.puff(x, D.sea(x, z) + 1, z, -Math.sin(a) * v, 2 + e.v * (.35 - .3 * q), Math.cos(a) * v, 1 + e.R * .02, 2.8, D.rr(1.5, 3.8), 'spray', .16); }
    },
    flow(D, e, x, y, z, o) { const dx = x - e.x, dz = z - e.z, r = hyp(dx, dz) || .01, q = r / e.R; if (q > 4) return zero(o); const f = e.s * (1 - sst(2.6, 4, q)), v = whirl(e, r) * 1.15 * f, inn = (v * .13 + e.v * .24 * sst(3, .3, q)) * f * sst(0, .12, q); // she circles two or three times on the way down
      o[0] = (-dz * v - dx * inn) / r; o[1] = q < .34 ? -G0 * .6 * e.s * lin(e.l, .1, 1.35) * (1 - q / .34) : 0; o[2] = (dx * v - dz * inn) / r; return o; },
    force(D, e, b) { if (hyp(b.pos[0] - e.x, b.pos[2] - e.z) < e.R * 4 + b.radius) D.current(e, b, e.def.flow, .5, 1); }, end(D, e) { D.fx.whirlOff(e); },
    loose(D, e, p, dt) { if (!(p.sub > .05)) return; e.def.flow(D, e, p.p[0], 0, p.p[2], u3); const k = 1 - Math.exp(-1.4 * dt); p.vel[0] += (u3[0] - p.vel[0]) * k; p.vel[2] += (u3[2] - p.vel[2]) * k; p.vel[1] += u3[1] * dt; p.still = 0; } },

  meteor: { dur: [14, 22], in: .1, out: 1,
    start(D, e) { track(e, D); const r = mid(e.l, .22, 16), a = D.rnd() * TAU, sp = lin(e.l, 330, 400), T = lin(e.l, 4.5, 7.5), el = D.rr(.6, .95), d = sp * T, ch = Math.cos(el), y = e.follow ? 4 : 0; const q = D.rock({ kind: 'meteor', r, heat: 1, g: 0, life: T + 3, p: [e.tx + Math.cos(a) * ch * d, y + Math.sin(el) * d, e.tz + Math.sin(a) * ch * d], v: [-Math.cos(a) * ch * sp, -Math.sin(el) * sp, -Math.sin(a) * ch * sp] }); if (q) { q.big = e.l; q.T = T; } } },
  shower: { dur: [25, 60], in: 1, out: 2, weather: l => l >= 8 ? { cloudCover: .55, storm: .12 } : null,
    start(D, e) { e.n = 0; e.a = D.rnd() * TAU; },
    step(D, e, dt) { if (e.ending) return; e.n -= dt * mid(e.l, .5, 7.5); while (e.n < 0) { e.n += D.rr(.5, 1.5); track(e, D); const r = mid(e.l, .1, .55) * (1 + D.rnd() ** 5 * mid(e.l, 1.2, 8)), sp = D.rr(230, 360), T = D.rr(4, 6), el = D.rr(.7, 1.05), a = e.a + D.rr(-.25, .25), ch = Math.cos(el), R = geo(e.l, 90, 420) * Math.sqrt(D.rnd()), b = D.rnd() * TAU, x = e.tx + Math.cos(b) * R, z = e.tz + Math.sin(b) * R; D.rock({ kind: 'meteor', r, heat: 1, g: 0, life: T + 3, p: [x + Math.cos(a) * ch * sp * T, Math.sin(el) * sp * T, z + Math.sin(a) * ch * sp * T], v: [-Math.cos(a) * ch * sp, -Math.sin(el) * sp, -Math.sin(a) * ch * sp] }); } } },

  volcano: { single: true, dur: [70, 170], in: 6, out: 9, cap: 14, weather: l => ({ cloudCover: lin(l, .4, .85), storm: lin(l, 0, .27) }),
    start(D, e) { if (e.follow && e.l < 9) { const b = D.main(e.follow), a = Math.atan2(b.M[2], b.M[0]) + Math.PI / 2, d = geo(e.l, 90, 330) + b.radius * .4; e.x = b.pos[0] + Math.cos(a) * d; e.z = b.pos[2] + Math.sin(a) * d; } e.R = geo(e.l, 45, 300); e.top = geo(e.l, 2, 95); e.up = 0; e.y = -40; e.n = 0; e.w = 4; e.ln = 3; D.fx.volcano(e); D.emit('quake', [e.x, 0, e.z], e.l / 6); },
    cone(e, r) { const q = r / e.R; if (q > 1) return -1e3; const rim = .16, h = q < rim ? .84 + .16 * (q / rim) ** 2 : Math.pow(1 - (q - rim) / (1 - rim), 1.55); return e.y + (h - 1) * (e.top + 45); }, // same profile as the mesh
    step(D, e, dt) {
      e.up = sst(3, 24, e.t); e.y = -40 + (40 + e.top) * e.up - (1 - clamp(e.fade, 0, 1)) * (e.top + 42); const G = D.G, wet = e.y < 4, k = e.s;
      if (e.t < 26 && G.camera) { const c = G.camera.position; D.rumble(lin(e.l, .2, 2) * clamp(900 / (900 + hyp(c.x - e.x, c.z - e.z)), 0, 1), dt); } if (e.ending) return;
      e.n += dt * mid(e.l, 2.5, 26) * k; while (e.n > 1) { e.n--; const a = D.rnd() * TAU, up = geo(e.l, 16, 78) * D.rr(.55, 1.15), sp = up * D.rr(.05, .55); D.rock({ kind: 'lava', r: mid(e.l, .12, .8) * (1 + 3 * D.rnd() ** 6), heat: 1, p: [e.x + D.rr(-.05, .05) * e.R, Math.max(e.y, D.sea(e.x, e.z)) + 1.5, e.z + D.rr(-.05, .05) * e.R], v: [Math.cos(a) * sp, up, Math.sin(a) * sp] }); }
      if ((e.w -= dt) < 0) { e.w = D.rr(5, 11); const h = geo(e.l, .5, 14) * (wet ? 1 : .55); for (let i = 0; i < 2; i++) { const a = D.rnd() * TAU, r = e.R * D.rr(.25, .95), q = D.rr(.35, .8); D.wave(e, { kind: 'ring', x: e.x + Math.cos(a) * r, z: e.z + Math.sin(a) * r, height: h * q, length: clamp(h * q * D.rr(7, 12), 18, 110), width: e.R * D.rr(.1, .4), speed: (9 + h * .4) * D.rr(.8, 1.25), life: D.rr(13, 20), foam: .7 }); } D.fx.jets(e); D.shake([e.x, 0, e.z], geo(e.l, 4, 60)); D.emit('airburst', [e.x, wet ? -4 : e.y, e.z], clamp(e.l * .4, .3, 4)); }
      e.b = (e.b || 0) + dt * 20 * k; while (e.b > 1) { e.b--; const a = D.rnd() * TAU, r = e.R * (wet ? D.rnd() * .5 : D.rr(.75, 1.05)); G.ocean.disturb?.(e.x + Math.cos(a) * r, e.z + Math.sin(a) * r, 2 + e.R * .04, D.rr(-.8, .5)); }
      if (e.l >= 4 && (e.ln -= dt) < 0) { // dirty thunderstorm: sparks jump inside the column, over its skin and now and then down to the sea
        e.ln = D.rr(.25, 2.4) * lin(e.l, 2, .45); const H = Math.max(e.hc || 300, 300), h = D.rr(.06, .62), y = Math.max(e.y, 0) + H * h, w = (e.R * .2 + .155 * H * h), a = D.rnd() * TAU, d = D.rr(.7, 1.1) * w, L = clamp(H * D.rr(.10, .24), 120, 900), dx = Math.cos(D.G.env.windDir) * D.G.env.wind * .022 * H * Math.pow(h, 1.6), dz = Math.sin(D.G.env.windDir) * D.G.env.wind * .022 * H * Math.pow(h, 1.6), x = e.x + dx + Math.cos(a) * d, z = e.z + dz + Math.sin(a) * d, down = e.l >= 7 && D.rnd() < .16;
        D.fx.bolt({ from: [x, y + L * .5, z], to: down ? [e.x + Math.cos(a) * e.R * 1.3, 0, e.z + Math.sin(a) * e.R * 1.3] : [e.x + dx * .8 + Math.cos(a + D.rr(-.9, .9)) * w, y - L * .4, e.z + dz * .8 + Math.sin(a + D.rr(-.9, .9)) * w], level: clamp(lin(e.l, 1, 6), 2, 6), lead: .03, strokes: 3, seed: D.rnd(), cloud: true }); D.emit('lightning', [x, y, z], .5, { level: 3, cloud: true }); }
    },
    force(D, e, b) { if (hyp(b.pos[0] - e.x, b.pos[2] - e.z) > e.R + b.radius) return; const L = b.max[0] - b.min[0], n = clamp(Math.ceil(L / 12), 3, 24), m = b.mass / n; for (let i = 0; i < n; i++) { toWorld(b.M, b.min[0] + (i + .5) * L / n, b.min[1], 0, w3); const x = w3[0] - e.x, z = w3[2] - e.z, r = hyp(x, z) || 1, pen = e.def.cone(e, r) - w3[1]; if (pen > 0) { const k = m * Math.min(pen, 3) * 4.4; b.velAt(w3[0], w3[1], w3[2], v3); D.at(b, w3[0], w3[1], w3[2], x / r * k - v3[0] * m * 1.5, k * 1.1 - v3[1] * m * 1.8, z / r * k - v3[2] * m * 1.5); } } },
    loose(D, e, p) { const x = p.p[0] - e.x, z = p.p[2] - e.z, r = hyp(x, z) || 1, pen = e.def.cone(e, r) - p.p[1]; if (pen > 0) { p.p[1] += Math.min(pen, .5); p.vel[1] = Math.max(p.vel[1], 0); p.vel[0] += x / r * .3; p.vel[2] += z / r * .3; p.still = 0; } }, near: (e, x, z) => hyp(x - e.x, z - e.z) < e.R, end(D, e) { D.fx.volcanoOff(e); } },

  hail: { single: true, dur: [30, 60], in: 4, out: 3, weather: l => ({ storm: lin(l, .3, .85), cloudCover: 1, wind: lin(l, 8, 22) }),
    start(D, e) { e.d = mid(e.l, .012, 1.9); e.n = e.m = 0; D.fx.fall(e, 'hail'); },
    step(D, e, dt) {
      if (e.ending || e.t < 2.5) return; const W = D.G.world, E = D.G.env, wx = Math.cos(E.windDir) * E.wind * .5, wz = Math.sin(E.windDir) * E.wind * .5, vt = Math.min(75, 56 * Math.sqrt(e.d) + 6);
      if (e.d > .1) { e.n += dt * lin(e.l, 14, 120) * e.s; while (e.n > 1) { e.n--; const L = W.vessels, V = L.length && D.rnd() < .7 ? L[D.rnd() * L.length | 0] : null; let x, z; if (V) { const b = D.main(V), a = D.rr(-.55, .55) * (b.max[0] - b.min[0]), c = D.rr(-1, 1) * ((b.max[2] - b.min[2]) * .5 + 12); x = b.pos[0] + b.M[0] * a + b.M[8] * c; z = b.pos[2] + b.M[2] * a + b.M[10] * c; } else { const a = D.rnd() * TAU, r = 140 * Math.sqrt(D.rnd()); x = e.x + Math.cos(a) * r; z = e.z + Math.sin(a) * r; } const t = 190 / vt; D.rock({ kind: 'hail', r: e.d * .5 * D.rr(.45, 1.15), g: 0, life: t + 4, p: [x - wx * t, 190, z - wz * t], v: [wx, -vt, wz] }); } }
      else { e.m += dt * lin(e.l, 20, 60) * e.s; while (e.m > 1) { e.m--; const V = W.vessels[D.rnd() * W.vessels.length | 0]; if (!V) break; const b = D.main(V), a = D.rr(-.5, .5) * (b.max[0] - b.min[0]), c = D.rr(-.5, .5) * (b.max[2] - b.min[2]), h = W.raycast([b.pos[0] + b.M[0] * a + b.M[8] * c, b.wMaxY + 5, b.pos[2] + b.M[2] * a + b.M[10] * c], [0, -1, 0], 90); if (h?.vessel) { D.fx.burst({ pos: h.point, kind: 'ice', size: e.d }); if (e.d > .035) D.hit(h.point, [0, -1, 0], 240 * e.d ** 3 * vt * vt, .1, { hit: h, mat: 'ice' }); } } }
    }, end(D, e) { D.fx.fallOff(e); } },

  ice: { single: true, dur: [55, 90], in: 6, out: 5, weather: l => ({ storm: lin(l, .2, .55), cloudCover: 1, wind: lin(l, 7, 26) }),
    start(D, e) { D.fx.fall(e, 'ice'); e.n = 0; D.wave(e, { kind: 'flat', x: e.x, z: e.z, height: lin(e.l, .1, .72), width: lin(e.l, 160, 1500), grow: 28 }); }, // sea ice lies heavy on the waves
    step(D, e, dt) { if (e.ending || (e.n -= dt) > 0) return; e.n = 1.5; for (const V of D.G.world.vessels) if (V.bp.kind !== 'iceberg' && !D.ice.some(c => c.V === V)) { const b = D.main(V), L = b.max[0] - b.min[0], B = b.max[2] - b.min[2], area = L * B * .75, max = Math.min(mid(e.l, .02, 2.4), .16 * lin(e.l, .1, 1) * b.mass / (area * 900)), c = { V, b: b.index, e, th: 0, max, area, m: 0, y: b.min[1] + (b.max[1] - b.min[1]) * .82, z: (D.rnd() < .5 ? -1 : 1) * B * lin(e.l, .01, .07), see: mid(e.l, .1, 1.35) }; D.ice.push(c); D.fx.iceOn(c); } },
    end(D, e) { D.fx.fallOff(e); } },

  quake: { single: true, dur: [10, 32], in: .6, out: 3, cap: 16,
    start(D, e) { e.amp = mid(e.l, .35, 11); e.n = 0; e.w = .8; e.jolt = 0; D.emit('quake', [e.x, 0, e.z], e.l / 5); if (e.l >= 5) D.after(e.dur * .7, () => D.start('tsunami', { x: e.tx, z: e.tz, level: Math.max(1, e.l - 1.5), vessel: e.follow }), e); },
    step(D, e, dt) {
      const G = D.G; D.rumble(e.s * lin(e.l, .3, 3.2), dt); e.jolt = Math.sin(e.t * 38) * Math.sin(e.t * 5.3 + 1) * (.5 + .5 * Math.sin(e.t * 1.7)); if (e.ending) return;
      e.n += dt * geo(e.l, 8, 40) * e.s; while (e.n > 1) { e.n--; const a = D.rnd() * TAU, r = 260 * Math.sqrt(D.rnd()), x = e.x + Math.cos(a) * r, z = e.z + Math.sin(a) * r; G.ocean.disturb?.(x, z, D.rr(.9, 2.6), D.rr(.2, 1) * lin(e.l, .12, .42)); if (e.l > 3 && D.rnd() < .12) D.spray(x, z, geo(e.l, .3, 3)); } // the sea "dances" over the shaking floor
      if ((e.w -= dt) < 0) { e.w = lin(e.l, 4.5, 1.5) * D.rr(.7, 1.3); const a = D.rnd() * TAU, r = D.rr(40, 240), h = mid(e.l, .4, 11); D.wave(e, { kind: 'ring', x: e.x + Math.cos(a) * r, z: e.z + Math.sin(a) * r, height: h, length: clamp(h * 7, 16, 80), width: 20, speed: 11, life: 22 }); if (e.follow && D.rnd() < .5) D.emit('groan', D.main(e.follow).pos, clamp(e.l / 5, .3, 2));
        if (e.l >= 4) for (const V of G.world.vessels) { const b = D.main(V); if (hyp(b.pos[0] - e.x, b.pos[2] - e.z) > 700 || b.wMinY > 0 || b.pos[1] < -25) continue; const q = D.rr(-.45, .45) * (b.max[0] - b.min[0]), h = G.world.raycast([b.pos[0] + b.M[0] * q, b.wMinY - 6, b.pos[2] + b.M[2] * q], [0, 1, 0], 60); if (h?.vessel) D.hit(h.point, [0, 1, 0], mid(e.l, 1e5, 5e7), lin(e.l, .5, 5), { hit: h, impulse: b.mass * lin(e.l, 0, 1.1) }); } } // the shock travels straight up through the water and hammers the keel
    },
    force(D, e, b) { if (b.wMinY > b.grid(b.gh, b.pos[0], b.pos[2]) || hyp(b.pos[0] - e.x, b.pos[2] - e.z) > 900) return; const a = e.amp * e.s * e.jolt * b.mass, k = b.radius * .5 * Math.sin(e.t * 3.1); D.at(b, b.pos[0] + b.M[0] * k, b.pos[1], b.pos[2] + b.M[2] * k, a * .22 * Math.sin(e.t * 9), a, a * .22 * Math.cos(e.t * 11)); } },

  methane: { dur: [26, 60], in: 5, out: 5, cap: 11, near: (e, x, z) => hyp(x - e.x, z - e.z) < e.R,
    start(D, e) { track(e, D); e.x = e.tx; e.z = e.tz; e.R = geo(e.l, 14, 170); e.loss = lin(e.l, .22, .99); e.n = 0; D.wave(e, { kind: 'hump', x: e.x, z: e.z, height: geo(e.l, .5, 8), width: e.R * .8, foam: 1, grow: 5 }); D.fx.gas(e); if (e.l >= 4) D.after(11, () => this.light(D, e), e); },
    // from level 4 the cloud finds a spark by itself; below that only a fire or a blast close by lights it. The flame front runs outwards and heats a ship when it gets there
    light(D, e) { if (e.fire || e.ending) return; e.fire = true; e.t0 = e.t; e.dur = Math.max(e.dur, e.t + 12); D.emit('explosion', [e.x, 8, e.z], geo(e.l, .8, 3), { radius: geo(e.l, 5, 26), gas: true }); D.emit('ignite', [e.x, 2, e.z], geo(e.l, 1, 3)); const v = 12 + e.R * .28; for (const V of D.G.world.vessels) { const b = D.main(V), d = hyp(b.pos[0] - e.x, b.pos[2] - e.z); if (d < e.R + b.radius) D.after(Math.min(d, e.R) / v, () => { if (D.G.world.vessels.includes(V)) D.heat([b.pos[0], b.wMaxY - 3, b.pos[2]], 9, 700, true); }, e); } },
    step(D, e, dt) { if (e.ending) return; if (!e.fire && e.t > 4 && (e.chk = (e.chk || 0) - dt) < 0) { e.chk = .4; for (const m of D.G.effects?.emitters || []) if (m.kind === 'fire' && m.rate > .02 && m.pos.y < 14 + e.R * .1 && hyp(m.pos.x - e.x, m.pos.z - e.z) < e.R * .9) { this.light(D, e); break; } } e.n += dt * lin(e.l, 26, 70) * e.s; while (e.n > 1) { e.n--; const a = D.rnd() * TAU, r = e.R * Math.sqrt(D.rnd()), x = e.x + Math.cos(a) * r, z = e.z + Math.sin(a) * r; D.G.ocean.disturb?.(x, z, 1.5 + e.R * .06 * D.rnd(), D.rr(-.6, 1)); if (!e.fire && D.rnd() < .16) D.spray(x, z, geo(e.l, .3, 2.2)); } },
    force(D, e, b) { if (hyp(b.pos[0] - e.x, b.pos[2] - e.z) > e.R + b.radius || !(b.subVol > 0)) return; const L = b.max[0] - b.min[0], n = clamp(Math.ceil(L / 12), 3, 24), f = RHO * G0 * b.subVol / n; for (let i = 0; i < n; i++) { toWorld(b.M, b.min[0] + (i + .5) * L / n, b.com[1], 0, w3); const k = 1 - sst(.7, 1.05, hyp(w3[0] - e.x, w3[2] - e.z) / e.R); if (k > 0) D.at(b, w3[0], w3[1], w3[2], 0, -f * k * e.loss * e.s * (.85 + .15 * Math.sin(e.t * 2.3 + i)), 0); } }, // bubbly water carries that much less
    loose(D, e, p, dt) { if (p.sub > .1) { p.vel[1] -= G0 * e.loss * e.s * dt * 1.2; p.still = 0; } }, end(D, e) { D.fx.gasOff(e); } },

  solar: { single: true, dur: [40, 80], in: 8, out: 6, weather: () => ({ timeOfDay: 22.6 }), start(D, e) { e.n = 7; D.fx.aurora(e); },
    step(D, e, dt) { if ((e.n -= dt) > 0 || e.ending) return; e.n = lin(e.l, 9, 2.2) * D.rr(.6, 1.3); for (const V of D.G.world.vessels) { if (V.bp.kind === 'iceberg' || D.rnd() > lin(e.l, .4, 1)) continue; D.blackout(V, geo(e.l, 1.2, 40)); if (e.l < 4) continue; const b = D.main(V), a = D.rr(-.45, .45) * (b.max[0] - b.min[0]), h = D.highest(V, b.pos[0] + b.M[0] * a, b.pos[2] + b.M[2] * a, 8); if (h) { D.emit('impact', h.point, lin(e.l, .3, 1.4)); if (D.rnd() < lin(e.l, 0, .7)) D.heat(h.point, lin(e.l, .5, 2.5), 700, true); D.fx.arc(h.point, e.l); } } }, end(D, e) { D.fx.auroraOff(e); } },
};

/** Plug-in entry (see DESIGN2.md). */
export async function create(G) {
  let fx = null; try { const m = await import('../fx/disasterFx.js'); fx = await m.createDisasterFx(G); } catch (e) { console.error('disaster visuals failed to load', e); }
  return new Disasters(G, fx);
}
