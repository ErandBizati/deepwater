// GLSL of the magic: volumes (marched at half size), glyphs (rings, cracks, domes, light on the sea), streaks (arcs, trails, rays) and motes (sparks that know where they are going).
import { AERIAL_GLSL, DEPTH_GLSL, NOISE_GLSL } from '../core/glsl.js';
export const PRE = 'precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;\n';
const QROT = 'vec3 qr(vec4 q,vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }\n';
const CAM = 'uniform mat4 projectionMatrix,viewMatrix; uniform vec3 uCam,uCamF;\n';

// ------------------------------------------------------------------------------------------------ volumes
// v0: centre, radius  v1: colour, kind  v2: direction, strength  v3: age, seed, a, b
export const VOL_VS = CAM + `in vec3 position; in vec4 v0,v1,v2,v3; flat out vec4 a0,a1,a2,a3; out vec3 vW;
void main(){ a0=v0; a1=v1; a2=v2; a3=v3; vW=v0.xyz+position*v0.w; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`;
export const VOL_FS = AERIAL_GLSL + DEPTH_GLSL + `uniform vec3 uCam,uCamF,uSunColor,uSkyAmbient; uniform sampler3D uN; uniform sampler2D uDepth; uniform float uJit,uSteps,uGain,uMist; flat in vec4 a0,a1,a2,a3; in vec3 vW; out vec4 o;
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec2 nz(vec3 p){return textureLod(uN,p,0.).rg;}
void main(){
  vec3 rd=normalize(vW-uCam),oc=uCam-a0.xyz; float R=a0.w,b=dot(oc,rd),h=b*b-dot(oc,oc)+R*R; if(h<=0.) discard; h=sqrt(h); float t0=max(-b-h,0.),t1=-b+h;
  float sT=viewZ(texelFetch(uDepth,ivec2(gl_FragCoord.xy)*2,0).r)/max(dot(rd,uCamF),.05); t1=min(t1,sT); if(t1<=t0) discard;
  int kind=int(a1.w+.5); float T=1.,tw=0.,age=a3.x,sd=a3.y,amp=a2.w; vec3 C=vec3(0.),col=a1.rgb,D=a2.xyz;
  if(kind==1){ // the dark: a black heart, a bent ring of light round it, a thin wheel of falling fire
    vec3 cl=oc+rd*(-b); float im=length(cl)/R, rh=.20*amp;
    float ph=exp(-pow((im-rh*1.28)/(.012+.02*rh),2.)); bool hole=im<rh&&-b>0.&&sT>-b-R*rh;
    vec3 E=vec3(0.); float cover=hole?1.:0.;
    for(int i=0;i<2;i++){ vec3 N=D; if(i==1){ N=normalize(cross(rd,cross(D,rd))+rd*.02); if(im>rh*2.6) break; } // light from behind comes round the edge
      float dn=dot(rd,N),t=-dot(oc,N)/(abs(dn)<1e-3?1e-3:dn); if(t<=0.||t>sT) continue; vec3 p=(oc+rd*t)/R; float r=length(p); if(r<rh*1.35||r>.98) continue; if(i==0&&hole&&t>-b) continue;
      vec3 X=normalize(cross(N,vec3(.31,.17,.93))),Y=cross(N,X); float an=atan(dot(p,Y),dot(p,X)),w=age*(2.2/pow(r+.12,1.5)); vec2 dr=vec2(cos(an-w),sin(an-w))*r; float s=an*.955+7.*log(r)-age*3.; vec2 n=nz(vec3(dr*1.3,sd)),m=nz(vec3(cos(s)*.35,sin(s)*.35,r*3.2+age*.35));
      float g=pow(clamp(n.r*.5+m.r*.75+.05,0.,1.),2.6)*2.4*smoothstep(rh*1.3,rh*1.7,r)*smoothstep(.98,.5,r); float q=clamp((r-rh)/(.8-rh),0.,1.); float dop=1.+.65*dot(normalize(cross(N,p)+1e-4),-rd); // the side that comes at you is brighter
      vec3 e=mix(vec3(1.,.82,.62),col,smoothstep(.0,.45,q))*g*dop*dop*(17./(1.+q*7.)); E+=e*(i==0?1.:.55); if(i==0) cover=max(cover,clamp(g*.55,0.,.8)); }
    E+=mix(vec3(1.,.9,.8),col,.35)*ph*34.*step(0.,-b); float veil=exp(-max(im-rh,0.)*5.)*.75*amp; float a=max(cover,veil*smoothstep(1.,.6,im)); if(a+E.r+E.b<.003) discard; o=vec4(E*uGain*amp,a); return; }
  int N=int(uSteps); float st=(t1-t0)/float(N),jit=fract(ign(floor(gl_FragCoord.xy))+uJit); vec3 sun=uSunColor*.318; float mu=max(dot(rd,uSunDir),0.);
  vec3 U=abs(D.y)<.95?normalize(cross(D,vec3(0,1,0))):vec3(1,0,0),V=cross(D,U);
  for(int i=0;i<N;i++){ float t=t0+(float(i)+jit)*st; vec3 p=(oc+rd*t)/R; float r=length(p),d=0.,sg=0.; vec3 e=vec3(0.),alb=vec3(0.); float edge=smoothstep(1.,.72,r); if(edge<=0.) continue;
    if(kind==0){ // a comet of fire: head in front, the flames torn back along the way it came
      float s=dot(p,D),w=length(p-D*s),k=clamp((.62-s)/1.6,0.,1.),rad=s>.42?sqrt(max(.0484-(s-.42)*(s-.42),0.))+.02:mix(.24,.05,k*k)+.13*k; vec3 q=vec3(dot(p,U),dot(p,V),s*.55+age*1.9); vec2 n=nz(q*1.25+sd),m=nz(q*3.1+sd*2.); float f=1.-w/max(rad,.01)+(n.r-.5)*1.5*(.35+k)+(m.g-.5)*.7; d=smoothstep(.0,.55,f)*edge*amp; float te=clamp(f*.75+.3-k*.75+(m.r-.5)*.5,0.,1.25);
      e=(mix(vec3(.45,.03,.002),col,smoothstep(.05,.5,te))*(.3+2.2*te)+vec3(1.,.66,.28)*8.*pow(smoothstep(.45,1.1,te),1.8))*4.2; sg=d*(9.-5.*k); alb=vec3(.03)*smoothstep(.5,.0,te);
    } else if(kind==2){ // cold breath: white, low and heavy
      vec2 n=nz(p*vec3(.7,1.2,.7)+vec3(sd,-age*.05,age*.07)),m=nz(p*2.1+vec3(age*.11,sd,0.)); d=clamp((1.-r)*1.5-abs(p.y)*(1.1+a3.z)+(n.g-.55)*1.5+(m.r-.5)*.7,0.,1.)*edge*amp; sg=d*3.2; alb=vec3(.86,.93,1.); e=col*(.35+1.6*pow(m.g,3.));
    } else if(kind==3){ // souls: bright threads that wind upwards in a thin mist
      float an=p.y*3.2-age*1.7; vec2 c=p.xz; c=mat2(cos(an),-sin(an),sin(an),cos(an))*c; vec2 n=nz(vec3(c*.9,p.y*.35-age*.22)+sd),m=nz(vec3(c*2.3,p.y*.8-age*.5)); float th=pow(1.-abs(n.r*2.-1.),18.)*smoothstep(.35,.75,m.g),cw=length(p.xz)*(1.25+.9*max(p.y,-.4)); d=(th*1.1+.028*n.g*n.g)*edge*smoothstep(.85,.15,cw)*amp; sg=d*2.6; e=mix(col,vec3(1.),th*.35)*(.6+13.*th); alb=vec3(.1);
    } else if(kind==4){ // dread: black tongues that reach outwards
      float an=atan(p.z,p.x)*.159155; vec2 n=nz(vec3(an*3.,r*.9-age*.5,p.y*1.3+sd)),m=nz(vec3(an*8.,r*2.-age*1.1,p.y*3.)); float f=n.r*1.35+m.r*.6-.72-r*.35-max(p.y,0.)*.35; d=smoothstep(.02,.34,f)*edge*amp; sg=d*7.; alb=vec3(.010,.008,.012); e=col*pow(smoothstep(.12,.0,abs(f-.07)),3.)*1.5;
    } else if(kind==5){ // light with a body: shafts that stand and turn
      float an=atan(p.z,p.x)*.159155+age*.03; vec2 n=nz(vec3(an*2.,.3,sd)),m=nz(vec3(p.xz*1.4,p.y*1.5-age*.3)); float w=length(p.xz); d=(pow(mix(.62,n.r,smoothstep(.02,.22,w)),4.)*5.+.12)*smoothstep(.55,.0,w)*(1.-smoothstep(-.1,.9,p.y))*smoothstep(-1.,-.7,p.y)*(.55+.9*m.g)*edge*amp; sg=d*.8; e=col*7.; alb=vec3(.2);
    } else if(kind==6){ // storm: thunderhead lit from inside
      vec2 n=nz(p*.8+vec3(sd,age*.05,0.)),m=nz(p*2.2-vec3(age*.13,0.,sd)); d=clamp((1.-r)*1.7+(n.g-.6)*1.8+(m.g-.5)*.8,0.,1.)*edge*amp; sg=d*5.; alb=vec3(.30,.32,.38); e=col*a3.z*14.*exp(-3.*length(p-vec3(sin(sd*9.),.1,cos(sd*7.))*.35))*(.3+m.r);
    } else { // red haze that beats
      vec2 n=nz(p*1.1+vec3(age*.09,-age*.14,sd)),m=nz(p*2.7+vec3(0.,age*.2,sd)); float be=.6+.4*pow(max(sin(age*7.),0.),4.); d=clamp((1.-r)*.9-.35+(n.r-.5)*2.4+(m.g-.5)*.8-max(p.y,0.)*.9,0.,1.)*edge*amp; sg=d*1.5; alb=vec3(.16,.02,.015); e=col*(.08+5.*pow(n.g*m.r*1.6,3.))*be; }
    sg*=mix(.10,1.,smoothstep(.0,.55,t/R)); /* thin close to the eye: from inside you still see shapes */ if(sg<.003) continue; float A=1.-exp(-sg*st/R*2.4); vec2 q=nz(p*.9+uSunDir*.12+sd); vec3 S=alb*(sun*(.35+.9*pow(mu,6.))*(1.35-q.g)+uSkyAmbient*(.55+.35*p.y)); C+=T*A*(S+e*uGain*(kind==3||kind==5||kind==7||kind==4?uMist:1.)); tw+=T*A*t; T*=1.-A; if(T<.02) break; }
  float al=1.-T; if(al<.003) discard; vec3 P=uCam+rd*(tw/al),z0=applyAerial(vec3(0.),uCam,P),z1=applyAerial(vec3(1.),uCam,P)-z0; o=vec4(C*z1+z0*al,kind==5||kind==3?al*.35:al); }`;
