// Volumetric nuclear clouds. The density field is a pure function of position and age (no stored state), so any moment can be shown directly.
// Per cloud: a small light atlas (sun, core glow and sky optical depth), then a reduced-rate raymarch with temporal resolve like the weather clouds.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { AERIAL_GLSL, DEPTH_GLSL } from '../core/glsl.js';
import { Pass, makeRT } from '../post/fullscreen.js';
import { cameraRays } from '../sky/clouds.js';

export const MAX_CLOUDS = 3;
const NX = 64, NY = 80, TX = 10, TY = 8;               // light volume: NX x NX per height slice, NY slices in a TX x TY sheet
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, ss = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); }, lerp = (a, b, t) => a + (b - a) * t;

/** Fireball radius in metres and the clock stretch for a yield in kilotons. Above 5 kt the picture grows slowly, so that the whole mushroom of a big bomb still fits the view from the play area; the stretched clock carries its weight. */
export const fireballRadius = kt => kt <= 5 ? 52 * Math.pow(kt, 0.36) : 92.8 * Math.pow(Math.min(kt, 1000) / 5, 0.16) * Math.pow(Math.max(kt, 1000) / 1000, 0.22); // from a megaton on the ball grows faster again: two kilometres across at a gigaton
export const clock = kt => clamp(Math.pow(kt / 20, 0.15), 0.2, 1.8) * Math.pow(Math.max(kt, 1000) / 1000, -0.01);
/** Planck radiance at 610/550/465 nm, scaled so that 2000 K sits near sunlit white. */
export function blackbody(K, out = [0, 0, 0]) { const q = 1 / Math.max(K, 300) - 1 / 6500; out[0] = 36000 * Math.exp(-23587 * q); out[1] = 36000 * Math.exp(-26160 * q); out[2] = 36000 * Math.exp(-30940 * q); return out; }
/** Surface temperature after T stretched seconds: first pulse, minimum, second pulse, long cooling. */
export function fireTemp(T, burst) {
  if (burst === 'underwater') return T < 0.5 ? 5200 * (1 - T * 1.7) + 300 : 300;
  if (T < 0.05) return 9000; if (T < 0.12) return lerp(9000, 2500, ss(0.05, 0.12, T)); if (T < 0.34) return lerp(2500, 7600, ss(0.12, 0.34, T));
  return Math.max(7600 * Math.pow(1 + (T - 0.34) / 1.4, -0.56), 2500 * Math.exp(-T / 42));
}

/** Geometry of a cloud at age t seconds. Lengths in units of the fireball radius, y from the sea surface. */
export function shape(n, t, o) {
  const T = o.T = Math.max(t, 0) / n.tau, uw = n.burst === 'underwater', sf = n.burst === 'surface', hob = n.hob;
  const life = o.fade = ss(n.life, n.life + 90, t); let h, R, k;
  if (uw) {
    const up = 7.6 * (1 - Math.exp(-Math.pow(T / 4.2, 1.1))), fall = ss(14, 60, T); h = up * (1 - 0.35 * fall) + 0.02; R = 1.1 + 0.24 * up + 1.3 * ss(5, 40, T); k = ss(1, 5, T);
    o.stemR = 0.95 + 0.75 * (1 - Math.exp(-T / 2.5)); o.stemTop = h; o.stemDens = 1 - ss(16, 48, T); o.capDens = ss(1.2, 3.5, T) * (1 - 0.72 * ss(20, 90, T));
    const s = Math.max(0, T - 7); o.surgeR = o.stemR + 3.6 * (1 - Math.exp(-s / 16)) + s * 0.012; o.surgeH = 0.35 + 0.75 * (1 - Math.exp(-s / 9)) - .5 * ss(24, 90, T); o.surgeW = 0.7 + 1.0 * (1 - Math.exp(-s / 20)); o.surgeDens = ss(0, 4, s) * (1 - ss(30, 120, T)); o.surgeFill = 0.75 * ss(3, 18, s);
    o.flare = 0.35; o.neck = 0.5;
  } else {
    const H = sf ? 6.8 : 6.1; const c = 1 - Math.exp(-Math.pow(T / 17, 1.15)); h = hob + H * c + 0.006 * Math.min(T, 200); const grow = T < 0.6 ? Math.pow(Math.max(T, 1e-4) / 0.6, 0.4) : 1;
    R = grow + 0.35 * H * c + 0.8 * ss(20, 140, T); k = ss(2, 8, T);
    const e = sf ? 1 : 1 + 1.6 * clamp(Math.log10(Math.max(n.yieldKt, 1) / 1000) / 3, 0, 1); /* above a megaton the ball almost touches the ground: it draws the dust up sooner */ o.stemR = (sf ? 0.5 : 0.32) + (sf ? 0.5 : 0.45) * ss(4, 50, T); o.stemTop = Math.max(0, h - 0.15 * R) * ss(sf ? 0.8 : 2.2 / e, sf ? 6 : 13 / e, T); o.stemDens = (sf ? 1 : 0.85) * ss(sf ? 0.4 : 2.2 / e, sf ? 2 : 6 / e, T) * (1 - 0.45 * ss(90, 260, T));
    const s = Math.max(0, T - (sf ? 0.7 : 2)); o.surgeR = (sf ? 0.8 : 0.9) + (sf ? 2.4 : 1.15) * (1 - Math.exp(-s / (sf ? 9 : 10))) + s * 0.006; o.surgeH = (sf ? 0.18 : 0.10) + (sf ? 0.36 : 0.18) * (1 - Math.exp(-s / 12)); o.surgeW = (sf ? 0.45 : 0.35) + (sf ? 0.75 : 0.45) * (1 - Math.exp(-s / 14)); o.surgeDens = (sf ? 1 : 0.6) * ss(0, sf ? 3 : 2.5, s) * (1 - ss(sf ? 32 : 14, sf ? 100 : 55, T)); o.surgeFill = sf ? 0.7 : 0.45; if (n.fuel) { o.surgeDens *= 1 - .85 * n.fuel; o.surgeH *= .6; o.stemDens *= 1 - .55 * n.fuel; }
    o.flare = sf ? 1.5 : 1.0; o.neck = 1; o.capDens = 1 - 0.45 * ss(110, 300, T);
  }
  // From a megaton on the head runs into the roof of the weather and spreads as an anvil: about 30 km across and 12 km up at a gigaton, twice as wide as the islands lie apart. big: 0 below a megaton .. 1 at a gigaton
  const m = uw ? 0 : n.big || 0; o.flat = 1; if (m > 0) { const a = ss(5, 42, T); h += m * (4.6 * (1 - Math.exp(-Math.pow(T / 15, 1.3))) + .6 * ss(30, 120, T)); R += m * (2.4 * ss(3, 24, T) + 6.6 * a + 3 * ss(40, 130, T)); o.flat = 1 + 2.4 * m * a; o.stemR *= 1 + 1.1 * m * ss(3, 30, T); o.stemTop = Math.max(o.stemTop, Math.max(0, h - .12 * R / o.flat) * ss(1, 14, T)); o.surgeR += m * 3.2 * (1 - Math.exp(-Math.max(0, T - 2) / 16)); o.surgeH *= 1 + .5 * m; o.surgeDens = Math.max(o.surgeDens, m * .9 * ss(1, 5, T) * (1 - ss(60, 130, T))); }
  o.h = h; o.R = R; o.k = k; o.Rt = R * (uw ? .62 : .66) * k; o.a = R * lerp(1, uw ? .40 : .34, k); o.roll = uw ? 0.8 * ss(2, 30, T) * 3 : 3.4 * Math.pow(Math.max(h - hob, 0) / Math.max(R, 0.1), 0.8);
  o.K = fireTemp(T * (1 + .5 * m), n.burst); o.Kv = seenTemp(T, n.burst); /* the dust it drew up hides the hottest part sooner */ o.bumps = uw ? ss(0.2, 1, T) : ss(0.7, 4.5, T); o.erode = 0.10 * ss(4, 20, T) + 0.5 * ss(80, 240, T) + 1.4 * life;
  // condensation behind the front: humid air chilled by the rarefaction
  const rf = n.frontR ? n.frontR(t) / n.S : 2 + 340 * t / n.S, w0 = uw ? 0.3 : 0.7, w1 = uw ? 4.6 : 3.4; o.wilR = Math.min(rf * 0.93, uw ? 6.5 : 6 + T * .4); o.wilIn = o.wilR * lerp(0.88, 0.66, ss(w0, w0 + 2, T)); o.wilDens = n.humid * ss(w0, w0 + .7, T) * (1 - ss(w1 * .45, w1, T)) * (uw ? 1.3 : 0.42); o.wilHole = ss(w1 * .3, w1, T);
  o.skirt = uw ? 0 : (1 - m) * n.humid * ss(7, 14, T) * (1 - ss(40, 80, T)); o.skirtY = h * 0.52; o.pileus = uw ? 0 : (1 - m) * n.humid * ss(6, 12, T) * (1 - ss(26, 46, T));
  o.W = Math.max(R * (m > 0 ? 1.45 : 1.22), o.surgeDens > 0.01 ? o.surgeR + o.surgeW * 1.25 : 0, o.stemR * 2.6); o.H = Math.max(h + R * 1.2 / o.flat, o.surgeH * 1.6); return o;
}
/** Temperature the eye sees at the surface. Cooler than the light it sends out: a true 6000 K ball would only be a white disc. */
const VT = [0, .05, .1, .3, .7, 1.5, 3, 6, 10, 16, 25, 42, 70], VK = [6500, 5500, 2700, 4300, 3500, 2850, 2450, 2200, 2030, 1860, 1620, 1200, 600];
export function seenTemp(T, burst) { if (burst === 'underwater') return T < .6 ? 4200 * (1 - T * 1.5) + 300 : 300; let i = 0; while (i < VT.length - 2 && T > VT[i + 1]) i++; return lerp(VK[i], VK[i + 1], clamp((T - VT[i]) / (VT[i + 1] - VT[i]))); }

