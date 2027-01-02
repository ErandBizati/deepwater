// Window glass and pressure waves, for every yield. No window is an object: the facade shader asks for each one how strong the wave was that has passed it, and the same small sum here answers for bullets.
// While a front runs it is a uniform, so every pane goes in the picture in which the wave gets to it. When it has run through, its strength is baked into a map of the town (8 m cells), a few rows per picture: far districts cost nothing.
import * as THREE from 'three'; import { HM, cityU } from './material.js'; import { SHATTER, FRONTS as N } from './shatterGlsl.js';
const NX = 512, NZ = 768, R = Math.random, smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, SX = HM.X1 - HM.X0, SZ = HM.Z1 - HM.Z0;
export class Shatter {
  constructor(city) { this.city = city; this.a = new Uint8Array(NX * NZ * 4); this.tex = new THREE.DataTexture(this.a, NX, NZ, THREE.RGBAFormat, THREE.UnsignedByteType); this.tex.needsUpdate = true; cityU.uPaneT.value = this.tex; this.run = []; this.bake = []; this.seen = new WeakSet(); this.on = false; }
  clear() { this.run.length = this.bake.length = 0; cityU.uFrontN.value = 0; if (this.on) { this.a.fill(0); this.tex.clearUpdateRanges(); this.tex.needsUpdate = true; } this.on = false; for (const f of this.city.G.world?.fronts || []) this.seen.add(f); }
  /** A front of the world: { x, y, z, r, peakAt(r) }. */
  front(f) { if (this.seen.has(f)) return; this.seen.add(f); let a = 0, b = 1; while (b < 4e5 && f.peakAt(b) > SHATTER.pa) b *= 2; if (b === 1) return; a = b / 2; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (f.peakAt(m) > SHATTER.pa) a = m; else b = m; } this.start(f.x, f.y, f.z, b, f); }
  /** An explosion without a front of its own; reach: where half the panes would go. */
  bang(p, reach) { for (const f of this.city.G.world?.fronts || []) if (Math.hypot(f.x - p[0], f.z - p[2]) < 6 + reach * .2) return; this.start(p[0], p[1], p[2], reach, null); }
  start(x, y, z, Rb, f) {
    const far = Rb / SHATTER.crack[0], dx = Math.max(HM.X0 - x, 0, x - HM.X1), dz = Math.max(HM.Z0 - z, 0, z - HM.Z1); if (Rb < 2 || Math.hypot(dx, dz) > far) return; const w = { x, y, z, Rb, f, r: 0, far, end: 0, near: null }; let e = 0; for (const X of [HM.X0, HM.X1]) for (const Z of [HM.Z0, HM.Z1]) e = Math.max(e, Math.hypot(X - x, Z - z, 200)); w.end = Math.min(far, e);
    const c = this.city.cam; if (c && Math.hypot(x - c.x, z - c.z) < far + SHATTER.near) { w.near = this.city.near(c.x, c.z, SHATTER.near).filter(b => !b.gone && !b.open).map(b => ({ b, d: Math.hypot(b.x - x, b.z - z) - Math.min(b.W, b.D) / 2, c: Math.hypot(b.x - c.x, b.z - c.z) })).sort((p, q) => p.c - q.c).slice(0, SHATTER.houses).sort((p, q) => p.d - q.d); }
    if (this.run.length >= N) this.done(this.run.shift()); /* more waves than places: the oldest is taken as through */ this.run.push(w); this.on = true;
  }
  done(w) { const r = w.far, cz = SZ / NZ; w.row = Math.max(0, Math.floor((w.z - r - HM.Z0) / cz)); w.last = Math.min(NZ - 1, Math.floor((w.z + r - HM.Z0) / cz)); this.bake.push(w); }
  step(dt) {
    if (!this.on) return; for (const w of this.run) { w.r = w.f && !w.f.done ? Math.max(w.r, w.f.r) : w.r + 345 * dt; const L = w.near; while (L?.length && L[0].d < w.r) this.shower(w, L.shift()); }
    let left = SHATTER.rows; while (left > 0 && this.bake.length) { const w = this.bake[0], cx = SX / NX, cz = SZ / NZ, i0 = Math.max(0, Math.floor((w.x - w.far - HM.X0) / cx)), i1 = Math.min(NX - 1, Math.floor((w.x + w.far - HM.X0) / cx)); for (; left > 0 && w.row <= w.last; w.row++, left--) { const Z = HM.Z0 + (w.row + .5) * cz - w.z; let hit = false; for (let i = i0, o = (w.row * NX + i0) * 4; i <= i1; i++, o += 4) { const X = HM.X0 + (i + .5) * cx - w.x, r = Math.hypot(X, Z, w.y - 12), v = Math.min(255, w.Rb / Math.max(1, r) * 102 | 0); if (v <= this.a[o + 2] || v < 40) continue; const l = Math.hypot(X, Z) || 1; this.a[o] = 127.5 + 127 * X / l; this.a[o + 1] = 127.5 + 127 * Z / l; this.a[o + 2] = v; hit = true; } if (hit) { this.tex.addUpdateRange((w.row * NX + i0) * 4, (i1 - i0 + 1) * 4); this.tex.needsUpdate = true; } } if (w.row > w.last) { w.baked = true; this.bake.shift(); } }
    const M = this.run; for (let i = M.length - 1; i >= 0; i--) { const w = M[i]; if (w.baked) M.splice(i, 1); else if (w.r > w.end && w.row === undefined) this.done(w); } this.uniforms();
  }
  uniforms() { const L = this.run.slice(-N); cityU.uFrontN.value = L.length; L.forEach((w, i) => { cityU.uFront.value[i].set(w.x, w.y, w.z, w.r); cityU.uFrontB.value[i].set(w.Rb, 0, 0, 0); }); }
  /** What a pane is after all that has passed: 0 whole, 1 cracked, 2 out. p its middle, n the way it faces, h its own number 0..1. The shader's paneLoss(). */
  state(x, y, z, nx, nz, h) {
    if (!this.on) return 0; let v = 0; const i = Math.floor((x - HM.X0) / SX * NX), k = Math.floor((z - HM.Z0) / SZ * NZ); if (i >= 0 && k >= 0 && i < NX && k < NZ) { const o = (k * NX + i) * 4; v = this.a[o + 2] / 102; if (v && nx * (this.a[o] / 127.5 - 1) + nz * (this.a[o + 1] / 127.5 - 1) > .05) v *= SHATTER.back; }
    for (const w of this.run) { const X = x - w.x, Y = y - w.y, Z = z - w.z, r = Math.hypot(X, Y, Z) || 1; if (r > w.r) continue; let q = w.Rb / Math.max(1, r); if ((nx * X + nz * Z) / r > .05) q *= SHATTER.back; v = Math.max(v, q); } return h < smooth(...SHATTER.out, v) ? 2 : h < smooth(...SHATTER.crack, v) ? 1 : 0;
  }
  /** The same for a window that facade.js found: b its house, f its side. */
  at(b, f, win) { if (!this.on) return 0; const c = Math.cos(b.yaw), s = Math.sin(b.yaw), x = win.c[0] - b.W / 2, z = win.c[2] - b.D / 2, nx = f === 0 ? -1 : f === 1 ? 1 : 0, nz = f === 2 ? -1 : f === 3 ? 1 : 0; return this.state(b.x + c * x + s * z, b.y + win.c[1], b.z - s * x + c * z, c * nx + s * nz, -s * nx + c * nz, win.n); }
  /** Glass one can see fly: into the rooms on the side of the blast, out into the street on the other. */
  shower(w, q) {
    const b = q.b, D = this.city.destroy; if (b.gone || !D) return; const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = (b.x - w.x), dz = (b.z - w.z), l = Math.hypot(dx, dz) || 1, v0 = w.Rb / Math.max(1, q.d); let n = 0; for (let f = 0; f < 4; f++) { const nx = f === 0 ? -1 : f === 1 ? 1 : 0, nz = f === 2 ? -1 : f === 3 ? 1 : 0, X = c * nx + s * nz, Z = -s * nx + c * nz, face = X * dx / l + Z * dz / l, v = v0 * (face > .05 ? SHATTER.back : 1); if (R() > smooth(...SHATTER.out, v)) continue; for (let i = 0; i < 3; i++) { const u = R() - .5, y = Math.min(b.H - 1, 1.6 + R() * 14), h = f < 2 ? b.W / 2 : b.D / 2, a = f < 2 ? b.D : b.W, sp = Math.min(16, 3 + v * 4), out = face > .05 ? .5 : -.3; D.glass([b.x + X * (h + out) - Z * u * a, b.y + y, b.z + Z * (h + out) + X * u * a], dx / l * sp, dz / l * sp, 5); n++; } }
    if (n) D.emit('glass', [b.x - dx / l * b.W * .5, b.y + 3, b.z - dz / l * b.D * .5], Math.min(1.5, .4 + v0 * .3), null, null);
  }
}
