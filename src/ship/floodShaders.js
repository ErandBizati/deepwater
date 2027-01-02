// GLSL for the water inside ships (floodView.js): surfaces, jets and spray, wall films, floating litter, water on the lens.
import { AERIAL_GLSL, DEPTH_GLSL } from '../core/glsl.js';
// per-room data texture: rows = rooms, texels 0..3 body matrix, 4 = on (1 grid, 2 plane), cell size, open to the sky, oil share, 5 = mean level (world), share of the floor under water, 6 = grid origin and size, 7 = first cell, unrest, floor, 8 = ceiling, lamp light, daylight, mean depth
const ROOM = /* glsl */`
uniform highp sampler2D uRoomT;
mat4 roomM(int r){ return mat4(texelFetch(uRoomT,ivec2(0,r),0),texelFetch(uRoomT,ivec2(1,r),0),texelFetch(uRoomT,ivec2(2,r),0),texelFetch(uRoomT,ivec2(3,r),0)); }`;
const BEND = /* glsl */`
uniform vec4 uBend[33]; uniform vec4 uBendR;
vec3 bend(vec3 p){ if(uBendR.w<.5) return p; float s=clamp((p.x-uBendR.x)*uBendR.y,0.,31.999); int i=int(s); float f=s-float(i); vec3 a=uBend[max(i-1,0)].xyz,b=uBend[i].xyz,c=uBend[i+1].xyz,e=uBend[min(i+2,32)].xyz;
  vec3 k1=.5*(c-a),k2=a-2.5*b+2.*c-.5*e,k3=.5*(e-a)+1.5*(b-c),v=b+f*(k1+f*(k2+f*k3)),g=(k1+f*(2.*k2+3.*f*k3))*uBendR.y; float cs=cos(v.z),sn=sin(v.z),y=p.y-uBendR.z,z=p.z; p.y=uBendR.z+y*cs-z*sn; p.z=y*sn+z*cs; y=p.y-uBendR.z; return p+vec3(-g.x*y-g.y*p.z,v.x,v.y); }`;
// what the finished opaque picture says about the light here: rooms, lamps, fire and daylight all come out of it
const SCENE = /* glsl */`
uniform sampler2D uScene; uniform sampler2D uSceneD; uniform float uHas; uniform vec2 uResolution;
vec3 around(vec2 uv,float r){ vec2 a=vec2(uResolution.y/uResolution.x,1.)*r; vec3 s=vec3(0.); const vec2 k[6]=vec2[6](vec2(1.,.3),vec2(-.8,.7),vec2(.2,-1.),vec2(-.5,-.4),vec2(.5,.9),vec2(0.));
  for(int i=0;i<6;i++) s+=sqrt(min(textureLod(uScene,clamp(uv+k[i]*a,.002,.998),0.).rgb,vec3(30.))); s/=6.; return s*s; }`;
