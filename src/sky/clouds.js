// Raymarched cumulus layer: a quarter of the history pixels is traced each frame and reprojected by cloud distance.
import * as THREE from 'three';
import { AERIAL_GLSL, DEPTH_GLSL } from '../core/glsl.js';
import { Pass, makeRT } from '../post/fullscreen.js';

export const WEATHER_M = 40960, BASE_M = WEATHER_M / 8, DETAIL_M = WEATHER_M / 56;

const FIELD = /* glsl */`
uniform sampler3D uBaseN,uDetN; uniform sampler2D uWeather;
uniform vec4 uLayer;   // base height, min thickness, max thickness, extinction per m
uniform float uEdge; uniform vec4 uCover;   // threshold, 1/softness, erosion, base raggedness
uniform vec2 uWindOff; uniform vec3 uDetOff;
uniform int uShN; uniform vec4 uShA[3],uShB[3]; // blast fronts: centre + radius | outward push in m, cleared radius, clearing 0..1, width of the front
const float R2=12740000.;
float altitude(vec3 p,vec2 c){ vec2 d=p.xz-c; return p.y+dot(d,d)/R2; }
float gOpen,gThin; vec2 gPush; // set by cloudBase: how far a blast has worn the cloud away here, the density that leaves, how far it was pushed
float cloudBase(vec3 p,float alt,out float hN){
  vec2 q=p.xz-uWindOff; float open=0.; gOpen=0.; gThin=1.; gPush=vec2(0.);
  if(uShN>0){ // a blast front shoves the cloud outwards; behind it the air warms and the cloud wears away to wisps. The shape itself stays: lowering the coverage instead leaves flat sheets with hard outlines
    for(int i=0;i<3;i++){ if(i>=uShN) break; vec3 e=p-uShA[i].xyz; float d=length(e),s=uShA[i].w-d,W=uShB[i].w,R=uShB[i].y; if(s<-W) continue;
      gPush-=e.xz/max(d,1.)*uShB[i].x*smoothstep(-W,W,s)*(.35+.65*exp(-max(s,0.)/2500.))*smoothstep(0.,900.,d)*(1.-smoothstep(R*.8,R*2.2,d));
      open=max(open,uShB[i].z*smoothstep(-.3*W,900.+W,s)*(1.-smoothstep(.45,1.25,d/R))); }
    q+=gPush; }
  vec2 w=textureLod(uWeather,q/${WEATHER_M.toFixed(1)},0.).rg;
  float c0=(w.r-uCover.x)*uCover.y,c=clamp(c0,0.,1.); hN=0.;
  if(c<=0.) return 0.;
  float top=mix(uLayer.y,uLayer.z,c*sqrt(c)*(.35+.65*w.g)),r=alt-uLayer.x; if(r>top||r<-120.) return 0.;
  float n=textureLod(uBaseN,vec3(q.x,alt*1.25,q.y)/${BASE_M.toFixed(1)},0.).r;
  float m=textureLod(uBaseN,vec3(q.y,alt,q.x)/${(BASE_M/5).toFixed(1)},0.).r,b=(1.-m)*uEdge; n+=(m-.62)*.34;
  hN=(r+(n-.62)*240.*uCover.w)/top; if(hN<=0.||hN>=1.) return 0.; // uneven base
  // The noise is full (1) in the heart of a cloud: there only the smooth weather map would shape it, and the cloud would end in a flat slope. Billows eat into that outline, and it ends softly enough for the fine detail to bite.
  hN+=b*min(260./top,.3)*smoothstep(.12,.5,hN); if(hN>=1.) return 0.; c=max(c-b*.20*(1.-c*.6),0.);
  float prof=c*smoothstep(0.,.07,hN)*(1.-hN*hN*hN); float rim=mix(1.,smoothstep(0.,.30,prof),uEdge); prof=sqrt(prof);
  if(open>0.){ gOpen=clamp(open*1.4-.4*smoothstep(.45,.85,n),0.,1.); gThin=exp(-6.5*gOpen); } // thick parts last longest
  return clamp((n-(1.-prof))/max(prof,.05),0.,1.)*rim;
}
float cloudLit(vec3 p,float alt,out float hN){ float d=cloudBase(p,alt,hN); return d*gThin; } // what light meets
float cloudDetail(float d,vec3 p,float alt,float hN,float t){
  vec3 q=(vec3(p.x-uWindOff.x+gPush.x,alt,p.z-uWindOff.y+gPush.y)+uDetOff)/${DETAIL_M.toFixed(4)};
  float e=textureLod(uDetN,q,0.).r,nr=1.-smoothstep(3000.,11000.,t); if(nr>0.) e=mix(e,textureLod(uDetN,q.zxy*4.+.37,0.).r,.36*nr);
  e=mix(1.-e*.8,e,smoothstep(.02,.20,hN)); e=clamp(e*1.25-.1,0.,1.);
  float k=uCover.z*(1.-e)*(1.-.6*smoothstep(12000.,36000.,t)); if(gOpen>0.) k=mix(k,.95-.75*e,gOpen*.85); return clamp((d-k)/(1.-k),0.,1.);
}`;

