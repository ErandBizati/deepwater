// GLSL for the frame pipeline. All passes are fullscreen triangles (see fullscreen.js).
import { AERIAL_GLSL, DEPTH_GLSL, NOISE_GLSL } from '../core/glsl.js';
import { CLOUD_SHADOW_GLSL } from '../sky/clouds.js';
import { APPLY_GLSL } from './light.js';
import { GLOWS_GLSL } from './glows.js';

const AIR = /* glsl */`
// light of a fireball scattered by the air between the eye and a point D metres away (closed form for a point light in even haze)
uniform vec4 uGlowP; uniform vec3 uGlowC;
vec3 airGlow(vec3 o,vec3 d,float D){ vec3 q=uGlowP.xyz-o; float b=dot(q,d),h=sqrt(max(dot(q,q)-b*b,0.)+uGlowP.w*uGlowP.w); D=min(D,40000.); return mix(dot(uGlowC,vec3(.33))*vec3(.26,.55,1.2),uGlowC*vec3(1.2,1.,.85),exp(-h/600.))*(atan((D-b)/h)+atan(b/h))/(h*(1.+h/500.)); }
`;
const RAY = 'uniform vec3 uCam,uRayF,uRayX,uRayY; vec3 ray(vec2 uv){vec2 n=uv*2.-1.;return uRayF+n.x*uRayX+n.y*uRayY;}\n';
const IGN = 'float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}\n';
const CATMULL = /* glsl */`
vec4 catmull(sampler2D s,vec2 uv,vec2 sz){
  vec2 p=uv*sz,c=floor(p-.5)+.5,f=p-c,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2;
  vec2 a=(c-1.)/sz,b=(c+w2/w12)/sz,d=(c+2.)/sz;
  vec4 r=textureLod(s,vec2(b.x,a.y),0.)*w12.x*w0.y+textureLod(s,vec2(a.x,b.y),0.)*w0.x*w12.y+textureLod(s,b,0.)*w12.x*w12.y+textureLod(s,vec2(d.x,b.y),0.)*w3.x*w12.y+textureLod(s,vec2(b.x,d.y),0.)*w12.x*w3.y;
  return r/(w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y);
}`;

// Ground-truth style AO at half resolution. R = visibility, G = view depth for the bilateral filter.
export const AO_FRAG = DEPTH_GLSL + IGN + /* glsl */`
uniform sampler2D uDepth; uniform vec4 uProj; uniform vec2 uFull; uniform float uFrame,uRadius; // uProj: 1/e0, 1/e5, e8/e0, e9/e5
vec3 vp(ivec2 p){ p=clamp(p,ivec2(0),ivec2(uFull)-1); float z=viewZ(texelFetch(uDepth,p,0).r); vec2 n=(vec2(p)+.5)/uFull*2.-1.; return vec3((n.x*uProj.x+uProj.z)*z,(n.y*uProj.y+uProj.w)*z,-z); }
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy)*2; vec3 P=vp(c); float z=-P.z;
  if(z>900.){ o=vec4(1.,z,0,1); return; }
  vec3 l=vp(c-ivec2(1,0)),r=vp(c+ivec2(1,0)),b=vp(c-ivec2(0,1)),t=vp(c+ivec2(0,1));
  vec3 dx=abs(l.z-P.z)<abs(r.z-P.z)?P-l:r-P,dy=abs(b.z-P.z)<abs(t.z-P.z)?P-b:t-P;
  vec3 N=normalize(cross(dx,dy)),V=normalize(-P);
  float rad=uRadius*(1.+z*.012),pr=min(rad/(z*uProj.y)*uFull.y*.5,uFull.y*.14); if(pr<2.){ o=vec4(1.,z,0,1); return; }
  float n=fract(ign(gl_FragCoord.xy)+uFrame*.618034),n2=fract(ign(gl_FragCoord.yx+17.3)+uFrame*.7548),vis=0.;
  for(int s=0;s<2;s++){
    float a=(float(s)+n)*1.5707963; vec2 d=vec2(cos(a),sin(a)); vec3 D=vec3(d,0.);
    vec3 od=D-dot(D,V)*V,ax=normalize(cross(od,V)),pn=N-ax*dot(N,ax); float pl=length(pn),cn=clamp(dot(pn,V)/max(pl,1e-4),0.,1.),g=sign(dot(od,pn))*acos(cn);
    vec2 h=vec2(cos(g-1.5707963),cos(g+1.5707963));
    for(int side=0;side<2;side++){ float sg=side==0?-1.:1.;
      for(int k=0;k<5;k++){ float q=(float(k)+n2)/5.; vec3 S=vp(c+ivec2(d*sg*(q*q*pr+1.5)))-P; float L2=dot(S,S),L=sqrt(L2); float w=clamp(1.6-L2/(rad*rad)*1.6,0.,1.);
        float ch=dot(S/max(L,1e-4),V); if(side==0) h.x=max(h.x,mix(h.x,ch,w)); else h.y=max(h.y,mix(h.y,ch,w)); } }
    float h0=-acos(clamp(h.x,-1.,1.)),h1=acos(clamp(h.y,-1.,1.)); h0=g+max(h0-g,-1.5707963); h1=g+min(h1-g,1.5707963);
    vis+=pl*.25*((cn+2.*h0*sin(g)-cos(2.*h0-g))+(cn+2.*h1*sin(g)-cos(2.*h1-g)));
  }
  vis=clamp(vis*.5,0.,1.); o=vec4(mix(vis,1.,smoothstep(450.,900.,z)),z,0,1);
}`;

