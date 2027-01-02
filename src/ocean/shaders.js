// All ocean GLSL (GLSL ES 3.00).
import { NOISE_GLSL, AERIAL_GLSL, DEPTH_GLSL } from '../core/glsl.js';
import { CLOUD_SHADOW_GLSL } from '../sky/clouds.js';
import { LENGTHS, CUTS, W0, LOOP } from './spectrum.js';
import { WAVES_GLSL } from './waves.js';
import { RAYS_GLSL } from './rays.js';
import { DRY_GLSL, DRYN, LIPN } from './dryAtlas.js';
const f = x => { const s = String(x); return /[.e]/.test(s) ? s : s + '.0'; };

export const FS_VERT = /* glsl */`out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;

const LEN = `const vec4 LEN=vec4(${LENGTHS.map(f).join(',')});\n`;
const HEAD = `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; precision highp sampler3D;\n`;

// spectrum(t): eight real fields packed in four complex numbers
export const EVOLVE = HEAD + /* glsl */`
layout(location=0) out vec4 oA; layout(location=1) out vec4 oB;
uniform sampler2D uH0, uH0b; uniform vec4 uT; /* wave time / LOOP per cascade */ uniform float uMix; ${LEN}
vec2 I(vec2 a){return vec2(-a.y,a.x);}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy), t=p/256, q=p-t*256; int c=t.x+2*t.y;
  vec4 h0=mix(texelFetch(uH0,p,0),texelFetch(uH0b,p,0),uMix);
  if(h0==vec4(0.)){oA=vec4(0.);oB=vec4(0.);return;}
  vec2 n=vec2(q); n-=256.*step(128.,n); vec2 k=n*6.28318530718/LEN[c]; float kl=length(k);
  float w=max(1.,floor(sqrt(9.81*kl+7.3e-5*kl*kl*kl)/${f(W0)}+.5)); // integer multiple of the base frequency
  float ph=6.28318530718*fract(w*uT[c]); float cs=cos(ph), sn=sin(ph);
  vec2 h=vec2(h0.x*cs+h0.y*sn, h0.y*cs-h0.x*sn)+vec2(h0.z*cs-h0.w*sn, h0.w*cs+h0.z*sn);
  vec2 kn=k/kl; vec2 ih=I(h);
  vec2 dx=ih*kn.x, dz=ih*kn.y;
  vec2 hx=ih*k.x, hz=ih*k.y; vec2 dxx=-h*k.x*kn.x, dzz=-h*k.y*kn.y, dxz=-h*k.x*kn.y; // horizontal gain is applied at look-up
  oA=vec4(h+I(dx), dz+I(hx)); oB=vec4(hz+I(dxx), dzz+I(dxz));
}`;

/** Highest wavenumber index in use per cascade: rows and columns between BAND and 256-BAND of the spectrum are always empty. */
export const BAND = LENGTHS.map((L, c) => Math.min(127, Math.floor(L / CUTS[c]) + 1));
// one Stockham pass of radix R (define), axis AX (define). BANDED: first pass along an axis, reads only inputs inside the band (the others are empty, or stale where nothing is drawn)
export const FFTR = HEAD + /* glsl */`
layout(location=0) out vec4 oA; uniform sampler2D uA;
#ifdef TWO
layout(location=1) out vec4 oB; uniform sampler2D uB;
#endif
uniform ivec2 uP; /* Ns, N */ uniform float uSign;
vec4 cm(vec4 a, vec2 w){return vec4(a.x*w.x-a.y*w.y,a.x*w.y+a.y*w.x,a.z*w.x-a.w*w.y,a.z*w.y+a.w*w.x);}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); int c=p[AX], base=c/uP.y*uP.y, o=c-base, m=uP.x*R, w=o%m, j=o/m*uP.x+w%uP.x, q=uP.y/R;
  float a=uSign*6.28318530718*float(w)/float(m); vec2 w1=vec2(cos(a),sin(a)), z=vec2(1.,0.); ivec2 s=p; vec4 A=vec4(0.), B=vec4(0.);
#ifdef BANDED
  const int BD[4]=int[4](${BAND.join(',')}); int M=BD[p.x/uP.y+2*(p.y/uP.y)];
#endif
  for(int r=0;r<R;r++){ int i=j+r*q;
#ifdef BANDED
    if(i<=M||i>=uP.y-M)
#endif
    { s[AX]=base+i; A+=cm(texelFetch(uA,s,0),z);
#ifdef TWO
      B+=cm(texelFetch(uB,s,0),z);
#endif
    }
    z=vec2(z.x*w1.x-z.y*w1.y,z.x*w1.y+z.y*w1.x); }
  oA=A;
#ifdef TWO
  oB=B;
#endif
}`;

// atlas tile -> array layer, plus slope second moments and accumulated whitecap foam
export const RESOLVE = HEAD + /* glsl */`
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
uniform sampler2D uA, uB; uniform sampler2DArray uPrev; uniform int uLayer; uniform vec2 uFoam; /* 1-J where foam starts / full */ uniform float uDecay, uMix, uL; /* mix: diffusion this step, 0 while paused */
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy), q=p+ivec2(uLayer&1,uLayer>>1)*256;
  vec4 a=texelFetch(uA,q,0), b=texelFetch(uB,q,0);
  o0=vec4(a.y,a.x,a.z,b.w); o1=vec4(a.w,b.x,b.y,b.z);
  float J=(1.+uL*b.y)*(1.+uL*b.z)-uL*uL*b.w*b.w;
  ivec3 r=ivec3(p,uLayer);
  float old=texelFetch(uPrev,r,0).w*(1.-uMix)+.25*uMix*(texelFetch(uPrev,ivec3((p+ivec2(1,0))&255,uLayer),0).w+texelFetch(uPrev,ivec3((p+ivec2(255,0))&255,uLayer),0).w+texelFetch(uPrev,ivec3((p+ivec2(0,1))&255,uLayer),0).w+texelFetch(uPrev,ivec3((p+ivec2(0,255))&255,uLayer),0).w);
  if(!(old<4.)) old=0.; float src=smoothstep(uFoam.x,uFoam.y,1.-J);
  o2=vec4(a.w*a.w,b.x*b.x,a.w*b.x,max(old*uDecay,src));
}`;

// Nearest distance in blocks of 16 x 16 pixels of the picture (x), and the nearest in the same or any higher block within 1, 5 and 15 columns (y, z, w): lets reflections skip empty picture
const MIN16 = (z) => HEAD + (z ? DEPTH_GLSL : '') + `layout(location=0) out vec4 o; uniform sampler2D uA;
#define F(i,j) texelFetch(uA,min(p+ivec2(i,j),e),0).r
#define Q(j) min(min(F(0,j),F(1,j)),min(F(2,j),F(3,j)))
void main(){ ivec2 e=textureSize(uA,0)-1, p=ivec2(gl_FragCoord.xy)*4; float d=min(min(Q(0),Q(1)),min(Q(2),Q(3))); o=vec4(${z ? 'viewZ(d)' : 'd'}); }`;
export const HIZ = [MIN16(true), MIN16(false),
  HEAD + `layout(location=0) out vec4 o; uniform sampler2D uA; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); int h=textureSize(uA,0).y; float a=texelFetch(uA,p,0).x, m=a; for(int y=p.y+1;y<h;y+=4) m=min(m,min(min(texelFetch(uA,ivec2(p.x,y),0).x,texelFetch(uA,ivec2(p.x,min(y+1,h-1)),0).x),min(texelFetch(uA,ivec2(p.x,min(y+2,h-1)),0).x,texelFetch(uA,ivec2(p.x,min(y+3,h-1)),0).x))); o=vec4(a,m,m,m); }`,
  HEAD + `layout(location=0) out vec4 o; uniform sampler2D uA;
