// All ships at war: who is with whom, one captain for each, orders from outside. No three import; navalWar.js adds the picture, armory.js and boarding.js the people.
import { Captain, big } from './captain.js';
import { Shells } from './shells.js';
import { armed } from './arsenal.js';
import { seaway } from './seaway.js';
import { fixed } from './close.js';
export class War {
  constructor(G, on = () => {}) { this.G = G; this.on = on; this.ships = new Map(); this.sides = new Map(); this.shells = new Shells({ G, riddle: v => { const c = this.ships.get(v.id); if (c && Math.random() < .12) c.crew = Math.max(0, c.crew - .5); }, on: (t, s, d) => { if (t === 'blast') this.shaken(d); on(t, s, d); } }); this.t = 0; this.turn = 0; this.crews = null; this.sail = () => 1; this.f = []; this.say = () => {}; this.name = v => (v.bp.name || v.bp.kind); this.off = G.factions.on((a, b, war) => { if (war) this.wake(); }); }
  sideOf(v) { return this.sides.get(v.id) || 'crew:' + v.id; }
  setSide(v, side) { const was = this.sideOf(v); if (side) this.sides.set(v.id, side); else this.sides.delete(v.id); const c = this.ships.get(v.id); if (c) c.side = this.sideOf(v); this.crews?.side?.(v, was, this.sideOf(v)); }
  ship(v, make = true) { let c = this.ships.get(v.id); if (c && c.v !== v) { this.ships.delete(v.id); c = null; } if (!c && make && v.bp.kind !== 'iceberg') { c = new Captain(this, v); c.side = this.sideOf(v); this.ships.set(v.id, c); } return c || null; }
  hostile(a, b) { const F = this.G.factions; return F.hostile(a.side, b.side) || F.hostile('crew:' + a.v.id, 'crew:' + b.v.id) || F.hostile(a.side, 'crew:' + b.v.id) || F.hostile('crew:' + a.v.id, b.side); }
  foes(c) { const L = this.f; L.length = 0; for (const o of this.ships.values()) if (o !== c && this.hostile(c, o)) L.push(o); return L; }
  /** Everyone whose people are at war gets a captain and goes to stations. */
  wake(will = false) { const V = this.G.world.vessels.filter(v => v.bp.kind !== 'iceberg' && v.bodies.some(b => b.alive)); for (let i = 0; i < V.length; i++) for (let j = i + 1; j < V.length; j++) { const a = 'crew:' + V[i].id, b = 'crew:' + V[j].id, F = this.G.factions, A = this.sideOf(V[i]), B = this.sideOf(V[j]); if (F.hostile(A, B) || F.hostile(a, b) || F.hostile(A, b) || F.hostile(a, B)) for (const v of [V[i], V[j]]) { const c = this.ship(v); if (will) c.will = true; if (c.state === 'calm') { c.calmT = 0; c.set('fight'); } } } }
  /** will: the player wants this war, so nobody runs from it. Raiders who find their own prey pass { will: false }: then a ship without guns looks at the odds first. */
  declare(a, b, { will = true } = {}) { if (!a || !b || a === b) return false; for (const v of [a, b]) { const c = this.ship(v); if (!c) return false; if (c.state === 'surrendered' || c.state === 'taken') { c.captor = null; c.set('calm'); } else if (c.state === 'abandoned') { c.told.clear(); c.why('has been abandoned: nobody is left to fight'); } c.told.clear(); c.said = ''; if (will) c.will = true; } const F = this.G.factions; F.anger(this.sideOf(a), this.sideOf(b), 1, true); F.anger('crew:' + a.id, 'crew:' + b.id, 1, true); if (this.sideOf(a) !== 'crew:' + a.id) F.anger(this.sideOf(a), 'crew:' + b.id, 1, true); if (this.sideOf(b) !== 'crew:' + b.id) F.anger('crew:' + a.id, this.sideOf(b), 1, true); this.wake(); return true; }
  /** A short line for the player: `c` does something. Those that explain why nothing happens always come through. */
  line(c, t, must) { if (!must && this.t - (this.lineT ?? -9) < 1.2) return; this.lineT = this.t; this.say(c, t); }
  /** Sea routes are worked out one a second at most. */
  route(T, ax, az, bx, bz, need) { this.routes = (this.routes || 0) + 1; return seaway(T, ax, az, bx, bz, need); }
  peace(a = null, b = null) { const F = this.G.factions; for (const c of this.ships.values()) for (const d of this.ships.values()) { if (c === d || a && c.v !== a && d.v !== a || b && c.v !== b && d.v !== b) continue; F.peace(c.side, d.side); F.peace('crew:' + c.v.id, 'crew:' + d.v.id); F.peace(c.side, 'crew:' + d.v.id); F.peace('crew:' + c.v.id, d.side); } for (const c of this.ships.values()) if ((!a || c.v === a || c.v === b || c.state !== 'calm' && c.target && !this.foes(c).length) /* and whoever has no enemy left now */ && !c.lost) { c.set('calm'); c.target = null; c.board = null; c.want = null; c.will = false; c.act = null; c.told.clear(); } }
  /** Out of her depth: a ship without teeth runs from one with guns. */
  weak(c, T) { return !c.will && !fixed(c) && c.teeth() < 1 && T.teeth() > 1.5 && !c.style.board && !c.style.swarm; }
  hands(c) { return Math.max(.15, c.crew / Math.max(1, c.crew0)); }
  driven(v) { const G = this.G; return G.rig?.mode === 'chase' && G.selected?.vessel === v && G.control !== 'foot'; }
  torpedoNear(c) { let b = null, D = 300; for (const s of this.shells.list) if (s.kind === 'torpedo' && s.target === c.v && s.phase) { const p = c.b.pos, d = Math.hypot(s.p[0] - p[0], s.p[2] - p[2]) - c.len / 2; if (d < D) { D = d; b = s; } } return b; }
  shaken(q) { for (const c of this.ships.values()) { const b = c.b; if (Math.hypot(b.pos[0] - q.p[0], b.pos[1] - q.p[1], b.pos[2] - q.p[2]) < b.radius + q.r * 2 + 20) c.shaken(q.p, q.r * Math.min(1.3, q.pw)); } }
  fireAt(v, p, kind = null, vel = null) { const c = this.ship(v); if (!c || !c.mounts.length && !c.stores.length || c.state === 'abandoned') return false; const ref = p?.pos ? p : null, o = ref ? ref.pos : p; if (!o || !isFinite(o[0] + o[1] + o[2])) return false; c.ordered = { p: [o[0], o[1], o[2]], v: vel ? [vel[0], vel[1], vel[2]] : null, t: 14, kind, ref }; if (ref) return c.mounts.some(m => m.works && (m.g.aa || !m.g.old && !m.g.light)); return c.mounts.some(m => m.works); }
  status(v) { const c = this.ships.get(v.id); if (!c) return { state: 'calm', morale: 1, crew: v.bp.crew?.count ?? 0, armed: armed(v.bp), target: null, captor: null }; return { state: c.state, morale: c.morale, crew: c.crew, armed: c.teeth() >= 1, target: c.target?.v || null, captor: c.captor || null, doing: c.doing, flood: c.flood, guns: c.mounts.filter(m => m.works).length }; }
  step(dt) {
    this.t += dt; const V = this.G.world.vessels; for (const [id, c] of this.ships) if (!V.includes(c.v)) { this.ships.delete(id); this.sides.delete(id); this.G.factions.drop('crew:' + id); this.on('gone', c); for (const o of this.ships.values()) if (o.target === c) o.target = null; }
    this.shells.step(dt); for (const c of this.ships.values()) c.step(dt);
  }
  clear() { this.shells.clear(); this.ships.clear(); this.sides.clear(); }
}
export { big };
