// Static analysis of a blueprint, cached per blueprint object: coarse chunks (block x room), room geometry,
// buoyancy calibration, weight distribution, section strength, contact normals and "welds" for detached details.
import { RHO, G, clamp } from './math.js';

//            empty hull deck bulk  super mach funnel keel ice cargo
export const MAT_MASS = [0, 1, 0.8, 0.8, 0.3, 4, 0.3, 2.5, 1, 1.2];
export const MAT_BUOY = [0, 0.5, 0.35, 0.35, 0.12, 0.3, 0.1, 0.5, 1, 0.3]; // displaced fraction of solids outside every room
export const MAT_BEND = [0, 1, 1, 0.15, 0.08, 0, 0, 1, 1, 0];
export const MAT_CRUSH = [0, 1, 0.8, 0.6, 0.3, 1.8, 0.3, 1.5, 2.2, 0.8]; // relative local crush pressure
export const MAT_BLAST = [1, 1, 0.8, 0.8, 0.45, 1.6, 0.4, 1.5, 1.2, 0.9];
const CRUSH = 2.6e6; // Pa for hull plating with strength 1

const cache = new WeakMap();
export function analyse(bp) { let h = cache.get(bp); if (!h) cache.set(bp, h = build(bp)); return h; }
/** The analysis is plain data (typed arrays, one Map): it can be made in a worker, posted, and handed in here to avoid the hitch on first spawn. */
export function prime(bp, h) { h.bp = bp; cache.set(bp, h); }

