// Loose rigid objects and wreckage: catalogue, collision shapes, contact solver, flotation, impact damage. Pure JS (runs in node).
//
// Every object is a rigid body. pos/p is its CENTRE OF MASS; size is the full bounding box, whose centre sits at off (object frame).
// Per substep (stepProps): find contacts against hull voxels (dents included), sea bed and other objects; big impacts go to
// world.strike as real kinetic energy; the rest is a soft-step contact solver (4 sub-steps, warm starting, Coulomb friction,
// rolling resistance). Fast objects advance in short hops so nothing tunnels. Calm objects sleep in the frame of the hull they lie on.
import { RHO, G, clamp, integrateQuat, nlerp, toLocal, dirToWorld, len3 } from './math.js';
import { STRIKE } from './damage.js';

// size m (x long, y up), kg; dens = mass / water displaced when fully under; cg = centre of mass from the box centre; q = J to crush one m3;
// parts = [cx,cy,cz, sx,sy,sz] boxes and ell = [cx,cy,cz, rx,ry,rz] ellipsoids from the box centre; frag = J/kg that breaks it; into = look of the pieces
export const KINDS = {
  crate: { size: [1.2, 1.2, 1.2], mass: 420, frag: 75, into: 'plank', n: 9, mu: .5, q: 6e5 },
  barrel: { size: [.6, .9, .6], mass: 90, shape: 'cyl', q: 9e5 },
  lifebuoy: { size: [.76, .14, .76], mass: 5, dens: .35, bounce: .3 },
  container: { size: [6.1, 2.6, 2.44], mass: 14000, dens: .62, leak: .004, q: 3e5, steel: 1, boxy: 1 }, container40: { size: [12.19, 2.6, 2.44], mass: 22000, dens: .58, leak: .004, q: 2.6e5, steel: 1, boxy: 1 },
  lifeboat: { size: [8, 2.2, 2.6], mass: 4200, dens: .28, cg: [0, -.45, 0], frag: 260, into: 'plank', n: 12, q: 3e5 },
  ball: { size: [1.6, 1.6, 1.6], mass: 45, dens: .021, bounce: .72, shape: 'sphere', roll: .012 },

  anvil: { size: [1.24, .62, .5], mass: 620, dens: 7.6, steel: 1, bounce: .18, parts: [[0, -.22, 0, .72, .18, .5], [0, -.04, 0, .34, .2, .28], [.02, .18, 0, 1.2, .26, .3]] },
  safe: { size: [1.1, 1.4, 1.0], mass: 1900, dens: 1.35, leak: .03, steel: 1, bounce: .08 },
  piano: { size: [2.6, 1.02, 1.55], mass: 520, dens: .32, leak: .01, frag: 60, into: 'plank', n: 14, steel: 0, cg: [-.35, .12, 0], q: 2.5e5, mu: .4, parts: [[0, .2, 0, 2.6, .42, 1.55], [-1.05, -.25, .62, .16, .52, .16], [-1.05, -.25, -.62, .16, .52, .16], [1.05, -.25, 0, .16, .52, .16]] },
  car: { size: [4.5, 1.46, 1.84], mass: 1450, dens: .42, leak: .035, steel: 1, wheels: 1, q: 2.4e5, cg: [.1, -.2, 0], parts: [[0, -.2, 0, 4.5, .74, 1.84], [-.25, .42, 0, 2.3, .62, 1.5]] },
  bus: { size: [11.8, 3.15, 2.55], mass: 12500, dens: .27, leak: .012, steel: 1, wheels: 1, q: 1.6e5, cg: [-.4, -.55, 0] },
  train: { size: [20, 4.05, 2.9], mass: 41000, dens: .3, leak: .008, steel: 1, q: 3e5, cg: [0, -.7, 0] },
  wreckingball: { size: [1.7, 1.7, 1.7], mass: 19000, dens: 7.4, steel: 1, bounce: .05, shape: 'sphere', roll: .02, hook: [0, 1.05, 0], chain: 14 },
  boulder: { size: [3.6, 3.3, 3.4], mass: 52000, dens: 2.6, bounce: .1, mu: .7, rock: 1, ell: [[0, 0, 0, 1.8, 1.65, 1.7]] },
  concrete: { size: [2.2, 1.1, 1.1], mass: 6200, dens: 2.35, frag: 190, into: 'stone', n: 10, mu: .65, bounce: .06 },
  girder: { size: [9, .62, .34], mass: 1650, dens: 7.8, steel: 1, bounce: .15, parts: [[0, .27, 0, 9, .08, .34], [0, -.27, 0, 9, .08, .34], [0, 0, 0, 9, .5, .06]] },
  pole: { size: [11, .34, .34], mass: 640, dens: .66, shape: 'cyl', axis: 0, bounce: .2, mu: .5, frag: 520, into: 'plank', n: 7 },
  bowlingball: { size: [.218, .218, .218], mass: 7.2, dens: 1.32, shape: 'sphere', bounce: .25, roll: .008 },
  cannonball: { size: [.3, .3, .3], mass: 105, dens: 7.3, steel: 1, shape: 'sphere', bounce: .15, roll: .01 },
  fridge: { size: [.8, 1.86, .74], mass: 115, dens: .16, leak: .004, steel: 1, q: 2e5, bounce: .1, cg: [0, -.12, 0] },
  toilet: { size: [.72, .82, .42], mass: 42, dens: 1.9, frag: 34, into: 'porcelain', n: 9, cg: [0, -.08, 0], parts: [[.1, -.18, 0, .48, .46, .36], [-.24, .16, 0, .2, .48, .42]] },
  statue: { size: [1.5, 4.2, 1.5], mass: 8800, dens: 2.55, frag: 130, into: 'marble', n: 13, cg: [0, -.6, 0], parts: [[0, -1.72, 0, 1.5, .76, 1.5], [0, .1, 0, .95, 2.9, .85], [0, 1.8, 0, .5, .6, .5]] },
  plane: { size: [8.2, 2.7, 11], mass: 1050, dens: .3, leak: .03, wheels: 1, frag: 420, into: 'panel', n: 14, q: 6e4, cg: [.95, .05, 0], parts: [[.2, 0, 0, 7.6, 1.2, 1.1], [1.1, .72, 0, 1.5, .18, 11], [-3.6, .35, 0, .9, .1, 3.4], [-3.65, .8, 0, .9, 1.1, .1], [1.0, -1.05, 0, 1.2, .6, 2.4]] },
  // deck aircraft that broke loose from a carrier (ship/shipLife.js)
  jet: { size: [17.6, 4.76, 8.6], mass: 14500, dens: .42, leak: .012, wheels: 1, steel: 1, frag: 420, into: 'panel', n: 16, q: 1.2e5, cg: [-.4, -.55, 0], boom: { r: 7, p: .9, at: 260, fuel: .12 }, parts: [[0, -.45, 0, 17.4, 1.35, 2.9], [-1.4, -.27, 0, 4, .14, 8.4], [-6.9, .9, 0, 2, 2.9, 4], [1.5, -1.75, 0, 7, 1.2, 3.3]] },
  jetopen: { size: [17.6, 4.76, 12.4], mass: 14500, dens: .42, leak: .012, wheels: 1, steel: 1, frag: 420, into: 'panel', n: 16, q: 1.2e5, cg: [-.4, -.55, 0], boom: { r: 7, p: .9, at: 260, fuel: .12 }, parts: [[0, -.45, 0, 17.4, 1.35, 2.9], [-1.6, -.3, 0, 3.6, .14, 12.4], [-6.9, .9, 0, 2, 2.9, 4], [1.5, -1.75, 0, 7, 1.2, 3.3]] },
  heli: { size: [17.2, 5.8, 4.2], mass: 7200, dens: .3, leak: .02, wheels: 1, steel: 1, frag: 380, into: 'panel', n: 13, q: 9e4, cg: [2.9, -.75, 0], boom: { r: 5.5, p: .8, at: 260, fuel: .08 }, parts: [[4.1, -1.1, 0, 9, 2.3, 2.3], [-3.7, -.3, 0, 7, .6, .6], [.6, 1, 0, 13, .3, 1.6], [4.4, -2.5, 0, 5, .7, 2.6]] },
  awacs: { size: [16.6, 5.68, 10.2], mass: 20500, dens: .36, leak: .014, wheels: 1, steel: 1, frag: 400, into: 'panel', n: 16, q: 1.1e5, cg: [.6, -.5, 0], boom: { r: 7, p: .9, at: 260, fuel: .14 }, parts: [[0, -.3, 0, 16.4, 2.2, 2.1], [1, .55, 0, 3, .3, 8.2], [-1, 2.4, 0, 7, .7, 7], [-7.4, .6, 0, 1.8, 2.4, 7.4], [2.5, -2.1, 0, 7, 1.4, 6.6]] },
  tank: { size: [9.6, 2.55, 3.6], mass: 56000, dens: 2.1, steel: 1, mu: .6, bounce: .03, cg: [-1.1, -.35, 0], parts: [[-1.15, -.55, 0, 7.3, 1.4, 3.6], [-1.3, .6, 0, 4.4, .95, 2.9], [3.2, .55, 0, 3.2, .2, .2]] },
  duck: { size: [15, 13, 11], mass: 9000, dens: .0125, bounce: .55, mu: .6, cg: [0, -2.6, 0], ell: [[-.6, -2.6, 0, 6.8, 3.9, 5.5], [2.3, 3.2, 0, 3.3, 3.3, 3.3]] },
  hammer: { size: [2.5, 6.6, 1.3], mass: 9500, dens: 5.2, steel: 1, bounce: .08, cg: [0, 2.1, 0], parts: [[0, 2.65, 0, 2.5, 1.3, 1.3], [0, -.65, 0, .3, 5.3, .3]] },
  saw: { size: [3.2, 3.2, .12], mass: 1500, dens: 7.8, steel: 1, shape: 'cyl', axis: 2, bounce: .1, mu: .55, motor: -16, cut: 1 },
  spikes: { size: [2.6, 2.6, 2.6], mass: 7800, dens: 4, steel: 1, bounce: .02, mu: .9, sharp: .22, roll: .3, ell: [[0, 0, 0, .8, .8, .8]], star: 1.3 },
  propane: { size: [3.4, 1.35, 1.2], mass: 1300, dens: .38, steel: 1, cg: [0, -.08, 0], boom: { r: 13, p: 1.5, at: 25 }, q: 9e5, parts: [[0, .05, 0, 3.4, 1.15, 1.15], [0, -.6, 0, 2.2, .15, 1]] },
  fuelbarrel: { size: [.6, .9, .6], mass: 175, dens: .84, steel: 1, shape: 'cyl', boom: { r: 6, p: 1.1, at: 22, fuel: .2 }, q: 9e5 },
  mine: { size: [1.5, 1.5, 1.5], mass: 560, dens: .62, steel: 1, shape: 'sphere', roll: .12, boom: { r: 15, p: 1.7, at: 1.2 }, bounce: .05 },
  anchor: { size: [3.4, 4.4, 1.1], mass: 12500, dens: 7.6, steel: 1, bounce: .05, cg: [0, -.75, 0], parts: [[0, .1, 0, .5, 4.2, .4], [0, -1.75, 0, 3, .8, .5], [0, 1.6, 0, .4, .3, 1.1]] },
  tyre: { size: [2.1, 2.1, .74], mass: 420, dens: 1.15, shape: 'cyl', axis: 2, bounce: .58, mu: .8, roll: .02 },
  magnet: { size: [2.6, 2.8, .8], mass: 7000, dens: 7.4, steel: 1, bounce: .03, cg: [0, .35, 0], parts: [[0, .85, 0, 2.6, 1.1, .8], [-.95, -.5, 0, .7, 1.8, .8], [.95, -.5, 0, .7, 1.8, .8]] },
  blackhole: { size: [1.6, 1.6, 1.6], mass: 1e6, dens: 1, shape: 'sphere', ghost: 1 },
};
const SKIN = .02, SLOP = .008, NS = 4;
const TPL = new Map();
/** Radius factor of a boulder in direction (x,y,z): lumpy, shared by the collision shape and the mesh. */
export function rockR(x, y, z) { return .92 + .07 * Math.sin(x * 3.1 + y * 1.7 + 1) + .06 * Math.sin(y * 4.3 - z * 2.9 + 2) + .05 * Math.sin(z * 5.1 + x * 2.3) - .3 * Math.max(0, x * .62 + y * .7 - z * .35 - .72); }
/** The 14 spike directions of the caltrop ball. */
export const SPIKES = (() => { const a = []; for (const s of [-1, 1]) { a.push([s, 0, 0], [0, s, 0], [0, 0, s]); for (const t of [-1, 1]) for (const u of [-1, 1]) a.push([s * .57735, t * .57735, u * .57735]); } return a; })();

function template(kind, k, size, s) { // collision points, boxes, inertia and flotation samples in the object frame (origin = centre of mass)
  const key = kind + ':' + s, hit = kind === 'debris' ? null : TPL.get(key); if (hit) return hit;
  const shape = k.shape || (k.ell ? 'ell' : 'box'), cg = k.cg || [0, 0, 0], off = [-cg[0] * s, -cg[1] * s, -cg[2] * s], parts = [], pts = [], bs = [], ax = k.axis ?? 1;
  const src = k.parts || (k.ell ? k.ell.map(e => [e[0], e[1], e[2], e[3] * 1.64, e[4] * 1.64, e[5] * 1.64]) : [[0, 0, 0, size[0] / s, size[1] / s, size[2] / s]]);
  for (const p of src) parts.push(p[0] * s + off[0], p[1] * s + off[1], p[2] * s + off[2], p[3] * s / 2, p[4] * s / 2, p[5] * s / 2);
  const nP = parts.length / 6; let r = 0, half = 0;
  if (shape === 'sphere') r = size[0] / 2;
  else if (shape === 'cyl') { r = size[(ax + 1) % 3] / 2; half = size[ax] / 2; }
  else if (shape === 'ell') {
    for (const e of k.ell) { const n = k.star ? 0 : 74; for (let i = 0; i < n; i++) { const y = 1 - 2 * (i + .5) / n, q = Math.sqrt(1 - y * y), a = i * 2.39996, x = Math.cos(a) * q, z = Math.sin(a) * q, f = k.rock ? rockR(x, y, z) : 1; pts.push(e[0] * s + off[0] + x * e[3] * s * f, e[1] * s + off[1] + y * e[4] * s * f, e[2] * s + off[2] + z * e[5] * s * f); } }
    if (k.star) for (const d of SPIKES) for (const t of [k.star, .8]) pts.push(d[0] * t * s, d[1] * t * s, d[2] * t * s);
  } else {
    let area = 0; for (let b = 0; b < nP; b++) { const X = parts[b * 6 + 3], Y = parts[b * 6 + 4], Z = parts[b * 6 + 5]; area += 8 * (X * Y + Y * Z + Z * X); }
    const sp = Math.max(kind === 'debris' ? 2.4 : k.boxy ? 1.2 : .8, Math.sqrt(area / 130));
    for (let b = 0; b < nP; b++) { const c = b * 6, n = [0, 1, 2].map(i => Math.max(1, Math.ceil(parts[c + 3 + i] * 2 / sp))); for (let i = 0; i <= n[0]; i++) for (let j = 0; j <= n[1]; j++) for (let l = 0; l <= n[2]; l++) { if (i % n[0] && j % n[1] && l % n[2]) continue; pts.push(parts[c] + parts[c + 3] * (2 * i / n[0] - 1), parts[c + 1] + parts[c + 4] * (2 * j / n[1] - 1), parts[c + 2] + parts[c + 5] * (2 * l / n[2] - 1)); } }
  }
  // inertia of the boxes about the centre of mass, uniform density
  let V = 0, xx = 0, yy = 0, zz = 0; for (let b = 0; b < nP; b++) { const c = b * 6, X = parts[c + 3], Y = parts[c + 4], Z = parts[c + 5], v = 8 * X * Y * Z; V += v; xx += v * ((Y * Y + Z * Z) / 3 + parts[c + 1] ** 2 + parts[c + 2] ** 2); yy += v * ((X * X + Z * Z) / 3 + parts[c] ** 2 + parts[c + 2] ** 2); zz += v * ((X * X + Y * Y) / 3 + parts[c] ** 2 + parts[c + 1] ** 2); }
  const I = shape === 'sphere' ? [.4 * r * r, .4 * r * r, .4 * r * r] : [xx / V, yy / V, zz / V]; if (shape === 'cyl') { I[ax] = r * r / 2; I[(ax + 1) % 3] = I[(ax + 2) % 3] = r * r / 4 + half * half / 3; }
  // flotation samples: eighths of a box, halves when there are many boxes
  if (shape === 'sphere') bs.push(0, 0, 0, r * .8, r * .8, r * .8, 1);
  else for (let b = 0; b < nP; b++) { const c = b * 6, X = parts[c + 3], Y = parts[c + 4], Z = parts[c + 5], v = 8 * X * Y * Z / V, m = [X, Y, Z];
    if (nP > 2) { const a = X > Y && X > Z ? 0 : Y > Z ? 1 : 2; for (const q of [-.5, .5]) { const e = m.slice(); e[a] /= 2; bs.push(parts[c] + (a === 0 ? q * X : 0), parts[c + 1] + (a === 1 ? q * Y : 0), parts[c + 2] + (a === 2 ? q * Z : 0), e[0], e[1], e[2], v / 2); } }
    else for (let q = 0; q < 8; q++) bs.push(parts[c] + (q & 1 ? .5 : -.5) * X, parts[c + 1] + (q & 2 ? .5 : -.5) * Y, parts[c + 2] + (q & 4 ? .5 : -.5) * Z, X / 2, Y / 2, Z / 2, v / 8); }
  let rad = shape === 'sphere' ? r : shape === 'cyl' ? Math.sqrt(r * r + half * half) : 0; for (let i = 0; i < pts.length; i += 3) rad = Math.max(rad, len3(pts[i], pts[i + 1], pts[i + 2]));
  let thin = 1e9; for (let b = 0; b < nP * 6; b += 6) thin = Math.min(thin, parts[b + 3], parts[b + 4], parts[b + 5]);
  const t = { shape, ax, r, half, off, parts: Float64Array.from(parts), nP, pts: Float64Array.from(pts), iv: [1 / I[0], 1 / I[1], 1 / I[2]], bs: Float64Array.from(bs), nB: bs.length / 7, rad, thin: shape === 'sphere' ? r : thin, hook: k.hook ? k.hook.map(v => v * s) : null };
  if (kind !== 'debris') TPL.set(key, t); return t;
}
const NOK = {};
/** o: { size, mass, scale, quat, ang, mat, dens, life }. scale multiplies lengths; mass follows with its cube. */
export function makeProp(kind, pos, vel, o = {}) {
  const k = KINDS[kind] || NOK, s = o.scale || 1, size = o.size ? o.size.slice() : (k.size || [1, 1, 1]).map(v => v * s), mass = o.mass || (k.mass || 200) * s * s * s, vol = size[0] * size[1] * size[2], q = (o.quat || [0, 0, 0, 1]).slice(), T = template(kind, k, size, o.size ? 1 : s);
  return { kind, pos: pos.slice(), quat: q.slice(), size, vel: (vel || [0, 0, 0]).slice(), ang: (o.ang || [0, 0, 0]).slice(), mat: o.mat || 0, alive: true, mass, scale: s, off: T.off, p: pos.slice(), q, pp: pos.slice(), pq: q.slice(), dens: o.dens || k.dens || clamp(mass / (RHO * vol), .05, 3), leak: k.leak || 0, bounce: k.bounce ?? .12, mu: k.mu || .42, roll: k.roll || 0, rad: T.rad, age: 0, life: o.life || 1e9, wet: 0, still: 0, held: false, sub: 0,
    k, T, pts: T.pts, R: new Float64Array(9), J: new Float64Array(6), f: new Float64Array(6), wp: new Float64Array(84), wB: new Array(12).fill(null), wn: 0, bu: new Int32Array(4), bn: 0, bnn: [0, 1, 0], bb: null, bV: null, jn: 0, zz: false, bed: null, sup: [], floorT: -1e9, fx: 0, fz: 0, tn: [0, 1, 0], sea: -1e9, hurt: 0, dents: null, dentV: 0, hitT: -9, tether: null, motor: k.motor || 0, dead: false, ghost: !!k.ghost, fast: 0, mv: 0, li: 0, ti: 0, si: 0, c0: 0, c1: 0, inHull: 0, fuse: -1, breakNow: false, burnt: 0, sv: [0, 0, 0], sc: null, none: -9, inWas: 0, lag: 1, owed: 0, sheet: 0, tint: undefined, rows: null, near: false, nearT: -99, wallT: -9 };
}

