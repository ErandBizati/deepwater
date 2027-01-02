// What the camera itself does: the motion picture (how far every pixel came since the last frame), motion blur, the blur of a long lens, beams in the air, and the colour grade of the hour.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { DEPTH_GLSL } from '../core/glsl.js';
import { TAG_GLSL } from '../core/lights.js';
import { Pass, makeRT } from './fullscreen.js';
import { RAYS } from './light.js';
import { Gather, WRECKS } from './gather.js';
const V = value => ({ value }), IGN = 'float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}\n';

const STILL = /* glsl */`uniform sampler2D uDepth; uniform mat4 uReproj;
void main(){ float d=texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r; vec4 c=uReproj*vec4(vUv*2.-1.,d*2.-1.,1.); vec2 v=c.w>1e-6?c.xy/c.w*.5+.5-vUv:vec2(0.); o=vec4(clamp(v,-2.,2.),0.,1.); }`;
const BOX_V = /* glsl */`precision highp float; precision highp int; in vec3 position; in vec4 n0,n1,n2,i0,i1,i2,w0,w1,w2,iH,iM; uniform mat4 uVPr; flat out vec4 a0,a1,a2,b0,b1,b2,h,mi;
void main(){ vec4 p=vec4(position*2.*iH.xyz*1.03+iM.xyz,1.); h=iH; mi=iM; a0=i0;a1=i1;a2=i2; b0=w0;b1=w1;b2=w2; gl_Position=uVPr*vec4(dot(n0,p),dot(n1,p),dot(n2,p),1.); }`;
const BOX_F = 'precision highp float; precision highp int; precision highp sampler2D;\n' + DEPTH_GLSL + RAYS + TAG_GLSL + /* glsl */`layout(location=0) out highp vec4 o; flat in vec4 a0,a1,a2,b0,b1,b2,h,mi; uniform sampler2D uDepth,uTag; uniform mat4 uPrevR; uniform vec2 uFull;
uniform highp sampler3D uOwn0,uOwn1,uOwn2,uOwn3,uDen0,uDen1,uDen2,uDen3; uniform vec4 uGrid[4],uBnd[132],uBndR[4]; uniform vec3 uDenI[4];
// a broken ship: how far, in cells, is this spot from the nearest cell of this piece? 9: nowhere near, or another piece is nearer
vec2 cellOf(int s,ivec3 k){ return s==0?texelFetch(uOwn0,k,0).rg:s==1?texelFetch(uOwn1,k,0).rg:s==2?texelFetch(uOwn2,k,0).rg:texelFetch(uOwn3,k,0).rg; }
vec3 dentOf(int s,vec3 u){ return s==0?textureLod(uDen0,u,0.).xyz:s==1?textureLod(uDen1,u,0.).xyz:s==2?textureLod(uDen2,u,0.).xyz:textureLod(uDen3,u,0.).xyz; }
uniform int uMany; // 27 + 125: the cells round a spot, first near, then farther. A uniform, so that no compiler writes the loop out
float ours(int s,vec3 l,int id){
  vec4 R=uBndR[s]; if(R.w>.5){ float x=clamp((l.x-R.x)*R.y,0.,31.999); int i=int(x); vec3 v=mix(uBnd[s*33+i].xyz,uBnd[s*33+i+1].xyz,x-float(i)); float cs=cos(v.z),sn=sin(v.z),y=l.y-R.z-v.x,z=l.z-v.y; l.y=R.z+y*cs+z*sn; l.z=z*cs-y*sn; } // the way back from the bent hull,
  vec4 g=uGrid[s]; vec3 o=l-g.xyz,u=o; for(int i=0;i<3;i++) u=o-clamp(dentOf(s,u*uDenI[s]),-8.,8.); // and from the dented one, to where this plate was in the sound ship
  vec3 q=u/g.w; ivec3 c=ivec3(floor(q)),hi=(s==0?textureSize(uOwn0,0):s==1?textureSize(uOwn1,0):s==2?textureSize(uOwn2,0):textureSize(uOwn3,0))-1; float a=9.,b=9.; ivec3 k=clamp(c,ivec3(0),hi); vec2 e2=cellOf(s,k); if(k==c&&e2.r>.01) return int(e2.g*255.+.5)==id?0.:9.;
  for(int n=0;n<uMany;n++){ ivec3 w=n<27?ivec3(n%3,n/3%3,n/9)-1:ivec3((n-27)%5,(n-27)/5%5,(n-27)/25)-2; if(n==27&&min(a,b)<8.) break; k=c+w; if(k!=clamp(k,ivec3(0),hi)) continue; e2=cellOf(s,k); if(e2.r<.01) continue; vec3 e=max(abs(q-vec3(k)-.5)-.5,0.); float d=length(e); if(int(e2.g*255.+.5)==id) a=min(a,d); else b=min(b,d); } return a<=b?a:9.; }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); float d=texelFetch(uDepth,p,0).r; if(d>=1.) discard; vec2 uv=gl_FragCoord.xy/uFull; vec4 P=vec4(ray(uv)*viewZ(d),1.); vec3 l=vec3(dot(a0,P),dot(a1,P),dot(a2,P)); if(any(greaterThan(abs(l-mi.xyz),h.xyz))) discard;
  float at=h.w>.5?0.:.6; // the order of rank where boxes overlap: people and loose things, then the piece whose own plates are nearest, then a ship in one piece
  if(mi.w>=0.){ int w=int(mi.w+.5),s=w>>8,id=w&255; float y=ours(s,l,id); if(y>8.) discard; at=.1+y*.1; } gl_FragDepth=at;
  if(h.w>.5){ float t=texelFetch(uTag,p,0).a; if(h.w>1.5){ if(t>=.5) discard; } else { if(t<2.) discard; if(surf(t).lamp) discard; } }
  vec4 L=vec4(l,1.),c=uPrevR*vec4(dot(b0,L),dot(b1,L),dot(b2,L),1.); if(c.w<1e-4) discard; o=vec4(clamp(c.xy/c.w*.5+.5-uv,-2.,2.),1.,1.); }`;