function build(bp) {
  const { nx, ny, nz, cell: c, mat } = bp, N = nx * ny * nz, nxy = nx * ny, O = bp.origin;
  const nR = bp.rooms.length, room = bp.room, ice = bp.kind === 'iceberg' || bp.kind === 'ice' || mat.indexOf(8) >= 0 && nR === 0;
  const strength = ice ? 1 : bp.strength > 1e4 ? clamp(bp.strength / 3.6e8, 0.2, 3) : bp.strength > 0 ? bp.strength : 1; // blueprints give Pa
  // --- share solids with the nearest room, inside its box grown by one cell
  const share = new Int16Array(N), queue = new Int32Array(N); let qt = 0;
  for (let v = 0; v < N; v++) { const r = room[v]; share[v] = mat[v] === 0 && r >= 0 && r < nR ? r : -1; if (share[v] >= 0) queue[qt++] = v; }
  const step = [1, -1, nx, -nx, nxy, -nxy];
  for (let q = 0; q < qt; q++) {
    const v = queue[q], r = share[v], R = bp.rooms[r], i = v % nx, j = ((v / nx) | 0) % ny, k = (v / nxy) | 0;
    for (let d = 0; d < 6; d++) {
      const i2 = i + (d === 0) - (d === 1), j2 = j + (d === 2) - (d === 3), k2 = k + (d === 4) - (d === 5);
      if (i2 < 0 || j2 < 0 || k2 < 0 || i2 >= nx || j2 >= ny || k2 >= nz) continue;
      const w = v + step[d], mw = mat[w]; if (mw === 0 || share[w] >= 0 || mw === 4 || mw === 6) continue;
      if (i2 < R.min[0] - 1 || j2 < R.min[1] - 1 || k2 < R.min[2] - 1 || i2 > R.max[0] + 1 || j2 > R.max[1] + 1 || k2 > R.max[2] + 1) continue;
      share[w] = r; queue[qt++] = w;
    }
  }
  const solids = []; let nSolid = 0;
  for (let v = 0; v < N; v++) if (mat[v]) nSolid++;
  // --- block size: coarsest detail that keeps the chunk count within budget
  let B = 2, bnx, bny, bnz, nO = 0; const occ = new Int32Array(N); for (let k = 0, v = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, v++) if (mat[v] || share[v] >= 0) occ[nO++] = i | j << 10 | k << 20;
  for (;; B++) {
    bnx = Math.ceil(nx / B); bny = Math.ceil(ny / B); bnz = Math.ceil(nz / B);
    const seen = new Uint8Array(bnx * bny * bnz); let n = 0;
    for (let q = 0; q < nO && (n <= 2600 || B >= 8); q++) { const v = occ[q], b = ((v & 1023) / B | 0) + bnx * (((v >> 10 & 1023) / B | 0) + bny * ((v >> 20) / B | 0)); if (!seen[b]) { seen[b] = 1; n++; } }
    if (n <= 2600 || B >= 8) break;
  }
  const nB = bnx * bny * bnz, head = new Int32Array(nB).fill(-1), next = [], cBlock = [], cRoom = [], chunkOf = new Int32Array(N).fill(-1);
  for (let k = 0, v = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, v++) {
    if (!mat[v] && share[v] < 0) continue;
    const b = ((i / B) | 0) + bnx * (((j / B) | 0) + bny * ((k / B) | 0)); let q = head[b];
    while (q >= 0 && cRoom[q] !== share[v]) q = next[q];
    if (q < 0) { q = cBlock.length; cBlock.push(b); cRoom.push(share[v]); next.push(head[b]); head[b] = q; }
    chunkOf[v] = q;
  }
  const nC = cBlock.length, c3 = c * c * c;
  const cx = new Float64Array(nC), cy = new Float64Array(nC), cz = new Float64Array(nC), V0 = new Float64Array(nC), w0 = new Float64Array(nC);
  const solid0 = new Float64Array(nC), cnt = new Float64Array(nC), box = new Int16Array(nC * 6);
  for (let q = 0; q < nC; q++) { box[q * 6] = box[q * 6 + 1] = box[q * 6 + 2] = 32000; box[q * 6 + 3] = box[q * 6 + 4] = box[q * 6 + 5] = -1; }
  let perm = 0, shared = 0;
  for (let k = 0, v = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, v++) {
    const q = chunkOf[v]; if (q < 0) continue; const m = mat[v];
    cx[q] += i; cy[q] += j; cz[q] += k; cnt[q]++;
    if (m) { solid0[q]++; w0[q] += MAT_MASS[m] || 1; }
    if (share[v] >= 0) shared++; else perm += nR ? MAT_BUOY[m] : 1;
    const p = q * 6; if (i < box[p]) box[p] = i; if (j < box[p + 1]) box[p + 1] = j; if (k < box[p + 2]) box[p + 2] = k;
    if (i > box[p + 3]) box[p + 3] = i; if (j > box[p + 4]) box[p + 4] = j; if (k > box[p + 5]) box[p + 5] = k;
  }
  // a fully flooded ship must be heavier than the water her permanent volume displaces
  let permScale = 1; const residual = RHO * c3 * (perm + 0.07 * shared);
  if (nR && !ice && residual > 0.72 * bp.mass) permScale = clamp((0.72 * bp.mass / (RHO * c3) - 0.07 * shared) / perm, 0.05, 1);
  const buoyOf = new Float32Array(10); for (let m = 0; m < 10; m++) buoyOf[m] = nR ? MAT_BUOY[m] * permScale : 1;
  for (let v = 0; v < N; v++) { const q = chunkOf[v]; if (q >= 0) V0[q] += share[v] >= 0 ? 1 : buoyOf[mat[v]]; }
  const ex = new Float64Array(nC), ey = new Float64Array(nC), ez = new Float64Array(nC);
  for (let q = 0; q < nC; q++) {
    cx[q] = O[0] + (cx[q] / cnt[q] + 0.5) * c; cy[q] = O[1] + (cy[q] / cnt[q] + 0.5) * c; cz[q] = O[2] + (cz[q] / cnt[q] + 0.5) * c;
    const p = q * 6; ex[q] = (box[p + 3] - box[p] + 1) * c / 2; ey[q] = (box[p + 4] - box[p + 1] + 1) * c / 2; ez[q] = (box[p + 5] - box[p + 2] + 1) * c / 2;
  }
  // --- calibrate volume so `mass` floats at `draft`
  const st = new Int16Array(nC); for (let q = 0; q < nC; q++) st[q] = cBlock[q] % bnx;
  let vol = 0, mx = 0, my = 0, mzz = 0, awp = 0, iwp = 0, iwl = 0, awx = 0; const buoyS = new Float64Array(bnx), T = bp.draft;
  for (let q = 0; q < nC; q++) {
    const lo = cy[q] - ey[q], f = clamp((T - lo) / (2 * ey[q]), 0, 1), dv = V0[q] * c3 * f; if (!f) continue;
    vol += dv; mx += dv * cx[q]; mzz += dv * cz[q]; my += dv * (f < 1 ? (lo + T) / 2 : cy[q]); buoyS[st[q]] += dv;
    if (f < 1) { const a = V0[q] * c3 / (2 * ey[q]); awp += a; awx += a * cx[q]; iwp += a * (cz[q] * cz[q] + ez[q] * ez[q] / 3); iwl += a * cx[q] * cx[q]; }
  }
  const kV = bp.mass / RHO / vol, lcb = mx / vol, kb = my / vol;
  if (!awp) { awp = vol / T; iwp = awp * (nz * c) ** 2 / 14; iwl = awp * (nx * c) ** 2 / 14; }
  for (let q = 0; q < nC; q++) V0[q] *= c3 * kV;
  const permOf = new Float32Array(nR); let dry = 0, keep = 0;
  for (let r = 0; r < nR; r++) permOf[r] = clamp(bp.rooms[r].permeability || 0.92, 0.3, 0.98);
  for (let q = 0; q < nC; q++) if (cRoom[q] < 0) keep += V0[q]; else dry += V0[q] * (1 - permOf[cRoom[q]]);
  if (nR && keep + dry > 0.9 * bp.mass / RHO) { const s = clamp((0.9 * bp.mass / RHO - keep) / dry, 0.02, 1); for (let r = 0; r < nR; r++) permOf[r] = 1 - (1 - permOf[r]) * s; }
  // --- weight distribution: between the buoyancy curve (keeps still-water bending moderate) and the material curve
  const matS = new Float64Array(bnx); let matT = 0; for (let q = 0; q < nC; q++) { matS[st[q]] += w0[q]; matT += w0[q]; }
  for (let q = 0; q < nC; q++) w0[q] *= ice ? 1 : (0.6 * buoyS[st[q]] / vol + 0.4 * matS[st[q]] / matT) / matS[st[q]];
  const beam = 2 * Math.max(...ez.map((e, q) => (cy[q] < T + 1 ? Math.abs(cz[q]) + e : 0)));
  const bm = iwp / vol, minGM = 0.045 * beam, com = [lcb, Math.min(bp.com ? bp.com[1] : kb, kb + bm - minGM), mzz / vol];
  for (let it = 0; it < 6; it++) { // linear tilt of the chunk weights until the centre of mass is where we want it
    let W = 0, sx = 0, sy = 0, sz = 0; for (let q = 0; q < nC; q++) { W += w0[q]; sx += w0[q] * cx[q]; sy += w0[q] * cy[q]; sz += w0[q] * cz[q]; }
    sx /= W; sy /= W; sz /= W; let vx = 1e-9, vy = 1e-9, vz = 1e-9;
    for (let q = 0; q < nC; q++) { vx += w0[q] * (cx[q] - sx) ** 2; vy += w0[q] * (cy[q] - sy) ** 2; vz += w0[q] * (cz[q] - sz) ** 2; }
    const a = (com[0] - sx) * W / vx, b = (com[1] - sy) * W / vy, d = (com[2] - sz) * W / vz;
    for (let q = 0; q < nC; q++) w0[q] *= Math.max(0.08, 1 + a * (cx[q] - sx) + b * (cy[q] - sy) + d * (cz[q] - sz));
  }
  let W = 0; for (let q = 0; q < nC; q++) W += w0[q]; for (let q = 0; q < nC; q++) w0[q] *= bp.mass / W;
  let kg = 0; for (let q = 0; q < nC; q++) kg += w0[q] * cy[q] / bp.mass;
  // --- section strength per one-cell slice
  const S = sliceSums(bp, null, null, 0), Z0 = new Float64Array(nx), L = nx * c; let zMax = 0;
  for (let i = 0; i < nx; i++) { Z0[i] = sectionZ(S, i, 1); if (i > nx * .25 && i < nx * .75) zMax += Z0[i] / (nx * .5); }
  const Lm = Math.max(L, 12), cw = Lm >= 90 ? 10.75 - (Math.max(300 - Lm, 0) / 100) ** 1.5 : 0.0792 * Lm;
  const refMoment = 190 * cw * Lm * Lm * beam * 0.65 * strength * (1.42 + 0.4 * clamp((230 - Lm) / 80, 0, 1) + 4 * clamp((85 - Lm) / 50, 0, 1)); // design wave bending moment (rule formula) with margin
  const capK = new Float64Array(nx);
  for (let i = 0; i < nx; i++) { const u = (i + .5) / nx, prof = Math.max(0.12, Math.min(1, 1.35 * Math.sin(Math.PI * u))); capK[i] = Z0[i] > 0 ? refMoment * clamp(Z0[i] / zMax, prof * .75, 1.15) / Z0[i] : 0; }
  // --- outward normals from block occupancy
  const dens = new Float32Array(nB); for (let q = 0; q < nC; q++) dens[cBlock[q]] += cnt[q] / (B * B * B);
  const nrm = new Float32Array(nB * 3), D = (i, j, k) => i < 0 || j < 0 || k < 0 || i >= bnx || j >= bny || k >= bnz ? 0 : dens[i + bnx * (j + bny * k)];
  for (let k = 0, b = 0; k < bnz; k++) for (let j = 0; j < bny; j++) for (let i = 0; i < bnx; i++, b++) {
    let gx = 0, gy = 0, gz = 0;
    for (let a = -1; a < 2; a++) for (let e = -1; e < 2; e++) {
      const w = (a ? 1 : 2) * (e ? 1 : 2);
      gx += w * (D(i - 1, j + a, k + e) - D(i + 1, j + a, k + e)); gy += w * (D(i + a, j - 1, k + e) - D(i + a, j + 1, k + e)); gz += w * (D(i + a, j + e, k - 1) - D(i + a, j + e, k + 1));
    }
    const l = Math.hypot(gx, gy, gz); if (l > 0.6) { nrm[b * 3] = gx / l; nrm[b * 3 + 1] = gy / l; nrm[b * 3 + 2] = gz / l; }
  }
  // --- rooms -> chunks
  const start = new Int32Array(nR + 1), order = new Int32Array(nC); let o = 0;
  for (let q = 0; q < nC; q++) if (cRoom[q] >= 0) start[cRoom[q] + 1]++;
  for (let r = 0; r < nR; r++) start[r + 1] += start[r]; const fill = start.slice();
  for (let q = 0; q < nC; q++) if (cRoom[q] >= 0) order[fill[cRoom[q]]++] = q;
  const machine = new Float32Array(nR); let mt = 0;
  for (let v = 0; v < N; v++) if (mat[v] === 5 && share[v] >= 0) { machine[share[v]]++; mt++; }
  if (mt) for (let r = 0; r < nR; r++) machine[r] /= mt;
  const dentDims = [Math.ceil(nx / 2), Math.ceil(ny / 2), Math.ceil(nz / 2)];
  const gm = kb + bm - kg, disp = bp.mass / RHO;
  const omHeave = Math.sqrt(RHO * G * awp * kV / (bp.mass * 1.9)), omRoll = Math.sqrt(G * Math.max(gm, 0.05)) / (0.42 * beam);
  const int0 = new Uint8Array(N), space0 = new Int16Array(N); for (let v = 0; v < N; v++) { int0[v] = mat[v] ? 255 : 0; space0[v] = mat[v] ? -2 : share[v]; } // a new ship only copies these
  return { int0, space0, bp, N, nxy, share, chunkOf, nC, cx, cy, cz, ex, ey, ez, V0, w0, solid0, box, st, cBlock: Int32Array.from(cBlock), cRoom: Int16Array.from(cRoom), head, next: Int32Array.from(next),
    B, bnx, bny, bnz, nB, nrm, kV, c3v: c3 * kV, permOf, buoyOf, capK, Z0, slices: S, start, order, machine, dentDims, nSolid, ice, strength, beam, L, gm, kb, kg, lcb, awp: awp * kV, disp,
    omHeave, omRoll, omPitch: omHeave * 1.05, crush: CRUSH * strength, welds: welds(bp, N, nxy, nSolid) };
}

