// People with weapons: one way to aim, fire, reload, throw and strike for the player and everybody else. No three import.
import { WEAPONS, solve, cone, stuffOf, oneHand } from './arms.js';
import { hold, frame, newFrame, hang } from './hold.js';
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2)), dec = (dt, h) => Math.exp(-dt * .6931 / h), O3 = [0, 0, 0];
const chest = (p, o) => { o[0] = p.pos[0]; o[1] = p.pos[1] + (p.state === 'crawl' || p.state === 'down' ? .3 : p.state === 'swim' ? .25 : p.state === 'seat' ? 1 : p.want?.crouch ? .95 : 1.35) * (p.sc || 1); o[2] = p.pos[2]; return o; };
export { chest };
const a3 = [0, 0, 0], b3 = [0, 0, 0], c3 = [0, 0, 0], d3 = [0, 0, 0];
export class Hands {
  /** W = { G, rounds, on(type, ...) } */
  constructor(W) { this.W = W; this.map = new Map(); this.t = 0; this.los = 0; this.dropped = []; }
  get(p) { return p ? this.map.get(p.id) : null; }
  give(p, id, rounds) {
    const w = WEAPONS[id]; if (!p || !w || p.gone) return false; const old = this.map.get(p.id); if (old?.w === w) { if (rounds !== undefined) old.mag = Math.min(w.mag, rounds); return true; } if (old) { this.keep(old); this.unhook(old); } const D = p.data ||= {}, was = D.mags?.[id];
    const s = { p, w, id, mag: Math.min(w.mag, rounds ?? was ?? w.mag), aimW: 0, aim: 0, at: null, dir: [1, 0, 0], yaw: 0, pitch: 0, kick: 0, reload: -1, swing: -1, cool: .25, heat: 0, spin: 0, down: false, said: -9, n: 0, frame: newFrame(), drawn: -1, anim: null, wrap: null, own: false, skill: p.data?.skill ?? .5, armL: 0, armR: 0, pull: null, burst: 0, rest: 0, see: false, seeT: 0, side: Math.random() < .5 ? -1 : 1, view: { w, aim: 0, yaw: 0, pitch: 0, kick: 0, reload: -1, swing: -1, armL: 0, armR: 0 } };
    this.map.set(p.id, s); p.weapon = id; this.hook(s); return true;
  }
  /** What is left in the magazine is still there when the weapon comes out again. */
  keep(s) { (s.p.data.mags ||= {})[s.id] = s.mag; }
  /** Rounds beside the magazine. Endless unless the weapon came out of a crate or from somebody else: then p.data.ammo[id] counts. */
  reserve(p, id) { return p?.data?.ammo?.[id] ?? Infinity; }
  /** A weapon with a counted reserve (n rounds), or n rounds more for one already counted. */
  supply(p, id, n) { const w = WEAPONS[id]; if (!w || !p) return 0; const A = (p.data ||= {}).ammo ||= {}, max = Math.max(w.mag * 12, 12), a = A[id] || 0; A[id] = Math.min(max, a + n); return A[id] - a; }
  /** The vehicle somebody sits in, null on foot. */
  car(p) { if (p.state !== 'seat') return null; const V = this.W.G.vehicles; return p.seat?.ref || (V?.person === p ? V.me : null) || (p.on?.kind === 'vehicle' ? p.on.ref : null) || null; }
  drives(p) { const V = this.W.G.vehicles, v = this.car(p); return !!v && (V?.person === p ? V.seat?.id === 'driver' : v.driver ? v.driver === p : !!v.seats?.some(s => s.person === p && s.id === 'driver')); }
  /** Only one hand is free: at the wheel, or keeping afloat. */
  /** Afloat: the player's body keeps the state 'stand' while its controller swims. */
  swims(p) { const P = this.W.G.player; return p.state === 'swim' || !!P?.on && P.person === p && this.W.G.control === 'foot' && P.c?.mode === 'swim'; }
  single(p) { return this.swims(p) || p.state === 'seat' && this.drives(p); }
  take(p, drop = false) { const s = this.get(p); if (!s) return; this.keep(s); if (drop && this.dropped.length < 60) this.dropped.push({ id: s.id, mag: s.mag, f: { p: [...s.frame.p], x: [...s.frame.x], y: [...s.frame.y], z: [...s.frame.z] }, vel: [...(p.vel || O3)], seen: s.drawn }); this.unhook(s); this.map.delete(p.id); if (p.weapon === s.id) p.weapon = null; }
  /** The weapon pose is laid over whatever the animator wrote, inside the same call, so it is never a frame late. */
  hook(s) {
    const a = s.p.anim; if (!a || a === s.anim) return; this.unhook(s); let base = a.update; while (base.gunBase) base = base.gunBase; // never one weapon on top of another: animators are used again for other people
    const me = this, own = Object.prototype.hasOwnProperty.call(a, 'update') && !a.update.gunBase, f = function (p, dt, pose) { base.call(a, p, dt, pose); if (s.wrap === f && s.p === p) me.overlay(s, pose, dt); }; f.gunBase = base; s.anim = a; s.wrap = f; s.own = own; a.update = f;
  }
  unhook(s) { const a = s.anim; if (a && a.update === s.wrap) { if (s.own) a.update = s.wrap.gunBase; else delete a.update; } s.anim = s.wrap = null; }
  overlay(s, pose, dt) {
    const p = s.p, v = s.view; const one = this.swims(p) || p.state === 'seat'; if (!p.alive || one && !this.can(s) || this.swims(p) && s.aim < .02 || p.state === 'down' || p.state === 'dead' || p.state === 'climb') return; if (p.data.hang) { hang(pose, p.data.hang); return; } if (p.data.bare > this.t) return; const h = p.hurt; v.w = s.w; v.aim = s.aim; v.kick = s.kick; v.reload = s.reload; v.swing = s.swing; v.armL = one && this.single(p) ? 1 : h?.armL || 0; v.armR = h?.armR || 0;
    if (dt > 0) { const y = wrap(Math.atan2(s.dir[2], s.dir[0]) - p.ryaw), e = Math.asin(clamp(s.dir[1], -1, 1)), k = 1 - dec(dt, p.isPlayer ? .018 : .07); s.yaw += (clamp(y, -1.6, 1.6) - s.yaw) * k; s.pitch += (clamp(e, -1.2, 1.2) - s.pitch) * k; }
    v.yaw = s.yaw; v.pitch = s.pitch; hold(pose, v);
  }
  aim(p, { on = true, at = null, dir = null, blind = false } = {}) { const s = this.get(p); if (!s) return false; s.blind = blind; s.aimW = on ? 1 : 0; this.point(s, at, dir); return true; }
  point(s, at, dir) { if (at) { chest(s.p, a3); const x = at[0] - a3[0], y = at[1] - a3[1], z = at[2] - a3[2], l = Math.hypot(x, y, z); if (l > .3 && isFinite(l)) { s.dir[0] = x / l; s.dir[1] = y / l; s.dir[2] = z / l; s.at = s.at || [0, 0, 0]; s.at[0] = at[0]; s.at[1] = at[1]; s.at[2] = at[2]; } } else if (dir && isFinite(dir[0] + dir[1] + dir[2])) { s.dir[0] = dir[0]; s.dir[1] = dir[1]; s.dir[2] = dir[2]; s.at = null; } }
  trigger(p, down) { const s = this.get(p); if (!s) return false; if (down && !s.down) { s.down = true; s.fresh = true; } else if (!down) s.down = false; return true; }
  reload(p) { const s = this.get(p); if (!s || s.reload >= 0 || s.mag >= s.w.mag || s.w.cls === 'blade' || s.w.cls === 'throw' || !(this.reserve(p, s.id) > 0)) return false; s.reload = 0; this.W.G.world.emit('reload', p.pos, .3).weapon = s.id; return true; }
  can(s) { const p = s.p; return p.alive && !p.gone && p.awake !== false && p.state !== 'ragdoll' && p.state !== 'down' && p.state !== 'dead' && p.state !== 'rise' && !((p.hurt?.armR || 0) > .8) && (p.state !== 'swim' && p.state !== 'seat' || !this.single(p) || oneHand(s.w) || this.swims(p) && s.w.shell === 'harpoon'); }
  /** Muzzle in the world: from the drawn hand when it was drawn lately, otherwise worked out. */
  muzzle(s, o) {
    const p = s.p, m = s.w.muzzle, f = s.frame; if (this.t - s.drawn < .06) { for (let i = 0; i < 3; i++) o[i] = f.p[i] + f.x[i] * m[0] + f.y[i] * m[1] + f.z[i] * m[2]; if (isFinite(o[0] + o[1] + o[2]) && Math.hypot(o[0] - p.pos[0], o[1] - p.pos[1] - 1, o[2] - p.pos[2]) < 2.6) return o; }
    chest(p, o); const d = s.dir, k = .35 + m[0]; o[0] += d[0] * k; o[1] += d[1] * k + .05; o[2] += d[2] * k; return o;
  }
  fire(p, { at = null, dir = null } = {}) { const s = this.get(p); if (!s) return false; if (at || dir) this.point(s, at, dir); if (this.shoot(s)) return true; if (s.cool > 0 && s.cool < .3 && s.reload < 0 && s.swing < 0 && !s.w.auto) { s.fresh = true; s.late = 0; return true; } return false; }
  shoot(s) {
    const w = s.w, p = s.p, G = this.W.G; if (!this.can(s) || s.cool > 0 || s.reload >= 0 || s.swing >= 0) return false; if (w.spin && s.spin < 1) return false;
    if (w.cls === 'throw' && !(this.reserve(p, s.id) > 0)) { this.dry(s); return false; } if (w.cls === 'throw' || w.cls === 'blade') { if (w.cls === 'throw' && p.data?.ammo && s.id in p.data.ammo) p.data.ammo[s.id]--; s.swing = 0; s.done = false; s.cool = 60 / w.rpm; return true; }
    if (s.mag <= 0) { this.dry(s); if (s.auto !== false) this.reload(p); return false; }
    s.mag--; s.cool += 60 / w.rpm; const m = this.muzzle(s, b3), d = this.line(s, m, d3); const h = p.hurt || {}, v = Math.hypot(p.vel[0], p.vel[2]), still = p.isPlayer ? 1 : 1.8 - s.skill, sp = w.spread * (1 + (w.hip - 1) * (1 - s.aim)) * (1 + s.heat * 3) * (1 + Math.min(1.5, v * .15)) * still * (p.isPlayer ? 1 : 3) * (1 + 2 * (h.armR || 0) + (h.weak || 0)) * (s.blind ? 2.5 : 1) + (s.blind ? .045 : 0); // blind from cover: about 4.5 m off at 100 m even with the best gun
    // the barrel stands in a wall: the round goes off against it
    chest(p, c3); const bx = m[0] - c3[0], by = m[1] - c3[1], bz = m[2] - c3[2], bl = Math.hypot(bx, by, bz); if (bl > .2) { const car = this.car(p), q = G.solids.raycast(c3, [bx / bl, by / bl, bz / bl], bl, { skip: car || p }); if (q && q.kind !== 'person') { m[0] = c3[0] + bx * .3; m[1] = c3[1] + by * .3; m[2] = c3[2] + bz * .3; } }
    for (let i = 0; i < w.pellets; i++) this.W.rounds.add(w, m, cone(d, sp), { by: p, skip: this.car(p) || p, vel: p.on?.vel || null, ship: p.on?.kind === 'vessel' ? p.on.ref : null });
    s.kick = Math.min(1.6, s.kick + (w.auto ? .55 : 1)); s.heat = Math.min(1, s.heat + w.kick * 6); this.W.on('shot', s, m, d); s.n++;
    const J = w.mass * w.pellets * w.v0 * (w.shell === 'rocket' ? .02 : 1); if (J > 9 && p.push && !p.isPlayer) p.push([p.pos[0], p.pos[1] + 1.35, p.pos[2]], [-d[0] * J, 0, -d[2] * J]);
    if (this.t - s.said > (w.auto ? .125 : 0)) { const e = G.world.emit('gunshot', m, w.cls === 'heavy' || w.id === 'sniper' ? 1 : w.cls === 'pistol' ? .5 : .75); e.weapon = s.id; e.cls = w.cls; e.dir = [d[0], d[1], d[2]]; e.by = p; e.n = s.n; s.n = 0; s.said = this.t; }
    if (s.mag <= 0 && (!p.isPlayer || w.mag === 1)) this.reload(p); return true;
  }
  /** Direction of flight that takes the round from the muzzle to s.at, with drop. */
  line(s, m, o) {
    const w = s.w, at = s.at; if (at) { const u = s.p.on?.vel || O3, t = solve(w, m, u, at, s.tv || u, o); s.far = t < 0; const c = o[0] * s.dir[0] + o[1] * s.dir[1] + o[2] * s.dir[2]; if (t > 0 && c > (w.cls === 'throw' || w.shell ? .3 : .55)) return o; const x = at[0] - m[0], y = at[1] - m[1], z = at[2] - m[2], l = Math.hypot(x, y, z); if (t <= 0 && l > 1 && (!s.p.isPlayer || w.cls === 'throw' && s.dir[1] < .5)) { const g = w.cls === 'throw' || w.shell === 'nade' ? .7 : .1, h = Math.hypot(x, z) || 1, c2 = Math.sqrt(1 - g * g); o[0] = x / h * c2; o[1] = g; o[2] = z / h * c2; return o; } }
    o[0] = s.dir[0]; o[1] = s.dir[1]; o[2] = s.dir[2]; return o;
  }
  dry(s) { s.cool = Math.max(s.cool, .45); this.W.G.world.emit('dry', s.p.pos, .2).weapon = s.id; }
  throws(s) { const p = s.p, w = s.w, m = b3; chest(p, m); m[1] += .45; m[0] += s.dir[0] * .45; m[2] += s.dir[2] * .45; const d = this.line(s, m, d3); if (!s.at) { d[1] += .22; const l = Math.hypot(d[0], d[1], d[2]); d[0] /= l; d[1] /= l; d[2] /= l; } const r = this.W.rounds.add(w, m, cone(d, p.isPlayer ? .004 : .04), { by: p, vel: p.on?.vel || p.vel }); if (r) { r.spin = 9; if (w.fuse) r.fuse = w.fuse; } this.W.G.world.emit('throw', m, .3).weapon = s.id; }
  slash(s) {
    const p = s.p, w = s.w, G = this.W.G, o = chest(p, b3), d = s.dir; let hit = null, best = 9; const near = G.people?.near?.(p.pos[0], p.pos[2], w.reach + .5) || []; for (const q of near) { if (q === p || !q.alive || q.gone || Math.abs(q.pos[1] - p.pos[1]) > 1.4) continue; const x = q.pos[0] - p.pos[0], z = q.pos[2] - p.pos[2], l = Math.hypot(x, z); if (l > w.reach + .25) continue; const c = l < .3 ? 1 : (x * d[0] + z * d[2]) / (l * (Math.hypot(d[0], d[2]) || 1)); if (c > .55 && l < best) { best = l; hit = q; } }
    if (hit) { const x = hit.pos[0] - p.pos[0], z = hit.pos[2] - p.pos[2], l = Math.hypot(x, z) || 1, h = [hit.pos[0] - x / l * .15, hit.pos[1] + .8 + Math.random() * .6, hit.pos[2] - z / l * .15], E = w.energy * (.6 + .8 * Math.random()); const guarded = this.get(hit)?.w.cls === 'blade' && Math.random() < .45; if (guarded) { const e = G.world.emit('impact', h, .25); e.what = 'steel'; e.blade = true; this.W.on('spark', h, [-x / l, .4, -z / l], 9); this.get(hit).kick = 1; return hit; } hit.hit?.({ pos: h, dir: [x / l, -.15, z / l], energy: E, impulse: w.impulse, radius: .012, mat: 'steel', what: 'blade', by: p }); return hit; }
    const q = G.solids.raycast(o, d, w.reach, { skip: p }); if (q) { G.solids.strike({ pos: q.point, dir: [...d], energy: w.energy, impulse: 6, radius: .01, mat: 'steel', what: 'blade', by: p }, q); const e = G.world.emit('impact', q.point, .15); e.what = stuffOf(q) === 'wood' ? 'wood' : 'steel'; e.blade = true; this.W.on('spark', q.point, q.normal, 4); } return null;
  }
  step(dt) {
    this.t += dt; const W = this.W.G.world; for (const s of this.map.values()) {
      const p = s.p, w = s.w; if (p.gone) { this.unhook(s); this.map.delete(p.id); continue; } if (!p.alive || p.state === 'dead') { this.take(p, true); continue; } if (p.weapon !== s.id) { if (p.weapon && WEAPONS[p.weapon]) { this.give(p, p.weapon); continue; } this.take(p); continue; } if (p.anim !== s.anim) this.hook(s);
      s.aim += ((s.aimW && this.can(s) ? 1 : 0) - s.aim) * (1 - dec(dt, s.aimW ? .055 : .12)); s.kick *= dec(dt, .055); s.heat *= dec(dt, .28); s.cool = s.cool > 0 ? s.cool - dt : 0; if (w.spin) s.spin = clamp(s.spin + (s.down ? dt / w.spin : -dt / 1.2), 0, 1); s.turn = (s.turn || 0) + s.spin * dt * 52;
      if (s.reload >= 0) { if (!this.can(s)) s.reload = -1; else if ((s.reload += dt / w.reload / (p.isPlayer ? 1 : .75 + .5 * s.skill)) >= 1) { s.reload = -1; const have = this.reserve(p, s.id), n = Math.min(w.mag - s.mag, have); s.mag += n; if (have < Infinity) p.data.ammo[s.id] = have - n; W.emit('reload', p.pos, .4).weapon = s.id; } }
      if (s.swing >= 0) { if (!this.can(s)) s.swing = -1; else { s.swing += dt / (w.cls === 'blade' ? .62 : .85); if (!s.done && s.swing > (w.cls === 'blade' ? .46 : .56)) { s.done = true; w.cls === 'blade' ? this.slash(s) : this.throws(s); } if (s.swing >= 1) s.swing = -1; } }
      if (s.down) { if (w.auto) { let n = 0; while (s.cool <= dt * .5 && s.mag > 0 && n++ < 3) { if (!this.shoot(s)) break; } if (n) s.fresh = false; } else if (s.fresh && (this.shoot(s) || s.cool <= 0)) s.fresh = false; if (s.mag <= 0 && s.cool <= Math.max(0, 60 / w.rpm - .4) && s.reload < 0 && s.swing < 0 && !(s.dryT > this.t) && w.cls !== 'throw' && w.cls !== 'blade' && this.can(s)) { s.dryT = this.t + .5; this.dry(s); if (s.auto !== false) this.reload(p); } /* empty and still held: click, then it is loaded */ }
      else if (s.fresh && !w.spin) { if (this.shoot(s) || (s.late = (s.late || 0) + dt) > .35) { s.fresh = false; s.late = 0; } } // a quick tap while the weapon still comes up is not lost
    }
    for (const p of this.W.G.people?.persons || []) if (p.weapon && p.alive && !this.map.has(p.id) && WEAPONS[p.weapon]) { this.give(p, p.weapon); break; } // somebody else handed out a weapon by name
  }
  /** Line of sight for person s to a point, looked at now and then (never more than four rays a tick for everybody). */
  sees(s, at, foe) { if (this.t < s.seeT || this.losT === this.t && this.los >= 4) return s.see; if (this.losT !== this.t) { this.losT = this.t; this.los = 0; } this.los++; s.seeT = this.t + .22 + Math.random() * .15; chest(s.p, a3); a3[1] += .15; const x = at[0] - a3[0], y = at[1] - a3[1], z = at[2] - a3[2], l = Math.hypot(x, y, z) || 1; const h = this.W.G.solids.raycast(a3, [x / l, y / l, z / l], l - .3, { skip: s.p }); s.block = h; return s.see = !h || h.ref === foe || h.kind === 'person' && this.W.G.factions?.hostile?.(s.p.faction, h.ref.faction); }
  /** Fight one target. foe = person, or { pos, vel } such as a place on a ship. opts: { hold: stay put, y: height to aim at, blind: shoot without seeing } -> 'fire' | 'wait' | 'far' */
  engage(p, foe, dt = 1 / 60, o = {}) {
    const s = this.get(p); if (!s || !this.can(s)) return 'wait'; const w = s.w, at = s.aimAt ||= [0, 0, 0], x = foe.pos[0] - p.pos[0], z = foe.pos[2] - p.pos[2], l = Math.hypot(x, z), low = foe.state === 'down' || foe.state === 'ragdoll' || foe.state === 'crawl'; at[0] = foe.pos[0]; at[1] = foe.pos[1] + (o.y ?? (low ? .3 : foe.want?.crouch ? .8 : 1.15)); at[2] = foe.pos[2]; s.tv = foe.vel || foe.on?.vel || null;
    s.off ||= [0, 0]; if (this.t > (s.offT || 0)) { s.offT = this.t + .5 + Math.random() * .6; const e = (1.15 - s.skill) * .042 * l; s.off[0] = (Math.random() - .5) * e * 2; s.off[1] = (Math.random() - .5) * e; } at[0] += s.off[0]; at[1] += s.off[1]; at[2] -= s.off[0]; this.aim(p, { on: true, at }); p.want.yaw = Math.atan2(z, x);
    if (l > w.range) { s.down = false; return 'far'; } if (w.cls === 'blade') { if (l < w.reach + .1 && s.swing < 0 && s.cool <= 0) this.shoot(s); return 'fire'; }
    if (!(o.blind || this.sees(s, at, foe))) { s.down = false; return 'wait'; } if (w.blast && l < 9 && w.cls !== 'pistol') { s.down = false; return 'near'; } if (s.foe !== foe) { s.foe = foe; s.react = .25 + Math.random() * (1.5 - s.skill); } if (s.react > 0) { s.react -= dt; return 'wait'; } if (s.aim < .85) return 'wait';
    if (s.rest > 0) { s.rest -= dt; s.down = false; return 'fire'; } if (w.auto) { if (!s.down) { s.burst = .12 + Math.random() * (l < 25 ? .5 : .28); this.trigger(p, true); } else if ((s.burst -= dt) <= 0) { s.down = false; s.rest = .35 + Math.random() * (1.6 - s.skill); } } else { this.shoot(s); s.rest = .25 + Math.random() * (1.7 - s.skill) + (w.blast ? 1.2 : 0); } return 'fire';
  }
  /** people/brain.js asks: person p has a weapon and is angry at foe. True = the legs and hands are mine this time. */
  brain(p, foe) {
    const s = this.get(p) || (this.give(p, p.weapon) ? this.get(p) : null); if (!s || !foe || foe.gone || !foe.pos) return false; const w = s.w, x = foe.pos[0] - p.pos[0], z = foe.pos[2] - p.pos[2], l = Math.hypot(x, z) || 1; const r = this.engage(p, foe), T = p.want; let go = 0;
    if (w.cls === 'blade') go = l > w.reach * .8 ? 1 : 0; else if (r === 'far' || r === 'wait' && !s.see && s.reload < 0) go = 1; else if (l < 4 || r === 'near') go = -1; if (go) { T.x = x / l * go; T.z = z / l * go; T.speed = go > 0 ? 3.4 : 1.8; } else { T.x = -z / l * s.side; T.z = x / l * s.side; T.speed = s.reload >= 0 || s.rest > .4 ? 1.1 : 0; if (Math.random() < .01) s.side = -s.side; } return true;
  }
  state(p) { const s = this.get(p); if (!s) return null; const o = s.out ||= {}; o.id = s.id; o.cls = s.w.cls; o.mag = s.mag; o.reserve = this.reserve(p, s.id); o.name = s.w.name; if (s.w.cls === 'throw' && o.reserve < Infinity) { o.cls = 'thrown'; o.mag = o.reserve; o.reserve = null; } /* counted: shown as a number */ o.aiming = s.aim; o.dir = s.dir; o.reload = s.reload; o.kick = s.kick; o.swing = s.swing; o.heat = s.heat; return o; }
  /** Where the weapon is drawn this frame. */
  place(s) { frame(s.p, s.frame); s.drawn = this.t; return s.frame; }
  clear() { for (const s of this.map.values()) { this.unhook(s); if (s.p.weapon === s.id) s.p.weapon = null; if (s.p.data) { s.p.data.mags = null; s.p.data.ammo = null; } } this.map.clear(); this.dropped.length = 0; }
}
