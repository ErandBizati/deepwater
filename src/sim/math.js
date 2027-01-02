// Small allocation-free helpers. Matrices are column-major 4x4 (rotation + translation).
export const RHO = 1025, G = 9.81;
export const len2 = (x, y) => Math.sqrt(x * x + y * y), len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z); // Math.hypot allocates
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

export function matFromPose(m, p, q, c) { // world = p + R*(local - c)
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const m0 = 1 - 2 * (y * y + z * z), m1 = 2 * (x * y + w * z), m2 = 2 * (x * z - w * y);
  const m4 = 2 * (x * y - w * z), m5 = 1 - 2 * (x * x + z * z), m6 = 2 * (y * z + w * x);
  const m8 = 2 * (x * z + w * y), m9 = 2 * (y * z - w * x), m10 = 1 - 2 * (x * x + y * y);
  m[0] = m0; m[1] = m1; m[2] = m2; m[3] = 0; m[4] = m4; m[5] = m5; m[6] = m6; m[7] = 0;
  m[8] = m8; m[9] = m9; m[10] = m10; m[11] = 0; m[15] = 1;
  m[12] = p[0] - (m0 * c[0] + m4 * c[1] + m8 * c[2]);
  m[13] = p[1] - (m1 * c[0] + m5 * c[1] + m9 * c[2]);
  m[14] = p[2] - (m2 * c[0] + m6 * c[1] + m10 * c[2]);
}
export function toWorld(m, x, y, z, o) {
  o[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
  o[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  o[2] = m[2] * x + m[6] * y + m[10] * z + m[14]; return o;
}
export function toLocal(m, x, y, z, o) {
  x -= m[12]; y -= m[13]; z -= m[14];
  o[0] = m[0] * x + m[1] * y + m[2] * z; o[1] = m[4] * x + m[5] * y + m[6] * z; o[2] = m[8] * x + m[9] * y + m[10] * z; return o;
}
export function dirToWorld(m, x, y, z, o) {
  o[0] = m[0] * x + m[4] * y + m[8] * z; o[1] = m[1] * x + m[5] * y + m[9] * z; o[2] = m[2] * x + m[6] * y + m[10] * z; return o;
}
export function dirToLocal(m, x, y, z, o) {
  o[0] = m[0] * x + m[1] * y + m[2] * z; o[1] = m[4] * x + m[5] * y + m[6] * z; o[2] = m[8] * x + m[9] * y + m[10] * z; return o;
}
export function integrateQuat(q, w, dt) { // exact rotation by |w|dt about w (world frame)
  const a = Math.hypot(w[0], w[1], w[2]) * dt; if (a < 1e-12) return;
  const s = Math.sin(a / 2) / a * dt, dx = w[0] * s, dy = w[1] * s, dz = w[2] * s, dw = Math.cos(a / 2);
  const x = q[0], y = q[1], z = q[2], qw = q[3];
  let nx = dw * x + dx * qw + dy * z - dz * y, ny = dw * y - dx * z + dy * qw + dz * x;
  let nz = dw * z + dx * y - dy * x + dz * qw, nw = dw * qw - dx * x - dy * y - dz * z;
  const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
  q[0] = nx * l; q[1] = ny * l; q[2] = nz * l; q[3] = nw * l;
}
export function nlerp(a, b, t, o) {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  let l = 0; for (let i = 0; i < 4; i++) { o[i] = a[i] * (1 - t) + s * b[i] * t; l += o[i] * o[i]; }
  l = 1 / Math.sqrt(l); for (let i = 0; i < 4; i++) o[i] *= l; return o;
}
export function inv3(a, o) { // symmetric 3x3 stored xx,yy,zz,xy,xz,yz
  const A = a[1] * a[2] - a[5] * a[5], B = a[4] * a[5] - a[3] * a[2], C = a[3] * a[5] - a[4] * a[1];
  const d = 1 / (a[0] * A + a[3] * B + a[4] * C);
  o[0] = A * d; o[1] = (a[0] * a[2] - a[4] * a[4]) * d; o[2] = (a[0] * a[1] - a[3] * a[3]) * d;
  o[3] = B * d; o[4] = C * d; o[5] = (a[3] * a[4] - a[0] * a[5]) * d; return o;
}
const t9 = new Float64Array(9);
export function rotSym(m, s, o) { // o = R * S * R^T, both symmetric 6-vectors
  const xx = s[0], yy = s[1], zz = s[2], xy = s[3], xz = s[4], yz = s[5];
  for (let r = 0; r < 3; r++) {
    const a = m[r], b = m[4 + r], c = m[8 + r];
    t9[r * 3] = a * xx + b * xy + c * xz; t9[r * 3 + 1] = a * xy + b * yy + c * yz; t9[r * 3 + 2] = a * xz + b * yz + c * zz;
  }
  o[0] = t9[0] * m[0] + t9[1] * m[4] + t9[2] * m[8]; o[1] = t9[3] * m[1] + t9[4] * m[5] + t9[5] * m[9];
  o[2] = t9[6] * m[2] + t9[7] * m[6] + t9[8] * m[10]; o[3] = t9[0] * m[1] + t9[1] * m[5] + t9[2] * m[9];
  o[4] = t9[0] * m[2] + t9[1] * m[6] + t9[2] * m[10]; o[5] = t9[3] * m[2] + t9[4] * m[6] + t9[5] * m[10]; return o;
}
export function mulSym(s, x, y, z, o) {
  o[0] = s[0] * x + s[3] * y + s[4] * z; o[1] = s[3] * x + s[1] * y + s[5] * z; o[2] = s[4] * x + s[5] * y + s[2] * z; return o;
}
export function hash3(i, j, k) { // deterministic 0..1
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(k | 0, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise2(x, y, s) {
  const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = hash3(i, j, s), b = hash3(i + 1, j, s), c = hash3(i, j + 1, s), d = hash3(i + 1, j + 1, s);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
const NH = new Float64Array(8), NC = new Float64Array(3).fill(NaN); // the eight corners of the cell noise3 was in last: neighbours mostly ask for the same ones
export function noise3(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), H = NH; let w = z - k, u = x - i, v = y - j; w = w * w * (3 - 2 * w); u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  if (NC[0] !== i || NC[1] !== j || NC[2] !== k) { NC[0] = i; NC[1] = j; NC[2] = k; const l = k + 1; H[0] = hash3(i, j, k); H[1] = hash3(i + 1, j, k); H[2] = hash3(i, j + 1, k); H[3] = hash3(i + 1, j + 1, k); H[4] = hash3(i, j, l); H[5] = hash3(i + 1, j, l); H[6] = hash3(i, j + 1, l); H[7] = hash3(i + 1, j + 1, l); }
  const a = H[0], c = H[2], e = H[4], g = H[6];
  return ((a + (H[1] - a) * u) * (1 - v) + (c + (H[3] - c) * u) * v) * (1 - w) + ((e + (H[5] - e) * u) * (1 - v) + (g + (H[7] - g) * u) * v) * w;
}
