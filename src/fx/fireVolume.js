// Flames as small volumes: every fire is a column of burning gas that a ray walks through, at half resolution, inside the transparent pass.
// The gas is one solid field of eddies carried upwards by a steady, accelerating draught (coordinate = time - travel time), so nothing loops, nothing
// turns with the camera, tongues stretch as they speed up, tear off where the fuel runs out and go over into soot.
// It also copies the depth of the finished sea, so that smoke, spray and fire can fade softly against the waves (pipeline.depthTexture holds only solid things).
import * as THREE from 'three';
import { env } from '../core/env.js';
import { AERIAL_GLSL, DEPTH_GLSL } from '../core/glsl.js';
import { occU } from '../post/occlude.js';
import { makeRT, TRIANGLE } from '../post/fullscreen.js';
export const MAXV = 420; const S = 12;
export const VS = /* glsl */`precision highp float; precision highp int;
in vec3 position; in vec4 f0,f1,f2; uniform mat4 viewMatrix,projectionMatrix; uniform vec3 uCam; uniform float uSteps; uniform vec2 uRes; uniform sampler2D uExpo;
flat out vec4 vA,vB,vC; flat out vec4 vL; out vec3 vP;
void main(){ vA=f0; vB=f1; vL=f2; float r=f0.w,h=f1.x; vec3 q=vec3(position.x*r*1.75,(position.y*1.05-.06)*h*1.9,position.z*r*1.75); q.xz+=f2.xy*q.y; vP=f0.xyz+q; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); gl_Position.z=0.;
  vec3 d=f0.xyz+vec3(0.,h*.5,0.)-uCam; float px=h*projectionMatrix[1][1]*uRes.y*.5/max(length(d),.5*h); vC=vec4(0.); vC.z=floor(mix(8.,uSteps,smoothstep(12.,220.,px))*(1.+1.3*smoothstep(250.,1000.,px))); vC.w=pow(.2/clamp(texelFetch(uExpo,ivec2(0),0).r,.004,9.),.84); vC.x=exp2(floor(log2(max(r,.02))+.5)); vC.y=smoothstep(.02,.24,r); }`;
