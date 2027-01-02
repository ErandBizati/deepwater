// Who comes when something happens in the city: patrol officers on their beat, and medics with a bag. Somebody has to see it and call; then the nearest who are free run there, or two more arrive from round the corner.
// They take sides through G.factions: whoever shoots or blows things up among people makes the 'guards' angry. All invented, no real force.
import { netOf, nearestNode } from './brain.js';
const R = Math.random, SIDE = 'guards', TMP = [];
export class Response {
  constructor(M, A) { this.M = M; this.A = A; this.G = M.G; this.calls = []; this.beat = 0; this.t = 0; this.n = 0; }
  clear() { this.calls.length = 0; this.t = 0; }
  /** by: the person who calls. kind: 'crime' | 'hurt' | 'monster' | 'fire'. who: whoever did it (needs .faction). The same trouble is only reported once in a while. */
  call(pos, kind, who = null) { for (const c of this.calls) if (Math.hypot(c.pos[0] - pos[0], c.pos[2] - pos[2]) < 40 && c.kind === kind) { c.who ||= who; if (c.sent) { c.age = Math.min(c.age, 20); c.pos[0] = pos[0]; c.pos[1] = pos[1]; c.pos[2] = pos[2]; } return c; } if (this.calls.length > 5) return null; const c = { pos: [...pos], kind, who, t: 4 + R() * 5, age: 0, sent: false, list: [] }; this.calls.push(c); return c; }
  /** Somebody armed did this among people. */
  offence(who, k) { if (who?.faction && who.faction !== SIDE && who.faction !== 'civil') this.G.factions?.anger?.(SIDE, who.faction, k); else if (who?.health && who.faction === 'civil') { who.data.wanted = (who.data.wanted || 0) + k; if (who.data.wanted > .5) { who.faction = 'outlaw:' + who.id; this.G.factions?.anger?.(SIDE, who.faction, 1); } } }
  busy(p) { return p.brain?.mode === 'respond' || p.brain?.mode === 'fight' || p.brain?.mode === 'help'; }
  /** A place on the pavement near pos that the camera cannot see. */
  corner(pos, r0, r1) { const N = netOf(this.G); if (!N?.n) return null; for (let i = 0; i < 16; i++) { const a = R() * 6.283, r = r0 + R() * (r1 - r0), n = nearestNode(N, pos[0] + Math.cos(a) * r, pos[2] + Math.sin(a) * r, 24); if (n < 0 || N.kind[n] !== 0) continue; if (Math.hypot(N.x[n] - pos[0], N.z[n] - pos[2]) < r0 * .7) continue; if (i < 13 && this.A.P.view.sees(N.x[n], N.y[n] + .9, N.z[n])) continue; return [N.x[n], N.y[n] + .1, N.z[n]]; } return null; }
  officer(at) { const p = this.M.spawn({ pos: at, yaw: R() * 6.28, role: 'guard', faction: SIDE, look: { kind: 'guard' } }); if (!p) return null; p.amb = true; p.data.patrol = true; p.weapon = null; try { this.G.guns?.give?.(p, 'pistol'); this.G.guns?.aim?.(p, { on: false }); } catch (e) { console.warn('patrol', e.message); } p.brain.nerve = 1; return p; }
  medic(at) { const p = this.M.spawn({ pos: at, yaw: R() * 6.28, role: 'medic', look: { kind: 'medic' } }); if (p) { p.amb = true; p.data.patrol = true; p.brain.nerve = 1; } return p; }
  send(c) {
    const role = c.kind === 'hurt' ? 'medic' : 'guard', want = 2; let have = 0; for (const p of c.list) if (!p.gone && p.awake) have++;
    this.M.each(c.pos[0], c.pos[2], 130, p => { if (have >= want || p.role !== role || !p.data.patrol || !p.awake || this.busy(p) || p.isPlayer || p.ctl !== 'brain') return; have++; this.go(p, c); });
    if (have < want && this.M.list.length < 300 && !this.G.disaster?.covers?.(c.pos)) { const at = this.corner(c.pos, 45, 95); if (at) for (; have < want; have++) { const p = role === 'medic' ? this.medic(at) : this.officer(at); if (!p) break; at[0] += .9; this.go(p, c); } } c.sent = true;
  }
  go(p, c) { c.list.push(p); const b = p.brain; if (!b.respond) return; b.release(); b.mode = 'respond'; b.call = c; b.t = 60; b.node = -1; p.acting = null; p.fear = 0; }
  step(dt) {
    if ((this.t -= dt) > 0) return; const h = .5 - this.t; this.t = .5; const L = this.M.list; for (let i = this.calls.length - 1; i >= 0; i--) { const c = this.calls[i]; c.age += h; if (!c.sent && (c.t -= h) <= 0) this.send(c); if (c.age > 70) this.calls.splice(i, 1); }
    // now and then an officer on the beat, where there are people to look after
    if ((this.beat -= h) > 0) return; this.beat = 6; if (!this.A.amb.on || this.A.amb.n < 25) return; let n = 0; for (const p of L) if (p.role === 'guard' && p.data.patrol) n++; if (n >= 3) return; const cam = this.G.camera.position, at = this.corner([cam.x, 0, cam.z], 40, 120); if (at) this.officer(at);
  }
}
void TMP;
