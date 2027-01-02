// Analytic hull forms. Pure JS, no three import: used by the voxel blueprints AND by the visible meshes.
// Vessel frame: +x bow, +y up (0 = keel), +z starboard.
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export function hash1(n) { n = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35); n ^= n >>> 16; return (n >>> 0) / 4294967296; }
export function rng(seed) { let s = seed | 0; return () => hash1(s = (s + 0x6d2b79f5) | 0); }

// Generic displacement hull. o: {beam, bilge, bow(y), stern(y), entry(y), run(y), qEntry(y), qRun(y), flat, skeg, transom(y)}
export function displacementForm(o) {
  const B = o.beam / 2, R = o.bilge;
  return (x, y) => {
    const xb = o.bow(y), xs = o.stern(y);
    if (x >= xb || x <= xs || y < 0) return 0;
    const u = Math.min(1, (xb - x) / o.entry(y)), v = Math.min(1, (x - xs) / o.run(y));
    const f = Math.pow(1 - Math.pow(1 - u, o.pEntry || 2.2), o.qEntry(y));
    const tr = o.transom ? o.transom(y) : 0;
    const a = tr + (1 - tr) * Math.pow(1 - Math.pow(1 - v, o.pRun || 2.2), o.qRun(y));
    let m = 1; if (y < R) { const t = 1 - y / R; m = 1 - (R / B) * (1 - Math.sqrt(Math.max(0, 1 - t * t))); }
    if (o.rise) m = Math.min(m, m * (1 - o.rise * Math.max(0, 1 - y / (R * 1.6))));
    const min = o.skeg ? Math.min(o.skeg, (xb - x) * 0.6, (x - xs) * 0.6) : 0;
    return Math.max(B * f * a * m, min);
  };
}

/* ------------------------------------------------------------------ RMS Titanic */
// Deck floors above keel at midships (m). Hull depth, bulkheads and compartment lengths follow the 1912 British inquiry
// (compartment lengths in feet: 46 45 51 51 54 57 57 57 60 36 69 57 63 54 57 36); deck heights are rounded to 3 m.
export const T = {
  L: 269, bow: 134.5, stern: -134.5, B: 28.2, draft: 10.5,
  Y: { tank: 2, orlop: 5, G: 8, F: 11, E: 14, D: 17, C: 20, B: 23, A: 26, boat: 29, house: 32 },
  bulk: [46, 91, 142, 193, 247, 304, 361, 418, 478, 514, 583, 640, 703, 757, 814].map(f => 133.2 - f * 0.3048),
  bulkTop: ['C', 'D', 'E', 'E', 'E', 'E', 'E', 'E', 'E', 'D', 'D', 'D', 'D', 'D', 'D'], // deck reached, bow to stern
  comp: ['Forepeak', 'Hold 1', 'Hold 2', 'Hold 3', 'Boiler room 6', 'Boiler room 5', 'Boiler room 4', 'Boiler room 3', 'Boiler room 2', 'Boiler room 1', 'Engine room', 'Turbine room', 'Dynamo room', 'Hold 5', 'Hold 6', 'Aft peak'],
  funnelX: [59.5, 23.5, -12.5, -48.5], funnelTop: 53.2, rake: 0.13, funnelR: [3.75, 2.9],
  mastX: [109, -92], mastTop: 70,
  fc: 97, wellF: 85, mid: [-97, 85], poop: -105, Bx: [-96, 82], Ax: [-79, 79.5], boatX: [-73, 78.5],
};
T.sheer = x => x > 10 ? 3.2 * Math.pow((x - 10) / 124.5, 2.1) : x < -10 ? 1.7 * Math.pow((-x - 10) / 124.5, 2.1) : 0;
T.ramp = y => smooth(4, 17, y);
T.deckY = (y0, x) => y0 + T.sheer(x) * T.ramp(y0);
T.bowX = y => 134.5 - 1.25 * clamp((23 - y) / 14, 0, 1) - (y < 4.5 ? 5.5 * Math.pow(1 - y / 4.5, 2.2) : 0);
T.sternX = y => y >= 20 ? -134.5 : y > 10.2 ? -124.8 - 9.7 * Math.pow((y - 10.2) / 9.8, 0.62) : -120.2 - 4.6 * smooth(6.6, 8.2, y); // propeller aperture below y=7
T.hb = displacementForm({
  beam: T.B, bilge: 3.4, bow: T.bowX, stern: T.sternX, pEntry: 2.1, pRun: 2.3,
  entry: y => lerp(98, 66, smooth(6, 24, y)), run: y => lerp(104, 46, smooth(6, 20, y)),
  qEntry: y => lerp(1.45, 0.86, smooth(1, 24, y)), qRun: y => lerp(2.4, 0.62, smooth(2, 19, y)), rise: 0.03, skeg: 0.32,
});
// Hull plus erections; returns 0 outside, 1 hull, 2 erection above C deck
T.top = x => T.deckY(T.Y.C, x);
T.houseHW = 5.6; // boat deck house half width
T.houses = [[52, 76.5, 6.4], [29, 49, 5.2], [-7, 18, 5.6], [-31, -18, 5.4], [-44, -34, 4.6], [-70, -53, 5.8]];
T.region = (x, y, z) => {
  const az = Math.abs(z), h = T.hb(x, y), s = T.sheer(x), Y = T.Y;
  if (y < Y.C + s) return az < h ? 1 : 0;
  if (y < Y.B + s) return az < h && (x > T.fc || (x < T.mid[1] && x > T.mid[0]) || x < T.poop) ? 2 : 0;
  if (y < Y.A + s) return az < h && x > T.Bx[0] && x < T.Bx[1] ? 2 : 0;
  if (y < Y.boat + s) return x > T.Ax[0] && x < T.Ax[1] && (az < h - 3.7 || (y > Y.boat + s - 1 && az < h)) ? 2 : 0;
  if (y < Y.house + s) { for (const b of T.houses) if (x > b[0] && x < b[1] && az < b[2]) return 2; }
  return 0;
};

