// The surface of craft, machines and beings: painted textures in the rest pose, a fine relief that repeats, lights in the hull, burns that glow and cool, and (flesh) light that shines through thin parts.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { NOISE_GLSL } from '../core/glsl.js';
import { shared, CAUSTIC_GLSL } from '../world/material.js';
const v4 = n => Array.from({ length: n }, () => new THREE.Vector4());
/** tex { c, n, m, d }. look: { flesh, glow: [r, g, b], detail: tiles per metre at size 1, bump, thin, sheen: colour play of the shell 0..1, light: radiance of the lamps } */
export function surface(tex, look = {}) {
  const flesh = !!look.flesh, u = { uW: { value: v4(10) }, uWh: { value: new Float32Array(10) }, uWn: { value: 0 }, uGlow: { value: 1 }, uPower: { value: 1 }, uGlowCol: { value: new THREE.Color(...(look.glow || [.4, .9, 1])) }, uAsh: { value: 0 }, uWet: { value: 0 }, uHot: { value: 0 }, uIce: { value: 0 }, uThin: { value: new THREE.Color(...(look.thin || [.35, .22, .2])) }, uDet: { value: look.detail ?? 1 }, uBump: { value: look.bump ?? .5 }, uSheen: { value: look.sheen ?? .5 }, uLampK: { value: look.light ?? 7 }, tC: { value: tex.c }, tN: { value: tex.n }, tM: { value: tex.m }, tD: { value: tex.d } };
  const m = flesh ? new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 0, clearcoat: 1, clearcoatRoughness: .16 }) : new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 }); m.userData.u = u; if (look.glass) { m.side = THREE.DoubleSide; }
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, env.u, { uCaustics: shared.uCaustics, uDownwell: shared.uDownwell }, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 _tint; varying vec4 vTint; varying vec3 vRest,vWP,vSN,vB0,vB1,vB2; varying vec2 vUvS;')
      .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
 vTint=_tint; vRest=position; vUvS=uv; vSN=normal;
 #ifdef USE_SKINNING
 mat3 bm=mat3(skinWeight.x*boneMatX+skinWeight.y*boneMatY+skinWeight.z*boneMatZ+skinWeight.w*boneMatW);
 #elif defined(USE_INSTANCING)
 mat3 bm=mat3(instanceMatrix);
 #else
 mat3 bm=mat3(modelMatrix);
 #endif
 vB0=bm[0]; vB1=bm[1]; vB2=bm[2];`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
 vec4 wq=vec4(transformed,1.);
 #ifdef USE_INSTANCING
 wq=instanceMatrix*wq;
 #endif
 vWP=(modelMatrix*wq).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform vec4 uW[10]; uniform float uWh[10]; uniform int uWn; uniform float uGlow,uPower,uAsh,uWet,uHot,uIce,uDet,uBump,uSheen,uLampK,uTime,uNight; uniform vec3 uGlowCol,uThin,uSunDir; uniform sampler2D tC,tN,tM,tD; varying vec4 vTint; varying vec3 vRest,vWP,vSN,vB0,vB1,vB2; varying vec2 vUvS;
${NOISE_GLSL}${CAUSTIC_GLSL}
float sRough,sMetal,sAO,sThin,sFilm,sGear=0.,sEye=0.; vec3 sN,sEmit;`)
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
vec3 dwCau=vec3(1.);
void RE_Direct_AL(const in IncidentLight dl0,const in vec3 gp,const in vec3 gn,const in vec3 gv,const in vec3 gc,const in PhysicalMaterial mt,inout ReflectedLight rl){ IncidentLight dl=dl0; dl.color*=dwCau; RE_Direct_Physical(dl,gp,gn,gv,gc,mt,rl);
 ${flesh ? 'float nl=dot(gn,dl.direction),w=(.55*sThin+.08)*(1.-sGear),wr=saturate((nl+w)/((1.+w)*(1.+w)))-saturate(nl); rl.directDiffuse+=dl.color*RECIPROCAL_PI*mt.diffuseColor*max(wr,0.)*(uThin*2.2)*sAO; float th=pow(saturate(dot(-gv,normalize(dl.direction+gn*.35))),4.)*sThin; rl.directDiffuse+=dl.color*RECIPROCAL_PI*uThin*th*.6;' : ''} }
