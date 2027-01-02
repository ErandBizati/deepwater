// JS twin of DEFORM_GLSL (material.js): where a point of the intact ship ends up after dents, crumpling and girder bend.
import { BEND_N } from './material.js';
const sat = (v, a, b) => v < a ? a : v > b ? b : v, step3 = (a, b, v) => { const t = sat((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const D0 = [0, 0, 0], D1 = [0, 0, 0], D2 = [0, 0, 0], T1 = [0, 0, 0], T2 = [0, 0, 0], tmp = [0, 0, 0];
export class Deform {
  constructor(view) { this.view = view; const bp = view.bp; this.o = bp.origin; this.c = bp.cell; this.dd = view.dd; this.x0 = 0; this.inv = 1; this.yn = 0; this.on = false; this.table = new Float32Array(BEND_N * 3); }
  dentAt(x, y, z, out) { // trilinear, clamped: same as the 3D texture
    const d = this.view.vessel.dent, [a, b, c] = this.dd, h = 1 / (2 * this.c), o = this.o, u = sat((x - o[0]) * h - .5, 0, a - 1), v = sat((y - o[1]) * h - .5, 0, b - 1), w = sat((z - o[2]) * h - .5, 0, c - 1), i = Math.min(a - 2, u | 0), j = Math.min(b - 2, v | 0), k = Math.min(c - 2, w | 0); out[0] = out[1] = out[2] = 0; if (!d || i < 0 || j < 0 || k < 0) return out; const f = u - i, g = v - j, q = w - k;
    for (let n = 0; n < 8; n++) { const W = (n & 1 ? f : 1 - f) * (n & 2 ? g : 1 - g) * (n & 4 ? q : 1 - q); if (!W) continue; const p = 3 * (i + (n & 1) + a * (j + (n >> 1 & 1) + b * (k + (n >> 2)))); out[0] += d[p] * W; out[1] += d[p + 1] * W; out[2] += d[p + 2] * W; } return out;
  }
  integrityAt(x, y, z) { // 0..1, trilinear over the state volume
    const s = this.view.state, { nx, ny, nz } = this.view.bp, h = 1 / this.c, o = this.o, u = sat((x - o[0]) * h - .5, 0, nx - 1.001), v = sat((y - o[1]) * h - .5, 0, ny - 1.001), w = sat((z - o[2]) * h - .5, 0, nz - 1.001), i = u | 0, j = v | 0, k = w | 0, f = u - i, g = v - j, q = w - k, p = (i + nx * (j + ny * k)) * 4, X = 4, Y = nx * 4, Z = nx * ny * 4;
    const A = s[p] + (s[p + X] - s[p]) * f, B = s[p + Y] + (s[p + X + Y] - s[p + Y]) * f, C = s[p + Z] + (s[p + X + Z] - s[p + Z]) * f, D = s[p + Y + Z] + (s[p + X + Y + Z] - s[p + Y + Z]) * f, E = A + (B - A) * g, F = C + (D - C) * g; return (E + (F - E) * q) / 255;
  }
  /** Dents only. p and n (unit) are changed in place; returns the strain. */
  dent(p, n) {
    const c = this.c, d = this.dentAt(p[0], p[1], p[2], D0), I = this.integrityAt(p[0], p[1], p[2]), curl = 1 - step3(.3, .99, I), dl = Math.hypot(d[0], d[1], d[2]); let st = 0; if (dl < .003 && I >= .98) return 0;
    const ax = Math.abs(n[1]) < .8; let tx, ty, tz; if (ax) { tx = -n[2]; ty = 0; tz = n[0]; } else { tx = 0; ty = n[2]; tz = -n[1]; } let l = Math.hypot(tx, ty, tz) || 1; T1[0] = tx / l; T1[1] = ty / l; T1[2] = tz / l; T2[0] = n[1] * T1[2] - n[2] * T1[1]; T2[1] = n[2] * T1[0] - n[0] * T1[2]; T2[2] = n[0] * T1[1] - n[1] * T1[0];
    const e = c * .9; this.dentAt(p[0] + T1[0] * e, p[1] + T1[1] * e, p[2] + T1[2] * e, D1); this.dentAt(p[0] + T2[0] * e, p[1] + T2[1] * e, p[2] + T2[2] * e, D2); let s1 = 0, s2 = 0; const N0 = n[0], N1 = n[1], N2 = n[2];
    for (let i = 0; i < 3; i++) { D1[i] -= d[i]; D2[i] -= d[i]; s1 += D1[i] * D1[i]; s2 += D2[i] * D2[i]; D1[i] += T1[i] * e; D2[i] += T2[i] * e; } st = Math.min((Math.sqrt(s1) + Math.sqrt(s2)) / e, 1.6);
    let mx = D1[1] * D2[2] - D1[2] * D2[1], my = D1[2] * D2[0] - D1[0] * D2[2], mz = D1[0] * D2[1] - D1[1] * D2[0]; l = Math.hypot(mx, my, mz); if (l > 1e-9) { if (mx * N0 + my * N1 + mz * N2 < 0) l = -l; n[0] = N0 * .08 + mx / l * .92; n[1] = N1 * .08 + my / l * .92; n[2] = N2 * .08 + mz / l * .92; l = Math.hypot(n[0], n[1], n[2]) || 1; n[0] /= l; n[1] /= l; n[2] /= l; }
    const qx = p[0] - this.o[0], qy = p[1] - this.o[1], qz = p[2] - this.o[2], fold = Math.sin(qx * 1.9 / c + qy * 1.1 / c + 1.3 * Math.sin(qy * 1.7 / c + qz * .9 / c)) * st * c * .16 - sat((st - .4) * 1.4, 0, 1) * c * (.34 * Math.abs(Math.sin(qx * 1.7 / c + qy * .45 / c + qz * .8 / c)) + .22 * Math.abs(Math.sin(qy * 1.35 / c - qx * .7 / c + 1.7)) - .2) - curl * (.35 + .35 * Math.sin(qx * 2.1 + qy * 3.3 + qz * 1.7)) * c * .45;
    p[0] += d[0] + N0 * fold; p[1] += d[1] + N1 * fold; p[2] += d[2] + N2 * fold; return st;
  }
  /** Girder bend at x: out = [vertical, lateral, twist, d(vertical)/dx, d(lateral)/dx]. */
  bendAt(x, out) {
    if (!this.on) { out[0] = out[1] = out[2] = out[3] = out[4] = 0; return out; } const t = this.table, s = sat((x - this.x0) * this.inv, 0, BEND_N - 1.001), i = s | 0, f = s - i, A = Math.max(i - 1, 0) * 3, B = i * 3, C = B + 3, E = Math.min(i + 2, BEND_N - 1) * 3;
    for (let k = 0; k < 3; k++) { const a = t[A + k], b = t[B + k], c = t[C + k], e = t[E + k], k1 = .5 * (c - a), k2 = a - 2.5 * b + 2 * c - .5 * e, k3 = .5 * (e - a) + 1.5 * (b - c); out[k] = b + f * (k1 + f * (k2 + f * k3)); if (k < 2) out[3 + k] = (k1 + f * (2 * k2 + 3 * f * k3)) * this.inv; } return out;
  }
  /** Sag of softened steel (heat channel); moves p in place. */
  melt(p, nx, ny, nz) {
    const v = this.view; if (!v.surfOn) return p; const s = v.surf, [a, b, c] = this.dd, h = 1 / (2 * this.c), X = p[0] - this.o[0], Y = p[1] - this.o[1], Z = p[2] - this.o[2], u = sat(X * h - .5, 0, a - 1), w = sat(Y * h - .5, 0, b - 1), t = sat(Z * h - .5, 0, c - 1), i = Math.min(a - 2, u | 0), j = Math.min(b - 2, w | 0), k = Math.min(c - 2, t | 0); if (i < 0 || j < 0 || k < 0) return p; const f = u - i, g = w - j, q = t - k; let T = 0;
    for (let n = 0; n < 8; n++) T += s[4 * (i + (n & 1) + a * (j + (n >> 1 & 1) + b * (k + (n >> 2))))] * (n & 1 ? f : 1 - f) * (n & 2 ? g : 1 - g) * (n & 4 ? q : 1 - q);
    const m = step3(.62, 1, T / 255); if (!m) return p; const C = this.c; p[1] -= m * m * (.55 + .45 * Math.sin(X * .8 / C + 1.2 * Math.sin(Z * .7 / C))) * C * .8; const r = m * C * .12 * Math.sin(Y * 3.1 / C + X * .5 / C); p[0] -= nx * r; p[1] -= ny * r; p[2] -= nz * r; return p;
  }
  bend(p) {
    if (!this.on) return p; const b = this.bendAt(p[0], this._b || (this._b = [0, 0, 0, 0, 0])), cs = Math.cos(b[2]), sn = Math.sin(b[2]), y = p[1] - this.yn, z = p[2], Y = y * cs - z * sn, Z = y * sn + z * cs; p[0] -= b[3] * Y + b[4] * Z; p[1] = this.yn + Y + b[0]; p[2] = Z + b[1]; return p;
  }
  /** Intact-ship point -> visible point, both in the vessel frame (multiply by the body matrix afterwards). */
  point(x, y, z, out, nx = 0, ny = 1, nz = 0) { out[0] = x; out[1] = y; out[2] = z; if (this.view.hurt) { tmp[0] = nx; tmp[1] = ny; tmp[2] = nz; this.dent(out, tmp); } this.melt(out, nx, ny, nz); return this.bend(out); }
}