export const SURF_VS = /* glsl */`
precision highp float; precision highp int;
${ROOM} ${BEND}
#ifdef PLANE
attribute float aR;
#else
attribute vec4 aC; attribute vec4 aB; uniform highp sampler2D uCA,uCB; uniform float uMix;
vec4 cell(float id){ int n=int(id+.5); ivec2 p=ivec2(n&255,n>>8); return mix(texelFetch(uCA,p,0),texelFetch(uCB,p,0),uMix); }
#endif
varying vec3 vL,vW,vNo; varying vec4 vF; flat varying vec4 vI; flat varying vec3 vUp; flat varying int vR;
void main(){ vec2 gr=vec2(0.);
#ifdef PLANE
  int R=int(aR+.5); vec3 p=position; vF=vec4(2.,0.,0.,.12);
#else
  int R=int(position.z+.5); vec3 p=vec3(position.x,0.,position.y);
#endif
  vR=R; vI=texelFetch(uRoomT,ivec2(4,R),0); if(vI.x<.5){ gl_Position=vec4(2.,2.,2.,1.); return; }
#ifndef PLANE
  if(vI.x>1.5){ gl_Position=vec4(2.,2.,2.,1.); return; } // this room is drawn as a tilted plane now
  float W=0.,e=0.,n=0.,dm=0.; vec4 s=vec4(0.); vec2 ew[4]=vec2[4](vec2(0.),vec2(0.),vec2(0.),vec2(0.)); for(int i=0;i<4;i++){ if(aC[i]<0.) continue; vec4 c=cell(aC[i]); c.w=max(c.w,0.); float w=c.x+1e-4; e+=w*(aB[i]+c.x); W+=w; s+=c; n+=1.; dm=max(dm,c.x); ew[i]=vec2(aB[i]+c.x,c.x>.003?1.:0.); }
  for(int k=0;k<2;k++){ vec2 a=ew[k*2],b=ew[k*2+1],c=ew[k],d=ew[k+2]; gr.x+=(b.x-a.x)*a.y*b.y; gr.y+=(d.x-c.x)*c.y*d.y; } gr*=.5/vI.y;
  s/=max(n,1.); p.y=e/W; vF=vec4(s.x,s.yz,s.w); if(n<.5){ gl_Position=vec4(2.,2.,2.,1.); return; }
  if(dm<.003){ vec4 lv=texelFetch(uRoomT,ivec2(5,R),0); mat4 m=roomM(R); float fl=1e6,y=(lv.x-m[3].y-m[0].y*p.x-m[2].y*p.z)/max(m[1].y,.3); for(int i=0;i<4;i++) if(aC[i]>=0.) fl=min(fl,aB[i]);
    if(fl>y+.03){ p.y=y; vF.x=mix(-.3,.7,lv.y); } else { p.y=fl; vF.x=-.02; } } // dry: under a boiler or a plinth the surface simply runs on, a dry floor ends it
  p.y=clamp(p.y,texelFetch(uRoomT,ivec2(7,R),0).z-.05,texelFetch(uRoomT,ivec2(8,R),0).x); // no point leaves its room, however far the hull leans
#endif
  mat4 M=roomM(R); vL=p; 
#ifdef PLANE
  vNo=vec3(0.,1.,0.);
#else
  vNo=mat3(M)*vec3(-gr.x,1.,-gr.y);
#endif
  vUp=vec3(M[0].y,M[1].y,M[2].y); vec4 w=M*vec4(bend(p),1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w;
}`;
// patterns shared by the surface and by the light it throws on walls and ceiling. The noise only bends lines and mixes, it never draws patches
const PATT = /* glsl */`
uniform sampler2D uNoise; uniform float uTime;
float rip(vec2 p,float l){ return textureLod(uNoise,p,l).r; }
float net(vec2 p,float t,float l){ float a=rip(p*.23+t*vec2(.017,.011),l),b=rip(p*.21+vec2(.37,.11)-t*vec2(.013,-.018),l),c=rip(p*.47+vec2(.7,.2)+t*vec2(-.021,.016),l),d=rip(p*.43-t*vec2(.019,.012),l); float m=1.-smoothstep(0.,.13,abs(a-b)),n=1.-smoothstep(0.,.11,abs(c-d)); return m*m*(.55+.9*n)+n*n*.35; } // caustic net: bright lines where two moving fields meet
const vec2 LAMP=vec2(4.2,3.4);`;
export const SURF_FS = /* glsl */`
precision highp float; precision highp int;
uniform mat4 projectionMatrix; uniform vec3 uCamPos,uSunColor,uSkyAmbient; uniform samplerCube uEnvCube; uniform sampler2D uHW; uniform vec4 uOrg; uniform int uSteps; uniform float uPower; uniform vec4 uCut;
${AERIAL_GLSL} ${DEPTH_GLSL} ${SCENE} ${PATT} ${ROOM}
varying vec3 vL,vW,vNo; varying vec4 vF; flat varying vec4 vI; flat varying vec3 vUp; flat varying int vR;
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
float hull(vec2 q){ ivec2 s=textureSize(uHW,0); vec2 g=vec2((q.x-uOrg.x)/uOrg.z,(q.y-uOrg.y)/uOrg.w)-.5; ivec2 i=ivec2(floor(g)),m=s-1; vec2 f=g-vec2(i);
  return mix(mix(texelFetch(uHW,clamp(i,ivec2(0),m),0).r,texelFetch(uHW,clamp(i+ivec2(1,0),ivec2(0),m),0).r,f.x),mix(texelFetch(uHW,clamp(i+ivec2(0,1),ivec2(0),m),0).r,texelFetch(uHW,clamp(i+ivec2(1,1),ivec2(0),m),0).r,f.x),f.y); }
// ripples: real little waves (each length has its own speed), bent by slow noise so they never look ruled, carried by the current in two overlapping phases
vec2 waves(vec2 p,vec2 fl,float px,float h,float en,float rough){
  vec2 s=vec2(0.); const vec4 K[8]=vec4[8](vec4(.96,.28,2.9,1.),vec4(-.55,.83,4.3,.9),vec4(.21,-.98,6.1,.85),vec4(-.86,-.51,8.7,.7),vec4(.68,.73,12.9,.6),vec4(-.17,.98,19.,.5),vec4(.90,-.44,28.,.42),vec4(-.70,.71,41.,.34));
  for(int k=0;k<2;k++){ float ph=fract(uTime*.6+float(k)*.5),w=1.-abs(2.*ph-1.); vec2 q=p-fl*(ph-.5)*1.6; vec2 wp=(vec2(rip(q*.11+uTime*.006,0.),rip(q*.13+.4-uTime*.005,0.))-.5)*2.6+(vec2(rip(q*.41+.2,0.),rip(q*.37+.7,0.))-.5)*.55;
    for(int i=0;i<8;i++){ vec4 K0=K[i]; float kk=K0.z,om=sqrt((9.81*kk+7.4e-5*kk*kk*kk)*tanh(kk*max(h,.01))),f=K0.w*(i<3?1.:mix(.8,1.6,rough))*smoothstep(1.9,.5,kk*px); if(f<=0.) continue; float a=dot(K0.xy,q+wp*(.35+.65/(1.+float(i))))*kk-om*uTime+float(i)*2.4; s+=w*K0.xy*f*(cos(a)+.35*cos(2.*a+.8)); } }
  return s*en*.36; }
void main(){
  if(abs(vL.z)>hull(vL.xy)-.04||dot(uCut.xyz,vW)+uCut.w<0.) discard;
  vec2 uv=gl_FragCoord.xy/uResolution; vec3 V=uCamPos-vW; float dist=length(V); V/=dist; float zW=viewZ(gl_FragCoord.z),l=clamp(log2(dist*.6),0.,6.),px=dist/(uResolution.y*.9)/max(abs(dot(V,vUp)),.12);
  float sp=length(vF.yz),h=max(vF.x,0.),tur=clamp(vF.w*.8+max(sp-1.,0.)*.12,0.,1.); vec2 fl=vF.yz;
  float rag=(rip(vL.xz*.33-fl*.02,l)-.5)*.045+(rip(vL.xz*1.3,l)-.5)*.02,thin=vF.x+rag; if(thin<.003) discard; float edge=smoothstep(.003,.012,thin); vec3 gN=normalize(vNo); float flatN=min(gN.y,abs(normalize(cross(dFdx(vW),dFdy(vW))+1e-9).y)),flat1=smoothstep(.55,.88,flatN); float keep=smoothstep(.35,.75,h+(rip(vL.xz*.9,l)-.5)*1.3); edge*=max(flat1,keep); if(edge<.01) discard; // ragged front; a film on a steep part of the hull is not a surface
  vec2 rp=waves(vL.xz,fl,px,h,(.05+.035*min(sp,2.5)+.30*tur)*smoothstep(0.,.14,h),clamp(sp*.3+tur,0.,1.));
  vec3 N=normalize(gN-vec3(rp.x,0.,rp.y)); bool under=dot(gN,V)<0.; if(under&&dot(vUp,uCamPos-vW)+h<-.05) discard; // never seen through its own deck from the room below
  if(under) N=-N; float nv=max(dot(N,V),.02);
  vec3 E=around(uv,clamp(1.6/zW,.03,.3)); 
  // looking in: the bent picture of what lies below, tinted by the water in between; the floor carries the light net
  vec2 off=(viewMatrix*vec4(N-(under?-gN:gN),0.)).xy*vec2(uResolution.y/uResolution.x,1.)*clamp(h*2.,0.,1.)*.6/max(zW,1.); vec2 ru=clamp(uv+off,.001,.999); float d=viewZ(textureLod(uSceneD,ru,0.).r); { float d0=viewZ(textureLod(uSceneD,uv,0.).r),k=smoothstep(0.,.35,d-zW); ru=mix(uv,ru,k); d=k<.01?d0:viewZ(textureLod(uSceneD,ru,0.).r); if(d<zW+.01){ ru=uv; d=d0; } }
  vec3 refr=textureLod(uScene,ru,0.).rgb; float geo=clamp((d-zW)*dist/zW,0.,60.),path=geo; if(!under&&h<.6) path=min(path,h*1.6/nv+.01);
  float oil=vI.w; if(!under&&oil<.5){ vec3 fp=vL; vec4 r8=texelFetch(uRoomT,ivec2(8,vR),0); float c=net(vL.xz-V.xz*min(path,2.),uTime*2.2,l+.5); float k=smoothstep(.02,.2,h)*exp(-h*.55)*(.25+.75*max(r8.z,.5*r8.y)); refr*=mix(.60,.60+.62*c,k); } // wet things are darker
  vec3 ext=mix(vec3(.80,.47,.55)*(1.+1.3*tur),vec3(26.,38.,60.),oil),alb=mix(vec3(.036,.056,.050)+vec3(.10,.115,.11)*tur,vec3(.010,.006,.003),oil); vec3 T=under?vec3(1.):exp(-ext*path);
  vec3 body=refr*T+alb*E*2.1*(1.-T);
  // mirror: march through the depth buffer; off the screen it is the ceiling with its lamps, or the sky where there is no roof
  float F=.02+.98*pow(1.-nv,5.); if(under){ float k=1.-1.77*(1.-nv*nv); F=k<0.?1.:mix(.02,1.,pow(1.-sqrt(k),5.)); }
  vec3 R=reflect(-V,N); if(!under&&dot(R,gN)<.02) R=normalize(R+gN*(.04-dot(R,gN))); vec3 P=(viewMatrix*vec4(vW,1.)).xyz,D=(viewMatrix*vec4(R,0.)).xyz; vec3 mir=E*.5; 
  if(vI.z>.5) mir=textureLod(uEnvCube,vec3(R.x,abs(R.y),R.z),2.).rgb; else if(!under&&F>.02){ mat3 m=mat3(roomM(vR)); vec3 rl=R*m; vec4 r8=texelFetch(uRoomT,ivec2(8,vR),0); if(rl.y>.04){ vec3 q=vL+rl*((r8.x-.1-vL.y)/rl.y); vec2 lp=(fract(q.xz/LAMP)-.5)*LAMP; float w=.05+px*2.; mir=mix(mir,E*.35,.5)+vec3(1.,.78,.5)*(1.-smoothstep(.17-w*.5,.17+w,length(lp)))*r8.y*uPower*2.6*exp(-.05*length(q.xz-vL.xz)); } }
  if(uHas>.5&&F>.02){ float s=.12+.25*ign(gl_FragCoord.xy),q=0.,g=zW*.02+.16; for(int i=0;i<uSteps;i++){ vec3 Q=P+D*s; if(Q.z>-.4) break; vec4 c=projectionMatrix*vec4(Q,1.); vec2 t=c.xy/c.w*.5+.5; if(any(lessThan(t,vec2(0.)))||any(greaterThan(t,vec2(1.)))) break;
      float z=viewZ(textureLod(uSceneD,t,0.).r),b=-Q.z-z; if(b>0.){ if(b<g*2.2+.3){ float a=q,e=s; for(int k=0;k<5;k++){ float m=(a+e)*.5; Q=P+D*m; c=projectionMatrix*vec4(Q,1.); t=c.xy/c.w*.5+.5; z=viewZ(textureLod(uSceneD,t,0.).r); if(-Q.z>z) e=m; else a=m; } vec2 ed=smoothstep(vec2(0.),vec2(.08),t)*smoothstep(vec2(0.),vec2(.08),1.-t); mir=mix(mir,textureLod(uScene,t,0.).rgb,ed.x*ed.y); break; } }
      q=s; g*=1.32; s+=g; } }
  vec3 col=mix(body,min(mir,vec3(60.)),F*(1.-.35*tur));
  float sun=vI.z*pow(max(dot(R,uSunDir),0.),900.)*40.; col+=uSunColor*sun*F;
  if(oil<.5&&vF.w>.03){ // foam: a thread net that drifts with the water, opens up and dissolves as it ages; only where it is fresh does it close
    float f=clamp(vF.w,0.,1.),m=0.; vec2 fa=fl*min(1.,1.1/max(sp,.01)); /* a fast sheet would shear the pattern into hatching */ for(int k=0;k<2;k++){ float ph=fract(uTime*.66+float(k)*.5),w=1.-abs(2.*ph-1.); vec2 q=vL.xz-fa*(ph-.5)*1.5+float(k)*vec2(5.1,2.7); vec2 wq=q+(vec2(rip(q*.31,l),rip(q*.29+.6,l))-.5)*.8;
      float a=1.-smoothstep(0.,.16,abs(rip(wq*.52,l)-rip(wq*.47+.31,l))),b=1.-smoothstep(0.,.18,abs(rip(wq*1.45+.2,l)-rip(wq*1.33+.55,l))),c=rip(wq*3.7,l); m+=w*(a*.66+b*.36+(c-.5)*.10); }
    float cov=smoothstep(1.02-f*1.02,1.34-f*.92,m+.10)*smoothstep(.06,.30,f); vec3 Ef=mix(E,vec3(dot(E,vec3(.3,.6,.1))),.75)+uSkyAmbient*.08*texelFetch(uRoomT,ivec2(8,vR),0).z; col=mix(col,Ef*(1.75+.85*m)*vec3(.98,.99,1.),cov*edge*(under?.45:.88)*smoothstep(.03,.16,f)*smoothstep(.02,.16,h)*max(smoothstep(.80,.96,flatN),keep)); }
  gl_FragColor=vec4(applyAerial(col,uCamPos,vW),edge);
}`;
// ---- what water does to the room around it: light net on walls and ceiling, dark shining wet floor ahead of the front. Drawn as the inside of the room's box;
// blending is result = rgb + picture * a
export const GLOW_VS = /* glsl */`
precision highp float; precision highp int; ${ROOM} attribute float iR; uniform vec4 uRay; uniform mat4 uCamM; flat varying int vR;
void main(){ int R=int(iR+.5); vR=R; vec4 a=texelFetch(uRoomT,ivec2(6,R),0),b=texelFetch(uRoomT,ivec2(7,R),0),c=texelFetch(uRoomT,ivec2(8,R),0); float dx=texelFetch(uRoomT,ivec2(4,R),0).y; vec3 lo=vec3(a.x,b.z,a.y)-.2,hi=vec3(a.x+a.z*dx,c.x,a.y+a.w*dx)+.2; gl_Position=projectionMatrix*viewMatrix*roomM(R)*vec4(mix(lo,hi,position+.5),1.); }`;
export const GLOW_FS = /* glsl */`
precision highp float; precision highp int; uniform vec3 uCamPos; uniform vec4 uRay; uniform mat4 uCamM; uniform highp sampler2D uCA,uCB; uniform float uMix; ${DEPTH_GLSL} ${SCENE} ${PATT} ${ROOM} flat varying int vR;
uniform mat4 projectionMatrix;
vec4 cellAt(ivec2 i,vec4 g,float s){ i=clamp(i,ivec2(0),ivec2(g.zw)-1); int n=int(s+.5)+i.x+int(g.z)*i.y; ivec2 p=ivec2(n&255,n>>8); return mix(texelFetch(uCA,p,0),texelFetch(uCB,p,0),uMix); }
void main(){ vec2 uv=gl_FragCoord.xy/uResolution; float z=viewZ(textureLod(uSceneD,uv,0.).r); if(z>90.) discard; vec3 rd=mat3(uCamM)*vec3((uv*2.-1.)*uRay.xy+uRay.zw,-1.),W=uCamPos+rd*z; mat4 M=roomM(vR); vec3 L=(W-M[3].xyz)*mat3(M);
  vec4 g=texelFetch(uRoomT,ivec2(6,vR),0),b=texelFetch(uRoomT,ivec2(7,vR),0),c=texelFetch(uRoomT,ivec2(8,vR),0),lv=texelFetch(uRoomT,ivec2(5,vR),0); float dx=texelFetch(uRoomT,ivec2(4,vR),0).y; vec3 dX=dFdx(L),dY=dFdy(L),n=normalize(cross(dX,dY)+1e-9);
  if(L.x<g.x-.12||L.z<g.y-.12||L.x>g.x+g.z*dx+.12||L.z>g.y+g.w*dx+.12||L.y<b.z-.3||L.y>c.x+.25) discard; if(dot(n,rd*mat3(M))>0.) n=-n; vec3 pic=textureLod(uScene,uv,0.).rgb,add=vec3(0.); float mul=1.,up=W.y-lv.x,l=clamp(log2(z*.6),0.,5.);
  if(n.y>.6){ vec2 q=(L.xz-g.xy)/dx-.5; ivec2 i=ivec2(floor(q)); vec2 f=q-vec2(i); f=f*f*(3.-2.*f); vec4 c0=cellAt(i,g,b.x),c1=cellAt(i+ivec2(1,0),g,b.x),c2=cellAt(i+ivec2(0,1),g,b.x),c3=cellAt(i+1,g,b.x);
    vec4 w=vec4(c0.x>.003?1.:max(-c0.w,0.),c1.x>.003?1.:max(-c1.w,0.),c2.x>.003?1.:max(-c2.w,0.),c3.x>.003?1.:max(-c3.w,0.)); float wet=mix(mix(w.x,w.y,f.x),mix(w.z,w.w,f.x),f.y); wet+=(rip(L.xz*.33,l)-.5)*.9+(rip(L.xz*1.3,l)-.5)*.35; float k=smoothstep(.30,.42,wet)*smoothstep(.6,.05,L.y-b.z-.1); if(k<=0.) discard;
    mul=mix(1.,.60,k); vec3 v=normalize(-rd),nw=mat3(M)*n; nw=normalize(nw+vec3(rip(L.xz*1.9,l)-.5,0.,rip(L.zx*1.9+.3,l)-.5)*.05); vec3 r=reflect(-v,nw); vec4 t=projectionMatrix*viewMatrix*vec4(W+r*2.2,1.); vec2 tu=clamp(t.xy/t.w*.5+.5,.002,.998); float F=.03+.6*pow(1.-max(dot(nw,v),0.),4.); add+=textureLod(uScene,tu,1.).rgb*F*k; }
  else { float k=exp(-max(up,0.)*.33)*smoothstep(.05,.45,lv.y)*smoothstep(.02,.22,c.w)*step(-.02,up)*smoothstep(18.,9.,z); vec2 q=n.y<-.6?L.xz:vec2(abs(n.x)>abs(n.z)?L.z:L.x,up*.8+.3*sin(L.x+L.z)); float s=net(q*.8,uTime*(1.6+b.y*1.5),l+.3); add+=pic*s*k*(.55+.9*min(b.y,1.)); 
    if(n.y>-.6){ float band=smoothstep(.42,.0,up+(rip(vec2(q.x*.21,uTime*.01),0.)-.5)*.5)*step(-.05,up)*lv.y; mul=mix(1.,.66,band); } if(k<.01&&mul>.99) discard; }
  gl_FragDepth=textureLod(uSceneD,uv,0.).r; /* it lies on what it lights: the sea in front of it hides it */ gl_FragColor=vec4(add,mul); }`;