const TRACE_FRAG = AERIAL_GLSL + FIELD + /* glsl */`
uniform vec3 uKeyDir; uniform vec4 uBlast; uniform vec3 uBlastCol; // light source inside or below the clouds: position + radius, radiant intensity
uniform vec3 uCam,uRayF,uRayX,uRayY,uCloudSunLo,uCloudSunHi,uAmbTop,uAmbBot; uniform vec4 uFlash; // xz, radius, intensity
uniform vec4 uPix;      // history size, sub-pixel offset
uniform vec2 uShred; uniform vec4 uGlowIn;
uniform vec4 uMarch;    // steps, step metres, step growth, frame
uniform float uFull;    // 1: no interleave (cube faces)
uniform vec2 uIn;       // 0..1, the eye is in or near the layer: march finely and thin what is close | light it from within
// What is close to an eye inside a cloud: pockets and shreds of 20 to 80 m that stand still in the air, so that one sees them come and go.
float shred(vec3 p){ vec3 q=(vec3(p.x-uWindOff.x+gPush.x,p.y*1.5,p.z-uWindOff.y+gPush.y)+uDetOff)/${DETAIL_M.toFixed(4)};
  float a=textureLod(uDetN,q*1.7+.21,0.).r,b=textureLod(uDetN,q.zxy*5.3+.63,0.).r; return smoothstep(uShred.x,uShred.y,a*.68+b*.32); }
float shade(vec3 p){ vec3 q=(vec3(p.x-uWindOff.x+gPush.x,p.y*1.5,p.z-uWindOff.y+gPush.y)+uDetOff)/${DETAIL_M.toFixed(4)}; return smoothstep(uShred.x-.02,uShred.y+.04,textureLod(uDetN,q*1.7+.21,0.).r); } // the coarse half alone, for the shade one shred throws on the next
const float BIN=.2,GAP=4.; const int BINS=6;
uniform sampler2D uHide; uniform mat4 uHideVP; uniform float uHideOn; // farthest opaque distance per 8x8 block of the last frame
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float hg(float c,float g){return .0795775*(1.-g*g)/pow(1.+g*g-2.*g*c,1.5);}
vec2 shell(float h,float y,float A,float B){ // near/far distance to altitude B on a curved earth
  float C=B-h,D=y*y+4.*A*C; if(D<0.) return vec2(-1.);
  float s=sqrt(D); return C>0.?vec2(2.*C/max(y+s,1e-7)):vec2(2.*C/min(y-s,-1e-7),(-y+s)/(2.*A));
}
void main(){
  vec2 px=gl_FragCoord.xy; vec2 uv=uFull>.5?vUv:(floor(px)*2.+uPix.zw+.5)/uPix.xy; vec2 n=uv*2.-1.;
  vec3 rd=normalize(uRayF+n.x*uRayX+n.y*uRayY);
  o0=vec4(0,0,0,1); o1=vec4(60000.,60000.,0,1);
  float h=uCam.y,A=max(1.-rd.y*rd.y,1e-6)/R2,lo=uLayer.x,hi=uLayer.x+uLayer.z,t0,t1;
  float sea=(rd.y<0.&&rd.y*rd.y-4.*A*max(h,0.)>0.)?2.*max(h,0.)/(-rd.y+sqrt(rd.y*rd.y-4.*A*max(h,0.))):1e9;
  if(h<lo){ if(sea<1e8) return; t0=shell(h,rd.y,A,lo).x; t1=shell(h,rd.y,A,hi).x; }
  else if(h<=hi){ t0=0.; vec2 b=shell(h,rd.y,A,lo); t1=(rd.y<0.&&b.x>0.)?b.x:shell(h,rd.y,A,hi).x; }
  else { vec2 a=shell(h,rd.y,A,hi); if(rd.y>=0.||a.x<0.) return; vec2 b=shell(h,rd.y,A,lo); t0=a.x; t1=b.x>0.?b.x:a.y; }
  t1=min(min(t1,sea),58000.); if(t0>=t1) return;

  if(uHideOn>.5){ vec4 c=uHideVP*vec4(rd,0.); vec2 q=c.xy/c.w*.5+.5; ivec2 sz=textureSize(uHide,0),b=ivec2(floor(q*vec2(sz))); // behind a ship or a hill: the resolve keeps what it knows
    if(c.w>0.&&min(b.x,b.y)>0&&b.x<sz.x-1&&b.y<sz.y-1&&texelFetch(uHide,b,0).r<t0){ float m=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) m=max(m,texelFetch(uHide,b+ivec2(x,y),0).r); if(m<t0){ o1=vec4(-1.,0,0,1); return; } } }

  float jit=fract(ign(floor(px))+uMarch.w),mu=dot(rd,uKeyDir);
  vec3 ph=vec3(mix(hg(mu,.78),hg(mu,-.18),.55),mix(hg(mu,.42),hg(mu,-.1),.5),.0795775)*vec3(1.,.72,.62);
  float sunLen=1./max(uKeyDir.y,.12);
  vec3 C=vec3(0); float T=1.,tw=0.,ts=0.; bool coarse=true; int zeros=0;
  // First the march, which only collects coverage in up to BINS groups of neighbouring samples; then the light once per group at its centre of weight.
  // The pixels of a GPU batch take their light samples at different steps: lit inside the march, every one of them waits for all the others.
  vec4 G[BINS]; float H[BINS]; int g=0; vec4 cb=vec4(0); float ch=0.; float bl=0.,first=-1.; // weight, weighted distance, density, height | last distance
  float cut=.012+.022*uIn.x,t=t0+jit*mix((uMarch.y+t0*uMarch.z)*(uFull>.5?1.:2.),4.,uIn.x*(1.-smoothstep(200.,700.,t0))); int N=int(uMarch.x);
  for(int i=0;i<N;i++){
    if(t>t1||T<cut) break;
    float st=uMarch.y+t*uMarch.z,nr=uIn.x>0.?uIn.x*(1.-smoothstep(160.,620.,t)):0.; if(nr>0.) st=mix(st,min(st,6.5+t*.035),nr); float adv=st,hN,lc=1.; vec3 p=uCam+rd*t; float alt=altitude(p,uCam.xz),d=cloudBase(p,alt,hN);
    if(d>0.){
      if(coarse){ coarse=false; zeros=0; t-=st*3.; if(t<t0) t=t0+jit*st; continue; }
      zeros=0; d=cloudDetail(d,p,alt,hN,t);
      if(d>0.){
        d=min(1.,d*(gOpen>0.?mix(5.,1.7,gOpen):5.))*gThin; if(nr>0.){ float s=shred(p); d*=mix(1.,.03+.47*s*s,nr); lc=mix(1.,mix(1.60,.36,shade(p+uKeyDir*24.)),nr); } adv=st*mix(1.,.38,smoothstep(.1,.6,T));
        if(g<BINS-1&&(cb.x>=BIN||(cb.x>0.&&t-bl>GAP*st))){ G[g]=cb; H[g]=ch; g++; cb=vec4(0); ch=0.; }
        float a=1.-exp(-d*uLayer.w*adv),w=T*a; vec4 q4=vec4(1.,t,d,hN); if(g<BINS-1&&cb.x>0.&&cb.x+w>BIN){ float r=BIN-cb.x; G[g]=cb+r*q4; H[g]=ch+r*lc; g++; cb=(w-r)*q4; ch=(w-r)*lc; } else { cb+=w*q4; ch+=w*lc; } // a sample that overfills its group is shared with the next one
        if(first<0.) first=max(t-adv*.5,0.); bl=t; ts+=w; T*=1.-a;
      }
    } else if(!coarse&&++zeros>5) coarse=true;
    t+=coarse?st*4.:adv;
  }
  if(ts<=0.) return;
  G[g]=cb; H[g]=ch;
  for(int i=0;i<=g;i++){
    vec4 b4=G[i]; float bw=b4.x; tw+=b4.y; vec3 bs=b4.yzw/bw; vec3 p=uCam+rd*bs.x; float alt=altitude(p,uCam.xz),d=bs.y,hN=bs.z;
    float od=0.,sl=26.,sp=0.,x,jl=.25+.5*fract(ign(floor(px).yx+vec2(47.,17.)*float(i+1))+uMarch.w);
    for(int j=0;j<7;j++){ vec3 q=p+uKeyDir*(sp+sl*jl); od+=cloudLit(q,altitude(q,uCam.xz),x)*sl; sp+=sl; sl*=1.8; }
    od*=uLayer.w*1.7;
    vec3 sun=mix(uCloudSunLo,uCloudSunHi,clamp((alt-800.)/3000.,0.,1.));
    float ms=ph.x*exp(-od)+ph.y*exp(-od*.28)+ph.z*exp(-od*.075);
    float nl=uIn.y>0.?uIn.y*(1.-smoothstep(500.,1600.,bs.x)):0.,loc=H[i]/bw;
    if(nl>0.){ ms+=nl*uGlowIn.x*(1.+uGlowIn.y*mu+.35*max(mu,0.)*mu*mu)/(1.+uGlowIn.z*od); d=mix(d,1.,nl); }
    float powder=mix(1.,1.-exp(-d*3.5-od*.6),.55*(.6-.4*mu));
    vec3 u1=p+vec3(0,130.,0),u2=p+vec3(0,480.,0); float ov=(cloudLit(u1,alt+130.,x)*260.+cloudLit(u2,alt+480.,x)*700.)*uLayer.w;
    vec3 amb=uAmbTop*(.10+.90*exp(-ov*.13))*mix(1.,.7,d)+uAmbBot*(.62-.45*hN)*mix(1.,.8,d);
    if(nl>0.) amb+=uAmbTop*nl*uGlowIn.w*(1.+.6*rd.y)/(1.+.05*ov);
    vec3 S=(sun*(ms*powder*3.7)+amb)*loc;
    vec2 fd=p.xz-uFlash.xy; S+=vec3(.75,.85,1.)*uFlash.w*exp(-dot(fd,fd)/(uFlash.z*uFlash.z))*(1.2-hN);
    if(uBlast.w>0.){ vec3 b=uBlast.xyz-p; float b2=dot(b,b)+uBlast.w*uBlast.w,l=sqrt(b2),sh=0.; b/=l; for(int j=0;j<2;j++){ vec3 q=p+b*(45.+190.*float(j)); sh+=cloudLit(q,altitude(q,uCam.xz),x)*(80.+260.*float(j)); } S+=uBlastCol/b2*(.05+hg(dot(rd,b),.35))*(exp(-sh*uLayer.w*.55)*.62+.38*exp(-sh*uLayer.w*.11))*mix(.35,1.,1.-exp(-d*2.5)); }
    C+=bw*S;
  }
  float dist=tw/ts; T=clamp((T-cut)/(1.-cut),0.,1.); float al=1.-T;
  float fade=1.-smoothstep(38000.,57000.,dist);
  vec3 col=C/max(ts,1e-4); vec3 wp=uCam+rd*dist; wp.y=altitude(wp,uCam.xz);
  col=applyAerial(col,uCam,wp);
  al*=fade; o0=vec4(col*al,1.-al); o1=vec4(dist,first,0,1);
}`;

