// San Marea and Coral Hook: the ground plan. Pure data and functions, no three, no DOM, same result on every load.
// An original place: a crescent-bay port city on a barrier island, and a hooked chain of low keys south of it.
//
// ROADS.nodes[i] = [x, z, y]          y = finished road surface (= groundY there; bridges: the deck)
// ROADS.edges[i] = { a, b, width, lanes, kind, walk, name, zone, length, pts }   kind: avenue|street|highway|alley|bridge|runway
//     pts = [[x, z, y], ...] from node a to node b, ends included (same order as nodes). width = kerb to kerb, walk = pavement width each side (it lies inside the block)
//     edges only meet at nodes. Runways are a network of their own, everything else is one connected graph. dead: true = ends in a turning place
// BLOCKS[i] = { id, poly: [[x, z], ...], district, zone, ground: y of the flat land at its centre, surface: 'paved'|'lawn'|'gravel'|'sand', walk, kind?, water? }   poly = kerb line
// DISTRICTS[zone] = { name, district, height: [min, max] storeys, facade: [min, max] m, palette, night, centre: [x, z] }; every district is also a zone of the same name
// PADS[i] = { id, x, z, hx, hz, yaw, y, fade }   flat areas; yaw turns local +x towards +z
// SITES[key] = { name, x, z, y, yaw?, ... }       named places. Also CANALS, QUAYS, BEACHES, OLD_BRIDGE, WATER, RUNWAYS below
// roadAt(x, z)        -> { edge, index, t: metres from a, side: signed distance (+ = right of travel a->b), y, dir: [dx, dz], x, z, dist } on the carriageway, else null
// nearestRoad(x, z, max = 400, filter?) -> the same or null      blockAt(x, z) -> block or null
// coast(x, z)         -> metres inside the new land (> 0) or out at sea (< 0); knows nothing of the old islands
// groundY(x, z)       -> finished ground on new land. The terrain mesh lies SINK below it wherever urban(x, z) = 1.
export const SINK = 0.12;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, lerp = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const R1 = v => Math.round(v * 100) / 100;

// ------------------------------------------------------------------ the bay: city streets are laid out on a grid (X, Z), bent along the shore
const bay = z => z > -2800 && z < -100 ? 78 * Math.sin(Math.PI * (z + 2800) / 2700) ** 2 : 0, bend = X => 1 - sstep(3250, 4010, X);
export const warp = (X, Z) => [X + bay(Z) * bend(X), Z];
export const unwarp = (x, z) => { const b = bay(z); if (!b) return x; let X = x - b * bend(x); for (let i = 0; i < 4; i++) X = x - b * bend(X); return X; };

// ------------------------------------------------------------------ coast lines
function spline(P, step = 40) { const o = [], n = P.length, g = (i, k) => P[clamp(i, 0, n - 1)][k]; for (let i = 0; i < n - 1; i++) { const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]), m = Math.max(1, Math.round(L / step)); for (let j = 0; j < m; j++) { const t = j / m, c = k => { const a = g(i - 1, k), b = g(i, k), d = g(i + 1, k), e = g(i + 2, k); return .5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t); }; o.push([c(0), c(1)]); } } o.push([P[n - 1][0], P[n - 1][1]]); return o; }
// clockwise on the map; natural stretches are splined, harbour walls stay straight. Grid coordinates (X, Z).
export const CITY_COAST = [
  ...spline([[2930, -2700], [2888, -2560], [2880, -2200], [2874, -1700], [2880, -1100], [2872, -560], [2880, -230], [2915, -110]]).slice(0, -1),
  [2950, -60], [2950, 300], [3720, 300], [3720, 610], [3835, 610], [3835, 300], [3985, 300],
  ...spline([[3985, 330], [4120, 400], [4300, 440], [4480, 445], [4700, 420], [4920, 385], [5130, 320], [5310, 200], [5500, 70], [5630, -80], [5672, -400], [5665, -900], [5672, -1400], [5640, -1790], [5500, -2010], [5330, -2130], [5190, -2330], [4960, -2470], [4600, -2540], [4250, -2500], [4010, -2520], [3925, -2620]]).slice(0, -1),
  [3925, -2790], [3040, -2790],
];
/** Finger canals of the north-west, X0..X1 by Z0..Z1 in grid coordinates (see warp), open to the north. */
export const CANALS = []; const FINGER0 = 3090, FINGER = 97, FINGERS = 9; for (let i = 0; i < FINGERS - 1; i++) { const X = FINGER0 + (i + .5) * FINGER; CANALS.push({ X0: X - 14.5, X1: X + 14.5, Z0: -2860, Z1: -2374, depth: 3.2 }); }
/** Marina basin cut into the south shore, and harbour water with the depth ships need. World coordinates. */
export const WATER = [{ id: 'marina', x0: 4035, z0: 262, x1: 4235, z1: 520, depth: 4.5 }, { id: 'port', x0: 2500, z0: 300, x1: 3720, z1: 1150, depth: 16 }, { id: 'portWest', x0: 2350, z0: -40, x1: 2950, z1: 1150, depth: 16 }, { id: 'pierEast', x0: 3835, z0: 330, x1: 3960, z1: 800, depth: 10 }];
/** Quay walls, a -> b. water = unit vector pointing out over the water. */
export const QUAYS = [{ id: 'container', a: [2950, 300], b: [3720, 300], y: 3, depth: 16, water: [0, 1] }, { id: 'west', a: [2950, -40], b: [2950, 300], y: 3, depth: 16, water: [-1, 0] }, { id: 'pierWest', a: [3720, 300], b: [3720, 610], y: 3, depth: 16, water: [-1, 0] }, { id: 'pierHead', a: [3720, 610], b: [3835, 610], y: 3, depth: 14, water: [0, 1] }, { id: 'pierEast', a: [3835, 610], b: [3835, 300], y: 3, depth: 10, water: [1, 0] }, { id: 'marinaWest', a: [4035, 362], b: [4035, 262], y: 2.4, depth: 4.5, water: [1, 0] }, { id: 'marinaNorth', a: [4035, 262], b: [4235, 262], y: 2.4, depth: 4.5, water: [0, 1] }, { id: 'marinaEast', a: [4235, 262], b: [4235, 425], y: 2.4, depth: 4.5, water: [-1, 0] }];
export const BEACHES = [{ id: 'bayBeach', name: 'Crescent Beach', a: [2880, -2560], b: [2880, -240], width: 95 }, { id: 'southBeach', name: 'Mirador Sands', a: [4480, 445], b: [4920, 385], width: 45 }];

