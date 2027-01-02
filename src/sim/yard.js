// Containers ashore. They stand in the yards as part of the city, drawn with it and free of cost, until something moves them: a blast, a car, a ship, a giant, a falling box, high water or the hand.
// Then the whole stack becomes loose boxes (props.js) of the same size and colour, and the city hides its own (city.hitItem asks hit() here, clear() of the city puts them back).
// Also: what keeps heavy loose things out of houses (walls).
import { makeProp } from './props.js';
import { clamp } from './math.js';
import { load, loose, thin, LIMIT } from './cargo.js';
let dice = null; const R = () => dice.random(), reach = .3; // the world's own generator, so that a run repeats
export class Yard {
  constructor(G) { this.G = G; this.q = []; this.t = 0; this.turn = 0; this.list = null; this.cpu = 0; this.of = null; this.box = null; this._walls = (P, W, add) => this.walls(P, W, add); }
  /** Every stack of the city, found once. */
  stacks() { const c = this.G.city; if (!c?.items?.length) return []; if (this.of !== c.items) { this.of = c.items; this.list = c.items.filter(o => o.load); const b = this.box = [1e9, 1e9, -1e9, -1e9]; for (const o of this.list) { b[0] = Math.min(b[0], o.x); b[1] = Math.min(b[1], o.z); b[2] = Math.max(b[2], o.x); b[3] = Math.max(b[3], o.z); } } return this.list; }
  /** A blow on a stack, from city.hitItem. true: dealt with. The boxes themselves come in the next steps, a stack at a time. */
  hit(o, s) {
    const E = s.energy || 0, J = s.impulse || Math.sqrt(40 * E), sign = 'mass' in s || E === 1e6, v = sign ? J / o.D.mass * 1.1 : J / 14000; if (!sign && J < 1.1e4 && E < 2e5) return true; if (o.due) return true; if (this.q.length > 24 || loose(this.G.world) + this.q.length * 3 >= LIMIT.full - 8) return false;
    const d = s.dir || [0, 0, 0]; o.due = true; this.q.push({ o, p: s.pos ? [...s.pos] : null, d: [d[0], d[1], d[2]], v: Math.min(13, v), all: sign, r: s.radius || 1 }); return true;
  }
  /** The stack o becomes loose boxes now. Returns them, lowest first. */
  open(o) {
    const c = this.G.city, W = dice = this.G.world, out = []; o.due = false; if (!o.alive) return out; c.hide(o, true); o.alive = false; c.broken = true; const C = Math.cos(o.yaw || 0), S = Math.sin(o.yaw || 0), q = [0, Math.sin((o.yaw || 0) / 2), 0, Math.cos((o.yaw || 0) / 2)]; thin(W, loose(W) + o.load.length / 9);
    for (let i = 0; i < o.load.length; i++) { const r = o.load[i]; if (r[4] < 5 || r[5] < 2) continue; const long = r[4] > 8, P = makeProp(long ? 'container40' : 'container', [o.x + C * r[1] + S * r[3], o.y + r[2] + .02, o.z - S * r[1] + C * r[3]], [0, 0, 0], { quat: q }); load(P, long ? 12000 + 16000 * R() : 7000 + 15000 * R(), W); P.tint = [r[9], r[10], r[11]]; P.rows = o.load.slice(i, i + 9); /* the box and its eight corners, for the drawing (ship/yardBoxes.js) */ W.props.push(P); out.push(P); }
    return out;
  }
  blow({ o, p, d, v, all, r }) { if (!o.alive) { o.due = false; return; } const L = this.open(o), n = L.length, W = this.G.world, B = W.blown && W.time - W.blown.t < .5 ? W.blown : null; L.forEach((P, i) => {
    if (B) { /* the explosion that broke the stack up was over before these boxes existed: the push of world.explode, for each by its own place and weight */ const x = P.p[0] - B.p[0], y = P.p[1] - B.p[1] + B.R * .3, z = P.p[2] - B.p[2], l = Math.hypot(x, y, z) || 1, w = 1 - l / (B.R * 3), s = w > 0 ? Math.min(26, 30 * (B.k || 1) * B.R / Math.cbrt(P.mass)) * w * w : 0; if (s > .5) { P.vel[0] += x / l * s; P.vel[1] += y / l * s; P.vel[2] += z / l * s; const t = s / P.rad; for (let a = 0; a < 3; a++) P.ang[a] += (R() - .5) * t; return; } }
    const near = !p || all ? .75 + .35 * i / n : clamp(1.35 - Math.hypot(P.p[0] - p[0], P.p[1] - p[1], P.p[2] - p[2]) / (3.5 + r), .06, 1), k = v * near * (.8 + .4 * R()); P.vel[0] += d[0] * k; P.vel[1] += Math.max(0, d[1]) * k + .1 * k * R(); P.vel[2] += d[2] * k; const t = k / P.rad * .5; P.ang[0] += (R() - .5) * t - d[2] * t * -.4; P.ang[1] += (R() - .5) * t; P.ang[2] += (R() - .5) * t - d[0] * t * .4; }); }
  // ---- the hand
  provider() { return this.G.solids?.providers.find(p => p.id === 'city'); }
  raycast(o, d, max) { const b = this.stacks().length && this.box; if (!b) return null; const h = this.provider()?.raycast(o, d, max); return h?.ref?.load && h.ref.alive ? h : null; }
  grab(h) { const L = this.open(h.ref), W = this.G.world; let best = null, bd = 1e9; for (const P of L) { const q = P.quat, c = 1 - 2 * q[1] * q[1], s = 2 * q[1] * q[3], x = h.point[0] - P.p[0], z = h.point[2] - P.p[2], u = Math.max(0, Math.abs(c * x - s * z) - P.size[0] / 2), w = Math.max(0, Math.abs(s * x + c * z) - P.size[2] / 2), y = Math.max(0, Math.abs(h.point[1] - P.p[1]) - 1.3), e = u + w + y; if (e < bd) { bd = e; best = P; } } return best ? W.grab({ prop: best, point: h.point }) : false; }
  // ---- each step
  step(dt) {
    const G = this.G, W = dice = G.world, L = this.stacks(); if (!L.length) return; const t0 = performance.now(); W.walls = this._walls; for (let n = 0; this.q.length && n < 6;) { const q = this.q.shift(); n += q.o.load.length / 9 | 0; this.blow(q); }
    const b = this.box; this.turn++; if (this.turn % 3 === 0) for (const P of W.props) { // a heavy thing on the move wakes the stack it is about to touch
      if (!P.alive || P.zz || P.ghost || P.rad < 1 || P.mass < 900) continue; const x = P.p[0], z = P.p[2]; if (x < b[0] - 20 || x > b[2] + 20 || z < b[1] - 20 || z > b[3] + 20) continue; const v = Math.hypot(P.vel[0], P.vel[1], P.vel[2]); if (v < .8) continue; const go = v * .08 + reach, R0 = P.R, hx = Math.abs(R0[0]) * P.size[0] / 2 + Math.abs(R0[3]) * P.size[1] / 2 + Math.abs(R0[6]) * P.size[2] / 2, hz = Math.abs(R0[2]) * P.size[0] / 2 + Math.abs(R0[5]) * P.size[1] / 2 + Math.abs(R0[8]) * P.size[2] / 2;
      for (const o of L) { if (!o.alive || o.due) continue; const dx = Math.abs(x - o.x), dz = Math.abs(z - o.z); if (dx > 6.1 + hx + go || dz > 1.22 + hz + go || P.p[1] - P.rad > o.y + o.D.h + v * .08) continue; if (loose(W) >= LIMIT.full - 8) return; o.due = true; this.q.push({ o, p: null, d: [0, 0, 0], v: 0, all: true, r: 1 }); } }
    if ((this.t += dt) > .25) { this.t = 0; if (loose(W) < LIMIT.full - 8 && loose.awake < LIMIT.busy) for (let i = 0; i < 4; i++) { const o = L[R() * L.length | 0]; if (o.alive && !o.due && G.ocean.heightAt(o.x, o.z) > o.y + 1.1) { G.ocean.sample?.(o.x, o.z, W4); o.due = true; this.q.push({ o, p: null, d: [clamp((W4.vx || 0) / 6, -1, 1), 0, clamp((W4.vz || 0) / 6, -1, 1)], v: 2, all: true, r: 1 }); } } } // the sea in the yard
    const S = G.disasters; if (S?.active?.length && this.turn % 6 === 0) for (const e of S.active) { const D = e.def; if (!D.wind) continue; for (let i = 0; i < 8; i++) { const o = L[R() * L.length | 0]; if (!o.alive || o.due || D.near && !D.near(e, o.x, o.z)) continue; U3[0] = U3[1] = U3[2] = 0; D.wind(S, e, o.x, o.y + o.D.h * .7, o.z, U3); const w = Math.hypot(U3[0], U3[2]); if (w < 42 + 22 * ((o.x * 7.13 + o.z * 3.77) % 1) || loose(W) >= LIMIT.full - 8 || loose.awake >= LIMIT.busy) continue; o.due = true; this.q.push({ o, p: null, d: [U3[0] / w, .05, U3[2] / w], v: Math.min(7, w * .08), all: true, r: 1 }); } } // a whirlwind
    this.cpu = performance.now() - t0;
  }
  /** Houses are solid for heavy loose things: contacts of the corners, asked for by the solver (props.js). add(x, y, z, nx, ny, nz, gap): point from the middle of the object. */
  walls(P, W, add) {
    const c = this.G.city; if (!c?.near) return; if (W.tick - P.nearT > 6) { P.nearT = W.tick; P.near = c.near(P.p[0], P.p[2], P.rad + 3).some(b => !b.gone && P.p[1] - P.rad < b.y + (b.top || b.H || 200) + 3); } if (!P.near) return; const pr = this.provider(); if (!pr) return; const X = P.p, M = P.R, round = P.T.shape === 'sphere', n = round ? 1 : 8, r = round ? P.T.r : .3; let hard = 0, at = null;
    for (let i = 0; i < n; i++) { let x = 0, y = 0, z = 0; if (!round) { const u = (i & 1 ? .5 : -.5) * P.size[0] + P.off[0], v = (i & 2 ? .5 : -.5) * P.size[1] + P.off[1], w = (i & 4 ? .5 : -.5) * P.size[2] + P.off[2]; x = M[0] * u + M[3] * v + M[6] * w; y = M[1] * u + M[4] * v + M[7] * w; z = M[2] * u + M[5] * v + M[8] * w; }
      let bn = null; pr.sphere(X[0] + x, X[1] + y, X[2] + z, r, (nx, ny, nz, depth, px, py, pz, kind, ref, mat) => { if (kind === 'building' && ref !== c && !(bn && bn[3] > depth)) bn = [nx, ny, nz, depth, ref, mat]; }, null); if (!bn) continue; const e = round ? r : 0; add(x - bn[0] * e, y - bn[1] * e, z - bn[2] * e, bn[0], bn[1], bn[2], Math.max(-.4, r - bn[3]));
      const V = P.vel, w = P.ang, vn = -((V[0] + w[1] * z - w[2] * y) * bn[0] + (V[1] + w[2] * x - w[0] * z) * bn[1] + (V[2] + w[0] * y - w[1] * x) * bn[2]); if (vn > hard) { hard = vn; at = [bn, [X[0] + x, X[1] + y, X[2] + z]]; } }
    if (hard > 4 && P.mass > 300 && W.time - P.wallT > .4) { P.wallT = W.time; const [bn, p] = at, E = .25 * P.mass * hard * hard; this.G.solids.strike({ pos: p, dir: [-bn[0], -bn[1], -bn[2]], energy: E, impulse: P.mass * hard * .5, radius: 1, mat: 'steel', what: 'blunt', by: null }, { kind: 'building', ref: bn[4], normal: [bn[0], bn[1], bn[2]], mat: bn[5], point: p }); }
  }
  clear() { for (const q of this.q) q.o.due = false; this.q.length = 0; }
}
const U3 = [0, 0, 0], W4 = { y: 0, nx: 0, ny: 1, nz: 0, vx: 0, vy: 0, vz: 0 };
