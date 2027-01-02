// The shadow of a ship as wide as a town: its outline goes into the shadow map of the clouds, which land, sea and city read anyway. Nothing is drawn while no mothership is there.
import * as THREE from 'three';
const N = 4;
export class Shade {
  constructor(G) {
    this.G = G; this.list = []; this.on = false; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.u = { uWin: { value: new THREE.Vector4() }, uS: { value: Array.from({ length: N }, () => new THREE.Vector4()) } };
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ name: 'dw-alien-shade', glslVersion: THREE.GLSL3, uniforms: this.u, depthTest: false, depthWrite: false, toneMapped: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
      vertexShader: 'in vec3 position; out vec2 v; void main(){ v=position.xy*.5; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `precision highp float; in vec2 v; uniform vec4 uWin,uS[${N}]; out vec4 o; void main(){ vec2 p=uWin.xy+v*uWin.z; float k=1.; for(int i=0;i<${N};i++) if(uS[i].w>0.){ float r=length(p-uS[i].xy)/uS[i].z; k*=1.-uS[i].w*smoothstep(1.08,.80,r); } o=vec4(k); }` }));
    this.mesh.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.mesh); this.cam = new THREE.Camera();
    const C = G.sky?.clouds; if (C?.renderShadow && C.shadowRT) { const draw = C.renderShadow; C.renderShadow = (...a) => { draw.apply(C, a); if (this.on) this.stamp(C); }; }
  }
  /** ships: craft; those wider than 100 m count. */
  set(ships) { const L = this.list; L.length = 0; for (const c of ships) if (c.kind === 'mothership' && !c.gone && !c.rest && L.length < N) L.push(c); this.on = L.length > 0; }
  stamp(C) {
    const r = this.G.renderer, d = C.keyDir?.value, S = this.u.uS.value; if (!d) return; this.u.uWin.value.copy(C.shadowUniforms.uCloudShadowWin.value);
    for (let i = 0; i < N; i++) { const c = this.list[i]; if (!c) { S[i].w = 0; continue; } const p = c.rpos || c.pos, k = p[1] / Math.max(d.y, .16); S[i].set(p[0] - d.x * k, p[2] - d.z * k, c.r, .86); }
    const t = r.getRenderTarget(), a = r.autoClear; r.autoClear = false; r.setRenderTarget(C.shadowRT); r.render(this.scene, this.cam); r.setRenderTarget(t); r.autoClear = a;
  }
  clear() { this.list.length = 0; this.on = false; }
}