#define F(i) texelFetch(uA,ivec2(clamp(p.x+(i),0,w),p.y),0).y
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); int w=textureSize(uA,0).x-1; vec2 c=texelFetch(uA,p,0).xy; vec3 m; m.x=min(c.y,min(F(-1),F(1))); m.y=min(m.x,min(min(min(F(-5),F(-4)),min(F(-3),F(-2))),min(min(F(2),F(3)),min(F(4),F(5))))); m.z=m.y; for(int i=6;i<=15;i+=2) m.z=min(m.z,min(min(F(i),F(i+1)),min(F(-i),F(-i-1)))); o=vec4(c.x,m); }`];
export const COPY = HEAD + `layout(location=0) out vec4 o; uniform sampler2D uA; in vec2 vUv; void main(){o=texture(uA,vUv);}`;

// ---------- interactive window (toroidal: texel = world position modulo W) ----------
export const WINDOW = /* glsl */`
uniform vec4 uWin, uWin2; /* centre x,z, W, 1/W ; the fine window */
float winFade2(vec2 x){ vec2 a=abs(x-uWin2.xy)*uWin2.w; return smoothstep(.49,.36,max(a.x,a.y)); }
vec2 winLocal(vec2 uv){ vec2 d=uv*uWin.z-uWin.xy; return d-uWin.z*floor(d*uWin.w+.5); }     // texel uv -> metres from centre
float winFade(vec2 l){ vec2 a=abs(l)*uWin.w; return smoothstep(.495,.42,max(a.x,a.y)); }
`;
// exact deep-water propagation of (height, vertical velocity) by dt
export const RIP_PROP = HEAD + /* glsl */`
layout(location=0) out vec4 o; uniform sampler2D uA; uniform float uDt, uW; uniform int uN;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy), q=(ivec2(uN)-p)%uN; vec2 a=texelFetch(uA,p,0).xy, b=texelFetch(uA,q,0).xy; b.y=-b.y;
  vec2 h=.5*(a+b), d=.5*(a-b), v=vec2(d.y,-d.x);
  vec2 n=vec2(p); n-=float(uN)*step(float(uN/2),n); float k=length(n)*6.28318530718/uW;
  if(k==0.){o=vec4(0.);return;}
  float w=sqrt(9.81*k), c=cos(w*uDt), s=sin(w*uDt), damp=exp(-uDt*(.035+.012*k*k))/float(uN*uN);
  float kN=k*uW/(3.14159*float(uN)); damp*=1.-.5*smoothstep(.6,1.,kN);
  vec2 h2=(h*c+v*(s/w))*damp, v2=(v*c-h*(w*s))*damp;
  o=vec4(h2.x-v2.y,h2.y+v2.x,0.,0.);
}`;
export const RIP_OUT = HEAD + /* glsl */`
layout(location=0) out vec4 o; uniform sampler2D uA; uniform int uN; uniform float uW;
float h(ivec2 p){return texelFetch(uA,(p+uN)%uN,0).x;}
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); float e=.5*float(uN)/uW, c=h(p), r=h(p+ivec2(1,0)), l=h(p-ivec2(1,0)), t=h(p+ivec2(0,1)), b=h(p-ivec2(0,1));
  o=vec4(c,(r-l)*e,(t-b)*e,(r+l+t+b-4.*c)*4.*e*e); }`;
// instanced stamps. aA: x,z,len,wid (half sizes) aB: dirx,dirz,amount,kind
export const STAMP_VERT = WINDOW + /* glsl */`
in vec4 aA; in vec4 aB; in vec2 aC; out vec2 vQ; flat out vec4 vB; flat out vec2 vC; out vec2 vP;
void main(){ vQ=position.xy; vB=aB; vC=aC; vec2 d=aB.xy, l=(d*position.x*aA.z+vec2(-d.y,d.x)*position.y*aA.w)*2.5; vP=aA.xy+l; gl_Position=vec4((aA.xy+l)*uWin.w*2.-1.,0.,1.); }`;
export const STAMP_RIP = HEAD + /* glsl */`layout(location=0) out vec4 o; in vec2 vQ; flat in vec4 vB; flat in vec2 vC;
void main(){ float r=dot(vQ,vQ)*6.25; float g=exp(-r)*(vB.w>1.5?1.:1.-r); o=vec4(vB.w<.5||vB.w>1.5?vec2(g*vB.z,0.):vec2(0.,g*vB.z),0.,0.); }`;
export const STAMP_FOAM = HEAD + NOISE_GLSL + /* glsl */`layout(location=0) out vec4 o; in vec2 vQ; in vec2 vP; flat in vec4 vB; flat in vec2 vC; uniform float uT;
void main(){ vec2 q=vQ*2.5; float r=dot(q,q), n=vnoise(vP*1.3+uT*3.)*.6+vnoise(vP*3.1-uT*5.)*.4; float g=exp(-r*1.1);
  float edge=smoothstep(.12,.62,g*(.45+n)); o=vec4(edge*vC.x*(.35+1.3*n),g*vC.y,0.,0.); }`; // stamps add; the whitecap channels stay untouched

// tileable foam structure: R lace (bright = last to dissolve), G bubbles, B broad noise, A second lace
export const FOAM_TEX = HEAD + /* glsl */`layout(location=0) out vec4 o; in vec2 vUv;
vec2 h2(vec2 p,float P){p=mod(p,P);vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)+P*.013);a+=dot(a,a.yzx+33.33);return fract((a.xx+a.yz)*a.zy);}
float vn(vec2 p,float P){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h2(i,P).x,h2(i+vec2(1,0),P).x,f.x),mix(h2(i+vec2(0,1),P).x,h2(i+vec2(1,1),P).x,f.x),f.y);}
float fb(vec2 u,float P){float s=0.,a=.5;for(int i=0;i<6;i++){s+=a*vn(u*P,P);P*=2.;a*=.5;}return s;}
vec2 vor(vec2 p,float P){vec2 i=floor(p),f=fract(p);float a=9.,b=9.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y);vec2 r=g+h2(i+g,P)-f;float d=dot(r,r);if(d<a){b=a;a=d;}else if(d<b)b=d;}return sqrt(vec2(a,b));}
float lace(vec2 u,float P){float s=0.,w=0.,a=1.;for(int i=0;i<4;i++){vec2 v=vor(u*P,P);float e=1.-smoothstep(0.,.55,v.y-v.x);s+=a*e;w+=a;P*=2.;a*=.62;}return s/w;}
void main(){ vec2 w=vec2(fb(vUv,5.),fb(vUv+.37,5.))-.5; vec2 u=vUv+w*.13; vec2 u2=vUv+w.yx*.16+.5;
  float n=fb(vUv+.71,4.), m=fb(vUv+w*.1+.13,12.);
  float a=lace(u,7.), b=lace(u2,5.);
  a=clamp(pow(a,.9)*1.15+(n-.5)*.95-.02,0.,1.); b=clamp(pow(b,.9)*1.15+(m-.5)*.7,0.,1.);
  vec2 bb=vor(vUv*96.,96.),b2=vor(vUv*160.,160.); float bub=.5*smoothstep(.0,.5,bb.y-bb.x)+.5*smoothstep(0.,.5,b2.y-b2.x);
  o=vec4(a,bub,clamp((fb(vUv+.2,3.)-.5)*1.7+.5,0.,1.),b); }`;

// ---------- shared by surface vertex/fragment, foam update and the agreement test ----------
export const COMMON = LEN + WINDOW + /* glsl */`
uniform sampler2D uTerrain; uniform vec4 uTerrA; /* originX, originZ, 1/size, on */ uniform vec2 uTerrB; /* scale, bias */
uniform float uSurf; uniform float uTime;
// look-up time controls of the weather sea: tile coordinates = x*uInvL+off, height gain, slope gain, horizontal gain; crest sharpening; group phases
uniform vec4 uInvL, uOffX, uOffZ, uGain, uGs, uLam; uniform float uSharp; uniform vec2 uGrp;
#define CUV(x,c,i) vec3((x)*uInvL.c+vec2(uOffX.c,uOffZ.c)+.5/256.,i)
float seaDepth(vec2 x){ if(uTerrA.w<.5) return 1e4; return -(textureLod(uTerrain,clamp((x-uTerrA.xy)*uTerrA.z,0.,1.),0.).r*uTerrB.x+uTerrB.y); }
vec4 depthGain(float d){ return d<=0.?vec4(0.):vec4(tanh(min(.07*d,9.)),tanh(min(.45*d,9.)),smoothstep(0.,.5,d),smoothstep(0.,.25,d)); }
float surfPhase(float d, vec2 x){ return 14.3*sqrt(max(d,0.))+.8976*uTime+1.6*sin(x.x*.021+x.y*.013)+1.1*sin(x.y*.037-x.x*.009); }
float surfAmp(float d){ return uSurf*smoothstep(0.,.45,d)*smoothstep(2.6,1.,d); }
float surfH(float d, vec2 x){ float c=.5+.5*cos(surfPhase(d,x)); return surfAmp(d)*(c*c*c-.31); }
${WAVES_GLSL}
float groupE(vec2 x){ float e=1.+.17*sin(.0047*x.x+.0031*x.y-uGrp.x)+.17*sin(-.0029*x.x+.0056*x.y+uGrp.y);
#ifndef LITE
  if(uWvF>0) e*=wvCalm(x);
#endif
  return e; }
`;
// before each propagation: absorb at the window edge, mirror the field just inside solid edges (shore, resting hulls) so waves bounce off them
export const RIP_MASK = HEAD + COMMON + /* glsl */`
layout(location=0) out vec4 o; in vec2 vUv; uniform sampler2D uA; uniform float uSolid[${DRYN}]; uniform float uRefl;
${DRY_GLSL}
float solid(vec2 p){ float k=uTerrA.w>.5?1.-smoothstep(.0,.25,seaDepth(p)):0.;
  for(int i=0;i<uDryN;i++) if(uSolid[i]>0.) k=max(k,uSolid[i]*step(.5,dryAt(i,vec3(p.x,.4,p.y)))); return k; }
