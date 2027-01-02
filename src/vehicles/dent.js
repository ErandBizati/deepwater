// Permanent deformation of one vehicle: a small 3D lattice of offsets round the body. Collision spheres and the drawn mesh read the same lattice, so what you see is what is hit.
export const NX = 14, NY = 6, NZ = 8, N = NX * NY * NZ;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export class Lattice {
  constructor(s) { const e = .12; this.s = s; this.o = [-s.L / 2 - e, -e, -s.W / 2 - e]; this.size = [s.L + 2 * e, s.H + 2 * e, s.W + 2 * e]; this.c = [this.size[0] / (NX - 1), this.size[1] / (NY - 1), this.size[2] / (NZ - 1)]; this.d = null; this.bk = null; /* how far the lids are folded up, per end and row */ this.cap = null; /* tops of the columns once something heavy pressed them, crush.js */ this.version = 0; this.total = 0; }
  limit(q) { const w = q.what; return w === 'front' ? .62 : w === 'rear' ? .55 : w === 'roof' ? .34 : .3; }
  crushed(q) { return this.d ? Math.hypot(q.x - q.x0, q.y - q.y0, q.z - q.z0) : 0; }
  at(x, y, z, o) {
    const d = this.d; o[0] = o[1] = o[2] = 0; if (!d) return o; const c = this.c, O = this.o, u = clamp((x - O[0]) / c[0], 0, NX - 1.001), v = clamp((y - O[1]) / c[1], 0, NY - 1.001), w = clamp((z - O[2]) / c[2], 0, NZ - 1.001), i = u | 0, j = v | 0, k = w | 0, a = u - i, b = v - j, e = w - k;
    for (let q = 0; q < 8; q++) { const t = (q & 1 ? a : 1 - a) * (q & 2 ? b : 1 - b) * (q & 4 ? e : 1 - e), n = 4 * (i + (q & 1) + NX * (j + (q >> 1 & 1) + NY * (k + (q >> 2)))); o[0] += d[n] * t; o[1] += d[n + 1] * t; o[2] += d[n + 2] * t; } return o;
  }
  /** Moves the metal near a local point along n by depth metres. 4th channel: how much it was worked (0..1): crinkles, lost paint. */
  push(x, y, z, nx, ny, nz, depth, r, wear = 1) {
    if (!(depth > 0) || !isFinite(x + y + z + nx + ny + nz)) return; const d = this.d ||= new Float32Array(N * 4), c = this.c, O = this.o; r = Math.max(r, c[0] * 1.05, c[2] * 1.05); this.version++; this.total += depth;
    for (let k = 0, q = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++, q += 4) {
      const X = O[0] + i * c[0] - x, Y = O[1] + j * c[1] - y, Z = O[2] + k * c[2] - z, dn = Math.max(0, X * nx + Y * ny + Z * nz) * .62, l = Math.hypot(X - nx * dn, (Y - ny * dn) * .8, Z - nz * dn); if (l >= r * 1.7) continue; // deeper along the blow than across it
      const t = 1 - l / (r * 1.7), h = ((i * 73 + j * 179 + k * 283) % 97) / 97, f = t * t * (3 - 2 * t) * depth * (.78 + .44 * h); d[q] += nx * f; d[q + 1] += ny * f + (Math.abs(nx) > .5 && Y > 0 ? f * .16 : 0); d[q + 2] += nz * f; d[q + 3] = Math.min(1, d[q + 3] + f * 3.4 * wear);
      const L = Math.hypot(d[q], d[q + 1], d[q + 2]), m = Math.max(Math.abs(nx) > .6 ? .7 : .36, this.cap ? 1.2 : 0); if (L > m) { const s = m / L; d[q] *= s; d[q + 1] *= s; d[q + 2] *= s; } }
    if (Math.abs(nx) > .6 && this.s.cls === 'car') this.fold(nx < 0 ? 1 : 0);
  }
  /** A nose or tail pushed in has to go somewhere: the sheet above it folds up into a ridge, the wings beside it bulge. end 1 = front. */
  fold(end) {
    const d = this.d, B = this.bk ||= new Float32Array(NZ * 2), I = end ? [NX - 1, NX - 2, NX - 3, NX - 4, NX - 6] : [0, 1, 2, 3, 5], W = end ? [.1, .5, 1, .42] : [.1, .8, .7, .2]; for (let k = 0; k < NZ; k++) { const n = (i, j) => 4 * (i + NX * (j + NY * k)), near = Math.max(Math.abs(d[n(I[0], 2)]), Math.abs(d[n(I[1], 3)])), far = Math.abs(d[n(I[4], 3)]), want = Math.min(end ? .30 : .17, Math.max(0, near - far - .05) * .72) * (1 - .22 * ((k * 53 + end * 31) % 7) / 7), add = want - B[end * NZ + k]; if (add < .004) continue; B[end * NZ + k] = want; const side = k === 0 ? -1 : k === NZ - 1 ? 1 : 0; for (let q = 0; q < 4; q++) for (let j = 2; j < NY; j++) { const o = n(I[q], j); d[o + 1] += add * W[q] * (j > 2 ? 1 : .3); if (side && j < 4) d[o + 2] += side * add * W[q] * .45; d[o + 3] = Math.min(1, d[o + 3] + add * W[q] * 2); } }
  }
  clear() { this.d = this.cap = this.bk = null; this.version++; this.total = 0; }
}
