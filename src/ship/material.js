// Ship surface shader: one physically based uber material (MeshStandardMaterial + onBeforeCompile) and a matching shadow material.
// Samplers used: state (3D), dent (3D), surf (3D), noise, name atlas, rooms (vertex) + three's shadow map and PMREM = 8 of 16.
// uState: r integrity, g owning body. uDent: xyz displacement (m), w frost 0..1. uSurf: r heat (20..1500 C), g char, b corrosion, a glass blown out.
// Alpha of aCol below .6 marks an interior surface: lit by the room lamps (lattice in the ceiling) and by daylight only as far as the room is open.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { NOISE_GLSL, AERIAL_GLSL } from '../core/glsl.js';

let noiseTex = null;
export function getNoise() { // 512^2 tiling: r fbm, g fine grain, b vertical streaks, a blotches
  if (noiseTex) return noiseTex; const N = 512, d = new Uint8Array(N * N * 4); let s = 1234567; const R = () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 | 0) >>> 0) / 4294967296;
  const layer = (px, py) => { const g = new Float32Array(px * py); for (let i = 0; i < g.length; i++) g[i] = R(); return (x, y) => { const u = x / N * px, v = y / N * py, i = Math.floor(u), j = Math.floor(v); let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const i1 = (i + 1) % px, j1 = (j + 1) % py, A = g[j * px + i], B = g[j * px + i1], C = g[j1 * px + i], D = g[j1 * px + i1]; return A + (B - A) * a + (C - A) * b + (A - B - C + D) * a * b; }; };
  const f = [4, 8, 16, 32, 64].map(p => layer(p, p)), g = [128, 256].map(p => layer(p, p)), t = [[64, 4], [128, 8], [256, 16]].map(p => layer(...p)), b = [6, 13, 29].map(p => layer(p, p));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; d[i] = 255 * (f[0](x, y) * .5 + f[1](x, y) * .25 + f[2](x, y) * .13 + f[3](x, y) * .07 + f[4](x, y) * .05); d[i + 1] = 255 * (g[0](x, y) * .4 + g[1](x, y) * .4 + R() * .2); d[i + 2] = 255 * Math.min(1, Math.max(0, (t[0](x, y) * .45 + t[1](x, y) * .35 + t[2](x, y) * .2 - .5) * 1.9 + .5)); const q = b[0](x, y) * .5 + b[1](x, y) * .3 + b[2](x, y) * .2; d[i + 3] = 255 * Math.min(1, Math.max(0, (q - .45) * 4)); }
  noiseTex = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping; noiseTex.magFilter = THREE.LinearFilter; noiseTex.minFilter = THREE.LinearMipmapLinearFilter; noiseTex.generateMipmaps = true; noiseTex.anisotropy = 8; noiseTex.needsUpdate = true; return noiseTex;
}

// Deformation shared by the lit, shadow and glass materials. deform.js holds the same maths in JS: keep both in step.
export const BEND_N = 33;
// three.js deletes a shader program with its last material. The newest discarded material of each sort is kept until the next one takes its place, so a reset does not compile again.
const kept = new Map(); export function retire(sort, mat) { const old = kept.get(sort); kept.set(sort, mat); if (old && old !== mat) old.dispose(); }
export const DEFORM_GLSL = /* glsl */`
uniform highp sampler3D uState; uniform highp sampler3D uDent; uniform highp sampler3D uSurf; uniform vec3 uGridOrg; uniform vec3 uGridInv; uniform vec3 uDentInv; uniform float uHurt; uniform float uSurfOn; uniform float uCell; uniform vec4 uBend[33]; uniform vec4 uBendR;
float dwStrain=0.,dwFrost=0.,dwPull=0.;
void dwDeform(inout vec3 p, inout vec3 n, bool baked){ vec3 dwN0=n;
  #ifdef DW_DAMAGE
  #ifndef DW_CALM
  if(uHurt>.5&&baked) dwFrost=textureLod(uDent,(p-uGridOrg)*uDentInv,0.).w;
  if(uHurt>.5&&!baked){ vec3 q=p-uGridOrg; vec4 dw=textureLod(uDent,q*uDentInv,0.); vec3 d=dw.xyz; dwFrost=dw.w; float I=textureLod(uState,q*uGridInv,0.).r;
    float curl=1.-smoothstep(.3,.99,I); if(dot(d,d)>1e-5||I<.98){ vec3 t1=normalize(cross(n,abs(n.y)<.8?vec3(0.,1.,0.):vec3(1.,0.,0.))),t2=cross(n,t1); float e=uCell*.9; vec3 d1=textureLod(uDent,(q+t1*e)*uDentInv,0.).xyz-d,d2=textureLod(uDent,(q+t2*e)*uDentInv,0.).xyz-d, a=t1*e+d1, b=t2*e+d2, m=cross(a,b); m*=sign(dot(m,n)); n=normalize(mix(n,normalize(m+n*1e-4),.92)); dwStrain=min((length(d1)+length(d2))/e,1.6); }
    float fold=sin(q.x*1.9/uCell+q.y*1.1/uCell+1.3*sin(q.y*1.7/uCell+q.z*.9/uCell))*dwStrain*uCell*.16; float bk=clamp((dwStrain-.4)*1.4,0.,1.); fold-=bk*uCell*(.34*abs(sin(q.x*1.7/uCell+q.y*.45/uCell+q.z*.8/uCell))+.22*abs(sin(q.y*1.35/uCell-q.x*.7/uCell+1.7))-.2); // far beyond yield the plate folds up like an accordion between its frames
    dwPull=length(d); p+=d+dwN0*(fold-curl*(.35+.35*sin(dot(q,vec3(2.1,3.3,1.7))))*uCell*.45); dwStrain+=curl*.5+min(length(d)/uCell,1.5)*.25; }
  if(uSurfOn>.5){ vec3 q=p-uGridOrg; float T=textureLod(uSurf,q*uDentInv,0.).r; float m=smoothstep(.62,1.,T); if(m>0.){ float w=.55+.45*sin(q.x*.8/uCell+1.2*sin(q.z*.7/uCell)); p.y-=m*m*w*uCell*.8; if(!baked) p-=dwN0*m*uCell*.12*sin(q.y*3.1/uCell+q.x*.5/uCell); } }
  #endif
  if(uBendR.w>.5){ float s=clamp((p.x-uBendR.x)*uBendR.y,0.,31.999); int i=int(s); float f=s-float(i); vec3 a=uBend[max(i-1,0)].xyz,b=uBend[i].xyz,c=uBend[i+1].xyz,e=uBend[min(i+2,32)].xyz;
    vec3 k1=.5*(c-a),k2=a-2.5*b+2.*c-.5*e,k3=.5*(e-a)+1.5*(b-c); vec3 v=b+f*(k1+f*(k2+f*k3)), g=(k1+f*(2.*k2+3.*f*k3))*uBendR.y; float cs=cos(v.z),sn=sin(v.z);
    float y=p.y-uBendR.z,z=p.z; p.y=uBendR.z+y*cs-z*sn; p.z=y*sn+z*cs; n=vec3(n.x,n.y*cs-n.z*sn,n.y*sn+n.z*cs); y=p.y-uBendR.z; p+=vec3(-g.x*y-g.y*p.z,v.x,v.y); n=normalize(vec3(n.x-g.x*n.y-g.y*n.z,n.y+g.x*n.x,n.z+g.y*n.x)); }
  #endif
}
`;
const VERT_PARS = /* glsl */`uniform float uInnerBias; 
attribute vec4 aCol; attribute vec4 aInfoN; attribute float aRoom; uniform float uGone[48]; uniform int uGoneN; uniform uint uBoxes[5];
uniform sampler2D uRooms; uniform highp sampler2D uWires; uniform int uWireN; uniform vec4 uSpin[12]; uniform float uSpinA[12]; uniform float uPower; uniform vec2 uResolution;
varying vec3 vLocal; varying vec3 vWorldP; flat varying vec4 vInfo; varying vec4 vCol; varying vec2 vST; varying vec4 vRoom; varying float vDentM; varying float vFrost; varying float vLean; varying vec3 vDef;
${DEFORM_GLSL}
vec3 dwRot(vec3 p,vec3 a,float t){float c=cos(t),s=sin(t);return p*c+cross(a,p)*s+a*dot(a,p)*(1.-c);}
`;

const FRAG_DISCARD_PARS = /* glsl */`
uniform highp sampler3D uState; uniform highp sampler3D uSurf; uniform vec3 uGridOrg; uniform vec3 uGridInv; uniform vec3 uDentInv; uniform float uCell; uniform float uHurt; uniform float uSurfOn; uniform float uMulti; uniform float uBody;
varying vec3 vLocal; varying vec3 vDef; flat varying vec4 vInfo;
vec4 dwSf=vec4(0.); float dwRaw=1.,dwSt=0.;
${NOISE_GLSL}
// ragged end of a torn strip: the depth drawn first must cut exactly the same, or the cut parts stay as black shapes
void dwTip(vec2 uv,float side,float aux){ if(side>1.5&&side<2.5) return; float a=vnoise3(vec3(uv.x*.47/uCell,aux*.37,uv.y*.6)),b=vnoise3(vec3(uv.x*1.35/uCell+5.,aux*.37,uv.y*1.1)),c=vnoise3(vec3(uv.x*6./uCell,aux*.37,uv.y*3.)),jag=a*.62+b*b*.42+c*.09; /* long tongues, now and then a nick; an even spacing would look like a saw */ if(uv.y>.26+jag*1.05) discard; }
// returns burn 0..1 (1 at the torn rim); discards destroyed fragments. Leaves the surface channels in dwSf.
float dwDamage(){
  #if defined(DW_DAMAGE) && !defined(DW_CALM)
  if(vInfo.w>98.) return 0.; vec3 q=vLocal-uGridOrg; if(uSurfOn>.5) dwSf=textureLod(uSurf,q*uDentInv,0.);
  float eat=uSurfOn>.5?smoothstep(.45,1.,dwSf.b):0.; if(uHurt<.5&&eat<=0.) return 0.;
  bool torn=vInfo.x*(vInfo.x<1.01?255.:1.)>22.5&&vInfo.x*(vInfo.x<1.01?255.:1.)<23.5;
  // plating cannot be drawn out for ever: past about twice its length it parts, along a ragged line (principal stretch of this triangle, intact ship -> bent ship)
  float lam=1.,fc=0.; if(uHurt>.5){ vec3 l1=dFdx(vLocal),l2=dFdy(vLocal),g1=dFdx(vDef),g2=dFdy(vDef); fc=length(abs(l1)+abs(l2))/uCell; float a=dot(l1,l1),b=dot(l1,l2),d=dot(l2,l2),k=a*d-b*b; vec3 h1=g1-l1,h2=g2-l2; if(!torn&&dot(h1,h1)*d+dot(h2,h2)*a>.004*a*d&&k>a*d*3e-6){ float A=dot(g1,g1),B=dot(g1,g2),D=dot(g2,g2),t=(d*A-2.*b*B+a*D)/k,e=max(A*D-B*B,0.)/k; lam=sqrt(.5*(t+sqrt(max(t*t-4.*e,0.)))); } }
  bool crate=vInfo.w>59.; vec4 st4=uHurt>.5?textureLod(uState,q*uGridInv,0.):vec4(1.,0.,0.,0.); float raw=st4.r*(1.-smoothstep(.5,.68,st4.b)), I=smoothstep(.03,.68,raw), burn=0.; dwRaw=raw;
  if(crate&&eat<=0.) burn=.55*(1.-I);
  else if(!torn&&(I<.995||eat>0.||lam>1.15)){ vec3 c=vLocal/uCell; float hot=smoothstep(.45,.75,dwSf.r); float n0=vnoise3(c*.9+3.),w2=1.-smoothstep(.12,.4,fc),w3=1.-smoothstep(.04,.13,fc),st=smoothstep(1.15,1.5,lam); dwSt=st; w2*=1.-.85*st; w3*=1.-.6*st; float n=.5+(n0-.5)*.62*(1.-.8*st); if(st>0.) n+=(vnoise3(c*.29+9.)-.5)*.85*st; /* plating drawn out long draws a fine edge out into a comb: there it parts along large tongues and nicks instead */ if(w2>0.) n+=(vnoise3(c*vec3(2.7,2.1,2.7))-.5)*.3*w2; if(w3>0.) n+=(vnoise3(c*vec3(8.,3.,8.))-.5)*.11*w3; /* detail finer than a pixel would only sparkle */ n=mix(n,n0*.8+.1,hot*.85); float th=.5+(n-.5)*.9,lim=1.6+1.1*n;
    if(eat>0.){ float p=vnoise3(c*5.3+7.)*.55+vnoise3(c*14.)*.45; I-=eat*smoothstep(.42,.78,p+eat*.22)*1.15; }
    if(I<th||lam>lim) discard; burn=max((1.-smoothstep(th,th+.42,I))*smoothstep(1.,.97,I),smoothstep(lim*.7,lim,lam)); }
  if(uMulti>.5){ vec3 w=sin(vLocal.yzx/uCell*2.3)+.6*sin(vLocal.zxy/uCell*5.7+1.); vec3 g=q/uCell+(torn||crate?vec3(0.):w*.28); int o=int(texelFetch(uState,clamp(ivec3(floor(g)),ivec3(0),textureSize(uState,0)-1),0).g*255.+.5); if(o!=int(uBody+.5)&&!torn&&!crate) discard; }
  return burn;
  #else
  return 0.;
  #endif
}
`;