export const FS = /* glsl */`precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
${AERIAL_GLSL}${DEPTH_GLSL}
uniform sampler3D uN; uniform sampler2D uDepth,dwNk,dwNd; uniform vec4 dwNp; uniform vec3 uCam,uCamF,uSunColor,uSkyAmbient; uniform float uTime,uJit,uCell,uGain; uniform vec2 uRes;
flat in vec4 vA,vB,vC,vL; in vec3 vP; layout(location=0) out vec4 o;
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
void main(){
  vec3 rd=normalize(vP-uCam); float r=vA.w,h=vB.x,amt=vB.y,sd=vB.z,hue=vB.w,Lk=vC.x,turb=vC.y; vec3 ro=uCam-vA.xyz;
  vec3 O=vec3(ro.x-vL.x*ro.y,ro.y,ro.z-vL.y*ro.y),D=vec3(rd.x-vL.x*rd.y,rd.y,rd.z-vL.y*rd.y); // the wind shears the column: straighten the ray instead
  vec3 iv=1./(D+vec3(1e-6)),lo=vec3(-r*1.75,-.11*h,-r*1.75),hi=vec3(r*1.75,1.88*h,r*1.75),a=(lo-O)*iv,b=(hi-O)*iv,mn=min(a,b),mx=max(a,b); float t0=max(max(mn.x,max(mn.y,mn.z)),0.),t1=min(mx.x,min(mx.y,mx.z));
  float dz=texelFetch(uDepth,ivec2(gl_FragCoord.xy*uCell),0).r,sT=dz>=1.?1e9:viewZ(dz)/max(dot(rd,uCamF),.05); t1=min(t1,sT); if(t0>=t1) discard;
  int N=int(vC.z); float st=(t1-t0)/vC.z,jit=fract(ign(gl_FragCoord.xy)+uJit); float T=1.,tw=0.,I=0.; vec3 C=vec3(0.);
  float ln=length(vL.xy),sc=sqrt(1.+ln*ln); vec2 ld=ln>1e-3?vL.xy/ln:vec2(1.,0.); bool wide=r>.45; float U=2.7*sqrt(h),k=.30/Lk,off=sd*37.7,fp=1.5/sqrt(2.*r+.2),soft=min(r*.10,.22),sL=wide?floor(sd*4.)*.25:sd; vec3 sunl=uSunColor*.3183,amb=uSkyAmbient; // fires side by side share one field of eddies and join into one fire
  vec2 org=wide?mod(vA.xz,vec2(1./k)):vec2(off*1.0,off*1.7)/k; float lod=log2(max(st*k*40.,1e-3)); float fine=smoothstep(.5,1.8,r)*smoothstep(1.2,-.2,lod); float big=smoothstep(.25,1.6,r),sig=mix(2.0,3.4,big)/r; // a small flame is thin gas; a big one hides what is behind it
  for(int i=0;i<N;i++){ float t=t0+(float(i)+jit)*st; vec3 p=O+D*t; float y=p.y/h; if(y<-.06) continue;
    float v=sqrt(max(y,0.)+.10),tau=2.*h/U*(v-.316),ts=uTime+sL*61.-tau*(1.+1.6*(sc-1.)); // ts: when the gas here left the fuel
    float pul=sin(6.2832*(ts*fp+sd));
    vec2 pq=p.xz+org; pq-=ld*dot(pq,ld)*(1.-1./(sc*sc)); vec3 q=vec3(pq.x*k,-ts*.62*U*k,pq.y*k);
    vec4 n1=textureLod(uN,q*vec3(.62,.36,.62),0.); vec2 wob=(n1.ar-vec2(.60,.5))*vec2(1.5,2.)*r*sc*smoothstep(.02,.7,y)*turb;
    float yy=max(y,0.), R=r*(1.-.30*smoothstep(0.,.8,yy)+.18*pul*smoothstep(.05,.4,yy)*(1.-.5*yy)), rad=length((p.xz+wob)-ld*dot(p.xz+wob,ld)*(1.-1./sc))/R; if(rad>2.1) continue;
    vec3 q2=q*vec3(1.55,.80,1.55)+(n1.bag-.5)*vec3(.30,.12,.30); vec4 n2=textureLod(uN,q2,max(0.,lod));
    float up=smoothstep(.0,.22,yy), E=1.-rad*rad*.8-pow(yy/(.30+1.35*smoothstep(.34,.68,n2.g*.6+n1.g*.4)),1.1)*.98+.12*pul*up-.7*smoothstep(1.1,1.7,yy); /* every tongue has a height of its own */ // what is left of the fuel, seen as a whole
    float grow=.75+.65*yy; float F=E+((n2.a-.60)*1.05*mix(.55,1.,up)+(n1.g-.55)*1.1*up)*turb*grow; if(F<-.45&&yy<.3) continue;
    vec4 n3=textureLod(uN,q2*vec3(2.7,2.2,2.7)+n2.rgb*.10,max(0.,lod+1.)); F+=((n3.a-.60)*.50+(n3.r-.5)*.22)*turb*mix(.6,1.,up);
    if(fine>.02){ vec4 n4=textureLod(uN,q2*vec3(6.3,4.6,6.3)+n3.gbr*.16,max(0.,lod+2.2)); F+=((n4.a-.60)*.34+(n4.g-.5)*.12)*fine; n3.a=mix(n3.a,n4.a,.35*fine); n3.r=mix(n3.r,n4.r,.4*fine); } // big flames seen close need finer threads
    // the gas burns where it meets the air: a thin bright skin round a duller, sooty inside
    float w=(.13+.12*yy)*mix(1.,.72,fine), sk=smoothstep(-.02,w*.7,F)*(1.-smoothstep(w,w*3.6,F)), inn=smoothstep(w,w*4.5,F), foot=mix(smoothstep(-.02,.035,y+(n2.r-.5)*.10*min(rad,1.)),smoothstep(-.03,.21,y+(n2.r-.5)*.55+(n1.g-.5)*.42-(.10+.36*min(rad*rad,2.))),vL.w);
    float vein=smoothstep(.62,.84,n3.a*.40+n2.a*.60), d=(sk*.80+inn*(mix(.55,.20,big)+1.4*vein))*foot; { vec2 q9=abs(p.xz)/r; d*=smoothstep(1.74,1.40,max(q9.x,q9.y)); } /* never cut by the box */
    float Rs=r*(.60+.66*yy),Fs=1.-length(p.xz+wob*1.2)/Rs+(n1.r-.5)*1.3+(n2.g-.55)*1.0-1.5*smoothstep(.85,1.8,yy); float sm=.42*smoothstep(.05,.75,Fs)*smoothstep(.34,.95,yy)*smoothstep(1.86,1.2,yy)*(1.-smoothstep(0.,.5,d))*vL.z*turb;
    float cut=smoothstep(0.,soft,sT-t); float ne=mix(.12,1.,smoothstep(0.,.6*r+.02,t)); /* thin close to the eye */ d*=amt*cut*ne; sm*=ne*cut*min(1.,amt*1.2)*(hue>.5?.25:1.);
    if(d+sm<.004) continue;
    float ds=d*sig, ss=sm*sig*1.6, A=1.-exp(-(ds+ss)*st);
    float tt=clamp(.34*sk+vein*(.30+.55*inn)+.30*smoothstep(.15,.8,E)+.26*(1.-smoothstep(0.,.45,yy))-.30*yy+(n3.r-.5)*.75+(n1.r-.5)*.45+.10+(1.-turb)*.25,0.,1.); // hottest low down, in the threads and where fuel meets air
    float bl=(1.-smoothstep(.0,.16,yy))*(1.-turb); I+=T*(1.-exp(-ds*st))*exp2(-.6+4.7*tt)*(1.-.75*bl); C+=T*(1.-exp(-ds*st))*bl*vec3(.10,.28,1.3)*vC.w*uGain;
    float lit=clamp(.55+.9*dot(normalize(vec3(p.x,0.,p.z)+vec3(1e-3))*min(rad,1.),uSunDir)+(n2.g-.55)*1.8,.05,1.4);
    vec3 s=vec3(.050,.045,.041)*(sunl*lit*1.5+amb*(.55+.5*n2.g))+vec3(1.,.36,.07)*vC.w*.42*exp(-max(yy-.55,0.)*2.8)*clamp(1.25-n2.g*1.1,0.,1.); // the flames light their own smoke from below
    C+=T*(1.-exp(-ss*st))*s; tw+=T*A*t; T*=1.-A; if(T<.02) break; }
  float al=1.-T; if(al<.003) discard;
  { float k9=smoothstep(-.5,5.,log2(max(I,1e-3))); vec3 e; if(hue<.5) e=vec3(1.,.135+.28*k9,.006+.010*k9*k9*k9)*I; else { float tt=min(I/22.,1.); e=hue<1.5?vec3(1.,.72,.12)*(.3+tt)*5.*min(I*.3,1.):hue<2.5?mix(vec3(.05,.25,1.),vec3(.6,.8,1.),tt*tt)*tt*5.:mix(vec3(.25,.9,.25),vec3(.9,1.,.5),tt*tt)*tt*5.; } C+=e*vC.w*uGain; } // colour follows the light that adds up along the ray: red rim, orange, a yellow heart
 float td=tw/al; al=min(1.,al*1.0204); /* the march stops at 2 % left: that is opaque, or the sun shines through as a white dot */ vec3 P=uCam+rd*td,z0=applyAerial(vec3(0.),uCam,P),z1=applyAerial(vec3(1.),uCam,P)-z0; C=C*z1+z0*al;
  if(dwNp.x>.5){ vec2 uv=gl_FragCoord.xy/uRes; float kk=textureLod(dwNk,uv,0.).a; vec2 g=textureLod(dwNd,uv,0.).rg; float f=kk>.995?1.:pow(max(kk,.002),clamp((td-g.g*.98)/max(2.*(g.r-g.g)+g.g*.02,1.),0.,1.)); C*=f; al*=f; }
  o=vec4(C,al); }`;
