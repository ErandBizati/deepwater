// Rig pose -> what the avatar shader reads: per bone the turn since the rest pose and the shift that goes with it. Also the baked clips of everybody who is not posed one by one. No renderer needed.
import { NB, INDEX as I, PARENT, REST_P, REST_Q, REST_LQ, OFFSET } from '../motion/rig.js';
import * as K from '../clips.js';
import { NB as OB } from '../skeleton.js';
import { clipToRig } from '../rigmap.js';
import { fk, mul, mulInv, mulBy, nlerp, rot } from '../motion/quat.js';
export const SOFT = 24, NX = NB + SOFT, ROW = NX * 8, BEND = NB, STAFF_SLOT = NX - 1; // floats of one row; the two spare texels after the bones carry how far elbows, knees and back are bent
const TWIST = [I.upperarmL, I.upperarmR, I.thighL, I.thighR], FTW = [[I.handL, I.forearmTwistL], [I.handR, I.forearmTwistR]], sq = new Float64Array(4), g3 = [0, 0, 0], H8 = new Float64Array(8);
const DEEP = []; for (let b = 0; b < NB; b++) if (/^(thumb|index|middle|ring|pinky)/.test(Object.keys(I).find(n => I[n] === b))) DEEP.push(b); const FINGER = new Uint8Array(NB); for (const b of DEEP) FINGER[b] = 1;
/** Angle of the pose about the bone's own axis, relative to rest. */
export const twist = (q, i) => { const rx = -REST_LQ[i], ry = -REST_LQ[i + 1], rz = -REST_LQ[i + 2], rw = REST_LQ[i + 3], x = q[i], y = q[i + 1], z = q[i + 2], w = q[i + 3], dy = rw * y - rx * z + ry * w + rz * x, dw = rw * w - rx * x - ry * y - rz * z; let a = 2 * Math.atan2(dy, dw); if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI; return a; };
/** The forearm's own turn follows the hand. */
export function forearms(q) { for (const [h, f] of FTW) { const a = twist(q, h * 4) * .5, i = f * 4; sq[0] = 0; sq[1] = Math.sin(a * .65); sq[2] = 0; sq[3] = Math.cos(a * .65); mul(REST_LQ, i, sq, 0, q, i); } }
export { fk };
/** One bone: turn relative to rest and shift, into d at o. */
export function skin(i, qx, qy, qz, qw, B, d, o) {
  const i4 = i * 4, i3 = i * 3, rx = -REST_Q[i4], ry = -REST_Q[i4 + 1], rz = -REST_Q[i4 + 2], rw = REST_Q[i4 + 3], x = qw * rx + qx * rw + qy * rz - qz * ry, y = qw * ry - qx * rz + qy * rw + qz * rx, z = qw * rz + qx * ry - qy * rx + qz * rw, w = qw * rw - qx * rx - qy * ry - qz * rz, px = REST_P[i3], py = REST_P[i3 + 1], pz = REST_P[i3 + 2], tx = 2 * (y * pz - z * py), ty = 2 * (z * px - x * pz), tz = 2 * (x * py - y * px);
  d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = w; d[o + 4] = B[i3] - (px + w * tx + y * tz - z * ty); d[o + 5] = B[i3 + 1] - (py + w * ty + z * tx - x * tz); d[o + 6] = B[i3 + 2] - (pz + w * tz + x * ty - y * tx);
}
const bent = (Q, i) => { const k = i * 4, a = Q[k] * REST_LQ[k] + Q[k + 1] * REST_LQ[k + 1] + Q[k + 2] * REST_LQ[k + 2] + Q[k + 3] * REST_LQ[k + 3]; return Math.min(1, Math.acos(Math.min(1, Math.abs(a))) * 2 / 1.9); };
/** Local pose Q with its model frame turns bq and places bp -> one row at o. coarse: fingers go with the hand (far away). */
export function write(Q, bq, bp, d, o, auto = true, coarse = false) {
  for (let i = 0; i < NB; i++) { const k = i * 4; if (coarse && FINGER[i]) { const h = i < I.clavicleR ? I.handL : I.handR, a = o + h * 8, b = o + i * 8; for (let e = 0; e < 7; e++) d[b + e] = d[a + e]; continue; } skin(i, bq[k], bq[k + 1], bq[k + 2], bq[k + 3], bp, d, o + i * 8); }
  if (auto) for (const u of TWIST) { const a = -twist(Q, u * 4) * .3; sq[0] = 0; sq[1] = Math.sin(a); sq[2] = 0; sq[3] = Math.cos(a); mul(bq, u * 4, sq, 0, sq, 0); skin(u, sq[0], sq[1], sq[2], sq[3], bp, d, o + u * 8); }
  const b = o + BEND * 8; d[b] = bent(Q, I.forearmL); d[b + 1] = bent(Q, I.forearmR); d[b + 2] = bent(Q, I.shinL); d[b + 3] = bent(Q, I.shinR); d[b + 4] = Math.min(1, (bent(Q, I.spine1) + bent(Q, I.spine2) + bent(Q, I.spine3)) * 1.6); d[b + 5] = d[b + 6] = d[b + 7] = 0;
}
/** Fingers of one hand closed round something, 0..1. */
const CURL = ['L', 'R'].map(s => ['index', 'middle', 'ring', 'pinky'].flatMap(n => [[I[n + 1 + s], .55], [I[n + 2 + s], .72], [I[n + 3 + s], .45]]).concat([[I['thumb2' + s], .22], [I['thumb3' + s], .25]]));
export function curl(Q, hand, k) { if (!(k > .01)) return; for (const [i, a] of CURL[hand]) { sq[0] = Math.sin(a * k); sq[1] = sq[2] = 0; sq[3] = Math.cos(a * k); mul(REST_LQ, i * 4, sq, 0, H8, 0); nlerp(Q, i * 4, H8, 0, Math.min(1, k * 3), Q, i * 4); } }
/** Head turned by yaw (about y) and pitch, the neck takes part of it. The turn is given in the axes of the rest pose. */
export function look(Q, yaw, pitch) { if (yaw === 0 && pitch === 0) return; for (const [b, k] of [[I.neck, .4], [I.head, .6]]) { const y = yaw * k * .5, z = pitch * k * .5, sy = Math.sin(y), cy = Math.cos(y), sz = Math.sin(z), cz = Math.cos(z); sq[0] = sy * sz; sq[1] = sy * cz; sq[2] = cy * sz; sq[3] = cy * cz; mulInv(REST_Q, b * 4, sq, 0, H8, 0); mul(H8, 0, REST_Q, b * 4, H8, 0); mul(Q, b * 4, H8, 0, Q, b * 4); } }

