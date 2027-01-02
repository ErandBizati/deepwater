// Roaring jets: flare flame, burning well, and the black column of a blowout. Axial billboards with a procedural turbulent body, one draw for all.
import * as THREE from 'three';
import { env } from '../core/env.js';
const MAX = 6, VS = /* glsl */`
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; uniform vec3 uWindV; varying vec2 vQ; varying vec4 vI; varying float vT; varying vec3 vW;
void main(){ float v=position.y,L=iB.w,W=iC.x; vec3 ax=iB.xyz; vec3 bend=uWindV*iC.w*L*v*v; vec3 c=iA.xyz+ax*L*v+bend; c.y+=iC.z>.5&&iC.z<1.5?-L*.10*v*v*v:0.; vec3 tg=normalize(ax*L+2.*uWindV*iC.w*L*v),to=normalize(cameraPosition-c),sd=cross(tg,to); float sl=length(sd); sd=sl>1e-3?sd/sl:vec3(1.,0.,0.);
  float w=W*(iC.z>.5&&iC.z<1.5?mix(.26,1.,pow(v,1.1)):mix(.16,1.,pow(v,.7))); vec3 p=c+sd*position.x*w*1.25; if(sl<.75) p+=normalize(cross(to,sd))*(v-.5)*W*(1.-sl/.75)*.9; vQ=vec2(position.x*1.25,v); vI=vec4(iA.w,iC.y,iC.z,L/W); vW=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const FS = /* glsl */`
uniform float uTime; uniform vec3 uSunColor; uniform vec3 uSkyAmbient; uniform vec3 uSunDir; varying vec2 vQ; varying vec4 vI; varying vec3 vW;
float h(vec2 q){ return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 q){ vec2 i=floor(q),f=fract(q); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 q){ return n(q)*.52+n(q*2.13+7.1)*.27+n(q*4.31+3.7)*.14+n(q*8.7+1.3)*.07; }
void main(){ float v=vQ.y,x=vQ.x,s=vI.x,K=vI.y; if(K<=.002) discard; float asp=vI.w;
  if(vI.z>.5){ // liquid: dense ropes of oil in a haze of drops
    float t=uTime*2.6; vec2 q=vec2(x*3.2,v*asp*2.2-t*3.); float a=fb(q+s),b=fb(vec2(x*9.,v*asp*5.-t*7.)+s*2.); float core=1.-smoothstep(.25,.95,abs(x+(a-.5)*.55)); float d=core*smoothstep(.06+.45*v,.40+.40*v,a*.62+b*.45+.25*(1.-v)); d=max(d,(1.-smoothstep(.1,.42,abs(x)))*(1.-smoothstep(.45,.95,v)))*(1.-smoothstep(.74,1.,v))*K; d=clamp(d,0.,.97); if(d<.01) discard;
    float lt=.35+.65*b; vec3 c=vec3(.016,.011,.007)*(uSkyAmbient*1.2+uSunColor*(.12+.25*lt))+vec3(.05)*uSunColor*pow(max(b-.55,0.)*2.,3.)*.25; gl_FragColor=vec4(c*d,d); return; }
  float t=uTime,sp=1.5+.9/max(.6,asp*.3); float up=v*asp; float w1=fb(vec2(x*1.3+s,up*1.15-t*sp*1.7)),w2=fb(vec2(x*2.7-s,up*2.4-t*sp*3.1)); float xx=x+(w1-.5)*1.15*smoothstep(0.,.5,v)+(w2-.5)*.4*smoothstep(0.,.3,v);
  float body=1.-smoothstep(.12,.92-.25*v,abs(xx)); float tip=1.-smoothstep(.42+.42*w1,.72+.40*w1,v); float d=body*tip; d*=smoothstep(.0,.05,v+.02); float e=d*(.55+.9*w2); float hot=clamp(e*1.5-.12-.38*v,0.,1.);
  float A=smoothstep(.06,.42,e)*K; if(A<.008) discard;
  vec3 c=mix(vec3(1.6,.16,.015),vec3(7.,1.7,.18),smoothstep(.05,.4,hot)); c=mix(c,vec3(19.,8.6,2.2),smoothstep(.35,.75,hot)); c=mix(c,vec3(34.,22.,10.),smoothstep(.72,1.,hot)); float soot=smoothstep(.5,1.,v)*(1.-hot)*.75; c*=1.-soot; vec3 ga=c; gl_FragColor=vec4(ga*A,A*(.55+.4*soot)); }`;
export class Flames {
  constructor() {
    const g = this.g = new THREE.InstancedBufferGeometry(), P = [], I = [], N = 18; for (let i = 0; i <= N; i++) P.push(-1, i / N, 0, 1, i / N, 0); for (let i = 0; i < N; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
    this.a = ['iA', 'iB', 'iC'].map(k => { const b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, b); return b; });
    this.u = { uTime: env.u.uTime, uSunColor: env.u.uSunColor, uSkyAmbient: env.u.uSkyAmbient, uSunDir: env.u.uSunDir, uWindV: { value: new THREE.Vector3() } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 30 /* over its own smoke */; this.n = 0; g.instanceCount = 0;
  }
  begin() { this.n = 0; }
  /** x,y,z base; d unit axis; L length, W half width in metres; k 0..1; kind 0 flame, 1 oil column; lean = share of the wind that bends it. */
  add(x, y, z, d, L, W, k, kind, lean, seed) { if (this.n >= MAX || !(k > .002)) return; const o = this.n++ * 4, [A, B, C] = this.a.map(b => b.array); A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = seed; B[o] = d[0]; B[o + 1] = d[1]; B[o + 2] = d[2]; B[o + 3] = L; C[o] = W; C[o + 1] = k; C[o + 2] = kind; C[o + 3] = lean; }
  end() { if (!this.n) { this.mesh.visible = false; return; } this.mesh.visible = true; this.g.instanceCount = this.n; for (const b of this.a) b.needsUpdate = true; this.u.uWindV.value.set(Math.cos(env.windDir) * env.wind * .03, 0, Math.sin(env.windDir) * env.wind * .03); }
}
