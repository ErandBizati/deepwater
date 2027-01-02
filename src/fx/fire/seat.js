// Where a fire after a hit stands. The blast tells only a point in the air; here every tongue gets a foot of its own on what is left under it, rides on it (bend, dents, ship motion),
// drops to the next deck when its plate goes and dies when nothing is left or the sea comes. Nothing under the whole fire: burnable plating close by, else oil on the water, else it is over.
// Emitters ask for it with e.wound = metres of the blast. From then on: e.own (this file draws the tongues), e.at (smoke rises from the feet), e.pos = middle of the feet, e.lost = nothing burns any more.
import { toWorld } from '../../sim/math.js'; import { SPACING } from '../../sim/substanceFluid.js'; import { env } from '../../core/env.js';
const R = Math.random, clamp = (v, a, b) => v < a ? a : v > b ? b : v, DOWN = [0, -1, 0], b2 = [0, 0], w3 = [0, 0, 0], o3 = [0, 0, 0];
/** Undeformed place on a hull -> where it is drawn. */
export function drawn(V, b, x, y, z, o) {
  if (V.maxDent > .05) { const q = V.dentCell(x, y, z) * 3; if (q >= 0) { x += V.dent[q]; y += V.dent[q + 1]; z += V.dent[q + 2]; } }
  if (V.bendMax > .05) { V.bendAt(x, b2); y += b2[0]; z += b2[1]; } return toWorld(b.matrix, x, y, z, o);
}
export class Seats {
  constructor(G) { this.G = G; this.t = 0; this.now = 0; }
  sea(x, z) { return this.G.ocean?.heightAt(x, z) ?? 0; }
  /** What lies under a point: a foot, or null (air, sea, a loose thing that will not stay). */
  under(x, y, z, down) {
    o3[0] = x; o3[1] = y; o3[2] = z; const h = this.G.world.raycast(o3, DOWN, down, true), g = this.G.terrain?.heightAt?.(x, z) ?? -1e9, w = this.sea(x, z);
    if (h?.vessel && h.point[1] > g) return h.point[1] > w + .15 && h.voxel >= 0 ? { V: h.vessel, v: h.voxel, l: h.local.slice() } : null;
    return g > w + .1 && y - g < down && g < y ? { p: [x, g, z] } : null;
  }
  /** Torn off and flying: no bed for a fire. */
  flung(f) { if (!f.V) return false; const a = f.V.bodies[f.V.owner[f.v]], b = f.V.bodies[0]; return a !== b && !!a?.vel && !!b?.vel && Math.hypot(a.vel[0] - b.vel[0], a.vel[1] - b.vel[1], a.vel[2] - b.vel[2]) > 4; }
  /** World place of a foot into w3, false when it no longer holds. */
  place(f) {
    if (f.p) { w3[0] = f.p[0]; w3[1] = f.p[1]; w3[2] = f.p[2]; return true; }
    const V = f.V, b = V.bodies[V.owner[f.v]]; if (!b?.alive || !this.G.world.vessels.includes(V)) return false; drawn(V, b, f.l[0], f.l[1], f.l[2], w3); return V.integrity[f.v] > 0;
  }
  /** The bed of flames: places in a sunflower pattern over the crater, so that every hit of the same power burns with the same mass of fire. Sizes go by the place in the row, not by chance. */
  take(e) {
    const r = e.wound, p = e.pos, F = e.feet = [], n = e.n = clamp(Math.round(3.5 + .95 * r), 5, 28), R0 = e.bed = clamp(r * .56, .8, 16); e.own = true; e.born = this.now; e.tall = clamp(1.2 * r ** .68, .8, 8.2); e.q0 = Math.floor(R() * 4) * .25; e.wet = 0;
    const V0 = this.G.world.raycast([p.x, p.y + Math.min(4, r * .5), p.z], DOWN, r * 1.4 + 3, true)?.vessel; e.V = V0 || null;
    for (let i = 0; i < n * 3 && F.length < n; i++) { const a = i * 2.39996 + e.q0 * 6, d = Math.sqrt((i % n + .5) / n) * R0 * (i < n ? 1 : i < n * 2 ? .8 : 1.3), f = this.under(p.x + Math.cos(a) * d, p.y + Math.max(1, r * .55), p.z + Math.sin(a) * d, r * 1.95 + 3); if (f && !this.flung(f)) this.foot(e, f, d / R0); }
    if (r > 4) for (let i = 0; i < 8; i++) { const a = i * .785 + .3, d = [Math.cos(a), i & 1 ? -.12 : .06, Math.sin(a)], h = this.G.world.raycast([p.x, p.y - r * (i & 1 ? .24 : .08), p.z], d, r * .8, true); if (!h?.vessel || !(h.voxel >= 0) || h.dist < r * .25 || h.point[1] < this.sea(h.point[0], h.point[2]) + .3) continue; const f = { V: h.vessel, v: h.voxel, l: h.local.slice() }; this.foot(e, f, .8); f.edge = 1; } // out of the rooms that were torn open, up their edges
    if (F.length < 3) this.slick(p.x, p.z, r);
    e.at = o => { const L = e.feet, f = L[R() * L.length | 0]; if (f) { o.x = f.x; o.y = f.y; o.z = f.z; } else { o.x = p.x; o.y = p.y; o.z = p.z; } }; this.keep(e);
  }
  slick(x, z, r) { this.G.substances?.slick?.ignite(x, z, r); } // oil that leaked out burns on the waves (substances.js draws it there)
  foot(e, f, q) { const F = e.feet, i = e.k = (e.k || 0) + 1, u = i * .618 % 1; q = Math.min(q, .9); this.place(f); f.x = w3[0]; f.y = w3[1]; f.z = w3[2]; f.sd = e.q0 + u * .249; f.a = 0; f.hp = 1; f.q = q; f.u = u; f.low = i % 5 > 2; F.push(f); }
  /** A few times a second: is the plate still there, has the sea come? What lost its plate falls to the next one below. While the wreck still settles, a lost place is found again near by. */
  keep(e) {
    const F = e.feet, p = e.pos, age = this.now - e.born; for (let i = F.length - 1; i >= 0; i--) { const f = F[i]; let ok = this.place(f) && !this.flung(f); if (!ok) { const g = this.under(f.x, f.y + .6, f.z, 14); if (g) { f.V = g.V; f.v = g.v; f.l = g.l; f.p = g.p; f.edge = 0; ok = this.place(f); f.dy = ok ? clamp(f.y - w3[1], 0, 8) : 0; } } if (!ok || w3[1] < this.sea(w3[0], w3[2]) + .1 || f.hp <= 0) F.splice(i, 1); }
    if (F.length > 2 && age < 14 && !e.wet) for (let i = 0; i < 5 && F.length < e.n; i++) { const a = R() * 6.283, d = Math.sqrt(R()) * e.bed, f = this.under(p.x + Math.cos(a) * d, p.y + e.wound * .5, p.z + Math.sin(a) * d, e.wound * 1.9 + 3); if (f && !this.flung(f)) this.foot(e, f, d / e.bed); }
    e.lost = !F.length; if (e.lost) { e.rate = 0; return; }
    if (e.wound > 4 && !e.wet) { const g = e.grow = clamp((age - 8) / 22, 0, 1) * .35, want = Math.round(e.n * g); if ((e.more || 0) < want && F.length < e.n * 1.7) { const a = (e.more = (e.more || 0) + 1) * 2.39996, d = e.bed * (1 + 1.2 * g), f = this.under(p.x + Math.cos(a) * d, p.y + e.wound * .5, p.z + Math.sin(a) * d, e.wound * 1.9 + 3); if (f && !this.flung(f)) { this.foot(e, f, .9); f.low = true; } } } // it eats its way outward: paint, furniture, deck planks. Bounded, unlike the burning cells of thermal.js: one bomb does not burn down a steel ship
    { let m = -1e9, m2 = -1e9; for (const f of F) if (f.y > m) { m2 = m; m = f.y; } else if (f.y > m2) m2 = f.y; e.rim = Math.min(m2 > -1e8 ? m2 : m, p.y + 9); }
    if (e.wound > 4 && (e.oilT = (e.oilT || 0) + 1) % 5 === 0) this.slick(p.x, p.z, e.wound + 6); // and lights the oil that has leaked out beside the ship
  }
  /** Water: from any hose, as drops (substances.js), or a crew that says where it aims. litres within reach of a flame wear it down; a big fire takes the whole crew a good while. */
  douse(x, y, z, r, k) { let n = 0; for (const e of this.G.effects?.emitters || []) { const F = e.feet; if (!F) continue; for (const f of F) { const d = Math.hypot(f.x - x, (f.y - y) * .6, f.z - z); if (d < r) { f.hp -= k * (1 - .5 * d / r); f.dry = 0; e.wet = 1; } n++; } } return n; }
  drops(dt) {
    const S = this.G.substances?.F; if (!S?.n || !this.any) return; for (const e of this.G.effects.emitters) { const F = e.feet; if (!F?.length) continue; const p = e.pos, lim = e.bed + 5; for (const f of F) f.l3 = 0;
      for (let i = 0; i < S.n; i++) { if (S.kind[i] !== this.water) continue; const x = S.x[i], y = S.y[i], z = S.z[i]; if (Math.abs(x - p.x) > lim || Math.abs(z - p.z) > lim || Math.abs(y - p.y) > lim) continue; const v = SPACING[S.cls[i]] ** 3 * 1000 * S.m[i]; for (const f of F) if (Math.abs(x - f.x) < 1.8 && Math.abs(z - f.z) < 1.8 && Math.abs(y - f.y) < 2.5) f.l3 += v; }
      for (const f of F) if (f.l3 > 1) { f.hp -= dt * Math.min(1, f.l3 / 25) / (4 + .5 * e.tall); f.dry = 0; e.wet = 1; } }
  }
  step(dt) {
    if ((this.t += dt) < .25) return; const T = this.t; this.t = 0; this.any = 0; this.water ??= this.G.substances?.kindId?.('water') ?? -9; for (const e of this.G.effects?.emitters || []) if (e.wound > 0 && e.rate > .02) { this.any++; if (!e.feet) this.take(e); else this.keep(e); this.warm(e, T); for (const f of e.feet) if (f.hp < 1 && (f.dry = (f.dry || 0) + T) > 3) f.hp = Math.min(1, f.hp + T * .02); } this.drops(T);
    const L = this.G.effects?.emitters; if (this.lamps) for (const [e, g] of this.lamps) if (!L.includes(e) || e.lost) { g.remove(); this.lamps.delete(e); }
  }
  /** Size of the whole fire at this moment, 0..1: runs over the crater in the first seconds, sinks to low flames at the end. */
  flames(fv, dt, wx, wz) {
    this.now += dt; for (const e of this.G.effects?.emitters || []) { const F = e.feet; if (!F?.length) continue; let x = 0, y = 0, z = 0, sum = 0; const k = Math.min(1, e.rate * 1.5), H = e.tall, m = F.length, age = this.now - e.born, big = H > 2.2, fill = e.fix || 1, gap = e.bed * Math.sqrt(3.14 / e.n), wide = e.wound > 4 ? 4.5 : 1.2;
      for (const f of F) {
        if (this.place(f)) { f.x = w3[0]; f.dy = (f.dy || 0) * Math.max(0, 1 - dt * 6); f.y = w3[1] + f.dy; f.z = w3[2]; } const on = age > f.q * wide ? 1 : 0; f.a += (Math.min(k, on) * Math.min(1, f.hp * 1.6) - f.a) * Math.min(1, dt * (big ? .9 : 2)); x += f.x; y += f.y; z += f.z; if (f.a < .02) continue;
        const s = f.sd * 4 % 1, u = .92 + .10 * Math.sin(this.now * 1.3 + s * 40) + .07 * Math.sin(this.now * 2.9 + s * 71), live = .16 + .84 * f.a; let h = H * (1 - .5 * f.q * f.q) * u * live * fill, w; // a connected bed of low, wide flames; every second or third place sends up a tall, narrow tongue
        if (f.low) { h *= .50 + .14 * f.u; w = Math.min(gap * .80, h * .95); } else { h *= .80 + .34 * f.u; w = Math.max(.25, Math.min(gap * .62, h * .30)); } if (f.edge) { h *= .75; w *= .85; } w *= fill;
        const c = big ? 1.15 : 1; sum += w * h * f.a; const deep = big && !f.edge ? clamp((e.rim ?? f.y) - f.y, 0, 9) * f.a : 0; /* down in a crater the fire fills the hole and comes out over its edge */ fv.add(f.x, f.y - .05 * h, f.z, Math.max(.22, w * (1 + .03 * deep)), h + deep * .8, Math.min(1, f.a * 1.4), f.sd, 0, wx * c, wz * c, big ? .35 : .7);
      }
      if (sum > 0 && !e.wet && m > 2) { let a = 0; for (const f of F) a += f.a * f.a; const want = .225 * e.n * gap * H * (1 + (e.grow || 0)) * Math.min(1, a / m); e.fix = clamp(fill * (1 + (Math.sqrt(want / sum) - 1) * Math.min(1, dt * 1.5)), .75, 1.6); } /* the same power, the same mass of fire, however few places are left to stand on */ e.area = sum; e.top = H * .8 * Math.min(1, .3 + sum / Math.max(1, e.n * gap * .55 * H * .6)); e.pos.x += (x / m - e.pos.x) * Math.min(1, dt * 5); e.pos.y += (y / m - e.pos.y) * Math.min(1, dt * 5); e.pos.z += (z / m - e.pos.z) * Math.min(1, dt * 5);
      if (big) this.lamp(e, sum); }
  }
  /** What the flames stand on gets hot (thermal.js): paint chars and goes out with them, a cabin, a hold or timber takes fire and goes on burning when the first flames are long gone. Small fires do not get that far.
      kW per m2 inside flames of that height; what the blast laid open lights at once here and there. */
  warm(e, dt) {
    const S = this.G.substances; if (!S?.thermal || e.wet || !(e.rate > .2) || !(e.tall > 1.3)) return; const kw = Math.min(90, 10 + 11 * e.tall) * Math.min(1, e.rate * 1.3) * (e.oil ? 1.3 : 1), first = !e.lit; e.lit = true;
    for (const f of e.feet) { if (!f.V || !(f.a > .15) && !first || !this.G.world.vessels.includes(f.V)) continue; const t = S.thermal(f.V), c = t.cellOfVoxel(f.v); if (!t.expose) return; if (first && t.stuff[c] > 2 && (e.tall > 2 || t.stuff[c] > 5) && R() < Math.min(.5, .06 * e.tall) * (t.stuff[c] > 5 ? 3 : 1)) t.ignite(c); if (first && !e.oil && t.hasOil && e.wound > 3 && this.tank(f)) { e.oil = true; e.tall *= 1.4; } const k = kw * Math.min(1, f.a * 1.2) * f.hp; t.expose(c, k, dt); const up = c + t.D[0]; if (up < t.n && t.solids[up]) t.expose(up, k * .8, dt); const n = c + t.step2[(R() * 6) | 0]; if (n >= 0 && n < t.n) t.expose(n, k * .55, dt * 2); }
  }
  /** Did the blast open a tank with oil in it? Then the fire burns out of that, black, tall and for minutes. */
  tank(f) { const V = f.V, bp = V.bp, c = bp.cell, O = bp.origin; for (const r of V.rooms) { if (r.content !== 'oil' || (r.oil ?? r.volume) < r.capacity * .04) continue; const B = bp.rooms[r.index]; if (!B) continue; let d = 0; for (let a = 0; a < 3; a++) d = Math.max(d, O[a] + B.min[a] * c - f.l[a], f.l[a] - O[a] - (B.max[a] + 1) * c); if (d < 3 * c) return true; } return false; }
  /** Fire lights the wreckage round it. */
  lamp(e, sum) { const P = this.G.pipeline?.glows; if (!P) return; const L = this.lamps ||= new Map(); let g = L.get(e); if (!g) L.set(e, g = P.add({ pos: [e.pos.x, e.pos.y, e.pos.z], color: [1, .43, .13], power: 0, size: 2, flicker: 1.3 })); const nt = Math.min(1, (env.u.uNight?.value ?? 0) * 1.4); g.pos[0] = e.pos.x; g.pos[1] = e.pos.y + e.tall * .55; g.pos[2] = e.pos.z; g.power = 17 * sum * (.22 + .78 * nt); g.size = Math.min(6, e.bed * .4); }
  clear() { if (this.lamps) for (const g of this.lamps.values()) g.remove(); this.lamps?.clear(); }
}
