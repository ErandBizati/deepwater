// Raymarched tornado funnel and volcanic plume. Marched at half resolution inside the transparent pass (so scene depth is current),
// upsampled with depth weights, resolved over time by TAA. Costs nothing while no volume exists.
import { occU } from '../post/occlude.js';
import * as THREE from 'three';
import { env } from '../core/env.js';
import { AERIAL_GLSL, DEPTH_GLSL } from '../core/glsl.js';
import { Pass, makeRT, TRIANGLE } from '../post/fullscreen.js';
import { fireVolume } from './fireVolume.js';

const NOISE = /* glsl */`
uniform float uZ;
vec3 h3(ivec3 c,int per){ c=((c%per)+per)%per; uvec3 v=uvec3(c)+91u; v=v*1664525u+1013904223u; v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y; return vec3(v&0xffffffu)/16777215.; }
float gr(vec3 p,int per){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.); float r[8]; for(int k=0;k<8;k++){ ivec3 o=ivec3(k&1,(k>>1)&1,k>>2); r[k]=dot(h3(i+o,per)*2.-1.,f-vec3(o)); }
  return mix(mix(mix(r[0],r[1],u.x),mix(r[2],r[3],u.x),u.y),mix(mix(r[4],r[5],u.x),mix(r[6],r[7],u.x),u.y),u.z); }
float wo(vec3 p,int per){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p); float d=9.; for(int k=0;k<27;k++){ ivec3 o=ivec3(k%3,(k/3)%3,k/9)-1; vec3 q=vec3(o)+h3(i+o,per)-f; d=min(d,dot(q,q)); } return 1.-min(1.,sqrt(d)); }
void main(){ vec3 p=vec3(vUv,uZ); float g=gr(p*4.,4)*.55+gr(p*8.,8)*.28+gr(p*16.,16)*.15, w=wo(p*4.,4)*.55+wo(p*8.,8)*.3+wo(p*16.,16)*.15; o=vec4(clamp(g*1.25+.5,0.,1.),smoothstep(.15,.8,w),0.,1.); }`;

const HEAD = AERIAL_GLSL + DEPTH_GLSL + /* glsl */`
uniform sampler3D uN; uniform sampler2D uDepth; uniform vec3 uCam,uRayF,uRayX,uRayY,uSunColor,uSkyAmbient; uniform vec4 uBox0,uBox1,uFl; uniform float uJit,uSteps,uNight; uniform vec2 uHalf;
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec2 nz(vec3 p){return textureLod(uN,p,0.).rg;}
bool bounds(vec3 rd,out float t0,out float t1){ vec3 iv=1./(rd+vec3(1e-7)),a=(uBox0.xyz-uCam)*iv,b=(uBox1.xyz-uCam)*iv,mn=min(a,b),mx=max(a,b); t0=max(max(mn.x,max(mn.y,mn.z)),0.); t1=min(mx.x,min(mx.y,mx.z)); return t1>t0; }
float sceneT(vec3 rd){ float d=texelFetch(uDepth,ivec2(gl_FragCoord.xy)*2,0).r; if(d>=1.) return 1e9; return viewZ(d)/max(dot(rd,normalize(uRayF)),.05); }
uniform sampler2D dwNk,dwNd; uniform vec4 dwNp;
float behindCloud(float d){ if(dwNp.x<.5) return 1.; float k=textureLod(dwNk,vUv,0.).a; if(k>.995) return 1.; vec2 e=textureLod(dwNd,vUv,0.).rg; return pow(max(k,.002),clamp((d-e.g*.98)/max(2.*(e.r-e.g)+e.g*.02,1.),0.,1.)); } // hidden by a blast cloud in front
void finish(vec3 C,float T,float tw,vec3 rd){ float a=1.-T; if(a<.002){ o=vec4(0); return; } vec3 c=C/(1.-T); a=min(1.,a*1.0153)*behindCloud(tw/(1.-T)); o=vec4(applyAerial(c,uCam,uCam+rd*(tw/(1.-T)))*a,a); }
`;

