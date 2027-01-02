// What the aliens and the oddities share, without three.js: aiming, blows, things that live for a while (all from the magic's core), blasts with a look of their own, and the beam that lifts by real weight.
import { Magic, clamp, rr, lin, ss, len, sub, add, unit, dist, mix } from '../magic/core.js';
export { clamp, rr, lin, ss, len, sub, add, unit, dist, mix };
const R = Math.random, TAU = Math.PI * 2; export const UP = [0, 1, 0], DOWN = [0, -1, 0], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], flat = v => { const l = Math.hypot(v[0], v[2]) || 1; return [v[0] / l, 0, v[2] / l]; }, jitter = (d, k) => unit([d[0] + rr(-k, k), d[1] + rr(-k, k), d[2] + rr(-k, k)]), fin = p => !!p && Number.isFinite(p[0] + p[1] + p[2]);
export const COL = { beam: [.40, .88, 1], cut: [.80, .42, 1], heat: [1, .36, .06], bolt: [.36, 1, .52], well: [.70, .55, 1], ash: [.55, .95, 1], pulse: [.45, .62, 1], sound: [.75, .85, 1], swarm: [1, .32, .45], shield: [.40, .82, 1], amber: [1, .60, .16], doom: [.72, .90, 1] };
/** Rises to 1, stays, falls. */
export const swell = (t, T, a = .4, b = .8) => ss(0, a, t) * (1 - ss(T - b, T, t));

