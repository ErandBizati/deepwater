// Rock and coral geometry generators (the land plants are modelled, see leaves.js). Attributes: position, normal, uv, color = (tint / 2.5, branch weight), aFx = (height weight, flutter, phase, layer)
import * as THREE from 'three';
import { LY, rng } from './leaves.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export class Geo {
  constructor() { this.p = []; this.n = []; this.t = []; this.c = []; this.f = []; this.i = []; }
  v(p, n, u, v, c, w, fl, ph, l) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.t.push(u, v); this.c.push(c[0] / 2.5, c[1] / 2.5, c[2] / 2.5, 0); this.f.push(w, fl, ph, l); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); } quad(a, b, c, d) { this.i.push(a, b, c, b, d, c); }
  build() { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2)); g.setAttribute('color', new THREE.Uint8BufferAttribute(this.c.map(v => Math.min(255, v * 255)), 4, true)); g.setAttribute('aFx', new THREE.Float32BufferAttribute(this.f, 4)); g.setIndex(this.i); return g; }
  /** tube through points [{p,r,w}] */
  tube(pts, seg, layer, col, uvy = 1, fl = 0, ph = 0, flip = 0) {
    let prev = null, len = 0; const t = V(), a = V(), b = V(), n = V(), q = V();
    for (let k = 0; k < pts.length; k++) {
      t.subVectors(pts[Math.min(k + 1, pts.length - 1)].p, pts[Math.max(k - 1, 0)].p).normalize(); a.set(Math.abs(t.y) > .9 ? 1 : 0, Math.abs(t.y) > .9 ? 0 : 1, 0).cross(t).normalize(); b.crossVectors(t, a); if (k) len += pts[k].p.distanceTo(pts[k - 1].p); const row = [], cc = pts[k].c || col;
      for (let s = 0; s <= seg; s++) { const g = s / seg * Math.PI * 2; n.copy(a).multiplyScalar(Math.cos(g)).addScaledVector(b, Math.sin(g)); q.copy(pts[k].p).addScaledVector(n, pts[k].r); row.push(this.v(q, n, s / seg * (flip || 1), len * uvy, cc, pts[k].w || 0, fl * (k / pts.length), ph, layer)); }
      if (prev) for (let s = 0; s < seg; s++) this.quad(prev[s], prev[s + 1], row[s], row[s + 1]); prev = row;
    }
  }
  card(c, ux, uy, n0, n1, layer, col, w, fl, ph, centre) { // centre: canopy centre for bent normals
    const q = V(), n = V(), id = []; for (let k = 0; k < 4; k++) { const a = k & 1, b = k >> 1; q.copy(c).addScaledVector(ux, a - .5).addScaledVector(uy, b - .5); if (centre) n.subVectors(q, centre).normalize().multiplyScalar(.8).addScaledVector(n0, .2).normalize(); else n.copy(b ? n1 : n0); id.push(this.v(q, n, a, b, col, w, fl * (centre ? 1 : b), ph, layer)); } this.quad(id[0], id[1], id[2], id[3]);
  }
}
function blob(g, c, rad, sub, col, w, layer, squash = 1, disp) {
  const ico = new THREE.IcosahedronGeometry(1, sub), p = ico.attributes.position, v = V(), n = V(), m = new Map(), id = [];
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const key = v.toArray().map(q => Math.round(q * 1e3)).join(); let k = m.get(key); if (k === undefined) { const d = disp ? disp(v) : 1; n.copy(v); const q = v.clone().multiplyScalar(rad * d); q.y *= squash; q.add(c); k = g.v(q, n, Math.atan2(v.z, v.x) / 3.1416 * 2, v.y * 1.5, col, w, 0, 0, layer); m.set(key, k); } id.push(k); }
  for (let i = 0; i < id.length; i += 3) g.tri(id[i], id[i + 1], id[i + 2]);
}
/** recompute smooth normals (after displacement) */
function smooth(g) { const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); b.setIndex(g.i); b.computeVertexNormals(); g.n = Array.from(b.attributes.normal.array); return g; }
const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const n3 = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), s = t => t * t * (3 - 2 * t), a = s(x - i), b = s(y - j), c = s(z - k), L = (p, q, t) => p + (q - p) * t; return L(L(L(hash3(i, j, k), hash3(i + 1, j, k), a), L(hash3(i, j + 1, k), hash3(i + 1, j + 1, k), a), b), L(L(hash3(i, j, k + 1), hash3(i + 1, j, k + 1), a), L(hash3(i, j + 1, k + 1), hash3(i + 1, j + 1, k + 1), a), b), c); };
export function rock(seed, lod) { const g = new Geo(), r = rng(seed), pl = []; for (let i = 0; i < 9; i++) { const z = r() * 2 - 1, a = r() * 6.28, q = Math.sqrt(1 - z * z); pl.push([V(Math.cos(a) * q, z, Math.sin(a) * q), .62 + .3 * r()]); }
  blob(g, V(0, .1, 0), 1, [5, 2, 1][lod], [1, 1, 1], 0, seed < 13 ? LY.CORAL : LY.PLAIN, .68, v => { let d = 1.15; for (const [n, h] of pl) { const c = v.dot(n); if (c > .05) d = Math.min(d, h / c); } return d * (.84 + .3 * n3(v.x * 2.4 + seed, v.y * 2.4, v.z * 2.4)) + (lod < 1 ? .10 * n3(v.x * 8 + 9, v.y * 8, v.z * 8) - .05 : 0); }); return smooth(g); }
