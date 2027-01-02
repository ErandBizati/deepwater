// Rigid body of one connected piece of a vessel. pos is the world position of the centre of mass.
import { matFromPose, inv3, rotSym, nlerp } from './math.js';
const l6 = new Float64Array(6), tp = [0, 0, 0], tq = [0, 0, 0, 1];
/** Sea lookups of all bodies in the last substep; above 1000 points the bodies refresh their grids in turns. */
import { far } from './props.js'; // 150 m from the camera: the sea under a hull is looked up in turns of four steps
export const GRID = { points: 0, share: 1, next() { this.share = Math.min(5, Math.max(1, Math.ceil(this.points / 1000))); this.points = 0; } };

export class Body {
  constructor(index, nS, nx) {
    this.index = index; this.alive = true; this.pos = [0, 0, 0]; this.quat = [0, 0, 0, 1]; this.com = [0, 0, 0]; this.vel = [0, 0, 0]; this.ang = [0, 0, 0];
    this.mass = 1; this.matrix = new Float64Array(16); this.M = new Float64Array(16); // matrix: interpolated for drawing; M: simulation pose
    this.prevPos = [0, 0, 0]; this.prevQuat = [0, 0, 0, 1]; this.rpos = [0, 0, 0]; // rpos: pos as drawn (between the last two steps). Cameras, sounds and effects that go with the picture use this, never pos
    this.I = new Float64Array(6); this.effM = new Float64Array(3); this.effI = new Float64Array(3);
    this.invM = new Float64Array(6); this.invI = new Float64Array(6);
    this.chunks = new Int32Array(0); this.min = [0, 0, 0]; this.max = [0, 0, 0]; this.radius = 1;
    this.totVol = 0; this.subVol = 0; this.floodMass = 0; this.dirtyMass = true; this.age = 0; this.contactT = 0; this.rest = 0; this.asleep = false;
    this.ext = new Float64Array(6); this.extN = 0;
    this.wMinY = 0; this.wMaxY = 0; this.aabb = new Float64Array(6);
    this.slices = new Float64Array(nx * 5); this.crack = null; this.crackT = 0; this.parted = -1; this.pending = null; this.gphase = 0;
    this.stM = new Float64Array(nS); this.stF = new Float64Array(nS); this.stY = new Float64Array(nS); this.stZ = new Float64Array(nS); this.stE = new Float64Array(nS); this.stV = new Float64Array(nS); this.stFl = new Float64Array(nS); this.ratio = new Float32Array(nS); this.cY = new Float64Array(nS); this.cZ = new Float64Array(nS); this.cT = new Float64Array(nS); this.stT = new Float64Array(nS); this.stP = new Float64Array(nS); this.stV0 = new Float64Array(nS); this.cv = [0, 0, 0]; this.deep = false; this.gMin = 0; this.wv = new Float64Array(15); this.rv = new Float32Array(nS); this.rz = new Float32Array(nS); this.rt = new Float32Array(nS); this.slow = new Float32Array(nS);
    // every field is declared here: bodies of different shape would make the engine recompile the step again and again
    this.solids = 0; this.flIx = 0; this.flIy = 0; this.flIz = 0; this.lastSub = 0; this.nap = false; this.worst = 0; this.worstS = 0; this.worstM = 0; this.worstSlice = 0; this.si = 0; this.fold = 0; this.bendT = 0; this.shake = 0; this.lw = [0, 0, 0]; this.lv = [0, 0, 0]; this.kick = [0, 0, 0]; this.hc = [0, 0, 0]; this.sh = [0, 0, 0]; this.sb = [0, 0]; this.flX = [0, 0, 0]; this.wm = [0, 0, 0, 0]; this.spot = [0, 0, 0, 0, 0, 0, 0]; this.calm = 0; this.stA = new Float64Array(nS); this.stK = new Float64Array(nS).fill(1); this.groan = 0; this.selfHit = 0; this.contactJ = 0; this.gskip = 0; this.bedLoad = 0; this.lastBed = -9; this.splash = 0; this.slamT = 0; this.sick = 0; this.steel = 1;
    // sea and terrain height grid under the footprint
    this.gh = new Float64Array(48 * 10); this.gt = new Float64Array(48 * 10); this.gu = [1, 0]; this.gx = 0; this.gz = 0; this.gdu = 1; this.gdv = 1; this.gnu = 2; this.gnv = 2; this.gtMax = -1e9;
  }
  pose() { matFromPose(this.M, this.pos, this.quat, this.com); const r = this.rpos, p = this.pos; r[0] = p[0]; r[1] = p[1]; r[2] = p[2]; }
  render(a) {
    const r = this.rpos; if (this.pending) { const w = this.pending; this.matrix.set(w.matrix); if (w.rpos) { r[0] = w.rpos[0]; r[1] = w.rpos[1]; r[2] = w.rpos[2]; } return; }
    const p = this.pos, q = this.prevPos; for (let i = 0; i < 3; i++) r[i] = tp[i] = q[i] + (p[i] - q[i]) * a;
    nlerp(this.prevQuat, this.quat, a, tq); matFromPose(this.matrix, tp, tq, this.com);
  }
  // effective (added-mass) inverse mass and inertia in world axes
  updateInverse() {
    const e = this.effM, M = this.M; if (!(e[0] > 0)) { const m = Math.max(this.mass, 1); e[0] = e[1] = e[2] = m; if (!(this.I[0] + this.effI[0] > 0)) this.effI.fill(0.4 * m * Math.max(this.radius, 1) ** 2); } /* split off this very step: no inertia of its own yet */ l6[0] = 1 / e[0]; l6[1] = 1 / e[1]; l6[2] = 1 / e[2]; l6[3] = l6[4] = l6[5] = 0; rotSym(M, l6, this.invM);
    const I = this.I, x = this.effI; l6[0] = I[0] + x[0]; l6[1] = I[1] + x[1]; l6[2] = I[2] + x[2]; const X = this.flX; l6[3] = I[3] + X[0]; l6[4] = I[4] + X[1]; l6[5] = I[5] + X[2];
    inv3(l6, l6i); rotSym(M, l6i, this.invI);
  }
  impulse(px, py, pz, jx, jy, jz) {
    if (this.pending) return; // still being split off: no mass or inertia of its own yet, it takes over the motion of the piece it leaves
    const m = this.invM, i = this.invI, v = this.vel, w = this.ang, rx = px - this.pos[0], ry = py - this.pos[1], rz = pz - this.pos[2];
    v[0] += m[0] * jx + m[3] * jy + m[4] * jz; v[1] += m[3] * jx + m[1] * jy + m[5] * jz; v[2] += m[4] * jx + m[5] * jy + m[2] * jz;
    const tx = ry * jz - rz * jy, ty = rz * jx - rx * jz, tz = rx * jy - ry * jx;
    w[0] += i[0] * tx + i[3] * ty + i[4] * tz; w[1] += i[3] * tx + i[1] * ty + i[5] * tz; w[2] += i[4] * tx + i[5] * ty + i[2] * tz;
  }
  // inverse effective mass seen at a point along unit n
  k(px, py, pz, nx, ny, nz) {
    const m = this.invM, i = this.invI, rx = px - this.pos[0], ry = py - this.pos[1], rz = pz - this.pos[2];
    const tx = ry * nz - rz * ny, ty = rz * nx - rx * nz, tz = rx * ny - ry * nx;
    return m[0] * nx * nx + m[1] * ny * ny + m[2] * nz * nz + 2 * (m[3] * nx * ny + m[4] * nx * nz + m[5] * ny * nz)
      + i[0] * tx * tx + i[1] * ty * ty + i[2] * tz * tz + 2 * (i[3] * tx * ty + i[4] * tx * tz + i[5] * ty * tz);
  }
  velAt(x, y, z, o) {
    const v = this.vel, w = this.ang, rx = x - this.pos[0], ry = y - this.pos[1], rz = z - this.pos[2];
    o[0] = v[0] + w[1] * rz - w[2] * ry; o[1] = v[1] + w[2] * rx - w[0] * rz; o[2] = v[2] + w[0] * ry - w[1] * rx; return o;
  }
  // external loads in world axes, collected until the next substep; the point defaults to the centre of mass
  force(x, y, z, px, py, pz) { const f = this.ext; f[0] += x; f[1] += y; f[2] += z; if (px !== undefined) { const rx = px - this.pos[0], ry = py - this.pos[1], rz = pz - this.pos[2]; f[3] += ry * z - rz * y; f[4] += rz * x - rx * z; f[5] += rx * y - ry * x; } this.extN = 1; }
  torque(x, y, z) { const f = this.ext; f[3] += x; f[4] += y; f[5] += z; this.extN = 1; }
  /** What there is of it now, without the oil that has run out: every push is measured against this, never against the laden weight. */
  real() { return Math.max(1, Math.min(this.mass, this.mass + this.floodMass)); }
  wake() { this.asleep = false; this.rest = 0; this.calm = 0; }
  grid(field, x, z) { // bilinear lookup in gh or gt
    const dx = x - this.gx, dz = z - this.gz, u = this.gu; let a = (dx * u[0] + dz * u[1]) / this.gdu, b = (-dx * u[1] + dz * u[0]) / this.gdv;
    const nu = this.gnu, nv = this.gnv; a = a < 0 ? 0 : a > nu - 1.001 ? nu - 1.001 : a; b = b < 0 ? 0 : b > nv - 1.001 ? nv - 1.001 : b;
    const i = a | 0, j = b | 0, s = a - i, t = b - j, p = i * nv + j;
    return (field[p] * (1 - t) + field[p + 1] * t) * (1 - s) + (field[p + nv] * (1 - t) + field[p + nv + 1] * t) * s;
  }
  updateGrid(ocean, terrain, doTerrain) {
    const m = this.M, lo = this.min, hi = this.max; let ux = m[0], uz = m[2]; const l = Math.hypot(ux, uz);
    if (l > 0.15) { ux /= l; uz /= l; } else { ux = 1; uz = 0; }
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9, y0 = 1e9, y1 = -1e9, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let c = 0; c < 8; c++) {
      const x = c & 1 ? hi[0] : lo[0], y = (c & 2 ? hi[1] : lo[1]) + this.sb[0], z = (c & 4 ? hi[2] : lo[2]) + this.sb[1];
      const X = m[0] * x + m[4] * y + m[8] * z + m[12], Y = m[1] * x + m[5] * y + m[9] * z + m[13], Z = m[2] * x + m[6] * y + m[10] * z + m[14];
      const a = X * ux + Z * uz, b = -X * uz + Z * ux; if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b;
      if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Z < z0) z0 = Z; if (Z > z1) z1 = Z;
    }
    const A = this.aabb; A[0] = x0; A[1] = y0; A[2] = z0; A[3] = x1; A[4] = y1; A[5] = z1; this.wMinY = y0; this.wMaxY = y1;
    const d = Math.max((a1 - a0) / 32, 1); let nu = Math.ceil((a1 - a0) / d) + 1, nv = Math.ceil((b1 - b0) / (d * 1.1)) + 1; nu = Math.min(48, Math.max(2, nu)); nv = Math.min(10, Math.max(2, nv));
    const changed = nu !== this.gnu || nv !== this.gnv;
    this.gnu = nu; this.gnv = nv; this.gu[0] = ux; this.gu[1] = uz; this.gdu = (a1 - a0) / (nu - 1); this.gdv = (b1 - b0) / (nv - 1); this.gx = a0 * ux - b0 * uz; this.gz = a0 * uz + b0 * ux;
    let tm = -1e9; doTerrain = doTerrain || changed;
    const share = changed || this.age <= 0.2 ? 1 : Math.max(this.radius > 30 ? 2 : 1, GRID.share, far(this.pos, this.radius) ? 4 : 1), half = share > 1; this.gphase = (this.gphase + 1) % share; // big hulls refresh alternate columns: the sea moves little in 1/60 s. Many wreck pieces take turns in the same way
    const calm = this.deep && !changed && (this.gskip = (this.gskip | 0) + 1) % 6 !== 0; if (calm && !doTerrain) return; if (!calm) GRID.points += nu * nv; let low = calm ? this.gMin : 1e9; // far below the waves the surface is only looked at now and then
    for (let i = 0; i < nu; i++) for (let j = 0, p = i * nv; j < nv; j++, p++) {
      if (half && !doTerrain && i % share !== this.gphase) break;
      const x = this.gx + i * this.gdu * ux - j * this.gdv * uz, z = this.gz + i * this.gdu * uz + j * this.gdv * ux;
      if (!calm) { let h = this.gh[p]; if (!half || i % share === this.gphase) this.gh[p] = h = ocean.heightAt(x, z); /* also when the sea bed is looked up: the columns still take turns */ if (h < low) low = h; } if (doTerrain) { const t = terrain.heightAt(x, z); this.gt[p] = t; if (t > tm) tm = t; }
    }
    if (doTerrain) this.gtMax = tm; if (!half || doTerrain || low < this.gMin) this.gMin = low; this.deep = y1 < this.gMin - 2;
  }
}
const l6i = new Float64Array(6);
