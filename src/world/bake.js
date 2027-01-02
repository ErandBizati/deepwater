// Start-up GPU bakes: height field, normals, tiling detail textures, looping caustics.
import * as THREE from 'three';
import { RES, CELL, SIZE, ORIGIN_X, ORIGIN_Z, OLD, DEEP, OLD_GLSL, NEW_GLSL, LINE } from './layout.js';
import { ROADS, BLOCKS, PADS, coast } from './plan.js';
let rndTex; const rnd = () => { if (!rndTex) { const d = new Float32Array(65536); let s = 20261; for (let i = 0; i < 65536; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; d[i] = ((s >>> 8) ^ (s >>> 21)) % 65521 / 65521; } rndTex = new THREE.DataTexture(d, 256, 256, THREE.RedFormat, THREE.FloatType); rndTex.needsUpdate = true; } return rndTex; };
const VS = 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
function pass(renderer, target, layer, uniforms, frag, keep) {
  const m = keep?.m || new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  const mesh = new THREE.Mesh(quad, m); mesh.frustumCulled = false;
  const old = renderer.getRenderTarget(); renderer.setRenderTarget(target, layer); renderer.render(mesh, cam); renderer.setRenderTarget(old);
  if (keep) keep.m = m; else m.dispose();
}
const quad = new THREE.PlaneGeometry(2, 2), cam = new THREE.Camera();
const state = (r, fn) => { const a = r.autoClear, s = r.shadowMap.enabled, x = r.xr.enabled; r.autoClear = false; r.shadowMap.enabled = false; try { return fn(); } finally { r.autoClear = a; r.shadowMap.enabled = s; } };

/** Where the city stands, drawn once into an 8-bit map: r = built-up (roads, blocks, a soft margin), g = lawn, b = paved, a = no plants of ours */
function bakePlan(renderer) {
  const P = [], L = [], V = [], strip = (a, b, half, v) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, w = half + 12, ux = dx / l, uz = dz / l, A = [a[0] - ux * w, a[1] - uz * w], B = [b[0] + ux * w, b[1] + uz * w], q = [[A, -1, -w], [A, 1, -w], [B, -1, l + w], [B, 1, l + w]]; for (const i of [0, 1, 2, 1, 3, 2]) { const [p, s, al] = q[i]; P.push(p[0] - uz * w * s, p[1] + ux * w * s); L.push(w * s, al, l, half); V.push(...v); } };
  const fill = (poly, v) => { const pts = poly.map(p => new THREE.Vector2(p[0], p[1])); for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) for (const i of t) { P.push(poly[i][0], poly[i][1]); L.push(0, 0, 0, 1e4); V.push(...v); } };
  for (const e of ROADS.edges) if (e.kind !== 'bridge') for (let k = 1; k < e.pts.length; k++) strip(e.pts[k - 1], e.pts[k], e.width / 2 + 1.5, [1, 0, 0, 1]);
  for (const b of BLOCKS) { const park = b.district === 'park', yard = b.district === 'keys', lawn = b.surface === 'lawn' ? 1 : 0, paved = b.surface === 'paved' ? 1 : b.surface === 'gravel' ? .5 : 0; fill(b.poly, [park ? 0 : 1, lawn, paved, park || yard ? 0 : 1]); if (!park) for (let i = 0; i < b.poly.length; i++) strip(b.poly[i], b.poly[(i + 1) % b.poly.length], 1, [1, 0, 0, 0]); }
  for (const p of PADS) if (p.id === 'airfield' || p.id === 'airstrip') { const c = Math.cos(p.yaw), q = Math.sin(p.yaw), at = (u, v) => [p.x + c * u - q * v, p.z + q * u + c * v]; fill([at(-p.hx, -p.hz), at(p.hx, -p.hz), at(p.hx, p.hz), at(-p.hx, p.hz)], [1, 1, 0, 1]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 2)); g.setAttribute('aL', new THREE.Float32BufferAttribute(L, 4)); g.setAttribute('aV', new THREE.Float32BufferAttribute(V, 4)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: `attribute vec4 aL,aV; varying vec4 l,v; void main(){ l=aL; v=aV; vec2 q=(position.xy-vec2(${ORIGIN_X}.,${ORIGIN_Z}.))/${SIZE}.*2.-1.; gl_Position=vec4(q,0.,1.); }`,
    fragmentShader: 'varying vec4 l,v; void main(){ float d=length(vec2(l.x,max(max(-l.y,l.y-l.z),0.)))-l.w; gl_FragColor=v*vec4(1.-smoothstep(0.,10.,d),step(d,0.),step(d,0.),step(d,1.)); }' });
  const rt = new THREE.WebGLRenderTarget(RES, RES, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }), mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  state(renderer, () => { const old = renderer.getRenderTarget(), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(); renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear(true, false, false); renderer.render(mesh, cam); renderer.setClearColor(cc, ca); renderer.setRenderTarget(old); }); g.dispose(); m.dispose(); return rt;
}
/** Links without blocking. The bound target is part of what three.js builds: with the screen bound it would build a second, useless set. */
const compileFor = (r, g, target) => { const old = r.getRenderTarget(); r.setRenderTarget(target); const job = r.compileAsync(g, cam); r.setRenderTarget(old); return job; };
/** Fills height, mask (rock, vegetation, seagrass, coral) and cover (lawn, paved, soot, dug soil; half resolution). Tiles without land or shelf are skipped: they are flat deep floor.
 *  Returns the first map's own values where the new keys reach into it (for its plants) and the no-plant map. */