// The sea is drawn after the solid things. Its pixels get the motion of its surface; only where something that moves shines through a few metres of water, that motion stays.
const WET = DEPTH_GLSL + RAYS + /* glsl */`uniform sampler2D uDepth,uLit,uVel; uniform mat4 uReproj;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); float d=texelFetch(uDepth,p,0).r,l=texelFetch(uLit,p,0).r; vec4 v=texelFetch(uVel,p,0);
  if(l<d-1e-9&&!(v.b>.5&&(viewZ(d)-viewZ(l))*length(ray(vUv))<22.)){ vec4 c=uReproj*vec4(vUv*2.-1.,l*2.-1.,1.); v=vec4(c.w>1e-6?clamp(c.xy/c.w*.5+.5-vUv,-2.,2.):vec2(0.),0.,1.); } o=v; }`;

// strongest motion of a tile, then of its neighbours
const TILE = /* glsl */`uniform sampler2D uVel; uniform vec2 uFull; uniform float uT,uNear2; void main(){ vec2 m=vec2(0.); float b=0.; ivec2 p=ivec2(gl_FragCoord.xy);
  if(uNear2>.5){ ivec2 hi=textureSize(uVel,0)-1; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 v=texelFetch(uVel,clamp(p+ivec2(x,y),ivec2(0),hi),0).xy; float l=dot(v,v); if(l>b){ b=l; m=v; } } }
  else { ivec2 hi=ivec2(uFull)-1; for(int y=0;y<6;y++)for(int x=0;x<6;x++){ vec2 v=texelFetch(uVel,min(ivec2((vec2(p)+(vec2(x,y)+.5)/6.)*uT),hi),0).xy*uFull; float l=dot(v,v); if(l>b){ b=l; m=v; } } } o=vec4(m,0.,1.); }`;
