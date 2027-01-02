// GPU-instanced effects: volumetric-looking smoke, fire, spray, water columns, sparks, droplets, chips, bubbles, rain.
// Puffs are simulated and depth-sorted on the CPU (they need sorting and light-space self-shadowing);
// small bits are stateless: written once into a ring buffer, moved analytically in the vertex shader.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { bakeAtlas } from './atlas.js';
import { tileHulls } from './fit.js';
import { PUFF_VS, PUFF_FS, BIT_VS, BIT_FS, RAIN_VS, RAIN_FS, VEIL_VS, VEIL_FS, MAX_LIGHTS, PUFF_LEVELS } from './shaders.js';

const PUFFS = { medium: 2600, high: 4200, ultra: 6000 }, MAXP = 6000, MAXB = 14000, RAIN = 14000;
// puff record
const S = 35, ASP = 34, X = 0, Y = 1, Z = 2, VX = 3, VY = 4, VZ = 5, AGE = 6, LIFE = 7, S0 = 8, S1 = 9, GROW = 10, ROT = 11, ROTV = 12, TEMP = 13, COOL = 14,
  AR = 15, AG = 16, AB = 17, ALPHA = 18, BASE = 19, DRAG = 20, BUOY = 21, GRAV = 22, WINDK = 23, WATER = 24, SOFTK = 25, TURB = 26, STRETCH = 27, SHADE = 28, SEED = 29, ERODE = 30, FADEIN = 31, SIZE = 32, F0 = 33;
const NOWATER = -10000, SMOKE = 0, SPRAY = 32;
const R = Math.random, rr = (a, b) => a + (b - a) * Math.random(), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const KIND = { spark: 0, drop: 1, chip: 2, bubble: 3, glow: 4, ring: 5, ripple: 6, shell: 7 };

// anchor() for Effects: finds the hull piece at a world point and tracks it. getVessels returns sim vessels ({bp, bodies}).
export function hullAnchor(getVessels) {
  return (p, r) => { for (const v of getVessels()) { const { origin: a, cell: c, nx, ny, nz } = v.bp; for (const b of v.bodies) { if (!b.alive) continue; const m = b.matrix, x = p[0] - m[12], y = p[1] - m[13], z = p[2] - m[14], X = m[0] * x + m[1] * y + m[2] * z, Y = m[4] * x + m[5] * y + m[6] * z, Z = m[8] * x + m[9] * y + m[10] * z, e = r * .5;
    if (X < a[0] - e || Y < a[1] - e || Z < a[2] - e || X > a[0] + nx * c + e || Y > a[1] + ny * c + e || Z > a[2] + nz * c + e) continue;
    // after a break the pieces share one frame: pick the body that owns material near the point
    let hit = v.bodies.length < 2; const i0 = Math.floor((X - a[0]) / c), j0 = Math.floor((Y - a[1]) / c), k0 = Math.floor((Z - a[2]) / c), n = Math.ceil(r * 1.3 / c); for (let i = -n; i <= n && !hit; i++) for (let j = -n; j <= n && !hit; j++) for (let k = -n; k <= n; k++) { const I = i0 + i, J = j0 + j, K = k0 + k; if (I < 0 || J < 0 || K < 0 || I >= nx || J >= ny || K >= nz) continue; const q = I + nx * (J + ny * K); if (v.integrity[q] && v.owner[q] === b.index) { hit = true; break; } }
    if (hit) return o => { const m = b.matrix; o.set(m[0] * X + m[4] * Y + m[8] * Z + m[12], m[1] * X + m[5] * Y + m[9] * Z + m[13], m[2] * X + m[6] * Y + m[10] * Z + m[14]); }; } } return null; };
}

// A fire on deck has no shadow, so its light went through hull and sea and lit the underwater hull bright green. Water takes it: from above the surface it fades within a few metres.
{ const C = THREE.ShaderChunk, a = 'light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );'; if (!C.lights_pars_begin.includes('dwSink')) C.lights_pars_begin = C.lights_pars_begin.replace(a, a + `
		{ float dwSink = cameraPosition.y + dot( geometryPosition, viewMatrix[1].xyz ), dwFrom = cameraPosition.y + dot( pointLight.position, viewMatrix[1].xyz ); if ( dwFrom > 1. ) light.color *= exp( min( dwSink, 0. ) * 1.5 ); }`); }

