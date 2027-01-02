// Hand weapons: numbers and ballistics. Own designs with invented names. No three import: node tests load it.
// v0 m/s, mass kg, d calibre in m, cd drag factor of the round, spread radians (1 sigma), kick = muzzle rise a shot in radians, J = recoil momentum N s, mm = steel it goes through at the muzzle
const W = (o) => ({ mag: 1, rpm: 60, auto: false, pellets: 1, spread: .002, hip: 4, kick: .01, reload: 2.4, range: 300, len: .6, grip: [0, 0, 0], fore: null, muzzle: [.3, .06, 0], tracer: 0, mm: 0, ...o });
import { ICONS } from './icons.js';
export const WEAPONS = {
  pistol: W({ name: 'Marlin 9', cls: 'pistol', mag: 15, rpm: 380, v0: 360, mass: .008, d: .009, cd: .42, spread: .006, kick: .028, reload: 1.5, range: 60, muzzle: [.17, .075, 0], fore: [-.01, -.02, -.035], mm: 2.5 }),
  smg: W({ name: 'Wasp', cls: 'rifle', mag: 32, rpm: 850, auto: true, v0: 400, mass: .008, d: .009, cd: .42, spread: .006, kick: .010, reload: 2, range: 110, muzzle: [.36, .07, 0], fore: [.24, .01, 0], tracer: 6, mm: 3 }),
  carbine: W({ name: 'Tern carbine', cls: 'rifle', mag: 30, rpm: 780, auto: true, v0: 880, mass: .004, d: .0056, cd: .34, spread: .0018, kick: .009, reload: 2.2, range: 350, muzzle: [.58, .075, 0], fore: [.31, .035, 0], tracer: 4, mm: 9 }),
  rifle: W({ name: 'Boatswain 7', cls: 'rifle', mag: 30, rpm: 600, auto: true, v0: 715, mass: .008, d: .0076, cd: .36, spread: .003, kick: .015, reload: 2.5, range: 300, muzzle: [.60, .07, 0], fore: [.30, .03, 0], tracer: 4, mm: 8 }),
  shotgun: W({ name: 'Breaker', cls: 'shotgun', mag: 7, rpm: 75, pellets: 9, v0: 400, mass: .0035, d: .0084, cd: .9, spread: .02, kick: .06, reload: 3.4, range: 45, muzzle: [.66, .07, 0], fore: [.36, .03, 0], mm: 1.5 }),
  sniper: W({ name: 'Longwatch', cls: 'rifle', mag: 5, rpm: 42, v0: 860, mass: .0162, d: .0086, cd: .27, spread: .0003, hip: 30, kick: .05, reload: 3, range: 1400, muzzle: [.86, .075, 0], fore: [.33, .025, 0], tracer: 1, mm: 18, zoom: 6 }),
  lmg: W({ name: 'Anvil', cls: 'heavy', mag: 100, rpm: 720, auto: true, v0: 850, mass: .0095, d: .0076, cd: .38, spread: .0035, kick: .008, reload: 5, range: 500, muzzle: [.74, .065, 0], fore: [.30, .02, 0], stance: 'rifle', tracer: 3, mm: 12 }),
  minigun: W({ name: 'Cyclone', cls: 'heavy', mag: 600, rpm: 3000, auto: true, spin: .6, v0: 850, mass: .0095, d: .0076, cd: .38, spread: .008, kick: .002, reload: 6, range: 500, muzzle: [.78, -.04, 0], fore: [.14, .13, 0], tracer: 5, mm: 12, slow: .5 }),
  rpg: W({ name: 'Harbinger', cls: 'launcher', mag: 1, rpm: 30, v0: 115, vmax: 290, mass: 2.3, spread: .004, kick: .05, reload: 3.6, range: 450, muzzle: [.52, .08, 0], fore: [.18, .0, 0], shell: 'rocket', frags: 260, blast: [3.2, 1.2], jet: 4.5e6 }),
  launcher: W({ name: 'Thumper', cls: 'launcher', mag: 6, rpm: 110, v0: 78, mass: .23, spread: .008, kick: .05, reload: 4.2, range: 320, muzzle: [.48, .07, 0], fore: [.28, .02, 0], shell: 'nade', frags: 380, blast: [1.9, .8] }),
  harpoon: W({ name: 'Gannet harpoon', cls: 'launcher', mag: 1, rpm: 30, v0: 75, mass: 1.6, d: .02, cd: .25, spread: .003, kick: .03, reload: 3, range: 90, muzzle: [.80, .06, 0], fore: [.34, .02, 0], shell: 'harpoon', mm: 6 }),
  flare: W({ name: 'Flare gun', cls: 'pistol', mag: 1, rpm: 40, v0: 95, mass: .05, spread: .008, kick: .03, reload: 1.8, range: 125, muzzle: [.18, .07, 0], shell: 'flare' }),
  flintlock: W({ name: 'Sea-lock pistol', cls: 'pistol', mag: 1, rpm: 30, v0: 250, mass: .014, d: .015, cd: .8, spread: .016, kick: .08, reload: 6, range: 30, muzzle: [.29, .07, 0], smoke: 1, mm: 1 }),
  cutlass: W({ name: 'Cutlass', cls: 'blade', reach: 1.35, rpm: 80, kick: 0, muzzle: [.72, .04, 0], energy: 130, impulse: 34, range: 1.4 }),
  grenade: W({ name: 'Grenade', cls: 'throw', v0: 17, mass: .4, reload: .9, rpm: 50, range: 29, shell: 'hand', fuse: 3.6, frags: 640, blast: [2.1, .9], muzzle: [.05, .05, 0], mag: 1, stock: 6 }),
  molotov: W({ name: 'Fire bottle', cls: 'throw', v0: 15, mass: .7, reload: .9, rpm: 50, range: 21, shell: 'fire', muzzle: [.05, .1, 0], mag: 1, stock: 5 }),
  sticky: W({ name: 'Limpet charge', cls: 'throw', v0: 13, mass: 1.1, reload: .9, rpm: 50, range: 16, shell: 'sticky', fuse: 5, frags: 420, blast: [4, 1.4], muzzle: [.05, .05, 0], mag: 1, stock: 5 }),
};
export const IDS = Object.keys(WEAPONS);
for (const k of IDS) WEAPONS[k].icon = ICONS[k];
/** Nozzle of a fire hose: only the way it is held, both hands on it. Not in IDS, so in no list of weapons; the jet itself is made in deckwork.js. */
WEAPONS.hose = W({ name: 'Fire hose', cls: 'hose', mag: 0, v0: 23, range: 50, muzzle: [.36, .07, 0], fore: [.17, .03, 0], tool: true });
/** What stops a round. k = times the steel thickness needed, bounce = greatest glancing angle (degrees from the surface) at which it skips off, wall = usual thickness in mm */
export const STUFF = { steel: { k: 1, bounce: 22, wall: 10 }, thin: { k: 1, bounce: 16, wall: 5 }, wood: { k: .045, bounce: 6, wall: 90 }, glass: { k: .025, bounce: 3, wall: 8 }, stone: { k: .11, bounce: 14, wall: 400 }, sand: { k: .02, bounce: 6, wall: 9e3 }, flesh: { k: .016, bounce: 0, wall: 230 }, car: { k: 1, bounce: 14, wall: 1.6 }, other: { k: .3, bounce: 10, wall: 30 }, water: { k: .001, bounce: 7, wall: 9e4 } };
export const RHO = 1.225, G9 = 9.81;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
/** Drag per metre: speed falls by exp(-k s). */
export const drag = w => w.d ? .5 * RHO * (w.cd || .5) * Math.PI * w.d * w.d / 4 / w.mass : 0;
/** Which stuff a hit of G.solids is made of. */
export function stuffOf(h) {
  if (h.kind === 'vessel') { const bp = h.ref.bp, m = h.mat; return bp.hullMaterial === 'wood' ? 'wood' : m === 4 || m === 6 ? 'thin' : m === 8 ? 'stone' : bp.nx * bp.cell < 25 ? 'car' : 'steel'; } /* a small boat is built of plate as thin as a car's */
  if (h.kind === 'person' || h.kind === 'monster') return 'flesh'; if (h.kind === 'vehicle') return h.mat === 'glass' ? 'glass' : 'car'; if (h.kind === 'ground') return 'sand';
  if (h.material) return { brick: 'stone', concrete: 'stone', slab: 'stone', panel: 'wood', plaster: 'wood', wood: 'wood', sheet: 'thin', glass: 'glass' }[h.material] || 'stone'; /* a house says what its wall is made of */
  const m = String(h.mat || ''); if (/glass|window/.test(m)) return 'glass'; if (/wood|crate|pole|piano/.test(m)) return 'wood'; if (/conc|stone|brick|boulder|stucco|plaster/.test(m) || h.kind === 'building') return 'stone'; return /steel|metal|car|barrel|contain/.test(m) ? 'thin' : 'other';
}
/** Round of weapon w with speed v meets stuff s, c = cosine between flight and surface normal. -> { act: 'stop'|'through'|'bounce', left: share of the speed kept } */
export function meet(w, v, s, c, mm = w.mm, wall = 0) {
  const S = STUFF[s] || STUFF.other, up = Math.asin(clamp(c, 0, 1)) * 57.3; if (up < S.bounce && mm > 0) return { act: 'bounce', left: .55 + .3 * (1 - up / S.bounce) };
  const can = mm * (v / w.v0) ** 1.4 / S.k, need = (wall || S.wall) / Math.max(.2, c); return can > need ? { act: 'through', left: Math.sqrt(clamp(1 - need / can, .04, .96)) } : { act: 'stop', left: 0 };
}
/** Where to aim so that a round meets a moving target: returns seconds of flight, writes the aim direction. Works with drag k and gravity g; from/vel = muzzle and its own speed. */
export function lead(from, vel, at, tv, v0, k, g, out, high = false) {
  const x = at[0] - from[0], y = at[1] - from[1], z = at[2] - from[2]; let t = Math.hypot(x, y, z) / v0, dx = x, dy = y, dz = z;
  for (let i = 0; i < 12; i++) { dx = x + (tv[0] - vel[0]) * t; dy = y + (tv[1] - vel[1]) * t; dz = z + (tv[2] - vel[2]) * t; const h = Math.hypot(dx, dz); if (!high) { const L = Math.hypot(dx, dy + .5 * g * t * t, dz), n = k > 1e-7 ? Math.expm1(Math.min(8, k * L)) / k / v0 : L / v0; if (!isFinite(n)) return -1; if (Math.abs(n - t) < 1e-3) { t = n; break; } t += (n - t) * .8; } else { const q = v0 ** 4 - g * (g * h * h + 2 * dy * v0 * v0); if (q < 0) return -1; const a = Math.atan2(v0 * v0 + Math.sqrt(q), g * h); t = h / (v0 * Math.cos(a)); } }
  dx = x + (tv[0] - vel[0]) * t; dy = y + (tv[1] - vel[1]) * t + .5 * g * t * t; dz = z + (tv[2] - vel[2]) * t; const l = Math.hypot(dx, dy, dz); if (!high && k < 1e-7 && l > v0 * t * 1.02) return -1; out[0] = dx / l; out[1] = dy / l; out[2] = dz / l; return t;
}
/** Fired with one hand: from the driver's seat, or while swimming. */
export const oneHand = w => w.cls === 'pistol';
/** Forces on a round for one step without the drag of k: gravity, a rocket's motor, the slow fall of a flare. The same code flies it and works out the aim. */
export function force(w, v, age, dt) {
  if (w.shell === 'rocket') { const s = Math.hypot(v[0], v[1], v[2]); if (s < w.vmax && age > .08 && age < 1.4) { const f = 1 + 190 * dt / s; v[0] *= f; v[1] *= f; v[2] *= f; } v[1] -= (age < 1.4 ? 1.6 : G9) * dt; }
  else if (w.shell === 'flare') { const f = 1 - .7 * dt; v[0] *= f; v[2] *= f; v[1] = v[1] * f - (v[1] > -3.2 ? 7 * dt : 0); } /* its little parachute holds the fall, it does not stop a shot aimed down */ else v[1] -= G9 * dt;
}
const sv = [0, 0, 0];
/** Height above the muzzle at which a round fired at elevation e passes the distance R; o.t = when. -1e9 = it never gets there. */
function passes(w, k, v0, e, R, ux, uy, uz, max, o) { const dt = 1 / 60; sv[0] = Math.cos(e) * v0 + ux; sv[1] = Math.sin(e) * v0 + uy; sv[2] = 0; let x = 0, y = 0; void uz; for (let t = 0; t < max; t += dt) { force(w, sv, t + dt, dt); const s = Math.hypot(sv[0], sv[1]), l = k > 1e-7 ? Math.log1p(k * s * dt) / k : s * dt, dx = sv[0] / s * l, dy = sv[1] / s * l; if (x + dx >= R) { const q = (R - x) / dx; o.t = t + q * dt; return y + dy * q; } if (!(dx > 1e-4) || y < -900) return -1e9; x += dx; y += dy; const f = 1 / (1 + k * s * dt); sv[0] *= f; sv[1] *= f; } return -1e9; }
const so = { t: 0 };
/** Aim for any weapon: direction from `from` that brings the round to `at` (moving with tv, fired from something moving with vel), flat arc. Seconds of flight, or -1 = out of its reach. */
export function solve(w, from, vel, at, tv, out) {
  const k = drag(w), v0 = w.v0, max = w.shell ? w.fuse || (w.shell === 'flare' ? 9 : 14) : 5; let t = Math.hypot(at[0] - from[0], at[1] - from[1], at[2] - from[2]) / v0; const moves = Math.hypot(tv[0] - vel[0], tv[1] - vel[1], tv[2] - vel[2]) > .05;
  for (let n = 0; n < (moves ? 3 : 1); n++) { const x = at[0] - from[0] + (tv[0] - vel[0]) * t, y = at[1] - from[1] + (tv[1] - vel[1]) * t, z = at[2] - from[2] + (tv[2] - vel[2]) * t, R = Math.hypot(x, z); if (R < .3) { const l = Math.hypot(x, y, z) || 1; out[0] = x / l; out[1] = y / l; out[2] = z / l; return l / v0; }
    let e = Math.atan2(y, R), ok = false; for (let i = 0; i < 14; i++) { const h = passes(w, k, v0, e, R, 0, 0, 0, max, so); if (h < -1e8) { e += .12; if (e > .8) break; continue; } const d = y - h; if (Math.abs(d) < Math.max(.02, R * 4e-5)) { ok = true; break; } e += Math.atan2(d, R) * (e > .5 ? .7 : 1); if (e > 1.25) break; } if (!ok) { /* steep or slow: search the low arc from below, where a higher barrel always lands higher */ let lo = -1.55, hi = lo; for (let i = 0; i < 40; i++) { hi = lo + .06; if (passes(w, k, v0, hi, R, 0, 0, 0, max, so) >= y) { ok = true; break; } lo = hi; } if (!ok) return -1; for (let i = 0; i < 22; i++) { e = (lo + hi) / 2; if (passes(w, k, v0, e, R, 0, 0, 0, max, so) >= y) hi = e; else lo = e; } e = hi; const h = passes(w, k, v0, e, R, 0, 0, 0, max, so); if (Math.abs(h - y) > Math.max(.05, R * .004)) return -1; } t = so.t; const c = Math.cos(e); out[0] = x / R * c; out[1] = Math.sin(e); out[2] = z / R * c; }
  return t;
}
/** One step of a round: [vx, vy, vz] in place. */
export function fly(v, k, g, dt) { const s = Math.hypot(v[0], v[1], v[2]), f = 1 / (1 + k * s * dt); v[0] *= f; v[1] = v[1] * f - g * dt; v[2] *= f; }
export function cone(d, s, rnd = Math.random) { const a = rnd() * 6.2832, r = s * Math.sqrt(-2 * Math.log(1 - rnd() * .999)), x = Math.abs(d[1]) < .9 ? [d[2], 0, -d[0]] : [1, 0, 0], l = Math.hypot(...x), u = x.map(q => q / l), w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], c = Math.cos(a) * r, q = Math.sin(a) * r, o = [0, 1, 2].map(i => d[i] + u[i] * c + w[i] * q), m = Math.hypot(...o); return o.map(e => e / m); }