export const COMP_FS = DEPTH_GLSL + `uniform sampler2D uV,uDepth; out vec4 o;
void main(){ ivec2 px=ivec2(gl_FragCoord.xy),sz=textureSize(uV,0),c=px/2; vec4 any=texelFetch(uV,clamp(c,ivec2(0),sz-1),0); for(int i=0;i<4;i++) any+=texelFetch(uV,clamp(c+ivec2((i&1)*4-2,(i>>1)*4-2),ivec2(0),sz-1),0); if(any.a+any.r+any.g+any.b<=0.) discard;
  vec2 f=(vec2(px)+.5)*.5-vec2(c)-.5; float D=viewZ(texelFetch(uDepth,px,0).r); vec4 s=vec4(0.); float ws=0.;
  for(int i=0;i<9;i++){ ivec2 k=ivec2(i%3-1,i/3-1),q=clamp(c+k,ivec2(0),sz-1); vec2 e=vec2(k)-f; float d=viewZ(texelFetch(uDepth,q*2,0).r),w=exp(-dot(e,e)*.75)/(.02+min(abs(d-D)/min(d,D),4.)); s+=texelFetch(uV,q,0)*w; ws+=w; } o=s/ws; }`;

// ------------------------------------------------------------------------------------------------ glyphs
// g0: centre, size  g1: turn  g2: colour, kind  g3: age, strength, seed, a (depth of the box as a share of the size; height of the light for kind 4)
export const GLYPH_VS = CAM + QROT + `in vec3 position; in vec4 g0,g1,g2,g3; flat out vec4 a0,a1,a2,a3; out vec3 vW;
void main(){ a0=g0; a1=g1; a2=g2; a3=g3; vec3 s=g2.w>19.5?vec3(g0.w):vec3(g0.w,g2.w>9.5?.02*g0.w+.02:g0.w*(g2.w>3.5&&g2.w<4.5?.05:g3.w),g0.w); vW=g0.xyz+qr(g1,position*s); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`;
export const GLYPH_FS = AERIAL_GLSL + DEPTH_GLSL + NOISE_GLSL + QROT + `uniform vec3 uCam,uCamF,uSunColor,uSkyAmbient; uniform sampler3D uN; uniform sampler2D uDepth; uniform float uGain,uNow,uMist; flat in vec4 a0,a1,a2,a3; in vec3 vW; out vec4 o;
const float TAU=6.2831853; vec2 nz(vec3 p){return textureLod(uN,p,0.).rg;}
float seg(vec2 p,vec2 a,vec2 b){ vec2 d=b-a,q=p-a; return length(q-d*clamp(dot(q,d)/max(dot(d,d),1e-5),0.,1.)); }
float ln(float d,float w,float px){ return smoothstep(w+px,w-px*.3,abs(d))*min(1.,w/px*1.6+.15); }
float sigil(vec2 c,float s,float px){ float d=9.; for(int i=0;i<4;i++){ vec2 h=hash22(vec2(s*17.3+float(i)*3.1,s*5.7+float(i))),k=hash22(vec2(s*7.9+float(i)*1.7,s*11.3-float(i))); vec2 a=floor(h*vec2(2.99,3.99))/vec2(2.,3.),b=floor(k*vec2(2.99,3.99))/vec2(2.,3.); d=min(d,seg(c,a*.64+.18,b*.72+.14)); } return ln(d,.045,px); }
float band(float r,float an,float r0,float r1,float n,float s,float px){ if(r<r0||r>r1) return 0.; float u=an/TAU*n,i=floor(u); return sigil(vec2(fract(u),(r-r0)/(r1-r0)),mod(i,n)+s*31.,px/(r1-r0)); }
float star(vec2 p,float R,float n,float k,float w,float px){ float d=9.; for(float i=0.;i<n;i++){ float a=i*TAU/n,b=a+k*TAU/n; d=min(d,seg(p,R*vec2(cos(a),sin(a)),R*vec2(cos(b),sin(b)))); } return ln(d,w,px); }
mat2 ro(float a){ return mat2(cos(a),-sin(a),sin(a),cos(a)); }
void main(){
  vec3 rd=normalize(vW-uCam); float cf=max(dot(rd,uCamF),.05),sT=viewZ(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r)/cf; int k=int(a2.w+.5); float S=a0.w,age=a3.x,I=a3.y,sd=a3.z,al=0.,T=sT; vec3 c=vec3(0.),col=a2.rgb; vec4 iq=vec4(-a1.xyz,a1.w); vec3 lo=qr(iq,uCam-a0.xyz)/S,d=qr(iq,rd); vec2 u; float fade=1.;
  if(k>=20){ float b=dot(lo,d),h=b*b-dot(lo,lo)+1.; if(h<=0.) discard; h=sqrt(h); T=min((-b+h)*S,sT);
    for(int i=0;i<2;i++){ float q=(i==0?-b-h:-b+h)*S; if(q<=0.||q>sT) continue; vec3 n=lo+d*q/S; float fr=pow(1.-min(abs(dot(n,d)),1.),3.),near=smoothstep(.35,0.,abs(sT-q)),w=i==0?1.:.55; T=min(T,q);
      if(k==20){ // facets of a dome of glass, lit where it was struck
        vec2 v=vec2(atan(n.z,n.x)/TAU*36.,asin(clamp(n.y,-1.,1.))*6.4); v.x+=mod(floor(v.y),2.)*.5; vec2 cc=abs(fract(v)-.5); float hx=smoothstep(.40,.5,max(cc.x*1.02,cc.y)),fl=nz(vec3(floor(v)*.137,sd+uNow*.05)).r; vec3 hp=vec3(cos(a3.w*TAU),.35,sin(a3.w*TAU)); float hd=acos(clamp(dot(n,normalize(hp)),-1.,1.)),rp=exp(-pow((hd-age*3.)/.16,2.))*exp(-age*2.2);
        c+=w*col*(fr*7.+hx*(.5+2.2*fr+9.*rp)+3.*rp+smoothstep(.62,.9,fl)*.9)*I+w*col*near*10.*I; al+=w*(fr*.10+.012); }
      else if(k==21){ // the still hour: thin rings and strokes of a great dial round a shell of glass
        float y=n.y,an=atan(n.z,n.x),px=min(q/S*.0016,.05)+.002; float r1=ln(fract(y*4.+.5)-.5,.010,px*4.),tk=step(.86,fract(an/TAU*60.+floor(y*4.+.5)*.5))*smoothstep(.09,.0,abs(fract(y*4.+.5)-.5)),hand=smoothstep(.012,.0,abs(sin((an-age*.5)*.5)))*step(0.,y); c+=w*col*(fr*4.5+r1*1.3+tk*3.*(.4+.6*sin(age*2.+y*9.))+hand*5.+near*6.)*I; al+=w*(.03+fr*.16)*I; }
      else { // a shell of pressure that runs outwards
        vec2 m=nz(n*1.3+vec3(sd,age*.2,0.)); c+=w*col*(fr*5.*(.3+m.r)+pow(m.g,4.)*3.*fr+near*7.)*I; al+=w*fr*.12*I; } } }
  else { float px;
    if(k>=10){ float t=-lo.y/(abs(d.y)<1e-4?1e-4:d.y); if(t<=0.) discard; T=t*S; if(T>sT) discard; u=(lo+d*t).xz; fade=smoothstep(0.,.25,sT-T)*.6+.4; px=T/S*.0011/max(abs(d.y),.12); }
    else { vec3 p=lo+d*sT/S; if(sT>3e4) discard; float th=k==4?.05:a3.w; if(abs(p.y)>th) discard; u=p.xz; fade=1.-smoothstep(.55,1.,abs(p.y)/th); px=sT/S*.0011/max(abs(d.y),.12); }
    float r=length(u); if(r>1.) discard; float an=atan(u.y,u.x); an=an<0.?an+TAU:an;
    if(k==0||k==1||k==10){ float g=smoothstep(0.,1.,age),sw=k==10?1.:smoothstep(0.,.06,age*1.15-an/TAU); vec2 v=ro(uNow*.22+sd)*u,w2=ro(-uNow*.35)*u; float b1=mod(atan(v.y,v.x)+TAU,TAU),b2=mod(atan(w2.y,w2.x)+TAU,TAU); float m=ln(r-.965,.007,px)+ln(r-.80,.005,px);
      m+=band(r,b1,.825,.945,k==1?34.:22.,sd,px)*1.1; m+=star(w2,.80,k==1?9.:7.,k==1?4.:3.,.004,px)*.8*g; m+=ln(r-.42,.005,px)*g+band(r,b2,.43,.55,14.,sd+3.,px)*g; if(k==1){ m+=star(v,.42,5.,2.,.005,px); m+=ln(r-.60,.003,px); } m*=sw; float gl=exp(-pow((r-.88)/.10,2.))*.10+.05*(1.-r)*g; vec2 fl=nz(vec3(u*1.2,uNow*.3)); c=col*(m*11.*(.55+.9*fl.r)+gl*7.)*I; }
    else if(k==2){ float w=.05+.05*(1.-age); vec2 n=nz(vec3(cos(an)*.7,sin(an)*.7,sd+age*.3)); float e=r-(.93-.10*(n.r-.5)); float f=e>0.?exp(-e*e/.0006):exp(-e*e/(w*w)); f+=.35*exp(e*7.)*step(e,0.)*pow(n.g,2.); c=col*f*9.*I; al=f*.18*I; }
    else if(k==3){ vec2 q=u*7.+sd*9.,i=floor(q),f=fract(q); float d1=9.,d2=9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),hh=hash22(i+g); float dd=length(g+hh-f+(nz(vec3(q*.05,sd)).rg-.5)*.5); if(dd<d1){ d2=d1; d1=dd; } else d2=min(d2,dd); } float cr=smoothstep(.16*(1.05-r),.0,d2-d1)*smoothstep(age*1.05,age*1.05-.25,r)*smoothstep(1.,.65,r+.25*nz(vec3(u,sd)).r),ht=smoothstep(.07*(1.05-r),.0,d2-d1); c=col*cr*ht*14.*I*(.5+nz(vec3(u*2.,uNow*.2)).r); al=cr*.85*min(1.,I*3.); }
    else if(k==4){ // what a light above the sea does to the water: a soft patch, and glints on every wave that leans the right way
      if(uCam.y<0.) discard; vec3 P=uCam+rd*sT,L=a0.xyz+vec3(0.,a3.w,0.)-P; float l=length(L); L/=l; vec2 n1=nz(vec3(P.xz*.021,uNow*.05)),n2=nz(vec3(P.zx*.085+uNow*.02,.4)),n3=nz(vec3(P.xz*.31,uNow*.11)); vec3 N=normalize(vec3((n1.r-.5)*.5+(n2.r-.5)*.5+(n3.r-.5)*.55,1.,(n1.g-.55)*.4+(n2.g-.5)*.4+(n3.g-.5)*.5)); vec3 H=normalize(L-rd); float nh=max(dot(N,H),0.),at=1./(1.+l*l/(a3.w*a3.w+S*S*.02)),sp=pow(nh,190.)*9.+pow(nh,26.)*.55,fr=.03+.97*pow(1.-max(dot(H,-rd),0.),5.); c=col*at*(sp*(fr*6.+.35)+.045*max(L.y,0.))*I*7.*smoothstep(1.,.55,r); }
    else if(k==5){ // frost that grows in needles
      float q=0.; vec2 v=u*3.; for(int j=0;j<3;j++){ vec2 n=nz(vec3(v*.4,sd+float(j)*.3)); q+=pow(1.-abs(n.r*2.-1.),5.)/float(j+1); v=ro(1.1)*v*2.1; } float e=smoothstep(age,age-.35,r+(nz(vec3(u*1.7,sd)).r-.5)*.5); al=e*(.30+.5*clamp(q,0.,1.))*I; vec3 w=vec3(.78,.88,.97); c=w*(uSunColor*.318*.75+uSkyAmbient*.9)*al+col*e*pow(clamp(q,0.,1.),3.)*1.6*I*uGain; c/=max(uGain,.01); }
    else if(k==6){ // a pool of grave light
      vec2 n=nz(vec3(u*.9,uNow*.06+sd)),m=nz(vec3(u*2.6+n.rg*.3,uNow*.1)); float e=smoothstep(1.,.45,r+(n.r-.5)*.7)*smoothstep(0.,1.,age); al=e*.55*I; c=col*e*(pow(1.-abs(m.r*2.-1.),15.)*5.*smoothstep(.25,.7,n.g)+.05)*I; }
    else if(k==11){ // a doorway: the far side seen through moving light
      float rim0=.80+.03*sin(an*5.+uNow*2.)+.02*sin(an*11.-uNow*3.),e=r/rim0; vec2 v=ro(3.2*(1.-e)+uNow*.5)*u,n=nz(vec3(v*1.1,uNow*.12+sd)),m=nz(vec3(v*3.,uNow*.25)); float rim=exp(-pow((e-1.)/.055,2.)),fl=exp(-max(e-1.,0.)*9.)*step(1.,e)*pow(m.r,2.),ins=step(e,1.); al=ins*.93*I+rim*.3*I; c=(col*(rim*17.*(.5+m.r)+fl*5.+ins*(.5*n.g*n.g+pow(n.r,5.)*7.))+vec3(1.)*ins*pow(m.g,14.)*9.)*I; }
    else { vec2 n=nz(vec3(u*1.4,sd)); float e=smoothstep(1.,.2,r+(n.r-.5)*.9); al=e*.8*I; c=col*e*pow(n.g,4.)*max(0.,1.-age)*12.*I; } // 7: burnt
    c*=fade*(k<2?mix(.15,1.,uMist):k==6?uMist:1.); al*=fade; }
  al=clamp(al,0.,1.); c*=uGain; if(al+c.r+c.g+c.b<.002) discard; vec3 P=uCam+rd*min(T,sT),z0=applyAerial(vec3(0.),uCam,P),z1=applyAerial(vec3(1.),uCam,P)-z0; o=vec4(c*z1+z0*al,al); }`;

