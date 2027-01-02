// The light of the headlamps on the road: one flat patch per car, drawn additively. No real lights, so no shader has to be rebuilt when a car appears.
import * as THREE from 'three';
const N = 24;
export class Beams {
  constructor(u) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -1, 1, 0, -1, 1, 0, 1, 0, 0, 1], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); this.a = new THREE.InstancedBufferAttribute(new Float32Array(N), 1); g.setAttribute('aK', this.a);
    this.mat = new THREE.ShaderMaterial({ uniforms: { uNight: u.uNight }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, vertexShader: 'attribute float aK; varying vec2 v; varying float k; void main(){ v=position.xz; k=aK; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }', fragmentShader: 'uniform float uNight; varying vec2 v; varying float k; void main(){ float x=v.x*24., z=v.y*7.; float s=0.; for(int i=0;i<2;i++){ float o=(i==0?-.62:.62), w=.42+x*.17; float d=(z-o)/w; s+=exp(-d*d)*.5; } float a=smoothstep(.0,3.2,x)*exp(-x*.11)*(1.-smoothstep(15.,23.5,x))*(1.-smoothstep(.7,1.,abs(v.y))); gl_FragColor=vec4(vec3(1.,.93,.78)*s*a*k*uNight*.13,1.); }' });
    const m = this.mesh = new THREE.InstancedMesh(g, this.mat, N); m.count = 0; m.frustumCulled = false; m.renderOrder = 1; this.M = new THREE.Matrix4();
  }
  draw(list, cam, org, night, me) {
    const m = this.mesh; let n = 0; if (night > .15) for (const v of list) { if (n >= N) break; if (v.dead || v.engine <= .03 || v.spec.cls !== 'car' && v.spec.cls !== 'bike' || !(v.lamps || v.rail) || !v.on) continue; const p = v.matrix, D = Math.hypot(p[12] - cam.x, p[14] - cam.z); if (D > 190 || p[5] < .6) continue; const E = this.M.elements, w = v.spec.cls === 'bike' ? 3.6 : 7, x = v.spec.L / 2 - .1; E[0] = p[0] * 24; E[1] = p[1] * 24; E[2] = p[2] * 24; E[4] = p[4]; E[5] = p[5]; E[6] = p[6]; E[8] = p[8] * w; E[9] = p[9] * w; E[10] = p[10] * w; const h = .16 + D * .0012; E[12] = p[12] + p[0] * x + p[4] * h - org[0]; E[13] = p[13] + p[1] * x + p[5] * h - org[1]; E[14] = p[14] + p[2] * x + p[6] * h - org[2]; m.setMatrixAt(n, this.M); this.a.array[n] = (1 - Math.max(0, D - 130) / 60) * (v === me ? 1 : .8); n++; }
    m.count = n; m.visible = n > 0; if (n) { m.instanceMatrix.needsUpdate = true; this.a.needsUpdate = true; }
  }
}