/** Link between the object system and its view: the camera (for culling), extra things to draw { kind, pos, quat, size, ghost } and how many are in use. */
export const eye = { camera: null, extras: [], n: 0 };

// ---------------------------------------------------------------------------------------------------------------- contacts
// D row: 0-2 n (toward A), 3-5 rA, 6-8 rB, 9 sep, 10 kn, 11-13 t1, 14-16 t2, 17 k1, 18 k2, 19 jn, 20 j1, 21 j2, 22 mu1, 23 mu2, 24 rest, 25 approach, 26-28 point, 29 rope flag
const CM = 4096, SW = 30, D = new Float64Array(CM * SW), cA = new Array(CM).fill(null), cB = new Array(CM).fill(null), cT = new Uint8Array(CM), cU = new Int32Array(CM), cV = new Array(CM).fill(null); let nc = 0, steps = NS; // cT: 0 fixed, 1 object, 2 hull, 3 sleeping object (moves, cannot be pushed), 9 gone
const S = { y: 0, nx: 0, ny: 1, nz: 0, vx: 0, vy: 0, vz: 0 }, v3 = [0, 0, 0], l3 = [0, 0, 0], n3 = [0, 0, 0], c3 = [0, 0, 0], ZERO = [0, 0, 0];
const RL = new Float64Array(9), bin = new Int32Array(24), binS = new Float64Array(24);

function frame(P) { // rotation matrix (columns) and inverse inertia in world axes
  const q = P.q, r = P.R, J = P.J, x = q[0], y = q[1], z = q[2], s = q[3], iv = P.T.iv, m = 1 / P.mass; r[0] = 1 - 2 * (y * y + z * z); r[1] = 2 * (x * y + s * z); r[2] = 2 * (x * z - s * y); r[3] = 2 * (x * y - s * z); r[4] = 1 - 2 * (x * x + z * z); r[5] = 2 * (y * z + s * x); r[6] = 2 * (x * z + s * y); r[7] = 2 * (y * z - s * x); r[8] = 1 - 2 * (x * x + y * y);
  const a = iv[0] * m, b = iv[1] * m, c = iv[2] * m; J[0] = a * r[0] * r[0] + b * r[3] * r[3] + c * r[6] * r[6]; J[1] = a * r[1] * r[1] + b * r[4] * r[4] + c * r[7] * r[7]; J[2] = a * r[2] * r[2] + b * r[5] * r[5] + c * r[8] * r[8]; J[3] = a * r[0] * r[1] + b * r[3] * r[4] + c * r[6] * r[7]; J[4] = a * r[0] * r[2] + b * r[3] * r[5] + c * r[6] * r[8]; J[5] = a * r[1] * r[2] + b * r[4] * r[5] + c * r[7] * r[8];
}
function push(P, rx, ry, rz, x, y, z) { const v = P.vel, w = P.ang, J = P.J, m = 1 / P.mass, a = ry * z - rz * y, b = rz * x - rx * z, c = rx * y - ry * x; v[0] += x * m; v[1] += y * m; v[2] += z * m; w[0] += J[0] * a + J[3] * b + J[4] * c; w[1] += J[3] * a + J[1] * b + J[5] * c; w[2] += J[4] * a + J[5] * b + J[2] * c; }
function give(P, rx, ry, rz, x, y, z) { const J = P.J, a = ry * z - rz * y, b = rz * x - rx * z, c = rx * y - ry * x; return 1 / P.mass + J[0] * a * a + J[1] * b * b + J[2] * c * c + 2 * (J[3] * a * b + J[4] * a * c + J[5] * b * c); } // inverse effective mass
function kB(c, x, y, z) { const o = c * SW, B = cB[c]; return cT[c] === 1 ? give(B, D[o + 6], D[o + 7], D[o + 8], x, y, z) : cT[c] === 2 ? B.k(D[o + 26], D[o + 27], D[o + 28], x, y, z) : 0; }
function relVel(c, out) { // velocity of A against B at the contact
  const o = c * SW, A = cA[c], v = A.vel, w = A.ang, ax = D[o + 3], ay = D[o + 4], az = D[o + 5]; let x = v[0] + w[1] * az - w[2] * ay, y = v[1] + w[2] * ax - w[0] * az, z = v[2] + w[0] * ay - w[1] * ax; const B = cB[c];
  if (B) { const V = B.vel, U = B.ang, bx = D[o + 6], by = D[o + 7], bz = D[o + 8]; x -= V[0] + U[1] * bz - U[2] * by; y -= V[1] + U[2] * bx - U[0] * bz; z -= V[2] + U[0] * by - U[1] * bx; } out[0] = x; out[1] = y; out[2] = z;
}
function apply(c, x, y, z) { const o = c * SW, t = cT[c]; push(cA[c], D[o + 3], D[o + 4], D[o + 5], x, y, z); if (t === 1) push(cB[c], D[o + 6], D[o + 7], D[o + 8], -x, -y, -z); else if (t === 2) cB[c].impulse(D[o + 26], D[o + 27], D[o + 28], -x, -y, -z); }
function put(c, x, y, z, nx, ny, nz, sep) { const o = c * SW, p = cA[c].p, B = cB[c]; D[o] = nx; D[o + 1] = ny; D[o + 2] = nz; D[o + 3] = x - p[0]; D[o + 4] = y - p[1]; D[o + 5] = z - p[2]; if (B) { const q = cT[c] === 2 ? B.pos : B.p; D[o + 6] = x - q[0]; D[o + 7] = y - q[1]; D[o + 8] = z - q[2]; } D[o + 9] = sep; D[o + 26] = x; D[o + 27] = y; D[o + 28] = z; }
function add(A, B, type, x, y, z, nx, ny, nz, sep) { if (nc >= CM) return -1; const c = nc++, o = c * SW; D.fill(0, o, o + SW); cA[c] = A; cB[c] = B; cT[c] = type; cV[c] = null; put(c, x, y, z, nx, ny, nz, sep); return c; }

