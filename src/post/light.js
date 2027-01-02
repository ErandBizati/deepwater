// Light that comes back from things: one bounce of indirect light, mirror images, street lamps on whatever stands near them, contact shadows.
// Half resolution, spread over frames, smoothed, then put onto the opaque picture in OPAQUE_FRAG. The surfaces tell what they are made of through the alpha of rtScene (core/lights.js).
// All rays run through the opaque picture as it is before haze and before the sea. What the picture does not show, the sky picture and the ground colour fill in.
import { LAMPMAP_GLSL } from './lampmap.js';
import * as THREE from 'three';
import { env } from '../core/env.js';
import { DEPTH_GLSL } from '../core/glsl.js';
import { TAG_GLSL } from '../core/lights.js';
import { cityU } from '../city/material.js';
import { Pass, makeRT } from './fullscreen.js';

const V = value => ({ value });
export const RAYS = 'uniform vec3 uCam,uRayF,uRayX,uRayY; vec3 ray(vec2 uv){vec2 n=uv*2.-1.;return uRayF+n.x*uRayX+n.y*uRayY;}\n';
const IGN = 'float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}\n';
const LUM = 'const vec3 Y=vec3(.2126,.7152,.0722);\n';

// o0: light leaving the surface, view depth. o1: world normal, tag.
const PRE = DEPTH_GLSL + RAYS + LUM + TAG_GLSL + /* glsl */`
uniform sampler2D uColor,uDepth,uExp; uniform vec2 uFull;
vec3 at(ivec2 p){ p=clamp(p,ivec2(0),ivec2(uFull)-1); return ray((vec2(p)+.5)/uFull)*viewZ(texelFetch(uDepth,p,0).r); }
void main(){ ivec2 c=ivec2(gl_FragCoord.xy)*2; c=min(c,ivec2(uFull)-1); float d=texelFetch(uDepth,c,0).r; vec4 k=texelFetch(uColor,c,0);
  if(d>=1.){ o0=vec4(0.,0.,0.,6e4); o1=vec4(0.,1.,0.,1.); return; }
  float z=viewZ(d); vec3 P=at(c),l=at(c-ivec2(1,0)),r=at(c+ivec2(1,0)),b=at(c-ivec2(0,1)),t=at(c+ivec2(0,1));
  vec3 dx=abs(length(l)-length(P))<abs(length(r)-length(P))?P-l:r-P,dy=abs(length(b)-length(P))<abs(length(t)-length(P))?P-b:t-P; vec3 N=cross(dx,dy); float q=dot(N,N); N=q>1e-20?N/sqrt(q):-normalize(P); if(dot(N,P)>0.) N=-N;
  if(abs(k.a)>=2.){ vec3 m=surfN(k.a),v=-normalize(P); float c=dot(m,v); if(c<.03) m=normalize(m+v*(.03-c)); N=m; }
  vec3 col=max(k.rgb,0.); if(!(dot(col,Y)<1e5)) col=vec3(0.); float hi=14./max(texelFetch(uExp,ivec2(0),0).r,1e-3),y=dot(col,Y); col*=min(1.,hi/max(y,1e-5));
  o0=vec4(col,min(z,6e4)); o1=vec4(N,k.a); }`;

// One bounce: along two lines across the picture the highest thing seen so far is kept; whatever rises above it adds its light by the share of the hemisphere that it covers. a = open part of the hemisphere.
const GI = RAYS + IGN + /* glsl */`
uniform sampler2D uPre,uNrm; uniform vec2 uHalf; uniform float uFrame,uPx; uniform int uSteps;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec4 c=texelFetch(uPre,p,0); float z=c.a; if(z>700.){ o=vec4(0.,0.,0.,1.); return; }
  vec3 N=texelFetch(uNrm,p,0).xyz,P=ray(vUv)*z; P+=N*(.004+z*.0006); float R=5.+z*.10,pr=clamp(R/z*uPx,6.,uHalf.y*.42);
  float a0=fract(ign(gl_FragCoord.xy)+uFrame*.618034),j=fract(ign(gl_FragCoord.yx+37.7)+uFrame*.7548777); vec3 sum=vec3(0.); float occ=0.; ivec2 hi=ivec2(uHalf)-1;
  for(int s=0;s<4;s++){ float a=(float(s)+a0)*1.5707963; vec2 d=vec2(cos(a),sin(a)); float h=0.;
    for(int i=0;i<8;i++){ if(i>=uSteps) break; float t=(float(i)+j)/float(uSteps); ivec2 q=p+ivec2(d*(1.5+t*t*pr)); if(any(lessThan(q,ivec2(0)))||any(greaterThan(q,hi))) break;
      vec4 v=texelFetch(uPre,q,0); if(v.a>5e4) continue; vec3 D=ray((vec2(q)+.5)/uHalf)*v.a-P; float l=length(D); if(l<1e-4) continue; float e=dot(D,N)/l; if(e<=h+.01) continue;
      float w=clamp(1.7-1.7*l/R,0.,1.); if(w<=0.) continue; float n=mix(h,e,w); float f=dot(texelFetch(uNrm,q,0).xyz,-D/l); float k=n*n-h*h; sum+=v.rgb*k*smoothstep(-.05,.25,f); occ+=k; h=n; } }
  o=vec4(sum*.25,1.-occ*.25); }`;

