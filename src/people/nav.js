// Collision columns and walkable graph of one ship, in blueprint-local metres. Pure JS (node and browser).
// The VISIBLE mesh is rasterised into thin vertical columns of solid spans, so feet meet the planking that is drawn and people walk round
// winches, boats and vents without any per-ship data. Every span hangs on a voxel: when that voxel is destroyed the span stops being solid.
const HEAD = 1.86, GAP = 0.45, STEP = 0.34; /* an open boat: under an awning the map makes the cloth .35 m thick, there is more room than it says */ const LOW = 1.6;
export const NONE = -1e9;

/** Generator (yields every few ms of work). mesh = {position, index, info?, vertCell?} from the ship's Mesher, or null to use bare voxels. */
export function* buildNav(bp, mesh, budget = 4) {
  let t0 = now(); const lap = () => now() - t0 > budget;
  const c = bp.cell, sub = Math.max(Math.ceil(c / 0.32), bp.ny * c < 5 ? 2 : 1), r = c / sub, nx = bp.nx * sub + 8, nz = bp.nz * sub + 8, ox = bp.origin[0] - 4 * r, oz = bp.origin[2] - 4 * r, nC = nx * nz;
  const pool = { lo: new Float32Array(1 << 18), hi: new Float32Array(1 << 18), next: new Int32Array(1 << 18), vc: new Int32Array(1 << 18), n: 1 }, head = new Int32Array(nC);
  const grow = () => { for (const k of ['lo', 'hi', 'next', 'vc']) { const a = pool[k], b = new a.constructor(a.length * 2); b.set(a); pool[k] = b; } };
  let cv = -1; const add = (q, lo, hi) => { // merge with a touching span when possible: keeps the lists short
    for (let s = head[q], n = 0; s && n < 12; s = pool.next[s], n++) if (lo <= pool.hi[s] + 0.03 && hi >= pool.lo[s] - 0.03) { if (lo < pool.lo[s]) pool.lo[s] = lo; if (hi > pool.hi[s] + .004) { pool.hi[s] = hi; pool.vc[s] = cv; } return; }
    if (pool.n >= pool.lo.length) grow(); const s = pool.n++; pool.lo[s] = lo; pool.hi[s] = hi; pool.vc[s] = cv; pool.next[s] = head[q]; head[q] = s;
  };
  if (mesh) {
    const P = mesh.position, I = mesh.index, info = mesh.info, ir = 1 / r, A = new Float64Array(36), B = new Float64Array(36), C = new Float64Array(36), D = new Float64Array(36);
    // splits polygon `s` (x,y,z triples) at axis value v: part below goes to a, part above to b
    const split = (s, n, ax, v, a, b) => { let na = 0, nb = 0; for (let i = 0, j = n - 1; i < n; j = i++) { const p = j * 3, q = i * 3, dp = s[p + ax] - v, dq = s[q + ax] - v;
      if ((dp < 0) !== (dq < 0)) { const t = dp / (dp - dq), x = s[p] + (s[q] - s[p]) * t, y = s[p + 1] + (s[q + 1] - s[p + 1]) * t, z = s[p + 2] + (s[q + 2] - s[p + 2]) * t; a[na * 3] = b[nb * 3] = x; a[na * 3 + 1] = b[nb * 3 + 1] = y; a[na * 3 + 2] = b[nb * 3 + 2] = z; na++; nb++; }
      if (dq <= 0) { a[na * 3] = s[q]; a[na * 3 + 1] = s[q + 1]; a[na * 3 + 2] = s[q + 2]; na++; } if (dq >= 0) { b[nb * 3] = s[q]; b[nb * 3 + 1] = s[q + 1]; b[nb * 3 + 2] = s[q + 2]; nb++; } }
      return na | nb << 8; };
    for (let t = 0; t < I.length; t += 3) {
      if ((t & 1023) === 0 && lap()) { yield 0.6 * t / I.length; t0 = now(); }
      const a = I[t] * 3, b = I[t + 1] * 3, d = I[t + 2] * 3; if (info && (info[I[t] * 4 + 3] || info[I[t] * 4] === 16 && Math.max(P[a + 1], P[b + 1], P[d + 1]) - Math.min(P[a + 1], P[b + 1], P[d + 1]) > 1.5)) continue; // moving parts and rigging; railings are wires too, but short
      cv = mesh.vertCell ? mesh.vertCell[I[t]] : -1; const ax = (P[a] - ox) * ir, bx = (P[b] - ox) * ir, cx = (P[d] - ox) * ir, az = (P[a + 2] - oz) * ir, bz = (P[b + 2] - oz) * ir, cz = (P[d + 2] - oz) * ir, ay = P[a + 1], by = P[b + 1], cy = P[d + 1];
      const x0 = Math.floor(Math.min(ax, bx, cx)), x1 = Math.floor(Math.max(ax, bx, cx)), z0 = Math.floor(Math.min(az, bz, cz)), z1 = Math.floor(Math.max(az, bz, cz)); if (!(x0 >= 0 && z0 >= 0 && x1 < nx && z1 < nz)) continue;
      const y0 = Math.min(ay, by, cy), y1 = Math.max(ay, by, cy); if (x0 === x1 && z0 === z1) { add(x0 + nx * z0, y0, y1); continue; }
      let S = A, R = B, n = 3; S[0] = ax; S[1] = ay; S[2] = az; S[3] = bx; S[4] = by; S[5] = bz; S[6] = cx; S[7] = cy; S[8] = cz;
      for (let k = z0; k <= z1; k++) {
        let row = C, nr = n; if (k < z1) { const m = split(S, n, 2, k + 1, C, R); nr = m & 255; n = m >> 8; const w = S; S = R; R = w; } else row = S; if (nr < 3) continue;
        let lo = 1e9, hi = -1e9; for (let i = 0; i < nr; i++) { const x = row[i * 3]; if (x < lo) lo = x; if (x > hi) hi = x; } const i0 = Math.max(0, Math.floor(lo)), i1 = Math.min(nx - 1, Math.floor(hi - 1e-6));
        let W = row, T = D, U = row === C ? E1 : E2, m = nr;
        for (let i = i0; i <= i1; i++) { let cell = W, nc = m; if (i < i1) { const g = split(W, m, 0, i + 1, T, U); cell = T; nc = g & 255; m = g >> 8; const w = W; W = U; U = w === row ? E3 : w; } if (nc < 3) continue;
          let l = 1e9, h = -1e9; for (let j = 0; j < nc; j++) { const y = cell[j * 3 + 1]; if (y < l) l = y; if (y > h) h = y; } add(i + nx * k, l, h); }
      }
    }
  } else for (let k = 0; k < bp.nz; k++) { if (lap()) { yield 0.6 * k / bp.nz; t0 = now(); } for (let i = 0; i < bp.nx; i++) { let j0 = -1; for (let j = 0; j <= bp.ny; j++) { const m = j < bp.ny && bp.mat[i + bp.nx * (j + bp.ny * k)]; if (m && j0 < 0) j0 = j; if (!m && j0 >= 0) { for (let u = 0; u < sub; u++) for (let v = 0; v < sub; v++) add(4 + i * sub + u + nx * (4 + k * sub + v), bp.origin[1] + j0 * c, bp.origin[1] + j * c); j0 = -1; } } } }
  // sort, join narrow gaps (rail bars, slats), pack
  let N = 0; const start = new Int32Array(nC + 1), lo = new Float32Array(pool.n), hi = new Float32Array(pool.n), vox = new Int32Array(pool.n), tl = [], tv = [];
  for (let q = 0; q < nC; q++) { if ((q & 2047) === 0 && lap()) { yield 0.6 + 0.12 * q / nC; t0 = now(); }
    start[q] = N; let s = head[q]; if (!s) continue; let n = 0; for (; s; s = pool.next[s]) { let i = n++; const l = pool.lo[s], h = pool.hi[s]; while (i > 0 && tl[i * 2 - 2] > l) { tl[i * 2] = tl[i * 2 - 2]; tl[i * 2 + 1] = tl[i * 2 - 1]; tv[i] = tv[i - 1]; i--; } tl[i * 2] = l; tl[i * 2 + 1] = h; tv[i] = pool.vc[s]; }
    const x = ox + (q % nx + .5) * r, z = oz + ((q / nx | 0) + .5) * r; let l = tl[0], h = tl[1], c0 = tv[0]; const out = () => { lo[N] = h - l < 0.35 ? h - 0.35 : l; hi[N] = h; vox[N] = c0 >= 0 && bp.mat[c0] ? c0 : hang(bp, x, h, z); N++; };
    for (let i = 1; i < n; i++) { if (tl[i * 2] - h < GAP) { if (tl[i * 2 + 1] > h) { h = tl[i * 2 + 1]; c0 = tv[i]; } } else { out(); l = tl[i * 2]; h = tl[i * 2 + 1]; c0 = tv[i]; } } out(); }
  start[nC] = N; 
  const nav = { r, nx, nz, ox, oz, start, lo: lo.slice(0, N), hi: hi.slice(0, N), vox: vox.slice(0, N) };
  yield 0.75; t0 = now(); nav.boats = mesh ? findBoats(mesh) : []; yield* graph(nav, bp, budget); return nav;
}
const E1 = new Float64Array(36), E2 = new Float64Array(36), E3 = new Float64Array(36), now = () => performance.now();
function hang(bp, x, y, z) { // the voxel that carries this bit of surface: at it, beside it, then below it
  const c = bp.cell, { nx, ny, nz, mat } = bp, i = Math.floor((x - bp.origin[0]) / c), k = Math.floor((z - bp.origin[2]) / c), j = Math.floor((y - 0.02 - bp.origin[1]) / c);
  const at = (a, b, d) => a >= 0 && b >= 0 && d >= 0 && a < nx && b < ny && d < nz && mat[a + nx * (b + ny * d)] ? a + nx * (b + ny * d) : -1; let q;
  for (let s = 0; s < 14; s++) { if ((q = at(i, j - s, k)) >= 0) return q; if (!s && (q = at(i, j + 1, k)) >= 0) return q; if (s < 5) for (let d = 0; d < 8; d++) if ((q = at(i + DX[d], j - s, k + DZ[d])) >= 0) return q; } return -1;
}
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1];

