// Vehicles that belong to a ship: aircraft on deck and in the hangar, deck tractors (bp.park: [kind, x, y, z, yaw, { open }], yaw as in the ship's own drawings).
// Until somebody touches one it is only drawn, in the pose of its piece of ship, with a look shared by all of its kind; it has no body and costs no step.
// Entered, hit, shaken off, afloat or run into, the same model in the same spot becomes an ordinary vehicle (vehicles.js). Left alone and unharmed it goes back.
// Also the catapults: a deck aircraft at full power on the shoe is taken along. No three import (node tests load it).
import { Vehicle, matQ, mulQ } from './physics.js';
import { rayVehicle, sphereVehicle } from './env.js';
import { build } from './specs.js';
const { hypot, min, max, abs, cos, sin, sqrt, sign } = Math, clamp = (x, a, b) => x < a ? a : x > b ? b : x, DT = 1 / 60, a3 = [0, 0, 0], b3 = [0, 0, 0], q4 = [0, 0, 0, 1], DOWN = [0, -1, 0], REACH = 190, NEAR = 45, HEEL = cos(.3);
/** a * b of two rigid 4 x 4 matrices (columns). */
function mul(a, b, o) { for (let c = 0; c < 4; c++) { const x = b[c * 4], y = b[c * 4 + 1], z = b[c * 4 + 2], w = c === 3 ? 1 : 0; o[c * 4] = a[0] * x + a[4] * y + a[8] * z + a[12] * w; o[c * 4 + 1] = a[1] * x + a[5] * y + a[9] * z + a[13] * w; o[c * 4 + 2] = a[2] * x + a[6] * y + a[10] * z + a[14] * w; o[c * 4 + 3] = w; } return o; }
export class Deck {
  constructor(sys) { this.sys = sys; this.sets = []; this.looks = new Map(); this.nV = -1; this.last = null; this.t = 0; this.stats = { drawn: 0, real: 0 }; }
  clear() { this.sets.length = 0; this.nV = -1; this.last = null; for (const s of this.looks.values()) if (s.slot >= 0) this.sys.view.release(s.slot); this.looks.clear(); }
  sync() { // the fleet changed
    const E = this.sys.G.vessels || []; if (E.length === this.nV && E[E.length - 1] === this.last && (!this.sets.length || this.sets.every(s => E.includes(s.e)))) return; this.nV = E.length; this.last = E[E.length - 1];
    for (let i = this.sets.length; i--;) if (!E.includes(this.sets[i].e)) { this.drop(this.sets[i]); this.sets.splice(i, 1); } for (const e of E) if (e.bp?.park?.length && !this.sets.some(s => s.e === e)) this.sets.push(this.make(e));
  }
  make(e) {
    const V = e.vessel, S = { e, V, bodies: V.bodies, nb: V.bodies.length, version: V.version, list: [], tick: -1, look: 0, D: 1e9 }; e.bp.park.forEach(([kind, x, y, z, yaw, o = {}], i) => { const c = cos(yaw), s = sin(yaw), sp = build(kind); S.list.push({ set: S, i, id: V.id * 64 + i, kind, open: !!o.open, x, y, z, body: 0, lq: [0, sin(yaw / 2), 0, cos(yaw / 2)], lm: Float64Array.of(c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1), m: new Float64Array(16), p: [0, 0, 0], rad: sp.rad, far: sp.cls === 'car' ? 1.5 : 3, real: null, gone: false, fade: null, wait: 0 }); }); return S;
  }
  /** A ship that leaves takes along what never left her; what somebody flies stays. */
  drop(S) { for (const g of S.list) { const v = g.real; g.real = null; if (!v || !v.alive) continue; v.deck = null; if (!v.occupied && v !== this.sys.me && hypot(v.pos[0] - g.p[0], v.pos[2] - g.p[2]) < 400) this.sys.remove(v); } }
  /** Matrix of one in the frame M of its piece (drawn or simulated), with the bend of the hull. */
  pose(g, M, o) { const V = g.set.V, L = g.lm; L[12] = g.x; L[13] = g.y; L[14] = g.z; if (V.bendMax > .05) { V.bendAt(g.x, b3); L[13] += b3[0]; L[14] += b3[1]; } return mul(M, L, o); }
  body(g) { const B = g.set.V.bodies; return B[g.body]?.alive ? B[g.body] : null; }
  /** Where they all are in this step; worked out only when somebody asks. */
  at(S) { const t = this.sys.tick; if (S.tick === t) return; S.tick = t; for (const g of S.list) { if (g.gone || g.real) continue; const b = this.body(g); if (!b) { g.p[1] = -1e6; continue; } this.pose(g, b.M, g.sm ||= new Float64Array(16)); g.p[0] = g.sm[12]; g.p[1] = g.sm[13] + 1.2; g.p[2] = g.sm[14]; } }
  /** The stand-in that carries the look of a kind (one row of the pose texture) and its solid shape. */
  look(g) { const k = g.kind + (g.open ? 1 : 0), Y = this.sys; let s = this.looks.get(k); if (!s) { s = Y.outfit(new Vehicle(g.kind, [0, 0, 0], 0), { seed: .37, dirt: .16 }); s.slot = -1; s.setFold?.(g.open ? 0 : 1); this.looks.set(k, s); } if (s.slot < 0 && Y.view.kinds?.get(g.kind)?.meta) { if (Y.view.free.length < 30) return s; s.slot = Y.view.slot(); s.dslot = -1; Y.look(s); Y.pose(s); } return s; }
  /** The stand-in, put where this one is. */
  stand(g) { const s = this.look(g); matQ(g.sm, s.quat); s.place([g.sm[12], g.sm[13], g.sm[14]]); const b = this.body(g); b.velAt(s.pos[0], s.pos[1], s.pos[2], s.vel); for (let i = 0; i < 3; i++) s.ang[i] = b.ang[i]; return s; }
  /** It becomes a vehicle like any other, still asleep on its spot. */
  real(g, awake) {
    if (g.real || g.gone) return g.real; const Y = this.sys, V = g.set.V, b = this.body(g) || V.bodies.find(q => q.alive); if (!b) { g.gone = true; return null; } this.pose(g, b.M, g.sm ||= new Float64Array(16)); const m = g.sm, v = Y.spawn(g.kind, [m[12], m[13], m[14]], 0, { owner: 'deck', seed: .37, dirt: .16 }); if (!v) return null; matQ(m, v.quat); v.place([m[12], m[13], m[14]]); v.setFold(g.open ? 0 : 1); b.velAt(v.pos[0], v.pos[1], v.pos[2], v.vel); for (let i = 0; i < 3; i++) v.ang[i] = b.ang[i];
    const p = [0, 0, 0], x = v.pos[0] - b.M[12], y = v.pos[1] - b.M[13], z = v.pos[2] - b.M[14]; for (let i = 0; i < 3; i++) p[i] = b.M[i * 4] * x + b.M[i * 4 + 1] * y + b.M[i * 4 + 2] * z; v.asleep = true; v.base = { ref: V, body: b, p, q: g.lq.slice(), v: v.vel.slice(), check: v.id % 30, slip: 0 }; v.deck = g; g.real = v; g.wait = 0; if (g.fade && Y.view.fades) Object.assign(Y.view.fades[v.slot], g.fade); if (awake) v.wake(); return v;
  }
  /** Nobody wanted it after all. */
  back(g) { const v = g.real, Y = this.sys; g.real = null; g.fade = Y.view.fades ? { ...Y.view.fades[v.slot] } : null; v.deck = null; Y.remove(v); }
  untouched(v) { return v.asleep && v.base?.ref === v.deck.set.V && !v.moved && !v.dent.d && v.health >= 1 && !v.burnt && !v.fire && !v.off.size && !v.occupied && v !== this.sys.me && !v.sub && v.foldK === (v.deck.open ? 0 : 1); }
  *close(x, y, z, r) { for (const S of this.sets) { const b = S.V.bodies[0]; if (abs(b.pos[0] - x) > REACH + r || abs(b.pos[2] - z) > REACH + r) continue; this.at(S); for (const g of S.list) if (!g.real && !g.gone) { const p = g.p, R = r + g.rad, a = p[0] - x, c = p[2] - z; if (a * a + c * c < R * R && abs(p[1] - y) < R) yield g; } } }
  within(x, y, z, r, awake) { if (this.sets.length) for (const g of this.close(x, y, z, r)) this.real(g, awake); }
  ray(o, d, m) {
    let best = null; for (const S of this.sets) { const c = S.V.bodies[0].pos, x = c[0] - o[0], y = c[1] - o[1], z = c[2] - o[2], t = x * d[0] + y * d[1] + z * d[2], R = REACH + 60; if (t < -R || t - R > m || x * x + y * y + z * z - t * t > R * R) continue; this.at(S);
      for (const g of S.list) { if (g.real || g.gone) continue; const p = g.p, X = p[0] - o[0], Y = p[1] - o[1], Z = p[2] - o[2], T = X * d[0] + Y * d[1] + Z * d[2], r = g.rad + 1; if (T < -r || T - r > (best ? best.dist : m) || X * X + Y * Y + Z * Z - T * T > r * r) continue; const h = rayVehicle(this.stand(g), o, d, best ? best.dist : m); if (h) { best = h; best.g = g; } } }
    if (!best) return null; const v = this.real(best.g); return v && rayVehicle(v, o, d, best.dist + .5);
  }
  /** Feet, shoulders and flying scrap against those that are only drawn. A vehicle that comes close finds a real one. */
  sphere(x, y, z, r, add, s) { for (const g of this.close(x, y, z, r)) { if (s?.spec) { const v = this.real(g); if (v) sphereVehicle(v, x, y, z, r, add); } else sphereVehicle(this.stand(g), x, y, z, r, add); } }
  // ---------------------------------------------------------------- what happens to the ship happens to them
  step(dt) {
    this.sync(); if (!this.sets.length) return; const Y = this.sys, G = Y.G, W = G.world, cam = G.camera.position; this.t += dt; const slow = this.t > .15; if (slow) this.t = 0; this.stats.real = 0;
    for (const S of this.sets) {
      const V = S.V; this.lifts(S, dt); if (V.bodies !== S.bodies) { this.drop(S); S.bodies = V.bodies; S.nb = V.bodies.length; S.version = V.version; for (const g of S.list) { g.gone = false; g.body = 0; } } // repaired: everything is back in its place
      for (const f of W.fronts || []) { if (f.water || !f.peakAt || !(f.r > f.prevR)) continue; const ahead = f.r + (f.r - f.prevR) * 1.6; if (abs(hypot(V.bodies[0].pos[0] - f.x, V.bodies[0].pos[2] - f.z) - f.r) > REACH + (ahead - f.prevR)) continue; this.at(S); for (const g of S.list) { if (g.real || g.gone) continue; const p = g.p, d = hypot(p[0] - f.x, p[1] - f.y, p[2] - f.z); if (d >= f.prevR && d <= ahead && f.peakAt(d) >= 9e3) this.real(g, true); } }
      if (V.version !== S.version || V.bodies.length !== S.nb) { S.version = V.version; S.nb = V.bodies.length; S.look = S.list.length; } // hit somewhere: look under all of them, a few in each picture
      for (let n = 4; n && S.look > 0; n--) { const g = S.list[--S.look]; if (!g.gone && !g.real) this.stands(g); }
      if (!slow) continue; const b0 = V.bodies[0], tilt = V.bodies.some(b => b.alive && b.M[5] < HEEL), wet = b0.wMinY > -1e8 ? b0.pos[1] < 12 || tilt : true;
      this.cook(S); for (const m of G.monsters?.list || []) { const p = m.pos; if (p && m.alive !== false && hypot(p[0] - b0.pos[0], p[2] - b0.pos[2]) < REACH + 120) this.within(p[0], p[1], p[2], 45); } // what it can reach is real
      for (const g of S.list) { const v = g.real; if (v) { if (!v.alive) { g.real = null; g.gone = true; continue; } this.stats.real++; if (v.moved) continue; if (!v.asleep && !v.dead) v.stir = (v.stir || 0) + 1; else v.stir = 0; if (v.stir > 6 && hypot(v.pos[0] - (g.p[0] || 0), v.pos[2] - g.p[2]) > 1e5) v.moved = true; if (this.untouched(v)) { const far = hypot(v.pos[0] - cam.x, v.pos[1] - cam.y, v.pos[2] - cam.z); if ((g.wait += .15) > (far > NEAR ? 4 : 20)) this.back(g); } else g.wait = 0; continue; }
        if (g.gone || !tilt && !wet) continue; const b = this.body(g); if (!b) { this.real(g, true); continue; } if (b.M[5] < HEEL) { this.real(g, true); continue; } if (wet) { this.at(S); if (g.p[1] - 1.2 < 30 && W.ocean.heightAt(g.p[0], g.p[2]) > g.p[1] - .5 && this.open(g)) this.real(g, true); } } }
  }
  /** A driven aircraft or tractor that stops on a platform, or in the hangar in front of its door, is taken along: folded, rolled on, up or down, rolled off. */
  lifts(S, dt) {
    const F = S.e.bp.lifts, V = S.V, Y = this.sys; if (!F) return; S.lift ||= F.map(f => ({ f, y: 0, v: null, at: 0, t: 0, near: null })); const b = V.bodies[0], P = V.power ?? 1;
    for (const l of S.lift) { const f = l.f, H = f.top - f.low, mx = (f.x[0] + f.x[1]) / 2, zp = f.s * (f.z[0] + f.z[1] + 1) / 2, v = l.v;
      if (!v) { let c = null; if (b.alive) for (const q of Y.list) { if (!q.driven || q.dead || q.sub || !(q.spec.navy || q.spec.cls === 'car') || abs(q.pos[0] - b.pos[0]) > REACH || abs(q.pos[2] - b.pos[2]) > REACH) continue; const p = this.local(q, b), y = p[1] - q.spec.cg[1], z = p[2] * f.s, up = abs(y - f.top) < .8, down = abs(y - f.low) < .8; if (p[0] < f.x[0] + 1 || p[0] > f.x[1] - 1 || !(up && z > f.z[0] + 1.5 && z < f.z[1] || down && z > 9 && z < f.z[0])) continue; b.velAt(q.pos[0], q.pos[1], q.pos[2], a3); if (hypot(q.vel[0] - a3[0], q.vel[1] - a3[1], q.vel[2] - a3[2]) > .6 || q.inp.throttle > .05 || q.thr > .3 || q.inp.lift > 0) continue; c = q; l.way = up ? 1 : -1; } if (c !== l.near) { l.near = c; l.t = 0; l.done = false; } if (!c) { if (l.y > 0) l.y = max(0, l.y - dt * 1.2 / H); continue; } if (l.done || P < .1 || (l.t += dt) < 1.4) continue; const free = !S.list.some(g => g.y < f.top - 5 && !g.gone && g.real !== c && abs((g.real ? this.local(g.real, b)[0] : g.x) - mx) < 6 && (g.real ? this.local(g.real, b)[2] : g.z) * f.s > 9); void free;
        l.v = c; l.at = 0; c.onLift = l; c.fold = c.spec.fold || c.spec.blades ? 1 : 0; c.thr = 0; const p = this.local(c, b); c.asleep = true; const q = [0, 0, 0, 1]; matQ(b.M, q); q[3] = -q[3]; const o = [0, 0, 0, 1]; mulQ(q, c.quat, o); c.base = { ref: V, body: b, p: p.slice(), q: o, v: c.vel.slice(), check: 0, slip: 0, ride: true }; l.p = p; l.v0 = c.spec.cg[1]; Y.toast(l.way > 0 ? 'Lift going down' : 'Lift going up'); continue; }
      if (!v.alive || v.dead || !v.asleep || v.base?.body !== b || !b.alive) { if (v.base) v.base.ride = false; v.onLift = null; l.v = null; l.near = null; continue; }
      const p = v.base.p, go = (i, to, k) => { const d = to - p[i]; if (abs(d) < k * dt) { p[i] = to; return true; } p[i] += sign(d) * k * dt; return false; }, set = (to) => { const d = to - l.y, k = 1.2 / H * dt; if (abs(d) <= k) { l.y = to; return true; } l.y += sign(d) * k; return false; };
      if (l.at === 0) { if (v.foldK === v.fold) l.at = 1; } else if (l.at === 1) { const a = set(l.way > 0 ? 0 : 1), c = go(0, clamp(p[0], mx - 3, mx + 3), 1); if (a && c) l.at = 2; } else if (l.at === 2) { if (go(2, zp, 1.6)) l.at = 3; } // on to the platform
      else if (l.at === 3) { if (set(l.way > 0 ? 1 : 0)) l.at = l.way > 0 ? 4 : 5; p[1] = f.top - l.y * H + l.v0; } else if (l.at === 4) { if (go(2, f.s * 12, 1.6)) l.at = 5; } else { v.base.ride = false; v.onLift = null; v.base.v = v.vel.slice(); v.wake(); l.v = null; l.near = v; l.done = true; }
    }
  }
  below(v) { const B = v.wheels[1]?.ref, b = v.wheels[1]?.body; return !!b && !!B?.bp?.lifts && this.local(v, b)[1] < B.bp.lifts[0].top - 4; }
  /** A burning deck sets fire to what stands on it: hot plating or flames under or beside it for a few seconds. */
  cook(S) {
    const G = this.sys.G, T = G.substances, t = T?.therm?.get(S.V), F = G.fire?.S?.burn?.length ? G.fire : null; if (!t?.nAct && !F) return; for (const g of S.list) { if (g.gone) continue; const v = g.real; if (v && (v.fire > 0 || v.dead || v.sub > .1)) continue; let hot = 0; const x = g.x, z = g.z; let q = null; if (v) { const b = v.base?.body; if (!b || v.base.ref !== S.V) continue; q = this.local(v, b); } if (t?.nAct) for (let i = 0; i < 5; i++) { const c = t.cellAt((q ? q[0] : x) + (i === 1 ? 3 : i === 2 ? -3 : 0), (q ? q[1] - v.spec.cg[1] : g.y) - .5, (q ? q[2] : z) + (i === 3 ? 3 : i === 4 ? -3 : 0)); if (c >= 0) hot = max(hot, t.burn[c] > .1 ? 1 : 0, (t.T[c] - 330) / 300); } if (F && !v) { this.at(S); hot = max(hot, (F.flux(g.p[0], g.p[1], g.p[2]) - 13) / 40); }
      g.hot = hot > 0 ? (g.hot || 0) + .15 * min(2, .4 + hot) : max(0, (g.hot || 0) - .05); if (g.hot > 5) { g.hot = 0; const w = this.real(g); if (w && !(w.sub > .2)) { w.fire = .04; G.world.emit?.('ignite', [...w.pos], .6); } } }
  }
  /** Is the sea at a hangar aircraft, or only outside the hull? */
  open(g) { const w = this.sys.G.sim?.wetAt; return w ? !!w.call(this.sys.G.sim, g.p[0], g.p[1] - .5, g.p[2]) : g.y > 25 || this.body(g).M[5] < .9 || g.p[1] < -2; }
  /** Still plating under its wheels? On which piece of the ship? */
  stands(g) { const b = this.body(g), W = this.sys.G.world; if (!b) { this.real(g, true); return; } this.pose(g, b.M, g.sm ||= new Float64Array(16)); const m = g.sm, sp = build(g.kind), a = sp.gearAt || (sp.wheels.length ? [sp.wheels[0].x, sp.wheels[sp.wheels.length - 1].x] : [1.4, -2]), k = sp.track / 2; let on = 0, body = -1; for (const [x, z] of [[a[0], 0], [a[1], -k], [a[1], k]]) { a3[0] = m[12] + m[0] * x + m[8] * z + m[4]; a3[1] = m[13] + m[1] * x + m[9] * z + m[5]; a3[2] = m[14] + m[2] * x + m[10] * z + m[6]; const h = W.raycast(a3, DOWN, 2.6, true); if (h?.vessel === g.set.V) { on++; body = h.body; } } if (on < 2) this.real(g, true); else g.body = body; }
  draw(V, cam) { // drawn like every other vehicle, one row of looks for all
    this.stats.drawn = 0; const c = cam.position; for (const S of this.sets) { const b0 = S.V.bodies[0], D = hypot(b0.pos[0] - c.x, b0.pos[1] - c.y, b0.pos[2] - c.z); if (D > 5000) continue; const u = S.lift && S.e.view?.u?.uSpinA?.value; if (u) for (const l of S.lift) u[l.f.part] = l.y * (l.f.top - l.f.low); for (const g of S.list) { if (g.real || g.gone) continue; const b = this.body(g); if (!b || g.y < 25 && D > 420) continue; const s = this.look(g); if (s.slot < 0) continue; this.pose(g, b.matrix, g.m); if (V.draw(g.kind, g.m, s.slot, -1, g.rad, -1, g) >= 0) this.stats.drawn++; } }
  }
  // ---------------------------------------------------------------- catapults, folding
  /** After each step of a vehicle with a pilot. */
  fly(v) {
    const S = v.spec; if (S.cls !== 'plane' || !S.navy || !v.driven && !v.ai) return; const C = v.cat; if (v.lift > 0) { v.lift -= DT; if (!v.dead && !v.inp.pitch) this.raise(v); } if (!C) { if (!(v.thr > .9) || v.on < 3 || v.foldK > .02) return; const b = v.wheels[1].body, V = v.wheels[1].ref, F = V?.bp?.flightDeck; if (!b || !F?.catapults) return; const l = this.local(v, b); for (const [x0, z0, x1, z1] of F.catapults) { const L = hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, x = l[0] - x0, z = l[2] - z0, s = x * ux + z * uz, off = -x * uz + z * ux, M = b.M, R = v.R, hx = R[0] * M[0] + R[1] * M[1] + R[2] * M[2], hz = R[0] * M[8] + R[1] * M[9] + R[2] * M[10]; if (s > -9 && s < 16 && abs(off) < 3.5 && hx * ux + hz * uz > .93) { const need = 1.28 * sqrt(2 * v.mass * 9.81 / (1.2 * S.area * 1.75)); v.cat = { b, V, x0, z0, ux, uz, end: L + 2, a: need * need / (2 * max(40, L - s)), t: 0 }; this.sys.toast('Catapult'); this.sys.G.world.emit?.('groan', v.pos.slice(), .5); return; } } return; }
    C.t += DT; const b = C.b; if (!b.alive || v.dead || C.t > 5) { v.cat = null; return; } const l = this.local(v, b), x = l[0] - C.x0, z = l[2] - C.z0, s = x * C.ux + z * C.uz, off = -x * C.uz + z * C.ux, M = b.M, m = v.mass; if (s > C.end) { v.cat = null; v.lift = 1.8; return; } const fx = M[0] * C.ux + M[8] * C.uz, fy = M[1] * C.ux + M[9] * C.uz, fz = M[2] * C.ux + M[10] * C.uz, rx = -M[0] * C.uz + M[8] * C.ux, ry = -M[1] * C.uz + M[9] * C.ux, rz = -M[2] * C.uz + M[10] * C.ux; b.velAt(v.pos[0], v.pos[1], v.pos[2], a3); const vx = v.vel[0] - a3[0], vy = v.vel[1] - a3[1], vz = v.vel[2] - a3[2], side = vx * rx + vy * ry + vz * rz, lat = clamp(-off * 6 - side * 5, -12, 12), J = m * DT; v.imp(0, 0, 0, (fx * C.a + rx * lat) * J, (fy * C.a + ry * lat) * J, (fz * C.a + rz * lat) * J); const R = v.R, yaw = R[6] * fx + R[7] * fy + R[8] * fz; v.turn(1, clamp(-yaw * 8 - v.rate(1) * 5, -6, 6) * S.I[1] * DT); if (s > C.end - 18) this.raise(v);
  }
  /** Off the bow with the nose ten degrees up, unless the pilot wants something else. */
  raise(v) { v.turn(2, clamp((.17 - v.R[1]) * 14 - v.rate(2) * 5, -5, 5) * v.spec.I[2] * DT); }
  local(v, b) { const M = b.M, x = v.pos[0] - M[12], y = v.pos[1] - M[13], z = v.pos[2] - M[14]; return [M[0] * x + M[1] * y + M[2] * z, M[4] * x + M[5] * y + M[6] * z, M[8] * x + M[9] * y + M[10] * z]; }
  /** Wings and blades spread for a pilot, and fold again on a deck when nobody is aboard. */
  folding(v, dt) {
    const S = v.spec; if (!S.fold && !S.blades) return; const onShip = !!v.base?.body || v.on > 1 && !!v.wheels[1]?.body || !!v.cv?.body, crew = v.occupied || v === this.sys.me || v.ai; if (v.onLift || crew && onShip && this.below(v)) v.fold = 1; else if (crew || v.dead) { v.idle = 0; if (!v.dead) v.fold = 0; } else if (onShip && v.speed < 60) { v.idle = (v.idle || 0) + dt; if (v.idle > 8 && !v.fold && !v.deck?.open && v.rotor < .02) v.fold = 1; }
    if (v.foldK === v.fold) return; if (S.blades && v.fold && v.rotor < .02) { const q = 2 * Math.PI, w = v.rot - q * Math.round(v.rot / q); v.rot -= sign(w) * min(abs(w), dt * 1.2); if (abs(w) > .02) return; } v.setFold(clamp(v.foldK + sign(v.fold - v.foldK) * dt / 4.5, 0, 1)); if (abs(v.foldK - v.fold) < 1e-6) v.setFold(v.fold);
  }
}
void mulQ; void q4;