// ------------------------------------------------------------------------------------------------ streaks
// s0: a, width  s1: b, width  s2: colour, kind (0 arc, 1 trail, 2 ray, 3 thread)  s3: birth, life, seed, place along the whole (0..1)
export const STREAK_VS = CAM + `in vec3 position; in vec4 s0,s1,s2,s3; uniform float uNow; uniform vec2 uResolution; out vec2 q; out vec3 vW; flat out vec4 a2,a3; flat out float vL; out float vK;
void main(){ a2=s2; a3=s3; float t=(uNow-s3.x)/s3.y; if(t<0.||t>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 A=s0.xyz,B=s1.xyz,p=mix(A,B,position.x),d=B-A; float L=max(length(d),1e-4); d/=L; vec3 v=p-uCam; float D=length(v); vec3 n=cross(d,v); float nl=length(n); n=nl>1e-4?n/nl:vec3(0,1,0);
  bool arc=s2.w<.5; float w=mix(s0.w,s1.w,position.x)*(arc?6.:s2.w>2.5?4.:1.),mn=D*2.2/uResolution.y; if(s2.w>.5&&s2.w<1.5) w*=1.+1.6*t; vK=min(1.,w/mn); w=max(w,mn); float e=(position.x*2.-1.)*w*(s2.w<1.5&&!arc?0.:.8); vW=p+n*position.y*w+d*e; vL=L/w; q=vec2(position.x*vL+(position.x*2.-1.)*.8,position.y); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`;
