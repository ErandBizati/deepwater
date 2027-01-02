// World module entry. See DESIGN.md section E.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { breathe } from '../core/breathe.js';
import { RES, CELL, SIZE, ORIGIN_X, ORIGIN_Z, DEEP } from './layout.js';
import { bakeHeight, bakeNormals, bakeDetail, bakeCaustics } from './bake.js';
import { shared, CAUSTIC_GLSL } from './material.js';
import { loadPlants, packLeaves, rng } from './leaves.js';
import { Ground } from './ground.js';
import { Flora, Blades } from './flora.js';
import { Turf } from './turf.js';
import { planSites, buildStructures, buildFar, buildBeam, Buoys } from './structures.js';
import { Fish, buildGulls } from './life.js';
import { Edits } from './edits.js';
import { dress, Marks } from './beach.js';
export { CAUSTIC_GLSL, shared as worldUniforms };
const QUALITY = { medium: { q: .55, det: 512, leaf: 256, grass: 100, sg: 90 }, high: { q: 1, det: 1024, leaf: 512, grass: 170, sg: 140 }, ultra: { q: 1.5, det: 1024, leaf: 512, grass: 230, sg: 190 } };
export class Terrain {
  constructor(renderer) {
    const t0 = performance.now(), cfg = QUALITY[env.quality] || QUALITY.high; this.renderer = renderer; this.cfg = cfg; this.timing = {};
    const height = this.height = new Float32Array(RES * RES).fill(DEEP); this.mask = new Uint8Array(RES * RES * 4); this.cover = new Uint8Array(RES * RES); /* filled by _build */
    // bilinear sampler, identical to the GPU's linear filter; outside the area it clamps to the (flat, deep) edge
    const inv = 1 / CELL, ox = ORIGIN_X, oz = ORIGIN_Z, M = RES - 1.001;
    this.heightAt = (x, z) => { let u = (x - ox) * inv - .5, v = (z - oz) * inv - .5; u = u < 0 ? 0 : u > M ? M : u; v = v < 0 ? 0 : v > M ? M : v; const i = u | 0, j = v | 0, o = j * RES + i; u -= i; v -= j; const a = height[o], b = height[o + 1], c = height[o + RES], d = height[o + RES + 1]; const p = a + (b - a) * u, q = c + (d - c) * u; return p + (q - p) * v; };
    const linear = !!renderer.extensions.get('OES_texture_float_linear'); let tex;
    if (linear) tex = new THREE.DataTexture(height, RES, RES, THREE.RedFormat, THREE.FloatType); else { const h = new Uint16Array(height.length); tex = new THREE.DataTexture(h, RES, RES, THREE.RedFormat, THREE.HalfFloatType); }
    tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.generateMipmaps = false; this.heightTexture = tex; this.version = 0; this.edits = new Edits(this);
    /** uv = (worldXZ - origin) / size ; height = texel.r * scale + bias */
    this.info = { originX: ORIGIN_X, originZ: ORIGIN_Z, size: SIZE, scale: 1, bias: 0, resolution: RES, deep: DEEP };
    this.group = new THREE.Group(); this.group.name = 'world'; this.group.matrixAutoUpdate = false; this.fxGroup = new THREE.Group(); this.fxGroup.name = 'worldFx'; this.group.visible = this.fxGroup.visible = false; /* shown when ready */ this.ocean = null; this.isReady = false; this.timing.alloc = performance.now() - t0;
    this.ready = this._build(cfg);
  }
  maskAt(x, z, ch) { const i = Math.floor((x - ORIGIN_X) / CELL), j = Math.floor((z - ORIGIN_Z) / CELL); return i < 0 || j < 0 || i >= RES || j >= RES ? 0 : this.mask[(j * RES + i) * 4 + ch]; }
  /** ch: 0 lawn, 1 paved, 2 soot, 3 dug soil */
  coverAt(x, z, ch) { const n = RES / 2, i = Math.floor((x - ORIGIN_X) / CELL / 2), j = Math.floor((z - ORIGIN_Z) / CELL / 2); return i < 0 || j < 0 || i >= n || j >= n ? 0 : this.cover[(j * n + i) * 4 + ch]; }
  async _build(cfg) {
    const r = this.renderer, T = this.timing; let t = performance.now(); const start = t, files = loadPlants(), lap = n => { const q = performance.now(); T[n] = +(q - t).toFixed(1); t = q; }, pause = async () => { const q = performance.now(); await breathe(); t += performance.now() - q; };
    const detail = bakeDetail(r, cfg.det); /* the driver compiles these while the land is worked out */ const got = await bakeHeight(r, this.height, this.mask, this.cover); this.keepOut = got.keep; const ht = this.heightTexture; if (ht.type === THREE.HalfFloatType) { const h = ht.image.data; for (let i = 0; i < h.length; i++) h[i] = THREE.DataUtils.toHalfFloat(this.height[i]); } ht.needsUpdate = true; r.initTexture(ht); lap('height'); T.bake = bakeHeight.t; await pause();
    const plan = this.sites = planSites(this), M = this.mask; for (const [x, z, rad] of plan.clear) { const n = Math.ceil(rad * 1.5 / CELL), ci = Math.round((x - ORIGIN_X) / CELL - .5), cj = Math.round((z - ORIGIN_Z) / CELL - .5); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const d = Math.hypot(i, j) * CELL, o = ((cj + j) * RES + ci + i) * 4 + 1; M[o] *= THREE.MathUtils.smoothstep(d, rad * .75, rad * 1.45); } }
    const mt = new THREE.DataTexture(M, RES, RES, THREE.RGBAFormat); mt.minFilter = THREE.LinearMipmapLinearFilter; mt.magFilter = THREE.LinearFilter; mt.generateMipmaps = true; mt.anisotropy = 4; mt.needsUpdate = true; this.maskTexture = mt; const ct = new THREE.DataTexture(this.cover, RES / 2, RES / 2, THREE.RGBAFormat); ct.minFilter = THREE.LinearMipmapLinearFilter; ct.magFilter = THREE.LinearFilter; ct.generateMipmaps = true; ct.needsUpdate = true; this.coverTexture = ct; shared.uCoverT.value = ct; r.initTexture(mt); r.initTexture(ct); this._own = [this.heightTexture, mt, ct];
    shared.uHeightT.value = this.heightTexture; shared.uMaskT.value = mt; const nr = this.normals = bakeNormals(r, this.heightTexture); shared.uNormT.value = nr.texture; this.normalTexture = nr.texture; lap('normals'); await pause();
    const ca = bakeCaustics(r); shared.uCaustics.value = ca.texture; this.causticsTexture = ca.texture; lap('caustics'); this._own.push(nr, ca);
    this.ground = new Ground(this); this.group.add(this.ground.mesh, this.ground.deep); lap('ground'); await pause();
    const got2 = await files, [lc, ln] = packLeaves(r, got2, cfg.leaf); shared.uLeaf.value = lc.texture; shared.uLeafN.value = ln.texture; this._own.push(lc, ln); lap('leaves'); await pause();
    const st = buildStructures(this, plan); this.group.add(st.group); this.structures = st; const far = buildFar(); this.group.add(far); lap('structures'); await pause();
    const fl = this.flora = new Flora(this, cfg.q, cfg.leaf, got2); fl.clear = (x, z) => { for (const c of plan.clear) { const dx = x - c[0], dz = z - c[1], q = c[2] + 1.5; if (dx * dx + dz * dz < q * q) return true; } return false; };
    this.marks_ = new Marks(this); this.grass = new Turf(env.quality, cfg.leaf); this.seagrass = new Blades(1, cfg.sg, .40); this.group.add(fl.group, this.marks_.mesh, this.grass.group, this.seagrass.mesh); lap('blades');
    this.buoys = new Buoys([[840, 85, 1], [840, -20, 0], [700, 130, 1], [705, -60, 0], [-820, -300, 1], [230, -1010, 0], [-240, 1060, 1]]); this.group.add(this.buoys.mesh); const L = plan.lighthouse; this.beam = buildBeam(new THREE.Vector3(L.x, L.y + 25.95, L.z)); this.fxGroup.add(this.beam); this.warmers = fl.first(); fl.group.add(...this.warmers);
    // fish over reefs, gulls over shore and dock
    const rr = rng(4243), spots = []; for (let i = 0; i < 6000 && spots.length < 16; i++) { const x = 860 + rr() * 480, z = -620 + rr() * 1240, h = this.heightAt(x, z); if (h > -2.2 || h < -14 || this.maskAt(x, z, 3) < 50) continue; if (spots.some(s => Math.hypot(s[0] - x, s[1] - z) < 42)) continue; spots.push([x, z]); } spots.push([plan.shoreX - 74, plan.dockZ + 6], [plan.shoreX - 50, plan.dockZ - 8]); this.fishSpots = spots;
    this.fish = new Fish(this, cfg.q, spots); this.group.add(this.fish.group); this.gulls = buildGulls([[plan.shoreX - 70, 15, plan.dockZ, 14, 34], [L.x - 20, 34, L.z, 12, 45], [1085, 11, 330, 10, 30], [80, 26, 20, 7, 85]]); this.group.add(this.gulls);
    const dt = await detail; shared.uDetail.value = dt.texture; this._own.push(dt); lap('detailWait'); T.total = Math.round(performance.now() - start); this.isReady = true; this.group.visible = this.fxGroup.visible = true; this.full = this._grow(cfg, got.patch, plan, start).catch(e => console.error('plants', e)); return this;
  }
  /** Where every plant stands is worked out behind the rest of the loading, and in small helpings per frame once the game runs. The ground, its colours and all depths are final before this. */
  async _grow(cfg, patch, plan, start) {
    const T = this.timing, fl = this.flora; let t = performance.now(), sum = 0; const lap = n => { T[n] = Math.round(sum += performance.now() - t); sum = 0; t = performance.now(); }, max = () => this.shown ? 3 : 12, pause = async () => { sum += performance.now() - t; await (this.shown ? new Promise(f => requestAnimationFrame(f)) : breathe()); t = performance.now(); }, run = async g => { for (const _ of g) if (performance.now() - t > max()) await pause(); };
    await pause(); await run(fl.scatter(patch)); lap('scatter');
    for (const h of plan.houses) for (const [dx, dz] of [[-9.5, -6.5], [-9.5, 6.5], [-3, -8.2], [-3, 8.2]]) if (fl.r() < .75) fl.add('bloom', h.x + dx, h.z + dz, .6 + .5 * fl.r(), {}); await run(fl.settle()); lap('settle'); await run(dress(fl, this, fl.sand, plan)); fl.sand = null; lap('dress'); await run(fl.build()); lap('plants');
    lap('life'); T.full = Math.round(performance.now() - start);
  }
  /** focus: optional shadow focus point (defaults to the camera) */
  update(dt, camera, focus) {
    if (!this.isReady) return; this.shown = true; this.edits.flush(); camera.updateMatrixWorld(); shared.uWind.value.set(Math.cos(env.windDir), Math.sin(env.windDir), env.wind, 0);
    const B = shared.uBlast.value; let w = 0; for (const f of this.fronts?.() || []) { const p = Math.min(90, (f.peakAt?.(Math.max(50, f.r)) || 0) / 415); if (p > w) { w = p; B.set(f.x, f.z, f.r, p); } } if (!w) { B.w *= Math.exp(-dt * .7); B.z += dt * 340; if (B.w < .1) B.w = 0; }
    this.ground.update(camera); this.flora.update(camera, focus); this.flora.pack(this.renderer); this.grass.update(camera, this); this.seagrass.update(camera, this); this.fish.update(this.ground.uCam.value); if (dt > 0) this.marks(dt); this.marks_.update(dt, .12 + .014 * Math.min(env.wind, 22)); const t = env.u.uTime.value; this.buoys.update(this.ocean, t); const n = env.u.uNight.value; this.beam.visible = n > .02; if (this.gulls) this.gulls.visible = n < .5 && !(this.away > 0); this.beam.rotation.y = -t * .55;
  }
  /** A nuclear burst: ground and plants char with the light, trees go down when the front comes, birds are gone. front: world.fronts entry. */
  scorch(f, kind) {
    if (!this.isReady) return; const L = this.burns ||= []; const reach = (fn, v) => { let a = 5, b = 2e4; if (fn(a) < v) return 0; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (fn(m) > v) a = m; else b = m; } return a; }, h = Math.max(0, f.y), flat = r => Math.sqrt(Math.max(0, r * r - h * h));
    const burn = kind === 'underwater' ? 0 : flat(reach(f.heatAt, 13)), fall = flat(reach(f.peakAt, 13e3)); if (L.length >= 3) L.shift(); const q = { f, burn, fall, k: 0, r: 0, lit: false, fire: flat(reach(f.heatAt, 26)), waste: f.yieldKt > 1000 && kind !== 'underwater' ? flat(reach(f.peakAt, 11e4)) : 0, em: 1 }; L.push(q); this.away = 150; this._marks();
  }
  _marks() { const L = this.burns || [], u = shared; u.uScorchN.value = L.length; for (let i = 0; i < L.length; i++) { const q = L[i]; u.uScorch.value[i].set(q.f.x, q.f.z, q.burn, q.fall); u.uScorchT.value[i].set(q.k, q.r, q.waste, q.em * q.em); } }
  marks(dt) {
    if (this.away > 0) this.away -= dt; this.buoys.toss(this.fronts?.(), this.ocean, dt); const L = this.burns; if (!L?.length) return; let on = false; for (const q of L) { if (q.k < 1) { q.k = Math.min(1, q.k + dt * 1.4); on = true; } if (q.r < 3e4) { q.r = Math.max(q.r + 343 * dt, q.f.r); on = true; } if (q.waste && q.em > 0) { q.em = Math.max(0, q.em - dt / 170); on = true; } /* embers go out in some three minutes */ if (!q.lit) { q.lit = true; this.kindle(q); } } if (on) this._marks();
  }
  /** Plants to set alight within the hot zone: palms and broadleaves, the ones near the camera first. */
  kindle(q) {
    if (!(q.fire > 0) || !this.onFire) return; const c = this.ground.uCam?.value, L = []; for (const k of ['palm', 'broad', 'grape', 'mangrove']) for (const v of this.flora.sp[k]?.vs || []) { const D = v.data; for (let i = (Math.random() * 7) | 0; i < D.length / 8; i += 7) { const o = i * 8, d = Math.hypot(D[o] - q.f.x, D[o + 2] - q.f.z); if (d > q.fire) continue; L.push([D[o], D[o + 1] + 1.5, D[o + 2], 1.6 + 1.6 * Math.random(), Math.hypot(D[o] - (c?.x || 0), D[o + 2] - (c?.z || 0)) + Math.random() * 260]); } }
    L.sort((a, b) => a[4] - b[4]); const out = []; for (const p of L) { if (out.every(e => Math.hypot(e[0] - p[0], e[2] - p[2]) > 26)) out.push(p); if (out.length >= 9) break; } if (out.length) this.onFire(out);
  }
  /** Live edits, see edits.js. edit({ x, z, r, kind|fn, amount, ... }), crater(x, z, radius), onEdit(fn(x0, z0, x1, z1, shape changed)) -> off() */
  /** A print in sand or earth: kind foot | tyre | paw | drag, yaw = atan2(dz, dx) of the way it goes. Cheap; ignored on paving, rock and in the sea. */
  mark(x, z, kind, yaw, size) { return this.marks_ ? this.marks_.mark(x, z, kind, yaw, size) : false; }
  edit(o) { return this.edits.edit(o); }
  crater(x, z, r, o) { return this.edits.crater(x, z, r, o); }
  onEdit(fn) { return this.edits.onEdit(fn); }
  /** heights as they were at the start of the game */
  firstHeightAt(x, z) { return this.edits.firstAt(x, z); }
  /** A blow on the ground from G.solids.strike: small arms leave it alone, heavy hits dig. */
  strike(s) { const E = s.energy || 0, p = s.pos; if (!p || !(E > 4e5) || p[1] > this.heightAt(p[0], p[2]) + 4) return true; this.crater(p[0], p[2], Math.min(14, 1.1 * (E / 1e6) ** .3), { soot: s.what === 'blunt' || !s.what ? 0 : .5 }); return true; }
  /** Returns the crater's radius (0 = none). World event 'explosion' or 'nuke': a hole if it went off at the ground, only soot if just above. */
  blast(e) {
    if (!this.isReady || !e.pos) return 0; const [x, y, z] = e.pos, g = this.heightAt(x, z), up = Math.max(0, y - g), nuke = e.type === 'nuke', S = nuke ? 0 : +e.strength || 0; let R = nuke ? 26 * Math.max(.05, e.yieldKt || 1) ** .3 : 1.25 * S ** .82; R = nuke ? Math.min(R, 210 + 90 * Math.log10(Math.max(1, (e.yieldKt || 1) / 1000))) : Math.min(R, 22);
    const k = 1 - up / (R * (nuke ? 1.6 : 1.3) + .8); if (k <= 0) { if (g > .2 && up < S * 3 && S > 1) this.edit({ x, z, r: S * 2.4, fn: h => h, cover: { soot: .5 * (1 - up / (S * 3)), k: 1, edge: .1 }, plants: 'keep' }); return 0; }
    const r = R * (.35 + .65 * k); return this.crater(x, z, r, { depth: R * (nuke ? .24 : .36) * k * (g < -4 && !nuke ? .6 : 1) }) ? r : 0;
  }
  /** The untouched world again: ground, cover and plants. */
  restore() { if (!this.isReady) return; this.edits.restore(); this.flora.restore(); this.marks_.clear(); }
  /** Hard reset: no burn, no fallen tree, no wind left over, buoys on station, birds back. */
  clearScorch() { if (!this.isReady) return; if (this.burns) this.burns.length = 0; this.away = 0; shared.uBlast.value.set(0, 0, 0, 0); this._marks(); for (let i = 0; i < 3; i++) { shared.uScorch.value[i].set(0, 0, 0, 0); shared.uScorchT.value[i].set(0, 0, 0, 0); } this.buoys.home(); }
  /** One real draw of every material, shadow versions included, so that no driver work is left for the first palm or coral seen. */
  warm(pipeline, camera) {
    const L = []; this.group.traverse(o => { if (o.isMesh) L.push([o, o.visible, o.frustumCulled, o.geometry.instanceCount]); });
    for (const [o] of L) { o.visible = true; o.frustumCulled = false; if (o.geometry.isInstancedBufferGeometry && !(o.geometry.instanceCount > 0)) o.geometry.instanceCount = 1; }
    const r = pipeline.renderer; r.setRenderTarget(pipeline.rtScene); r.render(pipeline.scene, camera); for (const [o, v, f, n] of L) { o.visible = v; o.frustumCulled = f; if (n !== undefined) o.geometry.instanceCount = n; }
  }
  dispose() { this.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.fxGroup.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.flora?.dispose(); for (const o of this._own || []) o.dispose(); }
}
