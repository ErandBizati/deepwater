// Nuclear weapons and the heavy arsenal. Tools: 'nuke' (airburst, surface, underwater) and 'arsenal'.
// Owns the blast fronts: world.fronts entries {x,y,z,r,prevR,t,yieldKt,burst,speed,done,water?,peakAt(r) Pa,heatAt(r) J/cm2}. Each step prevR..r is the shell just swept;
// world.shock() has already been called for it. An entry stays one more step after it is done, so later systems see the last shell.
// Other modules may push their own entry ({x,y,z,r,speed,peakAt}); it is advanced here too.
//   G.weapons.detonate({ x, z, yieldKt, burst, y? })   straight away, y = height above the sea (negative below)
//   G.weapons.launch(kind, target, { power, from })    any arsenal kind, or 'nuke:airburst' with power = kilotons
//   G.weapons.seek(t)                                  tests: run the picture of the last blast on by t seconds
import * as THREE from 'three';
import { env } from '../core/env.js';
import { NukeClouds } from '../fx/nuke.js';
import { BlastShow, burstHeight, makeFront } from './blast.js';
import { Burst, crest } from './burst.js';

const S = p => `<path d="${p}"/>`;
export const TOOLS = [
  { id: 'nuke', name: 'Nuke', group: 'weapons', icon: S('M12 21v-7M8.5 21h7M6 14a4 4 0 0 1-1-7.6A5 5 0 0 1 12 3a5 5 0 0 1 7 3.4A4 4 0 0 1 18 14c-2 1-4-.6-6-.6S8 15 6 14z'), power: { label: 'Yield', min: 0.1, max: 1e6, def: 20, unit: 'kt', log: true },
    kinds: [['airburst', 'Air burst', 'Widest blast and heat, clean white cloud'], ['surface', 'Surface burst', 'Digs a hole in the sea, tall dirty stem'], ['underwater', 'Underwater burst', 'A column of water, a rolling wall of spray and big waves']], hint: 'Click where it should drop. Stand well back: 2 km or more for 20 kt.' },
  { id: 'arsenal', name: 'Arsenal', group: 'weapons', icon: S('M3 21l5-5M8 16l-2-4 9-9c2-1 5-1 6 0s1 4 0 6l-9 9-4-2zM15 9h.01'), power: { label: 'Strength', min: 0.25, max: 4, def: 1, unit: '×', log: true },
    kinds: [['moab', 'Heavy air-burst bomb', 'Ten tonnes, flattens the deck'], ['thermobaric', 'Fuel-air bomb', 'Fog first, then it burns all at once'], ['cluster', 'Cluster bomb', 'Dozens of bomblets'], ['bunker', 'Bunker buster', 'Goes in deep, then explodes'], ['carpet', 'Carpet bombing', 'A stick of bombs across the view'], ['firebomb', 'Firebombs', 'Jellied fuel that sticks and burns'],
      ['shells', 'Battleship salvo', 'Nine heavy shells from over the horizon'], ['railgun', 'Railgun', 'Straight through'], ['cruise', 'Cruise missile', 'Skims the sea and pops up at the end'], ['depth', 'Depth charges', 'Break her back from below'], ['emp', 'EMP', 'High burst: every light and engine goes out'], ['rod', 'Orbital rod', 'Tungsten from orbit at 3 km/s']], hint: 'Click a target.' },
];
const R = Math.random, rr = (a, b) => a + (b - a) * R(), clamp = (v, a, b) => v < a ? a : v > b ? b : v, len = (x, y, z) => Math.sqrt(x * x + y * y + z * z), SHAPES = 4, CAP = 48, BOMB = 0, MISSILE = 1, SHELL = 2, ROD = 3;

/** Bodies in flight: one instanced mesh per shape, nothing drawn while empty. */
class Bodies {
  constructor(group) {
    const steel = new THREE.MeshStandardMaterial({ color: 0x4c5548, metalness: .35, roughness: .55 }), pale = new THREE.MeshStandardMaterial({ color: 0xb9bec2, metalness: .5, roughness: .35 }), hot = new THREE.MeshStandardMaterial({ color: 0x33302c, emissive: 0xff7a2a, emissiveIntensity: 14, roughness: .6 });
    const lathe = (pts, n = 18) => { const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), n); g.rotateX(Math.PI / 2); return g; }; // nose along +z
    const join = L => { const o = new THREE.BufferGeometry(), pos = [], nor = [], idx = []; for (const g0 of L) { const g = g0.index ? g0 : g0, b = pos.length / 3; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); const I = g.index ? g.index.array : Array.from({ length: g.attributes.position.count }, (_, i) => i); for (const i of I) idx.push(i + b); g0.dispose(); } o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); o.setIndex(idx); return o; };
    const fins = (n, w, h, z, r) => Array.from({ length: n }, (_, i) => { const g = new THREE.BoxGeometry(w, .05, h); g.translate(r + w / 2, 0, z); g.rotateZ(i / n * Math.PI * 2 + .4); return g; });
    const bomb = join([lathe([[0, -1.6], [.28, -1.6], [.3, -1.2], [.5, -.4], [.55, .4], [.5, 1.0], [.32, 1.5], [0, 1.75]]), ...fins(4, .55, .6, -1.35, .2)]);
    const miss = join([lathe([[0, -3], [.2, -3], [.26, -2.9], [.26, 2.2], [.2, 2.7], [.08, 2.95], [0, 3]]), ...fins(4, .4, .4, -2.6, .24), ...fins(2, 1.3, .55, .1, .2)]);
    const shell = lathe([[0, -.8], [.2, -.8], [.2, .2], [.12, .65], [0, .8]], 12), rod = lathe([[0, -4], [.16, -4], [.18, 3], [0, 4]], 10);
    this.m = [[bomb, steel], [miss, pale], [shell, hot], [rod, hot]].map(([g, m]) => { const q = new THREE.InstancedMesh(g, m, CAP); q.instanceMatrix.setUsage(THREE.DynamicDrawUsage); q.count = 0; q.visible = false; q.frustumCulled = false; q.castShadow = false; group.add(q); return q; });
    this.n = new Int32Array(SHAPES); this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._d = new THREE.Vector3(); this.on = false;
  }
  write(shots) {
    if (!shots.length && !this.on) return; this.n.fill(0);
    for (const s of shots) { if (s.hide || s.wait > 0) continue; const i = this.n[s.shape]; if (i >= CAP) continue; this.n[s.shape]++; this._d.fromArray(s.v); if (this._d.lengthSq() < 1e-6) this._d.set(0, -1, 0); this._q.setFromUnitVectors(Z, this._d.normalize()); this._m.compose(this._p.fromArray(s.p), this._q, this._s.setScalar(s.size)); this.m[s.shape].setMatrixAt(i, this._m); }
    this.on = false; for (let k = 0; k < SHAPES; k++) { const q = this.m[k]; q.count = this.n[k]; q.visible = q.count > 0; if (q.count) { q.instanceMatrix.needsUpdate = true; this.on = true; } }
  }
}
const Z = new THREE.Vector3(0, 0, 1);