// longitudinal strength sums per x-slice, optionally only voxels with the given owner
export function sliceSums(bp, integ, owner, who) {
  const { nx, ny, nz, mat, cell: c } = bp, S = new Float64Array(nx * 5);
  for (let k = 0, v = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, v++) {
    const w = MAT_BEND[mat[v]]; if (!w || (integ && (!integ[v] || owner[v] !== who))) continue;
    const y = (j + .5) * c, z = (k + .5) * c, p = i * 5; S[p] += w; S[p + 1] += w * y; S[p + 2] += w * y * y; S[p + 3] += w * z; S[p + 4] += w * z * z;
  }
  return S;
}
export function sectionZ(S, i, axis) { // section modulus in arbitrary units; axis 1 vertical bending, 3 horizontal
  const p = i * 5, s = S[p]; if (s < 2) return 0;
  const I = S[p + axis + 1] - S[p + axis] * S[p + axis] / s; return I > 0 ? Math.sqrt(I * s) : 0; // I / (radius of gyration)
}

// Blueprint details that touch nothing (masts, boats on davits) are linked to the nearest main voxel so they do not fall off at the first scratch.
function welds(bp, N, nxy, nSolid) {
  const { nx, ny, nz, mat } = bp, lab = new Int32Array(N), q = new Int32Array(N), sizes = [0]; let n = 0;
  for (let s = 0; s < N; s++) {
    if (!mat[s] || lab[s]) continue; n++; let h = 0, t = 0; q[t++] = s; lab[s] = n;
    while (h < t) { const v = q[h++], i = v % nx, j = ((v / nx) | 0) % ny, k = (v / nxy) | 0;
      if (i > 0 && mat[v - 1] && !lab[v - 1]) { lab[v - 1] = n; q[t++] = v - 1; } if (i < nx - 1 && mat[v + 1] && !lab[v + 1]) { lab[v + 1] = n; q[t++] = v + 1; }
      if (j > 0 && mat[v - nx] && !lab[v - nx]) { lab[v - nx] = n; q[t++] = v - nx; } if (j < ny - 1 && mat[v + nx] && !lab[v + nx]) { lab[v + nx] = n; q[t++] = v + nx; }
      if (k > 0 && mat[v - nxy] && !lab[v - nxy]) { lab[v - nxy] = n; q[t++] = v - nxy; } if (k < nz - 1 && mat[v + nxy] && !lab[v + nxy]) { lab[v + nxy] = n; q[t++] = v + nxy; } }
    sizes[n] = t;
  }
  const map = new Map(); if (n <= 1) return map;
  let main = 1; for (let i = 2; i <= n; i++) if (sizes[i] > sizes[main]) main = i;
  const org = new Int32Array(N).fill(-1); let h = 0, t = 0; const done = new Uint8Array(n + 1), add = (a, b) => { if (!map.has(a)) map.set(a, []); map.get(a).push(b); };
  for (let v = 0; v < N; v++) if (lab[v] === main) { org[v] = v; q[t++] = v; }
  while (h < t) { const v = q[h++], i = v % nx, j = ((v / nx) | 0) % ny, k = (v / nxy) | 0;
    for (let d = 0; d < 6; d++) {
      if (d === 0 && i === 0 || d === 1 && i === nx - 1 || d === 2 && j === 0 || d === 3 && j === ny - 1 || d === 4 && k === 0 || d === 5 && k === nz - 1) continue;
      const w = v + (d === 0 ? -1 : d === 1 ? 1 : d === 2 ? -nx : d === 3 ? nx : d === 4 ? -nxy : nxy); if (org[w] >= 0) continue;
      org[w] = org[v]; q[t++] = w; const l = lab[w]; if (l && l !== main && !done[l]) { done[l] = 1; add(w, org[v]); add(org[v], w); }
    } }
  return map;
}
