// Voxel blueprints (DESIGN.md format). Pure JS: runs in node and in the browser. Shapes come from hull.js, so voxels and meshes agree.
// Conventions beyond DESIGN.md: `strength` = ultimate stress of the primary structure in Pa; every enclosed cell (solid or room) displaces
// water; `mass` is 1025 * enclosed voxel volume below `draft`, com x/z sits over the centre of buoyancy so she floats level;
// `gm` (m) is the computed metacentric height. rooms carry `deck`/`comp` and vents carry an approximate `x,z` as extras.
import { T, F, G, P, S, icebergSdf } from './hull.js';
import { MAT, build, weld } from './bpkit.js';
import { carrier } from './carrier.js';
import { tanker } from './tanker.js';
import { rig } from './rig.js';
import { destroyer } from './destroyer.js';
import { cruise } from './cruise.js';
import { submarine } from './submarine.js';
import { battleship } from './battleship.js';
import { trawler } from './trawler.js';
import { sailship } from './sailship.js';
import { galleon, sloop } from './pirateSail.js';
import { skiff } from './skiff.js';
import { mothership } from './mothership.js';
export { MAT };
const RHO = 1025;

/* ---------------------------------------------------------------------------------------------------------------- liner */
export function liner() {
  const Y = T.Y, L = ['tank', 'orlop', 'G', 'F', 'E', 'D', 'C', 'B', 'A', 'boat', 'house'], YL = L.map(n => Y[n]);
  const comp = x => { let c = 0; while (c < 15 && x < T.bulk[c]) c++; return c; };                 // 0 forepeak .. 15 aft peak
  const mach = c => c >= 4 && c <= 12;                                                            // tall machinery spaces, tank top to F deck
  const bi = T.bulk.map(x => Math.floor(x + 136)), topY = T.bulkTop.map(d => Y[d]);
  const level = (x, y) => { const s = T.sheer(x); let l = 0; while (l < 10 && y >= Math.round(YL[l + 1] + s * T.ramp(YL[l + 1]))) l++; return l; };
  const boilers = [];                                                                             // 24 double ended + 5 single ended
  for (let c = 4; c <= 9; c++) { const a = T.bulk[c - 1], b = T.bulk[c], m = (a + b) / 2; if (c === 9) { for (const z of [-9.6, -4.8, 0, 4.8, 9.6]) boilers.push([m, z, 1.8]); } else for (const dx of c === 4 ? [-0.2] : [0]) for (const z of c === 4 ? [-7.4, -2.5, 2.5, 7.4] : [-9.8, -4.9, 0, 4.9, 9.8]) boilers.push([m + dx, z, 3.1]); }
  const S1 = c => c >= 4 && c <= 9;
  const vents = [], bx = c => (c === 0 ? 126 : c === 15 ? -118 : (T.bulk[c - 1] + T.bulk[c]) / 2);
  for (let c = 0; c < 16; c++) {
    const x = bx(c);
    if (mach(c)) { for (const sd of 'ps') vents.push([`${c}m`, `${c}.3${sd}`, 1.2, 11, x, 0]); } else { vents.push([`${c}.0`, `${c}.1`, 2, 5, x, 0], [`${c}.1`, `${c}.2`, 2.5, 8, x, 0]); for (const sd of 'ps') vents.push([`${c}.2`, `${c}.3${sd}`, 1.6, 11, x, 0]); }
    for (const l of [3, 4, 5]) vents.push([`${c}.${l}p`, `${c}.${l}s`, l === 4 ? 5 : 3, YL[l], x, 0]);           // cross passages
    for (const sd of 'ps') { const z = sd === 's' ? 5 : -5; vents.push([`${c}.3${sd}`, `${c}.4${sd}`, 2.2, 14, x, z], [`${c}.4${sd}`, `${c}.5${sd}`, 2.2, 17, x, z]); }
    if (c < 15) for (const l of [4, 5]) if (YL[l] >= topY[c]) for (const sd of 'ps') vents.push([`${c}.${l}${sd}`, `${c + 1}.${l}${sd}`, 4.5, YL[l] + 0.1, T.bulk[c], sd === 's' ? 5 : -5]); // over the bulkhead tops
  }
  const seg = x => x > T.fc ? 'fo' : x < T.poop ? 'po' : 'm' + Math.min(8, Math.max(0, Math.floor((85 - x) / 20.3)));
  for (const l of [6, 7, 8]) for (let g = 0; g < 8; g++) vents.push([`${l}m${g}`, `${l}m${g + 1}`, 6, YL[l] + 0.1, 85 - 20.3 * (g + 1), 0]);
  for (let g = 0; g < 9; g++) { const x = 75 - 20.3 * g; vents.push([`6m${g}`, `7m${g}`, 3.5, Y.B, x, 0], [`7m${g}`, `8m${g}`, 3.5, Y.A, x, 0]); for (const l of [6, 7, 8]) vents.push([`${l}m${g}`, -1, l === 6 ? 0.8 : 3, YL[l] + 1.4, x, 12]); for (const sd of 'ps') vents.push([`${comp(x)}.5${sd}`, `6m${g}`, 2.5, Y.C, x, 0]); }
  vents.push(['0.5p', '6fo', 2, Y.C, 120, 0], ['0.5s', '6fo', 2, Y.C, 120, 0], ['6fo', -1, 1.5, Y.C + 0.3, 97, 0], ['15.5p', '6po', 2, Y.C, -115, 0], ['15.5s', '6po', 2, Y.C, -115, 0], ['6po', -1, 1.5, Y.C + 0.3, -105, 0]);
  for (const c of [1, 2]) for (const sd of 'ps') vents.push([`${c}.5${sd}`, -1, 1.4, Y.C + 0.6, bx(c), 0]);      // cargo hatches 2, 3
  T.houses.forEach((h, n) => { vents.push([`9h${n}`, -1, 3, Y.boat + 0.3, (h[0] + h[1]) / 2, h[2]], [`9h${n}`, `8m${Math.min(8, Math.max(0, Math.floor((85 - (h[0] + h[1]) / 2) / 20.3)))}`, 2.5, Y.boat, (h[0] + h[1]) / 2, 0]); });
  const lights = []; for (const x of [70, 40, 5, -30, -65]) for (const z of [-13, 13]) lights.push({ pos: [x, 28.2, z], color: [1, .78, .48] });
  lights.push({ pos: [108.5, 47, 0], color: [1, .95, .85] }, { pos: [74, 33.5, -13.6], color: [1, .08, .04] }, { pos: [74, 33.5, 13.6], color: [.05, 1, .25] }, { pos: [-134, 26, 0], color: [1, .9, .75] });
  const bp = build({
    name: 'RMS Titanic', kind: 'liner', cell: 1, dims: [272, 58, 31], origin: [-136, 0, -15.5], region: T.region, draft: T.draft, comY: 9.6, strength: 3.6e8, maxSpeed: 11.8,
    solid(x, y, z, i, j, k, r) {
      const s = T.sheer(x), az = Math.abs(z);
      if (j === 0 && az < 1.6) return MAT.KEEL; if (j <= 1) return j === 0 ? MAT.HULL : MAT.DECK;
      const c = comp(x), l = level(x, y);
      if (l < 10) { const top = Math.round(YL[l + 1] + s * T.ramp(YL[l + 1])); if (j === top - 1 && !(mach(c) && l < 2)) { if (l + 1 >= 6 || az < T.hb(x, y)) return r === 2 && l >= 9 ? MAT.SUPER : MAT.DECK; } }
      for (let b = 0; b < 15; b++) if (bi[b] === i && y < YL[6] + s) return MAT.BULKHEAD;
      if (l >= 3 && l <= 5 && k === 15) return MAT.BULKHEAD;
      if (l >= 6 && l <= 8 && x < 85 && x > -98) { const g = (85 - x) / 20.3; if (Math.floor(g) !== Math.floor(g - 1 / 20.3) && g > 1 && g < 9) return MAT.SUPER; }
      if (S1(c)) for (const b of boilers) if (Math.abs(x - b[0]) < b[2] && Math.hypot(z - b[1], y - 4.6) < 2.4) return MAT.MACHINE;
      if (c === 10 && y < 10.5 && az > 2.6 && az < 7.4 && x < T.bulk[9] - 3 && x > T.bulk[10] + 3 && (Math.floor(x / 2) % 2 || y < 4)) return MAT.MACHINE;
      if (c === 11 && y < 8 && az < 3 && x < T.bulk[10] - 4 && x > T.bulk[11] + 5) return MAT.MACHINE;
      return 0;
    },
    room(x, y, z) { const c = comp(x), l = level(x, y); if (l >= 9) { const h = T.houses.findIndex(b => x > b[0] && x < b[1]); return `9h${h}`; } if (l >= 6) return l + seg(x); if (l >= 3) return `${c}.${l}${z > 0 ? 's' : 'p'}`; return mach(c) ? `${c}m` : `${c}.${l}`; },
    meta(key) {
      let m; if (m = key.match(/^(\d+)m$/)) { const c = +m[1]; return { name: T.comp[c], permeability: c < 10 ? 0.82 : 0.85, deck: 'Tank top', comp: c }; }
      if (m = key.match(/^(\d+)\.(\d)([ps]?)$/)) { const c = +m[1], l = +m[2]; return { name: `${['Lower hold', 'Orlop', 'G deck', 'F deck', 'E deck', 'D deck'][l]} ${c + 1}${m[3] ? (m[3] === 'p' ? ' port' : ' starboard') : ''}`, permeability: l < 3 ? 0.65 : 0.92, deck: ['Hold', 'Orlop', 'G', 'F', 'E', 'D'][l], comp: c }; }
      if (m = key.match(/^9h(.+)$/)) return { name: ['Bridge and officers', 'First class entrance', 'Lounge and gymnasium', 'Reading room', 'Aft entrance', 'Smoke room'][+m[1]] || 'Boat deck house', permeability: 0.95, deck: 'Boat', comp: -1 };
      const l = +key[0]; return { name: `${['C', 'B', 'A'][l - 6]} deck ${key.slice(1) === 'fo' ? 'forecastle' : key.slice(1) === 'po' ? 'poop' : 'section ' + (+key[2] + 1)}`, permeability: 0.95, deck: ['C', 'B', 'A'][l - 6], comp: -1 };
    },
    vents, lights,
    extra(put) {
      for (const fx of T.funnelX) for (let y = 29; y < 54; y++) for (let a = 0; a < 40; a++) { const h = a / 40 * 6.283; put(fx - (y - 29) * T.rake + Math.cos(h) * 3.2, y + .5, Math.sin(h) * 2.5, MAT.FUNNEL); }
      for (const mx of T.mastX) for (let y = 20; y < 58; y++) put(mx - (y - 20) * T.rake * 0.9, y + .5, 0, MAT.SUPER);
      for (let y = 1; y < 12; y++) for (let x = -130; x < -124; x++) if (x > -131 + (y > 8 ? 1.5 : 0)) put(x + .5, y + .5, 0, MAT.KEEL);
      for (const z of [-7.2, 7.2]) for (let x = -112; x < -96; x++) for (let d = 7.2; d > 0; d--) if (T.hb(x, 4) < d) put(x + .5, 4.5, Math.sign(z) * d, MAT.MACHINE);
    },
    props: [{ pos: [-122.6, 3.7, 0], radius: 2.55, maxThrust: 5.5e5 }, { pos: [-113.5, 4.1, -7.2], radius: 3.55, maxThrust: 9e5 }, { pos: [-113.5, 4.1, 7.2], radius: 3.55, maxThrust: 9e5 }],
    rudder: { pos: [-127.6, 6, 0] }, funnels: T.funnelX.map(x => ({ pos: [x - (T.funnelTop - 29) * T.rake, T.funnelTop, 0], radius: 3.3 })),
    more: { boilers },
  });
  return bp;
}

