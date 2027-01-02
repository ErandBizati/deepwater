// Deck aircraft of a carrier: parked on their voxels until the deck goes, a blast or shock front takes them, the deck tilts, the sea floats them off
// or the player pulls one away. Then the parked copy vanishes and the same airframe goes on as a prop.
import * as THREE from 'three';
import { MID } from './deckAircraft.js';
import { airTables } from './airPrep.js';
import { hurtProp, KINDS, eye } from '../sim/props.js';
import { makeGlass, retire } from './material.js';
import { env } from '../core/env.js';
const geos = new WeakMap(), a3 = [0, 0, 0], v3 = [0, 0, 0], q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), R = Math.random, clamp = (x, a, b) => x < a ? a : x > b ? b : x;

function shared(bp) { // the tables of one kind of ship as vertex buffers, shared by all carriers
  let g = geos.get(bp); if (g) return g; g = bp.airTables || airTables(bp); const f = g.raw, A = (d, n, norm) => new THREE.BufferAttribute(d, n, norm);
  g.attr = { position: A(f.position, 3), normal: A(f.normal, 4, true), uv: A(f.uv, 2), aCol: A(f.color, 4, true), aInfoN: A(f.info, 4, true), aRoom: A(Float32Array.from(f.room), 1) }; geos.set(bp, g); return g;
}

