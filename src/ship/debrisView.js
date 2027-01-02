// Draws every loose thing of the simulation: objects (kinds in sim/props.js), wreckage, and the chains, hooks and aiming ghosts of the object tool.
// One instanced mesh per model and level of detail, one shared material. Dents of an object travel with its instance: `crumple` below is the twin
// of crumple() in sim/props.js, keep both in step. Off-screen and sub-pixel objects are not sent to the GPU.
import { YardBoxes } from './yardBoxes.js';
import * as THREE from 'three';
import { env } from '../core/env.js';
import { Mesher, Coarse, M } from './mesher.js';
import { getNoise, retire, loosePane } from './material.js';
import { lifeboat } from './parts.js';
import { hash1 } from './hull.js';
import { KINDS, eye } from '../sim/props.js';
import { BOX } from './freighter.js';
import { OBJECT_MODELS, LIVERY, S } from './objectModels.js';
import { AIRCRAFT_MODELS } from './deckAircraft.js';

// ---- wreckage of ships, unit boxes
const plate = (seed, metal) => m => { // torn, buckled sheet
  const N = 9, h = (a, b) => hash1(seed * 991 + a * 37 + b * 101); m.set(metal ? S.PAINT : S.WOOD, metal ? [.30, .29, .28] : [.42, .30, .19], { aux: 230 });
  for (const f of [0, 1]) m.grid(N, N, (u, v) => { const jag = (t, k) => .5 - .13 * h(k, Math.round(t * N)) - .05 * h(k + 9, Math.round(t * N * .5)); const x = (u - .5) * 2, z = (v - .5) * 2; return [x * jag(v, u < .5 ? 1 : 2), (Math.sin(x * 2.1 + seed) * .24 + Math.cos(z * 2.7 + seed * 2) * .2 + x * z * .12) * (metal ? 1 : .3) + (f ? .03 : -.03), z * jag(u, v < .5 ? 3 : 4)]; }, (u, v) => [u * 2, v * 2], false, f === 1);
};
const beam = m => { m.set(S.RUST, [.22, .13, .09], { aux: 160 }); m.box(0, .38, 0, 1, .16, .8, .3); m.box(0, -.38, 0, 1, .16, .8, .3); m.box(0, 0, 0, .96, .7, .16, .3); };
const plank = m => { // three boards still nailed together, each broken off in long splinters
  m.set(S.WOOD, [.45, .33, .21]); const box = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) { const z = (i - 1) * .33 + (k - .5) * .155, a = i * 2 + k, l0 = -.5 + .22 * hash1(a + 3), l1 = .5 - .3 * hash1(a + 11), y = (i - 1) * .10, tilt = (i - 1) * .05; // each board has split along the grain into two strips of unlike length
    m.grid(4, 5, (u, v) => { const c = Math.round(u * 4) % 4, e = v < .1 || v > .9, n = e ? .16 : 1, x = v < .1 ? l0 - .07 * hash1(a * 7 + c) : v < .3 ? l0 + .13 : v < .5 ? -.08 : v < .7 ? .1 : v < .9 ? l1 - .15 : l1 + .07 * hash1(a * 5 + c); return [x, y + tilt * x + box[c][0] * .24 * (e ? .3 : 1), z + box[c][1] * .076 * n + (e ? .05 * (hash1(a + c) - .5) : 0)]; }, (u, v) => [u * .4, v], true); }
};
const chunk = m => { m.set(S.PLASTIC, [.62, .80, .88], { seed: 1 }); const h = (a, b, c) => hash1(Math.round(a * 8) * 73 + Math.round(b * 8) * 179 + Math.round(c * 8) * 283); m.grid(12, 8, (u, v) => { const a = -(u % 1) * 6.28318, b = (v - .5) * Math.PI, x = Math.cos(a) * Math.cos(b), y = Math.sin(b), z = Math.sin(a) * Math.cos(b), r = .4 + .13 * h(x, y, z); return [x * r, y * r, z * r]; }, (u, v) => [u * 3, v * 2], true); };
const boat = m => { lifeboat(m, 0, -.85, 0, 8, 2.6, 1.35, false); const map = { [M.WOOD]: S.WOOD, [M.BRASS]: S.BRASS, [M.RUBBER]: S.RUBBER, [M.CLOTH]: S.CLOTH, [M.MACH]: S.IRON, [M.WIRE]: S.CLOTH }; for (let i = 0; i < m.nv; i++) { m.info[i * 4] = map[m.info[i * 4]] ?? S.PAINT; m.info[i * 4 + 2] = 40; m.col[i * 4 + 3] = 255; } };
const U1 = [1, 1, 1], EXTRA = { p0: plate(1, true), p1: plate(5, true), beam, plank, chunk, lifeboat: boat, ...AIRCRAFT_MODELS }, CAP = { p0: 256, p1: 256, beam: 128, plank: 128, chunk: 256, 's-link': 512, 's-dot': 128, 's-hook': 16, container: 256, container40: 256 };
const NAMES = [...new Set([...Object.keys(EXTRA), ...Object.keys(OBJECT_MODELS)])].filter(k => k !== 'blackhole');
const built = new Map(); // geometry data outlives a hard reset
function data(k, lod) { const key = k + lod; let d = built.get(key); if (d) return d; const m = new (lod ? Coarse : Mesher)(8000); (OBJECT_MODELS[k] || EXTRA[k])(m); const n = m.nv; d = { pos: m.pos.slice(0, n * 3), nor: m.nor.slice(0, n * 4), uv: m.uv.slice(0, n * 2), col: m.col.slice(0, n * 4), info: m.info.slice(0, n * 4), idx: n < 65536 ? Uint16Array.from(m.idx[0].subarray(0, m.ni[0])) : m.idx[0].slice(0, m.ni[0]), glass: m.ni[2] ? m.idx[2].slice(0, m.ni[2]) : null }; built.set(key, d); return d; }

