// What a nuclear burst does to the world around it: heat with the flash, spray ring and foam under the front, waves, things torn loose, suction, islands, falling water and embers afterwards.
// Owned by weapons.js. It only drives the ordinary systems (waves, ripples, thermal, objects, people, ship life, terrain, effects); clear() takes back all of it.
import { clamp } from './math.js'; import { env } from '../core/env.js'; const s01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
import { F as FREIGHTER } from '../ship/hull.js';
const R = Math.random, rr = (a, b) => a + (b - a) * Math.random(), gs = () => (R() + R() + R() - 1.5) * .8, len = Math.hypot, now = () => performance.now(), ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const NEAR = 1500, FIRES = 9;
/** White water round the column that a closing crater throws up, and the splash when it falls back. at(seconds, fn) runs fn later. */
export function crest(wf, x, z, h, W, at) { if (!wf?.column || !(h.t1 > 0)) return; for (const f of [.2, .5]) at(h.t1 + f * h.tj, () => wf.column({ pos: [x, 0, z], radius: W * (.10 + .06 * f), height: h.hj * (.55 - .5 * f), strength: 1 })); at(h.slam, () => wf.column({ pos: [x, 0, z], radius: W * .25, height: h.hj * .4, strength: 1 })); }

export class Burst {
  constructor(G) { this.G = G; this.list = []; this.q = []; this.qi = 0; this.waves = []; this.fires = []; this.torches = []; this.pull = []; this.smoke = []; this.ruins = []; this.cpu = 0; const T = G.terrain; if (T) { T.onFire = L => this.blaze(L); T.ready?.then?.(() => { if (T.buoys) T.buoys.onSplash = p => this.G.waterFx?.splash?.({ pos: p, radius: 1.6, energy: 6e5, kind: 'impact' }); }); } }
  wave(o) { const w = this.G.ocean.addWave?.(o); if (w) { this.waves.push(w); if (this.waves.length > 60) this.waves = this.waves.filter(q => q.alive); } return w; }
  /** f: the front of the burst. land: burst over land; dep: depth of water under it. */
  start(f, kind, kt, land, sea, y, dep) {
    const k = Math.cbrt(kt / 20), G = this.G, q = { f, kind, kt, k, x: f.x, z: f.z, y, sea, land, dep, t: 0, ring: null, rs: 0, seen: new Set(), step: 0, drops: 0, wet: !land && kind !== 'airburst' };
    // hull damage and push of these fronts: conventional ones keep the plain numbers
    f.push = kind === 'underwater' ? 1.2 : 2.4; f.bite = kind === 'underwater' ? 1 : 1.55; f.flashed = true; if (kind !== 'underwater') { let a = 20, b = 4e4; for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (f.peakAt(m) > 6e4) a = m; else b = m; } const h = Math.max(0, f.y - sea); if (a > h) this.ruins.push([f.x, f.z, Math.sqrt(a * a - h * h)]); if (this.ruins.length > 8) this.ruins.shift(); } this.list.push(q); if (this.list.length > 4) this.drop(this.list.shift());
    if (!land) this.sea(q); if (kind !== 'underwater') { this.flash(q); this.town(q); } G.terrain?.scorch?.(f, kind); return q;
  }
  drop(q) { q.ring?.remove(.4); q.ring = null; }
  // ------------------------------------------------------------------------------------------------ sea
  sea(q) {
    const { x, z, kind, dep, G } = { ...q, G: this.G }, k = Math.min(q.k, 3.7 + .6 * Math.log2(Math.max(1, q.k / 3.7))) /* past a megaton the sea under it is simply gone: a hole wider than the bay is deep adds nothing */, cap = Math.max(1.5, dep * .55), ring = (H, W, foam, grow) => { H = Math.min(H, cap); const L = Math.max(16, 9.5 * H); const c = 1.7 * Math.sqrt(1.561 * L); return this.wave({ kind: 'ring', x, z, height: H, length: L, width: W, speed: c, grow, foam, life: clamp(5200 / c, 45, 150) }); };
    if (kind === 'airburst') { // pressed down by the blast, boiled by the flash, then it swings back
      const R0 = 150 * k; this.wave({ kind: 'hump', x, z, height: -Math.min(5.5 * k ** .6, dep * .4), width: R0, grow: .35, foam: 1, life: 2.6 });
      this.later(q, 1.7, () => { this.wave({ kind: 'hump', x, z, height: Math.min(6 * k ** .6, dep * .4), width: R0 * .7, grow: .8, foam: 1, life: 4 }); ring(7.5 * k ** .75, 260 * k, 1.5, .8); });
    } else {
      const uw = kind === 'underwater', H = (uw ? 34 : 24) * k ** .85, W = (uw ? 165 : 120) * k, h = this.wave({ kind: 'hole', x, z, height: Math.min(H, dep * .8), width: W, rings: false, foam: 1.3 }), slam = h?.slam ?? 1.3 * Math.sqrt(W);
      this.later(q, uw ? 1.2 : .7, () => ring((uw ? 25 : 17) * k ** .8, 2.4 * W, 1.5, .7)); this.later(q, slam, () => ring((uw ? 15 : 10) * k ** .8, 1.8 * W, 1.4, 1)); // the second one leaves when the crater slams shut
      const wf = G.waterFx, r = (uw ? 80 : 62) * k; wf?.column?.({ pos: [x, q.sea, z], radius: Math.min(r, 170), height: Math.min(r * 4.2, 620), strength: 1.4 });
      if (h?.t1) crest(wf, x, z, h, W, (t, fn) => this.later(q, t, fn));
    }
    this.later(q, kind === 'airburst' ? 3 : 9, () => this.wave({ kind: 'hump', x, z, height: .35, width: (kind === 'airburst' ? 210 : 300) * k, grow: 5, foam: .85, life: 75 }));
    const f = q.f; if (kind !== 'underwater') { let r = 40; while (r < 9000 && f.heatAt(r) > 18) r *= 1.15; this.G.substances?.slick?.ignite?.(x, z, r); } // oil afloat
  }
  later(q, t, fn) { (q.due ||= []).push({ t, fn }); }
  // ------------------------------------------------------------------------------------------------ heat: comes with the light
  flash(q) {
    const { G } = this, W = G.world, f = q.f, Q = this.q; if (this.qi) { Q.splice(0, this.qi); this.qi = 0; } const add = (d, fn) => Q.push({ d, fn, f }), at = p => len(p[0] - f.x, p[1] - f.y, p[2] - f.z);
    for (const V of W.vessels) for (const b of V.bodies) { if (!b.alive || b.pending || b.mass < V.bp.mass * .004) continue; const d = at(b.pos), J = f.heatAt(Math.max(20, d - b.radius)); if (J < 3 || !G.substances?.thermal) continue; const job = { b, J: r => f.heatAt(Math.max(5, r)), src: [f.x, f.y, f.z], at: 0, hits: [] }; add(d, () => { if (!W.vessels.includes(V) || !b.alive) return true; if (!job.ready) { G.substances.thermal(V); return !(job.ready = true); } const done = G.substances.thermal(V).flash(job, 24000, G.ocean.heightAt(b.pos[0], b.pos[2])); if (done) this.paint(V, b, job.hits, f); return done; }); }
    for (const p of W.props) if (p.alive && !p.ghost && f.heatAt(at(p.p)) > 10) add(at(p.p), () => { if (!p.alive || p.sub > .9 || this.shaded(p.p, f, p.rad + .5)) return true; const J = f.heatAt(at(p.p)); p.burnt = Math.min(1, (p.burnt || 0) + J / 90); if (J > 22) G.objects?.ignite?.(p, true); return true; });
    G.shipLife?.flash?.(f); const P = G.people, C = P?.crowd; if (C) for (let i = 0; i < C.top; i++) { if (!C.st[i]) continue; const id = C.id[i], a = [C.wx[i], C.wy[i] + 1.4, C.wz[i]], d = at(a), J = f.heatAt(d); if (J < .8) continue; add(d, () => { if (C.id[i] === id && C.st[i]) { a[0] = C.wx[i]; a[1] = C.wy[i] + 1.4; a[2] = C.wz[i]; P.flash(i, J, this.shaded(a, f, .5), f); } return true; }); }
    Q.sort((a, b) => a.d - b.d);
  }
  shaded(p, f, gap) { const x = f.x - p[0], y = f.y + 20 - p[1], z = f.z - p[2], d = len(x, y, z) || 1; return !!this.G.world.raycast([p[0] + x / d * gap, p[1] + y / d * gap, p[2] + z / d * gap], [x / d, y / d, z / d], Math.min(260, d), true); }
  /** Paint and tarred rope smoke where the flash struck. */
  paint(V, b, hits, f) { for (const h of hits) this.smoke.push({ V, b, h, t: rr(0, .35), f, n: h[3] > 30 ? 3 : h[3] > 12 ? 2 : 1 }); if (this.smoke.length > 260) this.smoke.splice(0, this.smoke.length - 260); }
  smokes(dt) {
    const fx = this.G.effects; let n = 0; for (let i = this.smoke.length - 1; i >= 0 && n < 10; i--) { const s = this.smoke[i]; if ((s.t -= dt) > 0) continue; if (!s.b.alive || --s.n < 0) { this.smoke.splice(i, 1); continue; } s.t = rr(.35, .9); n++; const m = s.b.matrix, h = s.h, x = m[0] * h[0] + m[4] * h[1] + m[8] * h[2] + m[12], y = m[1] * h[0] + m[5] * h[1] + m[9] * h[2] + m[13], z = m[2] * h[0] + m[6] * h[1] + m[10] * h[2] + m[14], d = len(x - s.f.x, z - s.f.z) || 1, g = rr(.10, .34), c = V2(s.V);
      fx.blastPuff(x, y, z, (x - s.f.x) / d * -2 + rr(-1, 1), rr(1, 4), (z - s.f.z) / d * -2 + rr(-1, 1), rr(2.4, 5), c * rr(1, 2), c * rr(3.5, 7), .62, g, g * .97, g * .93, true); }
  }
  // ------------------------------------------------------------------------------------------------ the front
  step(dt) {
    const t0 = now(); if (this.q.length) { const end = t0 + .9; do { const j = this.q[this.qi]; let done = true; try { done = j.fn(); } catch (e) { console.error('flash', e); } if (done) this.qi++; } while (this.qi < this.q.length && now() < end); if (this.qi >= this.q.length) this.q.length = this.qi = 0; }
    if (env.ash && dt > 0) env.ash.k = env.ash.wet = 0; if (this.smoke.length) this.smokes(dt); for (let i = this.list.length - 1; i >= 0; i--) { const q = this.list[i]; q.t += dt; if (q.due) for (let j = q.due.length - 1; j >= 0; j--) if (q.t >= q.due[j].t) q.due.splice(j, 1)[0].fn(); if (!q.over) this.front(q, dt); this.after(q, dt); if (q.over && q.t > (q.ash ? 230 : 80) && !q.due?.length) this.list.splice(i, 1); }
    if (this.pull.length) this.suction(dt); if (this.fires.length) this.burn(dt); this.cpu = now() - t0;
  }
  front(q, dt) {
    const f = q.f, r = f.r, P = f.peakAt(Math.max(r, 5)), h = Math.max(0, f.y - q.sea), a = q.rs, b = r > h ? Math.sqrt(r * r - h * h) : 0; q.rs = b; if (f.done || f.gone || P < 1100) { q.over = true; this.drop(q); return; } if (!(b > a)) return; const uw = q.kind === 'underwater';
    { const kPa = P / 1e3, A = Math.min(3.4, .3 + .27 * Math.pow(kPa, .62)) * (uw ? .6 : 1), white = 1.25 * ss(1.2, 6, kPa) * (1 - ss(1800, 3400, b)); /* the foam map ends some kilometres out: a wider ring would show its edge */ // a white ring that rides on the front: the driven kind of ring wave has no speed of its own
      if (!q.ring) q.ring = this.wave({ kind: 'ring', x: f.x, z: f.z, height: A, length: 46, width: 2 * b, speed: 0, grow: .02, life: 60, white, driven: true }); const o = q.ring?.o; if (o) { o.width = 2 * b; o.height = A; o.white = white; o.length = clamp(20 + b * .06, 34, 120); } }
    this.shell(q, a, b, P, dt);
    for (const V of this.G.world.vessels) for (const B of V.bodies) { if (!B.alive || q.seen.has(B)) continue; const d = len(B.pos[0] - f.x, B.pos[1] - f.y, B.pos[2] - f.z); if (d - Math.min(B.ez || 12, 20) > r) continue; q.seen.add(B); this.strike(q, V, B, d); }
    this.cars(f);
    if (q.seenProps !== true) { for (const p of this.G.world.props) if (p.alive && !p.boat) { const d = len(p.p[0] - f.x, p.p[1] - f.y, p.p[2] - f.z); if (d >= f.prevR && d < r && f.peakAt(d) > 3e3) this.pull.push({ p, t: .25 + .22 * Math.cbrt(q.kt), dur: .6, P: f.peakAt(d), f }); } }
  }
  /** Spray (dust over land) whipped up along the shell between surface radii a and b, dense where the camera can see it. */
  shell(q, a, b, P, dt) {
    const { G } = this, c = G.camera.position, fx = G.effects, T = G.terrain, O = G.ocean, kPa = P / 1e3, f = q.f, dx = c.x - f.x, dz = c.z - f.z, dc = len(dx, dz) || 1, ac = Math.atan2(dz, dx), H = Math.min(46, 2.5 + 1.15 * Math.pow(kPa, .72)), wind = Math.min(230, 2.4 * kPa), near = Math.abs(dc - b);
    q.acc = (q.acc || 0) + (b - a); const gap = Math.max(5, H * .55); let rows = 0; if (near < NEAR * 1.9 || b < 900 * q.k) while (q.acc > gap && rows < 3) { q.acc -= gap; rows++; const rb = b - q.acc; if (rb < 5) continue; const w = Math.min(3.14, (260 + near * .62) / rb), n = clamp(Math.round(rb * 2 * w / (H * 2.1)), 4, 20);
      for (let i = 0; i < n; i++) { const an = ac + (w > 3 ? rr(-3.1416, 3.1416) : gs() * w), co = Math.cos(an), si = Math.sin(an), r = rb + rr(-gap, gap) * .5, x = f.x + co * r, z = f.z + si * r, gnd = T?.heightAt(x, z) ?? -99, sea = O.heightAt(x, z), land = gnd > sea, far = len(x - c.x, z - c.z), s = H * rr(.6, 1.2) * (1 + far * .00035); if (far < 9) continue; const y = Math.max(gnd, sea), v = wind * rr(.12, .34);
        if (land) { const g = rr(.42, .62); fx.blastPuff(x, y + s * .25, z, co * v, H * rr(.25, .8), si * v, far < 220 ? rr(.8, 1.4) : rr(2.4, 5), s * .6, s * rr(1.8, 3), .1 + .5 * Math.min(1, far / 400), g, g * .86, g * .66, true); }
        else fx.blastPuff(x, y + s * .2, z, co * v, H * rr(.5, 1.15), si * v, far < 220 ? rr(.55, 1) : rr(1.1, 2.3), s * .42, s * rr(1.1, 1.8), .12 + .66 * Math.min(1, far / 400), .95, .97, 1, false, y); }
    } if (q.acc > gap * 4) q.acc = 0;
    // streaked foam and torn water close by
    const M = O.ripples; if (M && near < 260 && kPa > 1.8) { const n = Math.min(34, 4 + (b - a) * 4 | 0), w = Math.min(3.14, 230 / b); for (let i = 0; i < n; i++) { const an = ac + rr(-w, w), co = Math.cos(an), si = Math.sin(an), r = rr(a, b), x = f.x + co * r, z = f.z + si * r; if ((T?.heightAt(x, z) ?? -9) > -.3) continue; const l = rr(3, 11) * (R() < .3 ? 1.6 : 1), k = Math.min(1, .25 + kPa * .03) * rr(.35, 1); M.add(x, z, l, rr(.45, 1.1), co, si, -.12 * k, 0, .8 * k, .6 * k, 0);
      if (len(x - c.x, z - c.z) < 170 && i < 5 && G.waterFx?.puff) { const s = Math.min(2.2, .8 + kPa * .02), W = rr(3, 8) * s; for (let j = 0; j < 12; j++) { const e = (R() + R() - 1) * W, X = x - si * e + co * rr(-1.5, 1.5), Z = z + co * e + si * rr(-1.5, 1.5), y = O.heightAt(X, Z), v = wind * rr(.05, .3); G.waterFx.puff(X, y, Z, co * v, rr(1, 5) * s, si * v, rr(.10, .26) * s, 2, y, .8, 1, rr(0, .25), rr(.14, .28), rr(.25, .6)); } /* crests torn off in long rags, not balls */ } } }
  }
  /** Cars and lorries in the shell just swept: thrown, crushed on the near side, alight where the flash was fierce. A few a step, the rest a moment later. */
  cars(f) {
    const S = this.G.vehicles; if (!S?.list) return; const D = f.cars ||= new Set(), c = this.G.camera.position; let left = 6, coal = 24, fly = 0; for (const v of S.list) if (v.flung && !v.asleep) fly++;
    for (const v of S.list) { if (D.has(v) || !v.push) continue; const p = v.pos, x = p[0] - f.x, y = p[1] - f.y, z = p[2] - f.z, d = len(x, y, z) || 1; if (d > f.r) continue; const kPa = f.peakAt(d) / 1e3; if (kPa < 5) { D.add(v); continue; }
      if (kPa > 60 && !v.deck && v !== S.me && (fly >= 12 || len(p[0] - c.x, p[2] - c.z) > 260)) { if (!coal--) break; D.add(v); this.char(S, v, x, z, kPa); continue; }
      if (!left--) break; D.add(v); fly++; v.flung = true; if (v.rail) S.traffic?.free?.(v); const h = len(x, z) || 1, dv = Math.min(38, kPa * .3) * Math.sqrt(Math.min(1.6, 1500 / (v.mass || 1500))), J = (v.mass || 1500) * dv, n = [x / h, 0, z / h]; v.push([p[0] - n[0] * .6, p[1] + .2, p[2] - n[2] * .6], [n[0] * J, J * .35, n[2] * J]); if (dv > 2.5 && v.crumple && S.inward) { const s = v.spec, q = v.toLocal?.(p[0] - n[0] * 3, p[1] + .8, p[2] - n[2] * 3, [0, 0, 0]); if (q && s) v.crumple([clamp(q[0], -s.L / 2, s.L / 2), clamp(q[1], .3, s.H), clamp(q[2], -s.W / 2, s.W / 2)], S.inward(v, n), clamp(dv * .04, .06, .7), 1.8, .5); v.crack = Math.min(1, (v.crack || 0) + dv * .08); v.health -= dv / 18; v.engine = Math.max(0, v.engine - dv / 30); } if (f.heatAt(d) > 45 || v.health < .2) v.fire = Math.max(v.fire || 0, .3); }
  }
  /** Where nothing is left standing a car out of sight is a burnt shell in one step: thrown aside, turned, a third of them on the roof, asleep from the start. */
  char(S, v, x, z, kPa) {
    if (v.rail) S.traffic?.free?.(v); v.auto = null; v.ai = false; v.dead = v.touched = true; v.engine = v.health = v.fire = 0; v.fuse = -1; v.crack = v.burnt = 1; for (const w of v.wheels || []) w.burst = true; for (const s of v.seats || []) if (s.person) { const p = s.person; s.person = null; if (v.driver === p) v.driver = null; p.leave?.([0, 0, 0]); p.hit?.({ pos: v.pos.slice(), dir: [0, 1, 0], energy: 1e5, impulse: 0, radius: .4, what: 'explosion' }); }
    const T = this.G.terrain, h = len(x, z) || 1, s = Math.min(26, kPa * .05) * R(), X = v.pos[0] + x / h * s + gs() * 2, Z = v.pos[2] + z / h * s + gs() * 2, g = T?.heightAt(X, Z) ?? v.pos[1]; if (!(g > .3)) return; const roof = R() < .34 && v.spec.cls === 'car', a = R() * 3.1416, t = roof ? 1.45 + R() * .2 : gs() * .05, ca = Math.cos(a), sa = Math.sin(a), ct = Math.cos(t), st = Math.sin(t); v.quat[0] = ca * st; v.quat[1] = sa * ct; v.quat[2] = -sa * st; v.quat[3] = ca * ct;
    v.pos[0] = X; v.pos[2] = Z; v.pos[1] = g + (roof ? Math.max(.4, v.spec.H - v.spec.cg[1]) * .9 : Math.max(.2, v.spec.cg[1] - .22)); for (let i = 0; i < 3; i++) v.vel[i] = v.ang[i] = 0; v.frame?.(); v.save?.(); v.asleep = true; v.base = { ref: null, body: null, p: v.pos.slice(), q: [0, 0, 0, 1], v: [0, 0, 0], check: R() * 30 | 0, slip: 0 };
  }
  /** Oil and water that run out of hulls far from the eye are not followed drop by drop: only while such a burst is under way. */
  drops() {
    const S = this.G.substances, F = S?.F; if (!F?.n || F.mid) return; const c = this.G.camera.position; for (let i = F.n - 1; i >= 0; i--) if (Math.abs(F.x[i] - c.x) + Math.abs(F.z[i] - c.z) > 900) F.kill(i); for (let i = S.taps.length - 1; i >= 0; i--) { const h = S.taps[i]; if (h.leak && Math.abs(h.pos[0] - c.x) + Math.abs(h.pos[2] - c.z) > 900) h.remove(); }
  }
  /** Does (x, z) lie where nothing was left standing? For whoever puts new cars and walkers on the streets. */
  ruined(x, z) { for (const r of this.ruins) if ((x - r[0]) ** 2 + (z - r[1]) ** 2 < r[2] * r[2]) return true; return false; }
  /** Sea torn up along the side that faces the burst: tongues of every width and height, one after the other as the front runs along her, torn off by the wind behind it. */
  thrown(q, b, kPa, ux, uz, lit, half, wide) {
    const { G } = this, F = G.waterFx, m = b.matrix, h = Math.min(40, (3 + kPa * .42) * Math.min(1.4, .4 + half / 60)), wind = Math.min(230, 2.4 * kPa), D = G.sky?._sun, S = env.u.uSunColor.value, dim = D ? clamp((D.r + D.g + D.b) * 1.1 / Math.max(S.r + S.g + S.b, .01), .25, 1) : 1; // in the light of the fireball not whiter than in the sun
    const n = Math.min(7, 2 + half / 22 | 0), L = F?.lod?.(b.pos[0], b.pos[1], b.pos[2], h + half) ?? .5, run = m[0] * ux + m[2] * uz; for (let i = 0; i < n; i++) {
      const s = rr(-.96, .96), w = Math.max(2, half * rr(.07, .3)), H = h * rr(.3, 1.1), t0 = Math.max(0, (s * run + 1) * half / 600 + rr(-.05, .4)), X0 = b.pos[0] + m[0] * s * half + m[8] * lit * (wide + 1.5), Z0 = b.pos[2] + m[2] * s * half + m[10] * lit * (wide + 1.5), sea = G.ocean.heightAt(X0, Z0); if ((G.terrain?.heightAt(X0, Z0) ?? -9) > sea) continue;
      if (F?.puff && kPa > 5) { for (let k = Math.round(L * clamp(8 + w * .9, 9, 34)); k > 0; k--) { const e = R() + R() - 1, g = H * (1 - .8 * e * e) * (.1 + .9 * R() ** 1.3), up = Math.sqrt(19.6 * g), v = wind * rr(.05, .26) * (.35 + .65 * g / h); F.puff(X0 + m[0] * e * w + rr(-2, 2), sea, Z0 + m[2] * e * w + rr(-2, 2), ux * v + gs() * 3, up, uz * v + gs() * 3, clamp(H, 1, 30) * rr(.08, .2), 5, sea, rr(.55, .95), dim, t0 + R() * .3, rr(.10, .2), rr(.4, .85), .6); } F.foam?.(X0, Z0, w * 1.3, -clamp(H * .04, .05, .8)); }
      for (let k = 0; k < 2; k++) { const e = gs(), g = rr(.62, .95) * dim, v = wind * rr(.05, .22); this.later(q, q.t + t0 + R() * .2, () => G.effects.blastPuff(X0 + m[0] * e * w, sea + H * rr(0, .3), Z0 + m[2] * e * w, ux * v, Math.sqrt(19.6 * H) * rr(.35, .8), uz * v, rr(1.3, 3.4), H * rr(.15, .35), H * rr(.6, 1.5), rr(.25, .65), g, g * 1.01, g * 1.03, false, sea)); } }
  }
  /** The front reaches a hull: water thrown up her side, deck cargo torn off, and the pull back a moment later. */
  strike(q, V, b, d) {
    const { G } = this, f = q.f, P = f.peakAt(d), kPa = P / 1e3; if (kPa < 1.5) return; const x = b.pos[0] - f.x, z = b.pos[2] - f.z, l = len(x, z) || 1, ux = x / l, uz = z / l, m = b.matrix, half = Math.max(2, (b.max[0] - b.min[0]) / 2), wide = Math.max(1, (b.max[2] - b.min[2]) / 2);
    if (b.mass > 2e3) this.pull.push({ V, b, t: .3 + .26 * Math.cbrt(q.kt), dur: .7 + .2 * Math.cbrt(q.kt), P, f, ux, uz });
    const lit = m[8] * ux + m[10] * uz < 0 ? 1 : -1, c = G.camera.position; if (len(b.pos[0] - c.x, b.pos[2] - c.z) < 4500) this.thrown(q, b, kPa, ux, uz, lit, half, wide);
    if (b === V.bodies[0] && kPa > 4) { const go = () => G.effects.gust?.(b.pos[0], b.pos[2], half * 1.4 + 40, ux * Math.min(150, 1.6 * kPa), uz * Math.min(150, 1.6 * kPa), 1.6); go(); this.later(q, q.t + .65, go); } /* funnel smoke and the dust of the blow go with the wind */
    if (kPa > 13 && V.bp.kind === 'freighter' && b === V.bodies[0]) this.containers(q, V, b, kPa, ux, uz);
    if (kPa > 16) for (let i = 0; i < Math.min(5, 1 + kPa / 25); i++) this.later(q, q.t + rr(0, .5), () => { if (!b.alive) return; const X = rr(b.min[0], b.max[0]) * .8, Y = b.max[1] * rr(.3, .85), Z = lit * wide * .7; G.effects.handle?.({ type: 'impact', pos: [m[0] * X + m[4] * Y + m[8] * Z + m[12], m[1] * X + m[5] * Y + m[9] * Z + m[13], m[2] * X + m[6] * Y + m[10] * Z + m[14]], strength: rr(.8, 2), normal: [ux, .5, uz] }); });
  }
  containers(q, V, b, kPa, ux, uz) { // stacks are cargo voxels; the upper boxes come off as real containers, two a frame
    const S = FREIGHTER.stacks, m = b.matrix, G = this.G, top = new Map(), R = () => G.world.random(), rr = (a, b) => a + (b - a) * R(); /* from the world's own generator, so that a run repeats */ for (const s of S) { const k = s.x + ',' + s.z, t = top.get(k); if (!t || t.y < s.y) top.set(k, s); }
    const side = m[8] * ux + m[10] * uz < 0 ? 1 : -1, L = [...top.values()].sort((a, e) => (e.z - a.z) * side + (R() - .5) * 6).slice(0, clamp(Math.round((kPa - 8) * .7), 3, 22)); L.forEach((s, i) => this.later(q, q.t + .02 + (i >> 1) * .034, () => {
      const K = V.cargo, at = S.indexOf(s); if (!b.alive || !K || K.gone[at] || !G.world.vessels.includes(V)) return; const P = K.release(at, G.world, 1); K.flag(); if (!P) return;
      const p = P.p, w = Math.min(34, 3 + kPa * .28) * rr(.6, 1.2); P.vel[0] += ux * w; P.vel[1] += 2 + w * rr(.15, .4); P.vel[2] += uz * w; P.ang[0] = rr(-1.5, 1.5); P.ang[1] = rr(-1, 1); P.ang[2] = rr(-1.5, 1.5); P.burnt = Math.min(.8, q.f.heatAt(len(p[0] - q.f.x, p[2] - q.f.z)) / 90); }));
  }
  suction(dt) { // the weaker half of the wave: everything is drawn back towards the burst
    for (let i = this.pull.length - 1; i >= 0; i--) { const s = this.pull[i]; if ((s.t -= dt) > 0) continue; const g = Math.min(dt, s.dur); s.dur -= dt; if (s.dur <= 0) this.pull.splice(i, 1); const w = s.P / 101325, wind = 240 * w / Math.sqrt(1 + .857 * w);
      if (s.p) { const p = s.p; if (!p.alive || p.sub > .6) continue; const x = p.p[0] - s.f.x, z = p.p[2] - s.f.z, d = len(x, z) || 1, a = Math.min(26, wind * .5) * g; p.still = 0; p.vel[0] -= x / d * a; p.vel[2] -= z / d * a; continue; }
      const b = s.b; if (!b.alive) continue; const m = b.matrix, A = (b.max[0] - b.min[0]) * Math.abs(m[8] * s.ux + m[10] * s.uz) * Math.min(24, b.max[1] - b.min[1]) * .6 + (b.max[2] - b.min[2]) * 12, J = Math.min(b.real() * 5, Math.min(s.P, 6e4) * .30 * A * (s.f.push || 1) * .5) * g; b.wake?.(); b.updateInverse?.(); b.impulse?.(b.pos[0], b.pos[1] + Math.min(12, (b.max[1] - b.min[1]) * .2), b.pos[2], -s.ux * J, 0, -s.uz * J); }
  }
  // ------------------------------------------------------------------------------------------------ afterwards
  after(q, dt) {
    const { G } = this, c = G.camera.position, d = len(c.x - q.x, c.z - q.z), k = Math.min(q.k, 8), fx = G.effects; this.heaven(q, dt); if (q.kt > 1000 && q.kind !== 'underwater') this.places(q); if (q.ash) { this.fallout(q, dt, c, d); this.smoulder(q, dt, c); } if (q.kt > 1000 && (q.dr = (q.dr || 0) - dt) < 0) { q.dr = .25; this.drops(); } if (q.t < 1 && q.kind === 'airburst' && !q.land) { const b = 150 * k; for (let i = 0; i < 3; i++) { const a = R() * 6.283, r = Math.sqrt(R()) * b, x = q.x + Math.cos(a) * r, z = q.z + Math.sin(a) * r, y = G.ocean.heightAt(x, z), s = rr(10, 24) * k ** .7; fx.blastPuff(x, y + s * .2, z, 0, rr(6, 20), 0, rr(2, 4), s * .6, s * 2, .6, .96, .97, 1, false, y); } } // flashed to steam
    if (!q.wet || q.t < 3.5 || q.t > 42) return; const reach = (q.kind === 'underwater' ? 1100 : 900) * k, g = ss(3.5, 7, q.t) * (1 - ss(20, 42, q.t)) * ss(reach * 1.2, reach * .35, d); // what went up comes down as rain, brine and lumps
    if (g > .02) { q.drops += 420 * g * dt; let n = Math.min(24, q.drops | 0); q.drops -= n; while (n-- > 0) { const a = R() * 6.283, r = 9 + 60 * R() ** .8, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, w = G.ocean.heightAt(x, z); fx._drop(x, Math.max(c.y, w) + rr(8, 26), z, rr(-1, 1), -rr(9, 16), rr(-1, 1), 3, rr(.0022, .0055), w, .4); } }
    if ((q.lump = (q.lump ?? 0) - dt) < 0 && q.t < 26) { q.lump = rr(.12, .5); const a = R() * 6.283, r = Math.sqrt(R()) * reach * .75, x = q.x + Math.cos(a) * r, z = q.z + Math.sin(a) * r; if ((G.terrain?.heightAt(x, z) ?? -9) < -1 && len(x - c.x, z - c.z) < 1600) G.waterFx?.splash?.({ pos: [x, G.ocean.heightAt(x, z), z], radius: rr(1, 4) * k ** .4, energy: rr(3e5, 6e6), kind: 'impact' }); }
  }
  /** Houses and heaps the flash reached: they burn once the front has gone over them (the front itself blows small flames out). Nearest to the eye first, a few a second. */
  town(q) {
    const { G } = this, C = G.city, F = G.fire, f = q.f; q.ash = q.kind === 'surface' || q.kt > 2000; if (!C?.near || !F?.ignite) return; let a = 20, b = 2e4; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (f.heatAt(m) > 32) a = m; else b = m; } const c = G.camera.position, L = []; for (const h of C.near(f.x, f.z, Math.min(a, 6000))) { const d = len(h.x - f.x, (h.y || 0) - f.y, h.z - f.z); if (d < a) L.push({ h, d, s: len(h.x - c.x, h.z - c.z) + R() * 320 }); }
    L.sort((a, b) => a.s - b.s); L.length = Math.min(L.length, 26); for (const { h, d } of L) this.later(q, (f.arrive?.(d) ?? d / 400) + rr(1.5, 14), () => { const l = len(f.x - h.x, f.z - h.z) || 1, w = Math.min(h.W || 10, h.D || 10) * .5, x = h.x + (f.x - h.x) / l * w, z = h.z + (f.z - h.z) / l * w; if (h.gone) { for (let i = 0; i < 3; i++) F.drop?.(h.x + gs() * w * 2, h.y || 0, h.z + gs() * w * 2); } else F.ignite([x, (h.y || 0) + Math.min(h.H || 6, 24) * rr(.15, .8), z], 5, .8); });
  }
  /** Places where cars are only drawn and would become whole, real cars near the eye: none are left behind the front where nothing stands. The list is emptied by its own clear(). */
  places(q) {
    const P = this.G.vehicles?.traffic?.lot; if (!P?.raze || (q.lotR || 0) >= 1e5) return; if (q.lotW === undefined) { let a = 20, b = 4e4; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (q.f.peakAt(m) > 6e4) a = m; else b = m; } q.lotW = a; }
    const r = Math.min(q.f.r, q.lotW), r0 = q.lotR || 0; if (r - r0 < 150 && r < q.lotW) return; P.raze(q.x, q.z, r); q.lotR = r >= q.lotW ? 1e5 : r;
  }
  /** Above a megaton: the sky turns brown and dark under the ash and the high cloud is swept aside (sky/sky.js reads env.ash); the front drives a wall of water before it also when the burst was on land. */
  heaven(q, dt) {
    const m = clamp(Math.log10(Math.max(q.kt, 1) / 1000) / 3, 0, 1); if (!(m > 0) || q.kind === 'underwater') return; const k = m ** .5 * s01((q.t - 5) / 42) * (1 - s01((q.t - 165) / 60)), a = env.ash ||= { x: 0, z: 0, r: 0, k: 0 }; if (k >= .02 && k > a.k) { a.x = q.x; a.z = q.z; a.r = Math.max(400, Math.min(6e4, q.f.r || 340 * q.t)); a.k = k; } /* the darkest burst counts; step() starts from nothing each time */
    a.wet = Math.max(a.wet || 0, m * .62 * s01((q.t - 78) / 26) * (1 - s01((q.t - 178) / 40))); // black rain washes the ash out of the air
    const c = this.G.camera.position, fx = this.G.effects, T = this.G.terrain; if (q.t > 13 && q.t < 85 && c.y < 900 && fx?._spark && Math.hypot(c.x - q.x, c.z - q.z) < 16000) { q.brand = Math.min(4, (q.brand || 0) + 9 * m * (1 - s01((q.t - 45) / 40)) * dt); // glowing pieces come down again, some in reach, most farther off, each with a thread of smoke
      while (q.brand >= 1) { q.brand--; const r = 18 + 380 * R() ** 1.3, an = R() * 6.283, x = c.x + Math.cos(an) * r, z = c.z + Math.sin(an) * r, g = Math.max(T?.heightAt(x, z) ?? -99, this.G.ocean.heightAt(x, z)), y = Math.max(g, c.y) + rr(40, 95), big = rr(.10, .3) * (1 + r / 260), vx = rr(-7, 7), vz = rr(-7, 7); fx._spark(x, y, z, vx, -rr(12, 24), vz, rr(3.2, 5), big, rr(9, 18), g); fx.blastPuff(x, y, z, vx, -rr(9, 15), vz, rr(3, 5), big * 2, big * 11, .3, .17, .155, .14, true); } }
    if (q.land && !q.surf) { q.surf = 1; for (const [t, H, W, g] of [[5, 15, 1500, .8], [15, 10, 2100, 1]]) this.later(q, t, () => this.wave({ kind: 'ring', x: q.x, z: q.z, height: H * (.4 + .6 * m), length: 210, width: W * m, speed: 46, grow: g, foam: 1.7, life: 150 })); }
  }
  /** The ruined town smokes for minutes: ten places at most, on heaps near the eye; those left behind move along. */
  smoulder(q, dt, c) {
    if ((q.smT = (q.smT || 0) - dt) > 0) return; q.smT = .5; const L = q.smoky ||= [], C = this.G.city, E = this.G.effects; if (!C?.near || !E?.addEmitter) return; const over = q.t > 200;
    for (let i = L.length - 1; i >= 0; i--) { const e = L[i]; if (!over && Math.hypot(e.at[0] - c.x, e.at[2] - c.z) < 420) continue; e.e.remove(); L.splice(i, 1); break; } if (over || L.length >= 10 || q.t < 9 || c.y > 700 || !this.ruined(c.x, c.z)) return;
    const N = C.near(c.x, c.z, 330); for (let n = 0; n < 12 && N.length; n++) { const h = N[R() * N.length | 0]; if (!h.gone || L.some(e => Math.hypot(e.at[0] - h.x, e.at[2] - h.z) < 34)) continue; const at = [h.x + gs() * 3, (C.ground?.(h.x, h.z) ?? h.y ?? 0) + 1.2, h.z + gs() * 3]; L.push({ at, e: E.addEmitter({ kind: 'smoulder', pos: at, size: rr(2.5, 5.5), rate: rr(.5, .9) }) }); break; }
  }
  /** What was dug up and burnt comes down again: grey flakes, downwind for minutes. */
  fallout(q, dt, c, d) {
    const t0 = 16 * Math.min(2.5, q.k ** .3), t1 = t0 + 70 * Math.min(2.5, q.k ** .3); if (q.t < t0 || q.t > t1 || !(dt > 0)) return; const reach = Math.min(9000, 1500 * q.k), g = ss(t0, t0 + 14, q.t) * (1 - ss(t1 - 30, t1, q.t)) * ss(reach * 1.3, reach * .4, d); if (g < .03 || c.y < this.G.ocean.heightAt(c.x, c.z)) return;
    q.flakes = Math.min(30, (q.flakes || 0) + 150 * g * dt); const fx = this.G.effects; while (q.flakes >= 1) { q.flakes--; const a = R() * 6.283, r = 3 + 34 * Math.sqrt(R()), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, y = c.y + rr(-3, 15), v = rr(.32, .6); fx.blastPuff(x, y, z, rr(-.5, .5), -rr(.9, 2), rr(-.5, .5), rr(5, 8), rr(.018, .05), rr(.02, .055), .9, v, v * .98, v * .95, false); }
  }
  /** Vegetation alight: a few fires near the camera, on plants the flash reached. L: [x, y, z, size]. */
  blaze(L) { for (const p of L) { if (this.fires.length >= FIRES) { const f = this.fires.shift(); f.e.remove(); } this.fires.push({ e: this.G.effects.addEmitter({ kind: 'fire', pos: p, size: p[3], rate: .9 }), t: rr(24, 55), smoke: false }); } }
  burn(dt) { for (let i = this.fires.length - 1; i >= 0; i--) { const f = this.fires[i]; if ((f.t -= dt) > 0) { if (f.t < 8) f.e.rate = .9 * f.t / 8; continue; } const p = f.e.pos, s = f.e.size; f.e.remove(); if (f.smoke) { this.fires.splice(i, 1); continue; } f.smoke = true; f.t = rr(15, 30); f.e = this.G.effects.addEmitter({ kind: 'smoulder', pos: p.toArray ? p.toArray() : p, size: s, rate: .5 }); } }
  clear() { if (env.ash) env.ash.k = env.ash.wet = 0; for (const q of this.list) for (const e of q.smoky || []) try { e.e.remove(); } catch {}
    this.ruins.length = 0; for (const w of this.waves) w.remove?.(0); for (const f of this.fires) try { f.e.remove(); } catch {} this.waves.length = this.fires.length = this.list.length = this.q.length = this.pull.length = this.smoke.length = 0; this.qi = 0; this.G.terrain?.clearScorch?.(); }
}
const V2 = V => clamp(V.bp.nx * V.bp.cell / 90, .35, 2.2);
