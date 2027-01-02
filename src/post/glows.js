// Moving lights of large things: fires, beams, glowing craft. They light every solid surface through post/light.js, without a real three.js light, so no shader is ever built again. How to use: LIGHT.md.
import * as THREE from 'three';
const N = 12, V4 = () => Array.from({ length: N }, () => new THREE.Vector4());
export class Glows {
  constructor() { this.list = new Set(); this.u = { uDl: { value: V4() }, uDc: { value: V4() }, uDd: { value: V4() }, uDn: { value: 0 } }; this.t = 0; this.id = 0; this.top = []; }
  /** o: { pos: [x, y, z], color: [r, g, b] (linear, brightest 1), power, radius, size = 1, flicker = 0, dir, angle, beam = 0 } -> the same object, live: change any field at any time. o.remove() ends it. */
  add(o) { o.pos ||= [0, 0, 0]; o.color ||= [1, 1, 1]; o.power ??= 0; o.size ??= 1; o.flicker ??= 0; o.beam ??= 0; o._id = ++this.id; o._w = 0; o.remove = () => { this.list.delete(o); }; this.list.add(o); return o; }
  clear() { this.list.clear(); this.u.uDn.value = 0; }
  update(C, dt) {
    this.t += dt; const L = this.top, u = this.u; L.length = 0;
    for (const o of this.list) {
      if (!(o.power > 0) || !Number.isFinite(o.pos[0] + o.pos[1] + o.pos[2])) { o._w = 0; continue; }
      const R = o._R = Math.min(600, o.radius || Math.sqrt(o.power / .05)), d = Math.hypot(o.pos[0] - C.x, o.pos[1] - C.y, o.pos[2] - C.z); o._s = d > R + 3000 ? 0 : o.power * R / Math.max(d, R); if (o._s > 0) L.push(o); else o._w = 0;
    }
    if (L.length > 1) L.sort((a, b) => b._s - a._s); const k = Math.min(1, dt * 6); let n = 0;
    for (let i = 0; i < L.length; i++) { const o = L[i]; o._w += ((i < N - 2 ? 1 : 0) - o._w) * (dt > 0 ? k : 1); if (o._w < .004 || n >= N) continue; // the last places are for lights that fade out
      const p = this.t * 6.2832 + o._id * 2.4, f = 1 + o.flicker * (.22 * Math.sin(p * 1.31) + .16 * Math.sin(p * 2.17 + 1.3) + .12 * Math.sin(p * 4.3 + .7) - .1), q = Math.min(o.power, 4e5) * o._w * Math.max(f, .1); o._q = q / o.power;
      u.uDl.value[n].set(o.pos[0] - C.x, o.pos[1] - C.y, o.pos[2] - C.z, o._R); u.uDc.value[n].set(o.color[0] * q, o.color[1] * q, o.color[2] * q, Math.max(.05, o.size * o.size));
      if (o.dir) { const l = Math.hypot(o.dir[0], o.dir[1], o.dir[2]) || 1; u.uDd.value[n].set(o.dir[0] / l, o.dir[1] / l, o.dir[2] / l, Math.cos(o.angle ?? .4)); } else u.uDd.value[n].set(0, 0, 0, -2); n++; }
    u.uDn.value = n;
  }
}
export const GLOWS_GLSL = /* glsl */`
uniform vec4 uDl[${N}],uDc[${N}],uDd[${N}]; uniform int uDn;
vec3 glowsOn(vec3 col,float tag,vec3 r,float z){ Surf s=surf(tag); if(!s.ok&&s.alb<=0.) return col; const vec3 Y=vec3(.2126,.7152,.0722);
  vec3 P=r*z,v=normalize(r),N; if(s.ok) N=surfN(tag); else { N=-v; } float y=dot(col,Y); vec3 alb=min(s.alb*mix(vec3(1.),hueOf(col,y),.85),vec3(.92)),dif=vec3(0.),sp=vec3(0.); float ro=max(s.rough,.12),a2=ro*ro*ro*ro;
  for(int i=0;i<${N};i++){ if(i>=uDn) break; vec3 D=uDl[i].xyz-P; float d2=dot(D,D),x=d2/(uDl[i].w*uDl[i].w); if(x>=1.) continue; vec3 L=D/sqrt(d2+1e-4); float sz=uDc[i].w,wrap=min(.4,3.*sz/(3.*sz+d2)),nl=clamp((dot(N,L)+wrap)/(1.+wrap),0.,1.); if(nl<=0.) continue;
    float at=(1.-x)*(1.-x)/(d2+sz); if(uDd[i].w>-1.5) at*=smoothstep(uDd[i].w,mix(uDd[i].w,1.,.35),dot(-L,uDd[i].xyz)); vec3 E=uDc[i].rgb*at; E/=1.+max(E.r,max(E.g,E.b))/90.; dif+=E*nl;
    if(s.ok){ vec3 H=normalize(L-v); float nh=max(dot(N,H),0.),q0=nh*nh*(a2-1.)+1.; sp+=E*nl*min(a2/(3.1416*q0*q0)*.25/max(nl*max(-dot(N,v),.12),.08),12.); } }
  return col+(alb*.3183*dif+s.spec*sp)*(1.-smoothstep(2500.,3500.,z)); }
`;