const RESOLVE_FRAG = /* glsl */`
uniform sampler2D uLow,uLowD,uHist,uHistD; uniform mat4 uPrevVP; uniform vec3 uCam,uRayF,uRayX,uRayY; uniform vec2 uMove;
uniform vec4 uPix; uniform float uReset,uFast,uHideOn;
vec4 catmull(sampler2D s,vec2 uv,vec2 sz){
  vec2 p=uv*sz,c=floor(p-.5)+.5,f=p-c,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2;
  vec2 a=(c-1.)/sz,b=(c+w2/w12)/sz,d=(c+2.)/sz;
  vec4 r=textureLod(s,vec2(b.x,a.y),0.)*w12.x*w0.y+textureLod(s,vec2(a.x,b.y),0.)*w0.x*w12.y+textureLod(s,b,0.)*w12.x*w12.y+textureLod(s,vec2(d.x,b.y),0.)*w3.x*w12.y+textureLod(s,vec2(b.x,d.y),0.)*w12.x*w3.y;
  return r/(w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y);
}
void main(){
  ivec2 hp=ivec2(gl_FragCoord.xy),off=ivec2(uPix.zw),lp=clamp((hp-off+ivec2(1))/2,ivec2(0),textureSize(uLow,0)-1); vec2 lsz=vec2(textureSize(uLow,0));
  vec2 luv=(gl_FragCoord.xy-uPix.zw-.5+1.)/(2.*lsz);
  vec4 bil=textureLod(uLow,luv,0.); bool fresh=((hp-off)&1)==ivec2(0);
  if(fresh) lp=hp/2; vec4 cur=fresh?texelFetch(uLow,lp,0):bil;
  vec4 mn=vec4(1e9),mx=vec4(-1e9),m1=vec4(0),m2=vec4(0); float dm=1e9,k=0.; vec3 ds=vec3(0.); ivec2 L=textureSize(uLow,0)-1;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec4 v=texelFetch(uLow,clamp(lp+ivec2(x,y),ivec2(0),L),0); mn=min(mn,v);mx=max(mx,v);m1+=v;m2+=v*v; }
  if(mn.a>=1.&&(uHideOn<.5||texelFetch(uLowD,clamp(lp+ivec2(0),ivec2(0),L),0).r>=0.)){ o0=vec4(0.,0.,0.,1.); o1=vec4(60000.,60000.,0.,1.); return; } // clear sky all around: the history would be clamped to exactly this
  bool hid=false; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 e=texelFetch(uLowD,clamp(lp+ivec2(x,y),ivec2(0),L),0).rg; float w=e.r; if(w<0.){ hid=true; k+=1.; } else { dm=min(dm,w); if(w<59000.) ds+=vec3(e,1.); } }
  if(k>8.5) dm=textureLod(uHistD,vUv,0.).r; vec2 ms=ds.z>0.?ds.xy/ds.z:vec2(dm); // where the cloud lies on average and where it begins
  vec2 n=vUv*2.-1.; vec3 rd=normalize(uRayF+n.x*uRayX+n.y*uRayY),wp=uCam+rd*dm; wp.xz-=uMove;
  vec4 c=uPrevVP*vec4(wp,1.); vec2 pu=c.xy/c.w*.5+.5;
  float valid=(c.w>0.&&pu.x>0.&&pu.x<1.&&pu.y>0.&&pu.y<1.&&uReset<.5)?1.:0.;
  m1/=9.; vec4 sd=sqrt(max(m2/9.-m1*m1,0.)); float lm=dot(m1.rgb,vec3(.33)),ls=dot(sd.rgb,vec3(.33))/max(lm,1e-3), sm=1.-smoothstep(.05,.18,ls+sd.a); if(uFast>0.){ vec2 e=.8/lsz; m1=mix(m1,.25*(textureLod(uLow,luv+e,0.)+textureLod(uLow,luv-e,0.)+textureLod(uLow,luv+vec2(e.x,-e.y),0.)+textureLod(uLow,luv+vec2(-e.x,e.y),0.)),min(uFast*4.,1.)); cur=mix(cur,m1,min(uFast,.6)); } /* at speed the new picture counts more: no squares in it */ cur=mix(cur,m1,.85*sm); // smooth places: take out the dither pattern of the march
  vec4 r=cur;
  if(hid){ r=vec4(0.,0.,0.,1.); if(valid>.5){ ivec2 b=ivec2(floor(pu*uPix.xy-.5)),Z=ivec2(uPix.xy)-1; vec4 a0=texelFetch(uHist,clamp(b,ivec2(0),Z),0),a1=texelFetch(uHist,clamp(b+ivec2(1,0),ivec2(0),Z),0),a2=texelFetch(uHist,clamp(b+ivec2(0,1),ivec2(0),Z),0),a3=texelFetch(uHist,clamp(b+1,ivec2(0),Z),0); r=clamp(catmull(uHist,pu,uPix.xy),min(min(a0,a1),min(a2,a3)),max(max(a0,a1),max(a2,a3))); } } // hidden by something opaque: carry the history along
  else if(valid>.5){ vec4 h=max(mix(catmull(uHist,pu,uPix.xy),textureLod(uHist,pu,0.),sm),0.);
    h=clamp(h,min(m1-sd*1.6,mix(m1,mn,.6)),max(m1+sd*1.6,mix(m1,mx,.6)));
    float mv=clamp(length((pu-vUv)*uPix.xy)*.5,0.,1.);
    r=mix(h,cur,mix(fresh?mix(.085,.30,mv):mix(.0,.05,mv),fresh?.6:.35,uFast)); if(uFast>0.){ vec2 h2=textureLod(uHistD,pu,0.).rg; if(h2.r<59000.&&!hid) ms=mix(h2,ms,.35); } }
  o0=vec4(max(r.rgb,0.),clamp(r.a,0.,1.)); o1=vec4(ms,0,1);
}`;