export const AO_BLUR_FRAG = /* glsl */`
uniform sampler2D uAo; uniform ivec2 uDir;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(uAo,0)-1; vec2 c=texelFetch(uAo,p,0).rg; float s=c.r,w=1.;
  for(int i=-3;i<=3;i++){ if(i==0) continue; vec2 v=texelFetch(uAo,clamp(p+uDir*i,ivec2(0),m),0).rg; float k=exp(-float(i*i)*.12)*exp(-abs(v.g-c.g)/(.02*c.g+.05)); s+=v.r*k; w+=k; }
  o=vec4(s/w,c.g,0,1); }`;

// Opaque radiance + AO + cloud shadow + haze, sky + clouds.
export const SLAB = /* glsl */`
// Cloud on the way to something that may stand inside it. k: all of it (colour, what comes through), e: mean distance and start; the part before D. An even slab with that centre of weight stands for the real one: no yes or no per pixel, so nothing breaks into pieces.
vec4 cloudTo(vec4 k,vec2 e,float D){ if(k.a>.9995) return k; float a=clamp((D-e.y)/max(e.x-e.y,.5),0.,1e4); if(a<=0.) return vec4(0.,0.,0.,1.); float T=max(k.a,.012),t=-log(T),q=t<.05?.5-t*.0833:1./t-T/(1.-T); float x=min(a*q,1.); if(x>=1.) return k; float P=exp(-t*x); return vec4(k.rgb*clamp((1.-P)/(1.-T),0.,1.),P); }
`;
export const OPAQUE_FRAG = AIR + AERIAL_GLSL + NOISE_GLSL + DEPTH_GLSL + CLOUD_SHADOW_GLSL + RAY + SLAB + /* glsl */`
uniform sampler2D uColor,uDepth,uAo,uClouds,uCloudD,uNuke,uNukeD; uniform vec4 uOpt; // ao, clouds, cloud shadow, nuclear cloud
uniform sampler2D uOil,uStain; uniform vec4 uOilW,uStainW; /* x, z of the middle, 1/size, on */ uniform vec4 uTown; uniform vec3 uTownC; uniform vec2 uAoSize; uniform vec3 uSkyAmbient;
float town(vec3 r,float D){ vec2 h=normalize(r.xz+1e-5); float e=max(r.y,0.),a=clamp((dot(h,uTown.xy)-uTown.w)/(1.-uTown.w),0.,1.),side=mix(a*a,1.,uTown.z); return side*(1.-exp(-D/2600.))*mix(exp(-e*14.)+.05*exp(-e*4.),exp(-e*5.)+.25*exp(-e*1.3),uTown.z); } // lamps of the town in its own damp air
 uniform vec4 uBolt; uniform float uBoltTop;
` + APPLY_GLSL + GLOWS_GLSL + /* glsl */`
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); vec4 c=texelFetch(uColor,p,0); float d=texelFetch(uDepth,p,0).r; if(!(dot(abs(c.rgb),vec3(1.))<2e5)) c.rgb=c.r>0.||c.g>0.||c.b>0.?vec3(12000.):vec3(0.); vec3 col=c.rgb,r=ray(vUv); // no broken number may get past here
 
  float dist=1e9;
  if(d<1.){
    float z=viewZ(d); vec3 wp=uCam+r*z; dist=length(r)*z;
    if(uOpt.x>0.&&z<900.){
      vec2 q=(gl_FragCoord.xy*.5)-.5; ivec2 b=ivec2(floor(q)); vec2 f=q-vec2(b); float s=0.,w=1e-4;
      for(int i=0;i<4;i++){ ivec2 k=ivec2(i&1,i>>1); vec2 v=texelFetch(uAo,clamp(b+k,ivec2(0),ivec2(uAoSize)-1),0).rg; vec2 m=mix(1.-f,f,vec2(k)); float wt=(m.x*m.y+.01)*exp(-abs(v.g-z)/(.015*z+.03)); s+=v.r*wt; w+=wt; }
      float ao=w>2e-4?s/w:1.; float lum=dot(col,vec3(.2126,.7152,.0722)),lit=smoothstep(.15,.9,lum/max(dot(uSkyAmbient,vec3(.33)),1e-4)*.55);
      ao=mix(1.,ao,uOpt.x*mix(1.,.45,lit)); 
      col*=ao;
    }
    if(uOilW.w+uStainW.w>0.&&wp.y<2.4&&wp.y>-3.&&z<900.){ // crude sticks to what stands in it: a black band on hulls and piles, tar on the beach the sea has carried it to
      float k=0.,n=vnoise(wp.xz*1.7+wp.y*.6)*.6+vnoise(wp.xz*6.3+wp.y*2.1)*.4; if(uOilW.w>0.){ float g=0.; for(int i=0;i<4;i++) g=max(g,textureLod(uOil,(wp.xz+vec2(i<2?float(i*2-1)*3.2:0.,i<2?0.:float(i*2-5)*3.2)-uOilW.xy)*uOilW.z+.5,0.).r); k=smoothstep(.40,.72,g)*smoothstep(.35+.8*n,.05+.7*n,wp.y); }
      if(uStainW.w>0.) k=max(k,smoothstep(.35,.75,textureLod(uStain,(wp.xz-uStainW.xy)*uStainW.z+.5,0.).r+(n-.5)*.7)*smoothstep(2.3,1.2,wp.y)); col*=mix(vec3(1.),vec3(.17,.115,.075),k); }
    if(dot(uLOn,vec4(1.))>0.&&z<900.) col=bounceOn(col,c.a,r,z);
    if(uDn>0&&z<3500.) col=glowsOn(col,c.a,r,z);
    if(uOpt.z>0.&&wp.y>-60.) col*=mix(1.,mix(mix(.34,1.,cloudShadow(wp)),1.,smoothstep(uBoltTop+100.,uBoltTop+1500.,wp.y)),uOpt.z); /* above the clouds none of them stands before the sun */
    col=applyAerial(col,uCam,wp);
  }
  if(uGlowC.r>0.) col+=airGlow(uCam,normalize(r),dist);
  if(uNight>.02&&uPn>0) col+=airOn(r,d<1.?dist/length(r):1e4);
  float tw=uTownC.r>0.?town(normalize(r),dist):0.; col+=uTownC*tw;
  vec4 k=vec4(0,0,0,1),nk=k; float cd=1e9,nd=1e9;
  if(uOpt.y>0.){ k=textureLod(uClouds,vUv,0.); vec2 e=textureLod(uCloudD,vUv,0.).rg; cd=e.r; if(d<1.) k=cloudTo(k,e,dist); if(uTownC.r>0.) k.rgb+=uTownC*(1.-k.a)*1.6*town(normalize(r),1e5); }
  if(uOpt.w>0.){ nk=textureLod(uNuke,vUv,0.); vec2 e=textureLod(uNukeD,vUv,0.).rg; nd=e.r; if(e.g>dist*1.002) nk=vec4(0,0,0,1); } // the trace already stops at solid things inside the cloud
  if(nk.a<.999){ float w=smoothstep(-.12,.12,(nd-cd)/max(nd,1.)); vec3 a=(col*nk.a+nk.rgb)*k.a+k.rgb,b=(col*k.a+k.rgb)*nk.a+nk.rgb; col=mix(b,a,w); } else col=col*k.a+k.rgb;
    if(uBolt.z>0.&&d>=1.){ vec3 b=normalize(r); if(b.y>0.){ float az=atan(b.z,b.x)-uBolt.x; az-=6.2831853*floor(az/6.2831853+.5); float yy=b.y*60.;
      float j=(fbm(vec2(yy*.35,uBolt.y))-.5)*.10+(fbm(vec2(yy*2.3,uBolt.y+9.))-.5)*.02; float e=abs(az-j)*uBolt.w; float b2=abs(az-j-(fbm(vec2(yy*1.3,uBolt.y+3.))-.35)*.09*(1.-b.y*4.));
      col+=vec3(.8,.88,1.)*uBolt.z*(1.-smoothstep(.75,1.05,b.y*uBolt.w*4000./uBoltTop))*exp(-uHazeDensity*uBolt.w*4000.)*(170.*smoothstep(.0036,.0008,e)+smoothstep(.05,.0,e)*3.+60.*smoothstep(.0018,.0004,b2)*step(b.y,.09)); } }
  o=vec4(min(col,vec3(12000.)),1.);
}`;