const BLUR = DEPTH_GLSL + IGN + /* glsl */`uniform sampler2D uColor,uVel,uTile,uDepth; uniform vec2 uFull; uniform float uK,uMax,uFrame,uT;
vec2 lim(vec2 v){ v*=uK; float l=length(v); return l>uMax?v*(uMax/l):v; }
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec3 c=texelFetch(uColor,p,0).rgb; float n=ign(gl_FragCoord.xy+uFrame*5.588)-.5,n2=ign(gl_FragCoord.yx+uFrame*2.31+7.)-.5; vec2 t=lim(textureLod(uTile,(gl_FragCoord.xy+vec2(n,n2)*uT*.6)/(uT*vec2(textureSize(uTile,0))),0.).xy); float lt=length(t); if(lt<.75){ o=vec4(c,1.); return; }
  float z=viewZ(texelFetch(uDepth,p,0).r); vec2 own=lim(texelFetch(uVel,p,0).xy*uFull); float lo=length(own); vec2 dt=t/lt; float w=1./max(lo*.5,.5); vec3 s=c*w;
  for(int i=0;i<10;i++){ float a=(float(i)+.5+n)/10.-.5; vec2 d=((i&1)==0||lo<.6?t:own)*a,q=gl_FragCoord.xy+d; if(any(lessThan(q,vec2(0.)))||any(greaterThanEqual(q,uFull))) continue; ivec2 k=ivec2(q); float zq=viewZ(texelFetch(uDepth,k,0).r),l=length(d),lq=length(lim(texelFetch(uVel,k,0).xy*uFull)); float e=.02*min(z,zq)+.02;
    float f=clamp(.5+(z-zq)/e*.5,0.,1.),b=1.-f; float m=f*clamp(1.-(l-.5)/max(lq*.5,.5),0.,1.)/max(lq*.5,.5)+b*clamp(1.-(l-.5)/max(lo*.5,.5),0.,1.)/max(lo*.5,.5); vec3 v=texelFetch(uColor,k,0).rgb; s+=v*m; w+=m; }
  o=vec4(s/w,1.); }`;
// only through a scope: what is much nearer or farther than the aim goes soft
const DOF = DEPTH_GLSL + IGN + /* glsl */`uniform sampler2D uColor,uDepth; uniform vec2 uFull; uniform float uK,uFrame;
float zat(vec2 u){ return min(viewZ(textureLod(uDepth,u,0.).r),3000.); }
void main(){ float f=min(min(zat(vec2(.5)),zat(vec2(.5,.485))),min(zat(vec2(.492,.5)),zat(vec2(.508,.5)))); vec3 c=textureLod(uColor,vUv,0.).rgb; float z=zat(vUv),mx=uFull.y*.0032*uK,r=clamp(abs(1.-f/z)*1.4-.12,0.,1.)*mx; vec3 s=c; float w=1.,a0=ign(gl_FragCoord.xy+uFrame*5.588)*6.2831853;
  for(int i=0;i<18;i++){ float q=sqrt((float(i)+.5)/18.)*mx,a=a0+float(i)*2.399963; vec2 u=vUv+vec2(cos(a),sin(a))*q/uFull; float zq=zat(u),rq=clamp(abs(1.-f/zq)*1.4-.12,0.,1.)*mx,k=smoothstep(q-1.,q+.5,zq>z+.02*z?min(rq,r):rq); vec3 v=textureLod(uColor,u,0.).rgb; k/=1.+dot(v,vec3(.02)); s+=v*k; w+=k; } o=vec4(s/w,1.); }`;

// lamp cones in damp air: the way of the eye through each cone, a few steps, more near the lamp
const CONE_V = /* glsl */`precision highp float; in vec3 position; in vec4 cP,cD,cC; uniform mat4 uVPr; flat out vec4 P,D,C;
void main(){ P=cP;D=cD;C=cC; float R=cC.w+cP.w*cD.w; vec3 x=cD.xyz,u=normalize(abs(x.y)<.9?cross(x,vec3(0.,1.,0.)):cross(x,vec3(1.,0.,0.))),v=cross(x,u); vec3 q=cP.xyz+x*(position.x+.5)*cP.w+(u*position.y+v*position.z)*2.02*R; gl_Position=uVPr*vec4(q,1.); }`;
const CONE_F = 'precision highp float; precision highp int; precision highp sampler2D;\n' + DEPTH_GLSL + RAYS + IGN + /* glsl */`layout(location=0) out highp vec4 o; flat in vec4 P,D,C; uniform sampler2D uDepth; uniform vec2 uHalf; uniform float uFrame,uAir;
void main(){ vec2 uv=gl_FragCoord.xy/uHalf; vec3 r=ray(uv); float rl=length(r),T=viewZ(textureLod(uDepth,uv,0.).r)*rl; r/=rl; float tn=D.w; vec3 ap=P.xyz-D.xyz*(C.w/tn); float dv=dot(r,D.xyz),k2=1./(1.+tn*tn),dc=-dot(ap,D.xyz),cc=dot(ap,ap),rc=-dot(r,ap); // the infinite cone behind the lamp
  float a=dv*dv-k2,b=2.*(dv*dc-rc*k2),c=dc*dc-cc*k2,q=b*b-4.*a*c,t0,t1; float x0=C.w/tn,x1=x0+P.w; 
  float s0,s1; if(abs(dv)<1e-4){ if(dc<x0||dc>x1) discard; s0=0.; s1=1e6; } else { s0=(x0-dc)/dv; s1=(x1-dc)/dv; if(s0>s1){ float t=s0; s0=s1; s1=t; } } // between the lamp and the end
  if(q<=0.){ if(a<0.) discard; t0=0.; t1=1e6; } else { q=sqrt(q); float e=(-b-q)/(2.*a),f=(-b+q)/(2.*a); t0=min(e,f); t1=max(e,f); if(a>0.){ float m=max(s0,0.),n=s1; if(t1<n&&dv>0.){ t0=t1; t1=1e6; } else if(t0>m){ t1=t0; t0=-1e6; } else discard; } }
  t0=max(max(t0,s0),0.); t1=min(min(t1,s1),T); if(!(t1>t0)) discard; float j=ign(gl_FragCoord.xy+uFrame*5.588),s=0.,st=(t1-t0)/7.;
  for(int i=0;i<7;i++){ vec3 g=r*(t0+(float(i)+j)*st)-P.xyz; float x=max(dot(g,D.xyz),0.),R=C.w+x*tn,e=length(g-D.xyz*x)/R; float w=clamp(1.-e*e,0.,1.); s+=w*w/(R*R+.15)*(1.-smoothstep(.55,1.,x/P.w)); }
  float mu=dot(r,D.xyz),ph=.35+1.6*pow(max(-mu,0.),6.)+.4*mu*mu; o=vec4(C.rgb*s*st*ph*uAir*smoothstep(0.,1.5,T-t0+.5),0.); if(!(dot(o,vec4(1.))<1e6)) o=vec4(0.); }`;