const FIELD = /* glsl */`
uniform highp sampler3D uN3;
uniform vec4 uP1,uP2,uP3,uP4,uP5,uP6,uP7,uP8; uniform vec4 uShear; uniform float uFlat;
// P1 h,R,Rt,a | P2 roll,capDens,erode,bumps | P3 stemR,stemTop,stemDens,scroll | P4 surgeR,surgeH,surgeDens,surgeW | P5 burstY,wilsonR,wilsonDens,wilsonIn | P6 skirtY,skirt,pileus,hole | P7 K,flare,neck,surgeFill | P8 seed xyz, T
float smn(float a,float b,float k){ float h=clamp(.5+.5*(b-a)/k,0.,1.); return mix(b,a,h)-k*h*(1.-h); }
vec3 n3(vec3 p){ return textureLod(uN3,p,0.).rgb; }
bool gIn; vec3 gCut; float gAo,gF; // per part densities: cap, stem, surge | crease shading 0..1
vec3 roll(vec2 q,vec2 dir,float a){ float s=sin(a),c=cos(a); vec2 r=vec2(c*q.x-s*q.y,s*q.x+c*q.y); float n=uP1.z+r.x; return vec3(dir.x*n,r.y,dir.y*n)/uP1.y; }
// returns distance to the next surface (units); den = density, hot = 0..1 depth into the glowing core
float field(vec3 p,bool fine,out float den,out float hot){
  float rho=length(p.xz),R=uP1.y,y=(p.y-uP1.x)*uFlat; den=0.; hot=0.; gCut=vec3(0.); gAo=1.; gF=.5; gIn=false;
  // --- head: rolling ring plus dome
  float dT=length(vec2(rho-uP1.z,y*(1.+.16*step(y,0.))))-uP1.w, dD=(length(vec2(rho/(.86*R),(y-.05*R)/(.43*R)))-1.)*.43*R, dc=uP1.z>.02?smn(dT,dD,.16*R):dT;
  float am=.26*R*uP2.w, far=1e3; vec3 sd=uP8.xyz;
  if(uP2.y>.01){ float lim=dc-am; far=lim/uFlat; if(lim<0.){ gIn=true;
    vec2 q=vec2(rho-uP1.z,y),dir=p.xz/max(rho,1e-3);
    float ax=smoothstep(.25,.75,rho/max(uP1.z,.01))*step(.02,uP1.z); vec3 P0=vec3(p.x,y-uP3.w*.30,p.z)/R; vec3 n;
    vec3 P1=P0; float k1=0.; // the ring turns inside out for ever: two overlapping short turns keep the pattern from stretching
    if(ax<.99) n=n3(P0*.52+sd); if(ax>.01){ float u=uP2.x/1.5,a0=fract(u),a1=fract(u+.5); k1=smoothstep(.15,.85,abs(a0*2.-1.)); vec3 A=roll(q,dir,(a0-.5)*1.5),B=roll(q,dir,(a1-.5)*1.5); vec3 na=vec3(0),nb=vec3(0),so=sd+floor(u)*.37,s1=sd.zxy+floor(u+.5)*.61; if(k1<.99) na=n3(A*.52+so); if(k1>.01) nb=n3(B*.52+s1); vec3 nr=mix(na,nb,k1); P1=k1>.5?B+1.3:A; n=ax<.99?mix(n,nr,ax):nr; }
    float big=n3(vec3(p.x,y,p.z)/R*.17+sd.zxy).b-.5; float f=clamp((n.r*.82+n.g*.18-.22)*1.55,0.,1.);
    float d=dc+am*(.92-1.7*f)-big*.40*R*uP2.w; 
    gF=f; gAo=mix(1.,f,uP2.w); if(fine&&d<.05*R&&(uP2.w>.05||uP7.x>1500.)){ vec3 m=n3((ax>.5?P1:P0)*2.3+sd.yzx); float e=clamp((m.r*.55+m.g*.45-.2)*1.6,0.,1.); d+=(.115*(1.-e*1.5)*uP2.w+uP2.z*.22*(1.-e)*(1.-f))*R; gAo*=mix(.75,1.,e); gF=f*.62+e*.38; }
    float D=smoothstep(0.,.035*R,-d)*uP2.y; D*=1.-clamp(uP2.z*(1.25-f)-.25,0.,.93); gCut.x=D; den=D;
    float core=1.-smoothstep(-.25,.92,(length(vec2(rho-uP1.z,y*1.1))/max(uP1.w,.01))+(f-.5)*mix(.55,1.3,smoothstep(3.,14.,uP8.w))*uP2.w-.38*(1.-smoothstep(5.,17.,uP8.w))*uP2.w); hot=max(core,1.-uP2.w); far=max(d,-.01)/uFlat;
  } }
  // --- stem: waisted column, wider where it enters the head and at the sea
  if(uP3.z>.01){ float v=clamp(p.y/max(uP1.x,.01),0.,1.); float sr=uP3.x*(1.+uP7.y*exp(-p.y/(.75+.4*uP3.x))+uP7.z*.75*smoothstep(.45,1.,v)*smoothstep(.45,1.,v)); float ds=max(rho-sr,(p.y-uP3.y)*.8),as=.62*uP3.x+.10;
    if(ds<as){ gIn=true; float tw=uP8.w*.018+p.y*.11,s=sin(tw),c=cos(tw); vec3 q=vec3(c*p.x-s*p.z,(p.y-uP3.w)*.72,s*p.x+c*p.z)/(uP3.x*1.5+.30); vec3 n=n3(q*.34+sd.yxz); float f=clamp((n.r*.75+n.g*.25-.22)*1.55,0.,1.); float d=ds+as*(.95-1.55*f); gAo=min(gAo,f*1.1);
      if(fine&&d<.1){ vec3 m=n3(q*1.45+sd.zyx); float e=clamp((m.r*.6+m.g*.4-.2)*1.6,0.,1.); d+=as*(.34*(1.-1.5*e)+uP2.z*.5*(1.-e)); }
      float D=smoothstep(0.,.09*uP3.x+.02,-d)*uP3.z*(.55+.45*smoothstep(0.,-.5*sr,ds)); D*=1.-clamp(uP2.z*(1.1-f)-.2,0.,.95); den=1.-(1.-den)*(1.-D); gCut.y=D; hot=max(hot,.75*smoothstep(.55,.95,v)*smoothstep(.2,-.6,ds/sr)); far=min(far,d);
    } else far=min(far,ds-as); }
  // --- base surge: a low ring rolling outward over the water
  if(uP4.z>.01){ float w=uP4.w,hh=uP4.y,in_=step(rho,uP4.x); vec2 q=vec2((rho-uP4.x)/w,p.y/hh); float dr=(length(q)-1.)*min(w,hh); float fl=(p.y-hh*uP7.w*.62)*.8; float dg=in_>.5?min(dr,max(fl,rho-uP4.x)):dr, ag=.80*hh;
    if(dg<ag){ gIn=true; float g=uP8.w*.06; vec3 qn=vec3(p.x,0.,p.z)*(1.5/(uP4.x+w))*1.35; qn.y=p.y*.36/hh-g*.35; vec3 n=n3(qn+sd.xzy); float f=clamp((n.r*.75+n.g*.25-.22)*1.55,0.,1.); float bg=n3(qn*.31+sd).b-.5; gAo=gCut.x+gCut.y>.05?gAo:f*.9+.1; float d=dg+ag*(.95-1.55*f)-bg*hh*1.1;
      if(fine&&d<.25*hh){ vec3 m=n3(qn*3.1+sd.yzx); float e=clamp((m.r*.6+m.g*.4-.2)*1.6,0.,1.); d+=hh*(.20*(1.-1.5*e)+uP2.z*.4*(1.-e)); gAo*=mix(.75,1.,e); }
      float D=smoothstep(0.,.16*hh,-d)*uP4.z*.8; den=1.-(1.-den)*(1.-D); gCut.z=D; far=min(far,d);
    } else far=min(far,dg-ag); }
  return far; }
// thin humid condensation: shell behind the front, collar on the stem, cap over the head
float gMd; // lower bound of the distance to the next mist; 0 inside its zone
float mist(vec3 p){ float m=0.,rho=length(p.xz); gMd=1e3;
  if(uP5.z>.005){ vec3 q=vec3(p.x,p.y-uP5.x,p.z); float d=length(q); gMd=max(max(d-uP5.y,uP5.w*.8-d),0.); if(d<uP5.y&&d>uP5.w*.8){ float n=n3(vec3(p.x*.045,p.y*.16,p.z*.045)+uP8.xyz).b,l=n3(vec3(p.x*.012,p.y*.22,p.z*.012)+uP8.zxy).b; float s=smoothstep(uP5.y,uP5.y*.97,d)*smoothstep(uP5.w*.8,uP5.w*1.12,d); s*=mix(1.,smoothstep(.40,.66,l),.70+.3*uP6.w)*smoothstep(uP6.w*.75-.1,uP6.w*.75+.35,n); m+=uP5.z*s*smoothstep(0.,.25,p.y); } }
  if(uP6.y>.01){ float x=rho-uP3.x*.9,hx=2.3*(.06+.06*clamp(x,0.,1.5)),cy=-x*x*.55-.25*x; gMd=min(gMd,max(max(-x,x-1.5),x>0.&&x<1.5?(min(abs(p.y-uP6.x-cy),abs(p.y-uP6.x*.66-cy))-hx)*.44:0.)); if(gMd<=0.&&x>0.&&x<1.5){ for(int i=0;i<2;i++){ float yy=uP6.x*(i==0?1.:.66)-x*x*.55-.25*x; float n=n3(vec3(p.x,p.y*2.,p.z)*.09+uP8.xyz*float(i+1)).b; m+=uP6.y*.42*exp(-pow((p.y-yy)/(.06+.06*x),2.))*smoothstep(0.,.2,x)*smoothstep(1.5,.5,x)*smoothstep(.45,.66,n); } } }
  if(uP6.z>.01){ float R=uP1.y; vec2 q=vec2(rho/(.98*R),(p.y-uP1.x-.22*R)/(.80*R)); float d=(length(q)-1.)*R,o=max((abs(d-.02)-.08*R)*.8,(.15-q.y)*.80*R); gMd=min(gMd,max(o,0.)); if(o<0.){ float n=n3(p*.05/R*3.+uP8.xyz).b; m+=uP6.z*.30*exp(-pow((d-.02)/(.035*R),2.))*smoothstep(.45,.95,q.y)*smoothstep(.42,.66,n); } }
  return m; }`;

