// Supply crates: what is in them, the way down, who helps themselves, and what happens when they are broken or burn. The box itself is an ordinary loose object of src/sim/props.js
// (it lands, floats, slides, is pushed, breaks), so nothing here moves it except the parachute. The picture is in crateView.js. No three import.
import { KINDS } from '../sim/props.js';
import { WEAPONS, IDS } from './arms.js';
export const ARMS = 'armscrate', AMMO = 'ammocrate', CAP = 24;
KINDS[ARMS] ||= { size: [1.5, .5, .54], mass: 118, frag: 210, into: 'plank', n: 9, mu: .6, q: 5e5, bounce: .06 };
KINDS[AMMO] ||= { size: [.86, .42, .46], mass: 96, frag: 230, into: 'plank', n: 6, mu: .6, q: 6e5, bounce: .06 };
const R = Math.random, clamp = (x, a, b) => x < a ? a : x > b ? b : x, FALL = 5.2, usable = id => WEAPONS[id] && !WEAPONS[id].tool;
/** How many of a weapon go into one crate: big ones fewer, thrown ones by the dozen. */
export const count = w => w.cls === 'throw' ? 12 : w.cls === 'pistol' ? 6 : w.cls === 'heavy' || w.cls === 'launcher' ? 2 : 4;
/** Rounds that come with a weapon beside the full magazine. */
export const spare = w => w.cls === 'throw' ? 0 : w.cls === 'blade' ? 0 : w.mag * (w.mag < 3 ? 5 : w.mag > 90 ? 2 : 4);
const name = id => WEAPONS[id]?.name || id;
export const label = kind => kind === 'ammo' ? 'Ammunition' : kind === 'mixed' ? 'Mixed arms' : name(kind);
/** The menu, always read from the weapon table: a new weapon is in it by itself. */
export const kinds = () => [['ammo', 'Ammunition', 'Refills what people carry'], ['mixed', 'Mixed arms', 'One of several kinds'], ...IDS.filter(usable).map(k => [k, WEAPONS[k].name, count(WEAPONS[k]) + ' in a crate'])];
export class Crates {
  /** H = hands, X = { boom(p, w, by), pop(p, id), drop(id, p, vel, mag) } */
  constructor(G, H, X) { this.G = G; this.H = H; this.X = X; this.list = []; this.going = []; this.t = 0; this.turn = 0; this.lookT = 0; (G.uses ||= []).push(P => this.offer(P)); }
  /** kind: 'ammo', 'mixed' or a weapon id. chute: from the sky by parachute, otherwise it stands where `at` is. */
  spawn(kind, at, { chute = false, yaw = R() * 6.283, side = 'player', vel = [0, 0, 0] } = {}) {
    if (kind !== 'ammo' && kind !== 'mixed' && !usable(kind) || !at || !isFinite(at[0] + at[1] + at[2])) return null; const k = kind === 'ammo' ? AMMO : ARMS, W = this.G.world, y = at[1] + (chute ? 62 : KINDS[k].size[1] / 2 + .06), q = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
    while (this.list.length >= CAP) this.remove(this.list[0]); const p = W.spawnProp?.(k, [at[0], y, at[2]], chute ? [0, -FALL, 0] : [...vel]); if (!p) return null; for (let i = 0; i < 4; i++) p.q[i] = p.pq[i] = p.quat[i] = q[i]; p.ang.fill(0); const items = [];
    if (kind === 'mixed') { const L = IDS.filter(i => usable(i) && !WEAPONS[i].alien && WEAPONS[i].cls !== 'blade'); while (items.length < 4) { const id = L[R() * L.length | 0]; if (!items.includes(id)) items.push(id); } } else if (kind !== 'ammo') for (let i = 0; i < count(WEAPONS[kind]); i++) items.push(kind);
    const c = { p, kind, items, n0: items.length, ammo: kind === 'ammo' ? 14 : 0, open: 0, want: 0, chute: chute ? { t: 0, down: false, sway: R() * 6, at: null } : null, hot: 0, burn: -1, pops: 0, popT: 0, was: 0, side, t: 0 }; this.list.push(c); return c;
  }
  remove(c) { c.p.alive = false; c.gone = true; const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1); }
  get(p) { return this.list.find(c => c.p === p) || null; }
  /** Things inside that go off as a whole. */
  charge(c) { let b = null; for (const id of c.items) { const w = WEAPONS[id]; if ((w.blast || w.shell === 'fire' || w.cast === 'well') && (!b || (w.blast?.[0] || 0) > (b.blast?.[0] || 0))) b = w; } return b; }
  has(c) { return c.items.length > 0 || c.ammo > 0; }
  // ---------------------------------------------------------------- taking
  offer(P) {
    const p = P?.p, at = P?.c?.pos; if (!p || p.solo || !at) return null; let b = null, D = 2.1; for (const c of this.list) { if (c.chute && !c.chute.down) continue; const q = c.p.p, d = Math.hypot(q[0] - at[0], q[2] - at[2]); if (d < D && Math.abs(q[1] - at[1] - .4) < 1.5) { D = d; b = c; } }
    if (b) { if (!b.want) return { text: 'E  open the crate: ' + label(b.kind), run: () => this.lid(b) }; if (b.items.length) { const id = b.items[b.items.length - 1]; return { text: `E  take: ${name(id)}  (${b.items.length} left)`, run: () => this.take(b, p, P) }; } if (b.ammo > 0) return { text: 'E  take ammunition', run: () => { const n = this.take(b, p, P); P.hud?.say?.(n > 0 ? n + ' rounds' : n === 0 ? 'Already full' : 'Magazine full'); P.helpT = 1.6; } }; }
    const d = this.X.lying?.(at, 1.5); return d ? { text: 'E  pick up: ' + name(d.id), run: () => { if (this.X.pick(d)) { this.arm(p, d.id, d.mag, WEAPONS[d.id].cls === 'throw' ? 1 : WEAPONS[d.id].mag); P.equip?.('guns', d.id); } } } : null;
  }
  lid(c) { if (!c.want) { c.want = 1; const e = this.G.world.emit('impact', c.p.p, .16); if (e) e.what = 'wood'; } }
  /** The weapon in their hands, with a counted reserve. */
  arm(p, id, mag, n) { const w = WEAPONS[id], D = p.data ||= {}, had = D.ammo && id in D.ammo; if (!had && (this.H.get(p)?.id === id || D.mags && id in D.mags)) return; /* they have one with endless rounds from the menu: it stays so */ this.H.supply(p, id, n); if (w.cls !== 'throw' && w.cls !== 'blade') { (D.mags ||= {})[id] = had ? D.mags[id] ?? w.mag : mag ?? w.mag; } }
  /** One thing out of the crate for person p. Ammunition: how many rounds they got (-1 = theirs is endless). */
  take(c, p, P = null) {
    if (!this.has(c)) return 0; this.lid(c); this.G.world.emit('reload', c.p.p, .3); if (c.items.length) { const id = c.items.pop(), w = WEAPONS[id]; this.arm(p, id, w.mag, w.cls === 'throw' ? 1 : spare(w)); if (P?.equip) P.equip('guns', id); else this.H.give(p, id); return 1; }
    const A = p.data?.ammo, now = this.H.get(p); let n = 0; for (const id in A || {}) { const w = WEAPONS[id]; if (w && w.cls !== 'blade') n += this.H.supply(p, id, w.cls === 'throw' ? 4 : w.mag * 4); } if (n > 0) c.ammo--; if (now && !(A && now.id in A)) { if (now.mag < now.w.mag) { now.mag = now.w.mag; c.ammo--; } return n || -1; } return n;
  }
  /** People close by who would help themselves: by their work, their nerve and whether there is a reason to. */
  keen(p) { const B = p.brain, r = p.role; if (p.isPlayer || !p.alive || p.gone || p.awake === false || p.ctl !== 'brain' || p.state !== 'stand' || p.data?.yield || p.stone) return 0; const nerve = typeof B?.brave === 'function' ? B.brave() : .4, fight = p.fear > .15 || !!B?.foe || this.alarm > 0; if (r === 'guard' || r === 'pirate') return 1; return fight && nerve > .55 ? nerve : 0; }
  crowd(c) {
    if (!this.has(c) || this.going.length >= 6) return; const q = c.p.p, P = this.G.people; if (!P?.near) return; let n = this.going.filter(g => g.c === c).length; for (const p of P.near(q[0], q[2], 20, this.tmp ||= [])) { if (n >= 3 || this.going.length >= 6) break; if (Math.abs(p.pos[1] - q[1]) > 2.5 || this.going.some(g => g.p === p)) continue; if (c.items.length ? p.weapon : !this.low(p)) continue; if (!(this.keen(p) > R())) continue; n++; p.ctl = 'script'; this.going.push({ c, p, t: 0 }); }
  }
  low(p) { const A = p.data?.ammo, id = p.weapon; return !!(A && id && id in A && A[id] < WEAPONS[id].mag); }
  /** Where to stand at it: before the nearer long side, a step away from the boards, everybody at a place of their own. */
  beside(c, p, g) {
    const b = c.p, q = b.q, S = KINDS[b.kind].size, dx = p.pos[0] - b.p[0], dz = p.pos[2] - b.p[2]; let nx = 2 * (q[0] * q[2] + q[3] * q[1]), nz = 1 - 2 * (q[0] * q[0] + q[1] * q[1]), h = Math.hypot(nx, nz); /* the short axis of the box, seen from above */ if (h < .5) { nx = dx; nz = dz; h = Math.hypot(nx, nz) || 1; } nx /= h; nz /= h; g.side ||= nx * dx + nz * dz < 0 ? -1 : 1; g.slot ??= [0, 1, -1].find(k => !this.going.some(o => o !== g && o.c === c && o.side === g.side && o.slot === k)) ?? 0; const d = (S[2] / 2 + .42) * g.side, u = g.slot * .5; return [b.p[0] + nx * d + nz * u, b.p[2] + nz * d - nx * u];
  }
  walk(dt) {
    for (let i = this.going.length - 1; i >= 0; i--) { const g = this.going[i], p = g.p, c = g.c, q = c.p.p; g.t += dt; const off = c.gone || !c.p.alive || !this.has(c) || g.t > 14 || c.burn >= 0; if (p.gone || !p.alive || p.isPlayer || p.ctl !== 'script' || off || p.state !== 'stand') { if (!p.gone && p.alive && !p.isPlayer && p.ctl === 'script') { p.ctl = 'brain'; p.want.speed = 0; } this.going.splice(i, 1); continue; }
      const x = q[0] - p.pos[0], z = q[2] - p.pos[2], W = p.want; if (g.at === undefined) { const [tx, tz] = this.beside(c, p, g), ax = tx - p.pos[0], az = tz - p.pos[2], l = Math.hypot(ax, az) || 1; W.x = ax / l; W.z = az / l; W.speed = l > 1.8 ? 3.6 : l > .22 ? 1.2 : 0; W.yaw = undefined; if (l <= .22 || l < .7 && g.t > 9) { g.at = g.t + 1; W.yaw = Math.atan2(z, x); p.kneel?.(1.1); this.lid(c); } } else { W.speed = 0; if (g.t > g.at) { this.take(c, p); p.ctl = 'brain'; this.going.splice(i, 1); } } }
  }
  // ---------------------------------------------------------------- per step
  step(dt) {
    this.t += dt; this.alarm = Math.max(0, (this.alarm || 0) - dt / 20); if (!this.list.length && !this.going.length) return; const G = this.G, W = G.world, props = W.props;
    for (let i = this.list.length - 1; i >= 0; i--) { const c = this.list[i], p = c.p; c.t += dt; if (!p.alive || p.breakNow) { if (p.breakNow) this.burst(c); c.gone = true; this.list.splice(i, 1); continue; } if (c.t > .1 && !props.includes(p)) { c.gone = true; this.list.splice(i, 1); continue; } c.open += clamp(c.want - c.open, -dt * 1.4, dt * 1.9); if (c.chute) this.glide(c, dt); this.heat(c, dt); }
    if (this.t > this.lookT && this.list.length) { this.lookT = this.t + .5; const c = this.list[this.turn++ % this.list.length]; if (!c.chute || c.chute.down) this.crowd(c); } if (this.going.length) this.walk(dt);
  }
  /** Under the canopy: a steady fall, carried by the wind, swinging a little and kept upright. */
  glide(c, dt) {
    const h = c.chute, p = c.p, W = this.G.world; h.t += dt; if (h.down) { if (h.t > h.end) c.chute = null; return; } const v = p.vel, e = this.G.env || {}, w = (e.wind || 0) * .32, a = e.windDir || 0, k = Math.min(1, dt * 2.2); v[1] += (-FALL - v[1]) * Math.min(1, dt * 5) + 9.81 * dt; v[0] += (Math.cos(a) * w - v[0]) * k; v[2] += (Math.sin(a) * w - v[2]) * k;
    const q = p.q, ux = 2 * (q[0] * q[1] - q[3] * q[2]), uy = 1 - 2 * (q[0] * q[0] + q[2] * q[2]), uz = 2 * (q[1] * q[2] + q[3] * q[0]), s = Math.sin(h.t * 1.7 + h.sway) * .10; p.ang[0] += (-uz * 6 + s - p.ang[0] * 1.8) * dt; p.ang[2] += (ux * 6 + s * .7 - p.ang[2] * 1.8) * dt; p.ang[1] *= 1 - dt; void uy; p.still = 0;
    const land = h.t > .6 && (p.wn > 0 || p.zz || p.sub > .15 || p.p[1] < (W.floor?.(p.p[0], p.p[2]) ?? this.G.terrain?.heightAt(p.p[0], p.p[2]) ?? -1e9) + .4); if (land) { h.down = true; h.wet = p.sub > .15; h.end = h.t + 24; h.fell = h.t; h.at = [p.p[0], p.p[1] - KINDS[p.kind].size[1] / 2, p.p[2]]; h.dir = [Math.cos(a), Math.sin(a)]; h.ref = p.bV || null; h.b = p.bb || null; if (h.b && h.ref?.toRest) h.l = h.ref.toRest(h.b, h.at[0], h.at[1], h.at[2], [0, 0, 0]) || null; const b = this.G.world.emit('impact', p.p, .3); if (b) b.what = 'wood'; }
  }
  /** Fire beside it and hard hits. What is inside gets hot, then single rounds go, then the charges all at once. */
  heat(c, dt) {
    const G = this.G, p = c.p; if ((c.lookT = (c.lookT || 0) - dt) <= 0) { c.lookT = .4; let f = Math.max(0, +G.fire?.heatAt?.(p.p) || 0) * .12 + (p.burnt > .25 ? 1 : 0); for (const q of G.guns?.fires || []) if (Math.hypot(q.p[0] - p.p[0], q.p[1] - p.p[1], q.p[2] - p.p[2]) < q.r + .6) f = Math.max(f, 1); c.flame = p.sub > .4 ? 0 : Math.min(2, f); }
    c.hot = clamp(c.hot + (c.flame > .1 ? c.flame : -.4) * dt, 0, 20); const hit = p.hurt - c.was; c.was = p.hurt; if (hit > 3 && this.has(c) && R() < (this.charge(c) ? .05 : .02) + Math.min(.3, hit / 400)) c.hot = Math.max(c.hot, 7);
    if (c.burn < 0) { if (c.hot > 6 && this.has(c)) { c.burn = 0; c.pops = c.ammo * 3 + c.items.length * 5; } return; }
    c.burn += dt; if (p.sub > .7) { c.burn = -1; c.hot = 0; return; } if ((c.popT -= dt) <= 0 && c.pops > 0) { c.pops--; c.popT = .06 + R() * R() * .8; this.X.pop([p.p[0], p.p[1] + .2, p.p[2]], c.items.find(i => WEAPONS[i].d && !WEAPONS[i].shell) || 'rifle', p); }
    const w = this.charge(c); if (w && c.burn > 2.2) { this.explode(c, w); return; } if (c.pops <= 0 && !w) { /* charges do not fizzle out: they go up at their time */ c.items.length = 0; c.ammo = 0; p.breakNow = true; }
  }
  explode(c, w) { const n = c.items.filter(i => WEAPONS[i].blast).length, p = c.p, at = [p.p[0], p.p[1] + .1, p.p[2]]; c.items.length = 0; c.ammo = 0; p.breakNow = true; this.X.boom(at, w, Math.max(1, n)); }
  /** Smashed: charges may go with it, everything else lies about. */
  burst(c) { const p = c.p, w = this.charge(c), hard = p.hurt > KINDS[p.kind].frag * 1.6; if (w && (c.burn >= 0 || hard && R() < .7)) { this.X.boom([...p.p], w, c.items.filter(i => WEAPONS[i].blast).length || 1); return; } let n = 0; for (const id of c.items) { if (n++ >= 6) break; this.X.drop(id, [p.p[0] + (R() - .5) * .8, p.p[1] + .15 + R() * .2, p.p[2] + (R() - .5) * .5], [p.vel[0] + (R() - .5) * 3, 1 + R() * 2.5, p.vel[2] + (R() - .5) * 3], WEAPONS[id].mag); } c.items.length = 0; }
  handle(e) { if (e.type === 'gunshot' || e.type === 'explosion') this.alarm = 1; }
  clear() { for (const g of this.going) if (!g.p.gone && g.p.ctl === 'script') g.p.ctl = 'brain'; this.going.length = 0; for (const c of this.list) { c.p.alive = false; c.gone = true; } this.list.length = 0; this.alarm = 0; }
}
