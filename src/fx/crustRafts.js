// Lava that meets the sea: plates of black crust with glowing cracks. They float on the swell, jostle, drift, break into pieces and go under.
// Opaque and lit like everything else, so the sea shades and covers them by itself. Nothing is drawn or computed while there are none.
import * as THREE from 'three'; import { env } from '../core/env.js'; import { LAVA_GLSL } from './lava.js';
const MAX = 56, K = 12, RINGS = [.0, .34, .62, .82, .95, 1.0, 1.06], SEG = 26, R = Math.random, rr = (a, b) => a + (b - a) * R();
function plate() { // unit disc, x z = place, y = share of the thickness
  const P = [0, 1, 0], I = [], H = [1, 1, .97, .90, .66, .12, -1.4]; for (let q = 1; q < RINGS.length; q++) for (let s = 0; s < SEG; s++) { const a = (s + (q & 1) * .5) / SEG * 6.28318; P.push(Math.cos(a) * RINGS[q], H[q], Math.sin(a) * RINGS[q]); }
  for (let s = 0; s < SEG; s++) I.push(0, 1 + (s + 1) % SEG, 1 + s); for (let q = 1; q < RINGS.length - 1; q++) for (let s = 0; s < SEG; s++) { const a = 1 + (q - 1) * SEG + s, b = 1 + (q - 1) * SEG + (s + 1) % SEG, c = a + SEG, d = b + SEG; I.push(a, b, c, b, d, c); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((v, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(I); return g;
}
const VS = `attribute vec4 r0,r1,r2; varying vec3 vL; varying vec4 vR; varying vec3 vUp;
float rim(float a,float s){ return 1.+.17*sin(a*2.+s*31.)+.12*sin(a*3.+s*57.)+.08*sin(a*5.+s*83.)+.05*sin(a*9.+s*19.); }\n`;
const FS = `varying vec3 vL; varying vec4 vR; varying vec3 vUp; uniform sampler2D uExpo; uniform float uSec; float dwCrack,dwCell,dwLump; ${LAVA_GLSL}
vec2 dwh(vec2 p){ vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); a+=dot(a,a.yzx+33.33); return fract((a.xx+a.yz)*a.zy); }
float dwn(vec2 p){ vec2 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return mix(mix(dwh(i).x,dwh(i+vec2(1,0)).x,f.x),mix(dwh(i+vec2(0,1)).x,dwh(i+vec2(1,1)).x,f.x),f.y); }
// distance to the nearest border between two cells, and a number for the cell
vec2 dwv(vec2 p){ vec2 n=floor(p),f=p-n,mr=vec2(0.),mg=vec2(0.); float md=9.; for(int j=-1;j<2;j++)for(int i=-1;i<2;i++){ vec2 g=vec2(float(i),float(j)),r=g+.12+.76*dwh(n+g)-f; float d=dot(r,r); if(d<md){ md=d; mr=r; mg=g; } }
 float id=dwh(n+mg+3.3).y; md=9.; for(int j=-1;j<2;j++)for(int i=-1;i<2;i++){ vec2 g=mg+vec2(float(i),float(j)),r=g+.12+.76*dwh(n+g)-f; vec2 e=r-mr; if(dot(e,e)>1e-4) md=min(md,dot(.5*(mr+r),normalize(e))); } return vec2(md,id); }\n`;
export class CrustRafts {
  constructor() {
    this.n = 0; this.D = new Float32Array(MAX * K); this.t = 0; this.k = 0; const g = this.geo = plate(), b = this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX * 12), 12, 1); b.setUsage(THREE.DynamicDrawUsage); ['r0', 'r1', 'r2'].forEach((a, i) => g.setAttribute(a, new THREE.InterleavedBufferAttribute(b, 4, i * 4))); g.instanceCount = 0;
    const u = this.u = { uExpo: { value: null }, uSec: { value: 0 } }, m = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: .8 });
    m.onBeforeCompile = s => { Object.assign(s.uniforms, u);
      s.vertexShader = VS + s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 U=normalize(vec3(r1.x,1.,r1.y)); vec3 objectNormal=U; vUp=U;').replace('#include <begin_vertex>', `float an=atan(position.z,position.x)+r1.z,ln=length(position.xz),rm=rim(an,r1.w); vec2 q=position.xz*rm*r0.w; vL=vec3(q,ln); vR=vec4(r2.xyz,r1.w);
 vec3 A=normalize(cross(U,vec3(sin(r1.z),0.,cos(r1.z)))),B=cross(A,U); float th=r2.w*(position.y+(ln<.9?.35*sin(q.x*3.1+r1.w*40.)*sin(q.y*2.7+r1.w*70.):0.)); vec3 transformed=r0.xyz+A*q.x+B*q.y+U*th;`);
      s.fragmentShader = FS + s.fragmentShader.replace('#include <color_fragment>', `vec2 dq=vL.xy+vR.w*93.; dq+=.10*vec2(dwn(dq*5.),dwn(dq*5.+9.)); vec2 v1=dwv(dq*1.15),v2=dwv(dq*3.1+4.); dwCell=v1.y; float age=vR.x,late=smoothstep(.55,1.,age);
 dwCrack=min(v1.x/1.15,v2.x/3.1+.05+.20*v2.y); dwLump=dwn(dq*3.)*.6+dwn(dq*9.)*.4; if(v1.x/1.15<late*.16||vL.z>1.-late*.35*dwLump&&vL.z>.6&&late>.05) discard; // late in its life it falls apart along the big cracks
 diffuseColor.rgb=mix(vec3(.012,.011,.011),vec3(.060,.052,.047),dwLump*dwLump)*(.75+.5*v2.y);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.42,.92,smoothstep(.3,.6,dwLump));')
        .replace('#include <normal_fragment_maps>', `{ vec3 gx=dFdx(-vViewPosition),gy=dFdy(-vViewPosition); float hh=dwLump*.09+.05*smoothstep(0.,.10,dwCrack)+.02*dwCell,dx=dFdx(hh),dy=dFdy(hh); vec3 r1=cross(gy,normal),r2=cross(normal,gx); float dt=dot(gx,r1); normal=normalize(abs(dt)*normal-sign(dt)*(dx*r1+dy*r2)); }`)
        .replace('#include <emissivemap_fragment>', `float gl=1./clamp(texelFetch(uExpo,ivec2(0),0).r,.03,9.); float T=vR.y+90.*(dwn(dq*1.3+uSec*.35)-.5); float wd=mix(.075,.030,smoothstep(0.,.75,age)); float cr=smoothstep(wd,wd*.25,dwCrack)*(.55+.45*dwCell); // the cracks close up from the rim while they cool
 float seep=smoothstep(.35,0.,age)*smoothstep(.52,.75,dwn(dq*2.2+7.)); totalEmissiveRadiance+=1.9*pow(gl,.88)*(hotc(T-130.*vL.z*vL.z)*cr+hotc(T-170.)*seep*.8+hotc(T-330.)*smoothstep(.20,0.,dwCrack)*.6);`); }; m.customProgramCacheKey = () => 'dwcrust1';
    const e = this.mesh = new THREE.Mesh(g, m); e.frustumCulled = false; e.visible = false; e.receiveShadow = true; e.castShadow = false;
  }
  /** A new plate of radius r at x z, moving outward with vx vz. */
  add(x, z, r, vx, vz, T = 1150, life = rr(8, 13)) { let i = this.n; if (i >= MAX) return -1; this.n++; const D = this.D, o = i * K; D[o] = x; D[o + 1] = -1e9; /* not on the sea yet */ D[o + 2] = z; D[o + 3] = r; D[o + 4] = vx; D[o + 5] = vz; D[o + 6] = 0; D[o + 7] = life; D[o + 8] = R(); D[o + 9] = T; D[o + 10] = 0; D[o + 11] = 0; return i; }
  /** ocean: heightAt; hiss(x, y, z, r, heat): steam from the edge of a plate. */
  update(dt, ocean, expo, hiss) {
    if (!this.n) { if (this.mesh.visible) { this.mesh.visible = false; this.geo.instanceCount = 0; } return; } this.t += dt; this.u.uSec.value = this.t; this.u.uExpo.value = expo; this.k++; const D = this.D, A = this.buf.array, wx = Math.cos(env.windDir) * env.wind * .022, wz = Math.sin(env.windDir) * env.wind * .022;
    if (dt > 0) { for (let i = 0; i < this.n; i++) { const o = i * K; for (let j = i + 1; j < this.n; j++) { const p = j * K, dx = D[p] - D[o], dz = D[p + 2] - D[o + 2], m = (D[o + 3] + D[p + 3]) * .92, d2 = dx * dx + dz * dz; if (d2 > m * m) continue; const d = Math.sqrt(d2) + 1e-3, f = Math.min(1.6, (m - d) * 2.2) * dt, a = D[p + 3] / (D[o + 3] + D[p + 3]); D[o + 4] -= dx / d * f * a * 2; D[o + 5] -= dz / d * f * a * 2; D[p + 4] += dx / d * f * (1 - a) * 2; D[p + 5] += dz / d * f * (1 - a) * 2; D[o] -= dx / d * f * a * .5; D[p] += dx / d * f * (1 - a) * .5; D[o + 2] -= dz / d * f * a * .5; D[p + 2] += dz / d * f * (1 - a) * .5; } }
      for (let i = 0; i < this.n;) { const o = i * K, r = D[o + 3]; D[o + 6] += dt; const t = D[o + 6] / D[o + 7]; if (t >= 1 || !(ocean.heightAt)) { this.n--; if (i !== this.n) D.copyWithin(o, this.n * K, this.n * K + K); continue; }
        const e = Math.exp(-.55 * dt); D[o + 4] = D[o + 4] * e + wx * (1 - e); D[o + 5] = D[o + 5] * e + wz * (1 - e); D[o] += D[o + 4] * dt; D[o + 2] += D[o + 5] * dt; D[o + 8 + 1] -= dt * (15 + 9 / r); // smaller plates cool faster
        if (t > .48 && r > .95 && this.n < MAX - 3) { const n = r > 1.7 ? 4 : 3, a0 = R() * 6.283, T = D[o + 9], x = D[o], z = D[o + 2], vx = D[o + 4], vz = D[o + 5]; for (let q = 0; q < n; q++) { const a = a0 + q / n * 6.283 + rr(-.3, .3), c = Math.cos(a), s = Math.sin(a), k = r * rr(.40, .60); const j = this.add(x + c * r * .5, z + s * r * .5, k, vx + c * rr(.25, .6), vz + s * rr(.25, .6), T + 60, rr(4, 7.5)); if (j >= 0) D[j * K + 1] = D[o + 1]; } if (D[o + 1] > -1e6) hiss?.(x, D[o + 1], z, r, 1); D[o + 6] = D[o + 7]; continue; }
        if (hiss && D[o + 1] > -1e6 && R() < dt * 2.4 * (1 - t) * Math.min(1.5, r)) { const a = R() * 6.283; hiss(D[o] + Math.cos(a) * r * .8, D[o + 1], D[o + 2] + Math.sin(a) * r * .8, r, 1 - t); } i++; } }
    for (let i = 0, p = 0; i < this.n; i++, p += 12) { const o = i * K, x = D[o], z = D[o + 2], r = D[o + 3], t = D[o + 6] / D[o + 7], first = !(D[o + 1] > -1e6); if (first || (i + this.k) % 2 === 0) { const h = ocean.heightAt(x, z), q = Math.max(.6, r * .8), a = first ? 1 : Math.min(1, dt * 14); D[o + 1] = first ? h : D[o + 1] + (h - D[o + 1]) * Math.min(1, dt * 22); D[o + 10] += ((h - ocean.heightAt(x + q, z)) / q - D[o + 10]) * a; D[o + 11] += ((h - ocean.heightAt(x, z + q)) / q - D[o + 11]) * a; }
      const grow = Math.min(1, .35 + D[o + 6] * 1.6), s = Math.max(0, (t - .72) / .28), roll = s * s * .8, th = Math.min(.24, .07 + .085 * r); A[p] = x; A[p + 1] = D[o + 1] + th * .15 - s * s * (th * 2.2 + .9); A[p + 2] = z; A[p + 3] = r * grow; A[p + 4] = D[o + 10] + roll * Math.cos(D[o + 8] * 40); A[p + 5] = D[o + 11] + roll * Math.sin(D[o + 8] * 40); A[p + 6] = D[o + 8] * 6.283; A[p + 7] = D[o + 8]; A[p + 8] = t; A[p + 9] = Math.max(500, D[o + 9]); A[p + 10] = s; A[p + 11] = th; }
    this.mesh.visible = this.n > 0; this.geo.instanceCount = this.n; this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, this.n * 12); this.buf.needsUpdate = true;
  }
  clear() { this.n = 0; this.t = 0; this.mesh.visible = false; this.geo.instanceCount = 0; }
}
