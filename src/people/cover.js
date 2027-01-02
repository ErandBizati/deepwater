// People who are shot at, or stand too near a fire: down behind the nearest rail, vent, boat or deckhouse wall and stay there; when it goes on for long, in through the doors nobody is looking at; and out again when it is over. No three import.
// G.people.crowd.cover.fire(vessel, from, heat): she is under fire from that world point, heat 0..1. Ask again every second or so, it fades by itself.
import { nodeX, nodeZ, topAt } from './nav.js';
import { ST } from './crowd.js';
import { CLIPS } from './clips.js';
import { toLocal } from '../sim/math.js';
const C = Object.fromEntries(CLIPS.map((n, i) => [n, i])), R = Math.random, clamp = (x, a, b) => x < a ? a : x > b ? b : x, l3 = [0, 0, 0], P = [0, 0, 0], OCT = 8;
const GOING = 1, DOWN = 2, INSIDE = 3;
export class Cover {
  constructor(crowd) { this.C = crowd; this.at = new Uint8Array(crowd.st.length); this.id = new Int32Array(crowd.st.length); this.queue = new Int32Array(512); this.n = { covered: 0, inside: 0, ran: 0 }; }
  fire(V, from, heat) {
    const d = this.C.decks.find(d => d.V === V && !d.dead), b = d && V.bodies.find(b => b.alive); if (!b) return; toLocal(b.matrix, from[0], from[1], from[2], l3); const t = this.C.G.env.time, h = d.hot ||= { x: 0, z: 0, heat: 0, t, since: t }; if (this.heat(d) < .05) h.since = t; const l = Math.hypot(l3[0], l3[2]) || 1; h.x = l3[0]; h.z = l3[2]; h.y = l3[1]; h.far = l; h.heat = Math.max(this.heat(d), clamp(heat, 0, 1)); h.t = t;
  }
  /** How bad it is just now: holds for three seconds, then fades within about ten. */
  heat(d) { const h = d.hot; if (!h) return 0; const a = this.C.G.env.time - h.t; return a < 0 ? 0 : h.heat * clamp(1.3 - a / 10, 0, 1); }
  /** 0 open, 1 to the chest, 2 above the head: what stands between node a and the enemy. Worked out once a place and direction. */
  shelter(d, a, o) {
    const m = d.cov ||= [], M = m[o] ||= new Int8Array(d.nav.n).fill(-1); if (M[a] >= 0) return M[a]; const N = d.nav, g = o / OCT * 6.2832, c = Math.cos(g), s = Math.sin(g), x = nodeX(N, a), z = nodeZ(N, a), y = N.y[a]; let k = 0; for (const t of [.45, .75, 1.05]) { const h = topAt(N, x + c * t, y + 1.75, z + s * t) - y; if (h > 1.6) { k = 2; break; } if (h > .72) k = 1; } return M[a] = k;
  }
  /** The best place within reach along the deck, in a straight run. avoid: { x, z, r } a fire. */
  place(i, d, nd, o, avoid) {
    const Cw = this.C, N = d.nav, Q = this.queue, mark = d.covAt ||= new Int32Array(N.n), stamp = d.covN = (d.covN || 0) + 1, X = Cw.x[i], Z = Cw.z[i]; let n = 1, best = -1, B = -1e9; Q[0] = nd; mark[nd] = stamp; for (let h = 0; h < n && h < 300; h++) {
      const a = Q[h], x = nodeX(N, a), z = nodeZ(N, a), D = Math.hypot(x - X, z - Z); if (D > 15) continue; if ((d.occ[a] < 0 || d.occ[a] === i) && !(D > .1 && D < .3)) { let s = -D * .16 + Cw.seed[i] * ((a * 7919 % 13) / 13); if (o >= 0) { const k = this.shelter(d, a, o); s += k === 2 ? 3.4 : k === 1 ? 2.2 : 0; } if (avoid) { const f = Math.hypot(x - avoid.x, z - avoid.z); s += Math.min(0, f - avoid.r) * .9; } if (s > B && (D < .5 || Cw.clear_(d, i, -1, D, [x, 0, z]))) { B = s; best = a; } }
      for (let e = 0; e < 4; e++) { const b = N.link[a * 8 + e]; if (b >= 0 && mark[b] !== stamp && n < 512) { mark[b] = stamp; if (Cw.solid(d, b)) Q[n++] = b; } } } return best;
  }
  /** The fire that is too close for this one, if any. */
  blaze(i, d) { const all = this.C.G.fire?.deck?.L; if (!all?.length) return null; const now = this.C.G.env.time, c = d.covFires ||= { t: -9, L: [] }; if (now - c.t > .25 || now < c.t) { c.t = now; c.L = all.filter(f => f.d === d); } const L = c.L; if (!L.length) return null; let b = null, B = 0; for (const f of L) { if (Math.abs(f.l[1] - this.C.y[i]) > 7) continue; const r = 9 + 2.1 * f.s, D = Math.hypot(f.l[0] - this.C.x[i], f.l[2] - this.C.z[i]); if (D < r && r - D > B) { B = r - D; b = this.b_ ||= { x: 0, z: 0, r: 0 }; b.x = f.l[0]; b.z = f.l[2]; b.r = r + 4; } } return b; }
  /** Asked by crowd.thinkOne, five times a second a person. True: they are busy with it. */
  think(i, d, nd, st) {
    const Cw = this.C, A = this.at; if (this.id[i] !== Cw.id[i]) { this.id[i] = Cw.id[i]; A[i] = 0; } const heat = this.heat(d), fire = this.blaze(i, d), k = A[i]; if (heat < .1 && !fire) { if (k) this.over(i, d, k); return false; } if (Cw.fixed(i) || Cw.life[i] <= 0 || st > ST.BRACE || st === ST.BRACE || Cw.fear[i] < .39 && Cw.act[i] === C.helm && st === ST.RAIL) return false; // at the wheel, or with a hose
    if (k === INSIDE) { Cw.t[i] = 5; Cw.think[i] = 1 + R(); return true; } Cw.fear[i] = Math.max(Cw.fear[i], .5 + .4 * Cw.seed[i]); Cw.tra[i] = Math.max(Cw.tra[i], .5);
    if (d.e.len < 14) { if (st !== ST.HUDDLE || Cw.cl[i] !== C.cower) { Cw.st[i] = ST.HUDDLE; Cw.spd[i] = 0; Cw.clip(i, C.cower, .3); A[i] = DOWN; } Cw.t[i] = 2; return true; }
    const h = d.hot, o = heat >= .1 ? (Math.round(Math.atan2(h.z - Cw.z[i], h.x - Cw.x[i]) / 6.2832 * OCT) + OCT) % OCT : -1;
    if (k === GOING) { if (st === ST.RAIL && Cw.spd[i] > .1 && (Cw.t[i] -= .2) > 0) return true; if (st === ST.RAIL && Cw.act[i] === C.cower || st === ST.HUDDLE) { A[i] = DOWN; this.n.covered++; } else A[i] = 0; }
    if (A[i] === DOWN) { const bad = fire || o >= 0 && !this.shelter(d, nd, o) && R() < .2; if (!bad) { if (st !== ST.RAIL && st !== ST.HUDDLE) { A[i] = 0; } else { if (Cw.cl[i] !== C.cower && Cw.spd[i] < .1) Cw.clip(i, C.cower, .35); Cw.t[i] = 3; Cw.think[i] = .5 + .5 * R(); /* settled: seldom */ if (heat > .5 && Cw.seed[i] > .45 /* the others stay where they are */ && Cw.G.env.time - h.since > 12 + 60 * (Cw.seed[i] - .45) && R() < .18) this.inside(i, d); return true; } } }
    if (st === ST.FLEE && !fire && R() < .8 && Cw.t[i] > 0) { Cw.t[i] -= .2; Cw.steer(i, d, nd); return true; } /* some run a stretch first */
    { const t = Cw.G.env.time; if (t !== this.pt) { this.pt = t; this.left = 4; this.spent = 0; } if (this.left-- <= 0 || this.spent > .4) { Cw.think[i] = .05 + R() * .1; return true; } } // the search is the dear part: a few of them a step
    const t0 = performance.now(), a = this.place(i, d, nd, o, fire); this.spent += performance.now() - t0; if (a < 0) return false; const N = d.nav, x = nodeX(N, a), z = nodeZ(N, a), D = Math.hypot(x - Cw.x[i], z - Cw.z[i]); if (fire && Math.hypot(x - fire.x, z - fire.z) < fire.r - 6 && D < 3) return false; /* no better place near: let them run for it */
    const f = o >= 0 ? Math.atan2(h.z - z, h.x - x) : Math.atan2(fire.z - z, fire.x - x); Cw.fear[i] = Math.max(Cw.fear[i], .65); Cw.goTo(i, x, z, f + (o >= 0 && this.shelter(d, a, o) === 2 ? Math.PI : 0) + (Cw.seed[i] - .5) * .5, C.cower, 3 + D); A[i] = GOING; if (D > .5) this.n.ran++; return true;
  }
  /** In through a door: only when nobody sees this one go. They wait in a room inside. */
  inside(i, d) {
    const Cw = this.C, V = Cw.hooks?.view, N = d.nav; if (V && V.sees(Cw.wx[i], Cw.wy[i], Cw.wz[i])) return; if (!d.inn) { d.inn = []; N.regions.forEach((r, q) => { if (!r.outdoor && r.area > 25 && r.y > d.V.bp.draft * .4) d.inn.push(q); }); } if (!d.inn.length) return; const r = N.regions[d.inn[R() * d.inn.length | 0]];
    for (let t = 0; t < 12; t++) { const a = r.from + (R() * r.n | 0); if (d.occ[a] >= 0 || !Cw.solid(d, a) || N.wall[a]) continue; if (d.V.waterLevelAt && d.V.waterLevelAt(nodeX(N, a), N.y[a] + .3, nodeZ(N, a)) > N.y[a]) continue; this.move(i, d, a); Cw.st[i] = ST.HUDDLE; Cw.t[i] = 6; Cw.clip(i, R() < .5 ? C.hands : C.cower, .1); this.at[i] = INSIDE; this.n.inside++; return; }
  }
  move(i, d, a) { const Cw = this.C, s = Cw.sh[i]; Cw.leave(i); Cw.put(i, s, a, R() * 6.28); Cw.spd[i] = 0; Cw.rail[i] = -1; Cw.ox[i] = Cw.oy[i] = Cw.oz[i] = 0; }
  /** It has gone quiet: up again; those inside come out by a wall on deck, one by one, where nobody looks. */
  over(i, d, k) {
    const Cw = this.C, V = Cw.hooks?.view, N = d.nav; if (k !== INSIDE) { this.at[i] = 0; Cw.fear[i] = Math.min(Cw.fear[i], .38); Cw.tra[i] = Math.min(Cw.tra[i], .5); if (Cw.st[i] === ST.RAIL || Cw.st[i] === ST.HUDDLE) { Cw.act[i] = -1; Cw.st[i] = ST.HUDDLE; Cw.t[i] = R() * 4; } return; } Cw.t[i] = 3; if (R() > .06) return;
    for (let t = 0; t < 14; t++) { const a = R() * N.n | 0, r = N.regions[N.reg[a]]; if (!r.outdoor || r.area < 25 || !N.wall[a] || d.occ[a] >= 0 || !Cw.solid(d, a) || topAt(N, nodeX(N, a), N.y[a] + 1, nodeZ(N, a)) > N.y[a] + .3) continue; toW_(d.V.bodies[0].matrix, nodeX(N, a), N.y[a], nodeZ(N, a)); if (V && V.sees(P[0], P[1], P[2])) continue; this.move(i, d, a); this.at[i] = 0; Cw.fear[i] = .3; Cw.idle(i, 2 + R() * 4); return; }
  }
  clear() { this.at.fill(0); }
}
const toW_ = (m, x, y, z) => { P[0] = m[0] * x + m[4] * y + m[8] * z + m[12]; P[1] = m[1] * x + m[5] * y + m[9] * z + m[13]; P[2] = m[2] * x + m[6] * y + m[10] * z + m[14]; };