/** Glowing streaks (railgun, orbital rod): camera-facing ribbons in the transparent scene. */
class Beams {
  constructor(group) {
    this.u = { uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector4() }, uCol: { value: new THREE.Color() } }; this.list = [];
    const g = new THREE.PlaneGeometry(1, 1), mk = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector4() }, uCol: { value: new THREE.Color() } },
      vertexShader: `uniform vec3 uA,uB; uniform vec4 uC; varying vec2 vQ; void main(){ float k=uv.y; vec3 p=mix(uA,uB,k),d=normalize(uB-uA),t=cameraPosition-p; float D=length(t); vec3 s=normalize(cross(d,t)); float w=max(uC.x*(1.+uC.y*2.),D*.0011); vQ=vec2(uv.x*2.-1.,k); gl_Position=projectionMatrix*viewMatrix*vec4(p+s*w*vQ.x*2.2,1.); }`,
      fragmentShader: `uniform vec4 uC; uniform vec3 uCol; varying vec2 vQ; void main(){ float x=abs(vQ.x)*2.2,c=exp(-x*x*9.),h=exp(-x*x*2.4)*.05,f=(1.-uC.y); f*=f; gl_FragColor=vec4(min(uCol*(c*f*f+h*f)*smoothstep(0.,.04,vQ.y),vec3(400.)),1.); }` });
    this.m = Array.from({ length: 4 }, () => { const m = new THREE.Mesh(g, mk()); m.visible = false; m.frustumCulled = false; m.renderOrder = 24; group.add(m); return m; });
  }
  add(a, b, width, life, r, g, bl) { const m = this.m.find(x => !x.visible) || this.m[0], u = m.material.uniforms; u.uA.value.fromArray(a); u.uB.value.fromArray(b); u.uC.value.set(width, 0, 0, 0); u.uCol.value.setRGB(r, g, bl); m.visible = true; m.userData = { t: 0, life }; }
  update(dt) { for (const m of this.m) if (m.visible) { const d = m.userData; d.t += dt; if (d.t >= d.life) m.visible = false; else m.material.uniforms.uC.value.y = d.t / d.life; } }
  clear() { for (const m of this.m) m.visible = false; }
}

class Weapons {
  constructor(G) {
    this.G = G; this.group = new THREE.Group(); this.fxGroup = new THREE.Group(); this.group.name = 'weapons'; this.fxGroup.name = 'weaponsFx'; this.clouds = new NukeClouds(G.renderer, G.sky); G.pipeline.nuke = this.clouds;
    this.show = new BlastShow({ sky: G.sky, pipeline: G.pipeline, nuke: this.clouds }); this.show.stepped = true; this.bodies = new Bodies(this.group); this.beams = new Beams(this.fxGroup); this.shots = []; this.later = []; this.burst = new Burst(G); this.views = []; this.puffs = []; this.cpuMs = 0; this.boomT = 0;
    this.tools = { nuke: { press: c => this.aimNuke(c) }, arsenal: { press: c => this.aim(c) } };
  }
  sea(x, z) { return this.G.ocean.heightAt(x, z); }
  /** What a body in flight meets: ships and loose things, houses, vehicles, monsters. The land is asked for separately (it lies under the sea). */
  meet(p, u, l, under) { let h = this.G.world.raycast(p, u, l); if (under) return h; const S = this.G.solids; if (S?.providers) for (const q of S.providers) { if (!q.raycast || q.id === 'person') continue; const k = S._try(q, 'raycast', p, u, h ? h.dist : l, null); if (k && k.dist < (h ? h.dist : l)) h = k; } return h; }
  after(t, fn) { if (this.later.length < 200) this.later.push({ t, fn }); }
  toast(s) { this.G.hud?.toast?.(s); }

