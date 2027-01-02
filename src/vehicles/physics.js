// Rigid-body vehicles: suspension, slip-curve tyres, engine and gears, two-wheel balance, plastic crush. Pure JS (node tests load it). Rotor and wing flight: flight.js.
// env = { wheel(x, y, z, dx, dy, dz, max, veh, out) -> bool, sphere(x, y, z, r, veh) -> contacts, broad(x, y, z, r, veh) -> 0 nothing | 1 ground only | 2 solids near, sea(x, z) -> height or -1e9,
//         still(veh, base) -> bool, floor(veh) -> height above ground, body?(contact) -> partner { k, dv, imp, body } or null, struck?(veh, contact) }
// All ground velocities are taken from what is stood on, so a car parked on a pitching deck behaves as on land.
import { build } from './specs.js';
import { Lattice } from './dent.js';
import { rotorcraft, wing } from './flight.js';
import { canopy, ski } from './drift.js';
import { integrateQuat, nlerp, clamp, len3 } from '../sim/math.js';
const g = 9.81, DT = 1 / 60, { abs, min, max, sign, sqrt, exp } = Math;
export const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hit = () => ({ t: 0, nx: 0, ny: 1, nz: 0, vx: 0, vy: 0, vz: 0, kind: '', ref: null, body: null, mu: 1 }), H = hit(), T = hit(), KEYS = Object.keys(T);
const Z3 = [0, 0, 0], p3 = [0, 0, 0], v3 = [0, 0, 0], d3 = [0, 0, 0], tq = [0, 0, 0, 1], GND = { ref: null, body: null, gv: Z3 };
let NEXT = 1;
export const EV = []; // { type, veh, pos, strength, ... } taken by the system every frame
const say = e => { if (EV.length < 400) EV.push(e); };