// ---------------------------------------------------------------------------------------------------- baked clips
/** T: the table for the shader (turn since rest; PLACE of the joint, so that two rows mix without tearing limbs off), q and p: the same rows as local rig poses. Rows as in clips.js: clip * (FRAMES + 1) + frame. */
export const BUILDS = K.RIG_BUILDS || 1, SPAN = K.CLIPS.length * (K.FRAMES + 1); // the clips once for each width of body, so that no arm hangs inside a coat
export const clips = { T: null, q: null, p: null, rows: SPAN * BUILDS, ready: false };
/** Generator: a few clips at a time. */
export function* bakeClips() {
  if (clips.ready) return; const n = clips.rows, T = new Float32Array(n * ROW), Lq = new Float32Array(n * NB * 4), Lp = new Float32Array(n * 3), P = new Float64Array(OB * 4), r = [0, 0, 0], pose = { q: new Float64Array(NB * 4), p: [0, 0, 0] }, bq = new Float64Array(NB * 4), bp = new Float64Array(NB * 3);
  for (let w = 0; w < BUILDS; w++) for (let c = 0; c < K.CLIPS.length; c++) { for (let f = 0; f <= K.FRAMES; f++) { const t = K.LOOP[c] ? (f % K.FRAMES) / K.FRAMES : f / K.FRAMES, k = w * SPAN + c * (K.FRAMES + 1) + f; if (!K.rigSample?.(c, t, pose, w)) { K.sample(c, t, P, r); clipToRig(P, r, pose); } forearms(pose.q); if (f) for (let b = 0; b < NB; b++) { const i = b * 4, a = (k - 1) * NB * 4 + i; let s = 0; for (let e = 0; e < 4; e++) s += Lq[a + e] * pose.q[i + e]; if (s < 0) for (let e = 0; e < 4; e++) pose.q[i + e] *= -1; } Lq.set(pose.q, k * NB * 4); Lp.set(pose.p, k * 3); fk(pose.q, pose.p, bq, bp); const o = k * ROW; write(pose.q, bq, bp, T, o); staff(bq, bp, T, o + STAFF_SLOT * 8); for (let b = 0; b < NB; b++) for (let e = 0; e < 3; e++) T[o + b * 8 + 4 + e] = bp[b * 3 + e]; } if (c % 4 === 3) yield; }
  clips.T = T; clips.q = Lq; clips.p = Lp; clips.ready = true;
}
const last = clips.rows - 1, B8 = new Float64Array(NB * 4);
function row(r, q, p) { const a = Math.min(last, r | 0), b = Math.min(last, a + 1), t = r - a, Q = clips.q, i = a * NB * 4, j = b * NB * 4; if (t < .001) for (let e = 0; e < NB * 4; e++) q[e] = Q[i + e]; else for (let k = 0; k < NB * 4; k += 4) nlerp(Q, i + k, Q, j + k, t, q, k); for (let e = 0; e < 3; e++) p[e] = clips.p[a * 3 + e] * (1 - t) + clips.p[b * 3 + e] * t; }
const p2 = [0, 0, 0];
/** Local pose of clip row ra, mixed with row rb by share m. */
export function clipPose(ra, rb, m, q, p) { row(ra, q, p); if (m > .002) { row(rb, B8, p2); for (let k = 0; k < NB * 4; k += 4) nlerp(q, k, B8, k, m, q, k); for (let e = 0; e < 3; e++) p[e] += (p2[e] - p[e]) * m; } }

