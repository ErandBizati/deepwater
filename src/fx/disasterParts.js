// GPU-driven pieces for disasters: lightning bolts, puffs (stateless billboards), meteor trails, falling/blowing particles, aurora.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { AERIAL_GLSL, DEPTH_GLSL } from '../core/glsl.js';
const TAU = Math.PI * 2, R = Math.random, rr = (a, b) => a + (b - a) * Math.random(), V = v => ({ value: v });
const PRE = 'precision highp float; precision highp int; precision highp sampler3D;\n';
const ADD = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthWrite: false }, OVER = { ...ADD, blendDst: THREE.OneMinusSrcAlphaFactor };
const raw = (name, vs, fs, uniforms, o = {}) => new THREE.RawShaderMaterial({ name, glslVersion: THREE.GLSL3, vertexShader: PRE + 'uniform mat4 projectionMatrix,viewMatrix;\n' + vs, fragmentShader: PRE + 'out vec4 o;\n' + fs, uniforms, toneMapped: false, side: THREE.DoubleSide, ...o });
/** Instanced quad strip writer: ring buffer of `w`-float records split into vec4 attributes, uploads only what changed. */
class Ring {
  constructor(cap, vecs) { this.cap = cap; this.w = vecs * 4; this.a = new Float32Array(cap * this.w); this.b = new THREE.InstancedInterleavedBuffer(this.a, this.w, 1).setUsage(THREE.DynamicDrawUsage); const g = this.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]); for (let i = 0; i < vecs; i++) g.setAttribute('i' + i, new THREE.InterleavedBufferAttribute(this.b, 4, i * 4)); g.instanceCount = 0; this.n = 0; this.max = 0; this.until = -1; this.d = []; }
  next() { const i = this.n; this.n = (i + 1) % this.cap; this.max = Math.max(this.max, i + 1); this.d.push(i); return i * this.w; }
  flush(now) { if (this.max && now > this.until) { this.max = this.n = 0; this.d.length = 0; } this.geo.instanceCount = this.max; if (!this.d.length) return; const a = this.d[0], b = this.d[this.d.length - 1]; this.b.clearUpdateRanges(); if (b >= a) this.b.addUpdateRange(a * this.w, (b - a + 1) * this.w); else { this.b.addUpdateRange(a * this.w, (this.cap - a) * this.w); this.b.addUpdateRange(0, (b + 1) * this.w); } this.b.needsUpdate = true; this.d.length = 0; }
  clear() { this.n = this.max = 0; this.until = -1; this.d.length = 0; this.geo.instanceCount = 0; }
}

// ------------------------------------------------------------------------------------------------ lightning
const strokeAt = (i, seed) => i * (.055 + .065 * ((seed * 7.31 + i * .618) % 1)); // seconds after the first return stroke
export function boltLight(t, strokes, seed, lead) { t -= lead; if (t < 0) return 0; let s = 0, last = 0; for (let i = 0; i < strokes; i++) { const u = t - strokeAt(i, seed); if (u >= 0) { s += Math.exp(-u / .038) * (i ? .75 : 1); last = u; } } return s + .10 * Math.exp(-last / .11); }
const BOLT_VS = /* glsl */`
in vec3 position; in vec4 i0,i1,i2,i3; uniform vec3 uCamPos; uniform vec2 uResolution; uniform float uNow,uHalo; out vec2 q; out float vI,vL; out vec3 wp;
float strokeAt(float i,float s){return i*(.055+.065*fract(s*7.31+i*.618));}
void main(){ // i0: a, width  i1: b, branch 0/1  i2: birth, seed, strokes, lead  i3: arrival a, arrival b, brightness, -
  float t=uNow-i2.x,s=0.,last=0.,lt=t-i2.w; if(lt>=0.){ int n=int(i1.w>.5?1.:i2.z); for(int i=0;i<n;i++){ float u=lt-strokeAt(float(i),i2.y); if(u>=0.){ s+=exp(-u/(i1.w>.5?.10:.038))*(i>0?.75:1.); last=u; } } s+=.10*exp(-last/.11); } else { float ar=t/i2.w; s=ar>i3.x?.035+.5*exp(-(ar-i3.x)*26.):0.; }
  s*=i3.z; vI=s; if(s<.0025||t<0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec3 p=mix(i0.xyz,i1.xyz,position.x),d=normalize(i1.xyz-i0.xyz),v=p-uCamPos; float L=length(v); vec3 sd=normalize(cross(d,v)); float px=L*1.15/uResolution.y, w=i0.w*(uHalo>.5?17.:1.), mw=px*(uHalo>.5?8.:1.1); if(w<mw){ vI*=uHalo>.5?1.:max(w/mw,.35); w=mw; }
  vL=length(i1.xyz-i0.xyz)/w; vec3 e=d*(position.x*2.-1.)*w*(uHalo>.5?1.:.35); wp=p+sd*position.y*w+e; q=vec2(position.x*vL+(position.x*2.-1.)*(uHalo>.5?1.:0.),position.y); gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.); }`;