const LV_GLSL = /* glsl */`
uniform sampler2D uLV; uniform vec4 uBox; uniform vec4 uSlot; // box W,H used by the bake | slot row, 1/rows
vec4 lvTile(vec2 xz,float k){ vec2 t=vec2(mod(k,${TX}.),floor(k/${TX}.)); vec2 u=(t+(clamp(xz,0.,1.)*${NX - 1}.+.5)/${NX}.)/vec2(${TX}.,${TY}.); u.y=(u.y+uSlot.x)*uSlot.y; return textureLod(uLV,u,0.); }
vec4 lightAt(vec3 p){ vec2 xz=p.xz/(2.*uBox.x)+.5; float k=clamp(p.y/uBox.y*${NY}.-.5,0.,${NY - 1}.),f=floor(k); vec4 r=mix(lvTile(xz,f),lvTile(xz,min(f+1.,${NY - 1}.)),k-f); vec2 e=abs(xz-.5)*2.; return mix(r,vec4(1.,0.,1.,1.),smoothstep(.94,1.,max(max(e.x,e.y),p.y/uBox.y))); }`;

// r: sun transmittance (softened), g: core glow fluence, b: sky visibility
const LIGHT_FRAG = FIELD + /* glsl */`
uniform vec3 uKeyDir; uniform vec4 uBox; uniform float uSig;
void main(){ vec2 px=floor(gl_FragCoord.xy); px.y=mod(px.y,${NX * TY}.); vec2 t=floor(px/${NX}.),c=px-t*${NX}.; float k=t.x+t.y*${TX}.;
  vec3 p=vec3((c.x/${NX - 1}.*2.-1.)*uBox.x,(k+.5)/${NY}.*uBox.y,(c.y/${NX - 1}.*2.-1.)*uBox.x); float d,h;
  vec3 l=normalize(vec3(uKeyDir.x,max(uKeyDir.y,.03),uKeyDir.z)); l.xz-=uShear.xy*l.y; float od=0.,s=.05*uP1.y,x=s*.5;
  for(int i=0;i<13;i++){ field(p+l*(x+s*.5),false,d,h); od+=d*s; x+=s; s*=1.22; }
  float up=0.; s=.12*uP1.y; x=0.; for(int i=0;i<5;i++){ field(p+vec3(0,x+s*.5,0),false,d,h); up+=d*s; x+=s; s*=1.45; }
  float g=0.; if(uP7.x>700.){ float r=length(p.xz); vec3 c0=vec3(p.xz/max(r,1e-3)*uP1.z,uP1.x).xzy,v=c0-p; float L=length(v),q=max(L-uP1.w*.45,0.),o2=0.; v/=max(L,1e-3); for(int i=0;i<7;i++){ field(p+v*q*(float(i)+.5)/7.,false,d,h); o2+=d*q/7.; }
    float a=uP1.w*.7; g=a*a/(L*L+a*a)*(1.+2.*step(.02,uP1.z))*.6*(exp(-o2*uSig*.09)*.75+.25*exp(-o2*uSig*.025)); }
  o=vec4(exp(-od*uSig*.15),g,exp(-up*uSig*.07),1.); }`;

