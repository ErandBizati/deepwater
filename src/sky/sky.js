// Sky dome, light model, environment cube and weather state. See DESIGN.md module B.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { AERIAL_GLSL, NOISE_GLSL } from '../core/glsl.js';
import { Pass, makeRT, TRIANGLE } from '../post/fullscreen.js';
import { Atmosphere, SKYVIEW_FRAG, SKYVIEW_GLSL, SKYVIEW_W, SKYVIEW_H } from './atmosphere.js';
import { bakeCloudTextures, buildWeather } from './noise.js';
import { Clouds, cameraRays, WEATHER_M, BASE_M, DETAIL_M } from './clouds.js';
export { CLOUD_SHADOW_GLSL } from './clouds.js';

const SUN_TOA = 23.5;          // sun irradiance above the air, game units: about 20 at sea level at 15:12
const SKY_GAIN = 1.45;         // sky light relative to the physical sun/sky ratio
const LAT = 25 * Math.PI / 180, DECL = 11 * Math.PI / 180;
const CUBE = 256;

const DOME_FRAG = AERIAL_GLSL + NOISE_GLSL + SKYVIEW_GLSL + /* glsl */`
in vec3 vRay;
uniform vec3 uCam,uMoonDir,uSunDisc,uMoonDisc,uHighSun,uAmbTop,uSea; uniform float uNight,uStarRot,uIsCube,uPixAng; uniform sampler2D uHigh; uniform vec4 uHighAmt,uAsh; uniform vec2 uHighOff; 
float hg(float c,float g){return .0795775*(1.-g*g)/pow(1.+g*g-2.*g*c,1.5);}
vec3 stars(vec3 d){
  float s=sin(uStarRot),c=cos(uStarRot); vec3 ax=vec3(0.,.4226,-.9063); d=d*c+cross(ax,d)*s+ax*dot(ax,d)*(1.-c);
  vec3 a=abs(d); vec2 f; float id; if(a.x>a.y&&a.x>a.z){f=d.yz/a.x;id=d.x>0.?1.:2.;}else if(a.y>a.z){f=d.xz/a.y;id=d.y>0.?3.:4.;}else{f=d.xy/a.z;id=d.z>0.?5.:6.;}
  vec3 r=vec3(0); float w=max(uPixAng*.85,.0006);
  for(int k=0;k<2;k++){ float n=k==0?46.:110.; vec2 q=f*n,i=floor(q); vec2 h=hash22(i+id*71.3+float(k)*19.7); vec2 o=.15+.7*h; float b=hash12(i*1.7+id*31.1+float(k)*7.);
    float m=k==0?pow(b,90.)*1.7:pow(b,34.)*.16; vec2 e=(q-i-o)/n; float g=exp(-dot(e,e)/(w*w)); float t=fract(b*57.3);
    r+=m*g*mix(vec3(1.,.72,.5),vec3(.65,.8,1.),t); }
  float band=dot(d,normalize(vec3(.45,.35,.82))); float mw=exp(-band*band*22.)*(.35+.9*fbm3(d*5.+3.))*(.4+fbm3(d*17.));
  return r+vec3(.011,.012,.016)*mw;
}
void main(){
  vec3 d=normalize(vRay); float h=max(uCam.y,0.); vec3 col;
  float hz=uHazeDensity*exp(-h/900.); vec3 up=vec3(d.x,max(d.y,0.),d.z); float od;
  if(d.y>=0.||h>2000.){
    col=skyView(normalize(up)); float cs=dot(d,uSunTrue);
    if(uNight>.001){ col+=stars(d)*uNight*smoothstep(0.,.15,d.y);
      float cm=dot(d,uMoonDir); if(cm>.9995){ vec3 r=normalize(cross(vec3(0,1,0),uMoonDir)),u=cross(uMoonDir,r); vec2 m=vec2(dot(d,r),dot(d,u))/.0125; float rr=dot(m,m);
        if(rr<1.){ vec3 nn=vec3(m,sqrt(1.-rr)); float maria=smoothstep(.35,.62,fbm(m*1.9+4.2)); float crat=fbm(m*7.+1.); col=mix(col,uMoonDisc*(.45+.75*(1.-.55*maria)*(.75+.5*crat))*clamp(dot(nn,normalize(vec3(.35,.2,.9))),0.,1.),uNight*smoothstep(1.,.93,rr)); } } }
    float y=max(d.y,.004),t=2.*7600./(y+sqrt(y*y+4.*7600.*(1.-y*y)/12740000.));
    if(h<7000.&&uHighAmt.x+uHighAmt.y>0.){
      vec2 q=(uCam.xz+d.xz*t-uHighOff)/34000.; float lod=log2(max(1.,t*uPixAng/sqrt(max(d.y,.05))*1024./34000.));
      vec2 c=vec2(textureLod(uHigh,q,lod).r,textureLod(uHigh,q*1.37+.21,lod).g); float a=c.x*uHighAmt.x+c.y*uHighAmt.y*(1.-.5*c.x);
      a*=smoothstep(.0,.10,d.y); if(uAsh.w>0.) a*=mix(1.,smoothstep(.82,1.12,length(uCam.xz+d.xz*t-uAsh.xy)/max(uAsh.z,1.)),min(uAsh.w*6.,1.)); float ph=hg(cs,.72)*.75+hg(cs,.0)*1.1;
      a=1.-exp(-a*1.6); col=mix(col,uHighSun*ph*1.7+uAmbTop*.75+col*.25,a*.9);
      if(uAsh.w>0.){ float n=textureLod(uHigh,q*3.1+.4,lod+1.6).g*.6+textureLod(uHigh,q*.9+.13,lod+.6).g*.5; float v=uAsh.w*clamp(.97+.12*(n-.35)+.05*(1.-d.y),0.,1.); col=mix(col,dot(col,vec3(.3,.55,.15))*vec3(.96,.75,.55)*(.95-.45*uAsh.w)*(.70+.95*n),v); }
      if(cs>.8){ float an=acos(min(cs,1.)); vec3 g=uSunDisc*(1.9e-3*exp(-an*17.)+1.6e-2*exp(-an*75.)); if(uIsCube<.5) g+=uSunDisc*smoothstep(.0118,.0098,an); col+=g*(1.-a*.8)*smoothstep(-.02,.02,d.y); }
    }
    od=hz*900./sqrt(d.y*d.y*step(0.,d.y)+9e-5);
  } else {
    float t=min(h/max(-d.y,1e-5),95000.); float f=.02+.98*pow(1.-clamp(-d.y,0.,1.),5.);
    col=mix(uSea,skyView(vec3(d.x,max(-d.y,.02),d.z)),f); od=uIsCube>.5?uHazeDensity*900./sqrt(d.y*d.y+9e-5):uHazeDensity*t*(1.-exp(-h/900.))/max(h/900.,1e-4);
  }
  float mu=max(dot(d,uSunDir),0.),ph=pow(mu,8.)*.6+pow(mu,64.)*.8; vec3 T=exp(-od*vec3(.85,1.,1.25));
  col=col*T+(uHorizonColor+uSunHaze*ph)*(1.-T);
  o=vec4(min(col,vec3(6000.)),1.);
}`;
const DOME_VERT = /* glsl */`precision highp float; in vec3 position; out vec3 vRay; uniform vec3 uRayF,uRayX,uRayY;
void main(){ vRay=uRayF+position.x*uRayX+position.y*uRayY; gl_Position=vec4(position.xy,1.,1.); }`;

