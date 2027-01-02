// G.volt: where the current of a lightning bolt goes. Storm, tool, spell and weapon all end here: strike({ pos, level 1..10, vessel?, by? }).
// Salt water spreads it over the surface, so the field falls with the square of the distance; a steel hull hands it to railings, wet decks and the sea around her; timber leads it down the mast.
import { env } from '../core/env.js';
const R = Math.random, rr = (a, b) => a + (b - a) * R(), clamp = (x, a, b) => x < a ? a : x > b ? b : x, hyp = Math.hypot, TAU = 6.2832;
const RAIL = 3, SWIM = 11, FLOAT = 14, LIE = 13, OUT = 18, FEEL = 120; // FEEL: J below which muscles only tingle; OUT: how many of a crowd step out as whole persons for one bolt
/** Energy that goes through a body, J. In the sea at d metres from a bolt of level l; 900 J and more stop breathing or the heart. */
export const dose = (d, l) => Math.min(8000, 900 * ((2.5 + 1.7 * l) / Math.max(d, .6)) ** 2);
/** Farthest distance at which a swimmer still feels it. */
export const reach = l => (2.5 + 1.7 * l) * Math.sqrt(900 / FEEL);
export class Voltage {
  constructor(G) { this.G = G; this.lights = []; this.bt = 1e9; this.stats = { bolts: 0, shocked: 0, dead: 0 }; }
  sea(x, z) { return this.G.ocean.heightAt(x, z); }
  wet(x, z) { return this.sea(x, z) > (this.G.terrain?.heightAt?.(x, z) ?? -99) + .15; }
  strike({ pos: p, level = 5, vessel = null, by = null }) {
    if (!p || !Number.isFinite(p[0] + p[1] + p[2])) return 0; const G = this.G, l = clamp(level, 1, 10), y = this.sea(p[0], p[2]), W = this.wet(p[0], p[2]); this.stats.bolts++; let n = 0;
    if (vessel) n = this.ship(vessel, p, l, by); else if (W && p[1] < y + 3) { n = this.shocks(p, l, by, reach(l), d => dose(d, l), q => q.sea); for (const V of G.world.vessels) { const b = V.bodies[0]; if (!b?.alive || V.bp.hullMaterial === 'wood' || hyp(b.pos[0] - p[0], b.pos[2] - p[2]) > b.radius + 6 + 2 * l) continue; const m = b.matrix, x = p[0] - b.pos[0], z = p[2] - b.pos[2], u = x * m[0] + z * m[2], w = x * m[8] + z * m[10], d = hyp(Math.max(0, Math.abs(u) - (b.max[0] - b.min[0]) / 2), Math.max(0, Math.abs(w) - (b.max[2] - b.min[2]) / 2)); if (d < 3 + 1.6 * l) { G.disasters?.blackout?.(V, .4 + l * .5 * (1 - d / (3 + 1.6 * l))); const gap = d; n += this.shocks(p, l, by, 34 + 5 * l, d => dose(4 + gap + d * .22, l) * .4, q => q.rail && q.V === V); /* steel carries it along the rails much farther than water does */ } } this.splash(p, y, l); }
    else n = this.shocks(p, l, by, 3 + l, d => dose(d, l) * (env.storm > .4 ? .5 : .22), q => !q.sea); // on land: the step between two feet, worse on wet ground
    return n;
  }
  /** A ship is hit. Steel: everybody at the rails, everybody near the spot on a wet deck, and swimmers close to her side. Timber: those at the foot of the mast. */
  ship(V, p, l, by) {
    const steel = V.bp.hullMaterial !== 'wood', wet = env.storm > .4 || env.rain > .2, b = V.bodies[0], m = b?.matrix; let n = this.shocks(p, l, by, 60, d => dose(Math.max(1, d - 5) * (wet ? 1 : 1.5), l) * .6, q => q.V === V && q.out);
    if (!steel || !m) return n; n += this.shocks(p, l, by, 34 + 5 * l, d => dose(4 + d * .22, l) * .5, q => q.V === V && q.rail);
    const hx = (b.max[0] - b.min[0]) / 2, hz = (b.max[2] - b.min[2]) / 2; n += this.shocks([b.pos[0], this.sea(b.pos[0], b.pos[2]), b.pos[2]], l, by, b.radius + 14, (d, x, z) => { const X = x - b.pos[0], Z = z - b.pos[2], u = Math.abs(X * m[0] + Z * m[2]), w = Math.abs(X * m[8] + Z * m[10]); return dose(3 + hyp(Math.max(0, u - hx), Math.max(0, w - hz)) * 1.4, l) * .5; }, q => q.sea);
    this.crawl(V, b, p, l); return n;
  }
  /** Everyone within r for whom who(q) holds gets J(distance) joules. */
  shocks(p, l, by, r, J, who) {
    const P = this.G.people, C = P?.crowd; let n = 0; if (!P) return 0; const q = { sea: false, rail: false, out: false, V: null }, done = this.done ||= new Set(); done.clear();
    for (const a of P.near?.(p[0], p[2], r) || []) { if (a.gone) continue; const x = a.pos[0], z = a.pos[2]; q.sea = !!a.swimming || a.pos[1] < this.sea(x, z) - .1; q.V = a.on?.vessel || a.ref?.vessel || a.ref || null; q.out = !q.sea; q.rail = q.out && !!q.V?.bodies && this.edge(q.V, x, z); if (!who(q)) continue; const e = J(hyp(x - p[0], z - p[2], q.sea ? 0 : a.pos[1] + 1 - p[1]), x, z); if (e < FEEL) continue; done.add(a); this.jolt(a, e, by); n++; }
    if (!C?.st) return n; let step = 0; const L = []; for (let i = 0; i < C.top; i++) { const s = C.st[i]; if (!s || s === LIE) continue; const x = C.wx[i], z = C.wz[i], y = C.wy[i], h = hyp(x - p[0], z - p[2]); if (h > r) continue; q.sea = s === SWIM || s === FLOAT; q.V = C.sh[i] >= 0 ? C.decks[C.sh[i]]?.V : null; q.rail = s === RAIL; q.out = !q.sea && y > this.sea(x, z); if (!who(q)) continue; const d = q.sea ? h : hyp(h, y + 1 - p[1]), e = J(d, x, z); if (e >= FEEL) L.push([e, i, d]); }
    L.sort((a, b) => b[0] - a[0]); for (const [e, i, d] of L) { n++; C.fear[i] = 1; let a = null; if (step < OUT && P.lift) { try { a = P.lift(i); } catch {} } if (a?.hit) { step++; this.jolt(a, e, by); continue; }
      const dead = R() < clamp((e - 700) / 6000, 0, .8); this.stats.shocked++; if (dead) { C.life[i] = 0; this.stats.dead++; } if (e > 250) P.soon?.(i, rr(-.6, .6), .7, rr(-.6, .6), { aware: dead ? 0 : e > 900 ? .15 : .6 }, d); }
    return n;
  }
  /** Within reach of the railing: less than 1.6 m from the outline of the hull, narrower towards bow and stern. */
  edge(V, x, z) { const b = V.bodies[0], m = b?.matrix; if (!m || !b.max) return false; const X = x - b.pos[0], Z = z - b.pos[2], u = Math.abs(X * m[0] + Z * m[2]) / ((b.max[0] - b.min[0]) / 2), w = Math.abs(X * m[8] + Z * m[10]), hz = (b.max[2] - b.min[2]) / 2 * (u < .6 ? 1 : Math.sqrt(Math.max(0, 1 - ((u - .6) / .42) ** 2))); return w > hz - 1.6; }
  jolt(a, e, by) { this.stats.shocked++; a.hit({ what: 'shock', energy: e, impulse: 0, radius: .05, dir: [0, -1, 0], pos: [a.pos[0], a.pos[1] + (a.swimming ? 1.2 : .2), a.pos[2]], by }, a.swimming ? 'spine3' : R() < .5 ? 'footL' : 'footR'); }
  // ------------------------------------------------------------------------------------------------ the picture
  bolts() { return this.G.disasters?.fx?.bolts || null; }
  splash(p, y, l) {
    const G = this.G, B = this.bolts(), q = [p[0], y, p[2]]; G.disasters?.fx?._wake?.(); B?.surface?.(q, l, (x, z) => this.wet(x, z) ? this.sea(x, z) + .06 : NaN);
    this.light([p[0], y - 1.4, p[2]], 900 * l * l, 4 + l * .5, .34); this.light([p[0], y + 1.5, p[2]], 500 * l * l, 2, .22);
    const E = G.effects; E?.splash?.(p[0], p[2], .5 + .16 * l); for (let i = 0, n = 2 + l * .4 | 0; i < n; i++) { const a = R() * TAU, u = rr(.3, 2.2), s = rr(.5, 1.1) * (.5 + .14 * l); E?.blastPuff?.(q[0] + Math.cos(a) * s, y + .3, q[2] + Math.sin(a) * s, Math.cos(a) * u, rr(1, 3.5), Math.sin(a) * u, rr(.8, 1.9), s * .8, s * 2.6, .13, .95, .96, .98, true); }
  }
  /** Over the plates of a hull down to the sea, close to the steel. */
  crawl(V, b, p, l) {
    const B = this.bolts(), W = this.G.world; if (!B?.path) return; this.G.disasters.fx._wake?.(); const n = 2 + l * .35 | 0; for (let i = 0; i < n; i++) { const a = R() * TAU, dx = Math.cos(a), dz = Math.sin(a), P = [[...p]]; for (let k = 1; k <= 7; k++) { const r = k * 1.6, X = p[0] + dx * r, Z = p[2] + dz * r, h = W.raycast([X, p[1] + 3, Z], [0, -1, 0], p[1] + 14, true); if (!h || h.vessel !== V) break; P.push([h.point[0] + rr(-.4, .4), h.point[1] + .06, h.point[2] + rr(-.4, .4)]); } if (P.length > 2) B.path(P, .035 + .004 * l, l); }
    this.light([p[0], p[1] + 1.5, p[2]], 700 * l * l, 2, .24);
  }
  light(pos, power, size, life) { const g = this.G.pipeline?.glows; if (!g?.add) return; if (this.lights.length > 5) this.lights.shift().o.remove(); const o = g.add({ pos, color: [.55, .75, 1], power, size, flicker: 1.5 }); o._w = 1; this.lights.push({ o, power, t: 0, life }); }
  // ------------------------------------------------------------------------------------------------ doors
  handle(e) { if (e.type !== 'lightning' || !e.pos || e.done) return; e.done = true; const [x, y, z] = e.pos, v = e.vessel && this.G.world.vessels.includes(e.vessel) ? e.vessel : null; if (!v && y > Math.max(this.sea(x, z), this.G.terrain?.heightAt?.(x, z) ?? -99) + 6) return; this.strike({ pos: e.pos, level: e.level || clamp((e.strength || 1) * 4, 1, 10), vessel: v }); }
  step(dt) {
    for (let i = this.lights.length - 1; i >= 0; i--) { const q = this.lights[i]; q.t += dt; if (q.t > q.life) { q.o.remove(); this.lights.splice(i, 1); } else q.o.power = q.power * Math.exp(-q.t / q.life * 3) * (Math.sin(q.t * 90) > -.3 ? 1 : .25); }
    const b = this.G.sky?._bolt; if (!b) return; if (env.storm > .5 && b.t < this.bt - 1e-6 && !b.hide) this.storm(b); this.bt = b.t;
  }
  /** The storm's own lightning. Most of it is miles away and only seen; it hits the sea there all the same. Now and then one comes down near by, on the tallest thing around. */
  storm(b) {
    const c = this.G.camera.position, D = this.G.disasters; if (this.wet(b.x, b.z)) this.strike({ pos: [b.x, this.sea(b.x, b.z), b.z], level: 4 }); if (!D?.strikeAt || (this.gap = (this.gap || 0) + 1) < 4 || R() > .3) return; this.gap = 0; const a = R() * TAU, r = rr(140, 700); D.strikeAt([c.x + Math.cos(a) * r, 0, c.z + Math.sin(a) * r], 3);
  }
  clear() { for (const q of this.lights) q.o.remove(); this.lights.length = 0; this.bt = 1e9; }
}
