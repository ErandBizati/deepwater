// Particle fluid for poured substances. CPU, position based (double-density relaxation), carried by the hulls it lies on,
// collides with the live voxels. Pure JS; behaviour per substance comes from KINDS in substances.js.
import { toLocal, toWorld, dirToLocal, dirToWorld, len3 } from './math.js';
export const SPACING = [0.17, 0.33, 0.62, 1.1];          // particle spacing per size class, metres
export const NONE = -1, IO = 12;                         // IO: floats per drop in the worker message
const HN = 1 << 14, KERNEL = 1.75, a3 = [0, 0, 0], b3 = [0, 0, 0], c3 = [0, 0, 0], n3 = [0, 0, 0], bd = [0, 0, 0];
const HX = [0, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1], HY = [0, 0, 1, 0, 1, -1, 0, 0, 1, 1, 1, 1, -1, -1], HZ = [0, 0, 0, 1, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1]; // this cell and half of its 26 neighbours
const hashCell = (i, j, k, c) => (Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791) ^ c * 7919) & (HN - 1);
const F32 = n => new Float32Array(n);

export class Fluid {
  constructor(max = 5200) {
    this.max = this.cap = max; this.n = 0; this.mid = 0; this.tick = 0; this.awake = 0;
    for (const k of ['x', 'y', 'z', 'ox', 'oy', 'oz', 'vx', 'vy', 'vz', 'T', 'age', 'ct', 'nx', 'ny', 'nz', 'still', 'm', 'aux', 'den', 'seed', 'dx', 'dy', 'dz']) this[k] = F32(max);
    this.kind = new Uint8Array(max); this.cls = new Uint8Array(max); this.sl = new Uint8Array(max); this.lit = new Uint8Array(max); this.fl = new Uint8Array(max); this.ld = new Uint8Array(max); this.fr = new Int16Array(max); this.cv = new Int32Array(max);
    this.fields = Object.keys(this).filter(k => ArrayBuffer.isView(this[k]) && this[k].length === max);
    this.tab = new Int32Array(HN); for (const k of ['order', 'hk', 'cs', 'cn', 'ca', 'cb', 'cc', 'ck', 'cw']) this[k] = new Int32Array(max); for (const k of ['sx', 'sy', 'sz', 'pr', 'wsum']) this[k] = F32(max); this.pi = new Int32Array(max * 12); this.pj = new Int32Array(max * 12); this.pq = F32(max * 12); this.np = 0;
    this.gen = 0; this.wait = false; this.back = null; this.w = null; this.io = null;
    this.slots = []; this.slotOf = new Map();             // frames of reference: one per live vessel body
  }
  clear() { this.n = 0; this.mid = 0; this.wait = false; this.back = null; this.gen++; this.slots.length = 0; this.slotOf.clear(); }
  spawn(kind, x, y, z, vx, vy, vz, cls, T) {
    let i; if (this.n < this.cap) i = this.n++; else { let best = -1, bs = -1; for (let t = 0; t < 12; t++) { const j = Math.random() * this.n | 0, s = this.age[j] + (this.sl[j] ? 60 : 0); if (s > bs) { bs = s; best = j; } } i = best; } // full: the oldest settled drop makes room
    const h = this.mid; this.x[i] = x; this.y[i] = y; this.z[i] = z; this.ox[i] = x - vx * h; this.oy[i] = y - vy * h; this.oz[i] = z - vz * h; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz; this.T[i] = T; this.age[i] = 0; this.ct[i] = 9; this.nx[i] = 0; this.ny[i] = 1; this.nz[i] = 0; this.still[i] = 0; this.m[i] = 1; this.aux[i] = 0; this.den[i] = 0; this.seed[i] = Math.random();
    this.kind[i] = kind; this.cls[i] = cls; this.sl[i] = 0; this.lit[i] = 0; this.fl[i] = 0; this.fr[i] = NONE; this.cv[i] = -1; return i;
  }
  kill(i) { const l = --this.n; if (i !== l) for (const f of this.fields) this[f][i] = this[f][l]; }
  wake(i) { this.sl[i] = 0; this.still[i] = 0; }
  kick(i, a, b, c) { this.vx[i] += a; this.vy[i] += b; this.vz[i] += c; const h = this.mid; if (h) { this.ox[i] -= a * h; this.oy[i] -= b * h; this.oz[i] -= c * h; } } // also right in the middle of a step

