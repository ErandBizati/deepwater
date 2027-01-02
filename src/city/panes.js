// Bullet holes in window glass. Every hole is one instance the size of its window: the shader (kind CRACK) draws the hole and the cracks that run from it to the frame, as deep in the wall as the pane sits.
// The window keeps count of what it has taken; at 1 the glass comes down (Destroy.smash). A house stays whole until then, so a street full of shot windows costs no solver.
import * as THREE from 'three';
import { partMesh, STRIDE as S } from './material.js'; import { K } from './kinds.js';
const CAP = 360;
export class Panes {
  constructor(city) { this.city = city; this.list = []; this.hurt = new Map(); this.due = []; this.data = new Float32Array(CAP * S); const m = this.mesh = partMesh(0, this.data, 0, false, THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.name = 'cracks'; m.visible = false; }
  /** A round of speed v (m/s) and radius r (m) meets the window `win` of house b on side f. Returns true when the pane comes down. */
  hit(b, f, win, v, r) {
    if (this.city.shatter?.at(b, f, win) === 2) return false; /* a pressure wave has had it */
    const key = b.id + '|' + win.id, k = clamp(v / 900, 0, 1.3), add = .24 + .5 * k * k * Math.sqrt(clamp(r, .002, .02) / .003), had = this.hurt.get(key) || 0, now = Math.min(1.5, had + add); this.hurt.set(key, now); if (now >= 1) { if (this.fall(b, f, win, k)) return true; if (had < 1) this.due.push([b, f, win, k, 0]); /* another house is being opened in this tick: a moment later */ }
    let n = 0; for (const q of this.list) if (q.key === key) n++; if (n > 7) return false; const c = Math.cos(b.yaw), s = Math.sin(b.yaw), nx = f === 0 ? -1 : f === 1 ? 1 : 0, nz = f === 2 ? -1 : f === 3 ? 1 : 0, x = win.c[0] - b.W / 2 + nx * .012, z = win.c[2] - b.D / 2 + nz * .012, row = new Float32Array(S);
    row.set([b.x + c * x + s * z, b.y + win.c[1], b.z - s * x + c * z, b.yaw, f < 2 ? .012 : win.w, win.h, f < 2 ? win.w : .012, win.split, K.CRACK, K.CRACK, Math.floor(Math.random() * 990) + 1, now, win.u, win.v, win.dep, 0, 0, 0, 0, 0]); if (this.list.length >= CAP) this.list.shift(); this.list.push({ key, b, f, win, row }); this.write(); return false;
  }
  fall(b, f, win, k) { if (win.pane) { if (b.live || !this.city.blank(b, win.pane)) return false; const c = Math.cos(b.yaw), s = Math.sin(b.yaw), x = win.c[0] - b.W / 2, z = win.c[2] - b.D / 2, D = this.city.destroy, p = [b.x + c * x + s * z, b.y + win.c[1], b.z - s * x + c * z], n = f === 0 ? [-1, 0] : f === 1 ? [1, 0] : f === 2 ? [0, -1] : [0, 1]; D.glass(p, -(c * n[0] + s * n[1]) * (1 + 2 * k), -(-s * n[0] + c * n[1]) * (1 + 2 * k), 26); D.emit('glass', p, .8); this.sweep(); return true; } const H = this.city.harm, D = this.city.destroy, L = H.open(b); if (!L) return false; const c = Math.cos(b.yaw), s = Math.sin(b.yaw), x = win.c[0] - b.W / 2, z = win.c[2] - b.D / 2, w = H.wallAt(L, [b.x + c * x + s * z, b.y + win.c[1], b.z - s * x + c * z]); if (!w || w[1] !== f || !D.smash(L, w[0], w[1], -1 - 2 * k)) return false; this.sweep(); return true; }
  /** Holes go with their glass, their wall and their house. */
  step() { const Q = this.due; if (Q.length) { const q = Q[0]; if (q[0].gone || ++q[4] > 120 || this.fall(q[0], q[1], q[2], q[3])) Q.shift(); } this.sweep(); }
  sweep() { const L = this.list; if (!L.length) return; let n = 0; for (const q of L) if (!this.lost(q)) L[n++] = q; else this.hurt.delete(q.key); if (n < L.length) { L.length = n; this.write(); } }
  lost(q) { const b = q.b; if (b.gone) return true; if (q.win.pane) return !!b.live || !!b.blanks?.some(e => e.q === q.win.pane); const l = b.live; if (!l) return false; const st = l.st; if (q.st !== st) { q.st = st; const c = q.win.c, i = clamp(Math.floor(c[0] / st.bx - (q.f === 1 ? .1 : 0)), 0, st.nx - 1), k = clamp(Math.floor(c[2] / st.bz - (q.f === 3 ? .1 : 0)), 0, st.nz - 1), j = clamp(Math.floor(c[1] / st.by), 0, st.ny - 1); q.cell = st.idx(i, j, k); } return st.body[q.cell] !== 0 || !st.wall[q.cell * 4 + q.f] || !!l.panes?.has(q.cell * 4 + q.f); }
  write() { const n = this.list.length; for (let i = 0; i < n; i++) this.data.set(this.list[i].row, i * S); this.mesh.geometry.instanceCount = n; this.mesh.visible = n > 0; this.mesh.userData.ib.needsUpdate = true; }
  clear() { this.list.length = 0; this.hurt.clear(); this.due.length = 0; this.write(); }
}
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
