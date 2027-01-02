// The object tool and everything about loose objects that is not plain physics: fuses, chains, magnets, black holes, saws, fire, blast.
// Physics, shapes and the catalogue: props.js. Drawing: ship/debrisView.js. No three import here, so node tests can load this file.
import { KINDS, makeProp, hurtProp, eye } from './props.js';
import { clamp, toLocal, len3 } from './math.js';
import { Yard } from './yard.js'; import { isBox } from './cargo.js';
const S = d => '<path d="' + d + '"/>', R = Math.random, MAX = 150, G9 = 9.81;
export const TOOLS = [{
  id: 'object', name: 'Drop & throw', group: 'objects', icon: S('M5 21h14M7 21v-3l3-2v-3H6c-2 0-3-2-3-4h18l-1 3h-5v4l3 2v3M12 2v4M10 4.5L12 6.5l2-2'), power: { label: 'Size', min: .3, max: 4, def: 1, unit: '×', log: true },
  kinds: [['jet', 'Fighter jet', 'Wings folded. Fly it if it survives'], ['heli', 'Navy helicopter', 'Fly it if it survives'], ['awacs', 'Radar plane', 'The big one with the dish'], ['jetopen', 'Fighter jet, wings out', 'Ready for take-off'], ['anvil', 'Anvil', '620 kg of cast iron'], ['safe', 'Safe', '1.9 tonnes, lands on a corner'], ['piano', 'Grand piano', 'Ends in splinters'], ['wreckingball', 'Wrecking ball', '19 tonnes. Click: swings on its chain. Hold: thrown loose'], ['boulder', 'Giant boulder', '52 tonnes of granite'], ['concrete', 'Concrete block', '6 tonnes'], ['girder', 'Steel girder', 'Nine metres of I-beam'],
    ['car', 'Car', 'Rolls, crumples, floats for a while'], ['bus', 'Bus', '12 tonnes'], ['train', 'Railway carriage', '41 tonnes, 20 metres'], ['tank', 'Battle tank', '56 tonnes. Drive it, if it lands well'], ['plane', 'Light aircraft', 'Breaks up on impact'], ['container', 'Shipping container', '14 tonnes loaded, 6 metres'], ['container40', 'Long container', '22 tonnes loaded, 12 metres'],
    ['propane', 'Propane tank', 'Goes up if it is hit hard'], ['fuelbarrel', 'Fuel barrel', 'Explodes and spills burning fuel'], ['mine', 'Sea mine', 'Do not touch the horns'],
    ['saw', 'Saw blade', 'Keeps spinning, cuts plating'], ['spikes', 'Spike ball', 'All its weight on one point'], ['hammer', 'Giant hammer', '9.5 tonnes, head first'], ['anchor', 'Anchor', '12.5 tonnes'], ['cannonball', 'Cannonball', '105 kg'], ['bowlingball', 'Bowling ball', '7 kg'], ['tyre', 'Dumper tyre', 'Bounces and rolls'],
    ['duck', 'Giant rubber duck', '15 metres long, floats beautifully'], ['statue', 'Marble statue', 'Heavy and brittle'], ['fridge', 'Fridge', '115 kg'], ['toilet', 'Toilet', 'Shatters'], ['pole', 'Telephone pole', '11 metres of timber'],
    ['magnet', 'Giant magnet', 'Pulls steel things, and ships'], ['blackhole', 'Black hole', 'Swallows what is near, for a while'], ['crate', 'Crate'], ['barrel', 'Barrel'], ['lifebuoy', 'Lifebuoy'], ['lifeboat', 'Lifeboat'], ['ball', 'Beach ball']],
  hint: 'Click to drop it from above. Hold to aim, let go to throw: the longer you hold, the harder it flies.' }];
