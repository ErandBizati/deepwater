// Course of a methane blowout as the eye sees it (the forces are in sim/disasters.js): the sea turns white and heaves, wet gas spreads low over the water,
// a flame front runs through it, the burning gas lifts off as one rolling ball and goes over into smoke, and what still bubbles up burns on the surface.
import { env } from '../core/env.js';
import { fireVolume } from './fireVolume.js';
const TAU = Math.PI * 2, clamp = (x, a, b) => x < a ? a : x > b ? b : x, sst = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, geo = (l, a, b) => a * Math.pow(b / a, (l - 1) / 9), fr = x => x - Math.floor(x), h1 = n => fr(Math.sin(n * 127.1 + 311.7) * 43758.5453);
export class Methane {
  constructor(fx, e) {
    this.fx = fx; this.e = e; this.v = fx.vol.add('gas'); this.jets = []; this.fires = []; const R = e.R, Rb = this.Rb = R * .56 + 3; this.vf = 12 + R * .28; this.rise = 1.05 * Math.sqrt(9.8 * Rb); this.Td = 1.5 * Math.pow(Rb, .42); this.k = 0;
    this.gone = false; this.sd = Math.random() * 100; this.flames = f => this._flames(f); fireVolume(fx.G)?.producers.add(this.flames); // Td: seconds until the ball has burnt out
  }
  /** Seconds since the front started, or -1. */
  get tf() { return this.e.fire ? this.e.t - this.e.t0 : -1; }
  // Spray, gas and flames all fill the same few hundred metres here: far spray, gas, flames, smoke, then the spray between the camera and the fire.
  _order(on) { this.fx.vol.mesh.renderOrder = on ? 12.8 : -5; const steam = this.fx.G.substances?.gas?.gm; if (steam) steam.renderOrder = on ? 12.6 : 23; if (!on) this.fx.split.set(null); }
  update(dt, cam, D, now) {
    if (!this.ordered) this._order(this.ordered = true);
    const e = this.e, R = e.R, tf = this.tf, v = this.v, E = this.fx.G.effects, wx = Math.cos(env.windDir) * env.wind, wz = Math.sin(env.windDir) * env.wind; let glow = 0, gy = 5; { const d = Math.max(Math.hypot(e.x - cam.position.x, e.z - cam.position.z) - R * .95, R * .14); this.fx.split.set(d * .8, d * 1.2); }
    const lay = 1.5 + R * .06, Rc = R * (.30 + .85 * sst(0, 10, e.t)), sea = D.sea(e.x, e.z), front = tf >= 0 ? tf * this.vf + R * .02 : -1, tb = tf - .22 * R / this.vf, u = tb / this.Td, Rb = this.Rb;
    if (v) {
      const on = tb > 0, heat = on ? 1.14 * (1 - sst(.08, 1.0, u)) : 0, grow = on ? .42 + .58 * sst(0, .32, u) + .16 * Math.max(0, u - .3) : 0, slow = this.rise * this.Td, rb = Rb * grow, y = on ? sea + rb * .35 + slow * (u < 1 ? .5 * u * u + .28 * u : .78 + .62 * (1 - Math.exp(-(u - 1) * .9))) : sea, thin = on ? sst(0, .05, u) * (1 - sst(1.5, 4.2, u)) : 0, dx = wx * tb * .55, dz = wz * tb * .55;
      const cloud = e.s * sst(.5, 7, e.t) * (tf < 0 ? 1 : 1 - sst(1, 2.2, front / (R * 1.1))) * .6, stem = on ? Rb * .42 * (1 - sst(.35, 1.15, u)) : 0;
      v.A.set(e.x, e.z, Rc, lay); v.B.set(now, front, this.vf, sea); v.C.set(Math.max(y - sea, .1), Math.max(rb, .5), Math.max(rb * (on ? .92 - .12 * sst(.4, 1.5, u) : 1), .5), heat); v.D.set(cloud, thin, clamp((u - .9) * .22, 0, .6), this.rise * (.35 + .65 * Math.exp(-Math.max(u, 0) * .8))); v.E.set(on ? dx : 0, on ? dz : 0, stem, tf >= 0 ? 7 * Math.exp(-tf * .5) : 0);
      const out = tf > 6 + R / this.vf && cloud < .004, w = Math.max(out ? 0 : Rc * 1.3, on ? rb * 1.45 : 0) + 6, low = out && stem <= 0 ? Math.max(0, y - sea - rb * 1.5) : -6, top = Math.max(lay * (tf >= 0 ? 12 : 2.2), on ? y - sea + rb * 1.4 : 0) + 3; v.min.set(Math.min(e.x - w, e.x + v.E.x - w), sea + low, Math.min(e.z - w, e.z + v.E.y - w)); v.max.set(Math.max(e.x + w, e.x + v.E.x + w), sea + top, Math.max(e.z + w, e.z + v.E.y + w));
      if (tf >= 0) { const f = Math.min(1, front / R) * Math.exp(-tf * 1.1 / Math.max(this.Td * .3, .6)); glow = Math.max(f * .55, heat * heat * (on ? 1 : 0)) * 260 * (R * R * .25 + 60); gy = on ? Math.min(y, Rb * 1.4) : lay; }
      if (cloud < .004 && (tf >= 0 ? u > 4.2 : e.ending)) { this.fx.vol.remove(v); this.v = null; }
    }
    // wherever gas breaks the surface: short fountains that wander over the area, tall in the middle
    const nj = Math.round(3 + e.l * .7); if (E?.addEmitter) { while (this.jets.length < nj) this.jets.push({ em: null, t: Math.random(), x: e.x, z: e.z }); for (let i = 0; i < nj; i++) { const j = this.jets[i], mid = i < 2; if (!j.em) j.em = E.addEmitter({ kind: 'spray', pos: [e.x, 0, e.z], dir: [0, 1.3, 0], size: 1, rate: 0 }); if ((j.t -= dt) < 0) { j.t = .5 + Math.random() * 1.1; const a = Math.random() * TAU, r = R * (mid ? .2 : .85) * Math.sqrt(Math.random()); j.x = e.x + Math.cos(a) * r; j.z = e.z + Math.sin(a) * r; j.s = geo(e.l, .5, 5.5) * (mid ? 1.35 : .5 + .6 * Math.random()); } j.em.pos.set(j.x, D.sea(j.x, j.z) + .1, j.z); j.em.size = j.s || 1; j.em.rate = (tf < 0 ? 1 : .0) * e.s * .75 * Math.min(1, j.t * 5); } }
    const burn = tf > 0 ? sst(.45 * this.Td, 1.05 * this.Td, tb) * e.s : 0; this.k = burn; this.fx.paint.set(3, e.x, e.z, R, sst(0, 5, e.t) * Math.min(1, e.s * 1.3), now, clamp(glow * 4e-6 + burn * .16, 0, 1.4) * (1 - .7 * env.u.uNight.value), 0, 0);
    if (E) E.burning = tf > 0 && tb < this.Td * 1.6 ? e : null; // no white puffs of air inside the fireball
    // smoke and light of what burns on
    if (burn > .02 && E?.addEmitter && this.fires.length < 3) { const s = clamp(R * .075, .9, 9), m = E.addEmitter({ kind: 'fire', pos: [e.x, 2, e.z], size: s, rate: 0 }), i = this.fires.length; if (m) { m.own = true; m.at = o => { const a = Math.random() * TAU, r = R * .7 * Math.sqrt(Math.random()); o.x = e.x + Math.cos(a) * r; o.z = e.z + Math.sin(a) * r; o.y = D.sea(o.x, o.z) + R * .3; }; m.pos.set(e.x + Math.cos(i * 2.1) * R * .4, 4 + R * .1, e.z + Math.sin(i * 2.1) * R * .4); this.fires.push(m); } }
    for (const m of this.fires) m.rate = burn; if (burn) { const g2 = burn * 26 * (R * R * .25 + 60) * (.9 + .1 * Math.sin(now * 9) * Math.sin(now * 3.7)); if (g2 > glow) { glow = g2; gy = 4 + R * .12; } }
    return { glow, y: sea + gy };
  }
  // flames over the bubbling water: every patch flares up, lives a few seconds and is born again elsewhere
  _flames(f) {
    const e = this.e, k = this.k; if (!(k > .01)) return; const R = e.R, O = this.fx.G.ocean, n = Math.round(10 + e.l * 1.4), wx = Math.cos(env.windDir) * env.wind, wz = Math.sin(env.windDir) * env.wind; for (let i = 0; i < n; i++) {
      const P = 5 + 4 * h1(i + this.sd), q = e.t / P + h1(i * 7.3 + this.sd), c = Math.floor(q), a = fr(q), id = i * 31.7 + c * 13.1 + this.sd, an = h1(id) * TAU, r = R * .8 * Math.pow(h1(id + 5), .7), x = e.x + Math.cos(an) * r, z = e.z + Math.sin(an) * r, s = (.6 + .8 * h1(id + 9)) * sst(0, .22, a) * (1 - sst(.72, 1, a)) * (1.15 - .5 * r / R); if (s < .05) continue;
      const w = (1 + R * .12) * (.5 + .5 * s), h = (4 + R * .32) * s * (.5 + .5 * k), ln = .075 / Math.sqrt(h + 1); f.add(x, (O.heightAt(x, z) || 0) - .1, z, Math.max(w, h * .22), h, Math.min(1, s * 2) * k, fr(id * .377), .33, wx * ln, wz * ln); }
  }
  off() { if (this.fx.G.effects) this.fx.G.effects.burning = null; this._order(this.ordered = false); if (this.v) this.fx.vol.remove(this.v); this.v = null; for (const j of this.jets) j.em?.remove(); for (const m of this.fires) m.remove(); this.jets.length = this.fires.length = 0; fireVolume(this.fx.G)?.producers.delete(this.flames); this.fx.paint.set(3); this.k = 0; }
}
