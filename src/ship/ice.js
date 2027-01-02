// Iceberg: surface nets over a sculpted distance field. Damage carves the field itself, so holes and splits show solid ice.
import { icebergSdf, clamp } from './hull.js';
const R = 1.5; const fields = new Map();
export function iceField(bp) {
  let f = fields.get(bp.seed); if (f) return f; const nx = Math.ceil(bp.nx * bp.cell / R) + 2, ny = Math.ceil(bp.ny * bp.cell / R) + 2, nz = Math.ceil(bp.nz * bp.cell / R) + 2, o = bp.origin.map(v => v - R * .5), d = new Float32Array(nx * ny * nz), sd = icebergSdf(bp.seed);
  for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) d[q] = i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1 ? -1 : clamp(sd(o[0] + i * R, o[1] + j * R, o[2] + k * R), -4, 4); // border closed
  f = { nx, ny, nz, o, d }; fields.set(bp.seed, f); return f;
}
export const primeField = (bp, f) => fields.set(bp.seed, f); // made in the worker
// body < 0: intact. Returns {pos,nor(Int8x4),idx}
export function meshIce(...a) { const g = iceSteps(...a); let r; do r = g.next(); while (!r.done); return r.value; }
export function* iceSteps(bp, integrity, owner, body, anchor) { // the same work in small pieces: pauses after every layer
  const F = iceField(bp), { nx, ny, nz, o } = F, nxy = nx * ny; let d = F.d;
  if (body >= 0) { d = Float32Array.from(F.d); const c = bp.cell, bx = bp.nx, by = bp.ny, bz = bp.nz, bxy = bx * by, val = new Float32Array(bx * by * bz); for (let q = 0; q < val.length; q++) { if ((q & 32767) === 32767) yield; const a = anchor[q]; val[q] = owner[a] === body || !integrity[a] ? integrity[a] / 255 : 0; if (owner[a] !== body) val[q] = 0; }
    for (let k = 1; k < nz - 1; k++, yield) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const q = i + nx * (j + ny * k); if (d[q] <= -3.5) continue; const x = o[0] + i * R, y = o[1] + j * R, z = o[2] + k * R, u = clamp((x - bp.origin[0]) / c - .5, 0, bx - 1.001), v = clamp((y - bp.origin[1]) / c - .5, 0, by - 1.001), w = clamp((z - bp.origin[2]) / c - .5, 0, bz - 1.001), a = u | 0, b = v | 0, e = w | 0, fu = u - a, fv = v - b, fw = w - e, p = a + bx * (b + by * e);
      const L = (A, B, t) => A + (B - A) * t, I = L(L(L(val[p], val[p + 1], fu), L(val[p + bx], val[p + bx + 1], fu), fv), L(L(val[p + bxy], val[p + bxy + 1], fu), L(val[p + bxy + bx], val[p + bxy + bx + 1], fu), fv), fw); if (I > .97) continue;
      const n = .55 * Math.sin(x * .9 + y * .5) * Math.sin(z * .8 - y * .7 + 1) + .3 * Math.sin(x * 2.1 - z * 1.7) * Math.sin(y * 1.9 + z); d[q] = Math.min(d[q], (I - .5) * 4 + n * .8); } }
  const vi = new Int32Array(nx * ny * nz).fill(-1); let P = new Float32Array(90000), N = new Int8Array(120000), nv = 0; const E = [0, 1, nx, nx + 1, nxy, nxy + 1, nxy + nx, nxy + nx + 1];
  for (let k = 0; k < nz - 1; k++, yield) for (let j = 0; j < ny - 1; j++) for (let i = 0, q = nx * (j + ny * k); i < nx - 1; i++, q++) {
    const a0 = d[q], a1 = d[q + 1], a2 = d[q + nx], a3 = d[q + nx + 1], a4 = d[q + nxy], a5 = d[q + nxy + 1], a6 = d[q + nxy + nx], a7 = d[q + nxy + nx + 1]; const m = (a0 > 0) + (a1 > 0) + (a2 > 0) + (a3 > 0) + (a4 > 0) + (a5 > 0) + (a6 > 0) + (a7 > 0); if (!m || m === 8) continue;
    let x = 0, y = 0, z = 0, n = 0; const e = (A, B, X, Y, Z, dx, dy, dz) => { if ((A > 0) !== (B > 0)) { const t = A / (A - B); x += X + dx * t; y += Y + dy * t; z += Z + dz * t; n++; } };
    e(a0, a1, 0, 0, 0, 1, 0, 0); e(a2, a3, 0, 1, 0, 1, 0, 0); e(a4, a5, 0, 0, 1, 1, 0, 0); e(a6, a7, 0, 1, 1, 1, 0, 0); e(a0, a2, 0, 0, 0, 0, 1, 0); e(a1, a3, 1, 0, 0, 0, 1, 0); e(a4, a6, 0, 0, 1, 0, 1, 0); e(a5, a7, 1, 0, 1, 0, 1, 0); e(a0, a4, 0, 0, 0, 0, 0, 1); e(a1, a5, 1, 0, 0, 0, 0, 1); e(a2, a6, 0, 1, 0, 0, 0, 1); e(a3, a7, 1, 1, 0, 0, 0, 1);
    if (nv * 3 + 3 > P.length) { const p = new Float32Array(P.length * 2); p.set(P); P = p; const g = new Int8Array(N.length * 2); g.set(N); N = g; } P[nv * 3] = o[0] + (i + x / n) * R; P[nv * 3 + 1] = o[1] + (j + y / n) * R; P[nv * 3 + 2] = o[2] + (k + z / n) * R;
    const gx = a0 - a1 + a2 - a3 + a4 - a5 + a6 - a7, gy = a0 + a1 - a2 - a3 + a4 + a5 - a6 - a7, gz = a0 + a1 + a2 + a3 - a4 - a5 - a6 - a7, l = 127 / (Math.hypot(gx, gy, gz) || 1); N[nv * 4] = gx * l; N[nv * 4 + 1] = gy * l; N[nv * 4 + 2] = gz * l; vi[q] = nv++; }
  let I = new Uint32Array(nv * 6 + 64), ni = 0; const quad = (a, b, c, e, f) => { if (ni + 6 > I.length) { const g = new Uint32Array(I.length * 2); g.set(I); I = g; } if (!f) { I[ni++] = a; I[ni++] = c; I[ni++] = b; I[ni++] = a; I[ni++] = e; I[ni++] = c; } else { I[ni++] = a; I[ni++] = b; I[ni++] = c; I[ni++] = a; I[ni++] = c; I[ni++] = e; } };
  for (let k = 1; k < nz - 1; k++, yield) for (let j = 1; j < ny - 1; j++) for (let i = 1, q = 1 + nx * (j + ny * k); i < nx - 1; i++, q++) { const s = d[q] > 0; if (s !== d[q + 1] > 0) quad(vi[q], vi[q - nx], vi[q - nx - nxy], vi[q - nxy], s); if (s !== d[q + nx] > 0) quad(vi[q], vi[q - nxy], vi[q - nxy - 1], vi[q - 1], s); if (s !== d[q + nxy] > 0) quad(vi[q], vi[q - 1], vi[q - 1 - nx], vi[q - nx], s); }
  return { pos: P.slice(0, nv * 3), nor: N.slice(0, nv * 4), idx: I.slice(0, ni), nv };
}
