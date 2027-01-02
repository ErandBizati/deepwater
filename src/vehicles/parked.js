// Parked cars: places at the kerb (from the street plan) and in the car parks (G.city.parking). Near ones are real vehicles, asleep; the rest are only drawn, in simple versions that share a few looks.
// A drawn one turns into the real thing in the same spot, with the same paint, as soon as somebody comes near, shoots at it or blows it up. clear() puts everything back.
import { SPECS, build } from './specs.js';
import { matQ } from './physics.js';
const INFO = 48; // as in view.js, which needs three
const { hypot, min, max, abs, floor, sqrt } = Math, CELL = 64, key = (x, z) => (floor(x / CELL) + 4096) * 16384 + floor(z / CELL) + 4096, MIX = ['sedan', 'sedan', 'sedan', 'suv', 'suv', 'pickup', 'pickup', 'van', 'sports', 'muscle', 'taxi', 'cruiser'], NEAR = 105, FAR = 360, LOOKS = 6;
export const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export class Parked {
  constructor(sys, kerbs) { this.sys = sys; this.kerbs = kerbs; this.grid = null; this.src = undefined; this.ghosts = []; this.cells = new Map(); this.taken = new Set(); this.looks = new Map(); this.n = 0; this.max = 40; this.queue = []; this.at = [1e9, 0]; this.razed = []; }
  clear() { this.taken.clear(); this.ghosts.length = 0; this.cells.clear(); this.queue.length = 0; this.at[0] = 1e9; this.razed.length = 0; }
  /** Nothing stands within r of here any more (a great explosion), also in places nobody has come near yet. The same centre again only widens it. */
  raze(x, z, r) { const L = this.razed, o = L.find(o => abs(o.x - x) < 1 && abs(o.z - z) < 1); if (o) o.r = max(o.r, r); else { if (L.length > 15) L.shift(); L.push({ x, z, r }); } for (const s of [...this.ghosts]) if (hypot(s.x - x, s.z - z) < r) this.unlist(s); this.queue.length = 0; }
  bare(s) { for (const o of this.razed) if (hypot(s.x - o.x, s.z - o.z) < o.r) return true; return false; }
  /** All places, a little per frame and into a new table: from the city's list (kerbs, car parks, truck bays), or from the street plan while there is none. */
  *build() {
    const L = this.sys.G.city?.parking, g = new Map(); let id = 0; const add = (x, y, z, yaw, kind, fill, at) => { const i = at ?? id++; if (!Number.isFinite(x + y + z + yaw) || hash(i, 7) > fill) return; const h = hash(i, 9), k = SPECS[kind] ? kind : MIX[h * MIX.length | 0], look = hash(i, 1) * LOOKS | 0, s = { id: i, x, y, z, yaw: yaw + (hash(i, 3) - .5) * .035, kind: k, look, m: null, d: 0, r: kind === 'lot' ? 1.9 : 3.2 }, q = key(x, z); let c = g.get(q); if (!c) g.set(q, c = []); c.push(s); };
    if (Array.isArray(L)) { let n = 0; for (const p of L) { add(p.x, p.y, p.z, p.yaw || 0, p.kind, p.kind === 'kerb' ? .36 : p.kind === 'lot' ? .62 : .45, ((Math.imul(p.x * 4 | 0, 73856093) ^ Math.imul(p.z * 4 | 0, 19349663)) >>> 0)); if (++n % 64 === 0) yield; } } /* named by place: the list gets shorter when ground is lost */
    else yield* this.kerbs((x, y, z, yaw) => add(x, y, z, yaw, null, .36), () => hash(id, 7) > .36 && ++id);
    this.grid = g; this.at[0] = 1e9;
  }
  /** Standing on the ground as it is: the same matrix for the drawing and for the vehicle. */
  pose(s) {
    if (s.m) return s.m; const S = build(s.kind), E = this.sys.env, c = Math.cos(s.yaw), n = Math.sin(s.yaw), W = S.wheels, h = (x, z) => { const X = s.x + c * x - n * z, Z = s.z + n * x + c * z, t = E.h(X, Z); return abs(t - s.y) < 1.2 ? t : s.y; }; let f = 0, r = 0, l = 0, q = 0, nf = 0, nr = 0; for (const w of W) { const y = h(w.x, w.z); if (w.front) { f += y; nf++; } else { r += y; nr++; } if (w.z < 0) l += y; else q += y; } f /= nf; r /= nr; const wb = W[0].x - W[W.length - 1].x, tr = W.length > 2 ? S.track : 1e9;
    let fx = c, fy = (f - r) / wb, fz = n, k = 1 / hypot(fx, fy, fz); fx *= k; fy *= k; fz *= k; let rx = -n, ry = W.length > 2 ? (q - l) / 2 / tr : S.cls === 'bike' ? .14 : 0, rz = c; const d = rx * fx + ry * fy + rz * fz; rx -= fx * d; ry -= fy * d; rz -= fz * d; k = 1 / hypot(rx, ry, rz); rx *= k; ry *= k; rz *= k; const m = s.m = new Float64Array(16); m[0] = fx; m[1] = fy; m[2] = fz; m[4] = ry * fz - rz * fy; m[5] = rz * fx - rx * fz; m[6] = rx * fy - ry * fx; m[8] = rx; m[9] = ry; m[10] = rz; const a = W[0].x / wb; m[12] = s.x; m[13] = r + (f - r) * (1 - a); m[14] = s.z; m[15] = 1; return m;
  }
  /** Paint, trim and dirt of a look; the same for the drawn and the real one. */
  coat(kind, look) { return { paint: this.sys.coat(kind, (look + hash(kind.length * 7 + kind.charCodeAt(1), 5)) / LOOKS), dirt: hash(look, kind.charCodeAt(0)) ** 2 * .5 }; }
  look(kind, look, o) { const k = o ? o.key ||= kind + look : kind + look; let s = this.looks.get(k); if (s !== undefined) return s; const V = this.sys.view, K = V.kinds.get(kind)?.meta; if (!K || V.free.length < 60) return -1; s = V.slot(); this.looks.set(k, s); const { paint: [p, t], dirt } = this.coat(kind, look), D = this.sys.lattice(kind); for (let i = 0; i < K.parts.length; i++) V.part(s, i, [0, 0, 0, 1], K.pivots[K.parts[i]] || [0, 0, 0], 0, 0, 0, 1); V.texel(s, INFO, ...p); V.texel(s, INFO + 1, ...t, 0); V.texel(s, INFO + 2, dirt, 0, 0, 0); V.texel(s, INFO + 3, 0, 0, 0, 0); V.texel(s, INFO + 4, ...D.o, 0); V.texel(s, INFO + 5, ...D.c, 0); return s; }
  /** The real vehicle in place of a drawn one, still asleep. */
  real(s) {
    if (this.taken.has(s.id) || this.bare(s)) return null; const Y = this.sys, m = this.pose(s), { paint, dirt } = this.coat(s.kind, s.look); if (Y.list.length > 112) { let f = null; for (const v of Y.list) if (v.spot && v.asleep && !v.touched && (!f || v.spot.d > f.spot.d)) f = v; if (f) this.back(f); } const v = Y.spawn(s.kind, [s.x, m[13], s.z], s.yaw, { owner: 'parked', dirt, coat: paint }); if (!v) return null; matQ(m, v.quat); v.place([m[12], m[13], m[14]]); v.asleep = true; v.base = { ref: null, body: null, p: v.pos.slice(), q: [0, 0, 0, 1], v: [0, 0, 0], check: v.id % 30, slip: 0 }; v.spot = s; Y.view.plate[v.slot] = s.id % 9973; Object.assign(Y.view.fades[v.slot], s.fade || {}); this.taken.add(s.id); this.unlist(s); return v;
  }
  wake(s) { if (this.taken.has(s.id)) return; if (this.sys.blocked(s.x, s.z, s.r)) { this.taken.add(s.id); this.unlist(s); } else this.real(s); } // something else stands there: the place stays empty
  back(v) { const s = v.spot; this.taken.delete(s.id); this.sys.remove(v); if (!this.bare(s)) this.enlist(s); }
  enlist(s) { this.ghosts.push(s); const k = key(s.x, s.z); let c = this.cells.get(k); if (!c) this.cells.set(k, c = []); c.push(s); }
  unlist(s) { const i = this.ghosts.indexOf(s); if (i >= 0) this.ghosts.splice(i, 1); const c = this.cells.get(key(s.x, s.z)), j = c ? c.indexOf(s) : -1; if (j >= 0) c.splice(j, 1); }
  update(c, on) {
    const n = ++this.n; if (on && this.work) { const t = performance.now(); while (performance.now() - t < 1.5) if (this.work.next().done) { this.work = null; break; } } if (!on) { if (this.ghosts.length) { this.ghosts.length = 0; this.cells.clear(); this.at[0] = 1e9; } } else if (n % 20 === 0 || this.at[0] > 1e8) {
      const C = this.sys.G.city, ver = Array.isArray(C?.parking) ? C.parkingVersion ?? C.parking.length : -1; if (ver !== this.src) { this.src = ver; this.work = this.build(); } if (!this.grid) return; let real = 0; for (const v of [...this.sys.list]) if (v.spot) { v.spot.d = hypot(v.pos[0] - c.x, v.pos[2] - c.z); if (v.asleep && !v.touched) { real++; if (v.spot.d > NEAR + 22) { this.back(v); real--; } } else { v.touched = true; if (v.spot.d > 520 && v !== this.sys.me && !v.seats.some(s => s.person)) this.sys.remove(v); } }
      if (hypot(this.at[0] - c.x, this.at[1] - c.z) > 12) { this.at[0] = c.x; this.at[1] = c.z; this.ghosts.length = 0; this.cells.clear(); const R = Math.ceil(FAR / CELL); const L = []; for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (const s of this.grid.get(key(c.x + i * CELL, c.z + j * CELL)) || []) { s.d = hypot(s.x - c.x, s.z - c.z); if (s.d < FAR && !this.taken.has(s.id) && !this.bare(s)) L.push(s); } L.sort((a, b) => a.d - b.d); L.length = min(L.length, 320); for (const s of L) this.enlist(s); }
      this.queue.length = 0; for (const s of this.ghosts) { if (real + this.queue.length >= this.max || s.d > NEAR) break; if (this.sys.view.kinds.get(s.kind)?.meta) this.queue.push(s); } }
    for (let k = 0; k < 2 && this.queue.length; k++) { const s = this.queue.shift(); this.wake(s); }
    if (on && n % 4 === 1) for (const v of [...this.sys.list]) if (!v.asleep && !v.rail && v.speed > 1.5) this.within(v.pos[0] + v.vel[0] * .5, v.pos[2] + v.vel[2] * .5, 14 + v.speed * .6); /* nobody drives through a drawn car */
  }
  draw(V, cam) { let fresh = 0; const e = cam.matrixWorld.elements, c = cam.position; for (const s of this.ghosts) { const x = s.x - c.x, z = s.z - c.z, y = s.y - c.y; if (-(x * e[8] + y * e[9] + z * e[10]) < -8) continue; /* behind the camera */ if (!s.m && ++fresh > 20) continue; /* the first pose costs: a few per frame */ const q = this.look(s.kind, s.look, s); if (q >= 0) V.draw(s.kind, s.m || this.pose(s), q, -1, s.rad ||= build(s.kind).rad, -1, s); } }
  /** A ray that meets the box of a drawn car makes it real. */
  ray(o, d, m) {
    if (!this.ghosts.length) return null; let b = null, bd = m; const test = s => { const x = s.x - o[0], y = s.y + .75 - o[1], z = s.z - o[2], t = x * d[0] + y * d[1] + z * d[2], S = build(s.kind); if (t < -S.rad || t > bd + S.rad || x * x + y * y + z * z - t * t > S.rad * S.rad) return; const M = this.pose(s); let t0 = 0, t1 = bd; for (let i = 0; i < 3; i++) { const e = i * 4, h = i === 0 ? S.L / 2 : i === 1 ? S.H / 2 : S.W / 2, c = (M[12] - o[0]) * M[e] + (M[13] - o[1]) * M[e + 1] + (M[14] - o[2]) * M[e + 2] + (i === 1 ? h : 0), v = d[0] * M[e] + d[1] * M[e + 1] + d[2] * M[e + 2]; if (abs(v) < 1e-9) { if (abs(c) > h) return; continue; } const p = (c - h) / v, q = (c + h) / v; t0 = max(t0, min(p, q)); t1 = min(t1, max(p, q)); if (t0 > t1) return; } b = s; bd = t0; };
    if (m < 40) { const k = key(o[0], o[2]), e = key(o[0] + d[0] * m, o[2] + d[2] * m); for (const s of this.cells.get(k) || []) test(s); if (e !== k) for (const s of this.cells.get(e) || []) test(s); } else for (const s of this.ghosts) test(s); if (b) this.rays = (this.rays || 0) + 1; return b && this.real(b);
  }
  within(x, z, r) { const R = Math.ceil(r / CELL); for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (const s of [...(this.cells.get(key(x + i * CELL, z + j * CELL)) || [])]) if (hypot(s.x - x, s.z - z) < r) this.wake(s); }
}
void sqrt;
