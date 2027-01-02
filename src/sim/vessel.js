// A vessel: voxel damage, rooms and openings, hull girder, connected components, and the hydrodynamics of each body.
import { beside } from './props.js';
import { RHO, G, clamp, toWorld, toLocal, dirToLocal, dirToWorld, integrateQuat, hash3, noise2, len2, len3 } from './math.js';
import { analyse, MAT_BEND } from './hull.js';
import { Body } from './body.js';
import { TUNE } from './tune.js';
import { mixFlood, OIL } from './flood.js';
import { mixDamage } from './damage.js';
import { mixGirder } from './girder.js';
import { mixMooring } from './mooring.js';
import { mixTopple } from './topple.js';

export { TUNE };
const a3 = [0, 0, 0], b3 = [0, 0, 0], v3 = [0, 0, 0];

const LF = new Float64Array(10), LI = new Float64Array(29);
const WORDS = new WeakMap(); /** The same bytes, four at a time. */ function words(A) { let w = WORDS.get(A); if (!w) WORDS.set(A, w = A.byteOffset & 3 ? new Uint32Array(0) : new Uint32Array(A.buffer, A.byteOffset, A.length >> 2)); return w; }
/** Next plate stronger than weak that was not found yet. Empty space and what is already counted go by in fours. */
function seek(I, vis, I4, vis4, s, lim, weak) {
  while (s < lim) { if ((s & 3) === 0) { let w = s >> 2; const e = Math.min(lim >> 2, I4.length); while (w < e && (I4[w] === 0 || vis4[w] === 0x01010101)) w++; s = w << 2; if (s >= lim) return s; } if (I[s] > weak && !vis[s]) return s; s++; } return s;
}
// The loop of lift(), over arrays and numbers alone. A ship changes its shape in the engine's eyes while it lives; as long as this loop touched ships the fast version was thrown away at every call.
function liftRun(L, V, C, st, GB, reach, gh, nv, flexed, BD, KN, sV, sF, sZ, sT) {
  const I = LI, m0 = I[0], m1 = I[1], m2 = I[2], m4 = I[4], m5 = I[5], m6 = I[6], m8 = I[8], m9 = I[9], m10 = I[10], m12 = I[12], m13 = I[13], m14 = I[14], A1 = Math.abs(m1), A5 = Math.abs(m5), A9 = Math.abs(m9);
  const px = I[16], py = I[17], pz = I[18], gx = I[19], gz = I[20], ux = I[21], uz = I[22], gdu = I[23], gdv = I[24], gu0 = ux / gdu, gu1 = uz / gdu, gv0 = -uz / gdv, gv1 = ux / gdv, nu1 = I[25] - 1.001, nv1 = nv - 1.001;
  const yc = I[26], zc = I[27], fk = I[28], RG = RHO * G, iu = 1 / Math.max(gdu, 0.1), iv = 1 / Math.max(gdv, 0.1); let Fx = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0, sub = 0, tx = 0, tz = 0, by = 0, part = 0, top = -Infinity; for (let p = 0, e = I[25] * nv; p < e; p++) if (gh[p] > top) top = gh[p]; top += 1e-6; // the highest water under the hull: what is wholly above it is dry
  const N = L.length, dry = top - m13 + (flexed ? (A5 + A9) * reach : 0) + 1e-4;
  for (let n = 0; n < N; n++) { // buoyancy against the live surface
    if ((n & 15) === 0) { const g = (n >> 4) * 6; if (m1 * GB[g] + m5 * GB[g + 1] + m9 * GB[g + 2] - A1 * GB[g + 3] - A5 * GB[g + 4] - A9 * GB[g + 5] > dry) { n += 15; continue; } } // sixteen neighbours at once: all of them above the highest water
    const o = n * 6, sq = st[n], x = C[o], y = flexed ? C[o + 1] + BD[sq * 3] : C[o + 1], z = flexed ? C[o + 2] + BD[sq * 3 + 1] : C[o + 2], wy = m1 * x + m5 * y + m9 * z + m13, H = A1 * C[o + 3] + A5 * C[o + 4] + A9 * C[o + 5]; if (wy - H > top) continue; const wx = m0 * x + m4 * y + m8 * z + m12, wz = m2 * x + m6 * y + m10 * z + m14;
    const X = wx - gx, Z = wz - gz; let a = X * gu0 + Z * gu1, c = X * gv0 + Z * gv1; a = a < 0 ? 0 : a > nu1 ? nu1 : a; c = c < 0 ? 0 : c > nv1 ? nv1 : c; const i = a | 0, j = c | 0, s = a - i, t = c - j, p = i * nv + j;
    const h0 = gh[p], h1 = gh[p + 1], h2 = gh[p + nv], h3 = gh[p + nv + 1], sea = (h0 * (1 - t) + h1 * t) * (1 - s) + (h2 * (1 - t) + h3 * t) * s; let f = (sea - wy + H) / (2 * H); if (f <= 0) continue; let v = V[L[n]]; if (f < 1) { v *= f; part += v; }
    sub += v; by += v * y; const F = RG * v; sV[sq] += v; sF[sq] += F; tx -= (wz - pz) * F; tz += (wx - px) * F;
    // the pressure under a sloping sea also pushes sideways: ships surge, sway and slide down wave faces
    const dd = sea - wy, at = F * fk * KN[sq] / (1 + (dd > 0 ? dd * dd * 0.003 : 0)), su = ((h2 - h0) * (1 - t) + (h3 - h1) * t) * iu, sv = ((h1 - h0) * (1 - s) + (h3 - h2) * s) * iv, fx = -(su * ux - sv * uz) * at, fz = -(su * uz + sv * ux) * at, ry = wy - py, lz = m8 * fx + m10 * fz;
    Fx += fx; Fz += fz; Tx += ry * fz; Ty += (wz - pz) * fx - (wx - px) * fz; Tz -= ry * fx; sZ[sq] += lz; sT[sq] += (y - yc) * (F * m9 + lz) - (z - zc) * F * m5;
  }
  LF[0] = sub; LF[1] = by; LF[2] = part; LF[3] = Fx; LF[4] = Fz; LF[5] = Tx; LF[6] = Ty; LF[7] = Tz; LF[8] = tx; LF[9] = tz;
}
export class Vessel {
  constructor(world, id, bp, o) {
    this.world = world; this.id = id; this.bp = bp; const h = this.hull = analyse(bp), N = h.N;
    this.integrity = new Uint8Array(N); this.owner = new Uint8Array(N); this.space = new Int16Array(N);
    this.dentDims = h.dentDims; this.dent = new Float32Array(3 * h.dentDims[0] * h.dentDims[1] * h.dentDims[2]);
    this.version = 0; this.dirty = { min: [0, 0, 0], max: [bp.nx - 1, bp.ny - 1, bp.nz - 1] };
    this.cV = new Float64Array(h.nC); this.cM = new Float64Array(h.nC); this.cS = new Float64Array(h.nC); this.cBody = new Uint8Array(h.nC);
    this.rooms = bp.rooms.map((r, i) => ({ name: r.name, volume: 0, capacity: 0, level: -1e3, body: 0, index: i, area: 1, press: 0, full: false, vented: true, px: 0, py: 0, pz: 0, s0: 0, s1: 0, top: 0, rate: 0, leak: false, burst: 0, crushed: false }));
    this.opA = []; this.opB = []; this.opN = 0; this.op = new Float64Array(0); this.opMap = new Map(); // op: x,y,z,area,halfHeight,flow
    this.throttle = 0; this.rudder = 0; this.power = 1; this.engineOn = true; this.speed = 0;
    this.stress = 0; this.stressStations = new Float32Array(h.bnx); this.broken = false;
    this.planing = bp.kind === 'speedboat' || (bp.maxSpeed > 14 && bp.mass < 4e4);
    this.thrustMax = (bp.props || []).reduce((s, p) => s + p.maxThrust, 0);
    this.propChunk = (bp.props || []).map(p => this.nearChunk(p.pos)); this.rudderChunk = bp.rudder ? this.nearChunk(bp.rudder.pos) : -1;
    this.jobVis = new Uint8Array(N); this.cNext = new Uint8Array(h.nC); this.sDone = new Uint8Array(h.nC); this.sQ = new Int32Array(h.nC); this.splitQ = []; this.inHit = new Uint8Array(256); this.roomNext = new Uint8Array(bp.rooms.length); this.wallList = []; this.jobQ = new Int32Array(h.nSolid + 8); this.job = null; this.moved = new Int32Array(h.nC);
    this.stack = []; this.touched = 1; this.quiet = false;
    if (this.planing) this.setupPlaning();
    this.changed = false; this.verKilled = 0; this.verTick = 0; this.crumbs = null; this.softAny = false; this.urgent = false; this.wVol = 0; this.occ = null; this.occAt = -1; this.occTick = 0; this.wetted = 0; if (!this.pp) this.pp = null; this.pd = null; this.moorings = []; for (const r of this.rooms) { r.sumA = 0; r.sumH = 0; r.vent2 = false; }
    this.initDamage(); this.initGirder(); this.initTopple(); this.reset(o);
  }
  reset(o) {
    const h = this.hull, bp = this.bp, N = h.N, mat = bp.mat;
    this.integrity.set(h.int0); this.space.set(h.space0);
    this.owner.fill(0); this.dent.fill(0); (this.dentY ||= new Float32Array(h.nC)).fill(0); this.swept = null; this.cV.set(h.V0); this.cM.set(h.w0); this.cS.set(h.solid0); this.cBody.fill(0);
    this.resetDamage(); this.resetGirder(); this.resetTopple(); this.lost = 0; this.occNow = (this.occNow || 0) + 1; this.killed = 0; this.killedSeen = 0; this.killedTotal = 0; this.job = null; this.crumbs = null; this.jobWait = 0; this.stress = 0; this.stressStations.fill(0); this.broken = false; this.tick = 0; this.power = 1; this.ownQ = []; this.ready = null; this.settling = null; this.hingeJob = null; this.scans = 0; this.hingeScan = -1; this.joints = [];
    const b = new Body(0, h.bnx, bp.nx); this.bodies = [b]; b.slices.set(h.slices); this.finishBody(b); this.steelF = 1; this.massProps(b); b.dirtyMass = false;
    const c = Math.cos((o.yaw || 0) / 2), s = Math.sin((o.yaw || 0) / 2); b.quat = [0, s, 0, c];
    const y = o.y === undefined ? this.world.ocean.heightAt(o.x, o.z) - bp.draft : o.y; // y = world height of the keel
    if (o.pose) { b.quat = o.pose.quat.slice(); b.pos = o.pose.pos.slice(); }
    else { b.pos = [0, y + b.com[1], 0]; b.pose(); dirToWorld(b.M, b.com[0], 0, b.com[2], a3); b.pos[0] = o.x + a3[0]; b.pos[2] = o.z + a3[2]; }
    b.pose(); b.prevPos = b.pos.slice(); b.prevQuat = b.quat.slice(); b.matrix.set(b.M); b.subVol = bp.mass / RHO; this.effective(b);
    this.opN = 0; this.opA.length = 0; this.opB.length = 0; this.opMap.clear(); if (!this.op.length) this.op = new Float64Array(6 * 512);
    for (const r of this.rooms) {
      r.volume = 0; r.level = -1e3; r.body = 0; r.full = false; r.vented = true; r.leak = false; r.crushed = false; r.rate = 0; r.area = 1; this.roomGeometry(r);
    }
    this.splitCargo();
    for (const w of bp.vents || []) this.addVent(w);
    this.resetMoorings(); this.pd = null; this.markAll(); this.version++;
  }
  markAll() { const d = this.dirty, b = this.bp; d.min[0] = d.min[1] = d.min[2] = 0; d.max[0] = b.nx - 1; d.max[1] = b.ny - 1; d.max[2] = b.nz - 1; }
  mark(i, j, k) { const a = this.dirty.min, b = this.dirty.max; if (i < a[0]) a[0] = i; if (j < a[1]) a[1] = j; if (k < a[2]) a[2] = k; if (i > b[0]) b[0] = i; if (j > b[1]) b[1] = j; if (k > b[2]) b[2] = k; }
  nearChunk(p) { const h = this.hull; let best = -1, bd = 1e18; for (let q = 0; q < h.nC; q++) { if (!h.solid0[q]) continue; const d = (h.cx[q] - p[0]) ** 2 + (h.cy[q] - p[1]) ** 2 + (h.cz[q] - p[2]) ** 2; if (d < bd) { bd = d; best = q; } } return best; }