export class DeckAir {
  constructor(G, e) { this.G = G; this.e = e; this.g = shared(e.bp); this.meshes = []; this.T = 0; this.loose = []; this.near = new Uint8Array(this.g.air.length); const f = G.debris?.fxGroup; if (f && !f.parent) G.pipeline?.fxScene?.add(f); this.reset(); }
  reset() { for (const p of this.loose) p.alive = false; this.loose.length = 0; this.on = new Uint8Array(this.g.air.length).fill(1); this.left = this.g.air.length; this.occ = this.e.vessel.bodies; this.ver = -1; this.gone = []; this.arrange(); }
  arrange() { // one mesh per piece of ship that still carries aircraft
    const V = this.e.vessel, g = this.g, by = new Map(); this.stale = false; for (let i = 0; i < this.on.length; i++) if (this.on[i]) { const b = this.body(i); let L = by.get(b); if (!L) by.set(b, L = []); L.push(i); }
    for (const m of this.meshes) if (m && !by.has(m.userData.body)) { this.drop(m); }
    const room = (geo, n) => { const o = geo.index, have = o && o.array.length >= n; if (!have) { const N = new THREE.BufferAttribute(new Uint32Array(n), 1); N.setUsage(THREE.DynamicDrawUsage); geo.setIndex(N); } return geo.index; }, put = (I, n) => { I.clearUpdateRanges(); I.addUpdateRange(0, n); I.needsUpdate = true; };
    for (const [b, L] of by) { let m = this.meshes[b]; const E = g.at, F = g.lo, W = g.gl;
      if (!m) { let n = 0, w = 0; for (let i = 0; i < this.on.length; i++) { n += E[i + 1] - E[i] + F[i + 1] - F[i]; w += W[i + 1] - W[i]; } const geo = new THREE.BufferGeometry(), mats = this.e.view.matsFor(b), S = new THREE.Sphere(new THREE.Vector3(0, this.e.bp.aircraft[0].pos[1], 0), 175); for (const k in g.attr) geo.setAttribute(k, g.attr[k]); room(geo, n); geo.boundingSphere = S;
        m = this.meshes[b] = new THREE.Mesh(geo, mats.mat); m.customDepthMaterial = mats.depth; m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.name = 'deck-aircraft'; const u = m.userData = { vessel: V, body: b, n: 0, s0: 0, s1: 0, pane: null }; m.onBeforeShadow = () => geo.setDrawRange(u.s0, u.s1); m.onAfterShadow = () => geo.setDrawRange(0, u.n); this.e.view.group.add(m);
        if (g.glass && this.e.view.fxGroup) { const G1 = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'aInfoN']) G1.setAttribute(k, g.attr[k]); room(G1, w); G1.boundingSphere = S; const p = u.pane = new THREE.Mesh(G1, makeGlass(this.e.view.u, b)); p.matrixAutoUpdate = false; p.name = 'deck-canopies'; this.e.view.fxGroup.add(p); } }
      const u = m.userData, I = m.geometry.index, A = I.array; let o = 0; const add = (s, e) => { A.set(g.index.subarray(s, e), o); o += e - s; }; // [near ones in full | far ones light | near ones light]: the picture draws the first two parts, the shadow map the last two
      for (const i of L) if (this.near[i]) add(E[i], E[i + 1]); u.s0 = o; for (const i of L) if (!this.near[i]) add(F[i], F[i + 1]); u.n = o; for (const i of L) if (this.near[i]) add(F[i], F[i + 1]); u.s1 = o - u.s0; put(I, o); m.geometry.setDrawRange(0, u.n);
      if (u.pane) { const J = u.pane.geometry.index, B = J.array; o = 0; for (const i of L) { B.set(g.glass.subarray(W[i], W[i + 1]), o); o += W[i + 1] - W[i]; } put(J, o); u.pane.geometry.setDrawRange(0, o); } }
  }
  /** Full airframes near the camera, light ones beyond; the same rule as for loose ones in debrisView.js. */
  sort() { const c = eye.camera; if (!c || !this.left) return; const k = c.projectionMatrix.elements[5] * env.u.uResolution.value.y * .5, px = env.quality === 'ultra' ? 70 : env.quality === 'high' ? 100 : 180; for (let i = 0; i < this.on.length; i++) { if (!this.on[i]) continue; this.where(i, a3); const s = KINDS[this.e.bp.aircraft[i].model]?.size || [16, 5, 12], d = Math.hypot(a3[0] - c.position.x, a3[1] - c.position.y, a3[2] - c.position.z), p = Math.max(s[0], s[1], s[2]) * .5 * k / Math.max(d, .1), was = this.near[i], now = p > px * (was ? .92 : 1) ? 1 : 0; if (now !== was) { this.near[i] = now; this.stale = true; } } }
  drop(m) { this.meshes[m.userData.body] = undefined; for (const k in this.g.attr) m.geometry.deleteAttribute(k); m.geometry.dispose(); m.removeFromParent(); const p = m.userData.pane; if (p) { for (const k of ['position', 'normal', 'aInfoN']) p.geometry.deleteAttribute(k); p.geometry.dispose(); retire('glass', p.material); p.removeFromParent(); } }
  body(i) { const V = this.e.vessel, a = this.g.air[i]; for (const v of a.own) if (V.integrity[v]) return V.owner[v]; for (const v of a.sup) if (V.integrity[v]) return V.owner[v]; return 0; }
  /** World position of the wheels' centre. */
  where(i, o) { const V = this.e.vessel, b = V.bodies[this.body(i)] || V.bodies[0], p = this.e.bp.aircraft[i].pos; V.restToWorld(b, p[0], p[1], p[2], o); return b; }
  /** The airframe comes loose. kick: velocity change in m/s, or null. Returns the prop. */
  free(i, kick, spin = 0) {
    if (!this.on[i]) return null; const { G, e } = this, V = e.vessel, a = e.bp.aircraft[i], b = this.where(i, a3), M = b.M, W = G.world, k = KINDS[a.model]; if (!k) return null; this.on[i] = 0; this.left--; this.stale = true; this.gone.push(i);
    const q = V.quiet; V.quiet = true; for (const v of this.g.air[i].own) V.kill(v); V.quiet = q; V.version++; // the voxels go without a bang: the airframe is still whole
    const c = MID[a.model], g = k.cg, co = Math.cos(a.yaw), si = Math.sin(a.yaw), lx = c[0] + g[0], ly = c[1] + g[1] + .06, lz = c[2] + g[2], x = co * lx + si * lz, z = -si * lx + co * lz, p = [a3[0] + M[0] * x + M[4] * ly + M[8] * z, a3[1] + M[1] * x + M[5] * ly + M[9] * z, a3[2] + M[2] * x + M[6] * ly + M[10] * z];
    q0.fromArray(b.quat).multiply(q1.setFromAxisAngle(UP, a.yaw)); b.velAt(p[0], p[1], p[2], v3); const vel = [v3[0], v3[1], v3[2]]; if (kick) for (let n = 0; n < 3; n++) vel[n] += kick[n];
    const P = G.objects?.spawn?.(a.model, p, vel, { quat: [q0.x, q0.y, q0.z, q0.w] }); if (!P) return null; for (let n = 0; n < 3; n++) P.ang[n] = b.ang[n] + (R() - .5) * spin; this.loose.push(P); if (!kick) W.emit('groan', p, .5); return P;
  }
  step(dt) {
    const V = this.e.vessel, W = this.G.world, g = this.g; if (V.bodies !== this.occ) this.reset(); if (this.stale) this.arrange(); if (!this.left) return;
    const H = W.held; if (H && H.vessel === V && g.of.has(H.voxel)) { const i = g.of.get(H.voxel); if (this.on[i]) { const at = H.point.slice(), to = H.target.slice(), P = this.free(i, null); if (P) { W.grab({ prop: P, point: at, vessel: null, body: -1 }); W.dragTo(to); } } }
    for (const f of W.fronts) { if (f.water || !f.peakAt || !(f.r > f.prevR)) continue; const ahead = f.r + (f.r - f.prevR) * 1.6; // let go just before the front arrives: the object code then throws it like everything else
      for (let i = 0; i < this.on.length; i++) { if (!this.on[i]) continue; this.where(i, a3); const d = Math.hypot(a3[0] - f.x, a3[1] - f.y, a3[2] - f.z); if (d < f.prevR || d > ahead || f.peakAt(d) < 9e3) continue; const d0 = d < f.r ? this.gust(f, d) : [0, .2, 0]; const P = this.free(i, d0, .3); const J = f.heatAt ? f.heatAt(d) : 0; if (P && d < f.r && J > 15) { P.burnt = Math.min(1, J / 160); if (J > 40) this.G.objects.ignite?.(P); } } }
    if (V.version !== this.ver) { this.ver = V.version; if (V.bodies.length !== this.nb) { this.nb = V.bodies.length; this.stale = true; }
      for (let i = 0; i < this.on.length; i++) { if (!this.on[i]) continue; const a = g.air[i]; let own = 0, sup = 0; for (const v of a.own) if (V.integrity[v] < 90) own++; for (const v of a.sup) if (V.integrity[v] < 40) sup++; if (own || sup * 3 >= a.sup.length) this.free(i, own ? [(R() - .5) * 2, 1.5, (R() - .5) * 2] : null, own ? .8 : .1); } }
    if ((this.T += dt) > .15) { this.T = 0; for (let i = 0; i < this.on.length; i++) { if (!this.on[i]) continue; const b = V.bodies[this.body(i)]; if (!b || !b.alive) { this.free(i, null); continue; } if (b.M[5] < Math.cos(g.air[i].slack)) { this.free(i, null, .1); continue; } if (b.wMinY > -30 && b.pos[1] > 5) continue; this.where(i, a3); if (W.ocean.heightAt(a3[0], a3[2]) > a3[1] + 1.7) this.free(i, null, .1); }
      if (this.gone.length) { const t = this.G.substances?.therm?.get(V); if (t) { const s = t.cook ||= new Set(); for (const i of this.gone) if (g.air[i].sill >= 0) s.add(g.air[i].sill); } } } // its fuel is no longer on board
  }
  gust(f, d) { const P = f.peakAt(d), w = Math.min(260, 340 * .714 * (P / 101325) / Math.sqrt(1 + .857 * P / 101325)), v = Math.min(45, w * .35), k = 1 / (d || 1); return [(a3[0] - f.x) * k * v, (a3[1] - f.y) * k * v + v * .3, (a3[2] - f.z) * k * v]; }
  handle(ev) { // an ordinary explosion: world.explode has already pushed the props that existed, so these get their push here
    if (ev.type !== 'explosion' || !this.left) return; const r = ev.radius || ev.strength * 8, pr = ev.strength * 8, p = ev.pos, b0 = this.e.vessel.bodies[0]; if (Math.hypot(p[0] - b0.pos[0], p[2] - b0.pos[2]) > 200 + r * 3) return; const W = this.G.world;
    for (let i = 0; i < this.on.length; i++) { if (!this.on[i]) continue; this.where(i, a3); const x = a3[0] - p[0], y = a3[1] + 2 - p[1] + r * .3, z = a3[2] - p[2], d = Math.hypot(x, y, z) || 1, w = 1 - d / (r * 2.4 + 5); if (w <= 0) continue;
      const m = KINDS[this.e.bp.aircraft[i].model].mass, s = Math.min(24, 26 * pr / Math.cbrt(m)) * w, P = this.free(i, [x / d * s, y / d * s * .8 + 1.5, z / d * s], s * .22); if (!P) continue; P.burnt = Math.min(1, w * .9); hurtProp(W, P, m * 330 * w * w * Math.min(2, Math.sqrt(r / 8)), p[0], p[1], p[2]); if (w > .4) this.G.objects?.ignite?.(P); }
  }
  update() { const B = this.e.vessel.bodies; if ((this.tick = (this.tick | 0) + 1) % 8 === 1) { this.sort(); if (this.stale) this.arrange(); } for (const m of this.meshes) if (m) { const b = B[m.userData.body], p = m.userData.pane; m.visible = !!(b && b.alive); if (p) p.visible = m.visible; if (m.visible) { m.matrix.fromArray(b.matrix); m.matrixWorldNeedsUpdate = true; if (p) { p.matrix.copy(m.matrix); p.matrixWorldNeedsUpdate = true; } } } }
  dispose() { for (const m of this.meshes) if (m) this.drop(m); this.meshes.length = 0; }
}
