// Wires that part. Every free wire of a ship follows its two ends; when an end goes (its mast falls, the ship breaks between them, the span is stretched or crumples) it parts,
// and what is left whips back and hangs from the end that still holds, lies down on what is below, or falls away. Tables: wireTable.js. Drawing of whole wires: material.js.
import * as THREE from 'three';
import { env } from '../core/env.js';
const SEG = 14, SIDE = 3, MAX = 28, R = Math.random, p1 = [0, 0, 0], p2 = [0, 0, 0];

/** The state of one ship's wires, kept by its view. */
export class Wires {
  constructor(view) {
    const T = this.T = view.g.rig; this.view = view; this.n = T.n; this.state = new Uint8Array(T.n); this.own = new Uint8Array(T.n * 2); this.hold = new Uint8Array(T.n * 2); this.D = new Float32Array(T.n * 16); this.parted = []; this.ver = -1; this.t = 0; this.any = false;
    for (let i = 0; i < T.n; i++) for (let e = 0; e < 3; e++) { this.D[i * 16 + e] = T.a[i * 3 + e]; this.D[i * 16 + 4 + e] = T.b[i * 3 + e]; }
    this.tex = new THREE.DataTexture(this.D, 4, T.n, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true; view.u.uWires.value = this.tex; view.u.uWireN.value = T.n;
  }
  update(dt) { // ten times a second at most, and only on a damaged or bending ship: a hull that bends moves its masts
    const v = this.view, V = v.vessel; this.t += dt; if (this.t < .1 || V.version === this.ver && !(v.deform.on || v.hurt || this.any)) return; const first = this.ver < 0; this.ver = V.version; this.t = 0; if (first && V.bodies.length === 1 && !v.hurt && !v.deform.on) return; this.check();
  }
  end(i, e) { // does this end hold, on which piece, and how far has it moved (written to D)
    const T = this.T, V = this.view.vessel, s = T.sup[i * 2 + e], D = this.D, q = i * 16 + 8 + e * 4, k = i * 2 + e; if (s < 0) { const j = -1 - s, t = T.at[k], r = j * 16 + 8; this.hold[k] = this.state[j] ? 0 : 1; this.own[k] = this.own[j * 2]; for (let a = 0; a < 3; a++) D[q + a] = D[r + a] + (D[r + 4 + a] - D[r + a]) * t; return; }
    const o = V.owner[s], b = V.bodies[o], P = e ? T.b : T.a, x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; this.hold[k] = V.integrity[s] > 40 && b && b.alive !== false ? 1 : 0; this.own[k] = o; this.view.deformPoint(x, y, z, p1); D[q] = p1[0] - x; D[q + 1] = p1[1] - y; D[q + 2] = p1[2] - z;
  }
  check() {
    const T = this.T, D = this.D, V = this.view.vessel, whole = V.bodies.length === 1; let any = false;
    for (let i = 0; i < this.n; i++) { this.end(i, 0); this.end(i, 1); const q = i * 16, h = this.hold[i * 2] && this.hold[i * 2 + 1] && this.own[i * 2] === this.own[i * 2 + 1], l = Math.hypot(D[q + 4] + D[q + 12] - D[q] - D[q + 8], D[q + 5] + D[q + 13] - D[q + 1] - D[q + 9], D[q + 6] + D[q + 14] - D[q + 2] - D[q + 10]) / (T.len[i] || 1), kid = T.sup[i * 2] < 0 || T.sup[i * 2 + 1] < 0, bad = !h || !kid && (l > 1.035 || l < .88);
      if (this.state[i]) { if (whole && h && l > .98 && l < 1.01) this.state[i] = 0; /* repaired */ } else if (bad) { this.state[i] = 1; this.parted.push(i); } if (this.state[i]) any = true; D[q + 3] = this.state[i]; }
    this.any = any; this.tex.needsUpdate = true;
  }
  /** The body that holds end k now, or null. */
  holder(k) { const T = this.T, V = this.view.vessel; let s = T.sup[k]; for (let n = 0; s < 0 && n < 4; n++) { const j = -1 - s; if (this.state[j]) return null; s = T.sup[j * 2]; } if (s < 0 || V.integrity[s] <= 40) return null; const b = V.bodies[V.owner[s]]; return b && b.alive !== false ? b : null; }
  /** Where the wire was, t 0..1 along it, in ship axes with its ends as they are now. */
  at(i, t, out) { const T = this.T, D = this.D, q = i * 16 + 8, n = T.off[i + 1] - T.off[i] - 1, s = t * n, k = Math.min(n - 1, Math.floor(s)), f = s - k, o = (T.off[i] + k) * 3; for (let a = 0; a < 3; a++) out[a] = T.pts[o + a] + (T.pts[o + 3 + a] - T.pts[o + a]) * f + D[q + a] + (D[q + 4 + a] - D[q + a]) * t; return out; }
  dispose() { this.tex.dispose(); }
}

/** The loose ends of all ships: one mesh, at most MAX ropes, the longest first. */
export class LooseWires {
  constructor(G, material) {
    this.G = G; this.L = []; const nv = MAX * (SEG + 1) * SIDE, ix = []; this.pos = new Float32Array(nv * 3); this.nor = new Float32Array(nv * 3); for (let l = 0; l < MAX; l++) for (let s = 0; s < SEG; s++) for (let k = 0; k < SIDE; k++) { const a = (l * (SEG + 1) + s) * SIDE, b = a + SIDE, q = (k + 1) % SIDE; ix.push(a + k, b + k, b + q, a + k, b + q, a + q); }
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(ix); g.setDrawRange(0, 0); this.mesh = new THREE.Mesh(g, material); this.mesh.name = 'loose-wires'; this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.visible = false;
  }
  take(e) { // new breaks of one ship
    const W = e.view.wires, V = e.vessel, T = W.T; W.parted.sort((a, b) => T.len[b] - T.len[a]); let made = 0;
    for (const i of W.parted) { const len = T.len[i]; if (len < 5 || made >= 14) break; const ha = W.hold[i * 2], hb = W.hold[i * 2 + 1], m = T.strands[i] > 1 ? 2 : 1; for (let c = 0; c < m; c++) { const cut = ha && hb ? .3 + .4 * R() : ha ? .75 + .2 * R() : .05 + .2 * R(); if (ha) { this.add(e, W, i, 0, cut, c); made++; } if (hb) { this.add(e, W, i, 1, cut, c); made++; } } }
    W.parted.length = 0;
  }
  add(e, W, i, end, cut, c) {
    const V = e.vessel, k = i * 2 + end, b = V.bodies[W.own[k]]; if (!b) return; const span = end ? 1 - cut : cut, len = W.T.len[i] * span; if (len < 2) return; if (this.L.length >= MAX) { let w = 0; for (let j = 1; j < this.L.length; j++) if (this.L[j].len < this.L[w].len) w = j; if (this.L[w].len > len) return; this.L.splice(w, 1); }
    const Q = { e, W, i, k, b, len, seg: len / SEG, t: 0, acc: 0, off: c * .5, p: new Float64Array((SEG + 1) * 3), o: new Float64Array((SEG + 1) * 3), low: 0, end: 1e9 }, M = b.matrix, v = b.vel || p1.fill(0), h = 1 / 60;
    for (let s = 0; s <= SEG; s++) { const f = s / SEG * span; W.at(i, end ? 1 - f : f, p2); this.world(M, p2, Q.p, s * 3, Q.off); } const p = Q.p, n = SEG * 3, dx = (p[0] - p[n]) / len, dy = (p[1] - p[n + 1]) / len, dz = (p[2] - p[n + 2]) / len, w = (R() - .5) * 8; Q.low = p[1] < p[n + 1] - len * .15 ? 1 : 0; // held at its lower end: it falls down on the ship and is gone soon
    for (let s = 0; s <= SEG; s++) { const f = s / SEG, q = s * 3; for (let a = 0; a < 3; a++) Q.o[q + a] = p[q + a] - ((v[a] || 0) + [dx, dy, dz][a] * 11 * f * f + [dz * w, 3.5 * f, -dx * w][a] * f) * h; } if (Q.low) Q.end = 4 + R() * 2; this.L.push(Q);
  }
  world(M, q, o, j, off = 0) { const x = q[0], y = q[1], z = q[2] + off; o[j] = M[0] * x + M[4] * y + M[8] * z + M[12]; o[j + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; o[j + 2] = M[2] * x + M[6] * y + M[10] * z + M[14]; }
  solid(Q, x, y, z) { const V = Q.e.vessel, bp = V.bp, M = Q.b.matrix, X = x - M[12], Y = y - M[13], Z = z - M[14], c = bp.cell, O = bp.origin, i = Math.floor((M[0] * X + M[1] * Y + M[2] * Z - O[0]) / c), j = Math.floor((M[4] * X + M[5] * Y + M[6] * Z - O[1]) / c), k = Math.floor((M[8] * X + M[9] * Y + M[10] * Z - O[2]) / c); if (i < 0 || j < 0 || k < 0 || i >= bp.nx || j >= bp.ny || k >= bp.nz) return false; const v = i + bp.nx * (j + bp.ny * k); return bp.mat[v] > 0 && V.integrity[v] > 0 && V.bodies[V.owner[v]] === Q.b; }
  sim(Q, dt) {
    const { p, o, W, k } = Q, sea = this.G.ocean, wx = Math.cos(env.windDir || 0) * (env.wind || 0), wz = Math.sin(env.windDir || 0) * (env.wind || 0), h = 1 / 60; Q.t += dt; Q.acc = Math.min(.05, Q.acc + dt); if (!Q.free) { const b = W.holder(k); if (b) Q.b = b; /* the wreck broke again: it goes with the piece its end is on */ if (!b || !W.state[Q.i]) { Q.free = true; Q.end = Math.min(Q.end, Q.t + 2.5); } }
    while (Q.acc >= h) { Q.acc -= h; const lvl = sea.heightAt(p[SEG * 3], p[SEG * 3 + 2]);
      for (let s = Q.free ? 0 : 1; s <= SEG; s++) { const q = s * 3, wet = p[q + 1] < lvl, dr = wet ? .9 : .992; for (let a = 0; a < 3; a++) { const v = (p[q + a] - o[q + a]) * dr; o[q + a] = p[q + a]; p[q + a] += v; } p[q + 1] -= (wet ? 1.5 : 9.81) * h * h; if (!wet) { p[q] += wx * .035 * h * h; p[q + 2] += wz * .035 * h * h; } }
      if (!Q.free) { W.at(Q.i, k & 1 ? 1 : 0, p2); this.world(Q.b.matrix, p2, p, 0, Q.off); }
      for (let it = 0; it < 10; it++) for (let s = 0; s < SEG; s++) { const i = s * 3, j = i + 3, x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2], L = Math.hypot(x, y, z) || 1, pin = !s && !Q.free, e = (L - Q.seg) / L * (pin ? 1 : .5); if (!pin) { p[i] += x * e; p[i + 1] += y * e; p[i + 2] += z * e; } p[j] -= x * e; p[j + 1] -= y * e; p[j + 2] -= z * e; }
      for (let s = 2; s <= SEG; s++) { const q = s * 3; if (this.solid(Q, p[q], p[q + 1], p[q + 2])) { if (!this.solid(Q, p[q], o[q + 1], p[q + 2])) { p[q + 1] = o[q + 1]; o[q] += (p[q] - o[q]) * .6; o[q + 2] += (p[q + 2] - o[q + 2]) * .6; } else { o[q] = p[q]; o[q + 1] = p[q + 1]; o[q + 2] = p[q + 2]; } } } // lies on decks and against walls; a point caught inside plating goes along with the rope
      for (let s = 0; s < SEG; s++) { const i = s * 3, j = i + 3, x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2], L = Math.hypot(x, y, z), m = Q.seg * 1.04; if (L > m) { const e = 1 - m / L; p[j] -= x * e; p[j + 1] -= y * e; p[j + 2] -= z * e; o[j] -= x * e; o[j + 1] -= y * e; o[j + 2] -= z * e; } } // steel does not stretch, however fast the wreck moves
    }
  }
  tube(l, Q, r0) { const P = Q.p, cp = env.u.uCamPos.value, px = this.px * Math.hypot(P[0] - cp.x, P[1] - cp.y, P[2] - cp.z), k0 = Math.max(0, Math.min(1, (Q.end - Q.t) / .6)), r = Math.max(r0, px * .5) * k0; let o = l * (SEG + 1) * SIDE * 3; // never thinner than the ship's own wires are drawn
    for (let s = 0; s <= SEG; s++) { const i = Math.max(0, s - 1) * 3, j = Math.min(SEG, s + 1) * 3, q = s * 3; let x = P[j] - P[i], y = P[j + 1] - P[i + 1], z = P[j + 2] - P[i + 2]; const L = Math.hypot(x, y, z) || 1; x /= L; y /= L; z /= L; let ax = z, az = -x, h = Math.hypot(ax, az); if (h < .05) { ax = 1; az = 0; h = 1; } ax /= h; az /= h; const bx = y * az, by = z * ax - x * az, bz = -y * ax;
      for (let k = 0; k < SIDE; k++) { const w = k / SIDE * 6.2832, c = Math.cos(w), t = Math.sin(w), X = ax * c + bx * t, Y = by * t, Z = az * c + bz * t; this.nor[o] = X; this.pos[o++] = P[q] + X * r; this.nor[o] = Y; this.pos[o++] = P[q + 1] + Y * r; this.nor[o] = Z; this.pos[o++] = P[q + 2] + Z * r; } } }
  update(dt, camera, vessels) {
    for (const e of vessels) if (e.view.wires?.parted.length) this.take(e); const L = this.L; if (!L.length) { this.mesh.visible = false; return; } this.px = 2 / (camera.projectionMatrix.elements[5] * Math.max(400, env.u.uResolution.value.y));
    for (let i = L.length; i--;) { const Q = L[i]; if (Q.t > Q.end || !vessels.includes(Q.e) || Q.e.view.wires !== Q.W || !(Math.abs(Q.p[SEG * 3 + 1]) < 1e5)) { L.splice(i, 1); continue; } if (dt > 0) this.sim(Q, dt); } for (let i = 0; i < L.length; i++) this.tube(i, L[i], .02);
    this.geo.setDrawRange(0, L.length * SEG * SIDE * 6); this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = true; this.mesh.visible = L.length > 0;
  }
  clear() { this.L.length = 0; this.mesh.visible = false; }
}
