// Did a volume really arrive on the graphics card? A failed upload (wrong unpack flags left behind, no memory, a hiccup of the driver) raises nothing in JavaScript: the volume just stays empty, and a
// ship whose damage volume is empty is discarded pixel by pixel. So one layer of it is read back, without waiting for the card (pixel buffer + fence), and compared with what was sent.
const S = { fb: null, pbo: null, sync: null, busy: null, buf: new Uint8Array(0), asked: 0, bad: 0, fixed: 0, lost: 0 };
export const proofStats = S;
/** Puts the unpack flags back to plain, on the card and in three's memory of them (it skips a call when it believes the value is already set). */
export function plainFlags(r) { const gl = r.getContext(), s = r.state; for (const f of [gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL]) { s.pixelStorei(f, true); s.pixelStorei(f, false); } for (const f of [gl.UNPACK_ROW_LENGTH, gl.UNPACK_IMAGE_HEIGHT, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS, gl.UNPACK_SKIP_IMAGES]) { s.pixelStorei(f, 1); s.pixelStorei(f, 0); } }
/** The layer (across the ship) with the most to check. */
export function richest(d, nx, ny, nz) { let best = 0, k0 = 0; for (let k = 0; k < nz; k++) { let n = 0; for (let q = k * nx * ny * 4, e = q + nx * ny * 4; q < e; q += 28) if (d[q]) n++; if (n > best) { best = n; k0 = k; } } return k0; }
/** Orders one layer of an RGBA8 volume. False: another order is still under way. */
export function order(r, who, tex, nx, ny, k) {
  if (S.busy && performance.now() - S.t < 6000) return false; if (S.busy) forget(S.busy); const gl = r.getContext(), h = r.properties.get(tex).__webglTexture, n = nx * ny * 4; if (!h || gl.isContextLost()) return false; if (S.gl !== gl) { S.gl = gl; S.fb = S.pbo = null; } S.fb ||= gl.createFramebuffer(); S.pbo ||= gl.createBuffer();
  const old = r.state.getBoundFramebuffer ? r.state.getBoundFramebuffer(gl.READ_FRAMEBUFFER) : null; r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, S.fb); gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, h, 0, k); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, S.pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, n, gl.STREAM_READ);
  gl.readPixels(0, 0, nx, ny, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, old); S.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); S.busy = who; S.n = n; S.k = k; S.t = performance.now(); S.asked++; return true;
}
/** The ordered layer, or null while the card is still at it. */
export function result(who) {
  if (S.busy !== who) return null; const gl = S.gl, s = gl.clientWaitSync(S.sync, 0, 0); if (s === gl.TIMEOUT_EXPIRED && performance.now() - S.t < 5000) return null; if (S.buf.length < S.n) S.buf = new Uint8Array(S.n); S.buf.fill(0, 0, S.n);
  if (s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED) { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, S.pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, S.buf, 0, S.n); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); } gl.deleteSync(S.sync); S.sync = null; S.busy = null; return S.buf;
}
export function forget(who) { if (S.busy === who) { S.gl.deleteSync(S.sync); S.sync = null; S.busy = null; } }
/** Share of the living cells of layer k that are missing (or belong to someone else) in what came back. */
export function missing(back, d, nx, ny, k) { let n = 0, bad = 0; for (let i = 0, q = k * nx * ny * 4, e = nx * ny * 4; i < e; i += 4) if (d[q + i] > 200) { n++; if (back[i] < 100 || back[i + 1] !== d[q + i + 1]) bad++; } return n > 20 ? bad / n : 0; }
