// How a ship without guns fights: she rams, backs off and comes again, sheers into the other one's side, goes alongside to board, circles when she is far too small, or holds her place when she cannot move. No three import.
// steer4(c) is asked four times a second by captain.js while c.brawl is true; it sets c.want (heading), c.gas and c.act.
import { blocked } from './seaway.js';
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2)), R = Math.random;
/** What the player reads on the panel. */
export const DOING = { run: 'Ramming', push: 'Ramming', back: 'Backing off', open: 'Turning to', swipe: 'Pushing into', side: 'Alongside', circle: 'Circling', hold: 'Firing at', way: 'Heading for', board: 'Boarding' };
export const beamOf = c => c.v.bp.nz * c.v.bp.cell;
/** Clear water between two hulls, roughly: the shorter ship as a row of points against the box of the longer one. */
export function between(a, b) { const S = a.len < b.len ? a : b, O = S === a ? b : a, sm = S.b.M, om = O.b.M, ol = Math.hypot(om[0], om[2]) || 1, fx = om[0] / ol, fz = om[2] / ol, hw = beamOf(S) * .43, L = O.len * .46, W = beamOf(O) * .43; let g = 1e9; for (let i = -4; i <= 4; i++) { const u = i * .115 * S.len, x = S.b.pos[0] + sm[0] * u - O.b.pos[0], z = S.b.pos[2] + sm[2] * u - O.b.pos[2], f = Math.max(0, Math.abs(x * fx + z * fz) - L), s = Math.max(0, Math.abs(z * fx - x * fz) - W), d = Math.hypot(f, s) - hw * (1 - .75 * (Math.abs(i) / 4) ** 2); if (d < g) g = d; } return g; }
/** Can she move by her own power? */
export function fixed(c) { const v = c.v, bp = v.bp; if (!(bp.maxSpeed > 0) || !bp.props?.length) return 'has no engine'; if (v.moorings?.some(m => m.alive)) return 'is moored'; if (v.broken) return 'is broken'; if (c.t > 3 && v.power < .05) return 'has lost her engine'; if (c.aground > 9) return 'is aground'; return ''; }
const act = (c, a) => { if (c.act !== a) { c.act = a; c.actT = c.t; c.tell(a); } }, since = c => c.t - (c.actT ?? c.t);
/** Hull against hull just now? (kept by sim/contact.js for every pair of ships that crush each other) */
export function touching(c, T) { const W = c.H.G.world, a = c.v.id, b = T.v.id, r = W.rams?.get(Math.min(a, b) * 4096 + Math.max(a, b)); return !!r && W.time - r.t < .4; }
export function steer4(c) {
  const T = c.target, A = c.b, B = T.b, x = B.pos[0] - A.pos[0], z = B.pos[2] - A.pos[2], D = Math.hypot(x, z) || 1, to = Math.atan2(z, x), h = c.heading(), g = c.hullGap = between(c, T), sp = Math.hypot(A.vel[0], A.vel[2]), top = c.v.bp.maxSpeed || 1, why = fixed(c), hit = touching(c, T); c.ram = T; c.stuckWhy = why;
  if (c.off !== T) { c.off = T; c.strikes = 0; c.act = null; c.lastHit = -99; } if (hit) { if (c.t - c.lastHit > 5) { c.rams = (c.rams || 0) + 1; c.strikes++; } c.lastHit = c.t; }
  if (why) { // she fights from where she is. When neither of the two can come to the other, the one on anchors slips them
    c.want = null; c.gas = 0; act(c, 'hold'); const both = g > 60 && fixed(T); c.farT = both ? (c.farT || 0) + .25 : 0; if (c.farT > 5) { if (why === 'is moored' && (fixed(T) !== 'is moored' || c.v.id < T.v.id)) { for (const m of c.v.moorings) m.alive = false; c.farT = 0; c.H.line(c, 'slips her moorings to get at ' + c.H.name(T.v), true); c.H.on('slip', c); } else if (g > 250 && fixed(T) !== 'is moored') c.why('cannot reach ' + c.H.name(T.v) + ': too far away, and neither can move'); } return; }
  const ratio = A.mass / Math.max(1, B.mass), small = ratio < .03, L = Math.max(c.len, 14), off = wrap(to - h);
  // pressed in: a few seconds of full ahead, then astern until she is clear
  if (hit && c.act !== 'back' && c.act !== 'push') act(c, 'push');
  if (c.act === 'push') { c.want = h; c.gas = 1; if (since(c) > 4 + Math.min(4, L / 60)) act(c, 'back'); return; }
  if (c.act === 'back') { c.want = h; const clear = clamp(L * .22, 8, 60); if (g > clear && since(c) > 4 || since(c) > Math.min(45, 5 + L * .35)) act(c, Math.abs(off) < 1.3 ? 'run' : 'open'); else { c.gas = -1; return; } }
  if (c.act === 'open') { const room = clamp(L * .3, 14, 95); if (g > room || since(c) > 34 + L * .1) act(c, 'run'); else { c.ram = g < 25 ? T : null; const side = c.hand ||= R() < .5 ? -1 : 1; const away = Math.abs(off) > 1.75 ? h : to + Math.PI + side * .7; c.want = c.course(Math.abs(off) < .6 ? to + side * 1.4 : away); c.gas = 1; return; } }
  // far too light to hurt her by ramming: round and round within reach of bottles and rifles, now and then a dash along her side
  if (small && !c.style.board) { const w = 16 + beamOf(T) * .5 + L * .5 + T.len * .16, near = D < T.len * .5 + 120; act(c, 'circle'); const om = B.M, ol = Math.hypot(om[0], om[2]) || 1, f = -(x * om[0] + z * om[2]) / ol, s = -(z * om[0] - x * om[2]) / ol, dir = c.orbit; c.ram = null; if (!near) { c.want = c.course(to); c.gas = 1; return; } /* an oval round the hull; every now and then she cuts in close, to throw something */ if (c.t > (c.dashT || 0)) c.dashT = c.t + 22 + R() * 10; const dash = c.dashT - c.t < 12, ex = T.len * .5 + (dash ? 12 : 22), ez = beamOf(T) * .5 + (dash ? 8 : 17), q = Math.atan2(s / ez, f / ex) + dir * .55, tx = Math.cos(q) * ex, tz = Math.sin(q) * ez, wx = B.pos[0] + (tx * om[0] - tz * om[2]) / ol + B.vel[0] * 1.5, wz = B.pos[2] + (tx * om[2] + tz * om[0]) / ol + B.vel[2] * 1.5; c.want = c.course(Math.atan2(wz - A.pos[2], wx - A.pos[0])); c.gas = top > 15 ? .6 : 1; void w; return; }
  if (!c.act || c.act === 'hold' || c.act === 'circle' || c.act === 'way') act(c, 'run');
  // the run: where she will be amidships when we arrive
  const v = Math.max(sp, top * .55), t = clamp(D / v, 0, 60), m = B.M, ml = Math.hypot(m[0], m[2]) || 1, lead = .75, px = B.pos[0] + B.vel[0] * t * lead, pz = B.pos[2] + B.vel[2] * t * lead, aim = Math.atan2(pz - A.pos[2], px - A.pos[0]), e = wrap(aim - h), turn = L * .95; const go = A.vel[0] * Math.cos(h) + A.vel[2] * Math.sin(h); c.gas = Math.abs(e) > 1.2 && go > 1.5 && top < 15 ? -1 : Math.abs(e) > .5 && D < turn * 2.6 ? .25 : 1; /* turn first, then charge */
  const along = (x * Math.cos(h) + z * Math.sin(h)), across = Math.abs(-x * Math.sin(h) + z * Math.cos(h)), par = Math.abs(Math.cos(h) * m[0] / ml + Math.sin(h) * m[2] / ml); 
  if (Math.abs(e) > .75 && g < Math.max(9, L * .1)) { // too near to bring the bow round
    if (par > .72 && g < Math.max(14, beamOf(c) * 1.1) && Math.abs(along) < (c.len + T.len) * .42 && since(c) < 26) { act(c, 'swipe'); c.want = h + Math.sign(off) * .5; return; } c.hand = off > 0 ? -1 : 1; act(c, 'open'); c.want = c.course(to + Math.PI); return; }
  if (c.act === 'swipe') act(c, Math.abs(e) > .75 ? 'open' : 'run'); void across; c.want = g < 45 ? aim : c.course(aim); if (top > 15 && g < 3) c.gas = 1;
}
/** Land between the two, a bed too high, or two ships that cannot come together: finds a way or says why not. Asked every two seconds. True = it steers. */
export function find(c) {
  const T = c.target, G = c.H.G, a = c.b.pos, b = T.b.pos, X = G.terrain; if (!X || c.deep) return false; const need = -(c.v.bp.draft + 1), reach = T.len * .35 + 20;
  if (c.t > (c.wayT || 0)) { c.wayT = c.t + 2; const at = blocked(X, a[0], a[2], b[0], b[2], need, reach); if (at < 0) { c.way = null; c.noWay = false; } else if (c.t > (c.routeT || 0)) { c.routeT = c.t + 9; const L = c.H.route(X, a[0], a[2], b[0], b[2], need); c.noWay = !L || L.left > reach + 60; c.way = L; if (c.noWay) c.why('cannot reach ' + c.H.name(T.v) + ': the water is too shallow'); } }
  const L = c.way; if (!L || L.length < 2) return false; let i = L.i || 1; while (i < L.length - 1 && Math.hypot(L[i][0] - a[0], L[i][1] - a[2]) < Math.max(40, c.len * .5)) i++; L.i = i; const p = L[i], d = Math.hypot(p[0] - a[0], p[1] - a[2]); if (i === L.length - 1 && d < Math.max(45, c.len * .5)) { if (c.noWay) { c.want = null; c.gas = 0; if (c.brawl) act(c, 'hold'); return true; } return false; }
  if (c.brawl) act(c, 'way'); c.want = c.course(Math.atan2(p[1] - a[2], p[0] - a[0])); c.gas = 1; return true;
}