const SHADOW_FRAG = 'uniform vec3 uKeyDir;' + FIELD + /* glsl */`
uniform vec4 uWin; uniform float uShadowK;
void main(){
  vec2 xz=uWin.xy+(vUv-.5)*uWin.z; vec3 l=normalize(vec3(uKeyDir.x,max(uKeyDir.y,.16),uKeyDir.z));
  float t0=uLayer.x/l.y,t1=(uLayer.x+uLayer.z*.75)/l.y,ds=(t1-t0)/14.,od=0.,x;
  for(int i=0;i<14;i++){ vec3 p=vec3(xz.x,0,xz.y)+l*(t0+(float(i)+.5)*ds); od+=cloudLit(p,p.y,x); }
  float s=exp(-od*ds*uLayer.w*.35); vec2 e=abs(vUv-.5)*2.; s=mix(s,1.,smoothstep(.85,1.,max(e.x,e.y)));
  o=vec4(mix(1.,s,uShadowK));
}`;

/** Any material: spread sky.shadowUniforms and multiply DIRECT sunlight by cloudShadow(worldPos). Needs uSunDir declared. */
export const CLOUD_SHADOW_GLSL = /* glsl */`
#ifndef DW_CLOUDSHADOW
#define DW_CLOUDSHADOW
uniform sampler2D uCloudShadow; uniform vec4 uCloudShadowWin; // centre xz, size m, 0
float cloudShadow(vec3 wp){ vec2 g=wp.xz-uSunDir.xz/max(uSunDir.y,.16)*wp.y; return textureLod(uCloudShadow,clamp((g-uCloudShadowWin.xy)/uCloudShadowWin.z+.5,0.,1.),0.).r; }
#endif
`;