void main(){ vec2 l=winLocal(vUv), a=abs(l)*uWin.w, w=l+uWin.xy; float m=1.-.25*smoothstep(.40,.48,max(a.x,a.y)); m*=step(max(a.x,a.y),.492); ivec2 p=ivec2(gl_FragCoord.xy); vec2 h=texelFetch(uA,p,0).xy;
  float k=solid(w); if(k>0.){ float e=uWin.z/float(textureSize(uA,0).x); vec2 best=vec2(0.); float bd=9.; // nearest open cell in 8 directions, then its mirror image
    for(int i=0;i<8;i++){ float an=float(i)*.785398; vec2 d=vec2(cos(an),sin(an)); for(int j=1;j<=4;j++){ if(float(j)>=bd) break; if(solid(w+d*e*float(j))<.5){ bd=float(j); best=d; } } }
    vec2 g=bd<8.?textureLod(uA,vUv+best*(2.*bd-1.)/float(textureSize(uA,0).x),0.).xy:vec2(0.); h=mix(h,g*uRefl,k); } // a full mirror image (1.) feeds energy in on every tick and explodes beside big hulls
  if(!(abs(h.x)+abs(h.y)<1e6)) h=vec2(0.); h*=vec2(min(1.,12./max(abs(h.x),1e-3)),min(1.,25./max(abs(h.y),1e-3))); // last resort: no wall of water, no NaN
  o=vec4(h*m,0.,1.); }`;

// interactive foam window. r,g: wash and aerated water (world space); b,a: fresh and ageing whitecaps (undisplaced coordinates, so they ride the waves)
export const FOAM_UPD = HEAD + NOISE_GLSL + COMMON + /* glsl */`
layout(location=0) out vec4 o; in vec2 vUv; uniform sampler2D uA; uniform sampler2DArray uDeriv, uRip; uniform float uDt, uT; uniform vec2 uRipOn; uniform vec4 uWc; /* 1-J start, full, wind, on */ uniform vec4 uWindV;
vec2 curl(vec2 p){ const float e=.35; float a=vnoise(p+vec2(0,e)),b=vnoise(p-vec2(0,e)),c=vnoise(p+vec2(e,0)),d=vnoise(p-vec2(e,0)); return vec2(a-b,d-c)/(2.*e); }
void main(){
  vec2 l=winLocal(vUv), w=l+uWin.xy; float px=1./float(textureSize(uA,0).x), wf=winFade(l);
  vec4 c0=textureLod(uA,vUv,0.); float near=c0.y;
  vec2 vel=vec2(0.); if(near>.004){ vel=(curl(w*.42+vec2(0.,uT*.23))*1.0+curl(w*.13-uT*.05)*1.3)*min(near*1.6,1.);
    vec2 gr=vec2(textureLod(uA,vUv+vec2(3.*px,0.),2.).y-textureLod(uA,vUv-vec2(3.*px,0.),2.).y,textureLod(uA,vUv+vec2(0.,3.*px),2.).y-textureLod(uA,vUv-vec2(0.,3.*px),2.).y); vel-=gr*min(1.,1.3/max(length(gr)*3.,1e-3))*3.; } // churned water spreads outward
  vec2 u=vUv-vel*uDt*uWin.w;
  vec2 c=textureLod(uA,u,0.).xy, n=.25*(textureLod(uA,u+vec2(px,0),0.).xy+textureLod(uA,u-vec2(px,0),0.).xy+textureLod(uA,u+vec2(0,px),0.).xy+textureLod(uA,u-vec2(0,px),0.).xy);
  c=mix(c,n,min(vec2(.5),uDt*vec2(.35,1.1)));
  c.x*=exp(-uDt*mix(.10,.045,min(c.x,1.))); c.y*=exp(-uDt*.05); c=max(c-uDt*vec2(.004,.0012),0.); c*=exp(-uDt*3.*smoothstep(.39,.48,max(abs(l.x),abs(l.y))*uWin.w)); /* gone before the border of the window cuts it */
  if(uRipOn.x>.5){ vec4 r=textureLod(uRip,vec3(vUv,0.),0.); float st=smoothstep(.22,.55,length(r.yz))*step(r.w,0.); c.x+=st*uDt*2.2; c.y+=st*uDt*.5; }
  // whitecaps: where the combined surface compresses past breaking
  float dep=seaDepth(w), E=groupE(w); vec4 g=depthGain(dep)*uGs*uLam*vec4(E,E,E,1.);
  vec2 J=textureLod(uDeriv,CUV(w,x,0.),0.).zw*g.x+textureLod(uDeriv,CUV(w,y,1.),0.).zw*g.y+textureLod(uDeriv,CUV(w,z,2.),0.).zw*g.z+textureLod(uDeriv,CUV(w,w,3.),1.).zw*g.w;
  float br=smoothstep(uWc.x,uWc.y,1.-(1.+J.x)*(1.+J.y));
  vec2 wd=uWindV.xy*px, cr=vec2(-wd.y,wd.x);
  float fr=max(c0.z*exp(-uDt*1.05),br);
  vec4 s1=textureLod(uA,vUv-wd*1.7,0.), s2=textureLod(uA,vUv+wd*1.7,0.), s3=textureLod(uA,vUv-wd*4.,0.), s4=textureLod(uA,vUv+cr,0.), s5=textureLod(uA,vUv-cr,0.);
  float str=min(.5,uDt*(.5+.10*uWc.z)); float old=mix(c0.w,(s1.w+s2.w+s3.w)*.29+(s4.w+s5.w)*.065,str);
  old=min(1.,old*exp(-uDt/(5.+.45*min(uWc.z,24.)))+max(c0.z,br)*uDt*mix(.75,.42,smoothstep(14.,28.,uWc.z)))*step(.0,dep)-uDt*.004;
  o=vec4(min(c,vec2(1.15,1.2)),fr,max(old,0.))*(wf/max(wf,1e-3)*step(max(abs(l.x),abs(l.y))*uWin.w,.49));
}`;

/** Displacement of the whole surface at the undisplaced point x. Used by the vertex shader and by the CPU/GPU agreement test. */
export const SEA_GLSL = /* glsl */`
uniform sampler2DArray uDisp, uRip; uniform vec2 uRipOn;
struct Wv { vec2 at, slope; vec4 q; float w; int i; }; // long waves here: where they were evaluated, slope, roller/trail/height, strength and index of the strongest
vec3 seaSurface(vec2 x, vec4 lod, float cell, bool fine, int mask, out vec4 info, out Wv wv){ // info: weather sea height, still depth, surf gate, unsharpened height
  float dep=seaDepth(x), E=groupE(x); vec4 g=depthGain(dep)*uGain*vec4(E,E,E,1.);
  vec3 a=textureLod(uDisp,CUV(x,x,0.),lod.x).xyz*g.x, b=textureLod(uDisp,CUV(x,y,1.),lod.y).xyz*g.y; a.xz*=uLam.x; b.xz*=uLam.y; vec3 D=a+b; float h=D.y; D.y+=uSharp*h*h;
#ifndef LITE
  { float ls=landShare(x,dep); if(ls>0.){ D*=1.-ls*step(dep,0.); vec4 f=depthGain(dep+max(landWater(x).x,0.)*ls)*uGain; g.zw=max(g.zw,f.zw); } } /* the small ripples run in the streets as well */
#endif
  if(fine&&cell<9.){ a=textureLod(uDisp,CUV(x,z,2.),lod.z).xyz*g.z; a.xz*=uLam.z; D+=a; if(cell<1.){ a=textureLod(uDisp,CUV(x,w,3.),lod.w).xyz*g.w; a.xz*=uLam.w; D+=a; } }
  float gate=0.;
  if(dep>0.&&dep<2.6){ vec2 gr=vec2(seaDepth(x+vec2(4,0))-seaDepth(x-vec2(4,0)),seaDepth(x+vec2(0,4))-seaDepth(x-vec2(0,4)))*.125; gate=smoothstep(.006,.02,length(gr)); D.y+=surfH(dep,x)*gate; }
  info=vec4(D.y,dep,gate,h); vec2 p=x+D.xz; wv=Wv(p,vec2(0.),vec4(0.),0.,-1);
#ifndef LITE
  if(uWvN>0&&mask!=0){ vec2 P,Px,Pz; vec4 q; int k; float w, e=clamp(cell*.7,.25,4.), h=wvAll(p,dep,mask,P,wv.q,wv.i,wv.w), hx=wvAll(p+vec2(e,0.),dep,mask,Px,q,k,w), hz=wvAll(p+vec2(0.,e),dep,mask,Pz,q,k,w);
    vec2 g=vec2(hx-h,hz-h)/e, a=(Px-P)/e, b=(Pz-P)/e; float A=1.+a.x, d=1.+b.y, det=max(A*d-a.y*b.x,.16); wv.slope=vec2(d*g.x-a.y*g.y,A*g.y-b.x*g.x)/det; wv.slope/=max(1.,length(wv.slope)*.4);
    D.y+=h; D.xz+=P; p+=P; }
#endif
  if(uRipOn.x>.5){ float fa=winFade(p-uWin.xy); if(fa>0.) D.y+=textureLod(uRip,vec3(p*uWin.w,0.),max(0.,log2(cell*uWin.w*512.))).x*fa*smoothstep(0.,.5,dep); }
  if(uRipOn.y>.5&&cell<2.){ float fa=winFade2(p); if(fa>0.) D.y+=textureLod(uRip,vec3(p*uWin2.w,1.),max(0.,log2(cell*uWin2.w*512.))).x*fa*smoothstep(0.,.5,dep); }
  return D;
}
`;

export const SURF_VERT = `precision highp sampler2D; precision highp sampler2DArray;\n` + COMMON + SEA_GLSL + /* glsl */`
uniform vec4 uOpenA, uOpenB, uOpenC; /* the open boat by the eye. A: middle x,z, heading; B: half length, half breadth, rim height, strength; C: rim slope along world x, z, depth of the well, narrowing of the bow */
/* water the boat pushes aside or a crest beside her may stand above her rail for a moment: it goes past along her side and never lies in the cockpit. What really comes aboard is the simulation's water */
float openBoat(vec3 p){ if(uOpenB.w<=0.) return p.y; vec2 d=p.xz-uOpenA.xy; vec2 q=vec2(dot(d,uOpenA.zw),dot(d,vec2(-uOpenA.w,uOpenA.z))); q=abs(q); q.y+=uOpenB.y*uOpenC.w*smoothstep(.45,1.,q.x/uOpenB.x)*step(0.,dot(d,uOpenA.zw)); float e=max(q.x-uOpenB.x,q.y-uOpenB.y); if(e>2.) return p.y;
  float top=uOpenB.z+dot(d,uOpenC.xy)-.12-uOpenC.z*smoothstep(-.05,-.5,e)+max(e,0.)*max(e,0.)*.9; return p.y-max(p.y-top,0.)*uOpenB.w*smoothstep(2.,1.1,e); }
uniform vec4 uLipA[${LIPN}], uLipB[${LIPN}]; uniform highp int uLipN; /* openings of rooms that are emptier than the sea: middle x, z, direction inwards | half width, height of the water inside, how much */
/* the sea slopes down at such an opening and goes under the water in the room */
float fallIn(inout vec3 p){ float k=0.; for(int i=0;i<uLipN;i++){ vec4 A=uLipA[i], B=uLipB[i]; vec2 d=p.xz-A.xy; float s=dot(d,A.zw), w=abs(dot(d,vec2(-A.w,A.z))); if(s<-.7||s>5.||w>B.x+3.1) continue; float y=B.y-.35, f=smoothstep(-.7,1.2,s)*step(y,p.y)*B.z; f*=smoothstep(B.x+.6,B.x,w-2.5*smoothstep(.1,.7,s)); k=max(k,f*min(1.,(p.y-y)/1.6)); p.y=mix(p.y,y,f); } return k; }
in vec4 aTile; /* x, z, size, bits: 0-11 which waves reach it, 12-23 which dry volumes touch it */ uniform vec3 uCam; uniform vec2 uGrid; /* cells per tile, R0 */ uniform float uCell0;
out vec2 vX0, vP; out vec3 vW; out vec4 vInfo, vWa, vWb, vLand; flat out int vWi, vDry;
void main(){ int bits=int(aTile.w); vDry=bits>>12;
  vec2 g=position.xz; vec2 x=aTile.xy+g*aTile.z; float lvl=aTile.z/(uCell0*uGrid.x); float R=uGrid.y*lvl;
  float d=length(vec3(x.x-uCam.x,uCam.y,x.y-uCam.z)); float k=clamp((d/R-.72)/.26,0.,1.);
  vec2 fr=fract(g*uGrid.x*.5+1e-4)*2./uGrid.x; fr=step(vec2(.5/uGrid.x),fr)*fr; x-=fr*k*aTile.z;
  d=length(vec3(x.x-uCam.x,uCam.y,x.y-uCam.z)); float cell=uCell0*max(1.,d/uGrid.y*1.5);
  vec4 lod=max(vec4(0.),log2(cell*256.*uInvL)+.4);
  Wv wv; vec3 D=seaSurface(x,lod,cell,true,bits&4095,vInfo,wv); vP=wv.at; vWa=vec4(wv.slope,wv.q.xy); vWb=vec4(wv.q.z,wv.w,wv.q.w,0.); vWi=wv.i; vLand=vec4(0.);
#ifndef LITE
  { float ls=landShare(wv.at,vInfo.y); if(ls>0.){ vLand=landWater(wv.at)*ls; vLand.x=clamp(vLand.x+vInfo.y,0.,40.); } }
#endif
  vX0=x; vW=vec3(x.x+D.x,D.y,x.y+D.z); vW.y=openBoat(vW); if(vDry!=0&&uLipN>0) vWb.w=fallIn(vW);
  gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);
}`;

// Water optics, exported so post can match the underwater view.
export const WATER_GLSL = /* glsl */`
#ifndef DW_WATER
#define DW_WATER
const vec3 WATER_ABS=vec3(.36,.056,.030);              // 1/m, one way
vec3 waterDeep(vec3 sunC, float sunY, vec3 amb){ return (sunC*(.25+.75*max(sunY,0.))*1.15+amb)*vec3(.0045,.030,.052); }     // upwelling radiance of bottomless water
vec3 waterShallow(vec3 sunC, float sunY, vec3 amb){ return (sunC*(.25+.75*max(sunY,0.))*1.15+amb)*vec3(.010,.079,.094); }
vec3 waterFog(vec3 col, float L, vec3 dir, float camDepth, vec3 sunC, float sunY, vec3 amb){  // view through L metres of water
  vec3 s=mix(waterDeep(sunC,sunY,amb),waterShallow(sunC,sunY,amb),.55)*(1.15+.85*dir.y)*exp(-WATER_ABS*max(camDepth,0.)*.7);
  vec3 T=exp(-(WATER_ABS+.02)*L); return col*T+s*1.6*(1.-T); }
#endif
`;

export const SURF_FRAG = HEAD + `precision highp samplerCube;\n` + NOISE_GLSL + COMMON + AERIAL_GLSL + CLOUD_SHADOW_GLSL + DEPTH_GLSL + WATER_GLSL + /* glsl */`
layout(location=0) out vec4 oCol; // TEXTURES: ray tracing is full at 16 with the vertex shader (15 in here; full 14, far 13, ray tracing far 14). Add no map; count with test/light-samplers.mjs
in vec2 vX0, vP; in vec3 vW; in vec4 vInfo, vWa, vWb, vLand; flat in int vWi, vDry;
uniform sampler2DArray uDeriv, uMom, uRip; uniform sampler2D uFoamWin, uFoamTex, uSceneCol, uSceneDep; uniform samplerCube uEnvCube;
${DRY_GLSL}
uniform highp int uLipN; uniform vec3 uCam, uSunColor, uSkyAmbient; uniform vec4 uEnvI; /* flip x, on, max lod, clamp */ uniform vec2 uResolution; uniform mat4 uVP, uView; uniform vec2 uProj;
uniform vec4 uMss, uFlags; /* flags: scene on, ssr on, camera under, underside fog */ uniform vec4 uWindV; /* dir xz, speed, hs */ uniform vec2 uRipOn; uniform float uFoamAmt, uJit;

