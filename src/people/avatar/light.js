// Lighting for people, put in place of three's direct light function, and the patch that builds both materials.
import { VERT, FRAG_PARS, FRAG_SURF, BONES, QUAT, HDR } from './shader.js';
const LIGHT = /* glsl */`
uniform int uStrand,uCrop,uLashM; uniform float uDark; uniform vec3 uAmbR,uSunR,uSunD;
float dwGGX(float nh,float a){ float a2=a*a,d=nh*nh*(a2-1.)+1.; return a2/(3.14159*d*d); }
float dwSpec(vec3 N,vec3 V,vec3 L,float rough,float f0){ vec3 H=normalize(V+L); float nh=saturate(dot(N,H)),nl=saturate(dot(N,L)),nv=max(dot(N,V),.04),vh=saturate(dot(V,H)); float a=max(rough*rough,.006),k=a*.5; float F=f0+(1.-f0)*pow(1.-vh,5.); return dwGGX(nh,a)*F*nl/(4.*(nl*(1.-k)+k)*(nv*(1.-k)+k)); }
vec3 dwSmoothN; float dwSheen=1.; vec4 dwLock=vec4(.5);
void RE_Direct_DW(const in IncidentLight li,const in vec3 gp,const in vec3 N,const in vec3 V,const in vec3 cc,const in PhysicalMaterial m,inout ReflectedLight r){
  vec3 L=li.direction,C=li.color; float nl=dot(N,L);
  if(dwMat==0){ // light spreads under the skin: red farthest, so the edge of the shade is soft and warm
    float nr=dot(normalize(mix(N,dwSmoothN,.75)),L),ng=dot(normalize(mix(N,dwSmoothN,.35)),L); vec3 w=vec3(.25,.125,.090)*(.55+.55*dwCurv), x=(vec3(nr,ng,nl)+w)/((1.+w)*(1.+w)); vec3 d=max(x,0.); d.gb*=mix(vec2(1.),vec2(.93,.90),smoothstep(.35,.0,nl));
    r.directDiffuse+=C*d*m.diffuseColor*.31831; r.directDiffuse+=C*dwThin*vec3(.62,.12,.05)*pow(saturate(dot(-V,normalize(L+N*.35))*.6+.4),2.)*saturate(.35-nl)*.55*m.diffuseColor;
    float s=dwSpec(N,V,L,m.roughness,.026)*.72+dwSpec(N,V,L,max(m.roughness*.66,.14),.026)*(.10+.34*dwOil); r.directSpecular+=C*s*dwCav; return; }
  if(dwMat>=4&&dwMat<=6){ // hair: two shifted highlights along the strand and light that comes through
    vec3 T0=dwTan+N*dwH; vec3 T=dot(T0,T0)>1e-8?normalize(T0):normalize(cross(N,vec3(.3,1.,.2))); vec3 H=normalize(L+V); float sf=(dwLock.x-.5)*.34+(dwLock.w-.5)*.20; float th=dot(normalize(T+N*(sf-.10)),H),t2=dot(normalize(T+N*(sf*1.3+.16)),H); float s1=pow(sqrt(max(1.-th*th,0.)),70.)*(.15+1.1*dwLock.y*dwLock.y),s2=pow(sqrt(max(1.-t2*t2,0.)),14.)*(.25+.9*dwLock.z); float dif=saturate(nl*.65+.35)*.8, lit=smoothstep(-.35,.25,nl);
    r.directDiffuse+=C*m.diffuseColor*.31831*dif*lit; float bk=pow(saturate(dot(-V,L)),4.); r.directSpecular+=C*lit*(vec3(.017)*s1+m.diffuseColor*(.34*s2+.45*bk))*dwAO*(dwMat==4?dwSheen:.3); return; }
  float d=saturate(nl); if(dwFuzz>0.){ float w=.12; d=max(0.,(nl+w)/((1.+w)*(1.+w))); }
  r.directDiffuse+=C*d*m.diffuseColor*.31831*(1.-dwMet); vec3 f0=mix(vec3(.04),m.diffuseColor*3.,dwMet); r.directSpecular+=C*dwSpec(N,V,L,m.roughness,1.)*mix(vec3(dwSpec(N,V,L,m.roughness,.04)/max(dwSpec(N,V,L,m.roughness,1.),1e-5)),f0,dwMet);
  if(dwFuzz>0.){ float g=pow(1.-saturate(dot(N,V)),3.5); r.directSpecular+=C*m.diffuseColor*g*dwFuzz*.16*saturate(nl*.7+.3); }
}
#undef RE_Direct
#define RE_Direct RE_Direct_DW
`;
const BUMP = /* glsl */`
vec3 dwBump(vec3 pos,vec3 N,float h,vec2 nm,vec2 uv){ vec3 sx=dFdx(pos),sy=dFdy(pos),r1=cross(sy,N),r2=cross(N,sx); float det=dot(sx,r1); vec2 dh=clamp(vec2(dFdx(h),dFdy(h)),-.004,.004); vec3 g=sign(det)*(dh.x*r1+dh.y*r2); vec3 oo=abs(det)*N-g; vec3 o=dot(oo,oo)>1e-24?normalize(oo):N;
  vec2 ux=dFdx(uv),uy=dFdy(uv); vec3 T=r1*ux.x+r2*uy.x,B=r1*ux.y+r2*uy.y; float md=max(dot(T,T),dot(B,B)); if(md>1e-24){ float s=inversesqrt(md); T*=s; B*=s; dwTan=B; if(dot(nm,nm)>0.){ T*=sign(det); B*=sign(det); o=normalize(o+T*nm.x+B*nm.y); } } return o; }
vec3 dwWeave(vec3 pos,vec3 N,vec3 o,vec2 nm,vec2 uv){ vec3 sx=dFdx(pos),sy=dFdy(pos),r1=cross(sy,N),r2=cross(N,sx); vec2 ux=dFdx(uv),uy=dFdy(uv); vec3 T=r1*ux.x+r2*uy.x,B=r1*ux.y+r2*uy.y; float md=max(dot(T,T),dot(B,B)); if(md<1e-24) return o; float s=inversesqrt(md)*sign(dot(sx,r1)); return normalize(o+(T*nm.x+B*nm.y)*s); }
`;
// Stumps: the inside of the body is drawn as if it were the flat cut itself. The view ray is taken back into the rest shape of the bone and meets the plane of the cut there.
const g3 = a => `vec3(${a.map(x => x.toFixed(5)).join(',')})`;
const CAP = (S, B) => /* glsl */`
vec3 dwCapN;
${QUAT}${BONES(...B.bones)}
vec3 dwCap(){
  vec4 h0=dyr(0,vWho.x),h1=dyr(1,vWho.x),ps=dyr(2,vWho.x),hl=dyr(3,vWho.x),lo=hd(17),hi=hd(18),e=hd(19); vec4 c1=vec4(-h1.xyz,h1.w); vec3 dir=normalize((vec4(-vViewPosition,0.)*viewMatrix).xyz), ro=qr(c1,cameraPosition-h0.xyz)/h0.w, rd=qr(c1,dir); float best=1e9; vec3 c=vec3(.16,.012,.010); dwCapN=normalize(vViewPosition); dwMat=0; dwRough=.3; dwAO=.55; dwCav=1.; dwH=0.; dwOil=.6; dwThin=0.; dwCurv=.4; dwFuzz=0.; dwMet=0.; dwNrm=vec2(0.);
  for(int k=0;k<10;k++){ int l=k%5; float a=k<5?(l==4?e.y:hi[l]):(l==4?e.x:lo[l]); if(a<-8.||a>8.) continue; float side=l==0||l==2?-1.:1.; vec3 C,ax; int b; float br;
    if(l<2){ ax=${g3(S.arm)}; ax.z*=side; C=${g3(S.sh)}; C.z*=side; C+=ax*a; b=a<.3?${B.ua}[l]:${B.fa}[l]; br=a<.3?.0125:.0095; } else if(l<4){ ax=vec3(0.,-1.,0.); C=vec3(-.004,.93-a,.094*side); b=a<.5?${B.th}[l-2]:${B.sh}[l-2]; br=a<.5?.017:.014; } else { ax=vec3(0.,1.,0.); C=vec3(-.022,1.5+a,0.); b=${B.neck}; br=.017; }
    if(k>=5) ax=-ax; vec4 q; vec3 tr; bn(b,ps,hl,q,tr); q=vec4(-q.xyz,q.w); vec3 o=qr(q,ro-tr),d=qr(q,rd); float dn=dot(d,ax); if(dn>-.02) continue; float t=dot(C-o,ax)/dn; vec3 h=o+d*t, r=h-C; if(t<0.||t>best||length(r)>(l==4?.10:.115)) continue; best=t;
    vec4 n1=nz4(h*vec3(160.)+9.),n2=nz4(h*480.); float R=length(r)*(1.+(n1.x-.5)*.16); vec3 m=mix(vec3(.34,.026,.022),vec3(.56,.075,.055),n2.x*.6+n1.y*.4); m=mix(m,vec3(.66,.36,.22),smoothstep(.62,.75,n1.z)*.35); // muscle in bundles with pale sheaths between
    float bone=1.-smoothstep(br*.92,br,R), mar=1.-smoothstep(br*.50,br*.58,R); if(l==1||l==0||l>1&&l<4){ if(a>(l<2?.3:.5)){ vec3 r2=r-vec3(0.,0.,.020*side); float R2=length(r2)*(1.+(n1.y-.5)*.2); bone=max(bone,1.-smoothstep(.0068,.0075,R2)); } }
    m=mix(m,vec3(.86,.72,.56)*(.8+.3*n2.y),bone); m=mix(m,vec3(.42,.07,.04),mar); float bl=smoothstep(.45,.75,n1.w+.15*n2.z)*(1.-bone*.6); c=mix(m,vec3(.20,.008,.007),bl*.5); dwRough=mix(.42,.20,bl); dwH=0.; dwAO=1.; dwCapN=normalize((viewMatrix*vec4(qr(h1,qr(vec4(-q.xyz,q.w),ax)),0.)).xyz+((n1.xyz-.5)*.26+(n2.xyz-.5)*.12)*(1.-bone*.7)); dwCapN=normalize(mix(dwCapN,normalize(vViewPosition)+(viewMatrix*vec4(0.,.6,0.,0.)).xyz,.55)); }
  if(uGore<.75) c=vec3(.035,.022,.022); return c;
}
`;
// Turned to stone: one grained grey block from the feet up, whatever it was before. Folds, seams and the features stay as relief and shade; no gloss, no light under the skin.
const STONE = /* glsl */`
void dwStone(inout vec3 c){
  float s=hd(21).x; if(s<1.5) return; s-=2.; float id=fract(vMix.z*7.13)*61.; vec3 p=vRest,o=vec3(id,id*1.7,id*.6); mat3 R1=mat3(.36,.48,-.8,-.8,.6,0.,.48,.64,.6), R2=mat3(.6,0.,.8,.64,.6,-.48,-.48,.8,.36); // turned lattices: no pattern follows an axis; every person has other ones
  vec4 A=.62*nz4(R1*p*9.+o)+.38*nz4(R2*p*17.3+o.zxy), B=.62*nz4(R2*p*37.+o)+.38*nz4(R1*p*71.+o.yzx), C=.6*nz4(R1*p*173.+o)+.4*nz4(R2*p*331.+o), D=nz4(R2*p*610.+o); float f=smoothstep(-.03,.03,s*2.15-.12-p.y-(A.x-.5)*.22-(B.x-.5)*.07); if(f<=0.) return;
  float l=dot(c,vec3(.3,.5,.2)), rel=clamp(.80+.42*smoothstep(.0,.30,l),.7,1.2), fp=length(fwidth(p)); // metres a pixel covers: everything finer than it can carry fades out
  float n1=smoothstep(.0030,.0010,fp), n2=smoothstep(.0008,.00025,fp), fine=smoothstep(.008,.002,fp), pit=smoothstep(.635,.72,C.x)*n1, w1=.010+fp*3., w2=.016+fp*8., c1=abs(A.x+(B.w-.5)*.26-.5), c2=abs(B.x+(C.z-.5)*.20-.5), vein=smoothstep(.040,.0,abs(A.y+(B.y-.5)*.28-.5))*.5;
  float crack=max((1.-smoothstep(w1*.35,w1,c1))*smoothstep(.46,.58,A.w),(1.-smoothstep(w2*.35,w2,c2))*smoothstep(.54,.64,A.y)*.8*fine);
  // weathered: grey with cooler and darker patches where the rain runs, coarse grain, pits, and a net of fine cracks (lines where two slow noises cross their middle)
  vec3 g=mix(vec3(.225,.232,.240),vec3(.275,.272,.262),smoothstep(.38,.62,A.z)); g*=.66+.36*B.z+.55*(C.y-.5)*n1+.50*(D.x-.5)*n2+.34*smoothstep(.42,.60,A.w*.6+B.y*.4); g=mix(g,vec3(.34,.345,.34),vein*.35); g=mix(g,g*vec3(.80,.86,.74),smoothstep(.56,.70,A.y*.6+C.w*.4)*.5);
  g*=.56*rel*mix(.45,1.,clamp(dwCav,0.,1.)); g*=1.-.45*pit; g*=1.-.62*crack; if(vWho.y==2){ float r=length(vTx.y<.5?vTx-vec2(.704,.293):vTx-vec2(.293,.707)); g*=1.-.35*smoothstep(.055,.045,r)-.20*smoothstep(.012,.0,abs(r-.112)); } g*=1.-.4*hd(4).w;
  c=mix(c,g,f); if(f>.5){ dwMat=11; if(vWho.y==4) dwH*=.010*smoothstep(.0012,.0003,fp); /* relief comes from differences between pixels: only what is several of them wide may have any, or it falls apart into squares */ dwH+=((C.x-.5)*.0011-pit*.0009)*smoothstep(.0010,.0004,fp)+(D.y-.5)*.0004*smoothstep(.00028,.0001,fp)-crack*.0010*smoothstep(.004,.001,fp); dwRough=mix(clamp(.80+.30*(B.y-.5)+.16*(C.z-.5)+.10*crack,.62,.97),.42,hd(4).w); dwOil=0.; dwThin=0.; dwFuzz=0.; dwMet=0.; dwFine=vec2(0.); dwCurv=0.; dwAO=mix(dwAO,1.,.15); }
}
`;
export function patch(s, U, NX, S, B, depth, cap) {
  Object.assign(s.uniforms, U); const pre = 'vec3 pP,pN; person(pP,pN);', V = s => s.replace('#include <common>', '#include <common>\n' + VERT(NX, S, B));
  s.vertexShader = (cap ? '#define DW_CAPS\n' : '') + V(s.vertexShader);
  if (depth) { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', pre + ' vec3 transformed=pP;').replace('#include <project_vertex>', '#include <project_vertex>\n if(dwGone) gl_Position=vec4(uintBitsToFloat(0x7fc00000u));'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS).replace('#include <clipping_planes_fragment>', 'float dwE; if(cutAway(dwE)) discard; if(vWho.y==4&&hd(2).w>0.&&vRest.y>hd(2).w) discard; if(vWho.y==4&&texture(tHair,vec3(vTx,float(vWho.z))).g<.5) discard;'); return; }
  s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', pre + ' vec3 objectNormal=pN;').replace('#include <begin_vertex>', 'vec3 transformed=pP;');
  s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n { vec4 q=mvPosition; q.xyz*=1.-min(aB.z*.255*(fract(iSlot)>.1?2.5:1.)/max(length(q.xyz),.05),.2); gl_Position.zw=(projectionMatrix*q).zw*vec2(gl_Position.w/(projectionMatrix*q).w,1.); gl_Position.w=mvPosition.z*projectionMatrix[2][3]+projectionMatrix[3][3]; if(dwGone) gl_Position=vec4(uintBitsToFloat(0x7fc00000u)); }');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS).replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + LIGHT)
    .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + FRAG_SURF + BUMP + STONE + '\n#ifndef DW_HAIR\n' + WOUND + '\n#endif\n')
    .replace('#include <clipping_planes_fragment>', 'float dwEdge; if(cutAway(dwEdge)) discard; if(vMix.y>.995) discard;')
    .replace('#include <color_fragment>', `diffuseColor.rgb=surface();
#ifdef DW_HAIR
      { float hat=hd(2).w; if(hat>0.&&vWho.y==4&&vRest.y>hat) discard; vec4 ht=texture(tHair,vec3(vTx,float(vWho.z))); float al=ht.g; float w=max(length(dFdx(vTx)),length(dFdy(vTx)))*1024.; al*=1.+max(0.,log2(max(w,1.)))*.28; if(vWho.y==5) al*=.80; else if(vWho.y==6) al*=vWho.z==uLashM?.55:.85; float th=fract(52.9829189*fract(dot(gl_FragCoord.xy+float(int(uTime*60.)%16)*5.588,vec2(.06711056,.00583715)))); if(vWho.y==4){ bool curl=vTx.x>.876; vec3 hp=vRest; if(hd(21).z>15.5&&hp.x>-.092&&hp.y>1.55){ curl=false; vec3 e=hp-vec3(-.108,1.69,0.); float el=length(e); e/=max(el,1e-4); hp=vec3(atan(e.z,e.y)*.075,el,e.x*.03); } dwLock=nz4(hp*(curl?vec3(230.):vec3(150.,26.,150.))+vMix.z*9.); vec4 fine=nz4(hp*(curl?vec3(700.):vec3(620.,95.,620.))); dwLock.w=fine.x; float rim=1.-abs(dot(normalize(vNormal),normalize(vViewPosition))); al*=1.-smoothstep(.50,.95,rim)*smoothstep(.25,.75,fine.y*.65+dwLock.z*.35)*.95; al=min(al,1.-smoothstep(.72,1.,rim)*.55); // the outline dissolves into strands
        al*=1.-.75*smoothstep(.10,.42,vTintA.g)*smoothstep(.50,.74,fine.w)*smoothstep(.02,.3,1.-vTx.y); // pale hair: broad locks fall apart into strands
        if(vRest.y>1.66&&vRest.x>.03&&vMix.w<.06) al*=smoothstep(.0,.45,ht.g*(.55+.9*fine.z)); }
      if(hd(21).x>1.5&&vWho.y==4) al=ht.g*2.2; /* carved, not strand by strand */ if(al<mix(.10,.92,th)) discard; float sd=ht.r*2.; bool loose=vWho.z==uStrand; float hao=loose?1.:vMix.x; float lt=vWho.y==4?smoothstep(.10,.42,vTintA.g):0.; diffuseColor.rgb=vTintA.rgb*mix(mix(.55,.80,lt),mix(1.15,1.05,lt),clamp(sd*.6,0.,1.))*(vWho.y==4?mix(mix(.35,.60,lt),1.,hao):1.); /* pale hair lets light through: less contrast from lock to lock */ dwH=(ht.r-.5)*.5; float pale=vWho.y==4?smoothstep(.10,.42,vTintA.g):0.; if(vWho.y==4){ float root=smoothstep(.0,.11,length(vRest-vec3(-.02,1.785,0.))); diffuseColor.rgb*=mix(.55,1.,root)*mix(.62+.76*dwLock.y,.86+.28*dwLock.y,pale)*mix(vec3(1.),vec3(1.16,1.02,.86),dwLock.z*mix(.8,.35,pale))*mix(.80+.40*dwLock.w,.74+.52*dwLock.w,pale); diffuseColor.rgb*=1.+.35*smoothstep(1.58,1.42,vRest.y); } dwRough=.55; dwAO=mix(.35,1.,hao); dwNrm=vec2(0.); if(vWho.y!=4){ dwAO=.8; diffuseColor.rgb=vWho.y==6?vec3(.016,.011,.009):min(vTintA.rgb*.7,vec3(.085,.070,.058))+vec3(.012,.008,.006); } if(vWho.y==4&&((uCrop>>vWho.z)&1)==1){ dwSheen=.16; vec4 q=nz4(vRest*vec3(700.,240.,700.)),q2=nz4(vRest*vec3(170.,60.,170.)); diffuseColor.rgb=vTintA.rgb*(.50+.55*q.x+.35*q2.y)*mix(.55,1.,clamp(sd*.6,0.,1.)); }
        { float we=hd(4).w, fr=hd(21).x; diffuseColor.rgb*=1.-.5*we; dwRough=mix(dwRough,.30,we*.8); if(fr>.01&&fr<1.5){ vec4 fq=nz4(vRest*90.), f2=nz4(vRest*vec3(520.,160.,520.)); float m=clamp(fr*1.35-.45+.6*fq.x+.35*smoothstep(1.55,1.78,vRest.y)*fr+(f2.x-.5)*.7,0.,1.)*smoothstep(0.,.2,fr); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.68,.76,.82)*(.75+.4*f2.y),m*.85); dwRough=mix(dwRough,.7,m); } } } // rime in the hair, wet hair is darker
#else
      dwWounds(diffuseColor.rgb,dwEdge);
#endif
      dwStone(diffuseColor.rgb);`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(dwRough,.05,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=dwMet;')
    .replace('#include <normal_fragment_maps>', '#ifndef DW_HAIR\n if(dwMat==10||dwMat==1){ vec3 dwG=cross(dFdx(vViewPosition),dFdy(vViewPosition)); if(dot(dwG,normal)<-.35*length(dwG)){ normal=-normal; diffuseColor.rgb*=.55; } } /* the inside of a coat or vest */\n#endif\n if(vWho.y==4&&vWho.z==uStrand) normal*=faceDirection; dwSmoothN=normal; normal=dwBump(-vViewPosition,normal,dwMat>=4&&dwMat<=6?0.:dwH,dwNrm,vTx); if(dwMat==10) normal=dwWeave(-vViewPosition,dwSmoothN,normal,dwFine,vTg.xy); if(dwMat==4) dwTan=vTx.x>.876?normalize(nz4(vRest*310.).xyz-.5+vec3(1e-4)):normalize(vTg+vec3(1e-5));')
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      vec4 dwRm=vRm.xyxy; float dwIn=floor(dwRm.y)/255., dwDay=fract(dwRm.y), dwOpen=1.-dwIn;
      { vec3 dc=max(material.diffuseColor,vec3(.004)),sk=reflectedLight.indirectDiffuse/dc; reflectedLight.indirectDiffuse=dc*mix(sk,dot(sk,vec3(.30,.52,.18))*vec3(1.05,1.,.93),(dwMat==0?.55:.50)*(1.-uDark)); // not at night: post/light.js takes the blue of the night out itself
#if defined(DW_HAIR) && NUM_DIR_LIGHTS > 0
        if(vWho.y==4) reflectedLight.indirectDiffuse+=material.diffuseColor*directionalLights[0].color*.045*dwOpen*smoothstep(.10,.42,vTintA.g); // sun that comes through pale hair
#endif
        if(dwIn>0.){ /* in a room: sky light through its openings and its lamps, as on the furniture (ship/material.js), not the open air */ vec3 nw=inverseTransformDirection(normal,viewMatrix), up=(viewMatrix*vec4(0.,1.,0.,0.)).xyz; bool shop=dwRm.x<0.; vec3 E=(shop?uAmbR*dwDay*(1.9+.4*nw.y)+(uSunR*max(uSunD.y,0.)*.055+uAmbR*.10)*vec3(1.,.90,.76)*(1.-dwDay)*(.8-.3*nw.y):uAmbR*vec3(1.08,1.,.88)*dwDay*(.45+.10*nw.y))+(uSunR*max(uSunD.y,0.)*(.085-.035*nw.y)+uAmbR*(.17+.08*nw.y))*smoothstep(.3,.7,dwDay)*step(0.,dwRm.x), C;
          if(dwRm.x<0.) C=vec3(1.,.965,.90)*(uDark*1.85+.13)*-dwRm.x; else C=vec3(1.,.74,.46)*dwRm.x*1.5*mix(.75,.34,uDark); E+=dwRm.x<0.?C*(.58+.26*nw.y):C*(.44+.26*nw.y)+vec3(1.,.80,.58)*.30*min(dwRm.x*1.4,1.)*mix(.75,.34,uDark); if(!shop) E=mix(E,dot(E,vec3(.30,.55,.15))*vec3(1.05,1.,.92),.4); /* the eye gets used to lamp light: skin would be orange */ if(dwMat==0) E=mix(E,vec3(dot(E,vec3(.30,.55,.15))),.35)*mix(vec3(1.10,1.27,1.42),vec3(1.08,1.16,1.22),uDark);
          reflectedLight.indirectDiffuse=reflectedLight.indirectDiffuse*dwOpen+dc*E*dwIn; reflectedLight.directSpecular+=reflectedLight.indirectSpecular*dwDay*.5*dwIn; reflectedLight.indirectSpecular*=dwOpen; /* none of it left: post/light.js reads from it how much open sky a place sees */ reflectedLight.directSpecular+=C*dwIn*dwSpec(normal,normalize(vViewPosition),normalize(up+normalize(vViewPosition)*.35),max(material.roughness,.3),.035)*dwCav; }
      } // the ground and everything round a person sends light too, not the blue sky alone
      { float ao=dwAO; vec3 aoc=vec3(ao); if(dwMat==0){ aoc=pow(vec3(ao),vec3(.62,.86,.95)); reflectedLight.indirectSpecular*=.62+.5*dwOil; reflectedLight.indirectDiffuse*=vec3(1.10,.99,.92); } if(dwMat>=4&&dwMat<=6){ reflectedLight.indirectSpecular*=.16; reflectedLight.indirectDiffuse*=vec3(1.12,1.,.80); } reflectedLight.indirectDiffuse*=aoc; float nv=saturate(dot(normal,normalize(vViewPosition))); reflectedLight.indirectSpecular*=clamp(pow(nv+ao,exp2(-16.*dwRough-1.))-1.+ao,0.,1.)*dwCav; }`)
    .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb=min(max(gl_FragColor.rgb,vec3(0.)),vec3(4000.)); if(!(dot(gl_FragColor.rgb,vec3(1.))>=0.)) gl_FragColor.rgb=vec3(0.); gl_FragColor.a=gl_FragColor.a>=2.?-gl_FragColor.a:.25;');
  if (cap) s.fragmentShader = s.fragmentShader.replace('void main() {', CAP(S, cap) + 'void main() {').replace('if(vMix.y>.995) discard;', '').replace('diffuseColor.rgb=surface();', 'diffuseColor.rgb=dwCap();').replace('dwWounds(diffuseColor.rgb,dwEdge);', '').replace('if(vWho.y==4&&vWho.z==uStrand) normal*=faceDirection; dwSmoothN=normal; normal=', 'normal=dwCapN; dwSmoothN=normal; vec3 dwUnused=');
}
// Wounds are places in the rest shape: centre, radius, kind, age and flow; two texels each. Soaked cloth spreads and runs down.
const WOUND = /* glsl */`
void dwWounds(inout vec3 c,float edge){
  int n=int(hd(9).w+.5); float g=uGore; vec3 p=vRest; bool cloth=vWho.y==1||vWho.y==10||vWho.y==7; bool skin=vWho.y==0; float seed=vMix.z; float blood=0.,deep=0.,flesh=0.,fat=0.,bone=0.,burn=0.,bruise=0.,hole=0.;
  if(edge<.05){ float e=1.-smoothstep(0.,.05,edge); if(g>.75){ blood=max(blood,smoothstep(.25,.8,e+.4*(vnoise3(p*60.)-.5))); flesh=max(flesh,skin?smoothstep(.86,.95,e):0.); } else c*=1.-.6*e; }
  int base=${HDR}; if(n==0&&edge>=.05) return; vec3 pr=mat3(.36,.48,-.80,-.80,.60,0.,.48,.64,.60)*p; pr+=(nz4(pr*24.).xyz-.5)*.012; vec4 A=nz4(pr*61.),B=nz4(pr*190.),C=nz4(pr*29.+3.1);
  for(int i=0;i<n;i++){ vec4 a=texelFetch(tWho,ivec2(base+i*2,vWho.x),0),b=texelFetch(tWho,ivec2(base+i*2+1,vWho.x),0); int kd=int(b.x); float amt=fract(b.x)*1.01, soak=b.y, dep=b.z, dry=b.w; vec3 d=p-a.xyz; float R=max(a.w,.002), dd=length(d); if(dd>R*3.+soak+.02) continue;
    int ch=i&3; float nz=R<.02?A[ch]:C[ch], nf=R<.02?B[ch]:A[(i+1)&3]; float e=dd/R*(1.+(nz-.5)*.7+(nf-.5)*.35);
    if(kd==0||kd==1){ float k=kd==1?1.4:1.; float h=1.-smoothstep(.45*k,.62*k,e); hole=max(hole,h); deep=max(deep,1.-smoothstep(.15,.5*k,e)); flesh=max(flesh,1.-smoothstep(.55*k,.95*k,e)); bruise=max(bruise,(1.-smoothstep(.8,2.4,e))*.7); }
    else if(kd==2||kd==5){ vec3 ax=normalize(vec3(sin(dry*0.+float(i)*2.4+seed*9.),.6,cos(float(i)*1.7))); float al=dot(d,ax), ac=length(d-ax*al)*(1.+(nf-.5)*.6); float wd=R*.16*sqrt(max(0.,1.-al*al/(R*R))); if(kd==5) wd*=1.8; float k=1.-smoothstep(wd*.75,wd*1.05,ac); hole=max(hole,1.-smoothstep(wd,wd*1.3,ac)); flesh=max(flesh,k); deep=max(deep,1.-smoothstep(wd*.2,wd*.7,ac)); fat=max(fat,(1.-smoothstep(wd*1.02,wd*1.25,ac))*(1.-k)); bruise=max(bruise,.5*(1.-smoothstep(wd*1.5,wd*5.,ac))*step(abs(al),R*1.1)); }
    else if(kd==3){ float k=1.-smoothstep(.55,1.05,e); burn=max(burn,k*amt); } else if(kd==4){ bruise=max(bruise,(1.-smoothstep(.2,1.2,e))*amt); } else { float k=(1.-smoothstep(.6,1.05,e))*smoothstep(.35,.6,B.w*.6+A.z*.4); flesh=max(flesh,k*.55*amt); bruise=max(bruise,.4*(1.-smoothstep(.6,1.3,e))); }
    // blood: a soaked patch in cloth, runs on skin
    if(soak>.001){ float dn=max(0.,a.y-p.y), sd=length(d.xz); if(cloth){ float s=soak*(.90+(C[ch]-.5)*.34+(A[(i+2)&3]-.5)*.16+(B[ch]-.5)*.07); float q=length(vec3(d.x,d.y*(d.y<0.?.55:1.25),d.z)); blood=max(blood,(1.-smoothstep(s*.86,s,q))*(.86+.14*smoothstep(s*.70,s*.9,q))); } else if(skin){ float s=min(soak,R*2.2); blood=max(blood,(1.-smoothstep(s*.6,s,dd*(1.+(nf-.5)*.8)))*.95); float run=soak*2.6; float wob=(C[ch]-.5)*.012; float ln=abs(dot(d,normalize(vec3(-a.z,0.,a.x+1e-4)))+wob); float w=.0035+.004*soak*4.; float k=(1.-smoothstep(w*.6,w,ln))*step(0.,dn)*(1.-smoothstep(run*.8,run,dn))*step(sd,R+.05+dn*.25); blood=max(blood,k); } }
  }
  vec3 fresh=vec3(.165,.0050,.0045), old=vec3(.060,.0075,.0055);
  if(g<.25) return;
  if(skin){ if(bruise>.01){ float m=bruise*(.6+.8*(vnoise3(p*70.)-.2)); c=mix(c,c*vec3(.46,.24,.40),clamp(m,0.,.85)); }
    if(burn>.01){ float n1=vnoise3(p*120.),n2=vnoise3(p*46.); vec3 raw=mix(vec3(.42,.075,.055),vec3(.30,.10,.07),n1); vec3 ch=vec3(.022,.016,.014); c=mix(c,raw,smoothstep(.12,.45,burn)); c=mix(c,ch,smoothstep(.55,.95,burn+(n2-.5)*.6)); dwRough=mix(dwRough,.34,burn*.8); dwH+=(n1-.5)*.0009*burn; dwOil*=1.-burn; }
    if(g>.75){ if(fat>.01) c=mix(c,vec3(.62,.40,.20),fat*.8); if(flesh>.01){ float fb=vnoise3(p*vec3(420.,140.,420.)); c=mix(c,mix(vec3(.24,.018,.014),vec3(.36,.05,.035),fb),flesh); dwRough=mix(dwRough,.22,flesh); dwH-=.0012*flesh; dwH+=(fb-.5)*.0004*flesh; } if(deep>.01) c=mix(c,vec3(.030,.002,.002),deep); } else c=mix(c,vec3(.05,.02,.02),max(flesh,deep)*.8); }
  else if(cloth){ if(hole>.01){ c=mix(c,vec3(.012,.004,.004),hole*.92); } if(burn>.01){ float n2=vnoise3(p*46.); c=mix(c,vec3(.016,.013,.012),smoothstep(.1,.6,burn+(n2-.5)*.5)); } }
  if(blood>.01&&g>.75){ vec3 b=fresh; if(cloth){ vec3 q=mix(vec3(.078,.0034,.0028),vec3(.040,.0032,.0026),smoothstep(.86,1.,blood)); c=mix(c,q*(.45+.55*min(1.,dot(c,vec3(.6)))+.0*c),smoothstep(0.,.8,blood)*.97); dwRough=mix(dwRough,.42,blood*.8); dwFuzz*=1.-blood; } else { c=mix(c,b,blood*.93); dwRough=mix(dwRough,.16,blood); dwOil=max(dwOil,blood); dwH+=blood*.0004; } }
}
`;
