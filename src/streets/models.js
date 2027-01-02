// Stretcher and street barrier, built once from rounded parts with their colours in the vertices. Metres; x forward, y up, the stretcher's origin where the body lies.
import * as THREE from 'three';
const { PI, cos, sin, min, hypot } = Math, STEEL = [.50, .51, .53], DARK = [.028, .028, .03], RED = [.58, .028, .018], WHITE = [.74, .74, .72], MAT = [.045, .075, .12], SHEET = [.66, .69, .70], BELT = [.55, .22, .02], YELLOW = [.72, .48, .02];
class Build {
  constructor() { this.p = []; this.n = []; this.c = []; }
  add(g, col, at = [0, 0, 0], rot = null) { if (rot) { g.rotateX(rot[0] || 0); g.rotateY(rot[1] || 0); g.rotateZ(rot[2] || 0); } g.translate(...at); const q = g.index ? g.toNonIndexed() : g, P = q.attributes.position.array, N = q.attributes.normal.array; for (let i = 0; i < P.length; i++) { this.p.push(P[i]); this.n.push(N[i]); } for (let i = 0; i < P.length / 3; i++) { const c = typeof col === 'function' ? col(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]) : col; this.c.push(...c); } return this; }
  /** Box with rounded edges, r = radius. */
  box(sx, sy, sz, r, col, at, rot) { const k = 3, g = new THREE.BoxGeometry(sx, sy, sz, min(24, 2 * k + Math.ceil(sx / .12)), 2 * k, 2 * k), P = g.attributes.position, N = g.attributes.normal, h = [sx / 2, sy / 2, sz / 2]; r = min(r, ...h.map(v => v * .98)); for (let i = 0; i < P.count; i++) { const v = [P.getX(i), P.getY(i), P.getZ(i)], c = v.map((a, e) => Math.max(-(h[e] - r), Math.min(h[e] - r, a))), d = v.map((a, e) => a - c[e]), l = hypot(...d); if (l > 1e-6) { P.setXYZ(i, c[0] + d[0] / l * r, c[1] + d[1] / l * r, c[2] + d[2] / l * r); N.setXYZ(i, d[0] / l, d[1] / l, d[2] / l); } } return this.add(g, col, at, rot); }
  /** Bent tube through points. */
  tube(pts, r, col, seg = 5, round = 9) { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'catmullrom', .25); this.add(new THREE.TubeGeometry(c, (pts.length - 1) * seg, r, round, false), col); for (const e of [0, 1]) { const q = c.getPoint(e); this.add(new THREE.SphereGeometry(r, round, 5), col, [q.x, q.y, q.z]); } return this; }
  wheel(x, y, z, r) { this.add(new THREE.TorusGeometry(r * .78, r * .24, 8, 18), DARK, [x, y, z]); return this.add(new THREE.CylinderGeometry(r * .6, r * .6, .014, 14).rotateX(PI / 2), STEEL, [x, y, z]); }
  done() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.computeBoundingSphere(); return g; }
}
/** Folded carrying stretcher: two rails with rubber grips, cross tubes, legs folded under it, mattress, pillow, two belts. */
export function stretcher() {
  const b = new Build(); for (const s of [-1, 1]) { b.tube([[-1.18, -.075, s * .285], [-.9, -.085, s * .285], [0, -.085, s * .285], [.9, -.085, s * .285], [1.18, -.075, s * .285]], .016, STEEL); for (const e of [-1, 1]) b.tube([[e * 1.0, -.081, s * .285], [e * 1.19, -.074, s * .285]], .021, DARK, 3); b.tube([[-.62, -.10, s * .25], [-.1, -.135, s * .25], [.55, -.135, s * .25]], .011, STEEL); b.wheel(-.62, -.13, s * .25, .05); b.wheel(.6, -.13, s * .25, .05); }
  for (const x of [-.86, -.3, .3, .86]) b.tube([[x, -.09, -.285], [x, -.10, 0], [x, -.09, .285]], .012, STEEL); b.box(1.86, .055, .5, .026, MAT, [0, -.045, 0]); b.box(1.5, .016, .505, .008, SHEET, [.16, -.016, 0]); b.box(.30, .07, .40, .034, SHEET, [-.74, .012, 0] /* they lie with the head to the back */);
  for (const x of [-.42, .22]) { b.box(.052, .010, .53, .004, BELT, [x, -.004, 0]); for (const s of [-1, 1]) b.box(.052, .095, .010, .004, BELT, [x, -.045, s * .262]); b.box(.07, .016, .05, .006, STEEL, [x, .005, .19]); } return b.done();
}
/** Folding barrier of the police: two trestles, two boards with slanting red and white, reflectors, a lamp on one end. */
export function barrier() {
  const b = new Build(), stripe = (x, y) => (Math.floor((x + y * .9) / .19 + 40) & 1 ? RED : WHITE); for (const s of [-1, 1]) { for (const f of [-1, 1]) { b.tube([[s * .86, .985, f * .02], [s * .87, .5, f * .15], [s * .88, .022, f * .29]], .0155, STEEL, 4); b.box(.05, .03, .075, .012, DARK, [s * .88, .015, f * .292]); } b.tube([[s * .872, .3, -.21], [s * .872, .3, .21]], .009, STEEL, 2); }
  for (const [y, h] of [[.88, .19], [.55, .15]]) { const g = new THREE.BoxGeometry(2.16, h, .024, 72, 5, 1); b.add(g, (x, Y) => stripe(x, Y), [0, y, 0]); for (const e of [-1, 1]) b.box(.02, h + .012, .032, .006, STEEL, [e * 1.085, y, 0]); for (const s of [-1, 1]) for (const f of [-1, 1]) b.add(new THREE.CylinderGeometry(.017, .017, .008, 10).rotateX(PI / 2), STEEL, [s * .865, y, f * .016]); }
  b.box(.15, .10, .075, .022, DARK, [.86, 1.045, 0]); b.add(new THREE.SphereGeometry(.062, 14, 9, 0, 2 * PI, 0, PI * .55), YELLOW, [.86, 1.09, 0]); return b.done();
}
void cos; void sin;
