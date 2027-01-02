// What bend.js works out, on the picture: a table of the displacements of all open houses that the vertex shader reads, and torn floor plates that swing down on the steel that still holds them.
import * as THREE from 'three'; import { STRIDE as S } from './material.js'; import { toLocal, toWorld } from '../sim/math.js';
const W = 512, H = 256, SLOTS = 63, G = 9.81, R = Math.random, l3 = [0, 0, 0], w3 = [0, 0, 0], d3 = [0, 0, 0];
/** Row 0 holds four texels per slot: place and turn; cell size and first row; nodes per side; half width and depth. Below it the nodes, xyz in metres. A row of a pool names its slot in the fraction of its body number (slot / 64). */
export class BendMap {
  constructor() { this.a = new Float32Array(W * H * 4); this.tex = new THREE.DataTexture(this.a, W, H, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true; this.free = []; this.used = new Uint8Array(H); this.used[0] = 1; for (let i = SLOTS; i > 0; i--) this.free.push(i); }
  /** A number for this house; its nodes get room once it gives. 0: none left, it is drawn unbent. */
  take(L) { L.slot = this.free.pop() || 0; L.bendRow = 0; if (L.slot) this.a.fill(0, L.slot * 16, L.slot * 16 + 16); return L.slot; }
  drop(L) { if (!L.slot) return; this.a.fill(0, L.slot * 16, L.slot * 16 + 16); this.row(0); if (L.bendRow) this.used.fill(0, L.bendRow, L.bendRow + L.bendN); this.free.push(L.slot); L.slot = L.bendRow = 0; }
  row(r) { this.tex.addUpdateRange(r * W * 4, W * 4); this.tex.needsUpdate = true; }
  place(L) {
    const st = L.st, B = st.bend, n = Math.ceil(B.n / W); let r = 0; for (let i = 1, f = 0; i < H; i++) { f = this.used[i] ? 0 : f + 1; if (f === n) { r = i - n + 1; break; } } if (!r) return false; this.used.fill(1, r, r + n); this.a.fill(0, r * W * 4, (r + n) * W * 4); L.bendRow = r; L.bendN = n; L.bendAt = -1;
    const b = L.b; this.a.set([b.x, b.y, b.z, b.yaw, st.bx, st.by, st.bz, r, B.X, B.Y, B.Z, 0, b.W / 2, b.D / 2, 0, 0], L.slot * 16); this.row(0); for (let i = r; i < r + n; i++) this.row(i); return true;
  }
  /** The solver works in steps of .08 s and more; the picture follows smoothly. */
  update(dt, live) {
    const k = 1 - Math.exp(-dt * 9), a = this.a; for (const L of live) { const B = L.st.bend; if (!L.slot || !B || B.max < .01 || !L.bendRow && !this.place(L) || L.bendAt === B.version) continue; const d = B.d, o = L.bendRow * W * 4; let still = true; for (let q = 0; q < L.bendN; q++) { const e = Math.min(B.n, (q + 1) * W); let hit = false; for (let n = q * W; n < e; n++) for (let c = 0; c < 3; c++) { const p = o + n * 4 + c, v = d[n * 3 + c] - a[p]; if (v === 0) continue; if (Math.abs(v) < .002) a[p] += v; else { a[p] += v * k; still = false; } hit = true; } if (hit) this.row(L.bendRow + q); } if (still) L.bendAt = B.version; }
  }
}
/** Swinging plates at once; share that lets go later on, and when (s) */
export const HANG = { max: 60, drop: .3, wait: [4, 70] };
export class Hang {
  constructor(D) { this.D = D; this.list = []; this.M = new Float64Array(16); this.t = 0; }
  clear() { this.list.length = 0; } drop(L) { this.list = this.list.filter(h => { if (h.L !== L) return true; this.D.freeB.push(h.id); return false; }); }
  add(L, p) {
    const D = this.D, st = L.st, { nx, bx, by, bz } = st, A = st.L; if (this.list.length >= HANG.max || D.freeB.length < 40) return false; const id = D.freeB.pop(), f = p.f, at = c => { const m = c % A; return f < 2 ? m % nx : (m / nx) | 0; }, e = f < 2 ? bx : bz, h0 = at(p.on[0]) + (f & 1 ? 0 : 1), j = (p.cells[0] / A) | 0; let deep = 1, u = 0, below = false; for (const c of p.cells) { deep = Math.max(deep, Math.abs(at(c) - at(p.on[0]))); const m = c % A; u += (f < 2 ? (m / nx) | 0 : m % nx) + .5; if (st.body[c - A] === 0 && st.slab[c - A]) below = true; }
    for (const c of p.cells) { const P = L.parts[c]; if (!P) continue; for (let q = 0; q < P.length; q += 3) { const pool = D.pool[P[q]], o = P[q + 1] * S, d = pool.data; if (!P.moved) { toLocal(L.M, d[o], d[o + 1], d[o + 2], l3); d[o] = l3[0]; d[o + 1] = l3[1]; d[o + 2] = l3[2]; d[o + 3] -= L.b.yaw; } if (P[q + 2] !== 1) d[o + 4] = 0; /* what stood on it has slid off */ d[o + 15] = id + (L.slot || 0) / 64; D.touch(pool, P[q + 1]); } P.moved = true; }
    u = u / p.cells.length * (f < 2 ? bz : bx); const len = deep * e, most = below ? Math.asin(Math.min(1, Math.max(.1, (by - .45) / len))) : 1.52, h = { L, id, cells: p.cells, on: p.on, f, H: f < 2 ? [h0 * e, j * by - .14, u] : [u, j * by - .14, h0 * e], len, th: .02, w: .1, to: Math.min(most, .55 + .95 * R()), most, t: 0, off: R() < HANG.drop ? HANG.wait[0] + (HANG.wait[1] - HANG.wait[0]) * R() ** 2 : 1e9, still: false }; this.list.push(h); this.pose(h);
    for (let i = 0; i < 3 * p.cells.length; i++) { toWorld(L.M, h.H[0] + (R() - .5) * bx, h.H[1] - .2, h.H[2] + (R() - .5) * bz, w3); D.chunk(w3[0], w3[1], w3[2], R() * 2 - 1, -R(), R() * 2 - 1, .1 + .35 * R(), L.b, 0); } D.emit('groan', w3, .5, null, L.b); return true;
  }
  /** Building matrix times a turn about the hinge: the free edge goes down. */
  pose(h) {
    const { L, f } = h, m = L.M, c = Math.cos(h.th), s = Math.sin(h.th) * (f & 1 ? 1 : -1), M = this.M; let [x, y, z] = h.H; const B = L.st.bend; if (B?.max > .01) { B.at(x, y, z, d3); x += d3[0]; y += d3[1]; z += d3[2]; }
    const r = f < 2 ? [c, s, 0, -s, c, 0, 0, 0, 1] : [1, 0, 0, 0, c, -s, 0, s, c]; for (let q = 0; q < 3; q++) for (let i = 0; i < 3; i++) M[q * 4 + i] = m[i] * r[q * 3] + m[4 + i] * r[q * 3 + 1] + m[8 + i] * r[q * 3 + 2]; toWorld(m, x, y, z, w3); for (let i = 0; i < 3; i++) M[12 + i] = w3[i] - M[i] * x - M[4 + i] * y - M[8 + i] * z; M[3] = M[7] = M[11] = 0; M[15] = 1; this.D.bodyA.set(M, h.id * 16); this.D.bodyDirty = true;
  }
  step(dt) {
    const D = this.D; let gone = false; for (const h of this.list) { h.t += dt; if (!h.still) { const a = 1.5 * G / h.len; h.w += (a * Math.cos(h.th) - a * Math.cos(h.to) * h.th / h.to - 1.5 * h.w) * dt; h.th += h.w * dt; if (h.th > h.most) { h.th = h.most; h.w *= -.18; } if (h.t > 6 && Math.abs(h.w) < .01) h.still = true; this.pose(h); }
      const st = h.L.st; if (h.t < h.off && h.on.some(c => st.body[c] === 0 && st.slab[c])) continue; h.gone = gone = true; this.pose(h); const s = D.collapse.add(st, h.cells, this.M, null); s.L = h.L; s.bid = h.id; D.write(s, 1); D.emit('groan', s.pos, .5, null, h.L.b); }
    if (gone) this.list = this.list.filter(h => !h.gone);
  }
}