export class Bolts {
  constructor() {
    this.ring = new Ring(5000, 4); const u = { uCamPos: env.u.uCamPos, uResolution: env.u.uResolution, uNow: V(0) }; this.now = u.uNow; this.live = [];
    this.core = new THREE.Mesh(this.ring.geo, raw('dw-bolt', BOLT_VS, 'in vec2 q; in float vI,vL; in vec3 wp; void main(){ float c=1.-abs(q.y); if(vI<.035) discard; o=vec4(vec3(.74,.86,1.)*vI*(420.+900.*c*c),1.); }', { ...u, uHalo: V(0) }));
    this.halo = new THREE.Mesh(this.ring.geo, raw('dw-bolt-halo', BOLT_VS, AERIAL_GLSL + 'uniform vec3 uCamPos; in vec2 q; in float vI,vL; in vec3 wp; void main(){ float dx=max(max(-q.x,q.x-vL),0.),r=length(vec2(dx,q.y)); if(r>1.) discard; float g=pow(1.-r,3.); float od=uHazeDensity*length(wp-uCamPos); float cr=smoothstep(.075,.03,abs(q.y))*step(dx,0.); o=vec4((vec3(.42,.60,1.)*g*9.+(vI<.035?vec3(.7,.85,1.)*cr*90.:vec3(0)))*vI*exp(-od*.8),0.); }', { ...u, uHalo: V(1), uSunDir: env.u.uSunDir, uHorizonColor: env.u.uHorizonColor, uSunHaze: env.u.uSunHaze, uHazeDensity: env.u.uHazeDensity }, ADD));
    for (const m of [this.core, this.halo]) { m.frustumCulled = false; m.visible = false; m.castShadow = m.receiveShadow = false; } this.halo.renderOrder = 30;
  }
  /** { from, to, level, lead, strokes, seed } */
  add(o) {
    const now = this.now.value, A = o.from, B = o.to, D = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), l = o.level, w = .10 * Math.pow(9, (l - 1) / 9);
    const jag = (a, b, n, amp) => { let P = [a, b]; for (let k = 0; k < n; k++) { const Q = [P[0]]; for (let i = 1; i < P.length; i++) { const p = P[i - 1], q = P[i], f = rr(.38, .62); Q.push([p[0] + (q[0] - p[0]) * f + rr(-1, 1) * amp, p[1] + (q[1] - p[1]) * f + rr(-.45, .45) * amp, p[2] + (q[2] - p[2]) * f + rr(-1, 1) * amp], q); } P = Q; amp *= .60; } return P; }; // midpoint displacement: kinks at every scale
    const seg = (a, b, w, br, t0, t1, I) => { const q = this.ring.next(), a_ = this.ring.a; a_[q] = a[0]; a_[q + 1] = a[1]; a_[q + 2] = a[2]; a_[q + 3] = w; a_[q + 4] = b[0]; a_[q + 5] = b[1]; a_[q + 6] = b[2]; a_[q + 7] = br; a_[q + 8] = now; a_[q + 9] = o.seed; a_[q + 10] = o.strokes; a_[q + 11] = o.lead; a_[q + 12] = Math.min(t0, 1); a_[q + 13] = Math.min(t1, 1); a_[q + 14] = I; };
    const branch = (p, dx, dy, dz, len, w, t0, I, deep) => { const e = [p[0] + dx * len, Math.max(3, p[1] + dy * len), p[2] + dz * len], n = Math.max(2, Math.min(5, Math.round(Math.log2(len / 5)))), P = jag(p, e, n, len * .11), m = P.length - 1; for (let i = 0; i < m; i++) { const c = 1 - i / m; seg(P[i], P[i + 1], w * (.3 + .7 * c), 1, t0 + i / m * .3, t0 + (i + 1) / m * .3, I * (.15 + .85 * c)); if (deep && i > 0 && R() < 3.2 / m) branch(P[i + 1], dx + rr(-.8, .8), dy * rr(.4, 1.2), dz + rr(-.8, .8), len * rr(.2, .5) * (.4 + c), w * .55, t0 + i / m * .3, I * .55 * c, deep - 1); } };
    const P = jag(A, B, 7, D * .07), n = P.length - 1, nb = (6 + l * 1.8) * Math.min(1, D / 400); for (let i = 0; i < n; i++) { seg(P[i], P[i + 1], w, 0, i / n, (i + 1) / n, 1); const q = i / n; if (q > .04 && q < .95 && R() < nb / n * 1.25 * (1 - .3 * q)) { const an = R() * TAU, s = rr(.45, 1.15); branch(P[i + 1], Math.cos(an) * s, -rr(.3, .95), Math.sin(an) * s, D * rr(.07, .30) * (1.1 - q * .5), w * .42, q, rr(.35, .9), 2); } }
    const life = o.lead + strokeAt(o.strokes, o.seed) + .7; this.ring.until = Math.max(this.ring.until, now + life); this.live.push({ t0: now, end: now + life, o, w }); if (this.live.length > 12) this.live.shift(); this.core.visible = this.halo.visible = true;
  }
  _seg(a, b, w, t0, t1, I, seed, n, lead) { const q = this.ring.next(), A = this.ring.a; A[q] = a[0]; A[q + 1] = a[1]; A[q + 2] = a[2]; A[q + 3] = w; A[q + 4] = b[0]; A[q + 5] = b[1]; A[q + 6] = b[2]; A[q + 7] = 1; A[q + 8] = this.now.value; A[q + 9] = seed; A[q + 10] = n; A[q + 11] = lead; A[q + 12] = t0; A[q + 13] = t1; A[q + 14] = I; }
  _show(life) { this.ring.until = Math.max(this.ring.until, this.now.value + life); this.core.visible = this.halo.visible = true; }
  /** The channel spreads over the water: crooked branches that hug the waves and fork as they thin out. y(x, z): height, NaN where there is no water. */
  surface(p, level, y) {
    const L0 = 3 + level * 1.5, n = Math.round(5 + level * .7), seed = R(); let left = 420; const run = (P, a, len, w, I, t, deep) => { const st = Math.max(.5, len / 9); let x = P[0], z = P[2], h = P[1]; for (let s = 0; s < len && left > 0; s += st) { a += rr(-.75, .75); const X = x + Math.cos(a) * st, Z = z + Math.sin(a) * st, Y = y(X, Z); if (!(Y === Y)) return; const k = 1 - s / len; left--; this._seg([x, h, z], [X, Y, Z], w * (.35 + .65 * k), t, Math.min(1, t + st / L0 * .6), I * (.2 + .8 * k), seed, 1, .05); t = Math.min(1, t + st / L0 * .6); x = X; z = Z; h = Y; if (deep && R() < .42) run([x, h, z], a + (R() < .5 ? -1 : 1) * rr(.4, 1.2), len * k * rr(.3, .7), w * .6, I * .7 * k, t, deep - 1); } };
    for (let i = 0; i < n; i++) run(p, i / n * TAU + rr(-.35, .35), L0 * rr(.55, 1.15), .014 + .0022 * level, .34, 0, 2); this._show(.9);
  }
  /** Along given points: over steel plates. */
  path(P, w, level) { const seed = R(), n = P.length - 1; for (let i = 0; i < n; i++) this._seg(P[i], P[i + 1], w, i / n, (i + 1) / n, .5 * (1 - .7 * i / n), seed, 1, .04); this._show(.9); }
  /** Brightest bolt right now -> writes flash.pos / returns intensity 0..~1.5 */
  update(now, flash) { this.now.value = now; if (!this.core.visible) return 0; let best = 0; for (let i = this.live.length - 1; i >= 0; i--) { const b = this.live[i]; if (now > b.end) { this.live.splice(i, 1); continue; } const s = boltLight(now - b.t0, b.o.strokes, b.o.seed, b.o.lead) * (.35 + .1 * b.o.level); if (s > best) { best = s; const A = b.o.from, B = b.o.to; flash.set(A[0] * .25 + B[0] * .75, A[1] * .25 + B[1] * .75, A[2] * .25 + B[2] * .75, s); } } this.ring.flush(now); if (!this.ring.max) this.core.visible = this.halo.visible = false; return best; }
  clear() { this.ring.clear(); this.live.length = 0; this.core.visible = this.halo.visible = false; }
}

