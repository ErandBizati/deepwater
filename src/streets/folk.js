// What ordinary people do in a disaster. One hook in Brain.step (src/people/brain.js) asks lead(); nothing else in there changes. A plan lives in p.data.streets: { q, what, ... }.
// Everybody notices at their own time, by distance, by where they look and by their nerve; runs by real ways (ways.js), not in a straight line; and calms down again at their own time.
import { netOf, nearestNode } from '../people/brain.js';
const { hypot, max, atan2, cos, sin } = Math, R = Math.random, rr = (a, b) => a + (b - a) * R(), YIELD = new Set(['fight', 'help', 'respond', 'mend', 'sick', 'board', 'none']), LOOKS = ['hands', 'folded', 'comfort'];
export class Folk {
  constructor(D) { this.D = D; this.G = D.G; this.cars = 0; }
  clear() { for (const p of this.G.people?.persons || []) if (p.data?.streets && !p.data.streets.unit) p.data.streets = null; }
  /** The danger that matters to somebody here: the nearest edge. */
  find(p) { let b = null, bd = 1e9; for (const q of this.D.inc.list) { if (!q.hot) continue; const d = hypot(q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]) - q.r; if (d < q.r * 1.6 + 45 && d < bd) { bd = d; b = q; } } return b; }
  /** An officer points the way: that settles it. */
  told(p, q) { const s = p.data.streets; if (s?.unit) return; if (!s) this.begin(p, q, 'run', rr(.3, 1.2)); else if (s.what === 'watch' || s.what === 'look') this.turn(p, 'run'); if (p.data.streets) p.data.streets.calm = true; }
  begin(p, q, what, wait = 0) { p.data.streets = { q, what, wait, node: -1, was: -1, t: 0, stay: 0, stuck: 0, x: p.pos[0], z: p.pos[2], side: rr(-1.2, 1.2) }; }
  /** On to the next thing. */
  turn(p, what) { const s = p.data.streets; s.what = what; s.t = 0; s.stay = 0; s.node = -1; s.was = -1; p.acting = null; p.phone = 0; }
  /** Notices or not, and what it means to them. */
  notice(b, q) {
    const p = b.p, dx = q.pos[0] - p.pos[0], dz = q.pos[2] - p.pos[2], d = hypot(dx, dz), see = (cos(p.yaw) * dx + sin(p.yaw) * dz) / (d || 1) > .1, inside = d < q.r; if (p.on?.kind === 'vessel' || !inside && !see && q.level < 3 && R() < .7) return; const n = b.nerve, late = rr(.2, 1.4) + d / 90 + (see ? 0 : rr(.3, 1.6));
    if (inside) { this.begin(p, q, n < .13 ? 'freeze' : 'run', late * (d < q.r * .6 ? .5 : 1)); const s = p.data.streets; s.hide = (q.foes > 0 || q.has('attack', 'shots', 'monster')) && R() < .45; if (n > .3 && R() < .3) s.kin = this.kin(p); return; }
    /* further off: some come nearer, some film, some leave at once, some do not care */ const u = R(), grave = q.level > 3 || q.foes > 0 || q.has('flood', 'nuke'); this.begin(p, q, grave ? u < .75 ? 'run' : 'watch' : u < .22 ? 'leave' : u < .4 + n * .25 ? 'look' : u < .85 ? 'watch' : 'none', late + rr(0, 2)); }
  /** Whoever they are out with: somebody close by. */
  kin(p) { let k = null; p.M?.each?.(p.pos[0], p.pos[2], 45, q => { if (!k && q !== p && q.role === 'civil' && q.awake && !q.isPlayer && hypot(q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]) > 6 && (q.id + p.id) % 3 === 0) k = q; }); return k; }
  // ------------------------------------------------------------------------------------------------ the hook
  lead(b, h, M) {
    const p = b.p; if (p.isPlayer || p.ctl !== 'brain' || p.state !== 'stand' || p.role === 'guard' || p.role === 'medic' || p.role === 'wizard' || p.role === 'fire') return false; const s = p.data.streets; if (YIELD.has(b.mode)) { if (s) s.node = -1; return false; }
    if (!s) { if ((b.sniff = (b.sniff ?? R()) - h) > 0) return false; b.sniff = .5 + R() * .5; const q = this.find(p); if (!q || b.mode !== 'flee' && (q.level < 2 && !(q.fire > 0) || p.data.seenQ === q.id)) return false; p.data.seenQ = q.id; this.notice(b, q); return false; }
    if (s.wait <= 0 && b.nerve > .3 && s.what !== 'freeze' && s.what !== 'cover' && s.what !== 'hide' && (s.eye = (s.eye ?? R() * 2) - h) <= 0) { s.eye = 1.6 + R(); if ((s.what !== 'run' || b.nerve > .6) && this.D.kneel(b, M, s.what === 'run' ? 9 : 28)) return false; } const q = s.q; s.t += h; if (s.wait > 0) { s.wait -= h; if (s.wait > 0 || s.what === 'none') { if (s.wait <= 0) p.data.streets = null; return false; } s.t = 0; if (s.what === 'run' && R() < .5) this.D.voices.want(R() < .45 ? 'vScream' : 'vShout', p, 1); } if (s.what === 'none') { p.data.streets = null; return false; } if (b.mode === 'flee' && (s.what === 'watch' || s.what === 'look' || s.what === 'catch' || s.what === 'leave')) this.turn(p, 'run');
    if (!q.hot && !s.over) { s.over = true; s.rest = rr(3, 32) + (s.what === 'run' ? 6 : 0); } if (q.hot) s.over = false; if (s.over && (s.rest -= h) <= 0) { this.done(b); return false; } return this[s.what](b, h, M, s, q) !== false;
  }
  done(b) { const p = b.p; p.data.streets = null; p.acting = null; p.phone = 0; p.want.speed = 0; p.stance = null; b.mode = 'idle'; b.t = 1 + R() * 4; b.node = -1; b.threat = null; }
  /** Keeps Brain quiet while we steer. */
  hold(b, mode, q) { b.mode = mode; b.t = 6; (b.threat ||= [0, 0, 0])[0] = q.pos[0]; b.threat[1] = q.pos[1]; b.threat[2] = q.pos[2]; }
  // ------------------------------------------------------------------------------------------------ plans
  freeze(b, h, M, s, q) { const p = b.p; this.hold(b, 'flee', q); p.want.speed = 0; p.fear = max(p.fear, .85); if (!p.acting) p.act('cower', 3); if (s.t > (s.stay ||= rr(1.5, 5))) this.turn(p, 'run'); }
  run(b, h, M, s, q) {
    const p = b.p, d = hypot(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]), W = q.way, N = netOf(this.G); this.hold(b, 'flee', q); p.fear = max(p.fear, d < q.r ? .85 : .55); p.stance = null; p.acting = null; if (R() < h * (d < q.r ? .12 : .05)) this.D.voices.want(R() < .3 && s.t < 14 ? 'vScream' : R() < .7 ? 'vShout' : 'vCall', p, .9); if (s.calm && d > q.r + 25) { this.turn(p, 'leave'); return; }
    if (d > q.r * 1.25 + 30 && !this.D.wet(q, p.pos)) { /* far enough */ const u = R(); this.turn(p, q.has('flood', 'nuke') ? 'leave' : u < .5 ? 'watch' : u < .72 ? 'catch' : 'leave'); p.want.speed = 0; return; }
    if (!s.tried && s.t > .8) { s.tried = true; if (R() < .34 && !this.D.shut(p.pos) && b.car()) { this.cars++; return false; } } if (s.hide) { s.hide = false; const r = this.D.refuge(q, p.pos), c = r ? null : this.behind(p, q); if (r || c) { this.turn(p, r ? 'hide' : 'cover'); s.at = r ? r.door : c; return; } }
    const v = (3.7 + b.nerve * 1.9) * p.lame, k = s.kin; if (k && !s.met) { /* to their own people first, when those are near */ if (k.gone || !k.awake || s.t > 9) s.met = true; else { const e = hypot(k.pos[0] - p.pos[0], k.pos[2] - p.pos[2]); if (e < 2.2) { s.met = true; s.node = -1; const o = k.data.streets; if (o && !o.unit) o.pace = v; s.pace = v; } else { this.D.voices.want('vCall', p, .7); if (e < 26) b.to(k.pos[0], k.pos[2], v); else b.route(k.pos, v, e); return; } } }
    const m = hypot(p.pos[0] - s.x, p.pos[2] - s.z); s.x = p.pos[0]; s.z = p.pos[2]; s.stuck = m < .12 * h * v ? s.stuck + h : 0; if (s.stuck > 1.2) { s.stuck = 0; s.node = nearestNode(N, p.pos[0] + rr(-14, 14), p.pos[2] + rr(-14, 14), 30); s.side = -s.side; s.was = -1; }
    if (!W?.ready || W.net !== N) { b.flee(h, M); return; } if (!(s.node >= 0) || s.node >= N.n) { s.node = nearestNode(N, p.pos[0], p.pos[2], 36); s.was = -1; if (s.node < 0) { b.flee(h, M); return; } const n = W.next(s.node, -1, 4); if (n >= 0) { s.was = s.node; s.node = n; } }
    const a = s.was >= 0 ? s.was : s.node, ex = N.x[s.node] - N.x[a], ez = N.z[s.node] - N.z[a], l = hypot(ex, ez) || 1, w = N.kind[s.node] > 2 ? 0 : s.side; if (b.to(N.x[s.node] - ez / l * w, N.z[s.node] + ex / l * w, (s.pace || v) * (p.lame < .9 ? p.lame : 1)) < 2) { const n = W.next(s.node, s.was, 5), o = n < 0 ? this.off(N, s, q, 6) : n; s.was = s.node; s.node = o; }
  }
  /** Of the ways on from here the one that leads furthest from it. */
  off(N, s, q, jit) { let g = -1, e = -1e9; for (let i = 0; i < 6; i++) { const o = N.link[s.node * 6 + i]; if (o < 0 || o >= N.n || N.kind[o] > 2) continue; const f = hypot(N.x[o] - q.pos[0], N.z[o] - q.pos[2]) + R() * jit - (o === s.was ? 30 : 0); if (f > e) { e = f; g = o; } } return g; }
  /** On the side of a parked car that looks away from it. */
  behind(p, q) { let c = null, cd = 22; for (const v of this.G.vehicles?.list || []) { if (v.dead || v.fire > 0 || v.rail || v.speed > 1 || v.spec.cls !== 'car') continue; const d = hypot(v.pos[0] - p.pos[0], v.pos[2] - p.pos[2]); if (d < cd) { cd = d; c = v; } } if (!c) return null; const side = (c.pos[0] - q.pos[0]) * c.R[6] + (c.pos[2] - q.pos[2]) * c.R[8] >= 0 ? 1 : -1; return c.toWorld(rr(-1.3, 1.3), 0, side * (c.spec.W / 2 + .75), [0, 0, 0]); }
  cover(b, h, M, s, q) { const p = b.p; this.hold(b, 'flee', q); p.fear = max(p.fear, .7); if (b.to(s.at[0], s.at[2], 4.4 * p.lame) > .7 && s.t < 9) return; p.want.speed = 0; b.face(q.pos); if (!p.acting) p.act('cower', 5); if (s.t > (s.stay ||= rr(14, 34))) this.turn(p, 'run'); }
  hide(b, h, M, s, q) { const p = b.p, d = hypot(s.at[0] - p.pos[0], s.at[2] - p.pos[2]); this.hold(b, 'flee', q); p.fear = max(p.fear, .7); if (d > 1.6 && s.t < 30) { b.route(s.at, 4.4 * p.lame, d); return; } p.want.speed = 0; b.face(q.pos); if (!p.acting) p.act(R() < .6 ? 'cower' : 'folded', 6); if (s.t > (s.stay ||= rr(35, 80)) && !q.foes) this.turn(p, 'leave'); }
  /** Goes nearer to see, but not too near. */
  look(b, h, M, s, q) { const p = b.p, d = hypot(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]); s.stay ||= q.r * (1.25 + .5 * (1 - b.nerve)) + 12; this.hold(b, 'watch', q); if (d > s.stay && s.t < 40) b.route(q.pos, 1.5 + b.nerve, d); else this.turn(p, 'watch'); }
  watch(b, h, M, s, q) {
    const p = b.p, d = hypot(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]); this.hold(b, 'watch', q); if (R() < .25 && b.look(M)) return false; p.want.speed = 0; b.face(q.pos); if (d < q.r + 6) { /* it has come nearer */ if (q.level > 2 || d < q.r * .8) { this.turn(p, 'run'); return; } p.acting = null; p.want.x = (p.pos[0] - q.pos[0]) / (d || 1); p.want.z = (p.pos[2] - q.pos[2]) / (d || 1); p.want.speed = 1.2; return; }
    s.stay ||= rr(12, 60); s.film ??= R(); if (!s.rang && s.film > .35 && s.film < .6) { s.rang = true; this.G.people?.ashore?.aid?.call?.(q.pos, q.foes ? 'crime' : q.hurt ? 'hurt' : 'fire', q.by?.faction ? q.by : null); } if (!p.acting) p.act(s.film < .35 ? 'photo' : LOOKS[R() * 3 | 0], rr(3, 9)); if (s.t > s.stay) this.turn(p, 'leave'); }
  /** Hands on the knees, then somebody's arm round them. */
  catch(b, h, M, s, q) { const p = b.p; this.hold(b, 'watch', q); p.want.speed = 0; if (hypot(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]) < q.r + 8) { this.turn(p, 'run'); return; } if (s.t > (s.stay ||= rr(10, 45))) { this.turn(p, R() < .5 ? 'watch' : 'leave'); return; } if (!p.acting) { p.act(s.t < 6 ? 'knees' : 'comfort', 5); if (R() < .3) this.D.voices.want('vCry', p, .8); } }
  /** Off home, briskly, by the ordinary ways but not back into it. */
  leave(b, h, M, s, q) { const p = b.p, N = netOf(this.G), d = hypot(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]); this.hold(b, 'watch', q); if (d > q.r * 2.2 + 90 || s.t > 70) { this.done(b); return false; } if (d < q.r || this.D.wet(q, p.pos)) { this.turn(p, 'run'); return; } if (!(s.node >= 0) || s.node >= N.n) { s.node = nearestNode(N, p.pos[0], p.pos[2], 36); s.was = -1; if (s.node < 0) { this.done(b); return false; } } if (b.to(N.x[s.node] + s.side * .5, N.z[s.node], (1.9 + b.nerve * .8) * p.lame) < 1.8) { const o = this.off(N, s, q, 12); s.was = s.node; s.node = o; } }
}
