import { AERIAL_GLSL, DEPTH_GLSL } from '../core/glsl.js';
export const MAX_LIGHTS = 4;
export const PUFF_LEVELS = [.0035, .02, .05, .1, .2, .35, .5, .7]; // alpha a texel needs to show, for the outlines in fit.js
const SOFT = /* glsl */`
uniform sampler2D uDepthTex; uniform float uHasDepth; uniform vec2 uResolution;
float softFade(float vz,float soft){ if(uHasDepth<.5) return 1.;
  float d=textureLod(uDepthTex,gl_FragCoord.xy/uResolution,0.).r; if(d>=1.) return 1.;
  return clamp((viewZ(d)-vz)/soft,0.,1.); }`;
// ---- lit volumetric puffs -------------------------------------------------------------------------------------------
export const PUFF_VS = /* glsl */`
precision highp float;
${AERIAL_GLSL}
in vec4 a0; in vec4 a1; in vec4 a2; in vec4 a3; in vec4 a4;
// a0 pos,size | a1 rot,frame,base,alpha | a2 albedo,sunVis | a3 temp,erode,waterY,soft | a4 stretch axis (world) * amount
uniform vec3 uCamPos,uSunColor,uSkyAmbient,uBounce; uniform float uTileSize; uniform vec2 uResolution; uniform highp sampler2D uFit;
uniform vec3 uLP[${MAX_LIGHTS}]; uniform vec3 uLC[${MAX_LIGHTS}];
out vec4 vUv; out vec3 vW; out vec2 vQ;
flat out vec3 cP0,cP1,cP2,cN0,cN1,cN2,vI,vT; flat out vec4 vM; flat out vec4 vE; flat out vec3 vF;
vec3 C0,C1,C2,D0,D1,D2;
void addL(vec3 l,vec3 c){vec3 q=l*l;                       // squared-axis weights sum to 1
  C0+=l.x>0.?c*q.x:vec3(0.);D0+=l.x>0.?vec3(0.):c*q.x;C1+=l.y>0.?c*q.y:vec3(0.);D1+=l.y>0.?vec3(0.):c*q.y;C2+=l.z>0.?c*q.z:vec3(0.);D2+=l.z>0.?vec3(0.):c*q.z;}
void main(){
  vec3 c=a0.xyz; float s=a0.w; vec3 toC=uCamPos-c; float dist=length(toC); vec3 F=toC/max(dist,1e-3);
  vec3 cr=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);
  vec3 R=normalize(cross(vec3(0,1,0)+cr*1e-4,F)); if(abs(F.y)>.98) R=normalize(cr-F*dot(cr,F)); vec3 U=cross(F,R);
  float sr=sin(a1.x),co=cos(a1.x); vec3 R2=R*co+U*sr,U2=U*co-R*sr;
  float st=length(a4.xyz); float sy=1.;
  if(st>.01){ vec3 ax=a4.xyz-F*dot(a4.xyz,F); float al=length(ax); if(al>.01){ sy=1.+al; vec3 n=ax/al; float m=min(al*2.,1.); U2=normalize(mix(U2,n*(dot(n,U2)<0.?-1.:1.),m)); R2=cross(U2,F);} }
  float near=smoothstep(s*.35+.3,s*1.1+1.2,dist)*mix(1.,smoothstep(.45,a4.w<0.?2.3:1.7,dist/max(s,.01)),smoothstep(1.,4.,s)*(a4.w<0.?1.:.6)); /* big clouds round the camera thin out, or a pile of them is one flat colour */  float al=a1.w*near;
  vUv=vec4(0.); vW=vec3(0.); vQ=vec2(0.); cP0=cP1=cP2=cN0=cN1=cN2=vI=vT=vF=vec3(0.); vM=vE=vec4(0.); gl_Position=vec4(2.,2.,2.,1.); if(al<.004) return;
  float f0=floor(a1.y),f1=min(f0+1.,15.); float b=a1.z,t0=b+f0,t1=b+f1; float px=s*2.*projectionMatrix[1][1]*uResolution.y*.5/max(dist,.1),lod=clamp(log2(uTileSize/max(px,1.)),0.,5.);
  // eight-sided outline around what is left of this frame and the next one (see fit.js); small sprites keep the plain octagon around the tile
  vec2 h=vec2(.98); int id=gl_VertexID; if(lod<2.){ float th=a3.y+.003*(1.-a3.y*.92)/al; int l=0; ${PUFF_LEVELS.slice(1).map((v, i) => `if(th>=${v.toFixed(4)}) l=${i + 1};`).join(' ')}
    int j=(id+1)&7; ivec2 c0=ivec2(int(t0+.5)*2,l),c1=ivec2(int(t1+.5)*2,l); h.x=max(texelFetch(uFit,c0+ivec2(id>>2,0),0)[id&3],texelFetch(uFit,c1+ivec2(id>>2,0),0)[id&3]); h.y=max(texelFetch(uFit,c0+ivec2(j>>2,0),0)[j&3],texelFetch(uFit,c1+ivec2(j>>2,0),0)[j&3]); if(h.x<-8.) return; }
  float ang=float(id)*.78539816; vec2 e0=vec2(cos(ang),sin(ang)); vec2 q=e0*h.x+vec2(-e0.y,e0.x)*(h.y*1.41421356-h.x);
  vQ=q; vW=c+(R2*q.x*(a4.w<0.?1.:a4.w)+U2*q.y*sy)*s;
  gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); vec2 k=(q/1.02*.5+.5); vUv=vec4((vec2(mod(t0,8.),floor(t0/8.))+k)/8.,(vec2(mod(t1,8.),floor(t1/8.))+k)/8.);
  vM=vec4(lod,a1.y-f0,al,a3.x);
  vE=vec4(a3.y,a3.z,a3.w,max(-a4.w,0.)); // w: radius of the explosion this puff belongs to
  // all lighting is per instance: six axis coefficients
  C0=C1=C2=D0=D1=D2=vec3(0.);
  mat3 B=mat3(R2,U2,F); float mu=dot(-F,uSunDir); float hg=.62+1.9*pow(max(mu,0.),5.)*max(a2.w,.15);
  addL(uSunDir*B,uSunColor*.3183*hg*a2.w*1.2);
  float ao=mix(.45,.72,step(.6,a2.r))+.4*a2.w; vec3 up=vec3(0,1,0)*B;
  vec3 sky=mix(uSkyAmbient,vec3(dot(uSkyAmbient,vec3(.3,.5,.2))),.55)*ao; C0+=sky*.13;C1+=sky*.13;C2+=sky*.16;D0+=sky*.13;D1+=sky*.13;D2+=sky*.06; vF=(sky*.16+uSunColor*.3183*(.05+.07*a2.w))*a2.rgb; // floor: light scattered many times inside the cloud
   addL(up,sky*.55); addL(-up,uBounce*ao);
  for(int i=0;i<${MAX_LIGHTS};i++){ vec3 d=uLP[i]-c; float r2=dot(d,d)+s*s*.6+1.; addL(normalize(d+vec3(1e-3))*B,uLC[i]*.3183/r2); }
  cP0=C0*a2.rgb;cP1=C1*a2.rgb;cP2=C2*a2.rgb;cN0=D0*a2.rgb;cN1=D1*a2.rgb;cN2=D2*a2.rgb;
  vI=applyAerial(vec3(0.),uCamPos,c); vT=applyAerial(vec3(1.),uCamPos,c)-vI;
}`;
export const PUFF_FS = /* glsl */`
precision highp float;
${DEPTH_GLSL}
${SOFT}
uniform sampler2D uA,uB; uniform highp sampler3D uN3; uniform vec3 uCamPos,uCamFwd; uniform float uNow;
in vec4 vUv; in vec3 vW; in vec2 vQ;
flat in vec3 cP0,cP1,cP2,cN0,cN1,cN2,vI,vT; flat in vec4 vM; flat in vec4 vE; flat in vec3 vF;
layout(location=0) out vec4 o;
vec3 bb(float t){t=clamp(t,0.,1.25);float t2=t*t;return vec3(t2*1.1,t2*t*sqrt(t)*.50,t2*t2*t2*.10)*(38.+75.*smoothstep(.85,1.2,t))*smoothstep(.12,.42,t);}
void main(){
  vec4 A=mix(textureLod(uA,vUv.xy,vM.x),textureLod(uA,vUv.zw,vM.x),vM.y);
  if(A.a<.004) discard;
  vec4 B=mix(textureLod(uB,vUv.xy,vM.x),textureLod(uB,vUv.zw,vM.x),vM.y);
  float a=clamp((A.a-vE.x)/(1.-vE.x*.92),0.,1.), nh=.5;
  if(vE.w>0.){ // explosion cloud: all its puffs are carved out of one field of noise that boils upwards, so they join into one mass
    vec3 p=(vW-vec3(0.,uNow*vE.w*.16,0.))/vE.w; vec4 n1=textureLod(uN3,p*.21,0.),n2=textureLod(uN3,p.zxy*.58+n1.rgb*.16,0.),n3=textureLod(uN3,p.yzx*1.5+n2.rgb*.12,0.);
    nh=clamp((n1.a*.5+n2.a*.32+n3.a*.18-.5)*2.1+.5,0.,1.); float rim=1.-smoothstep(.25,.95,A.a); a*=smoothstep(rim*.62-.04,rim*.62+.26,nh+.06); }
  a*=vM.z; float k=a/A.a;
  float vz=dot(vW-uCamPos,uCamFwd); float r2=dot(vQ,vQ);
  float fade=softFade(vz-vE.z*.35*(1.-r2),vE.z);
  if(vE.y>-9000.) fade*=smoothstep(-.15,.55,(vW.y-vE.y)/vE.z);
  a*=fade; k*=fade; if(a<.003) discard;
  vec3 c=(cP0*A.r+cP1*A.g+cP2*A.b+cN0*B.r+cN1*B.g+cN2*B.b)*k+vF*a;
  vec3 em=vec3(0.); float cover=1.;
  if(vM.w>.05){ float h=B.a/A.a; float t=vM.w*(vE.w>0.?.50+.30*h+.78*(nh-.32):.34+.92*h); if(vE.w>0.){ float cool=smoothstep(.95,.40,vM.w); t-=cool*(.62-nh)*.85; t*=mix(1.,.50+.55*smoothstep(.15,.95,A.a),cool); } /* as it cools soot closes over the fire: embers in the folds, dark at the rim */ em=bb(t)*a; cover=1.-.35*smoothstep(.5,.9,t); }
  o=vec4((c+em)*vT+vI*a,a*cover);
}`;
// ---- small stateless particles --------------------------------------------------------------------------------------
// kinds: 0 spark 1 droplet 2 chip 3 bubble 4 glow 5 shock ring (flat) 6 ripple (flat) 7 condensation shell
export const BIT_VS = /* glsl */`
precision highp float;
${AERIAL_GLSL}
in vec2 corner; in vec4 b0; in vec4 b1; in vec4 b2; in vec4 b3; in vec4 b4;
// b0 pos,birth | b1 vel,life | b2 size,kind,drag,seed | b3 colour,gravity | b4 waterY,growth,windK,alpha
uniform vec3 uCamPos,uSunColor,uSkyAmbient,uWindV; uniform float uNow,uCamDry; uniform vec2 uResolution;
uniform vec3 uLP[${MAX_LIGHTS}]; uniform vec3 uLC[${MAX_LIGHTS}];
uniform sampler2D uDepthTex; uniform float uHasDepth,uNear,uFar;
out vec2 vQ; out vec3 vW; flat out vec4 vK; flat out vec3 vC,vI,vT; flat out vec2 vS;
void main(){
  float t=uNow-b0.w, life=b1.w, kind=b2.y; gl_Position=vec4(2.,2.,2.,1.); vK=vec4(0.);vQ=vec2(0.);vW=vec3(0.);vC=vI=vT=vec3(0.);vS=vec2(0.);
  if(t<0.||t>=life||life<=0.) return; float a=t/life;
  float k=max(b2.z,.02),e=exp(-k*t); vec3 vt=uWindV*b4.z+vec3(0.,-b3.w/k,0.); vec3 p=b0.xyz+(b1.xyz-vt)*(1.-e)/k+vt*t; vec3 v=vt+(b1.xyz-vt)*e;
  float al=b4.w; vec3 q3; float s=b2.x; vec3 toC=uCamPos-p; float dist=length(toC); vec3 F=toC/max(dist,1e-3);
  if(kind==1.&&p.y<b4.x) return; if(kind==0.&&p.y<b4.x) return; if(kind==2.&&p.y<b4.x-.3) return; if(kind==3.&&(p.y>b4.x||uCamDry>.5)) return; // the sea may have dropped since: from the air no bubble is ever seen
 
  if(kind==5.||kind==6.){ s=kind==5.?b2.x+b4.y*pow(a,.55):b2.x+b4.y*sqrt(a); q3=p+vec3(corner.x,0.,corner.y)*s; al*=kind==5.?pow(1.-a,1.5):(1.-a); vQ=corner; }
  else {
    vec3 R=normalize(vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0])),U=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
    float pxm=projectionMatrix[1][1]*uResolution.y*.5/max(dist,.1);
    if(kind<2.){ float w=s; if(w*pxm<.75){ float nw=.75/pxm; al*=clamp(w/nw,.0,1.); w=nw; if(al<.02) return; } else if(kind==1.) al*=mix(1.,.0,smoothstep(1.5,11.,w*pxm));
      vec3 pv=v-F*dot(v,F); float sp=length(pv); vec3 ax=sp>.01?pv/sp:U; vec3 sd=normalize(cross(ax,F)); float L=w+sp*(kind==0.?.024:.019); if(kind==1.) al*=sqrt(clamp(2.5*w/L,.08,1.)); /* a fast drop smears its light along its path */
      q3=p+sd*corner.x*w+ax*corner.y*L; vS=vec2(L/w,0.); al*=kind==0.?1.-a*a:1.-a*a*a; }
    else if(kind==2.){ float r=b2.w*40.+t*(b2.w*14.-7.); vec2 c=mat2(cos(r),sin(r),-sin(r),cos(r))*(corner*vec2(1.,abs(cos(r*1.7+b2.w*9.))*.75+.2)); q3=p+(R*c.x+U*c.y)*s; al*=smoothstep(1.,.85,a); }
    else { s=kind==3.?s*(1.+.3*sin(t*9.+b2.w*50.)):b2.x+b4.y*pow(a,.5); q3=p+(R*corner.x+U*corner.y)*s; al*=kind==3.?smoothstep(0.,.1,a)*smoothstep(1.,.8,a):(kind==4.?pow(1.-a,2.):smoothstep(0.,.25,a)*(1.-a)); if(kind==4.) q3+=F*min(s*.5,dist*.3); }
    vQ=corner;
  }
  al*=kind==4.?mix(1.,.02+.98*smoothstep(.3,1.5,dist/max(s,.01)),smoothstep(2.,8.,s)):smoothstep(.2,1.4,dist);
  gl_Position=projectionMatrix*viewMatrix*vec4(q3,1.); vW=q3;
  if(kind==4.){ gl_Position.z=-gl_Position.w*.999;                  // glare ignores depth; the source point decides visibility
    if(uHasDepth>.5){ vec4 c=projectionMatrix*viewMatrix*vec4(p,1.); vec2 u=c.xy/c.w*.5+.5; if(c.w<0.) al=0.; else { float d=textureLod(uDepthTex,clamp(u,.001,.999),0.).r; float z=uNear*uFar/(uFar-d*(uFar-uNear)); al*=smoothstep(-s*.5-1.,-s*.12,z-c.w); } } } vK=vec4(kind,al,b2.w,a);
  vI=applyAerial(vec3(0.),uCamPos,p); vT=applyAerial(vec3(1.),uCamPos,p)-vI;
  float mu=max(dot(-F,uSunDir),0.); vec3 lit=uSkyAmbient*.8;
  if(kind==1.) lit+=uSunColor*.3183*(.75+3.5*pow(mu,8.)); else if(kind==2.) lit+=uSunColor*.3183*abs(sin(t*(b2.w*14.-7.)*1.3+b2.w*30.)); else lit+=uSunColor*.3183;
  for(int i=0;i<${MAX_LIGHTS};i++){ vec3 d=uLP[i]-p; if(kind<4.) lit+=uLC[i]*.12/(dot(d,d)+4.); }
  vC=(kind==0.||kind==4.)?b3.rgb*(kind==0.?mix(vec3(1.),vec3(1.,.45,.2),a):vec3(1.)):b3.rgb*lit;
}`;
export const BIT_FS = /* glsl */`
precision highp float;
${DEPTH_GLSL}
${SOFT}
uniform vec3 uCamPos,uCamFwd; in vec2 vQ; in vec3 vW; flat in vec4 vK; flat in vec3 vC,vI,vT; flat in vec2 vS;
layout(location=0) out vec4 o;
float h12(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y);}
void main(){
  float kd=vK.x,r=length(vQ),a=0.,add=0.;
  if(kd<.5){ float w=1.-abs(vQ.x); a=max(w,0.)*w*smoothstep(1.,.3,abs(vQ.y)); add=1.; }
  else if(kd<1.5){ float cap=length(vec2(vQ.x,max(abs(vQ.y)*vS.x-vS.x+1.,0.))); a=smoothstep(1.,.35,cap)*.85; }
  else if(kd<2.5){ float an=atan(vQ.y,vQ.x); float e=.62+.28*sin(an*3.+vK.z*30.)*sin(an*2.+vK.z*71.)+.1*sin(an*7.+vK.z*11.); a=smoothstep(e,e-.12,r); }
  else if(kd<3.5){ a=smoothstep(1.,.86,r)*(smoothstep(.45,.9,r)*.75+.12+smoothstep(.3,.0,length(vQ-vec2(-.3,.4)))*.9); }
  else if(kd<4.5){ float g=max(1.-r*r,0.); a=g*g*g/(1.+28.*r*r); add=1.; }
  else if(kd<5.5){ float an=atan(vQ.y,vQ.x); float n=vn(vec2(an*7.,vK.z*50.+r*4.))*.6+vn(vec2(an*23.,r*30.))*.4; float R=.9-.07*n; a=smoothstep(.12+.16*n,.0,abs(r-R+.06))*(.35+.9*n)*smoothstep(1.,.93,r); }
  else if(kd<6.5){ a=smoothstep(.12,.0,abs(r-.86))+.5*smoothstep(.1,.0,abs(r-.55)); }
  else { a=pow(r,9.)*smoothstep(1.,.965,r); }
  a*=vK.y; if(a<(add>.5?1e-6:.002)) discard;
  if(kd<3.5||kd>4.5) a*=softFade(dot(vW-uCamPos,uCamFwd),kd>6.5?25.:.35);
  o=vec4(vC*a*vT+vI*a*(1.-add),a*(1.-add));
}`;
// ---- rain ------------------------------------------------------------------------------------------------------------
export const RAIN_VS = /* glsl */`
precision highp float;
${AERIAL_GLSL}
in vec2 corner; in vec4 r0; uniform vec3 uCamPos,uSunColor,uSkyAmbient,uRainOff,uRainVel; uniform float uRain; uniform vec2 uResolution;
uniform vec3 uLP[${MAX_LIGHTS}]; uniform vec3 uLC[${MAX_LIGHTS}];
out vec2 vQ; flat out vec4 vC; out float vVz;
void main(){ vQ=corner; vC=vec4(0.); vVz=0.; gl_Position=vec4(2.,2.,2.,1.); if(r0.w>uRain) return;
  float far=fract(r0.w*37.); float sc=far<.55?1.:(far<.85?2.2:5.); vec3 box=vec3(34.,24.,34.)*sc;
  vec3 v=uRainVel*(.85+.3*fract(r0.w*91.)); vec3 p=r0.xyz*box+uRainOff*(.85+.3*fract(r0.w*91.)); p=uCamPos+mod(p-uCamPos,box)-box*.5;
  vec3 F=uCamPos-p; float d=length(F); F/=max(d,.01); float pxm=projectionMatrix[1][1]*uResolution.y*.5/max(d,.1);
  float w=.0022, al=1.; float mw=.85/pxm; if(w<mw){al=max(w/mw,.5);w=mw;}
  vec3 ax=normalize(v); float L=length(v)*.011*mix(1.,1.7,step(1.5,sc)); vec3 sd=normalize(cross(ax,F));
  vec3 q=p+sd*corner.x*w+ax*corner.y*L; gl_Position=projectionMatrix*viewMatrix*vec4(q,1.); vVz=-(viewMatrix*vec4(q,1.)).z;
  vec3 col=uSkyAmbient*1.7+uSunColor*.3183*(.35+2.*pow(max(dot(-F,uSunDir),0.),6.));
  for(int i=0;i<${MAX_LIGHTS};i++){ vec3 e=uLP[i]-p; col+=uLC[i]*.1/(dot(e,e)+4.); }
  vC=vec4(col,al*.85*smoothstep(.8,2.5,d)*smoothstep(1.,.75,2.*d/(box.x)));
}`;
export const RAIN_FS = /* glsl */`
precision highp float;
${DEPTH_GLSL}
${SOFT}
in vec2 vQ; flat in vec4 vC; in float vVz; layout(location=0) out vec4 o;
void main(){ float a=(1.-vQ.x*vQ.x)*smoothstep(1.,.2,abs(vQ.y))*vC.a*softFade(vVz,.3); if(a<.002) discard; o=vec4(vC.rgb*a,a); }`;