export const STREAK_FS = AERIAL_GLSL + DEPTH_GLSL + `uniform vec3 uCam,uCamF; uniform sampler3D uN; uniform sampler2D uDepth; uniform float uGain,uNow; in vec2 q; in vec3 vW; flat in vec4 a2,a3; flat in float vL; in float vK; out vec4 o;
void main(){ float t=(uNow-a3.x)/a3.y,k=a2.w; vec3 rd=vW-uCam; float D=length(rd),z=dot(rd,uCamF),sz=viewZ(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r); if(z>sz+.05) discard; float soft=clamp((sz-z)*2.5+.15,0.,1.),y=abs(q.y),al=0.; vec3 c;
  if(k<.5){ float ov=max(max(-q.x,q.x-vL),0.),r=length(vec2(ov,y)); if(r>1.) discard; float fl=exp(-t*3.4)*(.65+.35*sin(uNow*90.+a3.z*40.)); float core=smoothstep(.17,.06,r),g=pow(1.-r,3.6),th=1.-.75*a3.w; c=(mix(a2.rgb,vec3(1.),.6)*core*34.+a2.rgb*g*.9)*fl*th; }
  else if(k<1.5){ float s=a3.w; vec2 n=textureLod(uN,vec3(s*3.+a3.z,q.y*.35+t*.4,a3.z),0.).rg; float g=pow(max(1.-y,0.),1.6)*smoothstep(.15+.6*t,.75,n.r+(1.-y)*.55); c=a2.rgb*g*7.*pow(1.-t,2.2); }
  else if(k<2.5){ vec2 n=textureLod(uN,vec3(q.x*.05-uNow*2.4,q.y*.6,a3.z),0.).rg,m=textureLod(uN,vec3(q.x*.13-uNow*5.,q.y*1.3+uNow,.3),0.).rg; float ed=y+(m.r-.5)*.35,core=smoothstep(.24,.07,ed),g=exp(-ed*ed*5.)*(.4+n.r); c=(mix(a2.rgb,vec3(1.),.5)*core*38.+a2.rgb*g*15.+a2.rgb*smoothstep(.08,.0,abs(ed-.55-.25*sin(q.x*.35-uNow*30.)))*14.)*smoothstep(1.,.8,y)*(1.-t*t); al=core*.6; }
  else { float g=exp(-y*y*9.),core=smoothstep(.16,.06,y); c=a2.rgb*(core*9.+g*1.1)*(.6+.4*sin(q.x*.6-uNow*18.+a3.z*9.))*smoothstep(1.,.75,t); }
  c*=uGain*vK*soft; if(c.r+c.g+c.b<.002) discard; c*=exp(-uHazeDensity*D); o=vec4(c,al*soft); }`;

