// A buffer upload costs the graphics card 6 to 11 microseconds however small it is, and a street sends over a hundred a frame: instance
// lists that are written anew every frame but seldom differ. This keeps what was sent last and lets only real changes through.
const MAX = 65536; // bytes; bigger ones are not worth comparing
export const uploads = { sent: 0, same: 0, on: true };
export function thriftyUploads(gl) {
  const last = new WeakMap(), bind = gl.bindBuffer, sub = gl.bufferSubData, data = gl.bufferData, base = gl.bindBufferBase, range = gl.bindBufferRange, copy = gl.copyBufferSubData; let cur = null; const A = gl.ARRAY_BUFFER;
  gl.bindBuffer = function (t, b) { if (t === A) cur = b; bind.call(gl, t, b); };
  // written by the card itself: nothing is known about the contents any more
  const lost = b => { if (b) last.set(b, null); };
  gl.bindBufferBase = function (t, i, b) { if (t === gl.TRANSFORM_FEEDBACK_BUFFER) lost(b); base.call(gl, t, i, b); };
  gl.bindBufferRange = function (t, i, b, o, s) { if (t === gl.TRANSFORM_FEEDBACK_BUFFER) lost(b); range.call(gl, t, i, b, o, s); };
  gl.copyBufferSubData = function (r, w, a, b, n) { if (w === A) lost(cur); else lost(gl.getParameter(w === gl.COPY_WRITE_BUFFER ? gl.COPY_WRITE_BUFFER_BINDING : gl.ARRAY_BUFFER_BINDING)); copy.call(gl, r, w, a, b, n); };
  gl.bufferData = function (t, ...a) { if (t === A && cur) last.delete(cur); return data.call(gl, t, ...a); };
  gl.bufferSubData = function (t, off, src, so = 0, len = 0) {
    if (t !== A || !cur || !uploads.on || !ArrayBuffer.isView(src) || last.get(cur) === null) return sub.apply(gl, arguments);
    const E = src.BYTES_PER_ELEMENT || 1, n = (len || (src.length ?? src.byteLength) - so) * E; if (n > MAX || off > MAX || (n | off | src.byteOffset) & 3) { last.delete(cur); return sub.apply(gl, arguments); }
    const I = new Int32Array(src.buffer, src.byteOffset + so * E, n >> 2), o = off >> 2, end = o + I.length; let K = last.get(cur); if (!K) last.set(cur, K = { d: new Int32Array(0), a: 0, b: 0 }); // d[a..b] is known to be on the card
    if (o >= K.a && end <= K.b) { const D = K.d; let i = 0; while (i < I.length && D[o + i] === I[i]) i++; if (i === I.length) { uploads.same++; return; } }
    if (K.d.length < end) { const D = new Int32Array(Math.max(end, Math.min(K.d.length * 2, MAX >> 2))); D.set(K.d); K.d = D; } K.d.set(I, o); if (K.b === K.a || o > K.b || end < K.a) { K.a = o; K.b = end; } else { K.a = Math.min(K.a, o); K.b = Math.max(K.b, end); }
    uploads.sent++; return sub.apply(gl, arguments);
  };
}