// ------------------------------------------------------------------------------------------------ puffs
export const PUFF = { spray: 0, steam: 1, smoke: 2, fire: 3, ash: 4, ice: 5, lava: 6 };
const PUFF_VS = AERIAL_GLSL.replace('uniform vec3 uSunDir;', 'uniform vec3 uSunDir;') + /* glsl */`
in vec3 position; in vec4 i0,i1,i2,i3; uniform vec3 uCamPos; uniform float uNow; uniform vec3 uWindV; out vec2 q; out vec3 wp; out vec4 vP; out float vS; flat out int vK; out vec3 vT,vH;
void main(){ // i0: pos, birth  i1: vel, life  i2: size, growth, alpha, kind  i3: drag, gravity, seed, wind share
  float t=uNow-i0.w,k=t/i1.w; if(t<0.||k>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; } vK=int(i2.w+.5); float dg=max(i3.x,.02),e=(1.-exp(-dg*t))/dg; vec3 w=uWindV*i3.w; vec3 c=i0.xyz+w*t+(i1.xyz-w)*e; c.y+=.5*i3.y*t*t*(dg>.3?1./(1.+dg*t*.5):1.);
  float s=i2.x*(1.+(i2.y-1.)*(1.-exp(-t*2.2/i1.w*1.6))*1.1); vec3 f=normalize(c-uCamPos),r=normalize(cross(f,vec3(0.,1.,0.))),u=cross(r,f); float an=i3.z*6.28+t*(i3.z-.5)*.9; vec2 p=vec2(position.x*2.-1.,position.y); q=p; vec2 g=vec2(p.x*cos(an)-p.y*sin(an),p.x*sin(an)+p.y*cos(an));
  wp=c+(r*g.x+u*g.y)*s; vP=vec4(k,i2.z,i3.z,t); vS=s; vec3 cw=c-uCamPos; float D=length(cw); vP.y*=smoothstep(.6*s,2.2*s,D); // never fill the lens
  vec3 z0=applyAerial(vec3(0.),uCamPos,c); vH=z0; vT=applyAerial(vec3(1.),uCamPos,c)-z0; gl_Position=projectionMatrix*viewMatrix*vec4(wp-f*s*.4,1.); }`;
