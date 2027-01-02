// Instanced plants, rocks and corals: placement, LOD binning, material. Plus GPU-placed grass and seagrass around the camera.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { RES, CELL, ORIGIN_X, ORIGIN_Z, SIZE, OLD } from './layout.js';
import { coast, cityCoast, keysCoast, isletCoast, blockAt, SITES } from './plan.js';
import { worldMaterial } from './material.js';
import { LY, FAR0, rng, modelled, farQuad, thriftyShadow } from './leaves.js';
import { Bundle } from '../core/bundle.js';
import { rock, coral, stump } from './plants.js';
import { Trees } from './trees.js';
import { HEIGHT_VS, DET } from './bake.js';

export const WIND_GLSL = /* glsl */`
vec3 windSway(vec3 wp,vec3 base,float w,float fl,float ph,float hgt){
 float s=uWind.z, t=uTime; vec2 dir=uWind.xy;
 if(uBlast.w>.1){ vec2 q=base.xz-uBlast.xy; float d=length(q),bh=(uBlast.z-d)/340.; if(bh>0.){ float g=uBlast.w*(exp(-bh*.9)*(1.-bh*.45)); vec2 rd=q/max(d,1.); vec2 v=dir*s+rd*g; s=min(length(v),90.); dir=v/max(s,.01); } } /* shock wind, then the pull back */ float along=dot(base.xz,dir);
 float gust=.5+.5*sin(along*.045-t*(.55+s*.035)+sin(dot(base.xz,vec2(-dir.y,dir.x))*.03)*1.7); gust*=.6+.4*sin(along*.013-t*.31);
 float a=(s*.011+s*s*.0011)*(.45+gust); float w2=w*w;
 a=a/(1.+a*.9); float bx=a*w2*hgt*.32*(1.+max(0.,s-28.)*.03); wp.y-=bx*bx/max(hgt,.3)*.5; wp.xz+=dir*bx+vec2(-dir.y,dir.x)*sin(t*1.1+base.x*.7+base.z*.4)*w2*hgt*.004*min(s,12.);
 float f=fl*(.018+.0085*min(s,16.))*(.5+gust); float q=t*(2.2+s*.16)+ph*37.+base.x*.9;
 wp+=vec3(dir.x*f*1.1,0.,dir.y*f*1.1)+vec3(sin(q*1.13),sin(q*1.7+1.)*.8,cos(q*.93+ph*9.))*f*.55; return wp; }
vec3 surge(vec3 wp,vec3 base,float w,float fl,float ph){ float q=uTime*.95+base.x*.16+base.z*.11; float a=fl*(.16*sin(q)+.05*sin(q*2.3+ph*7.)); wp.xz+=uWind.xy*a*(.3+w)+vec2(-uWind.y,uWind.x)*fl*.05*sin(uTime*.7+ph*20.); return wp; }`;
const PLANT_VP = /* glsl */`attribute vec4 iPos,iRot,aFx,color; varying vec2 vU; varying vec3 vC; varying float vL; varying float vSeed; varying float vBn; varying vec3 vF; uniform vec4 uWho;
${WIND_GLSL}`;
const PLANT_VM = /* glsl */`float cy=cos(iRot.x),sy=sin(iRot.x); vC=color.rgb*2.5; vU=uv; vL=aFx.w; vSeed=iRot.w; vF=vec3(0.); vec3 q; float bn=floor((iRot.z+4.)*.125), hue=iRot.z-bn*8., down=step(3.,iRot.y); vBn=bn/32.;
 #ifndef UNDER
 if(aFx.w>${FAR0 - .5}){ /* a far picture: turned to the eye, one of 16 views */ vec3 c=iPos.xyz+vec3(0.,aFx.x*iPos.w,0.), f=normalize(cameraPosition-c), rt=normalize(vec3(f.z,0.,-f.x)); vec2 o=vec2(cy*f.x+sy*f.z,-sy*f.x+cy*f.z); float j=mod(floor(atan(-o.x,o.y)/.7853982+.5),8.); vec3 up=vec3(0.,1.,0.), fw=normalize(vec3(f.x,0.,f.z)); if(f.y>.38){ j+=8.; up=normalize(vec3(-fw.x,1.,-fw.z)); fw=normalize(vec3(fw.x,1.,fw.z)); }
  q=(rt*position.x+up*position.y)*iPos.w+vec3(0.,aFx.x*iPos.w,0.); objectNormal=fw; vF=fw; vU=(vec2(mod(j,4.),floor(j/4.))+mix(vec2(.01),vec2(.99),uv))*.25; }
 else
 #endif
 { vec3 b=position*iPos.w; q=vec3(cy*b.x-sy*b.z,b.y,sy*b.x+cy*b.z); float la=iRot.w*6.2831; q.xz+=vec2(cos(la),sin(la))*iRot.y*(1.-down)*q.y; objectNormal=vec3(cy*normal.x-sy*normal.z,normal.y,sy*normal.x+cy*normal.z);
  if(down>.5){ /* it lies, or is on its way: turned about its foot (trees.js) */ float kd=floor(iRot.y*.125), th=iRot.y-kd*8.-4., c=cos(th), s=sin(th); vec2 rd=vec2(cos(kd*.0981747704),sin(kd*.0981747704)); float h=dot(q.xz,rd), nh=dot(objectNormal.xz,rd); q.xz+=rd*(h*c+q.y*s-h); q.y=q.y*c-h*s; objectNormal.xz+=rd*(nh*c+objectNormal.y*s-nh); objectNormal.y=objectNormal.y*c-nh*s; } }
 #ifndef UNDER
 for(int i=0;i<uScorchN;i++){ vec2 rd=iPos.xz-uScorch[i].xy; float d=length(rd), u=1.-d/max(uScorch[i].w,1.), t=(uScorchT[i].y-d)/300.; if(u<=0.||t<=0.) continue; rd/=max(d,1.); /* thrown down away from the burst, foliage torn off */
  float hs=fract(iRot.w*17.3), a=1.5*smoothstep(.1,.75,u*1.5-.45*hs)*smoothstep(0.,1.6,t+.25*hs), c=cos(a), s=sin(a), h=dot(q.xz,rd), nh=dot(objectNormal.xz,rd); float lw=floor(aFx.w+.5), torn=min(1.,(u*1.7+.25*hs)*smoothstep(0.,.5,t)); vBn=max(vBn,lw>=${FAR0}.?min(torn,.7):torn); if(vBn>.945&&!(lw<1.5||lw>17.5&&lw<20.5)) q*=.0; /* whole leaves go, as on a burnt tree: with only their tips gone the fronds were stretched from the crown to the foot */
  q.xz+=rd*(h*c+q.y*s-h); q.y=q.y*c-h*s; objectNormal.xz+=rd*(nh*c+objectNormal.y*s-nh); objectNormal.y=objectNormal.y*c-nh*s; }
 #endif
 #ifdef UNDER
 dwPos=surge(iPos.xyz+q,iPos.xyz,aFx.x,aFx.y,aFx.z+iRot.w);
 #else
 if(color.a>0.){ /* every bough swings at its own pace, its tip the most */ float bp=floor(aFx.z)*.4189+iRot.w*6.28, s=min(uWind.z,30.)+uBlast.w*.3, g=.55+.45*sin(uTime*.41+iPos.x*.021+iPos.z*.017+bp*.3), k=color.a*color.a*iPos.w*s*.0085*g; q+=vec3(uWind.x,0.,uWind.y)*k*(1.+sin(uTime*(.85+.05*floor(aFx.z))+bp)*1.1)+vec3(-uWind.y,0.,uWind.x)*k*sin(uTime*1.27+bp*1.7)*.8+vec3(0.,k*sin(uTime*(1.05+.07*floor(aFx.z))+bp*2.3)*1.2,0.); }
 dwPos=windSway(iPos.xyz+q,iPos.xyz,aFx.x*step(aFx.w,${FAR0 - .5})*(1.-down*.92),aFx.y*(1.-down*.6),fract(aFx.z)+iRot.w,max(q.y,.3));
 if(uWho.w>0.&&color.a>.05){ /* twigs give way to who walks through */ vec2 d=dwPos.xz-uWho.xz; float l=length(d), p=uWho.w*smoothstep(1.05,.25,l)*smoothstep(1.7,.9,abs(dwPos.y-uWho.y))*smoothstep(.05,.4,color.a); dwPos.xz+=d/max(l,.05)*p*.45; dwPos.y-=p*.12; }
 #endif
 vC*=vec3(1.+hue*.20,1.+hue*.07,1.-hue*.16)*(1.+.24*(fract(iRot.w*7.3)-.5));`;
