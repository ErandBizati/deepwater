// Oil on the sea: how the layer moves. No drawing in here. The grid itself (256 x 256 cells of 2.5 m, a window that drifts with wind and current) belongs to
// sim/substanceSlick.js, which also burns it; this file moves what is in it: thick oil runs out by its own weight and thins, a skin only creeps on; the wind lays
// it in long rows, eddies pull it apart, the film runs ahead of the thick oil in lanes, breaking waves beat it under; hulls and land part it; what the sea throws on a beach stays there (stain).
// Unit: "covers". 1 = about 2 cm of crude, closed and black. .02 = brown, .002 = rainbow, .0004 = a silver breath.
export const THIN = 2e-4, OCT = 15; // the picture keeps the thickness as a logarithm: 0 = THIN, 1 = THIN * 2^OCT
const N = 256, C = 2.5, W = N * C, TAU = Math.PI * 2, SN = 1024, SIN = Float32Array.from({ length: SN }, (_, i) => Math.sin(i / SN * TAU)), sin = x => SIN[(x * (SN / TAU) | 0) + 4096 * SN & SN - 1];
const DX = Int8Array.of(1, 1, 0, -1, -1, -1, 0, 1), DZ = Int8Array.of(0, 1, 1, 1, 0, -1, -1, -1);
export class OilFlow {
  constructor(ocean) {
    this.ocean = ocean; this.S = null; this.dep = new Float32Array(N * N).fill(99); this.dx = 1e9; this.dz = 1e9; this.row = 0; this.sol = new Uint8Array(N * N); this.out = new Uint8Array(N * N); // sol: 0 water, 1 land, 2 hull; out: way out of it, one of eight
    this.net = new Float32Array(N * N); this.rag = new Float32Array(N * N); this.lane = new Float32Array(N * N); this.sway = new Float32Array(N * N); this.pat = 0; this.patN = N; this.sx = new Float32Array(N); this.cx = new Float32Array(N); this.stain = new Uint8Array(N * N); this.stX = 0; this.stZ = 0; this.stained = false; this.stainNew = false; this.t = 0; this.ms = 0; this.took = 0; this.job = null; this.todo = 0; this.hulls = [];
  }
  save() { if (!this.stained) return null; const c = []; this.stain.forEach((v, i) => { if (v) c.push(i, v); }); return { x: this.stX, z: this.stZ, c }; }
  load(d) { this.clear(); if (!d) return; this.stX = d.x; this.stZ = d.z; for (let i = 0; i < d.c.length; i += 2) this.stain[d.c[i]] = d.c[i + 1]; this.stained = this.stainNew = true; this.stT = this.t; }
  clear() { this.job = null; this.stain.fill(0); this.stained = false; this.stainNew = true; }
  /** The window has moved to another part of the sea. */
  moved() { this.job = null; this.todo = 6; }
  /** After a move the bed and the pattern are worked out anew, a third in each of the next frames. True while busy. */
  prep(S, wx, wz) { if (!(this.todo > 0)) return false; if (this.todo-- > 3) { if (this.todo === 5) { this.dx = S.x; this.dz = S.z; this.row = N - 1; } this._depth(S, 86); } else { const w = Math.hypot(wx, wz); this.patN = 86; this._pattern(S, w > .1 ? wx / w : 1, w > .1 ? wz / w : 0); } return true; }
  /** Where the camera is, so that the slick next to it is the one that is drawn. */
  eye() { const w = this.ocean.ripples?.win; return w ? [w.x, w.y] : null; }
  /** 0..1: how closed the layer is. */
  at(x, z) { const S = this.S; if (!S || !S.used) return 0; const v = S.at(S.oil, x, z); return v > THIN ? 1 - Math.exp(-1.1 * v) : 0; }
  /** What lies against the hull above this cell, on the nearer side. */
  beside(c, oil) { const g = this.out[c], d = DX[g] + N * DZ[g]; for (let n = 0; n < 40 && this.sol[c] === 2; n++) c += d; return oil[c] || 0; }
  dirtAt(x, z) { if (!this.stained) return 0; const i = Math.floor((x - this.stX) / C + N / 2), j = Math.floor((z - this.stZ) / C + N / 2); return i < 0 || j < 0 || i >= N || j >= N ? 0 : this.stain[i + N * j] / 255; }
  _depth(S, rows = 24) { // the bed under the window; a part of the rows at a time unless the window has jumped
    const o = this.ocean.cpu, x0 = S.x + (.5 - N / 2) * C, z0 = S.z + (.5 - N / 2) * C, far = Math.abs(S.x - this.dx) + Math.abs(S.z - this.dz) > 30; let n = far ? N : rows; this.dx = S.x; this.dz = S.z; if (!o || !o.terrain) return;
    while (n--) { const j = this.row = (this.row + 1) % N, z = z0 + j * C; for (let i = 0; i < N; i++) this.dep[i + N * j] = o.depthAt(x0 + i * C, z); }
  }
  /** Ships at the surface as they lie now: cells under them, and the shorter way out. */
  _hulls(S) {
    const L = this.ocean.rayVessels, H = this.hulls, sol = this.sol; for (const k of H) for (let j = k[2]; j <= k[3]; j++) for (let i = k[0]; i <= k[1]; i++) if (sol[i + N * j] === 2) sol[i + N * j] = 0; H.length = 0; if (!L) return;
    for (const e of L) for (const b of e.vessel.bodies) { if (b.alive === false || H.length >= 24) continue; const A = b.aabb, x = (A[0] + A[3]) / 2, z = (A[2] + A[5]) / 2; if (!(A[4] > -1) || !(A[1] < 1) || A[3] - A[0] < 3) continue;
      const i0 = Math.max(2, Math.floor((A[0] - S.x) / C + N / 2)), i1 = Math.min(N - 3, Math.floor((A[3] - S.x) / C + N / 2)), j0 = Math.max(2, Math.floor((A[2] - S.z) / C + N / 2)), j1 = Math.min(N - 3, Math.floor((A[5] - S.z) / C + N / 2)); if (i0 > i1 || j0 > j1) continue;
      const M = b.matrix, l = Math.hypot(M[0], M[2]), ux = l > .3 ? M[0] / l : 1, uz = l > .3 ? M[2] / l : 0, hl = (b.max[0] - b.min[0]) / 2, hw = (b.max[2] - b.min[2]) / 2, mx = (b.max[0] + b.min[0]) / 2, my = (b.max[1] + b.min[1]) / 2, mz = (b.max[2] + b.min[2]) / 2, ox = M[0] * mx + M[4] * my + M[8] * mz + M[12], oz = M[2] * mx + M[6] * my + M[10] * mz + M[14], roll = l > .3 && M[5] > .3 ? 0 : 1; H.push([i0, i1, j0, j1]);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const X = S.x + (i + .5 - N / 2) * C - ox, Z = S.z + (j + .5 - N / 2) * C - oz, a = (X * ux + Z * uz) / hl, w = -X * uz + Z * ux, q = roll ? w / Math.max(hw, 2) : w / hw; if (Math.abs(a) >= 1 || Math.abs(q) >= 1 - a * a * a * a * a * a) continue; const c = i + N * j; if (sol[c] === 1) continue; sol[c] = 2; const s = w < 0 ? -1 : 1, an = Math.atan2(ux * s, -uz * s); this.out[c] = Math.round(an / TAU * 8) + 8 & 7; } }
  }
  /** What is slow to work out and hardly changes: how unevenly a film runs out, its lanes and the rolls along the wind. They go with the water, so they lie still in the grid; some rows are renewed at each step. */
  _pattern(S, ux, uz) {
    const k3 = TAU / 67, k4 = TAU / 211, kr = TAU / 31, k1 = TAU / 143, k2 = TAU / 37, T = this.t; for (let n = this.patN; n--;) { const j = this.pat = (this.pat + 1) % N, z = (j + S.gj) * C; for (let i = 0; i < N; i++) { const c = i + N * j, x = (i + S.gi) * C, across = z * ux - x * uz, along = x * ux + z * uz, l = .5 + .5 * sin(across * k3 + 1.6 * sin(across * k4 + 1) + .8 * sin(along * .013));
      this.lane[c] = l * l * (.4 + .6 * l); this.sway[c] = sin(across * kr + .9 * sin(along * .021 + T * .02)); this.rag[c] = Math.max(.1, .8 + .42 * (sin(x * k1) + .6 * sin(x * k2 + 2)) * sin(z * k1 + 1.57) + .5 * sin((x + z * .6) * .093 + 1.3 * sin(z * k1))); } } this.patN = 8;
  }
  /** Called by the slick about 8 times a second for the box that holds anything. wx, wz: wind. */
  step(S, h, wx, wz, i0, i1, j0, j1) { this.push(S, h, wx, wz, i0, i1, j0, j1); this.settle(S); }
  /** First half: what flows where. A big slick gets its second half in the next frame. */
  push(S, h, wx, wz, i0, i1, j0, j1) {
    this.job = [h, wx, wz, i0, i1, j0, j1];
    this.S = S; const t0 = performance.now(), a = S.oil, net = this.net, sol = this.sol, dep = this.dep, wind = Math.hypot(wx, wz), ux = wind > .1 ? wx / wind : 1, uz = wind > .1 ? wz / wind : 0; this.t += h; this._depth(S); this._pattern(S, ux, uz); for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) { const c = i + N * j; sol[c] = dep[c] < .12 ? 1 : 0; net[c] = 0; } this._hulls(S);
    // local currents, m/s on top of the drift: rows along the wind (they draw in between two rolls), slow eddies
    const q0 = h / C, q = q0, row = Math.min(.16, .017 * wind), ed = .13 + .014 * Math.min(wind, 15), run = Math.min(.55, .07 * wind) * q0, k1 = TAU / 143, k2 = TAU / 37, T = this.t, ox = S.x - W / 2, oz = S.z - W / 2;
    for (let i = i0 - 1; i <= i1 + 1; i++) { const x = ox + i * C; this.sx[i] = sin(x * k1 + T * .013) + .6 * sin(x * k2 - T * .021 + 2); this.cx[i] = sin(x * k1 + T * .013 + 1.5708) + .6 * sin(x * k2 - T * .021 + 3.5708); }
    for (let j = j0 - 1; j <= j1; j++) { const z = oz + j * C, sz = sin(z * k1 - T * .011) + .6 * sin(z * k2 + T * .017 + 1), cz = sin(z * k1 - T * .011 + 1.5708) + .6 * sin(z * k2 + T * .017 + 2.5708); for (let i = i0 - 1; i <= i1; i++) {
      const c = i + N * j, v = a[c], e = c + 1, d = c + N, ve = a[e], vd = a[d]; if (v < 1e-6 && ve < 1e-6 && vd < 1e-6) continue; if (sol[c]) continue; const rag = this.rag[c], m = row * this.sway[c], vx = (-ed * this.sx[i] * cz - uz * m) * q, vz = (ed * this.cx[i] * sz + ux * m) * q, ahead = run * this.lane[c];
      if (!sol[e]) { const s = (v + ve) * .5, D = Math.max((.062 - 1.1 * s) * rag, .012 + Math.min(.16, .15 * s)), go = vx + ux * ahead * Math.max(0, 1 - s * 9), f = (v - ve) * D + (go > 0 ? v : ve) * go; net[c] -= f; net[e] += f; }
      if (!sol[d]) { const s = (v + vd) * .5, D = Math.max((.062 - 1.1 * s) * rag, .012 + Math.min(.16, .15 * s)), go = vz + uz * ahead * Math.max(0, 1 - s * 9), f = (v - vd) * D + (go > 0 ? v : vd) * go; net[c] -= f; net[d] += f; } } }
    this.took = performance.now() - t0;
  }
  settle(S) {
    if (!this.job) return; const [h, wx, wz, i0, i1, j0, j1] = this.job, t0 = performance.now(), a = S.oil, net = this.net, sol = this.sol, dep = this.dep, ox = S.x - W / 2, oz = S.z - W / 2, wash = Math.max(0, Math.hypot(wx, wz) - 7) * .0011; this.job = null;
    const char = S.char, kc = Math.exp(-h * (.002 + wash)); for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) { const c = i + N * j, r = char[c]; if (!(r > 0)) continue; if (sol[c] === 1) { char[c] = 0; continue; } char[c] = r < 1e-5 ? 0 : r * kc; }
    const keep = Math.exp(-h * (.0010 + wash)), thin = Math.exp(-h * (.006 + 2 * wash));
    for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) { const c = i + N * j; let v = a[c] + net[c]; if (!(v > 0)) { a[c] = 0; continue; } v *= v < .01 ? thin : keep; a[c] = v < 4e-6 ? 0 : v; /* far below what can be seen: a cut any higher stops the front, it gets only a little each step */ }
    // under a hull or on land: out of it. Land keeps its share
    for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) { const c = i + N * j, s = sol[c]; if (!s || !(a[c] > 0)) continue; let v = a[c], x = i, z = j; a[c] = 0;
      if (s === 1) { let g = 0, D = dep[c]; for (let k = 0; k < 8; k++) { const y = dep[c + DX[k] + N * DZ[k]]; if (y > D) { D = y; g = k; } } v -= this._land(ox + (i + .5) * C, oz + (j + .5) * C, v); if (v <= 0) continue; for (let n = 0; n < 6 && sol[x + N * z]; n++) { x = Math.min(N - 3, Math.max(2, x + DX[g])); z = Math.min(N - 3, Math.max(2, z + DZ[g])); } }
      else { const g = this.out[c]; for (let n = 0; n < 40 && sol[x + N * z]; n++) { x += DX[g]; z += DZ[g]; if (x < 3 || z < 3 || x > N - 4 || z > N - 4) break; } }
      const n = x + N * z; if (!sol[n]) a[n] = Math.min(6, a[n] + v); }
    this.ms += (performance.now() - t0 + this.took - this.ms) * .1;
  }
  _land(x, z, v) { // what stays on the shore
    const st = this.stain; if (!this.stained || Math.abs(x - this.stX) > W / 2 || Math.abs(z - this.stZ) > W / 2) { if (this.stained && this.t - (this.stT || 0) < 20) return v; this.stX = Math.round(x / C) * C; this.stZ = Math.round(z / C) * C; st.fill(0); this.stained = true; this.stT = this.t; }
    const i = Math.floor((x - this.stX) / C + N / 2), j = Math.floor((z - this.stZ) / C + N / 2), c = i + N * j, free = (255 - st[c]) / 255 * .5; if (!(free > 0)) return 0; const g = Math.min(v, free), n = Math.min(255, st[c] + Math.max(1, g * 510)); if (n > st[c]) { st[c] = n; this.stainNew = true; } return g;
  }
}
