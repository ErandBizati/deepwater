// "Tern": our own plain mannequin, worn until src/people/avatar/avatar.js exists. Same API: group, bones[], setPose(q, p), dispose().
import * as THREE from 'three'; import { NAMES, NB, PARENT, OFFSET, REST_LQ, INDEX as I, SEGMENTS, LENGTH } from './rig.js';
export class StandIn {
  constructor({ look = {} } = {}) {
    this.group = new THREE.Group(); this.bones = NAMES.map((n, i) => { const b = new THREE.Object3D(); b.name = n; b.position.fromArray(OFFSET, i * 3); b.quaternion.fromArray(REST_LQ, i * 4); return b; }); this.bones.forEach((b, i) => (PARENT[i] < 0 ? this.group : this.bones[PARENT[i]]).add(b));
    const M = (color, roughness) => new THREE.MeshStandardMaterial({ color, roughness }), m = this.mats = { cloth: M(look.top ?? 0x3f6b5c, .85), leg: M(look.legs ?? 0x33383f, .9), skin: M(look.skin ?? 0xa9785a, .6), shoe: M(0x1d1f22, .6), mark: M(0xd98a2b, .5) }; this.geos = [];
    const put = (b, g, mat, x = 0, y = 0, z = 0) => { this.geos.push(g); const o = new THREE.Mesh(g, mat); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; this.bones[b].add(o); return o; };
    for (const s of SEGMENTS) { const n = s.name.replace(/[LR]$/, ''), L = Math.max(.01, s.to - s.from); if (n === 'foot' || n === 'toe' || n === 'hand' || n === 'head') continue; const trunk = /hips|spine/.test(n), mat = /thigh|shin|hips/.test(n) ? m.leg : /neck|forearm/.test(n) ? m.skin : m.cloth, o = put(s.bone, new THREE.CapsuleGeometry(s.radius, trunk ? L * .6 : L, 5, 14), mat, 0, (s.from + s.to) / 2); if (trunk) o.scale.set(n === 'spine3' ? 1.28 : 1.16, 1, .8); }
    put(I.head, new THREE.SphereGeometry(.1, 18, 14), m.skin, 0, .09, .01).scale.set(.78, 1.12, .95); put(I.head, new THREE.BoxGeometry(.1, .018, .02), m.mark, 0, .1, .1); put(I.spine3, new THREE.BoxGeometry(.2, .03, .02), m.mark, 0, .1, .118); // the marks show where the face and chest point
    for (const s of ['L', 'R']) { put(I['foot' + s], new THREE.BoxGeometry(.088, .2, .07), m.shoe, 0, .045, .012); put(I['toe' + s], new THREE.BoxGeometry(.084, .075, .04), m.shoe, 0, .034, .002); put(I['hand' + s], new THREE.BoxGeometry(.03, .095, .082).rotateY(Math.PI / 2), m.skin, 0, .05, 0); for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) for (let k = 1; k < 4; k++) { const b = I[f + k + s]; put(b, new THREE.CapsuleGeometry(.0085, LENGTH[b] * .8, 3, 6), m.skin, 0, LENGTH[b] / 2); } }
  }
  setPose(q, p) { const B = this.bones; for (let i = 0; i < NB; i++) B[i].quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]); B[0].position.set(p[0], p[1], p[2]); }
  /** Hang something on a bone, as the avatar does. */
  attach(bone, o) { this.bones[I[bone]].add(o); return o; }
  setWet() {} dispose() { for (const g of this.geos) g.dispose(); for (const k in this.mats) this.mats[k].dispose(); this.group.removeFromParent(); }
}
