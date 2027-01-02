// CV Meridian: 332 m fleet carrier with an angled deck. Own generic design, no real navy, name or marking.
// One analytic hull (V.w) drives the voxels and the mesh; the deck plan at the bottom of the shape section drives rooms and interiors.
import { STYLE, fit } from './furnish.js';
import { SHAPES, displacementForm } from './hull.js';
import { planShip, MAT } from './bpkit.js';
import { M, K, hex, clamp, lerp, hash1, smooth, NAVY, NAVYD, DKGREY, WHITE, YEL, RED, SOLID, stations, skin, endCap, flat, bquad, rect, inset, loft, wallOf, windows, door, louvre, plate, deckLine, digits, planInterior, cabins, engine, crates, surf, netting, canister, dome, lattice, rhib, whips, searchRadar, ciws, fighter, helicopter, radarPlane, tractor, reseed } from './shipkit.js';
const C = K.C, FD = 31.25, HG = 20, GA = 27.5;

/* ---------- shape ---------- */
const V = { L: 332, B: 41, D: FD, draft: 11.4 };
const pl = (P, x) => { if (x <= P[0][0]) return P[0][1]; for (let i = 1; i < P.length; i++) if (x <= P[i][0]) return lerp(P[i - 1][1], P[i][1], (x - P[i - 1][0]) / (P[i][0] - P[i - 1][0])); return P[P.length - 1][1]; };
const ES = [[-166, 21], [-162, 23], [-150, 26], [-112, 33], [-100, 34.5], [58, 34.5], [92, 34.5], [100, 27], [118, 21.5], [150, 18.5], [160, 17], [164, 15], [166, 12.5]], EP = [[-166, 21], [-162, 23], [-150, 25.5], [-128, 31], [-122, 38], [-114, 41.5], [34, 42.5], [40, 41], [58, 26], [72, 22], [110, 19.5], [150, 18.5], [160, 17], [164, 15], [166, 12.5]];
V.edge = (x, s) => pl(s > 0 ? ES : EP, x);
V.lifts = [{ x: [64, 88], s: 1 }, { x: [26, 50], s: 1 }, { x: [-98, -74], s: 1 }, { x: [-122, -98], s: -1 }];
const LZ = 21.2; // inner edge of the lift platforms
const lift = (x, s) => V.lifts.find(l => l.s === s && x > l.x[0] && x < l.x[1]);
V.bowX = y => y < 11 ? 150 + 5 * smooth(1, 11, y) + (y < 7 ? 3.5 * Math.sqrt(Math.max(0, 1 - ((y - 3.5) / 3.6) ** 2)) : 0) : y < 21 ? 155 + 4.5 * Math.pow((y - 11) / 10, 1.3) : y < GA ? 159.5 + 6.5 * (y - 21) / 6.5 : 166;
V.sternX = y => y < 10 ? -138 - 18 * smooth(2.5, 10, y) : y < 21 ? -156 - 2 * smooth(10, 14, y) : y < GA ? -158 - 8 * (y - 21) / 6.5 : -166;
const base = displacementForm({ beam: V.B, bilge: 3.6, bow: V.bowX, stern: V.sternX, pEntry: 2.1, pRun: 2.3, entry: y => lerp(120, 84, smooth(4, 21, y)), run: y => lerp(108, 60, smooth(3, 14, y)), qEntry: y => lerp(1.3, .74, smooth(2, 21, y)), qRun: y => lerp(1.7, .6, smooth(2, 12, y)), transom: y => .74 * smooth(7, 13, y), skeg: .3 });
V.hb = (x, y) => y < 21 ? base(x, y) : Math.max(V.w(x, y, 1), V.w(x, y, -1));
V.w = (x, y, s) => { if (y < 21) return base(x, y); if (x >= V.bowX(y) || x <= V.sternX(y)) return 0; const h = base(clamp(x, -157.9, 159.4), 20.9), E = V.edge(x, s); if (y >= 30 && lift(x, s)) return E; const e = lift(x, s) ? Math.min(E, h + .6) : E, t = clamp((y - 21) / 6.5, 0, 1); return lerp(x > 159.4 || x < -157.9 ? 0 : h, e, Math.pow(t, x > 120 ? 1 : 1.5)); };
V.region = (x, y, z) => y >= 0 && y < FD && Math.abs(z) < V.w(x, y, z > 0 ? 1 : -1) ? 1 : 0;
SHAPES.carrier = V;

/* ---------- landing area geometry ---------- */
const ang = Math.atan(.149), ca = Math.cos(ang), sa = Math.sin(ang), A0 = [-166, -1]; // landing centreline from the stern, turned to port
const lz = (d, off) => [A0[0] + d * ca + off * sa, A0[1] - d * sa + off * ca];
const SHAFT = [-13.5, 13.5, -7, 7], SPON = [[120, -22, 25], [-150, 25, 25], [-150, -25, 25], [96, 28.5, 25], [-126, 32, 25]], CATS = [[68, 7.2, 162, 5.4], [68, -7.6, 162, -5.4], [...lz(118, -5), ...lz(206, -6.5)], [...lz(104, 5.5), ...lz(200, 3)]];

/** Gun mounts in one list: `k` kind, `p` foot in the ship's own metres, `yaw` at rest. With bp.liveMounts the hull's mesh leaves them out and combat/mounts.js draws them, trained and elevated. */
export const mounts = () => SPON.filter(([x]) => Math.abs(x) > 130 || x === 96).map(([x, z, y]) => { const s = Math.sign(z); return { k: 'ciws', p: [x - 1.5, y, s * (V.edge(x, s) + 2.2 - 2.4)], yaw: s > 0 ? -1.2 : 1.2 }; });

