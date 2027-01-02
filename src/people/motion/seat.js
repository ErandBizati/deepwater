// Hands on the wheel or bars and feet on the pedals, for anybody in a seat of G.vehicles. No three import.
import * as K from './quat.js';
const iq = [0, 0, 0, 1], hq = new Float64Array(4), t = [0, 0, 0], ax = [0, 0, 0], anc = {};
/** A: an Animator (its working arrays are used), V: G.vehicles, v: vehicle, s: seat, q: person as drawn (rpos, rq), pose: seated pose, changed in place. */
export function seat(A, V, v, s, q, pose) {
  if (!A || !V?.anchors || !v || !s) return false; const o = V.anchors(v, s, anc), r = q.rpos, u = q.rq; iq[0] = -u[0]; iq[1] = -u[1]; iq[2] = -u[2]; iq[3] = u[3]; A.cur.q.set(pose.q); for (let i = 0; i < 3; i++) A.cur.p[i] = pose.p[i]; K.fk(A.cur.q, A.cur.p, A.gq, A.gp);
  const local = (a, x, y, z) => { K.rot(a.q, 0, x, y, z, ax); K.rot(iq, 0, a.p[0] + ax[0] - r[0], a.p[1] + ax[1] - r[1], a.p[2] + ax[2] - r[2], t); return isFinite(t[0] + t[1] + t[2]); };
  for (const f of A.feet) if (local(f.bit === 3 ? o.footL : o.footR, -.13, .085, 0)) { for (let i = 0; i < 3; i++) f.t[i] = t[i]; A.leg(f); }
  for (const R of [0, 1]) { const a = R ? o.handR : o.handL; if (local(a, 0, -.085, -.03)) { K.mul(iq, 0, a.q, 0, hq, 0); A.arm(R, t, hq, 1); } } A.hands(1.15); for (let i = 0; i < A.cur.q.length; i++) if (!isFinite(A.cur.q[i])) return false; pose.q.set(A.cur.q); return true; }