// uA: x, z, R, H  uB: leanX, leanZ, t, ph  uC: strength, level 0..1, spin, touchdown  uD: skirt radius, skirt height, seaY, dust 0..1
const FUNNEL = HEAD + /* glsl */`
uniform vec4 uA,uB,uC,uD;
vec2 axis(float h){ float a=uA.z*.9+14.; return uA.xy+uB.xy*h*h+a*h*vec2(sin(h*3.1-uB.z*.55+uB.w),cos(h*2.6-uB.z*.47+uB.w*1.7)); }
float prof(float h){ return mix(.55,.8,uC.y)+mix(2.2,1.7,uC.y)*pow(h,1.4)+mix(9.,2.2,uC.y)*pow(smoothstep(.7,1.02,h),2.2); }
float wall(){ return uA.z*mix(9.,4.2,uC.y)+90.; }
// returns density, wetness (1 = spray skirt)
float tx;
vec2 dens(vec3 p,float t,out float u){ tx=.55;
  float y=p.y-uD.z,h=clamp(y/uA.w,0.,1.2); vec2 q=p.xz-axis(h); float r=length(q),R=uA.z*prof(h)*(.35+.65*uC.x); u=r/R; float d=0.,k=0.;
  float an=atan(q.y,q.x)*.15915494;
  float tip=uA.w*(1.-uC.w);
  if(u<1.7){ float sp=uC.z;
    vec2 n=nz(vec3((an-sp)*3.,y/(uA.z*7.+40.)-(an-sp)*2.-uB.z*.05,u*.45+h)); vec2 m=nz(vec3((an-sp*1.35)*9.,y/(uA.z*2.4+14.)-(an-sp*1.35)*5.-uB.z*.13,u*1.1+.3)); tx=n.r*.55+m.r*.3+m.g*.3;
    float e=u+(n.r-.5)*.85+(m.g-.5)*.50; d=smoothstep(1.02,.66,e)*(.55+.9*m.r); d*=smoothstep(tip-55.,tip+25.,y); d*=mix(.55+.45*smoothstep(.0,.5,h),1.,uC.y); }
  float hw=(h-.985)/.075; if(hw>-1.&&hw<1.5){ float W=wall(),w=r/W; if(w<1.25){ vec2 n=nz(vec3(q*mat2(cos(uC.z*1.2),-sin(uC.z*1.2),sin(uC.z*1.2),cos(uC.z*1.2))/(W*1.5),h*2.)); float e=smoothstep(1.15,.35,w+(n.r-.5)*.9)*smoothstep(-1.,-.2,hw+(n.g-.5)*1.1+(1.-w)*.25)*smoothstep(1.45,.2,hw); d=max(d,e*.55*uC.x); u=max(u,.75); } }
  float hs=uD.y; if(y<hs*1.7&&r<uD.x*1.8&&uC.w>.7){ float z=y/hs,rc=uD.x*(.52+.42*sqrt(max(z,0.))),w=(r-rc)/(uD.x*.5); float sp=uC.z*.62;
    vec2 n=nz(vec3((an-sp)*3.,z*.55-(an-sp)*2.-uB.z*.12,r/uD.x*.7)),m=nz(vec3((an-sp*.8)*8.,z*1.4-uB.z*.25,r/uD.x*1.9));
    float s=exp(-w*w*2.6)+.85*smoothstep(1.,.2,r/rc); s=s*(1.75-z*.95)-(1.-n.g)*.75-(1.-m.r)*.45; tx=.2+m.r*.45+n.g*.35; s=clamp(s*1.6,0.,1.)*smoothstep(1.7,.7,z)*uC.x; if(s>d*.8){ k=s/(s+d+1e-3); d=max(d,s*mix(.35,.8,uC.y)); } }
  return vec2(d,k);
}
void main(){
  vec2 n=vUv*2.-1.; vec3 rd=normalize(uRayF+n.x*uRayX+n.y*uRayY); o=vec4(0); float t0,t1; if(!bounds(rd,t0,t1)) return; t1=min(t1,sceneT(rd)); if(t0>=t1) return;
  float jit=fract(ign(floor(gl_FragCoord.xy))+uJit),t=t0,T=1.,tw=0.; vec3 C=vec3(0); bool in0=false; int N=int(uSteps); float mu=dot(rd,uSunDir),ph=.35+.9*pow(max(mu,0.),6.);
  vec2 sd=normalize(uSunDir.xz+vec2(1e-4)); vec3 sun=uSunColor*.3183;
  for(int i=0;i<N;i++){
    if(t>t1||T<.015) break; vec3 p=uCam+rd*t; float y=p.y-uD.z,h=clamp(y/uA.w,0.,1.2); vec2 q=p.xz-axis(h); float r=length(q),Rf=uA.z*prof(h),ro=max(Rf*1.6,h>.9?wall()*1.25:0.); if(y<uD.y*1.7) ro=max(ro,uD.x*1.6);
    float gap=r-ro, st=max(min(Rf,uD.x)*.17,t*.0022); if(gap>st){ t+=max(st,gap*.62)*(i==0?.4+.6*jit:1.); in0=false; continue; }
    if(!in0){ in0=true; t+=st*jit; p=uCam+rd*t; if(t>t1) break; }
    float u; vec2 d=dens(p,t,u);
    if(d.x>.004){ float sig=d.x*mix(7./max(Rf,3.),6.5/uD.x,d.y)*(h>.93?.35:1.); float a=1.-exp(-sig*st);
      vec2 qn=q/max(r,.1); float form=.62+.38*dot(qn,sd), dep=mix(.42,1.,smoothstep(.25,1.05,u)); // depth inside the column stands in for occlusion
      dep*=mix(.30,1.55,smoothstep(.28,.80,tx)); vec3 alb=mix(vec3(.80,.83,.86),vec3(.34,.325,.305),uD.w*(1.-.75*d.y)); float cl=smoothstep(.55,1.,h);
      vec3 S=alb*(uSkyAmbient*(mix(.95,.42,cl)*dep*form+.12)+sun*ph*mix(form*dep,.25,cl));
      vec3 fd=p-uFl.xyz; S+=alb*vec3(.72,.84,1.)*uFl.w*40./(1.+dot(fd,fd)/9e3);
      C+=T*a*S; tw+=T*a*t; T*=1.-a; }
    t+=st*(d.x>.004?1.:1.35);
  }
  finish(C,T,tw,rd);
}`;