const FRAG_PARS = /* glsl */`vec3 dwSafe(vec3 v,vec3 f){ float d=dot(v,v); return d>1e-30?v*inversesqrt(d):f; } // a direction of no length (a sliver seen edge on) gave black dots

uniform float uVeil; // 1: the sun stands behind closed cloud. No disc, so nothing smooth may mirror one; rough surfaces keep their sheen
uniform sampler2D uNoise; uniform sampler2D uName; uniform vec4 uPaint; uniform vec4 uRust; uniform vec3 uBootCol; uniform vec3 uLineCol; uniform float uPower; uniform float uNight; uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyAmbient;
varying vec3 vWorldP; varying vec4 vCol; varying vec2 vST; varying vec4 vRoom; varying float vLean;
#ifdef DW_CALM
#define vDentM 0.
#define vFrost 0.
#define dwSf vec4(0.)
#else
varying float vDentM; varying float vFrost;
#endif
#define vLit vRoom.x
float dwRough, dwMetal, dwH, dwAO, dwSky=0., dwSpec=1., dwSun=1.; vec3 dwEmis, dwSkyDir=vec3(0.,1.,0.); float dwFlat;
const vec2 LAMP=vec2(4.2,3.4); // ceiling lamp lattice, metres
// black body: T in C, radiance on the scene's scale (sunlit white paint is about 5)
vec3 dwGlow(float T){ float k=clamp((T-480.)/1020.,0.,1.2); vec3 c=mix(vec3(1.,.045,.002),vec3(1.,.24,.025),smoothstep(0.,.45,k)); c=mix(c,vec3(1.,.70,.34),smoothstep(.45,1.,k)); return c*pow(k,2.5)*34.; }
vec3 dwLamps(vec3 p,vec3 n,float ceilY){ vec2 g=p.xz/LAMP-.5,b=floor(g); float s=0., at=.42/(1.+max(ceilY-p.y-3.,0.)*.7); for(int k=0;k<4;k++){ vec2 c=(b+vec2(k&1,k>>1)+.5)*LAMP; vec3 L=vec3(c.x,ceilY-.12,c.y)-p; float d2=dot(L,L); s+=max(dot(n,L)/sqrt(d2)*.8+.2,0.)/(1.+d2*at); } return vec3(1.,.74,.46)*s*1.5+vec3(1.,.80,.58)*.30; }
// pane: 0 whole, .5 cracked, 1 blown out. One value per pane, taken at its centre
float dwPane(vec2 fwI){
  #if defined(DW_DAMAGE) && !defined(DW_CALM)
  if(uHurt<.5&&uSurfOn<.5) return 0.; vec3 a=dFdx(vLocal),b=dFdy(vLocal); vec2 s1=dFdx(vST),s2=dFdy(vST); float dt=s1.x*s2.y-s2.x*s1.y; dt=abs(dt)<1e-12?1e-12:dt; vec3 T=(a*s2.y-b*s1.y)/dt,B=(b*s1.x-a*s2.x)/dt; vec3 c=length(T)<4.&&length(B)<4.?vLocal-T*vST.x-B*vST.y:vLocal; vec3 q=c-uGridOrg;
  float g=uSurfOn>.5?textureLod(uSurf,q*uDentInv,0.).a:0.; if(uHurt>.5) g=max(g,(1.-textureLod(uState,q*uGridInv,0.).r)*1.6); g=max(g,smoothstep(.35,.9,vDentM)); float h=hash12(vec2(vInfo.y,23.)); return clamp(g*1.55-h*.5,0.,1.);
  #else
  return 0.;
  #endif
}
// box-filtered line: coverage of a line of width w every period 1 (coordinates in periods, f = filter width in periods)
float ln(float x,float w,float f){ f=max(f,1e-4); float a=x+.5*f,b=x-.5*f; float A=floor(a)*w+min(fract(a),w),B=floor(b)*w+min(fract(b),w); return clamp((A-B)/f,0.,1.); }
float rivet(vec2 p,float r){ vec2 q=fract(p)-.5; float d=dot(q,q)/(r*r); return d<1.?sqrt(1.-d):0.; }
void dwSteel(inout vec3 alb,vec3 BASE,vec2 U,vec2 fw,float f,float P0,float seed,vec4 n1,vec4 n2,vec4 st){ // painted plate seen from inside: weld seams, rivets, frames that stand out, rust runs
    const vec3 RUST=vec3(.20,.075,.026); float s0=P0,dx=(fract(U.x/s0+.5)-.5)*s0,nr=1.-smoothstep(.10,.40,fw.x),nn=1.-smoothstep(.012,.05,f); float bar=(1.-smoothstep(.030,.030+fw.x,abs(dx)))*nr,sh=smoothstep(.17,.03,dx)*step(.03,dx)*nr,seam=max(ln(U.y/2.4+.3,.006,fw.y/2.4),ln(U.x/5.6+.21,.0026,fw.x/5.6)); vec2 pc=floor(vec2(U.x/5.6+.21,U.y/2.4+.3)); float hp=hash12(pc+seed*7.);
    alb=mix(BASE*.92,BASE*1.08+vec3(.03,.02,.01),hp)*(.78+.34*n1.r); alb*=1.-.35*smoothstep(.5,.85,n1.a*.55+n2.r*.45); float rv=rivet(vec2(U.y/.17,(abs(dx)-.075)/.05+.5),.30)*step(.05,abs(dx))*step(abs(dx),.10)*nn; float run=smoothstep(.60,.88,st.b*.62+n1.a*.38)*(.35+.65*smoothstep(.4,.7,n2.g)); alb=mix(alb,RUST*.85,.55*run); alb=mix(alb,RUST*.7,seam*.35*smoothstep(.35,.7,n1.a)); alb*=(1.+.22*bar)*(1.-.42*sh)*(1.-.22*seam); dwH=bar*.03*(1.-smoothstep(.05,.3,f))+rv*.006+seam*.003*nn; dwRough=.55+.2*n2.r; dwAO=min(dwAO,.46); dwMetal=0.; dwEmis=vec3(0.); }
void dwSurface(inout vec3 alb, float burn){
  int id=int(vInfo.x+.5); float seed=vInfo.y/255., aux=vInfo.z; bool back=!gl_FrontFacing;
  vec2 fw=max(fwidth(vST),vec2(1e-5)); float f=max(fw.x,fw.y);
  vec2 uvL=vST; vec4 n1=texture(uNoise,uvL*.043+seed*3.7), n2=texture(uNoise,uvL*.41+seed*1.3), st=texture(uNoise,vec2(uvL.x*.16+seed,uvL.y*.05)), gr=texture(uNoise,vec2(uvL.x*.13,uvL.y*2.6));  if(dwSt>0.) n2=mix(n2,textureLod(uNoise,uvL*.06+seed*1.3,1.),dwSt*.85); /* fine marks on plating that is drawn out would turn into a comb */
  vec3 P1=dFdx(vWorldP),P2=dFdy(vWorldP); vec2 s1=dFdx(vST),s2=dFdy(vST); vec3 Nw=dwSafe(cross(P1,P2),normalize(cameraPosition-vWorldP)); if(dot(Nw,cameraPosition-vWorldP)<0.)Nw=-Nw;
  vec3 V=normalize(cameraPosition-vWorldP); float dt=s1.x*s2.y-s2.x*s1.y; dt=(dt<0.?-1.:1.)*max(abs(dt),1e-12); /* a sliver without extent in uv: 0/0 */ vec3 Tw=(P1*s2.y-P2*s1.y)/dt, Bw=(P2*s1.x-P1*s2.x)/dt; // metres per uv unit
  dwRough=.5; dwMetal=0.; dwH=0.; dwAO=vCol.a; dwEmis=vec3(0.); dwFlat=0.; float weath=fract(uPaint.w*.5)*2.; bool welded=uPaint.w>=2., shell=false;
  const vec3 RUST=vec3(.20,.075,.026);
  if(id==1||id==2){ // plated steel, painted
    shell=true; bool hull=id==1; float ph=welded?(hull?2.6:2.5):hull?1.55:1.25, pw=welded?(hull?11.:6.):hull?8.4:3.2; float sv=uvL.y/ph,row=floor(sv),su=uvL.x/pw+.5*mod(row,2.)+hash12(vec2(row,3.))*.2; float h1=hash12(vec2(floor(su),row));
    float near=1.-smoothstep(.02,.09,f), mid=1.-smoothstep(.15,.7,f);
    if(hull){ if(vLocal.y<uPaint.x) alb=uBootCol*(.9+.2*n1.r); else if(uvL.y>uPaint.y&&uvL.y<uPaint.z) alb=uLineCol; }
    alb*=1.+((h1-.5)*.16*mid+(n1.r-.5)*.35+(n2.g-.5)*.12*mid); 
    dwRough=mix(hull?.40:.46,.72,n1.a*.6)+(n2.r-.5)*.2; float seamH=ln(sv,.012,fw.y/ph), seamV=ln(su,.006*8.4/pw*.6,fw.x/pw); if(welded){ seamH*=.45; seamV*=.45; }
    dwH=(n1.r-.5)*(hull?.05:.02)+(n2.r-.5)*.004*mid; alb*=1.-(seamH*.35+seamV*.28)*mix(.35,1.,mid);
    if(uPaint.w>=4.){ // rubber tiles of a submarine: butt joints, tone and set of every tile differ, some have come off
      vec2 ts=vec2(.92,.62), tq=uvL/ts; tq.x+=.5*mod(floor(tq.y),2.); vec2 ti=floor(tq), te=min(fract(tq),1.-fract(tq))*ts; float th=hash12(ti+3.), tk=hash12(ti+19.), k=1.-smoothstep(.02,.16,f), g=smoothstep(.016+f*.5,.004,min(te.x,te.y))*k, off=step(.988,th)*k; alb*=1.+((tk-.5)*.42+(n2.r-.5)*.30)*k+(n1.g-.5)*.35; alb=mix(alb,alb*.35,g*.8); alb=mix(alb,vec3(.075,.055,.042)*(.6+.8*n2.g),off); dwH=(-g*.007-off*.018+(tk-.5)*.004+(fract(tq.x)-.5)*(fract(th*13.)-.5)*.007+(n2.r-.5)*.003)*k; dwRough=mix(.66+.12*n1.a,.5+.3*tk,.4*k); seamH=seamV=0.;
    } else if(welded){ // smooth plate, weld beads, and the plating drawn in a little between the frames behind it
      vec2 q=vec2(fract(su)*pw,fract(sv)*ph), qe=min(q,vec2(pw,ph)-q); float fx=uvL.x/.82, fy=uvL.y/(hull?1.3:1.25); vec2 cl=abs(fract(vec2(fx,fy))-.5)*2.; float dish=(1.-cl.x*cl.x*cl.x)*(1.-cl.y*cl.y*cl.y*cl.y)*(.35+1.3*hash12(floor(vec2(fx,fy)))); dwH-=dish*(hull?.0085:.0070)*(1.-smoothstep(.12,.5,f));
      float bead=max(smoothstep(.016,.004,qe.x)*(.75+.25*sin(uvL.y*420.)),smoothstep(.016,.004,qe.y)*(.75+.25*sin(uvL.x*420.))); float k=1.-smoothstep(.006,.022,f); dwH+=bead*.004*k; alb*=1.-.10*bead*k; dwRough+=.12*bead*k;
    } else { dwH+=(fract(sv)*.012*(1.-smoothstep(.006,.03,f))*(hull?1.:.5)); dwH-=seamV*.006*near;
    if(near>0.){ vec2 rp=vec2(uvL.x/.115,(fract(sv)*ph-.05)/.075); float rv=(rp.y>0.&&rp.y<2.)?rivet(rp,.235):0.; vec2 rq=vec2((fract(su)*pw-.03)/.075,uvL.y/.115); rv=max(rv,(rq.x>0.&&rq.x<2.)?rivet(rq,.235):0.); float k=1.-smoothstep(.006,.022,f); dwH+=rv*.006*k; alb*=1.+rv*.06*k; } }
    float stain=0.,core=0.; { float sl=log2(max(f*480.,1.)); // rust runs: each starts at a real source (a plate seam that has opened, a scupper, the anchor pocket) and follows gravity down the plate, so they lean with the flare and no two are alike
      float amp=aux>0.?aux/160.:(uRust.x<-50.?.7:0.); amp*=smoothstep(0.,.25,weath)*(.35+.65*weath);
      for(int j=0;j<2;j++){ float rj=row+1.+float(j), dy=rj*ph-uvL.y, x0=uvL.x+vLean*dy; for(int c=0;c<2;c++){ float cw=c==0?1.37:.53, ci=floor(x0/cw); vec2 id2=vec2(ci+float(c)*311.,rj+aux*3.); float ha=hash12(id2); if(ha>(c==0?.34:.22)*weath+.03) continue; float hb=hash12(id2+17.3),hc=hash12(id2+41.7);
        float len=(c==0?.5+4.6*hb*hb:.2+1.1*hb*hb)*(hull?1.:.5), t=dy/len; if(t>1.) continue; float w=(c==0?.018+.075*hc*hc:.010+.018*hc)*(1.+.9*t), lat=abs(x0-(ci+.25+.5*hash12(id2+7.9))*cw+(textureLod(uNoise,vec2(ci*.37,dy*.11),0.).r-.5)*.09*t*len), we=max(w,fw.x*.7); 
        float a=smoothstep(we,we*.25,lat)*w/we*smoothstep(1.,.15,t)*smoothstep(0.,.03,dy)*(.45+.55*hc); stain+=a; core+=a*smoothstep(.45,.0,t); } }
      if(hull&&uRust.x>0.){ float dy=uRust.x-uvL.y, x0=uvL.x+vLean*dy, ci=floor(x0/uRust.y), h=hash12(vec2(ci,aux)), sx=(ci+.35+.3*hash12(vec2(ci,5.)))*uRust.y; vec2 o=vec2(uvL.x-sx,uvL.y-uRust.x)/vec2(.24,.085); float hole=smoothstep(1.25,.8,dot(o,o)); 
        if(dy>0.){ float len=1.4+6.*h*h, t=dy/len; if(t<1.){ float lat=x0-sx, strands=textureLod(uNoise,vec2(x0*1.9,dy*.035+ci*.3),sl).g, w=.20*(1.-.45*t)+.05, we=max(w,fw.x*.7), a=smoothstep(we,we*.3,abs(lat))*w/we*smoothstep(1.,.1,t)*smoothstep(.30,.72,strands+.25*(1.-t))*(.35+.65*h); stain+=a*1.1; core+=a*.6*smoothstep(.5,.0,t); } }
        float hk=1.-smoothstep(.05,.3,f); alb=mix(alb,vec3(.012),hole*hk); dwH-=hole*.02*hk; dwAO*=1.-.5*hole*hk; float ring=smoothstep(.5,0.,abs(dot(o,o)-1.55))*hk; dwH+=ring*.006; core+=ring*.35*weath;
        dy=uRust.w-uvL.y; if(uRust.z>1.&&dy>-1.2&&dy<9.){ x0=uvL.x+vLean*dy-uRust.z; float t=max(dy,0.)/9., strands=textureLod(uNoise,vec2(x0*1.3+3.,dy*.03),sl).r*.6+textureLod(uNoise,vec2(x0*4.1,dy*.05),sl+1.).g*.4, a=smoothstep(1.35-.5*t,.25,abs(x0))*smoothstep(.36,.66,strands+.22*(1.-t))*smoothstep(1.,.05,t)*smoothstep(-1.2,.2,dy); stain+=a*1.2; core+=a*.8*smoothstep(.6,.0,t); } }
      stain=min(stain*amp,1.); core=min(core*amp+weath*.5*seamH*mid*smoothstep(.5,.9,n1.r)*step(.01,amp),1.);
      float film=smoothstep(.45,.95,texture(uNoise,vec2(uvL.x*.31+seed,uvL.y*.035)).b*.7+n1.a*.4)*weath; alb*=1.-(hull?.10:.16)*film; if(!hull){ float dn=(1.-fract(sv))*ph; alb*=1.-.30*weath*smoothstep(.9,.0,dn)*smoothstep(.35,.8,texture(uNoise,vec2(uvL.x*1.7,uvL.y*.06)).g)*mid; } // rain dirt, below every seam on the walls
      vec2 tp=floor(uvL/vec2(1.7,1.15)+seed*3.); float th=hash12(tp+.7); if(!hull&&weath>.1&&th>.93){ vec2 q=abs(fract(uvL/vec2(1.7,1.15)+seed*3.)-.5); float k=step(q.x,.18+.24*fract(th*91.))*step(q.y,.2+.2*fract(th*57.))*mid; alb*=1.+k*(fract(th*37.)-.45)*.16; dwRough-=.10*k; } // touched up with a roller
      alb=mix(alb,alb*vec3(.62,.36,.20)+vec3(.030,.010,.002),clamp(stain*.95,0.,.85)); alb=mix(alb,RUST*(.7+.6*n2.r),clamp(core,0.,.9)); dwRough=mix(dwRough,.85,max(stain*.6,core)); }
    if(hull){ float wl=vLocal.y-uPaint.x; alb=mix(alb,vec3(.34,.35,.33),(1.-smoothstep(0.,2.6,wl))*step(0.,wl)*smoothstep(.5,.95,st.b)*.09); // salt
      float g=smoothstep(1.4,.0,abs(wl+.5)+n1.r*.9-.3); alb=mix(alb,vec3(.045,.05,.022),g*.55*clamp(weath+.25,0.,1.)); }
  } else if(id==3){ // teak planking, length along x
    if(aux>199.&&aux<201.){ // spars, rails, mouldings: one piece of timber, drying cracks along it, worn where hands and ropes go
      vec4 g2=texture(uNoise,vec2(uvL.x*.07+seed,uvL.y*5.3)); float ck=smoothstep(.66,.74,g2.g*.6+texture(uNoise,vec2(uvL.x*.23,uvL.y*9.1)).r*.4)*(1.-smoothstep(.006,.05,f)); alb*=.78+.30*n1.r+(gr.r-.5)*.4*(1.-smoothstep(.1,.5,f))+(g2.a-.5)*.2; alb=mix(alb,vec3(dot(alb,vec3(.34)))*vec3(1.08,1.,.90),.22+.35*smoothstep(.45,.8,n1.a)); alb*=1.-.6*ck; dwH=(gr.g-.5)*.0014*(1.-smoothstep(.02,.1,f))-ck*.003; dwRough=.62-.14*n1.a;
    } else {
    float pl=uvL.y/.135,ip=floor(pl),h=hash12(vec2(ip,7.)); float bt=uvL.x/6.5+h; float hb=hash12(vec2(ip,floor(bt))); float mid=1.-smoothstep(.05,.2,fw.y), nr=1.-smoothstep(.006,.03,f);
    vec4 g3=texture(uNoise,vec2(uvL.x*.21+hb*7.,uvL.y*3.1+hb*3.)); alb*=.74+.42*mix(.5,hb,mid)+(gr.r-.5)*.55*(1.-smoothstep(.1,.5,f))+(g3.a-.5)*.22*mid; alb=mix(alb,vec3(dot(alb,vec3(.34)))*vec3(1.05,1.,.92),.35+.3*n1.r); alb*=.86+.3*n1.r; float c=max(ln(pl,.07,fw.y/.135),ln(bt,.0016,fw.x/6.5)); alb=mix(alb,vec3(.022,.02,.018),c*.88);
    float ey=min(fract(pl)-.07,1.-fract(pl))*.135, xb=fract(bt)*6.5, xe=min(xb,6.5-xb), xn=min(abs(xe-.07),abs(fract(uvL.x/1.1+h*.5)-.5)*1.1); float peg=1.-smoothstep(.007,.0095,length(vec2(xn,abs(fract(pl)-.535)*.135-.033))); alb*=1.-.45*peg*nr; // edges worn round, two pegs at every frame
    dwH=-c*.004*mid+(gr.g-.5)*.0014*mid-smoothstep(.014,.0,ey)*.0026*nr+(hb-.5)*.0016*mid-peg*.0008*nr; dwRough=.72-.16*n1.a;
      float tr=smoothstep(.42,.72,texture(uNoise,uvL*vec2(.012,.055)+seed*.7).r)*step(.7,Nw.y); alb=mix(alb,vec3(dot(alb,vec3(.34)))*vec3(1.16,1.06,.92),.38*tr); // bleached where people walk
      float wt=smoothstep(.60,.70,texture(uNoise,uvL*vec2(.041,.066)+3.7+seed).r*.72+n1.r*.28)*step(.7,Nw.y); alb*=1.-.42*wt; dwRough=mix(dwRough,.24,wt*.85); dwH*=1.-.55*wt; } // still wet from the morning wash
  } else if(id==4||id==5){ // glazing: frame, pane (whole, cracked or blown out) and a parallax room behind it
    bool port=id==5; float r=length(uvL); if(port&&r>1.) discard; float e=port?r:max(abs(uvL.x),abs(uvL.y)); float fr=port?.76:1.-aux/255.; float fe=max(f,.02); float frame=smoothstep(fr-fe,fr+fe,e); float pane=dwPane(fw); float blown=step(.62,pane), crk=smoothstep(.12,.3,pane)*(1.-blown);
    float mull=0.; if(!port&&aux<50.&&seed>.55) mull=1.-smoothstep(.03,.03+fe,abs(uvL.y-.35)); frame=max(frame,mull*(1.-blown*step(.5,hash12(vec2(vInfo.y,31.)))));
    float hw=max(length(Tw),.05),hh=max(length(Bw),.05); vec3 rd=vec3(-dot(V,Tw)/hw,-dot(V,Bw)/hh,max(dot(V,Nw),.04)); vec3 bx=vec3(max(1.15,hw*1.4),hh+.55,2.9), ro=vec3(uvL.x*hw,uvL.y*hh,0.); // box: x +-bx.x, y from -(hh+.95) to bx.y, 2.9 m deep
    float fy=-(hh+.95); vec3 tm=vec3((sign(rd.x)*bx.x-ro.x)/(abs(rd.x)<1e-4?(rd.x<0.?-1e-4:1e-4):rd.x),((rd.y>0.?bx.y:fy)-ro.y)/(abs(rd.y)<1e-4?(rd.y<0.?-1e-4:1e-4):rd.y),bx.z/rd.z); float th=min(tm.x,min(tm.y,tm.z)); vec3 h=ro+rd*th; float hs=hash12(vec2(vInfo.y,2.));
    vec3 wall=mix(vec3(.55,.50,.40),mix(vec3(.36,.44,.40),vec3(.52,.34,.29),step(.6,hs)),step(.35,hs)); vec3 rm;
    if(th==tm.y) rm=rd.y>0.?vec3(.7,.68,.62):mix(vec3(.24,.10,.08),vec3(.16,.13,.10),step(.5,hs)); else { float py=h.y-fy; rm=mix(vec3(.24,.13,.065),wall,step(.95,py)); if(th==tm.z){ float dx=h.x-(hs-.5)*1.1; rm=mix(rm,vec3(.20,.10,.05),step(abs(dx),.4)*step(py,2.)); rm=mix(rm,vec3(.62,.55,.38),step(abs(dx+1.*sign(hs-.5)),.26)*step(abs(py-1.55),.2)); } else rm=mix(rm,vec3(.55,.52,.46),step(abs(h.z-1.6),.95)*step(py,.62)); }
    float cur=(1.-blown*.7)*(port?0.:smoothstep(.62,.66,abs(uvL.x-rd.x/rd.z*.12/hw)+.12*(hs-.5))); rm=mix(rm,vec3(.62,.54,.40)*(.75+.25*sin(uvL.x*hw*60.)),cur); float dz=cur>.5?.1:h.z;
    float on=vLit*step(hash12(vec2(vInfo.y,5.)),.72); float fl=hash12(vec2(vInfo.y,9.)); on*=smoothstep(fl*.75,fl*.75+.2,uPower)*(.55+.45*uPower); vec3 warm=mix(vec3(1.,.60,.27),vec3(1.,.78,.5),hash12(vec2(vInfo.y,1.)));
    vec3 ld=vec3(0.,bx.y-.1,1.4)-h; vec3 inside=rm*(uSkyAmbient*(.13*exp(-dz*.75)+.012)+uSunColor*max(dot(Nw,uSunDir),0.)*.012*exp(-dz)); inside+=warm*on*rm*(.35+1.3/(1.+dot(ld,ld)*.9))*mix(.10,1.25,uNight)*(.45+.8*hash12(vec2(vInfo.y,11.))); if(th==tm.y&&rd.y>0.) inside+=warm*on*2.4*smoothstep(.22,.14,length(h.xz-vec2(0.,1.4)));
    vec2 ip=vec2(hash12(vec2(vInfo.y,41.)),hash12(vec2(vInfo.y,43.)))-.5,cp=uvL-ip; float ca=atan(cp.y,cp.x),cr=length(cp); float ta=ca*2.07+seed*9.,ti=floor(ta),tf=ta-ti; float tooth=mix(hash12(vec2(mod(ti,13.),vInfo.y)),hash12(vec2(mod(ti+1.,13.),vInfo.y)),tf); tooth=max(tooth,abs(tf-.35)*.9); float keepG=step(.45,hash12(vec2(vInfo.y,57.)))*mix(1.,.45,smoothstep(.62,1.,pane)); float shard=blown*step(fr-.03-tooth*tooth*.95*keepG,e)*step(e,fr); // jagged glass left in the frame
    float ry=abs(fract(ca*1.75+vnoise3(vec3(cr*1.6,seed*9.,1.))*.35)-.5),ck=(1.-smoothstep(.0,.035+fe*.6,ry*cr*1.6))+(1.-smoothstep(0.,.03+fe,abs(fract(cr*2.3+vnoise3(vec3(ca*2.,seed*7.,3.))*.5)-.5)))*.6; ck=clamp(ck,0.,1.)*max(crk,shard*.18)*(1.-frame);
    float gl=(1.-frame)*max(1.-blown,shard); alb=vec3(.010,.014,.016)*gl; dwRough=mix(1.,.05,gl); dwRough=mix(dwRough,.42,frame); float nr=1.-smoothstep(.06,.25,f); dwH=frame*.02*nr; if(port) dwH=.03*nr*sin(3.14*clamp((r-.76)/.24,0.,1.)); alb=mix(alb,vec3(.55,.62,.62),ck*.8); dwRough=mix(dwRough,.7,ck); if(gl<.5&&frame<.5) dwAO=0.;
    vec3 fc=port?mix(vCol.rgb,vec3(.42,.30,.12),.35*step(r,.88)):vCol.rgb*.9; float ed=1.-smoothstep(0.,.10+fe,abs(e-fr)); fc*=1.-.45*ed; alb=mix(alb,fc,frame); dwEmis=inside*(1.-frame)*(1.-ck)*mix(1.,.8,gl);
  } else if(id==24){ // the same window from inside the room: daylight outside
    bool port=aux>.5; float r=length(uvL); if(port&&r>1.) discard; float e=port?r:max(abs(uvL.x),abs(uvL.y)),fe=max(f,.02),frame=smoothstep(.8-fe,.8+fe,e); float pane=dwPane(fw); float blown=step(.62,pane); alb=mix(vec3(.01),port?vec3(.42,.28,.10):vec3(.5,.47,.4),frame); dwMetal=port?frame*.8:0.; dwRough=mix(.08,.35,frame); dwH=frame*.02; float dirt=.75+.25*n1.r; vec2 cp=uvL-.3*(vec2(hash12(vec2(vInfo.y,41.)),hash12(vec2(vInfo.y,43.)))-.5); float ca=atan(cp.y,cp.x); float ck=step(.15,pane)*(1.-blown)*(1.-smoothstep(0.,.05,abs(fract(ca*1.75+n1.r)-.5)*length(cp))); 
    dwSky=(1.-frame)*mix(.8*dirt,1.,blown)*(1.-ck*.6); dwSkyDir=-V; 
  } else if(id==6){ dwMetal=.95; alb*=.75+.5*n1.r; dwRough=.26+.3*n2.r; alb=mix(alb,vec3(.10,.17,.12),n1.a*.25); }
  else if(id==7){ dwRough=.32+.25*n2.r; alb*=.9+.2*n1.r; }
  else if(id==8){ // cabin walls: dado panelling below, paper above; crates use seed 99
    if(vInfo.y>98.5&&vInfo.y<99.5){ float c=max(ln(uvL.y/.2,.08,fw.y/.2),ln(uvL.x/1.,.05,fw.x)); alb*=(.8+.5*(gr.r))*(1.-.6*c); dwH=-c*.01; dwRough=.8; }
    else { float y=mod(uvL.y,3.); float dado=1.-step(.95,y); vec3 pap=mix(vec3(.55,.52,.42),mix(vec3(.38,.46,.42),vec3(.56,.38,.34),step(.6,seed)),step(.3,seed)); float str=.94+.1*ln(uvL.x/.24,.5,fw.x/.24); vec3 pan=vec3(.27,.14,.065)*(.8+.5*gr.r)*(1.-.35*ln(uvL.x/.6,.025,fw.x/.6))*(1.+.22*(hash12(vec2(floor(uvL.x/.6),seed*17.))-.5)); alb=mix(pap*str,pan,dado); alb=mix(alb,vec3(.6,.55,.42),step(abs(y-.98),.04)); alb=mix(alb,vec3(.7,.67,.6),step(2.7,y)); alb*=.8+.35*n1.r; dwRough=.62; } }
  else if(id==9){ float c=max(ln(uvL.x/2.4,.006,fw.x/2.4),ln(uvL.y/1.8,.008,fw.y/1.8)); alb*=(.74+.3*n1.r+.18*n2.g)*(1.-.35*c); alb=mix(alb,vec3(dot(alb,vec3(.33)))*vec3(1.04,1.,.93),.35*smoothstep(.4,.8,n1.a)); dwRough=.62+.25*n2.r; } // deck covering in broad sheets, worn where people walk
  else if(id==10){ float p=aux==2.?1.6:1.4; vec2 g=uvL/p; float c=max(ln(g.x+.5*mod(floor(g.y),2.),.02,fw.x/p),ln(g.y,.02,fw.y/p)); float near=1.-smoothstep(.012,.04,f); float rv=rivet(vec2(uvL.x/.13,fract(g.y)*p/.1),.32)*step(fract(g.y)*p,.1); dwH=rv*.012*near-c*.004; alb*=(.7+.6*n1.r)*(1.-.35*c); alb=mix(alb,RUST*.8,clamp((n1.a*.5+st.b*.35-.3)*(.4+weath),0.,.7)); dwRough=.6+.2*n2.r; dwMetal=aux==2.?.25:.0; if(aux==1.){ float fr2=ln(uvL.x/.75,.09,fw.x/.75); alb*=1.-.3*fr2; dwH+=fr2*.05*near; } }
    else if(id==12){ // corrugated container side
    float x=uvL.x/.28,t=fract(x); float k=1.-smoothstep(.05,.14,fw.x); float tr=smoothstep(.0,.16,t)-smoothstep(.5,.66,t); dwH=tr*.036*k; alb*=1.-.14*k*(1.-tr); alb*=.85+.3*n1.r; float r=clamp(weath*(smoothstep(.7,.98,st.b)*.4+n1.a*.35*smoothstep(.55,.8,n2.r)),0.,.8); alb=mix(alb,RUST,r); dwRough=.5+.3*r;
    #if defined(DW_DAMAGE) && !defined(DW_CALM)
    if(vInfo.w>59.){ float ly=mod(vLocal.y-14.15,2.6), op=max(1.-smoothstep(.45,.97,dwRaw),smoothstep(.25,.8,vDentM)*.8); float e=min(min(ly-.12,2.40-ly),abs(fract(vLocal.x*.5+seed*7.)-.5)*4.+.25), g=op*(.02+.16*smoothstep(.35,.7,n1.r)); float o=(1.-smoothstep(g*.6,g,e))*(1.-smoothstep(.4,.7,abs(Nw.y))); alb=mix(alb,vec3(.012),o*step(.02,op)); dwSpec*=1.-o; float cr=smoothstep(.2,.7,vDentM); alb=mix(alb,vec3(.17,.12,.09),cr*smoothstep(.55,.7,n2.r*.7+n1.a*.3)*.7); } // a crushed box opens along its top and bottom rails
    #endif
    }
  else if(id==14){ if(textureGrad(uName,vST,s1,s2).r<.5) discard; dwRough=.4; }
  else if(id==15){ float on=vLit*uPower; dwEmis=vCol.rgb*on*(aux/255.)*mix(.5,7.,uNight); dwRough=.2; }
  else if(id==17){ // non-skid paint on steel: sheets, scuffs along the walk ways, touched-up patches, oil
    float grit=1.-smoothstep(.004,.02,f), c=max(ln(uvL.x/7.2+.13,.0035,fw.x/7.2),ln(uvL.y/2.4+.21,.009,fw.y/2.4)); vec4 lo=texture(uNoise,uvL*.012+.31); alb*=.76+.30*n1.r+.18*lo.r; vec2 pc=floor(uvL/vec2(3.6,2.4)+.35); float hp=hash12(pc+5.); vec2 pf=abs(fract(uvL/vec2(3.6,2.4)+.35)-.5); alb*=1.+(step(.86,hp)*step(pf.x,.34)*step(pf.y,.36))*(hp-.90)*1.8; // touched up
    float wear=smoothstep(.56,.86,gr.r*.45+lo.a*.35+n2.r*.25); alb=mix(alb,vec3(dot(alb,vec3(.34)))*1.35+.012,wear*.45); float w=smoothstep(.55,.9,n1.a*.6+n2.r*.5); alb=mix(alb,RUST*1.1,w*weath*.6); alb=mix(alb,RUST*.9,c*(.25+.6*weath)*smoothstep(.35,.7,n1.a)); alb*=1.-.28*c;
    float oil=smoothstep(.70,.82,lo.g*.62+n1.g*.42); alb*=1.-.42*oil; dwH=(n2.g-.5)*.0022*grit+c*.003*grit; dwRough=mix(.80-.12*wear,.42,oil*.8); }
  else if(id==18){ alb*=.97+.05*n1.r; dwRough=.13+.08*n2.r+.1*n1.a; }
  else if(id==19){ float w=(sin(uvL.x*900.)+sin(uvL.y*900.))*.0002*(1.-smoothstep(.001,.003,f)); dwH=w+(n2.r-.5)*.012; alb*=.85+.3*n1.r; dwRough=.88; }
  else if(id==20){ alb*=.55+.9*n2.g*(1.-smoothstep(.1,.6,f))+.45*smoothstep(.1,.6,f)+(n1.r-.5)*.6; dwH=(n2.g-.5)*.05*(1.-smoothstep(.02,.15,f))+(n2.r-.5)*.12; dwRough=.95; }
  else if(id==21){ if(aux<.5){ float y=uvL.y*9.; float k=fract(y); alb*=.25+.75*smoothstep(0.,.6,k); dwH=k*.03; } else { vec2 q=abs(uvL); float fr=max(smoothstep(.84,.87,q.x),smoothstep(.93,.945,q.y)); float pn=step(q.x,.62)*step(abs(q.y-.45),.34); alb*=mix(1.,.55,fr)*mix(1.,.86,pn); dwH=fr*.02+pn*-.012; if(length((uvL-vec2(.66,0.))*vec2(1.,2.2))<.09){ alb=vec3(.6,.42,.16); dwMetal=.8; } dwRough=.45; } }
  else if(id==23){ // torn plate petals and bent stubs; uv.y 0 at the root .. 1 at the tip, seed: 0 plate 1 inner face 2 rod
    float tip=uvL.y,side=vInfo.y; dwTip(uvL,side,aux);
    vec4 t2=texture(uNoise,vec2(uvL.x*.31,tip*.45+aux*.1)); vec3 bare=mix(vec3(.52,.51,.49),vec3(.20,.16,.13),smoothstep(.35,.75,t2.r)); float pt=smoothstep(.35,.8,tip+(t2.r-.5)*.9); if(side>.5&&side<1.5) alb=mix(vec3(.33,.27,.21),alb,.15)*(.75+.5*t2.r); if(side>2.5){ pt=0.; alb*=.55+.7*t2.r; } else if(side>1.5){ pt=.35; alb*=.7+.6*t2.r; } if(uCell<.3&&side<1.5){ float fb=texture(uNoise,vec2(uvL.x*5.,tip*.35)).r; bare=mix(vec3(.60,.53,.38),vec3(.72,.68,.58),fb)*(.7+.5*t2.g); pt=max(pt,side*.9); } // a glass-fibre boat tears into pale laminate, not steel
    bool lining=aux==56.||aux==21.; if(lining&&side<1.5){ float fb=texture(uNoise,vec2(uvL.x*3.1,tip*.3)).r; bare=mix(vec3(.10,.075,.052),vec3(.34,.25,.16),fb*fb*1.4); alb*=.7; }
    alb=mix(alb,bare,pt); dwMetal=uCell<.3||lining&&side<1.5?0.:.55*pt; dwRough=uCell<.3||lining?.85:.34+.35*t2.g; dwH=(t2.r-.5)*.012; alb*=.8+.35*n1.r; }
  else { alb*=.88+.24*n1.r; dwRough=.48+.2*n2.r; dwH=(n2.r-.5)*.002; if(aux>80.&&aux<100.&&id==0){ float c=ln(uvL.y/.19,.07,fw.y/.19); alb*=1.-.3*c; dwH-=c*.012*(1.-smoothstep(.02,.1,f)); } float r=weath*.35*smoothstep(.6,.95,st.b*.6+n1.a*.45); alb=mix(alb,RUST,r*step(.05,vCol.r)); if(id==0) dwMetal=0.; }
  bool outer=vRoom.z>500.,ins=vRoom.z>-90.&&(outer?back:vCol.a<.6); float ceilY=outer?vRoom.z-1000.:vRoom.z;
  if(ins&&id==10&&aux==1.) dwSteel(alb,mix(vec3(dot(vCol.rgb,vec3(.33)))*vec3(.95,1.02,.97),vCol.rgb,.25)*1.85,uvL,fw,f,.75,seed,n1,n2,st); // bulkheads
  if(ins&&id==0&&aux==61.){ float dirt=smoothstep(.42,.75,n1.a*.6+n2.r*.4); alb=mix(alb,vec3(dot(alb,vec3(.33)))*vec3(1.05,1.,.92),.22+.25*dirt); alb*=1.-.42*dirt; float ch=smoothstep(.62,.70,n2.g*.6+n1.g*.4); alb=mix(alb,mix(vec3(.23,.21,.19),RUST*.8,n2.r),ch*.8); alb*=mix(1.,.62,smoothstep(.1,-.8,Nw.y)); dwRough=mix(.42,.75,dirt); dwH-=ch*.0012*(1.-smoothstep(.01,.06,f)); } // painted steel in a machinery space: chipped, greasy, dark underneath
  else if(ins&&id==0&&vCol.r>vCol.b*1.7&&vCol.r<.5){ float pn=max(ln(uvL.y/.95+.05,.018,fw.y/.95),ln(uvL.x/.48+.5,.016,fw.x/.48)); alb*=(.62+.85*gr.r)*(1.-.35*pn); alb*=1.+(hash12(floor(uvL/vec2(.48,.95)+vec2(.5,.05))+seed*31.)-.5)*vec3(.34,.30,.24); dwH=-pn*.008*(1.-smoothstep(.01,.06,f)); dwRough=.38+.2*gr.g; } // joinery
  if(ins&&id==19){ alb*=.84+.32*mix(n1.a,n2.b,.4); alb*=.8+.35*ln(uvL.x/.31,.5,fw.x/.31)*step(.5,fract(seed*7.)); }
  if(back&&ins&&id==9&&vInfo.z<.5){ // panelled ceiling with lamp fixtures on the lattice
    float c=max(ln(uvL.x/1.4,.012,fw.x/1.4),ln(uvL.y/.9,.018,fw.y/.9)); alb=vec3(.62,.60,.54)*(.86+.2*n1.r)*(1.-.45*c); alb=mix(alb,RUST*1.6,.35*smoothstep(.72,.95,n1.a*.6+st.b*.4)); dwRough=.6; vec2 lp=(fract(vLocal.xz/LAMP)-.5)*LAMP; float ld=length(lp); float lamp=smoothstep(.17,.15,ld),rim=smoothstep(.215,.2,ld)-lamp; alb=mix(alb,vec3(.5,.36,.14),rim); dwEmis=vec3(1.,.78,.5)*lamp*vLit*uPower*3.+alb*vec3(1.,.74,.46)*vLit*uPower*(.10+.5*exp(-ld*ld*1.6))*.55; dwAO=.4; }
  else if(back&&(id==1||id==2||id==9||id==17)&&uCell>=.3){ // inside of steel plating: paint, weld seams, rivets, frames that stand out, rust runs
    dwSteel(alb,vec3(.44,.49,.46),uvL,fw,f,id==1||id==2?.8:.85,seed,n1,n2,st); }
  else if(back&&(shell||id==3||id==9||id==17)){ // inside of planking: frames, deck beams
    float bm=id==1||id==2?ln(uvL.x/.8,.06,fw.x/.8):max(ln(uvL.x/.85,.07,fw.x/.85),ln(uvL.y/3.2,.025,fw.y/3.2)); alb=(id==1?vec3(.36,.30,.24):vec3(.52,.50,.45))*(.7+.45*n1.r); alb=mix(alb,RUST,.45*smoothstep(.55,.9,st.b*.6+n1.a*.4)); alb*=(1.-.30*bm)*(1.+.10*(hash12(vec2(floor(uvL.x/(id==1||id==2?.8:.85)),7.+seed))-.5)); dwH=bm*.05*(1.-smoothstep(.05,.3,f)); dwRough=.7; dwAO=min(dwAO,.46); dwMetal=0.; dwEmis=vec3(0.); }
  float wet=ins?1.-smoothstep(-.05,.35,vWorldP.y-vRoom.w+(n1.r-.5)*.3):1.-smoothstep(.1,1.5,vWorldP.y+(n1.r-.5)*1.4); /* rooms: up to their own high-water mark */ if(id!=4&&id!=5&&id!=15){ alb*=mix(1.,.52,wet); dwRough=mix(dwRough,.12,wet*.85); dwH*=1.-.4*wet; }
  if(dwSf.g>.004&&id!=24){ float ch=dwSf.g+(n1.r-.5)*.30+(n2.r-.5)*.16+(st.b-.5)*.18*step(abs(Nw.y),.6); ch*=smoothstep(.0,.08,dwSf.g); // fire: yellowed paint, blisters, soot, then grey ash over bare steel
    alb=mix(alb,alb*vec3(.72,.52,.30),smoothstep(.05,.3,ch)); float bl=smoothstep(.2,.5,ch)*(1.-smoothstep(.6,.9,ch)); dwH+=bl*smoothstep(.5,.75,n2.r)*.02*(1.-smoothstep(.02,.1,f)); float soot=smoothstep(.22,.62,ch); alb=mix(alb,(ins||back?vec3(.050,.045,.041):vec3(.024,.022,.0205))*(.6+1.1*n2.g*n1.g+.5*st.g),soot*(back?.8:.92)); dwSpec*=1.-soot*.8; dwRough=mix(dwRough,.95,soot); dwMetal*=1.-soot; float ash=smoothstep(.82,1.05,ch)*smoothstep(.42,.62,n2.r*.6+n1.a*.45); alb=mix(alb,mix(vec3(.13,.125,.12),vec3(.10,.055,.035),smoothstep(.35,.65,n1.r))*(.42+.58*max(Nw.y,0.))*(.6+.8*n2.r),ash*.8); }
  if(dwSf.b>.004&&id!=24){ float c=dwSf.b+(n1.r-.5)*.25; float a=smoothstep(.04,.3,c); vec3 salt=mix(vec3(.10,.34,.24),vec3(.46,.40,.10),smoothstep(.35,.65,n1.a*.5+n2.r*.5)); salt=mix(salt,vec3(.62,.62,.55),smoothstep(.62,.8,n2.g*.5+n1.g*.4)); // acid: bubbled streaks, etched steel, coloured salts, lace
    float run=smoothstep(.35,.75,st.b+a*.25); alb=mix(alb,mix(alb*.6,salt,.7),a*run*.8); float et=smoothstep(.28,.62,c); float pit=smoothstep(.45,.7,n2.r*.55+n2.g*.45); alb=mix(alb,mix(vec3(.17,.165,.16),vec3(.05,.045,.04),pit),et*.85); alb=mix(alb,salt,et*smoothstep(.55,.8,n1.a*.45+n1.g*.5)*.75); dwH-=pit*et*.03*(1.-smoothstep(.02,.15,f)); dwH+=a*(1.-et)*smoothstep(.55,.75,n2.r)*.012*(1.-smoothstep(.02,.1,f)); dwRough=mix(dwRough,.35+.5*pit,et); dwMetal=mix(dwMetal,.55*(1.-pit),et); if(id==4||id==5) dwEmis*=1.-a*.7; }
  float dwSo=clamp(-vFrost*1.5+dwSf.g*2.+dwSf.r*2.,0.,1.); // blackened by fire or a blast; without it a tear shows primer and clean steel
  #ifndef DW_CALM
  if(dwRaw<.99&&id!=23&&id!=24){ float g=smoothstep(.02,.5,1.-dwRaw+(n1.r-.5)*.34+(n2.r-.5)*.16)*smoothstep(1.,.93,dwRaw); alb=mix(alb,vec3(.062,.056,.051)*(.55+.9*n2.r),g*.76*dwSo); if(!ins&&dwSo<.98&&uCell>=.3){ float k=g*(1.-dwSo), s1=mix(texture(uNoise,uvL*vec2(.11,2.3)+seed).r*.10+texture(uNoise,uvL*vec2(.17,.13)+seed).r*.38+n2.g*.32+texture(uNoise,uvL*1.7+seed).r*.20,n1.g*.6+n2.g*.4,dwSt*.9); float pr=smoothstep(.45,.49,s1+k*.20-.15)*smoothstep(.12,.5,k), bs=smoothstep(.51,.55,s1+k*.22-.15)*smoothstep(.25,.65,k); alb=mix(alb,vec3(.135,.068,.05)*(.6+.8*n2.r),pr*.8); alb=mix(alb,vec3(.27,.265,.255)*(.55+.8*n2.g),bs*.9); dwMetal=mix(dwMetal,.55,bs); dwRough=mix(dwRough,.42,bs); } dwRough=mix(dwRough,.9,g*dwSo); dwEmis*=1.-g; }
  if(ins&&uHurt>.5&&vRoom.y>.3&&id!=24){ float g=smoothstep(.24,.58,vRoom.y)*smoothstep(.24,.56,n1.r*.45+n1.a*.25+st.g*.3+.10*Nw.y); g*=.30+.70*dwSo; alb*=1.-.34*(.4+.6*dwSo)*smoothstep(.24,.5,vRoom.y); alb=mix(alb,alb*.28+vec3(.022,.019,.016),g*.85); dwRough=mix(dwRough,.9,g*.7); } // a room torn open is full of smoke stains and dust // smoke and scorch on everything that stood near the blast
  #endif
  #if defined(DW_DAMAGE) && !defined(DW_CALM)
  if(ins&&uHurt>.5){ float du=clamp((.2+.45*smoothstep(.40,.60,n1.r))*smoothstep(.24,.5,vRoom.y)+smoothstep(.02,.5,vDentM+burn*.6)*(.3+.7*n1.r),0.,.85); alb=mix(alb,mix(vec3(dot(alb,vec3(.3,.6,.1))),vec3(.21,.185,.16),.6)*(.55+.8*n2.r),du); } // carpets and wallpaper of a torn room lie under dust, plaster and torn lagging
  #endif
  if(burn>0.||vDentM>.02){ float dm=clamp(vDentM*1.4,0.,1.);
    if(shell||id==17||id==23||id==10||(id==0&&dm>.2)){ vec2 fp=uvL/vec2(.82,2.45),sp=sin(3.14159*fp); float dish=smoothstep(0.,1.,sqrt(abs(sp.x))*pow(abs(sp.y),.35)); float am=smoothstep(.05,.75,vDentM)*(.45+1.1*n1.r); dwH-=dish*.055*am*(1.-smoothstep(.12,.5,f)); // plate dished in between its frames
      float cw=(texture(uNoise,uvL*.031+seed*1.7).r-.5)+(n1.r-.5)*.22; float cr=(1.-smoothstep(0.,.012+f*.25,abs(cw)))*smoothstep(.30,.8,vDentM)*(1.-smoothstep(.05,.4,f)); dwH-=smoothstep(.09,0.,abs(cw))*.05*smoothstep(.30,.8,vDentM)*(1.-smoothstep(.12,.5,f)); // sharp folds
      float gg=texture(uNoise,vec2(uvL.x*.021+seed,uvL.y*.47+uvL.x*.03)).r*.6+mix(texture(uNoise,vec2(uvL.x*.11,uvL.y*2.7+uvL.x*.2)).g,n2.g,.6)*.4; float gouge=smoothstep(.53,.60,gg)*smoothstep(.36,.52,n1.a*.3+n1.r*.7)*smoothstep(.25,.8,vDentM); float fr=(1.-smoothstep(.0,.10,abs(sp.x)))*smoothstep(.45,.62,n2.r)*smoothstep(.35,.9,vDentM); float sc=clamp(max(max(cr*.8*smoothstep(.56,.70,n2.r*.7+n1.a*.3),gouge),fr*.8),0.,1.); // paint gone along folds, frames and gouges
      vec3 bare=mix(vec3(.23,.215,.20),vec3(.12,.085,.065),n2.g); float pr=smoothstep(.02,.2,sc)*(1.-smoothstep(.3,.6,sc)); alb*=1.-.22*smoothstep(.15,.8,vDentM)*n1.a; alb=mix(alb,vec3(.22,.075,.045),pr*.7); float bm=smoothstep(.35,.6,sc); if(uCell<.3) bare=mix(vec3(.62,.58,.48),alb,.35); alb=mix(alb,bare,bm*.92); dwMetal=mix(dwMetal,uCell<.3?0.:.45,bm); dwRough=mix(dwRough,.36+.3*n2.r,bm); }
    float soot=smoothstep(0.,.6,burn); soot*=(ins?.35:.5)*(.10+.90*dwSo); vec3 metal=mix(vec3(.34,.33,.32),vec3(.13,.09,.065),smoothstep(.3,.7,n2.r)); if(uCell<.3) metal=vec3(.58,.51,.37)*(.7+.5*n2.g); alb=mix(alb,vec3(.028,.026,.024),soot*smoothstep(.2,.6,n1.r+burn*.4)); float rim=smoothstep(.84,1.,burn+(n2.r-.5)*.34+(n2.g-.5)*.2)*(.45+.55*smoothstep(.4,.6,n1.g)); alb=mix(alb,metal,rim*.85); dwMetal=mix(dwMetal,uCell<.3?0.:.5,rim); dwRough=mix(dwRough,mix(.9,.36,rim),max(soot,rim)); dwEmis*=1.-soot; dwSky*=1.-soot; dwFlat=max(dm*.22,smoothstep(.34,.85,vDentM)*.4); // facets instead of one smooth sheet
    float hv=smoothstep(.34,.95,vDentM*(.50+.62*texture(uNoise,uvL*.043+seed).r+.42*n1.r)); if(hv>0.&&(shell||id==17)){ vec2 fr=uvL/vec2(.82,2.45); float rib=smoothstep(.09,.0,abs(fract(fr.x)-.5)-.0)*(1.-smoothstep(.1,.5,f)); // frames print through, seams open, paint springs off
      float rg=1.-abs(texture(uNoise,uvL*.055+seed).r*2.-1.); float cs=smoothstep(.90,.985,rg+(n2.r-.5)*.08)*(1.-smoothstep(.1,.6,f)); float fq=n1.a*.30+n2.r*.42+rg*.33, fl=smoothstep(.55,.60,fq)*hv, ed=fl*(1.-smoothstep(.60,.68,fq)); if(uCell>=.3){ float sm2=hv*dwSo*smoothstep(.22,.62,n1.r*.55+n2.g*.3+hv*.25); alb=mix(alb,vec3(.021,.019,.0175)*(.7+.8*n2.r),sm2*.82); dwSpec*=1.-sm2*.7; } /* blackened by the blast, */ alb=mix(alb,mix(vec3(.105,.075,.058),vec3(.085,.036,.020),n2.g),clamp(fl*.8+cs*hv+rib*hv*.22,0.,1.)); alb=mix(alb,vec3(.15,.14,.13),ed*.45); /* paint sprung off in flakes with a sharp rim: primer and rust below, not bright steel */ dwMetal=mix(dwMetal,uCell<.3?0.:.25,max(fl*.5,cs*hv)); dwRough=mix(dwRough,.74,max(fl,cs)*hv); dwH+=rib*.05*hv-cs*.05*hv; float sm=(1.-smoothstep(.0,.02+.05*n1.r*hv,abs(fract(fr.y+.5)-.5)*2.45))*smoothstep(.35,.65,n1.r*.6+n2.r*.4)*smoothstep(.55,.85,vDentM)*(1.-smoothstep(.05,.3,f)); alb*=1.-.92*sm; dwMetal*=1.-sm; dwSpec*=1.-sm; } }
  if(vFrost>.01){ float fz=smoothstep(.0,.5,vFrost*1.3+(n1.r-.5)*.5+(n2.g-.5)*.35+.25*Nw.y*vFrost); alb=mix(alb,vec3(.80,.87,.92)*(.85+.25*n2.r),fz*.92); dwRough=mix(dwRough,mix(.62,.2,step(.6,n1.a)),fz); dwMetal*=1.-fz; dwH+=fz*(n2.r*.02+n1.r*.03)*(1.-smoothstep(.02,.2,f)); }
  #ifndef DW_CALM
  if(uHurt>.5&&id!=4&&id!=5&&id!=15&&id!=24&&(ins?vRoom.y>.3:back||id==23||dwRaw<.99)){ float o=ins?smoothstep(.3,.7,vRoom.y):back||id==23?1.:smoothstep(.0,.6,1.-dwRaw); vec3 b=uSunColor*max(uSunDir.y,0.)*(.085-.035*Nw.y)+uSkyAmbient*(.17+.08*Nw.y); dwEmis+=(alb*.9+.012)*b*o*exp(min(vWorldP.y,0.)*.09)*(1.-dwMetal*.4); } // light thrown back by the sea, the decks and the plating around an open wreck: no black holes
  #endif
  if((vCol.a<.6||ins)&&id!=15&&id!=24){ if(ins){ dwAO=0.; if(outer) dwSun=smoothstep(-.02,.05,dot(Nw,uSunDir)); dwEmis+=alb*uSkyAmbient*vec3(1.08,1.,.88)*vRoom.y*(.40+.10*Nw.y+.10*abs(Nw.z))*(1.-dwMetal*.4); } // a room: sky light through its openings instead of the open-air environment
    if(uPower>0.&&vLit>0.){ vec3 nl=dwSafe(cross(dFdx(vLocal),dFdy(vLocal)),vec3(0.,1.,0.)); if(dot(cross(P1,P2),cameraPosition-vWorldP)<0.) nl=-nl; float up=ins?ceilY:floor(vLocal.y/3.+.02)*3.+2.8; dwEmis+=alb*dwLamps(vLocal,nl,max(up,vLocal.y+.05))*vLit*uPower*mix(.75,.34,uNight); } }
  if(dwSf.r>.2&&id!=24){ float T=20.+1480.*dwSf.r; T+=(n2.r-.5)*170.+(n1.r-.5)*190.; float crust=smoothstep(.52,.72,n2.r*.5+n2.g*.25+n1.a*.3)*smoothstep(620.,900.,T)*(1.-smoothstep(1250.,1420.,T)); T-=crust*260.; vec3 g=dwGlow(T); float k=smoothstep(420.,900.,T); alb=mix(alb,vec3(.05,.035,.03),k*.85); dwMetal*=1.-k*.7; dwRough=mix(dwRough,.55,k); float mel=smoothstep(1050.,1350.,T); dwRough=mix(dwRough,.18,mel); dwH=mix(dwH,(n1.r-.5)*.25,mel); dwEmis=dwEmis*(1.-k)+g; }
}
vec3 dwBump(vec3 pos,vec3 N,float h,float fd){ vec3 sx=dFdx(pos),sy=dFdy(pos); vec3 r1=cross(sy,N),r2=cross(N,sx); float det=dot(sx,r1)*fd; vec2 dh=clamp(vec2(dFdx(h),dFdy(h)),-.05,.05); vec3 g=sign(det)*(dh.x*r1+dh.y*r2); return dwSafe(abs(det)*N-g,N); }
`;