/* ------------------------------------------------------------------ Freighter, 140 m geared container feeder */
export const F = {
  L: 140, B: 22, D: 12, draft: 7.6, bow: 70, stern: -70,
  bulk: [62, 42, 21, 0, -21, -42, -62], holds: [[23, 41], [2, 20], [-19, -1], [-40, -22]], houseX: [-60, -46], fc: 57, craneX: [21.5, -20.5],
  Y: { tank: 2, deck: 12, fc: 15 },
};
F.sheer = x => x > 40 ? 1.6 * Math.pow((x - 40) / 30, 2) : 0;
F.bowX = y => { const bulb = y < 7 ? 4.2 * Math.sqrt(Math.max(0, 1 - Math.pow((y - 3.2) / 3.6, 2))) : 0; return 62.5 + bulb + 7.5 * Math.pow(clamp((y - 5) / 11, 0, 1), 1.15); };
F.sternX = y => y > 7 ? -66.5 - 3.5 * smooth(7, 10, y) : -60 - 6.5 * smooth(3.5, 7, y);
F.hb = (() => {
  const base = displacementForm({ beam: 22, bilge: 2.2, bow: y => 62.5 + 7.5 * Math.pow(clamp((y - 5) / 11, 0, 1), 1.15), stern: F.sternX, pEntry: 2.6, pRun: 2.2,
    entry: y => lerp(38, 25, smooth(5, 14, y)), run: y => lerp(46, 16, smooth(3, 10, y)), qEntry: y => lerp(1.25, 0.72, smooth(2, 14, y)), qRun: y => lerp(2.0, 0.6, smooth(2, 9, y)),
    transom: y => 0.72 * smooth(6.5, 9.5, y), skeg: 0.3 });
  return (x, y) => { let h = base(x, y); if (x > 52 && y < 7) { const e = 1 - Math.pow((y - 3.2) / 3.4, 2) - Math.pow(Math.max(0, x - 58) / 8.7, 2); if (e > 0) h = Math.max(h, 2.1 * Math.sqrt(e) * smooth(52, 58, x)); } return h; };
})();
F.region = (x, y, z) => {
  const az = Math.abs(z), s = F.sheer(x);
  if (y < 12 + s) return az < F.hb(x, y) ? 1 : 0;
  if (x > F.fc && y < 14.6 + s) return az < F.hb(x, y) ? 1 : 0;
  if (x > F.houseX[0] && x < F.houseX[1] && y < 30) return az < (y < 27 ? 8.6 : 7.5) ? 2 : 0;
  if (x > -45.5 + 1 && x < 45) for (const h of F.holds) if (x > h[0] && x < h[1] && y < 14 && az < 8.6) return 1;
  return 0;
};
// container stacks on deck: {x,y,z centre, sx,sy,sz, c colour index}
F.stacks = (() => {
  const out = [], r = rng(77);
  F.holds.forEach((h, hi) => { const cx = [(h[0] + h[1]) / 2 - 3.15, (h[0] + h[1]) / 2 + 3.15]; // 20 ft units
    for (const x of cx) { const base = [3, 2, 4, 3][hi]; for (let r1 = 0; r1 < 7; r1++) { const n = Math.max(1, base - (r() < 0.35 ? 1 : 0)); for (let t = 0; t < n; t++) out.push({ x, y: 14.15 + 1.3 + t * 2.6, z: (r1 - 3) * 2.5, sx: 6.06, sy: 2.55, sz: 2.42, c: Math.floor(r() * 9) }); } } });
  return out;
})();

