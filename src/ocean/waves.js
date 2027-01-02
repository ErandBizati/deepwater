// Long waves placed by tools and events (addWave). Pure JS + the GLSL twin of the same formulas: keep evalOne() and wvOne() identical.
// Every frame each live wave is reduced to 16 numbers; the GPU gets them as uniforms and the CPU reads the same array, so both agree exactly.
export const MAXW = 12, STRIDE = 16;
export const KINDS = { ring: 0, hole: 1, rogue: 2, swell: 3, tsunami: 4, whirlpool: 5, hump: 6, flat: 7, trench: 8, land: 9 };
const G = 9.81, TAU = Math.PI * 2, clamp = (x, a, b) => x < a ? a : x > b ? b : x, ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, num = (x, d) => Number.isFinite(x) ? x : d;
const pk = u => Math.exp(-2.2 * (Math.sqrt(u * u + 0.02) - 0.1414214));

export const WAVES_GLSL = /* glsl */`
uniform vec4 uWv[${MAXW * 4}]; uniform int uWvN, uWvF;
uniform highp sampler2DArray uLandT; uniform vec2 uLandK; /* layers: older, newer */ uniform vec4 uLand; /* water in the streets (city/tide.js): corner x, z, 1/size, on */ uniform float uLandMix;
// rgba = level, foam, speed x, z. Its share of the surface: all on land and in the shallows, nothing where the sea is deep or outside the window
float landShare(vec2 x, float dep){ if(uLand.w<.5||dep>9.) return 0.; vec2 q=(x-uLand.xy)*uLand.z, e=min(q,1.-q); return smoothstep(.004,.03,min(e.x,e.y))*(1.-smoothstep(3.5,8.5,dep)); }
vec4 landWater(vec2 x){ vec2 q=(x-uLand.xy)*uLand.z; return mix(textureLod(uLandT,vec3(q,uLandK.x),0.),textureLod(uLandT,vec3(q,uLandK.y),0.),uLandMix); }
float wvPk(float u){ return exp(-2.2*(sqrt(u*u+.02)-.1414214)); }
float wvG(float u){ return exp(-min(u*u,40.)); }
// a breaking crest leans forward: water at distance s ahead of the crest (negative: behind) is carried pm*wvLean metres on, far enough to fold over where it breaks hard
float wvLean(float s, float pm, float L){ return pm<=0.?0.:pm*wvG(s/(s>0.?.5*pm+.012*L:1.6*pm+.05*L)); }
float wvBr(float a, float z){ return clamp(.60+.32*sin(4.1*a+z)+.24*sin(9.7*a+2.3*z),.12,1.); } // some stretches of a crest break harder than others
// returns the height above the weather sea. P: forward lean, q: roller (1 at the breaking crest), trail on the back, height within the wave 0..1, strength
float wvThrow(float v){ return v<=0.||v>=1.55?0.:v<.55?1.-(1.-v/.55)*(1.-v/.55):1.-(v-.55)*(v-.55)*.98; }
float wvOne(int i, vec2 x, float dep, out vec2 P, out vec4 q){
  P=vec2(0.); q=vec4(0.); vec4 a=uWv[i], b=uWv[i+1], c=uWv[i+2], d=uWv[i+3]; vec2 p=x-a.xy; float r2=dot(p,p); if(r2>d.w||r2<d.z) return 0.;
  int k=int(b.x+.5); float A=b.y, L=b.z, W=b.w;
  if(k==0){ float r=sqrt(r2), an=atan(p.y,p.x), s=r-c.x+L*(.05*sin(an*5.+c.z)+.03*sin(an*11.-c.z*2.)), B=c.y*clamp(.6+.32*sin(an*7.+c.z)+.24*sin(an*17.+2.),.12,1.), Lr=.55*A; A*=1.+.10*sin(an*3.+c.z)+.07*sin(an*8.+1.);
    float h=(s>0.?wvG(s/(.24*L)):cos(6.2831853*s/L)*wvG(s/(1.7*L)))*smoothstep(0.,.7*L,r); P=p/max(r,1e-3)*wvLean(s,d.y*A*B,L);
    q=vec4(B*max(0.,s>0.?1.-s/(1.5*Lr):1.+s/(.6*Lr)),s<0.?B*(1.-exp(s/(.3*Lr)))*exp(s/(.35*L)):0.,max(h,0.),A*.5); return A*h; }
  if(k==1){ // a crater that slams shut and heaves up a body of water: five lumps, each thrown up a little later than the last and falling as fast as things fall
    float u=r2/(W*W), e=exp(-.9*u), z=a.z, up=0., v=d.x; vec2 s=p/c.w; s+=.13*sin(s.yx*2.7+vec2(z,1.3)+v*1.5)+.05*sin(s.yx*6.1+vec2(2.,z)-v*3.);
    if(v>0.&&dot(s,s)<9.) for(int i=0;i<5;i++){ float f=float(i), g=z+f*2.1; vec2 o=i==0?vec2(0.):vec2(cos(g),sin(g))*(.45+.13*f); vec2 y=(s-o)/(i==0?.95:.62-.04*f); float m=dot(y,y); up+=wvThrow(v-f*.11)*(i==0?.62:.50-.05*f)*exp(-min(m*sqrt(m+.05),40.)); }
    up*=1.+.10*sin(s.x*5.+z)*sin(s.y*4.3-v*4.); float j=c.z*(up-.28*wvG((v-2.)/.35)*exp(-min(r2/(c.w*c.w),40.))), n=sqrt(r2)/c.w;
    q=vec4(c.y*(.8*smoothstep(.72,1.05,up)+.75*wvG((n-1.7)/.5)*smoothstep(1.,1.7,v)*smoothstep(3.,1.9,v)),c.y*min(1.,1.1*e)*.5*smoothstep(.5,0.,up),min(up,1.),max(c.z*up,A*e*.3)); return c.x*(1.-u)*e+j; }
  if(k==5){ float r=sqrt(r2), a0=.26*W, u=r/a0, t=1.-smoothstep(.55,1.,r/(1.7*W)), sp=sin(3.*atan(p.y,p.x)+4.2*log(max(u,.05))-c.z), ar=u*u/(1.+u*u*u);
    q=vec4(c.y*t*.55*smoothstep(.35,1.,sp)*ar*1.6,c.y*t*clamp(.55*exp(-u*u*.8)+(.55+.45*sp)*1.1/(1.+.7*u),0.,1.),0.,A*t); return (-A*pow(1.+u*u,-.8)+.05*A*sp*ar)*t; }
  if(k==6){ float r=sqrt(r2)/W, h=mix(wvG(r),wvPk(1.5*r),.45); q=vec4(0.,c.y*wvPk(3.*r),h*.6,A*h*.3); return A*h; }
  if(k==7||k==9) return 0.;
  if(k==8){ // a cut through the sea with standing walls; A: depth, L: length, W: half the width. It climbs out at both ends
    float s=dot(p,a.zw), l=dot(p,vec2(-a.w,a.z)), w=c.w, v=abs(l)+.05*W*sin(s*.19+c.z)+.03*W*sin(s*.53-c.z), e=1.-smoothstep(.5*L-1.6*W,.5*L,abs(s)), u=(v-W)/w;
    q=vec4(c.y*e*wvG((u-.2)/.8),c.y*e*.6*wvG((u-1.2)/1.2),0.,A*e*.3); return -A*e*(1.-smoothstep(-.5,.5,u))+.10*A*e*wvG((u-1.1)/1.0); }
  float s=dot(p,a.zw), l=dot(p,vec2(-a.w,a.z)), lw=l/W, m=1.+.09*sin(2.9*l/L+c.z)+.06*sin(7.3*l/L+2.*c.z), e=exp(-min(lw*lw*lw*lw,40.)), h, B, S, Lr=.55*A, Lt=.5*L;
  if(k==2){ s+=.16*L*(lw*lw)+L*(.045*sin(3.7*l/L+c.z)+.02*sin(9.1*l/L)); float u=s/L; S=s; B=c.y*e*wvBr(l/L,c.z);
    h=wvPk(u>0.?u*4.6:u*2.6); q.z=h*e; h=(h-.30*wvG((u-.62)/.26)-.24*wvG((u+.80)/.26)+.34*wvG((u+1.28)/.24)-.14*wvG((u+1.75)/.25))*e; q.w=A*e*wvG(u*.8); h*=A*m; P=a.zw*wvLean(S,d.y*A*m*B,L); }
  else if(k==3){ float ph=6.2831853*s/L-c.w+.35*sin(2.1*l/L+c.z), g=wvG(s/c.x); h=cos(ph); h=h+.24*(h*h-.5)+.10*max(h,0.)*h*h*h; S=(fract(ph/6.2831853+.5)-.5)*L; B=c.y*e*g*wvBr(l/L+floor(ph/6.2831853+.5)*.7,c.z);
    q.z=max(h,0.)*.8*e*g; q.w=A*e*g; h*=A*m*g*e*.86; Lt=.22*L; P=a.zw*wvLean(S,d.y*A*m*B,L); }
  else { // tsunami
    s+=L*(.05*lw*lw)+W*.012*sin(5.*lw+c.z)+A*(.5*sin(l/(4.*A))+.3*sin(l/(1.7*A)+1.)); S=s; float sh=clamp(pow(40./max(dep,3.),.25),.8,1.6), wf=c.x*mix(.55,1.,smoothstep(2.,40.,dep)), lu=9.*A;
    h=s>0.?wvG(s/wf):mix(1.,exp(s/L),1.-exp(s/(.3*L)))*(1.+.22*(cos(6.2831853*s/lu)-1.)*exp(s/(2.2*lu))); q.z=h*e; h-=.22*wvG((s-1.1*L)/(.5*L))*smoothstep(0.,.5*L,s);
    h*=A*m*sh*e*smoothstep(-3.2*L,-1.8*L,s); if(dep<0.) h*=1.-smoothstep(.2*A,1.7*A,-dep); B=c.y*e*wvBr(l/(6.*A),c.z); Lr=.7*wf; Lt=6.*A; q.w=A*e*exp(-abs(s)/(9.*A)); P=a.zw*wvLean(S,d.y*A*m*B,4.*wf); }
  q.x=B*max(0.,S>0.?1.-S/(1.5*Lr):1.+S/(.6*Lr)); q.y=S<0.?B*(1.-exp(S/(.3*Lr)))*exp(S/Lt):0.; return h;
}
// sum over the waves in the mask. dom: strongest wave here (-1 none), domW: how far it stands out
float wvAll(vec2 x, float dep, int mask, out vec2 P, out vec4 Q, out int dom, out float domW){
  float h=0., b1=0., b2=0.; P=vec2(0.); Q=vec4(0.); dom=-1; vec2 p; vec4 q;
  for(int i=0;i<uWvN;i++) if((mask>>i&1)==1){ h+=wvOne(i*4,x,dep,p,q); P+=p; Q=vec4(max(Q.xyz,q.xyz),Q.w+q.w); if(q.w>b1){ b2=b1; b1=q.w; dom=i; } else b2=max(b2,q.w); }
  domW=b1>.02?1.-smoothstep(.35,.9,b2/b1):0.; h/=sqrt(1.+h*h/28900.); float ls=landShare(x,dep); if(ls>0.){ h=mix(h,landWater(x).x,ls); P*=1.-ls; Q*=1.-ls; } return h; }
// local multiplier on the weather sea (Flatten)
float wvCalm(vec2 x){ float g=1.; for(int i=0;i<uWvN;i++) if(uWv[i*4+1].x>6.5){ vec2 p=(x-uWv[i*4].xy)/uWv[i*4+1].w; g*=1.-uWv[i*4+1].y*exp(-min(dot(p,p)*dot(p,p),40.)); } return g; }
`;
const wBr = (a, z) => clamp(0.60 + 0.32 * Math.sin(4.1 * a + z) + 0.24 * Math.sin(9.7 * a + 2.3 * z), 0.12, 1);
const S1 = Math.sin(1), C1 = Math.cos(1), S2 = Math.sin(2), C2 = Math.cos(2);
const g2 = u => { u *= u; return u > 40 ? 0 : Math.exp(-u); };