export class Works extends Magic {
  constructor(G, fx, sound) { super(G, fx, sound); this.quiet = {}; }
  provider() { return null; }
  /** Like the magic's, but the crowd is only woken while there is room: the pool of single people is for everybody (340), and a beam over a liner would fill it alone. */
  folk(p, r, crowd = 24, h = 1e9) { return super.folk(p, r, (this.G.people?.persons?.length || 0) > 190 ? 0 : crowd, h); }
  drop(p, up = 2, down = 30) { const y = this.top(p[0], p[2]), h = this.G.solids?.groundAt?.(p[0], p[1], p[2], up, down); return [p[0], Math.max(y, h ? h.point[1] : -1e9), p[2]]; }
  say(t) { this.G.hud?.toast?.(t); }
  /** Presses houses down: a blow while it is small, flat ground as soon as it is as wide as a house. p on the ground. */
  raze(p, r, k = .9) { const C = this.G.city; if (!C) return; if (r > 11 && C.trample) C.trample(p, Math.min(r, 200), k * 1.6); else C.damage?.(add(p, UP, Math.min(3, r * .4)), r, k); }
  /** At most once in s seconds. */
  now_(k, s) { const q = this.quiet[k]; if (q !== undefined && this.t - q < s && this.t >= q) return false; this.quiet[k] = this.t; return true; }
  /** 1 from a distance, little for a camera in the middle of it. */
  dim(p, r) { const c = this.G.camera?.position, d = c ? Math.hypot(c.x - p[0], c.y - p[1], c.z - p[2]) / r : 9, k = clamp((d - .2) / 1.1, 0, 1); return .08 + .92 * k * k; }
  /** Everything loose within r is pushed: dv in m/s in the middle. A negative dv pulls. */
  shove(c, p, r, dv, up = .35, hurt = 0, who = 14) {
    for (const q of this.folk(p, r, who)) { if (q === c.by) continue; const d = dist(q.pos, p), k = 1 - d / r, u = unit(sub(q.pos, p)), s = dv * k * 76; this.hurt(c, q, { pos: this.heart(q), dir: unit([u[0] * Math.sign(s), u[1] * Math.sign(s) + up, u[2] * Math.sign(s)]), energy: hurt * k, impulse: Math.abs(s), what: 'blunt' }); }
    this.loose(p, r, (q, d, m) => { const u = unit(sub(q.pos, p)), k = dv * (1 - d / r) * Math.min(1, Math.cbrt(4000 / Math.max(m, 1)) + .15); this.nudge(q, [u[0] * k, u[1] * k + Math.abs(k) * up, u[2] * k]); });
    for (const V of this.G.world.vessels) for (const b of V.bodies) if (b.alive && dist(b.pos, p) < r + b.radius) { const u = unit(sub(b.pos, p)), k = Math.sign(dv) * Math.min(b.mass * Math.abs(dv) * .3, 4e6 * Math.abs(dv)) * clamp(1.2 - dist(b.pos, p) / (r + b.radius), 0, 1); b.wake?.(); b.impulse?.(b.pos[0], b.pos[1], b.pos[2], u[0] * k, u[1] * k * .3 + Math.abs(k) * up * .5, u[2] * k); }
  }
  /** Rings, light and a jolt round a heavy blow. */
  thump(p, r, col, I, life = .5) { const n = this.dim(p, r); this.shake(p, r * 1.3); this.fx.flash(p, col, I * n, life * .7); const g = this.drop(p); this.put({ life, p: [...p], draw(e, fx) { const k = e.t / life; fx.glyph(22, e.p, r * (.15 + .95 * Math.sqrt(k)), col, (1 - k) ** 2 * .9 * n, { age: e.t, seed: e.seed }); fx.glyph(2, g, r * (.2 + 1.3 * Math.sqrt(k)), col, (1 - k) ** 1.6, { age: k, seed: e.seed }); } }); }
  /** A thing that flies. o: { p, v, r, life, g, home, turn, fly(e, dt), hit(e, h, d), draw } */
  bolt(c, o) {
    return this.put({ life: 9, last: [...o.p], ...o, step: (e, dt) => {
      if (e.g) e.v[1] -= e.g * dt; const H = e.home; if (H && !H.gone && H.alive !== false) { const to = sub(this.heart(H), e.p), l = len(to), s = len(e.v), k = 1 - Math.exp(-dt * (e.turn || 4) * (1 + 6 / (l + 2))); e.v = mix(e.v, [to[0] / l * s, to[1] / l * s, to[2] / l * s], k); const q = len(e.v) || 1; e.v = e.v.map(x => x / q * s); }
      o.fly?.(e, dt); const s = len(e.v), d = unit(e.v), h = this.ray(e.p, d, s * dt + (e.r || .1), c.skip ?? c.by); e.last = e.p; if (h) { e.p = add(h.point, h.normal || UP, .05); e.over = true; o.hit(e, h, d); return; } e.p = add(e.p, e.v, dt); e.dir = d;
    } });
  }
  /** Fires what is on fire in this game: people, trees, substances, buildings, ships. */
  kindle(p, r, k = 1) { const G = this.G; G.substances?.ignite?.(p, r); G.substances?.heat?.({ pos: p, radius: r, celsius: 900 + 500 * k, rate: .35 * k }); G.terrain?.trees?.ignite?.(p[0], p[2], r); }
  /** Keeps a force on ships for as long as e lives. */
  field_(e, f) { this.fields.push(f); const end = e.end, undo = e.undo, off = () => { const i = this.fields.indexOf(f); if (i >= 0) this.fields.splice(i, 1); }; e.end = x => { off(); end?.(x); }; e.undo = x => { off(); undo?.(x); }; return e; }
  onSea(x, z) { return this.wet(x, z); }
  /** Moves somebody or something out of the world: taken aboard. Returns what is needed to put it back. */
  take(q, kind) {
    if (kind === 'person') { if (q.isPlayer || q.gone) return null; const r = { kind, look: q.look, role: q.role, faction: q.faction, alive: q.alive }; q.remove?.(); return r; }
    if (q.wake && q.spec) { if (q.driven) return null; const r = { kind: 'vehicle', id: q.kind || q.spec.id, mass: q.mass, paint: q.paint }; for (const s of q.seats || []) if (s.person?.isPlayer) return null; this.G.vehicles.remove(q); return r; }
    if (q.alive !== undefined && q.size) { const r = { kind: 'prop', id: q.kind, mass: q.mass }; this.G.world.removeProp(q); return r; } return null;
  }
  giveBack(r, p, v = [0, 0, 0]) {
    const G = this.G; try { if (r.kind === 'vehicle') return G.vehicles.spawn(r.id, p, R() * TAU, { vel: v, paint: r.paint }); if (r.kind === 'prop') return G.world.spawnProp(r.id, p, v); if (r.kind === 'person') { const q = G.people?.spawn?.({ pos: p, yaw: R() * TAU, role: r.role, faction: r.faction, look: r.look }); q?.ragdoll?.(true, { vel: v }); if (q && !r.alive) q.health?.kill?.('dropped'); return q; } } catch (e) { this.oops('drop', e); } return null;
  }
  plunge(c, v, p = c.pos, r = c.r) { const G = this.G, k = clamp(v / 25, .2, 1.8), q = [p[0], this.sea(p[0], p[2]), p[2]]; G.waterFx?.splash?.({ pos: q, vel: [0, v * .4, 0], radius: Math.min(r * .8, 60), energy: Math.min(4e8, .5 * c.mass * v * v * .01), kind: 'body' }); if (r > 40) { const n = Math.min(16, 6 + (r / 25 | 0)); for (let i = 0; i < n; i++) this.after(R() * .9 + .05 * (i % 4), () => { const t = (i + R() * .7) / n * TAU, m = r * (.55 + .4 * R()), x = q[0] + Math.cos(t) * m, z = q[2] + Math.sin(t) * m; if (this.wet(x, z)) G.waterFx?.splash?.({ pos: [x, this.sea(x, z), z], vel: [Math.cos(t) * v * .5, v * .6, Math.sin(t) * v * .5], radius: Math.min(45, r * .22), energy: Math.min(3e8, 4e3 * r * r * v * v * .01), kind: 'body' }); }); } if (r > 5) G.ocean.addWave?.({ kind: 'ring', x: p[0], z: p[2], height: clamp(r * .045 * k, .4, 15), length: clamp(r * 1.2, 14, 260), speed: clamp(6 + r * .06, 8, 24), life: 30, foam: 1 }); G.ocean.disturb?.(p[0], p[2], Math.min(r, 30), -2.5 * k); this.sound('hit', 'plunge', q, r); this.shake(q, r); }
  smoke(p, s, hot = true) { const F = this.G.disasters?.fx?.puffs; if (!F) return; F.add(p[0], p[1], p[2], rr(-1, 1) * s, rr(1, 3) * Math.sqrt(s), rr(-1, 1) * s, s * .8, 3.4, rr(2.5, 5.5), 'smoke', .75, .7, .3, .9); if (hot) F.add(p[0], p[1], p[2], rr(-1, 1), rr(1, 3) * Math.sqrt(s), rr(-1, 1), s * .7, 1.8, rr(.4, .9), 'fire', .9, 1.4, 0, .4); }
  clear() { super.clear(); this.quiet = {}; }
}

