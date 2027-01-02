// Tools that shape the land by hand (toolbar group 'terrain'), and the link from explosions to craters. The work itself is in edits.js.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { shared } from './material.js';
import { Tracks } from './beach.js';
import { RES, CELL, ORIGIN_X, ORIGIN_Z, SIZE } from './layout.js';
const icon = p => `<path d="${p}"/>`;
const size = (def, max = 160) => ({ label: 'Brush size', min: 4, max, def, unit: 'm', log: true });
export const TOOLS = [
  { id: 'land', name: 'Shape land', group: 'terrain', icon: icon('M3 19h18M4 16l5-8 4 5 2-3 5 6'), power: size(30), kinds: [['raise', 'Raise', 'Hold to pull the ground up'], ['lower', 'Lower', 'Hold to press it down, below the sea it floods'], ['smooth', 'Smooth', 'Hold to soften edges'], ['flatten', 'Flatten', 'Levels everything to the height where you began'], ['ridge', 'Mountain ridge', 'Hold and drag to grow a rocky range'], ['channel', 'Dig channel', 'Drag to cut a waterway deep enough for boats']], hint: 'Hold on the ground and drag' },
  { id: 'landform', name: 'Landforms', group: 'terrain', icon: icon('M3 20h18M6 20l4-11h4l4 11M10 9l1-4M14 9l1-3'), power: size(110, 420), kinds: [['volcano', 'Volcano', 'A cone with a crater grows out of land or sea'], ['island', 'Island', 'Sand, palms and a green middle rise from the sea'], ['crater', 'Crater', 'An impact hole with a raised rim']], hint: 'Click a spot, on land or at sea' },
  { id: 'landpaint', name: 'Paint ground', group: 'terrain', icon: icon('M4 20c4 0 3-4 6-5l8-10 2 2-9 9c0 3-3 5-7 4z'), power: size(24), kinds: [['sand', 'Sand'], ['grass', 'Mown grass'], ['wild', 'Wild growth'], ['rock', 'Rock'], ['trees', 'Plant trees', 'Broadleaf trees and undergrowth'], ['palms', 'Plant palms', 'Three kinds of palm']], hint: 'Hold on the ground and drag' },
];
const COVER = { sand: { lawn: 0, paved: 0, veg: 0, rock: 0, soil: 0, clean: 1 }, grass: { lawn: 1, paved: 0, veg: 0, rock: 0, soil: 0, clean: 1 }, wild: { lawn: 0, paved: 0, veg: 1, rock: 0, soil: 0, clean: 1 }, rock: { lawn: 0, paved: 0, veg: 0, rock: 1, soil: 0, clean: 1 } };
class Ring { // lies on the ground, drawn by the height texture itself
  constructor() {
    const n = 160, P = [], I = []; for (let i = 0; i <= n; i++) for (const s of [0, 1]) P.push(i / n * Math.PI * 2, s, 0); for (let i = 0; i < n; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); this.u = { ...env.u, uH: { value: null }, uC: { value: new THREE.Vector4(0, 0, 10, 0) }, uCol: { value: new THREE.Color(1, .8, .35) } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: `uniform sampler2D uH; uniform vec4 uC; varying float vS; void main(){ float w=.10+distance(cameraPosition.xz,uC.xy)*.0022; vS=position.y; float r=uC.z+(position.y-.5)*w*2.; vec2 p=uC.xy+vec2(cos(position.x),sin(position.x))*r; float h=max(textureLod(uH,(p-vec2(${ORIGIN_X}.,${ORIGIN_Z}.))/${SIZE}.,0.).r,0.)+.12+w*.5; gl_Position=projectionMatrix*viewMatrix*vec4(p.x,h,p.y,1.); }`, fragmentShader: 'varying float vS; uniform vec3 uCol; uniform vec4 uC; uniform float uNight; void main(){ float a=1.-abs(vS*2.-1.); gl_FragColor=vec4(uCol*mix(5.,.7,uNight),smoothstep(0.,.5,a)*(.55+.4*uC.w)); }' }));
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.name = 'landRing'; this.mesh.renderOrder = 20; this.t = 0;
  }
  show(T, x, z, r, on) { this.u.uH.value = T.heightTexture; this.u.uC.value.set(x, z, r, on ? 1 : 0); this.mesh.visible = true; this.t = .25; }
  update(dt) { if (this.mesh.visible && (this.t -= dt) <= 0) this.mesh.visible = false; }
}
/** earth thrown out of a crater: lumps on real arcs that come to rest on the ground and sink away */
class Clods {
  constructor(max = 420) {
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + .22 * Math.sin(x * 5.1 + z * 3.7) + .16 * Math.sin(y * 7.3 + x * 2.9); p.setXYZ(i, x * k, y * k * .8, z * k); } g.computeVertexNormals();
    this.max = max; this.n = 0; this.i = 0; this.d = new Float32Array(max * 12); this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: .96 }), max); this.mesh.name = 'clods'; this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.count = 0; this.mesh.visible = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.setColorAt(0, new THREE.Color(1, 1, 1)); this.live = 0;
  }
  throw(T, x, z, R) {
    const n = Math.min(150, 14 + R * 9 | 0), h = T.heightAt(x, z), wet = h < -.5, sand = T.maskAt(x, z, 1) < 60 && T.coverAt(x, z, 0) < 80 && T.coverAt(x, z, 1) < 80, C = new THREE.Color(); if (wet && h < -4) return;
    for (let q = 0; q < n; q++) { const i = this.i++ % this.max, o = i * 12, D = this.d, a = Math.random() * 6.283, e = .75 + .6 * Math.random(), v = Math.sqrt(9.81 * R) * (.7 + 1.1 * Math.random()), w = Math.random() * R * .4; D.set([x + Math.cos(a) * w, h + .3, z + Math.sin(a) * w, Math.cos(a) * v * Math.cos(e), v * Math.sin(e), Math.sin(a) * v * Math.cos(e), Math.min(.65, .035 + R * .022) * (.35 + Math.random() ** 3 * 1.6), 9 + 8 * Math.random(), Math.random() * 6.283, (Math.random() - .5) * 14, 0, 0], o); const k = .6 + .6 * Math.random(); this.mesh.setColorAt(i, sand ? C.setRGB(.42 * k, .35 * k, .25 * k) : C.setRGB(.115 * k, .078 * k, .048 * k)); }
    this.n = Math.min(this.max, this.i); this.live = 1; this.mesh.count = this.n; this.mesh.visible = true; this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt, T, ocean) {
    if (!this.live || !(dt > 0)) return; const D = this.d, M = this.mesh.instanceMatrix.array; let live = 0;
    for (let i = 0; i < this.n; i++) { const o = i * 12, m = i * 16; if (D[o + 7] <= 0) { M.fill(0, m, m + 16); continue; } D[o + 7] -= dt; live++; const s = D[o + 6];
      if (!D[o + 10]) { D[o + 4] -= 9.81 * dt; D[o] += D[o + 3] * dt; D[o + 1] += D[o + 4] * dt; D[o + 2] += D[o + 5] * dt; D[o + 8] += D[o + 9] * dt; const g = T.heightAt(D[o], D[o + 2]); if (D[o + 1] < g + s * .4 && D[o + 4] < 0) { D[o + 1] = g + s * .4; if (D[o + 4] < -4) { D[o + 4] *= -.18; D[o + 3] *= .4; D[o + 5] *= .4; D[o + 9] *= .4; } else D[o + 10] = 1; } else if (g < -.3 && D[o + 1] < -.4) D[o + 7] = 0; }
      const k = s * Math.min(1, D[o + 7] / 1.5), a = D[o + 8], c = Math.cos(a) * k, n = Math.sin(a) * k, b = i * 1.7, cb = Math.cos(b), sb = Math.sin(b); M[m] = c * cb; M[m + 1] = n; M[m + 2] = c * sb; M[m + 3] = 0; M[m + 4] = -n * cb; M[m + 5] = c; M[m + 6] = -n * sb; M[m + 7] = 0; M[m + 8] = -sb * k; M[m + 9] = 0; M[m + 10] = cb * k; M[m + 11] = 0; M[m + 12] = D[o]; M[m + 13] = D[o + 1]; M[m + 14] = D[o + 2]; M[m + 15] = 1; }
    this.live = live; this.mesh.instanceMatrix.needsUpdate = true; if (!live) this.clear();
  }
  clear() { this.live = this.n = this.i = 0; this.mesh.count = 0; this.mesh.visible = false; }
}
export function create(G) {
  const clods = new Clods(), group = new THREE.Group(); group.add(clods.mesh);
  const T = () => G.terrain, ring = new Ring(), fxGroup = new THREE.Group(); fxGroup.add(ring.mesh); let stroke = null; const growing = [];
  /** where the brush touches: the land on the ray, else the sea bed under the sea it hits */
  const spot = c => { const o = c.o, d = c.d, t = G.solids.rayGround(o, d, 6000); if (t >= 0) return [o[0] + d[0] * t, o[2] + d[2] * t]; if (d[1] < -.003) { const s = -o[1] / d[1]; if (s > 0 && s < 6000) return [o[0] + d[0] * s, o[2] + d[2] * s]; } return null; };
  const sea = c => { const g = spot(c), o = c.o, d = c.d; if (d[1] < -.003 && o[1] > 0) { const s = -o[1] / d[1], x = o[0] + d[0] * s, z = o[2] + d[2] * s; if (s < 6000 && T().heightAt(x, z) < 0) return [x, z]; } return g; };
  const arr = v => Array.isArray(v) ? v : [v.x, v.y, v.z], fix = c => ({ ...c, o: arr(c.o), d: arr(c.d), r: Math.max(4, +c.power || 20) });
  function dab(c, dt) { // even spacing along the drag, so a fast stroke has no gaps
    const p = (c.kind === 'channel' ? sea : spot)(c), s = stroke; if (!p || !s) return; ring.show(T(), p[0], p[1], c.r, true); const [x0, z0] = s.at || p, L = Math.hypot(p[0] - x0, p[1] - z0), n = Math.min(7, Math.max(1, Math.ceil(L / (c.r * .3)))); for (let i = 1; i <= n; i++) s.fn(x0 + (p[0] - x0) * i / n, z0 + (p[1] - z0) * i / n, c, dt / n, L / n); s.at = p;
  }
  const shape = { press(c) { c = fix(c); const p = (c.kind === 'channel' ? sea : spot)(c); if (!p) return; const k = c.kind || 'raise', t = T(), level = k === 'channel' ? -4.5 : t.heightAt(p[0], p[1]);
      const cover = { ridge: { rock: 1, lawn: 0, paved: 0, veg: 0, edge: .4 }, channel: { veg: 0, lawn: 0, paved: 0, edge: .6 }, lower: { veg: 0, edge: .3 } }[k];
      stroke = { at: null, fn: (x, z, c, dt) => { const rate = Math.min(60, 3 + c.r * .22), amount = k === 'smooth' ? Math.min(1, dt * 14) : k === 'flatten' ? Math.min(1, dt * 5) : k === 'channel' ? Math.min(1, dt * 6) : rate * (k === 'ridge' ? 1.5 : 1) * dt; t.edit({ x, z, r: c.r, kind: k, amount, level, cover: cover && { ...cover, k: Math.min(1, dt * 5) } }); } }; dab(c, 1 / 60); },
    hold(c, dt) { if (stroke) dab(fix(c), Math.min(dt, .05)); }, release() { stroke = null; } };
  const form = { press(c) { c = fix(c); const p = sea(c); if (!p) return; const t = T(), [x, z] = p, h = t.heightAt(x, z), r = c.r; if (growing.length > 3) return; ring.show(t, x, z, r, true);
      if (c.kind === 'crater') { clods.throw(t, x, z, Math.min(26, r / 1.7)); t.crater(x, z, r / 1.7, { soot: .55 }); G.world.emit('quake', [x, h, z], Math.min(8, r / 20)); return; } growing.push({ kind: c.kind || 'volcano', x, z, r, base: h, t: 0, T: 4.5 + r / 60 }); }, hold() {}, release() {} };
  const stones = [];
  const paint = { press(c) { const k = c.kind || 'sand'; let gap = 0; const t = T(), F = t.flora, sets = { trees: [['gumbo', .22], ['broad', .5], ['bush', .75], ['fern', 1]], palms: [['palm', .5], ['sabal', .8], ['royal', 1]] };
      stroke = { at: null, fn: (x, z, c, dt, L) => { if (COVER[k]) { t.edit({ x, z, r: c.r, fn: h => h, cover: { ...COVER[k], k: Math.min(1, dt * 7), edge: .5 }, plants: k === 'sand' || k === 'rock' ? 'clear' : 'keep', bare: .75 }); if (k !== 'rock') return; gap -= dt * (.35 + c.r / 40); while (gap < 0) { gap += .045; const a = Math.random() * 6.283, q = Math.sqrt(Math.random()) * c.r * .85; if (stones.length < 90) stones.push([x + Math.cos(a) * q, z + Math.sin(a) * q, .28 + 1.15 * Math.random() ** 2.6]); } return; } gap -= dt * (1 + c.r / 12) + L / c.r; while (gap < 0) { gap += .11; const a = Math.random() * 6.283, q = Math.sqrt(Math.random()) * c.r, u = Math.random(); F.plant(sets[k].find(e => u <= e[1])[0], x + Math.cos(a) * q, z + Math.sin(a) * q, .65 + .55 * Math.random()); } } }; dab(fix(c), 1 / 60); }, hold(c, dt) { if (stroke) dab(fix(c), Math.min(dt, .05)); }, release() { stroke = null; for (const s of stones.splice(0)) T()?.flora.plant('rock', ...s); } }; // stones come last: the brush clears what stands
  function grow(g, dt) { // rises over seconds; each stage is worked out over some frames against the ground as it stands
    g.t += dt; if (g.end) return false; if (g.busy) return true; const k = Math.min(1, g.t / g.T), t = T(), e = k * k * (3 - 2 * k), o = { x: g.x, z: g.z, r: g.r }, F = t.flora; g.busy = true;
    const done = () => { g.busy = false; if (k < 1) return; g.end = true; if (g.kind === 'island') wood(g, t, F); };
    if (g.kind === 'volcano') { const H = g.r * (g.base < -2 ? .36 : .5); t.edits.later({ ...o, kind: 'volcano', amount: H, base: g.base, first: (x, z) => t.firstHeightAt(x, z), full: H, sunk: H * (1 - e), cover: { rock: 1, veg: 0, lawn: 0, paved: 0, life: 0, soot: .5 * e, edge: .7, k: .5 } }, done); if (Math.random() < .5) G.world.emit('quake', [g.x, Math.max(0, g.base), g.z], 2); }
    else t.edits.later({ ...o, kind: 'island', amount: k >= 1 ? 1 : .05 + e * .5, level: 2.6 + g.r * .03, cover: { rock: 0, life: 0, edge: .8, k: .4 } }, done);
    return true;
  }
  function wood(g, t, F) { t.edit({ x: g.x, z: g.z, r: g.r * .42, fn: h => h, cover: { veg: 1, edge: .5 }, plants: 'keep' }); const n = Math.min(90, g.r * .8); for (let i = 0; i < n; i++) { const a = i * 2.4, q = Math.sqrt(i / n) * g.r * .46, u = Math.random(), x = g.x + Math.cos(a) * q, z = g.z + Math.sin(a) * q; if (t.heightAt(x, z) > 1.1) F.plant(u < .34 ? 'palm' : u < .48 ? 'sabal' : u < .7 ? 'grape' : u < .84 ? 'broad' : 'palmetto', x, z, .7 + .45 * Math.random()); } }
  const tracks = new Tracks(G); const queue = []; let trees = null, off = null;
  /** once the land is ready: trunks and boulders take part in every question and blow of G.solids */
  function join() { const t = T(); if (!t?.isReady || !t.flora?.trees || t.flora.trees === trees) return; off?.(); trees = t.trees = t.flora.trees; trees.solids = G.solids; const W = (k, p, s) => G.world?.emit?.(k, p, s);
    trees.fx = { crack: (p, m) => W('impact', p, Math.min(1.6, .5 + m / 1500)), chips: (p, k) => W('impact', p, .15 + .4 * Math.min(1, k)), thud: (p, f, y) => { W('impact', p, Math.min(2, f.m * f.w * f.L / 5000)); clods.throw(T(), p[0], p[2], Math.min(1.6, .5 + f.R * 2)); } };
    off = G.solids.add({ id: 'tree', raycast: (o, d, m, skip) => trees.raycast(o, d, m, skip), sphere: (x, y, z, r, add) => trees.sphere(x, y, z, r, add), strike: (s, h) => trees.strike(s, h) }); }
  function who() { const w = shared.uWho.value, d = G.control === 'foot' && G.player?.d?.pos; if (d) w.set(d[0], d[1] + 1.1, d[2], 1); else w.w = 0; }
  const hover = c => { c = fix(c); const p = (c.kind === 'channel' || c.kind === 'volcano' || c.kind === 'island' || c.kind === 'crater' ? sea : spot)(c); if (p) ring.show(T(), p[0], p[1], c.r, false); }; shape.hover = form.hover = paint.hover = hover;
  return { group, fxGroup, tools: { land: shape, landform: form, landpaint: paint },
    handle(e) { if ((e.type === 'explosion' || e.type === 'nuke') && queue.length < 40) queue.push({ type: e.type, pos: Array.from(e.pos.x === undefined ? e.pos : [e.pos.x, e.pos.y, e.pos.z]), strength: e.strength, yieldKt: e.yieldKt }); },
    step() {},
    update(dt, camera, real) { join(); who(); if (dt > 0) tracks.update(T()); trees?.update(dt); ring.update(real ?? dt); if (dt > 0) for (let i = growing.length; i--;) if (!grow(growing[i], dt)) growing.splice(i, 1); for (let i = 0; i < 3 && queue.length; i++) { const e = queue.shift(); trees?.blast(e); const R = T().blast(e); if (R > .8) clods.throw(T(), e.pos[0], e.pos[2], Math.min(R, 26)); } clods.update(dt, T()); }, // a carpet of bombs is dug over a few frames
    clear() { stroke = null; growing.length = queue.length = 0; ring.mesh.visible = false; clods.clear(); T().restore?.(); } };
}
