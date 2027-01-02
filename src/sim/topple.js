// Masts, funnels, derricks and towers: what stands up tall and thin on a ship. They are found in the voxels, not listed per ship.
// Steel does not snap off like a stick: the foot buckles on its weak side, the whole thing leans over slowly and then ever faster,
// the last plates at the foot part one after another, and it goes down as a piece of its own that keeps turning.
import { clamp, toWorld, dirToWorld, hash3, G } from './math.js';
const HZ = 20, FOOT = 2, a3 = [0, 0, 0];

/** Uprights of a blueprint: { x, z, y0 (foot), h, i0..k1 (box in voxels), foot (voxels of the lowest layers), all }. From the top down: a cluster that stays as slender as it began belongs to the same upright. */
export function uprights(bp) { const G = search(bp); for (;;) { const r = G.next(); if (r.done) return r.value; } }
function* search(bp) { // one layer of voxels per step
  const { nx, ny, nz, mat, cell: c, origin: O } = bp, open = [], out = [], seen = new Int32Array(nx * nz).fill(-1), Q = new Int32Array(nx * nz), wide = Math.max(4, 14 / c), nxy = nx * ny; let stamp = 0;
  for (let j = ny - 1; j > 2; j--) {
    yield; const base = j * nx, L = []; stamp++;
    for (let k = 0; k < nz; k++) for (let i = 0, v = base + k * nxy; i < nx; i++, v++) { if (!mat[v] || seen[i + nx * k] === stamp) continue; let t = 0, h = 0, i0 = i, i1 = i, k0 = k, k1 = k; Q[t++] = i + nx * k; seen[i + nx * k] = stamp;
      while (h < t) { const q = Q[h++], a = q % nx, b = (q / nx) | 0; if (a < i0) i0 = a; if (a > i1) i1 = a; if (b < k0) k0 = b; if (b > k1) k1 = b; for (let e = -1; e <= 1; e++) for (let d = -1; d <= 1; d++) { const x = a + d, z = b + e; if (x < 0 || z < 0 || x >= nx || z >= nz) continue; const w = x + nx * z; if (seen[w] !== stamp && mat[x + nx * (j + ny * z)]) { seen[w] = stamp; Q[t++] = w; } } }
      if (i1 - i0 < wide && k1 - k0 < wide) L.push({ i0, i1, k0, k1, vox: Array.from(Q.subarray(0, t), q => (q % nx) + base + ((q / nx) | 0) * nxy) }); else L.push({ i0, i1, k0, k1, vox: null }); }
    for (const u of open) if (!u.done) { let hit = null, n = 0; for (const l of L) if (l.i0 <= u.i1 + 1 && l.i1 >= u.i0 - 1 && l.k0 <= u.k1 + 1 && l.k1 >= u.k0 - 1) { hit = l; n++; }
      const w0 = Math.max(u.i1 - u.i0, u.k1 - u.k0) + 1, w1 = hit ? Math.max(hit.i1 - hit.i0, hit.k1 - hit.k0) + 1 : 0; if (n !== 1 || !hit.vox || hit.used || w1 > w0 * 1.6 + 2) { u.done = true; continue; }
      hit.used = true; u.i0 = hit.i0; u.i1 = hit.i1; u.k0 = hit.k0; u.k1 = hit.k1; u.I0 = Math.min(u.I0, hit.i0); u.I1 = Math.max(u.I1, hit.i1); u.K0 = Math.min(u.K0, hit.k0); u.K1 = Math.max(u.K1, hit.k1); u.wide = Math.max(u.wide, w1); u.layers.push(hit.vox); u.j0 = j; }
    for (const l of L) if (l.vox && !l.used && !(j < ny - 1 && l.vox.some(v => mat[v + nx]))) open.push({ i0: l.i0, i1: l.i1, k0: l.k0, k1: l.k1, I0: l.i0, I1: l.i1, K0: l.k0, K1: l.k1, wide: Math.max(l.i1 - l.i0, l.k1 - l.k0) + 1, j0: j, j1: j, layers: [l.vox], done: false });
  }
  for (const u of open) { const n = u.layers.length, all = u.layers.reduce((s, l) => s + l.length, 0); if (n * c < 5 || n < 5 || n < u.wide * 1.1 || all < 6) continue; const foot = u.layers.slice(-FOOT).flat(), top = u.layers[0]; let x = 0, z = 0; for (const v of foot) { x += v % nx; z += (v / nxy) | 0; }
    out.push({ x: O[0] + (x / foot.length + .5) * c, z: O[2] + (z / foot.length + .5) * c, y0: O[1] + u.j0 * c, h: n * c, I0: u.I0, I1: u.I1, K0: u.K0, K1: u.K1, j0: u.j0, j1: u.j1, foot, top: top[0], count: all, all: u.layers.flat() }); }
  return out;
}
const cache = new WeakMap();

