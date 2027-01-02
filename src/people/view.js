// The crowd's way to the screen. Everybody is an Avatar (avatar/avatar.js), the same one near and far and for as long as they live; this gives each the place and pose of the frame:
// a row of the baked clips, or a live row (ragdolls, blends, the helmsman), which is turned into a pose of the full skeleton.
import * as THREE from 'three';
import { NB } from './skeleton.js';
import { bake, FRAMES } from './clips.js';
import { NB as RB, REST_Q } from './motion/rig.js';
import { rowToRig } from './rigmap.js';
import { Avatar, people as figures } from './avatar/avatar.js';
import { store } from './avatar/store.js';
import { curl } from './avatar/pose.js';
import { BIT, JACKET } from './look.js';
export const LIVE = 400, IF = 20, W8 = NB * 8; // live pose rows; numbers per person: place 3, size, turn 4, row (below 0: -1 - live row), second row, share, -, head yaw, pitch, -, seed, -, wet, eyes (-1 shut, else fear), grip of the hands
const FAR = 1700, CLOSE = 11, DIM = 150,  PO = { q: new Float64Array(RB * 4), p: [0, 0, 0] }, PF = { q: new Float64Array(RB * 4), p: [0, 0, 0] };
export class PeopleView {
  constructor(crowd = null, G = null) {
    this.crowd = crowd; this.G = G; this.group = new THREE.Group(); const b = bake(); this.clipTex = { image: { data: b.data, width: b.width, height: b.height } }; this.live = new Float32Array(W8 * LIVE); this.liveDirty = false; this.tuck = null; // (who, pose): keeps arms out of the clothes, see motion/clear.js
    this.frustum = new THREE.Frustum(); this.pv = new THREE.Matrix4(); this.sphere = new THREE.Sphere(); this.drawn = 0; this.cam = new THREE.Vector3(); this.zoom = 1; this.dt = 0; this.spent = 0; this.used = new THREE.Matrix4(); this.last = new THREE.Matrix4(); this.other = false; this.after = false; this.jump = 0; this.at_ = 0; this.given = new THREE.Matrix4(); this.ghost = null; this.todo = null; this.inv = new THREE.Matrix4();
  }
  /** On foot and at a wheel the camera gets its place only after us: then the view of the last frame is the better guess, and late() brings in whoever that one left out. */
  begin(camera) { figures.tick++; this.spent = 0; this.tucks = 0; this.after = false; this.given.copy(camera.matrixWorld); if (this.jump > 0) this.jump--; this.drawn = 0; this.aim(camera, this.other ? this.last : camera.matrixWorld); }
  /** The view everybody is drawn for is fixed now. True: it is another one than we drew for, the rest has to follow. */
  late(camera) { const M = camera.matrixWorld; this.other = unlike(M, this.given, 1e-3, 1e-4); const far = unlike(M, this.used, .3, .008); this.last.copy(M); if (far) { this.after = true; this.aim(camera, M); } return far; }
  aim(camera, M) { const e = M.elements, b = this.used.elements; if (Math.hypot(e[12] - b[12], e[13] - b[13], e[14] - b[14]) > 20) this.jump = 3; this.used.copy(M); this.cam.setFromMatrixPosition(M); this.pv.multiplyMatrices(camera.projectionMatrix, this.inv.copy(M).invert()); this.frustum.setFromProjectionMatrix(this.pv); for (let i = 0; i < 6; i++) { const p = this.frustum.planes[i]; PL[i * 4] = p.normal.x; PL[i * 4 + 1] = p.normal.y; PL[i * 4 + 2] = p.normal.z; PL[i * 4 + 3] = p.constant; } this.zoom = Math.tan((camera.fov || 58) * Math.PI / 360) / .554; }
  /** Can anything of somebody here be drawn, or throw a shadow into the picture? Asked before the work of posing. */
  want(x, y, z, i = -1) { if (this.after && i >= 0 && this.crowd.avatar[i]?.stamp === figures.tick) return false; /* already in the picture */ const C = this.cam, dx = x - C.x, dy = y - C.y, dz = z - C.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) * this.zoom; if (d < 60) return true; if (d > FAR) return false; return inside(x, y + .9, z, 3); }
  /** Time for new figures in this frame: a ship full of people comes over a few frames, never in one. Right after a jump of the camera nobody may be missing. */
  spare() { return this.G?.booting || this.spent < (this.jump ? 9 : 1.5); }
  /** Everybody gets their figure ahead of time, a few a frame, seen or not: wherever the camera jumps to, they are there. Some rows stay free for whatever else wants a figure. */
  stock(list, wear, ms = .5) {
    if (!figures.made) return; const C = this.crowd, t = performance.now(), n = C.top + list.length; if (!n) return; for (let k = 0; k < n; k++) { const i = this.at_ = (this.at_ + 1) % n; if (i < C.top) { if (!C.st[i]) continue; if (!C.avatar[i]) { if (figures.free.length < 160) continue; this.make(i); } else if (C.avatar[i].fit || !this.tuck) continue; this.fit(C.avatar[i]); } else { const p = list[i - C.top]; if (p.noAvatar || p.data.unseen || p.data.figure) continue; if (!p.avatar) { if (figures.free.length < 160 || !wear(p)) continue; } else if (p.avatar.fit || !this.tuck) continue; this.fit(p.avatar); } if (performance.now() - t > ms) return; } }
  /** The figure of one of the crowd, made when they are first seen and kept until they are gone. */
  of(i) {
    const C = this.crowd; let a = C.avatar[i]; if (!a) { if (!figures.made || !this.spare()) return null; a = this.make(i); } this.vest(i, a); return a;
  }
  /** Reads how wide they are in their clothes, for the arms: the first time is dear, so not when they are first seen from close by. */
  fit(a) { if (!this.tuck || a.fit) return; a.fit = true; PF.q.set(REST_Q); PF.p[0] = PF.p[2] = 0; PF.p[1] = .93; this.tuck({ avatar: a }, PF); }
  /** Every part of every garment at every level is drawn once ahead of time, one or two a frame, on a figure of no size: the first draw is dear, and a crowd seen from close by would otherwise stand there in its plainest cut for seconds. */
  parts() {
    if (this.todo && !this.todo.length) return; if (!figures.open || !store.meta) return; if (!this.todo) { this.todo = []; for (const l of [0, 2, 1, 3]) for (const n in store.piece) { const p = store.piece[n], z = p.lod.length - 1, k = p.kind, small = k === 'teeth' || k === 'lash' || k === 'eye' || k === 'brow'; if (z < 0 || l > z || p.layer === 'strand' && l || (k === 'teeth' || k === 'lash') && l > 1) continue; this.todo.push([p, l, k === 'teeth' ? 3 : l * 3]); if (l === 2 && !small && p.layer !== 'strand') this.todo.push([p, l, 7]); } }
    const T = this.todo, L = []; let lv = -1; while (T.length && L.length < 2) { const [p, l, k] = T.at(-1 - L.length) || []; if (!p) break; if (p.bk?.[k]) { T.splice(T.length - 1 - L.length, 1); continue; } if (lv >= 0 && l !== lv) break; lv = l; L.push(p); }
    let g = this.ghost; if (!T.length) { g?.dispose(); this.ghost = null; return; } if (!g || g.gone) g = this.ghost = new Avatar({ look: {}, G: this.G }); if (g.row < 0 || !L.length) return; g.pieces = L; g.level = lv; g.eyesShut = true; const e = this.used.elements; g.at(e[12] - e[8] * 3, e[13] - e[9] * 3, e[14] - e[10] * 3, 0, 0, 0, 1, 0); g.clip(0);
  }
  make(i) {
    const C = this.crowd, a = C.avatar[i] = new Avatar({ look: C.figure[i], G: this.G }); if (a.r?.pieces.some(p => p.name === JACKET.name)) { C.bits[i] |= BIT.vest; a.vest = true; } const s = C.col[i * 16 + 11] / 255; if (s > .05) a.bloody(s); return a;
  }
  vest(i, a) { if (this.crowd.bits[i] & BIT.vest && !a.vest) { a.vest = true; a.don(JACKET.name, JACKET.off, ...JACKET.colours); } }
  /** f: IF numbers; c: 16 bytes at co; i: who. still: a thing that stands for a pose that does not change any more. */
  push(f, fo, c, co, female, geared, i = -1, still = null) {
    const have = i >= 0 && this.crowd?.avatar ? this.crowd.avatar[i] : null, t0 = have ? 0 : performance.now(), a = have || (i >= 0 && this.crowd?.avatar ? this.of(i) : null); if (!a) return null; if (have) this.vest(i, a); a.at(f[fo], f[fo + 1], f[fo + 2], f[fo + 4], f[fo + 5], f[fo + 6], f[fo + 7], f[fo + 3]); this.drawn++; { const C = this.cam; const x = f[fo] - C.x, y = f[fo + 1] - C.y, z = f[fo + 2] - C.z; a.dist = Math.sqrt(x * x + y * y + z * z) * this.zoom; /* of this frame, not of the last: after a jump the arms are right at once */ } const near = this.tuck && a.dist < CLOSE * this.zoom && this.tucks < 28 && this.sees(f[fo], f[fo + 1] + .9, f[fo + 2]) && (a.seen || this.spare()), t1 = near && !a.seen && have ? performance.now() : 0; if (near) this.tucks++;
    if (f[fo + 8] < 0) { if (!still && a.live && a.still === null && a.dist > DIM && (figures.tick + i) & 1) { /* ten pixels high: the place every frame, the limbs every other */ } else if (!still || a.still !== still) { rowToRig(this.live, (-f[fo + 8] - 1) * W8, PO); const g = f[fo + 19] - 1; if (g > 0) { curl(PO.q, 0, Math.floor(g) / 15); curl(PO.q, 1, g % 1); } if (near && !still) this.tuck({ avatar: a, fix: g > 0 }, PO); a.setPose(PO.q, PO.p); a.still = still; } }
    else { a.still = null; a.clip(f[fo + 8], f[fo + 9], f[fo + 10], f[fo + 12], f[fo + 13]); if (near) { a.current(PO); this.tuck({ avatar: a }, PO); a.setPose(PO.q, PO.p); } }
    const e = f[fo + 18], shut = e < 0; if (a.eyesShut !== shut || ((figures.tick + i) & 7) === 0) { a.eyesShut = shut; a.setFace({ fear: shut ? 0 : Math.max(0, e - .25) }); a.setBody({ wet: Math.round(f[fo + 17] * 32) / 32, burn: c[co + 15] / 255, blood: shut ? .72 : 1 }); }
    if (this.dt > 0 && (a.lodNow < 2 && a.dist < 40 || a.wounds.length)) a.update(this.dt); if (!a.seen) { if (near) a.seen = true; if (t0 || t1) this.spent += performance.now() - (t0 || t1); } return a;
  }
  sees(x, y, z) { const s = this.sphere; s.center.set(x, y, z); s.radius = 1.5; return this.frustum.intersectsSphere(s); }
  end() {} dispose() {}
}
function unlike(A, B, d, r) { const a = A.elements, b = B.elements; if (Math.abs(a[12] - b[12]) + Math.abs(a[13] - b[13]) + Math.abs(a[14] - b[14]) > d) return true; for (let i = 0; i < 11; i++) if (Math.abs(a[i] - b[i]) > r) return true; return false; }
const PL = new Float64Array(24); function inside(x, y, z, r) { for (let i = 0; i < 24; i += 4) if (PL[i] * x + PL[i + 1] * y + PL[i + 2] * z + PL[i + 3] < -r) return false; return true; }
export const rowOf = (clip, phase) => clip * (FRAMES + 1) + (phase - Math.floor(phase)) * FRAMES, rowOnce = (clip, t) => clip * (FRAMES + 1) + Math.min(FRAMES - .001, Math.max(0, t * FRAMES));
