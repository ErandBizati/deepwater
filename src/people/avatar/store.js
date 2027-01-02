// Loads assets/people once: one vertex buffer for every body part and garment, index ranges per detail level, texture arrays filled layer by layer.
import * as THREE from 'three';
const DIR = new URL('../../../assets/people/', import.meta.url).href, get = async f => { const r = await fetch(DIR + f, store.again ? { cache: 'reload' } : undefined); if (!r.ok) throw Error(f + ' ' + r.status); return r; }, bin = async f => new Uint8Array(await new Response((await get(f)).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), rest = () => new Promise(f => setTimeout(f, 0));
const TYPE = { f4: Float32Array, i2: Int16Array, u1: Uint8Array, u2: Uint16Array, u4: Uint32Array };
export const SW = 4096; // width of the position texture
export const SETS = { skin: [2048, true], misc: [1024, true], cloth: [1024, false], hair: [1024, false] };
export const store = { ok: false, meta: null, piece: {}, tex: {}, pending: [], left: 0 };
/** Reads everything; a failed start is tried once more, past the cache. */
export async function load() { try { return await read(); } catch (e) { console.info('people models: second try after ' + e.message); store.again = true; store.ok = false; store.piece = {}; store.pending = []; store.left = 0; await new Promise(f => setTimeout(f, 1200)); return read(); } }
async function read() {
  const [meta, geo, shape, face] = await Promise.all([get('people.json').then(r => r.json()), bin('geo.z'), bin('shape.z'), bin('face.z')]); store.meta = meta; const A = {}; for (const k in meta.attr) { const [o, n, t, d] = meta.attr[k]; A[k] = undo(geo, o, n, TYPE[t], d); await rest(); }
  const itex = (buf, w, h) => { const need = w * h * 4; let d = buf; if (d.length < need) { const e = new Int16Array(need); e.set(d); d = e; } const t = new THREE.DataTexture(d, w, h, THREE.RGBAIntegerFormat, THREE.ShortType); t.internalFormat = 'RGBA16I'; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
  store.shape = itex(await shapes(shape, meta), SW, Math.ceil(meta.texels / SW)); store.faceW = SW; store.faceRows = Math.ceil(meta.face.n / SW); store.face = itex(face_(undo(face, 0, face.length >> 1, Int16Array, 4), meta.face), SW, store.faceRows * meta.face.rows);
  const at = (a, n, int, norm) => { const b = new THREE.BufferAttribute(a, n, norm); if (int) b.gpuType = THREE.IntType; return b; }, F = new Float32Array(A.face.length); for (let i = 0; i < F.length; i++) F[i] = A.face[i] === 65535 ? -1 : A.face[i];
  store.attr = { position: at(tri(A.me), 3), uv: at(flat(A.uv), 2), aBI: at(A.bi, 4, true), aBW: at(A.bw, 4, false, true), aA: at(A.a0, 4, true), aB: at(A.a1, 4, false, true), aHide: at(A.hide, 2, true), aBase: at(A.base, 2, true), aFace: at(F, 1) }; store.attr.normal = store.attr.position; store.raw = A; // position carries the place on the cloth in metres; three wants the name
  A.index = lining(A.index, meta); store.index = at(A.index, 1); store.attr.aDeep = at(deepOf(A, meta, store.shape.image.data), 2, true);
  for (const p of meta.pieces) store.piece[p.name] = p;
  for (const s in SETS) { const L = meta.layers[s]; store.pending.push(...L.map((n, i) => [s, i, n])); } store.left = store.pending.length; store.ok = true; fetchTex(); return store;
}
/** What is open at the front or stands off the body has an inside: the same triangles turned round, behind all the others. piece.lined: ranges like piece.lod, outside and inside; for the picture only, not for shadows and cuts. */
const LINED = /^(armourVest|hiVest|lifeJacket|waistcoat|jacket[MF]|suitTop[MF]|longCoat)$/;
export function lining(X, meta) { const L = meta.pieces.filter(p => LINED.test(p.name)), n = L.reduce((a, p) => a + p.lod.slice(0, 3).reduce((b, l) => b + l[1] * 2, 0), 0), o = new X.constructor(X.length + n); o.set(X); let at = X.length; for (const p of L) p.lined = p.lod.slice(0, 3).map(([s, c]) => { const k = at; o.copyWithin(at, s, s + c); at += c; for (let i = s; i < s + c; i += 3) { o[at++] = X[i]; o[at++] = X[i + 2]; o[at++] = X[i + 1]; } return [k, c * 2]; }); return o; }
const EDGE = .10; // metres of a shirt that stay under the rim of what is worn over it: raised arms open the armholes, and there must be cloth to look at
/** Skin and cloth so far under a garment that every triangle round it is covered too: left out at once. */
export function deepOf(A, meta, S) {
  const H = A.hide.slice(), cell = new Map(), C = EDGE, key = (x, y, z) => (Math.floor(x / C) + 64) * 65536 + (Math.floor(y / C) + 64) * 256 + Math.floor(z / C) + 64;
  for (const p of meta.pieces) { if (p.kind !== 'tail') continue; const [s, c] = p.lod[0], P = i => (p.tx + i - p.v0) * 4; for (let w = 0; w < 2; w++) { // the rim: open places next to covered ones, kept with the garments that end there
      let any = 0; cell.clear(); for (let i = s; i < s + c; i += 3) { const a = A.index[i], b = A.index[i + 1], e = A.index[i + 2], ha = A.hide[a * 2 + w], hb = A.hide[b * 2 + w], he = A.hide[e * 2 + w], or = ha | hb | he, d = or & ~(ha & hb & he); any |= or; if (!d) continue; for (const [v, h] of [[a, ha], [b, hb], [e, he]]) { const m = d & ~h; if (!m) continue; const t = P(v), x = S[t] / 14000, y = S[t + 1] / 14000, z = S[t + 2] / 14000, k = key(x, y, z); let L = cell.get(k); if (!L) cell.set(k, L = []); let q = 0; while (q < L.length && !(L[q] === x && L[q + 1] === y && L[q + 2] === z)) q += 4; if (q < L.length) L[q + 3] |= m; else L.push(x, y, z, m); } }
      if (!any || !cell.size) continue; for (let i = p.v0; i < p.v0 + p.n; i++) { let h = A.hide[i * 2 + w]; if (!h) continue; const t = P(i), x = S[t] / 14000, y = S[t + 1] / 14000, z = S[t + 2] / 14000; for (let dx = -C; dx < C * 1.5; dx += C) for (let dy = -C; dy < C * 1.5; dy += C) for (let dz = -C; dz < C * 1.5; dz += C) { const L = cell.get(key(x + dx, y + dy, z + dz)); if (L) for (let q = 0; q < L.length; q += 4) if (L[q + 3] & h && (L[q] - x) ** 2 + (L[q + 1] - y) ** 2 + (L[q + 2] - z) ** 2 < C * C) h &= ~L[q + 3]; } H[i * 2 + w] = h; } } }
  const d = H.slice(); for (const [s, c] of meta.pieces.flatMap(p => p.lod)) for (let i = s; i < s + c; i += 3) for (let w = 0; w < 2; w++) { const a = A.index[i] * 2 + w, b = A.index[i + 1] * 2 + w, e = A.index[i + 2] * 2 + w, all = H[a] & H[b] & H[e]; d[a] &= all; d[b] &= all; d[e] &= all; } return d;
}
/** Byte planes back to numbers, and differences back to values. */
function undo(B, o, n, T, k) { const s = T.BYTES_PER_ELEMENT, out = new T(n), b = new Uint8Array(out.buffer); for (let p = 0; p < s; p++) for (let i = 0, a = o + p * n, j = p; i < n; i++, j += s) b[j] = B[a + i]; if (k) for (let i = k; i < n; i++) out[i] += out[i - k]; return out; }
/** Positions of every person: stored as the difference to the first person and to the point before. */
async function shapes(B, meta) {
  const half = B.length >> 1, out = new Int16Array(half), nb = new Uint8Array(out.buffer); let r = 0, t = performance.now(); for (const p of meta.pieces) { const n = p.n, o = p.tx * 4; for (let c = 0; c < 4; c++) for (let k = 0; k < p.ids; k++) { let x = 0, y = 0; for (let i = 0; i < n; i++, r++) { const a = o + i * 4 + c, w = a + k * n * 4; if (c < 3) { x = x + B[r] + (B[half + r] << 8) & 65535; out[w] = k ? x + out[a] : x; } else { x = x + B[r] & 255; y = y + B[half + r] & 255; nb[w * 2] = k ? x + nb[a * 2] : x; nb[w * 2 + 1] = k ? y + nb[a * 2 + 1] : y; } } } if (performance.now() - t > 12) { await rest(); t = performance.now(); } }
  return out;
}
const flat = a => Float32Array.from(a, v => v / 16384), tri = a => { const n = a.length / 2, o = new Float32Array(n * 3); for (let i = 0; i < n; i++) { o[i * 3] = a[i * 2] / 8192; o[i * 3 + 1] = a[i * 2 + 1] / 8192; } return o; };
const face_ = (d, f) => { const R = Math.ceil(f.n / SW), o = new Int16Array(SW * R * f.rows * 4); for (let r = 0; r < f.rows; r++) o.set(d.subarray(r * f.n * 4, (r + 1) * f.n * 4), r * R * SW * 4); return o; };
const ready = []; // decoded pictures waiting for the card
async function fetchTex() { // four at a time
  const Q = store.pending.slice(), one = async () => { for (;;) { const q = Q.shift(); if (!q) return; const [s, , n] = q; try { const b = await (await get(`tex/${s}-${n}.webp`).catch(() => new Promise(f => setTimeout(f, 800)).then(() => get(`tex/${s}-${n}.webp`)))).blob(), size = SETS[s][0] >> store.half; q[3] = await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(store.half ? { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' } : {}) }); ready.push(q); } catch (e) { console.warn('people texture ' + n + ': ' + e.message); store.left--; } } }; await Promise.all([one(), one(), one(), one()]);
}
store.half = 0;
/** Placeholder until the real one is made on the card. */
export function makeTextures() {
  for (const s in SETS) { const [size0, srgb] = SETS[s], n = store.meta.layers[s].length, size = size0 >> store.half, t = new THREE.DataArrayTexture(null, size, size, n); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.generateMipmaps = false; t.mipmaps = new Array(Math.log2(size) + 1).fill(null); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.source.dataReady = false; t.needsUpdate = true; store.tex[s] = t; }
}
/** Sends at most `n` strips of a quarter of a big picture to the card. Its smaller sizes are made on their own in a spare texture and copied over, so that no single frame pays for a whole set. */
let cur = null;
export function upload(renderer, n = 1) {
  const gl = renderer.getContext(), props = renderer.properties, st = renderer.state, A2 = gl.TEXTURE_2D_ARRAY; while (n-- > 0 && (cur || ready.length)) {
    if (!cur) { const q = ready.shift(), t = store.tex[q[0]]; if (!props.get(t).__webglTexture) { renderer.initTexture(t); cur = { q, y: 0 }; continue; } cur = { q, y: 0 }; }
    const [s, i, , bmp] = cur.q, t = store.tex[s], size = bmp.width, srgb = SETS[s][1], fmt = srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, key = size + (srgb ? 's' : 'l'), top = Math.log2(size) + 1, sp = store.spare ||= {}; st.activeTexture(gl.TEXTURE0); let tmp = sp[key]; if (!tmp) { tmp = sp[key] = gl.createTexture(); st.bindTexture(gl.TEXTURE_2D, tmp); gl.texStorage2D(gl.TEXTURE_2D, top, fmt, size, size); } st.bindTexture(gl.TEXTURE_2D, tmp);
    if (cur.y < size) { const h = Math.min(512, size - cur.y); st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); st.pixelStorei(gl.UNPACK_ALIGNMENT, 4); st.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); st.pixelStorei(gl.UNPACK_SKIP_ROWS, cur.y); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, cur.y, size, h, gl.RGBA, gl.UNSIGNED_BYTE, bmp); st.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); cur.y += h; st.unbindTexture(); continue; }
    gl.generateMipmap(gl.TEXTURE_2D); const fb = store.fb ||= gl.createFramebuffer(), old = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); st.bindTexture(A2, props.get(t).__webglTexture); for (let l = 0, w = size; l < top; l++, w = Math.max(1, w >> 1)) { gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tmp, l); gl.copyTexSubImage3D(A2, l, 0, 0, i, 0, 0, w, w); } gl.bindFramebuffer(gl.READ_FRAMEBUFFER, old); st.unbindTexture(); bmp.close(); cur = null;
    if (--store.left <= 0) { for (const k in sp) gl.deleteTexture(sp[k]); store.spare = null; gl.deleteFramebuffer(fb); store.fb = null; }
  }
  return store.left;
}