class Topple {
  initTopple() { let U = cache.get(this.bp); if (!U) cache.set(this.bp, U = this.hull.ice ? { list: [] } : { list: null, job: search(this.bp) }); this.upJob = U; this.ups = null; this.upN = -1; if (U.list) this.upReady(); } // -1: not known yet
  /** The search goes on in small steps from the first moment; whoever needs the result earlier has it finished at once. */
  upReady(all = true) { const U = this.upJob; let left = 3; /* layers a step: a second after she is placed is too late when the first shell comes sooner */ while (!U.list) { const r = U.job.next(); if (r.done) { U.list = r.value; U.job = null; } else if (!all && --left < 1) return false; } this.ups = U.list; this.upN = U.list.length; return true; }
  resetTopple() { this.up = null; this.upT = 0; this.upSeen = -1; this.upLast = null; this.upOwn = null; }
  /** Voxel -> does it stand on an upright? Pieces with one of these fall as a body even when they are small. */
  isUp(v) { if (this.upN < 0) this.upReady(); if (!this.upN) return false; if (!this.upOwn) { this.upOwn = new Map(); this.ups.forEach((u, n) => { for (const q of u.all) this.upOwn.set(q, n); }); } return this.upOwn.has(v); }
  /** A mast whose foot has just parted still hangs on torn plate and its stays: it leans over first and comes off at the end of that. */
  holdUp(v, size) { if (!this.isUp(v)) return false; const n = this.upOwn.get(v), u = this.ups[n]; if (size > u.count * 1.3 || size < u.count * .6) return false; const S = this.upState(n); if (S.gone) return false; S.hang = true; return true; }
  upState(n) { const L = this.up || (this.up = []); return L[n] || (L[n] = { a: 0, w: 0, dx: 0, dz: 0, gone: false, cut: 0, say: 0, s: 1, hang: false }); }
  /** A blast pushes over what it reaches: x, y, z in the ship's metres. */
  jolt(x, y, z, R, power) { if (this.upN < 0) this.upReady();
    for (let n = 0; n < this.upN; n++) { const u = this.ups[n], X = u.x - x, Z = u.z - z, Y = Math.max(0, u.y0 - y, y - u.y0 - u.h), r = Math.hypot(X, Y, Z); if (r > R * 4) continue; const S = this.upState(n); if (S.gone) continue; const l = Math.hypot(X, Z) || 1, k = 3.5 * power * (R / Math.max(r, R * .5)) ** 2 / (1 + 8 / Math.max(2, R)) / Math.sqrt(u.h / 10); const q = S.w + k; S.dx = (S.dx * S.w + X / l * k) / q; S.dz = (S.dz * S.w + Z / l * k) / q; const m = Math.hypot(S.dx, S.dz) || 1; S.dx /= m; S.dz /= m; S.w = Math.min(q, 1.4); }
  }
  /** A blast front passes: q the chunk it has reached, P in Pa, (x, z) its way in the ship's metres. Strong ones break a funnel up, weak ones only push. */
  gust(q, P, x, z) { if (this.upN < 0) this.upReady();
    for (let n = 0; n < this.upN; n++) { const u = this.ups[n]; if (this.hull.chunkOf[u.top] !== q) continue; const S = this.upState(n); if (S.gone) continue; const l = Math.hypot(x, z) || 1; S.w = Math.min(1.4, S.w + P / 1.1e5 / Math.sqrt(u.h / 10)); S.dx = x / l; S.dz = z / l; const tear = clamp((P - 1.5e5) / 5e5, 0, 0.7); if (tear) for (const v of u.all) if (hash3(v >> 1, n, 17) < tear) this.kill(v); }
  }
  leanOver(dt) {
    if (this.upN < 0 && !this.upReady(!!this.killedTotal)) return; if (!this.upN || (!this.killedTotal && !this.up)) return; if (this.upLast) this.follow2(dt); if ((this.upT += dt) < 1 / HZ) return; const h = this.upT, I = this.integrity, ow = this.owner, W = this.world; this.upT = 0; const look = this.upSeen !== this.killedTotal; this.upSeen = this.killedTotal;
    if (!look && !this.up) return; const { nx, ny, cell: c, origin: O } = this.bp, nxy = nx * ny;
    for (let n = 0; n < this.upN; n++) {
      const u = this.ups[n]; let S = this.up && this.up[n]; if (S && S.gone || !look && !S) continue; let live = 0, mx = 0, mz = 0; const F = u.foot, b = this.bodies[ow[u.top]];
      if (look || S.a) { for (const v of F) if (I[v] && ow[v] === ow[u.top]) { const q = I[v] / 255; live += q; mx += q * (v % nx); mz += q * ((v / nxy) | 0); } live /= F.length; } else live = S.s;
      if (!S && live > .97) continue; S = S || this.upState(n); if (!b || !b.alive || b.pending) continue; if (!I[u.top]) { S.gone = true; continue; } S.s = live; if (b.solids < u.count * 1.5) { S.gone = true; this.let(u, S, -1); continue; } // it came off some other way
      if (S.hang) { live = Math.min(live, .1); S.w = Math.max(S.w, .1); }
      const M = b.M, gx = -M[1], gz = -M[9]; // where the ship's own list pulls it
      if (!S.a && S.w < .02) { let x = 0, z = 0; if (live > 0) { x = u.x - (O[0] + (mx / live / F.length + .5) * c); z = u.z - (O[2] + (mz / live / F.length + .5) * c); } const e = (1 - live) * .3, l = Math.hypot(x, z); if (l > .05) { x *= e / l; z *= e / l; } else x = z = 0; x += gx; z += gz; const m = Math.hypot(x, z); if (m < 1e-3) { const r = hash3(n, this.id, 3) * 6.283; S.dx = Math.cos(r); S.dz = Math.sin(r); } else { S.dx = x / m; S.dz = z / m; } }
      live *= 1 - 1.2 * S.a; /* a buckled foot carries less */ const g = 1.5 * G / u.h, drive = g * (Math.sin(S.a) + (1 - live) * .3 + gx * S.dx + gz * S.dz), hold = g * 1.1 * live ** 3; if (S.w < 1e-3 && drive < hold) { S.w = 0; continue; }
      const w0 = S.w; S.w = Math.max(0, S.w + (drive - hold) * h - S.w * .25 * h); const da = Math.min((w0 + S.w) / 2 * h, .06), a1 = S.a + da, lim = Math.min(.5, .9 * this.dentMax / (u.h + 2 * c)); if (da > 1e-5 && S.a < lim) { this.leanTo(u, S, S.a, Math.min(a1, lim)); S.a = a1; }
      if ((S.say -= h) < 0 && S.w > .02) { S.say = .5 + .5 * hash3(n, W.tick, 1); toWorld(M, u.x, u.y0, u.z, a3); W.emit('groan', a3, clamp(u.h / 30, .3, 1.1)); }
      if (S.a >= lim) { S.cut += h * Math.max(10, F.length * .8); for (; S.cut > 1; S.cut--) { let best = -1, bd = -1e9; for (const v of F) if (I[v]) { const d = -((v % nx) * S.dx + ((v / nxy) | 0) * S.dz) + hash3(v, 1, 7) * 2; if (d > bd) { bd = d; best = v; } } if (best < 0) break; this.kill(best); } this.urgent = true; let q = 0; for (const v of F) if (I[v]) q++; if (!q) { S.gone = true; this.let(u, S, b.index); } } // the stretched side parts first
    }
  }
  /** The dent field carries the lean, so plating, rails, ladders and wire ends all go with it. */
  leanTo(u, S, a0, a1) {
    const D = this.dentDims, d = this.dent, c = this.bp.cell, c2 = c * 2, O = this.bp.origin, L = this.dentMax, i0 = Math.max(0, (u.I0 >> 1) - 1), i1 = Math.min(D[0] - 1, (u.I1 >> 1) + 1), k0 = Math.max(0, (u.K0 >> 1) - 1), k1 = Math.min(D[2] - 1, (u.K1 >> 1) + 1), j0 = u.j0 >> 1, f = Math.sin(a1) - Math.sin(a0), g = Math.cos(a1) - Math.cos(a0), y0 = u.y0; let top = this.maxDent;
    for (let k = k0; k <= k1; k++) for (let j = j0; j < D[1]; j++) for (let i = i0; i <= i1; i++) { const y = O[1] + (j + .5) * c2 - y0; if (y <= 0) continue; const r = (O[0] + (i + .5) * c2 - u.x) * S.dx + (O[2] + (k + .5) * c2 - u.z) * S.dz, q = Math.min(1, y / (2 * c2)), p = 3 * (i + D[0] * (j + D[1] * k)); let X = d[p] + S.dx * (f * y + g * r * q), Y = d[p + 1] + g * y - f * r * q, Z = d[p + 2] + S.dz * (f * y + g * r * q); const l = Math.hypot(X, Y, Z); if (l > L) { X *= L / l; Y *= L / l; Z *= L / l; } d[p] = X; d[p + 1] = Y; d[p + 2] = Z; if (l > top) top = Math.min(l, L); }
    this.maxDent = top; this.markBox(i0, i1, j0, D[1] - 1, k0, k1);
  }
  let(u, S, b) { this.killedSeen = -1; this.urgent = true; (this.upLast ||= []).push({ v: u.top, b, n: u.count * 1.5, a: S.a, h: u.h, w: Math.max(.25, S.w), dx: S.dx, dz: S.dz, t: this.world.time + 5, ax: null }); }
  follow2(dt) { // the piece that came off goes on turning the way it was falling: its weight hangs over by the lean, which the rigid piece knows nothing of
    const L = this.upLast; for (let n = L.length - 1; n >= 0; n--) { const e = L[n], b = this.bodies[this.owner[e.v]]; if (this.world.time > e.t || !this.integrity[e.v]) { L.splice(n, 1); continue; } if (!b || !b.alive || b.pending || b.index === e.b) continue; if (b.solids > e.n) { L.splice(n, 1); continue; } // never turns the ship herself
      let k = 0; if (!e.ax) { e.ax = [0, 0, 0]; dirToWorld(b.M, e.dz, 0, -e.dx, e.ax); k = e.w; } const f = e.a + Math.acos(clamp(b.M[5], -1, 1)); if (f > 1.35) { L.splice(n, 1); continue; } k += 1.5 * G / e.h * Math.sin(f) * dt; for (let i = 0; i < 3; i++) b.ang[i] += e.ax[i] * k; b.wake(); } if (!L.length) this.upLast = null;
  }
}
export function mixTopple(V) { for (const k of Object.getOwnPropertyNames(Topple.prototype)) if (k !== 'constructor') V.prototype[k] = Topple.prototype[k]; }
