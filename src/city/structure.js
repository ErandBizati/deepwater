// A building as a structural grid. Pure JS (node tests, workers). Local frame: x 0..nx*bx, y up from the ground floor, z 0..nz*bz.
// Cell c = i + nx*(k + nz*j). slab[c]: the floor plate of the cell; col[c]: what carries the plate above it (column, core or bearing wall); wall[4c+f]: facade panel, f = 0:-x 1:+x 2:-z 3:+z.
// Level ny holds only the roof plate. body[c]: 0 stands, -1 gone or fallen away.
import { Bend } from './bend.js';
export const MATS = { // span: cells a plate reaches beyond its supports; util: how hard the undamaged members work; tough: resistance to blows; dens: tonnes per m2 of floor
  steel: { span: 3, util: .33, tough: 1.75, dens: .62 }, concrete: { span: 2, util: .4, tough: 1.25, dens: .95 },
  masonry: { span: 2, util: .46, tough: .8, dens: .85 }, wood: { span: 2, util: .4, tough: .38, dens: .28 }, shed: { span: 3, util: .34, tough: .5, dens: .16 } };
/** share of a storey's mass that a fire heats through while it lasts */
export const SOAK = { steel: .2, concrete: .35, masonry: .06, wood: .15, shed: .2 };
const hash = n => { n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d); n = Math.imul(n ^ n >>> 12, 0x297a2d39); return ((n ^ n >>> 15) >>> 0) / 4294967296; };
export class Structure {
  /** o: { nx, ny, nz, bx, by, bz, mat, seed, has?(i,j,k) -> bool (setbacks, courtyards), step: column spacing in cells, core: [i0,k0,i1,k1] | null } */
  constructor(o) {
    Object.assign(this, { step: 2, core: null, seed: 1, mat: 'concrete' }, o); const { nx, ny, nz } = this, L = nx * nz, n = this.n = L * (ny + 1); this.L = L; this.M = MATS[this.mat];
    this.slab = new Uint8Array(n); this.col = new Uint8Array(n); this.wall = new Uint8Array(n * 4); this.body = new Int8Array(n); this.kcap = new Float32Array(n); this.dist = new Float32Array(n); this.trib = new Float32Array(n); this.trib0 = new Float32Array(n); this.src = new Int32Array(n); this.load = new Float32Array(n);
    this.exists = new Uint8Array(n); this.q = new Int32Array(L * 8); this.cellMass = this.M.dens * this.bx * this.bz * 1000; this.scale = new Float32Array(ny + 1); this.bend = null;
    for (let j = 0, c = 0; j <= ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++, c++) { const room = j < ny && (!this.has || this.has(i, j, k)), under = j > 0 && (!this.has || this.has(i, j - 1, k)); this.exists[c] = room ? 2 : under ? 1 : 0; } // 2: a room, 1: only a roof plate over the room below
    this.reset();
  }
  idx(i, j, k) { return i + this.nx * (k + this.nz * j); }
  room(i, j, k) { return i >= 0 && k >= 0 && j >= 0 && i < this.nx && k < this.nz && j < this.ny && this.exists[this.idx(i, j, k)] === 2; }
  isCore(i, k) { const c = this.core; return !!c && i >= c[0] && k >= c[1] && i <= c[2] && k <= c[3]; }
  reset() {
    const { nx, ny, nz, step: s } = this; this.slab.fill(0); this.col.fill(0); this.wall.fill(0); this.body.fill(0); this.kcap.fill(0); this.hot?.fill(0); if (this.owed) for (const k in this.owed) this.owed[k].fill(0); this.clock = 0; this.dead = false; this.hurt = false; this.version = (this.version || 0) + 1; this.lost = 0; this.count = 0; this.ratio = 0;
    const bearing = this.mat === 'masonry' || this.mat === 'wood';
    for (let j = 0; j <= ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const c = this.idx(i, j, k); if (!this.exists[c]) { this.body[c] = -1; continue; } this.slab[c] = 255; this.count++; if (this.exists[c] < 2) continue;
      const f0 = !this.room(i - 1, j, k), f1 = !this.room(i + 1, j, k), f2 = !this.room(i, j, k - 1), f3 = !this.room(i, j, k + 1), W = this.wall, w = c * 4; if (f0) W[w] = 255; if (f1) W[w + 1] = 255; if (f2) W[w + 2] = 255; if (f3) W[w + 3] = 255;
      const edge = f0 || f1 || f2 || f3, corner = (f0 || f1) && (f2 || f3), grid = i % s === 0 && k % s === 0, line = edge && (f0 || f1 ? k % s === 0 : i % s === 0), a = this.isCore(i, k) ? 2.4 : bearing ? edge ? 1 : grid ? .8 : 0 : corner || line || grid ? 1 : 0;
      if (a) { this.col[c] = 255; this.kcap[c] = a; } }
    this.scale.fill(1); this.bend = null; this._flow(); (this.dist0 ||= new Float32Array(this.n)).set(this.dist); this.trib0.set(this.trib); this._sum(); for (let j = 0; j < ny; j++) { const r = this._level(j); this.scale[j] = r.max > 0 ? r.max / this.M.util : 1; } this.dirty = false;
  }
  /** Which plates still rest on something: per level the way over sound plates to the nearest live support. */
  _flow() {
    const { nx, ny, nz, L, slab, col, body, dist, src, trib, q } = this, SPAN = this.M.span + .01; dist.fill(99); trib.fill(0);
    for (let c = 0; c < L; c++) if (body[c] === 0 && slab[c]) { dist[c] = 0; src[c] = -1; }
    for (let j = 1; j <= ny; j++) { const o = j * L; let h = 0, t = 0; for (let m = 0; m < L; m++) { const c = o + m, b = c - L; if (body[c] === 0 && slab[c] && body[b] === 0 && col[b] && slab[b] && dist[b] < SPAN) { dist[c] = 0; src[c] = b; q[t++] = c; } }
      while (h < t) { const c = q[h++], m = c - o, i = m % nx, k = (m / nx) | 0, d = dist[c]; for (let f = 0; f < 4; f++) { if (f === 0 && !i || f === 1 && i === nx - 1 || f === 2 && !k || f === 3 && k === nz - 1) continue; const e = c + (f === 0 ? -1 : f === 1 ? 1 : f === 2 ? -nx : nx); if (body[e] || !slab[e]) continue; const w = d + 1 + (255 - slab[e]) / 120; if (w < dist[e] - 1e-4 && w <= SPAN && t < q.length) { dist[e] = w; src[e] = src[c]; q[t++] = e; } } }
      for (let m = 0; m < L; m++) { const c = o + m; if (dist[c] < 99) trib[src[c]]++; } }
  }
  /** Load on the members of storey j: a stiff plate on springs (weight above and its lever arm), then the share of each member's own neighbourhood. Needs _sum() first. */
  _level(j) {
    const { nx, L, col, body, slab, dist, kcap, trib, trib0, load, bx, bz } = this, A = this._A, o = j * L, N = A.N[j], cx = A.x[j], cz = A.z[j], r = this._r ||= {}; let S = 0, sx = 0, sz = 0, n = 0; r.max = r.mean = r.live = 0; r.out = false; if (!N) return r;
    const ok = c => body[c] === 0 && col[c] && slab[c] && dist[c] < 99, K = c => kcap[c] * col[c] / 255 / (1 + .35 * dist[c]);
    for (let m = 0; m < L; m++) { const c = o + m; load[c] = 0; if (!ok(c)) continue; const k = K(c); S += k; sx += k * (m % nx + .5) * bx; sz += k * (((m / nx) | 0) + .5) * bz; n++; } r.live = n; if (!S) { r.max = r.mean = 99; return r; } sx /= S; sz /= S;
    let xx = 0, zz = 0, xz = 0; for (let m = 0; m < L; m++) { const c = o + m; if (!ok(c)) continue; const k = K(c), x = (m % nx + .5) * bx - sx, z = (((m / nx) | 0) + .5) * bz - sz; xx += k * x * x; zz += k * z * z; xz += k * x * z; } xx += S * bx * bx * .12; zz += S * bz * bz * .12;
    const D = xx * zz - xz * xz, mx = N * (cx - sx), mz = N * (cz - sz), a = N / S, gx = (mx * zz - mz * xz) / D, gz = (mz * xx - mx * xz) / D, sc = this.scale[j]; let lo = 1e30;
    for (let m = 0; m < L; m++) { const c = o + m; if (!ok(c)) continue; const x = (m % nx + .5) * bx - sx, z = (((m / nx) | 0) + .5) * bz - sz, e = a + gx * x + gz * z, t = trib0[c] ? Math.min(3, trib[c] / trib0[c]) : 1, u = Math.max(0, e) / sc * (.55 + .45 * t); load[c] = u; if (u > r.max) r.max = u; if (e < lo) lo = e; }
    r.mean = a / sc; r.out = lo < -a * .6; r.cx = cx; r.cz = cz; r.sx = sx; r.sz = sz; return r;
  }
  _sum() { // weight and centre of everything standing above each storey
    const { nx, ny, L, body, slab, dist, bx, bz, cellMass } = this, A = this._A ||= { N: new Float64Array(ny + 1), x: new Float64Array(ny + 1), z: new Float64Array(ny + 1) }; let N = 0, X = 0, Z = 0;
    const off = this.bend?.off; for (let j = ny; j >= 0; j--) { const ox = off ? off[j * 2] : 0, oz = off ? off[j * 2 + 1] : 0; A.N[j] = N; A.x[j] = N ? X / N - ox : 0; A.z[j] = N ? Z / N - oz : 0; for (let m = 0, c = j * L; m < L; m++, c++) if (body[c] === 0 && slab[c] && dist[c] < 99) { N += cellMass; X += cellMass * ((m % nx + .5) * bx + ox); Z += cellMass * ((((m / nx) | 0) + .5) * bz + oz); } } return A;
  }
  /** Blow at a local point. r: reach in metres, p: 1 = an ordinary shell. Calls out(kind 'slab'|'col'|'wall', cell, face) for every part that goes. Returns how many. */
  blast(x, y, z, r, p = 1, out = null, dir = null) {
    if (this.give().push(x, y, z, r, p, dir)) this.touch();
    const { nx, ny, nz, bx, by, bz, slab, col, wall, body, M } = this, R = r * 1.6, i0 = Math.max(0, Math.floor((x - R) / bx)), i1 = Math.min(nx - 1, Math.floor((x + R) / bx)), k0 = Math.max(0, Math.floor((z - R) / bz)), k1 = Math.min(nz - 1, Math.floor((z + R) / bz)), j0 = Math.max(0, Math.floor((y - R) / by)), j1 = Math.min(ny, Math.floor((y + R) / by) + 1); let n = 0, soft = 0;
    const hit = (A, a, d, t, kind, c, f) => { if (!A[a]) return; const e = d / r, v = (p / t) * (e < 1 ? 1.5 - e : .5 * Math.max(0, 1 - (e - 1) / .6)) * (.8 + .4 * hash(a * 7 + (this.seed | 0) + kind.length)); if (v < .12) return; const h = A[a] - v * 300; if (h <= 24) { A[a] = 0; n++; out?.(kind, c, f); } else { A[a] = h; soft++; } };
    for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) { const c = this.idx(i, j, k); if (body[c]) continue; const cx = (i + .5) * bx - x, cy = j * by - y, cz = (k + .5) * bz - z, my = cy + by * .5;
      hit(slab, c, Math.hypot(Math.max(0, Math.abs(cx) - bx * .3), cy, Math.max(0, Math.abs(cz) - bz * .3)), M.tough, 'slab', c, 0); hit(col, c, Math.hypot(cx, Math.max(0, Math.abs(my) - by * .4), cz), M.tough * (this.kcap[c] > 1.5 ? 2.2 : 1.35), 'col', c, 0);
      for (let f = 0; f < 4; f++) if (wall[c * 4 + f]) hit(wall, c * 4 + f, Math.hypot(cx + (f === 0 ? -bx / 2 : f === 1 ? bx / 2 : 0), Math.max(0, Math.abs(my) - by * .3), cz + (f === 2 ? -bz / 2 : f === 3 ? bz / 2 : 0)), .55 + M.tough * .15, 'wall', c, f); }
    if (n || soft) { this.touch(); this._prune(out); } return n;
  }
  /** The displacement field, made on the first blow: a house nobody hit costs nothing. */
  give() { if (!this.bend) { this.bend = new Bend(this); this.bend.d0 = this.dist0; } return this.bend; }
  /** Local point as it lay before the house gave: what is asked about the grid is asked there. */
  back(x, y, z) { const o = this._bk ||= [0, 0, 0]; this.bend.at(x, y, z, o); o[0] = x - o[0]; o[1] = y - o[1]; o[2] = z - o[2]; return o; }
  touch() { this.dirty = true; this.hurt = true; this.version++; }
  _prune(out) { const { n, slab, col, wall, body, L } = this; for (let c = L; c < n; c++) if (body[c] === 0 && !slab[c]) { if (col[c]) { col[c] = 0; out?.('col', c, 0); } for (let f = 0; f < 4; f++) if (wall[c * 4 + f]) { wall[c * 4 + f] = 0; out?.('wall', c, f); } body[c] = -1; this.lost++; } }
  /** One round of the slow failure. dt since the last one (0.08 s is good). Returns parts that broke off: [{cells, spin:[x,z], why}], and calls out for crushed members. */
  tick(dt, out = null) {
    if (!this.dirty) return null; this.clock += dt; const { ny, L, body, slab, dist, col, load } = this, parts = []; this._prune(out); this._flow(); let moved = false;
    const loose = []; for (let c = 0; c < this.n; c++) if (body[c] === 0 && slab[c] && dist[c] > 98) loose.push(c); if (loose.length) { for (const cells of this.components(loose)) parts.push(this._hangs(cells) || { cells, spin: [0, 0], why: 'loose' }); moved = true; } for (const p of parts) this._take(p.cells);
    this._sum(); let worst = 0; const B = this.give(), T = B.tick(dt); if (B.creak) { this.creak = Math.max(this.creak || 0, B.creak); this.creakAt = B.creakAt; B.creak = 0; } for (const c of T.slabs) if (slab[c]) { slab[c] = 0; out?.('slab', c, 0); moved = true; } for (const q of T.walls) if (this.wall[q]) { this.wall[q] = 0; out?.('wall', q >> 2, q & 3); moved = true; } if (T.panes.length) (this.cracked ||= []).push(...T.panes); if (B.live) moved = true;
    for (let j = 0; j < ny; j++) { if (!this._A.N[j]) break; const r = this._level(j); if (!r.live) continue; worst = Math.max(worst, r.max);
      if (B.gives(j, r, dt)) { // the storey gives way as a whole: everything above it leaves in one piece, leaning toward the overloaded side
        const cells = []; for (let c = (j + 1) * L; c < this.n; c++) if (body[c] === 0 && slab[c]) cells.push(c); if (!cells.length) continue; const lx = r.cx - r.sx, lz = r.cz - r.sz, l = Math.hypot(lx, lz), w = Math.min(.2, l * .03 + Math.hypot(B.lean[j * 2], B.lean[j * 2 + 1])) / (l || 1); for (const g of this.components(cells)) { parts.push({ cells: g, spin: [lx * w, lz * w], why: r.out ? 'topple' : 'drop', level: j }); this._take(g); }
        for (let c = j * L; c < (j + 1) * L; c++) if (body[c] === 0 && col[c]) { col[c] = 0; out?.('col', c, 0); } moved = true; break; }
      if (B.over[j] > 0) moved = true; if (r.max > 1) { let n = Math.max(1, Math.ceil(r.live * .04)); for (let c = j * L; c < (j + 1) * L; c++) if (load[c] > 1 && col[c]) { const h = col[c] - (load[c] - 1) * 900 * dt - 6; if (h <= 30) { if (n-- <= 0) continue; col[c] = 0; out?.('col', c, 0); } else col[c] = h; moved = true; } } }
    this.ratio = worst; if (moved) this.version++; this.dirty = moved; if (parts.length) this.dead ||= this.lost > this.count * .6; return parts.length ? parts : null;
  }
  /** Does a small loose plate stay on by its steel? Then it swings down about that edge: { cells, why: 'hang', f: side of the hinge, on: the standing cells that hold it }. */
  _hangs(cells) {
    const p = { concrete: .62, steel: .5, wood: .3 }[this.mat]; if (!p || cells.length > 6) return null; const { nx, nz, L, body, slab, dist } = this, j = (cells[0] / L) | 0; if (!j || hash(cells[0] * 11 + this.seed) > p) return null; const own = new Set(cells), on = [[], [], [], []];
    for (const c of cells) { if (((c / L) | 0) !== j) return null; const m = c % L, i = m % nx, k = (m / nx) | 0; for (let f = 0; f < 4; f++) { const e = f === 0 ? i ? c - 1 : -1 : f === 1 ? i < nx - 1 ? c + 1 : -1 : f === 2 ? k ? c - nx : -1 : k < nz - 1 ? c + nx : -1; if (e >= 0 && !own.has(e) && !body[e] && slab[e] && dist[e] < 98) on[f].push(e); } }
    let f = 0; for (let e = 1; e < 4; e++) if (on[e].length > on[f].length) f = e; if (!on[f].length) return null; const at = c => { const m = c % L; return f < 2 ? m % nx : (m / nx) | 0; }, line = at(on[f][0]); if (on[f].some(e => at(e) !== line) || cells.some(c => { const d = (at(c) - line) * (f & 1 ? -1 : 1); return d < 1 || d > 2; })) return null; return { cells, spin: [0, 0], why: 'hang', f, on: on[f] };
  }
  _take(cells) { for (const c of cells) if (this.body[c] === 0) { this.body[c] = -1; this.lost++; } }
  components(cells) { // joined through plates side by side or a column between them
    const { nx, nz, L, col } = this, mark = this._mark ||= new Uint8Array(this.n), res = []; for (const c of cells) mark[c] = 1;
    for (const s of cells) { if (mark[s] !== 1) continue; const g = [s]; mark[s] = 2; const add = e => { if (mark[e] === 1) { mark[e] = 2; g.push(e); } }; for (let h = 0; h < g.length; h++) { const c = g[h], m = c % L, i = m % nx, k = (m / nx) | 0; if (i) add(c - 1); if (i < nx - 1) add(c + 1); if (k) add(c - nx); if (k < nz - 1) add(c + nx); if (col[c] && c + L < this.n) add(c + L); if (c >= L && col[c - L]) add(c - L); } res.push(g); }
    for (const c of cells) mark[c] = 0; return res;
  }
  /** Standing cell whose plate or column fills a local point, or -1. Rooms are air. */
  solidAt(x, y, z) {
    if (this.bend?.max > .15) [x, y, z] = this.back(x, y, z); const { nx, ny, nz, bx, by, bz } = this, i = Math.floor(x / bx), k = Math.floor(z / bz); if (i < 0 || k < 0 || i >= nx || k >= nz || y < -.5) return -1; let j = Math.floor((y + .45) / by); if (j > ny) return -1; const c = this.idx(i, j, k), h = y - j * by;
    if (this.body[c] === 0 && this.slab[c] && h < .45) return c; if (this.body[c] === 0 && this.col[c] && Math.abs(x - (i + .5) * bx) < .6 && Math.abs(z - (k + .5) * bz) < .6) return c; return -1;
  }
  /** Is there a plate, column or outer wall at a local point? The same answer as solidAt() >= 0 or a wall of the room, in one go: vehicles ask thousands of times a frame. */
  filled(x, y, z) {
    if (this.bend?.max > .15) [x, y, z] = this.back(x, y, z);
    const { nx, ny, nz, bx, by, bz, body } = this, i = Math.floor(x / bx), k = Math.floor(z / bz); if (i < 0 || k < 0 || i >= nx || k >= nz || !(y >= -.5)) return false; const j = Math.floor((y + .45) / by), at = i + nx * k, L = nx * nz;
    if (j >= 0 && j <= ny) { const c = at + L * j; if (body[c] === 0) { if (this.slab[c] && y - j * by < .45) return true; if (this.col[c] && Math.abs(x - (i + .5) * bx) < .6 && Math.abs(z - (k + .5) * bz) < .6) return true; } }
    const m = Math.floor(y / by); if (m < 0 || m >= ny) return false; const c = at + L * m; if (this.exists[c] !== 2 || body[c]) return false; const w = c * 4, W = this.wall, fx = x - i * bx, fz = z - k * bz; return W[w] !== 0 && fx < .3 || W[w + 1] !== 0 && fx > bx - .3 || W[w + 2] !== 0 && fz < .3 || W[w + 3] !== 0 && fz > bz - .3;
  }
  /** The same for a ray: plates and columns at the size they are drawn, so a round passes beside a column. */
  filledThin(x, y, z) {
    if (this.bend?.max > .15) [x, y, z] = this.back(x, y, z);
    const { nx, ny, nz, bx, by, bz, body } = this, i = Math.floor(x / bx), k = Math.floor(z / bz); if (i < 0 || k < 0 || i >= nx || k >= nz || !(y >= -.5)) return false; const m = Math.floor(y / by), at = i + nx * k, L = nx * nz, fx = x - i * bx, fz = z - k * bz;
    for (let j = m; j <= m + 1; j++) if (j >= 0 && j <= ny) { const c = at + L * j, h = y - j * by; if (body[c] === 0 && this.slab[c] && h < .05 && h > -.30) return true; }
    if (m < 0 || m >= ny) return false; const c = at + L * m; if (body[c]) return false; if (this.col[c]) { const core = this.kcap[c] > 1.5, q = this.mat === 'wood' || this.mat === 'shed' ? .12 : .25, a = core ? bx * .49 : q, e = core ? bz * .49 : q; if (Math.abs(fx - bx / 2) < a && Math.abs(fz - bz / 2) < e) return true; }
    if (this.exists[c] !== 2) return false; const w = c * 4, W = this.wall; return W[w] !== 0 && fx < .3 || W[w + 1] !== 0 && fx > bx - .3 || W[w + 2] !== 0 && fz < .3 || W[w + 3] !== 0 && fz > bz - .3;
  }
  /** Heat for one storey cell, in joules. Steel is soft from 400 C on, concrete crumbles from 500, masonry holds, timber chars away. What it loses it does not get back. Returns its temperature above the air. */
  heat(c, J, dt = 0) {
    const H = this.hot ||= new Float32Array(this.n), T = H[c] = Math.min(1250, H[c] * Math.exp(-dt / 500) + J / (this.cellMass * SOAK[this.mat] * 900)); if (this.body[c]) return T; const k = this.mat, f = k === 'steel' || k === 'shed' ? T < 400 ? 1 : Math.max(.06, 1 - (T - 400) / 420) : k === 'concrete' ? T < 450 ? 1 : Math.max(.2, 1 - (T - 450) / 900) : k === 'masonry' ? T < 700 ? 1 : Math.max(.45, 1 - (T - 700) / 1200) : 1;
    let any = false; const cap = (A, a, v) => { if (A[a] > v + 1) { A[a] = v < 24 ? 0 : v; any = true; } }, D = this.owed ||= { slab: new Float32Array(this.n), col: new Float32Array(this.n), wall: new Float32Array(this.n * 4) }, eat = (w, a, l) => { const A = this[w]; if (!A[a]) return; const o = D[w][a] += l; if (o >= 2) { const n = Math.floor(o); D[w][a] = o - n; cap(A, a, A[a] - n); } }; if (k === 'wood' || k === 'masonry' && T > 300) { const l = T > 260 ? dt * (k === 'wood' ? .95 : .8) * Math.min(3, (T - 200) / 300) : 0; if (l) { if (c >= this.L) eat('slab', c, l); /* old brick houses have timber floors and posts between walls that stay */ const u = c + this.L; if (u < this.n && !this.body[u]) eat('slab', u, l * 1.3); if (k === 'masonry' && this.kcap[c] < .9) eat('col', c, l); if (k === 'wood') { eat('col', c, l * .8); for (let q = 0; q < 4; q++) eat('wall', c * 4 + q, l); } } }
    if (f < 1) { cap(this.col, c, 255 * f); const u = c + this.L; if (u < this.n && !this.body[u]) cap(this.slab, u, 255 * Math.max(.3, f)); /* the floor above the fire */ } if (any) this.touch(); return T;
  }
  /** Something heavy lands on a cell: J in N s. */
  crush(c, J) { const d = J / this.cellMass * 26 / this.M.tough, s = this.slab[c] - d, q = this.col[c] - d * .6; this.slab[c] = s < 24 ? 0 : s; this.col[c] = q < 24 ? 0 : q; const b = c - this.L; if (b >= 0 && this.body[b] === 0 && this.col[b]) { const g = this.col[b] - d * .7; this.col[b] = g < 24 ? 0 : g; } this.touch(); }
  /** For tests: standing plates without an unbroken way to the ground. */
  floating() { this._flow(); let n = 0; for (let c = 0; c < this.n; c++) if (this.body[c] === 0 && this.slab[c] && this.dist[c] > 98) n++; return n; }
}