// ---------------------------------------------------------------------------------------------------- the wizard's staff
const STAFF = { grip: [.0074, .9239, .5131], axis: [.9955, .0773, -.0541], below: 1.03 }, Q = new Float64Array(4), Q2 = new Float64Array(4), v = [0, 0, 0], u = [0, 0, 0];
/** It stands on the ground beside the person as long as the hand is low; raised, it points where the hand does. */
export function staff(bq, bp, d, o) {
  const h = I.handR; skin(h, bq[h * 4], bq[h * 4 + 1], bq[h * 4 + 2], bq[h * 4 + 3], bp, d, o); for (let e = 0; e < 4; e++) Q[e] = d[o + e]; rot(Q, 0, ...STAFF.grip, v); const gx = v[0] + d[o + 4], gy = v[1] + d[o + 5], gz = v[2] + d[o + 6]; rot(Q, 0, ...STAFF.axis, u); const k = .94 - .8 * Math.min(1, Math.max(0, (gy - 1.2) / .35)), ax = u[0], ay = u[1], az = u[2];
  let tx = ax * (1 - k), ty = ay * (1 - k) + k, tz = az * (1 - k); const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l; const c = ax * tx + ay * ty + az * tz; if (c > -.9999) { const w = 1 + c, x = ay * tz - az * ty, y = az * tx - ax * tz, z = ax * ty - ay * tx, n = 1 / Math.hypot(x, y, z, w); Q2[0] = x * n; Q2[1] = y * n; Q2[2] = z * n; Q2[3] = w * n; mul(Q2, 0, Q, 0, Q, 0); }
  const low = gy - STAFF.below * ty, sl = ty > .2 ? Math.min(.6, Math.max(-.10, (.012 - low) / ty)) : 0; rot(Q, 0, ...STAFF.grip, v); for (let e = 0; e < 4; e++) d[o + e] = Q[e]; d[o + 4] = gx + tx * sl - v[0]; d[o + 5] = gy + ty * sl - v[1]; d[o + 6] = gz + tz * sl - v[2];
}
