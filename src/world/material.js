// MeshStandardMaterial with replaceable vertex and surface code. Shadows, IBL and light units stay three's own.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { NOISE_GLSL } from '../core/glsl.js';
import { CAUSTIC_FRAMES, CAUSTIC_LOOP } from './bake.js';
// shared by every material that can be under water
export const CAUSTIC_GLSL = /* glsl */`
uniform mediump sampler2DArray uCaustics; uniform float uDownwell;
float causticTap(vec2 uv,float t,float bias){float f=fract(t)*${CAUSTIC_FRAMES}.;float a=floor(f);return mix(texture(uCaustics,vec3(uv,a),bias).r,texture(uCaustics,vec3(uv,mod(a+1.,${CAUSTIC_FRAMES}.)),bias).r,f-a);}
float causticLight(vec3 p,vec3 sun){ float d=max(-p.y,0.); vec3 r=refract(-sun,vec3(0.,1.,0.),.75); vec2 q=p.xz-r.xz/min(r.y,-.3)*p.y; q+=vec2(sin(q.y*.113+1.3*sin(q.x*.041)),sin(q.x*.097+1.7*sin(q.y*.047)))*1.9; float far=smoothstep(60.,420.,distance(p,cameraPosition)); float t=uTime/${CAUSTIC_LOOP};
 float b=clamp(abs(d-3.)*.10,0.,2.6)+smoothstep(1.2,0.,d)*1.5; float a=causticTap(q/6.7,t,b), c=causticTap(vec2(.8*q.x-.6*q.y,.6*q.x+.8*q.y)/15.3+.37,t*.66+.3,b);
 float k=a*.62+c*.38; k=mix(k,k*k*.72,.55); return mix(1.,k,smoothstep(.03,.6,d)*exp(-d/17.)*(1.-far*.85)); }
vec3 downwell(float y){return exp(min(y,0.)*vec3(.17,.034,.024)*uDownwell);}
`;
/** Marks of nuclear bursts on the land. uScorch: x, z, radius of the burn, radius where trees are thrown down; uScorchT: strength of the burn 0..1, radius the front has reached. */
export const SCORCH_GLSL = /* glsl */`
uniform vec4 uScorch[3],uScorchT[3]; uniform int uScorchN;
float dwBurnt(vec3 p){ float c=0.; for(int i=0;i<uScorchN;i++){ float d=distance(p.xz,uScorch[i].xy); c=max(c,uScorchT[i].x*(1.-smoothstep(.5,1.,d/max(uScorch[i].z,1.)))); } return c; }
/* x: laid waste 0..1, y: embers, z: glaze round the middle. uScorchT.z = radius (0 below 1 Mt), uScorchT.w = embers 1..0 */
vec3 dwWaste(vec3 p){ vec3 c=vec3(0.); for(int i=0;i<uScorchN;i++){ float R=uScorchT[i].z; if(R<1.) continue; float d=distance(p.xz,uScorch[i].xy)/R, k=uScorchT[i].x*(1.-smoothstep(.8,1.05,d))*smoothstep(0.,260.,uScorchT[i].y-d*R); c=max(c,vec3(k,k*uScorchT[i].w,k*(1.-smoothstep(.10,.22,d)))); } return c; }
`;
const v4s = () => [0, 1, 2].map(() => new THREE.Vector4());
export const shared = { uScorch: { value: v4s() }, uScorchT: { value: v4s() }, uScorchN: { value: 0 }, uCaustics: { value: null }, uDetail: { value: null }, uDownwell: { value: 1 }, uLampGain: { value: 1 }, uWind: { value: new THREE.Vector4(1, 0, 7, 0) }, uBlast: { value: new THREE.Vector4() }, uHeightT: { value: null }, uMaskT: { value: null }, uCoverT: { value: null }, uNormT: { value: null }, uLeaf: { value: null }, uLeafN: { value: null }, uWho: { value: new THREE.Vector4(0, -1e4, 0, 0) }, uDustT: { value: null }, uDustW: { value: new THREE.Vector4() } }; /* uDustW: middle x, z of the map of settled dust (city/heap.js), 1 / its width, on */
/** Leaves, blades and other things cut out of a picture: their depth is drawn first with nothing but the cut, a hair further back; then only what is really seen is shaded, once, instead of every layer behind it.
 *  mesh: uses a worldMaterial with depthFrag. The depth mesh hangs on it, so it shows and moves with it. */