const ICE_SURFACE = /* glsl */`
void dwIce(inout vec3 alb, vec3 N, float burn){
  vec3 V=normalize(cameraPosition-vWorldP); vec3 a=abs(N); a=pow(a,vec3(4.)); a/=a.x+a.y+a.z; vec3 p=vLocal;
  #define TRI(s) (texture(uNoise,p.zy*s)*a.x+texture(uNoise,p.xz*s)*a.y+texture(uNoise,p.xy*s)*a.z)
  vec4 n0=TRI(.011),n1=TRI(.05),n2=TRI(.31),n3=TRI(1.3); float f=length(fwidth(p));
  float snow=smoothstep(.35,.72,N.y+(n1.r-.5)*.7+(n2.r-.5)*.25)*smoothstep(1.,6.,vWorldP.y+n1.r*4.);
  float band=smoothstep(.72,.98,sin(dot(p,vec3(.10,.55,.16))+n0.r*9.)*.5+.5)*smoothstep(.45,.62,n0.g+n0.r*.5); float vein=1.-smoothstep(.0,.035+f*.12,abs(n1.r-.5)); 
  vec3 ice=mix(vec3(.50,.70,.80),vec3(.72,.84,.89),n1.r); ice=mix(ice,vec3(.12,.40,.58),band*.75); ice=mix(ice,vec3(.86,.93,.96),vein*.35);
  float below=1.-smoothstep(-.5,2.2,vWorldP.y+(n1.r-.5)*2.); ice=mix(ice,vec3(.30,.62,.70),below*.65);
  alb=mix(ice,vec3(.90,.925,.95),snow); dwRough=mix(mix(.2,.5,n2.r),.92,snow); dwRough=mix(dwRough,.08,below*.8);
  dwH=(n1.r-.5)*.9*(1.-snow*.5)+(n2.r-.5)*.16+(n3.r-.5)*.02*(1.-smoothstep(.05,.3,f)); dwMetal=0.; dwAO=1.;
  // light that entered elsewhere and leaks out: strongest at thin, back-lit edges and in concave blue shade
  float thin=pow(1.-max(dot(N,V),0.),2.); float bl=pow(max(dot(-V,uSunDir)*.5+.5,0.),3.); float wrap=clamp(dot(N,uSunDir)*.5+.5,0.,1.);
  vec3 sss=vec3(.05,.30,.46)*(.35+.65*wrap)+vec3(.12,.46,.56)*thin*(.4+1.6*bl); dwEmis=(uSunColor*.055*sss+uSkyAmbient*vec3(.02,.11,.17))*(1.-snow*.75)*(1.+band*.6)*step(.02,uSunDir.y+.3);
  dwEmis+=vec3(.02,.12,.18)*uSkyAmbient*burn*.6; alb=mix(alb,vec3(.55,.78,.88),burn*.8);
}
`;