/* ---------- parked aircraft: type, x, z, yaw, options, base y ---------- */
const AIR = [];
for (let i = 0; i < 7; i++) AIR.push(['f', 150 - i * 9.6, 11.5 + i * .9, 1.15, {}]);
for (let i = 0; i < 5; i++) AIR.push(['f', -108 - i * 9.4, 21 - i * 1.3, 2.0, {}]);
AIR.push(['f', 70, -7.6, -.023, { open: 1, arm: 1 }], ['f', -34 - 14.3 * Math.cos(ang), -26.3 + 14.3 * Math.sin(ang), ang, { open: 1, arm: 1 }] /* both on the shoe of their catapult, its path free */, ['f', 76, 27.5, 1.35, {}], ['f', 14, 27.2, 1.25, {}], ['f', 4.6, 27.4, 1.25, {}], ['p', -5.6, 25.6, 1.45], ['h', -138, -17.5, 2.6], ['h', -152, -16.8, 2.6], ['h', 54, 25.4, 1.9], ['f', 38, 27.6, 1.45, {}]);
const HANGAR = [['f', 76, 4, .2, {}, HG], ['f', 62, -9, .1, {}, HG], ['f', 40, 6, .3, {}, HG], ['f', 24, -8, -.2, {}, HG], ['h', 2, 5, .1, {}, HG], ['f', -14, -8, .1, {}, HG], ['f', -34, 7, .2, {}, HG], ['f', -60, -7, 0, {}, HG], ['f', -84, 5, .3, {}, HG], ['f', -108, -6, .1, {}, HG]];

const TUGS = [[-24, 21.8, 0], [-68, 22, .4], [-70, 25, 0], [66, 15, 1], [-100, 12.5, 2], [60, 9.5, .3], [58, 17, 2.2], [-27, 29.5, 1.6]];
/** Everything with wheels on deck and in the hangar is an ordinary vehicle (vehicles/deck.js): kind, x, y, z, yaw, options. */
const PARK = [...AIR, ...HANGAR].map(([t, x, z, yaw, o, y = FD]) => [{ f: 'jet', h: 'gannet', p: 'petrel' }[t], x, y, z, yaw, { open: !!o?.open }]).concat(TUGS.map(([x, z, a]) => ['tug', x, FD, z, a]));

/* ---------- deck plan ---------- */
const bulk = [140, 122, 100, 78, 56, 34, 12, -10, -32, -54, -76, -98, -122, -142], bay = c => c < 7 ? 1 : c < 10 ? 2 : 3, mach = c => c === 5 || c === 6 || c === 9 || c === 10;
const ISL = [{ name: 'Island', x: [-62.5, -30], z: [22.5, 32.5], Y: [FD, 35, 38.75, 42.5], cut: [-46] }, { name: 'Flag bridge', names: ['Flag bridge', 'Navigation bridge', 'Flight control'], x: [-57.5, -32.5], z: [22.5, 31.25], Y: [42.5, 46.25, 50] }, { name: 'Radar house', x: [-52.5, -42.5], z: [25, 30], Y: [50, 53.75] }];
V.plan = planShip({
  name: 'CV Meridian', kind: 'carrier', cell: 1.25, dims: [268, 60, 64], origin: [-167.5, 0, -43.75], draft: V.draft, comY: 14.2, strength: 4.6e8, maxSpeed: 16.4, w: V.w,
  Y: [2.5, 6.25, 10, 15, HG, GA, FD], lname: ['Inner bottom', 'Platform', 'Third deck', 'Second deck', 'Hangar deck', 'Gallery deck'], bulk, wt: 3,
  comp: ['Forepeak', 'Chain locker', 'Forward stores', 'Forward magazine', 'Air stores', 'Forward reactor', 'Forward engine room', 'Workshops', 'Hospital', 'Aft reactor', 'Aft engine room', 'Aft magazine', 'Jet fuel', 'Steering stores', 'Steering gear'],
  parts: (c, l) => l < 3 ? (c < 2 || c > 13 ? [0] : [-14, 14]) : l === 3 ? [0] : l === 4 ? (c < 3 || c > 12 ? [0] : []) : [0],
  key: (c, l, p) => l === 4 && c >= 3 && c <= 12 ? 'H' + bay(c) : mach(c) && l < 3 && p === 1 ? 'M' + c : undefined,
  meta: k => k[0] === 'H' ? { name: 'Hangar bay ' + k[1], permeability: .93, deck: 'Hangar deck', comp: -1 } : k[0] === 'M' ? { name: ['Forward reactor', 'Forward engine room', '', '', 'Aft reactor', 'Aft engine room'][+k.slice(1) - 5], permeability: .8, deck: 'Inner bottom', comp: +k.slice(1) } : null,
  blocks: ISL,
  machines: [[16, 30, 3, 9, -6, 6], [-6, 8, 3, 8, -10, -3], [-6, 8, 3, 8, 3, 10], [-72, -58, 3, 9, -6, 6], [-94, -80, 3, 8, -10, -3], [-94, -80, 3, 8, 3, 10]],
  vents: [['H1', -1, 90, HG + .4, 76, 21], ['H1', -1, 90, HG + .4, 38, 21], ['H3', -1, 90, HG + .4, -86, 21], ['H3', -1, 90, HG + .4, -110, -21], ['H1', 'H2', 60, HG + .1, 12, 0], ['H2', 'H3', 60, HG + .1, -54, 0]],
  extra(put) {
    for (let y = 53; y < 73; y++) for (const dx of y < 62 ? [-.6, .6] : [0]) put(-47.5 + dx, y, 27.5, MAT.SUPER);
    for (const [x, z, y] of SPON) for (let a = -1; a <= 1; a++) for (let b = 0; b < 3; b++) for (let c = 0; c < 2; c++) put(x + a * 1.25, y + .6 + c, Math.sign(z) * (Math.abs(z) - b * 1.25), MAT.SUPER);
    for (const s of SHAFT) for (let x = -138; x < -108; x += 1) put(x, 3.4, s, MAT.MACHINE);
    for (const z of [-9, 9]) for (let x = -150; x < -145; x++) for (let y = 2; y < 10; y++) put(x, y, z, MAT.KEEL);
  },
  props: [[-141, -13.5], [-141, 13.5], [-134, -7], [-134, 7]].map(([x, z]) => ({ pos: [x, 3.4, z], radius: 3.2, maxThrust: 3.8e6 })), rudder: { pos: [-148, 5.5, 0] }, funnels: [],
  lights: [[-47, 71, 27.5, 1, .95, .85], [-34, 48, 32.5, .05, 1, .25], [30, 30, -42, 1, .08, .04], [-164, 29, 0, 1, .9, .75], [-40, 44, 22, 1, .8, .5], [-100, 30, 33, 1, .8, .5]].map(l => ({ pos: l.slice(0, 3), color: l.slice(3) })),
  more(bp, room) {
    Object.assign(bp, { liveMounts: true, mounts: mounts(), crew: { count: 900, kinds: { crew: .3, deck: .5, worker: .2 } }, flare: null, park: PARK.map(a => a.slice()), lifts: V.lifts.map((l, i) => ({ x: l.x.slice(), s: l.s, z: [LZ, V.edge((l.x[0] + l.x[1]) / 2, l.s)], top: FD, low: HG, part: 8 + i })),
      tanks: [-1, 1].map(s => ({ name: 'Jet fuel ' + (s < 0 ? 'port' : 'starboard'), what: 'petrol', pos: [-110, 6, s * 16], size: [22, 8, 5], room: room(`12.1.${s < 0 ? 0 : 2}`) })),
      explosive: [{ pos: [67, 7, 0], radius: 34, name: 'Forward magazine' }, { pos: [-87, 7, 0], radius: 34, name: 'Aft magazine' }, { pos: [-110, 6, 0], radius: 26, name: 'Jet fuel' }], flightDeck: { y: FD, runway: { from: lz(6, 0), to: lz(206, 0), width: 23 }, catapults: CATS.map(c => c.slice()) } });
  },
});
export const carrier = () => V.plan.blueprint();

