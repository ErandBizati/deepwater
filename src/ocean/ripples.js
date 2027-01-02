// Interactive window: two nested dispersive ripple fields (exact deep-water propagation in Fourier space, so moving boats leave true
// Kelvin wakes and splashes send out real ring trains) that reflect off shores and resting hulls, a persistent foam/aeration/whitecap
// field, and a coarse twin of the large field in a worker (wakeWorker.js), so ships feel each other's wakes. All toroidal in world space.
import { DRYN } from './dryAtlas.js';
import * as THREE from 'three';
import * as S from './shaders.js';
const RN = 512, FN = 1024, MAX = 384, CN = 128, FINE = 128, TICK = 1 / 90, QN = 512;

/** CPU copy of the large field: bilinear height (carried forward to now with the vertical velocity). */
class Echo {
  constructor(W) { this.W = W; this.k = CN / W; this.d = new Float32Array(CN * CN * 2); this.t = 0; this.now = 0; this.cx = 0; this.cz = 0; }
  _get(x, z, c) { let u = x * this.k - 0.5, v = z * this.k - 0.5; const i = Math.floor(u), j = Math.floor(v); u -= i; v -= j; const D = this.d, M = CN - 1, a = (j & M) * CN, b = ((j + 1) & M) * CN, p = i & M, q = (i + 1) & M; return (D[(a + p) * 2 + c] * (1 - u) + D[(a + q) * 2 + c] * u) * (1 - v) + (D[(b + p) * 2 + c] * (1 - u) + D[(b + q) * 2 + c] * u) * v; }
  _fade(x, z) { const f = Math.max(Math.abs(x - this.cx), Math.abs(z - this.cz)) / this.W, q = (0.495 - f) / 0.075; return q <= 0 ? 0 : q >= 1 ? 1 : q * q * (3 - 2 * q); }
  at(x, z) { const f = this._fade(x, z); return f ? f * (this._get(x, z, 0) + this._get(x, z, 1) * (this.now - this.t)) : 0; }
  rate(x, z) { const f = this._fade(x, z); return f ? f * this._get(x, z, 1) : 0; }
}

