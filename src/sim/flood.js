// Rooms and flooding, mixed into Vessel.prototype.
//  - A network of openings (vents, holes, cracks, weeping seams) moves water between rooms and the sea, driven by the pressure head on both sides.
//  - Every partly filled room carries a small 2D shallow-water grid in ship axes (r.grid): water enters where the hole is, spreads over the floor, reaches
//    doorways only when it has run there, sloshes with the ship and moves the centre of weight (free surface effect). Steeply tilted or full rooms use a plane.
//  - Sealed rooms keep an air pocket that is compressed (Boyle) and leaks away slowly. Pumps work while there is power. Oil tanks start full and pour out.
// Public: inRoom(lx,ly,lz), waterLevelAt(lx,ly,lz), waterAt(lx,ly,lz,out). Openings: opN, opA, opB (-1 = sea), opKind (0 vent 1 hole 2 crack 3 weeping seam),
// op[6n] = x,y,z,area,halfHeight,flow (m3/s, > 0 into A), opBox[6n] = local extents, opAxis (0 x, 1 y, 2 z), opHead[2n] = heads (world y) in A and B,
// Things standing in rooms (bp.fixtures, filled in by the view or by a test: {kind,x,y,z = middle, yaw, sx,sy,sz, dens = share of water's density}) hold the water up and
// float off when it is deep enough: this.fix[i] = {..., loose, afloat, tx, tz = tilt}; the room grid carries them as a raised floor (g.ob over g.base).
// opPts[18n] / opPn = up to six real hole positions. floodTick counts flooding steps (30 Hz); room.grid.stamp changes when a grid is restarted.
import { RHO, G, clamp, toWorld, hash3 } from './math.js';
import { TUNE } from './tune.js';
import { far } from './props.js';
const b3 = [0, 0, 0], v3 = [0, 0, 0];
export const OIL = 870; const OILR = OIL / RHO, ATM = 10.1, EPS = 0.0015, GRID_MAX = 1100, CELL_BUDGET = 6500, PTS = 6, MAX_SEEP = 140, AIR_LEAK = 0.0009, WEEP = 3.5e-5;
export const VENT = 0, HOLE = 1, CRACK = 2, SEAM = 3;
let FX = new Float32Array(2048), FZ = new Float32Array(2048), OUT = new Float32Array(2048);
const LO = new Int32Array(GRID_MAX + 2), HI = new Int32Array(GRID_MAX + 2), F0 = new Int32Array(GRID_MAX + 2), F1 = new Int32Array(GRID_MAX + 2); // per row of a grid: first and last wet cell, first and last face that water can pass

// ---------------------------------------------------------------- static data per blueprint
const cache = new WeakMap();
let POOL = 0, SPEED = 0;
/** One small step of a room's water over arrays and numbers alone; what does not fit under the ceiling goes to POOL, the highest speed to SPEED. */
function gridFlow(nx, nz, b, cap, por, h, u, w, d, dd, vmax, gx, gy, gz) {
  let pool = 0, sp = 0; // most of a floor is dry most of the time: only the wet stretch of every row is worked out, everything outside it stays still
  for (let k = 0, r = 0; k < nz; k++, r += nx) { let a = nx, z = -1; for (let i = 0; i < nx; i++) if (h[r + i] >= EPS) { a = i; break; } if (a < nx) { z = nx - 1; while (h[r + z] < EPS) z--; } LO[k] = a; HI[k] = z; } LO[nz] = nx; HI[nz] = -1;
  for (let k = 0; k < nz; k++) { let a = LO[k] < nx ? LO[k] - 1 : nx; if (LO[k + 1] < a) a = LO[k + 1]; F0[k] = a < 0 ? 0 : a; F1[k] = HI[k] > HI[k + 1] ? HI[k] : HI[k + 1]; }
  for (let k = 0; k < nz; k++) { const r = k * nx, i0 = F0[k], i1 = F1[k]; for (let c = r, e = r + i0; c < e; c++) u[c] = w[c] = FX[c] = FZ[c] = 0; for (let i = i0, c = r + i0; i <= i1; i++, c++) { // face velocities: u[c] between c and its +x neighbour, w[c] between c and its +z neighbour
    if (!cap[c]) { u[c] = w[c] = FX[c] = FZ[c] = 0; continue; } const hc = h[c], bc = b[c], e = bc + hc; let fx = 0, fz = 0;
    if (i < nx - 1 && cap[c + 1]) {
      const o = c + 1, ho = h[o]; if (hc < EPS && ho < EPS) u[c] = 0; else {
        let v = u[c]; const l = i > 0 ? u[c - 1] : 0, q = u[o], W = k > 0 ? (w[c] + w[o] + w[c - nx] + w[o - nx]) * .25 : (w[c] + w[o]) * .5, s = W > 0 ? (k > 0 ? u[c - nx] : v) : (k < nz - 1 ? u[c + nx] : v);
        v -= dd * ((v > 0 ? v * (v - l) : v * (q - v)) + Math.abs(W) * (v - s)); v += d * gx - dd * gy * (b[o] + ho - e);
        const up = v > 0, hu = up ? hc : ho; let H = up ? e - b[o] : b[o] + ho - bc; if (H > hu) H = hu;
        if (hu < EPS || H <= 0) v = 0; else { v /= 1 + d * (0.14 + 0.013 * Math.abs(v) / (hu + 0.012)); v = v > vmax ? vmax : v < -vmax ? -vmax : v; fx = v * H * (por[c] < por[o] ? por[c] : por[o]); } u[c] = v;
      }
    } else u[c] = 0;
    if (k < nz - 1 && cap[c + nx]) {
      const o = c + nx, ho = h[o]; if (hc < EPS && ho < EPS) w[c] = 0; else {
        let v = w[c]; const l = k > 0 ? w[c - nx] : 0, q = w[o], W = i > 0 ? (u[c] + u[o] + u[c - 1] + u[o - 1]) * .25 : (u[c] + u[o]) * .5, s = W > 0 ? (i > 0 ? w[c - 1] : v) : (i < nx - 1 ? w[c + 1] : v);
        v -= dd * ((v > 0 ? v * (v - l) : v * (q - v)) + Math.abs(W) * (v - s)); v += d * gz - dd * gy * (b[o] + ho - e);
        const up = v > 0, hu = up ? hc : ho; let H = up ? e - b[o] : b[o] + ho - bc; if (H > hu) H = hu;
        if (hu < EPS || H <= 0) v = 0; else { v /= 1 + d * (0.14 + 0.013 * Math.abs(v) / (hu + 0.012)); v = v > vmax ? vmax : v < -vmax ? -vmax : v; fz = v * H * (por[c] < por[o] ? por[c] : por[o]); } w[c] = v;
      }
    } else w[c] = 0;
    FX[c] = fx; FZ[c] = fz; } for (let c = r + (i1 < i0 ? i0 : i1 + 1), e = r + nx; c < e; c++) u[c] = w[c] = FX[c] = FZ[c] = 0;
  }
  for (let k = 0; k < nz; k++) for (let i = LO[k], z = HI[k], c = k * nx + i; i <= z; i++, c++) { // no cell gives more than it has
    let o = 0; if (cap[c]) { o = (FX[c] > 0 ? FX[c] : 0) + (FZ[c] > 0 ? FZ[c] : 0); if (i > 0 && FX[c - 1] < 0) o -= FX[c - 1]; if (k > 0 && FZ[c - nx] < 0) o -= FZ[c - nx]; o *= dd; const v = h[c] * por[c]; o = o > v ? v / o : 1; } OUT[c] = o;
  }
  for (let k = 0; k < nz; k++) { let i0 = F0[k], i1 = F1[k] >= i0 ? F1[k] + 1 : -1; if (k > 0 && F1[k - 1] >= F0[k - 1]) { if (F0[k - 1] < i0) i0 = F0[k - 1]; if (F1[k - 1] > i1) i1 = F1[k - 1]; } if (i1 >= nx) i1 = nx - 1; for (let i = i0, c = k * nx + i0; i <= i1; i++, c++) {
    if (!cap[c]) continue; let f = 0, q = FX[c]; if (q) f -= q * OUT[q > 0 ? c : c + 1]; q = FZ[c]; if (q) f -= q * OUT[q > 0 ? c : c + nx]; if (i > 0 && (q = FX[c - 1])) f += q * OUT[q > 0 ? c - 1 : c]; if (k > 0 && (q = FZ[c - nx])) f += q * OUT[q > 0 ? c - nx : c];
    let H = h[c] + f * dd / por[c]; if (H > cap[c]) { pool += (H - cap[c]) * por[c]; H = cap[c]; } h[c] = H > 0 ? H : 0; const s = Math.abs(u[c]) + Math.abs(w[c]); if (s > sp) sp = s;
  } }
  POOL = pool; SPEED = sp;
}
function geoOf(bp) { let g = cache.get(bp); if (!g) cache.set(bp, g = { grids: [], seams: null, at: 0, map: new Map() }); return g; }
export function columns(bp, r) { // floor height, clear height and open fraction of every column of a room
  const G0 = geoOf(bp); if (G0.grids[r] !== undefined) return G0.grids[r];
  const R = bp.rooms[r], { nx, ny, cell: c, origin: O, room } = bp, wx = R.max[0] - R.min[0] + 1, wz = R.max[2] - R.min[2] + 1; let f = 1; while (Math.ceil(wx / f) * Math.ceil(wz / f) > GRID_MAX) f++;
  const mx = Math.ceil(wx / f), mz = Math.ceil(wz / f), n = mx * mz, b = new Float32Array(n), cap = new Float32Array(n), por = new Float32Array(n), vox = new Int32Array(n).fill(-1); let vol = 0, open = 0;
  for (let q = 0; q < mz; q++) for (let p = 0; p < mx; p++) {
    let lo = 1e9, hi = -1, cnt = 0, any = -1;
    for (let k = R.min[2] + q * f; k < Math.min(R.max[2] + 1, R.min[2] + (q + 1) * f); k++) for (let i = R.min[0] + p * f; i < Math.min(R.max[0] + 1, R.min[0] + (p + 1) * f); i++) for (let j = R.min[1]; j <= R.max[1]; j++) { const v = i + nx * (j + ny * k); if (room[v] !== r) continue; cnt++; if (j < lo) lo = j; if (j > hi) hi = j; any = v; }
    if (!cnt) continue; const e = p + mx * q; b[e] = O[1] + lo * c; cap[e] = (hi - lo + 1) * c; por[e] = clamp(cnt / (f * f * (hi - lo + 1)), 0.08, 1); vox[e] = any; open++; vol += por[e] * cap[e] * f * f * c * c;
  }
  return G0.grids[r] = open < 4 ? null : { f, dx: f * c, nx: mx, nz: mz, x0: O[0] + R.min[0] * c, z0: O[2] + R.min[2] * c, b, cap, por, vox, vol, n };
}