// Mirror images. rgb = light seen, already times a; a = how sure.
const SSR = DEPTH_GLSL + RAYS + IGN + TAG_GLSL + /* glsl */`
uniform sampler2D uPre,uNrm,uDepth; uniform vec2 uHalf,uFull; uniform float uFrame; uniform mat4 uVPr; uniform int uSteps;
void main(){ o=vec4(0.); ivec2 p=ivec2(gl_FragCoord.xy); float z=texelFetch(uPre,p,0).a; if(z>400.) return; vec4 g=texelFetch(uNrm,p,0); Surf s=surf(g.a); if(!s.ok||s.rough>.6||s.spec<.012) return;
  vec3 N=g.xyz; ivec2 hi=ivec2(uHalf)-1; for(int i=0;i<8;i++){ float a=float(i)*2.399963,q0=sqrt((float(i)+.7)/8.)*3.2; ivec2 q=clamp(p+ivec2(round(vec2(cos(a),sin(a))*q0)),ivec2(0),hi); vec3 m=texelFetch(uNrm,q,0).xyz; float k=smoothstep(.985,.998,dot(m,g.xyz))*step(abs(texelFetch(uPre,q,0).a-z),.06*z); N+=m*k; } // evens out the 256 steps of the stored direction
  N=normalize(N);
  vec3 P=ray(vUv)*z,v=normalize(P),r=reflect(v,N); float n1=ign(gl_FragCoord.xy+uFrame*5.588),n2=ign(gl_FragCoord.yx+uFrame*3.17+11.); { float a=6.2831853*n1,m=s.rough*s.rough*sqrt(n2)*.9; r=normalize(r+m*vec3(cos(a),sin(a)*.6,sin(a))); if(dot(r,N)<.02) return; }
  P+=N*(.01+z*.0015); float L=min(70.+z,220.); vec4 a=uVPr*vec4(P,1.),b=uVPr*vec4(P+r*L,1.); if(b.w<uNear*1.5){ float t=(a.w-uNear*1.5)/(a.w-b.w); if(t<=0.) return; b=mix(a,b,t); }
  vec3 A=vec3(a.xy/a.w*.5+.5,1./a.w),B=vec3(b.xy/b.w*.5+.5,1./b.w),D=B-A; { vec2 e=abs(D.xy); float m=1.; if(e.x>1e-6) m=min(m,((D.x>0.?1.:0.)-A.x)/D.x); if(e.y>1e-6) m=min(m,((D.y>0.?1.:0.)-A.y)/D.y); D*=clamp(m,0.,1.); }
  float len=length(D.xy*uHalf); if(len<1.5) return; int n=uSteps; float j=fract(n1+n2),t0=0.,hit=-1.; ivec2 F=ivec2(uFull)-1;
  for(int i=0;i<40;i++){ if(i>=n) break; float t=(float(i)+.35+.65*j)/float(n); t=max(t*t,min(1.,(float(i)+1.)*1.6/len)); vec3 q=A+D*t; float zr=1./q.z,zs=viewZ(texelFetch(uDepth,clamp(ivec2(q.xy*uFull),ivec2(0),F),0).r),zp=1./(A.z+D.z*t0),dz=zr-zs;
    if(dz>0.){ float th=max(abs(zr-zp)*1.5,.35+.04*zs); if(dz<th){ float x=t0,y=t; for(int k=0;k<5;k++){ float m=(x+y)*.5; vec3 u=A+D*m; if(1./u.z>viewZ(texelFetch(uDepth,clamp(ivec2(u.xy*uFull),ivec2(0),F),0).r)) y=m; else x=m; } hit=y; break; } } t0=t; if(t>=1.) break; }
  if(hit<0.) return; vec3 q=A+D*hit; ivec2 h=clamp(ivec2(q.xy*uHalf),ivec2(0),hi); vec4 c=texelFetch(uPre,h,0); if(c.a>5e4||abs(c.a-1./q.z)>.5+.10*c.a) return;
  float back=smoothstep(.35,.0,dot(texelFetch(uNrm,h,0).xyz,r)); vec2 e=min(q.xy,1.-q.xy); float k=back*smoothstep(0.,.07,min(e.x,e.y))*(1.-smoothstep(.40,.62,s.rough))*(1.-smoothstep(250.,400.,z))*mix(.22,1.,smoothstep(.3,.8,N.y)); o=vec4(c.rgb*k,k); }`; // upright things see mostly what is off the picture: only a hint there