// Nuclear cloud and blast front over sea pixels only: the depth test (GREATER against the scene depth) picks pixels the ocean has covered.
export const BLAST_SEA_FRAG = AIR + NOISE_GLSL + AERIAL_GLSL + RAY + /* glsl */`
uniform sampler2D uDepth,uNuke,uNukeD; uniform float uOn,uTime; uniform vec4 uFr[3],uFrS[3]; uniform int uFrN; uniform vec3 uSunColor,uSkyAmbient;
void main(){ gl_FragDepth=texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r; vec3 r=ray(vUv); float rl=length(r); vec3 d=r/rl; float t=(uCam.y>0.&&d.y<-1e-5)?uCam.y/-d.y:1e9; vec4 a=vec4(0,0,0,1);
  if(t<30000.&&uCam.y>0.) for(int i=0;i<3;i++){ if(i>=uFrN) break; vec3 q=uCam+d*t; vec2 e=q.xz-uFr[i].xz; float R=sqrt(max(uFr[i].w*uFr[i].w-uFr[i].y*uFr[i].y,0.)),l=length(e),x=R-l; if(R<=0.||x<-12.||x>700.) continue;
    float w=14.+R*.012; float lead=smoothstep(-6.,2.,x)*exp(-max(x,0.)/w),tail=smoothstep(0.,w,x)*exp(-x/(90.+R*.10)); vec2 g=e/max(l,1.);
    float n=vnoise(vec2(atan(e.y,e.x)*l*.10,x*.025+uTime*.6)),m=vnoise(q.xz*.35)*.6+vnoise(q.xz*1.3)*.4; float k=clamp(lead*(.55+.6*n)+tail*smoothstep(.42,.85,n*.5+m*.5)*.75,0.,1.)*uFrS[i].x*smoothstep(0.,.02,-d.y+.004);
    vec3 c=applyAerial(vec3(.80)*(uSunColor*.3183*max(uSunDir.y,.08)+uSkyAmbient*.9),uCam,q); a.rgb=mix(a.rgb,c,k); a.a*=1.-k; }
  if(uGlowC.r>0.&&uCam.y>0.) a.rgb+=airGlow(uCam,d,t)*a.a;
  if(uOn>0.){ vec4 k=textureLod(uNuke,vUv,0.); if(textureLod(uNukeD,vUv,0.).g<t*1.002){ a.rgb=a.rgb*k.a+k.rgb; a.a*=k.a; } }
  if(a.a>.9995&&uGlowC.r<=0.) discard; o=a; }`;