const PUFF_FS = DEPTH_GLSL + /* glsl */`
precision highp sampler2D; uniform sampler3D uN; uniform sampler2D uDepth; uniform vec3 uSunDir,uSunColor,uSkyAmbient,uCamPos; uniform vec4 uFl; in vec2 q; in vec3 wp; in vec4 vP; in float vS; flat in int vK; in vec3 vT,vH;
void main(){ float r=length(q); if(r>1.) discard; float k=vP.x; vec3 c=vec3(q*.42+vP.z*7.3,vP.z*3.1+vP.w*.05); vec2 n=textureLod(uN,c*.8,0.).rg; vec2 m=textureLod(uN,c*2.3+.3,0.).rg; float b=1.-r; float d=clamp((b*1.25+(n.g-.55)*.85+(m.g-.5)*.4-k*k*.5)*1.9-.12,0.,1.); d*=d*(3.-2.*d); if(vK==0) d*=.35+.9*smoothstep(.3,.75,m.r); 
  float sz=viewZ(texelFetch(uDepth,ivec2(gl_FragCoord.xy),0).r),fz=1./gl_FragCoord.w; d*=clamp((sz-fz)/(vS*.7)+.1,0.,1.);
  float a=d*vP.y*smoothstep(0.,.06,k+.02)*(1.-smoothstep(.55,1.,k)); if(a<.004) discard; float hz=(m.g-.5)*.9+(n.g-.5)*.6; vec3 N=normalize(vec3(q+vec2(hz,-hz)*.5,sqrt(max(1.-r*r,0.))+.25)); vec3 vf=normalize(wp-uCamPos),rt=normalize(cross(vf,vec3(0,1,0))),up=cross(rt,vf); vec3 Nw=rt*N.x+up*N.y-vf*N.z;
  float mu=max(dot(vf,uSunDir),0.),wr=clamp(dot(Nw,uSunDir)*.6+.4,0.,1.); vec3 alb=vK==2?vec3(.13,.12,.115):vK==4?vec3(.17,.155,.145):vK==3||vK==6?vec3(.10,.085,.08):vec3(.88,.91,.93);
  vec3 L=uSunColor*.318*(wr+(vK<2?1.5*pow(mu,6.):0.))+uSkyAmbient*(.62+.38*Nw.y)*(.7+.5*n.g); vec3 fd=wp-uFl.xyz; L+=vec3(.7,.82,1.)*uFl.w*40./(1.+dot(fd,fd)/9e3); vec3 col=alb*L;
  if(vK==3||vK==6){ float T=clamp((1.-k*(vK==6?1.1:1.7))*1.25-(1.-n.g)*.75+b*.35,0.,1.3); vec3 e=vec3(1.,.36*T+.05,.07*T*T)*pow(T,3.)*(vK==6?60.:46.); col+=e; a=max(a,min(1.,a*1.2)); }
  o=vec4((col*vT+vH)*a,a); }`;
