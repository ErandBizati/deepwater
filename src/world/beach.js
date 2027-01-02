// What lies and stands on the sand: weed, shells and driftwood along every shore; umbrellas, loungers, towels, nets, watch cabins and dune fences on the bathing beaches. And marks.js' cousin: footprints and tyre tracks.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { RES, CELL, ORIGIN_X, ORIGIN_Z } from './layout.js';
import { BEACHES, warp } from './plan.js';
import { rng } from './leaves.js';
import { HEIGHT_VS } from './bake.js';
import { shared } from './material.js';
/** Fills flora with beach things. sand: indices of bare sandy cells near the sea, gathered while the plants were placed. Draws its own lot. */
export function* dress(fl, hf, sand, plan) {
  const r = rng(777), keep = fl.r, H = hf.height; fl.r = r; const nz = (x, z, f, s) => { const a = x * f + s, b = z * f - s; return .5 + .25 * (Math.sin(a + 1.7 * Math.sin(b * .7)) + Math.sin(b * 1.3 + 1.9 * Math.sin(a * .8 + 2))); };
  const bare = (x, z) => hf.maskAt(x, z, 1) < 45 && hf.maskAt(x, z, 0) < 50 && hf.coverAt(x, z, 0) < 60 && hf.coverAt(x, z, 1) < 40 && hf.heightAt(x, z) > .9, rise = (x, z, w) => -Math.hypot(hf.heightAt(x + 1, z) - hf.heightAt(x - 1, z), hf.heightAt(x, z + 1) - hf.heightAt(x, z - 1)) / 2 * w - .012, put = (k, x, z, o) => { if (bare(x, z)) fl.add(k, x, z, o.s || 1, { lean: 0, sink: k === 'towel' ? rise(x, z, .8) : .02, ...o }); };
  /** a place to lie: sea = unit vector towards the water */
  const spot = (x, z, sea, side) => { const yaw = Math.atan2(-sea[0], sea[1]), hue = r() * 2 - 1, u = r(); put('umbrella', x, z, { yaw: r() * 6.283, hue, s: .92 + .16 * r() }); if (u < .72) for (const g of [-1, 1]) if (g < 0 || u < .56) put('lounger', x + side[0] * g * .78 + sea[0] * .5, z + side[1] * g * .78 + sea[1] * .5, { yaw: yaw + (r() - .5) * .22, hue }); if (u > .5) put('towel', x + side[0] * (1.9 + r()) - sea[0] * r(), z + side[1] * (1.9 + r()) - sea[1] * r(), { yaw: yaw + (r() - .5) * .8, hue: r() * 2 - 1 }); };
  let n = 0; for (const o of sand) {
    if (++n % 3000 === 0) yield; const i = o % RES, j = o / RES | 0; if (i < 4 || j < 4 || i > RES - 5 || j > RES - 5) continue; const h = H[o], gx = H[o + 3] - H[o - 3], gz = H[o + 3 * RES] - H[o - 3 * RES], l = Math.hypot(gx, gz), q = r(), u = r(), v = r(), x = ORIGIN_X + (i + .5 + (u - .5) * 1.9) * CELL, z = ORIGIN_Z + (j + .5 + (v - .5) * 1.9) * CELL; if (l > 4.5 || l < .02) continue; const sea = [-gx / l, -gz / l], along = Math.atan2(sea[0], -sea[1]);
    if (h < .98) { if (q < .10 + .22 * nz(x, z, .05, 7)) fl.add('shells', x, z, .7 + .6 * r(), { lean: 0, sink: rise(x, z, .3), yaw: r() * 6.283 }); }
    else if (h < 1.24) { if (q < .85 * nz(x, z, .035, 3) ** 2) fl.add('wrack', x, z, .6 + .7 * r(), { lean: 0, sink: rise(x, z, .5), yaw: along + (r() - .5) }); else if (q > .994) fl.add('drift', x, z, .5 + .5 * r(), { lean: .05, sink: .03, yaw: along + (r() - .5) * 1.2 }); }
    else if (h < 1.9 && q < .0016 && BEACHES.every(b => Math.hypot(x - b.a[0], z - (b.a[1] + b.b[1]) / 2) > 1300)) { const side = [-sea[1], sea[0]]; spot(x, z, sea, side); if (r() < .6) spot(x + side[0] * 4.6, z + side[1] * 4.6, sea, side); }
    else if (h < 2 && q > .9988) fl.add('drift', x, z, .6 + .5 * r(), { lean: .05, sink: .04, yaw: r() * 6.283 });
  }
  for (const b of BEACHES) { const L = Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]), d = [(b.b[0] - b.a[0]) / L, (b.b[1] - b.a[1]) / L]; let nx = -d[1], nz0 = d[0], last = null, fence = null; const at = s => warp(b.a[0] + d[0] * s, b.a[1] + d[1] * s);
    { const [x, z] = at(L / 2); let p = 0, m = 0; for (let t = 20; t < 200; t += 20) { p += hf.heightAt(x + nx * t, z + nz0 * t); m += hf.heightAt(x - nx * t, z - nz0 * t); } if (p < m) { nx = -nx; nz0 = -nz0; } } const sea = [-nx, -nz0]; // n points inland
    const shore = s => { const [x, z] = at(s); for (let t = -170; t < 170; t += 1.5) if (hf.heightAt(x + nx * t, z + nz0 * t) > .35 && hf.heightAt(x + nx * (t + 7), z + nz0 * (t + 7)) > .4) return [x + nx * t, z + nz0 * t]; return null; };
    for (let s = 8, k = 0; s < L - 8; s += 2.4, k++) { if (k % 40 === 0) yield; const p = shore(s); if (!p) { fence = null; continue; } const P = t => [p[0] + nx * t, p[1] + nz0 * t]; let t0 = 0; while (t0 < 40 && hf.heightAt(...P(t0)) < 1.32) t0++; if (t0 >= 40) continue;
      if (k % 2 === 0) for (let row = 0; row < 4; row++) { const g = nz(p[0], p[1], .019, 11 + row * 3); if (r() < (g - .34) * (1.05 - row * .16)) { const c = P(t0 + 4 + row * 6.2 + r() * 1.8); spot(c[0] + d[0] * (r() - .5) * 1.4, c[1] + d[1] * (r() - .5) * 1.4, sea, d); } else r(); }
      if (k % 92 === 40) { const c = P(t0 + 33); put('net', c[0], c[1], { yaw: Math.atan2(nz0, nx) }); } if (k % 98 === 12) { const c = P(t0 + 1.5); put('hut', c[0], c[1], { yaw: Math.atan2(-sea[0], sea[1]), hue: r() * 2 - 1, sink: .05 }); }
      let t1 = t0 + 8; while (t1 < b.width + 25 && bare(...P(t1))) t1 += 1; const e = P(t1 - 1.6); if (fence && t1 < b.width + 24 && k % 22 > 2) { const w = Math.hypot(e[0] - fence[0], e[1] - fence[1]); if (w < 4.2) put('fence', (e[0] + fence[0]) / 2, (e[1] + fence[1]) / 2, { yaw: Math.atan2(e[1] - fence[1], e[0] - fence[0]), s: 1 }); } fence = e; } }
  fl.r = keep;
}
const KIND = { foot: [0, .115, .29, 1], tyre: [1, .22, 1.25, .8], paw: [2, 1.1, 1.5, 1], drag: [3, .5, 1.3, .7] }, MAX = 2048;
/** Prints in sand and earth, darker in the hollow and lighter on the rim: they multiply what the ground looks like, so light and shade stay right. One call costs a few array writes. */
export class Marks {
  constructor(hf) {
    this.hf = hf; this.i = 0; this.n = 0; this.lo = MAX; this.hi = -1; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, -.5, .5, 0, -.5, -.5, 0, .5, .5, 0, .5, -.5, 0, 0, .5, 0, 0], 3)); g.setIndex([0, 4, 1, 1, 4, 5, 4, 2, 5, 5, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); for (const q of [this.a, this.b]) q.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); g.instanceCount = 0; this.u = { ...env.u, uHeightT: shared.uHeightT, uNow: { value: 0 }, uSwash: { value: .3 } };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: `attribute vec4 iA,iB; uniform float uNow,uSwash; varying vec2 vU; varying vec2 vK; ${HEIGHT_VS} void main(){ float c=cos(iA.z),s=sin(iA.z); vec2 p=vec2(position.x*iB.x,position.z*iB.y), w=iA.xy+vec2(c*p.x-s*p.y,s*p.x+c*p.y); float h=groundH(w), age=uNow-iA.w; vU=position.xz*2.; vK=vec2(iB.z,iB.w*smoothstep(150.,60.,age)*(1.-smoothstep(uSwash+.12,uSwash-.05,h)*smoothstep(3.,8.,age))*smoothstep(70.,40.,distance(cameraPosition.xz,w))); gl_Position=vK.y>.01?projectionMatrix*viewMatrix*vec4(w.x,h+.012,w.y,1.):vec4(2.,2.,2.,1.); }`,
      fragmentShader: `varying vec2 vU; varying vec2 vK; float el(vec2 p,vec2 c,vec2 r){ return length((p-c)/r); } void main(){ vec2 p=vU; float d; if(vK.x<.5){ float a=el(p,vec2(.05,.42),vec2(.78,.52)), b=el(p,vec2(-.05,-.62),vec2(.58,.34)), m=el(p,vec2(.16,-.1),vec2(.44,.5)); d=min(min(a,b),m); } else if(vK.x<1.5){ float t=abs(fract(p.y*6.+abs(p.x)*1.2)-.5)*2.; d=max(abs(p.x)*1.15,.62+.45*smoothstep(.35,.75,t)*step(abs(p.x),.8)); } else if(vK.x<2.5){ d=el(p,vec2(0.,-.25),vec2(.62,.6)); for(int i=-1;i<2;i++) d=min(d,el(p,vec2(float(i)*.42,.5-.12*abs(float(i))),vec2(.2,.42))); } else d=abs(p.x)*1.1;
        float inn=smoothstep(1.,.72,d), rim=smoothstep(1.34,1.08,d)*smoothstep(.92,1.04,d); float shade=1.-inn*(.36+.12*p.y)+rim*.13; float edge=vK.x>.5&&vK.x<1.5||vK.x>2.5?1.:smoothstep(1.,.9,max(abs(p.x),abs(p.y))); gl_FragColor=vec4(vec3(mix(1.,shade,vK.y*edge)),1.); }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.name = 'prints'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 3; this.now = 0;
  }
  /** kind: foot | tyre | paw | drag. yaw: direction of travel as atan2(dz, dx). Returns false where the ground takes no print. */
  mark(x, z, kind = 'foot', yaw = 0, size = 1) {
    const K = KIND[kind], hf = this.hf; if (!K || !hf.isReady) return false; const pave = hf.coverAt(x, z, 1); if (pave > 60 || hf.maskAt(x, z, 0) > 110) return false; const h = hf.heightAt(x, z); if (h < .06) return false; const green = Math.max(hf.maskAt(x, z, 1), hf.coverAt(x, z, 0)) / 255; if (green > .45 && kind === 'foot') return false;
    const i = this.i++ % MAX, o = i * 4, A = this.a.array, B = this.b.array; A[o] = x; A[o + 1] = z; A[o + 2] = yaw - Math.PI / 2; A[o + 3] = this.now; B[o] = K[1] * size * 1.3; B[o + 1] = K[2] * size * (kind === 'foot' ? 1.15 : 1); B[o + 2] = K[0]; B[o + 3] = K[3] * (green > .45 ? .55 : 1); if (i < this.lo) this.lo = i; if (i > this.hi) this.hi = i; this.n = Math.min(MAX, this.i); this.lastT = this.now; return true;
  }
  update(dt, swash) { if (!this.n) return; this.now += dt; this.u.uNow.value = this.now; this.u.uSwash.value = swash; const m = this.mesh; m.visible = this.now - this.lastT < 150; if (!m.visible) { this.clear(); return; } m.geometry.instanceCount = this.n; if (this.hi >= 0) { for (const q of [this.a, this.b]) { q.clearUpdateRanges(); q.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4); q.needsUpdate = true; } this.lo = MAX; this.hi = -1; } }
  clear() { this.i = this.n = 0; this.now = 0; this.lastT = 0; this.lo = MAX; this.hi = -1; this.mesh.visible = false; this.mesh.geometry.instanceCount = 0; }
}
/** Tracks behind the player and behind cars near the camera, read from their positions; nobody has to call anything. */
export class Tracks {
  constructor(G) { this.G = G; this.p = null; this.side = 1; }
  update(T) {
    const G = this.G, c = G.camera?.position, d = G.control === 'foot' ? G.player?.d : null; if (!T?.marks_ || !c) return;
    if (d?.pos) { const p = d.pos, q = this.p; if (!q) this.p = [p[0], p[2]]; else { const x = p[0] - q[0], z = p[2] - q[1], l = Math.hypot(x, z); if (l > 4) this.p = [p[0], p[2]]; else if (l > .72) { const s = this.side = -this.side; if (Math.abs(p[1] - T.heightAt(p[0], p[2])) < .35) T.mark(p[0] - z / l * .11 * s, p[2] + x / l * .11 * s, 'foot', Math.atan2(z, x)); this.p = [p[0], p[2]]; } } } else this.p = null;
  }
}