// ---- jets: a stream through each hole, with drops torn off it, splash and mist where it lands. One instance per stream -----
const JET = /* glsl */`
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; attribute vec4 iD; // origin,room | velocity,half width | end time,seed,half thickness,water in it 0..1 | width axis, kind (0 stream, 1 spray from a crack, 2 bubbles)
uniform float uTime;
float h1(float n){ return fract(sin(n*12.9898)*43758.547); }`;
export const JET_VS = /* glsl */`
precision highp float; precision highp int; ${ROOM} ${BEND} ${JET}
varying vec4 vQ; varying vec3 vW,vN; flat varying vec4 vS; flat varying float vO;
void main(){ vO=iD.y; mat4 M=roomM(int(iA.w+.5)); vec3 g=-9.81*vec3(M[0].y,M[1].y,M[2].y); float t=position.y*iC.x; vec3 v=iB.xyz+g*t,c=iA.xyz+iB.xyz*t+.5*g*t*t,T=normalize(v),X=vec3(iD.x,0.,iD.z),W=normalize(X-T*dot(X,T)+1e-4),H=cross(T,W);
  float a=position.x*6.2831853,sq=sqrt(length(iB.xyz)/max(length(v),.5)),wob=sin(t*17.-uTime*23.+iC.y*40.+a*2.)*.10+sin(t*41.-uTime*47.+a*3.+iC.y)*.07; float br=smoothstep(0.,1.2,t);
  float w=iB.w*(sq+br*.35)*(1.+wob*(.4+br*2.)),h=iC.z*(sq+br*.9)*(1.+wob*(.6+br*2.4)); if(iD.w>.5){ w=iB.w*.35+t*length(iB.xyz)*.24; h=.006+t*.035; } vec3 p=c+W*cos(a)*w+H*sin(a)*h; vN=mat3(M)*normalize(W*cos(a)/max(w,.02)+H*sin(a)/max(h,.02));
  vec4 q=M*vec4(bend(p),1.); vW=q.xyz; vQ=vec4(position.x*(2.+4.*min(iB.w+iC.z,2.)),t,position.y,br); vS=vec4(iC.y,iC.w,iD.w,iC.x); gl_Position=iD.w>1.5||iC.x<=0.?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*q; }`;