const S3 = [0, 0, 0];
export class Vehicle {
  /** pos: point on the ground under the middle; yaw as for vessels: heading (cos, sin) in xz. */
  constructor(kind, pos, yaw = 0) {
    const s = this.spec = build(kind); this.id = NEXT++; this.kind = kind; this.alive = true; this.mass = s.mass; this.com = [s.cg[0], s.cg[1], 0]; this.pos = [0, 0, 0]; this.quat = [0, Math.sin(-yaw / 2), 0, Math.cos(-yaw / 2)];
    this.vel = [0, 0, 0]; this.ang = [0, 0, 0]; this.R = new Float64Array(9); this.J = new Float64Array(6); this.pp = [0, 0, 0]; this.pq = [0, 0, 0, 1]; this.rpos = [0, 0, 0]; this.rquat = [0, 0, 0, 1]; this.matrix = new Float64Array(16); this.matrix[15] = 1;
    this.wheels = s.wheels.map((w, i) => ({ i, d: w, w: 0, rot: 0, prot: 0, rrot: 0, x: w.sag, px: w.sag, rx: w.sag, N: 0, on: false, slip: 0, bl: 0, bs: 0, burst: false, off: false, toe: 0, camber: 0, surf: '', p: [0, 0, 0], n: [0, 1, 0], gv: [0, 0, 0], ref: null, body: null, Fx: 0, Fz: 0, drv: 0, brk: 0, lock: false }));
    this.place(pos); this.inp = { throttle: 0, brake: 0, steer: 0, hand: 0, pitch: 0, roll: 0, yaw: 0, lift: 0, boost: 0, pull: 0 };
    this.dent = new Lattice(s); this.sph = s.spheres.map(q => ({ x: q.x, y: q.y, z: q.z, r: q.r, what: q.what, x0: q.x, y0: q.y, z0: q.z, gone: false })); this.C = [];
    Object.assign(this, { steer: 0, handT: 0, gear: 1, rpm: 900, shift: 0, load: 0, throttle: 0, health: 1, engine: 1, fire: 0, fuse: -1, dead: false, wet: 0, flood: 0, sub: 0, drown: 0, still: 0, asleep: false, base: null, foldK: 0, fold: 0, near: true, driven: false, ai: false, occupied: false, onRoad: true, burn: false, on: 0, air: 0, acc: [0, 0, 0], speed: 0, vf: 0, vs: 0, gvf: 0,
      lean: 0, leanT: null, bikeSteer: 0, fallen: false, gearDown: 1, gearK: 1, rotor: 0, rot: 0, tilt: [0, 0], coll: 0, aoa: 0, stalled: 0, pow: 0, thr: 0, wingL: 1, wingR: 1, tail: 1, burner: 0, gLoad: 1, airspeed: 0, wire: false, wireAt: null, crack: 0, open: 0, wait: 0, folded: false, hook: 0, hitJ: 0, hull0: false, cv: null, lying: null, broad: 0, nan: 0, age: 0, siren: false, park: true, lastHit: 0, hitAt: -9 });
  }
  /** Wings or blades folded: 0 spread .. 1 folded. Tips and boxes follow. */
  setFold(k) { const S = this.spec, was = this.foldK > .5, f = k > .5; this.foldK = k; if (this.fold === undefined || k === 0 || k === 1) this.fold = k; if (S.fold) { for (const q of this.sph) if (q.what === 'wing' && Math.abs(q.z0) > S.fold) q.gone = f || q.lost || false; if (was !== f) this.bxv = -1; } }
  place(pos) { this.frame(); const R = this.R, c = this.com; for (let i = 0; i < 3; i++) this.pos[i] = pos[i] + R[i] * c[0] + R[3 + i] * c[1]; this.save(); }
  save() { for (let i = 0; i < 3; i++) this.pp[i] = this.pos[i]; for (let i = 0; i < 4; i++) this.pq[i] = this.quat[i]; for (const w of this.wheels) { w.prot = w.rot; w.px = w.x; } }
  frame() { // axes (columns forward, up, right) and world inverse inertia
    const q = this.quat, r = this.R, J = this.J, x = q[0], y = q[1], z = q[2], s = q[3], I = this.spec.I; r[0] = 1 - 2 * (y * y + z * z); r[1] = 2 * (x * y + s * z); r[2] = 2 * (x * z - s * y); r[3] = 2 * (x * y - s * z); r[4] = 1 - 2 * (x * x + z * z); r[5] = 2 * (y * z + s * x); r[6] = 2 * (x * z + s * y); r[7] = 2 * (y * z - s * x); r[8] = 1 - 2 * (x * x + y * y);
    const a = 1 / I[0], b = 1 / I[1], c = 1 / I[2]; J[0] = a * r[0] * r[0] + b * r[3] * r[3] + c * r[6] * r[6]; J[1] = a * r[1] * r[1] + b * r[4] * r[4] + c * r[7] * r[7]; J[2] = a * r[2] * r[2] + b * r[5] * r[5] + c * r[8] * r[8]; J[3] = a * r[0] * r[1] + b * r[3] * r[4] + c * r[6] * r[7]; J[4] = a * r[0] * r[2] + b * r[3] * r[5] + c * r[6] * r[8]; J[5] = a * r[1] * r[2] + b * r[4] * r[5] + c * r[7] * r[8];
  }
  imp(rx, ry, rz, x, y, z) { const v = this.vel, w = this.ang, J = this.J, m = 1 / this.mass, a = ry * z - rz * y, b = rz * x - rx * z, c = rx * y - ry * x; v[0] += x * m; v[1] += y * m; v[2] += z * m; w[0] += J[0] * a + J[3] * b + J[4] * c; w[1] += J[3] * a + J[1] * b + J[5] * c; w[2] += J[4] * a + J[5] * b + J[2] * c; }
  /** Angular impulse t about a body axis: 0 forward, 1 up, 2 right. */
  turn(axis, t) { const w = this.ang, J = this.J, R = this.R, x = R[axis * 3] * t, y = R[axis * 3 + 1] * t, z = R[axis * 3 + 2] * t; w[0] += J[0] * x + J[3] * y + J[4] * z; w[1] += J[3] * x + J[1] * y + J[5] * z; w[2] += J[4] * x + J[5] * y + J[2] * z; }
  rate(axis) { const w = this.ang, R = this.R; return w[0] * R[axis * 3] + w[1] * R[axis * 3 + 1] + w[2] * R[axis * 3 + 2]; }
  give(rx, ry, rz, x, y, z) { const J = this.J, a = ry * z - rz * y, b = rz * x - rx * z, c = rx * y - ry * x; return 1 / this.mass + J[0] * a * a + J[1] * b * b + J[2] * c * c + 2 * (J[3] * a * b + J[4] * a * c + J[5] * b * c); }
  /** Impulse N s at a world point (bumper, blast, rope, monster). Part of the Solids contract. */
  push(p, J) { if (this.rail) this.freed?.(this); const l = len3(J[0], J[1], J[2]); if (!isFinite(l + p[0] + p[1] + p[2])) return; this.wake(); const q = this.pos, c = 40 * this.mass, k = l > c ? c / l : 1; this.imp(p[0] - q[0], p[1] - q[1], p[2] - q[2], J[0] * k, J[1] * k, J[2] * k); }
  wake() { if (this.rail) this.freed?.(this); this.asleep = false; this.still = 0; this.wedge = 0; this.base = null; }
  toWorld(x, y, z, o) { const R = this.R, p = this.pos, c = this.com; x -= c[0]; y -= c[1]; z -= c[2]; o[0] = p[0] + R[0] * x + R[3] * y + R[6] * z; o[1] = p[1] + R[1] * x + R[4] * y + R[7] * z; o[2] = p[2] + R[2] * x + R[5] * y + R[8] * z; return o; }
  toLocal(x, y, z, o) { const R = this.R, p = this.pos, c = this.com; x -= p[0]; y -= p[1]; z -= p[2]; o[0] = R[0] * x + R[1] * y + R[2] * z + c[0]; o[1] = R[3] * x + R[4] * y + R[5] * z + c[1]; o[2] = R[6] * x + R[7] * y + R[8] * z + c[2]; return o; }
  velAt(x, y, z, o) { const v = this.vel, w = this.ang, p = this.pos, a = x - p[0], b = y - p[1], c = z - p[2]; o[0] = v[0] + w[1] * c - w[2] * b; o[1] = v[1] + w[2] * a - w[0] * c; o[2] = v[2] + w[0] * b - w[1] * a; return o; }
  /** Pose as drawn, a = 0..1 between the last two steps. A sleeper on a ship is carried by the ship's own drawn matrix, so it cannot swim on the deck. */
  render(a) {
    const o = this.rpos, q = this.rquat, B = this.base; if (this.asleep && B && B.body) { carry(B.body.matrix, B, o, q); }
    else { for (let i = 0; i < 3; i++) o[i] = this.pp[i] + (this.pos[i] - this.pp[i]) * a; nlerp(this.pq, this.quat, a, q); }
    const m = this.matrix, c = this.com, x = q[0], y = q[1], z = q[2], w = q[3]; m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y + w * z); m[2] = 2 * (x * z - w * y); m[4] = 2 * (x * y - w * z); m[5] = 1 - 2 * (x * x + z * z); m[6] = 2 * (y * z + w * x); m[8] = 2 * (x * z + w * y); m[9] = 2 * (y * z - w * x); m[10] = 1 - 2 * (x * x + y * y); for (let i = 0; i < 3; i++) m[12 + i] = o[i] - m[i] * c[0] - m[4 + i] * c[1];
    for (const k of this.wheels) { k.rrot = k.prot + (k.rot - k.prot) * a; k.rx = k.px + (k.x - k.px) * a; }
  }
  // ------------------------------------------------------------------------------------------------ one 1/60 s step
  step(env) {
    this.age += DT; this.hitJ *= .8; if (this.ease > 0) this.ease -= DT; if (this.asleep) { this.save(); if (this.held(env)) return; this.wake(); }
    const v = this.vel, x0 = v[0], y0 = v[1], z0 = v[2], sp = len3(x0, y0, z0), s = this.spec; this.save(); const n = clamp(Math.ceil(max(sp * DT / (s.cls === 'plane' ? .9 : .4), len3(this.ang[0], this.ang[1], this.ang[2]) * DT / .12, this.near ? 2 : 1)), 1, 6), h = DT / n; this.broad = env.broad(this.pos[0], this.pos[1], this.pos[2], s.rad + sp * DT + .3, this);
    this.sea(env, sp); for (let i = 0; i < n; i++) this.sub1(env, h); const R = this.R, f = this.acc; for (let i = 0; i < 3; i++) { const a = ((v[0] - x0) * R[i * 3] + (v[1] - y0) * R[i * 3 + 1] + (v[2] - z0) * R[i * 3 + 2]) / DT; f[i] += (a - f[i]) * .25; }
    if (!isFinite(this.pos[0] + this.pos[1] + this.pos[2] + v[0] + v[1] + v[2] + this.ang[0] + this.ang[1] + this.ang[2] + this.quat[3])) { this.nan++; for (let i = 0; i < 3; i++) { this.pos[i] = this.pp[i]; v[i] = this.ang[i] = this.acc[i] = 0; } for (let i = 0; i < 4; i++) this.quat[i] = this.pq[i]; for (const w of this.wheels) { w.w = w.bl = w.bs = 0; w.x = w.px; w.rot = w.prot; } }
    const S = len3(v[0], v[1], v[2]); if (S > 420) for (let i = 0; i < 3; i++) v[i] *= 420 / S; const W = len3(this.ang[0], this.ang[1], this.ang[2]); if (W > 14) for (let i = 0; i < 3; i++) this.ang[i] *= 14 / W; this.settle(env); this.rest();
  }
  /** Aground in running water too weak to move it on: it stays there and sleeps. */
  settle(env) {
    if (!this.wet || this.driven || this.occupied || this.ai || this.speed > .35 || !env.moves || !(this.on > 1 || this.lying) || this.lying?.body || this.wheels.some(w => w.on && w.body)) { this.idle = 0; return; } const f = env.stream(this.pos[0], this.pos[1] - .4, this.pos[2]); if (!f || env.moves(this, f)) { this.idle = 0; return; }
    if ((this.idle = (this.idle || 0) + DT) > 1.2) { for (let i = 0; i < 3; i++) this.vel[i] = this.ang[i] = 0; this.still = 1; }
  }
  held(env) { // asleep: the base is still there and unmoved (ground), or the pose follows the ship
    const B = this.base, I = this.inp; if (!B || !B.ride && (this.driven || I.throttle || I.lift > 0)) return false; if (!B.body) { if ((B.check = (B.check + 1) % 30)) return true; const s = this.spec, d = clamp((env.sea(this.pos[0], this.pos[2]) - this.pos[1] + s.cg[1]) / s.H, 0, 1); /* the water over a sleeper comes and goes */ if (d > .02 || this.sub) { this.sub = d > .02 ? d : 0; if (this.sub) this.wet = 1; if (this.flood < .98 && d * 1.75 * (1 - this.flood) > .85) return false; } return !!env.still(this, B); }
    if (!B.body.alive || !B.ref.bodies.includes(B.body) || !B.ride && (B.check = (B.check + 1) % 30) === 0 && env.stands && !env.stands(this, B)) return false; const o = this.pos; carry(B.body.M, B, o, this.quat); this.frame(); B.body.velAt(o[0], o[1], o[2], this.vel); for (let i = 0; i < 3; i++) this.ang[i] = B.body.ang[i];
    const V = this.vel, ax = (V[0] - B.v[0]) / DT, ay = (V[1] - B.v[1]) / DT + g, az = (V[2] - B.v[2]) / DT, R = this.R, up = ax * R[3] + ay * R[4] + az * R[5], side = sqrt(max(0, ax * ax + ay * ay + az * az - up * up)); B.v[0] = V[0]; B.v[1] = V[1]; B.v[2] = V[2]; B.slip = side > up * .5 || up < 4 ? B.slip + 1 : 0; return B.slip < 3; // lets go when she heels or slams
  }
  rest(DT = 1 / 60) { // calm relative to what carries it -> sleep in that frame
    const s = this.spec, I = this.inp; let c = this.lying, on = this.on; if (on >= min(2, this.wheels.length) && on) { for (const w of this.wheels) if (w.on) c = w; } if (this.driven || I.throttle || !c || this.occupied && s.cls === 'bike') { this.still = 0; return; }
    const v = this.vel, w = this.ang, V = c.gv, body = c.body, W = body ? body.ang : Z3, e = abs(v[0] - V[0]) + abs(v[1] - V[1]) + abs(v[2] - V[2]) + (abs(w[0] - W[0]) + abs(w[1] - W[1]) + abs(w[2] - W[2])) * .6; this.still = e < (body ? .12 : .035) ? this.still + DT : 0; if (!body && !this.ai && !this.occupied) { /* wedged against a neighbour it trembles for ever without getting anywhere: that is rest too */ const q = this.pos, u = this.quat, L = this.last ||= [1e9, 0, 0, 0, 0, 0]; if (abs(q[0] - L[0]) + abs(q[1] - L[1]) + abs(q[2] - L[2]) > .025 || abs(u[0] - L[3]) + abs(u[1] - L[4]) + abs(u[2] - L[5]) > .008) { L[0] = q[0]; L[1] = q[1]; L[2] = q[2]; L[3] = u[0]; L[4] = u[1]; L[5] = u[2]; this.wedge = 0; } else if ((this.wedge = (this.wedge || 0) + DT) > 2.5) this.still = max(this.still, .8); } if (this.sub > .01 && (body || this.flood < .98 && this.sub * 1.75 * (1 - this.flood) > .85)) this.still = this.wedge = 0; /* afloat or nearly so: it goes on filling; lying in the water it may sleep */ if (this.still < .8 || c.ref && !body) return;
    this.asleep = true; const B = this.base = { ref: c.ref, body, p: this.pos.slice(), q: [0, 0, 0, 1], v: v.slice(), check: this.id % 30, slip: 0 }; if (body) { const m = body.M, p = this.pos, x = p[0] - m[12], y = p[1] - m[13], z = p[2] - m[14]; for (let i = 0; i < 3; i++) B.p[i] = m[i * 4] * x + m[i * 4 + 1] * y + m[i * 4 + 2] * z; matQ(m, tq); tq[3] = -tq[3]; mulQ(tq, this.quat, B.q); } else { for (let i = 0; i < 3; i++) v[i] = w[i] = 0; for (const k of this.wheels) k.w = 0; this.speed = this.vf = this.vs = this.gvf = 0; this.save(); }
  }
  sea(env, sp, DT = 1 / 60) { // buoyancy and drag, slow flooding
    const s = this.spec, y = env.sea(this.pos[0], this.pos[2]); this.sub = 0; if (s.cls === 'ski') { this.inSea = false; this.deep = 0; if (this.pos[1] - s.rad <= y + 1) ski(this, env); return; } if (this.pos[1] - s.rad > y + 1) return; const N = this.sph.length, vol = this.mass / 1025 * (s.cls === 'car' ? 1.75 : s.cls === 'bike' ? .3 : 1.6) * (s.cls === 'canopy' ? .9 : max(.2, 1 - this.flood)) / N, m = this.mass / N, o = p3; let sub = 0; this.frame(); const nose = s.cls === 'car' ? .5 * this.flood * 2 / s.L : 0;
    const flat = s.cls === 'car' && !this.driven, X = this.pos[0], Z = this.pos[2], gx = flat ? (env.sea(X + 1.2, Z) - y) / 1.2 : 0, gz = flat ? (env.sea(X, Z + 1.2) - y) / 1.2 : 0, one = flat ? env.stream?.(X, this.pos[1] - .3, Z) : null; if (one) { S3[0] = one[0]; S3[1] = one[1]; S3[2] = one[2]; } /* an empty car lies on one slope of the water in one current: three looks at the sea instead of a dozen */
    for (const q of this.sph) { this.toWorld(q.x, q.y + .1, q.z, o); const d = clamp(((flat ? y + (o[0] - X) * gx + (o[2] - Z) * gz : env.sea(o[0], o[2])) - o[1]) / (2 * q.r) + .5, 0, 1); if (!d) continue; sub += d; this.velAt(o[0], o[1], o[2], v3); const W = flat ? one && S3 : env.stream?.(o[0], o[1], o[2]); if (W) { v3[0] -= W[0]; v3[2] -= W[2]; } const k = min(m * d * (1.6 + .5 * len3(v3[0], v3[1], v3[2])) * DT, m * .5); this.imp(o[0] - this.pos[0], o[1] - this.pos[1], o[2] - this.pos[2], -v3[0] * k, vol * (1 - q.x * nose) * 1025 * g * d * DT - v3[1] * k, -v3[2] * k); }
    this.sub = sub / N; if (this.sub > .01) { this.wet = 1; this.fire = max(0, this.fire - this.sub * DT * 2); this.flood = min(1, this.flood + DT * this.sub * (s.cls === 'car' ? .038 + .05 * this.crack + (this.leaks || 0) * .06 : .2)); if (this.sub > .45) this.drown += DT; if (this.drown > 1.5) this.engine = 0; if (sp > 5 && this.sub < .8) say({ type: 'wash', veh: this, pos: this.pos.slice(), strength: sp * this.sub }); }
  }
  sub1(env, h) {
    const s = this.spec, v = this.vel, R = this.R; this.frame(); const V0 = this.V0 ||= [0, 0, 0], A0 = this.A0 ||= [0, 0, 0]; for (let i = 0; i < 3; i++) { V0[i] = v[i]; A0[i] = this.ang[i]; } v[1] -= g * h; this.vf = v[0] * R[0] + v[1] * R[1] + v[2] * R[2]; this.vs = v[0] * R[6] + v[1] * R[7] + v[2] * R[8]; this.speed = len3(v[0], v[1], v[2]);
    if (s.cls === 'heli') rotorcraft(this, env, h); else if (s.cls === 'plane') wing(this, env, h); else if (s.cls === 'canopy') canopy(this, env, h); else if (s.cls === 'ski') { const q = .35 * this.speed * h; this.imp(0, 0, 0, -v[0] * q, -v[1] * q, -v[2] * q); }
    else { this.engineStep(h); const q = .6 * s.cd * (s.area || s.W * s.H * .85) * this.speed * h; this.imp(0, 0, 0, -v[0] * q, -v[1] * q, -v[2] * q); if (s.down && this.on) { const d = .6 * s.down * this.vf * this.vf * h; this.imp(0, 0, 0, -R[3] * d, -R[4] * d, -R[5] * d); } }
    const swim = this.sub > .5 && !this.driven, k9 = swim ? this.hk = ((this.hk || 0) + 1) % 6 : 0; /* afloat and empty: what it does not touch is asked for less often */
    if (this.wheels.length && this.gearK > .9) { if (!swim || this.on || k9 % 3 === 0) this.tyres(env, h); } else this.on = 0; if (s.cls === 'bike') this.balance(h); else if (s.cls === 'car') this.helpers(h);
    if (!swim || (this.hull0 ? k9 % 2 : k9 % 3) === 0) this.hull(env, h); const p = this.pos, w = this.ang, k = exp(-(this.on ? .15 : .04) * h); for (let i = 0; i < 3; i++) { p[i] += v[i] * h; w[i] *= k; } integrateQuat(this.quat, w, h);
  }
  // ---- engine, clutch, automatic gearbox -> drive and brake torque per wheel
  engineStep(h) {
    const s = this.spec, I = this.inp, vf = this.on ? this.gvf : this.vf; let th = clamp(I.throttle, -1, 1), br = I.brake; const dead = this.engine <= 0 || !this.driven && !this.ai || this.fallen;
    if (th < 0 && vf > 1) { br = max(br, -th); th = 0; } else if (th > 0 && vf < -1) { br = max(br, th); th = 0; } if (dead) th = 0; const rev = th < 0; if (rev) this.gear = -1; else if (this.gear < 0 && (th > 0 || abs(vf) < .5)) this.gear = 1; this.throttle += (th - this.throttle) * min(1, h * 12);
    let wd = 0, n = 0; for (const w of this.wheels) if (w.d.drive > 0 && !w.off) { wd += w.w * w.d.drive; n += w.d.drive; } wd = n ? wd / n : 0; const ratio = (this.gear < 0 ? s.gears[0] * .95 : s.gears[this.gear - 1]) * s.final, idle = s.red * .13, t = abs(this.throttle), rpm = abs(wd) * ratio * 9.549, road = min(rpm, abs(vf) / s.r * ratio * 10.5); // gears follow the road, not a spinning wheel
    this.shift = max(0, this.shift - h); if (this.gear > 0 && !this.shift) { const G = s.gears, i = this.gear - 1; if (road > s.red * (.62 + .33 * t) && this.gear < G.length && this.on) { this.gear++; this.shift = s.cls === 'bike' ? .08 : .18; } else if (i > 0 && road * G[i - 1] / G[i] < s.red * (.40 + .36 * t)) { this.gear--; this.shift = .1; } }
    const launch = max(rpm, idle + t * s.red * .38 * smooth(6 - abs(vf), 0, 5)), x = launch / s.red, lim = (rev ? 45 : s.vmax) / 3.6; let D;
    if (s.pedal) D = abs(vf) > lim ? 0 : th * min(130, s.power / max(1.5, abs(vf))) * (I.boost ? 1.4 : 1) * s.r;
    else { const curve = x < .55 ? .72 + .28 * (x / .55) : 1 - .18 * ((x - .55) / .45) ** 2; D = this.throttle * min(s.torque * curve, s.power / (launch / 9.549)) * ratio * .9; if (rpm > s.red) D = 0; if (this.shift > .06) D *= .25; D *= (.35 + .65 * clamp(this.engine * 1.4, 0, 1)) * smooth(lim * 1.03 - abs(vf), 0, lim * .05); if (t < .05 && abs(wd) > 2) D -= sign(wd) * s.torque * .1 * ratio * min(1, rpm / s.red * 1.5); }
    this.rpm += ((dead ? 0 : max(idle, t > .05 && !this.on ? s.red * t : launch)) - this.rpm) * min(1, h * 9); this.load = t; const hold = this.park || abs(vf) < .6 && !th; if (this.driven || this.ai) this.park = false; else if (abs(vf) < .6) this.park = true; // left standing: in gear with the brake on
    this.handT = I.hand ? .3 : max(0, this.handT - h); const mg = this.mass * g, cnt = this.wheels.length > 2 ? 2 : 1;
    for (const w of this.wheels) { const d = w.d; w.drv = w.off ? 0 : D * d.drive; w.brk = (br * s.brake + (hold ? .5 : 0)) * mg * (d.front ? s.bbias : 1 - s.bbias) / cnt * d.r; if (I.hand && !d.front) w.brk += mg * .5 * d.r; w.lock = I.hand && !d.front || hold; }
    if (cnt === 2) for (let i = 0; i < 4; i += 2) if (this.wheels[i].d.drive) { const a = this.wheels[i], b = this.wheels[i + 1], c = clamp((a.w - b.w) * 60, -.35 * abs(D), .35 * abs(D)); a.drv -= c; b.drv += c; } // limited slip
  }
  // ---- suspension and tyres
  tyres(env, h) {
    const s = this.spec, R = this.R, p = this.pos, c = this.com, I = this.inp, W = this.wheels, V = this.V0, A = this.A0; // forces come from the state at the start of the step, the same for every wheel: no creep, no pull to one side
    if (s.cls === 'bike') this.steer = this.bikeSteer; else { let st = clamp(I.steer, -1, 1) * (s.steer[1] + (s.steer[0] - s.steer[1]) * exp(-abs(this.vf) / 11)) * .01745; if (s.cls === 'car' && this.on > 2 && this.vf > 5) { const a = Math.atan2(this.vs, this.vf); st += clamp(a * .55, -.35, .35) * smooth(abs(a), .06, .3); } /* the driver steers into a slide */ const q = 4.2 * h * (abs(st) < abs(this.steer) ? 1.6 : 1); this.steer += clamp(st - this.steer, -q, q); }
    let on = 0, vg = 0;
    for (const w of W) {
      const d = w.d; w.on = false; w.slip *= exp(-h * 12); if (w.off) { w.N = 0; continue; }
      const r = w.burst ? d.r * .72 : d.r, lx = d.x - c[0], lz = d.z - c[2], head = d.r + d.up + .45 - c[1], ox = p[0] + R[0] * lx + R[3] * head + R[6] * lz, oy = p[1] + R[1] * lx + R[4] * head + R[7] * lz, oz = p[2] + R[2] * lx + R[5] * head + R[8] * lz, free = d.up + .45 + r + d.sag; // ray length at which the spring is just unloaded (at rest it is sag shorter)
      let best = 1e9, got = false; const nr = this.near && this.speed < 60 ? 3 : 1; // the wheel's round front and back feel kerbs before the hub is over them
      for (let k = 0; k < nr; k++) { const e = k === 0 ? 0 : (k === 1 ? .62 : -.62) * r, drop = k ? r - sqrt(r * r - e * e) : 0; if (!env.wheel(ox + R[0] * e, oy + R[1] * e, oz + R[2] * e, -R[3], -R[4], -R[5], free + .05, this, H)) continue; const t = H.t + drop; if (got && t > best - .012) continue; best = t; got = true; for (const K of KEYS) T[K] = H[K]; }
      const x = got ? free - best : 0; w.gx = x;
      if (!got || x <= 0) { w.x += (0 - w.x) * min(1, h * 14); w.N = 0; w.bl = w.bs = 0; w.w += w.drv * h / d.I; const b = w.brk * h / d.I; w.w = abs(w.w) < b ? 0 : clamp(w.w - sign(w.w) * b, -320, 320); w.rot += w.w * h; continue; }
      w.on = true; on++; const cx = ox - R[3] * best, cy = oy - R[4] * best, cz = oz - R[5] * best, rx = cx - p[0], ry = cy - p[1], rz = cz - p[2]; w.p[0] = cx; w.p[1] = cy; w.p[2] = cz; w.ref = T.ref; w.body = T.body; w.surf = T.kind; w.gv[0] = T.vx; w.gv[1] = T.vy; w.gv[2] = T.vz; w.n[0] = T.nx; w.n[1] = T.ny; w.n[2] = T.nz;
      const ux = V[0] + A[1] * rz - A[2] * ry - T.vx, uy = V[1] + A[2] * rx - A[0] * rz - T.vy, uz = V[2] + A[0] * ry - A[1] * rx - T.vz, xd = -(ux * T.nx + uy * T.ny + uz * T.nz), xb = max(0, x - d.sag - d.up * .8); w.x += (x - w.x) * min(1, h * 60);
      let N = d.k * x + d.c * (xd > 0 ? .75 : 1.15) * xd + (xb > 0 ? d.k * 9 * xb + d.c * 2.2 * xd : 0); if (W.length === 4 && s.arb) N += d.k * s.arb * clamp(x - (W[w.i ^ 1].gx || 0), -.12, .12); N = clamp(N, 0, d.m * g * 9); w.N = N; if (xb > .05 && xd > 1.5) say({ type: 'thump', veh: this, pos: [cx, cy, cz], strength: xd });
      const B = T.body && T.body.mass < this.mass * 400 ? T.body : null; this.imp(rx, ry, rz, T.nx * N * h, T.ny * N * h, T.nz * N * h); if (B) B.impulse(cx, cy, cz, -T.nx * N * h, -T.ny * N * h, -T.nz * N * h);
      // wheel axes in the ground plane; right = forward x up
      const a = (d.steer ? this.steer : 0) + w.toe, ca = Math.cos(a), sa = Math.sin(a); let fx = R[0] * ca + R[6] * sa, fy = R[1] * ca + R[7] * sa, fz = R[2] * ca + R[8] * sa; const fn = fx * T.nx + fy * T.ny + fz * T.nz; fx -= T.nx * fn; fy -= T.ny * fn; fz -= T.nz * fn; const l = 1 / (len3(fx, fy, fz) || 1); fx *= l; fy *= l; fz *= l; const sx = fy * T.nz - fz * T.ny, sy = fz * T.nx - fx * T.nz, sz = fx * T.ny - fy * T.nx;
      const vl = ux * fx + uy * fy + uz * fz, vsd = ux * sx + uy * sy + uz * sz; vg += vl; const load = N / (d.m * g), hk = !d.front && this.handT > 0 ? (I.hand ? .6 : 1 - .4 * this.handT / .3) : 1, soft = T.kind === 'ground' && !this.onRoad, Fm = s.mu * T.mu * hk * (w.burst ? .5 : 1) * (1.05 - .05 * min(load, 2.5)) * (soft ? s.rough : 1) * N;
      // slip, scaled so that 1 is the peak; forces are solved implicitly, so there is no chatter at any speed
      const v0 = max(abs(vl), abs(w.w * r) * .5, 1.8), vq = max(abs(vl), 1.8), sl = (w.w * r - vl) / v0, ta = Math.tan(s.spA * .01745), qx = sl / s.sp, qz = vsd / vq / ta, rho = sqrt(qx * qx + qz * qz) + 1e-9, curve = rho < 1 ? rho * (1.5 - .5 * rho * rho) : max(s.slideK, 1 - (1 - s.slideK) * (rho - 1) / 2), base = Fm * curve / rho;
      const Cx = base / (s.sp * v0), Cz = base / (ta * vq), kx = this.give(rx, ry, rz, fx, fy, fz) * 1.7, kz = this.give(rx, ry, rz, sx, sy, sz) * 1.7; let brk = w.brk, drv = w.drv; const top = Fm * r; if (s.abs && !w.lock && abs(vl) > 3) brk = min(brk, top * (sl < -s.sp * 1.1 ? .86 : .99)); if (s.tc && !this.burn) { const a = 1 + (1 - s.tc) * 1.2, low = curve * (.98 - .3 * s.tc), q = top * (a + (low - a) * smooth(abs(sl), s.sp * .9, s.sp * (1.6 + 3 * (1 - s.tc)))); /* eases off as the tyre passes its peak */ drv = clamp(drv, -q, q); }
      const e = h / d.I, w1 = w.w + drv * e, bw = brk * e, dx = 1 + Cx * h * (r * r / d.I + kx); let Fx, w2; if (abs(w1 - Cx * (w1 * r - vl) / dx * r * e) <= bw) { w2 = 0; Fx = -Cx * vl / (1 + Cx * h * kx); } else { const q = w1 - sign(w1 || vl) * bw; Fx = Cx * (q * r - vl) / dx; w2 = q - Fx * r * e; if (bw > 0 && w2 * w1 < 0) { w2 = 0; Fx = -Cx * vl / (1 + Cx * h * kx); } }
      let Fz = -Cz * vsd / (1 + Cz * h * kz); const kb = d.m * 900, lim = Fm / kb, qs = 1 - smooth(max(abs(vsd), abs(vl) * .15), .25, 1.1); // standing still: bristles hold the tyre to its spot
      w.bs = clamp((w.bs + vsd * h) * qs, -lim, lim); Fz -= kb * w.bs; if (w2 === 0) { w.bl = clamp((w.bl + vl * h) * (1 - smooth(abs(vl), .25, 1.1)), -lim, lim); Fx -= kb * w.bl; } else w.bl = 0;
      const ft = sqrt(Fx * Fx + Fz * Fz); if (ft > Fm) { Fx *= Fm / ft; Fz *= Fm / ft; } const roll = N * (w.burst ? .12 : soft ? .03 : .012); if (w2 !== 0) Fx -= clamp(vl * d.m / h * .2, -roll, roll);
      w.w = clamp(w2, -320, 320); w.rot += w.w * h; w.Fx = Fx; w.Fz = Fz; const skid = sqrt((w.w * r - vl) ** 2 + vsd * vsd); if (rho > 1.15 && skid > 1.2) w.slip = max(w.slip, min(1, (rho - 1) * .6) * min(1, skid / 5));
      const up = s.cls === 'bike' ? 0 : s.cg[1] * .42, jx = (fx * Fx + sx * Fz) * h, jy = (fy * Fx + sy * Fz) * h, jz = (fz * Fx + sz * Fz) * h; this.imp(rx + R[3] * up, ry + R[4] * up, rz + R[5] * up, jx, jy, jz); if (B) B.impulse(cx, cy, cz, -jx, -jy, -jz);
    }
    this.on = on; this.gvf = on ? vg / on : this.vf; this.air = on ? 0 : this.air + h;
  }
  helpers(h) { // yaw damping on the ground, a little control in the air
    const I = this.inp, m = this.spec.I; if (this.on > 1) { this.turn(1, -this.rate(1) * m[1] * (I.hand ? .1 : .35) * h); if (I.hand && this.vf > 6) this.turn(1, -I.steer * m[1] * .9 * h); }
    else if (this.driven && !this.sub) { if (!this.hull0) { const v = this.vel, R = this.R, l = max(this.speed, 5), nose = Math.asin(clamp(R[1], -1, 1)) - Math.asin(clamp(v[1] / l, -1, 1)) * .5; if (R[4] > .3) this.turn(2, clamp(-nose * 5 - this.rate(2) * 2.4, -4, 4) * m[2] * h); this.turn(0, -this.rate(0) * m[0] * .9 * h); } const a = this.hull0 ? 2.6 : 1.15; this.turn(2, -(I.pitch || 0) * m[2] * a * h); this.turn(0, (I.steer || 0) * m[0] * a * 1.3 * h); }
  }
  balance(h) { // two wheels: the rider leans into the corner, lean = atan(v^2 / (r g))
    const s = this.spec, R = this.R, I = this.inp, on = this.on, vf = on ? this.gvf : this.vf, ride = this.occupied || this.driven || this.ai, roll = this.lean = Math.asin(clamp(-R[7], -1, 1)); // + = leaning right
    if (!this.fallen && (R[4] < .3 || this.hull0 && abs(roll) > .95)) this.fallen = true; if (this.fallen) return;
    const lim = s.lean * .01745, slow = 1 - smooth(abs(vf), 1.5, 5), want = ride ? clamp(I.steer * (.35 + .65 * smooth(abs(vf), 2, 14)), -1, 1) * min(lim, Math.atan(s.mu * .8)) * (1 - slow) : -.14; if (this.leanT === null) this.leanT = roll; this.leanT += (want - this.leanT) * min(1, h * 5.5); // left alone it stands on its side stand
    const st = slow * I.steer * s.steer[0] * .01745 + (1 - slow) * Math.atan(Math.tan(clamp(this.leanT, -1.1, 1.1)) * g / max(vf * vf, 6) * s.wb); this.bikeSteer += (clamp(st, -.7, .7) - this.bikeSteer) * min(1, h * 14);
    this.turn(0, clamp((this.leanT - roll) * 62 - this.rate(0) * 12, -40, 40) * (on ? s.I[0] + s.mass * s.cg[1] ** 2 * .8 : s.I[0] * .6) * h); if (on) this.turn(1, -this.rate(1) * s.I[1] * .8 * h);
    if (on < 2) { const q = this.rate(2), pitch = Math.asin(clamp(R[1], -1, 1)); this.turn(2, (on ? clamp(-(pitch + clamp(I.pitch || 0, -1, 1) * .25) * 22 - q * 7, -16, 16) : -(I.pitch || 0) * 4 - q * 1.6) * s.I[2] * h); } // wheelies and stoppies stay catchable
  }
  // ---- body against solids: normal impulses are capped by what the metal can carry; the way it gives beyond that is a dent that stays
  hull(env, h) {
    this.hull0 = false; this.cv = this.lying = null; const s = this.spec, R = this.R; if (!this.broad) return; if (this.broad === 1 && this.wheels.length && this.on >= this.wheels.length - 1 && R[4] > .75 && s.cls !== 'plane') { let deep = false; for (const w of this.wheels) if (w.x > w.d.sag + w.d.up * .9) deep = true; if (!deep) return; }
    let n = 0; const p = this.pos, C = this.C; for (const q of this.sph) { if (q.gone) continue; this.toWorld(q.x, q.y, q.z, p3); const L = env.sphere(p3[0], p3[1], p3[2], q.r, this); for (let i = 0; i < L.length && n < 40; i++) { const c = L[i]; if (c.ref === this) continue; const o = C[n] ||= {}; n++; o.q = q; o.nx = c.nx; o.ny = c.ny; o.nz = c.nz; o.d = c.depth; o.rx = c.x - p[0]; o.ry = c.y - p[1]; o.rz = c.z - p[2]; o.x = c.x; o.y = c.y; o.z = c.z; o.kind = c.kind; o.ref = c.ref; o.mat = c.mat; o.vx = c.vx; o.vy = c.vy; o.vz = c.vz; o.jn = o.jt = 0; o.b = env.body ? env.body(o, this) : null; } }
    if (!n) return; this.hull0 = true; let soft = 0; const V = this.vel, A = this.ang, limit = (s.cls === 'car' ? 24 : s.cls === 'bike' ? 40 : 14) * g * this.mass * h;
    for (let i = 0; i < n; i++) { const c = C[i], u = V[0] + A[1] * c.rz - A[2] * c.ry - c.vx, v = V[1] + A[2] * c.rx - A[0] * c.rz - c.vy, w = V[2] + A[0] * c.ry - A[1] * c.rx - c.vz; c.im = c.b ? c.b.k(c.x, c.y, c.z, c.nx, c.ny, c.nz) : 0; c.k = 1 / (this.give(c.rx, c.ry, c.rz, c.nx, c.ny, c.nz) + c.im); c.v0 = u * c.nx + v * c.ny + w * c.nz; c.t0 = sqrt(max(0, u * u + v * v + w * w - c.v0 * c.v0)); const left = clamp(1 - this.dent.crushed(c.q) / this.dent.limit(c.q), 0, 1); c.soft = -c.v0 > 3.2 && c.q.what !== 'skid' && left > .05; c.left = left; if (c.soft) soft++; c.mu = c.q.what === 'skid' ? s.cls === 'canopy' ? .12 : .7 : c.kind === 'ground' ? .55 : .38; c.bias = c.soft ? 0 : min(this.ease > 0 ? 3 - 2.6 * min(1, this.ease) : 3 /* out of the far drift: parted gently */, max(0, c.d - .01) * 11); c.rest = c.soft || c.v0 > -1 ? 0 : -c.v0 * .12; }
    for (let i = 0; i < n; i++) { const c = C[i]; c.cap = c.soft ? limit * min(1.1, .4 + .2 * soft) / soft * (1 + 1.6 * (1 - c.left)) : 1e30; } // a pole goes in deeper than a wall
    for (let it = 0; it < 6; it++) for (let i = 0; i < n; i++) {
      const c = C[i], b = c.b; let u = V[0] + A[1] * c.rz - A[2] * c.ry - c.vx, v = V[1] + A[2] * c.rx - A[0] * c.rz - c.vy, w = V[2] + A[0] * c.ry - A[1] * c.rx - c.vz; if (b) { b.dv(c.x, c.y, c.z, d3); u -= d3[0]; v -= d3[1]; w -= d3[2]; } const vn = u * c.nx + v * c.ny + w * c.nz, was = c.jn; c.jn = clamp(was + (max(c.bias, c.rest) - vn) * c.k, 0, c.cap); const j = c.jn - was; let x = c.nx * j, y = c.ny * j, z = c.nz * j;
      const tx = u - c.nx * vn, ty = v - c.ny * vn, tz = w - c.nz * vn, vt = len3(tx, ty, tz); if (vt > 1e-5) { const ex = tx / vt, ey = ty / vt, ez = tz / vt, jt = min(vt / (this.give(c.rx, c.ry, c.rz, ex, ey, ez) + c.im), max(0, c.mu * c.jn - c.jt)); c.jt = c.jt * .9 + jt * .1; x -= ex * jt; y -= ey * jt; z -= ez * jt; } this.imp(c.rx, c.ry, c.rz, x, y, z); if (b) b.imp(c.x, c.y, c.z, -x, -y, -z); }
    for (let i = 0; i < n; i++) { const c = C[i]; this.hitJ += c.jn / this.mass; if (c.ny > .5) this.lying = this.cv = c.kind === 'ground' ? GND : { ref: c.ref, body: c.b?.body || null, gv: [c.vx, c.vy, c.vz] };
      if (c.soft) this.damage(c, min(-c.v0 * h, .25) * (c.im ? clamp(1 - c.im * c.k, .3, 1) : 1) * (c.kind === 'person' ? .15 : 1)); else if (-c.v0 > 1.6 || c.t0 > 3 && c.jn > 0) { if (-c.v0 > 5 && c.q.what !== 'skid') { this.health -= -c.v0 / 90; if (c.q.what === 'front' && s.cls !== 'heli') this.engine = max(0, this.engine + c.v0 / 70); } say({ type: c.t0 > 3 ? 'scrape' : 'tap', veh: this, pos: [c.x, c.y, c.z], strength: max(-c.v0, c.t0 * .4), normal: [c.nx, c.ny, c.nz], kind: c.kind }); } if (-c.v0 > 2.2 && c.ref) env.struck?.(this, c); }
  }
  damage(c, give) {
    this.toLocal(c.x, c.y, c.z, p3); const R = this.R, k = -c.v0 / 60; this.crumple(p3, [c.nx * R[0] + c.ny * R[1] + c.nz * R[2], c.nx * R[3] + c.ny * R[4] + c.nz * R[5], c.nx * R[6] + c.ny * R[7] + c.nz * R[8]], give, clamp(.42 - c.v0 * .018, .4, .95)); this.health -= k * (this.spec.cls === 'car' ? .1 : .3); if (c.q.what === 'front' && this.spec.cls !== 'heli') this.engine = max(0, this.engine - k * .13);
    if (-c.v0 > this.lastHit * .8 + 1 || this.age - this.hitAt > .25) { this.hitAt = this.age; this.lastHit = -c.v0; say({ type: 'crash', veh: this, pos: [c.x, c.y, c.z], local: p3.slice(), strength: -c.v0, normal: [c.nx, c.ny, c.nz], kind: c.kind, ref: c.ref, what: c.q.what }); }
  }
  /** Pushes the skin in by depth metres around a local point, along dir; spheres and wheels follow. */
  crumple(l, dir, depth, radius, wear = 1) {
    const D = this.dent; D.push(l[0], l[1], l[2], dir[0], dir[1], dir[2], depth, radius, wear); for (const q of this.sph) { D.at(q.x0, q.y0, q.z0, d3); q.x = q.x0 + d3[0] * .9; q.y = q.y0 + d3[1] * .9; q.z = q.z0 + d3[2] * .9; }
    if (depth > .004) for (const w of this.wheels) if (len3(l[0] - w.d.x, l[1] - w.d.r, l[2] - w.d.z) < radius + w.d.r * .6) { w.toe = clamp(w.toe + (sign(w.d.z) * dir[0] * .5 - dir[2] * .7) * depth * .6 * (w.d.steer ? 1 : .4), -.16, .16); w.camber = clamp(w.camber + dir[2] * depth * .9, -.3, .3); }
  }
}
function carry(m, B, o, q) { const l = B.p; for (let i = 0; i < 3; i++) o[i] = m[i] * l[0] + m[4 + i] * l[1] + m[8 + i] * l[2] + m[12 + i]; matQ(m, tq); mulQ(tq, B.q, q); }
export function mulQ(a, b, o) { const x = a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], y = a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], z = a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], w = a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]; o[0] = x; o[1] = y; o[2] = z; o[3] = w; return o; }
export function matQ(m, o) {
  const t = m[0] + m[5] + m[10]; if (t > 0) { const s = sqrt(t + 1) * 2; o[3] = s / 4; o[0] = (m[6] - m[9]) / s; o[1] = (m[8] - m[2]) / s; o[2] = (m[1] - m[4]) / s; } else if (m[0] > m[5] && m[0] > m[10]) { const s = sqrt(1 + m[0] - m[5] - m[10]) * 2; o[3] = (m[6] - m[9]) / s; o[0] = s / 4; o[1] = (m[1] + m[4]) / s; o[2] = (m[8] + m[2]) / s; }
  else if (m[5] > m[10]) { const s = sqrt(1 + m[5] - m[0] - m[10]) * 2; o[3] = (m[8] - m[2]) / s; o[0] = (m[1] + m[4]) / s; o[1] = s / 4; o[2] = (m[6] + m[9]) / s; } else { const s = sqrt(1 + m[10] - m[0] - m[5]) * 2; o[3] = (m[1] - m[4]) / s; o[0] = (m[8] + m[2]) / s; o[1] = (m[6] + m[9]) / s; o[2] = s / 4; } return o;
}