// uA: x, z, base radius, top height  uB: wind drift x,z at the top, t, umbrella radius  uC: strength, ash 0..1, vent y, surge radius  uD: glow, rise speed, seaY, surge height
const PLUME = HEAD + /* glsl */`
uniform vec4 uA,uB,uC,uD;
float shape(vec3 p,out float u,out float y,out vec2 q,out float R){ // coarse signed fraction: >0 inside
  y=p.y-uC.z; float H=uA.w,h=max(y,0.)/H; q=p.xz-uA.xy-uB.xy*pow(h,1.6); float r=length(q); R=uA.z+.155*max(y,0.)*(1.+.25*h); float col=1.-r/R; col=min(col,(1.02-h)*5.);
  float um=1.-length(vec2(r/max(uB.w,1.),(h-.90)/(.13*(1.-.45*min(1.,r/max(uB.w,1.)))))); u=max(col,um*.9); if(um*.9>col) R=max(R,H*.16);
  if(y<0.) u=-1.; float sy=(p.y-uD.z)/max(uD.w,1.),sr=length(p.xz-uA.xy); if(uC.w>1.&&sy<1.6){ float s=1.-length(vec2(sr/uC.w,sy*(1.2-.35*sr/uC.w))); s=min(s*1.5,.55); if(s>u){ u=s; R=uD.w*1.3; q=p.xz-uA.xy; } } return u; }
float dens(vec3 p,out float hot){
  float y,R; vec2 q; float u; shape(p,u,y,q,R); hot=0.; if(u<-.42) return 0.; float ti=uB.z,L=uA.z*1.7+.115*max(y,0.);
  // two overlapping flow phases, so the billows climb and roll outward for ever without stretching
  float per=clamp(L*2.4/uD.y,2.2,26.),a=fract(ti/per),b=fract(ti/per+.5),w=abs(a-.5)*2.; float v=uD.y*(.35+.75*clamp(u,0.,1.)); vec2 od=q/max(length(q),1.);
  vec3 s1=vec3(q.x,p.y,q.y)-vec3(od.x*.3,1.,od.y*.3)*v*(a-.5)*per, s2=vec3(q.x,p.y,q.y)-vec3(od.x*.3,1.,od.y*.3)*v*(b-.5)*per+L*3.7;
  float f=1./(L*3.1); vec2 n=mix(nz(s1*f),nz(s2*f+.37),w); vec2 m=mix(nz(s1*f*3.3),nz(s2*f*3.3+.11),w); float e=u+(n.g-.55)*.95+(n.r-.5)*.35+(m.g-.5)*.30; float d=smoothstep(.0,.16,e);
  hot=smoothstep(.1,.8,u)*n.g; return d; }
void main(){
  vec2 n=vUv*2.-1.; vec3 rd=normalize(uRayF+n.x*uRayX+n.y*uRayY); o=vec4(0); float t0,t1; if(!bounds(rd,t0,t1)) return; t1=min(t1,sceneT(rd)); if(t0>=t1) return;
  int N=int(uSteps); float jit=fract(ign(floor(gl_FragCoord.xy))+uJit),T=1.,tw=0.,t=t0; vec3 C=vec3(0),sun=uSunColor*.3183; float mu=dot(rd,uSunDir),ph=.7+.9*pow(max(mu,0.),5.); bool first=true;
  for(int i=0;i<N;i++){
    if(t>t1||T<.015) break; vec3 p=uCam+rd*t; float y,R,u; vec2 q; shape(p,u,y,q,R); float st=max(R*.11,t*.003); if(u<-.45){ t+=max(st,min(-u-.3,1.4)*R*.55)*(first?jit+.3:1.); first=false; continue; }
    if(first){ first=false; t+=st*jit; p=uCam+rd*t; }
    float hot,d=dens(p,hot);
    if(d>.01){ float sig=d*7.5/R*uC.x,a=1.-exp(-sig*st),x,od=0.,yy,RR,uu; vec2 qq; for(int j=1;j<4;j++){ shape(p+uSunDir*R*.30*float(j*j)*.55,uu,yy,qq,RR); od+=smoothstep(-.1,.25,uu)*float(j); } { float h1; od+=2.2*dens(p+uSunDir*R*.10,h1); } // the near sample keeps the billows, so every lobe shades its neighbour
      float ao=mix(1.,.30,smoothstep(.02,.42,u)); vec3 alb=mix(vec3(.86,.87,.88),vec3(.17,.155,.145),uC.y); float up=clamp(y/uA.w,0.,1.);
      vec3 S=alb*(uSkyAmbient*(.38+.62*ao)*(.62+.38*up)+sun*ph*(exp(-od*.75)*.85+.12*exp(-od*.2))*(.45+.55*ao));
      float gr=length(p.xz-uA.xy)/(uA.z*1.7+12.); float gl=uD.x*exp(-max(y,0.)/(uA.z*2.2+30.)-gr*gr); S+=vec3(1.,.30,.055)*gl*(.10+1.9*hot*hot)*(alb+.25); // lit from inside by the fountain
      vec3 fd=p-uFl.xyz; S+=alb*vec3(.80,.78,1.)*uFl.w*70./(1.+dot(fd,fd)/max(2.2e4,.004*uA.w*uA.w));
      C+=T*a*S; tw+=T*a*t; T*=1.-a; }
    t+=st;
  }
  finish(C,T,tw,rd);
}`;

