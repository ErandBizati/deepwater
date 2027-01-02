// The human frame: bones, joint offsets, quaternion helpers, forward kinematics, two-bone IK. Pure JS.
// Person frame: +x forward, +y up, +z right. In the reference pose (all quaternions identity) a person stands with arms hanging.
// Joint angles: +z rotation swings a hanging limb forward (hip flexion, elbow flexion, toes up) and bends the trunk BACK; knees flex with -z.
export const B = { pelvis: 0, belly: 1, chest: 2, head: 3, uarmL: 4, farmL: 5, handL: 6, uarmR: 7, farmR: 8, handR: 9, thighL: 10, shinL: 11, footL: 12, thighR: 13, shinR: 14, footR: 15 };
export const NB = 16, PARENT = [-1, 0, 1, 2, 2, 4, 5, 2, 7, 8, 0, 10, 11, 0, 13, 14];
export const HIP = 0.93, LEG1 = 0.43, LEG2 = 0.415, ANKLE = 0.075, ARM1 = 0.285, ARM2 = 0.255, SHOULDER = 1.425;
// joint position in the parent's frame (reference pose); pelvis frame sits at hip height
export const OFF = new Float64Array([0, HIP, 0, 0, .1, 0, 0, .17, 0, .005, .3, 0, 0, .22, -.166, 0, -ARM1, 0, 0, -ARM2, 0, 0, .22, .166, 0, -ARM1, 0, 0, -ARM2, 0, 0, -.01, -.092, 0, -LEG1, 0, 0, -LEG2, 0, 0, -.01, .092, 0, -LEG1, 0, 0, -LEG2, 0]);
// modelling pose: arms and legs spread so the surface can be built cleanly. BIND[b] = joint position, BQ[b] = rotation model -> reference
const A = 0.72, L = 0.1;
export const BQ = new Float64Array(NB * 4), BIND = new Float64Array(NB * 3);
{ for (let b = 0; b < NB; b++) { const s = b >= 4 && b <= 6 ? -A : b >= 7 && b <= 9 ? A : b === 10 || b === 11 ? -L : b === 13 || b === 14 ? L : 0; BQ[b * 4] = Math.sin(s / 2); BQ[b * 4 + 3] = Math.cos(s / 2); // undoes the spread
    const p = PARENT[b]; const t = [0, 0, 0]; if (p < 0) { t[1] = HIP; } else { const q = [-BQ[p * 4], 0, 0, BQ[p * 4 + 3]], o = rot(q, 0, OFF[b * 3], OFF[b * 3 + 1], OFF[b * 3 + 2], [0, 0, 0]); for (let i = 0; i < 3; i++) t[i] = BIND[p * 3 + i] + o[i]; } BIND.set(t, b * 3); } }