// ---- hull voxels
const dv = [0, 0, 0], ds = [0, 0, 0], hp = [0, 0, 0];
function dentOf(V, x, y, z, o) { // trilinear dent displacement at an undeformed local point; false when there is none near
  const N = V.dentDims, d = V.dent, c2 = V.bp.cell * 2, O = V.bp.origin; let u = (x - O[0]) / c2, v = (y - O[1]) / c2, w = (z - O[2]) / c2, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w); if (i < 0 || j < 0 || k < 0 || i >= N[0] || j >= N[1] || k >= N[2]) return false;
  let q = 3 * (i + N[0] * (j + N[1] * k)); if (!d[q] && !d[q + 1] && !d[q + 2]) return false; u -= .5; v -= .5; w -= .5; i = Math.floor(u); j = Math.floor(v); k = Math.floor(w); u -= i; v -= j; w -= k; o[0] = o[1] = o[2] = 0;
  const X = N[0], XY = X * N[1], a0 = i < 0 ? 0 : i, a1 = i + 1 >= X ? X - 1 : i + 1, b0 = (j < 0 ? 0 : j) * X, b1 = (j + 1 >= N[1] ? N[1] - 1 : j + 1) * X, k0 = (k < 0 ? 0 : k) * XY, k1 = (k + 1 >= N[2] ? N[2] - 1 : k + 1) * XY, u0 = 1 - u, v0 = 1 - v, w0 = 1 - w; let x0 = 0, y0 = 0, z0 = 0;
  for (let e = 0; e < 8; e++) { const t = (e & 1 ? u : u0) * (e & 2 ? v : v0) * (e & 4 ? w : w0); q = 3 * ((e & 1 ? a1 : a0) + (e & 2 ? b1 : b0) + (e & 4 ? k1 : k0)); x0 += d[q] * t; y0 += d[q + 1] * t; z0 += d[q + 2] * t; } o[0] = x0; o[1] = y0; o[2] = z0; return true;
}
// Which points of an object lie in plating of body me. Runs for every point of every loose piece beside a wreck, and nearly all of them touch nothing, so it is one flat loop over numbers: a point (hull axes) is taken
// back to where it was before the plating bent (trilinear, asked twice), then looked up. xyz: the points about the object's centre at l. Hits go to HT (which point) and HV (x y z, then the point before the bending, then 1 if bent).
const PM = 1024, xyz = new Float64Array(PM * 3), HT = new Int32Array(PM), HV = new Float64Array(PM * 7);
function probe(n, lx, ly, lz, O0, O1, O2, c, nx, ny, nz, I, own, me, d, N0, N1, N2) {
  const ic = 1 / c, c2 = c * 2, i2 = c === 1 ? .5 : c === .5 ? 1 : c === .25 ? 2 : 0, nxy = nx * ny, X3 = N0 * 3, XY3 = X3 * N1; let hit = 0;
  for (let t = 0, r = 0; t < n; t++, r += 3) {
    const x = xyz[r], y = xyz[r + 1], z = xyz[r + 2], qx = lx + x + (x > 0 ? SKIN : -SKIN), qy = ly + y + (y > 0 ? SKIN : -SKIN), qz = lz + z + (z > 0 ? SKIN : -SKIN); let i = Math.floor((qx - O0) * ic), j = Math.floor((qy - O1) * ic), k = Math.floor((qz - O2) * ic); if (!(i >= -1 && j >= -1 && k >= -1 && i <= nx && j <= ny && k <= nz)) continue;
    let bent = 0, hx = 0, hy = 0, hz = 0; const di = i >> 1, dj = j >> 1, dk = k >> 1;
    if (di >= 0 && dj >= 0 && dk >= 0 && di < N0 && dj < N1 && dk < N2) { const q = di * 3 + dj * X3 + dk * XY3; if (Math.abs(d[q]) + Math.abs(d[q + 1]) + Math.abs(d[q + 2]) > .012) {
      hx = qx; hy = qy; hz = qz;
      for (let go = 0; go < 2; go++) {
        let u, v, w; if (i2) { u = (hx - O0) * i2; v = (hy - O1) * i2; w = (hz - O2) * i2; } else { u = (hx - O0) / c2; v = (hy - O1) / c2; w = (hz - O2) / c2; } if (!(u >= 0 && v >= 0 && w >= 0 && u < N0 && v < N1 && w < N2)) break; const e = (u | 0) * 3 + (v | 0) * X3 + (w | 0) * XY3; if (d[e] === 0 && d[e + 1] === 0 && d[e + 2] === 0) break;
        u -= .5; v -= .5; w -= .5; const a = u < 0 ? -1 : u | 0, b = v < 0 ? -1 : v | 0, g = w < 0 ? -1 : w | 0; u -= a; v -= b; w -= g; const a0 = a < 0 ? 0 : a * 3, da = a < 0 || a + 1 >= N0 ? 0 : 3, b0 = b < 0 ? 0 : b * X3, db = b < 0 || b + 1 >= N1 ? 0 : X3, g0 = g < 0 ? 0 : g * XY3, dg = g < 0 || g + 1 >= N2 ? 0 : XY3;
        const u0 = 1 - u, v0 = 1 - v, w0 = 1 - w, p0 = u0 * v0, p1 = u * v0, p2 = u0 * v, p3 = u * v, t0 = p0 * w0, t1 = p1 * w0, t2 = p2 * w0, t3 = p3 * w0, t4 = p0 * w, t5 = p1 * w, t6 = p2 * w, t7 = p3 * w, q0 = a0 + b0 + g0, q1 = q0 + da, q2 = q0 + db, q3 = q2 + da, q4 = q0 + dg, q5 = q4 + da, q6 = q4 + db, q7 = q6 + da;
        const X = 0 + d[q0] * t0 + d[q1] * t1 + d[q2] * t2 + d[q3] * t3 + d[q4] * t4 + d[q5] * t5 + d[q6] * t6 + d[q7] * t7, Y = 0 + d[q0 + 1] * t0 + d[q1 + 1] * t1 + d[q2 + 1] * t2 + d[q3 + 1] * t3 + d[q4 + 1] * t4 + d[q5 + 1] * t5 + d[q6 + 1] * t6 + d[q7 + 1] * t7, Z = 0 + d[q0 + 2] * t0 + d[q1 + 2] * t1 + d[q2 + 2] * t2 + d[q3 + 2] * t3 + d[q4 + 2] * t4 + d[q5 + 2] * t5 + d[q6 + 2] * t6 + d[q7 + 2] * t7;
        hx = qx - X; hy = qy - Y; hz = qz - Z; bent = 1; if (!(Math.abs(X) + Math.abs(Y) + Math.abs(Z) > .08)) break; }
      if (bent === 1) { i = Math.floor((hx - O0) * ic); j = Math.floor((hy - O1) * ic); k = Math.floor((hz - O2) * ic); } } }
    if (!(i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz)) continue; const u = i + nx * j + nxy * k; if (I[u] === 0 || own[u] !== me) continue;
    const h = hit * 7; HT[hit++] = u; HV[h] = x; HV[h + 1] = y; HV[h + 2] = z; HV[h + 3] = bent ? hx : qx; HV[h + 4] = bent ? hy : qy; HV[h + 5] = bent ? hz : qz; HV[h + 6] = bent; }
  return hit;
}
function rimPoint(t, T, nL, R, n, o) { // cylinder: 8 fixed rim points, then the lowest line toward each of the six directions. R: axes, n: null or a single direction
  const a = T.ax * 3, H = T.half, r = T.r; if (t < 8) { const s = t & 4 ? H : -H, b = ((T.ax + 1) % 3) * 3, c = ((T.ax + 2) % 3) * 3, g = (t & 3) * 1.5707963, u = Math.cos(g) * r, v = Math.sin(g) * r; for (let i = 0; i < 3; i++) o[i] = R[a + i] * s + R[b + i] * u + R[c + i] * v; return true; }
  let dx = 0, dy = 0, dz = 0, s; if (n) { dx = -n[0]; dy = -n[1]; dz = -n[2]; s = H * (2 * (t - 8) / nL - 1); } else { const g = Math.floor((t - 8) / (nL + 1)), sg = g & 1 ? 1 : -1; if (g < 2) dx = sg; else if (g < 4) dy = sg; else dz = sg; s = H * (2 * ((t - 8) % (nL + 1)) / nL - 1); }
  const al = R[a] * dx + R[a + 1] * dy + R[a + 2] * dz; dx -= R[a] * al; dy -= R[a + 1] * al; dz -= R[a + 2] * al; const l = len3(dx, dy, dz); if (l < .05) return false; o[0] = R[a] * s + dx / l * r; o[1] = R[a + 1] * s + dy / l * r; o[2] = R[a + 2] * s + dz / l * r; return true;
}
function clear(tick, V, b, x, y, z, r) { // no plating of this body in any block the object reaches: most wreckage beside a hull
  const h = V.hull, O = V.bp.origin, ic = 1 / (h.B * V.bp.cell), m = V.blockMask(tick), bit = 1 << (b.index % 31), e = r + (V.maxDent || 0) * 2, X = h.bnx, Y = h.bny, i1 = Math.min(X - 1, Math.floor((x + e - O[0]) * ic)), j1 = Math.min(Y - 1, Math.floor((y + e - O[1]) * ic)), k0 = Math.max(0, Math.floor((z - e - O[2]) * ic)), k1 = Math.min(h.bnz - 1, Math.floor((z + e - O[2]) * ic));
  const i0 = Math.max(0, Math.floor((x - e - O[0]) * ic)), j0 = Math.max(0, Math.floor((y - e - O[1]) * ic)); if ((i1 - i0) * (j1 - j0) * (k1 - k0) > 400) return false; for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0, u = i0 + X * (j + Y * k); i <= i1; i++, u++) if (m[u] & bit) return false; return true;
}
function hullContacts(W, P, late) { // late: seconds the hull pose is behind (short hops of fast objects)
  const T = P.T, p = P.p, R = P.R, rad = P.rad + SKIN, cyl = T.shape === 'cyl', pt = P.pts; P.inHull = 0;
  for (const V of W.vessels) { const bp = V.bp, c = bp.cell, O = bp.origin, nx = bp.nx, ny = bp.ny, nz = bp.nz, nxy = nx * ny, I = V.integrity, own = V.owner, dents = V.dent, N = V.dentDims, ic = 1 / c, e = rad + 1 + c;
    for (const b of V.bodies) { if (!b.alive) continue; const A = b.aabb; if (p[0] < A[0] - e || p[0] > A[3] + e || p[1] < A[1] - e || p[1] > A[4] + e || p[2] < A[2] - e || p[2] > A[5] + e) continue; P.inHull = 1;
      const M = b.M, B = b.pending || b; let X = p[0], Y = p[1], Z = p[2]; if (late) { B.velAt(X, Y, Z, l3); X -= l3[0] * late; Y -= l3[1] * late; Z -= l3[2] * late; } toLocal(M, X, Y, Z, v3); let lx = v3[0], ly = v3[1], lz = v3[2]; if (V.bendMax > .05) { V.bendAt(lx, v3); ly -= v3[0]; lz -= v3[1]; } if (lx < b.min[0] - e || ly < b.min[1] - e || lz < b.min[2] - e || lx > b.max[0] + e || ly > b.max[1] + e || lz > b.max[2] + e) continue;
      if (V.blockMask && clear(W.tick, V, b, lx, ly, lz, P.rad + .1)) continue;
      if (T.shape === 'sphere') { ballHull(P, V, b, B, lx, ly, lz); continue; }
      for (let r = 0; r < 9; r += 3) for (let q = 0; q < 3; q++) RL[r + q] = M[q * 4] * R[r] + M[q * 4 + 1] * R[r + 1] + M[q * 4 + 2] * R[r + 2]; // object axes in hull axes
      bin.fill(-1); const nL = cyl ? Math.max(1, Math.ceil(2 * T.half / .9)) : 0, total = cyl ? 6 * (nL + 1) + 8 : pt.length / 3;
      let np = 0; if (cyl) { for (let t = 0; t < total && np < PM * 3; t++) if (rimPoint(t, T, nL, RL, null, c3)) { xyz[np++] = c3[0]; xyz[np++] = c3[1]; xyz[np++] = c3[2]; } } else { const r0 = RL[0], r1 = RL[1], r2 = RL[2], r3 = RL[3], r4 = RL[4], r5 = RL[5], r6 = RL[6], r7 = RL[7], r8 = RL[8], m = Math.min(pt.length, PM * 3); for (; np < m; np += 3) { const u = pt[np], v = pt[np + 1], w = pt[np + 2]; xyz[np] = r0 * u + r3 * v + r6 * w; xyz[np + 1] = r1 * u + r4 * v + r7 * w; xyz[np + 2] = r2 * u + r5 * v + r8 * w; } }
      const found = probe(np / 3, lx, ly, lz, O[0], O[1], O[2], c, nx, ny, nz, I, own, b.index, dents, N[0], N[1], N[2]);
      for (let t = 0; t < found; t++) {
        const h = t * 7, x = HV[h], y = HV[h + 1], z = HV[h + 2], bent = HV[h + 6] === 1, u = HT[t]; hp[0] = HV[h + 3]; hp[1] = HV[h + 4]; hp[2] = HV[h + 5]; const fx = (hp[0] - O[0]) * ic, fy = (hp[1] - O[1]) * ic, fz = (hp[2] - O[2]) * ic, i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz);
        // the way out: nearest face with nothing behind it, on the side of the object's centre
        const ux = fx - i, uy = fy - j, uz = fz - k; let best = 1e9, ax = 0, sg = 1, open = false;
        for (let d = 0; d < 6; d++) { const a = d >> 1, g = d & 1 ? 1 : -1, w = a === 0 ? ux : a === 1 ? uy : uz, q = a === 0 ? i + g : a === 1 ? j + g : k + g, lim = a === 0 ? nx : a === 1 ? ny : nz, st = a === 0 ? 1 : a === 1 ? nx : nxy, free = q < 0 || q >= lim || !I[u + g * st], away = (a === 0 ? x : a === 1 ? y : z) * g;
          const cost = (g > 0 ? 1 - w : w) * c + (free ? 0 : 3 * c) + (away > 0 ? .25 * c + away : 0); if (cost < best) { best = cost; ax = a; sg = g; open = free; } }
        const w = ax === 0 ? ux : ax === 1 ? uy : uz, pen = (sg > 0 ? 1 - w : w) * c;
        // keep the outermost or deepest point of each quarter of each contact face
        let m0 = 0, md = -1; for (let q = 0; q < 3; q++) { const al = Math.abs(RL[q * 3 + ax]); if (al > md) { md = al; m0 = q; } } const e1 = ((m0 + 1) % 3) * 3, e2 = ((m0 + 2) % 3) * 3, s1 = RL[e1] * x + RL[e1 + 1] * y + RL[e1 + 2] * z, s2 = RL[e2] * x + RL[e2 + 1] * y + RL[e2 + 2] * z;
        const key = (ax * 2 + (sg > 0 ? 1 : 0)) * 4 + (s1 > 0 ? 1 : 0) + (s2 > 0 ? 2 : 0), score = pen + .012 * (Math.abs(s1) + Math.abs(s2)); let ci = bin[key]; if (ci >= 0 && binS[key] >= score) continue;
        let N0 = ax === 0 ? sg : 0, N1 = ax === 1 ? sg : 0, N2 = ax === 2 ? sg : 0;
        if (bent && open) { for (let g = 0; g < 3; g++) { if (g === ax) continue; ds[0] = hp[0]; ds[1] = hp[1]; ds[2] = hp[2]; ds[g] += c; const hi = dentOf(V, ds[0], ds[1], ds[2], dv) ? dv[ax] : 0; ds[g] -= 2 * c; const lo = dentOf(V, ds[0], ds[1], ds[2], dv) ? dv[ax] : 0, sl = clamp((hi - lo) / (2 * c) * sg, -1.2, 1.2); if (g === 0) N0 -= sl; else if (g === 1) N1 -= sl; else N2 -= sl; } const l = 1 / len3(N0, N1, N2); N0 *= l; N1 *= l; N2 *= l; }
        dirToWorld(M, N0, N1, N2, n3); const wx = p[0] + M[0] * x + M[4] * y + M[8] * z, wy = p[1] + M[1] * x + M[5] * y + M[9] * z, wz = p[2] + M[2] * x + M[6] * y + M[10] * z;
        if (ci < 0) { ci = add(P, B, 2, wx, wy, wz, n3[0], n3[1], n3[2], SKIN - pen); if (ci < 0) return; bin[key] = ci; } else put(ci, wx, wy, wz, n3[0], n3[1], n3[2], SKIN - pen);
        binS[key] = score; cU[ci] = u; cV[ci] = V;
      }
    } }
}
function ballHull(P, V, b, B, lx, ly, lz) { // sphere against the exposed faces, edges and corners of voxels
  const bp = V.bp, c = bp.cell, O = bp.origin, nx = bp.nx, ny = bp.ny, nz = bp.nz, nxy = nx * ny, I = V.integrity, own = V.owner, M = b.M, r = P.T.r; let ext = 0; if (dentOf(V, lx, ly, lz, ds) || dentOf(V, lx, ly - r, lz, ds)) ext = Math.min(1.5 * c, len3(ds[0], ds[1], ds[2])); const Q = r + SKIN + ext, n0 = nc;
  const i0 = Math.max(0, Math.floor((lx - Q - O[0]) / c)), i1 = Math.min(nx - 1, Math.floor((lx + Q - O[0]) / c)), j0 = Math.max(0, Math.floor((ly - Q - O[1]) / c)), j1 = Math.min(ny - 1, Math.floor((ly + Q - O[1]) / c)), k0 = Math.max(0, Math.floor((lz - Q - O[2]) / c)), k1 = Math.min(nz - 1, Math.floor((lz + Q - O[2]) / c));
  for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const u = i + nx * j + nxy * k; if (!I[u] || own[u] !== b.index) continue;
    const ax = O[0] + i * c, ay = O[1] + j * c, az = O[2] + k * c, qx = lx < ax ? ax : lx > ax + c ? ax + c : lx, qy = ly < ay ? ay : ly > ay + c ? ay + c : ly, qz = lz < az ? az : lz > az + c ? az + c : lz;
    // a face with a solid neighbour behind it is not a surface: that neighbour answers for it
    if (lx < ax && i > 0 && I[u - 1] || lx > ax + c && i < nx - 1 && I[u + 1] || ly < ay && j > 0 && I[u - nx] || ly > ay + c && j < ny - 1 && I[u + nx] || lz < az && k > 0 && I[u - nxy] || lz > az + c && k < nz - 1 && I[u + nxy]) continue;
    let dx = lx - qx, dy = ly - qy, dz = lz - qz, d = len3(dx, dy, dz), sep; if (d < 1e-6) { let best = 1e9; for (let f = 0; f < 6; f++) { const x = f >> 1, g = f & 1 ? 1 : -1, w = x === 0 ? (lx - ax) / c : x === 1 ? (ly - ay) / c : (lz - az) / c, h = x === 0 ? i + g : x === 1 ? j + g : k + g, lim = x === 0 ? nx : x === 1 ? ny : nz, st = x === 0 ? 1 : x === 1 ? nx : nxy, q = (g > 0 ? 1 - w : w) * c + (h < 0 || h >= lim || !I[u + g * st] ? 0 : 3 * c); if (q < best) { best = q; dx = x === 0 ? g : 0; dy = x === 1 ? g : 0; dz = x === 2 ? g : 0; } } sep = -Math.min(best, c) - r; d = 1; } else sep = d - r;
    dx /= d; dy /= d; dz /= d; if (ext && dentOf(V, qx, qy, qz, dv)) sep -= dv[0] * dx + dv[1] * dy + dv[2] * dz; if (sep > SKIN) continue;
    let same = -1; for (let q = n0; q < nc; q++) { const o = q * SW; if (D[o] * dx + D[o + 1] * dy + D[o + 2] * dz > .93) { same = q; break; } } if (same >= 0) { if (D[same * SW + 9] <= sep) continue; } else { if (nc - n0 >= 8) continue; same = add(P, B, 2, 0, 0, 0, 0, 0, 0, 0); if (same < 0) break; }
    const o = same * SW; D[o] = dx; D[o + 1] = dy; D[o + 2] = dz; D[o + 9] = sep; cU[same] = u; cV[same] = V; } // still in hull axes; turned below
  for (let q = n0; q < nc; q++) { const o = q * SW; dirToWorld(M, D[o], D[o + 1], D[o + 2], n3); put(q, P.p[0] - n3[0] * r, P.p[1] - n3[1] * r, P.p[2] - n3[2] * r, n3[0], n3[1], n3[2], D[o + 9]); }
}
// ---- sea bed and beaches: the tangent plane under the object
function groundContacts(W, P, idx) {
  const p = P.p, T = W.terrain, tp = P.T; if (P.floorT < -1e8 || (W.tick + idx) % 4 === 0 || P.vel[0] ** 2 + P.vel[2] ** 2 > 400) { P.floorT = W.floor ? W.floor(p[0], p[2]) : T.heightAt(p[0], p[2]); P.fx = p[0]; P.fz = p[2]; if (p[1] - P.rad < P.floorT + 3) { const e = Math.max(1, P.rad * .6), a = T.heightAt(p[0] - e, p[2]) - T.heightAt(p[0] + e, p[2]), b = T.heightAt(p[0], p[2] - e) - T.heightAt(p[0], p[2] + e), l = 1 / len3(a, 2 * e, b); P.tn[0] = a * l; P.tn[1] = 2 * e * l; P.tn[2] = b * l; } }
  const n = P.tn, h0 = P.floorT - (n[0] * (p[0] - P.fx) + n[2] * (p[2] - P.fz)) / n[1]; if (p[1] - P.rad > h0 + SKIN) return; const d0 = (p[1] - h0) * n[1], R = P.R;
  if (tp.shape === 'sphere') { if (d0 - tp.r < SKIN) add(P, null, 0, p[0] - n[0] * tp.r, p[1] - n[1] * tp.r, p[2] - n[2] * tp.r, n[0], n[1], n[2], d0 - tp.r); return; }
  bin.fill(-1); const cyl = tp.shape === 'cyl', pt = P.pts, nL = cyl ? Math.max(1, Math.ceil(2 * tp.half / .9)) : 0, N = cyl ? 9 + nL : pt.length / 3; let m0 = 0, md = -1; for (let q = 0; q < 3; q++) { const al = Math.abs(R[q * 3] * n[0] + R[q * 3 + 1] * n[1] + R[q * 3 + 2] * n[2]); if (al > md) { md = al; m0 = q; } } const e1 = ((m0 + 1) % 3) * 3, e2 = ((m0 + 2) % 3) * 3;
  for (let t = 0; t < N; t++) { let x, y, z; if (cyl) { if (!rimPoint(t, tp, nL, R, n, c3)) continue; x = c3[0]; y = c3[1]; z = c3[2]; } else { const i = t * 3, u = pt[i], v = pt[i + 1], w = pt[i + 2]; x = R[0] * u + R[3] * v + R[6] * w; y = R[1] * u + R[4] * v + R[7] * w; z = R[2] * u + R[5] * v + R[8] * w; }
    const sep = d0 + x * n[0] + y * n[1] + z * n[2]; if (sep > SKIN) continue; const s1 = R[e1] * x + R[e1 + 1] * y + R[e1 + 2] * z, s2 = R[e2] * x + R[e2 + 1] * y + R[e2 + 2] * z, key = (s1 > 0 ? 1 : 0) + (s2 > 0 ? 2 : 0), score = -sep + .012 * (Math.abs(s1) + Math.abs(s2)); let c = bin[key]; if (c >= 0 && binS[key] >= score) continue;
    if (c < 0) { c = add(P, null, 0, p[0] + x, p[1] + y, p[2] + z, n[0], n[1], n[2], sep); if (c < 0) return; bin[key] = c; } else put(c, p[0] + x, p[1] + y, p[2] + z, n[0], n[1], n[2], sep); binS[key] = score; }
}
// ---- object against object: spheres and oriented boxes (cylinders turn a flat side toward the other object)
const bA = { c: [0, 0, 0], h: [0, 0, 0], R: new Float64Array(9) }, bB = { c: [0, 0, 0], h: [0, 0, 0], R: new Float64Array(9) };
function boxOf(P, i, Q, o) {
  const T = P.T, R = P.R, q = i * 6, a = T.parts, x = a[q], y = a[q + 1], z = a[q + 2]; for (let k = 0; k < 3; k++) { o.c[k] = P.p[k] + R[k] * x + R[3 + k] * y + R[6 + k] * z; o.h[k] = a[q + 3 + k]; } if (T.shape !== 'cyl') { o.R.set(R); return; }
  const A = T.ax * 3, ax = R[A], ay = R[A + 1], az = R[A + 2]; let dx = Q.p[0] - P.p[0], dy = Q.p[1] - P.p[1], dz = Q.p[2] - P.p[2]; const L = len3(dx, dy, dz) || 1, al = dx * ax + dy * ay + dz * az; dx -= al * ax; dy -= al * ay; dz -= al * az; let l = len3(dx, dy, dz); const lat = l; if (l < .02 * L) { const B = ((T.ax + 1) % 3) * 3; dx = R[B]; dy = R[B + 1]; dz = R[B + 2]; l = 1; }
  dx /= l; dy /= l; dz /= l; const r = o.R; r[0] = ax; r[1] = ay; r[2] = az; r[3] = dx; r[4] = dy; r[5] = dz; r[6] = ay * dz - az * dy; r[7] = az * dx - ax * dz; r[8] = ax * dy - ay * dx; o.h[0] = T.half; o.h[1] = T.r; o.h[2] = T.r * (Math.abs(al) > .6 * T.half && Math.abs(al) > lat ? .8 : .3);
}
const poly = new Float64Array(64), pol2 = new Float64Array(64), out = new Float64Array(64), Rm = new Float64Array(9), Ra = new Float64Array(9);
function boxBox(A, B, tb) { // contacts of boxes bA (object A) and bB (object B); normal points toward A
  const a = bA, b = bB, x = a.c[0] - b.c[0], y = a.c[1] - b.c[1], z = a.c[2] - b.c[2], P = a.R, Q = b.R, h = a.h, g = b.h; let best = -1e9, ax = -1, nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const v = P[i * 3] * Q[j * 3] + P[i * 3 + 1] * Q[j * 3 + 1] + P[i * 3 + 2] * Q[j * 3 + 2]; Rm[i * 3 + j] = v; Ra[i * 3 + j] = Math.abs(v) + 1e-7; }
  for (let i = 0; i < 3; i++) { const t = x * P[i * 3] + y * P[i * 3 + 1] + z * P[i * 3 + 2], s = Math.abs(t) - h[i] - g[0] * Ra[i * 3] - g[1] * Ra[i * 3 + 1] - g[2] * Ra[i * 3 + 2]; if (s > SKIN) return; if (s > best) { best = s; ax = i; const w = t < 0 ? -1 : 1; nx = P[i * 3] * w; ny = P[i * 3 + 1] * w; nz = P[i * 3 + 2] * w; } }
  for (let j = 0; j < 3; j++) { const t = x * Q[j * 3] + y * Q[j * 3 + 1] + z * Q[j * 3 + 2], s = Math.abs(t) - g[j] - h[0] * Ra[j] - h[1] * Ra[3 + j] - h[2] * Ra[6 + j]; if (s > SKIN) return; if (s > best + .002) { best = s; ax = 3 + j; const w = t < 0 ? -1 : 1; nx = Q[j * 3] * w; ny = Q[j * 3 + 1] * w; nz = Q[j * 3 + 2] * w; } }
  let ei = -1, ej = -1; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let cx = P[i * 3 + 1] * Q[j * 3 + 2] - P[i * 3 + 2] * Q[j * 3 + 1], cy = P[i * 3 + 2] * Q[j * 3] - P[i * 3] * Q[j * 3 + 2], cz = P[i * 3] * Q[j * 3 + 1] - P[i * 3 + 1] * Q[j * 3]; const l = len3(cx, cy, cz); if (l < .08) continue; cx /= l; cy /= l; cz /= l; const t = cx * x + cy * y + cz * z; let r = 0; for (let k = 0; k < 3; k++) r += h[k] * Math.abs(cx * P[k * 3] + cy * P[k * 3 + 1] + cz * P[k * 3 + 2]) + g[k] * Math.abs(cx * Q[k * 3] + cy * Q[k * 3 + 1] + cz * Q[k * 3 + 2]); const s = Math.abs(t) - r; if (s > SKIN) return; if (s > best * .95 + .01) { best = s; ax = 6; ei = i; ej = j; const w = t < 0 ? -1 : 1; nx = cx * w; ny = cy * w; nz = cz * w; } }
  if (ax === 6) { // closest points of two edges
    let px = a.c[0], py = a.c[1], pz = a.c[2], qx = b.c[0], qy = b.c[1], qz = b.c[2]; for (let k = 0; k < 3; k++) { if (k !== ei) { const s = P[k * 3] * nx + P[k * 3 + 1] * ny + P[k * 3 + 2] * nz > 0 ? -h[k] : h[k]; px += P[k * 3] * s; py += P[k * 3 + 1] * s; pz += P[k * 3 + 2] * s; } if (k !== ej) { const s = Q[k * 3] * nx + Q[k * 3 + 1] * ny + Q[k * 3 + 2] * nz > 0 ? g[k] : -g[k]; qx += Q[k * 3] * s; qy += Q[k * 3 + 1] * s; qz += Q[k * 3 + 2] * s; } }
    const u = ei * 3, v = ej * 3, wx = px - qx, wy = py - qy, wz = pz - qz, bb = Rm[ei * 3 + ej], d = P[u] * wx + P[u + 1] * wy + P[u + 2] * wz, e = Q[v] * wx + Q[v + 1] * wy + Q[v + 2] * wz, dn = 1 - bb * bb, s = clamp((bb * e - d) / dn, -h[ei], h[ei]), t = clamp((e - bb * d) / dn, -g[ej], g[ej]);
    add(A, B, tb, (px + P[u] * s + qx + Q[v] * t) / 2, (py + P[u + 1] * s + qy + Q[v + 1] * t) / 2, (pz + P[u + 2] * s + qz + Q[v + 2] * t) / 2, nx, ny, nz, best); return; }
  const ref = ax < 3 ? a : b, inc = ax < 3 ? b : a, rr = ref.R, ir = inc.R, k = ax % 3, sg = ax < 3 ? -1 : 1, fx = nx * sg, fy = ny * sg, fz = nz * sg; // f: outward normal of the reference face
  let m = 0, mb = -1, ms = 1; for (let i = 0; i < 3; i++) { const d = ir[i * 3] * fx + ir[i * 3 + 1] * fy + ir[i * 3 + 2] * fz; if (Math.abs(d) > mb) { mb = Math.abs(d); m = i; ms = d > 0 ? -1 : 1; } }
  const u = (m + 1) % 3, v = (m + 2) % 3; let n = 4; for (let i = 0; i < 4; i++) { const s = i === 0 || i === 3 ? 1 : -1, t = i < 2 ? 1 : -1; for (let q = 0; q < 3; q++) poly[i * 3 + q] = inc.c[q] + ir[m * 3 + q] * inc.h[m] * ms + ir[u * 3 + q] * inc.h[u] * s + ir[v * 3 + q] * inc.h[v] * t; }
  let src = poly, dst = pol2; for (let e = 0; e < 4 && n; e++) { const q = (k + 1 + (e >> 1)) % 3, s = e & 1 ? 1 : -1, X = rr[q * 3] * s, Y = rr[q * 3 + 1] * s, Z = rr[q * 3 + 2] * s, lim = ref.h[q] + X * ref.c[0] + Y * ref.c[1] + Z * ref.c[2]; let o = 0;
    for (let i = 0; i < n; i++) { const c = i * 3, d = ((i + 1) % n) * 3, p = src[c] * X + src[c + 1] * Y + src[c + 2] * Z - lim, r = src[d] * X + src[d + 1] * Y + src[d + 2] * Z - lim; if (p <= 0) { dst[o++] = src[c]; dst[o++] = src[c + 1]; dst[o++] = src[c + 2]; } if (p < 0 && r > 0 || p > 0 && r < 0) { const t = p / (p - r); for (let w = 0; w < 3; w++) dst[o++] = src[c + w] + (src[d + w] - src[c + w]) * t; } } n = o / 3; const t = src; src = dst; dst = t; }
  const lim = ref.h[k] + fx * ref.c[0] + fy * ref.c[1] + fz * ref.c[2]; let o = 0; for (let i = 0; i < n; i++) { const s = src[i * 3] * fx + src[i * 3 + 1] * fy + src[i * 3 + 2] * fz - lim; if (s > SKIN) continue; out[o * 4] = src[i * 3] - fx * s / 2; out[o * 4 + 1] = src[i * 3 + 1] - fy * s / 2; out[o * 4 + 2] = src[i * 3 + 2] - fz * s / 2; out[o++ * 4 + 3] = s; } if (!o) return;
  if (o <= 4) { for (let i = 0; i < o * 4; i += 4) add(A, B, tb, out[i], out[i + 1], out[i + 2], nx, ny, nz, out[i + 3]); return; }
  const q1 = ((k + 1) % 3) * 3, q2 = ((k + 2) % 3) * 3; for (let q = 0; q < 4; q++) { const s = q & 1 ? 1 : -1, t = q & 2 ? 1 : -1; let bi = 0, bs = -1e9; for (let i = 0; i < o; i++) { const X = out[i * 4] - ref.c[0], Y = out[i * 4 + 1] - ref.c[1], Z = out[i * 4 + 2] - ref.c[2], v = s * (X * rr[q1] + Y * rr[q1 + 1] + Z * rr[q1 + 2]) + t * (X * rr[q2] + Y * rr[q2 + 1] + Z * rr[q2 + 2]); if (v > bs) { bs = v; bi = i; } } bin[q] = bi; let dup = false; for (let e = 0; e < q; e++) if (bin[e] === bi) dup = true; if (!dup) { const i = bi * 4; add(A, B, tb, out[i], out[i + 1], out[i + 2], nx, ny, nz, out[i + 3]); } }
}
function ballBox(A, B, i, tb, flip) { // sphere A, box i of B. flip: the sphere is object B of the contact
  boxOf(B, i, A, bB); const b = bB, R = b.R, x = A.p[0] - b.c[0], y = A.p[1] - b.c[1], z = A.p[2] - b.c[2], r = A.T.r, u = x * R[0] + y * R[1] + z * R[2], v = x * R[3] + y * R[4] + z * R[5], w = x * R[6] + y * R[7] + z * R[8]; let du = u - clamp(u, -b.h[0], b.h[0]), dv = v - clamp(v, -b.h[1], b.h[1]), dw = w - clamp(w, -b.h[2], b.h[2]), d = len3(du, dv, dw), sep; if (d > r + SKIN) return;
  if (d < 1e-6) { const a = b.h[0] - Math.abs(u), e = b.h[1] - Math.abs(v), f = b.h[2] - Math.abs(w); du = dv = dw = 0; if (a < e && a < f) du = u < 0 ? -1 : 1; else if (e < f) dv = v < 0 ? -1 : 1; else dw = w < 0 ? -1 : 1; sep = -Math.min(a, e, f) - r; } else { du /= d; dv /= d; dw /= d; sep = d - r; }
  const nx = R[0] * du + R[3] * dv + R[6] * dw, ny = R[1] * du + R[4] * dv + R[7] * dw, nz = R[2] * du + R[5] * dv + R[8] * dw, px = A.p[0] - nx * r, py = A.p[1] - ny * r, pz = A.p[2] - nz * r; if (flip) add(B, A, tb, px, py, pz, -nx, -ny, -nz, sep); else add(A, B, tb, px, py, pz, nx, ny, nz, sep);
}
function pair(A, B) { // A awake; B may sleep
  const a = A.p, b = B.p, R = A.rad + B.rad + SKIN, dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2], d2 = dx * dx + dy * dy + dz * dz; if (d2 > R * R) return; const tb = B.zz ? 3 : 1, sa = A.T.shape === 'sphere', sb = B.T.shape === 'sphere';
  if (sa && sb) { const d = Math.sqrt(d2) || 1e-6, q = d2 < 1e-10, nx = q ? 0 : dx / d, ny = q ? 1 : dy / d, nz = q ? 0 : dz / d; if (d - A.T.r - B.T.r < SKIN) add(A, B, tb, b[0] + nx * B.T.r, b[1] + ny * B.T.r, b[2] + nz * B.T.r, nx, ny, nz, d - A.T.r - B.T.r); return; }
  if (sa) { for (let i = 0; i < B.T.nP; i++) ballBox(A, B, i, tb, false); return; } if (sb) { for (let i = 0; i < A.T.nP; i++) ballBox(B, A, i, tb, true); return; }
  for (let i = 0; i < A.T.nP; i++) { boxOf(A, i, B, bA); for (let j = 0; j < B.T.nP; j++) { boxOf(B, j, A, bB); boxBox(A, B, tb); } }
}

