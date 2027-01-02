import { VESSELS } from '../ship/catalog.js';
import { kindIcon } from './icons.js';
import { UiPrefs } from './prefs.js';
import { Live } from './live.js';
import { Sounds } from './sounds.js';
import { sideView, Remains } from './shape.js';
import { HULLS } from './hulls.js';
export { VESSELS };
// Interface. Emits callbacks only; never touches simulation or renderer. See the typedefs in the report / below.
// new Hud(root, callbacks, { extraTools, vessels }); extraTools: toolbar entries of the plug-in systems (DESIGN2.md); hud.setState(partial) merges and only touches DOM whose values changed.
const svg = d => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  look: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  grab: '<path d="M8 11.5V6a1.5 1.5 0 0 1 3 0v4.500M11 10V4.500a1.500 1.500 0 0 1 3 0V10M14 10.500V6a1.500 1.500 0 0 1 3 0v8c0 4-2.300 6.500-6 6.500-2.800 0-4.200-1.300-5.400-3.600L3.800 13.300c-.7-1.500 1.300-2.500 2.200-1.200L8 14.500"/>',
  bomb: '<circle cx="10.500" cy="14" r="6.500"/><path d="m15 9.300 2-2M16 6.300l2 2M17.600 6.900c.8-1.800 1.900-2.400 3.400-2.200M7 13.500A3.600 3.600 0 0 1 10 10.600"/>',
  missile: '<path d="M20.500 3.500c-5 0-8.500 2-11 6l-3.500.5-2.500 3 4 1 2.500 2.500 1 4 3-2.500.500-3.500c4-2.500 6-6 6-11Z"/><circle cx="14.700" cy="9.300" r="1.500"/><path d="M6.500 17.500 3.500 20.500"/>',
  torpedo: '<path d="M6 9.500h11c2.500 0 4.500 1.200 4.500 2.500s-2 2.500-4.500 2.500H6zM6 9.500 3 7v10l3-2.500M10 9.500v5M2.500 20c1.500-1 3-1 4.500 0s3 1 4.500 0 3-1 4.500 0 3 1 4.500 0"/>',
  cutter: '<path d="M3.500 20.500 12 12M14.500 4v3M20 9.500h-3M18.700 5.300l-2.200 2.200M10 6l1.500 1.800M18 14l-1.800-1.500"/><circle cx="13.500" cy="10.500" r="1.400"/><path d="m3.500 16.500 4 4"/>',
  push: '<path d="M3 12h12M11 7.500l4.500 4.500L11 16.500M20 5v14"/>',
  prop: '<path d="m12 3 8 4.300v9.400L12 21l-8-4.300V7.300zM4 7.300l8 4.400 8-4.400M12 11.700V21"/>',
  repair: '<path d="M20.200 6.800a5 5 0 0 1-6.700 6L7 19.300A1.700 1.700 0 0 1 4.700 17l6.500-6.500a5 5 0 0 1 6-6.700L14.300 6.700l.6 2.400 2.400.6z"/>',
  ship: '<path d="M3 14h18l-2.500 5.500h-13zM6 14v-3.500h9V14M8 10.500V6h2.500v4.500M15 12h3v2"/>',
  pause: '<path d="M8.500 5.500v13M15.500 5.500v13"/>', play: '<path d="M7.500 5v14l11-7z"/>', slow: '<circle cx="12" cy="13" r="7.500"/><path d="M12 9v4l2.500 2M9.500 2.500h5"/>', reset: '<path d="M4.500 12a7.500 7.500 0 1 0 2.300-5.400L4.500 9M4.500 4.500V9H9"/>',
  weather: '<circle cx="8.500" cy="8.500" r="3"/><path d="M8.500 2.500v1M2.500 8.500h1M4.300 4.300l.7.700M12.700 4.300l-.7.700M9 19h8.500a3.500 3.500 0 0 0 .4-7 5 5 0 0 0-9.500 1A3 3 0 0 0 9 19Z"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>', sound: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/>', mute: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5"/>',
  hard: '<path d="M12 2.800 21 18.500H3zM12 9v4.500M12 16v.1" transform="translate(0 .8)"/>', chev: '<path d="m7 14 5-5 5 5"/>',
  weapons: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.200"/><path d="M12 2.500V8M12 16v5.500M2.500 12H8M16 12h5.500"/>',
  elements: '<path d="M12 21c-3.900 0-6.500-2.600-6.500-6.200 0-3.300 2.200-4.800 3.300-7.300.5 1.300 1 2.200 1.700 2.900C11 7.500 11.500 5 11 2.500c4 1.900 7.500 6.600 7.500 12C18.500 18.400 15.900 21 12 21ZM12 21c-1.700 0-2.800-1.200-2.800-2.800 0-1.800 1.600-2.700 2.400-4.400 1.700 1.100 3.200 2.600 3.200 4.500 0 1.600-1.100 2.700-2.800 2.700Z"/>',
  disasters: '<path d="M4 4.500h16M6 8h11.500M8 11.500h9M10.500 15h5M11 18.500h2.500M12 21.500h.5"/>',
  magic: '<path d="M4 20 14.500 9.500M13 8l3 3M17.500 2.500l.9 2.600 2.600.9-2.600.9-.9 2.600-.9-2.600-2.600-.9 2.600-.9zM7 4l.6 1.700 1.700.6-1.700.6L7 8.600l-.6-1.700-1.700-.6 1.700-.6zM19 14l.6 1.700 1.700.6-1.700.6-.6 1.700-.6-1.700-1.700-.6 1.700-.6z"/>',
  people: '<circle cx="9" cy="7.500" r="3"/><path d="M3.500 20v-2.500a4.500 4.500 0 0 1 4.500-4.500h2a4.500 4.500 0 0 1 4.500 4.500V20M15 4.800a3 3 0 0 1 0 5.400M17 13.300a4.500 4.500 0 0 1 3.500 4.200V20"/>',
  vehicles: '<path d="M3 16.500v-4l2.500-1L8 7.500h7l3.500 4 2.500 1v4h-2M7.500 16.500h8.500M5.500 11.500h13"/><circle cx="6" cy="16.500" r="1.900"/><circle cx="17.500" cy="16.500" r="1.900"/>',
  combat: '<path d="m4 4 11.500 11.500M20 4 8.500 15.500M4 4v3l9.500 9.500M20 4v3l-9.500 9.500M13 17.500l4.500-4.500M6.500 13l4.500 4.500M16 16l4 4M8 16l-4 4"/>',
  terrain: '<path d="M2.500 19 9 7l4 7 2.500-4 6 9zM7 10.800l2 1.700 1.800-1.600"/>',
  objects: '<path d="m12 3 8 4.300v9.400L12 21l-8-4.300V7.300zM4 7.300l8 4.400 8-4.400M12 11.700V21"/>',
  handle: '<path d="M20.200 6.800a5 5 0 0 1-6.700 6L7 19.300A1.700 1.700 0 0 1 4.700 17l6.500-6.500a5 5 0 0 1 6-6.700L14.300 6.700l.6 2.400 2.400.6z"/>',
  aliens: '<path d="M7 11.500a5 5 0 0 1 10 0M2.500 13.500c0-1.200 4-2.300 9.500-2.300s9.500 1.100 9.500 2.300-4 2.500-9.500 2.500-9.500-1.300-9.500-2.500ZM8.500 18.500 7 21.500M12 18.500v3M15.500 18.500l1.500 3"/>',
  oddities: '<path d="M9 3h6M10 3v3.500C7 7.500 5.500 10 5.500 13c0 4.500 2.700 8 6.500 8s6.500-3.500 6.500-8c0-3-1.500-5.500-4.500-6.500V3M12 11c1.900 0 3.500 2 3.500 3s-1.600 3-3.500 3-3.500-2-3.500-3 1.600-3 3.500-3Z"/><circle cx="12" cy="14" r=".9"/>',
  left: '<path d="M8 4 4 8l4 4M4.500 8H13a6 6 0 0 1 0 12H9"/>', right: '<path d="m16 4 4 4-4 4M19.500 8H11a6 6 0 0 0 0 12h4"/>', move: '<path d="M12 3v18M3 12h18M9.500 5.500 12 3l2.500 2.500M9.500 18.500 12 21l2.500-2.500M5.500 9.500 3 12l2.500 2.500M18.500 9.500 21 12l-2.500 2.500"/>',
  help: '<path d="M9 9.200a3 3 0 1 1 4.300 2.700c-.9.500-1.300 1-1.300 2.100M12 17.500v.1"/><circle cx="12" cy="12" r="9"/>', hide: '<path d="M4 4l16 16M9.500 6A9 9 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-2.700 3.400M6 7.700A16 16 0 0 0 2.500 12S6 18.500 12 18.500a9 9 0 0 0 4-1M10 10a2.800 2.800 0 0 0 4 4"/>',
  flag: '<path d="M5.5 21V4M5.500 4.500c4-2 7 1.800 12.500 0v9c-5.500 1.800-8.500-2-12.500 0"/>',
  map: '<path d="M3 6.500 9 4l6 2.500L21 4v13.500L15 20l-6-2.500L3 20zM9 4v13.500M15 6.500V20"/>', person: '<circle cx="12" cy="5" r="2.500"/><path d="M8 14v-1.500A2.500 2.500 0 0 1 10.500 10h3a2.500 2.500 0 0 1 2.500 2.500V14M10.500 21v-6h3v6M3 9V4.500h4M21 9V4.500h-4M3 16v4.500h4M21 16v4.500h-4"/>', star: '<path d="m12 3.500 2.600 5.500 6 .8-4.400 4.100 1.100 5.900L12 16.900l-5.300 2.900 1.100-5.900L3.400 9.800l6-.8z"/>', find: '<circle cx="10.500" cy="10.500" r="6"/><path d="m15 15 5 5"/>', target: '<circle cx="12" cy="12" r="7.500"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  close: '<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>', wheel: '<circle cx="12" cy="12" r="5.500"/><circle cx="12" cy="12" r="1.300"/><path d="M12 3v7.700M12 13.300V21M3 12h7.700M13.300 12H21M5.600 5.600l5.500 5.500M12.900 12.900l5.500 5.500M18.400 5.600l-5.500 5.500M11.100 12.900l-5.500 5.500"/>', focus: '<path d="M4 8.500V4h4.500M15.500 4H20v4.500M20 15.500V20h-4.500M8.500 20H4v-4.500"/><circle cx="12" cy="12" r="2.500"/>', horn: '<path d="M4 10v4h3l9 4.500v-13L7 10zM19 9.500a4 4 0 0 1 0 5"/>', bin: '<path d="M5 7h14M9.500 7V4.500h5V7M7 7l.8 12.500h8.400L17 7"/>',
};
// Built-in tools. power: real-world range of the slider; callbacks receive the real value. `group` picks the dock button.
export const TOOLS = [
  { id: 'look', name: 'Look', icon: 'look' },
  { id: 'grab', name: 'Grab', icon: 'grab', power: { label: 'Strength', min: 1, max: 100, def: 40, unit: '%' }, hint: 'Hold and drag. The wheel pulls closer or pushes away.' },
  { id: 'bomb', name: 'Bomb', group: 'weapons', icon: 'bomb', power: { label: 'Blast radius', min: 2, max: 30, def: 9, unit: 'm' }, hint: 'Click where it should go off.' },
  { id: 'missile', name: 'Missile', group: 'weapons', icon: 'missile', power: { label: 'Blast radius', min: 2, max: 20, def: 7, unit: 'm' }, hint: 'Fires from the camera at the point you click.' },
  { id: 'torpedo', name: 'Torpedo', group: 'weapons', icon: 'torpedo', power: { label: 'Blast radius', min: 3, max: 25, def: 11, unit: 'm' }, hint: 'Runs under water to the point you click.' },
  { id: 'cutter', name: 'Cutter', group: 'handle', icon: 'cutter', power: { label: 'Cut width', min: .3, max: 4, def: 1, unit: 'm', step: .1 }, hint: 'Hold and draw a line. It cuts right through.' },
  { id: 'push', name: 'Ram-push', group: 'handle', icon: 'push', power: { label: 'Force', min: 1, max: 100, def: 35, unit: '%' }, hint: 'Hold on a ship or a person to shove them away from you.' },
  { id: 'repair', name: 'Repair', group: 'handle', icon: 'repair', hint: 'Click a ship to make it whole again.' },
  { id: 'prop', name: 'Loose items', group: 'objects', icon: 'prop', kinds: [['crate', 'Crate'], ['barrel', 'Barrel'], ['lifebuoy', 'Lifebuoy'], ['container', 'Container'], ['lifeboat', 'Lifeboat'], ['ball', 'Ball']], hint: 'Click to drop one from just above.' },
];
// Dock buttons after Look and Grab. A group without tools is not shown.
export const GROUPS = [['weapons', 'Weapons'], ['elements', 'Elements'], ['disasters', 'Disasters'], ['magic', 'Magic'], ['aliens', 'Aliens'], ['oddities', 'Oddities'], ['people', 'People'], ['vehicles', 'Vehicles'], ['combat', 'War'], ['objects', 'Objects'], ['terrain', 'Land'], ['handle', 'Utility']];
// The key of each dock button. The digits stay where they always were.
const DOCK = { look: '1', grab: '2', weapons: '3', elements: '4', disasters: '5', magic: '6', people: '7', vehicles: '8', combat: '9', objects: '0', terrain: 'L', handle: 'U', aliens: 'J', oddities: 'O' };
const FLEET = [['all', 'All ships'], ['voyage', 'Passenger'], ['navy', 'Warships'], ['work', 'Working ships'], ['small', 'Small craft'], ['raid', 'Raiders'], ['ice', 'Ice'], ['afloat', 'Afloat now']], CLASS = { liner: 'voyage', cruise: 'voyage', sailship: 'voyage', carrier: 'navy', destroyer: 'navy', battleship: 'navy', submarine: 'navy', speedboat: 'small', tug: 'small', skiff: 'raid', galleon: 'raid', sloop: 'raid', mothership: 'raid', iceberg: 'ice' };
// Tools that the player looks for elsewhere than where their module puts them.
const HOME = { people: 'people', wave: 'elements' };
/** Built-in tools plus the systems' own. Same id replaces; an `object` tool replaces the old loose items; broken entries are skipped. */
export function mergeTools(extra = []) {
  const out = TOOLS.slice(); for (const t of Array.isArray(extra) ? extra : []) {
    if (!t || typeof t.id !== 'string') { console.warn('toolbar entry skipped', t); continue; }
    const p = t.power, okP = p && Number.isFinite(p.min) && Number.isFinite(p.max) && p.max > p.min, kinds = Array.isArray(t.kinds) ? t.kinds.map(k => Array.isArray(k) ? k : [k]).filter(k => typeof k[0] === 'string') : [];
    const n = { ...t, name: String(t.name || t.id), group: HOME[t.id] || (GROUPS.some(g => g[0] === t.group) ? t.group : 'handle'), power: okP ? { label: 'Power', unit: '', ...p, def: Number.isFinite(p.def) ? Math.min(p.max, Math.max(p.min, p.def)) : p.min } : undefined, kinds: kinds.length ? kinds : undefined };
    const i = out.findIndex(x => x.id === n.id); if (i >= 0) out[i] = n; else out.push(n);
  }
  return out.some(t => t.id === 'object') ? out.filter(t => t.id !== 'prop') : out;
}
// Slider position 0..1 <-> value, linear or logarithmic, snapped to the step (log: two significant digits).
export const powerAt = (p, x) => { x = Math.min(1, Math.max(0, x)); if (x === 0) return p.min; if (x === 1) return p.max; if (p.log && p.min > 0) { const v = p.min * Math.pow(p.max / p.min, x), q = Math.pow(10, Math.floor(Math.log10(v)) - 1); return Math.min(p.max, Math.max(p.min, +(Math.round(v / q) * q).toPrecision(2))); } const st = p.step || (p.max - p.min >= 20 ? 1 : p.max - p.min >= 5 ? .1 : .01); return Math.min(p.max, Math.max(p.min, +(p.min + Math.round((p.max - p.min) * x / st) * st).toFixed(4))); };
export const powerPos = (p, v) => p.log && p.min > 0 ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min);
const num = v => v >= 100 ? Math.round(v).toLocaleString('en-US') : String(+v.toFixed(v >= 10 ? 1 : 2));
export const powerText = (p, v, kind) => p.show ? p.show(v, kind) : p.unit === 'kt' && v >= 1e6 ? num(v / 1e6) + ' Gt' : p.unit === 'kt' && v >= 1000 ? num(v / 1000) + ' Mt' : p.unit === '%' ? Math.round(v) + '%' : num(v) + (!p.unit ? '' : /^[x×]$/.test(p.unit) ? '×' : ' ' + p.unit);
export const PRESETS = [
  { id: 'keys', name: 'Keys Afternoon', values: { timeOfDay: 16.7, wind: 6, cloudCover: .45, storm: 0 }, sky: 'linear-gradient(#5b8fc4,#c6dbe4 58%,#3fb6b4 60%,#1f8c93)' },
  { id: 'golden', name: 'Golden Hour', values: { timeOfDay: 17.75, wind: 5, cloudCover: .5, storm: 0 }, sky: 'linear-gradient(#6f7ea6,#f0b483 48%,#ffd9a0 58%,#b77a5c 60%,#3f5560)' },
  { id: 'night', name: 'North Atlantic Night', values: { timeOfDay: 23.6, wind: 3, cloudCover: .1, storm: 0 }, sky: 'linear-gradient(#070d1c,#17243d 58%,#0c1826 60%,#060d16)' },
  { id: 'storm', name: 'Storm', values: { timeOfDay: 14, wind: 23, cloudCover: 1, storm: 1 }, sky: 'linear-gradient(#3b4249,#79838a 58%,#3d5254 60%,#222f33)' },
];
const CAMS = [['free', 'Free'], ['orbit', 'Orbit'], ['chase', 'Chase']];
export const HELP = {
  ship: ['Ship and camera', [['W A S D', 'Steer the ship, or move the free camera'], ['Q  E', 'Camera down, up. Submarine: dive, surface'], ['Mouse drag', 'Look around'], ['Wheel', 'Zoom, or camera speed'], ['C', 'Next camera'], ['V', 'Ships: choose one, then place her'], ['G', 'Become the person you point at, or the nearest'], ['1 to 0', 'Tool groups, again for the next tool'], ['L  U  J  O', 'Land, Utility, Aliens, Oddities'], ['/', 'Search every tool'], [',  .', 'Previous, next item'], ['[  ]', 'Less, more power'], ['F or M', 'Tool list'], ['Tab, arrows', 'Move through an open menu'], ['Esc', 'One step back, at last to Look']]],
  place: ['Placing a ship', [['Click', 'Put her down'], ['Wheel, Q E', 'Turn her'], ['Shift', 'Fine steps'], ['Ctrl', 'Place several'], ['Mouse drag', 'Look around'], ['N', 'Choose the spot on the map'], ['Right click', 'Cancel'], ['Esc', 'Back to the list of ships']]],
  foot: ['On foot', [['W A S D', 'Move'], ['Shift', 'Sprint'], ['Space', 'Jump, climb, vault'], ['C', 'Crouch'], ['Q', 'Take cover'], ['Mouse', 'Look; left use, right aim'], ['Tab', 'Hold for the weapon wheel'], ['H', 'Put away or take out'], ['R', 'Reload'], ['E', 'Interact, take the helm'], ['F', 'Get in a vehicle'], ['V', 'First or third person'], ['M', 'All tools'], ['Esc', 'Let go of the person']]],
  car: ['Car and motorbike', [['W S', 'Drive, brake and reverse'], ['A D', 'Steer'], ['Space', 'Handbrake'], ['C', 'Look back'], ['V', 'Next view'], ['H', 'Horn'], ['L', 'Lights'], ['X', 'Siren'], ['F', 'Get out']]],
  heli: ['Helicopter', [['W S', 'Up, down'], ['A D', 'Turn'], ['Num 8 5 4 6', 'Tilt forward, back, left, right'], ['E', 'Hold the hover'], ['Mouse left', 'Guns'], ['Q or right', 'Rockets'], ['F', 'Get out']]],
  jet: ['Aeroplane', [['W S', 'More, less power'], ['A D', 'Rudder'], ['Num 8 5', 'Nose down, up'], ['Num 4 6', 'Roll left, right'], ['Shift', 'Afterburner'], ['G', 'Landing gear'], ['B', 'Tail hook'], ['Mouse left', 'Guns'], ['Q or right', 'Rockets'], ['F', 'Get out, or bail out']]],
  all: ['Always', [['N', 'Map: look around and travel'], ['M', 'Tools, open or fold away'], ['Shift H', 'Hide the whole interface'], ['P', 'Pause'], ['T', 'Slow motion'], ['-  =', 'Time slower, faster'], ['K', 'Sound on or off'], ['Shift Backspace', 'Hard reset, when something is stuck'], ['F1', 'This page']]],
};
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const clock = h => { const m = Math.round(h * 60) % 1440; return String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const pct = v => Math.round(v * 100) + '%', esc = t => String(t ?? '').replace(/[<&]/g, c => c === '<' ? '&lt;' : '&amp;'), icon = i => typeof i === 'string' ? I[i] || (i.trim()[0] === '<' ? i : /^\s*[Mm][\d\s.-]/.test(i) ? `<path d="${i}"/>` : I.objects) : I.objects;
const TIME = { min: .05, max: 4, log: true }, SPEEDS = [.05, .1, .2, .5, 1, 1.5, 2, 3, 4];
const WAVES = { height: 1, length: 1, dir: null, chop: 1 }, deg = r => Math.round(((r * 57.29578 + 90) % 360 + 360) % 360) % 360; // world radians (x = cos, z = sin) -> compass, as in the drive panel

export class Hud {
  constructor(root = document.body, callbacks = {}, { keys = true, css = true, extraTools = [], vessels = VESSELS, features = {} } = {}) {
    this.tools = mergeTools(extraTools); this.vessels = (vessels || []).filter(v => Array.isArray(v) && v[0]); this.lastIn = {}; this._stripKey = '';
    this.cb = callbacks; this.keys = keys; this.visible = true; this.open = null; this._t = {}; this._diaKey = ''; this._diaAt = 0;
    this.prefs = new UiPrefs(); this.sounds = new Sounds(this.prefs); this.mode = 'ship'; this.play = false; this.mpLock = null; this.s = { fps: 0, tool: 'look', powers: {}, kinds: Object.fromEntries(this.tools.filter(t => t.kinds).map(t => [t.id, t.kinds[0][0]])), propKind: 'crate', waves: { ...WAVES }, paused: false, timeScale: 1, camera: 'free', weather: { ...PRESETS[0].values }, settings: { quality: 'high', renderScale: 1, exposure: 0, volume: .8, muted: false }, vessel: null, driving: null, crosshair: false };
    if (css && !document.querySelector('link[data-dw]')) { const l = el('link'); l.rel = 'stylesheet'; l.href = new URL('./hud.css', import.meta.url).href; l.dataset.dw = 1; document.head.append(l); }
    const r = this.root = el('div', 'dw'), ui = this.ui = el('div', 'dw-ui'); r.append(ui); root.append(r);
    this._top(); this._right(); this._ship(); this._bottom(); this._drive(); this._scale(); this._rs = () => this._scale(); window.addEventListener('resize', this._rs);
    this.cross = el('div', 'dw-x', '<svg viewBox="0 0 22 22"><circle cx="11" cy="11" r="1"/><path d="M11 1v5M11 16v5M1 11h5M16 11h5"/></svg>'); this.cross.hidden = true; ui.append(this.cross);
    this.toastEl = el('div', 'dw-g dw-toast'); r.append(this.toastEl);
    this._out = () => { if (this.open === 'spawn' || this.open === 'tools') this.toggle(this.open, false); }; window.addEventListener('pointerdown', this._out); // a press on the scene folds the lists away
    // keep interface input away from the canvas
    for (const ev of ['pointerdown', 'mousedown', 'wheel', 'dblclick', 'contextmenu']) r.addEventListener(ev, e => { e.stopPropagation(); if (ev === 'contextmenu') e.preventDefault(); }, { passive: ev !== 'contextmenu' });
    r.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false }); this._feel(r);
    r.addEventListener('click', e => { const b = e.target.closest('button'); if (b && e.detail) b.blur(); });
    r.addEventListener('change', e => { if (e.target.type === 'range') e.target.blur(); });
    if (keys) { this._kc = e => this._early(e); window.addEventListener('keydown', this._kc, true); this._kd = e => this._key(e); window.addEventListener('keydown', this._kd); }
    this._paintTool(); this._paintSim(); this._paintCam(); this._paintWeather(); this._paintWaves(); this._paintSettings(); this.setFeatures(features); this.live = new Live(this);
  }
  _emit(n, ...a) { const f = this.cb[n]; if (f) f(...a); }
  _btn(ic, label, fn, { text = '', cls = '', key = '' } = {}) { const b = el('button', cls, (ic ? svg(icon(ic)) : '') + (text ? `<span>${text}</span>` : '')); b.type = 'button'; b.title = label + (key ? ` (${key})` : ''); b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; }
  _slider(label, min, max, step, fmt, on) {
    const w = el('label', 'dw-row'), s = el('span', '', label), o = el('output'), i = el('input'); i.type = 'range'; i.min = min; i.max = max; i.step = step; w.append(s, o, i);
    w.set = v => { if (w.v === v) return; w.v = v; if (document.activeElement !== i || +i.value !== v) i.value = v; i.style.setProperty('--p', (v - min) / (max - min) * 100 + '%'); const t = fmt(v); if (o.textContent !== t) o.textContent = t; };
    i.addEventListener('input', () => { w.set(+i.value); on(+i.value); this.sound('turn'); }); return w;
  }
  /** On or off, as a switch. */
  _switch(label, on) { const b = el('button', 'dw-sw', '<i></i>'); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-label', label); b.set = v => { b.v = v; b.classList.toggle('yes', v === 'on'); b.setAttribute('aria-checked', v === 'on'); }; b.addEventListener('click', () => on(b.v === 'on' ? 'off' : 'on')); return b; }
  /** what: hover, choose, open, back, deny, turn, place; cat: whose voice */
  sound(what, cat = 'system') { return this.sounds.play(what, cat); }
  /** Sounds, tooltips and dragging a list with the mouse, for everything in the interface at once. */
  _feel(r) {
    const cat = e => e.closest('[data-cat]')?.dataset.cat || 'system', tip = this.tipEl = el('div', 'dw-tip'); r.append(tip); let over = null, wait = 0, grab = null;
    const hide = () => { clearTimeout(wait); tip.classList.remove('show'); }, show = b => { const t = b.dataset.tip; if (!t || !b.isConnected) return; tip.textContent = t; const a = b.getBoundingClientRect(), k = this.k || 1, q = tip.getBoundingClientRect(), w = q.width, h = q.height, up = a.top > h + 16; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, a.left + a.width / 2 - w / 2)) / k + 'px'; tip.style.top = (up ? a.top - h - 8 : a.bottom + 8) / k + 'px'; tip.classList.add('show'); };
    const enter = (b, ms) => { hide(); if (b.title) { b.dataset.tip = b.title; b.removeAttribute('title'); } if (b.dataset.tip) wait = setTimeout(() => show(b), ms); };
    r.addEventListener('pointerover', e => { const b = e.target.closest('button,input,.dw-mini'); if (b === over) return; over = b; if (!b) { hide(); return; } enter(b, 420); if (e.pointerType === 'mouse' && b.tagName === 'BUTTON' && !b.disabled && !grab) this.sound('hover', cat(b)); });
    r.addEventListener('pointerleave', () => { over = null; hide(); }); r.addEventListener('pointerdown', hide, true); r.addEventListener('focusin', e => { if (e.target.matches?.('button:focus-visible')) { enter(e.target, 500); this.sound('hover', cat(e.target)); } }); r.addEventListener('focusout', hide);
    r.addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.sound('choose', cat(b)); }, true);
    // a list can be dragged like a sheet of paper; a real drag is not a click
    r.addEventListener('pointerdown', e => { const s = e.button === 0 && e.pointerType === 'mouse' && e.target.closest('.scroll'); if (!s || e.target.tagName === 'INPUT' || s.scrollHeight <= s.clientHeight + 1) return; const k = this.k || 1, q = s.getBoundingClientRect(); if (e.clientX < q.left + s.clientWidth * k) grab = { s, y: e.clientY, t: s.scrollTop, on: false }; }, true);
    this._gm = e => { if (!grab) return; if (!(e.buttons & 1)) { grab = null; return; } const d = (e.clientY - grab.y) / (this.k || 1); if (!grab.on && Math.abs(d) < 7) return; grab.on = true; grab.s.scrollTop = grab.t - d; }; this._gu = () => { if (grab?.on) { const stop = e => { e.stopPropagation(); e.preventDefault(); }; window.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', stop, true), 0); } grab = null; }; addEventListener('pointermove', this._gm, true); addEventListener('pointerup', this._gu, true);
  }
  _seg(items, on) { const w = el('div', 'dw-seg'); w.b = items.map(([id, n]) => { const b = el('button', '', n); b.type = 'button'; b.addEventListener('click', () => on(id)); w.append(b); return [id, b]; }); w.set = v => { for (const [id, b] of w.b) { b.classList.toggle('on', id === v); b.setAttribute('aria-pressed', id === v); } }; return w; }

  // ---- construction ----------------------------------------------------------------------------------------------------
  _top() {
    const w = this.topWrap = el('div', 'dw-top'), a = el('div', 'dw-g dw-bar'), b = el('div', 'dw-g dw-bar');
    this.bPause = this._btn('pause', 'Pause', () => this.togglePause(), { cls: 'ic', key: 'Space' }); this.bSlow = this._btn('slow', 'Slow motion', () => this.toggleSlow(), { cls: 'ic', key: 'T' });
    this.tS = el('input'); Object.assign(this.tS, { type: 'range', min: 0, max: 1, step: .001, title: 'Speed of time (- and =)' }); this.tS.setAttribute('aria-label', 'Speed of time'); this.tS.addEventListener('input', () => { const x = +this.tS.value; this.setTime(Math.abs(x - powerPos(TIME, 1)) < .035 ? 1 : powerAt(TIME, x)); });
    this.tV = this._btn(null, 'Back to normal speed', () => this.setTime(1), { cls: 'num' }); const tw = el('div', 'dw-in'); tw.append(this.tS, this.tV);
    a.append(this.bPause, this.bSlow, tw, el('span', 'dw-sep'), this._btn('reset', 'Reset the scene', () => this._emit('onReset'), { cls: 'ic' }), this.bHard = this._btn('hard', 'Hard reset: clears everything that is stuck and rebuilds the scene', () => this.hardReset(), { key: 'Shift+Backspace', cls: 'ic hard' }));
    this.bCam = CAMS.map(([id, n]) => { const x = this._btn(null, n + ' camera', () => this.setCamera(id), { text: n }); b.append(x); return [id, x]; }); w.append(a, b); this.ui.append(w);
  }
  _right() {
    const w = el('div', 'dw-tr'), bar = this.barR = el('div', 'dw-g dw-bar'); this.fps = el('span', 'dw-fps', ''); bar.append(this.fps, el('span', 'dw-sep'));
    this.pops = {}; this.popB = {}; const pop = (id, icon, title, key, wide) => { const p = el('section', 'dw-g dw-pop scroll ' + id + (wide ? ' wide' : '')), h = el('header', 'top', `<h3>${title}</h3>`); p.dataset.cat = id; p.setAttribute('aria-label', title); h.append(this._btn('close', 'Close', () => this.toggle(id, false), { cls: 'ic', key: 'Esc' })); p.append(h); p.hidden = true; const b = this._btn(icon, title, () => this.toggle(id), { cls: 'ic', key }); bar.append(b); this.pops[id] = p; this.popB[id] = b; return p; };
    const wx = pop('weather', 'weather', 'Weather and time'), set = (k) => v => { this.s.weather = { ...this.s.weather, [k]: v }; this._paintPreset(); this._emit('onWeather', { [k]: v }); };
    const g = el('div', 'dw-pre'); this.pre = PRESETS.map(p => { const b = el('button', '', `<i style="background:${p.sky}"></i><b>${p.name}</b>`); b.type = 'button'; b.addEventListener('click', () => { this.s.weather = { ...this.s.weather, ...p.values }; this._paintWeather(); this._emit('onPreset', p.id, { ...p.values }); }); g.append(b); return [p, b]; });
    this.wS = { timeOfDay: this._slider('Time of day', 0, 24, .05, clock, set('timeOfDay')), wind: this._slider('Wind', 0, 30, .5, v => v.toFixed(v % 1 ? 1 : 0) + ' m/s', set('wind')), cloudCover: this._slider('Cloud', 0, 1, .01, pct, set('cloudCover')), storm: this._slider('Storm', 0, 1, .01, pct, set('storm')) }; const two = el('div', 'dw-two'); two.append(...Object.values(this.wS)); wx.append(g, two);
    const wv = k => v => { this.s.waves = { ...this.s.waves, [k]: v }; this._paintWaves(); this._emit('onWaves', { ...this.s.waves }); }, wh = el('header', 'sub', '<h3>Waves</h3>'); this.bWaves = this._btn(null, 'Waves back to what the wind makes', () => { this.s.waves = { ...WAVES }; this._paintWaves(); this._emit('onWaves', { ...WAVES }); }, { text: 'Follow the wind', cls: 'txt' }); wh.append(this.bWaves);
    const mul = v => (v % 1 && v < 10 ? (+v.toFixed(2)) : v) + '×', w2 = el('div', 'dw-two'); this.vS = { height: this._slider('Height', 0, 5, .05, mul, wv('height')), length: this._slider('Length', .4, 3, .05, mul, wv('length')), dir: this._slider('Direction', 0, 355, 5, v => v + '°', v => wv('dir')((v - 90) / 57.29578)), chop: this._slider('Chop', 0, 2, .05, mul, wv('chop')) }; w2.append(...Object.values(this.vS)); wx.append(wh, w2);
    const sx = pop('start', 'flag', 'Starting scene'), go = v => this._emit('onStart', v); sx.append(el('p', 'note', 'Used when the game opens and after a hard reset.'));
    const how = el('header', 'sub', '<h3>You begin</h3>'); this.modeSeg = this._seg([['ship', 'At the helm'], ['city', 'In the city'], ['beach', 'On the beach']], v => { this.prefs.set('start', v); this.modeSeg.set(v); }); this.modeSeg.set(this.prefs.start); sx.append(how, this.modeSeg, el('header', 'sub', '<h3>Ship at the start</h3>'));
    this.sV = this.vessels.filter(v => v[0] !== 'iceberg').map(([id, n]) => [id, this._btn(null, n + ' to start with', () => go({ kind: id }), { text: esc(n) })]); const sg = el('div', 'dw-pickv'); sg.append(...this.sV.map(x => x[1]));
    this.sP = PRESETS.map(p => { const b = el('button', '', `<i style="background:${p.sky}"></i><b>${p.name}</b>`); b.type = 'button'; b.addEventListener('click', () => go({ ...p.values })); return [p, b]; }); const sp = el('div', 'dw-pre'); sp.append(...this.sP.map(x => x[1]));
    this.sT = this._slider('Time of day', 0, 24, .05, clock, v => go({ timeOfDay: v })); const now = this._btn(null, 'Start with the weather and hour there are now', () => go({ ...this.s.weather }), { text: 'Use current', cls: 'txt' }), wh2 = el('header', 'sub', '<h3>Weather and time</h3>'); wh2.append(now);
    const act = el('div', 'dw-go'); act.append(this._btn(null, 'Back to the speedboat on a bright afternoon', () => go(null), { text: 'Standard scene' }), this._btn(null, 'Hard reset into this scene', () => { this.toggle('start', false); this._emit('onStartNow'); }, { text: 'Restart with this', cls: 'main' })); sx.append(sg, wh2, sp, this.sT, act);
    const gx = pop('graphics', 'gear', 'Settings'), st = k => v => { this.s.settings = { ...this.s.settings, [k]: v }; this._paintSettings(); this._emit('onSettings', { [k]: v }); };
    this.qSeg = this._seg([['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], st('quality')); this.gS = { renderScale: this._slider('Render scale', .5, 1.5, .05, pct, st('renderScale')), exposure: this._slider('Exposure', -2, 2, .1, v => (v > 0 ? '+' : '') + v.toFixed(1) + ' EV', st('exposure')) }; this.fSeg = {}; this._set = st; this._settings(gx);
    const hp = pop('help', 'help', 'Keys', 'F1', true); this.helpTabs = this._seg([['ship', 'Ship'], ['place', 'Placing'], ['foot', 'On foot'], ['car', 'Car'], ['heli', 'Helicopter'], ['jet', 'Aeroplane']], m => this._help(m)); this.helpBox = el('div', 'dw-keys2'); hp.append(this.helpTabs, this.helpBox); this._help('ship');
    this.bMute = this._btn('sound', 'Sound', () => this.toggleMute(), { cls: 'ic', key: 'K' }); const vol = v => { this.s.settings = { ...this.s.settings, volume: v, muted: v === 0 }; this._paintSettings(); this._emit('onSettings', { volume: v, muted: v === 0 }); };
    this.vol = el('input'); Object.assign(this.vol, { type: 'range', min: 0, max: 1, step: .01, title: 'Volume' }); this.vol.setAttribute('aria-label', 'Volume'); this.vol.addEventListener('input', () => vol(+this.vol.value)); this.bMap = this._btn('map', 'Map', () => this.live.map.toggle(), { cls: 'ic', key: 'N' }); this.bMenu = this._btn(null, 'Main Menu / Pause', () => this._emit('onMenu'), { text: 'Menu', cls: 'txt-menu' }); bar.insertBefore(this.bMap, this.popB.weather); bar.insertBefore(this.bMute, this.popB.help); bar.append(this._btn('hide', 'Hide the interface', () => this.setVisible(false), { cls: 'ic', key: 'H' }), el('span', 'dw-sep'), this.bMenu); this.volRow.append(this.vol); w.append(bar, ...Object.values(this.pops)); this.ui.append(w);
  }
  /** Everything the player can set, in three short parts. Values of the second and third live in our own cookie, see prefs.js. */
  _settings(box) {
    const P = this.prefs, row = (k, label, a, b, st, f) => { const r = this._slider(label, a, b, st, f, v => P.set(k, v)); r.set(P[k]); (this.pS ||= {})[k] = r; return r; }, two = (...r) => { const d = el('div', 'dw-two'); d.append(...r); return d; }, sub = t => el('header', 'sub', `<h3>${t}</h3>`), x = v => v.toFixed(2).replace(/0$/, '') + '×', q = v => v <= 0 ? 'Off' : pct(v);
    this.volRow = el('label', 'dw-row vol', '<span>Volume</span><output></output>'); this.invSeg = this._seg([['off', 'Normal'], ['on', 'Inverted']], v => { P.set('invertY', v === 'on'); this.invSeg.set(v); }); this.invSeg.set(P.invertY ? 'on' : 'off');
    const line = (n, t, c) => { const d = el('div', 'dw-line', `<span><b>${n}</b><small>${t}</small></span>`); d.append(c); return d; }, page = (id, ...x) => { const d = el('div', 'page'); d.append(...x); this.tabs[id] = d; return d; }; this.line = line; this.tabs = {}; this.goreBox = el('div'); this.fBox = el('div', 'dw-feat');
    this.tabSeg = this._seg([['picture', 'Picture'], ['sound', 'Sound'], ['controls', 'Controls'], ['world', 'World and interface']], v => this.setTab(v)); this.tabSeg.classList.add('tabs');
    box.append(this.tabSeg, page('picture', line('Quality', 'Sharpness of shadows, sea and details', this.qSeg), sub('Light and lens'), this.fBox, sub('Fine tuning'), two(this.gS.renderScale, this.gS.exposure, row('fov', 'Field of view', .8, 1.35, .01, v => Math.round(58 * v) + '°'), row('bloom', 'Glow of bright light', 0, 2, .05, q), row('grain', 'Film grain and lens', 0, 2, .05, q), row('shake', 'Camera shake', 0, 1.5, .05, q))),
      page('sound', this.volRow, row('clicks', 'Sounds of the menus', 0, 1, .05, q), row('voices', 'Voices in the streets', 0, 1, .05, q), el('p', 'note', 'Every group of tools has its own small voice. They follow the volume above and are silent when the sound is off.')), page('controls', row('sense', 'Mouse speed', .2, 3, .05, x), line('Mouse up and down', 'For the camera, on foot and in vehicles', this.invSeg)), page('world', two(row('crowd', 'People in the streets', 0, 1.6, .05, q), row('traffic', 'Traffic', 0, 1.6, .05, q)), row('size', 'Size of the interface', .8, 1.3, .05, pct), this.goreBox)); this.setTab('picture');
    const b = this._btn(null, 'All of these settings back to normal', () => { P.reset(); for (const k in this.pS) this.pS[k].set(P[k]); this.invSeg.set('off'); this._scale(); }, { text: 'Standard settings', cls: 'txt' }); box.append(b); P.on(k => { if (k === 'size') this._scale(); });
  }
  setTab(id) { this.tabSeg.set(id); for (const k in this.tabs) this.tabs[k].hidden = k !== id; if (this.pops.graphics) this.pops.graphics.scrollTop = 0; }
  _help(m) { this.helpTabs.set(m); this.helpBox.replaceChildren(...[m, 'all'].map(k => { const d = el('div', '', `<h4>${HELP[k][0]}</h4><dl>${HELP[k][1].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`); return d; })); }
  /** The whole interface is laid out for at least 1280 x 720 points; smaller windows (or Windows scaling) shrink it, big screens get it larger. */
  _scale() { const w = innerWidth, h = innerHeight, fit = Math.min(w / 1280, h / 720), k = Math.min(fit, Math.max(Math.min(1, fit), Math.min(1.7, Math.min(w / 1600, h / 900))) * this.prefs.size), r = this.root.style; this.k = k; r.setProperty('--k', k); r.setProperty('--vw', w / k + 'px'); r.setProperty('--vh', h / k + 'px'); this.root.classList.toggle('tight', w / k < 1440); document.documentElement.style.setProperty('--dw-k', k); this.live?.resize(); }
  _ship() {
    const p = this.ship = el('section', 'dw-g dw-ship'); p.hidden = true; const h = el('header'); this.shName = el('h3'); this.shState = el('span', 'dw-state'); h.append(this.shName, this.shState, this._btn('close', 'Deselect', () => this._emit('onVessel', 'deselect', this.s.vessel?.id), {}));
    this.cv = el('canvas'); this.cv.setAttribute('role', 'img'); this.cv.setAttribute('aria-label', 'Side view: flooding per compartment and hull stress along the ship');
    const st = el('div', 'dw-stats'); this.st = {}; for (const [k, n] of [['speed', 'Speed'], ['list', 'List'], ['trim', 'Trim'], ['water', 'Water']]) { const d = el('div'), b = el('b'); d.append(b, el('span', '', n)); st.append(d); this.st[k] = b; }
    const a = el('div', 'dw-act'), act = (ic, l, id) => a.append(this._btn(ic, l, () => this._emit('onVessel', id, this.s.vessel?.id), { text: l })); act('wheel', 'Drive', 'drive'); act('focus', 'Focus', 'focus'); act('horn', 'Horn', 'horn'); a.append(this._btn('move', 'Move her to another place', () => this.moveShip(), { text: 'Move' })); act('bin', 'Remove', 'remove'); p.dataset.cat = 'vessels'; p.append(h, this.cv, st, a); this.ui.append(p);
  }
  _bottom() {
    const w = this.botWrap = el('div', 'dw-bot'), on = (b, f) => { b.type = 'button'; b.addEventListener('click', f); return b; };
    // strip: what is in hand, with its power
    this.pow = el('div', 'dw-g dw-power'); this.powN = on(el('button', 'pick'), () => this.toggle('tools')); this.powN.title = 'Tool list (F)'; this.powL = el('span'); this.powI = el('input'); this.powI.type = 'range'; this.powI.min = 0; this.powI.max = 1; this.powI.step = .001; this.powI.setAttribute('aria-label', 'Tool power'); this.powO = el('output'); this.powH = el('span', 'hint'); this.powCost = el('span', 'dw-cost'); this.powCost.hidden = true; this.pow.append(this.powN, this.powL, this.powI, this.powO, this.powH, this.powCost);
    this.powI.addEventListener('input', () => { const p = this._power(); if (p) this.setPower(powerAt(p, +this.powI.value)); });
    // list: title, search; tools of the group beside the cards of its items; a line of explanation, favourites and what was used last
    const head = (box, id) => { const h = el('header', 'head'), i = el('span', 'mark'), t = el('h3'), x = this._btn('close', 'Close', () => this.toggle(id, false), { cls: 'ic', key: 'Esc' }); h.append(i, t); box.append(h); return [h, i, t, x]; };
    this.pick = el('section', 'dw-g dw-pick'); this.pick.hidden = true; const [hd, pi, ph, px] = head(this.pick, 'tools'); this.pickI = pi; this.pickN = ph; this.pickT = el('nav', 'tools scroll'); this.find = el('input'); Object.assign(this.find, { type: 'text', placeholder: 'Search everything', spellcheck: false, autocomplete: 'off' }); this.find.setAttribute('aria-label', 'Search every tool and ship'); const fw = el('label', 'find', svg(I.find)); fw.append(this.find, el('kbd', '', '/')); hd.append(fw, px);
    const body = el('div', 'body'); this.pickK = el('div', 'kinds scroll'); body.append(this.pickT, this.pickK); this.shelf = el('div', 'shelf'); this.pickD = el('p'); this.pickD.hidden = true; this.pick.append(body, this.shelf);
    this.find.addEventListener('input', () => this._search()); this.find.addEventListener('keydown', e => { if (/^(Tab|Escape|ArrowDown|ArrowUp)$/.test(e.code)) return; e.stopPropagation(); if (e.code === 'Enter') { const b = this.pickK.querySelector('button'); if (b && this.find.value.trim()) b.click(); } });
    this.pick.addEventListener('pointerover', e => { const b = e.target.closest('[data-c]'); if (b) this._describe(b.dataset.c); }); this.pick.addEventListener('focusin', e => { const b = e.target.closest?.('[data-c]'); if (b) this._describe(b.dataset.c); }); this.pickK.addEventListener('pointerleave', () => this._describe());
    // ships: kinds of ship beside their silhouettes; put them down by hand or let the game find room ahead
    this.spawn = el('section', 'dw-g dw-pick dw-spawn'); this.spawn.dataset.cat = 'vessels'; this.spawn.hidden = true; const [sh, si, st, sx] = head(this.spawn, 'spawn'); si.innerHTML = svg(I.ship); st.textContent = 'Ships'; this.spN = el('span', 'count'); this.spMode = this._seg([['place', 'Place by hand'], ['ahead', 'Ahead of me']], v => { this.prefs.set('ahead', v === 'ahead'); this._ships(); }); sh.append(this.spN, this.spMode, sx);
    const sb = el('div', 'body'); this.spT = el('nav', 'tools scroll'); this.spK = el('div', 'kinds scroll'); sb.append(this.spT, this.spK); this.spD = el('p'); this.spawn.append(sb, this.spD); this.fleet = 'all'; this.spC = FLEET.filter(([id]) => id === 'all' || id === 'afloat' || this.vessels.some(v => this._class(v[0]) === id)).map(([id, n]) => { const b = this._btn(null, n, () => { this.fleet = id; this._ships(); this.spK.scrollTop = 0; }, { text: n }); b.removeAttribute('title'); this.spT.append(b); return [id, b]; });
    const dock = this.dock = el('div', 'dw-dock'), v = this.dockV = el('div', 'dw-g dw-tools'), t = el('div', 'dw-g dw-tools'); this.bSpawn = this._btn('ship', 'Ships: choose one and place her', () => this.toggle('spawn'), { text: 'Ships', key: 'V' }); this.bSpawn.dataset.cat = 'vessels'; this.bSpawn.append(el('kbd', '', 'V')); this.bTake = this._btn('person', 'Become the person you point at, or the nearest one', () => this.live.takeNearest(), { text: 'Control', key: 'G' }); this.bTake.dataset.cat = 'people'; this.bTake.append(el('kbd', '', 'G')); v.append(this.bSpawn, this.bTake);
    this.dockB = []; const add = (id, name, ic, f) => { const k = DOCK[id] || '', b = this._btn(ic, name, f, { text: name, key: k }); b.dataset.cat = id; b.append(el('kbd', '', k)); t.append(b); this.dockB.push([id, b, f]); };
    add('look', 'Look', 'look', () => this.setTool('look')); add('grab', 'Grab', 'grab', () => this.setTool('grab')); t.append(el('span', 'gap'));
    for (const [id, name] of GROUPS) if (this.tools.some(x => x.group === id)) add(id, name, id, () => this.setGroup(id));
    dock.append(v, t); w.append(this.spawn, this.pick, this.pow, dock); this.ui.append(w);
  }
  // ---- ships
  _class(k) { return CLASS[k] || 'work'; }
  _shipCard(v, where) { const [id, n, d, path] = v, b = el('button', 'card ship', `<svg viewBox="0 0 120 34" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="${path || 'M8 18h104l-7 11H15zM40 18v-7h34v7'}"/></svg><span><b>${esc(n || id)}</b><small>${esc(where || d)}</small></span>`); b.type = 'button'; b.dataset.c = 'ship:' + id; b.addEventListener('click', e => { if (e.target.closest('.fav')) return this._star(b, 'ship:' + id); this.ship_(id); }); b.append(this._fav('ship:' + id)); return b; }
  /** The list of ships, or the ships that are there with what can be done to them. */
  _ships() {
    const V = this.live?.G?.vessels || []; for (const [id, b] of this.spC) { b.classList.toggle('on', id === this.fleet); b.setAttribute('aria-pressed', id === this.fleet); } this.spMode.set(this.prefs.ahead ? 'ahead' : 'place'); this.spN.textContent = V.length ? `${V.length} of 7 afloat` : ''; this.spK.classList.toggle('rows', this.fleet === 'afloat');
    this.spD.textContent = this.placeAt ? 'Choose a ship for the place you marked on the map.' : this.fleet === 'afloat' ? 'Move a ship to another place, look at her, or take her away.' : this.prefs.ahead ? 'She appears in the nearest deep water ahead of the camera.' : 'Choose a ship, then click the spot on the water. The wheel turns her.';
    if (this.fleet !== 'afloat') { this.spK.replaceChildren(...this.vessels.filter(v => this.fleet === 'all' || this._class(v[0]) === this.fleet).map(v => this._shipCard(v))); return; }
    const act = (ic, l, f) => this._btn(ic, l, f, { text: l }); this.spK.replaceChildren(...(V.length ? V.map(e => { const id = e.vessel.id, r = el('div', 'afloat'), n = this.vessels.find(v => v[0] === e.kind)?.[1] || e.kind; r.append(el('b', '', esc(n)), act('focus', 'Look at', () => { this.toggle('spawn', false); this._emit('onVessel', 'focus', id); }), act('move', 'Move', () => this.moveShip(e)), act('bin', 'Remove', () => { this._emit('onVessel', 'remove', id); this._ships(); })); return r; }) : [el('em', '', 'No ship is afloat')]));
  }
  /** A ship was chosen: into the player's hand, or straight into the water ahead. */
  ship_(id) { const at = this.placeAt; this._quiet = true; this.toggle(this.open || 'spawn', false); this._quiet = false; if (!at && this.prefs.ahead || !this.live.place.begin(id, at ? { at } : {})) { this.prefs.used('ship:' + id); this._emit('onSpawn', id); } }
  moveShip(e) { const G = this.live.G; e ||= G?.vessels.find(x => x.vessel.id === this.s.vessel?.id) || G?.selected; if (!e) return; this._quiet = true; if (this.open) this.toggle(this.open, false); this._quiet = false; this.live.place.begin(e.kind, { move: e }); }
  _drive() { const d = this.drv = el('section', 'dw-g dw-drive'); d.hidden = true; this.dS = el('div', 'dw-spd', '<b style="font-weight:inherit">0</b><small>kn</small>'); this.dSv = this.dS.firstChild; this.dH = el('div', 'dw-hdg'); const r = el('div', 'dw-rud', '<i></i>'); this.dR = r.firstChild; this.dT = el('div', 'dw-thr', '<i></i>'); this.dTi = this.dT.firstChild; d.append(this.dS, this.dT, this.dH, r); this.ui.append(d); }

  // ---- actions (also usable by the host) ----------------------------------------------------------------------------------
  tool(id = this.s.tool) { return this.tools.find(t => t.id === id) || this.tools[0]; }
  // A kind may carry its own power range as its fourth entry; each range remembers its own value.
  _power(t = this.tool()) { const k = t.kinds?.find(k => k[0] === this.s.kinds[t.id]); return k?.[3] && Number.isFinite(k[3].min) && k[3].max > k[3].min ? k[3] : t.power; }
  _pk(t) { return this._power(t) === t.power ? t.id : t.id + ':' + this.s.kinds[t.id]; }
  powerOf(id) { const t = this.tool(id), p = this._power(t); return p ? this.s.powers[this._pk(t)] ?? p.def ?? p.min : undefined; }
  setTool(id, open) { const t = this.tools.find(t => t.id === id); if (!t) return; this.s.tool = id; if (t.group) { this.lastIn[t.group] = id; this.lastUsed = id; } this._emit('onTool', id, this.powerOf(id)); if (t.kinds) this._kind(t); this.live?.chose?.(t); if (open !== undefined) this.toggle('tools', open); else if (!t.group && this.open === 'tools') this.toggle('tools', false); this._paintTool(); }
  // Dock button or its number: opens the group with the tool last used there; again: the next tool of the group (key) or fold (click).
  setGroup(g, next = false) { const L = this.tools.filter(t => t.group === g); if (!L.length) return; const cur = L.findIndex(t => t.id === this.s.tool); if (cur >= 0 && !next) { this.toggle('tools'); return; } this.setTool(cur >= 0 ? L[(cur + 1) % L.length].id : (L.find(t => t.id === this.lastIn[g]) || L[0]).id, true); }
  _kind(t) { const k = this.s.kinds[t.id]; if (t.id === 'prop') { this.s.propKind = k; this._emit('onPropKind', k); } this._emit('onToolKind', t.id, k); if (this._power(t) !== t.power) this._emit('onPower', t.id, this.powerOf(t.id)); }
  setKind(k, id = this.s.tool) { const t = this.tool(id); if (!t.kinds?.some(x => x[0] === k)) return; const own = this._power(t) !== t.power; this.s.kinds[id] = k; this._kind(t); if (own && this._power(t) === t.power && t.power) this._emit('onPower', id, this.powerOf(id)); this.live?.chose?.(t); this._paintTool(); }
  stepKind(d) { const t = this.tool(), K = t.kinds; if (!K) return; const i = K.findIndex(k => k[0] === this.s.kinds[t.id]); this.setKind(K[(i + d + K.length) % K.length][0]); }
  setPower(v) { const t = this.tool(), p = this._power(t); if (!p || !Number.isFinite(v)) return; v = powerAt(p, powerPos(p, Math.min(p.max, Math.max(p.min, v)))); this.s.powers[this._pk(t)] = v; this._paintTool(); this._emit('onPower', t.id, v, powerPos(p, v)); }
  hardReset() { this.open && this.toggle(this.open, false); const S = this.s; S.powers = {}; for (const t of this.tools) if (t.kinds) { S.kinds[t.id] = t.kinds[0][0]; this._emit('onToolKind', t.id, S.kinds[t.id]); } S.propKind = 'crate'; this._emit('onPropKind', 'crate'); this.lastIn = {}; for (const t of this.tools) if (t.power) this._emit('onPower', t.id, this.powerOf(t.id)); this.setTool('look'); this.fold(false); this.setVisible(true); this.s.waves = { ...WAVES }; this._paintWaves(); this._emit('onWaves', { ...WAVES }); this._emit('onHardReset'); }
  /** Optional picture settings main supports: { upscale: true | [[value, name]...], rays: true | [[value, name]...] }. Nothing is shown for what is missing. Emits onSettings({ upscale }) / ({ rays }). */
  setFeatures(f = {}) {
    const OO = [['off', 'Off'], ['on', 'On']], D = { rays: ['Ray tracing', 'Exact shadows and mirrors on ships and water', OO], upscale: ['Upscaling', 'Draw smaller, then sharpen', [['off', 'Off'], ['quality', 'Quality'], ['balanced', 'Balanced'], ['performance', 'Speed']]], bounce: ['Bounce light', 'Sunlit things colour what stands beside them', OO], mirrors: ['Reflections', 'Wet streets, paint, glass and decks', OO], softshadows: ['Soft shadows', 'Crisp at the foot, softer with distance', OO], beams: ['Light beams', 'Headlamps, searchlights and lamps in the air', OO], blur: ['Motion blur', 'A short shutter on what moves fast', OO], gore: ['Blood and injuries', 'How much is shown', [['off', 'Off'], ['reduced', 'Less'], ['full', 'Full']]] }; this.fBox.replaceChildren(); this.goreBox.replaceChildren(); this.fSeg = {}; this.fBox.hidden = true;
    for (const k in D) if (f?.[k]) { const q = Array.isArray(f[k]) ? f[k] : D[k][2], g = this.fSeg[k] = q.length === 2 && q[0][0] === 'off' && q[1][0] === 'on' ? this._switch(D[k][0], this._set(k)) : this._seg(q, this._set(k)), l = this.line(D[k][0], D[k][1], g); if (k === 'gore') this.goreBox.append(l); else { this.fBox.append(l); this.fBox.hidden = false; } } this._paintSettings();
  }
  setCamera(id) { this.s.camera = id; this._paintCam(); this._emit('onCamera', id); }
  togglePause() { this.s.paused = !this.s.paused; this._paintSim(); this._emit('onPause', this.s.paused); }
  toggleSlow() { this.setTime(this.s.timeScale < 1 ? 1 : .2); }
  setTime(v) { v = Math.min(TIME.max, Math.max(TIME.min, v)); this.s.timeScale = v; this._paintSim(); this._emit('onTimeScale', v); }
  stepTime(d) { const v = this.s.timeScale, L = d > 0 ? SPEEDS.find(x => x > v + .001) : SPEEDS.findLast(x => x < v - .001); if (L) { this.setTime(L); this.toast(L === 1 ? 'Normal speed' : `Time at ${L}×`); } }
  toggleMute() { const m = !this.s.settings.muted; this.s.settings = { ...this.s.settings, muted: m }; this._paintSettings(); this._emit('onSettings', { muted: m }); }
  setVisible(v, quiet) { if (this._hold || this.visible === v) return; this.visible = v; this.root.classList.toggle('off', !v); if (!v && !quiet) this.toast(this.play ? 'Shift H shows the interface again' : 'Press H to show the interface'); this._emit('onVisible', v); }
  /** What the player is doing: 'ship' | 'camera' | 'foot' | 'vehicle' | 'heli' | 'jet'. On foot and at the wheel the tools fold away; M or fold(false) brings them back. */
  setMode(m) { if (this.mode === m) return; this.mode = m; const play = m === 'foot' || m === 'vehicle' || m === 'heli' || m === 'jet'; this.root.dataset.mode = m; if (play !== this.play) { this.play = play; if (this.open) this.toggle(this.open, false); this.tray = !play; } this._folded(); }
  fold(on = this.tray) { this.tray = !on; if (on && this.open) this.toggle(this.open, false); this._folded(); return this.tray; }
  _folded() { if (this.tray === undefined) this.tray = true; this.root.classList.toggle('play', this.play && !this.tray); this.root.classList.toggle('acting', this.play); this.live?.opened?.(this.tray); }
  toggle(id, on = this.open !== id) { const was = this.open, c = id === 'tools' ? this.tool().group : id === 'spawn' ? 'vessels' : id; if (on) { this.live?.map?.toggle(false); if (this.live?.place.on) this.live.place.end(); } if (id === 'spawn' && !on || id !== 'spawn') this.placeAt = null; if (!this._quiet && !this._loading && on !== (was === id)) this.sound(on ? 'open' : 'back', c); if (id === 'spawn' && on) this._ships(); if (id === 'help' && on) this._help({ foot: 'foot', vehicle: 'car', heli: 'heli', jet: 'jet' }[this.mode] || 'ship'); if (id === 'tools' && !on && this.find.value) { this.find.value = ''; this._pkOf = null; } this.root.classList.toggle('pop', on && !!this.pops[id]); this.root.classList.toggle('picking', on && (id === 'tools' || id === 'spawn')); if (id === 'tools' && on && !this.tool().group) on = false; this.open = on ? id : null; for (const k in this.pops) { this.pops[k].hidden = this.open !== k; this.popB[k].classList.toggle('on', this.open === k); this.popB[k].setAttribute('aria-expanded', this.open === k); } this.spawn.hidden = this.open !== 'spawn'; this.bSpawn.classList.toggle('on', this.open === 'spawn'); this._paintTool(); if (!on && this.root.contains(document.activeElement)) document.activeElement.blur(); }
  toast(text, ms = 2200) { this.toastEl.textContent = text; this.toastEl.classList.add('show'); clearTimeout(this._tt); this._tt = setTimeout(() => this.toastEl.classList.remove('show'), ms); }
  /** Locks HUD surfaces & shortcuts for Main Menu / Multiplayer roles (null = Sandbox). */
  setMpLock(mode) {
    this.mpLock = mode || null;
    this.root.dataset.mp = mode || '';
    if (mode === 'menu') {
      this.open && this.toggle(this.open, false);
      this.live?.map?.toggle(false);
      this.ui.hidden = true;
      return;
    }
    this.ui.hidden = false;
    const isGod = mode === 'god', isSurv = mode === 'survivor' || mode === 'spectator';
    if (this.topWrap) this.topWrap.hidden = isGod || isSurv;
    if (this.botWrap) this.botWrap.hidden = isSurv;
    if (this.ship) this.ship.hidden = isSurv || !this.s.vessel;
    if (this.drv) this.drv.hidden = isSurv || !this.s.driving;
    if (this.dockV) this.dockV.hidden = isGod || isSurv;
    if (this.popB?.start) this.popB.start.hidden = isGod || isSurv;
    if (this.popB?.weather) this.popB.weather.hidden = isGod || isSurv;
    if (isSurv && this.open) this.toggle(this.open, false);
    this.refreshCost();
  }
  refreshCost() {
    if (!this.powCost) return;
    if (this.mpLock !== 'god') { this.powCost.hidden = true; return; }
    const mp = this.live?.G?.mp;
    if (!mp?.getToolCostInfo) { this.powCost.hidden = true; return; }
    const t = this.tool(), k = this.s.kinds[t.id] || '', p = this.powerOf(t.id);
    const info = mp.getToolCostInfo(t.id, k, p);
    this.powCost.hidden = !info;
    if (info) {
      this.powCost.textContent = info.label;
      this.powCost.classList.toggle('cant', !info.canAfford);
      this.powCost.classList.toggle('free', !!info.free);
    }
  }
  /** Keys that must work in every mode: seen before the player's and the vehicles' own handlers. */
  _early(e) {
    if (this.mpLock === 'menu') return;
    const c = e.code, t = e.target; if (e.ctrlKey || e.metaKey || e.altKey || this._loading || /^(TEXTAREA|SELECT)$/.test(t?.tagName) || t?.tagName === 'INPUT' && t.type !== 'range' && !(t === this.find && /^(Tab|Escape|ArrowDown|ArrowUp)$/.test(c))) return;
    if ((this.mpLock === 'survivor' || this.mpLock === 'spectator') && /^(KeyM|Tab|KeyV|KeyG|KeyP|Space|Minus|Equal|KeyT|Slash|Backspace)$/.test(c)) return;
    if (this.mpLock === 'god' && /^(KeyP|Space|Minus|Equal|KeyT|KeyG|KeyV|Backspace)$/.test(c)) return;
    const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    const box = this.box(), here = document.activeElement, inMenu = box && this.root.contains(here);
    if (c === 'Tab' && box) { eat(); this.focusIn(e.shiftKey ? -1 : 1); } else if (inMenu && /^Arrow/.test(c) && !(here.type === 'range' && /Left|Right/.test(c))) { eat(); this.arrow(c); }
    else if (c === 'KeyM' || c === 'Tab' && !this.play) { eat(); if (!e.repeat) { if (this.play) this.fold(); else if (this.open !== 'tools' && !this.tool().group) this.setTool((this.tools.find(q => q.id === this.lastUsed) || this.tools.find(q => q.group)).id, true); else this.toggle('tools'); if (c === 'Tab') this.focusIn(); } } else if (c === 'KeyN') { eat(); if (!e.repeat) this.live.map.toggle(); } else if (c === 'KeyH' && e.shiftKey) { eat(); if (!e.repeat) this.setVisible(!this.visible); }
    else if (c === 'Escape' && t === this.find) { eat(); if (this.find.value) { this.find.value = ''; this._search(); this.sound('back'); } else this.toggle('tools', false); }
    else if (c === 'Escape' && this.live.map.open) { eat(); this.live.map.toggle(false); } else if (this.play && this.tray && (c === 'Escape' || c === 'F1' || /^(Digit\d|Comma|Period|Slash|BracketLeft|BracketRight)$/.test(c))) { eat(); if (c === 'Escape') { if (this.open) this.toggle(this.open, false); else this.fold(true); } else this._key(e); }
    else if (this.play && c === 'F1') { eat(); if (!e.repeat) { this.fold(false); this.toggle('help', true); } }
  }
  /** The menu that is open, if any. */
  box() { return this.live?.map?.open ? this.live.map.full : this.open === 'tools' ? this.pick : this.open === 'spawn' ? this.spawn : this.pops[this.open] || (this.live?.place.on ? this.live.place.box : null); }
  stops(box = this.box()) { return box ? [...box.querySelectorAll('button,input')].filter(b => !b.disabled && b.getClientRects().length) : []; }
  /** Tab goes round inside the open menu; the first time to what is chosen there. */
  focusIn(d = 0) { const L = this.stops(), i = L.indexOf(document.activeElement); if (!L.length) return; const b = i < 0 || !d ? L.find(x => x.matches('.card.on')) || L.find(x => x.matches('.card')) || L.find(x => x.matches('.on')) || L[0] : L[(i + d + L.length) % L.length]; b.focus({ focusVisible: true }); b.scrollIntoView({ block: 'nearest' }); }
  /** Arrow keys: the nearest button in that direction. */
  arrow(c) { const a = document.activeElement, r = a.getBoundingClientRect(), v = /Up|Down/.test(c), s = /Down|Right/.test(c) ? 1 : -1, x = r.left + r.width / 2, y = r.top + r.height / 2; let best = null, bd = 1e9; for (const b of this.stops()) { if (b === a) continue; const q = b.getBoundingClientRect(), dx = q.left + q.width / 2 - x, dy = q.top + q.height / 2 - y, m = (v ? dy : dx) * s, o = Math.max(0, v ? Math.max(q.left - x, x - q.right) : Math.max(q.top - y, y - q.bottom)); if (m < 6 || !v && o > 0 && m < o) continue; const w = m + o * 3; if (w < bd) { bd = w; best = b; } } if (best) { best.focus({ focusVisible: true }); best.scrollIntoView({ block: 'nearest' }); } }
  _key(e) {
    if (this.mpLock === 'menu') return;
    if (e.ctrlKey || e.metaKey || e.altKey || /^(TEXTAREA|SELECT)$/.test(e.target?.tagName) || (e.target?.tagName === 'INPUT' && e.target.type !== 'range') || this._loading) return; const c = e.code; let hit = true;
    if ((this.mpLock === 'survivor' || this.mpLock === 'spectator') && (c === 'KeyV' || c === 'KeyG' || c === 'KeyP' || c === 'Space' || c === 'KeyT' || c === 'Minus' || c === 'Equal' || c === 'Slash' || c === 'KeyF' || c === 'Backspace' || c === 'Comma' || c === 'Period' || c === 'BracketLeft' || c === 'BracketRight' || /^Digit\d$/.test(c) || /^Key[LUJO]$/.test(c))) return;
    if (this.mpLock === 'god' && (c === 'KeyV' || c === 'KeyG' || c === 'KeyP' || c === 'Space' || c === 'KeyT' || c === 'Minus' || c === 'Equal' || c === 'Backspace' || c === 'KeyC')) return;
    if (c === 'BracketLeft' || c === 'BracketRight') { const p = this._power(), d = c === 'BracketLeft' ? -1 : 1; if (p) { const v = this.powerOf(this.s.tool), n = powerAt(p, powerPos(p, v) + d * .05); this.setPower(n === v ? v + d * (p.step || 1) : n); } }
    else if (e.repeat) return;
    else if (c === 'Backspace' && e.shiftKey) this.hardReset();
    else if (c === 'Slash') this.search(); else if (c === 'KeyG' && !this.play) this.live.takeNearest(); else if (/^Digit\d$/.test(c) || /^Key[LUJO]$/.test(c) && !this.play) { const k = c.at(-1), q = this.dockB.find(b => DOCK[b[0]] === k); if (q) { if (GROUPS.some(g => g[0] === q[0])) this.setGroup(q[0], true); else q[2](); this.sound('choose', q[0]); } } else if (c === 'Comma') this.stepKind(-1); else if (c === 'Period') this.stepKind(1); else if (c === 'KeyF') this.toggle('tools'); else if (c === 'KeyH') this.setVisible(!this.visible); else if (c === 'KeyP' || (c === 'Space' && e.target?.tagName !== 'BUTTON')) this.togglePause(); else if (c === 'KeyT') this.toggleSlow(); else if (c === 'KeyK') this.toggleMute(); else if (c === 'Minus' || c === 'NumpadSubtract') this.stepTime(-1); else if (c === 'Equal' || c === 'NumpadAdd') this.stepTime(1);
    else if (c === 'KeyC') { const i = CAMS.findIndex(x => x[0] === this.s.camera); this.setCamera(CAMS[(i + 1) % 3][0]); } else if (c === 'KeyV') this.toggle('spawn'); else if (c === 'F1') this.toggle('help'); else if (c === 'Escape' && (this.open || this.s.tool !== 'look')) { if (this.open) this.toggle(this.open, false); else this.setTool('look'); } else hit = false;
    if (hit) e.preventDefault();
  }

  // ---- painting ---------------------------------------------------------------------------------------------------------
  _paintTool() {
    const s = this.s, t = this.tool(), k = t.kinds?.find(x => x[0] === s.kinds[t.id]), p = this._power(t), v = this.powerOf(t.id), at = t.group || t.id; if (!this.pow) return;
    for (const [id, b] of this.dockB) { const on = id === at; if (b._on !== on) { b._on = on; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } }
    this.pow.hidden = this.open === 'spawn' || t.id === 'look' && !this.finding; this.pick.hidden = this.open !== 'tools'; const key = t.id + '|' + (k ? k[0] : '');
    if (this._stripKey !== key) { this._stripKey = key; this.powN.innerHTML = svg(this.iconOf(t, k?.[0])) + (k ? `<span>${esc(t.name)}</span>` : '') + `<b>${esc(k ? k[1] || k[0] : t.name)}</b>` + (t.group ? svg(I.chev) : ''); this.powN.disabled = !t.group; this.pow.dataset.cat = t.group || 'system'; this.powH.textContent = p ? '' : t.hint || ''; this.powH.hidden = !!p; this.pow.classList.toggle('hot', !!(t.danger || t.id === 'nuke')); this._fill(t); }
    this.powN.classList.toggle('open', this.open === 'tools'); this.powL.hidden = this.powI.hidden = this.powO.hidden = !p;
    if (p) { const x = powerPos(p, v); this.powL.textContent = p.label || 'Power'; if (Math.abs(+this.powI.value - x) > .02 || document.activeElement !== this.powI) this.powI.value = x; this.powI.style.setProperty('--p', x * 100 + '%'); this.powO.textContent = powerText(p, v, k?.[0]); }
    this.refreshCost();
  }
  _fill(t) { // rebuild the list only when the tool or kind changed
    if (!t.group) return; if (this._pt !== t.group) { this._pt = t.group; this.pickT.replaceChildren(...this.tools.filter(x => x.group === t.group && x.kinds).map(x => { const b = this._btn(x.icon, x.name, () => { if (this.finding) { this.find.value = ''; this.finding = false; this._pkOf = null; } this.setTool(x.id, true); this._to(this.pickK.querySelector(`[data-h="${x.id}"]`), true); }, { text: esc(x.name) }); b.removeAttribute('title'); b.dataset.t = x.id; return b; })); }
    if (this._pg !== t.group && !this.finding) { this._pg = t.group; this.pick.dataset.cat = t.group; this.pickI.innerHTML = svg(icon(t.group)); this.pickN.textContent = GROUPS.find(g => g[0] === t.group)?.[1] || ''; this.pickT.hidden = this.pickT.children.length < 3; this.pick.classList.toggle('few', this.tools.reduce((n, x) => n + (x.group === t.group ? x.kinds?.length || 1 : 0), 0) < 5); }
    for (const b of this.pickT.children) { const on = b.dataset.t === t.id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    if (this.finding) return; const kk = t.group + '|' + this.prefs.stamp; if (this._pkOf !== kk) { this._pkOf = kk; this.pickK.classList.remove('all'); this.pickK.replaceChildren(...this._sheet(t.group)); this._shelf(); this._at = null; }
    const id = t.id + (t.kinds ? ':' + this.s.kinds[t.id] : ''); for (const b of this.pickK.children) { if (!b.dataset.c) continue; const on = b.dataset.c === id; if (b._on === on) continue; b._on = on; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); if (on && !this.pick.hidden) this._to(b); }
  }
  /** Everything of a category on one sheet: first the tools without variants, then each of the others under its own heading. */
  _sheet(g) {
    const L = this.tools.filter(t => t.group === g), one = L.filter(t => !t.kinds), out = one.map(t => this._card(t, null)); for (const t of L) if (t.kinds) { const h = el('h4', '', `<b>${esc(t.name)}</b><span>${esc(t.hint || '')}</span>`); h.dataset.h = t.id; out.push(h, ...t.kinds.map(k => this._card(t, k))); } return out;
  }
  /** Scrolls the sheet only as far as needed; top: to the upper edge. */
  _to(b, top) { if (!b) return; const K = this.pickK, y = b.offsetTop - K.offsetTop; if (top || y < K.scrollTop) K.scrollTop = y - (top ? 0 : 40); else if (y + b.offsetHeight > K.scrollTop + K.clientHeight) K.scrollTop = y + b.offsetHeight - K.clientHeight + 4; }
  iconOf(t, k) { const own = t.icons?.[k]; return typeof own === 'string' && own.trim()[0] === '<' ? own : kindIcon(t.id, k) || kindIcon(t.id, '') || icon(t.icon); }
  /** One item: drawing, name, first words of its explanation, star. */
  _card(t, k, where) {
    const id = t.id + (k ? ':' + k[0] : ''), b = el('button', 'card', svg(this.iconOf(t, k?.[0])) + `<span><b>${esc(k ? k[1] || k[0] : t.name)}</b>${(q => q ? `<small>${esc(q)}</small>` : '')(where || (k ? typeof k[2] === 'string' ? k[2] : '' : t.hint))}</span>`); b.type = 'button'; b.dataset.c = id; if (k) b.dataset.k = k[0]; b.append(this._fav(id));
    b.addEventListener('click', e => { if (e.target.closest('.fav')) return this._star(b, id); this.choose(id); }); return b;
  }
  _fav(id) { const s = el('i', 'fav' + (this.prefs.has(id) ? ' is' : ''), svg(I.star)); s.title = 'Favourite'; return s; }
  _star(b, id) { this.prefs.star(id); b.querySelector('.fav').classList.toggle('is', this.prefs.has(id)); const t = this.tool(); if (!this.finding) this._pkOf = t.group + '|' + this.prefs.stamp; this._shelf(); }
  _about(t, k) { return typeof k?.[2] === 'string' && k[2] || t.hint || ''; }
  find_(id) { const [a, b] = String(id).split(':'), t = this.tools.find(t => t.id === a), k = b === undefined ? null : t?.kinds?.find(k => k[0] === b); return t && (b === undefined || k) ? [t, k] : null; }
  /** 'tool' or 'tool:kind', from a card, the shelf or a search result. */
  choose(id) { if (String(id).startsWith('ship:')) { const s = id.slice(5); if (!this.vessels.some(v => v[0] === s)) return false; if (this.finding) { this.find.value = ''; this.finding = false; this._pkOf = null; } this.ship_(s); return true; } const q = this.find_(id); if (!q) return false; const [t, k] = q; if (this.finding) { this.find.value = ''; this.finding = false; this._pkOf = null; } if (k && this.s.kinds[t.id] !== k[0]) { this.s.kinds[t.id] = k[0]; } this.setTool(t.id, this.open === 'tools' ? true : undefined); return true; }
  _shelf() { const P = this.prefs, mk = (n, L) => { const x = L.map(id => [id, id.startsWith('ship:') ? (v => v && [{ name: v[1], id: 'ship' }, null])(this.vessels.find(v => 'ship:' + v[0] === id)) : this.find_(id)]).filter(x => x[1]); if (!x.length) return []; const g = el('div', '', `<span>${n}</span>`); for (const [id, [t, k]] of x) { const b = this._btn(null, k ? k[1] : t.name, () => this.choose(id)); b.innerHTML = svg(t.id === 'ship' ? I.ship : this.iconOf(t, k?.[0])); b.dataset.c = id; g.append(b); } return [g]; }; this.shelf.replaceChildren(...mk('Favourites', P.favs.slice(0, 10)), ...mk('Last used', P.recent.filter(r => !P.favs.includes(r)).slice(0, 8))); this.shelf.hidden = !this.shelf.children.length; }
  search() { if (!this.tool().group) { this.s.tool = this.tools.find(t => t.group)?.id || this.s.tool; this.setTool(this.s.tool); } this.toggle('tools', true); this.find.focus(); this.find.select(); }
  _search() {
    const q = this.find.value.trim().toLowerCase(), was = this.finding; this.finding = !!q; if (!q) { if (was) { this._pkOf = null; this._fill(this.tool()); } return; } const L = [], W = q.split(/\s+/);
    for (const t of this.tools) for (const k of t.kinds || [null]) { const n = String(k ? k[1] || k[0] : t.name).toLowerCase(), g = GROUPS.find(g => g[0] === t.group)?.[1] || '', all = `${n} ${t.name} ${g} ${k?.[0] || ''} ${this._about(t, k)}`.toLowerCase(); if (W.every(w => all.includes(w))) L.push([n.startsWith(q) ? 0 : n.includes(q) ? 1 : 2, t, k, g + (k && t.name !== g ? ' · ' + t.name : '')]); }
    for (const v of this.vessels) { const n = String(v[1]).toLowerCase(), all = `${n} ${v[0]} ship ships vessel ${v[2]}`.toLowerCase(); if (W.every(w => all.includes(w))) L.push([n.startsWith(q) ? 0 : n.includes(q) ? 1 : 3, null, v]); }
    L.sort((a, b) => a[0] - b[0]); this._pkOf = this._pg = null; this.pick.dataset.cat = 'system'; this.pickI.innerHTML = svg(I.find); this.pickN.textContent = L.length === 1 ? '1 result' : L.length + ' results'; this.pick.classList.remove('few'); this.pickK.scrollTop = 0; this.pickK.classList.add('all'); this.pickK.replaceChildren(...(L.length ? L.map(x => x[1] ? this._card(x[1], x[2], x[3]) : this._shipCard(x[2], 'Ships')) : [el('em', '', 'Nothing by that name')])); this._describe(!L.length ? '' : L[0][1] ? L[0][1].id + (L[0][2] ? ':' + L[0][2][0] : '') : 'ship:' + L[0][2][0]);
  }
  _describe(c) { if (c?.startsWith?.('ship:')) { this.pickD.textContent = this.vessels.find(v => 'ship:' + v[0] === c)?.[2] || ''; return; } const t = this.tool(), q = c === undefined ? [t, t.kinds?.find(x => x[0] === this.s.kinds[t.id])] : this.find_(c); this.pickD.textContent = q ? this._about(...q) : ''; }
  _paintWaves() { const w = this.s.waves; for (const k of ['height', 'length', 'chop']) this.vS[k].set(+(+w[k]).toFixed(2)); this.vS.dir.set(Math.round(deg(w.dir ?? this.s.windDir ?? .6) / 5) * 5 % 360); this.vS.dir.classList.toggle('auto', w.dir == null); this.bWaves.hidden = Object.keys(WAVES).every(k => w[k] === WAVES[k]); }
  _paintSim() { const p = this.s.paused; if (this._pp !== p) { this._pp = p; this.bPause.innerHTML = svg(p ? I.play : I.pause); this.bPause.title = (p ? 'Resume' : 'Pause') + ' (Space)'; this.bPause.setAttribute('aria-label', p ? 'Resume' : 'Pause'); this.bPause.classList.toggle('on', p); } const v = this.s.timeScale; this.bSlow.classList.toggle('on', v < 1); if (this._tv !== v) { this._tv = v; const x = powerPos(TIME, v); if (Math.abs(+this.tS.value - x) > .036 || document.activeElement !== this.tS) this.tS.value = x; this.tS.style.setProperty('--p', x * 100 + '%'); this.tV.textContent = +v.toFixed(2) + '×'; this.tV.classList.toggle('far', v !== 1); } }
  _paintCam() { for (const [id, b] of this.bCam) b.classList.toggle('on', id === this.s.camera); }
  _paintStart() { const q = this.s.start; if (!q) return; for (const [id, b] of this.sV) { b.classList.toggle('on', id === q.kind); b.setAttribute('aria-pressed', id === q.kind); } for (const [p, b] of this.sP) b.classList.toggle('on', Object.keys(p.values).every(k => Math.abs(p.values[k] - q[k]) < .011)); this.sT.set(q.timeOfDay); }
  _paintWeather() { for (const k in this.wS) if (Number.isFinite(this.s.weather[k])) this.wS[k].set(+(+this.s.weather[k]).toFixed(2)); this._paintPreset(); }
  _paintPreset() { const w = this.s.weather; for (const [p, b] of this.pre) b.classList.toggle('on', Object.keys(p.values).every(k => Math.abs(p.values[k] - w[k]) < .011)); }
  _paintSettings() { const g = this.s.settings; this.qSeg.set(g.quality); for (const k in this.fSeg) this.fSeg[k].set(g[k] ?? 'off'); for (const k in this.gS) if (Number.isFinite(g[k])) this.gS[k].set(g[k]); const vo = g.muted ? 0 : g.volume; if (this._vo !== vo) { this._vo = vo; if (+this.vol.value !== vo) this.vol.value = vo; this.vol.style.setProperty('--p', vo * 100 + '%'); this.volRow.querySelector('output').textContent = g.muted ? 'Off' : Math.round(vo * 100) + '%'; } if (this._mu !== g.muted) { this._mu = g.muted; this.bMute.innerHTML = svg(g.muted ? I.mute : I.sound); this.bMute.setAttribute('aria-label', g.muted ? 'Sound off' : 'Sound on'); } this.root.classList.toggle('flat', g.quality === 'medium'); }
  _text(node, key, v) { if (this._t[key] !== v) { this._t[key] = v; node.innerHTML = v; } }

  // Merge a partial state. Cheap to call every frame with fresh objects.
  setState(p) {
    const s = this.s;
    if (p.loading !== undefined) { this._load(p.loading); if (p.loading === null) this.live.ready(); }
    if (p.fps !== undefined) { const f = Math.round(p.fps); this._text(this.fps, 'fps', f + ' fps'); }
    if (p.tool !== undefined && p.tool !== s.tool) { s.tool = p.tool; this._paintTool(); }
    if (p.powers) { s.powers = { ...s.powers, ...p.powers }; this._paintTool(); } if (p.kinds) { s.kinds = { ...s.kinds, ...p.kinds }; this._paintTool(); } if (p.windDir !== undefined && p.windDir !== s.windDir) { s.windDir = p.windDir; this._paintWaves(); } if (p.waves) { s.waves = { ...s.waves, ...p.waves }; this._paintWaves(); }
    if ((p.paused !== undefined && p.paused !== s.paused) || (p.timeScale !== undefined && p.timeScale !== s.timeScale)) { s.paused = p.paused ?? s.paused; s.timeScale = p.timeScale ?? s.timeScale; this._paintSim(); }
    if (p.camera !== undefined && p.camera !== s.camera) { s.camera = p.camera; this._paintCam(); }
    if (p.weather) { let c = false; for (const k in p.weather) if (s.weather[k] !== p.weather[k]) { s.weather[k] = p.weather[k]; c = true; } if (c) this._paintWeather(); }
    if (p.start) { s.start = p.start; this._paintStart(); }
    if (p.features) this.setFeatures(p.features);
    if (p.settings) { let c = false; for (const k in p.settings) if (s.settings[k] !== p.settings[k]) { s.settings[k] = p.settings[k]; c = true; } if (c) this._paintSettings(); }
    if (p.crosshair !== undefined && p.crosshair !== s.crosshair) { s.crosshair = p.crosshair; this.cross.hidden = !p.crosshair; }
    if (p.vessel !== undefined) { s.vessel = p.vessel; this._vessel(p.vessel); }
    if (p.driving !== undefined) { s.driving = p.driving; this._driving(p.driving); }
  }
  _load(l) {
    if (!l) { this._loading = false; if (this.ld) { const e = this.ld; this.ld = null; e.classList.add('out'); setTimeout(() => e.remove(), 750); } return; } this._loading = true;
    if (!this.ld) { this.ld = el('div', 'dw-load', '<h1>Deepwater</h1><div class="t" role="progressbar" aria-label="Loading"><i></i></div><p></p>'); this.root.append(this.ld); }
    this.ld.querySelector('i').style.transform = `scaleX(${Math.min(1, Math.max(0, l.progress || 0))})`; this.ld.querySelector('p').textContent = l.label || '';
  }
  _driving(d) {
    const hide = !d || this.mpLock === 'survivor' || this.mpLock === 'spectator';
    if (this.drv.hidden !== hide) this.drv.hidden = hide; if (hide) return; const kn = Math.abs((d.speed || 0) * 1.94384); this._text(this.dSv, 'ds', kn < 9.95 ? kn.toFixed(1) : String(Math.round(kn)));
    this._text(this.dH, 'dh', d.heading === undefined ? '' : String(Math.round(((d.heading % 360) + 360) % 360) % 360).padStart(3, '0') + '°'); const t = Math.round((d.throttle || 0) * 50) / 50, r = Math.round((d.rudder || 0) * 50) / 50;
    if (this._t.th !== t) { this._t.th = t; this.dT.classList.toggle('rev', t < 0); this._thr(t); }
    if (this._t.ru !== r) { this._t.ru = r; this.dR.style.transform = `translateX(${r * 48}px)`; }
  }
  _thr(t) { const i = this.dTi.style; i.transform = 'none'; i.top = (t >= 0 ? (1 - t) * 66.67 : 66.67) + '%'; i.height = (t >= 0 ? t * 66.67 : -t * 33.33) + '%'; }
  _vessel(v) {
    const hide = !v || this.mpLock === 'survivor' || this.mpLock === 'spectator';
    if (this.ship.hidden !== hide) this.ship.hidden = hide; if (!v) { this._diaKey = ''; return; } if (hide) return; const deg = a => `${Math.abs(a || 0).toFixed(1)}<small>°</small>`, w = v.water || 0;
    this._text(this.shName, 'n', String(v.name || v.kind || '').replace(/[<&]/g, '')); if (this._t.state !== v.state || this._t.lv !== v.level) { this._t.state = v.state; this._t.lv = v.level; this.shState.textContent = v.state || ''; this.shState.className = 'dw-state' + (v.level === 2 ? ' bad' : v.level === 1 ? ' warn' : ''); }
    this._text(this.st.speed, 's', `${Math.abs((v.speed || 0) * 1.94384).toFixed(1)}<small>kn</small>`); const sd = (a, p, q) => Math.abs(a || 0) < .05 ? '' : `<small>${a > 0 ? p : q}</small>`; this._text(this.st.list, 'l', deg(v.list) + sd(v.list, 'stbd', 'port')); this._text(this.st.trim, 't', deg(v.trim) + sd(v.trim, 'bow', 'stern')); this._text(this.st.water, 'w', (w < 1000 ? Math.round(w).toLocaleString('en-US') : (w / 1000).toFixed(1) + 'k') + '<small>t</small>');
    const now = performance.now(), R = this.rest ||= new Remains(), e = this.live?.G?.vessels.find(e => e.vessel.id === v.id); if (e) R.update(e); if (now - this._diaAt < 160 && this._diaId === v.id) return; let k = v.id + '|' + R.stamp + '|'; const r = v.rooms || [], q = v.stress || []; for (let i = 0; i < r.length; i++) k += String.fromCharCode(48 + Math.round((r[i].fill || 0) * 50) + (r[i].breached ? 100 : 0)); k += '|'; for (let i = 0; i < q.length; i++) k += String.fromCharCode(48 + Math.round(Math.min(q[i], 1.5) * 50)); if (k === this._diaKey) return; this._diaKey = k; this._diaAt = now; this._diaId = v.id; this._diagram(v);
  }
  // rooms: x 0 stern..1 bow, y 0 keel..1 top, w,h normalised, fill 0..1. stress: samples stern..bow, 1 = failure.
  _diagram(v) {
    const W = 340, H = 168, k = Math.min(window.devicePixelRatio || 1, 2), c = this.cv; if (c.width !== W * k) { c.width = W * k; c.height = H * k; } const g = c.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H);
    // her own side view, to scale; rooms, water and breaks lie in it where they are in the ship
    const hh = 94, e = this.live?.G?.vessels.find(e => e.vessel.id === v.id), kind = e ? e.kind === 'iceberg' ? 'iceberg:' + e.bp?.seed : e.kind : null, o = HULLS[kind], L = o?.L || 100, top = o && v.waterline ? o.D / v.waterline : 30, all = o ? Math.max(o.H, top) : top, m = Math.min((W - 2) / L, (hh - 3) / all), x0 = (W - L * m) / 2, x1 = x0 + L * m, y1 = hh, X = x => x0 + x * (x1 - x0), Y = y => y1 - y * top * m;
    if (o) { const s = 4, pic = sideView(this.live.G, kind, o.D, W * s, Math.round(W * s * all / L), () => { this._diaKey = ''; this._diaAt = 0; }); if (pic) { g.save(); g.shadowColor = 'rgba(190,232,242,.75)'; g.shadowBlur = 2 * k; g.imageSmoothingQuality = 'high'; const ph = L * m * pic.height / pic.width, M = this.rest?.of === e && this.rest.mask; let from = pic; if (M) { const c = this.cut ||= document.createElement('canvas'); if (c.pic !== pic || c.stamp !== this.rest.stamp) { c.pic = pic; c.stamp = this.rest.stamp; c.width = pic.width; c.height = pic.height; const q = c.getContext('2d'); q.drawImage(pic, 0, 0); q.globalCompositeOperation = 'destination-out'; const mh = pic.width / L * e.bp.ny * e.bp.cell; q.drawImage(M, 0, pic.height - mh, pic.width, mh); } from = c; } g.drawImage(from, x0, y1 - ph, L * m, ph); g.restore(); } }
    if (v.waterline !== undefined) { g.strokeStyle = 'rgba(79,209,224,.85)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(0, Y(v.waterline)); g.lineTo(W, Y(v.waterline)); g.stroke(); g.setLineDash([]); }
    for (const r of v.rooms || []) { const a = X(r.x) + .5, b = Y(r.y + r.h) + .5, w = Math.max(r.w * (x1 - x0) - 1, 1), h = Math.max(r.h * top * m - 1, 1), f = Math.min(Math.max(r.fill || 0, 0), 1); if (f > .01) { g.fillStyle = f > .97 ? 'rgba(30,140,205,.88)' : 'rgba(79,209,224,.85)'; g.fillRect(a, b + h * (1 - f), w, h * f); } if (f > .01 || r.breached) { g.strokeStyle = r.breached ? '#ff7a6b' : 'rgba(220,246,252,.7)'; g.lineWidth = r.breached ? 1.5 : 1; g.strokeRect(a, b, w, h); } }
    if (this.rest?.of === e && e) { g.strokeStyle = '#ff7a6b'; g.lineWidth = 2; for (const b of this.rest.breaks) { g.beginPath(); const x = X(b); g.moveTo(x, 0); for (let i = 1; i < 9; i++) g.lineTo(x + (i % 2 ? 3 : -3), i * hh / 8); g.stroke(); } }
    // hull stress along the same axis
    const t = 118, b = H - 3, S = q => b - Math.min(Math.max(q, 0), 1.15) / 1.15 * (b - t), q = v.stress || []; let mx = 0; for (const s of q) mx = Math.max(mx, s); g.font = '500 12px "Segoe UI Variable Text","Segoe UI",sans-serif'; g.fillStyle = 'rgba(232,242,246,.8)'; g.textBaseline = 'alphabetic'; g.fillText('Hull stress', 0, 111); const col = mx > .85 ? '#ff7a6b' : mx > .55 ? '#ffc163' : '#eaf5f8'; g.textAlign = 'right'; g.fillStyle = col; g.fillText(q.length ? Math.round(mx * 100) + '% of strength' : 'No data', W, 111); g.textAlign = 'left';
    g.strokeStyle = 'rgba(255,122,107,.6)'; g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x0, S(1)); g.lineTo(x1, S(1)); g.stroke(); g.setLineDash([]); g.strokeStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.moveTo(x0, b + .5); g.lineTo(x1, b + .5); g.stroke();
    if (q.length > 1) { g.beginPath(); q.forEach((s, i) => { const x = X(i / (q.length - 1)); i ? g.lineTo(x, S(s)) : g.moveTo(x, S(s)); }); g.strokeStyle = col; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke(); g.lineTo(x1, b); g.lineTo(x0, b); g.closePath(); g.globalAlpha = .15; g.fillStyle = col; g.fill(); g.globalAlpha = 1; }
  }
  dispose() { if (this._kd) window.removeEventListener('keydown', this._kd); window.removeEventListener('pointerdown', this._out); removeEventListener('pointermove', this._gm, true); removeEventListener('pointerup', this._gu, true); window.removeEventListener('resize', this._rs); if (this._kc) window.removeEventListener('keydown', this._kc, true); this.live.dispose(); clearTimeout(this._tt); this.root.remove(); }
}