export const JET_FS = /* glsl */`
precision highp float; uniform float uTime; uniform vec3 uCamPos; uniform sampler2D uNoise; ${AERIAL_GLSL} ${DEPTH_GLSL} ${SCENE}
uniform vec3 uSkyAmbient; varying vec4 vQ; varying vec3 vW,vN; flat varying vec4 vS; flat varying float vO;
void main(){ vec2 uv=gl_FragCoord.xy/uResolution; vec3 V=normalize(uCamPos-vW),N=normalize(vN); float nv=abs(dot(N,V)); float fan=vS.z>.5?1.:0.; vec2 q=vec2(vQ.x*mix(.13,.62,fan)+vS.x,vQ.y*mix(.55,.35,fan)-uTime*.95);
  float n=textureLod(uNoise,q,0.).r,m=textureLod(uNoise,q*vec2(2.7,1.9)+.3,0.).r,st=n*.6+m*.55; float hole=smoothstep(.30+.34*vQ.w+fan*.10,.62+.2*vQ.w+fan*.14,st); vec3 E=around(uv,.06)*1.15+uSkyAmbient*.22*max(vO,0.)*exp(-vQ.y*1.1);
  vec2 o=(viewMatrix*vec4(N,0.)).xy*.02+vec2(n-.5,m-.5)*.05; vec3 bg=textureLod(uScene,clamp(uv+o,0.,1.),0.).rgb; float air=clamp(.38+vQ.w*.6+smoothstep(.42,.72,st)*.75,0.,1.); float F=.03+.6*pow(1.-nv,4.);
  vec3 col=mix(bg*vec3(.80,.90,.90),E*vec3(1.45,1.56,1.6)*(.55+.75*st),air*.92)+E*F*1.2+E*pow(st,6.)*1.8; if(vO<0.){ col=vec3(.012,.007,.004)*E+E*(F*.8+.10*pow(st,5.)); hole=max(hole,.75); } float a=mix(1.,hole,max(.35+.6*vQ.w,fan*.96))*smoothstep(.02,.4,nv+(st-.62)*(.5+vQ.w))*(1.-smoothstep(.86,1.,vQ.z)*.6)*mix(1.,1.-.40*vQ.z,fan); if(a<.01) discard; gl_FragColor=vec4(applyAerial(col,uCamPos,vW),a*.94); }`;
