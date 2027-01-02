// A ship that stands in a hoop is in two places. Her hull, decks, rails, gear and furniture are cut in the picture itself (gate.js). This file takes care of all that belongs to her but is drawn or worked out
// elsewhere: guns, flags, boats' gear, people, lamps, glass, funnel smoke, foam and spray, and the hollow she keeps free of the sea. What stands beyond the hole goes to the other hoop, or is cut with the hull.
import * as THREE from 'three';
import { people as figures } from '../people/avatar/avatar.js';
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), ZERO = new Float32Array(16), WHOLE = [0, 0, 0, 1];
export class Split {
  constructor(gate) { this.gate = gate; this.G = gate.G; this.S = []; this.pairs = new Map(); this.back = []; this.sets = [new THREE.Group(), new THREE.Group()]; for (const g of this.sets) { g.name = 'split'; g.matrixAutoUpdate = false; gate.group.add(g); } this.marked = new Set(); this.moved = 0; }
  /** L: what crosses, [ship, hoop, side]. Every frame while a ship is in the hole, after everybody has put their things in place. */
  begin(H, L) {
    this.undo(); if (!L.length) { if (this.S.length) this.end(); return; } this.S.length = 0; this.moved = 0;
    L.forEach(([e, h, side], i) => { const B = h.other, T = this.gate.way(h, B, new THREE.Matrix4()), n = [h.n[0] * side, h.n[1] * side, h.n[2] * side], b = e.main(), bp = e.bp, M = b.matrix, o = bp.origin, c = bp.cell, cx = bp.nx * c / 2 + o[0], Mid = [M[0] * cx + M[12], M[1] * cx + M[13], M[2] * cx + M[14]], w = -n[0] * h.pos[0] - n[2] * h.pos[2], I = T.clone().invert(), eye = new THREE.Vector3();
      const s = { e, T, n, w, M, i, x0: o[0], x1: o[0] + bp.nx * c, y0: o[1], y1: o[1] + bp.ny * c, hz: bp.nz * c / 2, yaw: B.yaw - h.yaw - Math.PI, dy: B.pos[1] - h.pos[1] }; this.S.push(s);
      // the plane the ship's own shaders stay on this side of: glass, water in her rooms, her shadow
      const m = B.n.map(x => x * side), cut = e.view.cutBy ||= {}; cut.plane = [n[0], n[1], n[2], w]; cut.over = [m[0], m[1], m[2], -m[0] * B.pos[0] - m[2] * B.pos[2]]; cut.T = T; cut.near = p => { eye.copy(p).applyMatrix4(I); return (p.x - Mid[0]) ** 2 + (p.z - Mid[2]) ** 2 > (eye.x - Mid[0]) ** 2 + (eye.z - Mid[2]) ** 2 ? eye : p; }; e.view.u?.uCut?.value.fromArray(cut.plane); this.marked.add(e); s.cut = cut; cut.hoops = [h, B]; });
    for (const e of this.marked) if (!L.some(l => l[0] === e)) this.free(e);
    this.things(); this.lamps(); this.smoke(); this.water(true); this.fires(true); if (!this.crew) this.crew = this.folk();
  }
  free(e) { this.settle(e); if (e.view) { e.view.cutBy = null; e.view.u?.uCut?.value.fromArray(WHOLE); } this.marked.delete(e); }
  end() { this.undo(); for (const e of [...this.marked]) this.free(e); this.S.length = 0; for (const g of this.sets) for (const m of g.children) { m.visible = false; m.n = 0; } this.water(false); this.fires(false); }
  /** What was taken out of a list goes back, unless its owner has written the list anew. */
  undo() { for (const q of this.back) if (q.I.instanceMatrix.version === q.v) { q.I.instanceMatrix.array.set(q.was); q.I.instanceMatrix.needsUpdate = true; } this.back.length = 0; }
  /** The ship a place belongs to, or null. pad: metres beside the hull that still count. */
  at(x, y, z, pad = 2, up = 60) { for (const s of this.S) { const M = s.M, X = x - M[12], Y = y - M[13], Z = z - M[14], a = M[0] * X + M[1] * Y + M[2] * Z, c = M[8] * X + M[9] * Y + M[10] * Z; if (a < s.x0 - pad || a > s.x1 + pad || Math.abs(c) > s.hz + pad) continue; const b = M[4] * X + M[5] * Y + M[6] * Z; if (b > s.y0 - 3 && b < s.y1 + up) return s; } return null; }
  side(s, x, z) { return s.n[0] * x + s.n[2] * z + s.w; }
  /** The same, but only if it stands beyond the hole. */
  far(x, y, z, pad, up) { const s = this.at(x, y, z, pad, up); return s && this.side(s, x, z) < 0 ? s : null; }
  over(s, x, y, z) { return _v.set(x, y, z).applyMatrix4(s.T); }
  // ---- guns, boats' gear: they are cut like the hull, so they get lists of their own that are only drawn into the picture of the cut
  things() {
    const V = this.G.navalWar?.view, B = this.G.people?.boats, L = this.L ||= []; L.length = 0; if (V?.k) for (const k in V.k) L.push(V.k[k].house, V.k[k].tube); if (V?.chest) L.push(V.chest); if (B) L.push(B.ropes, B.arms, B.craft); for (const g of this.sets) for (const m of g.children) m.n = 0;
    for (const I of L) { if (!I?.visible || !I.count) continue; const A = I.instanceMatrix.array; let was = null; for (let i = 0; i < I.count; i++) { const o = i * 16, s = this.at(A[o + 12], A[o + 13], A[o + 14]); if (!s) continue; was ||= A.slice(0, I.count * 16); const m = this.twin(I, s.i), n = m.n++; m.instanceMatrix.array.set(A.subarray(o, o + 16), n * 16); if (I.instanceColor) m.instanceColor.array.set(I.instanceColor.array.subarray(i * 3, i * 3 + 3), n * 3); A.set(ZERO, o); this.moved++; }
      if (was) { I.instanceMatrix.needsUpdate = true; this.back.push({ I, was, v: I.instanceMatrix.version }); } }
    for (const g of this.sets) for (const m of g.children) { m.visible = m.n > 0; if (m.n) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } }
    const F = V?.flag; if (F?.visible && F.count) { const A = F.instanceMatrix.array; let was = null; for (let i = 0; i < F.count; i++) { const o = i * 16, s = this.far(A[o + 12], A[o + 13], A[o + 14]); if (!s) continue; was ||= A.slice(0, F.count * 16); _v.set(A[o + 12], A[o + 13], A[o + 14]).applyMatrix4(s.T); A[o + 12] = _v.x; A[o + 13] = _v.y; A[o + 14] = _v.z; } if (was) { F.instanceMatrix.needsUpdate = true; this.back.push({ I: F, was, v: F.instanceMatrix.version }); } } // a flag keeps flying down the wind
  }
  /** Sails of the pirates' ships: whole meshes of hers, though not in her own group. */
  cloth(e) { return (this.G.navalWar?.sails?.sets?.get(e.vessel.id)?.L || []).map(q => q.m); }
  twin(I, i) {
    const k = I.uuid + i; let m = this.pairs.get(k); if (m) return m; const n = I.instanceMatrix.count; m = new THREE.InstancedMesh(I.geometry, I.material, n); if (I.instanceColor) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); m.n = 0; m.name = 'split'; m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = I.castShadow; m.receiveShadow = I.receiveShadow; m.renderOrder = I.renderOrder; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.onBeforeShadow = () => { m.count = m.n; }; m.onBeforeRender = (r, s, cam) => { m.count = this.gate.drawing === i ? m.n : 0; }; this.sets[i].add(m); this.pairs.set(k, m); return m;
  }
  // ---- people: everybody on the far part of the deck is drawn there
  folk() {
    const self = this, V = this.G.people?.view; if (V) { const want = V.want; V.want = function (x, y, z, i) { const s = self.S.length ? self.far(x, y + .5, z, 1, 40) : null; if (!s) return want.call(this, x, y, z, i); self.over(s, x, y, z); return want.call(this, _v.x, _v.y, _v.z, i); }; } // asked whether anybody is in sight: at the place where they are drawn
    const F = figures, run = F.frame; F.frame = function (r, cam) {
      if (self.gate.cutting) return; /* the picture of the cut holds no people: they are in the scene itself, already where they belong */ if (!self.S.length) return run.call(this, r, cam); const L = [], main = cam === self.G.camera;
      for (const a of F.all) { if (!a.timed || a.stamp !== F.tick) continue; const m = a.m, s = self.far(m[0], m[1] + .5, m[2], 1, 40); if (!s) continue; L.push(a, m.slice()); self.over(s, m[0], m[1], m[2]); m[0] = _v.x; m[1] = _v.y; m[2] = _v.z; _p.setFromRotationMatrix(s.T); _q.set(m[4], m[5], m[6], m[7]).premultiply(_p); m[4] = _q.x; m[5] = _q.y; m[6] = _q.z; m[7] = _q.w; if (main) for (const [, ob] of a.held || []) ob.traverse(o => o.matrixWorld.premultiply(s.T)); }
      if (main) self.people = L.length / 2; try { run.call(this, r, cam); } finally { for (let i = 0; i < L.length; i += 2) L[i].m.set(L[i + 1]); }
    }; return true;
  }
  lamps() { const K = this.G.shipLife?.lights; if (!K?.n || !K.P) return; const A = K.P.array; for (let i = 0; i < K.n; i++) { const o = i * 4, s = this.far(A[o], A[o + 1], A[o + 2]); if (!s) continue; this.over(s, A[o], A[o + 1], A[o + 2]); A[o] = _v.x; A[o + 1] = _v.y; A[o + 2] = _v.z; } }
  smoke() { for (const s of this.S) for (const q of s.e.smoke || []) { const p = q.em.pos; if (this.side(s, p.x, p.z) >= 0) continue; p.applyMatrix4(s.T); const d = q.em.dir, c = Math.cos(s.yaw), z = Math.sin(s.yaw), x = d.x; d.x = x * c - d.z * z; d.z = x * z + d.z * c; } }
  /** Smoke she left behind at either hoop does not hang about without her. */
  settle(e) {
    const H = e.view?.cutBy?.hoops, b = e.vessel?.bodies?.find(x => x.alive); if (!H || !b) return; const p = b.rpos || b.pos, R = b.radius || 50, d = h => Math.hypot(p[0] - h.pos[0], p[2] - h.pos[2]), h = d(H[0]) > d(H[1]) ? H[0] : H[1]; if (d(h) < R * 1.2) return;
    this.G.effects?.hasten?.((x, y, z) => Math.hypot(x - h.pos[0], z - h.pos[2]) < R * 1.3 && Math.hypot(x - p[0], z - p[2]) > R, 2);
  }
  // ---- fire and light: whatever the far part of her gives off as flames, smoke, sparks and glow comes out at the other hoop
  fires(on) {
    if (on === !!this.lit) return; this.lit = on; const G = this.G, own = this.own ||= []; if (!on) { for (const [o, k] of own) delete o[k]; own.length = 0; return; }
    const self = this, C = { x: 0, y: 0, z: 0, c: 1, s: 0 }, wrap = (o, k, f) => { if (!o || typeof o[k] !== 'function' || Object.hasOwn(o, k)) return; o[k] = f(o[k]); own.push([o, k]); }, go = (x, y, z) => { const s = self.S.length ? self.far(x, y, z, 6, 60) : null; if (!s) return null; self.over(s, x, y, z); C.x = _v.x; C.y = _v.y; C.z = _v.z; C.c = Math.cos(s.yaw); C.s = Math.sin(s.yaw); return C; };
    const E = G.effects, spawn = f => function (k, x, y, z, vx, vy, vz, ...a) { const c = go(x, y, z); return c ? f.call(this, k, c.x, c.y, c.z, vx * c.c - vz * c.s, vy, vx * c.s + vz * c.c, ...a) : f.call(this, k, x, y, z, vx, vy, vz, ...a); }; wrap(E, '_p', spawn); wrap(E, '_b', spawn);
    wrap(E, '_updateLights', f => function (dt) { for (const l of this._lt) if (l.age < l.life) { const c = go(l.x, l.y, l.z); if (c) { l.x = c.x; l.y = c.y; l.z = c.z; } } return f.call(this, dt); });
    wrap(G.fireVol, 'add', f => function (x, y, z, ...a) { const c = go(x, y, z); return c ? f.call(this, c.x, c.y, c.z, ...a) : f.call(this, x, y, z, ...a); }); // a flame leans with the wind, which is the same on both sides
    wrap(G.fire?.plumes, 'feed', f => function (L, n) { return f.call(this, L.map(q => { const c = go(q.x, q.y, q.z); return c ? { ...q, x: c.x, y: c.y, z: c.z } : q; }), n); });
    wrap(G.pipeline?.glows, 'update', f => function (...a) { const L = []; for (const o of this.list) if (o.power > 0) { const c = go(o.pos[0], o.pos[1], o.pos[2]); if (c) { L.push([o, o.pos]); o.pos = [c.x, c.y, c.z]; } } try { return f.apply(this, a); } finally { for (const [o, p] of L) o.pos = p; } });
  }
  // ---- the sea: waves, foam and spray made by the far part of the hull are made at the other hoop
  water(on) {
    const R = this.G.ocean?.ripples, W = this.G.waterFx; if (on === !!this.wet) return; this.wet = on; if (!on) { if (R) delete R.add; if (W) for (const k of ['puff', '_d', '_c', '_s']) delete W[k]; return; } const self = this, C = {};
    const go = (x, y, z, pad) => { const s = self.S.length ? self.far(x, y ?? self.S[0].M[13] + 4, z, pad, 40) : null; if (!s) return null; self.over(s, x, y ?? 0, z); C.x = _v.x; C.y = _v.y; C.z = _v.z; C.c = Math.cos(s.yaw); C.s = Math.sin(s.yaw); C.dy = s.dy; return C; };
    if (R) { const add = R.add; R.add = function (x, z, l, w, dx, dz, ...a) { const c = go(x, null, z, 12); return c ? add.call(this, c.x, c.z, l, w, dx * c.c - dz * c.s, dx * c.s + dz * c.c, ...a) : add.call(this, x, z, l, w, dx, dz, ...a); }; }
    if (!W) return; const { puff, _d, _c, _s } = W, turn = (c, vx, vz) => [vx * c.c - vz * c.s, vx * c.s + vz * c.c];
    if (puff) W.puff = function (x, y, z, vx, vy, vz, ...a) { const c = go(x, y, z, 6); if (!c) return puff.call(this, x, y, z, vx, vy, vz, ...a); const [p, q] = turn(c, vx, vz); return puff.call(this, c.x, c.y, c.z, p, vy, q, ...a); };
    if (_d) W._d = function (n, x, y, z, vx, vy, vz, ...a) { const c = go(x, y, z, 6); if (!c) return _d.call(this, n, x, y, z, vx, vy, vz, ...a); const [p, q] = turn(c, vx, vz); return _d.call(this, n, c.x, c.y, c.z, p, vy, q, ...a); };
    if (_c) W._c = function (t, x, y, z, vx, vy, vz, ...a) { const c = go(x, y, z, 6); if (!c) return _c.call(this, t, x, y, z, vx, vy, vz, ...a); const [p, q] = turn(c, vx, vz); return _c.call(this, t, c.x, c.y, c.z, p, vy, q, ...a); };
    if (_s) W._s = function (x, y, z, ...a) { return go(x, y, z, 6) ? -1 : _s.call(this, x, y, z, ...a); }; // a sheet is tied to where the plating was a moment ago: beyond the hole there is only spray
  }
}
