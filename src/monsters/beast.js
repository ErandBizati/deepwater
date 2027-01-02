// What every sea monster shares: size and strength by power, health and wounds, who it is angry at, what it can be hit on, its pull on ships, and what people do about it.
import { near as hullAt } from './field.js';
import { clamp, len3, toLocal, toWorld } from '../sim/math.js';
import { unturn } from './chain.js';
export const geo = (p, a, b) => a * Math.pow(b / a, (p - 1) / 9), sst = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
/** How big each kind gets. a, b: the size unit at power 1 and 10 as the animals were first tuned; top: what the maximum of the slider reaches now. m: metres per unit of size, of: what is measured. Up to the middle of the slider nothing has changed. */
export const GIANT = { kraken: { a: .55, b: 5, top: 7.2, m: 55.5, of: 'arm span' }, megalodon: { a: .5, b: 2.7, top: 9.4, m: 16, of: 'long' }, serpent: { a: .42, b: 2.5, top: 8, m: 64.6, of: 'long' }, crab: { a: .45, b: 3, top: 18.5, m: 6.2, of: 'tall' }, leviathan: { a: .55, b: 3.6, top: 14.4, m: 21, of: 'long' }, ghost: { a: .62, b: 2.7, top: 9, m: 28, of: 'long' } };
/** The last steps of the slider also change the kraken's build and bearing: 0 up to about power 6, 1 at 10. The body outgrows the arms and stands in the sea like a tower, mouth down, instead of hanging under its arms. */
export const tower = g => sst(1.08, 1.32, g), TOWER = .5;
export const oldSize = (k, p) => geo(p, GIANT[k].a, GIANT[k].b), sizeOf = (k, p) => { const u = clamp((p - 5) / 5, 0, 1), q = GIANT[k]; return oldSize(k, p) * Math.pow(q.top / q.b, u * u); };
/** The crab stands taller on its legs the bigger it is. */
export const stance = g => 2.7 + 1.5 * clamp((g - 1) / 3, 0, 1);
/** Metres to show in the tool: [number, what is measured]. */
export const metres = (k, p) => { const s = sizeOf(k, p), m = k === 'crab' ? stance(s / oldSize(k, p)) + 2 : GIANT[k].m; return [Math.round(s * m), GIANT[k].of]; };
export const mainBody = V => { let b = V.bodies[0]; for (const x of V.bodies) if (x.alive && (!b.alive || x.mass > b.mass)) b = x; return b; };
const lp = [0, 0, 0], l3 = [0, 0, 0], w3 = [0, 0, 0], v3 = [0, 0, 0];
/** One thing on a monster that can be aimed at, hit and hated. Looks enough like a person for guns and brains. */
export class Part {
  constructor(m, name, tough = 1, extra = {}) { this.monster = m; this.part = name; this.id = 'm' + m.id + ':' + name; this.kind = 'monster'; this.tough = tough; this.pos = [0, -1e4, 0]; this.rpos = this.pos; this.vel = [0, 0, 0]; this.yaw = 0; this.radius = 1; this.dmg = 0; this.gone = false; this.state = 'stand'; Object.assign(this, extra); }
  get faction() { return this.monster.faction; } get alive() { return !this.gone && this.monster.alive; } get awake() { return this.alive; } get stands() { return true; }
  hit(s) { return this.monster.struck(this, s, null); }
  /** amount in joules, by: person, ship or side, point in the world. Returns the damage points it did. */
  hurt(amount, by = null, point = null, what = 'fragment') { return this.monster.harm(this, amount, by, point, what); }
  push(point, J) { this.monster.shoved(point, J, this); }
}
export class Beast {
  constructor(S, kind, o) {
    this.S = S; this.G = S.G; this.kind = kind; this.id = S.nid++; this.power = clamp(o.level ?? 5, 1, 10); this.faction = 'monster:' + this.id; this.alive = true; this.done = false; this.t = 0; this.mode = 'come'; this.mt = 0; this.rigs = []; this.parts = []; this.caps = []; this.capT = -1; this.loads = new Map(); this.grudges = new Map(); this.target = null; this.leaving = false; this.why = ''; this.fury = 0; this.flinchT = 0; this.held = []; this.bleed = 0; this.crewT = 0; this.sp = [0, 0, 0, 1]; this.fighters = []; this.armT = 0; this.shotT = 0; this.pain = 0; this.fear = 0; this.pieces = []; this.noise = 0; this.lift = null; this.wave = null;
    // g: how many times longer than the animal was tuned for. Like in nature speeds and times then grow with its square root (H): the biggest are fast in metres and slow in body lengths. vs: the size that speeds go by; toughness follows too
    this.size = sizeOf(kind, this.power); this.z = oldSize(kind, this.power); this.g = this.size / this.z; this.H = Math.sqrt(this.g); this.vs = this.z * this.H; this.hard = Math.min(3, this.g ** .8); this.home = o.home || null; this.count = 0;
  }
  get W() { return this.G.world; }
  rnd() { return this.S.rnd(); } rr(a, b) { return a + (b - a) * this.S.rnd(); }
  sea(x, z) { return this.S.sea(x, z); }
  go(mode) { this.mode = mode; this.mt = 0; this.say?.(mode); }
  /** Water thrown up: the giants have their own, softer and slower. */
  splash(e) { if (this.g > 1.05 && this.S.fx.waterBurst) this.S.fx.waterBurst(this, e); else this.G.waterFx?.splash?.(e); }
  part(name, tough, extra) { const p = new Part(this, name, tough, extra); this.parts.push(p); return p; }
  // ------------------------------------------------------------------------------------------------ who and why
  /** Takes a ship (or a person, a car) as prey. */
  hunt(ref, dur = 1e9) { if (!ref) return; this.target = ref; if (!this.t && this.faceTo && ref.bodies) { const b = mainBody(ref).pos, p = this.at(); this.faceTo(b[0] - p[0], b[2] - p[2]); } this.blame(ref, dur); if (ref.bodies) this.G.factions?.anger?.('crew:' + ref.id, this.faction, 1); }
  /** Remembers somebody who hurt it. by: vessel, person, vehicle, string or nothing. */
  blame(by, dur = 45) {
    if (!by || by.monster || by.kind === 'monster') return; let ref = by; if (typeof by === 'string') { const m = /^crew:(\d+)/.exec(by); ref = m ? this.W.vessels.find(v => v.id === +m[1]) || by : by; } if (typeof by === 'number') ref = this.W.vessels.find(v => v.id === by) || null; if (ref?.vessel?.bodies) ref = ref.vessel; if (ref?.ref?.v?.bodies && ref.faction?.startsWith?.('crew')) { this.blame(ref.ref.v, dur); } if (!ref) return;
    const e = this.grudges.get(ref); if (e) { e.t = Math.max(e.t, dur); e.n++; } else { this.grudges.set(ref, { ref, t: dur, n: 1 }); if (ref.faction && ref.faction !== this.faction) this.G.factions?.anger?.(ref.faction, this.faction, 1); }
  }
  /** Is this enemy still there to be angry at? */
  living(ref) {
    if (typeof ref === 'string') return true; if (ref.bodies && ref.bp) { if (!this.W.vessels.includes(ref)) return false; return !this.S.sunk(ref); } if (ref.gone || ref.alive === false || ref.dead) return false; return true;
  }
  where(ref, o = w3) { if (ref.bodies) { const b = mainBody(ref); o[0] = b.pos[0]; o[1] = b.pos[1]; o[2] = b.pos[2]; return o; } const p = ref.pos; if (!p) return null; o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; return o; }
  /** Drops dead and forgotten enemies, turns to the next one, leaves when nobody is left. */
  mind(dt) {
    for (const e of this.grudges.values()) { e.t -= dt; if (e.t <= 0 || !this.living(e.ref)) this.grudges.delete(e.ref); }
    if (this.target && !this.gl && !this.living(this.target)) { this.grudges.delete(this.target); this.target = null; this.lost?.(); }
    if (!this.target && !this.leaving && !this.gl) { let best = null, bd = 1e9; const P = this.at(); for (const e of this.grudges.values()) { if (typeof e.ref === 'string') continue; const p = this.where(e.ref); if (!p) continue; const d = Math.hypot(p[0] - P[0], p[2] - P[2]) / (1 + e.n * .1); if (d < bd && this.canReach(e.ref)) { bd = d; best = e.ref; } } if (best) this.hunt(best, 1e9); else if (!this.grudges.size || !this.canWait()) this.leave('nobody left to fight'); }
  }
  canWait() { return this.t < 20; }
  canReach(ref) { if (ref.place) return true; const p = this.where(ref); return p && this.G.terrain.heightAt(p[0], p[2]) < -2 - this.need * .3; }
  leave(why) { if (this.leaving || !this.alive) return; this.leaving = true; this.why = why; this.letGo(); this.target = null; this.go('leave'); this.S.tell(this, why); }
  letGo() { for (const h of this.held) this.free(h); this.held.length = 0; }
  // ------------------------------------------------------------------------------------------------ blows
  /** Damage in points: a rifle bullet is about 1, a tank shell 60, a big bomb some hundreds. */
  points(s) { const E = Math.max(0, +s.energy || 0), J = Math.max(0, +s.impulse || 0), k = { bullet: 1, fragment: .8, blade: 6, magic: 1.6, bite: 1.4, burn: 1.5, blast: 1, crush: .5, blunt: .35 }[s.what] ?? .8; return Math.min(9000, k * (Math.sqrt(E / 2200) + J / 9000)); }
  struck(part, s, hit) { if (this.done) return null; const d = this.points(s); this.hurt(part, d, s.pos || hit?.point || part.pos, s.by, s.what || 'blunt', s.radius, s.dir); if (s.dir && s.impulse) this.shoved(s.pos, [s.dir[0] * s.impulse, s.dir[1] * s.impulse, s.dir[2] * s.impulse], part); return { part: part.part, damage: d }; }
  /** For everybody else, the same as on other hostile beings: hurt(amount in joules, by, point). The part nearest to the point takes it. */
  harm(part, amount, by, point, what = 'fragment') {
    const d = this.points({ energy: amount, what }), ok = point && isFinite(point[0] + point[1] + point[2]); if (!(d > 0) || this.done) return 0; let q = ok ? [point[0], point[1], point[2]] : null;
    if (!part) { const p = q || by?.pos || this.at(); let bd = 1e18; for (const c of this.capsules()) if (!c.part.gone) { const e = capDist(c, p[0], p[1], p[2]) - c.r; if (e < bd) { bd = e; part = c.part; if (!q) this._hp = capPoint(c, p, []); } } if (!q && bd < 1e18) q = this._hp; part ||= this.parts.find(o => !o.gone); }
    return part && !part.gone ? this.hurt(part, d, q || part.pos.slice(), by, what) : 0;
  }
  /** Inside: hurt(part, points, pos, by, what, radius, dir). From outside: hurt(joules, by, point), see harm. */
  hurt(part, d, pos, by, what = 'blunt', radius = .2, dir = null) {
    if (typeof part === 'number') return this.harm(null, part, d, pos);
    if (!(d > 0) || !isFinite(d)) return 0; if (by) this.blame(by); if (this.done) return 0; d *= part.tough; const w0 = this.hp; this.hp -= d; part.dmg += d; this.pain = Math.min(1, this.pain + d / this.max * 6); this.fury = Math.min(1, this.fury + d / this.max * 1.6); this.mark(part, pos, d, what, radius); this.bleed = Math.min(1, this.bleed + d / this.max * 2.5);
    if (d > this.max * .002 || this.rnd() < d * .25) this.S.fx.blood?.(pos, dir, clamp(Math.sqrt(d) * .12 * Math.sqrt(this.size), .08, 4 * this.H), this); this.onHurt?.(part, d, pos, what);
    if (this.alive && this.hp <= 0) this.die(); else if (this.alive && !this.leaving && w0 > this.yield_ * this.max && this.hp <= this.yield_ * this.max) { this.beaten = true; this.S.cry(this, 1.2, 'hurt'); this.leave('driven off'); } else if (d > this.max * .02 && this.alive) this.S.cry(this, clamp(d / this.max * 12, .4, 1), 'hurt'); return d;
  }
  /** Leaves a wound on the skin where it was hit, in the rest frame of the nearest bone. */
  mark(part, pos, d, what, radius) {
    const R = part.rig; if (!R || !pos) return; let best = part.bone ?? 0, bd = 1e18; for (let i = part.b0 ?? 0, e = part.b1 ?? R.n; i < e; i++) { const k = i * 3, q = (R.P[k] - pos[0]) ** 2 + (R.P[k + 1] - pos[1]) ** 2 + (R.P[k + 2] - pos[2]) ** 2; if (q < bd) { bd = q; best = i; } }
    const s = R.size * (R.S[best] || 1), k = best * 3; unturn(R.Q, best * 4, (pos[0] - R.P[k]) / s, (pos[1] - R.P[k + 1]) / s, (pos[2] - R.P[k + 2]) / s, l3); const r = clamp(.05 + Math.sqrt(d) * .035 / Math.sqrt(s) + (what === 'bullet' ? 0 : radius || 0) * .25 / s, .06, 1.1), W = R.wounds;
    for (const w of W) if (Math.abs(w.bone - best) < 2 && Math.hypot(w.x - l3[0], w.y - l3[1], w.z - l3[2]) < Math.max(w.r, r) * .7) { w.r = Math.min(1.3, Math.cbrt(w.r ** 3 + r ** 3)); w.t = 0; return; }
    const w = { bone: best, x: l3[0], y: l3[1], z: l3[2], r, t: 0, burn: what === 'burn' || what === 'blast' ? 1 : 0 }; if (W.length < 12) W.push(w); else { let m = 0; for (let i = 1; i < 12; i++) if (W[i].r < W[m].r) m = i; if (W[m].r <= r * 1.2) W[m] = w; }
  }
  shoved() {}
  /** Blast of an explosion event: every part within reach takes its share. */
  blast(p, st, by) {
    const R = 8 * st, reach = R * 1.5, seen = this._seen ||= new Map(); seen.clear(); for (const c of this.capsules()) { const d = Math.max(0, capDist(c, p[0], p[1], p[2]) - c.r); if (d < reach) { const q = seen.get(c.part); if (!q || d < q.d) seen.set(c.part, { d, c }); } }
    let n = 0; for (const [part, q] of seen) { const f = (1 - q.d / reach) ** 1.6, pt = capPoint(q.c, p, []); n += this.hurt(part, Math.min(90 * Math.pow(st, 1.5), 3000) * f, pt, by, 'blast', Math.min(R * .5, q.c.r)); if (f > .3) this.shoved(pt, [(pt[0] - p[0]) * st * 4e3, (pt[1] - p[1]) * st * 4e3 + st * 3e3, (pt[2] - p[2]) * st * 4e3], part); } return n;
  }
  die() { if (!this.alive) return; this.alive = false; this.hp = 0; this.leaving = false; this.letGo(); this.loads.clear(); this.deadT = 0; this.go('dead'); this.S.cry(this, 1.5, 'death'); this.S.tell(this, 'killed'); this.collapse?.(); this.G.factions?.drop?.(this.faction); }
  // ------------------------------------------------------------------------------------------------ solid shape: capsules { x0 y0 z0 x1 y1 z1 r part }
  capsules() { const k = this.S.tick; if (this.capT !== k) { this.capT = k; this.nc = 0; this.shape(); this.caps.length = this.nc; let a = 1e9, b = -1e9, c = 1e9, d = -1e9, e = 1e9, f = -1e9; const L = this.caps, n = L.length, gb = this.gbox?.length >= n ? this.gbox : this.gbox = new Float64Array(n + 48); // gbox: a box round every eight capsules in turn, so that a ray or a ball looks only at those near it
      for (let i = 0, g = 0; i < n; g += 6) { let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9; for (const s = Math.min(n, i + 8); i < s; i++) { const q = L[i], r = q.r; let u = q.x0, v = q.x1; if (u > v) { const t = u; u = v; v = t; } if (u - r < x0) x0 = u - r; if (v + r > x1) x1 = v + r; u = q.y0; v = q.y1; if (u > v) { const t = u; u = v; v = t; } if (u - r < y0) y0 = u - r; if (v + r > y1) y1 = v + r; u = q.z0; v = q.z1; if (u > v) { const t = u; u = v; v = t; } if (u - r < z0) z0 = u - r; if (v + r > z1) z1 = v + r; }
        if (x0 < a) a = x0; if (x1 > b) b = x1; if (y0 < c) c = y0; if (y1 > d) d = y1; if (z0 < e) e = z0; if (z1 > f) f = z1; gb[g] = x0 - 1e-6; gb[g + 1] = y0 - 1e-6; gb[g + 2] = z0 - 1e-6; gb[g + 3] = x1 + 1e-6; gb[g + 4] = y1 + 1e-6; gb[g + 5] = z1 + 1e-6; } this.box = [a, c, e, b, d, f]; } return this.caps; }
  cap(x0, y0, z0, x1, y1, z1, r, part, bone = -1) { const c = this.caps[this.nc] ||= {}; this.nc++; c.x0 = x0; c.y0 = y0; c.z0 = z0; c.x1 = x1; c.y1 = y1; c.z1 = z1; c.r = r; c.part = part; c.bone = bone; }
  chainCaps(C, part, step = 2) { const p = C.p, m = C.live; for (let i = 0; i < m - 1; i += step) { const a = i * 3, b = Math.min(m - 1, i + step) * 3; this.cap(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], (C.r[i] + C.r[Math.min(m - 1, i + step)]) / 2, part, i); } }
  // ------------------------------------------------------------------------------------------------ pull on ships: loads are applied by the world every substep
  /** key: anything; b: body; local point; F: world force N. Stays until changed or dropped. */
  pull(key, V, b, x, y, z, fx, fy, fz) { let q = this.loads.get(key); if (!q) this.loads.set(key, q = { V: null, b: null, p: [0, 0, 0], F: [0, 0, 0] }); q.V = V; q.b = b; toLocal(b.M, x, y, z, q.p); q.F[0] = fx; q.F[1] = fy; q.F[2] = fz; }
  drop(key) { this.loads.delete(key); }
  force(b, V, dt) { for (const q of this.loads.values()) { if (q.b !== b || q.V !== V) continue; const F = q.F, f = len3(F[0], F[1], F[2]), m = b.mass + (b.floodMass || 0), k = Math.min(1, 9 * m / (f || 1)); if (!(f > 0) || !isFinite(f)) continue; toWorld(b.M, q.p[0], q.p[1], q.p[2], w3); b.force(F[0] * k, F[1] * k, F[2] * k, w3[0], w3[1], w3[2]); V.load?.(b, w3[0], w3[1], w3[2], F[0] * k * dt, F[1] * k * dt, F[2] * k * dt); } }
  // ------------------------------------------------------------------------------------------------ people
  seize(who, bone = 'spine2') { const pr = who.lift ? who.lift() : who; if (!pr?.grab || pr.gone) return null; const at = pr.boneAt ? pr.boneAt(typeof bone === 'string' ? 3 : bone, [0, 0, 0]) || pr.pos : pr.pos, g = pr.grab(bone, [at[0], at[1], at[2]], 4500); if (!g) return null; const h = { p: pr, g, t: 0 }; this.held.push(h); this.S.count.seized++; this.W.emit('scream', [pr.pos[0], pr.pos[1] + 1.5, pr.pos[2]], 1).person = pr; return h; }
  free(h, vel = null) { try { h.g.release(); if (vel) h.p.ragdoll?.(true, { vel }); } catch {} const i = this.held.indexOf(h); if (i >= 0) this.held.splice(i, 1); }
  swallow(h) { try { h.g.release(); } catch {} const p = h.p; this.S.fx.blood?.(p.pos.slice(), [0, 1, 0], .5, null); try { p.health?.kill?.('eaten'); p.remove?.(); } catch {} const i = this.held.indexOf(h); if (i >= 0) this.held.splice(i, 1); this.S.count.eaten++; this.hp = Math.min(this.max, this.hp + this.max * .002); }
  /** Eaten without being seized first: whoever goes down with a boat. */
  devour(p) { const q = p.lift && p.kind === 'crowd' ? p.lift() : p; if (!q || q.gone) return; try { q.health?.kill?.('eaten'); q.remove?.(); } catch {} this.S.count.eaten++; }
  /** Something flying low enough and near enough to be struck out of the air, or null. */
  flyer(at, r) { let best = null, bd = r; for (const v of this.G.vehicles?.list || []) { const p = v.pos; if (!p || v.gone || v.dead) continue; const d = Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]); if (d < bd && p[1] > Math.max(this.S.floor(p[0], p[2]), this.sea(p[0], p[2])) + 4) { bd = d; best = v; } } return best; }
  at() { return this.pos; }
  /** The part to shoot at from a ship, or from a point: near, above water if possible. */
  nearestPart(V, from = null) { const p = from || (V ? mainBody(V).pos : this.at()); let best = this.parts[0], bd = 1e18; for (const q of this.parts) { if (q.gone) continue; const under = Math.max(0, this.sea(q.pos[0], q.pos[2]) - q.pos[1] - q.radius), d = Math.hypot(q.pos[0] - p[0], q.pos[1] - p[1], q.pos[2] - p[2]) + under * 12; if (d < bd) { bd = d; best = q; } } return best; }
  /** Pieces of ships close enough to be touched, once a tick. */
  hulls() { const k = this.S.tick; if (this._ht === k && this._hl) return this._hl; this._ht = k; const o = this._hl ||= [], p = this.at(), R = 22 * this.size + 10; o.length = 0; for (const V of this.W.vessels) if (V !== this.gl?.V) for (const b of V.bodies) { if (!b.alive || b.pending) continue; const a = b.aabb; if (p[0] + R > a[0] && p[0] - R < a[3] && p[1] + R > a[1] && p[1] - R < a[4] && p[2] + R > a[2] && p[2] - R < a[5]) o.push([V, b]); } return o; }
  /** Moves a point, changed in place, so that a ball of radius r there stands clear of every hull. Returns metres moved. */
  outOf(o, r) { let m = 0; for (const [V, b] of this.hulls()) for (let i = 0; i < 2; i++) { const c = hullAt(V, b, o[0], o[1], o[2], r); if (!c) break; o[0] += c.nx * c.d; o[1] += c.ny * c.d; o[2] += c.nz * c.d; m += c.d; this.outN = c; } return m; }
  /** The plating gives way along the arm: a trough as wide as the arm, deepest at node i, windows out, never deeper than half the arm. */
  trough(c, V, b, i, deep, half) {
    const on = c.on, rh = V.bp.cell; let n = 0; if (!on || !(deep > .01)) return 0; for (let j = Math.max(2, i - half); j <= Math.min(c.live - 2, i + half); j++) { if (!on[j] || c.nb[on[j] - 1]?.[1] !== b) continue; const k = j * 3, r = c.r[j]; if (r < .25 * rh) continue; const u = c.u, h = this.S.touch(V, b, c.p[k], c.p[k + 1], c.p[k + 2], r * 1.3); if (!h) continue; void u; const x = h.nx, y = h.ny, z = h.nz, d = r * 1.3 - h.d; V.toRest(b, c.p[k] - x * d, c.p[k + 1] - y * d, c.p[k + 2] - z * d, lp); const M = b.M, a = deep * Math.min(1, r / c.r[i]) * (1 - .6 * Math.abs(j - i) / (half + 1)), q = V.dentCell(lp[0], lp[1], lp[2]) * 3; if (q < 0) continue; const D = V.dent, had = Math.hypot(D[q], D[q + 1], D[q + 2]), m = Math.min(a, .55 * r - had); if (m > .01) { V.dentAt(lp[0], lp[1], lp[2], -(x * M[0] + y * M[1] + z * M[2]) * m, -(x * M[4] + y * M[5] + z * M[6]) * m, -(x * M[8] + y * M[9] + z * M[10]) * m, r * 1.2, j === i ? b : null); n++; } if (h.mat === 6 && this.power > 2 && this.t > (c.fnT || 0)) { /* a funnel is only a tin: it folds up where the arm lies on it */ c.fnT = this.t + .5; const k = V.erode(lp[0], lp[1], lp[2], Math.max(r, 1.3 * rh), 130 + 45 * this.power, 'cut'); if (k) { this.S.count.funnels = (this.S.count.funnels || 0) + k; this.S.torn(V, b, V.restToWorld(b, lp[0], lp[1], lp[2], [0, 0, 0]), k, r, [x, y, z]); } } if (!((j - i) & 1)) V.shatter(lp[0], lp[1], lp[2], r * 1.7, .75, b); }
    if (n) V.changed = true; return n;
  }
  /** Remembers where node i rests on the plating, and which way in, and presses the first shallow bed there. A small arm only breaks glass and rails. */
  bed(c, V, b, i) { const B = c.bd ||= [], k = i * 3, r = c.r[i], P = c.p; B[i] = null; if (r < .4 * V.bp.cell) return; const h = this.S.touch(V, b, P[k], P[k + 1], P[k + 2], r * 1.3); if (!h) return; const M = b.M, x = h.nx, y = h.ny, z = h.nz, d = r * 1.3 - h.d; V.toRest(b, P[k] - x * d, P[k + 1] - y * d, P[k + 2] - z * d, lp); B[i] = [lp[0], lp[1], lp[2], r, -(x * M[0] + y * M[1] + z * M[2]), -(x * M[4] + y * M[5] + z * M[6]), -(x * M[8] + y * M[9] + z * M[10])]; B[i].V = V; const a = clamp(.045 * (this.power - 3), 0, .32); if (a > .02 && V.crushTrack([B[i]], a)) V.changed = true; }
  /** One pulse of the grip: the whole bed goes deeper, every time a little, down to more than half the thickness of the arm for the biggest. Returns how many places. */
  deepen(c, V, step) { if (!V.crushTrack || !c.bd) return 0; const O = this._bd ||= []; O.length = 0; for (let i = 0; i < c.bd.length && i < c.live; i++) { const q = c.bd[i]; if (q && q.V === V && c.on?.[i]) O.push(q); } if (!O.length) { c.dp = 0; return 0; } const p = this.power, top = clamp(.09 * (p - 3) + .04, 0, .55); c.dp = Math.min(top, Math.max(c.dp || 0, clamp(.045 * (p - 3), 0, .32)) + step); if (c.dp > .02) { V.crushTrack(O, c.dp); V.changed = true; } this.S.count.beds = (this.S.count.beds || 0) + 1; return O.length; }
  /** Where an arm comes to lie it leaves its mark at once: windows out, plating pressed in along it. Two places a tick at most; every pulse of the grip deepens it (tighten). */
  leaveMark(c, V, b) { const T = c.tr ||= new Float64Array(c.n * 3).fill(1e9), n = c.live - 3; if (!c.on || n < 4) return; for (let e = 0, done = 0; e < 14 && done < 2; e++) { const i = 2 + (c.ti = ((c.ti || 0) + 1) % n), r = c.r[i], q = i * 3; if (!c.on[i] || c.nb[c.on[i] - 1]?.[1] !== b) continue; V.toRest(b, c.p[q], c.p[q + 1], c.p[q + 2], lp); if (Math.hypot(lp[0] - T[q], lp[1] - T[q + 1], lp[2] - T[q + 2]) < .7 * r) continue; T[q] = lp[0]; T[q + 1] = lp[1]; T[q + 2] = lp[2]; done++; const x = lp[0], y = lp[1], z = lp[2]; if (V.crushTrack) this.bed(c, V, b, i); else if (r > .55 * V.bp.cell) this.trough(c, V, b, i, r * (.05 + .024 * this.power), 0); V.shatter(x, y, z, r * 1.25 + .8 * V.bp.cell, .9, b); this.S.count.marks = (this.S.count.marks || 0) + 1; } }
  clear() { this.G.ocean?.darken?.(this, null); this.letGo(); this.loads.clear(); try { this.wave?.remove?.(0); this.wave2?.remove?.(0); } catch {} this.wave = this.wave2 = null; this.G.factions?.drop?.(this.faction); }
}
export function capDist(c, x, y, z) { const dx = c.x1 - c.x0, dy = c.y1 - c.y0, dz = c.z1 - c.z0, q = dx * dx + dy * dy + dz * dz, t = q > 0 ? clamp(((x - c.x0) * dx + (y - c.y0) * dy + (z - c.z0) * dz) / q, 0, 1) : 0, a = x - c.x0 - dx * t, b = y - c.y0 - dy * t, e = z - c.z0 - dz * t; capDist.t = t; return Math.sqrt(a * a + b * b + e * e); }
export function capPoint(c, p, o) { const d = capDist(c, p[0], p[1], p[2]), t = capDist.t, x = c.x0 + (c.x1 - c.x0) * t, y = c.y0 + (c.y1 - c.y0) * t, z = c.z0 + (c.z1 - c.z0) * t, k = Math.min(1, c.r / (d || 1)); o[0] = x + (p[0] - x) * k; o[1] = y + (p[1] - y) * k; o[2] = z + (p[2] - z) * k; return o; }
/** Ray against a capsule: distance or -1. */
export function capRay(c, o, d, max) {
  const bx = c.x1 - c.x0, by = c.y1 - c.y0, bz = c.z1 - c.z0, ox = o[0] - c.x0, oy = o[1] - c.y0, oz = o[2] - c.z0, bb = bx * bx + by * by + bz * bz, bd = bx * d[0] + by * d[1] + bz * d[2], bo = bx * ox + by * oy + bz * oz, od = ox * d[0] + oy * d[1] + oz * d[2], oo = ox * ox + oy * oy + oz * oz, r2 = c.r * c.r; let a = bb - bd * bd, b = bb * od - bo * bd, q = bb * oo - bo * bo - r2 * bb, h = b * b - a * q;
  if (h >= 0 && a > 1e-9) { const t = (-b - Math.sqrt(h)) / a, y = bo + t * bd; if (y > 0 && y < bb && t >= 0 && t < max) return t; }
  let best = -1; for (let e = 0; e < 2; e++) { const x = e ? o[0] - c.x1 : ox, y = e ? o[1] - c.y1 : oy, z = e ? o[2] - c.z1 : oz, B = x * d[0] + y * d[1] + z * d[2], C = x * x + y * y + z * z - r2, H = B * B - C; if (H < 0) continue; const t = -B - Math.sqrt(H); if (t >= 0 && t < max && (best < 0 || t < best)) best = t; } return best;
}
