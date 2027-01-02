// How a weapon is held: both arms, chest and hands laid over the finished pose of an armed person. Pose = { q: local rotations, p: hips } in the frame of people/motion/rig.js. No three import.
import { NB, INDEX as I, PARENT, LENGTH, REST_LQ } from '../people/motion/rig.js';
import * as K from '../people/motion/quat.js';
const { clamp, smooth } = K, gq = new Float64Array(NB * 4), gp = new Float64Array(NB * 3), a4 = new Float64Array(4), h4 = new Float64Array(4), hq = new Float64Array(4), v = [0, 0, 0], t = [0, 0, 0];
const PALM = .034, KNUCKLE = .075;
function basis(x0, x1, x2, y0, y1, y2, z0, z1, z2, o) {
  const tr = x0 + y1 + z2;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; o[0] = (y2 - z1) / s; o[1] = (z0 - x2) / s; o[2] = (x1 - y0) / s; o[3] = s / 4; }
  else if (x0 > y1 && x0 > z2) { const s = Math.sqrt(1 + x0 - y1 - z2) * 2; o[0] = s / 4; o[1] = (y0 + x1) / s; o[2] = (z0 + x2) / s; o[3] = (y2 - z1) / s; }
  else if (y1 > z2) { const s = Math.sqrt(1 + y1 - x0 - z2) * 2; o[0] = (y0 + x1) / s; o[1] = s / 4; o[2] = (z1 + y2) / s; o[3] = (z0 - x2) / s; }
  else { const s = Math.sqrt(1 + z2 - x0 - y1) * 2; o[0] = (z0 + x2) / s; o[1] = (z1 + y2) / s; o[2] = s / 4; o[3] = (x1 - y0) / s; }
  return o;
}
/** Two-bone reach of one arm; k = weight. The elbow hangs down and out. */
function arm(q, R, T, H, k) {
  const s = R ? 'R' : 'L', U = I['upperarm' + s], F = I['forearm' + s], W = I['hand' + s], la = LENGTH[U], lb = LENGTH[F], sx = gp[U * 3], sy = gp[U * 3 + 1], sz = gp[U * 3 + 2];
  let dx = gp[W * 3] + (T[0] - gp[W * 3]) * k - sx, dy = gp[W * 3 + 1] + (T[1] - gp[W * 3 + 1]) * k - sy, dz = gp[W * 3 + 2] + (T[2] - gp[W * 3 + 2]) * k - sz;
  const d = Math.hypot(dx, dy, dz) || 1e-4, D = clamp(d, .1, (la + lb) * .997); dx /= d; dy /= d; dz /= d;
  let kx = -.3, ky = -.85, kz = .5 * (R ? 1 : -1); const e = kx * dx + ky * dy + kz * dz; kx -= e * dx; ky -= e * dy; kz -= e * dz;
  const l = Math.hypot(kx, ky, kz) || 1, c = clamp((la * la + D * D - lb * lb) / (2 * la * D), -1, 1), n = Math.sqrt(1 - c * c) / l, ux = dx * c + kx * n, uy = dy * c + ky * n, uz = dz * c + kz * n;
  for (let i = 0; i < 4; i++) h4[i] = gq[W * 4 + i];
  K.rot(gq, U * 4, 0, 1, 0, v); K.between(v[0], v[1], v[2], ux, uy, uz, a4); K.mul(a4, 0, gq, U * 4, gq, U * 4); K.mul(a4, 0, gq, F * 4, gq, F * 4);
  K.rot(gq, F * 4, 0, 1, 0, v); K.between(v[0], v[1], v[2], (dx * D - ux * la) / lb, (dy * D - uy * la) / lb, (dz * D - uz * la) / lb, a4); K.mul(a4, 0, gq, F * 4, gq, F * 4); K.nlerp(h4, 0, H, 0, k, h4, 0);
  K.mulInv(gq, PARENT[U] * 4, gq, U * 4, q, U * 4); K.mulInv(gq, U * 4, gq, F * 4, q, F * 4); K.mulInv(gq, F * 4, h4, 0, q, W * 4);
}
const FINGERS = ['index', 'middle', 'ring', 'pinky'];
function curl(q, s, c, trigger) { for (const f of FINGERS) for (let k = 1; k < 4; k++) { const b = I[f + k + s] * 4; K.axis(1, 0, 0, f === 'index' && trigger ? c * (k === 1 ? .25 : .8) : c * (k === 2 ? 1.25 : .85), a4); K.mul(REST_LQ, b, a4, 0, q, b); } }
/** Low ready, aimed, and where the grip sits from the right shoulder: [forward, up, right] metres */
const LONG = { aim: [.27, -.045, -.05], low: [.20, -.30, -.04], drop: -.55, turn: -.5 };
const POSE = { pistol: { aim: [.50, .02, -.15], low: [.27, -.40, .02], drop: -1.05 }, rifle: LONG, shotgun: LONG, launcher: { aim: [.22, .03, -.02], low: [.20, -.28, -.02], drop: -.45, turn: -.4 }, heavy: { aim: [.17, -.27, -.03], low: [.18, -.42, .02], drop: -.25, turn: -.25 }, hose: { aim: [.17, -.30, -.17], low: [.17, -.42, -.12], drop: -.35 }, throw: { aim: [.12, .16, .12], low: [.20, -.42, .06], drop: -.3 }, blade: { aim: [.38, -.12, .02], low: [.16, -.46, .1], drop: .5 } };
const SPINE = [I.spine1, I.spine2, I.spine3], TOP = [I.neck, I.head];
/** s: { w (weapon), aim 0..1, yaw, pitch (line of sight against the body), kick, reload -1 or 0..1, swing -1 or 0..1, armL, armR (0 = fine .. 1 = useless) } */
export function hold(pose, s) {
  const w = s.w, cls = w.stance || w.cls /* a machine gun with a stock is shouldered like a rifle */, P = POSE[cls], q = pose.q, a = smooth(s.aim), kR = 1 - clamp((s.armR || 0) * 1.4 - .4, 0, 1), kL = 1 - clamp((s.armL || 0) * 1.4 - .4, 0, 1), y0 = clamp(s.yaw, -1.5, 1.5) * a, long = cls === 'rifle' || cls === 'shotgun' || cls === 'launcher';
  // the chest turns with the weapon: a third in each part of the spine, left shoulder forward for long guns
  const tw = y0 * .8 + (long ? .32 * a : 0) + (w.cls === 'blade' && s.swing >= 0 ? -.7 + 1.5 * smooth(s.swing * 1.6) : 0), bend = -s.pitch * a * .45;
  for (const b of SPINE) { K.axis(0, 1, 0, -tw / 3, a4); K.mul(q, b * 4, a4, 0, q, b * 4); K.axis(1, 0, 0, bend / 3 + (long ? .03 * a : 0), a4); K.mul(q, b * 4, a4, 0, q, b * 4); }
  for (const b of TOP) { K.axis(0, 1, 0, (tw - y0) / 2, a4); K.mul(q, b * 4, a4, 0, q, b * 4); K.axis(1, 0, 0, -(s.pitch * a * .5) / 2, a4); K.mul(q, b * 4, a4, 0, q, b * 4); if (b === I.head && long) { K.axis(0, 0, 1, .12 * a, a4); K.mul(q, b * 4, a4, 0, q, b * 4); } }
  K.fk(q, pose.p, gq, gp);
  const S = I.upperarmR * 3, sw = s.swing; let yaw = y0 + (1 - a) * (P.turn || 0), el = s.pitch * a + (1 - a) * (P.drop || 0) + s.kick * (long ? .05 : .16), f = P.low[0] + (P.aim[0] - P.low[0]) * a - s.kick * (long ? .035 : .05), u = P.low[1] + (P.aim[1] - P.low[1]) * a, r = P.low[2] + (P.aim[2] - P.low[2]) * a;
  if (sw >= 0 && w.cls === 'throw') { const k = sw < .45 ? smooth(sw / .45) : 1 - smooth((sw - .45) / .2), g = sw >= .45 ? smooth((sw - .45) / .18) * (1 - smooth((sw - .75) / .25)) : 0; f += -.38 * k + .34 * g; u += .34 * k + .24 * g + (1 - a) * .3 * k; r += .1 * k; el += 1.1 * k - .5 * g; }
  if (sw >= 0 && w.cls === 'blade') { const k = sw < .3 ? smooth(sw / .3) : 1 - smooth((sw - .3) / .22), g = sw >= .3 ? 1 - smooth((sw - .6) / .4) : 0, c = smooth((sw - .3) / .25); f += -.2 * k + .16 * g; u += .52 * k - .16 * g; r += .16 * k - .4 * g * c; el += 1.5 * k - .5 * g; yaw += .7 * k - .9 * g * c; }
  const rl = s.reload, rk = rl >= 0 ? smooth(rl * 7) * (1 - smooth((rl - .86) / .14)) : 0; el += rk * (w.cls === 'pistol' ? .35 : .22) * a; yaw -= rk * .25; u -= rk * .05;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), ce = Math.cos(el), se = Math.sin(el), fx = cy * ce, fy = se, fz = sy * ce, rx = -sy, rz = cy, ux = -cy * se, uy = ce, uz = -sy * se, cb = Math.cos(y0), sb = Math.sin(y0);
  const gx = gp[S] + cb * f - sb * r, gy = gp[S + 1] + u + Math.sin(s.pitch) * a * f, gz = gp[S + 2] + sb * f + cb * r; // grip point; the weapon stands with +x forward, +y up, +z right of it
  basis(ux, uy, uz, fx, fy, fz, -rx, 0, -rz, hq); t[0] = gx - fx * KNUCKLE + rx * PALM; t[1] = gy - fy * KNUCKLE; t[2] = gz - fz * KNUCKLE + rz * PALM; arm(q, 1, t, hq, kR); curl(q, 'R', w.cls === 'throw' && sw > .5 ? .35 : 1.15, true);
  if (w.fore && kL > .02) {
    let X = w.fore[0], Y = w.fore[1], Z = w.fore[2]; const tilt = long || w.cls === 'heavy' || w.cls === 'hose';
    if (rk > 0) { const mx = w.cls === 'pistol' ? 0 : .12, go = Math.sin(clamp((rl - .25) / .4, 0, 1) * Math.PI); X += (mx - X) * rk; Y += (-.1 - .22 * go - Y) * rk; Z -= .05 * go; }
    // left hand: under the fore-end with the palm up, or round the other hand on a pistol
    const px = tilt ? ux : rx, py = tilt ? uy : 0, pz = tilt ? uz : rz, hx = fy * pz - fz * py, hy = fz * px - fx * pz, hz = fx * py - fy * px;
    basis(hx, hy, hz, fx, fy, fz, px, py, pz, hq); t[0] = gx + fx * (X - KNUCKLE) + ux * Y + rx * Z - px * PALM; t[1] = gy + fy * (X - KNUCKLE) + uy * Y - py * PALM; t[2] = gz + fz * (X - KNUCKLE) + uz * Y + rz * Z - pz * PALM; arm(q, 0, t, hq, kL); curl(q, 'L', .95, false);
  }
  return pose;
}
/** Hanging from or climbing a rope. h: { k weight, d: direction of the rope in the body's frame, up: true = hand over hand, t: seconds } */
export function hang(pose, h) {
  const q = pose.q, k = smooth(h.k), [dx, dy, dz] = h.d, ph = h.t * 5.2; for (const [s, o] of [['L', 0], ['R', Math.PI]]) { const w = h.up ? Math.sin(ph + o) : .35 * Math.sin(h.t * 3 + o), T = I['thigh' + s] * 4, N = I['shin' + s] * 4; K.axis(1, 0, 0, -(.62 + .38 * w) * k, a4); K.mul(q, T, a4, 0, q, T); K.axis(1, 0, 0, (.95 + .3 * w) * k, a4); K.mul(q, N, a4, 0, q, N); }
  K.fk(q, pose.p, gq, gp); const cx = (gp[I.upperarmR * 3] + gp[I.upperarmL * 3]) / 2 + .1, cy = (gp[I.upperarmR * 3 + 1] + gp[I.upperarmL * 3 + 1]) / 2, cz = (gp[I.upperarmR * 3 + 2] + gp[I.upperarmL * 3 + 2]) / 2; let fx = 1 - dx * dx, fy = -dx * dy, fz = -dx * dz; const l = Math.hypot(fx, fy, fz); if (l < .2) { fx = 0; fy = 1; fz = 0; } else { fx /= l; fy /= l; fz /= l; }
  for (const R of [1, 0]) { const r = .40 + (h.up ? .13 * Math.sin(ph + (R ? 0 : Math.PI)) : R ? .1 : -.04), g = R ? 1 : -1, x0 = dx * g, x1 = dy * g, x2 = dz * g, z0 = x1 * fz - x2 * fy, z1 = x2 * fx - x0 * fz, z2 = x0 * fy - x1 * fx; basis(x0, x1, x2, fx, fy, fz, z0, z1, z2, hq); t[0] = cx + dx * r - fx * KNUCKLE - z0 * PALM; t[1] = cy + dy * r - fy * KNUCKLE - z1 * PALM; t[2] = cz + dz * r - fz * KNUCKLE - z2 * PALM; arm(q, R, t, hq, k); curl(q, R ? 'R' : 'L', 1.35, false); }
  return pose;
}
/** Weapon frame from the right hand of a person: p, x (barrel), y (up), z. For drawing and for the muzzle. */
export function frame(person, o) { person.boneAt(I.handR, o.p, h4); K.rot(h4, 0, 0, 1, 0, o.x); K.rot(h4, 0, 1, 0, 0, o.y); K.rot(h4, 0, 0, 0, -1, o.z); const s = person.sc || 1; for (let i = 0; i < 3; i++) o.p[i] += (o.x[i] * KNUCKLE - o.z[i] * PALM) * s; return o; }
export const newFrame = () => ({ p: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
