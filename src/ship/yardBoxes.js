// Loose containers out of the yards, drawn with the very material and the very parts they had in their stack (city/material.js), so that nothing about them changes when they come loose: owner's name, rust, doors, corner fittings.
// One draw call. Each box rides on a matrix of its own in a small table, the way falling pieces of houses do; the shader is the city's, no other is built.
import * as THREE from 'three';
import { partMesh, partMaterial, STRIDE as S } from '../city/material.js';
import { matFromPose } from '../sim/math.js';
const BOXES = 200, PARTS = 9, M = new Float64Array(16), ZERO = [0, 0, 0];
const own = (c, m, tex) => { c.onBeforeCompile = (s, r) => { m.onBeforeCompile(s, r); s.uniforms.uBodyT = { value: tex }; }; c.customProgramCacheKey = () => m.customProgramCacheKey(); return c; }; // same program, another table
export class YardBoxes {
  constructor() { this.n = 0; this.was = []; this.now = []; this.mesh = null; }
  build() {
    this.data = new Float32Array(BOXES * PARTS * S); this.mats = new Float32Array((BOXES + 1) * 16); const t = this.tex = new THREE.DataTexture(this.mats, 4, BOXES + 1, THREE.RGBAFormat, THREE.FloatType), base = partMaterial(false, true, false), m = this.mesh = partMesh(0, this.data, 0, true, THREE.DynamicDrawUsage);
    t.needsUpdate = true; m.material = own(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: base.side }), base, t); m.customDepthMaterial = own(new THREE.MeshDepthMaterial({ side: base.side }), base.userData.depth, t); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.visible = false; m.name = 'yard-boxes'; return m;
  }
  begin() { this.n = 0; }
  add(o) { if (this.n < BOXES) this.now[this.n++] = o; }
  end(group) {
    const n = this.n, N = this.now, W = this.was; if (!n && !W.length) return; if (!this.mesh) group.add(this.build()); let same = W.length === n; for (let i = 0; i < n; i++) { if (N[i] !== W[i]) { same = false; W[i] = N[i]; } matFromPose(M, N[i].pos, N[i].quat, ZERO); this.mats.set(M, (i + 1) * 16); } W.length = n; N.length = n; const m = this.mesh; m.visible = n > 0; if (!n) return;
    this.tex.needsUpdate = true; if (same) return; const a = this.data; let k = 0;
    for (let i = 0; i < n; i++) { const L = N[i].rows, c = L[0]; for (const q of L) { a[k] = q[1] - c[1]; a[k + 1] = q[2] - c[2]; a[k + 2] = q[3] - c[3]; a[k + 3] = q[17]; a[k + 4] = q[4]; a[k + 5] = q[5]; a[k + 6] = q[6]; a[k + 7] = q[13]; a[k + 8] = q[7]; a[k + 9] = q[8]; a[k + 10] = q[12]; a[k + 11] = q[14]; a[k + 12] = q[9]; a[k + 13] = q[10]; a[k + 14] = q[11]; a[k + 15] = i + 1; a[k + 16] = q[15]; a[k + 17] = q[16]; a[k + 18] = 0; a[k + 19] = q[18]; k += S; } }
    m.geometry.instanceCount = k / S; const b = m.userData.ib; b.clearUpdateRanges(); b.addUpdateRange(0, k); b.needsUpdate = true;
  }
  dispose() { if (!this.mesh) return; this.mesh.geometry.dispose(); this.tex.dispose(); this.mesh.material.dispose(); this.mesh.customDepthMaterial.dispose(); }
}