#undef RE_Direct
#define RE_Direct RE_Direct_AL`).replace('#include <lights_fragment_begin>', 'if(vWP.y<0.) dwCau=causticLight(vWP,uSunDir)*downwell(vWP.y);\n#include <lights_fragment_begin>')
      .replace('#include <color_fragment>', `{
 bool tx=vTint.a>.985; vec3 c,n0; float gl=0.; mat3 B=mat3(normalize(vB0),normalize(vB1),normalize(vB2)); float sc=length(vB0);
 if(tx){ c=texture2D(tC,vUvS).rgb; vec3 q=texture2D(tM,vUvS).rgb; n0=texture2D(tN,vUvS).xyz*2.-1.; sAO=q.r; sRough=q.g; ${flesh ? 'gl=smoothstep(.80,.97,q.b); sGear=smoothstep(.605,.64,q.b); sThin=q.b*(1.-sGear); sMetal=smoothstep(.69,.73,q.b)*(1.-smoothstep(.77,.82,q.b));' : 'gl=smoothstep(.54,.90,q.b); sMetal=min(q.b*2.,1.)*step(q.b,.5); sThin=0.;'} }
 else { c=vTint.rgb*vTint.rgb*(vTint.rgb*.305+.682)+vTint.rgb*.0125; n0=vSN; sAO=1.; sRough=vTint.a/.95; sThin=0.; ${flesh ? 'sEye=step(vTint.a,.01);' : ''} sMetal=${flesh ? '0.' : '.7'}; }
 vec3 tw=abs(vSN); tw*=tw; tw*=tw; tw/=tw.x+tw.y+tw.z+1e-4; float dc=distance(cameraPosition,vWP); // two sizes of relief: the big one carries far, the small one is there when one stands before it
 for(int i=0;i<2;i++){ float f=i==0?uDet:uDet*7.3, k=uBump*(i==0?1.:.7*smoothstep(260.,40.,dc*f))${flesh ? '*(1.-.75*sGear)*(1.-sEye)' : ''}; if(k<.02) continue; vec3 tp=vRest*f+float(i)*.37, a=texture2D(tD,tp.zy).xyz, b=texture2D(tD,tp.xz).xyz, e=texture2D(tD,tp.xy).xyz; vec3 g=vec3(0.,a.y-.5,a.x-.5)*tw.x+vec3(b.x-.5,0.,b.y-.5)*tw.y+vec3(e.x-.5,e.y-.5,0.)*tw.z; float h=a.z*tw.x+b.z*tw.y+e.z*tw.z; k*=1.-gl; n0+=g*2.*k; c*=1.+(h-.5)*.9*k; sRough+=(.5-h)*.25*k; sAO*=clamp(1.-.5*k+.9*h*k,0.,1.); }
 float hurt=0.,rim=0.,heat=0.; for(int i=0;i<uWn;i++){ vec4 w=uW[i]; float r=max(w.w,1e-3); vec3 d=vRest-w.xyz; float l=length(d)/r; if(l>2.6) continue; l+=(vnoise3(vRest*2.6/r+w.xyz)-.5)*.75+(vnoise3(vRest*9./r)-.5)*.3; float k=smoothstep(1.,.78,l); hurt=max(hurt,k); rim=max(rim,smoothstep(2.3,.9,l)); heat+=uWh[i]*(smoothstep(.62,.95,l)*smoothstep(1.35,1.,l)*1.4+k*.35*vnoise3(vRest*14./r+uTime*.6)); n0+=normalize(d+1e-4)*(smoothstep(.98,1.12,l)*smoothstep(1.4,1.12,l)*.6-smoothstep(.4,.85,l)*smoothstep(1.12,.92,l)*1.2); }
 if(rim>0.){ float f=vnoise3(vRest*22./max(uDet*8.,1.)); c=mix(c,vec3(.014,.012,.011)+c*.08,rim*.88); sRough=mix(sRough,.88,rim*.8); sMetal*=1.-rim*.8; c=mix(c,vec3(.02+.05*f),hurt*.7); n0+=(vec3(f,vnoise3(vRest*31.),vnoise3(vRest*27.+3.))-.5)*hurt*1.3; gl*=1.-rim; sAO*=1.-.45*hurt; sThin*=1.-rim; }
 sN=normalize(B*n0); vec3 V=normalize(cameraPosition-vWP); float nv=saturate(dot(sN,V));
 ${flesh ? '' : `float ph=nv*2.6+vnoise3(vRest*uDet*.7)*1.3; vec3 pearl=.5+.5*cos(6.2831*(ph*.55+vec3(.0,.33,.67))); float dk=1.-rim; c=mix(c,c*(.45+1.5*pearl),uSheen*dk*(1.-gl)); // mother of pearl: the colour turns with the eye`}
 float fl=uPower>=.999?1.:step(vnoise(vec2(uTime*9.+floor(vRest.x*.7),floor(vRest.z*.7)+floor(uTime*3.)))*.98,uPower)*uPower; sEmit=uGlowCol*gl*uGlow*fl*uLampK*mix(1.,.55,uNight); if(gl>.5) c*=.35;
 sEmit+=(vec3(1.,.30,.05)*heat*7.+vec3(1.,.7,.35)*heat*heat*heat*5.)*step(0.,vWP.y); sEmit+=vec3(1.,.25,.05)*uHot*(.3+.7*vnoise3(vRest*3./max(sc,.01)));
 if(uAsh>0.){ float a=vnoise3(vRest*(4./${flesh ? '1.' : 'max(1./uDet,1.)'})) * .75+vnoise3(vRest*17.)*.25, k=uAsh*1.15-.08; if(a<k) discard; float e=smoothstep(k+.12,k,a); c=mix(c,vec3(.03),smoothstep(.0,.25,uAsh)*.85); sEmit+=vec3(.5,.95,1.)*e*22.; sMetal*=.2; }
 if(uIce>0.){ float q=smoothstep(.2,.7,vnoise3(vRest*3.)+uIce*.6)*uIce; c=mix(c,vec3(.95,.62,.22),q*.6); sRough=mix(sRough,.12,q); sMetal*=1.-q; sEmit+=vec3(1.,.55,.12)*q*pow(1.-nv,2.)*1.6; }
 if(vWP.y<0.) c*=downwell(vWP.y)*.35+.65; diffuseColor.rgb=c; float run=vnoise3(vec3(vWP.x*3.,vWP.y*.55+uTime*1.9,vWP.z*3.)); sFilm=clamp(max(uWet*(.55+.6*run),${flesh ? 'sEye>.5?1.:.22*(1.-sGear)' : '0.'}),0.,1.)*(1.-rim)*(vWP.y>0.?1.:0.); sRough=mix(sRough,sRough*.55,uWet*(vWP.y>0.?1.:0.)); ${flesh ? 'if(sEye>.5){ sRough=.10; sAO=.55+.45*nv; c*=.35+.65*nv; diffuseColor.rgb=c; }' : ''} }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(sRough,.08,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=saturate(sMetal);')
      .replace('#include <normal_fragment_begin>', 'float faceDirection=gl_FrontFacing?1.:-1.; vec3 normal=normalize((viewMatrix*vec4(sN,0.)).xyz)*faceDirection; vec3 nonPerturbedNormal=normal;')
      .replace('#include <normal_fragment_maps>', '').replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal=normal;').replace('#include <clearcoat_normal_fragment_maps>', '')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=sEmit;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n ${flesh ? 'material.clearcoat=sFilm;' : ''} if(vWP.y<0.) material.specularColor*=.25;`)
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse*=sAO*(vWP.y<0.?downwell(vWP.y)*.7:vec3(1.)); reflectedLight.indirectSpecular*=sAO*sAO*(vWP.y<0.?.12:1.); reflectedLight.directSpecular*=sAO; ${flesh ? 'clearcoatSpecularIndirect*=sAO*sAO;' : ''}`);
  };
  m.customProgramCacheKey = () => 'dw-alien2' + (flesh ? 'f' : 'h'); return m;
}
