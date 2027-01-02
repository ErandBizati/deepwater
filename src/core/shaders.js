// Every shader program of the game is linked at the very start, all at once, on the driver's own threads, while the main thread builds the world.
// assets/shaders.bin holds their exact sources (made by `node tools/shaders.mjs`). three.js later asks for the same program and gets the finished one.
// A source that is not in the list (a changed shader, another card) is simply compiled when it is asked for, as before: a stale list costs time, never correctness.
const pool = new Map(), rec = []; let phase = 1, gl = null, total = 0, used = 0, missed = [];
const slot = (v, f, b) => { let m = pool.get(v); if (!m) pool.set(v, m = new Map()); const k = b + '\n' + f; let L = m.get(k); if (!L) m.set(k, L = []); return L; }, bindKey = b => b.map(x => x.join(':')).join();

/** Wraps the context's program calls. Call once, before three.js gets the context. record: keep the sources for tools/shaders.mjs. */
export function hookShaders(context, record = false) {
  gl = context; const P = WebGL2RenderingContext.prototype, src = new WeakMap(), real = p => p && p.dwReal || p;
  gl.shaderSource = (s, t) => { src.set(s, t); };
  gl.compileShader = () => {}; // done in linkProgram, and only for a program that is not in the pool
  gl.attachShader = (p, s) => { (p.dwSh ||= []).push(s); };
  gl.bindAttribLocation = (p, i, n) => { (p.dwBind ||= []).push([i, n]); };
  gl.linkProgram = p => {
    const [vs, fs] = p.dwSh, v = src.get(vs), f = src.get(fs), b = p.dwBind || [], L = total ? slot(v, f, bindKey(b)) : null;
    if (record) rec.push(p.dwRec = [v, f, b, 0, []]);
    if (L && L.length) { p.dwReal = L.pop(); used++; p.dwReal.dwGo?.(); return; }
    if (total) missed.push((/#define SHADER_NAME (.*)/.exec(f) || [, '?'])[1] + ' ' + v.length + '/' + f.length);
    for (const s of p.dwSh) { P.shaderSource.call(gl, s, src.get(s)); P.compileShader.call(gl, s); P.attachShader.call(gl, p, s); }
    for (const [i, n] of b) P.bindAttribLocation.call(gl, p, i, n); P.linkProgram.call(gl, p);
  };
  for (const n of ['useProgram', 'getProgramParameter', 'getProgramInfoLog', 'getActiveUniform', 'getUniformLocation', 'getActiveAttrib', 'getAttribLocation', 'getUniformBlockIndex', 'uniformBlockBinding', 'getActiveUniforms', 'getActiveUniformBlockParameter', 'getActiveUniformBlockName', 'validateProgram', 'getUniform', 'getAttachedShaders']) {
    const f = P[n]; gl[n] = n === 'useProgram' ? p => f.call(gl, p && p.dwReal || p) : (p, ...a) => f.call(gl, real(p), ...a);
  }
  if (record) { const f = gl.useProgram; gl.useProgram = p => { if (p?.dwRec && !p.dwRec[3]) p.dwRec[3] = phase; now = p; f(p); }; let now = null; // and into how many pictures at once it draws
    for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) { const d = P[k]; gl[k] = (...a) => { const r = now?.dwRec; if (r) { let m = 1; if (P.getParameter.call(gl, gl.FRAMEBUFFER_BINDING)) { m = 0; for (let i = 0; i < 4; i++) if (P.getFramebufferAttachmentParameter.call(gl, gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE)) m |= 1 << i; } if (!r[4].includes(m)) r[4].push(m); } d.call(gl, ...a); }; } }
  gl.deleteProgram = p => { if (p?.dwReal) P.deleteProgram.call(gl, p.dwReal); P.deleteProgram.call(gl, p); };
  return gl;
}

// Asking for an extension later would make the card wait for every shader under way, so all that three.js and the game use are asked for first.
const EXT = ['EXT_color_buffer_float', 'WEBGL_clip_cull_distance', 'OES_texture_float_linear', 'EXT_color_buffer_half_float', 'WEBGL_multisampled_render_to_texture', 'WEBGL_render_shared_exponent', 'EXT_texture_filter_anisotropic', 'KHR_parallel_shader_compile', 'WEBGL_multi_draw', 'EXT_disjoint_timer_query_webgl2', 'EXT_clip_control', 'WEBGL_provoking_vertex', 'EXT_float_blend', 'OES_draw_buffers_indexed', 'EXT_texture_norm16', 'WEBGL_polygon_mode', 'EXT_depth_clamp', 'EXT_conservative_depth', 'WEBGL_blend_func_extended'], DONE = 0x91B1;
/** The driver finishes a program at the link for one picture as its target. Drawn into two at once, or into none (shadows), it is built again at the first draw, up to 1.5 s for a long one, and the card waits.
 *  So each of those draws an invisible triangle now, while the main thread builds the world. Leaves the state of the context as it was. */
function touch(list) {
  if (!list.length) return; const P = WebGL2RenderingContext.prototype, g = (k, ...a) => P[k].apply(gl, a), old = { p: g('getParameter', gl.CURRENT_PROGRAM), d: g('getParameter', gl.DRAW_FRAMEBUFFER_BINDING), r: g('getParameter', gl.READ_FRAMEBUFFER_BINDING), v: g('getParameter', gl.VIEWPORT), a: g('getParameter', gl.VERTEX_ARRAY_BINDING), t: g('getParameter', gl.TEXTURE_BINDING_2D) }, fbs = new Map(), kill = [];
  for (const m of new Set(list.flatMap(p => p.dwMasks))) { const f = g('createFramebuffer'), B = []; g('bindFramebuffer', gl.FRAMEBUFFER, f); for (let i = 0; i < 4; i++) { B.push(m >> i & 1 ? gl.COLOR_ATTACHMENT0 + i : gl.NONE); if (!(m >> i & 1)) continue; const t = g('createTexture'); kill.push(t); g('bindTexture', gl.TEXTURE_2D, t); g('texStorage2D', gl.TEXTURE_2D, 1, gl.RGBA8, 4, 4); g('framebufferTexture2D', gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); }
    if (!m) { const t = g('createTexture'); kill.push(t); g('bindTexture', gl.TEXTURE_2D, t); g('texStorage2D', gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 4, 4); g('framebufferTexture2D', gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0); } g('drawBuffers', B); fbs.set(m, f); }
  const S = { 35682: 1, 35678: 1, 35679: 1, 35680: 1, 36289: 1, 36292: 1, 36293: 1, 36298: 1, 36299: 1, 36300: 1, 36303: 1, 36306: 1, 36307: 1, 36308: 1, 36311: 1 }; // sampler types: each kind needs its own unit, or the draw is refused
  for (const p of list) { g('useProgram', p); const n = g('getProgramParameter', p, gl.ACTIVE_UNIFORMS), unit = {}; let u = 0; for (let i = 0; i < n; i++) { const a = g('getActiveUniform', p, i); if (!S[a.type]) continue; const k = unit[a.type] ??= u++; g('uniform1iv', g('getUniformLocation', p, a.name), new Int32Array(a.size).fill(k)); } }
  g('bindTexture', gl.TEXTURE_2D, null); g('bindVertexArray', null); g('viewport', 0, 0, 4, 4); for (const p of list) for (const m of p.dwMasks) { g('bindFramebuffer', gl.FRAMEBUFFER, fbs.get(m)); g('useProgram', p); g('drawArraysInstanced', gl.TRIANGLES, 0, 3, 1); }
  g('useProgram', old.p); g('bindFramebuffer', gl.DRAW_FRAMEBUFFER, old.d); g('bindFramebuffer', gl.READ_FRAMEBUFFER, old.r); g('viewport', ...old.v); g('bindVertexArray', old.a); g('bindTexture', gl.TEXTURE_2D, old.t); for (const f of fbs.values()) g('deleteFramebuffer', f); for (const t of kill) g('deleteTexture', t); g('flush');
}
/** Starts all of them. First the few that draw while the world is being built (they must be finished: a draw with an unfinished program holds up the whole card), then the rest, dearest first.
 *  Returns { first, all, go }: promises that resolve when those are built and when everything is; the rest waits for go(), quiet() says that the main thread will be busy without the card for some seconds, and `queued` tells that three.js can ask for any of them. */
export function startShaders(url = new URL('../../assets/shaders.bin', import.meta.url)) {
  const none = Promise.resolve(0); if (!gl) return { first: none, all: none, queued: none, go() {}, quiet() {} }; for (const e of EXT) gl.getExtension(e);
  const P = WebGL2RenderingContext.prototype, par = gl.getExtension('KHR_parallel_shader_compile'), isDone = (fn, o) => !par || P[fn].call(gl, o, DONE) !== false;
  const tick = () => new Promise(r => setTimeout(r, 8)), fail = e => { console.warn('shader list not used: ' + e.message); return 0; };
  const link = async (list, lines) => {
    const text = L => { const o = new Array(L.length); for (let i = 0; i < L.length; i++) o[i] = lines[L[i]]; return o.join('\n'); }, made = new Map(), shader = (t, s) => { const k = t + s; let q = made.get(k); if (!q) { q = gl.createShader(t); P.shaderSource.call(gl, q, s); P.compileShader.call(gl, q); made.set(k, q); } return q; };
    const todo = []; let t = performance.now(); for (const [v, f, b, , m] of list) { const vs = text(v), fs = text(f); todo.push([shader(gl.VERTEX_SHADER, vs), shader(gl.FRAGMENT_SHADER, fs), b, vs, fs, m]); if (performance.now() - t > 12) { await tick(); t = performance.now(); } }
    if (par) for (const q of made.values()) while (!isDone('getShaderParameter', q)) await tick(); // all translations before any link: a link that waits for its translation behind other links holds up the card too
    const out = []; for (const [vs, fs, b, v, f, m] of todo) { const p = gl.createProgram(); P.attachShader.call(gl, p, vs); P.attachShader.call(gl, p, fs); for (const [i, n] of b) P.bindAttribLocation.call(gl, p, i, n); p.dwGo = () => { p.dwGo = null; P.linkProgram.call(gl, p); }; slot(v, f, bindKey(b)).push(p); total++; out.push(p); p.dwMasks = m; p.dwFs = f; }
    for (const q of made.values()) gl.deleteShader(q); return out;
  };
  // A link also takes some time of the card's own thread, and every question to the card waits for all links before it. So never more are on their way than the driver has threads for.
  const run = async L => { let busy = []; const most = 1.5 * (navigator.hardwareConcurrency || 8); for (const p of L) { if (!p.dwGo) { busy.push(p); continue; } while (busy.length >= most) { busy = busy.filter(q => !isDone('getProgramParameter', q)); if (busy.length >= most) await tick(); } p.dwGo?.(); gl.flush(); busy.push(p); } if (par) for (const p of busy) while (!isDone('getProgramParameter', p)) await tick(); };
  const list = fetch(url).then(async r => { if (!r.ok) throw Error('missing, make it with node tools/shaders.mjs'); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json(); });
  const first = list.then(async ({ lines, programs }) => { const L = await link(programs.filter(p => p[3] === 1), lines); await run(L); return L.length; }).catch(fail);
  let quiet; const calm = new Promise(r => { quiet = r; }); let ready; const queued = new Promise(r => { ready = r; }); let go; const gate = new Promise(r => { go = r; }), all = first.then(async n => { await gate; if (!n) { ready(); return 0; } const { lines, programs } = await list; const odd = p => p[4]?.length ? 0 : 1, L = await link(programs.filter(p => p[3] !== 1).sort((a, b) => odd(a) - odd(b) || (a[3] || 4) - (b[3] || 4) || b[1].length - a[1].length), lines); ready(); const O = L.filter(p => p.dwMasks?.length); await run(O); const rest = run(L.slice(O.length)); await calm; touch(O); await rest; return total; }).catch(fail);
  return { first, all, go, queued, quiet };
}
/** How the list fits: { total, used, missed: [names] }. */
export const shaderStats = () => ({ total, used, missed: missed.slice() });
/** Recorded programs, packed for tools/shaders.mjs. */
export function packShaders() { const ids = new Map(), lines = [], put = s => s.split('\n').map(l => { let i = ids.get(l); if (i === undefined) { ids.set(l, i = lines.length); lines.push(l); } return i; }); return { lines, programs: rec.map(([v, f, b, e, m]) => [put(v), put(f), b, e, m.filter(x => x !== 1)]) }; }
/** Programs of the list nobody has asked for yet. They stay for later (a first leak, a first storm). */
export const shadersPending = () => { if (!gl || !gl.getExtension('KHR_parallel_shader_compile')) return 0; let n = 0; for (const m of pool.values()) for (const L of m.values()) for (const p of L) if (!WebGL2RenderingContext.prototype.getProgramParameter.call(gl, p, 0x91B1)) n++; return n; };
/** Recorded with each program: 1 drawn while the world is built, 2 for the opening picture, 3 for what can only happen later (explosions, disasters, spells). They are linked in this order. */
export const shaderPhase = n => { phase = n; };