  // ---------------------------------------------------------------- mass and rooms
  finishBody(b) { // chunk list and bounds after an ownership change
    const h = this.hull, nC = h.nC, B = h.box, O = this.bp.origin, c = this.bp.cell, L = new Int32Array(nC), id = b.index; let n = 0, i0 = 1e9, j0 = 1e9, k0 = 1e9, i1 = -1, j1 = -1, k1 = -1;
    for (let q = 0, p = 0; q < nC; q++, p += 6) if (this.cBody[q] === id && (this.cS[q] > 0 || this.cV[q] > 0)) { L[n++] = q; if (B[p] < i0) i0 = B[p]; if (B[p + 1] < j0) j0 = B[p + 1]; if (B[p + 2] < k0) k0 = B[p + 2]; if (B[p + 3] > i1) i1 = B[p + 3]; if (B[p + 4] > j1) j1 = B[p + 4]; if (B[p + 5] > k1) k1 = B[p + 5]; }
    b.chunks = L.slice(0, n); b.min = [O[0] + i0 * c, O[1] + j0 * c, O[2] + k0 * c]; b.max = [O[0] + (i1 + 1) * c, O[1] + (j1 + 1) * c, O[2] + (k1 + 1) * c]; b.dirtyMass = true;
  }
  // A body turns about the centre of everything it carries: b.hc is that of the bare structure at rest, b.sh what the bend of the
  // hull and, for wreckage, the water in its rooms add to it. A scrap of 4 t with 150 t of water in it is mostly water.
  moveCom(b) { const x = b.hc[0] + b.sh[0], y = b.hc[1] + b.sh[1], z = b.hc[2] + b.sh[2];
    if (b.mass > 1 && b.age > 0) { dirToWorld(b.M, x - b.com[0], y - b.com[1], z - b.com[2], a3); b.velAt(b.pos[0] + a3[0], b.pos[1] + a3[1], b.pos[2] + a3[2], v3); for (let i = 0; i < 3; i++) { b.pos[i] += a3[i]; b.prevPos[i] += a3[i]; b.vel[i] = v3[i]; } }
    b.com[0] = x; b.com[1] = y; b.com[2] = z;
  }
  bare(b) { // wreckage with too little plating left to wrap round its rooms holds neither air nor water in them
    if (!b.alive || this.hull.ice || !b.index && b.solids > .2 * (this.hull.all ??= this.hull.solid0.reduce((n, x) => n + x, 0))) return; /* the ship herself only when four fifths of her are gone */ const c = this.bp.cell; if (b.solids * c * c > (b.index ? 3.2 : 2.2) * Math.pow(b.totVol, 2 / 3) || b.totVol < 2 * b.solids * this.hull.c3v) return; const h = this.hull; let any = false;
    for (const r of this.rooms) { if (r.body !== b.index || !(r.capacity > 0)) continue; let hit = false; for (let n = h.start[r.index]; n < h.start[r.index + 1]; n++) { const q = h.order[n], v = this.cS[q] * 0.1 * h.c3v; if (this.cBody[q] === b.index && this.cV[q] > v) { this.cV[q] = v; hit = true; } } if (hit) { this.roomGeometry(r); r.volume = Math.min(r.volume, r.capacity); this.overflow(r); any = true; } }
    if (any) { this.massProps(b); b.dirtyMass = false; }
  }
  carried(b) { // where that centre should be now
    const R = this.wetR, H = b.hc, S = b.sh, B = b.sb; let by = 0, bz = 0; if (this.bendMax > 0.3) { const D = this.bend, W = b.stM; for (let s = 0; s < W.length; s++) if (W[s]) { by += W[s] * D[s * 3]; bz += W[s] * D[s * 3 + 1]; } by /= b.mass; bz /= b.mass; } B[0] = by; B[1] = bz;
    let m = 0, x = 0, y = 0, z = 0; if (b.index || this.broken) for (let i = 0; i < R.length; i++) { const r = R[i], w = r.massDelta; if (!(w > 0.1) || r.body !== b.index) continue; m += w; x += w * (r.px - H[0]); y += w * (r.py - H[1]); z += w * (r.pz - H[2]); }
    const k = 1 / (b.mass + m); x *= k; y = y * k + by; z = z * k + bz; if (x === S[0] && y === S[1] && z === S[2]) return; S[0] = x; S[1] = y; S[2] = z; this.moveCom(b); b.pose();
  }
  /** The laden weight of a tanker is mostly oil. h.w0 spreads both over her plating, which is right as long as she is whole; but broken plating
   * must take away steel only, and a piece may only lose the oil of tanks it has. cM is the steel of a chunk, cC the oil that hangs on it. */
  splitCargo() { let o = 0; for (const r of this.rooms) o += OIL * (r.oil0 || 0); const F = this.steelF = 1 - Math.min(0.95, o / this.bp.mass); this.cargo0 = o; if (F === 1) return; this.cargoW = this.bp.mass - F * this.bp.mass; for (let q = 0; q < this.hull.nC; q++) this.cM[q] *= F; }
  cargoShare(b) { // design oil of the tanks of this piece, per unit of its share in h.w0
    if (this.steelF === 1) return 0; let o = 0, w = 0, gone = 0, had = 0; for (const r of this.rooms) if (r.body === b.index) { this.overflow(r); gone += r.tare - r.oil; had += r.tare; } const anew = (b.index || this.broken) && (b.solids < 3000 || gone > .5 * had); for (const r of this.rooms) if (r.body === b.index) { if (anew) { r.tare = r.oil; r.massDelta = RHO * r.volume; } /* a scrap weighs what it holds now; for the ship herself the loss stays on the side where it ran out */ o += r.tare; } if (!(o > 0)) return 0; const L = b.chunks, W = this.hull.w0; for (let n = 0; n < L.length; n++) w += W[L[n]]; return w > 0 ? o * OIL / this.cargo0 * this.cargoW / w : 0;
  }
  massProps(b) {
    const h = this.hull, L = b.chunks, { cx, cy, cz, ex, ey, ez } = h, M0 = this.cM, oil = this.cargoShare(b), W0 = h.w0; let M = M0; if (oil > 0) { M = this.cW ||= new Float64Array(h.nC); let s = 0; for (let n = 0; n < L.length; n++) { const q = L[n]; s += M0[q]; M[q] = M0[q] + oil * W0[q]; } b.steel = s; } else b.steel = -1; let m = 0, x = 0, y = 0, z = 0, V = 0, so = 0, ux = 0, uy = 0, uz = 0; b.stM.fill(0); b.stV0.fill(0);
    for (let n = 0; n < L.length; n++) { const q = L[n], w = M[q]; m += w; so += this.cS[q]; x += w * cx[q]; y += w * cy[q]; z += w * cz[q]; const v = this.cV[q]; V += v; ux += v * cx[q]; uy += v * cy[q]; uz += v * cz[q]; b.stM[h.st[q]] += w; b.stV0[h.st[q]] += v; } if (V > 0) { b.cv[0] = ux / V; b.cv[1] = uy / V; b.cv[2] = uz / V; }
    b.solids = so; b.totVol = V; if (m < 1) { b.alive = false; return; } x /= m; y /= m; z /= m; let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
    for (let n = 0; n < L.length; n++) {
      const q = L[n], w = M[q], dx = cx[q] - x, dy = cy[q] - y, dz = cz[q] - z, X = dx * dx + ex[q] * ex[q] / 3, Y = dy * dy + ey[q] * ey[q] / 3, Z = dz * dz + ez[q] * ez[q] / 3;
      xx += w * (Y + Z); yy += w * (X + Z); zz += w * (X + Y); xy -= w * dx * dy; xz -= w * dx * dz; yz -= w * dy * dz;
    }
    const I = b.I; I[0] = xx; I[1] = yy; I[2] = zz; I[3] = xy; I[4] = xz; I[5] = yz;
    b.hc[0] = x; b.hc[1] = y; b.hc[2] = z; this.moveCom(b); b.mass = m; b.radius = len3(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2;
  }
  effective(b) {
    const s = RHO * b.subVol, m = b.mass + b.floodMass, r = s / b.mass, I = b.I, p = this.planing ? 0.25 : 1;
    b.effM[0] = m + 0.05 * s; b.effM[1] = m + 0.9 * p * s; b.effM[2] = m + 0.65 * p * s;
    b.effI[0] = 0.25 * p * r * I[0] + (b.flIx || 0); b.effI[1] = 0.55 * p * r * I[1] + (b.flIy || 0); b.effI[2] = 0.85 * p * r * I[2] + (b.flIz || 0); b.updateInverse();
  }
  // rooms, openings and flooding live in flood.js
  // ---------------------------------------------------------------- voxel destruction
  kill(v) {
    if (!this.integrity[v]) return; const h = this.hull, bp = this.bp, nx = bp.nx, ny = bp.ny, nz = bp.nz, nxy = h.nxy, c = bp.cell, m = bp.mat[v]; this.integrity[v] = 0;
    const i = v % nx, j = ((v / nx) | 0) % ny, k = (v / nxy) | 0, q = h.chunkOf[v], b = this.bodies[this.owner[v]], r = h.share[v];
    if (!(r >= 0 && this.rooms[r].body !== this.cBody[q])) { const dV = Math.min(this.cV[q], (r >= 0 ? 1 : h.buoyOf[m]) * h.c3v); this.cV[q] -= dV; if (r >= 0) this.rooms[r].capacity = Math.max(1e-3, this.rooms[r].capacity - dV * h.permOf[r]); if (r >= 0 && this.rooms[r].volume > this.rooms[r].capacity) this.rooms[r].volume = this.rooms[r].capacity; }
    this.cS[q]--; this.cM[q] = Math.max(0, this.cM[q] - h.w0[q] * this.steelF / h.solid0[q]); this.bodies[this.cBody[q]].dirtyMass = true;
    const w = MAT_BEND[m]; if (w) { const y = (j + .5) * c, z = (k + .5) * c, S = b.slices, p = i * 5; S[p] -= w; S[p + 1] -= w * y; S[p + 2] -= w * y * y; S[p + 3] -= w * z; S[p + 4] -= w * z * z; }
    if (!this.quiet) this.killed++; this.killedTotal++; this.mark(i, j, k); b.wake();
    // label the void after a neighbouring space, sea first, and open the faces between different spaces
    const s = this.space; s[v] = -3; const st = this.stack; st.push(v);
    while (st.length) {
      const u = st.pop(); if (s[u] !== -3) continue; const a = u % nx, e = ((u / nx) | 0) % ny, f = (u / nxy) | 0; let lab = -3;
      for (let d = 0; d < 6; d++) { const out = d === 0 ? a === 0 : d === 1 ? a === nx - 1 : d === 2 ? e === 0 : d === 3 ? e === ny - 1 : d === 4 ? f === 0 : f === nz - 1, t = out ? -1 : s[u + (d === 0 ? -1 : d === 1 ? 1 : d === 2 ? -nx : d === 3 ? nx : d === 4 ? -nxy : nxy)]; if (t === -1) { lab = -1; break; } if (t >= 0 && lab === -3) lab = t; }
      if (lab === -3) continue; s[u] = lab; const O = bp.origin, X = O[0] + (a + .5) * c, Y = O[1] + (e + .5) * c, Z = O[2] + (f + .5) * c;
      for (let d = 0; d < 6; d++) {
        const out = d === 0 ? a === 0 : d === 1 ? a === nx - 1 : d === 2 ? e === 0 : d === 3 ? e === ny - 1 : d === 4 ? f === 0 : f === nz - 1; if (out) continue;
        const w2 = u + (d === 0 ? -1 : d === 1 ? 1 : d === 2 ? -nx : d === 3 ? nx : d === 4 ? -nxy : nxy), t = s[w2]; if (t === -3) st.push(w2); else if (t !== -2 && t !== lab) this.openFace(lab, t, X, Y, Z, c * c);
      }
    }
  }
  damage(v, amount) { // amount in integrity units; returns true when destroyed
    const t = this.integrity[v]; if (!t) return false; if (amount >= t) { this.kill(v); return true; }
    this.integrity[v] = t - amount; const nx = this.bp.nx; this.mark(v % nx, ((v / nx) | 0) % this.bp.ny, (v / this.hull.nxy) | 0); this.changed = true; return false;
  }

  // ---------------------------------------------------------------- connected components (amortised)
  components(dt, budget) {
    if (this.world.work < this.world.workMax * 0.6 && (this.waited = (this.waited || 0) + 1) < 5) return; this.waited = 0; // a step that already worked on a blast leaves the search for loose parts to the next ones
    if (this.crumbs) { const C = this.crumbs, W = this.world; let left = 700; while (C.at < C.list.length && left > 0) { const s = C.list[C.at], e = C.list[C.at + 1]; this.crumble(s, e, C.at < 28); left -= 40 + e - s; C.at += 2; } if (C.at >= C.list.length) this.crumbs = null; return; }
    if (this.settling) { this.settle(this.settling); return; }
    if (this.hingeJob) { this.gatherHinge(this.hingeJob); return; }
    if (this.doomQ) { this.job = this.ready = null; this.killedSeen = -1; return; } /* she is being cut through: look for pieces when that is done */
    if (this.ownQ.length) this.fillOwners(250); if (this.ready) { const c = this.ready; this.ready = null; this.commit(c); return; }
    if (!this.job) {
      this.jobWait -= dt; if (this.killed === this.killedSeen || (this.jobWait > 0 && !this.urgent)) return;
      this.killedSeen = this.killed; this.urgent = false; this.jobWait = 0.3 + 0.12 * Math.min(4, this.dry || 0); /* fires and corrosion eat plate by plate: a scan that keeps finding nothing comes less often */ this.jobVis.fill(0); this.job = { seed: 0, head: 0, tail: 0, start: 0, comps: [], n: 0 }; return; // clearing is this frame's share
    }
    const J = this.job, vis = this.jobVis, Q = this.jobQ, I = this.integrity, I4 = words(I), vis4 = words(vis), weak = this.hull.ice ? 0 : TUNE.seen, N = this.hull.N; let work = budget;
    while (work > 0) {
      if (J.head === J.tail) {
        if (J.tail > J.start) { J.comps.push(J.start, J.tail); J.start = J.tail; } let s = J.seed; const lim = Math.min(N, s + work * 8); s = J.late ? seek(I, vis, I4, vis4, s, lim, 0) : seek(I, vis, I4, vis4, s, lim, weak); work -= ((s - J.seed) >> 3) + 1; J.seed = s;
        if (s >= N) { if (!J.late) { J.late = true; J.seed = 0; continue; } /* then the shreds that hang on to nothing */ const c = J.comps; this.job = null; this.ready = c; return; } if (s >= lim) continue; J.start = J.tail; vis[s] = 1; Q[J.tail++] = s;
      }
      const stop = Math.min(J.tail, J.head + work); work -= stop - J.head; this.spread(J, stop);
    }
  }
  spread(J, stop) { // the plates next to the ones already found. On its own, so that the engine keeps the fast version
    const vis = this.jobVis, Q = this.jobQ, I = this.integrity, weak = this.hull.ice ? 0 : TUNE.seen, ow = this.owner, { nx, ny, nz } = this.bp, nxy = this.hull.nxy, W = this.hull.welds; let h = J.head, t = J.tail;
    for (; h < stop; h++) {
      const v = Q[h]; if (I[v] <= weak && !J.late) continue; /* plating torn too far to be seen carries nothing */ const o = ow[v], i = v % nx, r = (v / nx) | 0, j = r % ny, k = (r / ny) | 0; let w;
      if (i > 0 && I[w = v - 1] && !vis[w] && ow[w] === o) { vis[w] = 1; Q[t++] = w; } if (i < nx - 1 && I[w = v + 1] && !vis[w] && ow[w] === o) { vis[w] = 1; Q[t++] = w; }
      if (j > 0 && I[w = v - nx] && !vis[w] && ow[w] === o) { vis[w] = 1; Q[t++] = w; } if (j < ny - 1 && I[w = v + nx] && !vis[w] && ow[w] === o) { vis[w] = 1; Q[t++] = w; }
      if (k > 0 && I[w = v - nxy] && !vis[w] && ow[w] === o) { vis[w] = 1; Q[t++] = w; } if (k < nz - 1 && I[w = v + nxy] && !vis[w] && ow[w] === o) { vis[w] = 1; Q[t++] = w; }
      if (W.size && W.has(v)) for (const x of W.get(v)) if (I[x] && !vis[x] && ow[x] === o) { vis[x] = 1; Q[t++] = x; }
    }
    J.head = h; J.tail = t;
  }
  commit(c) {
    this.scans++; if (c.length <= 2) { this.dry = (this.dry || 0) + 1; return; } this.dry = 0; const Q = this.jobQ, best = new Map(), ow = this.owner;
    for (let n = 0; n < c.length; n += 2) { const o = ow[Q[c[n]]], g = best.get(o); if (g === undefined || c[n + 1] - c[n] > c[g + 1] - c[g]) best.set(o, n); }
    const crowd = this.world.full >= TUNE.allBodies, split = [], crumbs = [], least = this.doomed ? Math.max(TUNE.bodyVoxels, this.hull.nSolid * .03) : crowd ? 500 : 0; /* very many pieces about, on all ships together: a small one comes off as splinters from the start */ let held = 0; this.cNext.set(this.cBody); this.splitQ.length = 0;
    for (let n = 0; n < c.length; n += 2) {
      const o = ow[Q[c[n]]]; if (best.get(o) === n) continue; const size = c[n + 1] - c[n]; if (this.upN && this.holdUp(Q[c[n]], size)) continue; if (!this.doomed && (size > TUNE.hang || this.inSea(Q[c[n]])) && this.tied(c[n], c[n + 1])) { held++; continue; }
      if ((least ? size >= least : size >= TUNE.bodyVoxels || size > 7 && this.isUp(Q[c[n]])) && this.aliveBodies() + this.splitQ.length / 3 < (this.doomed ? size > this.hull.nSolid * .1 ? 6 : 4 : TUNE.maxBodies) && this.ownsChunk(c[n], c[n + 1])) { this.splitQ.push(c[n], c[n + 1], o); continue; }
      crumbs.push(c[n], c[n + 1]);
    }
    if (held && !crumbs.length && !this.splitQ.length) this.dry = 2;
    if (crumbs.length > 2) { const P = []; for (let n = 0; n < crumbs.length; n += 2) P.push([crumbs[n], crumbs[n + 1]]); P.sort((a, b) => b[1] - b[0] - a[1] + a[0]); for (let n = 0; n < P.length; n++) { crumbs[2 * n] = P[n][0]; crumbs[2 * n + 1] = P[n][1]; } } // the big ones first: those are seen to fall
    if (crumbs.length) this.crumbs = { list: crumbs, at: 0 }; // fall off a few per substep
    if (this.splitQ.length) this.settling = { stage: 0, at: 0, pairs: split, hinge: null }; // one piece of the bookkeeping per substep from here
    if (crumbs.length || this.splitQ.length) this.version++;
  }
  inSea(v) { const { nx, ny, cell: c, origin: O } = this.bp, M = this.bodies[this.owner[v]].M; toWorld(M, O[0] + (v % nx + .5) * c, O[1] + (((v / nx) | 0) % ny + .5) * c, O[2] + (((v / (nx * ny)) | 0) + .5) * c, a3); return a3[1] < this.world.ocean.heightAt(a3[0], a3[2]) + 1; } // only a piece that hangs in the air is seen to hang on nothing
  tied(s, e) { // does torn plating, too thin to be drawn, still tie this section to its neighbour?
    const Q = this.jobQ, vis = this.jobVis, I = this.integrity, ow = this.owner, low = TUNE.shred, { nx, ny, nz } = this.bp, nxy = nx * ny, o = ow[Q[s]]; for (let n = s; n < e; n++) vis[Q[n]] = 2; let hit = false;
    for (let n = s; n < e && !hit; n++) { const v = Q[n]; if (I[v] <= low) continue; const i = v % nx, r = (v / nx) | 0, j = r % ny, k = (r / ny) | 0, at = w => I[w] > low && vis[w] === 1 && ow[w] === o; hit = i > 0 && at(v - 1) || i < nx - 1 && at(v + 1) || j > 0 && at(v - nx) || j < ny - 1 && at(v + nx) || k > 0 && at(v - nxy) || k < nz - 1 && at(v + nxy); }
    for (let n = s; n < e; n++) vis[Q[n]] = 1; return hit;
  }
  /** World point -> undeformed local point of body b (undoes bend and dent), and back. Voxel lookups want the undeformed one. */
  toRest(b, X, Y, Z, o) { toLocal(b.M, X, Y, Z, o); if (this.bendMax > 0.05) { this.bendAt(o[0], b3); o[1] -= b3[0]; o[2] -= b3[1]; } if (this.maxDent > 0.05) { const q = this.dentCell(o[0], o[1], o[2]) * 3; if (q >= 0) { const d = this.dent; o[0] -= d[q]; o[1] -= d[q + 1]; o[2] -= d[q + 2]; } } return o; }
  restToWorld(b, x, y, z, o) { if (this.maxDent > 0.05) { const q = this.dentCell(x, y, z) * 3; if (q >= 0) { const d = this.dent; x += d[q]; y += d[q + 1]; z += d[q + 2]; } } if (this.bendMax > 0.05) { this.bendAt(x, b3); y += b3[0]; z += b3[1]; } return toWorld(b.M, x, y, z, o); }
  bury(b) { // a piece that is gone gives its slot back
    b.alive = false; b.crack = null; for (let q = 0; q < this.cBody.length; q++) if (this.cBody[q] === b.index) { this.cV[q] = 0; this.cM[q] = 0; if (this.cS[q] > 0) { const B = this.hull.box, p = q * 6, { nx, ny } = this.bp; let o = 0; for (let k = B[p + 2]; k <= B[p + 5]; k++) for (let j = B[p + 1]; j <= B[p + 4]; j++) for (let i = B[p]; i <= B[p + 3]; i++) { const v = i + nx * (j + ny * k); if (this.integrity[v] && this.hull.chunkOf[v] === q && this.bodies[this.owner[v]].alive) o = this.owner[v]; } this.cBody[q] = o; } } for (const r of this.rooms) if (r.body === b.index) { r.volume = 0; r.capacity = 1e-3; this.overflow(r); } this.changed = true;
  }
  freeSlot() { for (let i = 1; i < this.bodies.length; i++) if (!this.bodies[i].alive && !this.bodies[i].pending) return i; return this.bodies.length; }
  blockMask(tick) { // per block: bodies with solids in it or next to it, for quick contact rejection; may lag, never misses
    const h = this.hull; if (this.occ && this.occAt === this.occNow && tick - this.occTick < 240 && tick >= this.occTick) return this.occ; const o = this.occ || (this.occ = new Int32Array(h.nB)), { bnx, bny, bnz } = h; o.fill(0); this.occAt = this.occNow; this.occTick = tick;
    for (let q = 0; q < h.nC; q++) { if (this.cS[q] <= 0) continue; const e = 1 << (this.cBody[q] % 31), b = h.cBlock[q], i = b % bnx, j = ((b / bnx) | 0) % bny, k = (b / (bnx * bny)) | 0; for (let c = Math.max(0, k - 1); c <= k + 1 && c < bnz; c++) for (let d = Math.max(0, j - 1); d <= j + 1 && d < bny; d++) for (let a = Math.max(0, i - 1), u = a + bnx * (d + bny * c); a <= i + 1 && a < bnx; a++, u++) o[u] |= e; } return o;
  }
  aliveBodies() { let n = 0; for (const b of this.bodies) if (b.alive) n++; return n; }
  dissolve(b, spawn = true) { // a few scraps are not a vessel any more: turn them into debris
    const h = this.hull, I = this.integrity; let n = 0; for (let v = 0; v < h.N && n < this.jobQ.length; v++) if (I[v] && this.owner[v] === b.index) this.jobQ[n++] = v; this.job = null; this.ready = null; this.killedSeen = -1; if (n) this.crumble(0, n, spawn); this.bury(b);
  }
  ownsChunk(s, e) { const mv = this.moved, Q = this.jobQ, C = this.hull.chunkOf; mv.fill(0); let n = 0; for (let i = s; i < e; i++) if (this.integrity[Q[i]]) mv[C[Q[i]]]++; for (let q = 0; q < mv.length; q++) if (mv[q] * 2 > this.cS[q] && mv[q]) n++; return n > 1; }
  crumble(s, e, spawn) { // small isolated piece -> debris
    const Q = this.jobQ, { nx, ny, mat, cell: c, origin: O } = this.bp, nxy = this.hull.nxy; const H = this.world.held, grip = H && H.vessel === this ? H.voxel : -1; let i0 = 1e9, i1 = -1, j0 = 1e9, j1 = -1, k0 = 1e9, k1 = -1, m = 0, ma = 1, own = 0, mine = false;
    this.quiet = true;
    for (let n = s; n < e; n++) { const v = Q[n]; if (!this.integrity[v]) continue; if (v === grip) mine = true; const i = v % nx, j = ((v / nx) | 0) % ny, k = (v / nxy) | 0, q = this.hull.chunkOf[v]; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; if (k < k0) k0 = k; if (k > k1) k1 = k; m += this.hull.w0[q] * this.steelF / this.hull.solid0[q]; ma = mat[v]; own = this.owner[v]; this.kill(v); }
    this.quiet = false; if (i1 < 0 || !mine && (!spawn || this.world.debris.length > 69 && e - s < 40)) return; // with this many pieces about, only the big ones are still seen as pieces; nothing older has to vanish for a scrap
    const b = this.bodies[own]; toWorld(b.M, O[0] + (i0 + i1 + 1) / 2 * c, O[1] + (j0 + j1 + 1) / 2 * c, O[2] + (k0 + k1 + 1) / 2 * c, a3); b.velAt(a3[0], a3[1], a3[2], v3);
    const sz = [(i1 - i0 + 1) * c, (j1 - j0 + 1) * c, (k1 - k0 + 1) * c], ax = sz[0] >= sz[1] && sz[0] >= sz[2] ? 0 : sz[1] >= sz[2] ? 1 : 2, room = 70 - this.world.debris.length, parts = Math.min(room > 40 ? 4 : room > 15 ? 2 : 1, Math.ceil(sz[ax] / (6 * c))), len = sz[ax] / parts, at = a3.slice(), M = b.M; sz[ax] = len; for (let i = 0; i < 3; i++) sz[i] = Math.min(i === ax ? 7 : 2.4 * Math.max(1, c), sz[i]); // a long piece comes down in several lengths
    for (let p = 0; p < parts; p++) { const o = (p + .5 - parts / 2) * len; const P = this.world.addDebris(ma, [at[0] + M[ax * 4] * o, at[1] + M[ax * 4 + 1] * o, at[2] + M[ax * 4 + 2] * o], b.quat, sz.slice(), v3, m / parts); if (mine && P) P.free = false; if (mine && P) { mine = false; H.prop = P; H.vessel = null; P.held = true; for (let i = 0; i < 3; i++) H.local[i] = 0; } } // what was torn out stays in the hand
  }
  split(s, e, from) { // voxels Q[s..e) leave body `from` as a new body
    const h = this.hull, bp = this.bp, Q = this.jobQ, old = this.bodies[from], idx = this.freeSlot(), b = new Body(idx, h.bnx, bp.nx), { nx, ny, mat, cell: c } = bp, nxy = h.nxy, mv = this.moved, A = old.slices, S = b.slices; mv.fill(0);
    for (let n = s; n < e; n++) {
      const v = Q[n]; if (!this.integrity[v]) continue; this.owner[v] = idx; mv[h.chunkOf[v]]++; const w = MAT_BEND[mat[v]], i = v % nx, j = ((v / nx) | 0) % ny, k = (v / nxy) | 0; this.mark(i, j, k); if (!w) continue;
      const y = (j + .5) * c, z = (k + .5) * c, p = i * 5; A[p] -= w; A[p + 1] -= w * y; A[p + 2] -= w * y * y; A[p + 3] -= w * z; A[p + 4] -= w * z * z; S[p] += w; S[p + 1] += w * y; S[p + 2] += w * y * y; S[p + 3] += w * z; S[p + 4] += w * z * z;
    }
    for (let q = 0; q < h.nC; q++) if (mv[q] && mv[q] * 2 > this.cS[q]) this.cNext[q] = idx;
for (const J of this.blasts) J.own[idx] = J.own[from]; b.up = this.isUp(Q[s]) && e - s < 3000; b.pending = old; this.follow(b, old); this.bodies[idx] = b; return b;
  }
  follow(b, old) { // same rigid motion as the body it is about to leave
    b.quat = old.quat.slice(); b.prevQuat = old.prevQuat.slice(); b.M.set(old.M); b.matrix.set(old.matrix); b.pos = old.pos.slice(); b.prevPos = old.prevPos.slice(); b.com = old.com.slice(); b.vel = old.vel.slice(); b.ang = old.ang.slice(); b.mass = old.mass; b.age = 1e-6; b.subVol = 0; b.gh.set(old.gh); b.gt.set(old.gt);
    for (const f of ['gx', 'gz', 'gdu', 'gdv', 'gnu', 'gnv', 'gtMax']) b[f] = old[f]; b.gu = old.gu.slice();
  }
  /** Stage 1 of settle, a few milliseconds' worth per substep: chunks without solids of their own join the nearest solid chunk, same room first. */
  *claim(pairs) {
    const SHARE = 1600, h = this.hull, nC = h.nC, B = this.cNext, { bnx, bny, bnz, head, next, cBlock, cRoom } = h; let n = 0;
    const done = this.sDone, Q = this.sQ, H = this.inHit; let t = 0; H.fill(0); for (const i of pairs) H[i] = 1;
    for (let q = 0; q < nC; q++) { done[q] = this.cS[q] > 0 ? 1 : 0; } for (let q = 0; q < nC; q++) if (!done[q]) { if (++n > SHARE) { n = 0; yield; } // seed only from solid chunks that touch an open one
      const b = cBlock[q], i = b % bnx, j = ((b / bnx) | 0) % bny, k = (b / (bnx * bny)) | 0;
      for (let d = 0; d < 7; d++) { const i2 = i + (d === 1 ? 1 : d === 2 ? -1 : 0), j2 = j + (d === 3 ? 1 : d === 4 ? -1 : 0), k2 = k + (d === 5 ? 1 : d === 6 ? -1 : 0); if (i2 < 0 || j2 < 0 || k2 < 0 || i2 >= bnx || j2 >= bny || k2 >= bnz) continue; for (let u = head[i2 + bnx * (j2 + bny * k2)]; u >= 0; u = next[u]) if (done[u] === 1) { done[u] = 2; Q[t++] = u; } }
    }
    for (let pass = 0; pass < 2; pass++) for (let p = 0; p < t; p++) { if (++n > SHARE) { n = 0; yield; }
      const q = Q[p], b = cBlock[q], i = b % bnx, j = ((b / bnx) | 0) % bny, k = (b / (bnx * bny)) | 0;
      for (let d = 0; d < 7; d++) { const i2 = i + (d === 1 ? 1 : d === 2 ? -1 : 0), j2 = j + (d === 3 ? 1 : d === 4 ? -1 : 0), k2 = k + (d === 5 ? 1 : d === 6 ? -1 : 0); if (i2 < 0 || j2 < 0 || k2 < 0 || i2 >= bnx || j2 >= bny || k2 >= bnz) continue;
        for (let u = head[i2 + bnx * (j2 + bny * k2)]; u >= 0; u = next[u]) if (!done[u] && (pass === 1 || cRoom[u] === cRoom[q])) { done[u] = 1; if (H[B[q]] && H[B[u]]) B[u] = B[q]; Q[t++] = u; } }
    }
  }
  settle(J) { // amortised: split off pieces -> chunk owners -> rooms -> walls -> switch over
    const h = this.hull, nC = h.nC, B = this.cNext, { bnx, bny, bnz, head, next, cBlock, cRoom, box: bx } = h, c = this.bp.cell, pairs = J.pairs;
    if (J.stage === 0) { const S = this.splitQ, n = J.at; const o = S[n + 2]; pairs.push(o, this.split(S[n], S[n + 1], o).index); J.at += 3; if (J.at >= S.length) J.stage = 1; return; }
    if (J.stage === 1) { if ((J.claim ||= this.claim(pairs)).next().done) J.stage = 2; return; }
    if (J.stage === 2) { // which body keeps each room; a compartment cut in two is open to the sea at the cut
      const W = this.wVol || (this.wVol = new Float64Array(256));
      for (const r of this.rooms) {
        const s = h.start[r.index], e = h.start[r.index + 1]; let bb = r.body, bv = -1, mixed = false; for (let n = s; n < e; n++) W[B[h.order[n]]] = 0; for (let n = s; n < e; n++) { const q = h.order[n]; W[B[q]] += this.cV[q]; } for (let n = s; n < e; n++) { const b = B[h.order[n]]; if (W[b] > bv) { bv = W[b]; bb = b; } if (b !== B[h.order[s]]) mixed = true; } this.roomNext[r.index] = bb;
        if (mixed) for (let n = s; n < e; n++) {
          const q = h.order[n]; if (B[q] === bb) continue; const b = cBlock[q], i = b % bnx, j = ((b / bnx) | 0) % bny, k = (b / (bnx * bny)) | 0;
          for (let d = 0; d < 6; d++) { const i2 = i + (d === 1 ? 1 : d === 0 ? -1 : 0), j2 = j + (d === 3 ? 1 : d === 2 ? -1 : 0), k2 = k + (d === 5 ? 1 : d === 4 ? -1 : 0); if (i2 < 0 || j2 < 0 || k2 < 0 || i2 >= bnx || j2 >= bny || k2 >= bnz) continue;
            for (let u = head[i2 + bnx * (j2 + bny * k2)]; u >= 0; u = next[u]) if (cRoom[u] === r.index && B[u] === bb) this.openFace(r.index, -1, (h.cx[q] + h.cx[u]) / 2, (h.cy[q] + h.cy[u]) / 2, (h.cz[q] + h.cz[u]) / 2, h.ey[q] * h.ez[q] * 4, 0.3); }
        }
      }
      const L = this.wallList; L.length = 0; for (let q = 0; q < nC; q++) if (B[q] !== this.cBody[q] && this.cS[q] > 0 && this.nearRoom(q, B[q])) L.push(q); J.at = 0; J.stage = 3; return;
    }
    if (J.stage === 3) { // walls that leave with another body leave their room open
      const sp = this.space, nxy = h.nxy, { nx, ny, nz, origin: O } = this.bp, L = this.wallList; let left = 90;
      while (J.at < L.length && left-- > 0) { const q = L[J.at++], own = B[q], p = q * 6; for (let k = bx[p + 2]; k <= bx[p + 5]; k++) for (let j = bx[p + 1]; j <= bx[p + 4]; j++) for (let i = bx[p]; i <= bx[p + 3]; i++) {
        const v = i + nx * (j + ny * k); if (!this.integrity[v] || this.owner[v] !== own) continue;
        for (let d = 0; d < 6; d++) { if (d === 0 && !i || d === 1 && i === nx - 1 || d === 2 && !j || d === 3 && j === ny - 1 || d === 4 && !k || d === 5 && k === nz - 1) continue; const r = sp[v + (d === 0 ? -1 : d === 1 ? 1 : d === 2 ? -nx : d === 3 ? nx : d === 4 ? -nxy : nxy)]; if (r >= 0 && this.roomNext[r] !== own) this.openFace(r, -1, O[0] + (i + .5) * c, O[1] + (j + .5) * c, O[2] + (k + .5) * c, c * c, 0.3); }
      } } if (J.at >= L.length) J.stage = 4; return;
    }
    this.occNow++; // switch over: chunks, rooms, mass properties and motion of every body involved
    for (let q = 0; q < nC; q++) if (B[q] !== this.cBody[q]) { this.ownQ.push(q); this.cBody[q] = B[q]; const r = cRoom[q]; if (r >= 0 && this.roomNext[r] !== B[q]) this.cV[q] = this.cS[q] * 0.1 * h.c3v; }
    for (const r of this.rooms) { const nb = this.roomNext[r.index]; let touched = nb !== r.body; if (touched) this.bodies[r.body].dirtyMass = this.bodies[nb].dirtyMass = true; /* weigh both again: a tank brings its oil along, even to a piece that was not part of this split */ r.body = nb; for (let n = h.start[r.index]; !touched && n < h.start[r.index + 1]; n++) if (B[h.order[n]] !== nb) touched = true; if (!touched) continue; for (let n = h.start[r.index]; n < h.start[r.index + 1]; n++) { const q = h.order[n]; if (B[q] !== nb) this.cV[q] = Math.min(this.cV[q], this.cS[q] * 0.1 * h.c3v); } const cap = r.capacity; this.roomGeometry(r); r.volume = Math.min(r.volume * Math.min(1, r.capacity / Math.max(cap, 1e-3)), r.capacity); }
    for (let n = 1; n < pairs.length; n += 2) { const b = this.bodies[pairs[n]]; this.follow(b, this.bodies[pairs[n - 1]]); b.pending = null; }
    for (const i of new Set(pairs)) { const b = this.bodies[i]; this.finishBody(b); this.massProps(b); b.dirtyMass = false; this.bare(b); let light = !J.hinge && !b.up; if (light) for (let n = 0; n < pairs.length; n += 2) if (pairs[n] === i && !this.bodies[pairs[n + 1]].up || pairs[n + 1] === i) light = false; if (!light) { b.crack = null; b.contactT = 1.2; b.ratio.fill(0); b.worst = 0; } /* a ship that only lost a mast or a funnel goes on breaking where she was breaking */ b.wake(); b.pose(); this.effective(b); if (b.alive && b.mass > 0.1 * this.bp.mass) this.broken = this.broken || i > 0; }
    if (!J.hinge && !h.ice) for (let n = 1; n < pairs.length; n += 2) this.part(this.bodies[pairs[n - 1]], this.bodies[pairs[n]]);
    if (J.hinge) this.startJoint(J.hinge, pairs[0], pairs[1]); for (const j of this.joints) this.rejoin(j); this.settling = null; this.version++;
  }

  /** A hull severed right through: what the girder still carried is let go, so both halves drop at the cut and drift apart. */
  part(A, B) {
    const M0 = this.bp.mass, ma = A.mass, mb = B.mass; if (!A.alive || !B.alive || Math.min(ma, mb) < 0.08 * M0 || this.world.unbreakable) return; const M = A.M, lo = A.hc[0] < B.hc[0] ? A : B, hi = lo === A ? B : A, over = Math.min(lo.max[0], hi.max[0]) - Math.max(lo.min[0], hi.min[0]); if (over > 0.35 * Math.min(lo.max[0] - lo.min[0], hi.max[0] - hi.min[0])) return; // lies on top or alongside, not cut across
    const L = this.hull.L, v = 0.55 * Math.sqrt(L / 100), w = 0.028 * Math.sqrt(100 / L), s = mb / (ma + mb); for (const [b, g] of [[lo, -1], [hi, 1]]) { const u = v * g * (b === A ? s : 1 - s) * 2; b.vel[0] += M[0] * u; b.vel[2] += M[2] * u; for (let i = 0; i < 3; i++) b.ang[i] += M[8 + i] * w * g; b.wake(); } // z axis: the lower half turns its cut end down, the upper one too
  }

  // ---------------------------------------------------------------- hinge: two halves held by the last strip of plating on the compression side
  beginHinge(b) { const C = b.crack, { ny, nz } = this.bp, X = this.hx || (this.hx = new Int16Array(ny * nz)); for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) X[j * nz + k] = this.crackX(C, j, k); this.hingeScan = this.scans; this.job = null; this.ready = null; this.hingeJob = { b: b.index, C, k: 0, n: 0, low: C.slice < this.bp.nx / 2 }; }
  gatherHinge(H) { // collect one side of the crack surface, a few longitudinal planes per substep
    const { nx, ny, nz } = this.bp, X = this.hx, Q = this.jobQ, I = this.integrity, w = this.owner, step = Math.ceil(nz / 5), b = this.bodies[H.b]; let n = H.n;
    for (const e = Math.min(nz, H.k + step); H.k < e; H.k++) for (let j = 0; j < ny; j++) { const x = X[j * nz + H.k], i0 = H.low ? 0 : Math.max(0, x + 1), i1 = H.low ? Math.min(nx - 1, x) : nx - 1; for (let i = i0, v = i0 + nx * (j + ny * H.k); i <= i1; i++, v++) if (I[v] && w[v] === H.b) Q[n++] = v; }
    H.n = n; if (H.k < nz) return; this.hingeJob = null; this.killedSeen = -1; this.jobWait = 0; // look for loose pieces afterwards
    if (!b.alive || n < TUNE.bodyVoxels || b.solids - n < TUNE.bodyVoxels || this.aliveBodies() >= TUNE.maxBodies || !this.ownsChunk(0, n)) { if (b.crack) b.crack.hinged = false, b.crack.noHinge = true; return; }
    this.cNext.set(this.cBody); this.splitQ.length = 0; this.splitQ.push(0, n, H.b); this.settling = { stage: 0, at: 0, pairs: [], hinge: H.C };
  }
  startJoint(C, a, b) {
    const { nx, ny, nz, cell: c, origin: O } = this.bp, X = this.hx, I = this.integrity, w = this.owner, P = []; let y = 0; const j0 = C.top ? C.j0 : C.j0 + C.done + 1, j1 = C.top ? C.j1 - C.done - 1 : C.j1;
    for (let j = j0; j <= j1; j++) for (let k = 0; k < nz; k++) { const x = X[j * nz + k], v = x + nx * (j + ny * k); if (x < 0 || x >= nx - 1 || !I[v] || !I[v + 1] || w[v] === w[v + 1]) continue; P.push(v); y += (j + .5) * c; }
    const A = this.bodies[a], B = this.bodies[b]; if (P.length < 2 || !A.alive || !B.alive) return; const m = Math.min(A.mass, B.mass);
    this.joints.push({ a, b, pairs: P, n0: P.length, x: O[0] + (C.slice + 1) * c, y: O[1] + y / P.length, z: this.hull.beam * 0.33, t: 0, life: TUNE.hingeTime * clamp(Math.sqrt(this.hull.L / 270), 0.5, 1), M0: Math.max(Math.abs(C.M || 0), m * G * 4), F0: m * G * TUNE.hingeForce, s: 1, angle: 0, groan: 0.3, J: new Float64Array(6) });
    toWorld(A.M, O[0] + (C.slice + 1) * c, O[1] + y / P.length, 0, a3); this.world.emit('groan', a3, 1.2);
  }
  rejoin(j) { for (const v of j.pairs) if (this.integrity[v] && this.integrity[v + 1]) { j.a = this.owner[v]; j.b = this.owner[v + 1]; return; } }
  joined(a, b) { for (const j of this.joints) if (j.a === a && j.b === b || j.a === b && j.b === a) return true; return false; }
  solveJoints(dt) {
    const W = this.world; for (let n = this.joints.length - 1; n >= 0; n--) {
      const j = this.joints[n], A = this.bodies[j.a], B = this.bodies[j.b]; if (A.pending || B.pending) continue; j.t += dt; let live = 0; const P = j.pairs; for (let i = 0; i < P.length; i++) if (this.integrity[P[i]] && this.integrity[P[i] + 1]) live++;
      const ma = A.M, mb = B.M; j.angle = Math.acos(clamp(ma[0] * mb[0] + ma[1] * mb[1] + ma[2] * mb[2], -1, 1)); const s = j.s = Math.min(live / j.n0 * 1.05, clamp(1.05 - Math.max(j.t / j.life, j.angle / TUNE.hingeAngle), 0, 1)); let gap = 0;
      if (A.alive && B.alive && j.a !== j.b && s > 0.06) {
        A.wake(); B.wake(); j.J.fill(0); const cap = j.F0 * s * dt;
        for (let it = 0; it < 8; it++) for (let e = 0; e < 2; e++) { toWorld(ma, j.x, j.y, e ? j.z : -j.z, a3); toWorld(mb, j.x, j.y, e ? j.z : -j.z, b3); if (it === 0) gap = Math.max(gap, len3(a3[0] - b3[0], a3[1] - b3[1], a3[2] - b3[2]));
          for (let r = 0; r < 3; r++) { A.velAt(a3[0], a3[1], a3[2], v3); const va = v3[r]; B.velAt(b3[0], b3[1], b3[2], v3); const x = r === 0 ? 1 : 0, y = r === 1 ? 1 : 0, z = r === 2 ? 1 : 0, q = e * 3 + r, old = j.J[q], J = clamp(old - (va - v3[r] + clamp((a3[r] - b3[r]) * 2, -1, 1)) / (A.k(a3[0], a3[1], a3[2], x, y, z) + B.k(b3[0], b3[1], b3[2], x, y, z)) * 0.8, -cap, cap), d = J - old; j.J[q] = J; if (d) { A.impulse(a3[0], a3[1], a3[2], x * d, y * d, z * d); B.impulse(b3[0], b3[1], b3[2], -x * d, -y * d, -z * d); } } }
        // bending: torn plating yields at a falling moment and resists fast opening
        const nx = ma[8], ny = ma[9], nz = ma[10], wr = (A.ang[0] - B.ang[0]) * nx + (A.ang[1] - B.ang[1]) * ny + (A.ang[2] - B.ang[2]) * nz; let K = 0; for (const b of [A, B]) { const I = b.invI; K += I[0] * nx * nx + I[1] * ny * ny + I[2] * nz * nz + 2 * (I[3] * nx * ny + I[4] * nx * nz + I[5] * ny * nz); }
        const lim = j.M0 * s * (TUNE.hingeYield + Math.abs(wr) / 0.05 * 0.4) * dt, T = clamp(-wr / K, -lim, lim); for (const [b, g] of [[A, T], [B, -T]]) { const I = b.invI, w = b.ang; w[0] += (I[0] * nx + I[3] * ny + I[4] * nz) * g; w[1] += (I[3] * nx + I[1] * ny + I[5] * nz) * g; w[2] += (I[4] * nx + I[5] * ny + I[2] * nz) * g; }
        while (live > 0 && live / j.n0 > s + 0.04) { const v = P[(W.random() * P.length) | 0]; if (this.integrity[v] && this.integrity[v + 1]) { this.kill(v); live--; } } // seams let go one after another
        if ((j.groan -= dt) < 0) { j.groan = 0.5 + W.random() * 0.7; W.emit('groan', a3, 0.8 + 0.4 * (1 - s)); if (W.random() < 0.6) { A.velAt(a3[0], a3[1], a3[2], v3); W.scatter(a3, v3, 1, this.bp.cell * 1.5, 1); } }
        if (gap < 2.5 + this.bp.cell) continue;
      }
      this.joints.splice(n, 1); for (const v of P) this.kill(v); A.contactT = B.contactT = 1.2; if (A.alive) { toWorld(ma, j.x, j.y, 0, a3); W.emit('break', a3, clamp(this.bp.mass / 5e6, 0.3, 1.5)); }
    }
  }
  fillOwners(n) {
    const h = this.hull, bx = h.box, { nx, ny } = this.bp, Q = this.ownQ, I = this.integrity, w = this.owner; while (n-- > 0 && Q.length) {
      const q = Q.pop(), o = this.cBody[q], p = q * 6; for (let k = bx[p + 2]; k <= bx[p + 5]; k++) for (let j = bx[p + 1]; j <= bx[p + 4]; j++) for (let i = bx[p], v = i + nx * (j + ny * k); i <= bx[p + 3]; i++, v++) if (!I[v] && h.chunkOf[v] === q) w[v] = o;
      this.mark(bx[p], bx[p + 1], bx[p + 2]); this.mark(bx[p + 3], bx[p + 4], bx[p + 5]);
    } this.changed = true;
  }
  nearRoom(q, L) { const h = this.hull, b = h.cBlock[q], { bnx, bny, bnz, head, next, cRoom } = h, i = b % bnx, j = ((b / bnx) | 0) % bny, k = (b / (bnx * bny)) | 0; for (let d = 0; d < 7; d++) { const i2 = i + (d === 1) - (d === 2), j2 = j + (d === 3) - (d === 4), k2 = k + (d === 5) - (d === 6); if (i2 < 0 || j2 < 0 || k2 < 0 || i2 >= bnx || j2 >= bny || k2 >= bnz) continue; for (let u = head[i2 + bnx * (j2 + bny * k2)]; u >= 0; u = next[u]) if (cRoom[u] >= 0 && this.roomNext[cRoom[u]] !== L) return true; } return false; }

