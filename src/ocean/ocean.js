// Ocean: GPU FFT cascades + CPU mirror + clipped quadtree surface. See DESIGN.md section A.
import { Swimmers } from './swim.js';
import { DryAtlas, DRYN, LIPN } from './dryAtlas.js';
import * as THREE from 'three';
import { env } from '../core/env.js';
import * as S from './shaders.js';
import { Spectrum, OceanCPU, LENGTHS, LOOP, N } from './spectrum.js';
import { Ripples } from './ripples.js';
import { Waves, MAXW } from './waves.js';
import { Rays } from './rays.js';
import { OilFlow } from './oil.js';
export { WATER_GLSL } from './shaders.js';

class Pass { // full-screen passes that leave the renderer as they found it
  constructor(r) { this.r = r; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); this.quad = new THREE.Mesh(g); this.quad.frustumCulled = false; this.cam = new THREE.Camera(); this._c = [null, 0, 0, true]; }
  mat(fs, uniforms, defines = {}) { return new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: S.FS_VERT, fragmentShader: fs, uniforms, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending }); }
  begin() { const r = this.r; this._c = [r.getRenderTarget(), r.getActiveCubeFace(), r.getActiveMipmapLevel(), r.autoClear]; r.autoClear = false; }
  end() { const r = this.r; r.setRenderTarget(this._c[0], this._c[1], this._c[2]); r.autoClear = this._c[3]; }
  /** Rectangles [x0,y0,x1,y1] in units of the target, drawn instead of the whole target by drawPart. */
  part(rects) { const P = []; for (const [a, b, c, d] of rects) { const [x, y, X, Y] = [a, b, c, d].map(v => v * 2 - 1); P.push(x, y, 0, X, y, 0, X, Y, 0, x, y, 0, X, Y, 0, x, Y, 0); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); const m = new THREE.Mesh(g); m.frustumCulled = false; return m; }
  drawPart(m, mat, rt) { m.material = mat; this.drawMesh(m, rt); }
  drawMesh(m, rt, layer = 0) { this.r.setRenderTarget(rt, layer); this.r.render(m, this.cam); }
  draw(mat, rt, layer = 0) { this.quad.material = mat; this.drawMesh(this.quad, rt, layer); }
}

const _mid = new THREE.Vector3(), _inv = new THREE.Matrix4(), MAXT = 900, lerp = (a, b, x) => a + (b - a) * x, sat = x => Math.min(1, Math.max(0, x));

const v4s = n => Array.from({ length: n }, () => new THREE.Vector4());
export class Ocean {
  constructor(renderer, opts = {}) {
    this.renderer = renderer; this.pass = new Pass(renderer); this.focus = null; // optional {x,z}: centre of the interactive window (default: camera)
    this.options = { ssr: true, undersideFog: true, foam: 1, quality: opts.quality || env.quality };
    this.spectrum = new Spectrum(opts.seed); this.cpu = new OceanCPU(this.spectrum); this.time = 0; this.under = false; if (opts.worker !== false && typeof Worker !== 'undefined') { this.cpu.startWorker(opts.seed); this._startBuilder(opts.seed); }
    this.oil = new OilFlow(this); this.swim = new Swimmers(this); this.stainTex = new THREE.DataTexture(this.oil.stain, 256, 256, THREE.RedFormat); this.stainTex.minFilter = this.stainTex.magFilter = THREE.LinearFilter; this.stainTex.needsUpdate = true; this._sg = [0, 0, 0, 0]; this.waves = new Waves(); this.cpu.waves = this.waves; this.waves.depthAt = (x, z) => this.cpu.depthAt(x, z);
    this.h0 = [0, 1].map(() => { const x = new THREE.DataTexture(new Float32Array(16 * N * N), 2 * N, 2 * N, THREE.RGBAFormat, THREE.FloatType); x.needsUpdate = true; return x; });
    const ft = () => new THREE.WebGLRenderTarget(2 * N, 2 * N, { count: 2, type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.fft = [ft(), ft()];
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const arr = () => {
      const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, depthBuffer: false };
      const rt = new THREE.WebGLArrayRenderTarget(N, N, 4, { ...o, count: 3 });
      for (let i = 0; i < 3; i++) { const t = new THREE.DataArrayTexture(null, N, N, 4); Object.assign(t, { type: o.type, format: o.format, wrapS: o.wrapS, wrapT: o.wrapT, magFilter: o.magFilter, minFilter: o.minFilter, generateMipmaps: true, anisotropy: i ? aniso : 1, isRenderTargetTexture: true, renderTarget: rt }); rt.textures[i] = t; }
      return rt;
    };
    this.maps = [arr(), arr()];
    this.uE = { uH0: { value: this.h0[0] }, uH0b: { value: this.h0[1] }, uT: { value: new THREE.Vector4() }, uMix: { value: 1 } };
    this.uF = { uA: { value: null }, uB: { value: null }, uP: { value: [1, N] }, uSign: { value: 1 } };
    this.uR = { uA: { value: null }, uB: { value: null }, uPrev: { value: null }, uLayer: { value: 0 }, uFoam: { value: new THREE.Vector2(9, 10) }, uDecay: { value: 1 }, uMix: { value: 0 }, uL: { value: 1 } };
    this.mE = this.pass.mat(S.EVOLVE, this.uE); this.setPlan([16, 16]); this.mR = this.pass.mat(S.RESOLVE, this.uR);
    this.foamTex = new THREE.WebGLRenderTarget(1024, 1024, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, depthBuffer: false });
    this.ripples = new Ripples(renderer, this.pass, 512);
    this.pass.begin(); { const m = this.pass.mat(S.FOAM_TEX, {}); this.pass.draw(m, this.foamTex); m.dispose(); } this.pass.end();
    this._mesh(); this.ripples.share(this.u); this._w = { wind: -1, dir: 0, chop: 1 }; this._target = { wind: env.wind, dir: env.windDir, chop: 1 }; this._dir = null; this._building = false; this._lt = 0;
    this._ctl = { height: 1, length: 1, chop: 1 }; this._ctlT = { height: 1, length: 1, chop: 1 }; this._tau = [0, 0, 0, 0]; this._st = [null, null]; this._b0 = -1e9; this._bT = 1; this._gp = [0, 0];
    const st = this.spectrum.make(this._target.wind, this._target.dir, 1); this._w = { ...this._target }; this._adopt(st, true); this._adopt(st, true); this._controls(0, true); this.cpu.reset(0);
  }

