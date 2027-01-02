// Flame pictures made at start-up by a small gas simulation on the graphics card: 48 frames that loop, two fires side by side.
// Texture 1024 x 1152, 8 x 6 tiles of 128 x 192. r, g: a broad pool fire, b, a: a narrow one. r/b = heat 0..1, g/a = soot. Row 0 of a tile is the foot.
import * as THREE from 'three';
export const FRAMES = 48, COLS = 8, ROWS = 6; const W = 256, H = 192, FADE = 14, SUB = 3;
const VS = 'void main(){ gl_Position=vec4(position.xy,0.,1.); }';
const HEAD = `precision highp float; uniform sampler2D uV,uQ,uP; uniform float uT; out vec4 o; const vec2 SZ=vec2(${W}.,${H}.);
vec4 V(vec2 p){ return textureLod(uV,p/SZ,0.); } vec4 Q(vec2 p){ return textureLod(uQ,p/SZ,0.); } float P(ivec2 p){ return texelFetch(uP,clamp(p,ivec2(0),ivec2(${W - 1},${H - 1})),0).x; } // open to the air at both sides and at the top
float side(ivec2 p){ int x=p.x&127; return x==0||x==127?0.:1.; }
float h(vec2 p){ vec3 a=fract(vec3(p.xyx)*.1031); a+=dot(a,a.yzx+33.33); return fract((a.x+a.y)*a.z); } float n(vec2 p){ vec2 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float wall(vec2 p){ float x=mod(p.x,128.); return smoothstep(0.,5.,min(x,128.-x)); }`;
// back-traced twice: the second look corrects the first (less smearing than a single step)
const ADV = `vec2 back(vec2 p){ vec2 v=V(p).xy; v=V(p-.5*v).xy; return p-v; }`;
const F = {
  vel: `${ADV} void main(){ vec2 p=gl_FragCoord.xy; vec2 v=V(back(p)).xy; vec2 q=Q(p).xy; float s=step(128.,p.x);
    float cl=V(p-vec2(1,0)).z,cr=V(p+vec2(1,0)).z,cd=V(p-vec2(0,1)).z,cu=V(p+vec2(0,1)).z,c=V(p).z; vec2 g=vec2(abs(cr)-abs(cl),abs(cu)-abs(cd)); g/=length(g)+1e-3; v+=vec2(g.y,-g.x)*c*.09;
    v.y+=(q.x*.19+q.y*.012+.004)*(1.-smoothstep(150.,190.,p.y)); vec2 w=vec2(n(p*.055+vec2(uT*.021,-uT*.05))-.5,n(p*.05+vec2(-uT*.03,-uT*.045)+31.)-.5)+.6*vec2(n(p*.14+vec2(uT*.05,-uT*.11)+7.)-.5,n(p*.13-vec2(uT*.04,uT*.12)+77.)-.5); v+=w*(.10+.34*q.x);
    v*=vec2(.955,.992); { float x=mod(p.x,128.)-64.,hw=mix(30.,13.,s); v.y=p.y<3.?mix(max(v.y,0.),1.5+1.2*n(vec2(p.x*.08,uT*.05)),smoothstep(hw,hw*.5,abs(x))):v.y; if(p.y<3.) v.x*=.6; } o=vec4(clamp(v,-9.,9.),0.,1.); }`,
  curl: `void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec2 c=gl_FragCoord.xy; vec2 v=texelFetch(uV,p,0).xy; float z=.5*(V(c+vec2(1,0)).y-V(c-vec2(1,0)).y-V(c+vec2(0,1)).x+V(c-vec2(0,1)).x); float d=.5*(V(c+vec2(1,0)).x-V(c-vec2(1,0)).x+V(c+vec2(0,1)).y-(p.y>0?V(c-vec2(0,1)).y:0.)); o=vec4(v,z,d-.012*Q(c).x*smoothstep(26.,2.,c.y)); }`, // hot gas swells near the foot
  jac: `void main(){ ivec2 p=ivec2(gl_FragCoord.xy); o=vec4((P(p+ivec2(1,0))+P(p-ivec2(1,0))+(p.y>=${H - 1}?0.:P(p+ivec2(0,1)))+P(p-ivec2(0,1))-texelFetch(uV,p,0).w)*.25*side(p),0.,0.,1.); }`,
  grad: `void main(){ ivec2 p=ivec2(gl_FragCoord.xy); vec4 v=texelFetch(uV,p,0); v.xy-=.5*vec2(P(p+ivec2(1,0))-P(p-ivec2(1,0)),P(p+ivec2(0,1))-P(p-ivec2(0,1))); o=v; }`,
  // what burns is used up at a steady rate: that gives tongues with a crisp tip that tear off
  gas: `${ADV} void main(){ vec2 p=gl_FragCoord.xy,b=back(p); vec4 q=Q(b),e=.25*(Q(b+vec2(.7,0))+Q(b-vec2(.7,0))+Q(b+vec2(0,.7))+Q(b-vec2(0,.7))); q=max(q+(q-e)*.22,0.); float s=step(128.,p.x),x=mod(p.x,128.)-64.;
    float f=q.x-mix(.0098,.0108,s)*(1.+.5*n(p*.09+uT*.02)); float so=q.y*.988+.012*smoothstep(.45,.05,q.x)*step(.002,q.x);
    float hw=mix(34.,15.,s),m=smoothstep(hw,hw*.55,abs(x+7.*(n(vec2(uT*.018,s*9.))-.5)*2.))*smoothstep(9.,2.,p.y); float k=smoothstep(.30,.62,n(vec2(p.x*.085+s*40.,uT*.030))*.65+n(vec2(p.x*.21,uT*.07)+9.)*.35);
    f=max(f,m*mix(k,1.,.35*s)); o=vec4(clamp(f,0.,1.),clamp(so,0.,1.),0.,1.)*vec4(vec2(wall(p)),1.,1.); }`,
  put: `uniform vec4 uTile; uniform float uA; void main(){ vec2 q=(gl_FragCoord.xy-uTile.xy); if(any(lessThan(q,vec2(0.)))||q.x>=128.||q.y>=${H}.) discard; vec4 a=Q(q),b=Q(q+vec2(128.,0.)); float e=smoothstep(${H}.,${H - 26}.,q.y)*smoothstep(0.,6.,min(q.x,128.-q.x)); o=vec4(a.xy,b.xy)*e; o*=uA; }`,
};
/** Returns the texture at once; its frames appear over the next moments. await done before showing it. */
export function flameBook(renderer) {
  if (!renderer?.getRenderTarget) { const t = new THREE.Texture(); return { texture: t, done: Promise.resolve(), target: null }; } // node tests have no graphics card
  const f = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false }, mk = () => new THREE.WebGLRenderTarget(W, H, f);
  const v = [mk(), mk()], q = [mk(), mk()], p = [mk(), mk()], book = new THREE.WebGLRenderTarget(128 * COLS, H * ROWS, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const cam = new THREE.Camera(), sc = new THREE.Scene(), geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), u = { uV: { value: null }, uQ: { value: null }, uP: { value: null }, uT: { value: 0 }, uTile: { value: new THREE.Vector4() }, uA: { value: 1 } };
  const M = {}; for (const k in F) M[k] = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: HEAD + F[k], uniforms: u, depthTest: false, depthWrite: false, blending: THREE.NoBlending }); // sum of weights: the first pass of a tile replaces, the second adds
  Object.assign(M.put, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }); const mesh = new THREE.Mesh(geo, M.vel); mesh.frustumCulled = false; sc.add(mesh);
  const run = (m, to) => { mesh.material = M[m]; renderer.setRenderTarget(to); renderer.render(sc, cam); };
  const step = t => { u.uT.value = t; u.uV.value = v[0].texture; u.uQ.value = q[0].texture; run('vel', v[1]); v.reverse(); u.uV.value = v[0].texture; run('curl', v[1]); v.reverse(); u.uV.value = v[0].texture; for (let i = 0; i < 18; i++) { u.uP.value = p[0].texture; run('jac', p[1]); p.reverse(); } u.uP.value = p[0].texture; run('grad', v[1]); v.reverse(); u.uV.value = v[0].texture; run('gas', q[1]); q.reverse(); };
  const done = (async () => {
    const guard = fn => { const back = renderer.getRenderTarget(), ac = renderer.autoClear; renderer.autoClear = false; try { fn(); } finally { renderer.setRenderTarget(back); renderer.autoClear = ac; } }, c = new THREE.Color(); let t = 0;
    guard(() => { renderer.getClearColor(c); const a = renderer.getClearAlpha(); renderer.setClearColor(0, 0); for (const r of [...v, ...q, ...p, book]) { renderer.setRenderTarget(r); renderer.clear(true, false, false); } renderer.setClearColor(c, a); });
    for (let i = -40; i < FRAMES + FADE; i++) { guard(() => { for (let s = 0; s < SUB; s++) step(++t); if (i < 0) return; const j = i % FRAMES, late = i >= FRAMES, w = late ? 1 - (j + .5) / FADE : i < FADE ? (i + .5) / FADE : 1; book.texture.generateMipmaps = i === FRAMES + FADE - 1; u.uQ.value = q[0].texture; u.uA.value = w; u.uTile.value.set(j % COLS * 128, (j / COLS | 0) * H, 0, 0); run('put', book); }); if (i % 6 === 0) await new Promise(r => setTimeout(r)); }
    guard(() => { book.texture.generateMipmaps = true; u.uA.value = 0; run('put', book); }); for (const r of [...v, ...q, ...p]) r.dispose(); geo.dispose(); for (const k in M) M[k].dispose();
  })();
  return { texture: book.texture, done, target: book };
}
