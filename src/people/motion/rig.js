// The standard skeleton (DESIGN3.md). Pure data, no three. STABLE: character models, ragdolls and motion all rely on it. rig.json is the same data for Blender (written by test/motion-rig.mjs).
// Model frame: metres, facing +x, y up, right hand side = +z, LEFT = -z. Standing on y = 0. Adult of 1.78 m; other sizes scale the whole figure.
// Rest pose: legs straight down, each arm 35 degrees out from hanging straight down (55 below the horizontal), palms towards the thighs, fingers straight.
// Bone frame (world axes at rest): y runs along the bone to its child. x = hinge axis, the same rule left and right:
//   trunk, neck, head: x = -Z, +x bends FORWARD.   clavicle, upper arm, forearm: +x swings FORWARD (shoulder and elbow flexion).
//   thigh, shin, foot, toe: x = -Z, +x swings BACKWARD (knee flexion +, hip flexion -, foot + = toes down).   hand, fingers: +x closes towards the palm.
// A pose = 4 numbers per bone (x y z w), the LOCAL rotation exactly as in bone.quaternion / a glTF node, plus the position of the hips in the model frame.
// local = REST_LQ * delta, delta = turn about the bone's own axes, so the rest pose is REST_LQ and never identity.
const D = Math.PI / 180, A = 35 * D, sA = Math.sin(A), cA = Math.cos(A);
export const HEIGHT = 1.78, MASS = 76, ARM_ANGLE = A;
// name, parent, head (joint) in the model frame, tail (where y points), reference for the z axis. Side bones are given for the RIGHT (+z) and mirrored.
const F = [1, 0, 0], BACK = [-1, 0, 0], PALM = [0, -sA, -cA]; // z axis references. Palm of the right hand looks at the thigh
const SH = [0, 1.445, .180], arm = d => [SH[0], SH[1] - cA * d, SH[2] + sA * d], UA = .285, FA = .255, EL = arm(UA), WR = arm(UA + FA);
const hand = (d, f) => { const p = arm(UA + FA + d); return [p[0] + f, p[1], p[2]]; }; // d along the arm, f towards the thumb (forward)
const mid = [], side = []; const M = (n, p, h, t, z = F) => mid.push([n, p, h, t, z]), R = (n, p, h, t, z) => side.push([n, p, h, t, z]);
M('hips', null, [0, .965, 0], [0, 1.065, 0]); M('spine1', 'hips', [-.004, 1.045, 0], [-.004, 1.155, 0]); M('spine2', 'spine1', [-.004, 1.155, 0], [-.012, 1.285, 0]); M('spine3', 'spine2', [-.012, 1.285, 0], [-.012, 1.49, 0]);
M('neck', 'spine3', [-.012, 1.49, 0], [.008, 1.585, 0]); M('head', 'neck', [.008, 1.585, 0], [.008, 1.78, 0]); M('jaw', 'head', [.022, 1.632, 0], [.098, 1.578, 0], [0, -1, 0]);
M('eyeL', 'head', [.082, 1.672, -.032], [.182, 1.672, -.032], [0, -1, 0]); M('eyeR', 'head', [.082, 1.672, .032], [.182, 1.672, .032], [0, -1, 0]);
R('clavicle', 'spine3', [.012, 1.452, .022], SH, F); R('upperarm', 'clavicle', SH, EL, F); R('forearm', 'upperarm', EL, WR, F); R('hand', 'forearm', WR, hand(.095, 0), PALM);
R('thumb1', 'hand', hand(.022, .022), hand(.052, .052), PALM); R('thumb2', 'thumb1', hand(.052, .052), hand(.080, .068), PALM); R('thumb3', 'thumb2', hand(.080, .068), hand(.107, .078), PALM);
for (const [n, f, d, a, b, c] of [['index', .030, .092, .042, .026, .021], ['middle', .009, .095, .046, .029, .022], ['ring', -.012, .091, .042, .027, .021], ['pinky', -.031, .083, .033, .020, .019]]) { R(n + '1', 'hand', hand(d, f), hand(d + a, f), PALM); R(n + '2', n + '1', hand(d + a, f), hand(d + a + b, f), PALM); R(n + '3', n + '2', hand(d + a + b, f), hand(d + a + b + c, f), PALM); }
R('thigh', 'hips', [0, .930, .092], [0, .495, .092], BACK); R('shin', 'thigh', [0, .495, .092], [0, .078, .092], BACK); R('foot', 'shin', [0, .078, .092], [.135, .022, .092], [0, -1, 0]); R('toe', 'foot', [.135, .022, .092], [.205, .022, .092], [0, -1, 0]);
R('upperarmTwist', 'upperarm', arm(UA * .5), EL, F); R('forearmTwist', 'forearm', arm(UA + FA * .5), WR, F); R('thighTwist', 'thigh', [0, .7125, .092], [0, .495, .092], BACK);
const rows = [...mid]; for (const s of ['L', 'R']) for (const [n, p, h, t, z] of side) { const k = s === 'L' ? -1 : 1, m = v => [v[0], v[1], v[2] * k]; rows.push([n + s, side.some(q => q[0] === p) ? p + s : p, m(h), m(t), m(z)]); }
export const NAMES = rows.map(r => r[0]), NB = NAMES.length, INDEX = Object.fromEntries(NAMES.map((n, i) => [n, i])), BONE = INDEX;
export const PARENT = Int16Array.from(rows, r => r[1] === null ? -1 : INDEX[r[1]]);
/** Bones in the mirrored body: MIRROR[index of handL] = index of handR. */
export const MIRROR = Int16Array.from(NAMES, n => /L$/.test(n) ? INDEX[n.slice(0, -1) + 'R'] : /R$/.test(n) ? INDEX[n.slice(0, -1) + 'L'] : INDEX[n]);
export const REST_P = new Float64Array(NB * 3), TAIL_P = new Float64Array(NB * 3), LENGTH = new Float64Array(NB); // model frame
export const REST_Q = new Float64Array(NB * 4);  // world (model frame) rotation of every bone at rest
export const REST_LQ = new Float64Array(NB * 4); // local rotation at rest = glTF node rotation
export const OFFSET = new Float64Array(NB * 3);  // joint in the parent's bone frame = glTF node translation (hips: model frame)
{ const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
  rows.forEach(([, , h, t, zr], i) => { const d = [t[0] - h[0], t[1] - h[1], t[2] - h[2]]; LENGTH[i] = Math.hypot(...d); const y = unit(d), x = unit(cross(y, zr)), z = cross(x, y); REST_P.set(h, i * 3); TAIL_P.set(t, i * 3);
    const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2], tr = m00 + m11 + m22; let q;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; } else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; } else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; } else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; } REST_Q.set(q, i * 4); });
  for (let i = 0; i < NB; i++) { const p = PARENT[i]; if (p < 0) { REST_LQ.set(REST_Q.subarray(i * 4, i * 4 + 4), i * 4); OFFSET.set(REST_P.subarray(0, 3), 0); continue; }
    const a = -REST_Q[p * 4], b = -REST_Q[p * 4 + 1], c = -REST_Q[p * 4 + 2], w = REST_Q[p * 4 + 3], x = REST_Q[i * 4], y = REST_Q[i * 4 + 1], z = REST_Q[i * 4 + 2], v = REST_Q[i * 4 + 3]; REST_LQ.set([w * x + a * v + b * z - c * y, w * y - a * z + b * v + c * x, w * z + a * y - b * x + c * v, w * v - a * x - b * y - c * z], i * 4);
    const X = REST_P[i * 3] - REST_P[p * 3], Y = REST_P[i * 3 + 1] - REST_P[p * 3 + 1], Z = REST_P[i * 3 + 2] - REST_P[p * 3 + 2], tx = 2 * (b * Z - c * Y), ty = 2 * (c * X - a * Z), tz = 2 * (a * Y - b * X); OFFSET.set([X + w * tx + b * tz - c * ty, Y + w * ty + c * tx - a * tz, Z + w * tz + a * ty - b * tx], i * 3); } }
