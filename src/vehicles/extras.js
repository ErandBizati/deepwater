// Arrester hook of the jet and the wires it takes with it: a few thin bars, drawn only while a hook is down.
import * as THREE from 'three';
const N = 10, { hypot, min, max } = Math;
export class Extras {
  constructor(sys) { this.sys = sys; const g = new THREE.CylinderGeometry(1, 1, 1, 8, 1); g.rotateZ(-Math.PI / 2); g.translate(.5, 0, 0); this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x33353a, metalness: .8, roughness: .45 }), N); this.mesh.count = 0; this.mesh.visible = false; this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.M = new THREE.Matrix4(); this.a = [0, 0, 0]; this.b = [0, 0, 0]; }
  bar(a, b, r) { const n = this.mesh.count; if (n >= N) return; const O = this.sys.view.org, x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = hypot(x, y, z) || 1e-6, q = hypot(x, z) || 1e-6, E = this.M.elements; E[0] = x; E[1] = y; E[2] = z; E[3] = 0; E[4] = -x * y / l / q * r; E[5] = q / l * r; E[6] = -z * y / l / q * r; E[7] = 0; E[8] = -z / q * r; E[9] = 0; E[10] = x / q * r; E[11] = 0; E[12] = a[0] - O[0]; E[13] = a[1] - O[1]; E[14] = a[2] - O[2]; E[15] = 1; this.mesh.setMatrixAt(n, this.M); this.mesh.count = n + 1; }
  at(m, x, y, z, o) { o[0] = m[0] * x + m[4] * y + m[8] * z + m[12]; o[1] = m[1] * x + m[5] * y + m[9] * z + m[13]; o[2] = m[2] * x + m[6] * y + m[10] * z + m[14]; return o; }
  draw(list, dt) {
    const M = this.mesh; M.count = 0; for (const v of list) { if (!v.spec.hook) continue; v.hk = (v.hk || 0) + ((v.hook ? 1 : 0) - (v.hk || 0)) * min(1, dt * 4); if (v.hk < .02) continue; const a = this.at(v.matrix, -4.6, 1.42, 0, this.a), t = v.hk * .52, tip = this.at(v.matrix, -4.6 - Math.cos(t) * 2.35, max(.06, 1.42 - Math.sin(t) * 2.7), 0, this.b); this.bar(a, tip, .045); this.bar([tip[0] - .001, tip[1] - .05, tip[2]], [tip[0], tip[1] + .06, tip[2]], .075); const w = v.wireAt; if (w && w.body.alive) { const m = w.body.matrix; for (const e of w.ends) this.bar(this.at(m, e[0], e[1], e[2], [0, 0, 0]), tip, .02); } }
    M.visible = M.count > 0; if (M.count) M.instanceMatrix.needsUpdate = true;
  }
}