const ADD = IGN + /* glsl */`uniform sampler2D uBeam; uniform float uFrame; uniform vec2 uHalf; void main(){ float a=ign(gl_FragCoord.xy+uFrame*3.7)*6.2831853; vec2 d=vec2(cos(a),sin(a))*1.3/uHalf,e=vec2(-d.y,d.x); vec3 c=(textureLod(uBeam,vUv+d,0.).rgb+textureLod(uBeam,vUv-d,0.).rgb+textureLod(uBeam,vUv+e,0.).rgb+textureLod(uBeam,vUv-e,0.).rgb)*.25; if(c.r+c.g+c.b<1e-5) discard; o=vec4(c,0.); }`;

const NONE = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1); NONE.format = THREE.RGBAFormat; NONE.needsUpdate = true;
const box = arrays => { const b = new THREE.BoxGeometry(1, 1, 1), g = new THREE.InstancedBufferGeometry(); g.index = b.index; g.setAttribute('position', b.attributes.position); const L = []; for (const [k, a, st] of arrays) { const B = new THREE.InstancedInterleavedBuffer(a, st); B.setUsage(THREE.DynamicDrawUsage); L.push(B); k.forEach((q, i) => g.setAttribute(q, new THREE.InterleavedBufferAttribute(B, 4, i * 4))); } g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity); return [g, L]; };
class Boxes { // instanced boxes drawn over a target
  constructor(name, vs, fs, uniforms, arrays, opts) { [this.g, this.L] = box(arrays); this.m = new THREE.RawShaderMaterial({ name, glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.BackSide, blending: THREE.NoBlending, ...opts }); this.uniforms = uniforms; const h = this.mesh = new THREE.Mesh(this.g, this.m); h.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.scene.add(h); this.cam = new THREE.Camera(); }
  draw(r, target, n) { this.g.instanceCount = n; if (!n) return; for (const b of this.L) { b.clearUpdateRanges(); b.addUpdateRange(0, n * b.stride); b.needsUpdate = true; } r.setRenderTarget(target); r.render(this.scene, this.cam); }
  compile(r, t) { r.setRenderTarget(t); this.g.instanceCount = 1; return r.compileAsync(this.scene, this.cam); }
  dispose() { this.g.dispose(); this.m.dispose(); }
}