// ---- distant rain curtains --------------------------------------------------------------------------------------------
export const VEIL_VS = /* glsl */`
precision highp float;
${AERIAL_GLSL}
in vec2 corner; in vec4 v0; uniform vec3 uCamPos,uSkyAmbient,uWindV; uniform float uNow,uRain;
out vec2 vQ; out vec3 vW; flat out vec4 vC;
void main(){ const float B=3600.; vec2 p=(v0.xy-.5)*B+uWindV.xz*uNow*.7; p=mod(p-uCamPos.xz+B*.5,B)-B*.5; float d=length(p); vec2 f=p/max(d,1.);
  float w=260.+420.*v0.z, h=430.+200.*v0.w; vec2 s=vec2(-f.y,f.x); vec2 lean=uWindV.xz*(corner.y*.5+.5)*-9.; vec3 q=vec3(uCamPos.x+p.x+s.x*corner.x*w+lean.x,(corner.y*.5+.5)*h,uCamPos.z+p.y+s.y*corner.x*w+lean.y);
  vQ=corner; vW=q; vec3 c=mix(vec3(dot(uSkyAmbient,vec3(.33))),uHorizonColor,.6)*.62; vC=vec4(c,smoothstep(.45,1.,uRain)*.75*smoothstep(260.,620.,d)*smoothstep(B*.5,B*.38,d)); gl_Position=vC.a<.005?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(q,1.); }`;
export const VEIL_FS = /* glsl */`
precision highp float;
${DEPTH_GLSL}
${SOFT}
${AERIAL_GLSL}
uniform vec3 uCamPos,uCamFwd; uniform float uNow; in vec2 vQ; in vec3 vW; flat in vec4 vC; layout(location=0) out vec4 o;
float h12(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y);}
void main(){ float a=vC.a*smoothstep(1.,.25,abs(vQ.x))*smoothstep(1.,.1,vQ.y)*smoothstep(-1.,-.6,vQ.y); if(a<.003) discard; a*=softFade(dot(vW-uCamPos,uCamFwd),60.); if(a<.003) discard; // the cheap factors first: noise only where something can be seen
  float x=vQ.x*9.+vC.a*40.; float n=vn(vec2(x,vQ.y*.7+uNow*.12))*.65+vn(vec2(x*4.3,vQ.y*1.6+uNow*.5))*.35; a*=smoothstep(.2,.85,n); if(a<.003) discard;
  o=vec4(applyAerial(vC.rgb,uCamPos,vW)*a,a); }`;