// Farthest opaque surface per 8x8 pixels (metres along the ray; 60000 where the sky shows).
const HIDE_FRAG = DEPTH_GLSL + /* glsl */`
uniform sampler2D uDepth; uniform vec3 uRayX,uRayY;
void main(){ ivec2 b=ivec2(gl_FragCoord.xy)*8,L=textureSize(uDepth,0)-1; float m=0.; for(int y=0;y<8&&m<1.;y++)for(int x=0;x<8;x++) m=max(m,texelFetch(uDepth,min(b+ivec2(x,y),L),0).r);
  o=vec4(m>=1.?60000.:min(viewZ(m)*sqrt(1.+dot(uRayX,uRayX)+dot(uRayY,uRayY)),60000.)); }`;

const MRT = { count: 2 };
export class Clouds {
  constructor(renderer, tex, weather, u) {
    this.renderer = renderer;
    this.field = {
      uBaseN: { value: tex.base.texture }, uDetN: { value: tex.detail.texture }, uWeather: { value: weather.texture },
      uLayer: { value: new THREE.Vector4(1100, 350, 2900, 0.05) }, uEdge: { value: 1 }, uCover: { value: new THREE.Vector4(0.5, 4, 0.4, 1) },
      uWindOff: { value: new THREE.Vector2() }, uDetOff: { value: new THREE.Vector3() },
      uShN: { value: 0 }, uShA: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uShB: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 1, 0, 1)) },
    };
    this.keyDir = { value: new THREE.Vector3(0, 1, 0) }; // sun or moon, never the blast
    this.light = { uCloudSunLo: { value: new THREE.Vector3() }, uCloudSunHi: { value: new THREE.Vector3() }, uAmbTop: { value: new THREE.Vector3() }, uAmbBot: { value: new THREE.Vector3() }, uFlash: { value: new THREE.Vector4(0, 0, 3500, 0) }, uBlast: { value: new THREE.Vector4() }, uBlastCol: { value: new THREE.Vector3() }, uKeyDir: this.keyDir };
    const ray = () => ({ uCam: { value: new THREE.Vector3() }, uRayF: { value: new THREE.Vector3() }, uRayX: { value: new THREE.Vector3() }, uRayY: { value: new THREE.Vector3() } });
    this.view = ray();
    const pix = { value: new THREE.Vector4(1, 1, 0, 0) };
    this.pix = pix;
    this.trace = new Pass('dw-cloud-trace', TRACE_FRAG, { ...u, ...this.field, ...this.light, ...ray(), uPix: pix, uMarch: { value: new THREE.Vector4(96, 15, 0.0036, 0) }, uFull: { value: 0 }, uIn: { value: new THREE.Vector2() }, uShred: { value: new THREE.Vector2(.40, .74) }, uGlowIn: { value: new THREE.Vector4(.045, .5, .05, .25) }, uHide: { value: null }, uHideVP: { value: new THREE.Matrix4() }, uHideOn: this.hideOn = { value: 0 } }, { mrt: 2 });
    this.depth = null; // opaque depth of the previous frame (set by whoever owns the pipeline): hidden sky is not traced again
    this.hideRT = makeRT(4, 4, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.hide = new Pass('dw-cloud-hide', HIDE_FRAG, { uDepth: { value: null }, uNear: { value: .5 }, uFar: u.uFar, uRayX: this.view.uRayX, uRayY: this.view.uRayY });
    this.resolve = new Pass('dw-cloud-resolve', RESOLVE_FRAG, { ...this.view, uLow: { value: null }, uLowD: { value: null }, uHist: { value: null }, uHistD: { value: null }, uPrevVP: { value: new THREE.Matrix4() }, uMove: { value: new THREE.Vector2() }, uPix: pix, uReset: { value: 1 }, uFast: { value: 0 }, uHideOn: this.hideOn }, { mrt: 2 });
    this.shadowPass = new Pass('dw-cloud-shadow', SHADOW_FRAG, { uKeyDir: this.keyDir, ...this.field, uWin: { value: new THREE.Vector4(0, 0, 16000, 0) }, uShadowK: { value: 1 } });
    this.shadowRT = makeRT(256, 256, { type: THREE.UnsignedByteType, format: THREE.RedFormat });
    this.shadowUniforms = { uCloudShadow: { value: this.shadowRT.texture }, uCloudShadowWin: { value: new THREE.Vector4(0, 0, 16000, 0) } };
    this.low = makeRT(4, 4, MRT); this.hist = [makeRT(8, 8, MRT), makeRT(8, 8, MRT)]; this.i = 0;
    for (const t of [this.low, ...this.hist]) t.textures[1].format = THREE.RGFormat; // mean distance, distance where the cloud begins
    this.frame = 0; this.reset = true; this.windAtTrace = new THREE.Vector2(); this.vp = new THREE.Matrix4(); this.prevVP = new THREE.Matrix4(); this.scale = 0.5;
    this.steps = 96;
  }
  get texture() { return this.hist[this.i].textures[0]; }
  get distanceTexture() { return this.hist[this.i].textures[1]; }
  setSize(w, h) {
    this.hideRT.setSize(Math.ceil(w / 8), Math.ceil(h / 8)); const lw = Math.ceil(w * this.scale / 2), lh = Math.ceil(h * this.scale / 2);
    if (lw === this.low.width && lh === this.low.height) return;
    this.low.setSize(lw, lh); for (const r of this.hist) r.setSize(lw * 2, lh * 2);
    this.pix.value.set(lw * 2, lh * 2, 0, 0); this.reset = true;
  }
  /** Trace and resolve for a camera whose projection is NOT jittered. */
  render(camera, timer) {
    const f = this.frame++, u = this.trace.uniforms, v = this.view, pix = this.pix.value;
    cameraRays(camera, v); for (const k in v) u[k].value.copy(v[k].value);
    pix.z = f & 1; pix.w = ((f >> 1) ^ f) & 1;
    u.uFull.value = 0; u.uMarch.value.y = this.steps > 300 ? 9 : this.steps > 200 ? 15 : 24; u.uMarch.value.z = this.steps > 300 ? 0.0022 : this.steps > 200 ? 0.0036 : 0.0055; u.uMarch.value.x = this.steps; u.uMarch.value.w = ((f >> 2) * .61803399 + (f & 3) * .25) % 1; /* one golden step per refresh of a pixel (every 4th frame): stepping per frame leaves two alternating values and a comb that never averages out */
    { // in or near the layer: 1 inside, 0 from 500 m below it or above it; and how fast one flies through
      const y = v.uCam.value.y, L = this.field.uLayer.value, c = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, k = c(L.x - 500, L.x - 120, y) * (1 - c(L.x + L.z + 100, L.x + L.z + 500, y)), now = performance.now(), dt = Math.max(.004, (now - (this._t || 0)) / 1000), s = this.reset || dt > .25 ? 0 : v.uCam.value.distanceTo(this._at ||= new THREE.Vector3()) / dt;
      (this._at ||= new THREE.Vector3()).copy(v.uCam.value); this._t = now; this.speed = (this.speed || 0) + (Math.min(s, 900) - (this.speed || 0)) * .12; u.uIn.value.set(this.steps > 200 ? k : k * .999, k); this._rush = k * c(30, 260, this.speed) * .55; }
    timer?.begin('clouds.trace'); const hd = this.depth && !this.reset && v.uCam.value.y < this.field.uLayer.value.x; this.hideOn.value = hd ? 1 : 0;
    if (hd) { this.hide.uniforms.uNear.value = this.nearWas ?? camera.near; /* the depth is that of the last frame */ this.hide.uniforms.uDepth.value = this.depth; this.hide.render(this.renderer, this.hideRT); u.uHide.value = this.hideRT.texture; u.uHideVP.value.copy(this.prevVP); }
    this.trace.render(this.renderer, this.low); timer?.end();
    const r = this.resolve.uniforms, wo = this.field.uWindOff.value, prev = this.hist[this.i]; this.i ^= 1;
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    r.uLow.value = this.low.textures[0]; r.uLowD.value = this.low.textures[1]; r.uHist.value = prev.textures[0]; r.uHistD.value = prev.textures[1];
    r.uPrevVP.value.copy(this.prevVP); r.uMove.value.subVectors(wo, this.windAtTrace); if (r.uMove.value.lengthSq() > 1e6) r.uMove.value.set(0, 0);
    r.uReset.value = this.reset ? 1 : 0; r.uFast.value = Math.max(this.fast || 0, this._rush);
    timer?.begin('clouds.resolve'); this.resolve.render(this.renderer, this.hist[this.i]); timer?.end();
    this.windAtTrace.copy(wo); this.prevVP.copy(this.vp); this.nearWas = camera.near; this.reset = false;
  }
  renderFace(target, F, X, Y, cam, frame) {
    const u = this.trace.uniforms, fl = this.light.uFlash.value, fw = fl.w; fl.w = 0; u.uCam.value.copy(cam); u.uRayF.value.copy(F); u.uRayX.value.copy(X); u.uRayY.value.copy(Y);
    const ho = this.hideOn.value; this.hideOn.value = 0; u.uIn.value.x = 0; u.uFull.value = 1; u.uMarch.value.x = 90; u.uMarch.value.y = 60; u.uMarch.value.z = 0.008; u.uMarch.value.w = (frame % 7) * .61803399 % 1; this.trace.render(this.renderer, target); fl.w = fw; this.hideOn.value = ho;
  }
  renderShadow(x, z, strength) {
    const w = this.shadowPass.uniforms.uWin.value, s = w.z / 256; w.x = Math.round(x / s) * s; w.y = Math.round(z / s) * s;
    this.shadowPass.uniforms.uShadowK.value = strength; this.shadowPass.render(this.renderer, this.shadowRT); this.shadowUniforms.uCloudShadowWin.value.copy(w);
  }
  dispose() { for (const r of [this.low, ...this.hist, this.shadowRT, this.hideRT]) r.dispose(); for (const p of [this.hide, this.trace, this.resolve, this.shadowPass]) p.dispose(); }
}

const inv = new THREE.Matrix4();
/** World-space ray basis: direction = F + ndc.x X + ndc.y Y (view depth 1 m, so dir * viewZ = offset). */
export function cameraRays(camera, v) {
  const e = camera.projectionMatrix.elements, m = camera.matrixWorld.elements, ix = 1 / e[0], iy = 1 / e[5], ox = e[8] * ix, oy = e[9] * iy;
  v.uRayX.value.set(m[0] * ix, m[1] * ix, m[2] * ix); v.uRayY.value.set(m[4] * iy, m[5] * iy, m[6] * iy);
  v.uRayF.value.set(-m[8] + m[0] * ox + m[4] * oy, -m[9] + m[1] * ox + m[5] * oy, -m[10] + m[2] * ox + m[6] * oy);
  v.uCam.value.set(m[12], m[13], m[14]);
}
