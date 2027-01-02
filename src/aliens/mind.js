// What a craft wants, by its mood: 0 curious, 1 abducting, 2 hostile, 3 invasion. It only sets goals and pulls triggers; flying is craft.js.
import { Beam, clamp, rr, len, sub, add, unit, dist, UP, DOWN } from './works.js';
import { doom } from './arms.js';
const R = Math.random, TAU = Math.PI * 2, hyp = Math.hypot;
const above = (S, c, p, k = .5) => { const h = c.K.h[0] + (c.K.h[1] - c.K.h[0]) * k; return S.drop([p[0], p[1] + 2, p[2]], 1, 400)[1] + h * Math.sqrt(Math.max(1, c.s)); };
/** Power of its weapons, from its size. */
export const might = c => clamp({ scout: 2.2, abductor: 4.5, strider: 5, mothership: 8 }[c.kind] * Math.sqrt(c.size / c.K.def), 1, 10);
export const caster = c => ({ from: () => c.muzzle(c.aimP), faction: 'aliens', by: c, bore: c.bore() });
const caps = { scout: 2, abductor: 26, mothership: 200 };
export function beamOf(S, c) { return c.beam ||= new Beam(S, { by: c, faction: 'aliens', force: c.K.force * (c.size / c.K.def) ** 3, rise: c.kind === 'scout' ? 4 : c.kind === 'abductor' ? 6 : 11, gap: { scout: 1.6, abductor: 1.2, mothership: 6 }[c.kind] * c.s, skip: c, take: r => { c.cargo.push(r); S.count.taken = (S.count.taken || 0) + 1; } }); }
/** Sets both ends of the beam from where the craft is now. */
export function aimBeam(S, c, B) { const m = c.mouth(), r = { scout: .9, abductor: 5.6, mothership: 4.8 }[c.kind] * c.s, y = c.tgt?.kind === 'ship' ? S.sea(m[0], m[2]) : S.drop(m, 0, 900)[1]; B.aim(m, [m[0], Math.min(y, m[1] - 2), m[2]], r, r * (c.kind === 'scout' ? 1.9 : 1.35) + .5); }