/* ---------------------------------------------------------------------------------------------------------------- freighter */
export function freighter() {
  const comp = x => { let c = 0; while (c < 7 && x < F.bulk[c]) c++; return c; };
  const names = ['Forepeak', 'Bow thruster space', 'Hold 1', 'Hold 2', 'Hold 3', 'Hold 4', 'Engine room', 'Steering gear'], bi = F.bulk.map(x => Math.floor(x + 72));
  const vents = []; for (let c = 2; c <= 5; c++) vents.push([`${c}`, -1, 1.2, 14, (F.bulk[c - 1] + F.bulk[c]) / 2, 0]);
  for (let l = 0; l < 6; l++) { vents.push([`h${l}`, -1, 1.5, 12.4 + l * 3, -46, 0]); if (l) vents.push([`h${l - 1}`, `h${l}`, 2, 12 + l * 3, -53, 0]); }
  vents.push(['6', 'h0', 2, 12, -53, 0], ['0', '0u', 1, 12, 64, 0], ['0u', -1, 1, 12.5, 57, 0], ['7', -1, 0.6, 12.3, -66, 0], ['1', -1, 0.4, 12.3, 50, 0]);
  for (let c = 2; c <= 5; c++) for (const s of 'ps') vents.push([`${c}w${s}`, -1, 0.08, 12.5, (F.bulk[c - 1] + F.bulk[c]) / 2, 0]);
  return build({
    name: 'MV Coral Trader', kind: 'freighter', cell: 1, dims: [144, 40, 25], origin: [-72, 0, -12.5], region: F.region, draft: F.draft, comY: 7.6, strength: 4.0e8, maxSpeed: 8.5, vents,
    solid(x, y, z, i, j, k, r) {
      const s = Math.round(F.sheer(x)), az = Math.abs(z), c = comp(x);
      if (j === 0) return az < 1.5 ? MAT.KEEL : MAT.HULL; if (j === 1) return MAT.DECK;
      if (r === 2) return j === 29 || (j - 11) % 3 === 0 ? MAT.DECK : 0;
      const hx = F.holds.some(h => x > h[0] && x < h[1]), hold = hx && az < 7.6;
      if (j === 11 + s && !hold) return MAT.DECK; if (j === 13 && hx) return MAT.DECK;
      if (bi.includes(i) && y < 12 + s) return MAT.BULKHEAD;
      if (c >= 2 && c <= 5 && az > 8.6 && az < 9.6 && y < 12) return MAT.BULKHEAD;               // double side
      if (y >= 12 && hx) return az > 7.6 ? MAT.HULL : 0; if (0) return MAT.HULL;                                           // hatch coaming
      if (c === 6 && y < 8 && az < 3 && x > -57 && x < -46) return MAT.MACHINE;
      if (c >= 2 && c <= 5 && y < 9 && az < 7.4 && (Math.floor((x + 200) / 6.3) + Math.floor((z + 20) / 2.5)) % 3) return MAT.CARGO;
      return 0;
    },
    room(x, y, z) { if (y > 12 && x > F.houseX[0] && x < F.houseX[1]) return 'h' + Math.min(5, Math.floor((y - 12) / 3)); const c = comp(x); if (x > F.fc && y > 12 + F.sheer(x)) return '0u'; if (c >= 2 && c <= 5 && Math.abs(z) > 9.6) return `${c}w${z > 0 ? 's' : 'p'}`; return '' + c; },
    meta(key) { if (key[0] === 'h') return { name: ['Upper deck', 'A deck', 'B deck', 'C deck', 'D deck', 'Bridge'][+key[1]] || 'House', permeability: 0.93 }; if (key === '0u') return { name: 'Forecastle store', permeability: 0.9 }; const c = +key[0]; return { name: names[c] + (key[1] === 'w' ? (key[2] === 'p' ? ' wing port' : ' wing starboard') : ''), permeability: key[1] === 'w' ? 0.95 : c >= 2 && c <= 5 ? 0.7 : 0.85, comp: c }; },
    extra(put) {
      for (const s of F.stacks) for (let a = -2.5; a <= 2.5; a++) for (let b = -.8; b <= .9; b += .8) for (let d = -.8; d <= .8; d += .8) put(s.x + a, s.y + b, s.z + d, MAT.CARGO);
      for (const cx of F.craneX) for (let y = 12; y < 28; y++) for (const a of [-.5, .5]) for (const b of [-9.6, -9]) put(cx + a, y + .5, b, MAT.SUPER);
      for (let y = 30; y < 38; y++) { put(-51, y + .5, 0, MAT.SUPER); if (y < 36) for (let a = -58; a < -54; a++) for (let b = -1.5; b < 2; b++) put(a + .5, y - 2 + .5, b, MAT.FUNNEL); }
      for (let y = 15; y < 24; y++) put(63, y + .5, 0, MAT.SUPER);
      for (let y = 1; y < 8; y++) for (let x = -67; x < -63; x++) put(x + .5, y + .5, 0, MAT.KEEL);
    },
    props: [{ pos: [-61.6, 3.1, 0], radius: 2.6, maxThrust: 7.2e5 }], rudder: { pos: [-65.2, 4, 0] }, funnels: [{ pos: [-56, 36.4, 0], radius: 1.4 }],
    lights: [{ pos: [63, 24, 0], color: [1, .95, .85] }, { pos: [-51, 38, 0], color: [1, .95, .85] }, { pos: [-47, 28.5, -10.6], color: [1, .08, .04] }, { pos: [-47, 28.5, 10.6], color: [.05, 1, .25] }, { pos: [-45, 20, -7], color: [1, .8, .5] }, { pos: [-45, 20, 7], color: [1, .8, .5] }],
  });
}