/** A lifting beam. It has a force in newtons and shares it out: people fly, cars rise, a ship that is too heavy only gets lighter and lists. Whoever owns it calls aim() and step(). */
export class Beam {
  constructor(W, o) { this.W = W; this.o = { by: null, faction: 'aliens', force: 1e5, rise: 6, gap: 4, ...o }; this.a = [0, 0, 0]; this.b = [0, -1, 0]; this.r0 = 1; this.r1 = 2; this.on = 0; this.want = false; this.held = new Map(); this.n = 0; this.load = 0; this.t = 0; this.seed = R() * 9; this.taken = 0; this.water = 0; this.f = (b, V, dt) => this.hull(b, V, dt); W.fields.push(this.f); }
  /** a: the mouth, b: where the beam ends, radii at both ends. */
  aim(a, b, r0, r1) { this.a = a; this.b = b; this.r0 = r0; this.r1 = r1; const d = sub(b, a); this.len = len(d) || 1; this.d = d.map(x => x / this.len); }
  /** Distance along the beam and off its middle. */
  at(p) { const u = sub(p, this.a), s = u[0] * this.d[0] + u[1] * this.d[1] + u[2] * this.d[2], x = [u[0] - this.d[0] * s, u[1] - this.d[1] * s, u[2] - this.d[2] * s], l = len(x), r = this.r0 + (this.r1 - this.r0) * clamp(s / this.len, 0, 1); return { s, x, l, r }; }
  inside(p, pad = 0) { const q = this.at(p); return q.s > -2 && q.s < this.len + 3 + pad && q.l < q.r + pad; }
  weight(m) { return m * 9.81; }
  /** How much of the wish the beam can grant right now, 0..1. */
  share() { return this.load > 0 ? Math.min(1, this.o.force / this.load) : 1; }
  step(dt) {
    const W = this.W, G = W.G, o = this.o; this.t += dt; this.on = clamp(this.on + (this.want ? dt / .7 : -dt / .45), 0, 1); if (this.on <= 0) { if (this.held.size) this.letGo(); return; } const top = this.a, k = this.share(); this.load = 0;
    if (this.on > .6 && (this.n -= dt) <= 0) { this.n = .16; const mid = mix(this.a, this.b, .5), reach = this.len / 2 + this.r1; const low = add(this.b, this.d, -Math.min(this.len * .5, this.r1)); for (const p of W.folk(low, Math.min(60, this.r1 * 1.3 + 3), 5)) if (this.held.size < 26 && !this.held.has(p) && p !== o.by && !p.gone && !(p.slipT > (G.env?.time ?? 0)) && !(p.isPlayer && o.by === p) && this.inside(p.pos, .3) && this.may(75)) { const at = W.heart(p), g = W.pin(p, 'spine3', at, 1500 + 60 * 75); if (g) { this.held.set(p, { person: true, g, at, m: 75 * (p.sc || 1) ** 3, s: R() * 9 }); p.by = o.by; } }
      W.loose(mid, reach, (q, d, m) => { if (this.held.size < 60 && !this.held.has(q) && q !== o.skip && !q.alienCraft && this.inside(q.pos, (q.rad || 1.5) * .4)) this.held.set(q, { m, s: R() * 9, spin: [rr(-.4, .4), rr(-.5, .5), rr(-.4, .4)] }); }); }
    for (const [q, h] of this.held) {
      if (h.hull) continue; const p = q.pos; if (q.gone || q.alive === false && !h.person && !q.wake || !fin(p)) { if (h.person) W.unpin(q, h.g); this.held.delete(q); continue; } const c = this.at(p); if (c.l > c.r * 1.9 + 4 || c.s > this.len + 9) { this.off(q, h); continue; } this.load += this.weight(h.m);
      const near = c.s - o.gap - (q.rad || 0) * .5, vs = (o.lower ? -Math.min(o.lower, .4 + Math.max(0, p[1] - W.drop(p, .2, 60)[1] - .5)) : clamp(near * .9, -6, o.rise)) * this.on * (k >= 1 ? 1 : Math.max(0, k * 1.2 - .5)); if (near < 1.1 && o.take && !o.lower && this.on > .9) { const r = W.take(q, h.person ? 'person' : 'thing'); if (r) { if (h.person) W.unpin(q, h.g); this.held.delete(q); this.taken++; W.fx.burst(p, 26, 5, COL.beam, .03, .6); W.sound('take', 'beam', p); o.take(r, q); continue; } }
      if (h.person) { const sw = Math.min(c.r * .6, 1.6), a = this.t * .8 + h.s, g = add(this.a, this.d, Math.max(o.gap * .6, c.s)); h.at[0] += (g[0] + Math.cos(a) * sw - h.at[0]) * Math.min(1, dt * 1.4) - this.d[0] * vs * dt; h.at[2] += (g[2] + Math.sin(a) * sw - h.at[2]) * Math.min(1, dt * 1.4) - this.d[2] * vs * dt; h.at[1] += -this.d[1] * vs * dt; if (Math.abs(h.at[1] - p[1]) > 4) h.at[1] = p[1] + Math.sign(h.at[1] - p[1]) * 4; if (!q.grips?.includes(h.g)) { h.g = W.pin(q, 'spine3', h.at, 6000); if (!h.g) { this.held.delete(q); continue; } } h.g.move(h.at); q.by = o.by; }
      else if (q.vel) { const f = Math.min(1, k), a = 1 - Math.exp(-dt * 2.2), wx = -c.x[0] * .9 - this.d[0] * vs, wy = -this.d[1] * vs, wz = -c.x[2] * .9 - this.d[2] * vs; if (f >= 1) W.nudge(q, [(wx - q.vel[0]) * a, (wy - q.vel[1]) * a + 9.81 * dt, (wz - q.vel[2]) * a]); else W.nudge(q, [0, 9.81 * dt * f * .97, 0]); if (q.ang && f >= 1) for (let i = 0; i < 3; i++) q.ang[i] += (h.spin[i] - q.ang[i]) * a * .5; }
    }
    // the sea under it is drawn up in a column
    const bx = this.b[0], bz = this.b[2]; const wet = W.wet(bx, bz) && Math.abs(this.b[1] - W.sea(bx, bz)) < 6; this.water += ((wet ? this.on : 0) - this.water) * Math.min(1, dt * 1.2); if (wet && this.on > .5) { if ((this.wv = (this.wv || 0) - dt) <= 0) { this.wv = .12; G.ocean.disturb?.(bx, bz, this.r1 * .8, .10 + .02 * this.r1); if (this.r1 > 2 && W.fx.lod(this.b) > .3) { const a = R() * TAU, q = this.r1 * .7 * Math.sqrt(R()); G.waterFx?.spray?.([bx + Math.cos(a) * q, this.b[1] + .2, bz + Math.sin(a) * q], [0, 1, 0], Math.min(2.4, .25 * this.r1), [0, 5 + o.rise * .4, 0]); } } if (!this.hump?.alive && this.r1 > 5) this.hump = G.ocean.addWave?.({ kind: 'hump', x: bx, z: bz, height: Math.min(7, this.r1 * .32), width: this.r1 * 1.1, life: 600, grow: 2.5, foam: .25 }); if (this.hump?.alive) { this.hump.x = bx; this.hump.z = bz; } } else if (this.hump) { this.hump.remove?.(1.2); this.hump = null; }
    if ((this.bt = (this.bt || 0) - dt) <= 0) { this.bt = .7; if (this.held.size) W.blame({ faction: o.faction }, this.b, this.r1, .3); } void top;
  }
  may(m) { return this.load + this.weight(m) < this.o.force * 1.05; }
  /** Called by the world for every body of every ship in every tick. */
  hull(b, V, dt) {
    if (this.on < .5 || !b.alive) { if (this.held.has(b)) this.held.delete(b); return; } const M = b.mass + (b.floodMass || 0), p = b.pos, dx = p[0] - this.b[0], dz = p[2] - this.b[2], far = Math.hypot(dx, dz); let h = this.held.get(b); if (!h) { if (this.o.noShips || far > b.radius + this.r1 || (this.vt ||= new Map()).get(b) > this.t) return; this.vt.set(b, this.t + .4); if (!this.touch(b, V)) return; this.held.set(b, h = { hull: true, V, m: M, u: 0, loc: null }); }
    if (far > b.radius + this.r1 * 1.6 + 6) { this.held.delete(b); return; } h.m = M; this.load += this.weight(M); const k = this.share(), topY = b.wMaxY ?? p[1] + b.radius * .3, room = this.a[1] - this.o.gap - topY, vs = (this.o.lower ? -2 : clamp(room * .35, -2.5, Math.min(this.o.rise * .6, 5))) * (k >= 1 ? 1 : 0); // the wish for speed is met by feeling the way: what floats needs less at first
    h.u = clamp(h.u + ((vs - b.vel[1]) * .55 + .12) * dt, 0, 1.25); const F = Math.min(this.o.force * (this.load > 0 ? Math.min(1, this.weight(M) * 1.3 / this.load) : 1) * 1.25, M * 9.81 * (h.u + clamp((vs - b.vel[1]) * .10, -.4, .3))) * this.on; if (!(F > 0)) return; b.wake?.(); const w = Math.min(1, F / (M * 9.81)), c = .55 * w, Mx = M * clamp(-dx * .10 * w - b.vel[0] * c, -1.5, 1.5), Mz = M * clamp(-dz * .10 * w - b.vel[2] * c, -1.5, 1.5), e = clamp(1 - this.r1 * 1.8 / (b.radius + 1), 0, .5) * .5; // a thin beam pulls at one place and she lists, a wide one carries her level
    b.force(Mx, F, Mz, p[0] - dx * e, p[1], p[2] - dz * e); const q = 1 - .5 * dt * w; b.ang[0] *= q; b.ang[2] *= q; b.ang[1] *= 1 - .3 * dt;
  }
  touch(b, V) { if (this.r1 > 9) return true; const h = this.W.G.world.raycast(this.a, this.d, this.len + 6); return !!h && h.vessel === V; }
  off(q, h) { if (h.person) { this.W.unpin(q, h.g); if (!q.gone) q.ragdoll?.(true, {}); } this.held.delete(q); }
  letGo() { for (const [q, h] of [...this.held]) this.off(q, h); this.held.clear(); }
  /** What is seen of it. */
  draw(fx, dt, col = COL.beam) {
    if (this.on <= .01) return; const k = this.on, W = this.W, L = this.len; fx.cone(this.a, this.b, this.r0, this.r1, col, k * (.75 + .25 * Math.min(1, this.load / this.o.force)), { water: this.water, seed: this.seed, rise: this.o.rise, soft: this.o.soft }); fx.beamLight(this, this.a, this.d, Math.atan2(this.r1, L) + .03, col, (900 + 40 * L * L) * k * .22, this.r0); const n = Math.min(160, 14 * this.r1 + 20) * dt * k; for (let i = 0, m = Math.floor(n + R()); i < m; i++) { const a = R() * TAU, r = Math.sqrt(R()) * this.r1 * .9; fx.mote([this.b[0] + Math.cos(a) * r, this.b[1] + rr(0, .6), this.b[2] + Math.sin(a) * r], [rr(-.4, .4), rr(0, 1), rr(-.4, .4)], col, .012 + .0022 * this.r1, L / (this.o.rise * 1.6 + 3), 1, this.a); }
    for (const [q, h] of this.held) if (R() < dt * 5) { const p = h.hull ? q.rpos : q.rpos || q.pos; if (p) W.fx.burst([p[0], p[1] + .6, p[2]], 2, 1.2, col, .015, .5, { up: 1 }); } W.sound('loop', 'beam', this.a, k * (.5 + Math.min(1.2, this.r1 * .06)));
  }
  end() { this.letGo(); this.want = false; this.on = 0; this.hump?.remove?.(.6); this.hump = null; const i = this.W.fields.indexOf(this.f); if (i >= 0) this.W.fields.splice(i, 1); }
}
