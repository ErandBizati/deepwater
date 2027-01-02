// World layout: the one place that says where things are. Pure data + the GLSL height function that uses it.
import { CITY_COAST, HOOK_LINE, KEYS, ISLETS, CANALS, WATER, PADS, HILL, SITES, SINK } from './plan.js';
export const RES = 4096, CELL = 2, SIZE = RES * CELL;       // 8192 m, 2 m per texel
export const ORIGIN_X = -2049, ORIGIN_Z = -4097;            // min corner; texel centres fall on even metres
/** The first map (version 1-4): its texels keep their exact values. i0, j0 = where its first texel lies in the grid. patch = the only part of it the new keys may change. */
export const OLD = { res: 2048, i0: 200, j0: 1024, x0: -1649, z0: -2049, x1: 2447, z1: 2047, patch: { x0: 1399, z0: 851, x1: 2447, z1: 2047 } };
export const DEEP = -140;
// [centreX, centreZ, radiusX, radiusZ, rotation, bare 0..1 (sand cay)]
export const ISLANDS = [
  [1490, 30, 175, 500, 0.10, 0], [1235, -800, 85, 140, 0.5, 0], [1330, 850, 120, 190, -0.4, 0],
  [170, -1470, 400, 125, 0.08, 0], [-260, 1500, 330, 105, -0.1, 0], [-1180, -430, 85, 175, 0.2, 0],
  [2080, 260, 95, 240, -0.2, 0], [1085, 330, 24, 62, 0.35, 1], [1110, -330, 18, 46, -0.3, 1], [1900, -620, 60, 130, 0.7, 0],
];
// shallow shelves [cx, cz, rx, rz]
export const SHELVES = [[1625, 0, 735, 1290], [170, -1500, 660, 420], [-260, 1520, 580, 400], [-1200, -430, 290, 420]];
// limestone headlands [x, z, radius, height]
export const HEADLANDS = [[1452, -455, 105, 8.5], [-1190, -560, 95, 7], [505, -1440, 70, 5], [1270, 960, 60, 4]];