export class Ripples {
  constructor(renderer, pass, size = 512) {
    this.r = renderer; this.pass = pass; this.W = size; this.win = new THREE.Vector4(0, 0, size, 1 / size); this.win2 = new THREE.Vector4(0, 0, FINE, 1 / FINE); this.first = true; this.acc = 0;
    renderer.getContext().getExtension('EXT_float_blend');
    const o = { type: THREE.FloatType, format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
    this.tmp = new THREE.WebGLRenderTarget(RN, RN, o);
    const w = { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, depthBuffer: false, anisotropy: 4 };
    this.out = new THREE.WebGLArrayRenderTarget(RN, RN, 2, { ...w, format: THREE.RGBAFormat }); Object.assign(this.out.texture, { ...w, format: THREE.RGBAFormat, generateMipmaps: true });
    this.f = [0, 1].map(() => new THREE.WebGLRenderTarget(FN, FN, { ...w, format: THREE.RGBAFormat, anisotropy: 8 }));
    const v4 = () => new THREE.Vector4(), z = new THREE.DataTexture(new Uint8Array(4), 1, 1); z.needsUpdate = true; this._z = z;
    const u = this.u = { uA: { value: null }, uRip: { value: this.out.texture }, uRipOn: { value: new THREE.Vector2() }, uWin: { value: this.win }, uWin2: { value: this.win2 }, uDt: { value: 0 }, uT: { value: 0 }, uW: { value: size }, uRefl: { value: 0.5 }, uN: { value: RN }, uWc: { value: new THREE.Vector4(1, 2, 5, 1) } };
    this.uf = { uA: { value: null }, uP: { value: [1, RN] }, uSign: { value: 1 } }; this.mFft = [0, 1].map(AX => pass.mat(S.FFTR, this.uf, { R: 8, AX }));
    this.fields = [0, 1].map(i => { // 0: 512 m at 1 m, 1: 128 m at 0.25 m
      const win = i ? this.win2 : this.win, uu = { ...u, uWin: { value: win }, uW: { value: win.z } }, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
      for (const [k, c] of [['aA', 4], ['aB', 4], ['aC', 2]]) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(MAX * c), c).setUsage(THREE.DynamicDrawUsage));
      const sm = fs => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: S.STAMP_VERT, fragmentShader: fs, uniforms: uu, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide });
      const F = { i, win, W: win.z, u: uu, geo: g, s: [new THREE.WebGLRenderTarget(RN, RN, o), this.tmp], energy: 0, mProp: pass.mat(S.RIP_PROP, uu), mOut: pass.mat(S.RIP_OUT, uu), mMask: null, mSR: sm(S.STAMP_RIP), mSF: i ? null : sm(S.STAMP_FOAM), pend: new Float32Array(MAX * 11), np: 0 };
      F.mesh = new THREE.Mesh(g, F.mSR); F.mesh.frustumCulled = false; return F;
    });
    this.foamAcc = 0; this.echo = new Echo(size); this.echoOn = false; this._ep = 0; this._ec = 1; this._q = new Float32Array(QN * 8); this._qn = 0; this._qd = 0; this._sp = [new Float32Array(CN * CN * 2), new Float32Array(QN * 8)];  this.wk = null;
    if (typeof Worker !== 'undefined') try { const w = new Worker(new URL('./wakeWorker.js', import.meta.url), { type: 'module' }); w.postMessage({ W: size }); w.onmessage = e => this._got(e.data); w.onerror = () => { this.wk = null; this.echoOn = false; }; this.wk = w; } catch { this.wk = null; } this._spd = [1, 1, 1, 1]; this._pos = new Float64Array(12);
  }
  /** Foam update and reflection read the same uniforms as the surface. */
  share(o) {
    const mk = extra => { const u = { ...o, ...this.u, ...extra }; for (const k of ['uDeriv', 'uTime', 'uTerrain', 'uTerrA', 'uTerrB', 'uWindV']) u[k] = o[k]; return u; };
    this.mFoam = this.pass.mat(S.FOAM_UPD, mk({})); this.uSolid = { value: new Float32Array(DRYN) }; this.ocean = o;
    for (const F of this.fields) { const u = F.u; for (const k of ['uTerrain', 'uTerrA', 'uTerrB', 'uDryA', 'uDryO', 'uDryS', 'uDryM', 'uDryN']) u[k] = o[k]; u.uSolid = this.uSolid; F.mMask = this.pass.mat(S.RIP_MASK, u); }
  }
  // x,z,halfLen,halfWid,dirx,dirz,amount,kind(0 height,1 velocity per s,2 height per s),foam,aer,perSecond ; which field: 0 large (default), 1 fine
  add(x, z, l, w, dx, dz, a, kind, foam, aer, rate, field = 0) {
    const F = this.fields[field]; if (F.np >= MAX || !(x === x && z === z && a === a)) return; const p = F.pend, i = F.np++ * 11; p[i] = x; p[i + 1] = z; p[i + 2] = l; p[i + 3] = w; p[i + 4] = dx; p[i + 5] = dz; p[i + 6] = a; p[i + 7] = kind; p[i + 8] = foam; p[i + 9] = aer; p[i + 10] = rate;
  }
  _emit(F, dt) {
    const W = F.W, p = F.pend, A = F.geo.attributes.aA, B = F.geo.attributes.aB, C = F.geo.attributes.aC, hw = W * 0.49; let n = 0;
    for (let i = 0; i < F.np * 11; i += 11) {
      if (Math.abs(p[i] - F.win.x) > hw || Math.abs(p[i + 1] - F.win.y) > hw) continue;
      const m = p[i + 10] ? p[i + 10] * dt : 1, r = 2.5 * (p[i + 2] + p[i + 3]), x = p[i] - W * Math.floor(p[i] / W), z = p[i + 1] - W * Math.floor(p[i + 1] / W);
      if (!F.i && p[i + 6] && p[i + 7] < 2.5 && this._qn < QN) { const q = this._q, o = this._qn++ * 8; for (let k = 0; k < 6; k++) q[o + k] = p[i + k]; q[o + 6] = p[i + 6] * m; q[o + 7] = p[i + 7]; }
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { // wrap copies near the border
        const X = x + a * W, Z = z + b * W; if (X < -r || X > W + r || Z < -r || Z > W + r || n >= MAX) continue; const q = n * 4;
        A.array[q] = X; A.array[q + 1] = Z; A.array[q + 2] = p[i + 2]; A.array[q + 3] = p[i + 3]; B.array[q] = p[i + 4]; B.array[q + 1] = p[i + 5]; B.array[q + 2] = p[i + 6] * m; B.array[q + 3] = p[i + 7]; C.array[n * 2] = p[i + 8] * m; C.array[n * 2 + 1] = p[i + 9] * m; n++;
      }
      if (p[i + 6]) F.energy = F.i ? 14 : 45;
    }
    F.np = 0; if (n) for (const a of [A, B, C]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } F.geo.instanceCount = n; return n;
  }
  _wipe(list) { const r = this.r, c = _col, a = r.getClearAlpha(), rt = r.getRenderTarget(), cf = r.getActiveCubeFace(), ml = r.getActiveMipmapLevel(); r.getClearColor(c); r.setClearColor(0, 0); for (const [t, l] of list) { r.setRenderTarget(t, l); r.clear(true, false, false); } r.setClearColor(c, a); r.setRenderTarget(rt, cf, ml); }
  _calm(F) { this._wipe([[F.s[0], 0], [this.out, F.i]]); F.energy = 0; if (!F.i) { this.echoOn = false; this._ep++; this._ec = 1; this._qn = 0; this._qd = 0; } }
  clear() { this._wipe([[this.f[0], 0], [this.f[1], 0]]); for (const F of this.fields) { this._calm(F); F.np = 0; } }
  _fft(F, sign) {
    const m = this.mFft, u = this.uf, P = u.uP.value; u.uSign.value = sign;
    for (let ax = 0; ax < 2; ax++) for (let ns = 1; ns < RN; ns *= 8) { P[0] = ns; u.uA.value = F.s[0].texture; this.pass.draw(m[ax], F.s[1]); F.s.reverse(); } // 512 = 8 x 8 x 8
  }
  /** How solid each dry volume counts for reflection: resting hulls reflect, moving ones make their own wake. */
  _solid(dt) {
    const o = this.ocean, n = o.uDryN.value, v = this.uSolid.value; for (let i = 0; i < DRYN; i++) v[i] = i < n ? Math.min(1, Math.max(0, (2.6 - o.uDryS.value[i].w) / 1.4)) : 0;
  }
  update(t, dt, x, z, x2 = x, z2 = z) {
    if (this.first) { this.clear(); this.first = false; if (dt >= 0) { const L = 1e-5; for (const i of [0, 1]) this.add(i ? x2 : x, i ? z2 : z, 2, 2, 1, 0, L, 0, L, L, 0, i); this.acc = TICK; const a = dt || 1e-3; this.win.x = x; this.win.y = z; this.win2.x = x2; this.win2.y = z2; this._tick(t, a); for (const F of this.fields) this._calm(F); this.u.uRipOn.value.set(0, 0); } } const E = this.echo; E.now = t;
    for (const F of this.fields) { const a = F.i ? x2 : x, b = F.i ? z2 : z; if (Math.abs(a - F.win.x) > F.W * 0.5 || Math.abs(b - F.win.y) > F.W * 0.5) { if (!F.i) this.clear(); else if (F.energy > 0) this._calm(F); } F.win.x = a; F.win.y = b; }
    if (dt <= 0) { for (const F of this.fields) F.np = 0; return; }
    if (this.echoOn && t - E.t > 0.35) this.echoOn = false;
    // per-second stamps are integrated over the tick, so skipping display frames at high frame rates changes nothing
    this.acc = Math.min(this.acc + dt, 0.1); if (this.acc < TICK) { for (const F of this.fields) for (let i = 0; i < F.np; i++) if (F.pend[i * 11 + 10]) { F.np = this._keepOnce(F); break; } return; }
    this._tick(t, this.acc);
  }
  _tick(t, d) {
    const u = this.u; this.acc = 0; u.uDt.value = d; u.uT.value = t % 1000; this._solid(d); const on = u.uRipOn.value; let nf = 0;
    for (const F of this.fields) {
      const n = this._emit(F, d); if (!F.i) nf = n; if (F.energy > 0) { F.energy -= d; if (F.energy <= 0) { this._calm(F); on.setComponent(F.i, 0); continue; } } else { on.setComponent(F.i, 0); continue; }
      u.uA.value = F.s[0].texture; this.pass.draw(F.mMask, F.s[1]); F.s.reverse();
      if (n) { F.mesh.material = F.mSR; this.pass.drawMesh(F.mesh, F.s[0]); }
      this._fft(F, -1); u.uA.value = F.s[0].texture; this.pass.draw(F.mProp, F.s[1]); F.s.reverse(); this._fft(F, 1);
      if (F.s[0] === this.tmp) throw Error('ripple buffers out of order'); // the shared scratch buffer must never hold a field between frames
      u.uA.value = F.s[0].texture; this.out.texture.mipmapsAutoUpdate = true; this.pass.draw(F.mOut, this.out, F.i); on.setComponent(F.i, 1);
      if (!F.i) { this._qd += d; if (this._qd > 0.03) this._send(t); }
    }
    { // whitecaps always live here, so this pass always runs, at the tick rate
      u.uA.value = this.f[0].texture; const tx = this.f[1].texture; tx.mipmapsAutoUpdate = !nf; this.pass.draw(this.mFoam, this.f[1]); tx.mipmapsAutoUpdate = true; this.f.reverse();
      if (nf) { const F = this.fields[0]; F.mesh.material = F.mSF; this.pass.drawMesh(F.mesh, this.f[0]); }
    }
  }
  _keepOnce(F) { const p = F.pend; let n = 0; for (let i = 0; i < F.np; i++) if (!p[i * 11 + 10]) { if (n !== i) p.copyWithin(n * 11, i * 11, i * 11 + 11); n++; } return n; }
  // ---- the CPU twin: stamps go out about 30 times a second, the field comes back a few ms later; buffers are passed back and forth
  setLand(T) { this.wk?.postMessage({ terrain: T }); } // copied once, while loading
  _send(t) {
    if (!this.wk || !this._sp) return;  const [d, s] = this._sp, dt = Math.min(30, Math.floor(this._qd * 120 + 1e-6)) / 120, left = Math.min(this._qd - dt, 1 / 120); this._sp = null; s.set(this._q.subarray(0, this._qn * 8)); this.wk.postMessage({ x: this.win.x, z: this.win.y, dt, s, n: this._qn, d, t: t - left, ep: this._ep, clear: this._ec }, [d.buffer, s.buffer]); this._qn = 0; this._qd = left; this._ec = 0;
  }
  landChanged(x0, z0, x1, z1, T) { if (!this.wk || !T) return; const f = (v, o, n) => Math.max(0, Math.min(n, Math.round((v - o) / T.size * n))), x = f(x0, T.originX, T.w), y = f(z0, T.originZ, T.h), w = f(x1, T.originX, T.w) - x, h = f(z1, T.originZ, T.h) - y; if (w < 1 || h < 1) return; const d = new Float32Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d[j * w + i] = T.data[((y + j) * T.w + x + i) * T.stride]; this.wk.postMessage({ patch: { x, y, w, h, d } }, [d.buffer]); }
  _got(m) {
    if (m.ep !== this._ep || !(this.fields[0].energy > 0) || !Number.isFinite(m.d[0] + m.d[4001])) { this._sp = [m.d, m.s]; return; }
    const E = this.echo; this._sp = [E.d, m.s]; E.d = m.d; E.t = m.t; E.cx = m.x; E.cz = m.z; this.echoOn = true;
  }
  dispose() { this.wk?.terminate(); for (const F of this.fields) { F.s[0].dispose(); F.geo.dispose(); for (const m of [F.mProp, F.mOut, F.mMask, F.mSR, F.mSF]) m?.dispose(); } for (const t of [this.tmp, this.out, this._z, ...this.f, ...this.mFft, this.mFoam]) t.dispose(); }
}
const _col = new THREE.Color();