// Gas from the sea floor: a low cloud that hugs the water, a flame front that runs through it, one fireball that lifts off, rolls and turns to smoke. All of it is one body.
// uA: x, z, cloud radius, cloud height  uB: t, front radius (<0 = not lit), front speed, sea y  uC: ball height, radius, half height, heat 0..1.2  uD: cloud density, ball density, soot paleness, rise speed  uE: drift x, z of the ball, stem radius, wash of light in the cloud
const GAS = HEAD + /* glsl */`
uniform vec4 uA,uB,uC,uD,uE;
vec3 bb(float t){ t=clamp(t,0.,1.25); float t2=t*t; return vec3(t2*1.1,t2*t*sqrt(t)*.50,t2*t2*t2*.10)*(30.+60.*smoothstep(.85,1.2,t))*smoothstep(.12,.42,t); }
void main(){
  vec2 nn=vUv*2.-1.; vec3 rd=normalize(uRayF+nn.x*uRayX+nn.y*uRayY); o=vec4(0); float t0,t1; if(!bounds(rd,t0,t1)) return; float sT=sceneT(rd); t1=min(t1,sT); if(t0>=t1) return;
  float jit=fract(ign(floor(gl_FragCoord.xy))+uJit),T=1.,tw=0.,t=t0; vec3 C=vec3(0),sun=uSunColor*.3183; int N=int(uSteps*(uC.w>0.||uD.x>0.?1.:.5)); float mu=dot(rd,uSunDir),ph=.7+.9*pow(max(mu,0.),5.); bool first=true; float nk=mix(1.,.33,uNight),R0=uA.z,lay=max(uA.w,.5);
  for(int i=0;i<N;i++){
    if(t>t1||T<.015) break; vec3 p=uCam+rd*t; float y=p.y-uB.w,ay=max(y,0.); vec2 q=p.xz-uA.xy; float r=length(q);
    // coarse shapes first: how deep inside each of them
    vec2 qb=q-uE.xy*clamp(ay/max(uC.x,1.),0.,1.5); float rb=length(qb); vec3 bq=vec3(rb/uC.y,(y-uC.x)/uC.z,0.); float by=(y-uC.x)/uC.z; float ub=uD.y>0.?1.-length(vec2(bq.x,by<0.?by*1.25:by)):-9.; // the cap
    float us=uD.y>0.&&uE.z>0.?min(1.-rb/(uE.z*(1.+.35*exp(-ay/(uE.z*.6+1.)))),(uC.x-y)/(uE.z)+.3):-9.; // the stem that feeds it
    float lit=uB.y-r, age=lit/max(uB.z,1.), fh=lay*(1.3+7.*smoothstep(0.,1.2,age)*sqrt(max(1.-r*r/(R0*R0*1.1),0.)))*exp(-max(age-.6,0.)*.95), uf=uB.y>0.&&age>-.9&&age<6.?min(min(1.-ay/max(fh,.5),(age+.05)*1.6),(1.-r/R0)*4.5):-9.; // burning behind the front
    float burnt=uB.y>0.?smoothstep(.1,.35,age):0., ug=uD.x>0.?min(1.-ay/lay,(1.-r/R0)*3.6):-9.;
    float big=max(max(ub,us),uf), L=R0*.42; float st0=max(mix(L*.042,min(lay*.26,L*.042),smoothstep(-1.1,-.4,ug)*(1.-burnt)),t*.008)*(1.+8.*pow((float(i)+jit)/float(N),2.)); /* fine at first, long later. The jitter must grow with the step, or the late samples line up in shells that show as straight edges */
    if(big<-.55&&(ug<-.55||burnt>.98)){ t+=st0*1.8*(first?jit:1.); first=false; continue; } if(first){ first=false; t+=st0*jit; continue; }
    float per=clamp(L*1.7/max(uD.w,1.),1.4,9.),a=fract(uB.x/per),b=fract(uB.x/per+.5),w=abs(a-.5)*2.; // the billows climb inside and roll over outward: two phases of the same flow
    float vin=clamp(1.-rb/max(uC.y,1.),-.4,1.); vec2 od=qb/(rb+uA.z*.25); vec3 V=vec3(od.x*(.25+.55*max(by,0.)),.25+1.1*vin,od.y*(.25+.55*max(by,0.)))*uD.w; V=mix(V,vec3(-od.x*.35,1.,-od.y*.35)*uD.w*.8,smoothstep(-1.1,1.1,uf-max(ub,us))); V=mix(vec3(.05,.03,.04)*L,V,smoothstep(-1.6,.1,big));
    vec3 P=vec3(qb.x,p.y,qb.y); float f=1./(L*1.9); vec3 s1=(P-V*(a-.5)*per)*f,s2=(P-V*(b-.5)*per)*f+.37; vec2 n=mix(nz(s1),nz(s2),w),m=mix(nz(s1*3.1+n.xyx*.10),nz(s2*3.1+n.xyx*.10),w); float m3=mix(.5,textureLod(uN,(P-V*(a-.5)*per)*f*8.3,0.).g,w);
    float er=(n.g-.55)*.95+(n.r-.5)*.55+(m.g-.5)*.40+(m3-.5)*.34;
    float db=max(smoothstep(.0,.20,ub*1.1+er)*uD.y,smoothstep(0.,.25,us*.8+er)*uD.y*.9), df=smoothstep(.0,.30,uf*.9+er*1.15), dg=smoothstep(-.05,.85,ug*1.1+(n.r-.5)*2.1+(m.r-.5)*1.1+(m.g-.5)*.4)*uD.x*(1.-smoothstep(-.10,.10,uB.y>0.?age+er*.22:-1.));
    float cut=smoothstep(0.,max(L*.10,1.),sT-t)*smoothstep(-.3,max(lay*.12,1.),y+er); { float nr=mix(.10,1.,smoothstep(0.,L*.7,t)); cut*=nr; dg*=mix(.4,1.,nr); } { float e1=smoothstep(-.55,-.32,big); cut*=e1; dg*=smoothstep(-.55,-.32,ug); } /* what is skipped above must have faded out before */ db*=cut; df*=cut; dg*=smoothstep(0.,lay*.35+.5,sT-t);
    float dens=db*5.5/max(uC.y,2.)+df*3.2/lay+dg*.55/lay; if(dens>1e-5){ float A=1.-exp(-dens*st0);
      float in1=clamp(max(ub*1.1,us)+er,0.,1.);
      // heat: hottest inside and low; soot closes over it from the outside and from the top, in patches, until only embers glow through the folds
      float crv=(n.g-.52)*1.05+(m.g-.5)*.72+(m3-.5)*.6+(n.r-.5)*.45, hb=uC.w*(.51+.30*smoothstep(.0,.75,in1)+crv*mix(1.55,1.,min(uC.w,1.)))-.30*(1.-uC.w)*(1.2-in1)-.14*clamp(by,0.,1.)*uC.w, hf=.54+crv+.22*smoothstep(.5,0.,ay/max(fh,1.))-.34*smoothstep(.5,2.4,age);
      float od=0.; for(int j=1;j<3;j++){ vec3 z=P+uSunDir*uC.y*.28*float(j); od+=smoothstep(-.1,.35,1.-length(vec2(length(z.xz)/uC.y,(z.y-uB.w-uC.x)/uC.z)))*float(j)*1.1; } od*=uD.y;
      float fold=mix(.35,1.35,smoothstep(.25,.80,n.g*.6+m.g*.4)); vec3 alb=mix(vec3(.052,.046,.041),vec3(.30,.285,.27),uD.z);
      vec3 Sb=alb*(uSkyAmbient*(.45+.35*clamp(by*.5+.5,0.,1.))*fold+sun*ph*exp(-od*.8)*fold*1.3)+alb*vec3(1.,.40,.12)*6.*uC.w*uC.w*exp(-ay/(uC.x+uC.z)*1.2); vec3 Eb=bb(hb*.93)*smoothstep(.05,.4,uC.w)*.42*nk; Sb+=Eb; Sb=mix(Sb,vec3(.10,.09,.085)*uSkyAmbient,0.);
      vec3 Sf=bb(hf*.93)*.42*nk+alb*.4*(uSkyAmbient*.6*fold+sun*fold*.5); vec3 Sg=vec3(.86,.90,.92)*(uSkyAmbient*(.40+.75*m.r)+sun*ph*(.25+.6*exp(-max(ug,0.)*1.5))*(.45+1.1*n.r))+vec3(1.,.42,.12)*uE.w*nk*nk/(1.+pow(max(-age,0.)*2.2,2.));
      vec3 fd=p-uFl.xyz; Sg+=vec3(.8)*uFl.w*4./(1.+dot(fd,fd)/2e3);
      float wb=db*5.5/max(uC.y,2.),wf=df*3.2/lay,wg=dg*.55/lay; vec3 c=(Sb*wb+Sf*wf+Sg*wg)/dens; C+=T*A*c; tw+=T*A*t; T*=1.-A; }
    t+=st0;
  }
  finish(C,T,tw,rd);
}`;