export const COPY_FRAG = /* glsl */`
uniform sampler2D uColor,uDepth; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); o=texelFetch(uColor,p,0); gl_FragDepth=texelFetch(uDepth,p,0).r; }`;

// Clouds over everything, for cameras above the cloud base (the ocean is drawn after the normal cloud composite).
export const CLOUDS_OVER_FRAG = DEPTH_GLSL + RAY + SLAB + /* glsl */`
uniform sampler2D uColor,uDepth,uSceneDepth,uClouds,uCloudD;
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec3 c=texelFetch(uColor,p,0).rgb; float d=texelFetch(uDepth,p,0).r,s=texelFetch(uSceneDepth,p,0).r;
  if(d<s){ vec4 k=cloudTo(textureLod(uClouds,vUv,0.),textureLod(uCloudD,vUv,0.).rg,viewZ(d)*length(ray(vUv))); c=c*k.a+k.rgb; }
  else if(d<1.){ ivec2 hi=textureSize(uDepth,0)-1; bool w=false; for(int i=0;i<4;i++){ ivec2 q=clamp(p+ivec2(i<2?i*2-1:0,i<2?0:i*2-5),ivec2(0),hi); if(texelFetch(uDepth,q,0).r<texelFetch(uSceneDepth,q,0).r) w=true; } // far off, water and shore share one depth value: such a pixel shows the water without the cloud
    if(w){ float D=viewZ(d)*length(ray(vUv)); if(D>2500.){ vec4 k=cloudTo(textureLod(uClouds,vUv,0.),textureLod(uCloudD,vUv,0.).rg,D); c=mix(c,k.rgb,1.-smoothstep(.02,.15,k.a)); } } } // pixels the opaque pass has not done
  o=vec4(c,1.); }`;

export const BACK_FRAG = 'uniform sampler2D uColor; void main(){ o=texelFetch(uColor,ivec2(gl_FragCoord.xy),0); }'; // colour only: the depth of the target stays

export const UNDERWATER_FRAG = DEPTH_GLSL + RAY + IGN + /* glsl */`
uniform sampler2D uColor,uDepth; uniform vec3 uSunDir,uSunColor,uSkyAmbient; uniform float uUnder,uWaterY,uTime,uFrame;
float cell(vec2 p){ float a=0.,s=1.; mat2 m=mat2(.8,.6,-.6,.8); for(int i=0;i<3;i++){ p=m*p*1.7+vec2(uTime*.21,-uTime*.17)*s; a+=abs(sin(p.x+sin(p.y*1.3+uTime*.5))+sin(p.y+cos(p.x*1.1-uTime*.4)))*.5; s=-s; } a=1.-a/3.; return a*a*a*3.2; }
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); vec3 col=texelFetch(uColor,p,0).rgb; vec3 r=ray(vUv); float rl=length(r); vec3 d=r/rl;
  float line=(uWaterY<-9e5)?-1.:(uCam.y+r.y*.5-uWaterY); // near plane is 0.5 m away
  float aa=max(fwidth(line),1e-5),k=uUnder*clamp(.5-line/aa,0.,1.);
  if(k<=0.){ o=vec4(col*mix(.35,1.,smoothstep(0.,.012,line+(uWaterY<-9e5?9.:0.))),1.); return; }
  float z=viewZ(texelFetch(uDepth,p,0).r),L=min(rl*z,400.),wy=uWaterY<-9e5?0.:uWaterY,dep=max(wy-uCam.y,0.);
  const vec3 ext=vec3(.065,.0095,.0072); vec3 dn=vec3(.09,.020,.012);
  float sy=max(uSunDir.y,.25); vec3 E=uSunColor*max(uSunDir.y,.05)+uSkyAmbient*3.;
  vec3 scat=E*vec3(.0018,.00108,.00132); // side-scattered light per metre
  float mu=max(dot(d,refract(-uSunDir,vec3(0,1,0),.75)*-1.),0.); float ph=.55+1.6*pow(mu,5.)+3.*pow(mu,36.);
  // light at a point falls off with its own depth: integrate along the ray
  vec3 kk=ext+dn*-d.y; vec3 T=exp(-ext*L); vec3 I=scat*exp(-dn*dep)*(1.-exp(-max(kk,vec3(1e-3))*L))/max(kk,vec3(1e-3));
  // shafts
  float sh=0.; float j=fract(ign(gl_FragCoord.xy)+uFrame*.618); vec3 sd=refract(-uSunDir,vec3(0,1,0),.75); float mx=min(L,46.);
  for(int i=0;i<12;i++){ float s=(float(i)+j)/12.; s=s*s*mx; vec3 q=uCam+d*s; float dd=max(wy-q.y,0.); vec2 g=q.xz-sd.xz/min(sd.y,-.2)*-dd; sh+=cell(g*.16)*exp(-dd*.045-s*.03); }
  sh/=12.; sh*=smoothstep(.05,.55,sh); vec3 fog=I*(ph*.9+.1)+uSunColor*sy*vec3(.16,.42,.50)*sh*.055*(.25+ph)*exp(-dep*.03);
  vec3 u=col*T*mix(vec3(1),vec3(.86,1.,1.),.6)+fog;
  o=vec4(mix(col,u,k),1.);
}`;