// LITE: no long waves, no slick, camera above water. Otherwise everything
#ifndef LITE
uniform sampler2D uSlick;
#endif
uniform sampler2D uHiz; uniform bool uHizOn; /* see HIZ */
#ifdef RAYS
${RAYS_GLSL}
#endif
 uniform vec4 uDkA[2], uDkB[2]; /* something huge and dark in the water: x, z, direction | half length, 1/half width, strength */ uniform vec4 uSlickW; /* x, z of the centre, 1/size, on */ uniform vec3 uSlickC; uniform vec4 uFire[4]; /* burning slicks: x, z, radius, strength */ uniform int uFireN;
vec3 sky(vec3 d, float lod){
  if(uEnvI.y<.5){ float y=max(d.y,0.); return mix(uHorizonColor,uSkyAmbient*vec3(.55,.75,1.05),1.-exp(-5.*y))+uSunHaze*pow(max(dot(d,uSunDir),0.),24.); }
  return min(textureLod(uEnvCube,vec3(uEnvI.x*d.x,d.yz),lod).rgb,vec3(uEnvI.w));
}
float Phi(float x){ float t=1./(1.+.33267*abs(x)), p=.39894228*exp(-.5*x*x)*t*(.4361836+t*(-.1201676+t*.937298)); return x>0.?1.-p:p; }
vec2 S=vec2(0.), Jd=vec2(0.); vec3 Va=vec3(0.); vec2 gDx, gDy;
void casc(float i, float iL, vec2 off, float g, float lam, float mss, float foot, inout float foam){
  if(foot*iL>.6){ Va.xy+=.5*mss*g*g; return; }
  vec3 uv=vec3(vX0*iL+off+.5/256.,i); vec2 a=gDx*iL, b=gDy*iL; vec4 d=textureGrad(uDeriv,uv,a,b), m=textureGrad(uMom,uv,a,b);
  S+=d.xy*g; Jd+=d.zw*g*lam; Va+=max(m.xyz-d.xyx*d.xyy,vec3(0.,0.,-1.))*g*g; foam=m.w*min(g*2.,1.);
}
uniform float uBody; uniform vec4 uMuck; /* x, z, radius, strength of the mud under the ash of a very large burst */ uniform vec4 uStorm, uStormL; uniform vec2 uStormV; /* down-wind xz, cover, veil; flash position, strength; streak speed, on */
vec3 stormFoam(vec3 sea, vec3 N, float dist){ // hurricane: streaks torn off the crests and a white veil over everything (Ocean.setStorm)
  vec2 al=uStorm.xy, ac=vec2(-al.y,al.x), q=vec2(dot(vX0,al),dot(vX0,ac)), qx=vec2(dot(gDx,al),dot(gDx,ac)), qy=vec2(dot(gDy,al),dot(gDy,ac)); float t=uTime*uStormV.x;
  if(N.y<0.) N=-N; N=normalize(mix(N,vec3(0,1,0),.25)); q.y+=5.*sin(q.x*.013)+2.*sin(q.x*.041+1.); const vec2 S1=vec2(210.,26.), S2=vec2(74.,9.), S3=vec2(23.,5.);
  float A=textureGrad(uFoamTex,vec2(q.x-t*.10,q.y)/S1,qx/S1,qy/S1).r, B=textureGrad(uFoamTex,vec2(q.x-t*.16,q.y)/S2+.3,qx/S2,qy/S2).r, D=textureGrad(uFoamTex,(vX0-al*t*.04)/340.,gDx/340.,gDy/340.).b; vec2 C=textureGrad(uFoamTex,vec2(q.x-t*.22,q.y)/S3,qx/S3,qy/S3).ra;
  float need=mix(1.05,.33,uStorm.z)+(D-.5)*.35-.10*clamp(vW.y/12.,-1.,1.), s=smoothstep(need,need+.26,A*.42+B*.40+C.x*.18)*(.55+.55*C.y), a=clamp(s,0.,1.)*.92; a=1.-(1.-a)*(1.-uStorm.w*(.55+.9*D)*(1.-.35*exp(-dist/60.))); if(a<.004) return sea;
  vec3 fd=vW-uStormL.xyz; return sea*(1.-a)+a*vec3(.84,.88,.90)*(uSunColor*.3183*(.2+.8*max(dot(N,uSunDir),0.))+uSkyAmbient*(.55+.45*N.y)+vec3(.7,.82,1.)*uStormL.w*30./(1.+dot(fd,fd)/9e3)); }
