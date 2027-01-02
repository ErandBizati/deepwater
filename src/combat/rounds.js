// Everything that flies from a hand weapon: bullets, pellets, rockets, grenades, bottles, harpoons, flares. Fixed 60 Hz, a pool, no three import.
// W = { solids, world, ocean, on(type, data) }: `on` draws and sounds; this file only decides what is hit and what it does.
import { WEAPONS, STUFF, stuffOf, meet, drag, force } from './arms.js';
import { hurtProp } from '../sim/props.js';
export const CAP = 260; const clamp = (x, a, b) => x < a ? a : x > b ? b : x, d3 = [0, 0, 0], l3 = [0, 0, 0];
const pool = { vessel: null, room: -1, level: 0 } /* filled by G.sim.wetAt */, TICK = 1 / 60, WET = 837; // water against air: how much sooner a round is stopped
export class Rounds {
  constructor(W) { this.W = W; this.list = []; this.free = []; this.t = 0; this.shots = 0; this.hits = 0; for (let i = 0; i < CAP; i++) this.free.push({ p: [0, 0, 0], q: [0, 0, 0], v: [0, 0, 0] }); }
  /** from, dir (unit), o: { by, vel, skip, power } */
  add(w, from, dir, o = {}) {
    if (!isFinite(from[0] + from[1] + from[2] + dir[0] + dir[1] + dir[2])) return null; const r = this.free.pop() || this.steal(); if (!r) return null;
    const u = o.vel, k = (o.speed ?? w.v0); for (let i = 0; i < 3; i++) { r.p[i] = r.q[i] = from[i]; r.v[i] = dir[i] * k + (u ? u[i] : 0); }
    r.w = w; r.by = o.by || null; r.skip = o.skip || r.by; r.ship = o.ship || null; r.age = 0; r.k = drag(w); r.mm = w.mm; r.bounces = 0; r.fuse = w.fuse || 0; r.stuck = null; /* the pool: nothing of its last flight may stay */ r.rest = r.quiet = false; r.n = r.dirs = null; r.spinA = 0; r.live = true; r.wet = from[1] < 14 && this.under(from[0], from[1], from[2]); r.seen = this.shots++; r.trace = w.tracer && r.seen % w.tracer === 0 || !!w.shell; r.life = w.shell ? (w.shell === 'flare' ? 9 : 14) : Math.min(5, w.range * 3 / w.v0 + .3); this.list.push(r); return r;
  }
  steal() { for (let i = 0; i < this.list.length; i++) if (!this.list[i].w.shell) return this.drop(i); return null; }
  drop(i) { const r = this.list[i], L = this.list; r.live = false; r.stuck = r.by = r.skip = r.ship = null; L[i] = L[L.length - 1]; L.pop(); return r; }
  kill(r) { const i = this.list.indexOf(r); if (i >= 0) this.free.push(this.drop(i)); }
  clear() { while (this.list.length) this.free.push(this.drop(this.list.length - 1)); }
  /** Is this point in water: the sea, but not the dry inside of a hull below the waterline. G.sim.wetAt (src/sim) knows it exactly when it is there. */
  under(x, y, z) {
    const G = this.W.G, S = G?.sim; if (S?.wetAt) { const d = S.wetAt(x, y, z, pool); return d > 0; } pool.level = this.W.ocean.heightAt(x, z); if (y >= this.W.ocean.heightAt(x, z)) return false;
    for (const V of this.W.world.vessels || []) for (const b of V.bodies) { const A = b.aabb; if (!b.alive || b.pending || !A || x < A[0] || x > A[3] || y < A[1] || y > A[4] || z < A[2] || z > A[5] || !V.inRoom) continue; V.toRest(b, x, y, z, l3); if (V.inRoom(l3[0], l3[1], l3[2]) >= 0) return y < V.waterLevelAt(l3[0], l3[1], l3[2]); } return true;
  }
  /** Nearest thing on the way. The shooter's own ship is only passed over for the first metres, while the round is still inside the muzzle's own guard rail. */
  cast(r, from, dir, len) { const h = this.W.solids.raycast(from, dir, len, { skip: r.skip }); return this.W.indoor?.(from, dir, h ? h.dist : len) || h; }
  step(dt) {
    this.t += dt; const L = this.list; for (let i = L.length - 1; i >= 0; i--) { const r = L[i]; if (!r) continue; r.age += dt; for (let e = 0; e < 3; e++) r.q[e] = r.p[e]; if (!this.fly(r, dt)) this.kill(r); }
  }
  fly(r, dt) {
    const w = r.w, W = this.W; if (r.age > r.life && !r.fuse) return w.shell === 'rocket' ? (this.burst(r), false) : false;
    if (r.fuse && r.age >= r.fuse) { this.burst(r); return false; }
    if (r.stuck) return this.ride(r); if (r.rest) return true;
    if (r.wet && w.shell) { r.v[1] -= 4 * dt; if (w.shell !== 'harpoon') { const f = 1 - 3 * dt; r.v[0] *= f; r.v[1] *= f; r.v[2] *= f; } } else force(w, r.v, r.age, dt);
    let left = dt, look = r.wet; for (let n = 0; n < 5 && left > 1e-6; n++) {
      const s = Math.hypot(r.v[0], r.v[1], r.v[2]); if (!(s > .05)) { if (!w.shell) return false; r.rest = true; return true; } if (r.wet && !w.shell && s < 18) return false; const k = r.k * (r.wet ? WET : 1), v = r.v, len = k > 1e-7 ? Math.log1p(k * s * left) / k : s * left, slow = q => { if (k > 1e-7) { const f = Math.exp(-k * q); v[0] *= f; v[1] *= f; v[2] *= f; left -= Math.expm1(k * q) / (k * s); } else left -= q / s; }; d3[0] = r.v[0] / s; d3[1] = r.v[1] / s; d3[2] = r.v[2] / s;
      if (look) { look = false; const y = r.p[1] + d3[1] * .1; if (r.wet && !this.under(r.p[0] + d3[0] * .1, y, r.p[2] + d3[2] * .1) && (pool.room >= 0 || y > pool.level + .1)) { r.wet = false; continue; } } /* out of the sea, or through a wall into a dry room */
      const h = this.cast(r, r.p, d3, len + .02); let wet = -1; const to = h ? Math.max(0, Math.min(len, h.dist - .02)) : len /* what lies behind the wall it meets does not count yet */, y1 = r.p[1] + d3[1] * to; if (y1 < 14 && !r.wet) { const x1 = r.p[0] + d3[0] * to, z1 = r.p[2] + d3[2] * to; if (this.under(x1, y1, z1)) { const sea = pool.level; wet = r.p[1] > sea ? clamp((r.p[1] - sea) / Math.max(1e-4, r.p[1] - y1), 0, 1) * to : 0; } }
      if (wet >= 0 && (!h || wet < h.dist)) { for (let e = 0; e < 3; e++) r.p[e] += d3[e] * wet; slow(wet); left -= 1e-5; if (!this.water(r, s, wet > 0)) return false; continue; }
      if (!h) { for (let e = 0; e < 3; e++) r.p[e] += d3[e] * len; slow(len); break; }
      slow(Math.max(0, h.dist)); for (let e = 0; e < 3; e++) r.p[e] = h.point[e]; if (!this.meets(r, h, Math.hypot(v[0], v[1], v[2]))) return false; if (r.stuck || r.rest) return true; look = r.wet;
    }
    if (!isFinite(r.p[0] + r.p[1] + r.p[2] + r.v[0] + r.v[1] + r.v[2])) return false; return r.p[1] > -60;
  }
  /** top: it came in through the surface, not through a wall into a flooded room. */
  water(r, s, top = true) { const w = r.w, flat = top ? -d3[1] : 1; if (top && w.shell !== 'flare') this.W.on('water', r, s); if (w.shell === 'fire') { this.fire(r, true); return false; } if (w.shell === 'rocket' || w.shell === 'nade') { this.burst(r); return false; } if (!w.shell && flat < .12 && r.bounces < 2 && this.W.world.random() < .5) { r.bounces++; r.v[1] = Math.abs(r.v[1]) * .6; r.v[0] *= .6; r.v[2] *= .6; r.p[1] += .05; return true; } if (w.shell === 'hand' || w.shell === 'sticky') { r.v[0] *= .2; r.v[1] *= .2; r.v[2] *= .2; r.p[1] -= .1; r.wet = true; return true; } if (w.shell === 'flare') return false; r.wet = true; for (let e = 0; e < 3; e++) { r.v[e] *= .92; r.p[e] += d3[e] * .02; } return true; }
  /** r met h at speed s, flying along d3. False = its flight ends. */
  meets(r, h, s) {
    const w = r.w, stuff = stuffOf(h), n = h.normal, c = clamp(-(d3[0] * n[0] + d3[1] * n[1] + d3[2] * n[2]), 0, 1), dir = [d3[0], d3[1], d3[2]]; this.hits++;
    switch (w.shell) {
      case 'rocket': case 'nade': if (r.age < (w.shell === 'nade' ? .12 : .05)) { this.strike(r, h, dir, .5 * w.mass * s * s, w.mass * s, .02); /* too close to be armed: still a hard lump */ this.W.on('hit', r, { h, stuff, act: 'stop', s }); return false; } if (w.jet) this.strike(r, h, dir, w.jet, 900, .06); this.burst(r, n); return false;
      case 'fire': if (h.kind === 'vehicle') this.strike(r, h, dir, 4000, 0, .4, 'stop', 0, 'burn'); this.fire(r, false, h); return false;
      case 'sticky': this.stick(r, h); this.W.on('stick', r, h); return true;
      case 'flare': r.v[0] = r.v[2] = 0; this.stick(r, h); if (h.ref && this.W.heat) this.W.heat(h.point, .8, 700, r.by); if (h.kind === 'monster' || h.kind === 'being' || h.kind === 'craft' || h.kind === 'vehicle') this.strike(r, h, dir, 1500, 0, .05, 'stop', 0, 'burn'); return true;
      case 'harpoon': this.strike(r, h, dir, .5 * w.mass * s * s, w.mass * s, .012); this.stick(r, h); this.W.on('hit', r, { h, stuff, act: 'stick', s }); r.fuse = r.age + 12; r.quiet = true; return true;
      case 'hand': { const v = r.v, vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2], b = stuff === 'sand' || stuff === 'flesh' ? .15 : .38; for (let e = 0; e < 3; e++) v[e] = (v[e] - n[e] * vn) * .56 - n[e] * vn * b + (h.vel ? h.vel[e] * .28 : 0); for (let e = 0; e < 3; e++) r.p[e] += n[e] * .04; if (s > 1.5) this.W.on('clink', r, { h, s }); if (n[1] > .5 && Math.hypot(v[0], v[1], v[2]) < 1.1) this.stick(r, h); return true; }
    }
    if (h.kind === 'person' && h.ref === r.by) { for (let e = 0; e < 3; e++) r.p[e] += dir[e] * .3; return true; } /* out of the shooter's own hands */
    const m = meet(w, s, stuff, c, r.mm, h.thickness), E = .5 * w.mass * s * s, keep = m.act === 'stop' ? 0 : m.left; this.strike(r, h, dir, E * (1 - keep * keep), w.mass * s * (1 - keep * (m.act === 'bounce' ? .3 : 1)), w.d / 2, m.act, E * keep * keep); this.W.on('hit', r, { h, stuff, act: m.act, s, dir, c });
    if (m.act === 'through' && h.kind === 'vessel' && stuff !== 'wood') this.leak(h, dir);
    if (m.act === 'stop' || s * keep < 60 || r.bounces >= 3) return false; r.bounces++; const v = r.v;
    if (m.act === 'bounce') { const vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2], q = this.W.world; for (let e = 0; e < 3; e++) { v[e] = (v[e] - 1.6 * vn * n[e]) * keep + (q.random() - .5) * s * .06; r.p[e] += n[e] * .03; } return true; }
    const thick = h.deep || Math.max(.02, (STUFF[stuff].wall / 1000) / Math.max(.25, c)) + (h.kind === 'vessel' ? h.ref.bp.cell * .55 : .02); for (let e = 0; e < 3; e++) { v[e] = v[e] * keep + (this.W.world.random() - .5) * s * .04; r.p[e] += dir[e] * thick; } r.mm *= keep; return true;
  }
  /** A hole near the waterline lets some water in: the hull's own slow leak through a weakened plate. A few a second at most for one ship. */
  leak(h, dir) { const V = h.ref, p = h.point, W = this.W.world; if (!W.strike || !(p[1] < this.W.ocean.heightAt(p[0], p[2]) + .3) || this.t < (V.shotT || -9) + .2 && this.t >= (V.shotT || -9)) return; V.shotT = this.t; W.strike({ pos: p, dir, energy: 500, impulse: 0, radius: .01, mat: 'steel', what: 'fragment', vessel: V, body: h.body }); }
  /** One path for all harm: G.solids.strike. Loose objects are only pushed there, so what breaks or explodes is told here. The blow carries the hit record (see API.md). */
  strike(r, h, dir, energy, impulse, radius, act = 'stop', rest = 0, what = r.w.jet ? 'fragment' : 'bullet') {
    const s = { pos: h.point, dir, energy, impulse, radius: Math.max(.003, radius), mat: 'steel', what, by: r.by, weapon: r.w.id }; this.record(s, h, r.w.d || .04, act, rest); const q = this.W.solids.strike(s, h);
    if (h.kind === 'prop' && h.ref?.k) hurtProp(this.W.world, h.ref, energy, h.point[0], h.point[1], h.point[2]); return q;
  }
  record(s, h, calibre, act, rest) { s.point = h.point; s.calibre = calibre; s.act = act; s.bodyPart = h.kind === 'person' ? h.bone ?? null : null; s.exit = act === 'through' && h.kind === 'person' ? { point: [h.point[0] + s.dir[0] * .22, h.point[1] + s.dir[1] * .22, h.point[2] + s.dir[2] * .22], dir: s.dir, energy: rest } : null; this.last = s; }
  /** Stays on what it hit: in the frame of the body or person. */
  stick(r, h) {
    const n = h.normal; for (let e = 0; e < 3; e++) { r.v[e] = 0; r.p[e] += n[e] * .03; } r.n = [n[0], n[1], n[2]]; r.dirs = [d3[0], d3[1], d3[2]];
    if (h.kind === 'vessel') { const b = h.ref.bodies[h.body]; r.stuck = { v: h.ref, b, l: h.ref.toRest(b, r.p[0], r.p[1], r.p[2], [0, 0, 0]) || null }; r.stuck.l ||= null; if (!r.stuck.l) { const l = [0, 0, 0]; h.ref.toRest(b, r.p[0], r.p[1], r.p[2], l); r.stuck.l = l; } }
    else if (h.ref && h.ref.pos) r.stuck = { o: h.ref, l: [r.p[0] - h.ref.pos[0], r.p[1] - h.ref.pos[1], r.p[2] - h.ref.pos[2]] }; else if (h.ref && h.ref.p) r.stuck = { o: { pos: h.ref.p, gone: false, prop: h.ref }, l: [r.p[0] - h.ref.p[0], r.p[1] - h.ref.p[1], r.p[2] - h.ref.p[2]] }; else r.rest = true;
  }
  ride(r) { const s = r.stuck; if (s.v) { if (!s.b.alive || !this.W.world.vessels.includes(s.v)) { r.stuck = null; return true; } s.v.restToWorld(s.b, s.l[0], s.l[1], s.l[2], r.p); } else { const o = s.o; if (o.gone || o.prop && !o.prop.alive) { r.stuck = null; return true; } for (let e = 0; e < 3; e++) r.p[e] = o.pos[e] + s.l[e]; } return isFinite(r.p[0] + r.p[1] + r.p[2]); }
  burst(r) { const b = r.w.blast; if (r.quiet || !b) return; const n = r.n, p = [r.p[0] + (n ? n[0] * .1 : 0), r.p[1] + (n ? n[1] * .1 : .1), r.p[2] + (n ? n[2] * .1 : 0)], k = this.W.world.events.length; this.W.world.explode(p, b[0], b[1]); const E = this.W.world.events; for (let i = Math.max(0, k - 1); i < E.length; i++) if (E[i].type === 'explosion') { E[i].by = r.by; E[i].weapon = r.w.id; } this.W.on('burst', r, p); if (r.w.frags) this.splinters(r, p); }
  /** Splinters of a burst: how many reach somebody falls with the square of the distance, and each flies a real line, so a wall, a hull or another body stops it. At most 24 people and 14 marks a burst. */
  splinters(r, p) {
    const W = this.W, N = r.w.frags, far = Math.min(16, Math.sqrt(N * .04 / .08)), P = W.G?.people, L = [], C = P?.crowd; if (this.under(p[0], p[1], p[2])) return; const see = (x, y, z, q) => { const d = Math.hypot(x - p[0], y - p[1], z - p[2]); if (d < far && d > .05) L.push({ d, x, y, z, q }); };
    for (const q of P?.near?.(p[0], p[2], far) || []) if (!q.gone) see(q.pos[0], q.pos[1] + (q.state === 'stand' ? 1.05 : .25), q.pos[2], q); if (C?.st) for (let i = 0; i < C.top; i++) if (C.st[i] && Math.abs(C.wx[i] - p[0]) < far && Math.abs(C.wz[i] - p[2]) < far) see(C.wx[i], C.wy[i] + 1.05, C.wz[i], null);
    L.sort((a, b) => a.d - b.d); const rnd = () => W.world.random(), one = (x, y, z, max, who) => { const l = Math.hypot(x, y, z) || 1, d = [x / l, y / l, z / l], h = W.solids.raycast(p, d, max, { skip: null }); if (!h || who && h.kind !== 'person') return false; const e = 420 * Math.exp(-h.dist / 9), s = { pos: h.point, dir: d, energy: e, impulse: .4, radius: .003, mat: 'steel', what: 'fragment', by: r.by, weapon: r.w.id }; this.record(s, h, .005, 'stop', 0); if (who || h.kind !== 'person') { W.solids.strike(s, h); if (h.kind === 'prop' && h.ref?.k) hurtProp(W.world, h.ref, e, h.point[0], h.point[1], h.point[2]); if (!who) W.on('chip', h, d); } return true; };
    for (const q of L.slice(0, 24)) { const want = N * .5 / (12.57 * q.d * q.d); let n = Math.floor(want) + (rnd() < want % 1 ? 1 : 0); n = Math.min(5, n); for (let i = 0; i < n; i++) one(q.x - p[0] + (rnd() - .5) * .34, q.y - p[1] + (rnd() - .5) * 1.1, q.z - p[2] + (rnd() - .5) * .34, q.d + .8, true); }
    for (let i = 0; i < 14; i++) { const a = rnd() * 6.283, y = rnd() * 1.3 - .3; one(Math.cos(a), y, Math.sin(a), 9, null); }
  }
  fire(r, wet, h) { this.W.on('fire', r, { wet, h }); if (!wet || true) this.W.heat?.(r.p, wet ? 1.2 : 2.4, 900, r.by, true); }
}
for (const k in WEAPONS) WEAPONS[k].id = k; void TICK;