const toss = v => v <= 0 || v >= 1.55 ? 0 : v < 0.55 ? 1 - (1 - v / 0.55) ** 2 : 1 - (v - 0.55) ** 2 * 0.98;
/** Twin of the lumps in wvOne, k == 1. */
function lumps(x, y, v, z) {
  if (x * x + y * y >= 9) return 0; let up = 0;
  for (let i = 0; i < 5; i++) { const h = toss(v - i * 0.11); if (!h) continue; const g = z + i * 2.1, d = i ? 0.45 + 0.13 * i : 0, s = i ? 0.62 - 0.04 * i : 0.95, a = (x - d * Math.cos(g)) / s, b = (y - d * Math.sin(g)) / s, m = a * a + b * b; up += h * (i ? 0.50 - 0.05 * i : 0.62) * Math.exp(-Math.min(m * Math.sqrt(m + 0.05), 40)); }
  return up * (1 + 0.10 * Math.sin(x * 5 + z) * Math.sin(y * 4.3 - v * 4));
}

export class Waves {
  constructor() { this.list = []; this.p = new Float32Array(MAXW * STRIDE); this.prev = new Float32Array(MAXW * STRIDE); this.n = 0; this.flats = 0; this.calm = 0; this.amp = 0; this.t = 0; this.dtv = 0; this.px = 0; this.pz = 0; this.each = new Float64Array(MAXW); this.each0 = new Float64Array(MAXW); this.hn = 0; this._tr = new Float64Array(MAXW * 5).fill(NaN); this.noLean = false; this.leans = false; this.depthAt = null; this._pend = []; }

