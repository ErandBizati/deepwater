// Deck aircraft of a carrier, the part that needs no three.js: made in the worker with the ship (warmWorker.js), or at once when a carrier was not prepared.
import { Coarse } from './mesher.js';
import { DRAW } from './deckAircraft.js';
import { MAT } from './bpkit.js';
/** Geometry of all parked aircraft in ship axes, their voxels and the deck cells that carry them. Plain arrays. */
export function airTables(bp) {
  let g; const m = new Coarse(32000), at = [0], lo = [], gl = [0], draw = a => { m.push(a.pos[0], a.pos[1], a.pos[2], a.yaw); DRAW[a.model](m); m.pop(); };
  m.low = false; for (const a of bp.aircraft) { draw(a); at.push(m.ni[0]); gl.push(m.ni[2]); } m.low = 2; lo.push(m.ni[0]); for (const a of bp.aircraft) { draw(a); lo.push(m.ni[0]); } // lo: the light version, for a distance and for the shadow map; its panes are not used
  const f = m.finish(bp), c = bp.cell, O = bp.origin, cell = (x, y, z) => { const i = Math.floor((x - O[0]) / c), j = Math.floor((y - O[1]) / c), k = Math.floor((z - O[2]) / c); return i < 0 || j < 0 || k < 0 || i >= bp.nx || j >= bp.ny || k >= bp.nz ? -1 : i + bp.nx * (j + bp.ny * k); };
  g = { index: f.index, at, lo, gl, glass: f.glass, raw: { position: f.position, normal: f.normal, uv: f.uv, color: f.color, info: f.info, room: f.room }, of: new Map() };
  g.air = bp.aircraft.map((a, i) => { const own = new Set(), sup = new Set(), co = Math.cos(a.yaw), si = Math.sin(a.yaw);
    for (let d = -a.half; d <= a.half; d += .8) for (const y of [.6, 1.9]) { const v = cell(a.pos[0] + co * d, a.pos[1] + y, a.pos[2] - si * d); if (v >= 0 && bp.mat[v] === MAT.CARGO && !g.of.has(v)) { own.add(v); g.of.set(v, i); } }
    for (const d of [-3, 0, 4.5]) for (const s of [-1.4, 1.4]) { let v = cell(a.pos[0] + co * d + si * s, a.pos[1] - .3, a.pos[2] - si * d + co * s); for (let t = 0; t < 2 && v >= 0 && !bp.mat[v]; t++) v -= bp.nx; if (v >= 0 && bp.mat[v]) sup.add(v); }
    return { own: Int32Array.from(own), sup: Int32Array.from(sup), slack: .30 + .16 * ((i * 7 % 11) / 11), sill: bp.explosive ? bp.explosive.findIndex(e => e.name === 'Fuelled aircraft' && Math.abs(e.pos[0] - a.pos[0]) + Math.abs(e.pos[2] - a.pos[2]) < .1) : -1 }; });
  return g;
}

