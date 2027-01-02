// Where grass may grow in the city, half a metre fine, in a window that follows the camera: turf.js reads it and puts its blades there. The plan of the land knows blocks only every 4 m, so blades would stand on paths and in gutters.
import * as THREE from 'three';
import { BLOCKS, groundY, roadAt } from '../world/plan.js';
import { inPoly, edgeDist } from './lots.js';
const N = 32, STEP = .5, T = N * STEP, M = 10, KEEP = 600; // texels a tile, metres a texel, tiles a side of the window
const BB = BLOCKS.map(b => { const x = b.poly.map(p => p[0]), z = b.poly.map(p => p[1]); return { b, x0: Math.min(...x), x1: Math.max(...x), z0: Math.min(...z), z1: Math.max(...z) }; });
const mod = (a, n) => (a % n + n) % n, idOf = (i, k) => mod(i * 7 + k * 13, 50) + 1;
export class Lawn {
  constructor(city) { this.city = city; this.data = new Float32Array(M * N * M * N * 4); const t = this.texture = new THREE.DataTexture(this.data, M * N, M * N, THREE.RGBAFormat, THREE.FloatType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; this.own = new Array(M * M).fill(''); this.tiles = new Map(); this.job = null; this.ms = 0; }
  /** r: metres to the edge of the grass (+ on it, -.5 .. 1), g: height, a: which tile this is, 0 = not ours to say */
  *make(i, k) {
    const out = new Float32Array(N * N * 4), X0 = i * T, Z0 = k * T, L = BB.filter(q => q.x1 > X0 && q.x0 < X0 + T && q.z1 > Z0 && q.z0 < Z0 + T).map(q => q.b), id = idOf(i, k), C = this.city, near = L.some(b => b.surface === 'lawn' && b.kind !== 'park') ? C.near(X0 + T / 2, Z0 + T / 2, T) : [];
    const H = near.map(b => ({ b, c: Math.cos(b.yaw), s: Math.sin(b.yaw), R: [[-.12, -.12, b.W + .12, b.D + .12], ...(b.flats || [])] }));
    for (let v = 0; v < N; v++) { if (v % 4 === 0) yield; for (let u = 0; u < N; u++) { const x = X0 + (u + .5) * STEP, z = Z0 + (v + .5) * STEP, o = (v * N + u) * 4; let blk = null; for (const b of L) if (inPoly(b.poly, x, z)) { blk = b; break; } if (blk?.kind === 'park') continue;
      out[o] = -.5; if (!blk) { if (roadAt(x, z)) out[o + 3] = id; else out[o] = .5; continue; } out[o + 3] = id; if (blk.surface !== 'lawn') continue; let d = Math.min(1, edgeDist(blk.poly, x, z) - (blk.walk || 0)); if (d < -.5) continue;
      for (const h of H) { const dx = x - h.b.x, dz = z - h.b.z, a = h.c * dx - h.s * dz + h.b.W / 2, e = h.s * dx + h.c * dz + h.b.D / 2; for (const q of h.R) { const w = Math.max(q[0] - a, a - q[2], q[1] - e, e - q[3]); if (w < d) d = w; } if (d < -.5) break; } if (d < -.5) continue;
      if (C.sky && Math.abs(C.sky.shift(x, z)) > .06 || C.destroy?.rubble.at(x, z) > .06) continue; out[o] = d; out[o + 1] = groundY(x, z) + .015; } }
    return out;
  }
  put(i, k, D) { const a = mod(i, M) * N, b = mod(k, M) * N, W = M * N * 4; for (let v = 0; v < N; v++) this.data.set(D.subarray(v * N * 4, (v + 1) * N * 4), (b + v) * W + a * 4); this.own[mod(k, M) * M + mod(i, M)] = i + ',' + k; (this.up ||= []).push([a, b, D]); }
  changed(x0, z0, x1, z1) { for (let i = Math.floor(x0 / T); i <= Math.floor(x1 / T); i++) for (let k = Math.floor(z0 / T); k <= Math.floor(z1 / T); k++) { this.tiles.delete(i + ',' + k); const q = mod(k, M) * M + mod(i, M); if (this.own[q] === i + ',' + k) this.own[q] = ''; } this.job = null; this.at = ''; }
  update(camera, renderer) {
    const x = camera.position.x, z = camera.position.z, i0 = Math.round(x / T), k0 = Math.round(z / T); if (camera.position.y - groundY(x, z) > 45) return; const at = i0 + ',' + k0; if (at !== this.at) { this.at = at; const q = this.todo = []; for (let i = i0 - M / 2; i < i0 + M / 2; i++) for (let k = k0 - M / 2; k < k0 + M / 2; k++) if (this.own[mod(k, M) * M + mod(i, M)] !== i + ',' + k) q.push([Math.hypot((i + .5) * T - x, (k + .5) * T - z), i, k]); q.sort((a, b) => b[0] - a[0]); }
    if (Math.hypot(x - (this.lx ?? 1e9), z - this.lz) > 40) this.rush = 10; this.lx = x; this.lz = z; if (!this.todo?.length && !this.job) { this.rush = 0; return; } const t0 = performance.now(), most = this.rush > 0 ? this.rush-- === 10 ? 9 : 3 : .3; /* after a jump of the camera the nearest squares come at once */ do { if (!this.job) { const q = this.todo.pop(); if (!q) break; const c = this.tiles.get(q[1] + ',' + q[2]); if (c) { this.put(q[1], q[2], c); continue; } this.job = { i: q[1], k: q[2], g: this.make(q[1], q[2]) }; } const r = this.job.g.next(); if (r.done) { const { i, k } = this.job; if (this.tiles.size > KEEP) this.tiles.delete(this.tiles.keys().next().value); this.tiles.set(i + ',' + k, r.value); this.put(i, k, r.value); this.job = null; } } while (performance.now() - t0 < most);
    if (this.up?.length) { const gl = renderer.getContext(), p = renderer.properties.get(this.texture).__webglTexture; if (p) { renderer.state.bindTexture(gl.TEXTURE_2D, p); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); for (const [a, b, D] of this.up) gl.texSubImage2D(gl.TEXTURE_2D, 0, a, b, N, N, gl.RGBA, gl.FLOAT, D); renderer.state.unbindTexture(); } else this.texture.needsUpdate = true; this.up.length = 0; } this.ms = performance.now() - t0;
  }
}