// Both over time. o0 bounce, o1 mirror.
const TIME = RAYS + /* glsl */`
uniform sampler2D uPre,uPreOld,uGi,uRe,uGiH,uReH,uVel; uniform mat4 uReproj; uniform vec2 uHalf; uniform float uReset;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy),hi=ivec2(uHalf)-1; float z=texelFetch(uPre,p,0).a; vec4 g=texelFetch(uGi,p,0),r=texelFetch(uRe,p,0); if(z>5e4){ o0=vec4(0.,0.,0.,1.); o1=vec4(0.); return; }
  vec4 a1=vec4(0),a2=vec4(0),b1=vec4(0),b2=vec4(0),bn=vec4(1e9),bx=vec4(-1e9); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 q=clamp(p+ivec2(x,y)*2,ivec2(0),hi),k=clamp(p+ivec2(x,y),ivec2(0),hi); vec4 v=texelFetch(uGi,q,0); a1+=v; a2+=v*v; v=texelFetch(uRe,k,0); b1+=v; b2+=v*v; }
  a1/=9.; b1/=9.; a2=sqrt(max(a2/9.-a1*a1,0.)); b2=sqrt(max(b2/9.-b1*b1,0.));
  vec4 vel=textureLod(uVel,vUv,0.); vec2 u=vUv+vel.xy; vec4 w=uReproj*vec4(ray(vUv)*z+uCam,1.); bool ok=uReset<.5&&all(greaterThan(u,vec2(0.)))&&all(lessThan(u,vec2(1.)));
  float zo=ok?textureLod(uPreOld,u,0.).a:0.,zp=vel.b>.5?z:w.w; ok=ok&&abs(zo-zp)<.06*zp+.12;
  if(!ok){ o0=a1; o1=b1; return; }
  vec4 h=textureLod(uGiH,u,0.),m=textureLod(uReH,u,0.); h=clamp(h,a1-a2*2.2-.02*a1,a1+a2*2.2+.02*a1); m=clamp(m,b1-b2*1.4,b1+b2*1.4); float mv=length(vel.xy*uHalf);
  o0=max(mix(h,g,.07),0.); o1=max(mix(m,r,mix(.10,.22,clamp(mv*.2,0.,1.))),0.); if(!(dot(o0,vec4(1.))<1e9)) o0=vec4(0.,0.,0.,1.); if(!(dot(o1,vec4(1.))<1e9)) o1=vec4(0.); }`;

const SMOOTH = TAG_GLSL + /* glsl */`
uniform sampler2D uPre,uNrm,uGi,uRe; uniform ivec2 uDir; uniform vec2 uHalf;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy),hi=ivec2(uHalf)-1; float z=texelFetch(uPre,p,0).a; vec4 n=texelFetch(uNrm,p,0),g=texelFetch(uGi,p,0),r=texelFetch(uRe,p,0); o0=g; o1=r; if(z>5e4) return; float wg=1.,wr=1.,ro=surf(n.a).rough,rad=mix(1.1,2.8,smoothstep(.03,.3,ro));
  for(int i=-3;i<=3;i++){ if(i==0) continue; ivec2 q=clamp(p+uDir*i*2,ivec2(0),hi); float zq=texelFetch(uPre,q,0).a,k=exp(-abs(zq-z)/(.025*z+.05)); vec3 m=texelFetch(uNrm,q,0).xyz; k*=pow(max(dot(m,n.xyz),0.),6.)+.02; float a=k*exp(-float(i*i)*.10); o0+=texelFetch(uGi,q,0)*a; wg+=a;
    q=clamp(p+uDir*i,ivec2(0),hi); zq=texelFetch(uPre,q,0).a; a=exp(-abs(zq-z)/(.03*z+.05))*exp(-float(i*i)/(rad*rad)); o1+=texelFetch(uRe,q,0)*a; wr+=a; }
  o0/=wg; o1/=wr; }`;

