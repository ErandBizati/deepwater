// Start-up bake of the particle flipbooks. Every tile is a ray-marched procedural puff storing light transport from
// six directions ("six-way lighting"), so billboards can be relit by any light and read as volumes.
//   A = light arriving from sprite +x, +y, +z(viewer), alpha   B = from -x, -y, -z(behind), heat
// All channels are premultiplied by alpha. 8 x 8 tiles: rows 0-3 smoke (2 variants x 16 frames), rows 4-7 spray (2 x 16).
import * as THREE from 'three';
const VS = 'out vec2 vUv; void main(){vUv=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
const NOISE_FS = /* glsl */`precision highp float; in vec2 vUv; out vec4 o; uniform float uZ;
float h1(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
vec3 h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
float vn(vec3 p,float P){p*=P;vec3 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
 #define H(a,b,c) h1(mod(i+vec3(a,b,c),P)+P*7.)
 return mix(mix(mix(H(0,0,0),H(1,0,0),f.x),mix(H(0,1,0),H(1,1,0),f.x),f.y),mix(mix(H(0,0,1),H(1,0,1),f.x),mix(H(0,1,1),H(1,1,1),f.x),f.y),f.z);}
float wo(vec3 p,float P){p*=P;vec3 i=floor(p),f=fract(p);float m=1.;for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){
 vec3 g=vec3(x,y,z);vec3 d=g+h3(mod(i+g,P)+P*3.)-f;m=min(m,dot(d,d));}return 1.-sqrt(m);}
float gn(vec3 p,float P){p*=P;vec3 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
 #define G(a,b,c) dot(normalize(h3(mod(i+vec3(a,b,c),P)+P*5.)*2.-1.),f-vec3(a,b,c))
 return mix(mix(mix(G(0,0,0),G(1,0,0),u.x),mix(G(0,1,0),G(1,1,0),u.x),u.y),mix(mix(G(0,0,1),G(1,0,1),u.x),mix(G(0,1,1),G(1,1,1),u.x),u.y),u.z);}
void main(){vec3 p=vec3(vUv,uZ);
 float a=vn(p,4.)*.5+vn(p,8.)*.25+vn(p,16.)*.15+vn(p,32.)*.1;
 float b=wo(p,4.)*.62+wo(p,8.)*.26+wo(p,16.)*.12;
 float c=wo(p,9.)*.6+wo(p,18.)*.4;
 float r=(1.-abs(gn(p,5.))*2.6)*.6+(1.-abs(gn(p,11.))*2.6)*.4;
 o=vec4(a,b,c,r);}`;
