// Flying window glass: ballistic instanced splinters, animated entirely on the GPU. Created on first use.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { AERIAL_GLSL } from '../core/glsl.js';
import { retire } from './material.js';
const MAX = 3072;
export class Shards {
  constructor(parent) {
    const g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-.5, -.45, 0, .55, -.3, 0, -.1, .6, 0, .35, .4, 0]), 3)); g.setIndex([0, 1, 2, 1, 3, 2]);
    const at = (k, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; }; this.p = at('iP', 4); this.v = at('iV', 4); g.instanceCount = 0; this.n = 0; this.used = 0; this.last = -1e9; this.lo = MAX; this.hi = 0;
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...env.u },
      vertexShader: `attribute vec4 iP; attribute vec4 iV; uniform float uTime; varying vec3 vW; varying vec3 vN; varying float vA; void main(){ float t=uTime-iP.w,k=.55; float s=fract(iV.w*17.3)*.9+.1,sz=mix(.05,.24,pow(fract(iV.w*7.1),3.)); vec3 p=iP.xyz+iV.xyz*(1.-exp(-k*t))/k; p.y-=min(4.9*t*t,14.*max(t-.5,0.)+4.9*.5); vec3 ax=normalize(vec3(fract(iV.w*3.7)-.5,fract(iV.w*5.9)-.5,fract(iV.w*9.1)-.5)+1e-3); float a=t*(5.+s*14.)+s*40.,c=cos(a),n=sin(a); vec3 q=position*sz; q=q*c+cross(ax,q)*n+ax*dot(ax,q)*(1.-c); vec3 m=vec3(0.,0.,1.); m=m*c+cross(ax,m)*n+ax*ax.z*(1.-c); vW=p+q; vN=m; vA=t<0.||t>7.||p.y<-.2?0.:1.; gl_Position=vA>0.?projectionMatrix*viewMatrix*vec4(vW,1.):vec4(2.,2.,2.,1.); }`,
      fragmentShader: 'varying vec3 vW; varying vec3 vN; varying float vA; uniform vec3 uCamPos; uniform vec3 uSunColor; uniform vec3 uSkyAmbient; uniform samplerCube uEnvCube;' + AERIAL_GLSL + `void main(){ vec3 N=normalize(vN),V=normalize(uCamPos-vW); if(dot(N,V)<0.)N=-N; float f=.06+.94*pow(1.-max(dot(N,V),0.),4.); vec3 R=reflect(-V,N); vec3 e=textureLod(uEnvCube,R,2.).rgb; if(dot(e,e)<1e-6)e=uSkyAmbient; vec3 c=e*f+uSunColor*pow(max(dot(R,uSunDir),0.),60.)*2.5+uSkyAmbient*.10; float a=clamp(f+.30,0.,1.); gl_FragColor=vec4(applyAerial(c/a,uCamPos,vW),a); }` });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.visible = false; parent.add(this.mesh);
  }
  add(x, y, z, vx, vy, vz) { const i = this.n; this.n = (i + 1) % MAX; this.used = Math.max(this.used, i + 1); const A = this.p.array, B = this.v.array, q = i * 4; A[q] = x; A[q + 1] = y; A[q + 2] = z; A[q + 3] = env.u.uTime.value; B[q] = vx; B[q + 1] = vy; B[q + 2] = vz; B[q + 3] = Math.random(); this.last = env.u.uTime.value; this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i + 1); }
  update() { if (this.hi > this.lo) { for (const a of [this.p, this.v]) { a.clearUpdateRanges(); a.addUpdateRange(this.lo * 4, (this.hi - this.lo) * 4); a.needsUpdate = true; } this.lo = MAX; this.hi = 0; this.geo.instanceCount = this.used; } const t = env.u.uTime.value - this.last; this.mesh.visible = t >= -1 && t < 8; }
  dispose() { this.geo.dispose(); retire('shards', this.mat); this.mesh.removeFromParent(); }
}