// ------------------------------------------------------------------------------------------------ motes
// m0: place, birth  m1: velocity, life  m2: colour, size  m3: target or centre, mode (0 free with weight, 1 drawn to the target, 2 circles and climbs, 3 falls up like embers, 4 dust in the light)
export const MOTE_VS = CAM + `in vec3 position; in vec4 m0,m1,m2,m3; uniform float uNow; uniform vec2 uResolution; out vec2 q; out vec3 vC; out vec3 vW;
float h1(float n){ return fract(sin(n*91.345)*47453.5); }
vec3 at(float t,float k){ float s=h1(m0.w*7.+m1.x*3.+m0.x); vec3 p; if(m3.w<.5){ p=m0.xyz+m1.xyz*(1.-exp(-1.4*t))/1.4; p.y-=3.7*t*t; }
  else if(m3.w<1.5){ float e=k*k*(1.6-.6*k); vec3 r=m0.xyz-m3.xyz; float a=e*(2.5+s*3.),c=cos(a),n=sin(a); r.xz=mat2(c,-n,n,c)*r.xz; p=m3.xyz+r*(1.-e)+m1.xyz*k*(1.-k); }
  else if(m3.w<2.5){ vec3 r=m0.xyz-m3.xyz; float a=t*length(m1.xz)+s,c=cos(a),n=sin(a); r.xz=mat2(c,-n,n,c)*r.xz; p=m3.xyz+r; p.y+=m1.y*t; }
  else { p=m0.xyz+m1.xyz*(1.-exp(-.8*t))/.8; p+=vec3(sin(t*2.1+s*40.),sin(t*1.7+s*17.)*.5,cos(t*1.9+s*29.))*.22*t; p.y+=.35*t*t*(m3.w<3.5?1.:.02); } return p; }
void main(){ float t=uNow-m0.w,k=t/m1.w; if(k<0.||k>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; } float tb=max(t-.022,0.); vec3 p=at(t,k),b=at(tb,tb/m1.w),v=p-uCam,d=p-b; float D=length(v),L=length(d); vec3 f=v/D,sd=normalize(cross(f,vec3(0,1,0))+vec3(1e-4)),up=cross(sd,f),ax=L>1e-4?d/L:up,nn=cross(ax,f); float nl=length(nn); if(nl<.05){ ax=up; nn=sd; } else { nn/=nl; ax=cross(f,nn); }
  float s=m2.w*(m3.w>1.4?1.:1.-.5*k),mn=D*1.15/uResolution.y,dim=min(1.,s/mn); s=max(s,mn); float str=s+min(L*.5*max(nl,.05),s*14.); q=vec2(position.x*2.-1.,position.y); vW=p+nn*q.x*s+ax*q.y*str; float fd=smoothstep(0.,.08,k)*(1.-smoothstep(.55,1.,k)),tw=m3.w>1.4?.55+.45*sin(uNow*9.+h1(m0.x)*60.):1.; vC=m2.rgb*fd*tw*dim*dim*smoothstep(.15,.8,D); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`;
export const MOTE_FS = AERIAL_GLSL + DEPTH_GLSL + `uniform vec3 uCam,uCamF; uniform sampler2D uDepth; uniform float uGain; in vec2 q; in vec3 vC,vW; out vec4 o;
void main(){ float r=length(q); if(r>1.) discard; vec3 rd=vW-uCam; if(dot(rd,uCamF)>viewZ(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r)+.03) discard; float g=smoothstep(.5,.1,r)*26.+pow(1.-r,2.)*5.; o=vec4(vC*g*uGain*exp(-uHazeDensity*length(rd)),0.); }`;