// ---- a breach: one heavy tongue of water with a rounded lip that falls, meets the floor or the pool and rolls over itself -----
export const TONGUE_VS = /* glsl */`
precision highp float; precision highp int; ${ROOM} ${BEND} ${JET} uniform sampler2D uNoise;
varying vec4 vQ; varying vec3 vW,vN; varying vec4 vE; flat varying vec4 vS; flat varying float vO;
float nz(float x,float y,float l){ return textureLod(uNoise,vec2(x,y),l).r-.5; }
// every bump belongs to the water that left the hole at time e, so it falls and stretches with it; iD.w 3 = lands in a room and rolls over, 3.5 = plunges into the sea
vec3 at(vec2 u,out float roll,out float t,out float e){ mat4 M=roomM(int(iA.w+.5)); vec3 up=vec3(M[0].y,M[1].y,M[2].y),g=-9.81*up; bool crude=iD.y<-.5,sea=iD.w>3.25; float Te=max(iC.x,.10),str=iC.z; vec3 AX=vec3(iD.x,0.,iD.z),Dh=normalize(iB.xyz); float a=u.x*6.2831853,ca=cos(a),sa=sin(a); vec2 se=vec2(sign(ca)*pow(abs(ca),.55),sign(sa)*pow(abs(sa),.8));
  float s=sea?u.y:min(u.y/.6,1.); roll=sea?0.:max(u.y-.6,0.)/.4; t=mix(-.10/max(length(iB.xyz)*.12,.3),Te*(sea?1.16:1.),s); float tp=max(t,0.),age=smoothstep(.05,1.,tp/Te); vec3 v=iB.xyz+g*tp,c=iA.xyz+iB.xyz*t+.5*g*tp*tp,T=normalize(v),H=normalize(cross(T,AX)); if(dot(H,up)<0.) H=-H; e=uTime-tp-roll*.8;
  float sq=length(iB.xyz)/max(length(v),.5),lip=exp(-tp*7.),sd=iC.y,nB=nz(ca*.10+sd,e*.22+sa*.05,2.5),nM=nz(ca*.24+sd*3.,e*.62+sa*.12,1.5),nF=nz(ca*.60+sd*5.,e*1.5+sa*.3,.5),eL=nz(sign(ca)*.31+sd*7.,e*(crude?.85:.42),2.),eF=nz(sign(ca)*.17+sd*2.,e*1.4,1.); if(roll>0.) nF*=.4;
  float w,h; if(crude){ float gl=1.+nz(sd*4.,e*.16,2.)*1.5*smoothstep(0.,.25,tp/Te); w=iB.w*pow(sq,.80)*(.75+.25*gl)*(1.+(eL*2.2+eF*1.3)*(.12+.85*age)); h=str*(sq+.10*lip)*gl; c+=(AX*nz(sd,e*.12,2.)+H*nz(sd+.4,e*.14,2.)*.5)*iB.w*1.5*age; } // oil: necks down as it speeds up, gulps as the tank draws breath
  else { w=iB.w*pow(sq,.22)*(1.+(eL*.8+eF*.9)*(.06+.55*age)); h=str*(mix(sq,1.,.35)+.12*lip); }
  if(roll>0.){ float L=min(1.1,str*5.)+str*3.2+min(.10,str*.4)*length(v); vec3 d=normalize(Dh-up*dot(Dh,up)); c+=d*L*(roll-.28*roll*roll); H=normalize(mix(H,up,smoothstep(0.,.35,roll))); h=mix(h,str*(.95+.45*sin(3.14*min(roll*1.25,1.)))*sqrt(max(1.-roll*roll,0.)),smoothstep(0.,.3,roll)); w*=1.+.45*roll; if(crude) h*=mix(1.,.16,smoothstep(0.,.5,roll)); }
  float amp=crude?.16+.70*age*(1.-roll):.18+.80*age*(1.-.55*smoothstep(0.,.3,roll)),big=nB*1.3+nM*(crude?.7:1.5)+nF*(crude?.15:1.0);
  vec3 p=c+AX*se.x*w*(1.+nM*.25*amp)+H*(se.y*h*clamp(1.+big*amp*1.5,.3,1.75)); if(!crude) p+=(H*nM+AX*nF*.6)*(.10+.12*str)*age; if(roll>0.) p+=up*h*.25*roll; return p; }
void main(){ float r0,t0,r1,t1,e0,e1; vec2 u=position.xy; if(iD.w<2.5||iC.x<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 p=at(u,r0,t0,e0),q=at(vec2(u.x+.02,u.y),r1,t1,e1),k=at(vec2(u.x,min(u.y+.015,1.)),r1,t1,e1); mat4 M=roomM(int(iA.w+.5)); vec3 n=cross(q-p,k-p); vec3 AX=vec3(iD.x,0.,iD.z),ctr=.5*(at(vec2(.25,u.y),r1,t1,e1)+at(vec2(.75,u.y),r1,t1,e1)); if(dot(n,p-ctr)<0.) n=-n; vN=mat3(M)*normalize(n+1e-6);
  float ca=cos(u.x*6.2831853); vE=vec4(sign(ca)*pow(abs(ca),.55),e0,clamp(t0/max(iC.x,.10),0.,1.1),iD.w); vec4 w=M*vec4(bend(p),1.); vW=w.xyz; vQ=vec4(dot(p-iA.xyz,AX),t0,r0,u.y); vS=vec4(iC.y,iC.w,iC.z,iC.x); vO=iD.y; gl_Position=projectionMatrix*viewMatrix*w; }`;
export const TONGUE_FS = /* glsl */`
precision highp float; uniform float uTime; uniform vec3 uCamPos,uSkyAmbient,uSunColor; uniform sampler2D uNoise; uniform samplerCube uEnvCube; ${AERIAL_GLSL} ${DEPTH_GLSL} ${SCENE} varying vec4 vQ; varying vec3 vW,vN; varying vec4 vE; flat varying vec4 vS; flat varying float vO;
float nn(vec2 p){ return textureLod(uNoise,p,0.).r; }
void main(){ bool crude=vO<0.; float fall=clamp(vE.z,0.,1.),e=vE.y,x=vQ.x,sd=vS.x,big=smoothstep(.10,.6,vS.z),d1=1.-vE.x*vE.x;
  // the sheet tears from its edges inward: strings in oil, scraps and drops in water. Cut out, not faded, so what flies behind stays visible
  float s1=nn(vec2(x*(crude?.55:.34)+sd,e*(crude?.34:.30))),s2=nn(vec2(x*(crude?.95:1.15)+sd*2.,e*(crude?.30:.85))),tear=(crude?.98*smoothstep(.15,1.,fall):(.55*smoothstep(.10,.9,fall)+.25*vQ.z)*mix(1.,.5,big))*(1.-.55*vQ.z);
  if(d1<tear*smoothstep(.36,.66,s1*.55+s2*.45+(crude?.04:0.))) discard; if(crude&&vQ.z<=0.&&s1*.6+s2*.4>.80-.17*fall) discard;
  vec2 uv=gl_FragCoord.xy/uResolution; vec3 V=normalize(uCamPos-vW),N=normalize(vN); if(!gl_FrontFacing) N=dot(N,V)<0.?-N:N; vec2 q=vec2(x*.21+sd,e*.42); float a=nn(q),b=nn(q*vec2(2.6,1.9)+.31),c=nn(q*vec2(6.1,4.3)+.7),h=.012;
  vec3 X=normalize(dFdx(vW)+1e-6),Y=normalize(cross(N,X)); if(crude){ vec2 k=vec2(x*.09+sd,e*.11); N=normalize(N+X*(textureLod(uNoise,k+vec2(.012,0.),1.).r-textureLod(uNoise,k-vec2(.012,0.),1.).r)*1.7+Y*(textureLod(uNoise,k+vec2(0.,.012),1.).r-textureLod(uNoise,k-vec2(0.,.012),1.).r)*1.4); }
  else { vec2 q2=q*vec2(2.6,1.9)+.31,q3=q*vec2(6.1,4.3)+.7; float r=.45+fall+vQ.z; N=normalize(N+(X*(nn(q+vec2(h,0.))-a)+Y*(nn(q+vec2(0.,h))-a))*7.*r+(X*(nn(q2+vec2(h,0.))-b)+Y*(nn(q2+vec2(0.,h))-b))*5.*r+(X*(nn(q3+vec2(h,0.))-c)+Y*(nn(q3+vec2(0.,h))-c))*2.4*r); }
  float nv=clamp(dot(N,V),.03,1.);
  vec3 E=around(uv-vec2(0.,.10),.10); { float lE=dot(E,vec3(.3,.6,.1)),mE=dot(uSkyAmbient,vec3(.3,.6,.1))*(vE.w>3.25&&!crude?.62:.30)+.02; if(vE.w>3.25&&!crude) E=max(E,uSkyAmbient*.5); /* outside it hangs in daylight, not in a room */ E*=min(1.,mE/max(lE,1e-4)); } float thick=vS.z*2.*nv; vec2 o=(viewMatrix*vec4(N,0.)).xy*.05; vec3 bg=min(textureLod(uScene,clamp(uv+o,.002,.998),0.).rgb,uSkyAmbient*1.2+.1),ext=vec3(.85,.48,.55); vec3 sky=max(vO,0.)*(uSkyAmbient*.30+uSunColor*.012); float st=a*.55+b*.3+c*.25;
  float core=exp(-fall*2.6)*(1.-smoothstep(0.,.2,vQ.z)); vec3 glow=(E*1.2+sky*exp(-max(vQ.y,0.)*1.3)*vec3(.55,1.,.95))*vec3(.07,.115,.105)*(1.+2.2*(1.-nv)); vec3 col=bg*exp(-ext*thick*1.4)+glow*(1.-exp(-ext*thick*2.2))*1.8; // heavy green glass at the hole, lit from behind
  vec3 grey=vec3(dot(E,vec3(.3,.6,.1))); vec3 milk=mix(E,grey,.45)*vec3(.78,.93,.93)*(.45+.45*st)+sky*.10; col=mix(col,milk,(1.-core)*.62*smoothstep(.04,.35,vS.z)); // further on it is full of fine air and scatters light
  float F=.02+.5*pow(1.-nv,5.); col=mix(col,E+sky*.2,F);
  float m1=nn(vec2(x*.62+sd+(b-.5)*.12,e*.26)),m2=nn(vec2(x*2.1+sd*3.+(a-.5)*.2,e*.80)),m3=nn(vec2(x*5.2+sd,e*2.6)),str=m1*.42+m2*.34+m3*.24; // long streaks of white, broken up finely
  float grow=.07+.46*pow(fall,.7)*mix(.7,1.,big)+.42*smoothstep(0.,.25,vQ.z)+.16*(1.-d1)*fall+(vE.w>3.25?.40*big*smoothstep(.02,.45,fall):0.),air=smoothstep(.76-grow,.93-grow*.95,str+(c-.5)*.16); vec3 foam=(mix(E,grey,.75)*vec3(2.35,2.3,2.2)+sky*.22*exp(-max(vQ.y,0.))+uSkyAmbient*.035)*(.62+.62*str+.35*(c-.5))*(.72+.28*clamp(N.y+.4,0.,1.)); col=mix(col,foam,air*.95);
  float al=1.-smoothstep(.40,1.,vQ.z+(str-.4)*1.1); al*=smoothstep(0.,.22+.25*fall,nv+(str-.4)*.6*fall)*vS.y; float dz=viewZ(textureLod(uSceneD,uv,0.).r)-viewZ(gl_FragCoord.z); al*=smoothstep(0.,.15,dz+.02);
  if(crude){ vec3 R=reflect(-V,N),sk=vO<-1.5?textureLod(uEnvCube,vec3(R.x,abs(R.y),R.z),4.).rgb:E*1.6; vec3 amb=vO<-1.5?uSkyAmbient:E; float thin=smoothstep(.45,.0,d1)*fall; col=mix(vec3(.013,.009,.006),vec3(.030,.014,.005),thin*.7)*amb*(.6+.8*st)+sk*(vO<-1.5?vec3(.50,.48,.46):vec3(1.))*(.011+.17*pow(1.-nv,4.)); if(vO<-1.5) col+=uSunColor*pow(max(dot(R,uSunDir),0.),420.)*.35; // crude: brown-black and glossy, amber where it is stretched thin
    al=(vE.w>3.25?1.:1.-smoothstep(.70,1.,vQ.z))*vS.y*smoothstep(0.,.08,dz+.05); } if(al<.02) discard; gl_FragColor=vec4(applyAerial(col,uCamPos,vW),al); }`;
