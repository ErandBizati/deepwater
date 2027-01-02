// Compact motion clips (written by tools/motion-import.mjs, or made in code): loading and sampling, no allocation per sample.
import { NB, REST_LQ } from './rig.js'; import { nlerp, rot, wrap } from './quat.js';
/** A pose: q local rotations (NB * 4), p hips relative to the root on the ground, root = [x, z, yaw] path since the clip's start, contact bits 1 heel L, 2 toe L, 4 heel R, 8 toe R. */
export const pose = () => ({ q: Float64Array.from(REST_LQ), p: [0, .965, 0], root: [0, 0, 0], contact: 0 });
export class Clip {
  constructor(d, bones, data) { Object.assign(this, d); this.bones = bones; this.data = data; this.seconds = this.n / this.fps; }
  /** t in seconds (loops wrap, others hold their ends). Bones the recording lacks are left as they are in o. */
  sample(t, o) {
    const n = this.n, B = this.bones, nb = B.length, D = this.data, x0 = t * this.fps; let x = this.loop ? ((x0 % n) + n) % n : Math.min(n - 1, Math.max(0, x0)); let f = Math.floor(x); if (f >= n) f = n - 1; const u = x - f, g = f + 1 < n ? f + 1 : this.loop ? 0 : f, A = this.at + f * nb * 4, C = this.at + g * nb * 4;
    for (let k = 0; k < nb; k++) nlerp(D, A + k * 4, D, C + k * 4, u, o.q, B[k] * 4);
    const H = this.hips, R = this.root; for (let k = 0; k < 3; k++) o.p[k] = H[f * 3 + k] * (1 - u) + H[g * 3 + k] * u; o.contact = this.contact[u < .5 ? f : g];
    if (this.loop) { o.root[0] = this.vel[0] * t; o.root[1] = this.vel[1] * t; o.root[2] = 0; } else { o.root[0] = R[f * 3] * (1 - u) + R[g * 3] * u; o.root[1] = R[f * 3 + 1] * (1 - u) + R[g * 3 + 1] * u; o.root[2] = R[f * 3 + 2] + wrap(R[g * 3 + 2] - R[f * 3 + 2]) * u; } return o;
  }
}
/** Loads a pack: Map name -> Clip. */
export async function loadPack(base = new URL('../../../assets/motion/base', import.meta.url).href) { const [j, b] = await Promise.all([fetch(base + '.json').then(r => { if (!r.ok) throw Error('motion pack ' + r.status); return r.json(); }), fetch(base + '.bin').then(r => { if (!r.ok) throw Error('motion pack ' + r.status); return r.arrayBuffer(); })]); return unpack(j, b); }
export function unpack(j, buffer) { const D = new Int16Array(buffer), m = new Map(); for (const c of j.clips) m.set(c.name, new Clip(c, j.bones, D)); return m; }
void rot; void NB;