/* ------------------------------------------------------------------ Harbour tug, 28 m */
export const G = { L: 28, B: 9, D: 4.6, draft: 3.1, bow: 14, stern: -14, bulk: [9, 2.5, -5, -10], houseX: [-1.5, 7.5], wheelX: [1.8, 6.4] };
G.sheer = x => x > 0 ? 1.7 * Math.pow(x / 14, 2) : 0.35 * Math.pow(-x / 14, 2);
G.bowX = y => 12.2 + 1.8 * clamp((y - 0.5) / 4.5, 0, 1) - (y < 1.2 ? 2.4 * Math.pow(1 - y / 1.2, 2) : 0);
G.sternX = y => y > 2.4 ? -13.2 - 0.8 * smooth(2.4, 3.6, y) : -10.2 - 3 * smooth(1.2, 2.4, y);
G.hb = displacementForm({ beam: 9, bilge: 1.5, bow: G.bowX, stern: G.sternX, pEntry: 2.3, pRun: 2.2, entry: y => lerp(13, 9, smooth(1, 5, y)), run: y => lerp(13, 5.5, smooth(1, 3.6, y)),
  qEntry: y => lerp(1.1, 0.62, smooth(0.5, 5, y)), qRun: y => lerp(1.9, 0.5, smooth(0.5, 3.4, y)), rise: 0.12, skeg: 0.2 });
G.region = (x, y, z) => {
  const az = Math.abs(z), s = G.sheer(x);
  if (y < 4.6 + s) return az < G.hb(x, y) ? 1 : 0;
  if (x > G.houseX[0] && x < G.houseX[1] && y < 7.6) return az < 2.9 - (x > 5 ? (x - 5) * 0.35 : 0) ? 2 : 0;
  if (x > G.wheelX[0] && x < G.wheelX[1] && y < 10.4) return az < 2.1 ? 2 : 0;
  return 0;
};

/* ------------------------------------------------------------------ Deck barge, 60 m */
export const P = { L: 60, B: 16, D: 4.5, draft: 2.4, bulk: [22.5, 11.25, 0, -11.25, -22.5] };
P.end = y => 30 - (y < 2.6 ? 5.5 * Math.pow(1 - y / 2.6, 1.4) : 0);
P.hb = (x, y) => y < 0 || Math.abs(x) >= P.end(y) ? 0 : 8 - (y < 0.5 ? 0.5 - Math.sqrt(Math.max(0, 0.25 - (0.5 - y) ** 2)) : 0);
P.pile = (x, z) => { // aggregate heap height above deck
  const a = 3.6 - 0.62 * Math.hypot((x - 9) * 0.5, z * 0.93), b = 3.0 - 0.62 * Math.hypot((x + 5) * 0.62, z * 0.9);
  const n = 0.16 * Math.sin(x * 1.7 + z) + 0.13 * Math.sin(z * 2.3 - x * 0.6) + 0.07 * Math.sin(x * 4.1) * Math.cos(z * 3.7);
  return Math.max(0, Math.max(a, b) + n * Math.min(1, Math.max(a, b)));
};
P.region = (x, y, z) => y < 4.5 && Math.abs(z) < P.hb(x, y) ? 1 : 0;

