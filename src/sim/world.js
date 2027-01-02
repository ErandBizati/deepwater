// The simulation world: fixed 60 Hz substeps, tools, events. See DESIGN.md section D.
import { GRID } from './body.js';
import { G, clamp, toWorld, toLocal, dirToLocal, dirToWorld, len3, hash3 } from './math.js';
import { Vessel, TUNE } from './vessel.js';
import { vesselPair, terrainContact, readyVoxels } from './contact.js';
import { strike, shock, BUDGET } from './damage.js';
import { Cargo, STACKS } from './cargo.js';
import { sail, aimGlobe, putOnGlobe, mayFloat, globeQuat } from './globe.js';
import { makeProp, stepProps, renderProp, rayProp, KINDS, eye } from './props.js';
export { TUNE, KINDS };
export const DT = 1 / 60;
const MERGE = { breach: [0.2, 6], groan: [0.35, 45], airburst: [0.4, 14], impact: [0.1, 8], splash: [0.12, 10], break: [0.6, 60], tear: [0.1, 8], dent: [0.1, 8], glass: [0.06, 10], bend: [0.3, 60] }; // seconds, metres
const rl = [0, 0, 0], rd = [0, 0, 0], bn = [0, 0, 0], g3 = [0, 0, 0], s3 = [0, 0, 0], tm = [0, 0, 0], td = [0, 0, 0]; let mv = -1, ma = -1, ms = 1;
const l3 = [0, 0, 0], m3 = [0, 0, 0], v3 = [0, 0, 0], w3 = [0, 0, 0];