// ---------------------------------------------------------------------------------------------------------------- forces
function seaLevel(W, P) { // water surface over the object: the sea (false), or the flood water of the compartment it is in (true)
  const p = P.p; if (P.inHull) for (const V of W.vessels) { const bp = V.bp, c = bp.cell, O = bp.origin; for (const b of V.bodies) { if (!b.alive) continue; const A = b.aabb; if (p[0] < A[0] || p[0] > A[3] || p[1] < A[1] || p[1] > A[4] || p[2] < A[2] || p[2] > A[5]) continue; toLocal(b.M, p[0], p[1], p[2], v3); const i = Math.floor((v3[0] - O[0]) / c), j = Math.floor((v3[1] - O[1]) / c), k = Math.floor((v3[2] - O[2]) / c); if (i < 0 || j < 0 || k < 0 || i >= bp.nx || j >= bp.ny || k >= bp.nz) continue;
    const s = V.space[i + bp.nx * (j + bp.ny * k)]; if (s < 0) continue; const r = V.rooms[s]; if (!r || r.body !== b.index) continue; b.velAt(p[0], p[1], p[2], l3); S.vx = l3[0]; S.vy = l3[1]; S.vz = l3[2]; S.nx = 0; S.ny = 1; S.nz = 0; const y = V.waterLevelAt ? V.waterLevelAt(v3[0], v3[1], v3[2]) : r.volume > 1 ? r.level : -1e9; S.y = isFinite(y) ? y : -1e9; return true; } }
  if (P.sea > -1e8 && p[1] - P.rad > 6 && p[1] - P.rad > P.sea + 8 && (W.tick & 7)) { S.y = P.sea; return false; } // clear of the waves
  // splinters that float drift with the water: the surface under them is looked up every fourth step and carried on in between
  const C = P.kind === 'debris' && P.sub > 0 && !P.fast && P.rad < 6 ? P.sc || (P.sc = new Float64Array(8)) : null; if (C !== null && W.tick - C[7] < 4 && W.tick > C[7]) { C[0] += C[5] / 60; S.y = P.sea = C[0]; S.nx = C[1]; S.ny = C[2]; S.nz = C[3]; S.vx = C[4]; S.vy = C[5]; S.vz = C[6]; return false; }
  const O = W.ocean; O.sample(p[0], p[2], S); if (P.rad > 2.2) { const d = P.rad * .55, a = O.heightAt(p[0] + d, p[2]), b = O.heightAt(p[0] - d, p[2]), c = O.heightAt(p[0], p[2] + d), e = O.heightAt(p[0], p[2] - d), x = (b - a) / (2 * d), z = (e - c) / (2 * d), l = 1 / Math.sqrt(1 + x * x + z * z); S.y = (S.y * 2 + a + b + c + e) / 6; S.nx = x * l; S.ny = l; S.nz = z * l; } if (!isFinite(S.y)) S.y = 0; if (!(S.ny > .2)) { S.nx = S.nz = 0; S.ny = 1; } P.sea = S.y; if (C !== null) { C[0] = S.y; C[1] = S.nx; C[2] = S.ny; C[3] = S.nz; C[4] = S.vx; C[5] = S.vy; C[6] = S.vz; C[7] = C[7] > 0 ? W.tick : W.tick - (P.li & 3); } return false;
}
function forces(W, P, dt) { // P.f: linear and angular acceleration for this step
  const f = P.f, v = P.vel, w = P.ang, p = P.p, R = P.R, sp = len3(v[0], v[1], v[2]), Vt = P.mass / (RHO * P.dens), air = Math.min(P.kind === 'debris' ? 12 : 3, (P.kind === 'debris' ? .009 : .36 * Math.pow(Vt, .667) / P.mass) * sp); /* torn plate tumbles broadside, 80 kg to the square metre: half its speed is gone within a second */ f[0] = -air * v[0]; f[1] = -G - air * v[1]; f[2] = -air * v[2]; f[3] = f[4] = f[5] = 0;
  const inside = seaLevel(W, P); let sub = 0; if (S.y > p[1] - P.rad - .3) {
    const B = P.T.bs, n = P.T.nB, sx = -S.nx / S.ny, sz = -S.nz / S.ny, Lc = Math.cbrt(Vt), lin = .5 / Math.sqrt(Math.max(.2, Lc)), quad = .65 / (Lc * P.dens); let ax = 0, ay = 0, az = 0, tx = 0, ty = 0, tz = 0;
    for (let i = 0; i < n; i++) { const o = i * 7, x = R[0] * B[o] + R[3] * B[o + 1] + R[6] * B[o + 2], y = R[1] * B[o] + R[4] * B[o + 1] + R[7] * B[o + 2], z = R[2] * B[o] + R[5] * B[o + 1] + R[8] * B[o + 2], h = Math.abs(R[1]) * B[o + 3] + Math.abs(R[4]) * B[o + 4] + Math.abs(R[7]) * B[o + 5], fr = clamp((S.y + sx * x + sz * z - p[1] - y + h) / (2 * h), 0, 1) * B[o + 6]; if (fr <= 0) continue; sub += fr;
      const deep = fr >= B[o + 6] ? .35 : 1, ux = S.vx * deep - (v[0] + w[1] * z - w[2] * y), uy = S.vy * deep - (v[1] + w[2] * x - w[0] * z), uz = S.vz * deep - (v[2] + w[0] * y - w[1] * x), K = lin + quad * len3(ux, uy, uz), k = fr * (1 - Math.exp(-K * dt)) / dt, X = ux * k, Y = uy * k + G * fr / P.dens, Z = uz * k; ax += X; ay += Y; az += Z; tx += y * Z - z * Y; ty += z * X - x * Z; tz += x * Y - y * X; }
    if (sub > 0) { const am = 1 / (1 + .5 * Math.min(1, sub) / Math.max(P.dens, .15)); f[0] = (f[0] + ax) * am; f[1] = (f[1] + ay) * am; f[2] = (f[2] + az) * am; const J = P.J, m = P.mass * am; f[3] = (J[0] * tx + J[3] * ty + J[4] * tz) * m; f[4] = (J[3] * tx + J[1] * ty + J[5] * tz) * m; f[5] = (J[4] * tx + J[5] * ty + J[2] * tz) * m; const d = 1 / (1 + dt * sub * (.8 + .5 * len3(w[0], w[1], w[2]))); w[0] *= d; w[1] *= d; w[2] *= d;
      if (P.leak && P.dens < 1.4) P.dens += P.leak * dt * sub; if (P.wet <= 0 && P.age > .05 && !inside) { const s = S.vy - v[1]; if (s > 2) { const E = .5 * P.mass * Math.min(s * s, 9e4), e = W.emit('splash', [p[0], S.y, p[2]], clamp(s * P.rad * .035, .03, 4)); if (e) { e.radius = P.rad; e.energy = E; e.vel = v.slice(); e.prop = P; } } } P.wet = .5; } }
  if (!sub) P.wet -= dt; P.sub = sub;
  if (P.motor && !P.dead) { const a = P.T.ax * 3, d = clamp((P.motor - w[0] * R[a] - w[1] * R[a + 1] - w[2] * R[a + 2]) * 4, -30, 30), up = R[a + 1] * 9; f[3] += R[a] * d + R[a + 2] * up; f[4] += R[a + 1] * d; f[5] += R[a + 2] * d - R[a] * up; } // a spinning blade keeps itself on edge
  if (!sub && P.kind === 'debris' && sp > 3 && P.mat !== 8 && P.size[1] < .3 * Math.min(P.size[0], P.size[2])) { // torn plating is a sail: it brakes on its flat side, slides off along its edge and rocks as it falls. Heavy lumps just drop
    const thin = P.sheet ||= .0045 + .024 * ((P.mass * 7.31) % 1), nx = R[3], ny = R[4], nz = R[5], vn = v[0] * nx + v[1] * ny + v[2] * nz, k = Math.min(thin * Math.abs(vn), 20); f[0] -= k * vn * nx; f[1] -= k * vn * ny; f[2] -= k * vn * nz; const c = Math.min(6, thin * 26 * Math.abs(vn)) / (sp * Math.max(.6, P.rad)); f[3] += (ny * v[2] - nz * v[1]) * c; f[4] += (nz * v[0] - nx * v[2]) * c; f[5] += (nx * v[1] - ny * v[0]) * c; const d = 1 / (1 + dt * thin * 30 * sp * .1); w[0] *= d; w[1] *= d; w[2] *= d; }
  const s = 1 / (1 + dt * .03); w[0] *= s; w[1] *= s; w[2] *= s;
}