/** The full model with the light one behind it in the same buffers: the sun's shadow map draws the second range, far finer than its texels anyway. */
function both(k) { const key = k + 'b'; let d = built.get(key); if (d) return d; const A = data(k, 0), B = data(k, 1), nv = A.pos.length / 3, n = nv + B.pos.length / 3, cat = q => { const o = new A[q].constructor(A[q].length + B[q].length); o.set(A[q]); o.set(B[q], A[q].length); return o; }, idx = new (n < 65536 ? Uint16Array : Uint32Array)(A.idx.length + B.idx.length); idx.set(A.idx); for (let i = 0; i < B.idx.length; i++) idx[A.idx.length + i] = B.idx[i] + nv; d = { pos: cat('pos'), nor: cat('nor'), uv: cat('uv'), col: cat('col'), info: cat('info'), idx, n0: A.idx.length, n1: B.idx.length }; built.set(key, d); return d; }

// ---- material
const VERT = /* glsl */`
attribute vec4 aCol; attribute vec4 aInfoN; attribute vec4 iD0; attribute vec4 iD1; attribute vec4 iD2; attribute vec4 iState; attribute vec4 iSize;
varying vec3 vOb; varying vec3 vOn; varying vec4 vC; varying vec2 vU; varying vec3 vWp; varying float vDent; flat varying vec4 vI; flat varying vec4 vS;
float obM=0.;
void obDent(vec4 E,inout vec3 l){ if(E.w<0.) return; int ax=int(floor(E.w)),a=ax/2; float sg=(ax-a*2)==1?1.:-1.,H=iSize[a]*.5,dep=fract(E.w)*H,r=iSize.w+dep*1.4; vec3 q=l-E.xyz; q[a]=0.; float t=clamp((l[a]*sg-(H-2.2*dep))/(2.2*dep+1e-5),0.,1.),x=clamp(length(q)/r,0.,1.),f=1.-x*x,k=t*f*f*(3.-2.*f); l[a]-=sg*dep*k; obM=max(obM,min(1.,k*dep/(.06*r+.02))); }
vec3 obAll(vec3 p){ obDent(iD0,p); obDent(iD1,p); obDent(iD2,p); return p; }`;
const PRE = /* glsl */`
  vec3 obS=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz)),obP=position*obS,obN=normal; vOb=obP; vOn=normal; vDent=0.;
  if(iD0.w>=0.){ vec3 n=normalize(normal/obS),t=normalize(abs(n.y)<.9?cross(n,vec3(0.,1.,0.)):cross(n,vec3(1.,0.,0.))),b=cross(n,t); float e=iSize.w*.06; vec3 A=obAll(obP); vDent=obM; vec3 B=obAll(obP+t*e),C=obAll(obP+b*e); obN=normalize(cross(B-A,C-A))*obS; obP=A; }`;
