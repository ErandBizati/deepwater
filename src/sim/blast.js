// Blast model: pure functions (they run in node) and BlastShow, which drives light, clouds, fronts and glare from a detonation.
// Overpressure and heat radii: Nuclear Weapons Archive FAQ section 5 (public). Radii scale with yield^0.33 (pressure) and yield^0.41 (heat).
// GAME SCALE: every distance is multiplied by RANGE, so a 20 kt burst fits the 4 km map.
export const RANGE = 0.6, SOUND = 343, P0 = 101325, PSI = 6894.76;
const KM = [2.2, 1.0, 0.71, 0.45, 0.28], PS = [1, 3, 5, 10, 20];   // 1 kt, best burst height
const lx = KM.map(Math.log), lp = PS.map(p => Math.log(p * PSI));
/** Peak overpressure in Pa at r metres (game distance). Log-log table, extended with its end slopes; capped at 200 MPa. */
export function overpressure(r, kt, burst = 'airburst') {
  const eff = burst === 'surface' ? 0.75 : burst === 'underwater' ? 0.32 : 1, z = Math.log(Math.max(r, 0.5) / (1000 * RANGE * eff * Math.pow(kt, 0.33))); let i = 0; while (i < 3 && z < lx[i + 1]) i++;
  const s = (lp[i + 1] - lp[i]) / (lx[i + 1] - lx[i]); let L = lp[i] + (z - lx[i]) * s; if (z < lx[4]) L -= (lx[4] - z) * 0 - 0.35 * (lx[4] - z); return Math.min(2e8, Math.exp(L));
}
/** Thermal exposure in J/cm2 at r metres. 8 cal/cm2 lies at 0.67 km x yield^0.41. */
export function thermal(r, kt, burst = 'airburst') { const k = burst === 'surface' ? 0.6 : burst === 'underwater' ? 0.004 : 1, q = 670 * RANGE * Math.pow(kt, 0.41) / Math.max(r, 5); return Math.min(1e5, 33.5 * q * q * k * Math.exp(-r / 14000)); }
/** Front speed from the Rankine-Hugoniot relation. */
export const frontSpeed = p => Math.min(4000, SOUND * Math.sqrt(1 + 6 * p / (7 * P0)));
/** Radius where the pressure falls to p. */
export function radiusFor(p, kt, burst) { let a = 1, b = 60000; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (overpressure(m, kt, burst) > p) a = m; else b = m; } return a; }
export const burstHeight = (kt, burst) => burst === 'airburst' ? 2.3 * (kt <= 5 ? 52 * Math.pow(kt, 0.36) : 92.8 * Math.pow(Math.min(kt, 1000) / 5, 0.16) * Math.pow(Math.max(kt, 1000) / 1000, 0.22)) * (1 - .15 * Math.max(0, Math.log10(kt / 1000))) : // 2.3 fireball radii (fx/nuke.js)
  burst === 'underwater' ? -Math.min(60, 14 + 9 * Math.pow(kt, 0.3)) : 2;

/** world.fronts entry. */
export function makeFront(o) {
  const kt = o.yieldKt, burst = o.burst || 'airburst', R0 = 4 * Math.cbrt(kt);
  return { x: o.x, y: o.y, z: o.z, r: R0, prevR: 0, t: 0, yieldKt: kt, burst, speed: 4000, alive: true, done: false, id: ++ids, peakAt: r => overpressure(r, kt, burst), heatAt: r => thermal(r, kt, burst), rMax: radiusFor(o.minP || 400, kt, burst), arrive(d) { return arrival(this, d); } };
}
/** Seconds after the burst at which the front is d metres from it. The table is made once, when somebody asks. */
export function arrival(f, d) { let T = f.times; if (!T) { T = f.times = [[0, 0]]; let r = 4 * Math.cbrt(f.yieldKt || .001), t = 0; T.push([r, 0]); while (r < 6e4) { const s = r * .08, v = f.fixed || frontSpeed(f.peakAt(r + s / 2)); t += s / v; r += s; T.push([r, t]); } } let i = 1; while (i < T.length - 1 && T[i][0] < d) i++; const a = T[i - 1], b = T[i]; return a[1] + (b[1] - a[1]) * Math.max(0, (d - a[0]) / (b[0] - a[0] || 1)); }
let ids = 0;
/** One step; prevR..r is the shell swept this step. */
export function stepFront(f, dt) {
  f.prevR = f.r; f.t += dt; let left = dt, n = 0; while (left > 1e-7 && n++ < 24) { const v = frontSpeed(f.peakAt(f.r)), h = Math.min(left, Math.max(0.0008, f.r * 0.12 / v)); f.r += v * (n === 24 ? left : h); left -= h; f.speed = v; }
  if (f.r > f.rMax) { f.alive = false; f.done = true; } return f;
}