// sine from a table (error under 0.001): six per puff and step, thousands of puffs in a battle
const QT = Math.PI / 2, WAVE = Float64Array.from({ length: 8192 }, (_, i) => Math.sin((i + .5) / 8192 * Math.PI * 2)), wave = x => WAVE[(x * 1303.7972938088067 | 0) & 8191];
// x^1.35 for x in 0..1 from a table: off by less than 5e-8, a tenth of the time of Math.pow
const FADE = Float64Array.from({ length: 4098 }, (_, i) => Math.pow(i / 4096, 1.35)), fade = x => { const a = x * 4096, j = a | 0; return FADE[j] + (FADE[j + 1] - FADE[j]) * (a - j); };
// whole part of log2(x) * 4095 for x >= 1, always the same as with Math.log2: the table is good to 2e-4, and close to a whole number the real thing decides
const LOG = Float64Array.from({ length: 2049 }, (_, i) => Math.log2(1 + i / 2048) * 4095), DBL = new Float64Array(1), BITS = new Int32Array(DBL.buffer), depthKey = x => { DBL[0] = x; const h = BITS[1], j = h >> 9 & 2047, v = ((h >> 20) - 1023) * 4095 + LOG[j] + (LOG[j + 1] - LOG[j]) * ((h & 511) + (BITS[0] >>> 0) / 4294967296) / 512, i = v | 0, e = v - i; return e < .001 || e > .999 ? Math.log2(x) * 4095 | 0 : i; };
const DK = new Float64Array(64), DE = new Float64Array(64); // e^(-drag dt): a dozen kinds of puffs, not thousands
export class Effects {
  constructor({ renderer, depthTexture = null, heightAt = null }) {
    this.renderer = renderer; this.heightAt = heightAt; this.group = new THREE.Group(); this.group.name = 'effects';
    this.atlas = bakeAtlas(renderer); this.fit = tileHulls(renderer, this.atlas.textures[0], 8, PUFF_LEVELS, 'a', 1.02, .05).tex;
    this._again = () => bakeAtlas(renderer, this.atlas); renderer.domElement?.addEventListener?.('webglcontextrestored', this._again); // baked on the card, so a lost context takes them along
    this.now = 0; this.n = 0; this.P = new Float32Array(MAXP * S); this.stats = { puffs: 0, bits: 0, coverage: 0, cpuMs: 0 };
    this.emitters = []; this.tracers = []; this.tasks = []; this._frame = 0; this._press = 1; this._wx = 0; this._wz = 0; this._rainOff = new THREE.Vector3();
    this.dummy = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); this.dummy.needsUpdate = true;
    const u = this.u = {
      ...env.u, uA: { value: this.atlas.textures[0] }, uB: { value: this.atlas.textures[1] }, uN3: { value: this.atlas.noise }, uTileSize: { value: 256 }, uFit: { value: this.fit }, uDepthTex: { value: this.dummy }, uHasDepth: { value: 0 },
      uCamFwd: { value: new THREE.Vector3(0, 0, -1) }, uBounce: { value: new THREE.Color(0.7, 1.5, 1.6) }, uNow: { value: 0 }, uCamDry: { value: 0 }, uWindV: { value: new THREE.Vector3() },
      uLP: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) }, uLC: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Color(0, 0, 0)) },
      uRainOff: { value: this._rainOff }, uRainVel: { value: new THREE.Vector3(0, -9, 0) }, uRain: { value: 0 },
    };
    this.uBounce = u.uBounce; // colour of light coming up off the sea; integration may tint it
    // real lights for the opaque scene: constant count so materials never recompile
    this.lights = []; this._lt = [];
    // optional: anchor([x,y,z], radius) -> null | fn(THREE.Vector3 out) that tracks the point on a moving hull; lets wounds burn on the ship
    this.anchor = null; this.burns = [];
    for (let i = 0; i < MAX_LIGHTS; i++) { const l = new THREE.PointLight(0xffffff, 0, 0, 2); l.castShadow = false; this.lights.push(l); this._lt.push({ age: 1, life: 0, I: 0, steady: 0, x: 0, y: 0, z: 0, r: 1, g: .6, b: .3 }); }
    const mk = (vs, fs) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: u, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    // puffs: octagon fan
    const gp = this.gp = new THREE.InstancedBufferGeometry();
    gp.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24), 3)); gp.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
    this.pb = new THREE.InstancedInterleavedBuffer(new Float32Array(MAXP * 20), 20, 1); this.pb.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 5; i++) gp.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.pb, 4, i * 4));
    gp.instanceCount = 0; const mp = new THREE.Mesh(gp, mk(PUFF_VS, PUFF_FS)); mp.renderOrder = 20;
    const quad = new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2), idx = [0, 1, 2, 0, 2, 3];
    const gb = this.gb = new THREE.InstancedBufferGeometry(); gb.setAttribute('corner', quad); gb.setIndex(idx);
    this.bb = new THREE.InstancedInterleavedBuffer(new Float32Array(MAXB * 20), 20, 1); this.bb.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 5; i++) gb.setAttribute('b' + i, new THREE.InterleavedBufferAttribute(this.bb, 4, i * 4));
    gb.instanceCount = 0; const mb = new THREE.Mesh(gb, mk(BIT_VS, BIT_FS)); mb.renderOrder = 21;
    this._bh = 0; this._bFrom = 0; this._bCount = 0; this._bEnd = new Float32Array(MAXB); this._bMax = 0; this._bLast = 0;
    const gr = this.gr = new THREE.InstancedBufferGeometry(); gr.setAttribute('corner', quad); gr.setIndex(idx);
    const ra = new Float32Array(RAIN * 4); { const w = Float32Array.from({ length: RAIN }, R).sort(); for (let i = 0; i < ra.length; i++) ra[i] = i % 4 === 3 ? w[i >> 2] : R(); } /* light rain first, so only the drops that fall are drawn */ gr.setAttribute('r0', new THREE.InstancedBufferAttribute(ra, 4)); gr.instanceCount = RAIN;
    const mr = this.rain = new THREE.Mesh(gr, mk(RAIN_VS, RAIN_FS)); mr.renderOrder = 22; mr.visible = false;
    const gv = this.gv = new THREE.InstancedBufferGeometry(); gv.setAttribute('corner', quad); gv.setIndex(idx); const va = new Float32Array(16 * 4); for (let i = 0; i < 64; i++) va[i] = R(); gv.setAttribute('v0', new THREE.InstancedBufferAttribute(va, 4)); gv.instanceCount = 16;
    const mv = this.veil = new THREE.Mesh(gv, mk(VEIL_VS, VEIL_FS)); mv.renderOrder = 19; mv.visible = false;
    for (const m of [mp, mb, mr, mv]) { m.frustumCulled = false; this.group.add(m); } this._meshes = [mp, mb, mr, mv];
    this._ord = new Uint16Array(MAXP); this._tmp = new Uint16Array(MAXP); this._key = new Uint16Array(MAXP); this._f = new Float32Array(MAXP); this._cnt = new Uint32Array(256);
    this.GN = 160; this._grid = new Float32Array(this.GN * this.GN);
    this._cx = 0; this._cy = 10; this._cz = 0; this._cw = new THREE.Vector3();
    if (depthTexture) this.setDepthTexture(depthTexture);
  }
  setDepthTexture(t) { this.u.uDepthTex.value = t || this.dummy; this.u.uHasDepth.value = t ? 1 : 0; }
  sea(x, z) { return this.heightAt ? this.heightAt(x, z) : 0; }

  // ---- spawning primitives -------------------------------------------------------------------------------------------
  // Returns the record offset; callers then set the remaining fields. Record 0 of a scratch row is used when full.
  _p(set, x, y, z, vx, vy, vz, life, s0, s1) {
    const D = this.P, cap = PUFFS[env.quality] || 4200; let i;
    if (this.n >= cap) { i = (R() * this.n | 0); if (D[i * S + AGE] < D[i * S + LIFE] * .55) i = -1; if (i < 0) i = MAXP - 1; } else i = this.n++;
    const o = i * S;
    D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = vx; D[o + 4] = vy; D[o + 5] = vz; D[o + AGE] = 0; D[o + LIFE] = life; D[o + S0] = s0; D[o + S1] = s1; D[o + GROW] = .5;
    D[o + ROT] = R() * 6.283; D[o + ROTV] = rr(-.25, .25); D[o + TEMP] = 0; D[o + COOL] = 1; D[o + AR] = D[o + AG] = D[o + AB] = set === SPRAY ? .93 : .3; D[o + ALPHA] = 1; D[o + BASE] = set + (R() < .5 ? 16 : 0);
    D[o + DRAG] = .6; D[o + BUOY] = 0; D[o + GRAV] = 0; D[o + WINDK] = set === SPRAY ? .35 : .8; D[o + WATER] = NOWATER; D[o + SOFTK] = .6; D[o + TURB] = .5; D[o + STRETCH] = 0; D[o + SHADE] = -1; D[o + SEED] = R(); D[o + ERODE] = .35; D[o + FADEIN] = .06; D[o + SIZE] = s0; D[o + F0] = R() * 4; D[o + ASP] = set === SPRAY ? rr(.5, 1) : rr(.72, 1.15);
    return o;
  }
  _b(kind, x, y, z, vx, vy, vz, life, size, r, g, b, grav, drag, water, growth, windK, alpha) {
    const i = this._bh, A = this.bb.array, o = i * 20; this._bh = (i + 1) % MAXB; if (this._bCount < MAXB) this._bCount++; if (i + 1 > this._bMax) this._bMax = i + 1;
    A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = this.now; A[o + 4] = vx; A[o + 5] = vy; A[o + 6] = vz; A[o + 7] = life; A[o + 8] = size; A[o + 9] = kind; A[o + 10] = drag; A[o + 11] = R();
    A[o + 12] = r; A[o + 13] = g; A[o + 14] = b; A[o + 15] = grav; A[o + 16] = water; A[o + 17] = growth; A[o + 18] = windK; A[o + 19] = alpha;
    if (this.now + life > this._bLast) this._bLast = this.now + life;
  }
  /** One puff of spray, or of dust and smoke, thrown by a blast wave. */
  blastPuff(x, y, z, vx, vy, vz, life, s0, s1, a, r, g, b, smoke, water) {
    const D = this.P, o = this._p(smoke ? SMOKE : SPRAY, x, y, z, vx, vy, vz, life, s0, s1); D[o + AR] = r; D[o + AG] = g; D[o + AB] = b; D[o + ALPHA] = a; D[o + DRAG] = smoke ? .9 : 1.1; D[o + ERODE] = .22; D[o + FADEIN] = .04; D[o + WINDK] = .6; D[o + TURB] = s1 * .12;
    if (smoke) D[o + BUOY] = .5; else { D[o + GRAV] = 4; if (water !== undefined) D[o + WATER] = water; }
  }
  _drop(x, y, z, vx, vy, vz, life, size, water, alpha = 1) { this._b(1, x, y, z, vx, vy, vz, life, size, .92, .96, 1, 9.8, .25, water, 0, .3, alpha); }
  _spark(x, y, z, vx, vy, vz, life, size, I, water = NOWATER) { this._b(0, x, y, z, vx, vy, vz, life, size, 2.2 * I, .95 * I, .32 * I, 9.8, .9, water, 0, .5, 1); }
  _glow(x, y, z, life, s0, s1, r, g, b) { this._b(4, x, y, z, 0, 0, 0, life, s0, r, g, b, 0, 1, NOWATER, s1, 0, 1); }
  _light(x, y, z, I, life, r = 1, g = .62, b = .3) {
    let k = 0, best = 1e30; for (let i = 0; i < MAX_LIGHTS; i++) { const l = this._lt[i], v = l.I * Math.max(0, 1 - l.age / Math.max(l.life, 1e-3)); if (v < best) { best = v; k = i; } }
    if (best > I) return; const l = this._lt[k]; l.x = x; l.y = y; l.z = z; l.I = I; l.life = life; l.age = 0; l.r = r; l.g = g; l.b = b; l.steady = 0;
  }
  _after(t, fn) { this.tasks.push({ t: this.now + t, fn }); }
  _tracer(kind, x, y, z, vx, vy, vz, life, size) { if (this.tracers.length < 90) this.tracers.push({ kind, x, y, z, vx, vy, vz, age: 0, life, size, acc: 0 }); }
  // level-of-detail multiplier for particle counts from distance to the camera
  _lod(x, y, z) { const d = Math.hypot(x - this._cx, y - this._cy, z - this._cz); return d < 250 ? 1 : d < 700 ? .7 : d < 1800 ? .42 : .22; }
  /** How much of its light a fireball of radius r shows a camera in or right at it: 1 from 1.8 radii on. */
  _inside(x, y, z, r) { const d = Math.hypot(x - this._cx, y - this._cy, z - this._cz) / r, k = clamp((d - .5) / 1.3, 0, 1); return .05 + .95 * k * k; }

  // ---- events from the simulation --------------------------------------------------------------------------------------
  // explosion.strength = blast radius in metres. Others are 0..~3, 1 = a solid hit.
  handle(e) {
    if (!e || !e.pos) return; const [x, y, z] = e.pos.isVector3 ? [e.pos.x, e.pos.y, e.pos.z] : e.pos; const st = Number.isFinite(e.strength) ? e.strength : 1, n = e.normal ? (e.normal.isVector3 ? [e.normal.x, e.normal.y, e.normal.z] : e.normal) : null;
    switch (e.type) {
      case 'explosion': if (e.gas) break; /* a gas cloud burns by itself, see methane.js */ this.explosion(x, y, z, clamp(e.radius || st, 1.5, 110)); break;
      case 'impact': this.impact(x, y, z, clamp(st, .05, 3), n, e.what && !/steel|metal|iron/.test(e.what)); break;
      case 'break': this.breakUp(x, y, z, clamp(st, .3, 3)); break;
      case 'breach': this.breach(x, y, z, clamp(st, .1, 3), n); break;
      case 'splash': this.splash(x, z, clamp(st, .05, 4)); break;
      case 'airburst': this.airburst(x, y, z, clamp(st, .1, 4)); break;
      case 'groan': break;
    }
  }

  explosion(x, y, z, r) {
    const w = this.sea(x, z), depth = w - y, L = this._lod(x, y, z);
    if (depth > r * .35) { this._after(clamp(depth * .006, 0, .4), () => this.waterColumn(x, z, r * clamp(1.15 - depth / (r * 9), .3, 1.1))); this._bubbleCloud(x, y, z, r, L); if (depth < r * 2) this._light(x, w + r * .2, z, 25 * r * r, .18, .6, .9, 1); return; }
    const r0 = r, near = y - w < r * 1.3 && !(this.ground?.(x, z) > w + .3); r *= 1.45; const k = Math.sqrt(r / 8), yy = Math.max(y, w + r * .15), D = this.P;   // the fireball outgrows the damage radius
    const e = this._inside(x, yy, z, r); // whoever stands in the fireball itself sees fire, not a white page
    this._glow(x, yy, z, .075 * Math.sqrt(k), r * 1.2, r * 3.8, 1500 * e, 1250 * e, 900 * e); this._glow(x, yy, z, .16 * k, r * 1.2, r * 2, 260 * e, 150 * e, 60 * e); this._glow(x, yy, z, 1.1 * k, r * 1.8, r * 2.6, 26 * e, 9 * e, 2.2 * e);
    this._b(7, x, yy, z, 0, 0, 0, .3 * k, r * .6, .9, .95, 1, 0, 1, NOWATER, r * 4, 0, .2);
    this._light(x, yy + r * .4, z, 420 * r * r * e, .16 * k, 1, .85, .68); this._light(x, yy + r * .5, z, 210 * r * r * e, 1.5 * k, 1, .55, .22);
    const soot = (o, g) => { D[o + AR] = g * 1.08; D[o + AG] = g; D[o + AB] = g * .93; };
    // no two are alike: a handful of arms reach further than the rest, with bays between them
    const ARMS = Array.from({ length: 6 }, (_, i) => { const u = rr(near ? 0 : -.6, .9), a = i * 1.05 + rr(-.5, .5), c = Math.sqrt(1 - u * u); return [c * Math.cos(a), u, c * Math.sin(a), rr(.25, .75)]; }), reach = (X, Y, Z) => { let b = 0; for (const q of ARMS) { const d = X * q[0] + Y * q[1] + Z * q[2]; if (d > .5) b = Math.max(b, q[3] * ((d - .5) * 2) ** 2); } return .66 + b; }, tw = R() * 6.28, sway = rr(.12, .3);
    // fireball: white-hot heart, orange shell, cools to grey-brown smoke
    for (let i = 0, N = Math.round(120 * L + 10); i < N; i++) {
      const u = rr(near ? -.15 : -.7, 1), a = R() * 6.283, c = Math.sqrt(1 - u * u), q = Math.cbrt(rr(.02, 1)), sp = r * rr(2.5, 4.4) * q / k * reach(c * Math.cos(a), u, c * Math.sin(a)), core = 1 - q;
      const o = this._p(SMOKE, x + c * Math.cos(a) * r * .2 * q, yy + u * r * .2 * q, z + c * Math.sin(a) * r * .2 * q, c * Math.cos(a) * sp, u * sp * 1.15 + r * .5, c * Math.sin(a) * sp, rr(4.5, 7.5) * k, r * rr(.2, .32), r * rr(.95, 1.25) * (1.05 - .6 * q)); D[o + ASP] = -r; // small lumps outside, large ones in the heart
      const black = R() < .45 + .2 * q; D[o + TEMP] = rr(.92, 1.15) + core * .2; D[o + COOL] = (black ? rr(1.2, 1.9) : rr(.45, .75)) / k * (1 - core * .4); D[o + DRAG] = rr(2.5, 3.5) / k; D[o + BUOY] = r * rr(1.1, 1.8); D[o + GROW] = .38; soot(o, black ? rr(.025, .06) : rr(.07, .15)); D[o + TURB] = r * .2; D[o + ERODE] = .3; D[o + FADEIN] = .004; D[o + ROTV] = rr(-.7, .7); D[o + SOFTK] = .4;
    }
    // rolling column that keeps climbing out of the wound
    for (let i = 0, N = Math.round(105 * L); i < N; i++) { const h = i / N; this._after((.1 + h * 4.2) * k, () => {
      const s = r * (1 - h * .35) * (.8 + .35 * Math.sin(h * 11 + tw)), ta = R() * 6.283, tq = .48 * Math.sqrt(R()), wa = tw + h * 7, o = this._p(SMOKE, x + (Math.cos(ta) * tq + Math.cos(wa) * sway) * s, yy + rr(0, .5) * s, z + (Math.sin(ta) * tq + Math.sin(wa) * sway) * s, rr(-.12, .12) * s, r * rr(.75, 1.25), rr(-.12, .12) * s, rr(7.5, 12) * k, s * rr(.26, .36), s * rr(1.1, 1.8));
      D[o + ASP] = -r; soot(o, rr(.04, .09) + h * .11); D[o + TEMP] = R() < .8 - h ? rr(.6, 1) : 0; D[o + COOL] = rr(.7, 1.5) / k; D[o + BUOY] = r * .55; D[o + DRAG] = .55; D[o + TURB] = r * .16; D[o + ALPHA] = 1; D[o + ERODE] = .3; D[o + FADEIN] = .04; D[o + SOFTK] = .4; }); }
    for (let i = 0; i < 230 * L; i++) { const u = rr(-.1, 1), a = R() * 6.283, c = Math.sqrt(1 - u * u), sp = r * rr(1.6, 5) * (.4 + .6 * R()); this._spark(x, yy, z, c * Math.cos(a) * sp, u * sp, c * Math.sin(a) * sp, rr(.6, 2.8), rr(.02, .05) * (1 + r * .05), rr(18, 60), w); }
    for (let i = 0; i < 110 * L; i++) { const u = rr(0, 1), a = R() * 6.283, c = Math.sqrt(1 - u * u), sp = r * rr(1.1, 3.4), g = rr(.05, .2); this._b(2, x, yy, z, c * Math.cos(a) * sp, u * sp * 1.2, c * Math.sin(a) * sp, rr(2.5, 6), rr(.05, .26) * (1 + r * .03), g, g, g, 9.8, .3, w, 0, .1, 1); }
    for (let i = 0; i < Math.round(11 * L); i++) { const u = rr(.05, .95), a = R() * 6.283, c = Math.sqrt(1 - u * u), fast = i % 3 > 0, sp = fast ? r * rr(3, 4.6) / Math.sqrt(k) : r * rr(1.6, 2.9); this._tracer('fire', x, yy, z, c * Math.cos(a) * sp, u * sp, c * Math.sin(a) * sp, rr(1.4, 3) * k, r * (fast ? rr(.018, .034) : rr(.035, .07))); }
    if (near) { this._ring(x, z, w, r, L, .85); if (y - w < r0 * .8) { const cx = this._cx - x, cz = this._cz - z, q = r0 * .75 / (Math.hypot(cx, cz) + .01); this.waterColumn(x + cx * q, z + cz * q, clamp(r0 * 1.05 * (1.1 - Math.max(0, y - w) / (r0 * .8)), .5, 9), .8); } } // on the near side, clear of the hull
    this._burn(x, y, z, r0, w);
  }
  // Fire then thinning grey smoke at the wound for 20-30 s. Follows the hull when the host supplies anchor().
  _burn(x, y, z, r, w) {
    const at = this.anchor ? this.anchor([x, y, z], r) : null; if (!at && (this.anchor || y - w < 1)) return;
    if (this.burns.length >= 6) this._endBurn(0); const s = clamp(r * .36, .7, 7), fire = this.addEmitter({ kind: 'fire', pos: [x, y, z], size: s, rate: .01 }), smoke = this.addEmitter({ kind: 'smoulder', pos: [x, y, z], size: s * 1.15, rate: .01 }); fire.wound = r; fire.own = true; /* fx/fire/seat.js looks for what is left to burn under it */ this.burns.push({ at, fire, smoke, t: 0, dur: clamp(17 + 1.75 * r, 20, 62), wet: 0 });
  }
  _endBurn(i) { const b = this.burns[i]; b.fire.remove(); b.smoke.remove(); this.burns.splice(i, 1); }
  _stepBurns(dt) {
    for (let i = this.burns.length - 1; i >= 0; i--) {
      const b = this.burns[i], p = b.fire.pos; b.t += dt; if (b.fire.lost) { this._endBurn(i); continue; } if (b.at && !b.fire.feet) b.at(p); if (b.fire.oil && !b.oil) { b.oil = true; b.dur = Math.max(150, b.dur * 3); } const u = b.t / b.dur, w = this.sea(p.x, p.z); if (u >= (b.fire.own ? 1.35 : 1)) { this._endBurn(i); continue; } /* the flames end at 1, the wreck smokes on */
      if (p.y < w + .2) { if (!b.wet) { b.wet = b.t; } if (b.t - b.wet > 2.5 || b.t < .5) { if (b.t >= .5) { this._endBurn(i); continue; } } p.y = w + .3; b.smoke.kind = 'steam'; b.fire.rate = 0; b.smoke.pos.copy(p); b.smoke.rate = 1; continue; } // the sea puts it out
      b.wet = 0; b.smoke.kind = 'smoulder'; const on = clamp((b.t - .6) / .8, 0, 1); b.fire.rate = on * clamp((.98 - u) * 3.2, 0, 1); b.smoke.pos.copy(p); b.smoke.rate = on * (b.fire.feet && u < 1 ? clamp((u - .6) * 3, .06, 1) : 1) * clamp((1.35 - u) * 3, 0, 1);
    }
  }
  // outward racing base surge on the water
  _ring(x, z, w, r, L, a) {
    if (this.waterFx?.surge) { this.waterFx.surge({ pos: [x, w, z], radius: r, strength: a }); return; }
    this._b(5, x, w + .5, z, 0, 0, 0, 1.1 * Math.sqrt(r / 8), r * .4, .85, .92, .95, 0, 1, NOWATER, r * 5, 0, .5 * a);
    const N = Math.round(34 * L), D = this.P; for (let i = 0; i < N; i++) { const t = (i + R()) / N * 6.283, sp = r * rr(1.6, 2.7), o = this._p(SPRAY, x + Math.cos(t) * r * .55, w + r * .08, z + Math.sin(t) * r * .55, Math.cos(t) * sp, rr(.4, 2.2), Math.sin(t) * sp, rr(2.2, 4.4), r * .13, r * rr(.38, .62)); D[o + DRAG] = 1.5; D[o + GRAV] = .5; D[o + ALPHA] = .5 * a; D[o + WATER] = w; D[o + ERODE] = .15; D[o + SOFTK] = .7; }
  }
  waterColumn(x, z, r, a = 1) {
    if (this.waterFx?.eventColumn) { this.waterFx.eventColumn(x, z, r, a); return; }
    const w = this.sea(x, z), L = this._lod(x, w, z), D = this.P, H = r * 5.2, V = Math.sqrt(2 * 9.8 * H) * 1.12, T = 2 * V / 9.8;
    // white dome that bulges first
    for (let i = 0; i < 16 * L; i++) { const t = R() * 6.283, q = Math.sqrt(R()) * r * .8, o = this._p(SPRAY, x + Math.cos(t) * q, w - r * .1, z + Math.sin(t) * q, Math.cos(t) * q * .9, V * rr(.12, .3), Math.sin(t) * q * .9, rr(1.6, 2.8), r * .2, r * rr(.45, .7)); D[o + GRAV] = 9; D[o + DRAG] = .5; D[o + WATER] = w; D[o + ALPHA] = a; D[o + ERODE] = .1; D[o + FADEIN] = .03; }
    // main column: speed distribution fills it from base to crown, spread stays narrow
    const N = Math.round(105 * L + 10); for (let i = 0; i < N; i++) {
      const h = Math.pow((i + R()) / N, .8), t = R() * 6.283, q = Math.sqrt(R()) * r * .42 * (1.1 - h * .5), sp = V * (.16 + .86 * h) * rr(.93, 1.05), la = r * (rr(.02, .2) * (.35 + h * .75) + (h < .4 ? rr(0, .3) * (1 - h * 2.5) : 0));
      const o = this._p(SPRAY, x + Math.cos(t) * q, w - rr(0, .25) * r, z + Math.sin(t) * q, Math.cos(t) * la, sp, Math.sin(t) * la, 2 * sp / 9.8 * rr(.95, 1.25) + 1.2, r * rr(.13, .22), r * rr(.42, .78) * (1.1 - .35 * h));
      D[o + GRAV] = 9.3; D[o + DRAG] = .1; D[o + WINDK] = .25; D[o + WATER] = w; D[o + STRETCH] = .075; D[o + GROW] = .75; D[o + ALPHA] = a * rr(.65, 1); D[o + ERODE] = .3 - .28 * h; D[o + FADEIN] = .01; D[o + TURB] = r * .06; D[o + SOFTK] = .4;
    }
    for (let i = 0; i < Math.round(17 * L); i++) { const t = R() * 6.283, la = r * rr(.25, .95), sp = V * rr(.62, 1.1); this._tracer('water', x + Math.cos(t) * r * .3, w + .2, z + Math.sin(t) * r * .3, Math.cos(t) * la, sp, Math.sin(t) * la, T * .6, r * rr(.05, .1)); }
    for (let i = 0; i < 1300 * L * a; i++) { const t = R() * 6.283, h = Math.pow(R(), .7), la = r * rr(.1, 1.15) * (.4 + h * .7), sp = V * (.3 + .85 * h) * rr(.85, 1.1); this._drop(x + Math.cos(t) * r * .35, w + .1, z + Math.sin(t) * r * .35, Math.cos(t) * la, sp, Math.sin(t) * la, 2 * sp / 9.8 + .5, rr(.012, .042) * (1 + r * .05), w, rr(.5, 1)); }
    this._after(.08, () => this._ring(x, z, w, r * .8, L, a));
    // the falling column hits the sea: second surge and hanging mist
    this._after(T * .72, () => { for (let i = 0; i < 30 * L; i++) { const t = R() * 6.283, q = r * rr(.2, 1), o = this._p(SPRAY, x + Math.cos(t) * q, w + .3, z + Math.sin(t) * q, Math.cos(t) * r * rr(.3, 1), rr(.5, 3), Math.sin(t) * r * rr(.3, 1), rr(3, 5.5), r * .25, r * rr(.6, 1)); D[o + WATER] = w; D[o + DRAG] = 1; D[o + ALPHA] = .55 * a; D[o + ERODE] = .15; D[o + FADEIN] = .12; } });
    for (let i = 0; i < 16 * L; i++) this._after(T * rr(.25, .7), () => { const h = R(), o = this._p(SPRAY, x + rr(-.5, .5) * r, w + H * h * .7, z + rr(-.5, .5) * r, rr(-1, 1), -1, rr(-1, 1), rr(5, 9), r * .5, r * rr(1, 1.5)); D[o + ALPHA] = .2 * a; D[o + GRAV] = .5; D[o + WINDK] = 1; D[o + WATER] = w; D[o + ERODE] = .1; D[o + FADEIN] = .25; });
  }
  /** Water thrown up by something huge (monsters, falling masses): a ragged crown of soft spray, strings of drops, mist that hangs and drifts, foam on the sea. Nothing in it has an edge.
   *  { pos: [x, y, z] at the surface, radius: metres of what breaks it, height: of the spray (default 1.6 x radius), vel: [x, y, z] it moves with, k: 0..1.5 how much }. One call per event, or every .15 s with k .2 while a body ploughs on. */
  surf({ pos, radius = 4, height = 0, vel = null, k = 1 }) {
    const x = pos[0], z = pos[2], w = this.sea(x, z), r = clamp(radius, .5, 40), L = this._lod(x, w, z), D = this.P, H = clamp(height || r * 1.6, 1, 70), V = Math.sqrt(19.6 * H), vx = vel ? vel[0] * .45 : 0, vz = vel ? vel[2] * .45 : 0, ph = R() * 6.28, crown = a => .55 + .45 * (.5 + .5 * Math.sin(a * 3 + ph)) * (.6 + .8 * R()); k = clamp(k, 0, 1.5); const m = Math.sqrt(clamp(r / 6, .5, 3));
    const dress = (o, a, er, sk) => { D[o + ALPHA] = a; D[o + ERODE] = er; D[o + SOFTK] = sk; D[o + WATER] = w; };
    for (let i = 0, n = Math.round(90 * L * k * m); i < n; i++) { const a = R() * 6.283, c = Math.cos(a), s = Math.sin(a), q = r * rr(.65, 1.1), up = V * crown(a) * Math.sqrt(rr(.12, 1)), out = r * rr(.1, .55); const o = this._p(SPRAY, x + c * q, w - r * .05, z + s * q, c * out + vx, up, s * out + vz, up / 9.8 * rr(1.9, 2.4) + 1.2, r * rr(.13, .24), r * rr(.36, .74)); dress(o, rr(.38, .72), rr(.12, .3), .9); D[o + GRAV] = 9; D[o + DRAG] = .22; D[o + WINDK] = .3; D[o + STRETCH] = .075; D[o + GROW] = .7; D[o + TURB] = r * .08; D[o + FADEIN] = .05; }
    for (let i = 0, n = Math.round(20 * L * k * m); i < n; i++) { const a = R() * 6.283, q = r * Math.sqrt(R()) * 1.3; this._after(rr(.1, .9) * V / 9.8, () => { const o = this._p(SPRAY, x + Math.cos(a) * q + vx, w + H * rr(.05, .6), z + Math.sin(a) * q + vz, rr(-1, 1) + vx * .5, rr(-1.2, .6), rr(-1, 1) + vz * .5, rr(4, 8), r * .35, r * rr(.8, 1.4)); dress(o, rr(.07, .16), .22, 1.4); D[o + GRAV] = .6; D[o + WINDK] = 1; D[o + DRAG] = .8; D[o + FADEIN] = .3; D[o + TURB] = r * .15; }); }
    for (let i = 0, n = Math.min(1300, 620 * L * k * m); i < n; i++) { const a = R() * 6.283, up = V * crown(a) * rr(.5, 1.12), out = r * rr(.1, .9); this._drop(x + Math.cos(a) * r * .9, w + .1, z + Math.sin(a) * r * .9, Math.cos(a) * out + vx, up, Math.sin(a) * out + vz, up / 4.9 + .4, rr(.014, .05) * (1 + r * .05), w, rr(.4, .9)); }
    const F = this.waterFx; if (F?.foam) for (let i = 0; i < 4; i++) { const a = R() * 6.283, q = r * rr(.3, 1.2); F.foam(x + Math.cos(a) * q + vx * .5, z + Math.sin(a) * q + vz * .5, r * rr(.5, .9), .3 * k); } if (k > .6) this._ring(x, z, w, r * .9, L, .5 * k);
  }
  _bubbleCloud(x, y, z, r, L) { for (let i = 0; i < 260 * L; i++) { const t = R() * 6.283, u = rr(-1, 1), c = Math.sqrt(1 - u * u), q = r * R(); this._b(3, x + c * Math.cos(t) * q, y + u * q, z + c * Math.sin(t) * q, c * Math.cos(t) * r * .5, u * r * .5 + 2, c * Math.sin(t) * r * .5, rr(2, 6), rr(.03, .2), .8, .95, 1, -1.6, 1, this.sea(x, z) - .1, 0, 0, .8); } }

  impact(x, y, z, s, n, dull) { // dull: stone, brick, wood ... no sparks, no glow
    const w = this.sea(x, z), nx = n ? n[0] : rr(-1, 1), ny = n ? n[1] : .5, nz = n ? n[2] : rr(-1, 1), L = this._lod(x, y, z), D = this.P;
    if (y > w - .5) {
      if (!dull) for (let i = 0; i < 46 * s * L; i++) { const v = rr(3, 15) * Math.sqrt(s); this._spark(x, y, z, (nx + rr(-.9, .9)) * v, (ny + rr(-.4, 1)) * v, (nz + rr(-.9, .9)) * v, rr(.25, 1.1), rr(.008, .022), rr(14, 45), w); }
      if (!dull) this._glow(x + nx * .2, y + ny * .2, z + nz * .2, .09, .4 * s, 2 * s, 55, 32, 12);
      for (let i = 0; i < 12 * s * L; i++) { const g = rr(.05, .3), v = rr(2, 8); this._b(2, x, y, z, (nx + rr(-.7, .7)) * v, (ny + rr(0, 1)) * v, (nz + rr(-.7, .7)) * v, rr(1.5, 3.5), rr(.03, .14), g, g * .9, g * .8, 9.8, .3, w, 0, .1, 1); }
      for (let i = 0; i < 5 * s * L + 1; i++) { const o = this._p(SMOKE, x, y, z, nx * rr(1, 4) + rr(-1, 1), ny * 2 + rr(0, 1.5), nz * rr(1, 4) + rr(-1, 1), rr(1.2, 2.6), .25 * s, rr(.8, 1.8) * s), g = rr(.2, .32); D[o + AR] = g; D[o + AG] = g * .95; D[o + AB] = g * .88; D[o + ALPHA] = .45; D[o + DRAG] = 2; D[o + ERODE] = .1; }
    }
    if (Math.abs(y - w) < 3 && !(this.ground?.(x, z) > w + .5)) this.spray([x, w + .2, z], [nx, 1, nz], s * 1.4);
  }
  breakUp(x, y, z, s) {
    const w = this.sea(x, z), L = this._lod(x, y, z), D = this.P;
    for (let i = 0; i < 9; i++) this._after(rr(0, 1.3), () => { const a = x + rr(-3, 3) * s, b = y + rr(-4, 9) * s, c = z + rr(-9, 9) * s; if (b > w) this.impact(a, b, c, rr(.4, 1.1) * s, [rr(-1, 1), .6, rr(-1, 1)]); });
    for (let i = 0; i < 20 * L; i++) { const o = this._p(SMOKE, x + rr(-3, 3) * s, Math.max(w + 1, y + rr(-3, 8) * s), z + rr(-10, 10) * s, rr(-3, 3), rr(.5, 4), rr(-3, 3), rr(4, 8), 1.2 * s, rr(4, 7.5) * s), g = rr(.16, .3); D[o + AR] = g; D[o + AG] = g * .94; D[o + AB] = g * .86; D[o + ALPHA] = .6; D[o + WATER] = w; D[o + DRAG] = .9; D[o + BUOY] = .3; D[o + ERODE] = .15; }
    for (let i = 0; i < 6; i++) this._after(rr(0, .8), () => this.splash(x + rr(-5, 5) * s, z + rr(-10, 10) * s, 1.2 * s));
  }
  breach(x, y, z, s, n) {
    const w = this.sea(x, z), v = n || [0, 0, 0]; if (y > w + .5) return; this.spray([x, w + .1, z], [v[0], 1.2, v[2]], s * 3); this.splash(x + v[0], z + v[2], s * 1.6);
    for (let i = 0; i < 24 * s; i++) this._b(3, x, y, z, rr(-1, 1), rr(0, 1.5), rr(-1, 1), rr(2, 5), rr(.03, .12), .8, .95, 1, -1.4, 1, w - .1, 0, 0, .7);
  }
  splash(x, z, s) {
    if (this.ground?.(x, z) > this.sea(x, z) + .5) return; // rubble in a street falls past the level of the sea below it: nothing may splash up through the pavement
    if (this.waterFx?.eventSplash) { this.waterFx.eventSplash(x, z, s); return; }
    const w = this.sea(x, z), L = this._lod(x, w, z), D = this.P, V = 5.6 * Math.sqrt(s), N = Math.round(20 * s * L + 6);
    for (let i = 0; i < N; i++) { const t = (i + R()) / N * 6.283, la = V * rr(.12, .5), o = this._p(SPRAY, x + Math.cos(t) * .35 * s, w, z + Math.sin(t) * .35 * s, Math.cos(t) * la, V * rr(.3, 1.15), Math.sin(t) * la, 2 * V / 9.8 * rr(.7, 1.1) + .2, .1 * s, rr(.35, .8) * s); D[o + GRAV] = 9.3; D[o + DRAG] = .3; D[o + WATER] = w; D[o + STRETCH] = .13; D[o + ALPHA] = rr(.45, .9); D[o + ERODE] = 0; D[o + FADEIN] = .03; }
    for (let i = 0; i < 6 * s * L + 1; i++) { const t = R() * 6.283, o = this._p(SPRAY, x, w + .1, z, Math.cos(t) * V * .5, .4, Math.sin(t) * V * .5, rr(1.2, 2.4), .4 * s, rr(1, 1.9) * s); D[o + DRAG] = 2; D[o + WATER] = w; D[o + ALPHA] = .45; D[o + ERODE] = .1; }
    for (let i = 0; i < 150 * s * L; i++) { const t = R() * 6.283, la = V * rr(.1, .7), vy = V * rr(.4, 1.35); this._drop(x + Math.cos(t) * .3 * s, w + .05, z + Math.sin(t) * .3 * s, Math.cos(t) * la, vy, Math.sin(t) * la, 2 * vy / 9.8 + .2, rr(.007, .026) * (1 + s * .2), w, rr(.6, 1)); }
    this._b(6, x, w + .12, z, 0, 0, 0, 2.2, .3 * s, .8, .9, .92, 0, 1, NOWATER, 4 * s, 0, .28);
  }
  // trapped air breaking out of a sinking hull: a boiling white dome
  airburst(x, y, z, s) {
    const hot = this.burning; if (hot && Math.hypot(x - hot.x, z - hot.z) < hot.R) return;
    const w = this.sea(x, z), L = this._lod(x, w, z), D = this.P;
    if (this.waterFx?.eventAirburst) this.waterFx.eventAirburst(x, z, s); else for (let i = 0; i < 18 * s * L + 4; i++) this._after(R() * 1.2, () => { const t = R() * 6.283, q = Math.sqrt(R()) * 3.2 * s, o = this._p(SPRAY, x + Math.cos(t) * q, w, z + Math.sin(t) * q, Math.cos(t) * 1.6, rr(2, 7.5) * Math.sqrt(s), Math.sin(t) * 1.6, rr(1.2, 2.3), .6 * s, rr(1.6, 2.9) * s); D[o + GRAV] = 8; D[o + WATER] = w; D[o + ALPHA] = .75; D[o + ERODE] = .1; D[o + STRETCH] = .03; for (let j = 0; j < 6; j++) this._drop(x + Math.cos(t) * q, w + .1, z + Math.sin(t) * q, rr(-2, 2), rr(3, 9) * Math.sqrt(s), rr(-2, 2), 2, rr(.02, .06), w); });
    for (let i = 0; i < 50 * s * L; i++) this._b(3, x + rr(-3, 3) * s, Math.min(y, w - 1) + rr(-3, 0), z + rr(-3, 3) * s, 0, rr(1, 3), 0, rr(2, 5), rr(.05, .3), .8, .95, 1, -2, 1, w - .1, 0, 0, .8);
  }
  // Thrown sheet of water: call once for a slam, or every frame with a small amount (fractions are handled statistically).
  spray(pos, dir, amount, vel = null) { // vel: optional velocity [x,y,z] of the source to inherit
    if (this.waterFx?.spray) { this.waterFx.spray(pos, dir, amount, vel); return; }
    const x = pos.x ?? pos[0], y = pos.y ?? pos[1], z = pos.z ?? pos[2], a = dir.x ?? dir[0], b = dir.y ?? dir[1], c = dir.z ?? dir[2], m = Math.hypot(a, b, c) || 1, L = this._lod(x, y, z), D = this.P;
    const sz = clamp(Math.sqrt(amount), .85, 3), w = this.sea(x, z), n1 = Math.floor(5 * amount * L + R()), n2 = Math.floor(46 * amount * L + R()), sp = 6 * sz, ix = vel ? vel.x ?? vel[0] : 0, iz = vel ? vel.z ?? vel[2] : 0;
    for (let i = 0; i < n1; i++) { const v = sp * rr(.3, 1.45), o = this._p(SPRAY, x + rr(-.3, .3) * sz, y, z + rr(-.3, .3) * sz, ix + a / m * v + rr(-1.6, 1.6) * sz, b / m * v + rr(-.5, 1.6) * sz, iz + c / m * v + rr(-1.6, 1.6) * sz, rr(.6, 1.35) * Math.sqrt(sz), .1 * sz, rr(.55, 1.2) * sz); D[o + GRAV] = 7; D[o + DRAG] = .9; D[o + WATER] = w; D[o + STRETCH] = .11; D[o + ALPHA] = rr(.3, .75); D[o + ERODE] = 0; D[o + FADEIN] = .04; }
    for (let i = 0; i < n2; i++) { const v = sp * rr(.5, 1.45); this._drop(x + rr(-.3, .3) * sz, y, z + rr(-.3, .3) * sz, ix + a / m * v + rr(-1.6, 1.6) * sz, b / m * v + rr(-.5, 1.6) * sz, iz + c / m * v + rr(-1.6, 1.6) * sz, rr(.6, 1.8), rr(.005, .018) * sz, w, rr(.5, 1)); }
  }

  // Planing-hull side sheets. Call once per frame: m = body.matrix, vel = body.vel, half = half beam at the chine.
  boatSpray(m, vel, dt, half = 1.5, x0 = .6, x1 = 2.2) {
    if (this.waterFx) return; // hulls throw their own water there
    const sp = Math.hypot(vel[0], vel[2]); if (sp < 6 || !(dt > 0)) return; const am = Math.min(1.6, (sp - 5) / 11) * dt * 22, dx = vel[0] / sp, dz = vel[2] / sp, P = this._bp || (this._bp = [0, 0, 0]), Q = this._bq || (this._bq = [0, 0, 0]), V = this._bv || (this._bv = [0, 0, 0]); V[0] = vel[0] * .55; V[2] = vel[2] * .55;
    for (let k = -1; k < 2; k += 2) { const X = rr(x0, x1); for (let i = 0; i < 3; i++) P[i] = m[i] * X + m[4 + i] * .4 + m[8 + i] * k * half + m[12 + i]; const h = this.sea(P[0], P[2]); if (m[1] * X + m[5] * .05 + m[13] > h + .35) continue; P[1] = h + .05; Q[0] = dx * .15 - dz * k; Q[1] = .42; Q[2] = dz * .15 + dx * k; this.spray(P, Q, am, V); }
  }

  // ---- continuous emitters ---------------------------------------------------------------------------------------------
  addEmitter({ kind = 'funnelSmoke', pos = [0, 0, 0], dir = [0, 1, 0], rate = 1, size = 1 } = {}) {
    const v = p => p.isVector3 ? p.clone() : new THREE.Vector3(...p), self = this;
    const e = { kind, pos: v(pos), dir: v(dir), rate, size, acc: 0, acc2: 0, t: R() * 100, light: -1, _l: null, remove() { const i = self.emitters.indexOf(e); if (i >= 0) self.emitters.splice(i, 1); } };
    this.emitters.push(e); return e;
  }
  _emit(e, dt) {
    if (e.rate <= 0) return; const p = e.pos, d = e.dir, s = e.size, L = this._lod(p.x, p.y, p.z), D = this.P, m = Math.hypot(d.x, d.y, d.z) || 1, dx = d.x / m, dy = d.y / m, dz = d.z / m; e.t += dt;
    const f = (hz) => { e.acc += hz * e.rate * L * dt; const n = Math.floor(e.acc); e.acc -= n; return n; }, f2 = (hz) => { e.acc2 += hz * e.rate * L * dt; const n = Math.floor(e.acc2); e.acc2 -= n; return n; };
    const big = L < 1 ? 1 / Math.sqrt(L) * .85 : 1; let n;
    switch (e.kind) {
      case 'funnelSmoke': n = f(13); while (n--) { const v = rr(3, 4.6), o = this._p(SMOKE, p.x + rr(-.35, .35) * s, p.y + rr(0, .5), p.z + rr(-.35, .35) * s, dx * v, dy * v, dz * v, rr(6, 10), s * .55, s * rr(3.4, 5.6) * big), g = rr(.13, .2); D[o + AR] = g * 1.05; D[o + AG] = g; D[o + AB] = g * .94; D[o + BUOY] = .9; D[o + DRAG] = .5; D[o + WINDK] = .95; D[o + TURB] = .8; D[o + ALPHA] = clamp(.28 + e.rate * .32, 0, .7); D[o + ERODE] = .04; D[o + GROW] = .7; D[o + FADEIN] = .02; D[o + F0] = 4 + R() * 4; } break;
      case 'smoulder': n = f(9); while (n--) { const o = this._p(SMOKE, p.x + rr(-.5, .5) * s, p.y + rr(0, .5) * s, p.z + rr(-.5, .5) * s, rr(-.3, .3) * s, s * rr(.9, 1.6), rr(-.3, .3) * s, rr(5, 9), s * .5, s * rr(2, 3.4) * big), g = rr(.24, .36); D[o + AR] = g * 1.03; D[o + AG] = g; D[o + AB] = g * .97; D[o + BUOY] = 1.5; D[o + DRAG] = .45; D[o + TURB] = s * .35; D[o + ALPHA] = .5; D[o + ERODE] = .08; D[o + FADEIN] = .1; } break;
      case 'steam': n = f(11); while (n--) { const v = rr(5, 9) * Math.sqrt(s), o = this._p(SMOKE, p.x, p.y, p.z, dx * v + rr(-.5, .5), dy * v, dz * v + rr(-.5, .5), rr(2, 4), s * .22, s * rr(1.3, 2.4) * big); D[o + AR] = D[o + AG] = D[o + AB] = .88; D[o + ALPHA] = .5; D[o + DRAG] = 1.3; D[o + BUOY] = 1; D[o + ERODE] = .05; D[o + GROW] = .65; } break;
      case 'fire':
        // the tongues are drawn by the elements system (substances.js: cards of flameBook.js); here the ball of hot gas inside them, sparks and the smoke.
        // optional: at(o) puts the birth place of a puff somewhere on a burning area
        n = f(e.sheet !== undefined || e.own ? 0 : 22); while (n--) { const t = R() * 6.283, q = Math.sqrt(R()) * s * .5, o = this._p(SMOKE, p.x + Math.cos(t) * q, p.y + rr(.1, .7) * s, p.z + Math.sin(t) * q, rr(-.3, .3) * s, s * rr(1.4, 2.4), rr(-.3, .3) * s, rr(.6, 1.2) * Math.sqrt(s), s * rr(.4, .6), s * rr(.7, 1.1)); D[o + TEMP] = rr(.62, .85); D[o + COOL] = .7 / Math.sqrt(s); D[o + BUOY] = 3.8 * s; D[o + DRAG] = 1.1; D[o + STRETCH] = .1 / Math.sqrt(s); D[o + ALPHA] = .34; D[o + ERODE] = .15; D[o + AR] = D[o + AG] = D[o + AB] = .05; D[o + TURB] = 1.3 * s; D[o + FADEIN] = .3; D[o + WINDK] = .35; D[o + F0] = 2 + R() * 5; }
        n = f2(7.5); while (n--) { const c = this._sp ||= { x: 0, y: 0, z: 0 }; if (e.at) { e.at(c); c.x += rr(-1.5, 1.5); c.z += rr(-1.5, 1.5); } else { c.x = p.x + rr(-.45, .45) * s; c.y = p.y; c.z = p.z + rr(-.45, .45) * s; } const z = rr(.75, 1.25), o = this._p(SMOKE, c.x, c.y + (e.top > 1 ? e.top * rr(.85, 1.5) : s * (e.sheet !== undefined ? rr(1.7, 3) : rr(.6, 2))), c.z, rr(-.2, .2) * s, s * rr(1.3, 2.2) + 1.2, rr(-.2, .2) * s, rr(6.5, 10), s * .8 * z, s * rr(2.1, 3.1) * z * big), g = rr(.028, .062); // black and thick where it leaves the flames, then it opens, pales and goes with the wind
          D[o + AR] = g * 1.06; D[o + AG] = g; D[o + AB] = g * .95; D[o + TEMP] = e.sheet === undefined && !e.own && R() < .35 ? .5 : 0; D[o + COOL] = 1.3; D[o + BUOY] = 1.7 + .25 * s; D[o + DRAG] = .42; D[o + TURB] = s * .55; D[o + ALPHA] = .80; D[o + ERODE] = .04; D[o + FADEIN] = .07; D[o + GROW] = .62; D[o + SOFTK] = .8; if (s > 1) D[o + ASP] = -(3 + 4 * s); if (R() < .85) { const T = rr(.8, 5.5), W = env.wind * .75, X1 = c.x + Math.cos(env.windDir) * W * T, Z1 = c.z + Math.sin(env.windDir) * W * T, u = this._p(SMOKE, X1 + rr(-.6, .6) * s, c.y + s * rr(2, 3) + T * 2.3, Z1 + rr(-.6, .6) * s, Math.cos(env.windDir) * W, rr(1, 1.8), Math.sin(env.windDir) * W, rr(8, 14), s * 1.6 * z, s * rr(2.8, 3.7) * z * big), q = .06 + .022 * T + rr(0, .03); D[u + AR] = q * 1.03; D[u + AG] = q; D[u + AB] = q * .98; D[u + BUOY] = .8; D[u + DRAG] = .4; D[u + TURB] = s * .7; D[u + ALPHA] = .56 - .04 * T; D[u + ERODE] = .02; D[u + FADEIN] = .14; D[u + SOFTK] = 1; } /* the grey, thin veil further down the wind that ties the puffs together */ if (R() < .8) this._spark(c.x, c.y + s, c.z, rr(-1, 1) * s, rr(2, 5) * s, rr(-1, 1) * s, rr(.8, 2), .004 + .006 * Math.min(s, 2.5), 16); }
        if (e.rate > .2) { let b = -1; for (let i = 0; i < MAX_LIGHTS; i++) { const l = this._lt[i]; if (l.steady === e) { b = i; break; } if (b < 0 && l.age >= l.life) b = i; } if (b >= 0) { const l = this._lt[b]; l.steady = e; l.quiet = false; l.x = p.x; l.y = p.y + s; l.z = p.z; l.r = 1; l.g = .37; l.b = .08; l.life = .25; l.age = 0; l.I = 50 * (.35 + .65 * Math.min(1, (env.u.uNight?.value ?? 1) * 1.4)) * s * s * e.rate * (.78 + .16 * Math.sin(e.t * 13.1) + .1 * Math.sin(e.t * 31.7)); } }
        break;
      case 'blaze': { // the smoke of a fire on land (fx/fire/fire.js draws the flames): born hot and black over the flames, rolls up, opens, pales and goes with the wind for hundreds of metres. size: metres of the column at its foot; soot 0 pale .. 1 black
        const c = this._sp ||= { x: 0, y: 0, z: 0 }, k = e.soot ?? .7, W = env.wind, nt = env.u.uNight?.value ?? 0, up = 2.4 + 1.5 * Math.sqrt(s); n = f(9.5 + 8 / Math.sqrt(s + .3));
        while (n--) { e.at(c); const z = rr(.7, 1.35), old = R() < .20, life = old ? rr(18, 32) : rr(7, 14), o = this._p(SMOKE, c.x + rr(-.4, .4) * s, c.y + s * rr(.6, 1.7), c.z + rr(-.4, .4) * s, rr(-.25, .25) * s, up * rr(.8, 1.3), rr(-.25, .25) * s, life, s * .85 * z, s * z * (old ? rr(5, 7.5) : rr(2.8, 4.2)) * (1 + .03 * W) * big), g = rr(.13, .20) * (1 - k) * (1 - .88 * nt) + rr(.03, .06) * k * (1 + 1.5 * nt); D[o + AR] = g * (1.05 + .25 * nt); D[o + AG] = g; D[o + AB] = g * (.95 - .12 * nt); D[o + TEMP] = 0; D[o + COOL] = 1.3; D[o + BUOY] = 2.1 + .35 * s; D[o + DRAG] = .34; D[o + WINDK] = .9; D[o + TURB] = s * .6 + .3; D[o + ALPHA] = old ? .40 : .62; D[o + ERODE] = .10; D[o + FADEIN] = .06; D[o + GROW] = old ? .8 : .66; D[o + SOFTK] = .9; if (s > 1) D[o + ASP] = -(3 + 4 * s); }
        n = f2(2.5 + 5 * Math.min(1, s * .3)); while (n--) { e.at(c); this._spark(c.x + rr(-.5, .5) * s, c.y + rr(0, 1.5) * s, c.z + rr(-.5, .5) * s, rr(-1, 1) * (1 + s * .4) + W * .2 * Math.cos(env.windDir), rr(2, 5) * Math.sqrt(s + .4), rr(-1, 1) * (1 + s * .4) + W * .2 * Math.sin(env.windDir), rr(1.2, 3.4), rr(.008, .02) * (1 + Math.min(s, 3) * .25), 26); }
        let b = -1; for (let i = 0; i < MAX_LIGHTS; i++) { const l = this._lt[i]; if (l.steady === e) { b = i; break; } if (b < 0 && l.age >= l.life) b = i; } if (b >= 0) { const l = this._lt[b]; l.steady = e; l.quiet = true; l.x = p.x; l.y = p.y + s * .8; l.z = p.z; l.r = 1; l.g = .37; l.b = .08; l.life = .25; l.age = 0; l.I = (e.dim ?? 1) * (.2 + .8 * k * k) * Math.min(9000, 150 * s * s * e.rate * (.85 + .1 * Math.sin(e.t * 11.3) + .08 * Math.sin(e.t * 27.1))); } break; }
      case 'bubbles': n = f(42); while (n--) this._b(3, p.x + rr(-1, 1) * s, p.y + rr(-.5, .5) * s, p.z + rr(-1, 1) * s, dx + rr(-.5, .5), dy + 1, dz + rr(-.5, .5), rr(3, 7), rr(.02, .12) * Math.sqrt(s), .8, .95, 1, -1.5, 1, this.sea(p.x, p.z) - .05, 0, 0, .75);
        n = f2(6); while (n--) { const w = this.sea(p.x, p.z); if (w - p.y > 25) break; const t = R() * 6.283, q = Math.sqrt(R()) * s * 1.5, o = this._p(SPRAY, p.x + Math.cos(t) * q, w, p.z + Math.sin(t) * q, rr(-.6, .6), rr(1, 2.6), rr(-.6, .6), rr(.8, 1.5), .3 * s, rr(.7, 1.2) * s); D[o + GRAV] = 6; D[o + WATER] = w; D[o + ALPHA] = .6; D[o + ERODE] = .1; } break;
      case 'spray': { const w = this.sea(p.x, p.z), v = 4.6 * Math.sqrt(s) * Math.min(m, 2); n = f(24); while (n--) { const o = this._p(SPRAY, p.x + rr(-.3, .3) * s, p.y, p.z + rr(-.3, .3) * s, dx * v + rr(-.8, .8) * s, dy * v + rr(0, 1), dz * v + rr(-.8, .8) * s, rr(.7, 1.5), .13 * s, rr(.5, 1.15) * s * big); D[o + GRAV] = 5; D[o + DRAG] = 1; D[o + WATER] = w; D[o + ALPHA] = rr(.3, .7); D[o + ERODE] = 0; D[o + STRETCH] = .1; }
        n = f2(130); while (n--) this._drop(p.x + rr(-.4, .4) * s, p.y, p.z + rr(-.4, .4) * s, dx * v * rr(.6, 1.5) + rr(-1, 1), dy * v * rr(.6, 1.5) + rr(0, 1.5), dz * v * rr(.6, 1.5) + rr(-1, 1), rr(.6, 1.5), rr(.005, .017) * Math.sqrt(s), w, rr(.5, 1)); break; }
      case 'leak': { const w = this.sea(p.x, p.z), v = 5.5 * Math.min(m, 2.5); n = f(190); while (n--) this._drop(p.x + rr(-.12, .12) * s, p.y + rr(-.12, .12) * s, p.z + rr(-.12, .12) * s, dx * v * rr(.9, 1.08) + rr(-.3, .3), dy * v + rr(-.3, .3), dz * v * rr(.9, 1.08) + rr(-.3, .3), 3, rr(.008, .026) * Math.sqrt(s), w, .75);
        n = f2(30); while (n--) { const h = Math.max(p.y - w, 0), o = this._p(SPRAY, p.x, p.y, p.z, dx * v, dy * v, dz * v, Math.sqrt(2 * h / 9.8) + .5, .12 * s, rr(.28, .55) * s * (1 + h * .06)); D[o + GRAV] = 9.4; D[o + DRAG] = .15; D[o + WINDK] = .1; D[o + STRETCH] = .16; D[o + ALPHA] = rr(.4, .8); D[o + WATER] = w; D[o + ERODE] = 0; D[o + FADEIN] = .02; } break; }
    }
  }

  // ---- frame -------------------------------------------------------------------------------------------------------------
  update(dt, camera) {
    const t0 = performance.now(); this.afterSea?.(); /* runs after ocean.follow(): the sea tiles of this frame are known */ dt = clamp(dt || 0, 0, .1); this.now += dt; this._frame++;
    if (this.now > 7200 && this.now > this._bLast && !this.tasks.length) this.now = 0, this._bLast = 0, this._bMax = 0, this._bh = 0; // keep shader time small
    if (camera) { camera.updateMatrixWorld(); this._cw.setFromMatrixPosition(camera.matrixWorld); this._cx = this._cw.x; this._cy = this._cw.y; this._cz = this._cw.z; camera.getWorldDirection(this.u.uCamFwd.value); }
    const wx = this._wx = Math.cos(env.windDir) * env.wind, wz = this._wz = Math.sin(env.windDir) * env.wind; this.u.uNow.value = this.now; this.u.uCamDry.value = camera && camera.position.y > this.sea(camera.position.x, camera.position.z) + .3 ? 1 : 0; { const a = env.u.uSkyAmbient.value, c = env.u.uSunColor.value, k = Math.max(env.u.uSunDir.value.y, 0) * .05; this.uBounce.value.setRGB(a.r * .12 + c.r * k * .35, a.g * .28 + c.g * k, a.b * .22 + c.b * k); } this.u.uWindV.value.set(wx, 0, wz);
    if (dt > 0) {
      for (let i = 0; i < this.tasks.length;) { const k = this.tasks[i]; if (k.t <= this.now) { this.tasks[i] = this.tasks[this.tasks.length - 1]; this.tasks.pop(); k.fn(); } else i++; }
      for (let i = 0; i < this.emitters.length; i++) this._emit(this.emitters[i], dt);
      this._stepBurns(dt); this._stepTracers(dt); this._stepPuffs(dt); this._rainStep(dt);
    }
    this._updateLights(dt); this._write(camera);
    // small bits: upload just the freshly written span
    const h = this._bh, f = this._bFrom; if (h !== f || this._bCount) { if (this._bCount) { this.bb.clearUpdateRanges(); if (this._bCount >= MAXB || h <= f) { this.bb.addUpdateRange(f * 20, (MAXB - f) * 20); if (this._bCount >= MAXB) { this.bb.clearUpdateRanges(); } else if (h) this.bb.addUpdateRange(0, h * 20); } else this.bb.addUpdateRange(f * 20, (h - f) * 20); this.bb.needsUpdate = true; } this._bFrom = h; this._bCount = 0; }
    this.gb.instanceCount = this.now < this._bLast ? this._bMax : 0; this._meshes[1].visible = this.gb.instanceCount > 0 || (this._w1 = (this._w1 | 0) + 1) < 5;
    if (this.gb.instanceCount === 0) { this._bMax = 0; this._bh = this._bFrom = 0; }
    this.stats.puffs = this.n; this.stats.bits = this.gb.instanceCount; this.stats.cpuMs += (performance.now() - t0 - this.stats.cpuMs) * .1;
  }
  _stepTracers(dt) {
    const T = this.tracers, D = this.P; for (let i = 0; i < T.length;) {
      const t = T[i]; t.age += dt; const d = Math.exp(-.22 * dt); t.vx *= d; t.vz *= d; t.vy = t.vy * d - 9.8 * dt; const sp = Math.hypot(t.vx, t.vy, t.vz); t.acc += sp * dt; const step = t.size * (t.kind === 'fire' ? 1.5 : 2.4), k = 1 - t.age / t.life;
      let c = 0; while (t.acc > step && c++ < 8) { t.acc -= step; const b = t.acc / Math.max(sp, .1), X0 = t.x + t.vx * (dt - b), Y0 = t.y + t.vy * (dt - b), Z0 = t.z + t.vz * (dt - b);
        if (t.kind === 'fire') { const o = this._p(SMOKE, X0, Y0, Z0, t.vx * .12, t.vy * .12 + .4, t.vz * .12, rr(1.8, 3.6) * (.5 + k), t.size * (.7 + .8 * k), t.size * rr(2.6, 4.4) * (.4 + k)), g = rr(.17, .28); D[o + ASP] = -t.size * 5; D[o + AR] = g; D[o + AG] = g * .97; D[o + AB] = g * .9; D[o + TEMP] = .55 + .5 * k; D[o + COOL] = 2.6; D[o + DRAG] = 2.2; D[o + BUOY] = .8; D[o + ALPHA] = .7; D[o + ERODE] = .15; D[o + FADEIN] = .01; }
        else { const o = this._p(SPRAY, X0, Y0, Z0, t.vx * .55, t.vy * .62, t.vz * .55, rr(1.6, 3), t.size * 1.3, t.size * rr(3, 6)); D[o + GRAV] = 7.5; D[o + DRAG] = .35; D[o + STRETCH] = .05; D[o + ALPHA] = .75 * (.35 + k); D[o + ERODE] = .1; D[o + WATER] = this.sea(X0, Z0); D[o + FADEIN] = .02; } }
      t.x += t.vx * dt; t.y += t.vy * dt; t.z += t.vz * dt; const w = this.sea(t.x, t.z);
      if (t.age > t.life || t.y < w) { if (t.y < w && t.kind === 'fire') this.splash(t.x, t.z, clamp(t.size * 1.6, .2, 1.4)); T[i] = T[T.length - 1]; T.pop(); } else i++;
    }
  }
  _stepPuffs(dt) {
    const D = this.P, wx = this._wx, wz = this._wz, tm = this.now * .7, press = this._press; let n = this.n; DK.fill(NaN);
    for (let i = 0; i < n;) {
      const o = i * S; D[o + AGE] += dt * press; const life = D[o + LIFE], t = D[o + AGE] / life;
      if (t >= 1) { n--; if (i !== n) for (let e = 0, q = n * S; e < S; e++) D[o + e] = D[q + e]; continue; }
      const dg = D[o + DRAG], de = dg * 97 & 63; if (DK[de] !== dg) { DK[de] = dg; DE[de] = Math.exp(-dg * dt); } const k = DE[de], wk = D[o + WINDK] * (1 - k), T = D[o + TEMP]; let vx = D[o + VX] * k + wx * wk, vz = D[o + VZ] * k + wz * wk, vy = D[o + VY] * k + (D[o + BUOY] * (T > 0 ? .35 + T : .35 * (1 - t)) - D[o + GRAV]) * dt;
      const s = D[o + SIZE], q = 1.1 / (s + 1.5), tb = D[o + TURB] * dt * 2.2, sd = D[o + SEED] * .5, x = D[o], y = D[o + 1], z = D[o + 2];
      vx += (wave(y * q + tm + sd) + wave(z * q * 1.7 - tm + QT)) * tb; vy += (wave(z * q + tm * 1.2) + wave(x * q * 1.6 + sd + QT)) * tb * .8; vz += (wave(x * q - tm + sd) + wave(y * q * 1.8 + tm + QT)) * tb;
      D[o + VX] = vx; D[o + VY] = vy; D[o + VZ] = vz; D[o] = x + vx * dt; D[o + 1] = y + vy * dt; D[o + 2] = z + vz * dt;
      D[o + SIZE] = D[o + S0] + (D[o + S1] - D[o + S0]) * (D[o + GROW] === .5 ? Math.sqrt(t) : Math.pow(t, D[o + GROW])); D[o + ROT] += D[o + ROTV] * dt * (1.3 - t); if (T > 0) D[o + TEMP] = T * Math.exp(-dt * (D[o + COOL] + (D[o + ASP] < 0 && t > .1 ? 48 * (t - .1) / life : 0))); // the fire of an explosion is burnt out well before its smoke thins
      const w = D[o + WATER]; if (w > NOWATER && vy < 0 && D[o + 1] < w - s * .55) { D[o + AGE] = Math.max(D[o + AGE], life * .8); D[o + VY] *= .8; }
      i++;
    }
    this.n = n;
  }
  /** A gust (vx, vz, m/s) over a circle: what hangs there is carried off, drawn out and gone within s seconds. */
  gust(x, z, r, vx, vz, s) { const D = this.P, r2 = r * r; for (let i = 0; i < this.n; i++) { const o = i * S, dx = D[o] - x, dz = D[o + 2] - z; if (dx * dx + dz * dz > r2) continue; const k = .3 + .7 * Math.random(); D[o + VX] += vx * k; D[o + VZ] += vz * k; D[o + VY] += 4 * (Math.random() - .3); D[o + S1] *= 1.3; const L = D[o + LIFE], a = D[o + AGE], e = s * (.5 + .8 * Math.random()); if (L - a > e) { const t = a / L; D[o + LIFE] = e / (1 - t); D[o + AGE] = t * D[o + LIFE]; } } }
  /** Smoke for which inside(x, y, z) holds is gone within s seconds; it keeps its looks and only gets older faster. */
  hasten(inside, s) { const D = this.P; for (let i = 0; i < this.n; i++) { const o = i * S, L = D[o + LIFE], a = D[o + AGE]; if (L - a <= s || !inside(D[o], D[o + 1], D[o + 2])) continue; const t = a / L; D[o + LIFE] = s / (1 - t); D[o + AGE] = t * D[o + LIFE]; } }
  _rainStep(dt) {
    const st = Math.max(clamp((env.storm - .25) / .65, 0, 1), env.ash?.wet || 0), under = this._cy < this.sea(this._cx, this._cz) - .1; this.rain.visible = st > .01 && !under; this.veil.visible = st > .45 && !under; this.u.uRain.value = st; { const w = this.gr.attributes.r0.array; let a = 0, b = RAIN; while (a < b) { const m = (a + b) >> 1; if (w[m * 4 + 3] <= st) a = m + 1; else b = m; } this.gr.instanceCount = a; } if (!this.rain.visible) return;
    const W = Math.hypot(this._wx, this._wz), s = clamp((W - 10) / 20, 0, 1), k = .55 + .45 * s * s * (3 - 2 * s), v = this.u.uRainVel.value.set(this._wx * k, -9.2 + 3.2 * s, this._wz * k); /* near the ground a gale drags rain less than the open wind; from 30 m/s it flies almost flat */ this._rainOff.addScaledVector(v, dt); if (this._rainOff.y < -40000 || Math.abs(this._rainOff.x) + Math.abs(this._rainOff.z) > 40000) this._rainOff.set(0, 0, 0);
    let n = Math.floor(st * 420 * dt + R()); if (this._cy > 45) n = 0; const f = this.u.uCamFwd.value;
    while (n--) { const d = 2 + 30 * Math.pow(R(), 1.4), a = Math.atan2(f.z, f.x) + rr(-1, 1), x = this._cx + Math.cos(a) * d, z = this._cz + Math.sin(a) * d, w = this.sea(x, z); this._b(6, x, w + .05, z, 0, 0, 0, .45, .02, .8, .9, .95, 0, 1, NOWATER, .2, 0, .35); for (let j = 0; j < 2; j++) this._drop(x, w + .03, z, rr(-.6, .6), rr(1, 2.1), rr(-.6, .6), .4, .006, w, .7); }
  }
  _updateLights(dt) {
    for (let i = 0; i < MAX_LIGHTS; i++) { const l = this._lt[i], L = this.lights[i]; if (l.age < l.life) { l.age += dt; const k = l.steady ? 1 : Math.pow(Math.max(0, 1 - l.age / l.life), 2.2), I = l.I * k; L.position.set(l.x, l.y, l.z); L.color.setRGB(l.r, l.g, l.b); L.intensity = l.quiet ? 0 : I; this.u.uLP.value[i].set(l.x, l.y, l.z); this.u.uLC.value[i].setRGB(l.r * I, l.g * I, l.b * I); if (l.age >= l.life) l.steady = 0, l.quiet = false; } else if (L.intensity !== 0) { L.intensity = 0; this.u.uLC.value[i].setRGB(0, 0, 0); } }
  }
  // two-pass 8-bit radix sort of _key -> _ord (ascending)
  _sort(n) {
    const K = this._key, A = this._ord, B = this._tmp, C = this._cnt; C.fill(0); for (let i = 0; i < n; i++) C[K[i] & 255]++; let s = 0; for (let i = 0; i < 256; i++) { const c = C[i]; C[i] = s; s += c; } for (let i = 0; i < n; i++) B[C[K[i] & 255]++] = i;
    C.fill(0); for (let i = 0; i < n; i++) C[K[i] >> 8]++; s = 0; for (let i = 0; i < 256; i++) { const c = C[i]; C[i] = s; s += c; } for (let i = 0; i < n; i++) { const j = B[i]; A[C[K[j] >> 8]++] = j; }
  }
  // Light-space opacity accumulation: walk puffs from the light outward, read transmittance, then add own opacity.
  _shade(n) {
    const D = this.P, f = this._f, l = env.u.uSunDir.value, G = this._grid, N = this.GN, c = 1 / 4; let lo = 1e9, hi = -1e9; G.fill(0);
    let ux = l.z, uz = -l.x, m = Math.hypot(ux, uz); if (m < .01) { ux = 1; uz = 0; m = 1; } ux /= m; uz /= m; const vx = l.y * uz, vy = l.z * ux - l.x * uz, vz = -l.y * ux, lx = l.x, ly = l.y, lz = l.z, Q = this._sq ||= new Float64Array(MAXP * 4), O = this._ord;
    for (let i = 0, o = 0, e = 0; i < n; i++, o += S, e += 4) { const x = D[o], y = D[o + 1], z = D[o + 2], d = -(x * lx + y * ly + z * lz), t = D[o + AGE] / D[o + LIFE]; f[i] = d; if (d < lo) lo = d; if (d > hi) hi = d; Q[e] = ((x * ux + z * uz) * c) + 80000; Q[e + 1] = ((x * vx + y * vy + z * vz) * c) + 80000; Q[e + 2] = D[o + ALPHA] * (1 - t * t); Q[e + 3] = D[o + SIZE] * .62 * c; } const k = 65535 / Math.max(hi - lo, .01), K = this._key; for (let i = 0; i < n; i++) K[i] = (f[i] - lo) * k; this._sort(n);
    for (let q = 0; q < n; q++) {
      const id = O[q], o = id * S, a = Q[id * 4], b = Q[id * 4 + 1], al = Q[id * 4 + 2], r = Q[id * 4 + 3], ia = a - .5 | 0, jb = b - .5 | 0, fx = a - .5 - ia, fy = b - .5 - jb; // all far above 0: |0 is floor
      const u0 = ia % N, u1 = u0 + 1 === N ? 0 : u0 + 1, v0 = jb % N * N, v1 = v0 + N === N * N ? 0 : v0 + N, od = (G[u0 + v0] * (1 - fx) + G[u1 + v0] * fx) * (1 - fy) + (G[u0 + v1] * (1 - fx) + G[u1 + v1] * fx) * fy, spr = D[o + BASE] >= SPRAY, was = D[o + SHADE], sh = (od === 0 ? 1 : Math.exp(-od * (spr ? .55 : .62))) * (spr ? .7 : .93) + (spr ? .3 : .07);
      D[o + SHADE] = was < 0 ? sh : was + (sh - was) * .3;
      if (r < .5) { G[((a | 0) % N) + ((b | 0) % N) * N] += al * 3.14 * r * r; continue; }
      const rc = r < 5 ? r : 5, i1 = a - rc | 0, i2 = a + rc | 0, j1 = b - rc | 0, j2 = b + rc | 0, ir = 1 / (rc * rc * 1.15), s1 = i1 % N; let v = j1 % N * N;
      for (let j = j1; j <= j2; j++) { const h = j + .5 - b, hh = h * h; for (let i = i1, u = s1; i <= i2; i++) { const e = i + .5 - a, w = 1 - (e * e + hh) * ir; if (w > 0) G[u + v] += al * w; if (++u === N) u = 0; } if ((v += N) === N * N) v = 0; }
    }
  }
  _write(camera) {
    const n = this.n, D = this.P; if (!n || !camera) { this.gp.instanceCount = n; this._meshes[0].visible = n > 0 || (this._w0 = (this._w0 | 0) + 1) < 5; return; } // drawn empty for a few frames so the first blast does not wait for the driver
    if ((this._frame & 1) || n < 400) this._shade(n);
    // Only what the vertex shader would let through goes into the buffer: not what is all outside the picture (a puff never reaches further than 1.07 of its size times its stretch) and not what has faded (it drops alpha under .004). The camera does not move any more before the picture is drawn.
    const w = this.u.uCamFwd.value, wx = w.x, wy = w.y, wz = w.z, cx = this._cx, cy = this._cy, cz = this._cz, K = this._key, A = this._row ||= new Float32Array(MAXP * 20), P = camera.projectionMatrix.elements, M = camera.matrixWorld.elements, pj = P[5], asp = P[5] / P[0]; let cov = 0, m = 0;
    const rx = M[0], ry = M[1], rz = M[2], ux = M[4], uy = M[5], uz = M[6], tx = 1.02 / P[0], ty = 1.02 / P[5], qx = Math.sqrt(1 + tx * tx), qy = Math.sqrt(1 + ty * ty), ax = P[8] / P[0], ay = P[9] / P[5];
    for (let i = 0; i < n; i++) {
      const o = i * S, x = D[o] - cx, y = D[o + 1] - cy, z = D[o + 2] - cz, d = x * wx + y * wy + z * wz, s = D[o + SIZE]; if (d > s * .5) { const p = s * pj / d; cov += Math.min(p * p * .785 / asp, .8); }
      const sp = D[o + STRETCH], vx = D[o + VX], vy = D[o + VY], vz = D[o + VZ], l = sp === 0 ? 0 : Math.sqrt(vx * vx + vy * vy + vz * vz) * sp, r = s * 1.25 * (1 + (l < 1.6 ? l : 1.6)) + .01; if (d < -r) continue;
      const sx = x * rx + y * ry + z * rz - d * ax, sy = x * ux + y * uy + z * uz - d * ay; if ((sx < 0 ? -sx : sx) > d * tx + r * qx || (sy < 0 ? -sy : sy) > d * ty + r * qy) continue;
      const t = D[o + AGE] / D[o + LIFE], fi = D[o + FADEIN], er = D[o + ERODE], e = t <= er ? 0 : (t - er) / (1 - er), al = D[o + ALPHA] * (t < fi ? t / fi : 1) * (e === 0 ? 1 : D[o + BASE] < SPRAY ? fade(1 - e) : 1 - e * e * e); if (al < .0039) continue;
      const X = (d > .25 ? d : .25) * 4, p = m * 20, base = D[o + BASE], sm = base < SPRAY, g = sm ? 1 + 1.1 * t : 1, h = D[o + SHADE], T = D[o + TEMP], f0 = D[o + F0], fr = f0 + t * (15 - f0), so = s * D[o + SOFTK]; { const k = depthKey(X); K[m++] = k > 65534 ? 0 : k === 0 && X === 1 ? 65535 : 65534 - k; }
      A[p] = D[o]; A[p + 1] = D[o + 1]; A[p + 2] = D[o + 2]; A[p + 3] = s; A[p + 4] = D[o + ROT]; A[p + 5] = fr < 14.99 ? fr : 14.99; A[p + 6] = base; A[p + 7] = al;
      A[p + 8] = D[o + AR] * g; A[p + 9] = D[o + AG] * g; A[p + 10] = D[o + AB] * g; A[p + 11] = h < 0 ? .7 : h; A[p + 12] = T; A[p + 13] = e * (!sm ? .8 : T > .3 ? .85 : .5); A[p + 14] = D[o + WATER]; A[p + 15] = so > .08 ? so : .08;
      const c = l > 1.6 ? 1.6 / l * sp : sp; A[p + 16] = vx * c; A[p + 17] = vy * c; A[p + 18] = vz * c; A[p + 19] = D[o + ASP];
    }
    this.gp.instanceCount = m; this._meshes[0].visible = m > 0 || (this._w0 = (this._w0 | 0) + 1) < 5;
    this.stats.coverage = cov; const lim = env.quality === 'medium' ? 7 : env.quality === 'ultra' ? 22 : 13; this._press += (clamp(cov / lim, 1, 2.6) - this._press) * .05; // over budget: smoke ages faster
    if (!m) return; this._sort(m); const O = this._ord, F = this._row2 ||= new Float64Array(A.buffer), B = this._pb2 ||= new Float64Array(this.pb.array.buffer); // rows of 20 floats, moved two at a time
    for (let q = 0, p = 0; q < m; q++, p += 10) { const j = O[q] * 10; B[p] = F[j]; B[p + 1] = F[j + 1]; B[p + 2] = F[j + 2]; B[p + 3] = F[j + 3]; B[p + 4] = F[j + 4]; B[p + 5] = F[j + 5]; B[p + 6] = F[j + 6]; B[p + 7] = F[j + 7]; B[p + 8] = F[j + 8]; B[p + 9] = F[j + 9]; }
    this.pb.clearUpdateRanges(); this.pb.addUpdateRange(0, m * 20); this.pb.needsUpdate = true;
  }
  clear() { while (this.burns.length) this._endBurn(0); this.n = 0; this.tracers.length = 0; this.tasks.length = 0; this._bMax = this._bh = this._bFrom = this._bCount = 0; this._bLast = 0; for (const l of this._lt) { l.life = 0; l.steady = 0; } }
  dispose() { this.renderer.domElement?.removeEventListener?.('webglcontextrestored', this._again); this.gp.dispose(); this.gb.dispose(); this.gr.dispose(); this.gv.dispose(); for (const m of this._meshes) m.material.dispose(); this.atlas.dispose(); this.fit.dispose(); this.dummy.dispose(); }
}
