// Patrol cars that answer the calls of the people's response (src/people/response.js): nearest free car, lights and siren, the shortest way through the streets, two officers get out and go on foot.
import { guideTo } from './traffic.js';
const { hypot, abs, random } = Math;
export class Crew {
  constructor(T) { this.T = T; this.units = []; this.t = 0; this.rest = 0; }
  clear() { this.units.length = 0; this.rest = 0; }
  get aid() { return this.T.sys.G.people?.ashore?.aid; }
  step(dt) {
    if ((this.t += dt) < .4) return; const h = this.t, T = this.T, S = T.sys, aid = this.aid; this.t = 0; this.rest -= h; if (!aid || !T.near) return; const cam = S.G.camera;
    for (let i = this.units.length; i--;) { const u = this.units[i], v = u.v, c = u.call; if (!v.alive || v.dead || v === S.me) { this.off(u, i); continue; } u.t += h; const dx = c.pos[0] - v.pos[0], dz = c.pos[2] - v.pos[2], D = hypot(dx, dz);
      if (!u.out) { if (!aid.calls.includes(c) && D > 60 || u.t > 90) { this.off(u, i); continue; } if (v.rail) { if (hypot(u.at[0] - c.pos[0], u.at[1] - c.pos[2]) > 25) this.guide(u); if (u.stop && D > 75) u.stop = false; if (u.t > 1 && (u.stop || this.near(u, D, v.rail.v))) { u.stop = true; if (v.rail.v < .6) this.deploy(u); } } else if (v.speed < 1 && (D < 40 || !v.auto || v.auto.bad > 5)) this.deploy(u); }
      else if (u.t > 60 && !aid.calls.includes(c)) { v.siren = false; this.units.splice(i, 1); } }
    for (const c of aid.calls) { if (S.G.disaster?.covers?.(c.pos)) continue; /* the emergency services have it */ if (c.kind !== 'crime' && c.kind !== 'monster' || c.age > 45 || c.age < 1.5 || this.rest > 0) continue; const n = this.units.filter(u => u.call === c).length; if (n >= (c.kind === 'monster' ? 2 : 1) + (c.age > 20 ? 1 : 0) || this.units.length > 3) continue; if (hypot(c.pos[0] - cam.position.x, c.pos[2] - cam.position.z) > 380) continue;
      let b = null, bd = 420; for (const v of T.cars) if (v.kind === 'patrol' && v.rail && !v.rail.unit && !v.rail.gone) { const d = hypot(v.pos[0] - c.pos[0], v.pos[2] - c.pos[2]); if (d < bd) { bd = d; b = v; } } if (!b) for (let k = 0; k < 12 && !b; k++) b = T.enter(cam, false, 'patrol') || null; this.rest = b ? 3 : 1.5; if (!b) continue; const u = { v: b, call: c, t: 0, at: [1e9, 0], out: false, on: true }; b.rail.unit = u; b.siren = true; b.lamps = true; this.units.push(u); this.guide(u); }
  }
  /** Close enough: beside the place, or as near as this street comes to it. */
  near(u, D, v) { const p = u.D ?? 1e9; u.D = D; return D < 14 + v * .9 || D < 48 && D > p - v * .1; }
  guide(u) { const c = u.call.pos; u.at = [c[0], c[2]]; const r = u.v.rail; if (r) r.path.guide = guideTo(c[0], c[2]); }
  off(u, i) { u.on = false; u.v.siren = false; if (u.v.rail) { u.v.rail.unit = null; u.v.rail.path.guide = null; } this.units.splice(i, 1); }
  deploy(u) {
    const v = u.v, T = this.T, S = T.sys, aid = this.aid; u.out = true; u.t = 0; if (v.rail) T.free(v); v.auto = null; v.ai = false; v.inp.brake = 1; v.siren = true; v.quit = 0;
    for (const s of [v.seats[0], v.seats[1]]) { let p = s.person; if (!p || p.role !== 'guard') { if (p && !p.isPlayer) { s.person = null; p.remove?.(); } p = aid.officer(v.toWorld(s.hip[0], 0, s.hip[2], [0, 0, 0])); if (!p) continue; s.person = p; S.seatIn(p, v, s); } setTimeout(() => { if (!v.alive || s.person !== p || p.gone) return; S.exit(p, {}); aid.go(p, u.call); }, 450 + random() * 500); }
  }
}
void abs;
