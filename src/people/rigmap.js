// Between the solver's 14 bodies (skeleton.js frames: identity = standing with the arms hanging) and the standard skeleton (motion/rig.js). No three, no allocation per call.
import { NB, INDEX as I, PARENT, REST_Q, REST_LQ, ARM_ANGLE } from './motion/rig.js';
import { mul, mulInv, mulBy, rot, rotInv, nlerp } from './motion/quat.js';
import { NB as OB, B, BQ } from './skeleton.js';
export const BODIES = 14, HIPS_UP = .035; // the standard hips joint sits this much above the solver's pelvis frame
/** rig bone that stands for each body (ragdoll.js BODY order) */
export const BONE_OF = [I.hips, I.spine1, I.spine3, I.head, I.upperarmL, I.forearmL, I.upperarmR, I.forearmR, I.thighL, I.shinL, I.footL, I.thighR, I.shinR, I.footR];
/** body that carries each rig bone */
export const BODY_OF = new Int8Array(NB).fill(-1); BONE_OF.forEach((b, i) => { BODY_OF[b] = i; }); BODY_OF[I.spine2] = 2; BODY_OF[I.neck] = 3; for (let b = 1; b < NB; b++) if (BODY_OF[b] < 0) BODY_OF[b] = BODY_OF[PARENT[b]];
// old 16-bone index -> rig bone, and the constant turn from the solver's frame of that bone to the rig's
const O2R = []; O2R[B.pelvis] = I.hips; O2R[B.belly] = I.spine1; O2R[B.chest] = I.spine3; O2R[B.head] = I.head; for (const s of ['L', 'R']) { O2R[B['uarm' + s]] = I['upperarm' + s]; O2R[B['farm' + s]] = I['forearm' + s]; O2R[B['hand' + s]] = I['hand' + s]; O2R[B['thigh' + s]] = I['thigh' + s]; O2R[B['shin' + s]] = I['shin' + s]; O2R[B['foot' + s]] = I['foot' + s]; }
const OP = [-1, 0, 1, 2, 2, 4, 5, 2, 7, 8, 0, 10, 11, 0, 13, 14], C = new Float64Array(OB * 4), A = new Float64Array(4);
for (let o = 0; o < OB; o++) { const arm = o >= 4 && o <= 9, a = arm ? (o < 7 ? 1 : -1) * ARM_ANGLE : 0; A[0] = Math.sin(a / 2); A[1] = A[2] = 0; A[3] = Math.cos(a / 2); mulInv(A, 0, REST_Q, O2R[o] * 4, C, o * 4); }
const CARRIES = new Uint8Array(NB); // bones the ragdoll does not drive but on which a driven one hangs
const G = new Float64Array(NB * 4), H = new Float64Array(OB * 4), v = [0, 0, 0], Y = new Float64Array(4), O3 = [0, 0, 0];
const DRIVEN = new Uint8Array(NB); for (const b of O2R) DRIVEN[b] = 1; for (const n of ['spine2', 'neck']) DRIVEN[I[n]] = 1; DRIVEN[I.handL] = DRIVEN[I.handR] = 0; for (let b = NB - 1; b > 0; b--) if ((DRIVEN[b] || CARRIES[b]) && !DRIVEN[PARENT[b]]) CARRIES[PARENT[b]] = 1;
/** World turns oq (16 bones) and joint positions op of the solver -> pose { q, p } of somebody drawn at pos with heading yaw and scale sc. Hands, fingers, face and toes keep the local turns already in pose.q. */
export function toRig(oq, op, pos, yaw, sc, pose) {
  const q = pose.q; for (let o = 0; o < OB; o++) if (DRIVEN[O2R[o]]) mul(oq, o * 4, C, o * 4, G, O2R[o] * 4); nlerp(G, I.spine1 * 4, G, I.spine3 * 4, .5, G, I.spine2 * 4);
  // the neck shares the turn between chest and head: from its own rest turn on both
  mulInv(REST_Q, I.spine3 * 4, REST_Q, I.neck * 4, H, 0); mul(G, I.spine3 * 4, H, 0, H, 4); mulInv(REST_Q, I.head * 4, REST_Q, I.neck * 4, H, 0); mul(G, I.head * 4, H, 0, H, 8); nlerp(H, 4, H, 8, .5, G, I.neck * 4);
  Y[0] = Y[2] = 0; Y[1] = Math.sin(-yaw / 2); Y[3] = Math.cos(yaw / 2);
  for (let b = 0; b < NB; b++) { const a = PARENT[b]; if (a < 0) { mulInv(Y, 0, G, 0, q, 0); continue; } if (DRIVEN[b]) mulInv(G, a * 4, G, b * 4, q, b * 4); else if (CARRIES[b]) mul(G, a * 4, q, b * 4, G, b * 4); }
  rot(oq, 0, 0, HIPS_UP * sc, 0, v); rotInv(Y, 0, op[0] + v[0] - pos[0], op[1] + v[1] - pos[1], op[2] + v[2] - pos[2], v); pose.p[0] = v[0] / sc; pose.p[1] = v[1] / sc; pose.p[2] = v[2] / sc; return pose;
}
/** Rig pose -> local turns P (16 bones) and pelvis position root of the solver's figure, in the model frame. */
export function fromRig(q, p, P, root) {
  for (let i = 0; i < 4; i++) G[i] = q[i]; for (let b = 1; b < NB; b++) mul(G, PARENT[b] * 4, q, b * 4, G, b * 4); for (let o = 0; o < OB; o++) mulBy(G, O2R[o] * 4, C, o * 4, H, o * 4);
  for (let i = 0; i < 4; i++) P[i] = H[i]; for (let o = 1; o < OB; o++) mulInv(H, OP[o] * 4, H, o * 4, P, o * 4); rot(H, 0, 0, HIPS_UP, 0, v); root[0] = p[0] - v[0]; root[1] = p[1] - v[1]; root[2] = p[2] - v[2]; return P;
}
/** Rest pose with loosely curled fingers. */
export const RELAX = Float64Array.from(REST_LQ); for (const s of ['L', 'R']) for (const f of ['index', 'middle', 'ring', 'pinky']) for (let k = 1; k < 4; k++) { const b = I[f + k + s], a = [.35, .45, .25][k - 1] * (f === 'index' ? .7 : f === 'pinky' ? 1.15 : 1), t = Float64Array.of(Math.sin(a / 2), 0, 0, Math.cos(a / 2)); mul(RELAX, b * 4, t, 0, RELAX, b * 4); }
const oq = new Float64Array(OB * 4), T8 = new Float64Array(8);
/** A built-in clip pose (P, root of clips.js) as a rig pose; fingers and the rest relaxed. */
export function clipToRig(P, root, pose) { for (let i = 0; i < 4; i++) oq[i] = P[i]; for (let o = 1; o < OB; o++) mul(oq, OP[o] * 4, P, o * 4, oq, o * 4); pose.q.set(RELAX); for (const o of HANDS) { mul(oq, o * 4, C, o * 4, T8, 0); mul(oq, (o - 1) * 4, C, (o - 1) * 4, T8, 4); mulInv(T8, 4, T8, 0, pose.q, O2R[o] * 4); } return toRig(oq, root, O3, 0, 1, pose); }
const HANDS = [B.handL, B.handR], op = new Float64Array(OB * 3);
/** A pose row of the crowd (clips.js row(): turns since the modelling pose and places of the joints, 8 numbers a bone) as a rig pose. */
export function rowToRig(T, at, pose) {
  for (let o = 0; o < OB; o++) { const i = at + o * 8; mulBy(T, i, BQ, o * 4, oq, o * 4); op[o * 3] = T[i + 4]; op[o * 3 + 1] = T[i + 5]; op[o * 3 + 2] = T[i + 6]; }
  pose.q.set(RELAX); for (const o of HANDS) { mul(oq, o * 4, C, o * 4, T8, 0); mul(oq, (o - 1) * 4, C, (o - 1) * 4, T8, 4); mulInv(T8, 4, T8, 0, pose.q, O2R[o] * 4); } return toRig(oq, op, O3, 0, 1, pose);
}
