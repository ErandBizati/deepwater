// Vessel/vessel, vessel/iceberg and vessel/terrain contact. Impulses are capped by the crush strength of the weaker
// side times the contact area; whatever momentum is left keeps pushing the two together, and the overlapping voxels fail.
import { clamp, toLocal, dirToWorld, dirToLocal, len2, len3 } from './math.js';
import { MAT_CRUSH } from './hull.js';
import { far as away } from './props.js';
const BED = 0.3, DRAG = 0.3, DEEP = 1500, MO = 6000, MC = 48, oA = new Int32Array(MO), oB = new Int32Array(MO), oC = new Uint8Array(MO);
const cp = new Float64Array(MC * 3), cn = new Float64Array(MC * 3), cs = new Float64Array(MC * 3), cc = new Float64Array(MC), cj = new Float64Array(MC), cm = new Float64Array(MC), cv = new Float64Array(MC), cr = new Float64Array(MC), cw = new Float64Array(MC), cq = new Float64Array(MC), ck = new Uint8Array(MC);
const push = [0, 0, 0], T = new Float64Array(12), va = [0, 0, 0], vb = [0, 0, 0], a3 = [0, 0, 0], b3 = [0, 0, 0];

let NO = 0, NC = 0;
/** The voxels of every chunk of a hull in the order of the drawing: at[c] .. at[c + 1] in v (index) and p (i, j, k, ten bits each). Made at the first contact, shared by all ships of the kind. */
function voxels(h) { while (!readyVoxels(h, h.N)); return h.voxels; }
/** The same table in slices, from the moment a ship is there: made at the first contact in one go it cost a visible hitch. True when it is ready. */
export function readyVoxels(h, n = 40000) {
  if (h.voxels) return true; const C = h.chunkOf, N = h.N, { nx, ny } = h.bp, J = h.voxJob || (h.voxJob = { at: new Int32Array(h.nC + 1), v: 0, V: null, P: null, to: null }), at = J.at, a = J.v, e = Math.min(N, a + n); J.v = e;
  if (!J.V) { for (let v = a; v < e; v++) if (C[v] >= 0) at[C[v] + 1]++; if (e === N) { for (let c = 0; c < h.nC; c++) at[c + 1] += at[c]; J.V = new Int32Array(at[h.nC]); J.P = new Int32Array(at[h.nC]); J.to = at.slice(); J.v = 0; } return false; }
  const V = J.V, P = J.P, to = J.to; let i = a % nx, r = (a / nx) | 0, j = r % ny, k = (r / ny) | 0;
  for (let v = a; v < e; v++) { const c = C[v]; if (c >= 0) { const o = to[c]++; V[o] = v; P[o] = i | j << 10 | k << 20; } if (++i === nx) { i = 0; if (++j === ny) { j = 0; k++; } } }
  if (e < N) return false; h.voxels = { at, v: V, p: P }; h.voxJob = null; return true;
}
const inBox = (S, x, xy, i0, j0, k0, i1, j1, k1) => { const a = i0, b = i1 + 1, c = x * j0, d = x * (j1 + 1), e = xy * k0, f = xy * (k1 + 1); return S[b + d + f] - S[a + d + f] - S[b + c + f] - S[b + d + e] + S[a + c + f] + S[a + d + e] + S[b + c + e] - S[a + c + e] > 0; };
/** For a body: how many blocks with solids of it lie before each corner of the block grid, so that "is any of it in this box of blocks?" takes eight look-ups. Like blockMask it may lag behind the damage (blocks only ever get emptier), but never misses one. */
function blockSums(V, b, tick) {
  if (b.sums && b.sumsAt === V.occNow && b.sumsOf === V && tick - b.sumsTick < 240 && tick >= b.sumsTick) return b.sums; const h = V.hull, { bnx, bny, bnz, nC } = h, X = bnx + 1, XY = X * (bny + 1), n = XY * (bnz + 1), S = b.sums && b.sums.length === n ? b.sums.fill(0) : (b.sums = new Int32Array(n)), cS = V.cS, cB = V.cBody, at = h.cBlock, id = b.index; b.sumsAt = V.occNow; b.sumsOf = V; b.sumsTick = tick;
  for (let q = 0; q < nC; q++) if (cS[q] > 0 && cB[q] === id) { const g = at[q], r = (g / bnx) | 0, i = g - r * bnx, k = (r / bny) | 0, j = r - k * bny; S[i + 1 + X * (j + 1) + XY * (k + 1)] = 1; }
  for (let k = 1; k <= bnz; k++) for (let j = 1; j <= bny; j++) { let row = 0; for (let i = 1, o = 1 + X * j + XY * k; i <= bnx; i++, o++) { row += S[o]; S[o] = row + S[o - X] + S[o - XY] - S[o - X - XY]; } } return S;
}
/** The overlapping voxels of two hulls, sorted into contacts: counts in NO and NC. Apart from what follows, so that the engine keeps the fast version of the loop. */
function overlap(W, A, a, B, b) {
  const M = a.M, N = b.M, hA = A.hull, hB = B.hull, ca = A.bp.cell, cb = B.bp.cell, OA = A.bp.origin, OB = B.bp.origin, { nx: bx, ny: by, nz: bz } = B.bp, bxy = hB.nxy;
  for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) T[c * 3 + r] = N[r * 4] * M[c * 4] + N[r * 4 + 1] * M[c * 4 + 1] + N[r * 4 + 2] * M[c * 4 + 2]; T[9 + r] = N[r * 4] * (M[12] - N[12]) + N[r * 4 + 1] * (M[13] - N[13]) + N[r * 4 + 2] * (M[14] - N[14]); }
  const pad = (A.maxDent > 0.05 ? A.maxDent : 0) + (B.maxDent > 0.05 ? B.maxDent : 0), dA = A.maxDent > 0.05 ? A.dent : null, dB = B.maxDent > 0.05 ? B.dent : null, DA = A.dentDims, DB = B.dentDims, fA = A.bendMax > 0.05, fB = B.bendMax > 0.05; let ay0 = 0, az0 = 0, by0 = 0, bz0 = 0; // contact happens on the bent and dented shape
  // box of b in the frame of a: most chunks are rejected with a few comparisons
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9, w0 = 1e9, w1 = -1e9; for (let e = 0; e < 8; e++) { const x = (e & 1 ? b.max : b.min)[0] - T[9], y = (e & 2 ? b.max : b.min)[1] - T[10], z = (e & 4 ? b.max : b.min)[2] - T[11], X = T[0] * x + T[1] * y + T[2] * z, Y = T[3] * x + T[4] * y + T[5] * z, Z = T[6] * x + T[7] * y + T[8] * z; if (X < u0) u0 = X; if (X > u1) u1 = X; if (Y < v0) v0 = Y; if (Y > v1) v1 = Y; if (Z < w0) w0 = Z; if (Z > w1) w1 = Z; } { const e = pad + A.bendMax + B.bendMax + 0.01; u0 -= e; v0 -= e; w0 -= e; u1 += e; v1 += e; w1 += e; }
  const t0 = T[0], t1 = T[1], t2 = T[2], t3 = T[3], t4 = T[4], t5 = T[5], t6 = T[6], t7 = T[7], t8 = T[8], t9 = T[9], t10 = T[10], t11 = T[11], oa0 = OA[0], oa1 = OA[1], oa2 = OA[2], ob0 = OB[0], ob1 = OB[1], ob2 = OB[2], da0 = DA[0], da1 = DA[1], db0 = DB[0], db1 = DB[1];
  const VX = hA.voxels || voxels(hA), vat = VX.at, vv = VX.v, vp = VX.p, IA = A.integrity, wA = A.owner, IB = B.integrity, wB = B.owner, ai = a.index, bi = b.index, bnx = hB.bnx, bny = hB.bny;
  const padB = dB !== null ? B.maxDent : 0, wide = pad > ca * .5, SU = blockSums(B, b, W.tick), sx = bnx + 1, sxy = sx * (bny + 1);
  const occ = B.blockMask(W.tick), bit = 1 << (b.index % 31); const L = a.chunks, B1 = hB.B, sb = B1 * cb, lo = b.min, hi = b.max; let nO = 0, nC = 0;
  const NL = L.length, deep = a.deepT === W.tick - 1 || a.deepT === W.tick - 2, cap = deep ? DEEP : MO - 600, from = deep ? (W.tick * 7919) % NL : 0; // hulls lying far inside each other: a changing part of the overlap per step is enough, they are being ground to pieces anyway
  // big ships that move slowly against each other: a part of the hull that touched nothing in this pair is looked at every other step; it cannot have come far in one
  const DR = wide && dA !== null ? A.dentR || (A.dentR = new Float64Array(hA.nC * 7).fill(-99)) : null;
  const own = A === B, far = NL > (own ? 60 : 300) && len3(a.vel[0] - b.vel[0], a.vel[1] - b.vel[1], a.vel[2] - b.vel[2]) + len3(a.ang[0], a.ang[1], a.ang[2]) * a.radius + len3(b.ang[0], b.ang[1], b.ang[2]) * b.radius < 14 * ca, miss = far ? A.missAt || (A.missAt = new Float64Array(hA.nC)) : null, now = W.tick * 4096 + (B.id & 127) * 32 + (bi & 31), was = now - 4096 * (own && Math.min(NL, b.chunks.length) > 60 ? 2 : 1);
  for (let m = 0; m < NL && nO < cap; m++) {
    const n = (m + from) % NL, c = L[n], X0 = hA.cx[c], EX = hA.ex[c]; if (X0 + EX < u0 || X0 - EX > u1) continue; const Z0 = hA.cz[c], EZ = hA.ez[c], Y0 = hA.cy[c], EY = hA.ey[c]; if (Z0 + EZ < w0 || Z0 - EZ > w1 || Y0 + EY < v0 || Y0 - EY > v1 || A.cS[c] <= 0) continue; if (fA) { const s = hA.st[c] * 3; ay0 = A.bend[s]; az0 = A.bend[s + 1]; } const x = hA.cx[c], y = hA.cy[c] + ay0, z = hA.cz[c] + az0, R = Math.sqrt(hA.ex[c] ** 2 + hA.ey[c] ** 2 + hA.ez[c] ** 2) + pad;
    const X = T[0] * x + T[3] * y + T[6] * z + T[9]; if (fB) { const s = clamp(((X - OB[0]) / sb) | 0, 0, hB.bnx - 1) * 3; by0 = B.bend[s]; bz0 = B.bend[s + 1]; } const Y = T[1] * x + T[4] * y + T[7] * z + T[10] - by0, Z = T[2] * x + T[5] * y + T[8] * z + T[11] - bz0;
    if (X < lo[0] - R || Y < lo[1] - R || Z < lo[2] - R || X > hi[0] + R || Y > hi[1] + R || Z > hi[2] + R) continue;
    if (R < sb) { const i = Math.floor((X - OB[0]) / sb), j = Math.floor((Y - OB[1]) / sb), k = Math.floor((Z - OB[2]) / sb); if (i >= 0 && j >= 0 && k >= 0 && i < hB.bnx && j < hB.bny && k < hB.bnz && !(occ[i + hB.bnx * (j + hB.bny * k)] & bit)) continue; }
    // any solid block of b nearby?
    const i0 = Math.max(0, Math.floor((X - R - OB[0]) / sb)), i1 = Math.min(hB.bnx - 1, Math.floor((X + R - OB[0]) / sb)), j0 = Math.max(0, Math.floor((Y - R - OB[1]) / sb)), j1 = Math.min(hB.bny - 1, Math.floor((Y + R - OB[1]) / sb)), k0 = Math.max(0, Math.floor((Z - R - OB[2]) / sb)), k1 = Math.min(hB.bnz - 1, Math.floor((Z + R - OB[2]) / sb)); let any = false;
    if (k1 >= k0 && j1 >= j0 && i1 >= i0) any = inBox(SU, sx, sxy, i0, j0, k0, i1, j1, k1);
    if (!any || miss !== null && miss[c] === was) continue;
    if (wide) { // the greatest dent of the whole hull says little about this chunk: look again with the dents it really has
      const p = c * 6, bA = hA.box, I0 = bA[p], J0 = bA[p + 1], K0 = bA[p + 2], I1 = bA[p + 3], J1 = bA[p + 4], K1 = bA[p + 5]; let x0 = 0, x1 = 0, y0 = 0, y1 = 0, z0 = 0, z1 = 0;
      if (dA !== null) { const e0 = c * 7; if (!(W.tick - DR[e0 + 6] < 8 && W.tick >= DR[e0 + 6])) { x0 = y0 = z0 = 1e9; x1 = y1 = z1 = -1e9; for (let k = K0 >> 1; k <= K1 >> 1; k++) for (let j = J0 >> 1; j <= J1 >> 1; j++) for (let i = I0 >> 1, e = 3 * (i + da0 * (j + da1 * k)); i <= I1 >> 1; i++, e += 3) { const u = dA[e], v = dA[e + 1], w = dA[e + 2]; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; if (w < z0) z0 = w; if (w > z1) z1 = w; }
          DR[e0] = x0 - .15; DR[e0 + 1] = x1 + .15; DR[e0 + 2] = y0 - .15; DR[e0 + 3] = y1 + .15; DR[e0 + 4] = z0 - .15; DR[e0 + 5] = z1 + .15; DR[e0 + 6] = W.tick - (c & 3); }
        x0 = DR[e0]; x1 = DR[e0 + 1]; y0 = DR[e0 + 2]; y1 = DR[e0 + 3]; z0 = DR[e0 + 4]; z1 = DR[e0 + 5]; } // the dents of a chunk grow by centimetres a step: what they span is measured every few steps, with a margin
      x0 += oa0 + (I0 + .5) * ca; x1 += oa0 + (I1 + .5) * ca; y0 += oa1 + (J0 + .5) * ca + ay0; y1 += oa1 + (J1 + .5) * ca + ay0; z0 += oa2 + (K0 + .5) * ca + az0; z1 += oa2 + (K1 + .5) * ca + az0;
      const X = (x0 + x1) / 2, Y = (y0 + y1) / 2, Z = (z0 + z1) / 2, U = (x1 - x0) / 2, V = (y1 - y0) / 2, W2 = (z1 - z0) / 2, P = padB + .02, Qx = t0 * X + t3 * Y + t6 * Z + t9 - ob0, Qy = t1 * X + t4 * Y + t7 * Z + t10 - by0 - ob1, Qz = t2 * X + t5 * Y + t8 * Z + t11 - bz0 - ob2, Rx = Math.abs(t0) * U + Math.abs(t3) * V + Math.abs(t6) * W2 + P, Ry = Math.abs(t1) * U + Math.abs(t4) * V + Math.abs(t7) * W2 + P, Rz = Math.abs(t2) * U + Math.abs(t5) * V + Math.abs(t8) * W2 + P;
      const a0 = Math.max(0, Math.floor((Qx - Rx) / sb)), a1 = Math.min(bnx - 1, Math.floor((Qx + Rx) / sb)), c0 = Math.max(0, Math.floor((Qy - Ry) / sb)), c1 = Math.min(bny - 1, Math.floor((Qy + Ry) / sb)), d0 = Math.max(0, Math.floor((Qz - Rz) / sb)), d1 = Math.min(hB.bnz - 1, Math.floor((Qz + Rz) / sb));
      if (a1 < a0 || c1 < c0 || d1 < d0 || !inBox(SU, sx, sxy, a0, c0, d0, a1, c1, d1)) { if (miss !== null) miss[c] = now; continue; }
    }
    let C = -1;
    for (let g0 = vat[c], g1 = vat[c + 1]; g0 < g1; g0++) {
      const v = vv[g0]; if (!IA[v] || wA[v] !== ai) continue; const at = vp[g0], i = at & 1023, j = at >> 10 & 1023, k = at >> 20; let lx = oa0 + (i + .5) * ca, ly = oa1 + (j + .5) * ca + ay0, lz = oa2 + (k + .5) * ca + az0; if (dA !== null) { const e = 3 * ((i >> 1) + da0 * ((j >> 1) + da1 * (k >> 1))); lx += dA[e]; ly += dA[e + 1]; lz += dA[e + 2]; }
      let I = (t0 * lx + t3 * ly + t6 * lz + t9 - ob0) / cb; if (!(I >= 0 && I < bx)) continue; let J = (t1 * lx + t4 * ly + t7 * lz + t10 - by0 - ob1) / cb; if (!(J >= 0 && J < by)) continue; let K = (t2 * lx + t5 * ly + t8 * lz + t11 - bz0 - ob2) / cb; if (!(K >= 0 && K < bz)) continue; /* outside the drawing of b: no dent of b can bring it in */
      if (dB !== null) { const e = 3 * ((I >> 1) + db0 * ((J >> 1) + db1 * (K >> 1))); I -= dB[e] / cb; J -= dB[e + 1] / cb; K -= dB[e + 2] / cb; } I = Math.floor(I); J = Math.floor(J); K = Math.floor(K);
      if (I < 0 || J < 0 || K < 0 || I >= bx || J >= by || K >= bz) continue; const w = I + bx * J + bxy * K; if (!IB[w] || wB[w] !== bi || nO >= MO) continue;
      if (C < 0) { if (nC < MC) { C = nC++; cc[C] = 0; cj[C] = 0; cs[C * 3] = cs[C * 3 + 1] = cs[C * 3 + 2] = 0; cn[C * 3] = cn[C * 3 + 1] = cn[C * 3 + 2] = 0; cw[C] = 0; cq[C] = 0; } else C = c % MC; }
      oA[nO] = v; oB[nO] = w; oC[nO++] = C; cc[C]++; const f = C * 3; cs[f] += lx; cs[f + 1] += ly; cs[f + 2] += lz; cw[C] += MAT_CRUSH[A.bp.mat[v]]; cq[C] += MAT_CRUSH[B.bp.mat[w]];
      const g = 3 * (((I / B1) | 0) + hB.bnx * (((J / B1) | 0) + hB.bny * ((K / B1) | 0))), e = 3 * hA.cBlock[c]; dirToWorld(N, hB.nrm[g], hB.nrm[g + 1], hB.nrm[g + 2], va); dirToWorld(M, hA.nrm[e], hA.nrm[e + 1], hA.nrm[e + 2], vb); for (let r = 0; r < 3; r++) cn[f + r] += va[r] - 0.6 * vb[r];
    }
    if (miss !== null && C < 0) miss[c] = now;
  }
  NO = nO; NC = nC;
}
/** Two hulls whose boxes meet but which do not touch (side by side, or a wreck piece lying beside its ship) were gone through cell by cell in every step, for nothing. When the last full look found
 *  nothing and since then no corner of the one has moved a tenth of a cell against the other, there is still nothing: -> null. At most 8 steps in a row, so growing dents are seen too. Otherwise the entry to note this look in. */