// GL cube face bases: direction = F + s X + t Y for face pixel (s,t) in -1..1. texture(uEnvCube, worldDir) needs no flips.
const FACES = [
  [[1, 0, 0], [0, 0, -1], [0, -1, 0]], [[-1, 0, 0], [0, 0, 1], [0, -1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, -1]], [[0, 0, 1], [1, 0, 0], [0, -1, 0]], [[0, 0, -1], [-1, 0, 0], [0, -1, 0]],
].map(f => f.map(v => new THREE.Vector3(...v)));

const sstep = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const lerp = (a, b, t) => a + (b - a) * t;

export class Sky {
  constructor(renderer) {
    this.renderer = renderer;
    const u = env.u;
    this.atm = new Atmosphere(); this.weather = buildWeather(); this.tex = bakeCloudTextures(renderer);
    this.sunDir = new THREE.Vector3(); this.moonDir = new THREE.Vector3();
    this.clouds = new Clouds(renderer, this.tex, this.weather, u);
    this.shadowUniforms = this.clouds.shadowUniforms;
    this.flash = 0;                 // lightning brightness 0..1 this frame
    this.onLightning = null;        // ({x,z,distance,strength}) => {} for thunder
    this.cloudsVisible = true;
    this.bolt = { value: new THREE.Vector4(0, 0, 0, 1) };   // azimuth, seed, brightness, width; drawn by the pipeline in front of the clouds
    this.weatherOffset = new THREE.Vector2(800, 13200);

    this.viewRT = makeRT(SKYVIEW_W, SKYVIEW_H, { count: 2 });
    for (const t of this.viewRT.textures) t.wrapS = THREE.RepeatWrapping;
    this.skyU = { uSunTrue: { value: this.sunDir }, uMoonDir: { value: this.moonDir }, uSunE: { value: new THREE.Vector3() }, uMoonE: { value: new THREE.Vector3() } };
    this.viewPass = new Pass('dw-skyview', SKYVIEW_FRAG, { ...this.skyU, uTrans: { value: this.atm.transTex }, uMs: { value: this.atm.msTex }, uGain: { value: SKY_GAIN } }, { mrt: 2 });

    this.domeU = {
      uSkyA: { value: this.viewRT.textures[0] }, uSkyB: { value: this.viewRT.textures[1] }, ...this.skyU,
      uSunDisc: { value: new THREE.Vector3() }, uAsh: { value: new THREE.Vector4() }, uMoonDisc: { value: new THREE.Vector3() }, uHighSun: { value: new THREE.Vector3() }, uAmbTop: this.clouds.light.uAmbTop, uSea: { value: new THREE.Vector3() },
      uStarRot: { value: 0 }, uHigh: { value: this.tex.high.texture }, uHighAmt: { value: new THREE.Vector4(0.6, 0.6, 0, 0) }, uHighOff: { value: new THREE.Vector2() },
    };
    const rays = () => ({ uCam: { value: new THREE.Vector3() }, uRayF: { value: new THREE.Vector3() }, uRayX: { value: new THREE.Vector3() }, uRayY: { value: new THREE.Vector3() }, uPixAng: { value: 0.001 }, uIsCube: { value: 0 } });
    const mk = r => new THREE.RawShaderMaterial({ name: 'dw-dome', glslVersion: THREE.GLSL3, vertexShader: DOME_VERT, fragmentShader: 'precision highp float;precision highp int;layout(location=0) out highp vec4 o;\n' + DOME_FRAG, uniforms: { ...u, ...this.domeU, ...r }, depthWrite: false, toneMapped: false });
    this._viewRays = rays();
    /** Add to pipeline.scene. Draws at the far plane for whatever camera renders it. */
    this.dome = new THREE.Mesh(TRIANGLE, mk(this._viewRays));
    this.dome.name = 'sky-dome'; this.dome.frustumCulled = false; this.dome.renderOrder = 1e6; this.dome.matrixAutoUpdate = false;
    this.dome.raycast = () => {};
    const sz = new THREE.Vector2();
    this.dome.onBeforeRender = (r, s, cam) => {
      const v = this._viewRays, t = r.getRenderTarget(), hgt = t ? t.height : r.getDrawingBufferSize(sz).y; cameraRays(cam, v); v.uPixAng.value = 2 * v.uRayY.value.length() / hgt; this.dome.material.uniformsNeedUpdate = true;
    };
    this._cubeRays = rays(); this._cubeRays.uIsCube.value = 1; this._cubeRays.uPixAng.value = 2 / CUBE;
    this.cubeDome = new THREE.Mesh(TRIANGLE, mk(this._cubeRays)); this.cubeDome.frustumCulled = false; this.cubeDome.material.depthTest = false;
    this.cubeScene = new THREE.Scene(); this.cubeScene.add(this.cubeDome);

    this.cubeRT = new THREE.WebGLCubeRenderTarget(CUBE, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.faceRT = makeRT(CUBE, CUBE, { count: 2 });
    this.faceBlend = new Pass('dw-cube-clouds', 'uniform sampler2D uC; vec4 T(vec2 p){ vec4 c=textureLod(uC,p,0.); return vec4(min(max(c.rgb,vec3(0.)),vec3(6e4)),min(max(c.a,0.),1.)); } /* one broken pixel here turns all land white through the mirror maps */ void main(){ vec2 e=1.25/vec2(textureSize(uC,0)); vec4 s=T(vUv)*4.; for(int i=0;i<4;i++){ float a=float((i&1)*2-1),b=float((i>>1)*2-1); s+=T(vUv+e*vec2(a,b))+2.*T(vUv+e*(i<2?vec2(a,0.):vec2(0.,a))); } o=s*.0625; }', { uC: { value: this.faceRT.textures[0] } }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    this.pmrem = new THREE.PMREMGenerator(renderer); this.pmremRT = null; this.environment = null;
    u.uEnvCube.value = this.cubeRT.texture;

    this._key = ''; this._face = 0; this._dirty = 6; this._faceTimer = 0; this._pmremAge = 0; this._shadowTick = 0; this._first = true; this._cubeCam = new THREE.Vector3();
    this.hazeScale = 1;   // thicker air on top of the weather (disasters: murk, ash, freezing fog)
    this._bolt = { t: 9, dur: 0.5, next: 3, x: 0, z: 0, near: 0, seed: 0, k: 1, r: 3800, cy: 0, I: 0, hide: false }; this._rng = 12345;
    this._baseAmb = new THREE.Color(); this._sun = new THREE.Color(); this._baseHor = new THREE.Color(); this._baseHaze = new THREE.Color(); this._key3 = this.clouds.keyDir.value;
    this.shocks = []; this.blast = { I: 0, x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, radius: 1, key: 0, dip: 0, at: undefined, cr: 0, cg: 0, cb: 0 }; this.faceExtra = null; // faceExtra(target, F, X, Y, cam): one more layer in the environment cube
    this._white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); this._white.needsUpdate = true;
    this.stats = {};
  }
  /** Links every sky shader without blocking the page. Optional; call before the first frame. */
  async compileAsync() {
    const c = this.clouds, r = this.renderer, prev = r.getRenderTarget(); this.pmrem.compileCubemapShader();
    const jobs = [this.viewPass.compile(r, this.viewRT), c.trace.compile(r, c.low), c.resolve.compile(r, c.hist[0]), c.hide.compile(r, c.hideRT), c.shadowPass.compile(r, c.shadowRT), this.faceBlend.compile(r, this.cubeRT)];
    r.setRenderTarget(this.cubeRT); jobs.push(r.compileAsync(this.cubeScene, new THREE.Camera()));
    r.setRenderTarget(prev); await Promise.all(jobs);
  }
  _rand() { this._rng = (Math.imul(this._rng, 1664525) + 1013904223) >>> 0; return this._rng / 4294967296; }

  /** Everything that depends on time and weather only. */
  _light() {
    const h = (env.timeOfDay - 12) * Math.PI / 12, cd = Math.cos(DECL), sd = Math.sin(DECL), cl = Math.cos(LAT), sl = Math.sin(LAT);
    const s = this.sunDir.set(Math.sin(h) * cd, sl * sd + cl * cd * Math.cos(h), sl * cd * Math.cos(h) - cl * sd).normalize(); // the sun sets toward +x
    const my = -s.y + 0.45, m = this.moonDir.set(-s.x + 0.3, my < .25 ? my : .25 + (my - .25) * .28, -s.z + 0.25).normalize(); // never overhead: long moon shadows, lit walls and a path on the water
    const u = env.u, cover = env.cloudCover, storm = env.storm, A = this.atm;
    const night = sstep(-0.035, -0.17, s.y), moonUp = sstep(-0.06, -0.17, s.y) * sstep(-0.02, 0.12, m.y);
    const over = Math.max(sstep(0.68, 0.98, cover), sstep(0.15, 0.8, storm)); this.overcast = over;
    const sunE = this.skyU.uSunE.value.setScalar(SUN_TOA), moonE = this.skyU.uMoonE.value.set(0.17, 0.215, 0.30).multiplyScalar(moonUp);
    const T = [0, 0, 0], L = [0, 0, 0];
    // direct light
    const direct = lerp(1, 0.035, over);
    if (s.y > -0.03) { u.uSunDir.value.copy(s); A.transmittance(0.002, s.y, T); u.uSunColor.value.setRGB(T[0], T[1], T[2]).multiplyScalar(SUN_TOA * direct); }
    else { u.uSunDir.value.copy(m); A.transmittance(0.002, m.y, T); u.uSunColor.value.setRGB(moonE.x * T[0] * 1.6, moonE.y * T[1] * 1.4, moonE.z * T[2] * 1.15).multiplyScalar(direct); } // paler and stronger than its light in the air: the path on the water stands out
    // sky averages from the same scattering model
    const add = (o, vy, az, w) => {
      const cv = Math.sqrt(1 - vy * vy);
      const f = (d, E) => { const sx = Math.hypot(d.x, d.z), c = Math.min(1, cv * sx * Math.cos(az) + vy * d.y); A.radiance(vy, c, d.y, L); o[0] += L[0] * E.x * w * SKY_GAIN; o[1] += L[1] * E.y * w * SKY_GAIN; o[2] += L[2] * E.z * w * SKY_GAIN; };
      f(s, sunE); if (moonUp > 0) f(m, moonE);
    };
    const amb = [0, 0, 0], hor = [0, 0, 0], tow = [0, 0, 0];
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) add(amb, (i + 0.5) / 5, (j + 0.5) * Math.PI / 4, 1 / 20);
    add(hor, 0.06, 1.57, 0.4); add(hor, 0.06, 2.4, 0.3); add(hor, 0.06, 3.1, 0.3); add(tow, 0.06, 0, 1);
    const glow = [2e-4 * night, 2.6e-4 * night, 4.5e-4 * night];
    const c = u.uSunColor.value, light = s.y > -0.03 ? s : m;
    // overcast sky: grey light from the horizontal flux above the deck
    const flux = Math.max(0.0, SUN_TOA * Math.max(s.y + 0.06, 0) + 0.21 * moonUp * m.y), grey = flux / Math.PI * lerp(0.27, 0.10, storm);
    const oc = [grey * 0.93 + amb[0] * 0.08, grey + amb[1] * 0.08, grey * 1.08 + amb[2] * 0.08];
    const cloudy = sstep(0.1, 0.8, cover) * 0.25 * (1 - over), cl0 = (c.r + c.g + c.b) / 3 * 0.09;
    const a = u.uSkyAmbient.value, hz = u.uHorizonColor.value, sh = u.uSunHaze.value;
    a.setRGB(lerp(lerp(amb[0], cl0 + amb[0] * .5, cloudy), oc[0], over) + glow[0], lerp(lerp(amb[1], cl0 + amb[1] * .5, cloudy), oc[1], over) + glow[1], lerp(lerp(amb[2], cl0 + amb[2] * .5, cloudy), oc[2], over) + glow[2]);
    hz.setRGB(lerp(hor[0], oc[0] * 1.15, over) + glow[0], lerp(hor[1], oc[1] * 1.15, over) + glow[1], lerp(hor[2], oc[2] * 1.15, over) + glow[2]);
    const mu = Math.sqrt(1 - 0.0036) * Math.hypot(light.x, light.z) + 0.06 * light.y, ph = Math.max(0.12, mu ** 8 * 0.6 + mu ** 64 * 0.8), k = (1 - over) * 0.9;
    sh.setRGB(Math.max(0, tow[0] - hor[0]) / ph * k, Math.max(0, tow[1] - hor[1]) / ph * k, Math.max(0, tow[2] - hor[2]) / ph * k);
    this._hazeBase = lerp(lerp(4.5e-5, 7e-5, cover), 2.6e-4, Math.max(storm, over * 0.35)); u.uHazeDensity.value = this._hazeBase * this.hazeScale;
    if (night > 0) for (const v of [a, hz]) { const l = v.r * .2126 + v.g * .7152 + v.b * .0722, q = 1 - .26 * night, w = .46 * night; v.setRGB(lerp(v.r, l, w) * q, lerp(v.g, l, w) * q, lerp(v.b, l, w) * q); } // night shade a little deeper and less blue
    const ash = env.ash?.k || 0; if (ash > 0) { for (const v of [a, hz]) { const l = (v.r * .3 + v.g * .55 + v.b * .15) * (1 - .62 * ash); v.setRGB(lerp(v.r, l * 1.04, ash), lerp(v.g, l * .88, ash), lerp(v.b, l * .70, ash)); } sh.multiplyScalar(1 - .85 * ash); c.setRGB(c.r * Math.exp(-1.5 * ash), c.g * Math.exp(-1.75 * ash), c.b * Math.exp(-2.1 * ash)); this._hazeBase *= 1 + 1.6 * ash; u.uHazeDensity.value = this._hazeBase * this.hazeScale; } // under the ash of a very large burst: brown, dim, the sun a dull disc
    u.uNight.value = night; this._baseAmb.copy(a); this._baseHor.copy(hz); this._baseHaze.copy(sh); this._sun.copy(c); this._key3.copy(u.uSunDir.value);
    // lights inside the cloud layer
    const CL = this.clouds.light, hi = 1 - over * lerp(0.45, 0.72, storm);
    A.transmittance(1.2, s.y, T); const lo = T.slice(); A.transmittance(3.6, s.y, T);
    const M = [0, 0, 0]; A.transmittance(2, m.y, M); const mk = s.y > -0.03 ? 0 : 1;
    CL.uCloudSunLo.value.set(lo[0], lo[1], lo[2]).multiplyScalar(SUN_TOA * hi * (1 - mk)); CL.uCloudSunHi.value.set(T[0], T[1], T[2]).multiplyScalar(SUN_TOA * hi * (1 - mk));
    if (mk) { CL.uCloudSunLo.value.set(moonE.x * M[0], moonE.y * M[1], moonE.z * M[2]).multiplyScalar(hi); CL.uCloudSunHi.value.copy(CL.uCloudSunLo.value); }
    const cm = (c.r + c.g + c.b) / 3 * Math.max(light.y, 0);
    const dy = sstep(-0.02, 0.25, s.y), k0 = lerp(0.85, 1.35, dy), k1 = lerp(1, 1.2, dy), b0 = lerp(0.30, 0.55, dy), b1 = lerp(0.38, 0.48, dy);
    CL.uAmbTop.value.set(lerp(amb[0] * k0, oc[0] * 1.9, over), lerp(amb[1] * k1, oc[1] * 1.9, over), lerp(amb[2] * 1.02, oc[2] * 1.9, over)).addScalar(glow[1]);
    CL.uAmbBot.value.set(lerp(hor[0] * b0 + cm * 0.034, oc[0] * lerp(0.62, 0.42, storm), over), lerp(hor[1] * b1 + cm * 0.040, oc[1] * lerp(0.64, 0.45, storm), over), lerp(hor[2] * 0.45 + cm * 0.044, oc[2] * lerp(0.68, 0.50, storm), over)).addScalar(glow[1]);
    if (ash > 0) for (const k of ['uCloudSunLo', 'uCloudSunHi', 'uAmbTop', 'uAmbBot']) { const v = CL[k].value, d = k === 'uCloudSunHi' ? 1.9 : k === 'uCloudSunLo' ? 1.7 : 1; v.set(v.x * Math.exp(-1.0 * ash * d), v.y * Math.exp(-1.2 * ash * d), v.z * Math.exp(-1.5 * ash * d)); }
    // dome
    const D = this.domeU; A.transmittance(0.15, s.y, T); const disc = 2600 * (1 - over);
    D.uSunDisc.value.set(T[0] * Math.exp(-5 * ash), T[1] * Math.exp(-6 * ash), T[2] * Math.exp(-7.2 * ash)).multiplyScalar(disc); D.uMoonDisc.value.set(1.0, 0.97, 0.88).multiplyScalar(0.9);
    A.transmittance(7.6, s.y, T); D.uHighSun.value.set(T[0] * SUN_TOA + moonE.x, T[1] * SUN_TOA + moonE.y, T[2] * SUN_TOA + moonE.z).multiplyScalar(1 - over * .6);
    const irr = cm + (a.r + a.g + a.b); D.uSea.value.set(0.0035, 0.022, 0.028).multiplyScalar(irr);
    D.uStarRot.value = h; D.uHighAmt.value.set(lerp(0.15, 0.85, cover), lerp(0.05, 1.05, Math.sqrt(cover)), 0, 0);
    // cloud layer shape
    const F = this.clouds.field, cv = Math.max(cover, sstep(0, 0.6, storm)), area = lerp(cv * 0.86, 1.22, sstep(0.72, 1, cv)), soft = lerp(0.42, 0.52, cv);
    F.uCover.value.set(cv < 0.02 ? 2 : 1 - area, 1 / soft, lerp(0.62, 0.55, over), lerp(1, 2.6, over));
    F.uLayer.value.set(lerp(lerp(1150, 950, cover), 620, storm), lerp(260, 900, over), lerp(lerp(1500, 3300, sstep(0, .6, cv)), 3000, over), lerp(0.055, 0.06, storm));
    this.viewPass.render(this.renderer, this.viewRT);
  }