export class Puffs {
  constructor(noise, depth, flash) {
    this.ring = new Ring(3200, 4); const e = env.u; this.u = { uSunDir: e.uSunDir, uHorizonColor: e.uHorizonColor, uSunHaze: e.uSunHaze, uHazeDensity: e.uHazeDensity, uSunColor: e.uSunColor, uSkyAmbient: e.uSkyAmbient, uCamPos: e.uCamPos, uNear: e.uNear, uFar: e.uFar, uNow: V(0), uWindV: V(new THREE.Vector3()), uN: V(noise), uDepth: V(depth), uFl: V(flash) };
    this.mesh = new THREE.Mesh(this.ring.geo, raw('dw-disaster-puff', PUFF_VS, PUFF_FS, this.u, OVER)); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 8;
  }
  add(x, y, z, vx, vy, vz, size, grow, life, kind, alpha = 1, drag = .5, grav = 0, wind = .5) { const o = this.ring.next(), a = this.ring.a, now = this.u.uNow.value, K = typeof kind === 'number' ? kind : PUFF[kind] ?? 0; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = now; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = life; a[o + 8] = size; a[o + 9] = grow; a[o + 10] = alpha; a[o + 11] = K; a[o + 12] = drag; a[o + 13] = grav; a[o + 14] = R(); a[o + 15] = wind; this.ring.until = Math.max(this.ring.until, now + life); this.mesh.visible = true; }
  update(now) { this.u.uNow.value = now; if (!this.mesh.visible) return; this.u.uWindV.value.set(Math.cos(env.windDir) * env.wind, 0, Math.sin(env.windDir) * env.wind); this.ring.flush(now); if (!this.ring.max) this.mesh.visible = false; }
  clear() { this.ring.clear(); this.mesh.visible = false; }
}

// ------------------------------------------------------------------------------------------------ trails of things that fall burning, and their glow
const TRAIL_VS = AERIAL_GLSL + /* glsl */`
in vec3 position; in vec4 i0,i1,i2; uniform vec3 uCamPos; uniform float uNow; uniform vec2 uResolution; out vec2 q; out vec4 vA; out vec3 vT,vH; out float vR;
void main(){ // i0: start, birth  i1: velocity, end time  i2: radius, seed, fade seconds, brightness. position.x = 0 at the head .. 1 at the oldest smoke
  float tn=min(uNow,i1.w),sp=length(i1.xyz); if(uNow<i0.w||uNow>i1.w+i2.z){ gl_Position=vec4(2.,2.,2.,1.); return; } vec3 d=i1.xyz/sp; float len=min(tn-i0.w,i2.z),x=position.x*position.x; float ts=tn-x*len,age=uNow-ts; vec3 p=i0.xyz+i1.xyz*(ts-i0.w); float rad=i2.x*(1.3+3.2*pow(max(age,0.),.62)*(1.+i2.x*.15)); vec3 f=p-uCamPos; float D=length(f); rad=max(rad,D/uResolution.y*1.2);
  vec3 s=normalize(cross(d,f)); p+=s*position.y*rad; p-=d*(position.x<.01?-i2.x*1.6:0.); p.y+=age*.6; q=vec2(ts*sp/(i2.x*9.+4.)+i2.y*9.,position.y); vA=vec4(age,i2.z,i2.w,x); vR=i2.x; vec3 z0=applyAerial(vec3(0.),uCamPos,p); vH=z0; vT=applyAerial(vec3(1.),uCamPos,p)-z0; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`;