export function mind(S, c, dt) {
  if (c.kind === 'strider' && c.pilot) c.crouch = Math.max(0, (c.crouch || 0) - dt * .7);
  if (c.pilot) { if (c.beam) aimBeam(S, c, c.beam); return; } c.arrive = Math.max(0, c.arrive - dt); if (c.kind === 'strider') c.crouch = Math.max(0, (c.crouch || 0) - dt * .7); else if (c.arrive <= 0 && !c.leave && S.t > (c.flee || 0)) c.speed = 1;
  if (c.beam) aimBeam(S, c, c.beam); if (c.leave) return go(S, c, dt);
  if (c.offT) return; if (c.arrive > (c.kind === 'mothership' ? 22 : 3.5)) return; const m = S.moodOf(c), fight = m >= 2 || S.t < (c.fightT || 0); c.hunt = fight; c.think = (c.think || 0) - dt;
  if (!fight && S.t < (c.flee || 0)) { S.halt(c); c.tgt = null; c.speed = 1.9; if (c.kind === 'strider') return; const f = c.foe?.pos, d = f ? unit([c.pos[0] - f[0], 0, c.pos[2] - f[2]]) : c.fwd(); c.goal = add(add(c.pos, d, 90), UP, 25); return; }
  if (c.kind === 'mothership') return ruler(S, c, dt, m); if (fight) return war(S, c, dt, m); if (c.shot) S.halt(c); if (m === 1 && c.kind !== 'strider') return harvest(S, c, dt); return wonder(S, c, dt);
}
/** Sent away: up and off, a strider goes back into its light. */
function go(S, c, dt) {
  S.halt(c); c.leaveT = (c.leaveT || 0) + dt; if (c.kind === 'strider') { if (!c.lit) { c.lit = true; const g = [c.pos[0], c.pos[1] - 19 * c.s, c.pos[2]], col = [.4, .88, 1]; S.thump(g, 14 * c.s, col, 9000, .7); S.put({ life: 1.4, draw(e, fx) { fx.cone([g[0], g[1] + 420, g[2]], g, 5 * c.s, 9 * c.s, col, 1.4 * Math.sin(Math.PI * e.t / 1.4), { rise: 14 }); } }); } if (c.leaveT > .7) c.gone = true; return; }
  c.speed = 3; c.face = null; c.goal = [c.pos[0] + Math.cos(c.yaw) * 400, c.pos[1] + 500, c.pos[2] + Math.sin(c.yaw) * 400]; if (c.leaveT > (c.kind === 'mothership' ? 24 : 9)) c.gone = true;
}
/** Curious: goes to look at things, shines a thin light on them, sometimes lifts something a little and puts it down again. */
function wonder(S, c, dt) {
  const T = c.tgt; c.wt = (c.wt || 0) - dt; if (!T || !T.alive() || c.wt <= 0) { if (c.beam) c.beam.want = false; c.wantOpen = 0; c.look = null; c.shineAt = null; if (c.think > 0) return drift(S, c); c.think = .8; c.tgt = S.pick(c.home || c.pos, c.kind === 'strider' ? 220 : 420, { people: 1, cars: .8, ships: .7, props: .3, monsters: 1 }); c.wt = rr(9, 16); c.side = R() * TAU; c.play = R() < .45; if (!c.tgt) return drift(S, c, true); S.sound('ping', c.kind, c.pos); }
  const p = c.tgt.pos(); if (c.kind === 'strider') { const d = unit([c.pos[0] - p[0], 0, c.pos[2] - p[2]]), k = 24 * c.s + c.tgt.r; c.goal = add(p, d, k); c.face = p; c.look = p; return; } c.side += dt * .12; const lift = c.kind === 'abductor' && c.play && c.tgt.kind !== 'ship', k = c.kind === 'abductor' ? (lift ? 0 : 20 * c.s) : 9 * c.s + 6 + c.tgt.r * .6, y = above(S, c, p, c.kind === 'abductor' ? .25 : .05); c.goal = [p[0] + Math.cos(c.side) * k, c.beam?.held.size ? c.goal[1] : y, p[2] + Math.sin(c.side) * k]; c.face = p; const near = hyp(c.pos[0] - c.goal[0], c.pos[2] - c.goal[2]) < 6 + c.s;
  if (lift && near) { const B = beamOf(S, c); B.o.take = null; B.want = c.wt > 1.2; B.o.rise = 2.4; B.o.lower = c.wt < 6 ? 3 : 0; c.wantOpen = 1; B.o.gap = 9; } else if (c.beam) { c.beam.want = false; c.wantOpen = 0; } c.shineAt = near && !lift ? p : null;
}
function drift(S, c, far) { if (!far && c.wander && (len(sub(c.goal, c.pos)) > 8 || R() > .02)) return; c.wander = true; const h = c.home || c.pos, a = R() * TAU, r = rr(30, 170) * Math.sqrt(c.s), q = [h[0] + Math.cos(a) * r, h[1], h[2] + Math.sin(a) * r]; c.goal = [q[0], c.kind === 'strider' ? q[1] : above(S, c, q, R()), q[2]]; c.face = null; c.shineAt = null; }
/** Abducting: over the thing, beam on, up with it, next. */
function harvest(S, c, dt) {
  c.shineAt = null; let B = beamOf(S, c); if (!B.o.take) { B.end(); c.beam = null; B = beamOf(S, c); } if (c.cargo.length >= caps[c.kind]) { B.want = false; c.wantOpen = 0; c.goal = [c.pos[0], c.pos[1] + 200, c.pos[2]]; c.speed = 1.6; if (c.pos[1] > Math.max(0, c.floor) + 380) { S.taken.push(...c.cargo.splice(0)); if (S.taken.length > 200) S.taken.splice(0, 50); } return; }
  const T = c.tgt; c.wt = (c.wt || 0) - dt; if (!T || !T.alive() || c.wt <= 0 || T.ref.gone) { if (c.think > 0 || B.held.size && B.on > .5 && c.wt > -9) return; c.think = .6; const big = B.o.force / 9.81; c.tgt = S.pick(c.pos, 700, c.kind === 'scout' ? { people: 1 } : { people: 1, cars: .9, props: .7, ships: .5 }, (p, r, k) => (k === 'person' || k === 'crowd' || (r.mass || 1500) < big * .8) && !S.list.some(o => o !== c && o.tgt?.ref === r)); c.wt = 26; if (!c.tgt) { B.want = false; c.wantOpen = 0; return drift(S, c); } }
  const p = c.tgt.pos(), ship = c.tgt.kind === 'ship', v = c.tgt.ref.vel || [0, 0, 0], y = S.drop([p[0], p[1] - (ship ? 0 : 1), p[2]], .3, 400)[1]; if (!B.held.has(c.tgt.ref)) c.goal = [p[0] + v[0] * .8, y + (ship ? c.tgt.ref.radius * .55 + 16 : 0) + (c.kind === 'scout' ? 11 : 17) * Math.sqrt(c.s) + 4, p[2] + v[2] * .8]; const off = hyp(c.pos[0] - p[0], c.pos[2] - p[2]); B.want = off < Math.max(3, c.s * 5) || B.held.size > 0; c.wantOpen = off < 40 * c.s ? 1 : 0; c.speed = off > 80 ? 1.4 : 1;
}
const lead = (p, T, d) => { const v = T.ref?.vel; return v && T.kind !== 'house' ? [p[0] + v[0] * d / 260, p[1], p[2] + v[2] * d / 260] : p; };
/** Everybody who fights except the mothership. */
function war(S, c, dt, m) {
  if (c.beam) c.beam.want = false; c.shineAt = null; let T = c.tgt; c.wt = (c.wt || 0) - dt; if (!T || !T.alive() || c.wt <= 0) { if (c.shot) { c.shot.release(); c.shot = null; } c.look = null; if (c.think > 0) return; c.think = .7; const f = c.foe; T = c.tgt = f && !f.gone && f.alive !== false && f.pos && dist(f.pos, c.pos) < 900 && R() < .6 ? { ref: f, kind: 'foe', pos: () => S.heart(f), alive: () => !f.gone && f.alive !== false && !f.dead, r: f.radius || 1.5 } : S.pick(c.pos, c.kind === 'strider' ? 380 : 800, { people: .7, cars: .9, ships: 1, houses: m > 2 ? .9 : .25, monsters: 1 }); c.wt = rr(12, 20); c.side = R() * TAU; c.pass = 1; if (!T) return drift(S, c); }
  const p = T.pos(), d = dist(p, c.pos), pw = might(c); c.aimP = p; c.look = p; c.fireT = (c.fireT ?? rr(.5, 2)) - dt; if (c.shot?.over) c.shot = null; const busy = !!c.shot;
  if (c.kind === 'scout') { // runs in, breaks off, comes round again
    if (c.pass > 0) { c.goal = [p[0], above(S, c, p, 0) + 4, p[2]]; c.speed = 1.25; if (hyp(p[0] - c.pos[0], p[2] - c.pos[2]) < 24 + T.r * .5) { c.pass = -1; c.side = Math.atan2(c.vel[2], c.vel[0]) + rr(-.9, .9); } } else { c.goal = [p[0] + Math.cos(c.side) * 210, above(S, c, p, 1) + 14, p[2] + Math.sin(c.side) * 210]; if (hyp(c.goal[0] - c.pos[0], c.goal[2] - c.pos[2]) < 40) c.pass = 1; } c.face = c.pass > 0 ? p : null; const u = unit(sub(p, c.pos)), f = c.fwd(), on = f[0] * u[0] + f[2] * u[2] > .6 && d < 260 && c.pass > 0;
    if (on && !busy && c.fireT <= 0) { c.shot = S.cast('plasma', caster(c), p, pw, { wild: .02 }); c.burst = rr(.7, 1.5); } if (c.shot) { c.shot.aim(lead(p, T, d)); if ((c.burst -= dt) <= 0 || !on) { c.shot.release(); c.shot = null; c.fireT = rr(.5, 1.4); } } return;
  }
  if (c.kind === 'abductor') { c.side += dt * .05; const k = 55 * Math.sqrt(c.s) + T.r; c.goal = [p[0] + Math.cos(c.side) * k, above(S, c, p, .6), p[2] + Math.sin(c.side) * k]; if (c.fireT <= 0 && !busy && d < 420) { const w = R(), id = w < .42 ? 'cut' : w < .72 ? 'plasma' : w < .84 ? 'well' : w < .92 ? 'emp' : w < .96 ? 'swarm' : 'ash'; c.shot = S.cast(id, caster(c), p, id === 'emp' ? pw * .6 : pw, { wild: .03, quick: 1.5 }); sweep(c, id === 'cut' ? 4.2 : 2.2); c.fireT = rr(2.5, 5); if (id !== 'cut' && id !== 'plasma') c.shot = null; } }
  else { const u = unit([c.pos[0] - p[0], 0, c.pos[2] - p[2]]); c.goal = add([p[0], 0, p[2]], u, 34 * c.s + T.r); c.face = p; if (c.fireT <= 0 && !busy && d < 260 + 60 * c.s) { c.shot = S.cast(R() < .74 ? 'heat' : 'sonic', caster(c), p, pw, { quick: 1.8 }); sweep(c, rr(3, 5)); c.fireT = rr(2, 4); } }
  if (c.shot) { c.swT += dt; const L = (T.r * .8 + 5) * (c.shot.cast.id === 'plasma' ? .3 : 1), q = add(p, c.sw, clamp(c.swT / c.burst * 2 - 1, -1, 1) * L); c.aimP = q; c.look = q; c.shot.aim(lead(q, T, d)); if (c.swT > c.burst + c.shot.cast.wind) { c.shot.release(); c.shot = null; } }
}
function sweep(c, T) { c.swT = 0; c.burst = T; c.sw = unit([rr(-1, 1), 0, rr(-1, 1)]); }
/** The mothership: hangs over the place, sends the others out, and in the end opens its lens. */
function ruler(S, c, dt, m) {
  const h = c.home || c.pos, high = p => S.drop([p[0], p[1] + 20, p[2]], 1, 300)[1] + c.K.h[0] + c.r * .18; if ((c.highT = (c.highT || 0) - dt) <= 0) { c.highT = 1; c.gy = high(h); } if (m === 0) { c.goal = [h[0], c.gy, h[2]]; if (c.beam) c.beam.want = false; c.wantOpen = 0; return; } c.fireT = (c.fireT ?? 5) - dt; c.sendT = (c.sendT ?? 6) - dt;
  if (m === 1) {
    const B = beamOf(S, c); if (c.cargo.length > 150) c.cargo.splice(0, 60); c.wt = (c.wt || 0) - dt; if (!c.tgt || !c.tgt.alive() || c.wt < 0) { if (c.think > 0) return; c.think = 1; c.tgt = S.pick(c.pos, 1500, { ships: 1, cars: .4, props: .3, people: .3 }, (p, r, k) => k === 'crowd' || k === 'person' || (r.mass || 1500) < B.o.force / 14); c.wt = 70; if (!c.tgt) { c.goal = [h[0], c.gy, h[2]]; B.want = false; return; } }
    const p = c.tgt.pos(), off = hyp(c.pos[0] - p[0], c.pos[2] - p[2]), hold = B.held.has(c.tgt.ref) && B.on > .5; if (!hold) c.goal = [p[0], S.top(p[0], p[2]) + 90 + c.r * .30, p[2]]; c.wantOpen = 1; B.want = off < c.s * 6 + 4 || B.held.size > 0; return;
  }
  if (c.beam) c.beam.want = false; if (c.sendT <= 0 && S.list.filter(o => o.alive && o.from === c).length < (m === 3 ? 5 : 3)) { c.sendT = m === 3 ? 7 : 14; const a = R() * TAU, q = [c.pos[0] + Math.cos(a) * c.r * .5, c.pos[1] - c.r * .25, c.pos[2] + Math.sin(a) * c.r * .5], n = S.spawn(R() < .78 ? 'scout' : 'abductor', q, undefined, { quiet: true, yaw: a }); if (n) { n.pos = [...q]; n.prev = [...q]; n.vel = [Math.cos(a) * 30, -12, Math.sin(a) * 30]; n.from = c; n.home = [...h]; n.goal = add(q, DOWN, 40); S.sound('ping', 'mothership', q); } }
  if (m === 3 && !c.party && c.arrive <= 0) { c.party = true; for (let i = 0; i < 7; i++) S.after(4 + i * 1.6, () => { if (!c.alive) return; const a = R() * TAU, r = rr(15, 70), p = [h[0] + Math.cos(a) * r, h[1] + 10, h[2] + Math.sin(a) * r]; if (!S.wet(p[0], p[2])) S.land(['ithari', 'ithari', 'grolm', 'ooma'][R() * 4 | 0], p); }); }
  c.killT = (c.killT ?? 22) - dt; if (c.tellE && (c.tellE.over || c.tellE.t > c.tellE.life - .1)) { c.tellE = null; c.wantOpen = 0; } if (c.tellE) return; let T = c.tgt?.alive() ? c.tgt : null; if (!T && c.think <= 0) { c.think = 1; T = c.tgt = S.pick(h, 900, { ships: 1, houses: 1, cars: .4, people: .3 }); } if (!T) { c.goal = [h[0], c.gy, h[2]]; return; } const p = T.pos(); c.aimP = p; if (c.highT === 1) c.goal = [p[0], high(p), p[2]]; const off = hyp(c.pos[0] - p[0], c.pos[2] - p[2]);
  if (m === 3 && c.killT <= 0 && off < c.r * .55) { c.killT = 48; c.wantOpen = 1; c.goal = [...c.pos]; c.tellE = doom(S, { ...caster(c), power: might(c), seen: { point: off < c.r * .3 ? p : add(p, sub(c.pos, p), .3) }, dir: DOWN }, { from: () => c.mouth(), dead: () => !c.alive || !!c.offT, r: clamp(c.s * 5, 6, 48) }); c.tgt = null; return; }
  if (c.fireT <= 0) { c.fireT = m === 3 ? rr(4, 7) : rr(7, 11); const q = S.pick(c.pos, 700, { ships: 1, houses: .5, cars: .7, people: .3 }); if (q) { c.aimP = q.pos(); const id = R() < .6 ? 'well' : 'plasma', a = S.cast(id, caster(c), c.aimP, might(c) * .8, { wild: .02 }); if (id === 'plasma') S.after(1.6, () => a?.release()); } }
}