const FRAG = /* glsl */`
uniform sampler2D uNoise; uniform float uNight; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyAmbient;
varying vec3 vOb; varying vec3 vOn; varying vec4 vC; varying vec2 vU; varying vec3 vWp; varying float vDent; flat varying vec4 vI; flat varying vec4 vS;
float obR,obMt,obH,obAo,obSp; vec3 obE;
vec4 obTri(vec3 p,vec3 dx,vec3 dy,vec3 w,float k){ p*=k; dx*=k; dy*=k; vec4 c=vec4(0.); if(w.x>.02)c+=w.x*textureGrad(uNoise,p.zy,dx.zy,dy.zy); if(w.y>.02)c+=w.y*textureGrad(uNoise,p.xz,dx.xz,dy.xz); if(w.z>.02)c+=w.z*textureGrad(uNoise,p.xy,dx.xy,dy.xy); return c; }
float obHash(float x){ return fract(sin(x*12.9898)*43758.5453); }
void obSurface(inout vec3 c){
  int id=int(vI.x+.5); float aux=vI.z/255.,sd=vI.y; vec3 w=pow(abs(normalize(vOn)),vec3(6.)); w/=w.x+w.y+w.z; vec3 o=vOb+vS.w*7.3,dx=dFdx(vOb),dy=dFdy(vOb); vec4 a=obTri(o,dx,dy,w,.21),b=obTri(o+3.1,dx,dy,w,1.35); float px=length(dx)+length(dy),fine=1.-smoothstep(.002,.03,px);
  float scr=clamp(vS.z*1.1+vDent*.8,0.,1.); obR=.5; obMt=0.; obH=0.; obE=vec3(0.); obAo=vC.a; obSp=1.;
  if(id==0||id==18||id==17){ // paint: wear shows primer, then rust
    if(id==18){ float q=a.r+.25*(b.a-.5); c=mix(c,vec3(.060,.045,.026),smoothstep(.50,.53,q)); c=mix(c,vec3(.022,.024,.018),smoothstep(.58,.61,a.a*.55+b.r*.45)); }
    if(id==17){ float t=fract((vU.x+vU.y)*2.2),f=fwidth((vU.x+vU.y)*2.2); c=mix(c,vec3(.015),smoothstep(.5-f,.5+f,t)*(1.-smoothstep(1.-f,1.,t))); }
    float wear=aux*.62,m=b.r*.55+a.a*.3+b.g*.25,ch=smoothstep(1.02-wear*.62,1.05-wear*.62,m+.12),ru=smoothstep(.93-wear*.5,1.1-wear*.5,m); c*=mix(1.,.84+.3*a.r,min(1.,aux*2.+.25)); c=mix(c,c*vec3(.60,.42,.30),ru*.75*min(1.,wear*2.)); vec3 bare=mix(vec3(.17,.075,.035),vec3(.30,.13,.05),b.a)*(.6+.8*b.g); c=mix(c,bare,ch);
    obR=mix(mix(.24,.52,min(1.,aux*2.2)),.88,max(ch,ru*.5))+.10*(b.g-.5)*fine; if(id==18) obR=.8; obH=-ch*.0012+(aux>.1?.0004*b.g:0.); c*=mix(1.,.8,aux*b.a);
    if(scr>.02){ vec3 e1=normalize(vec3(.55,.8,.25)),e2=normalize(vec3(-.6,.75,.3)); vec2 q1=vec2(dot(o,e1)*2.3,dot(o,e1.zxy)*.16),q2=vec2(dot(o,e2)*1.7,dot(o,e2.yzx)*.12); float s1=texture(uNoise,q1).b,s2=texture(uNoise,q2).b,g=smoothstep(.62-.35*scr,.85-.3*scr,b.a*.5+a.r*.6); float sc=max(smoothstep(.90,.97,s1),smoothstep(.92,.98,s2))*g*min(1.,scr*1.6)*fine; c=mix(c,vec3(.36,.35,.34),sc*.8); obMt=sc*.7; obH-=sc*.0008; float sm=g*scr*.5; c*=1.-.35*sm; obR=mix(obR,.62,sm); } }
  else if(id==1||id==2||id==20){ obMt=id==2?.55:.9; obR=(id==2?.58:id==20?.30:.42)+.22*(b.r-.5); c*=.78+.45*a.r; float ru=smoothstep(.95-aux*.75,1.12-aux*.75,b.r*.6+a.a*.35+b.g*.2); c=mix(c,vec3(.15,.062,.028)*(.6+.9*b.g),ru); obMt*=1.-ru; obR=mix(obR,.88,ru); obH=id==2?.0018*b.r:.0004*b.g; if(id==20){ float r=length(vOb.xy); c*=.86+.28*texture(uNoise,vec2(r*3.7,.37)).g; c=mix(c,c*vec3(.75,.68,.6),smoothstep(.5,.9,a.a)); } }
  else if(id==3){ c*=mix(vec3(.55,.50,.50),vec3(1.65,1.35,1.1),b.r*.6+a.a*.5)*(.7+.6*b.g); obR=.88; obMt=.1; obH=.0016*b.r; }
  else if(id==4||id==19){ vec2 g=sd==60.||id==19?vU.xy:vU.yx; g+=sd*.137; float s1=texture(uNoise,vec2(g.x*1.6,g.y*.9)).b,s2=texture(uNoise,vec2(g.x*5.,g.y*1.3)+.37).b; c*=.62+.45*s1+.35*s2*fine; c=mix(c,c*vec3(.62,.60,.60),smoothstep(.45,.9,a.a)); obR=.78+.12*s1; obH=.0011*s1+.0007*s2; if(id==19){ float k=smoothstep(.30,.18,texture(uNoise,vec2(vU.x*2.6,vU.y*.16)).b); c*=1.-.65*k; obH-=.003*k; } c=mix(c,c*1.7+.03,scr*smoothstep(.5,.7,b.r)*.6); }
  else if(id==5){ obR=.07+.05*b.g*fine+.35*scr*b.a; if(aux>.6){ float q=sin(vOb.x*61.+a.r*19.+vOb.y*37.)*.5+.5; c=mix(c,vec3(.02,.05,.24),q*q); c+=.05*smoothstep(.72,.9,b.r); } }
  else if(id==6){ c*=.70+.42*a.r+.22*b.g; float pit=smoothstep(.36,.24,b.r); c*=1.-.5*pit; c=mix(c,c*vec3(.55,.52,.46),smoothstep(.55,1.,a.a)*.7); obR=.9; obH=.0022*b.r-.004*pit; }
  else if(id==7){ vec4 d=obTri(o,dx,dy,w,.07); float st=texture(uNoise,vec2(vOb.y*.35+a.r*.35,.13)).r; c*=.45+.75*a.r+.5*(b.r-.4)+.5*(st-.4); c=mix(c,vec3(.30,.27,.22),smoothstep(.55,.8,d.a)*.4); float up=normalize(vOn).y; c=mix(c,vec3(.055,.068,.022)*(.6+.8*b.g),smoothstep(.45,.85,up*.7+d.r*.5)*smoothstep(.35,.7,b.a+a.r*.3)*.8); obR=.92; obH=.05*a.r+.014*b.r+.004*b.g; }
  else if(id==8){ float v=abs(a.r-.5+.18*(b.r-.5)); c*=1.-.42*(1.-smoothstep(.0,.035,v))-.10*(1.-smoothstep(.0,.12,abs(a.a-.4))); c*=.9+.14*b.g; float gr=smoothstep(.45,.95,a.a+.35*(1.-vC.a)-.25*normalize(vOn).y); c=mix(c,c*vec3(.52,.50,.42),gr*.7); obR=.42+.3*gr; obH=.0008*b.g; }
  else if(id==9){ obR=.07; c*=.97+.05*a.r; }
  else if(id==10){ obR=.86; c*=.75+.5*b.g; if(aux>0.&&aux<.0055){ float y=abs(vU.y),k=fract(vU.x*9.+sign(vU.y)*.25+y*1.5),e=1.-smoothstep(.004,.02,px),gr=min(1.,smoothstep(.40,.45,k)*(1.-smoothstep(.55,.60,k))+(1.-smoothstep(.006,.012,abs(y-.035)))); obH=-.007*gr*e; c*=1.-.55*gr*e; } c=mix(c,vec3(.10,.085,.065),.30*smoothstep(.4,.8,a.a)); }
  else if(id==11||id==22){ obR=.04+.03*a.a; c*=.8; obSp=1.4; if(scr>.35){ float k=abs(b.r-.5),k2=abs(a.r-.5),f=fwidth(b.r)*1.2+.002,f2=fwidth(a.r)*1.2+.0008; float cr=max(1.-smoothstep(0.,f,k),1.-smoothstep(0.,f2,k2))*smoothstep(.35,.7,scr); c+=.22*cr; obR+=.4*cr; obH+=.004*step(.5,b.r)*scr; } if(id==22&&uNight>.01){ float on=step(.35,obHash(sd+vS.w*91.))*(1.-vS.x)*(1.-step(.5,vS.y)); obE=vec3(1.,.72,.40)*.9*uNight*on*(.55+.6*a.r); } }
  else if(id==12){ obMt=1.; obR=.12+.18*b.a*fine+.4*scr*b.r; }
  else if(id==13){ obR=.30+.10*a.a; c*=.94+.10*a.r; if(sd==1.) { obR=.12; } obH=.0004*b.r; c=mix(c,c*vec3(.75,.72,.66),smoothstep(.6,1.,a.a)*.35); }
  else if(id==14){ obR=.10; float on=(1.-vS.x)*(1.-step(.5,vS.y)); obE=c*(sd==7.?6.:aux*7.*uNight*on); c*=.75; obH=.0012*sin(vOb.z*180.)*fine; }
  else if(id==15){ obMt=1.; obR=.26+.3*b.a; c*=.75+.4*a.r; }
  else if(id==16){ obR=.95; c*=.8+.35*b.g; obH=.0012*sin(vU.x*900.)*sin(vU.y*900.)*(1.-smoothstep(.0005,.002,px)); }
  else { obR=.9; obSp=.2; }
  if(vDent>.01) obH+=vDent*(.10*abs(a.r-.5)+.035*abs(b.r-.5)); if(vS.x>0.){ float s0=min(vS.x,1.),m=a.a*.55+b.r*.45,k=smoothstep(.68-s0*.62,.94-s0*.52,m),as=smoothstep(.50,.72,b.a*.6+a.r*.4)*k; /* soot lies in patches: paint shows through it, brown at its edge, with pale ash; never one flat black */ c=mix(c,c*vec3(.62,.46,.34),smoothstep(0.,.5,k)*(1.-k)*.9); c=mix(c,c*.34+vec3(.072,.067,.062)*(.5+1.*b.g),k*.92); c=mix(c,vec3(.17,.16,.15)*(.7+.6*b.g),as*.55); obR=mix(obR,.9-.2*b.r,k); obMt*=1.-.8*k; }
  if(vS.y>0.){ c*=mix(1.,.72,vS.y*(1.-obMt)*step(.3,obR)); obR=mix(obR,min(obR,.16+.25*b.a),vS.y*.85); }
}
vec3 obBump(vec3 p,vec3 n,float h,float fd){ vec3 sx=dFdx(p),sy=dFdy(p),r1=cross(sy,n),r2=cross(n,sx); float d=dot(sx,r1)*fd; vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(d)*n-g); }`;
function materials() {
  const own = { uNoise: { value: getNoise() }, uNight: env.u.uNight, uSunDir: env.u.uSunDir, uSunColor: env.u.uSunColor, uSkyAmbient: env.u.uSkyAmbient }, vert = (s, main) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT); const set = 'vC=vec4(aCol.rgb*aCol.rgb,aCol.a); vI=floor(aInfoN*255.+.5); vS=iState; vU=uv;';
    if (main) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', PRE + set + '\n vec3 objectNormal=obN; \n#ifdef USE_INSTANCING_COLOR\n if(vI.x<.5&&aCol.r>.9&&aCol.r==aCol.g&&vI.y<.5||vI.x==3.||vI.x==4.) vC.rgb*=instanceColor;\n#endif\n').replace('#include <begin_vertex>', 'vec3 transformed=obP/obS;').replace('#include <project_vertex>', '#include <project_vertex>\n vWp=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;').replace('#include <color_vertex>', '');
    else s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', PRE + 'vec3 transformed=obP/obS; if(iState.x<-.5) transformed=vec3(1e6);'); };
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }); mat.onBeforeCompile = s => { Object.assign(s.uniforms, own); vert(s, true);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG).replace('#include <color_fragment>', 'if(vS.x<-.5){ ivec2 q=ivec2(gl_FragCoord.xy); if(((q.x+q.y)&1)==1) discard; } diffuseColor.rgb=vC.rgb; obSurface(diffuseColor.rgb);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(obR,.04,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=obMt;')
      .replace('#include <normal_fragment_maps>', 'if(vDent>.02){ vec3 gn=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition))); if(dot(gn,vViewPosition)<0.)gn=-gn; if(dot(gn,normal)>.2) normal=normalize(mix(normal,gn,min(.6,vDent*.7))); } normal=obBump(-vViewPosition,normal,obH,faceDirection);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=obE; { float up=(vec4(normal,0.)*viewMatrix).y; totalEmissiveRadiance+=(diffuseColor.rgb+.02)*(uSunColor*max(uSunDir.y,0.)*.16+uSkyAmbient*.30)*clamp(.75-.6*up,.2,1.1)*obAo*(1.-obMt*.4)*exp(min(vWp.y,0.)*.09); } /* light thrown back by the sea: a side turned away from the sun is dark, not black (as in material.js) */ if(vS.x<-.5){ float r=1.-abs(dot(normal,normalize(vViewPosition))); totalEmissiveRadiance+=vec3(1.,.62,.18)*(.5+2.5*r*r); }')
      .replace('#include <aomap_fragment>', 'float obU=smoothstep(.3,-1.5,vWp.y); reflectedLight.indirectDiffuse*=obAo; reflectedLight.indirectSpecular*=obAo*obSp*mix(1.,.12,obU); reflectedLight.directSpecular*=mix(1.,.2,obU)*min(1.,obAo*1.5);'); };
  mat.customProgramCacheKey = () => 'dwobject1'; const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); depth.onBeforeCompile = s => vert(s, false); depth.customProgramCacheKey = () => 'dwobjectd1'; return { mat, depth };
}
// tint of wreckage by blueprint material
/** What breaks off a hull is worked out as a block, but it is a bent sheet, a girder or a few boards: drawn as thin as it is, lying on the underside of its block. */
const thin = (o, k) => { if (o.thinZ) return o.thinZ; const z = o.size, t = z.indexOf(Math.min(...z)), a = t === 0 ? 1 : 0, b = t === 2 ? 1 : 2, L = Math.max(...z), s = o.thinZ = z.slice(), long = k === 'beam' || k === 'plank'; s[t] = Math.min(z[t], k === 'plank' ? .14 : k === 'beam' ? .1 + .05 * L : .1 + .11 * L); if (long) { const w = z[a] < z[b] ? a : b; s[w] = Math.min(z[w], k === 'plank' ? .24 + .1 * L : .16 + .06 * L); } o.lie = z[t] - s[t] > .1 && k !== 'plank' ? t : -1; return s; };
const TINT = { 1: [1.55, 1.55, 1.6], 2: [1.5, 1.1, .75], 3: [1.7, 1.6, 1.4], 4: [2.6, 2.55, 2.4], 5: [1.1, 1, .95], 6: [2.2, 1.5, .8], 7: [1.5, .6, .45], 8: U1, 9: [1.3, .9, .65] };
const _p = new THREE.Vector3(), _o = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _f = new THREE.Frustum(), _b = new THREE.Sphere(), WOODY = [.42, .29, .17];
const PER = { iD0: 4, iD1: 4, iD2: 4, iState: 4, iSize: 4 };
export class DebrisView {
  constructor(world) {
    this.world = world; this.group = new THREE.Group(); this.fxGroup = new THREE.Group(); this.mats = materials(); this.sets = {}; this.list = []; this.yard = new YardBoxes(); this.ids = new WeakMap(); this.next = 1; this.drawn = 0; this.ms = 0; this.warm = 12;
    for (const k of NAMES) for (const lod of [0, 1]) this.make(k, lod); this.sets.crate0.I.visible = true; // drawn empty for some frames so the programs exist before the first object
  }
  make(k, lod) {
    const d = lod ? data(k, 1) : both(k), g = new THREE.BufferGeometry(), A = (n, a, s, norm) => g.setAttribute(n, new THREE.BufferAttribute(a, s, norm)), cap = CAP[k] || 160; A('position', d.pos, 3); A('normal', d.nor, 4, true); A('uv', d.uv, 2); A('aCol', d.col, 4, true); A('aInfoN', d.info, 4, true); g.setIndex(new THREE.BufferAttribute(d.idx, 1));
    const arr = {}; for (const n in PER) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * PER[n]), PER[n]); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); arr[n] = a; }
    const I = new THREE.InstancedMesh(g, this.mats.mat, cap); I.instanceColor = arr.color = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); arr.color.setUsage(THREE.DynamicDrawUsage); I.instanceMatrix.setUsage(THREE.DynamicDrawUsage); arr.matrix = I.instanceMatrix; I.customDepthMaterial = this.mats.depth; I.castShadow = I.receiveShadow = true; I.frustumCulled = false; I.count = 0; I.visible = false; I.matrixAutoUpdate = false; if (!lod) { g.setDrawRange(0, d.n0); I.onBeforeShadow = () => g.setDrawRange(d.n0, d.n1); I.onAfterShadow = () => g.setDrawRange(0, d.n0); } I.name = 'object-' + k + lod; this.group.add(I); let P = null;
    { const q = data(k, lod).glass; if (q) { const pg = new THREE.BufferGeometry(); for (const n of ['position', 'normal', ...Object.keys(PER)]) pg.setAttribute(n, g.getAttribute(n)); pg.setIndex(new THREE.BufferAttribute(q, 1)); P = new THREE.InstancedMesh(pg, this.pane ||= loosePane(VERT, PRE), 0); P.instanceMatrix = I.instanceMatrix; P.frustumCulled = false; P.matrixAutoUpdate = false; P.visible = false; P.name = 'object-glass'; this.fxGroup.add(P); } } // clear canopy, in the pass of the other transparent things
    const s = { I, P, cap, n: 0, arr, size: KINDS[k]?.size || U1 }; this.sets[k + lod] = s; this.list.push(s);
  }
  add(o) {
    if (o.alive === false || o.kind === 'blackhole') return; if (o.rows) { this.yard.add(o); return; } const c = eye.camera; let lod = 0, r = o.rad || Math.max(o.size[0], o.size[1], o.size[2]);
    if (c) { _b.center.fromArray(o.pos); const d = Math.max(.1, _b.center.distanceTo(c.position)), px = r * this.pxK / d; if (px < .6 && !o.ghost) return; _b.radius = r * 1.1 + 40; if (!_f.intersectsSphere(_b)) return; lod = px < this.lodPx ? 1 : 0; }
    let id = this.ids.get(o); if (!id) this.ids.set(o, id = this.next++); const h = hash1(id * 7 + 1); let k = o.kind, C = U1;
    if (k === 'debris') { const m = o.mat; if (o.look) { k = 'd-' + o.look; C = o.look === 'plank' ? (o.from === 'piano' ? [.02, .02, .022] : WOODY) : U1; } else { k = m === 8 ? 'chunk' : o.wood ? 'plank' : h < .3 ? 'beam' : h < .65 ? 'p0' : 'p1'; if (!o.wood) C = TINT[m] || U1; } } else if (LIVERY[k]) C = o.tint !== undefined && (o.tint.length ? o.tint : BOX[o.tint]) || LIVERY[k][(h * LIVERY[k].length) | 0];
    const s = this.sets[k + lod]; if (!s || s.n >= s.cap) return; const i = s.n++, a = s.arr, S0 = s.size, flat = o.kind === 'debris' && !o.look && o.mat !== 8 && o.mat !== 5, z = flat ? thin(o, k) : o.size, f = o.off; _p.fromArray(o.pos); _q.fromArray(o.quat); if (flat && o.lie >= 0) { const e = o.lie; _o.set(e === 0 ? 1 : 0, e === 1 ? 1 : 0, e === 2 ? 1 : 0).applyQuaternion(_q); if (Math.abs(_o.y) > .3) _p.addScaledVector(_o, (o.size[e] - z[e]) * -.5 * _o.y); } if (f) _p.add(_o.set(f[0], f[1], f[2]).applyQuaternion(_q)); _m.compose(_p, _q, _s.set(z[0] / S0[0], z[1] / S0[1], z[2] / S0[2])); _m.toArray(a.matrix.array, i * 16);
    const v = k in LIVERY ? 1 : .8 + .4 * hash1(id * 3), K = a.color.array, j = i * 3; K[j] = C[0] * v; K[j + 1] = C[1] * v; K[j + 2] = C[2] * v; const E = o.dents, q = i * 4; for (let e = 0; e < 3; e++) { const D = a[e === 0 ? 'iD0' : e === 1 ? 'iD1' : 'iD2'].array; if (E && E[e * 4 + 3] >= 0) for (let t = 0; t < 4; t++) D[q + t] = E[e * 4 + t]; else D[q + 3] = -1; }
    const T = a.iState.array; T[q] = o.ghost ? -1 : Math.min(1, o.burnt || 0); T[q + 1] = o.wetness || 0; T[q + 2] = Math.min(1, (o.hurt || 0) / (o.k?.boxy ? 1100 : 260)); T[q + 3] = h; const Z = a.iSize.array; Z[q] = z[0]; Z[q + 1] = z[1]; Z[q + 2] = z[2]; Z[q + 3] = .5 * Math.cbrt(z[0] * z[1] * z[2]);
  }
  update() {
    const t0 = performance.now(), W = this.world, L = this.list; for (let i = 0; i < L.length; i++) L[i].n = 0; this.yard.begin(); const c = eye.camera; if (c) { _m.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); _f.setFromProjectionMatrix(_m); this.pxK = c.projectionMatrix.elements[5] * env.u.uResolution.value.y * .5; this.lodPx = this.lodForce || (env.quality === 'ultra' ? 70 : env.quality === 'high' ? 100 : 180); }
    for (let i = 0; i < W.debris.length; i++) this.add(W.debris[i]); for (let i = 0; i < W.props.length; i++) this.add(W.props[i]); for (let i = 0; i < eye.n; i++) this.add(eye.extras[i]);
    this.yard.end(this.group); let n = this.yard.n; if (this.warm > 0) this.warm--; for (let i = 0; i < L.length; i++) { const s = L[i], I = s.I; if (!s.n && !I.count) { if (!this.warm) I.visible = false; if (s.P) s.P.visible = false; continue; } n += s.n; I.count = s.n; I.visible = s.n > 0; if (s.P) { s.P.count = s.n; s.P.visible = s.n > 0; } if (s.n) for (const k in s.arr) { const a = s.arr[k]; a.clearUpdateRanges(); a.addUpdateRange(0, s.n * a.itemSize); a.needsUpdate = true; } } this.drawn = n; this.ms = performance.now() - t0;
  }
  dispose() { this.yard.dispose(); for (const s of this.list) { s.I.geometry.dispose(); s.I.dispose(); s.P?.geometry.dispose(); } retire('object', this.mats.mat); retire('objectDepth', this.mats.depth); }
}
export const modelStats = () => NAMES.map(k => [k, data(k, 0).pos.length / 3, data(k, 0).idx.length / 3, data(k, 1).idx.length / 3]);
