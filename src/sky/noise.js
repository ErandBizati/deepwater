// Procedural cloud textures. 3D volumes are baked on the GPU slice by slice, the weather map on the CPU
// (so its values can be rank-equalised: cloudCover then equals the covered fraction of the sky).
import * as THREE from 'three';
import { Pass } from '../post/fullscreen.js';

const NOISE3 = /* glsl */`
uniform float uZ; uniform int uSeed;
vec3 h3(ivec3 c,int per){ c=((c%per)+per)%per; uvec3 v=uvec3(c)+uvec3(uSeed); v=v*1664525u+1013904223u; v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y; return vec3(v&0xffffffu)/16777215.; }
float grad(vec3 p,int per){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.); float r[8];
  for(int k=0;k<8;k++){ ivec3 o=ivec3(k&1,(k>>1)&1,k>>2); r[k]=dot(h3(i+o,per)*2.-1.,f-vec3(o)); }
  return mix(mix(mix(r[0],r[1],u.x),mix(r[2],r[3],u.x),u.y),mix(mix(r[4],r[5],u.x),mix(r[6],r[7],u.x),u.y),u.z); }
float worley(vec3 p,int per){ ivec3 i=ivec3(floor(p)); vec3 f=fract(p); float d=9.;
  for(int k=0;k<27;k++){ ivec3 o=ivec3(k%3,(k/3)%3,k/9)-1; vec3 q=vec3(o)+h3(i+o,per)-f; d=min(d,dot(q,q)); }
  return 1.-min(1.,sqrt(d)); }
float rm(float v,float a,float b,float c,float d){return c+(v-a)/(b-a)*(d-c);}
`;

const BASE_FRAG = NOISE3 + /* glsl */`
void main(){ vec3 p=vec3(vUv,uZ);
  float g=0.,a=.5; int f=4; for(int k=0;k<4;k++){ g+=a*grad(p*float(f),f); a*=.55; f*=2; }
  g=clamp(g*1.15+.5,0.,1.);
  float w1=worley(p*4.,4),w2=worley(p*8.,8),w3=worley(p*16.,16),w4=worley(p*32.,32);
  float lo=w1*.6+w2*.28+w3*.12, hi=w2*.55+w3*.3+w4*.15;
  float pw=rm(g,0.,1.,lo,1.);
  float n=rm(pw,(hi-1.)*.8,1.,0.,1.);
  o=vec4(clamp((n-.69)/.225,0.,1.)); }`;

const DETAIL_FRAG = NOISE3 + /* glsl */`
void main(){ vec3 p=vec3(vUv,uZ);
  float n=worley(p*4.,4)*.56+worley(p*8.,8)*.29+worley(p*16.,16)*.15; o=vec4(smoothstep(.18,.78,n)); }`;

// Thin high cloud: R = combed cirrus streaks, G = altocumulus ripples.
const HIGH_FRAG = /* glsl */`
uniform float uZ; uniform int uSeed;
vec2 h2(ivec2 c,ivec2 per,int s){ c=((c%per)+per)%per; uvec3 v=uvec3(uvec2(c),uint(s+uSeed)); v=v*1664525u+1013904223u; v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z;v.y+=v.z*v.x; return vec2(v.xy&0xffffffu)/16777215.; }
float g2(vec2 p,ivec2 per,int s){ ivec2 i=ivec2(floor(p)); vec2 f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(dot(h2(i,per,s)*2.-1.,f),dot(h2(i+ivec2(1,0),per,s)*2.-1.,f-vec2(1,0)),u.x),mix(dot(h2(i+ivec2(0,1),per,s)*2.-1.,f-vec2(0,1)),dot(h2(i+ivec2(1,1),per,s)*2.-1.,f-vec2(1,1)),u.x),u.y)*1.15; }
float fb(vec2 p,ivec2 k,int s){ // k scales the axes separately and stays an integer, so the result tiles
  p*=vec2(k); float r=0.,a=.5; for(int o=0;o<4;o++){ r+=a*g2(p,k<<o,s+o); p*=2.; a*=.52; } return r; }
float w2(vec2 p,int per,int s){ ivec2 i=ivec2(floor(p)); vec2 f=fract(p); float d=9.; for(int k=0;k<9;k++){ ivec2 o=ivec2(k%3,k/3)-1; vec2 q=vec2(o)+h2(i+o,ivec2(per),s)-f; d=min(d,dot(q,q)); } return 1.-min(1.,sqrt(d)); }
void main(){ vec2 p=vUv; vec2 wp=vec2(fb(p,ivec2(3),1),fb(p,ivec2(3),11));
  vec2 q=p+wp*.10; float mask=smoothstep(-.12,.35,fb(p,ivec2(3),21));
  float st=fb(q,ivec2(5,25),31)*.5+fb(q,ivec2(8,36),41)*.5,ci=mask*smoothstep(-.10,.42,st);
  vec2 r=p+wp.yx*.045; float w=w2(r*56.,56,51)*.62+w2(r*112.,112,52)*.38;
  float am=smoothstep(.0,.30,fb(p,ivec2(4),61)),ac=am*smoothstep(.34,.74,w+(am-.6)*.28);
  o=vec4(ci,ac,0.,1.); }`;

