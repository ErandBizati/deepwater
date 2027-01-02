// Ways out for people on foot and ways in for the engines. No three.js in here.
import { ROADS, nearestRoad, groundY, coast, roadAt, blockAt } from '../world/plan.js';
import { nearestNode } from '../people/brain.js';
const { hypot, min, max, abs } = Math;
/** A heap of [cost, node], as two flat arrays. */
class Heap {
  constructor() { this.c = []; this.v = []; } get size() { return this.c.length; }
  push(c, v) { const C = this.c, V = this.v; let i = C.length; C.push(c); V.push(v); while (i) { const p = i - 1 >> 1; if (C[p] <= c) break; C[i] = C[p]; V[i] = V[p]; i = p; } C[i] = c; V[i] = v; }
  pop() { const C = this.c, V = this.v, r = V[0]; this.top = C[0]; const c = C.pop(), v = V.pop(), n = C.length; if (n) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && C[k + 1] < C[k]) k++; if (C[k] >= c) break; C[i] = C[k]; V[i] = V[k]; i = k; } C[i] = c; V[i] = v; } return r; }
}
/** For every place on the pavement round an incident: how far it still is to safety by the real way, round what is dangerous and what is cut. Worked out in slices; until it is ready people run by eye. */
export class Escape {
  constructor() { this.at = new Map(); this.ready = false; this.job = null; this.version = -1; this.x = this.z = this.r = 0; this.net = null; }
  /** o: { avoid: [{x,z,r}], flood: (x,z) => depth or 0 } */
  *build(N, pos, r, o = {}) {
    const X = pos[0], Z = pos[2], safe = r * 1.25 + 35, R = safe + 130, In = [], D = new Map(), H = new Heap(), F = o.flood; let c = 0;
    for (let i = 0; i < N.n; i++) { if ((++c & 511) === 0) yield; const d = hypot(N.x[i] - X, N.z[i] - Z); if (d > R || N.kind[i] === 3) continue; In.push(i); }
    /* where it is safe: outside, or, when water comes, wherever it is dry and high enough */ let top = -1e9; if (F) for (const i of In) { if ((++c & 255) === 0) yield; top = max(top, N.y[i]); }
    const cost = new Map(); for (const i of In) { if ((++c & 127) === 0) yield; const x = N.x[i], z = N.z[i], d = hypot(x - X, z - Z); let k = 1 + 3 * max(0, 1 - d / max(1, r)); if (o.avoid) for (const a of o.avoid) { const q = hypot(a.x - x, a.z - z); if (q < a.r) k += 6 * (1 - q / a.r) + 1; } if (F) { const w = F(x, z); if (w > .25) k += 3 + 6 * w; else { const e = min(1, max(0, coast(x, z)) / 500) * 3 + max(0, N.y[i] - 3); /* inland and uphill */ const s = 260 - 60 * e; H.push(max(0, s), i); D.set(i, max(0, s)); } } else if (d > safe) { D.set(i, 0); H.push(0, i); } cost.set(i, k); }
    const L = N.link; while (H.size) { if ((++c & 127) === 0) yield; const i = H.pop(); if (H.top > D.get(i) + 1e-6) continue; for (let k = 0; k < 6; k++) { const q = L[i * 6 + k]; if (q < 0 || !cost.has(q)) continue; const d = H.top + hypot(N.x[q] - N.x[i], N.z[q] - N.z[i]) * (cost.get(q) + cost.get(i)) / 2; if (d < (D.get(q) ?? 1e9) - 1e-6) { D.set(q, d); H.push(d, q); } } }
    this.at = D; this.x = X; this.z = Z; this.r = r; this.net = N; this.version = N.version ?? 0; this.ready = true;
  }
  stale(N, q) { return !this.ready || this.net !== N || this.version !== (N.version ?? 0) || hypot(q.pos[0] - this.x, q.pos[2] - this.z) > max(18, this.r * .3) || q.r > this.r * 1.3; }
  start(N, pos, r, o) { if (!this.job) this.job = this.build(N, pos, r, o); }
  /** One slice of work, ms. */
  run(ms) { if (!this.job) return false; const t = performance.now(); do if (this.job.next().done) { this.job = null; return true; } while (performance.now() - t < ms); return true; }
  /** The next place on the way out from here, or -1: safe already, or no way known. No two take exactly the same: jitter in metres. */
  next(node, was = -1, jitter = 0) { const N = this.net, h = this.at.get(node); if (h === undefined || !N) return -1; let b = -1, bd = h - .01; for (let k = 0; k < 6; k++) { const q = N.link[node * 6 + k]; if (q < 0 || q === was) continue; const e = this.at.get(q); if (e === undefined || e >= h) continue; const s = e + hypot(N.x[q] - N.x[node], N.z[q] - N.z[node]) * .5 + Math.random() * jitter - 1000; if (s < bd) { bd = s; b = q; } } return b; }
}
// ------------------------------------------------------------------------------------------------ streets
const E = ROADS.edges, OK = e => e.kind === 'avenue' || e.kind === 'street' || e.kind === 'highway' || e.kind === 'bridge', AT = new Map(); E.forEach((e, i) => { if (OK(e) && e.lanes >= 2) for (const n of [e.a, e.b]) { let l = AT.get(n); if (!l) AT.set(n, l = []); l.push(i); } });
export const onRoad = (x, z, r = 120) => nearestRoad(x, z, r, e => OK(e) && e.lanes >= 2);
/** All ways to one place: metres from every crossing. blocked(edge) -> true when nothing gets through. */
export class Approach {
  /** lazy: worked out in slices with run(ms); asking every road whether it is cut takes 100 ms and more after a nuke. */
  constructor(pos, blocked = null, lazy = false) { this.pos = [pos[0], 0, pos[2]]; this.blocked = blocked; this.D = new Map(); this.shut = new Set(); this.job = this.find(); if (!lazy) this.run(1e9); }
  run(ms) { if (!this.job) return true; const t = performance.now(); do if (this.job.next().done) { this.job = null; return true; } while (performance.now() - t < ms); return false; }
  *find() {
    const h = this.road = onRoad(this.pos[0], this.pos[2], 340), D = this.D, S = this.shut; D.clear(); S.clear(); if (!h) return; const g = E[h.index], H = new Heap(), known = new Map(), shut = k => { let b = known.get(k); if (b === undefined) { b = k !== h.index && !!this.blocked?.(k); known.set(k, b); if (b) S.add(k); } return b; };
    D.set(g.a, h.t); D.set(g.b, g.length - h.t); H.push(h.t, g.a); H.push(g.length - h.t, g.b); while (H.size) { const n = H.pop(), c = H.top; if (c > D.get(n) + 1e-6) continue; for (const k of AT.get(n) || []) { if (!known.has(k)) yield; if (shut(k)) continue; const e = E[k], m = e.a === n ? e.b : e.a, d = c + e.length; if (d < (D.get(m) ?? 1e9)) { D.set(m, d); H.push(d, m); } } }
    /* for the cars on their rails: which turning at a crossing brings them nearer (blocked ones last) */ const goal = h.index; this.guide = (n, k) => k === goal ? -1 : (D.get(E[k].a === n ? E[k].b : E[k].a) ?? 1e7) + E[k].length + (S.has(k) ? 1e8 : 0);
  }
  /** The way from a place on a road as a line of points with running length, or null when there is none. */
  from(x, z) {
    const h = onRoad(x, z, 400), g = this.road; if (!h || !g) return null; const e = E[h.index], P = [], leg = (k, s0, s1) => { const q = E[k].pts, S = [0]; for (let i = 1; i < q.length; i++) S.push(S[i - 1] + hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1])); const n = max(1, Math.ceil(abs(s1 - s0) / 12)), dir = s1 >= s0 ? 1 : -1; for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n; let j = 1; while (j < q.length - 1 && S[j] < s) j++; const u = max(0, min(1, (s - S[j - 1]) / (S[j] - S[j - 1] || 1))), px = q[j - 1][0] + (q[j][0] - q[j - 1][0]) * u, pz = q[j - 1][1] + (q[j][1] - q[j - 1][1]) * u, l = P[P.length - 1]; P.push({ x: px, z: pz, s: l ? l.s + hypot(px - l.x, pz - l.z) : 0, k, dir, t: s }); } };
    if (h.index === g.index) { leg(h.index, h.t, g.t); return P; } const da = this.D.get(e.a), db = this.D.get(e.b); if (da === undefined && db === undefined) return null; let n; if ((da ?? 1e9) + h.t < (db ?? 1e9) + e.length - h.t) { leg(h.index, h.t, 0); n = e.a; } else { leg(h.index, h.t, e.length); n = e.b; }
    for (let i = 0; i < 400; i++) { if ((n === E[g.index].a || n === E[g.index].b)) { const s = n === E[g.index].a ? 0 : E[g.index].length, d = abs(s - g.t); if (d <= this.D.get(n) + 1e-3) { leg(g.index, s, g.t); return P; } } let b = -1, bd = 1e12, bm = -1; for (const k of AT.get(n) || []) { if (this.shut.has(k)) continue; const m = E[k].a === n ? E[k].b : E[k].a, d = (this.D.get(m) ?? 1e12) + E[k].length; if (d < bd) { bd = d; b = k; bm = m; } } if (b < 0) return null; leg(b, E[b].a === n ? 0 : E[b].length, E[b].a === n ? E[b].length : 0); n = bm; } return null;
  }
}
/** Where the way is after s metres. */
export function along(P, s, o = {}) { let i = 1; const n = P.length; let a = 1, b = n - 1; while (a < b) { const m = a + b >> 1; if (P[m].s < s) a = m + 1; else b = m; } i = a; const p = P[i - 1], q = P[i] || p, u = max(0, min(1, (s - p.s) / (q.s - p.s || 1))); o.x = p.x + (q.x - p.x) * u; o.z = p.z + (q.z - p.z) * u; o.y = groundY(o.x, o.z); o.k = q.k; o.dir = q.dir; o.t = p.k === q.k ? p.t + (q.t - p.t) * u : q.t; o.yaw = Math.atan2(q.z - p.z, q.x - p.x); return o; }
export { E as EDGES };
/** The way on foot along the pavement from one place to another as points [x, z], the last one the goal itself; null when none is found within `most` places looked at. A star; Brain.route only ever takes the nearer neighbour and circles round a block. */
export function onFoot(N, from, to, most = 2600) {
  const a = nearestNode(N, from[0], from[2], 40), b = nearestNode(N, to[0], to[2], 40); if (a < 0) return null; const far = i => hypot(N.x[i] - to[0], N.z[i] - to[2]), goal = b >= 0 ? b : -1, G = new Map([[a, 0]]), back = new Map(), done = new Set(), H = new Heap(); let best = a, bd = far(a), n = 0; H.push(bd, a);
  while (H.size && n < most) { const i = H.pop(); if (done.has(i)) continue; done.add(i); n++; const f = far(i); if (f < bd) { bd = f; best = i; } if (i === goal || f < 6) { best = i; break; } for (let k = 0; k < 6; k++) { const q = N.link[i * 6 + k]; if (q < 0 || q >= N.n || N.kind[q] === 3 || N.kind[q] === 4 || done.has(q)) continue; const c = G.get(i) + hypot(N.x[q] - N.x[i], N.z[q] - N.z[i]); if (c < (G.get(q) ?? 1e9)) { G.set(q, c); back.set(q, i); H.push(c + far(q), q); } } }
  if (bd > 45 && bd > far(a) * .5) return null; const P = [[to[0], to[2]]]; for (let i = best; i !== undefined; i = back.get(i)) P.push([N.x[i], N.z[i]]); return P.reverse();
}
/** How high a block lies over the plan here: pavement ring, a lower lawn inside, and street level where its corners are rounded off (as in city/streets.js). */
function kerb(b, x, z) {
  if (!(b.walk > 0)) return .035; const P = b.poly, n = P.length; let e = 1e9; for (let i = 0; i < n; i++) { const p = P[i], a = P[(i + n - 1) % n], c = P[(i + 1) % n], ux = a[0] - p[0], uz = a[1] - p[1], vx = c[0] - p[0], vz = c[1] - p[1], lu = hypot(ux, uz) || 1, lv = hypot(vx, vz) || 1, X = x - p[0], Z = z - p[1], t = max(0, min(lv, (X * vx + Z * vz) / lv)); e = min(e, hypot(X - vx / lv * t, Z - vz / lv * t)); if (hypot(X, Z) > 6 || (ux * vx + uz * vz) / lu / lv < -.9) continue; const r = min(4.5, lu * .3, lv * .3), D = (ux * vz - uz * vx) / lu / lv || 1e-6, A = (X * vz - Z * vx) / lv / D / r, B = (ux * Z - uz * X) / lu / D / r; if (A >= 0 && B >= 0 && Math.sqrt(A) + Math.sqrt(B) < 1) return .02; }
  return b.surface === 'lawn' && e > b.walk ? .045 : .15;
}
/** Height of what one sees underfoot: pavement, the crown of the road, a yard, rubble on top. The plan alone lies up to 15 cm below. */
export function surface(G, x, z) {
  const C = G.city, y = C?.ground ? C.ground(x, z) : max(G.terrain?.heightAt?.(x, z) ?? -1e9, groundY(x, z)), h = C?.destroy?.rubble?.at?.(x, z) || 0, b = blockAt(x, z); if (b) return y + kerb(b, x, z) + h; const r = roadAt(x, z); if (!r) return y + .015 + h; if (r.edge.kind === 'bridge') return r.y + .015 + h; return y + .06 * max(0, 1 - .8 * r.dist / (r.edge.width / 2)) + .012 + h;
}