const TILE_FS = /* glsl */`precision highp float; precision highp sampler3D; in vec2 vUv;
layout(location=0) out vec4 oA; layout(location=1) out vec4 oB; uniform sampler3D uN;
float gF,gV,gS,gL;
float dens(vec3 p){
  float r=length(p); if(r>.98) return 0.;
  vec3 off=vec3(gV*.37,gV*.71,gF*.16);
  if(gS<.5){
    vec3 w=textureLod(uN,p*.22+off.zxy,0.).rgb-.5; vec3 q=p*(1.-.18*gF)+w*(.18+.25*gF);
    float n=textureLod(uN,q*.27+off,0.).g, n2=textureLod(uN,q*.62+off.yzx,0.).g, n3=gL>.5?.5:textureLod(uN,q*1.3+off.zxy,0.).b;
    float d=.60-r+(n-.52)*(1.15+.35*gF)+(n2-.5)*(.42+.2*gF)+(n3-.5)*.13;
    float wz=gF*gF; d+=wz*(textureLod(uN,p*.4+off.yxz,0.).r-.55)*2.6;   // old smoke opens into wisps
    return smoothstep(0.,.17+.7*wz,d)*smoothstep(.98,.8,r);
  }
  const mat3 M1=mat3(.36,.48,-.8,-.8,.6,0.,.48,.64,.6);
  vec3 dir=p/max(r,.05); float rr=r*(1.-.25*gF);
  vec3 q=M1*(dir*.34+p*(.22-.05*gF));                              // radial fingers
  float n=textureLod(uN,q*.95+off,0.).a, n2=textureLod(uN,M1*p*.55+off.yzx,0.).a, n4=textureLod(uN,p.zxy*.3+off,0.).r;
  float d=.36-rr*.8+(n-.6)*1.05+(n2-.6)*.55+(n4-.5)*1.9;
  if(gL>.5) return smoothstep(0.,.55,d)*.9*smoothstep(.96,.7,r);
  float n3=textureLod(uN,M1*(M1*p)*1.35+off.zxy,0.).b;
  float body=smoothstep(0.,.55,d), sp=smoothstep(.62,.8,n3)*smoothstep(-.45,.05,d)*1.3; // droplet clusters thrown clear of the body
  return (body*(.3+1.2*n3)+sp)*smoothstep(.96,.7,r);
}
float lt(vec3 p,vec3 d,float s){float o=0.;for(int i=0;i<4;i++){float t=.06+float(i)*float(i)*.045+float(i)*.06;o+=dens(p+d*t)*(.08+float(i)*.075);}return exp(-o*s);}
void main(){
  vec2 g=vUv*8.; vec2 c=floor(g); vec2 uv=(fract(g)*2.-1.)*1.02; float id=c.y*8.+c.x;
  gS=step(32.,id); id=mod(id,32.); gV=floor(id/16.)+gS*2.+1.; gF=mod(id,16.)/15.;
  float sig=gS<.5?mix(11.,1.7,gF*gF):5.2, ls=gS<.5?7.5:5.5;
  float T=1.; vec3 P=vec3(0.),N=vec3(0.); float heat=0.; const int M=26; float dz=2./float(M);
  if(dot(uv,uv)<.97) for(int i=0;i<M;i++){
    vec3 p=vec3(uv,1.-(float(i)+.5)*dz); gL=0.; float d=dens(p); gL=1.;
    if(d>.004&&T>.025){
      float a=1.-exp(-d*sig*dz*2.); float w=T*a;
      for(int j=0;j<6;j++){int k=j%3; vec3 e=vec3(k==0,k==1,k==2); float g=j<3?1.:-1., l=w*lt(p,e*g,ls); if(j<3) P+=e*l; else N+=e*l;}
      float h=textureLod(uN,p*.2+vec3(gV*.13,gF*.13,.4),0.).a*.62+textureLod(uN,p*.5+vec3(.2,gV*.3,gF*.2),0.).r*.5;
      heat+=w*smoothstep(.32,.98,h); T*=1.-a;
    }
  }
  oA=vec4(P,1.-T); oB=vec4(N,heat);
}`;
/** old: an atlas from before a lost graphics context; it is filled again in place, so every material that holds its textures goes on working. */
export function bakeAtlas(renderer, old = null) {
  const saved = renderer.getRenderTarget(), auto = renderer.autoClear;
  const cam = new THREE.Camera(), sc = new THREE.Scene();
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mk = (fs, uniforms) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
  const n = 64, n3 = old?.noiseRT || new THREE.WebGL3DRenderTarget(n, n, n, { depthBuffer: false });
  Object.assign(n3.texture, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
  const mN = mk(NOISE_FS, { uZ: { value: 0 } }), mesh = new THREE.Mesh(geo, mN); mesh.frustumCulled = false; sc.add(mesh);
  renderer.autoClear = false;
  for (let z = 0; z < n; z++) { mN.uniforms.uZ.value = (z + .5) / n; mN.uniformsNeedUpdate = true; renderer.setRenderTarget(n3, z); renderer.render(sc, cam); }
  const S = 2048, rt = old || new THREE.WebGLRenderTarget(S, S, { count: 2, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const mT = mk(TILE_FS, { uN: { value: n3.texture } }); mesh.material = mT;
  rt.scissorTest = true;
  for (let r = 0; r < 8; r++) {                                 // strips keep each GPU submission short
    rt.scissor.set(0, r * S / 8, S, S / 8);
    renderer.setRenderTarget(rt); renderer.render(sc, cam);
  }
  renderer.setRenderTarget(saved); renderer.autoClear = auto;
  geo.dispose(); mN.dispose(); mT.dispose(); if (!old) { rt.noise = n3.texture; rt.noiseRT = n3; rt.addEventListener('dispose', () => n3.dispose()); } // the noise volume stays: explosion clouds are carved with it
  return rt;
}
