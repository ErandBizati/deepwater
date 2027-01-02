// Who somebody is, for the crowd and for full persons alike: one seed, and from it everything that avatar/look.js makes of it. Everything invented, adults only.
import { OUTFIT } from './avatar/look.js';
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, SHARE = { passenger: .5, civil: .5, beach: .5, medic: .5, corsair: .3, raider: .3, pirate: .3 };
/** What the crowd has to know of the clothes: a vest floats. */
export const BIT = { vest: 1 }; export const JACKET = { name: 'lifeJacket', off: ['backpack', 'straps', 'hiVest', 'armourVest', 'shades'], colours: [[.95, .28, .02], [.62, .63, .62]] };
/** The look of one person. The same numbers always give the same person. kind: passenger | skipper | any outfit of avatar/look.js */
export function lookOf(kind, { female, fat, scale, seed }) {
  const k = kind === 'passenger' ? 'civil' : kind === 'skipper' && !OUTFIT.skipper ? 'officer' : kind, u = seed * 53.7 % 1;
  return { kind: k, seed: Math.floor(seed * 1e6), female: !!female, age: k === 'wizard' ? 70 : 20 + Math.floor(Math.pow(u, 1.4) * 48), build: clamp(fat * 45, -1, 1), girth: clamp(fat, -.008, .024), height: 1.78 * scale };
}
/** Makes up one person: { female, bits, fat, scale, seed, look }. c: 16 bytes of state (11 blood, 15 burns). rnd() 0..1 */
export function dress(kind, rnd, c, o) {
  c.fill(0); o.female = rnd() < (SHARE[kind] ?? .2); o.fat = clamp((rnd() + rnd() + rnd() - 1.35) * .017 + (rnd() < .16 ? .004 : 0), -.007, .024); o.scale = (o.female ? .945 : 1.01) + (rnd() + rnd() - 1) * .055; o.seed = rnd(); o.bits = 0; o.look = lookOf(kind, o); return o;
}
export function rng(seed) { let s = seed | 0; return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
