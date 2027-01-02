// All dry volumes of the ships (see dryCalc.js) in one 3D texture: a ship broken into many pieces, or a whole fleet, needs one volume per piece, and four textures were not enough for that.
// Each volume is cut down to the part that holds something and lies as a block of layers in the atlas. A block is written again only when its volume has changed.
import * as THREE from 'three';
export const LIPN = 16; // openings where the sea falls into a room
export const DRYN = 12; // as many as the bits of a sea tile can name
const _m = new THREE.Matrix4(), R8 = n => (n + 7) & ~7;
export class DryAtlas {
  constructor(renderer, u) {
    this.renderer = renderer; this.u = u; this.slots = new Map(); this.w = 160; this.h = 48; this.d = 768; /* 6 MB: six ships in pieces fit without laying it out anew */ this.uploads = this.layers = this.grown = 0; this.tex = u.uDryA.value = this.make();
  }
  make() { const t = new THREE.Data3DTexture(new Uint8Array(this.w * this.h * this.d), this.w, this.h, this.d); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; this.renderer.initTexture(t); t.image.data = null; /* on the card now, blocks are copied in there */ return t; }
  /** The part of a volume that holds something, with one empty cell around it where there is one. */
  crop(s, T) {
    const D = T.data, { width: w, height: h, depth: d } = T, lo = s.lo, hi = s.hi; lo[0] = w; lo[1] = h; lo[2] = d; hi[0] = hi[1] = hi[2] = -1;
    for (let k = 0, q = 0; k < d; k++) for (let j = 0; j < h; j++, q += w) { let a = 0; while (a < w && !D[q + a]) a++; if (a === w) continue; let e = w - 1; while (!D[q + e]) e--; if (a < lo[0]) lo[0] = a; if (e > hi[0]) hi[0] = e; if (j < lo[1]) lo[1] = j; if (j > hi[1]) hi[1] = j; if (k < lo[2]) lo[2] = k; hi[2] = k; }
    if (hi[0] < 0) return false; const n = [w, h, d]; for (let a = 0; a < 3; a++) { lo[a] = Math.max(0, lo[a] - 1); hi[a] = Math.min(n[a], hi[a] + 2); } return true;
  }
  /** A free run of layers, or -1. */
  place(d) { const L = [...this.slots.values()].filter(s => s.z >= 0).sort((a, b) => a.z - b.z); let z = 0; for (const s of L) { if (s.z - z >= d) return z; z = s.z + s.n; } return this.d - z >= d ? z : -1; }
  /** The block goes from the ship's own memory to the card in one piece. Never by copyTextureToTexture: once three knows the source it copies layer by layer through framebuffers, up to 67 ms a volume, and what it copies is the first state of the volume. */
  write(s) {
    const r = this.renderer, gl = r.getContext(), I = s.tex.image, P = (k, v) => r.state.pixelStorei(gl[k], v), [x, y, z] = s.lo, w = s.hi[0] - x, h = s.hi[1] - y, d = s.hi[2] - z;
    r.state.activeTexture(gl.TEXTURE0); r.state.bindTexture(gl.TEXTURE_3D, r.properties.get(this.tex).__webglTexture); P('UNPACK_FLIP_Y_WEBGL', false); P('UNPACK_PREMULTIPLY_ALPHA_WEBGL', false); P('UNPACK_ALIGNMENT', 1); P('UNPACK_ROW_LENGTH', I.width); P('UNPACK_IMAGE_HEIGHT', I.height); P('UNPACK_SKIP_PIXELS', x); P('UNPACK_SKIP_ROWS', y); P('UNPACK_SKIP_IMAGES', z);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, s.z, w, h, d, gl.RED, gl.UNSIGNED_BYTE, I.data);
    P('UNPACK_ROW_LENGTH', 0); P('UNPACK_IMAGE_HEIGHT', 0); P('UNPACK_SKIP_PIXELS', 0); P('UNPACK_SKIP_ROWS', 0); P('UNPACK_SKIP_IMAGES', 0); r.state.unbindTexture();
    s.fresh = false; s.on = true; for (let a = 0; a < 3; a++) { s.a[a] = s.lo[a]; s.b[a] = s.hi[a]; } this.uploads++; this.layers += d;
  }
  /** A number for the content: most answers of the worker change nothing. */
  sum(D) { const W = D.byteOffset & 3 ? null : new Uint32Array(D.buffer, D.byteOffset, D.length >> 2); let h = 2166136261; if (W) for (let i = 0; i < W.length; i++) h = Math.imul(h ^ W[i], 16777619); for (let i = W ? W.length * 4 : 0; i < D.length; i++) h = Math.imul(h ^ D[i], 16777619); return h; }
  grow(w, h, d) { // rare: everything is laid out anew, with room for as much again
    const L = [...this.slots.values()].filter(s => s.n); let D = d; for (const s of L) if (s.z >= 0) D += s.n; this.w = Math.max(this.w, R8(w)); this.h = Math.max(this.h, R8(h)); this.d = Math.max(this.d, Math.min(2048, R8(D * 2))); this.tex.dispose(); this.tex = this.u.uDryA.value = this.make(); this.grown++;
    let z = 0; for (const s of L) if (s.z >= 0) { s.z = z; z += s.n; this.write(s); }
  }
  /** list: [{ texture, worldToUvw }], any number, nearest first; lo, hi: between which heights the surface of the sea is found. Returns the ones that are used now. */
  set(list, lo, hi) {
    const u = this.u, on = this.on || (this.on = []); on.length = 0; for (const s of this.slots.values()) s.idle++; let left = 2;
    for (const d of list || []) {
      if (on.length >= DRYN) break; const T = d.texture, im = T.image; if (!im?.data) continue; let s = this.slots.get(T); if (!s) this.slots.set(T, s = { tex: T, ver: -1, lo: [0, 0, 0], hi: [0, 0, 0], a: [0, 0, 0], b: [0, 0, 0], sum: 0, on: false, z: -1, n: 0, idle: 0, full: false, fresh: false }); s.idle = 0;
      if (s.ver !== T.version && (left > 0 || !s.on)) { s.ver = T.version; const q = this.sum(im.data); if (q !== s.sum || !s.on) { s.sum = q; s.full = this.crop(s, im); s.fresh = true; } } if (!s.full) continue;
      _m.copy(d.worldToUvw).invert(); const e = _m.elements, W = im.width, H = im.height, Q = im.depth; let y = e[13], r = 0; for (let a = 0; a < 3; a++) { const n = a === 0 ? W : a === 1 ? H : Q, p = s.lo[a] / n, q = s.hi[a] / n, g = e[1 + 4 * a]; y += g * (p + q) / 2; r += Math.abs(g) * (q - p) / 2; } if (y - r > hi || y + r < lo) continue; // sunk, or high above the sea: nothing to keep out
      if (s.fresh || s.z < 0) { // at most two a frame, the nearest first; the others show what they had. One that was never there comes at once
        const x = s.hi[0] - s.lo[0], h = s.hi[1] - s.lo[1], n = s.hi[2] - s.lo[2]; if (s.z >= 0 && n > s.n) s.z = -1; if (s.z < 0 || x > this.w || h > this.h) { s.n = R8(n); s.z = -1; const z = x > this.w || h > this.h ? -1 : this.place(s.n); if (z < 0) { this.sweep(0); this.grow(x, h, s.n); s.z = this.place(s.n); } else s.z = z; } this.write(s); left--; }
      const i = on.length, M = u.uDryM.value[i]; M.copy(d.worldToUvw); const m = M.elements, dim = [W, H, Q]; for (let a = 0; a < 3; a++) for (let c = 0; c < 4; c++) m[c * 4 + a] = (m[c * 4 + a] * dim[a] - (c === 3 ? s.a[a] : 0)) / (s.b[a] - s.a[a]);
      u.uDryO.value[i].set(0, 0, s.z, .5); u.uDryS.value[i].set(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2], 0); on.push(d);
    }
    u.uDryN.value = on.length; if (this.slots.size > on.length) this.sweep(240); return on;
  }
  sweep(age) { for (const [t, s] of this.slots) if (s.idle > age) this.slots.delete(t); }
  dispose() { this.tex.dispose(); this.slots.clear(); }
}
export const DRY_GLSL = /* glsl */`
uniform highp sampler3D uDryA; uniform mat4 uDryM[${DRYN}]; uniform vec4 uDryO[${DRYN}], uDryS[${DRYN}]; uniform int uDryN; // O: first cell in the atlas, limit (lower while the camera itself is in there: no bright rim of sea along the inside of the plating); S: cells, speed of the hull m/s
float dryAt(int i, vec3 p){ vec3 u=(uDryM[i]*vec4(p,1.)).xyz; if(any(lessThan(u,vec3(0.)))||any(greaterThan(u,vec3(1.)))) return 0.; vec3 n=uDryS[i].xyz; return textureLod(uDryA,(uDryO[i].xyz+clamp(u*n,vec3(.5),n-.5))/vec3(textureSize(uDryA,0)),0.).r; }
`;