// ---------------------------------------------------------------------------------------------------------------- impacts
export const dentRadius = P => .5 * Math.cbrt(P.size[0] * P.size[1] * P.size[2]);
/** Moves a point (object frame, from the box centre) the way the dents do. The mesh shader does the same. */
export function crumple(P, l) {
  const E = P.dents; if (!E) return; const rr = dentRadius(P); for (let i = 0; i < 12; i += 4) { const w = E[i + 3]; if (w < 0) continue; const ax = Math.floor(w), a = ax >> 1, sg = ax & 1 ? 1 : -1, dep = (w - ax) * P.size[a] / 2, r = rr + dep * 1.4; let q = 0; for (let k = 0; k < 3; k++) if (k !== a) q += (l[k] - E[i + k]) ** 2; const t = clamp((l[a] * sg - (P.size[a] / 2 - 2.2 * dep)) / (2.2 * dep), 0, 1), f = 1 - clamp(Math.sqrt(q) / r, 0, 1) ** 2; l[a] -= sg * dep * t * f * f * (3 - 2 * f); }
}
/** Crumples an object at a world point with E joules. Up to three dents, P.dents = 3 x [x, y, z from the box centre, axis 0..5 + depth in half-sizes, or -1]. */
export function dentProp(P, x, y, z, E) {
  const q = P.k.q; if (!q || !(E > 40)) return 0; const R = P.R, dx = x - P.p[0], dy = y - P.p[1], dz = z - P.p[2], l = [0, 0, 0]; let a = 0, am = -1; for (let i = 0; i < 3; i++) { l[i] = R[i * 3] * dx + R[i * 3 + 1] * dy + R[i * 3 + 2] * dz - P.off[i]; const u = Math.abs(l[i]) / P.size[i]; if (u > am) { am = u; a = i; } }
  const H = P.size[a] / 2, rr = dentRadius(P), area = Math.min(Math.PI * rr * rr, P.size[(a + 1) % 3] * P.size[(a + 2) % 3]) * .6, dep = E / (q * area) / H; if (dep < .012) return 0; const N = P.dents || (P.dents = [0, 0, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1]), ax = a * 2 + (l[a] > 0 ? 1 : 0); let slot = -1, low = 9, li = 0;
  for (let i = 0; i < 3; i++) { const o = i * 4, w = N[o + 3]; if (w < 0) { if (slot < 0) slot = i; continue; } if (Math.floor(w) === ax && len3(N[o] - l[0], N[o + 1] - l[1], N[o + 2] - l[2]) < rr * 1.1 + H * .5) { slot = i; break; } if (w % 1 < low) { low = w % 1; li = i; } } if (slot < 0) { if (dep < low) return 0; slot = li; N[slot * 4 + 3] = -1; }
  const o = slot * 4, old = N[o + 3] >= 0 && Math.floor(N[o + 3]) === ax ? N[o + 3] % 1 : 0, d = Math.min(.6, Math.sqrt(old * old + dep * dep)); if (d < old + .008) return 0; if (!old) { for (let i = 0; i < 3; i++) N[o + i] = l[i]; N[o + a] = (l[a] > 0 ? 1 : -1) * H; } N[o + 3] = ax + d; P.dentV++;
  if (P.T.shape === 'box') { const src = P.T.pts, n = src.length, pt = new Float64Array(n); for (let i = 0; i < n; i += 3) { for (let k = 0; k < 3; k++) l[k] = src[i + k] - P.off[k]; crumple(P, l); for (let k = 0; k < 3; k++) pt[i + k] = l[k] + P.off[k]; } P.pts = pt; } return d - old;
}
/** Energy an object took, J. Dents it, breaks it or sets it off (P.fuse, seconds; objects.js detonates). */
export function hurtProp(W, P, E, x, y, z) {
  if (!P.alive || P.ghost || !(E > 0)) return; const j = E / P.mass, b = P.k.boom, s = Math.cbrt(P.scale); P.hurt += j; if (b && P.fuse < 0 && (j > b.at || P.hurt > b.at * 2.2)) P.fuse = .02;
  if (P.k.frag && (j > P.k.frag * s || P.hurt > P.k.frag * 3 * s)) { P.breakNow = true; if (P.zz) wake(P); return; } dentProp(P, x, y, z, E);
}
const SOUND = { plank: 'wood', stone: 'stone', marble: 'stone', porcelain: 'ceramic', panel: 'metal' }; // names the audio engine knows
const LOOK = { plank: { dens: .6, m: .8, s: [2.1, .16, .5] }, stone: { dens: 2.4, m: 1 }, marble: { dens: 2.6, m: 1 }, porcelain: { dens: 2.3, m: 1, s: [1, .25, .8] }, panel: { dens: 1.6, m: .5, s: [2, .05, 1.1] } };
function shatter(W, P) { // the object goes to pieces that fill its box
  P.alive = false; const k = P.k, L = LOOK[k.into] || LOOK.plank, n = k.n || 8, sz = P.size, R = P.R, base = Math.cbrt(sz[0] * sz[1] * sz[2] / n), rnd = () => W.random();
  for (let i = 0; i < n; i++) { const s = [0, 1, 2].map(a => clamp((L.s ? L.s[a] : 1) * base * (.55 + .75 * rnd()), .05, Math.max(...sz))), l = [0, 1, 2].map(a => (rnd() - .5) * Math.max(0, sz[a] - s[a]) + P.off[a]), r = [R[0] * l[0] + R[3] * l[1] + R[6] * l[2], R[1] * l[0] + R[4] * l[1] + R[7] * l[2], R[2] * l[0] + R[5] * l[1] + R[8] * l[2]], out = (1 + 2.5 * rnd()) / (len3(r[0], r[1], r[2]) || 1), w = P.ang, v = P.vel;
    const d = makeProp('debris', [P.p[0] + r[0], P.p[1] + r[1], P.p[2] + r[2]], [v[0] + w[1] * r[2] - w[2] * r[1] + r[0] * out, v[1] + w[2] * r[0] - w[0] * r[2] + r[1] * out + 1.2 * rnd(), v[2] + w[0] * r[1] - w[1] * r[0] + r[2] * out], { size: s, quat: P.q, mass: Math.max(.3, P.mass / n * L.m), dens: L.dens, life: 70 + 50 * rnd(), ang: [rnd() * 6 - 3, rnd() * 4 - 2, rnd() * 6 - 3] }); d.look = k.into; d.from = P.kind; d.wood = k.into === 'plank'; if (W.debris.length >= W.maxDebris) W.debris.shift(); W.debris.push(d); }
  const e = W.emit('impact', P.p, clamp(Math.cbrt(P.mass) * .06, .1, 1.2), [0, 1, 0]); if (e) { e.broke = P.kind; e.what = SOUND[k.into] || 'wood'; e.prop = P; }
}
const bt = [0, 0];
/** How wide a heavy body bites into plating, and the energy that costs: a flat bottom never lands on all of its area at once, a ball goes in to its full width when it has the energy, and one deck at a time
 *  gives way, so the body keeps the rest and falls on to the next. The hull's own figures (STRIKE in damage.js): a hole of radius R takes crush * pi R^2 * dl (R + pad). */
function bite(P, V, R0, E) {
  bt[0] = R0; bt[1] = E; const cr = V.hull?.crush, c = V.bp.cell, full = cr * Math.PI * STRIKE.dl * 1.3; if (!(cr > 0) || P.bounce > .5 || E < 1e5) return bt; const wide = Math.sqrt(P.size[0] * P.size[2]) * .5, hi = Math.max(wide, R0, .5 * c), lo = Math.min(R0, wide * .35 + .05), fit = e => { let r = Math.cbrt(e / (full)); for (let i = 0; i < 4; i++) r = Math.sqrt(e / (full * (r + STRIKE.pad))); return r; };
  let r = fit(E * .45); if (r < .5 * c) r = Math.min(fit(E), .5 * c); r = clamp(r, lo, hi); bt[0] = r; bt[1] = Math.min(E, Math.max(full * r * r * (r + STRIKE.pad), E * .3)); return bt;
}
let hits = 0; const ctr = [0, 0, 0], nor = [0, 0, 0], K2 = [0, 0, 0];
function impacts(W, P, c0, c1, again = 0) { // one strike per object and hull for the contacts c0..c1 of P; a heavy body that breaks through goes on with what still holds it
  let through = false;
  for (let c = c0; c < c1; c++) { const t = cT[c]; if (t === 9 || D[c * SW + 25] < 1.6 || D[c * SW + 29]) continue; const B = cB[c]; let seen = false; for (let q = c0; q < c && !seen; q++) if (cB[q] === B && cT[q] === t && D[q * SW + 25] >= 1.6) seen = true; if (seen) continue;
    let m = 0, foot = 0; ctr[0] = ctr[1] = ctr[2] = nor[0] = nor[1] = nor[2] = 0; for (let q = c; q < c1; q++) if (cB[q] === B && cT[q] === t && D[q * SW + 25] > 0) { const o = q * SW, v = D[o + 25]; m += v; for (let a = 0; a < 3; a++) { ctr[a] += D[o + 26 + a] * v; nor[a] += D[o + a] * v; } } const l = len3(nor[0], nor[1], nor[2]); if (l < 1e-6) continue; for (let a = 0; a < 3; a++) { ctr[a] /= m; nor[a] /= l; }
    for (let q = c; q < c1; q++) if (cB[q] === B && cT[q] === t) { const o = q * SW; foot = Math.max(foot, len3(D[o + 26] - ctr[0], D[o + 27] - ctr[1], D[o + 28] - ctr[2])); }
    const rx = ctr[0] - P.p[0], ry = ctr[1] - P.p[1], rz = ctr[2] - P.p[2], K = give(P, rx, ry, rz, nor[0], nor[1], nor[2]) + (t === 1 ? give(B, ctr[0] - B.p[0], ctr[1] - B.p[1], ctr[2] - B.p[2], nor[0], nor[1], nor[2]) : t === 2 ? B.k(ctr[0], ctr[1], ctr[2], nor[0], nor[1], nor[2]) : 0);
    { const v = P.vel, w = P.ang; let vx = v[0] + w[1] * rz - w[2] * ry, vy = v[1] + w[2] * rx - w[0] * rz, vz = v[2] + w[0] * ry - w[1] * rx; if (B) { const q = t === 2 ? B.pos : B.p, V = B.vel, U = B.ang, x = ctr[0] - q[0], y = ctr[1] - q[1], z = ctr[2] - q[2]; vx -= V[0] + U[1] * z - U[2] * y; vy -= V[1] + U[2] * x - U[0] * z; vz -= V[2] + U[0] * y - U[1] * x; } K2[0] = vx; K2[1] = vy; K2[2] = vz; }
    const vn = -(K2[0] * nor[0] + K2[1] * nor[1] + K2[2] * nor[2]); if (!(vn > 1.6)) continue; const E = .5 * vn * vn / K; let took = E;
    if (t === 2 && E > (P.sheet ? 1e6 : 1500) /* a torn sheet that sails down clatters on the deck, it does not hole it */ && (E > 3e5 || ++hits <= 12)) { // many small knocks in one step: the first dozen mark the plating
      const V = cV[c]; if (B.asleep && E > 5e4) B.wake(); const R0 = P.k.sharp ? P.k.sharp * P.scale : P.T.shape === 'ell' ? P.rad * .36 : clamp(foot > .05 ? foot * .6 + .1 : P.rad * .42, .12, 4 * P.scale + 1), [R, Eh] = bite(P, V, R0, E), vt = .5 / (len3(K2[0], K2[1], K2[2]) || 1);
      const o = { pos: [ctr[0], ctr[1], ctr[2]], dir: [K2[0] * vt - nor[0] * .5, K2[1] * vt - nor[1] * .5, K2[2] * vt - nor[2] * .5], energy: Eh, impulse: 0, radius: R, mat: P.k.rock ? 'stone' : P.k.steel ? 'steel' : P.bounce > .5 ? 'rubber' : P.k.into === 'plank' ? 'wood' : 'steel', vessel: V, body: B.index, prop: P }, r = W.strike ? W.strike(o) : bash(V, B, o);
      if (r && (r.punched || r.killed > 0)) { // the plating gave way: lose what it absorbed and carry on through the hole
        const ab = clamp(r.absorbed || Eh * .5, 0, E), j = (vn - Math.sqrt(Math.max(0, vn * vn - 2 * ab * K))) / K, x = nor[0] * j, y = nor[1] * j, z = nor[2] * j; through = E - ab > 4e5; push(P, rx, ry, rz, x, y, z); B.impulse(ctr[0], ctr[1], ctr[2], -x, -y, -z); if (V.load) V.load(B, ctr[0], ctr[1], ctr[2], -x, -y, -z); took = ab;
        for (let q = c0; q < c1; q++) { const o = q * SW; if (cT[q] === 2 && !cV[q].integrity[cU[q]]) { cT[q] = 9; continue; } D[o + 24] = 0; relVel(q, K2); D[o + 25] = Math.max(0, -(K2[0] * D[o] + K2[1] * D[o + 1] + K2[2] * D[o + 2])); } } }
    if (vn > 2) { if (t === 1) hurtProp(W, B, E * .5, ctr[0], ctr[1], ctr[2]); hurtProp(W, P, took * (t === 2 ? .55 : t === 1 ? .5 : .8), ctr[0], ctr[1], ctr[2]); }
    if (vn > 2.2 && W.time - P.hitT > .1 && (E > 30 || P.bounce > .3)) { P.hitT = W.time; const e = W.emit('impact', ctr, clamp(vn * Math.cbrt(P.mass) * .0016, .015, 1.6), nor.slice()); if (e) { e.energy = E; e.prop = P; e.what = P.k.steel ? 'steel' : SOUND[P.k.into] || (P.k.rock ? 'stone' : P.bounce > .5 ? 'rubber' : 'steel'); e.kind = P.kind; e.speed = vn; e.mass = P.mass; e.on = t === 2 ? 'hull' : t === 0 ? 'ground' : 'object'; } }
  }
  if (through && again < 7 && P.alive) impacts(W, P, c0, c1, again + 1);
}
let wP = null; const wall = (x, y, z, nx, ny, nz, gap) => { const p = wP.p; add(wP, null, 0, p[0] + x, p[1] + y, p[2] + z, nx, ny, nz, gap); }; // a house against the object the solver is at (yard.js)
const loc = [0, 0, 0], lod = [0, 0, 0];
function bash(V, b, o) { // stands in when the world has no strike(): dent, then punch
  const bp = V.bp, c = bp.cell, M = b.M, O = bp.origin; toLocal(M, o.pos[0], o.pos[1], o.pos[2], loc); for (let i = 0; i < 3; i++) lod[i] = M[i * 4] * o.dir[0] + M[i * 4 + 1] * o.dir[1] + M[i * 4 + 2] * o.dir[2]; const R = Math.max(o.radius, c * .6), hold = 9e5 * Math.PI * R * R * V.hull.strength, d = Math.min(c, o.energy / hold * c); if (V.dentAt) V.dentAt(loc[0], loc[1], loc[2], lod[0] * d, lod[1] * d, lod[2] * d, R + 2 * c); V.version++; if (o.energy < hold) return { punched: false, killed: 0, absorbed: o.energy };
  let killed = 0; const n = Math.ceil(R / c); for (let k = -n; k <= n; k++) for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { if ((i * i + j * j + k * k) * c * c > R * R * 1.1) continue; const x = Math.floor((loc[0] - O[0]) / c) + i, y = Math.floor((loc[1] - O[1]) / c) + j, z = Math.floor((loc[2] - O[2]) / c) + k; if (x < 0 || y < 0 || z < 0 || x >= bp.nx || y >= bp.ny || z >= bp.nz) continue; const u = x + bp.nx * (y + bp.ny * z); if (V.integrity[u] && V.owner[u] === b.index && V.damage(u, 255)) killed++; } return { punched: killed > 0, killed, absorbed: hold };
}