export function makeUniforms(cfg = {}) {
  const spin = [], spinA = new Array(12).fill(0); for (let i = 0; i < 12; i++) spin.push(new THREE.Vector4()); const u = env.u;
  return { uTime: u.uTime, uNight: u.uNight, uSunDir: u.uSunDir, uSunColor: u.uSunColor, uSkyAmbient: u.uSkyAmbient, uResolution: u.uResolution, uNoise: { value: getNoise() }, uName: { value: cfg.name || blank() }, uState: { value: null }, uDent: { value: null }, uSurf: { value: null }, uRooms: { value: null }, uWires: { value: blankF() }, uWireN: { value: 0 }, uSurfOn: { value: 0 }, uBend: { value: Array.from({ length: BEND_N }, () => new THREE.Vector4()) }, uBendR: { value: new THREE.Vector4(0, 1, 0, 0) },
    uGridOrg: { value: new THREE.Vector3() }, uGridInv: { value: new THREE.Vector3(1, 1, 1) }, uDentInv: { value: new THREE.Vector3(1, 1, 1) }, uCell: { value: 1 }, uSpin: { value: spin }, uSpinA: { value: spinA }, uBoxes: { value: new Uint32Array(5) }, uCut: { value: new THREE.Vector4(0, 0, 0, 1) } /* she stands in a hoop: nothing beyond this plane (oddities/split.js) */, uPower: { value: 1 }, uVeil: veil, uHurt: { value: 0 }, uMulti: { value: 0 }, uInnerBias: { value: 0 },
    uPaint: { value: new THREE.Vector4(...(cfg.paint || [-99, 0, 0, .3]).map((v, i) => i === 3 ? Math.min(v, 1.99) + (cfg.riveted ? 0 : 2) + (cfg.tiles ? 4 : 0) : v)) }, uRust: { value: new THREE.Vector4(...(cfg.rust || [-99, 1, 0, 0])) }, uBootCol: { value: new THREE.Color(...(cfg.boot || [.2, .03, .02])) }, uLineCol: { value: new THREE.Color(...(cfg.line || [.6, .4, .1])) } };
}
const veil = { value: 0 }, step01 = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
/** Once per frame: how closed the sky is, by the same rule as sky.js. */
export function setVeil() { veil.value = Math.max(step01(.68, .98, env.cloudCover), step01(.15, .8, env.storm)); }
let blankW; const blankF = () => blankW || (blankW = Object.assign(new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType), { needsUpdate: true }));
let blankTex; const blank = () => blankTex || (blankTex = Object.assign(new THREE.DataTexture(new Uint8Array(4), 1, 1), { needsUpdate: true }));