/* ---------------------------------------------------------------------------------------------------------------- tug */
export function tug() {
  const comp = x => { let c = 0; while (c < 4 && x < G.bulk[c]) c++; return c; }, names = ['Forepeak', 'Crew cabin', 'Engine room', 'Tow gear store', 'Steering flat'], bi = G.bulk.map(x => Math.floor((x + 15) * 2));
  return build({
    name: 'Harbour Tug Brutus', kind: 'tug', cell: 0.5, dims: [60, 30, 21], origin: [-15, 0, -5.25], region: G.region, draft: G.draft, comY: 3.0, strength: 4.5e8, maxSpeed: 6.8,
    solid(x, y, z, i, j, k, r) { const s = G.sheer(x), az = Math.abs(z), top = Math.round((4.6 + s) * 2);
      if (j === 0) return MAT.KEEL; if (j === top - 1 && r === 1) return MAT.DECK; if (r === 2 && (j === 14 || j === 20)) return MAT.DECK;
      if (r === 1 && j === 1) return MAT.DECK; if (r === 1 && bi.includes(i)) return MAT.BULKHEAD; if (comp(x) === 2 && y < 3 && az > .6 && az < 1.9 && x < 1.5 && x > -3.6) return MAT.MACHINE; return 0; },
    room(x, y, z) { if (y > 7.3 && G.region(x, y, z) === 2) return 'w'; if (G.region(x, y, z) === 2) return 'h'; return '' + comp(x); },
    meta(k) { return k === 'w' ? { name: 'Wheelhouse', permeability: 0.95 } : k === 'h' ? { name: 'Deckhouse', permeability: 0.92 } : { name: names[+k], permeability: +k === 2 ? 0.8 : 0.9 }; },
    vents: [['w', -1, 1, 8.2, 3, 2], ['w', 'h', .7, 7.5, 3, 0], ['h', -1, 1, 5.2, 0, 2.5], ['h', '2', 1, 5, 0, 0], ['h', '1', .8, 5, 5, 0], ['3', -1, .3, 5, -8, 0], ['4', -1, .2, 5, -12, 0], ['0', -1, .2, 6, 11, 0]],
    extra(put) { for (let y = 7.5; y < 11; y += .5) for (const z of [-1.4, 1.4]) for (const a of [0, .5]) put(-.9 + a, y + .1, z, MAT.FUNNEL); for (let y = 10.5; y < 14.8; y += .5) put(3.2, y + .1, 0, MAT.SUPER); for (let y = 5; y < 6.4; y += .5) for (const z of [-.5, 0, .5]) put(-5.4, y + .1, z, MAT.MACHINE); },
    props: [{ pos: [-11.2, 1.25, -1.9], radius: 1.1, maxThrust: 2.4e5 }, { pos: [-11.2, 1.25, 1.9], radius: 1.1, maxThrust: 2.4e5 }], rudder: { pos: [-12.6, 1.5, 0] },
    funnels: [{ pos: [-.8, 11.2, -1.4], radius: .3 }, { pos: [-.8, 11.2, 1.4], radius: .3 }],
    lights: [{ pos: [3.2, 14.6, 0], color: [1, .95, .85] }, { pos: [4, 10.6, -2.3], color: [1, .08, .04] }, { pos: [4, 10.6, 2.3], color: [.05, 1, .25] }, { pos: [-1.6, 9, 0], color: [1, .85, .6] }],
  });
}