// ---------------------------------------------------------------------------------------------------------------- solver
function warm(P, c) { // impulses of the same contact in the last step
  const o = c * SW, w = P.wp, B = cB[c]; let best = -1, bd = (.12 * P.rad + .03) ** 2; for (let i = 0; i < P.wn; i++) { if (P.wB[i] !== B) continue; const q = i * 7, d = (w[q] - D[o + 3]) ** 2 + (w[q + 1] - D[o + 4]) ** 2 + (w[q + 2] - D[o + 5]) ** 2; if (d < bd) { bd = d; best = q; } } if (best < 0) return; const x = w[best + 4], y = w[best + 5], z = w[best + 6]; D[o + 19] = w[best + 3]; D[o + 20] = x * D[o + 11] + y * D[o + 12] + z * D[o + 13]; D[o + 21] = x * D[o + 14] + y * D[o + 15] + z * D[o + 16]; w[best] = 1e9;
}
function mass(c) { const o = c * SW, A = cA[c], x = D[o + 3], y = D[o + 4], z = D[o + 5]; D[o + 10] = 1 / (give(A, x, y, z, D[o], D[o + 1], D[o + 2]) + kB(c, D[o], D[o + 1], D[o + 2])); D[o + 17] = 1 / (give(A, x, y, z, D[o + 11], D[o + 12], D[o + 13]) + kB(c, D[o + 11], D[o + 12], D[o + 13])); D[o + 18] = 1 / (give(A, x, y, z, D[o + 14], D[o + 15], D[o + 16]) + kB(c, D[o + 14], D[o + 15], D[o + 16])); }
function rewind(P, a, b, dt) { // arrived this step: go back to the moment of touch, so nothing is ever seen sunk into a deck
  let t = 0, V = null; for (let c = a; c < b; c++) { const o = c * SW; if (cT[c] === 9 || D[o + 29] || D[o + 25] < 1 || D[o + 9] > -.02) continue; t = Math.max(t, Math.min(dt, (-D[o + 9] - SLOP) / D[o + 25])); if (cB[c]) V = cB[c].vel; } if (!t) return; const v = P.vel, x = (v[0] - (V ? V[0] : 0)) * t, y = (v[1] - (V ? V[1] : 0)) * t, z = (v[2] - (V ? V[2] : 0)) * t; P.p[0] -= x; P.p[1] -= y; P.p[2] -= z; for (let c = a; c < b; c++) { const o = c * SW; D[o + 9] -= x * D[o] + y * D[o + 1] + z * D[o + 2]; }
}
const rv = [0, 0, 0], near = [], solid = [], loose = []; let touch = new Uint8Array(600), XR = new Float64Array(1800); const SI = [];
function solve(W, L, dt, ns, late, others, framed) { // L: awake objects that move now; others: everything they may touch
  nc = 0; steps = ns; const n = L.length;
  for (let i = 0; i < n; i++) { const P = L[i]; if (!framed) frame(P); P.c0 = nc; const v = P.vel, idle = P.kind === 'debris' && P.lag < 2 && !P.fast && P.none === W.tick - 1 && v[0] * v[0] + v[1] * v[1] + v[2] * v[2] < 30; if (idle) P.inHull = P.inWas; /* a splinter that touched nothing a step ago has come a few centimetres since */ else { P.inHull = 0; if (!P.ghost) { hullContacts(W, P, late); groundContacts(W, P, i); if (W.walls && P.kind !== 'debris' && P.rad > .5) { wP = P; W.walls(P, W, wall); } if (nc === P.c0) { P.none = W.tick; P.inWas = P.inHull; } } }
    if (P.tether) { const T = P.tether, h = P.T.hook || ZERO, R = P.R, x = R[0] * h[0] + R[3] * h[1] + R[6] * h[2], y = R[1] * h[0] + R[4] * h[1] + R[7] * h[2], z = R[2] * h[0] + R[5] * h[1] + R[8] * h[2], dx = T.pos[0] - P.p[0] - x, dy = T.pos[1] - P.p[1] - y, dz = T.pos[2] - P.p[2] - z, d = len3(dx, dy, dz) || 1; if (d > T.len - .05) { const c = add(P, null, 0, P.p[0] + x, P.p[1] + y, P.p[2] + z, dx / d, dy / d, dz / d, T.len - d); if (c >= 0) { D[c * SW + 22] = D[c * SW + 23] = 0; D[c * SW + 29] = 1; } } }
    P.c1 = nc; }
  solid.length = 0; for (let j = 0; j < others.length; j++) if (others[j].kind !== 'debris') solid.push(others[j]); // splinters do not meet each other
  const packed = n > 3; if (packed) { if (XR.length < others.length * 3) XR = new Float64Array(others.length * 6); for (let j = 0, m = 0; j < others.length; j++) { const B = others[j], b = B.p; XR[j * 3] = b[0]; XR[j * 3 + 1] = b[2]; XR[j * 3 + 2] = B.rad + SKIN; if (B.kind !== 'debris') SI[m++] = j; } }
  near.length = 0; for (let i = 0; i < n; i++) { const A = L[i]; if (A.ghost) continue; const deb = A.kind === 'debris', a = A.p, oth = deb ? solid : others, ax = a[0], az = a[2], ar = A.rad; for (let j = 0; j < oth.length; j++) { if (packed) { const e = (deb ? SI[j] : j) * 3, u = ax - XR[e], w = az - XR[e + 1], R = ar + XR[e + 2]; if (u > R || u < -R || w > R || w < -R) continue; } const B = oth[j], b = B.p, R = A.rad + B.rad + SKIN, x = a[0] - b[0]; if (x > R || x < -R) continue; const z = a[2] - b[2]; if (z > R || z < -R) continue; const y = a[1] - b[1]; if (y > R || y < -R) continue;
    if (B === A || !B.alive || B.ghost || deb && B.kind === 'debris') continue; if (A.afar && B.afar && A.inHull && B.inHull) continue; /* nobody sees two boxes touch inside a wreck 150 m away */ if (A.fast ? false : B.fast || B.mv === W.mvId && B.li < A.li) continue; if (B.mv !== W.mvId) frame(B); const s = nc; pair(A, B); if (nc > s) near.push(s, nc); } }
  // approach speed, tangents, friction, masses, warm start
  for (let c = 0; c < nc; c++) { const o = c * SW, A = cA[c], B = cB[c], nx = D[o], ny = D[o + 1], nz = D[o + 2]; relVel(c, rv); const vn = rv[0] * nx + rv[1] * ny + rv[2] * nz; D[o + 25] = -vn;
    if (cT[c] === 3 && vn < -.35) { wake(B); for (let q = 0; q < nc; q++) if (cB[q] === B && cT[q] === 3) { cT[q] = 1; if (q < c) mass(q); } }
    let tx, ty, tz, wh = false; if (A.k.wheels && !A.dents && Math.abs(A.R[3] * nx + A.R[4] * ny + A.R[5] * nz) > .85) { tx = A.R[0]; ty = A.R[1]; tz = A.R[2]; wh = true; } else if (Math.abs(nx) < .7) { tx = 1; ty = 0; tz = 0; } else { tx = 0; ty = 1; tz = 0; } const d = tx * nx + ty * ny + tz * nz; tx -= d * nx; ty -= d * ny; tz -= d * nz; const l = 1 / len3(tx, ty, tz); tx *= l; ty *= l; tz *= l; D[o + 11] = tx; D[o + 12] = ty; D[o + 13] = tz; D[o + 14] = ny * tz - nz * ty; D[o + 15] = nz * tx - nx * tz; D[o + 16] = nx * ty - ny * tx; mass(c); if (D[o + 29]) continue;
    let mu = A.mu, e = A.bounce; if (cT[c] === 1 || cT[c] === 3) { mu = Math.sqrt(mu * B.mu); e = Math.max(e, B.bounce); } else if (cT[c] === 0) mu = Math.max(mu, .55); else if (cV[c].hull.ice) mu = .05; D[o + 23] = mu; D[o + 22] = wh ? Math.min(mu, .055) : mu; D[o + 24] = -vn > .9 ? e : 0; warm(A, c); }
  hits = 0;
  for (let i = 0; i < n; i++) { const P = L[i]; if (P.c1 > P.c0) { impacts(W, P, P.c0, P.c1); rewind(P, P.c0, P.c1, dt); } } for (let i = 0; i < near.length; i += 2) impacts(W, cA[near[i]], near[i], near[i + 1]);
  // what touches nothing flies or drifts on in a single step; only the rest goes through the solver
  if (touch.length < n) touch = new Uint8Array(n * 2); let m = 0; if (L.length > 1) { touch.fill(0, 0, n); for (let i = 0; i < n; i++) L[i].ti = i; for (let c = 0; c < nc; c++) { if (cT[c] === 9) continue; const A = cA[c], B = cB[c]; touch[A.ti] = 1; if (cT[c] === 1 && L[B.ti] === B) touch[B.ti] = 1; }
    loose.length = 0; for (let i = 0; i < n; i++) { const P = L[i]; if (touch[i]) loose[m++] = P; else drift(P, dt); } if (m) soften(loose, m, dt, ns); } else soften(L, n, dt, ns);
  finish(W, L, dt);
}
// The iterations run on flat arrays: velocities by slot, and per contact three rows (normal, two tangents) of
// [direction 3, rA x dir 3, rB x dir 3, change of vA 3, wA 3, vB 3, wB 3 per unit impulse].
const RW = 21, Q = new Float64Array(CM * RW * 3), sA = new Int32Array(CM), sB = new Int32Array(CM), bods = []; let U = new Float64Array(6 * 600);
function row(c, k, x, y, z, B, t) {
  const o = c * SW, q = (c * 3 + k) * RW, A = cA[c], ax = D[o + 3], ay = D[o + 4], az = D[o + 5], bx = D[o + 6], by = D[o + 7], bz = D[o + 8], u = ay * z - az * y, v = az * x - ax * z, w = ax * y - ay * x, J = A.J, m = 1 / A.mass; Q[q] = x; Q[q + 1] = y; Q[q + 2] = z; Q[q + 3] = u; Q[q + 4] = v; Q[q + 5] = w; Q[q + 9] = x * m; Q[q + 10] = y * m; Q[q + 11] = z * m; Q[q + 12] = J[0] * u + J[3] * v + J[4] * w; Q[q + 13] = J[3] * u + J[1] * v + J[5] * w; Q[q + 14] = J[4] * u + J[5] * v + J[2] * w;
  if (!B) { for (let i = 6; i < 9; i++) Q[q + i] = Q[q + 9 + i] = Q[q + 12 + i] = 0; return; } const e = by * z - bz * y, f = bz * x - bx * z, g = bx * y - by * x; Q[q + 6] = e; Q[q + 7] = f; Q[q + 8] = g; if (t === 3 || t === 2 && B.asleep) { for (let i = 15; i < 21; i++) Q[q + i] = 0; return; }
  if (t === 1) { const n = 1 / B.mass; Q[q + 15] = x * n; Q[q + 16] = y * n; Q[q + 17] = z * n; } else { const I = B.invM; Q[q + 15] = I[0] * x + I[3] * y + I[4] * z; Q[q + 16] = I[3] * x + I[1] * y + I[5] * z; Q[q + 17] = I[4] * x + I[5] * y + I[2] * z; } const K = t === 1 ? B.J : B.invI; Q[q + 18] = K[0] * e + K[3] * f + K[4] * g; Q[q + 19] = K[3] * e + K[1] * f + K[5] * g; Q[q + 20] = K[4] * e + K[5] * f + K[2] * g;
}
function drift(P, h) { const f = P.f, v = P.vel, w = P.ang, p = P.p; for (let k = 0; k < 3; k++) { v[k] += f[k] * h; w[k] += f[k + 3] * h; } let k = len3(v[0], v[1], v[2]); if (k > 260) { k = 260 / k; v[0] *= k; v[1] *= k; v[2] *= k; } k = len3(w[0], w[1], w[2]); const cap = Math.min(90, 40 + 30 / P.rad); if (k > cap) { k = cap / k; w[0] *= k; w[1] *= k; w[2] *= k; }
  const g = h * (steps - 1) / (2 * steps); for (let k = 0; k < 3; k++) p[k] += (v[k] - f[k] * g) * h; integrateQuat(P.q, w, h); } // the correction gives the same path as steps small steps
