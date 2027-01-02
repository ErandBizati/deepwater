// The one at the wheel: hands on the rim (inverse kinematics, every frame), feet planted, knees and hips that take the waves. The wheel turns with the rudder.
// Places are blueprint-local; the pose is worked out in the frame the body is drawn in.
import { NB, HIP, ARM1, ARM2, LEG1, LEG2, ANKLE, joint, fk, ik2, basisQ, mul, mulInv, rot, identity, nlerpQ } from './skeleton.js';
import { row } from './clips.js';
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, ease = u => u * u * (3 - 2 * u), W8 = NB * 8, HAND = .068, PALM = .034, REACH = ARM1 + ARM2 + HAND;
/** at: where they stand; ride: a second place, behind the back rest, and where the hands lie on it; c, r: centre and radius of the wheel (upright, axis fore and aft); turn: wheel angle at full rudder; knob: throttle lever; id: motion id of the wheel in the model. */
export const HELM = { speedboat: { at: [-.30, .79, 0], foot: [.45, .79, 0], c: [.10, 1.68, 0], r: .19, turn: 2.6, knob: [.135, 1.845, .33], id: 4, ride: { at: [-1.505, .79, 0], foot: [-.85, .79, 0], grab: [[-1.0, 1.893, -.19], [-1.0, 1.893, .27]] } },
  /* beside the big wheel, turned half towards it: mid = the part of the rim in reach, span = how far the hands stray from it, rate = how fast she can be spun */
  sailship: { at: [-21.74, 12.550, .74], foot: [-21.8, 12.550, 0], c: [-21.45, 13.700, 0], r: .62, turn: 5, rate: 2.4, yaw: -.6, mid: 1.05, span: .5, id: 4, own: true },
  /* raiders: straight behind the wheel, the big wooden ones are turned slowly */
  galleon: { at: [-14.72, 11.091, 0], foot: [-14.72, 11.091, 0], c: [-14.3, 12.045, 0], r: .55, turn: 5, rate: 2.6, span: .8, id: 4, own: true },
  sloop: { at: [-8.12, 4.105, 0], foot: [-8.12, 4.105, 0], c: [-7.7, 5.082, 0], r: .55, turn: 4, rate: 3.2, span: .8, id: 4, own: true },
  skiff: { at: [-2.25, .55, 0], foot: [-2.25, .55, 0], c: [-1.83, 1.35, 0], r: .19, turn: 2.6, id: 4 },
  mothership: { at: [-9.76, 7.5, 0], foot: [-9.76, 7.5, 0], c: [-9.35, 8.6, 0], r: .36, turn: 4, rate: 4, id: 4 } };
