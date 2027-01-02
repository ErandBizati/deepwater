// Blast holes in streets and pavements: digs the land, tips broken slabs around the rim and leaves cut pipes in the walls of the hole. Two draws at most, nothing per frame.
import * as THREE from 'three';
import { partMesh, STRIDE as S } from './material.js'; import { K } from './kit.js'; import { roadAt, blockAt, groundY } from '../world/plan.js';
const NB = 720, NC = 260, rr = (a, b) => a + Math.random() * (b - a), Q = new THREE.Quaternion(), P = new THREE.Quaternion(), A = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const paved = (x, z) => { if (roadAt(x, z)) return 'road'; const b = blockAt(x, z); return b && b.surface === 'paved' ? 'walk' : null; };
export class Craters {
  constructor(city) { this.city = city; this.group = new THREE.Group(); this.list = []; this.p = [[0, NB], [1, NC]].map(([sh, cap]) => { const data = new Float32Array(cap * S), m = partMesh(sh, data, 0, false, THREE.DynamicDrawUsage, true); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.visible = false; this.group.add(m); return { data, m, n: 0, at: 0, cap }; }); }
  put(sh, x, y, z, sx, sy, sz, q, kind, col) { const p = this.p[sh], i = p.at; p.at = (i + 1) % p.cap; p.n = Math.max(p.n, i + 1); p.data.set([x, y, z, 0, sx, sy, sz, 1, kind, K.RAW, i % 89, 1, ...col, 0, q.x, q.y, q.z, q.w], i * S); p.dirty = true; return i; }
  /** Takes a piece away again, if its place still holds it. */
  drop(sh, i, x) { const p = this.p[sh]; if (p.data[i * S] !== Math.fround(x)) return; p.data[i * S + 4] = 0; p.dirty = true; }
  /** An explosion of blast radius R at pos. Returns the radius of the hole, 0 = none. */
  blast(pos, R) {
    const T = this.city.G.terrain, [x, y, z] = pos; if (!T?.crater || R < 3) return 0; const kind = paved(x, z); if (!kind) return 0; const g = T.heightAt(x, z), up = Math.max(0, y - g), full = Math.min(8, 1 + R * .42), r = full * (1 - up / (full * 1.1 + .6)); if (Math.abs(g - groundY(x, z)) > 1.5 || r < 1.2 || this.city.buildingAt(x, z)) return 0;
    for (const c of this.list) if (Math.hypot(c.x - x, c.z - z) < c.r * .5 && c.r > r * .8) return 0; // the same hole again
    if (!T.crater(x, z, r, { depth: r * .36, soot: .7 })) return 0; this.list.push({ x, z, r }); if (this.list.length > 60) this.list.shift();
    const n = Math.min(34, Math.round(6 + r * 4)); for (let i = 0; i < n; i++) { const a = (i + rr(-.35, .35)) / n * 6.2832, d = r * rr(.78, 1.22), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (!paved(px, pz)) continue; const inner = d < r, tilt = inner ? rr(-.75, -.2) : rr(.08, .42), s = rr(.45, 1.15) * Math.min(1.25, .5 + r * .16); Q.setFromAxisAngle(A.set(Math.sin(a), 0, -Math.cos(a)), tilt); Q.multiply(P.setFromAxisAngle(UP, rr(0, 6.28))); const c = roadAt(px, pz) ? rr(.05, .075) : rr(.24, .31); this.put(0, px, T.heightAt(px, pz) + .05, pz, s * rr(.8, 1.5), rr(.12, .2), s, Q, K.CONCRETE, [c, c * .985, c * .95]); }
    for (let i = 0, m = Math.round(r * 5); i < m; i++) { const a = rr(0, 6.2832), d = r * Math.sqrt(rr(.02, 3.2)), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, s = rr(.08, .3), c = rr(.07, .3); Q.set(rr(-1, 1), rr(-1, 1), rr(-1, 1), rr(-1, 1)).normalize(); this.put(0, px, T.heightAt(px, pz) + s * .2, pz, s * 1.3, s * .7, s, Q, K.RAW, [c, c * .94, c * .84]); }
    if (r > 2.2) { const a = Math.floor(rr(0, 2)) * 1.5708 + rr(-.08, .08); for (const [off, dep, dia, col] of [[-.22, .5, .32, [.13, .17, .19]], [.18, .36, .13, [.42, .16, .05]], [.30, .42, .13, [.05, .05, .055]]]) for (const e of [-1, 1]) { const w = Math.sqrt(1 - off * off * 1.6) * r, len = r * .75, mid = e * (w * rr(.35, .5) + len / 2), px = x + Math.cos(a) * mid - Math.sin(a) * off * r, pz = z + Math.sin(a) * mid + Math.cos(a) * off * r; A.set(Math.cos(a), rr(-.12, .03) * -e, Math.sin(a)).normalize(); Q.setFromUnitVectors(UP, A); this.put(1, px, g - dep * Math.min(2.4, r * .36) - .1, pz, dia, len, dia, Q, K.METAL, col); } }
    this.flush(); return r;
  }
  flush() { for (const p of this.p) { if (!p.dirty) continue; p.dirty = false; p.m.geometry.instanceCount = p.n; p.m.visible = p.n > 0; p.m.userData.ib.clearUpdateRanges(); p.m.userData.ib.needsUpdate = true; } }
  clear() { this.list.length = 0; for (const p of this.p) { p.n = p.at = 0; p.m.geometry.instanceCount = 0; p.m.visible = false; } }
}