export function depthFirst(mesh, order = mesh.renderOrder - .5) {
  const m = mesh.material, q = new THREE.Mesh(mesh.geometry, m.userData.pre); m.depthWrite = false; q.renderOrder = order; q.frustumCulled = mesh.frustumCulled; q.name = 'first'; q.matrixAutoUpdate = false; mesh.add(q); return mesh;
}
/** o: {name, params, uniforms, defines, vPars, vMain (sets objectNormal, dwPos in world space), fPars, fSurf (sets diffuseColor, dwRough, dwMetal, dwAO, dwEmit, dwTrans; may discard), fNormal (sets normal, view space; dwN world), under, depthAlpha} */
export function worldMaterial(o) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...o.params });
  const uni = { ...env.u, ...shared, ...o.uniforms }, defs = Object.entries(o.defines || {}).map(([k, v]) => `#define ${k} ${v}\n`).join('');
  const vp = `${defs}uniform float uTime; uniform vec4 uWind,uBlast; varying vec3 vWP;\n${SCORCH_GLSL}${o.vPars || ''}\n`;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + vp)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal=vec3(0.,1.,0.); vec3 dwPos=position;\n{${o.vMain}}\nvWP=dwPos;`).replace('#include <begin_vertex>', 'vec3 transformed=dwPos;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${defs}uniform float uTime; uniform vec3 uSunDir; uniform float uNight,uLampGain; uniform mediump sampler2DArray uDetail; uniform sampler2D uDustT; uniform vec4 uDustW; varying vec3 vWP;\n${NOISE_GLSL}${SCORCH_GLSL}${o.under ? CAUSTIC_GLSL : ''}
        float dwRough=.9,dwMetal=0.,dwAO=1.,dwSpec=1.; vec3 dwEmit=vec3(0.),dwTrans=vec3(0.),dwN;\n${o.fPars || ''}`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
        ${o.under ? 'float dwCau=1.;' : ''}
        void RE_Direct_DW(const in IncidentLight dl0,const in vec3 gp,const in vec3 gn,const in vec3 gv,const in vec3 gc,const in PhysicalMaterial mt,inout ReflectedLight rl){ IncidentLight dl=dl0;
          ${o.under ? 'dl.color*=dwCau;' : ''} RE_Direct_Physical(dl,gp,gn,gv,gc,mt,rl);
          ${o.trans ? 'float tl=dot(gn,dl.direction); float fw=pow(saturate(dot(-gv,dl.direction)),5.); rl.directDiffuse+=dwTrans*dl.color*RECIPROCAL_PI*(saturate(-tl)*.75+saturate(.35-abs(tl)*.35)*.5+fw*.9);' : ''} }
        #undef RE_Direct
        #define RE_Direct RE_Direct_DW`)
      .replace('#include <color_fragment>', `{${o.fSurf}} ${/^(city|ground|turf|blades|moored)/.test(o.name) ? `if(uDustW.w>.5&&vWP.y>-.2){ vec2 dq=(vWP.xz-uDustW.xy)*uDustW.z+.5; if(min(dq.x,dq.y)>0.&&max(dq.x,dq.y)<1.){ vec4 dt=textureLod(uDustT,dq,0.); float dk=dt.a*${/^(city|ground|moored)/.test(o.name) ? 'mix(.22,1.,smoothstep(.15,.75,dwN.y))' : '.8'}; dk=clamp(dk*(.72+.5*vnoise(vWP.xz*.7)+.25*vnoise(vWP.xz*4.1)),0.,.94); diffuseColor.rgb=mix(diffuseColor.rgb,dt.rgb*.82,dk); dwRough=mix(dwRough,.97,dk); dwMetal*=1.-dk; dwTrans*=1.-dk; } }` : ''} if(uScorchN>0&&vWP.y>-.3){ float ch=dwBurnt(vWP); if(ch>0.){ ${/^(ground|far)/.test(o.name) ? `float lum=dot(diffuseColor.rgb,vec3(.3,.6,.1)), pt=vnoise(vWP.xz*.045)*.45+vnoise(vWP.xz*.16+7.3)*.33+vnoise(vWP.xz*.71+3.1)*.22; float veg=1.-smoothstep(.05,.15,lum); pt=smoothstep(.50,.72,pt+veg*.14); ch*=smoothstep(-.3,.9,vWP.y); // bare sand does not burn: soot lies on it in drifts, only what grew there is charred
 vec3 soot=mix(diffuseColor.rgb,vec3(lum),.4)*mix(.78,.5,veg)+vec3(.004,.003,.002), coal=diffuseColor.rgb*.27+vec3(.010,.009,.008); diffuseColor.rgb=mix(diffuseColor.rgb,mix(soot,coal,pt),ch); dwRough=mix(dwRough,.95,ch*pt);
 vec3 wa=dwWaste(vWP); if(wa.x>0.){ float a=vnoise(vWP.xz*.021+3.7)*.5+vnoise(vWP.xz*.11)*.3+vnoise(vWP.xz*.63+9.1)*.2, f=vnoise(vWP.xz*2.3+1.7), dry=smoothstep(-.3,.9,vWP.y), wet=smoothstep(-14.,-3.,vWP.y); /* the flooded low ground is burnt too, only the embers stay out of the water */ vec3 ash=mix(vec3(.022,.020,.018),vec3(.150,.140,.128),smoothstep(.40,.66,a+.10*(f-.5)))*(.50+.8*min(lum,.4)); ash=mix(ash,vec3(.040,.046,.036),wa.z*smoothstep(.35,.6,f*.4+a*.6));
  diffuseColor.rgb=mix(diffuseColor.rgb,ash,wa.x*wet); dwRough=mix(dwRough,mix(.96,.32,wa.z*smoothstep(.35,.6,f*.4+a*.6)),wa.x*dry); float em=smoothstep(.60,.78,a*.55+f*.45)*(.55+.45*sin(uTime*1.7+f*23.+a*40.)); dwEmit+=vec3(1.,.23,.035)*em*wa.y*dry*2.2; }` : `ch*=.55+.75*vnoise(vWP.xz*.35+vWP.y*.6); ch=clamp(ch*1.25,0.,1.)*smoothstep(-.3,.5,vWP.y); diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.13+vec3(.012,.011,.010),ch); dwRough=mix(dwRough,.95,ch); dwTrans*=1.-ch;`} } } ${o.under ? 'diffuseColor.rgb*=downwell(vWP.y); dwTrans*=downwell(vWP.y);' : ''}`)
      .replace('#include <lights_fragment_begin>', `${o.under ? 'dwCau=causticLight(vWP,uSunDir); // the same for every light: once\n' : ''}#include <lights_fragment_begin>`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=dwRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=dwMetal;')
      .replace('#include <normal_fragment_begin>', `float faceDirection=gl_FrontFacing?1.:-1.; vec3 normal=normalize(vNormal); ${o.fNormal || 'normal*=faceDirection;'} vec3 nonPerturbedNormal=normal;`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=dwEmit*uLampGain;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=dwAO; reflectedLight.indirectSpecular*=dwAO*dwAO*dwSpec; reflectedLight.directSpecular*=dwAO*dwSpec;');
  };
  m.customProgramCacheKey = () => 'dw-' + o.name;
  if (o.depth) {
    const d = new THREE.MeshDepthMaterial({ side: o.params?.side ?? THREE.FrontSide });
    d.onBeforeCompile = s => { Object.assign(s.uniforms, uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + vp).replace('#include <begin_vertex>', `vec3 objectNormal=vec3(0.,1.,0.); vec3 dwPos=position;\n{${o.vMain}}\nvWP=dwPos; vec3 transformed=dwPos;`);
      if (o.depthFrag) s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${defs}${o.depthPars}`).replace('#include <map_fragment>', o.depthFrag); };
    d.customProgramCacheKey = () => 'dwd-' + o.name; m.userData.depth = d;
    if (o.depthFrag) { const p = m.userData.pre = new THREE.MeshDepthMaterial({ side: o.params?.side ?? THREE.FrontSide, colorWrite: false, polygonOffset: true, polygonOffsetFactor: .02, polygonOffsetUnits: 1 }); p.onBeforeCompile = d.onBeforeCompile; p.customProgramCacheKey = d.customProgramCacheKey; }
  }
  return m;
}