// curtain of water thrown up around a great impact: a flaring, torn cylinder. uA: x, z, foot radius, height of the jets  uB: flare, thickness, t, seed  uC: strength, breaking up 0..1, fire glow, sea y
const CROWN = HEAD + /* glsl */`
uniform vec4 uA,uB,uC;
float dens(vec3 p,out float sd){ vec2 q=p.xz-uA.xy; float y=p.y-uC.w,r=length(q),h=clamp(y/uA.w,0.,1.3),an=atan(q.y,q.x)*.15915494; float rc=uA.z+uB.x*uA.w*h*(.35+.65*h),th=uB.y*(.75+1.1*h); sd=(r-rc)/th; if(abs(sd)>1.8||y<-3.) return 0.;
  vec2 n0=nz(vec3(an*3.,uB.w,h*.15)),n1=nz(vec3(an*11.,h*.35-uB.z*.03,uB.w+.3)),n2=nz(vec3(an*34.,h*1.1-uB.z*.07,sd*.12+uB.w)),n3=nz(p*vec3(1.,.45,1.)/(uA.z*.42)-vec3(0.,uB.z*.10,0.));
  float top=.30+.62*n0.r+.55*n1.g*n1.g+.30*(n2.g-.4); float e=1.15-sd*sd*.75-(1.-n3.g)*.62-(1.-n2.r)*(.35+.9*h)-uC.y*(.4+1.1*h)*1.4; e*=smoothstep(top,top*.62,h); return smoothstep(.02,.42,e); }
void main(){
  vec2 n=vUv*2.-1.; vec3 rd=normalize(uRayF+n.x*uRayX+n.y*uRayY); o=vec4(0); float t0,t1; if(!bounds(rd,t0,t1)) return; t1=min(t1,sceneT(rd)); if(t0>=t1) return;
  float jit=fract(ign(floor(gl_FragCoord.xy))+uJit),T=1.,tw=0.,t=t0; vec3 C=vec3(0),sun=uSunColor*.3183; int N=int(uSteps)+24; float mu=dot(rd,uSunDir),ph=.65+1.3*pow(max(mu,0.),5.),lh=length(rd.xz)+.05; bool in0=false;
  for(int i=0;i<N;i++){ if(t>t1||T<.02) break; vec3 p=uCam+rd*t; float sd,d=dens(p,sd),th=uB.y*(.75+1.1*clamp((p.y-uC.w)/uA.w,0.,1.3)),st=max(th*.26,t*.002); if(abs(sd)>1.9){ t+=max(st,(abs(sd)-1.7)*th*.7/lh)*(in0?1.:.6+.5*jit); in0=true; continue; }
    if(d>.01){ float h=clamp((p.y-uC.w)/uA.w,0.,1.2),a=1.-exp(-d*uC.x*3.4*st/th),s1,od=dens(p+uSunDir*th*.7,s1)*1.3+dens(p+uSunDir*th*2.2,s1)*1.6; vec2 q=normalize(p.xz-uA.xy); float face=.5+.5*dot(q,normalize(uSunDir.xz+vec2(1e-4)));
      vec3 S=vec3(.90,.935,.95)*(uSkyAmbient*(.55+.45*h)*(.65+.35*face)+sun*ph*(exp(-od)*.8+.2*exp(-od*.25))*(.35+.65*face)); S+=vec3(1.,.42,.13)*uC.z*exp(-h*2.2)*(.4+.6*smoothstep(.6,-.8,sd)); C+=T*a*S; tw+=T*a*t; T*=1.-a; }
    t+=st; }
  finish(C,T,tw,rd);
}`;

