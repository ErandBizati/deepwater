// Live changes to the land. One height array serves everybody (heightAt, the ocean's depth, physics); this keeps the pictures of it in step:
// height texture, slope map, cover maps, culling boxes, plants. Tiles are copied before their first change, so a reset is exact.
import * as THREE from 'three';
import { RES, CELL, ORIGIN_X, ORIGIN_Z, DEEP } from './layout.js';
const TB = 6, TS = 1 << TB, NT = RES >> TB, C = RES / 2, clamp = (x, a, b) => x < a ? a : x > b ? b : x, ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
// value noise from a table (repeats after 256 cells)
const NTAB = new Float32Array(65536); { let q = 0x2f6e2b1; for (let i = 0; i < 65536; i++) { q ^= q << 13; q ^= q >>> 17; q ^= q << 5; NTAB[i] = (q >>> 0) / 4294967296; } }
const h2 = (x, y) => NTAB[(y & 255) << 8 | x & 255], vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), a = h2(i, j), b = h2(i + 1, j), c = h2(i, j + 1), d = h2(i + 1, j + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
export const landNoise = (x, y) => vn(x, y) * .55 + vn(x * 2.1 + 7, y * 2.1) * .28 + vn(x * 4.3, y * 4.3 + 3) * .17 - .5;
export const LIMITS = { min: DEEP - 25, max: 420 };
/** shapes for edit({ kind }): (old height, q = distance / radius 0..1, x, z, o) -> new height. o.amount in metres */
const KINDS = {
  raise: (h, q, x, z, o) => h + o.amount * (1 - q * q) ** 2, lower: (h, q, x, z, o) => h - o.amount * (1 - q * q) ** 2,
  flatten: (h, q, x, z, o) => h + (o.level - h) * Math.min(1, o.amount) * (1 - ss(.7, 1, q)),
  ridge: (h, q, x, z, o) => h + o.amount * (1 - q) ** 1.4 * (.55 + 1.1 * (1 - Math.abs(2 * vn(x * .021 + 5, z * .021) - 1)) + .5 * landNoise(x * .09, z * .09)) * (1 - ss(.9, 1, q)),
  crater: (h, q, x, z, o) => { const n = 1 + .22 * landNoise(x * .35 / Math.max(1, o.r * .08), z * .35 / Math.max(1, o.r * .08)), p = q * 1.7 * n; return h + o.amount * (p < 1 ? -(1 - p * p) + .24 * ss(.72, 1, p) : .24 * Math.exp(-(((p - 1) / .28) ** 2)) * (1 - ss(1.45, 1.7, p))); },
  channel: (h, q, x, z, o) => Math.min(h, h + (o.level - h) * (1 - ss(.45, 1, q)) * Math.min(1, o.amount)),
  /** a cone o.amount metres above the sea (or the ground it stands on), crater on top, gullies down the flanks; o.sunk = how far it still has to rise. In deep water a steep foot carries it, so that o.r is its width on the sea bed */
  volcano: (h, q, x, z, o) => { const b = o.base ?? h, wet = b < -2, e = wet ? .72 : 1, dx = x - o.x, dz = z - o.z, p = q / e * (1 + .10 * landNoise(x * 9 / o.r, z * 9 / o.r)), H = o.amount, w = .16; let y;
    const flank = Math.max(0, 1 - Math.max(p, w)) ** 1.55, rimH = (1 - w) ** 1.55, a = Math.atan2(dz, dx), g = Math.abs(Math.sin(a * 5.5 + 1.3 * Math.sin(a * 2 + 1) + p * 2.2)) + .45 * Math.abs(Math.sin(a * 13 + p * 5));
    y = H * flank / rimH; y -= H * .085 * (1 - g / 1.45) * ss(w, .4, p) * (1 - ss(.75, 1, p)); y += H * .05 * landNoise(x * 22 / o.r, z * 22 / o.r) * (1 - ss(.8, 1, p)); if (p < w) y -= H * .24 * (1 - (p / w) ** 2.4);
    if (wet) { y = p < 1 ? y - 1 * p : b + (-1 - b) * (1 - ss(1, 1 / e, p)) ** 1.3; y = b + (y - b) * (1 - o.sunk / o.full); } else { const g0 = q > .6 && h < b && o.first ? Math.min(b, o.first(x, z)) : b; y = b + (g0 - b) * ss(.6, 1, q) + y - (p < 1 ? o.sunk * flank / rimH : 0); }
    return Math.max(h, y); },
  island: (h, q, x, z, o) => { const p = clamp(q * (1 + .35 * landNoise(x * .02, z * .02)), 0, 1), y = o.level * (1 - ss(.30, .62, p)) * (.75 + .6 * vn(x * .03, z * .03)) + 1.1 * (1 - ss(.45, .66, p)) - (p > .6 ? (p - .6) * 60 : 0); return Math.max(h, h + (y - h) * Math.min(1, o.amount)); },
};
export class Edits {
  constructor(T) { this.T = T; this.saved = new Map(); this.version = 0; this.subs = []; this.dirty = null; this.look = null; this.gl = T.renderer.getContext(); this.tmp = new Float32Array(1024); this.jobs = []; }
  onEdit(fn) { this.subs.push(fn); return () => { const i = this.subs.indexOf(fn); if (i >= 0) this.subs.splice(i, 1); }; }
  keep(x0, y0, x1, y1) { const { height: H, mask: M, cover: K } = this.T; for (let b = y0 >> TB; b <= y1 - 1 >> TB; b++) for (let a = x0 >> TB; a <= x1 - 1 >> TB; a++) { const id = b * NT + a; if (this.saved.has(id)) continue; const h = new Float32Array(TS * TS), m = new Uint8Array(TS * TS * 4), c = new Uint8Array(TS * TS); for (let j = 0; j < TS; j++) { const o = ((b << TB) + j) * RES + (a << TB); h.set(H.subarray(o, o + TS), j * TS); m.set(M.subarray(o * 4, (o + TS) * 4), j * TS * 4); } for (let j = 0; j < TS / 2; j++) { const o = ((b << TB) / 2 + j) * C + (a << TB) / 2; c.set(K.subarray(o * 4, (o + TS / 2) * 4), j * TS * 2); } this.saved.set(id, { h, m, c }); } }
  /** the ground as it was when the game began */
  first(i, j) { const t = this.saved.get((j >> TB) * NT + (i >> TB)); return t ? t.h[(j & TS - 1) * TS + (i & TS - 1)] : this.T.height[j * RES + i]; }
  firstAt(x, z) { const u = clamp((x - ORIGIN_X) / CELL - .5, 0, RES - 1.001), v = clamp((z - ORIGIN_Z) / CELL - .5, 0, RES - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, a = this.first(i, j), b = this.first(i + 1, j), c = this.first(i, j + 1), d = this.first(i + 1, j + 1); return (a + (b - a) * f) * (1 - g) + (c + (d - c) * f) * g; }
  rect(x, z, r) { const f = (v, o) => (v - o) / CELL - .5, x0 = clamp(Math.floor(f(x - r, ORIGIN_X)), 1, RES - 2), x1 = clamp(Math.ceil(f(x + r, ORIGIN_X)) + 1, 1, RES - 2), y0 = clamp(Math.floor(f(z - r, ORIGIN_Z)), 1, RES - 2), y1 = clamp(Math.ceil(f(z + r, ORIGIN_Z)) + 1, 1, RES - 2); return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null; }
  /** { x, z, r, kind | fn(h, q, x, z), amount, level?, cover?: { lawn, paved, soot, soil, veg, rock: 0..1 target, k: strength }, plants?: 'keep' | 'clear' }. Heights change at once, the picture with the next frame. */
  edit(o) {
    const T = this.T, R = T.isReady && Number.isFinite(o.x + o.z + o.r) && o.r > 0 ? this.rect(o.x, o.z, o.r) : null; if (!R) return false; o = { amount: 1, level: 0, sunk: 0, ...o }; const [x0, y0, x1, y1] = R, H = T.height; this.keep(x0, y0, x1, y1); let top = 0;
    if (o.kind === 'smooth') { const w = x1 - x0, n = w * (y1 - y0), S = this.tmp.length < n ? this.tmp = new Float32Array(n * 2) : this.tmp, k = Math.min(1, o.amount); for (let j = y0, p = 0; j < y1; j++) for (let i = x0; i < x1; i++, p++) { const a = j * RES + i; S[p] = (H[a - 1] + H[a + 1] + H[a - RES] + H[a + RES]) * .15 + (H[a - RES - 1] + H[a - RES + 1] + H[a + RES - 1] + H[a + RES + 1]) * .1; }
      for (let j = y0, p = 0; j < y1; j++) for (let i = x0; i < x1; i++, p++) { const q = Math.hypot(ORIGIN_X + (i + .5) * CELL - o.x, ORIGIN_Z + (j + .5) * CELL - o.z) / o.r; if (q < 1) { const a = j * RES + i, d = (S[p] - H[a]) * k * (1 - ss(.5, 1, q)); H[a] += d; top = Math.max(top, Math.abs(d)); } } }
    else { const fn = o.fn || KINDS[o.kind]; if (fn) for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const x = ORIGIN_X + (i + .5) * CELL, z = ORIGIN_Z + (j + .5) * CELL, q = Math.hypot(x - o.x, z - o.z) / o.r; if (q >= 1) continue; const a = j * RES + i, v = fn(H[a], q, x, z, o); if (!Number.isFinite(v)) continue; const w = clamp(v, LIMITS.min, LIMITS.max); top = Math.max(top, Math.abs(w - H[a])); H[a] = w; } }
    if (o.cover) this.paint(o, R); if (o.plants !== 'keep' || top) T.flora?.follow(T, this, o.x, o.z, o.r, o.plants === 'clear' ? o.bare ?? 1 : 0, o.kind);
    this.mark(R, !!o.cover, top > 0); return true;
  }
  /** The same as edit() for big shapes (a volcano, a nuclear crater): worked out a few milliseconds per frame, then applied in one go. done() runs after it. */
  later(o, done) { this.jobs.push([this.big({ amount: 1, level: 0, sunk: 0, ...o }), done]); }
  *big(o) {
    const T = this.T, R = T.isReady && Number.isFinite(o.x + o.z + o.r) && o.r > 0 ? this.rect(o.x, o.z, o.r) : null, fn = o.fn || KINDS[o.kind]; if (!R || !fn) return; const [x0, y0, x1, y1] = R, w = x1 - x0, H = T.height, D = new Float32Array(w * (y1 - y0)), rows = Math.max(2, Math.ceil(9000 / w)); let top = 0; yield;
    for (let j = y0; j < y1; j++) { for (let i = x0; i < x1; i++) { const x = ORIGIN_X + (i + .5) * CELL, z = ORIGIN_Z + (j + .5) * CELL, q = Math.sqrt((x - o.x) ** 2 + (z - o.z) ** 2) / o.r; if (q >= 1) continue; const a = j * RES + i, v = fn(H[a], q, x, z, o); if (v === v) { const d = clamp(v, LIMITS.min, LIMITS.max) - H[a]; D[(j - y0) * w + i - x0] = d; top = Math.max(top, Math.abs(d)); } } if ((j - y0) % rows === rows - 1) yield; }
    // changes are kept as differences, so a shell that lands meanwhile is not lost
    if (o.cover) for (let j = y0; j < y1; j += rows * 2) { this.keep(x0, j, x1, Math.min(y1, j + rows * 2)); this.paint(o, [x0, j & ~1, x1, Math.min(y1, (j & ~1) + rows * 2)]); yield; }
    this.keep(x0, y0, x1, y1); for (let j = y0, p = 0; j < y1; j++) for (let i = x0, a = j * RES + x0; i < x1; i++, a++, p++) if (D[p]) H[a] = clamp(H[a] + D[p], LIMITS.min, LIMITS.max);
    T.flora?.follow(T, this, o.x, o.z, o.r, o.plants === 'clear' ? o.bare ?? 1 : 0, o.kind); this.mark(R, !!o.cover, top > 0);
  }
  work(ms = 4) { const t = performance.now(); while (this.jobs.length && performance.now() - t < ms) { const j = this.jobs[0]; if (j[0].next().done) { if (this.jobs[0] === j) this.jobs.shift(); j[1]?.(); } } }
  paint(o, [x0, y0, x1, y1]) {
    const { mask: M, cover: K } = this.T, c = o.cover, k0 = c.k ?? 1, edge = c.edge ?? .55, to = (A, i, v, k) => { A[i] = Math.round(A[i] + (v * 255 - A[i]) * k); }, w = (x, z) => { const q = Math.hypot(x - o.x, z - o.z) / o.r; return q >= 1 ? 0 : q + .18 < edge ? k0 : k0 * (1 - ss(edge, 1, q + .35 * landNoise(x * .16, z * .16))); };
    if (c.veg !== undefined || c.rock !== undefined || c.life !== undefined) for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const k = w(ORIGIN_X + (i + .5) * CELL, ORIGIN_Z + (j + .5) * CELL); if (!k) continue; const p = (j * RES + i) * 4; if (c.rock !== undefined) to(M, p, c.rock, k); if (c.veg !== undefined) to(M, p + 1, c.veg, k); if (c.life !== undefined) { to(M, p + 2, c.life, k); to(M, p + 3, c.life, k); } }
    for (let j = y0 >> 1; j <= y1 - 1 >> 1; j++) for (let i = x0 >> 1; i <= x1 - 1 >> 1; i++) { const k = w(ORIGIN_X + (i + .5) * CELL * 2, ORIGIN_Z + (j + .5) * CELL * 2); if (!k) continue; const p = (j * C + i) * 4; if (c.lawn !== undefined) to(K, p, c.lawn, k); if (c.paved !== undefined) to(K, p + 1, c.paved, k); if (c.soot !== undefined) K[p + 2] = Math.max(K[p + 2], c.soot * k * 255); if (c.soil !== undefined) K[p + 3] = c.soil ? Math.max(K[p + 3], c.soil * k * 255) : K[p + 3] * (1 - k); if (c.clean) K[p + 2] *= 1 - k; }
  }
  mark(R, look, shape = true) { const add = (d, r) => d ? [Math.min(d[0], r[0]), Math.min(d[1], r[1]), Math.max(d[2], r[2]), Math.max(d[3], r[3])] : r.slice(); if (shape) this.dirty = add(this.dirty, R); if (look) this.look = add(this.look, R); }
  sub(tex, n, r, data, fmt, type, ch) { // straight from the big array into a part of the texture
    const gl = this.gl, S = this.T.renderer.state, t = this.T.renderer.properties.get(tex).__webglTexture; if (!t) return; S.activeTexture(gl.TEXTURE0); S.bindTexture(gl.TEXTURE_2D, t);
    const put = (k, v) => S.pixelStorei ? S.pixelStorei(k, v) : gl.pixelStorei(k, v); put(gl.UNPACK_FLIP_Y_WEBGL, false); put(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); put(gl.UNPACK_ALIGNMENT, 4); put(gl.UNPACK_ROW_LENGTH, n); put(gl.UNPACK_SKIP_PIXELS, 0); put(gl.UNPACK_SKIP_ROWS, 0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, r[0], r[1], r[2] - r[0], r[3] - r[1], fmt, type, data, (r[1] * n + r[0]) * ch); put(gl.UNPACK_ROW_LENGTH, 0); if (tex.generateMipmaps) gl.generateMipmap(gl.TEXTURE_2D);
  }
  /** once a frame: brings textures, culling and listeners up to date */
  flush() {
    this.work();
    const T = this.T, gl = this.gl, d = this.dirty, l = this.look; if (!d && !l) return; this.dirty = this.look = null; const a = d && l ? [Math.min(d[0], l[0]), Math.min(d[1], l[1]), Math.max(d[2], l[2]), Math.max(d[3], l[3])] : d || l;
    if (d) { if (T.heightTexture.type === THREE.FloatType) this.sub(T.heightTexture, RES, d, T.height, gl.RED, gl.FLOAT, 1); else { const D = T.heightTexture.image.data; for (let j = d[1]; j < d[3]; j++) for (let i = d[0]; i < d[2]; i++) D[j * RES + i] = THREE.DataUtils.toHalfFloat(T.height[j * RES + i]); this.sub(T.heightTexture, RES, d, D, gl.RED, gl.HALF_FLOAT, 1); } T.normals.redo(...d); T.ground.remeasure(...d); }
    if (l) { this.sub(T.maskTexture, RES, l, T.mask, gl.RGBA, gl.UNSIGNED_BYTE, 4); this.sub(T.coverTexture, C, [l[0] >> 1, l[1] >> 1, Math.min(C, (l[2] >> 1) + 1), Math.min(C, (l[3] >> 1) + 1)] /* never past the edge: WebGL drops the whole write then */, T.cover, gl.RGBA, gl.UNSIGNED_BYTE, 4); }
    this.version++; T.version = this.version; const x0 = ORIGIN_X + a[0] * CELL, z0 = ORIGIN_Z + a[1] * CELL, x1 = ORIGIN_X + a[2] * CELL, z1 = ORIGIN_Z + a[3] * CELL; T.ocean?.landChanged?.(x0, z0, x1, z1); for (const f of this.subs) try { f(x0, z0, x1, z1, !!d); } catch (e) { console.error('terrain.onEdit', e); }
  }
  /** Every texel back to its first value. */
  restore() {
    this.jobs.length = 0; if (!this.saved.size) return; const { height: H, mask: M, cover: K } = this.T; let x0 = NT, y0 = NT, x1 = 0, y1 = 0;
    for (const [id, t] of this.saved) { const a = id % NT, b = id / NT | 0; x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, a + 1); y1 = Math.max(y1, b + 1); for (let j = 0; j < TS; j++) { const o = ((b << TB) + j) * RES + (a << TB); H.set(t.h.subarray(j * TS, (j + 1) * TS), o); M.set(t.m.subarray(j * TS * 4, (j + 1) * TS * 4), o * 4); } for (let j = 0; j < TS / 2; j++) K.set(t.c.subarray(j * TS * 2, (j + 1) * TS * 2), (((b << TB) / 2 + j) * C + (a << TB) / 2) * 4); }
    this.saved.clear(); this.T.flora?.restore(); this.mark([x0 << TB, y0 << TB, x1 << TB, y1 << TB], true); this.flush();
  }
  /** A hole blown into the ground. radius = lip to centre in metres; depth defaults to a third of it. */
  crater(x, z, radius, { depth = radius * .34, soot = .9 } = {}) {
    if (!(radius > .6)) return false; const y = this.T.heightAt(x, z), wet = y < -.5, go = o => radius > 45 ? (this.later(o), true) : this.edit(o); go({ x, z, r: Math.max(radius * 3, 5), fn: h => h, cover: { soot: wet ? 0 : soot * .75, veg: 0, k: .85, edge: .12 }, plants: 'keep' });
    return go({ x, z, r: Math.max(radius, 2.1) * 1.7, kind: 'crater', amount: depth * (radius < 2.1 ? radius / 2.1 : 1), cover: { soil: 1, soot: wet ? 0 : soot, veg: 0, lawn: 0, paved: 0, life: 0, rock: .1, k: 1, edge: .5 }, plants: 'clear', bare: .8 });
  }
}