function patchVertex(s, depth) {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS);
  const pre = /* glsl */`
    vec4 aInfo=floor(aInfoN*255.+.5); vec3 dwP=position, dwN=normal; vLocal=position; vInfo=aInfo; vCol=vec4(aCol.rgb*aCol.rgb,aCol.a); vST=uv; vDentM=0.; vFrost=0.; vLean=clamp(-normal.x*normal.y/max(1.-normal.y*normal.y,.12),-1.5,1.5);
    #ifdef USE_INSTANCING_COLOR
      vCol.rgb*=instanceColor;
    #endif
    vRoom=vec4(1.,1.,-99.,0.); if(aRoom>=0.) { vRoom=texelFetch(uRooms,ivec2(int(aRoom+.5),0),0); if(fract(aRoom)>.1) vRoom.z+=1000.; }
    bool box=aRoom<-999.; if(uWireN>0&&aRoom<-1.5&&!box){ int wi=int(-aRoom-1.5); vec4 wa=texelFetch(uWires,ivec2(0,wi),0); vec3 wb=texelFetch(uWires,ivec2(1,wi),0).xyz-wa.xyz; vInfo.w=99.; if(wa.w>.5) dwP=dwN=vec3(0.); else dwP+=mix(texelFetch(uWires,ivec2(2,wi),0).xyz,texelFetch(uWires,ivec2(3,wi),0).xyz,clamp(dot(dwP-wa.xyz,wb)/max(dot(wb,wb),1e-4),0.,1.)); } // a free wire moves with its two ends, not with the deck below it (lifeWires.js)
    else dwDeform(dwP,dwN,aInfo.x>22.5&&aInfo.x<23.5); vDentM=dwStrain;
    #if defined(DW_DAMAGE) && !defined(DW_CALM)
    if(uHurt>.5&&dwStrain<.6){ vec3 q=position-uGridOrg, t1=normalize(1e-5+cross(normal,abs(normal.y)<.8?vec3(0.,1.,0.):vec3(1.,0.,0.))),t2=cross(normal,t1); float h=0.; for(int k=0;k<4;k++){ vec3 o=(k<2?t1:t2)*((k&1)==0?1.:-1.); h+=min(length(textureLod(uDent,(q+o*uCell*1.7)*uDentInv,0.).xyz)/uCell,1.)*.6+min(length(textureLod(uDent,(q+o*uCell*3.6)*uDentInv,0.).xyz)/uCell,1.)*.4; } vDentM=max(vDentM,min(h*.26,.55)); } // strain fades out over several plates, it does not stop at a mesh line
    #endif
    vFrost=dwFrost; vDef=dwP;
    #ifdef DW_DAMAGE
      if(box){ int bi=int(-aRoom-999.5); vInfo.w=60.; if(((uBoxes[bi>>5]>>uint(bi&31))&1u)!=0u) dwP=dwN=vec3(0.); } // a container that has come off
    #endif
    int mv=int(aInfo.w+.5); if(mv>0){ vec4 sp=uSpin[mv]; if(sp.w>1.5) dwP.y-=uSpinA[mv]; /* a lift platform goes down */ else { vec3 ax=sp.w>.5?vec3(0.,1.,0.):vec3(1.,0.,0.); dwP=dwRot(dwP-sp.xyz,ax,uSpinA[mv])+sp.xyz; dwN=dwRot(dwN,ax,uSpinA[mv]); } }
    #ifdef DW_DAMAGE
      if(uGoneN>0&&aRoom<0.&&aInfo.x<22.5) for(int k=0;k<uGoneN;k++) if(float(gl_VertexID)>=uGone[k*2]&&float(gl_VertexID)<uGone[k*2+1]){ dwP=dwN=vec3(0.); break; } // a launched lifeboat: its triangles collapse. Torn strips and loose crates have vertex numbers of their own
    #endif`;
  if (depth) s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', pre + '\nvWorldP=(modelMatrix*vec4(dwP,1.)).xyz; vec3 transformed=dwP;');
  else {
    s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', pre + '\nvec3 objectNormal=dwN;')
      .replace('#include <begin_vertex>', /* glsl */`vec3 transformed=dwP;
      if(aInfo.x>15.5&&aInfo.x<16.5){ vec4 q=modelViewMatrix*vec4(dwP,1.); float r=aInfo.z*.001; float px=-q.z*2./(projectionMatrix[1][1]*max(uResolution.y,400.)); transformed+=dwN*max(0.,px*.5-r); }`)
      .replace('#include <project_vertex>', /* glsl */`#include <project_vertex>
      if(aCol.a<.6) gl_Position=projectionMatrix*vec4(mvPosition.xyz*(1.+uInnerBias),1.); // linings often share a plane with the plating: the outer skin wins from outside, the lining from inside
      else if(uInnerBias>0.&&dwPull>.01&&abs(normal.y)<.6) gl_Position=projectionMatrix*vec4(mvPosition.xyz*(1.-(aInfo.x<.5?.15:1.)*min(dwPull*2.2,3.*uCell)/max(length(mvPosition.xyz),2.*uCell+1.)),1.); // a dented side keeps its old depth: linings are made of large plates that do not follow a dent and would stick out through it. The hull skin more than painted plate (the inside of a bulwark)
      if((aInfo.x>3.5&&aInfo.x<5.5)||(aInfo.x==14.&&dot(normalMatrix*objectNormal,mvPosition.xyz)<0.)||aInfo.x==21.||aInfo.x==24.) gl_Position.z-=.0012; // painted letters come forward only for an eye in front of them: from the hold they showed through the wall
      { vec4 wp=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          wp=instanceMatrix*wp;
        #endif
        vWorldP=(modelMatrix*wp).xyz; }`);
  }
}
// kind: 'ship' | 'ice' | 'plain' (instanced debris, no damage textures)
const FIT_PARS = /* glsl */`
attribute vec4 aFit; vec3 dwFitP(){ float c=cos(aFit.w),s=sin(aFit.w); return vec3(position.x*c+position.z*s,position.y,position.z*c-position.x*s)+aFit.xyz; } vec3 dwFitN(){ float c=cos(aFit.w),s=sin(aFit.w); return vec3(normal.x*c+normal.z*s,normal.y,normal.z*c-normal.x*s); }
#define position dwFitP()
#define normal dwFitN()
`; // furniture (fitView.js): one model, many places; from here on the shader reads every corner where it stands in the ship
/** The ship's surface for instanced furniture: same picture, own program. */
export function makeFit(shared, body) { const m = makeMaterials(shared, body), k = m.mat, f = k.onBeforeCompile; for (const x of [m.depth, m.pre, m.shade]) x.dispose(); k.onBeforeCompile = s => { f(s); const at = s.vertexShader.indexOf('#include <common>\n') + 18; s.vertexShader = s.vertexShader.slice(0, at) + FIT_PARS + s.vertexShader.slice(at); }; k.customProgramCacheKey = () => 'dwship2-fit'; k.userData.depth = null; return k; }
export function makeMaterials(shared, body, kind = 'ship', calm = false) { // calm: its own program without any damage code, same picture, for stretches of a ship where nothing has happened
  const own = { uBody: { value: body } }, defs = {}; if (kind !== 'plain') defs.DW_DAMAGE = 1; if (kind === 'ice') defs.DW_ICE = 1;
  if (calm) { defs.DW_CALM = 1; own.uHurt = { value: 0 }; own.uSurfOn = { value: 0 }; own.uMulti = { value: 0 }; }
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, defines: { ...defs, STANDARD: '' } });
  mat.onBeforeCompile = s => { Object.assign(s.uniforms, shared, own); patchVertex(s, false);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_DISCARD_PARS + FRAG_PARS + (kind === 'ice' ? ICE_SURFACE : ''))
      .replace('#include <color_fragment>', kind === 'ice' ? 'float dwBurn=dwDamage(); dwEmis=vec3(0.); dwFlat=0.; dwIce(diffuseColor.rgb,normalize((vec4(normalize(vNormal),0.)*viewMatrix).xyz),dwBurn);' : 'float dwBurn=dwDamage(); diffuseColor.rgb=vCol.rgb; dwSurface(diffuseColor.rgb,dwBurn);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(dwRough,.03,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=dwMetal;')
      .replace('#include <normal_fragment_maps>', /* glsl */`if(dwFlat>.0||dwBurn>0.){ vec3 gn=dwSafe(cross(dFdx(vViewPosition),dFdy(vViewPosition)),normal); if(dot(gn,vViewPosition)<0.)gn=-gn; normal=dwSafe(mix(normal,gn,clamp(max(dwFlat,dwBurn*.6)*1.2,0.,.9)),gn); }
        normal=dwBump(-vViewPosition,normal,dwH,faceDirection);`)
      .replace('#include <emissivemap_fragment>', /* glsl */`totalEmissiveRadiance+=dwEmis;
        #ifdef ENVMAP_TYPE_CUBE_UV
          if(dwSky>0.){ vec3 day=textureCubeUV(envMap,envMapRotation*dwSkyDir,.12).rgb*envMapIntensity; float uwd=smoothstep(.3,-.6,vWorldP.y); totalEmissiveRadiance+=dwSky*mix(day,uSkyAmbient*vec3(.03,.22,.26)*exp(min(vWorldP.y,0.)*.06),uwd); }
        #endif`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=dwAO; reflectedLight.indirectSpecular*=dwAO*dwSpec*mix(1.,.3,dwBurn); reflectedLight.directSpecular*=dwSpec*dwSun*mix(1.,smoothstep(.06,.5,roughnessFactor),uVeil); reflectedLight.directDiffuse*=dwSun;'); };
  mat.customProgramCacheKey = () => 'dwship2-' + kind + (calm ? '-calm' : '');
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); depth.defines = { ...defs };
  depth.onBeforeCompile = s => { Object.assign(s.uniforms, shared, own); patchVertex(s, true); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uCut; varying vec3 vWorldP;\n' + FRAG_DISCARD_PARS).replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(dot(uCut.xyz,vWorldP)+uCut.w<0.) discard; dwDamage(); if(vInfo.x>10.5&&vInfo.x<11.5) discard;'); };
  depth.customProgramCacheKey = () => 'dwshipd2-' + kind + (calm ? '-calm' : ''); mat.userData.depth = depth;
  // depth only, drawn first where a hole shows the inside: each pixel is then shaded once instead of once per wall behind the hole. Same vertex path; the same cut-outs. `shade` is the colour pass that goes with it: it writes no depth, because a shader that both discards and writes depth is only depth-tested after shading.
  let pre = null; if (kind === 'ship') { pre = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: 2, defines: { ...defs, STANDARD: '' } }); pre.onBeforeCompile = s => { Object.assign(s.uniforms, shared, own); patchVertex(s, false); s.fragmentShader = 'precision highp sampler3D;\nuniform sampler2D uName; varying vec2 vST;\n' + FRAG_DISCARD_PARS + 'void main(){ int id=int(vInfo.x+.5); if((id==5||(id==24&&vInfo.z>.5))&&length(vST)>1.) discard; if(id==14&&texture(uName,vST).r<.5) discard; if(id==23) dwTip(vST,vInfo.y,vInfo.z); dwDamage(); gl_FragColor=vec4(0.); }'; }; pre.customProgramCacheKey = () => 'dwshippre' + (calm ? '-calm' : ''); }
  let shade = null; if (pre) { shade = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, depthWrite: false, defines: { ...defs, STANDARD: '' } }); shade.onBeforeCompile = mat.onBeforeCompile; shade.customProgramCacheKey = mat.customProgramCacheKey; }
  return { mat, depth, pre, shade, own };
}

