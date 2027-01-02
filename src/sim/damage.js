// Plastic damage: dents that stretch plating until it tears, strikes, explosions, blast fronts, erosion and glass.
// Mixed into Vessel.prototype. The dent field (metres, one vector per 2x2x2 voxels) is the plastic state of the structure:
// every load pushes it, its gradient is the stretch of the plates, and stretched plates lose integrity and finally part.
import { clamp, toLocal, toWorld, dirToLocal, hash3, noise3, len3 } from './math.js';
import { MAT_CRUSH, MAT_BLAST } from './hull.js';
const DISH = 0.2; // depth of the bowl round a dent, as a share of the dent
const a3 = [0, 0, 0], d3 = [0, 0, 0], box = new Int32Array(6);
//              empty hull deck bulk super mach funnel keel ice cargo : plate slope where tearing starts and where nothing is left
const TEAR0 = [9, .34, .32, .3, .26, .55, .3, .38, .05, .3], TEAR1 = [9, .92, .88, .82, .7, 1.4, .8, 1.05, .18, .9];
const NF = 12, NR = 20, SHN = new Float32Array(6 * NF * NF * NR), SHP = []; // blast shielding: direction bins x radius shells; the shell being summed, and spare tables
/** Work units: about 40000 to the millisecond on a desktop. BUDGET is what all ships together spend on blasts and shock fronts in a substep, FIRST what an explosion does at once. */
export const BUDGET = 66000, FIRST = 48000; const KILL = 55;
/** Constants of the strike model, for other modules that size a blow the same way (props.js bite). */
export const STRIKE = { dl: 0.34, dlWood: 0.14, dlBrittle: 0.05, pad: 0.35, wood: 0.25, floor: 0.35, loss: 1.15, reach: 2.3 };

const SLIP = 0.25; // share of a push along the plating that the plating follows
/** Steel is no rubber: a push below its yield point leaves nothing behind, and what does yield folds between the web frames instead of swinging in a wave. a: depth in cells, i, j, k: dent cell. */
const steel = (a, i, j, k) => { const t = clamp((a - 0.12) / 0.38, 0, 1), f = (i & 1 ? 1.15 : 0.7) + 0.24 * (hash3(i >> 1, j >> 1, k >> 1) - 0.5); return t * t * (3 - 2 * t) * (f + (1 - f) * clamp((a - 0.2) / 0.4, 0, 1)); }; // right beside the hole the plate is stretched, not folded: folds there would tear off half as much again

class Damage {
  initDamage() {
    const h = this.hull, D = h.dentDims, n = D[0] * D[1] * D[2], c = this.bp.cell;
    this.surface = new Uint8Array(4 * n); this.surfVersion = 0; // heat (20..1500 C), char, corrosion, frost (brittle): written by substances
    this.glass = new Uint8Array(n); this.glassVersion = 0;      // 0 intact .. 255 blown out
    this.scorch = new Uint8Array(n);                            // blackened by a blast, per dent cell: what is only bent or torn keeps its paint and shows primer and steel
    this.soft = new Float32Array(h.nC).fill(1);                 // strength left per chunk (hull.chunkOf[voxel]), written by substances
    this.dentMax = Math.min(9 * c, 0.35 * h.beam + c); this.wood = this.bp.hullMaterial === 'wood' || this.bp.kind === 'sailship';
    this.blasts = []; this.shocks = []; this.crush = []; this.sHead = 0; this.cHead = 0; this.dentTick = null; this.said = {};
  }
  resetDamage() { this.doomed = this.gulping = false; this.doomQ = null; this.surface.fill(0); this.scorch.fill(0); this.glass.fill(0); this.soft.fill(1); this.maxDent = 0; this.blasts.length = 0; this.shocks.length = 0; this.crush.length = 0; this.sHead = this.cHead = 0; this.said = {}; this.surfVersion++; this.glassVersion++; }
  say(type, lx, ly, lz, strength, gap = 0.12, b = null) { // rate-limited event at a local point
    const W = this.world, t = this.said[type]; if (t !== undefined && W.time - t < gap && W.time >= t) return null; this.said[type] = W.time; b = b || this.bodies[0]; toWorld(b.M, lx, ly, lz, a3); return W.emit(type, a3, strength);
  }
  dentCell(x, y, z) { const D = this.dentDims, O = this.bp.origin, c = this.bp.cell * 2, i = Math.floor((x - O[0]) / c), j = Math.floor((y - O[1]) / c), k = Math.floor((z - O[2]) / c); return i < 0 || j < 0 || k < 0 || i >= D[0] || j >= D[1] || k >= D[2] ? -1 : i + D[0] * (j + D[1] * k); }