// what a tongue throws off: drops torn from its edges, the burst where it lands, a low white boil. Shares DROP_FS
export const SPRAY_VS = /* glsl */`
precision highp float; precision highp int; ${ROOM} ${BEND} ${JET}
varying vec2 vQ; varying float vA; varying float vK; varying vec3 vW; flat varying float vO;
void main(){ float id=position.z,s0=h1(id+iC.y*71.3),s1=h1(id*1.9+iC.y*23.7+2.),s2=h1(id*2.7+iC.y*17.1+5.),s3=h1(id*3.7+iC.y*9.3+8.); vO=iD.y; vK=0.; vA=0.; vQ=position.xy; vW=vec3(0.); gl_Position=vec4(2.,2.,2.,1.); if(iC.x<=0.) return; bool crude=iD.y<-.5,sea=iD.w>3.25; mat4 M=roomM(int(iA.w+.5)); vec3 up=vec3(M[0].y,M[1].y,M[2].y),g=-9.81*up,AX=vec3(iD.x,0.,iD.z); float Te=max(iC.x,.1),str=clamp(iC.z,.03,1.2),v0=length(iB.xyz); vec3 vE=iB.xyz+g*Te,end=iA.xyz+iB.xyz*Te+.5*g*Te*Te,H=normalize(cross(vE,AX)); if(dot(H,up)<0.) H=-H; vec3 fw=iB.xyz-up*dot(iB.xyz,up); fw/=max(length(fw),.01);
  vec3 p,v; float r,a=1.,st=1.; float L0=Te*1.15,side=s1<.5?-1.:1.;
  if(id<110.){ float ph=fract(uTime/L0+s0),t=ph*L0,t1=Te*(.05+.75*s2*s2),dt=max(t-t1,0.); if(t<t1) return; float vv=length(iB.xyz+g*t1),nk=crude?pow(v0/max(vv,.5),.8):1.; vec3 c=iA.xyz+iB.xyz*t1+.5*g*t1*t1+(s3<.6?AX*side*iB.w*nk*(.75+.3*s3):AX*(s1*2.-1.)*iB.w*nk+H*str*.8); v=iB.xyz*(.9+.2*s3)+g*t1+(AX*side*(s3<.6?1.:.2)*(.15+.9*s2)+H*(s3-.3)*1.2)*(crude?.45:1.+.12*v0); p=c+v*dt+.5*g*dt*dt; v+=g*dt; r=crude?.010+.030*s3*s3:.004+.014*s1*s1*s3+.008*s3*s3*str; a=smoothstep(0.,.04,dt); st=1.+min(length(v)*(crude?.28:.22),crude?3.2:2.6); }
  else if(id<185.){ float L=.40+.55*s3,ph=fract(uTime/L+s0),t=ph*L,an=s1*6.283,k=(sea?1.5:1.1+.22*length(vE))*(.35+.9*s2)*(crude?.8:1.); vec3 o=AX*cos(an)*1.0+fw*(sin(an)*.8+.45); v=o*k+up*k*(.55+.9*s3); p=end+AX*(s2*2.-1.)*iB.w*.9+fw*str*(s0*1.4)+up*str*.4+v*t+.5*g*t*t; v+=g*t; r=crude?.008+.022*s0*s0:.004+.015*s0*s0*(.5+str); a=(1.-ph*ph)*(crude?.9:1.); st=1.+min(length(v)*.2,1.6); }
  else if(sea){ float L=.8+1.1*s3,ph=fract(uTime/L+s0),an=s1*6.283; p=end+(AX*cos(an)+fw*sin(an))*(iB.w*(.35+.5*s2)+ph*(.5+1.3*s2)); v=vec3(0.); r=(crude?.05+.13*s3*s3:.12+.2*s3)*smoothstep(0.,.2,ph); a=(1.-smoothstep(.75,1.,ph))*.9; vK=crude?2.:3.; }
  else { if(crude) return; float L=.45+.5*s3,ph=fract(uTime/L+s0); p=end+AX*(s1*2.-1.)*iB.w*(1.+.5*ph)+fw*str*(s2*2.2+ph*1.6)+up*(str*(.15+.7*s3)+ph*(.25+.35*str)); v=vec3(0.); r=(.10+.34*str)*(.55+.9*ph)*(.6+.7*s0); a=.85*sin(ph*3.1416)*smoothstep(.05,.35,str)*min(1.,iC.w*1.5); vK=3.; }
  vec4 w=M*vec4(bend(p),1.); vW=w.xyz; vec3 vv=(viewMatrix*vec4(mat3(M)*v,0.)).xyz; vec4 e=viewMatrix*w; float z=max(-e.z,.4),px=z/(projectionMatrix[1][1]*600.),r2=max(vK<.5?min(r,z*.011):r,px*.8); vQ=position.xy; a*=vK>.5?smoothstep(1.4,3.4,z):min(1.,r/r2*1.5)*smoothstep(.4,.9,z); vec2 dv=length(vv.xy)>.2?normalize(vv.xy):vec2(0.,1.);
  e.xy+=(dv*position.y*st+vec2(-dv.y,dv.x)*position.x)*r2; vA=a; if(a>.004) gl_Position=projectionMatrix*e; }`;
