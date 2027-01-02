// G.aliens without the picture: who is there, who shoots, what is hit, what the people of the world do about it. No three.js here.
import { Works, clamp, rr, lin, len, sub, add, unit, dist, UP, DOWN, COL, jitter } from './works.js';
import { ARMS } from './arms.js';
import { Craft, CLASS } from './craft.js';
import { mind } from './mind.js';
import { Being } from './folk.js';
import { Flock } from './flock.js';
import { Defence } from './defence.js';
const R = Math.random, TAU = Math.PI * 2; export const MOODS = ['curious', 'abducting', 'hostile', 'invasion'];
export class Host extends Works {
  constructor(G, fx, sound) { super(G, fx, sound); this.list = []; this.beings = []; this.flocks = []; this.mood = 0; this.table = { ...ARMS }; this.def = new Defence(this); this.taken = []; this.made = 0; this.killed = 0; }
  get crowdN() { return this.list.length + this.beings.length + this.flocks.length; }
  busy() { return super.busy() || this.crowdN; }
  crafts() { return this.list; }
  // ------------------------------------------------------------------------------------------------ firing
  /** caster: { from(), faction, by, skip, bore } or a Person. Same answer as the magic's cast. */
  cast(id, caster, aim, power = 5, o = {}) {
    const S = this.table[id]; if (!S || this.live.length > 170) return null; const p = caster?.health ? caster : null; if (p && (p.gone || !p.awake)) return null;
    const c = { id, S, person: p, pos: caster.pos, from: caster.from, by: p || caster.by || null, skip: caster.skip, faction: p?.faction || caster.faction || 'player', power: clamp(+power || 5, 1, 10), bore: caster.bore, wild: o.wild, gap: o.gap, lead: o.lead, t: 0, wind: (o.quick ?? 1) * (S.wind || 0), seed: R() * 9, held: !!S.hold, down: true, seen: this.aimOf(aim), want: aim, dir: [1, 0, 0], done: false }; c.dir = unit(sub(c.seen.point, this.hand(c))); this.count[id] = (this.count[id] || 0) + 1;
    this.casts.push(c); this.sound('wind', S.school, this.hand(c), c); return { cast: c, aim: a => { c.want = a; }, release: () => { c.down = false; }, cancel: () => this.stop(c), get over() { return c.over || c.fired && !S.hold; } };
  }
  // ------------------------------------------------------------------------------------------------ solid shapes: craft, beings, drones, domes
  provider() {
    const self = this; return { id: 'aliens',
      raycast(o, d, max, skip) {
        let best = null, lim = max; const take = h => { if (h && h.dist < lim) { lim = h.dist; best = h; } }; for (const c of self.list) if (c !== skip && !c.gone) take(c.raycast(o, d, lim)); for (const b of self.beings) if (b !== skip && !b.gone) take(b.raycast(o, d, lim)); for (const f of self.flocks) take(f.raycast(o, d, lim, skip));
        for (const s of self.domes) { const q = s.at(), oc = sub(o, q), b = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2], cc = len(oc) ** 2 - s.r * s.r; if (cc <= 0) continue; const h = b * b - cc; if (h <= 0) continue; const t = -b - Math.sqrt(h); if (t > 0 && t < lim) { lim = t; const p = add(o, d, t); best = { point: p, normal: unit(sub(p, q)), dist: t, kind: 'shell', ref: s, mat: 'glass', vel: [0, 0, 0] }; } } return best;
      },
      sphere(x, y, z, r, add_, skip) { for (const c of self.list) if (c !== skip && !c.gone) c.sphere(x, y, z, r, add_); },
      strike(s, h) { if (h.kind === 'shell') h.ref.take(s.energy || 0, h.point); else if (h.kind === 'craft') h.ref.hurt(s.energy || 0, h.point, s.what, s.by); else if (h.kind === 'being') h.ref.hurt(s, h); else if (h.kind === 'drone') h.ref.flock.kill(h.ref); else return null; return true; } };
  }
  /** Explosions of the world. */
  handle(e) { if (e.type !== 'explosion' || !e.pos || !this.crowdN) return; const st = e.strength || .3, by = e.by || this.author(e.pos); for (const c of this.list) if (!c.gone && !(by && by === c)) c.blast(e.pos, st, by); for (const b of this.beings) if (!b.gone) b.blast(e.pos, st, by); for (const f of this.flocks) for (const q of [...f.a]) if (dist(q.p, e.pos) < 7 * st + 1) f.kill(q); }
  // ------------------------------------------------------------------------------------------------ who is there
  /** kind: scout | abductor | strider | mothership. at: a point on the ground or the sea. */
  spawn(kind, at, size, o = {}) {
    if (this.list.filter(c => c.alive).length >= 14) { this.say('That is enough craft for one sky'); return null; } if (kind === 'mothership' && this.list.filter(c => c.alive && c.kind === kind).length >= 2) { this.say('Two motherships fill the sky already'); return null; } const K = CLASS[kind], s = (size || K.def) / K.L, g = this.drop(at, 30, 60); let p;
    if (kind === 'strider') { p = [g[0], g[1] + 19 * s, g[2]]; if (this.sea(g[0], g[2]) - this.floor(g[0], g[2]) > 15 * s) { this.say('Too deep for it to stand here'); return null; } } else p = [g[0], g[1] + (kind === 'mothership' ? K.h[0] + 9 * s : lin(5, ...K.h) * Math.sqrt(Math.max(1, s))), g[2]];
    const c = new Craft(this, kind, p, size, o); c.goal = [...p]; c.home = [...g]; this.made++;
    if (kind === 'strider') { c.crouch = 2.1; this.thump(g, 14 * s, COL.beam, 9000, .7); this.put({ life: 1.6, draw(e, fx) { fx.cone([g[0], g[1] + 420, g[2]], g, 5 * s, 9 * s, COL.beam, 1.4 * Math.sin(Math.PI * e.t / 1.6), { rise: -14, seed: 3 }); } }); }
    else if (!o.quiet) { const up = kind === 'mothership' ? 620 : 170 * Math.sqrt(s); c.pos[1] += up; c.pos[0] -= Math.cos(c.yaw) * up * .7; c.pos[2] -= Math.sin(c.yaw) * up * .7; c.prev = [...c.pos]; c.vel = kind === 'mothership' ? [0, 0, 0] : [Math.cos(c.yaw) * 40, -40, Math.sin(c.yaw) * 40]; c.speed = kind === 'mothership' ? 2.2 : 1.7; c.arrive = kind === 'mothership' ? 30 : 5; if (kind === 'mothership') this.sound('omen', 'doom', p); }
    this.list.push(c); this.sound('cast', kind, c.pos, c.r); return c;
  }
  land(kind, at, o = {}) { if (this.beings.filter(b => b.alive).length >= 26) { this.say('Enough of them have landed'); return null; } const p = this.drop(at, 3, 60); if (this.wet(p[0], p[2])) p[1] = this.floor(p[0], p[2]); const b = new Being(this, kind, p, o); this.beings.push(b); this.made++; if (!o.quiet) { this.fx.burst(add(p, UP, 1), 60, 4, COL.beam, .025, .9, { up: 1 }); this.put({ life: 1.1, draw(e, fx) { fx.cone([p[0], p[1] + 60, p[2]], p, .7, 1.1, COL.beam, Math.sin(Math.PI * e.t / 1.1), { rise: -12, seed: 1 }); } }); this.sound('ping', 'beam', p); } return b; }
  moodOf(c) { return c.mood ?? this.mood; }
  setMood(m, c = null) { const k = typeof m === 'string' ? Math.max(0, MOODS.indexOf(m)) : m; for (const x of c ? [c] : [...this.list, ...this.beings]) { x.mood = c ? k : null; x.tgt = null; x.foe = null; x.hunt = false; x.fightT = x.flee = 0; this.halt(x); x.angry = 0; } if (!c) this.mood = k; }
  /** Whoever did it, as something with a place: a side such as crew:7 is that ship. */
  author_(by) { if (typeof by !== 'string') return by && typeof by === 'object' ? by : null; const m = /^crew:(\d+)/.exec(by); return m && this.G.world.vessels.find(v => v.id === +m[1]) || null; }
  provoked(c, by, E) { if (by.faction === 'aliens') return; c.foe = by; const m = this.moodOf(c); c.angry = (c.angry || 0) + E / c.max + .15; if (m === 0 && c.angry > .35 && c.kind !== 'scout' || m === 1 && c.angry > .8) c.fightT = this.t + 25; else if (m < 2) c.flee = this.t + 5; }
  halt(c) { if (c.shot) { c.shot.cancel(); c.shot = null; } if (c.beam) c.beam.want = false; c.wantOpen = 0; if (c.tellE) { c.tellE.over = true; c.tellE = null; } }
  dropAll(c) { const L = c.cargo.splice(0); if (c.beam) { c.beam.end(); c.beam = null; } L.slice(0, 30).forEach((r, i) => this.after(i * .12, () => this.giveBack(r, add(c.pos, [rr(-1, 1) * c.r * .3, -c.r * .15, rr(-1, 1) * c.r * .3]), add(c.vel, jitter(UP, .5), 3)))); }
  lost(c, by) { this.killed++; this.G.world.emit?.('downed', c.pos, 1, { craft: c.kind, by }); }
  /** The silence pulse reaches craft too. */
  onSilence(p, r, T, c) { for (const q of this.list) if (q !== c.by && q.alive && dist(q.pos, p) < r + q.r) q.silence(Math.min(T, 14) * clamp(60 / q.r, .15, 1)); for (const f of this.flocks) if (f.c !== c) for (const d of [...f.a]) if (dist(d.p, p) < r) f.kill(d); }
  /** A flock of drones for whoever fired. */
  swarm(c, n, T) { while (this.flocks.length > 3) this.flocks.shift(); const f = new Flock(this, c, this.hand(c), n, T); this.flocks.push(f); return f; }
  // ------------------------------------------------------------------------------------------------ things to look at, to lift, to fight
  /** o: weights for people, cars, props, ships, houses, monsters. f(pos, ref, kind) may refuse. -> { ref, kind, pos(), alive(), r } */
  pick(p, r, o, f) {
    let best = null, bv = 0; const G = this.G, see = (q, ref, kind, w) => { if (!q || !(w > 0)) return; const d = Math.hypot(q[0] - p[0], q[2] - p[2]); if (d > r || f && !f(q, ref, kind)) return; const v = w * (1.15 - d / r) * (.55 + .45 * R()); if (v > bv) { bv = v; best = { ref, kind }; } };
    if (o.people) { for (const q of G.people?.near?.(p[0], p[2], r) || []) if (q.alive && !q.gone && q.faction !== 'aliens' && !(q.isPlayer && G.control !== 'foot')) see(q.pos, q, 'person', o.people * (q.isPlayer ? 1.3 : 1)); const C = G.people?.crowd; if (C?.st) { const n = C.top ?? C.st.length; for (let i = 0; i < 24; i++) { const k = R() * n | 0; if (C.st[k]) see([C.wx[k], C.wy[k], C.wz[k]], k, 'crowd', o.people * .8); } } }
    if (o.cars) for (const v of G.vehicles?.list || []) if (!v.dead) see(v.pos, v, 'vehicle', o.cars * (v.pilot || v.driven ? 1.4 : 1)); if (o.props) for (const q of G.world.props) if (q.alive && !q.ghost) see(q.pos, q, 'prop', o.props);
    if (o.ships) for (const V of G.world.vessels) if (!V.hull?.ice) { const b = V.bodies.find(b => b.alive); if (b && !(b.wMaxY < 1)) see(b.pos, b, 'ship', o.ships); } if (o.houses) { const L = G.city?.near?.(p[0], p[2], Math.min(r, 260)) || []; for (let i = 0; i < Math.min(18, L.length); i++) { const b = L[R() * L.length | 0]; if (!b.gone) see([b.x, b.y || 0, b.z], b, 'house', o.houses * (.6 + Math.min(1, (b.H || 8) / 40))); } } if (o.monsters) for (const m of G.monsters?.list || []) if (m.alive && m.pos) see(m.pos, m, 'monster', o.monsters);
    if (!best) return null; if (best.kind === 'crowd') { const q = G.people.lift?.(best.ref); if (!q) return null; best.ref = q; best.kind = 'person'; } const q = best.ref, k = best.kind; best.pos = k === 'person' ? () => this.heart(q) : k === 'house' ? () => [q.x, (q.y || 0) + (q.H || 8) * .55, q.z] : k === 'ship' ? () => [q.pos[0], Math.max(q.pos[1], this.sea(q.pos[0], q.pos[2]) + 1), q.pos[2]] : () => [...(q.pos || q.p)]; best.alive = () => k === 'house' ? !q.gone : k === 'person' ? q.alive && !q.gone : k === 'vehicle' ? q.alive !== false && !q.dead : q.alive !== false && !q.gone; best.r = k === 'ship' ? q.radius : k === 'house' ? Math.max(q.W || 8, q.D || 8) / 2 : 1.5; return best;
  }
  // ------------------------------------------------------------------------------------------------ time
  step(dt) {
    if (!(dt > 0)) return; super.step(dt); if (!this.crowdN) return; const t0 = performance.now(), L = this.list;
    for (let i = L.length - 1; i >= 0; i--) { const c = L[i]; try { if (c.alive && c.held <= this.t) mind(this, c, dt); c.step(dt); c.beam?.step(dt); } catch (e) { this.oops('craft', e); if ((c.bad = (c.bad || 0) + 1) > 20) c.gone = true; } if (!Number.isFinite(c.pos[0] + c.pos[1] + c.pos[2] + c.vel[0] + c.vel[1] + c.q[0])) { this.oops('craft lost its numbers', c.kind); c.gone = true; } if (c.gone) { this.halt(c); c.beam?.end(); L.splice(i, 1); } }
    for (let i = 0; i < L.length; i++) for (let k = i + 1; k < L.length; k++) { const a = L[i], b = L[k]; if (!a.alive || !b.alive || a.kind === 'strider' || b.kind === 'strider') continue; const d = sub(a.pos, b.pos), l = len(d) || 1, m = (a.kind === 'mothership' || b.kind === 'mothership' ? Math.max(a.r, b.r) * .55 : a.r + b.r) + 4; if (l < m) { const q = (m - l) * 3 * dt / l, w = b.mass / (a.mass + b.mass); for (let e = 0; e < 3; e++) { a.vel[e] += d[e] * q * w; b.vel[e] -= d[e] * q * (1 - w); } } }
    for (let i = this.beings.length - 1; i >= 0; i--) { const b = this.beings[i]; try { b.step(dt); } catch (e) { this.oops('being', e); if ((b.bad = (b.bad || 0) + 1) > 20) b.gone = true; } if (b.gone) { b.end(); this.beings.splice(i, 1); } } for (let i = this.flocks.length - 1; i >= 0; i--) { const f = this.flocks[i]; f.step(dt); if (!f.a.length) this.flocks.splice(i, 1); } this.def.step(dt); this.cpu.step += (performance.now() - t0) * .05;
  }
  draw(dt) { const t0 = performance.now(); super.draw(dt); if (!this.crowdN) return; const fx = this.fx, a = this.G.world.alpha ?? 1; for (const c of this.list) { c.skin(a); this.shine(c, fx, dt); c.beam?.draw(fx, dt); } for (const b of this.beings) { b.skin(a); b.draw(fx, dt); } for (const f of this.flocks) f.draw(fx, dt, a); this.cpu.draw += (performance.now() - t0) * .05; }
  /** Lamps, shield and trail of a craft. */
  shine(c, fx, dt) {
    const p = c.rpos, s = c.s, k = c.kind; if (c.sh > 0 && this.t - c.shT < .8) fx.glyph(20, p, c.r * (k === 'mothership' ? 1.02 : 1.12), COL.shield, .42 * (1 - (this.t - c.shT) / .8), { age: this.t - c.shT, a: Math.atan2(c.hitAt?.[2] || 0, c.hitAt?.[0] || 1) / TAU, seed: c.seed });
    if (!c.alive || c.offT) { if (c.offT && R() < dt * 8) fx.arc(add(p, jitter([0, 0, 0], 1), c.r * .7), add(p, jitter([0, 0, 0], 1), c.r * .7), COL.pulse, .02 * s, .12, 2); if (!c.alive && !c.rest && !c.down && k !== 'mothership') fx.light(p, [1, .5, .2], 1500 * s); return; } const v = len(c.vel), low = [p[0], p[1] - c.r * .22, p[2]];
    if (k === 'scout') { fx.beamLight(c, low, DOWN, 1.1, COL.beam, 260 * s * s * (1 + v * .02), 1.5 * s); const L = c.trail ||= [null, null]; for (let i = 0; i < 2; i++) { const q = c.at([-2.5, -.2, i ? 3.6 : -3.6]); if (v > 10 && L[i]) fx.streak(L[i], q, .02 * s, .10 * s, COL.beam, 1, .35 + v * .004, c.seed + i, c.t); L[i] = q; } } else if (k === 'abductor') fx.beamLight(c, low, DOWN, 1.15, COL.beam, 2600 * s * s, 9 * s); else if (k === 'strider') fx.beamLight(c, add(p, DOWN, 3 * s), DOWN, 1.1, COL.beam, 700 * s * s, 2 * s);
    else { fx.beamLight(c, [p[0], p[1] - 12 * s, p[2]], DOWN, 1.15, COL.beam, Math.min(3e5, 9000 * s * s), 14 * s); const veil = .30 + .70 * (1 - clamp((c.t - 18) / 30, 0, 1)); /* damp air streams round it: thick when it comes, a thin scarf later */ fx.cone([p[0], p[1] - c.r * .26, p[2]], [p[0], p[1] + c.r * .34, p[2]], c.r * 1.42, c.r * 1.42, COL.beam, veil * Math.min(1, c.t / 3), { kind: 5, seed: c.seed, rise: .012 + .002 * Math.min(8, v) }); }
    if (c.shineAt) { const m = c.mouth(), d = dist(m, c.shineAt); fx.cone(m, c.shineAt, .25 * s, .9 + d * .06, COL.beam, .5, { kind: 3, seed: c.seed }); fx.beamLight(c.shineAt, m, unit(sub(c.shineAt, m)), .12, COL.beam, 30 * d + 200, .4); }
    this.sound('loop', k, p, clamp(.4 + v / 60, .4, 1.2)); if (c.hp < c.max * .45 && R() < dt * 7) this.smoke(c.at([rr(-.5, .5) * c.K.r, .5, rr(-.4, .4) * c.K.r]), clamp(c.r * .09, .4, 9), c.hp < c.max * .25);
  }
  clear() { for (const c of this.list) { c.beam?.end(); c.pilot = null; } for (const b of this.beings) b.end(); this.list.length = this.beings.length = this.flocks.length = 0; this.taken.length = 0; this.mood = 0; this.def.clear(); super.clear(); }
}
