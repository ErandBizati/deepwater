// The player takes part: E beside a gun mans it, E at a plank or line crosses with the boarders. No three import.
// player/actions.js asks every entry of G.uses what E would do here: use(player) -> { text, run() } or null.
import { toLocal, toWorld } from '../sim/math.js';
const a3 = [0, 0, 0], b3 = [0, 0, 0], Z = [0, 0, 0];
export class CrewUse {
  constructor(X) {
    this.X = X; this.G = X.G; this.gun = null; this.trip = null; this.down = false; (X.G.uses ||= []).push(P => this.offer(P));
    if (typeof addEventListener === 'function') { // set before the player's own listeners, so a manned gun gets the button and the fists do not
      addEventListener('pointerdown', e => { if (!this.gun || e.button !== 0 || this.G.control !== 'foot') return; this.down = true; e.preventDefault(); e.stopImmediatePropagation(); }, { capture: true });
      addEventListener('pointerup', e => { if (e.button === 0) this.down = false; }, { capture: true });
      addEventListener('keydown', e => { if (!this.gun || e.repeat || !['KeyE', 'KeyF', 'Space', 'Escape'].includes(e.code)) return; e.preventDefault(); e.stopImmediatePropagation(); this.leave(); }, { capture: true }); }
  }
  offer(P) {
    const c = P?.c, v = c?.ref?.v; if (!v || this.gun || this.trip) return null; const p = c.pos;
    for (const A of this.X.board.acts) for (const l of A.lines) { if (l.hp <= 0 || l.throw < 1) continue; const mine = v === A.a.v, e = mine ? l.a : v === A.b.v ? l.b : null; if (e && Math.hypot(e[0] - p[0], e[2] - p[2]) < 2.2 && Math.abs(e[1] - 1 - p[1]) < 1.6) return { text: 'E  ' + (l.plank >= 1 ? 'cross the plank' : 'cross by the line'), run: () => this.cross(P, A, l, mine) }; }
    let best = null, D = 1e9; for (const m of this.X.war.ship(v)?.mounts || []) { m.look(); if (!m.works || m.k === 'big') continue; m.world(a3, 0, 0, 0); const d = Math.hypot(a3[0] - p[0], a3[2] - p[2]) - m.g.foot * m.s; if (d < 1.5 && d < D && Math.abs(a3[1] - p[1]) < 1.6) { D = d; best = m; } } return best ? { text: 'E  man the ' + best.g.name, run: () => this.man(P, best) } : null;
  }
  man(P, m) { const c = P.c; P.unpress?.(); m.player = true; m.stow(); this.gun = { P, m, v: m.v }; this.down = false; const back = -(m.g.piv[0] + .95); m.world(a3, back, 0, 0); const g = this.G.solids.groundAt(a3[0], a3[1] + .6, a3[2], .6, 1.6, c.skip); this.gun.at = toLocal(m.b.M, a3[0], g ? g.point[1] : a3[1], a3[2], [0, 0, 0]); this.eye(P, m); P.anim?.perform?.('handset', undefined, { in: .25 }); P.hud?.say?.('Mouse aims and fires · E leaves the gun'); P.helpT = 0; }
  /** While somebody mans a gun the camera looks along it: over the muzzle outside the port for a gun below deck, else over the breech. The player's own camera comes back with leave(). */
  eye(P, m) { const cam = P.cam; if (!cam?.update) return; const E = [0, 0, 0], below = m.k === 'cannon'; cam.update = function (...a) { Object.getPrototypeOf(this).update.apply(this, a); const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw); if (below) { m.tip(E, 0); E[0] += cy * .15; E[1] += .55; E[2] += sy * .15; } else { m.world(E, m.g.piv[0], m.g.piv[1], 0, true); const b = 1.6 + m.g.foot * m.s; E[0] -= cy * b; E[1] += 1.1 + b * .18; E[2] -= sy * b; } for (let i = 0; i < 3; i++) this.pos[i] = E[i]; }; m.dir(a3); cam.yaw = Math.atan2(a3[2], a3[0]); cam.pitch = Math.asin(Math.max(-1, Math.min(1, a3[1]))); }
  leave() { const g = this.gun; if (!g) return; if (g.P.cam) { delete g.P.cam.update; g.P.cam.cut?.(); } this.gun = null; this.down = false; g.m.player = false; g.m.stow(); g.P.anim?.endAct?.(); g.P.hud?.say?.(''); }
  /** Over with the others, along the same way as they take. */
  cross(P, A, l, mine) { this.trip = { P, A, l, mine, u: 0, T: .6 + Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1], l.b[2] - l.a[2]) / (l.plank >= 1 ? 2.6 : 2), from: [...P.c.pos], plank: l.plank >= 1 }; P.unpress?.(); P.c.detach?.(); const side = this.X.war.sideOf(A.a.v); if (mine && P.p && !P.p.solo) P.p.faction = side; }
  step(dt) {
    const g = this.gun, t = this.trip; if (g) { const { P, m } = g, c = P.c; m.look(); m.step(dt); if (!P.on || !m.works || !this.G.world.vessels.includes(g.v) || this.G.control !== 'foot' || P.p?.alive === false || P.p?.state === 'ragdoll') { this.leave(); return; }
      if (c.ref?.b !== m.b) c.attach(m.v, m.b); for (let i = 0; i < 3; i++) { c.loc[i] = g.at[i]; c.rel[i] = 0; } toWorld(m.b.M, ...g.at, c.pos); c.want.speed = 0; c.want.jump = false; m.dir(b3); c.yaw = c.want.yaw = Math.atan2(b3[2], b3[0]);
      const cam = P.cam, y = cam.yaw, e = cam.pitch, R = Math.min(m.g.max * .6, 260), ce = Math.cos(e); m.world(a3, m.g.piv[0], m.g.piv[1], 0); b3[0] = a3[0] + Math.cos(y) * ce * R; b3[1] = a3[1] + Math.sin(e) * R; b3[2] = a3[2] + Math.sin(y) * ce * R; const h = this.X.war.shells.cast(a3, [Math.cos(y) * ce, Math.sin(e), Math.sin(y) * ce], R, m.v); m.lay(h ? h.point : b3, Z, dt); m.crewed = 1; const C = this.X.war.ship(m.v); if (m.queue > 0) C.rest(m, dt); else if (this.down && m.wait <= 0 && C.free(m)) { m.byHand = true; C.shoot(m); if (!m.g.light) this.down = false; } return; }
    if (t) { const { P, l } = t, c = P.c, T = t.mine ? t.A.b : t.A.a, s = t.mine ? l.a : l.b, e = t.mine ? l.b : l.a; if (!P.on || l.hp <= 0 || P.p?.alive === false || P.p?.state === 'ragdoll') { this.trip = null; return; } t.u = Math.min(1, t.u + dt / t.T); const u = t.u, k = u, top = s[1] + (e[1] - s[1]) * u + (t.plank ? .06 : -.2), q = Math.min(1, Math.min(u / .16, (1 - u) / .14)), n = q * q * (3 - 2 * q), end = u < .5 ? t.from[1] : e[1] - 1; for (const i of [0, 2]) { const x = t.from[i] + (e[i] - t.from[i]) * k; c.rel[i] = (x - c.pos[i]) / dt; c.pos[i] = x; } c.pos[1] = end + (top - end) * n; c.yaw = Math.atan2(e[2] - t.from[2], e[0] - t.from[0]); if (u >= 1) { this.trip = null; const y = c.yaw; P.c.place([c.pos[0] + Math.cos(y) * .5, c.pos[1] + .15, c.pos[2] + Math.sin(y) * .5], y); c.attach?.(T.v, T.b); } }
  }
  clear() { this.leave(); this.trip = null; }
}
