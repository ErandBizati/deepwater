// The aliens' weapons in people's hands: six entries more in the table of G.guns, so that everybody can carry, reload, drop and be given them. What comes out is a cast of the same weapons the craft use, at hand size.
import { WEAPONS, IDS } from '../combat/arms.js';
import { TOOLS as GUNS } from '../combat/guns.js';
import { add } from './works.js';
const P = (...d) => d.map(x => `<path d="${x}"/>`).join('');
const NEW = {
  'x-glim': { name: 'Glimmer', cls: 'pistol', mag: 14, rpm: 240, v0: 150, spread: .008, kick: .02, reload: 1.4, range: 90, muzzle: [.17, .075, 0], fore: [-.01, -.02, -.035], cast: 'plasma', power: 1, about: 'small bolts that burst', icon: P('M3 9c4-3 11-3 17-1l1 2-6 1c-3 1-5 1-6 2l-2 6H4l1-6zM13 9.500h.1') },
  'x-seam': { name: 'Seam cutter', cls: 'rifle', mag: 90, rpm: 600, auto: true, v0: 900, spread: .0005, kick: .001, reload: 2.8, range: 260, muzzle: [.55, .078, 0], fore: [.24, .015, 0], cast: 'cut', hold: true, power: 1, about: 'a thin ray that cuts plating', icon: P('M2 10c5-3 11-3 20-2M9 11c5-1 9-1 12 0M2 10l1 5 3-3 3-1 1 6h2l0-6M13 9.500h9') },
  'x-ember': { name: 'Ember projector', cls: 'heavy', mag: 110, rpm: 600, auto: true, v0: 900, spread: .001, kick: .001, reload: 4, range: 120, muzzle: [.50, .05, 0], fore: [.12, .115, 0], cast: 'heat', hold: true, power: 1.6, slow: .75, about: 'sets alight what it is held on', icon: P('M2 13c1-5 7-5 10-3l9-4c1 4 1 7 0 10l-9-3c-3 2-9 3-10 0zM6 9c0-3 5-3 6 0M8 15l-1 4') },
  'x-hush': { name: 'Hush horn', cls: 'shotgun', mag: 6, rpm: 55, v0: 340, spread: .004, kick: .05, reload: 3.2, range: 40, muzzle: [.46, .07, 0], fore: [.20, .035, 0], cast: 'sonic', power: 2.5, beat: .45, about: 'one wall of sound', icon: P('M5 12c3-1 9-1 14-6v13c-5-5-11-5-14-6zM5 12c-3 0-3-5 0-5 2 0 2 3 0 3M8 13l-1 5M21.500 9v7') },
  'x-still': { name: 'Stiller', cls: 'pistol', mag: 4, rpm: 40, v0: 120, spread: .003, kick: .02, reload: 2.6, range: 60, muzzle: [.20, .066, 0], fore: [-.01, -.02, -.035], cast: 'stasis', power: 1.5, about: 'hangs people and shots in amber', icon: P('M3 10h9l8-4M12 10h9M12 10l8 4M4 10l2 9h3l-1-9') },
  'x-seed': { name: 'Hollow seed', cls: 'throw', v0: 16, mass: .5, reload: .9, rpm: 45, range: 30, shell: 'hand', fuse: 2.6, muzzle: [.05, .05, 0], mag: 1, stock: 4, cast: 'well', power: 1.8, about: 'thrown: a heavy place for a moment', icon: P('M12 3c-6 5-6 13 0 18 6-5 6-13 0-18zM12 3v18M12 3c-2.500 5-2.500 13 0 18 2.500-5 2.500-13 0-18') },
};
const base = { mag: 1, rpm: 60, auto: false, pellets: 1, spread: .002, hip: 4, kick: .01, reload: 2.4, range: 300, len: .6, grip: [0, 0, 0], fore: null, muzzle: [.3, .06, 0], tracer: 0, mm: 0, mass: .001 };
export const HAND = Object.keys(NEW);
for (const id of HAND) if (!WEAPONS[id]) { WEAPONS[id] = { ...base, ...NEW[id], id, alien: true }; IDS.push(id); GUNS[0].kinds.push([id, NEW[id].name, NEW[id].about]); if (GUNS[0].icons) GUNS[0].icons[id] = NEW[id].icon; }
/** Puts itself between the weapon and its round. Returns { step(), clear() }. */
export function arm(S, view, G) {
  const guns = G.guns; if (!guns) return { step() {}, clear() {} }; const R = guns.rounds, H = guns.hands, V = guns.view, live = new Map(), round = R.add, burst = R.burst, flash = V.flashAt;
  R.add = function (w, from, dir, o = {}) {
    if (!w.alien || w.shell) return round.call(this, w, from, dir, o); const key = o.by || 'camera', to = add(from, dir, w.range), L = live.get(key), s = o.by && H.get(o.by); if (L && w.hold && !L.c.over) { L.t = S.t; L.from = [...from]; L.c.aim(aim(from, dir, w, o)); return null; }
    const e = { t: S.t, w, from: [...from] }, who = { pos: from, by: o.by || null, faction: o.by?.faction || 'player', skip: o.by || undefined, bore: .09, from: () => { if (s && H.get(o.by) === s) { const m = [0, 0, 0]; H.muzzle(s, m); return m; } return e.from; } }; void to; e.c = S.cast(w.cast, who, aim(from, dir, w, o), w.power, { quick: w.hold ? .5 : 0, wild: 0 }); if (!e.c) return null; if (w.hold) live.set(key, e); else if (w.beat) S.after(w.beat, () => e.c.release()); else e.c.release(); return null;
  };
  const aim = (from, dir, w, o) => { const h = S.ray(from, dir, w.range * 3, o.by || undefined); return h || { point: add(from, dir, w.range * 3), normal: dir.map(x => -x), dist: w.range * 3, kind: 'air', ref: null }; };
  R.burst = function (r) { if (!r.w.alien) return burst.call(this, r); const p = [r.p[0], r.p[1] + .4, r.p[2]], c = S.cast(r.w.cast, { pos: p, by: r.by, faction: r.by?.faction || 'player', bore: .1, from: () => p }, { point: [p[0], p[1] - .35, p[2]], normal: [0, 1, 0], dist: .35, kind: 'ground', ref: null }, r.w.power, { quick: 0 }); c?.release(); };
  V.flashAt = function (p, d, s, who) { if (who && H.get(who)?.w.alien) return; flash.call(this, p, d, s, who); };
  // the models: same lists as the other guns, own surface
  const load = () => { if (!V.ready || load.done) return; load.done = true; for (const id of HAND) { const L = view.inst.get('arm_' + id.slice(2)); if (L) V.sets[id] = L.length > 2 ? L.slice(0, 3) : [L[0], L[1] || L[0], L[1] || L[0]]; } };
  return { live, step() { load(); for (const [k, e] of live) if (S.t - e.t > .2 || e.c.over || k.gone || k !== 'camera' && k.alive === false) { e.c.release(); live.delete(k); } }, clear() { live.clear(); }, off() { R.add = round; R.burst = burst; V.flashAt = flash; } };
}