function* graph(nav, bp, budget) { const tall = bp.nx * bp.cell < 14 ? LOW : HEAD;
  let t0 = now(); const lap = () => now() - t0 > budget; const { r, nx, nz, ox, oz, start, lo, hi, vox } = nav, mx = nx >> 1, mz = nz >> 1, s = nav.s = r * 2; nav.mx = mx; nav.mz = mz;
  const nStart = new Int32Array(mx * mz + 1), Y = [], V = [], C = [], sky = [];
  for (let k = 0; k < mz; k++) { if (lap()) { yield 0.8; t0 = now(); } for (let i = 0; i < mx; i++) { nStart[i + mx * k] = Y.length; const q = i * 2 + nx * k * 2;
    for (let p = start[q]; p < start[q + 1]; p++) { const y = hi[p], top = p + 1 < start[q + 1] ? lo[p + 1] : 1e9; if (top - y < tall || nav.boats.length && aboat(nav.boats, ox + (i + .5) * s, y, oz + (k + .5) * s)) continue; let sum = y, ok = true, mn = top;
      for (const o of [1, nx, nx + 1]) { let f = false; for (let g = start[q + o]; g < start[q + o + 1]; g++) if (Math.abs(hi[g] - y) < STEP) { const t = g + 1 < start[q + o + 1] ? lo[g + 1] : 1e9; if (t - hi[g] >= tall) { f = true; sum += hi[g]; mn = Math.min(mn, t); } } if (!f) { ok = false; break; } }
      if (ok && vox[p] >= 0) { Y.push(sum / 4); V.push(vox[p]); C.push(i + mx * k); sky.push(mn - y > 9 ? 1 : 0); } } } }
  nStart[mx * mz] = Y.length; let n = Y.length; const link = new Int32Array(n * 8).fill(-1);
  const find = (i, k, y) => { if (i < 0 || k < 0 || i >= mx || k >= mz) return -1; const q = i + mx * k; for (let a = nStart[q]; a < nStart[q + 1]; a++) if (Math.abs(Y[a] - y) < STEP) return a; return -1; };
  for (let a = 0; a < n; a++) { if ((a & 1023) === 0 && lap()) { yield 0.84; t0 = now(); } const i = C[a] % mx, k = C[a] / mx | 0; for (let d = 0; d < 4; d++) link[a * 8 + d] = find(i + DX[d], k + DZ[d], Y[a]); for (let d = 4; d < 8; d++) if (link[a * 8 + (DX[d] > 0 ? 0 : 1)] >= 0 && link[a * 8 + (DZ[d] > 0 ? 2 : 3)] >= 0) link[a * 8 + d] = find(i + DX[d], k + DZ[d], Y[a]); }
  // connected regions; renumber so each region is contiguous, largest first; drop scraps
  const lab = new Int32Array(n).fill(-1), regs = [], st = []; for (let a = 0; a < n; a++) { if (lab[a] >= 0) continue; const id = regs.length, L = [a]; lab[a] = id; st.push(a); let open = 0; while (st.length) { const b = st.pop(); open += sky[b]; for (let d = 0; d < 4; d++) { const e = link[b * 8 + d]; if (e >= 0 && lab[e] < 0) { lab[e] = id; st.push(e); L.push(e); } } } regs.push({ L, open }); if (lap()) { yield 0.88; t0 = now(); } }
  const small = bp.nx * bp.cell < 40, keep = regs.filter(R => R.L.length * s * s > (small ? bp.nx * bp.cell < 14 ? .25 : 1.2 : 5)).sort((a, b) => b.L.length - a.L.length), map = new Int32Array(n).fill(-1); let m = 0; const regions = [];
  for (const R of keep) { const from = m; for (const a of R.L) map[a] = m++; regions.push({ from, n: R.L.length, area: R.L.length * s * s, open: R.open / R.L.length, outdoor: R.open * s * s > (bp.nx * bp.cell < 14 ? 1.6 : 4), fields: [], goals: [], y: 0 }); }
  const y = new Float32Array(m), v = new Int32Array(m), cell = new Int32Array(m), reg = new Int16Array(m), wall = new Uint8Array(m), li = new Int32Array(m * 8).fill(-1), cover = new Uint8Array(m); regions.forEach((R, i) => reg.fill(i, R.from, R.from + R.n));
  for (let a = 0; a < n; a++) { const b = map[a]; if (b < 0) continue; y[b] = Y[a]; v[b] = V[a]; cell[b] = C[a]; cover[b] = sky[a] ? 0 : 1; for (let d = 0; d < 8; d++) { const e = link[a * 8 + d]; if (e >= 0) li[b * 8 + d] = map[e]; else if (d < 4) wall[b] = 1; } }
  const byCell = new Int32Array(mx * mz + 1), list = new Int32Array(m); for (let a = 0; a < m; a++) byCell[cell[a] + 1]++; for (let q = 0; q < mx * mz; q++) byCell[q + 1] += byCell[q]; { const f = byCell.slice(); for (let a = 0; a < m; a++) list[f[cell[a]]++] = a; }
  Object.assign(nav, { n: m, y, v, cell, reg, wall, link: li, cover, regions, byCell, list });
  // enclosed rooms, roofs and box tops: where nobody strolls. room[] is the blueprint room at chest height (-1 outside)
  const room = nav.room = new Int16Array(m); for (let a = 0; a < m; a++) { const i = Math.floor((nodeX(nav, a) - bp.origin[0]) / bp.cell), j = Math.floor((y[a] + 1.2 - bp.origin[1]) / bp.cell), k = Math.floor((nodeZ(nav, a) - bp.origin[2]) / bp.cell); room[a] = i < 0 || j < 0 || k < 0 || i >= bp.nx || j >= bp.ny || k >= bp.nz ? -1 : bp.room[i + bp.nx * (j + bp.ny * k)]; }
  for (const R of regions) { let e = 0, low = 0, out = 0, cargo = 0, sy = 0; for (let a = R.from; a < R.from + R.n; a++) { sy += y[a]; if (room[a] < 0) out++; if (bp.mat[v[a]] === 9) cargo++; if (!wall[a]) continue; for (let d = 0; d < 4; d++) if (li[a * 8 + d] < 0) { e++; const i = cell[a] % mx + DX[d] * 2, k = (cell[a] / mx | 0) + DZ[d] * 2; if (i < 0 || k < 0 || i >= mx || k >= mz) continue; const q = i + mx * k; for (let t = byCell[q]; t < byCell[q + 1]; t++) if (list[t] !== a && y[list[t]] < y[a] - .5 && y[list[t]] > y[a] - 4.5) { low++; break; } } }
    R.y = sy / R.n; R.out = out / R.n; R.cargo = cargo / R.n; R.roof = low / Math.max(1, e); R.outdoor = R.outdoor && R.out > .25; }
  // shared destinations with distance fields: any number of people can path to one for the price of a lookup
  const cost = new Uint8Array(m); for (let a = 0; a < m; a++) { cost[a] = wall[a] ? 9 : 0; if (!wall[a]) for (let d = 0; d < 4; d++) if (wall[li[a * 8 + d]]) cost[a] = 3; }
  for (const R of regions) { if (R.area < 12) continue; const K = Math.min(R.outdoor ? 12 : 3, 2 + Math.floor(R.area / 220)); let far = R.from; const near = new Uint16Array(R.n).fill(65535);
    for (let g = 0; g < K; g++) { const F = dijkstra(nav, R, far, cost); if (lap()) { yield 0.92; t0 = now(); } if (g === 0) { let b = 0; for (let a = 0; a < R.n; a++) if (F[a] < 65535 && F[a] > b) { b = F[a]; far = R.from + a; } g = -0.5; if (R.first) { g = 0; } R.first = true; if (g < 0) { g = -1; continue; } }
      R.fields.push(F); R.goals.push(far); let b = -1; for (let a = 0; a < R.n; a++) { if (F[a] < near[a]) near[a] = F[a]; if (near[a] < 65535 && near[a] > b && !wall[R.from + a]) { b = near[a]; far = R.from + a; } } } }
  // rails and bulwarks: a waist-high barrier beside the walkway with a drop behind it
  const rails = []; for (let a = 0; a < m; a++) { if ((a & 1023) === 0 && lap()) { yield 0.96; t0 = now(); } if (!wall[a] || !regions[reg[a]].outdoor) continue; const X = ox + (cell[a] % mx + .5) * s, Z = oz + ((cell[a] / mx | 0) + .5) * s;
    for (let d = 0; d < 4; d++) { if (li[a * 8 + d] >= 0) continue; let bar = -1, drop = false; for (let t = 1; t <= 5; t++) { const D = r * (t + .5); const f = topAt(nav, X + DX[d] * D, y[a] + 1.35, Z + DZ[d] * D); if (bar < 0) { if (f > y[a] + .7) bar = D; else if (f < y[a] - 1.8) break; } else if (f < y[a] - 1.8) { drop = true; break; } } if (drop) rails.push(a, d, bar); } }
  nav.rails = Float32Array.from(rails); nav.railN = rails.length / 3;
}
function dijkstra(nav, R, src, cost) { // bucket queue, costs 10 / 14 per half metre
  const F = new Uint16Array(R.n).fill(65535), B = Array.from({ length: 32 }, () => []); F[src - R.from] = 0; B[0].push(src); let left = 1; const { link } = nav;
  for (let d = 0; left > 0 && d < 65000; d++) { const L = B[d & 31]; for (let i = 0; i < L.length; i++) { const a = L[i]; left--; if (F[a - R.from] !== d) continue; for (let e = 0; e < 8; e++) { const b = link[a * 8 + e]; if (b < 0) continue; const g = d + (e < 4 ? 10 : 14) + cost[b]; if (g < F[b - R.from]) { F[b - R.from] = g; B[g & 31].push(b); left++; } } } L.length = 0; } return F;
}
/** Highest surface at or below y in the column over (x,z), ignoring damage. */
export function topAt(nav, x, y, z) { const i = Math.floor((x - nav.ox) / nav.r), k = Math.floor((z - nav.oz) / nav.r); if (i < 0 || k < 0 || i >= nav.nx || k >= nav.nz) return NONE; const q = i + nav.nx * k; let t = NONE; for (let p = nav.start[q]; p < nav.start[q + 1]; p++) { if (nav.hi[p] <= y) t = nav.hi[p]; else if (nav.lo[p] <= y) return y; } return t; }
/** Walkable node under a local point, or -1. */
export function nodeAt(nav, x, y, z, tol = 0.6) { const i = Math.floor((x - nav.ox) / nav.s), k = Math.floor((z - nav.oz) / nav.s); if (i < 0 || k < 0 || i >= nav.mx || k >= nav.mz) return -1; const q = i + nav.mx * k; let b = -1, bd = tol; for (let p = nav.byCell[q]; p < nav.byCell[q + 1]; p++) { const a = nav.list[p], d = Math.abs(nav.y[a] - y); if (d < bd) { bd = d; b = a; } } return b; }
export const nodeX = (nav, a) => nav.ox + (nav.cell[a] % nav.mx + .5) * nav.s, nodeZ = (nav, a) => nav.oz + ((nav.cell[a] / nav.mx | 0) + .5) * nav.s;
export { DX, DZ };
/** Is this spot on a stowed boat or its davits? They swing away, so nobody stands there. */
export const onBoat = (b, x, y, z) => Math.abs(x - b.x) < b.L / 2 + (b.arms ? .6 : .15) && Math.abs(z - b.z) < b.B / 2 + (b.arms ? 1.3 : .15) && y > b.y - b.H / 2 - .1 && y < b.y + b.H / 2 + 3.2;
const aboat = (L, x, y, z) => { for (const b of L) if (onBoat(b, x, y, z)) return true; return false; };
/** Davit boats in a ship mesh: whole runs of boat paint (open boats) or gelcoat (closed craft) at the ship's side. a..b: their vertices, arms: davits that move with them. */
export function findBoats(g) {
  const P = g.position, I = g.info, n = P.length / 3, out = []; if (!I) return out; for (let i = 0, s = -1; i <= n; i++) { const id = i < n ? I[i * 4] : -1, on = id === 0 && I[i * 4 + 2] === 90 || id === 18; if (on && s < 0) s = i; if (on || s < 0) continue; const e = i, L = e - s, a = s; s = -1; const open = I[a * 4] === 0; if (open ? L !== 170 : L < 540 || L > 560) continue;
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let k = a; k < e; k++) for (let c = 0; c < 3; c++) { const v = P[k * 3 + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; } const x = (lo[0] + hi[0]) / 2, y = (lo[1] + hi[1]) / 2, z = (lo[2] + hi[2]) / 2, l = hi[0] - lo[0]; if (l < 6 || l > 14 || hi[1] - lo[1] > 4.5) continue;
    const near = (k, dx, d0, d1, dz) => Math.abs(P[k * 3] - x) < l / 2 + dx && P[k * 3 + 1] > lo[1] - d0 && P[k * 3 + 1] < hi[1] + d1 && Math.abs(P[k * 3 + 2] - z) < (hi[2] - lo[2]) / 2 + dz; let b = e; while (b < n && near(b, .35, .1, open ? .8 : .3, .4)) b++; let q = b; while (open && q < n && near(q, .6, 1.6, 3.2, 1.3)) q++; const arms = q - b > 200; if (arms) b = q; if (b - a > 4000) continue;
    if (Math.abs(z) < 3) continue; let hb = 0; for (let k = 0; k < n; k++) if (Math.abs(P[k * 3] - x) < l / 2 + 1 && P[k * 3 + 1] < lo[1] - .7 && P[k * 3 + 1] > lo[1] - 40 && P[k * 3 + 2] * z > 0) hb = Math.max(hb, Math.abs(P[k * 3 + 2])); const B = hi[2] - lo[2]; hb = Math.min(hb, Math.abs(z) + 6); out.push({ a, b, x, y, z, L: l, B, H: hi[1] - lo[1], open, arms, hb, out: Math.max(.6, hb + B / 2 + .35 - Math.abs(z)) }); i = b - 1; }
  return out; }