/** Colour of the hour. shadows / lights: tints, sat, con: contrast, lift: haze of the shade, warm air. Every value moves smoothly, so nothing jumps. */
export function grade(out, sunY, night, storm, over, under) {
  const s = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, gold = (1 - s(.10, .42, sunY)) * s(-.06, .03, sunY) * (1 - over) * (1 - night), rain = Math.min(1, storm * 1.3), dull = Math.max(over * .7, rain) * (1 - night), day = 1 - Math.max(gold, dull, night);
  const mix = (d, g, o, n) => d * day + g * gold + o * dull * (1 - gold) + n * night, w = 1 / Math.max(.2, day + gold + dull * (1 - gold) + night);
  out.sh.set(mix(1.0, .985, .985, .97), mix(1.0, .985, 1.0, 1.0), mix(1.0, 1.02, 1.02, 1.05)).multiplyScalar(w); out.hi.set(mix(1.012, 1.045, .995, 1.0), mix(1.003, 1.002, 1.003, 1.0), mix(.988, .925, 1.0, 1.0)).multiplyScalar(w);
  out.k.set(mix(1.09, 1.05, 1.05, 1.40) * w, mix(1.24, 1.16, 1.20, 1.26) * w, mix(0, .002, .003, .0) * w * (1 - under), 0); return out;
}