/* ---------------------------------------------------------------------------------------------------------------- barge */
export function barge() {
  const comp = x => { let c = 0; while (c < 5 && x < P.bulk[c]) c++; return c; }, bi = P.bulk.map(x => Math.floor((x + 31.5) / .75)), vents = [];
  for (let c = 0; c < 6; c++) for (const s of 'ps') vents.push([c + s, -1, 0.05, 4.6, 28 - c * 11.2, s === 's' ? 6 : -6]);
  return build({
    name: 'Deck Barge 7', kind: 'barge', cell: 0.75, dims: [84, 14, 23], origin: [-31.5, 0, -8.625], region: P.region, draft: P.draft, comY: 3.2, strength: 3.2e8, maxSpeed: 0, vents, props: [],
    solid(x, y, z, i, j, k) { if (j === 0) return Math.abs(z) < .8 ? MAT.KEEL : MAT.HULL; if (j === 5) return MAT.DECK; if (bi.includes(i) || k === 11) return MAT.BULKHEAD; return 0; },
    room(x, y, z) { return comp(x) + (z > 0 ? 's' : 'p'); }, meta(k) { return { name: `Tank ${+k[0] + 1} ${k[1] === 'p' ? 'port' : 'starboard'}`, permeability: 0.97, comp: +k[0] }; },
    extra(put) { for (let x = -31; x < 31; x += .75) for (let z = -8; z < 8; z += .75) for (let y = 4.9; y - 4.5 < P.pile(x, z); y += .75) put(x, y, z, MAT.CARGO); for (let a = -2.6; a <= 2.7; a += .75) for (let b = -.9; b < 0; b += .75) for (let d = -.8; d <= .9; d += .75) put(-23.2 + a, 5.8 + b, -2.6 + d, MAT.CARGO); /* the container (sim/cargo.js) */ },
    lights: [{ pos: [29, 6, 0], color: [1, .9, .7] }, { pos: [-29, 6, 0], color: [1, .9, .7] }],
  });
}

