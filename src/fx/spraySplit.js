// The spray of fx/water.js drawn in two halves around something that fills the air: what flies behind it before it, what flies near the camera after it.
// Same buffers, same uniforms, same shaders; only the last line weighs each pixel by its distance. Off, the original meshes draw as ever.
import * as THREE from 'three';
export class SpraySplit {
  constructor(G, group) {
    this.src = G.waterFx?.meshes || []; this.on = false; this.pairs = this.src.map((m, i) => [0, 1].map(front => {
      const cut = { value: new THREE.Vector3(1, 2, 1 - front) }, a = m.material, at = a.fragmentShader.lastIndexOf('void main()'), n = new THREE.ShaderMaterial(); // not clone(): that would copy the uniforms, and they shall stay shared
      for (const k of ['glslVersion', 'transparent', 'depthWrite', 'side', 'blending', 'blendEquation', 'blendSrc', 'blendDst', 'blendSrcAlpha', 'blendDstAlpha', 'vertexShader']) n[k] = a[k]; n.userData.noOcclusion = a.fragmentShader.includes('dwOcc'); n.uniforms = { ...a.uniforms, uCut: cut }; n.fragmentShader = a.fragmentShader.slice(0, at) + 'void main0()' + a.fragmentShader.slice(at + 11) + '\nuniform vec3 uCut;\nvoid main(){ float w=smoothstep(uCut.x,uCut.y,1./gl_FragCoord.w); w=mix(1.-w,w,uCut.z); if(w<.004) discard; main0(); o*=w; }';
      const o = new THREE.Mesh(m.geometry, n); o.frustumCulled = false; o.visible = false; o.renderOrder = front ? 23.5 + i : 12 + i * .1; group.add(o); return { o, cut: cut.value }; }));
  }
  /** near, far: metres in front of the camera between which the spray passes from "in front" to "behind"; null: off. */
  set(near, far) {
    const on = near !== null; if (on !== this.on) { this.on = on; for (const m of this.src) m.layers.mask = on ? 0 : 1; }
    this.pairs.forEach((p, i) => { for (const { o, cut } of p) { o.visible = on && this.src[i].visible; if (on) { cut.x = near; cut.y = Math.max(far, near + .5); } } });
  }
}