// Sun glitter: little mirrors about two pixels wide that catch the sun in turn. Average 1, so no light is made or lost.
float flash(vec2 p,float seed){ vec2 c=floor(p), d=p-c-.5; float h=hash12(c+seed*17.3), f=abs(fract(h*7.13+uTime*(.35+.6*h))*2.-1.); f*=f; f*=f*f; vec2 o=vec2(fract(h*31.7),fract(h*57.1))-.5; return .15+21.8*f*smoothstep(.34,.06,length(d-o*.3)); }
float sparkle(vec2 x,float foot){ float l=log2(max(foot,.002)*2.6), n=floor(l); return mix(flash(x*exp2(-n),n),flash(x.yx*exp2(-n-1.),n+1.),smoothstep(.2,.8,l-n)); }
void main(){
  gDx=dFdx(vX0); gDy=dFdy(vX0); vec2 gPx=dFdx(vP), gPy=dFdy(vP);
  vec3 V=uCam-vW; float dist=length(V); V/=dist;
  float hug=0.; // how close to a hull: .5 at the plating, 0 a cell away from it; still in the hull's own frame, so what hangs on it cannot flicker
  if(vDry!=0){ float pull=min(2.,.05*dist); /* from inside a ship: the plating may stand a little outside of the coarse cells */
    for(int i=0;i<uDryN;i++) if((vDry>>i&1)!=0){ float lim=uDryO[i].w, dv=dryAt(i,vW+V*pull*step(lim,.4)); if(lim>.4){ hug=max(hug,dv); if(uLipN>0&&dv<=lim&&max(dryAt(i,vW+V*1.2),dryAt(i,vW+V*2.6))>.5) discard; /* seen through a hole: no strip of sea along the far plating */ } if(dv>lim) discard; } }
  // Foam at a hull is a narrow band lying almost edge-on: often thinner than a pixel, and then the sub-pixel shift of every frame (TAA) hits it or misses it and it blinks.
  // So both bands are kept at least WIDE pixels wide on the screen and are made as much fainter as they were widened: the same light, but in every frame. hugG: change of hug per pixel
  const float WIDE=2.5, WIDES=4.; float hugG=length(vec2(dFdx(hug),dFdy(hug))), thinS=1., thinL=1., deepG=0.;
  // The lace of that foam lies still in the sea, so it races along a running hull, several pixels a frame: too fast to be seen as a pattern, it only strobes. There the bands show its average
  float race=0.; if(vDry!=0){ float on=0.; for(int i=0;i<uDryN;i++) if((vDry>>i&1)!=0) on=max(on,uDryS[i].w); race=.92*smoothstep(.4,4.,on); }
  vec4 slick=vec4(0.); float oilF=0., oilT=0., oilH=0.; // film cover, heavy oil, thickness of the film
#ifndef LITE
  if(uSlickW.w>.5){ vec2 su=(vW.xz-uSlickW.xy)*uSlickW.z+.5; if(all(greaterThan(su,vec2(0.)))&&all(lessThan(su,vec2(1.)))) { slick=textureLod(uSlick,su,0.);
    // The map is coarse and round-edged. Look it up through noise drawn out down wind, then let the same noise tear it: solid where there is plenty, streaks and flecks where it runs out.
    vec2 w=uWindV.xy, n=vec2(-w.y,w.x); vec4 n0=textureGrad(uFoamTex,vX0.yx/227.+.17,gDx.yx/227.,gDy.yx/227.); vec2 a=vec2(dot(vX0,w)*.24,dot(vX0,n)+(n0.b-.5)*46.), ax=vec2(dot(gDx,w)*.24,dot(gDx,n)), ay=vec2(dot(gDy,w)*.24,dot(gDy,n));
    vec4 n1=textureGrad(uFoamTex,a/67.+uTime*.0011,ax/67.,ay/67.), n2=textureGrad(uFoamTex,vX0/43.-uTime*.0017,gDx/43.,gDy/43.);
    slick.r=textureLod(uSlick,su+((n1.b-.5)*(8.+70.*n0.a*n0.b)*w+((n2.b-.5)*20.+(n0.b-.5)*34.)*n)*uSlickW.z,0.).r;
    if(slick.r>.002){ float n3=textureGrad(uFoamTex,a/15.+n2.b*.11,ax/15.,ay/15.).b, n4=textureGrad(uFoamTex,a/5.3+n1.b*.07,ax/5.3,ay/5.3).b, s=n1.b*.32+n2.b*.20+n3*.28+n4*.20;
      oilH=2e-4*exp2(slick.r*15.)*exp2((s-.5)*mix(12.,6.,smoothstep(.25,.7,slick.r))); // thickness in covers (1 = 2 cm); the picture keeps its logarithm. Rows and flecks: plenty in one place, nothing beside it
      oilF=smoothstep(2.2e-4,9e-4,oilH); oilT=smoothstep(.05,.42,oilH); } } }
#endif
  float dep=seaDepth(vX0); vec4 gn=depthGain(dep); float mud=0.,mudT=.5;
#ifndef LITE
  if(uLand.w>.5){ float on=landShare(vX0,dep), in1=landShare(vX0,0.); if(in1>0.){ vec2 md=textureLod(uLandT,vec3((vX0-uLand.xy)*uLand.z,2.),0.).rg; vec2 mq=(vX0-uLand.xy)*uLand.z, me=min(mq,1.-mq); mud=in1*smoothstep(.0,.24,min(me.x,me.y))*smoothstep(.03,.75,md.x); mudT=md.y; } /* mud goes wherever the current takes it, also over deep ground; only the height is shared with the sea by depth */ dep=mix(dep,max(dep,vLand.x),on); gn.zw=max(gn.zw,depthGain(dep).zw*on); }
#endif
  // gusts: broad patches of rougher and smoother water
  vec2 gp=vX0-uWindV.xy*uTime*uWindV.z*.35; float gust=textureGrad(uFoamTex,gp/870.,gDx/870.,gDy/870.).b*.6+textureGrad(uFoamTex,gp.yx/2310.+.3,gDx.yx/2310.,gDy.yx/2310.).b*.4;
  gust=mix(1.,clamp(.35+1.3*gust,.55,1.4),.85);
  float E=groupE(vX0), still=(1.-.62*oilF-.30*oilT)*(1.-.97*slick.a);
  // long waves from tools and events: everything heavy was done per vertex
  vec2 wS=vec2(0.); float roll=0., rollT=0., trail=0., strk=0., face=0., wHi=0., wA=0., jet=0., jr=1.; vec4 rT=vec4(.5);
#ifndef LITE
  wS=vWa.xy; wHi=clamp(vWb.x,0.,1.);
  if(vWi>=0&&vWa.z+vWa.w+wHi+abs(wS.x)+abs(wS.y)>.004){
    vec4 wa=uWv[vWi*4], wb=uWv[vWi*4+1], wc=uWv[vWi*4+2], wd=uWv[vWi*4+3]; int k=int(wb.x+.5); wA=abs(wb.y); vec2 a=vP/29., ax=gPx/29., ay=gPy/29., b=vP.yx/11.+.3, bx=gPx.yx/11., by=gPy.yx/11., t=a, tx=ax, ty=ay; float cf=2.; // streak coordinates: long axis first
    if(k>=2&&k<=4){ mat2 M=mat2(wa.z,-wa.w,wa.w,wa.z); vec2 q=M*vP, x=M*gPx, y=M*gPy, z=1./vec2(115.,16.), v=1./vec2(43.,5.7); // the pattern stands still in the water, so a passing wave draws it up its face
      a=q*z; ax=x*z; ay=y*z; b=q*v+.3; bx=x*v; by=y*v; float rl=q.x-wd.x, sp=.55*sqrt(9.81*wA); z=1./vec2(24.,17.); t=vec2(rl-mod(uTime*sp,24.*64.),q.y)*z; tx=x*z; ty=y*z; face=clamp(-dot(wS,wa.zw)*1.7,0.,1.)*vWb.y;
      cf=textureGrad(uFoamTex,vec2(uTime*.013+q.y/410.,q.y/97.),vec2(x.y/410.,x.y/97.),vec2(y.y/410.,y.y/97.)).b*.65+textureGrad(uFoamTex,vec2(q.y/31.,.5-uTime*.05),vec2(x.y/31.,0.),vec2(y.y/31.,0.)).b*.35; }
    else if(k==5){ vec2 p=vP-wa.xy; float r2=max(dot(p,p),1.), an=atan(p.y,p.x), lr=.5*log(r2); vec2 dl=vec2(dot(p,gPx),dot(p,gPy))/r2, da=vec2(p.x*gPx.y-p.y*gPx.x,p.x*gPy.y-p.y*gPy.x)/r2; float f=(an+1.4*lr-wc.z/3.)*.1591549; vec2 df=(da+1.4*dl)*.1591549;
      a=vec2(lr*.9,f*9.); ax=vec2(dl.x*.9,df.x*9.); ay=vec2(dl.y*.9,df.y*9.); b=vec2(lr*2.3,f*25.); bx=vec2(dl.x*2.3,df.x*25.); by=vec2(dl.y*2.3,df.y*25.); t=b; tx=bx; ty=by; }
    else if(k==1&&vWb.x>.02){ vec2 p=vP-wa.xy; float r2=max(dot(p,p),1.), r=sqrt(r2), f=(atan(p.y,p.x)+wa.z)*.1591549, sl=uTime*.34; vec2 dl=vec2(dot(p,gPx),dot(p,gPy))/r, df=vec2(p.x*gPx.y-p.y*gPx.x,p.x*gPy.y-p.y*gPy.x)/r2*.1591549; // foam drawn out down the falling water, sliding with it
      a=vec2(r/62.-sl*.8,f*8.); ax=vec2(dl.x/62.,df.x*8.); ay=vec2(dl.y/62.,df.y*8.); b=vec2(r/24.-sl*1.7,f*21.); bx=vec2(dl.x/24.,df.x*21.); by=vec2(dl.y/24.,df.y*21.); jr=smoothstep(.35,.9,r/wc.w); t=vec2(r/15.-sl*2.,f*7.); tx=vec2(dl.x/15.,df.x*7.); ty=vec2(dl.y/15.,df.y*7.);
      jet=smoothstep(.02,.16,vWb.x)*smoothstep(2.1,1.6,wd.x)*smoothstep(3.,2.2,r/wc.w); jr*=vWb.y; face=clamp((length(wS)-.16)*1.6,0.,1.)*jet; }
    vec4 sA=textureGrad(uFoamTex,a,ax,ay), sB=textureGrad(uFoamTex,b,bx,by); strk=sA.r*.52+sB.r*.48; if(jr<1.) strk=mix(textureGrad(uFoamTex,vP/23.+vec2(0.,uTime*.03),gPx/23.,gPy/23.).r*.55+textureGrad(uFoamTex,vP.yx/9.,gPx.yx/9.,gPy.yx/9.).r*.45,strk,jr); // no rays into the middle
    float wide=textureGrad(uFoamTex,vP/163.,gPx/163.,gPy/163.).b;
    if(vWa.z>.004){ rT=textureGrad(uFoamTex,t,tx,ty); float ed=cf>1.5?.42:clamp(.10+.95*(cf-.12),.14,.86); roll=smoothstep(ed-.10,ed+.16,vWa.z*(.72+.56*rT.r)); rollT=roll*(.62+.63*rT.b+.35*vWa.z); } // the roller tumbles down the front with a ragged lower edge
    trail=vWa.w*clamp(.30+1.0*wide,.2,1.05)*.80; trail=max(trail,jet*(.16+.30*wide+.24*vWb.x*vWb.x)); trail=max(trail,face*.15*smoothstep(.38,.75,wide)*min(1.,wA*.12)); }
  if(vLand.y>.01){ // foam of the flood: carried along by it, drawn out the way it runs, renewed in two turns so that it never smears
    vec2 v=vLand.zw; float sp=length(v); vec2 d=sp>.05?v/sp:vec2(1.,0.), n=vec2(-d.y,d.x); float t0=fract(uTime*.37), t1=fract(uTime*.37+.5), s=1./(1.+.10*sp); mat2 M=mat2(d.x*s,n.x,d.y*s,n.y); vec2 a=M*(vP-v*t0*2.7)/9.5, b=M*(vP-v*t1*2.7)/9.5+.37, gx=M*gPx/9.5, gy=M*gPy/9.5;
    float f=mix(textureGrad(uFoamTex,a,gx,gy).r,textureGrad(uFoamTex,b,gx,gy).r,abs(t0*2.-1.)); strk=mix(strk,f,min(1.,vLand.y*3.)); trail=max(trail,min(1.,vLand.y*1.15)); }
#endif
  float fx=length(gDx), fy=length(gDy), foot=min(fx,fy); vec4 cf=vec4(0.); vec4 g4=gn*uGs*vec4(E,E*(1.-.38*oilT),E*gust*still*(1.-.35*face),gust*still*(1.-.45*face));
  casc(0.,uInvL.x,vec2(uOffX.x,uOffZ.x),g4.x,uLam.x,uMss.x,foot,cf.x); casc(1.,uInvL.y,vec2(uOffX.y,uOffZ.y),g4.y,uLam.y,uMss.y,foot,cf.y); S*=max(.2,1.+2.*uSharp*vInfo.w);
  casc(2.,uInvL.z,vec2(uOffX.z,uOffZ.z),g4.z,uLam.z,uMss.z,foot,cf.z); casc(3.,uInvL.w,vec2(uOffX.w,uOffZ.w),g4.w,uLam.w,uMss.w,foot,cf.w);
  if(foot<.02){ // capillary detail under the finest cascade
    float kf=.55*g4.w*smoothstep(.02,.008,foot); mat2 ro=mat2(.8,.6,-.6,.8); vec2 a=ro*gDx/1.93, b=ro*gDy/1.93; vec3 uv=vec3(ro*vX0/1.93+uWindV.xy*uTime*.05,3.);
    vec4 d=textureGrad(uDeriv,uv,a,b), m=textureGrad(uMom,uv,a,b); S+=(d.xy*ro)*kf; Va.xy+=max(m.xy-d.xy*d.xy,vec2(0.))*kf*kf; }
  // the sun's glitter needs those ripples much farther out than the mirrored sky does: without them whole metres of water face the sun at once and burn out as white rags
  vec2 gS=vec2(0.), gV=vec2(0.);
  { float k1=.55*g4.w, near=smoothstep(.02,.008,foot), k=k1*smoothstep(.16,.05,foot); mat2 ro=mat2(.8,.6,-.6,.8); vec3 uv=vec3(ro*vX0/1.93+uWindV.xy*uTime*.05,3.);
    if(near<1.&&k>0.){ vec2 a=ro*gDx/1.93, b=ro*gDy/1.93; vec4 d=textureGrad(uDeriv,uv,a,b), m=textureGrad(uMom,uv,a,b); gS=(d.xy*ro)*k*(1.-near); gV=max(m.xy-d.xy*d.xy,vec2(0.))*k*k*(1.-near); }
    gV+=textureLod(uMom,uv,12.).xy*max(k1*k1-k*k,0.); }
  float crestJ=(1.+Jd.x)*(1.+Jd.y);
  S/=max(vec2(.35),1.+Jd);
#ifndef LITE
  S+=wS; if(face>0.){ vec2 fd=uWv[vWi*4].zw; if(jet>0.) fd=normalize(vP-uWv[vWi*4].xy+1e-3); S+=vec2(-fd.y,fd.x)*(strk-.45)*.16*face; } // fine ridges drawn up the face
#endif
  // shoaling surf
  float surfFoam=0.;
  if(dep>0.&&dep<2.6&&uTerrA.w>.5){ vec2 gr=vec2(seaDepth(vX0+vec2(4,0))-seaDepth(vX0-vec2(4,0)),seaDepth(vX0+vec2(0,4))-seaDepth(vX0-vec2(0,4)))*.125;
    S+=(surfH(dep+.01,vX0)-surfH(dep-.01,vX0))*50.*gr*vInfo.z;
    float ph=surfPhase(dep,vX0), c=.5+.5*cos(ph), behind=fract(ph/6.2831853); // 0 at the crest, grows after it has passed
    surfFoam=vInfo.z*smoothstep(1.7,.7,dep)*smoothstep(.0,.3,dep)*min(uSurf*3.2,1.)*max(pow(c,9.)*.9,exp(-behind*6.5)*.8*smoothstep(0.,.05,behind)); }
  // interactive window
  float aer=0., wf=0.; vec2 wl=vW.xz-uWin.xy; float fa=winFade(wl), fc0=winFade(vX0-uWin.xy); vec2 cap=vec2(0.);
  if(fc0>0.) cap=textureGrad(uFoamWin,vX0*uWin.w,gDx*uWin.w,gDy*uWin.w).zw;
  if(fa>0.){ vec2 u=vW.xz*uWin.w, a=gDx*uWin.w, b=gDy*uWin.w; vec2 f=textureGrad(uFoamWin,u,a,b).xy; wf=f.x*fa; aer=f.y*fa;
    if(uRipOn.x>.5) S+=textureGrad(uRip,vec3(u,0.),a,b).yz*fa*(1.-.6*slick.a); }
  if(uRipOn.y>.5){ float f2=winFade2(vW.xz); if(f2>0.) S+=textureGrad(uRip,vec3(vW.xz*uWin2.w,1.),gDx*uWin2.w,gDy*uWin2.w).yz*f2*(1.-.6*slick.a)*(1.-.5*oilT); }
  wf*=1.-.94*jet; aer*=1.-.75*jet; // the foam map lies still in the world: on a column of water it would look painted on
  if(vWb.w>.01){ vec3 g=cross(dFdx(vW),dFdy(vW)); g*=g.y<0.?-1.:1.; S=mix(S,-g.xz/max(g.y,.3*length(g)+1e-6),min(1.,vWb.w*4.)); wf=max(wf,smoothstep(.0,.55,vWb.w)*.9); aer=max(aer,vWb.w); } // the sea falling into a room: white water
  aer=max(aer,max(roll*.35,trail*.16)); float turb=min(1.,aer*1.5+wf*.5);
  Va.xy+=vec2(.00035+.012*turb); S*=1.+.25*turb;
  vec3 N=normalize(vec3(-S.x,1.,-S.y));
  vec2 suv=gl_FragCoord.xy/uResolution; float surfZ=viewZ(gl_FragCoord.z);
  vec3 sunC=uSunColor*(uCloudShadowWin.w>.5?cloudShadow(vW):1.);
#ifdef RAYS
  vec3 sunU=sunC; if(uRayO.y>.5&&uSunDir.y>.02) sunC*=volSun(vW,uSunDir,-1,.4,.3);
#endif
  float amb1=max(max(uSkyAmbient.r,uSkyAmbient.g),uSkyAmbient.b);
#ifdef RAYS
  vec3 sunI=mix(sunU,sunC,.35); // the light inside the water comes in from metres around: a hull's shadow is only a soft darkening there
#else
#define sunI sunC
#endif
  vec3 sunB=uBody>0.?mix(sunI,dot(sunI,vec3(.30,.50,.20))*vec3(.50,.56,.62),uBody):sunI; // light inside the water: a fireball's orange would come out bright green, because the sea returns no red
  vec3 deepC=waterDeep(sunB,uSunDir.y,uSkyAmbient), shalC=waterShallow(sunB,uSunDir.y,uSkyAmbient);
  float muck=uMuck.w>0.?uMuck.w*(1.-smoothstep(.75,1.05,distance(vW.xz,uMuck.xy)/max(uMuck.z,1.))):0.; if(muck>0.){ const vec3 L=vec3(.25,.5,.25), M=vec3(1.30,1.,.66); deepC=mix(deepC,dot(deepC,L)*M*.85,muck*.9); shalC=mix(shalC,dot(shalC,L)*M*.65,muck*.92); }
  vec3 col;

#ifndef LITE
  if(uFlags.z>.5 && !gl_FrontFacing){                                  // ---- seen from below ----
    vec3 I=-V, n=-N; float ci=max(dot(-I,n),.001); vec3 T=refract(I,n,1.333);
    float sg=sqrt(Va.x+Va.y); vec3 R=reflect(I,n); if(R.y>-.02) R.y=-.02;
    float ex=exp(-WATER_ABS.g*max(dep,0.)*.25);
    vec3 refl=mix(deepC,shalC,.35)*1.6*(1.+.6*R.y); if(dep<60.) refl+=vec3(.55,.48,.36)*sunC*max(uSunDir.y,0.)*exp(-WATER_ABS*(dep*2.+dep/max(-R.y,.15)))*.8;
    float F=1.; vec3 tr=vec3(0.);
    if(dot(T,T)>.01){ float ct=abs(dot(T,N)); float a=(1.333*ci-ct)/(1.333*ci+ct), b=(ci-1.333*ct)/(ci+1.333*ct); F=clamp(.5*(a*a+b*b),0.,1.);
      T=normalize(T); T.y=max(T.y,.005); tr=sky(T,1.); float sd=max(dot(T,uSunDir),0.); tr+=sunC*(pow(sd,900.)*60.+pow(sd,60.)*1.5);
      if(uFlags.x>.5){ vec2 o=(uView*vec4(-S.x,0.,-S.y,0.)).xy*.06; vec2 q=clamp(suv+o,.001,.999); float z=viewZ(textureLod(uSceneDep,q,0.).r); if(z>surfZ&&z<uFar*.95) tr=textureLod(uSceneCol,q,0.).rgb; } }
    col=mix(tr,refl,F); col=mix(col,shalC*3.+sunC*.10,min(.85,(wf*.7+cf.y*.4)));
    if(uFlags.w>.5) col=waterFog(col,dist,-V,-uCam.y,sunC,uSunDir.y,uSkyAmbient);
    oCol=vec4(col,1.); return;
  }
#endif

  // ---- seen from above: Gaussian slope microfacets, energy preserving with distance ----
  vec2 vh=V.xz; float vhl=max(length(vh),1e-4); vec2 vd=vh/vhl;
  float s2v=max(dot(vd*vd,Va.xy)+2.*vd.x*vd.y*Va.z,1e-5), sv=sqrt(s2v);          // slope variance along the view direction
  float t=(V.y-dot(S,vh))/(vhl*sv); // facet visibility argument
  float ph=Phi(t), pd=.39894228*exp(-.5*t*t), W=max(t*ph+pd,.02);
  float tilt=min(sv*ph/W,.9);                                                       // mean visible facets lean toward the viewer
  vec3 Ne=normalize(vec3(-S.x+vd.x*tilt,1.,-S.y+vd.y*tilt));
  float cv=clamp(dot(Ne,V),.02,1.), F=.0203+.9797*pow(1.-cv,5.);
  vec3 R=reflect(-V,Ne); R.y=abs(R.y)+.004; R=normalize(R);
  float sAll=sqrt(Va.x+Va.y); float lod=clamp(log2(1.+sAll*150.),0.,uEnvI.z);
  vec3 refl=sky(R,lod);
  // screen-space reflection of ships and islands
  if(uFlags.y>.5&&dist<2500.){ float st=.35+dist*.012, tt=st*(.6+.8*fract(hash12(gl_FragCoord.xy)+uJit)); /* another start every frame: TAA averages what the steps jump over (edges of reflected hulls) */ vec3 Rs=reflect(-V,normalize(vec3(-S.x*.55+vd.x*tilt*.3,1.,-S.y*.55+vd.y*tilt*.3))); Rs.y=max(Rs.y,.01); vec4 A=uVP*vec4(vW,1.), B=uVP*vec4(normalize(Rs),0.); float hit=0.; vec2 hu=vec2(0.); float prev=0.;
    float top=1e9; if(B.y>B.w) top=max(A.w-A.y,0.)/(B.y-B.w); if(B.x>2.2*B.w) top=min(top,max(2.2*A.w-A.x,0.)/(B.x-2.2*B.w)); if(-B.x>2.2*B.w) top=min(top,max(2.2*A.w+A.x,0.)/(-B.x-2.2*B.w)); if(B.w<0.) top=min(top,max(A.w-.11,0.)/-B.w); top*=.9999; bool end=false; ivec2 zs=textureSize(uSceneDep,0), hs1=ivec2(0); // top: where the ray leaves the picture (upwards, sideways or past the camera); the last test is made exactly there, so what is found does not hang on the jitter
    float reach=1e9; int drift=99;
    hs1=textureSize(uHiz,0)-1; if(uHizOn){ vec4 Z=A+B*min(top,tt*192.5+45.6); if(Z.w>.1){ vec2 h0=A.xy/A.w*.5+.5, h1=Z.xy/Z.w*.5+.5; if(h1.y>=h0.y){ reach=max(A.w,Z.w); drift=int(abs(clamp(h1.x,.003,.997)-clamp(h0.x,.003,.997))*float(zs.x)/16.)+1; } } } // how far away the ray gets, and across how many blocks
    for(int i=0;i<16;i++){ if(tt>=top){ tt=top; end=true; } vec4 q=A+B*tt; if(q.w<.1) break; vec2 u=q.xy/q.w*.5+.5; if(u.x<-.6||u.x>1.6||u.y<0.||u.y>1.) break; u.x=clamp(u.x,.003,.997); // a hull that runs out of the picture goes on being reflected
      vec4 m=vec4(0.);
      if(uHizOn){ m=texelFetch(uHiz,min(ivec2(u*vec2(zs))>>4,hs1),0); if(reach<=(drift<=1?m.y:drift<=5?m.z:drift<=15?m.w:0.)) break; } // nothing from here up is nearer than the ray gets far
      if(q.w>m.x){ float z=viewZ(textureLod(uSceneDep,u,0.).r);
      if(q.w>z&&q.w-z<(tt-prev)*2.+.6){ hit=1.; break; } }
      if(end) break; prev=tt; tt*=1.42; tt+=.1; }
    if(hit>0.){ float lo=prev, hi=tt; for(int j=0;j<4;j++){ float mi=.5*(lo+hi); vec4 r=A+B*mi; vec2 v=r.xy/r.w*.5+.5; v.x=clamp(v.x,.003,.997); float zz=viewZ(textureLod(uSceneDep,v,0.).r); if(r.w>zz) hi=mi; else lo=mi; }
      vec4 r=A+B*hi; hu=r.xy/r.w*.5+.5; hit=smoothstep(0.,.06,hu.y)*smoothstep(1.,.94,hu.y)*smoothstep(-.6,-.1,hu.x)*smoothstep(1.6,1.1,hu.x); hu.x=clamp(hu.x,.003,.997); }
#ifdef RAYS
    if(uRayO.x>.5&&hit<.999){ vec3 rc; float rt; Rs=normalize(Rs); if(volTrace(vW+Rs*.15,Rs,uSunColor,uSkyAmbient,uSunDir,rc,rt)) refl=mix(refl,applyAerial(rc,uCam,vW+Rs*rt),1.-.5*smoothstep(.1,.35,sAll)); }
#endif
    if(hit>0.) refl=mix(refl,textureLod(uSceneCol,hu,0.).rgb,hit*(1.-.5*smoothstep(.1,.35,sAll))); }

  // burning oil: the flames mirrored in the ripples, and their glow on water and foam
  vec3 fireE=vec3(0.);
#ifndef LITE
  if(uFireN>0){ vec2 rh=R.xz; float rl=max(length(rh),.02); rh/=rl; float up=R.y/rl, m=0., g=0.;
    for(int i=0;i<uFireN;i++){ vec4 f=uFire[i]; vec2 d=f.xy-vW.xz; float r=f.z, h=min(3.+.42*r,13.), l2=dot(d,d), a=dot(d,rh), s=d.x*rh.y-d.y*rh.x, q=float(i)*2.4;
      if(l2>9e4+r*r*30.) continue; float fl=f.w*(.84+.10*sin(uTime*9.1+q)+.06*sin(uTime*21.7+q*3.)), l=sqrt(l2), w=r+l*sAll*.7, t1=max(a-r*.45,1.);
      float tg=h*(.62+.22*sin(s*.95+uTime*3.3+q)+.16*sin(s*2.3-uTime*5.1)), soft=h*.35+t1*sAll*.6, y=up*t1;
      m+=fl/(1.+l2/(900.+r*r*4.))*smoothstep(w*1.1,w*.35,abs(s))*smoothstep(-r,r*.3,a)*smoothstep(tg+soft,tg-soft*.6,y)*.62*(r+2.)/(w+2.); g+=fl*min(1.,2.2*r*h/(l2+r*r*.6+h*h))*h*1.5/sqrt(l2*1.6+h*h*2.2); } // seen from the water a far fire stands low: its light comes in flat
    float lum=mix(.17,1.,smoothstep(.05,1.6,amb1)); /* always clearly dimmer than the flames, also when the eye has opened up at night */ fireE=vec3(13.,4.7,.95)*min(g,1.3)*lum; refl+=vec3(10.5,3.5,.62)*min(m,1.)*lum; }
#endif
  // refraction and in-scattering
  float ctT=sqrt(1.-(1.-cv*cv)/1.777), csT=sqrt(1.-(1.-uSunDir.y*uSunDir.y)/1.777); float sunIn=max(uSunDir.y,0.);
  float vdp=max(dep,0.); vec3 bed=vec3(.56,.49,.37)*(sunC*sunIn*.9+uSkyAmbient*.8); float z0=0.;
  if(uFlags.x>.5){
    z0=viewZ(textureLod(uSceneDep,suv,0.).r); vec3 P0=uCam-V*dist*(z0/surfZ); float d0=max(vW.y-P0.y,0.);
    vec2 o=(uView*vec4(-S.x,0.,-S.y,0.)).xy*uProj*min(d0,4.)*.24/surfZ; o=clamp(o,-.06,.06); vec2 q=clamp(suv+o,.001,.999);
    float z=viewZ(textureLod(uSceneDep,q,0.).r); if(z<surfZ+.05){ z=z0; q=suv; }
    if(z<uFar*.9){ vec3 P=uCam-V*dist*(z/surfZ); vdp=max(vW.y-P.y,0.); bed=textureLod(uSceneCol,q,0.).rgb; }
    else if(uTerrA.w>.5){ vdp=max(vdp,60.); bed*=.12; } // nothing drawn there: the ray went over the edge of the shelf to sea floor below 55 m, which ground.js leaves out
    float slant=min((z0-surfZ)*.8,max(vW.y+.8*max(dep,0.),0.)), flat0=max(d0,slant); deepG=length(vec2(dFdx(flat0),dFdy(flat0))); /* change per pixel of the depth the foam at the edge goes by, without the wobble of the refraction */ vdp=max(vdp,slant);
  }
  float path=vdp*(1./ctT+1./max(csT,.66)); vec3 T=exp(-WATER_ABS*path*.92)*exp(-.09*max(vdp/ctT-7.,0.)); /* scattering takes the outline away as well: by absorption alone light things far down shine bright blue */ if(muck>0.) T*=exp(-1.4*muck*path);
  float shall=exp(-max(vdp,dep*.85)*.11); vec3 inS=mix(deepC,shalC,shall*.85)*(1.-exp(-(WATER_ABS+.05)*path));
  if(mud>0.){ // a flood carries the street with it: brown, and no more than a hand deep can be seen through. Lighter and darker, drawn out along the current
    float mt=mudT; { vec2 v=vLand.zw; float sp=length(v); vec2 d=sp>.05?v/sp:vec2(1.,0.), n=vec2(-d.y,d.x); float t0=fract(uTime*.11), t1=fract(uTime*.11+.5), s=1./(1.+.9*sp); mat2 K=mat2(d.x*s,n.x,d.y*s,n.y); vec2 a=K*(vP-v*t0*9.)/31., b=K*(vP-v*t1*9.)/31.+.41; float f=mix(textureGrad(uFoamTex,a,K*gDx/31.,K*gDy/31.).b,textureGrad(uFoamTex,b,K*gDx/31.,K*gDy/31.).b,abs(t0*2.-1.)); mt=clamp(mt*.62+f*.55-.04,0.,1.); }
    vec3 M=(sunC*(.25+.75*max(uSunDir.y,0.))*1.15+uSkyAmbient)*mix(vec3(.050,.037,.024),vec3(.112,.090,.062),mt); float th=1.-exp(-path*(1.1+vLand.y)); inS=mix(inS,M*th,mud); T=mix(T,exp(-vec3(1.6,1.9,2.6)*path),mud); }
  if(muck>0.) inS*=mix(vec3(1.),vec3(.34,.34,.40),muck*mud); // burnt ground in the flood: grey, not sand
  for(int i=0;i<2;i++) if(uDkB[i].z>.01){ vec2 p=vW.xz-uDkA[i].xy; p-=uDkA[i].zw*clamp(dot(p,uDkA[i].zw),-uDkB[i].x,uDkB[i].x); float r=length(p)*uDkB[i].y; inS*=1.-uDkB[i].z*(1.-smoothstep(.45,1.15,r)); }
  // aerated wash glows turquoise
  inS+=(sunB*(.2+.8*sunIn)+uSkyAmbient)*vec3(.04,.29,.285)*min(aer,1.)*(1.-.35*aer);
  T*=1.-.8*min(aer,1.);
  // light through crests
  float hs=max(uWindV.w,.25), crest=clamp(vInfo.x/(hs*.55)+.12,0.,1.6); vec2 sh=normalize(uSunDir.xz+1e-5);
  float back=pow(clamp(dot(-vd,sh),0.,1.),2.), toward=clamp(dot(S,-vd)*-1.6+.12,0.,1.);
  float thin=crest*crest*(.25+back)*toward*exp(-dist*.0016)*min(1.,hs*.8+.25)*(1.-.7*sunIn*sunIn);
  if(wA>.5){ // a tall wave is dark and glassy low down; sun and sky shine through the thin water near the top
    float up=smoothstep(.50,1.,wHi)*vWb.y, th=1.2+(1.-wHi)*wA*1.1, lit=.05+.95*back*(1.-.5*sunIn), see=clamp(dot(wS,-vd)*1.5+.35,0.,1.); inS*=mix(1.,.72,face*(1.-up)); inS+=(sunB*lit*.62+uSkyAmbient*.16)*vec3(.30,.95,.80)*exp(-vec3(.30,.075,.10)*th)*up*see*.55; }
  inS+=sunB*vec3(.02,.36,.31)*thin + (sunB*sunIn+uSkyAmbient)*vec3(.001,.010,.011)*clamp(vInfo.x/hs+.3,0.,1.2);
  float fizz=0.; if(slick.g>.003){ // acid or dye: a stain in the water under the waves, drawn out in streaks down wind and thinning away; the surface keeps its own shine
    vec2 w=uWindV.xy, a=vec2(dot(vX0,w)*.22,dot(vX0,vec2(-w.y,w.x))), ax=vec2(dot(gDx,w)*.22,dot(gDx,vec2(-w.y,w.x))), ay=vec2(dot(gDy,w)*.22,dot(gDy,vec2(-w.y,w.x))); float n1=textureGrad(uFoamTex,a/31.+uTime*.003,ax/31.,ay/31.).b, n2=textureGrad(uFoamTex,vX0/57.-uTime*.002,gDx/57.,gDy/57.).b, n3=textureGrad(uFoamTex,a.yx/9.+S*.05,ax.yx/9.,ay.yx/9.).b;
    float g=max(0.,slick.g*(.25+1.5*n1)*(.45+1.1*n2)+(n1*.6+n3*.4-.5)*.5*min(slick.g*4.,.5)), q=1.-exp(-2.4*g); vec3 lit=sunC*(.2+.8*sunIn)*.30+uSkyAmbient*.45;
    inS*=mix(vec3(1.),vec3(.80,.78,.22),q); inS+=uSlickC*lit*q*(.10+.16*n3+.5*thin); T*=mix(vec3(1.),vec3(.30,.34,.05),q);
    fizz=smoothstep(.02,.10,g)*smoothstep(.42,.12,g)*smoothstep(.45,.75,vnoise(vX0*1.3+uTime*.7)*.5+vnoise(vX0*3.7-uTime*1.9)*.5)*smoothstep(400.,60.,dist)*.34; }
  if(oilF>.003){ // oil: a silvery skin with faint colours where it is thin, brown and then nearly black where it is heavy
    float op=log2(oilH*2500.+1.)*1.15+.9*cv, band=smoothstep(2.2e-4,6e-4,oilH)*smoothstep(.04,.010,oilH)*(1.-.35*cv); vec3 ab=exp(-vec3(8.,15.,34.)*oilH); vec3 ir=.5+.5*cos(6.2831853*(op*vec3(.78,.94,1.16)+vec3(.05,.30,.55)));
    refl*=mix(vec3(1.),mix(vec3(1.10,1.12,1.14),.68+.66*ir,smoothstep(.30,.62,vnoise(vW.xz*.045+op*.35)*.65+vnoise(vW.zx*.13)*.35)),band)*mix(vec3(1.),vec3(.90,.82,.70),.8*oilT); F=mix(F,min(1.,F*(1.10+.45*band)+.030+.035*band),oilF); T*=ab*ab; inS*=ab*mix(1.,.93,oilF); inS+=vec3(.0105,.0052,.0018)*(sunC*(.2+.8*sunIn)+uSkyAmbient)*smoothstep(.004,.05,oilH)*(1.-.66*oilT); } // crude swallows blue first: brown where the layer is thin, black where it is not
  col=(bed*T+inS+fireE*vec3(.0075,.0085,.007))*(1.-F)+refl*F;

  float back0=pow(clamp(dot(-vd,normalize(uSunDir.xz+1e-5)),0.,1.),2.);
  // sun: Gaussian slope distribution evaluated at the half vector
  vec3 glint=vec3(0.); if(uSunDir.y>.0){ vec3 H=normalize(V+uSunDir); vec2 z=-H.xz/H.y-S-gS; float a=Va.x+gV.x+.0050, b=Va.y+gV.y+.0050, c=clamp(Va.z,-.9*sqrt(a*b),.9*sqrt(a*b)), det=a*b-c*c;
    float q=(b*z.x*z.x-2.*c*z.x*z.y+a*z.y*z.y)/det, p=exp(-.5*min(q,60.))/(6.2831853*sqrt(det));
    float fh=.0203+.9797*pow(1.-max(dot(H,V),0.),5.), h2=H.y*H.y; float proj=W*vhl*sv; if(t>4.) proj=max(V.y-dot(S,vh),.02);
    float ls=max(length(uSunDir.xz),1e-3)*sv, ts=(uSunDir.y-dot(S,uSunDir.xz))/ls, G=clamp(ts*.45+.55,0.,1.);
    float g=min(3.14159*fh*p*G/(4.*max(proj,.012)*h2*h2),400.); glint=sunC*.8*log(1.+g*.62*sparkle(vX0,foot)/.8)*(1.-.30*smoothstep(.12,.50,hug)); } // softly spread, broken into flashes and rolled off: a patch of water never turns into one flat white rag

  col*=1.-.30*smoothstep(.12,.50,hug); // little sky reaches the water close under a hull
  // foam
  float cov=cf.x*.8+cf.y*.7+cf.z*.25; float oldc=cov*.55; if(fc0>0.){ cov=mix(cov,cap.x*1.1,fc0); oldc=mix(oldc,cap.y*.78,fc0); } cov+=smoothstep(.36,.02,crestJ)*.4*step(foot,.4)*g4.z*min(1.,uWindV.z*.12); cov*=uFoamAmt*mix(.7,1.2,gust*.7);
  if(uWindV.z>13.){ vec2 c=vec2(dot(vX0,uWindV.xy)/190.,dot(vX0,vec2(-uWindV.y,uWindV.x))/23.), a=vec2(dot(gDx,uWindV.xy)/190.,dot(gDx,vec2(-uWindV.y,uWindV.x))/23.), b=vec2(dot(gDy,uWindV.xy)/190.,dot(gDy,vec2(-uWindV.y,uWindV.x))/23.); // wind-blown streaks
    oldc+=smoothstep(13.,28.,uWindV.z)*smoothstep(.42,.85,textureGrad(uFoamTex,c,a,b).b)*.30; }
  float shore=0., pxM=dist/(uProj.y*uResolution.y); /* metres per pixel */ { float lim=.10+.10*sin(surfPhase(dep,vX0)*.5+.8); if(uFlags.x>.5||uTerrA.w>.5) { float w=.12+.6*lim, v=max(w,WIDES*deepG); thinS=w/v; shore=smoothstep(v,.0,vdp)*.62*smoothstep(400.,150.,dist); }
    // a hull or a beach goes on for metres beside the contact line, a swimmer or a crate does not: those get only a thin, faint ring
    if(shore>.003&&uFlags.x>.5&&dep>1.5){ vec2 r=uProj*.5/surfZ; float big=0.; for(int i=0;i<5;i++){ vec2 q=i==0?vec2(2.3,0.):i==1?vec2(-2.3,0.):i==2?vec2(0.,2.3):i==3?vec2(1.7,1.7):vec2(-1.7,1.7); vec2 u=clamp(suv+q*r,.002,.998); float zz=viewZ(textureLod(uSceneDep,u,0.).r); big+=smoothstep(4.5,2.5,zz-surfZ); }
      { float v=max(.045,WIDES*deepG), m=smoothstep(1.3,2.,big); thinS=mix(.045/v,thinS,m); shore=mix(smoothstep(v,.0,vdp)*.24*smoothstep(60.,25.,dist),shore,m)*smoothstep(.055,.02,pxM); } } } // on a steep side the band is centimetres high: once it is thinner than a pixel it would only twinkle
  hug*=smoothstep(1.4,.35,pxM); float old0=oldc, hw=clamp(WIDE*hugG,.40,.5), lap=smoothstep(.5-hw,.5-hw*.1,hug); thinL=.40/hw*smoothstep(1.5,5.,.5/max(hugG,1e-4)); /* the hull is felt only one cell away: a band that cannot be made wide enough goes out by its real width in pixels */ oldc=max(oldc,lap*(.34+.30*min(1.,aer+wf))); // froth that hangs about the plating, a band a good step wide
  cov=max(cov,surfFoam); float cov0=max(cov,rollT); cov=max(cov,shore); cov=max(cov,rollT); oldc*=uFoamAmt; old0*=uFoamAmt;
  float bubW=1., boil=0.; if(slick.b>.01){ vec2 q=vW.xz; boil=slick.b*(.55+.75*vnoise(q*1.7+vec2(uTime*1.9,-uTime*1.3))*vnoise(q*4.1-uTime*2.7)*2.); }
  float nof=(1.-.55*oilF-.30*oilT)*(1.-slick.a); cov*=1.-.8*jet*(1.-roll); cov0*=1.-.8*jet*(1.-roll); oldc*=1.-jet; old0*=1.-jet; float total=(cov+wf*.86)*nof+boil+fizz, total0=(cov0+wf*.86)*nof+boil+fizz; oldc*=nof; old0*=nof;
  trail*=nof*uFoamAmt; if(max(max(total,oldc),trail)>.004){
    vec2 wd=uWindV.xy, fp=vX0; float sk=mix(.62,.30,smoothstep(9.,24.,uWindV.z)); vec2 st=vec2(dot(fp,wd)*sk,dot(fp,vec2(-wd.y,wd.x))); vec2 sx=vec2(dot(gDx,wd)*sk,dot(gDx,vec2(-wd.y,wd.x))), sy=vec2(dot(gDy,wd)*sk,dot(gDy,vec2(-wd.y,wd.x)));
    // the lace grows with distance (two octaves cross-faded, the second one turned), so one tile never shrinks into a visible grid
    float lv=clamp(log2(dist/(uProj.y*uResolution.y)*20.),0.,4.), l0=floor(lv), lf=smoothstep(.15,.85,lv-l0), z0=exp2(-l0)/11., z1=z0*.5; mat2 T1=mat2(.829,.559,-.559,.829);
    vec2 s1=T1*st+7.3, x1=T1*sx, y1=T1*sy, x1c=x1/37., y1c=y1/37.; float far0=smoothstep(3.,16.,max(fx,fy)); vec4 a=mix(textureGrad(uFoamTex,st*z0,sx*z0,sy*z0),textureGrad(uFoamTex,s1*z1,x1*z1,y1*z1),lf), b=textureGrad(uFoamTex,fp.yx*z0*2.7+.4,gDx.yx*z0*2.7,gDy.yx*z0*2.7), c=textureGrad(uFoamTex,T1*fp/1.13,T1*gDx/1.13,T1*gDy/1.13);
    float near1=smoothstep(.10,.03,foot), near3=smoothstep(3.,1.5,lv-l0+l0*.3); c=mix(vec4(.45,.5,.5,.45),c,near1); b=mix(vec4(.5),b,near3); a.r=mix(a.r,rT.r,roll*.75);
    float pat=mix(a.r,b.a,.40*near3)+(c.r-.45)*.34+(c.g-.5)*.10*smoothstep(.03,.01,foot); float churn=smoothstep(.45,1.05,total)*(1.-roll); // much foam on churned water is not a lid: it boils up in patches with lanes between them
    float k=clamp(total,0.,1.25); if(churn>0.){ float pch=textureGrad(uFoamTex,T1*st/37.+.17,x1c,y1c).b*.62+a.b*.38; k=mix(k,min(k,.98)*(.60+.62*pch),churn*(1.-far0*.6)); } float soft=.13+.12*k; float far=smoothstep(3.,16.,max(fx,fy));
    pat=mix(pat,.46,far*.7); soft=mix(soft,.5,far*.7);
    float al=smoothstep(1.-k-soft*.5,1.-k+soft,pat)*smoothstep(0.,.10,k); if((thinS<1.||race>0.)&&total>total0){ if(race>0.) al=smoothstep(1.-k-mix(soft,.5,race)*.5,1.-k+mix(soft,.5,race),mix(pat,.46,race))*smoothstep(0.,.10,k); float k0=min(k,clamp(total0,0.,1.25)); al=mix(smoothstep(1.-k0-soft*.5,1.-k0+soft,pat)*smoothstep(0.,.10,k0),al,thinS); k=mix(k0,k,thinS); } float film=k*.22*(1.-al);
    float ko=clamp(oldc,0.,.8), alo=smoothstep(1.-ko-.10,1.-ko+.16,mix(pat,a.r,.35))*smoothstep(0.,.10,ko); if((thinL<1.||race>0.)&&oldc>old0){ if(race>0.) alo=smoothstep(1.-ko-mix(.10,.25,race),1.-ko+mix(.16,.5,race),mix(mix(pat,a.r,.35),.46,race))*smoothstep(0.,.10,ko); float q=clamp(old0,0.,.8); alo=mix(smoothstep(1.-q-.10,1.-q+.16,mix(pat,a.r,.35))*smoothstep(0.,.10,q),alo,thinL); ko=mix(q,ko,thinL); } // ageing foam: thin lace, half transparent
    float thick=smoothstep(1.-k,1.-k+.75,pat)*step(.004,total);
    vec2 bump=vec2(0.); if(lf<.98){ float h0=textureGrad(uFoamTex,st*z0,sx*z0,sy*z0).r; bump=(vec2(textureGrad(uFoamTex,st*z0+vec2(.004,0.),sx*z0,sy*z0).r,textureGrad(uFoamTex,st*z0+vec2(0.,.004),sx*z0,sy*z0).r)-h0)*4.6*(1.-lf); } bump*=1.-.4*churn; bump+=(vec2(rT.r,rT.a)-.45)*.9*roll+vec2(c.r-.45,c.a-.45)*.45*(1.-far);
    vec2 bw=bump.x*wd+bump.y*vec2(-wd.y,wd.x); vec3 Nf=normalize(vec3(-S.x*.8-bw.x,1.,-S.y*.8-bw.y));
    bubW=mix(1.,mix(.52,1.10,smoothstep(.18,.80,rT.r*.6+rT.a*.25+c.r*.25)),roll); float dl=max(dot(Nf,uSunDir),0.)*.85+.15*sunIn; float rel=clamp(.62*a.r+.38*c.r+.25*(b.a-.5),0.,1.), bub=mix(.80,1.,c.g)*mix(.58,1.08,smoothstep(.12,.75,rel))*1.; dl+=.18*back0*(1.-dl); // light through spray and lather
    float sl=dot(uSkyAmbient,vec3(.30,.50,.20)); vec3 fc=(sunC*dl+fireE*.55+mix(uSkyAmbient,vec3(sl),.55)*(.6+.5*Nf.y)*mix(1.,mix(.55,1.22,smoothstep(.10,.80,rel)),1.-.6*far))*mix(vec3(.52,.72,.74),vec3(.90,.92,.93),thick)*bub*bubW;
    float at=smoothstep(1.-trail-.07,1.-trail+.15,mix(strk,pat,.30))*smoothstep(0.,.08,trail), ov=max(alo*(.30+.25*ko),at*(.42+.45*trail))*(1.-al); col=mix(col,(sunC*(.25+.75*dl)+uSkyAmbient)*vec3(.44,.60,.64),ov*(.55+.9*c.r)); al*=step(.004,total); col=mix(col,fc,al*mix(.72,.97,thick)); glint*=(1.-al)*(1.-.85*ov)*(1.-.6*min(film*4.,1.)); /* froth is no mirror */ col+=film*(sunC*sunIn+uSkyAmbient)*vec3(.06,.12,.12);
  }
  if(slick.a>.01){ // ice sheet: pale, cracked, frosted edge
    vec4 k1=textureGrad(uFoamTex,vX0/9.,gDx/9.,gDy/9.), k2=textureGrad(uFoamTex,vX0.yx/2.3,gDx.yx/2.3,gDy.yx/2.3); float th=slick.a*1.25+(k1.b-.5)*.5+(k2.a-.5)*.2, ic=smoothstep(.35,.55,th); float crack=smoothstep(.72,.95,k1.r)*.6;
    vec3 al=mix(vec3(.42,.62,.70),vec3(.80,.87,.91),clamp(th*.9+(k2.b-.5)*.5,0.,1.)); al=mix(al,vec3(.12,.30,.38),crack*(1.-smoothstep(.7,1.2,th)*.6)); vec3 Ni=normalize(vec3(-S.x+(k2.r-.5)*.25,1.,-S.y+(k2.a-.5)*.25));
    vec3 Li=al*(sunC*(max(dot(Ni,uSunDir),0.)*.8+.12*sunIn)+uSkyAmbient*.8)+refl*F*.5; col=mix(col,Li,ic); glint*=1.-.8*ic; }
  col+=glint; col=max(col,0.); if(uStormV.y>.5) col=stormFoam(col,normalize(cross(dFdy(vW),dFdx(vW))),dist);
  oCol=vec4(applyAerial(col,uCam,vW),1.);
}`;
