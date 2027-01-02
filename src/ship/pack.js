// Pieces of a ship that share a material and a place: three.js draws the first, the others follow it with no state of their own (core/bundle.js). Here for meshes without instances that come and go.
import * as THREE from 'three';
import { Bundle } from '../core/bundle.js';
const F = new THREE.Frustum(), PV = new THREE.Matrix4(), SP = new THREE.Sphere();
export const card = { lost: 0 }; // how often the graphics card has forgotten everything: what is tied up here is tied up anew then
let on = null; export function listen(renderer) { const cv = renderer?.domElement; if (cv && on !== cv) { on = cv; cv.addEventListener('webglcontextlost', () => { card.lost++; }); } }
const NONE = () => {}, KIND = new Map([[Float32Array, 5126], [Uint8Array, 5121], [Uint8ClampedArray, 5121], [Int8Array, 5120], [Uint16Array, 5123], [Int16Array, 5122], [Uint32Array, 5125], [Int32Array, 5124]]);
/** What three.js sets up for this attribute, from the attribute itself: size, type, stride, offset. null: something out of the ordinary. */
export function layout(a) {
  if (!a || !a.itemSize) return null; const d = a.isInterleavedBufferAttribute ? a.data : a, type = a.isFloat16BufferAttribute ? 5131 : KIND.get(d.array.constructor); if (!type) return null; const B = d.array.BYTES_PER_ELEMENT;
  return { size: a.itemSize, type, norm: a.normalized === true, int: type === 5124 || type === 5125 || a.gpuType === THREE.IntType, stride: a.isInterleavedBufferAttribute ? d.stride * B : a.itemSize * B, div: d.isInstancedBufferAttribute || d.isInstancedInterleavedBuffer ? d.meshPerAttribute : 0, off: a.isInterleavedBufferAttribute ? a.offset * B : 0 };
}
/** A bundle whose meshes come and go in the middle of a fight. Asking the driver for a layout stops the frame until the card has caught up (51 ms measured when a ship broke in two); only the buffer is asked for, which the browser knows by itself. */
export class Quick extends Bundle {
  _learn(q, P, own, bit) {
    const gl = this.gl, L = []; for (const [name, l] of this._names(P)) if (!q.info.has(name)) { const i = layout(q.g.attributes[name]); if (!i) { if (gl.getVertexAttrib(l, 34338)) return super._learn(q, P, own, bit); continue; } L.push([name, l, i]); }
    for (const [name, l, i] of L) { i.b = gl.getVertexAttrib(l, 34975); if (i.b) q.info.set(name, i); } super._learn(q, P, own, bit);
  }
}
export class Pack extends Quick {
  constructor(renderer) { super(renderer); listen(renderer); this.age = card.lost; }
  put(m, shade = null) { const past = m.onAfterShadow; if (shade) m.userData.thrifty = shade; m.frustumCulled = false; const at = m.matrix.clone(), q = this.add(m); m.matrix.copy(at); m.matrixWorldNeedsUpdate = true; q.n = 1; q.past = past; q.on = false;
    m.onAfterRender = (r, s, cam) => { const all = this.main; if (q === this.lead) this.main = this.within(all, cam); this._after(q, 1); this.main = all; }; m.onAfterShadow = (r, o, c, cam) => { past.call(m); const all = this.shade; if (q === this.lead) this.shade = this.within(all, cam); this._after(q, 2); this.shade = all; }; return q; }
  /** What this camera (or this light) can see, by the rule three.js uses for a mesh of its own. */
  within(L, cam) { if (!cam || !L.length) return L; F.setFromProjectionMatrix(PV.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem, cam.reversedDepth); const out = []; for (const q of L) { const g = q.g; if (!g.boundingSphere) g.computeBoundingSphere(); if (F.intersectsSphere(SP.copy(g.boundingSphere).applyMatrix4(this.lead.m.matrixWorld))) out.push(q); } return out; }
  take(q) { const i = this.list.indexOf(q); if (i < 0) return; this.list.splice(i, 1); if (this.age === card.lost) for (const v of q.va.values()) this.gl.deleteVertexArray(v); q.va.clear(); q.m.onAfterRender = NONE; q.m.onAfterShadow = q.past; if (this.lead === q) this.lead = null; }
  /** Once a frame, after on is set for every piece and castShadow for its mesh. */
  frame() {
    const L = this.list; if (this.age !== card.lost) { this.age = card.lost; for (const q of L) { q.info.clear(); q.va.clear(); q.ver.clear(); q.dyn = q.ix = null; q.seen = 0; } this.names = null; }
    this.main.length = this.shade.length = 0; let lead = null; for (const q of L) { q.cast = q.m.castShadow; if (q.on && (!lead || q.cast && !lead.cast)) lead = q; } this.lead = lead;
    for (const q of L) { if (!q.on) { q.m.visible = false; continue; } if (q === lead || !(q.seen & 1) || q.cast && !(q.seen & 2)) { q.m.visible = true; continue; } q.m.visible = false; this.main.push(q); if (q.cast) this.shade.push(q); }
  }
}