/* ------------------------------------------------------------------------------------------------ mesh */
export function build(m, bp) {
  reseed(900); const w = V.w, xr = y => [V.sternX(y) + .001, V.bowX(y) - .001], HC = NAVY; m.layer = 0; m.set(M.HULL, HC); m.auxFn = (x, y, z) => z > 0 ? 160 : 159;
  const cuts = []; for (const l of V.lifts) { for (const x of l.x) cuts.push(x - .04, x + .04); cuts.push(l.x[0] + 1.6, l.x[1] - 1.6); }
  const st = stations([-150, 148], 3, 14, cuts), openS = (x0, x1, y0, y1, s) => V.lifts.some(l => l.s === s && x0 > l.x[0] + 1.5 && x1 < l.x[1] - 1.5 && y0 > 20.2 && y1 < 26.7 || l.s === s && y0 > 29.9 && x0 > l.x[0] - .05 && x1 < l.x[1] + .05); // the platforms move: they are drawn on their own
  skin(m, { rows: [0, .3, .9, 1.8, 3, 4.5, 6, 7.5, 9, 10.2, 11.25, 12.5, 14, 16, 18, 19.4, 20.3, 21, 22.3, 23.6, 24.8, 26.5, 27.5, 28.6, 29.96, 30.04, FD], w, xr, st, skip: openS });
  flat(m, -138, 149.9, 0, x => base(x, .001), x => base(x, .001), { under: true, nz: 8, sx: 4 });
  endCap(m, V.bowX, [21, 22.3, 23.6, 25, 26.4, 27.5, 29.5, FD], (x, y, s) => w(x - .02, y, s), 1, 10); endCap(m, V.sternX, [6, 7.5, 9, 10.2, 11.25, 12.5, 14, 16, 18, 19.4, 20.3, 21, 22.3, 23.6, 24.8, 26.5, 27.5, 28.6, 29.96, 30.04, FD], (x, y, s) => w(x + .002, y, s), -1, 14);
  // stern: boat bay and work openings in the transom
  for (const [z, y, hw, hh] of [[-9, 17.6, 3.2, 1.7], [9, 17.6, 3.2, 1.7], [0, 24, 5, 1.1]]) { const f = y > 21 ? 8 / 6.5 * hh : 0, x = V.sternX(y) - .06; m.set(M.PAINT, [.03, .033, .036], { ao: .7 }); m.quad([x + f, y - hh, z - hw], [x + f, y - hh, z + hw], [x - f, y + hh, z + hw], [x - f, y + hh, z - hw]); K.rail(m, [[x + f - .1, y - hh, z - hw], [x + f - .1, y - hh, z + hw]], { h: 1.1, c: NAVY }); }
  { const yy = 13.4, x = V.sternX(yy + 1.6) - .12; m.set(M.TEXT, WHITE); m.quad([x, yy, -5], [x, yy, 5], [x, yy + 1.6, 5], [x, yy + 1.6, -5], [0, .303, 1, .303, 1, .5, 0, .5]); }

  /* ---------- hangar seen through the lift openings ---------- */
  const hw = x => Math.min(base(x, 20.9), 20) - .5; m.set(M.DECK, [.16, .17, .17], { ao: .62 }); flat(m, -121.8, 99.8, HG + .03, hw, hw, { nz: 10, sx: 4 }); m.set(M.PAINT, [.62, .63, .6], { ao: .62 }); flat(m, -121.8, 99.8, GA - .6, hw, hw, { nz: 6, sx: 6, under: true });
  for (const s of [1, -1]) { m.set(M.WHITE, [.6, .61, .58], { ao: .62 }); const N = 111; surf(m, N, 3, (i, j) => { const x = lerp(-121.8, 99.8, i / N); return [x, lerp(HG, GA - .6, j / 3), s * hw(x)]; }, (x, y) => [x, y], { flip: s > 0, skip: i => { const x = lerp(-121.8, 99.8, (i + .5) / N), l = lift(x, s); return l && x > l.x[0] + 1.5 && x < l.x[1] - 1.5; } }); }
  m.set(M.PAINT, [.5, .51, .49], { ao: .62 }); for (let x = -118; x < 98; x += 6) m.box(x, GA - 1, 0, .4, .8, hw(x) * 2, 6, 't'); m.set(M.LAMP, [1, .9, .72], { seed: 2, aux: 200 }); for (const z of [-12, -4, 4, 12]) for (let x = -112; x < 98; x += 12) m.box(x, GA - 1.5, z, 2.2, .12, .35);
  for (const x of [99.9, -121.9]) { m.set(M.WHITE, [.6, .61, .58], { ao: .62 }); const h = x > 0 ? hw(x) : -hw(x); m.sheet([x, HG, -h], [0, 0, h * 2], [0, GA - HG - .6, 0], 3, 2.5); }
  V.lifts.forEach((l, n) => { const [a, b] = l.x, s = l.s, z0 = base((a + b) / 2, 20.9) + .55, z1 = V.edge((a + b) / 2, s); // platform, guides, cables, door leaves
    m.set(M.PAINT, NAVYD); for (const x of [a + 1.6, b - 1.6]) m.box(x, 23.4, s * (z0 - .1), .6, 6.6, .7, 3); m.box((a + b) / 2, 26.8, s * (z0 - .1), b - a - 2.8, .6, .7, 4); m.move = 8 + n; for (let x = a + 3; x < b - 2; x += 3.6) m.box(x, 29.3, s * (z0 + (z1 - z0) / 2), .35, 1.4, z1 - z0 - .3, 5); m.box((a + b) / 2, 29.2, s * (z1 - .4), b - a - .6, 1.7, .4, 4); m.set(M.HULL, NAVYD); m.box((a + b) / 2, FD - .6, s * (LZ + (z1 - LZ) / 2), b - a - .12, 1.1, z1 - LZ - .1, 4); m.move = 0; m.box((a + b) / 2, FD - .64, s * (LZ - .08), b - a, 1.2, .1, 4);
    m.set(M.WHITE, [.45, .47, .47], { ao: .7 }); m.box(a + 4.4, 23.2, s * (z0 - 1.1), 5, 6, .25, 2.5); m.set(M.WIRE, C.dark); for (const x of [a + 1, b - 1]) for (const d of [0, .3]) m.wire([[x + d, 29.6, s * (z0 + .5)], [x + d, 21, s * (z0 + .3)]], .05, 3); });

  /* ---------- flight deck ---------- */
  m.set(M.DECK, [.105, .11, .115]); { const X = [-166, ...V.lifts.flatMap(l => l.x), 166].sort((a, b) => a - b).filter((x, i, A) => !i || x > A[i - 1]); for (let i = 0; i + 1 < X.length; i++) { const c = (X[i] + X[i + 1]) / 2, side = s => lift(c, s) ? () => LZ : x => V.edge(x, s); flat(m, X[i], X[i + 1], FD, side(-1), side(1), { nz: 26, sx: 2.8 }); } V.lifts.forEach((l, n) => { m.move = 8 + n; const E = x => V.edge(x, l.s); flat(m, l.x[0] + .05, l.x[1] - .05, FD, l.s > 0 ? () => -LZ - .05 : E, l.s > 0 ? E : () => -LZ - .05, { nz: 8, sx: 2.8 }); m.move = 0; }); }
  const y = FD, WH = [.72, .72, .69], YE = hex(0xd8a828), ln = (p, q, wd, c, dash) => deckLine(m, y, ...p, ...q, wd, c, dash);
  ln(lz(4, 0), lz(206, 0), .9, WH, 7.5); for (const s of [-1, 1]) ln(lz(4, s * 11.5), lz(s < 0 ? 206 : 210, s * 11.5), .9, WH); ln(lz(4, -11.5), lz(4, 11.5), .9, WH); for (let k = 0; k < 9; k++) ln(lz(6, -10 + k * 2.5), lz(14, -10 + k * 2.5), .8, WH);
  for (let d = 0; d < 210; d += 4) ln(lz(d, 13.4), lz(d + 2, 13.4), .55, RED); // foul line
  CATS.forEach(([x0, z0, x1, z1], n) => { const L = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / L, dz = (z1 - z0) / L; deckLine(m, y + .005, x0, z0, x1, z1, .55, [.012, .013, .014]); for (const s of [-1.1, 1.1]) ln([x0 - dz * s, z0 + dx * s], [x1 - dz * s, z1 + dx * s], .16, YE); for (let t = 0; t < 3; t++) ln([x0 + dx * (6 + t * 12) - dz * 4, z0 + dz * (6 + t * 12) + dx * 4], [x0 + dx * (6 + t * 12) + dz * 4, z0 + dz * (6 + t * 12) - dx * 4], .2, WH);
    // jet blast deflector, raised behind the armed launchers
    const up = n === 1 || n === 3, bx = x0 - dx * 6, bz = z0 - dz * 6, a = up ? .85 : .02, P = (u, v, o = 0) => [bx - dz * u - dx * (Math.cos(a) * v), y + .06 + Math.sin(a) * v + o, bz + dx * u - dz * (Math.cos(a) * v)]; m.set(M.MACH, [.13, .135, .14], { aux: 2 }); for (const q of [-3.4, 0, 3.4]) { bquad(m, P(q + 1.6, 0), P(q + 1.6, 4.2), P(q - 1.6, 4.2), P(q - 1.6, 0), 1.5); if (up) bquad(m, P(q - 1.6, 0, -.1), P(q - 1.6, 4.2, -.1), P(q + 1.6, 4.2, -.1), P(q + 1.6, 0, -.1), 1.5); } if (up) { m.set(M.PAINT, C.steel); for (const q of [-4, -1.5, 1.5, 4]) { const p = P(q, 3); m.cyl(p, [p[0] + dx * 1.8, y, p[2] + dz * 1.8], .1, .1, 6); } } });
  for (const d of [38, 51, 64, 77]) { const a = lz(d, -17.5), b = lz(d, 17.5); m.set(M.WIRE, C.steel); m.wire([[a[0], y + .02, a[1]], [lerp(a[0], b[0], .5), y + .14, lerp(a[1], b[1], .5)], [b[0], y + .02, b[1]]], .035, 4); for (const p of [a, b]) { m.set(M.PAINT, YE); m.box(p[0], y + .1, p[1], 1, .2, .7); } }
  V.lifts.forEach((l, n) => { m.move = 8 + n; const [a, b] = l.x, z1 = V.edge((a + b) / 2, l.s) * l.s, z0 = l.s * (LZ + .25); for (const x of [a + .3, b - .3]) ln([x, z0], [x, z1 - l.s * .4], .35, YE); ln([a, z0], [b, z0], .35, YE, 1); m.move = 0; });
  digits(m, '27', (s, t) => [138 + t, y + .03, -6 + s], 13, 1.5, WH); for (const [x, z] of [[-140, 17], [20, 14], [-6, 13], [96, 0]]) { const n = 20; for (let i = 0; i < n; i++) { const a = i / n * 6.283, b = (i + .55) / n * 6.283; ln([x + Math.cos(a) * 4, z + Math.sin(a) * 4], [x + Math.cos(b) * 4, z + Math.sin(b) * 4], .25, WH); } }
  // deck edge: coaming, catwalks with rails, safety nets, liferafts
  for (const s of [1, -1]) { const E = x => V.edge(x, s), pts = (a, b, off, dy) => { const n = Math.max(1, Math.round(Math.abs(b - a) / 5)); return Array.from({ length: n + 1 }, (_, i) => { const x = lerp(a, b, i / n); return [x, FD + dy, s * (E(x) + off)]; }); };
    const runs = s > 0 ? [[-162, -99], [-73, 25], [51, 63], [89, 160]] : [[-162, -123], [-97, 33], [58, 160]]; for (const [a, b] of runs) { m.set(M.PAINT, NAVYD); m.sweep(pts(a, b, .05, .02), .14, 5); if (b - a > 30) { const p = pts(a, b, 1.3, -1.7), q = pts(a, b, 0, -1.7); m.set(M.DECK, NAVYD); for (let i = 0; i + 1 < p.length; i++) s > 0 ? bquad(m, p[i], p[i + 1], q[i + 1], q[i], 5) : bquad(m, q[i], q[i + 1], p[i + 1], p[i], 5); K.rail(m, p, { h: 1.05, c: NAVY, bars: 2, sp: 2.5 }); } netting(m, pts(a, b, .1, -.12), [0, .1, s * 1.7]); }
    for (let x = -148; x < 148; x += 3.1) { if (lift(x, s) || lift(x + 3, s) || lift(x - 3, s) || hash1(x * 3 + s) < .45) continue; canister(m, x, FD - 3.7, s * (E(x) + .35), 0, [.72, .73, .72]); } }
  netting(m, [[166, FD - .1, -12], [166, FD - .1, 12]], [1.6, .05, 0]); netting(m, [[-166, FD - .1, -20], [-166, FD - .1, 20]], [-1.6, .05, 0]);
  // optical landing aid on the port edge
  { const [x] = lz(66, -33), zz = -V.edge(x, -1) - .8; m.set(M.PAINT, NAVYD); m.box(x, FD - .6, zz, 3, .3, 2, 9); m.box(x, FD + 1, zz, .4, 3, .5); m.box(x, FD + 1.2, zz, .3, .35, 5); m.set(M.LAMP, [.1, 1, .3], { seed: 2, aux: 255 }); for (let i = -5; i <= 5; i++) if (Math.abs(i) > 1) m.box(x - .2, FD + 1.2, zz + i * .42, .1, .22, .22); m.set(M.LAMP, [1, .5, .1], { seed: 2, aux: 255 }); m.box(x - .24, FD + 1.7, zz, .1, .4, .3); }

  /* ---------- island ---------- */
  const isl = NAVY, A = rect(-62.5, -30, 22.5, 32.5), A1 = inset(A, 1, 1.6, .35), B = rect(-57.5, -32.5, 22.3, 31.6), Bb = inset(A1, 4, .4, .1), B1 = inset(B, .5, .3, .2); m.set(M.WHITE, isl); loft(m, A, FD, A1, 42.5, { capMat: [M.DECK, DKGREY] }); m.set(M.WHITE, isl); loft(m, Bb, 42.5, B, 46.25, { cap: false }); loft(m, B, 46.25, B1, 50, { capMat: [M.DECK, DKGREY] });
  const D = rect(-52.5, -42.5, 25, 30), D1 = inset(D, 1.2, 1.2, .6); m.set(M.WHITE, isl); loft(m, D, 50, D1, 55, { capMat: [M.DECK, DKGREY] });
  const wB = i => wallOf(B, 46.25, B1, 50, i), wb = i => wallOf(Bb, 42.5, B, 46.25, i), wA = i => wallOf(A, FD, A1, 42.5, i), big = { fill: .9, hh: .78, aux: 14, dim: 60, c: NAVYD };
  for (const i of [0, 1, 2]) { windows(m, bp, wB(i), 48.3, { ...big, a: i === 0 ? .35 : .02, b: i === 2 ? .7 : .98, pitch: 1.35 }); windows(m, bp, wb(i), 44.7, { ...big, a: i === 0 ? .55 : .04, b: i === 2 ? .45 : .96, pitch: 1.5, hh: .6 }); } windows(m, bp, wB(3), 48.3, { ...big, a: .1, b: .9, pitch: 1.5 });
  for (const i of [0, 2]) for (const yy of [33.4, 37.1, 40.8]) { windows(m, bp, wA(i), yy, { port: 1, hw: .24, hh: .24, pitch: 3.4, skip: .45, c: isl }); if (yy < 34) for (const t of [.12, .5, .86]) door(m, wA(i).at(t, FD + .05), { c: NAVYD }); } louvre(m, wA(3).at(.5, 39), 3, 1.4, NAVYD); louvre(m, wA(0).at(.1, 40.4), 1.8, 1.2, NAVYD); louvre(m, wA(2).at(.9, 40.4), 1.8, 1.2, NAVYD);
  for (const i of [0, 2]) { const W = wA(i); digits(m, '27', (s, t) => { const q = W.at(.5 + (s - 3) / W.len, 37.4 + t); return q.c.map((v, k) => v + q.n[k] * .05); }, 4, .62, WH); }
  for (const [yy, P] of [[42.55, inset(A1, .1, .1, .1)], [50.05, inset(B1, .1, .1, .1)]]) K.rail(m, [...P, P[0]].map(p => [p[0], yy, p[1]]), { h: 1.05, c: NAVY, bars: 3, sp: 1.8 }); m.set(M.DECK, DKGREY); m.box(-45, 46.2, 21.7, 22, .12, 1.6, 3); K.rail(m, [[-56, 46.25, 20.95], [-34, 46.25, 20.95]], { h: 1.05, c: NAVY }); for (let x = -55; x < -34; x += 3) { m.set(M.PAINT, NAVYD); m.cyl([x, 46.1, 21], [x, 44.6, 22.4], .06, .06, 4); }
  K.stairs(m, -61, FD, -57.4, 35, 21.8, .9, NAVY); K.ladder(m, -29.2, FD, 42, 27, 0, NAVY); for (const f of [[wA(1), .3], [wA(1), .7], [wA(3), .2], [wA(3), .8]]) plate(m, f[0].at(f[1], 36.6), 1.5, 1.5, [.19, .205, .215], .15);
  for (const i of [0, 2, 3]) plate(m, wallOf(D, 50, D1, 55, i).at(.5, 52.6), 1.7, 1.7, [.19, .205, .215], .15);
  // mast
  m.set(M.WHITE, isl); loft(m, rect(-49.8, -45.2, 26, 29), 55, rect(-48.2, -46.8, 26.9, 28.1), 65, { t: 2 }); m.set(M.PAINT, NAVYD); for (const [yy, l] of [[57.5, 9], [60.5, 7.4], [63.5, 5]]) { m.box(-47.5, yy, 27.5, .35, .3, l, 3); for (const z of [-l / 2, l / 2]) { m.cyl([-47.5, yy, 27.5 + z], [-47.5, yy + 1.6, 27.5 + z], .05, .04, 4); m.box(-47.5, yy + .4, 27.5 + z * .8, .5, .5, .5); } }
  m.cyl([-47.5, 65, 27.5], [-47.5, 72.5, 27.5], .28, .12, 8); m.box(-46, 57, 27.5, 4.6, .2, 3, 9); searchRadar(m, -45, 57.1, 27.5, 6, 2.6, .5); m.box(-49.5, 61, 27.5, 3, .2, 2.4, 9); K.radar(m, -50, 61.1, 27.5, 2.8); searchRadar(m, -35, 50.05, 27, 8.5, 3.6, -.4); dome(m, -55, 50.05, 25, 1.5, [.62, .64, .64]); dome(m, -55, 50.05, 30, 1.1, [.62, .64, .64]); dome(m, -38.5, 50.05, 30, 1, [.62, .64, .64]); K.mastLight(m, -47.5, 72.8, 27.5, [1, .95, .85]); K.mastLight(m, -47.1, 66, 27.5, [1, .06, .03]); K.flag(m, -48.6, 58.6, 27.5, 2.6, 1.5, hex(0x355c8c)); m.set(M.WIRE, C.dark); for (const z of [-4, 4]) { m.wire([[-47.5, 57.6, 27.5 + z], [-56, 50.2, 27.5 + z * .8]], .012, 3); m.wire([[-47.5, 60.6, 27.5 + z * .85], [-36, 50.2, 27.5 + z]], .012, 3); }
  whips(m, [[-60, 42.5, 24], [-60, 42.5, 31], [-33, 50, 23, .2], [-56, 50, 31.2, -.2]], 8); m.set(M.LAMP, [1, .85, .6], { seed: 2, aux: 255 }); for (const x of [-56, -48, -40, -34]) { m.box(x, 42, 22.35, .5, .25, .3); m.box(x, 45.9, 22, .5, .2, .3); }
  /* ---------- sponsons, weapons, cranes, boats ---------- */
  for (const [x, z, yy] of SPON) { const s = Math.sign(z), E = V.edge(x, s) + 2.2, z0 = w(x, 23, s) - 1; m.set(M.HULL, isl); const F = [[x - 5, s > 0 ? E : -z0], [x + 5, s > 0 ? E : -z0], [x + 5, s > 0 ? z0 : -E], [x - 5, s > 0 ? z0 : -E]], G = inset(F, 2.5, 2.5, 0).map(([a, b]) => [a, s * Math.min(Math.abs(b), z0 + 1.5)]); loft(m, G, yy - 4, F, yy, { capMat: [M.DECK, DKGREY], t: 2 }); K.rail(m, [[x - 4.9, yy, s * (E - 3.4)], [x - 4.9, yy, s * (E - .1)], [x + 4.9, yy, s * (E - .1)], [x + 4.9, yy, s * (E - 3.4)]], { h: 1.05, c: NAVY }); if (!bp?.liveMounts && (Math.abs(x) > 130 || x === 96)) ciws(m, x - 1.5, yy, s * (E - 2.4), s > 0 ? -1.2 : 1.2); if (x !== 96) { m.push(x + 2.4, yy, s * (E - 2), s > 0 ? -.9 : .9); m.set(M.PAINT, isl); m.cyl([0, 0, 0], [0, 1.1, 0], .55, .45, 10); m.box(0, 2, 0, 2.6, 1.7, 2.2, 9); m.set(M.PAINT, NAVYD); for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) m.box(1.33, 1.6 + k * .8, -.72 + i * .72, .05, .66, .6); m.pop(); } }
  m.push(-20, FD, 31.4, 2.7); m.set(M.PAINT, YEL); m.box(0, 1.2, 0, 7, 1.3, 2.8, 3); m.box(-1.6, 2.7, 0, 3.2, 1.8, 2.4, 3); m.set(M.RUBBER, [.02, .02, .02]); for (const a of [-2.4, 0, 2.4]) for (const s of [1, -1]) m.cyl([a, .65, s * 1.1], [a, .65, s * 1.6], .65, .65, 12); m.pop(); lattice(m, [-19, FD + 3.4, 31.4], [-28.6, FD + 10, 34.8], 1.1, .6, 8, .06, YEL);
  for (let i = 0; i < 5; i++) { m.push(-66.5 - i * 1.7, FD, 31.8, 1.57); m.set(M.PAINT, [.45, .47, .46]); m.box(0, .4, 0, 3.6, .12, .8); m.set(M.GEL, WHITE); for (const s of [-.22, .22]) m.cyl([-1.8, .62, s], [1.6, .62, s], .14, .14, 8); m.pop(); }
  for (const x of [-8, -20]) { const z = -(base(x, 17.4) + .04); m.set(M.GRATE, NAVYD, { aux: 0 }); m.decal([x, 17.4, z], [-4.6, 0, 0], [0, 1.9, 0], .03); m.set(M.PAINT, NAVYD); m.box(x, 15.7, z - 1.2, 9, .2, 2.6, 4); for (const d of [-3, 3]) m.cyl([x + d, 15.6, z - 2.3], [x + d, 14, z], .1, .1, 5); rhib(m, x, 15.8, z - 1.3, 0, 7.4); }
  for (const s of [1, -1]) { m.set(M.PAINT, NAVYD); for (let x = -130; x < 120; x += 11) { const yy = 15.6 + (hash1(x) > .5 ? 1.8 : 0); if (hash1(x * 5 + s) < .3) continue; const h = base(x, yy); m.box(x, yy, s * (h + .02), 1.3, .9, .12, 9); }
    const f = K.hullFrame(base, 140, 17.4, s, 1, 1); K.anchorGear(m, 140 + f.n[0] * .3, 17.6, f.c[2] + f.n[2] * .5, s, 2.1); digits(m, '27', (a, t) => { const x = s > 0 ? 116 + a : 122.6 - a, yy = 15.2 + t; return [x, yy, s * (base(x, yy) + .06)]; }, 4.4, .75, WH);
    m.set(M.TEXT, WHITE); m.grid(14, 1, (u, v) => { const x = s > 0 ? lerp(-132, -118, u) : lerp(-118, -132, u), yy = 15.6 + v * 1.8; return [x, yy, s * (base(x, yy) + .06)]; }, (u, v) => [u, .5 + v * .5]);
    m.set(M.HULL, RED); m.grid(50, 2, (u, v) => { const x = lerp(-60, 56, u), k = Math.min(1, 12 * Math.min(u, 1 - u)), q = Math.abs(v - .5) * 2; return [x, 1.7 + (v - .5) * .2 * q - (1 - q) * .6 * k, s * (19.1 + (1 - q) * .7 * k)]; }, (u, v, x) => [x, v], false, s < 0); }
  /* ---------- screws and rudders ---------- */
  [[-134, -7, 2], [-134, 7, 3], [-141, -13.5, 1], [-141, 13.5, 4]].forEach(([x, z, mv]) => { m.set(M.HULL, RED); m.sweep([[x + 34, 4.3, z * .9], [x + 16, 3.7, z * .97], [x + 1.6, 3.4, z]], [.8, .75, .62], 10); m.quad([x + 4, 3.8, z], [x + 7, 3.8, z], [x + 9, 9.5, z * .8], [x + 6, 9.5, z * .8]); m.move = mv; K.propeller(m, x, 3.4, z, 3.2, 5, z > 0 ? -1 : 1, 1); m.move = 0; });
  for (const z of [-9.5, 9.5]) { m.set(M.HULL, RED); m.move = z < 0 ? 6 : 7; loft(m, [[-151, z + .1], [-145.2, z + .55], [-145.2, z - .55], [-151, z - .1]], 1.2, [[-151.6, z + .1], [-144.8, z + .6], [-144.8, z - .6], [-151.6, z - .1]], 9.4, { t: 2 }); m.move = 0; }
  interior(m);
}
function interior(m) {
  m.layer = 1; const p = V.plan; planInterior(m, p, { ends: [-156, 158], sx: 4, frames: 4, frameTop: 20, floor: k => k[0] === 'H' ? false : undefined });
  for (const l of [3, 5]) for (const [a, b] of l === 3 ? [[-140, -56], [-52, 10], [80, 98], [102, 138]] : [[-140, -56], [14, 98], [102, 138]]) cabins(m, p, l, a, b, { pitch: 5, corridor: 1.4, lim: 15, seed: l * 20, bunks: 1, depth: 4.2, style: STYLE.navy });
  for (const x of [23, -65]) { m.set(M.MACH, [.35, .37, .36], { ao: .45, aux: 2 }); for (const z of [-4.5, 4.5]) { m.push(x, 2.6, z); m.lathe([[2.6, 0], [2.6, 5], [2.2, 6.6], [1.2, 7.6], [.01, 8]], 20); m.pop(); m.cyl([x + 2, 6, z], [x + 8, 6, z * 1.3], .5, .5, 10); } }
  for (const x of [1, -87]) for (const z of [-7, 7]) { engine(m, x, 2.6, z, 13, 4.6, 4, [.3, .33, .32]); m.set(M.BRASS, C.steel, { ao: .4 }); m.cyl([x - 7, 3.6, z], [-130, 3.4, z], .32, .32, 8); }
  for (const x of [89, 67, -65, -87]) for (const z of [-17, 17]) crates(m, x - 8, x + 8, 6.3, 1.5, 5, x + z); for (const x of [67, -87]) { m.set(M.PAINT, [.33, .36, .3], { ao: .42 }); for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) for (const z of [-9, 9]) m.cyl([x - 7 + i * 1.6, 10.4 + k * .55, z - 2], [x - 7 + i * 1.6, 10.4 + k * .55, z + 2], .22, .2, 8); }
  for (const [y, x0, x1, z0, z1] of [[35, -62, -30.5, 23, 32], [38.75, -61.5, -31, 23, 32], [42.5, -57, -33, 23, 31], [46.25, -57, -33, 23, 31]]) { m.set(M.FLOOR, [.2, .24, .27], { ao: .4 }); m.sheet([x0, y + .03, z1], [x1 - x0, 0, 0], [0, 0, z0 - z1], 2.5, 2.5); if (y > 42) { const S = STYLE.navy, on = (x, z, a, q) => { m.push(x, y + .04, z, a); q(); m.pop(); }; for (const z of [24.6, 26.8, 29]) on(x1 - 1.6, z, -Math.PI / 2, () => z === 26.8 && y > 46 ? fit(m, 'helm', S, 1) : fit(m, 'console', S, z + y, 1.9)); for (let x = x1 - 11; x < x1 - 4; x += 2.4) on(x, z0 + 1.1, 0, () => fit(m, 'console', S, x + y, 2)); } }
  m.layer = 0;
}
export const MODEL = { build, shape: V, name: ['MERIDIAN', 'MERIDIAN' + SOLID, 'bold 118px Arial, sans-serif'], paint: [11.8, 98, 99, .16], rust: [28.6, 13.7, 139, 17.3], boot: hex(0x5e1f17), line: [.02, .02, .02], rpm: 9, spin: [null, [-141, 3.4, -13.5, 0], [-134, 3.4, -7, 0], [-134, 3.4, 7, 0], [-141, 3.4, 13.5, 0], null, [-147.6, 0, -9.5, 1], [-147.6, 0, 9.5, 1], ...V.lifts.map(() => [0, 0, 0, 2])] };