const HOME = .95, OUT = 1.6, IN = 1.0, PLANT = [[.12, -.15, .2], [-.09, .16, .2]];
const P = new Float64Array(NB * 4), gq = new Float64Array(NB * 4), gp = new Float64Array(NB * 3), o8 = new Float64Array(8), rel = new Float64Array(4), Q = new Float64Array(4), D = new Float64Array(4), t4 = new Float64Array(4), t3 = [0, 0, 0], T = [[0, 0, 0], [0, 0, 0]], BR = [[0, 0, 0], [0, 0, 0]], A = [[0, 0, 0], [0, 0, 0]], one = new Float32Array(W8);
export class Helm {
  constructor(spec, i, id) { this.s = spec; this.who = i; this.id = id; this.on = false; this.w = 0; this.gone = 0; this.stall = 0; this.wait = 0; this.W = 0; this.om = 0; this.still = 0; this.thr = 0; this.lev = 0; this.drop = this.dv = this.px = this.pv = this.pz = this.pu = 0; this.lean = 0; this.twist = 0; this.look = 0; this.lookY = this.lookP = 0; this.from = new Float32Array(W8); this.err = 0; this.foot = 0; this.trips = 0; this.near = 0; this.nerve = .93; this.clip = 'helm'; this.dt = 0; this.bend = .08;
    this.g = [-1, 1].map(s => ({ s, a: s * HOME, fly: 1, len: .3, knob: false, from: [0, 0, 0], p: [0, 0, 0], t: [0, 1, 0], grip: 1 })); }
  /** Taking the wheel: both hands reach for it from wherever they are. */
  take() { this.on = true; this.w = 0; this.gone = this.stall = 0; for (const h of this.g) { h.a = (this.s.mid || 0) + h.s * HOME * (this.s.span || 1) - this.W; h.fly = 1; h.knob = false; } this.drop = this.dv = this.px = this.pv = this.pz = this.pu = 0; this.look = 1; }
  rim(a, o) { const { c, r } = this.s; o[0] = c[0]; o[1] = c[1] + Math.cos(a) * r; o[2] = c[2] + Math.sin(a) * r; return o; }
  aim(h, o) { if (h.knob) { const k = this.s.knob; o[0] = k[0]; o[1] = k[1]; o[2] = k[2]; return o; } return this.rim(h.a + this.W, o); }
  move(h, a, knob, t) { h.from[0] = h.p[0]; h.from[1] = h.p[1]; h.from[2] = h.p[2]; h.fly = 0; h.len = t; h.knob = knob; h.a = (this.s.mid || 0) + a * (this.s.span || 1) - this.W; this.trips++; }
  /** Wheel, hands and the springs of the legs. f: attitude of the ship (acceleration in world axes), m: her matrix. */
  step(dt, V, e, f, m, speed) {
    this.dt = dt; const s = this.s, rud = clamp(V.rudder || 0, -1, 1), thr = V.throttle || 0, to = this.fast ? 0 : rud * s.turn, mid = s.mid || 0, sp = s.span || 1, om = s.rate || 6.5; this.om += (clamp((to - this.W) * 9, -om, om) - this.om) * Math.min(1, dt * 16); this.W += this.om * dt;
    if (!this.on) return; this.w = Math.min(1, this.w + dt / .45); const [L, R] = this.g, dir = this.om > .25 ? 1 : this.om < -.25 ? -1 : 0, away = Math.abs(to - this.W); this.still = Math.abs(this.om) < .3 ? this.still + dt : 0;
    if (Math.abs(thr - this.thr) > .05) { this.lev = 1.5; this.thr += (thr - this.thr) * Math.min(1, dt * 3); } else if (thr < -.05) this.lev = Math.max(this.lev, .4); this.lev -= dt; const busy = L.fly < 1 || R.fly < 1;
    if (!busy) {
      const wantKnob = !!s.knob && this.lev > 0 && away < .9; if (R.knob !== wantKnob) this.move(R, HOME, wantKnob, wantKnob ? .32 : .36);
      else if (dir) { const q = dir > 0 ? R : L, p = dir > 0 ? L : R, aq = (q.a + this.W - mid) / sp * dir, ap = (p.a + this.W - mid) / sp * dir; // q: the hand on the side she turns to, p: the other
        if (!q.knob && aq > OUT) this.move(q, dir * (p.knob ? -.2 : Math.max(-1.0, ap - .5)), false, .17); // over the other hand, on to the far side of the rim
        else if (!p.knob && ap > IN) this.move(p, -dir * HOME, false, .17); // out from under and back to its own side
        else if (p.knob && q === L && aq > OUT) this.move(L, 0, false, .17); }
      else if (this.still > .35) { let b = null, bd = .4; for (const h of this.g) if (!h.knob) { const d = Math.abs((h.a + this.W - mid) / sp - h.s * HOME); if (d > bd) { bd = d; b = h; } } if (b) this.move(b, b.s * HOME, false, .34); }
    }
    for (const h of this.g) { h.fly = Math.min(1, h.fly + dt / h.len); this.aim(h, h.p); if (h.fly < 1) { const k = ease(h.fly); for (let c = 0; c < 3; c++) h.p[c] = h.from[c] + (h.p[c] - h.from[c]) * k; const up = Math.sin(Math.PI * h.fly); h.p[0] -= .075 * up; h.p[1] += .02 * up; } h.grip += ((h.fly < .75 ? .15 : 1) - h.grip) * Math.min(1, dt * 22); const w = h.a + this.W, e = Math.min(1, dt * 16), T = h.t, k = h.knob; T[0] += (0 - T[0]) * e; T[1] += ((k ? 0 : -h.s * -Math.sin(w)) - T[1]) * e; T[2] += ((k ? -1 : -h.s * Math.cos(w)) - T[2]) * e; const l = 1 / (Math.hypot(T[0], T[1], T[2]) || 1); T[0] *= l; T[1] *= l; T[2] *= l; }
    this.springs(dt, f, m, speed);
    this.lean += (rud * Math.min(1, speed / 9) * .16 - this.lean) * Math.min(1, dt * 4); const back = thr < -.05 && speed < 6; this.back = back; this.near += ((back ? .1 : 0) - this.near) * Math.min(1, dt * 3); this.twist += ((back && this.lookY < -.6 ? -.26 : (this.lookY + (s.yaw || 0)) * .12) - this.twist) * Math.min(1, dt * 4);
    // eyes: ahead, into the turn, now and then a glance at the instruments or to the side; aft over the shoulder when she goes astern
    if ((this.look -= dt) <= 0) { const q = Math.random(); if (this.glance) { this.glance = 0; this.look = 2.2 + 4 * Math.random(); } else if (back) { this.glance = q < .3 ? 3 : 4; this.look = this.glance === 4 ? 2.5 + 2 * Math.random() : .8; } else { this.glance = q < .5 ? 1 : 2; this.gz = (Math.random() < .5 ? -1 : 1) * (.45 + .5 * Math.random()); this.look = this.glance === 1 ? .7 + .4 * Math.random() : .9 + .8 * Math.random(); } if (back && this.glance === 0) this.look = .7; }
    if (back && this.glance < 3) { this.glance = 4; this.look = 2.5; } if (!back && this.glance > 2) { this.glance = 0; this.look = 2; } const g = this.glance, into = rud * .55; this.lookY = -(s.yaw || 0) + (g === 4 ? -1.2 : g === 3 ? 0 : g === 2 && Math.abs(rud) < .3 ? this.gz : g === 1 ? .06 : into); this.lookP = g === 1 ? -.42 : g === 4 ? -.08 : -.03;
  }
  /** Knees and hips: the body is a weight on springs, the deck moves under it. */
  springs(dt, f, m, speed) {
    const a = f.a, ax = m[0] * a[0] + m[1] * a[1] + m[2] * a[2], az = m[8] * a[0] + m[9] * a[1] + m[10] * a[2], n = Math.max(1, Math.ceil(dt / .012)), h = dt / n, rest = .045 + .05 * Math.min(1, speed / 14);
    for (let k = 0; k < n; k++) { this.dv += (clamp(a[1], -14, 26) - 85 * (this.drop - rest) - 11 * this.dv) * h; this.drop += this.dv * h; if (this.drop < .012) { this.drop = .012; this.dv = Math.max(0, this.dv); } if (this.drop > .27) { this.drop = .27; this.dv = Math.min(0, this.dv); } this.pv += (-ax * .45 - 70 * this.px - 11 * this.pv) * h; this.px = clamp(this.px + this.pv * h, -.06, .09); this.pu += (-az * .45 - 70 * this.pz - 11 * this.pu) * h; this.pz = clamp(this.pz + this.pu * h, -.08, .08); }
  }
  /** The quaternion the body is drawn with: partly with the deck, partly upright. */
  quat(f, o) { nlerpQ(f.q, 0, f.k, 0, .5, o, 0); return o; }
  /** Hand k closes round the bar through X with direction B (towards the thumb): the hand lies square to the bar, fingers on along the forearm, the bar in the palm; the arm brings the wrist there. */
  arm(k, X, B) {
    const s = k ? 1 : -1, u = k ? 7 : 4, p = u * 3; ik2(gp[p], gp[p + 1], gp[p + 2], X[0], X[1], X[2], -.45, -1, s * .55, ARM1, ARM2 + HAND, -1, o8, 0, 4); rot(o8, 4, 0, -1, 0, t3); const f = t3[0] * B[0] + t3[1] * B[1] + t3[2] * B[2]; let dx = t3[0] - B[0] * f, dy = t3[1] - B[1] * f, dz = t3[2] - B[2] * f; const l = 1 / (Math.hypot(dx, dy, dz) || 1); dx *= l; dy *= l; dz *= l;
    const mx = s * (B[1] * dz - B[2] * dy), my = s * (B[2] * dx - B[0] * dz), mz = s * (B[0] * dy - B[1] * dx); ik2(gp[p], gp[p + 1], gp[p + 2], X[0] - dx * HAND - mx * PALM, X[1] - dy * HAND - my * PALM, X[2] - dz * HAND - mz * PALM, -.45, -1, s * .55, ARM1, ARM2, -1, o8, 0, 4); mulInv(gq, 8, o8, 0, P, u * 4); mulInv(o8, 0, o8, 4, P, u * 4 + 4); basisQ(B[0], B[1], B[2], -dx, -dy, -dz, t4, 0); mulInv(o8, 4, t4, 0, P, u * 4 + 8);
  }
  leg(k, X, out) { const s = k ? 1 : -1, u = k ? 13 : 10, p = u * 3; ik2(gp[p], gp[p + 1], gp[p + 2], X[0], X[1], X[2], 1, .1, s * .28, LEG1, LEG2, 1, o8, 0, 4); mulInv(gq, 0, o8, 0, P, u * 4); mulInv(o8, 0, o8, 4, P, u * 4 + 4); const c = Math.cos(out / 2), n = -Math.sin(out / 2) * s; t4[0] = 0; t4[1] = n; t4[2] = 0; t4[3] = c; mul(D, 0, t4, 0, t4, 0); mulInv(o8, 4, t4, 0, P, u * 4 + 8); }
  /** Writes the live row. q: quaternion the body is drawn with (with its heading), f: attitude of the deck, feet: where they stand, shown place; hd_, hd: the head to the right and up (a live row gets no head turn from the shader). */
  pose(out, at, q, f, feet, yaw, sc, hd_ = 0, hd = 0) {
    Q[0] = q[0]; Q[1] = q[1]; Q[2] = q[2]; Q[3] = q[3]; mulInv(Q, 0, f.q, 0, rel, 0); t4[0] = t4[2] = 0; const s = this.s, y0 = s.yaw || 0, yc = Math.cos(y0), ys = Math.sin(y0), k = 1 / sc; t4[1] = Math.sin(-yaw / 2); t4[3] = Math.cos(yaw / 2); mul(rel, 0, t4, 0, D, 0);
    for (let h = 0; h < 2; h++) { const p = this.g[h].p; rot(rel, 0, (p[0] - feet[0]) * k, (p[1] - feet[1]) * k, (p[2] - feet[2]) * k, T[h]); const b = this.g[h].t; rot(rel, 0, b[0], b[1], b[2], BR[h]); const L = PLANT[h]; rot(rel, 0, (s.at[0] + (L[0] * yc - L[1] * ys) * sc - feet[0]) * k, ANKLE, (s.at[2] + (L[0] * ys + L[1] * yc) * sc - feet[2]) * k, A[h]); }
    const hx = -.02 + this.px + this.near, hy = HIP - this.drop, hz = this.pz + this.lean * .12, side = this.lean, tw = -this.twist - clamp((T[0][2] + T[1][2]) * .5, -.12, .12) * 1.1, body = b => { identity(P); joint(P, 0, -.05 - b * .25 - this.drop * .5, side * .25, tw * .2); joint(P, 1, -b * .4, side * .3, tw * .35); joint(P, 2, -b * .5, side * .3, tw * .45); joint(P, 3, b * .85 + this.drop * .4 + .02 + hd, -side * .5, -tw * .5 - hd_); fk(P, hx, hy, hz, gq, gp); }, far = () => { let m = 0; for (let h = 0; h < 2; h++) { const p = h ? 21 : 12, X = T[h]; m = Math.max(m, Math.hypot(X[0] - gp[p], X[1] - gp[p + 1], X[2] - gp[p + 2])); } return m / REACH; };
    body(.06); let d0 = far(), b = .06; if (d0 > .86) { body(.42); const d1 = far(); b = .06 + .36 * clamp((d0 - .86) / Math.max(.02, d0 - d1), 0, 1); } if (this.w < .1) this.bend = b; b = this.bend += (b - this.bend) * Math.min(1, this.dt * 6); body(b); /* the back follows the hands, it does not jerk after them */
    this.arm(0, T[0], BR[0]); this.arm(1, T[1], BR[1]); this.leg(0, A[0], PLANT[0][2]); this.leg(1, A[1], PLANT[1][2]); fk(P, hx, hy, hz, gq, gp);
    let e = 0, g = 0; for (let h = 0; h < 2; h++) { const u = h ? 9 : 6, X = T[h]; rot(gq, u * 4, 0, -HAND, h ? -PALM : PALM, t3); e = Math.max(e, Math.hypot(gp[u * 3] + t3[0] - X[0], gp[u * 3 + 1] + t3[1] - X[1], gp[u * 3 + 2] + t3[2] - X[2])); const v = h ? 45 : 36, Y = A[h]; g = Math.max(g, Math.hypot(gp[v] - Y[0], gp[v + 1] - Y[1], gp[v + 2] - Y[2])); } this.err = e; this.foot = g;
    if (this.w >= 1) { row(out, at, gq, gp); return; } row(one, 0, gq, gp); mixRow(out, at, this.from, 0, one, 0, ease(this.w));
  }
}
/** A passenger behind the one who steers, both hands on the back rest: the same legs, no wheel. */
export class Ride extends Helm {
  constructor(spec, i, id) { super(spec, i, id); this.nerve = .6; this.clip = 'ride'; this.g.forEach((h, k) => { h.p = spec.grab[k].slice(); h.t = [0, 0, -h.s]; h.grip = .4; }); }
  take() { super.take(); for (const h of this.g) h.grip = .4; }
  step(dt, V, e, f, m, speed) { this.dt = dt; if (!this.on) return; this.w = Math.min(1, this.w + dt / .45); this.springs(dt, f, m, speed); this.lean += (clamp(V.rudder || 0, -1, 1) * Math.min(1, speed / 9) * .16 - this.lean) * Math.min(1, dt * 3); }
}
/** The drawn wheel: pivot and angle. Runs after the ship's own view, which gives every moving part number 4 the angle of the screws. */
export function turnWheel(e, H) { const s = HELM[e.kind], u = s && e.view?.u; if (!u?.uSpin || !u.uSpinA) return; const P = u.uSpin.value[s.id]; if (!s.own) P.set(s.c[0], s.c[1], s.c[2], 0); else if (H) H.fast = !(P.x || P.y || P.z); /* own: a ship that says herself whether her wheel turns; where it does not, the hands rest on it */ u.uSpinA.value[s.id] = H ? H.W : clamp(e.vessel?.rudder || 0, -1, 1) * s.turn; }
/** Pose rows a and b mixed, t = share of b. */
export function mixRow(o, k, a, i, b, j, t) { for (let n = 0; n < NB; n++, k += 8, i += 8, j += 8) { nlerpQ(a, i, b, j, t, o, k); for (let c = 4; c < 7; c++) o[k + c] = a[i + c] + (b[j + c] - a[i + c]) * t; o[k + 7] = 1; } }
/** One clip row (fractional) out of the baked table. */
export function clipRow(B, r, last, o, at) { const a = Math.floor(r), b = Math.min(a + 1, last); mixRow(o, at, B, a * W8, B, b * W8, r - a); }