// the hook: a spine curve (x, z), islands are stretches of it. s = metres along the spine from the north-east end
const HOOK = spline([[3905, 2890], [3700, 2800], [3400, 2625], [3020, 2425], [2740, 2270], [2480, 2090], [2230, 1870], [2040, 1660], [1900, 1420]], 24), HS = [0]; for (let i = 1; i < HOOK.length; i++) HS.push(HS[i - 1] + Math.hypot(HOOK[i][0] - HOOK[i - 1][0], HOOK[i][1] - HOOK[i - 1][1]));
export const HOOK_LENGTH = HS.at(-1), HOOK_LINE = HOOK.map((p, i) => [p[0], p[1], HS[i]]);
function seg(s) { let i = 1; while (i < HS.length - 1 && HS[i] < s) i++; return i; }
/** point at s along the spine, t to its south-east (+) or north-west (-) -> [x, z, dx, dz] */
export function hookPoint(s, t = 0) { const i = seg(s), A = HOOK[i - 1], B = HOOK[i], L = HS[i] - HS[i - 1], k = (s - HS[i - 1]) / L, tan = j => { const a = HOOK[Math.max(0, j - 1)], b = HOOK[Math.min(HOOK.length - 1, j + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; }, p = tan(i - 1), q = tan(i), dx = lerp(p[0], q[0], clamp(k, 0, 1)), dz = lerp(p[1], q[1], clamp(k, 0, 1)); return [A[0] + (B[0] - A[0]) * k + dz * t, A[1] + (B[1] - A[1]) * k - dx * t, dx, dz]; }
// s0, s1; n, p = half width to the north-west and south-east
export const KEYS = [
  { id: 'heron', name: 'Heron Key', s0: -95, s1: 330, n: 135, p: 145 }, { id: 'pelican', name: 'Pelican Flats', s0: 470, s1: 1130, n: 165, p: 205 },
  { id: 'town', name: 'Coral Hook', s0: 1275, s1: 2010, n: 235, p: 215 }, { id: 'last', name: 'Lantern Key', s0: 2130, s1: HOOK_LENGTH + 90, n: 130, p: 125 },
];
/** Mangrove islets: x, z, radius x, radius z, turn. No roads, no buildings. */
export const ISLETS = [[3560, 2380, 90, 45, .5], [3230, 2830, 120, 50, .6], [2860, 2560, 70, 40, .2], [2240, 2330, 110, 55, .8], [1960, 2010, 75, 45, 1.1], [2660, 1830, 95, 45, .6], [3130, 2130, 85, 38, .4], [2420, 1600, 60, 34, .9], [4180, 2960, 80, 45, -.3], [5900, -1500, 50, 130, .1], [5850, 150, 60, 110, -.4], [4900, 720, 110, 45, -.3], [4300, -2860, 130, 45, .1], [4800, -2800, 90, 40, -.2]];
function hookNear(x, z) { let b = 1e18, s = 0, t = 0; for (let i = 1; i < HOOK.length; i++) { const A = HOOK[i - 1], B = HOOK[i], dx = B[0] - A[0], dz = B[1] - A[1], l2 = dx * dx + dz * dz; let k = ((x - A[0]) * dx + (z - A[1]) * dz) / l2; k = clamp(k, i === 1 ? -9 : 0, i === HOOK.length - 1 ? 9 : 1); const ex = x - A[0] - dx * k, ez = z - A[1] - dz * k, d = ex * ex + ez * ez; if (d < b) { b = d; s = HS[i - 1] + k * Math.sqrt(l2); t = Math.sign(ex * dz - ez * dx) * Math.sqrt(d); } } return [s, t]; }
const cityBox = [2800, -2900, 5760, 700], LEN = CITY_COAST.length;
// The coast has a few hundred stretches. For each 64 m square only those that can be nearest to some point in it are kept, and whether the square is land if no stretch runs through it: the same numbers, some twenty times faster.
const SQ = 64, SR = SQ * Math.SQRT1_2 + .01, squares = new Map();
const legSD = (i, X, Z) => { const a = CITY_COAST[i], b = CITY_COAST[i ? i - 1 : LEN - 1], ex = b[0] - a[0], ez = b[1] - a[1], wx = X - a[0], wz = Z - a[1], k = clamp((wx * ex + wz * ez) / (ex * ex + ez * ez), 0, 1), px = wx - ex * k, pz = wz - ez * k; return px * px + pz * pz; };
const landAt = (X, Z) => { let c = false; for (let i = 0, j = LEN - 1; i < LEN; j = i++) { const a = CITY_COAST[i], b = CITY_COAST[j]; if ((a[1] > Z) !== (b[1] > Z) && X < (b[0] - a[0]) * (Z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
function square(i, k) { const X = (i + .5) * SQ, Z = (k + .5) * SQ, D = CITY_COAST.map((_, n) => Math.sqrt(legSD(n, X, Z))), m = Math.min(...D), legs = []; D.forEach((d, n) => { if (d <= m + 2 * SR) legs.push(n); }); return { legs, land: m > SR ? landAt(X, Z) : null }; }
let sqKey = NaN, sqAt = null;
function citySD(X, Z) { const i = Math.floor(X / SQ), k = Math.floor(Z / SQ), q = (i + 32768) * 65536 + k + 32768; if (q !== sqKey) { sqAt = squares.get(q); if (!sqAt) squares.set(q, sqAt = square(i, k)); sqKey = q; } const L = sqAt.legs; let d = 1e18; for (let n = 0; n < L.length; n++) d = Math.min(d, legSD(L[n], X, Z)); return (sqAt.land ?? landAt(X, Z)) ? Math.sqrt(d) : -Math.sqrt(d); }
const boxSD = (x, z, x0, z0, x1, z1) => { const dx = Math.max(x0 - x, x - x1), dz = Math.max(z0 - z, z - z1); return dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz); }; // < 0 inside
export function cityCoast(x, z) { const o = boxSD(x, z, ...cityBox); if (o > 700) return -o; const X = unwarp(x, z); let d = citySD(X, z); if (z < -2300 && X < 4000) for (const c of CANALS) d = Math.min(d, boxSD(X, z, c.X0, c.Z0, c.X1, c.Z1)); const m = WATER[0]; if (z > 100 && x > 3900 && x < 4400) d = Math.min(d, boxSD(x, z, m.x0, m.z0, m.x1, m.z1)); return d; }
export function keysCoast(x, z) { if (x < 1200 || x > 4700 || z < 700 || z > 3700) return -800; const [s, t] = hookNear(x, z); let d = -1e9; for (const k of KEYS) { const m = (k.s0 + k.s1) / 2, h = (k.s1 - k.s0) / 2, w = t < 0 ? k.n : k.p, u = Math.abs(s - m) / h, v = Math.abs(t) / w, q = Math.pow(u ** 3.6 + v ** 3.6, 1 / 3.6), r = Math.hypot(s - m, t); d = Math.max(d, r > 1 ? r * (1 / Math.max(q, .02) - 1) : Math.min(h, w)); } return d; }
export function isletCoast(x, z) { let d = -1e9; for (const [cx, cz, rx, rz, a] of ISLETS) { const qx = x - cx, qz = z - cz, s = Math.sin(a), c = Math.cos(a), l = Math.hypot(qx, qz), m = Math.max(Math.hypot((c * qx + s * qz) / rx, (-s * qx + c * qz) / rz), .05); d = Math.max(d, l * (1 / m - 1)); } return d; }
export const coast = (x, z) => Math.max(cityCoast(x, z), keysCoast(x, z), isletCoast(x, z));

// ------------------------------------------------------------------ heights
export const PADS = [
  { id: 'port', x: 3335, z: 95, hx: 385, hz: 205, yaw: 0, y: 3, fade: 60 }, { id: 'pier', x: 3777, z: 455, hx: 58, hz: 156, yaw: 0, y: 3, fade: 40 },
  { id: 'airfield', x: 5400, z: -900, hx: 225, hz: 850, yaw: 0, y: 3.2, fade: 90 }, { id: 'marina', x: 4135, z: 330, hx: 135, hz: 95, yaw: 0, y: 2.4, fade: 50 },
];
{ const a = hookPoint(700, 108), b = hookPoint(900, 108), m = hookPoint(800, 108); PADS.push({ id: 'airstrip', x: R1(m[0]), z: R1(m[1]), hx: 280, hz: 24, yaw: Math.atan2(b[1] - a[1], b[0] - a[0]), y: 1.9, fade: 35 }); }
export const HILL = { name: 'El Mirador', x: 4640, z: 70, r: 330, h: 11 };
export function groundY(x, z) {
  const c = cityCoast(x, z); let y; if (c > -60) { y = 2.4 + 1.3 * sstep(60, 620, c) + .35 * Math.sin(x * .0042 + 1) * Math.sin(z * .0051) * sstep(80, 300, c); const d = Math.hypot(x - HILL.x, z - HILL.z) / HILL.r; if (d < 1) y += HILL.h * (1 - d * d) ** 2; } else y = 1.7 + .5 * sstep(20, 130, keysCoast(x, z));
  for (const p of PADS) { const dx = x - p.x, dz = z - p.z, s = Math.sin(p.yaw), q = Math.cos(p.yaw), u = Math.abs(q * dx + s * dz) - p.hx, v = Math.abs(-s * dx + q * dz) - p.hz, d = Math.hypot(Math.max(u, 0), Math.max(v, 0)); if (d < p.fade) y = lerp(p.y, y, sstep(0, p.fade, d)); }
  return y;
}

// ------------------------------------------------------------------ districts
export const DISTRICTS = {
  deco: { name: 'Crescent Strip', district: 'deco', height: [3, 9], facade: [15, 30], palette: ['#e8d3b0', '#cfdcc9', '#e3b79b', '#f0e8d8'], night: '#ff9a5c' }, midtown: { name: 'Ceiba Row', district: 'midtown', height: [4, 14], facade: [18, 36], palette: ['#cdbfa9', '#a98f78', '#dcd6c8'], night: '#ffc27a' },
  downtown: { name: 'Mercado Central', district: 'downtown', height: [12, 50], facade: [30, 50], palette: ['#8fa3ad', '#c9cfd0', '#5e7480'], night: '#bcd8ff' }, commercial: { name: 'Calle Larga', district: 'midtown', height: [1, 4], facade: [12, 40], palette: ['#d9c7a3', '#c98f6c', '#b9c4b6'], night: '#ffd08a' },
  homes: { name: 'Santa Brisa', district: 'villas', height: [1, 3], facade: [10, 15], palette: ['#e6dcc6', '#d8c0a8', '#c4d0c6', '#e0b79f'], night: '#ffcf96' }, villas: { name: 'The Fingers', district: 'villas', height: [1, 3], facade: [16, 26], palette: ['#f1ece0', '#d9cdb8', '#bfc9c8'], night: '#ffdcae' },
  hill: { name: 'El Mirador', district: 'villas', height: [1, 3], facade: [12, 20], palette: ['#e9dfca', '#cf8f6c', '#f2ead9'], night: '#ffc98a' }, park: { name: 'Laguna Park', district: 'park', height: [0, 1], facade: [0, 0], palette: ['#8ea06a'], night: '#ffe0b0' },
  port: { name: 'Puerto Gris', district: 'port', height: [1, 3], facade: [40, 120], palette: ['#8d9499', '#b7603f', '#54707a'], night: '#ffb347' }, marina: { name: 'Marea Marina', district: 'marina', height: [1, 6], facade: [14, 30], palette: ['#ece6d8', '#a9c3c4'], night: '#ffd9a0' },
  industrial: { name: 'Tanque Yards', district: 'industrial', height: [1, 4], facade: [30, 80], palette: ['#a5a39b', '#8a7a68', '#6f7f7a'], night: '#ffa53a' }, airport: { name: 'San Marea Airfield', district: 'airport', height: [1, 4], facade: [40, 160], palette: ['#d5dadb', '#9fb0b5'], night: '#dbe8ff' },
  keys: { name: 'Coral Hook', district: 'keys', height: [1, 2], facade: [8, 14], palette: ['#bcd3c8', '#e9d9a8', '#e2a58d', '#f0ece0'], night: '#ffbe73' }, keysMotel: { name: 'Pelican Flats', district: 'keys', height: [1, 2], facade: [12, 40], palette: ['#e6cfa6', '#93b5b0'], night: '#ff7f6a' },
  keysTrailer: { name: 'Heron Court', district: 'keys', height: [1, 1], facade: [8, 14], palette: ['#d6d4cc', '#a7b7ad'], night: '#ffd7a0' }, keysDocks: { name: 'Lantern Key', district: 'keys', height: [1, 2], facade: [8, 20], palette: ['#a9b7ae', '#c9a884'], night: '#ffb870' },
};

// ------------------------------------------------------------------ road graph
export const ROADS = { nodes: [], edges: [] }, BLOCKS = [], SITES = {};
const N = ROADS.nodes, E = ROADS.edges, ids = new Map(), r0 = rng(70417);
const node = (x, z, y = groundY(x, z)) => { const k = Math.round(x * 10) + ',' + Math.round(z * 10); let i = ids.get(k); if (i === undefined) { i = N.length; N.push([R1(x), R1(z), R1(y)]); ids.set(k, i); } return i; };
const LOOK = { avenue: { width: 15, lanes: 4, walk: 4 }, street: { width: 10, lanes: 2, walk: 2.5 }, highway: { width: 13.2, lanes: 2, walk: 0 }, alley: { width: 5, lanes: 1, walk: 0 }, bridge: { width: 13.2, lanes: 2, walk: 0 }, runway: { width: 45, lanes: 0, walk: 0 } };
function edge(a, b, kind, o = {}, mid = []) { if (a === b) return -1; E.push({ a, b, ...LOOK[kind], kind, name: '', zone: '', ...o, pts: [N[a].slice(), ...mid.map(p => [R1(p[0]), R1(p[1]), R1(p[2] ?? groundY(p[0], p[1]))]), N[b].slice()] }); return E.length - 1; }
function block(poly, zone, surface, o = {}) { let x = 0, z = 0; for (const p of poly) { x += p[0]; z += p[1]; } x /= poly.length; z /= poly.length; BLOCKS.push({ id: BLOCKS.length, poly: poly.map(p => [R1(p[0]), R1(p[1])]), district: DISTRICTS[zone].district, zone, ground: R1(groundY(x, z)), surface, walk: 2.5, ...o }); }
/** A net of straight lines in some local frame (u, v), bent into the world by map(). Lines are split wherever something meets them. */
class Net {
  constructor(map) { this.map = map; this.L = new Map(); }
  line(axis, at, from, to, kind, o = {}) { const k = axis + at; let l = this.L.get(k); if (!l) this.L.set(k, l = { axis, at, parts: [], cuts: new Set() }); l.parts.push({ from, to, kind, o }); l.cuts.add(from); l.cuts.add(to); }
  build() {
    const V = [...this.L.values()], U = V.filter(l => l.axis === 'u'), W = V.filter(l => l.axis === 'v'); // 'u': u = at, runs along v
    for (const a of U) for (const b of W) if (a.parts.some(p => b.at >= p.from && b.at <= p.to) && b.parts.some(p => a.at >= p.from && a.at <= p.to)) { a.cuts.add(b.at); b.cuts.add(a.at); }
    for (const l of V) { const c = [...l.cuts].sort((a, b) => a - b), P = q => l.axis === 'u' ? this.map(l.at, q) : this.map(q, l.at); for (const p of l.parts) for (let i = 1; i < c.length; i++) { const s = c[i - 1], e = c[i]; if (s < p.from || e > p.to) continue; const A = P(s), B = P(e), m = Math.max(1, Math.round(Math.hypot(A[0] - B[0], A[1] - B[1]) / 30)), mid = []; for (let j = 1; j < m; j++) mid.push(P(lerp(s, e, j / m))); edge(node(...A), node(...B), p.kind, p.o, mid); } }
  }
  /** i0, i1: insets in metres from the lines u0 and u1, taken in the world so that kerbs keep their distance where the map is squeezed */
  rect(u0, v0, u1, v1, i0 = 0, i1 = 0) { const o = [], raw = this.map, map = (u, v) => { const p = raw(u, v), k = (u - u0) / (u1 - u0); return [p[0] + i0 * (1 - k) - i1 * k, p[1]]; }, go = (a, b, c, d) => { const A = map(a, b), B = map(c, d), n = Math.max(1, Math.round(Math.hypot(A[0] - B[0], A[1] - B[1]) / 30)); for (let i = 0; i < n; i++) { const p = map(lerp(a, c, i / n), lerp(b, d, i / n)); if (i) { const w = Math.abs((p[0] - A[0]) * (B[1] - A[1]) - (p[1] - A[1]) * (B[0] - A[0])) / Math.hypot(B[0] - A[0], B[1] - A[1]); if (w < .25) continue; } o.push([p[0], p[1]]); } }; go(u0, v0, u1, v0); go(u1, v0, u1, v1); go(u1, v1, u0, v1); go(u0, v1, u0, v0); return o; }
}
// ---- San Marea: arterial cells, each cell subdivided to its district's block size
const COL = [3010, 3270, 3640, 4010, 4380, 4750, 5120], ROW = [-2330, -1960, -1590, -1220, -850, -480, -110, 240];
const COLN = ['Paseo de la Bahia', 'Coral Stone Avenue', 'Ceiba Avenue', 'Mercado Avenue', 'Grand Tide Avenue', 'Mirador Avenue', 'Airfield Road'], ROWN = ['Fingers Boulevard', 'Avenida del Faro', 'Calle Larga', 'Tidemark Street', 'Laguna Boulevard', 'Santa Brisa Way', 'Harbour Road', 'Quayside'];
const S = 'deco', M = 'midtown', D = 'downtown', C = 'commercial', H = 'homes', I = 'industrial';
const CELL = [[S, H, H, M, H, I], [S, M, D, D, D, I], [S, M, D, D, D, I], [S, C, M, D, M, I], [S, C, 'park', M, H, I], [S, H, H, H, H, I], ['port', 'port', I, 'marina', 'hill', 'hill']];
const CUT = { deco: [4, 3], midtown: [4, 3], downtown: [3, 3], commercial: [3, 4], homes: [4, 3], industrial: [2, 2], hill: [3, 2], marina: [3, 2] }, GROUND = { deco: 'paved', midtown: 'paved', downtown: 'paved', commercial: 'paved', homes: 'lawn', industrial: 'gravel', hill: 'lawn', marina: 'paved' };
{ const net = new Net((u, v) => warp(u, v)), half = k => LOOK[k].width / 2;
  COL.forEach((u, i) => net.line('u', u, ROW[0], i < 2 ? ROW[6] : ROW[7], 'avenue', { name: COLN[i] })); ROW.forEach((v, j) => net.line('v', v, j === 7 ? COL[2] : COL[0], j === 0 ? 5120 : COL[6], 'avenue', { name: ROWN[j] }));
  for (let j = 0; j < 7; j++) for (let i = 0; i < 6; i++) { const d = CELL[j][i], u0 = COL[i], u1 = COL[i + 1], v0 = ROW[j], v1 = ROW[j + 1], h = 7.5;
    if (d === 'port') continue; if (d === 'park') { block(net.rect(u0, v0 + h, u1, v1 - h, h, h), 'park', 'lawn', { walk: 4, kind: 'park' }); continue; }
    const [nu, nv] = CUT[d], U = [], VV = []; for (let k = 0; k <= nu; k++) U.push(R1(lerp(u0, u1, k / nu))); for (let k = 0; k <= nv; k++) VV.push(R1(lerp(v0, v1, k / nv)));
    const ku = k => k === 0 || k === nu ? 'avenue' : d === S && k % 2 ? 'alley' : 'street', o = { zone: d };
    for (let k = 1; k < nv; k++) net.line('v', VV[k], u0, u1, 'street', { ...o, name: `${['Almond', 'Banyan', 'Conch', 'Driftwood', 'Egret', 'Frigate', 'Gumbo'][j]} ${k === 1 ? 'Street' : k === 2 ? 'Lane' : 'Court'}` });
    // here and there two neighbours share one large lot, so the grid does not look stamped
    const joined = new Set(); if (d !== S && nu > 2) for (let b = 0; b < nv; b++) if (r0() < .3) joined.add(b * 9 + 1 + Math.floor(r0() * (nu - 1)));
    for (let k = 1; k < nu; k++) for (let b = 0; b < nv; b++) if (!joined.has(b * 9 + k)) net.line('u', U[k], VV[b], VV[b + 1], ku(k), { ...o, name: ku(k) === 'alley' ? '' : `${10 + i * 4 + k}th Street` });
    for (let b = 0; b < nv; b++) for (let k = 0; k < nu; k++) { let e = k + 1; while (e < nu && joined.has(b * 9 + e)) e++; const v = q => q === 0 || q === nv ? 7.5 : 5; block(net.rect(U[k], VV[b] + v(b), U[e], VV[b + 1] - v(b + 1), half(ku(k)), half(ku(e))), d, GROUND[d], { walk: d === D ? 4.5 : d === S || d === M ? 3.5 : 2, ...(e > k + 1 ? { kind: 'large' } : {}) }); k = e - 1; }
  }
  // the Fingers: one lane down each spit, villas with a dock on both sides
  for (let f = 0; f < FINGERS; f++) { const X = FINGER0 + f * FINGER; net.line('u', X, -2752, ROW[0], 'street', { name: `Finger ${f + 1}`, zone: 'villas', width: 8, walk: 1.5, dead: true }); for (const s of [-1, 1]) { const a = X + s * 4, b = X + s * 33; for (const [z0, z1] of [[-2770, -2580], [-2572, -2386]]) block(net.rect(Math.min(a, b), z0, Math.max(a, b), z1), 'villas', 'lawn', { walk: 1.5, water: s }); } }
  // gates of the port and the airfield
  for (const X of [3140, 3455]) net.line('u', X, ROW[6], 40, 'street', { name: 'Port Gate', zone: 'port', width: 12, walk: 0, dead: true }); net.line('v', ROW[4], COL[6], 5205, 'avenue', { name: 'Terminal Way', zone: 'airport', dead: true });
  net.build(); const q = (x0, z0, x1, z1, zone, kind, walk = 0) => block([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], zone, 'paved', { walk, kind });
  q(2962, 52, 3706, 288, 'port', 'containerYard'); q(3016, -98, 3131, 44, 'port', 'warehouse', 2); q(3149, -98, 3446, 44, 'port', 'warehouse', 2); q(3464, -98, 3630, 44, 'port', 'warehouse', 2); q(3726, 306, 3829, 604, 'port', 'pier'); q(5212, -1180, 5296, -520, 'airport', 'terminal'); q(5140, -1700, 5296, -1200, 'airport', 'hangars'); q(3990, 252, 4028, 312, 'marina', 'boatyard');
}
// ---- the crossing and Coral Hook
{ const net = new Net((s, t) => hookPoint(s, t).slice(0, 2)), hk = 6.6;
  const at = s => { const p = hookPoint(s); return node(p[0], p[1]); }, run = (s0, s1, kind, o) => { const L = s1 - s0, n = Math.max(1, Math.round(L / 24)), mid = []; for (let i = 1; i < n; i++) { const k = i / n, p = hookPoint(s0 + L * k); mid.push(kind === 'bridge' ? [p[0], p[1], lerp(groundY(...hookPoint(s0)), groundY(...hookPoint(s1)), k) + 3.4 * Math.sin(Math.PI * k)] : [p[0], p[1]]); } edge(at(s0), at(s1), kind, o, mid); };
  // spurs along each key: [s, how far north-west, how far south-east]
  const SPUR = { heron: [[60, 88, 95], [160, 92, 98], [250, 80, 86]], pelican: [[540, 105, 0], [650, 118, 0], [770, 120, 0], [890, 118, 0], [1010, 118, 55], [1075, 84, 0]], town: [[1370, 150, 130], [1470, 172, 152], [1560, 176, 156], [1655, 178, 158], [1745, 176, 156], [1840, 168, 148], [1925, 134, 116]], last: [[2205, 80, 76], [2300, 88, 82], [2390, 84, 80]] };
  const BACK = { heron: [[-62, 60, 250]], pelican: [[-78, 540, 1075]], town: [[-88, 1370, 1925], [84, 1370, 1925]], last: [[56, 2205, 2390]] }, ZONE = { heron: 'keysTrailer', pelican: 'keysMotel', town: 'keys', last: 'keysDocks' };
  let last = null; for (const k of KEYS) { const sp = SPUR[k.id], d = ZONE[k.id], s0 = k.id === 'heron' ? 0 : k.s0 + 28, s1 = k.id === 'last' ? HOOK_LENGTH : k.s1 - 28, stops = [s0, ...sp.map(q => q[0]), s1]; if (last !== null) run(last, s0, 'bridge', { name: 'Hook Highway', zone: d }); for (let i = 1; i < stops.length; i++) run(stops[i - 1], stops[i], 'highway', { name: 'Hook Highway', zone: d }); last = s1;
    const o = { zone: d, width: 7.2, walk: 0 }, cross = BACK[k.id].map(q => q[0]); for (const [s, n, p] of sp) { const T = [...new Set([n ? -n : 0, ...cross.filter(t => t >= -n && t <= p), 0, p])].sort((a, b) => a - b); for (let i = 1; i < T.length; i++) { const A = hookPoint(s, T[i - 1]), B = hookPoint(s, T[i]); edge(T[i - 1] ? node(A[0], A[1]) : at(s), T[i] ? node(B[0], B[1]) : at(s), 'street', { ...o, name: `Mile ${Math.round(s / 100)} Lane` }); } }
    for (const [t, a, b] of BACK[k.id]) { const Q = sp.map(q => q[0]).filter(s => s >= a && s <= b); for (let i = 1; i < Q.length; i++) { const A = hookPoint(Q[i - 1], t), B = hookPoint(Q[i], t), mid = []; for (const f of [.25, .5, .75]) mid.push(hookPoint(lerp(Q[i - 1], Q[i], f), t).slice(0, 2)); edge(node(A[0], A[1]), node(B[0], B[1]), 'street', { ...o, name: t < 0 ? 'Bayside Road' : 'Oceanside Road' }, mid); } }
    // lots between the spurs, and one more row down to the water
    for (let i = 1; i < sp.length; i++) for (const g of [-1, 1]) { const A = sp[i - 1], B = sp[i], reach = Math.min(g < 0 ? A[1] : A[2], g < 0 ? B[1] : B[2]); if (reach < 30) continue; const bk = BACK[k.id].find(q => Math.sign(q[0]) === g && A[0] >= q[1] && B[0] <= q[2]), u0 = A[0] + 4.8, u1 = B[0] - 4.8, R = bk ? [[hk + 3, Math.abs(bk[0]) - 4.8], [Math.abs(bk[0]) + 4.8, reach]] : [[hk + 3, reach]]; for (const [a, b] of R) if (b - a > 14) block(net.rect(u0, g < 0 ? -b : a, u1, g < 0 ? -a : b), d, d === 'keys' ? 'gravel' : 'sand', { walk: 0, water: b === reach }); }
  }
  // the long crossing: from the south shore of the city, low on piers, with one high span for shipping
  const top = node(...warp(COL[4], ROW[7])), land = node(4392, 405), P = spline([[4392, 405], [4402, 700], [4370, 1150], [4290, 1700], [4170, 2230], [4030, 2660], [3905, 2890]], 40), total = P.length - 1, mid = [], y0 = N[land][2], y1 = N[at(0)][2];
  for (let i = 1; i < total; i++) { const k = i / total, up = sstep(0, .06, k) * sstep(0, .06, 1 - k), hump = Math.exp(-(((k - .36) / .095) ** 2)); mid.push([P[i][0], P[i][1], lerp(y0, y1, k) + up * 4.6 + hump * 15]); }
  edge(top, land, 'highway', { name: 'Long Crossing', zone: 'marina' }, [[4386, 320]]); edge(land, at(0), 'bridge', { name: 'Long Crossing', zone: 'marina', span: { from: .3, to: .42 } }, mid);
}
/** The old crossing east of the new one: broken, not a road. gaps = fractions of its length that have fallen. */
export const OLD_BRIDGE = { width: 7, y: 5.2, pts: spline([[4452, 420], [4460, 720], [4428, 1165], [4346, 1722], [4226, 2254], [4086, 2690], [3975, 2905]], 30).map(p => [R1(p[0]), R1(p[1]), 5.2]), gaps: [[.055, .085], [.29, .45], [.61, .64], [.80, .87]] };
export const RUNWAYS = []; { const lay = (name, zone, width, p, q) => { edge(node(p[0], p[1], p[2]), node(q[0], q[1], q[2]), 'runway', { name, zone, width }); RUNWAYS.push({ name, a: p, b: q, width }); }; lay('Runway 18-36', 'airport', 45, [5430, -1650, 3.2], [5430, -150, 3.2]); const p = PADS.at(-1), c = Math.cos(p.yaw), s = Math.sin(p.yaw), q = u => [R1(p.x + c * u), R1(p.z + s * u), p.y]; lay('Hook Strip', 'keysMotel', 20, q(-265), q(265)); }

// ------------------------------------------------------------------ places
const site = (k, name, x, z, o = {}) => { SITES[k] = { name, x: R1(x), z: R1(z), y: R1(o.y ?? groundY(x, z)), ...o }; };
site('downtown', 'Mercado Central', 4200, -1500); site('strip', 'Crescent Strip', ...warp(3000, -1400)); site('port', 'Puerto Gris', 3300, 170, { berth: [3300, 330], yaw: 0 }); site('marina', 'Marea Marina', 4135, 250, { basin: [4135, 370] }); site('park', 'Laguna Park', 3825, -665, { pond: { rx: 95, rz: 55 } });
site('airport', 'San Marea Airfield', 5254, -850); site('mirador', 'El Mirador', HILL.x, HILL.z); site('cityLight', 'Breakwater Light', 3778, 596);
const hs = (k, name, s, t, o) => { const p = hookPoint(s, t); site(k, name, p[0], p[1], { yaw: Math.atan2(p[3], p[2]), ...o }); };
hs('hookTown', 'Coral Hook', 1655, 0); hs('waterTower', 'Coral Hook water tower', 1700, -44); hs('hookMarina', 'Hook Marina', 1610, -190); hs('baitShop', 'Low Tide Bait', 1520, -160); hs('boatRamp', 'Town ramp', 1840, -172, { ramp: true }); hs('motel', 'Pelican Motel', 700, -40); hs('gas', 'Mile Seven Gas', 595, -38); hs('trailers', 'Heron Court', 200, 50); hs('airstrip', 'Hook Strip', 800, 108); hs('lantern', 'Lantern Key docks', 2390, 84, { ramp: true });
for (const k in DISTRICTS) { let x = 0, z = 0, n = 0; for (const b of BLOCKS) if (b.zone === k) for (const p of b.poly) { x += p[0]; z += p[1]; n++; } DISTRICTS[k].centre = n ? [R1(x / n), R1(z / n)] : [0, 0]; }

// ------------------------------------------------------------------ queries
const CS = 64, grid = new Map(), key = (i, j) => i * 4096 + j;
E.forEach((e, i) => { let len = 0; const w = Math.max(e.width / 2, 8); for (let k = 1; k < e.pts.length; k++) { const a = e.pts[k - 1], b = e.pts[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let x = Math.floor((Math.min(a[0], b[0]) - w) / CS); x <= Math.floor((Math.max(a[0], b[0]) + w) / CS); x++) for (let z = Math.floor((Math.min(a[1], b[1]) - w) / CS); z <= Math.floor((Math.max(a[1], b[1]) + w) / CS); z++) { const q = key(x + 1024, z + 1024); let c = grid.get(q); if (!c) grid.set(q, c = []); c.push([i, k, len, L]); } len += L; } e.length = R1(len); });
function look(x, z, max, filter) {
  let best = null, bd = max; const R = Math.ceil(max / CS), ci = Math.floor(x / CS) + 1024, cj = Math.floor(z / CS) + 1024;
  for (let r = 0; r <= R; r++) { if (best && bd < (r - 1) * CS) break; for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j += Math.abs(i) === r ? 1 : 2 * r) { const c = grid.get(key(ci + i, cj + j)); if (c) for (const [n, k, s, L] of c) { const e = E[n]; if (filter && !filter(e)) continue; const a = e.pts[k - 1], b = e.pts[k], dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, t = clamp((x - a[0]) * dx + (z - a[1]) * dz, 0, L), px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; best = { edge: e, index: n, t: s + t, side: (z - pz) * dx - (x - px) * dz, y: lerp(a[2], b[2], t / L), dir: [dx, dz], x: px, z: pz, dist: d }; } } } }
  return best;
}
export const nearestRoad = (x, z, max = 400, filter = null) => look(x, z, max, filter);
const small = e => e.width < 40;
export const roadAt = (x, z) => { const h = look(x, z, 9, small), g = h && h.dist <= h.edge.width / 2 ? h : look(x, z, 23); return g && g.dist <= g.edge.width / 2 ? g : null; };
const inside = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > z) !== (P[j][1] > z) && x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; }, BG = new Map();
BLOCKS.forEach((b, i) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of b.poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } for (let x = Math.floor(x0 / CS); x <= Math.floor(x1 / CS); x++) for (let z = Math.floor(z0 / CS); z <= Math.floor(z1 / CS); z++) { const q = key(x + 1024, z + 1024); let c = BG.get(q); if (!c) BG.set(q, c = []); c.push(i); } });
export const blockAt = (x, z) => { for (const i of BG.get(key(Math.floor(x / CS) + 1024, Math.floor(z / CS) + 1024)) || []) if (inside(BLOCKS[i].poly, x, z)) return BLOCKS[i]; return null; };
/** 1 where the city builds (roads and blocks), fading to 0 on open land */
export function urban(x, z) { if (blockAt(x, z)) return 1; const h = look(x, z, 40, e => e.kind !== 'bridge'); return h ? 1 - sstep(0, 1, (h.dist - h.edge.width / 2 - 2.5) / 9) : 0; }