  // ---- the neighbour search and pressure run in a worker; everything that touches hulls stays here. Without a worker solve() does it in place.
  useWorker() {
    if (typeof Worker === 'undefined') return; try { const w = new Worker(new URL('./substanceWorker.js', import.meta.url), { type: 'module' }); w.onerror = () => { this.w = null; if (this.wait) this.failed = true; }; w.onmessage = e => { const d = e.data; if (d.ready) { this.w = w; this.io = new Float32Array(this.max * IO); return; } this.io = d.io; if (this.wait && d.gen === this.gen) this.back = d; }; w.postMessage({ max: this.max }); } catch { this.w = null; }
  }
  post(dt) { // false: not possible now, solve here
    if (!this.w || !this.io) return false; const A = this.io, n = this.n; let p = 0; for (let i = 0; i < n; i++, p += IO) { A[p] = this.x[i]; A[p + 1] = this.y[i]; A[p + 2] = this.z[i]; A[p + 3] = this.vx[i]; A[p + 4] = this.vy[i]; A[p + 5] = this.vz[i]; A[p + 6] = this.T[i]; A[p + 7] = this.den[i]; A[p + 8] = this.kind[i]; A[p + 9] = this.cls[i] + 4 * this.sl[i] + 8 * this.fl[i] + 16 * this.ld[i]; A[p + 10] = this.fr[i]; A[p + 11] = this.seed[i]; }
    this.io = null; this.mid = dt; this.wait = true; this.back = null; this.w.postMessage({ io: A, n, dt, gen: this.gen }, [A.buffer]); return true;
  }
  ready() { return !this.wait || !!this.back || this.failed; }
  take(K, cb) { // the answer: how far each drop is pushed
    this.wait = false; const d = this.back; this.back = null; if (!d) { this.failed = false; this.solve(this.mid, K, cb); return; } const A = d.io, n = Math.min(d.n, this.n); let p = 0; this.awake = d.awake; for (let i = 0; i < n; i++, p += IO) { this.x[i] += A[p]; this.y[i] += A[p + 1]; this.z[i] += A[p + 2]; if (!this.sl[i]) this.den[i] = A[p + 3]; if (this.fl[i] && !A[p + 4]) this.fl[i] = 0; } const q = d.pairs; for (let i = 0; i < q.length; i += 2) if (q[i] < this.n && q[i + 1] < this.n) { cb.pair(q[i], q[i + 1]); cb.pair(q[i + 1], q[i]); }
  }