  _mesh() {
    const q = this.options.quality, n = q === 'ultra' ? 48 : q === 'medium' ? 20 : 32, cell = 8 / n; this.n = n; this.R0 = 32;
    const g = this.geo = new THREE.InstancedBufferGeometry(), P = new Float32Array((n + 1) * (n + 1) * 3), I = new Uint16Array(n * n * 6);
    for (let j = 0, k = 0; j <= n; j++) for (let i = 0; i <= n; i++) { P[k++] = i / n; P[k++] = 0; P[k++] = j / n; }
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; if ((i + j) & 1) I.set([a, c, b, b, c, d], k); else I.set([a, c, d, a, d, b], k); k += 6; }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(I, 1));
    this.tiles = new THREE.InstancedBufferAttribute(new Float32Array(MAXT * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aTile', this.tiles); g.instanceCount = 0;
    const t1 = new THREE.DataTexture(new Float32Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.FloatType); t1.needsUpdate = true; const tL = this._tL = new THREE.DataArrayTexture(new Uint8Array(8), 1, 1, 2); tL.needsUpdate = true;
    const t3 = new THREE.Data3DTexture(new Uint8Array(1), 1, 1, 1); t3.format = THREE.RedFormat; t3.needsUpdate = true; this._t1 = t1; this._t3 = t3;
    const m4 = () => new THREE.Matrix4(), v = (...a) => ({ value: new THREE.Vector4(...a) }), r = this.ripples;
    this.u = { ...env.u, uDisp: { value: null }, uInvL: v(...LENGTHS.map(x => 1 / x)), uOffX: v(0, 0, 0, 0), uOffZ: v(0, 0, 0, 0), uGain: v(1, 1, 1, 1), uGs: v(1, 1, 1, 1), uLam: v(1, 1, 1, 1), uSharp: { value: 0 }, uGrp: { value: new THREE.Vector2() }, uWv: { value: this.waves.p }, uWvN: { value: 0 }, uWvF: { value: 0 }, uLandT: { value: tL }, uLandK: { value: new THREE.Vector2(0, 1) }, uLand: v(0, 0, 1, 0), uLandMix: { value: 0 },
      uHiz: { value: t1 }, uHizOn: { value: false }, uSlick: { value: t1 }, uDkA: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uDkB: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uSlickW: v(0, 0, 1, 0), uSlickC: { value: new THREE.Vector3(.2, .9, .2) }, uDeriv: { value: null }, uMom: { value: null }, uRip: { value: r.out.texture }, uFoamWin: { value: null }, uFoamTex: { value: this.foamTex.texture }, uRipOn: r.u.uRipOn, uWin: { value: r.win }, uWin2: { value: r.win2 },
      uCloudShadow: { value: t1 }, uCloudShadowWin: v(0, 0, 1, 0), uSceneCol: { value: t1 }, uSceneDep: { value: t1 }, uTerrain: { value: t1 }, uTerrA: v(0, 0, 1, 0), uTerrB: { value: new THREE.Vector2(1, 0) }, uSurf: { value: 0 }, uDryA: { value: t3 }, uDryO: { value: v4s(DRYN) }, uDryS: { value: v4s(DRYN) }, uFire: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uFireN: { value: 0 }, uDryM: { value: Array.from({ length: DRYN }, m4) }, uDryN: { value: 0 }, uLipA: { value: v4s(LIPN) }, uLipB: { value: v4s(LIPN) }, uLipN: { value: 0 },
      uCam: { value: new THREE.Vector3() }, uEnvI: v(1, 0, 6, 60), uVP: { value: m4() }, uView: { value: m4() }, uProj: { value: new THREE.Vector2(1, 1) }, uMss: v(0, 0, 0, 0), uFlags: v(0, 1, 0, 1), uWindV: v(1, 0, 7, 0.6), uFoamAmt: { value: 1 }, uJit: { value: 0 }, uGrid: { value: new THREE.Vector2(n, this.R0) }, uCell0: { value: cell }, uOpenA: v(0, 0, 1, 0), uOpenB: v(0, 0, 0, 0), uOpenC: v(0, 0, 0, .75) };
    this.dryAtlas = new DryAtlas(this.renderer, this.u); this.u.uTime = { value: 0 }; this.u.uBody = { value: 0 }; this.u.uMuck = v(0, 0, 0, 0); this.u.uStorm = v(1, 0, 0, 0); this.u.uStormL = v(0, 0, 0, 0); this.u.uStormV = { value: new THREE.Vector2(40, 0) }; this._storm = false;
    const mat = (name, defines) => new THREE.ShaderMaterial({ name, glslVersion: THREE.GLSL3, vertexShader: S.SURF_VERT, fragmentShader: S.SURF_FRAG, uniforms: this.u, defines, side: THREE.DoubleSide });
    this.material = mat('Ocean', {}); this.lite = mat('Ocean lite', { LITE: 1 }); // one picture, two amounts of work; follow() takes the smallest that will do
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.frustumCulled = false; this.mesh.name = 'ocean'; this.mesh.matrixAutoUpdate = false; this.mesh.onBeforeRender = () => this._hiz();
    for (const m of [this.lite]) { const o = new THREE.Mesh(g, m); o.visible = false; o.matrixAutoUpdate = false; this.mesh.add(o); } // never drawn: gets the other shaders compiled while loading
    this._fr = new THREE.Frustum(); this._bx = new THREE.Box3(); this._sorted = [];
  }

  /** Coarse nearest-distance picture of the scene depth, made just before the surface is drawn (see S.HIZ). */
  _hiz() {
    const u = this.u, d = u.uSceneDep.value, im = d.image, on = u.uHizOn.value = this.options.hiz !== false && u.uFlags.value.y > 0.5 && im && im.width > 64; if (!on) return;
    const W = Math.ceil(im.width / 4), H = Math.ceil(im.height / 4), w = Math.ceil(im.width / 16), h = Math.ceil(im.height / 16), P = this.pass;
    if (!this.hz) { this.uZ = { uA: { value: null }, uNear: env.u.uNear, uFar: env.u.uFar }; this.mZ = S.HIZ.map(f => P.mat(f, this.uZ)); this.hz = [THREE.RedFormat, THREE.RGBAFormat, THREE.RGBAFormat].map(format => new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType, format, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false })); }
    const Z = this.hz; if (Z[0].width !== W || Z[0].height !== H) { Z[0].setSize(W, H); Z[1].setSize(w, h); Z[2].setSize(w, h); }
    P.begin(); let s = d; for (let i = 0; i < 4; i++) { const o = Z[i && 2 - (i & 1)]; this.uZ.uA.value = s; P.draw(this.mZ[i], o); s = o.texture; } P.end(); u.uHiz.value = s;
  }

  /** Radices of the FFT passes along each axis (product N). Along x only the rows that hold waves are transformed. */
  setPlan(R) {
    for (const p of this.plan || []) p.m.dispose(); this.plan = []; for (let ax = 0; ax < 2; ax++) { let ns = 1; for (const r of R) { this.plan.push({ m: this.pass.mat(S.FFTR, this.uF, { TWO: 1, R: r, AX: ax, ...(ns === 1 ? { BANDED: 1 } : {}) }), ns, ax }); ns *= r; } }
    if (!this.rows) { const q = []; for (let c = 0; c < 4; c++) { const x = (c & 1) / 2, y = (c >> 1) / 2, b = S.BAND[c], e = 1 / (2 * N); q.push([x, y, x + 0.5, y + (b + 1) * e], [x, y + (N - b) * e, x + 0.5, y + 0.5]); } this.rows = this.pass.part(q); }
  }

  setWeather(wind, windDir = 0, chop = 1) { this._target.wind = wind; this._target.dir = windDir; this._target.chop = chop; }
  /** Hurricane foam: down-wind direction, streak speed m/s, cover and veil 0..1, flash = Vector4 (position, strength; kept by reference). No arguments: off. */
  setStorm(x, z, speed, cover, veil, flash) { const u = this.u; this._storm = x !== undefined; if (this._storm) { u.uStorm.value.set(x, z, cover, veil); u.uStormV.value.x = speed; if (flash) u.uStormL.value = flash; } }
  /** Player multipliers over the weather sea: { height 0..5, length .4..3, chop 0..2 (1 = weather), dir radians or null }. Eased in; GPU and CPU use the same numbers. */
  setWaveControl(c = {}) { const T = this._ctlT, f = (k, a, b) => { if (Number.isFinite(c[k])) T[k] = Math.min(b, Math.max(a, c[k])); }; f('height', 0, 5); f('length', 0.4, 3); f('chop', 0, 2); if ('dir' in c) this._dir = Number.isFinite(c.dir) ? c.dir : null; }
  get waveControl() { return { ...this._ctlT, dir: this._dir }; }

  _startBuilder(seed) { // new weather spectra are computed in a second worker, so a change of weather never costs a frame
    try { const w = this._bw = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.postMessage({ seed, builder: 1 }); w.onmessage = e => { if (this._skip) { this._skip--; return; } this._built = e.data; }; w.onerror = () => { this._bw = null; this._building = false; }; } catch { this._bw = null; }
  }
  _adopt(st, now) { // the spectrum being shown becomes A, the new one B; mix runs over wave time
    const h = this.h0; h.reverse(); h[1].image.data = st.atlas; h[1].needsUpdate = true; this.uE.uH0.value = h[0]; this.uE.uH0b.value = h[1]; this._st[0] = this._st[1] || st; this._st[1] = st;
    const rate = this.cpu.rate; this._bT = 1.6 * rate; this._b0 = now ? this._tau[0] - this._bT - 1 : this._tau[0] + 0.65; this.cpu.blendTo(st.h0, this._b0, this._bT); if (now) this.cpu.ready = false;
  }
  /** Foam left by earlier waves is gone with the next frames. */
  clearFoam() { this._noFoam = 3; }
  /** Hard reset: the sea is at once the one the weather asks for, no leftover storm. Costs one spectrum build. */
  settle() {
    const T = this._target, W = this._w, dir = this._dir ?? T.dir; for (const k in this._ctl) this._ctl[k] = this._ctlT[k];
    if (!this._building && !this._built && W.wind === T.wind && W.dir === dir && this._tau[0] >= this._b0 + this._bT) { for (const x of this.h0) x.needsUpdate = true; return; } // nothing to work out, but whatever the graphics card holds is sent again
    if (this._building && !this._built) this._skip = (this._skip | 0) + 1; this._building = false; this._built = null;
    W.wind = T.wind; W.dir = dir; const st = this.spectrum.make(W.wind, W.dir, 1); this._adopt(st, true); this._adopt(st, true); this._controls(0, true); this.cpu._restart(this._tau[0]);
  }
  _weather(dt) {
    const T = this._target, W = this._w, dir = this._dir ?? T.dir; let dd = Math.abs(dir - W.dir) % (2 * Math.PI); dd = Math.min(dd, 2 * Math.PI - dd);
    if (this._built) { const st = this._built; this._built = null; this._building = false; this._adopt(st, dt <= 0); }
    if (this._building || this._tau[0] < this._b0 + this._bT || (Math.abs(T.wind - W.wind) < 0.02 && dd < 0.004)) return;
    W.wind = T.wind; W.dir = dir; if (this._bw) { this._building = true; this._bw.postMessage({ build: [W.wind, W.dir, 1], id: 1 }); } else this._adopt(this.spectrum.make(W.wind, W.dir, 1), dt <= 0);
  }
  /** Wind that would raise a sea of height hs, starting from the wind U0 that raises h0. */
  _windOf(U0, h0, hs) { if (Math.abs(hs - h0) < 1e-3 * h0) return U0; let a = 0, b = 34; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (Spectrum.hsOf(m) * h0 < hs * Spectrum.hsOf(U0)) a = m; else b = m; } return (a + b) / 2; }
  /** Per-frame look-up numbers: wave clocks, tile scales, gains and foam thresholds, from weather + player control. */
  _controls(d, snap) {
    const C = this._ctl, T = this._ctlT, q = snap ? 1 : 1 - Math.exp(-Math.max(d, 0) * 1.8); for (const k in C) C[k] = Math.abs(T[k] - C[k]) < 1e-4 ? T[k] : C[k] + (T[k] - C[k]) * q;
    const u = this.u, H = C.height, ch = C.chop * this._target.chop, cpu = this.cpu, f = this.focus || u.uCam.value, inv = u.uInvL.value, ox = u.uOffX.value, oz = u.uOffZ.value;
    const m = this._mix = Math.min(1, Math.max(0, (this._tau[0] - this._b0) / this._bT)), A = this._st[0], B = this._st[1], mss = u.uMss.value, cf = 0.3 + 0.7 * ch, X = c => lerp(A.mss[c], B.mss[c], m);
    const len = Math.max(C.length, H * Math.sqrt(X(0) + X(1)) / 0.29), s = [len, len, Math.pow(len, 0.4), 1]; // water cannot stand steeper than this: waves raised past it grow longer instead (never reached by the weather itself)
    const g = [H, H, Math.min(Math.min(2.2, Math.sqrt(H)) * cf, Math.max(1, 0.24 * s[2] / Math.sqrt(X(2) + 1e-9))), Math.min(Math.min(1.3, Math.sqrt(H)) * (0.45 + 0.55 * ch), Math.max(1, 0.30 / Math.sqrt(X(3) + 1e-9)))];
    let base = 0; const gs = u.uGs.value, lam = u.uLam.value, lb = [];
    for (let c = 0; c < 4; c++) {
      this._tau[c] += d / Math.sqrt(s[c]); const n = 1 / (LENGTHS[c] * s[c]), o = inv.getComponent(c); if (Math.abs(n - o) > 1e-12) { ox.setComponent(c, (ox.getComponent(c) + f.x * (o - n)) % 1); oz.setComponent(c, (oz.getComponent(c) + f.z * (o - n)) % 1); inv.setComponent(c, n); }
      mss.setComponent(c, X(c)); gs.setComponent(c, g[c] / s[c]);
    }
    const x = mss.x, y = mss.y, ck = ch <= 1 ? 0.35 + 0.65 * ch : 1 + 0.3 * (ch - 1), l0 = (gx, k) => Math.min(1.45 * k, 0.33 * Math.min(1.1, k) / Math.sqrt(gx * (x + y) + 1e-9)); lam.x = lam.y = l0(gs.x * gs.x, ck); lam.z = Math.min(1.1, 0.26 / Math.sqrt(mss.z * gs.z * gs.z + 1e-9)) * ck; lam.w = Math.min(0.9, 0.18 / Math.sqrt(mss.w * gs.w * gs.w + 1e-9)) * ck;
    lb[0] = lb[1] = l0(1, 1); lb[2] = Math.min(1.1, 0.26 / Math.sqrt(mss.z + 1e-9)); lb[3] = Math.min(0.9, 0.18 / Math.sqrt(mss.w + 1e-9)); for (let c = 0; c < 4; c++) { const e = Math.max(lb[c], lam.getComponent(c) * gs.getComponent(c)) * Math.sqrt(mss.getComponent(c)) + 1e-4; /* spread of the compression there really is, so sliders cannot push the whole sea past breaking */ this._sg[c] = e; base += e * e * (c === 3 ? 0.5 : 1); }
    const U0 = lerp(A.wind, B.wind, m), hs = this.hs = lerp(A.hs, B.hs, m) * H, m01 = Math.sqrt(lerp(A.m0[0] + A.m0[1], B.m0[0] + B.m0[1], m)); u.uGain.value.set(...g); const sharp = u.uSharp.value = 0.055 / Math.max(m01 * Math.max(H, 0.02), 0.02);
    const wd = m < 0.5 ? A.windDir : B.windDir; let a = this._wd ?? wd, e = (wd - a) % (2 * Math.PI); if (e > Math.PI) e -= 2 * Math.PI; if (e < -Math.PI) e += 2 * Math.PI; a = this._wd = snap ? wd : a + e * Math.min(1, d * 1.5); u.uWindV.value.set(Math.cos(a), Math.sin(a), U0, hs); u.uSurf.value = cpu.surf = Math.min(0.55, 0.10 + 0.11 * hs);
    const U = this._windOf(U0, hs / Math.max(H, 1e-3), hs), more = (0.35 * Math.min(1, Math.max(0, ch - 1)) + 0.25 * Math.min(1, Math.max(0, gs.x - 1))) * sat((26 - U) / 12); // foam of the wind that would raise this sea, a little more where it is steepened
    this._foamQ = (U < 3.5 ? 6 : U < 8 ? lerp(3.4, 2.75, (U - 3.5) / 4.5) : U < 15 ? lerp(2.75, 2.3, (U - 8) / 7) : lerp(2.3, 2.05, sat((U - 15) / 10))) - more;
    const w = (U < 3.5 ? 5 : U < 8 ? lerp(3.2, 2.35, (U - 3.5) / 4.5) : U < 15 ? lerp(2.35, 1.85, (U - 8) / 7) : lerp(1.85, 1.55, sat((U - 15) / 13))) - more * 0.6, sb = Math.sqrt(base); this.ripples.u.uWc.value.set(Math.min(0.97, w * sb), Math.min(1.3, (w + 0.75) * sb), U, 1);
    const gp = this._gp; gp[0] = (gp[0] + d * 0.05) % (2 * Math.PI); gp[1] = (gp[1] + d * 0.041) % (2 * Math.PI); u.uGrp.value.set(gp[0], gp[1]);
    cpu.rate = 1 / Math.sqrt(len); cpu.inv[0] = inv.x; cpu.inv[1] = inv.y; cpu.off[0] = ox.x; cpu.off[1] = oz.x; cpu.off[2] = ox.y; cpu.off[3] = oz.y; cpu.gain[0] = g[0]; cpu.gain[1] = g[1]; cpu.lam[0] = lam.x; cpu.lam[1] = lam.y; cpu.sharp = sharp; cpu.gp[0] = gp[0]; cpu.gp[1] = gp[1];
  }

  /** t: simulated seconds, dt: step (0 while paused). Runs all GPU simulation passes and the CPU mirror. */
  update(t, dt) {
    const d = t - this._lt; this._lt = t; this._weather(dt); this._controls(d, dt <= 0); this.time = t; this.cpu.update(this._tau[0]); this.u.uTime.value = this.cpu.time = t; { const q = env.ash, m = this.u.uMuck.value; if (q?.k > 0) m.set(q.x, q.z, q.r, q.k); else if (m.w) m.set(0, 0, 0, 0); } this.waves.update(t); this.u.uWvN.value = this.waves.n; this.u.uWvF.value = this.waves.flats;
    const P = this.pass, F = this.fft; P.begin();
    const T = this.uE.uT.value; for (let c = 0; c < 4; c++) T.setComponent(c, (this._tau[c] / LOOP) % 1); this.uE.uMix.value = this._mix; P.drawPart(this.rows, this.mE, F[0]);
    for (const p of this.plan) { this.uF.uP.value[0] = p.ns; this.uF.uA.value = F[0].textures[0]; this.uF.uB.value = F[0].textures[1]; if (p.ax) P.draw(p.m, F[1]); else P.drawPart(this.rows, p.m, F[1]); F.reverse(); }
    const cur = this.maps[1], u = this.uR, tau = [6, 3.2, 1.3, 0.4], gs = this.u.uGs.value, lam = this.u.uLam.value; u.uA.value = F[0].textures[0]; u.uB.value = F[0].textures[1]; u.uPrev.value = this.maps[0].textures[2]; u.uMix.value = Math.min(0.6, Math.max(dt, 0) * 24);
    for (let c = 0; c < 4; c++) { // mipmaps once, after the last layer
      for (const x of cur.textures) x.mipmapsAutoUpdate = c === 3; const s = this._sg[c];
      u.uLayer.value = c; u.uL.value = lam.getComponent(c) * gs.getComponent(c); u.uFoam.value.set(this._foamQ * s, (this._foamQ + 1.1) * s); u.uDecay.value = this._noFoam ? 0 : Math.exp(-Math.max(dt, 0) / tau[c]); P.draw(this.mR, cur, c);
    }
    if (this._noFoam) this._noFoam--;
    this.maps.reverse(); const m = this.maps[0].textures; this.u.uDisp.value = m[0]; this.u.uDeriv.value = m[1]; this.u.uMom.value = m[2];
    const c = this.u.uCam.value, f = this.focus || c, v = this.u.uView.value.elements, k = Math.min(45, 8 + Math.max(0, c.y) * 1.5) / (Math.hypot(v[2], v[10]) || 1), near = Math.hypot(f.x - c.x, f.z - c.z) < 45; // fine window: the followed boat if it is close, else the water in front of the camera
    this.ripples.update(t, dt, f.x, f.z, near && this.focus ? f.x : c.x - v[2] * k, near && this.focus ? f.z : c.z - v[10] * k); this.cpu.rip = this.ripples.echoOn ? this.ripples.echo : null; this.u.uFoamWin.value = this.ripples.f[0].texture;
    P.end();
  }

  /** Call once per frame after the camera moved, before oceanScene is rendered. */
  follow(camera) {
    camera.updateMatrixWorld(); const e = camera.matrixWorld.elements, u = this.u, cx = e[12], cy = e[13], cz = e[14]; u.uCam.value.set(cx, cy, cz);
    u.uView.value.copy(camera.matrixWorldInverse); u.uVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); u.uProj.value.set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]).multiplyScalar(0.5);
    const c = env.u.uEnvCube.value; let on = 0; if (c) { on = 1; const im = Array.isArray(c.image) ? c.image[0] : c.image, sz = (im && im.width) || 256; u.uEnvI.value.set(c.isRenderTargetTexture ? 1 : -1, 1, c.generateMipmaps || (c.mipmaps && c.mipmaps.length) ? Math.max(0, Math.log2(sz) - 3) : 0, 60); } u.uEnvI.value.y = on;
    this.under = cy < 12 + this.waves.amp + 1.5 * this.hs && cy < this.heightAt(cx, cz) + 0.3; const f = u.uFlags.value; f.y = this.options.ssr && f.x ? 1 : 0; f.z = this.under ? 1 : 0; f.w = this.options.undersideFog ? 1 : 0; u.uStormV.value.y = this._storm && !this.under ? 1 : 0; u.uFoamAmt.value = this.options.foam; u.uJit.value = (u.uJit.value + 0.61803399) % 1;
    this._fr.setFromProjectionMatrix(u.uVP.value); this._n = 0; this._bits = 0; this._hy = Math.max(2, this.hs * 1.5 + 2); this._lean = this.waves.leans ? this.waves.amp * 0.5 : 0; this._cx = cx; this._cy = cy; this._cz = cz;
    const top = 8 * 2 ** 12; for (let j = -1; j <= 0; j++) for (let i = -1; i <= 0; i++) this._node((Math.floor(cx / 1024 + 0.5) * 1024) + i * top, (Math.floor(cz / 1024 + 0.5) * 1024) + j * top, top, 12);
    this.mesh.material = !(this.under || this.waves.n || u.uSlickW.value.w > 0.5) ? this.lite : this.material;
    if (this.options.rays && this.rayVessels) this._rays(); else if (this.rays) { this.rays.dispose(); this.rays = null; for (const m of this.rayM) m.dispose(); }
    this.geo.instanceCount = this._n; this.tiles.clearUpdateRanges(); this.tiles.addUpdateRange(0, this._n * 4); this.tiles.needsUpdate = true;
  }
  /** Ray traced ship reflections and shadows (rays.js). Everything it needs is made when it is switched on. */
  _rays() {
    if (!this.rays) {
      const R = this.rays = new Rays(this.renderer), U = { ...this.u, ...R.u }; this.rayM = [{ LITE: 1, RAYS: 1 }, { RAYS: 1 }].map(d => new THREE.ShaderMaterial({ name: 'Ocean rays', glslVersion: THREE.GLSL3, vertexShader: S.SURF_VERT, fragmentShader: S.SURF_FRAG, uniforms: U, defines: d, side: THREE.DoubleSide }));
      const s = new THREE.Scene(); for (const m of this.rayM) { const o = new THREE.Mesh(this.geo, m); o.visible = false; s.add(o); } const old = this.renderer.getRenderTarget(); this.renderer.compileAsync(s, new THREE.Camera()).then(() => { R.ready = true; }); this.renderer.setRenderTarget(old);
    }
    this.rays.u.uRayO.value.x = this.options.rays === 'shadows' ? 0 : 1; this.rays.update(this.rayVessels, this.u.uCam.value); if (!this.rays.ready || !this.rays.slots.some(s => s.on)) return;
    if (this.mesh.material === this.lite) { this.mesh.material = this.rayM[0]; } else this.mesh.material = this.rayM[1];
  }
  _node(x, z, s, l) {
    let h = this._hy, m = 0; const b = this._bx, L = this.waves.list; // which long waves reach this tile, and how high they can lift it
    for (let i = 0; i < L.length; i++) { const w = L[i], g = h + this._lean, dx = Math.max(x - g - w.x, 0, w.x - x - s - g), dz = Math.max(z - g - w.z, 0, w.z - z - s - g); if (dx * dx + dz * dz > w.r1 * w.r1) continue; if (w.r0) { const ex = Math.max(Math.abs(x - g - w.x), Math.abs(x + s + g - w.x)), ez = Math.max(Math.abs(z - g - w.z), Math.abs(z + s + g - w.z)); if (ex * ex + ez * ez < w.r0 * w.r0) continue; } m |= 1 << i; }
    for (let i = 0, q = m; q; i++, q >>= 1) if (q & 1) h += L[i].hy; const g = m ? h + this._lean : h;
    b.min.set(x - g, -h, z - g); b.max.set(x + s + g, h, z + s + g); if (!this._fr.intersectsBox(b)) return;
    if (l > 0) {
      const R = this.R0 * 2 ** (l - 1), dx = Math.max(x - this._cx, 0, this._cx - x - s), dz = Math.max(z - this._cz, 0, this._cz - z - s);
      if (dx * dx + dz * dz + this._cy * this._cy < R * R) { s /= 2; const a = this._cx > x + s ? 1 : 0, c = this._cz > z + s ? 1 : 0; // near child first
        this._node(x + a * s, z + c * s, s, l - 1); this._node(x + (1 - a) * s, z + c * s, s, l - 1); this._node(x + a * s, z + (1 - c) * s, s, l - 1); this._node(x + (1 - a) * s, z + (1 - c) * s, s, l - 1); return; }
    }
    for (let i = 0; i < this.u.uDryN.value; i++) { // dry volumes that may touch this tile (box test in the volume's own space, with room to spare)
      const e = this.u.uDryM.value[i].elements, X = x + s / 2, Z = z + s / 2, r = s / 2 + g + 3, y = h + 3; let hit = 1;
      for (let k = 0; k < 3; k++) { const c = e[k] * X + e[8 + k] * Z + e[12 + k], w = (Math.abs(e[k]) + Math.abs(e[8 + k])) * r + Math.abs(e[4 + k]) * y; if (c + w < 0 || c - w > 1) { hit = 0; break; } } if (hit) m |= 4096 << i; } this._bits |= m;
    if (this._n >= MAXT) return; const A = this.tiles.array, i = this._n++ * 4; A[i] = x; A[i + 1] = z; A[i + 2] = s; A[i + 3] = m;
  }

  // ---- long waves (see waves.js): felt by everything that asks heightAt/sample
  /** o = { kind:'ring'|'hole'|'rogue'|'swell'|'tsunami'|'whirlpool'|'hump'|'flat', x, z, dirX, dirZ, height, length, width, speed, life, grow, foam } -> { alive, o, remove(fade=.5) }. x, z, height, width of o may be changed while it lives (hump, whirlpool, flat). */
  addWave(o) { return this.waves.add(o || {}); }
  /** Water in the streets (city/tide.js): { x, z, size, tex: one array texture of two layers, older: the layer of the state before, 0 or 1, blend 0..1, high, mix(), flow() }, null = off. It replaces the long waves on land and in the shallows inside its window. */
  setLand(L) { const u = this.u, W = this.waves; if (!L) { if (W.land) { W.land = null; this._landW?.remove(0); this._landW = null; W._pack(0); u.uWvN.value = W.n; } u.uLand.value.w = 0; u.uLandT.value = this._tL; return; } W.land = L; u.uLand.value.set(L.x, L.z, 1 / L.size, 1); u.uLandT.value = L.tex; u.uLandK.value.set(L.older, 1 - L.older); u.uLandMix.value = L.blend; const x = L.x + L.size / 2, z = L.z + L.size / 2; if (!this._landW?.alive || !W.list.includes(this._landW)) this._landW = W.add({ kind: 'land', x, z, width: L.size * .71, life: 1e9 }); else { this._landW.o.x = x; this._landW.o.z = z; } }
  clearWaves() { this.waves.clear(); this.u.uWvN.value = this.u.uWvF.value = 0; }
  /** RGBA8 window centred on x,z, `size` metres across: r oil, g chemical, b boiling, a ice. null = off. */
  /** Something huge and dark in the water (two at a time): key = whose it is; o = { x, z, dirX, dirZ, length, width, k: 0..1 } every tick, null = gone. */
  darken(key, o) { const K = this._dk ||= [null, null], A = this.u.uDkA.value, B = this.u.uDkB.value; let i = K.indexOf(key); if (!o) { if (i >= 0) { K[i] = null; B[i].z = 0; } return; } if (i < 0) { i = K.indexOf(null); if (i < 0) return; K[i] = key; } A[i].set(o.x, o.z, o.dirX, o.dirZ); B[i].set(Math.max(0, o.length - o.width) / 2, 2 / Math.max(1, o.width), o.k, 0); }
  /** How closed the oil on the water is here, 0..1. */
  oilAt(x, z) { return this.oil.at(x, z); }
  /** Burnt oil, for single events: takes up to amount covers out of the cell and leaves dark residue; returns what was taken. The grid is sim/substanceSlick.js. */
  burnOil(x, z, amount) { return this.oil.S ? this.oil.S.burn(x, z, amount) : 0; }
  setSlick(tex, x = 0, z = 0, size = 1) { const f = tex?.image?.data?.fires, V = this.u.uFire.value; let n = 0; if (f) for (let i = 0; i < 16; i += 4) if (f[i + 3] > 0) V[n++].set(f[i], f[i + 1], f[i + 2], f[i + 3]); this.u.uFireN.value = n; // fires on the slick light the sea
    this.u.uSlick.value = tex || this._t1; this.u.uSlickW.value.set(x, z, 1 / Math.max(size, 1e-3), tex ? 1 : 0); }
  setSlickColor(c) { const v = this.u.uSlickC.value; if (Array.isArray(c)) v.fromArray(c); else { const k = new THREE.Color(c); v.set(k.r, k.g, k.b); } }
  /** Continuous displacement: volumeRate m3/s of water pushed out (negative: drawn in) around x,z. Call every frame. */
  push(x, z, radius, volumeRate, felt = true) { if (!volumeRate) return; const r = Math.max(radius, 1.2), a = Math.max(-6, Math.min(6, volumeRate / (Math.PI * r * r))); this.ripples.add(x, z, r, r, 1, 0, a, felt ? 2 : 3, 0, 0, 1); } // felt false: seen, but kept out of the CPU twin
  /** A whole hull at once, every frame: bow pushes water aside, stern draws it in, heave pumps it up and down. dir = heading, vel = (vx, vy, vz), y0 = keel depth below the surface. */
  pushHull(x, z, dirx, dirz, len, beam, draft, vx, vy, vz) {
    const u = vx * dirx + vz * dirz, w = -vx * dirz + vz * dirx, Q = u * beam * draft * 0.55, h = len * 0.42, r = beam * 0.55, own = len > 40; if (draft <= 0) return; // a small boat must not feed on its own bobbing
    if (Math.abs(u) > 0.15) { this.push(x + dirx * h, z + dirz * h, r, Q, own); this.push(x - dirx * h, z - dirz * h, r, -Q, own); }
    if (Math.abs(w) > 0.1) { const q = w * len * draft * 0.12; for (const e of [-0.28, 0, 0.28]) { const a = x + dirx * len * e, b = z + dirz * len * e; this.push(a - dirz * beam * 0.6, b + dirx * beam * 0.6, r, q, own); this.push(a + dirz * beam * 0.6, b - dirx * beam * 0.6, r, -q, own); } }
    if (Math.abs(vy) > 0.08) { const q = -vy * len * beam * 0.2; for (const e of [-0.33, 0, 0.33]) this.push(x + dirx * len * e, z + dirz * len * e, beam * 0.7, q, own); }
  }

  heightAt(x, z) { return this.cpu.heightAt(x, z); }
  sample(x, z, out) { return this.cpu.sample(x, z, out); }

  /** One-off splash. strength: metres of initial surface displacement (negative = crater); radius in metres. */
  disturb(x, z, radius, strength) {
    const R = this.ripples, a = Math.min(1.2, Math.abs(strength)), s = Math.max(-0.9 * radius, Math.min(0.9 * radius, strength)), fine = radius < 4 && Math.max(Math.abs(x - R.win2.x), Math.abs(z - R.win2.y)) < 56;
    if (fine) { const r = Math.max(radius, 0.3); R.add(x, z, r, r, 1, 0, s, 0, 0, 0, 0, 1); }
    const r = Math.max(radius, 0.9), k = fine ? sat((radius - 1) / 3) : 1; R.add(x, z, r, r, 1, 0, s * k * Math.min(1, (radius / 0.9) ** 2), 0, a * 0.62, a * 0.75, 0);
  }
  /** Call every frame while a hull moves. (x,z): stern/propeller position; dir: heading (unit); speed m/s; foam 0..1+. */
  wake(x, z, dirx, dirz, width, speed, foam = 1) {
    const v = Math.abs(speed); if (v < 0.2) return; const k = sat(v / 8), sg = Math.max(0.9, width * 0.5), P = 9.81 * Math.min(0.17 * width, 0.9) * k / sg; const R = this.ripples;
    const c = width; R.add(x + dirx * c, z + dirz * c, sg * 1.7, sg, dirx, dirz, -P * 3.2, 1, 0, 0, 1); R.add(x + dirx * c, z + dirz * c, sg * 3.4, sg * 2.4, dirx, dirz, -P * 1.1, 1, 0, 0, 1); // two scales approximate |k|*pressure
    const s2 = Math.min(sg * 0.5, 1.1), q = 9.81 * Math.min(0.10 * width, 0.22) * k / s2; for (const e of [-1, 1]) R.add(x + dirx * c * 1.2 - dirz * e * width * 0.32, z + dirz * c * 1.2 + dirx * e * width * 0.32, s2 * 1.5, s2, dirx, dirz, -q * 3, 1, 0, 0, 1, 1); // short diverging waves off the chines
    const jet = 0.7 * k * (0.6 + 0.4 * Math.sin(this.time * 9)); R.add(x - dirx * width * 0.7, z - dirz * width * 0.7, s2 * 1.4, s2, dirx, dirz, jet * 9, 1, 0, 0, 1, 1); // hump of the propeller wash
    if (foam > 0) {
      const rate = foam * v / Math.max(1.6, width * 0.5), hw = width * 0.5; R.add(x, z, Math.max(0.8, width * 0.3), Math.max(0.7, width * 0.42), dirx, dirz, 0, 1, rate * 1.15, rate * 1.0, 1);
      const s = foam * k * k * v * 0.4, l = width * 1.3; for (const e of [-1, 1]) R.add(x + dirx * l - dirz * e * hw * 1.25, z + dirz * l + dirx * e * hw * 1.25, Math.max(0.8, width * 0.5), Math.max(0.5, width * 0.16), dirx, dirz, 0, 1, s, s * 0.25, 1); // hull spray sheets
    }
  }
  setCloudShadow(u) { this.u.uCloudShadow.value = u.uCloudShadow.value; const w = u.uCloudShadowWin.value; this.u.uCloudShadowWin.value.set(w.x, w.y, w.z, 1); }
  setSceneTextures(color, depth) { const u = this.u; u.uSceneCol.value = color || this._t1; u.uSceneDep.value = depth || this._t1; u.uFlags.value.x = color && depth ? 1 : 0; }
  /** Height = texel.r*scale+bias, uv = (world-origin)/size. CPU copy comes from texture.image.data, or a one-off GPU readback for render targets (pass info.renderTarget). */
  setTerrain(tex, info = {}) {
    const u = this.u; if (!tex) { u.uTerrA.value.w = 0; u.uTerrain.value = this._t1; this.cpu.setTerrain(null); this.ripples.setLand(null); return; }
    const I = { originX: 0, originZ: 0, size: 1, scale: 1, bias: 0, ...info }; u.uTerrain.value = tex; u.uTerrA.value.set(I.originX, I.originZ, 1 / I.size, 1); u.uTerrB.value.set(I.scale, I.bias);
    const im = tex.image; let d = im && im.data, w = im && im.width, h = im && im.height;
    if (d && tex.type === THREE.HalfFloatType) d = Float32Array.from(d, THREE.DataUtils.fromHalfFloat); else if (d && tex.type === THREE.UnsignedByteType) d = Float32Array.from(d, x => x / 255);
    if (!d && info.renderTarget) { w = info.renderTarget.width; h = info.renderTarget.height; const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), m = this.pass.mat(S.COPY, { uA: { value: tex } }); this.pass.begin(); this.pass.draw(m, rt); d = new Float32Array(w * h * 4); this.renderer.readRenderTargetPixels(rt, 0, 0, w, h, d); this.pass.end(); rt.dispose(); m.dispose(); }
    if (!d) console.warn('Ocean.setTerrain: no CPU data; heightAt ignores depth'); this.cpu.setTerrain(d || null, w, h, d ? d.length / (w * h) : 1, I); this.ripples.setLand(this.cpu.terrain);
  }
  /** The open boat nearest to the eye (or null): the drawn sea stays below her rail. M = body matrix, box = [x0, x1, half breadth, rail height, depth of the well, how much the bow narrows] in her own axes, k = 0..1. Only the picture; heightAt is untouched. */
  setOpenBoat(M, box, k = 1) { const A = this.u.uOpenA.value, B = this.u.uOpenB.value, C = this.u.uOpenC.value; if (!M || !(M[5] > .45)) { B.w = 0; return; } const q = Math.hypot(M[0], M[2]) || 1, x = (box[0] + box[1]) / 2, y = box[3]; A.set(M[0] * x + M[4] * y + M[12], M[2] * x + M[6] * y + M[14], M[0] / q, M[2] / q); B.set((box[1] - box[0]) / 2, box[2], M[1] * x + M[5] * y + M[13], k * sat((M[5] - .45) / .2)); C.set(-M[4] / M[5], -M[6] / M[5], box[4], box[5] ?? .75); }
  /** The ground was changed by a tool or a crater: the wake worker keeps its own copy. */
  landChanged(x0, z0, x1, z1) { this.ripples.landChanged(x0, z0, x1, z1, this.cpu.terrain); }
  /** Every closed dry space near the camera, nearest ship first, as many as there are: those that reach the surface are used, twelve at most. */
  setDryVolumes(list) {
    const u = this.u, y = Math.max(2, this.hs * 1.5 + 2) + (this.waves.n ? this.waves.amp : 0), on = this.dryAtlas.set(list, -y - 2, y + 4);
    for (let i = 0; i < on.length; i++) { u.uDryO.value[i].w = this._inDry(on[i]) ? 0.06 : 0.5; u.uDryS.value[i].w = this._hullSpeed(on[i]); } this.dryOn = on; let n = 0; const A = u.uLipA.value, B = u.uLipB.value, c = u.uCam.value; for (const d of on) { const W = d.fall; if (W) for (let i = 0; i < W.n; i++) { const e = W[i], s = (e.x - c.x) ** 2 + (e.z - c.z) ** 2; let j = n; if (n < LIPN) n++; else { j = 0; for (let t = 1; t < LIPN; t++) if (B[t].w > B[j].w) j = t; if (B[j].w <= s) continue; } A[j].set(e.x, e.z, e.ax, e.az); B[j].set(e.w, e.y, e.k, s); } } u.uLipN.value = n; // where the sea falls into rooms, the nearest ones
  }
  /** How fast the middle of a hull goes over the sea, m/s, eased. Remembered with the volume itself: the order of the list changes with the camera. */
  _hullSpeed(d) {
    const h = d.run || (d.run = { x: 0, z: 0, t: -1, v: 0 }), t = this.time, dt = t - h.t; if (h.t >= 0 && dt === 0) return h.v; const p = _mid.set(.5, .5, .5).applyMatrix4(_inv.copy(d.worldToUvw).invert());
    if (h.t < 0 || dt < 0 || dt > .5) h.v = 0; else { const v = Math.hypot(p.x - h.x, p.z - h.z) / dt; if (v < 80) h.v += (v - h.v) * Math.min(1, dt * 4); } h.x = p.x; h.z = p.z; h.t = t; return h.v;
  }
  _inDry(d) { const m = d.worldToUvw.elements, c = this.u.uCam.value, T = d.texture.image; if (!T?.data) return false; const a = m[0] * c.x + m[4] * c.y + m[8] * c.z + m[12], b = m[1] * c.x + m[5] * c.y + m[9] * c.z + m[13], e = m[2] * c.x + m[6] * c.y + m[10] * c.z + m[14]; return a > 0 && a < 1 && b > 0 && b < 1 && e > 0 && e < 1 && T.data[(a * T.width | 0) + T.width * ((b * T.height | 0) + T.height * (e * T.depth | 0))] > 127; }
  dispose() { if (this.cpu.worker) this.cpu.worker.terminate(); if (this._bw) this._bw.terminate(); for (const t of [...this.fft, ...this.maps, this.foamTex, ...this.h0, this._t1, this._t3, this.geo, this.material, this.lite, this.dryAtlas, ...(this.hz || []), ...(this.mZ || []), this.mE, ...this.plan.map(p => p.m), this.rows.geometry, this.mR, this.ripples]) t.dispose(); }
}
