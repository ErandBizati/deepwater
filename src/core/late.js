// Pictures of creatures and craft that are not in the world: a quarter of the size on the card, the full ones only from the moment one appears.
// The full picture is decoded off the main thread, goes up in strips, one a frame, and takes over when all of it is there. A minute after the last use its memory is given back.
import * as THREE from 'three';
const sets = new Set(), queue = [], jobs = []; let now = 0;
export const late = { on: true, keep: 60, wait: 1.5, full: 0, get busy() { return jobs.length + queue.length > 0; } };
const texture = (img, m) => { const t = new THREE.Texture(img); t.colorSpace = m.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = m.an; t.flipY = false; t.needsUpdate = true; return t; };
class LateSet {
  constructor(r) { this.r = r; this.small = {}; this.big = null; this.tex = {}; this.meta = {}; this.users = []; this.last = -1e9; this.state = 0; }
  /** u: uniforms with tC, tN, tM that follow this set. */
  add(u) { this.users.push(u); }
  /** Call for every picture in which the model is drawn (or may be drawn soon). */
  use(first) { this.last = now; if (!this.state && Object.keys(this.meta).length) { this.state = 1; this.asked = now; if (first) queue.unshift(this); else queue.push(this); } else if (first && this.state === 1 && queue[0] !== this) { const i = queue.indexOf(this); if (i > 0) queue.unshift(queue.splice(i, 1)[0]); } }
  /** Better not drawn yet: the full pictures are on their way. Only for a moment; after that the small ones stand in until they are there. */
  get hold() { return this.state === 1 && now - this.asked < late.wait; }
  show(T) { Object.assign(this.tex, T); for (const u of this.users) for (const k in T) u['t' + k.toUpperCase()].value = T[k]; }
  drop() { this.show(this.small); for (const k in this.big) this.big[k].dispose(); this.big = null; this.state = 0; late.full--; }
}
/** L: { c: { url, srgb, bmp }, n: ..., m: ... }, bmp = the full picture, decoded, or a promise of it. Pictures under 2048, or all with `whole`, stay as they are. Returns the set; set.tex are its textures. */
export async function lateSet(renderer, L, an = 1, whole = false) {
  const S = new LateSet(renderer); await Promise.all(Object.entries(L).map(async ([k, { url, srgb, bmp }]) => { const b = await bmp, m = { url, srgb, an, w: b.width, h: b.height }; let img = b; if (late.on && !whole && Math.max(m.w, m.h) >= 2048) { try { img = await createImageBitmap(b, { resizeWidth: m.w >> 2, resizeHeight: m.h >> 2, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); S.meta[k] = m; b.close(); } catch { img = b; } }
    const t = S.tex[k] = texture(img, m); if (S.meta[k]) S.small[k] = t; renderer.initTexture(t); img.close(); })); sets.add(S); return S;
}
let worker = null, ids = 0; const asked = new Map();
/** One picture in strips of `rows` lines, decoded and cut by a worker: cutting or sending a whole 4096 picture holds up the main thread for up to 100 ms. */
function strips(url, rows) {
  if (!worker) { worker = new Worker(new URL('./lateWorker.js', import.meta.url), { type: 'module' }); worker.onmessage = e => { const { id, L, error } = e.data, q = asked.get(id); asked.delete(id); if (error) q?.[1](Error(error)); else q?.[0](L); }; worker.onerror = e => { for (const q of asked.values()) q[1](Error(e.message || 'worker')); asked.clear(); }; }
  return new Promise((ok, no) => { const id = ++ids; asked.set(id, [ok, no]); worker.postMessage({ id, url: new URL(url, location.href).href, rows }); });
}
const TEXELS = 1 << 19, big = t => t.w * t.h >= 1 << 24;
/** Once a frame, outside of any drawing. One small step each time: room for a picture, or 2 MB of it (4 MB when several wait), or its smaller levels. */
export function lateTick(renderer, dt) {
  now += dt; for (const s of sets) if (s.state === 2 && now - s.last > late.keep) s.drop();
  while (jobs.length < 3 && queue.length) { const s = queue.shift(); if (now - s.last > late.keep) { s.state = 0; continue; } const J = { s, big: {}, L: [], n: Object.keys(s.meta).length, i: 0, k: 0 }; jobs.push(J);
    for (const [k, m] of Object.entries(s.meta)) strips(m.url, TEXELS / m.w | 0).then(L => { if (J.dead) for (const b of L) b.close(); else J.L.push([k, m, L]); }, e => { if (J.dead) return; J.dead = true; console.warn('late picture: ' + e.message); jobs.splice(jobs.indexOf(J), 1); for (const [, , L] of J.L) for (const b of L) b.close(); for (const q in J.big) J.big[q].dispose(); s.meta = {}; s.state = 3; }); }
  const J = jobs.find(j => j.L.length > j.i); if (!J) return; const gl = renderer.getContext(), st = renderer.state, [k, m, L] = J.L[J.i]; let t = J.big[k];
  if (!t) { t = J.big[k] = texture({ width: m.w, height: m.h }, m); t.source.dataReady = false; renderer.initTexture(t); J.k = 0; return; }
  st.activeTexture(gl.TEXTURE0); st.bindTexture(gl.TEXTURE_2D, renderer.properties.get(t).__webglTexture);
  if (J.k < L.length) { st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); st.pixelStorei(gl.UNPACK_ALIGNMENT, 4); st.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    for (let n = jobs.length > 1 || big(m) ? 2 : 1; n-- && J.k < L.length; J.k++) { const b = L[J.k]; gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, J.k * (TEXELS / m.w | 0), gl.RGBA, gl.UNSIGNED_BYTE, b); b.close(); } st.unbindTexture(); return; }
  gl.generateMipmap(gl.TEXTURE_2D); st.unbindTexture(); if (++J.i < J.n) return; jobs.splice(jobs.indexOf(J), 1); J.s.big = J.big; J.s.state = 2; late.full++; J.s.show(J.big);
}
