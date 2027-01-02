// Tyre marks: one ring of ribbon pieces for all vehicles, dark rubber on roads, pressed ruts on soft ground. One draw call.
import * as THREE from 'three';
const N = 2400, STEP = .28, LIFE = 150, { hypot, min, max } = Math;
export class Marks {
  constructor(sys) {
    this.sys = sys; this.i = 0; this.n = 0; this.t = 0; const g = this.geo = new THREE.BufferGeometry(); this.p = new THREE.BufferAttribute(new Float32Array(N * 12), 3).setUsage(THREE.DynamicDrawUsage); this.a = new THREE.BufferAttribute(new Float32Array(N * 12), 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', this.p); g.setAttribute('aM', this.a);
    const I = new Uint16Array(N * 6); for (let i = 0; i < N; i++) I.set([0, 2, 1, 1, 2, 3].map(k => i * 4 + k), i * 6); g.setIndex(new THREE.BufferAttribute(I, 1)); g.setDrawRange(0, 0); this.time = { value: 0 };
    const m = this.mat = new THREE.MeshBasicMaterial({ color: 0x0b0a09, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3 });
    m.onBeforeCompile = s => { s.uniforms.uT = this.time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aM; varying vec3 vM;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvM = aM;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vM; uniform float uT;').replace('#include <color_fragment>', `#include <color_fragment>\nfloat e = 1. - smoothstep(.72, 1., abs(vM.x)); diffuseColor.a = vM.y * e * (1. - smoothstep(${(LIFE * .6).toFixed(1)}, ${LIFE.toFixed(1)}, uT - vM.z));`); };
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 1;
  }
  /** After the physics: every wheel that slides, or rolls over soft ground, lays a piece. */
  step(list, dt) {
    this.t += dt; for (const v of list) { if (v.rail || v.asleep || !v.near || v.spec.pedal) continue; for (const w of v.wheels) {
      const soft = w.surf === 'ground' && !v.onRoad, k = !w.on || w.off || w.body ? 0 : soft ? min(.42, .16 + v.speed * .02 + w.slip * .3) : w.slip > .22 ? min(.8, w.slip * 1.05) : 0; if (k < .05 || v.speed < .4 && w.slip < .3) { w.mk = null; continue; }
      const P = w.p, q = w.mk; if (!q) { w.mk = { x: P[0], y: P[1], z: P[2], k: 0, e: null }; continue; } const dx = P[0] - q.x, dz = P[2] - q.z, l = hypot(dx, dz); if (l < STEP) continue; if (l > 4) { w.mk = null; continue; }
      const h = (v.spec.cls === 'bike' ? .055 : v.spec.cls === 'plane' ? .11 : v.mass > 5000 ? .17 : .105), n = w.n, sx = -dz / l * h, sz = dx / l * h, r = (x, z) => -(n[0] * x + n[2] * z) / max(.3, n[1]), up = .018, E = [P[0] - sx, P[1] + r(-sx, -sz) + up, P[2] - sz, P[0] + sx, P[1] + r(sx, sz) + up, P[2] + sz], o = q.e || [q.x - sx, q.y + r(-sx, -sz) + up, q.z - sz, q.x + sx, q.y + r(sx, sz) + up, q.z + sz];
      this.add(o, E, q.k, k); q.x = P[0]; q.y = P[1]; q.z = P[2]; q.k = k; q.e = E; } }
  }
  add(o, e, k0, k1) { const i = this.i, p = this.p, a = this.a, t = this.t; p.array.set(o, i * 12); p.array.set(e, i * 12 + 6); a.array.set([-1, k0, t, 1, k0, t, -1, k1, t, 1, k1, t], i * 12); p.addUpdateRange(i * 12, 12); a.addUpdateRange(i * 12, 12); p.needsUpdate = a.needsUpdate = true; this.i = (i + 1) % N; this.n = min(N, this.n + 1); this.last = t; }
  draw() { const O = this.sys.view.org, on = this.n > 0 && this.t - this.last < LIFE; this.mesh.visible = on; if (!on) { this.n = this.i = 0; return; } this.mesh.position.set(-O[0], -O[1], -O[2]); this.geo.setDrawRange(0, this.n * 6); this.time.value = this.t; }
  clear() { this.n = this.i = 0; this.mesh.visible = false; this.geo.setDrawRange(0, 0); }
}