export async function bakeHeight(renderer, height, mask, cover) {
  const tt = bakeHeight.t = {}, lap = (n, t) => { tt[n] = Math.round((tt[n] || 0) + performance.now() - t); }; let t0 = performance.now(); const T = 512, nT = RES / T, line = new Float32Array(LINE.cols * LINE.rows * 4); LINE.coast.forEach((p, i) => line.set(p, i * 4)); LINE.hook.forEach((p, i) => line.set(p, (256 + i) * 4)); LINE.islets.forEach((p, i) => { line.set(p.slice(0, 4), (512 + i * 2) * 4); line[(513 + i * 2) * 4] = p[4]; }); LINE.canals.forEach((c, i) => line.set([c.X0, c.Z0, c.X1, c.Z1], (640 + i) * 4)); const lt = new THREE.DataTexture(line, LINE.cols, LINE.rows, THREE.RGBAFormat, THREE.FloatType); lt.needsUpdate = true;
  const plan = bakePlan(renderer); lap('plan', t0); t0 = performance.now(); const uOff = { value: new THREE.Vector2() }, u = { uRnd: { value: rnd() }, uOct: { value: 5 }, uLine: { value: lt }, uRaster: { value: plan.texture }, uNC: { value: LINE.coast.length }, uNH: { value: LINE.hook.length }, uNI: { value: LINE.islets.length }, uNF: { value: LINE.canals.length }, uOld: { value: null }, uOff };
  const main = fn => `varying vec2 vUv; uniform vec2 uOff;\n void main(){vec2 p=vec2(${ORIGIN_X}.,${ORIGIN_Z}.)+(gl_FragCoord.xy+uOff)*${CELL}.; gl_FragColor=${fn}(p);}`, mat = (g, fn) => new THREE.ShaderMaterial({ vertexShader: VS, uniforms: u, depthTest: false, depthWrite: false, blending: THREE.NoBlending, fragmentShader: g + main(fn) }), m0 = mat(OLD_GLSL, 'world0'), m = mat(NEW_GLSL, 'world');
  { const g = new THREE.Group(); g.add(new THREE.Mesh(quad, m0), new THREE.Mesh(quad, m)); const f = new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType, depthBuffer: false }); await compileFor(renderer, g, f); f.dispose(); } lap('compile', t0); t0 = performance.now(); tt.tiles = 0;
  const mk = () => new THREE.WebGLRenderTarget(T, T, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }), r0 = mk(), r1 = mk(); u.uOld.value = r0.texture;
  const put = (buf, w, h, i0, j0, H, M, R) => { for (let j = 0; j < h; j++) for (let i = 0, k = j * w * 4, o = (j0 + j) * R + i0; i < w; i++, k += 4, o++) { H[o] = buf[k]; const s = buf[k + 3], q = o * 4; M[q] = buf[k + 1] * 255; M[q + 1] = buf[k + 2] * 255; M[q + 2] = s > 0 ? s * 255 : 0; M[q + 3] = s < 0 ? Math.min(255, -s * 255) : 0; } };
  height.fill(DEEP); const jobs = [], free = []; const grab = (i0, j0, old, fresh, done) => { uOff.value.set(i0, j0); tt.tiles++; const buf = free.pop() || new Float32Array(T * T * 4); state(renderer, () => { if (old) pass(renderer, r0, 0, null, null, { m: m0 }); else { const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(), t = renderer.getRenderTarget(); renderer.setRenderTarget(r0); renderer.setClearColor(0, 0); renderer.getContext().clearBufferfv(renderer.getContext().COLOR, 0, [DEEP, 0, 0, 0]); renderer.setRenderTarget(t); renderer.setClearColor(cc, ca); } if (fresh) pass(renderer, r1, 0, null, null, { m }); }); jobs.push(renderer.readRenderTargetPixelsAsync(fresh ? r1 : r0, 0, 0, T, T, buf).then(() => { done(buf); free.push(buf); })); };
  for (let b = 0; b < nT; b++) for (let a = 0; a < nT; a++) { const x = ORIGIN_X + (a + .5) * T * CELL, z = ORIGIN_Z + (b + .5) * T * CELL, half = T * CELL / 2, old = x + half > OLD.x0 && x - half < OLD.x1 && z + half > OLD.z0 && z - half < OLD.z1; let near = false; for (let j = 0; j <= 4 && !near; j++) for (let i = 0; i <= 4 && !near; i++) near = coast(x + (i / 2 - 1) * half, z + (j / 2 - 1) * half) > -640 - half * .36; if (!near && !old) continue;
    grab(a * T, b * T, old, near, buf => put(buf, T, T, a * T, b * T, height, mask, RES)); if (jobs.length >= 12) await Promise.all(jobs.splice(0)); }
  const Q = OLD.patch, pi = Math.round((Q.x0 - ORIGIN_X) / CELL), pj = Math.round((Q.z0 - ORIGIN_Z) / CELL), pw = Math.round((Q.x1 - Q.x0) / CELL), ph = Math.round((Q.z1 - Q.z0) / CELL), patch = { i0: pi, j0: pj, w: T * 2, h: T * 2, pw, ph, height: new Float32Array(T * T * 4), mask: new Uint8Array(T * T * 16) };
  for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) grab(pi + a * T, pj + b * T, true, false, buf => put(buf, T, T, a * T, b * T, patch.height, patch.mask, T * 2)); await Promise.all(jobs);
  lap('tiles_ms', t0); t0 = performance.now();
  // cover: half resolution copy of the plan
  const C = RES / 2, half = new THREE.WebGLRenderTarget(C, C, { depthBuffer: false }), keep = new Uint8Array(C * C); state(renderer, () => pass(renderer, half, 0, { t: { value: plan.texture } }, 'varying vec2 vUv; uniform sampler2D t; void main(){ vec4 c=texture2D(t,vUv); gl_FragColor=vec4(c.g,c.b,0.,c.a); }')); await renderer.readRenderTargetPixelsAsync(half, 0, 0, C, C, cover); for (let i = 0, o = 3; i < keep.length; i++, o += 4) { keep[i] = cover[o]; cover[o] = 0; }
  lap('cover', t0); half.dispose(); r0.dispose(); r1.dispose(); m0.dispose(); plan.dispose(); lt.dispose(); m.dispose(); return { patch, keep };
}
/** Slope and hollow map. bakeNormals(renderer, heights) makes it, keep.redo(x0, y0, x1, y1) refreshes the texels around an edit. */
export function bakeNormals(renderer, heightTexture) {
  const rt = new THREE.WebGLRenderTarget(RES, RES, { depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4 });
  const m = new THREE.ShaderMaterial({ vertexShader: VS, uniforms: { h: { value: heightTexture } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, fragmentShader: `varying vec2 vUv; uniform sampler2D h;
      float H(vec2 o){return textureLod(h,vUv+o/${RES}.,0.).r;}
      void main(){ float c=H(vec2(0)); vec2 g=vec2(H(vec2(1,0))-H(vec2(-1,0)),H(vec2(0,1))-H(vec2(0,-1)))/${CELL * 2}.; vec3 n=normalize(vec3(-g.x,1.,-g.y));
        float ao=0.; for(int i=0;i<16;i++){float a=float(i)*2.4;float r=1.5+float(i)*.7; float hh=H(vec2(cos(a),sin(a))*r); ao+=clamp((hh-c)/(r*${CELL}.)*1.6,0.,1.);} 
        gl_FragColor=vec4(n.x*.5+.5,n.z*.5+.5,1.-ao/16.,clamp((c+12.)/24.,0.,1.)); }` });
  const draw = () => state(renderer, () => pass(renderer, rt, 0, null, null, { m })); draw();
  rt.redo = (x0, y0, x1, y1) => { const p = 14; x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); rt.scissor.set(x0, y0, Math.min(RES, x1 + p) - x0, Math.min(RES, y1 + p) - y0); rt.scissorTest = true; draw(); rt.scissorTest = false; rt.scissor.set(0, 0, RES, RES); };
  rt.addEventListener('dispose', () => m.dispose()); return rt;
}
const PN = /* glsl */`
uniform highp sampler2D uRnd; uniform int uOct; float h2(vec2 p){ivec2 i=ivec2(p);return texelFetch(uRnd,ivec2(i.x+i.y/256*37,i.y+i.x/256*91)&255,0).r;}
float pn(vec2 p,vec2 per){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(h2(mod(i,per)),h2(mod(i+vec2(1,0),per)),f.x),mix(h2(mod(i+vec2(0,1),per)),h2(mod(i+vec2(1,1),per)),f.x),f.y);}
float pf(vec2 u,float k){float a=.5,s=0.;for(int i=0;i<uOct;i++){s+=a*pn(u*k+float(i)*3.,vec2(k));k*=2.;a*=.5;}return s;}
vec3 pw(vec2 u,float k,float j){vec2 p=u*k,i=floor(p),f=fract(p);float a=9.,b=9.,id=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y);vec2 c=mod(i+g,k);vec2 o=vec2(h2(c+17.),h2(c+59.))*j+(1.-j)*.5;float d=length(g+o-f);if(d<a){b=a;a=d;id=h2(c+5.);}else if(d<b)b=d;}return vec3(a,b,id);}
`;
export const DET = { RIPPLE: 0, GRAIN: 1, GRASS: 2, ROCK: 3, LITTER: 4, WOOD: 5, SEA: 6, CORAL: 7, LAWN: 8, CONCRETE: 9, TRUNK: 10 };
// photo surfaces (CC0, see assets/world/CREDITS.txt): colour + normal/height, packed into the same four channels as the generated layers. A missing file leaves a flat layer.
const PHOTO = [['grass001', .30], ['concrete034', .72], ['bark012', .47]], photo = async n => { const t = new THREE.Texture(await createImageBitmap(await (await fetch(new URL(`../../assets/world/${n}.webp`, import.meta.url))).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' })); t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; };
// one small program per layer (compiled in parallel by the driver), then a shared height -> normal pass
const LAYERS = [
  `float w=pf(u,3.)*2.6+pf(u+.3,7.)*.7; float s=sin(P*(11.*u.x+3.*u.y+w)); float r=pow(.5+.5*s,1.5)*smoothstep(.25,.6,pf(u+.6,4.)); return vec2(.55*r+.35*pf(u,9.),pf(u+.1,16.));`,
  `vec3 w=pw(u,46.,1.);float sh=step(.86,w.z)*smoothstep(.34,.1,w.x);vec3 w2=pw(u+.37,17.,1.);float s2=step(.93,w2.z)*smoothstep(.3,.1,w2.x);return vec2(pf(u,40.)*.5+sh*.5+s2*.8+pf(u,5.)*.6,mix(pf(u,64.),w.z,sh)+s2*.3);`,
  `vec2 w=vec2(pf(u,5.),pf(u+.5,5.))*.10;float a=0.;vec2 q=u+w;a=max(a,pn(q*vec2(120.,14.),vec2(120.,14.)));a=max(a,pn(q.yx*vec2(110.,12.)+3.,vec2(110.,12.))*.95);a=mix(a,pn(q*vec2(90.,64.),vec2(90.,64.)),.3);return vec2(a*.8+.5*pf(u,8.),a*.6+.4*pf(u+.2,6.));`,
  `vec2 q=u+vec2(pf(u,4.),pf(u+.4,4.))*.09;float a=0.,m=.5,k=4.;for(int i=0;i<uOct+1;i++){a+=m*(1.-abs(2.*pn(q*k+float(i)*7.,vec2(k))-1.));k*=2.;m*=.52;}vec3 w=pw(q,26.,1.);float pit=smoothstep(.30*w.z+.08,.02,w.x)*step(.5,w.z)*smoothstep(.35,.6,pf(u+.2,5.));float hf=pf(u+.7,24.);return vec2(a*1.25-pit*.45+hf*.35-.12,.2+.9*pf(u,12.)-pit*.25);`,
  `vec2 q=u+vec2(pf(u,9.),pf(u+.4,9.))*.05;vec3 w=pw(q*vec2(1.),30.,1.);vec3 w2=pw(q+.21,21.,1.);float lf=smoothstep(.55,.2,w.x)*w.z;float l2=smoothstep(.5,.2,w2.x)*w2.z;float v=max(lf,l2);return vec2(v+.4*pf(u,8.),lf>l2?w.z:w2.z*.8);`,
  `float g=pn(u*vec2(7.,150.)+vec2(0.,pf(u,6.)*5.),vec2(7.,150.));float g2=pn(u*vec2(3.,40.),vec2(3.,40.));float c=smoothstep(.78,.95,pn(u*vec2(5.,64.)+9.,vec2(5.,64.)));return vec2(g*.4+g2*.4-c*.9,g*.5+g2*.5-c*.4);`,
  `float w=pf(u,2.)*2.9+pf(u+.3,5.)*1.1;float s=abs(sin(3.14159*(12.*u.x+2.*u.y+2.*w)));float r=1.-pow(s,.75);float am=smoothstep(.22,.55,pf(u+.7,3.));return vec2(r*(.35+.65*am)+.22*pf(u,24.),pf(u+.1,10.));`,
  `vec3 w=pw(u,34.,.8);vec3 w2=pw(u+.4,7.,1.);return vec2(smoothstep(.0,.55,w.x)*.5+(1.-w2.x)*.7,w2.z*.5+.5*pf(u,6.));`,
];
export async function bakeDetail(renderer, res) {
  const pics = Promise.all(PHOTO.map(([n]) => Promise.all([photo(n + '_c'), photo(n + '_n')]).catch(e => { console.warn('world surface missing: ' + n, e.message); return null; })));
  const rt = new THREE.WebGLArrayRenderTarget(res, res, 11, { depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false, anisotropy: 4 });
  const tmp = new THREE.WebGLRenderTarget(res, res, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const mats = LAYERS.map(c => new THREE.ShaderMaterial({ vertexShader: VS, uniforms: { uRnd: { value: rnd() }, uOct: { value: 5 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, fragmentShader: `varying vec2 vUv; ${PN} vec2 HA(vec2 u){ float P=6.2831853; ${c} } void main(){ gl_FragColor=vec4(HA(vUv),0.,1.); }` }));
  const grp = new THREE.Group(); for (const m of mats) grp.add(new THREE.Mesh(quad, m)); await compileFor(renderer, grp, tmp); const shots = await pics;
  state(renderer, () => { const keep = {}, u = { h: { value: tmp.texture }, k: { value: 0 } }, K = [.030, .012, .012, .034, .018, .010, .036, .030];
    for (let l = 0; l < 8; l++) { pass(renderer, tmp, 0, null, null, { m: mats[l] }); u.k.value = K[l]; // rg = normal xz, b = height, a = albedo variation
      pass(renderer, rt, l, u, `uniform highp sampler2D h; uniform float k; float H(ivec2 o){return texelFetch(h,(ivec2(gl_FragCoord.xy)+o)&${res - 1},0).r;} void main(){ vec2 g=vec2(H(ivec2(1,0))-H(ivec2(-1,0)),H(ivec2(0,1))-H(ivec2(0,-1)))*${res / 2}.*k; vec3 n=normalize(vec3(-g,1.)); vec2 c=texelFetch(h,ivec2(gl_FragCoord.xy),0).rg; gl_FragColor=vec4(n.xy*.5+.5,clamp(c,0.,1.)); }`, keep); }
    keep.m.dispose(); const k2 = {}, v = { c: { value: null }, n: { value: null }, mean: { value: 1 }, on: { value: 1 } }; for (let l = 0; l < 3; l++) { const p = shots[l]; v.on.value = p ? 1 : 0; if (p) { v.c.value = p[0]; v.n.value = p[1]; } v.mean.value = PHOTO[l][1]; rt.texture.generateMipmaps = l === 2; pass(renderer, rt, 8 + l, v, 'varying vec2 vUv; uniform sampler2D c,n; uniform float mean,on; void main(){ vec3 q=texture2D(n,vUv).rgb; float L=dot(texture2D(c,vUv).rgb,vec3(.35,.55,.10))/mean*.5; gl_FragColor=mix(vec4(.5),vec4(q,clamp(L,0.,1.)),on); }', k2); } k2.m.dispose(); for (const p of shots) if (p) for (const t of p) { t.dispose(); t.image.close?.(); } });
  for (const m of mats) m.dispose(); tmp.dispose(); return rt;
}
// Real caustics: a wave field refracts a light grid; brightness = area ratio; loops seamlessly in space and time.
export const CAUSTIC_FRAMES = 40, CAUSTIC_LOOP = 4.4;
export function bakeCaustics(renderer) {
  return state(renderer, () => {
    const N = 40, R = 256, rt = new THREE.WebGLArrayRenderTarget(R, R, N, { depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false, anisotropy: 4 });
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, waves = [];
    for (let i = 0; i < 22; i++) { const a = rnd() * 6.283, k = 1.5 + 7 * Math.pow(rnd(), 1.3), x = Math.round(Math.cos(a) * k), y = Math.round(Math.sin(a) * k), m = Math.hypot(x, y) || 1;
      waves.push(new THREE.Vector4(x || 1, y, Math.max(1, Math.round(Math.sqrt(9.81 * m * 6.283 / 7) * CAUSTIC_LOOP / 6.283)), 0.0105 / Math.pow(m, 1.25))); }
    const g = new THREE.PlaneGeometry(2, 2, 320, 320), u = { T: { value: 0 }, W: { value: waves } };
    const m = new THREE.ShaderMaterial({ uniforms: u, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
      vertexShader: `uniform vec4 W[22]; uniform float T; varying vec2 a,b; void main(){ vec2 p=position.xy+.5; vec2 g=vec2(0.); for(int i=0;i<22;i++){ g+=W[i].xy*W[i].w*cos(6.2831853*(dot(W[i].xy,p)-W[i].z*T)+float(i)*1.7);} a=p; b=p+g*.62; gl_Position=vec4(b*2.-1.,0.,1.);} `,
      fragmentShader: `varying vec2 a,b; void main(){ vec2 ax=dFdx(a),ay=dFdy(a),bx=dFdx(b),by=dFdy(b); float r=abs(ax.x*ay.y-ax.y*ay.x)/max(abs(bx.x*by.y-bx.y*by.x),1e-9); gl_FragColor=vec4(min(r,9.),0.,0.,1.);} ` });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; const old = renderer.getRenderTarget(), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(); renderer.setClearColor(0, 0);
    for (let i = 0; i < N; i++) { u.T.value = i / N; rt.texture.generateMipmaps = i === N - 1; renderer.setRenderTarget(rt, i); renderer.clear(true, false, false); renderer.render(mesh, cam); }
    renderer.setRenderTarget(old); renderer.setClearColor(cc, ca); g.dispose(); m.dispose(); return rt;
  });
}
export const HEIGHT_VS = /* glsl */`uniform highp sampler2D uHeightT; float groundH(vec2 p){return textureLod(uHeightT,(p-vec2(${ORIGIN_X}.,${ORIGIN_Z}.))/${SIZE}.,0.).r;}
vec2 groundUV(vec2 p){return (p-vec2(${ORIGIN_X}.,${ORIGIN_Z}.))/${SIZE}.;}`;