export const TAA_FRAG = DEPTH_GLSL + RAY + CATMULL + /* glsl */`
uniform sampler2D uColor,uDepth,uSceneDepth,uHist,uVel; uniform mat4 uReproj; uniform vec2 uSize; uniform float uReset; uniform sampler2D uTag,uFxA;
vec3 enc(vec3 c){ c=c/(1.+max(c.r,max(c.g,c.b))*.35); return vec3(dot(c,vec3(.25,.5,.25)),dot(c,vec3(.5,0,-.5)),dot(c,vec3(-.25,.5,-.25))); }
vec3 dec(vec3 y){ vec3 c=vec3(y.x+y.y-y.z,y.x+y.z,y.x-y.y-y.z); return max(c,0.)/max(1.-max(c.r,max(c.g,c.b))*.35,.0004); }
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),hi=ivec2(uSize)-1; vec3 m1=vec3(0),m2=vec3(0),mn=vec3(1e9),mx=vec3(-1e9),c=vec3(0); float dm=2.; ivec2 q=p;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 k=clamp(p+ivec2(x,y),ivec2(0),hi); vec3 v=texelFetch(uColor,k,0).rgb; if(!(dot(abs(v),vec3(1.))<2e5)) v=vec3(0.); v=enc(v); float d=texelFetch(uDepth,k,0).r; if(d<dm){dm=d;q=k;} if(x==0&&y==0)c=v; m1+=v;m2+=v*v;mn=min(mn,v);mx=max(mx,v); }
  vec2 n=vUv*2.-1.; vec4 pc=uReproj*vec4(n,dm*2.-1.,1.);
  bool water=dm<texelFetch(uSceneDepth,q,0).r-1e-9;
  vec2 u=pc.xy/pc.w*.5+.5; vec4 vl=texelFetch(uVel,q,0); bool moves=vl.b>.5; if(moves){ u=vUv+vl.xy; pc.w=1.; } bool ok=pc.w>0.&&u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.&&uReset<.5;
  if(!ok){ o=vec4(dec(c),1.); return; }
  bool live=!water&&texelFetch(uTag,q,0).a<.5; m1/=9.; vec3 sd=sqrt(max(m2/9.-m1*m1,0.)); float mv=length((u-vUv)*uSize);
  float g=water?1.0:mix(1.6,moves?.95:1.15,clamp(mv*.12,0.,1.)); vec3 lo=max(m1-sd*g,mn),hh=min(m1+sd*g,mx);
  vec3 h=enc(max(catmull(uHist,u,uSize).rgb,0.)); if(!(dot(abs(h),vec3(1.))<1e3)) h=c;
  vec3 ce=(lo+hh)*.5,ex=max((hh-lo)*.5,vec3(1e-5)),dv=h-ce,ts=abs(dv/ex); float mt=max(ts.x,max(ts.y,ts.z)); if(mt>1.) h=ce+dv/mt;
  float a=water?.17:mix(.055,.11,clamp(mv*.1,0.,1.)); float df=abs(c.x-h.x)/max(max(c.x,h.x),.05); a*=mix(1.,.55,clamp(df*df*2.,0.,1.)*(water?0.:1.));
  if(moves) a=max(a,mix(.08,.22,clamp(mv*.05,0.,1.))); if(water&&moves) a=max(a,.24); if(live) a=max(a,moves?.16:.4); a=max(a,.36*smoothstep(.02,.35,texelFetch(uFxA,p,0).a)); o=vec4(dec(mix(h,c,a)),1.);
}`;

export const BLOOM_DOWN_FRAG = /* glsl */`
uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uFirst;
vec3 s(vec2 d){ return min(textureLod(uSrc,vUv+d*uTexel,0.).rgb,vec3(3000.)); }
vec3 kw(vec3 a,vec3 b,vec3 c,vec3 d,float w,inout float W){ vec3 m=(a+b+c+d)*.25; float k=uFirst>.5?w/(1.+dot(m,vec3(.3,.6,.1))*.012):w; W+=k; return m*k; }
void main(){ vec3 a=s(vec2(-2,2)),b=s(vec2(0,2)),c=s(vec2(2,2)),d=s(vec2(-2,0)),e=s(vec2(0)),f=s(vec2(2,0)),g=s(vec2(-2,-2)),h=s(vec2(0,-2)),i=s(vec2(2,-2)),j=s(vec2(-1,1)),k=s(vec2(1,1)),l=s(vec2(-1,-1)),m=s(vec2(1,-1));
  float W=0.; vec3 r=kw(j,k,l,m,.5,W)+kw(a,b,d,e,.125,W)+kw(b,c,e,f,.125,W)+kw(d,e,g,h,.125,W)+kw(e,f,h,i,.125,W); o=vec4(r/W,1.); }`;

