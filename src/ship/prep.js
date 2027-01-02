// Everything about a kind of ship that can be worked out without three.js: draw chunks, plate bins, far cells, panes, dry volumes, loose crates.
// Runs in the worker (lifeWarm.js) while you play; a ship nobody prepared runs it at once.
import { M, Mesher } from './mesher.js';
import { deckUnder } from '../sim/cargo.js';
import { SHAPES, anchorMap, meshCells, partCells, barCells } from './hull.js';
import { columns } from '../sim/flood.js';
import { wireTable } from './wireTable.js';
export const NEAR = 5, BIN = 5; // cells an anchor may lie away; cells per bin of torn plating
export const SUB = 8; const CHUNK = 34; export const SMALL = [.15, .35]; // chunk length in metres; triangle size (m) of the detail class, outside / inside
const TANK = /tank|void|bottom|bunker|ballast|cofferdam|peak/i, rnd = n => { const x = Math.sin(n * 12.9898) * 43758.547; return x - Math.floor(x); };
const PLATE = new Uint8Array(32); for (const k of [M.HULL, M.WHITE, M.WOOD, M.FLOOR, M.MACH, M.DECK, M.GEL, M.CORR, M.CABIN]) PLATE[k] = 1;

export function prepare(g, bp) {
  const occ = g.ice ? null : meshCells(g, bp); g.anchor ||= deckUnder(bp, anchorMap(bp, occ)); if (occ) { g.parts = partCells(g, bp, occ); const B = barCells(g, bp, g.parts), A = g.anchor, { nx, ny, nz } = bp; for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0, v = nx * (j + ny * k); i < nx; i++, v++) if (B[v] && g.parts[v - nx] === 1) A[v] = A[v - nx]; } /* a hand rail goes with the balcony floor it stands on */ g.dry = dryTables(bp);
  if (!g.ice) {
    if (bp.rooms.length) { fixtureList(g, bp); g.fixGeo = fixtureMesh(g.fixtures); } // takes the crates out of the index: before it is sorted
    g.rig = wireTable(g, bp); g.wires = g.spans = null; chunkIndex(g, bp); g.bins = plateBins(g, bp); g.far = farCells(g, bp); panes(g, bp);
  }
  g.ready = true; return g;
}
function farCells(g, bp) { // cells the mesh actually samples whose anchor sits far away: refreshed separately from the dirty box
  const { nx, ny, nz } = bp, nxy = nx * ny, n = nxy * nz, used = new Uint8Array(n), far = []; for (let i = 0; i < g.nv; i++) used[g.vertCell[i]] = 1;
  for (let c = 0; c < n; c++) { if (!used[c]) continue; const a = g.anchor[c]; if (Math.abs(c % nx - a % nx) > NEAR || Math.abs(((c / nx) | 0) % ny - ((a / nx) | 0) % ny) > NEAR || Math.abs(((c / nxy) | 0) - ((a / nxy) | 0)) > NEAR) far.push(c); } return Int32Array.from(far);
}
function panes(g, bp) { // window panes by dent cell, for shattering: paneV[paneS[cell] .. paneS[cell + 1]]
  const L = g.panes ||= new Uint32Array(0), da = Math.ceil(bp.nx / 2), db = Math.ceil(bp.ny / 2), dc = Math.ceil(bp.nz / 2), c2 = bp.cell * 2, P = g.position, S = g.paneS = new Uint32Array(da * db * dc + 1), at = new Int32Array(L.length);
  L.forEach((v, i) => { const q = v * 3, f = (a, n) => Math.max(0, Math.min(n - 1, Math.floor(((P[q + a] + P[q + 6 + a]) / 2 - bp.origin[a]) / c2))); S[(at[i] = f(0, da) + da * (f(1, db) + db * f(2, dc))) + 1]++; });
  for (let i = 1; i < S.length; i++) S[i] += S[i - 1]; const k = S.slice(), V = g.paneV = new Uint32Array(L.length); L.forEach((v, i) => { V[k[at[i]]++] = v; });
}
// Index order: exterior chunk 0 (large, small), chunk 1, ... then the interior in the same way. Every chunk is one culled draw; small triangles are left out once they are below half a pixel.
function chunkIndex(g, bp) {
  const ix = g.index, P = g.position, nt = ix.length / 3, L = bp.nx * bp.cell, nc = Math.max(1, Math.min(14, Math.round(L / CHUNK))), key = new Uint16Array(nt), cnt = new Uint32Array(nc * 4 * SUB + 1), box = new Float32Array(nc * 2 * 6);
  for (let i = 0; i < box.length; i += 6) { box[i] = box[i + 1] = box[i + 2] = 1e9; box[i + 3] = box[i + 4] = box[i + 5] = -1e9; }
  for (let t = 0; t < nt; t++) { const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3, inner = t * 3 >= g.exterior ? 1 : 0, x = (P[a] + P[b] + P[c]) / 3, ch = Math.max(0, Math.min(nc - 1, Math.floor((x - bp.origin[0]) / L * nc))), ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], ar = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx), small = ar < SMALL[inner] ** 2 && Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz) < (SMALL[inner] * 3) ** 2 && g.info[ix[t * 3] * 4] !== M.WIRE ? 1 : 0; const sx = inner ? Math.max(0, Math.min(SUB - 1, Math.floor(((x - bp.origin[0]) / L * nc - ch) * SUB))) : 0, k = key[t] = ((inner * nc + ch) * 2 + small) * SUB + sx; cnt[k + 1]++;
    const q = (inner * nc + ch) * 6; for (const p of [a, b, c]) for (let e = 0; e < 3; e++) { const v = P[p + e]; if (v < box[q + e]) box[q + e] = v; if (v > box[q + 3 + e]) box[q + 3 + e] = v; } }
  for (let k = 0; k < nc * 4 * SUB; k++) cnt[k + 1] += cnt[k]; const at = cnt.slice(), out = new Uint32Array(ix.length); for (let t = 0; t < nt; t++) { const q = at[key[t]]++ * 3; out[q] = ix[t * 3]; out[q + 1] = ix[t * 3 + 1]; out[q + 2] = ix[t * 3 + 2]; }
  g.index = out; g.nc = nc; g.chunks = []; for (let k = 0; k < nc * 2; k++) { const q = k * 6, c0 = k * 2 * SUB, n = cnt[c0 + 2 * SUB] - cnt[c0]; g.chunks.push({ k, x0: (box[q] - bp.origin[0]) / bp.cell, x1: (box[q + 3] - bp.origin[0]) / bp.cell, inner: k >= nc, c: k % nc, start: cnt[c0] * 3, large: (cnt[c0 + SUB] - cnt[c0]) * 3, sub: k >= nc ? Array.from(cnt.subarray(c0, c0 + 2 * SUB + 1), v => v * 3) : null, /* interior: where each of its SUB slices along the ship begins, large then small triangles */ count: n * 3, ball: n ? [(box[q] + box[q + 3]) / 2, (box[q + 1] + box[q + 4]) / 2, (box[q + 2] + box[q + 5]) / 2, Math.hypot(box[q + 3] - box[q], box[q + 4] - box[q + 1], box[q + 5] - box[q + 2]) / 2] : null }); }
}
function plateBins(g, bp) { // triangles of plate-like surfaces sorted into x bins
  const nb = Math.ceil(bp.nx / BIN), ix = g.index, id = g.info, vc = g.vertCell, nx = bp.nx, cnt = new Uint32Array(nb + 1), lim = (3.2 * Math.max(1, bp.cell)) ** 2, P = g.position;
  const D2 = (p, q) => (P[p * 3] - P[q * 3]) ** 2 + (P[p * 3 + 1] - P[q * 3 + 1]) ** 2 + (P[p * 3 + 2] - P[q * 3 + 2]) ** 2;
  const ok = t => { const a = ix[t]; if (!PLATE[id[a * 4]] || id[a * 4 + 3]) return false; const b = ix[t + 1], c = ix[t + 2], m = Math.max(D2(a, b), D2(b, c), D2(c, a)); return m < lim * 4 && m > (.3 * bp.cell) ** 2; };
  const keep = new Uint8Array(ix.length / 3); for (let t = 0; t < ix.length; t += 3) if (ok(t)) { keep[t / 3] = 1; cnt[((vc[ix[t]] % nx) / BIN | 0) + 1]++; }
  for (let b = 0; b < nb; b++) cnt[b + 1] += cnt[b]; const at = cnt.slice(), tris = new Uint32Array(cnt[nb]); for (let t = 0; t < ix.length; t += 3) if (keep[t / 3]) tris[at[(vc[ix[t]] % nx) / BIN | 0]++] = t; return { start: cnt, tris, nb };
}
// Dry volumes: above 0.5 where the sea must not be drawn. Shared by all ships of a kind.
function dryTables(bp) {
    const S = SHAPES[bp.kind], D = {}; if (!bp.rooms.length) return null; const c = bp.cell, sx = D.sx = bp.nx > 200 ? 2 : 1, top = bp.rooms.reduce((a, r) => Math.max(a, r.max[1] + 2), 0), nyMax = Math.min(bp.ny, Math.ceil(33 / c), top), nx = Math.ceil(bp.nx / sx), ny = nyMax, nz = bp.nz, o = bp.origin;
    // smooth envelope half-width table (x,y), then linear distance to it: the 0.5 isosurface sits just inside the plating
    const HW = D.hw = new Float32Array(nx * ny), Bm = -o[2]; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = o[0] + (i + .5) * sx * c, y = o[1] + (j + .5) * c; let a = 0, b = Bm; if (S && S.region(x, y, 0.01)) { for (let t = 0; t < 11; t++) { const m = (a + b) / 2; S.region(x, y, m) ? a = m : b = m; } } HW[i + nx * j] = a || -9; }
    const n = nx * ny * nz, base = D.base = new Uint8Array(n), cellOf = D.cell = new Int32Array(n), rm = D.room = new Int16Array(n).fill(-1), inset = -.13; D.n = [nx, ny, nz]; D.odd = !S || bp.rooms.some(R => { const y = o[1] + ((R.min[1] + R.max[1]) / 2 + .5) * c, x = o[0] + ((R.min[0] + R.max[0]) / 2 + .5) * c; return !S.region(x, y, .01); }); if (D.odd) HW.fill(1e3); // several hulls or legs: no single half width, use the voxels
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = i + nx * (j + ny * k), z = Math.abs(o[2] + (k + .5) * c), h = HW[i + nx * j]; const ci = Math.min(bp.nx - 1, i * sx), v = ci + bp.nx * (j + bp.ny * k); base[q] = D.odd ? (bp.room[v] >= 0 ? 255 : bp.mat[v] ? 120 : 0) : Math.round(255 * Math.min(1, Math.max(0, .5 + (h - inset - z) / (2 * c)))); cellOf[q] = v; if (!base[q]) continue;
      let r = bp.room[v]; if (r < 0) { let best = 99; for (let dk = -2; dk <= 2; dk++) for (let dj = -2; dj <= 1; dj++) for (let di = -2; di <= 2; di++) { const a = ci + di, b = j + dj, e = k + dk; if (a < 0 || b < 0 || e < 0 || a >= bp.nx || b >= bp.ny || e >= bp.nz) continue; const R = bp.room[a + bp.nx * (b + bp.ny * e)]; const d = di * di + dj * dj + dk * dk; if (R >= 0 && d < best) { best = d; r = R; } } } rm[q] = r; }
    return D;
}
/** What is drawn under a point: (x, z, from, reach, half) -> height of a level floor that carries all four corners, or null over a slope, an edge or nothing. */
export function drawnFloor(g) {
    const S = 2, B = new Map(), P = g.position, I = g.index, f = v => Math.floor(v / S); for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, d = I[t + 2] * 3; if (a === b) continue; const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2], Y = Math.abs(uz * vx - ux * vz); if (Y < .03) continue; const l = Math.hypot(uy * vz - uz * vy, Y, ux * vy - uy * vx); if (Y < .25 * l) continue; const x0 = f(Math.min(P[a], P[b], P[d])), x1 = f(Math.max(P[a], P[b], P[d])), z0 = f(Math.min(P[a + 2], P[b + 2], P[d + 2])), z1 = f(Math.max(P[a + 2], P[b + 2], P[d + 2])); for (let i = x0; i <= x1; i++) for (let k = z0; k <= z1; k++) { const q = i * 8192 + k; let L = B.get(q); if (!L) B.set(q, L = []); L.push(a, b, d, Y > .985 * l ? 1 : 0); } }
    const top = (x, z, from, reach) => { const L = B.get(f(x) * 8192 + f(z)); let y = -1e9, level = 0; if (L) for (let i = 0; i < L.length; i += 4) { const a = L[i], b = L[i + 1], d = L[i + 2], x1 = P[b] - P[a], z1 = P[b + 2] - P[a + 2], x2 = P[d] - P[a], z2 = P[d + 2] - P[a + 2], D = x1 * z2 - x2 * z1; if (Math.abs(D) < 1e-7) continue; const u = x - P[a], v = z - P[a + 2], s = (u * z2 - x2 * v) / D, t = (x1 * v - u * z1) / D; if (s < 0 || t < 0 || s + t > 1) continue; const h = P[a + 1] + s * (P[b + 1] - P[a + 1]) + t * (P[d + 1] - P[a + 1]); if (h > from || h < from - reach || h <= y) continue; y = h; level = L[i + 3]; } return level ? y : null; };
    return (x, z, from, reach, h) => { let y = null; for (const [a, b] of [[0, 0], [h, h], [-h, h], [h, -h], [-h, -h]]) { const q = top(x + a, z + b, from, reach); if (q === null || y !== null && Math.abs(q - y) > .07) return null; y = y === null ? q : Math.max(y, q); } return y; };
}
function fixtureList(g, bp) { // take the crates out of the ship's mesh, add barrels and chairs where the floor is free
    const c = bp.cell, o = bp.origin, P = g.position, N = bp.nx * bp.ny, room = (x, y, z) => { const i = Math.floor((x - o[0]) / c), j = Math.floor((y - o[1]) / c), k = Math.floor((z - o[2]) / c); return i < 0 || j < 0 || k < 0 || i >= bp.nx || j >= bp.ny || k >= bp.nz ? -1 : bp.room[i + bp.nx * j + N * k]; };
    const L = g.fixtures = [], gone = new Uint8Array(g.nv), bin = new Set(), key = (x, y, z) => Math.floor(x * 2) + 2048 + 4096 * (Math.floor(z * 2) + 512 + 1024 * Math.floor(y / 2 + 8)); let any = false;
      for (let i = 0; i < g.nv; i++) { if (g.info[i * 4] !== M.CABIN || g.info[i * 4 + 1] !== 99) continue; let ok = i + 20 <= g.nv; for (let k = 0; k < 20 && ok; k++) ok = g.info[(i + k) * 4 + 1] === 99; if (!ok) break; const p = (v, a) => P[(i + v) * 3 + a], d = (a, b) => Math.hypot(p(a, 0) - p(b, 0), p(a, 1) - p(b, 1), p(a, 2) - p(b, 2)), x = (p(0, 0) + p(6, 0)) / 2, y = (p(0, 1) + p(6, 1)) / 2, z = (p(0, 2) + p(6, 2)) / 2, r = room(x, y, z); if (r >= 0 && columns(bp, r)) { L.push({ kind: 'crate', room: r, x, y, z, yaw: Math.atan2(p(0, 2) - p(1, 2), p(1, 0) - p(0, 0)), sx: d(0, 1), sy: d(0, 2), sz: d(0, 5), dens: .35 + .2 * rnd(i) }); gone.fill(1, i, i + 20); any = true; } i += 19; }
      if (any) { const I = g.index; for (let i = 0; i < I.length; i += 3) if (gone[I[i]]) I[i + 1] = I[i + 2] = I[i]; }
      for (let i = 0; i < g.nv; i++) if (g.room[i] >= 0 || g.info[i * 4] === M.CABIN) bin.add(key(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]));
      for (const [, x, y, z, , r] of g.fits || []) for (let a = -r; a <= r; a += .5) for (let b = -r; b <= r; b += .5) bin.add(key(x + a, y + .5, z + b)); // furniture stands there
      const free = (x, y, z) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (bin.has(key(x + a * .45, y, z + b * .45))) return false; for (const f of L) if (Math.abs(f.y - y) < 2 && Math.hypot(f.x - x, f.z - z) < .75 + (f.sx + f.sz) * .3) return false; return true; }, nc = L.length, floor = drawnFloor(g);
      for (let r = 0; r < bp.rooms.length && L.length < 90; r++) { const G = columns(bp, r); if (!G || bp.rooms[r].open || bp.rooms[r].content || TANK.test(bp.rooms[r].name)) continue; // no furniture in tanks
         const box = L.some((f, i) => i < nc && f.room === r), want = box ? 4 : G.n > 30 ? 2 : 1; for (let q = 0, t = 0; q < want && t < 24; t++) { const s = r * 53 + t * 7 + 3, e = Math.floor(rnd(s) * G.n); if (!G.cap[e] || G.cap[e] < 1.6) continue; const x = G.x0 + (e % G.nx + .2 + .6 * rnd(s + 1)) * G.dx, z = G.z0 + (((e / G.nx) | 0) + .2 + .6 * rnd(s + 2)) * G.dx, y0 = G.b[e], y = floor(x, z, y0 + .75, 1.25 + c, .24), bar = box ? rnd(s + 3) < .75 : rnd(s + 3) < .3; if (y === null || room(x, y0 + .5, z) !== r || !free(x, y + .5, z)) continue; L.push(bar ? { kind: 'barrel', room: r, x, y: y + .44, z, yaw: rnd(s + 4) * 6.3, sx: .58, sy: .88, sz: .58, dens: .25 + .2 * rnd(s + 5) } : { kind: 'chair', room: r, x, y: y + .44, z, yaw: rnd(s + 4) * 6.3, sx: .44, sy: .88, sz: .44, dens: .4 }); q++; } }
    return L;
}
export function fixtureMesh(L) { // all loose things of a ship as one mesh, each standing at the origin
    if (!L.length) return null; const m = new Mesher(L.length * 260), fixV = new Int32Array(L.length + 1); m.layer = 0;
    L.forEach((f, i) => { fixV[i] = m.nv; m.rm = f.room; if (f.kind === 'crate') { m.set(M.CABIN, [.36, .26, .15], { ao: .4, seed: 99 }); m.box(0, 0, 0, f.sx, f.sy, f.sz, 9); } else if (f.kind === 'barrel') { const C = [[.10, .16, .24], [.30, .09, .05], [.14, .20, .12], [.34, .28, .10]][i % 4]; m.set(M.PAINT, C, { ao: .5, seed: 30 + i % 9 }); m.cyl([0, -.44, 0], [0, .44, 0], .28, .28, 14); for (const y of [-.42, -.15, .15, .42]) m.cyl([0, y - .02, 0], [0, y + .02, 0], .295, .295, 14); }
      else { m.set(M.WOOD, [.30, .20, .12], { ao: .5, seed: 50 + i % 9 }); m.box(0, .01, 0, .44, .04, .44, 9); for (const a of [-1, 1]) { m.box(.19 * a, -.225, .19, .04, .43, .04, 9); m.box(.19 * a, -.225, -.19, .04, .43, .04, 9); m.box(.19 * a, .235, -.2, .035, .41, .035, 9); } m.box(0, .36, -.2, .42, .13, .025, 9); m.box(0, .2, -.2, .42, .05, .02, 9); } }); fixV[L.length] = m.nv;
    const n = m.nv; return { nv: n, at: fixV, pos: m.pos.slice(0, n * 3), nor: m.nor.slice(0, n * 4), uv: m.uv.slice(0, n * 2), col: m.col.slice(0, n * 4), info: m.info.slice(0, n * 4), room: Float32Array.from(m.room.subarray(0, n)), idx: m.idx[0].slice(0, m.ni[0]) };
}