const TRAIL_FS = /* glsl */`uniform sampler3D uN; uniform vec3 uSunColor,uSkyAmbient; in vec2 q; in vec4 vA; in vec3 vT,vH; in float vR;
void main(){ float age=vA.x; vec2 n=textureLod(uN,vec3(q.x*.12,q.y*.35+q.x*.01,age*.06),0.).rg,m=textureLod(uN,vec3(q.x*.47,q.y*.8,age*.13+.3),0.).rg; float e=1.-abs(q.y)-(1.-n.g)*.65*min(age*1.6,1.)-(1.-m.g)*.3; float d=smoothstep(.0,.45,e)*exp(-age/(vA.y*.33))*smoothstep(vA.y,vA.y*.6,age);
  float T=exp(-age*(3.6/(.6+vR*.5)))*smoothstep(0.,.8,e+.25); vec3 fire=vec3(1.,.42*T+.10,.12*T*T+.01)*T*T*120.*vA.z; vec3 smoke=mix(vec3(.30,.27,.25),vec3(.62),min(age*.25,1.))*(uSunColor*.2+uSkyAmbient*(.5+.6*n.g)); float a=clamp(d*.92,0.,1.); o=vec4((smoke*vT+vH)*a+fire*vT*(.25+.75*d),a); }`;