export function wallsOf(bp, r) { // the plates round a room, one entry per face
  const G0 = geoOf(bp), L = G0.walls ||= []; if (L[r]) return L[r]; const R = bp.rooms[r], { nx, ny, nz, mat, room } = bp, nxy = nx * ny, out = [];
  for (let k = R.min[2]; k <= R.max[2]; k++) for (let j = R.min[1]; j <= R.max[1]; j++) for (let i = R.min[0], v = i + nx * (j + ny * k); i <= R.max[0]; i++, v++) { if (room[v] !== r) continue; if (i > 0 && mat[v - 1]) out.push(v - 1); if (i < nx - 1 && mat[v + 1]) out.push(v + 1); if (j > 0 && mat[v - nx]) out.push(v - nx); if (j < ny - 1 && mat[v + nx]) out.push(v + nx); if (k > 0 && mat[v - nxy]) out.push(v - nxy); if (k < nz - 1 && mat[v + nxy]) out.push(v + nxy); }
  return L[r] = Int32Array.from(out);
}

class Flood {
  // ---------------------------------------------------------------- rooms
  roomGeometry(r) { // capacity, dry centroid and station range from the chunks that still belong to the room's body
    if (this.opN === 0 && r.index === 0) this.floodReset();
    const h = this.hull, i = r.index; let V = 0, x = 0, y = 0, z = 0, s0 = 1e9, s1 = 0;
    for (let n = h.start[i]; n < h.start[i + 1]; n++) { const q = h.order[n]; if (this.cBody[q] !== r.body) continue; const w = this.cV[q]; V += w; x += w * h.cx[q]; y += w * h.cy[q]; z += w * h.cz[q]; if (h.st[q] < s0) s0 = h.st[q]; if (h.st[q] > s1) s1 = h.st[q]; }
    r.capacity = Math.max(V * h.permOf[i], 1e-3); if (V > 0) { r.px = x / V; r.py = y / V; r.pz = z / V; } r.cx = r.px; r.cy = r.py; r.cz = r.pz; r.s0 = Math.min(s0, s1); r.s1 = s1; r.grid = null;
    if (this.opN === 0 || r.oil === undefined) { r.content = this.bp.rooms[i].content || 'water'; r.oil = r.oil0 = r.content === 'oil' ? r.capacity * 0.98 : 0; r.tare = r.oil0; /* the oil that the weight of the body counts already */ r.air = r.capacity; r.airHead = 0; r.massDelta = 0; r.wetTop = -1e3; }
  }
  overflow(r) { // a tank that is torn open or crushed cannot hold what it held: the oil that no longer fits is in the sea, not in the ship
    if (r.oil > 0) { const x = r.volume + r.oil - r.capacity; if (x > 0) { const o = Math.min(r.oil, x); r.oil -= o; this.lostOil(o, r); } } r.massDelta = RHO * r.volume - OIL * (r.tare - r.oil);
  }
  lostOil(v, r) { // a burst tank: its oil is set free over some seconds, where the tank is
    if (!(v > 0)) return; const L = this.bank; let e = null; for (const q of L) if (q.r === r.index) e = q; if (!e && L.length > 11) e = L[0]; if (!e) L.push(e = { r: r.index, b: this.bodies[r.body], v: 0, q: 0, x: r.px, y: r.py, z: r.pz }); e.v += v; e.q = Math.max(e.q, e.v / 9);
  }
  floodReset() {
    this.bank = []; this.rising = []; this.leaks = new Map(); this.outOil = 0; this.wallAt = 1e9; this.wallNow = 0; this.wallT = 0; this.wallK = 0; for (const r of this.rooms) { r.gone = false; r.walls = 1; }
    this.fix = this.fixBy = null; this.gridsDue = 0; this.seaVents = null; this.opKind = []; this.opAxis = []; this.opBox = new Float64Array(64 * 6); this.opHead = new Float64Array(64 * 2); this.opPts = new Float32Array(64 * PTS * 3); this.opPn = []; this.opCells = [];
    this.seepIdx = []; this.seepMap = new Map(); this.seepHits = new Map(); this.seep = { at: 0, stage: 0, version: -1, run: -1 }; this.seamsOn = false; this.gridAt = 0; this.floodTick = 0;
    this.spillT = 0; this.floodFlow = 0; this.wetRooms = 0; this.pumped = 0;
  }
  // plane surface for the current volume: safeguarded Newton from the previous level; also the centroid of the water
  roomLevel(r, M) {
    const h = this.hull, { cx, cy, cz, ex, ey, ez, order } = h, V = this.cV, body = r.body, perm = h.permOf[r.index], e = h.start[r.index + 1], s = h.start[r.index], liq = r.volume + (r.oil || 0);
    const m1 = M[1], m5 = M[5], m9 = M[9], A1 = Math.abs(m1), A5 = Math.abs(m5), A9 = Math.abs(m9), C0 = m1 * r.cx + m5 * r.cy + m9 * r.cz + M[13]; let lo = 1e9, hi = -1e9;
    if (r.fullH > 0 && (this.floodTick + r.index & 3) && r.fullC === r.capacity && liq >= r.capacity * 0.998) { r.full = true; r.level = r.top = C0 + r.fullH; return; } r.fullH = 0; // a room that is full to the top goes up and down with the ship: its highest corner is looked for every fourth time
    for (let n = s; n < e; n++) { const q = order[n]; if (this.cBody[q] !== body || V[q] <= 0) continue; const y = m1 * cx[q] + m5 * cy[q] + m9 * cz[q] + M[13], H = A1 * ex[q] + A5 * ey[q] + A9 * ez[q]; if (y - H < lo) lo = y - H; if (y + H > hi) hi = y + H; }
    if (hi < lo) { r.level = -1e3; r.top = 0; return; }
    r.top = hi; const target = liq / perm; r.full = liq >= r.capacity * 0.998;
    if (r.full) { r.level = hi; r.px = r.cx; r.py = r.cy; r.pz = r.cz; r.area = r.capacity / Math.max(hi - lo, 0.2); r.fullH = hi - C0; r.fullC = r.capacity; return; }
    let L = r.level; if (!(L > lo && L < hi)) L = lo + (hi - lo) * target * perm / r.capacity; let a = lo, b = hi, vol = 0, ar = 0, x = 0, y = 0, z = 0;
    for (let it = 0; it < 4; it++) {
      vol = ar = x = y = z = 0;
      for (let n = s; n < e; n++) {
        const q = order[n]; if (this.cBody[q] !== body || V[q] <= 0) continue; const Y = m1 * cx[q] + m5 * cy[q] + m9 * cz[q] + M[13], H = A1 * ex[q] + A5 * ey[q] + A9 * ez[q], f = (L - Y + H) / (2 * H);
        if (f <= 0) continue; if (f >= 1) { const w = V[q]; vol += w; x += w * cx[q]; y += w * cy[q]; z += w * cz[q]; } else { const w = V[q] * f, d = (1 - f) * H; vol += w; ar += V[q] / (2 * H); x += w * (cx[q] - d * m1); y += w * (cy[q] - d * m5); z += w * (cz[q] - d * m9); }
      }
      const er = vol - target; if (Math.abs(er) < 0.002 * (target + 0.02)) break; if (er > 0) b = L; else a = L;
      let L2 = ar > 0 ? L - er / ar : (a + b) / 2; if (!(L2 > a && L2 < b)) L2 = (a + b) / 2; L = L2;
    }
    r.level = L; r.area = Math.max(ar * perm, r.capacity / Math.max(hi - lo, 0.2) * 0.05, 1e-3); if (vol > 0) { r.px = x / vol; r.py = y / vol; r.pz = z / vol; }
  }

