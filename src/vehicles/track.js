// The battle tank's own things: turret and gun follow the view, road wheels turn with their track, the gun fires a shell, and it turns on the spot. No three import.
import { SPECS } from './specs.js';
const { sin, cos, asin, atan2, min, max, hypot, abs, PI } = Math, clamp = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => a - 2 * PI * Math.round(a / (2 * PI)), DT = 1 / 60, Q = [0, 0, 0, 1], TUR = [-.15, 1.50], GUN = [1.32, 1.86], MUZZLE = 5.5;
export class Track {
  constructor(sys) { this.sys = sys; this.shells = []; }
  clear() { this.shells.length = 0; }
  /** A point of the gun (metres along the barrel from the trunnion) in the vehicle's frame. */
  gun(v, d, o = [0, 0, 0]) { const a = v.turret || 0, e = v.elev || 0, r = GUN[0] - TUR[0] + cos(e) * d; o[0] = TUR[0] + cos(a) * r; o[1] = GUN[1] + sin(e) * d; o[2] = sin(a) * r; return o; }
  seats(v) { for (const s of v.seats) { const h = s.hip0 ||= s.hip, a = v.turret || 0, x = h[0] - TUR[0]; if (s.hip === h) s.hip = h.slice(); s.hip[0] = TUR[0] + cos(a) * x - sin(a) * h[2]; s.hip[2] = sin(a) * x + cos(a) * h[2]; s.yaw = a; } }
  /** Turret 40, gun 20 degrees a second towards what the pilot looks at. */
  aim(v, t, dt) { const l = v.toLocal(t[0], t[1], t[2], [0, 0, 0]), x = l[0] - TUR[0], z = l[2], r = hypot(x, z), a = atan2(z, x), e = clamp(atan2(l[1] - GUN[1], max(1, r - 1.4)) + r * 9.81 / (2 * 900 * 900), -.14, .35), d = wrap(a - (v.turret || 0)); v.turret = wrap((v.turret || 0) + clamp(d, -.7 * dt, .7 * dt)); v.elev = (v.elev || 0) + clamp(e - (v.elev || 0), -.35 * dt, .35 * dt); this.seats(v); }
  step(me, keys, dt) {
    const Y = this.sys, G = Y.G; if (me?.spec.track2 && me.driven && !me.dead) { const v = me, t = Y.arms.aim(v, 3000); this.aim(v, t, dt); v.load = max(0, (v.load || 0) - dt); if (keys.fire && !v.load) this.fire(v); }
    for (const v of Y.list) if (v.spec.track2) { if (v.recoil > 0) v.recoil = max(0, v.recoil - dt * .9); if (!v.asleep) { const w = v.rate(1), T = v.spec.track / 2; v.runL = ((v.runL || 0) + (v.vf - w * T) * dt) % 1e4; v.runR = ((v.runR || 0) + (v.vf + w * T) * dt) % 1e4; } }
    for (let i = this.shells.length; i--;) { const b = this.shells[i], n = 2; let end = (b.t += dt) > 6; for (let k = 0; k < n && !end; k++) { const h = dt / n, s = hypot(...b.v), d = [b.v[0] / s, b.v[1] / s, b.v[2] / s], hit = G.solids.raycast(b.p, d, s * h + .1, { skip: b.by }), w = G.ocean.heightAt(b.p[0], b.p[2]); if (hit) { G.solids.strike({ pos: hit.point, dir: d, energy: 6e6, impulse: 9000, radius: .35, what: 'shell', mat: 'steel', by: b.by }, hit); G.world.explode(hit.point.slice(), 4.6, 1.0); end = true; } else if (b.p[1] < w) { G.world.emit('splash', [b.p[0], w, b.p[2]], 1.4); end = true; } else { for (let c = 0; c < 3; c++) b.p[c] += b.v[c] * h; b.v[1] -= 9.81 * h; } } if (end) this.shells.splice(i, 1); }
  }
  fire(v) {
    const Y = this.sys, G = Y.G, a = v.toWorld(...this.gun(v, MUZZLE), [0, 0, 0]), b = v.toWorld(...this.gun(v, 0), [0, 0, 0]), l = hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), d = [0, 1, 2].map(i => (a[i] - b[i]) / l); v.load = 4.5; v.recoil = .45; this.shells.push({ p: a, v: d.map((x, i) => x * 900 + v.vel[i]), t: 0, by: v }); if (this.shells.length > 8) this.shells.shift(); const J = 18 * 900 * .9; v.push(b, [-d[0] * J, -d[1] * J, -d[2] * J]); v.wake();
    G.effects?.handle?.({ type: 'impact', pos: [a[0] + d[0], a[1] + d[1], a[2] + d[2]], strength: 1.2, normal: d }); G.effects?._glow?.(a[0] + d[0] * 1.5, a[1] + d[1] * 1.5, a[2] + d[2] * 1.5, .09, 2.5, 6, 60, 34, 14); Y.noise.launch(a); Y.noise.crash?.(a, 14, 9000); if (v === Y.me) Y.cam.hit(.35);
  }
  /** On the spot: tracks run against each other. After each step of a driven tank. */
  turn(v) { const I = v.inp, s = I.steer || 0; if (v.on < 2 || !s || v.dead || !(v.engine > .05)) return; const slow = clamp(1 - abs(v.vf) / 6, 0, 1); if (!slow) return; const want = -s * .75 * slow, k = clamp(want - v.rate(1), -.2, .2); v.turn(1, k * v.spec.I[1]); }
  /** All parts of a tank. */
  pose(v, V, K, s) {
    const N = K.parts, P = K.pivots, L = K.track, R = K.radius, t = v.turret || 0, e = v.elev || 0, c = cos(t), n = sin(t); for (let i = 0; i < N.length; i++) { const p = N[i], q = P[p], off = v.off.has(p) ? 0 : 1; const j = L.indexOf(p); if (j >= 0) { V.part(s, i, ax(0, 0, 1, -((j < 9 ? v.runR : v.runL) || 0) / R[j]), q, 0, 0, 0, off); continue; }
      if (p === 'rotor' || p === 'hood') V.part(s, i, ax(0, 1, 0, -t), q, 0, 0, 0, off); else if (p === 'tail') { const x = q[0] - TUR[0], b = v.recoil > 0 ? min(.32, (.45 - max(0, v.recoil - .38) * 6.4 < 0 ? 0 : v.recoil * .75)) : 0, ce = cos(e / 2), se = sin(e / 2), cy = cos(-t / 2), sy = sin(-t / 2); Q[0] = sy * se; Q[1] = sy * ce; Q[2] = cy * se; Q[3] = cy * ce; V.part(s, i, Q, q, c * (x - cos(e) * b) - x, -sin(e) * b, n * (x - cos(e) * b), off); } else V.part(s, i, ID, q || Z, 0, 0, 0, off); }
  }
}
const ID = [0, 0, 0, 1], Z = [0, 0, 0], q0 = [0, 0, 0, 1], ax = (x, y, z, a) => { const s = sin(a / 2); q0[0] = x * s; q0[1] = y * s; q0[2] = z * s; q0[3] = cos(a / 2); return q0; };
void SPECS; void asin; void DT;
