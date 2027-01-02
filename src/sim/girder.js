// Hull girder: bending, shear and torsion moments along the ship, elastic flexing, plastic folding (vessel.bend) and the running crack.
// vessel.bend = Float32Array(3 * hull.bnx), per station [vertical m, lateral m, twist rad]. Station s is centred at
// x = origin[0] + (s + 0.5) * hull.B * cell; interpolate linearly between stations. A point (x, y, z) of the drawing moves to
//   y' = y + v - t * (z - 0), z' = z + w + t * (y - yn), x' = x - v'(x) * (y - yn) - w'(x) * z,   yn = 0.45 * ny * cell, ' = d/dx.
import { G, clamp, toWorld, hash3, noise2 } from './math.js';
import { sectionZ } from './hull.js';
import { TUNE } from './tune.js';
const a3 = [0, 0, 0], v3 = [0, 0, 0], MAXS = 512, kY = new Float64Array(MAXS), kZ = new Float64Array(MAXS), kT = new Float64Array(MAXS), pY = new Float64Array(MAXS), pZ = new Float64Array(MAXS), pT = new Float64Array(MAXS);

function integrate(K, w, n, dx) { // curvature -> deflection without the rigid part (mass-weighted line removed); in place
  let th = 0, y = 0, m = 0, mx = 0, mxx = 0, my = 0, mxy = 0; for (let s = 0; s < n; s++) { th += K[s] * dx * 0.5; y += th * dx; th += K[s] * dx * 0.5; K[s] = y; const W = w[s], x = s; m += W; mx += W * x; mxx += W * x * x; my += W * y; mxy += W * x * y; }
  const det = m * mxx - mx * mx; if (!(det > 1e-9 * m * m)) { K.fill(0, 0, n); return; } const a = (my * mxx - mxy * mx) / det, b = (mxy * m - my * mx) / det; for (let s = 0; s < n; s++) K[s] -= a + b * s;
}
class Girder {
  initGirder() { const n = this.hull.bnx; this.bend = new Float32Array(3 * n); this.bendP = new Float64Array(3 * n); this.bendT = new Float64Array(3 * n); this.theta = new Float32Array(n); this.softS = new Float32Array(n).fill(1); this.bendMax = 0; this.bent = 0; }
  resetGirder() { this.bend.fill(0); this.bendP.fill(0); this.bendT.fill(0); this.theta.fill(0); this.softS.fill(1); this.bendMax = 0; this.bent = 0; }
  /** Deflection at a local x: out = [vertical, lateral, twist]. */
  bendAt(x, out) { const h = this.hull, u = clamp((x - this.bp.origin[0]) / (h.B * this.bp.cell) - .5, 0, h.bnx - 1.001), s = u | 0, f = u - s, b = this.bend, p = s * 3, q = h.bnx > 1 ? p + 3 : p; for (let i = 0; i < 3; i++) out[i] = b[p + i] * (1 - f) + b[q + i] * f; return out; }
  flex(dt) { // the visible bend follows its target smoothly every substep
    const B = this.bend, T = this.bendT, k = Math.min(1, dt * 9); let m = 0; for (let i = 0; i < B.length; i += 3) { B[i] += (T[i] - B[i]) * k; B[i + 1] += (T[i + 1] - B[i + 1]) * k; B[i + 2] += (T[i + 2] - B[i + 2]) * k; const a = Math.abs(B[i]) + Math.abs(B[i + 1]) + Math.abs(B[i + 2]) * 10; if (a > m) m = a; } this.bendMax = m;
    if (this.tick % 30 === 7) { // weakest quarter of each station's plating sets its strength
      const h = this.hull, W = h.solid0, S = this.soft, o = this.softS, n = kY; n.fill(0); kZ.fill(0); let any = false; for (let q = 0; q < h.nC; q++) { const s = h.st[q], w = W[q]; n[s] += w; kZ[s] += w * S[q]; if (S[q] < 0.999) any = true; } if (any || this.softAny) for (let s = 0; s < h.bnx; s++) o[s] = n[s] > 0 ? Math.max(0.03, Math.pow(kZ[s] / n[s], 1.6)) : 1; this.softAny = any; }
  }
  girder(b, dt) {
    const cY = b.cY, cZ = b.cZ, cT = b.cT, h = this.hull, nS = Math.min(h.bnx, MAXS); if (b.index && b.solids < 6 * TUNE.bodyVoxels) { /* a scrap has no girder: startCrack would refuse it anyway */ if (b.worst || !b.scrap) { b.scrap = true; b.worst = 0; b.ratio.fill(0); } cY.fill(0); cZ.fill(0); cT.fill(0); return; } if (this.settling || this.hingeJob) { cY.fill(0); cZ.fill(0); cT.fill(0); return; }
    const dx = h.B * this.bp.cell, x0 = this.bp.origin[0] - b.com[0], F = b.stF, me = b.stE, m5 = b.M[5], m9 = b.M[9]; let Fy = 0, Ty = 0, Fz = 0, Tz = 0, m = 0, mx = 0, mxx = 0, tw = 0;
    for (let s = 0; s < nS; s++) { if (cY[s] || cZ[s] || cT[s]) { const g = 1 / dt; b.stY[s] += cY[s] * g; b.stZ[s] += cZ[s] * g; cT[s] *= g; Ty += cT[s]; cY[s] = cZ[s] = 0; } const x = x0 + (s + .5) * dx, fy = F[s] * m5 + b.stY[s], fz = F[s] * m9 + b.stZ[s], w = me[s]; Fy += fy; Ty += fy * x; Fz += fz; Tz += fz * x; m += w; mx += w * x; mxx += w * x * x; tw += b.stT[s]; }
    const det = m * mxx - mx * mx; if (!(det > 0) || !isFinite(Fy + Ty + Fz + Tz)) return; const ay = (Fy * mxx - Ty * mx) / det, ry = (Ty * m - Fy * mx) / det, az = (Fz * mxx - Tz * mx) / det, rz = (Tz * m - Fz * mx) / det;
    let Vy = 0, Vz = 0, My = 0, Mz = 0, Tt = 0, cum = 0, worst = 0, ws = -1, wM = 0; const S = b.slices, R = b.ratio, RV = b.rv, RZ = b.rz, RT = b.rt, SL = b.slow, th = this.theta, k = Math.min(1, dt / 0.35), nx = this.bp.nx, tb = this.wood ? 0.02 : TUNE.foldAngle, big = h.L >= 20 && !h.ice, frail = this.world.unbreakable ? 0 : 1;
    for (let s = 0; s < nS; s++) {
      const x = x0 + (s + .5) * dx, w = me[s], qy = F[s] * m5 + b.stY[s] - w * (ay + ry * x), qz = F[s] * m9 + b.stZ[s] - w * (az + rz * x); // moment at the station centre
      const myc = My + Vy * dx / 2 + qy * dx / 8, mzc = Mz + Vz * dx / 2 + qz * dx / 8; My += Vy * dx + qy * dx / 2; Mz += Vz * dx + qz * dx / 2; Vy += qy; Vz += qz; My -= cT[s]; cT[s] = 0; cum += w; Tt += b.stT[s] - tw * w / m; const f = cum / m; pY[s] = pZ[s] = 0;
      if (f < 0.05 || f > 0.96) { R[s] *= 1 - k; RV[s] *= 1 - k; RZ[s] *= 1 - k; RT[s] *= 1 - k; continue; }
      let cap = 1e30, caph = 1e30, at = s * h.B; for (let i = s * h.B, e = Math.min(nx, i + h.B); i < e; i++) { const K = h.capK[i]; if (!K) continue; const a = K * sectionZ(S, i, 1), g = 1.3 * K * sectionZ(S, i, 3); if (a < cap) { cap = a; at = i; } if (g < caph) caph = g; }
      if (cap < 1e3 && b.parted >= 0 && Math.abs(b.parted - s) < 3) { R[s] = RV[s] = RZ[s] = RT[s] = 0; continue; } // already cut through here, only light work still connects the parts
      const left = this.softS[s] * (1 - 0.3 * Math.min(1, th[s] / tb)); cap = Math.max(cap * left, 1); caph = Math.max(caph * left, 1); // a folded section has lost part of its depth
      const rv = clamp(myc / cap, -8, 8), rl = clamp(mzc / caph, -8, 8); RV[s] += (rv - RV[s]) * k; RZ[s] += (rl - RZ[s]) * k; RT[s] += (clamp(Tt / (0.5 * cap), -4, 4) - RT[s]) * k; const r = Math.min(8, Math.abs(rv) + Math.abs(rl) + 0.25 * Math.abs(RT[s])); R[s] += (r - R[s]) * k; SL[s] += (RV[s] - SL[s]) * Math.min(1, dt / 9); if (R[s] > worst) { worst = R[s]; ws = s; wM = myc; b.worstSlice = at; }
    }
    b.worst = worst; b.worstS = ws; b.worstM = wM; if (!big) return;
    // --- elastic flexing: about twice the deflection of real steel so that it can be seen
    const ke = TUNE.flex * 0.0024 / (0.5 * this.bp.ny * this.bp.cell), st = b.stM; let plastic = false;
    for (let s = 0; s < nS; s++) { kY[s] = ke * clamp(RV[s], -1.3, 1.3); kZ[s] = ke * 0.8 * clamp(RZ[s], -1.3, 1.3); kT[s] = 0.4 * ke * clamp(RT[s], -1.2, 1.2) * dx; }
    // --- plastic folding where the section yields; it localises at the weakest station and spreads over its neighbours
    if (frail && (worst > TUNE.yieldAt || worst > TUNE.creepAt) && !b.crack) for (let s = 2; s < nS - 2; s++) {
      const r = R[s], sl = Math.min(Math.abs(SL[s]), r); if (r <= TUNE.yieldAt && sl <= TUNE.creepAt || r < R[s - 1] || r <= R[s + 1] || r < R[s - 2] || r < R[s + 2]) continue; const d = (TUNE.foldRate * clamp((r - TUNE.yieldAt) / 0.15, 0, 4) + 0.008 * clamp((sl - TUNE.creepAt) / 0.1, 0, 2)) * dt * (this.softS[s] < 0.6 ? 0.6 : 1), sum = Math.abs(RV[s]) + Math.abs(RZ[s]) || 1, o = d * clamp((this.wood ? 3 : 2) - th[s] / tb, 0, 1) /* a joint folds only so far; a torn end too short to part went on for ever and its decks were drawn out into spikes many metres long */, y = o * RV[s] / sum / dx, z = o * RZ[s] / sum / dx; plastic = true; pY[s - 1] += y * .25; pY[s] += y * .5; pY[s + 1] += y * .25; pZ[s - 1] += z * .25; pZ[s] += z * .5; pZ[s + 1] += z * .25; th[s] += d; th[s - 1] += d * .4; th[s + 1] += d * .4;
      this.crease(b, s, RV[s] < 0, d, tb);
    }
    integrate(kY, st, nS, dx); integrate(kZ, st, nS, dx); let t = 0, tm = 0, mm = 0; for (let s = 0; s < nS; s++) { t += kT[s]; kT[s] = t; tm += t * st[s]; mm += st[s]; } tm /= mm || 1; const P = this.bendP, T = this.bendT;
    if (plastic) { integrate(pY, st, nS, dx); integrate(pZ, st, nS, dx); for (let s = 0; s < nS; s++) if (st[s] > 0) { P[s * 3] = clamp(P[s * 3] + pY[s], -h.L * .15, h.L * .15); P[s * 3 + 1] = clamp(P[s * 3 + 1] + pZ[s], -h.L * .15, h.L * .15); this.bent = Math.max(this.bent, Math.abs(P[s * 3]), Math.abs(P[s * 3 + 1])); } }
    for (let s = 0; s < nS; s++) if (st[s] > 0) { const p = s * 3; T[p] = P[p] + kY[s]; T[p + 1] = P[p + 1] + kZ[s]; T[p + 2] = P[p + 2] + kT[s] - tm; }
    { // stem and stern tips too light to count as a station follow their neighbours in a straight line instead of staying where they were drawn
      let s0 = 0, s1 = nS - 1; while (s0 < nS && !(st[s0] > 0)) s0++; while (s1 > s0 && !(st[s1] > 0)) s1--; if (s1 > s0) for (const [e, g] of [[s0, -1], [s1, 1]]) for (let s = e + g, n = 1; s >= 0 && s < nS && n < 6; s += g, n++) { if (this.bodies.some(o => o !== b && o.alive && o.stM[s] > 0)) break; for (let q = 0; q < 3; q++) { const u = T[e * 3 + q], d = q < 2 ? u - T[(e - g) * 3 + q] : 0; T[s * 3 + q] = u + clamp(d, -dx * .1, dx * .1) * n; } }
    }
    if (!frail) return;
    if (worst > 0.72 && b.worstM && (b.groan = (b.groan || 0) - dt) < 0) { toWorld(b.M, this.bp.origin[0] + (ws + .5) * dx, b.com[1], b.com[2], a3); this.world.emit('groan', a3, clamp(worst - 0.2, 0.3, 1.2)); b.groan = clamp(3.4 - 2.4 * worst, 0.5, 2) * (0.7 + 0.6 * this.world.random()); }
    if (!b.crack && ws >= 0 && !(b.crackT > this.world.time) && (worst > TUNE.snapAt || worst > TUNE.creepAt && th[ws] > tb)) this.startCrack(b, b.worstSlice, wM);
  }
  crease(b, s, hog, d, tb) { // folding: plates buckle on the compressed flange, seams open on the stretched one
    b.fold += d; if (d > 0 && b.bendT <= this.world.time) { b.bendT = this.world.time + 0.4; this.say('bend', this.bp.origin[0] + (s + 0.5) * this.hull.B * this.bp.cell, b.com[1], b.com[2], clamp(this.theta[s] / tb, 0.1, 1), 0.3, b); } if (b.fold < tb * 0.06) return; /* one side of the ship at a time */ b.fold = 0; const W = this.world, h = this.hull, c = this.bp.cell, O = this.bp.origin, { nx, ny, nz, mat } = this.bp, x = O[0] + ((s + .5) * h.B + (W.random() - .5) * 2) * c, D = Math.min(ny * c, 1.3 * h.beam); let j0 = ny, j1 = -1; const i = clamp(((x - O[0]) / c) | 0, 0, nx - 1);
    for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) { const v = i + nx * (j + ny * k), m = mat[v]; if (this.integrity[v] && this.owner[v] === b.index && (m === 1 || m === 2 || m === 7)) { if (j < j0) j0 = j; if (j > j1) j1 = j; } } if (j1 < j0) return; const lo = O[1] + j0 * c, hi = O[1] + (j1 + 1) * c, a = Math.min(0.045 * h.beam, 1.4), near = hog ? lo + 0.22 * (hi - lo) * W.random() : hi - 0.22 * (hi - lo) * W.random();
    { const sd = b.foldSide = -(b.foldSide || 1); let z = 0; const j = clamp(((near - O[1]) / c) | 0, 0, ny - 1); for (let n = 0; n < nz; n++) { const k = sd < 0 ? n : nz - 1 - n, v = i + nx * (j + ny * k); if (this.integrity[v] && this.owner[v] === b.index) { z = O[2] + (k + .5) * c; break; } } this.dentAt(x, near, z, 0, hog ? a * .3 : -a * .3, -sd * a * (0.6 + 0.8 * W.random()), Math.max(3.4 * c, D * 0.09), b); }
    const jt = hog ? j1 : j0; for (let n = 0; n < 13; n++) { const k = (W.random() * nz) | 0, j = clamp(jt + (hog ? -1 : 1) * ((W.random() * W.random() * (j1 - j0) * 0.35) | 0), 0, ny - 1), v = clamp(i + ((W.random() * 3) | 0) - 1, 0, nx - 1) + nx * (j + ny * k); if (this.integrity[v] && this.owner[v] === b.index) this.damage(v, 60 + 90 * W.random() | 0); }
    
  }
  load(b, px, py, pz, jx, jy, jz) { // contact impulse on the hull girder
    const M = b.M, x = px - M[12], y = py - M[13], z = pz - M[14], lx = M[0] * x + M[1] * y + M[2] * z, ly = M[4] * x + M[5] * y + M[6] * z, s = clamp(((lx - this.bp.origin[0]) / (this.hull.B * this.bp.cell)) | 0, 0, this.hull.bnx - 1);
    b.cY[s] += M[4] * jx + M[5] * jy + M[6] * jz; b.cZ[s] += M[8] * jx + M[9] * jy + M[10] * jz; b.cT[s] -= (ly - b.com[1]) * (M[0] * jx + M[1] * jy + M[2] * jz);
  }
  startCrack(b, slice, M) {
    const { nx, ny, nz } = this.bp; let j0 = ny, j1 = -1;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = Math.max(0, slice - 1); i <= Math.min(nx - 1, slice + 1); i++) { const v = i + nx * (j + ny * k); if (this.integrity[v] && this.owner[v] === b.index) { if (j < j0) j0 = j; if (j > j1) j1 = j; } }
    { const S = b.slices; let lo = 0, hi = 0; for (let i = 0; i < nx; i++) if (i <= slice) lo += S[i * 5]; else hi += S[i * 5]; if (Math.min(lo, hi) < 0.05 * (lo + hi) || b.solids < 6 * TUNE.bodyVoxels) { b.crackT = this.world.time + 4; return; } } // the very end of a piece, or a scrap, has nothing left to part from
    if (j1 < j0) { b.crackT = this.world.time + 1; return; } b.crack = { slice, top: M < 0, j0, j1, at: 0, done: -1, seed: (slice * 31 + this.id * 7) | 0, side: this.world.random() < .5 ? 1 : -1, M, tired: this.theta[clamp((slice / this.hull.B) | 0, 0, this.hull.bnx - 1)] >= 0.08, peak: 1, hinged: false, noHinge: false }; this.say('tear', this.bp.origin[0] + slice * this.bp.cell, this.bp.origin[1] + (M < 0 ? j1 : j0) * this.bp.cell, b.com[2], 1.5, 0.3, b);
  }
  crackX(C, j, k) { const c = this.bp.cell, amp = Math.min(5, this.hull.L * 0.02) / c; return Math.round(C.slice + (noise2(j * c / 5, k * c / 6, C.seed) - .5) * 2 * amp + (hash3(j, k, C.seed) - .5) * 1.2 + (this.hull.L > 90 ? (hash3((j * c / 2.9) | 0, (k * c / 7) | 0, C.seed + 5) - .5) * 3.4 / c : 0)); } // on a big ship every deck parts somewhere else
  crackStep(b, dt) {
    const C = b.crack, { nx, ny, nz, cell: c } = this.bp; if (!C) return; const n = C.j1 - C.j0 + 1, prog = C.at / (n * c), r = b.ratio[clamp((C.slice / this.hull.B) | 0, 0, b.ratio.length - 1)];
    C.peak = Math.max(C.peak, r); if (r < (C.tired ? 0.35 : 0.75) && prog < 0.5 && prog >= clamp((C.peak - 0.9) * 0.55, 0, 0.49)) { b.crack = null; return; } // a violent overload tears a good way in before it can arrest
    if (C.hinged) return; const last = n - 1 - (C.noHinge ? 0 : Math.max(2, Math.round(TUNE.hingeStrip * n)));
    C.at += dt * TUNE.crackRate * clamp((C.tired ? 1.1 : 0.4) + 1.6 * (Math.max(r, 1) - 1) + 4 * prog, 0.4, 12) * Math.max(0.6, n * c / 30); const upto = Math.min(last, Math.floor(C.at / c)); let cnt = 0;
    while (C.done < upto) {
      C.done++; const j = C.top ? C.j1 - C.done : C.j0 + C.done;
      for (let k = 0; k < nz; k++) { const x = this.crackX(C, j, k), y = this.crackX(C, j + 1, k), z = this.crackX(C, j, k + 1), y2 = this.crackX(C, j - 1, k), z2 = this.crackX(C, j, k - 1); const lo = Math.max(0, Math.min(x, y, z, y2, z2)), hi = Math.min(nx - 1, Math.max(x, y, z, y2, z2)); for (let i = lo; i <= hi; i++) { const v = i + nx * (j + ny * k); if (this.owner[v] === b.index && this.integrity[v]) { this.kill(v); cnt++; } } }
      const O = this.bp.origin; toWorld(b.M, O[0] + (C.slice + .5) * c, O[1] + (j + .5) * c, b.com[2] + C.side * this.hull.beam * 0.45 * this.world.random(), a3);
      if (C.done % Math.max(1, Math.round(2.5 / c)) === 0) { this.world.emit('groan', a3, 0.8 + 0.4 * prog); if (cnt) { b.velAt(a3[0], a3[1], a3[2], v3); this.world.scatter(a3, v3, 2, this.bp.cell * 1.5, 1); } }
    }
    if (C.done >= last && !C.noHinge) { if (!this.settling && !this.hingeJob && this.hingeScan !== this.scans) { /* loose pieces of the last break come first */ C.hinged = true; this.beginHinge(b); } return; }
    if (C.done >= n - 1) { toWorld(b.M, this.bp.origin[0] + (C.slice + .5) * c, b.com[1], b.com[2], a3); this.world.emit('break', a3, clamp(b.mass / 5e6, 0.3, 1.5)); this.urgent = true; b.crack = null; b.ratio.fill(0); b.crackT = this.world.time + 1.5; b.parted = (C.slice / this.hull.B) | 0; }
  }
}
export function mixGirder(V) { for (const k of Object.getOwnPropertyNames(Girder.prototype)) if (k !== 'constructor') V.prototype[k] = Girder.prototype[k]; }