export function rot(q, i, x, y, z, o) { const a = q[i], b = q[i + 1], c = q[i + 2], w = q[i + 3], tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x); o[0] = x + w * tx + b * tz - c * ty; o[1] = y + w * ty + c * tx - a * tz; o[2] = z + w * tz + a * ty - b * tx; return o; }
export function mul(a, i, b, j, o, k) { const ax = a[i], ay = a[i + 1], az = a[i + 2], aw = a[i + 3], x = b[j], y = b[j + 1], z = b[j + 2], w = b[j + 3]; o[k] = aw * x + ax * w + ay * z - az * y; o[k + 1] = aw * y - ax * z + ay * w + az * x; o[k + 2] = aw * z + ax * y - ay * x + az * w; o[k + 3] = aw * w - ax * x - ay * y - az * z; }
export function mulInv(a, i, b, j, o, k) { const ax = -a[i], ay = -a[i + 1], az = -a[i + 2], aw = a[i + 3], x = b[j], y = b[j + 1], z = b[j + 2], w = b[j + 3]; o[k] = aw * x + ax * w + ay * z - az * y; o[k + 1] = aw * y - ax * z + ay * w + az * x; o[k + 2] = aw * z + ax * y - ay * x + az * w; o[k + 3] = aw * w - ax * x - ay * y - az * z; } // a^-1 * b
/** Writes joint rotation Rx(abd) Rz(flex) Ry(twist) for bone b into the pose. */
export function joint(P, b, flex, abd = 0, twist = 0) {
  const cx = Math.cos(abd / 2), sx = Math.sin(abd / 2), cz = Math.cos(flex / 2), sz = Math.sin(flex / 2), cy = Math.cos(twist / 2), sy = Math.sin(twist / 2);
  const x = sx * cz, y = -sx * sz, z = cx * sz, w = cx * cz, i = b * 4; P[i] = x * cy - z * sy; P[i + 1] = y * cy + w * sy; P[i + 2] = z * cy + x * sy; P[i + 3] = w * cy - y * sy;
}
export function nlerpQ(a, i, b, j, t, o, k) { const s = a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3] < 0 ? -t : t, u = 1 - t; const x = a[i] * u + b[j] * s, y = a[i + 1] * u + b[j + 1] * s, z = a[i + 2] * u + b[j + 2] * s, w = a[i + 3] * u + b[j + 3] * s, l = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1); o[k] = x * l; o[k + 1] = y * l; o[k + 2] = z * l; o[k + 3] = w * l; }
const v = [0, 0, 0];
/** Local pose (NB quats) + pelvis position/rotation -> global rotations gq and joint positions gp. */
export function fk(P, px, py, pz, gq, gp) {
  for (let i = 0; i < 4; i++) gq[i] = P[i]; gp[0] = px; gp[1] = py; gp[2] = pz;
  for (let b = 1; b < NB; b++) { const p = PARENT[b]; mul(gq, p * 4, P, b * 4, gq, b * 4); rot(gq, p * 4, OFF[b * 3], OFF[b * 3 + 1], OFF[b * 3 + 2], v); gp[b * 3] = gp[p * 3] + v[0]; gp[b * 3 + 1] = gp[p * 3 + 1] + v[1]; gp[b * 3 + 2] = gp[p * 3 + 2] + v[2]; }
}
// quaternion of the frame with y axis = -d (limb direction d) and x axis as close to f as possible
export function limbQ(dx, dy, dz, fx, fy, fz, o, k) {
  let l = 1 / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1); const yx = -dx * l, yy = -dy * l, yz = -dz * l; let d = fx * yx + fy * yy + fz * yz, xx = fx - d * yx, xy = fy - d * yy, xz = fz - d * yz; l = Math.sqrt(xx * xx + xy * xy + xz * xz);
  if (l < 1e-5) { if (Math.abs(yy) < .9) { xx = -yy * yx; xy = 1 - yy * yy; xz = -yy * yz; } else { xx = 1 - yx * yx; xy = -yx * yy; xz = -yx * yz; } l = Math.sqrt(xx * xx + xy * xy + xz * xz); } xx /= l; xy /= l; xz /= l;
  basisQ(xx, xy, xz, yx, yy, yz, o, k);
}
export function basisQ(xx, xy, xz, yx, yy, yz, o, k) { // x and y axes, orthonormal
  const zx = xy * yz - xz * yy, zy = xz * yx - xx * yz, zz = xx * yy - xy * yx, t = xx + yy + zz; let x, y, z, w;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (yz - zy) / s; y = (zx - xz) / s; z = (xy - yx) / s; } else if (xx > yy && xx > zz) { const s = Math.sqrt(1 + xx - yy - zz) * 2; w = (yz - zy) / s; x = s / 4; y = (yx + xy) / s; z = (zx + xz) / s; } else if (yy > zz) { const s = Math.sqrt(1 + yy - xx - zz) * 2; w = (zx - xz) / s; x = (yx + xy) / s; y = s / 4; z = (zy + yz) / s; } else { const s = Math.sqrt(1 + zz - xx - yy) * 2; w = (xy - yx) / s; x = (zx + xz) / s; y = (zy + yz) / s; z = s / 4; }
  o[k] = x; o[k + 1] = y; o[k + 2] = z; o[k + 3] = w;
}
/** Two-bone IK in one global frame. Root (r), target (t), bend hint h (direction the middle joint points toward), lengths a,b.
 *  Writes global rotations of upper and lower bone; f sign: +1 leg (knee toward x axis of limb), -1 arm (elbow away from it). */
export function ik2(rx, ry, rz, tx, ty, tz, hx, hy, hz, a, b, f, o, k1, k2) {
  let dx = tx - rx, dy = ty - ry, dz = tz - rz, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4; const m = (a + b) * 0.995, D = Math.min(m, Math.max(Math.abs(a - b) + .03, d)); dx /= d; dy /= d; dz /= d; const u = hx * dx + hy * dy + hz * dz; hx -= u * dx; hy -= u * dy; hz -= u * dz; let l = Math.sqrt(hx * hx + hy * hy + hz * hz); if (l < 1e-4) { hx = dy; hy = -dx; hz = 0; l = Math.sqrt(hx * hx + hy * hy) || 1; } hx /= l; hy /= l; hz /= l;
  const c = (a * a + D * D - b * b) / (2 * a * D), s = Math.sqrt(Math.max(0, 1 - c * c)), ux = dx * c + hx * s, uy = dy * c + hy * s, uz = dz * c + hz * s, lx = (dx * D - ux * a) / b, ly = (dy * D - uy * a) / b, lz = (dz * D - uz * a) / b; // upper, lower directions
  limbQ(ux, uy, uz, hx * f, hy * f, hz * f, o, k1); limbQ(lx, ly, lz, hx * f + dx * 1e-3, hy * f + dy * 1e-3, hz * f + dz * 1e-3, o, k2);
}
export function identity(P) { P.fill(0); for (let b = 0; b < NB; b++) P[b * 4 + 3] = 1; return P; }