  // ---- frames: rigid motion of every body since the last step
  frames(world) {
    for (const s of this.slots) if (s) s.live = false;
    for (const V of world.vessels) for (const b of V.bodies) {
      if (!b.alive) continue; const key = V.id * 64 + b.index; let q = this.slotOf.get(key);
      if (q === undefined) { q = this.slots.findIndex(s => !s); if (q < 0) q = this.slots.length; this.slots[q] = { key, V, b, M: Float64Array.from(b.matrix), D: new Float64Array(12), lo: [0, 0, 0], hi: [0, 0, 0], live: true, moved: false, up: [b.matrix[1], b.matrix[5], b.matrix[9]] }; this.slotOf.set(key, q); }
      const s = this.slots[q], A = s.M, B = b.matrix, D = s.D; s.live = true; s.b = b; s.V = V; const P = V.bp; s.o0 = P.origin[0]; s.o1 = P.origin[1]; s.o2 = P.origin[2]; s.ic = 1 / P.cell; s.nx = P.nx; s.ny = P.ny; s.nz = P.nz; s.I = V.integrity; s.W = V.owner; s.bi = b.index; let mv = 0; for (let i = 0; i < 15; i++) mv += Math.abs(A[i] - B[i]);
      s.moved = mv > 1e-9; if (s.moved) { // D = B * inverse(A), both rigid
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) D[c * 3 + r] = B[r] * A[c] + B[4 + r] * A[4 + c] + B[8 + r] * A[8 + c];
        for (let r = 0; r < 3; r++) D[9 + r] = B[12 + r] - (D[r] * A[12] + D[3 + r] * A[13] + D[6 + r] * A[14]); A.set(B); const u = s.up; if (u[0] * B[1] + u[1] * B[5] + u[2] * B[9] < .9985) { u[0] = B[1]; u[1] = B[5]; u[2] = B[9]; for (let i = 0; i < this.n; i++) if (this.fr[i] === q) { this.wake(i); this.cv[i] = -1; } } } // she lists by three more degrees: what had come to rest runs again
      // world box
      for (let r = 0; r < 3; r++) { let lo = B[12 + r], hi = lo; for (let c = 0; c < 3; c++) { const p = B[c * 4 + r] * b.min[c], w = B[c * 4 + r] * b.max[c]; lo += Math.min(p, w); hi += Math.max(p, w); } const e = 1 + (V.bendMax > .05 ? V.bendMax : 0); s.lo[r] = lo - e; s.hi[r] = hi + e; } if (Math.abs((V.bendMax || 0) - (s.bm || 0)) > .15) { s.bm = V.bendMax; for (let i = 0; i < this.n; i++) if (this.fr[i] === q) this.wake(i); } /* she bends on: what lies on her moves with the plates */
    }
    for (let q = 0; q < this.slots.length; q++) { const s = this.slots[q]; if (s && !s.live) { for (let i = 0; i < this.n; i++) if (this.fr[i] === q) { this.fr[i] = NONE; this.cv[i] = -1; this.wake(i); } this.slotOf.delete(s.key); this.slots[q] = null; } }
  }
  /** Every rendered frame: drops ride on the interpolated motion of their hull. */
  carry(world) {
    if (!this.n) return; this.frames(world); if (this.mid) this.ride(this.ox, this.oy, this.oz); this.ride(this.x, this.y, this.z);
  }
  ride(x, y, z) {
    const fr = this.fr; for (let i = 0; i < this.n; i++) { const s = fr[i] >= 0 ? this.slots[fr[i]] : null; if (!s || !s.moved) continue; const D = s.D, X = x[i], Y = y[i], Z = z[i]; x[i] = D[0] * X + D[3] * Y + D[6] * Z + D[9]; y[i] = D[1] * X + D[4] * Y + D[7] * Z + D[10]; z[i] = D[2] * X + D[5] * Y + D[8] * Z + D[11]; }
  }
  slotAt(x, y, z) { for (let q = 0; q < this.slots.length; q++) { const s = this.slots[q]; if (s && x > s.lo[0] && x < s.hi[0] && y > s.lo[1] && y < s.hi[1] && z > s.lo[2] && z < s.hi[2]) return q; } return NONE; }
  vox(s, lx, ly, lz) { const p = s.V.bp, c = p.cell, i = Math.floor((lx - p.origin[0]) / c), j = Math.floor((ly - p.origin[1]) / c), k = Math.floor((lz - p.origin[2]) / c); return i < 0 || j < 0 || k < 0 || i >= p.nx || j >= p.ny || k >= p.nz ? -1 : i + p.nx * (j + p.ny * k); }
  solid(s, lx, ly, lz) { const i = Math.floor((lx - s.o0) * s.ic), j = Math.floor((ly - s.o1) * s.ic), k = Math.floor((lz - s.o2) * s.ic); if (i < 0 || j < 0 || k < 0 || i >= s.nx || j >= s.ny || k >= s.nz) return -1; const v = i + s.nx * (j + s.ny * k); return s.I[v] > 0 && s.W[v] === s.bi ? v : -1; }
  smoothNormal(s, v, o) { // from the 3x3x3 neighbourhood: turns voxel stairs back into a slope
    const { nx, ny, nz } = s.V.bp, I = s.V.integrity, i = v % nx, j = ((v / nx) | 0) % ny, k = (v / (nx * ny)) | 0; let x = 0, y = 0, z = 0;
    for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const X = i + a, Y = j + b, Z = k + c; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz || !I[X + nx * (Y + ny * Z)]) continue; x -= a; y -= b; z -= c; }
    const l = len3(x, y, z); if (l < 0.5) { o[0] = 0; o[1] = 0; o[2] = 0; return false; } o[0] = x / l; o[1] = y / l; o[2] = z / l; return true;
  }

  /** One 60 Hz step in place; call carry() first. */
  step(dt, world, K, cb) { this.integrate(dt, K); this.solve(dt, K, cb); }
  solve(dt, K, cb) { this.relax(dt, K, cb); this.viscosity(dt, K); this.mid = dt; }
  /** First part: speed and position. K: kind table. cb: { contact(i, slot, voxel, dt), sea(i, h), ground(i), pair(i, j) } */
  integrate(dt, K) {
    this.tick++; const { x, y, z, ox, oy, oz, vx, vy, vz, fr, sl, kind, cls, ct, nx, ny, nz, T, age } = this; let n = this.n; if (!n) { this.awake = 0; return; }
    for (let i = 0; i < n; i++) {
      age[i] += dt; const s = fr[i] >= 0 ? this.slots[fr[i]] : null;
      ox[i] = x[i]; oy[i] = y[i]; oz[i] = z[i];
      if (sl[i]) { if (s && this.cv[i] >= 0 && !s.V.integrity[this.cv[i]] || (this.tick + i) % 97 === 0 && this.cv[i] < 0) this.wake(i); else continue; }
      const k = K[kind[i]], on = ct[i] < 0.12; this.ld[i] = on ? 1 : 0; ct[i] += dt; let gy = k.grav;
      if (on) { // thin film dynamics: friction grows as it cools, a wall holds on to the film
        const f = k.fric(T[i], this.aux[i]), e = Math.exp(-f * dt); vx[i] *= e; vy[i] *= e; vz[i] *= e; const a = k.adh * dt; vx[i] -= nx[i] * a; vy[i] -= ny[i] * a; vz[i] -= nz[i] * a;
        const sl2 = k.grav * dt * Math.max(0, ny[i]) * 0.9; vx[i] += nx[i] * sl2; vz[i] += nz[i] * sl2; // slope of the true surface, not of the voxel step
        if (k.creep) k.creep(this, i, dt); if (k.climb) gy = 0;
      } else { const e = 1 - 0.02 * dt; vx[i] *= e; vz[i] *= e; }
      vy[i] -= gy * dt; x[i] += vx[i] * dt; y[i] += vy[i] * dt; z[i] += vz[i] * dt;
    }
  }
  /** Second half of the step: hulls, sea, reactions. May run a frame later than step() so that no frame carries it all. */
  finish(world, K, cb) { if (this.wait) this.take(K, cb); const dt = this.mid; this.mid = 0; if (dt) this.collide(dt, world, K, cb); }
  /** Density relaxation over an explicit pair list: every pair is found once (half of the 27 cells) and pushes both drops. */
  relax(dt, K, cb) {
    const { x, y, z, cls, sl, kind, den, dx, dy, dz, order, hk, sx, sy, sz, tab, cs, cn, ca, cb: cB, cc, ck, cw, pi, pj, pq, fl, ld } = this, n = this.n, cap = pi.length; let awake = 0, np = 0, nc = 0; tab.fill(-1);
    for (let i = 0; i < n; i++) { // which cell of its own size grid is each drop in
      const c = cls[i], h = 1 / (SPACING[c] * KERNEL), a = Math.floor(x[i] * h), b = Math.floor(y[i] * h), d = Math.floor(z[i] * h); let q = hashCell(a, b, d, c), u; while ((u = tab[q]) >= 0 && (ca[u] !== a || cB[u] !== b || cc[u] !== d || ck[u] !== c)) q = q + 1 & HN - 1;
      if (u < 0) { u = tab[q] = nc++; ca[u] = a; cB[u] = b; cc[u] = d; ck[u] = c; cn[u] = cw[u] = 0; } hk[i] = u; cn[u]++; dx[i] = dy[i] = dz[i] = 0; if (!sl[i]) { awake++; den[i] = 0; cw[u] = 1; }
    }
    this.awake = awake; this.np = 0; if (!awake) return; let at = 0; for (let u = 0; u < nc; u++) { at += cn[u]; cs[u] = at; } for (let i = n - 1; i >= 0; i--) { const s = --cs[hk[i]]; order[s] = i; sx[s] = x[i]; sy[s] = y[i]; sz[s] = z[i]; }
    for (let u = 0; u < nc; u++) {
      const c = ck[u], H = SPACING[c] * KERNEL, H2 = H * H, h = 1 / H, A = ca[u], B = cB[u], C = cc[u], s0 = cs[u], s1 = s0 + cn[u], aw = cw[u];
      for (let e = 0; e < 14; e++) {
        let v = u; if (e) { const a = A + HX[e], b = B + HY[e], d = C + HZ[e]; let q = hashCell(a, b, d, c); while ((v = tab[q]) >= 0 && (ca[v] !== a || cB[v] !== b || cc[v] !== d || ck[v] !== c)) q = q + 1 & HN - 1; if (v < 0) continue; } if (!aw && !cw[v]) continue;
        const e1 = cs[v] + cn[v]; for (let s = s0; s < s1; s++) {
          const X = sx[s], Y = sy[s], Z = sz[s], i = order[s], as = sl[i]; for (let r = e ? cs[v] : s + 1; r < e1; r++) {
            const ex = sx[r] - X, ey = sy[r] - Y, ez = sz[r] - Z, d2 = ex * ex + ey * ey + ez * ez; if (d2 >= H2) continue; const j = order[r], bs = sl[j]; if (as && bs || np >= cap) continue; if (fl[i]) { if (fl[j]) continue; if (ld[j]) fl[i] = 0; } else if (fl[j] && ld[i]) fl[j] = 0; /* a falling rope keeps its shape until it meets something */
            const w = 1 - Math.sqrt(d2) * h, w2 = w * w; pi[np] = i; pj[np] = j; pq[np++] = w; if (!as) den[i] += w2; if (!bs) den[j] += w2; if (kind[i] !== kind[j]) { cb.pair(i, j); cb.pair(j, i); }
          } }
      }
    }
    this.np = np; const pr = this.pr; for (let i = 0; i < n; i++) { const k = K[kind[i]]; let P = .05 * (den[i] - k.rho0); if (P < 0) P *= k.coh; pr[i] = P > .35 ? .35 : P; }
    for (let p = 0; p < np; p++) {
      const i = pi[p], j = pj[p], q = pq[p], H = SPACING[cls[i]] * KERNEL; let ex = x[j] - x[i], ey = y[j] - y[i], ez = z[j] - z[i], l = Math.sqrt(ex * ex + ey * ey + ez * ez); if (l < 1e-5) { ex = this.seed[i] - .5; ey = .3; ez = this.seed[j] - .5; l = 1; }
      const D = ((pr[i] + pr[j]) * .5 * q + .16 * q * q * q) * H / l, wi = sl[i] ? 0 : sl[j] ? 1 : .55, wj = sl[j] ? 0 : sl[i] ? 1 : .55; ex *= D; ey *= D; ez *= D; dx[i] -= ex * wi; dy[i] -= ey * wi; dz[i] -= ez * wi; dx[j] += ex * wj; dy[j] += ey * wj; dz[j] += ez * wj;
    }
    for (let i = 0; i < n; i++) { if (sl[i]) continue; let a = dx[i], b = dy[i], c = dz[i]; const m = a * a + b * b + c * c, lim = SPACING[cls[i]] * .22; if (m > lim * lim) { const g = lim / Math.sqrt(m); a *= g; b *= g; c *= g; } x[i] += a; y[i] += b; z[i] += c; }
  }
  /** Neighbours share velocity: honey against water. Applied as a move; collide() derives the new velocity from it. */
  viscosity(dt, K) {
    const { x, y, z, vx, vy, vz, sl, fr, kind, T, pi, pj, pq, np, dx, dy, dz, den, n } = this; for (let i = 0; i < n; i++) dx[i] = dy[i] = dz[i] = this.wsum[i] = 0; const w = this.wsum;
    for (let p = 0; p < np; p++) { const i = pi[p], j = pj[p], q = pq[p]; if (fr[i] !== fr[j]) continue; const a = (vx[j] - vx[i]) * q, b = (vy[j] - vy[i]) * q, c = (vz[j] - vz[i]) * q; dx[i] += a; dy[i] += b; dz[i] += c; dx[j] -= a; dy[j] -= b; dz[j] -= c; w[i] += q; w[j] += q; }
    for (let i = 0; i < n; i++) if (!sl[i] && w[i] > .05) { const e = K[kind[i]].visc(T[i]) / w[i] * dt; x[i] += dx[i] * e; y[i] += dy[i] * e; z[i] += dz[i] * e; }
  }
  collide(dt, world, K, cb) {
    const { x, y, z, ox, oy, oz, vx, vy, vz, fr, sl, kind, cls, ct, cv, still, T } = this, iv = 1 / dt, tick = this.tick;
    for (let i = this.n - 1; i >= 0; i--) {
      if (sl[i]) { if (((tick + i) & 7) === 0) { const s = fr[i] >= 0 ? this.slots[fr[i]] : null; if (s && cv[i] >= 0) cb.contact(i, s, cv[i], dt * 8); else cb.idle(i, dt * 8); } continue; }
      const k = K[kind[i]], S = SPACING[cls[i]]; let q = fr[i]; if (q < 0) q = this.slotAt(x[i], y[i], z[i]); const s = q >= 0 ? this.slots[q] : null; let hit = false;
      if (s) {
        const b = s.b, M = b.matrix, O = s.V.bp.origin, c = s.V.bp.cell, pad = Math.min(S * .3, c * .3); toLocal(M, ox[i], oy[i], oz[i], a3); toLocal(M, x[i], y[i], z[i], b3); const bent = s.V.bendMax > .05; let e1 = 0, e2 = 0; if (bent) { s.V.bendAt(b3[0], bd); e1 = bd[0]; e2 = bd[1]; a3[1] -= e1; a3[2] -= e2; b3[1] -= e1; b3[2] -= e2; } /* voxels are stored as built: a bent hull is straightened for the test */
        const mx = b3[0] - a3[0], my = b3[1] - a3[1], mz = b3[2] - a3[2], st = Math.max(1, Math.min(6, Math.ceil(Math.max(Math.abs(mx), Math.abs(my), Math.abs(mz)) / (c * .45)))); let X = a3[0], Y = a3[1], Z = a3[2], v = -1, hv = -1, hx = false, hy = false, hz = false;
        if (this.solid(s, X, Y, Z) >= 0) { // buried (the plate moved or a wall was patched): climb out along the surface normal
          v = this.vox(s, X, Y, Z); if (!this.smoothNormal(s, v, n3)) n3[1] = 1; let g = 0; do { X += n3[0] * c * .5; Y += n3[1] * c * .5; Z += n3[2] * c * .5; } while (++g < 5 && this.solid(s, X, Y, Z) >= 0); if (g >= 5) { cb.lost(i); continue; } hv = v; hit = true;
        } else for (let e = 0; e < st; e++) {
          const tx = X + mx / st, ty = Y + my / st, tz = Z + mz / st;
          if (!hy) { if ((v = this.solid(s, X, ty + (my > 0 ? pad : -pad), Z)) >= 0) { hy = true; hv = v; } else Y = ty; }
          if (!hx) { if ((v = this.solid(s, tx + (mx > 0 ? pad : -pad), Y, Z)) >= 0) { hx = true; if (hv < 0) hv = v; } else X = tx; }
          if (!hz) { if ((v = this.solid(s, X, Y, tz + (mz > 0 ? pad : -pad))) >= 0) { hz = true; if (hv < 0) hv = v; } else Z = tz; }
        }
        if (hx || hy || hz) hit = true;
        if (hit) {
          if (fr[i] !== q) { fr[i] = q; b.velAt(x[i], y[i], z[i], c3); ox[i] += c3[0] * dt; oy[i] += c3[1] * dt; oz[i] += c3[2] * dt; vx[i] -= c3[0]; vy[i] -= c3[1]; vz[i] -= c3[2]; if (cb.land) cb.land(i, s, hv, len3(vx[i], vy[i], vz[i])); }
          if (cv[i] !== hv) { cv[i] = hv; if (this.smoothNormal(s, hv, n3)) { dirToWorld(M, n3[0], n3[1], n3[2], c3); this.nx[i] = c3[0]; this.ny[i] = c3[1]; this.nz[i] = c3[2]; } else { this.nx[i] = 0; this.ny[i] = 1; this.nz[i] = 0; } }
          ct[i] = 0; this.fl[i] = 0; toWorld(M, X, Y + e1, Z + e2, c3); x[i] = c3[0]; y[i] = c3[1]; z[i] = c3[2];
        } else if (fr[i] === q && ct[i] > 0.35) { // let go of the hull: falls free with the speed it had
          b.velAt(x[i], y[i], z[i], c3); fr[i] = NONE; cv[i] = -1; vx[i] = (x[i] - ox[i]) * iv + c3[0]; vy[i] = (y[i] - oy[i]) * iv + c3[1]; vz[i] = (z[i] - oz[i]) * iv + c3[2]; continue;
        }
      }
      if (fr[i] < 0 || !hit && s) { if (((tick + i) & 1) === 0 && cb.sea(i, s, dt * 2)) continue; }
      const g = (tick + i & (y[i] < 2 || x[i] > 1700 ? 3 : 15)) === 0 ? world.terrain.heightAt(x[i], z[i]) : -1e9; if (y[i] < g + S * .3) { y[i] = g + S * .3; if (oy[i] < y[i]) oy[i] = y[i]; /* the same: lifted out of the ground, not shot up */ ct[i] = 0; this.fl[i] = 0; this.nx[i] = 0; this.ny[i] = 1; this.nz[i] = 0; cv[i] = -1; }
      if (x[i] > 1700 && fr[i] < 0 && world.houses) { const w = world.houses(x[i], y[i], z[i], S * .3, c3); if (w) { x[i] = c3[0]; y[i] = c3[1]; z[i] = c3[2]; const o = (x[i] - ox[i]) * w[0] + (y[i] - oy[i]) * w[1] + (z[i] - oz[i]) * w[2]; if (o > 0) { ox[i] += w[0] * o; oy[i] += w[1] * o; oz[i] += w[2] * o; } /* being put back outside is no speed: it threw drops over the roof */ this.nx[i] = w[0]; this.ny[i] = w[1]; this.nz[i] = w[2]; ct[i] = 0; } }
      let ax = (x[i] - ox[i]) * iv, ay = (y[i] - oy[i]) * iv, az = (z[i] - oz[i]) * iv; const sp = len3(ax, ay, az), lim = this.fl[i] ? 45 : Math.min(45, S * 60 * 1.6 + 8); if (sp > lim) { const e = lim / sp; ax *= e; ay *= e; az *= e; } if (!(sp < 1e4)) { this.kill(i); continue; }
      vx[i] = ax; vy[i] = ay; vz[i] = az;
      if (hit && ((tick + i) & 3) === 0) { cb.contact(i, s, cv[i], dt * 4); if (i >= this.n) continue; }
      else if (((tick + i) & 7) === 1) { cb.idle(i, dt * 8); if (i >= this.n) continue; }
      if (sp < k.yield(T[i])) { still[i] += dt; if (still[i] > .7 && k.sleep) { sl[i] = 1; vx[i] = vy[i] = vz[i] = 0; } } else still[i] = 0;
    }
  }
}