  add(o) {
    o = { ...o }; const kind = KINDS[o.kind] ?? 0; o.kind = Object.keys(KINDS)[kind];
    let H = clamp(num(o.height, 3), -150, 150); if (kind !== 6 && kind < 7) H = Math.abs(H); const a = Math.max(0.3, Math.abs(H));
    const L = clamp(num(o.length, kind === 4 ? 260 + 10 * a : kind === 2 ? Math.max(40, a * 9) : kind === 3 ? Math.max(35, a * 14) : Math.max(12, a * 8)), 2, 4000);
    const W = clamp(num(o.width, kind === 0 ? L * 0.6 : kind === 1 ? a * 1.5 : kind === 2 ? L * 1.8 : kind === 3 ? L * 3 : kind === 4 ? 1500 : kind === 5 ? 90 : 30), 0.8, 8000);
    let dx = num(o.dirX, 1), dz = num(o.dirZ, 0); const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl; o.x = num(o.x, 0); o.z = num(o.z, 0); o.height = H; o.length = L; o.width = W; o.dirX = dx; o.dirZ = dz;
    const w = { alive: true, o, kind, t0: this.t, fade: -1, fadeT: 0.5, x: o.x, z: o.z, s: 0, ph: 0, rnd: (this.list.length * 2.399 + o.x * 0.013 + o.z * 0.017) % 6.283, vx: 0, vz: 0, flags: 0, amp: 0,
      life: num(o.life, kind === 0 ? 90 : kind === 1 ? 9 * Math.sqrt(W / G) : kind === 2 ? 45 : kind === 3 ? 90 : kind === 4 ? 160 : 1e9), grow: Math.max(0.001, num(o.grow, kind === 0 ? 0.25 : kind === 1 ? 0.001 : kind === 2 ? 5 : kind === 3 ? 5 : kind === 4 ? 3 : kind === 5 ? 6 : 0.5)),
      c: num(o.speed, kind === 4 ? 32 : Math.sqrt(G * L / TAU)) };
    if (kind === 1) { const v = num(o.speed, 1); w.hj = 1.15 * H; w.tj = Math.sqrt(2 * w.hj / G) / v; w.t1 = 1.5 * Math.sqrt(W / G) / v; w.slam = w.t1 + 1.6 * w.tj; } // slam: seconds until the column has fallen back
    w.remove = (fade = 0.5) => { if (!w.alive) return; w.alive = false; if (fade <= 0) { const i = this.list.indexOf(w); if (i >= 0) this.list.splice(i, 1); } else { w.fade = this.t; w.fadeT = fade; } };
    if (this.list.length >= MAXW) { let b = 0, m = 1e9; this.list.forEach((q, i) => { const v = q.kind === 9 ? 1e8 : Math.abs(q.amp) * (q.o.driven ? 1e3 : q.kind === 5 || q.kind === 6 ? 4 : 1) * (q.alive ? 1 : 0.1); if (v < m) { m = v; b = i; } }); this.list[b].alive = false; this.list.splice(b, 1); }
    this.list.push(w); this._pack(0); return w;
  }
  clear() { for (const w of this.list) w.alive = false; this.list.length = 0; this._pend.length = 0; this.n = this.calm = this.amp = this.flats = 0; this.leans = false; }