  /** Push the structure at a local point by (dx,dy,dz) metres; the dent widens as it deepens. With a body the stretched plates tear. Returns metres reached. */
  dentAt(x, y, z, dx, dy, dz, rad, b = null) {
    const D = this.dentDims, c2 = this.bp.cell * 2, O = this.bp.origin, L = this.dentMax, d = this.dent, q0 = this.dentCell(x, y, z); if (!(rad > 0) || !isFinite(x + y + z + dx + dy + dz)) return 0;
    if (q0 >= 0) { const p = q0 * 3; rad = Math.max(rad, 1.9 * Math.min(L, len3(d[p] + dx, d[p + 1] + dy, d[p + 2] + dz))); } rad = Math.max(rad, c2 * 0.9);
    const i0 = Math.max(0, Math.floor((x - rad - O[0]) / c2)), i1 = Math.min(D[0] - 1, Math.floor((x + rad - O[0]) / c2)), j0 = Math.max(0, Math.floor((y - rad - O[1]) / c2)), j1 = Math.min(D[1] - 1, Math.floor((y + rad - O[1]) / c2)), k0 = Math.max(0, Math.floor((z - rad - O[2]) / c2)), k1 = Math.min(D[2] - 1, Math.floor((z + rad - O[2]) / c2));
    box[0] = i0; box[1] = i1; box[2] = j0; box[3] = j1; box[4] = k0; box[5] = k1; if (i1 < i0 || j1 < j0 || k1 < k0) return 0;
    let top = 0; for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const X = O[0] + (i + .5) * c2 - x, Y = O[1] + (j + .5) * c2 - y, Z = O[2] + (k + .5) * c2 - z, r = (X * X + Y * Y + Z * Z) / (rad * rad); if (r >= 1) continue;
      const w = (1 - r) ** 2, p = 3 * (i + D[0] * (j + D[1] * k)); let u = d[p] + dx * w, v = d[p + 1] + dy * w, s = d[p + 2] + dz * w; const l = len3(u, v, s); if (l > L) { const f = L / l; u *= f; v *= f; s *= f; } d[p] = u; d[p + 1] = v; d[p + 2] = s; if (l > top) top = l;
    }
    top = Math.min(top, L); if (top > this.maxDent) this.maxDent = top; this.markBox(i0, i1, j0, j1, k0, k1); if (b) this.lost += this.tear(b, i0, i1, j0, j1, k0, k1); return top;
  }
  // the plating round a deep dent follows it in a wide shallow bowl. Only what still lies higher than the bowl is moved, so the dent itself and its strength stay as they are
  dishAt(x, y, z, dx, dy, dz, rad) {
    const D = this.dentDims, c2 = this.bp.cell * 2, O = this.bp.origin, d = this.dent, q0 = this.dentCell(x, y, z), l = len3(dx, dy, dz); if (q0 < 0 || !(l > 1e-6) || !(rad > 0)) return; dx /= l; dy /= l; dz /= l;
    const deep = Math.min(this.dentMax, d[q0 * 3] * dx + d[q0 * 3 + 1] * dy + d[q0 * 3 + 2] * dz) * DISH; if (deep < 0.08) return;
    const i0 = Math.max(0, Math.floor((x - rad - O[0]) / c2)), i1 = Math.min(D[0] - 1, Math.floor((x + rad - O[0]) / c2)), j0 = Math.max(0, Math.floor((y - rad - O[1]) / c2)), j1 = Math.min(D[1] - 1, Math.floor((y + rad - O[1]) / c2)), k0 = Math.max(0, Math.floor((z - rad - O[2]) / c2)), k1 = Math.min(D[2] - 1, Math.floor((z + rad - O[2]) / c2)); let any = false;
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const X = O[0] + (i + .5) * c2 - x, Y = O[1] + (j + .5) * c2 - y, Z = O[2] + (k + .5) * c2 - z, r = (X * X + Y * Y + Z * Z) / (rad * rad); if (r >= 1) continue; const p = 3 * (i + D[0] * (j + D[1] * k)), w = (1 - r) ** 2 * deep * (i & 1 ? 1.25 : 0.45) - (d[p] * dx + d[p + 1] * dy + d[p + 2] * dz); if (w < 0.01) continue; d[p] += dx * w; d[p + 1] += dy * w; d[p + 2] += dz * w; any = true; }
    if (any) this.markBox(i0, i1, j0, j1, k0, k1);
  }
  /** The bed something thick and heavy presses into the ship along a line (an arm, a cable, a fallen mast). points: [x, y, z, r, dx, dy, dz] in the ship's metres, d the unit vector into the plating; depth: how far, as a share of r (0 .. 0.55).
      It never adds up beyond that depth, however often it is called. Glass goes to 1.3 r, edges beside the bed droop, plating tears only where the dent is really steep. Returns the voxels lost. */
  crushTrack(points, depth) {
    const D = this.dentDims, c = this.bp.cell, c2 = c * 2, O = this.bp.origin, d = this.dent, G = this.glass, { nx, ny, nz } = this.bp, K0 = this.killedTotal; depth = clamp(depth, 0, 0.55); if (!(depth > 0) || this.hull.ice) return 0; let a0 = 1e9, a1 = -1, b0 = 1e9, b1 = -1, e0 = 1e9, e1 = -1, glass = false;
    for (const P of points) { const [x, y, z, r, X, Y, Z] = P; if (!isFinite(x + y + z + X + Y + Z) || !(r > 0)) continue; const R = r * 1.5 + c, i0 = Math.max(0, Math.floor((x - R - O[0]) / c2)), i1 = Math.min(D[0] - 1, Math.floor((x + R - O[0]) / c2)), j0 = Math.max(0, Math.floor((y - R - O[1]) / c2)), j1 = Math.min(D[1] - 1, Math.floor((y + R - O[1]) / c2)), k0 = Math.max(0, Math.floor((z - R - O[2]) / c2)), k1 = Math.min(D[2] - 1, Math.floor((z + R - O[2]) / c2)); if (i1 < i0 || j1 < j0 || k1 < k0) continue; const deep = Math.min(this.dentMax, depth * r); let moved = false;
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const u = O[0] + (i + .5) * c2 - x, v = O[1] + (j + .5) * c2 - y, w = O[2] + (k + .5) * c2 - z, l = Math.sqrt(u * u + v * v + w * w) / r, q = i + D[0] * (j + D[1] * k), p = q * 3; if (l < 1.3 && G[q] < 255) { G[q] = 255; glass = true; }
        const t = clamp((1.3 - l) / 0.75, 0, 1), f = t * t * (3 - 2 * t) * deep, h = f - (d[p] * X + d[p + 1] * Y + d[p + 2] * Z); if (h > 0.01) { moved = true; d[p] += X * h; d[p + 1] += Y * h; d[p + 2] += Z * h; } if (l > 0.8 && l < 1.5 && Y > -0.7) { const s = -0.3 * deep * (1 - Math.abs(l - 1.1) / 0.4) * (0.5 + hash3(i, j, k)); if (s < d[p + 1]) d[p + 1] = s; }
        const m = len3(d[p], d[p + 1], d[p + 2]); if (m > this.maxDent) this.maxDent = Math.min(m, this.dentMax); }
      if (!moved) continue; if (i0 < a0) a0 = i0; if (i1 > a1) a1 = i1; if (j0 < b0) b0 = j0; if (j1 > b1) b1 = j1; if (k0 < e0) e0 = k0; if (k1 > e1) e1 = k1;
      for (let k = Math.max(1, k0); k < k1; k++) for (let j = Math.max(1, j0); j < j1; j++) for (let i = Math.max(1, i0); i < i1; i++) { const p = 3 * (i + D[0] * (j + D[1] * k)); let g = 0; for (const s of [3, 3 * D[0], 3 * D[0] * D[1]]) g = Math.max(g, len3(d[p + s] - d[p], d[p + s + 1] - d[p + 1], d[p + s + 2] - d[p + 2])); g /= c2; if (g < 0.62) continue; const floor = g > 1.05 ? 0 : 200 - (g - 0.62) * 300; for (let e = 0; e < 8; e++) { const I = i * 2 + (e & 1), J = j * 2 + (e >> 1 & 1), Q = k * 2 + (e >> 2); if (I >= nx || J >= ny || Q >= nz) continue; const v = I + nx * (J + ny * Q), n = this.integrity[v]; if (n > floor && (floor || hash3(I, J, Q) > 0.55)) this.damage(v, n - floor); } } }
    if (glass) this.glassVersion++; if (a1 >= a0) this.markBox(a0, a1, b0, b1, e0, e1); return this.killedTotal - K0;
  }
  /** Plating pushed together along the ship folds like a bellows: ring after ring stands out and falls in. dx: which way it is pushed. */
  crumple(x, y, z, dx, rad) {
    const D = this.dentDims, c2 = this.bp.cell * 2, O = this.bp.origin, d = this.dent, cap = c2 * 0.42, s = Math.sign(dx), X0 = x + s * rad * 0.6, i0 = Math.max(0, Math.floor((X0 - rad - O[0]) / c2)), i1 = Math.min(D[0] - 1, Math.floor((X0 + rad - O[0]) / c2)), j0 = Math.max(0, Math.floor((y - rad - O[1]) / c2)), j1 = Math.min(D[1] - 1, Math.floor((y + rad - O[1]) / c2)); if (i1 < i0 || j1 < j0) return; let k0 = D[2], k1 = -1;
    for (let k = 0; k < D[2]; k++) { const Z = O[2] + (k + .5) * c2; if (Math.abs(Z - z) > rad * 1.5) continue; for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const p = 3 * (i + D[0] * (j + D[1] * k)), sq = Math.min(1, d[p] * s / (c2 * 2)); if (sq < 0.12) continue; const r = Math.min(1, Math.hypot(O[0] + (i + .5) * c2 - X0, O[1] + (j + .5) * c2 - y) / rad), a = cap * sq * (1 - r * r) * (i % 2 ? 1 : -0.8) * (0.6 + 0.8 * hash3(i, j >> 1, 11)), t = a * (Z >= 0 ? 1 : -1), g = (t - d[p + 2]) * 0.3; if (Math.abs(d[p + 2]) > cap * 1.6) continue; d[p + 2] += g; if (k < k0) k0 = k; if (k > k1) k1 = k; } }
    if (k1 >= k0) this.markBox(i0, i1, j0, j1, k0, k1);
  }
  markBox(i0, i1, j0, j1, k0, k1) { this.mark(i0 * 2, j0 * 2, k0 * 2); this.mark(Math.min(i1 * 2 + 1, this.bp.nx - 1), Math.min(j1 * 2 + 1, this.bp.ny - 1), Math.min(k1 * 2 + 1, this.bp.nz - 1)); this.changed = true; }

  /** Plates in a box of dent cells lose integrity where the dent field stretches or shears them; returns voxels lost. */
  tear(b, i0, i1, j0, j1, k0, k1, own = null) {
    const D = this.dentDims, d = this.dent, c2 = this.bp.cell * 2, { nx, ny, nz, mat } = this.bp, I = this.integrity, ow = this.owner, fr = this.surface, soft = this.soft, CO = this.hull.chunkOf, X = 3, Y = 3 * D[0], Z = Y * D[1], bi = b.index, lim = this.wood ? 0.33 : 1; let lost = 0;
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      { const x = i * 2, y = j * 2, z = k * 2, v = x + nx * (y + ny * z), X1 = x + 1 < nx ? 1 : 0, Y1 = y + 1 < ny ? nx : 0, Z1 = z + 1 < nz ? nx * ny : 0; if (x >= nx || y >= ny || z >= nz || !(I[v] | I[v + X1] | I[v + Y1] | I[v + Y1 + X1] | I[v + Z1] | I[v + Z1 + X1] | I[v + Z1 + Y1] | I[v + Z1 + Y1 + X1])) continue; } // air does not tear
      const q = i + D[0] * (j + D[1] * k), p = q * 3; let g = 0;
      const p0 = d[p], p1 = d[p + 1], p2 = d[p + 2];
      if (i !== 0) { const u = p0 - d[p - X], v = p1 - d[p - X + 1], w = p2 - d[p - X + 2], m = u * u + v * v + w * w - u * u * (u < 0 ? 0.9 : 0); if (m > g) g = m; } if (i !== D[0] - 1) { const u = d[p + X] - p0, v = d[p + X + 1] - p1, w = d[p + X + 2] - p2, m = u * u + v * v + w * w - u * u * (u < 0 ? 0.9 : 0); if (m > g) g = m; }
      if (j !== 0) { const u = p0 - d[p - Y], v = p1 - d[p - Y + 1], w = p2 - d[p - Y + 2], m = u * u + v * v + w * w - v * v * (v < 0 ? 0.9 : 0); if (m > g) g = m; } if (j !== D[1] - 1) { const u = d[p + Y] - p0, v = d[p + Y + 1] - p1, w = d[p + Y + 2] - p2, m = u * u + v * v + w * w - v * v * (v < 0 ? 0.9 : 0); if (m > g) g = m; }
      if (k !== 0) { const u = p0 - d[p - Z], v = p1 - d[p - Z + 1], w = p2 - d[p - Z + 2], m = u * u + v * v + w * w - w * w * (w < 0 ? 0.9 : 0); if (m > g) g = m; } if (k !== D[2] - 1) { const u = d[p + Z] - p0, v = d[p + Z + 1] - p1, w = d[p + Z + 2] - p2, m = u * u + v * v + w * w - w * w * (w < 0 ? 0.9 : 0); if (m > g) g = m; } // folding up absorbs far more than stretching
      if (g < 0.0009 * c2 * c2) continue; g = Math.sqrt(g) / c2 * (1 + 4 * fr[q * 4 + 3] / 255);
      for (let e = 0; e < 8; e++) {
        const a = i * 2 + (e & 1), f = j * 2 + (e >> 1 & 1), h = k * 2 + (e >> 2); if (a >= nx || f >= ny || h >= nz) continue; const v = a + nx * (f + ny * h), t = I[v]; if (!t || (own ? !own[ow[v]] : ow[v] !== bi)) continue; const m = mat[v], g0 = TEAR0[m] * lim, sf = 1.6 - 0.6 * soft[CO[v]]; if (g * 1.6386 * sf <= g0) continue; // the weakest plate at the weakest seam would hold
        const seam = (a + (f >> 2) * 3) % 7 === 0 || (f + (a >> 3)) % 5 === 0 ? 1.28 : 1, s = g * seam * (0.72 + 0.56 * hash3(a, f, h)) * sf, x = (s - g0) / (TEAR1[m] * lim - g0); if (x <= 0) continue; const T = 255 * (1 - x);
        if (T < 14) { this.kill(v); lost++; } else if (t > T) { I[v] = T; this.changed = true; }
      }
    }
    return lost;
  }
  shatter(x, y, z, rad, chance = 1, b = null, full = rad) { // windows within rad of a local point; full: radius of the whole event when rad is only part of it
    const D = this.dentDims, O = this.bp.origin, c = this.bp.cell * 2, lo = (p, a) => Math.max(0, Math.floor((p - rad - O[a]) / c)), hi = (p, a) => Math.min(D[a] - 1, Math.floor((p + rad - O[a]) / c)); let n = 0;
    for (let k = lo(z, 2); k <= hi(z, 2); k++) for (let j = lo(y, 1); j <= hi(y, 1); j++) for (let i = lo(x, 0); i <= hi(x, 0); i++) { const q = i + D[0] * (j + D[1] * k); if (this.glass[q] === 255) continue; const X = O[0] + (i + .5) * c - x, Y = O[1] + (j + .5) * c - y, Z = O[2] + (k + .5) * c - z, l2 = X * X + Y * Y + Z * Z, r = l2 / (full * full); if (l2 > rad * rad || hash3(i, j, k) > chance * 1.6 * (1 - r) + (chance >= 1 ? 0.2 : 0)) continue; this.glass[q] = 255; n++; }
    if (n) { this.glassVersion++; this.say('glass', x, y, z, clamp(n / 30, 0.1, 2), 0.1, b); } return n;
  }
  /** Eat voxels round a local point; amount in integrity units (0..255) at the centre, fractions are applied by chance. Returns voxels lost. */
  erode(x, y, z, radius, amount, why = 'melt') {
    if (!(radius > 0) || !(amount > 0) || !isFinite(x + y + z)) return 0;
    const { nx, ny, nz, cell: c, origin: O } = this.bp, r = Math.max(radius, c * .87), lo = (p, a) => Math.max(0, Math.floor((p - r - O[a]) / c)), hi = (p, a, n) => Math.min(n - 1, Math.floor((p + r - O[a]) / c)); let n = 0;
    for (let k = lo(z, 2); k <= hi(z, 2, nz); k++) for (let j = lo(y, 1); j <= hi(y, 1, ny); j++) for (let i = lo(x, 0); i <= hi(x, 0, nx); i++) { const v = i + nx * (j + ny * k); if (!this.integrity[v]) continue; const d = len3(O[0] + (i + .5) * c - x, O[1] + (j + .5) * c - y, O[2] + (k + .5) * c - z) / r; if (d >= 1) continue; const a = amount * (1 - d * d), w = a | 0, f = w + (this.world.random() < a - w ? 1 : 0); if (f && this.damage(v, f)) n++; }
    return n;
  }

  // ---------------------------------------------------------------- strikes: energy spent layer by layer
  hit(b, x, y, z, ux, uy, uz, R, E) { // something as wide as a meteor goes through the first decks at once and works its way on over the next substeps
    HIT.absorbed = HIT.depth = HIT.killed = HIT.layers = HIT.travelled = 0; HIT.punched = false; const run = this.hitRun(b, x, y, z, ux, uy, uz, R, E, R > 4 * this.bp.cell && E > 1e8), w0 = this.world.work, more = !run.next().done; this.world.spent += Math.max(0, w0 - this.world.work); if (more) { this.blasts.push({ b, run, T: null, own: new Uint8Array(256) }); HIT.absorbed = E; } return HIT;
  }
  *hitRun(b, x, y, z, ux, uy, uz, R, E, wide) { // local point and direction, radius of the striker, joules. Fills and returns HIT
    const { nx, ny, nz, cell: c, origin: O, mat } = this.bp, I = this.integrity, ow = this.owner, h = this.hull, A = Math.PI * R * R, reach = Math.min(120, h.L), E0 = E, K0 = this.killedTotal; let t = -Math.max(R, c) - 0.5, last = -1, layers = 0, depth = 0, travelled = 0, miss = 0; const path = [];
    for (; t < reach && E > 0 && layers < 60; t += c * 0.5) {
      const X = x + ux * t, Y = y + uy * t, Z = z + uz * t, i = Math.floor((X - O[0]) / c), j = Math.floor((Y - O[1]) / c), k = Math.floor((Z - O[2]) / c); if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) { if (layers && ++miss > 4) break; continue; } const v = i + nx * (j + ny * k); if (v === last) continue; last = v;
      if (!I[v] || ow[v] !== b.index) { if (layers) E -= 0.004 * E0 * c; continue; }
      const m = mat[v], frost = this.surface[this.dentCell(X, Y, Z) * 4 + 3] / 255, sig = h.crush * MAT_CRUSH[m] * Math.max(0.04, this.soft[h.chunkOf[v]]) * (STRIKE.floor + (1 - STRIKE.floor) * I[v] / 255) * (this.wood ? STRIKE.wood : 1), brittle = h.ice || frost > 0.4, dl = (brittle ? STRIKE.dlBrittle : this.wood ? STRIKE.dlWood : STRIKE.dl) * (R + STRIKE.pad), need = sig * A * dl, rv = Math.max(STRIKE.reach * R, 2.1 * c), sr = Math.min(1, STRIKE.reach * R / rv), sc = 1 + 0.6 * (1 - sr); /* a dent narrower than the grid is spread over it: deeper, so that it still shows */ layers++; travelled = t; path.push(X, Y, Z);
      if (E < need) { const d = E / (sig * A); if (!h.ice) { depth = Math.max(depth, d); this.dentAt(X, Y, Z, ux * d * sc, uy * d * sc, uz * d * sc, rv, b); } this.damage(v, Math.min(200, (d / dl) ** 2 * 170 * sr * sr) | 0); E = 0; break; }
      depth = Math.max(depth, dl); if (!h.ice) { this.dentAt(X, Y, Z, ux * dl * sc, uy * dl * sc, uz * dl * sc, rv); if (layers < 6) this.tear(b, box[0], box[1], box[2], box[3], box[4], box[5]); } this.punch(b, X, Y, Z, ux, uy, uz, R, frost > 0.4 ? 2 : 1); E -= need * STRIKE.loss;
      if (wide) { this.world.work -= 4000 + 25 * (2 * R / c) ** 2 * 3; if (layers === 1 || layers > 1 && this.world.work <= 0) { HIT.depth = depth; HIT.killed = this.killedTotal - K0; HIT.layers = layers; HIT.punched = HIT.killed > 0; HIT.travelled = travelled; yield; if (!b.alive) return; } }
    }
    const over = Math.cbrt(E0 / Math.max(E0 - E, 1)); if (E > 0 && layers > 1 && over > 1.25) { // out through the far side with energy to spare: it tears a wider hole on its way
      const Rw = Math.min(Math.max(R, 0.4 * c) * Math.min(over, 5), 0.35 * h.beam + R); for (let n = 0; n < path.length; n += 3) { this.punch(b, path[n], path[n + 1], path[n + 2], ux, uy, uz, Rw, 1); const s = Rw * 0.12; this.dentAt(path[n], path[n + 1], path[n + 2], ux * s, uy * s, uz * s, Rw * 1.8, b); this.world.work -= 3000 + 75 * (2 * Rw / c) ** 2; if (this.world.work <= 0) { HIT.absorbed = E0; HIT.depth = depth; HIT.killed = this.killedTotal - K0; HIT.layers = layers; HIT.punched = HIT.killed > 0; HIT.travelled = travelled; yield; if (!b.alive) return; } } }
    HIT.absorbed = E0 - Math.max(0, E); HIT.depth = depth; HIT.killed = this.killedTotal - K0; HIT.layers = layers; HIT.punched = HIT.killed > 0; HIT.travelled = travelled;
  }
  punch(b, x, y, z, ux, uy, uz, R, wide) { // plate voxels in a disc across the path
    const { nx, ny, nz, cell: c, origin: O } = this.bp, r = Math.max(R * wide, c * 0.5), n = Math.ceil(r / c), i0 = Math.floor((x - O[0]) / c), j0 = Math.floor((y - O[1]) / c), k0 = Math.floor((z - O[2]) / c), share = Math.min(1, 3 * Math.PI * R * R / (c * c)); let lost = 0;
    for (let k = Math.max(0, k0 - n); k <= Math.min(nz - 1, k0 + n); k++) for (let j = Math.max(0, j0 - n); j <= Math.min(ny - 1, j0 + n); j++) for (let i = Math.max(0, i0 - n); i <= Math.min(nx - 1, i0 + n); i++) {
      const v = i + nx * (j + ny * k); if (!this.integrity[v] || this.owner[v] !== b.index) continue; const X = O[0] + (i + .5) * c - x, Y = O[1] + (j + .5) * c - y, Z = O[2] + (k + .5) * c - z, al = X * ux + Y * uy + Z * uz; if (Math.abs(al) > c * 0.8) continue;
      const e = Math.sqrt(Math.max(0, X * X + Y * Y + Z * Z - al * al)) / r * (0.75 + 0.5 * hash3(i, j, k)); if (e > 1 && !(i === i0 && j === j0 && k === k0)) continue; if (this.damage(v, Math.max(40, 255 * share * 1.05 * (1.35 - 0.6 * e)) | 0)) lost++;
    } return lost;
  }

  // ---------------------------------------------------------------- explosions
  // An explosion runs outward from the charge in shells: shielding and crater shell by shell (a shell is only shaded by the ones
  // inside it, so the result is the same as in one go), then plating dished outward, torn, and the windows. blast() does the heart of
  // it at once; the rest is worked off from stepBlasts within the budget all ships share (world.work), nearest first.
  blast(b, x, y, z, R, power, wet) { // local centre; returns voxels lost so far
    this.jolt(x, y, z, R, power); const K0 = this.killedTotal, J = { b, x, y, z, R, power, wet, jx: this.world.random() * 100, own: new Uint8Array(256), T: SHP.pop() || new Float32Array(6 * NF * NF * NR), run: null, tiles: null, order: null }; J.T.fill(0); J.own[b.index] = 1; for (const o of this.bodies) if (o.alive && o.pending === b) J.own[o.index] = 1; J.run = this.blastRun(J); const W = this.world, keep = W.work; W.work = FIRST; const e = J.run.next(); W.spent += Math.max(0, FIRST - W.work); W.work = keep - Math.max(0, FIRST - W.work); if (e.done) SHP.push(J.T); else this.blasts.push(J); return this.killedTotal - K0;
  }
  stepBlasts() { const Q = this.blasts, W = this.world; while (Q.length && W.work > 0) { const J = Q[0]; if (!J.run.next().done) break; if (J.T) SHP.push(J.T); Q.shift(); } }
  tileList(J, reach, n, w) { // tiles of n cells of size w round the charge, sorted by distance: [i, j, k, near, far] each
    const O = this.bp.origin, D = w === this.bp.cell ? [this.bp.nx, this.bp.ny, this.bp.nz] : this.dentDims, P = [J.x, J.y, J.z], lo = [0, 0, 0], hi = [0, 0, 0]; for (let a = 0; a < 3; a++) { lo[a] = Math.max(0, Math.floor((P[a] - reach - O[a]) / w)) / n | 0; hi[a] = Math.floor(Math.min(D[a] - 1, Math.floor((P[a] + reach - O[a]) / w)) / n); }
    const L = []; for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) for (let i = lo[0]; i <= hi[0]; i++) { let a = 0, b = 0; for (let q = 0; q < 3; q++) { const c = q === 0 ? i : q === 1 ? j : k, u = O[q] + c * n * w - P[q], v = u + n * w, m = u > 0 ? u : v < 0 ? -v : 0, f = Math.max(Math.abs(u), Math.abs(v)); a += m * m; b += f * f; } a = Math.sqrt(a); if (a < reach) L.push([i * n, j * n, k * n, a, Math.sqrt(b)]); } return L.sort((a, b) => a[3] - b[3]);
  }
  *blastRun(J) {
    const W = this.world, h = this.hull, c = this.bp.cell, R = J.R, K = R * 1.05, dr = K / NR, T = J.T, tl = this.tileList(J, K, 8, c), per = Math.max(1, Math.ceil(2 * c / dr));
    for (let n0 = 0; n0 < NR; n0 += per) { const n1 = Math.min(NR, n0 + per), r0 = n0 * dr, r1 = n1 * dr; let e = 0; while (e < tl.length && tl[e][3] < r1) e++;
      for (let t = 0; t < e; t++) if (tl[t][4] >= r0) { this.shade(J, tl[t], n0, n1, r0, r1); if (W.work <= 0) yield; }
      addShell(T, n0, n1); W.work -= 500;
      for (let t = 0; t < e; t++) if (tl[t][4] >= r0) { this.crater(J, tl[t], r0, r1); if (W.work <= 0) yield; }
    }
    this.urgent = true; if (h.ice) { this.fracture(J.b, J.x, J.y, J.z, R, J.power); return; }
    const c2 = c * 2, dl = this.tileList(J, R * 2.2, 5, c2); for (const t of dl) { this.dish(J, t); if (W.work <= 0) yield; }
    const D = this.dentDims; for (const t of dl) { this.markBox(t[0], Math.min(D[0] - 1, t[0] + 4), t[1], Math.min(D[1] - 1, t[1] + 4), t[2], Math.min(D[2] - 1, t[2] + 4)); const k0 = this.killedTotal; this.tear(J.b, t[0], Math.min(D[0] - 1, t[0] + 4), t[1], Math.min(D[1] - 1, t[1] + 4), t[2], Math.min(D[2] - 1, t[2] + 4), J.own); W.work -= 700 + KILL * (this.killedTotal - k0); if (W.work <= 0) yield; }
    const rad = R * 3.4 + 3; for (let r = rad / 6, q = 0; q < 6; q++, r += rad / 6) { W.work -= this.shatter(J.x, J.y, J.z, r, Math.min(1, 0.8 * J.power), J.b, rad) + (2 * r / c2) ** 3 * 0.15; if (W.work <= 0) yield; }
  }
  shade(J, t, n0, n1, r0, r1) { // add up what stands in the way inside one shell
    const { nx, ny, nz, cell: c, origin: O, mat } = this.bp, I = this.integrity, x = J.x, y = J.y, z = J.z, dr = J.R * 1.05 / NR, i1 = Math.min(nx, t[0] + 8), j1 = Math.min(ny, t[1] + 8), k1 = Math.min(nz, t[2] + 8), far = r1 * r1 * 1.000001, near = r0 * r0 * .999999, xm = Math.max(Math.abs(O[0] + (t[0] + .5) * c - x), Math.abs(O[0] + (i1 - .5) * c - x)); let work = 0;
    for (let k = t[2]; k < k1; k++) for (let j = t[1]; j < j1; j++) { const Y = O[1] + (j + .5) * c - y, Z = O[2] + (k + .5) * c - z, yz = Y * Y + Z * Z; if (yz > far || xm * xm + yz < near) { for (let v = t[0] + nx * (j + ny * k), e = v + i1 - t[0]; v < e; v++) if (I[v]) work++; continue; } /* the whole row lies outside this shell */
      for (let i = t[0], v = i + nx * (j + ny * k); i < i1; i++, v++) { if (!I[v]) continue; work++; const X = O[0] + (i + .5) * c - x, r = Math.sqrt(X * X + Y * Y + Z * Z); if (r < r0 || r >= r1) continue; const w = 0.13 * r + 0.2 * c; SHN[bin(X, Y, Z) * NR + clamp((r / dr) | 0, n0, n1 - 1)] += MAT_BLAST[mat[v]] * Math.min(1, c * c / (w * w)); } }
    this.world.work -= 60 + work;
  }
  crater(J, t, r0, r1) {
    const { nx, ny, nz, cell: c, origin: O, mat } = this.bp, h = this.hull, I = this.integrity, ow = this.owner, own = J.own, x = J.x, y = J.y, z = J.z, R = J.R, dr = R * 1.05 / NR, jx = J.jx, lim = this.wood ? 1.7 : 1, st = Math.pow(h.strength, 0.35), s = 3.2 / R, T = J.T, A = 255 * 2.6 * lim * J.power, i1 = Math.min(nx, t[0] + 8), j1 = Math.min(ny, t[1] + 8), k1 = Math.min(nz, t[2] + 8), rm = Math.min(r1, R), far = rm * rm * 1.000001, near = r0 * r0 * .999999, xm = Math.max(Math.abs(O[0] + (t[0] + .5) * c - x), Math.abs(O[0] + (i1 - .5) * c - x)); let work = 60; const K0 = this.killedTotal;
    for (let k = t[2]; k < k1; k++) for (let j = t[1]; j < j1; j++) { const Y = O[1] + (j + .5) * c - y, Z = O[2] + (k + .5) * c - z, yz = Y * Y + Z * Z; if (yz > far || xm * xm + yz < near) { for (let v = t[0] + nx * (j + ny * k), e = v + i1 - t[0]; v < e; v++) if (I[v] && own[ow[v]]) work++; continue; }
      for (let i = t[0], v = i + nx * (j + ny * k); i < i1; i++, v++) {
      if (!I[v] || !own[ow[v]]) continue; work++; const X = O[0] + (i + .5) * c - x, d = Math.sqrt(X * X + Y * Y + Z * Z); if (d < r0 || d >= rm) continue; work += 5;
      const f = Math.exp(-0.3 * T[bin(X, Y, Z) * NR + Math.min(NR - 1, (d / dr) | 0)]), q = MAT_BLAST[mat[v]] * st * Math.max(0.15, this.soft[h.chunkOf[v]]); if (A * (1 - d / R) * 1.56 * f <= 25 * q) continue; /* not even with the roughest grain */
      const n = 0.45 + 1.1 * noise3((i * c + jx) * s, j * c * s, k * c * s), a = A * (1 - d / R) * n * f / q; if (a > 25) this.damage(v, a | 0);
    } }
    this.world.work -= work + KILL * (this.killedTotal - K0);
  }
  dish(J, t) { // plating further out is dished in between its frames, so the field carries a frame-sized pattern
    const { nrm: nr, B: hB, bnx: nbx, bny: nby, bnz: nbz } = this.hull, SC = this.scorch, SO = J.wet ? 0.35 : 1, c = this.bp.cell, O = this.bp.origin, D = this.dentDims, d = this.dent, c2 = c * 2, x = J.x, y = J.y, z = J.z, R = J.R, dr = R * 1.05 / NR, Q = R * 2.2, L = this.dentMax, T = J.T, jx = J.jx, A = 0.42 * R * Math.pow(J.power, 0.7) * (J.wet ? 1.35 : 1) / Math.sqrt(Math.pow(this.hull.strength, 0.35)), e1 = Math.min(D[0], t[0] + 5), f1 = Math.min(D[1], t[1] + 5), g1 = Math.min(D[2], t[2] + 5);
    for (let k = t[2]; k < g1; k++) for (let j = t[1]; j < f1; j++) for (let i = t[0]; i < e1; i++) {
      const X = O[0] + (i + .5) * c2 - x, Y = O[1] + (j + .5) * c2 - y, Z = O[2] + (k + .5) * c2 - z, r = Math.sqrt(X * X + Y * Y + Z * Z) || 1, w = 1 - r / Q; if (w <= 0) continue; const S = T[bin(X, Y, Z) * NR + Math.min(NR - 1, (r / dr) | 0)], fr = 0.55 + 0.9 * noise3(i * 0.55 + jx, j * 0.55, k * 0.55), sh = Math.exp(-0.16 * S), g = A * w * w * fr * sh * Math.min(1, r / c2) / r, e = i + D[0] * (j + D[1] * k), p = 3 * e, so = Math.min(255, 430 * w * (0.35 + 0.65 * sh) * fr * SO) | 0; if (so > SC[e]) SC[e] = so; let q = g * steel(g * r / c, i, j, k), N = 3 * (Math.min(nbx - 1, (i * 2 / hB) | 0) + nbx * (Math.min(nby - 1, (j * 2 / hB) | 0) + nby * Math.min(nbz - 1, (k * 2 / hB) | 0))), a = nr[N], b = nr[N + 1], o = nr[N + 2], m = q * (SLIP + 0.4 * clamp((g * r / c - 0.3) / 0.6, 0, 1)), h = (X * a + Y * b + Z * o) * (q - m); if (!a && !b && !o) m = q; if (!q) continue; // plating moves out between its frames; along its own plane it can hardly go anywhere, so painted lines stay straight
      let u = d[p] + X * m + a * h, v = d[p + 1] + Y * m + b * h, s = d[p + 2] + Z * m + o * h; const l = len3(u, v, s); if (l > L) { u *= L / l; v *= L / l; s *= L / l; } d[p] = u; d[p + 1] = v; d[p + 2] = s; if (l > this.maxDent) this.maxDent = Math.min(l, L);
    }
    this.changed = true; this.world.work -= 700;
  }
  fracture(b, x, y, z, R, power) { // ice splits along planes through the charge
    if (R * power < 4) return 0; const W = this.world, { nx, ny, nz, cell: c, origin: O } = this.bp, reach = R * (2 + 1.6 * power), n = R * power > 9 ? 2 : 1; let lost = 0; const lo = (p, a) => Math.max(0, Math.floor((p - reach - O[a]) / c)), hi = (p, a, n) => Math.min(n - 1, Math.floor((p + reach - O[a]) / c));
    for (let q = 0; q < n; q++) { const a = W.random() * 3.1416, e = (W.random() - .5) * 0.9, px = Math.cos(a) * Math.cos(e), py = Math.sin(e), pz = Math.sin(a) * Math.cos(e), s = W.random() * 1e3;
      for (let k = lo(z, 2); k <= hi(z, 2, nz); k++) for (let j = lo(y, 1); j <= hi(y, 1, ny); j++) for (let i = lo(x, 0); i <= hi(x, 0, nx); i++) { const v = i + nx * (j + ny * k); if (!this.integrity[v] || this.owner[v] !== b.index) continue; const X = O[0] + (i + .5) * c - x, Y = O[1] + (j + .5) * c - y, Z = O[2] + (k + .5) * c - z, h = X * px + Y * py + Z * pz; if (Math.abs(h) > c * 0.8 + 2.5 || X * X + Y * Y + Z * Z > reach * reach || Math.abs(h + (noise3(X * 0.13 + s, Y * 0.13, Z * 0.13) - .5) * 5) > c * 0.62) continue; this.kill(v); lost++; } }
    return lost;
  }

  // ---------------------------------------------------------------- blast fronts: chunks are queued as the front passes and worked off a few per substep
  shockChunk(S) { // windows and dents: at once
    const q = S.q, h = this.hull, bx = h.box, p0 = q * 6, { nx, ny, nz, mat, cell: c } = this.bp, b = this.bodies[this.cBody[q]]; if (!b || !b.alive || this.cS[q] <= 0) return 1; const D = this.dentDims, d = this.dent, L = this.dentMax, soft = Math.max(0.15, this.soft[q]), k = S.p / 1000 / soft, G = this.glass, st = Math.pow(h.strength, 0.3), ice = h.ice; let work = 0;
    const sup = clamp((k - 18) / 170, 0, 1) * 4.2 * c, hull = clamp((k / st - 45) / 420, 0, 1) * 3.6 * c, room = h.cRoom[q] >= 0; let broke = 0;
    for (let w = bx[p0 + 2] >> 1; w <= bx[p0 + 5] >> 1; w++) for (let v = bx[p0 + 1] >> 1; v <= bx[p0 + 4] >> 1; v++) for (let u = bx[p0] >> 1; u <= bx[p0 + 3] >> 1; u++) {
      const n = u + D[0] * (v + D[1] * w); work++; if (G[n] !== 255 && hash3(u, v, w) * 5 + 1.6 < k) { G[n] = 255; broke++; } if (ice || k < 18 || this.dentTick[n] === S.id) continue; this.dentTick[n] = S.id;
      const above = mat[Math.min(nx - 1, u * 2) + nx * (Math.min(ny - 1, v * 2 + 1) + ny * Math.min(nz - 1, w * 2))], a = (above === 4 || above === 6 || !room ? sup : hull) * S.f * (0.35 + 1.1 * noise3(u * 0.5, v * 0.5, w * 0.5)); if (a < 0.02 * c) continue; const p = n * 3; let X = d[p] + S.x * a, Y = d[p + 1] + S.y * a - (above === 4 ? 0.35 * a : 0), Z = d[p + 2] + S.z * a; const l = len3(X, Y, Z); if (l > L) { X *= L / l; Y *= L / l; Z *= L / l; } d[p] = X; d[p + 1] = Y; d[p + 2] = Z; if (l > this.maxDent) this.maxDent = Math.min(l, L);
    }
    if (broke) { this.glassVersion++; if (this.world.random() < 0.3) this.say('glass', h.cx[q], h.cy[q], h.cz[q], clamp(k / 30, 0.2, 2), 0.08, b); }
    if (k > 18) { this.mark(bx[p0], bx[p0 + 1], bx[p0 + 2]); this.mark(bx[p0 + 3], bx[p0 + 4], bx[p0 + 5]); this.changed = true; }
    if (k > 45) this.crush.push(S);
    return work;
  }
  crushChunk(S) { // plates giving way
    const q = S.q, h = this.hull, bx = h.box, p0 = q * 6, { nx, ny, mat } = this.bp, b = this.bodies[this.cBody[q]]; if (!b || !b.alive || this.cS[q] <= 0) return 1; const k = S.p / 1000 / Math.max(0.15, this.soft[q]), st = Math.pow(h.strength, 0.3), K0 = this.killedTotal, g = 0.13 * Math.min(1.5, Math.max(1, this.bp.cell)); let work = 0, sx = 0, sy = 0, sz = 0, sn = 0;
    for (let w = bx[p0 + 2]; w <= bx[p0 + 5]; w++) for (let v = bx[p0 + 1]; v <= bx[p0 + 4]; v++) for (let u = bx[p0]; u <= bx[p0 + 3]; u++) {
      const n = u + nx * (v + ny * w); if (!this.integrity[n] || h.chunkOf[n] !== q) continue; work++; const m = mat[n], hold = (m === 4 || m === 6 ? 62 : m === 8 ? 420 : 330 * MAT_BLAST[m]) * st * (this.wood ? 0.45 : 1), s = (u + (v >> 2) * 3) % 7 === 0 ? 1.12 : 1, e = 0.8 * noise3(u * g, v * g * 1.6, w * g) + 0.2 * noise3(u * 0.31, v * 0.31, w * 0.31), a = 640 * (k * (0.3 + 0.7 * S.f) * s * (0.1 + 1.8 * clamp(e * 1.7 - 0.53, 0, 1)) / hold - 0.88); if (a > 20) { this.damage(n, a | 0); if (!this.integrity[n]) { sx += u; sy += v; sz += w; sn++; } } // whole panels give way, their neighbours are only dented: no lace of half broken cells
    }
    if (sn > 3 && !h.ice && (!this.doomed || q % 3 === 0) && this.bp.cell > 0.6) { const c = this.bp.cell, O = this.bp.origin, f = 0.7 + 0.6 * hash3(q, sn, 5), d = Math.min(1.5, 0.27 * c * Math.sqrt(sn)) * f; this.dentAt(O[0] + (sx / sn + 0.5) * c, O[1] + (sy / sn + 0.5) * c, O[2] + (sz / sn + 0.5) * c, 0, -d, 0, c * 3.6); work += 60; } // what held the floors round the hole is gone: they sag towards it
    return work * 6 + KILL * (this.killedTotal - K0);
  }
  /** The front of a very large bomb, close by: two or three jagged cuts right through her, a few plates a step; the pieces are found like after any other break. */
  doom() {
    this.doomed = true; const { nx, ny, nz, cell: c } = this.bp, I = this.integrity, L = this.hull.L, W = this.world, cuts = L > 60 ? 3 : L > 25 ? 2 : 1, Q = this.doomQ = [], g = 0.35 / Math.max(1, c * .5);
    let a = nx, z = 0; for (let i = 0; i < nx; i++) { let any = false; for (let v = i; v < I.length && !any; v += nx) any = I[v] > 0; if (any) { a = Math.min(a, i); z = i; } }
    for (let n = 1; n <= cuts; n++) { const at = a + (z - a) * (n / (cuts + 1) + (W.random() - .5) * .12), s = W.random() * 90, w = Math.max(3, Math.min(9, L * .03 / c)); const M = new Int16Array(ny * nz); for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) M[j + ny * k] = Math.round(at + (noise3(j * g * 1.3 + s, k * g, n * 7) - .5) * 2 * w);
      for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { const q = j + ny * k; let lo = M[q], hi = lo; for (const o of [j ? q - 1 : q, j < ny - 1 ? q + 1 : q, k ? q - ny : q, k < nz - 1 ? q + ny : q]) { if (M[o] < lo) lo = M[o]; if (M[o] > hi) hi = M[o]; } /* as wide as the step to the next row, or it would hang on there */ for (let i = Math.max(0, lo - 1); i <= hi && i < nx; i++) { const v = i + nx * q; if (I[v]) Q.push(v); } } }
    this.doomAt = 0;
  }
  stepDoom() { const Q = this.doomQ, e = Math.min(Q.length, this.doomAt + 260); for (; this.doomAt < e; this.doomAt++) this.kill(Q[this.doomAt]); if (e === Q.length) { this.doomQ = null; this.urgent = true; } }
  stepShocks() { // the front marks the chunks it has reached; what is seen first (glass, dents) goes first, broken plates follow
    const W = this.world, Q = this.shocks, C = this.crush; while (this.sHead < Q.length && W.work > 0) W.work -= 60 + 8 * this.shockChunk(Q[this.sHead++]); if (this.sHead && this.sHead >= Q.length) { Q.length = 0; this.sHead = 0; }
    while (this.cHead < C.length && W.work > 0) W.work -= 60 + this.crushChunk(C[this.cHead++]); if (this.cHead && this.cHead >= C.length) { C.length = 0; this.cHead = 0; this.urgent = true; }
  }
}
const HIT = { absorbed: 0, depth: 0, killed: 0, layers: 0, punched: false, travelled: 0 };
/** What the shell just summed adds to the shade behind it. Not inside the generator: loops there never get fast. */
function addShell(T, n0, n1) { for (let q = 0; q < T.length; q += NR) { let s = n0 ? T[q + n0] : 0; for (let n = n0; n < n1; n++) { const v = SHN[q + n]; SHN[q + n] = 0; T[q + n] = s; s += v; } if (n1 < NR) T[q + n1] = s; } }
function bin(x, y, z) { // cube-map direction bin
  const X = x < 0 ? -x : x, Y = y < 0 ? -y : y, Z = z < 0 ? -z : z; let f, u, v, m; if (X >= Y && X >= Z) { f = x < 0 ? 0 : 1; m = X; u = y; v = z; } else if (Y >= Z) { f = y < 0 ? 2 : 3; m = Y; u = x; v = z; } else { f = z < 0 ? 4 : 5; m = Z; u = x; v = y; } if (m < 1e-9) return 0;
  const a = ((u / m + 1) * 0.5 * NF) | 0, e = ((v / m + 1) * 0.5 * NF) | 0; return (f * NF + (a < NF ? a : NF - 1)) * NF + (e < NF ? e : NF - 1);
}
export function mixDamage(V) { for (const k of Object.getOwnPropertyNames(Damage.prototype)) if (k !== 'constructor') V.prototype[k] = Damage.prototype[k]; }

