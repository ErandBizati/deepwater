// Ray tracing trial: the four nearest hull pieces as small colour + distance volumes, traced by the sea surface where the screen-space reflection finds nothing.
import * as THREE from 'three';
export const NX = 320, NY = 80, NZ = 96, SLOTS = 4, REACH = 16; // cells per piece; distances are kept up to REACH cells

export const RAYS_GLSL = /* glsl */`
uniform sampler3D uVol; uniform mat4 uRayM[${SLOTS}]; uniform vec4 uRayB[${SLOTS}]; /* cell size m, on */ uniform vec4 uRayO; /* reflections, water shadows, sun scale, ambient scale */
vec4 volAt(vec3 p, int i){ p=clamp(p,vec3(.5/${NX}.,.5/${NY}.,.5/${NZ}.),vec3(1.-.5/${NX}.,1.-.5/${NY}.,1.-.5/${NZ}.)); return textureLod(uVol,vec3(p.xy,(p.z+float(i))/${SLOTS}.),0.); }
bool volBox(int i, vec3 o, vec3 d, out vec3 a, out vec3 b, out float t0, out float t1){ a=(uRayM[i]*vec4(o,1.)).xyz; b=(uRayM[i]*vec4(d,0.)).xyz; vec3 q=1./(b+vec3(lessThan(abs(b),vec3(1e-7)))*1e-7), x=-a*q, y=(1.-a)*q, l=min(x,y), h=max(x,y); t0=max(max(l.x,l.y),max(l.z,0.)); t1=min(h.x,min(h.y,h.z)); return t1>t0; }
// how much sun gets past the ships: 1 all, 0 none; soft by how closely the ray passes
float volSun(vec3 o, vec3 d, int only, float start, float soft){ float s=1.; for(int i=0;i<${SLOTS};i++){ if(uRayB[i].y<.5||(only>=0&&i!=only)) continue; vec3 a,b; float t0,t1; if(!volBox(i,o,d,a,b,t0,t1)) continue; float c=uRayB[i].x, t=max(t0,start);
    for(int j=0;j<36;j++){ if(t>t1) break; float e=volAt(a+b*t,i).a*${REACH}.*c-.5*c; s=min(s,(e+.12*c)/(.37*c+.012*t+soft)); if(s<.02) return 0.; t+=max(e,.45*c); } } return clamp(s,0.,1.); }
bool volTrace(vec3 o, vec3 d, vec3 sunC, vec3 amb, vec3 sunDir, out vec3 col, out float dist){
  float best=1e9; int k=-1; vec3 hp=vec3(0.);
  for(int i=0;i<${SLOTS};i++){ if(uRayB[i].y<.5) continue; vec3 a,b; float t0,t1; if(!volBox(i,o,d,a,b,t0,t1)) continue; float c=uRayB[i].x, t=t0+.01;
    for(int j=0;j<56;j++){ if(t>min(t1,best)) break; vec3 p=a+b*t; float e=volAt(p,i).a*${REACH}.*c-.5*c; if(e<.04*c){ best=t; k=i; hp=p; break; } t+=max(e,.12*c); } }
  dist=best; col=vec3(0.); if(k<0) return false;
  vec3 h=vec3(1./${NX}.,1./${NY}.,1./${NZ}.); const vec2 q=vec2(1.,-1.); vec3 g=q.xyy*volAt(hp+q.xyy*h,k).a+q.yyx*volAt(hp+q.yyx*h,k).a+q.yxy*volAt(hp+q.yxy*h,k).a+q.xxx*volAt(hp+q.xxx*h,k).a;
  vec3 n=normalize(transpose(mat3(uRayM[k]))*(g/h)+1e-7); if(dot(n,d)>0.) n=-n;
  vec3 al=volAt(hp,k).rgb; al*=al; float nl=max(dot(n,sunDir),0.); if(nl>0.&&sunDir.y>0.) nl*=volSun(o+d*best+n*uRayB[k].x*1.2,sunDir,k,uRayB[k].x*.6,0.);
  col=al*(sunC*nl*uRayO.z+(uEnvI.y>.5?textureLod(uEnvCube,vec3(uEnvI.x*n.x,max(n.y,-.15),n.z),uEnvI.z).rgb*1.5:amb)*(.75+.25*n.y)*uRayO.w); return true; }
`;

