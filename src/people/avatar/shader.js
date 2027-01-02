// One shader for skin, eyes, teeth, cloth, shoes and hair of every person, near or far. A vertex finds its place for that person's build in tShape. A person is one row in two tables:
// tWho (who they are: body, colours, wounds; sent when it changes) and tDyn (where they are, face, wind; sent every frame). Their bones come from the baked clips (tClip) or from a row of their own (tPose).
import { SW } from './store.js';
export const HDR = 22, MAXW = 24, WHO = HDR + MAXW * 2, DYN = 8; // texels of a row of tWho (wounds after the header) and of tDyn: 0 place and size, 1 turn, 2 clip row, second row, share of it, live row or -1, 3 turn of the head, then lamps and room (room.js), 4 5 face, 6 eyes, 7 wind
/** Bones: turn since the rest pose and shift. b is a bone of the rig, or a spare slot after them. */
export const BONES = (NB, HEAD, NECK, BEND) => /* glsl */`
uniform highp sampler2D tDyn,tPose,tClip; uniform vec3 uRest[${NB}];
vec4 dyr(int i,int row){ return texelFetch(tDyn,ivec2(i,row),0); }
vec4 dwNl(vec4 a,vec4 b,float t){ return normalize(mix(a,dot(a,b)<0.?-b:b,t)); }
void dwClip(int b,float r,out vec4 q,out vec3 p){ int y=int(r); float g=fract(r); ivec2 c=ivec2(b*2,y); q=texelFetch(tClip,c,0); p=texelFetch(tClip,c+ivec2(1,0),0).xyz; if(g>.004){ q=dwNl(q,texelFetch(tClip,c+ivec2(0,1),0),g); p=mix(p,texelFetch(tClip,c+ivec2(1,1),0).xyz,g); } }
void bn(int b,vec4 ps,vec4 hl,out vec4 q,out vec3 t){
  if(ps.w>-.5){ ivec2 c=ivec2(b*2,int(ps.w+.5)); q=texelFetch(tPose,c,0); t=texelFetch(tPose,c+ivec2(1,0),0).xyz; return; }
  if(b>${HEAD}&&b<=${HEAD + 3}) b=${HEAD}; dwClip(b,ps.x,q,t); if(ps.z>.002){ vec4 q2; vec3 t2; dwClip(b,ps.y,q2,t2); q=dwNl(q,q2,ps.z); t=mix(t,t2,ps.z); }
  if(b>=${NB}) return; vec3 r=uRest[b]; if((b==${HEAD}||b==${NECK})&&(hl.x!=0.||hl.y!=0.)){ vec2 a=hl.xy*.2,s=sin(a),c=cos(a); vec4 h=vec4(s.x*s.y,s.x*c.y,c.x*s.y,c.x*c.y); if(b==${HEAD}){ vec3 d=uRest[${HEAD}]-uRest[${NECK}]; t+=qr(q,qr(h,d)-d); a=hl.xy*.5; s=sin(a); c=cos(a); h=vec4(s.x*s.y,s.x*c.y,c.x*s.y,c.x*c.y); } q=qm(q,h); } t-=qr(q,r);
}
/** How far elbows, knees and back are bent: creases in the cloth. */
void bends(vec4 ps,out vec4 a,out float t){ if(ps.w>-.5){ ivec2 c=ivec2(${BEND * 2},int(ps.w+.5)); a=texelFetch(tPose,c,0); t=texelFetch(tPose,c+ivec2(1,0),0).x; return; } ivec2 c=ivec2(${BEND * 2},int(ps.x)); a=texelFetch(tClip,c,0); t=texelFetch(tClip,c+ivec2(1,0),0).x; if(ps.z>.002){ c.y=int(ps.y); a=mix(a,texelFetch(tClip,c,0),ps.z); t=mix(t,texelFetch(tClip,c+ivec2(1,0),0).x,ps.z); } }
`;
const v3 = a => `vec3(${a.map(x => x.toFixed(5)).join(',')})`;
export const QUAT = 'vec3 qr(vec4 q,vec3 v){ vec3 t=2.*cross(q.xyz,v); return v+q.w*t+cross(q.xyz,t); }\nvec4 qm(vec4 a,vec4 b){ return vec4(a.w*b.xyz+b.w*a.xyz+cross(a.xyz,b.xyz),a.w*b.w-dot(a.xyz,b.xyz)); }\n';
export const VERT = (NX, S, B) => /* glsl */`
precision highp isampler2D; precision highp int;
in uvec4 aBI; in vec4 aBW; in uvec4 aA; in vec4 aB; in uvec2 aHide,aDeep; in uvec2 aBase; in float aFace; in float iSlot;
uniform highp sampler2D tWho; uniform highp isampler2D tShape,tFace; uniform vec3 uEye[24]; uniform float uFaceRows,uTime;
out vec3 vRest,vRN; out vec2 vTx; out vec4 vTintA,vTintB; out vec4 vMix; flat out ivec4 vWho; out float vChain; out vec3 vTg; flat out vec4 vBend; flat out float vBow; flat out vec2 vRm;
${QUAT}${BONES(...B)}
vec4 hd(int i){ return texelFetch(tWho,ivec2(i,int(iSlot)),0); }
vec4 dy(int i){ return dyr(i,int(iSlot)); }
ivec4 sh(int t){ return texelFetch(tShape,ivec2(t%${SW},t/${SW}),0); }
vec3 fc(int r){ int f=int(aFace+.5); return vec3(texelFetch(tFace,ivec2(f%${SW},r*int(uFaceRows)+f/${SW}),0).xyz)/400000.; }
vec3 nrm(int w){ int q=w+32768; vec2 e=vec2(float(q>>8),float(q&255))-128.; e/=127.; vec3 n=vec3(e,1.-abs(e.x)-abs(e.y)); if(n.z<0.) n.xy=(1.-abs(n.yx))*vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.); return normalize(n); }
uniform ivec4 uHang; bool dwGone=false;
void person(out vec3 P,out vec3 N){
#ifndef DW_CAPS
  if((aA.x==0u||aA.x==10u)&&(aDeep.x|aDeep.y)!=0u){ vec4 m=hd(3); uvec2 bits=uvec2(uint(m.x)|(uint(m.y)<<16),uint(m.z)|(uint(m.w)<<16)); if((aDeep.x&bits.x)!=0u||(aDeep.y&bits.y)!=0u){ dwGone=true; P=vec3(0.); N=vec3(0.,1.,0.); vRest=vRN=vTg=P; vTx=vec2(0.); vTintA=vTintB=vMix=vec4(0.); vWho=ivec4(0); vChain=0.; vBend=vec4(0.); vBow=0.; return; } }
#endif
  int row=int(iSlot); bool far=fract(iSlot)>.1; vec4 h0=dy(0),h1=dy(1),h2=hd(2),ps=dy(2),hl=dy(3); vRm=hl.zw; float idf=fract(h2.x)*16.; int id=int(h2.x), id2=int(idf); float mixT=fract(idf); int one=int(aBase.y&0x3fffffffu); if((aBase.y&0x40000000u)!=0u) { id=id%6; id2=id2%6; } int t=int(aBase.x)+id*one, t2=int(aBase.x)+id2*one;
  ivec4 s0=sh(t); vec3 r=vec3(s0.xyz)/14000., n=nrm(s0.w); if(mixT>.02){ s0=sh(t2); r=mix(r,vec3(s0.xyz)/14000.,mixT); n=normalize(mix(n,nrm(s0.w),mixT)+vec3(0.,1e-5,0.)); } int mat=int(aA.x), limb=int(aA.w); id=int(h2.x); id2=int(idf);
  vec3 dwOut=n; { float gi=clamp(hd(21).w,-.02,.03); if((gi!=0.||aB.x>.01)&&(mat==0||mat==1||mat==9||mat==10)){ // leaner or heavier: away from the axis of trunk, leg or arm, never along the own normal, so that the turned-in side of a hem stays with its outside and skin and clothes move as one
    float sg=clamp(r.z/.05,-1.,1.),k=smoothstep(1.50,1.40,r.y)*smoothstep(.09,.25,r.y); vec3 g=vec3((r.x-.012)/.0130,0.,r.z/.0260); g/=max(length(g),1.); vec3 e=vec3(r.x-clamp((r.y-.5)*.1,-.03,.03),0.,r.z-.090*sg); e/=max(length(e),.03); g=mix(e,g,smoothstep(.78,.98,r.y));
    k*=1.+1.3*exp(-pow((r.y-1.08)/.12,2.))*smoothstep(0.,.10,r.x)*step(0.,gi)*(limb==1||limb==2?0.:1.);
    if(limb==1||limb==2){ vec3 a=${v3(S.arm)},q=vec3(r.xy,r.z*sign(r.z))-${v3(S.sh)}; float s=dot(q,a); q-=a*s; q/=max(length(q),.02); q.z*=sign(r.z); float w=smoothstep(.0,.14,s); g=mix(g,q,w); k*=mix(1.,.45*smoothstep(1.02,1.12,r.y),w); }
    r+=g*gi*k; dwOut=g/max(length(g),.3); } }
  vRest=r; vRN=n; float hide=0.;
  if(mat==0||mat==10){ vec4 m=hd(3); uvec2 bits=uvec2(uint(m.x)|(uint(m.y)<<16),uint(m.z)|(uint(m.w)<<16)); if((aHide.x&bits.x)!=0u||(aHide.y&bits.y)!=0u){ if(mat==0){ hide=far?2.2:1.; r-=n*(far?.020:.009); } else r-=n*.016; } }
  vec4 e0=dy(4); if(aFace>=0.&&e0.x>0.&&!far){ vec4 e1=dy(5); vec3 d=vec3(0.); for(int k=0;k<8;k++){ float e=k<4?e0[k]:e1[k-4]; if(e<=0.) continue; int s=int(e); float w=fract(e)*1.02; if(s<2){ d+=(mixT>.02?mix(fc(17+id*2+s),fc(17+id2*2+s),mixT):fc(17+id*2+s))*w; } else d+=fc(s)*w; } r+=d; }
  if(mat==2){ // the globe turns about its own centre; ball joints of the rig sit a little off for some faces
    int sd=r.z<0.?0:1; vec3 c=mix(uEye[id*2+sd],uEye[id2*2+sd],mixT); vTg=vec3((r.y-c.y)/.012,0.,0.); vec4 g=dy(6); float y=r.z<0.?g.x:g.z, p=r.z<0.?g.y:g.w; vec4 q=qm(vec4(0.,sin(y*.5),0.,cos(y*.5)),vec4(0.,0.,sin(p*.5),cos(p*.5))); r=c+qr(q,r-c); n=qr(q,n); }
  // skinning: half way between linear and dual quaternion, keeps volume at twisted and bent joints without bulging
  vec4 Q=vec4(0.),D=vec4(0.),q0=vec4(0.); vec3 L=vec3(0.);
  for(int k=0;k<4;k++){ float w=aBW[k]; if(w<.002) break; if(far){ if(k>1) break; w/=aBW.x+aBW.y; } vec4 q; vec3 tr; bn(int(aBI[k]),ps,hl,q,tr); if(k==0) q0=q; if(dot(q,q0)<0.) q=-q; L+=w*(qr(q,r)+tr); Q+=w*q; D+=w*.5*vec4(tr*q.w+cross(tr,q.xyz),-dot(tr,q.xyz)); }
  float l=1./length(Q); Q*=l; D*=l; vec3 dq=qr(Q,r)+2.*(Q.w*D.xyz-D.w*Q.xyz+cross(Q.xyz,D.xyz)); P=mix(L,dq,.6); N=qr(Q,n); vec3 gd=r-vec3(-.02,1.80,0.); gd=mix(gd,vec3(gd.x*.2,-.12,gd.z*.2),smoothstep(1.62,1.50,r.y)); if(mat==4&&hd(21).z>15.5&&r.x>-.092) gd=vec3(-.108,1.69,0.)-r; if(mat==4) vTg=qr(Q,gd-n*dot(gd,n)); else if(mat!=2) vTg=vec3(position.xy,floor(aB.w*255.+.5)-1.); // cloth: metres along it, fabric
#ifndef DW_CHEAP
  if(aB.x>.01&&!far&&(mat==1||mat==10||mat==4)){ vec4 wv=dy(7); float f=aB.x*wv.w; float amp=min(length(wv.xyz)*7.,1.), an=atan(r.z,r.x+.02); vec3 sw=wv.xyz*aB.x*(.55+.45*aB.x); vec3 un=normalize((mat==4?N:qr(Q,dwOut))+1e-5); sw-=un*min(dot(sw,un),0.)*mix(.97,.55,smoothstep(.85,.60,r.y)); vec3 fo=mat==4?N:qr(Q,dwOut); P+=sw+fo*f*.013*sin(uTime*6.4+r.y*15.+an*3.+h2.z*40.)+fo*f*.007*sin(uTime*10.7+r.y*27.-an*5.)+fo*aB.x*amp*.012*sin(uTime*8.2+r.y*19.+an*2.); P.y+=abs(dot(sw,vec3(1.,0.,1.)))*.18; }
#endif
  P=qr(h1,P*h0.w)+h0.xyz; N=qr(h1,N); if(mat==4) vTg=mat3(viewMatrix)*qr(h1,vTg);
  vTx=vec2(uv.x,1.-uv.y); int slot=int(aA.z); vec4 c0,c1; if(mat==0){ c0=hd(12); c1=hd(11); } else if(mat==2){ c0=hd(13); c1=c0; } else if(slot==0){ float fa=floor(aB.w*255.+.5)-1.; bool inn=mat==10&&mod(hd(21).z,2.)>.5&&(fa<2.5||fa==7.)&&fa>=0.; c0=hd(inn?5:4); c1=hd(inn?4:5); if(inn) c1.rgb=c0.rgb*.8; } else if(slot==1){ c0=hd(6); c1=hd(7); } else if(slot==2){ c0=hd(8); c1=c0; if(mat==10) c1.rgb=aB.w*255.<5.5?vec3(.52,.51,.48):vec3(.022,.017,.014); } else if(slot==3){ c0=hd(9); c1=hd(10); } else if(slot==5){ c0=hd(5); c1=hd(4); } else if(slot==6){ c0=hd(7); c1=hd(6); } else { c0=hd(11); c1=c0; }
  vTintA=c0; vTintB=c1; vMix=vec4(aB.y,hide,h2.z,aB.x); vWho=ivec4(row,mat,int(aA.y),mat!=0&&(limb==3||limb==4)&&any(equal(ivec4(int(aA.y)),uHang))?0:limb); // coat, robe and skirt stay whole on the person who loses a leg
  if(mat==0) vWho.z=int(h2.y+.5);
  vBend=vec4(0.); vBow=0.; if(mat==1||mat==10) bends(ps,vBend,vBow);
  float s=0.; if(limb==1||limb==2) s=dot(vec3(vRest.xy,abs(vRest.z))-${v3(S.sh)},${v3(S.arm)}); else if(limb==3||limb==4) s=.93-vRest.y; else if(limb==5) s=vRest.y-1.5; vChain=s;
}
`;
export const FRAG_PARS = /* glsl */`
precision highp sampler2DArray; precision highp sampler3D; precision highp int;
in vec3 vRest,vRN; in vec2 vTx; in vec4 vTintA,vTintB; in vec4 vMix; flat in ivec4 vWho; in float vChain; in vec3 vTg; flat in vec4 vBend; flat in float vBow; flat in vec2 vRm;
uniform highp sampler2D tWho; uniform sampler2DArray tSkin,tCloth,tMisc,tHair; uniform float uTime,uGore; uniform vec4 uFab[14]; uniform sampler3D tNz;
// noise from a small repeating volume: four independent fields a fetch, quick to compile and to run
vec4 nz4(vec3 p){ vec3 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return textureLod(tNz,(i+f+.5)/64.,0.); }
float vnoise3(vec3 p){ return nz4(p).x; }
float vnoise(vec2 p){ return nz4(vec3(p,7.3)).y; }
#ifdef DW_SELF
uniform highp sampler2DShadow tSelf; uniform mat4 uSelfM[8]; uniform float uSelfOf[8];
#endif
vec4 hd(int i){ return texelFetch(tWho,ivec2(i,vWho.x),0); }
int dwMat; vec2 dwFine; float dwRough,dwAO,dwThin,dwWet,dwH,dwCurv,dwFuzz,dwOil,dwMet; vec2 dwNrm; vec3 dwTan; float dwCav;
// limbs that are off: every limb shows only a stretch lo..hi of its own length
bool cutAway(out float edge){ int l=vWho.w; vec4 lo=hd(17),hi=hd(18),e=hd(19); edge=1.; float a,b; if(l==0){ if(e.z<.5) return true; return false; } if(l==5){ a=e.x; b=e.y; } else { a=lo[l-1]; b=hi[l-1]; } if(a<-8.&&b>8.) return false;
  float n=(vnoise3(vRest*140.)-.5)*.011+(vnoise3(vRest*420.)-.5)*.004; float cl=vWho.y==1||vWho.y==10?(vnoise3(vRest*vec3(90.,30.,90.))-.35)*.05:0.; float s=vChain+n; float d=min(s-a+(a>-8.?cl:0.),b-s+(b<8.?cl:0.)); edge=d; return d<0.; }
`;
// surface: returns linear colour, fills the dw* values
export const FRAG_SURF = /* glsl */`
float dwHash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
vec3 surface(){
  dwMat=vWho.y; int layer=vWho.z; vec2 uv=vTx; float ao=vMix.x, seed=vMix.z; vec3 c; dwRough=.8; dwAO=ao; dwThin=0.; dwWet=vTintA.w*0.; dwH=0.; dwCurv=0.; dwFuzz=0.; dwOil=0.; dwMet=0.; dwNrm=vec2(0.); dwFine=vec2(0.); dwCav=1.;
  float wet=hd(4).w, pale=hd(5).w, dirt=hd(6).w, burn=hd(7).w, sweat=hd(8).w; vec3 p=vRest;
  if(dwMat==0){
    vec4 t=texture(tSkin,vec3(uv,float(layer))); c=mix(vec3(dot(t.rgb,vec3(.34,.56,.10))),t.rgb,1.15)*vTintA.rgb; c/=1.+1.05*max(0.,c.r-.22); c.gb=min(c.gb,c.r*mix(vec2(.70,.56),vec2(.62,.46),smoothstep(.25,.5,c.r))); float face=smoothstep(1.50,1.56,p.y), dist=length(vViewPosition);
    dwH=(t.a-.5)*.0016; dwCav=clamp(1.+(t.a-.5)*1.1,.55,1.15);
    float pore=0.; float px=fwidth(p.y)+fwidth(p.z); if(px<.0008){ float f=smoothstep(.0008,.00022,px); vec3 q=p*820.; pore=(vnoise3(q)-.5)*.6+(vnoise3(q*2.1)-.5)*.4; dwH+=pore*.00019*f; dwCav*=1.+pore*.22*f; }
    float blot=vnoise3(p*31.+seed*50.)*.6+vnoise3(p*83.)*.4; c*=vec3(1.)+(blot-.5)*vec3(.05,.09,.09); // blood under the skin is never even
    // redder where it lies near the surface: nose, ears, cheeks, knuckles, knees, elbows
    float az=abs(p.z), rd=face*(.8*exp(-pow(length(vec3(p.x-.118,p.y-1.632,p.z))/.020,2.))+.55*exp(-pow(length(vec2(p.y-1.632,az-.045))/.026,2.))*step(.03,p.x)+.7*smoothstep(.072,.084,az)); if(vWho.w==1||vWho.w==2) rd+=.35*smoothstep(.55,.66,vChain); c*=mix(vec3(1.),vec3(1.03,.88,.85),clamp(rd,0.,1.)*(1.-pale));
    dwRough=mix(.57,.49,face*.8)+(blot-.5)*.10-(t.a-.5)*.14; { float ck=face*exp(-pow(length(vec2(p.y-1.625,az-.045))/.028,2.)); dwRough+=.07*ck; } dwOil=face*(.38*exp(-pow(length(vec2(p.y-1.70,p.z))/.05,2.))+.5*exp(-pow(length(vec2(p.y-1.64,p.z))/.02,2.)))*step(.05,p.x);
    float lip=face*smoothstep(.05,.14,t.r-t.g*1.28)*smoothstep(1.,.55,length(vec2(az/.034,(p.y-1.592)/.017)))*step(.05,p.x); c*=mix(vec3(1.),vec3(.98,.76,.76),lip*(1.-pale)); dwRough=mix(dwRough,.42,lip); dwOil=max(dwOil,lip*.25);
    dwThin=face*smoothstep(.070,.082,az)*.45+face*exp(-pow(length(vec3(p.x-.112,p.y-1.625,az-.010))/.012,2.))*.5; if(vWho.w==1||vWho.w==2) dwThin+=.35*smoothstep(.60,.68,vChain); dwCurv=mix(.35,1.,max(dwThin,rd));
    c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(1.04,1.02,.92),pale*.62); c*=1.-.12*pale;
    if(hd(21).z>7.5&&p.y>1.59){ float hl=1.7520,ha=atan(abs(p.z),p.x+.004);hl+=0.0005*clamp((ha-0.00)*2.857,0.,1.);hl+=-0.0020*clamp((ha-0.35)*3.704,0.,1.);hl+=-0.0285*clamp((ha-0.62)*4.348,0.,1.);hl+=-0.0290*clamp((ha-0.85)*6.667,0.,1.);hl+=-0.0350*clamp((ha-1.00)*5.556,0.,1.);hl+=0.0090*clamp((ha-1.18)*5.556,0.,1.);hl+=0.0235*clamp((ha-1.36)*6.250,0.,1.);hl+=-0.0095*clamp((ha-1.52)*2.326,0.,1.);hl+=-0.0385*clamp((ha-1.95)*5.000,0.,1.);hl+=-0.0325*clamp((ha-2.15)*2.857,0.,1.);hl+=-0.0060*clamp((ha-2.50)*1.538,0.,1.); float n1=vnoise3(p*vec3(260.,60.,260.)), n2=vnoise3(p*vec3(1500.,260.,1500.)); float k=smoothstep(-.020,-.003,p.y-hl+(n1-.5)*.016); c=mix(c,vTintB.rgb*.62,k*mix(smoothstep(.30,.75,n2+k*.35),1.,k*k)*mix(.92,.22,smoothstep(.04,.22,vTintB.g))); dwOil*=1.-k; dwRough=mix(dwRough,.7,k); } // the hair does not start at a cut edge
    // stubble and hair roots
    float st=vTintB.w; if(st>.01){ float m=0.; float jaw=smoothstep(1.634,1.596,p.y-max(0.,.062-p.x)*.9)*smoothstep(1.500,1.545,p.y+max(0.,p.x-.03)*.25)*step(-.005,p.x)*(1.-lip)*smoothstep(-.005,.03,p.x); m=jaw*st; float g=.55+.9*vnoise3(p*950.); c=mix(c,min(vTintB.rgb*vec3(.62,.56,.50)+c*.30,c*(.58+.3*step(.62,vnoise3(p*1300.)))),clamp(m*g*(1.+.5*smoothstep(.75,1.,st)),0.,1.)*mix(.46,.92,smoothstep(.7,1.,st))); dwOil*=1.-m; }
    { float sk=floor(mod(hd(21).z,8.)*.5); if(sk>.5&&(vWho.w==3||vWho.w==4||sk>1.5&&vWho.w==0)&&p.y<(sk>1.5?1.02:.165)){ float rb=sin(atan(p.z-sign(p.z)*.09,p.x+.02)*70.); c=(sk>1.5?vec3(.020,.019,.022):fract(seed*7.3)>.72?vec3(.50,.49,.47):vec3(.028,.030,.036))*(1.+.12*rb); dwH=rb*.0002; dwRough=.88; dwFuzz=.5; dwOil=0.; dwThin=0.; dwCurv=0.; } } // socks; tights under skirts and robes
  } else if(dwMat==2){ // eye: iris depth, wet film, shade under the lid
    vec4 t=texture(tMisc,vec3(uv,float(layer))); c=t.rgb; vec2 e=uv.y<.5?uv-vec2(.704,.293):uv-vec2(.293,.707); float r=length(e); vec3 vd=normalize(vViewPosition);
    float ir=smoothstep(.118,.108,r); float L=dot(t.rgb,vec3(.4,.5,.1)); float pu=mix(.030,.052,vTintA.w); float an=atan(e.y,e.x); float fib=.65+.7*vnoise(vec2(an*11.,r*26.))*vnoise(vec2(an*27.,r*9.)+4.); vec3 iris=vTintA.rgb*fib*(.55+1.1*smoothstep(.04,.10,r))*(1.-.75*smoothstep(.096,.115,r)); iris*=1.+.9*exp(-pow((r-.055)/.012,2.)); c=mix(c*vec3(.70,.66,.63),iris*.85,ir); c=mix(c,vec3(.0035),smoothstep(pu+.004,pu-.003,r)); c=mix(c,c*vec3(1.05,.72,.66),.55*smoothstep(.17,.30,r)); { float ey=vTg.x; float lid=mix(.46,1.,smoothstep(.62,.10,ey))*mix(.72,1.,smoothstep(-.62,-.30,ey)); c*=lid; dwAO=mix(.25,.9,smoothstep(.10,.75,ao))*lid; dwRough=mix(.10,.045,smoothstep(.10,.0,abs(ey+.40))); } dwThin=0.; dwOil=1.;
  } else if(dwMat==3){ vec4 t=texture(tMisc,vec3(uv,float(layer))); c=t.rgb*vec3(.80,.77,.70); dwRough=.20; dwAO=clamp(.42+ao*3.,0.,.85); }
  else if(dwMat==7||dwMat==8||dwMat==9){ vec4 t=texture(tMisc,vec3(uv,float(layer))); c=t.rgb*vTintA.rgb; dwH=(t.a-.5)*.0022; dwRough=dwMat==9?.32:.50-(t.a-.5)*.5; dwMet=dwMat==9?1.:0.; }
  else if(dwMat==1||dwMat==10){ vec4 t=texture(tCloth,vec3(uv,float(layer))); float sh=t.b*2., fpx=length(fwidth(p)); bool own=dwMat==10; float met=0.; vec3 cA=vTintA.rgb,cB=vTintB.rgb;
    if(own){ // our own: the map holds seams and folds, the fabric its weave
      dwNrm=(t.rg-.5)*vec2(2.3,-2.3); int fb=int(vTg.z+.5); vec4 K=uFab[fb], f=texture(tCloth,vec3(vTg.xy*4.,float(fb))); dwFine=(f.rg-.5)*2.7*K.z*smoothstep(.00105,.00030,fpx); float two=smoothstep(.14,.42,t.a); met=smoothstep(.72,.9,t.a); int pt=int(hd(21).y);
      if(pt>4&&vWho.z>12&&fb<4){ float u=fract(hd(21).y); if(pt==5){ float b=abs(fract(p.y*(7.+16.*u))-.5)*2., w=fwidth(p.y)*(7.+16.*u)*2.2; cA=mix(cA,cB,smoothstep(.52-w,.52+w,b)); } else if(pt==6){ float y=p.y-(1.20+.12*u), w=fwidth(p.y); cA=mix(cB,cA,smoothstep(-w,w,y)); } else { vec2 q=vTg.xy*(9.+7.*u), i=floor(q); float fw=max(fwidth(q.x),fwidth(q.y))*3., k=0.; for(int e=0;e<4;e++){ vec2 o=i+vec2(e&1,e>>1)-.5; vec2 cl=floor(o+.5); float h=dwHash(cl+floor(seed*40.)), a=h*6.283; vec2 d=q-cl-.25*vec2(cos(a*3.),sin(a*5.)); d=vec2(d.x*cos(a)-d.y*sin(a),d.x*sin(a)+d.y*cos(a)); float r=length(d), t2=atan(d.y,d.x), lf=.44*(.35+.65*abs(cos(t2*2.5))); k=max(k,smoothstep(fw,-fw,r-lf)*(1.-.45*smoothstep(.05,.0,abs(d.y)))); } cA=mix(cA,cB,k*(1.-smoothstep(.5,1.4,fw))+.38*smoothstep(.5,1.4,fw)); } } // broad bands, two colours, leaves
      if(pt>0&&pt<5&&vWho.z>12&&fb<4){ float sc=fract(hd(21).y)*90.+20.; vec2 q=vTg.xy*sc, w=fwidth(q)*1.2; vec2 b=smoothstep(.5-w,.5+w,abs(fract(q)-.5)*2.)*(1.-smoothstep(.35,.8,w)); float k=pt==1?b.x:pt==2?b.y:pt==3?(b.x+b.y)*.5:max(smoothstep(.80,.88,abs(fract(q.x*.5)-.5)*2.),smoothstep(.80,.88,abs(fract(q.y*.5)-.5)*2.))*.8; cA=mix(cA,cB,k*(pt==3?.85:1.)); }
      c=mix(cA,cB,two)*sh; c*=mix(1.,f.b*2.,K.w*(1.-met)); c=mix(c,vec3(.50,.40,.24)*min(sh,1.3),met); dwCav=clamp(.30+.70*sh,.35,1.1); dwRough=mix(K.x,.36,met); dwMet=met*.9; dwFuzz=K.y*(1.-met); if(fb==11){ dwRough-=(f.b-.5)*.35; } dwAO*=mix(1.,clamp(sh,.4,1.),.45); }
    else { dwNrm=(t.rg-.5)*vec2(.9,-.9); c=mix(vTintA.rgb,vTintB.rgb,smoothstep(.35,.65,t.a))*mix(1.,sh,.92); dwCav=clamp(.35+.65*sh,.4,1.15); dwRough=.86; dwFuzz=.6; }
    if(!own&&(vWho.w==1||vWho.w==2)&&vChain>-.02){ float sm=exp(-pow((vChain-.012)/.0014,2.))*smoothstep(.0035,.0012,fpx); c*=1.-.35*sm; dwH-=.0011*sm; } // the seam where the sleeve is set in
    { float s=vChain, k=0.; vec2 eb=vBend.xy, kn=vBend.zw; float bd=0., along=0.; int l=vWho.w;
      if(l==1||l==2){ bd=l==1?eb.x:eb.y; k=exp(-pow((s-.275)/.075,2.))*(.35+1.3*bd)+exp(-pow((s-.06)/.09,2.))*.75+smoothstep(.36,.50,s)*.45; along=s; }
      else if(l==3||l==4){ bd=l==3?kn.x:kn.y; k=exp(-pow((s-.44)/.09,2.))*(.35+1.2*bd)+smoothstep(.66,.84,s)*.55+exp(-pow((s-.04)/.07,2.))*.5; along=s; }
      else if(l==0){ bd=vBow; k=exp(-pow((p.y-1.07)/.09,2.))*(.35+1.1*bd)+.30*exp(-pow((abs(p.z)-.15)/.05,2.))*smoothstep(1.12,1.3,p.y); along=p.y; }
      if(own){ k=max(0.,k-((l==1||l==2)?.35*exp(-pow((s-.275)/.075,2.))+exp(-pow((s-.06)/.09,2.))*.75+smoothstep(.36,.50,s)*.45:(l==3||l==4)?.35*exp(-pow((s-.44)/.09,2.))+smoothstep(.66,.84,s)*.55+exp(-pow((s-.04)/.07,2.))*.5:.35*exp(-pow((p.y-1.07)/.09,2.))+.30*exp(-pow((abs(p.z)-.15)/.05,2.))*smoothstep(1.12,1.3,p.y)))*.8; }
      if(k>.03){ vec4 q=nz4(vec3(along*46.+(p.x+abs(p.z))*9.,p.x*13.+seed*7.,p.z*13.)), q2=nz4(vec3(along*88.-p.x*22.,p.x*24.+3.,p.z*24.+seed*5.)); float rg=1.-abs(q.x*2.-1.), rh=1.-abs(q2.y*2.-1.); rg=rg*rg*.75+rh*rh*.32; dwH+=(rg-.45)*.0052*k*smoothstep(.0045,.0015,fpx); float sh2=(rg-.42)*min(k,1.2); c*=1.+.30*clamp(sh2,-.6,.35)*smoothstep(.009,.003,fpx); dwCav*=1.+.25*clamp(sh2,-.6,.2); } }
    if(!own){ vec2 w=uv*vec2(620.); float px=max(fwidth(w.x),fwidth(w.y)); float f=smoothstep(.9,.25,px); if(f>0.){ float a=sin(w.x*6.283),b=sin(w.y*6.283); float th=mix(a,b,step(0.,sin((w.x+w.y)*3.1416))); dwH+=th*.00007*f; c*=1.+th*.10*f; } } c*=.93+.14*vnoise3(p*47.+seed*9.); }
  else { c=vTintA.rgb; }
  // weather and dirt
  if(dirt>.01){ float m=smoothstep(1.-dirt*.8,1.25-dirt*.6,vnoise3(p*7.+seed*13.)*.6+vnoise3(p*29.)*.4+.25*smoothstep(.6,.0,p.y)); c=mix(c,vec3(.095,.070,.048),m*.65); dwRough=mix(dwRough,.95,m*.6); }
  if(burn>.01){ float m=smoothstep(1.-burn,1.15-burn*.7,vnoise3(p*9.+seed*21.)*.65+vnoise3(p*37.)*.35); c=mix(c,vec3(.018,.014,.012),m*.85); dwRough=mix(dwRough,.7,m); dwOil*=1.-m; }
  if(dwMat==0||dwMat==2) wet=max(wet,sweat*.45*step(.5,1.-float(dwMat))); if(wet>.01&&dwMat!=2){ if(dwMat==1||dwMat==10){ c*=1.-.55*wet; dwRough=mix(dwRough,.34,wet*.85); dwFuzz*=1.-wet; } else if(dwMat==0){ float bead=smoothstep(.62,.80,vnoise3(p*230.))*wet; dwRough=mix(dwRough,.18,wet*.6); dwOil+=wet*.9; dwH+=bead*.00035; } else dwRough*=1.-.6*wet; }
  { float fr=hd(21).x; if(fr>.01&&fr<1.5){ vec4 q=nz4(p*30.), q2=nz4(p*210.); float up=vRN.y*.5+.5, m=clamp(fr*1.5-.55+.55*q.x+.35*up*fr+(q2.x-.5)*.5,0.,1.)*smoothstep(0.,.25,fr); if(dwMat==2) m*=.35; c=mix(c,vec3(dot(c,vec3(.3,.5,.2)))*vec3(.85,.97,1.12),.55*fr); c=mix(c,vec3(.66,.74,.80)*(.8+.35*q2.y),m*.85); dwRough=mix(dwRough,.38+.3*q2.z,m); dwOil*=1.-m; dwH+=(q2.x-.5)*.0007*m; dwThin*=1.-m*.7; } } // rime
  return c;
}
`;