const RT = new Float64Array(12);
function apart(W, A, a, B, b) {
  const map = W.gaps ||= new Map(), key = (A.id * 64 + a.index) * 65536 + B.id * 64 + b.index, M = a.M, N = b.M; let e = map.get(key); if (!e) { if (map.size > 300) map.clear(); map.set(key, e = { t: -1, m: new Float64Array(12), av: 0, bv: 0 }); }
  for (let r = 0; r < 3; r++) { const x = N[r * 4], y = N[r * 4 + 1], z = N[r * 4 + 2]; for (let c = 0; c < 3; c++) RT[c * 3 + r] = x * M[c * 4] + y * M[c * 4 + 1] + z * M[c * 4 + 2]; RT[9 + r] = x * (M[12] - N[12]) + y * (M[13] - N[13]) + z * (M[14] - N[14]); }
  const m = e.m; if (e.t >= 0 && W.tick - e.t < 8 && W.tick > e.t && e.av === a.chunks && e.bv === b.chunks) {
    const lim = 0.1 * Math.min(A.bp.cell, B.bp.cell), lo = a.min, hi = a.max; let still = true;
    for (let c = 0; c < 8 && still; c++) { const x = c & 1 ? hi[0] : lo[0], y = c & 2 ? hi[1] : lo[1], z = c & 4 ? hi[2] : lo[2]; let d = 0; for (let r = 0; r < 3; r++) { const u = (RT[r] - m[r]) * x + (RT[3 + r] - m[3 + r]) * y + (RT[6 + r] - m[6 + r]) * z + RT[9 + r] - m[9 + r]; d += u * u; } if (d > lim * lim) still = false; } if (still) return null; }
  m.set(RT); e.av = a.chunks; e.bv = b.chunks; return e;
}
/** Two big pieces of a ship torn up by a very large bomb: they lay end to end along her, so one push where the two ends would slide into each other is enough. */
function ends(V, a, b, dt) {
  if (a.min[0] + a.max[0] > b.min[0] + b.max[0]) { const t = a; a = b; b = t; } if (a.max[0] > b.min[0] + V.bp.cell * 14 || b.min[0] > a.max[0] + V.bp.cell * 14) return; const M = a.M, N = b.M; let x = M[0] + N[0], y = M[1] + N[1], z = M[2] + N[2]; const l = len3(x, y, z); if (M[0] * N[0] + M[1] * N[1] + M[2] * N[2] < .3 || !(l > 0)) return; x /= l; y /= l; z /= l;
  const c = (a.max[0] + b.min[0]) / 2, h = a.com[1], w = a.com[2], g = b.com[1], u = b.com[2], px = M[0] * c + M[4] * h + M[8] * w + M[12], py = M[1] * c + M[5] * h + M[9] * w + M[13], pz = M[2] * c + M[6] * h + M[10] * w + M[14], qx = N[0] * c + N[4] * g + N[8] * u + N[12], qy = N[1] * c + N[5] * g + N[9] * u + N[13], qz = N[2] * c + N[6] * g + N[10] * u + N[14];
  const gap = (qx - px) * x + (qy - py) * y + (qz - pz) * z; if (gap > 0) return; a.velAt(px, py, pz, va); b.velAt(qx, qy, qz, vb); const v = (vb[0] - va[0]) * x + (vb[1] - va[1]) * y + (vb[2] - va[2]) * z, want = Math.min(2.5, -gap * .8); if (v >= want) return; const m = a.mass * b.mass / (a.mass + b.mass), J = Math.min(m * (want - v) * .25, m * 6 * dt);
  a.updateInverse(); b.updateInverse(); a.impulse((px + a.pos[0]) / 2, (py + a.pos[1]) / 2, (pz + a.pos[2]) / 2, -x * J, -y * J, -z * J); b.impulse((qx + b.pos[0]) / 2, (qy + b.pos[1]) / 2, (qz + b.pos[2]) / 2, x * J, y * J, z * J);
}
export function vesselPair(W, A, a, B, b, dt) {
  if (a.pending || b.pending || A === B && A.joints.length && A.joined(a.index, b.index)) return;
  const p = a.aabb, q = b.aabb; if (p[0] > q[3] || q[0] > p[3] || p[1] > q[4] || q[1] > p[4] || p[2] > q[5] || q[2] > p[5]) return;
  if (A === B && (a.contactT > 0 || b.contactT > 0)) return; if (a.asleep && b.asleep) return; if (A === B && A.doomed) { ends(A, a, b, dt); return; } if (A === B && Math.min(a.chunks.length, b.chunks.length) > 60) { if ((W.tick + a.index + b.index) & 1) return; dt *= 2; } if (A === B && (W.held === null || W.held === undefined || W.held.vessel !== A) && away(a.pos, a.radius) && away(b.pos, b.radius)) { if (((W.tick >> 1) + a.index + b.index) & 1) return; if (Math.min(a.chunks.length, b.chunks.length) <= 60) { if ((W.tick + a.index) & 1) return; dt *= 2; } dt *= 2; } /* far from the camera the pieces of one wreck push each other at 15 Hz */ // big pieces of one wreck are dealt with at 30 Hz; a scrap lying on another needs its support every step
  if (A.bp.cell > B.bp.cell || (A.bp.cell === B.bp.cell && a.chunks.length > b.chunks.length)) { let t = A; A = B; B = t; t = a; a = b; b = t; }
  const far = apart(W, A, a, B, b); if (far === null) return; overlap(W, A, a, B, b); if (NC) far.t = -1; else far.t = W.tick; const nO = NO, nC = NC, M = a.M, N = b.M, hA = A.hull, hB = B.hull, ca = A.bp.cell, cb = B.bp.cell;
  if (nO >= DEEP) a.deepT = W.tick; if (!nC) return; const gentle = o => len3(o.vel[0], o.vel[1], o.vel[2]) + len3(o.ang[0], o.ang[1], o.ang[2]) * Math.min(o.radius, 12) < 0.5; if (a.asleep) { if (!gentle(b)) a.wake(); } else if (b.asleep && !gentle(a)) b.wake(); // what merely leans on a sleeping wreck does not wake it if (A === B) a.selfHit = b.selfHit = 1;
  const same = A === B, ice = hA.ice || hB.ice, mu = ice ? 0.05 : 0.22, foot = Math.max(1, hA.B * hA.B * 1.2); push[0] = push[1] = push[2] = 0; let sat = 0, Jt = 0, big = 0, bi = 0;
  for (let c = 0; c < nC; c++) {
    const f = c * 3, n = cc[c]; const x = cs[f] / n, y = cs[f + 1] / n, z = cs[f + 2] / n; cp[f] = M[0] * x + M[4] * y + M[8] * z + M[12]; cp[f + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; cp[f + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
    let l = len3(cn[f], cn[f + 1], cn[f + 2]); if (l < 0.25 * n) { cn[f] = a.pos[0] - b.pos[0]; cn[f + 1] = (a.pos[1] - b.pos[1]) * 0.3; cn[f + 2] = a.pos[2] - b.pos[2]; l = len3(cn[f], cn[f + 1], cn[f + 2]) || 1; } cn[f] /= l; cn[f + 1] /= l; cn[f + 2] /= l;
    cw[c] = hA.crush * cw[c] / n; cq[c] = hB.crush * cq[c] / n; cm[c] = Math.min(cw[c], cq[c]) * Math.min(n, foot) * ca * ca * dt * (same ? 0.4 : 1) * (tear(a, b, f, hA, hB) ? 0.16 : 1);
    const K = a.k(cp[f], cp[f + 1], cp[f + 2], cn[f], cn[f + 1], cn[f + 2]) + b.k(cp[f], cp[f + 1], cp[f + 2], cn[f], cn[f + 1], cn[f + 2]); cr[c] = 1 / K;  cv[c] = approach(a, b, f); ck[c] = 0;
  }
  for (let it = 0; it < 6; it++) for (let c = 0; c < nC; c++) {
    const f = c * 3, x = cp[f], y = cp[f + 1], z = cp[f + 2], nx = cn[f], ny = cn[f + 1], nz = cn[f + 2], vn = approach(a, b, f), old = cj[c]; let J = old - vn * cr[c] * 0.8; J = clamp(J, 0, cm[c]); const d = J - old; cj[c] = J; if (d) { a.impulse(x, y, z, nx * d, ny * d, nz * d); b.impulse(x, y, z, -nx * d, -ny * d, -nz * d); }
    if (it > 3 && J > 0) { a.velAt(x, y, z, va); b.velAt(x, y, z, vb); let tx = va[0] - vb[0], ty = va[1] - vb[1], tz = va[2] - vb[2]; const vv = tx * nx + ty * ny + tz * nz; tx -= vv * nx; ty -= vv * ny; tz -= vv * nz; const s = len3(tx, ty, tz); if (s > 1e-4) { tx /= s; ty /= s; tz /= s; const F = Math.min(mu * J * 0.5, s * 0.4 / (a.k(x, y, z, tx, ty, tz) + b.k(x, y, z, tx, ty, tz)) / nC); a.impulse(x, y, z, -tx * F, -ty * F, -tz * F); b.impulse(x, y, z, tx * F, ty * F, tz * F); } }
  }
  for (let c = 0; c < nC; c++) { const f = c * 3; Jt += cj[c]; if (cj[c] > 0) { const x = cn[f] * cj[c], y = cn[f + 1] * cj[c], z = cn[f + 2] * cj[c]; A.load(a, cp[f], cp[f + 1], cp[f + 2], x, y, z); B.load(b, cp[f], cp[f + 1], cp[f + 2], -x, -y, -z); } for (let r = 0; r < 3; r++) push[r] += cn[f + r] / nC; if (cj[c] > big) { big = cj[c]; bi = c; } if (cj[c] >= cm[c] * 0.999 && cv[c] < -0.05 || sl[c] > 0 && cj[c] > 0.1 * cm[c]) { ck[c] = 1; sat++; } }
  if (same) { const k = Math.min(0.5, 5 * dt + rattle(a) + rattle(b)), u = b.mass / (a.mass + b.mass); for (let r = 0; r < 3; r++) { const d = (b.ang[r] - a.ang[r]) * k; a.ang[r] += d * u; b.ang[r] -= d * (1 - u); } } // torn plates hook into each other: entangled wreckage does not rattle
  // separate what still overlaps, shared by mass
  const wa = b.mass / (a.mass + b.mass), s = Math.min(0.012, ca * 0.03); for (let r = 0; r < 3; r++) { a.pos[r] += push[r] * s * wa; b.pos[r] -= push[r] * s * (1 - wa); }
  // rammed ships work loose: once the crushing is over the wreckage caught between them grinds away and they back off
  const pk = pairKey(A, B); let R = W.rams.get(pk); if (sat && !same) { if (!R) W.rams.set(pk, R = { t: 0, calm: 0 }); R.t = W.time; }
  if (R && !same && !ice) {
    const px = cp[bi * 3], py = cp[bi * 3 + 1], pz = cp[bi * 3 + 2]; let ux = push[0], uz = push[2]; const l = len2(ux, uz); if (l > 0.05) { ux /= l; uz /= l; } else { ux = a.pos[0] - b.pos[0]; uz = a.pos[2] - b.pos[2]; const m = len2(ux, uz) || 1; ux /= m; uz /= m; }
    a.velAt(px, py, pz, va); b.velAt(px, py, pz, vb); const v = (va[0] - vb[0]) * ux + (va[2] - vb[2]) * uz; if (v > -0.8) { if (v < 0.7) { const J = Math.min(0.7 - v, 0.9 * dt) / (a.k(px, py, pz, ux, 0, uz) + b.k(px, py, pz, ux, 0, uz)); a.impulse(px, py, pz, ux * J, 0, uz * J); b.impulse(px, py, pz, -ux * J, 0, -uz * J); } for (let n = 0; n < nO; n++) { const c = oC[n]; if (cw[c] > cq[c]) hurt(B, oB[n], 3, W); else hurt(A, oA[n], 3, W); } }
  }
  // plastic flow: where the crushing pressure is reached the plating gives way at the speed the hulls still close, the softer side more
  if ((W.tick + a.index) % 2 === 0) { let m = 0; for (let c = 0; c < nC; c++) ck[c] |= cj[c] >= 0.35 * cm[c] && (cv[c] < -0.12 || sl[c] > 0) ? 2 : 0;
    for (let c = 0; c < nC && m < 7; c++) { if (!ck[c] || ck[c] > 3) continue; const f = c * 3, x = cp[f], y = cp[f + 1], z = cp[f + 2]; m++; let push = 0, cnt = 0; const rad = Math.max(3.2 * Math.max(ca, cb), 3 * ca); // neighbours within the same dent share it
      for (let e = c; e < nC; e++) if (ck[e] && ck[e] < 4 && len3(cp[e * 3] - x, cp[e * 3 + 1] - y, cp[e * 3 + 2] - z) < rad * 0.8) { const cl = Math.max(0, -approach(a, b, e * 3)); push = Math.max(push, ck[e] & 1 ? cl + 0.05 : Math.max(0, -cv[e]) * 0.2 * (cj[e] / (cm[e] + 1e-9))); push = Math.max(push, 0.06 * sl[e]); ck[e] |= 4; cnt++; }
      const d = Math.min(push * dt * 2, 0.6), A2 = cw[c] ** 2, B2 = cq[c] ** 2, u = B2 / (A2 + B2); if (d < 5e-4) continue;
      a.velAt(x, y, z, va); b.velAt(x, y, z, vb); let tx = vb[0] - va[0], ty = vb[1] - va[1], tz = vb[2] - va[2]; { const q = tx * cn[f] + ty * cn[f + 1] + tz * cn[f + 2]; tx -= q * cn[f]; ty -= q * cn[f + 1]; tz -= q * cn[f + 2]; const l = len3(tx, ty, tz), k = l > .2 && !ice ? Math.min(DRAG * d, l * dt) / l : 0; tx *= k; ty *= k; tz *= k; } // plating is dragged along with whatever slides past it: folds lie over in the direction of the blow
      for (const [V, o, g, w] of [[A, a, 1, u], [B, b, -1, 1 - u]]) { if (V.hull.ice || w * d < 3e-4) continue; V.toRest(o, x, y, z, a3); dirToLocal(o.M, (cn[f] * d + tx) * g * w, (cn[f + 1] * d + ty) * g * w, (cn[f + 2] * d + tz) * g * w, b3); const long = Math.abs(b3[0]) > .6 * len3(b3[0], b3[1], b3[2]); if (long && !ice && !same) { b3[0] *= 1.3; b3[1] *= 1.3; b3[2] *= 1.3; } V.dentAt(a3[0], a3[1], a3[2], b3[0], b3[1], b3[2], rad, (W.tick >> 1) % 3 === 0 ? o : null);
        if (!ice && !same && m < 4 && (W.tick >> 1) % 4 === 1 && long) V.crumple(a3[0], a3[1], a3[2], b3[0], rad * 1.6); // a bow is pushed together lengthwise
        if (!ice && m < 2 && (W.tick >> 1) % 8 === 1 && Math.abs(b3[0]) < .6 * len3(b3[0], b3[1], b3[2])) V.dishAt(a3[0], a3[1], a3[2], b3[0], b3[1], b3[2], rad * 2.4 + 4); } /* frames and decks pull the plating round the blow in with them: a wide shallow dish round the tear */ } }
  if (sat) for (let n = 0; n < nO; n++) { // what cannot fold any further is crushed
    const c = oC[n]; if (!(ck[c] & 1)) continue; const v = oA[n], w = oB[n], sp = Math.min(Math.max(-cv[c], 0) + 0.35 * sl[c], 20), amt = sp * dt * 1.5 / Math.min(ca, cb) * 255 + 6, A2 = cw[c] ** 2, B2 = cq[c] ** 2, u = B2 / (A2 + B2), kA = ice || same ? 1 : folded(A, v), kB = ice || same ? 1 : folded(B, w); hurt(A, v, amt * u * kA, W, !ice); hurt(B, w, amt * (1 - u) * Math.min(1, ca / cb) * kB, W, !ice);
  }
  const f = bi * 3, dv = Jt / Math.min(a.mass, b.mass), key = pk, last = W.hitTime.get(key) || -1; a.contactJ = b.contactJ = Jt;
  if ((sat || dv > 0.12) && W.time - last > 0.18 && (cv[bi] < -0.15 || sl[bi])) { W.hitTime.set(key, W.time); const st = clamp(-cv[bi] * 0.08 + sat * 0.05, 0.05, 1.5); let g = f; if (sat) for (let n = 0, e = W.tick % nC; n < nC; n++, e = (e + 1) % nC) if (ck[e] & 1) { g = e * 3; break; } /* sparks and fragments come from the whole length that is grinding, not from one spot */ W.emit('impact', [cp[g], cp[g + 1], cp[g + 2]], st, [cn[g], cn[g + 1], cn[g + 2]]); if (sat) { b.velAt(cp[g], cp[g + 1], cp[g + 2], va); W.scatter([cp[g], cp[g + 1], cp[g + 2]], va, 1 + (sat > 6 ? 1 : 0), ca, ice ? 8 : 1); } }
}
const rattle = b => b.solids < 900 && b.shake > 4 ? Math.min(0.25, (b.shake - 4) * 0.02) : 0; // loose wreckage that chatters on its corners loses its energy to the ground and to what it lies against
function folded(V, v) { const { nx, ny } = V.bp, D = V.dentDims, e = 3 * (((v % nx) >> 1) + D[0] * ((((v / nx) | 0) % ny >> 1) + D[1] * (((v / (nx * ny)) | 0) >> 1))), d = V.dent, l = len3(d[e], d[e + 1], d[e + 2]) / V.dentMax; return 0.22 + 0.9 * l * l; }
const seam = (i, r, k) => { const q = Math.sin(i * 12.9898 + r * 78.233 + k * 37.719) * 43758.5453; return q - Math.floor(q); };
function hurt(V, v, a, W, split = false) {
  const nx = V.bp.nx, i = v % nx, r = (v / nx) | 0; if (split) { const f = i / 7 + seam(r >> 1, 0, 1) * 9, g = Math.floor(f), t = f - g, s = seam(g, r >> 1, 2) * (1 - t) + seam(g + 1, r >> 1, 2) * t; a *= 0.45 + 1.1 * s; } // some lengths of plate hold on longer than their neighbours: they are left standing in the hole as tongues
  const w = a | 0, f = w + (W.random() < a - w ? 1 : 0); if (!(f > 0) || !V.damage(v, f) || !split || V.bp.mat[v] !== 1) return;
  // plating splits along its seams: here and there a tear runs on well past the edge of the blow, mostly it only nicks the next plate
  for (const d of [-1, 1]) { const q = seam(i >> 2, r >> 1, d + 5), n = q > 0.93 ? 6 : q > 0.8 ? 3 : q > 0.55 ? 1 : 0; for (let k = 1; k <= n && i + d * k >= 0 && i + d * k < nx; k++) if (V.bp.mat[v + d * k] === 1 && V.integrity[v + d * k]) V.damage(v + d * k, 255 - k * 25); }
}
const pairKey = (A, B) => Math.min(A.id, B.id) * 4096 + Math.max(A.id, B.id);
// ice sliding along plating works on a few rivets and seams at a time: it tears at a small part of the crushing pressure
let slide = 0; const sl = new Float64Array(MC);
function tear(a, b, f, hA, hB) { a.velAt(cp[f], cp[f + 1], cp[f + 2], va); b.velAt(cp[f], cp[f + 1], cp[f + 2], vb); const x = va[0] - vb[0], y = va[1] - vb[1], z = va[2] - vb[2], n = x * cn[f] + y * cn[f + 1] + z * cn[f + 2]; slide = Math.sqrt(Math.max(0, x * x + y * y + z * z - n * n)); sl[f / 3] = hA.ice !== hB.ice && slide > 1.5 ? slide : 0; return sl[f / 3] > 0; }
function approach(a, b, f) { a.velAt(cp[f], cp[f + 1], cp[f + 2], va); b.velAt(cp[f], cp[f + 1], cp[f + 2], vb); return (va[0] - vb[0]) * cn[f] + (va[1] - vb[1]) * cn[f + 1] + (va[2] - vb[2]) * cn[f + 2]; }

const NB = 240, tb = new Int32Array(NB), td = new Float64Array(NB), tpnt = new Float64Array(NB * 3), tj = new Float64Array(NB), tu = new Int32Array(NB);
// a corner may sink until it stands 6 cm in the mud, and is pushed up when deeper than 12: the corners that carry a wreck stay the same ones
const bedSpeed = (d, dt) => d < 0.06 ? (d - 0.06) * 0.3 / dt : Math.min(0.25, Math.max(0, d - 0.12) * 0.6);
export function terrainContact(W, A, a, dt) {
  if (a.asleep || a.pending || a.wMinY > a.gtMax + 0.5) return; const h = A.hull, M = a.M, L = a.chunks, m1 = M[1], m5 = M[5], m9 = M[9], A1 = Math.abs(m1), A5 = Math.abs(m5), A9 = Math.abs(m9); let used = 0; tb.fill(-1);
  const bw = Math.max(1, Math.ceil(h.bnx / 48)), bent = A.bendMax > 0.05; let maxd = 0;
  for (let n = 0; n < L.length; n++) {
    const q = L[n]; if (A.cS[q] <= 0) continue; const sq = h.st[q] * 3, x = h.cx[q], y = bent ? h.cy[q] + A.bend[sq] : h.cy[q], z = bent ? h.cz[q] + A.bend[sq + 1] : h.cz[q], wy = m1 * x + m5 * y + m9 * z + M[13] - (A1 * h.ex[q] + A5 * h.ey[q] + A9 * h.ez[q]); if (wy > a.gtMax + 0.1) continue;
    const wx = M[0] * x + M[4] * y + M[8] * z + M[12], wz = M[2] * x + M[6] * y + M[10] * z + M[14], d = a.grid(a.gt, wx, wz) - wy; if (d <= -0.1) continue; if (d > maxd) maxd = d;
    const g = ((h.st[q] / bw) | 0) * 5 + clamp(Math.floor((z / h.beam + .5) * 5), 0, 4); if (g >= NB) continue; if (tb[g] < 0) { tu[used++] = g; td[g] = -1; } if (d > td[g]) { td[g] = d; tb[g] = q; tpnt[g * 3] = wx; tpnt[g * 3 + 1] = wy; tpnt[g * 3 + 2] = wz; tj[g] = 0; }
  }
  if (!used) return; const e = Math.max(a.gdu, 2), mu = 0.45, foot = (h.B * A.bp.cell) ** 2 * bw; let hit = 0, hx = 0, hy = 0, hz = 0, nX = 0, nY = 0, nZ = 0;
  const g0 = tu[0] * 3; { const x = a.pos[0], z = a.pos[2]; nX = a.grid(a.gt, x - e, z) - a.grid(a.gt, x + e, z); nZ = a.grid(a.gt, x, z - e) - a.grid(a.gt, x, z + e); nY = 2 * e; const l = len3(nX, nY, nZ); nX /= l; nY /= l; nZ /= l; }
  for (let it = 0; it < 4; it++) for (let u = 0; u < used; u++) {
    const g = tu[u], f = g * 3, x = tpnt[f], y = tpnt[f + 1], z = tpnt[f + 2]; a.velAt(x, y, z, va); const vn = va[0] * nX + va[1] * nY + va[2] * nZ; if (it === 0 && -vn > hit) { hit = -vn; hx = x; hy = y; hz = z; }
    const old = tj[g], J = clamp(old - (vn - bedSpeed(td[g], dt)) * 0.7 / a.k(x, y, z, nX, nY, nZ), 0, 1.2e7 * foot * dt * (1 + Math.max(0, td[g]))), d = J - old; tj[g] = J; if (d) a.impulse(x, y, z, nX * d, nY * d, nZ * d);
    if (J > 0) { a.velAt(x, y, z, va); const vv = va[0] * nX + va[1] * nY + va[2] * nZ; let tx = va[0] - vv * nX, ty = va[1] - vv * nY, tz = va[2] - vv * nZ; const s = len3(tx, ty, tz); if (s > 1e-5) { tx /= s; ty /= s; tz /= s; const F = Math.min(mu * J * 0.5, 0.6 * s / a.k(x, y, z, tx, ty, tz) / used); a.impulse(x, y, z, -tx * F, -ty * F, -tz * F); } }
  }
  if (a.radius < 60) { const k = 1 - Math.min(0.5, 4 * dt * (1 - a.radius / 60) + rattle(a)); for (let r = 0; r < 3; r++) a.ang[r] *= k; } // mud soaks up the rocking of small wreckage
  const lw = a.bedLoad = Math.max(clamp((len3(a.vel[0], a.vel[1], a.vel[2]) - 0.5) / 2.5, 0, 1) * (a.wMaxY < 0 ? 0.3 : 1), (a.bedLoad || 0) * (1 - dt / 8)); // soft beds spread a resting ship's weight: only a moving one is loaded at the point of contact
  if (lw > 0) for (let u = 0; u < used; u++) { const g = tu[u], f = g * 3; if (tj[g] > 0) A.load(a, tpnt[f], tpnt[f + 1], tpnt[f + 2], nX * tj[g] * lw, nY * tj[g] * lw, nZ * tj[g] * lw); }
  if (maxd > 1.5) a.pos[1] += Math.min(0.12, (maxd - 1.5) * 0.08);
  if (hit > 1.2) { // crush the parts below the bed
    const amt = hit * dt / A.bp.cell * 255 * 0.8, b = h.box; let deep = -1, dd = 0; for (let u = 0; u < used; u++) if (tj[tu[u]] > dd) { dd = tj[tu[u]]; deep = tu[u]; } if (deep >= 0 && !h.ice) { const f = deep * 3; A.toRest(a, tpnt[f], tpnt[f + 1], tpnt[f + 2], a3); const s = Math.min(0.5, hit * dt * 0.8); a.velAt(tpnt[f], tpnt[f + 1], tpnt[f + 2], va); const q = va[0] * nX + va[1] * nY + va[2] * nZ, ux = va[0] - q * nX, uy = va[1] - q * nY, uz = va[2] - q * nZ, l = len3(ux, uy, uz), g = l > .3 ? -Math.min(BED * s, l * dt) / l : 0; /* the bed holds the bottom plates back */ dirToLocal(M, nX * s + ux * g, nY * s + uy * g, nZ * s + uz * g, b3); A.dentAt(a3[0], a3[1] + A.bp.cell * .5, a3[2], b3[0], b3[1], b3[2], 5 * A.bp.cell, W.tick % 3 === 0 ? a : null); }
    const { nx, ny } = A.bp; let n = 0;
    for (let u = 0; u < used && n < 24; u++) { const q = tb[tu[u]]; if (td[tu[u]] < 0.3 * A.bp.cell) continue; n++; const p = q * 6; for (let k = b[p + 2]; k <= b[p + 5]; k++) for (let j = b[p + 1]; j <= b[p + 4]; j++) for (let i = b[p]; i <= b[p + 3]; i++) { const v = i + nx * (j + ny * k); if (!A.integrity[v] || A.owner[v] !== a.index) continue; const O = A.bp.origin, c = A.bp.cell, y = m1 * (O[0] + (i + .5) * c) + m5 * (O[1] + (j + .5) * c) + m9 * (O[2] + (k + .5) * c) + M[13]; if (y < tpnt[tu[u] * 3 + 1] + td[tu[u]]) A.damage(v, amt | 0); } }
    if (W.time - (a.lastBed || -9) > 0.25) { a.lastBed = W.time; W.emit('impact', [hx, hy, hz], clamp(hit * 0.1, 0.1, 1.5), [nX, nY, nZ]); }
  }
}