/** World.strike: something heavy or fast hits a hull. Dents first, punches through deck after deck while energy is left. */
export function strike(W, o) {
  const p = o && o.pos; if (!p || !isFinite(p[0] + p[1] + p[2])) return null; const R = clamp(+o.radius || 0.5, 0.05, 60), E = clamp(+o.energy || 0, 0, 1e15); let dx = 0, dy = -1, dz = 0; if (o.dir) { const l = len3(o.dir[0], o.dir[1], o.dir[2]); if (l > 1e-6) { dx = o.dir[0] / l; dy = o.dir[1] / l; dz = o.dir[2] / l; } }
  let V = o.vessel || null, bi = o.body, px = p[0], py = p[1], pz = p[2], loc = null; if (!V) { const back = R + 1.5, h = W.raycast([px - dx * back, py - dy * back, pz - dz * back], [dx, dy, dz], back + R + 6, true); if (!h) return null; V = h.vessel; bi = h.body; px = h.point[0]; py = h.point[1]; pz = h.point[2]; loc = h.local; } const b = V.bodies[bi === undefined || bi < 0 ? 0 : bi]; if (!b || !b.alive || b.pending) return null;
  if (!loc) loc = V.toRest(b, px, py, pz, [0, 0, 0]); dirToLocal(b.M, dx, dy, dz, d3); const x = loc[0], y = loc[1], z = loc[2], squash = o.mat === 'rubber' ? 0.08 : o.mat === 'wood' || o.mat === 'ice' ? 0.55 : 1, r = V.hit(b, x, y, z, d3[0], d3[1], d3[2], R, E * squash);
  if (E > 2e4) V.shatter(x, y, z, 1.5 + R * 2 + Math.cbrt(E / 1e6) * 1.2, 0.8, b); const J = +o.impulse || 0; if (J) { const k = Math.min(1, b.real() * 12 / Math.abs(J)) * J; b.wake(); b.updateInverse(); b.impulse(px, py, pz, dx * k, dy * k, dz * k); V.load(b, px, py, pz, dx * k, dy * k, dz * k); }
  if (r.killed) V.say('tear', x, y, z, clamp(r.killed / 12, 0.1, 2), 0.1, b); else if (r.depth > 0.04) V.say('dent', x, y, z, clamp(r.depth * 1.5, 0.05, 1.5), 0.1, b); if (r.killed > 2) V.urgent = true;
  return { vessel: V, body: b.index, punched: r.punched, killed: r.killed, layers: r.layers, depth: r.depth, travelled: r.travelled, absorbed: squash < 1 && !r.punched ? E : Math.min(E, r.absorbed / squash) };
}
let shockId = 0; const DOOM = 3e5, DOOMP = 5e5; // Pa: from DOOM on a ship is lost: she is cut through in a few places and torn no further than DOOMP would, instead of being ground down plate by plate for ten seconds
/** World.shock: the shell prevR..r of a blast front sweeps the hulls. front: { x, y, z, peakAt(r) Pa, yieldKt?, duration? s, water? } */
export function shock(W, f, r0, r1, dt) {
  if (!f || !(r1 > r0) || !isFinite(f.x + (f.y || 0) + f.z)) return; const fy = f.y || 0, td = f.duration > 0 ? f.duration : f.yieldKt > 0 ? 0.22 * Math.cbrt(f.yieldKt) : 0.05, id = f.shockId || (f.shockId = shockId = shockId % 60000 + 1); // one id per front: a cell is pushed once by it
  for (const V of W.vessels) for (const b of V.bodies) {
    if (!b.alive || b.pending) continue; const D = len3(b.pos[0] - f.x, b.pos[1] - fy, b.pos[2] - f.z); if (D - b.radius * 1.2 > r1 || D + b.radius * 1.2 < r0) continue;
    const h = V.hull, M = b.M, L = b.chunks, N = h.nrm, r02 = r0 * r0, r12 = r1 * r1; let Jx = 0, Jy = 0, Jz = 0, Tx = 0, Ty = 0, Tz = 0; if (!V.doomed && !h.ice && !f.water && f.peakAt && D <= r1 && !(b.wMaxY < -5) && f.peakAt(D) > DOOM) V.doom(); const top = V.doomed ? DOOMP : 1e9; if (!V.dentTick) V.dentTick = new Uint16Array(V.glass.length);
    for (let n = 0; n < L.length; n++) {
      const q = L[n]; if (V.cS[q] <= 0) continue; const x = h.cx[q], y = h.cy[q], z = h.cz[q], X = M[0] * x + M[4] * y + M[8] * z + M[12] - f.x, Y = M[1] * x + M[5] * y + M[9] * z + M[13] - fy, Z = M[2] * x + M[6] * y + M[10] * z + M[14] - f.z, l2 = X * X + Y * Y + Z * Z; if (l2 < r02 || l2 >= r12) continue; const l = Math.sqrt(l2) || 1;
      let P = f.peakAt ? +f.peakAt(l) : 0; if (!(P > 300)) continue; if (P > 5e7) P = 5e7; const under = Y + fy < b.grid(b.gh, X + f.x, Z + f.z) - 1; if (under && !f.water) P *= 0.12; else if (!under && f.water) P *= 0.15; // air blast hardly enters the water and the other way round
      const a = h.cBlock[q] * 3, ux = X / l, uy = Y / l, uz = Z / l, lx = M[0] * ux + M[1] * uy + M[2] * uz, ly = M[4] * ux + M[5] * uy + M[6] * uz, lz = M[8] * ux + M[9] * uy + M[10] * uz, nn = N[a] || N[a + 1] || N[a + 2], face = nn ? -(N[a] * lx + N[a + 1] * ly + N[a + 2] * lz) : 0; // facing 1, lee side -1, inside 0
      if (face > 0) { const area = 4 * (h.ey[q] * h.ez[q] * Math.abs(lx) + h.ex[q] * h.ez[q] * Math.abs(ly) + h.ex[q] * h.ey[q] * Math.abs(lz)), J = P * td * area * face * 0.6 * (f.push || 1), jx = ux * J, jy = uy * J * 0.5, jz = uz * J, rx = X + f.x - b.pos[0], ry = Y + fy - b.pos[1], rz = Z + f.z - b.pos[2]; Jx += jx; Jy += jy; Jz += jz; Tx += ry * jz - rz * jy; Ty += rz * jx - rx * jz; Tz += rx * jy - ry * jx; }
      if (P > 2e4 && V.upN) V.gust(q, P, lx, lz); if (P > 1500) V.shocks.push({ q, p: Math.min(top, P * (f.bite || 1)), f: nn ? clamp(0.3 + 0.8 * face, 0.12, 1) : 0.25, x: lx, y: ly, z: lz, id });
    }
    const J = len3(Jx, Jy, Jz); if (J > 0) { b.wake(); const s = 60 * Math.min(1, b.real() * 16 / J), E = b.ext; E[0] += Jx * s; E[1] += Jy * s; E[2] += Jz * s; E[3] += Tx * s; E[4] += Ty * s; E[5] += Tz * s; b.extN = 1; }
  }
}
