// The frame: opaque scene -> AO/haze/clouds -> ocean -> fx -> underwater -> TAA -> bloom/exposure -> screen.
import * as THREE from 'three';
import { lateTick } from '../core/late.js';
import { env } from '../core/env.js';
import '../core/lights.js';
import { breathe } from '../core/breathe.js';
import { Pass, makeRT, GpuTimer } from './fullscreen.js';
import { cameraRays } from '../sky/clouds.js';
import * as S from './shaders.js';
import { adopt, occU } from './occlude.js';
import { Light } from './light.js';
import { Lens, grade } from './lens.js';
import { Glows } from './glows.js';
import { WEAPONS } from '../combat/arms.js';

const JITTER = 16, MIPS = 6, V4S = n => Array.from({ length: n }, () => new THREE.Vector4());
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const V = (v) => ({ value: v });

const ZERO4 = new Float32Array(4);
export class Pipeline {
  constructor(renderer) {
    this.renderer = renderer;
    renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene(); this.oceanScene = new THREE.Scene(); this.fxScene = new THREE.Scene();
    this.sky = null;                 // set to the Sky instance
    this.focus = new THREE.Vector3();
    this.underwater = 0;             // 0..1
    this.waterHeight = null;         // optional water height at the camera: draws a real waterline through the lens
    this.movers = [];                // optional [{matrix:Matrix4, center:Vector3, half:Vector3}] rigid boxes in local space (vessel bodies)
    this.nuke = null;                // optional NukeClouds: volumetric clouds traced after the opaque pass
    this.fronts = [];                // blast fronts to draw: {x,y,z,r,look 0..1} (max 3 used): bent air at the limb, whipped spray on the sea
    this.heat = [];                  // hot air shimmer: {x,y,z,radius,k 0..1} world space (max 4)
    this.flash = { star: 0, k: 0, x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, bright: 0 }; // k: white-out 0..1+, bright 0..1: eyes adapt to a fireball in view
    this.options = { taa: true, bloom: true, ao: true, godrays: true, clouds: true, cloudShadows: true, lens: true, sharpen: 0.6, exposureBias: 0, fixedExposure: 0, debug: 0,
      gi: 2, ssr: 2, contact: 1, softShadows: 1, beams: 1, blur: 1, dof: 1, grade: 1, halfShadows: 1,
      look: { sea: 1, open: 1.25, white: .66, local: .10, sky: .70, moon: .10, town: .07, lamp: 80, neon: 120, street: 2, spill: .022, halo: .0006, glow: .14, cool: 0, sat: 1.24, con: 1 } }; // strengths: evening-out of light and shade, sky light by clear day, night fill, near lights, glow over the town, how far lamp light looks white; // light.js and lens.js. 0 off; gi and ssr: 1 half the rays, 2 all; blur also 0..1

    const sun = this.sun = new THREE.DirectionalLight(0xffffff, 1);
    sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.00012; sun.shadow.normalBias = 0.09; sun.shadow.radius = 1.6;
    { const m = sun.shadow.map = new THREE.WebGLRenderTarget(4096, 4096, { format: THREE.RedFormat }), d = m.depthTexture = new THREE.DepthTexture(4096, 4096, THREE.UnsignedIntType); d.name = '.shadowMap'; d.format = THREE.DepthFormat; d.compareFunction = renderer.capabilities.reversedDepthBuffer ? THREE.GreaterEqualCompare : THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; } // as three.js makes it, but with one byte a texel instead of four for the colour nobody reads: 48 MB
    this.shadowExtent = 170;
    this.scene.add(sun, sun.target);
    this.fxSun = new THREE.DirectionalLight(0xffffff, 1); this.fxScene.add(this.fxSun, this.fxSun.target);   // unshadowed twin for glass etc.

    const depthTex = () => { const t = new THREE.DepthTexture(4, 4, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; return t; };
    this.depthTexture = depthTex(); this.litDepth = depthTex();
    const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.rtScene = makeRT(4, 4, { ...near, type: THREE.FloatType, depthBuffer: true, depthTexture: this.depthTexture });
    this.rtOpaque = makeRT(4, 4);
    this.rtLit = makeRT(4, 4, { depthBuffer: true, depthTexture: this.litDepth });
    this.rtWater = makeRT(4, 4);
    this.hist = [makeRT(4, 4), makeRT(4, 4)]; this.hi = 0;
    this.ao = [makeRT(4, 4, { ...near, format: THREE.RGFormat }), makeRT(4, 4, { ...near, format: THREE.RGFormat })];
    this.mips = Array.from({ length: MIPS }, () => makeRT(4, 4)); this.ups = Array.from({ length: MIPS - 1 }, () => null);
    this.rtRays = makeRT(4, 4); this.exp = [makeRT(1, 1, { ...near, type: THREE.FloatType }), makeRT(1, 1, { ...near, type: THREE.FloatType })]; this.ei = 0;
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); this.black.needsUpdate = true;
    this.clear = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); this.clear.needsUpdate = true;