export const BLOOM_UP_FRAG = /* glsl */`
uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uW;
void main(){ vec2 t=uTexel; vec3 c=textureLod(uSrc,vUv,0.).rgb*4.; c+=(textureLod(uSrc,vUv+vec2(t.x,0),0.).rgb+textureLod(uSrc,vUv-vec2(t.x,0),0.).rgb+textureLod(uSrc,vUv+vec2(0,t.y),0.).rgb+textureLod(uSrc,vUv-vec2(0,t.y),0.).rgb)*2.;
  c+=textureLod(uSrc,vUv+t,0.).rgb+textureLod(uSrc,vUv-t,0.).rgb+textureLod(uSrc,vUv+vec2(t.x,-t.y),0.).rgb+textureLod(uSrc,vUv+vec2(-t.x,t.y),0.).rgb; o=vec4(c/16.,uW); }`;

// Occlusion of the sun's surroundings, blurred away from the sun.
export const GODRAY_FRAG = IGN + /* glsl */`
uniform sampler2D uDepth,uClouds; uniform vec2 uSun; uniform vec3 uCol; uniform float uAspect,uCloudOn,uFrame;
void main(){ vec2 d=uSun-vUv; float len=length(d*vec2(uAspect,1.)); vec2 st=d*min(1.,.75/max(len,1e-3))/28.; float j=fract(ign(gl_FragCoord.xy)+uFrame*.618); float s=0.,w=0.;
  for(int i=0;i<28;i++){ vec2 p=vUv+st*(float(i)+j); float k=exp(-float(i)*.045); w+=k; if(any(lessThan(p,vec2(0)))||any(greaterThan(p,vec2(1)))){ s+=k*.6; continue; }
    float v=step(1.,textureLod(uDepth,p,0.).r); if(uCloudOn>.5) v*=textureLod(uClouds,p,0.).a; s+=v*k; }
  float f=exp(-len*len*3.2); o=vec4(uCol*(s/w)*f,1.); }`;

export const EXPOSURE_FRAG = /* glsl */`
uniform sampler2D uSrc,uPrev; uniform float uDt,uReset,uNight,uMood; uniform vec2 uLimits; uniform float uHi,uBurn;
void main(){ float s=0.,w=0.; for(int y=0;y<10;y++)for(int x=0;x<16;x++){ vec2 p=(vec2(x,y)+.5)/vec2(16,10); vec2 q=p-vec2(.5,.45); float k=exp(-dot(q,q)*3.); vec3 c=textureLod(uSrc,p,0.).rgb; float l=dot(c,vec3(.2126,.7152,.0722)); s+=k*log2(clamp(l,1e-4,uHi)); w+=k; }
  float L=exp2(s/w); // the scene is allowed to stay darker at dusk and night
  float key=.255*pow(clamp(L/1.6,1e-3,4.),.27); key*=uMood*(1.+.5*uNight*smoothstep(.14,.6,L)); float e=clamp(key/L,uLimits.x,uLimits.y)*uBurn;
  float p=texelFetch(uPrev,ivec2(0),0).r; float sp=e<p?(uHi>15.?9.:2.6):(uHi>15.?.75:1.3); if(uReset<.5&&p>0.&&p<1e4) e=exp2(mix(log2(p),log2(e),1.-exp(-uDt*sp))); if(!(e>0.&&e<1e4)) e=1.; o=vec4(e,L,0,1); }`;