/* ---------------------------------------------------------------------------------------------------------------- speedboat */
export function speedboat() {
  return build({
    name: 'Centre Console 32', kind: 'speedboat', cell: 0.25, dims: [44, 14, 15], origin: [-5.75, 0, -1.875], region: S.region, draft: S.draft, comY: 0.78, strength: 1.2e8, maxSpeed: 23,
    openTop: (x, y, z) => S.cockpit(x, z),
    solid(x, y, z, i, j, k) { if (j === 0 && Math.abs(z) < .3) return MAT.KEEL; if (j === 2 && S.cockpit(x, z)) return MAT.DECK; if (y < .75 && (i === 12 || i === 21 || i === 30)) return MAT.BULKHEAD; if (y > .75 && !S.cockpit(x, z)) return MAT.HULL; return 0; },
    room(x, y, z) { return y > .75 ? 'c' : x > 1.75 ? 'f' : x > -.5 ? 'm' : x > -2.75 ? 'e' : 'b'; },
    meta(k) { return { c: { name: 'Cockpit', permeability: 0.9, open: true }, f: { name: 'Bow locker', permeability: 0.6 }, m: { name: 'Fuel bay', permeability: 0.4 }, e: { name: 'Under-deck foam', permeability: 0.35 }, b: { name: 'Bilge', permeability: 0.85 } }[k]; },
    vents: [['c', -1, 6, 1.45, 0, 1.2], ['c', 'b', .02, .78, -3, 0], ['c', 'f', .02, .78, 2.5, 0], ['c', 'm', .01, .78, 0, 0], ['c', 'e', .01, .78, -1.5, 0]],
    extra(put) { // console, leaning post, outboards
      for (let y = .8; y < 1.9; y += .25) for (const x of [.3, .55, .8]) for (const z of [-.38, 0, .38]) put(x, y, z, MAT.SUPER);
      for (let y = .8; y < 1.6; y += .25) for (const z of [-.38, 0, .38]) put(-.75, y, z, MAT.SUPER);
      for (const z of [-.48, .48]) for (let y = .1; y < 2.0; y += .25) for (const x of [-4.95, -4.7, -4.45]) if (y > .9 || x === -4.7) put(x, y, z, MAT.MACHINE);
    },
    props: [{ pos: [-4.95, .02, -.48], radius: .2, maxThrust: 7.5e3 }, { pos: [-4.95, .02, .48], radius: .2, maxThrust: 7.5e3 }], rudder: { pos: [-4.8, .1, 0] },
    lights: [{ pos: [4.6, 1.95, -.12], color: [1, .08, .04] }, { pos: [4.6, 1.95, .12], color: [.05, 1, .25] }, { pos: [-4.1, 2.3, 1.2], color: [1, .95, .85] }],
  });
}

