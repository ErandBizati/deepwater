// Registry of visible models. paint: [boot-top height, line lo, line hi (sheer coordinate), weathering 0..1]; spin: [x,y,z, 0 = about x, 1 = about y] by motion id.
import { hex } from './mesher.js';
import { buildLiner } from './liner.js';
import { buildFreighter, buildTug, buildBarge } from './freighter.js';
import { buildSpeedboat } from './speedboat.js';
import { SHAPES } from './hull.js';
import { furnish, styleOf } from './furnish.js';
import { outfit } from './outfit.js';
import { gear } from './gear.js';
export const MODELS = {
  liner: { build: buildLiner, name: ['TITANIC', 'TITANIC|LIVERPOOL'], paint: [10.95, 98, 99, .22], rust: [22.4, 9.4, 120.8, 15.2], boot: hex(0x74261c), line: hex(0xc89a3c), rpm: 7, spin: [null, [-122.4, 3.7, 0, 0], [-113.2, 4.1, -7.2, 0], [-113.2, 4.1, 7.2, 0], null, [-124.9, 0, 0, 1]] },
  freighter: { build: buildFreighter, name: ['CORAL TRADER', 'CORAL TRADER|MAJURO', 'bold 100px Arial, sans-serif'], paint: [7.9, 8.02, 8.22, .6], rust: [11.62, 7.3, 61.7, 10.3], boot: hex(0x7c2418), line: [.72, .72, .68], rpm: 10, spin: [null, [-61.4, 3.1, 0, 0], null, null, null, [-64.6, 0, 0, 1]] },
  tug: { build: buildTug, name: ['BRUTUS', 'BRUTUS|PORT HARBOUR', 'bold 110px Arial, sans-serif'], paint: [3.25, 3.36, 3.46, .5], rust: [4.75, 3.7, 0, 0], boot: hex(0x7c2418), line: [.75, .74, .68], rpm: 16, spin: [null, [-11.2, 1.25, -1.9, 0], [-11.2, 1.25, 1.9, 0], null, null, [-12.3, 0, 0, 1]] },
  barge: { build: buildBarge, paint: [2.5, 98, 99, 1], rust: [4.2, 5.3, 0, 0], boot: hex(0x4a2018), rpm: 0 },
  speedboat: { build: buildSpeedboat, name: ['Tidebreaker', 'Tidebreaker', 'italic bold 120px Georgia, serif'], paint: [-9, 98, 99, 0], rpm: 60, spin: [null, null, null, null, [.10, 1.68, 0, 0], null, [-4.42, 0, -.48, 1], [-4.42, 0, .48, 1]] },
};
// Newer ships register themselves: src/ship/<kind>.js exports `MODEL = { build(m, bp), name?, paint, boot, line, rpm, spin, shape?, interior? }`.
// shape = { hb(x, y), region(x, y, z), D } (same as hull.js SHAPES): used for dry volumes, the inside test and generated interiors. Missing or broken files are skipped.
const NEW = { carrier: () => import('./carrier.js'), destroyer: () => import('./destroyer.js'), tanker: () => import('./tanker.js'), rig: () => import('./rig.js'), cruise: () => import('./cruise.js'), submarine: () => import('./submarine.js'), battleship: () => import('./battleship.js'), sailship: () => import('./sailship.js'), trawler: () => import('./trawler.js'), galleon: () => import('./galleon.js'), sloop: () => import('./sloop.js'), skiff: () => import('./skiff.js'), mothership: () => import('./mothership.js') };
await Promise.all(Object.entries(NEW).map(async ([kind, load]) => { try { const f = await load(); if (f.MODEL) { MODELS[kind] = f.MODEL; const s = f.MODEL.shape || f.SHAPE; if (s && !SHAPES[kind]) SHAPES[kind] = s; } } catch (e) { if (!/fetch|find|resolve|load/i.test(String(e.message))) console.warn('ship model ' + kind + ' skipped: ' + e.message); } }));
for (const k of ['liner', 'battleship', 'trawler', 'barge']) if (MODELS[k]) MODELS[k].riveted = true; // the others are welded
for (const d of Object.values(MODELS)) { const b = d.build; d.build = (m, bp) => { if (!m.baked) m.fits = []; b(m, bp); if (bp?.origin) { const L = m.layer; m.layer = 0; m.bend = null; m.move = 0; m.rm = -1; gear(m, bp); m.layer = L; } if (bp?.rooms?.length) { const L = m.layer; m.layer = 1; m.bend = null; m.move = 0; m.rm = -1; furnish(m, bp); outfit(m, bp, styleOf(bp.kind).old); m.layer = L; } }; } // rooms the plan left empty get their furniture last, round what is already drawn