/** For OPAQUE_FRAG: puts it all on. Needs surf(), ray(), viewZ(), uDepth. col before haze -> col. */
export const APPLY_GLSL = TAG_GLSL + /* glsl */`
uniform sampler2D uGi,uRe,uNrm,uPreT,uLampT; uniform vec4 uLOn,uLampWin; uniform vec3 uGround,uSunColor; uniform samplerCube uEnvCube; uniform float uNight,uLFrame,uGiMax; uniform mat4 uVPr; uniform vec2 uLFull; uniform vec4 uPl[24],uPc[24]; uniform int uPn; uniform vec3 uFillM,uFillT; uniform float uNeon,uWhite; uniform float uEnvK,uStreet,uHalo; // on: bounce, mirror, contact, lamps
float contact(vec3 P,vec3 N,float z){ float L=.10+.018*z,s=0.; vec3 q=P+N*(.004+.0012*z); float j=fract(52.9829189*fract(dot(gl_FragCoord.xy+uLFrame*5.588238,vec2(.06711056,.00583715)))),jb=fract(j*7.13+uLFrame*.618034)*6.2832; vec3 sd=normalize(uSunDir+.11*sqrt(fract(j*3.77+uLFrame*.754878))*(cos(jb)*normalize(cross(uSunDir,vec3(.3,.1,.95)))+sin(jb)*normalize(cross(uSunDir,vec3(.95,.1,-.3))))); /* a wide sun: soft edge */ ivec2 hi=ivec2(uLFull)-1;
  for(int i=0;i<9;i++){ float t=(float(i)+.3+.7*j)/9.; vec3 w=q+sd*L*t*(.3+.7*t); vec4 c=uVPr*vec4(w,1.); ivec2 k=ivec2((c.xy/c.w*.5+.5)*uLFull); if(any(lessThan(k,ivec2(0)))||any(greaterThan(k,hi))) break; float dz=c.w-viewZ(texelFetch(uDepth,k,0).r); if(dz>.002+.0009*z&&dz<.06+L*.5) return 1.-t*t; }
  return 0.; }
${LAMPMAP_GLSL}// The hue of a surface from its picture, without the blue of the moon and the night sky: leaves stay green under a lamp.
vec3 hueOf(vec3 col,float y){ if(!(y>1e-5)) return vec3(1.); vec3 t=clamp(col/y,0.,2.6); if(uNight>.02){ const vec3 Y=vec3(.2126,.7152,.0722); vec3 w=uSkyAmbient+uSunColor*.3; w/=max(dot(w,Y),1e-5); t/=mix(vec3(1.),max(w,vec3(.2)),uNight); t=clamp(t/max(dot(t,Y),1e-4),0.,2.6); t=clamp(mix(vec3(1.),t,1.+.6*uNight),.05,2.8); } return t; }
// Lamps and signs seen through damp air: light scattered along the ray to depth z.
vec3 airOn(vec3 r,float z){ vec3 v=normalize(r),a=vec3(0.); float T=min(z*length(r),90.); for(int i=0;i<24;i++){ if(i>=uPn) break; vec3 L=uPl[i].xyz; float b=dot(L,v),h=sqrt(max(dot(L,L)-b*b,0.)); if(h>7.) continue; float q=max(h,.45); a+=uPc[i].rgb*(uPc[i].w>.5?.22:1.)*(atan((T-b)/q)+atan(b/q))/q*exp(-h*.55); } return a*uHalo*uNight; }
vec3 bounceOn(vec3 col,float tag,vec3 r,float z){
  Surf s=surf(tag); const vec3 Y=vec3(.2126,.7152,.0722); if(s.alb<=0.&&!s.ok) return col;
  vec2 q=(gl_FragCoord.xy*.5)-.5; ivec2 b=ivec2(floor(q)),hi=textureSize(uGi,0)-1; vec2 f=q-vec2(b); vec4 g=vec4(0.),m=vec4(0.); vec3 N=s.ok?surfN(tag):texelFetch(uNrm,min(ivec2(gl_FragCoord.xy)/2,hi),0).xyz; float w=1e-5;
  for(int i=0;i<4;i++){ ivec2 k=ivec2(i&1,i>>1),e=clamp(b+k,ivec2(0),hi); vec2 v=mix(1.-f,f,vec2(k)); float a=(v.x*v.y+.01)*exp(-abs(texelFetch(uPreT,e,0).a-z)/(.015*z+.03)); g+=texelFetch(uGi,e,0)*a; m+=texelFetch(uRe,e,0)*a;  w+=a; }
  if(w<3e-5){ g=vec4(0.,0.,0.,1.); m=vec4(0.); } else { g/=w; m/=w; } vec3 v=normalize(r),P=r*z; float y=dot(col,Y);
  vec3 tc=col; if(uNight>.02){ float k=uNight*(1.-smoothstep(.22,.55,y))*smoothstep(1.08,1.5,col.b/max(y,1e-5)); tc=col; col=mix(col,y*vec3(.97,1.,1.06),max(.8*k,.12*uNight*(1.-smoothstep(.04,.22,y)))); } // what the moon lights is pale, not painted blue
  vec3 tint=hueOf(mix(tc,col,.6),y); tint.b=mix(tint.b,min(tint.b,max(tint.r,tint.g)*1.1),uNight*(1.-smoothstep(.015,.08,y))); if(tag<0.) tint=mix(tint,clamp(tint,vec3(1.,.86,.55),vec3(1.38,1.,1.)),uNight); /* skin stays skin under a lamp */ vec3 alb=min(s.alb*mix(vec3(1.),tint,mix(.7,.95,uNight)),vec3(.92)); float far=1.-smoothstep(500.,900.,z);
  if(uLOn.z>0.&&z<60.&&uSunDir.y>.01){ float nl=dot(N,uSunDir); if(nl>.05){ vec3 dl=alb*uSunColor*.3183*nl; float am=dot(uSkyAmbient*alb,Y)*.8*s.occ,lit=clamp((y-am)/max(dot(dl,Y),1e-5),0.,1.); if(lit>.08) { float k=lit*contact(P,N,z)*uLOn.z*(1.-smoothstep(35.,60.,z)),t=clamp(dot(dl,Y)/max(y,1e-5),0.,.88)*k; col=mix(col*(1.-t),max(col-dl*k,col*.12),.35); } } }
  if(uLOn.x>0.){ vec3 e=min(g.rgb*(.8+.35*g.rgb/(g.rgb+1.)),vec3(uGiMax)); float air=step(.1,s.occ);
    vec3 a=alb*uSkyAmbient*s.occ*(1.-g.a)*(s.lamp?.12:.30); col*=1.-min(dot(a,Y)/max(dot(col,Y),1e-5),.32); // sky light that cannot reach the place
    if(!s.lamp) e+=air*(.5-.5*N.y)*uGround*(.35+.65*g.a);
    col+=alb*e*uLOn.x*far; }
  if(uLOn.w>0.&&!s.lamp&&s.occ>.1){ vec3 wp=uCam+P; vec2 u=(wp.xz+N.xz*1.2)*uLampWin.xy+uLampWin.zw; if(all(greaterThan(u,vec2(0.)))&&all(lessThan(u,vec2(1.)))){ vec4 t=textureLod(uLampT,u,0.); float h=max(0.,wp.y-t.a*32.); vec3 l=alb*lampMix(t.rgb,h)*1.7*(.62+.38*N.y)*uNight*uLOn.w*far; col+=l/(1.+.9*max(l.r,max(l.g,l.b))); } }
  if(uLOn.w>0.&&s.occ>.1&&z<900.){ // night: moon on what faces up and out, the glow of the street from below; then the shine of the nearest lamps, signs and shop fronts (what they light up is in the lamp map)
    float hy=smoothstep(2.,45.,uCam.y+P.y); col+=alb*(uFillM*(.55+.45*N.y)+uFillT*(1.-.75*hy)*(.75-.25*N.y))*uNight*far;
    float ro=max(s.rough,.10),a2=ro*ro*ro*ro; vec3 sp=vec3(0.),df=vec3(0.); float wetG=s.ok&&N.y>.75?1.-smoothstep(.20,.42,s.rough):0.; bool shiny=s.ok&&s.spec>.008; for(int i=0;i<24;i++){ if(i>=uPn) break; vec3 D=uPl[i].xyz-P; float d2=dot(D,D),R=mix(uPl[i].w,60.,wetG),x=d2/(R*R); if(x>=1.) continue; vec3 L=D/sqrt(d2+1e-4); float nl=dot(N,L); float x1=min(d2/(uPl[i].w*uPl[i].w),1.); if(uPc[i].w>.5) df+=uPc[i].rgb*(1.-x1)*(1.-x1)/(1.+d2*.35)*exp(-d2*.03-max(-D.y-.6,0.)*max(-D.y-.6,0.)*.5)*clamp((nl+.25)/1.25,0.,1.); if(nl<=0.||!shiny) continue; nl=mix(nl,max(nl,.2),wetG); float at=(1.-x)*(1.-x)/(1.+d2*mix(.35,.05,wetG)); // on wet ground a lamp is seen as a long streak from far off
     
      vec3 H=normalize(L-v); float nh=max(dot(N,H),0.),q0=nh*nh*(a2-1.)+1.; sp+=uPc[i].rgb*at*nl*min(a2/(3.1416*q0*q0)*.25/max(nl*max(-dot(N,v),.12),.08),40.); }
    if(s.ok&&s.spec>.008&&!s.lamp&&s.rough<.6){ float n1=fract(52.9829189*fract(dot(gl_FragCoord.xy+uLFrame*5.588238,vec2(.06711056,.00583715)))),n2=fract(n1*57.31+.37); vec3 r=reflect(v,normalize(N+(vec3(n1,n2,fract(n1*131.7))-.5)*.035)),st=vec3(0.); for(int i=0;i<2;i++){ vec2 q=(uCam.xz+P.xz+r.xz*(i==0?6.:16.))*uLampWin.xy+uLampWin.zw; if(all(greaterThan(q,vec2(0.)))&&all(lessThan(q,vec2(1.)))){ vec3 t=textureLod(uLampT,q,0.).rgb; st+=lampMix(t,2.5)*.8; } } float gl=1.-smoothstep(.12,.3,s.rough); sp+=st*uStreet*exp(-pow(r.y-.05,2.)*7.)*(1.+gl*1.5+(1.-s.spec)*pow(1.-clamp(-dot(N,v),0.,1.),5.)*min(.5/s.spec,8.)*(1.-s.rough)); } // the lit street, seen in the paint
    col+=(s.spec*sp+alb*df*uNeon)*uNight*far; }
  if(tag<0.&&uNight<.98&&s.occ>.1) col+=alb*(1.-.75*clamp(dot(alb,Y)*1.6,0.,1.))*(uSkyAmbient*.22+uGround*1.1)*(.75-.25*N.y)*(1.-uNight)*far; // faces: light thrown up by the chest, the ground and everything round about
  if(uNight>.02&&s.ok&&!s.lamp&&s.occ>.1) col*=1.-uWhite*uNight*smoothstep(.35,.80,dot(alb,Y))*clamp(dot(N,uSunDir)*2.,0.,1.); // white paint in moonlight: pale, not glowing
  if(uLOn.y>0.&&m.a>.004&&s.ok){ float c=clamp(m.a,0.,1.)*uLOn.y; vec3 sky=textureLod(uEnvCube,reflect(v,N),s.rough*6.).rgb*uEnvK*s.spec*(s.lamp&&s.occ>.2?max(s.occ,.35):s.occ); col-=min(sky*c,col*.85*c); col+=m.rgb*uLOn.y*s.spec; }
  return max(col,0.); }
`;