    const u = env.u, ray = this.ray = { uCam: V(new THREE.Vector3()), uRayF: V(new THREE.Vector3()), uRayX: V(new THREE.Vector3()), uRayY: V(new THREE.Vector3()) };
    const D = V(this.depthTexture), LD = V(this.litDepth), clouds = this.cloudU = { uClouds: V(this.clear), uCloudD: V(this.clear) };
    this.frameU = V(0); this.res = V(new THREE.Vector2()); this.aoRes = V(new THREE.Vector2()); this.jray = { uCam: ray.uCam, uRayF: V(new THREE.Vector3()), uRayX: V(new THREE.Vector3()), uRayY: V(new THREE.Vector3()) };
    this.shadowU = { uCloudShadow: V(this.white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)), uCloudShadowWin: V(new THREE.Vector4(0, 0, 1, 0)) }; this.white.needsUpdate = true;
    this.glows = new Glows(); this.velU = V(null); this.expU = V(this.exp[0].texture); this.light = new Light(this.depthTexture, this.rtScene.texture, this.expU); this.lens = new Lens(this.depthTexture, this.rtScene.texture, this.litDepth); this.velU.value = this.lens.vel.texture; this.jvp = new THREE.Matrix4();
    this.p = {
      ao: new Pass('dw-ao', S.AO_FRAG, { uDepth: D, uNear: u.uNear, uFar: u.uFar, uProj: V(new THREE.Vector4()), uFull: this.res, uFrame: this.frameU, uRadius: V(1.6) }),
      aoBlur: new Pass('dw-ao-blur', S.AO_BLUR_FRAG, { uAo: V(null), uDir: V(new THREE.Vector2(1, 0)) }),
      opaque: new Pass('dw-opaque', S.OPAQUE_FRAG, { ...u, ...this.light.apply, ...this.glows.u, ...this.jray, uColor: V(this.rtScene.texture), uDepth: D, uAo: V(this.ao[0].texture), ...clouds, ...this.shadowU, uOpt: V(new THREE.Vector4()), uAoSize: this.aoRes, uBolt: V(new THREE.Vector4()), uBoltTop: V(1000), uOil: V(this.clear), uStain: V(this.clear), uOilW: V(new THREE.Vector4()), uStainW: V(new THREE.Vector4()), uTown: V(new THREE.Vector4(1, 0, 0, .5)), uTownC: V(new THREE.Vector3()), ...(this.glowU = { uGlowP: V(new THREE.Vector4(0, 0, 0, 1)), uGlowC: V(new THREE.Vector3()) }), ...(this.nukeU = { uNuke: V(this.clear), uNukeD: V(this.clear) }) }),
      sea: new Pass('dw-blast-sea', S.BLAST_SEA_FRAG, { ...u, ...this.jray, uDepth: D, ...this.nukeU, ...this.glowU, uOn: V(0), ...(this.frontU = { uFr: V(V4S(3)), uFrS: V(V4S(3)), uFrN: V(0) }) }, { depthTest: true, depthWrite: false, depthFunc: THREE.GreaterDepth, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }),
      copy: new Pass('dw-copy', S.COPY_FRAG, { uColor: V(this.rtOpaque.texture), uDepth: D }, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth }),
      over: new Pass('dw-clouds-over', S.CLOUDS_OVER_FRAG, { uNear: u.uNear, uFar: u.uFar, ...this.jray, uDepth: LD, uSceneDepth: D, ...clouds, uColor: V(this.rtLit.texture) }),
      back: new Pass('dw-clouds-back', S.BACK_FRAG, { uColor: V(this.rtWater.texture) }),
      water: new Pass('dw-underwater', S.UNDERWATER_FRAG, { ...u, ...this.jray, uColor: V(this.rtLit.texture), uDepth: LD, uUnder: V(0), uWaterY: V(-1e6), uFrame: this.frameU }),
      taa: new Pass('dw-taa', S.TAA_FRAG, { uNear: u.uNear, uFar: u.uFar, ...ray, uColor: V(null), uDepth: LD, uSceneDepth: D, uHist: V(null), uReproj: V(new THREE.Matrix4()), uSize: this.res, uReset: V(1), uTag: V(this.rtScene.texture), uFxA: V(this.rtLit.texture), uVel: V(this.lens.now.texture) }),
      down: new Pass('dw-bloom-down', S.BLOOM_DOWN_FRAG, { uSrc: V(null), uTexel: V(new THREE.Vector2()), uFirst: V(0) }),
      up: new Pass('dw-bloom-up', S.BLOOM_UP_FRAG, { uSrc: V(null), uTexel: V(new THREE.Vector2()), uW: V(0.5) }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
      rays: new Pass('dw-godrays', S.GODRAY_FRAG, { uDepth: LD, uClouds: clouds.uClouds, uSun: V(new THREE.Vector2()), uCol: V(new THREE.Vector3()), uAspect: V(1), uCloudOn: V(0), uFrame: this.frameU }),
      exposure: new Pass('dw-exposure', S.EXPOSURE_FRAG, { uSrc: V(null), uPrev: V(null), uDt: V(0), uReset: V(1), uNight: u.uNight, uMood: V(1), uLimits: V(new THREE.Vector2(0.03, 9)), uHi: V(14), uBurn: V(1) }),
      final: new Pass('dw-final', S.FINAL_FRAG, { ...clouds, uColor: V(null), uBloom: V(this.mips[0].texture), uFlare: V(this.mips[3].texture), uRays: V(this.rtRays.texture), uExp: V(null), uSize: this.res, uSun: V(new THREE.Vector2()), uOpt: V(new THREE.Vector4()), uUnder: V(0), uTime: u.uTime, uAspect: V(1), uSunVis: V(0), uFrame: this.frameU, uUp: V(0), uDebug: V(0), uSharp: V(0.6), uNight: u.uNight, uSunCol: V(new THREE.Vector3()), uSh: V(this.lens.grade.sh), uHiT: V(this.lens.grade.hi), uGr: V(this.lens.grade.k), uLocal: V(this.mips[4].texture), uLoc: V(0), uCool: V(0),
        ...ray, uDepthL: LD, uNear: u.uNear, uFar: u.uFar, uVeil: V(new THREE.Vector3()), uVeilAt: V(new THREE.Vector4()), ...this.frontU, uFrC: V(new THREE.Vector3()), uStar: V(new THREE.Vector3()), uHeat: V(V4S(4)), uHeatN: V(0), uHeatD: V(new THREE.Vector4()) }),
    };
    this.timer = new GpuTimer(renderer);
    this.frame = 0; this.reset = true; this.snapExposure = 3; this.vp = new THREE.Matrix4(); this.prevVP = new THREE.Matrix4(); this.prevCam = new THREE.Vector3(); this._m = new THREE.Matrix4(); this._v = new THREE.Vector3(); this._proj = new THREE.Matrix4(); this._projInv = new THREE.Matrix4();
    this.jitter = new THREE.Vector2(); this.width = this.height = 0;
    this.setSize(renderer.domElement.width || 1280, renderer.domElement.height || 720, 1);
  }
  /** GPU milliseconds per section when `profile` is true. */
  get profile() { return this.timer.enabled; } set profile(v) { this.timer.enabled = v; }
  get timings() { return this.timer.ms; }

  /** Canvas size in device pixels and internal render scale (0.5..1). */
  setSize(w, h, scale = 1) {
    w = Math.max(16, w | 0); h = Math.max(16, h | 0); this.outW = w; this.outH = h; this.scale = scale;
    const r = this.renderer; r.setPixelRatio(1); r.setSize(w, h, false);
    const iw = Math.max(16, Math.round(w * scale)), ih = Math.max(16, Math.round(h * scale));
    if (iw === this.width && ih === this.height) return;
    this.width = iw; this.height = ih; this.res.value.set(iw, ih); env.u.uResolution.value.set(iw, ih);
    for (const t of [this.rtScene, this.rtOpaque, this.rtLit, this.rtWater, ...this.hist]) t.setSize(iw, ih);
    // The clouds read the depth picture before the scene is drawn into it. Without its new size here it would be made again in the old one, and the card then refuses to draw the sky, the islands and every ship.
    for (const t of [this.depthTexture, this.litDepth]) { t.dispose(); t.image.width = iw; t.image.height = ih; t.needsUpdate = true; }
    const aw = (iw + 1) >> 1, ah = (ih + 1) >> 1; this.aoRes.value.set(aw, ah); for (const t of this.ao) t.setSize(aw, ah);
    let mw = iw, mh = ih; for (const t of this.mips) { mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1); t.setSize(mw, mh); }
    this.rtRays.setSize(Math.max(1, iw >> 2), Math.max(1, ih >> 2)); this.light.setSize(iw, ih); this.lens.setSize(iw, ih);
    this.reset = true; this.snapExposure = 3;
  }
  /** Links post and scene shaders without blocking. Optional; call once after the scenes are filled. */
  async compileAsync(camera, mark = null) {
    const r = this.renderer, prev = r.getRenderTarget(), jobs = [...this.waits || []];
    const T = { ao: this.ao[0], aoBlur: this.ao[1], opaque: this.rtOpaque, copy: this.rtLit, sea: this.rtLit, over: this.rtWater, back: this.rtLit, water: this.rtWater, taa: this.hist[0], down: this.mips[0], up: this.mips[0], rays: this.rtRays, exposure: this.exp[0], final: null };
    for (const k in this.p) jobs.push(this.p[k].compile(r, T[k])); { const t = this.light.targets; for (const k in t) jobs.push(this.light.p[k].compile(r, t[k])); jobs.push(...this.lens.jobs(r)); }
    adopt(this.fxScene); this._attachSky(); r.setRenderTarget(this.rtScene); jobs.push(r.compileAsync(this.scene, camera)); r.setRenderTarget(this.rtLit); jobs.push(r.compileAsync(this.oceanScene, camera), r.compileAsync(this.fxScene, camera));
    await Promise.all(jobs); mark?.('shaders linked'); this.p.water.render(r, this.rtWater); this.p.over.render(r, this.rtWater); // first draws build the driver's code: do it now, not when the camera dives
    for (const f of this.warm || []) { f(camera); mark?.('drawn once'); await breathe(); } for (const sc of [this.scene, this.oceanScene, this.fxScene]) this._drawAll(sc, sc === this.scene ? this.rtScene : this.rtLit, camera); r.setRenderTarget(prev);
  }
  /** The same for what registered itself in `jobs` (compile) and `later` (draw once). quick: all in one go, behind the loading picture; otherwise one a frame. */
  async finish(camera, quick) {
    await Promise.all((this.jobs || []).map(f => f())); for (const f of this.later || []) { if (!quick) await new Promise(r => requestAnimationFrame(r)); const r = this.renderer, T = r.getRenderTarget(); try { f(camera); } catch (e) { console.warn('late warm-up: ' + e.message); } r.setRenderTarget(T); }
  }
  /** Draws everything in a scene once, hidden or empty things too, and waits for the card: the driver builds a shader only when it is really drawn, up to a second each. */
  _drawAll(scene, target, camera) {
    const r = this.renderer, L = [], gl = r.getContext(); scene.traverse(o => { if (o !== scene) L.push([o, o.visible, o.frustumCulled, o.geometry?.instanceCount, o.isInstancedMesh ? o.count : -1, o.geometry?.drawRange.count]); });
    for (const [o, , , n, c, d] of L) { if (o.isLight) continue; o.visible = true; o.frustumCulled = false; const g = o.geometry; if (!g) continue; if (g.isInstancedBufferGeometry && !(n > 0)) g.instanceCount = 1; if (c === 0) o.count = 1; if (d === 0) g.drawRange.count = 3; }
    r.setRenderTarget(target); try { r.render(scene, camera); } catch (e) { console.warn('warm draw: ' + e.message); }
    for (const [o, v, f, n, c, d] of L) { o.visible = v; o.frustumCulled = f; if (n !== undefined) o.geometry.instanceCount = n; if (c >= 0) o.count = c; if (d !== undefined) o.geometry.drawRange.count = d; } gl.finish();
  }
  /** Light and lens settings by picture quality; s may also carry bounce, mirrors, softshadows, beams, blur, grade: 'off' | 'on'. main calls it with its settings; without that it follows env.quality. */
  tune(s = {}) { const o = this.options, q = s.quality || env.quality, l = q === 'ultra' ? 2 : q === 'medium' ? 0 : 1, is = (k, v) => s[k] === 'off' || s[k] === false ? 0 : v; this._q = env.quality; o.gi = is('bounce', l); o.ssr = is('mirrors', l); o.contact = is('softshadows', l ? 1 : 0); o.softShadows = is('softshadows', l ? 1 : 0); o.beams = is('beams', 1); o.blur = is('blur', 1); o.dof = is('blur', l ? 1 : 0); o.grade = is('grade', 1); }
  /** Drop temporal history (teleports, camera cuts). */
  cut() { this.reset = true; this.snapExposure = 3; if (this.sky) this.sky.clouds.reset = true; }

  _attachSky() {
    const s = this.sky; if (!s) return;
    if (s.dome.parent !== this.scene) this.scene.add(s.dome);
    this.scene.environment = s.environment; this.fxScene.environment = s.environment;
    const clear = (1 - s.overcast) * (1 - env.u.uNight.value) * smooth(.05, .35, env.u.uSunDir.value.y); this.scene.environmentIntensity = this.fxScene.environmentIntensity = this.light.apply.uEnvK.value = 1.5 * (1 - clear * (1 - (this.options.look.sky + (this.options.look.open - this.options.look.sky) * smooth(25, 150, env.u.uCamPos.value.y)))) + s.flash * s._bolt.near * 2;
    if (s.jump) { s.jump = false; this.reset = true; this.snapExposure = 3; }
  }
  _shadow() {
    const s = this.sun, u = env.u, l = u.uSunDir.value, e = this.shadowExtent, c = s.shadow.camera;
    if (c.right !== e) { c.left = c.bottom = -e; c.right = c.top = e; c.near = 1; c.far = e * 6; c.updateProjectionMatrix(); }
    // snap the focus to shadow texels so edges do not crawl
    const q = 2 * e / s.shadow.mapSize.x, R = this._v.set(-l.z, 0, l.x), rl = Math.hypot(R.x, R.z) || 1; R.x /= rl; R.z /= rl;
    const ux = l.y * R.z, uy = l.z * R.x - l.x * R.z, uz = -l.y * R.x, f = this.focus;
    const a = f.x * R.x + f.z * R.z, b = f.x * ux + f.y * uy + f.z * uz, da = Math.round(a / q) * q - a, db = Math.round(b / q) * q - b;
    s.target.position.set(f.x + R.x * da + ux * db, f.y + uy * db, f.z + R.z * da + uz * db);
    s.position.copy(s.target.position).addScaledVector(l, e * 3); s.color.copy(u.uSunColor.value); s.intensity = 1;
    this.fxSun.position.copy(l); this.fxSun.color.copy(s.color);
  }
  render(camera, dt) { lateTick(this.renderer, dt);
    const r = this.renderer, o = this.options, P = this.p, u = env.u, tm = this.timer, sky = this.sky, auto = r.autoClear; r.autoClear = false;
    if (this._q !== env.quality) this.tune({ quality: env.quality });
    const clouds = !!(o.clouds && sky), W = this.width, H = this.height; tm.poll(); this.frame++; this.frameU.value = this.frame % 1024;
    if (camera.parent === null) camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    u.uNear.value = camera.near; u.uFar.value = camera.far; u.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    this._attachSky(); this._shadow(); cameraRays(camera, this.ray);
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.prevCam.distanceToSquared(u.uCamPos.value) > 1e4) { this.reset = true; if (sky) sky.clouds.reset = true; }
    if (clouds) { sky.clouds.setSize(W, H); sky.clouds.render(camera, tm); this.cloudU.uClouds.value = sky.clouds.texture; this.cloudU.uCloudD.value = sky.clouds.distanceTexture; } else { this.cloudU.uClouds.value = this.clear; this.cloudU.uCloudD.value = this.white; }
    if (sky) { this.shadowU.uCloudShadow.value = sky.shadowUniforms.uCloudShadow.value; this.shadowU.uCloudShadowWin.value.copy(sky.shadowUniforms.uCloudShadowWin.value); }

    // jitter
    this._proj.copy(camera.projectionMatrix); this._projInv.copy(camera.projectionMatrixInverse); this.jitter.set(0, 0);
    if (o.taa) { const i = this.frame % JITTER + 1; this.jitter.set((halton(i, 2) - 0.5) * 2 / W, (halton(i, 3) - 0.5) * 2 / H); const e = camera.projectionMatrix.elements; e[8] += this.jitter.x; e[9] += this.jitter.y; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); }
    cameraRays(camera, this.jray);

    this.jvp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); { const h = this.sun.shadow; h.radius = (o.softShadows ? 8 : 1) + (o.taa ? (this.frame * .618034) % 1 : .5) * .98; /* the fraction also turns the rounding noise of the surface tag: it must move at every quality, or it stands still as a mesh of dots */ h.normalBias = .09; }
    // The shadow map is drawn anew every second frame: the sun does not move, and what moves goes 1 cm in between. Always when the eye jumps or far moves.
    { const sm = r.shadowMap, f = this.focus, q = this._shF ||= new THREE.Vector3(1e9, 0, 0); sm.autoUpdate = false; sm.needsUpdate = !o.halfShadows || this.reset || (this.frame & 1) === 0 || q.distanceToSquared(f) > 9 || !this.sun.shadow.map; if (sm.needsUpdate) q.copy(f); }
    // 2. opaque
    tm.begin('scene'); r.setRenderTarget(this.rtScene); r.setClearColor(0x000000, 1); r.clear(true, true, false); r.render(this.scene, camera); tm.end();
    // 3. AO, haze, clouds
    if (o.ao) {
      const e = camera.projectionMatrix.elements; P.ao.uniforms.uProj.value.set(1 / e[0], 1 / e[5], e[8] / e[0], e[9] / e[5]);
      tm.begin('ao'); P.ao.render(r, this.ao[0]); const b = P.aoBlur.uniforms; b.uAo.value = this.ao[0].texture; b.uDir.value.set(1, 0); P.aoBlur.render(r, this.ao[1]); b.uAo.value = this.ao[1].texture; b.uDir.value.set(0, 1); P.aoBlur.render(r, this.ao[0]); tm.end();
    }
    if (!(this.flash.bright >= 0)) this.flash.bright = 0; if (!(this.flash.k >= 0)) this.flash.k = 0;
    const G = globalThis.DW; tm.begin('motion'); this.lens.motion(r, G, this.movers, camera, this.ray /* without the jitter of the frame, or the history of whatever moves is fetched up to half a pixel off */, this.jvp, this.vp, this.reset ? this.vp : this.prevVP, this.frame); tm.end();
    this._town(u.uCamPos.value); this.glows.update(u.uCamPos.value, dt); this.light.near(G, u.uCamPos.value, dt, o.look); this.expU.value = this.exp[this.ei].texture; this._ground(G, u.uCamPos.value); this.light.render(r, tm, o, this.jray, this.jvp, camera.projectionMatrix, this.prevVP, this.velU.value, this.frame, this.reset, u.uCamPos.value);
    if (sky) { P.opaque.uniforms.uBolt.value.copy(sky.bolt.value); P.opaque.uniforms.uBoltTop.value = sky.clouds.field.uLayer.value.x; }
    P.opaque.uniforms.uOpt.value.set(o.ao ? 1 : 0, clouds ? 1 : 0, sky && clouds && o.cloudShadows && !sky.blast.key ? 1 : 0, 0);
    { const b = sky && sky.blast, g = this.glowU; if (b && b.I > 0 && b.cr > 0) { const k = u.uHazeDensity.value * .7 / 12.57; g.uGlowP.value.set(b.x, b.y, b.z, Math.max(b.radius, 40)); g.uGlowC.value.set(b.cr * k, b.cg * k, b.cb * k); } else g.uGlowC.value.set(0, 0, 0); }
    G?.ocean?.swim?.update(G, G.paused ? 0 : dt);
    { const O = G?.ocean, U = P.opaque.uniforms, w = O?.u?.uSlickW.value, s = O?.oil, sl = G?.substances?.slick; if (s && sl && !sl.flow) sl.flow = s; /* the slick's grid is moved by ocean/oil.js */ if (w && w.w > 0 && s?.S) { U.uOil.value = O.u.uSlick.value; U.uOilW.value.copy(w); } else U.uOilW.value.w = 0; if (s?.stained) { if (s.stainNew) { s.stainNew = false; O.stainTex.needsUpdate = true; } U.uStain.value = O.stainTex; U.uStainW.value.set(s.stX, s.stZ, 1 / 640, 1); } else U.uStainW.value.w = 0; }
    const nk = this.nuke && this.nuke.active ? this.nuke : null; this._fronts();
    if (nk) { nk.render(camera, this.depthTexture, W, H, tm); this.nukeU.uNuke.value = nk.texture; this.nukeU.uNukeD.value = nk.distanceTexture; P.opaque.uniforms.uOpt.value.w = 1; const e = this._projInv.elements; occU.dwNk.value = nk.texture; occU.dwNd.value = nk.distanceTexture; occU.dwNr.value.set(W, H, e[0], e[5]); }
    const high = clouds && u.uCamPos.value.y > 500 && this.underwater <= 0; { const e = this._projInv.elements; occU.dwNr.value.set(W, H, e[0], e[5]); occU.dwCk.value = this.cloudU.uClouds.value; occU.dwCd.value = this.cloudU.uCloudD.value; occU.dwZ.value = this.depthTexture; }
    occU.dwNp.value.set(nk ? 1 : 0, camera.near, camera.far, high ? 1 : 0); if (this.fxScene.children.length !== this._fxN || this.frame % 64 === 0) { this._fxN = this.fxScene.children.length; adopt(this.fxScene); }
    tm.begin('composite'); P.opaque.render(r, this.rtOpaque); P.copy.render(r, this.rtLit); tm.end();
    // 4, 5. ocean and transparent effects, depth-tested against the copied depth
    r.setRenderTarget(this.rtLit);
    if (this.oceanScene.children.length) { tm.begin('ocean'); r.render(this.oceanScene, camera); tm.end(); }
    tm.begin('motion.sea'); this.lens.sea(r); tm.end(); r.setRenderTarget(this.rtLit);
    if (nk || this.frontU.uFrN.value) { P.sea.uniforms.uOn.value = nk && this.underwater < .5 ? 1 : 0; tm.begin('blast.sea'); P.sea.render(r, this.rtLit); tm.end(); r.setRenderTarget(this.rtLit); }
    if (high) { tm.begin('clouds.sea'); P.over.render(r, this.rtWater); P.back.render(r, this.rtLit); tm.end(); r.setRenderTarget(this.rtLit); } // before the effects: each of them is dimmed by the cloud in front of it alone (occlude.js)
    if (o.taa) { const g = r.getContext(); r.state.buffers.color.setMask(true); g.colorMask(false, false, false, true); g.clearBufferfv(g.COLOR, 0, ZERO4); g.colorMask(true, true, true, true); } // from here on the alpha channel says how much of a pixel is bubble, spray, smoke or fire: those have no motion of their own in the motion picture, so their past must count less
    if (this.fxScene.children.length > 2) { tm.begin('fx'); r.render(this.fxScene, camera); tm.end(); }
    if (o.beams && this.underwater < .5) { tm.begin('beams'); this.lens.beams(r, G, camera, dt, this.rtLit, this.glows); tm.end(); }
    camera.projectionMatrix.copy(this._proj); camera.projectionMatrixInverse.copy(this._projInv);
    let src = this.rtLit;
    // 6. post
    const w = P.water.uniforms, wl = this.waterHeight != null;
    if (this.underwater > 0) { w.uUnder.value = Math.min(1, this.underwater); w.uWaterY.value = wl ? this.waterHeight : -1e6; tm.begin('underwater'); P.water.render(r, this.rtWater); tm.end(); src = this.rtWater; }
    tm.begin('taa');
    if (o.taa) {
      const t = P.taa.uniforms; t.uColor.value = src.texture; t.uHist.value = this.hist[this.hi].texture; t.uReproj.value.multiplyMatrices(this.prevVP, this._m.copy(this.vp).invert()); t.uReset.value = this.reset ? 1 : 0;
      this.hi ^= 1; P.taa.render(r, this.hist[this.hi]); src = this.hist[this.hi];
    }
    tm.end();
    { const k = this._aim(G, dt); if (o.dof && k.scope > .02) { tm.begin('lens'); this.lens.soft(r, src, src === this.rtWater ? this.rtOpaque : this.rtWater, k.scope); tm.end(); src = src === this.rtWater ? this.rtOpaque : this.rtWater; }
      if (o.blur && !this.reset && dt > 0) { const to = src === this.rtOpaque ? this.rtWater : this.rtOpaque; tm.begin('blur'); this.lens.smear(r, src, to, dt, o.blur * (1 - .85 * k.steady)); tm.end(); src = to; } }
    this.prevVP.copy(this.vp); this.prevCam.copy(u.uCamPos.value); this.reset = false;

    // bloom pyramid (also feeds the exposure meter)
    const d = P.down.uniforms, up = P.up.uniforms, M = this.mips; let s = src;
    tm.begin('bloom');
    for (let i = 0; i < MIPS; i++) { d.uSrc.value = s.texture; d.uTexel.value.set(1 / s.width, 1 / s.height); d.uFirst.value = i === 0 ? 1 : 0; P.down.render(r, M[i]); s = M[i]; if (i === 3) this._expose(dt, M[3]); }
    if (o.bloom) for (let i = MIPS - 1; i > 0; i--) { up.uSrc.value = M[i].texture; up.uTexel.value.set(1 / M[i].width, 1 / M[i].height); up.uW.value = 0.62; P.up.render(r, M[i - 1]); }
    tm.end();

    // sun on screen
    const q = this._v.copy(u.uSunDir.value).transformDirection(camera.matrixWorldInverse), aspect = W / H, f = P.final.uniforms, sc = u.uSunColor.value; let vis = 0;
    if (q.z < -0.05) { const e = this._proj.elements, x = (q.x * e[0]) / -q.z, y = (q.y * e[5]) / -q.z; f.uSun.value.set(x * .5 + .5, y * .5 + .5); vis = (1 - smooth(1.0, 1.6, Math.max(Math.abs(x), Math.abs(y)))) * smooth(-0.03, 0.05, u.uSunDir.value.y); }
    const rays = o.godrays && vis > 0 && this.underwater < 0.5;
    if (rays) { const g = P.rays.uniforms, h = u.uSunHaze.value; g.uSun.value.copy(f.uSun.value); g.uAspect.value = aspect; g.uCloudOn.value = clouds ? 1 : 0; g.uCol.value.set(sc.r * .03 + h.r * .05, sc.g * .03 + h.g * .05, sc.b * .03 + h.b * .05).multiplyScalar(vis * Math.min(1, 18 / Math.max(sc.r, sc.g, sc.b, 1e-3))); tm.begin('godrays'); P.rays.render(r, this.rtRays); tm.end(); }
    // final
    f.uColor.value = src.texture; f.uExp.value = this.exp[this.ei].texture; f.uAspect.value = aspect; f.uUnder.value = wl ? this.underwater * smooth(0.25, 0.7, this.waterHeight - u.uCamPos.value.y) : this.underwater;
    f.uOpt.value.set(o.bloom ? 0.05 + 0.10 * this.underwater : 0, rays ? 1 : 0, 2 ** o.exposureBias, o.lens ? 1 : 0); f.uSharp.value = o.taa ? o.sharpen : 0; f.uDebug.value = o.debug; f.uUp.value = this.scale < 0.999 ? 1 : 0;
    f.uSunVis.value = o.lens ? vis * (sky ? 1 - sky.overcast : 1) * (1 - u.uNight.value) : 0; f.uSunCol.value.set(sc.r, sc.g, sc.b);
    this._glare(camera, f); { const g = this.lens.grade; f.uCool.value = o.grade ? u.uNight.value * o.look.cool * (this.flash.bright > .01 ? 0 : 1) : 0; f.uLoc.value = o.grade ? o.look.local * (1 - .6 * u.uNight.value) * (this.flash.bright > .01 ? .3 : 1) * (1 - this.underwater) : 0; if (o.grade) grade(g, u.uSunDir.value.y * (u.uNight.value > .5 ? 0 : 1), u.uNight.value, env.storm, sky ? sky.overcast : 0, this.underwater); if (o.grade) { const day = 1 - u.uNight.value; g.k.x *= 1 + (o.look.sat - 1) * (.35 + .65 * day); g.k.y *= o.look.con; } else { g.sh.set(1, 1, 1); g.hi.set(1, 1, 1); g.k.set(1, 1, 0, 0); } }
    tm.begin('final'); P.final.render(r, null); tm.end();
    r.autoClear = auto;
  }
  _fronts() {
    const L = this.fronts, F = this.frontU, c = env.u.uCamPos.value; let n = 0;
    for (let i = L.length - 1; i >= 0 && n < 3; i--) { const f = L[i]; if (!(f.look > 0.01) || !(f.r > 0)) continue; F.uFr.value[n].set(f.x, f.y, f.z, f.r); F.uFrS.value[n++].set(Math.min(1, f.look), Math.min(1, f.look) * (f.damp ?? .22), 0, 0); } F.uFrN.value = n;
  }
  /** The glow of the town at night: all round when one stands in it, on its side of the sky from the sea. */
  _town(c) { const p = this.p.opaque.uniforms, x = 3800 - c.x, z = -c.z, d = Math.hypot(x, z) || 1, n = env.u.uNight.value * (globalThis.DW?.city ? 1 : 0), g = this.options.look.glow * n * (1 - this.underwater) * (1 - .88 * smooth(1800, 7000, d)) * (1 - .93 * smooth(50, 260, c.y)) * (1 + .8 * (this.sky?.overcast || 0)); p.uTown.value.set(x / d, z / d, 1 - smooth(1700, 3200, d), Math.min(.93, .2 + d / 9000)); p.uTownC.value.set(1.0, .60, .50).multiplyScalar(g); }
  /** Light from the ground under the camera; none over open water. */
  _ground(G, c) { let y = null; const g = G?.terrain?.heightAt?.(c.x, c.z); if (g > .3 && c.y < g + 200) y = c.y - g; this._gy = y === null ? null : this._gy == null ? y : this._gy + (y - this._gy) * .1; this.light.ground(this._gy, Math.min(1, env.storm * 1.5), this.options.look.sea); }
  /** steady 0..1: somebody aims with care; scope 0..1: through a scope. */
  _aim(G, dt) { const L = this.lens, P = G?.player, a = P?.on ? P.cam?.aim || 0 : 0, w = a > .02 && P.p ? WEAPONS[G.guns?.state?.(P.p)?.id] : null; L.steady += (a - L.steady) * Math.min(1, dt * 12); L.scope += ((w?.zoom > 2 ? a : 0) - L.scope) * Math.min(1, dt * 10); return L; }
  /** World point -> uv in out.xy; returns view depth (negative behind). */
  _screen(x, y, z, camera, out) { const v = this._v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse), e = this._proj.elements, d = -v.z; out.x = (v.x * e[0] / Math.max(d, 1e-3)) * .5 + .5; out.y = (v.y * e[5] / Math.max(d, 1e-3)) * .5 + .5; return d; }
  _glare(camera, f) {
    const q = this.flash, H = this.heat, a = f.uVeilAt.value; let n = 0;
    if (q.k > 0.001) { const d = this._screen(q.x, q.y, q.z, camera, a), l = Math.hypot(q.x - camera.position.x, q.y - camera.position.y, q.z - camera.position.z) || 1, c = d / l, see = smooth(-0.3, 0.75, c); if (d < 0) { a.x = a.y = .5; } f.uVeil.value.set(q.r, q.g, q.b).multiplyScalar(q.k); a.z = (0.04 + 0.3 * see) * Math.min(1, q.k * q.k / 12); a.w = 3.5 * see; } else f.uVeil.value.set(0, 0, 0);
    if (q.star > 0.001) { const d = this._screen(q.x, q.y, q.z, camera, a); f.uStar.value.set(q.r, q.g, q.b).multiplyScalar(d > 0 ? q.star : 0); } else f.uStar.value.set(0, 0, 0);
    { const s = env.u.uSunColor.value, e = env.u.uSkyAmbient.value; const r = s.r * .16 + e.r * .8, g = s.g * .16 + e.g * .8, b = s.b * .16 + e.b * .8, y = (r + g + b) * .2; f.uFrC.value.set(r * .4 + y * .97, g * .4 + y, b * .4 + y * 1.06); }
    for (let i = 0; i < H.length && n < 4; i++) { const h = H[i], u = f.uHeat.value[n], d = this._screen(h.x, h.y, h.z, camera, u); if (d < 1 || !(h.k > 0.02)) continue; u.z = Math.max(0.01, h.radius * this._proj.elements[5] / d * .5); u.w = h.k; f.uHeatD.value.setComponent(n, Math.max(.5, d - h.radius)); n++; } f.uHeatN.value = n;
  }
  _expose(dt, src) {
    const e = this.p.exposure.uniforms; e.uSrc.value = src.texture; e.uPrev.value = this.exp[this.ei].texture; e.uDt.value = Math.min(dt, 0.1); e.uReset.value = this.snapExposure > 0 ? 1 : 0;
    e.uMood.value = (1 - 0.42 * env.storm) * (1 - 0.15 * u0(env)) * (1 - 0.35 * this.underwater); const fx = this.options.fixedExposure; if (fx > 0) { e.uLimits.value.set(fx, fx); e.uReset.value = 1; } else e.uLimits.value.set(this.flash.bright > 0.01 ? 0.01 : 0.03, 9); e.uBurn.value = 1 / (1 + .55 * this.flash.bright); e.uHi.value = this.flash.bright > 0.01 ? 14 + 60 * this.flash.bright : 14;
    if (this.snapExposure > 0) this.snapExposure--; this.ei ^= 1; this.p.exposure.render(this.renderer, this.exp[this.ei]);
  }
  dispose() {
    for (const t of [this.rtScene, this.rtOpaque, this.rtLit, this.rtWater, this.rtRays, ...this.hist, ...this.ao, ...this.mips, ...this.exp, this.black, this.clear, this.white]) t.dispose();
    this.light.dispose(); this.lens.dispose(); for (const k in this.p) this.p[k].dispose(); this.sun.shadow.map?.dispose();
  }
}
const u0 = e => e.u.uNight.value;
const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