// Joint limits in degrees of the delta, [xmin, xmax, ymin, ymax, zmin, zmax]: x = hinge as above, y = twist about the bone, z = sideways. Written for the RIGHT side; the left has y and z mirrored.
const LIM = { hips: [-180, 180, -180, 180, -180, 180], spine1: [-15, 30, -12, 12, -15, 15], spine2: [-15, 25, -15, 15, -15, 15], spine3: [-12, 20, -20, 20, -12, 12], neck: [-30, 30, -40, 40, -22, 22], head: [-30, 30, -40, 40, -20, 20], jaw: [0, 28, -4, 4, -4, 4], eye: [-25, 25, 0, 0, -35, 35],
  clavicle: [-20, 25, -15, 15, -12, 35], upperarm: [-55, 170, -90, 80, -40, 140], forearm: [0, 148, -5, 5, -3, 3], hand: [-70, 80, -85, 85, -22, 32], thumb1: [-20, 45, -25, 25, -25, 40], thumb2: [-8, 55, 0, 0, -6, 6], thumb3: [-12, 75, 0, 0, 0, 0], finger1: [-25, 90, -5, 5, -16, 16], finger2: [0, 105, 0, 0, 0, 0], finger3: [-5, 75, 0, 0, 0, 0],
  thigh: [-125, 25, -45, 40, -25, 48], shin: [0, 145, -8, 8, -3, 3], foot: [-22, 48, -12, 12, -20, 28], toe: [-60, 30, 0, 0, 0, 0], upperarmTwist: [0, 0, -90, 80, 0, 0], forearmTwist: [0, 0, -85, 85, 0, 0], thighTwist: [0, 0, -45, 40, 0, 0] };
const kind = n => n.replace(/[LR]$/, '').replace(/^(index|middle|ring|pinky)/, 'finger');
export const LIMITS = new Float64Array(NB * 6); // radians
NAMES.forEach((n, i) => { const l = LIM[kind(n)].map(v => v * D), left = /L$/.test(n); LIMITS.set(left ? [l[0], l[1], -l[3], -l[2], -l[5], -l[4]] : l, i * 6); });
// Segments for physics: share of body mass, capsule from the joint along +y (from .. to in metres of the 1.78 m body), radius. Bones that are missing here move with their parent. Shares add up to 1.
const SEG = { hips: [.137, -.030, .06, .118], spine1: [.075, .0, .10, .118], spine2: [.090, .0, .12, .125], spine3: [.180, .02, .16, .135], neck: [.018, .0, .085, .058], head: [.064, .055, .12, .088],
  upperarm: [.028, .02, .285, .046], forearm: [.017, .0, .255, .036], hand: [.006, .015, .150, .032], thigh: [.109, .03, .435, .072], shin: [.043, .0, .417, .050], foot: [.012, -.02, .130, .036], toe: [.003, .0, .055, .026] };
export const SEGMENTS = NAMES.flatMap((n, i) => { const s = SEG[kind(n)]; return s ? [{ bone: i, name: n, share: s[0], mass: s[0] * MASS, from: s[1], to: s[2], radius: s[3] }] : []; });
export const PRESS = { foot: { heel: [-.055, .0], ball: [.135, .0], tip: [.205, .0], half: .042 } }; // sole points in the model frame, relative to the ankle (x) and the floor (y)
/** Rest pose into an array of NB * 4. */
export function rest(q) { q.set(REST_LQ); return q; }