export class Light {
  constructor(depth, scene, exp) {
    const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }, two = o => makeRT(4, 4, { ...o, count: 2 });
    this.pre = [two({ ...near, type: THREE.FloatType }), two({ ...near, type: THREE.FloatType })]; this.k = 0; this.gi = makeRT(4, 4, near); this.re = makeRT(4, 4, near); this.hist = [two(), two()]; this.h = 0; this.soft = [two(near), two(near)]; this.half = V(new THREE.Vector2()); this.full = V(new THREE.Vector2()); this.reset = true; this.on = new THREE.Vector4();
    this.none = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); this.none.needsUpdate = true;
    const R = { uCam: env.u.uCamPos, uRayF: V(new THREE.Vector3()), uRayX: V(new THREE.Vector3()), uRayY: V(new THREE.Vector3()) }, Z = { uNear: env.u.uNear, uFar: env.u.uFar }, D = V(depth), P = V(null), N = V(null), F = V(0), M = this.vpr = V(new THREE.Matrix4()); this.R = R; this.U = { P, N, F };
    this.p = {
      pre: new Pass('dw-light-pre', PRE, { ...R, ...Z, uColor: V(scene), uDepth: D, uExp: exp, uFull: this.full }, { mrt: 2 }),
      gi: new Pass('dw-light-bounce', GI, { ...R, uPre: P, uNrm: N, uHalf: this.half, uFrame: F, uPx: V(1), uSteps: V(6) }),
      ssr: new Pass('dw-light-mirror', SSR, { ...R, ...Z, uPre: P, uNrm: N, uDepth: D, uHalf: this.half, uFull: this.full, uFrame: F, uVPr: M, uSteps: V(24) }),
      time: new Pass('dw-light-time', TIME, { ...R, uPre: P, uPreOld: V(null), uGi: V(this.gi.texture), uRe: V(this.re.texture), uGiH: V(null), uReH: V(null), uVel: V(null), uReproj: V(new THREE.Matrix4()), uHalf: this.half, uReset: V(1) }, { mrt: 2 }),
      soft: new Pass('dw-light-smooth', SMOOTH, { uPre: P, uNrm: N, uGi: V(null), uRe: V(null), uDir: V(new THREE.Vector2(1, 0)), uHalf: this.half }, { mrt: 2 }),
    };
    this.apply = { uGi: V(this.none), uRe: V(this.none), uNrm: V(this.none), uPreT: V(this.none), uLampT: V(this.none), uLOn: V(this.on), uLampWin: cityU.uLightWin, uGround: V(new THREE.Color(0, 0, 0)), uSunColor: env.u.uSunColor, uEnvCube: env.u.uEnvCube, uNight: env.u.uNight, uLFrame: F, uVPr: M, uLFull: this.full, uGiMax: V(1e3), uPl: V(Array.from({ length: 24 }, () => new THREE.Vector4())), uPc: V(Array.from({ length: 24 }, () => new THREE.Vector4())), uPn: V(0), uFillM: V(new THREE.Vector3()), uFillT: V(new THREE.Vector3()), uEnvK: V(1.5), uStreet: V(1), uHalo: V(0), uWhite: V(0), uNeon: V(.04) }; this.pick = []; this.pickT = 0; this.pickAt = [1e9, 0];
  }
  get targets() { return { pre: this.pre[0], gi: this.gi, ssr: this.re, time: this.hist[0], soft: this.soft[0] }; }
  setSize(w, h) { this.full.value.set(w, h); w = (w + 1) >> 1; h = (h + 1) >> 1; this.half.value.set(w, h); for (const t of [...this.pre, this.gi, this.re, ...this.hist, ...this.soft]) t.setSize(w, h); this.reset = true; }
  /** o = pipeline options; level 1 (high) or 2 (ultra). */
  render(r, tm, o, jray, vp, proj, prevVP, vel, frame, reset, cam) {
    const A = this.apply, P = this.p, U = this.U, on = this.on.set(o.gi ? 1 : 0, o.ssr ? 1 : 0, o.contact ? 1 : 0, cityU.uLightT.value && env.u.uNight.value > .02 && o.lamps !== 0 ? 1 : 0); A.uLampT.value = cityU.uLightT.value || this.none; if (!(on.x || on.y || on.z)) { this.reset = true; A.uGi.value = A.uRe.value = A.uNrm.value = A.uPreT.value = this.none; return; } // the lamps alone need none of the pictures
    this.R.uRayF.value.copy(jray.uRayF.value); this.R.uRayX.value.copy(jray.uRayX.value); this.R.uRayY.value.copy(jray.uRayY.value); U.F.value = frame % 64; const M = this.vpr.value.copy(vp), c = cam, e = M.elements; for (let i = 0; i < 4; i++) e[12 + i] += e[i] * c.x + e[4 + i] * c.y + e[8 + i] * c.z; // positions relative to the camera
    this.k ^= 1; const pre = this.pre[this.k], old = this.pre[this.k ^ 1]; tm.begin('light.pre'); P.pre.render(r, pre); tm.end(); U.P.value = A.uPreT.value = pre.textures[0]; U.N.value = A.uNrm.value = pre.textures[1];
    const lv = Math.max(o.gi | 0, o.ssr | 0); if (o.gi) { const g = P.gi.uniforms; g.uPx.value = proj.elements[5] * this.half.value.y * .5; g.uSteps.value = o.gi > 1 ? 8 : 5; tm.begin('light.bounce'); P.gi.render(r, this.gi); tm.end(); } else if (lv && !this.giOff) this.wipe(r, this.gi); this.giOff = !o.gi;
    if (o.ssr) { P.ssr.uniforms.uSteps.value = o.ssr > 1 ? 30 : 18; tm.begin('light.mirror'); P.ssr.render(r, this.re); tm.end(); } else if (lv && !this.reOff) this.wipe(r, this.re); this.reOff = !o.ssr;
    if (!lv) { A.uGi.value = this.none; A.uRe.value = this.none; this.reset = true; return; }
    const t = P.time.uniforms, H = this.hist[this.h]; this.h ^= 1; const to = this.hist[this.h]; t.uPreOld.value = old.textures[0]; t.uGiH.value = H.textures[0]; t.uReH.value = H.textures[1]; t.uVel.value = vel; t.uReproj.value.copy(prevVP); t.uReset.value = reset || this.reset ? 1 : 0; this.reset = false;
    tm.begin('light.smooth'); P.time.render(r, to); const s = P.soft.uniforms; s.uGi.value = to.textures[0]; s.uRe.value = to.textures[1]; s.uDir.value.set(1, 0); P.soft.render(r, this.soft[0]); s.uGi.value = this.soft[0].textures[0]; s.uRe.value = this.soft[0].textures[1]; s.uDir.value.set(0, 1); P.soft.render(r, this.soft[1]); tm.end();
    A.uGi.value = this.soft[1].textures[0]; A.uRe.value = this.soft[1].textures[1];
  }
  wipe(r, t) { r.setRenderTarget(t); r.setClearColor(0x000000, t === this.gi ? 1 : 0); r.clear(true, false, false); r.setClearColor(0x000000, 1); }
  /** The lamps, signs and shop fronts nearest to the eye, as lights. They fade in and out by distance, so nothing jumps when one leaves the list. */
  near(G, C, dt, look) {
    const A = this.apply, n0 = env.u.uNight.value, g = G?.city?.glow?.geometry, L = this.pick; A.uStreet.value = look.street; A.uHalo.value = look.halo * (1 + 1.6 * Math.min(1, env.storm * 1.3)); A.uNeon.value = look.spill; A.uWhite.value = look.white; A.uFillM.value.set(.80, .92, 1.16).multiplyScalar(look.moon); A.uFillT.value.set(1.2, .84, .95).multiplyScalar(look.town); if (n0 < .02 || !g) { A.uPn.value = 0; return; }
    this.pickT -= dt; if (this.pickT <= 0 || Math.abs(C.x - this.pickAt[0]) + Math.abs(C.z - this.pickAt[1]) > 3) {
      this.pickT = .5; this.pickAt[0] = C.x; this.pickAt[1] = C.z; L.length = 0; const P = g.attributes.position.array, K = g.attributes.aC.array, n = P.length / 3;
      const put = (x, y, z, r, a, b, R, w) => { const d = Math.hypot(x - C.x, y - C.y, z - C.z); if (d < 70) L.push({ x, y, z, r, g: a, b, R, w, d }); };
      for (let i = 0; i < n; i++) { const x = P[i * 3], z = P[i * 3 + 2]; if (Math.abs(x - C.x) > 70 || Math.abs(z - C.z) > 70) continue; const r = K[i * 4], a = K[i * 4 + 1], b = K[i * 4 + 2], R = K[i * 4 + 3], lamp = R > 14.5 && R < 15.5; if (lamp) put(x, P[i * 3 + 1], z, 1, .80, .56, 17, 0); else { const m = Math.max(r, a, b, .05); put(x, P[i * 3 + 1], z, (r / m) ** 1.2, (a / m) ** 1.2, (b / m) ** 1.2, 13, 1); } }
      for (const s of G.city.shopFronts || []) if (Math.abs(s[0] - C.x) < 70 && Math.abs(s[2] - C.z) < 70) put(s[0], s[1] + 1.7, s[2], s[3], s[4], s[5], 12, 1);
      { let n = 0; for (const v of G.vehicles?.list || []) { if (n > 5) break; const m = v.matrix; if (!m || !v.spec || v.dead || !v.on || !(v.engine > .03) || v.spec.cls !== 'car' && v.spec.cls !== 'bike') continue; const d = Math.hypot(m[12] - C.x, m[14] - C.z); if (d < 45) { n++; L.push({ v, x: m[12], y: m[13], z: m[14], r: 1, g: .05, b: .02, R: 8, w: 1, d }); } } } // tail lights
      L.sort((a, b) => a.d - b.d); this.edge = L.length > 24 ? L[24].d : 70; if (L.length > 24) L.length = 24; }
    let k = 0; for (const l of L) { if (l.v) { const m = l.v.matrix, a = -l.v.spec.L / 2 - .15; l.x = m[0] * a + m[12]; l.y = m[1] * a + m[13] + .1; l.z = m[2] * a + m[14]; } const out = G.city.outs?.some?.(o => o && Math.hypot(o.x - l.x, o.z - l.z) < o.r); if (out) continue; const d = Math.hypot(l.x - C.x, l.y - C.y, l.z - C.z), e = this.edge, f = Math.min(1, Math.max(0, (e - d) / Math.max(e * .3, 1))), q = f * (l.v ? look.neon * .35 : l.w ? look.neon : look.lamp); A.uPl.value[k].set(l.x - C.x, l.y - C.y, l.z - C.z, l.R); A.uPc.value[k++].set(l.r * q, l.g * q, l.b * q, l.w); } A.uPn.value = k;
  }
  /** Colour of the light that the ground throws back up near the camera. y = height of the eye over solid ground (null: open water). */
  ground(y, wet, sea = 0) { const g = this.apply.uGround.value, u = env.u; if (y === null) { const s = u.uSunColor.value, h = u.uSkyAmbient.value, d = sea * (1 - u.uNight.value), k = .16 / 3.1416 * Math.max(u.uSunDir.value.y, 0) * d, a = .15 * d; g.setRGB((s.r * k + h.r * a) * .80, (s.g * k + h.g * a) * .96, (s.b * k + h.b * a) * 1.02); return; } /* the sea: weaker, blue-green, and just as strong from high up */ const k = .30 / 3.1416 * Math.max(u.uSunDir.value.y, 0) * .55 * (1 - .4 * wet) * Math.exp(-Math.max(y - 20, 0) / 60), a = .16 * (1 - .4 * wet) * Math.exp(-Math.max(y - 20, 0) / 60), s = u.uSunColor.value, h = u.uSkyAmbient.value; g.setRGB((s.r * k + h.r * a) * 1.08, (s.g * k + h.g * a), (s.b * k + h.b * a) * .80); }
  dispose() { for (const t of [...this.pre, this.gi, this.re, ...this.hist, ...this.soft, this.none]) t.dispose(); for (const k in this.p) this.p[k].dispose(); }
}
