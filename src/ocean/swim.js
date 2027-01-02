// People in the water move it: rings from every stroke of the hands, a bow wave and two arms of wake with those who swim, a short trail of froth. Everything goes into
// the ripple field that is there anyway (ripples.js), never more than CAP people a frame: two hundred cost as much as one ship's wake.
// A ring needs a push that is short and as wide as the ring is to be long (about 1.2 m): a push at the pace of thrashing arms makes ripples of 10 cm, which the field cannot hold.
// On average nobody may press the water down: the sea of the simulation (heightAt), on which people float, does not know these ripples.
import { CLIP as C } from '../people/clips.js';
const CAP = 120, SWIM = 11, MANNER = []; // per clip: strength of a stroke (m/s2), strokes in one round, seconds of a round, both hands at once, froth
for (const [k, ...m] of [['tread', 17, 2, 1.5, 0, 0], ['thrash', 25, 1, 1.05, 1, .5], ['breast', 24, 1, 1.9, 1, .1], ['crawl', 36, 2, 1.7, 0, .3], ['onback', 12, 1, 2, 1, 0], ['hold', 9, 1, 2, 1, 0]]) if (C[k] !== undefined) MANNER[C[k]] = m;
const PLAIN = [17, 2, 1.5, 0, 0], PUSH = .18, LIFT = 17;
export class Swimmers {
  constructor(ocean) { this.o = ocean; this.at = 0; this.n = 0; this.ms = 0; }
  /** One body in the water. vx, vz: how it goes over the water; ux, uz: where it looks; ph: 0..1 of its stroke. */
  one(x, z, vx, vz, ux, uz, ph, M, k = 1) {
    const R = this.o.ripples, W = R.win2, d = Math.max(Math.abs(x - W.x), Math.abs(z - W.y)); if (d >= 60) return; const v = Math.min(1.6, Math.hypot(vx, vz)), g = k * Math.min(1, (60 - d) / 12), go = v > .25; if (go) { ux = vx / v; uz = vz / v; const l = Math.hypot(ux, uz); ux /= l; uz /= l; }
    const n = Math.floor(ph * M[1]), P = M[2] / M[1], t = (ph * M[1] - n) * P, b = t < PUSH ? Math.sin(Math.PI * t / PUSH) : t < 2 * PUSH ? -Math.sin(Math.PI * (t - PUSH) / PUSH) : 0; // down, and back up as much
    if (b) { const f = go ? .45 : .15; for (let s = -1; s < 2; s += 2) if (M[3] || (n & 1 ? s > 0 : s < 0)) R.add(x + ux * f - uz * s * .45, z + uz * f + ux * s * .45, .35, .35, 1, 0, M[0] * b * g, 1, 0, 0, 1, 1); }
    if (go) { const a = LIFT * v * v * g; R.add(x + ux * .7, z + uz * .7, .3, .42, ux, uz, a, 1, 0, 0, 1, 1); R.add(x - ux * .7, z - uz * .7, .45, .36, ux, uz, -a * .6, 1, 0, 0, 1, 1); }
    if (d < 45 && (go || M[4])) { const w = go ? (.05 + .16 * M[4]) * v + .06 * v : M[4] * .05, q = go ? .8 : 0; R.add(x - ux * q, z - uz * q, .5, .34, ux, uz, 0, 1, w, w * .6, 1); }
    this.n++;
  }
  update(G, dt) {
    if (!(dt > 0)) return; const t0 = performance.now(), A = G.people?.crowd, W = this.o.ripples.win2, P = G.people?.persons; this.n = 0; this.f = (this.f | 0) + 1; if (!A?.st) return;
    // how many are near enough, then all of them, or a part in turn that counts for the rest
    let m = 0; const L = this.list || (this.list = new Int32Array(2048)); for (let i = 0; i < A.top; i++) if (A.st[i] === SWIM && Math.abs(A.x[i] - W.x) < 60 && Math.abs(A.z[i] - W.y) < 60 && Math.abs(A.oy[i]) < .4) L[m++] = i;
    const k = Math.min(1.6, m / CAP), few = .28 + .52 * Math.exp(-m / 30); /* in a crowd the waves of all add up */ if (m) for (let c = 0, e = Math.min(m, CAP); c < e; c++) { const i = L[m > CAP ? this.at = (this.at + 1) % m : c], p = A.ph[i]; this.one(A.x[i], A.z[i], A.vx[i] - A.qx[i], A.vz[i] - A.qz[i], Math.cos(A.yaw?.[i] || 0), Math.sin(A.yaw?.[i] || 0), p - Math.floor(p), MANNER[A.cl[i]] || PLAIN, Math.max(1, k) * few); }
    if (P) for (const p of P) if (p.state === 'swim' && !p.gone && p.pos) { const v = p.vel || p.rel; this.one(p.pos[0], p.pos[2], v?.[0] || 0, v?.[2] || 0, Math.cos(p.yaw || 0), Math.sin(p.yaw || 0), (this.o.time * .8 + (p.id || 0) * .37) % 1, PLAIN); }
    this.ms += (performance.now() - t0 - this.ms) * .05;
  }
}
