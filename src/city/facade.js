// What a place on an outer wall is made of: the same windows, frames, sills and shutters that the shader draws (material.js: winOf, SURF), worked out for one point.
import { K } from './kinds.js';
const F = Math.fround, fr = x => F(x - Math.floor(x)), clamp = (x, a, b) => x < a ? a : x > b ? b : x;
/** hash12 of core/glsl.js, in the card's precision. */
export function hash12(x, y) { let a = fr(F(x * .1031)), b = fr(F(y * .1031)), c = a; const d = F(a * F(b + 33.33) + b * F(c + 33.33) + c * F(a + 33.33)); a = F(a + d); b = F(b + d); c = F(c + d); return fr(F(F(a + b) * c)); }
/** left, right, foot, head (parts of the bay), depth of the reveal in m, frame in m, lights side by side */
function winOf(k, seed, i, j) {
  const s = fr(seed * .317); if (k === K.GLASS) return [.02, .98, s < .5 ? 0 : .22, .985, .07, .05, 1]; if (k === K.RIBBON) return [-.01, 1.01, .28, .80, .28, .05, 2]; if (k === K.CONDO) return [.08, .92, .01, .84, .22, .06, 2]; if (k === K.SHOP || k === K.ARCADE) return [.035, .965, .03, .765, .16, .05, 1];
  if (k === K.HOME) return hash12(i + seed, j + seed) < .62 ? [.26, .74, .30, .76, .14, .05, 2] : null; if (k === K.SHED) return [.08, .92, .80, .93, .08, .04, 4]; const w = .20 + .10 * s; return [w, 1 - w, .27, .80, .24, .05, 2];
}
const FAC = new Set([K.GLASS, K.PUNCH, K.RIBBON, K.CONDO, K.SHOP, K.SHED, K.HOME, K.ARCADE, K.BRICK]);
/** Walls as they are built, in mm of the solid part. */
export const WALL = { brick: 230, concrete: 200, panel: 90, wood: 45, sheet: .8, plaster: 100, glass: 8, slab: 280, rubble: 600 };
const wallOf = (mat, k) => k === K.SHED || mat === 'shed' ? 'sheet' : k === K.BRICK || mat === 'masonry' ? 'brick' : mat === 'wood' ? 'wood' : k === K.GLASS || k === K.RIBBON ? 'panel' : 'concrete';
/** p: point in the house's own axes from its corner (x 0..W, y over its floor, z 0..D); f: side 0 -x, 1 +x, 2 -z, 3 +z.
 *  -> { material, thickness (mm), kind, win: null | { c: [x, y, z] middle, w, h, u, v: place in it 0..1, dep, split, i, j, id } } or null when no outer wall is there */
export function faceAt(b, x, y, z, f, slack = .3) {
  const P = b.flat, t = f < 2 ? x : z; let best = -1, off = slack;
  for (let i = 0, p = 0, n = b.n; i < n; i++, p += 20) { if (!P[p + 18] || P[p]) continue; const hx = P[p + 4] / 2, hy = P[p + 5] / 2, hz = P[p + 6] / 2; if (Math.abs(y - P[p + 2]) > hy + .02 || f < 2 && Math.abs(z - P[p + 3]) > hz + .02 || f > 1 && Math.abs(x - P[p + 1]) > hx + .02) continue; const at = f === 0 ? P[p + 1] - hx : f === 1 ? P[p + 1] + hx : f === 2 ? P[p + 3] - hz : P[p + 3] + hz, d = Math.abs(t - at); if (d < off) { off = d; best = p; } }
  if (best < 0) return null; const p = best, k0 = P[p + 7], X = x - P[p + 1], Z = z - P[p + 3], sx = P[p + 4], sy = P[p + 5], sz = P[p + 6], S = f < 2 ? sz : sx, seed = Math.floor(P[p + 12] + .5); let k = k0, st = P[p + 14];
  if (st > 99) { const m = Math.floor(st - 99.5); st = 3; if (!(m & 1 << f)) k = K.RAW; } const mat = wallOf(b.mat, k), out = { material: mat, thickness: WALL[mat], kind: k, win: null }; if (!FAC.has(k)) return out;
  const n = Math.max(1, Math.floor(S / P[p + 13] + .5)), bay = S / n, u = (f === 0 ? Z : f === 1 ? -Z : f === 2 ? -X : X) + S / 2 + P[p + 15] * P[p + 13], v = y - P[p + 2] + sy / 2 + P[p + 16] * st, i = Math.floor(u / bay), j = Math.floor(v / st), w = winOf(k === K.BRICK ? K.PUNCH : k, seed, i, j); if (!w) return out;
  const a = u - i * bay, c = v - j * st, x0 = Math.max(0, w[0]) * bay, x1 = Math.min(1, w[1]) * bay, y1 = w[3] * st; let y0 = w[2] * st; if (a < x0 || a > x1 || c < y0 || c > y1) return out;
  if ((k === K.SHOP || k === K.ARCADE) && j < .5) { const un = Math.floor(i * .5), h3 = hash12(un * 3.7 + seed * .7, j * 3.7 + seed * .7); if (h3 > .91) { out.material = 'sheet'; out.thickness = 1.2; return out; } /* the shutter is down */ const m = i - 2 * Math.floor(i / 2), door = Math.abs(a + m * bay - bay - .62) < .58; if (!door && c - y0 < .42) return out; if (!door) y0 += .42; }
  const uc = (x0 + x1) / 2 - a, C = [x, (y0 + y1) / 2 - c + y, z]; C[f < 2 ? 2 : 0] += f === 0 || f === 3 ? uc : -uc; C[f < 2 ? 0 : 2] += (f === 0 ? P[p + 1] - sx / 2 : f === 1 ? P[p + 1] + sx / 2 : f === 2 ? P[p + 3] - sz / 2 : P[p + 3] + sz / 2) - t;
  out.material = 'glass'; out.thickness = WALL.glass; out.win = { c: C, w: x1 - x0, h: y1 - y0, u: clamp((a - x0) / (x1 - x0), 0, 1), v: clamp((c - y0) / (y1 - y0), 0, 1), dep: w[4], split: w[6], i, j, n: hash12(i * 2.9 + seed * 1.3, j * 2.9 + seed * 1.3), id: p * 4 + f + ':' + i + ':' + j }; return out;
}