  update(t) {
    const dt = clamp(t - this.t, 0, 0.25); this.t = t; if (!this.list.length) { this.n = this.calm = this.amp = this.flats = 0; this.leans = false; return; }
    if (dt > 0) { this.prev.set(this.p); this.dtv = dt; } this._pack(dt);
    if (this._pend.length) { for (const o of this._pend) this.add(o); this._pend.length = 0; }
  }
  _pack(dt) {
    const L = this.list, P = this.p, t = this.t; let amp = 0, calm = 0, flats = 0; this.leans = false;
    for (let i = L.length - 1; i >= 0; i--) { const w = L[i]; if (t - w.t0 > w.life) w.alive = false; if ((!w.alive && w.fade < 0) || (w.fade >= 0 && t - w.fade > w.fadeT)) { L.splice(i, 1); if (dt > 0) this.dtv = 0; } }
    for (let i = 0; i < L.length; i++) {
      const w = L[i], o = w.o, age = t - w.t0, k = w.kind, j = i * STRIDE; if (k === 9) { /* streets under water: no wave of its own, only the reach and the height of the other solver */ P.fill(0, j, j + STRIDE); P[j] = w.x = o.x; P[j + 1] = w.z = o.z; P[j + 4] = 9; P[j + 7] = 1; w.amp = 0; w.hy = this.land ? this.land.high : 0; w.r0 = 0; w.r1 = o.width; P[j + 15] = w.r1 * w.r1; amp += w.hy; continue; } let A = num(o.height, 0), len = o.length, W = Math.max(0.5, num(o.width, 10)), r1 = 0, r0 = 0, c0 = 0, c1 = 0, c2 = w.rnd, c3 = 0;
      let e = ss(0, w.grow, age) * (w.life < 1e8 ? 1 - ss(w.life * 0.72, w.life, age) : 1); if (w.fade >= 0) e *= 1 - ss(0, w.fadeT, t - w.fade);
      if (k === 0) { const R = W * 0.5 + w.c * age; A *= e * Math.pow(W / (W + w.c * age), 0.62); len *= 1 + 0.3 * Math.min(1, w.c * age / (20 * len)); c0 = R; r1 = R + len * 0.9; r0 = Math.max(0, R - len * 4.2); if (age > 3 && A < 0.03 * o.height && A < 0.04) w.alive = false; c1 = ss(0.035, 0.11, A / len); }
      else if (k === 1) {
        const u = age / Math.sqrt(W / G) * num(o.speed, 1), v = u - 0.6; let q = u < 0.6 ? -Math.sin(Math.PI / 2 * u / 0.6) : -Math.cos(v * 1.15) * Math.exp(-0.42 * v); const v1 = (age - w.t1) / w.tj; w.v1 = Math.max(0, v1);
        c0 = A * q * e; c2 = v1 > 0 && v1 < 3 ? w.hj * e : 0; c3 = W * (0.17 + 0.12 * ss(0.3, 1.7, v1)); r1 = W * 3.2; c1 = ss(0, 0.5, u) * Math.exp(-u * 0.16) * e; A *= e;
        if (o.rings !== false && dt > 0) { if (u > 0.45 && !(w.flags & 1)) { w.flags |= 1; this._pend.push({ kind: 'ring', x: o.x, z: o.z, height: o.height * 0.24, length: W * 1.7, width: W * 1.6, grow: 0.5 }); } if (v1 > 1.45 && !(w.flags & 2)) { w.flags |= 2; this._pend.push({ kind: 'ring', x: o.x, z: o.z, height: o.height * 0.2, length: W * 1.15, width: W * 0.8, grow: 0.6, foam: 0.6 }); } }
      } else if (k === 2) { w.x = o.x + o.dirX * w.c * age; w.z = o.z + o.dirZ * w.c * age; A *= e; r1 = Math.hypot(W * 1.7, len * 2.4); c1 = ss(0.045, 0.12, A / len); }
      else if (k === 3) { const n = Math.max(1, num(o.count, 5)); w.x = o.x + o.dirX * w.c * 0.5 * age; w.z = o.z + o.dirZ * w.c * 0.5 * age; A *= e; c0 = len * n * 0.36; c3 = TAU * w.c * 0.5 * age / len % TAU; r1 = Math.hypot(W * 1.7, c0 * 2.6); c1 = ss(0.05, 0.11, A / len); }
      else if (k === 4) { const d = this.depthAt ? this.depthAt(w.x, w.z) : 140, c = Math.min(w.c, Math.sqrt(G * (Math.max(d, 0) + 1.2 * Math.abs(A)))); w.s += c * dt; w.cNow = c; w.x = o.x + o.dirX * w.s; w.z = o.z + o.dirZ * w.s; A = Math.max(0.05, A * e); c0 = Math.max(6, 1.5 * A); r1 = Math.hypot(W * 1.6, len * 3.3); c1 = ss(0.5, 4, A); }
      else if (k === 5) { A *= e; w.ph += Math.sqrt(G * Math.max(A, 0.1) * 0.8) / (0.26 * W) * 1.6 * dt; c2 = w.ph % (TAU * 100); r1 = W * 1.7; c1 = ss(0.5, 4, A); w.x = num(o.x, w.x); w.z = num(o.z, w.z); }
      else { const x = num(o.x, w.x), z = num(o.z, w.z); if (dt > 0) { w.vx = clamp((x - w.x) / dt, -60, 60); w.vz = clamp((z - w.z) / dt, -60, 60); w.x = x; w.z = z; } A *= e; r1 = W * 3; c1 = k === 6 ? num(o.foam, 0) : 0; if (k === 7) { A = clamp(A, 0, 1) || 0; calm = 1; flats++; } }
      if (k === 8) { c1 = num(o.foam, 0.6); c3 = clamp(0.11 * W, 0.7, 2.2); r1 = Math.hypot(len * 0.5, W + 5 * c3) + 1; }
      if (o.driven) c1 = num(o.white, 0); else if (Number.isFinite(o.foam)) c1 = k === 6 || k === 8 ? o.foam : c1 * o.foam; if (k === 0 || k === 1) { w.x = o.x; w.z = o.z; } w.amp = k === 7 ? 0 : A; if (k !== 7) amp += k === 1 ? Math.max(Math.abs(c0), Math.abs(c2) * 1.45) : Math.abs(k === 4 ? A * 1.9 : A * 1.25);
      P[j] = w.x; P[j + 1] = w.z; P[j + 2] = o.dirX; P[j + 3] = o.dirZ; P[j + 4] = k; P[j + 5] = A; P[j + 6] = len; P[j + 7] = W; P[j + 8] = c0; P[j + 9] = c1; P[j + 10] = c2; P[j + 11] = c3; P[j + 12] = k === 3 ? w.x * o.dirX + w.z * o.dirZ + (w.c * 0.5 * age) : w.x * o.dirX + w.z * o.dirZ; const ln = P[j + 13] = k === 2 ? 0.34 : k === 3 ? 0.36 : k === 4 ? 0.42 : k === 0 ? 0.30 : 0; if (ln && c1 > 0.02) this.leans = true; w.r0 = r0; w.r1 = r1; w.hy = k === 7 ? 0 : k === 1 ? Math.max(Math.abs(c0), Math.abs(c2) * 1.45) : Math.abs(A) * (k === 4 ? 1.9 : 1.25); if (k === 1) { P[j + 2] = w.rnd; P[j + 3] = w.hj; P[j + 12] = w.v1; } P[j + 14] = r0 * r0; P[j + 15] = r1 * r1;
    }
    this.n = L.length; this.deps = false; for (const w of L) if (w.kind === 4 || w.kind === 9) this.deps = true; /* only this kind looks at the depth */ this.flats = flats; this.calm = calm; this.amp = amp;
  }

