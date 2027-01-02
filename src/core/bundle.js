// Many meshes that share one material, one depth material and one place in the world, each with its own geometry and instance list
// (street trees, the pieces of people): three.js draws the first of them and sets the whole state up; the others follow straight
// behind it with nothing but their own vertex array and draw call. The picture is the same, a draw costs a fifth.
const NONE = () => {};
export class Bundle {
  constructor(renderer) { this.r = renderer; this.gl = renderer.getContext(); this.list = []; this.main = []; this.shade = []; this.lead = null; }
  /** cast: the mesh throws a shadow; view: it is seen by the camera (a mesh may do one of the two only). */
  add(m, view = true) { const past = m.onAfterShadow, q = { m, shade: m.userData.thrifty || null, g: m.geometry, info: new Map(), va: new Map(), seen: 0, ver: new Map(), n: 0, view, cast: m.castShadow }; m.onAfterRender = () => this._after(q, 1); m.onAfterShadow = () => { past.call(m); this._after(q, 2); }; this.list.push(q); m.updateMatrix(); m.matrixAutoUpdate = false; return q; }
  /** Once a frame, after the instance counts are set. want(q) -> instances of this mesh now. */
  frame() {
    this.main.length = this.shade.length = 0; let lead = null; const L = this.list; for (const q of L) { q.n = q.g.instanceCount; if (q.n > 0 && (!lead || q.cast && !lead.cast)) lead = q; } this.lead = lead;
    for (const q of L) { if (!(q.n > 0)) { q.m.visible = false; continue; } const known = (!q.view || q.seen & 1) && (!q.cast || q.seen & 2); if (q === lead || !known) { q.m.visible = true; continue; } q.m.visible = false; if (q.view) this.main.push(q); if (q.cast) this.shade.push(q); }
  }
  _after(q, bit) {
    const gl = this.gl, P = gl.getParameter(gl.CURRENT_PROGRAM), own = gl.getParameter(gl.VERTEX_ARRAY_BINDING); if (!P || !own) return; if (!(q.seen & bit)) this._learn(q, P, own, bit); if (q !== this.lead) return; const L = bit === 1 ? this.main : this.shade; if (!L.length) return;
    for (const o of L) { const v = o.va.get(P) || this._array(o, P); this._send(o); gl.bindVertexArray(v); const g = o.g, ix = g.index, big = ix.array.BYTES_PER_ELEMENT === 4, R = bit === 2 && o.shade, s = R ? R[0] : g.drawRange.start, c = R ? R[1] : Math.min(ix.count - s, g.drawRange.count); gl.drawElementsInstanced(gl.TRIANGLES, c, big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, s * (big ? 4 : 2), o.n); }
    gl.bindVertexArray(own);
  }
  _names(P) { const gl = this.gl, M = this.names ||= new Map(); let L = M.get(P); if (!L) { L = []; for (let i = 0, n = gl.getProgramParameter(P, gl.ACTIVE_ATTRIBUTES); i < n; i++) { const a = gl.getActiveAttrib(P, i); if (!a.name.startsWith('gl_')) L.push([a.name, gl.getAttribLocation(P, a.name)]); } M.set(P, L); } return L; }
  /** What three.js has set up for this mesh: buffer and layout of every attribute. */
  _learn(q, P, own, bit) {
    const gl = this.gl; for (const [name, l] of this._names(P)) if (!q.info.has(name) && gl.getVertexAttrib(l, gl.VERTEX_ATTRIB_ARRAY_ENABLED)) q.info.set(name, { b: gl.getVertexAttrib(l, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING), size: gl.getVertexAttrib(l, gl.VERTEX_ATTRIB_ARRAY_SIZE), type: gl.getVertexAttrib(l, gl.VERTEX_ATTRIB_ARRAY_TYPE), norm: gl.getVertexAttrib(l, gl.VERTEX_ATTRIB_ARRAY_NORMALIZED), int: gl.getVertexAttrib(l, gl.VERTEX_ATTRIB_ARRAY_INTEGER), stride: gl.getVertexAttrib(l, gl.VERTEX_ATTRIB_ARRAY_STRIDE), div: gl.getVertexAttrib(l, gl.VERTEX_ATTRIB_ARRAY_DIVISOR), off: gl.getVertexAttribOffset(l, gl.VERTEX_ATTRIB_ARRAY_POINTER) });
    q.ix ||= gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING); q.seen |= bit;
    if (!q.dyn) { q.dyn = new Map(); for (const [name, i] of q.info) { const a = q.g.attributes[name], d = a?.isInterleavedBufferAttribute ? a.data : a; if (d && d.usage !== 35044) { q.dyn.set(d, i.b); q.ver.set(d, d.version); } } }
  }
  _array(q, P) {
    const gl = this.gl, v = gl.createVertexArray(); gl.bindVertexArray(v); for (const [name, l] of this._names(P)) { const i = q.info.get(name); if (!i) continue; gl.bindBuffer(gl.ARRAY_BUFFER, i.b); gl.enableVertexAttribArray(l); if (i.int) gl.vertexAttribIPointer(l, i.size, i.type, i.stride, i.off); else gl.vertexAttribPointer(l, i.size, i.type, i.norm, i.stride, i.off); gl.vertexAttribDivisor(l, i.div); }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, q.ix); q.va.set(P, v); return v;
  }
  /** Changed instance lists: three.js does not look at a mesh it does not draw. */
  _send(q) { const gl = this.gl; for (const [d, b] of q.dyn) if (q.ver.get(d) !== d.version) { q.ver.set(d, d.version); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d.array, 0, q.n * (d.stride || d.itemSize)); } }
  dispose() { for (const q of this.list) { for (const v of q.va.values()) this.gl.deleteVertexArray(v); q.va.clear(); q.m.onAfterRender = q.m.onAfterShadow = NONE; } this.list.length = 0; }
}
