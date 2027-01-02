// Paint on the real sea surface: whirlpool walls, storm-driven foam, pancake ice. Draws the ocean's own tiles once more with the ocean's own
// vertex shader and shared uniforms, so it lies exactly on the waves. Nothing is drawn while no event asks for it.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { AERIAL_GLSL } from '../core/glsl.js';
import { SURF_VERT } from '../ocean/shaders.js';

const FRAG = 'precision highp sampler2D;\n' + AERIAL_GLSL + /* glsl */`
layout(location=0) out vec4 o; in vec2 vX0,vP; in vec3 vW; in vec4 vInfo,vWa,vWb; flat in int vWi;
uniform sampler2D uFoamTex; uniform vec3 uCam,uSunColor,uSkyAmbient; uniform float uTime; uniform int uKind; uniform vec4 uA,uB,uFl;
vec2 rot(vec2 p,float a){ float s=sin(a),c=cos(a); return vec2(c*p.x-s*p.y,s*p.x+c*p.y); }
vec2 h2(vec2 p){ vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); a+=dot(a,a.yzx+33.33); return fract((a.xx+a.yz)*a.zy); }
vec3 N; vec3 light(float k){ vec3 fd=vW-uFl.xyz; return uSunColor*.3183*(.2+.8*max(dot(N,uSunDir),0.))+uSkyAmbient*(.55+.45*N.y)*k+vec3(.7,.82,1.)*uFl.w*30./(1.+dot(fd,fd)/9e3); }
vec4 tx(vec2 p,float s,vec2 gx,vec2 gy){ return textureGrad(uFoamTex,p/s,gx/s,gy/s); }
void main(){
  vec3 dx=dFdx(vW),dy=dFdy(vW); vec2 gx=dFdx(vX0),gy=dFdy(vX0); N=normalize(cross(dy,dx)); if(N.y<0.) N=-N; N=normalize(mix(N,vec3(0,1,0),.25)); float dist=length(vW-uCam); vec3 col=vec3(0.); float a=0.,dark=0.;
  if(uKind==0){ // uA: x, z, core radius, depth  uB: strength, swirl rate at the core, foam 0..1, outer radius
    vec2 p=vW.xz-uA.xy; float r=max(length(p),.5),u=r/uA.z; if(r>uB.w) discard; float edge=1.-smoothstep(.45,1.,r/uB.w), om=uB.y/(.35+pow(u,1.55)), per=9., lr=log(r);
    float c0=0.,c1=0.,c2=0.,w0=0.; float sp=length(dx.xz)+length(dy.xz); vec2 ga=vec2(sp*1.7,0.),gb=vec2(0.,sp*1.7);
    for(int i=0;i<2;i++){ float f=fract(uTime/per+float(i)*.5),t=(f-.5)*per,w=1.-abs(2.*f-1.); w0+=w; vec2 q0=rot(p*exp(.10*t*uB.y),-om*t); float wa=tx(q0,uA.z*1.9+30.,ga*.4,gb*.4).b-.5,wb=tx(q0.yx,uA.z*.5+8.,ga*.4,gb*.4).b-.5; vec2 q=rot(q0,-4.6*(lr+wa*.13+wb*.035)+float(i)*2.1); // the texture turns with the water and is drawn out into spirals
      c0+=w*tx(q,uA.z*1.05+12.,ga,gb).b; c1+=w*tx(q.yx,uA.z*.42+6.,ga,gb).r; vec4 C=tx(q+7.,uA.z*.15+4.,ga,gb); c2+=w*(C.r*.6+C.a*.4); }
    c0/=w0; c1/=w0; c2/=w0; float dk=clamp(-vW.y/uA.w,0.,1.), lip=exp(-pow((u-1.15)/.5,2.)), thr=smoothstep(.55,.16,u), nr=smoothstep(4.6,.9,u);
    float s=smoothstep(.60-.12*nr,1.02-.24*nr,c1*.55+c2*.45+(c0-.5)*1.15)*(.20+.60*nr); s+=smoothstep(.55,1.05,c2+(c0-.5)*.7)*.26*nr; s+=lip*.16*smoothstep(.5,1.,c1+c2*.4)+thr*.5*(.35+.8*c2); s*=mix(.30,1.25,smoothstep(.22,.62,tx(rot(p,-om*(fract(uTime/per)-.5)*per),uA.z*.07+5.,ga,gb).r*.6+c2*.4)); { vec4 k4=tx(vX0,3.7,gx,gy),k5=tx(vX0+3.,13.,gx,gy); s*=mix(.42+.75*k4.a+.35*k4.g*k5.r,.78,smoothstep(120.,700.,dist)); } s*=1.-.52*smoothstep(.12,.55,dk)*(1.-.7*thr); s=clamp(s,0.,1.)*edge*uB.z;
    float slope=clamp(uA.w/uA.z*u*1.5*pow(1.+u*u*.7,-1.5),0.,1.6); vec3 Nw=normalize(vec3(-p.x/r*slope,1.,-p.y/r*slope)); float sun=max(dot(Nw,uSunDir),0.); // which side of the bowl the sun reaches
    dark=edge*clamp(1.25*(1.-exp(-3.4*pow(dk,1.1))),0.,.97); vec3 up=(uSkyAmbient*(.75*Nw.y)*(1.-.8*dk)+uSunColor*.3183*sun*(1.-.65*dk)); vec3 deep=up*vec3(.0022,.017,.021);
    vec3 V=normalize(uCam-vW); vec3 Nm=normalize(N+Nw); float F=.02+.98*pow(1.-max(dot(Nm,V),0.),5.); vec3 H=normalize(V+uSunDir); deep+=uHorizonColor*F*.30*(1.-.85*dk)+uSunColor*(.02+F)*pow(max(dot(Nm,H),0.),220.)*3.*(1.-dk); // wet glass
    vec3 L=uSunColor*.3183*(.12+.88*sun)*(1.-.65*smoothstep(0.,.8,dk))+uSkyAmbient*(1.05-.72*smoothstep(.04,.7,dk)); vec3 fd=vW-uFl.xyz; L+=vec3(.7,.82,1.)*uFl.w*30./(1.+dot(fd,fd)/9e3);
    float sf=s*.95; col=mix(deep*dark,L*vec3(.80,.88,.90),sf); a=mix(dark,1.,sf); a*=uB.x; col*=uB.x; }
  else if(uKind==1){ // uA: wind x, wind z, speed, cover 0..1  uB: veil
    vec2 al=uA.xy,q=vec2(dot(vX0,al),dot(vX0,vec2(-al.y,al.x))),qx=vec2(dot(gx,al),dot(gx,vec2(-al.y,al.x))),qy=vec2(dot(gy,al),dot(gy,vec2(-al.y,al.x))); float t=uTime*uA.z;
    q.y+=5.*sin(q.x*.013)+2.*sin(q.x*.041+1.); vec2 S1=vec2(210.,26.),S2=vec2(74.,9.),S3=vec2(23.,5.); vec4 A=textureGrad(uFoamTex,vec2(q.x-t*.10,q.y)/S1,qx/S1,qy/S1),B=textureGrad(uFoamTex,vec2(q.x-t*.16,q.y)/S2+.3,qx/S2,qy/S2),C=textureGrad(uFoamTex,vec2(q.x-t*.22,q.y)/S3,qx/S3,qy/S3),D=tx(vX0-al*t*.04,340.,gx,gy);
    float c=A.r*.42+B.r*.40+C.r*.18, need=mix(1.05,.33,uA.w)+(D.b-.5)*.35-.10*clamp(vW.y/12.,-1.,1.); float s=smoothstep(need,need+.26,c); s*=.55+.55*C.a; a=clamp(s,0.,1.)*.92; a=1.-(1.-a)*(1.-uB.x*(.55+.9*D.b)*(1.-.35*exp(-dist/60.))); col=light(1.)*vec3(.84,.88,.90)*a; }
  else if(uKind==3){ // gas boiling up: uA: x, z, radius, strength  uB: t, light of the fire
    vec2 p=vX0-uA.xy; float r=length(p)/uA.z; if(r>1.35) discard; vec4 n1=tx(vX0,uA.z*.9+30.,gx,gy),n2=tx(vX0+vec2(uB.x*.7,0.),23.,gx,gy); float m=uA.w*(1.-smoothstep(.50,1.08,r+(n1.b-.5)*.75+(n2.b-.5)*.25)); if(m<.01) discard;
    float f=0.,dome=0.,milk=0.; for(int l=0;l<2;l++){ float S=(l==0?uA.z*.15+3.2:uA.z*.05+1.3),per=l==0?3.4:1.9; vec2 w=vX0/S+float(l)*7.3,ci=floor(w); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=ci+vec2(x,y),h=h2(g+float(l)*31.); float q=uB.x/per+h.x*7.,ph=fract(q); vec2 h3=h2(g+floor(q)*17.3+3.); vec2 d=w-g-.15-.7*h3; float D=length(d),rad=.18+.95*sqrt(ph),en=(1.-ph)*smoothstep(0.,.12,ph); if(D>rad*1.3||en<.03) continue; // each belch: a dome of white froth that spreads into a ring
      vec4 t=tx(vX0-normalize(d+1e-4)*ph*S*.55+h3*50.,S*.9,gx,gy); float ed=(t.r-.5)*.5+(t.b-.5)*.4; float in1=1.-smoothstep(rad*.75,rad*1.05,D+ed*rad*.7),ring=exp(-pow((D-rad*.9+ed*.3)/.13,2.)); dome=max(dome,in1*en*(l==0?1.:.7)); f+=ring*en*.75+in1*en*(.35+.75*t.g); milk+=in1*en*.5; } }
    vec4 k1=tx(vX0+vec2(0.,uB.x*.9),9.,gx,gy),k2=tx(vX0.yx-vec2(uB.x*.6,0.),2.7,gx,gy); float lace=smoothstep(.40,.95,k1.r*.55+k2.r*.3+k1.a*.25+f*.35); f=clamp(f*.55+lace*.62-.06,0.,1.); f*=.45+.95*smoothstep(.25,.75,k2.r*.5+k2.b*.5); f=min(f,1.); float cov=m*clamp(.62+.5*m+.3*f-.25*(1.-milk),0.,1.);
    vec3 fd=vec3(p.x,3.+uA.z*.12,p.y); vec3 L=light(1.)*(.72+.4*dome)+vec3(1.,.40,.12)*uB.y*(1.6+2.2*exp(-r*r*2.)); vec3 fr=L*mix(vec3(.27,.47,.50),vec3(.93,.955,.96),f); a=clamp(cov,0.,.95); col=fr*a; }
  else { // uA: x, z, radius, cover 0..1  uB: thickness 0..1
    vec2 p=vX0-uA.xy; float r=length(p); if(r>uA.z*1.25) discard; vec4 n1=tx(vX0,190.,gx,gy),n2=tx(vX0,31.,gx,gy),n3=tx(vX0,5.3,gx,gy); float m=uA.w*(1.-smoothstep(.55,1.1,r/uA.z+(n1.b-.5)*.8)), foot=length(gx)+length(gy); if(m<.01) discard;
    float S=mix(5.5,8.5,step(.5,n1.a)); vec2 w=vX0+(n2.rb-.5)*1.6,i=floor(w/S),f=w/S-i,bo=vec2(0); float d1=9.,d2=9.; vec2 id=vec2(0); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),h=h2(i+g),e=g+.15+.7*h-f; float d=dot(e,e); if(d<d1){ d2=d1; d1=d; id=h; bo=e; } else if(d<d2) d2=d; }
    d1=sqrt(d1); d2=sqrt(d2); float bd=(d2-d1)*S, R=S*(.34+.22*id.x)*min(1.,m*1.5), rim=d1*S; float aa=max(foot,.10); float floe=smoothstep(.10-aa*.3,.35+aa,bd)*(1.-smoothstep(R-.1-aa,R+.25+aa*.5,rim+(n3.b-.5)*.9))*step(id.y,m*1.6), lip=floe*exp(-pow((min(bd,R-rim+.6)-.55)/.35,2.));
    float far=smoothstep(1.2,4.5,foot); vec3 L=light(1.); vec3 gre=L*mix(vec3(.10,.17,.20),vec3(.26,.34,.37),n2.b*.7+n3.r*.3); vec3 ic=L*mix(vec3(.50,.63,.69),vec3(.86,.91,.94),clamp(uB.x*.6+n3.b*.6+id.y*.35-.25,0.,1.)); ic=mix(ic,L*vec3(.97),lip*.8); vec3 Nb=normalize(N+vec3(-bo.x,0.,-bo.y)*lip*.5); ic*=.82+.25*max(dot(Nb,uSunDir),0.); float sh=exp(-pow((rim-R-.35)/.3,2.))*(1.-floe); gre*=1.-.45*sh;
    float kf=mix(floe,.62*m,far); a=mix(.80*smoothstep(.02,.5,m),.97,kf); vec3 V=normalize(uCam-vW); gre+=uHorizonColor*(.02+.5*pow(1.-max(dot(N,V),0.),5.)); col=mix(gre,mix(ic,ic*.93,far),kf)*a; }
  if(a<.004) discard; vec3 h0=applyAerial(vec3(0.),uCam,vW),h1=applyAerial(vec3(1.),uCam,vW)-h0; o=vec4(col*h1+h0*a,a);
}`;