function slot(X, i) { X.si = i; const v = X.vel, w = X.ang, o = i * 6; U[o] = v[0]; U[o + 1] = v[1]; U[o + 2] = v[2]; U[o + 3] = w[0]; U[o + 4] = w[1]; U[o + 5] = w[2]; }
/** One sweep over the contacts: friction, then the normal. Arrays and numbers only, so the engine keeps the fast version. */
function sweep(q, u, d, m, back, first, h, rate, ms, soft) {
  for (let i = 0; i < m; i++) { const c = ord[back ? m - 1 - i : i], o = c * SW, a = sA[c], b = sB[c], r0 = c * 3 * RW, r1 = r0 + RW, r2 = r1 + RW, jn = d[o + 19], sep = d[o + 9]; let e = 0, g = 1, r = 0; if (sep > 0) e = sep / h; else if (first) { e = Math.max(rate * Math.min(0, sep + SLOP), d[o + 29] ? -30 : -3.5); g = ms; r = soft; }
    if (b) { let a0 = u[a], a1 = u[a + 1], a2 = u[a + 2], a3_ = u[a + 3], a4 = u[a + 4], a5 = u[a + 5], b0 = u[b], b1 = u[b + 1], b2 = u[b + 2], b3 = u[b + 3], b4 = u[b + 4], b5 = u[b + 5];
        if (jn > 0 && d[o + 23] > 0) { const o1 = d[o + 20], o2 = d[o + 21]; let n1 = o1 - (q[r1] * (a0 - b0) + q[r1 + 1] * (a1 - b1) + q[r1 + 2] * (a2 - b2) + q[r1 + 3] * a3_ + q[r1 + 4] * a4 + q[r1 + 5] * a5 - q[r1 + 6] * b3 - q[r1 + 7] * b4 - q[r1 + 8] * b5) * d[o + 17], n2 = o2 - (q[r2] * (a0 - b0) + q[r2 + 1] * (a1 - b1) + q[r2 + 2] * (a2 - b2) + q[r2 + 3] * a3_ + q[r2 + 4] * a4 + q[r2 + 5] * a5 - q[r2 + 6] * b3 - q[r2 + 7] * b4 - q[r2 + 8] * b5) * d[o + 18]; const l1 = jn * d[o + 22], l2 = jn * d[o + 23]; if (l1 === l2) { const r = Math.sqrt(n1 * n1 + n2 * n2); if (r > l1) { const k = l1 / r; n1 *= k; n2 *= k; } } else { n1 = n1 < -l1 ? -l1 : n1 > l1 ? l1 : n1; n2 = n2 < -l2 ? -l2 : n2 > l2 ? l2 : n2; } const j1 = n1 - o1, j2 = n2 - o2; a0 += q[r1 + 9] * j1; a1 += q[r1 + 10] * j1; a2 += q[r1 + 11] * j1; a3_ += q[r1 + 12] * j1; a4 += q[r1 + 13] * j1; a5 += q[r1 + 14] * j1; b0 -= q[r1 + 15] * j1; b1 -= q[r1 + 16] * j1; b2 -= q[r1 + 17] * j1; b3 -= q[r1 + 18] * j1; b4 -= q[r1 + 19] * j1; b5 -= q[r1 + 20] * j1; a0 += q[r2 + 9] * j2; a1 += q[r2 + 10] * j2; a2 += q[r2 + 11] * j2; a3_ += q[r2 + 12] * j2; a4 += q[r2 + 13] * j2; a5 += q[r2 + 14] * j2; b0 -= q[r2 + 15] * j2; b1 -= q[r2 + 16] * j2; b2 -= q[r2 + 17] * j2; b3 -= q[r2 + 18] * j2; b4 -= q[r2 + 19] * j2; b5 -= q[r2 + 20] * j2; d[o + 20] = n1; d[o + 21] = n2; }
        const w = Math.max(0, jn - d[o + 10] * g * (q[r0] * (a0 - b0) + q[r0 + 1] * (a1 - b1) + q[r0 + 2] * (a2 - b2) + q[r0 + 3] * a3_ + q[r0 + 4] * a4 + q[r0 + 5] * a5 - q[r0 + 6] * b3 - q[r0 + 7] * b4 - q[r0 + 8] * b5 + e) - r * jn); if (w !== jn) { d[o + 19] = w; const j = w - jn; a0 += q[r0 + 9] * j; a1 += q[r0 + 10] * j; a2 += q[r0 + 11] * j; a3_ += q[r0 + 12] * j; a4 += q[r0 + 13] * j; a5 += q[r0 + 14] * j; b0 -= q[r0 + 15] * j; b1 -= q[r0 + 16] * j; b2 -= q[r0 + 17] * j; b3 -= q[r0 + 18] * j; b4 -= q[r0 + 19] * j; b5 -= q[r0 + 20] * j; }
        u[a] = a0; u[a + 1] = a1; u[a + 2] = a2; u[a + 3] = a3_; u[a + 4] = a4; u[a + 5] = a5; u[b] = b0; u[b + 1] = b1; u[b + 2] = b2; u[b + 3] = b3; u[b + 4] = b4; u[b + 5] = b5;
    } else { let a0 = u[a], a1 = u[a + 1], a2 = u[a + 2], a3_ = u[a + 3], a4 = u[a + 4], a5 = u[a + 5];
        if (jn > 0 && d[o + 23] > 0) { const o1 = d[o + 20], o2 = d[o + 21]; let n1 = o1 - (q[r1] * a0 + q[r1 + 1] * a1 + q[r1 + 2] * a2 + q[r1 + 3] * a3_ + q[r1 + 4] * a4 + q[r1 + 5] * a5) * d[o + 17], n2 = o2 - (q[r2] * a0 + q[r2 + 1] * a1 + q[r2 + 2] * a2 + q[r2 + 3] * a3_ + q[r2 + 4] * a4 + q[r2 + 5] * a5) * d[o + 18]; const l1 = jn * d[o + 22], l2 = jn * d[o + 23]; if (l1 === l2) { const r = Math.sqrt(n1 * n1 + n2 * n2); if (r > l1) { const k = l1 / r; n1 *= k; n2 *= k; } } else { n1 = n1 < -l1 ? -l1 : n1 > l1 ? l1 : n1; n2 = n2 < -l2 ? -l2 : n2 > l2 ? l2 : n2; } const j1 = n1 - o1, j2 = n2 - o2; a0 += q[r1 + 9] * j1; a1 += q[r1 + 10] * j1; a2 += q[r1 + 11] * j1; a3_ += q[r1 + 12] * j1; a4 += q[r1 + 13] * j1; a5 += q[r1 + 14] * j1; a0 += q[r2 + 9] * j2; a1 += q[r2 + 10] * j2; a2 += q[r2 + 11] * j2; a3_ += q[r2 + 12] * j2; a4 += q[r2 + 13] * j2; a5 += q[r2 + 14] * j2; d[o + 20] = n1; d[o + 21] = n2; }
        const w = Math.max(0, jn - d[o + 10] * g * (q[r0] * a0 + q[r0 + 1] * a1 + q[r0 + 2] * a2 + q[r0 + 3] * a3_ + q[r0 + 4] * a4 + q[r0 + 5] * a5 + e) - r * jn); if (w !== jn) { d[o + 19] = w; const j = w - jn; a0 += q[r0 + 9] * j; a1 += q[r0 + 10] * j; a2 += q[r0 + 11] * j; a3_ += q[r0 + 12] * j; a4 += q[r0 + 13] * j; a5 += q[r0 + 14] * j; }
        u[a] = a0; u[a + 1] = a1; u[a + 2] = a2; u[a + 3] = a3_; u[a + 4] = a4; u[a + 5] = a5;
    } }
}
function soften(L, n, dt, ns) {
  const h = dt / ns, om = 2 * Math.PI * Math.min(30, .22 / h), a1 = 10 + h * om, a2 = h * om * a1, a3 = 1 / (1 + a2), rate = om / a1, ms = a2 * a3; let ne = n + 1; if (U.length < 6 * (n + 600)) U = new Float64Array(12 * (n + 600)); U.fill(0, 0, 6); bods.length = 0;
  for (let i = 0; i < n; i++) slot(L[i], i + 1); let m = 0; for (let c = 0; c < nc; c++) { if (cT[c] === 9) continue; const B = cB[c], t = cT[c], o = c * SW; if (B && !(B.si > 0 && B.si < ne && (B.si <= n ? L[B.si - 1] === B : bods[B.si - n - 1] === B))) { bods.push(B); slot(B, ne++); }
    sA[c] = cA[c].si * 6; sB[c] = B ? B.si * 6 : 0; row(c, 0, D[o], D[o + 1], D[o + 2], B, t); row(c, 1, D[o + 11], D[o + 12], D[o + 13], B, t); row(c, 2, D[o + 14], D[o + 15], D[o + 16], B, t); ord[m++] = c; }
  for (let s = 0; s < ns; s++) {
    for (let i = 0; i < n; i++) { const f = L[i].f, o = i * 6 + 6; for (let k = 0; k < 6; k++) U[o + k] += f[k] * h; }
    for (let i = 0; i < m; i++) { const c = ord[i], o = c * SW; for (let k = 0; k < 3; k++) { const j = D[o + 19 + k]; if (j) kick((c * 3 + k) * RW, sA[c], sB[c], j); } }
    for (let pass = 0; pass < 2; pass++) {
      sweep(Q, U, D, m, s & 1, pass === 0, h, rate, ms, a3);
      if (pass) continue; for (let i = 0; i < n; i++) { const P = L[i], p = P.p, o = i * 6 + 6; let k = len3(U[o], U[o + 1], U[o + 2]); if (k > 260) { k = 260 / k; U[o] *= k; U[o + 1] *= k; U[o + 2] *= k; } k = len3(U[o + 3], U[o + 4], U[o + 5]); const cap = Math.min(90, 40 + 30 / P.rad); if (k > cap) { k = cap / k; U[o + 3] *= k; U[o + 4] *= k; U[o + 5] *= k; } p[0] += U[o] * h; p[1] += U[o + 1] * h; p[2] += U[o + 2] * h; w3[0] = U[o + 3]; w3[1] = U[o + 4]; w3[2] = U[o + 5]; integrateQuat(P.q, w3, h); }
      for (let i = 0; i < m; i++) { const c = ord[i]; D[c * SW + 9] += along(c * 3 * RW, sA[c], sB[c]) * h; } } }
  for (let i = 0; i < m; i++) { const c = ord[i], o = c * SW, e = D[o + 24], u = D[o + 25]; if (!e || u < 1 || !(D[o + 19] > 0)) continue; const j = D[o + 10] * (e * u - along(c * 3 * RW, sA[c], sB[c])); if (j > 0) kick(c * 3 * RW, sA[c], sB[c], j); }
  for (let i = 1; i < ne; i++) { const X = i <= n ? L[i - 1] : bods[i - n - 1], v = X.vel, w = X.ang, o = i * 6; X.si = 0; if (X.zz) continue; v[0] = U[o]; v[1] = U[o + 1]; v[2] = U[o + 2]; w[0] = U[o + 3]; w[1] = U[o + 4]; w[2] = U[o + 5]; } bods.length = 0;
}
const ord = new Int32Array(CM), w3 = [0, 0, 0];
function along(q, a, b) { if (!b) return Q[q] * U[a] + Q[q + 1] * U[a + 1] + Q[q + 2] * U[a + 2] + Q[q + 3] * U[a + 3] + Q[q + 4] * U[a + 4] + Q[q + 5] * U[a + 5]; return Q[q] * (U[a] - U[b]) + Q[q + 1] * (U[a + 1] - U[b + 1]) + Q[q + 2] * (U[a + 2] - U[b + 2]) + Q[q + 3] * U[a + 3] + Q[q + 4] * U[a + 4] + Q[q + 5] * U[a + 5] - Q[q + 6] * U[b + 3] - Q[q + 7] * U[b + 4] - Q[q + 8] * U[b + 5]; }
function kick(q, a, b, j) { U[a] += Q[q + 9] * j; U[a + 1] += Q[q + 10] * j; U[a + 2] += Q[q + 11] * j; U[a + 3] += Q[q + 12] * j; U[a + 4] += Q[q + 13] * j; U[a + 5] += Q[q + 14] * j; if (b) { U[b] -= Q[q + 15] * j; U[b + 1] -= Q[q + 16] * j; U[b + 2] -= Q[q + 17] * j; U[b + 3] -= Q[q + 18] * j; U[b + 4] -= Q[q + 19] * j; U[b + 5] -= Q[q + 20] * j; } }
function finish(W, L, dt) { // rolling resistance, warm data, supports and calm timers
  for (let i = 0; i < L.length; i++) { const P = L[i]; P.wn = P.bn = P.jn = P.sup.length = 0; P.bb = null; }
  for (let c = 0; c < nc; c++) { const t = cT[c], o = c * SW, j = D[o + 19]; if (t === 9 || !(j > 0) || D[o + 29]) continue; const A = cA[c], B = cB[c]; if (A.wn < 12) { const q = A.wn * 7, w = A.wp; A.wB[A.wn++] = B; w[q] = D[o + 3]; w[q + 1] = D[o + 4]; w[q + 2] = D[o + 5]; w[q + 3] = j; for (let k = 0; k < 3; k++) w[q + 4 + k] = D[o + 11 + k] * D[o + 20] + D[o + 14 + k] * D[o + 21]; }
    A.jn += j; if (D[o + 1] > .3) { if (t === 2) { A.bb = B; A.bV = cV[c]; if (A.bn < 4) A.bu[A.bn++] = cU[c]; A.bnn[0] = D[o]; A.bnn[1] = D[o + 1]; A.bnn[2] = D[o + 2]; if (cV[c].load && A.mass > .004 * B.mass) { const k = -j * steps; cV[c].load(B, D[o + 26], D[o + 27], D[o + 28], D[o] * k, D[o + 1] * k, D[o + 2] * k); } } else if (t === 0) { if (!A.bb) A.bb = W; } else if (A.sup.length < 4 && !A.sup.includes(B)) A.sup.push(B); }
    else if (t === 1 && D[o + 1] < -.3 && B.sup.length < 4 && !B.sup.includes(A)) B.sup.push(A); }
  for (let i = 0; i < L.length; i++) { const P = L[i], w = P.ang; let vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0; const s = P.bb && P.bb !== W ? P.bb : P.bb ? null : P.sup[0]; if (s) { const o = s.invM ? s.pos : s.p, V = s.vel, U = s.ang, x = P.p[0] - o[0], y = P.p[1] - o[1], z = P.p[2] - o[2]; vx = V[0] + U[1] * z - U[2] * y; vy = V[1] + U[2] * x - U[0] * z; vz = V[2] + U[0] * y - U[1] * x; wx = U[0]; wy = U[1]; wz = U[2]; }
    if (P.jn > 0 && !P.motor) { const dx = w[0] - wx, dy = w[1] - wy, dz = w[2] - wz, m = len3(dx, dy, dz); if (m > 1e-6) { const k = P.roll ? Math.min(1, P.roll * P.rad * P.jn * steps * P.T.iv[0] / P.mass / m) : P.T.shape === 'cyl' ? Math.min(1, dt * .15) : 0; w[0] -= dx * k; w[1] -= dy * k; w[2] -= dz * k; } }
    const rl = len3(P.vel[0] - vx, P.vel[1] - vy, P.vel[2] - vz), rw = len3(w[0] - wx, w[1] - wy, w[2] - wz) * Math.min(1.5, P.rad); if ((P.bb || P.sup.length) && rl < .09 && rw < .09 && !P.held && !P.motor && !P.tether) { P.still += dt * (P.lag || 1); if (P.still > .7) nap(W, P); } else P.still = 0; }
}
// ---- sleep: an object at rest rides the hull it lies on for almost nothing
const dsl = [0, 0, 0];
function wake(P) { P.zz = false; P.still = 0; P.bed = null; }
function dentSum(V, l0) { let s = 0; const l = dsl; l[0] = l0[0]; l[1] = l0[1]; l[2] = l0[2]; if (V.bendMax > .05) { V.bendAt(l[0], v3); l[1] -= v3[0]; l[2] -= v3[1]; } for (let y = .5; y < 2; y++) if (dentOf(V, l[0], l[1] - y, l[2], dv)) s += dv[0] + dv[1] * 2 + dv[2]; return s; }
function nap(W, P) {
  let bed = P.bb, bV = P.bV; for (const s of P.sup) { if (!s.alive || !(s.zz || s.still > .5)) return; if (!bed && s.zz && s.bed) { bed = s.bed.b || W; bV = s.bed.V; } } if (!bed) return; const T = P.T, lying = T.shape === 'sphere' || T.shape === 'cyl' && Math.abs(P.R[T.ax * 3] * P.bnn[0] + P.R[T.ax * 3 + 1] * P.bnn[1] + P.R[T.ax * 3 + 2] * P.bnn[2]) < .8;
  const Z = { b: null, V: null, l: [0, 0, 0], q: [0, 0, 0, 1], n: [0, 1, 0], ver: 0, sub: P.sub, sup: P.sup.slice(), u: null, lim: 1, dent: 0 };
  if (bed !== W) { const b = bed; if (!b.alive || b.pending || !bV) return; Z.b = b; Z.V = bV; Z.ver = bV.version; toLocal(b.M, P.p[0], P.p[1], P.p[2], Z.l); const a = b.quat; mulQ(-a[0], -a[1], -a[2], a[3], P.q, Z.q); if (P.bb === b) { Z.u = Array.from(P.bu.subarray(0, P.bn)); const n = P.bnn, M = b.M; Z.n = [M[0] * n[0] + M[1] * n[1] + M[2] * n[2], M[4] * n[0] + M[5] * n[1] + M[6] * n[2], M[8] * n[0] + M[9] * n[1] + M[10] * n[2]]; }
    Z.lim = P.k.wheels && !P.dents ? .05 : lying ? .012 + P.roll * .6 : P.mu * .8; Z.dent = dentSum(bV, Z.l);  if (bV.bendAt) { bV.bendAt(Z.l[0], v3); Z.by = v3[0]; Z.bz = v3[1]; } if (lying && len3(P.bnn[0], 0, P.bnn[2]) > Z.lim * .9) return; }
  P.bed = Z; P.zz = true; P.still = 10; P.vel[0] = P.vel[1] = P.vel[2] = P.ang[0] = P.ang[1] = P.ang[2] = 0; if (Z.b) { Z.b.velAt(P.p[0], P.p[1], P.p[2], l3); for (let i = 0; i < 3; i++) P.vel[i] = l3[i]; } for (let i = 0; i < 3; i++) P.sv[i] = P.vel[i];
}
function mulQ(x, y, z, w, b, o) { const X = b[0], Y = b[1], Z = b[2], Q = b[3]; o[0] = w * X + x * Q + y * Z - z * Y; o[1] = w * Y - x * Z + y * Q + z * X; o[2] = w * Z + x * Y - y * X + z * Q; o[3] = w * Q - x * X - y * Y - z * Z; }
function dream(W, P, dt) { // asleep: ride along, press on the deck, notice what changed. false = woke up
  const Z = P.bed, v = P.vel, sv = P.sv, p = P.p; if (!Z || P.still < 5 || P.held || P.tether || P.fuse >= 0 || P.breakNow || len3(v[0] - sv[0], v[1] - sv[1], v[2] - sv[2]) > .3) { wake(P); return false; } for (const s of Z.sup) if (!s.alive || !s.zz) { wake(P); return false; }
  const b = Z.b; if (!b) { v[0] = v[1] = v[2] = sv[0] = sv[1] = sv[2] = 0; if (((W.tick + P.li) & 15) === 0) { const s = clamp((W.ocean.heightAt(p[0], p[2]) - p[1]) / P.size[1] + .5, 0, 1); if (Math.abs(s - clamp(Z.sub, 0, 1)) > .35) { wake(P); return false; } } return true; }
  if (!b.alive || b.pending || Z.V.bodies[b.index] !== b || (W.tick & 7) === 0 && !W.vessels.includes(Z.V)) { wake(P); return false; }
  if (Z.V.version !== Z.ver) { Z.ver = Z.V.version; if (Z.u) for (const u of Z.u) if (!Z.V.integrity[u] || Z.V.owner[u] !== b.index) { wake(P); return false; } if (Math.abs(dentSum(Z.V, Z.l) - Z.dent) > .01) { wake(P); return false; } }
  if (Z.V.bendMax > .05 && (W.tick + P.li & 3) === 0) { Z.V.bendAt(Z.l[0], v3); if (Math.abs(v3[0] - Z.by) + Math.abs(v3[1] - Z.bz) > .03) { wake(P); return false; } }
  const M = b.M, l = Z.l; dirToWorld(M, Z.n[0], Z.n[1], Z.n[2], n3); if (n3[1] < .2 || Math.sqrt(Math.max(0, 1 - n3[1] * n3[1])) / n3[1] > Z.lim) { wake(P); return false; }
  p[0] = M[0] * l[0] + M[4] * l[1] + M[8] * l[2] + M[12]; p[1] = M[1] * l[0] + M[5] * l[1] + M[9] * l[2] + M[13]; p[2] = M[2] * l[0] + M[6] * l[1] + M[10] * l[2] + M[14]; const a = b.quat; mulQ(a[0], a[1], a[2], a[3], Z.q, P.q); b.velAt(p[0], p[1], p[2], l3); if (len3(l3[0] - sv[0], l3[1] - sv[1], l3[2] - sv[2]) > .3) { wake(P); return false; }
  if (((W.tick + P.li) & 15) === 0) { P.inHull = 1; seaLevel(W, P); const s = clamp((S.y - p[1]) / P.size[1] + .5, 0, 1); if (Math.abs(s - clamp(Z.sub, 0, 1)) > .3) { wake(P); return false; } }
  b.velAt(p[0], p[1], p[2], l3); if (!b.asleep) b.impulse(p[0], p[1], p[2], 0, -P.mass * G * dt, 0); for (let i = 0; i < 3; i++) { v[i] = sv[i] = l3[i]; P.ang[i] = b.ang[i]; p[i] += l3[i] * dt; } integrateQuat(P.q, b.ang, dt); return true;
}