  /** Height of all waves at world x,z; dep = still-water depth there. px,pz: how far the water here has been carried forward by leaning crests. */
  height(x, z, dep = 1e4, P = this.p, E = this.each) { let y = 0; this.px = this.pz = 0; for (let i = 0, j = 0, n = this.n; i < n; i++, j += STRIDE) { const px = x - P[j], pz = z - P[j + 1], r2 = px * px + pz * pz; if (r2 > P[j + 15] || r2 < P[j + 14]) { E[i] = 0; continue; } y += E[i] = P[j + 4] === 0 ? this._ring(P, i, j, px, pz, r2) : this._one(P, j, px, pz, r2, dep); } y /= Math.sqrt(1 + y * y / 28900); return this.land && dep < 9 ? this.land.mix(x, z, dep, y, this, P !== this.p) : y; }
  /** Could a leaning crest be here? A cheap test on the distance from the crest line, so that most points skip the exact one. */
  near(x, z) {
    const P = this.p; for (let j = 0, e = this.n * STRIDE; j < e; j += STRIDE) { const ln = P[j + 13]; if (!(ln > 0) || !(P[j + 9] > 0)) continue; const px = x - P[j], pz = z - P[j + 1], r2 = px * px + pz * pz; if (r2 > P[j + 15] || r2 < P[j + 14]) continue; if (P[j + 4] !== 2) return true;
      const L = P[j + 6], l = (pz * P[j + 2] - px * P[j + 3]) / P[j + 7], s = px * P[j + 2] + pz * P[j + 3] + 0.16 * L * l * l, m = 1.2 * ln * P[j + 5]; if (s > -0.07 * L - 3.2 * (1.6 * m + 0.05 * L) && s < 0.07 * L + m + 3.2 * (0.5 * m + 0.012 * L)) return true; }
    return false;
  }
  /** Undo the forward lean: the place whose water now stands p metres ahead of the crest. Under an overhang the upper sheet wins. */
  _unlean(p, pm, L) {
    if (!(pm > 0.02) || this.noLean) return p; const wf = 0.5 * pm + 0.012 * L, wb = 1.6 * pm + 0.05 * L; if (p < -3.2 * wb || p > pm + 3.2 * wf) return p;
    let lo, hi; if (p <= pm) { lo = p - pm; hi = p < 0 ? p : 0; } else { lo = 0; hi = p; }
    for (let i = 0; i < 13; i++) { const s = (lo + hi) * 0.5, u = s / (s > 0 ? wf : wb); if (s + pm * Math.exp(-u * u) < p) lo = s; else hi = s; } return (lo + hi) * 0.5;
  }
  /** _one for a ring, the kind there are most of. The sines of 3, 5, 7, 8, 11 and 17 times the bearing come from powers of its unit vector instead of from atan2 and sin: the same formula, equal to about 1e-14 of the height. */
  _ring(P, i, j, px, pz, r2) {
    let A = P[j + 5]; const L = P[j + 6], cx = P[j + 8], cy = P[j + 9], cz = P[j + 10], T = this._tr, o = i * 5; if (T[o] !== cz) { T[o] = cz; T[o + 1] = Math.sin(cz); T[o + 2] = Math.cos(cz); T[o + 3] = Math.sin(cz * 2); T[o + 4] = Math.cos(cz * 2); }
    const r = Math.sqrt(r2), a = r ? px / r : 1, b = r ? pz / r : 0, a2 = a * a - b * b, b2 = 2 * a * b, a3 = a2 * a - b2 * b, b3 = a2 * b + b2 * a, a5 = a3 * a2 - b3 * b2, b5 = a3 * b2 + b3 * a2, a8 = a5 * a3 - b5 * b3, b8 = a5 * b3 + b5 * a3, a11 = a8 * a3 - b8 * b3, b11 = a8 * b3 + b8 * a3, sz = T[o + 1], c1 = T[o + 2];
    let q = r - cx + L * (0.05 * (b5 * c1 + a5 * sz) + 0.03 * (b11 * T[o + 4] - a11 * T[o + 3])), dq = 0; A *= 1 + 0.10 * (b3 * c1 + a3 * sz) + 0.07 * (b8 * C1 + a8 * S1); const pm = P[j + 13] * A * cy;
    if (pm > 0.02 && !this.noLean) { const a7 = a5 * a2 - b5 * b2, b7 = a5 * b2 + b5 * a2, a16 = a8 * a8 - b8 * b8, b16 = 2 * a8 * b8, a17 = a16 * a - b16 * b, b17 = a16 * b + b16 * a, q1 = this._unlean(q, pm * clamp(0.6 + 0.32 * (b7 * c1 + a7 * sz) + 0.24 * (b17 * C2 + a17 * S2), 0.12, 1), L); dq = q - q1; if (dq) { this.px += px / (r || 1) * dq; this.pz += pz / (r || 1) * dq; q = q1; } }
    return A * (q > 0 ? g2(q / (0.24 * L)) : Math.cos(TAU * q / L) * g2(q / (1.7 * L))) * ss(0, 0.7 * L, r - dq);
  }
  _one(P, j, px, pz, r2, dep) {
    const k = P[j + 4]; let A = P[j + 5]; const L = P[j + 6], W = P[j + 7], cx = P[j + 8], cy = P[j + 9], cz = P[j + 10], cw = P[j + 11], ln = P[j + 13];
    if (k === 0) { const r = Math.sqrt(r2), an = Math.atan2(pz, px), q0 = r - cx + L * (0.05 * Math.sin(an * 5 + cz) + 0.03 * Math.sin(an * 11 - cz * 2)), B = cy * clamp(0.6 + 0.32 * Math.sin(an * 7 + cz) + 0.24 * Math.sin(an * 17 + 2), 0.12, 1); A *= 1 + 0.10 * Math.sin(an * 3 + cz) + 0.07 * Math.sin(an * 8 + 1);
      const q = this._unlean(q0, ln * A * B, L), dq = q0 - q; if (dq) { this.px += px / (r || 1) * dq; this.pz += pz / (r || 1) * dq; } return A * (q > 0 ? g2(q / (0.24 * L)) : Math.cos(TAU * q / L) * g2(q / (1.7 * L))) * ss(0, 0.7 * L, r - dq); }
    if (k === 1) { const u = r2 / (W * W); const v = P[j + 12], z = P[j + 2], C = cx * (1 - u) * Math.exp(-0.9 * u); if (!(v > 0) || !cz) return C; const a = px / cw, b = pz / cw;
      const s = a + 0.13 * Math.sin(b * 2.7 + z + v * 1.5) + 0.05 * Math.sin(b * 6.1 + 2 - v * 3), w = b + 0.13 * Math.sin(a * 2.7 + 1.3 + v * 1.5) + 0.05 * Math.sin(a * 6.1 + z - v * 3);
      return C + cz * (lumps(s, w, v, z) - 0.28 * g2((v - 2) / 0.35) * Math.exp(-Math.min(r2 / (cw * cw), 40))); }
    if (k === 5) { const r = Math.sqrt(r2), u = r / (0.26 * W), t = 1 - ss(0.55, 1, r / (1.7 * W)), sp = Math.sin(3 * Math.atan2(pz, px) + 4.2 * Math.log(Math.max(u, 0.05)) - cz), ar = u * u / (1 + u * u * u); return (-A * Math.pow(1 + u * u, -0.8) + 0.05 * A * sp * ar) * t; }
    if (k === 6) { const r = Math.sqrt(r2) / W, g = g2(r); return A * (g + (pk(1.5 * r) - g) * 0.45); }
    if (k === 7 || k === 9) return 0;
    if (k === 8) { const s = px * P[j + 2] + pz * P[j + 3], l = pz * P[j + 2] - px * P[j + 3], v = Math.abs(l) + 0.05 * W * Math.sin(s * 0.19 + cz) + 0.03 * W * Math.sin(s * 0.53 - cz), e = 1 - ss(0.5 * L - 1.6 * W, 0.5 * L, Math.abs(s)), u = (v - W) / cw; return -A * e * (1 - ss(-0.5, 0.5, u)) + 0.10 * A * e * g2(u - 1.1); }
    const dx = P[j + 2], dz = P[j + 3]; let s = px * dx + pz * dz; const l = pz * dx - px * dz, lw = l / W, m = 1 + 0.09 * Math.sin(2.9 * l / L + cz) + 0.06 * Math.sin(7.3 * l / L + 2 * cz), e = Math.exp(-Math.min(lw * lw * lw * lw, 40));
    const lean = (S, B, Lw) => { const S0 = this._unlean(S, ln * A * m * B, Lw), q = S - S0; if (q) { this.px += dx * q; this.pz += dz * q; s -= q; } };
    if (k === 2) { s += 0.16 * L * lw * lw + L * (0.045 * Math.sin(3.7 * l / L + cz) + 0.02 * Math.sin(9.1 * l / L)); if (ln * cy > 0) lean(s, cy * e * wBr(l / L, cz), L); const u = s / L;
      return A * m * e * (pk(u > 0 ? u * 4.6 : u * 2.6) - 0.30 * g2((u - 0.62) / 0.26) - 0.24 * g2((u + 0.80) / 0.26) + 0.34 * g2((u + 1.28) / 0.24) - 0.14 * g2((u + 1.75) / 0.25)); }
    if (k === 3) { const wob = 0.35 * Math.sin(2.1 * l / L + cz) - cw; if (ln * cy > 0) { const n = Math.floor((TAU * s / L + wob) / TAU + 0.5), S = ((TAU * s / L + wob) / TAU - n) * L; lean(S, cy * e * g2(s / cx) * wBr(l / L + n * 0.7, cz), L); }
      const ph = TAU * s / L + wob; let h = Math.cos(ph); h = h + 0.24 * (h * h - 0.5) + 0.10 * Math.max(h, 0) * h * h * h; return A * m * h * g2(s / cx) * e * 0.86; }
    s += L * 0.05 * lw * lw + W * 0.012 * Math.sin(5 * lw + cz) + A * (0.5 * Math.sin(l / (4 * A)) + 0.3 * Math.sin(l / (1.7 * A) + 1)); const sh = clamp(Math.pow(40 / Math.max(dep, 3), 0.25), 0.8, 1.6), wf = cx * (0.55 + 0.45 * ss(2, 40, dep)), lu = 9 * A; if (ln * cy > 0) lean(s, cy * e * wBr(l / (6 * A), cz), 4 * wf);
    let h; if (s > 0) h = g2(s / wf); else { const f = 1 - Math.exp(s / (0.3 * L)); h = (1 + (Math.exp(s / L) - 1) * f) * (1 + 0.22 * (Math.cos(TAU * s / lu) - 1) * Math.exp(s / (2.2 * lu))); } h -= 0.22 * g2((s - 1.1 * L) / (0.5 * L)) * ss(0, 0.5 * L, s);
    h *= A * m * sh * e * ss(-3.2 * L, -1.8 * L, s); if (dep < 0) h *= 1 - ss(0.2 * A, 1.7 * A, -dep); return h;
  }
  /** A random point of a breaking crest within R of (x,z): out = { x, z, dirX, dirZ, c, A, b } or null. For spray. */
  crest(x, z, R, out) {
    if (!this.n) return null; const i = Math.random() * this.n | 0, w = this.list[i], j = i * STRIDE, P = this.p, k = P[j + 4]; if (!w || !(P[j + 9] > 0.1) || !(k === 0 || k === 2 || k === 3 || k === 4)) return null; const A = P[j + 5], L = P[j + 6], W = P[j + 7], cz = P[j + 10], px = x - P[j], pz = z - P[j + 1]; out.A = A; out.c = k === 4 ? w.cNow || w.c : w.c;
    if (k === 0) { const r = Math.hypot(px, pz); if (Math.abs(r - P[j + 8]) > R) return null; const an = Math.atan2(pz, px) + (Math.random() - 0.5) * 2 * R / Math.max(P[j + 8], 1), q = P[j + 8] - L * (0.05 * Math.sin(an * 5 + cz) + 0.03 * Math.sin(an * 11 - cz * 2)); out.b = P[j + 9] * clamp(0.6 + 0.32 * Math.sin(an * 7 + cz) + 0.24 * Math.sin(an * 17 + 2), 0.12, 1); out.dirX = Math.cos(an); out.dirZ = Math.sin(an); const g = q + P[j + 13] * A * out.b; out.x = P[j] + out.dirX * g; out.z = P[j + 1] + out.dirZ * g; }
    else {
      const dx = P[j + 2], dz = P[j + 3], l = pz * dx - px * dz + (Math.random() - 0.5) * 2 * R, lw = l / W, e = Math.exp(-Math.min(lw * lw * lw * lw, 40)); let s, n = 0;
      if (k === 2) s = -0.16 * L * lw * lw - L * (0.045 * Math.sin(3.7 * l / L + cz) + 0.02 * Math.sin(9.1 * l / L)); else if (k === 4) s = -L * 0.05 * lw * lw - W * 0.012 * Math.sin(5 * lw + cz) - A * (0.5 * Math.sin(l / (4 * A)) + 0.3 * Math.sin(l / (1.7 * A) + 1));
      else { const o = P[j + 11] - 0.35 * Math.sin(2.1 * l / L + cz); n = Math.round(((px * dx + pz * dz) / L) - o / TAU + (Math.random() - 0.5)); s = (n + o / TAU) * L; out.b = 0; }
      out.b = P[j + 9] * e * wBr(k === 4 ? l / (6 * A) : l / L + n * 0.7, cz) * (k === 3 ? g2(s / P[j + 8]) : 1); s += P[j + 13] * A * out.b; out.dirX = dx; out.dirZ = dz; out.x = P[j] + dx * s - dz * l; out.z = P[j + 1] + dz * s + dx * l;
    }
    return Math.hypot(out.x - x, out.z - z) < R * 1.5 && out.b > 0.12 ? out : null;
  }
  calmAt(x, z) { let g = 1; const P = this.p; for (let j = 0, e = this.n * STRIDE; j < e; j += STRIDE) if (P[j + 4] === 7) { const a = (x - P[j]) / P[j + 7], b = (z - P[j + 1]) / P[j + 7], q = a * a + b * b; g *= 1 - P[j + 5] * Math.exp(-Math.min(q * q, 40)); } return g; }
  /** Water velocity of the waves at x,z into o[0..2]. y: their height there without the lean, when height() has just been asked for this very point and nothing leaned; hn: that height. */
  velocity(x, z, dep, o, y = NaN) {
    this.noLean = true; o[0] = o[2] = 0; const E = this.each, y1 = this.height(x, z, dep, this.prev, this.each0); if (y !== y) y = this.height(x, z, dep); this.hn = y; o[1] = this.dtv > 0 ? clamp((y - y1) / this.dtv, -60, 60) : 0; const P = this.p;
    for (let i = 0; i < this.n; i++) { const j = i * STRIDE, w = this.list[i], px = x - P[j], pz = z - P[j + 1], r2 = px * px + pz * pz; if (!w || r2 > P[j + 15] || r2 < P[j + 14]) continue; const k = P[j + 4], h = E[i], r = Math.sqrt(r2) || 1, L = P[j + 6];
      if (k === 0) { const u = Math.min(w.c, 1.56 * Math.sqrt(L)) * clamp(TAU * h / L, -0.6, 0.9); // rings sent out faster than free waves do not carry the water along any faster
        o[0] += px / r * u; o[2] += pz / r * u; }
      else if (k === 1) { const u = clamp(-o[1] * 0.6, -25, 25) * Math.min(1, r / P[j + 7]) * Math.exp(-r2 / (P[j + 7] * P[j + 7])); o[0] += px / r * -u; o[2] += pz / r * -u; }
      else if (k === 2 || k === 3) { const u = w.c * clamp(TAU * h / L, -0.6, 0.9); o[0] += P[j + 2] * u; o[2] += P[j + 3] * u; }
      else if (k === 4) { const u = w.cNow * clamp(h / (Math.max(h, 0) + clamp(dep, 1, 25)), -0.3, 0.9); o[0] += P[j + 2] * u; o[2] += P[j + 3] * u; }
      else if (k === 5) { const W = P[j + 7], q = r / (0.26 * W), A = P[j + 5], v = Math.sqrt(G * r * A * 1.6 * q / (0.26 * W) * Math.pow(1 + q * q, -1.8)) * (1 - ss(0.55, 1, r / (1.7 * W))), a = px / r, b = pz / r; o[0] += -b * v - a * v * 0.22; o[2] += a * v - b * v * 0.22; }
      else if (k === 6) { const f = Math.min(1, Math.abs(h / (P[j + 5] || 1))); o[0] += w.vx * f; o[2] += w.vz * f; }
    }
    if (this.land && dep < 9) this.land.flow(x, z, dep, o); this.noLean = false; return o;
  }
}