const WOODEN = [0, 0.03, 0.5, 0.05, 0.25, 0, 0, 0, 0, 0.2]; // share of the loose pieces of each hull material that is timber and floats; steel goes down
export class World {
  constructor({ ocean, terrain }) {
    this.ocean = ocean; this.terrain = terrain || { heightAt: () => -500 }; this.vessels = []; this.props = []; this.debris = []; this.events = []; this.time = 0; this.tick = 0; this.acc = 0; this.alpha = 0;
    this.floodRate = 6; this.maxSubsteps = 4; this.work = this.workMax = BUDGET; this.spent = 0; this.maxDebris = 120; this.unbreakable = false; this.nanCount = 0; this.nextId = 1; this.full = 0; this.hitTime = new Map(); this.rams = new Map(); this.grabStrength = 0.4; this.held = null; this.gf = new Float64Array(7); this.seed = 1234567; this.all = [];
    this.forces = []; // fn(body, vessel, dt) every substep: use body.force / body.torque
    this.globes = []; this.frame = null; // balls of water in the air that ships can sail on, see globe.js
    this.recent = {}; this.fronts = []; // blast fronts, advanced by weapons
  }
  random() { let s = this.seed |= 0; s = s + 0x6D2B79F5 | 0; this.seed = s; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  /** Is this point under real water? Depth in metres below the surface that is really there, 0 when dry: inside a closed hull the level of that compartment, everywhere else the sea.
   *  out (optional) receives { vessel, room, level }: vessel null and room -1 in the open sea, level = world height of that surface (-1e9 for a dry room). */
  wetAt(x, y, z, out = null) {
    const L = this.vessels; for (let n = 0; n < L.length; n++) { const V = L[n]; if (!V.rooms.length) continue; const B = V.bodies; for (let m = 0; m < B.length; m++) {
      const b = B[m]; if (!b.alive || y > b.wMaxY + 1 || y < b.wMinY - 1) continue; const dx = x - b.pos[0], dz = z - b.pos[2], R = b.radius + 2; if (dx * dx + dz * dz > R * R) continue;
      const p = V.toRest(b, x, y, z, w3), i = V.inRoom(p[0], p[1], p[2]); if (i < 0) continue; const r = V.rooms[i]; if (r.body !== b.index || r.gone) continue; /* walls gone: the sea is in there */
      const level = V.waterLevelAt(p[0], p[1], p[2]); if (out) { out.vessel = V; out.room = i; out.level = level; } return level > y ? level - y : 0;
    } }
    for (const g of this.globes) { if (g.over) continue; const d = g.r - Math.hypot(x - g.p[0], y - g.p[1], z - g.p[2]); if (d > 0) { if (out) { out.vessel = null; out.room = -1; out.level = y + d; } return d; } }
    const h = this.ocean.heightAt(x, z); if (out) { out.vessel = null; out.room = -1; out.level = h; } return h > y ? h - y : 0;
  }
  /** Queue an event and return it, so callers can add fields. Bursts of the same thing in one place are merged into one. */
  emit(type, pos, strength, normal) {
    if (this.frame) { pos = this.frame.back([pos[0], pos[1], pos[2]]); if (normal) normal = this.frame.dirBack([normal[0], normal[1], normal[2]]); } // told by a ship on a ball of water, in her own axes
    const E = this.events, g = MERGE[type], e = { type, pos: [pos[0], pos[1], pos[2]], strength }; if (normal) e.normal = normal; if (!isFinite(pos[0] + pos[1] + pos[2])) return e;
    if (g) { const R = this.recent[type] || (this.recent[type] = { n: 0, a: [] }); for (const x of R.a) if (this.time - x.t < g[0] && this.time >= x.t && Math.abs(x.p[0] - pos[0]) + Math.abs(x.p[1] - pos[1]) + Math.abs(x.p[2] - pos[2]) < g[1] && strength <= x.s * 1.6) return e; const x = R.a.length < 10 ? (R.a[R.n % 10] = { t: 0, p: null, s: 0 }) : R.a[R.n % 10]; R.n++; x.t = this.time; x.p = e.pos; x.s = strength; }
    if (E.length >= 256) E.shift(); E.push(e); return e;
  }
  spawn(bp, o) { const v = new Vessel(this, this.nextId++, bp, o); if (STACKS[bp.kind]) v.cargo = new Cargo(v); this.vessels.push(v); return v; }
  remove(v) { const i = this.vessels.indexOf(v); if (i >= 0) this.vessels.splice(i, 1); if (this.held && this.held.vessel === v) this.held = null; }
  removeProp(p) { p.alive = false; }
  aimGlobe(o, d) { return aimGlobe(this, o, d); } // the ball of water in a line of sight
  onGlobe(v, g) { return v.globe === g || mayFloat(v, g); } // sails on it instead of bursting it
  globeQuat(n, yaw) { return globeQuat(n, yaw); }
  putOnGlobe(v, g, n, yaw) { return putOnGlobe(this, v, g, n, yaw); } // lay a ship on it
  clear() { this.globes = []; this.vessels.length = this.props.length = this.debris.length = 0; this.held = null; this.events.length = this.fronts.length = 0; this.hitTime.clear(); this.rams.clear(); }
  spawnProp(kind, pos, vel) { const p = makeProp(kind, pos, vel); p.ang[1] = (this.random() - .5) * .5; this.props.push(p); return p; }
  addDebris(mat, pos, quat, size, vel, mass) {
    if (this.frame) { pos = this.frame.back([pos[0], pos[1], pos[2]]); vel = this.frame.dirBack([vel[0], vel[1], vel[2]]); }
    if (this.debris.length >= this.maxDebris) this.debris.shift(); const luck = mat === 8 ? 1 : this.random(), wood = luck < (WOODEN[mat] ?? 0.1), dens = mat === 8 ? 0.9 : wood ? 0.6 : 1.5 + (luck < 0.3 ? luck * 3 : this.random());
    const p = makeProp('debris', pos, vel, { size, quat, mat, mass: Math.max(1, mass * 0.5), dens, life: 60 + 60 * this.random(), ang: [this.random() * 3 - 1.5, this.random() * 2 - 1, this.random() * 3 - 1.5] }); p.wood = wood; for (const V of this.vessels) if (V.doomed && Math.abs(pos[0] - V.bodies[0].pos[0]) + Math.abs(pos[2] - V.bodies[0].pos[2]) < V.hull.L * 1.5) { p.free = true; break; } /* splinters of a ship that a very large bomb has torn up */ this.debris.push(p); return p;
  }
  scatter(pos, vel, n, size, mat, speed = 4) { for (let i = 0; i < n; i++) { const a = this.random() * 6.283, s = size * (0.3 + 0.9 * this.random()), u = speed * (0.3 + this.random()); this.addDebris(mat, pos, [0, Math.sin(a), 0, Math.cos(a)], [s, Math.max(0.05, s * (mat === 8 ? .7 : .12)), s * (.4 + .6 * this.random())], [vel[0] + Math.cos(a) * u, vel[1] + u * (.4 + this.random()), vel[2] + Math.sin(a) * u], 400 * s * s); } }

  step(dt) {
    if (!(dt > 0)) dt = 0; this.acc = Math.min(this.acc + dt, this.maxSubsteps * DT + 1e-9); const t0 = performance.now(); while (this.acc >= DT - 1e-9) { this.acc -= DT; this.substep(DT); if (this.acc >= DT && performance.now() - t0 > 80) { this.acc %= DT; break; } } /* a slow moment runs a little slower, it does not pile up into a freeze */ if (this.acc < 0) this.acc = 0;
    const a = this.alpha = this.acc / DT; for (const v of this.vessels) for (const b of v.bodies) if (b.alive) b.render(a); for (const p of this.props) renderProp(p, a); for (const p of this.debris) renderProp(p, a);
  }
  substep(dt) {
    for (const v of this.vessels) if (!v.hull.voxels) { readyVoxels(v.hull); break; } // the contact table of a new kind of ship, a slice per step
    this.time += dt; this.tick++; GRID.next(); this.work = Math.max(0.35 * BUDGET, BUDGET - this.spent); this.spent = 0; /* what a hit did at once since the last step counts too */ const V = this.vessels, n = V.length; for (let i = 0; i < n; i++) { const v = V[(i + this.tick) % n]; if (this.globes.length || v.globe) sail(v, dt, this); else v.step(dt, this); } for (let i = 0; i < n; i++) if (V[i].cargo) V[i].cargo.step(this);
    for (let i = 0; i < n; i++) { const A = V[i]; for (let a = 0; a < A.bodies.length; a++) { const x = A.bodies[a]; if (!x.alive) continue;
      for (let c = a + 1; c < A.bodies.length; c++) if (A.bodies[c].alive) vesselPair(this, A, x, A, A.bodies[c], dt);
      for (let j = i + 1; j < n; j++) for (let c = 0; c < V[j].bodies.length; c++) if (V[j].bodies[c].alive) vesselPair(this, A, x, V[j], V[j].bodies[c], dt); terrainContact(this, A, x, dt); } }
    for (let i = 0; i < n; i++) if (V[i].joints.length) V[i].solveJoints(dt);
    const all = this.all; all.length = 0; for (const L of [this.props, this.debris]) { let w = 0; for (let i = 0; i < L.length; i++) if (L[i].alive) L[w++] = L[i]; L.length = w; for (let i = 0; i < w; i++) all.push(L[i]); }
    if (all.length) stepProps(this, all, dt); if (this.nearK) this.nearK.t = -1; // they have moved
    for (let i = 0; i < n; i++) for (let b = 0; b < V[i].bodies.length; b++) if (V[i].bodies[b].alive) V[i].move(V[i].bodies[b], dt);
    if (this.held && (this.held.prop ? !this.held.prop.alive : !this.vessels.includes(this.held.vessel))) this.held = null; if (this.tick % 90 === 0) this.tidy(); else if (this.tick % 15 === 0) { let c = 0; for (const v of V) c += v.bodies.length > 1 ? v.aliveBodies() : 1; this.full = c; if (c > TUNE.allBodies) this.thinOut(); }
  }

  thinOut() { // too many pieces for a smooth picture: the smallest and farthest that nobody sees is taken away, deep down or far off
    const C = eye.camera?.position; let best = null, bs = 1e9; for (const V of this.vessels) { if (V.crumbs || V.settling || V.hingeJob || V.job || V.ready || V.bodies.length < 3) continue; let main = null; for (const b of V.bodies) if (b.alive && (!main || b.mass > main.mass)) main = b;
      for (const b of V.bodies) { if (!b.alive || b === main || b.pending || b.solids > 4000 || this.held && this.held.vessel === V && this.held.body === b.index || V.joints.some(j => j.a === b.index || j.b === b.index)) continue; const d = C ? len3(C.x - b.pos[0], C.y - b.pos[1], C.z - b.pos[2]) - b.radius : 0; if (!(b.wMaxY < -25 && d > 60 || d > 1800)) continue; const s = b.solids / (1 + d / 500); if (s < bs) { bs = s; best = [V, b]; } } }
    if (best) best[0].dissolve(best[1], false);
  }
  tidy() { // small wreckage that lies still on the bed, and scraps beyond what is worth simulating, are taken away
    let n = 0, worst = null, ws = 1e9; for (const V of this.vessels) { if (V.crumbs || V.settling || V.hingeJob || V.job || V.ready) continue; let main = null; for (const b of V.bodies) if (b.alive && (!main || b.mass > main.mass)) main = b; for (const b of V.bodies) { if (!b.alive || b === main || b.pending || this.held && this.held.vessel === V && this.held.body === b.index) continue; n++; if (V.joints.some(j => j.a === b.index || j.b === b.index)) continue; if (b.sick > 3) { V.dissolve(b, false); return; } if (b.shake > 100 && b.solids < 600) { V.dissolve(b, true); return; } /* a scrap wedged between big pieces and kicked about by them: it breaks up */ if (b.solids > 0.12 * V.hull.nSolid && b.solids > 1500) continue; const s = b.solids * (b.asleep ? 0.2 : 1); if (s < ws) { ws = s; worst = [V, b]; } } }
    if (worst && (n > 26 || worst[1].asleep && worst[1].solids < 700 && n > 8)) worst[0].dissolve(worst[1], false);
  }

  // ---------------------------------------------------------------- tools
  strike(o) { return strike(this, o); } // { pos, dir, energy J, impulse N s, radius, mat, vessel?, body? } -> { vessel, body, punched, absorbed J, depth, killed } or null
  shock(front, prevR, r, dt) { shock(this, front, prevR, r, dt); }
  explode(pos, radius, power = 1) {
    if (!pos || !isFinite(pos[0] + pos[1] + pos[2]) || !(radius > 0) || !(power > 0)) return 0; radius = Math.min(radius, 150); power = Math.min(power, 20); this.blown = { p: [pos[0], pos[1], pos[2]], R: radius, t: this.time, k: power }; let destroyed = 0; const wet = pos[1] < this.ocean.heightAt(pos[0], pos[2]) - 0.5;
    for (const V of this.vessels) for (let bi = 0, nb = V.bodies.length; bi < nb; bi++) {
      const b = V.bodies[bi]; if (!b.alive || b.pending) continue; V.toRest(b, pos[0], pos[1], pos[2], l3); const [x, y, z] = l3, px = clamp(x, b.min[0], b.max[0]), py = clamp(y, b.min[1], b.max[1]), pz = clamp(z, b.min[2], b.max[2]), gap = len3(px - x, py - y, pz - z); if (gap > radius * 2.5) continue;
      if (gap < radius * 2.2) { destroyed += V.blast(b, x, y, z, radius, power, wet); V.version++; if (!V.hull.ice) V.say('dent', px, py, pz, clamp(radius / 12, 0.2, 1.5), 0.2, b); }
      const fall = (1 - gap / (radius * 2.5)) ** 2; toWorld(b.M, px, py, pz, m3); let dx = b.pos[0] - pos[0], dy = b.pos[1] - pos[1] + 0.4 * radius, dz = b.pos[2] - pos[2]; const l = Math.hypot(dx, dy, dz) || 1, J = Math.min(5e4 * power * radius * radius * fall * (wet ? 1.8 : 1), b.real() * 13 * fall); b.wake(); b.updateInverse(); b.impulse(m3[0] * .4 + b.pos[0] * .6, m3[1] * .4 + b.pos[1] * .6, m3[2] * .4 + b.pos[2] * .6, dx / l * J, dy / l * J, dz / l * J);
      if (wet) { const k = J * 3.5 * Math.min(1, radius / 8); V.load(b, m3[0], m3[1], m3[2], 0, (m3[1] > pos[1] ? 1 : 0.3) * k, dz / l * k * 0.4); } else V.load(b, m3[0], m3[1], m3[2], dx / l * J, dy / l * J, dz / l * J); // a charge under the keel lifts her back
    }
    for (const p of this.props.concat(this.debris)) { const dx = p.p[0] - pos[0], dy = p.p[1] - pos[1] + radius * 0.3, dz = p.p[2] - pos[2], l = Math.hypot(dx, dy, dz) || 1, w = 1 - l / (radius * 3); if (w <= 0) continue; const s = Math.min(26, 60 * power * radius / Math.cbrt(p.mass) * 0.5) * w * w; p.still = 0; p.vel[0] += dx / l * s; p.vel[1] += dy / l * s; p.vel[2] += dz / l * s; p.ang[0] += (this.random() - .5) * s; p.ang[2] += (this.random() - .5) * s; }
    this.emit('explosion', pos, power * radius / 8); if (destroyed > 0) this.scatter(pos, [0, 3, 0], Math.min(16, 3 + (destroyed >> 3)), Math.min(2.5, radius * 0.2), 1, 6 + radius); return destroyed;
  }
  cut(p0, p1, radius) {
    let n = 0; for (const V of this.vessels) { const bp = V.bp, c = bp.cell, O = bp.origin, { nx, ny, nz } = bp, r = Math.max(radius, c * 0.87), A = [0, 0, 0], B = [0, 0, 0]; for (let bi = 0, nb = V.bodies.length; bi < nb; bi++) {
      const b = V.bodies[bi]; if (!b.alive) continue; toLocal(b.M, p0[0], p0[1], p0[2], A); toLocal(b.M, p1[0], p1[1], p1[2], B); const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], dd = dx * dx + dy * dy + dz * dz || 1e-9, lo = a => clamp(Math.floor((Math.min(A[a], B[a]) - r - O[a]) / c), 0, 1e6), hi = (a, m) => Math.min(m - 1, Math.floor((Math.max(A[a], B[a]) + r - O[a]) / c));
      const i0 = lo(0), i1 = hi(0, nx), j0 = lo(1), j1 = hi(1, ny), k0 = lo(2), k1 = hi(2, nz);
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0, v = i0 + nx * (j + ny * k); i <= i1; i++, v++) { if (!V.integrity[v] || V.owner[v] !== bi) continue; const X = O[0] + (i + .5) * c - A[0], Y = O[1] + (j + .5) * c - A[1], Z = O[2] + (k + .5) * c - A[2], t = clamp((X * dx + Y * dy + Z * dz) / dd, 0, 1), e = X - t * dx, f = Y - t * dy, g = Z - t * dz; if (e * e + f * f + g * g < r * r) { V.kill(v); n++; } }
    } if (n) { V.version++; V.urgent = true; } } return n;
  }
  /** First hull, prop or debris along a ray. point = where the bent, dented hull is seen; local = the same spot in the undeformed drawing. */
  raycast(o, d, max = 4000, hullsOnly = false) {
    const L = Math.hypot(d[0], d[1], d[2]); if (!(L > 0) || !isFinite(L + o[0] + o[1] + o[2])) return null; d = [d[0] / L, d[1] / L, d[2] / L]; let best = null, bd = max;
    for (const V of this.vessels) for (const b of V.bodies) { if (!b.alive) continue; const A = b.aabb, big = V.bendMax + 1; if (b.age > 0.05 && rayBox(o, d, A, big) > bd) continue;
      const bp = V.bp, c = bp.cell, O = bp.origin; toLocal(b.M, o[0], o[1], o[2], rl); dirToLocal(b.M, d[0], d[1], d[2], rd); let t = -1;
      if (V.bendMax > 1e-4) { const n = V.bendMax > .1 ? 2 : 1 /* a small flex needs one look, but is never left out: the deck would jump */, q = clamp(-(rl[1] * rd[1] + rl[2] * rd[2]) / (rd[1] * rd[1] + rd[2] * rd[2] + 1e-9), 0, bd); V.bendAt(rl[0] + rd[0] * q, bn); const y0 = rl[1], z0 = rl[2]; for (let p = 0; p < n; p++) { rl[1] = y0 - bn[0]; rl[2] = z0 - bn[1]; t = march(V, b, rl, rd, bd); if (t >= 0) V.bendAt(rl[0] + rd[0] * t, bn); } } else t = march(V, b, rl, rd, bd);
      if (t < 0) continue; const v = mv, loc = [rl[0] + rd[0] * t, rl[1] + rd[1] * t, rl[2] + rd[2] * t]; let T = t; if (V.maxDent > 0.05) { const e = V.dentCell(O[0] + (v % bp.nx + .5) * c, O[1] + (((v / bp.nx) | 0) % bp.ny + .5) * c, O[2] + (((v / (bp.nx * bp.ny)) | 0) + .5) * c) * 3; T = Math.max(0, t + clamp(V.dent[e] * rd[0] + V.dent[e + 1] * rd[1] + V.dent[e + 2] * rd[2], -5, 8)); } if (T >= bd) continue; bd = T;
      if (ma < 0) { m3[0] = -d[0]; m3[1] = -d[1]; m3[2] = -d[2]; } else dirToWorld(b.M, ma === 0 ? ms : 0, ma === 1 ? ms : 0, ma === 2 ? ms : 0, m3); best = { vessel: V, body: b.index, prop: null, point: [o[0] + d[0] * T, o[1] + d[1] * T, o[2] + d[2] * T], normal: m3.slice(), dist: T, voxel: v, mat: bp.mat[v], local: loc }; }
    if (!hullsOnly) { const X = this.near(), np = this.props.length, N = np + this.debris.length, ox = o[0], oy = o[1], oz = o[2], dx = d[0], dy = d[1], dz = d[2]; for (let n = 0; n < N; n++) { const q = n * 4, x = X[q] - ox, y = X[q + 1] - oy, z = X[q + 2] - oz, R = X[q + 3], F = bd + R; if (x > F || x < -F || y > F || y < -F || z > F || z < -F) continue; /* out of reach of a short ray */ const g = x * dx + y * dy + z * dz; if (g < -R || x * x + y * y + z * z - g * g > R * R * 1.0001 + 1e-9 * g * g) continue; const p = n < np ? this.props[n] : this.debris[n - np]; if (!p.alive) continue; const h = rayProp(p, o, d, bd); if (h && h.dist < bd) { bd = h.dist; best = { vessel: null, body: -1, prop: p, point: [o[0] + d[0] * bd, o[1] + d[1] * bd, o[2] + d[2] * bd], normal: h.normal, dist: bd }; } } } return best;
  }
  /** Where the loose things are, packed for the rays: x, y, z and a generous radius (a metre more than theirs, for what other systems shift between two steps). Made at most once a step. */
  near() {
    const P = this.props, D = this.debris, n = P.length, m = D.length, K = this.nearK ||= { t: -1, n: -1, m: -1, a: null, b: null, x: new Float64Array(800) }, a = n ? P[n - 1] : null, b = m ? D[m - 1] : null; if (K.t === this.tick && K.n === n && K.m === m && K.a === a && K.b === b) return K.x;
    K.t = this.tick; K.n = n; K.m = m; K.a = a; K.b = b; if (K.x.length < (n + m) * 4) K.x = new Float64Array((n + m) * 8); const X = K.x; for (let i = 0; i < n + m; i++) { const p = i < n ? P[i] : D[i - n], c = p.p, o = i * 4; X[o] = c[0]; X[o + 1] = c[1]; X[o + 2] = c[2]; X[o + 3] = Math.max(p.rad, p.T.r) * 1.02 + 1.2; } return X;
  }
  /** Take hold of a raycast hit. world.held = { point, target: world positions, vessel, body, prop, local, load 0..1 }; the hold survives damage at the grip. */
  grab(hit) {
    this.release(); if (!hit || !hit.prop && !hit.vessel) return false; { const P = hit.vessel?.cargo?.take(hit.voxel, this); if (P) hit = { prop: P, point: hit.point }; } /* a box out of a stack on deck, not the ship */ const H = { target: hit.point.slice(), prop: hit.prop || null, vessel: hit.vessel || null, voxel: hit.voxel, body: hit.body, point: hit.point.slice(), load: 0, local: [0, 0, 0], bulge: 0, t: 0 };
    if (hit.prop) { hit.prop.held = true; hit.prop.still = 0; for (let i = 0; i < 3; i++) H.local[i] = hit.prop.p[i] - hit.point[i]; } else { const V = hit.vessel, b = V.bodies[hit.body]; if (!b || !b.alive) return false; b.wake(); if (hit.local) for (let i = 0; i < 3; i++) H.local[i] = hit.local[i]; else V.toRest(b, hit.point[0], hit.point[1], hit.point[2], H.local); if (!(H.voxel >= 0)) this.regrip(H); } this.held = H; return true;
  }
  regrip(H) { // the plate under the hand is gone: take the nearest one that is left within reach
    const V = H.vessel, { nx, ny, nz, cell: c, origin: O } = V.bp, L = H.local, n = Math.max(3, Math.ceil(6 / c)), a = Math.floor((L[0] - O[0]) / c), e = Math.floor((L[1] - O[1]) / c), f = Math.floor((L[2] - O[2]) / c); let bd = 1e9, bv = -1;
    for (let k = Math.max(0, f - n); k <= Math.min(nz - 1, f + n); k++) for (let j = Math.max(0, e - n); j <= Math.min(ny - 1, e + n); j++) for (let i = Math.max(0, a - n); i <= Math.min(nx - 1, a + n); i++) { const v = i + nx * (j + ny * k); if (!V.integrity[v] || !V.bodies[V.owner[v]].alive) continue; const q = (i - a) ** 2 + (j - e) ** 2 + (k - f) ** 2 + (V.owner[v] === H.body ? 0 : 6); if (q < bd) { bd = q; bv = v; } }
    if (bv < 0) return false; H.voxel = bv; H.body = V.owner[bv]; L[0] = O[0] + (bv % nx + .5) * c; L[1] = O[1] + (((bv / nx) | 0) % ny + .5) * c; L[2] = O[2] + (((bv / (nx * ny)) | 0) + .5) * c; return true;
  }
  dragTo(p) { if (this.held && p && isFinite(p[0] + p[1] + p[2])) for (let i = 0; i < 3; i++) this.held.target[i] = p[i]; }
  release() { if (this.held && this.held.prop) this.held.prop.held = false; this.held = null; }
  pullProp(P, dt) { const H = this.held; if (!H || H.prop !== P) { P.held = false; return; } for (let i = 0; i < 3; i++) H.point[i] = P.p[i] - H.local[i]; H.load = Math.min(1, len3(H.target[0] - H.point[0], H.target[1] - H.point[1], H.target[2] - H.point[2]) * 49 / (225 * this.grabStrength + 1e-6)); const w = 7; for (let i = 0; i < 3; i++) P.vel[i] += clamp(w * w * (H.target[i] + H.local[i] - P.p[i]) - 2 * w * P.vel[i] + (i === 1 ? G * (1 - Math.min(1, P.sub / P.dens)) : 0), -225 * this.grabStrength, 225 * this.grabStrength) * dt; const k = 1 / (1 + 3 * dt); P.ang[0] *= k; P.ang[1] *= k; P.ang[2] *= k; }
  grabForce(V, b, dt) { // force and torque of the hand on a body. grabStrength 1 swings a liner about, 10 lifts her out of the sea
    const H = this.held; if (!H || H.vessel !== V) return null; if (!V.integrity[H.voxel] && !this.regrip(H)) { this.held = null; return null; } if (V.owner[H.voxel] !== b.index) return null; b.wake();
    const o = this.gf, p = V.restToWorld(b, H.local[0], H.local[1], H.local[2], l3), gs = this.grabStrength; b.velAt(p[0], p[1], p[2], v3); let dx = H.target[0] - p[0], dy = H.target[1] - p[1], dz = H.target[2] - p[2]; const d = Math.hypot(dx, dy, dz) || 1e-6, reach = Math.min(1, (b.mass > 1e6 ? 28 : 60) / d); dx *= reach; dy *= reach; dz *= reach;
    const M = b.mass + b.floodMass, me = Math.min(M, 1 / b.k(p[0], p[1], p[2], dx / d / reach, dy / d / reach, dz / d / reach)), w = (b.mass > 1e6 ? 1.1 : 2.6) * (1 + 0.07 * Math.max(0, gs - 1)), cap = M * 45 * gs * Math.min(1, Math.pow(1e4 / b.mass, 0.36)); // m/s2: 45 for boats, about 2 for a liner at strength 1, 20 at 10
    let fx = me * (w * w * dx - 2 * w * v3[0]), fy = me * (w * w * dy - 2 * w * v3[1]), fz = me * (w * w * dz - 2 * w * v3[2]); const hang = Math.max(0, M * G - 1025 * G * b.subVol); fy += Math.min(hang, cap * 0.92) * clamp(0.5 + dy * 0.5, 0, 1); // carries the weight the sea does not
    const f = Math.hypot(fx, fy, fz); H.load = Math.min(1, f / (cap + 1e-6)); H.body = b.index; H.point[0] = p[0]; H.point[1] = p[1]; H.point[2] = p[2]; if (f > cap) { const k = cap / f; fx *= k; fy *= k; fz *= k; }
    const rx = p[0] - b.pos[0], ry = p[1] - b.pos[1], rz = p[2] - b.pos[2], q = 1 / (1 + dt * Math.min(1.2, 0.25 * gs)); b.ang[0] *= q; b.ang[1] *= q; b.ang[2] *= q; o[0] = fx; o[1] = fy; o[2] = fz; o[3] = ry * fz - rz * fy; o[4] = rz * fx - rx * fz; o[5] = rx * fy - ry * fx; o[6] = H.local[0];
    const F = Math.min(f, cap), area = V.hull.crush * 30; if ((H.t += dt) > 0.2 && !V.hull.ice) { H.t = 0; const hold = area * (1 - 0.65 * Math.min(1, H.rip || 0)) /* a plate already torn holds less */, lim = Math.min(2.2, 1.5 * V.bp.cell + 0.4) * clamp(F / area - 0.25, 0, 1), yank = b.mass > 1e6 ? clamp((d - 9) / 9, 0, 1) : 1; /* a slow pull carries the ship along, plates and all: only a hand that runs ahead of her tears */ H.rip = lim > 0 && yank > 0 && F > 0.9 * hold ? (H.rip || 0) + 0.2 * yank * (0.06 + 0.85 * clamp((F / hold - 0.9) / 5, 0, 1) ** 1.4) : Math.max(0, (H.rip || 0) - 0.02); if (H.rip > 0.2) this.ripOut(V, b, H); if (H.bulge < lim * (1 + Math.min(1, H.rip))) { const s = Math.min(0.15, lim * (1 + Math.min(1, H.rip)) - H.bulge) / (F || 1); H.bulge += s * F; dirToLocal(b.M, fx, fy, fz, v3); V.dentAt(H.local[0], H.local[1], H.local[2], v3[0] * s, v3[1] * s, v3[2] * s, 4 * V.bp.cell, b); V.say('dent', H.local[0], H.local[1], H.local[2], 0.4, 0.5, b); } } // the plating is drawn out under the hand
    return o;
  }
  ripOut(V, b, H) { // a hand stronger than the plating: the tear runs round it, seam by seam, until the piece comes away
    const { nx, ny, nz, cell: c, origin: O } = V.bp, L = H.local, R = Math.max(1.6, Math.min(3.1 * c, 3.6)), e = R + 1.25 * c, all = H.rip >= 1, lo = a => Math.max(0, Math.floor((L[a] - e - O[a]) / c)), hi = (a, m) => Math.min(m - 1, Math.floor((L[a] + e - O[a]) / c)), i1 = hi(0, nx), j1 = hi(1, ny), k1 = hi(2, nz); let n = 0;
    for (let k = lo(2); k <= k1; k++) for (let j = lo(1); j <= j1; j++) for (let i = lo(0); i <= i1; i++) { const v = i + nx * (j + ny * k); if (!V.integrity[v] || V.owner[v] !== b.index) continue; const x = O[0] + (i + .5) * c - L[0], y = O[1] + (j + .5) * c - L[1], z = O[2] + (k + .5) * c - L[2], d = Math.sqrt(x * x + y * y + z * z); if (d < R || d > e) continue;
      const u = (H.rip - 0.2) / 0.75 - 0.75 * hash3(i >> 1, j >> 1, k >> 1); if (all || u > 0.25) { V.kill(v); n++; } else if (u > 0) V.damage(v, 60); }
    if (n) { V.urgent = true; V.changed = true; V.say('tear', L[0], L[1], L[2], clamp(n / 10, 0.2, 1.5), 0.15, b); } if (all) { H.rip = 0; H.bulge = 0; }
  }
  push(point, J) { // impulse in N s at a world point on the nearest body or prop
    let best = null, bd = 3; for (const V of this.vessels) for (const b of V.bodies) { if (!b.alive || b.pending) continue; toLocal(b.M, point[0], point[1], point[2], l3); const d = Math.hypot(l3[0] - clamp(l3[0], b.min[0], b.max[0]), l3[1] - clamp(l3[1], b.min[1], b.max[1]), l3[2] - clamp(l3[2], b.min[2], b.max[2])); if (d < bd) { bd = d; best = b; } }
    for (const p of this.props.concat(this.debris)) { const d = Math.hypot(p.p[0] - point[0], p.p[1] - point[1], p.p[2] - point[2]) - p.rad; if (d < Math.min(bd, 0.6)) { bd = d - 1; best = p; } } if (!best) return false;
    if (best.invM) { best.wake(); best.updateInverse(); const k = Math.min(1, best.real() * 25 / (Math.hypot(J[0], J[1], J[2]) || 1)); best.impulse(point[0], point[1], point[2], J[0] * k, J[1] * k, J[2] * k); } else { best.still = 0; const k = Math.min(1 / best.mass, 40 / (Math.hypot(J[0], J[1], J[2]) || 1)); for (let i = 0; i < 3; i++) best.vel[i] += J[i] * k; } return true;
  }
  repair(V) { // whole again where the largest piece is; a wreck is put back on the surface, upright, keeping her heading
    V.cargo?.relash(this); let b = V.bodies[0]; for (const x of V.bodies) if (x.alive && x.mass > (b.alive ? b.mass : 0)) b = x; if (this.held && this.held.vessel === V) this.release(); const sea = this.ocean.heightAt(b.pos[0], b.pos[2]);
    if (b.M[5] < 0.7 || b.wMaxY < sea + 1 || b.subVol > 1.6 * V.hull.disp * b.mass / V.bp.mass) { const m = b.M, yaw = Math.atan2(-m[2], m[0]), p = poseFor(V, b); V.reset({ x: p[0], z: p[2], yaw }); const q = V.bodies[0], dx = p[0] - q.pos[0], dz = p[2] - q.pos[2]; q.pos[0] += dx; q.pos[2] += dz; q.prevPos[0] += dx; q.prevPos[2] += dz; q.pose(); this.clearOf(V); return; }
    const v = b.vel.slice(), full = b === V.bodies[0]; V.reset({ pose: { pos: poseFor(V, b), quat: b.quat } }); for (let i = 0; i < 3; i++) V.bodies[0].vel[i] = full ? v[i] : 0; this.clearOf(V);
  }
  clearOf(V) { // a ship made whole again may stand inside another one: slide her out sideways, by the shortest way
    const a = V.bodies[0], ax = [0, 0], half = (b, x, z) => { const m = b.M; let s = 0; for (let i = 0; i < 3; i++) s += Math.abs(m[i * 4] * x + m[i * 4 + 2] * z) * (b.max[i] - b.min[i]) / 2; return s; }, mid = b => toWorld(b.M, (b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2, [0, 0, 0]);
    for (let pass = 0; pass < 8; pass++) { let moved = false; for (const U of this.vessels) if (U !== V) for (const b of U.bodies) {
      if (!b.alive || b.aabb[1] > a.aabb[4] || b.aabb[4] < a.aabb[1]) continue; const p = mid(a), q = mid(b); let best = 1e9;
      for (const m of [a.M, b.M]) for (const c of [0, 8]) { let x = m[c], z = m[c + 2]; const l = Math.hypot(x, z); if (l < 0.3) continue; x /= l; z /= l; const d = (p[0] - q[0]) * x + (p[2] - q[2]) * z, over = half(a, x, z) + half(b, x, z) - Math.abs(d); if (over < best) { best = over; const s = d < 0 ? -1 : 1; ax[0] = x * s; ax[1] = z * s; } }
      if (best < 0.5 || best > 1e8) continue; const s = best + 1; a.pos[0] += ax[0] * s; a.pos[2] += ax[1] * s; a.prevPos[0] += ax[0] * s; a.prevPos[2] += ax[1] * s; a.pose(); moved = true; } if (!moved) return; }
  }
}
function rayBox(o, d, A, pad) { let t0 = 0, t1 = 1e30; for (let a = 0; a < 3; a++) { const lo = A[a] - pad, hi = A[a + 3] + pad; if (Math.abs(d[a]) < 1e-12) { if (o[a] < lo || o[a] > hi) return 1e30; continue; } let u = (lo - o[a]) / d[a], w = (hi - o[a]) / d[a]; if (u > w) { const t = u; u = w; w = t; } if (u > t0) t0 = u; if (w < t1) t1 = w; } return t0 > t1 ? 1e30 : t0; }
function march(V, b, lo, ld, max) { // voxel walk in the undeformed drawing; returns the distance or -1, the voxel in mv and the face crossed in ma, ms
  const bp = V.bp, c = bp.cell, O = bp.origin; let t0 = 0, t1 = max, ax = -1; ma = -1;
  for (let a = 0; a < 3; a++) { if (Math.abs(ld[a]) < 1e-12) { if (lo[a] < b.min[a] || lo[a] > b.max[a]) return -1; continue; } let u = (b.min[a] - lo[a]) / ld[a], w = (b.max[a] - lo[a]) / ld[a]; if (u > w) { const t = u; u = w; w = t; } if (u > t0) { t0 = u; ax = a; } if (w < t1) t1 = w; } if (t0 > t1) return -1;
  for (let a = 0; a < 3; a++) { const n = a === 0 ? bp.nx : a === 1 ? bp.ny : bp.nz, flat = Math.abs(ld[a]) < 1e-12; g3[a] = clamp(Math.floor((lo[a] + ld[a] * (t0 + 1e-6) - O[a]) / c), 0, n - 1); s3[a] = ld[a] > 0 ? 1 : -1; td[a] = flat ? 1e30 : c / Math.abs(ld[a]); tm[a] = flat ? 1e30 : (O[a] + (g3[a] + (s3[a] > 0 ? 1 : 0)) * c - lo[a]) / ld[a]; }
  let t = t0; while (t <= t1) { const v = g3[0] + bp.nx * (g3[1] + bp.ny * g3[2]); if (V.integrity[v] && V.owner[v] === b.index) { mv = v; ma = ax; ms = ax >= 0 ? -s3[ax] : 1; return t; } ax = tm[0] < tm[1] ? (tm[0] < tm[2] ? 0 : 2) : tm[1] < tm[2] ? 1 : 2; g3[ax] += s3[ax]; if (g3[ax] < 0 || g3[ax] >= (ax === 0 ? bp.nx : ax === 1 ? bp.ny : bp.nz)) return -1; t = tm[ax]; tm[ax] += td[ax]; }
  return -1;
}
function poseFor(V, b) { // where the whole ship's centre of mass sits when she is placed over the surviving body
  const h = V.hull; let x = 0, y = 0, z = 0, m = 0; for (let q = 0; q < h.nC; q++) { m += h.w0[q]; x += h.w0[q] * h.cx[q]; y += h.w0[q] * h.cy[q]; z += h.w0[q] * h.cz[q]; } return toWorld(b.M, x / m, y / m, z / m, [0, 0, 0]);
}