export const FINAL_FRAG = IGN + CATMULL + SLAB + /* glsl */`
uniform sampler2D uColor,uBloom,uFlare,uRays,uExp,uClouds,uCloudD; uniform vec2 uSize,uSun; uniform vec4 uOpt; // bloom, rays, bias gain, lens
uniform float uUnder,uTime,uAspect,uSunVis,uFrame,uUp,uDebug,uSharp,uNight; uniform vec3 uSunCol;
uniform vec3 uCam,uRayF,uRayX,uRayY,uVeil; uniform vec4 uVeilAt; uniform sampler2D uDepthL; uniform float uNear,uFar; uniform vec4 uFr[3],uFrS[3],uHeat[4]; uniform int uFrN,uHeatN; uniform vec3 uFrC,uStar; uniform vec4 uHeatD; /* from how far away on the hot air stands: what is nearer is seen clear */
vec3 tap(vec2 u){ return uUp>.5?max(catmull(uColor,u,uSize).rgb,0.):textureLod(uColor,u,0.).rgb; }
uniform float uCool; uniform sampler2D uLocal; uniform float uLoc; uniform vec3 uSh,uHiT; uniform vec4 uGr; // grade: shade tint, light tint, (saturation, contrast, lift)
vec3 agx(vec3 c){
  const mat3 S=mat3(.6274,.0691,.0164,.3293,.9195,.0880,.0433,.0113,.8956);
  const mat3 I=mat3(.856627153315983,.137318972929847,.11189821299995,.0951212405381588,.761241990602591,.0767994186031903,.0482516061458583,.101439036467562,.811302368396859);
  const mat3 O=mat3(1.1271005818144368,-.1413297634984383,-.14132976349843826,-.11060664309660323,1.157823702216272,-.11060664309660294,-.016493938717834573,-.016493938717834257,1.2519364065950405);
  const mat3 R=mat3(1.6605,-.1246,-.0182,-.5876,1.1329,-.1006,-.0728,-.0083,1.1187);
  c=I*(S*c); c=clamp((log2(max(c,1e-10))+10.93)/(3.03+10.93),0.,1.);
  vec3 x=c,x2=x*x,x4=x2*x2; c=15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232;
  // look: a touch of contrast and saturation, warm highlights, cool shadows
  float l=dot(c,vec3(.2126,.7152,.0722)); { const float V=.44; vec3 q=clamp(c,0.,1.); float k=1.05*uGr.y; c=mix(V*pow(q/V,vec3(k)),1.-(1.-V)*pow((1.-q)/(1.-V),vec3(k)),step(V,q)); } // an S round middle grey: deep shade and clear light, the middle stays
  l=dot(c,vec3(.2126,.7152,.0722)); c=l+(c-l)*(.5+.68*uGr.x); // 1.18 in plain daylight; was lost behind the comment above until 12-28
  c*=mix(vec3(.965,.995,1.035),vec3(1.012,1.002,.982),smoothstep(.05,.75,l)); c=c*mix(uSh,uHiT,smoothstep(.08,.8,l))+uGr.z*(1.-c);
  c=O*c; c=pow(max(c,0.),vec3(2.2)); return clamp(R*c,0.,1.);
}
vec3 oetf(vec3 c){ return mix(c*12.92,1.055*pow(max(c,1e-6),vec3(1./2.4))-.055,step(.0031308,c)); }
void main(){
  vec2 u=vUv; if(uUnder>0.){ u+=uUnder*.0022*vec2(sin(u.y*17.+uTime*1.5)+.5*sin(u.y*41.-uTime*2.1),cos(u.x*15.+uTime*1.2)); u=clamp(u,.001,.999); }
  float shock=0.,veil=0.;
  if(uFrN>0){ vec2 nn=vUv*2.-1.; vec3 rr=uRayF+nn.x*uRayX+nn.y*uRayY; float rl=length(rr); vec3 d=rr/rl; float z=textureLod(uDepthL,vUv,0.).r,T=z>=1.?1e9:uNear*uFar/(uFar-z*(uFar-uNear))*rl;
    for(int i=0;i<3;i++){ if(i>=uFrN) break; vec3 oc=uCam-uFr[i].xyz; float B=dot(oc,d),L2=dot(oc,oc),R=uFr[i].w,p=sqrt(max(L2-B*B,0.)),w=3.+R*.022,x=(p-R)/w,L=sqrt(L2),q0=sqrt(max(R*R-p*p,0.)),D0=-B-q0>0.?-B-q0:max(-B+q0,0.),V=cloudTo(textureLod(uClouds,vUv,0.),textureLod(uCloudD,vUv,0.).rg,D0).a; /* what the clouds before the front let through */
      if(p<R){ float s=sqrt(R*R-p*p),m=(1.-exp(-uFrS[i].y*.022*min(pow(R/max(s,1.),1.6),16.)))*smoothstep(2.,12.,R)*smoothstep(0.,.8,-x)*smoothstep(1.,6.,abs(L-R)/w); float a=(-B-s>0.&&-B-s<T)?m:0.; if(-B+s>0.&&-B+s<T) a=a+m*(1.-a); veil=max(veil,a*V); } // the skin of the front: damp air squeezed and chilled, seen edge-on as a bright rim
      { float g=(L-R)/w; veil=max(veil,uFrS[i].y*.30*exp(-g*g*(g<0.?1.2:4.))); } // the moment it passes the eye
      if(L2<R*R||B>0.||-B>T*1.05||abs(x)>3.) continue;
      vec3 g=(oc-d*B)/max(p,1e-3); vec2 sd=normalize(vec2(dot(g,uRayX)/dot(uRayX,uRayX),dot(g,uRayY)/dot(uRayY,uRayY))+1e-6); float k=V*uFrS[i].x*exp(-x*x)*(x<0.?1.:exp(-x*x*3.)),px=min(w/(-B)/length(uRayY)*.7,.06); // bent by the denser air of the front
      u-=sd*vec2(1./uAspect,1.)*k*px*.9; shock+=k*mix(.10,-.16,smoothstep(-.9,.4,x))*smoothstep(0.,4.,(L-R)/w); } u=clamp(u,.001,.999); }
  vec2 u9=u; float hd=1e9; for(int i=0;i<4;i++){ if(i>=uHeatN) break; vec2 q=(vUv-uHeat[i].xy)*vec2(uAspect,1.)/uHeat[i].z; float k=exp(-dot(q,q)*1.6)*uHeat[i].w; if(k<.02) continue; { float z=textureLod(uDepthL,vUv,0.).r; if(z<1.) k*=smoothstep(uHeatD[i]*.94,uHeatD[i],uNear*uFar/(uFar-z*(uFar-uNear))); } if(k<.01) continue; hd=min(hd,uHeatD[i]); vec2 s=q*5.; s.y-=uTime*2.2; u+=k*.0016*vec2(sin(s.y*2.1+sin(s.x*3.+uTime*3.))+.6*sin(s.y*5.3+s.x*2.),cos(s.x*2.7+s.y*1.7+uTime*2.)*.6); } if(hd<1e8){ float z=textureLod(uDepthL,u,0.).r; if(z<1.&&uNear*uFar/(uFar-z*(uFar-uNear))<hd*.94) u=u9; } // nor is the edge of something near drawn into the haze
  vec2 cc=vUv-.5; float r2=dot(cc*vec2(uAspect,1.),cc*vec2(uAspect,1.)); vec2 px=1./uSize; float ex=texelFetch(uExp,ivec2(0),0).r*uOpt.z;
  vec3 c=tap(u); vec2 ca=cc*r2*.0011*uOpt.w; if(uOpt.w>0.){ c.r=tap(u-ca).r; c.b=tap(u+ca).b; }
  if(uSharp>0.){ // contrast-adaptive sharpening in a compressed space
    vec3 n=textureLod(uColor,u+vec2(0,px.y),0.).rgb,s=textureLod(uColor,u-vec2(0,px.y),0.).rgb,e=textureLod(uColor,u+vec2(px.x,0),0.).rgb,w=textureLod(uColor,u-vec2(px.x,0),0.).rgb;
    #define K(v) ((v)*ex/(1.+(v)*ex))
    vec3 kc=K(c),kn=K(n),ks=K(s),ke=K(e),kw=K(w),mn=min(kc,min(min(kn,ks),min(ke,kw))),mx=max(kc,max(max(kn,ks),max(ke,kw)));
    vec3 a=sqrt(clamp(min(mn,1.-mx)/max(mx,1e-4),0.,1.))*-(.06+.10*uSharp); vec3 k=clamp((kc+(kn+ks+ke+kw)*a)/(1.+4.*a),mn*.92,min(mx*1.04,vec3(.9995))); c=k/(1.-k)/ex; }
  if(uOpt.y>0.) c+=textureLod(uRays,vUv,0.).rgb*uOpt.y;
  if(uOpt.x>0.) c=mix(c,textureLod(uBloom,vUv,0.).rgb,uOpt.x);
  if(uOpt.w>0.){
    if(uSunVis>.001){ vec2 a=(uSun-.5); vec3 g=vec3(0); float v=0.; for(int i=0;i<5;i++) { vec2 su=clamp(uSun+vec2(float(i%3-1),float(i/2-1))*.012,.002,.998); if(textureLod(uDepthL,su,0.).r>=.999999) v+=textureLod(uClouds,su,0.).a*.2; } /* a wall, a deck or a mast before the sun as well */ v*=v*uSunVis*uOpt.w*(1.-uUnder); /* a cloud before the sun takes the ghosts away */
      for(int i=0;i<5;i++){ float k=i==0?-.32:i==1?-.55:i==2?-1.05:i==3?.42:-1.5,sz=i==0?.035:i==1?.018:i==2?.075:i==3?.025:.12; vec2 q=(cc-a*k)*vec2(uAspect,1.); float dd=length(q)/sz; vec3 t=i==0?vec3(.4,.9,1.):i==1?vec3(1.,.7,.4):i==2?vec3(.5,.7,1.):i==3?vec3(.6,1.,.6):vec3(.7,.5,1.); g+=t*smoothstep(1.,.86,dd)*(.35+.65*dd*dd)*(i>1?.45:1.); }
      c+=g*uSunCol*v*.0035; }
    c*=1.-.30*uOpt.w*smoothstep(.18,1.15,r2); }
  if(uLoc>0.){ float l=dot(textureLod(uLocal,vUv,0.).rgb,vec3(.2126,.7152,.0722))*ex; c*=clamp(pow(.20/max(l,.004),uLoc),.86,1.55); } // the eye opens a little for the shade and closes a little for the sky
  c=mix(c,uFrC,min(veil,.8)); c*=1.+shock; if(uDebug>.5) c=c*(uDebug>1.5?1.:ex); else {
    vec2 vq=(vUv-uVeilAt.xy)*vec2(uAspect,1.); c=c*ex+uVeil*(uVeilAt.z+uVeilAt.w*exp(-length(vq)*3.2)); if(uStar.r>0.){ float l=length(vq); c+=uStar*(exp(-abs(vq.y)*150.)*exp(-abs(vq.x)*3.2)*.5+exp(-l*9.)*.35+.02*smoothstep(.028,.0,abs(l-.34))); } float fi=smoothstep(.42,.36,c.g/max(c.r,1e-4))*smoothstep(.11,.07,c.b/max(c.r,1e-4))*smoothstep(.03,.12,c.r); c=agx(c); // fi: firelight, redder than any lamp
    float l=dot(c,vec3(.2126,.7152,.0722)); { float am=clamp((c.r-c.b)*2.2,0.,1.)*clamp((c.g-c.b)*3.,0.,1.); c=mix(c,l*vec3(1.13,.98,.80),am*uCool*(1.-fi)); } // lamp light is only partly orange to an eye that has got used to it
    c=mix(c,vec3(l)*vec3(.78,.93,1.22),uNight*.14*(1.-smoothstep(.02,.35,l))); }
  c=oetf(clamp(c,0.,1.));
  float n=fract(ign(gl_FragCoord.xy+uFrame*5.588238)),n2=fract(ign(gl_FragCoord.yx+uFrame*3.17+41.)); c+=(n+n2-1.)/255.;
  if(uDebug<.5) c+=(n-.5)*.010*uOpt.w*(1.-abs(2.*dot(c,vec3(.33))-1.)); // faint grain
  o=vec4(c,1.);
}`;
