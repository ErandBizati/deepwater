// The picture of the magic. A handful of pools that every spell draws with; nothing is shown or lit while no spell runs.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { fireVolume } from '../fx/fireVolume.js';
import { TRIANGLE, makeRT } from '../post/fullscreen.js';
import * as SH from './shaders.js';
import { Figures } from './figures.js';
const V = v => ({ value: v }), R = Math.random, TAU = Math.PI * 2, rr = (a, b) => a + (b - a) * R();
const OVER = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthTest: false, depthWrite: false, toneMapped: false };
const BOX = () => { const v = []; for (let i = 0; i < 8; i++) v.push(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1); return [new THREE.Float32BufferAttribute(v, 3), [0, 3, 1, 0, 2, 3, 4, 7, 6, 4, 5, 7, 0, 5, 4, 0, 1, 5, 2, 7, 3, 2, 6, 7, 0, 6, 2, 0, 4, 6, 1, 7, 5, 1, 3, 7]]; };
const STRIP = () => [new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3), [0, 1, 2, 2, 1, 3]];

/** Instances of vec4 records. ring: written once and drawn by age; otherwise the whole list is written again every frame. */
class Pool {
  constructor(cap, names, shape, ring) {
    this.cap = cap; this.w = names.length * 4; this.ring = ring; this.a = new Float32Array(cap * this.w); this.b = new THREE.InstancedInterleavedBuffer(this.a, this.w, 1).setUsage(THREE.DynamicDrawUsage); const g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', shape[0]); g.setIndex(shape[1]);
    names.forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.b, 4, i * 4))); g.instanceCount = 0; this.n = this.max = this.lo = 0; this.hi = -1; this.until = -1;
  }
  next(end = 0) {
    const i = this.n; if (!this.ring) { if (i >= this.cap) return -1; this.n++; return i * this.w; }
    this.n = (i + 1) % this.cap; if (i + 1 > this.max) this.max = i + 1; if (this.hi < 0) this.lo = this.hi = i; else { this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i); } if (end > this.until) this.until = end; return i * this.w;
  }
  _send(a, n) { this.b.clearUpdateRanges(); this.b.addUpdateRange(a * this.w, n * this.w); this.b.needsUpdate = true; }
  flush(now) {
    if (!this.ring) { const n = this.geo.instanceCount = this.n; if (n) this._send(0, n); this.n = 0; return n > 0; }
    if (this.max && now > this.until) { this.max = this.n = 0; this.hi = -1; } this.geo.instanceCount = this.max; if (this.hi >= 0) { this._send(this.lo, this.hi - this.lo + 1); this.hi = -1; } return this.max > 0;
  }
  clear() { this.n = this.max = 0; this.hi = -1; this.until = -1; this.geo.instanceCount = 0; }
}
const _c = new THREE.Color(), _q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3();
export class MagicFx {
  constructor(G) {
    this.G = G; this.now = 0; this.frame = 0; this.group = new THREE.Group(); this.group.name = 'magic'; this.fxGroup = new THREE.Group(); this.fxGroup.name = 'magic-fx'; const P = G.pipeline, e = env.u;
    let N = G.disasters?.fx?.vol?.noise?.texture; if (!N) { const d = new Uint8Array(16 ** 3 * 2); for (let i = 0; i < d.length; i++) d[i] = R() * 255; N = new THREE.Data3DTexture(d, 16, 16, 16); N.format = THREE.RGFormat; N.minFilter = N.magFilter = THREE.LinearFilter; N.wrapS = N.wrapT = N.wrapR = THREE.RepeatWrapping; N.needsUpdate = true; }
    this.uDepth = V(P.depthTexture); this.fire = fireVolume(G); this.fire?.users.add(this.uDepth); this.u = { ...e, uN: V(N), uDepth: this.uDepth, uCam: V(new THREE.Vector3()), uCamF: V(new THREE.Vector3()), uGain: V(1), uMist: V(1), uNow: V(0), uJit: V(0), uSteps: V(20) };
    const mat = (name, vs, fs, side) => new THREE.RawShaderMaterial({ name, glslVersion: THREE.GLSL3, vertexShader: SH.PRE + vs, fragmentShader: SH.PRE + fs, uniforms: this.u, ...OVER, side });
    const mesh = (p, m, order) => { const q = new THREE.Mesh(p.geo, m); q.frustumCulled = false; q.visible = false; q.renderOrder = order; return q; };
    this.volL = []; this.vol = new Pool(28, ['v0', 'v1', 'v2', 'v3'], BOX(), false); this.volScene = new THREE.Scene(); const vm = mesh(this.vol, mat('dw-magic-vol', SH.VOL_VS, SH.VOL_FS, THREE.BackSide), 0); vm.visible = true; this.volScene.add(vm);
    this.rt = makeRT(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.comp = new THREE.Mesh(TRIANGLE, new THREE.RawShaderMaterial({ name: 'dw-magic-comp', glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; void main(){ gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: SH.PRE + SH.COMP_FS, uniforms: { uV: V(this.rt.texture), uDepth: this.uDepth, uNear: e.uNear, uFar: e.uFar }, ...OVER }));
    this.comp.frustumCulled = false; this.comp.visible = false; this.comp.renderOrder = 14; this.comp.onBeforeRender = (r, s, cam) => this._march(r, cam);
    this.gl = new Pool(72, ['g0', 'g1', 'g2', 'g3'], BOX(), false); this.glM = mesh(this.gl, mat('dw-magic-glyph', SH.GLYPH_VS, SH.GLYPH_FS, THREE.BackSide), 12);
    this.st = new Pool(3600, ['s0', 's1', 's2', 's3'], STRIP(), true); this.stM = mesh(this.st, mat('dw-magic-streak', SH.STREAK_VS, SH.STREAK_FS, THREE.DoubleSide), 16);
    this.mo = new Pool(9000, ['m0', 'm1', 'm2', 'm3'], STRIP(), true); this.moM = mesh(this.mo, mat('dw-magic-mote', SH.MOTE_VS, SH.MOTE_FS, THREE.DoubleSide), 17);
    this.fxGroup.add(this.glM, this.comp, this.stM, this.moM); this.fig = new Figures(G); this.group.add(this.fig.group);
    this.lamps = [0, 1].map(() => { const l = new THREE.PointLight(0xffffff, 0, 10, 2); this.group.add(l); return { l, I: 0, k: 0, r: 10, col: [1, 1, 1] }; }); // always there, so no material is ever built again
    (P.later ||= []).push(c => this.warm(c));
  }
  // ---- what the spells call. p, d: arrays; col: [r, g, b] about 0..1
  /** A body of fire, mist, light... for this frame. kind: 0 comet 1 dark 2 cold 3 souls 4 dread 5 light 6 storm 7 red haze */
  volume(kind, p, r, col, amp = 1, { dir = [0, 1, 0], age = this.now, seed = 0, a = 0, b = 0 } = {}) { if (amp > .004 && r > 0) this.volL.push([p[0], p[1], p[2], r, col[0], col[1], col[2], kind, dir[0], dir[1], dir[2], amp, age, seed, a, b]); }
  /** A drawing for this frame. On the ground: 0 ring of signs 1 great ring 2 shock 3 cracks 4 light on the sea 5 frost 6 grave pool 7 burnt; in the air: 10 ring of signs 11 doorway; round: 20 dome 21 still hour 22 shell. n: which way it faces */
  glyph(kind, p, size, col, amp = 1, { n = null, age = 1, seed = 0, a = .35 } = {}) {
    if (!(amp > .003 && size > 0)) return; const o = this.gl.next(); if (o < 0) return; const d = this.gl.a; if (n) _q.setFromUnitVectors(UP, _v.set(n[0], n[1], n[2])); else _q.identity();
    d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2]; d[o + 3] = size; d[o + 4] = _q.x; d[o + 5] = _q.y; d[o + 6] = _q.z; d[o + 7] = _q.w; d[o + 8] = col[0]; d[o + 9] = col[1]; d[o + 10] = col[2]; d[o + 11] = kind; d[o + 12] = age; d[o + 13] = amp; d[o + 14] = seed; d[o + 15] = a;
  }
  streak(a, b, w0, w1, col, kind, life, seed = 0, s = 0) { if (this.still) return; const o = this.st.next(this.now + life), d = this.st.a; d[o] = a[0]; d[o + 1] = a[1]; d[o + 2] = a[2]; d[o + 3] = w0; d[o + 4] = b[0]; d[o + 5] = b[1]; d[o + 6] = b[2]; d[o + 7] = w1; d[o + 8] = col[0]; d[o + 9] = col[1]; d[o + 10] = col[2]; d[o + 11] = kind; d[o + 12] = this.now; d[o + 13] = life; d[o + 14] = seed; d[o + 15] = s; }
  /** Lightning between two points, with side branches. */
  arc(a, b, col, w = .05, life = .22, forks = 2, jag = .11) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || .01, n = Math.max(2, Math.min(5, Math.round(Math.log2(L / .35 + 1)))), sd = R(); let P = [a, b], q = L * jag;
    for (let k = 0; k < n; k++) { const Q = [P[0]]; for (let i = 1; i < P.length; i++) { const x = P[i - 1], y = P[i]; Q.push([(x[0] + y[0]) / 2 + rr(-q, q), (x[1] + y[1]) / 2 + rr(-q, q), (x[2] + y[2]) / 2 + rr(-q, q)], y); } P = Q; q *= .56; }
    const m = P.length - 1, lf = life * rr(.85, 1.15); for (let i = 0; i < m; i++) this.streak(P[i], P[i + 1], w, w, col, 0, lf, sd, forks ? 0 : (i + 1) / m);
    for (let f = 0; f < forks; f++) { const s = P[1 + (R() * (m - 1) | 0)], l = L * rr(.12, .3), e = [0, 1, 2].map(i => s[i] + (b[i] - a[i]) / L * l * .6 + rr(-l, l) * .7); this.arc(s, e, col, w * .5, life * .8, 0, .16); }
  }
  mote(p, v, col, size, life, mode = 0, t = null, delay = 0) { if (this.still) return; const o = this.mo.next(this.now + life + delay), d = this.mo.a; d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2]; d[o + 3] = this.now + delay; d[o + 4] = v[0]; d[o + 5] = v[1]; d[o + 6] = v[2]; d[o + 7] = life; d[o + 8] = col[0]; d[o + 9] = col[1]; d[o + 10] = col[2]; d[o + 11] = size; d[o + 12] = t ? t[0] : 0; d[o + 13] = t ? t[1] : 0; d[o + 14] = t ? t[2] : 0; d[o + 15] = mode; }
  /** n sparks thrown out from p; dir and cone make a jet of it. */
  burst(p, n, speed, col, size, life, { up = .4, mode = 0, dir = null, cone = 1 } = {}) {
    n = Math.round(n * this.lod(p)); for (let i = 0; i < n; i++) { const a = R() * TAU, y = rr(-1, 1), h = Math.sqrt(1 - y * y), s = speed * (.25 + .95 * R()); let x = Math.cos(a) * h, z = Math.sin(a) * h, w = y + up; if (dir) { x = dir[0] + x * cone; w = dir[1] + y * cone + up * .3; z = dir[2] + z * cone; } this.mote(p, [x * s, w * s, z * s], col, size * rr(.5, 1.4), life * rr(.45, 1.2), mode); }
  }
  /** n sparks that are drawn in from a shell of radius r. */
  gather(p, r, n, col, size, life) { n = Math.round(n * this.lod(p) + R() * .9); for (let i = 0; i < n; i++) { const a = R() * TAU, y = rr(-.7, 1), h = Math.sqrt(Math.max(0, 1 - y * y)), q = r * rr(.5, 1.15); this.mote([p[0] + Math.cos(a) * h * q, p[1] + y * q, p[2] + Math.sin(a) * h * q], [rr(-1, 1), rr(-1, 1), rr(-1, 1)], col, size * rr(.5, 1.3), life * rr(.6, 1.1), 1, p); } }
  lod(p) { const c = this.G.camera?.position; if (!c) return 1; const d = Math.hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z); return d < 60 ? 1 : d < 200 ? .6 : d < 700 ? .32 : .12; }
  /** How much light a spell may pour on the ground: a little more than the sun by day, a camp fire's worth by night. */
  _cap() { const c = env.u.uSunColor.value; return .9 + 1.1 * (c.r * .21 + c.g * .72 + c.b * .07); }
  _tame(p, I, reach, over) { const g = Math.max(this.G.ocean?.heightAt?.(p[0], p[2]) ?? -1e9, this.G.terrain?.heightAt?.(p[0], p[2]) ?? -1e9), h = p[1] - g, up = h > -1 && h < reach * .3 ? reach * .3 - h : 0, y = Math.max(.6, h + up); return [up, h > -1 ? Math.min(I, this._cap() * over * y * y) : I]; }
  /** Steady light for this frame: the strongest wins the lamps, a small pale one in the middle and a coloured one round it, so the edge has the colour. It ends at its reach (metres) and also shines on the sea below. I in candela. */
  light(p, col, I, sea = true, reach = 2.5 + .34 * Math.sqrt(I)) {
    if (!(I > .5)) return; const G = this.G, c = G.camera.position, k = I / (400 + (p[0] - c.x) ** 2 + (p[1] - c.y) ** 2 + (p[2] - c.z) ** 2), A = this.lamps[0], B = this.lamps[1];
    if (k > A.k) { if (A.k > B.k && Math.hypot(A.x - p[0], A.y - p[1], A.z - p[2]) > 4) this._lamp(B, A.src, A.c0, A.I0, A.reach, A.k); A.src = p; A.c0 = col; A.I0 = I; A.reach = reach; A.x = p[0]; A.y = p[1]; A.z = p[2]; this._lamp(A, p, col, I, reach, k); } else if (k > B.k) this._lamp(B, p, col, I, reach, k);
    if (!sea) return; const y = G.ocean?.heightAt?.(p[0], p[2]) ?? -1e9, h = p[1] - y; if (h > -.5 && h < 90 && y > (G.terrain?.heightAt?.(p[0], p[2]) ?? -1e9)) this.glyph(4, [p[0], y, p[2]], Math.min(160, 14 + Math.sqrt(I) * .8), col, Math.min(3, I / 2600) * (.2 + .5 * env.u.uNight.value + .25 * env.storm), { a: Math.max(1.5, h) });
  }
  _lamp(L, p, col, I, reach, k) { const t = this.now, fl = .84 + .10 * Math.sin(t * 13.1 + reach) * Math.sin(t * 7.7 + 1.3) + .08 * Math.sin(t * 31 + reach * 3), [up, i] = this._tame(p, I, reach, 1); L.k = k; L.I = i * fl; L.r = reach; L.l.position.set(p[0], p[1] + up, p[2]); const q = Math.max(col[0], col[1], col[2]); L.col = col; L.l.color.setRGB((col[0] / q) ** 1.35, (col[1] / q) ** 1.35, (col[2] / q) ** 1.35); }
  /** Short light from the common pool. */
  flash(p, col, I, life) { if (this.still) return; const [up, i] = this._tame(p, I, 2 + .2 * Math.sqrt(I), 2.5); this.G.effects?._light?.(p[0], p[1] + up, p[2], i, life, col[0], col[1], col[2]); }
  /** Something so bright that the eye closes a little (0..1): keeps the drawing in the heart of a fireball. r: its size. */
  dazzle(p, r, k = 1) { const c = this.G.camera.position, d = Math.hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z), v = k * Math.min(1, 3.2 * r / Math.max(r, d)) ** 2; if (v > this.glare) this.glare = v; }
  heat(p, r, k) { const H = this.G.pipeline.heat; if (H && H.length < 4) H.push({ x: p[0], y: p[1], z: p[2], radius: r, k, magic: true }); }
  // ---- frame
  /** still: the game is paused. What is drawn anew every frame stays, but nothing that lasts may be added. */
  begin(still = false) { this.still = still; const H = this.G.pipeline.heat; if (H?.length) for (let i = H.length - 1; i >= 0; i--) if (H[i].magic) H.splice(i, 1); this.volL.length = 0; this.gl.n = 0; this.glare = 0; for (const L of this.lamps) L.k = L.I = 0; this.fig.begin(); }
  end(dt, camera) {
    this.now += dt; if (this.now > 3600 && !this.st.max && !this.mo.max) this.now = 0; const u = this.u, e = camera.matrixWorld.elements; u.uNow.value = this.now; u.uCam.value.set(e[12], e[13], e[14]); u.uCamF.value.set(-e[8], -e[9], -e[10]);
    u.uMist.value = 1 - .68 * env.u.uNight.value; u.uGain.value = 1 - .72 * env.u.uNight.value; // the eye opens at night: the same fire would burn the picture out
    { const [A, B] = this.lamps; if (A.k && !B.k) { B.l.position.copy(A.l.position); const q = Math.max(...A.col); B.l.color.setRGB(.45 + .55 * A.col[0] / q, .45 + .55 * A.col[1] / q, .45 + .55 * A.col[2] / q); B.r = A.r * .42; B.I = A.I * .45; A.I *= .75; } }
    for (const L of this.lamps) { if (L.l.intensity !== L.I) L.l.intensity = L.I; if (L.I) L.l.distance = L.r; }
    { const F = this.G.pipeline.flash, g = this.glare * .9; if (F) { if (g > .012 && g > F.bright) { F.bright = g; this.shut = true; } else if (this.shut && !this.glare) { this.shut = false; if (!this.G.disasters?.blast?.nuke?.active) F.bright = 0; } } }
    const c = camera.position, Q = this.volL; if (Q.length) { const far = a => (a[0] - c.x) ** 2 + (a[1] - c.y) ** 2 + (a[2] - c.z) ** 2; if (Q.length > 1) Q.sort((a, b) => far(b) - far(a)); for (const q of Q) if (q[7] > 1) { const d = Math.sqrt(far(q)) / q[3]; if (d < 1.1) q[11] *= .22 + .78 * Math.min(1, d / 1.1) ** 2; } /* inside a haze one must still see */ for (let i = Math.max(0, Q.length - this.vol.cap); i < Q.length; i++) this.vol.a.set(Q[i], this.vol.next()); }
    this.comp.visible = this.vol.flush(); this.glM.visible = this.gl.flush(); this.stM.visible = this.st.flush(this.now); this.moM.visible = this.mo.flush(this.now); this.fig.end();
    if (this.fire && (this.comp.visible || this.glM.visible || this.stM.visible || this.moM.visible)) this.fire.pre.visible = true; // depth with the sea in it; the substances switch it off again next frame
  }
  _march(r, cam) {
    if (cam.isArrayCamera) return; const P = this.G.pipeline, w = Math.ceil(P.width / 2), h = Math.ceil(P.height / 2), prev = r.getRenderTarget(), u = this.u; if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h); u.uJit.value = (this.frame++ % 64) * .61803399 % 1; u.uSteps.value = env.quality === 'ultra' ? 26 : env.quality === 'medium' ? 14 : 20;
    const ac = r.autoClear, col = r.getClearColor(_c), al = r.getClearAlpha(); r.autoClear = false; r.setRenderTarget(this.rt); r.setClearColor(0, 0); r.clear(true, false, false); r.setClearColor(col, al); r.render(this.volScene, cam); r.autoClear = ac; r.setRenderTarget(prev);
  }
  warm(cam) {
    const r = this.G.renderer, c = cam.position, p = [c.x, c.y - 1, c.z - 6], prev = r.getRenderTarget(), ac = r.autoClear;
    try { this.begin(); for (let k = 0; k < 8; k++) this.volume(k, p, 2, [1, .4, .1]); for (const k of [0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 20, 21, 22]) this.glyph(k, p, 2, [1, 1, 1]); for (let k = 0; k < 4; k++) this.streak(p, [p[0] + 1, p[1], p[2]], .1, .1, [1, 1, 1], k, 1); this.mote(p, [0, 1, 0], [1, 1, 1], .1, 1); this.end(0, cam); this._march(r, cam); r.autoClear = false; r.setRenderTarget(this.G.pipeline.rtLit); r.render(this.fxGroup, cam); } finally { r.autoClear = ac; r.setRenderTarget(prev); this.clear(); }
  }
  clear() { this.begin(); for (const p of [this.vol, this.gl, this.st, this.mo]) p.clear(); this.comp.visible = this.glM.visible = this.stM.visible = this.moM.visible = false; for (const L of this.lamps) L.l.intensity = 0; this.fig.clear(); }
}
