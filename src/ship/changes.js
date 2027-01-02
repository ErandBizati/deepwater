// What has changed on a ship since her picture was last brought up to date, without looking at every cell again. The view keeps a copy of what it has read (seen); four cells are compared at a time, and
// only where something differs are the cells that take their state from it (the anchor map turned round: dependents) written anew. The result is what a full look at the same box gives.
import { NEAR, BIN } from './prep.js';
export const STRIDE = 16; // cells along the ship looked at in one go
/** g.dep: for every cell the cells whose picture hangs on it, start[a] .. start[a + 1] in list. */
export function* dependents(g, bp) {
  const N = bp.nx * bp.ny * bp.nz, an = g.anchor, start = new Uint32Array(N + 1), list = new Uint32Array(N), P = 1 << 16; for (let c = 0; c < N; c++) { start[an[c] + 1]++; if (c % P === P - 1) yield; } for (let c = 0; c < N; c++) { start[c + 1] += start[c]; if (c % (P * 4) === P * 4 - 1) yield; }
  const at = start.slice(0, N); yield; for (let c = 0; c < N; c++) { list[at[an[c]]++] = c; if (c % P === P - 1) yield; } g.dep = { start, list };
}
let serial = 0; // every look has its number; m.cols: the last one in which something was written in a cross-section (a new copy starts with a number of its own). m.rows: 1 for every row of cells along the ship that may hold a damaged one
const words = a => a.byteOffset & 3 ? null : new Int32Array(a.buffer, a.byteOffset, a.length >> 2);
/** The copy, for a ship nobody has touched yet; or (I given) of what these lists say. */
export function memory(N, nx, I = null, O = null, S = null) { const m = { I: I || new Uint8Array(N).fill(255), O: O || new Uint8Array(N), S: S || new Uint8Array(N), anyS: !!S, col: new Uint32Array(nx), cols: new Float64Array(nx).fill(++serial), rows: new Uint8Array(N / nx), n: 0, far: [0, 0, 0, 0, 0, 0], near: [0, 0, 0, 0, 0, 0] }; m.i = words(m.I); m.o = words(m.O); m.s = words(m.S); return m.i && m.o && m.s ? m : null; }
/** Damaged cells in every cross-section, counted from a picture (s32). */
export function* count(m, s32, bp, an) { const { nx, mat } = bp, N = s32.length, P = 1 << 16, col = m.col.fill(0); let n = 0; for (let c = 0; c < N; c++) { const s = s32[c]; if ((s & 0xff00ff) !== 255) { m.rows[(c / nx) | 0] = 1; const k = mat[an[c]] ? s & 255 : 255; if (k < 255 || s & 0xff0000) { col[c % nx]++; if (k < 250 || s & 0xff0000) n++; } } if (c % P === P - 1) yield; } m.n = n; }
const start = b => { b[0] = b[1] = b[2] = 1e9; b[3] = b[4] = b[5] = -1; }, grow = (b, i, j, k) => { if (i < b[0]) b[0] = i; if (j < b[1]) b[1] = j; if (k < b[2]) b[2] = k; if (i > b[3]) b[3] = i; if (j > b[4]) b[4] = j; if (k > b[5]) b[5] = k; };
const R = { hurt: false, own: false, chg: false, looked: 0, wrote: 0 };
/** Looks at the box lo..hi. m.near and m.far: what was written, near its cause and elsewhere. */
export function look(view, lo, hi) {
  const m = view.seen, V = view.vessel, bp = view.bp, { nx, ny, nz, mat, room } = bp, nxy = nx * ny, N = nxy * nz, g = view.g, an = g.anchor, { start: ds, list } = g.dep, I = V.integrity, O = V.owner, { I: mI, O: mO, S: mS, i: mi, o: mo, s: ms, near, far, col } = m, W = N >> 2, st = view.state, s32 = view.s32, hx = view.hx, open = view.chunkOpen, rO = view.roomOpen, bin = view.torn.binHurt, nc = g.nc;
  if (m.ofI !== I) { m.ofI = I; m.vi = words(I); } if (m.ofO !== O) { m.ofO = O; m.vo = words(O); } let sw = V.swept || null; if (sw) m.anyS = true; else if (m.anyS) sw = m.zero ||= new Uint8Array(N); if (m.ofS !== sw) { m.ofS = sw; m.vs = sw && words(sw); } const vi = m.vi, vo = m.vo, vs = m.vs, plain = vi && vo && (!sw || vs); if (V.bodies.length > 1) m.multi = true; const one = !m.multi; /* a ship in one piece: every owner is 0 */ const cols = m.cols, rows = m.rows, now0 = ++serial; start(near); start(far); R.hurt = R.own = R.chg = false; R.wrote = 0;
  const seenAt = m.at ||= new Uint32Array(N), turn = m.turn = (m.turn | 0) + 1; /* a cell is brought up to date once in a look: doing it again gives the same */ const wrote = (c, a) => { R.chg = true; R.wrote++; const i = c % nx, j = ((c / nx) | 0) % ny, k = (c / nxy) | 0; cols[i] = now0; rows[(c / nx) | 0] = 1; const d = c === a || Math.abs(i - a % nx) <= NEAR && Math.abs(j - ((a / nx) | 0) % ny) <= NEAR && Math.abs(k - ((a / nxy) | 0)) <= NEAR; grow(d ? near : far, i, j, k); };
  const note = (c, a, was, now) => { const w = (mat[a] && (was & 255) < 255) || was & 0xff0000 ? 1 : 0, n = (mat[a] && (now & 255) < 255) || now & 0xff0000 ? 1 : 0; if (n !== w) col[c % nx] += n - w; m.n += ((mat[a] && (now & 255) < 250) || now & 0xff0000 ? 1 : 0) - ((mat[a] && (was & 255) < 250) || was & 0xff0000 ? 1 : 0); };
  const touch = c => { // the state of one drawn cell, as sync() gives it
    if (seenAt[c] === turn) return; seenAt[c] = turn; const a = an[c], v = I[a], z = sw !== null && sw[c] && v > 40 ? 0xff0000 : 0, was = s32[c]; if (z) { R.hurt = true; hx[c % nx] = 1; } if (!v && !mat[a]) return; let o = O[a];
    if (v === 0) { R.hurt = true; o = was >>> 8 & 255; for (let k = 0; k < 6; k++) { const d = c + (k === 0 ? 1 : k === 1 ? -1 : k === 2 ? nx : k === 3 ? -nx : k === 4 ? nxy : -nxy); if (d >= 0 && d < N) { const e = an[d]; if (I[e]) { o = O[e]; break; } } } } else if (v < 250 && mat[a]) R.hurt = true; if (v < 255 && mat[a]) hx[c % nx] = 1;
    const now = v | o << 8 | z; if (now === (was & 0xffffff)) return; if ((was >>> 8 & 255) !== o) R.own = true;
    if (v < 170 && (was & 255) >= 170 && mat[a] && c === a) { open[Math.min(nc - 1, (c % nx) * nc / nx | 0)] = 1; bin[(c % nx) / BIN | 0] = 1; if (v < 100) for (let k = 0; k < 6; k++) { const d = c + (k === 0 ? 1 : k === 1 ? -1 : k === 2 ? nx : k === 3 ? -nx : k === 4 ? nxy : -nxy); if (d >= 0 && d < N && room[d] >= 0) rO[room[d]]++; } }
    note(c, a, was, now); const q = c * 4; st[q] = v; st[q + 1] = o; st[q + 2] = z ? 255 : 0; wrote(c, a);
  };
  const dead = d => { if (d < 0 || d >= N) return; const a = an[d]; if (I[a] === 0 && mat[a]) touch(d); }; // an empty cell goes with a living one beside it
  for (let k = lo[2]; k <= hi[2]; k++) for (let j = lo[1]; j <= hi[1]; j++) { const r = nx * (j + ny * k); for (let w = (r + lo[0]) >> 2, e = (r + hi[0]) >> 2; w <= e; w++) {
    if (plain && w < W && vi[w] === mi[w] && (one || vo[w] === mo[w]) && (sw === null || vs[w] === ms[w])) continue;
    for (let c = w * 4, l = Math.min(N, c + 4); c < l; c++) { const b = I[c] !== mI[c] || O[c] !== mO[c], z = sw !== null && sw[c] !== mS[c]; if (b && I[c] === 0 && mI[c] === 0 && !z) { mO[c] = O[c]; continue; } /* a cell that is gone shows the owner of the living ones beside it, never its own: a break hands out new owners to tens of thousands of them */ if (b) { const by = O[c] !== mO[c] || (I[c] === 0) !== (mI[c] === 0); /* a wound alone does not show beside the cell */ mI[c] = I[c]; mO[c] = O[c]; if (z) mS[c] = sw[c]; for (let p = ds[c], f = ds[c + 1]; p < f; p++) { const d = list[p]; touch(d); if (!by) continue; dead(d + 1); dead(d - 1); dead(d + nx); dead(d - nx); dead(d + nxy); dead(d - nxy); } if (z) touch(c); } else if (z) { mS[c] = sw[c]; touch(c); } } } }
  return R;
}
const D = { hurt: false, any: false, moved: false, box: [0, 0, 0, 0, 0, 0] };
const pairs = a => a.byteOffset & 7 ? null : new Float64Array(a.buffer, a.byteOffset, a.length >> 1); // two numbers at a time
/** The same for dents and scorch marks, box in dent cells; toHalf as three has it. all: the flags of the columns (dx) are made anew. */
export function lookDents(view, l, h, dx, all, toHalf) {
  const V = view.vessel, dn = V.dent, SC = V.scorch || null, [da, db] = view.dd, dl = view.dentLast, de = view.dent, B = D.box, M = view.seen, sc = M.sc ||= new Uint8Array(dl.length / 3); let hurt = false, any = false, moved = false; start(B);
  if (M.ofD !== dn || M.ofL !== dl) { M.ofD = dn; M.ofL = dl; M.dn2 = pairs(dn); M.dl2 = pairs(dl); } const A2 = M.dn2, B2 = M.dl2, quick = !all && A2 && B2;
  for (let k = l[2]; k <= h[2]; k++) for (let j = l[1]; j <= h[1]; j++) { let s = l[0] + da * (j + db * k), a = s * 3, q = s * 4; if (quick) { const e = a + (h[0] - l[0] + 1) * 3; let p = a >> 1; const f = (e - 1) >> 1; while (p <= f && A2[p] === B2[p]) p++; let same = p > f && e <= A2.length * 2; if (same && SC !== null) for (let t = s, u = s + h[0] - l[0]; t <= u; t++) if (SC[t] !== sc[t]) { same = false; break; } if (same) continue; } for (let i = l[0]; i <= h[0]; i++, s++, a += 3, q += 4) {
    const z = SC !== null ? SC[s] : 0, w = de[q + 3]; sc[s] = z; if (all && w) dx[i] = 1; if (z !== 0 ? w & 0x8000 || !w : w & 0x8000) { const f = z ? toHalf(-z / 255) : 0; if (f !== w) { de[q + 3] = f; any = true; grow(B, i, j, k); } if (f) dx[i] = 1; }
    const x = dn[a], y = dn[a + 1], t = dn[a + 2]; if (x === dl[a] && y === dl[a + 1] && t === dl[a + 2]) { if (x !== 0 || y !== 0 || t !== 0) { dx[i] = 1; hurt = true; } continue; }
    for (let e = 0; e < 3; e++) { const v = dn[a + e]; if (v) { dx[i] = 1; hurt = true; } if (v === dl[a + e]) continue; dl[a + e] = v; moved = true; grow(B, i, j, k); const f = v ? toHalf(v) : 0; if (f !== de[q + e]) { de[q + e] = f; any = true; } } } }
  D.hurt = hurt; D.any = any; D.moved = moved; return D;
}
