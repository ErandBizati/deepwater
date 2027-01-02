// Shaders for src/fx/water.js. Three stateless instanced layers, all moved analytically (ballistic + linear drag):
//   sheets: curved films of water whose texture breaks into a net of ligaments, then beads
//   clumps: sprites of thousands of baked drops and filaments that stretch and erode drop by drop (white water, mist)
//   drops : one instance = 48 separate drops, each leaving a tiny crown where it lands
import { AERIAL_GLSL, DEPTH_GLSL } from '../core/glsl.js';
export const DROPS = 48;
export const CLUMP_LEVELS = [-1, .1, .2, .3, .45, .6, .75, .9]; // erosion a texel has to survive, for the outlines in fit.js
const DRY = /* glsl */`
uniform mat4 uBoatM; uniform vec4 uBoatB; uniform float uBoatH[18]; /* the open boat nearest to the eye: no loose spray inside her */
float dryBoat(vec3 w){ if(uBoatB.y<=uBoatB.x) return 1.; vec3 q=(uBoatM*vec4(w,1.)).xyz; if(q.x<uBoatB.x||q.x>uBoatB.y||q.y<uBoatB.z||q.y>uBoatB.w+1.6) return 1.;
  float f=clamp((q.x-uBoatB.x)/(uBoatB.y-uBoatB.x),0.,1.)*17.; int i=int(min(f,16.)); float h=mix(uBoatH[i],uBoatH[i+1],f-float(i)); float yy=(q.y-uBoatB.z)/(uBoatB.w-uBoatB.z); h*=mix(.5,1.,smoothstep(.05,.6,yy)); return 1.-smoothstep(h+.05,h-.2,abs(q.z))*smoothstep(uBoatB.w+1.6,uBoatB.w+.7,q.y)*smoothstep(.06,.24,yy)*smoothstep(0.,.25,q.x-uBoatB.x)*smoothstep(0.,.25,uBoatB.y-q.x); /* soft on every side; below the sole her own planking hides it */ }
`;
const VS_COMMON = /* glsl */`
precision highp float; precision highp sampler2D;
${AERIAL_GLSL}
uniform vec3 uCamPos,uSunColor,uSkyAmbient,uWindV; uniform float uNow; uniform vec2 uResolution;
uniform sampler2D uCloudShadow; uniform vec4 uCloudShadowWin; uniform vec3 uLP[4]; uniform vec3 uLC[4];
float cloudSun(vec3 w){ if(uCloudShadowWin.w<.5) return 1.; vec2 g=w.xz-uSunDir.xz/max(uSunDir.y,.16)*w.y; return textureLod(uCloudShadow,clamp((g-uCloudShadowWin.xy)/uCloudShadowWin.z+.5,0.,1.),0.).r; }
vec3 lamps(vec3 p){ vec3 c=vec3(0.); for(int i=0;i<4;i++){ vec3 d=uLP[i]-p; c+=uLC[i]*.25/(dot(d,d)+9.); } return c; }
vec3 bal(vec3 P,vec3 V,float t,float k,vec3 w,float g,out vec3 v){ float e=exp(-k*t); vec3 u=w-vec3(0.,g/k,0.); v=u+(V-u)*e; return P+(V-u)*((1.-e)/k)+u*t; }
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float n1(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(h11(i),h11(i+1.),f);}
`;
const FS_COMMON = /* glsl */`
precision highp float; precision highp sampler2D;
${DEPTH_GLSL}
uniform sampler2D uDepthTex; uniform float uHasDepth; uniform vec2 uResolution; uniform vec3 uCamPos,uCamFwd,uSunDir,uSunColor,uSkyAmbient;
float softFade(float vz,float soft){ if(uHasDepth<.5) return 1.; float d=textureLod(uDepthTex,gl_FragCoord.xy/uResolution,0.).r; if(d>=1.) return 1.; return clamp((viewZ(d)-vz)/soft,0.,1.); }
layout(location=0) out vec4 o;
`;
// ---- sheets ----------------------------------------------------------------------------------------------------------
// s0 P0,T0 | s1 V0,life | s2 P1,T1 | s3 V1,seed | s4 dP,dT (offset and delay at b=0) | s5 speed at b=0, break time, waterY, kind
// s6 u0,uLen,vLen (net cells),sun | s7 finger amplitude, finger frequency, wind, thickness      kind 0 sheet 1 ribbon (width s4.x) 2 slides on y=waterY 3 strip of a continuous sheet (texture start s5.z)
export const SHEET_VS = /* glsl */`${VS_COMMON}
in vec2 corner; in vec4 s0,s1,s2,s3,s4,s5,s6,s7;
out vec2 vU; out vec3 vW; out vec4 vA; flat out vec3 vSun,vAmb,vI,vT; flat out vec2 vK;
void main(){
  float a=corner.x,b=corner.y,kind=s5.w; bool rib=kind>.5&&kind<1.5;
  gl_Position=vec4(2.,2.,2.,1.); vU=vec2(0.);vW=vec3(0.);vA=vec4(0.);vSun=vAmb=vI=vT=vec3(0.);vK=vec2(0.);
  float t0=min(s0.w,s2.w); if(uNow<t0||uNow>max(s0.w,s2.w)+s4.w+s1.w) return;
  float u=s6.x+a*s6.y, bb=rib?1.:b, T=mix(s0.w,s2.w,a)+s4.w*(1.-bb), tau=uNow-T;
  vec3 P=mix(s0.xyz,s2.xyz,a), V=mix(s1.xyz,s3.xyz,kind>3.5?b:a); if(!rib) P+=s4.xyz*(1.-b);
  float f=n1((kind>2.5?u*3.+s5.z*.7+(1.-b)*s6.z*.7:u)*s7.y+s3.w*91.)*.6+n1(u*s7.y*2.7+s3.w*17.)*.4; V*=kind>3.5?1.:mix(s5.x,1.,bb)*(1.+s7.x*(f-.45)*(kind>2.5?1.:bb*bb));
  float t=max(tau,0.); vec3 v; vec3 p=bal(P,V,t,.12,uWindV*s7.z,9.81,v);
  if(rib){ vec3 F=normalize(uCamPos-p), sd=cross(length(v)>.05?normalize(v+V*.02):vec3(0,1,0),F); float l=length(sd); sd=l>.05?sd/l:vec3(1,0,0); float w=s4.x*(1.+.5*f)*(1.+t*.55)*smoothstep(0.,.12,a+.03); p+=sd*(b*2.-1.)*w; }
  if(kind>1.5&&kind<2.5){ float y=s5.z+.03; if(p.y<y){ p.y=y; } }
  vW=p; vU=vec2(u,kind>2.5?s5.z+(1.-b)*s6.z:b*s6.z); vA=vec4(tau/s5.y,b,tau<=0.?0.:1.-smoothstep(s1.w*.75,s1.w,tau),tau);
  vK=vec2(kind,s7.w); if(kind>3.5){ vA.xy=vec2(s5.y,mix(s7.x,s7.y,a)); vU.y=mix(s5.z,s5.x,a)+(1.-b)*s6.z; }
  vSun=uSunColor*s6.w*cloudSun(s0.xyz); vAmb=uSkyAmbient; vAmb+=lamps(p);
  vI=applyAerial(vec3(0.),uCamPos,s0.xyz); vT=applyAerial(vec3(1.),uCamPos,s0.xyz)-vI;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
export const SHEET_FS = /* glsl */`${FS_COMMON}${DRY}
uniform sampler2D uNet; uniform samplerCube uEnvCube; uniform vec2 uEnvK;
in vec2 vU; in vec3 vW; in vec4 vA; flat in vec3 vSun,vAmb,vI,vT; flat in vec2 vK;
vec3 hh(float n){ vec3 p=fract(vec3(n)*vec3(.1031,.1030,.0973)); p+=dot(p,p.yzx+33.33); return fract((p.xxy+p.yzz)*p.zyx); }
// Water draining off a deck. vU = metres along the hull, seconds since the deck cleared (at the moment this water left it);
// vA = scupper flag, strength, fade, seconds of fall. Clear glossy streams; white where they are thick or falling apart.
void drain(){
  float u=vU.x,te=vU.y,tau=vA.w,q=vA.y; float px=max(fwidth(u),1e-4); vec3 dx=dFdx(vW),dy=dFdy(vW); float ux=dFdx(u),uy=dFdy(u); if(tau<=0.||q<=0.) discard;
  vec4 B=textureGrad(uNet,vec2(u*.45+vK.y*.37,te*.9),vec2(ux*.45,dFdx(te)*.9),vec2(uy*.45,dFdy(te)*.9)); float cov=0.,thick=0.,sx=0.;
  if(vA.x>.5){ float w=.07+.21*min(q,1.2); w*=1.+.35*tau; float x=(u+(B.b-.5)*.22*min(tau,1.5))*.7; float W=max(w,px*.5); cov=smoothstep(W,W*.45,abs(x))*min(1.,w/W); thick=min(q,1.); sx=clamp(x/W,-1.,1.); }
  else for(int k=0;k<2;k++){ // two overlapping rows of outlets
    float cs=k==0?1.9:.83,c=floor(u/cs+float(k)*.37); for(int j=-1;j<=1;j++){ vec3 r=hh(c+float(j)+float(k)*311.+vK.y*57.); float st=r.x*(k==0?1.8:1.1), lf=k==0?1.2+3.6*r.z*r.z:.6+1.1*r.z, s=te-st; if(s<0.) continue;
      float fl=q*(.25+.75*r.z)*smoothstep(0.,.45,s)*exp(-s/lf)*(k==0?1.:.55); float w=.02+.17*sqrt(fl); float x=u-(c+float(j)+.5+(r.y-.5)*.8-float(k)*.37)*cs+(B.b-.5)*.30*min(tau,1.6); w*=1.+.25*tau; float W=max(w,px*.6);
      float a=smoothstep(W,W*.4,abs(x))*min(1.,w/W)*smoothstep(.004,.05,fl); if(a>cov){ cov=a; thick=min(fl*.8,1.); sx=clamp(x/W,-1.,1.); } } }
  float bk=clamp(tau*.62-thick*.55-.12,0.,.86), hole=smoothstep(bk-.16,bk+.10,B.g*.55+B.a*.45); // thin streams part into strings and drips as they fall
  cov*=mix(1.,hole,smoothstep(.15,.5,tau)); cov*=vA.z*smoothstep(0.,.10,tau)*smoothstep(0.,.12,q); if(cov<.008) discard;
  vec3 N=cross(dx,dy); float nl=length(N); N=nl>1e-12?N/nl:vec3(0,1,0); vec3 V=normalize(uCamPos-vW); if(dot(N,V)<0.) N=-N; vec3 side=(cross(dy,N)*ux+cross(N,dx)*uy)*sign(dot(dx,cross(dy,N))); float sl=length(side); if(sl>1e-9) N=normalize(N+side/sl*sx*.9+vec3(0.,(B.b-.5)*.7,0.));
  float F=.03+.97*pow(1.-max(dot(N,V),0.),5.); vec3 R=reflect(-V,N); vec3 env=uEnvK.y<.5?uSkyAmbient*(.6+.6*R.y):min(textureLod(uEnvCube,vec3(uEnvK.x*R.x,R.yz),2.).rgb,vec3(30.));
  float wh=clamp(smoothstep(.35,1.,thick)*.38*(.5+B.b)+smoothstep(.12,.7,bk)*.55*(1.15-hole*.5),0.,.8), ln=dot(N,uSunDir),mu=max(dot(-V,uSunDir),0.); vec3 S=vSun*.3183;
  vec3 white=S*(.30+.5*max(ln,0.)+1.8*pow(mu,7.))+vAmb*.62, clear=(vAmb*.35+S*(.15+1.2*pow(mu,5.)))*vec3(.16,.42,.44)+env*F*1.3, gl=vSun*pow(max(dot(R,uSunDir),0.),90.)*1.2;
  float al=cov*mix(.16+F*.6,.72,wh); al*=softFade(dot(vW-uCamPos,uCamFwd),.06)*dryBoat(vW); vec3 col=min(mix(clear,white,wh)+gl,vec3(40.)); o=vec4((col*vT+vI)*al,al);
}
void main(){
  if(vK.x>3.5){ drain(); return; }
  vec4 A=texture(uNet,vU*.125), B=texture(uNet,vU*.125*2.63+.37); vec3 dx=dFdx(vW),dy=dFdy(vW);
  float net=A.r*.62+B.r*.38, h=A.b*.6+B.b*.4+A.g*.3; float hx=dFdx(h),hy=dFdy(h), e=clamp(fwidth(net)*1.2,.05,.4);
  if(vA.w<=0.||vA.z<=0.) discard;
  float age=vA.x*(.55+.9*A.a); if(vK.x>.5&&vK.x<1.5) age+=pow(abs(vA.y*2.-1.),2.)*.9; else if(vK.x<2.5) age+=smoothstep(.55,1.,vA.y)*.35;
  float w=1.35*exp(-1.25*age)+.02; float cov=1.-smoothstep(w-e,w+e,net);
  float bead=A.g*.5+B.g*.5; cov*=smoothstep(age*.42-.62,age*.42-.38,bead);
  cov*=vA.z*smoothstep(0.,.06,vA.w); if(cov<.01) discard;
  vec3 N=cross(dx,dy); float nl=length(N); N=nl>1e-12?N/nl:vec3(0,1,0); vec3 V=normalize(uCamPos-vW); if(dot(N,V)<0.) N=-N;
  vec3 r1=cross(dy,N),r2=cross(N,dx); float det=dot(dx,r1); vec3 g=(r1*hx+r2*hy)*sign(det); float bs=.05/max(length(V-V)+1.,1.); // relief from the streak channel
  N=normalize(N*abs(det)-g*bs*3.); if(any(isnan(N))) N=V;
  float ndv=max(dot(N,V),0.), F=.03+.97*pow(1.-ndv,5.); vec3 R=reflect(-V,N);
  float rim=smoothstep(w-.32,w,net)*step(w,1.05); float wh=clamp(.12+age*.62+(A.b-.45)*.9+rim*.35,0.,1.); wh=mix(wh,1.,vK.y);
  float ln=dot(N,uSunDir), mu=max(dot(-V,uSunDir),0.); 
  vec3 S=vSun*.3183; vec3 white=(S*(.34+.55*max(ln,0.)+.5*max(-ln,0.)+2.2*pow(mu,7.))+vAmb*(.62+.25*N.y))*(.72+.28*A.b)*vec3(.95,.985,1.);
  vec3 env=vec3(0.); env=min(textureLod(uEnvCube,vec3(uEnvK.x*R.x,R.yz),1.5).rgb,vec3(40.)); if(uEnvK.y<.5) env=uSkyAmbient*(.6+.6*R.y);
  vec3 tint=(vAmb*.5+S*(.25+.9*max(-ln,0.)+1.5*pow(mu,5.)))*vec3(.10,.46,.44);
  vec3 gl=vSun*pow(max(dot(R,uSunDir),0.),180.)*2.2;
  float ag=.30+F*.6; vec3 col=mix(tint+env*F*1.2,white,wh)+gl; float al=cov*mix(ag,.95,wh);
  al*=softFade(dot(vW-uCamPos,uCamFwd),.12);
  col=min(col,vec3(60.)); al*=dryBoat(vW); o=vec4((col*vT+vI)*al,al);
}`;
// ---- clumps ----------------------------------------------------------------------------------------------------------
// c0 P,T | c1 V,life | c2 half width, spread m/s, stretch m/s, drag | c3 tile,seed,alpha,waterY | c4 light 0..1, sun, wind, gravity
export const CLUMP_VS = /* glsl */`${VS_COMMON}
uniform highp sampler2D uFit; in vec2 corner; in vec4 c0,c1,c2,c3,c4;
out vec2 vQ; out vec3 vW; flat out vec4 vM; flat out vec4 vP; flat out vec3 vSun,vAmb,vI,vT,vL; flat out vec3 vO;
void main(){
  float t=uNow-c0.w, life=c1.w; gl_Position=vec4(2.,2.,2.,1.); vQ=vec2(0.);vO=vec3(0.);vW=vSun=vAmb=vI=vT=vL=vec3(0.);vM=vP=vec4(0.); if(t<0.||t>=life) return;
  float k=max(c2.w,.02),x=t/life; vec3 v; vec3 p=bal(c0.xyz,c1.xyz,t,k,uWindV*c4.z,c4.w,v); float q=min(k,1.2),g=(1.-exp(-q*t))/q;
  float s=c2.x+c2.y*g, L=s+c2.z*g; if(p.y+L<c3.w-.2) return;
  vec3 toC=uCamPos-p; float dist=length(toC); vec3 F=toC/max(dist,1e-3); float al=c3.z*smoothstep(0.,.05,t+.012)*smoothstep(s*.25+.15,s*1.1+.9,dist);
  vec3 cr=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),cu=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
  vec3 A=length(c1.xyz)>.01?normalize(c1.xyz):vec3(0,1,0); if(c2.z<=0.){ float r=c3.y*6.283; A=cr*cos(r)+cu*sin(r); }
  vec3 ax=A-F*dot(A,F); float la=length(ax); vec3 U=la>.02?ax/la:cu; vec3 R=normalize(cross(U,F)); float fl=fract(c3.y*7.31)<.5?-1.:1.; L=mix(s,L,la);
  float px=s*2.*projectionMatrix[1][1]*uResolution.y*.5/max(dist,.1); if(al<.004||px<.4) return;
  float lod=clamp(log2(512./max(px,1.)),0.,6.); vQ=corner; if(lod<3.){ // only the box around the drops that are still there
    float er=c3.x>11.5?0.:pow(x,2.7)*.98-.11+x*.10; int l=0; ${CLUMP_LEVELS.slice(1).map((v, i) => `if(er>=${v.toFixed(3)}) l=${i + 1};`).join(' ')}
    int c=int(c3.x+.5)*2; vec4 h0=texelFetch(uFit,ivec2(c,l),0),h1=texelFetch(uFit,ivec2(c+1,l),0); if(h0.x<-8.) return; float bw=c3.x<7.5?.17:0.; vQ=vec2(corner.x*fl>0.?h0.x+bw:-h1.x-bw,corner.y>0.?h0.z:-h1.z); vQ.x*=fl; }
  vec3 w=p+R*vQ.x*s+U*vQ.y*L; vW=w; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
  vO=vec3(mod(c3.x,4.),floor(c3.x*.25),c3.x<7.5?1.+c3.y*60.:0.);
  bool mist=c3.x>11.5; vM=vec4(lod,al,mist?1.:0.,x); vP=vec4(c3.w,s,fl,mist?max(s*.8,.2):s*.6+.05);
  vSun=uSunColor*c4.y*cloudSun(p)*c4.x; vAmb=uSkyAmbient*(.55+.45*c4.x)+lamps(p);
  vL=vec3(dot(uSunDir,R)*fl,dot(uSunDir,U),dot(uSunDir,F));
  vI=applyAerial(vec3(0.),uCamPos,p); vT=applyAerial(vec3(1.),uCamPos,p)-vI;
}`;
export const CLUMP_FS = /* glsl */`${FS_COMMON}${DRY}
uniform sampler2D uClump; in vec2 vQ; in vec3 vW; flat in vec4 vM; flat in vec4 vP; flat in vec3 vSun,vAmb,vI,vT,vL; flat in vec3 vO;
vec4 T(vec2 q,float l){ return textureLod(uClump,(vO.xy+clamp(q*.5+.5,.004,.996))*.25,l); }
void main(){
  vec2 q=vec2(vQ.x*vP.z,vQ.y); if(vO.z>0.){ q.x+=.10*sin(q.y*2.3+vO.z)+.06*sin(q.y*5.7+vO.z*2.7); if(abs(q.x)>1.) discard; } /* each finger bends its own way */ vec4 A=T(q,vM.x); if(A.r<.004) discard; float x=vM.w; bool mist=vM.z>.5;
  float er=mist?0.:pow(x,2.7)*.98-.11+x*.10; float a=A.r*smoothstep(er-.10,er+.10,A.g); a*=vM.y*(mist?smoothstep(0.,.12,x)*(1.-x)*(1.-x*.6):smoothstep(1.,.82,x));
  if(a<.003) discard;
  float bl=max(vM.x,4.3); float d0=T(q,bl).r, d1=T(q+vL.xy*.16,bl).r, d2=T(q+vL.xy*.38,bl).r; float occ=exp(-(d1*1.0+d2*1.1)*1.05);
  float up=T(q+vec2(0.,.2),bl).r; float mu=max(-vL.z,0.);
  vec3 S=vSun*.3183; vec3 c; 
  if(mist) c=S*(.42+.35*occ+3.4*pow(mu,9.)+.5*mu)+vAmb*.72;
  else { float lum=.80+.35*A.b; c=(S*(.20+1.0*occ+.55*mu*mu*(1.-.45*d0)+2.6*pow(mu,8.)*(1.-d0*.75))+vAmb*(.55+.38*(1.-up)))*lum*1.16; }
  c*=vec3(.95,.985,1.); float vz=dot(vW-uCamPos,uCamFwd);
  a*=softFade(vz,vP.w)*(mist?smoothstep(-.1,.8,(vW.y-vP.x)/max(vP.y,.05)):smoothstep(-.35,.25,(vW.y-vP.x)/max(vP.y,.05))); a*=dryBoat(vW); if(a<.003) discard;
  o=vec4((min(c,vec3(45.))*vT+vI)*a,a);
}`;
// ---- drops -----------------------------------------------------------------------------------------------------------
// d0 P,T | d1 V,life | d2 ring radius, random speed, ring speed, emission time | d3 line extent, drop radius | d4 waterY,seed,alpha,sun | d5 lowest speed factor, wind, light, streak
export const DROP_VS = /* glsl */`${VS_COMMON}${DRY}
in vec2 corner; in vec4 d0,d1,d2,d3,d4,d5; out vec2 vQ; out float vZ; flat out vec4 vC; flat out vec3 vS;
vec3 h3(float n){ vec3 p=fract(vec3(n)*vec3(.1031,.1030,.0973)); p+=dot(p,p.yzx+33.33); return fract((p.xxy+p.yzz)*p.zyx); }
void main(){
  gl_Position=vec4(2.,2.,2.,1.); vQ=corner; vZ=0.; vC=vec4(0.); vS=vec3(0.); float T=uNow-d0.w; if(T<0.||T>=d1.w+d2.w) return;
  float id=float(gl_VertexID/4)+d4.y*4096.; vec3 a=h3(id),b=h3(id+517.3),c=h3(id+911.7); float t=T-d2.w*a.x; if(t<0.||t>d1.w) return;
  float ph=a.y*6.28318; vec3 rg=vec3(cos(ph),0.,sin(ph)); vec3 rn=(b*2.-1.); rn*=inversesqrt(dot(rn,rn)+.05)*c.x;
  float r=d3.w*(.22+.95*pow(c.y,6.)+.45*c.z*c.z); float k=clamp(.0035/r,.05,3.);
  vec3 P=d0.xyz+d3.xyz*(b.x-.5)+rg*d2.x*(.8+.3*c.z), V=d1.xyz*mix(d5.x,1.,a.z)+rg*d2.z*(.45+.8*b.z)+rn*d2.y; vec3 w=uWindV*d5.y,v;
  vec3 p=bal(P,V,t,k,w,9.81,v); float al=d4.z, imp=0.;
  if(p.y<d4.x&&v.y<0.){ // landed: a tiny crown for a moment
    float tl=t; for(int i=0;i<4;i++){ vec3 q=bal(P,V,tl,k,w,9.81,v); tl-=(q.y-d4.x)/min(v.y,-.3); } float s=t-tl, lf=.10+min(r*4.,.35); if(s<0.||s>lf||tl<0.) return;
    p=bal(P,V,tl,k,w,9.81,v); p.y=d4.x; imp=s/lf; r=min(r*(1.6+3.4*sqrt(imp)),.05+r*2.); al*=(1.-imp)*.75; v=vec3(0.); }
  vec3 toC=uCamPos-p; float dist=length(toC); vec3 F=toC/max(dist,1e-3); float pm=projectionMatrix[1][1]*uResolution.y*.5/max(dist,.1);
  float wd=r; { float big=wd*pm; if(big>3.) wd*=(3.+(big-3.)*.35)/big; al*=clamp(1.-(big-4.)/7.,0.,1.); } /* a drop right in front of the eye is out of focus: gone */ if(wd*pm<.7){ float nw=.7/pm; al*=wd/nw; wd=nw; } al*=dryBoat(p); if(al<.015) return; al*=smoothstep(.25,1.1,dist);
  vec3 cu=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); vec3 pv=v-F*dot(v,F); float sp=length(pv); vec3 ax=sp>.2?pv/sp:cu; vec3 sd=normalize(cross(ax,F)); float L=wd+sp*(.010+d5.w*min(t,.6)); L=min(L,max(wd*5.,12./pm)); /* never a long solid dash */
  al*=sqrt(clamp(2.5*wd/L,.08,1.)); // a fast drop is a faint streak, not a bright dash
  if(imp>0.){ L=wd*(.9-.5*imp); p.y+=L*.6; }
  vec3 q=p+sd*corner.x*wd+ax*corner.y*L; gl_Position=projectionMatrix*viewMatrix*vec4(q,1.); vZ=-(viewMatrix*vec4(q,1.)).z;
  float mu=max(dot(-F,uSunDir),0.); float gl=pow(c.x,14.)*5.; vec3 S=uSunColor*.3183*d4.w*cloudSun(p)*d5.z; vec3 lit=S*(.75+3.2*pow(mu,8.)+gl)+uSkyAmbient*.72+lamps(p);
  vec3 I=applyAerial(vec3(0.),uCamPos,p),Tr=applyAerial(vec3(1.),uCamPos,p)-I; vC=vec4(lit*vec3(.94,.98,1.)*Tr+I,al); vS=vec3(imp>0.?-1.:L/wd,wd*pm,id);
}`;
export const DROP_FS = /* glsl */`${FS_COMMON}
in vec2 vQ; in float vZ; flat in vec4 vC; flat in vec3 vS;
void main(){
  if(vS.x<0.){ // crown of a landing drop: a few spikes standing on the surface
    float x=vQ.x,y=vQ.y*.5+.5,h=.35+.6*abs(sin(x*5.+vS.z*2.1)*sin(x*3.1+vS.z)); float a=smoothstep(h,h*.25,y)*smoothstep(1.,.55,abs(x)*(1.25-.35*y))*vC.a*softFade(vZ,.1); if(a<.004) discard; o=vec4(vC.rgb*a,a); return; }
  vec2 q=vec2(vQ.x,vQ.y*vS.x); float cy=max(abs(q.y)-(vS.x-1.),0.); float big=smoothstep(2.5,8.,vS.y);
  float wob=1.-big*.22*(sin(q.y*2.3+vS.z)*.5+sin(q.y*5.1+q.x*2.+vS.z*1.7)*.5+.6); float r=length(vec2(q.x/wob,cy)); float a=smoothstep(1.,mix(.25,.8,big),r);
  float rim=smoothstep(.35,.9,r); a*=mix(.95,mix(.42,.9,rim),big*.8); a*=vC.a*softFade(vZ,.12); if(a<.004) discard;
  float hi=big*smoothstep(.35,.1,length(vec2(q.x+.3,cy-.3)))*.6; o=vec4(vC.rgb*mix(1.,.8+.4*rim+hi,big)*a,a); }`;
// ---- bakes -----------------------------------------------------------------------------------------------------------
export const BAKE_VS = 'out vec2 vUv; void main(){vUv=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
const BAKE_NOISE = /* glsl */`precision highp float; in vec2 vUv; layout(location=0) out vec4 o;
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 h2(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float pn(vec2 p,vec2 P,float s){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 #define H(a,b) h1(mod(i+vec2(a,b),P)+s)
 return mix(mix(H(0,0),H(1,0),f.x),mix(H(0,1),H(1,1),f.x),f.y);}
`;
// R: distance from the ligament net (0 on a strand), G: beads, B: flow streaks, A: slow variation. Tiles, 8 x 8 cells.
export const NET_FS = /* glsl */`${BAKE_NOISE}
void main(){ vec2 p=vUv*8.; vec2 w=vec2(pn(vUv*16.,vec2(16.),3.)+.5*pn(vUv*32.,vec2(32.),5.),pn(vUv*16.,vec2(16.),7.)+.5*pn(vUv*32.,vec2(32.),9.))-.75; p+=w*.55;
  vec2 i=floor(p),f=fract(p); float a=9.,b=9.; for(int n=0;n<25;n++){ vec2 g=vec2(float(n-(n/5)*5-2),float(n/5-2)); vec2 d=g+h2(mod(i+g,8.)+11.)-f; float l=length(d); if(l<a){b=a;a=l;}else if(l<b)b=l; }
  float net=clamp((b-a)/.62,0.,1.);
  float bead=pn(vUv*64.,vec2(64.),21.)*.6+pn(vUv*128.,vec2(128.),23.)*.4;
  float st=pn(vUv*vec2(72.,9.),vec2(72.,9.),31.)*.5+pn(vUv*vec2(144.,24.),vec2(144.,24.),33.)*.3+pn(vUv*vec2(32.),vec2(32.),35.)*.2;
  float lo=pn(vUv*5.,vec2(5.),41.)*.65+pn(vUv*11.,vec2(11.),43.)*.35; o=vec4(net,bead,st,lo); }`;
// 4 x 4 tiles of 512 px. 0-7 flung fingers (head up), 8-11 bursts, 12-15 mist. R: coverage, G: erosion order, B: brightness
// First pass: where the water is in each tile (0..1 = -1.5..1.5). Kept apart so the second pass compiles fast.
const FB = /* glsl */`float S; float vn(vec2 p){return pn(p,vec2(4096.),S*13.);} float fb(vec2 p){return vn(p)*.5+vn(p*2.1+3.)*.25+vn(p*4.3+7.)*.15+vn(p*8.7+1.)*.1;}`;
export const ENV_FS = /* glsl */`${BAKE_NOISE}${FB}
void main(){ vec2 g=vUv*4.,c=floor(g),p=(fract(g)*2.-1.); float id=c.y*4.+c.x; S=id*3.7+1.;
  float y=p.y*.5+.5; float x=p.x+(fb(vec2(p.y*1.6+S,S))-.5)*.5*(1.-y*.5); float w=mix(.62,.10,pow(y,1.3))*smoothstep(1.02,.86,y)*smoothstep(-.02,.22,y); float s=fb(vec2(p.x*7.+S*3.,p.y*1.5+S)); float a=(1.-abs(x)/max(w,.01))*.8+(s-.5)*2.1-(1.-y)*.35;
  float r=length(p); vec2 u=p/max(r,.01); s=fb(u*2.6+S)*.6+fb(p*2.4+S)*.4; float b=1.-r*1.75+(s-.5)*1.9; o=vec4(clamp((id<7.5?a:b)/3.+.5,0.,1.),0.,0.,1.); }`;
export const CLUMP_BAKE_FS = /* glsl */`${BAKE_NOISE}${FB}
uniform sampler2D uEnvT; vec2 C; float env(vec2 p){ return textureLod(uEnvT,(C+clamp(p*.5+.5,.002,.998))*.25,0.).r*3.-1.5; }
void main(){ vec2 g=vUv*4.,c=floor(g),p=(fract(g)*2.-1.); C=c; float id=c.y*4.+c.x; S=id*3.7+1.; bool fg=id<7.5; float r=length(p);
  float edge=smoothstep(1.,.86,max(abs(p.x),abs(p.y)));
  vec2 mq=p+(vec2(fb(p*1.3+S),fb(p*1.3-S))-.5)*.9; float md=smoothstep(1.,.05,length(mq))*(.25+1.1*fb(mq*2.2+S*2.)); md=smoothstep(.0,1.15,md); float gr=.82+.36*vn(p*90.); vec4 mist=vec4(clamp(md*gr*.75,0.,1.)*smoothstep(1.,.75,r)*edge,.5,.6,1.);
  float d=env(p); vec2 st=fg?vec2(1.,.28):vec2(1.); float big=fb(p*st*9.+S), fine=fb(p*st*26.+S*2.);
  float body=smoothstep(.05,.95,d+(big-.5)*1.3+(fine-.5)*.7)*(.55+.6*fine);
  float rg=1.-abs(fb(p*st*7.+S*5.)*2.-1.)*7.; float rg2=1.-abs(fb(p.yx*st.yx*11.+S*9.)*2.-1.)*7.; float fil=max(smoothstep(.1,.7,rg),smoothstep(.1,.7,rg2)*.8)*smoothstep(-.45,.15,d);
  float cov=max(body,fil*.8), ord=clamp(.10+.75*fine+.35*(big-.5)+.12*body,0.,1.), lum=mix(.45,.9,fine); float sy=fg?.75:1.;
  for(int n=0;n<36;n++){ int k=n/9, m9=n-k*9; float f=13.*pow(1.9,float(k)); vec2 of=vec2(S*float(k+3)); vec2 q=p*f*vec2(1.,sy)+of; vec2 e=floor(q)+vec2(float(m9-(m9/3)*3-1),float(m9/3-1));
    vec2 ctr=e+.2+.6*h2(e+S*5.); float dn=env((ctr-of)/(f*vec2(1.,sy))); float z=h1(e+S*9.); float rr=.12+.30*h1(e+77.)*h1(e+31.); float m=smoothstep(rr,rr*.35,length((q-ctr)*vec2(1.,fg?.7:1.)))*step(z,smoothstep(-1.05,.4,dn)*.75);
    if(m>cov){ cov=m; ord=.25+.75*h1(e+S+3.); lum=.95; } }
  o=id>11.5?mist:vec4(clamp(cov,0.,1.)*edge*smoothstep(1.15,.95,r),ord,lum,1.); }`;
