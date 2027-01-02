// The rules of the magic, without three.js (node tests load it): who casts, at what, what is hit, what was changed about people, and how all of it is undone.
import { SPELLS } from './spells.js';
import { INDEX as I } from '../people/motion/rig.js';
import { ACTS } from '../people/motion/acts.js';
const R = Math.random, TAU = Math.PI * 2;
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x, rr = (a, b) => a + (b - a) * R(), lin = (p, a, b) => a + (b - a) * (clamp(p, 1, 10) - 1) / 9, ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export const len = v => Math.hypot(v[0], v[1], v[2]), sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], unit = v => { const l = len(v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const NOFX = new Proxy({}, { get: (t, k) => k === 'lod' ? () => 1 : () => undefined }), ok3 = p => !!p && Number.isFinite(p[0] + p[1] + p[2]);

export class Magic {
  constructor(G, fx = null, sound = null) { this.G = G; this.fx = fx || NOFX; this.sound = sound || (() => {}); this.live = []; this.casts = []; this.marks = new Map(); this.minds = new Map(); this.wizards = []; this.fields = []; this.domes = []; this.spawned = new Set(); this.blows = []; this.t = 0; this.world = null; this.fails = 0; this.cpu = { step: 0, draw: 0 }; this.count = {}; this.field = (b, V, dt) => { for (const f of this.fields) f(b, V, dt); }; }
  sea(x, z) { const h = this.G.ocean?.heightAt?.(x, z); return Number.isFinite(h) ? h : -1e9; }
  floor(x, z) { const h = this.G.terrain?.heightAt?.(x, z); return Number.isFinite(h) ? h : -1e9; }
  top(x, z) { return Math.max(this.sea(x, z), this.floor(x, z)); }
  wet(x, z) { return this.sea(x, z) > this.floor(x, z) + .3; }
  oops(what, e) { if (this.fails++ < 15) console.error('magic ' + what, e); }

  // ------------------------------------------------------------------------------------------------ aiming
  /** First thing on a ray, people of the ships' crews and the sea included. d has length 1. */
  ray(o, d, max = 1500, skip = null) {
    let h = null; try { h = this.G.solids?.raycast(o, d, max, { skip }) || null; } catch (e) { this.oops('ray', e); } let lim = h ? h.dist : max;
    if (o[1] > this.sea(o[0], o[2])) { let t = 0, s = .5; while (t < lim) { const n = Math.min(lim, t + s), x = o[0] + d[0] * n, z = o[2] + d[2] * n, y = o[1] + d[1] * n - this.sea(x, z); if (y < 0) { let a = t, b = n; for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (o[1] + d[1] * m < this.sea(o[0] + d[0] * m, o[2] + d[2] * m)) b = m; else a = m; } return { point: add(o, d, b), normal: [0, 1, 0], dist: b, kind: 'sea', ref: null, mat: 'water', vel: [0, 0, 0] }; } if (n >= lim) break; t = n; s = clamp(y * .5, .4, 25); if (d[1] >= 0 && y > 25) break; } }
    return h;
  }
  /** Turns whatever is given into an aim: a point, and the thing that stands there. */
  aimOf(a) { if (!a) return { point: [0, 0, 0], ref: null, kind: 'air' }; if (Array.isArray(a)) return { point: [...a], ref: null, kind: 'air' }; if (a.point) return { point: [...a.point], ref: a.ref ?? null, kind: a.kind || 'air', hit: a.hit || (a.normal ? a : null), dir: a.dir || null }; if (a.pos) return { point: this.heart(a), ref: a, kind: a.health ? 'person' : 'thing' }; return { point: [0, 0, 0], ref: null, kind: 'air' }; }
  heart(p) { if (p.rpos && p.health) return p.slot || !p.awake ? [p.pos[0], p.pos[1] + .35, p.pos[2]] : [p.pos[0], p.pos[1] + 1.15 * (p.sc || 1), p.pos[2]]; return [...(p.pos || p.p || [0, 0, 0])]; }
  /** The person a hit belongs to; somebody of a ship's crew steps out of the crowd for it. */
  who(h) { const q = h?.ref; if (!q || h.kind !== 'person') return null; if (q.health) return q; const p = q.lift ? q.lift() : null; if (p && h) h.ref = p; return p; }
  /** People within r of a point. crowd: how many of the ships' crews may step out for it. */
  folk(p, r, crowd = 24, h = 1e9) {
    const P = this.G.people, L = P?.near ? P.near(p[0], p[2], r).filter(q => Math.abs(q.pos[1] - p[1]) < Math.min(r + 2, h)) : []; const C = P?.crowd;
    if (C?.st && crowd > 0 && P.lift) { let n = 0; for (let i = 0; i < C.st.length && n < crowd; i++) if (C.st[i] && Math.abs(C.wx[i] - p[0]) < r && Math.abs(C.wz[i] - p[2]) < r && Math.hypot(C.wx[i] - p[0], C.wy[i] - p[1], C.wz[i] - p[2]) < r) { const q = P.lift(i); if (q) { L.push(q); n++; } } } return L;
  }
  hand(c, side = 'R') { const p = c.person; if (p?.boneAt && !p.gone) try { const o = p.boneAt(I['hand' + side], [0, 0, 0]); if (ok3(o)) return add(o, c.dir || [0, 0, 0], .12); } catch {} if (c.from) return [...c.from()]; return p ? [p.pos[0], p.pos[1] + 1.35, p.pos[2]] : [...(c.pos || [0, 2, 0])]; }

  // ------------------------------------------------------------------------------------------------ casting
  /** cast(spell, caster, aim, power 1..10) -> { aim(a), release(), cancel() } | null. caster: a Person, or { pos | from(), faction }. aim: a point, a hit, or a person or thing (followed until the spell leaves the hand). */
  cast(id, caster, aim, power = 5, o = {}) {
    const S = SPELLS[id]; if (!S) return null; if (this.live.length > 40) this.live.slice().sort((a, b) => b.t - a.t)[0].over = true; const p = caster?.health ? caster : caster?.person || null; if (p && (p.gone || !p.awake)) return null; if (p) this.unhide(p);
    const c = { id, S, person: p, pos: caster?.pos, from: caster?.from, by: p, faction: p?.faction || caster?.faction || 'player', power: clamp(Number(power) || 5, 1, 10), t: 0, wind: (o.quick ?? 1) * S.wind, seed: R() * 9, held: !!S.hold, down: true, seen: this.aimOf(aim), want: aim, dir: [1, 0, 0], done: false, quiet: o.quiet };
    this.count[id] = (this.count[id] || 0) + 1; c.act = this.gesture(p, S.act || 'push', c.wind, S.hold); if (c.act?.at && !ACTS[S.act || 'push'].loop) c.wind = Math.max(c.wind * .8, Math.min(c.wind * 1.5 + .05, c.act.at)); if (S.begin) try { if (S.begin(this, c) === false) return null; } catch (e) { this.oops(id, e); return null; } this.casts.push(c); this.sound('wind', S.school, this.hand(c), c);
    return { cast: c, aim: a => { c.want = a; }, release: () => { c.down = false; }, cancel: () => { this.stop(c); } };
  }
  /** The pose of a spell, timed so that the hand lets go when the spell leaves it. -> { at, act, end() } | null */
  gesture(p, name, wind, hold) {
    if (!p) return null; const d = ACTS[name]; if (!d) return null; const P = this.G.player, sec = d.loop ? (hold ? 1e6 : wind + .9) : hold ? 60 : clamp(wind / d.at, .5, 2.6);
    if (P?.person === p && P.on) return P.cast?.(name, sec) || null; const a = p.anim?.perform?.(name, sec); return a ? { at: (a.d.at ?? 0) * a.T, act: a, end: () => a.end() } : null;
  }
  stop(c) { if (c.over) return; c.over = true; if (c.fired && c.S.end) try { c.S.end(this, c); } catch (e) { this.oops(c.id, e); } if (c.S.hold) { try { c.act?.end?.(); } catch {} } }
  _casts(dt) {
    for (const c of [...this.casts]) {
      const p = c.person; if (c.over || p && (p.gone || !p.awake || p.state === 'ragdoll' && !p.isPlayer && c.S.hold)) { this.stop(c); this.casts.splice(this.casts.indexOf(c), 1); continue; } c.t += dt; const w = c.want; if (w && !(w.health && w.gone)) { c.seen = this.aimOf(w); if (!ok3(c.seen.point)) c.seen.point = [...this.hand(c)]; } c.dir = unit(sub(c.seen.point, this.hand(c)));
      if (p && !p.isPlayer && p.want) p.want.yaw = Math.atan2(c.dir[2], c.dir[0]);
      if (!c.fired) { if (c.t < c.wind) continue; c.fired = true; c.age = 0; this.sound('cast', c.S.school, this.hand(c), c); try { c.S.go(this, c); } catch (e) { this.oops(c.id, e); c.over = true; } if (p?.isPlayer) this.G.player?.cam?.hit?.(.05 + .012 * c.power); if (!c.S.hold) { this.casts.splice(this.casts.indexOf(c), 1); } continue; }
      c.age += dt; if (!c.down && c.age > (c.S.least || .15) || c.age > (c.S.most || 14)) { this.stop(c); this.casts.splice(this.casts.indexOf(c), 1); continue; } try { c.S.hold(this, c, dt); } catch (e) { this.oops(c.id, e); c.over = true; }
    }
  }
  /** Something that lives on after the cast: { life, step(e, dt), draw(e, fx, dt), end(e) }. */
  put(e) { e.t = 0; e.over = false; e.seed ??= R() * 9; this.live.push(e); return e; }
  _finish(e) { const i = this.live.indexOf(e); if (i >= 0) this.live.splice(i, 1); if (e.end) try { e.end(e); } catch (x) { this.oops('end', x); } }
  after(t, fn) { return this.put({ life: t, end: e => { if (!e.dead) fn(); } }); }

  // ------------------------------------------------------------------------------------------------ harm
  /** Who did this: angers everybody it touched, so that crews, pirates and guards answer. */
  blame(c, p, r, k = .5) { const F = this.G.factions; if (!F || !c.faction) return; for (const V of this.G.world.vessels) for (const b of V.bodies) if (b.alive && Math.hypot(b.pos[0] - p[0], b.pos[2] - p[2]) < b.radius + r) { F.anger('crew:' + V.id, c.faction, k); break; } for (const q of this.G.people?.near?.(p[0], p[2], r) || []) if (q.faction !== c.faction) F.anger(q.faction, c.faction, q.role === 'civil' ? k * .25 : k); }
  boom(c, p, r, k = 1) { if (!ok3(p)) return; this.blows.push({ p: [...p], r, by: c.by, t: this.t }); if (this.blows.length > 8) this.blows.shift(); this.G.disasters?._massed?.(); this.G.world.explode(p, r, k); this.blame(c, p, r); }
  /** Whose blast this was: the world does not say. */
  author(p) { for (let i = this.blows.length - 1; i >= 0; i--) { const b = this.blows[i]; if (this.t - b.t < .8 && dist(b.p, p) < b.r * 3 + 4) return b.by; } return null; }
  /** One blow on whatever was hit. */
  blow(c, h, dir, energy, impulse, o = {}) { if (!h || h.kind === 'sea') return; const p = this.who(h), s = { pos: [...h.point], dir, energy, impulse, radius: o.radius || .2, mat: o.mat || 'magic', what: o.what || 'magic', by: c.by, vessel: h.vessel, body: h.body }; if (h.kind === 'vessel') this.G.disasters?._massed?.(); if (p) this.hurt(c, p, s, o.bone ?? h.bone); else this.G.solids?.strike?.(s, h); this.blame(c, h.point, 3, .3); }
  hurt(c, p, s, bone) { if (!p || p.gone) return; if (c.by) this.G.factions?.anger?.(p.faction, c.faction, p.role === 'civil' ? .15 : .4); p.hit?.({ dir: [0, 1, 0], impulse: 0, radius: .1, by: c.by, ...s }, bone); }
  shake(p, r) { this.G.rig?.shake?.(p, r); const P = this.G.player; if (P?.on && P.person) { const d = dist(P.person.pos, p); if (d < r * 6) P.cam?.hit?.(clamp(.7 * (1 - d / (r * 6)), 0, .8)); } }
  /** Loose things and vehicles near a point: f(thing, distance, mass). */
  loose(p, r, f) { this.G.vehicles?.deck?.within(p[0], p[1], p[2], r); /* parked ship aircraft become real */ for (const q of this.G.world.props) if (q.alive && !q.ghost) { const d = dist(q.pos, p); if (d < r) f(q, d, q.mass); } for (const v of this.G.vehicles?.list || []) if (v.pos && !v.gone) { const d = dist(v.pos, p); if (d < r) f(v, d, v.mass || 1500); } }
  /** Changes the speed of a loose thing by dv. */
  nudge(q, dv) { if (q.push && q.wake) q.push(q.pos, [dv[0] * (q.mass || 1500), dv[1] * (q.mass || 1500), dv[2] * (q.mass || 1500)]); else { q.vel[0] += dv[0]; q.vel[1] += dv[1]; q.vel[2] += dv[2]; q.still = 0; q.sub = 0; } }

  // ------------------------------------------------------------------------------------------------ what was changed about people
  /** Remembers how somebody was before anything is changed; undo() brings it back. */
  mark(p) { let m = this.marks.get(p); if (!m) this.marks.set(p, m = { faction: p.faction, ctl: p.ctl, free: p.free, look: p.look, brain: p.brain, anim: p.anim, weapon: p.weapon, tags: new Set(), pins: [], guard: null }); return m; }
  has(p, tag) { return !!this.marks.get(p)?.tags.has(tag); }
  dressAs(p, look) { this.mark(p); p.look = { ...this.marks.get(p).look, ...look }; if (p.avatar && p.M?.drop) p.M.drop(p); }
  untag(p, tag) { const m = this.marks.get(p); if (!m) return; m.tags.delete(tag); if (!m.tags.size) this.undo(p); else this.thaw(p, m); }
  /** Lets somebody move again once nothing holds them any more. */
  thaw(p, m) { if (p.gone || p.isPlayer || m.tags.has('ice') || m.tags.has('stone') || m.tags.has('still')) return; p.ctl = m.ctl === 'player' ? 'brain' : m.ctl; p.free = m.ctl === 'player' ? false : m.free; if (p.anim?.frozen) p.anim = m.anim?.frozen ? null : m.anim; }
  undo(p) {
    const m = this.marks.get(p); if (!m) return; this.marks.delete(p); this.minds.delete(p); for (const g of m.pins) try { g.release(); } catch {} this.unguard(p, m); if (p.gone) return;
    m.tags.clear(); this.thaw(p, m); if (!p.isPlayer) { if (p.brain !== m.brain && m.brain) p.brain = m.brain; } p.faction = m.faction; if (p.look !== m.look) { p.look = m.look; if (p.avatar && p.M?.drop) p.M.drop(p); } if (p.data) { delete p.data.unseen; delete p.data.figure; } p.want.speed = 0; if (p.brain && p.alive && !p.isPlayer) { p.brain.foe = null; p.brain.mode = 'idle'; p.brain.t = 2; }
  }
  /** Bends somebody's will. kind: thrall (follows and fights for the caster), frenzy, fear, still. */
  bend(p, kind, c, sec) { if (!p || p.gone || !p.alive || p.isPlayer && kind !== 'still') return false; if (p.wizard && kind !== 'still' && R() > .35) { p.wizard.vex?.(.2, c.by); return false; } const m = this.mark(p); m.tags.add('mind'); const q = { kind, by: c.by, faction: c.faction, until: this.t + sec, t: 0, at: null }; if (kind === 'thrall') p.faction = c.faction; if (kind === 'frenzy') p.faction = 'raving:' + p.id; this.minds.set(p, q); return true; }
  hide(p, on = true) { if (on) { this.mark(p).tags.add('unseen'); p.data.unseen = true; for (const q of this.G.people?.persons || []) if (q.brain?.foe === p) { q.brain.foe = null; q.brain.mode = 'idle'; q.brain.t = 1.5; } } else if (p.data?.unseen) { delete p.data.unseen; this.untag(p, 'unseen'); } }
  unhide(p) { if (p.data?.unseen) this.hide(p, false); }
  pin(p, bone, at, N) { const m = this.mark(p); m.tags.add('pin'); let g = null; try { g = p.grab?.(bone, at, N) || null; } catch (e) { this.oops('pin', e); } if (g) m.pins.push(g); return g; }
  unpin(p, g) { const m = this.marks.get(p); if (g) try { g.release(); } catch {} if (!m) return; const i = m.pins.indexOf(g); if (i >= 0) m.pins.splice(i, 1); if (!m.pins.length) this.untag(p, 'pin'); }
  /** The nearest one that p would fight. */
  foeOf(p, r = 70, faction = p.faction, all = false) { const F = this.G.factions; let best = null, bd = r; const see = q => { if (q === p || q.gone || q.alive === false || q.faction === faction || q.data?.unseen || q.state === 'down') return; if (!all && !F?.hostile(faction, q.faction)) return; const d = dist(q.pos, p.pos); if (d < bd) { bd = d; best = q; } }; for (const q of this.G.people?.near?.(p.pos[0], p.pos[2], r) || []) see(q); if (!all) for (const m of this.G.monsters?.list || []) if (m.alive && m.pos) see(m); return best; }
  _minds(dt) {
    for (const [p, m] of [...this.minds]) { if (p.gone || !p.alive || this.t > m.until) { this.minds.delete(p); if (!p.gone) { if (m.done) m.done(p); this.untag(p, 'mind'); } continue; } if ((m.t -= dt) > 0) continue; m.t = .4 + R() * .2; const B = p.brain; if (!B || p.isPlayer || p.state === 'ragdoll') continue; B.mode ??= 'idle';
      if (m.kind === 'fear') { if (m.at) { B.mode = 'flee'; B.threat = m.at; B.t = 4; B.node ??= -1; p.fear = 1; } } else if (m.kind === 'still') { B.mode = 'none'; p.want.speed = 0; }
      else { const f = m.kind === 'frenzy' ? this.foeOf(p, 40, p.faction, true) : m.foe && !m.foe.gone && m.foe.alive !== false ? m.foe : this.foeOf(p, 80); if (f) { if (B.foe !== f || B.mode !== 'fight') { B.mode = 'fight'; B.foe = f; } B.t = 6; } else if (m.kind === 'thrall') { B.mode = 'none'; const b = m.by; if (b && !b.gone) { const d = Math.hypot(b.pos[0] - p.pos[0], b.pos[2] - p.pos[2]); if (d > 4 + (p.id % 5)) B.to(b.pos[0], b.pos[2], d > 12 ? 4 : 1.5); else p.want.speed = 0; } else p.want.speed = 0; } } }
  }
  /** Steps in front of blows for somebody: f(k) -> what is left of the blow, or null when nothing gets through. */
guardBody(p, f) { const m = this.mark(p); if (m.guard) return false; const own = Object.prototype.hasOwnProperty, hit = p.hit.bind(p), push = p.push.bind(p); m.guard = { hit: own.call(p, 'hit') ? p.hit : null, push: own.call(p, 'push') ? p.push : null }; p.hit = (k, b) => { const q = f(k); return q ? hit(q, b) : null; }; p.push = (a, J) => { const l = len(J), q = l > 0 ? f({ pos: a, impulse: l, energy: 0, dir: unit(J), shove: true }) : null; if (q) push(a, [q.dir[0] * q.impulse, q.dir[1] * q.impulse, q.dir[2] * q.impulse]); }; return true; }
  unguard(p, m = this.marks.get(p)) { const g = m?.guard; if (!g) return; m.guard = null; if (g.hit) p.hit = g.hit; else delete p.hit; if (g.push) p.push = g.push; else delete p.push; }

  // ------------------------------------------------------------------------------------------------ glass domes stop what comes from outside
  provider() { return { id: 'magic', raycast: (o, d, max) => { let best = null, lim = max; for (const s of this.domes) { const q = s.at(), oc = sub(o, q), b = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2], cc = len(oc) ** 2 - s.r * s.r; if (cc <= 0) continue; const h = b * b - cc; if (h <= 0) continue; const t = -b - Math.sqrt(h); if (t > 0 && t < lim) { lim = t; const p = add(o, d, t); best = { point: p, normal: unit(sub(p, q)), dist: t, kind: 'ward', ref: s, mat: 'glass', vel: [0, 0, 0] }; } } return best; }, strike: (s, h) => { if (h.kind !== 'ward') return null; h.ref.take(s.energy || 0, h.point); return true; } }; }

  // ------------------------------------------------------------------------------------------------ time
  busy() { return this.live.length || this.casts.length || this.marks.size || this.wizards.length || this.fields.length; }
  step(dt) {
    if (!(dt > 0)) return; const t0 = performance.now(), G = this.G; if (G.solids && !this.un) this.un = G.solids.add(this.provider()); if (!this.busy()) { this.cpu.step *= .95; return; } this.t += dt;
    if (this.world !== G.world) { this.world = G.world; } const F = G.world.forces; if (F) { const i = F.indexOf(this.field); if (this.fields.length && i < 0) F.push(this.field); else if (!this.fields.length && i >= 0) F.splice(i, 1); }
    this._casts(dt); for (const e of [...this.live]) { e.t += dt; if (e.step && !e.over) try { e.step(e, dt); } catch (x) { this.oops('spell', x); e.over = true; } if (e.over || e.t >= (e.life ?? 10)) this._finish(e); } if (this.minds.size) this._minds(dt);
    for (const p of [...this.marks.keys()]) if (p.gone) { this.marks.delete(p); this.minds.delete(p); } for (let i = this.wizards.length - 1; i >= 0; i--) { const w = this.wizards[i]; if (w.p.gone) { w.gone?.(); this.wizards.splice(i, 1); } else w.tick(dt); }
    this.cpu.step += (performance.now() - t0 - this.cpu.step) * .05;
  }
  draw(dt) {
    if (!this.busy()) return; const t0 = performance.now(), fx = this.fx; for (const c of this.casts) try { if (!c.fired) this.windUp(c, fx, dt); else c.S.show?.(this, c, fx, dt); } catch (e) { this.oops('draw ' + c.id, e); c.over = true; }
    for (const e of this.live) if (e.draw) try { e.draw(e, fx, dt); } catch (x) { this.oops('draw', x); e.draw = null; } for (const w of this.wizards) w.draw?.(fx, dt); this.cpu.draw += (performance.now() - t0 - this.cpu.draw) * .05;
  }
  /** Before the cast: light and wind gather in the hand, each school in its own way. */
  windUp(c, fx, dt) {
    const S = c.S, k = clamp(c.t / Math.max(.05, c.wind), 0, 1), h = this.hand(c), col = S.col, big = S.wind > .5, pw = .5 + c.power * .07, n = k * (big ? 150 : 90) * dt; if (S.charge) { S.charge(this, c, fx, k, h, dt); return; }
    for (let i = 0, m = Math.floor(n + R()); i < m; i++) { const a = R() * TAU, r = (big ? 1.5 : .7) * rr(.5, 1.2); fx.mote([h[0] + Math.cos(a) * r, h[1] + rr(-.5, .7) * r, h[2] + Math.sin(a) * r], [0, 0, 0], col, .012 * pw, rr(.18, .4), 1, h); }
    fx.glyph(10, add(h, c.dir, .28), (.16 + .30 * ss(0, .7, k)) * pw * (big ? 1.5 : 1), col, .25 + .75 * k, { n: c.dir, seed: c.seed }); if (big && c.person) { const f = c.person.rpos || c.person.pos; fx.glyph(0, [f[0], f[1] + .02, f[2]], 1.5 * pw, col, k * .8, { age: k * 1.2, seed: c.seed, a: .25 }); } fx.light(h, col, (30 + 200 * k * k) * pw);
  }
  /** Everything back as it was, at once. */
  clear() {
    for (const c of this.casts) { c.over = true; if (c.fired && c.S.end) try { c.S.end(this, c, true); } catch {} } this.casts.length = 0; const L = this.live.slice(); this.live.length = 0; for (const e of L) { e.dead = true; if (e.undo) try { e.undo(e); } catch {} else if (e.end && e.always) try { e.end(e); } catch {} }
    for (const p of [...this.marks.keys()]) try { this.undo(p); } catch {} this.marks.clear(); this.minds.clear(); for (const w of this.wizards) try { w.gone?.(); } catch {} for (const p of this.spawned) if (!p.gone) try { if (this.G.player?.person === p) this.G.player.release(); p.remove(); } catch {} this.spawned.clear(); this.wizards.length = 0; this.domes.length = 0; this.fields.length = 0; this.blows.length = 0; const F = this.G.world?.forces, i = F ? F.indexOf(this.field) : -1; if (i >= 0) F.splice(i, 1); this.fx.clear?.();
  }
}