  update(dt, camera) {
    const r = this.renderer, prev = r.getRenderTarget(), auto = r.autoClear; r.autoClear = false;
    const key = `${env.timeOfDay.toFixed(4)}|${env.cloudCover.toFixed(3)}|${env.storm.toFixed(3)}${env.ash?.k > 0 ? '|' + (env.ash.k * 25 | 0) : ''}`, t = key.split('|');
    if (key !== this._key) {
      const old = this._key.split('|'); this._key = key; this._light(); this._dirty = 6; this._shadowTick = 0;
      if (old.length > 1 && (Math.abs(old[0] - t[0]) > 0.05 || Math.abs(old[1] - t[1]) > 0.02 || Math.abs(old[2] - t[2]) > 0.02)) { this.clouds.reset = true; this.jump = true; }
    }
    // wind
    const F = this.clouds.field, wx = Math.cos(env.windDir), wz = Math.sin(env.windDir), sp = (4 + env.wind * 1.1) * dt, wo = this._wind || (this._wind = new THREE.Vector2());
    wo.x = (wo.x + wx * sp) % WEATHER_M; wo.y = (wo.y + wz * sp) % WEATHER_M; F.uWindOff.value.addVectors(wo, this.weatherOffset);
    const dO = F.uDetOff.value; dO.x = (dO.x + wx * sp * 0.12) % DETAIL_M; dO.z = (dO.z + wz * sp * 0.12) % DETAIL_M; dO.y = (dO.y - dt * 1.1 + DETAIL_M) % DETAIL_M;
    const hoff = this.domeU.uHighOff.value; hoff.x = (hoff.x + wx * sp * 1.6) % 3400000; hoff.y = (hoff.y + wz * sp * 1.6) % 3400000;
    env.u.uHazeDensity.value = this._hazeBase * this.hazeScale;
    { const q = env.ash, v = this.domeU.uAsh.value; if (q?.k > 0) v.set(q.x, q.z, q.r, q.k); else if (v.w) v.set(0, 0, 0, 0); }
    this._shocks(dt); this._lightning(dt, camera); this._blast(camera);
    // cloud shadow: every 12th frame
    if (this._shadowTick-- <= 0) { this._shadowTick = 11; this.clouds.renderShadow(camera.position.x, camera.position.z, (1 - this.overcast) * sstep(0.0, 0.12, this._key3.y)); }
    this._environment(dt, camera);
    this.clouds.steps = env.quality === 'ultra' ? 460 : env.quality === 'medium' ? 130 : 260;
    this.clouds.scale = env.quality === 'ultra' ? 1 : env.quality === 'medium' ? 0.67 : 1;
    r.setRenderTarget(prev); r.autoClear = auto;
  }
  /** Blast front crossing the clouds. o = {x,y,z,r,strength 0..1.5,clear?,front?}. With `front` (any object with a live .r) the radius
      follows it, otherwise it grows at the speed of sound. The hole closes again over about two minutes. Returns the entry. */
  addShock(o) {
    const s = { x: o.x, y: o.y, z: o.z, r: o.r || 0, strength: o.strength ?? 1, clear: o.clear ?? 2600 * (o.strength ?? 1), front: o.front || null, age: 0 };
    if (this.shocks.length >= 3) this.shocks.shift(); this.shocks.push(s); return s;
  }
  clearShock() { this.shocks.length = 0; this.clouds.field.uShN.value = 0; this._shadowTick = 0; }
  _shocks(dt) {
    const L = this.shocks, F = this.clouds.field; let n = 0; if (!L.length && !F.uShN.value) return;
    for (let i = 0; i < L.length;) {
      const s = L[i]; s.age += dt; s.r = s.front && !s.front.done ? Math.max(s.r, s.front.r) : s.r + 345 * dt; const heal = 1 - sstep(70, 190, s.age); if (heal <= 0) { L.splice(i, 1); continue; }
      F.uShA.value[n].set(s.x, s.y, s.z, s.r); F.uShB.value[n].set(300 * Math.min(1.2, s.strength) * heal, Math.max(1, s.clear), heal * Math.min(1, 0.6 + 0.42 * s.strength), Math.max(120, 90 + s.r * 0.08)); n++; i++;
    }
    F.uShN.value = n; if (n && this._shadowTick > 3) this._shadowTick = 3;
  }
  /** Fireball light. I = radiant intensity (irradiance x m^2). While it outshines the sun or moon it takes over the directional light, shadows included. */
  /** Renders all reflections and hazes again over the next frames (after a blast was cleared). */
  refresh() { this._blast({ position: this._cubeCam }); this._dirty = 6; this._pmremAge = 1e3; }
  setBlast(x, y, z, I, r, g, b, radius) { const q = this.blast; q.x = x; q.y = y; q.z = z; q.I = I; q.r = r; q.g = g; q.b = b; q.radius = radius; }
  _blast(camera) {
    const q = this.blast, u = env.u, C = this.clouds.light; if (!(q.I > 0)) { if (this._blastOn) { this._blastOn = false; this.clouds.fast = 0; q.key = 0; q.dip = 0; q.at = undefined; q.cr = q.cg = q.cb = 0; this._restore(); C.uBlast.value.w = 0; this.shadowUniforms.uCloudShadow.value = this.clouds.shadowRT.texture; } return; }
    this._blastOn = true; { const dt = env.time - (this._bT || 0); if (dt > 1e-4) { const w = Math.abs(Math.log((q.I + 1) / ((this._bI || 0) + 1))) / dt; this.clouds.fast = Math.max(Math.min(1, Math.max(0, w - .9) * .6), (this.clouds.fast || 0) * Math.exp(-dt * 6)); this._bI = q.I; this._bT = env.time; } } const c = camera.position, dx = q.x - c.x, dy = q.y - Math.min(c.y, q.y), dz = q.z - c.z, d2 = dx * dx + dy * dy + dz * dz + q.radius * q.radius * 1.2, s = this._sun, sun = (s.r + s.g + s.b) / 3, ref = Math.max(sun, 7), x = q.I / d2 / ref, E = ref * (x < 1 ? x : Math.min(9, 1 + 2.2 * Math.log(x))), fit = E * d2 / q.I; // bright bursts are compressed: about nine suns at most, so that sea, ships and sky keep their colours in one exposure
    if (!this._lit) this._restore(); q.E = E; { // the stronger light casts the shadows; when they change places the direct light dips for a moment and the sky light carries over
      const want = E > sun * (q.key ? 1.0 : 1.5) && E > 0.02 ? 1 : 0, dt = Math.min(.1, Math.max(0, env.time - (q.at ?? env.time))); q.at = env.time; if (want !== q.key) { q.dip = Math.min(1, (q.dip || 0) + dt / .5); if (q.dip >= 1 || x > 6 || (want && E > sun * 4)) q.key = want; } else q.dip = Math.max(0, (q.dip || 0) - dt / .7); }
    const dip = 1 - .6 * (q.dip || 0), lo = q.key ? .11 : .11 * (q.dip || 0), hi = q.key ? .012 + .08 * (q.dip || 0) : .092; q.cr = q.r * E * d2; q.cg = q.g * E * d2; q.cb = q.b * E * d2;
    if (!q.key) { u.uSunColor.value.multiplyScalar(dip); u.uSunHaze.value.multiplyScalar(1 - (q.dip || 0)); } else { const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1; u.uSunDir.value.set(dx / l, Math.max(dy / l, 0.02), dz / l).normalize(); u.uSunColor.value.setRGB(q.r * E * dip, q.g * E * dip, q.b * E * dip); u.uSunHaze.value.setRGB(q.r * E * .012, q.g * E * .012, q.b * E * .012); }
    // air light: the whole sky brightens
    const a = u.uSkyAmbient.value, h = u.uHorizonColor.value, k = E * hi, m = E * 0.0025; a.r += q.r * k + s.r * lo; a.g += q.g * k + s.g * lo; a.b += q.b * k * 1.15 + s.b * lo; h.r += q.r * m; h.g += q.g * m; h.b += q.b * m;
    C.uBlast.value.set(q.x, q.y, q.z, Math.max(q.radius, 40)); C.uBlastCol.value.set(q.r * q.I, q.g * q.I, q.b * q.I).multiplyScalar(0.5 * fit);
    this.shadowUniforms.uCloudShadow.value = q.key ? this._white : this.clouds.shadowRT.texture;
  }
  _restore() { const u = env.u; u.uSkyAmbient.value.copy(this._baseAmb); u.uHorizonColor.value.copy(this._baseHor); u.uSunHaze.value.copy(this._baseHaze); u.uSunColor.value.copy(this._sun); u.uSunDir.value.copy(this._key3); }
  _lightning(dt, camera) {
    const b = this._bolt, st = env.storm, u = env.u; b.t += dt; b.next -= dt * (st > 0.35 ? st : 0);
    if (b.next <= 0 && st > 0.35) this.strike();
    let f = 0; if (b.t < b.dur) { const x = b.t / b.dur; f = Math.exp(-x * 5) * (0.55 + 0.45 * Math.sign(Math.sin(b.t * 95 + b.seed))) + Math.exp(-((x - 0.45) ** 2) * 90) * 0.7; }
    this.flash = Math.min(1, f); const near = this.flash * b.near;
    this.clouds.light.uFlash.value.set(b.x, b.z, b.r, this.flash * 26 * b.k); this.bolt.value.z = b.hide ? 0 : this.flash;
    if (b.I > 0 && !this._blastOn) { const C = this.clouds.light, on = b.t < b.dur; C.uBlast.value.set(b.x, b.cy, b.z, on ? 90 : 0); C.uBlastCol.value.set(.74, .84, 1).multiplyScalar(on ? b.I * f : 0); if (!on) b.I = 0; } // a light inside the cloud: shows its billows and falls off with distance
    if (near > 0 || this._lit) { this._lit = near > 0; if (this._blastOn) this._restore(); const v = near * 2.4; u.uSkyAmbient.value.setRGB(this._baseAmb.r + v * .8, this._baseAmb.g + v * .9, this._baseAmb.b + v); const w = v / (1 + (this.hazeScale - 1) * .7); /* thick haze: the clouds follow a flash some frames later, which would show as a line along the horizon */ u.uHorizonColor.value.setRGB(this._baseHor.r + w * .4, this._baseHor.g + w * .45, this._baseHor.b + w * .5); }
  }
  /** Force a lightning strike: azimuth = atan2(z, x) and distance in metres, random when omitted.
      o: strength (1) scales the light, bolt:false leaves the drawing to the caller, radius of the even glow in the cloud (3800 m), height + inside: point light in the cloud (radiant intensity). */
  strike(azimuth, distance, o = {}) {
    const b = this._bolt, a = azimuth ?? this._rand() * 6.283, d = distance ?? 1800 + this._rand() * 8000, c = this._cubeCam; b.t = 0; b.dur = 0.35 + this._rand() * 0.4; b.next = 2.5 + this._rand() * 7; b.seed = this._rand() * 50;
    b.x = c.x + Math.cos(a) * d; b.z = c.z + Math.sin(a) * d; b.k = o.strength ?? 1; b.r = o.radius ?? 3800; b.hide = o.bolt === false; if (b.I > 0 && !this._blastOn) this.clouds.light.uBlast.value.w = 0; b.I = o.inside || 0; b.cy = o.height || 1000; b.near = Math.min(1, 3500 / d) * b.k; this.bolt.value.set(Math.atan2(b.z - c.z, b.x - c.x), b.seed, 1, Math.min(1.6, d / 4000));
    this.onLightning?.({ x: b.x, z: b.z, distance: d, strength: b.near });
  }
  _environment(dt, camera) {
    const c = this._cubeCam.copy(camera.position); c.y = Math.min(Math.max(c.y, 6), 60);
    this._faceTimer += dt; this._pmremAge += dt;
    if (this._first) { this._first = false; for (let i = 0; i < 6; i++) this._renderFace(i, c); this._dirty = 0; this._face = 0; this._refreshPMREM(); return; }
    if (this._pmremReady) { this._pmremReady = false; this._refreshPMREM(); } // never in the same frame as a face
    else if (this._dirty > 0) { this._dirty--; this._renderFace(this._face, c); this._face = (this._face + 1) % 6; if (this._dirty === 0 || (this._face === 0 && this._pmremAge > 0.35)) this._pmremReady = true; }
    else if (this._faceTimer > (this.fastCube ? 0.0 : 0.6)) { this._faceTimer = 0; this._renderFace(this._face, c); this._face = (this._face + 1) % 6; if (this._face === 0 && this._pmremAge > (this.fastCube ? 0.5 : 15)) this._pmremReady = true; }
  }
  _renderFace(i, cam) {
    const [F, X, Y] = FACES[i], v = this._cubeRays, r = this.renderer, hz = env.u.uHorizonColor.value;
    if (this._lit && !this._blastOn) hz.copy(this._baseHor); // keep lightning out of the cube
    if (this.cloudsVisible) this.clouds.renderFace(this.faceRT, F, X, Y, cam, i);
    v.uCam.value.copy(cam); v.uRayF.value.copy(F); v.uRayX.value.copy(X); v.uRayY.value.copy(Y); this.cubeDome.material.uniformsNeedUpdate = true;
    r.setRenderTarget(this.cubeRT, i); r.render(this.cubeScene, camDummy);
    if (this.cloudsVisible) { this.faceBlend.uniforms.uC.value = this.faceRT.textures[0]; this.faceBlend.render(r, this.cubeRT, i); }
    if (this.faceExtra && this.faceExtra(this.faceRT, F, X, Y, cam, i)) this.faceBlend.render(r, this.cubeRT, i);
  }
  _refreshPMREM() {
    this._pmremAge = 0; this.pmremRT = this.pmrem.fromCubemap(this.cubeRT.texture, this.pmremRT); this.environment = this.pmremRT.texture;
  }
  dispose() {
    this.clouds.dispose(); this.pmrem.dispose(); this.pmremRT?.dispose();
    for (const x of [this.viewRT, this.cubeRT, this.faceRT, this.tex.base, this.tex.detail, this.tex.high, this.weather.texture, this.atm.transTex, this.atm.msTex, this.viewPass, this.faceBlend, this.dome.material, this.cubeDome.material]) x.dispose();
  }
}
const camDummy = new THREE.Camera();