export class SeaPaint {
  constructor(G, flash) {
    this.G = G; this.group = new THREE.Group(); this.group.name = 'disaster-sea'; this.items = []; this.ok = !!(G.ocean?.geo && G.ocean?.u && SURF_VERT); if (!this.ok) return;
    this.base = { uFl: { value: flash } }; for (let i = 0; i < 4; i++) this._make(i);
  }
  _make(kind) {
    const u = { ...this.G.ocean.u, ...this.base, uKind: { value: kind }, uA: { value: new THREE.Vector4() }, uB: { value: new THREE.Vector4() } };
    const m = new THREE.ShaderMaterial({ name: 'dw-sea-paint', glslVersion: THREE.GLSL3, vertexShader: SURF_VERT, fragmentShader: FRAG, uniforms: u, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    let geo = this.G.ocean.geo; if (kind === 3) { const src = geo; geo = this.few = new THREE.InstancedBufferGeometry(); geo.setIndex(src.index); geo.setAttribute('position', src.attributes.position); geo.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(src.attributes.aTile.array.length), 4).setUsage(THREE.DynamicDrawUsage)); geo.instanceCount = 0; }
    const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.visible = false; o.matrixAutoUpdate = false; o.renderOrder = -10 + kind; this.items.push({ o, A: u.uA.value, B: u.uB.value }); this.group.add(o);
  }
  /** Values for this frame, or nothing to hide it. */
  set(kind, ax, ay, az, aw, bx = 0, by = 0, bz = 0, bw = 0) { const it = this.items[kind]; if (!it) return; const O = this.G.ocean, on = ax !== undefined, own = kind === 1 && on && !this.items[0].o.visible; // storm foam is drawn by the sea itself, except over a whirlpool
    if (kind === 1) { if (own) O.setStorm(ax, ay, az, aw, bx, this.base.uFl.value); else O.setStorm(); }
    it.o.visible = on && !own && !(O.under && kind); if (on) { it.A.set(ax, ay, az, aw); it.B.set(bx, by, bz, bw); } }
  /** The boiling patch is small: send only the sea tiles that touch it. Called when the sea has chosen this frame's tiles. */
  fit() {
    const it = this.items[3]; if (!it?.o.visible) return; const src = this.G.ocean.geo, A = src.attributes.aTile.array, B = this.few.attributes.aTile, D = B.array, { x, y, z } = it.A, r = z * 1.35 + 20; let n = 0;
    for (let i = 0, m = src.instanceCount * 4; i < m; i += 4) { const s = A[i + 2], dx = Math.max(A[i] - x, 0, x - A[i] - s), dz = Math.max(A[i + 1] - y, 0, y - A[i + 1] - s); if (dx * dx + dz * dz > r * r) continue; for (let k = 0; k < 4; k++) D[n * 4 + k] = A[i + k]; n++; }
    this.few.instanceCount = n; B.clearUpdateRanges(); B.addUpdateRange(0, n * 4); B.needsUpdate = true;
  }
  get busy() { return this.items.some(i => i.o.visible); }
  clear() { this.G.ocean?.setStorm?.(); for (const i of this.items) i.o.visible = false; }
}