const TRACE_FRAG = AERIAL_GLSL + DEPTH_GLSL + FIELD + LV_GLSL + /* glsl */`
uniform vec3 uCam,uRayF,uRayX,uRayY,uKeyDir,uCloudSunLo,uCloudSunHi,uAmbTop,uAmbBot,uGlow,uColCap,uColStem,uColSurge,uFillDir,uFillCol; uniform vec3 uCamU; uniform vec4 uPix,uMarchN; uniform float uFull,uSig,uS; uniform sampler2D uDepth;
float hg(float c,float g){return .0795775*(1.-g*g)/pow(1.+g*g-2.*g*c,1.5);}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 bb(float K){ float q=1./max(K,500.)-1./6500.; return min(36000.*exp(-vec3(23587.,26160.,30940.)*q),vec3(30000.)); }
void main(){
  o0=vec4(0,0,0,1); o1=vec4(0,0,0,1); vec2 px=floor(gl_FragCoord.xy),uv=uFull>.5?vUv:(px*2.+uPix.zw+.5)/uPix.xy,n=uv*2.-1.; vec3 r=uRayF+n.x*uRayX+n.y*uRayY; float rl=length(r); vec3 rd=r/rl;
  float ts=1e9; if(uFull<.5){ float d=textureLod(uDepth,uv,0.).r; if(d<1.) ts=viewZ(d)*rl/uS; }
  // bounds: box around everything solid, sphere around the condensation shell
  vec3 ro=uCamU; float sy=max(abs(uShear.x),abs(uShear.y))*uP1.x; vec3 bmin=vec3(-uBox.x-sy,0.,-uBox.x-sy),bmax=vec3(uBox.x+sy,uBox.y,uBox.x+sy),iv=1./(rd+vec3(1e-6)); vec3 a=(bmin-ro)*iv,b=(bmax-ro)*iv,lo=min(a,b),hi=max(a,b); float t0=max(max(lo.x,lo.y),max(lo.z,0.)),t1=min(hi.x,min(hi.y,hi.z)); float s0=1e9,s1=-1.;
  if(uP5.z>.005){ vec3 q=ro-vec3(0,uP5.x,0); float B=dot(q,rd),C=dot(q,q)-uP5.y*uP5.y,D=B*B-C; if(D>0.){ D=sqrt(D); s0=max(-B-D,0.); s1=-B+D; if(rd.y<0.) s1=min(s1,ro.y/-rd.y); } }
  bool bx=t1>t0; if(!bx){ t0=1e9; t1=-1.; } float te=min(t0,s1>s0?s0:1e9),tx=max(t1,s1>s0?s1:-1.); if(tx<=te) return;
  float jit=fract(ign(px)+uMarchN.w),mu=dot(rd,uKeyDir),mf=dot(rd,uFillDir); vec3 ph=vec3(mix(hg(mu,.72),hg(mu,-.2),.5),mix(hg(mu,.4),hg(mu,-.1),.5),.0795775)*vec3(1.,.8,.75);
  float base=uP1.y*uMarchN.y,t=te+jit*base,T=1.,tw=0.,sw=0.,en=-1.; vec3 C=vec3(0); float clip=1e9,wide=s1>s0&&uP6.y+uP6.z<=.01?uP5.y/70.:0., // the condensation shell is smooth: its own step, so that a ray gets through all of it
    mstep=uP6.y+uP6.z>.01?1.:floor(clamp(.04/max(uP5.z,.005),1.,4.)); int N=int(uMarchN.x);
  vec3 em=bb(uP7.x);
  for(int i=0;i<N;i++){
    if(t>tx||T<.01||t>clip) break;
    vec3 p=ro+rd*t; p.xz-=uShear.xy*p.y+uShear.zw; float st=max(base,t*uMarchN.z),den=0.,hot=0.,d=1e3; gIn=false; if(t>=t0-st&&t<=t1) d=field(p,true,den,hot); else if(t<t0) d=t0-t;
    bool mo=s1>s0||uP6.y+uP6.z>.01; float m=0.; gMd=1e3; if((s1>s0&&t>=s0&&t<=s1)||uP6.y+uP6.z>.01) m=mist(p); else if(t<s0&&s1>s0) gMd=s0-t; float adv=max(st,d*.75);
    float mst=st; if(mo){ float s=st*(gIn?2.5:max(2.5,wide/st)); adv=min(adv,s); if(wide>0.&&!gIn) mst=adv; if(!gIn&&d*.75>=s) adv=s*max(1.,floor(min(d*.9/s-.34,gMd>0.?gMd*.95/s:mstep))); } // mist needs short steps: whole ones are skipped where neither mist nor cloud can be
    if(den>.01&&t*uS<4800.){ vec3 w=n3(p*uS/64.); den*=1.-(1.-smoothstep(900.,4800.,t*uS))*(1.-den*.45)*clamp(1.35-1.5*w.r-.5*w.g,0.,1.)*.9*uP2.w; float nr=1.-smoothstep(900.,4800.,t*uS); gAo*=mix(1.,.5+.8*w.r,nr); gF=clamp(gF+(w.r*.6+w.g*.4-.45)*.9*nr,0.,1.); } // close up: another octave
    den*=mix(.04,1.,smoothstep(70.,700.,t*uS)); // spray and smoke right around the camera stay thin enough to play in
    if(den+m>.002){
      if(en<0.){ en=t; if(ts>t) clip=ts; } // something solid stands inside the cloud: stop there. Things in front are handled by the composite.
      adv=mst; vec3 S=vec3(0),sun=mix(uCloudSunLo,uCloudSunHi,clamp(p.y*uS/3500.,0.,1.)); if(den>0.){ vec3 cut=gCut; float ao=mix(.24,1.14,smoothstep(.08,.80,gAo)); float ab=max(cut.x+cut.y+cut.z,1e-4); float d1,h1,near=0.; vec3 lk=uKeyDir; lk.xz-=uShear.xy*lk.y; vec4 lv=lightAt(p+lk*.10*uP1.y);
      if(den>.01&&T>.06){ field(p+lk*.035*uP1.y,false,d1,h1); near=d1*.05; field(p+lk*.11*uP1.y,false,d1,h1); near+=d1*.09; near*=uP1.y*uSig*.66; }
      float s=lv.r; vec3 alb=(uColCap*cut.x+uColStem*cut.y+uColSurge*cut.z)/ab; alb*=ao; if(den<.002) alb=vec3(.97);
      float s4=s*s; s4*=s4; float ms=ph.x*s4*exp(-near)+ph.y*s*exp(-near*.45)+ph.z*sqrt(s)*exp(-near*.18);
      S=alb*(sun*ms*3.6*mix(1.,1.-exp(-den*3.-near),.35)); float up=clamp(p.y/uBox.y,0.,1.);
      S+=alb*(uAmbTop*lv.b*(.55+.35*up)+uAmbBot*(.38-.22*up))*mix(1.,.62,min(near*.7,1.)); 
      S+=alb*uFillCol*(.12+.5*hg(mf,.3))*exp(-near*.5);
      float glow=lv.g*(1.-.35*den); S+=alb*uGlow*glow*exp(-near*.12);
      if(uP7.x>700.&&hot>.0){ // skin of the fireball: bright cells between darker seams at first, later dark crust with fire in the cracks; cooler towards the limb
        float T1=uP8.w,r2=length(p.xz),v; vec3 q=vec3(p.xz*(1.-min(uP1.z/max(r2,1e-3),1.)),p.y-uP1.x).xzy; q/=max(length(q),1e-3); float lim=clamp(dot(q,-rd),0.,1.); v=mix(gF,1.-gF,smoothstep(0.,.3,(T1-2.2)/4.5-.35*(1.-q.y))); // the crust spreads from the top down
        float k=uP7.x*mix(1.,mix(.64,1.16,smoothstep(.18,.80,v)),smoothstep(.2,1.1,T1)*.85+.15)*mix(.80,1.,sqrt(lim))*mix(1.,mix(.84,1.04,hot),uP2.w); S+=bb(k)*smoothstep(.0,.35,hot)*smoothstep(0.,.25,den); } }
      if(m>0.){ float wm=m/(m+den*uSig); S=mix(S,vec3(.95)*(sun*(ph.y+ph.z)*2.6+uAmbTop*.75+uAmbBot*.3)+uGlow*.8*uP1.w*uP1.w/(dot(p-vec3(0,uP1.x,0),p-vec3(0,uP1.x,0))+uP1.w*uP1.w),wm); }
      float sg=den*uSig+m*.55,al=1.-exp(-sg*adv); C+=T*al*S; tw+=T*al*t; sw+=T*al; T*=1.-al; }
    t+=adv; }
  if(sw<.004) return; T=clamp((T-.01)/.99,0.,1.); float al=1.-T,dist=tw/sw*uS; vec3 wp=uCam+rd*dist; vec3 col=applyAerial(C/sw,uCam,wp);
  o0=vec4(col*al,T); o1=vec4(dist*al,en*uS*al,0.,T); }`;