export const DROP_VS = /* glsl */`
precision highp float; precision highp int; ${ROOM} ${BEND} ${JET}
varying vec2 vQ; varying float vA; varying float vK; varying vec3 vW; flat varying float vO;
void main(){ vO=iD.y; float id=position.z,s0=h1(id+iC.y*91.7),s1=h1(id*1.7+iC.y*37.1+3.),s2=h1(id*2.3+iC.y*11.9+7.),s3=h1(id*3.1+iC.y*5.3+1.); mat4 M=roomM(int(iA.w+.5)); vec3 up=vec3(M[0].y,M[1].y,M[2].y),g=-9.81*up; float Te=max(iC.x,.08),str=clamp(iB.w+iC.z,.03,1.4); vec3 AX=vec3(iD.x,0.,iD.z),H=normalize(cross(iB.xyz+up*.01,AX)+1e-4);
  vec3 p,v; float r,a=1.; vK=0.; vec3 end=iA.xyz+iB.xyz*Te+.5*g*Te*Te; bool bub=iD.w>1.5&&iD.w<2.5,crk=iD.w>.5&&iD.w<1.5;
  if(bub){ float L=.7+s3*1.1,ph=fract(uTime/L+s0); p=iA.xyz+AX*(s1*2.-1.)*iB.w+iB.xyz*(1.-exp(-ph*3.))*.35+up*ph*L*.9+vec3(s2-.5,s0-.5,s3-.5)*(.2+ph*.9)*str*1.6; v=up; r=(.012+.035*s2*s2)*(1.+str); a=ph<Te?.7:0.; vK=2.; }
  else if(id<26.){ float L=Te*(1.+.15*s3),ph=fract(uTime/L+s0),t=ph*L; vec3 sp=(vec3(s1,s2,s3)-.5)*(crk?2.6:1.1)*(.5+.10*length(iB.xyz)); v=iB.xyz*(.86+.2*s2)+sp+g*t; p=iA.xyz+AX*(s1*2.-1.)*iB.w+H*(s2*2.-1.)*iC.z+(iB.xyz*(.86+.2*s2)+sp)*t+.5*g*t*t; r=.005+.017*s3*s3*s3*(.4+str); a=smoothstep(0.,.08,ph); }
  else if(id<48.){ float L=.35+.4*s3,ph=fract(uTime/L+s0),t=ph*L,an=s1*6.283,k=(1.+2.6*s2)*sqrt(str+.1); vec3 X=normalize(cross(up,vec3(.31,.2,.93))),Z=cross(X,up); vec3 u=(X*cos(an)+Z*sin(an))*k*.6+up*k*(.6+.8*s3); v=u+g*t; p=end+AX*(s2*2.-1.)*iB.w+(X*cos(an)+Z*sin(an))*str*.4+u*t+.5*g*t*t; r=.005+.013*s0*s0*(.5+str); a=1.-ph; if(crk&&id>32.) a=0.; }
  else { float L=.9+s3*.8,ph=fract(uTime/L+s0); p=end+AX*(s2*2.-1.)*iB.w+vec3(s1-.5,0.,s2-.5)*str*(1.+2.*ph)+up*(.1+ph*(.5+str*.7)); v=vec3(0.); r=str*(.35+.8*ph); a=.17*sin(ph*3.1416)*smoothstep(.06,.5,str)*iC.w; vK=1.; if(crk) a=0.; if(iD.w>2.5){ a*=1.7; r*=1.3; } }
  vec4 w=M*vec4(bend(p),1.); vW=w.xyz; vec3 vv=(viewMatrix*vec4(mat3(M)*v,0.)).xyz; vec4 e=viewMatrix*w; float z=max(-e.z,.5),px=z/(projectionMatrix[1][1]*600.); float r2=max(vK<.5?min(r,z*.011):r,px*.9); a*=vK==1.?smoothstep(1.4,3.4,z):min(1.,r/r2*1.4)*smoothstep(.45,.9,z); vec2 dv=length(vv.xy)>.2?normalize(vv.xy):vec2(0.,1.); float st=vK<.5?1.+min(length(vv.xy)*.35,3.5):1.;
  e.xy+=(dv*position.y*st+vec2(-dv.y,dv.x)*position.x)*r2; vQ=position.xy; vA=a; gl_Position=a<.004||iC.x<=0.?vec4(2.,2.,2.,1.):projectionMatrix*e; }`;
export const DROP_FS = /* glsl */`
precision highp float; uniform vec3 uCamPos; ${AERIAL_GLSL} ${DEPTH_GLSL} ${SCENE} uniform vec3 uSkyAmbient; uniform sampler2D uNoise; uniform float uTime; varying vec2 vQ; varying float vA; varying float vK; varying vec3 vW; flat varying float vO;
void main(){ float d=dot(vQ,vQ); if(d>1.) discard; vec2 uv=gl_FragCoord.xy/uResolution; vec3 E=around(uv,.05)+uSkyAmbient*.10*max(vO,0.); float a=vA; vec3 c;
  if(vK>2.5){ E=around(uv-vec2(0.,.10),.14); float g=dot(E,vec3(.3,.6,.1)); g*=min(1.,(dot(uSkyAmbient,vec3(.3,.6,.1))*.30+.02)/max(g,1e-4)); vec2 q=vQ*.11+vW.xz*.23+vec2(0.,vW.y*.3-uTime*.12); float n=textureLod(uNoise,q,0.).r*.6+textureLod(uNoise,q*3.1,0.).r*.4,k=1.-d-(n-.38)*1.7,z=viewZ(textureLod(uSceneD,uv,0.).r)-viewZ(gl_FragCoord.z); a*=smoothstep(.05,.75,k)*clamp(z*3.,0.,1.); c=mix(E,vec3(g),.75)*(1.7+1.1*n+.5*vQ.y); } /* white boil: lumps of froth */
  else if(vK==1.){ E=around(uv-vec2(0.,.12),.16); { float lE=dot(E,vec3(.33)),mE=dot(uSkyAmbient,vec3(.33))*.16+.015; E=mix(E,vec3(lE),.6)*min(1.,mE/max(lE,1e-4)); } float z=viewZ(textureLod(uSceneD,uv,0.).r)-viewZ(gl_FragCoord.z); a*=(1.-d)*(1.-d)*clamp(z*.8,0.,1.); c=E*1.3; } else if(vK==2.){ a*=vO<0.?1.-d*d*d:smoothstep(.3,.95,d)*.9+.15; c=E*1.7; } else { a*=.85*(1.-d*d); c=mix(textureLod(uScene,uv-vQ*.012,0.).rgb,E*1.4,.55)+E*.8*smoothstep(.3,0.,length(vQ-vec2(-.3,.35))); }
  if(vO<0.) c=vK==1.?E*.25:E*(.02+.3*smoothstep(.3,0.,length(vQ-vec2(-.3,.35))));
  gl_FragColor=vec4(applyAerial(c,uCamPos,vW),a); }`;