// ---------------------------------------------------------------------------------------------------------------- step
const awake = [], slow = [], one = [null];
/** Advances every loose object and piece of wreckage one fixed step. L = props then debris. */
/** Thrown by the front of a very large bomb: a path through the air, a splash, sinking or lying still. No contact with plates or with each other; there are too many at once and nobody sees one touch. */
function fly(W, P, dt, i) {
  const p = P.p, v = P.vel, w = P.ang; if (P.lain) { v[0] = v[1] = v[2] = w[0] = w[1] = w[2] = 0; return; } if (P.ground === undefined || (W.tick + i & 7) === 0) { P.sea = W.ocean.heightAt(p[0], p[2]); P.ground = W.terrain.heightAt(p[0], p[2]); }
  const wet = p[1] < P.sea, sp = len3(v[0], v[1], v[2]); let k;
  if (wet) { if (!P.inSea) { P.inSea = true; if (sp > 6 && P.rad > .8 && W.tick - (W.flyT || 0) > 3) { W.flyT = W.tick; W.emit('splash', [p[0], P.sea, p[2]], Math.min(2, P.rad * sp * .02)); } } P.sub = 1; k = 1 / (1 + dt * (2.2 + sp * .12)); v[1] += (P.kind !== 'debris' && P.k.floats !== false || P.wood ? Math.min(6, (P.sea - p[1]) * 7) : -6) * dt; }
  else { P.sub = 0; k = 1 / (1 + dt * sp * .012 / Math.max(.4, P.rad)); v[1] -= 9.81 * dt; }
  v[0] *= k; v[1] *= k; v[2] *= k; const h = Math.min(P.size[0], P.size[1], P.size[2]) / 2; p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt; integrateQuat(P.q, w, dt); if (wet) { w[0] *= k; w[1] *= k; w[2] *= k; }
  if (p[1] < P.ground + h) { p[1] = P.ground + h; if (v[1] < -6 && !wet) { v[1] *= -.25; v[0] *= .5; v[2] *= .5; w[0] *= .5; w[2] *= .5; } else P.lain = true; } if (wet && P.kind === 'debris' && p[1] < P.sea - 40) P.life = Math.min(P.life, P.age + 1);
}
const FAR2 = 150 * 150;
/** Farther than 150 m from the camera (less the size of the thing)? Without a camera: no. */
export const far = (p, r = 0) => { const c = eye.camera?.position; if (!c) return false; const x = p[0] - c.x, y = p[1] - c.y, z = p[2] - c.z; return x * x + y * y + z * z > (r ? (150 + r) ** 2 : FAR2); };
/** Closer than 60 m to the camera (from the edge of the thing)? */
export const beside = (p, r = 0) => { const c = eye.camera?.position; if (!c) return false; const x = p[0] - c.x, y = p[1] - c.y, z = p[2] - c.z; return x * x + y * y + z * z < (60 + r) ** 2; };
export function stepProps(W, L, dt) {
  if ((W.tick & 7) === 0 || W.many === undefined) { let n = 0, m = 0; for (const P of L) if (P.alive && !P.free && !P.zz) { n++; if (P.kind !== 'debris') m++; } W.many = n; W.manyBox = m; }
  awake.length = slow.length = 0; W.mvId = (W.mvId || 0) + 1; let hopping = false, close = 0;
  for (let i = 0; i < L.length; i++) { const P = L[i]; if (!P.alive) continue; P.age += dt; if (P.age > P.life || P.p[1] < -400) { P.alive = false; continue; } const p = P.p, q = P.q, a = P.pp, b = P.pq; a[0] = p[0]; a[1] = p[1]; a[2] = p[2]; b[0] = q[0]; b[1] = q[1]; b[2] = q[2]; b[3] = q[3]; P.fast = 0; P.li = i; if (P.lax && (P.held || P.tether || (W.tick + i & 7) === 0 && !far(p))) { P.free = P.lax = P.inSea = P.lain = false; P.none = W.tick; P.still = 0; } /* somebody comes near: a full object again, where it is and as fast as it is */
    else if (!P.free && W.many > 40 && !P.zz && (P.age > .8 || P.kind === 'debris' && P.rad < 1.2 && P.age > .3 || P.none >= W.tick - 1 && !P.inHull && P.age > .4) && !P.held && !P.tether && !P.motor && !P.ghost && !P.wheels && !(P.fuse >= 0) && !P.breakNow && (W.tick + i & (P.kind === 'debris' ? 3 : 7)) === 0 && far(p) && (P.kind === 'debris' || W.manyBox > 40 && W.manyBox--)) P.free = P.lax = true; /* very many loose things about: those far from the camera fly, float and sink by the simple rule, after .8 s even out of a hull */
    if (P.free && !P.held && !P.tether && !P.ghost) { fly(W, P, dt, i); continue; } if (P.zz && dream(W, P, dt)) continue;
    // splinters on their way down under water, touching nothing: they fall slowly and evenly, so they are worked out every fourth step and glide on in between
    P.lag = 1; if (P.kind === 'debris' && P.sub > .99 && !P.held && !P.tether && P.none >= W.tick - 1 && p[1] + P.rad < P.sea - 3) { const v = P.vel, w = P.ang; if (v[0] * v[0] + v[1] * v[1] + v[2] * v[2] < 30) { if (W.tick + i & 3) { p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt; integrateQuat(q, w, dt); P.none = W.tick; P.owed = (P.owed || 0) + 1; continue; } P.lag = 1 + Math.min(3, P.owed || 0); } }
    // small slow splinters above water are worked out every other step; in between they keep their speed, which on a deck is the speed of the deck
    if (P.lag === 1 && P.kind === 'debris' && !P.zz && P.rad < 1.2 && P.age > .2 && !P.held && !P.tether && !P.ghost && !(P.fuse >= 0) && !P.breakNow) { const v = P.vel, w = P.ang; if (!P.owed && v[0] * v[0] + v[1] * v[1] + v[2] * v[2] < 36 && len3(w[0], w[1], w[2]) * P.rad < 4) { p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt; integrateQuat(q, w, dt); if (P.none >= W.tick - 1) P.none = W.tick; P.owed = 1; continue; } P.lag = 1 + Math.min(1, P.owed || 0); }
    // whatever floats far from the camera and touches nothing rides the waves at a quarter of the rate, by the same rules, so nothing jumps when somebody comes near
    if (P.lag === 1 && P.kind !== 'debris' && P.sub > .02 && P.none >= W.tick - 1 && P.age > 2 && !P.zz && !P.held && !P.tether && !P.motor && !P.ghost && !(P.fuse >= 0) && !P.breakNow && far(p)) { const v = P.vel, w = P.ang; if (v[0] * v[0] + v[1] * v[1] + v[2] * v[2] < 36 && len3(w[0], w[1], w[2]) * P.rad < 4) { if (W.tick + i & 3) { p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt; integrateQuat(q, w, dt); P.none = W.tick; P.owed = (P.owed || 0) + 1; continue; } P.lag = 1 + Math.min(3, P.owed || 0); } }
    // a box far from the camera that lies or tumbles in a wreck: every other step, as with splinters
    P.afar = P.kind !== 'debris' && !P.held && !P.tether && !P.motor && !P.ghost && !P.wheels && !(P.fuse >= 0) && !P.breakNow && far(p); if (P.afar && P.lag === 1 && P.age > .5) { const v = P.vel, w = P.ang; if (!P.owed && (W.tick + i & 1) && v[0] * v[0] + v[1] * v[1] + v[2] * v[2] < 64 && len3(w[0], w[1], w[2]) * P.rad < 5) { p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt; integrateQuat(q, w, dt); if (P.none >= W.tick - 1) P.none = W.tick; P.owed = 1; continue; } P.lag = 1 + Math.min(1, P.owed || 0); } if (!P.afar && !close && (P.kind !== 'debris' || !far(p))) close = 1;
    P.owed = 0; awake.push(P); }
  if (!awake.length) return;
  for (let i = 0; i < awake.length; i++) { const P = awake[i], v = P.vel; frame(P); if (P.ghost) { P.f.fill(0); const k = 1 / (1 + 3 * dt); v[0] *= k; v[1] *= k; v[2] *= k; } else { const k = P.lag; forces(W, P, dt * k); if (k > 1) { const f = P.f; for (let j = 0; j < 6; j++) f[j] *= k; } } if (P.held && W.pullProp) W.pullProp(P, dt);
    // short hops when it would cross a good part of a plate, or of a neighbour, in one step
    const spin = P.T.shape === 'sphere' ? 0 : len3(P.ang[0], P.ang[1], P.ang[2]) * P.rad * .6; let hops = 1; if ((len3(v[0], v[1], v[2]) + spin) * dt > .09 && !P.ghost) {
      for (const V of W.vessels) for (const b of V.bodies) { if (!b.alive) continue; const A = b.aabb, u = b.vel, sp = len3(v[0] - u[0], v[1] - u[1], v[2] - u[2]) + spin, e = P.rad + sp * dt + 1, p = P.p; if (p[0] < A[0] - e || p[0] > A[3] + e || p[1] < A[1] - e || p[1] > A[4] + e || p[2] < A[2] - e || p[2] > A[5] + e) continue; const n = Math.ceil(sp * dt / (.36 * V.bp.cell)); if (n <= hops) continue; if (P.kind === 'debris' && V.blockMask) { toLocal(b.M, p[0], p[1], p[2], v3); let ly = v3[1], lz = v3[2]; const lx = v3[0]; if (V.bendMax > .05) { V.bendAt(lx, v3); ly -= v3[0]; lz -= v3[1]; } if (clear(W.tick, V, b, lx, ly, lz, P.rad + sp * dt + .3)) continue; } /* no plate within its way: it flies on in one go */ hops = n; }
      if (P.kind !== 'debris') for (let j = 0; j < L.length; j++) { const B = L[j]; if (B === P || B.kind === 'debris' || !B.alive || B.ghost) continue; const sp = len3(v[0] - B.vel[0], v[1] - B.vel[1], v[2] - B.vel[2]) + spin, e = P.rad + B.rad + sp * dt; if (Math.abs(P.p[0] - B.p[0]) > e || Math.abs(P.p[1] - B.p[1]) > e || Math.abs(P.p[2] - B.p[2]) > e) continue; hops = Math.max(hops, Math.ceil(sp * dt / (.8 * (P.T.thin + B.T.thin)))); } }
    if (P.afar && hops > 3) hops = 3; if (hops > 1) { P.fast = Math.min(hops, 16); hopping = true; } else { P.mv = W.mvId; slow.push(P); } }
  if (hopping) for (let i = 0; i < awake.length; i++) { const P = awake[i]; if (!P.fast) continue; one[0] = P; const h = dt / P.fast; for (let k = 0; k < P.fast && P.alive && !P.breakNow; k++) solve(W, one, h, 2, k * h, L, k === 0); }
  for (let i = 0; i < slow.length; i++) slow[i].li = i; if (slow.length) solve(W, slow, dt, close ? NS : 2, 0, L, true);
  for (let i = 0; i < awake.length; i++) { const P = awake[i], p = P.p, q = P.q, v = P.vel, w = P.ang; if (!isFinite(p[0] + p[1] + p[2] + q[0] + q[1] + q[2] + q[3] + v[0] + v[1] + v[2] + w[0] + w[1] + w[2])) { W.nanCount++; P.alive = false; for (let k = 0; k < 3; k++) { p[k] = P.pp[k]; v[k] = w[k] = 0; } for (let k = 0; k < 4; k++) q[k] = P.pq[k]; continue; } if (P.breakNow && P.alive) { frame(P); shatter(W, P); } }
}
export function stepProp(W, P, dt, idx) { if (W.all && W.all[idx] === P) { if (idx === 0) stepProps(W, W.all, dt); } else stepProps(W, [P], dt); } // the world calls this once per object: the first call moves them all
export function propPairs() {} // objects meet each other inside stepProps
export function renderProp(P, a) { const p = P.p, q = P.pp, o = P.pos; o[0] = q[0] + (p[0] - q[0]) * a; o[1] = q[1] + (p[1] - q[1]) * a; o[2] = q[2] + (p[2] - q[2]) * a; nlerp(P.pq, P.q, a, P.quat); }
function slab(P, m, o, d, max, cx, cy, cz, hx, hy, hz) {
  let t0 = 0, t1 = max, a = -1, g = 1; for (let i = 0; i < 3; i++) { const C = i === 0 ? cx : i === 1 ? cy : cz, h = i === 0 ? hx : i === 1 ? hy : hz, e = (P.p[0] - o[0]) * m[i * 3] + (P.p[1] - o[1]) * m[i * 3 + 1] + (P.p[2] - o[2]) * m[i * 3 + 2] + C, f = d[0] * m[i * 3] + d[1] * m[i * 3 + 1] + d[2] * m[i * 3 + 2]; if (Math.abs(f) < 1e-9) { if (Math.abs(e) > h) return null; continue; } let u = (e - h) / f, w = (e + h) / f; if (u > w) { const t = u; u = w; w = t; } if (u > t0) { t0 = u; a = i; g = f > 0 ? -1 : 1; } if (w < t1) t1 = w; if (t0 > t1) return null; }
  return { dist: t0, normal: a < 0 ? [0, 1, 0] : [m[a * 3] * g, m[a * 3 + 1] * g, m[a * 3 + 2] * g] };
}
export function rayProp(P, o, d, max) { // sphere, or oriented box and then its parts: { dist, normal } or null
  const T = P.T, x0 = P.p[0] - o[0], y0 = P.p[1] - o[1], z0 = P.p[2] - o[2], B = x0 * d[0] + y0 * d[1] + z0 * d[2], cc = x0 * x0 + y0 * y0 + z0 * z0, r = T.shape === 'sphere' ? T.r : P.rad * 1.02 + .1, D2 = B * B - cc + r * r; if (D2 < 0) return null; const s2 = Math.sqrt(D2); if (B + s2 < 0 || B - s2 > max) return null;
  if (T.shape === 'sphere') { const t = Math.max(0, B - s2); return { dist: t, normal: [(d[0] * t - x0) / r, (d[1] * t - y0) / r, (d[2] * t - z0) / r] }; }
  const q = P.q, x = q[0], y = q[1], z = q[2], s = q[3], F = P.off, m = [1 - 2 * (y * y + z * z), 2 * (x * y + s * z), 2 * (x * z - s * y), 2 * (x * y - s * z), 1 - 2 * (x * x + z * z), 2 * (y * z + s * x), 2 * (x * z + s * y), 2 * (y * z - s * x), 1 - 2 * (x * x + y * y)];
  const all = slab(P, m, o, d, max, F[0], F[1], F[2], P.size[0] / 2, P.size[1] / 2, P.size[2] / 2); if (!all || T.nP < 2) return all; let best = null; for (let i = 0; i < T.nP * 6; i += 6) { const a = T.parts, h = slab(P, m, o, d, max, a[i], a[i + 1], a[i + 2], a[i + 3], a[i + 4], a[i + 5]); if (h && (!best || h.dist < best.dist)) best = h; } return best;
}
export const _nc = () => nc; // contacts in the last solve, for tests