const GLOW_VS = /* glsl */`in vec3 position; in vec4 i0,i1; uniform vec3 uCamPos; uniform vec2 uResolution; uniform float uHazeDensity; out vec2 q; out float vI;
void main(){ vec3 c=i0.xyz,f=c-uCamPos; float D=length(f),sp=length(i1.xyz); f/=D; vec3 d=i1.xyz/max(sp,.01),s=normalize(cross(d,f)),l=cross(f,s); float r=i0.w*3.2,mr=D/uResolution.y*3.; vI=i1.w*exp(-uHazeDensity*D*.8); if(r<mr){ vI*=max(r/mr,.25); r=mr; } float el=clamp(sp*.035/max(r,.1),0.,3.); vec2 p=vec2(position.x*2.-1.,position.y); q=p; vec3 w=c-l*0.+(s*p.y+l*(p.x*(1.+el)-el))*r; gl_Position=projectionMatrix*viewMatrix*vec4(w-f*i0.w*1.2,1.); }`;
const GLOW_FS = /* glsl */`in vec2 q; in float vI; void main(){ float r=length(q); if(r>1.) discard; float g=pow(1.-r,2.6); o=vec4(mix(vec3(1.,.28,.045),vec3(1.,.62,.28),g)*g*vI*26.,0.); }`;
export class Trails {
  constructor(noise) {
    const e = env.u; this.ring = new Ring(96, 3); this.now = V(0); this.u = { uSunDir: e.uSunDir, uHorizonColor: e.uHorizonColor, uSunHaze: e.uSunHaze, uHazeDensity: e.uHazeDensity, uSunColor: e.uSunColor, uSkyAmbient: e.uSkyAmbient, uCamPos: e.uCamPos, uResolution: e.uResolution, uNow: this.now, uN: V(noise) };
    const P = [], I = []; for (let i = 0; i <= 40; i++) { P.push(i / 40, -1, 0, i / 40, 1, 0); if (i < 40) I.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); } this.ring.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); this.ring.geo.setIndex(I);
    this.mesh = new THREE.Mesh(this.ring.geo, raw('dw-trail', TRAIL_VS, TRAIL_FS, this.u, OVER)); this.glow = new Ring(420, 2); this.gmesh = new THREE.Mesh(this.glow.geo, raw('dw-rockglow', GLOW_VS, GLOW_FS, this.u, ADD)); this.mesh.renderOrder = 6; this.gmesh.renderOrder = 9; for (const m of [this.mesh, this.gmesh]) { m.frustumCulled = false; m.visible = false; } this.map = new Map();
  }
  update(now, rocks) {
    this.now.value = now; const M = this.map, A = this.ring.a; let g = 0; const B = this.glow.a;
    for (const r of rocks) { if (r.kind === 'meteor' && !M.has(r.id)) { const o = this.ring.next(), fade = 3.5 + Math.min(16, r.r * 2.2); A.set([r.p[0], r.p[1], r.p[2], now, r.v[0], r.v[1], r.v[2], now + 60, r.r, R(), fade, 1], o); this.ring.until = now + 60 + fade; M.set(r.id, { o, seen: now, fade }); this.mesh.visible = true; } if (r.heat > 0) { B[g] = r.p[0]; B[g + 1] = r.p[1]; B[g + 2] = r.p[2]; B[g + 3] = r.r; B[g + 4] = r.v[0]; B[g + 5] = r.v[1]; B[g + 6] = r.v[2]; B[g + 7] = r.heat * (r.kind === 'meteor' ? 3 : .7); g += 8; } }
    if (M.size) { for (const r of rocks) { const m = M.get(r.id); if (m) m.seen = now; } let until = -1; for (const [id, m] of M) { if (m.seen < now && !m.done) { m.done = true; A[m.o + 7] = now; this.ring.d.push(m.o / this.ring.w); m.until = now + m.fade; } until = Math.max(until, m.done ? m.until : now + 60); if (m.done && now > m.until) M.delete(id); } this.ring.until = until; this.ring.d.sort((a, b) => a - b); }
    if (this.mesh.visible) { this.ring.flush(now); if (!this.ring.max) this.mesh.visible = false; } this.gmesh.visible = g > 0; if (g) { this.glow.geo.instanceCount = g / 8; this.glow.b.clearUpdateRanges(); this.glow.b.addUpdateRange(0, g); this.glow.b.needsUpdate = true; }
  }
  clear() { this.ring.clear(); this.map.clear(); this.mesh.visible = this.gmesh.visible = false; }
}

// ------------------------------------------------------------------------------------------------ things that fall or blow through the whole view
const FALL_VS = AERIAL_GLSL + /* glsl */`
in vec3 position; in vec4 i0; uniform vec3 uCamPos,uOff,uVel,uBox; uniform vec4 uK; uniform vec2 uResolution; out vec2 q; out float vA; out vec3 vT,vH; flat out int vK;
void main(){ // uK: size, amount 0..1, kind, streak seconds
  if(i0.w>uK.y){ gl_Position=vec4(2.,2.,2.,1.); return; } vK=int(uK.z+.5); vec3 p=mod(i0.xyz*uBox+uOff-uCamPos,uBox)-.5*uBox; float wob=i0.w*40.; if(vK==2||vK==3) p+=vec3(sin(uOff.y*.35+wob),0.,cos(uOff.y*.3+wob*1.7))*.5; vec3 c=p+uCamPos; float D=length(p); vec3 f=p/max(D,.01),d=normalize(uVel),s=normalize(cross(d,f)); float r=uK.x*(.5+fract(i0.w*97.3)),px=D/uResolution.y*(vK==1?.75:.9),a=1.; if(r<px){ a=clamp(r/px,.0,1.); a=max(a,.16); r=px; }
  float L=length(uVel)*uK.w*.5; q=vec2(position.x*2.-1.,position.y); vec3 l=normalize(cross(f,s)); wpos:{} vec3 w=c+s*q.y*r+l*sign(dot(l,d))*q.x*(r+L*length(cross(d,f)));
  vA=a*smoothstep(.5,2.5,D)*(1.-smoothstep(.38,.5,D/uBox.x))*r/(r+L*.35); q.x*=(r+L)/r; vec3 z0=applyAerial(vec3(0.),uCamPos,c); vH=z0; vT=applyAerial(vec3(1.),uCamPos,c)-z0; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`.replace('wpos:{}', '');
