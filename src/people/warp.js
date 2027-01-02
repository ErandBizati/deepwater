// The bend of a ship as people feel it: where a bit of deck is now, which way it leans and how fast it moves.
// Same formula as the drawn hull (src/ship/deform.js bend), sampled once a metre along the ship and only redone while she is bending.
const Z = [0, 0, 0, 0, 0], A = [0, 0, 0, 0, 0], a = [0, 0, 0], b = [0, 0, 0], L = new Float64Array(16), clamp = (x, l, h) => x < l ? l : x > h ? h : x;
export class Warp {
  constructor(V, e) { const bp = V.bp; this.V = V; this.e = e; this.x0 = bp.origin[0]; this.n = Math.ceil(bp.nx * bp.cell) + 2; this.T = new Float32Array(this.n * 5); this.P = new Float32Array(this.n * 5); this.yn = bp.com ? bp.com[1] : bp.ny * bp.cell * .4; this.on = false; this.moving = false; this.dt = 1; }
  update(dt) {
    const V = this.V; if (!(V.bendMax > .02)) { this.on = this.moving = false; return; } if (!(dt > 0) && this.on) return; const D = this.e.view?.deform, G = D && D.on && D.bendAt ? D : null, n = this.n, N = this.P, T = this.T; let ch = false;
    for (let i = 0; i < n; i++) { const x = this.x0 + i, k = i * 5; if (G) G.bendAt(x, A); else { V.bendAt(x + .5, Z); const u = Z[0], v = Z[1]; V.bendAt(x - .5, Z); A[3] = u - Z[0]; A[4] = v - Z[1]; V.bendAt(x, A); } for (let c = 0; c < 5; c++) { if (Math.abs(A[c] - T[k + c]) > 1e-4) ch = true; N[k + c] = A[c]; } }
    this.moving = ch && this.on; this.dt = Math.max(dt, 1e-3); this.on = true; this.T = N; this.P = T;
  }
  at(T, x, o) { const s = clamp(x - this.x0, 0, this.n - 1.001), i = s | 0, f = s - i, k = i * 5; for (let c = 0; c < 5; c++) o[c] = T[k + c] * (1 - f) + T[k + 5 + c] * f; return o; }
  /** Straight-ship point -> where it is now, in the axes of the ship. */
  show(x, y, z, o, T = this.T) { this.at(T, x, A); const c = Math.cos(A[2]), s = Math.sin(A[2]), h = y - this.yn, Y = h * c - z * s, W = h * s + z * c; o[0] = x - A[3] * Y - A[4] * W; o[1] = this.yn + Y + A[0]; o[2] = W + A[1]; return o; }
  /** And back. False when the place is on no part of the bent ship (or at a crease where it cannot be told). */
  rest(x, y, z, o) { let X = x, Y = y, W = z, e = 9; for (let k = 0; k < 8 && e > .02; k++) { this.show(X, Y, W, a); const g = k < 3 ? 1 : .6; X += (x - a[0]) * g; Y += (y - a[1]) * g; W += (z - a[2]) * g; e = Math.abs(x - a[0]) + Math.abs(y - a[1]) + Math.abs(z - a[2]); } o[0] = X; o[1] = Y; o[2] = W; return e < .4; }
  /** Speed of the bending itself, in the axes of the ship. */
  drift(x, y, z, o) { if (!this.moving) { o[0] = o[1] = o[2] = 0; return o; } this.show(x, y, z, a); this.show(x, y, z, b, this.P); for (let k = 0; k < 3; k++) o[k] = (a[k] - b[k]) / this.dt; return o; }
  /** How far from straight at x. */
  slope(x) { this.at(this.T, x, A); return Math.abs(A[3]) + Math.abs(A[4]) + Math.abs(A[2]); }
  /** Rotation of the deck at x, columns in m[0..2], m[4..6], m[8..10]. */
  turn(x, m) {
    this.at(this.T, x, A); let l = 1 / Math.hypot(1, A[3], A[4]); const X = l, Y = A[3] * l, W = A[4] * l; let p = -A[3], q = Math.cos(A[2]), r = Math.sin(A[2]); const d = p * X + q * Y + r * W; p -= d * X; q -= d * Y; r -= d * W; l = 1 / Math.hypot(p, q, r); p *= l; q *= l; r *= l;
    m[0] = X; m[1] = Y; m[2] = W; m[4] = p; m[5] = q; m[6] = r; m[8] = Y * r - W * q; m[9] = W * p - X * r; m[10] = X * q - Y * p; return m;
  }
  /** The deck around one place as a rigid body: fills F.M and F.matrix, exact at (x,y,z). F.velAt includes the bending. */
  rigid(F, body, x, y, z) {
    this.turn(x, L); this.show(x, y, z, a); const X = a[0] - L[0] * x - L[4] * y - L[8] * z, Y = a[1] - L[1] * x - L[5] * y - L[9] * z, W = a[2] - L[2] * x - L[6] * y - L[10] * z;
    for (let t = 0; t < 2; t++) { const m = t ? body.matrix : body.M, o = t ? F.matrix : F.M; for (let c = 0; c < 12; c += 4) for (let r = 0; r < 3; r++) o[c + r] = m[r] * L[c] + m[4 + r] * L[c + 1] + m[8 + r] * L[c + 2]; for (let r = 0; r < 3; r++) o[12 + r] = m[r] * X + m[4 + r] * Y + m[8 + r] * W + m[12 + r]; o[3] = o[7] = o[11] = 0; o[15] = 1; }
    this.drift(x, y, z, a); const m = body.M; for (let r = 0; r < 3; r++) { F.dv[r] = clamp(m[r] * a[0] + m[4 + r] * a[1] + m[8 + r] * a[2], -40, 40); F.vel[r] = body.vel[r] + F.dv[r]; F.ang[r] = body.ang[r]; F.pos[r] = body.pos[r]; } F.body = body; F.index = body.index; F.alive = body.alive; return F;
  }
}
export const THIN = 80; /* of 255: plate this far gone is no longer drawn */
/** Has the plate around this voxel parted? As in dwDamage (src/ship/material.js), without the ragged edge: drawn out past twice its length, or nearly eaten through. */
export function parted(V, v) {
  const I = V.integrity[v]; if (!(I >= THIN)) return true; if (!V.dent || !(V.maxDent > .3)) return false; const { nx, ny, nz, cell } = V.bp, D = V.dentDims, t = V.dent, i = v % nx, j = Math.floor(v / nx) % ny, k = Math.floor(v / (nx * ny)); if (k >= nz) return false;
  const a = Math.min(D[0] - 2, Math.max(0, i - 1 >> 1)), b = Math.min(D[1] - 1, j >> 1), c = Math.min(D[2] - 2, Math.max(0, k - 1 >> 1)); if (a < 0 || c < 0) return false; const q = 3 * (a + D[0] * (b + D[1] * c)), X = q + 3, Z = q + 3 * D[0] * D[1], h = 1 / (2 * cell);
  const x0 = 1 + (t[X] - t[q]) * h, x1 = (t[X + 1] - t[q + 1]) * h, x2 = (t[X + 2] - t[q + 2]) * h, z0 = (t[Z] - t[q]) * h, z1 = (t[Z + 1] - t[q + 1]) * h, z2 = 1 + (t[Z + 2] - t[q + 2]) * h, A = x0 * x0 + x1 * x1 + x2 * x2, B = x0 * z0 + x1 * z1 + x2 * z2, C = z0 * z0 + z1 * z1 + z2 * z2, s = A + C;
  return s + Math.sqrt(Math.max(0, s * s - 4 * (A * C - B * B))) > 9.25; /* 2 lam^2, lam = 2.15 */
}
/** A piece of bent deck that can stand in for a body of the ship. */
export const patch = () => ({ M: new Float64Array(16), matrix: new Float64Array(16), vel: [0, 0, 0], ang: [0, 0, 0], pos: [0, 0, 0], dv: [0, 0, 0], body: null, index: 0, alive: true, velAt(x, y, z, o) { this.body.velAt(x, y, z, o); for (let k = 0; k < 3; k++) o[k] += this.dv[k]; return o; } });