/* ---------------------------------------------------------------------------------------------------------------- iceberg */
export function iceberg(seed = 1) {
  const cell = 2.5, nx = 42, ny = 44, nz = 38, origin = [-52.5, 0, -47.5], sd = icebergSdf(seed), n = nx * ny * nz, mat = new Uint8Array(n), nxy = nx * ny, v = cell ** 3;
  const area = new Float64Array(ny); let cx = 0, cz = 0, tot = 0;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (sd(origin[0] + (i + .5) * cell, (j + .5) * cell, origin[2] + (k + .5) * cell) > 0) mat[i + nx * (j + ny * k)] = MAT.ICE;
  weld(mat, new Int16Array(n), nx, ny, nz, 6); for (let q = 0; q < n; q++) if (mat[q]) { area[((q / nx) | 0) % ny]++; tot++; }
  let below = 0; for (let q = 0; q < ny; q++) below += area[q] * Math.min(1, Math.max(0, 54 / cell - q)); const rho = Math.min(925, Math.max(860, below / tot * RHO)), mass = tot * v * rho; let need = mass / RHO / v, j = 0, vol = 0, my = 0; while (need > area[j]) { need -= area[j]; my += area[j] * (j + .5) * cell; j++; } const f = need / area[j], draft = (j + f) * cell; my += need * (j + f * .5) * cell; vol = mass / RHO;
  let wzz = 0, wxx = 0, cy = 0;
  for (let q = 0; q < n; q++) if (mat[q]) { const J = ((q / nx) | 0) % ny, x = origin[0] + (q % nx + .5) * cell, z = origin[2] + (((q / nxy) | 0) + .5) * cell, w = J < j ? 1 : J === j ? f : 0; cx += x * w; cz += z * w; cy += (J + .5) * cell; if (J === j) { wzz += z * z * cell * cell; wxx += x * x * cell * cell; } }
  const s = vol / v, bz = cz / s, comY = Math.min(cy / tot, my * v / vol + (wzz / vol - bz * bz * area[j] * cell * cell / vol) - 2.5); // keep it upright: at least 2.5 m of stability
  return { name: 'Iceberg', kind: 'iceberg', cell, nx, ny, nz, origin, mat, room: new Int16Array(n).fill(-1), rooms: [], vents: [], mass, draft, com: [cx / s, comY, bz], strength: 2e6, props: [], rudder: null, funnels: [], lights: [], maxSpeed: 0, displacement: vol, gm: my * v / vol + wzz / vol - comY, seed };
}
export const BLUEPRINTS = { liner, carrier, tanker, rig, destroyer, cruise, submarine, battleship, sailship, trawler, freighter, speedboat, tug, barge, iceberg, galleon, sloop, skiff, mothership };