  // hull girder, bending and cracks live in girder.js; dents, strikes and blast in damage.js

  // ---------------------------------------------------------------- one substep
  setupPlaning() {
    const h = this.hull, L = h.L, P = []; for (const u of [-0.44, -0.24, -0.02, 0.18, 0.36]) for (const s of [-1, 1]) {
      const x = this.bp.origin[0] + L * (u + .5); let y = 1e9; for (let q = 0; q < h.nC; q++) if (Math.abs(h.cx[q] - x) < h.ex[q] * 1.5 + .1 && h.solid0[q]) y = Math.min(y, h.cy[q] - h.ey[q]); P.push(x, y < 1e8 ? y : 0, s * h.beam * 0.27);
    } this.pp = Float64Array.from(P);
  }
  step(dt, W) {
    this.tick++;
    if ((this.tick & 1) === 0) { this.flood(dt * 2); if (!this.doomed) { this.implode(dt); this.enclose(); } } else this.floodLate();
    let fl = 0; { const R = this.rooms, K = this.hull.machine, X = this.wetR ||= []; let n = 0; for (let i = 0; i < R.length; i++) { const r = R[i], m = r.massDelta; if (K[i]) fl += K[i] * Math.min(1, r.volume / r.capacity); if (m > 0.1 || m < -0.1) X[n++] = r; } X.length = n; }
    this.power += (clamp(1.25 - 1.5 * fl, 0, this.broken ? 0 : 1) - this.power) * Math.min(1, dt * 0.7); if (this.power < 0.01) this.power = 0;
    if (this.moorings.length) this.pullMoorings(dt);
    for (let i = 0; i < this.bodies.length; i++) { const b = this.bodies[i]; if (b.alive) this.bodyStep(b, dt, W); }
    if (!this.doomed) this.flex(dt); if (this.blasts.length) this.stepBlasts(); if (this.doomQ) this.stepDoom(); if (this.shocks.length || this.crush.length) this.stepShocks(); if (!this.doomed) this.leanOver(dt); this.components(dt, TUNE.compBudget);
    const h = this.hull; let m = 0; { const Z = this.stressStations, n = h.bnx, X = this.ratioTop ||= new Float64Array(n); X.fill(0); for (let i = 0; i < this.bodies.length; i++) { const b = this.bodies[i]; if (!b.alive) continue; const r = b.ratio; for (let s = 0; s < n; s++) if (r[s] > X[s]) X[s] = r[s]; } for (let s = 0; s < n; s++) { const r = X[s]; Z[s] = Math.min(1, r); if (r > m) m = r; } } this.stress = h.ice ? 0 : Math.min(1, m);
    if ((this.changed || this.killedTotal !== this.verKilled) && (!(this.blasts.length || this.shocks.length || this.crush.length) || this.tick - this.verTick > 3)) { this.verTick = this.tick; // while damage is still running the views are told a few times, not every substep
      this.version++; this.changed = false; this.verKilled = this.killedTotal; } // also covers damage done between steps
  }
  lift(b) { // buoyancy and the push of a sloping sea, chunk by chunk, against the live surface; totals in LF, stations in stV stF stZ stT
    const h = this.hull, M = b.M, I = LI, u = b.gdu, v = b.gdv; for (let i = 0; i < 16; i++) I[i] = M[i]; I[16] = b.pos[0]; I[17] = b.pos[1]; I[18] = b.pos[2]; I[19] = b.gx; I[20] = b.gz; I[21] = b.gu[0]; I[22] = b.gu[1]; I[23] = u; I[24] = v; I[25] = b.gnu; I[26] = b.com[1]; I[27] = b.com[2]; I[28] = this.planing ? 0.5 : 1;
    if (this.maxDent > 0.3 && (this.tick + b.index * 7) % 30 === 0) { this.settleDents(b); b.packOf = null; } if (b.packOf !== b.chunks) this.pack(b); let reach = 0; if (this.bendMax > 0.02) for (let i = 0, D = this.bend; i < D.length; i++) { const e = Math.abs(D[i]); if (e > reach) reach = e; }
    liftRun(b.chunks, this.cV, b.packC, b.packS, b.packG, reach, b.gh, b.gnv, this.bendMax > 0.02, this.bend, b.stK, b.stV, b.stF, b.stZ, b.stT); this.carryShare(b, LF[0]);
  }
  settleDents(b) { // plating that a blast has pushed up floats where it is now, not where it was drawn: without this a wreck hit from below stood metres too high out of the water. Eased in, so nothing jerks
    const h = this.hull, L = b.chunks, D = this.dentY, d = this.dent; for (let n = 0; n < L.length; n++) { const q = L[n], k = this.dentCell(h.cx[q], h.cy[q], h.cz[q]) * 3; if (k >= 0) D[q] += (d[k + 1] - D[q]) * 0.35; }
  }
  pack(b) { // the fixed numbers of a piece's chunks side by side in the order of its list, and a box round every sixteen of them
    const h = this.hull, L = b.chunks, n = L.length, C = new Float64Array(n * 6), S = new Int32Array(n), A = [h.cx, h.cy, h.cz], E = [h.ex, h.ey, h.ez], G = new Float64Array(Math.ceil(n / 16) * 6);
    for (let i = 0; i < n; i++) { const q = L[i]; S[i] = h.st[q]; for (let a = 0; a < 3; a++) { C[i * 6 + a] = A[a][q]; C[i * 6 + 3 + a] = E[a][q]; } C[i * 6 + 1] += this.dentY[q]; }
    for (let g = 0; g * 16 < n; g++) for (let a = 0; a < 3; a++) { let lo = 1e9, hi = -1e9; for (let i = g * 16; i < n && i < g * 16 + 16; i++) { const c = C[i * 6 + a], e = C[i * 6 + 3 + a]; if (c - e < lo) lo = c - e; if (c + e > hi) hi = c + e; } G[g * 6 + a] = (lo + hi) / 2; G[g * 6 + 3 + a] = (hi - lo) / 2; }
    b.packC = C; b.packS = S; b.packG = G; b.packOf = L;
  }
  carryShare(b, sub) { const h = this.hull, sV = b.stV;
    // The slope of the sea acts on the volume a section carries on average, not on that of the moment: heave and pitch
    // lagging the wave would otherwise add up to a steady push down-wave (4 m/s of drift in 4 m waves).
    const VA = b.stA, KS = b.stK, r = b.age < 0.6 ? 1 : 0.004; let VT = 0; for (let s = 0; s < h.bnx; s++) { const v = sV[s]; VA[s] += (v - VA[s]) * r; VT += VA[s]; } const kg = sub > 0 ? VT / sub : 1; for (let s = 0; s < h.bnx; s++) KS[s] = sV[s] > 0 ? clamp(kg + (VA[s] / sV[s] - kg) * TUNE.driftMix, 0, 2) : 1;
  }
  bodyStep(b, dt, W) {
    if (b.pending) return;
    b.age += dt; if (b.contactT > 0) b.contactT -= dt; if (b.dirtyMass && (!this.doomed || (this.tick + b.index) % 6 === 0)) { this.massProps(b); b.dirtyMass = false; this.bare(b); if (b.alive && b.solids < (b.up ? 6 : 24)) { if (this.crumbs || this.settling || this.hingeJob) b.dirtyMass = true; else this.dissolve(b); } if (!b.alive) { this.bury(b); return; } b.wake(); b.pose(); }
    for (let i = 0; i < 3; i++) b.prevPos[i] = b.pos[i]; for (let i = 0; i < 4; i++) b.prevQuat[i] = b.quat[i];
    for (let i = 0, F = W.forces; i < F.length; i++) F[i](b, this, dt);
    if (b.extN && b.asleep && len3(b.ext[0], b.ext[1], b.ext[2]) > 0.02 * b.mass) b.wake();
    if (b.asleep && b.lies && (this.tick + b.index * 7) % 30 === 0) { const x = b.pos[0], z = b.pos[2]; if (W.ocean.heightAt(x, z) > b.lies[0] + 1.5 || Math.abs(W.terrain.heightAt(x, z) - b.lies[1]) > .15 || this.killedTotal !== b.lies[2] || beside(b.pos, b.radius)) b.wake(); } /* a flood reaches it, the ground under it has gone, metal is lost (heat, a cutter), or somebody is there */
    if (b.asleep) { if (b.extN) { b.ext.fill(0); b.extN = 0; } b.vel[0] = b.vel[1] = b.vel[2] = b.ang[0] = b.ang[1] = b.ang[2] = 0; return; }
    this.carried(b); const h = this.hull, M = b.M, near = b.wMinY < b.gtMax + 25; b.updateGrid(W.ocean, W.terrain, (this.tick + b.index) % (near ? 4 : 20) === 0 || b.age < 0.05);
    const m0 = M[0], m1 = M[1], m2 = M[2], m4 = M[4], m5 = M[5], m6 = M[6], m8 = M[8], m9 = M[9], m10 = M[10];
    const px = b.pos[0], pz = b.pos[2], nS = h.bnx;
    const sT = b.stT, yc = b.com[1], zc = b.com[2]; const sF = b.stF, sE = b.stE, sV = b.stV, sY = b.stY, sZ = b.stZ, RG = RHO * G, pV = b.stP; let Fx = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0, sub = 0, tx = 0, tz = 0, by = 0, part = 0;
    for (let s = 0; s < nS; s++) { pV[s] = sV[s]; sF[s] = -b.stM[s] * G; sE[s] = b.stM[s]; sV[s] = 0; sY[s] = 0; sZ[s] = 0; sT[s] = 0; }
    if (b.deep) { // wholly under: the lift is that of the whole volume at its centroid
      sub = b.totVol; const c = b.cv, F = RG * sub; by = sub * (c[1] + b.sb[0]); for (let s = 0; s < nS; s++) { const v = b.stV0[s]; sV[s] = v; sF[s] += RG * v; } toWorld(M, c[0], c[1] + b.sb[0], c[2] + b.sb[1], a3); tx = -(a3[2] - pz) * F; tz = (a3[0] - px) * F;
    } else { this.lift(b); const u = LF; sub = u[0]; by = u[1]; part = u[2]; Fx = u[3]; Fz = u[4]; Tx = u[5]; Ty = u[6]; Tz = u[7]; tx = u[8]; tz = u[9]; }
    b.subVol = sub; let Fy = RG * sub - b.mass * G; Tx += tx; Tz += tz;
    // flood water
    let fm = 0, ix = 0, iy = 0, iz = 0, ixy = 0, ixz = 0, iyz = 0; const R = this.wetR;
    for (let i = 0; i < R.length; i++) {
      const r = R[i], m = r.massDelta; if ((m <= 0.1 && m >= -0.1) || r.body !== b.index) continue; const w = m * G; fm += m; const rx = r.px - b.com[0], ry = r.py + b.sb[0] - b.com[1], rz = r.pz + b.sb[1] - b.com[2]; Fy -= w; Tx += (m2 * rx + m6 * ry + m10 * rz) * w; Tz -= (m0 * rx + m4 * ry + m8 * rz) * w;
      ix += m * (ry * ry + rz * rz); iy += m * (rx * rx + rz * rz); iz += m * (rx * rx + ry * ry); ixy -= m * rx * ry; ixz -= m * rx * rz; iyz -= m * ry * rz; const n = r.s1 - r.s0 + 1, tq = ((r.pz - zc) * m5 - (r.py - yc) * m9) * w / n; for (let s = r.s0; s <= r.s1; s++) { sF[s] -= w / n; sE[s] += m / n; sT[s] += tq; }
    }
    if (b.steel > 0) for (let s = 0; s < nS; s++) if (sE[s] < .05 * b.stM[s]) sE[s] = .05 * b.stM[s]; // a section over an empty tank still has its steel: with a mass below nothing the drag of the water would push instead of brake
    { const x = b.hc[0] - b.com[0], y = b.hc[1] + b.sb[0] - b.com[1], z = b.hc[2] + b.sb[1] - b.com[2], m = b.mass, w = m * G; if (x || y || z) { Tx += (m2 * x + m6 * y + m10 * z) * w; Tz -= (m0 * x + m4 * y + m8 * z) * w; ix += m * (y * y + z * z); iy += m * (x * x + z * z); iz += m * (x * x + y * y); ixy -= m * x * y; ixz -= m * x * z; iyz -= m * y * z; } }
    const X = b.flX; if (b.index || this.broken) { X[0] = ixy; X[1] = ixz; X[2] = iyz; } else X[0] = X[1] = X[2] = 0;
    b.floodMass = Math.max(fm, b.steel > 0 ? b.steel - b.mass : -0.7 * b.mass); b.flIx = Math.max(ix, -0.5 * b.I[0]); b.flIy = Math.max(iy, -0.5 * b.I[1]); b.flIz = Math.max(iz, -0.5 * b.I[2]); b.pose(); this.effective(b);
    // hull resistance per station, in the body frame
    dirToLocal(M, b.vel[0], b.vel[1], b.vel[2], v3); const vx = v3[0], vy = v3[1], vz = v3[2]; dirToLocal(M, b.ang[0], b.ang[1], b.ang[2], a3); const wx = a3[0], wy = a3[1], wz = a3[2];
    if (sub > 0) this.waterFlow(b, W);
    const wet = b.totVol > 0 ? sub / b.totVol : 0, dx = h.B * this.bp.cell, x0 = this.bp.origin[0] - b.com[0], yb = sub > 0 ? by / sub - b.com[1] : 0, pl = this.planing && !this.broken && b.index === 0; let lx = 0, ly = 0, lz = 0, ty = 0, tzz = 0, txx = 0;
    if (sub > 0) {
      const lin = 0.55 * Math.abs(vx) / Math.max(h.L, 5); // lift of the hull at a drift angle
      const wv = b.wv, wl = 4 / Math.max(b.max[0] - b.min[0], 0.1), w0 = b.com[0] - b.min[0]; let slam = 0, ss = -1, sA = 0, sM = 0; // everything below is relative to the moving water
      for (let s = 0; s < nS; s++) {
        const v = sV[s]; if (v <= 0) continue; const x = x0 + (s + .5) * dx, g = clamp((x + w0) * wl, 0, 3.999), gi = g | 0, gf = g - gi, gp = gi * 3, uy = vy + wz * x - (wv[gp + 1] * (1 - gf) + wv[gp + 4] * gf) * (pl ? 0 : 1), uz = vz - wy * x + wx * yb - (wv[gp + 2] * (1 - gf) + wv[gp + 5] * gf), ar = Math.sqrt(v * dx), mm = sE[s] + RHO * v; sE[s] += 0.9 * RHO * v; sA += ar; sM += mm;
        let fy = -0.55 * RHO * ar * 1.3 * Math.abs(uy) * uy * (pl ? 0.3 : 1), fz = -(0.5 * RHO * ar * Math.abs(uz) + (pl ? 0 : lin * mm)) * uz; const cy = 0.4 * mm * Math.abs(uy) / dt, czz = 0.4 * mm * Math.abs(uz) / dt; fy = clamp(fy, -cy, cy); fz = clamp(fz, -czz, czz);
        if (!pl && b.age > 0.5) { const dv = v - pV[s]; if (dv > 0 && uy < -0.6) { const f = Math.min(1.1 * RHO * dv / dt * -uy, 0.35 * mm * -uy / dt); fy += f; if (f > slam) { slam = f; ss = s; } } } // a section driven down into the sea has to throw the water aside: slamming
        sY[s] += fy; sZ[s] += fz; ly += fy; lz += fz; tzz += x * fy; ty -= x * fz; txx += yb * fz;
      }
      const T = this.thrustMax, vm = this.bp.maxSpeed || 6, kx = T > 0 && !pl ? T / (vm * vm) : 0.5 * RHO * 0.35 * Math.pow(this.hull.disp, 2 / 3) * (h.ice ? 1.6 : 0.35), rel = clamp(sub / h.disp, 0, 3);
      const rx = vx - (wv[0] + wv[3] + wv[6] + wv[9] + wv[12]) / 5, lim = 0.4 * b.effM[0] * Math.abs(rx) / dt; // a torn-off piece is no longer streamlined: a blunt body of its own size
      const cs = Math.cbrt(sub), blunt = b.index || this.broken ? 0.5 * RHO * 0.7 * cs * cs * Math.min(1, 3 * cs / Math.max(b.max[0] - b.min[0], 0.1)) : 0; if (!pl) lx -= clamp(Math.max(kx * rel * (blunt ? 6 : 1) * (1 + 14 * m1 * m1), blunt) * Math.abs(rx) * rx, -lim, lim);
      if (!b.index && !this.broken && !pl && !h.ice) { // Waves push a ship to and fro, hardly on: over a minute the water's push has to come down to the plain resistance at her mean speed. What the simple forces above leave over is taken out.
        const u = b.wm; if (this.power > 0 && vx > 1) { const th = b.ang[1] * dt, cs = Math.cos(th), sn = Math.sin(th); for (let i = 0; i < 4; i += 2) { const x = u[i], z = u[i + 1]; u[i] = x * cs + z * sn; u[i + 1] = z * cs - x * sn; } } /* the means turn with the ship: kept in world axes, the side force of a long turn came back as a push ahead and she ran at twice her speed */ const q = dt / 25, l = Math.hypot(m0, m2) || 1, ax = m0 / l, az = m2 / l; dirToWorld(M, lx, ly, lz, a3); const X = Fx + a3[0], Y = Fy + a3[1], Z = Fz + a3[2], e = b.invM, cx = (wv[0] + wv[3] + wv[6] + wv[9] + wv[12]) / 5, cz = (wv[2] + wv[5] + wv[8] + wv[11] + wv[14]) / 5; u[2] += (b.vel[0] - cx * ax + cz * az - u[2]) * dt / 4; u[3] += (b.vel[2] - cx * az - cz * ax - u[3]) * dt / 4; // speed through the water, currents included
        const va = u[2] * ax + u[3] * az, vl = u[3] * ax - u[2] * az, Da = -kx * rel * (1 + 14 * m1 * m1) * Math.abs(va) * va / b.effM[0], Dl = -(0.5 * RHO * sA * Math.abs(vl) + 0.55 * Math.abs(va) / Math.max(h.L, 5) * sM) * vl / b.effM[2];
        u[0] += (e[0] * X + e[3] * Y + e[4] * Z - Da * ax + Dl * az - u[0]) * q; u[1] += (e[4] * X + e[5] * Y + e[2] * Z - Da * az - Dl * ax - u[1]) * q; const c = Math.min(1, b.age / 25) * TUNE.driftCut * dt; b.vel[0] -= u[0] * c; b.vel[2] -= u[1] * c; }
      if (ss >= 0 && slam > 0.0035 * b.mass * G) this.slamAt(b, ss, slam, x0, dx, W);
    }
    if (b.index === 0 || this.broken) { const u = this.drive(b, dt, vx, vy, vz, wx, wy, wz, pl); lx += u[0]; ly += u[1]; lz += u[2]; txx += u[3]; ty += u[4]; tzz += u[5]; }
    dirToWorld(M, lx, ly, lz, a3); Fx += a3[0]; Fy += a3[1]; Fz += a3[2]; dirToWorld(M, txx, ty, tzz, a3); Tx += a3[0]; Ty += a3[1]; Tz += a3[2];
    const gr = W.grabForce(this, b, dt); if (gr) { // most of the pull is shared out by weight, the rest hangs on the frames around the hand
      Fx += gr[0]; Fy += gr[1]; Fz += gr[2]; Tx += gr[3]; Ty += gr[4]; Tz += gr[5]; const s = clamp(((gr[6] - this.bp.origin[0]) / dx) | 0, 0, nS - 1), gy = m4 * gr[0] + m5 * gr[1] + m6 * gr[2], gz2 = m8 * gr[0] + m9 * gr[1] + m10 * gr[2], pt = TUNE.gripPoint, sm = (1 - pt) / b.mass; for (let i = 0; i < nS; i++) { sY[i] += gy * sm * b.stM[i]; sZ[i] += gz2 * sm * b.stM[i]; } let ws = 0; for (let i = -2; i <= 2; i++) if (s + i >= 0 && s + i < nS) ws += 3 - Math.abs(i); for (let i = -2; i <= 2; i++) if (s + i >= 0 && s + i < nS) { const f = pt * (3 - Math.abs(i)) / ws; sY[s + i] += gy * f; sZ[s + i] += gz2 * f; } }
    if (b.extN) { const E = b.ext; if (isFinite(E[0] + E[1] + E[2] + E[3] + E[4] + E[5])) { Fx += E[0]; Fy += E[1]; Fz += E[2]; Tx += E[3]; Ty += E[4]; Tz += E[5]; const ey = (m4 * E[0] + m5 * E[1] + m6 * E[2]) / b.mass, ez2 = (m8 * E[0] + m9 * E[1] + m10 * E[2]) / b.mass, tl = clamp(dirToLocal(M, E[3], E[4], E[5], v3)[2] / Math.max(b.I[2], 1), -20, 20), ty2 = clamp(v3[1] / Math.max(b.I[1], 1), -20, 20); for (let s = 0; s < nS; s++) { const x = x0 + (s + .5) * dx, w = b.stM[s]; sY[s] += w * (ey + tl * x); sZ[s] += w * (ez2 - ty2 * x); } } E.fill(0); b.extN = 0; }
    const e = b.invM, I = b.invI, vv = b.vel, w = b.ang;
    vv[0] += (e[0] * Fx + e[3] * Fy + e[4] * Fz) * dt; vv[1] += (e[3] * Fx + e[1] * Fy + e[5] * Fz) * dt; vv[2] += (e[4] * Fx + e[5] * Fy + e[2] * Fz) * dt;
    w[0] += (I[0] * Tx + I[3] * Ty + I[4] * Tz) * dt; w[1] += (I[3] * Tx + I[1] * Ty + I[5] * Tz) * dt; w[2] += (I[4] * Tx + I[5] * Ty + I[2] * Tz) * dt;
    // wave-making and viscous damping, implicit
    const surf = clamp(part / Math.max(0.12 * sub, 1e-6), 0, 1), any = clamp(sub / Math.max(0.3 * h.disp * b.mass / this.bp.mass, 1e-9), 0, 1), sc = b.index ? Math.cbrt(h.L / Math.max(2 * b.radius, 1)) : 1; dirToLocal(M, w[0], w[1], w[2], a3);
    const kr = 2 * TUNE.zetaRoll * h.omRoll * sc * (b.index || this.broken ? 2.5 : 1) + 0.25 * Math.abs(a3[0]), kp = 2 * TUNE.zetaPitch * h.omPitch * sc * (0.12 + 0.88 * surf); a3[0] /= 1 + dt * any * kr; a3[2] /= 1 + dt * any * kp; a3[1] /= 1 + dt * any * 0.04; dirToWorld(M, a3[0], a3[1], a3[2], w);
    vv[1] /= 1 + dt * any * surf * 2 * (pl ? 0.1 : TUNE.zetaHeave) * h.omHeave * sc; const air = 1 / (1 + dt * 0.0004); vv[0] *= air; vv[1] *= air; vv[2] *= air;
    const sp = len3(vv[0], vv[1], vv[2]); if (sp > 90) { const k = 90 / sp; vv[0] *= k; vv[1] *= k; vv[2] *= k; } const wm = clamp(90 / Math.max(b.radius, 1), 1.2, 9), sw = len3(w[0], w[1], w[2]); if (sw > wm) { const k = wm / sw; w[0] *= k; w[1] *= k; w[2] *= k; }
    if (b.totVol * RHO < 0.3 * b.mass && b.pos[1] < b.gMin) { // bare plate and scrap: hardly any volume, but the water still brakes it
      const X = b.max[0] - b.min[0], Y = b.max[1] - b.min[1], Z = b.max[2] - b.min[2], A = 0.25 * (X * Y + Y * Z + Z * X), q = 0.5 * RHO * A / b.mass * dt, f = 1 / (1 + q * len3(vv[0], vv[1], vv[2])), g = 1 / (1 + q * b.radius * len3(w[0], w[1], w[2])); for (let i = 0; i < 3; i++) { vv[i] *= f; w[i] *= g; }
    }
    // slam events
    const dw = (sub - (b.lastSub || sub)) / dt; b.lastSub = sub; if (dw > 0.55 * h.disp * (b.mass / this.bp.mass) * (pl ? 3 : 0.35) && (b.splash = (b.splash || 0) - dt) <= 0 && b.age > 1) { W.emit('splash', [b.pos[0] + m0 * h.L * 0.3, W.ocean.heightAt(b.pos[0], b.pos[2]), b.pos[2] + m2 * h.L * 0.3], clamp(Math.abs(vv[1]) * h.beam / 25, 0.1, 2)); b.splash = 0.35; } else if (b.splash > 0) b.splash -= dt;
    if (!this.doomed) { if ((this.tick + b.index) % 4 === 0) this.girder(b, dt * 4); if (b.crack) this.crackStep(b, dt); } if (b.index === 0) this.speed = vx;
  }
  waterFlow(b, W) { // velocity of the water along the hull, body axes: waves, currents, whirlpools, tsunamis. One of five stations per substep
    const n = (this.tick + b.index) % 5, M = b.M, wv = b.wv, x = b.min[0] + (b.max[0] - b.min[0]) * n / 4; toWorld(M, x, b.com[1], b.com[2], a3); const y = a3[1]; W.ocean.sample(a3[0], a3[2], SM); let k = 1 / (1 + Math.max(0, SM.y - y - 2) * 0.045); const l = len3(SM.vx, SM.vy, SM.vz); if (!(l >= 0) || l > 1e4) return; if (l > 45) k *= 45 / l; dirToLocal(M, SM.vx * k, SM.vy * k, SM.vz * k, a3); const f = b.age < 0.3 ? 1 : 0.45; for (let i = 0; i < 3; i++) wv[n * 3 + i] += (a3[i] - wv[n * 3 + i]) * f;
  }
  slamAt(b, s, f, x0, dx, W) { const k = f / (b.mass * G); if ((b.slamT || 0) > W.time || b.wMaxY < 0) return; b.slamT = W.time + 0.5; const M = b.M, x = x0 + (s + .5) * dx + b.com[0]; toWorld(M, x, b.min[1], b.com[2], a3); a3[1] = b.grid(b.gh, a3[0], a3[2]); const e = W.emit('splash', a3, clamp(k * 45 * Math.sqrt(this.hull.beam / 20), 0.15, 2.5)); e.slam = true; e.vessel = this; e.body = b.index; e.force = f; }
  move(b, dt) {
    if (b.asleep || b.pending) return; const lw = b.lw, bw = b.ang, lv = b.lv, bv = b.vel;
    if (b.shake > 2 && (b.solids < 900 || b.solids < 2500 && (b.index || this.broken)) && b.wMaxY < -20 && len3(bw[0], bw[1], bw[2]) * b.radius < 4) { const k = Math.min(0.75, 0.3 + 0.05 * b.shake); for (let i = 0; i < 3; i++) { bw[i] += (lw[i] - bw[i]) * k; bv[i] += (lv[i] - bv[i]) * k; } } // corners taking turns on the ground kick a scrap to and fro from step to step: it takes the mean of the kicks
    else if (b.solids < 900 && (b.index || this.broken)) { // light wreckage afloat: a turn that is taken back in the next step is no rocking in the swell but a quarrel between corners, and half of it is left out
      if (b.shake > 6 && b.solids < 40 && !(b.contactT > 0)) { /* a hundred kilos of rail in the swell: the water's forces are worked out for ships and would throw it about by whole metres a second from step to step. Once it has been shaking for a while, free of any touch, it gets no more than 2 g; a single blow or blast still counts in full */ const u = len3(bw[0] - lw[0], bw[1] - lw[1], bw[2] - lw[2]) * b.radius, q = len3(bv[0] - lv[0], bv[1] - lv[1], bv[2] - lv[2]), top = 20 * dt, turn = 7 * dt; if (u > turn) for (let i = 0; i < 3; i++) bw[i] = lw[i] + (bw[i] - lw[i]) * turn / u; if (q > top) for (let i = 0; i < 3; i++) bv[i] = lv[i] + (bv[i] - lv[i]) * top / q; }
      const K = b.kick, x = bw[0] - lw[0], y = bw[1] - lw[1], z = bw[2] - lw[2]; if (b.shake > 2 && K[0] * x + K[1] * y + K[2] * z < 0) for (let i = 0; i < 3; i++) bw[i] -= (bw[i] - lw[i]) * .6; K[0] = x; K[1] = y; K[2] = z; }
    lv[0] = bv[0]; lv[1] = bv[1]; lv[2] = bv[2]; b.shake += (len3(bw[0] - lw[0], bw[1] - lw[1], bw[2] - lw[2]) * Math.min(b.radius, 40) / dt - b.shake) * Math.min(1, dt * 1.5); lw[0] = bw[0]; lw[1] = bw[1]; lw[2] = bw[2]; const p = b.pos, v = b.vel; for (let i = 0; i < 3; i++) p[i] += v[i] * dt; integrateQuat(b.quat, b.ang, dt); const s = p[0] + p[1] + p[2] + b.quat[0] + b.quat[1] + b.quat[2] + b.quat[3] + b.ang[0] + b.ang[1] + b.ang[2];
    if (!isFinite(s)) { this.world.nanCount++; b.sick = (b.sick || 0) + 1; for (let i = 0; i < 3; i++) { if (!isFinite(b.prevPos[i])) b.prevPos[i] = 0; p[i] = b.prevPos[i]; v[i] = 0; b.ang[i] = 0; } let l = 0; for (let i = 0; i < 4; i++) { const u = b.prevQuat[i]; l += isFinite(u) ? u * u : 9; } for (let i = 0; i < 4; i++) b.quat[i] = l > 0.5 && l < 2 ? b.prevQuat[i] : i === 3 ? 1 : 0; b.wv.fill(0); b.ext.fill(0); b.stP.fill(0); b.stV.fill(0); b.lastSub = 0; b.dirtyMass = true; b.pose(); }
    b.pose(); const still = len3(v[0], v[1], v[2]) < 0.06 && len3(b.ang[0], b.ang[1], b.ang[2]) * b.radius < 0.12 && b.wMaxY < -4; b.rest = still ? b.rest + dt : 0; if (b.rest > 8) b.asleep = true;
    if ((this.tick + b.index) % 60 === 0) { // wreckage that has not gone anywhere for three seconds lies still, whatever its corners do from step to step
      const S = b.spot, M = b.M, r = b.radius, d = Math.max(Math.abs(p[0] - S[0]), Math.abs(p[1] - S[1]), Math.abs(p[2] - S[2]), Math.abs(M[0] - S[3]) * r, Math.abs(M[1] - S[4]) * r, Math.abs(M[5] - S[5]) * r, Math.abs(M[6] - S[6]) * r); S[0] = p[0]; S[1] = p[1]; S[2] = p[2]; S[3] = M[0]; S[4] = M[1]; S[5] = M[5]; S[6] = M[6];
      const under = b.wMaxY < b.gMin - 4, bed = !under && (b.index || this.broken) && !this.globe && b.wMinY < b.gtMax + .5 && b.extN === 0 && !beside(b.pos, b.radius); /* on land or in the shallows: it lies on the ground and even the waves do not stir it */ b.calm = d < 0.04 && (under || bed) && b.selfHit !== 2 ? b.calm + 1 : 0; if (b.calm > (under ? 2 : 4) && (b.index || this.broken)) { b.asleep = true; b.shake = 0; b.lies = under ? null : [this.world.ocean.heightAt(p[0], p[2]), this.world.terrain.heightAt(p[0], p[2]), this.killedTotal]; } }
  }
  // engines, rudder, planing. Returns body-frame force and torque.
  drive(b, dt, vx, vy, vz, wx, wy, wz, pl) {
    const o = drv, bp = this.bp, h = this.hull, M = b.M, P = bp.props || [], c = b.com; o.fill(0); const th = clamp(this.throttle, -1, 1), ru = clamp(this.rudder, -1, 1), vm = bp.maxSpeed || 6; let wetProps = 0;
    for (let i = 0; i < P.length; i++) {
      if (this.cBody[this.propChunk[i]] !== b.index || this.cS[this.propChunk[i]] <= 0) continue; const p = P[i].pos; toWorld(M, p[0], p[1], p[2], a3); const d = b.grid(b.gh, a3[0], a3[2]) - a3[1] + (pl ? 0.35 : 0.5); if (d <= 0) continue; const w = Math.min(1, pl ? d * 3 : d); wetProps += w / P.length;
      const eng = this.power * (this.engineOn ? 1 : 0) * w * th * (th < 0 ? 0.45 : 1); let F = P[i].maxThrust * eng; if (pl) F *= 1.7 - 0.7 * clamp(vx / vm, 0, 1.2); o[0] += F; o[5] -= (p[1] - c[1]) * F * (pl ? 0.5 : 1); o[4] += (p[2] - c[2]) * F;
    }
    if (!pl) { const q = this.rudderChunk; if (q >= 0 && this.cBody[q] === b.index && this.cS[q] > 0) { const L = h.L, u = vx + (th > 0 ? 0.25 * vm * th * wetProps * this.power : 0), target = -ru * vx / (0.8 * L), k = 3.2 * Math.abs(u) / L; o[4] += (b.I[1] + b.effI[1]) * k * (target - wy); if (Math.abs(ru) > 0.01) o[0] -= 0.25 * Math.abs(ru) * (this.thrustMax / (vm * vm)) * vx * Math.abs(vx); } return o; }
    // planing hull: dynamic lift grows with speed squared and immersion, so she climbs out, rides on the after body and leaves crests
    const m = b.mass, g = G, np = this.pp.length / 3; this.pd = this.pd || new Float64Array(np); let wet = 0; const u = Math.max(0, vx), q = Math.min(1.4, u * u / (0.62 * vm * vm)), kl = 1.0 * m * g / (np * 0.11), cl = 0.62 * m * Math.sqrt(g / 0.11) / np;
    for (let i = 0; i < np; i++) {
      const x = this.pp[i * 3], y = this.pp[i * 3 + 1], z = this.pp[i * 3 + 2]; toWorld(M, x, y, z, a3); const d = b.grid(b.gh, a3[0], a3[2]) - a3[1], pd = this.pd[i]; this.pd[i] = d; if (d <= 0) continue; wet += 1 / np; const dd = clamp((d - pd) / dt, -8, 8);
      let F = q * (kl * Math.min(d, 0.45) + cl * dd * Math.min(1, d / 0.08)); F = clamp(F, 0, m * g * 0.9); o[1] += F; o[5] += (x - c[0]) * F; o[3] -= (z - c[2]) * F;
    }
    this.wetted = wet; if (wet > 0) {
      const w = Math.min(1, wet * 2), roll = -M[9], pitch = M[1], yawT = -ru * clamp(u / 6, 0, 1) * (1.0 - 0.45 * clamp(u / vm, 0, 1)) - (vx < -0.5 ? -ru * 0.4 : 0), I = b.I;
      o[4] += I[1] * 4.5 * w * (yawT - wy); const lean = clamp(-wy * u / g * 0.85, -0.6, 0.6) * clamp(u / 8, 0, 1), s = clamp(u / 8, 0, 1); o[3] += I[0] * s * w * (48 * (lean - roll) - 11 * wx); o[5] += I[2] * s * w * (5 * (0.075 + 0.035 * Math.max(0, th) - pitch) - 3.4 * wz);
      o[2] -= m * vz * (0.4 + 2.4 * s) * w; o[0] -= (this.thrustMax || m * 3) * (vx * Math.abs(vx) / (vm * vm) + 0.32 * (vx / vm) * Math.exp(-((u - 6) ** 2) / 12)) * (0.4 + 0.6 * w) + m * 0.05 * vx * (th === 0 ? 3 : 0) + 0.07 * m * g * Math.abs(ru) * s * Math.sign(vx);
    } else { o[3] += b.I[0] * (3 * M[9] - 1.5 * wx); o[5] += b.I[2] * (-1.2 * M[1] - 1.0 * wz); o[4] -= b.I[1] * 0.6 * wy; }
    return o;
  }
}
const drv = new Float64Array(6), SM = { y: 0, nx: 0, ny: 1, nz: 0, vx: 0, vy: 0, vz: 0 };
mixDamage(Vessel); mixGirder(Vessel); mixMooring(Vessel); mixFlood(Vessel); mixTopple(Vessel);
