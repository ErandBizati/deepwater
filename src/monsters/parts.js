// What is drawn on a ship but is not part of her voxels: rails, chairs, umbrellas, slides, boats, davits, balconies. The ship says which empty cells hold such parts (bp.parts, made from her
// own drawing, no sizes per ship) and stops drawing them where V.swept is set. Here a monster breaks what it goes through, and what has lost its hold comes down. No three.js.
const L = [0, 0, 0], W = [0, 0, 0], O3 = [0, 0, 0], Q = new Int32Array(6000), S = { n: 0, x: 0, y: 0, z: 0 };
/** How many parts still stand in every block of 4 x 4 x 4 cells of a ship: most blocks have none, or none any more. */
const LEFT = new WeakMap(); function left(V) {
  let e = LEFT.get(V); if (e && e.G === V.swept) return e; const bp = V.bp, { nx, ny, nz } = bp, P = bp.parts, X = nx + 3 >> 2, Y = ny + 3 >> 2, Z = nz + 3 >> 2, N = new Uint8Array(X * Y * Z), G = V.swept; for (let k = 0, v = 0; k < nz; k++) for (let j = 0; j < ny; j++) { const o = X * ((j >> 2) + Y * (k >> 2)); for (let i = 0; i < nx; i++, v++) if (P[v] === 1 && !(G && G[v])) N[o + (i >> 2)]++; } LEFT.set(V, e = { G, N, X, Y }); return e;
}
const gone = (V, e, i, j, k, v) => { if (!V.swept) e.G = V.swept = new Uint8Array(V.bp.mat.length); V.swept[v] = 1; e.N[(i >> 2) + e.X * ((j >> 2) + e.Y * (k >> 2))]--; };
/** Every drawn part within r of a point of the intact ship is gone. S.n: how many cells of parts, S.x y z: their middle. */
function clear(V, x, y, z, r, seeds) {
  const bp = V.bp, P = bp.parts, { nx, ny, nz, cell: c, origin: O } = bp, k = 1 / c; x = (x - O[0]) * k - .5; y = (y - O[1]) * k - .5; z = (z - O[2]) * k - .5; r *= k; S.n = 0; const i0 = Math.max(0, Math.ceil(x - r)), i1 = Math.min(nx - 1, Math.floor(x + r)), j0 = Math.max(0, Math.ceil(y - r)), j1 = Math.min(ny - 1, Math.floor(y + r)), k0 = Math.max(0, Math.ceil(z - r)), k1 = Math.min(nz - 1, Math.floor(z + r)); if (i0 > i1 || j0 > j1 || k0 > k1) return 0;
  const e = left(V), N = e.N; let n = 0, sx = 0, sy = 0, sz = 0, a0 = 1e9, a1 = -1, b0 = 1e9, b1 = -1, c0 = 1e9, c1 = -1; const rr = r * r;
  for (let C = k0 >> 2; C <= k1 >> 2; C++) for (let B = j0 >> 2; B <= j1 >> 2; B++) for (let A = i0 >> 2, o = A + e.X * (B + e.Y * C); A <= i1 >> 2; A++, o++) { if (!N[o]) continue;
    for (let q = Math.max(k0, C << 2), qe = Math.min(k1, (C << 2) + 3); q <= qe; q++) for (let j = Math.max(j0, B << 2), je = Math.min(j1, (B << 2) + 3); j <= je; j++) { const s = (q - z) ** 2 + (j - y) ** 2; if (s > rr) continue; for (let i = Math.max(i0, A << 2), ie = Math.min(i1, (A << 2) + 3), v = i + nx * (j + ny * q); i <= ie; i++, v++) { if (P[v] !== 1 || s + (i - x) ** 2 > rr || V.swept && V.swept[v]) continue; gone(V, e, i, j, q, v); n++; sx += i; sy += j; sz += q; if (seeds.length < 400) seeds.push(v); if (i < a0) a0 = i; if (i > a1) a1 = i; if (j < b0) b0 = j; if (j > b1) b1 = j; if (q < c0) c0 = q; if (q > c1) c1 = q; } } }
  if (!n) return 0; V.mark(a0, b0, c0); V.mark(a1, b1, c1); V.changed = true; S.n = n; S.x = O[0] + (sx / n + .5) * c; S.y = O[1] + (sy / n + .5) * c; S.z = O[2] + (sz / n + .5) * c; return n;
}
/** What hung on the cells just cleared and stands on nothing any more goes as well. Returns the cells that fell (in Q). */
function fall(V, seeds, seen) {
  const bp = V.bp, P = bp.parts, { nx, ny, nz } = bp, nxy = nx * ny, G = V.swept, I = V.integrity; let out = 0; seen.clear();
  for (const s of seeds) { const si = s % nx, sj = (s / nx | 0) % ny, sk = s / nxy | 0; for (let d = 0; d < 27; d++) { const i = si + d % 3 - 1, j = sj + (d / 3 | 0) % 3 - 1, k = sk + (d / 9 | 0) - 1; if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue; const v = i + nx * (j + ny * k); if (P[v] !== 1 || G[v] || seen.has(v)) continue;
    let a = out, z = out, held = false; Q[z++] = v; seen.add(v); while (a < z && !held) { const c = Q[a++], ci = c % nx, cj = (c / nx | 0) % ny, ck = c / nxy | 0; for (let e = 0; e < 27; e++) { const x = ci + e % 3 - 1, y = cj + (e / 3 | 0) % 3 - 1, w = ck + (e / 9 | 0) - 1; if (x < 0 || y < 0 || w < 0 || x >= nx || y >= ny || w >= nz) continue; const o = x + nx * (y + ny * w); if (I[o] || P[o] === 2) { held = true; break; } if (P[o] !== 1 || G[o] || seen.has(o)) continue; if (z >= Q.length) { held = true; break; } seen.add(o); Q[z++] = o; } }
    if (!held) { const E = left(V); for (let e = out; e < z; e++) { const o = Q[e], i = o % nx, j = (o / nx | 0) % ny, k = o / nxy | 0; gone(V, E, i, j, k, o); V.mark(i, j, k); } out = z; } } }
  return out;
}
const SEEN = new Set(), SEEDS = [];
/** One place of a limb: world position p, radius r, velocity v. own: a place to remember what is done already (5 numbers at o), so a limb at rest costs nothing. */
export function plough(M, V, b, x, y, z, r, vx, vy, vz, K = null, o = 0) {
  const bp = V.bp; if (!bp.parts || !b.alive || b.pending) return 0; const A = b.aabb; if (x + r < A[0] - 3 || x - r > A[3] + 3 || y + r < A[1] - 3 || y - r > A[4] + 3 || z + r < A[2] - 3 || z - r > A[5] + 3) return 0; V.toRest(b, x, y, z, L); const c = bp.cell, m = Math.max(.3 * c, .07 * r); r = Math.max(r + m, .9 * c); /* never less than the cell it is in: a thin arm end left the balcony floors whole that it went through */
  if (K) { if (K[o + 3] === b.index + 1 && V.swept) { const u = L[0] - K[o], v = L[1] - K[o + 1], w = L[2] - K[o + 2]; if (u * u + v * v + w * w < m * m) return 0; } K[o] = L[0]; K[o + 1] = L[1]; K[o + 2] = L[2]; K[o + 3] = b.index + 1; }
  SEEDS.length = 0; const n = clear(V, L[0], L[1], L[2], r, SEEDS); if (!n) return 0; const px = S.x, py = S.y, pz = S.z, more = fall(V, SEEDS, SEEN), w = M.G.world; M.count.parts = (M.count.parts || 0) + n + more; M.count.fell = (M.count.fell || 0) + more; V.restToWorld(b, px, py, pz, W); b.velAt(W[0], W[1], W[2], O3);
  const size = Math.min(1.5, Math.max(.18, c * .75)), wood = V.hull.wood ? 9 : 1, lv = w.time, busy = M._pt === undefined || lv < M._pt || lv - M._pt > .05 ? 1 : 0; if (busy) { M._pt = lv; const sp = Math.hypot(vx, vy, vz); w.scatter?.(W.slice(), [O3[0] + vx * .45, O3[1] + 1 + Math.min(4, sp * .12), O3[2] + vz * .45], Math.min(5, 1 + (n >> 2)), size, wood, 2 + Math.min(4, sp * .15)); if (!(lv - (M._ps ?? -9) < .16) || lv < M._ps) { M._ps = lv; w.emit(M.rnd() < .5 ? 'tear' : 'glass', W.slice(), Math.min(1, .2 + n * .04 + sp * .01)); } }
  if (more) { const O = bp.origin, nx = bp.nx, ny = bp.ny, k = Math.min(7, 1 + more / 12 | 0); for (let e = 0; e < k; e++) { const v = Q[Math.floor(e * more / k)]; V.restToWorld(b, O[0] + (v % nx + .5) * c, O[1] + ((v / nx | 0) % ny + .5) * c, O[2] + ((v / (nx * ny) | 0) + .5) * c, W); w.scatter?.(W.slice(), [O3[0] + vx * .2, O3[1], O3[2] + vz * .2], 1, size * 1.5, wood, 1.5); } }
  return n + more;
}
