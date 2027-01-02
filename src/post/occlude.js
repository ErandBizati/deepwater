// Transparent effects know nothing about the nuclear cloud that is traced before them, so smoke and fire would shine through it.
// adopt(scene) adds one small step to the end of every transparent ShaderMaterial in the scene (once, before it is compiled): dim by the part of the cloud in front. Costs one branch while there is no cloud.
import * as THREE from 'three';
import { SLAB } from './shaders.js';
const seen = new WeakSet();
export const occU = { dwNk: { value: null }, dwNd: { value: null }, dwNp: { value: new THREE.Vector4(0, .5, 4e4, 0) }, dwNr: { value: new THREE.Vector4(1, 1, 1, 1) }, dwCk: { value: null }, dwCd: { value: null }, dwZ: { value: null } }; // dwNp: nuclear cloud 0/1, near, far, weather clouds 0/1 (only for an eye high up)
export const crowded = []; // materials with no room for two more textures: the weather clouds do not dim them
const HEAD = clouds => `
uniform highp sampler2D dwNk,dwNd; uniform highp vec4 dwNp,dwNr;
float dwOcc(){ if(dwNp.x<.5) return 1.; vec2 uv=gl_FragCoord.xy/dwNr.xy; vec2 e=textureLod(dwNd,uv,0.).rg; float k=textureLod(dwNk,uv,0.).a; if(k>.995) return 1.; float z=2.*dwNp.y*dwNp.z/(dwNp.z+dwNp.y-(gl_FragCoord.z*2.-1.)*(dwNp.z-dwNp.y)); vec2 q=(uv*2.-1.)*dwNr.zw; float d=z*sqrt(1.+dot(q,q)); return pow(max(k,.002),clamp((d-e.g*.98)/max(2.*(e.r-e.g)+e.g*.02,1.),0.,1.)); }
${clouds ? CLOUDS.replace('DW_Z', clouds > 1 ? FLAT : 'float z=gl_FragCoord.z;') : ''}`;
// The weather clouds: only the part in front of the effect. A volume laid over the picture as one flat sheet has no depth of its own and takes that of what stands behind it; before the sky it stays as it is.
const FLAT = 'float z=textureLod(dwZ,uv,0.).r; if(z>=1.) return 1.;', CLOUDS = SLAB + `uniform highp sampler2D dwCk,dwCd,dwZ;
float dwVeil(){ if(dwNp.w<.5) return 1.; vec2 uv=gl_FragCoord.xy/dwNr.xy; vec4 k=textureLod(dwCk,uv,0.); if(k.a>.9995) return 1.; DW_Z vec2 q=(uv*2.-1.)*dwNr.zw; return cloudTo(k,textureLod(dwCd,uv,0.).rg,2.*dwNp.y*dwNp.z/(dwNp.z+dwNp.y-(z*2.-1.)*(dwNp.z-dwNp.y))*sqrt(1.+dot(q,q))).a; }
`;
const samplers = f => { let n = 0; for (const q of f.matchAll(/uniform\s+(?:highp\s+|mediump\s+|lowp\s+)?[iu]?sampler\w+\s+([^;]+);/g)) for (const v of q[1].split(',')) n += Number(v.match(/\[(\d+)\]/)?.[1] || 1); return n; };
function patch(m) {
  if (seen.has(m)) return; seen.add(m); if (!m.isShaderMaterial || !m.transparent || m.userData.noOcclusion || !/void\s+main\s*\(/.test(m.fragmentShader)) return;
  const all = m.blending === THREE.AdditiveBlending && !m.premultipliedAlpha ? 'rgb' : m.blending === THREE.CustomBlending ? m.blendSrc === THREE.OneFactor && (m.blendDst === THREE.OneFactor || m.blendDst === THREE.OneMinusSrcAlphaFactor) ? 'rgba' : null : m.blending === THREE.NormalBlending || m.blending === THREE.AdditiveBlending ? m.premultipliedAlpha ? 'rgba' : 'a' : null; if (!all) return;
  const f = m.fragmentShader, o = f.match(/\bout\s+(?:highp\s+|mediump\s+|lowp\s+)?vec4\s+(\w+)/), out = o ? o[1] : 'gl_FragColor', i = f.search(/void\s+main\s*\(/); if (!o && m.glslVersion === THREE.GLSL3) return;
  const flat = /gl_Position\s*=\s*vec4\(\s*position\.xy\s*,\s*0\.?0*\s*,\s*1\.?0*\s*\)/.test(m.vertexShader), room = !m.lights && samplers(f) <= (flat ? 11 : 12); if (!room) crowded.push(m.name || m.type);
  m.fragmentShader = f.slice(0, i) + HEAD(room ? flat ? 2 : 1 : 0) + f.slice(i).replace(/void\s+main\s*\(/, 'void dwMain(') + `\nvoid main(){ dwMain(); ${out}.${all}*=dwOcc()${room ? '*dwVeil()' : ''}; }\n`; Object.assign(m.uniforms, occU); m.needsUpdate = true;
}
const visit = o => { const m = o.material; if (m) Array.isArray(m) ? m.forEach(patch) : patch(m); };
export const adopt = scene => scene.traverse(visit);