const COMP = DEPTH_GLSL + /* glsl */`
precision highp sampler2D; uniform sampler2D uV,uDepth; uniform float uWide; out vec4 o;
void main(){ ivec2 px=ivec2(gl_FragCoord.xy),sz=textureSize(uV,0); vec2 f=(vec2(px)+.5)*.5-.5; ivec2 b=ivec2(floor(f)); f-=vec2(b); float D=viewZ(texelFetch(uDepth,px,0).r); vec4 s=vec4(0); float ws=0.;
  if(uWide>.5){ ivec2 c=ivec2(floor(f+.5)); for(int i=0;i<9;i++){ ivec2 k=c+ivec2(i%3-1,i/3-1),q=clamp(b+k,ivec2(0),sz-1); vec2 e=vec2(k)-f; float d=viewZ(texelFetch(uDepth,q*2,0).r),w=exp(-dot(e,e)*.8)/(.02+min(abs(d-D)/min(d,D),4.))+1e-5; s+=texelFetch(uV,q,0)*w; ws+=w; } } // burning gas: nine samples take the grain of the ray steps out
  else for(int i=0;i<4;i++){ ivec2 k=ivec2(i&1,i>>1),q=clamp(b+k,ivec2(0),sz-1); float d=viewZ(texelFetch(uDepth,q*2,0).r),w=(k.x==1?f.x:1.-f.x)*(k.y==1?f.y:1.-f.y)/(.02+min(abs(d-D)/min(d,D),4.))+1e-5; s+=texelFetch(uV,q,0)*w; ws+=w; }
  o=s/ws; if(o.a<.002) discard; }`;