const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
export class BlastShow {
  constructor({ sky, pipeline, nuke }) { this.sky = sky; this.pipe = pipeline; this.nuke = nuke; this.list = []; this.hold = false; this.clouds = 0; }
  /** o = {x, z, sea, y (height above the sea, negative below), yieldKt, burst, land, humid, cloudScale, slow, life, fuel, noCloud, look}. Returns {front, cloud}. */
  detonate(o) {
    const front = makeFront({ x: o.x, y: (o.sea || 0) + Math.max(o.y, 0), z: o.z, yieldKt: o.yieldKt, burst: o.burst, minP: o.minP }), e = { front, cloud: null, o, t: 0, view: { x: front.x, y: front.y, z: front.z, r: 0, look: 0, damp: 1 }, shock: null }; e.hist = [0, front.r];
    if (!o.noCloud) e.cloud = this.nuke.add({ ...o, scale: o.cloudScale, frontR: () => e.front.r + (e.after || 0) });
    if (o.yieldKt > 0.05) e.shock = this.sky.addShock({ x: front.x, y: front.y, z: front.z, r: 1, strength: Math.min(1.15, 0.45 + 0.17 * Math.log10(o.yieldKt * 10)), clear: Math.min(26000, 1500 * Math.pow(o.yieldKt / 20, 0.3)) * (o.burst === 'underwater' ? .5 : 1), front });
    this.list.push(e); this.pipe.fronts.push(e.view); return e;
  }
  seek(t, cam) { for (let k = 0; k < t; k += 0.05) { const d = Math.min(0.05, t - k); this._advance(d); this.sky._shocks(d); this.nuke.update(d); } }
  _advance(dt) { for (const e of this.list) { e.t += dt; if (e.front.alive) stepFront(e.front, dt); else e.after = (e.after || 0) + SOUND * dt; } }
  update(dt, cam) {
    if (!this.list.length && !this.nuke.active) return; if (!this.hold && !this.stepped) this._advance(dt); const P = this.pipe, sky = this.sky, c = cam.position;
    for (let i = this.list.length - 1; i >= 0; i--) { const e = this.list[i], f = e.front, v = e.view; v.r = f.r; v.look = f.alive ? Math.min(1, Math.sqrt(f.peakAt(f.r) / 14000)) * (e.o.look ?? 1) * ss(0, .1, e.t) : v.look * Math.exp(-dt * 2); if (!f.alive && v.look < .01) { P.fronts.splice(P.fronts.indexOf(v), 1); this.list.splice(i, 1); } }
    const n = this.nuke.update(this.hold ? 0 : dt), fl = P.flash; P.heat.length = 0; let on = false;
    if (n && n.out.I > 1) {
      const q = n.out, d2 = (n.x - c.x) ** 2 + (q.y - c.y) ** 2 + (n.z - c.z) ** 2 + q.radius ** 2, E = q.I / d2, T = n.s.T; sky.setBlast(n.x, q.y, n.z, q.I, q.r, q.g, q.b, q.radius); on = true;
      fl.x = n.x; fl.y = q.y; fl.z = n.z; const w = 1 - Math.exp(-E / 160), pulse = Math.exp(-Math.max(0, T - .34) * 4.5) * (T > .05 && T < .34 ? .35 + .65 * Math.max(1 - ss(.05, .1, T), ss(.16, .32, T)) : 1); fl.k = 7 * w * pulse * (1 - .85 * n.fuel) * (n.burst === 'underwater' ? .3 : 1); const m = Math.max(q.r, q.g, q.b); fl.r = .55 + .45 * q.r / m; fl.g = .5 + .45 * q.g / m; fl.b = .45 + .45 * q.b / m; const s = sky._sun, rel = E / ((s.r + s.g + s.b) / 3 + .25); fl.bright = ss(.05, 1.6, rel) * (1 - ss(12, 24, T));
      fl.star = .9 * ss(2150, 3600, n.s.Kv) * w;
      if (T > .5 && q.K > 1100) P.heat.push({ x: n.x, y: q.y, z: n.z, radius: q.radius * 1.6, k: .8 * ss(1100, 2500, q.K) });
    }
    if (!on) { fl.k = 0; fl.bright = 0; fl.star = 0; if (sky.blast.I) sky.setBlast(0, 0, 0, 0, 1, 1, 1, 1); } sky.fastCube = this.nuke.list.some(x => x.s.T < 25); // reflections follow the fireball
  }
  clear() { this.list.length = 0; this.sky.clearShock?.(); this.pipe.fronts.length = 0; this.pipe.heat.length = 0; this.nuke.clear(); this.pipe.flash.k = 0; this.pipe.flash.bright = 0; this.pipe.flash.star = 0; this.sky.setBlast(0, 0, 0, 0, 1, 1, 1, 1); this.sky.fastCube = false; this.sky.refresh?.(); }
}
