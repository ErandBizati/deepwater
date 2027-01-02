// What one sees of a boarding: planks from rail to rail, hooks on the lines, crates and sacks on the shoulder or on deck, powder kegs with a burning fuse. Instanced, no allocation per frame. Our own shapes.
import * as THREE from 'three';
import { M as MT } from '../ship/mesher.js';
import { toWorld } from '../sim/math.js';
const M = new THREE.Matrix4(), B = new THREE.Matrix4(), L = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0), a3 = [0, 0, 0], ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const WOOD = [.23, .135, .065], PALE = [.36, .24, .13], IRON = [.05, .05, .055];
export const PLANK = 10.5;
const SHAPES = {
  plank: [10, m => { m.set(MT.PAINT, PALE); for (const z of [-.2, 0, .2]) m.box(PLANK / 2, 0, z, PLANK, .055, .19); m.set(MT.PAINT, WOOD); for (let x = .5; x < PLANK; x += .95) m.box(x, .045, 0, .07, .035, .6); m.set(MT.PAINT, IRON); for (const z of [-.24, .24]) m.box(.05, -.1, z, .06, .22, .05); }],
  hook: [40, m => { m.set(MT.PAINT, IRON); m.cyl([-.34, 0, 0], [.02, 0, 0], .02, .016, 8); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a); m.sweep([[0, 0, 0], [.09, c * .07, s * .07], [.07, c * .16, s * .16], [-.03, c * .21, s * .21], [-.12, c * .2, s * .2]], [.016, .016, .014, .011, .003], 6); } }],
  crate: [48, m => { m.set(MT.PAINT, PALE); m.box(0, .19, 0, .4, .34, .5); m.set(MT.PAINT, WOOD); for (const y of [.04, .34]) for (const z of [-.24, .24]) m.box(0, y, z, .44, .06, .05); for (const x of [-.2, .2]) for (const z of [-.24, .24]) m.box(x, .19, z, .05, .36, .05); }],
  sack: [48, m => { m.set(MT.PAINT, [.33, .27, .17]); m.lathe([[.01, 0], [.16, .01], [.22, .1], [.21, .24], [.13, .36], [.05, .41], [.09, .47], [.01, .47]], 14); m.set(MT.PAINT, [.2, .13, .06]); m.cyl([0, .39, 0], [0, .42, 0], .062, .062, 10); }],
  coffer: [48, m => { m.set(MT.PAINT, WOOD); m.box(0, .13, 0, .34, .24, .5); m.cyl([0, .25, -.25], [0, .25, .25], .17, .17, 14); m.set(MT.PAINT, [.4, .27, .08]); for (const z of [-.19, 0, .19]) { m.cyl([0, .25, z - .02], [0, .25, z + .02], .178, .178, 14); m.box(.172, .13, z, .015, .25, .04); } }],
  // a fog nozzle with a pistol grip: the frame of a hand weapon, +x where the water goes
  nozzle: [8, m => { m.set(MT.PAINT, [.34, .02, .015]); m.cyl([.03, .07, 0], [.2, .07, 0], .027, .024, 12); m.cyl([.21, .07, 0], [.31, .07, 0], .034, .046, 14); m.set(MT.PAINT, IRON); m.box(-.005, .0, 0, .032, .12, .03); m.cyl([.31, .07, 0], [.35, .07, 0], .049, .047, 14); m.sweep([[.08, .09, -.035], [.07, .14, -.03], [.07, .145, 0], [.07, .14, .03], [.08, .09, .035]], [.007, .007, .007, .007, .007], 6); m.set(MT.PAINT, [.42, .3, .1]); m.cyl([-.05, .07, 0], [.03, .07, 0], .036, .034, 12); }],
  // riser with a hand wheel, against the deckhouse; the hose is screwed on at (.17, .52, 0)
  hydrant: [8, m => { m.set(MT.PAINT, [.36, .02, .015]); m.cyl([0, 0, 0], [0, .72, 0], .045, .045, 12); m.cyl([0, 0, 0], [0, .03, 0], .1, .1, 12); m.cyl([0, .52, 0], [.12, .52, 0], .04, .04, 12); m.cyl([0, .72, 0], [0, .8, 0], .02, .02, 8); m.cyl([0, .8, 0], [0, .83, 0], .095, .095, 16); m.set(MT.PAINT, [.42, .3, .1]); m.cyl([.12, .52, 0], [.18, .52, 0], .05, .047, 12); }],
  keg: [12, m => { m.set(MT.PAINT, WOOD); m.lathe([[.01, 0], [.17, 0], [.215, .14], [.22, .27], [.215, .4], [.17, .54], [.01, .54]], 16); m.set(MT.PAINT, IRON); for (const y of [.1, .42]) m.cyl([0, y, 0], [0, y + .03, 0], .215, .218, 16); m.sweep([[0, .54, 0], [.03, .62, .01], [.08, .66, .02]], [.012, .01, .008], 5); }],
};
export const GOODS = ['crate', 'sack', 'coffer'];
export class BoardView {
  constructor(G, view) {
    this.G = G; this.view = view; this.k = {}; for (const id in SHAPES) { const [n, fn] = SHAPES[id], i = new THREE.InstancedMesh(view.shape(fn), view.mat, n); i.count = 0; i.visible = false; i.frustumCulled = false; i.castShadow = i.receiveShadow = true; i.matrixAutoUpdate = false; i.instanceMatrix.setUsage(THREE.DynamicDrawUsage); view.group.add(i); this.k[id] = i; this.k[id].n = 0; }
    (G.pipeline.warm ||= []).push(() => { this.warm = 3; });
  }
  put(id, m) { const k = this.k[id]; if (k.n < k.instanceMatrix.count) k.setMatrixAt(k.n++, m); }
  /** On a ship: p in her own metres. */
  on(id, v, b, p, yaw = 0) { if (!b?.alive) return; B.fromArray(b.matrix); Q.setFromAxisAngle(UP, yaw); L.compose(P.fromArray(p), Q, S); this.put(id, M.multiplyMatrices(B, L)); }
  at(id, p, yaw) { Q.setFromAxisAngle(UP, -yaw); this.put(id, M.compose(P.fromArray(p), Q, S)); }
  /** In the hand: f = { p, x, y, z } as hold.js writes it. */
  held(id, f) { M.makeBasis(X.fromArray(f.x), Y.fromArray(f.y), Z.fromArray(f.z)).setPosition(f.p[0], f.p[1], f.p[2]); this.put(id, M); }
  /** From a towards b, both in the world; k 0..1 = let down from upright. */
  along(id, a, b, k = 1) { X.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); if (k < 1) X.lerp(UP, (1 - k) * .93).normalize(); Z.crossVectors(X, UP); if (Z.lengthSq() < 1e-6) Z.set(0, 0, 1); Z.normalize(); Y.crossVectors(Z, X); M.makeBasis(X, Y, Z).setPosition(a[0], a[1], a[2]); this.put(id, M); }
  world(b, p, o = a3) { return toWorld(b.matrix, p[0], p[1], p[2], o); }
  begin() { for (const id in this.k) this.k[id].n = 0; }
  end() { const warm = this.warm > 0; if (warm) this.warm--; for (const id in this.k) { const k = this.k[id]; if (warm && !k.n) { k.setMatrixAt(0, ZERO); k.n = 1; } k.count = k.n; k.visible = k.n > 0; if (k.n) k.instanceMatrix.needsUpdate = true; } }
}
