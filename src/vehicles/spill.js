// What a hit car leaves on the road: crumbs of window glass and pools of oil and coolant that spread. One draw call.
import * as THREE from 'three';
const N = 48, LIFE = 260, { min, max, random, hypot, abs } = Math;
export class Spill {
  constructor(sys) {
    this.sys = sys; this.L = []; this.t = 0; const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); this.a = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aS', this.a);
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, depthWrite: false, roughness: .1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -4 }); m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aS; varying vec4 vS; varying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = aS; vP = position.xz * 2.;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vS; varying vec2 vP; float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n2(vec2 p){ vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1,0)), f.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
float r = length(vP), s = vS.x * 57.; if (vS.y > 1.5) { float w = r + (n2(vP * 2.1 + s) - .5) * .55; float g = n2(vP * vS.w * 1.3 + s) * .5 + n2(vP * vS.w * 5. + s) * .5; diffuseColor = vec4(vec3(.44, .415, .375) * (.85 + .25 * g), smoothstep(1., .25, w) * (.45 + .5 * g) * .8 * vS.z); }
else if (vS.y > .5) { // glass: small cubes, thick in the middle, thinning out
  vec2 q = vP * vS.w * 34. + s, i = floor(q), f = q - i - .5; float a = h2(i), c = cos(a * 6.3), z = sin(a * 6.3); f = mat2(c, z, -z, c) * f; float k = max(abs(f.x), abs(f.y)), d = step(a, .62 * pow(max(0., 1. - r), 1.3) * (.4 + n2(vP * 5. + s))), e = max(fwidth(q.x), fwidth(q.y)); float on = d * smoothstep(.3, .22, k); on = mix(on, .3 * .62 * pow(max(0., 1. - r), 1.3), smoothstep(.5, 1.4, e));
  diffuseColor = vec4(mix(vec3(.30, .38, .37), vec3(.78, .86, .85), h2(i + 9.)), on * .85 * vS.z); }
else { float w = r + (n2(vP * 2.3 + s) - .5) * .5 + (n2(vP * 6. + s) - .5) * .16, on = smoothstep(.72, .66, w); diffuseColor = vec4(mix(vec3(.012, .010, .008), vec3(.02, .05, .025), step(.75, fract(vS.x * 7.))), on * .86 * vS.z); }
if (diffuseColor.a < .004) discard;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vS.y > 1.5 ? .97 : vS.y > .5 ? .25 : .08;'); };
    this.mesh = new THREE.InstancedMesh(g, m, N); this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.visible = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 1; this.M = new THREE.Matrix4();
  }
  add(v, lx, lz, r, kind, grow) { const p = v.toWorld(lx, 0, lz, [0, 0, 0]), G = this.sys.G, h = G.solids.groundAt(p[0], p[1] + 1, p[2], 0, 4, v); if (!h || h.kind !== 'ground') return; const y = max(h.point[1], this.sys.env.h(p[0], p[2]) + (v.crown || 0)), e = .6, H = (x, z) => this.sys.env.h(x, z); if (this.L.length >= N) this.L.shift(); this.L.push({ x: p[0], y: y + .02, z: p[2], sx: (H(p[0] + e, p[2]) - H(p[0] - e, p[2])) / (2 * e), sz: (H(p[0], p[2] + e) - H(p[0], p[2] - e)) / (2 * e), r, kind, t: 0, grow, s: random() }); }
  /** Fine dust that settled out of a cloud, over streets and pavements. */
  dust(x, z, r) { const E = this.sys.env, n = this.L.find(q => q.kind === 2 && hypot(q.x - x, q.z - z) < r * .45); if (n) { n.r = max(n.r, r); return; } const y = E.h(x, z), e = min(4, r * .5), sx = (E.h(x + e, z) - E.h(x - e, z)) / (2 * e), sz = (E.h(x, z + e) - E.h(x, z - e)) / (2 * e); if (!(abs(sx) < .3 && abs(sz) < .3)) return; if (this.L.length >= N) this.L.shift(); this.L.push({ x, y: y + .04, z, sx, sz, r, kind: 2, t: 0, grow: 9, s: random() }); }
  glass(v, x, z, r) { this.add(v, x, z, r, 1, 0); }
  pool(v, x, z, r) { this.add(v, x, z, r, 0, 22); }
  draw(dt) { const L = this.L, O = this.sys.view.org, E = this.M.elements, A = this.a.array; let n = 0; for (let i = L.length; i--;) { const q = L[i]; q.t += dt; if (q.t > LIFE) { L.splice(i, 1); continue; } const r = 2 * q.r * (q.grow ? .15 + .85 * (1 - Math.exp(-q.t / q.grow * 2.5)) : 1); E.fill(0); E[0] = r; E[1] = r * q.sx; E[5] = 1; E[9] = r * q.sz; E[10] = r; E[12] = q.x - O[0]; E[13] = q.y - O[1]; E[14] = q.z - O[2]; E[15] = 1; this.mesh.setMatrixAt(n, this.M); A.set([q.s, q.kind, min(1, (LIFE - q.t) / 20), q.r], n * 4); n++; }
    this.mesh.count = n; this.mesh.visible = n > 0; if (n) { this.mesh.instanceMatrix.needsUpdate = true; this.a.needsUpdate = true; } }
  clear() { this.L.length = 0; this.mesh.count = 0; this.mesh.visible = false; }
}