  // ---------------------------------------------------------------- water grid of one room
  gridOn(r, M, plane) { // create or switch on; `plane`: start from the plane level, else empty
    let g = r.grid;
    if (!g) {
      const s = columns(this.bp, r.index); if (!s) return null; const cap = new Float32Array(s.cap), C = this.hull.chunkOf; let vol = 0;
      for (let c = 0; c < s.n; c++) { if (!cap[c]) continue; const q = C[s.vox[c]]; if (q >= 0 && this.cBody[q] !== r.body) { cap[c] = 0; continue; } vol += cap[c] * s.por[c]; } if (!vol) return null;
      g = r.grid = { f: s.f, dx: s.dx, nx: s.nx, nz: s.nz, x0: s.x0, z0: s.z0, n: s.n, base: s.b, b: new Float32Array(s.b), ob: new Float32Array(s.n), por: s.por, cap, h: new Float32Array(s.n), u: new Float32Array(s.n), w: new Float32Array(s.n), vol: vol * s.dx * s.dx, k: 1, on: false, debt: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, seen: false, speed: 0, still: 0, gx: 0, gz: 0, hmax: 0, share: 0, open: 1, blocked: false, stamp: 0, rev: 0, pool: 0, moved: 0 };
    }
    let op = 0; for (let c = 0; c < g.n; c++) if (g.cap[c]) op += g.por[c]; g.open = op || 1; g.share = 0; g.h.fill(0); g.u.fill(0); g.w.fill(0); g.on = true; g.seen = false; g.debt = 0; g.still = 0; g.hmax = 0; g.pool = 0; this.obstruct(r, g); g.k = g.vol / r.capacity; g.stamp++; g.ax = g.ay = g.az = 0;
    if (plane) { const { nx, nz, dx, b, cap, h } = g, iy = 1 / Math.max(M[5], 0.2); let m = 0; for (let k = 0, c = 0; k < nz; k++) for (let i = 0; i < nx; i++, c++) { if (!cap[c]) continue; const y = M[1] * (g.x0 + (i + .5) * dx) + M[5] * b[c] + M[9] * (g.z0 + (k + .5) * dx) + M[13]; h[c] = clamp((r.level - y) * iy, 0, cap[c]); if (h[c] > m) m = h[c]; } g.hmax = m; }
    return g;
  }
  fixOf(r) { // what stands in this room
    const L = this.bp.fixtures; if (!L || !L.length) return null;
    if (!this.fix) { this.fixBy = new Map(); this.fix = L.map((f, i) => ({ i, room: f.room, kind: f.kind, x: f.x, y: f.y, z: f.z, yaw: f.yaw || 0, sx: f.sx, sy: f.sy, sz: f.sz, dens: f.dens || 0.4, floor: f.y - f.sy / 2, rad: Math.sqrt(f.sx * f.sz) * 0.54, vx: 0, vy: 0, vz: 0, va: 0, tx: 0, tz: 0, loose: false, afloat: false })); for (const f of this.fix) { let l = this.fixBy.get(f.room); if (!l) this.fixBy.set(f.room, l = []); l.push(f); } }
    return this.fixBy.get(r.index) || null;
  }
  fixCells(g, f, fn) { // grid cells under the footprint (at least the one below its middle)
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw), R = (f.sx + f.sz) / 2 + g.dx, i0 = clamp(Math.floor((f.x - R - g.x0) / g.dx), 0, g.nx - 1), i1 = clamp(Math.floor((f.x + R - g.x0) / g.dx), 0, g.nx - 1), k0 = clamp(Math.floor((f.z - R - g.z0) / g.dx), 0, g.nz - 1), k1 = clamp(Math.floor((f.z + R - g.z0) / g.dx), 0, g.nz - 1), mid = this.gridCell(g, f.x, f.z);
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const q = i + g.nx * k; if (!g.cap[q]) continue; const X = g.x0 + (i + .5) * g.dx - f.x, Z = g.z0 + (k + .5) * g.dx - f.z; if (q === mid || (Math.abs(c * X - s * Z) < f.sx / 2 + 0.08 && Math.abs(s * X + c * Z) < f.sz / 2 + 0.08)) fn(q); }
  }
  obstruct(r, g) { // boxes that stand still are a raised floor: water piles up against them and runs round
    const L = this.fixOf(r), { n, b, base, ob, cap, por, dx } = g; let any = false; for (let c = 0; c < n; c++) if (ob[c]) { cap[c] += ob[c]; b[c] = base[c]; g.vol += ob[c] * por[c] * dx * dx; ob[c] = 0; } if (!L) return;
    for (const f of L) if (!f.loose && f.rad > 0.42) this.fixCells(g, f, c => { const t = Math.min(f.sy, cap[c] + ob[c] - 0.3); if (t > ob[c]) { cap[c] -= t - ob[c]; g.vol -= (t - ob[c]) * por[c] * dx * dx; ob[c] = t; b[c] = base[c] + t; any = true; } }); g.blocked = any;
  }
  stepFix(r, g, M, dt) { // light things lift off, drift, bump and settle
    const L = this.fixOf(r); if (!L) return; const { nx, nz, dx, base, b, h, u, w, ob } = g, ty = Math.max(M[5], 0.3), sx = -M[1] / ty, sz = -M[9] / ty; let freed = false;
    for (const f of L) {
      let e = 0, k = 0, U = 0, Z = 0; const R = f.loose ? 0 : f.rad + dx * 0.75; for (let q = 0; q < (f.loose ? 1 : 4); q++) { const c = this.gridCell(g, f.x + (q === 0 ? R : q === 1 ? -R : 0), f.z + (q === 2 ? R : q === 3 ? -R : 0)); if (!g.cap[c] || ob[c] || h[c] < 0.004) continue; e += b[c] + h[c]; U += u[c]; Z += w[c]; k++; }
      const top = f.floor + 1e-3, d = k ? e / k - f.floor : 0, floats = f.dens < 1, need = f.dens * f.sy; if (k) { U /= k; Z /= k; }
      if (!f.loose) { const sp = Math.hypot(U, Z); if ((floats && d > need * 1.04) || 550 * Math.min(d, f.sy) * f.sz * sp * sp > 0.45 * 9.81 * RHO * f.sx * f.sz * Math.max(0, need - Math.min(d, f.sy))) { f.loose = true; if (f.rad > 0.42) freed = true; } else continue; }
      f.afloat = floats && d > need; const buoy = Math.min(1, Math.min(d, f.sy) / need), a = f.afloat ? 2.4 : d > 0.02 ? 1.4 * buoy : 0; f.vx += (U - f.vx) * Math.min(1, a * dt); f.vz += (Z - f.vz) * Math.min(1, a * dt);
      if (!f.afloat) { const mu = 0.4 * 9.81 * (1 - buoy) * dt; f.vx += sx * 9.81 * dt; f.vz += sz * 9.81 * dt; const q = Math.hypot(f.vx, f.vz), m = Math.max(0, q - mu); if (q > 1e-6) { f.vx *= m / q; f.vz *= m / q; } f.va *= Math.max(0, 1 - dt * 6 * (1 - buoy) - dt); }
      const wall = (x, z) => { const i = Math.floor((x - g.x0) / dx), j = Math.floor((z - g.z0) / dx); return i < 0 || j < 0 || i >= nx || j >= nz || !g.cap[i + nx * j] || (ob[i + nx * j] > 0 && f.floor + ob[i + nx * j] > f.y - f.sy * 0.4) || base[i + nx * j] > f.y - f.sy * 0.3; };
      let X = f.x + f.vx * dt; if (wall(X + Math.sign(f.vx) * f.rad, f.z)) { f.va += f.vz * 0.3 * Math.sign(f.vx); f.vx *= -0.3; X = f.x; } let Q = f.z + f.vz * dt; if (wall(X, Q + Math.sign(f.vz) * f.rad)) { f.va -= f.vx * 0.3 * Math.sign(f.vz); f.vz *= -0.3; Q = f.z; } f.x = X; f.z = Q;
      for (const o of L) { if (o === f || Math.abs(o.y - f.y) > (o.sy + f.sy) * 0.45) continue; const px = f.x - o.x, pz = f.z - o.z, m = f.rad + o.rad, D = px * px + pz * pz; if (D >= m * m || D < 1e-6) continue; const l = Math.sqrt(D), n0 = px / l, n1 = pz / l, v = (f.vx - o.vx) * n0 + (f.vz - o.vz) * n1, share = o.loose ? 0.5 : 1, push = Math.min(m - l, 0.6 * dt) * share; f.x += n0 * push; f.z += n1 * push; if (o.loose) { o.x -= n0 * push; o.z -= n1 * push; } if (v < 0) { f.vx -= n0 * v * 1.25 * share; f.vz -= n1 * v * 1.25 * share; if (o.loose) { o.vx += n0 * v * 0.6; o.vz += n1 * v * 0.6; } f.va += (n0 * f.vz - n1 * f.vx) * 0.4; } }
      if (f.afloat) f.va += (((g.u[this.gridCell(g, f.x, f.z + dx)] - g.u[this.gridCell(g, f.x, f.z - dx)]) - (g.w[this.gridCell(g, f.x + dx, f.z)] - g.w[this.gridCell(g, f.x - dx, f.z)])) * 0.25 - f.va) * Math.min(1, dt * 1.2); f.va = clamp(f.va, -3, 3); f.yaw += f.va * dt;
      const c = this.gridCell(g, f.x, f.z), ceil = base[c] + g.cap[c] + ob[c] - f.sy / 2, goal = Math.min(ceil, Math.max(top + f.sy / 2, floats ? f.floor + d - need + f.sy / 2 : 0)); f.vy += ((goal - f.y) * 60 - f.vy * 7) * dt; f.y += f.vy * dt; if (f.y < top + f.sy / 2) { f.y = top + f.sy / 2; if (f.vy < 0) f.vy = 0; } if (f.y > ceil) { f.y = ceil; f.vy = 0; }
      const eta = q => b[q] + h[q], c0 = this.gridCell(g, f.x - dx, f.z), c1 = this.gridCell(g, f.x + dx, f.z), c2 = this.gridCell(g, f.x, f.z - dx), c3 = this.gridCell(g, f.x, f.z + dx), t = f.afloat && !ob[c0] && !ob[c1] && !ob[c2] && !ob[c3] ? 1 : 0, gx = t * clamp((eta(c1) - eta(c0)) / (2 * dx) + (f.vx - U) * 0.12, -0.5, 0.5), gz = t * clamp((eta(c3) - eta(c2)) / (2 * dx) + (f.vz - Z) * 0.12, -0.5, 0.5), q = Math.min(1, dt * 4); f.tx += (gx - f.tx) * q; f.tz += (gz - f.tz) * q;
    }
    if (freed) { this.obstruct(r, g); g.k = g.vol / r.capacity; g.still = 0; }
  }
  rideFix(r, M, dt) { // no grid (nearly full or steeply tilted): they hang at the plane surface
    const L = this.fixOf(r); if (!L || r.level < -900) return; const R = this.bp.rooms[r.index], c = this.bp.cell, y1 = this.bp.origin[1] + (R.max[1] + 1) * c; for (const f of L) { if (f.dens >= 1) continue; const e = (r.level - M[13] - M[1] * f.x - M[9] * f.z) / (Math.abs(M[5]) > 0.2 ? M[5] : 0.2), need = f.dens * f.sy; if (!f.loose && e - f.floor < need) continue; f.loose = true; f.afloat = e - f.floor > need; const goal = clamp(e - need + f.sy / 2, f.floor + f.sy / 2, y1 - f.sy / 2); f.y += (goal - f.y) * Math.min(1, dt * 3); f.vx = f.vz = f.vy = 0; }
  }
  gridStep(r, g, M, dt, body) {
    const { nx, nz, dx, b, cap, por, h, u, w, n } = g; if (n > OUT.length) { FX = new Float32Array(n * 2); FZ = new Float32Array(n * 2); OUT = new Float32Array(n * 2); }
    // gravity felt by the water, in ship axes: tilt plus the acceleration of the room
    toWorld(M, r.cx, r.cy, r.cz, b3); body.velAt(b3[0], b3[1], b3[2], v3);
    if (g.seen) { const i = 1 / dt, f = 0.4; g.ax += (clamp((v3[0] - g.vx) * i, -4, 4) - g.ax) * f; g.ay += (clamp((v3[1] - g.vy) * i, -4, 4) - g.ay) * f; g.az += (clamp((v3[2] - g.vz) * i, -4, 4) - g.az) * f; } g.seen = true; g.vx = v3[0]; g.vy = v3[1]; g.vz = v3[2];
    const ax = g.ax, ay = g.ay + G, az = g.az, gx = -(M[0] * ax + M[1] * ay + M[2] * az), gy = Math.max(1, M[4] * ax + M[5] * ay + M[6] * az), gz = -(M[8] * ax + M[9] * ay + M[10] * az);
    if (g.still > 1 && g.pool === 0 && Math.abs(gx - g.gx) + Math.abs(gz - g.gz) < 0.004) return; g.gx = gx; g.gz = gz;
    if (g.pool > 0) { this.gridSpread(g, g.pool); g.pool = 0; }
    const ns = Math.min(4, Math.ceil(dt * (Math.sqrt(gy * g.hmax) + g.speed * 0.6) / (0.62 * dx)) || 1), d = dt / ns, dd = d / dx, vmax = 0.7 * dx / d; let sp = 0;
    for (let it = 0; it < ns; it++) {
      gridFlow(nx, nz, b, cap, por, h, u, w, d, dd, vmax, gx, gy, gz); const pool = POOL; sp = SPEED;
      if (pool > 0) this.gridSpread(g, pool);
    }
    g.speed = sp; g.still = sp < 0.012 ? g.still + dt : 0;
  }
  gridSpread(g, pool) { // water squeezed against the ceiling goes where there is still room, wet cells first
    const { n, cap, h, por } = g;
    for (let it = 0; it < 2 && pool > 1e-7; it++) { let room = 0; for (let c = 0; c < n; c++) if (it || h[c] > EPS) room += (cap[c] - h[c]) * por[c]; if (room <= 1e-7) continue; const f = Math.min(1, pool / room); for (let c = 0; c < n; c++) if (it || h[c] > EPS) h[c] += (cap[c] - h[c]) * f; pool -= f * room; }
  }
  gridSync(r, g, M) { // the room volume is the truth: rescale the grid, then centroid, mean level, depth
    const { nx, nz, n, dx, b, cap, h, por } = g, A = dx * dx, liq = (r.volume + r.oil) * g.k; let S = 0, s = 1; for (let c = 0; c < n; c++) S += h[c] * por[c]; S *= A;
    if (S > 1e-9) { s = liq / S; if (s > 1.0002 && liq > g.vol * 0.4) { this.gridSpread(g, (liq - S) / A); s = 1; } } else if (liq > 1e-6) this.gridSpread(g, liq / A);
    let W = 0, x = 0, y = 0, z = 0, a = 0, l = 0, m = 0; g.rev++;
    for (let k = 0, c = 0; k < nz; k++) for (let i = 0; i < nx; i++, c++) { let H = h[c]; if (H <= 0) continue; if (s !== 1) { H *= s; if (H > cap[c]) H = cap[c]; h[c] = H; } if (H > m) m = H; const p = por[c], q = H * p; W += q; x += q * i; z += q * k; y += q * (b[c] + H * .5); if (H > 0.02) { a += p; l += p * (M[1] * i * dx + M[5] * (b[c] + H) + M[9] * k * dx); } }
    g.hmax = m; g.share = a / g.open; if (W > 0) { r.px = g.x0 + (x / W + .5) * dx; r.py = y / W; r.pz = g.z0 + (z / W + .5) * dx; }
    r.level = a > 0 ? l / a + M[1] * (g.x0 + .5 * dx) + M[9] * (g.z0 + .5 * dx) + M[13] : M[1] * r.px + M[5] * r.py + M[9] * r.pz + M[13]; r.area = Math.max(a * A / g.k, 0.5 * A);
    const R = this.bp.rooms[r.index]; r.top = Math.max(r.level + 0.02, M[1] * r.cx + M[5] * (this.bp.origin[1] + (R.max[1] + 1) * this.bp.cell) + M[9] * r.cz + M[13]);
  }

  // ---------------------------------------------------------------- openings
  addVent(w) {
    const R = this.bp.rooms, O = this.bp.origin, c = this.bp.cell, mid = i => [0, 1, 2].map(k => O[k] + (R[i].min[k] + R[i].max[k] + 1) / 2 * c); let a = w.a, b = w.b; if (a < 0) { a = w.b; b = w.a; } if (a < 0) return;
    const p = mid(a); if (b >= 0) for (const k of [0, 2]) { const lo = Math.max(R[a].min[k], R[b].min[k]), hi = Math.min(R[a].max[k], R[b].max[k]); p[k] = O[k] + (lo + hi + 1) / 2 * c; }
    if (w.x !== undefined) { p[0] = w.x; p[2] = w.z || 0; }
    const n = this.pushOpening(a, b, p[0], w.y === undefined ? p[1] : w.y, p[2], w.area * TUNE.vent, 0.2 * c + 0.03, VENT), e = Math.sqrt(w.area) / 2, B = this.opBox, q = n * 6, ax = this.opAxis[n];
    if (ax !== 0) { B[q] -= e; B[q + 1] += e; } if (ax !== 2) { B[q + 4] -= e; B[q + 5] += e; }
  }
  pushOpening(a, b, x, y, z, area, half, kind = HOLE) {
    if (!this.opKind) this.floodReset(); const n = this.opN++, grow = (o, k) => { if ((n + 1) * k <= o.length) return o; const t = new o.constructor(Math.max(o.length * 2, (n + 1) * k)); t.set(o); return t; };
    this.op = grow(this.op, 6); this.opBox = grow(this.opBox, 6); this.opHead = grow(this.opHead, 2); this.opPts = grow(this.opPts, PTS * 3);
    this.opA[n] = a; this.opB[n] = b; const o = this.op, p = n * 6, B = this.opBox, P = this.opPts, q = n * PTS * 3; o[p] = x; o[p + 1] = y; o[p + 2] = z; o[p + 3] = area; o[p + 4] = half; o[p + 5] = 0;
    B[p] = B[p + 1] = x; B[p + 2] = y - half; B[p + 3] = y + half; B[p + 4] = B[p + 5] = z; P[q] = x; P[q + 1] = y; P[q + 2] = z; this.opPn[n] = 1; this.opKind[n] = kind; this.opAxis[n] = this.axisOf(a, b, x, y, z); this.opCells[n] = null; return n;
  }
  axisOf(a, b, x, y, z) { // direction the water passes through
    const bp = this.bp, R = bp.rooms, A = R[a], c = bp.cell, O = bp.origin;
    if (b >= 0) { const B = R[b]; if (A.min[1] > B.max[1] || B.min[1] > A.max[1]) return 1; if (A.min[0] > B.max[0] || B.min[0] > A.max[0]) return 0; return 2; }
    const p = [x, y, z], w = [0, 0, 0], s = this.space, g = p.map((t, e) => Math.floor((t - O[e]) / c)), N = [bp.nx, bp.ny, bp.nz], st = [1, bp.nx, bp.nx * bp.ny]; let best = 1, bd = 1e9;
    for (let t = 0; t < 3; t++) { const lo = O[t] + A.min[t] * c, hi = O[t] + (A.max[t] + 1) * c; w[t] = Math.min(Math.abs(p[t] - lo), Math.abs(hi - p[t])); }
    if (g.every((t, e) => t >= 0 && t < N[e])) { const v = g[0] + st[1] * g[1] + st[2] * g[2]; for (let t = 0; t < 3; t++) for (const e of [-1, 1]) if (g[t] + e >= 0 && g[t] + e < N[t] && s[v + e * st[t]] === a) w[t] -= 1.5 * c; }
    for (const t of [2, 0, 1]) if (w[t] < bd) { bd = w[t]; best = t; } return best;
  }
  openFace(a, b, x, y, z, area, scale = TUNE.leak) { // merge damage faces per room pair and 3 m height band
    if (a < b) { const t = a; a = b; b = t; } const c = this.bp.cell, key = ((a + 1) * 4096 + b + 1) * 128 + clamp(Math.floor(y / 3), 0, 127); let n = this.opMap.get(key); area *= scale;
    if (n === undefined) { n = this.pushOpening(a, b, x, y, z, area, c / 2, HOLE); this.opMap.set(key, n); this.stretch(n, x, y, z, c / 2); if (b < 0) this.breach(a, x, y, z); return; }
    const o = this.op, p = n * 6, t = o[p + 3] + area, f = area / t, lo = Math.min(o[p + 1] - o[p + 4], y - c / 2), hi = Math.max(o[p + 1] + o[p + 4], y + c / 2);
    o[p] += (x - o[p]) * f; o[p + 1] = (lo + hi) / 2; o[p + 2] += (z - o[p + 2]) * f; o[p + 3] = t; o[p + 4] = (hi - lo) / 2; this.stretch(n, x, y, z, c / 2);
    const m = ++this.opPn[n], s = m <= PTS ? m - 1 : (hash3(n, m, 5) * m) | 0; if (s < PTS) { const P = this.opPts, q = (n * PTS + s) * 3; P[q] = x; P[q + 1] = y; P[q + 2] = z; } // a fair sample of the real holes
  }
  stretch(n, x, y, z, e) { const B = this.opBox, p = n * 6; if (x - e < B[p]) B[p] = x - e; if (x + e > B[p + 1]) B[p + 1] = x + e; if (y - e < B[p + 2]) B[p + 2] = y - e; if (y + e > B[p + 3]) B[p + 3] = y + e; if (z - e < B[p + 4]) B[p + 4] = z - e; if (z + e > B[p + 5]) B[p + 5] = z + e; this.opCells[n] = null; }
  breach(r, x, y, z) { // splash and bubbles belong outside the plating: move the event out along the hull normal
    const R = this.rooms[r], b = this.bodies[R.body], M = b.M; toWorld(M, x, y, z, b3); if (b3[1] >= this.world.ocean.heightAt(b3[0], b3[2]) + 0.3) return;
    const ax = this.axisOf(r, -1, x, y, z), sg = (ax === 0 ? x - R.cx : ax === 1 ? y - R.cy : z - R.cz) < 0 ? -1 : 1, d = 1.5 * Math.max(this.bp.cell, 0.4), n = [M[ax * 4] * sg, M[ax * 4 + 1] * sg, M[ax * 4 + 2] * sg]; b3[0] += n[0] * d; b3[1] += n[1] * d; b3[2] += n[2] * d; this.world.emit('breach', b3, 0.6, n);
  }
  cellsOf(n, side, g) { // grid cells in front of an opening on side 0 (A) or 1 (B); cached until the opening or the grid changes
    let L = this.opCells[n]; if (!L) L = this.opCells[n] = [null, null]; const l = L[side]; if (l && l.grid === g) return l.list;
    const B = this.opBox, p = n * 6, { nx, nz, dx, cap } = g, e = 0.55 * dx, area = this.op[p + 3], out = [], at = (v, o, m) => clamp(Math.floor((v - o) / dx), 0, m - 1);
    const i0 = at(B[p] - e, g.x0, nx), i1 = at(B[p + 1] + e, g.x0, nx), k0 = at(B[p + 4] - e, g.z0, nz), k1 = at(B[p + 5] + e, g.z0, nz), st = Math.max(1, Math.floor((i1 - i0 + 1) * (k1 - k0 + 1) / 24));
    let t = 0; for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const c = i + nx * k; if (cap[c] && t++ % st === 0) out.push(c); }
    const want = this.opKind[n] >= CRACK ? 1 : clamp(Math.ceil(area / (dx * dx)), 1, 4);
    if (out.length < want) { const x = (this.op[p] - g.x0) / dx - .5, z = (this.op[p + 2] - g.z0) / dx - .5; while (out.length < want) { let best = 1e18, bc = -1; for (let k = 0, c = 0; k < nz; k++) { const dz = (k - z) ** 2; if (dz >= best) { c += nx; continue; } for (let i = 0; i < nx; i++, c++) { const d = (i - x) ** 2 + dz; if (d < best && cap[c] && !out.includes(c)) { best = d; bc = c; } } } if (bc < 0) break; out.push(bc); } } // the nearest open cells
    L[side] = { grid: g, list: Int32Array.from(out) }; return L[side].list;
  }
  headIn(r, n, side, M) { // world height of the water surface in front of the opening
    if (r.full) return r.press; const g = r.grid; if (!g || !g.on) return r.level; const C = this.cellsOf(n, side, g), { nx, dx, b, h } = g; let s = 0, w = 0;
    for (let e = 0; e < C.length; e++) { const c = C[e]; if (h[c] < 0.004) continue; s += M[1] * (g.x0 + (c % nx + .5) * dx) + M[5] * (b[c] + h[c]) + M[9] * (g.z0 + (((c / nx) | 0) + .5) * dx); w++; } return w ? s / w + M[13] : -1e3;
  }
  pressAt(r, H, y) { // an oil layer on top weighs less than water: equivalent water head at height y
    if (!r.oil || H < -900) return H; return H - (1 - OILR) * Math.max(0, H - Math.max(this.oilLine(r), y));
  }
  oilLine(r) { return r.level - r.oil / Math.max(r.area, 0.5); }
  put(r, n, side, q, vn) { // q m3 (room units) in or out at the opening; vn = speed with which it enters
    const g = r.grid; if (!g || !g.on) return; const C = this.cellsOf(n, side, g), { h, por, cap, u, w, nx } = g; let A = 0; g.still = 0;
    if (q < 0) { for (let e = 0; e < C.length; e++) A += h[C[e]] * por[C[e]]; if (A <= 0) return; const f = Math.max(0, 1 + q * g.k / (A * g.dx * g.dx)); for (let e = 0; e < C.length; e++) h[C[e]] *= f; return; }
    for (let e = 0; e < C.length; e++) A += por[C[e]]; if (!A) return; let dh = q * g.k / (A * g.dx * g.dx); const over = dh - 0.2; if (over > 0) { dh = 0.2; g.pool += over * A; } const ax = this.opAxis[n], dir = ax === 1 || !vn ? 0 : (ax === 0 ? r.cx > this.op[n * 6] : r.cz > this.op[n * 6 + 2]) ? 1 : -1, vel = ax === 0 ? u : w, st = ax === 0 ? 1 : nx; let pool = 0;
    for (let e = 0; e < C.length; e++) { const c = C[e], H = h[c]; if (dir) { const f = dh / (H + dh) * 0.9; vel[c] += (dir * vn - vel[c]) * f; if (c >= st) vel[c - st] += (dir * vn - vel[c - st]) * f * 0.5; } h[c] = H + dh; if (h[c] > cap[c]) { pool += (h[c] - cap[c]) * por[c]; h[c] = cap[c]; } if (h[c] > g.hmax) g.hmax = h[c]; }
    g.pool += pool;
  }
  nearVolume(r, n, side) { const g = r.grid; if (!g || !g.on) return r.volume + r.oil; const C = this.cellsOf(n, side, g); let S = 0; for (let e = 0; e < C.length; e++) S += g.h[C[e]] * g.por[C[e]]; return S * g.dx * g.dx / g.k; }
  nearArea(r, n, side) { const g = r.grid; if (!g || !g.on) return r.area; const C = this.cellsOf(n, side, g); let S = 0; for (let e = 0; e < C.length; e++) S += g.por[C[e]]; return S * g.dx * g.dx / g.k * 4; }

  /** A ship that a very large bomb has torn open from end to end: no single hole matters any more. Every room runs full in some seconds as far as it lies under the sea; no moving surfaces, no jets. */
  gulp(dt) {
    const R = this.rooms, W = this.world; if (!this.gulping) { this.gulping = true; this.soak = 0; this.op.fill(0); this.opN = 0; this.floodFlow = 0; this.wetRooms = 0; for (const r of R) { if (r.grid) r.grid.on = false; if (r.oil > 0) { this.lostOil(r.oil, r); r.volume = Math.min(r.capacity, r.volume + r.oil); /* sea water takes its place */ r.oil = 0; } r.airHead = 0; r.vented = true; r.rate = 0; } }
    for (const b of this.bodies) { b.deep = b.wMaxY < -30; b.nap = false; } const k = Math.min(1, dt * .3), t = this.floodTick++ & 7, soak = RHO * .1 * (this.soak = Math.min(1, this.soak + dt / 40)); // the double bottoms and voids fill more slowly
    for (let i = 0; i < R.length; i++) { const r = R[i], b = this.bodies[r.body], M = b.M, x = M[0] * r.cx + M[4] * r.cy + M[8] * r.cz + M[12], y = M[1] * r.cx + M[5] * r.cy + M[9] * r.cz + M[13], z = M[2] * r.cx + M[6] * r.cy + M[10] * r.cz + M[14], to = b.deep ? 1 : clamp((b.grid(b.gh, x, z) - y) / 5 + .5, 0, 1) * .97; r.volume += (to * r.capacity - r.volume) * (to * r.capacity > r.volume ? k : k * 2); if (!(r.volume >= 0)) r.volume = 0; r.full = r.volume > r.capacity * .998; r.massDelta = RHO * r.volume - OIL * (r.tare - r.oil) + soak * to * r.capacity; if ((i & 7) === t) { if (r.volume > 1e-3) this.roomLevel(r, M); else r.level = -1e3; } }
    this.pour(dt);
  }
  // ---------------------------------------------------------------- one flooding step (30 Hz)
  flood(dt) {
    const W = this.world, rate = W.floodRate, R = this.rooms, A = this.opA, Bk = this.opB, K = this.opKind; if (!R.length || !(dt > 0)) return; if (this.doomed) { this.gulp(dt); return; } this.floodLate(); let wet = 0, flow = 0; this.floodTick++;
    if (!this.killedTotal && !this.seepMap.size) { // sound ship: nothing can flow. Laden tanks only need their level now and then
      let water = false, c = 0; for (let i = 0; i < R.length; i++) { if (R[i].volume > 1e-4 || !(R[i].volume >= 0)) { water = true; break; } } if (!water && this.sunkVents()) water = true;
      if (!water) { for (let i = 0; i < R.length; i++) R[i].massDelta = RHO * R[i].volume - OIL * (R[i].tare - R[i].oil); this.wetRooms = 0; this.floodFlow = 0; if (this.version !== this.seep.version || this.seep.run >= 0) this.scanSeep(); for (let k = 0; k < R.length && c < 1; k++) { const r = R[(this.floodTick + k) % R.length]; if (r.oil > 0) { this.roomLevel(r, this.bodies[r.body].M); r.air = Math.max(r.capacity - r.oil, 0); r.press = r.top; c++; } } return; }
    }
    let deep = true; for (const b of this.bodies) { b.deep = b.wMaxY < -30 || b.wMaxY < -6 && this.broken && far(b.pos, b.radius); b.nap = b.deep && (this.floodTick & 3) !== 0; if (b.alive && !b.deep) deep = false; } if (deep) { if (this.floodTick & 3) return; dt *= 4; } // a wreck far below fills in longer steps, without moving surfaces
    for (let i = 0; i < R.length; i++) {
      const r = R[i]; if (this.bodies[r.body].nap) { if (r.volume > 0) wet++; continue; } if (r.oil > 0 && r.oil + r.volume > r.capacity * 1.001) this.overflow(r); r.sumA = 0; r.sumH = 0; r.vent2 = false; r.rate *= 0.95; if (!(r.volume >= 0)) { r.volume = 0; r.grid = null; } const liq = r.volume + r.oil; if (liq <= 1e-4) { r.level = -1e3; r.full = false; if (r.grid) r.grid.on = false; continue; }
      wet++; const body = this.bodies[r.body], M = body.M, g = r.grid, on = g !== null && g.on; r.full = liq >= r.capacity * 0.998;
      if (liq < (on ? 0.96 : 0.93) * r.capacity && !body.deep && M[5] > (on ? 0.5 : 0.6)) { if (on) continue; const old = r.level > -900 || liq > 0.02 * r.capacity; if (old) this.roomLevel(r, M); const q = this.gridOn(r, M, old); if (q) { this.gridSync(r, q, M); continue; } }
      if (g) g.on = false; this.roomLevel(r, M); if (!body.deep) this.rideFix(r, M, dt);
    }
    this.wetRooms = wet; if (wet && !this.seamsOn) this.findSeams(); if (this.version !== this.seep.version || this.seep.run >= 0) this.scanSeep();
    const o = this.op, HD = this.opHead, n = this.opN, mask = n > 700 ? 7 : 3, turn = this.floodTick & mask, dt1 = dt, dt4 = deep ? dt : dt * 4, dtL = deep ? dt : dt * (mask + 1); // the many tiny leaks take turns
    for (let i = 0, p = 0; i < n; i++, p += 6) {
      const area = o[p + 3]; if (!(area > 0)) { o[p + 5] = 0; continue; } const ra = R[A[i]], bi = Bk[i], rb = bi >= 0 ? R[bi] : null, inside = rb !== null && rb.body === ra.body, leak = K[i] >= CRACK;
      if (this.bodies[ra.body].nap) continue; if (this.bodies[ra.body].deep) dt = dt4; else if (leak) { if ((i & mask) !== turn) { if (!inside && o[p + 5] > 0) flow += o[p + 5]; continue; } dt = dtL; } else dt = dt1; o[p + 5] = 0;
      if (inside && ra.level < -900 && rb.level < -900) { HD[i * 2] = HD[i * 2 + 1] = -1e3; if (!leak) { if (rb.vented) ra.vent2 = true; if (ra.vented) rb.vent2 = true; } continue; }
      const body = this.bodies[ra.body], M = body.M, wy = M[1] * o[p] + M[5] * o[p + 1] + M[9] * o[p + 2] + M[13], half = o[p + 4] * Math.abs(M[5]) + 0.05, lo = wy - half, hi = wy + half;
      const Ha = this.headIn(ra, i, 0, M), Hb = inside ? this.headIn(rb, i, 1, M) : body.grid(body.gh, M[0] * o[p] + M[4] * o[p + 1] + M[8] * o[p + 2] + M[12], M[2] * o[p] + M[6] * o[p + 1] + M[10] * o[p + 2] + M[14]), ea = ra.airHead, eb = inside ? rb.airHead : 0; HD[i * 2] = Ha; HD[i * 2 + 1] = Hb;
      if (!leak) {
        if (inside) { if (Hb > lo) { ra.sumA += area; ra.sumH += area * (Hb + eb); } if (Ha > lo) { rb.sumA += area; rb.sumH += area * (Ha + ea); } if (hi > ra.level && rb.vented && !rb.full) ra.vent2 = true; if (hi > rb.level && ra.vented && !ra.full) rb.vent2 = true; }
        else { if (Hb > lo) { ra.sumA += area; ra.sumH += area * Hb; } if (hi > Hb && hi > ra.level) ra.vent2 = true; if (ra.oil > 0 && Hb > lo) this.exchange(ra, i, dt * rate, area, half, wy, M); }
      }
      const pa = this.pressAt(ra, Ha, wy), pb = inside ? this.pressAt(rb, Hb, wy) : Hb, dh = (pb > lo ? pb : lo) + eb - (pa > lo ? pa : lo) - ea; if (dh < 1e-4 && dh > -1e-4) continue;
      const inA = dh > 0, src = inA ? (inside ? rb : null) : ra, dst = inA ? ra : inside ? rb : null, Hs = inA ? Hb : Ha; if (Hs <= lo || (K[i] === SEAM && src && src.oil0 > 0)) continue; // only air on the high side
      const up = Hs + (src ? src.airHead : 0), ad = inA ? dh : -dh, sub = up >= hi ? 1 : Math.max(0, (up - lo) / (hi - lo)), vn = Math.sqrt(2 * G * ad), da = dst ? this.nearArea(dst, i, inA ? 0 : 1) : 0, sa = src ? this.nearArea(src, i, inA ? 1 : 0) : 0;
      let q = TUNE.cd * area * sub * vn * dt * (this.bp.rooms[A[i]].open && !inside ? 0.5 : this.broken ? rate * TUNE.brokenRate : rate);
      if (dst) {
        const free = dst.capacity - dst.volume - dst.oil; if (q > free) q = free;
        if (!dst.vented) { const m = 0.4 * (free - dst.air / (1 + Math.max(-0.5, (dst.airHead + ad) / ATM))); if (q > m) q = m; if (!leak && hi > (inA ? Ha : Hb)) dst.air -= Math.min(dst.air, 0.35 * TUNE.cd * area * Math.sqrt(2 * G * (half + 0.2)) * dt * rate); } // an air pocket pushes back; it bubbles out where the hole reaches it
      }
      const lim = 0.35 * ad / ((da ? 1 / da : 0) + (sa ? 1 / sa : 0)); if (q > lim && !(dst && dst.full) && !(src && src.full && !this.broken)) q = lim; /* a brim-full room of a wreck empties no faster than its surface can follow: without this several holes threw out nearly all of it in one step and the piece jumped */
      if (src) { const m = 0.5 * Math.min(src.volume + src.oil, this.nearVolume(src, i, inA ? 1 : 0)); if (q > m) q = m; } if (!(q > 0)) continue;
      if (dst && !dst.full && !body.deep && M[5] > 0.6 && dst.level < -900 && !(dst.grid && dst.grid.on)) this.gridOn(dst, M, false);
      if (src) { this.put(src, i, inA ? 1 : 0, -q, 0); this.takeLiquid(src, dst, q, wy, M, p); if (dst && src.oil > 0 && !leak && dst.oil > 0 && this.through(i, dst)) { const k = Math.min(dst.oil, q * 0.7); dst.oil -= k; this.spilled(k, p, M, src); } } else dst.volume += q; if (dst) { dst.rate += q; this.put(dst, i, inA ? 0 : 1, q, Math.min(vn, 7)); }
      o[p + 5] = inA ? q / dt : -q / dt; if (!inside && inA) flow += q / dt;
    }
    dt = dt1; this.floodFlow = flow; this.pour(dt); if (!wet && !flow) return; this.airAndPumps(dt); this.gridsDue = dt;
  }
  floodLate() { const dt = this.gridsDue; if (dt > 0) { this.gridsDue = 0; this.stepGrids(dt); } } // moving the water inside rooms: called by the vessel on the substep between two flood() calls so the work is spread; if nobody calls it, the next flood() does
  sunkVents() { // is any opening to the outside below the sea?
    const L = this.seaVents || (this.seaVents = []); if (L.n !== this.opN) { L.length = 0; L.n = this.opN; for (let i = 0; i < this.opN; i++) if (this.opB[i] < 0) L.push(i); } const o = this.op; for (let k = 0; k < L.length; k++) { const p = L[k] * 6, b = this.bodies[this.rooms[this.opA[L[k]]].body], M = b.M; if (b.grid(b.gh, M[0] * o[p] + M[4] * o[p + 1] + M[8] * o[p + 2] + M[12], M[2] * o[p] + M[6] * o[p + 1] + M[10] * o[p + 2] + M[14]) > M[1] * o[p] + M[5] * o[p + 1] + M[9] * o[p + 2] + M[13] - o[p + 4] - 0.05) return true; } return false;
  }
  takeLiquid(src, dst, q, wy, M, p) { // oil leaves from above the interface, water from below it
    let oil = 0; if (src.oil > 0) { oil = wy > this.oilLine(src) ? Math.min(src.oil, q) : 0; if (q - oil > src.volume) oil = Math.min(src.oil, q - src.volume); } src.oil -= oil; src.volume = Math.max(0, src.volume - (q - oil)); if (dst) { dst.oil += oil; dst.volume += q - oil; } else if (oil > 0) this.spilled(oil, p, M);
  }
  exchange(r, i, t, area, half, wy, M) { // oil and sea water change places through a hole below the oil surface
    if (wy < this.oilLine(r) - half) return; const q = Math.min(r.oil, 0.22 * area * Math.sqrt(1.5 * Math.min(2 * half, 3)) * t); r.oil -= q; r.volume += q; this.op[i * 6 + 5] = -q / t; this.spilled(q, i * 6, M);
  }
  through(i, dst) { // double hull holed right through: most of the stream shoots across the wing tank and out over the side
    const T = this.thru || (this.thru = []); if (T.v !== this.version || T.n !== this.opN) { T.length = 0; T.v = this.version; T.n = this.opN; } if (T[i] !== undefined) return T[i]; const ax = this.opAxis[i], o = this.op, B = this.opBox, p = i * 6; if (ax === 1) return T[i] = false;
    const u = ax === 0 ? 4 : 0; for (let j = 0; j < this.opN; j++) { const q = j * 6; if (this.opB[j] >= 0 || this.opKind[j] >= CRACK || this.opA[j] !== dst.index || this.opAxis[j] !== ax || (o[q + ax] - o[p + ax]) * (dst[ax === 0 ? 'cx' : 'cz'] - o[p + ax]) <= 0) continue; if (B[p + u] <= B[q + u + 1] && B[q + u] <= B[p + u + 1] && B[p + 2] <= B[q + 3] && B[q + 2] <= B[p + 3]) return T[i] = true; } return T[i] = false;
  }
  spilled(v, p, M, r = null) { const n = p / 6; let e = this.leaks.get(n); if (!e) this.leaks.set(n, e = { v: 0, r: null, b: null }); e.v += v; if (r) e.r = r; e.b = this.bodies[this.rooms[this.opA[n]].body]; }
  /** Oil on its way out: four times a second one event for each of the biggest holes. e.strength = tonnes a second, e.fluid = 'oil', e.by = the ship, e.pos = where it reaches the surface
   *  (above the sea: where the jet comes down; below: over the hole, after the time it needs to float up), e.hole = the hole itself, e.depth = metres it rose. */
  pour(dt) {
    const L = this.leaks, B = this.bank, U = this.rising; if (!L.size && !B.length && !U.length) { this.spillT = 0; return; } if ((this.spillT += dt) < 0.25) return; const T = this.spillT, W = this.world; this.spillT = 0;
    if (L.size) { const A = [...L].sort((a, b) => b[1].v - a[1].v), o = this.op, k = Math.min(4, A.length); for (let i = k; i < A.length; i++) A[i % k][1].v += A[i][1].v; for (let i = 0; i < k; i++) { const p = A[i][0] * 6, q = A[i][1]; toWorld(q.b.M, o[p], o[p + 1], o[p + 2], v3); this.afloat(q.v, v3, A[i][0], q.r); } L.clear(); }
    for (let i = 0; i < B.length; i++) { const e = B[i], q = Math.min(e.v, e.q * T); if (e.b.alive) e.at = toWorld(e.b.M, e.x, e.y, e.z, e.at || [0, 0, 0]); else if (!e.at) e.at = [...this.bodies[this.rooms[e.r].body].pos]; e.v -= q; this.afloat(q, e.at, -1, null); if (e.v <= 1e-6) B.splice(i--, 1); }
    let n = 0; for (let i = 0; i < U.length; i++) { const e = U[i]; if (e.t > W.time) continue; U[i--] = U[U.length - 1]; U.pop(); this.outOil += e.v; const s = W.emit('spill', [e.x, W.ocean.heightAt(e.x, e.z), e.z], e.v * OIL / 1000 / T); s.fluid = s.what = 'oil'; s.by = this; s.vessel = this.id; s.hole = e.hole; s.depth = e.depth; if (++n > 7) break; }
  }
  afloat(v, p, n, r) { // from the place where it leaves the ship to the place where the sea shows it
    if (!(v > 0)) return; const sea = this.world.ocean.heightAt(p[0], p[2]), U = this.rising, depth = Math.max(0, sea - p[1]), hole = [p[0], p[1], p[2]]; let x = p[0], z = p[2]; if (p[1] - sea > 0.6 && n >= 0) { const f = this.spillFoot(p, n, r, p[1] - sea); x = f[0]; z = f[2]; }
    const t = this.world.time + Math.min(40, depth / 1.6); if (U.length > 95) { const e = U[U.length - 1]; e.v += v; return; } U.push({ t, v, x, z, hole, depth }); // a thick plume of crude rises at one or two metres a second
  }
  spillFoot(p, i, r, h) { // oil from a hole above the sea: the event is placed where the stream meets the water (the view draws the stream itself)
    const s = [p[0], p[1], p[2]], o = this.op; r = r || this.rooms[this.opA[i]]; const M = this.bodies[r.body].M, ax = this.opAxis[i];
    if (ax !== 1) { const sg = (ax === 0 ? r.cx : r.cz) >= o[i * 6 + ax] ? -1 : 1, v = Math.min(13, Math.sqrt(2 * G * Math.max(0.05, r.level - s[1]))) * 0.92, d = v * Math.sqrt(2 * h / G) * sg, k = ax === 0 ? 0 : 8; s[0] += M[k] * d; s[2] += M[k + 2] * d; } return s;
  }
  airAndPumps(dt) {
    const W = this.world, R = this.rooms, rate = W.floodRate; let low = null, lf = 0.6;
    for (let i = 0; i < R.length; i++) {
      const r = R[i], liq = r.volume + r.oil; if (this.bodies[r.body].nap) continue; r.vented = r.vent2; r.massDelta = RHO * r.volume - OIL * (r.tare - r.oil); if (liq <= 1e-4) { r.air = r.capacity; r.airHead = 0; continue; } const free = Math.max(r.capacity - liq, 0.002 * r.capacity);
      if (r.vented || r.full || r.oil0) { r.air = free; r.airHead *= Math.max(0, 1 - dt * 6); } else { r.airHead = clamp(ATM * (r.air / free - 1), -4, 160); r.air = Math.max(r.air * (1 - dt * rate * AIR_LEAK * Math.sqrt(Math.max(0, r.airHead) + 0.02)), free * 0.6); } // plating is never quite airtight
      const H = r.sumA > 0 ? r.sumH / r.sumA : r.top; r.press = Math.max(r.top, r.full ? r.press + (H - r.press) * 0.5 : H); if (r.level > r.wetTop && (!r.grid || !r.grid.on || r.grid.share > 0.9)) r.wetTop = r.level;
      if (!r.vented && !r.full && r.rate > r.capacity * 0.004 && (r.burst -= dt) < 0) { const bp = this.bp, sd = (this.floodTick & 1) || r.cz > 2 ? r.cz < -2 ? -1 : 1 : -1; toWorld(this.bodies[r.body].M, r.cx, r.cy, sd * (bp.nz * bp.cell * 0.5 + 1), b3); W.emit('airburst', b3, clamp(r.rate / 30, 0.15, 1)); /* the air blows out along the ship's side, not into the room */ r.burst = 0.6 + 2 * W.random(); }
      const f = r.volume / r.capacity; if (r.volume > 0.3 && !r.oil0 && f < lf && !this.bp.rooms[i].open) { lf = f; low = r; }
    }
    this.pumped = 0; if (low && this.power > 0.05 && !this.broken) { const q = Math.min(low.volume * 0.2, 0.034 * Math.pow(this.bp.mass / 1e6, 2 / 3) * this.power * rate * dt); low.volume -= q; this.pumped = q / dt; } // pumps work on the least flooded room
  }
  stepGrids(dt) { // all wet rooms move; when there are too many cells the work goes round and rooms take longer steps
    const R = this.rooms, N = R.length; let left = CELL_BUDGET, i = this.gridAt; for (let e = 0; e < N; e++) { const g = R[e].grid; if (g && g.on) g.debt = Math.min(g.debt + dt, 0.1); }
    for (let done = 0; done < N && left > 0; done++) { const r = R[i], g = r.grid; i = i + 1 === N ? 0 : i + 1; if (!g || !g.on || g.debt <= 0 || (g.speed < 0.22 && g.debt < 0.095) || (g.speed < 1.2 && g.debt < 0.05 && (this.floodTick + r.index & 1) !== 0)) continue; /* calm water a few times a second, slow water every other time, the rooms by turns */ const b = this.bodies[r.body]; if (!b.alive) continue; left -= g.n; this.gridStep(r, g, b.M, g.debt, b); this.stepFix(r, g, b.M, g.debt); g.debt = 0; this.gridSync(r, g, b.M); } this.gridAt = i;
  }

  // ---------------------------------------------------------------- slow leaks
  findSeams() { // shared walls and decks between rooms, found once per blueprint and spread over frames; they weep under pressure
    const bp = this.bp, S = geoOf(bp), { nx, ny, nz, mat, room, cell: c, origin: O } = bp, nxy = nx * ny, N = nxy * nz;
    if (!S.seams) {
      const end = Math.min(N, S.at + Math.max(12000, (N / 50) | 0));
      for (let v = S.at; v < end; v++) {
        const m = mat[v]; if (m !== 2 && m !== 3) continue; const i = v % nx, r = (v / nx) | 0, j = r % ny, k = (r / ny) | 0;
        if (i > 0 && i < nx - 1) this.seam(S, v, i, j, k, room[v - 1], room[v + 1]); if (j > 0 && j < ny - 1) this.seam(S, v, i, j, k, room[v - nx], room[v + nx]); if (k > 0 && k < nz - 1) this.seam(S, v, i, j, k, room[v - nxy], room[v + nxy]);
      }
      S.at = end; if (end < N) return; S.seams = [...S.map.values()].filter(e => e.n > 2); S.map = null;
    }
    this.seamsOn = true; for (const e of S.seams) { const n = this.pushOpening(e.a, e.b, O[0] + (e.s[0] / e.n + .5) * c, O[1] + ((e.lo[1] + e.hi[1]) / 2 + .5) * c, O[2] + (e.s[2] / e.n + .5) * c, e.n * c * c * WEEP, (e.hi[1] - e.lo[1] + 1) / 2 * c, SEAM); this.points(n, e.pts); }
  }
  seam(S, v, i, j, k, a, b) { // one plate between two rooms. Its own small function: inside the scan the engine kept throwing the fast version away
    if (a < 0 || b < 0 || a === b) return; const key = Math.max(a, b) * 4096 + Math.min(a, b); let e = S.map.get(key); if (!e) S.map.set(key, e = { a: Math.max(a, b), b: Math.min(a, b), n: 0, s: [0, 0, 0], lo: [i, j, k], hi: [i, j, k], pts: [] });
    e.n++; const { s, lo, hi } = e; s[0] += i; s[1] += j; s[2] += k; if (i < lo[0]) lo[0] = i; if (i > hi[0]) hi[0] = i; if (j < lo[1]) lo[1] = j; if (j > hi[1]) hi[1] = j; if (k < lo[2]) lo[2] = k; if (k > hi[2]) hi[2] = k;
    const t = e.n <= PTS ? e.n - 1 : (hash3(key, e.n, 3) * e.n) | 0; if (t < PTS) e.pts[t] = v;
  }
  points(n, L) { const { nx, ny, cell: c, origin: O } = this.bp, P = this.opPts; this.opPn[n] = Math.min(PTS, L.length); for (let t = 0; t < this.opPn[n]; t++) { const v = L[t], q = (n * PTS + t) * 3; P[q] = O[0] + (v % nx + .5) * c; P[q + 1] = O[1] + (((v / nx) | 0) % ny + .5) * c; P[q + 2] = O[2] + (((v / (nx * ny)) | 0) + .5) * c; } }
  scanSeep() { // damaged but standing plates and sprung seams let water through long before the wall goes
    const S = this.seep, bp = this.bp, { nx, ny, nz, cell: c, origin: O, mat } = bp, N = this.hull.N, I = this.integrity, H = this.seepHits, D = this.dentDims, d = this.dent, plate = m => m === 1 || m === 2 || m === 3 || m === 7;
    if (S.run < 0) { S.run = this.version; S.at = 0; S.stage = 0; H.clear(); }
    if (S.stage === 0) { const end = Math.min(N, S.at + Math.max(8000, (N / 60) | 0)); const I4 = this.seepW && this.seepW.buffer === I.buffer ? this.seepW : (this.seepW = new Uint32Array(I.buffer, I.byteOffset & 3 ? 0 : I.byteOffset, I.byteOffset & 3 ? 0 : I.length >> 2)), e4 = Math.min(end >> 2, I4.length); for (let v = S.at; v < end; v++) { if ((v & 3) === 0) { let w = v >> 2; while (w < e4 && (I4[w] === 0 || I4[w] === 0xffffffff)) w++; v = w << 2; if (v >= end) break; } /* empty or sound: four at a time */ const a = I[v]; if (a !== 0 && a <= 225 && plate(mat[v])) this.seepHit(v, 0.014 * (1 - a / 230) ** 2); } S.at = end; if (end >= N) { S.stage = 1; S.at = 0; } return; }
    if (S.stage === 1) {
      const a = D[0], b = D[1], ab = a * b, Q = ab * D[2], end = Math.min(Q, S.at + Math.max(4000, (Q / 40) | 0)), iv = 1 / (2 * c);
      for (let e = S.at, p = S.at * 3; e < end; e++, p += 3) {
        if (d[p] === 0 && d[p + 1] === 0 && d[p + 2] === 0) continue; const i = e % a, j = ((e / a) | 0) % b, k = (e / ab) | 0; let s = 0;
        for (let t = 0; t < 3; t++) { if (t === 0 ? i >= a - 1 : t === 1 ? j >= b - 1 : k >= D[2] - 1) continue; const o = p + 3 * (t === 0 ? 1 : t === 1 ? a : ab), x = d[o] - d[p], y = d[o + 1] - d[p + 1], z = d[o + 2] - d[p + 2]; s = Math.max(s, x * x + y * y + z * z); }
        s = Math.sqrt(s) * iv; if (s < 0.12) continue; const f = 0.011 * Math.min(1, (s - 0.12) * 1.6);
        for (let t = 0; t < 8; t++) { const x = i * 2 + (t & 1), y = j * 2 + ((t >> 1) & 1), z = k * 2 + (t >> 2); if (x >= nx || y >= ny || z >= nz) continue; const v = x + nx * (y + ny * z); if (I[v] && plate(mat[v])) this.seepHit(v, f); }
      }
      S.at = end; if (end >= Q) S.stage = 2; return;
    }
    const best = [...H.entries()].sort((x, y) => y[1].area - x[1].area || x[0] - y[0]).slice(0, MAX_SEEP), keep = new Set(best.map(e => e[0])); // switch over: areas are set, never added
    for (const [key, n] of this.seepMap) if (!keep.has(key)) { this.op[n * 6 + 3] = this.op[n * 6 + 5] = 0; this.seepIdx.push(n); this.seepMap.delete(key); }
    for (const [key, e] of best) {
      const X = O[0] + (e.x / e.n + .5) * c, Y = O[1] + ((e.lo + e.hi) / 2 + .5) * c, Z = O[2] + (e.z / e.n + .5) * c, half = (e.hi - e.lo + 1) / 2 * c; let n = this.seepMap.get(key);
      if (n === undefined) { if (this.seepIdx.length) n = this.seepIdx.pop(); else n = this.pushOpening(e.a, e.b, X, Y, Z, 0, half, CRACK); this.seepMap.set(key, n); this.opA[n] = e.a; this.opB[n] = e.b; this.opAxis[n] = this.axisOf(e.a, e.b, X, Y, Z); }
      const p = n * 6, o = this.op, B = this.opBox; if (o[p] !== X || o[p + 2] !== Z) this.opCells[n] = null; o[p] = B[p] = B[p + 1] = X; o[p + 1] = Y; o[p + 2] = B[p + 4] = B[p + 5] = Z; o[p + 3] = Math.min(e.area, 0.25 * c * c); o[p + 4] = half; B[p + 2] = Y - half; B[p + 3] = Y + half; this.points(n, e.pts);
    }
    S.version = S.run; S.run = -1; H.clear();
  }
  seepHit(v, frac) { // which two spaces does this plate keep apart?
    const { nx, ny, nz, cell: c } = this.bp, nxy = nx * ny, s = this.space, i = v % nx, j = ((v / nx) | 0) % ny, k = (v / nxy) | 0; let a = -9, b = -9;
    for (let d = 0; d < 6; d++) { const out = d === 0 ? i === 0 : d === 1 ? i === nx - 1 : d === 2 ? j === 0 : d === 3 ? j === ny - 1 : d === 4 ? k === 0 : k === nz - 1, t = out ? -1 : s[v + (d === 0 ? -1 : d === 1 ? 1 : d === 2 ? -nx : d === 3 ? nx : d === 4 ? -nxy : nxy)]; if (t < -1 || t === a || t === b) continue; if (t > a) { b = a; a = t; } else if (t > b) b = t; }
    if (a < 0 || b === -9) return; const z = Math.max(4, 4 * c), key = (((a + 1) * 4096 + b + 1) * 512 + Math.min(127, (i * c / z) | 0) * 4 + (((j * c / z) | 0) & 3)) * 2 + (k * 2 > nz ? 1 : 0); let e = this.seepHits.get(key);
    if (!e) { if (this.seepHits.size > 900) return; this.seepHits.set(key, e = { a, b, n: 0, x: 0, z: 0, lo: j, hi: j, area: 0, pts: [] }); } e.n++; e.x += i; e.z += k; if (j < e.lo) e.lo = j; if (j > e.hi) e.hi = j; e.area += frac * c * c; const q = e.n <= PTS ? e.n - 1 : (hash3(v, e.n, 9) * e.n) | 0; if (q < PTS) e.pts[q] = v;
  }
  /** A compartment that has lost most of its walls is no vessel any more, only a place in the sea: it holds neither air nor water. Without this the air of a blown-out hold
   *  went on carrying the deck above it, and a strip of flight deck stood for minutes over open water. One pass over the damaged ship after each change, a few rooms at a time. */
  enclose() {
    const R = this.rooms, n = R.length; if (!n || this.hull.ice || this.settling) return; const now = this.killedTotal * 64 + this.version; if (this.wallAt >= n) { if (this.wallNow === now || this.tick < this.wallT && this.killedTotal - this.wallK < 300) return; this.wallT = this.tick + 120; this.wallK = this.killedTotal; /* fire eats a plate in almost every step: that is looked at every two seconds, a blast at once */ this.wallAt = 0; this.wallNow = now; }
    const I = this.integrity, O = this.owner, low = TUNE.shred; for (let left = 9000; left > 0 && this.wallAt < n; this.wallAt++) {
      const r = R[this.wallAt]; left -= 40; if (r.gone || !(r.capacity > 1) || !this.bodies[r.body].alive) continue; const W = wallsOf(this.bp, r.index); if (W.length < 12) continue; left -= W.length; let up = 0; for (let e = 0; e < W.length; e++) if (I[W[e]] > low && O[W[e]] === r.body) up++; r.walls = up / W.length;
      if (r.walls < TUNE.vessel) { r.gone = true; this.unroom(r); this.bodies[r.body].dirtyMass = true; }
    }
  }
  unroom(r) { // only the plates themselves still push water aside
    const h = this.hull; let hit = false; for (let n = h.start[r.index]; n < h.start[r.index + 1]; n++) { const q = h.order[n], v = this.cS[q] * 0.1 * h.c3v; if (this.cBody[q] === r.body && this.cV[q] > v) { this.cV[q] = v; hit = true; } }
    if (hit) { this.roomGeometry(r); r.volume = Math.min(r.volume, r.capacity); if (r.oil > 0) { this.lostOil(r.oil, r); r.oil = 0; } this.overflow(r); } return hit; // no puddle of oil stays behind to be cooked off
  }
  implode(dt) { // sealed rooms give way with depth
    const R = this.rooms; if (!R.length) return; const r = R[(this.tick >> 1) % R.length]; if (r.crushed || r.volume + (r.oil || 0) > r.capacity * 0.9) return; const b = this.bodies[r.body]; if (!b.alive) return;
    toWorld(b.M, r.cx, r.cy, r.cz, b3); const depth = b.grid(b.gh, b3[0], b3[2]) - b3[1]; if (depth < 35 * Math.min(this.hull.strength, 3) + 12 * hash3(r.index, 7, 1)) return;
    r.crushed = true; this.pushOpening(r.index, -1, r.cx, r.cy, r.cz, 0.02 * Math.pow(r.capacity, 2 / 3), 0.5); this.world.emit('airburst', b3, 0.8); if (this.world.random() < 0.3) this.world.emit('groan', b3, 0.7);
  }

  // ---------------------------------------------------------------- queries (blueprint-local points)
  inRoom(x, y, z) { // room index or -1; a plate that belongs to a room counts as that room
    const bp = this.bp, c = bp.cell, O = bp.origin, i = Math.floor((x - O[0]) / c), j = Math.floor((y - O[1]) / c), k = Math.floor((z - O[2]) / c); if (!(i >= 0 && j >= 0 && k >= 0 && i < bp.nx && j < bp.ny && k < bp.nz)) return -1;
    const v = i + bp.nx * (j + bp.ny * k), s = this.space[v]; return s >= 0 ? s : s === -1 ? -1 : this.hull.share[v];
  }
  /** Where water is running right now, the strongest first, at most 40 per ship: { n, from, to (room numbers, -1 = the sea), rate m3/s, speed m/s, width m, kind (VENT door or stair, HOLE, CRACK, SEAM), down (through a deck),
   *  x y z (place, ship axes), body, pos [3] and dir [3] (world, dir points the way the water goes), depth of the opening below the water on the giving side }. The list and its entries are reused: read, do not keep. Worked out at most once per flooding step, nothing when nobody asks. */
  flows() {
    const L = this.flowL ||= [], P = this.flowP ||= [], T = this.floodTick, n = this.opN; if (this.flowAt === T) return L; const dt = Math.min(1, (T - (this.flowAt ?? T - 30)) / 30); this.flowAt = T; L.length = 0; if (!this.wetRooms && !(this.floodFlow > 0) && !this.rooms.some(r => r.volume > 0.05 || r.oil < r.oil0)) return L;
    const S = this.flowS && this.flowS.length >= n ? this.flowS : (() => { const t = new Float32Array(n + 64); if (this.flowS) t.set(this.flowS); return this.flowS = t; })(), k = 1 - Math.exp(-dt * 8), o = this.op; let m = 0;
    for (let i = 0; i < n; i++) { const f = o[i * 6 + 3] > 0 ? o[i * 6 + 5] : 0; S[i] += (f - S[i]) * k; if (S[i] > 0.02 || S[i] < -0.02) L[m++] = i; else if (f === 0) S[i] = 0; }
    L.sort((a, b) => Math.abs(S[b]) - Math.abs(S[a])); if (m > 40) L.length = m = 40;
    for (let q = 0; q < m; q++) {
      const i = L[q], p = i * 6, e = P[q] ||= { pos: [0, 0, 0], dir: [0, 0, 0] }, into = S[i] > 0, a = this.opA[i], b = this.opB[i], ra = this.rooms[a], ax = this.opAxis[i], B = this.opBox, H = this.opHead; e.n = i; e.from = into ? b : a; e.to = into ? a : b; e.rate = Math.abs(S[i]); e.kind = this.opKind[i]; e.down = ax === 1; e.body = ra.body; e.x = o[p]; e.y = o[p + 1]; e.z = o[p + 2];
      const M = this.bodies[ra.body].M, y = M[1] * e.x + M[5] * e.y + M[9] * e.z + M[13]; e.depth = Math.max(0, (into ? H[i * 2 + 1] : H[i * 2]) - y); e.width = ax === 0 ? B[p + 5] - B[p + 4] : B[p + 1] - B[p]; e.width = Math.max(0.2, Math.min(e.width, 40)); e.speed = Math.min(20, e.rate / Math.max(0.02, Math.min(o[p + 3], e.width * Math.max(0.05, e.depth + o[p + 4]))));
      const c = [ra.cx, ra.cy, ra.cz], u = [e.x, e.y, e.z], rb = b >= 0 ? this.rooms[b] : null; let s = Math.sign(rb ? c[ax] - [rb.cx, rb.cy, rb.cz][ax] : c[ax] - u[ax]) || 1; if (!into) s = -s; const j = ax * 4; e.dir[0] = M[j] * s; e.dir[1] = M[j + 1] * s; e.dir[2] = M[j + 2] * s; toWorld(M, e.x, e.y, e.z, e.pos); L[q] = e;
    } return L;
  }
  waterLevelAt(x, y, z) { // world height of the interior water surface at that spot, or -1e9
    const i = this.inRoom(x, y, z); if (i < 0) return -1e9; const r = this.rooms[i]; if (r.level < -900) return -1e9; const g = r.grid; if (this.globe && !this.world.frame) { /* on a ball of water her "up" is not the world's: the answer is this spot's own height plus the water that stands over it */ const M = this.bodies[r.body].M; toWorld(M, x, y, z, b3); const Y = b3[1]; if (g && g.on) { const c = this.gridCell(g, x, z); return g.h[c] > 0.02 ? Y + g.b[c] + g.h[c] - y : -1e9; } return Y + r.level - this.frame.into(b3)[1]; }
    if (!g || !g.on) return r.level;
    const c = this.gridCell(g, x, z), h = g.h[c]; if (!(h > 0.02)) return -1e9; const M = this.bodies[r.body].M; return M[1] * x + M[5] * (g.b[c] + h) + M[9] * z + M[13];
  }
  gridCell(g, x, z) { return clamp(Math.floor((x - g.x0) / g.dx), 0, g.nx - 1) + g.nx * clamp(Math.floor((z - g.z0) / g.dx), 0, g.nz - 1); }
  waterAt(x, y, z, out) { // out.{level, depth, vx, vy, vz}: surface, depth of the point below it, water velocity relative to the ship in world axes; false when dry
    const L = this.waterLevelAt(x, y, z); out.level = L; out.depth = out.vx = out.vy = out.vz = 0; if (L < -1e8) return false; const r = this.rooms[this.inRoom(x, y, z)], g = r.grid, M = this.bodies[r.body].M; out.depth = L - (M[1] * x + M[5] * y + M[9] * z + M[13]);
    if (g && g.on) { const c = this.gridCell(g, x, z), u = g.u[c], w = g.w[c]; out.vx = M[0] * u + M[8] * w; out.vy = M[1] * u + M[9] * w; out.vz = M[2] * u + M[10] * w; } return true;
  }
}
export function mixFlood(V) { for (const k of Object.getOwnPropertyNames(Flood.prototype)) if (k !== 'constructor') V.prototype[k] = Flood.prototype[k]; }