  // ------------------------------------------------------------------------------------------------ nuclear
  /** Past the reach of the pointer ray (3 km): the sea or land out to 12 km. */
  far(c) { if (c.hit || !(c.d[1] < -.002) || c.o[1] < 0) return c; const t = c.o[1] / -c.d[1]; if (t < 12000) c.hit = { point: [c.o[0] + c.d[0] * t, 0, c.o[2] + c.d[2] * t], dist: t, normal: [0, 1, 0], sea: true }; return c; }
  aimNuke(c) { this.far(c); if (!c.hit) { this.toast('Point at the sea, a ship or land'); return; } this.launch('nuke:' + (c.kind || 'airburst'), c.hit.point, { power: c.power, from: c.o, hit: c.hit }); }
  /** Blast now. Returns the BlastShow entry ({front, cloud}). */
  detonate(o) {
    const G = this.G, W = G.world, kt = clamp(+o.yieldKt || 20, .001, 1e6), burst = o.burst || 'airburst', sea = this.sea(o.x, o.z), gnd = G.terrain?.heightAt?.(o.x, o.z) ?? -100, land = gnd > sea ? 1 : 0, base = Math.max(sea, gnd);
    const y = o.y ?? burstHeight(kt, burst), pos = [o.x, base + (burst === 'underwater' && land ? 2 : y), o.z], kind = burst === 'underwater' && land ? 'surface' : burst;
    const e = this.show.detonate({ x: o.x, z: o.z, sea: base, y: kind === burst ? y : 2, yieldKt: kt, burst: kind, land, humid: clamp(.55 + env.cloudCover * .6, .4, 1.1), life: o.life }); (W.fronts ||= []).push(e.front); e.front.show = e;
    const ev = W.emit('nuke', pos, Math.cbrt(kt)) || W.events[W.events.length - 1]; if (ev && ev.type === 'nuke') { ev.yieldKt = kt; ev.burst = kind; }
    const k = Math.cbrt(kt / 20); if (!land && kind === 'underwater') { const f = makeFront({ x: o.x, y: sea + y, z: o.z, yieldKt: kt, burst: 'surface', minP: 400 }); f.water = true; f.r = 4; f.rMax = 2600 * k; f.fixed = 1480; f.duration = .12; f.peakAt = r => Math.min(6e6, 4.2e5 * Math.pow(420 * k / Math.max(r, 5), 1.9)); f.heatAt = () => 0; W.fronts.push(f); }
    this.burst.start(e.front, kind, kt, !!land, sea, y, Math.max(1, sea - gnd));
    if (kind !== 'airburst') { const c = G.camera.position, d = len(c.x - pos[0], c.y - pos[1], c.z - pos[2]); this.jolt(clamp(500 * k / (d + 200), 0, .8)); }
    return e;
  }
  jolt(a) { const r = this.G.rig; if (r && a > .01) r.shakeAmt = Math.min(1.2, Math.max(r.shakeAmt || 0, a)); }
  // ------------------------------------------------------------------------------------------------ fronts
  _fronts(dt) {
    const W = this.G.world, F = W.fronts || (W.fronts = []); this.show._advance(dt); const c = this.G.camera.position;
    for (let i = F.length - 1; i >= 0; i--) {
      const f = F[i]; if (f.gone) { F.splice(i, 1); continue; } if (!f.told) { f.told = true; if (!f.water && f.peakAt) { const s = W.emit('shock', [f.x, f.y || 0, f.z], Math.cbrt(f.yieldKt || .001)); if (s) { s.radius = f.rMax || 0; s.yieldKt = f.yieldKt || 0; s.time = W.time; s.front = f; } } }
      if (!f.show) { f.prevR = f.r; f.t = (f.t || 0) + dt; const v = f.fixed || f.speed || 343; f.r += v * dt; const p = +f.peakAt?.(f.r) || 0; if (f.r > (f.rMax || 1e5) || p < 350 || !isFinite(f.r)) f.done = true; if (!f.view && !f.water && !f.fixed) { f.view = { x: f.x, y: f.y, z: f.z, r: 0, look: 0 }; this.addView(f.view); } if (f.view) { f.view.r = f.r; f.view.look = f.done ? 0 : Math.min(1, Math.sqrt(p / 14000)); if (f.done) this.dropView(f.view); } }
      if (f.done) f.gone = true; W.shock?.(f, f.prevR, f.r, dt);
      const d = len(c.x - f.x, c.y - f.y, c.z - f.z); if (d >= f.prevR && d < f.r) { const p = f.peakAt(d) * (f.water ? .1 : 1); this.jolt(clamp(Math.pow(p / 14000, .6), 0, 1.2)); }
    }
  }
  addView(v) { this.G.pipeline.fronts.push(v); this.views.push(v); }
  dropView(v) { let i = this.G.pipeline.fronts.indexOf(v); if (i >= 0) this.G.pipeline.fronts.splice(i, 1); i = this.views.indexOf(v); if (i >= 0) this.views.splice(i, 1); }
  /** Bent-air ring of an ordinary explosion: picture only. */
  ring(x, y, z, r) { if (this.puffs.length >= 3) return; const v = { x, y, z, r: r * .5, look: 0 }; this.addView(v); this.puffs.push({ v, r, t: 0 }); }
  _rings(dt) { for (let i = this.puffs.length - 1; i >= 0; i--) { const q = this.puffs[i]; q.t += dt; q.v.r += (343 + 900 * Math.exp(-q.t * 25)) * dt; q.v.look = .6 * Math.min(1, (q.r * 4 / q.v.r) ** 1.7); if (q.v.look < .06) { this.dropView(q.v); this.puffs.splice(i, 1); } } }
  /** Conventional blast wave that also reaches things outside the charge radius. tnt in tonnes. */
  wave(p, tnt, o = {}) { const kt = tnt / 1000, f = makeFront({ x: p[0], y: p[1], z: p[2], yieldKt: kt, burst: 'surface', minP: 500 }); f.speed = 600; f.duration = o.duration; f.heatAt = () => 0; f.r = Math.max(2, 3 * Math.cbrt(tnt)); const g = o.gain || 1.67; f.peakAt = r => Math.min(1.6e5, makePeak(r / g, tnt)); // close in, world.explode has done the tearing
    (this.G.world.fronts ||= []).push(f); return f; }