const ALPHA = /* glsl */`float ly=floor(vL+.5); vec4 tx=texture(uLeaf,vec3(vU,ly)); { vec2 dt=max(abs(dFdx(vU)),abs(dFdy(vU)))*LEAFRES; float lod=max(0.,log2(max(max(dt.x,dt.y),1e-4))); float al=tx.a*(1.+min(lod,4.)*.17), th=.46; if(ly==2.||ly==5.||ly>=${FAR0}.){ al=max(0.,tx.a*1.07-.07); vec2 hc=floor(vU*LEAFRES/exp2(floor(lod))); th=mix(.46,.14+.58*fract(sin(dot(hc,vec2(12.9898,78.233))+vL*9.)*43758.5453),smoothstep(.7,2.4,lod)); } if(vBn>0.&&!(ly<1.5||ly>17.5&&ly<20.5)&&fract(sin(dot(floor(vU*22.)+vL*3.1,vec2(12.9898,78.233)))*43758.5453)<vBn*1.25-.18) al=-1.; if(al<th) discard; } /* thin fronds stay lacy at a distance */`;
// what hangs between the eye and the player, or right at the eye, thins out; shadows stay whole
const nearer = (a, b) => a.d - b.d;
const SEE = /* glsl */`{ vec3 e=vWP-cameraPosition; float l=length(e), hide=smoothstep(1.7,.6,l); if(uWho.w>0.){ vec3 a=uWho.xyz-cameraPosition; float L=length(a), t=dot(e,a)/max(L,.01); hide=max(hide,uWho.w*.92*smoothstep(1.35,.6,length(e-a*t/max(L,.01)))*step(0.,t)*smoothstep(L-.35,L-1.1,t)); } if(ly!=${LY.CORAL}.&&ly!=${LY.CLOTH}.&&ly!=${LY.PLANK}.&&hide>0.&&hide>fract(52.9829*fract(dot(gl_FragCoord.xy+mod(floor(uTime*60.),8.)*5.588,vec2(.06711,.00584))))) discard; }`;
function plantMaterial(under, res) {
  const pars = 'uniform mediump sampler2DArray uLeaf; varying vec2 vU; varying vec3 vC; varying float vL; varying float vSeed; varying float vBn;\n';
  return worldMaterial({ name: 'plant' + (under ? 'U' : ''), params: { side: THREE.DoubleSide }, defines: { LEAFRES: res + '.', ...(under ? { UNDER: 1 } : {}) }, under, trans: true, depth: true, vPars: PLANT_VP, vMain: PLANT_VM, depthPars: pars, depthFrag: ALPHA,
    fPars: pars + 'uniform mediump sampler2DArray uLeafN; uniform vec4 uWho; varying vec3 vF; float leafy; vec3 lfN; bool dwStone;', fSurf: /* glsl */`${ALPHA} ${under ? '' : `if(ly==3.||ly==4.||ly==9.||ly>=12.&&ly<=14.||ly==25.){ /* a spray seen from its edge is a line: let it go */ vec3 fn=normalize(cross(dFdx(vWP),dFdy(vWP))); float ed=abs(dot(fn,normalize(vWP-cameraPosition))); if(ed<.30&&ed/.30<.12+.88*fract(52.9829*fract(dot(gl_FragCoord.xy+mod(floor(uTime*60.),8.)*5.588,vec2(.06711,.00584))))) discard; }`} lfN=texture(uLeafN,vec3(vU,ly)).xyz; leafy=step(.22,lfN.z)*step(ly,${FAR0 - .5})*(ly==${LY.CLOTH}.?0.:1.)+step(${FAR0 - .5},ly); ${under ? '' : SEE} vec3 c=tx.rgb*tx.rgb*vC; 
      #ifdef UNDER
      bool stone=ly==6.&&vC.g>.6;
      #else
      bool stone=ly==10.;
      if(ly==${LY.CLOTH}.){ if(mod(floor(vU.x),2.)>.5){ float hs=fract(vSeed*7.7); c*=hs<.24?vec3(.80,.10,.07):hs<.46?vec3(.05,.30,.55):hs<.64?vec3(.93,.55,.06):hs<.82?vec3(.04,.45,.40):vec3(.82,.25,.32); } }
      if(ly==${LY.PLANK}.&&vC.r>.85){ float hs=fract(vSeed*5.3); c*=hs<.35?vec3(.40,.74,.72):hs<.7?vec3(.92,.60,.42):vec3(.88,.80,.46); }
      #endif

      if(ly==1.||ly==6.||ly==10.){ vec3 wn=abs(normalize((vec4(vNormal,0.)*viewMatrix).xyz)); wn*=wn*wn; wn/=wn.x+wn.y+wn.z; vec3 rp=vWP*.27; vec4 g=texture(uDetail,vec3(rp.xz,${DET.ROCK}.))*wn.y+texture(uDetail,vec3(rp.zy,${DET.ROCK}.))*wn.x+texture(uDetail,vec3(rp.xy,${DET.ROCK}.))*wn.z, g2=texture(uDetail,vec3(vWP.xz*1.1+vWP.y*.8,${DET.CORAL}.));
       if(ly==1.){ vec4 bk=texture(uDetail,vec3(vU.x,vU.y*1.1,${DET.TRUNK}.)); c=vC*vec3(.215,.172,.130)*(.08+1.75*bk.a*bk.a)*(.5+.75*bk.b)*(.72+.5*g.b); c=mix(c,vec3(.23,.25,.19)*(.5+bk.a),smoothstep(.60,.78,g.a+.25*g2.b)*.45); } else if(stone||ly==10.) c*=.35+1.15*mix(g.b,g2.b,.35); else c*=.7+.6*g2.b;
       #ifdef UNDER
       if(ly==6.){ c*=vec3(.30,.26,.18); c=mix(c,vec3(.11,.13,.05),smoothstep(.4,.6,g.a)*.7); c=mix(c,vec3(.26,.09,.12),smoothstep(.55,.7,g2.a*.6+g.b*.4)*.7); }
       if(ly==10.){ c*=1.7; float hs=fract(vSeed*5.7); c*=hs<.3?vec3(.95,.70,.30):hs<.5?vec3(.55,.72,.32):hs<.68?vec3(.85,.42,.40):hs<.84?vec3(.62,.45,.75):vec3(1.,.92,.70); }
       #else
       if(stone){ c*=vec3(.33,.29,.215); c*=mix(vec3(1.),vec3(.3,.29,.25),smoothstep(1.2,.3,vWP.y)); }
       #endif
      }
      if(ly==${LY.FLOWERS}.&&tx.b>.62){ float hs=fract(vSeed*9.1+floor(vU.x*3.)*.0); c=tx.rgb*tx.rgb*(hs<.38?vec3(.90,.62,.04):hs<.60?vec3(.90,.88,.80):hs<.78?vec3(.55,.16,.50):hs<.90?vec3(.80,.12,.08):vec3(.28,.30,.75)); }
      if(ly==${LY.BLOOM}.&&tx.r>tx.g*1.5){ float hs=fract(vSeed*6.3); c*=hs<.55?vec3(1.):hs<.75?vec3(1.5,6.,.55):hs<.9?vec3(1.35,11.,3.6):vec3(1.2,3.,.25); }
      if(ly==${LY.BARK_GUMBO}.) c*=.72;
      if(ly==${LY.BARK_ROYAL}.){ /* grey pillar of a royal palm: rings where fronds sat, lichen, rain streaks */ float ry=vU.y*7.+.25*sin(vU.x*6.283+vU.y*3.), rf=fract(ry), rg=smoothstep(.07,.0,abs(rf-.5)); vec4 g=texture(uDetail,vec3(vU.x*1.3,vU.y*.9,${DET.ROCK}.)), g2=texture(uDetail,vec3(vU.x*2.6+.3,vU.y*.35,${DET.CORAL}.)); c*=(.70+.55*g.b)*(1.-.38*rg*(.4+g.a)); c=mix(c,vec3(.30,.32,.27)*(.6+.7*g.b),smoothstep(.55,.75,g2.a+.2*g.a)*.6); }
      if(ly==2.){ /* a dead frond is straw and bark, it does not glow */ float dd=smoothstep(1.18,1.70,vC.r/max(vC.g,.01)), lu=dot(tx.rgb*tx.rgb,vec3(.3,.6,.1)); c=mix(c,vec3(1.02,.76,.52)*(lu*1.15+.018)*(.75+.5*fract(vSeed*3.7+vU.y*.5)),dd); leafy*=1.-.8*dd; }
      if(vBn>0.) c=mix(c,c*.10+vec3(.007,.006,.005),smoothstep(0.,.45,vBn)); dwStone=stone; diffuseColor.rgb=c; dwTrans=c*vec3(1.35,1.2,.5)*lfN.z*1.35*leafy;
      #ifdef UNDER
      dwTrans=c*leafy*.8;
      #endif
      dwRough=leafy>.5?(ly==2.||ly==5.||ly==7.||ly==15.?.45:.62):.88; dwSpec=stone?.25:leafy>.5?mix(.5,.10,uNight):mix(.7,.25,uNight); /* a lamp close by must not turn leaves white */ dwAO=leafy>.5?.25+.75*saturate(dot(vC,vec3(.36))):.85;`,
    fNormal: /* glsl */`float ly=floor(vL+.5); vec3 vd=normalize(vViewPosition); vec2 mp=lfN.xy*2.-1.;
      if(vL>${FAR0 - .5}){ vec3 rt=normalize(vec3(vF.z,0.,-vF.x)); normal=normalize((viewMatrix*vec4(rt*mp.x+cross(vF,rt)*mp.y+vF*sqrt(max(0.,1.-dot(mp,mp))),0.)).xyz); }
      else if(ly==6.||ly==10.){ vec3 bm=texture(uDetail,vec3(vWP.xz*.45+vWP.y*.31,dwStone?${DET.ROCK}.:${DET.CORAL}.)).xyz*2.-1.; normal=normalize(normal+(viewMatrix*vec4(bm.x,0.,bm.y,0.)).xyz*(dwStone||ly==10.?.55:.15)); }
      else { if((ly==2.||ly==5.||ly==7.||ly==8.||ly==15.||ly==16.||ly==11.||ly==21.||ly==22.)&&dot(normal,vd)<0.) normal=-normal; if(ly==1.) mp=texture(uDetail,vec3(vU.x,vU.y*1.1,${DET.TRUNK}.)).xy*2.-1.;
       vec3 p0=dFdx(vViewPosition), p1=dFdy(vViewPosition), n0=normal; vec2 u0=dFdx(vU), u1=dFdy(vU); vec3 a=cross(p1,n0), b=cross(n0,p0), T=a*u0.x+b*u1.x, B=a*u0.y+b*u1.y; float d=max(dot(T,T),dot(B,B)); if(d>0.){ d=1./sqrt(d); /* the picture's own relief on top of the crown's round normal */ normal=normalize(n0-(T*mp.x+B*mp.y)*d*(ly==1.?.9:leafy>.5?.75:.8)*sign(dot(cross(p0,p1),n0)+1e-9)*(-1.)); } }` });
}
/** lod: where level 1, level 2, the far picture start, and where the plant ends (m); without a far picture the third number is where it ends. cast: how many levels throw shadows. trunk: radius, height (m) of what can be hit; kg */
const SPECIES = {
  palm: { v: 3, lod: [24, 80, 230, 5000], rad: 13, trunk: [.17, 8.5, 420] },
  royal: { v: 2, lod: [32, 100, 240, 5000], rad: 15, spare: 200, trunk: [.27, 11.5, 900] },
  sabal: { v: 2, lod: [30, 90, 210, 5000], rad: 9, spare: 200, trunk: [.20, 5, 380] },
  gumbo: { v: 2, lod: [26, 85, 220, 5000], rad: 13, spare: 200, trunk: [.32, 4, 1500] },
  agave: { v: 1, lod: [13, 38, 200], rad: 2 },
  fern: { v: 1, lod: [10, 28, 100], rad: 2, noCast: true },
  broad: { v: 2, lod: [18, 62, 200, 5000], rad: 11, trunk: [.36, 3, 1700] },
  grape: { v: 2, lod: [16, 55, 170, 2600], rad: 5, trunk: [.15, 1.2, 60] },
  mangrove: { v: 2, lod: [18, 65, 180, 5000], rad: 7, trunk: [.2, 1.6, 160] },
  bush: { v: 2, lod: [10, 34, 700], rad: 3 },
  bloom: { v: 1, lod: [24, 80, 800], rad: 4 },
  palmetto: { v: 2, lod: [11, 34, 450], rad: 3 },
  oats: { v: 1, lod: [16, 45, 150], rad: 2, noCast: true },
  banana: { v: 2, lod: [24, 75, 700], rad: 4, spare: 400, trunk: [.13, 1.8, 40] },
  hedge: { v: 1, lod: [20, 65, 900], rad: 2, spare: 400 },
  flowers: { v: 2, lod: [14, 34, 90], rad: 2, noCast: true, spare: 400 },
  stump: { v: 1, make: (s, l) => stump(s, l), lod: [20, 60, 260], rad: 1, spare: 160 },
  umbrella: { v: 1, lod: [18, 60, 900], rad: 3, spare: 60, prop: true, need: 120, trunk: [.06, 2, 9] },
  lounger: { v: 1, lod: [16, 50, 420], rad: 2, prop: true, need: 220, trunk: [.42, .42, 11] },
  towel: { v: 2, lod: [16, 50, 380], rad: 2, noCast: true },
  net: { v: 1, lod: [22, 60, 500], rad: 7 },
  hut: { v: 1, lod: [40, 130, 2600], rad: 7, prop: true, need: 2e5, trunk: [1.35, 4.2, 2400] },
  fence: { v: 2, lod: [14, 45, 420], rad: 2, prop: true, need: 700, trunk: [.5, 1, 22] },
  drift: { v: 2, lod: [20, 60, 420], rad: 3 },
  shells: { v: 2, lod: [12, 24, 46], rad: 1, noCast: true },
  wrack: { v: 2, lod: [14, 40, 170], rad: 2, noCast: true },
  rock: { v: 3, make: (s, l) => rock(s + 3, l), lod: [40, 150, 1800], rad: 4 },
  srock: { v: 2, make: (s, l) => rock(s + 13, l), lod: [30, 80, 260], rad: 4, under: true },
  brain: { v: 1, make: (s, l) => coral('brain', s, l), lod: [18, 50, 190], rad: 2, under: true },
  mound: { v: 1, make: (s, l) => coral('mound', s, l), lod: [18, 50, 190], rad: 2, under: true },
  stag: { v: 2, make: (s, l) => coral('stag', s, l), lod: [14, 40, 120], rad: 2, under: true },
  elk: { v: 1, make: (s, l) => coral('elk', s + 3, l), lod: [16, 45, 140], rad: 2, under: true },
  sponge: { v: 1, make: (s, l) => coral('sponge', s, l), lod: [18, 45, 110], rad: 2, under: true },
  fan: { v: 1, make: (s, l) => coral('fan', s, l), lod: [30, 60, 130], rad: 2, under: true },
  rods: { v: 1, make: (s, l) => coral('rods', s, l), lod: [16, 40, 110], rad: 2, under: true },
};
const BIN = 96, NONE = {}, SPARE = 120;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, q0 = (E, D, o) => E.T.heightAt(D[o], D[o + 2]);
export class Flora {
  constructor(hf, Q, leafRes, plants) {
    this.P = plants; 
    this.hf = hf; this.Q = Q; this.group = new THREE.Group(); this.group.name = 'flora'; this.sp = {}; this.mat = [plantMaterial(false, leafRes), plantMaterial(true, leafRes)]; this.last = new THREE.Vector3(1e9, 0, 0); this.lastDir = new THREE.Vector3(); this.fr = new THREE.Frustum(); this.m4 = new THREE.Matrix4(); this.sph = new THREE.Sphere(); this.dir = new THREE.Vector3(); this.focus = null;
    for (const k in SPECIES) this.sp[k] = { make: (v, l) => ({ build: () => l < 3 ? modelled(plants, k, v, l) : farQuad(plants, k, v) }), ...SPECIES[k], k, items: [] };
    this.stats = {}; this.sand = [];
  }
  add(k, x, z, s, o = NONE) { const sp = this.sp[k], r = this.r, n0 = sp.items.length; if (!sp.under && this.clear && k !== 'bloom' && this.clear(x, z)) return; sp.items.push(x, (o.y ?? this.hf.heightAt(x, z)) - (o.sink ?? .06), z, s, o.yaw ?? r() * 6.283, (o.lean ?? .05) * r(), o.hue ?? (r() * 2 - 1), r(), Math.floor(r() * sp.v)); if (this.oldAt && x > OLD.patch.x0 && z > OLD.patch.z0 && Math.abs(this.oldAt(x, z) - this.hf.heightAt(x, z)) > .02) sp.items.length = n0; }
  /** The first map again, plant for plant: it reads the values that map had (patch = where the new keys have changed them) and draws from the same random stream. */
  *scatter(patch) {
    const Rn = OLD.res, H0 = this.hf.height, M0 = this.hf.mask, inP = (i, j) => { const a = i + OLD.i0 - patch.i0, b = j + OLD.j0 - patch.j0; return a >= 0 && b >= 0 && a < patch.pw && b < patch.ph ? b * patch.w + a : -1; };
    const H = (i, j) => { const p = inP(i, j); return p >= 0 ? patch.height[p] : H0[(j + OLD.j0) * RES + i + OLD.i0]; };
    const heightAt = (x, z) => { let u = clamp((x - OLD.x0) / CELL - .5, 0, Rn - 1.001), v = clamp((z - OLD.z0) / CELL - .5, 0, Rn - 1.001); const i = u | 0, j = v | 0; u -= i; v -= j; const a = H(i, j), b = H(i + 1, j), c = H(i, j + 1), d = H(i + 1, j + 1), p = a + (b - a) * u, q = c + (d - c) * u; return p + (q - p) * v; }; this.oldAt = heightAt;
    const  Q = this.Q, r = this.r = rng(4242); const S = 2; // 4 m candidate grid
    const nz = (x, z, f, s) => { const a = x * f + s, b = z * f - s; return .5 + .25 * (Math.sin(a + 1.7 * Math.sin(b * .7)) + Math.sin(b * 1.3 + 1.9 * Math.sin(a * .8 + 2))); };
    for (let j = 8; j < Rn - 8; j += S) { if (j % 32 === 8) yield; for (let i = 8; i < Rn - 8; i += S) {
      const h = H(i, j); if (h < -26) continue; const pm = inP(i, j), M = pm >= 0 ? patch.mask : M0, m = (pm >= 0 ? pm : (j + OLD.j0) * RES + i + OLD.i0) * 4, rk = M[m] / 255, vg = M[m + 1] / 255, sg = M[m + 2] / 255, co = M[m + 3] / 255; if (h > .3 && h < 2 && vg < .1 && rk < .1 && pm < 0) this.sand.push((j + OLD.j0) * RES + i + OLD.i0); if (h < -.8 && rk < .05 && co < .05) continue;
      const x = OLD.x0 + (i + .5 + (r() - .5) * S * .95) * CELL, z = OLD.z0 + (j + .5 + (r() - .5) * S * .95) * CELL; const q = r();
      if (h > -.75 && h < .45 && rk < .2) { // mangroves on the lee shores
        const gx = H(i + 3, j) - H(i - 3, j), lee = gx < -.05 ? 1 : 0, zone = nz(x, z, .011, 9) + lee * .28 - (x < 1500 && z > -350 && z < 420 && x > 1150 ? 1 : 0); if (zone > .72 && q < .62) this.add('mangrove', x, z, .7 + .65 * r(), { hue: -.3 - r() * .5 }); continue; }
      if (h > .8) {
        if (rk > .35) { if (q < .20) this.add('rock', x, z, .35 + 1.7 * r() ** 2.5, { lean: .3, sink: .3 }); else if (q < .28 && rk < .85) this.add('bush', x, z, .5 + .5 * r()); continue; }
        if (vg < .04) { const g = nz(x, z, .03, 4); if (h > 1.25 && q < .018) this.add('palm', x, z, .72 + .35 * r(), { lean: .16 }); else if (h > 1.45 && g > .5 && q < .22) this.add('oats', x, z, .7 + .5 * r()); continue; }
        const grove = nz(x, z, .017, 3), open = nz(x, z, .024, 21), edge = vg < .75; if (open > .74 && !edge && q > .05) { if (q < .12) this.add('palmetto', x, z, .8 + .5 * r()); continue; }
        if (edge) { if (q < .10 + .08 * grove) this.add('palm', x, z, .72 + .42 * r(), { lean: .14 }); else if (q < .40) this.add('grape', x, z, .55 + .6 * r()); else if (q < .55) this.add('oats', x, z, .7 + .6 * r()); else if (q < .66) this.add('palmetto', x, z, .7 + .5 * r()); }
        else if (q < .03 + .13 * grove * grove) this.add('palm', x, z, .78 + .5 * r(), { lean: .10 }); else if (q < .24) this.add('broad', x, z, .55 + .6 * r() ** 1.4, { hue: r() * 1.6 - .9 }); else if (q < .33) this.add('grape', x, z, .7 + .6 * r()); else if (q < .33 + .12 * Q) this.add('bush', x, z, .7 + .8 * r()); else if (q < .45 + .16 * Q) this.add('palmetto', x, z, .7 + .7 * r());
        continue;
      }
      if (h > -1 && rk > .3) { if (q < .16) this.add('rock', x, z, .25 + 1.2 * r() ** 2, { lean: .4, sink: .3 }); continue; }
      if (h < -1) { const cr = nz(x, z, .05, 2);
        for (let k = co > .25 ? -2 : 0; k < 2; k++) { const u = r(), x2 = x + (r() - .5) * 4, z2 = z + (r() - .5) * 4, y2 = heightAt(x2, z2); if (y2 > -1) continue; const room = Math.min(1.8, (-y2 - .3) * .75);
          if (co > .12) { const p = .95 * Q * Math.min(1, co * 1.5) * (.35 + 1.1 * nz(x2, z2, .09, 6)); if (u < .07 * p) this.add('srock', x2, z2, .4 + 1.3 * r() ** 2, { sink: .3, lean: .3 }); else if (u < .20 * p) this.add('brain', x2, z2, Math.min(room, .5 + 1.4 * r() ** 2)); else if (u < .33 * p) this.add('mound', x2, z2, Math.min(room, .6 + 1.2 * r())); else if (u < (.38 + .16 * cr) * p) this.add('stag', x2, z2, Math.min(room, .7 + .9 * r())); else if (u < .62 * p) this.add('elk', x2, z2, Math.min(room, .8 + .9 * r())); else if (u < .70 * p) this.add('sponge', x2, z2, Math.min(room, .7 + .8 * r())); else if (u < .86 * p) this.add('fan', x2, z2, Math.min(room, .7 + .7 * r())); else if (u < .99 * p) this.add('rods', x2, z2, Math.min(room, .7 + .7 * r())); }
          else if (rk > .3 && h > -24) { if (u < .09 * Q) this.add('srock', x2, z2, .5 + 1.6 * r() ** 2, { sink: .4, lean: .3 }); else if (u < .22 * Q) this.add('fan', x2, z2, .8 + .9 * r()); else if (u < .32 * Q) this.add('sponge', x2, z2, .8 + .9 * r()); else if (u < .42 * Q) this.add('rods', x2, z2, .9 + .9 * r()); else if (u < .50 * Q) this.add('mound', x2, z2, .7 + 1.1 * r()); }
          else if (u < .004) this.add('srock', x2, z2, .2 + .5 * r(), { sink: .1 }); } }
    } } this.oldAt = null;
  }
  /** Plants of the new land. Every place draws its own lot, so this never disturbs the old islands. */
  *settle() {
    const { height: H, mask: M, cover: K, keepOut } = this.hf, keepR = this.r, Q = this.Q, S = 2, C = RES / 2, T = 64, near = new Map(), sea = (x, z) => { const a = Math.round(x / 12), b = Math.round(z / 12), k = (a + 512) * 2048 + b + 1024; let v = near.get(k); if (!v) near.set(k, v = [keysCoast(a * 12, b * 12), isletCoast(a * 12, b * 12), cityCoast(a * 12, b * 12)]); return v; }, r = rng(90210); this.r = r; const G = OLD.patch, nz = (x, z, f, s) => { const a = x * f + s, b = z * f - s; return .5 + .25 * (Math.sin(a + 1.7 * Math.sin(b * .7)) + Math.sin(b * 1.3 + 1.9 * Math.sin(a * .8 + 2))); };
    for (let b = 0; b < RES / T; b++) { yield; for (let a = 0; a < RES / T; a++) { const cx = ORIGIN_X + (a + .5) * T * CELL, cz = ORIGIN_Z + (b + .5) * T * CELL; if (coast(cx, cz) < -520) continue;
      for (let j = b * T; j < (b + 1) * T; j += S) for (let i = a * T; i < (a + 1) * T; i += S) {
        const o = j * RES + i, h = H[o]; if (h < -15 || h > 60) continue; const m = o * 4, rk = M[m] / 255, vg = M[m + 1] / 255, co = M[m + 3] / 255; if (h < -.9 && rk < .05 && co < .05) continue; if (i < 4 || j < 4 || i > RES - 5 || j > RES - 5) continue;
        const x = ORIGIN_X + (i + .5 + (r() - .5) * S * .95) * CELL, z = ORIGIN_Z + (j + .5 + (r() - .5) * S * .95) * CELL; if (x < OLD.x1 && x > OLD.x0 && z < OLD.z1 && z > OLD.z0 && !(x > G.x0 && z > G.z0 && Math.max(...sea(x, z)) > -360)) continue; const q = r(), k = (j >> 1) * C + (i >> 1), out = keepOut[k] > 60, lawn = K[k * 4], paved = K[k * 4 + 1];
        if (out) continue; if (h < -.8 && rk < .3 && (q >= .5 || co < .12)) continue; if (h > .3 && h < 2 && vg < .1 && rk < .1 && lawn < 40 && paved < 40) this.sand.push(o); const [kc, ic, cc] = h > -.8 ? sea(x, z) : [-999, -999, -999], key = kc > -60 || ic > -60;
        if (h > -.8 && h < .55 && rk < .2) { const lee = ic > -40 ? .6 : key ? (z < 2100 + (x - 2500) * .55 ? .32 : -.1) : x > 4200 && z < 0 ? .2 : -1; if (nz(x, z, .013, 5) + lee > .74 && q < .6) this.add('mangrove', x, z, .7 + .75 * r(), { hue: -.3 - r() * .5 }); continue; }
        if (h > .55) { const nearSea = Math.max(kc, ic, cc);
          if (ic > 0 && h < 1.6) { if (q < .34) this.add('mangrove', x, z, .8 + .7 * r(), { hue: -.2 - r() * .5 }); else if (q < .42) this.add('grape', x, z, .7 + .6 * r()); else if (q < .45) this.add('sabal', x, z, .7 + .4 * r()); continue; }
          if (rk > .35) { if (q < .22) this.add('rock', x, z, .35 + 1.6 * r() ** 2.4, { lean: .3, sink: .3 }); continue; } const blk = lawn > 90 || paved > 60 ? blockAt(x, z) : null;
          if (blk?.district === 'park') { const p = SITES.park, e = Math.hypot((x - p.x) / p.pond.rx, (z - p.z) / p.pond.rz); if (e < 1.25) { if (e > 1.02 && q < .3) this.add('fern', x, z, .8 + .8 * r()); continue; } const g = nz(x, z, .021, 8), path = Math.abs(nz(x, z, .012, 40) - .5) < .035; if (path) continue; if (q < .012 + .05 * g * g) this.add('gumbo', x, z, .75 + .45 * r(), { hue: r() - .5 }); else if (q < .035 + .05 * g * g) this.add('royal', x, z, .8 + .3 * r()); else if (q > .985) this.add('bloom', x, z, .6 + .6 * r()); else if (q > .965 && g > .5) this.add('agave', x, z, .7 + .5 * r()); continue; }
          if (blk) { if (blk.district === 'keys') { if (q < .010) this.add('palm', x, z, .7 + .35 * r(), { lean: .15 }); else if (q < .016) this.add('sabal', x, z, .7 + .4 * r()); else if (q > .985) this.add('agave', x, z, .6 + .5 * r()); } continue; }
          if (lawn > 90) continue; if (vg < .12) { const g = nz(x, z, .03, 4); if (h > 1.3 && q < .013) this.add('palm', x, z, .72 + .4 * r(), { lean: .17 }); else if (h > 1.4 && g > (vg > .03 ? .42 : .66) && q < .34) this.add('oats', x, z, .7 + .6 * r()); else if (h > 1.6 && q < .40 && g > .6) this.add('grape', x, z, .35 + .35 * r()); continue; }
          const grove = nz(x, z, .017, 3), open = nz(x, z, .022, 21), edge = vg < .72 || nearSea < 60;
          if (open > .70 && !edge) { if (q < .06) this.add('palmetto', x, z, .8 + .6 * r()); else if (q < .085) this.add('agave', x, z, .7 + .7 * r()); else if (q < .093) this.add('sabal', x, z, .7 + .5 * r()); continue; }
          if (edge) { if (q < .05 + .07 * grove) this.add('palm', x, z, .72 + .45 * r(), { lean: .15 }); else if (q < .12 + .05 * grove) this.add('sabal', x, z, .65 + .5 * r()); else if (q < .36) this.add('grape', x, z, .5 + .6 * r()); else if (q < .52) this.add('oats', x, z, .7 + .6 * r()); else if (q < .66) this.add('palmetto', x, z, .7 + .6 * r()); else if (q < .69) this.add('agave', x, z, .6 + .7 * r()); }
          else if (q < .02 + .07 * grove * grove) this.add('sabal', x, z, .75 + .55 * r()); else if (q < .05 + .09 * grove * grove) this.add('palm', x, z, .8 + .45 * r(), { lean: .1 }); else if (q < .10) this.add('gumbo', x, z, .55 + .55 * r(), { hue: r() * 1.4 - .8 }); else if (q < .26) this.add('broad', x, z, .55 + .6 * r() ** 1.4, { hue: r() * 1.6 - .9 }); else if (q < .33) this.add('grape', x, z, .7 + .6 * r()); else if (q < .33 + .10 * Q) this.add('bush', x, z, .7 + .8 * r()); else if (q < .43 + .14 * Q) this.add('palmetto', x, z, .7 + .7 * r()); else if (q < .57 + .22 * Q) this.add('fern', x, z, .7 + .7 * r()); continue; }
        if (h > -1 && rk > .3) { if (q < .16) this.add('rock', x, z, .25 + 1.2 * r() ** 2, { lean: .4, sink: .3 }); continue; }
        if (h < -1 && q < .5 && co > .12) { const p = Math.min(1, co * 1.5) * (.35 + nz(x, z, .09, 6)), u = r(), room = Math.min(1.8, (-h - .3) * .75); if (u < .12 * p) this.add('srock', x, z, .4 + 1.3 * r() ** 2, { sink: .3, lean: .3 }); else if (u < .28 * p) this.add('brain', x, z, Math.min(room, .5 + 1.4 * r() ** 2)); else if (u < .44 * p) this.add('mound', x, z, Math.min(room, .6 + 1.2 * r())); else if (u < .60 * p) this.add('stag', x, z, Math.min(room, .7 + .9 * r())); else if (u < .74 * p) this.add('elk', x, z, Math.min(room, .8 + .9 * r())); else if (u < .88 * p) this.add('fan', x, z, Math.min(room, .7 + .7 * r())); else if (u < p) this.add('rods', x, z, Math.min(room, .7 + .7 * r())); }
      } } } this.r = keepR;
  }
  /** Plants around an edit move with the ground, fall under water or vanish. bare = 0..1: how much of the circle loses its plants. */
  follow(T, E, x, z, r, bare, kind) { if (!this.trees) return;
    const big = kind === 'volcano' || kind === 'island' || kind === 'ridge'; for (const k in this.sp) { const sp = this.sp[k]; if (sp.vs) for (const v of sp.vs) for (const b of v.bl) { if (Math.hypot(b.x - x, b.z - z) > b.r + r + 2) continue; const D = v.data; let hit = false;
      for (let i = b.s; i < b.e; i++) { const o = i * 8, d = Math.hypot(D[o] - x, D[o + 2] - z); if (d > r + 1) continue; let q = v.first.get(i); if (!q) q = this.keep(v, i, b.live ? q0(E, D, o) : E.firstAt(D[o], D[o + 2])); const h = T.heightAt(D[o], D[o + 2]); D[o + 1] = q[0] + h - q[2]; hit = true; const wrong = sp.under ? h > -.6 : h < (k === 'mangrove' ? -1.3 : k === 'rock' ? -4 : .1), steep = Math.abs(h - q[2]); if (wrong || bare && d < r * bare || steep > (big ? 9 : 5) && k !== 'rock') D[o + 3] = 0; }
      if (hit) { b.y = b.y0 ??= b.y; let lo = 1e9, hi = -1e9; for (let i = b.s; i < b.e; i++) { const y = D[i * 8 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; } b.r0 ??= b.r; b.y = (lo + hi) / 2 + sp.rad * .4; b.r = b.r0 + (hi - lo) / 2; } } } this.force = true;
  }
  /** remembers a plant as it was before its first change */
  keep(v, i, g) { let q = v.first.get(i); if (!q) { const D = v.data, o = i * 8; v.first.set(i, q = [D[o + 1], D[o + 3], g ?? (i < v.n0 ? this.hf.edits.firstAt(D[o], D[o + 2]) : this.hf.heightAt(D[o], D[o + 2])), D[o + 5], D[o + 6]]); } return q; }
  /** One more plant, by hand. Returns false when its kind is full or the place is wrong. */
  plant(k, x, z, s = 1, hue = Math.random() * 2 - 1, y) { if (!this.trees) return false;
    const sp = this.sp[k]; if (!sp?.vs?.length) return false; const v = sp.vs[(Math.random() * sp.vs.length) | 0], h = this.hf.heightAt(x, z); if (sp.under ? h > -1 : h < (k === 'mangrove' ? -.8 : .3)) return false; if (v.used >= v.room) return false; const i = v.n0 + v.used++, o = i * 8; v.data.set([x, y ?? h - .06, z, s, Math.random() * 6.283, .06 * Math.random(), hue, Math.random()], o); v.bl.push({ s: i, e: i + 1, x, y: h + sp.rad * .4, z, r: sp.rad, live: true }); if (this.trees && (sp.trunk || k === 'rock')) this.trees.put(sp, v, i); this.force = true; return true;
  }
  restore() { this.trees?.reset(); for (const k in this.sp) for (const v of this.sp[k].vs || []) { for (const [i, q] of v.first) if (i < v.n0) { v.data[i * 8 + 1] = q[0]; v.data[i * 8 + 3] = q[1]; v.data[i * 8 + 5] = q[3]; v.data[i * 8 + 6] = q[4]; } v.first.clear(); v.used = 0; v.bl = v.bl.filter(b => !b.live); for (const b of v.bl) if (b.r0 !== undefined) { b.y = b.y0; b.r = b.r0; } } this.force = true; }
  _inst(g, n) { const at = new THREE.InstancedInterleavedBuffer(new Float32Array(n * 8), 8); at.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(at, 4, 0)); g.setAttribute('iRot', new THREE.InterleavedBufferAttribute(at, 4, 4)); g.instanceCount = 0; return at; }
  /** one hidden plant on land and one under water, so that both materials can be compiled before the plants stand */
  first() { return ['fern', 'brain'].map((k, i) => { const g = this.sp[k].make(1, 2).build(), at = this._inst(g, 1), m = new THREE.Mesh(g, this.mat[i]); at.array[3] = 0; m.customDepthMaterial = this.mat[i].userData.depth; m.frustumCulled = false; m.receiveShadow = m.castShadow = true; m.visible = false; m.name = 'warm ' + k; return m; }); }
  /** build meshes; call after scatter and any manual add() */
  *build() {
    for (const k in this.sp) { const sp = this.sp[k], n = sp.items.length / 9; this.stats[k] = n; sp.vs = []; if (!n && !sp.spare) continue;
      for (let v = 0; v < sp.v; v++) {
        // sort items of this variant into bins
        const bins = new Map(); for (let i = 0; i < n; i++) { const o = i * 9; if (sp.items[o + 8] !== v) continue; const key = Math.floor(sp.items[o] / BIN) * 4096 + Math.floor(sp.items[o + 2] / BIN); let b = bins.get(key); if (!b) bins.set(key, b = []); b.push(o); }
        let cnt = 0; for (const b of bins.values()) cnt += b.length; const room = sp.under ? 0 : sp.spare || SPARE, data = new Float32Array((cnt + room) * 8), bl = []; let w = 0;
        for (const b of bins.values()) { const s = w; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9; for (const o of b) { for (let e = 0; e < 8; e++) data[w * 8 + e] = sp.items[o + e]; const x = sp.items[o], y = sp.items[o + 1], z = sp.items[o + 2]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); w++; }
          bl.push({ s, e: w, x: (x0 + x1) / 2, y: (y0 + y1) / 2 + sp.rad * .4, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + sp.rad }); } const cap = [Math.min(cnt + room, 1600), Math.min(cnt + room, 5000), Math.min(cnt + room, sp.lod.length > 3 ? 12000 : 1e9), cnt + room].slice(0, sp.lod.length);
        const lods = []; for (let l = 0; l < cap.length; l++) { const g = l < 3 ? sp.make(v + 1, l).build() : farQuad(this.P, k, v + 1), at = this._inst(g, cap[l]);
          const m = this.mat[sp.under ? 1 : 0], me = new THREE.Mesh(g, m); me.customDepthMaterial = m.userData.depth; me.frustumCulled = false; me.receiveShadow = true; me.castShadow = !sp.noCast && l < 2; thriftyShadow(me); me.visible = false; me.name = `${k}${v}L${l}`; this.group.add(me); lods.push({ me, at, n: 0, cap: cap[l] }); yield; }
        sp.vs.push({ data, bl, lods, cap, n0: cnt, room, used: 0, first: new Map() }); } sp.items = null; }
    this.trees = new Trees(this);
  }
  update(camera, focus) {
    if (!this.trees) return false;
    const c = this.dir.setFromMatrixPosition(camera.matrixWorld), e = camera.matrixWorld.elements, f = this.lastDir; const fv = camera.projectionMatrix.elements[5], moved = c.distanceToSquared(this.last) > 9 || fv !== this.lastFov || f.x * -e[8] + f.y * -e[9] + f.z * -e[10] < .9985; if (!moved && !this.force) return false; const now = performance.now(); if (!moved && !this.fast && now - (this.sorted || 0) < 90) return false; this.sorted = now; this.force = false; // a brush changes plants every frame: sorting them again ten times a second is enough
    this.lastFov = fv; this.last.copy(c); f.set(-e[8], -e[9], -e[10]); this.fr.setFromProjectionMatrix(this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const fx = focus ? focus.x : c.x, fz = focus ? focus.z : c.z, zoom = Math.max(.6, camera.projectionMatrix.elements[5] / 1.73), sp0 = this.sp, wet = c.y < 1.5, over = this.over ?? .6;
    for (const k in sp0) { const sp = sp0[k]; if (!sp.vs) continue; const k0 = zoom * (sp.under && !wet ? over : 1), N = sp.lod.length - 1, d0 = sp.lod[0] * k0, d1 = sp.lod[1] * k0, d2 = sp.lod[2] * k0, dE = sp.lod[N] * k0;
      for (const v of sp.vs) { const L = v.lods; for (const t of L) t.n = 0; const D = v.data;
        const Q = this.order ||= []; Q.length = 0; for (const b of v.bl) { const dx = b.x - c.x, dy = b.y - c.y, dz = b.z - c.z; b.d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (b.d - b.r <= dE) Q.push(b); } Q.sort(nearer); // near ones first: they hide the rest from the pixel shader
        for (const b of Q) { const d = b.d; const near = Math.hypot(b.x - fx, b.z - fz) - b.r < 150; this.sph.center.set(b.x, b.y, b.z); this.sph.radius = b.r + 12 + d * .06; if (!near && !this.fr.intersectsSphere(this.sph)) continue; if (near && d - b.r > d1 && !this.fr.intersectsSphere(this.sph)) continue;
          const one = d - b.r > sp.lod[N - 1] * k0 * 1.12 ? N : -1;
          for (let i = b.s; i < b.e; i++) { const o = i * 8; let l = one; if (l < 0) { const ax = D[o] - c.x, ay = D[o + 1] - c.y, az = D[o + 2] - c.z, q = Math.sqrt(ax * ax + ay * ay + az * az) * (.9 + .2 * D[o + 7]); l = q < d0 ? 0 : q < d1 ? 1 : q < d2 ? 2 : N; if (q > dE) continue; }
            if (!(D[o + 3] > 0)) continue; if (l === N && N > 2 && D[o + 5] > 3) l = 2; while (l < N && L[l].n >= L[l].cap) l++; const t = L[l]; if (t.n >= t.cap) continue; const a = t.at.array, w = t.n++ * 8; a[w] = D[o]; a[w + 1] = D[o + 1]; a[w + 2] = D[o + 2]; a[w + 3] = D[o + 3]; a[w + 4] = D[o + 4]; a[w + 5] = D[o + 5]; a[w + 6] = D[o + 6]; a[w + 7] = D[o + 7]; } }
        for (const t of L) { t.me.visible = t.n > 0; t.me.geometry.instanceCount = t.n; if (t.n) { t.at.clearUpdateRanges(); t.at.addUpdateRange(0, t.n * 8); t.at.needsUpdate = true; } } } }
    return true;
  }
  /** Every frame after update(): all plants of one material are drawn in one go. */
  pack(renderer) { if (!this.trees) return; if (!this.packs) { this.packs = this.mat.map(() => new Bundle(renderer)); for (const k in this.sp) for (const v of this.sp[k].vs || []) for (const l of v.lods) this.packs[this.mat.indexOf(l.me.material)].add(l.me); } for (const p of this.packs) p.frame(); }
  dispose() { this.packs?.forEach(p => p.dispose()); this.group.traverse(o => o.geometry?.dispose()); for (const m of this.mat) { m.userData.depth.dispose(); m.dispose(); } }
}