const REAL = { car: ['car'], bus: ['bus'], plane: ['plane'], jet: ['jet', 1], jetopen: ['jet', 0], heli: ['gannet', 1], awacs: ['petrel', 1], tank: ['tank'], train: ['coach'] }; // menu name (and old saves) -> vehicle, folded
const WOOD = new Set(['plank']), Y = [0, 1, 0];
const norm = v => { const l = len3(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const turn = (x, y, z, w) => { const l = Math.hypot(x, y, z, w) || 1; return [x / l, y / l, z / l, w / l]; };
const fromTo = d => turn(d[2], 0, -d[0], 1 + d[1]); // rotation that takes +y to d

export class Objects {
  constructor(G) {
    this.G = G; this.aim = null; this.holes = []; this.links = []; this.fires = []; this.t = 0; this.cpu = { step: 0, update: 0 }; this.boom = 0; this.yard = new Yard(G); this.pull = (b, V, dt) => this.suck(b, V, dt);
    this.fxGroup = G.THREE ? new G.THREE.Group() : null; this.tools = { object: { press: c => this.press(c), hold: (c, dt) => this.hold(c, dt), release: c => this.release(c) } }; if (G.THREE) this.makeHole();
  }
  get W() { return this.G.world; }
  /** The hand asks here for what stands in the container yard (core/tools.js, graspable). */
  raycast(o, d, max) { return this.yard.raycast(o, d, max); }
  grab(h) { this.yard.grab(h); return false; /* the world holds it from here on */ }
  // ---------------------------------------------------------------- tool
  press(c) { this.aim = { t: 0, v: 0, kind: KINDS[c.kind] ? c.kind : 'anvil', s: clamp(+c.power || 1, .1, 6), hit: c.hit ? c.hit.point.slice() : null, o: c.o.slice(), d: norm(c.d), g: null }; }
  hold(c, dt) { const A = this.aim; if (!A) return; A.t += dt; A.o = c.o.slice(); A.d = norm(c.d); A.hit = c.hit ? c.hit.point.slice() : null; A.s = clamp(+c.power || A.s, .1, 6); if (KINDS[c.kind]) A.kind = c.kind; }
  release() {
    const A = this.aim; this.aim = null; if (!A) return; if (A.t < .25) { this.drop(A.kind, A.hit || [A.o[0] + A.d[0] * 60, A.o[1] + A.d[1] * 60, A.o[2] + A.d[2] * 60], A.s, A.d); return; }
    const q = this.launch(A), p = this.spawn(A.kind, q.from, q.vel, { scale: A.s, quat: q.quat }); if (!p) return; const k = 1.5 / Math.max(1, p.rad); p.ang[0] = (R() - .5) * 3 * k; p.ang[1] = (R() - .5) * 2 * k; p.ang[2] = (R() - .5) * 3 * k; if (A.kind === 'saw') p.ang[0] = p.ang[1] = p.ang[2] = 0;
  }
  /** Where a throw starts and how it flies: a flat arc through the point aimed at when the speed allows it. */
  launch(A) {
    const k = KINDS[A.kind], r = Math.hypot(...k.size) / 2 * A.s, v = 18 + 82 * clamp((A.t - .25) / 1.5, 0, 1), far = r * 1.6 + 3, d = A.d, from = [A.o[0] + d[0] * far, A.o[1] + d[1] * far - .3 * r, A.o[2] + d[2] * far]; let vel = [d[0] * v, d[1] * v + 1.5, d[2] * v];
    if (A.hit) { const x = A.hit[0] - from[0], y = A.hit[1] - from[1], z = A.hit[2] - from[2], h = Math.hypot(x, z), g = G9, q = v ** 4 - g * (g * h * h + 2 * y * v * v); if (h > .5 && q > 0) { const t = Math.atan2(v * v - Math.sqrt(q), g * h), c = Math.cos(t) * v / h; vel = [x * c, Math.sin(t) * v, z * c]; } else if (h > .5 && y < 60) { const c = Math.SQRT1_2 * v / h; vel = [x * c, Math.SQRT1_2 * v, z * c]; } }
    const yaw = Math.atan2(-vel[2], vel[0]); return { from, vel, v, quat: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)] };
  }
  /** Drops an object from above a world point. */
  drop(kind, at, scale = 1, dir = [1, 0, 0]) {
    const W = this.W, k = KINDS[kind]; if (!k) return null; const r = Math.hypot(...k.size) / 2 * scale; let y = at[1]; const roof = W.raycast([at[0], y + 260, at[2]], [0, -1, 0], 259); if (roof && roof.point[1] > y) y = roof.point[1]; // over whatever covers the spot
    const yaw = Math.atan2(-dir[2], dir[0]) + (R() - .5) * .5, q = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]; if (kind === 'blackhole') return this.spawn(kind, [at[0], y + 9 * scale, at[2]], [0, 0, 0], { scale });
    if (kind === 'wreckingball') { // hangs from a hook in the sky and swings in from the side of the camera, lowest at the target
      const L = (k.chain + 2) * Math.max(1, Math.sqrt(scale)), h = Math.hypot(dir[0], dir[2]) || 1, a = 1.05, top = [at[0], at[1] + L + 1.05 * scale + .1 * scale, at[2]], l = L + 1.05 * scale, p = [top[0] - dir[0] / h * Math.sin(a) * l, top[1] - Math.cos(a) * l, top[2] - dir[2] / h * Math.sin(a) * l], P = this.spawn(kind, p, [0, 0, 0], { scale, quat: fromTo(norm([top[0] - p[0], top[1] - p[1], top[2] - p[2]])) });
      if (P) { P.tether = { pos: top, len: L }; const T = W.props.filter(x => x.alive && x.tether); if (T.length > 4) T[0].tether = null; } return P; }
    const P = this.spawn(kind, [at[0], y + r + 14, at[2]], [0, -2, 0], { scale, quat: q }); if (P && kind !== 'saw') { const z = .5 / Math.max(1, P.rad); P.ang[0] = (R() - .5) * z; P.ang[2] = (R() - .5) * z; } return P;
  }
  spawn(kind, pos, vel, o) {
    const W = this.W; if (!KINDS[kind] || !isFinite(pos[0] + pos[1] + pos[2] + vel[0] + vel[1] + vel[2])) return null; const Y = this.G.vehicles; if (REAL[kind] && Y?.toss && Math.abs((o?.scale ?? 1) - 1) < .06) return Y.toss(...REAL[kind], pos, vel, o?.quat); /* the same car as in the street; only toy and giant sizes are made here */ let n = 0; for (const p of W.props) if (p.alive && !(isBox(p) && kind !== p.kind)) n++; /* spilled cargo does not push out what the player drops */ while (n-- >= MAX) { const i = W.props.findIndex(p => p.alive && !p.held); if (i < 0) break; W.props[i].alive = false; } // the oldest makes room
    const p = makeProp(kind, pos, vel, o); if (kind === 'blackhole') { p.life = 16; while (this.holes.length >= 2) this.holes.shift().alive = false; this.holes.push(p); if (!W.forces.includes(this.pull)) W.forces.push(this.pull); } W.props.push(p); return p;
  }
  // ---------------------------------------------------------------- per frame
  step(dt) {
    const t0 = performance.now(), W = this.W, L = W.props; this.t += dt; let n = 0, magnets = null;
    for (let i = 0; i < L.length; i++) { const p = L[i]; if (!p.alive) continue; p.wetness = clamp((p.wetness || 0) + (p.sub > .1 ? dt * 3 : -dt * .03), 0, 1);
      if (p.fuse >= 0) { p.fuse -= dt; if (p.fuse <= 0) { p.fuse = 0; if (n < 1) { n++; this.detonate(p); } } } if (p.k.cut && p.motor) this.saw(p, dt); if (p.kind === 'magnet') (magnets || (magnets = [])).push(p); }
    if (magnets) for (const m of magnets) this.magnet(m, dt); for (let i = this.holes.length - 1; i >= 0; i--) { const h = this.holes[i]; if (!L.includes(h) || !h.alive) { const spent = h.age >= h.life - .05 && L.length + W.vessels.length; this.holes.splice(i, 1); if (spent) this.collapse(h); continue; } this.hole(h, dt); }
    if (!this.holes.length) { const i = W.forces.indexOf(this.pull); if (i >= 0) W.forces.splice(i, 1); } if (W.fronts.length) this.blast(); this.yard.step(dt); if (this.fires.length) this.burn(dt); this.cpu.step = performance.now() - t0;
  }
  detonate(p) {
    const W = this.W, b = p.k.boom, s = p.scale, at = p.p.slice(); p.alive = false; if (!b) return; W.explode(at, Math.min(26, b.r * Math.pow(s, .8)), b.p * Math.pow(s, .5)); for (let i = 0; i < 4; i++) W.addDebris(1, at, [0, Math.sin(i), 0, Math.cos(i)], [.9 * s, .06, .6 * s], [(R() - .5) * 40, 10 + R() * 22, (R() - .5) * 40], 30 * s * s);
    if (b.fuel) { const S = this.G.substances; try { S?.spill?.(at, 'napalm', b.fuel * s ** 3); S?.ignite?.(at, 3 * s); } catch (e) { console.warn('fuel', e.message); } }
  }
  saw(p, dt) { // teeth against plating
    const b = p.bb, V = p.bV; if (!b || !V || !b.alive || !W0(this.W, V) || p.zz) return; p.cutT = (p.cutT || 0) - dt; if (p.cutT > 0) return; p.cutT = .07; const r = p.T.r, q = [p.p[0] - p.bnn[0] * r, p.p[1] - p.bnn[1] * r, p.p[2] - p.bnn[2] * r], l = [0, 0, 0]; if (V.toRest) V.toRest(b, q[0], q[1], q[2], l); else toLocal(b.M, q[0], q[1], q[2], l);
    if (V.erode?.(l[0], l[1], l[2], Math.max(.35 * p.scale, V.bp.cell * .9), 62 * p.scale, 'cut')) { V.version++; V.urgent = true; } if (V.hull.ice) return; this.G.effects?.handle({ type: 'impact', pos: q, strength: .22, normal: [p.bnn[0], p.bnn[1], p.bnn[2]] });
  }
  magnet(m, dt) {
    const W = this.W, s = m.scale, reach = 26 * s, F = 9e5 * s * s * s; // N at the poles
    for (const p of W.props) { if (p === m || !p.alive || !p.k.steel || p.ghost) continue; const x = m.p[0] - p.p[0], y = m.p[1] - p.p[1], z = m.p[2] - p.p[2], d = len3(x, y, z), gap = Math.max(0, d - m.rad * .7 - p.rad * .6); if (gap > reach || p.zz && gap < .4) continue; const f = F / (1 + gap * gap * .12 / s) * (1 - gap / reach), a = Math.min(f / p.mass, 60) * dt / (d || 1), c = Math.min(f / m.mass, 25) * dt / (d || 1); p.vel[0] += x * a; p.vel[1] += y * a; p.vel[2] += z * a; if (!(m.zz && gap < .4)) { m.vel[0] -= x * c; m.vel[1] -= y * c; m.vel[2] -= z * c; } }
    if (m.zz || m.bb && m.bb !== W) return; // already holding on
    for (const V of W.vessels) { if (V.hull.ice) continue; for (const b of V.bodies) { if (!b.alive || b.pending) continue; const A = b.aabb, x = clamp(m.p[0], A[0], A[3]) - m.p[0], y = clamp(m.p[1], A[1], A[4]) - m.p[1], z = clamp(m.p[2], A[2], A[5]) - m.p[2]; if (len3(x, y, z) > reach) continue;
      const tx = clamp(m.p[0], A[0] + 2, A[3] - 2), ty = (A[1] + A[4]) / 2, tz = (A[2] + A[5]) / 2, d = norm([tx - m.p[0], ty - m.p[1], tz - m.p[2]]), h = W.raycast([m.p[0], m.p[1], m.p[2]], d, reach + m.rad, true); if (!h) continue; const f = F * 1.6 / (1 + h.dist * h.dist * .05 / s), a = Math.min(f / m.mass, 40) * dt; for (let i = 0; i < 3; i++) m.vel[i] += d[i] * a; b.wake(); b.updateInverse(); const j = m.mass * a; b.impulse(h.point[0], h.point[1], h.point[2], -d[0] * j, -d[1] * j, -d[2] * j); } }
  }
  // ---- black hole
  hole(h, dt) {
    const W = this.W, s = h.scale; h.eaten = h.eaten || 0; const grow = Math.min(1, h.age / 1.2) * Math.min(1, (h.life - h.age) / .5), r = h.hr = (1.1 + .5 * Math.cbrt(h.eaten / 3e4)) * s * grow, reach = 60 * s; h.vel[0] *= .9; h.vel[2] *= .9; h.vel[1] = Math.sin(this.t * .7) * .15;
    for (const Ls of [W.props, W.debris]) for (const p of Ls) { if (!p.alive || p === h) continue; const x = h.p[0] - p.p[0], y = h.p[1] - p.p[1], z = h.p[2] - p.p[2], d = len3(x, y, z); if (d > reach) continue; if (d < r + Math.min(p.rad, r) * .7) { if (p.ghost) continue; h.eaten += Math.min(p.mass, 2e5); p.alive = false; this.G.effects?._glow?.(h.p[0], h.p[1], h.p[2], .25, r * 2, r * 5, 60, 34, 16); continue; }
      const a = Math.min(75, 1500 * s * s / (d * d + 6)) * (1 - d / reach) * grow * dt / d; p.vel[0] += x * a - z * a * .35; p.vel[1] += y * a; p.vel[2] += z * a + x * a * .35; }
    h.bite = (h.bite || 0) - dt; if (h.bite <= 0) { h.bite = .08; for (const V of W.vessels) for (const b of V.bodies) { if (!b.alive || b.pending) continue; const A = b.aabb, e = r + 5 * s; if (h.p[0] < A[0] - e || h.p[0] > A[3] + e || h.p[1] < A[1] - e || h.p[1] > A[4] + e || h.p[2] < A[2] - e || h.p[2] > A[5] + e) continue; const l = [0, 0, 0]; if (V.toRest) V.toRest(b, h.p[0], h.p[1], h.p[2], l); else toLocal(b.M, h.p[0], h.p[1], h.p[2], l); const k = V.erode?.(l[0], l[1], l[2], r + 3.2 * s, 95, 'hole') || 0; if (k) { V.version++; V.urgent = true; h.eaten += k * 400; if (W.debris.length < 90) for (let i = 0; i < Math.min(4, k); i++) { const a = R() * 6.28, q = r + 3 * s; W.addDebris(1, [h.p[0] + Math.cos(a) * q, h.p[1] + (R() - .7) * q, h.p[2] + Math.sin(a) * q], [R(), R(), R(), 1].map(v => v / 1.7), [1.4 * R() + .4, .1, 1], [0, 0, 0], 300); } } } }
    const sea = this.G.ocean?.heightAt ? this.G.ocean.heightAt(h.p[0], h.p[2]) : 0, up = h.p[1] - sea; if (up < 22 * s && this.G.ocean?.addWave) { if (!h.wave) h.wave = this.G.ocean.addWave({ kind: 'hump', x: h.p[0], z: h.p[2], height: .1, width: 12 * s, grow: .4, foam: .3, life: 1e9 }); if (h.wave?.o) { h.wave.o.x = h.p[0]; h.wave.o.z = h.p[2]; h.wave.o.height = clamp(up - r, .2, 7 * s) * .8 * grow; } }
  }
  suck(b, V, dt) { for (const h of this.holes) { if (!h.alive) continue; const x = h.p[0] - b.pos[0], y = h.p[1] - b.pos[1], z = h.p[2] - b.pos[2], d = len3(x, y, z), s = h.scale; if (d > 60 * s + b.radius) continue; b.asleep && b.wake(); const f = Math.min(6, 1.2e6 * s * s / b.mass + .35) * b.mass * Math.min(1, h.age) * clamp(1.4 - d / (60 * s + b.radius), 0, 1) / (d || 1); b.force(x * f, y * f, z * f); } }
  collapse(h) { const s = h.scale; h.wave?.remove?.(.4); this.W.explode(h.p, 13 * s, 1.3); this.G.effects?._glow?.(h.p[0], h.p[1], h.p[2], .6, 20 * s, 90 * s, 420, 520, 900); if (h.p[1] < 25 * s) this.G.ocean?.addWave?.({ kind: 'ring', x: h.p[0], z: h.p[2], height: 3 * s, length: 30 * s, width: 18 * s }); }
  // ---- blast fronts, explosions, fire
  blast() {
    for (const f of this.W.fronts) { if (!f || !f.peakAt || !(f.r > (f.prevR || 0)) || f.water) continue; for (const Ls of [this.W.props, this.W.debris]) for (const p of Ls) { if (!p.alive || p.ghost) continue; const x = p.p[0] - f.x, y = p.p[1] - f.y, z = p.p[2] - f.z, d = len3(x, y, z) || 1; if (d < f.prevR || d >= f.r || p.sub > .95) continue; const P = f.peakAt(d); if (!(P > 1500)) continue;
      const wind = Math.min(260, 340 * .714 * (P / 101325) / Math.sqrt(1 + .857 * P / 101325)), s = p.size, A = Math.max(s[0] * s[1], s[1] * s[2], s[0] * s[2]), td = clamp(.3 * Math.cbrt(f.yieldKt || .01), .02, 2.5), v = Math.min(wind * .8, (P * A * Math.min(td, s[1] / 340 * 3) + .6 * wind * wind * A * td) / p.mass); p.still = 0; if (P > 3e5 && !p.held && !p.tether) p.free = true; /* thrown for good: it flies and sinks without feeling for plates */ p.vel[0] += x / d * v; p.vel[1] += y / d * v + v * .25; p.vel[2] += z / d * v; const t = v / Math.max(1, p.rad); p.ang[0] += (R() - .5) * t; p.ang[1] += (R() - .5) * t; p.ang[2] += (R() - .5) * t;
      if (P > 2e4) hurtProp(this.W, p, P * A * .06, p.p[0] - x / d * p.rad, p.p[1] - y / d * p.rad, p.p[2] - z / d * p.rad); const J = f.heatAt && !f.flashed ? f.heatAt(d) : 0; if (J > 15) { p.burnt = Math.min(1, (p.burnt || 0) + J / 160); if (J > 40) this.ignite(p); } } }
  }
  handle(ev) {
    if (!ev || !ev.pos) return; const W = this.W, p = ev.pos, FX = this.G.effects;
    if (ev.type === 'explosion') { const r = ev.radius || ev.strength * 8; for (const Ls of [W.props, W.debris]) for (const q of Ls) { if (!q.alive || q.ghost) continue; const d = len3(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]) - q.rad * .5, w = 1 - d / (r * 1.7); if (w <= 0) continue; const k = Math.min(1, w); q.burnt = Math.min(1, (q.burnt || 0) + k * .8); if (Ls === W.debris) continue; const had = q.fuse < 0; hurtProp(W, q, q.mass * 420 * k * k * Math.min(2, Math.sqrt(r / 8)), p[0], p[1], p[2]); if (had && q.fuse >= 0) q.fuse = .06 + d / 340 + R() * .3; if (k > .45) this.ignite(q); } }
    else if (ev.type === 'splash' && ev.prop && ev.energy > 6e5) { this.G.waterFx?.splash?.({ pos: [p[0], p[1], p[2]], vel: ev.vel, radius: ev.radius, energy: ev.energy, kind: 'impact' }); if (ev.energy > 4e6) this.G.ocean?.addWave?.({ kind: 'ring', x: p[0], z: p[2], height: clamp(Math.pow(ev.energy / 1e4, .25) * .3, .5, 9), length: 8 + ev.radius * 5, width: 5 + ev.radius * 3 }); }
    else if (ev.type === 'impact' && ev.energy > 1.2e6) this.G.rig?.shake?.(p, clamp(Math.cbrt(ev.energy / 1e5), 2, 14));
  }
  /** For other systems (lava, fire, lightning): heat every object near a point. */
  heat({ pos, radius = 4, celsius = 800 }) { for (const p of this.W.props) { if (!p.alive || p.ghost || len3(p.p[0] - pos[0], p.p[1] - pos[1], p.p[2] - pos[2]) > radius + p.rad) continue; p.burnt = Math.min(1, (p.burnt || 0) + celsius / 6000); if (celsius > 300) this.ignite(p); } }
  /** many: a nuclear flash may light more of them at once. */
  ignite(p, many) { if (p.sub > .3 || p.lit) return; const b = p.k.boom; if (b && p.fuse < 0) { p.fuse = 1.5 + R() * 4; } if (!(WOOD.has(p.k.into) || p.k.wheels || b) || this.fires.length >= (many ? 12 : 6)) return; p.lit = true; const e = this.G.effects?.addEmitter?.({ kind: 'fire', pos: p.p.slice(), size: clamp(p.rad * .55, .5, 3), rate: 1 }); this.fires.push({ p, e, t: 9 + R() * 9 }); }
  burn(dt) { for (let i = this.fires.length - 1; i >= 0; i--) { const f = this.fires[i], p = f.p; f.t -= dt; if (!p.alive || f.t < 0 || p.sub > .5) { f.e?.remove?.(); p.lit = false; this.fires.splice(i, 1); if (p.alive && f.t < 0 && WOOD.has(p.k.into)) p.breakNow = true, p.still = 0; continue; } p.burnt = Math.min(1, (p.burnt || 0) + dt * .12); const q = f.e?.pos; if (q) q.set ? q.set(p.pos[0], p.pos[1] + p.size[1] * .3, p.pos[2]) : (q[0] = p.pos[0], q[1] = p.pos[1], q[2] = p.pos[2]); } }
  // ---------------------------------------------------------------- drawing helpers
  extra() { const L = eye.extras; if (eye.n >= L.length) L.push({ kind: '', pos: [0, 0, 0], quat: [0, 0, 0, 1], size: [1, 1, 1], rad: 1, ghost: false, off: null }); const e = L[eye.n++]; e.ghost = false; e.off = null; return e; }
  chain(a, b, len, w) { // links from a to b, hanging in an arc when slack
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], d = len3(dx, dy, dz), sag = Math.sqrt(Math.max(0, (len * len - d * d) * .375)), pitch = .66 * w, n = Math.min(120, Math.max(2, Math.round(Math.max(d, len) / pitch))), L = this.link; let px = a[0], py = a[1], pz = a[2]; for (let i = 1; i <= n; i++) { const t = i / n, x = a[0] + dx * t, y = a[1] + dy * t - sag * 4 * t * (1 - t), z = a[2] + dz * t, ux = x - px, uy = y - py, uz = z - pz, l = len3(ux, uy, uz) || 1, e = this.extra(); e.kind = 's-link'; e.rad = w; e.size[0] = e.size[1] = e.size[2] = w; e.pos[0] = (x + px) / 2; e.pos[1] = (y + py) / 2; e.pos[2] = (z + pz) / 2;
      const s = uy < -.999 * l ? 1 : 0, qx = s ? 1 : uz / l, qz = s ? 0 : -ux / l, qw = s ? 0 : 1 + uy / l, m = Math.hypot(qx, qz, qw) || 1, X = qx / m, Z = qz / m, Q = qw / m, h = i & 1 ? Math.SQRT1_2 : 0, c = i & 1 ? Math.SQRT1_2 : 1, E = e.quat; E[0] = X * c - Z * h; E[1] = Q * h; E[2] = Z * c + X * h; E[3] = Q * c; px = x; py = y; pz = z; } }
  update(dt, camera) {
    const t0 = performance.now(); eye.camera = camera; eye.n = 0; const A = this.aim, W = this.W;
    if (A && A.t >= .25) { const q = this.launch(A), k = KINDS[A.kind], e = this.extra(); e.kind = A.kind; for (let i = 0; i < 3; i++) { e.pos[i] = q.from[i]; e.size[i] = k.size[i] * A.s; } for (let i = 0; i < 4; i++) e.quat[i] = q.quat[i]; e.rad = Math.hypot(...e.size) / 2; e.ghost = true; if (k.cg) e.off = k.cg.map(v => -v * A.s);
      let x = q.from[0], y = q.from[1], z = q.from[2], vy = q.vel[1]; const h = .07; for (let i = 0; i < 48; i++) { x += q.vel[0] * h; y += vy * h; z += q.vel[2] * h; vy -= G9 * h; if (y < (this.G.ocean?.heightAt(x, z) ?? 0)) break; if (A.hit && len3(x - A.hit[0], y - A.hit[1], z - A.hit[2]) < q.v * h) break; const c = this.extra(), s = clamp(len3(x - camera.position.x, y - camera.position.y, z - camera.position.z) * .006, .06, 3); c.kind = 's-dot'; c.rad = s; c.pos[0] = x; c.pos[1] = y; c.pos[2] = z; c.size[0] = c.size[1] = c.size[2] = s; } }
    for (const p of W.props) if (p.alive && p.tether) { const h = p.T.hook || [0, 0, 0], Q = p.quat, x = Q[0], y = Q[1], z = Q[2], w = Q[3], ty = h[1], a = [p.pos[0] + 2 * (x * y - w * z) * ty, p.pos[1] + (1 - 2 * (x * x + z * z)) * ty, p.pos[2] + 2 * (y * z + w * x) * ty], s = Math.max(.75, p.scale * .8); this.chain(p.tether.pos, a, p.tether.len, s); const e = this.extra(); e.kind = 's-hook'; e.rad = 2 * s; e.size[0] = e.size[1] = e.size[2] = 1.7 * s; e.pos[0] = p.tether.pos[0]; e.pos[1] = p.tether.pos[1] + 1.2 * s; e.pos[2] = p.tether.pos[2]; e.quat[0] = e.quat[1] = e.quat[2] = 0; e.quat[3] = 1; }
    if (this.holeMeshes) for (let i = 0; i < 2; i++) { const m = this.holeMeshes[i], h = this.holes[i]; m.visible = !!(h && h.alive && h.hr > .01); if (!m.visible) continue; m.position.set(h.pos[0], h.pos[1], h.pos[2]); m.scale.setScalar(h.hr * 9); m.quaternion.copy(camera.quaternion); m.material.uniforms.uT.value = h.age; }
    this.cpu.update = performance.now() - t0;
  }
  makeHole() { // a dark ball, its bright photon ring, and a tilted disc of glowing gas bent up behind it
    const T = this.G.THREE, g = new T.PlaneGeometry(1, 1), mk = () => { const m = new T.Mesh(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, premultipliedAlpha: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, uniforms: { uT: { value: 0 } }, vertexShader: 'varying vec2 p;void main(){p=uv*9.-4.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 p;uniform float uT;float h(vec2 q){return fract(sin(dot(q,vec2(12.9898,78.233)))*43758.5453);}float n(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      vec3 gas(float r,float a,out float k){ k=smoothstep(1.25,1.7,r)*smoothstep(4.3,2.,r); float w=a+9./(r*sqrt(r))*uT*.35; vec2 c=vec2(cos(w),sin(w)); float f=n(c*r*2.6+7.)*.5+n(c*r*6.)*.32+n(c*r*13.)*.18; k*=smoothstep(.22,.85,f+.25*(2.-r*.5)); return mix(vec3(9.,2.1,.35),vec3(34.,27.,20.),smoothstep(3.2,1.4,r))*(1.+.75*cos(a)); }
      void main(){ float r=length(p),edge=smoothstep(4.5,3.4,r); vec3 c=vec3(0.); float a=0.,k; float ball=1.-smoothstep(.97,1.02,r);
        a=max(ball,.75*exp(-max(r-1.,0.)*1.6)); { float q=length(vec2(p.x,p.y*1.05)); vec3 g=gas(q*1.12,atan(p.y,p.x),k); k*=smoothstep(1.0,1.12,r)*.55*smoothstep(3.1,1.4,r); c+=g*k; a=max(a,k); } // light from behind, lensed over the top
        c+=vec3(30.,24.,18.)*exp(-pow((r-1.09)/.035,2.)); { vec2 d=vec2(p.x,p.y*4.2-.0); float q=length(d); vec3 g=gas(q,atan(d.y,d.x),k); if(p.y>0.) k*=smoothstep(.95,1.05,r); c=mix(c,g,k); a=max(a,k); }
        gl_FragColor=vec4(c*edge,clamp(a,0.,1.)*edge); }` })); m.visible = false; m.frustumCulled = false; m.renderOrder = 5; this.fxGroup.add(m); return m; }; this.holeMeshes = [mk(), mk()];
  }
  clear() { this.aim = null; this.yard.clear(); for (const h of this.holes) h.wave?.remove?.(0); this.holes.length = 0; for (const f of this.fires) f.e?.remove?.(); this.fires.length = 0; const W = this.W; if (W) { const i = W.forces.indexOf(this.pull); if (i >= 0) W.forces.splice(i, 1); for (const p of W.props) p.alive = false; } eye.n = 0; if (this.holeMeshes) for (const m of this.holeMeshes) m.visible = false; }
}
const W0 = (W, V) => W.vessels.includes(V);
export function create(G) { return new Objects(G); }