/** what is left standing of a broken trunk, 20 cm in radius: ragged fibres round a pale middle */
export function stump(seed, lod) { const g = new Geo(), r = rng(77), n = [13, 8, 5][lod], bark = [.95, .85, .72], pale = [2.1, 1.65, 1.05], top = []; for (let i = 0; i < n; i++) top.push(.30 + .38 * r() * r() + .1 * Math.sin(i * 1.7)); const ring = (R, y, c, up) => { const q = []; for (let i = 0; i <= n; i++) { const a = i / n * 6.2832, k = i % n; q.push(g.v(V(Math.cos(a) * R, y === null ? top[k] : y, Math.sin(a) * R), up ? V(0, 1, 0) : V(Math.cos(a), .1, Math.sin(a)), i / n * 2, (y === null ? top[k] : y) * 1.5, c, 0, 0, 0, LY.BARK)); } return q; };
  const a = ring(.27, -.2, bark), b = ring(.205, .18, bark), c = ring(.195, null, bark), d = ring(.17, null, pale, 1), m = g.v(V(.02, .24, 0), V(0, 1, 0), .5, .5, pale, 0, 0, 0, LY.BARK); for (let i = 0; i < n; i++) { g.quad(a[i], a[i + 1], b[i], b[i + 1]); g.quad(b[i], b[i + 1], c[i], c[i + 1]); g.quad(c[i], c[i + 1], d[i], d[i + 1]); g.tri(d[i], d[i + 1], m); } return g; }
export function coral(kind, seed, lod) {
  const g = new Geo(), r = rng(seed * 71 + 9);
  if (kind === 'brain') { blob(g, V(0, .12, 0), .62, [5, 3, 1][lod], [.95, .9, .8], 0, LY.CORAL, .72, v => 1 + .16 * n3(v.x * 2 + seed, v.y * 2, v.z * 2) + (lod < 1 ? .05 * Math.abs(Math.sin(9 * n3(v.x * 3.2 + 4, v.y * 3.2, v.z * 3.2))) : 0)); return smooth(g); }
  if (kind === 'mound') { for (let i = 0; i < (lod ? 4 : 9); i++) { const a = i * 2.4, q = .13 * Math.sqrt(i) * 1.6; blob(g, V(Math.cos(a) * q, .10 + .22 * (1 - q), Math.sin(a) * q), .24 + .14 * r(), lod ? 1 : 3, [.9 + .2 * r(), .9, .8], 0, LY.CORAL, 1.1, v => .9 + .25 * n3(v.x * 3 + i, v.y * 3, v.z * 3)); } return smooth(g); }
  if (kind === 'stag' || kind === 'elk') { const elk = kind === 'elk', go = (p, d, L, rad, n) => { const e = p.clone().addScaledVector(d, L); g.tube([{ p, r: rad, w: 0 }, { p: p.clone().lerp(e, .5).add(V((r() - .5) * .04, .02, (r() - .5) * .04)), r: rad * .85, w: 0 }, { p: e, r: n ? rad * .72 : rad * .3, w: 0, c: n ? undefined : [1.7, 1.6, 1.4] }], lod ? 3 : 5, LY.CORAL, [.85, .72, .5], 2); if (n) for (let i = 0; i < (elk ? 2 : 3); i++) { const q = d.clone().add(V((r() - .5) * 1.7, r() * (elk ? .25 : .7), (r() - .5) * 1.7)).normalize(); go(p.clone().lerp(e, elk ? 1 : .45 + .55 * r()), q, L * (.62 + .25 * r()), rad * .72, n - 1); } }; for (let i = 0; i < (elk ? 4 : 6); i++) { const a = i * 1.3 + r(); go(V(Math.cos(a) * .1, -.05, Math.sin(a) * .1), V(Math.cos(a) * .8, .8 + .4 * r(), Math.sin(a) * .8).normalize(), .34, elk ? .075 : .036, lod > 1 ? 1 : lod ? 2 : 3); } return g; }
  if (kind === 'sponge') { for (let i = 0; i < 6; i++) { const a = i * 2.4, q = .1 + .09 * i ** .6, h = .5 + .6 * r(), R = .07 + .03 * r(), b = V(Math.cos(a) * q, -.05, Math.sin(a) * q), t = b.clone().add(V(Math.cos(a) * .15, h, Math.sin(a) * .15)); g.tube([{ p: b, r: R * .75, w: 0 }, { p: b.clone().lerp(t, .5), r: R * 1.05, w: 0 }, { p: t, r: R * 1.1, w: 0 }, { p: t.clone().add(V(0, -.02, 0)), r: R * .7, w: 0, c: [.4, .3, .25] }, { p: t.clone().add(V(0, -.2, 0)), r: R * .5, w: 0, c: [.05, .04, .03] }], lod ? 5 : 9, LY.CORAL, [1, .85, .5], 1.5); } return g; }
  if (kind === 'fan') { for (let i = 0; i < 2; i++) { const a = r() * 3 + i, s = V(Math.cos(a), 0, Math.sin(a)), n = V(-s.z, 0, s.x), z = 1.05 - .35 * i; g.card(V(.18 * i, z * .47, .1 * i), s.clone().multiplyScalar(z), V(0, z, 0), n, n, LY.SEAFAN, [1, 1, 1], .25, .8, r()); } return g; }
  for (let i = 0; i < (lod ? 7 : 16); i++) { const a = i * 2.4, q = .05 + .1 * r(), h = .7 + .7 * r(), pts = []; for (let k = 0; k <= 4; k++) { const t = k / 4; pts.push({ p: V(Math.cos(a) * (q + .3 * Math.sin(t * 1.6)), h * t - .05, Math.sin(a) * (q + .3 * Math.sin(t * 1.6))), r: .022 - .008 * t, w: t * .5 }); } g.tube(pts, lod ? 3 : 4, LY.CORAL, [.62, .45, .62], 2, 1.6, r()); } return g; // gorgonian rods
}