// Grass / seagrass: a wrapped grid of tufts that follows the camera; the vertex shader reads height and cover from the maps.
export class Blades {
  constructor(under, n, spacing) {
    this.under = under; this.R = n * spacing / 2; const g = new THREE.InstancedBufferGeometry(), P = [], F = [], I = [], r = rng(under ? 5 : 6), B = under ? 8 : 8;
    for (let b = 0; b < B; b++) { const a = r() * 6.283, q = r() * spacing * .62, w = under ? .0085 : .0055, ln = .55 + .45 * r(), bx = Math.cos(a) * q, bz = Math.sin(a) * q, fa = r() * 6.283, o = P.length / 3; for (let k = 0; k < 3; k++) for (const s of k < 2 ? [-1, 1] : [0]) { P.push(bx, k / 2 * ln, bz); F.push(fa, s * w * (1 - k * .22), k / 2, r()); } I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setAttribute('aFx', new THREE.Float32BufferAttribute(F, 4)); g.setIndex(I);
    const id = new Float32Array(n * n * 4); for (let i = 0; i < n * n; i++) { id[i * 4] = (i % n + r() * .95) * spacing; id[i * 4 + 1] = (Math.floor(i / n) + r() * .95) * spacing; id[i * 4 + 2] = r(); id[i * 4 + 3] = r(); } g.setAttribute('iCell', new THREE.InstancedBufferAttribute(id, 4)); g.instanceCount = n * n;
    const span = (n * spacing).toFixed(3), R = this.R.toFixed(2); this.uC = { value: new THREE.Vector3() };
    this.material = worldMaterial({ name: 'blades' + under, params: { side: THREE.DoubleSide }, under, trans: true, uniforms: { uBC: this.uC }, defines: under ? { UNDER: 1 } : {},
      vPars: `attribute vec4 iCell,aFx; uniform vec3 uBC; uniform sampler2D uMaskT,uNormT,uCoverT; varying vec3 vC; ${HEIGHT_VS} ${WIND_GLSL}`,
      vMain: /* glsl */`vec2 b=iCell.xy+floor((uBC.xz-iCell.xy)/${span}+.5)*${span}; float ds=distance(b,uBC.xz); vec2 gu=groundUV(b); vec4 mk=textureLod(uMaskT,gu,0.); float gh=groundH(b); float s1=sin(b.x*.21+sin(b.y*.17)*2.)*sin(b.y*.19+1.3*sin(b.x*.11));
        #ifdef UNDER
        float cov=smoothstep(.35,.7,mk.b+s1*.18+(iCell.z-.5)*.35)*step(gh,-1.0)*(1.-mk.a); float H=(.32+.38*iCell.w)*(.75+.35*s1);
        #else
        float cov=smoothstep(.30,.75,mk.g+(iCell.z-.5)*.5)*smoothstep(-.75,-.1,s1+iCell.w*.5)*step(1.,gh); float H=(.16+.34*iCell.w*iCell.w)*(1.+.7*smoothstep(.75,.35,mk.g)); vec4 cv=textureLod(uCoverT,gu,0.); float mow=smoothstep(.35,.7,cv.r); cov=max(cov,mow)*(1.-smoothstep(.15,.5,max(cv.a,cv.b))); H=mix(H,.075+.06*iCell.w,mow);
        #endif
        float k=cov*smoothstep(${R},${R}*.72,ds); H*=k; float yaw=iCell.z*6.283; vec2 cs=vec2(cos(yaw),sin(yaw)); vec2 q=vec2(cs.x*position.x-cs.y*position.z,cs.y*position.x+cs.x*position.z); float fa=aFx.x+yaw; vec2 fd=vec2(cos(fa),sin(fa)); float wide=1.+ds*.085;
        #ifndef UNDER
        wide*=mix(1.,.5,mow);
        #endif
        vec3 base=vec3(b.x,gh-.02,b.y); dwPos=base+vec3(q.x,position.y*H,q.y)+vec3(-fd.y,0.,fd.x)*aFx.y*wide*(k>0.02?1.:0.)+vec3(fd.x,0.,fd.y)*aFx.z*aFx.z*H*.45;
        #ifdef UNDER
        dwPos=surge(dwPos,base,aFx.z,aFx.z*H*2.4,iCell.z);
        vC=mix(vec3(.030,.045,.012),vec3(.13,.165,.045),aFx.z)*(.7+.6*iCell.w);
        #else
        dwPos=windSway(dwPos,base,aFx.z,aFx.z*H*2.2,iCell.z,H*1.5);
        vC=mix(vec3(.045,.060,.014),mix(vec3(.15,.20,.045),vec3(.34,.31,.12),smoothstep(.2,.9,iCell.w+s1*.4)*(1.-mow*.75)),aFx.z*.9+.1); vC=mix(vC,mix(vec3(.045,.065,.016),mix(vec3(.105,.15,.034),vec3(.19,.20,.07),iCell.w*iCell.w),aFx.z),mow);
        #endif
        if(k<.02) dwPos=vec3(b.x,-900.,b.y); objectNormal=normalize(vec3(fd.x*.35,1.,fd.y*.35));`,
      fPars: 'varying vec3 vC;', fSurf: 'diffuseColor.rgb=vC; dwTrans=vC*vec3(1.2,1.1,.5); dwRough=.6; dwAO=.8;', fNormal: ' ' });
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.name = under ? 'seagrass' : 'grass';
  }
  update(camera, hf) { const c = this.uC.value.setFromMatrixPosition(camera.matrixWorld), e = camera.matrixWorld.elements, h = hf.heightAt(c.x, c.z); // centre slightly ahead of the camera
    const alt = c.y - h; c.x -= e[8] * this.R * .7; c.z -= e[10] * this.R * .7; const ch = 1; let any = false; for (let j = -2; j <= 2 && !any; j++) for (let i = -2; i <= 2 && !any; i++) { const X = c.x + i * this.R * .5, Z = c.z + j * this.R * .5, o = hf.maskAt(X, Z, this.under ? 2 : 1); any = o > 40 * ch || !this.under && hf.coverAt(X, Z, 0) > 80; } this.mesh.visible = any && alt < this.R * 1.1 && (!this.under || c.y < 9); }
  dispose() { this.mesh.geometry.dispose(); this.material.dispose(); }
}