function bake3D(renderer, size, frag, seed) {
  const rt = new THREE.WebGL3DRenderTarget(size, size, size, { depthBuffer: false, format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.RepeatWrapping;
  const pass = new Pass('dw-noise3d', frag, { uZ: { value: 0 }, uSeed: { value: seed } });
  for (let z = 0; z < size; z++) { pass.uniforms.uZ.value = (z + 0.5) / size; pass.render(renderer, rt, z); }
  pass.dispose();
  return rt;
}

export function bakeCloudTextures(renderer) {
  const prev = renderer.getRenderTarget();
  const base = bake3D(renderer, 128, BASE_FRAG, 11), detail = bake3D(renderer, 64, DETAIL_FRAG, 77);
  const high = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
  high.texture.wrapS = high.texture.wrapT = THREE.RepeatWrapping; high.texture.anisotropy = 4;
  const p = new Pass('dw-high-cloud', HIGH_FRAG, { uZ: { value: 0 }, uSeed: { value: 5 } }); p.render(renderer, high); p.dispose();
  renderer.setRenderTarget(prev);
  return { base, detail, high };
}

/** Tiling weather map. R = rank-equalised presence (0..1 uniform), G = tower height potential. */
export function buildWeather(N = 384, seed = 3) {
  const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + seed, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  const vn = (x, y, per, s) => {
    const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const m = v => ((v % per) + per) % per, a = m(xi), b = m(xi + 1), c = m(yi), d = m(yi + 1);
    return (hash(a, c, s) * (1 - fx) + hash(b, c, s) * fx) * (1 - fy) + (hash(a, d, s) * (1 - fx) + hash(b, d, s) * fx) * fy;
  };
  const fb = (u, v, per, oct, s) => { let r = 0, a = 0.5, n = 0; for (let k = 0; k < oct; k++) { r += a * vn(u * per, v * per, per, s + k); n += a; a *= 0.5; per *= 2; } return r / n; };
  const wor = (u, v, per, s) => {
    const x = u * per, y = v * per, xi = Math.floor(x), yi = Math.floor(y); let d = 9;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const a = (((xi + i) % per) + per) % per, b = (((yi + j) % per) + per) % per, dx = xi + i + hash(a, b, s) - x, dy = yi + j + hash(a, b, s + 50) - y; d = Math.min(d, dx * dx + dy * dy); }
    return 1 - Math.min(1, Math.sqrt(d));
  };
  const f = new Float32Array(N * N), g = new Float32Array(N * N); let lo = 1e9, hi = -1e9;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u0 = i / N, v0 = j / N, u = u0 + (fb(u0, v0, 9, 2, 20) - 0.5) * 0.05, v = v0 + (fb(u0, v0, 9, 2, 30) - 0.5) * 0.05;
    const val = 0.50 * fb(u, v, 5, 3, 1) + 0.34 * wor(u, v, 9, 8) + 0.16 * wor(u, v, 23, 9);
    f[j * N + i] = val; g[j * N + i] = fb(u0, v0, 7, 2, 40); lo = Math.min(lo, val); hi = Math.max(hi, val);
  }
  const B = 4096, hist = new Float64Array(B + 1), k = (B - 1) / (hi - lo);
  for (let i = 0; i < f.length; i++) hist[1 + ((f[i] - lo) * k | 0)]++;
  for (let i = 1; i <= B; i++) hist[i] += hist[i - 1];
  const data = new Uint16Array(N * N * 4), H = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < f.length; i++) {
    const x = (f[i] - lo) * k, b = x | 0, r = (hist[b] + (hist[b + 1] - hist[b]) * (x - b)) / f.length;
    f[i] = r; data[i * 4] = H(r); data[i * 4 + 1] = H(Math.min(1, Math.max(0, (g[i] - 0.25) * 2))); data[i * 4 + 3] = H(1);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return { texture: t, presence: f, size: N };
}