const _m = new THREE.Matrix4(), _s = new THREE.Matrix4();
export class Rays {
  constructor(renderer) {
    this.r = renderer; this.slots = []; this.sent = new Set(); this.job = null; this.up = null; this.id = 0; this.t = 0;
    this.rt = new THREE.WebGL3DRenderTarget(NX, NY, NZ * SLOTS, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false }); renderer.initRenderTarget(this.rt);
    this.u = { uVol: { value: this.rt.texture }, uRayM: { value: Array.from({ length: SLOTS }, () => new THREE.Matrix4()) }, uRayB: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4()) }, uRayO: { value: new THREE.Vector4(1, 1, 1 / Math.PI, 1) } };
    for (let i = 0; i < SLOTS; i++) this.slots.push({ i, e: null, body: 0, ver: -1, on: false, h: 1, o: [0, 0, 0] });
    this.w = new Worker(new URL('./raysWorker.js', import.meta.url), { type: 'module' }); this.w.postMessage({ D: { NX, NY, NZ, REACH } }); this.w.onerror = e => { console.warn('rays: ' + e.message); this.job = null; };
    this.w.onmessage = e => { const j = this.job; this.job = null; if (j && j.s.e === j.e && j.s.body === j.body) this.up = { ...e.data, s: j.s, e: j.e, body: j.body, z: 0, ver: j.ver }; };
  }
  /** Every frame: which pieces are near, where they are, and at most one rebuild or upload slice. */
  update(vessels, cam) {
    const L = []; for (const e of vessels) { if (!e.view?.g?.position || e.view.g.ice || e.kind === 'iceberg') continue; let most = 0; for (const b of e.vessel.bodies) if (b.alive) most = Math.max(most, b.mass); for (const b of e.vessel.bodies) if (b.alive && b.mass > most * 0.04) { const p = b.pos, r = e.bp ? e.bp.nx * e.bp.cell * .5 : 0; const d = Math.hypot(p[0] - cam.x, p[2] - cam.z) - (b.index ? 0 : r); if (d < 1500) L.push({ e, b, d }); } }
    L.sort((a, b) => a.d - b.d); L.length = Math.min(L.length, SLOTS);
    for (const s of this.slots) if (s.e && !L.some(q => q.e === s.e && q.b.index === s.body)) { s.e = null; s.on = false; s.ver = -1; }
    for (const q of L) if (!this.slots.some(s => s.e === q.e && s.body === q.b.index)) { const s = this.slots.find(s => !s.e); s.e = q.e; s.body = q.b.index; s.ver = -1; s.on = false; }
    for (const s of this.slots) { const v = this.u.uRayB.value[s.i]; v.set(s.h, s.on && s.e ? 1 : 0, 0, 0); if (!s.on || !s.e) continue; _s.makeScale(1 / (NX * s.h), 1 / (NY * s.h), 1 / (NZ * s.h)).multiply(_m.makeTranslation(-s.o[0], -s.o[1], -s.o[2])); this.u.uRayM.value[s.i].copy(_s).multiply(_m.fromArray(s.e.vessel.bodies[s.body].matrix).invert()); }
    if (this.up) this._slice(); else if (!this.job && ++this.t > 12) for (const q of L) { const s = this.slots.find(s => s.e === q.e && s.body === q.b.index); if (s.ver !== q.e.vessel.version) { this._post(s); this.t = 0; break; } }
  }
  _post(s) {
    const e = s.e, V = e.vessel, bp = V.bp, g = e.view.g, kind = bp.kind + (bp.seed || ''); if (!this.sent.has(kind)) { this.sent.add(kind); this.w.postMessage({ kind, model: { position: g.position, color: g.color, info: g.info, index: g.index, parts: g.chunks ? g.chunks.filter(c => !c.inner && c.count).map(c => [c.start, c.count]) : [[0, g.exterior]], paint: g.def.paint || [-99], boot: g.def.boot || [0, 0, 0] } }); }
    const hurt = V.bodies.length > 1 || V.killedTotal > 0 || V.version > 3; this.job = { s, e, body: s.body, ver: V.version };
    this.w.postMessage({ id: ++this.id, kind, body: s.body, V: hurt ? { mat: bp.mat, I: V.integrity, W: V.owner, n: [bp.nx, bp.ny, bp.nz], c: bp.cell, o: bp.origin, split: V.bodies.length > 1 } : null });
  }
  _slice() {
    const U = this.up; if (U.s.e !== U.e || U.s.body !== U.body) { this.up = null; return; } // the slot went to another ship meanwhile
    const r = this.r, gl = r.getContext(), n = 12, tex = r.properties.get(this.rt.texture).__webglTexture; r.state.activeTexture(gl.TEXTURE0); r.state.bindTexture(gl.TEXTURE_3D, tex);
    const P = (k, v) => r.state.pixelStorei(gl[k], v); P('UNPACK_FLIP_Y_WEBGL', false); P('UNPACK_PREMULTIPLY_ALPHA_WEBGL', false); P('UNPACK_ALIGNMENT', 4); P('UNPACK_ROW_LENGTH', 0); P('UNPACK_IMAGE_HEIGHT', 0); P('UNPACK_SKIP_PIXELS', 0); P('UNPACK_SKIP_ROWS', 0); P('UNPACK_SKIP_IMAGES', 0); // only through three, which remembers what is set: it sets its own values before each of its uploads
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, U.s.i * NZ + U.z, NX, NY, n, gl.RGBA, gl.UNSIGNED_BYTE, U.data, U.z * NX * NY * 4);  r.state.unbindTexture?.();
    if ((U.z += n) >= NZ) { U.s.ver = U.ver; U.s.h = U.h; U.s.o = U.o; U.s.on = true; this.up = null; }
  }
  dispose() { this.w.terminate(); this.rt.dispose(); }
}