// clear glass (windscreens): drawn in the fx pass. Follows dents and bend, cracks and blows out with the glass channel
export function makeGlass(shared, body) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, defines: { DW_DAMAGE: 1 }, uniforms: { ...env.u, ...shared, uBody: { value: body } },
    vertexShader: 'attribute vec4 aInfoN; varying vec3 vLocal; varying vec3 vDef; varying vec3 vWp; varying vec3 vN; flat varying vec4 vInfo;' + DEFORM_GLSL + 'void main(){ vLocal=position; vInfo=aInfoN; vec3 p=position,n=normal; dwDeform(p,n,false); vDef=p; vec4 w=modelMatrix*vec4(p,1.); vWp=w.xyz; vN=mat3(modelMatrix)*n; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: FRAG_DISCARD_PARS + AERIAL_GLSL.replace('uniform vec3 uSunDir; ', 'uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyAmbient; uniform vec3 uCamPos; uniform float uVeil; uniform samplerCube uEnvCube; varying vec3 vWp; varying vec3 vN; uniform vec4 uCut; ') + `void main(){ if(dot(uCut.xyz,vWp)+uCut.w<0.) discard; float burn=dwDamage(); float g=max(dwSf.a,burn); vec3 c0=vLocal*3.1; float big=vnoise3(c0*.8),fine=1.; { vec3 cc=floor(c0*.55),cf=fract(c0*.55); float d1=9.,d2=9.; for(int k=0;k<27;k++){ vec3 o=vec3(k%3,(k/3)%3,k/9)-1.; vec3 h=vec3(hash12(cc.xy+o.xy+cc.z*7.+o.z*7.),hash12(cc.yz+o.yz+cc.x*5.+o.x*5.+9.),hash12(cc.zx+o.zx+cc.y*3.+o.y*3.+17.)); vec3 r=o+h-cf; float d=length(r); if(d<d1){ d2=d1; d1=d; } else d2=min(d2,d); } fine=(d2-d1)*.5; } /* straight-edged shards */ if(g>.55&&big<g*1.1-.1) discard; float ck=smoothstep(.08,.35,g)*(1.-smoothstep(.0,.012+fwidth(c0.x+c0.y+c0.z)*.35,fine));
      vec3 N=normalize(vN),V=normalize(uCamPos-vWp); if(dot(N,V)<0.)N=-N; N=normalize(N+(big-.5)*.25*step(.1,g)); float f=.04+.96*pow(1.-max(dot(N,V),0.),5.); vec3 R=reflect(-V,N); vec3 e=textureLod(uEnvCube,R,1.).rgb; if(dot(e,e)<1e-6)e=uSkyAmbient; vec3 c=e*f+uSunColor*(1.-uVeil)*pow(max(dot(R,uSunDir),0.),900.)*6.; float a=clamp(f+.16,0.,1.); c+=ck*(uSkyAmbient*.35+uSunColor*.05); a=max(a,ck*.8); gl_FragColor=vec4(applyAerial((c+vec3(.01,.02,.025)*uSkyAmbient)/a,uCamPos,vWp),a); }` });
}

/** The same clear glass on a loose airframe: instanced, bent by the same dents as its skin; badly crushed panes are gone. */
export function loosePane(vert, pre) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...env.u }, vertexShader: vert.replace('attribute vec4 aCol; attribute vec4 aInfoN;', '').replace(/(flat )?varying [^;]*;/g, '').replace('float obM=0.;', 'vec3 vOb,vOn; float vDent; varying vec3 vWp; varying vec3 vN; varying float vD; float obM=0.;') + 'void main(){ ' + pre + ' vD=obM; vec4 w=modelMatrix*instanceMatrix*vec4(obP/obS,1.); vWp=w.xyz; vN=mat3(modelMatrix)*mat3(instanceMatrix)*(obN/(obS*obS)); gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: AERIAL_GLSL.replace('uniform vec3 uSunDir; ', 'uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyAmbient; uniform vec3 uCamPos; uniform float uVeil; uniform samplerCube uEnvCube; varying vec3 vWp; varying vec3 vN; varying float vD; ') + `void main(){ if(vD>.6) discard; vec3 N=normalize(vN),V=normalize(uCamPos-vWp); if(dot(N,V)<0.)N=-N; float f=.04+.96*pow(1.-max(dot(N,V),0.),5.); vec3 R=reflect(-V,N); vec3 e=textureLod(uEnvCube,R,1.).rgb; if(dot(e,e)<1e-6)e=uSkyAmbient; vec3 c=e*f+uSunColor*(1.-uVeil)*pow(max(dot(R,uSunDir),0.),900.)*6.; float a=clamp(f+.16,0.,1.); gl_FragColor=vec4(applyAerial((c+vec3(.01,.02,.025)*uSkyAmbient)/a,uCamPos,vWp),a); }` });
}

// name atlas: top half = bow name, bottom half = stern (two lines)
export function nameTexture(bow, stern, font = 'bold 118px Georgia, serif') {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 1024, 256); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = font; if ('letterSpacing' in x) x.letterSpacing = '16px';
  x.fillText(bow, 520, 66, 1000); const l = stern.split('|'); x.font = font.replace(/\d+px/, l.length > 1 ? '66px' : '100px'); l.forEach((t, i) => x.fillText(t, 516, l.length > 1 ? 160 + i * 62 : 192, 1000)); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}