const RESOLVE_FRAG = /* glsl */`
uniform sampler2D uLow,uLowD,uHist,uHistD; uniform mat4 uPrevVP; uniform vec3 uCam,uRayF,uRayX,uRayY,uMove; uniform vec4 uPix; uniform float uReset,uFast;
void main(){
  ivec2 hp=ivec2(gl_FragCoord.xy),off=ivec2(uPix.zw),mxp=textureSize(uLow,0)-1; bool fresh=((hp-off)&1)==ivec2(0); vec2 lsz=vec2(mxp+1),luv=(gl_FragCoord.xy-uPix.zw+.5)/(2.*lsz);
  ivec2 lp=clamp(fresh?hp/2:(hp-off+1)/2,ivec2(0),mxp); vec4 bil=textureLod(uLow,luv,0.),bd=textureLod(uLowD,luv,0.),cur=fresh?texelFetch(uLow,lp,0):bil,cd=fresh?texelFetch(uLowD,lp,0):bd;
  vec4 mn=vec4(1e9),mx=vec4(-1e9),m1=vec4(0),m2=vec4(0); vec2 D=vec2(0.); float W=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 q=clamp(lp+ivec2(x,y),ivec2(0),mxp); vec4 v=texelFetch(uLow,q,0),w=texelFetch(uLowD,q,0); v.rgb=v.rgb/(1.+max(v.r,max(v.g,v.b))*.1); mn=min(mn,v);mx=max(mx,v);m1+=v;m2+=v*v; D+=w.rg; W+=1.-w.a; }
  if(W<.002){ o0=vec4(0,0,0,1); o1=vec4(0.,0.,0.,1.); return; }
  float dm=D.x/W; vec2 n=vUv*2.-1.; vec3 rd=normalize(uRayF+n.x*uRayX+n.y*uRayY),wp=uCam+rd*dm-uMove; vec4 c=uPrevVP*vec4(wp,1.); vec2 pu=c.xy/c.w*.5+.5; bool ok=c.w>0.&&pu.x>0.&&pu.x<1.&&pu.y>0.&&pu.y<1.&&uReset<.5;
  vec4 r=cur; if(ok){ m1/=9.; vec4 sd=sqrt(max(m2/9.-m1*m1,0.)),h=max(textureLod(uHist,pu,0.),0.); h.rgb=h.rgb/(1.+max(h.r,max(h.g,h.b))*.1); h=clamp(h,max(mn,m1-sd*1.7),min(mx,m1+sd*1.7)); vec4 k=cur; k.rgb=k.rgb/(1.+max(k.r,max(k.g,k.b))*.1);
    float mv=clamp(length((pu-vUv)*uPix.xy)*.5,0.,1.); r=mix(h,k,mix(fresh?mix(.10,.30,mv):mix(.012,.06,mv),fresh?.8:.45,uFast)); r.rgb=r.rgb/max(1.-max(r.r,max(r.g,r.b))*.1,1e-4); }
  o0=vec4(max(r.rgb,0.),clamp(r.a,0.,1.)); o1=vec4(dm,D.y/W,0.,1.); }`;

