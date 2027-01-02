// Ship lights at night: every lamp of bp.lights is a glow sprite (one draw for all ships); at most two deck floodlights near the camera are real lights,
// on slots borrowed from the effects pool, so the number of lights in the scene (and with it every shader) never changes.
import * as THREE from 'three';
import { env } from '../core/env.js';
const MAX = 128, a3 = [0, 0, 0], clamp = (x, a, b) => x < a ? a : x > b ? b : x;
/** Lights a slot of the effects pool for this frame. Returns false when explosions and fires have them all. */
export function slot(fx, key, x, y, z, I, r, g, b) {
  const L = fx?._lt; if (!L) return false; let q = -1, n = 0; for (let i = 0; i < L.length; i++) { if (L[i].steady === key) { q = i; break; } if (L[i].age >= L[i].life) { n++; if (q < 0) q = i; } } if (q < 0) return false; const l = L[q]; if (l.steady !== key && n < 2) return false; // one slot always stays free for a flash
  l.steady = key; l.x = x; l.y = y; l.z = z; l.r = r; l.g = g; l.b = b; l.I = I; l.life = .12; l.age = 0; return true;
}
// deck floods: [x, y, z, candela-ish, carrier cell search is done from here]
const FLOODS = { carrier: [[-42, 45, 19, 5200], [62, 42, 0, 4200], [-122, 42, 4, 4200]], tanker: [[-112, 46, 0, 5200], [-20, 42, 0, 4200], [85, 42, 0, 4200]], rig: [[0, 74, 15, 4200], [22, 66, 26, 3800], [-34, 62, -20, 3800]] };
const LAMPS = { carrier: [[-42, 45, 23.5], [-30, 45, 23.5]], tanker: [], rig: [[0, 74, 4.2], [-3.9, 66, 5], [3.9, 66, 5]] };
const VS = `attribute vec4 iP; attribute vec4 iC; uniform vec2 uRes; uniform float uPx,uHazeDensity; varying vec2 q; varying vec3 c; varying vec2 w; void main(){ vec4 v=viewMatrix*vec4(iP.xyz,1.); float z=max(-v.z,.5),s=max(iP.w,5.*z/uPx),a=max(.034,1.05*z/(uPx*s)); w=vec2(1./(a*a),max(.05,(.034/a)*(.034/a))); float A=max(cameraPosition.y,0.)/900.,B=max(iP.y,0.)/900.,K=B-A; c=iC.rgb*iC.w*exp(-uHazeDensity*distance(cameraPosition,iP.xyz)*(abs(K)<1e-3?exp(-A):(exp(-A)-exp(-B))/K)*vec3(.85,1.,1.25)); /* the haze of glsl.js */ q=position.xy; v.xy+=position.xy*s; v.z+=min(1.2,z*.3); gl_Position=projectionMatrix*v; }`;
const FS = `varying vec2 q; varying vec3 c; varying vec2 w; void main(){ float r2=dot(q,q); if(r2>1.) discard; float r=sqrt(r2),e=(1.-r)*(1.-r); gl_FragColor=vec4(mix(c,vec3(max(c.r,max(c.g,c.b))),.35*exp(-r2*w.x*2.))*w.y*exp(-r2*w.x)+c*(.0011*e*e/(r2+.004)+.0035*e*exp(-abs(q.y)*60.)),0.); }`; // hot core never under a pixel, thin halo, faint streak
export class ShipLights {
  constructor(G) {
    this.G = G; const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.P = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); this.C = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); for (const [k, a] of [['iP', this.P], ['iC', this.C]]) { a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); }
    this.u = { uPx: { value: 900 }, uRes: env.u.uResolution, uHazeDensity: env.u.uHazeDensity }; this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 6; this.n = 0; g.instanceCount = 0; this.near = [{}, {}];
  }
  /** Lamps of one ship: each hangs on the nearest solid voxel and dies with it. */
  attach(e) {
    const bp = e.bp, c = bp.cell, O = bp.origin, find = p => { let best = -1, bd = 1e9; const n = Math.ceil(5 / c), I = Math.floor((p[0] - O[0]) / c), J = Math.floor((p[1] - O[1]) / c), K = Math.floor((p[2] - O[2]) / c); for (let k = Math.max(0, K - n); k <= Math.min(bp.nz - 1, K + n); k++) for (let j = Math.max(0, J - n); j <= Math.min(bp.ny - 1, J + n); j++) for (let i = Math.max(0, I - n); i <= Math.min(bp.nx - 1, I + n); i++) { const v = i + bp.nx * (j + bp.ny * k); if (!bp.mat[v]) continue; const d = (i - I) ** 2 + (j - J) ** 2 + (k - K) ** 2; if (d < bd) { bd = d; best = v; } } return best; };
    const big = clamp(bp.nx * bp.cell / 140, .35, 1.5), L = (bp.lights || []).map((l, i) => ({ p: l.pos, c: l.color, s: (l.color[0] > .5 && l.color[1] > .5 ? 3.4 : 2.4) * big, v: find(l.pos), h: i * 1.7 })); for (const p of LAMPS[e.kind] || []) L.push({ p, c: [1, .93, .8], s: 6, v: find(p), h: p[0] });
    return { lamps: L, floods: (FLOODS[e.kind] || []).map((p, i) => ({ p, v: L.length ? find([p[0], p[1] - 6, p[2]]) : -1, k: 0, key: {}, e })), wet: 0 };
  }
  update(dt, camera, list, night) {
    const n0 = this.n; this.n = 0; if (night < .03) { if (n0) { this.mesh.visible = false; for (const L of list) for (const f of L.lights.floods) f.k = 0; } return; }
    const P = this.P.array, C = this.C.array, sea = this.G.ocean, cp = camera.position, t = env.time; let b1 = null, b2 = null, d1 = 1e9, d2 = 1e9;
    for (const L of list) { const V = L.e.vessel, pw = V.power; if (pw < .02) { for (const f of L.lights.floods) f.k = 0; continue; }
      for (const l of L.lights.lamps) { if (this.n >= MAX) break; const o = l.v >= 0 ? V.owner[l.v] : 0, b = V.bodies[o]; if (!b || !b.alive || o && V.broken || l.v >= 0 && !V.integrity[l.v]) continue; const m = b.matrix, p = l.p, x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]; if (y < 4 && sea.heightAt(x, z) > y) continue;
        const dim = pw > .9 ? 1 : (Math.sin(t * 23 + l.h * 9) + Math.sin(t * 37.7 + l.h)) * .5 > 1.2 - pw * 2.4 ? pw : pw * .15, q = this.n++ * 4; P[q] = x; P[q + 1] = y; P[q + 2] = z; P[q + 3] = l.s; C[q] = l.c[0]; C[q + 1] = l.c[1]; C[q + 2] = l.c[2]; C[q + 3] = 26 * night * dim; }
      for (const f of L.lights.floods) { const b = V.bodies[f.v >= 0 ? V.owner[f.v] : 0], on = b && b.alive && b.index === 0 && (f.v < 0 || V.integrity[f.v]) && b.M[5] > .3; if (!on) { f.k = 0; continue; } const m = b.matrix, p = f.p; f.x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]; f.y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]; f.z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]; f.pw = pw; f.want = 0; const d = Math.hypot(f.x - cp.x, f.y - cp.y, f.z - cp.z) - f.k * 25; if (d > 1400 || sea.heightAt(f.x, f.z) > f.y) continue; if (d < d1) { b2 = b1; d2 = d1; b1 = f; d1 = d; } else if (d < d2) { b2 = f; d2 = d; } } }
    if (b1) b1.want = 1; if (b2) b2.want = 1; let used = 0; for (const L of list) for (const f of L.lights.floods) { if (!(f.want || f.k > 0)) continue; f.k = clamp(f.k + (f.want ? dt : -dt) * 2, 0, 1); if (f.k > 0 && used < 2) { used++; if (!slot(this.G.effects, f.key, f.x, f.y, f.z, f.p[3] * f.k * night * f.pw, 1, .9, .74)) f.k = 0; } }
    this.mesh.visible = this.n > 0; this.g.instanceCount = this.n; if (!this.n) return; this.u.uPx.value = camera.projectionMatrix.elements[5] * env.u.uResolution.value.y * .5; for (const a of [this.P, this.C]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; }
  }
  clear() { this.n = 0; this.mesh.visible = false; }
}