const COMP = `precision highp float; precision highp int; precision highp sampler2D;
${DEPTH_GLSL} uniform sampler2D uV,uDepth; layout(location=0) out vec4 o;
void main(){ ivec2 px=ivec2(gl_FragCoord.xy),sz=textureSize(uV,0),c=px/2; float any=0.; for(int i=0;i<4;i++) any+=texelFetch(uV,clamp(c+ivec2((i&1)*4-2,(i>>1)*4-2),ivec2(0),sz-1),0).a; any+=texelFetch(uV,clamp(c,ivec2(0),sz-1),0).a; if(any<=0.) discard;
  vec2 f=(vec2(px)+.5)*.5-vec2(c)-.5; float D=viewZ(texelFetch(uDepth,px,0).r); vec4 s=vec4(0.); float ws=0.; // nine neighbours: hides the grain of the ray steps, keeps the edges of what stands in front
  for(int i=0;i<9;i++){ ivec2 k=ivec2(i%3-1,i/3-1),q=clamp(c+k,ivec2(0),sz-1); vec2 e=vec2(k)-f; float d=viewZ(texelFetch(uDepth,q*2,0).r),w=exp(-dot(e,e)*1.0)/(.02+min(abs(d-D)/min(d,D),4.)); s+=texelFetch(uV,q,0)*w; ws+=w; }
  o=s/ws; if(o.a<.002) discard; }`;

