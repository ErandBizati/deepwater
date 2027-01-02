// Gun mounts that are really trained: each rides on the ship's body, turns and elevates at its own speed, loads, jams, burns out and is repaired. No three import.
import { GUNS } from './arsenal.js';
import { lead } from './arms.js';
import { toWorld, dirToWorld, dirToLocal } from '../sim/math.js';
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2)), a3 = [0, 0, 0], b3 = [0, 0, 0], c3 = [0, 0, 0], v3 = [0, 0, 0], O3 = [0, 0, 0];
export class Mount {
  constructor(v, m) {
    this.v = v; this.g = GUNS[m.k]; this.k = m.k; this.p = m.p; this.rest = m.yaw; this.s = m.s || 1; this.hidden = !!m.hidden; this.yaw = this.yaw0 = m.yaw; this.el = this.el0 = this.g.rest; this.wantYaw = m.yaw; this.wantEl = this.g.rest; this.wait = Math.random() * 1.5; this.clip = this.g.clip || 0; this.queue = 0; this.qt = 0; this.barrel = 0; this.kick = new Float32Array(this.g.tips.length); this.hp = 1; this.left = 1; this.body = 0; this.ver = -1; this.onAim = false; this.clear = true; this.clearT = Math.random() * .5; this.target = null; this.heat = 0; this.shots = 0; this.crewed = 1;
    this.cells = this.under(); this.full = Math.max(1, this.cells.length);
  }
  /** Solid cells the mount stands on, found once from the blueprint. */
  under() { const bp = this.v.bp, c = bp.cell, O = bp.origin, r = Math.max(c, this.g.foot * .7 * this.s), L = [], x = this.p[0], z = this.p[2]; for (let dy = 0; dy < 5 && L.length < 3; dy++) { const j = Math.floor((this.p[1] - .15 - dy * c * .8 - O[1]) / c); for (let u = -r; u <= r + 1e-6; u += c) for (let w = -r; w <= r + 1e-6; w += c) { const i = Math.floor((x + u - O[0]) / c), k = Math.floor((z + w - O[2]) / c); if (i < 0 || j < 0 || k < 0 || i >= bp.nx || j >= bp.ny || k >= bp.nz) continue; const q = i + bp.nx * (j + bp.ny * k); if (bp.mat[q]) L.push(q); } } return L; }
  /** Is there still a deck under it, and on which piece of the ship? */
  look() { const V = this.v; if (V.version === this.ver && V.bodies === this.set && this.b?.alive) return; this.set = V.bodies; this.ver = V.version; let n = 0, best = 0, bn = 0; const T = tally; T.fill(0); for (const q of this.cells) if (V.integrity[q]) { n++; const o = V.owner[q]; if (++T[o] > bn) { bn = T[o]; best = o; } } this.left = this.cells.length ? n / this.full : 1; this.body = best; this.b = V.bodies[best] || V.bodies[0]; }
  get works() { return this.left > .45 && this.hp > .35 && !!this.b?.alive && this.b.M[5] > .35; }
  /** Point with offset (forward, up, right of the mount, before elevation) to the world. */
  world(o, x, y, z, drawn = false) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw), k = this.s; return this.v.restToWorld ? (drawn ? toWorld(this.b.matrix, this.p[0] + (c * x + s * z) * k, this.p[1] + y * k, this.p[2] + (-s * x + c * z) * k, o) : this.v.restToWorld(this.b, this.p[0] + (c * x + s * z) * k, this.p[1] + y * k, this.p[2] + (-s * x + c * z) * k, o)) : o; }
  dir(o) { const c = Math.cos(this.el), q = this.yaw; return dirToWorld(this.b.M, Math.cos(q) * c, Math.sin(this.el), -Math.sin(q) * c, o); }
  tip(o, i = this.barrel) { const g = this.g, t = g.tips[i % g.tips.length], c = Math.cos(this.el), s = Math.sin(this.el); return this.world(o, g.piv[0] + t[0] * c - t[1] * s, g.piv[1] + t[0] * s + t[1] * c, t[2]); }
  /** Lay on a point that moves with tv. Returns true when on target, loaded or not. */
  lay(at, tv, dt) {
    const g = this.g, b = this.b; this.world(a3, g.piv[0], g.piv[1], 0); b.velAt(a3[0], a3[1], a3[2], v3); const D = Math.hypot(at[0] - a3[0], at[1] - a3[1], at[2] - a3[2]); this.range = D; const t = lead(a3, v3, at, tv, g.v0, 0, 9.81, b3); if (t < 0 || D > g.max || D < g.min * .5) { this.onAim = false; return false; } this.flight = t;
    dirToLocal(b.M, b3[0], b3[1], b3[2], c3); const y = Math.atan2(-c3[2], c3[0]), e = Math.asin(clamp(c3[1], -1, 1)), off = wrap(y - this.rest); this.inArc = Math.abs(off) <= g.arc && e >= g.lo && e <= g.hi; this.wantYaw = this.rest + clamp(off, -g.arc, g.arc); this.wantEl = clamp(e, g.lo, g.hi); void dt;
    return this.onAim = this.inArc && Math.abs(wrap(this.yaw - y)) < (g.tol || .012) && Math.abs(this.el - e) < (g.tol || .012);
  }
  stow() { this.wantYaw = this.rest; this.wantEl = this.g.rest; this.target = null; this.onAim = false; this.queue = 0; }
  step(dt) {
    const g = this.g; this.yaw0 = this.yaw; this.el0 = this.el; if (this.works) { const r = g.turn * dt * (this.hp < .8 ? .5 : 1), l = g.lift * dt; const d = this.rest + clamp(wrap(this.wantYaw - this.rest), -g.arc, g.arc) - this.yaw; this.yaw += clamp(d, -r, r); this.el += clamp(this.wantEl - this.el, -l, l); } else this.el += (g.lo - this.el) * Math.min(1, dt * .8);
    if (this.wait > 0) this.wait -= dt * this.crewed; for (let i = 0; i < this.kick.length; i++) this.kick[i] *= Math.exp(-dt * 5); if (this.heat > 0) this.heat -= dt * .1;
  }
}
const tally = new Uint16Array(256); void O3;