const FALL_FS = /* glsl */`uniform vec3 uSunColor,uSkyAmbient; uniform vec4 uFl; in vec2 q; in float vA; in vec3 vT,vH; flat in int vK; void main(){ float e=1.-abs(q.y); vec3 L=uSkyAmbient+uSunColor*.12+vec3(.6,.75,1.)*uFl.w*6.; float a=vA*(vK==0?smoothstep(0.,.35,e):e); vec3 c=(vK==3?vec3(.16,.15,.14):vK==1?vec3(1.05):vec3(.95,.98,1.)*(.75+.35*q.y))*L; a=min(a,1.); if(a<.004) discard; o=vec4((c*vT+vH)*a,a); }`;
export const FALL = { hail: 0, spin: 1, ice: 2, ash: 3 };
export class Fall { // one field of particles wrapped around the camera
  constructor(kind, n, flash) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]); const a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = R(); g.setAttribute('i0', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n; this.n = n; const e = env.u;
    this.u = { uSunDir: e.uSunDir, uHorizonColor: e.uHorizonColor, uSunHaze: e.uSunHaze, uHazeDensity: e.uHazeDensity, uSunColor: e.uSunColor, uSkyAmbient: e.uSkyAmbient, uCamPos: e.uCamPos, uResolution: e.uResolution, uOff: V(new THREE.Vector3()), uVel: V(new THREE.Vector3(0, -9, 0)), uBox: V(new THREE.Vector3(90, 60, 90)), uK: V(new THREE.Vector4(.02, 0, kind, .016)), uFl: V(flash) };
    this.mesh = new THREE.Mesh(g, raw('dw-fall', FALL_VS, FALL_FS, this.u, OVER)); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 21;
  }
  set(amount, size, vx, vy, vz, dt, streak = .016) { const v = amount > .002; this.mesh.visible = v; if (!v) return; const u = this.u, o = u.uOff.value, b = u.uBox.value; u.uK.value.set(size, amount, u.uK.value.z, streak); u.uVel.value.set(vx, vy, vz); o.x = (o.x + vx * dt) % (b.x * 64); o.y = (o.y + vy * dt) % (b.y * 64); o.z = (o.z + vz * dt) % (b.z * 64); this.mesh.geometry.instanceCount = Math.ceil(this.n); }
}

// ------------------------------------------------------------------------------------------------ aurora
export function auroraMesh(noise) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, 0, TAU, 0, Math.PI * .5), raw('dw-aurora', `in vec3 position; uniform vec3 uCamPos; out vec3 d; void main(){ d=position; vec4 p=projectionMatrix*viewMatrix*vec4(uCamPos+position*30000.,1.); gl_Position=p; }`,
    /* glsl */`uniform sampler3D uN; uniform float uT; uniform vec2 uS; uniform float uNight; in vec3 d; float j(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
    void main(){ vec3 v=normalize(d); if(v.y<.02){ o=vec4(0); return; } vec3 C=vec3(0); float jt=j(gl_FragCoord.xy); for(int i=0;i<28;i++){ float h=(float(i)+jt)/28.,H=90.+h*150.*(.5+uS.y); vec2 p=v.xz/v.y*H*.0011; vec2 w=textureLod(uN,vec3(p*.35,uT*.006),0.).rg-.5; float n=textureLod(uN,vec3(p*.55+w*.55+vec2(uT*.004,0.),uT*.01),0.).r; float r=exp(-pow((n-.5)*(26.-9.*uS.y),2.)); float ray=.45+.8*textureLod(uN,vec3(p*7.+w*3.,uT*.05),0.).r; vec3 c=mix(mix(vec3(.10,1.,.38),vec3(.12,.75,.9),smoothstep(.1,.45,h)),vec3(.85,.12,.62),smoothstep(.35,1.,h)); C+=c*r*ray*exp(-h*2.4)*smoothstep(0.,.06,h); } o=vec4(C*.05*uS.x*uNight*(.35+uS.y*1.5)*smoothstep(.02,.2,v.y),0.); }`,
    { uCamPos: env.u.uCamPos, uN: V(noise), uT: V(0), uS: V(new THREE.Vector2()), uNight: env.u.uNight }, { ...ADD, depthTest: true })); m.frustumCulled = false; m.visible = false; m.renderOrder = -20; return m;
}