export class FireVolume {
  constructor(G) {
    this.G = G; this.n = 0; this.now = 0; this.frame = 0; this.stats = { n: 0, copies: 0 }; this.group = new THREE.Group(); this.group.name = 'fire-volume'; this.D = new Float32Array(MAXV * S); this.ord = []; this.key = new Float32Array(MAXV); const P = this.P = G.pipeline, E = G.effects;
    const geo = this.geo = new THREE.InstancedBufferGeometry(), v = [], ix = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3]; for (let i = 0; i < 8; i++) v.push(i & 1 ? 1 : -1, i & 2 ? 1 : 0, i & 4 ? 1 : -1); geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); geo.setIndex(ix);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(MAXV * S), S, 1); this.buf.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < 3; i++) geo.setAttribute('f' + i, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)); geo.instanceCount = 0;
    this.rt = makeRT(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); const dt = this.depth = new THREE.DepthTexture(4, 4, THREE.FloatType); dt.minFilter = dt.magFilter = THREE.NearestFilter; this.drt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, depthTexture: dt, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false });
    this.uDepth = { value: P.depthTexture }; const u = this.u = { ...env.u, ...occU, uN: { value: E?.atlas?.noise ?? null }, uDepth: this.uDepth, uCam: { value: new THREE.Vector3() }, uCamF: { value: new THREE.Vector3() }, uTime: { value: 0 }, uJit: { value: 0 }, uSteps: { value: 20 }, uRes: { value: new THREE.Vector2(1, 1) }, uExpo: { value: null }, uCell: { value: 2 }, uGain: { value: 1.25 } };
    const o = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    this.mat = new THREE.RawShaderMaterial({ name: 'dw-fire', glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS, uniforms: u, side: THREE.BackSide, ...o, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }); this.scene = new THREE.Scene(); this.boxes = new THREE.Mesh(geo, this.mat); this.boxes.frustumCulled = false; this.scene.add(this.boxes);
    const tri = (name, fs, uni, order, hook) => { const m = new THREE.Mesh(TRIANGLE, new THREE.RawShaderMaterial({ name, glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; void main(){ gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: fs, uniforms: uni, ...o, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })); m.frustumCulled = false; m.visible = false; m.renderOrder = order; m.onBeforeRender = hook; m.userData.fire = true; this.group.add(m); return m; };
    this.pre = tri('dw-sea-depth', 'precision highp float; out vec4 o; void main(){ discard; }', {}, -1000, r => this._copy(r)); this.pre.geometry = new THREE.BufferGeometry(); this.pre.geometry.setAttribute('position', new THREE.Float32BufferAttribute([9, 9, 0, 9, 9, 0, 9, 9, 0], 3)); // draws nothing: only its turn counts
    this.comp = tri('dw-fire-comp', COMP, { uV: { value: this.rt.texture }, uDepth: this.uDepth, uNear: env.u.uNear, uFar: env.u.uFar }, 13, (r, s, cam) => this._march(r, cam));
    this.producers = new Set(); this.users = new Set([this.uDepth]); if (E?.u) this.users.add(E.u.uDepthTex); // every depth uniform that shall see the sea too
  }
  /** One flame for this frame: base, half width and height in metres, strength 0..1, seed 0..1, hue 0 fire 1 sodium 2 blue 3 copper; lean = metres sideways per metre of height. */
  add(x, y, z, r, h, a, seed, hue = 0, lx = 0, lz = 0, soot = 1, air = 0) { /* air 1: burns above the ground (a crown): round and ragged below */ if (this.n >= MAXV || !(a > .004)) return; const o = this.n++ * S, D = this.D; D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = r; D[o + 4] = h; D[o + 5] = a; D[o + 6] = seed; D[o + 7] = hue; D[o + 8] = lx; D[o + 9] = lz; D[o + 10] = soot; D[o + 11] = air; }
  begin() { this.n = 0; }
  update(dt, camera) {
    if (dt > 0) this.now += dt; if (this.now > 7200 && !this.n) this.now = 0; const n = this.n, c = camera.position, D = this.D, a = this.buf.array, ord = this.ord; this.stats.n = n; this.comp.visible = n > 0; this.geo.instanceCount = n; if (!n) return;
    ord.length = n; for (let i = 0; i < n; i++) { ord[i] = i; const o = i * S; this.key[i] = Math.hypot(D[o] - c.x, D[o + 1] + D[o + 4] * .5 - c.y, D[o + 2] - c.z); } ord.sort((p, q) => this.key[q] - this.key[p]); for (let i = 0; i < n; i++) { const o = ord[i] * S; for (let k = 0; k < S; k++) a[i * S + k] = D[o + k]; } this.buf.clearUpdateRanges(); this.buf.addUpdateRange(0, n * S); this.buf.needsUpdate = true;
  }
  /** Is anything drawn this frame that wants to fade against the sea? Asked once a frame, before the transparent pass. */
  tick(on) { this.pre.visible = on || this.n > 0; if (!this.pre.visible) for (const u of this.users) u.value = this.P.depthTexture; }
  _plain() { for (const u of this.users) u.value = this.P.depthTexture; }
  _copy(r) {
    const P = this.P, w = P.width, h = P.height, prev = r.getRenderTarget(); if (prev !== P.rtLit || r.getContext().isContextLost()) return this._plain();
    if (this.drt.width !== w || this.drt.height !== h) this.drt.setSize(w, h); if (this.ready !== w * 1e5 + h || !r.properties.get(this.depth).__renderTarget) { this.ready = w * 1e5 + h; r.initRenderTarget(this.drt); r.setRenderTarget(prev); } // after a lost context the card knows neither of them any more
    if (!r.properties.get(P.litDepth).__renderTarget || !r.properties.get(this.depth).__renderTarget) return this._plain();
    r.copyTextureToTexture(P.litDepth, this.depth); r.setRenderTarget(prev); for (const u of this.users) u.value = this.depth; this.stats.copies++;
  }
  _march(r, cam) {
    const P = this.P, w = Math.ceil(P.width / 2), h = Math.ceil(P.height / 2), prev = r.getRenderTarget(), u = this.u; if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h); const e = cam.matrixWorld.elements; u.uCam.value.set(e[12], e[13], e[14]); u.uCamF.value.set(-e[8], -e[9], -e[10]); u.uTime.value = this.now; u.uRes.value.set(w, h); u.uJit.value = (this.frame++ % 64) * .61803399 % 1; u.uSteps.value = env.quality === 'ultra' ? 21 : env.quality === 'medium' ? 13 : 17; u.uExpo.value = P.exp?.[P.ei]?.texture ?? null;
    const ac = r.autoClear, col = r.getClearColor(_c), al = r.getClearAlpha(); r.autoClear = false; r.setRenderTarget(this.rt); r.setClearColor(0, 0); r.clear(true, false, false); r.setClearColor(col, al); r.render(this.scene, cam); r.autoClear = ac; r.setRenderTarget(prev);
  }
  warm(cam) { const c = cam.position; this.begin(); this.add(c.x, c.y - 1, c.z - 5, 1, 2, 1, .3); this.update(0, cam); this._march(this.G.renderer, cam); this.clear(); }
  clear() { this.n = 0; this.geo.instanceCount = 0; this.comp.visible = this.pre.visible = false; for (const u of this.users) u.value = this.P.depthTexture; }
}
const _c = new THREE.Color();
/** The one fire renderer of the game (null in tests without a renderer). */
export function fireVolume(G) { if (G.fireVol !== undefined) return G.fireVol; if (!G.renderer?.initRenderTarget || !G.pipeline?.litDepth) return G.fireVol = null; const f = G.fireVol = new FireVolume(G); return f; }