/* ------------------------------------------------------------------ 10 m centre-console speedboat (deep V, hard chine) */
export const S = { L: 9.6, B: 3.1, draft: 0.62, bow: 4.9, stern: -4.3, floor: 0.78 };
const sp = x => clamp((x + 4.3) / 9.2, 0, 1);                                   // 0 transom .. 1 stem
S.keelY = x => { const t = clamp((x - 0.6) / 4.3, 0, 1); return 0.7 * Math.pow(t, 2.6) + 1.14 * Math.pow(t, 9); };
S.chineY = x => 0.42 + 0.5 * Math.pow(sp(x), 2.6) + 0.95 * Math.pow(sp(x), 13);
S.sheerY = x => 1.5 + 0.42 * Math.pow(sp(x), 1.8);
S.chineB = x => 1.24 * Math.pow(1 - Math.pow(sp(x), 3.4), 0.72);
S.sheerB = x => 1.5 * Math.pow(1 - Math.pow(sp(x), 4.6), 0.58) * (0.955 + 0.045 * Math.sin(sp(x) * 2.6));
S.hb = (x, y) => {
  if (x <= S.stern || x >= S.bow) return 0;
  const k = S.keelY(x), c = S.chineY(x), s = S.sheerY(x); if (y < k) return 0;
  if (y < c) return S.chineB(x) * Math.pow((y - k) / Math.max(1e-3, c - k), 0.92);
  const t = clamp((y - c) / (s - c), 0, 1); return lerp(S.chineB(x), S.sheerB(x), Math.pow(t, 0.75)); // flared topsides
};
S.region = (x, y, z) => y < S.sheerY(x) && Math.abs(z) < S.hb(x, y) ? 1 : 0;
S.cockpit = (x, z) => x > -3.35 && x < 3.4 && Math.abs(z) < S.sheerB(x) - 0.24;  // open well above the sole

/* ------------------------------------------------------------------ Iceberg */
function n3(x, y, z, s) { // value noise
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let a = x - X, b = y - Y, c = z - Z; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c);
  const h = (i, j, k) => hash1(Math.imul(X + i, 73856093) ^ Math.imul(Y + j, 19349663) ^ Math.imul(Z + k, 83492791) ^ s);
  const l = (p, q, t) => p + (q - p) * t;
  return l(l(l(h(0, 0, 0), h(1, 0, 0), a), l(h(0, 1, 0), h(1, 1, 0), a), b), l(l(h(0, 0, 1), h(1, 0, 1), a), l(h(0, 1, 1), h(1, 1, 1), a), b), c);
}
export function icebergSdf(seed = 1) { // approx signed distance, metres, + inside. y=0 is the bottom, WL is near y=54
  const R = rng(seed * 977 + 5), blobs = [];
  const pk = 2 + Math.floor(R() * 2), rot = R() * 6.28;
  blobs.push([0, 27, 0, 45, 31, 39]);
  for (let i = 0; i < pk; i++) { const a = rot + i * 6.28 / pk + (R() - 0.5), d = i ? 13 + R() * 9 : 5; blobs.push([Math.cos(a) * d * 1.25, 49 + R() * 4, Math.sin(a) * d * 0.9, 24 - i * 4 + R() * 6, (i ? 20 : 41) + R() * 9, 19 - i * 3 + R() * 5]); }
  const planes = []; for (let i = 0; i < 17; i++) { const a = rot + i * 2.4 + R(), up = R() * R() * 1.5; const l = Math.hypot(1, up); planes.push([Math.cos(a) / l, up / l, Math.sin(a) / l, 17 + up * 9 + R() * 12]); }
  return (x, y, z) => {
    let k = 0; for (const b of blobs) { const dx = (x - b[0]) / b[3], dy = (y - b[1]) / b[4], dz = (z - b[2]) / b[5]; const r = Math.sqrt(dx * dx + dy * dy + dz * dz); k += Math.exp(-7 * (r - 1)); }
    let d = Math.log(k + 1e-9) / 7 * 17;
    const w = smooth(50, 56, y);                                             // sheared faces only above water
    if (w > 0) for (const p of planes) { const q = p[3] - ((x * p[0]) + (y - 54) * p[1] + z * p[2]); if (q < d + 3) d = lerp(d, Math.min(d, q), w); }
    d += (n3(x * 0.055, y * 0.055, z * 0.055, seed) - 0.5) * 12 + (n3(x * 0.15, y * 0.11, z * 0.15, seed + 7) - 0.5) * 3.4 - Math.abs(n3(x * 0.23 + y * .1, y * 0.2, z * 0.23, seed + 11) - 0.5) * 4.4 + (Math.abs((y * .16 + n3(x * .04, y * .02, z * .04, seed + 5) * 4) % 1 - .5) - .25) * 1.6;
    const ridge = Math.abs(n3(x * 0.1 + 9, y * 0.045, z * 0.1, seed + 3) - 0.5) * 2; d -= Math.pow(1 - ridge, 5) * 2.6 * w; // melt gullies
    d -= Math.exp(-Math.pow((y - 54.6) / 1.5, 2)) * 1.7;                       // waterline notch
    return Math.min(d, y - 0.5);
  };
}