// ---- water running down walls under a leak -----
export const FILM_VS = /* glsl */`
precision highp float; precision highp int; ${ROOM} ${BEND} attribute vec4 iA; attribute vec4 iB; attribute vec4 iC; // top centre,room | half width, height, inward offset, strength | width axis, seed
varying vec4 vQ; varying vec3 vW; flat varying float vS; flat varying float vCr; varying vec3 vWx;
void main(){ mat4 M=roomM(int(iA.w+.5)); vec3 up=vec3(M[0].y,M[1].y,M[2].y),n=vec3(abs(iC.z)>abs(iC.x)?1.:0.,0.,abs(iC.z)>abs(iC.x)?0.:1.)*iB.z; vec3 dn=-normalize(up-n*dot(up,n)/max(dot(n,n),1e-6)); vec3 cx=vec3(iC.x,0.,iC.z); vCr=iC.y; vec3 p=iA.xyz+cx*position.x*iB.x*(1.+.25*position.y)+dn*position.y*iB.y+n; vec4 w=M*vec4(bend(p),1.); vW=w.xyz; vWx=mat3(M)*cx; vQ=vec4(position.x*iB.x,position.y*iB.y,position.x,position.y); vS=iC.w*17.+iB.w*.0001; vS=floor(iC.w*1000.)+min(iB.w,.99); gl_Position=projectionMatrix*viewMatrix*w; }`;
export const FILM_FS = /* glsl */`
precision highp float; uniform float uTime; uniform vec3 uCamPos; uniform sampler2D uNoise; ${AERIAL_GLSL} ${DEPTH_GLSL} ${SCENE} varying vec4 vQ; varying vec3 vW; flat varying float vS; flat varying float vCr; varying vec3 vWx;
float hh(vec2 q){ return textureLod(uNoise,q,0.).r; }
void main(){ float k=fract(vS),sd=floor(vS)*.0137; vec2 uv=gl_FragCoord.xy/uResolution; float w=hh(vec2(vQ.x*.05+sd,vQ.y*.03)); vec2 q=vec2(vQ.x*.22+sd+(w-.5)*.12,vQ.y*.035-uTime*.05); float r=hh(q),r2=hh(vec2(vQ.x*.6+sd,vQ.y*.09-uTime*.16)); float th=vCr>.5?.50:.68-.34*k,a=smoothstep(th,th+(vCr>.5?.05:.12),r*.75+r2*.32); if(vCr>.5){ float n=hh(vec2(vQ.x*.85+sd*3.,.21)),n2=hh(vec2(vQ.x*2.3+sd,.63)); a=smoothstep(.0,.05,n*.7+n2*.75-.71-.20*vQ.w); } if(vCr<.5) a=max(a,smoothstep(.12,0.,vQ.w)*smoothstep(.35,.6,r2+k*.3)); float top=hh(vec2(vQ.x*.9+sd,.37)); a*=(1.-pow(abs(vQ.z),4.))*(1.-smoothstep(.93,1.,vQ.w)*.5)*smoothstep(0.,.16,vQ.y-top*.35*step(.02,vQ.w)); if(a<.02) discard; // starts along a ragged crack, not a ruled line
  float e=.006,gx=hh(q+vec2(e,0.))-r; vec3 E=around(uv,.05); vec3 bg=textureLod(uScene,clamp(uv+vec2(gx*.35,(r2-.5)*.01),0.,1.),0.).rgb; vec3 col=bg*.56+E*(.10+.9*smoothstep(.02,.10,abs(gx))*smoothstep(.45,.8,r2)+.25*k*r2); if(vCr>.5) col=E*(vec3(.014,.009,.006)+.10*smoothstep(.02,.10,abs(gx))*smoothstep(.45,.8,r2)); gl_FragColor=vec4(applyAerial(col,uCamPos,vW),a*.9); }`;
// ---- floating litter -----
export const LIT_VS = /* glsl */`
precision highp float; attribute vec4 iP; attribute vec4 iQ; attribute vec4 iS; varying vec3 vN,vW,vC,vO; // world pos,visible | quaternion | size, tint
vec3 rot(vec4 q,vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
void main(){ vec3 p=position*iS.xyz; vO=p; vN=rot(iQ,normal); vec4 w=vec4(iP.xyz+rot(iQ,p),1.); vW=w.xyz; float t=iS.w; vC=t<.45?vec3(.34,.22,.12):t<.7?vec3(.50,.47,.40):t<.85?vec3(.20,.15,.10):vec3(.62,.60,.55); gl_Position=iP.w<.5?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*w; }`;
export const LIT_FS = /* glsl */`
precision highp float; uniform vec3 uCamPos; uniform sampler2D uNoise; ${AERIAL_GLSL} ${DEPTH_GLSL} ${SCENE} varying vec3 vN,vW,vC,vO;
void main(){ vec2 uv=gl_FragCoord.xy/uResolution; vec3 N=normalize(vN),V=normalize(uCamPos-vW),E=around(uv,.09); float n=textureLod(uNoise,vO.xz*.9+vO.y*.7,0.).r,b=textureLod(uNoise,vO.xz*vec2(.2,2.6)+vO.y,0.).r; vec3 c=vC*(.55+.5*n+.35*b)*E*(1.35+.75*N.y+.25*N.x); float f=pow(1.-max(dot(N,V),0.),5.); c+=E*(.05+.5*f)*smoothstep(.35,.7,n); gl_FragColor=vec4(applyAerial(c,uCamPos,vW),1.); }`;
// ---- the camera under the interior surface, or half in it: one pass dims, the next adds scattered light -----
export const LENS_VS = /* glsl */`
precision highp float; ${SCENE} uniform vec4 uRay; uniform mat4 uCamM; varying vec2 vUv; varying vec3 vR; flat varying vec3 vE;
void main(){ vUv=position.xy*.5+.5; vR=mat3(uCamM)*vec3(position.xy*uRay.xy+uRay.zw,-1.); vec3 s=vec3(0.); for(int i=0;i<5;i++) for(int k=0;k<4;k++) s+=min(textureLod(uScene,vec2(.1+.2*float(i),.14+.24*float(k)),0.).rgb,vec3(20.)); vE=s/20.; gl_Position=vec4(position.xy,0.,1.); }`;
export const LENS_FS = /* glsl */`
precision highp float; uniform float uTime,uLevel,uOil; uniform vec3 uCamPos,uUpN; uniform sampler2D uNoise; ${DEPTH_GLSL} ${SCENE} varying vec2 vUv; varying vec3 vR; flat varying vec3 vE;
void main(){ float line=uCamPos.y+vR.y*.5-uLevel; line+=(textureLod(uNoise,vR.xz*.12+uTime*.05,0.).r-.5)*.03; float aa=max(fwidth(line),1e-5),k=clamp(.5-line/aa,0.,1.); float men=exp(-abs(line)*55.); if(k<=0.&&men<.01) discard;
  float rl=length(vR),z=viewZ(textureLod(uSceneD,vUv,0.).r),L=min(z*rl,40.); vec3 d=vR/rl; if(d.y>1e-3) L=min(L,max(uLevel-uCamPos.y,0.)/d.y+.02); else if(uCamPos.y>uLevel) L=max(0.,L-(uCamPos.y-uLevel)/max(-d.y,1e-3));
  vec3 ext=mix(vec3(.44,.19,.165),vec3(20.,30.,50.),uOil),T=exp(-ext*L);
#ifdef DIM
  gl_FragColor=vec4(mix(vec3(1.),T,k)*(1.-.45*men),1.);
#else
  float up=.55+.45*d.y; vec3 s=mix(vec3(.10,.17,.16),vec3(.004,.002,.001),uOil)*vE*2.2*(.6+.8*up)*(1.-T); float p=0.; for(int i=1;i<4;i++){ float r=float(i)*.7; if(r>z*rl) break; vec3 q=uCamPos+d*r+vec3(uTime*.03,uTime*.02,0.); vec2 g=(abs(d.x)>abs(d.z)?q.zy:q.xy)*7.,c=floor(g); float h=fract(sin(dot(c,vec2(12.7,78.2))+float(i))*4375.5); vec2 e=fract(g)-.2-.6*vec2(h,fract(h*17.)); p+=h>.72?smoothstep(.055/float(i)+.02,0.,length(e))*.35:0.; } // silt
  gl_FragColor=vec4((s+p*vE*T*.5*(1.-uOil))*k,1.);
#endif
}`;
