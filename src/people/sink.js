// How full persons get on the screen: everybody wears their own avatar (avatar/avatar.js) at any distance, from the first frame to the last. Near ones and whoever is hurt, lying, seated or in the physics have a pose of their own; the others, far off, a row of the baked clips.
import * as THREE from 'three';
import { rowOf, rowOnce } from './view.js';
import { LOOP } from './clips.js';
import { BIT, JACKET } from './look.js';
import { mul, rot } from './motion/quat.js';
import { Avatar, people as figures } from './avatar/avatar.js';
import { INDEX } from './motion/rig.js';
const Q = new Float64Array(4), v = [0, 0, 0], v2 = [0, 0, 0];
const HR = INDEX.handR, HL = INDEX.handL, FR = INDEX.foreArmR ?? INDEX.forearmR, hA = [0, 0, 0], hB = [0, 0, 0], hC = [0, 0, 0], PM = new THREE.Matrix4(), PX = new THREE.Vector3(), PY = new THREE.Vector3(), PZ = new THREE.Vector3(), PHONES = 24;
export class Sink {
  constructor(people) { this.P = people; this.V = people.view; this.group = new THREE.Group(); }
  get Avatar() { return figures.made ? Avatar : null; }
  want(x, y, z) { return this.V.want(x, y, z); }
  freeRow() {} takeRow() { return -1; }
  /** Their figure, made once. Wounds they already have are put on it. */
  wear(p, now = false) {
    if (p.avatar) return true; const V = this.V; if (!figures.made || p.noAvatar || !now && !p.isPlayer && !V.spare()) return false; const t = performance.now(); let a = null; try { a = new Avatar({ look: p.look, G: this.P.G }); } catch (e) { console.warn('avatar', e.message); p.noAvatar = true; return false; } p.avatar = a; if (a.r?.pieces.some(q => q.name === JACKET.name)) { p.bits |= BIT.vest; a.vest = true; } else if (p.bits & BIT.vest) { a.vest = true; a.don(JACKET.name, JACKET.off, ...JACKET.colours); }
    for (const w of p.health.wounds) if (w.pos) w.mark = a.wound?.({ bone: w.bone, pos: w.pos, dir: w.dir || [0, 0, 1], radius: w.radius, kind: w.kind === 'fragment' ? 'bullet' : w.kind, depth: w.depth, bleed: Math.min(1, w.now / 400) }) ?? null; p.health.bones.forEach((b, i) => { if (b?.off) { const s = a.sever?.(i); s?.dispose?.(); } else if (b?.broken > .3) a.fracture?.(i, b.broken); }); if (!now) V.spent += performance.now() - t; return true;
  }
  unwear() {}
  /** Before the people of a frame. */
  begin() { this.nPhone = 0; if (this.phones) this.phones.count = 0; }
  /** The phone somebody films (1) or calls (2) with: one small dark slab for everybody. */
  phone(p) {
    if (this.nPhone >= PHONES) return; if (!this.phones) { const m = this.phones = new THREE.InstancedMesh(new THREE.BoxGeometry(.074, .152, .009), new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: .25, metalness: .3 }), PHONES); m.frustumCulled = false; m.castShadow = false; m.count = 0; this.group.add(m); }
    p.boneAt(HR, hA); p.boneAt(FR, hC); PY.set(hA[0] - hC[0], hA[1] - hC[1], hA[2] - hC[2]).normalize(); const reach = .085;
    if (p.phone === 1) { p.boneAt(HL, hB); PZ.set((hA[0] + hB[0]) / 2 - p.rpos[0], 0, (hA[2] + hB[2]) / 2 - p.rpos[2]).normalize(); hA[0] = (hA[0] + hB[0]) / 2 + PZ.x * .03; hA[1] = (hA[1] + hB[1]) / 2 + .07; hA[2] = (hA[2] + hB[2]) / 2 + PZ.z * .03; PX.set(0, 1, 0); PY.crossVectors(PZ, PX).normalize(); }
    else { hA[0] += PY.x * reach; hA[1] += PY.y * reach; hA[2] += PY.z * reach; PZ.set(PY.z, 0, -PY.x); if (PZ.lengthSq() < 1e-4) PZ.set(1, 0, 0); PZ.normalize(); PX.crossVectors(PY, PZ).normalize(); }
    PM.makeBasis(PX, PY, PZ).setPosition(hA[0], hA[1], hA[2]); this.phones.setMatrixAt(this.nPhone++, PM); this.phones.count = this.nPhone; this.phones.instanceMatrix.needsUpdate = true;
  }
  person(p, live, dt, same = false) {
    if (p.data.unseen || p.data.figure) { /* invisible, or drawn by magic */ if (p.avatar) p.avatar.group.visible = false; return; }
    if (!this.wear(p)) return; const A = p.avatar, r = p.rpos, q = p.rq; if (p.phone && p.view < 30 && p.state === 'stand' && p.brain?.mode === 'watch') this.phone(p); if (A._g) A._g.visible = true; A.at(r[0], r[1], r[2], q[0], q[1], q[2], q[3], p.sc);
    if (live) { const lies = p.frozen && !p.slot && (p.state === 'down' || p.state === 'dead'); /* the pose of somebody who lies still does not change */ if (!(A.live && (same || lies && A.still === p))) A.setPose(p.pose.q, p.pose.p); A.still = lies ? p : null; } else { A.still = null; const m = p.mix > 0 ? p.mix * p.mix * (3 - 2 * p.mix) : 0; A.clip(LOOP[p.clip] ? rowOf(p.clip, p.ph) : rowOnce(p.clip, p.ph), m ? LOOP[p.clip0] ? rowOf(p.clip0, p.ph0) : rowOnce(p.clip0, p.ph0) : 0, m); }
    if (p.stone) { const f = Math.min(1, .001 + p.stone.t / 1); if (A.body.stone !== f) A.setBody({ stone: f }); } if (!(dt > 0)) return; if ((p.dressT = (p.dressT || 0) + 1) % 15 === 1) { const g = this.P.G.settings?.gore || 'full'; A.setBody({ wet: Math.round((p.wet || 0) * 32) / 32, blood: g === 'off' ? 1 : p.health.volume, burn: p.col[15] / 255, frost: p.health.frost || 0 }); if (g !== 'off') for (const w of p.health.wounds) if (w.mark !== null) A.setBleed(w.mark, Math.min(1, w.now / 400)); } if (A.dist < 45 || A.wounds.length) A.update(dt);
  }
  /** A part that came off, turning about its middle. */
  piece(q, a) { const x = q.prev[0] + (q.c[0] - q.prev[0]) * a, y = q.prev[1] + (q.c[1] - q.prev[1]) * a, z = q.prev[2] + (q.c[2] - q.prev[2]) * a; if (q.on && q.on.matrix) { const m = q.on.matrix, l = q.l; v2[0] = m[0] * l[0] + m[4] * l[1] + m[8] * l[2] + m[12]; v2[1] = m[1] * l[0] + m[5] * l[1] + m[9] * l[2] + m[13]; v2[2] = m[2] * l[0] + m[6] * l[1] + m[10] * l[2] + m[14]; } else { v2[0] = x; v2[1] = y; v2[2] = z; } rot(q.dq, 0, q.root[0] - q.c0[0], q.root[1] - q.c0[1], q.root[2] - q.c0[2], v); mul(q.dq, 0, q.rq, 0, Q, 0); const X = v2[0] + v[0], Y = v2[1] + v[1], Z = v2[2] + v[2];
    const w = q.wear; if (!w) return; if (!q.added) { q.added = true; w.setPose(q.pose.q, q.pose.p); } w.at(X, Y, Z, Q[0], Q[1], Q[2], Q[3], q.sc); }
  freePiece(q) { q.wear?.dispose(); q.wear = null; }
  clear() { this.begin(); }
}