export const SHAPES = { liner: T, freighter: F, tug: G, barge: P, speedboat: S };

// For every cell: index of the nearest solid voxel of the intact blueprint (city-block BFS). Lets thin parts, rails, rigging and
// room air inherit integrity/ownership from the structure that carries them.
// Parts that reach out beyond the voxels (booms, aerials, rails) follow their own mesh back to what carries them (occ, from meshCells), not
// down through the air to whatever deck lies below: when the mast goes, the boom goes.
export function meshCells(g, bp) {
  const { nx, ny, nz, cell: c, origin: O } = bp, occ = new Uint8Array(nx * ny * nz), P = g.position, ix = g.index, E = g.exterior ?? ix.length, h = 1 / c, put = (x, y, z) => { const i = (x - O[0]) * h | 0, j = (y - O[1]) * h | 0, k = (z - O[2]) * h | 0; if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) occ[i + nx * (j + ny * k)] = 1; };
  for (let t = 0; t < E; t += 3) for (let e = 0; e < 3; e++) { const a = ix[t + e] * 3, b = ix[t + (e + 1) % 3] * 3, dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2], n = Math.min(400, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) * h * 2)); if (g.info[ix[t + e] * 4] === 16) continue; for (let s = 0; s <= n; s++) { const f = n ? s / n : 0; put(P[a] + dx * f, P[a + 1] + dy * f, P[a + 2] + dz * f); } } // (16: rigging holds nothing up)
  return occ;
}
/** What the drawn parts fill of the empty cells: 1 a free-standing part (rail, chair, slide, boat, balcony ...), 2 plating that stands a little proud of its own cells and must stay. For V.swept. */
export function partCells(g, bp, occ) {
  const { nx, ny, nz, cell: c, origin: O, mat, room } = bp, n = nx * ny * nz, q = new Uint8Array(n), P = g.position, ix = g.index, E = g.exterior ?? ix.length, h = 1 / c, D = [1, nx, nx * ny], S = [nx, ny, nz]; for (let v = 0; v < n; v++) if (occ[v] && !mat[v] && room[v] < 0) q[v] = 1;
  for (let t = 0; t < E; t += 3) { const m = g.info[ix[t] * 4]; if (m !== 1 && m !== 2 && m !== 3 && m !== 17) continue; const a = ix[t] * 3, b = ix[t + 1] * 3, d = ix[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2], N = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...N); if (l < .25 * c * c) continue; const e = Math.min(24, Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz)) * h * 1.5)));
    for (let i = 0; i <= e; i++) for (let j = 0; i + j <= e; j++) { const r = i / e, s = j / e, F = [(P[a] + ux * r + vx * s - O[0]) * h, (P[a + 1] + uy * r + vy * s - O[1]) * h, (P[a + 2] + uz * r + vz * s - O[2]) * h], I = F.map(Math.floor); if (I.some((k, x) => k < 0 || k >= S[x])) continue; const o = I[0] + nx * (I[1] + ny * I[2]); if (mat[o]) continue; for (let x = 0; x < 3; x++) { const k = N[x] / l; if (Math.abs(k) < .6) continue; const w = k > 0 ? -1 : 1, f = F[x] - I[x], out = w < 0 ? f : 1 - f; if (out > .04 && I[x] + w >= 0 && I[x] + w < S[x] && mat[o + w * D[x]]) q[o] = 2; } } }
  return q;
}
/** Empty cells that hold nothing but thin bars (hand rails, posts, struts): they go with the floor they stand on, not with the wall behind them. */
export function barCells(g, bp, parts) {
  const { nx, ny, nz, cell: c, origin: O } = bp, S = [nx, ny, nz], P = g.position, ix = g.index, E = g.exterior ?? ix.length, h = 1 / c, q = new Uint8Array(parts.length); for (let v = 0; v < q.length; v++) q[v] = parts[v] === 1 ? 1 : 0;
  for (let t = 0; t < E; t += 3) { const a = ix[t] * 3, b = ix[t + 1] * 3, d = ix[t + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2], cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, wx = vx - ux, wy = vy - uy, wz = vz - uz, ar = Math.sqrt(cx * cx + cy * cy + cz * cz), l = Math.sqrt(Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, wx * wx + wy * wy + wz * wz)); const m = g.info[ix[t] * 4]; if (ar < .16 * l || m === 16 || m === 11 || m === 19) continue; /* panes and towels hang on the rail, they do not hold it */ // twice the area over the longest side: how wide it is
    const n = Math.min(24, Math.max(1, Math.ceil(l * h * 1.5))); for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) { const r = i / n, s = j / n, x = Math.floor((P[a] + ux * r + vx * s - O[0]) * h), y = Math.floor((P[a + 1] + uy * r + vy * s - O[1]) * h), z = Math.floor((P[a + 2] + uz * r + vz * s - O[2]) * h); if (x >= 0 && y >= 0 && z >= 0 && x < S[0] && y < S[1] && z < S[2]) q[x + nx * (y + ny * z)] = 0; } }
  return q;
}
export function anchorMap(bp, occ = null) {
  const { nx, ny, nz, mat } = bp, n = nx * ny * nz, nxy = nx * ny, a = new Int32Array(n).fill(-1), q = new Int32Array(n); let h = 0, t = 0;
  for (let c = 0; c < n; c++) if (mat[c]) { a[c] = c; q[t++] = c; }
  if (occ) { // first ring round the structure in the usual way, then along the parts themselves, corner to corner
    const ring = t; for (let e = 0; e < ring; e++) { const c = q[e], i = c % nx, j = ((c / nx) | 0) % ny, k = (c / nxy) | 0; let d; if (j + 1 < ny && a[d = c + nx] < 0) { a[d] = c; q[t++] = d; } if (i > 0 && a[d = c - 1] < 0) { a[d] = c; q[t++] = d; } if (i + 1 < nx && a[d = c + 1] < 0) { a[d] = c; q[t++] = d; } if (k > 0 && a[d = c - nxy] < 0) { a[d] = c; q[t++] = d; } if (k + 1 < nz && a[d = c + nxy] < 0) { a[d] = c; q[t++] = d; } if (j > 0 && a[d = c - nx] < 0) { a[d] = c; q[t++] = d; } }
    for (let e = ring; e < t; e++) { const c = q[e]; if (!occ[c]) continue; const v = a[c], i = c % nx, j = ((c / nx) | 0) % ny, k = (c / nxy) | 0; for (let dk = -1; dk < 2; dk++) for (let dj = 1; dj > -2; dj--) for (let di = -1; di < 2; di++) { const x = i + di, y = j + dj, z = k + dk; if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue; const d = x + nx * (y + ny * z); if (a[d] < 0 && occ[d]) { a[d] = v; q[t++] = d; } } }
  }
  while (h < t) {
    const c = q[h++], v = a[c], i = c % nx, j = ((c / nx) | 0) % ny, k = (c / nxy) | 0; let d;
    if (j + 1 < ny && a[d = c + nx] < 0) { a[d] = v; q[t++] = d; } // floors first: furniture hangs on to the deck below
    if (i > 0 && a[d = c - 1] < 0) { a[d] = v; q[t++] = d; } if (i + 1 < nx && a[d = c + 1] < 0) { a[d] = v; q[t++] = d; }
    if (k > 0 && a[d = c - nxy] < 0) { a[d] = v; q[t++] = d; } if (k + 1 < nz && a[d = c + nxy] < 0) { a[d] = v; q[t++] = d; }
    if (j > 0 && a[d = c - nx] < 0) { a[d] = v; q[t++] = d; }
  }
  return a;
}
