// Ships on a ball of water that hangs in the air (oddities: the hanging sea). Gravity points to its middle and its surface is the sea.
// The whole step of such a ship is worked out in axes turned so that her "up" is away from the middle of the ball, with the top of the ball at height 0: floating, engine,
// rudder, flooding and breaking are then the ordinary ones. Positions and speeds are turned back at once, so contact, drawing and everything else see the ordinary world.
// world.globes = [{ p: [x, y, z], r, over }] is set by whoever makes the balls; V.globe is the ball a ship sails on, or null.
import { RHO, G, clamp, toWorld, dirToWorld } from './math.js';
const NEAR = 6, FAR = 26, n3 = [0, 0, 0], q4 = [0, 0, 0, 1], t3 = [0, 0, 0];
const mul = (a, b, o) => { const [x, y, z, w] = a, [X, Y, Z, W] = b; o[0] = w * X + x * W + y * Z - z * Y; o[1] = w * Y - x * Z + y * W + z * X; o[2] = w * Z + x * Y - y * X + z * W; o[3] = w * W - x * X - y * Y - z * Z; return o; };
const turn = (q, v, s = 1) => { const x = q[0] * s, y = q[1] * s, z = q[2] * s, w = q[3], a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0]), X = v[0], Y = v[1], Z = v[2]; v[0] = X + w * a + y * c - z * b; v[1] = Y + w * b + z * a - x * c; v[2] = Z + w * c + x * b - y * a; return v; };
/** Shortest turn that brings the unit vector n upright. */
const upright = (n, o) => { if (n[1] < -.9999) { o[0] = 1; o[1] = o[2] = o[3] = 0; return o; } const w = 1 + n[1], l = 1 / Math.sqrt(w * w + n[0] * n[0] + n[2] * n[2]); o[0] = -n[2] * l; o[1] = 0; o[2] = n[0] * l; o[3] = w * l; return o; };
class Skin { // the ball as a sea, seen from above in the turned axes
  constructor() { this.r = 1; this.f = 1; this.x = this.y = this.z = 0; }
  heightAt(x, z) { const dx = x - this.x, dz = z - this.z, d = dx * dx + dz * dz, r = this.r; return this.y + r + this.f * ((d < r * r ? Math.sqrt(r * r - d) : -2 * (Math.sqrt(d) - r)) - r); }
  /** The ball nestles against a hull that is long for it: under her it falls away by no more than most of her draught. Otherwise her ends would hang in the air and her own weight would break her in seconds. */
  fit(V) { const h = V.hull.L / 2, r = this.r, drop = h < r ? r - Math.sqrt(r * r - h * h) : r + 2 * (h - r); this.f = drop < .9 * V.bp.draft ? 1 : .4 * V.bp.draft / drop; }
  sample(x, z, o) { o.x = x; o.z = z; o.y = this.heightAt(x, z); o.vx = o.vy = o.vz = 0; o.foam = 0; return o; }
  disturb() {}
}
const NOBED = { heightAt: () => -500 };
export class Frame {
  constructor() { this.q = [0, 0, 0, 1]; this.c = [0, 0, 0]; this.o = [0, 0, 0]; this.sea = new Skin(); }
  set(g, u, w) { // u: from the middle to the ship, w: how much of the pull is the ball's
    const l = Math.hypot(u[0], u[1], u[2]) || 1; n3[0] = u[0] / l * w; n3[1] = u[1] / l * w + 1 - w; n3[2] = u[2] / l * w; const m = Math.hypot(n3[0], n3[1], n3[2]) || 1; for (let i = 0; i < 3; i++) n3[i] /= m;
    turn(this.q, n3); mul(upright(n3, q4), this.q.slice(), this.q); const k = 1 / Math.hypot(...this.q); for (let i = 0; i < 4; i++) this.q[i] *= k; // from the last one on: her heading does not jump, not even at the bottom of the ball
    this.c[0] = g.p[0]; this.c[1] = g.p[1]; this.c[2] = g.p[2]; this.sea.r = g.r; this.sea.y = -g.r;
  }
  into(p) { p[0] -= this.c[0]; p[1] -= this.c[1]; p[2] -= this.c[2]; turn(this.q, p); p[1] -= this.sea.r; return p; }
  back(p) { p[1] += this.sea.r; turn(this.q, p, -1); p[0] += this.c[0]; p[1] += this.c[1]; p[2] += this.c[2]; return p; }
  dirBack(v) { return turn(this.q, v, -1); }
  body(b, on) {
    const s = on ? 1 : -1, q = this.q; if (on) { this.into(b.pos); this.into(b.prevPos); } else { this.back(b.pos); this.back(b.prevPos); } turn(q, b.vel, s); turn(q, b.ang, s);
    const f = on ? q : [-q[0], -q[1], -q[2], q[3]]; mul(f, b.quat.slice(), b.quat); mul(f, b.prevQuat.slice(), b.prevQuat); const E = b.ext; if (b.extN) for (let i = 0; i < 6; i += 3) { t3[0] = E[i]; t3[1] = E[i + 1]; t3[2] = E[i + 2]; turn(q, t3, s); E[i] = t3[0]; E[i + 1] = t3[1]; E[i + 2] = t3[2]; } b.pose();
  }
}
function box(b) { // its bounds in the world again
  const M = b.M, A = b.aabb; A[0] = A[1] = A[2] = 1e9; A[3] = A[4] = A[5] = -1e9; for (let c = 0; c < 8; c++) { toWorld(M, c & 1 ? b.max[0] : b.min[0], (c & 2 ? b.max[1] : b.min[1]) + b.sb[0], (c & 4 ? b.max[2] : b.min[2]) + b.sb[1], t3); for (let i = 0; i < 3; i++) { if (t3[i] < A[i]) A[i] = t3[i]; if (t3[i] > A[i + 3]) A[i + 3] = t3[i]; } } b.wMinY = A[1]; b.wMaxY = A[4];
}
const main = V => { let m = null; for (const b of V.bodies) if (b.alive && (!m || b.mass > m.mass)) m = b; return m; };
const fresh = V => { for (const b of V.bodies) { b.gnu = 0; b.lastSub = 0; b.wake(); } }; // sea and bed under her are looked up anew
export const mayFloat = (V, g) => !g.over && !g.pricked && g.r > 2.5 && !V.hull.ice && !V.moorings.length && V.bp.mass < .15 * 4.189 * g.r ** 3 * RHO; // what is too heavy for it goes through it, as before. One that is too long may try: her ends hang in the air
function find(V, W) { const b = main(V); if (!b) return null; for (const g of W.globes) { if (!mayFloat(V, g)) continue; const a = Math.hypot(b.pos[0] - g.p[0], b.pos[1] - g.p[1], b.pos[2] - g.p[2]) - g.r; if (a < Math.min(8, 2 + b.radius * .5) && b.wMinY > W.ocean.heightAt(b.pos[0], b.pos[2]) + .3) return g; } return null; }
/** One step of a ship while there are such balls. */
export function sail(V, dt, W) {
  const b = main(V); let g = V.globe; if (g && b) { const a = Math.hypot(b.pos[0] - g.p[0], b.pos[1] - g.p[1], b.pos[2] - g.p[2]) - g.r; if (a > FAR || !W.globes.includes(g) || !mayFloat(V, g)) { V.globe = g = null; V.frame = null; fresh(V); } } // it burst, or she flew off: from here she falls into the ordinary sea
  if (!g && b && (g = find(V, W))) { V.globe = g; V.frame = new Frame(); fresh(V); }
  if (!g || !b) { V.step(dt, W); return; }
  const f = V.frame, u = [b.pos[0] - g.p[0], b.pos[1] - g.p[1], b.pos[2] - g.p[2]], a = Math.hypot(...u) - g.r, k = clamp((a - NEAR) / (FAR - NEAR), 0, 1); f.set(g, u, 1 - k * k * (3 - 2 * k)); f.sea.fit(V);
  const sea = W.ocean, bed = W.terrain; for (const x of V.bodies) f.body(x, true); W.ocean = f.sea; W.terrain = NOBED; W.frame = f;
  if (a < 4) { const v = b.vel, need = (v[0] * v[0] + v[2] * v[2]) / g.r - 6; if (need > 0) for (const x of V.bodies) if (x.alive) x.force(0, -need * Math.min(x.effM[1] || x.mass, 3 * x.mass), 0); } // a fast boat would leave so small a ball at 60 km/h: it holds her
  for (const x of V.bodies) { if (!x.alive || x === b || x.pending) continue; if (x.mass > .05 * V.bp.mass) g.pricked = true; // she has broken in two: that pricks the ball, and all of her falls into the sea (the owner of the ball lets it burst)
    const p = x.pos, l = Math.hypot(p[0], p[1] + g.r, p[2]) || 1, m = x.mass * G * (1 - k); x.force(-p[0] / l * m, m - (p[1] + g.r) / l * m, -p[2] / l * m); } // a scrap is pulled to the middle from where it is, not from where the ship is
  try { V.step(dt, W); } finally { W.ocean = sea; W.terrain = bed; W.frame = null; for (const x of V.bodies) { f.body(x, false); if (x.alive) { x.updateInverse(); box(x); } } }
}
/** Where a line of sight meets such a ball: { globe, n (unit, outwards), point, dist } or null. */
export function aimGlobe(W, o, d) { let best = null; for (const g of W.globes) { if (g.over || g.pricked || g.r <= 2.5) continue; const x = o[0] - g.p[0], y = o[1] - g.p[1], z = o[2] - g.p[2], h = x * d[0] + y * d[1] + z * d[2], q = h * h - x * x - y * y - z * z + g.r * g.r; if (q < 0) continue; const t = -h - Math.sqrt(q); if (t < 0 || best && best.dist < t) continue; const point = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]; best = { globe: g, dist: t, point, n: [(point[0] - g.p[0]) / g.r, (point[1] - g.p[1]) / g.r, (point[2] - g.p[2]) / g.r] }; } return best; }
/** How a ship lies at n with this heading: her quaternion. */
export function globeQuat(n, yaw) { const u = upright(n, [0, 0, 0, 1]); return mul([-u[0], 0, -u[2], u[3]], [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], [0, 0, 0, 1]); }
/** Lay a ship on the ball at n (from aimGlobe), upright there. Too heavy a ship is laid there all the same, but it does not carry her: -> false. */
export function putOnGlobe(W, V, g, n, yaw = 0) {
  const ok = mayFloat(V, g), q = globeQuat(n, yaw); V.reset({ x: g.p[0], z: g.p[2], pose: { pos: [0, 0, 0], quat: q } });
  const b = V.bodies[0], h = g.r - V.bp.draft + b.com[1], e = dirToWorld(b.M, b.com[0], 0, b.com[2], [0, 0, 0]); for (let i = 0; i < 3; i++) { b.pos[i] = b.prevPos[i] = g.p[i] + n[i] * h + e[i]; b.vel[i] = b.ang[i] = 0; } b.pose(); b.matrix.set(b.M); if (ok) { V.globe = g; V.frame = new Frame(); } fresh(V); return ok;
}