const NOISE_BAKE = /* glsl */`
uniform float uZ;
vec3 h3(ivec3 c,int per){ c=((c%per)+per)%per; uvec3 v=uvec3(c)+uvec3(41u); v=v*1664525u+1013904223u; v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y; return vec3(v&0xffffffu)/16777215.; }
float lobes(vec3 p,int per){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p); float d=9.; for(int k=0;k<27;k++){ ivec3 o=ivec3(k%3,(k/3)%3,k/9)-1; vec3 q=vec3(o)+h3(i+o,per)-f; d=min(d,dot(q,q)); } return max(0.,1.-d*1.45); }
float grad(vec3 p,int per){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.); float r[8]; for(int k=0;k<8;k++){ ivec3 o=ivec3(k&1,(k>>1)&1,k>>2); r[k]=dot(h3(i+o,per)*2.-1.,f-vec3(o)); }
  return mix(mix(mix(r[0],r[1],u.x),mix(r[2],r[3],u.x),u.y),mix(mix(r[4],r[5],u.x),mix(r[6],r[7],u.x),u.y),u.z); }
void main(){ vec3 p=vec3(vUv,uZ); vec3 w=vec3(grad(p*4.,4),grad(p*4.+vec3(0,0,2),4),grad(p.zxy*4.,4))*.05; vec3 q=p+w;
  float a=lobes(q*4.,4),b=lobes(q*9.,9),c=lobes(q*19.,19),d=lobes(q*38.,38);          // rounded bulges on bulges: cauliflower
  float g=0.,am=.5; int f=3; for(int k=0;k<4;k++){ g+=am*grad(p*float(f),f); am*=.55; f*=2; }
  o=vec4(a*.60+b*.28+c*.12,b*.30+c*.42+d*.28,clamp(g*1.15+.5,0.,1.),1.); }`;