export class Volumes {
  constructor(G) {
    this.G = G; const r = G.renderer, prev = r.getRenderTarget(); this.list = []; this.frame = 0; this.flash = new THREE.Vector4();
    this.noise = new THREE.WebGL3DRenderTarget(64, 64, 64, { depthBuffer: false, format: THREE.RGFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); const nt = this.noise.texture; nt.wrapS = nt.wrapT = nt.wrapR = THREE.RepeatWrapping;
    const p = new Pass('dw-disaster-noise', NOISE, { uZ: { value: 0 } }); for (let z = 0; z < 64; z++) { p.uniforms.uZ.value = (z + .5) / 64; p.render(r, this.noise, z); } p.dispose();
    this.rt = makeRT(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.rt.scissorTest = true; const V3 = () => ({ value: new THREE.Vector3() }), V4 = () => ({ value: new THREE.Vector4() });
    this.u = { ...env.u, ...occU, uN: { value: nt }, uDepth: { value: G.pipeline.depthTexture }, uCam: V3(), uRayF: V3(), uRayX: V3(), uRayY: V3(), uBox0: V4(), uBox1: V4(), uFl: { value: this.flash }, uJit: { value: 0 }, uSteps: { value: 72 }, uHalf: { value: new THREE.Vector2() }, uA: V4(), uB: V4(), uC: V4(), uD: V4(), uE: V4() }; fireVolume(G)?.users.add(this.u.uDepth); // see the waves too
    const o = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
    this.pass = { funnel: new Pass('dw-funnel', FUNNEL, this.u, o), plume: new Pass('dw-plume', PLUME, this.u, o), crown: new Pass('dw-crown', CROWN, this.u, o), gas: new Pass('dw-gas', GAS, this.u, o) };
    this.mesh = new THREE.Mesh(TRIANGLE, new THREE.RawShaderMaterial({ name: 'dw-volume-comp', glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; void main(){ gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'precision highp float; precision highp int;\n' + COMP, uniforms: { uWide: this.wide = { value: 0 }, uV: { value: this.rt.texture }, uDepth: this.u.uDepth, uNear: env.u.uNear, uFar: env.u.uFar }, ...o, depthTest: false, depthWrite: false, toneMapped: false }));
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = -5; this.mesh.name = 'disaster-volumes'; this.mesh.onBeforeRender = (R, s, cam) => this._march(R, cam); r.setRenderTarget(prev);
  }
  async compile() { const r = this.G.renderer, prev = r.getRenderTarget(); const j = [this.pass.funnel.compile(r, this.rt), this.pass.plume.compile(r, this.rt), this.pass.crown.compile(r, this.rt), this.pass.gas.compile(r, this.rt)]; r.setRenderTarget(prev); await Promise.all(j); }
  /** kind 'funnel' | 'plume'; the owner fills A..D, min and max (Vector3) every frame. */
  add(kind) { const v = { kind, A: new THREE.Vector4(), B: new THREE.Vector4(), C: new THREE.Vector4(), D: new THREE.Vector4(), E: new THREE.Vector4(), min: new THREE.Vector3(), max: new THREE.Vector3(), key: 0 }; this.list.push(v); this.mesh.visible = true; return v; }
  remove(v) { const i = this.list.indexOf(v); if (i >= 0) this.list.splice(i, 1); this.mesh.visible = this.list.length > 0; }
  warm(r, cam) { const L = ['funnel', 'plume', 'crown', 'gas'].map(k => { const v = this.add(k), c = cam.position; v.A.set(c.x, c.z, 5, 10); v.B.set(.1, 5, 0, 0); v.min.set(c.x - 20, 0, c.z - 20); v.max.set(c.x + 20, 20, c.z + 20); return v; }); this._march(r, cam); for (const v of L) this.remove(v); }
  _march(r, cam) {
    if (cam.isArrayCamera || !this.list.length) return; const prev = r.getRenderTarget(), P = this.G.pipeline, w = Math.ceil(P.width / 2), h = Math.ceil(P.height / 2), u = this.u, rt = this.rt; if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    const e = cam.matrixWorld.elements, q = cam.projectionMatrix.elements, c = u.uCam.value.set(e[12], e[13], e[14]), X = u.uRayX.value.set(e[0], e[1], e[2]).divideScalar(q[0]), Y = u.uRayY.value.set(e[4], e[5], e[6]).divideScalar(q[5]), F = u.uRayF.value.set(-e[8], -e[9], -e[10]); F.addScaledVector(X, q[8]).addScaledVector(Y, q[9]);
    this.wide.value = +this.list.some(v => v.kind === 'gas');
    // full-resolution pixel 2i stands for half pixel i: shift the rays by that half pixel
    u.uJit.value = (this.frame++ % 64) * .61803399 % 1; const Q = env.quality; u.uSteps.value = Q === 'ultra' ? 96 : Q === 'medium' ? 48 : 72; const ac = r.autoClear; r.autoClear = false;
    rt.scissor.set(0, 0, w, h); r.setRenderTarget(rt); const col = r.getClearColor(_c), al = r.getClearAlpha(); r.setClearColor(0, 0); r.clear(true, false, false); r.setClearColor(col, al);
    for (const v of this.list) v.key = Math.hypot((v.min.x + v.max.x) / 2 - c.x, (v.min.z + v.max.z) / 2 - c.z); this.list.sort((a, b) => b.key - a.key);
    for (const v of this.list) {
      let x0 = 1, x1 = -1, y0 = 1, y1 = -1, near = false; for (let i = 0; i < 8; i++) { _v.set(i & 1 ? v.max.x : v.min.x, i & 2 ? v.max.y : v.min.y, i & 4 ? v.max.z : v.min.z, 1).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(cam.projectionMatrix); if (_v.w < 1) { near = true; continue; } const a = _v.x / _v.w, b = _v.y / _v.w; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
      if (near) { x0 = y0 = -1; x1 = y1 = 1; } x0 = Math.max(0, Math.floor((x0 * .5 + .5) * w) - 1); x1 = Math.min(w, Math.ceil((x1 * .5 + .5) * w) + 1); y0 = Math.max(0, Math.floor((y0 * .5 + .5) * h) - 1); y1 = Math.min(h, Math.ceil((y1 * .5 + .5) * h) + 1); if (x1 <= x0 || y1 <= y0) continue;
      rt.scissor.set(x0, y0, x1 - x0, y1 - y0); u.uBox0.value.set(v.min.x, v.min.y, v.min.z, 0); u.uBox1.value.set(v.max.x, v.max.y, v.max.z, 0); u.uA.value.copy(v.A); u.uB.value.copy(v.B); u.uC.value.copy(v.C); u.uD.value.copy(v.D); u.uE.value.copy(v.E); const p = this.pass[v.kind]; p.material.uniformsNeedUpdate = true; p.render(r, rt);
    }
    r.autoClear = ac; r.setRenderTarget(prev);
  }
}
const _v = new THREE.Vector4(), _c = new THREE.Color();