export class Lens {
  constructor(depth, tag, lit) {
    const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }; this.g = new Gather(); this.vel = makeRT(4, 4, { ...near, depthBuffer: true }); this.now = makeRT(4, 4, near); this.tile = [makeRT(4, 4, near), makeRT(4, 4, near)]; this.beam = makeRT(4, 4); this.T = 24;
    const G = this.g, Z = { uNear: env.u.uNear, uFar: env.u.uFar }, D = V(depth), F = this.F = V(0), S = this.full = V(new THREE.Vector2()), H = this.half = V(new THREE.Vector2()), R = this.R = { uCam: env.u.uCamPos, uRayF: V(null), uRayX: V(null), uRayY: V(null) }, M = this.vpr = V(new THREE.Matrix4());
    this.still = new Pass('dw-motion', STILL, { uDepth: D, uReproj: V(new THREE.Matrix4()) });
    this.boxes = new Boxes('dw-motion-boxes', BOX_V, BOX_F, { ...R, ...Z, uDepth: D, uTag: V(tag), uFull: S, uVPr: M, uPrevR: V(new THREE.Matrix4()), uOwn0: V(NONE), uOwn1: V(NONE), uOwn2: V(NONE), uOwn3: V(NONE), uDen0: V(NONE), uDen1: V(NONE), uDen2: V(NONE), uDen3: V(NONE), uDenI: V(Array.from({ length: WRECKS }, () => new THREE.Vector3())), uBnd: V(Array.from({ length: WRECKS * 33 }, () => new THREE.Vector4())), uBndR: V(Array.from({ length: WRECKS }, () => new THREE.Vector4())), uMany: { value: 152 }, uGrid: V(Array.from({ length: WRECKS }, () => new THREE.Vector4(0, 0, 0, 1))) }, [[['n0', 'n1', 'n2'], G.now, 12], [['i0', 'i1', 'i2'], G.inv, 12], [['w0', 'w1', 'w2'], G.was, 12], [['iH'], G.half, 4], [['iM'], G.mid, 4]], { depthTest: true, depthWrite: true, depthFunc: THREE.LessEqualDepth });
    this.wet = new Pass('dw-motion-sea', WET, { ...R, ...Z, uDepth: D, uLit: V(lit), uVel: V(this.vel.texture), uReproj: this.still.uniforms.uReproj });
    this.tiles = new Pass('dw-motion-tile', TILE, { uVel: V(null), uFull: S, uT: V(24), uNear2: V(0) });
    this.blur = new Pass('dw-motion-blur', BLUR, { ...Z, uColor: V(null), uVel: V(this.now.texture), uTile: V(this.tile[1].texture), uDepth: V(lit), uFull: S, uK: V(1), uMax: V(30), uFrame: F, uT: V(24) });
    this.dof = new Pass('dw-lens-blur', DOF, { ...Z, uColor: V(null), uDepth: V(lit), uFull: S, uK: V(0), uFrame: F });
    this.cones = new Boxes('dw-beams', CONE_V, CONE_F, { ...R, ...Z, uDepth: V(lit), uHalf: H, uFrame: F, uAir: V(1), uVPr: M }, [[['cP'], G.at, 4], [['cD'], G.dir, 4], [['cC'], G.col, 4]], { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.add = new Pass('dw-beams-add', ADD, { uBeam: V(this.beam.texture), uFrame: F, uHalf: H }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.grade = { sh: new THREE.Vector3(1, 1, 1), hi: new THREE.Vector3(1, 1, 1), k: new THREE.Vector4(1, 1, 0, 0) }; this.scope = 0; this.steady = 0; this._m = new THREE.Matrix4();
  }
  setSize(w, h) { this.full.value.set(w, h); this.vel.setSize(w, h); this.now.setSize(w, h); const a = (w + 1) >> 1, b = (h + 1) >> 1; this.half.value.set(a, b); this.beam.setSize(a, b); this.T = Math.max(12, Math.round(h / 45)); for (const t of this.tile) t.setSize(Math.ceil(w / this.T), Math.ceil(h / this.T)); }
  jobs(r) { return [this.wet.compile(r, this.now), this.still.compile(r, this.vel), this.boxes.compile(r, this.vel), this.tiles.compile(r, this.tile[0]), this.blur.compile(r, this.vel), this.dof.compile(r, this.vel), this.cones.compile(r, this.beam), this.add.compile(r, this.beam)]; }
  rel(M, src, c) { M.copy(src); const e = M.elements; for (let i = 0; i < 4; i++) e[12 + i] += e[i] * c.x + e[4 + i] * c.y + e[8 + i] * c.z; return M; }
  /** How every pixel moved. jvp: this frame's view with its jitter; vp, prev without. */
  motion(r, G, movers, cam, ray, jvp, vp, prev, frame) {
    this.F.value = frame % 64; const R = this.R; R.uRayF.value = ray.uRayF.value; R.uRayX.value = ray.uRayX.value; R.uRayY.value = ray.uRayY.value; this.rel(this.vpr.value, jvp, cam.position); this.still.uniforms.uReproj.value.multiplyMatrices(prev, this._m.copy(vp).invert()); this.still.render(r, this.vel); this.g.volumes(G, movers, cam); { const W = this.g.wreck, u = this.boxes.uniforms; for (let i = 0; i < WRECKS; i++) { const e = W[i]; u['uOwn' + i].value = e ? e.view.stateTex : NONE; if (!e) { u['uDen' + i].value = NONE; continue; } const m = e.view.u; u.uGrid.value[i].set(...e.bp.origin, e.bp.cell); u['uDen' + i].value = m.uDent.value; u.uDenI.value[i].copy(m.uDentInv.value); u.uBndR.value[i].copy(m.uBendR.value); if (m.uBendR.value.w > .5) for (let k = 0; k < 33; k++) u.uBnd.value[i * 33 + k].copy(m.uBend.value[k]); } } this.rel(this.boxes.uniforms.uPrevR.value, prev, cam.position); r.setRenderTarget(this.vel); r.state.buffers.depth.setMask(true); r.clearDepth(); this.boxes.draw(r, this.vel, this.g.n);
  }
  /** After the sea is drawn. */
  sea(r) { this.wet.render(r, this.now); }
  beams(r, G, cam, dt, to, glows) {
    const n = env.u.uNight.value; this.g.cones(G, cam, n, env.storm, dt, glows); if (!this.g.c) return false; this.cones.uniforms.uAir.value = .026 + .030 * Math.min(1, env.storm * 1.3); r.setRenderTarget(this.beam); r.setClearColor(0, 0); r.clear(true, false, false); r.setClearColor(0, 1); this.cones.draw(r, this.beam, this.g.c); this.add.render(r, to); return true;
  }
  /** Shutter of 1/120 s, at most 2.8 % of the picture height; almost off while somebody aims with care. */
  smear(r, src, out, dt, k) { const h = this.full.value.y, t = this.tiles.uniforms; t.uVel.value = this.now.texture; t.uT.value = this.T; t.uNear2.value = 0; this.tiles.render(r, this.tile[0]); t.uVel.value = this.tile[0].texture; t.uNear2.value = 1; this.tiles.render(r, this.tile[1]); const b = this.blur.uniforms; b.uColor.value = src.texture; b.uK.value = k * Math.min(1.2, 1 / 120 / Math.max(dt, 1 / 400)); b.uMax.value = h * .028; b.uT.value = this.T; this.blur.render(r, out); }
  soft(r, src, out, k) { this.dof.uniforms.uColor.value = src.texture; this.dof.uniforms.uK.value = k; this.dof.render(r, out); }
  dispose() { for (const t of [this.vel, this.now, this.beam, ...this.tile]) t.dispose(); for (const p of [this.wet, this.still, this.boxes, this.tiles, this.blur, this.dof, this.cones, this.add]) p.dispose(); }
}