  // ------------------------------------------------------------------------------------------------ arsenal
  aim(c) { this.far(c); if (!c.hit) { this.toast('Point at the sea, a ship or land'); return; } this.launch(c.kind || 'moab', c.hit.point, { power: c.power, from: c.o, dir: c.d, hit: c.hit }); }
  shot(o) { if (this.shots.length >= 90) return null; const s = { shape: BOMB, p: [0, 0, 0], v: [0, 0, 0], g: 9.8, size: 1, t: 0, wait: 0, max: 30, em: null, hide: false, ...o }; if (s.trail) s.em = this.G.effects.addEmitter({ kind: s.trail, pos: s.p, dir: [-s.v[0], -s.v[1], -s.v[2]], rate: 0, size: s.trailSize || .6 }); this.shots.push(s); return s; }
  /** Bomb dropped so that it lands on q after t seconds. */
  drop(q, t, o = {}) { const vx = o.vx || 0, vz = o.vz || 0, vy = o.vy ?? -60, g = 9.8; return this.shot({ p: [q[0] - vx * t, q[1] - vy * t + g * t * t / 2, q[2] - vz * t], v: [vx, vy, vz], ...o }); }
  launch(kind, q, o = {}) {
    const s = clamp(Number.isFinite(o.power) ? o.power : 1, .05, 5000), G = this.G, W = G.world, k = Math.cbrt(s), from = o.from || G.camera.position.toArray(), sea = this.sea(q[0], q[2]); let ax = q[0] - from[0], az = q[2] - from[2]; const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
    const boom = (p, r, pw = 1) => W.explode(p, Math.min(r, 150), pw);
    if (kind.startsWith('nuke')) {
      if (this.clouds.list.length >= 3) this.toast('Oldest cloud cleared to make room'); const burst = kind.split(':')[1] || 'airburst', kt = Number.isFinite(o.power) ? clamp(o.power, .1, 1e6) : 20, h = burst === 'airburst' ? burstHeight(kt, burst) : 0; q = [q[0], Math.max(sea, G.terrain.heightAt(q[0], q[2])) + h, q[2]]; W.emit('launch', q, 1);
      this.drop(q, 2.4, { vy: -170, size: 2.6, at: h ? q[1] : null, trail: 'steam', hit: s2 => { if (burst === 'underwater') { G.effects.handle({ type: 'splash', pos: [q[0], sea, q[2]], strength: 3 }); this.after(1.3, () => this.detonate({ x: q[0], z: q[2], yieldKt: kt, burst })); } else this.detonate({ x: s2.p[0], z: s2.p[2], yieldKt: kt, burst }); } }); return;
    }
    switch (kind) {
      case 'moab': this.drop([q[0], q[1] + 9 * k, q[2]], 2.2, { vy: -120, size: 2.8, at: q[1] + 9 * k, vx: ax * 20, vz: az * 20, hit: b => { boom(b.p, 25 * k, 1.4); this.wave(b.p, 11 * s); this.mush(b.p, .011 * s, 1.5); G.substances?.heat?.({ pos: b.p, radius: 30 * k, joulesPerCm2: 40 }); this.jolt(clamp(160 * k / (al + 60), 0, 1)); } }); break;
      case 'thermobaric': this.drop([q[0], q[1] + 7, q[2]], 2, { vy: -120, size: 2, at: q[1] + 7, hit: b => { const p = b.p.slice(), r = 24 * k; for (let i = 0; i < 26; i++) { const a = R() * 6.283, w = Math.sqrt(R()) * r * .8; G.substances?.gas?.fog?.(p[0] + Math.cos(a) * w, p[1] + rr(-5, 3), p[2] + Math.sin(a) * w, 5 * k, p[1] - 7); } W.emit('splash', [p[0], sea, p[2]], .3);
        this.after(.55, () => { boom(p, 20 * k, 1.1); for (let i = 0; i < 6; i++) this.after(.02 + i * .03, () => { const a = i * 1.047 + R(); boom([p[0] + Math.cos(a) * r * .7, p[1] - 3, p[2] + Math.sin(a) * r * .7], 9 * k, .7); }); this.wave(p, 6 * s, { duration: .25 }); G.substances?.heat?.({ pos: p, radius: r * 1.3, joulesPerCm2: 120 }); this.jolt(clamp(120 * k / (al + 60), 0, 1)); }); } }); break;
      case 'cluster': this.drop([q[0], q[1] + 130, q[2]], 1.3, { vy: -120, size: 1.7, at: q[1] + 130, vx: ax * 40, vz: az * 40, hit: b => { G.effects.handle({ type: 'impact', pos: b.p, strength: 1.5, normal: [0, 1, 0] }); const n = Math.round(clamp(30 * Math.sqrt(s), 12, 44)); for (let i = 0; i < n; i++) { const a = R() * 6.283, w = Math.sqrt(R()) * 20 * k; this.shot({ shape: SHELL, size: .9, p: b.p.slice(), v: [Math.cos(a) * w + rr(-1, 1), -48 + rr(-9, 9), Math.sin(a) * w + rr(-1, 1)], cold: true, hit: c => boom(c.p, rr(2.2, 3.4), 1) }); } } }); break;
      case 'bunker': this.drop(q, 2, { vy: -260, size: 1.8, hit: (b, h) => { const l = len(...b.v), d = b.v.map(x => x / l), r = 11 * k; if (h?.vessel) { W.strike({ pos: h.point, dir: d, energy: 2.6e8 * s, impulse: 2e6 * s, radius: .8, mat: 'steel' }); const p = [h.point[0] + d[0] * 11 * k, h.point[1] + d[1] * 11 * k, h.point[2] + d[2] * 11 * k]; W.emit('tear', h.point, 1.5); this.after(.28, () => { boom(p, r, 2.4); this.jolt(clamp(60 * k / (al + 40), 0, .8)); }); } else if (h && h.kind) { const c = h.kind === 'building' ? G.city : null, e = Math.min(11 * k, Math.max(2, h.point[1] - G.terrain.heightAt(h.point[0], h.point[2]) - 1.5)), p = [h.point[0] + d[0] * e, h.point[1] + d[1] * e, h.point[2] + d[2] * e]; if (c) c.through(h.point, d, e, .8); else G.solids.strike({ pos: h.point, dir: d, energy: 2.6e8 * s, impulse: 2e6 * s, radius: .8, mat: 'steel' }, h); W.emit('tear', h.point, 1); this.after(.28, () => { boom(p, r * 1.15, 2.4); this.jolt(clamp(60 * k / (al + 40), 0, .8)); }); } else { W.emit('splash', [b.p[0], sea, b.p[2]], 2.5); this.after(.35, () => boom([b.p[0], b.p[1] - (h ? .5 : 9), b.p[2]], r * 1.2, 1.6)); } } }); break;
      case 'carpet': { const n = 14, gx = -az, gz = ax; for (let i = 0; i < n; i++) { const e = (i - n / 2) * 21, j = e ? 5 : 1, w = [q[0] + gx * e + rr(-j, j), q[1], q[2] + gz * e + rr(-j, j)]; this.drop(w, 2.2, { vy: -110, vx: gx * 70, vz: gz * 70, wait: i * .13, size: 1.2, hit: b => boom(b.p, rr(7.5, 9.5) * k, 1) }); } break; }
      case 'firebomb': { const gx = -az, gz = ax; for (let i = 0; i < 5; i++) { const e = (i - 2) * 16; this.drop([q[0] + gx * e, q[1], q[2] + gz * e], 1.8, { vy: -70, vx: gx * 60, vz: gz * 60, wait: i * .16, size: 1.3, hit: (b, h) => { const N = h?.normal || [0, 1, 0], p = [b.p[0] + N[0], b.p[1] + 1.5 + N[1], b.p[2] + N[2]]; G.effects.explosion(p[0], p[1], p[2], 5 * k); if (h?.kind === 'building') G.city?.damage?.(h.point, 2.4 * k, .55); else if (h?.kind && h.kind !== 'ground') G.solids?.strike?.({ pos: h.point, dir: [0, -1, 0], energy: 2e5 * s, impulse: 4e3, radius: .6, mat: 'steel' }, h); G.fire?.ignite?.(p, 5 * k, 1); W.emit('ignite', p, 1.6); G.substances?.spill?.(p, 'napalm', 2.2 * s); G.substances?.heat?.({ pos: b.p, radius: 9 * k, celsius: 850, rate: .7 }); this.after(.15, () => G.substances?.ignite?.(b.p, 6 * k)); } }); } break; }
      case 'shells': for (let i = 0; i < 9; i++) { const g = i / 3 | 0, t = 3.2, w = [q[0] + gauss() * 11, q[1], q[2] + gauss() * 11], bx = -ax * .35 - az, bz = -az * .35 + ax, bl = Math.hypot(bx, bz); this.drop(w, t, { shape: SHELL, size: 1.9, vx: bx / bl * 430, vz: bz / bl * 430, vy: -185, wait: g * .9 + (i % 3) * .07, trail: 'steam', trailSize: .35, hit: (b, h) => { const l = len(...b.v), d = b.v.map(x => x / l); if (h?.vessel) { W.strike({ pos: h.point, dir: d, energy: 1e8 * s, impulse: 7e5, radius: .5, mat: 'steel' }); this.after(.035, () => boom([h.point[0] + d[0] * 5, h.point[1] + d[1] * 5, h.point[2] + d[2] * 5], 6.5 * k, 1.5)); } else if (h && !h.ground) { G.solids?.strike?.({ pos: h.point, dir: d, energy: 6e6 * s, impulse: 7e5, radius: .5, mat: 'steel' }, h); this.after(.035, () => boom([h.point[0] + d[0] * 2.5, h.point[1] + d[1] * 2.5, h.point[2] + d[2] * 2.5], 7.5 * k, 1.4)); } else boom([b.p[0], b.p[1] - (h?.ground ? 0 : 5), b.p[2]], 7.5 * k, 1.2); } }); } W.emit('gun', from, 1); break;
      case 'railgun': { const d = o.dir || [q[0] - from[0], q[1] - from[1], q[2] - from[2]], l = len(...d) || 1, u = d.map(x => x / l); let hit = o.hit; const holes = []; for (let n = 0; n < 5 && hit && hit.kind && !hit.vessel && !hit.prop && hit.kind !== 'ground'; n++) { const p = hit.point; holes.push(p); let e = null; if (hit.kind === 'building') e = G.city?.through?.(p, u, 70, .7 * k); else G.solids?.strike?.({ pos: p, dir: u, energy: 3e7 * s, impulse: 6e4 * s, radius: .45 * k, mat: 'steel' }, hit); const at = e || [p[0] + u[0] * 6, p[1] + u[1] * 6, p[2] + u[2] * 6]; if (e) holes.push(e); q = [at[0] + u[0] * 900, at[1] + u[1] * 900, at[2] + u[2] * 900]; hit = this.meet([at[0] + u[0], at[1] + u[1], at[2] + u[2]], u, 900); const g = G.solids?.rayGround?.(at, u, hit ? hit.dist : 900) ?? -1; if (g >= 0) { q = [at[0] + u[0] * g, at[1] + u[1] * g, at[2] + u[2] * g]; hit = this.sea(q[0], q[2]) > q[1] ? null : { point: q, ground: true }; } else if (hit) q = hit.point; } for (const w of holes) W.emit('impact', w, 2.2, u.map(v => -v)); const a = [from[0] + u[0] * 2 - u[2] * .8, from[1] + u[1] * 2 + 1.2, from[2] + u[2] * 2 + u[0] * .8], h = hit, far = h?.vessel ? 45 : 0, e = [q[0] + u[0] * far, q[1] + u[1] * far, q[2] + u[2] * far]; this.beams.add(a, e, .16 * k, .75, 90, 130, 260);
        for (let i = 0; i < 40; i++) { const t = i / 40, w = Math.min(al, 500) * t; G.effects._glow(a[0] + u[0] * w, a[1] + u[1] * w, a[2] + u[2] * w, rr(.2, .7), .1, .6, 3, 4.5, 9); }
        if (h?.vessel) { W.strike({ pos: h.point, dir: u, energy: 4.5e8 * s, impulse: 4e5 * s, radius: .45 * k, mat: 'steel' }); W.cut([h.point[0] - u[0], h.point[1] - u[1], h.point[2] - u[2]], e, .75 * k); G.substances?.heat?.({ pos: h.point, radius: 3 * k, celsius: 1300, rate: .9 }); const x = W.raycast([e[0] + u[0] * 60, e[1] + u[1] * 60, e[2] + u[2] * 60], u.map(v => -v), 110, true), t = x ? x.point : e; for (const w of [h.point, t]) { W.emit('impact', w, 2.6, w === t ? u : u.map(v => -v)); W.emit('tear', w, 1); } } else if (h?.prop) { boom(q, 2.5, 1); } else { W.emit('splash', [q[0], sea, q[2]], 3.5); if (h?.ground) boom(q, 4 * k, 1); }
        W.emit('gun', a, .8); this.jolt(.45); break; }
      case 'cruise': { if (G.solids?.raycast) { /* comes in over the side where no other house stands in the last hundred metres */ const X = ax, Z = az; for (const a of [0, .4, -.4, .8, -.8, 1.3, -1.3, 1.9, -1.9]) { const c = Math.cos(a), i = Math.sin(a), u = X * c - Z * i, w = X * i + Z * c, P0 = [q[0] - u * 108, q[1] + 48, q[2] - w * 108], l = len(q[0] - P0[0], q[1] - P0[1], q[2] - P0[2]), hh = G.solids.raycast(P0, [(q[0] - P0[0]) / l, (q[1] - P0[1]) / l, (q[2] - P0[2]) / l], l - 3); if (!hh || hh.dist > l - 5) { ax = u; az = w; break; } } } const run = clamp(al * .8, 260, 1100), sx = q[0] - ax * run + az * 60, sz = q[2] - az * run - ax * 60, dx = q[0] - sx, dz = q[2] - sz, L = Math.hypot(dx, dz), v = 210; this.shot({ shape: MISSILE, size: 1.25, g: 0, p: [sx, (G.city?.near?.(sx, sz, 30) || []).reduce((y, o) => o.gone ? y : Math.max(y, o.y + o.top + 4), Math.max(this.sea(sx, sz), G.terrain.heightAt(sx, sz)) + 9), sz], v: [dx / L * v, 0, dz / L * v], trail: 'steam', trailSize: .8, max: 12, guide: (b, dt) => { const X = q[0] - b.p[0], Zz = q[2] - b.p[2], D = Math.hypot(X, Zz) || 1; let vy; if (D > 210) { let y = Math.max(this.sea(b.p[0], b.p[2]), 0); for (let e = 0; e < 5; e++) { const x = b.p[0] + X / D * e * 45, z = b.p[2] + Zz / D * e * 45; y = Math.max(y, G.terrain.heightAt(x, z)); if (D - e * 45 > 60) for (const o of G.city?.near?.(x, z, 24) || []) if (!o.gone) y = Math.max(y, o.y + o.top + 5); } vy = clamp((y + 7 - b.p[1]) * 2.5, -90, 130); } else if (D > 110) vy = 95; else vy = (q[1] - b.p[1]) / D * v; const kk = Math.min(1, dt * 7); b.v[0] += (X / D * v - b.v[0]) * kk; b.v[2] += (Zz / D * v - b.v[2]) * kk; b.v[1] += (vy - b.v[1]) * Math.min(1, dt * (D > 110 ? 4 : 14)); G.ocean.disturb?.(b.p[0], b.p[2], 2, -.05); }, hit: (b, h) => { const l = len(...b.v), d = b.v.map(x => x / l); if (h?.vessel) W.strike({ pos: h.point, dir: d, energy: 6e7 * s, impulse: 1.5e6, radius: .7, mat: 'steel' }); else if (h?.kind === 'building') G.city?.through?.(h.point, d, 6, .8); boom([b.p[0] + d[0] * 4, b.p[1] + d[1] * 4, b.p[2] + d[2] * 4], 13 * k, 1.5); this.wave(b.p, .6 * s); this.jolt(clamp(60 * k / (al + 40), 0, .8)); } }); W.emit('launch', [sx, 9, sz], 1); break; }
      case 'depth': { const gx = -az, gz = ax, dep = -G.terrain.heightAt(q[0], q[2]); if (dep < 3) { this.toast('Depth charges need water'); return; } for (let i = 0; i < 3; i++) { const e = (i - 1) * 18, X = q[0] + gx * e, Zz = q[2] + gz * e, D = Math.min(dep - 1, 13 + i * 1.5); const V = o.hit?.vessel, w = V ? V.bp.nz * V.bp.cell * .5 + 9 : 0, P = V ? V.bp.draft + 7 : D, X0 = X - ax * w, Z0 = Zz - az * w; this.drop([X0, sea, Z0], 1.2, { vy: -18, size: 1, wait: i * .35, hit: () => { W.emit('splash', [X0, sea, Z0], 1.6); this.shot({ size: 1, g: 0, p: [X0, sea - 1, Z0], v: [ax * w / P * 9, -9, az * w / P * 9], under: true, at: sea - Math.min(P, dep - 1), hit: c => { boom(c.p, 13 * k, 1.5); this.jolt(clamp(40 * k / (al + 40), 0, .6)); } }); } }); } break; }
      case 'emp': { const y = 900, p = [q[0], y, q[2]], rad = 2200 * k; this.after(.2, () => { G.effects._glow(p[0], p[1], p[2], .5, 200, 900, 500, 640, 1000); G.effects._glow(p[0], p[1], p[2], 5, 300, 1500, 1.6, 1.1, 3.2); this.pulse = { t: 0, x: p[0], y, z: p[2] }; G.city?.lightsOff?.([q[0], q[2]], Math.min(rad, 1400), 45 * k); W.emit('lightning', p, 1.2); let n = 0; for (const V of W.vessels) { const b = V.bodies.find(x => x.alive); if (!b || V.hull?.ice || Math.hypot(b.pos[0] - q[0], b.pos[2] - q[2]) > rad) continue; n++; V.throttle = 0; if (G.disasters?.blackout) G.disasters.blackout(V, 45 * k); else V.power = 0; this.sparks(V, b); } if (!n) this.toast('Nothing within reach'); }); break; }
      case 'rod': { const t = .55, v = 3000, tx = ax * .18, tz = az * .18, l = Math.hypot(tx, 1, tz), d = [tx / l, -1 / l, tz / l], a = [q[0] - d[0] * 7000, q[1] - d[1] * 7000, q[2] - d[2] * 7000]; this.shot({ shape: ROD, size: 2, g: 0, wait: t, p: [q[0] - d[0] * 2600, q[1] - d[1] * 2600, q[2] - d[2] * 2600], v: d.map(x => x * v), max: 3, hit: (b, h) => { this.beams.add(a, b.p, 1.5 * k, 2.6, 260, 150, 70);
        for (let i = 0; i < 90; i++) { const w = i * i * .16; this.G.effects._glow(b.p[0] - d[0] * w, b.p[1] - d[1] * w, b.p[2] - d[2] * w, rr(.4, 1.6), rr(1, 2), rr(3, 6), 14, 6, 2); } if (h?.vessel) { W.strike({ pos: h.point, dir: d, energy: 4e10 * s, impulse: 6e6 * s, radius: 1.6 * k, mat: 'steel' }); W.cut([h.point[0] - d[0] * 3, h.point[1] - d[1] * 3, h.point[2] - d[2] * 3], [h.point[0] + d[0] * 60, h.point[1] + d[1] * 60, h.point[2] + d[2] * 60], 2.4 * k); } else if (h?.kind === 'building') { G.city?.through?.(h.point, d, 260, 2.2 * k); const g = G.terrain.heightAt(h.point[0], h.point[2]); this.after(.05, () => boom([h.point[0], g + 1, h.point[2]], 24 * k, 2)); }
        boom([b.p[0], b.p[1], b.p[2]], 17 * k, 2); if (!h?.ground && !(G.terrain.heightAt(q[0], q[2]) > sea)) this.after(.06, () => { boom([q[0], sea - 7, q[2]], 24 * k, 2); const h = G.ocean.addWave?.({ kind: 'hole', x: q[0], z: q[2], height: 9 * k, width: 42 * k }); if (h) crest(G.waterFx, q[0], q[2], h, 42 * k, (t, fn) => this.after(t, fn)); }); this.wave(b.p, 40 * s); this.jolt(clamp(260 * k / (al + 80), 0, 1.2)); } }); break; }
    }
  }
  sparks(V, b) { for (let i = 0; i < 9; i++) this.after(rr(0, 1.6), () => { if (!b.alive || !this.G.world.vessels.includes(V)) return; const m = b.matrix, x = rr(b.min[0], b.max[0]) * .8, y = rr(b.min[1] * .3 + b.max[1] * .7, b.max[1]), z = rr(b.min[2], b.max[2]) * .7; this.G.effects.handle({ type: 'impact', pos: [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]], strength: .6, normal: [0, 1, 0] }); }); }
  /** Small mushroom of dark fuel smoke after a very large conventional charge. */
  mush(p, kt, scale) { if (this.clouds.list.length >= 2) return; const sea = Math.max(this.sea(p[0], p[2]), this.G.terrain.heightAt(p[0], p[2])); this.show.detonate({ x: p[0], z: p[2], sea, y: Math.max(1, p[1] - sea), yieldKt: kt, burst: 'surface', land: .8, humid: 0, cloudScale: scale, life: 50, fuel: .8, look: 0, slow: 1.4 }); }

  // ------------------------------------------------------------------------------------------------ frame
  step(dt) {
    const t0 = performance.now(); if (this.later.length) for (let i = 0; i < this.later.length;) { const q = this.later[i]; if ((q.t -= dt) <= 0) { this.later.splice(i, 1); q.fn(); } else i++; }
    if (this.shots.length) this._shots(dt); if ((this.G.world.fronts?.length) || this.show.list.length) this._fronts(dt); this.burst.step(dt); this.cpuStep = performance.now() - t0;
  }
  _shots(dt) {
    const W = this.G.world, L = this.shots; let fired = 0;
    for (let i = L.length - 1; i >= 0; i--) {
      const s = L[i]; if (s.wait > 0) { s.wait -= dt; continue; } s.t += dt; if (s.guide) s.guide(s, dt); s.v[1] -= s.g * dt; const d = len(...s.v), D = d * dt; if (s.em) { s.em.rate = 1.4; s.em.pos.fromArray(s.p); s.em.dir.set(-s.v[0], -s.v[1], -s.v[2]); }
      let hit = null, done = s.t > s.max; const u = [s.v[0] / d, s.v[1] / d, s.v[2] / d]; if (d > 0) hit = this.meet(s.p, u, D + .3, s.under); const n = [s.p[0] + s.v[0] * dt, s.p[1] + s.v[1] * dt, s.p[2] + s.v[2] * dt], sea = this.sea(n[0], n[2]), g = this.G.terrain.heightAt(n[0], n[2]), wall = s.under ? g : Math.max(sea, g);
      if (hit) { s.p = hit.point.slice(); done = true; } else if (s.at != null && n[1] <= s.at) { const f = clamp((s.p[1] - s.at) / Math.max(1e-6, s.p[1] - n[1]), 0, 1); s.p = s.p.map((a, k) => a + (n[k] - a) * f); done = true; } else if (n[1] < wall) { const f = clamp((s.p[1] - wall) / Math.max(1e-6, s.p[1] - n[1]), 0, 1); s.p = s.p.map((a, k) => a + (n[k] - a) * f); if (g >= sea) hit = { point: s.p, normal: [0, 1, 0], ground: true }; done = true; } else s.p = n;
      if (done) { if (fired >= 3 && s.t <= s.max) { s.v = u.map(x => x * .01); s.hide = true; continue; } fired++; const at = L.indexOf(s); if (at >= 0) L.splice(at, 1); s.em?.remove(); if (s.hide) { s.v = u.map(x => x * 50); } if (s.t <= s.max || s.guide) s.hit?.(s, hit); }
    }
  }
  update(dt, camera) {
    const t0 = performance.now(); this.show.update(dt, camera); this.bodies.write(this.shots); if (dt > 0) { this.beams.update(dt); if (this.puffs.length) this._rings(dt); }
    if (this.pulse) { const q = this.pulse, f = this.G.pipeline.flash; q.t += dt; if (q.t > .6 || this.show.list.length) { this.pulse = null; if (!this.show.list.length) f.k = 0; } else { f.x = q.x; f.y = q.y; f.z = q.z; f.r = .7; f.g = .8; f.b = 1; f.k = 2.2 * Math.exp(-q.t * 11); } }
    this.cpuMs += (performance.now() - t0 + (dt > 0 ? this.cpuStep || 0 : 0) - this.cpuMs) * .1;
  }
  handle(ev) { if (ev.type === 'explosion' && ev.pos && ev.strength > .7) { const c = this.G.camera.position; if (ev.pos[1] > this.sea(ev.pos[0], ev.pos[2]) - 1 && len(c.x - ev.pos[0], c.y - ev.pos[1], c.z - ev.pos[2]) < 1600) this.ring(ev.pos[0], ev.pos[1], ev.pos[2], ev.radius || ev.strength * 8); } }
  /** Tests: t seconds further, without the physics of the seconds between. */
  seek(t) { this.show.seek(t, this.G.camera); }
  clear() {
    for (const s of this.shots) try { s.em?.remove(); } catch {} this.burst.clear(); this.shots.length = this.later.length = this.puffs.length = this.views.length = 0; this.pulse = null; if (this.G.world?.fronts) this.G.world.fronts.length = 0; this.show.clear(); this.G.sky.clearShock?.(); this.beams.clear(); this.bodies.write(this.shots); this.G.pipeline.cut?.();
  }
}
const gauss = () => (R() + R() + R() - 1.5) * 1.4;
/** Peak overpressure (Pa) of t tonnes of TNT at r metres: Sadovsky's formula. */
export function makePeak(r, t) { const m = Math.cbrt(t * 1000), z = m / Math.max(r, m * .25); return 98066.5 * (.84 * z + 2.7 * z * z + 7 * z * z * z); }
export async function create(G) { const w = new Weapons(G); if (G.sky.clouds) G.sky.clouds.depth = G.pipeline.depthTexture; // clouds behind ships and hills are not traced
  (G.pipeline.jobs ||= []).push(() => w.clouds.compileAsync()); (G.pipeline.later ||= []).push(camera => { try { w.clouds.warm(camera, G.pipeline.depthTexture, G.pipeline.p.sea, G.pipeline.rtLit); } catch (e) { console.warn('nuke shaders: ' + e.message); } // the weather clouds lit by a fireball are another path through their shader: let the driver see it before the first flash
    const s = G.sky, c = camera.position; if (!s.clouds?.render) return; s.clouds.setSize(G.pipeline.width, G.pipeline.height); s.setBlast(c.x, 600, c.z - 1500, 1e10, 1, 1, 1, 100); s.addShock({ x: c.x, y: 600, z: c.z - 1500, r: 900, strength: 1 }); s._shocks(0); s._blast(camera); for (let i = 0; i < 3; i++) s.clouds.render(camera, null); s.setBlast(0, 0, 0, 0, 1, 1, 1, 1); s.clearShock(); s._shocks(0); s.refresh(); G.pipeline.cut(); }); return w; }