const UP = [1, 2, 3, 4, 5, 6, 7, 8].map(i => 'uP' + i);
export class NukeClouds {
  constructor(renderer, sky) {
    this.renderer = renderer; this.sky = sky; this.list = []; this.active = false; this.frame = 0; this.reset = true; this.onScreen = false;
    const prev = renderer.getRenderTarget(), NS = 96; this.noise = new THREE.WebGL3DRenderTarget(NS, NS, NS, { depthBuffer: false, format: THREE.RGBAFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.noise.texture.wrapS = this.noise.texture.wrapT = this.noise.texture.wrapR = THREE.RepeatWrapping; const bake = new Pass('dw-nuke-noise', NOISE_BAKE, { uZ: { value: 0 } }); for (let z = 0; z < NS; z++) { bake.uniforms.uZ.value = (z + .5) / NS; bake.render(renderer, this.noise, z); } bake.dispose(); renderer.setRenderTarget(prev);
    const V4 = () => ({ value: new THREE.Vector4() }), V3 = () => ({ value: new THREE.Vector3() }), u = this.u = { uN3: { value: this.noise.texture }, uShear: V4(), uFlat: { value: 1 }, uBox: V4(), uSlot: V4(), uSig: { value: 8 }, uS: { value: 1 }, uLV: { value: null }, uKeyDir: sky.clouds.keyDir, uCamU: V3(), uGlow: V3(), uColCap: V3(), uColStem: V3(), uColSurge: V3(), uFillDir: V3(), uFillCol: V3(), uFull: { value: 0 }, uPix: V4(), uMarchN: { value: new THREE.Vector4(110, .03, .001, 0) }, uDepth: { value: null } };
    for (const k of UP) u[k] = V4(); const L = sky.clouds.light, ray = this.ray = { uCam: V3(), uRayF: V3(), uRayX: V3(), uRayY: V3() };
    this.lv = null; this.low = null; this.hist = null; this.hi = 0; this.vp = new THREE.Matrix4(); this.prevVP = new THREE.Matrix4(); this.w = this.h = 0; this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); this.black.needsUpdate = true;
    this.light = new Pass('dw-nuke-light', LIGHT_FRAG, u);
    this.trace = new Pass('dw-nuke-trace', TRACE_FRAG, { ...env.u, ...u, ...ray, uCloudSunLo: L.uCloudSunLo, uCloudSunHi: L.uCloudSunHi, uAmbTop: L.uAmbTop, uAmbBot: L.uAmbBot }, { mrt: 2, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor });
    this.resolve = new Pass('dw-nuke-resolve', RESOLVE_FRAG, { ...ray, uLow: { value: null }, uLowD: { value: null }, uHist: { value: null }, uHistD: { value: null }, uPrevVP: { value: this.prevVP }, uMove: V3(), uPix: u.uPix, uReset: { value: 1 }, uFast: { value: 0 } }, { mrt: 2 });
    this._o = {}; this._bb = [0, 0, 0]; this._tick = 0; this.windX = this.windZ = 0;
    sky.faceExtra = (rt, F, X, Y, cam) => this.renderFace(rt, F, X, Y, cam);
  }
  get texture() { return this.active && this.hist ? this.hist[this.hi].textures[0] : this.black; }
  get distanceTexture() { return this.active && this.hist ? this.hist[this.hi].textures[1] : this.black; }
  _targets() { if (this.lv) return; this.lv = makeRT(NX * TX, NX * TY * MAX_CLOUDS); const M = { count: 2 }; this.low = makeRT(4, 4, M); this.hist = [makeRT(4, 4, M), makeRT(4, 4, M)]; this.u.uLV.value = this.lv.texture; this.w = 0; }
  /** Link the shaders ahead of the first detonation. */
  /** Draws everything once at a tiny size: the driver builds its machine code at the first draw, two seconds that belong in the loading screen. */
  warm(camera, depth, sea, target) {
    const r = this.renderer, gl = r.getContext(), p = r.getRenderTarget(), n = this.add({ x: camera.position.x, z: camera.position.z - 900, sea: 0, y: 300, yieldKt: 20 }); n.t = 6; this.update(.01); this.render(camera, depth, 32, 32, null);
    if (this.sky?.faceRT) this.renderFace(this.sky.faceRT, new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), camera.position); if (sea) sea.render(r, target);
    r.setRenderTarget(this.hist[0]); gl.finish(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.HALF_FLOAT, new Uint16Array(4)); this.clear(); this.w = this.h = 0; r.setRenderTarget(p);
  }
  async compileAsync() { this._targets(); const r = this.renderer, p = r.getRenderTarget(), j = [this.light.compile(r, this.lv), this.trace.compile(r, this.low), this.resolve.compile(r, this.hist[0])]; r.setRenderTarget(p); await Promise.all(j); }
  /** o = {x,z, sea (surface height), y (burst height above it, m), yieldKt, burst:'airburst'|'surface'|'underwater', land?, humid?, scale?, life?, frontR?(t)} */
  add(o) {
    this._targets(); if (this.list.length >= MAX_CLOUDS) this.list.splice(0, 1); const S = fireballRadius(o.yieldKt) * (o.scale || 1), used = new Set(this.list.map(n => n.slot)); let slot = 0; while (used.has(slot)) slot++;
    const n = { x: o.x, z: o.z, sea: o.sea || 0, S, hob: Math.max(0, o.y || 0) / S, yieldKt: o.yieldKt, burst: o.burst || 'airburst', big: clamp(Math.log10(Math.max(o.yieldKt, 1) / 1000) / 3, 0, 1), land: o.land || 0, humid: o.humid ?? 1, tau: clock(o.yieldKt) * (o.slow || 1), life: o.life || 300, frontR: o.frontR || null, t: 0, slot, seed: [Math.random(), Math.random(), Math.random()], s: {}, fresh: true, drift: [0, 0], fuel: o.fuel || 0 };
    this.list.push(n); this.active = true; if (this.list.length === 1) this.reset = true; shape(n, 0, n.s); return n;
  }
  clear() { this.list.length = 0; this.active = false; this.reset = true; this.sky.fastCube = false; }
  /** Advance ages. Also returns the strongest light source for the caller. */
  update(dt) {
    let best = null, bi = 0; const L = this.list;
    for (let i = 0; i < L.length;) { const n = L[i]; n.t += dt; if (n.t > n.life + 90) { L.splice(i, 1); continue; } shape(n, n.t, n.s); const c = this.output(n); if (c.I > bi) { bi = c.I; best = n; } i++; }
    if (!L.length && this.active) this.clear(); this.brightest = best; return best;
  }
  /** Light output: radiant intensity (irradiance x m2) with colour. */
  output(n) { const c = n.out || (n.out = { I: 0, r: 1, g: 1, b: 1, y: 0, radius: 1, K: 0 }), b = blackbody(n.s.K, this._bb), rr = (n.s.k > 0.5 ? n.s.a * 1.5 : n.s.a) * n.S, soot = Math.exp(-n.s.T * 0.05), m = (b[0] + b[1] + b[2]) / 3; const I = Math.min(m, 30000) * 3.14 * rr * rr * soot; blackbody((n.s.K * 2 + n.s.Kv) / 3, b); const mx = Math.max(b[0], 1e-9); c.I = I; const k = 3 / (1 + b[1] / mx + b[2] / mx); c.r = k; c.g = b[1] / mx * k; c.b = b[2] / mx * k; c.y = n.sea + n.s.h * n.S; c.radius = rr; c.I *= 1 + 7 * ss(1.5, 6, n.s.T); c.K = n.s.K; return c; }
  _bind(n, cam) {
    const u = this.u, s = n.s, S = n.S, sig = 34 / Math.max(s.R, .6), T = s.T, W = Math.hypot(env.wind) || 0, w = W * n.t / S, wx = Math.cos(env.windDir) * w, wz = Math.sin(env.windDir) * w, H = Math.max(s.h, 1);
    u.uP1.value.set(s.h, s.R, s.Rt, s.a); u.uP2.value.set(s.roll, s.capDens, s.erode, s.bumps); u.uP3.value.set(s.stemR, s.stemTop, s.stemDens, s.T * 0.16 + s.h * 0.8); u.uP4.value.set(s.surgeR, Math.max(s.surgeH, .01), s.surgeDens * (1 - s.fade), Math.max(s.surgeW, .01)); const ci = Math.hypot(cam.x - n.x, cam.y - n.sea - n.hob * S, cam.z - n.z) / S / Math.max(s.wilR, .1); u.uP5.value.set(Math.max(n.hob, 0), s.wilR, s.wilDens * (.10 + .90 * ss(.95, 1.35, ci)), s.wilIn); u.uP6.value.set(s.skirtY, s.skirt, s.pileus, s.wilHole); u.uP7.value.set(s.Kv, s.flare, s.neck, s.surgeFill); u.uP8.value.set(n.seed[0], n.seed[1], n.seed[2], T);
    u.uShear.value.set(wx * .75 / H, wz * .75 / H, wx * .25, wz * .25); u.uSig.value = sig; u.uFlat.value = s.flat || 1; u.uS.value = S; u.uSlot.value.set(n.slot, 1 / MAX_CLOUDS, 0, 0); u.uCamU.value.set((cam.x - n.x) / S, (cam.y - n.sea) / S, (cam.z - n.z) / S);
    const b = blackbody(s.Kv, this._bb), so = 0.22; u.uGlow.value.set(Math.min(b[0], 2e4) * so, Math.min(b[1], 2e4) * so, Math.min(b[2], 2e4) * so);
    // smoke colour: nitrogen-oxide brown in the young head, bleaching to condensed white; water spray is white, land dust tan
    const wh = ss(6, 38, T), uw = n.burst === 'underwater', q = n.land; if (uw) { u.uColCap.value.set(.97, .97, .97); u.uColStem.value.set(.95, .96, .97); u.uColSurge.value.set(.96, .965, .97); }
    else { u.uColCap.value.set(lerp(.74, .95, wh), lerp(.58, .915, wh), lerp(.46, .88, wh)); if (n.fuel) u.uColCap.value.multiplyScalar(lerp(1, .42, n.fuel)); u.uColStem.value.set(lerp(.79, .62, q), lerp(.765, .51, q), lerp(.74, .40, q)); u.uColSurge.value.set(lerp(.72, .60, q), lerp(.74, .50, q), lerp(.77, .39, q)); if (n.fuel) { u.uColStem.value.setScalar(lerp(.9, .2, n.fuel)); u.uColSurge.value.setScalar(lerp(.9, .45, n.fuel)); }
      if (n.big > 0) { const g = Math.min(1, n.big * 1.4), mix = (v, r, gr, b, k) => v.set(lerp(v.x, r, k), lerp(v.y, gr, k), lerp(v.z, b, k)); mix(u.uColCap.value, .235, .185, .145, g * .95); mix(u.uColStem.value, .17, .13, .10, g * .96); mix(u.uColSurge.value, .30, .24, .185, g * (.4 + .5 * q)); } } // earth and ash by the cubic kilometre: brown to grey, no fair-weather white
  }
  /** Called by the pipeline after the opaque pass: writes texture + distanceTexture at full resolution. */
  render(camera, depth, W, H, timer) {
    this.onScreen = false; const L = this.list; if (!L.length) return; this._targets(); const r = this.renderer, u = this.u, f = this.frame++, q = env.quality, lw = Math.ceil(W / 2), lh = Math.ceil(H / 2);
    if (this.w !== lw || this.h !== lh) { this.w = lw; this.h = lh; this.low.setSize(lw, lh); for (const x of this.hist) x.setSize(lw * 2, lh * 2); this.reset = true; }
    cameraRays(camera, this.ray); const cam = this.ray.uCam.value; u.uPix.value.set(lw * 2, lh * 2, f & 1, ((f >> 1) ^ f) & 1); u.uDepth.value = depth; u.uFull.value = 0;
    // light volumes: every frame while things move fast, then one cloud in turn every few frames
    timer?.begin('nuke.light'); const ac = r.autoClear; for (let i = 0; i < L.length; i++) { const n = L[i], every = n.s.T < 3 ? 1 : n.s.T < 20 ? 2 : 4; if (!n.fresh && (f + i) % every) continue; n.fresh = false; n.box = [n.s.W, n.s.H]; this._bind(n, cam); u.uBox.value.set(n.s.W, n.s.H, 0, 0); this.lv.scissorTest = true; this.lv.scissor.set(0, n.slot * NX * TY, NX * TX, NX * TY); this.light.render(r, this.lv); } timer?.end();
    r.setRenderTarget(this.low); const cc = r.getClearColor(_c), ca = r.getClearAlpha(); r.setClearColor(0x000000, 1); r.clear(true, false, false); r.setClearColor(cc, ca); r.autoClear = ac;
    L.sort((a, b) => (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2 - (a.x - cam.x) ** 2 - (a.z - cam.z) ** 2); let fast = 0;
    timer?.begin('nuke.trace'); for (const n of L) { this._bind(n, cam); u.uBox.value.set(n.box[0], n.box[1], 0, 0); const M = u.uMarchN.value; M.x = q === 'medium' ? 90 : q === 'ultra' ? 220 : 150; M.y = q === 'medium' ? .04 : q === 'ultra' ? .014 : .021; M.z = 2.0 * this.ray.uRayY.value.length() / lh; M.w = ((f >> 2) * .61803399 + (f & 3) * .25) % 1; this._fill(n, L); this.trace.render(r, this.low); fast = Math.max(fast, 1 - ss(1.2, 5, n.s.T)); } timer?.end();
    const R = this.resolve.uniforms, prev = this.hist[this.hi]; this.hi ^= 1; this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); R.uLow.value = this.low.textures[0]; R.uLowD.value = this.low.textures[1]; R.uHist.value = prev.textures[0]; R.uReset.value = this.reset ? 1 : 0; R.uFast.value = fast; R.uMove.value.set(0, this._lift(L), 0);
    timer?.begin('nuke.resolve'); this.resolve.render(r, this.hist[this.hi]); timer?.end(); this.prevVP.copy(this.vp); this.reset = false; this.onScreen = true;
  }
  _lift(L) { const n = L[L.length - 1], y = n.s.h * n.S, d = n.ly === undefined ? 0 : (y - n.ly) * .8; n.ly = y; return clamp(d, -20, 20); }
  // light of one cloud on another
  _fill(n, L) { const u = this.u; u.uFillCol.value.set(0, 0, 0); if (n.big > .3 && n.s.T > 3 && n.s.T < 70) { n.bolt ||= { t: 0, on: 0, d: [1, 0, 0] }; const b = n.bolt; if (n.t > b.t) { b.t = n.t + .25 + Math.random() * 1.9; b.on = n.t + .07 + Math.random() * .16; const a = Math.random() * 6.283; b.d = [Math.cos(a) * .8, .6 - Math.random(), Math.sin(a) * .8]; b.e = 6 + 26 * Math.random() ** 2; } if (n.t < b.on) { const e = b.e * (.55 + .45 * Math.random()); u.uFillCol.value.set(e * .62, e * .74, e); u.uFillDir.value.set(...b.d).normalize(); } } /* lightning inside the column lights it from within */ for (const m of L) if (m !== n && m.out) { const dx = m.x - n.x, dy = m.out.y - n.out.y, dz = m.z - n.z, d2 = dx * dx + dy * dy + dz * dz + m.out.radius ** 2, d = Math.sqrt(d2), E = Math.min(m.out.I / d2, 3000); if (E > u.uFillCol.value.x) { u.uFillCol.value.set(E * m.out.r, E * m.out.g, E * m.out.b); u.uFillDir.value.set(dx / d, dy / d, dz / d); } } }
  renderFace(rt, F, X, Y, cam) {
    if (!this.list.length || !this.list[0].box) return false; const u = this.u, y = this.ray, r = this.renderer, M = u.uMarchN.value, sv = [y.uCam, y.uRayF, y.uRayX, y.uRayY].map((q, i) => { const o = q.value; q.value = [cam, F, X, Y][i]; return o; });
    r.setRenderTarget(rt); const cc = r.getClearColor(_c), ca = r.getClearAlpha(); r.setClearColor(0x000000, 1); r.clear(true, false, false); r.setClearColor(cc, ca); u.uFull.value = 1;
    for (const n of this.list) if (n.box) { this._bind(n, cam); u.uBox.value.set(n.box[0], n.box[1], 0, 0); M.set(60, .07, .008, 0); this.trace.render(r, rt); } u.uFull.value = 0; [y.uCam, y.uRayF, y.uRayX, y.uRayY].forEach((q, i) => { q.value = sv[i]; }); return true;
  }
  dispose() { for (const t of [this.noise, this.lv, this.low, ...(this.hist || []), this.black]) t?.dispose(); for (const p of [this.light, this.trace, this.resolve]) p.dispose(); if (this.sky) this.sky.faceExtra = null; }
}
const _c = new THREE.Color();