const f = n => { const s = String(n); return /[.e]/.test(s) ? s : s + '.0'; };
// noise from a 256x256 random table: tiny shader, so the driver compiles it in milliseconds
// COMMON + OLD_GLSL = the first map, COMMON + NEW_GLSL = the new land over it: two programs, so that the driver builds them side by side
const COMMON = /* glsl */`
uniform highp sampler2D uRnd; uniform int uOct; // uOct (=5) as a uniform keeps the compiler from unrolling
float vnoise(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);ivec2 a=ivec2(i)&255,b=(a+1)&255;
 return mix(mix(texelFetch(uRnd,a,0).r,texelFetch(uRnd,ivec2(b.x,a.y),0).r,f.x),mix(texelFetch(uRnd,ivec2(a.x,b.y),0).r,texelFetch(uRnd,b,0).r,f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<uOct;i++){s+=a*vnoise(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}
float fbmS(vec2 p){return fbm(p)-.485;}
float ell(vec2 p,vec2 c,vec2 r,float a){vec2 q=p-c;float s=sin(a),k=cos(a);q=vec2(k*q.x+s*q.y,-s*q.x+k*q.y);float m=max(length(q/r),.05);return length(q)*(1./m-1.);}
float smax(float a,float b,float k){float h=clamp(.5+.5*(a-b)/k,0.,1.);return mix(b,a,h)+k*h*(1.-h);}
`;
export const OLD_GLSL = COMMON + /* glsl */`
// returns height, rock, vegetation, sea life (>0 seagrass, <0 coral)
vec4 world0(vec2 p){
  vec2 w1=vec2(fbmS(p/310.+3.7),fbmS(p/310.+41.3))*190., w2=vec2(fbmS(p/74.+13.),fbmS(p/74.+77.))*38.;
  vec2 q=p+w1+w2; float n1=fbmS(p/46.+9.), n2=fbmS(p/13.+31.), big=fbmS(p/420.+5.);
  // shelves
  float sh=-1e4; vec2 qs=p+w1*.32+w2*.8;
  ${SHELVES.map(s => `sh=max(sh,ell(qs,vec2(${f(s[0])},${f(s[1])}),vec2(${f(s[2])},${f(s[3])}),0.));`).join('\n  ')}
  // islands
  float d=-1e4,bare=0.,di;
  ${ISLANDS.map(s => `di=ell(p+(w1+w2)*${f(s[5] ? 0.22 : 1)},vec2(${f(s[0])},${f(s[1])}),vec2(${f(s[2])},${f(s[3])}),${f(s[4])}); if(di>d){d=di;bare=${f(s[5])};}`).join('\n  ')}
  float edge=min(min(p.x+1649.,2447.-p.x),min(p.y+2049.,2047.-p.y));
  sh=min(sh,edge-110.); d=min(d,edge-260.);
  // sea floor on the shelf: gentle flats, sand waves, tidal channels
  float fl=-5.6+4.6*big+2.4*n1+smoothstep(40.,330.,sh)*1.7;
  float ch=abs(fbmS(p/260.+vec2(91.,17.))); fl-=3.6*(1.-smoothstep(.015,.06,ch))*smoothstep(-20.,-90.,d);
  float bars=sin(d*.075+6.*fbmS(p/150.+60.)+n1*2.); fl+=smoothstep(.25,1.,bars)*1.35*smoothstep(-230.,-60.,d)*smoothstep(0.,80.,sh);
  fl+=.12*sin(p.x*.382+p.y*.16+9.*n1);
  // reef: spur and groove near the edge + patch reefs behind
  float rn=fbmS(p/21.+vec2(5.,70.)), band=smoothstep(4.,28.,sh)*(1.-smoothstep(75.,150.,sh));
  float spur=smoothstep(-.05,.2,rn+.12*sin(atan(p.y,p.x-1625.)*70.)+n2*.3);
  float patchy=smoothstep(.17,.30,fbmS(p/58.+vec2(120.,8.))+n2*.12)*smoothstep(90.,150.,sh)*smoothstep(-45.,-80.,d);
  float reef=max(band*spur,patchy);
  float bump=.5+.5*vnoise(p/5.)+n2;
  fl+=reef*(2.1+1.5*bump); fl=min(fl,-1.25+.5*bump*reef);
  // drop-off with ledges
  float t=clamp(-sh/125.+n1*.10+n2*.05*step(0.,-sh),0.,1.); float led=t+.022*sin(t*52.+n1*5.);
  float drop=mix(fl,${f(DEEP + 2)}+5.*big+1.5*n1,smoothstep(0.,1.,clamp(led,0.,1.))*step(sh,0.));
  drop+=(n2*9.+n1*12.+(vnoise(p/6.)-.5)*3.)*smoothstep(0.,.12,t)*(1.-smoothstep(.6,1.,t))*step(sh,0.);
  float wall=smoothstep(0.,.08,t)*(1.-smoothstep(.55,.95,t))*step(sh,0.);
  // shoreline + land
  float hs=d<0.?-1.8*(1.-exp(d/25.))+d*.02:1.55*(1.-exp(-d/15.));
  float land=smoothstep(26.,120.,d);
  hs+=step(0.,d)*((1.-bare)*(1.5*exp(-pow((d-36.+n1*22.)/10.,2.))*(.55+1.6*max(n1+.25,0.))+land*(1.4+4.2*max(big+.25,0.)+1.6*n1))+smoothstep(3.,15.,d)*.35*n2);
  float h=d>0.?hs:smax(drop,sh>0.?hs:-1e3,.8);
  if(d<-160.) h=drop;
  // limestone headlands and rocky fringe
  float rk=0.,hl;
  ${HEADLANDS.map(s => `hl=1.-smoothstep(.45,1.,length(p-vec2(${f(s[0])},${f(s[1])}))/${f(s[2])}+n1*.5); { float c=smoothstep(-6.,6.5,d+n2*34.+n1*16.); float top=${f(s[3])}*(.62+.9*max(n1+.35,0.)); top=mix(top,floor(top/1.7+.5+n2*.6)*1.7,.55); float hh=mix(-3.,top,c)+n2*1.6; float lv=hh/1.55+n1*2.2; float fr=fract(lv); hh+=(smoothstep(.35,1.,fr)-fr)*1.55*.6*c; hh+=((vnoise(p/4.7)-.5)*1.7+(vnoise(p/2.3+9.)-.5)*.9)*c; h=mix(h,max(h,hh),smoothstep(0.,.35,hl)); rk=max(rk,smoothstep(.05,.3,hl)*smoothstep(-22.,-4.,d)*(1.-smoothstep(16.,46.,d+n2*30.)));}`).join('\n  ')}
  float fringe=smoothstep(.13,.2,fbmS(p/120.+vec2(200.,33.)))*(1.-smoothstep(2.,9.,abs(d+n2*14.)))*(1.-bare); h+=fringe*(.3+1.3*vnoise(p/3.3)); rk=max(rk,fringe);
  rk=max(rk,wall*.9);
  h=mix(h,${f(DEEP)},1.-smoothstep(0.,100.,edge));
  float veg=smoothstep(22.,40.,d+n1*34.+n2*16.)*(1.-bare)*(1.-rk*.9)*step(1.,h);
  float sg=smoothstep(.02,.16,fbmS(p/64.+vec2(33.,140.))+n2*.35)*smoothstep(25.,70.,sh)*(1.-reef)*smoothstep(-1.2,-2.,h)*(1.-smoothstep(.3,.8,bars)*.8);
  return vec4(h,rk,veg,reef>.12&&h<-.9?-reef:sg*step(h,-1.));
}
`;
export const LINE = { cols: 256, rows: 3, coast: CITY_COAST, hook: HOOK_LINE, islets: ISLETS, canals: CANALS };
export const NEW_GLSL = COMMON + /* glsl */`
// ---------------------------------------------------------------- San Marea and Coral Hook. Mirrors coast() and groundY() of plan.js.
uniform highp sampler2D uLine,uRaster,uOld; uniform int uNC,uNH,uNI,uNF; // uLine: row 0 city coast (x, z), row 1 the hook's spine (x, z, s), row 2 islets (two texels each), then canals; uRaster: r built-up, g lawn, b paved
float ss(float a,float b,float x){x=clamp((x-a)/(b-a),0.,1.);return x*x*(3.-2.*x);}
float bayB(float z){float s=sin(3.14159265*(z+2800.)/2700.);return z>-2800.&&z<-100.?78.*s*s:0.;}
float unwarpX(vec2 p){float b=bayB(p.y),X=p.x-b*(1.-ss(3250.,4010.,p.x));for(int i=0;i<4;i++)X=p.x-b*(1.-ss(3250.,4010.,X));return X;}
float boxD(vec2 p,vec4 b){vec2 d=max(b.xy-p,p-b.zw);return d.x>0.&&d.y>0.?length(d):max(d.x,d.y);}
float citySD(vec2 p){float d=1e18;bool c=false;vec2 b=texelFetch(uLine,ivec2(uNC-1,0),0).xy;for(int i=0;i<uNC;i++){vec2 a=texelFetch(uLine,ivec2(i,0),0).xy,e=b-a,w=p-a;vec2 q=w-e*clamp(dot(w,e)/dot(e,e),0.,1.);d=min(d,dot(q,q));if((a.y>p.y)!=(b.y>p.y)&&p.x<e.x*(p.y-a.y)/e.y+a.x)c=!c;b=a;}return c?sqrt(d):-sqrt(d);}
float cityCoast(vec2 p,vec2 P){float o=boxD(p,vec4(2800.,-2900.,5760.,700.));if(o>700.)return -o;float d=citySD(P);
  if(p.y<-2300.&&P.x<4000.)for(int i=0;i<uNF;i++)d=min(d,boxD(P,texelFetch(uLine,ivec2(128+i,2),0)));
  if(p.y>100.&&p.x>3900.&&p.x<4400.)d=min(d,boxD(p,vec4(${f(WATER[0].x0)},${f(WATER[0].z0)},${f(WATER[0].x1)},${f(WATER[0].z1)}))); return d;}
vec2 hookST(vec2 p){float b=1e18;vec2 o=vec2(0.);vec3 A=texelFetch(uLine,ivec2(0,1),0).xyz;for(int i=1;i<uNH;i++){vec3 B=texelFetch(uLine,ivec2(i,1),0).xyz;vec2 e=B.xy-A.xy,w=p-A.xy;float k=clamp(dot(w,e)/dot(e,e),i==1?-9.:0.,i==uNH-1?9.:1.);vec2 q=w-e*k;float d=dot(q,q);if(d<b){b=d;o=vec2(A.z+k*length(e),sign(q.x*e.y-q.y*e.x)*sqrt(d));}A=B;}return o;}
float keysCoast(vec2 p){if(p.x<1200.||p.x>4700.||p.y<700.||p.y>3700.)return -800.;vec2 t=hookST(p);float d=-1e9;
  ${KEYS.map(k => `{float m=${f((k.s0 + k.s1) / 2)},h=${f((k.s1 - k.s0) / 2)},w=t.y<0.?${f(k.n)}:${f(k.p)};float q=pow(pow(abs(t.x-m)/h,3.6)+pow(abs(t.y)/w,3.6),1./3.6),r=length(vec2(t.x-m,t.y));d=max(d,r>1.?r*(1./max(q,.02)-1.):min(h,w));}`).join('\n  ')} return d;}
float isletCoast(vec2 p){float d=-1e9;for(int i=0;i<uNI;i++){vec4 a=texelFetch(uLine,ivec2(i*2,2),0);d=max(d,ell(p,a.xy,a.zw,texelFetch(uLine,ivec2(i*2+1,2),0).x));} return d;}
float groundY(vec2 p,float c,float k){float y;if(c>-60.){y=2.4+1.3*ss(60.,620.,c)+.35*sin(p.x*.0042+1.)*sin(p.y*.0051)*ss(80.,300.,c);float d=distance(p,vec2(${f(HILL.x)},${f(HILL.z)}))/${f(HILL.r)};if(d<1.)y+=${f(HILL.h)}*(1.-d*d)*(1.-d*d);}else y=1.7+.5*ss(20.,130.,k);
  ${PADS.map(q => `{vec2 e=p-vec2(${f(q.x)},${f(q.z)});float s=${f(Math.sin(q.yaw))},c0=${f(Math.cos(q.yaw))};vec2 u=max(abs(vec2(c0*e.x+s*e.y,-s*e.x+c0*e.y))-vec2(${f(q.hx)},${f(q.hz)}),0.);float d=length(u);if(d<${f(q.fade)})y=mix(${f(q.y)},y,ss(0.,${f(q.fade)},d));}`).join('\n  ')} return y;}
vec4 world(vec2 p){
  vec4 o=texelFetch(uOld,ivec2(gl_FragCoord.xy),0);
  vec2 P=vec2(unwarpX(p),p.y); float cc=cityCoast(p,P),kc=keysCoast(p),ic=isletCoast(p); if(max(cc,max(kc,ic))<-640.) return o;
  vec2 rp=(p-vec2(${f(ORIGIN_X)},${f(ORIGIN_Z)}))/${f(SIZE)}; vec4 rs=textureLod(uRaster,rp,0.);
  float n0=fbmS(p/230.+vec2(17.,3.)),n1=fbmS(p/52.+vec2(4.,29.)),n2=fbmS(p/14.+vec2(61.,8.)),big=fbmS(p/420.+5.);
  // harbour walls and canal banks are straight, everything else is ragged
  float hard=max(1.-ss(0.,50.,boxD(P,vec4(3000.,-2900.,3960.,-2372.))),1.-ss(0.,40.,boxD(p,vec4(2925.,-70.,4260.,760.)))); float west=1.-ss(3000.,3120.,P.x);
  float rag=n0*46.+n1*30.+n2*7.; float c1=cc+rag*(1.-hard)*mix(1.,.30,west),k1=kc+rag*.55,i1=ic+rag*1.1; hard*=step(max(k1,i1),c1);
  float d=max(c1,max(k1,i1)), key=k1>=c1&&k1>=i1?1.:0., isl=i1>c1&&i1>k1?1.:0.;
  float sh=max(c1+mix(210.,250.,west),max(k1+320.,i1+170.))+n0*150.+n1*40.-(1.-ss(1410.,1620.,p.x))*900.; // keeps the first map's own sea floor as it was
  // the sea floor: flats and bars near the land, reef towards the edge, then the drop
  float fl=-3.4+3.4*big+2.2*n1-2.6*ss(60.,260.,-d)*(1.-key*.75);
  float ch=abs(fbmS(p/240.+vec2(31.,87.))); fl-=2.8*(1.-ss(.015,.06,ch))*ss(20.,90.,-d);
  float bars=sin(d*.075+6.*fbmS(p/150.+60.)+n1*2.); fl+=ss(.25,1.,bars)*1.1*ss(-230.,-60.,d)*ss(0.,80.,sh); fl+=.12*sin(p.x*.382+p.y*.16+9.*n1);
  float rn=fbmS(p/21.+vec2(5.,70.)),band=ss(4.,28.,sh)*(1.-ss(75.,150.,sh)); float spur=ss(-.05,.2,rn+n2*.3),patchy=ss(.17,.30,fbmS(p/58.+vec2(120.,8.))+n2*.12)*ss(90.,150.,sh)*ss(45.,80.,-d);
  float reef=max(band*spur,patchy)*(1.-hard); float bump=.5+.5*vnoise(p/5.)+n2; fl+=reef*(2.1+1.5*bump); fl=min(fl,-1.25+.5*bump*reef);
  float t=clamp(-sh/135.+n1*.10+n2*.05*step(0.,-sh),0.,1.),led=clamp(t+.022*sin(t*52.+n1*5.),0.,1.); float drop=mix(fl,-152.+5.*big,ss(0.,1.,led)*step(sh,0.)); drop+=(n2*9.+n1*12.+(vnoise(p/6.)-.5)*3.)*ss(0.,.12,t)*(1.-ss(.6,1.,t))*step(sh,0.);
  float wall=ss(0.,.08,t)*(1.-ss(.55,.95,t))*step(sh,0.);
  float near=-(mix(1.5,1.9,west))*(1.-exp(d/mix(22.,34.,west)))+d*mix(.024,.016,west); // the slope bathers walk down
  float sea=max(drop,sh>0.?near:-1e3); sea=mix(sea,min(sea,-3.4+.4*n1),hard);
  ${WATER.map(w => `{float b=boxD(p,vec4(${f(w.x0)},${f(w.z0)},${f(w.x1)},${f(w.z1)}));sea=min(sea,mix(-${f(w.depth)}+.5*n1,sea,ss(0.,46.,b)));}`).join('\n  ')}
  // land: beach, low dune, open ground, building ground
  float G=groundY(p,cc,kc),w=mix(mix(mix(38.,95.,west),24.,key),20.,isl); if(isl>.5) G=.75+.5*n1;
  float bh=mix(1.95,.9,isl)*(1.-exp(-max(d,0.)/(w*.28))); float open=G+(.9*n1+.25*n2+.5*n0)*(1.-isl)*ss(w,w+40.,d);
  float land=mix(bh,open,ss(.72*w,1.3*w,d+n1*16.)); land+=(1.-isl)*1.25*exp(-pow((d-.88*w+n1*24.)/(6.+.06*w),2.))*(.45+1.7*max(n1+.2,0.))*(1.-ss(2.,60.,p.y)*west); land+=ss(3.,15.,d)*.22*n2;
  land=mix(land,G,hard); float h=d>mix(0.,2.,step(.5,hard))?land:sea; h=mix(h,G-${f(SINK)},rs.r*step(2.,mix(d+4.,d,step(.5,hard))));
  { vec2 e=(p-vec2(${f(SITES.park.x)},${f(SITES.park.z)}))/vec2(${f(SITES.park.pond.rx)},${f(SITES.park.pond.rz)}); float q=length(e)+n1*.25; if(q<2.) h=mix(-1.9+.4*n2,h,ss(.62,1.35,q)); }
  // rough stone on open shores and at the harbour mouth
  float fringe=ss(.10,.17,fbmS(p/120.+vec2(77.,33.)))*(1.-ss(2.,9.,abs(d+n2*14.)))*(1.-hard)*(1.-west)*(1.-isl)*(1.-rs.r); h+=fringe*(.3+1.3*vnoise(p/3.3));
  float rk=max(fringe,wall*.9*step(d,0.)); if(h<=o.x) return o;
  float veg=ss(w*.8,w*1.25,d+n1*30.+n2*12.)*step(.7,h)*(1.-rs.r)*(1.-rs.g)*(1.-rs.b)*(1.-rk*.9)*mix(1.,step(.45,h),isl);
  float sg=ss(.0,.14,fbmS(p/64.+vec2(33.,140.))+n2*.35+key*.05)*ss(20.,60.,sh)*(1.-reef)*ss(1.,2.,-h)*(1.-ss(.3,.8,bars)*.8)*(1.-ss(7.,11.,-h))*(1.-hard*.8);
  return vec4(h,rk,veg,reef>.12&&h<-.9?-reef:sg*step(h,-1.));
}`;
