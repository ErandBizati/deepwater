// Two hoops that are one hole: what goes in at one comes out at the other with the speed it had, ships, cars, people, loose things, shots, and the sea itself where one stands lower. No three.js here.
import { clamp, rr, lin, ss, len, sub, add, unit, dist, UP } from '../aliens/works.js';
const R = Math.random, { min, max, hypot, cos, sin, sqrt, abs, PI, atan2 } = Math, FAT = .111;
export const HOOP = [[.22, .72, 1], [1, .52, .16]];
export class Hoop {
  /** r: half the width of the opening. Local axes: x through the hole, y up, z across. */
  constructor(S, p, r, yaw, i) { this.S = S; this.kind = 'hoop'; this.faction = 'none'; this.pos = p; this.r = r; this.yaw = yaw; this.C = cos(yaw); this.Z = sin(yaw); this.n = [this.C, 0, this.Z]; this.i = i; this.age = 0; this.seed = R() * 9; this.vel = [0, 0, 0]; this.hot = 0; this.alive = true; this.gone = false; this.hits = [0, 0, 0, 0]; this.other = null; }
  loc(p) { const x = p[0] - this.pos[0], z = p[2] - this.pos[2]; return [x * this.C + z * this.Z, p[1] - this.pos[1], -x * this.Z + z * this.C]; }
  wor(v) { return [v[0] * this.C - v[2] * this.Z, v[1], v[0] * this.Z + v[2] * this.C]; }
  sdf(a) { return hypot(a[0], hypot(a[1], a[2]) - this.r * (1 + FAT)) - this.r * FAT; }
  normal(a) { const l = hypot(a[1], a[2]) || 1, k = (l - this.r * (1 + FAT)) / l; return unit([a[0], a[1] * k, a[2] * k]); }
  raycast(o, d, lim) {
    const B = this.r * 1.24, u = sub(this.pos, o), b = u[0] * d[0] + u[1] * d[1] + u[2] * d[2], c = u[0] * u[0] + u[1] * u[1] + u[2] * u[2] - b * b; if (c > B * B) return null; const h = sqrt(B * B - c); let t = max(0, b - h); const end = min(lim, b + h);
    for (let i = 0; i < 60 && t < end; i++) { const q = add(o, d, t), a = this.loc(q), s = this.sdf(a); if (s < .01) return i || s > -.01 ? { point: q, normal: this.wor(this.normal(a)), dist: t, kind: 'odd', ref: this, mat: 'stone', vel: this.vel } : null; t += s; } return null;
  }
  sphere(x, y, z, r, put) { const a = this.loc([x, y, z]), s = this.sdf(a); if (s >= r || s < -this.r * FAT) return; const n = this.wor(this.normal(a)); put(n[0], n[1], n[2], r - s, x - n[0] * s, y - n[1] * s, z - n[2] * s, 'odd', this, 'stone', 0, 0, 0); }
  hurt(E, p) { this.hot = 1; this.S.sound('ping', 'slab', p); this.S.fx.burst(p, 16, 6, HOOP[this.i], .015, .5); }
}
const mulY = (d, q) => { const s = sin(-d / 2), c = cos(d / 2), x = q[0], y = q[1], z = q[2], w = q[3]; q[0] = c * x + s * z; q[1] = c * y + s * w; q[2] = c * z - s * x; q[3] = c * w - s * y; };
export class Hoops {
  constructor(S) { this.S = S; this.list = []; this.was = new Map(); this.falls = null; this.told = 0; this.count = 0; this.met = new WeakSet(); }
  size(pw) { return lin(pw, 3, 24) + ss(4, 10, pw) * 86; }
  /** The third one takes the place of the older one; both always have the size of the last. */
  put(p, pw, o = {}) {
    const S = this.S, r = this.size(pw), g = S.drop(p), wet = S.wet(g[0], g[2]), y = wet ? S.sea(g[0], g[2]) + .12 * r : g[1] + r * .97; if (this.list.length > 1) this.drop(this.list[0]); const old = this.list[0]; if (old && dist(old.pos, [g[0], y, g[2]]) < r * 2.6) { S.say('Too close to the other hoop'); return null; } if (old && abs(old.r - r) > .01) { old.pos[1] += wet_(S, old) ? .12 * (r - old.r) : .97 * (r - old.r); old.r = r; old.age = 0; }
    const h = new Hoop(S, [g[0], y, g[2]], r, o.yaw ?? (o.dir ? atan2(-o.dir[2], -o.dir[0]) : 0), old ? 1 - old.i : 0); h.wet = wet; this.list.push(h); if (old) { h.other = old; old.other = h; } S.sound('cast', 'size', h.pos, r); S.shake(g, r * .5); if (wet) S.G.ocean.addWave?.({ kind: 'ring', x: g[0], z: g[2], height: min(3, r * .05), length: r, speed: 9, life: 14, foam: .7 }); if (!old) S.say('One hoop. Place the other'); this.dry(); this.was.clear(); return h;
  }
  drop(h) { const i = this.list.indexOf(h); if (i >= 0) this.list.splice(i, 1); h.gone = true; h.alive = false; if (h.other) h.other.other = null; h.other = null; this.dry(); this.was.clear(); }
  dry() { this.falls?.pour?.remove?.(); this.falls?.wave?.remove?.(2); this.falls = null; }
  /** The turn that takes the back of one to the front of the other, in the sense of atan2(z, x). */
  turn(A, B) { return B.yaw - A.yaw - PI; }
  spin(d, v) { const c = cos(d), s = sin(d); return [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c]; }
  map(A, B, p) { return add(B.pos, this.spin(this.turn(A, B), sub(p, A.pos))); }
  /** Where a path from a to b goes through the hole of h, or null. */
  cross(h, a, b, room = 0) { const p = h.loc(a), q = h.loc(b); if ((p[0] > 0) === (q[0] > 0) || abs(q[0] - p[0]) < 1e-9) return null; const t = p[0] / (p[0] - q[0]), y = p[1] + (q[1] - p[1]) * t, z = p[2] + (q[2] - p[2]) * t; return hypot(y, z) < h.r - room ? t : null; }
  flash(A, B, p, k) { const S = this.S; this.count++; for (const [h, q] of [[A, p], [B, this.map(A, B, p)]]) { const a = h.loc(q); h.hits = [a[2], a[1], S.t, clamp(k, .15, 1)]; h.hot = max(h.hot, k); if (k > .2) { S.fx.burst([q[0] - h.n[0] * a[0], q[1], q[2] - h.n[2] * a[0]], 20 + 60 * k, 4 + h.r * .2, HOOP[h.i], .015 + h.r * .0012, .7, { dir: h.n, cone: 1.2 }); S.fx.flash(q, HOOP[h.i], 300 + 90 * h.r * k, .25); if (S.now_('hoop' + h.i, .12)) S.sound('hit', 'size', q, h.r * k); } } }
  /** Anything with a place, a speed and perhaps a turning: every remembered place goes with it, so that nothing is drawn on its way across the map. */
  carry(o, A, B, up = 0) {
    const d = this.turn(A, B); for (const k of ['pos', 'pp', 'prev', 'prevPos', 'rpos', 'p', 'q']) { const a = o[k]; if ((Array.isArray(a) || a instanceof Float64Array) && a.length === 3) { const w = this.map(A, B, a); a[0] = w[0]; a[1] = w[1] + up; a[2] = w[2]; } }
    for (const k of ['vel', 'ang', 'v']) { const a = o[k]; if (a?.length === 3) { const w = this.spin(d, a); a[0] = w[0]; a[1] = w[1]; a[2] = w[2]; } } for (const k of ['quat', 'pq', 'prevQuat', 'rquat']) if (o[k]?.length === 4) mulY(d, o[k]);
  }
  ship(V, b, A, B) {
    const S = this.S, half = (V.hull?.beam || b.radius) / 2; if (half > A.r * .97) { if (S.t > this.told) { this.told = S.t + 6; S.say('Too wide for this hoop'); } return false; } const under = b.pos[1] - (b.wMinY ?? b.pos[1]), at = this.map(A, B, b.pos), [qx, qy, qz, qw] = b.quat, f = this.spin(this.turn(A, B), [1 - 2 * (qy * qy + qz * qz), 0, 2 * (qx * qz - qw * qy)]); let y = at[1]; for (let i = -4; i <= 4; i++) { const k = i / 4 * b.radius * .9; y = max(y, S.floor(at[0] + f[0] * k, at[2] + f[2] * k) + min(under, b.radius) + .1); }
    this.carry(b, A, B, y - at[1]); b.pose?.(); if (b.M) b.matrix?.set?.(b.M); b.wake?.(); b.asleep = false; return true;
  }
  person(p, A, B) {
    const S = this.S, d = this.turn(A, B), P = S.G.player, v = this.spin(d, p.vel); const to = this.map(A, B, p.pos), g = S.G.solids?.groundAt?.(to[0], to[1] + 1.2, to[2], 1, 3, p); if (g && g.point[1] > to[1]) to[1] = g.point[1] + .03;
    if (p.slot) { const r = p.slot.r, u = sub(to, p.pos); if (r) for (const k of ['p', 'q', 'pp']) if (r[k] && r[k].length === r.p.length) for (let i = 0; i < r.p.length; i += 3) for (let e = 0; e < 3; e++) r[k][i + e] += u[e]; } for (const k of ['pos', 'prev', 'rpos']) if (p[k]) for (let e = 0; e < 3; e++) p[k][e] = to[e]; p.gy = to[1]; p.yaw += d; p.yawPrev = p.yaw; if (p.slot) p.ragdoll?.(true, { vel: v }); else if (p.rel) { p.rel[0] = v[0]; p.rel[2] = v[2]; }
    if (P?.person === p && P.c?.place) { const w = [...(P.c.rel || v)], q = this.spin(d, w); P.c.place([to[0], to[1] + .04, to[2]], P.c.yaw + d); for (let i = 0; i < 3; i++) P.c.rel[i] = q[i]; if (S.G.rig && Number.isFinite(S.G.rig.yaw)) S.G.rig.yaw += d; S.G.pipeline?.cut?.(); }
  }
  step(dt) {
    const L = this.list, S = this.S, G = S.G; for (const h of L) { h.age += dt; h.hot = max(0, h.hot - dt * 1.4); } if (L.length < 2 || L.some(h => h.age < 1.2)) return; const now = new Map(), far = L[0].r * 1.4;
    const watch = (o, p, go, k) => { let near = false; for (const h of L) if (abs(p[0] - h.pos[0]) < far && abs(p[2] - h.pos[2]) < far && abs(p[1] - h.pos[1]) < far) near = true; if (!near) return; const a = this.was.get(o); if (a) for (const A of L) if (this.cross(A, a, p) !== null) { const at = [...p]; if (go(A, A.other) === false) break; this.flash(A, A.other, at, k); break; } now.set(o, [...(o.pos || p)]); };
    for (const q of G.world.props) if (q.alive && !q.ghost) watch(q, q.pos, (A, B) => { this.carry(q, A, B); q.still = 0; q.sub = 0; }, clamp((q.rad || 1) / L[0].r, .2, 1));
    for (const v of G.vehicles?.list || []) if (v.pos && !v.gone) watch(v, v.pos, (A, B) => { this.carry(v, A, B); v.wake?.(); v.frame?.(); v.save?.(); if (v.driven) G.pipeline?.cut?.(); }, clamp(3 / L[0].r, .3, 1));
    for (const V of G.world.vessels) { const kin = V.bodies.find(b => this.was.has(b)); for (const b of V.bodies) if (b.alive) { if (kin && !this.met.has(b) && !this.was.has(b)) this.was.set(b, this.was.get(kin)); this.met.add(b); /* a piece that has just broken off comes from where the whole ship was: beyond the hole it belongs to the other side, where it was seen */ watch(b, b.pos, (A, B) => this.ship(V, b, A, B), 1); } }
    const hulls = []; for (const V of G.world.vessels) for (const b of V.bodies) if (b.alive && L.some(h => hypot(b.pos[0] - h.pos[0], b.pos[2] - h.pos[2]) < b.radius + h.r)) hulls.push(b); const aboard = p => hulls.some(b => dist(p.pos, b.pos) < b.radius + 4 && p.pos[1] > S.sea(p.pos[0], p.pos[2]) + .8); // who is on a ship goes with her, not before her
    const wake = !hulls.length && (this.look = (this.look || 0) - dt) <= 0; if (wake) this.look = .25; for (const h of L) for (const p of S.folk(h.pos, h.r * 1.2, wake ? 2 : 0, h.r * 1.2)) if (!p.gone && !p.ref && p.state !== 'seat' && !now.has(p) && !aboard(p)) watch(p, p.pos, (A, B) => this.person(p, A, B), .3);
    for (const [T, small] of [[G.guns?.rounds?.list, true], [G.navalWar?.war?.shells?.list, false]]) if (T) for (const s of T) { if (!s.p || !s.v || !s.q || s.live === false || s.stuck || s.rest) continue; for (const A of L) { const t = this.cross(A, s.q, s.p); if (t === null) continue; const at = add(s.q, sub(s.p, s.q), t); this.carry(s, A, A.other); if (small) s.skip = null; for (let i = 0; i < 3; i++) s.q[i] = s.p[i]; if (s.aim && (s.kind === 'missile' || s.kind === 'torpedo')) { const w = this.map(A, A.other, s.aim); for (let i = 0; i < 3; i++) s.aim[i] = w[i]; } this.flash(A, A.other, at, small ? .16 : .5); break; } }
    this.was = now; this.sea(dt);
  }
  /** Water runs from the hoop that stands deeper in it to the one that stands higher over its own ground. */
  sea(dt) {
    const S = this.S, G = S.G, [a, b] = this.list, head = h => (S.wet(h.pos[0], h.pos[2]) ? S.sea(h.pos[0], h.pos[2]) : -1e9) - h.pos[1], ha = head(a), hb = head(b), A = ha > hb ? a : b, B = A.other, h = max(ha, hb), low = max(S.top(B.pos[0] + B.n[0] * B.r * .3, B.pos[2] + B.n[2] * B.r * .3) - B.pos[1], -B.r), H = h - low; if (!(h > -A.r * .98) || H < max(.3, A.r * .06)) { if (this.falls) this.dry(); return; }
    const y = min(h, B.r * .9), w = 2 * sqrt(max(.1, B.r * B.r - y * y)), V = min(26, 1.6 * sqrt(9.81 * min(H, B.r)) * .7), at = [B.pos[0] + B.n[0] * .3, B.pos[1] + y, B.pos[2] + B.n[2] * .3], Q = min(9000, w * min(H, B.r) * V * .35);
    let f = this.falls; if (!f) { f = this.falls = { from: A, to: B, n: sqrt(2 * H / 9.81), pour: G.waterFx?.pour?.(at, B.n, Q, { width: w * .92, speed: V, ground: B.pos[1] + low }), wave: G.ocean.addWave?.({ kind: 'whirlpool', x: A.pos[0], z: A.pos[2], height: min(14, A.r * .16), width: A.r * 3, grow: 4, foam: .5, life: 1e9 }) }; S.sound('hit', 'water', at, B.r * 2); }
    if (f.pour) { f.pour.pos = at; f.pour.flow = Q * min(1, B.age); } f.at = at; f.V = V; const T = sqrt(2 * H / 9.81), reach = V * T + B.r * .5, c = add(B.pos, B.n, reach * .6), wash = p => { const l = B.loc(p); return l[0] > -.2 && l[0] < reach * 1.5 && abs(l[2]) < w * .55 && p[1] < at[1] + 1; };
    S.loose(c, reach + w, (q, d, m) => { if (!wash(q.pos)) return; const k = min(1, dt * 1.2 * min(1, 4000 / (m + 1))); S.nudge(q, [(B.n[0] * V - q.vel[0]) * k, 0, (B.n[2] * V - q.vel[2]) * k]); });
    if ((f.n -= dt) <= 0) { f.n = .3; for (const p of S.folk(c, reach + w, 6, B.r + 2)) if (wash(p.pos) && !p.slot && !p.isPlayer) S.hurt({ by: null, faction: 'none' }, p, { pos: S.heart(p), dir: unit([B.n[0], .15, B.n[2]]), energy: 90, impulse: 70 * V * .5, what: 'blunt' }); G.waterFx?.splash?.({ pos: add([at[0], B.pos[1] + low, at[2]], B.n, V * T), vel: [B.n[0] * V * .4, 6, B.n[2] * V * .4], radius: min(18, w * .25), energy: 3e4 * w * H, kind: 'body' }); G.substances?.douse?.(c, reach); }
  }
  draw(fx, show, dt) {
    for (const h of this.list) { const k = ss(0, 1.1, h.age), s = h.r / 4.5 * (.02 + .98 * k), p = h.pos, M = h.M ||= new Float32Array(16); M[0] = h.C * s; M[2] = h.Z * s; M[5] = s; M[8] = -h.Z * s; M[10] = h.C * s; M[12] = p[0]; M[13] = p[1]; M[14] = p[2]; M[15] = 1; const col = HOOP[h.i]; show.push(Object.assign(h.sh ||= { model: 'hoop' }, { M, c: p, r: h.r * 1.25, s, dress: u => { u.uGlow.value = (h.other ? 1 : .25) + h.hot * 2; u.uTint?.value?.setRGB?.(...col); } })); if (h.other) { fx.light(add(p, h.n, h.r * .4), col, (40 + 160 * h.hot) * h.r * k); fx.light(add(p, h.n, -h.r * .4), col, 40 * h.r * k); if (dt > 0) for (let i = 0; i < 18 * dt + R(); i++) { const a = R() * 6.283, q = h.wor([rr(-.02, .02) * h.r, cos(a) * h.r * .97, sin(a) * h.r * .97]); fx.mote(add(p, q), h.wor([rr(-1, 1), -cos(a) * h.r * .3, -sin(a) * h.r * .3]), col, .012 + h.r * .0010, rr(.5, 1.2), 0); } this.S.sound('loop', 'flip', p, .35 + h.hot); if (this.falls?.to === h) this.S.sound('loop', 'water', this.falls.at, 1.2); } }
  }
  clear() { this.falls?.pour?.remove?.(); this.falls?.wave?.remove?.(0); this.falls = null; for (const h of this.list) { h.gone = true; h.other = null; } this.list.length = 0; this.was.clear(); }
}
const wet_ = (S, h) => S.wet(h.pos[0], h.pos[2]);
void len;
