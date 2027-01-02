// Aircraft parked on a flight deck. Parked: drawn here with the ship's own material, one draw per piece of ship. Loose: a prop (kinds in sim/props.js,
// drawn by debrisView.js) with the same mesh, so the swap cannot be seen. No three import: the models also feed debrisView and node tests.
import { M } from './mesher.js';
import { fighter, helicopter, radarPlane } from './shipkit.js';
export const DRAW = { jet: m => fighter(m, 0, 0, 0, 0, {}), jetopen: m => fighter(m, 0, 0, 0, 0, { open: 1, arm: 1 }), heli: m => helicopter(m, 0, 0, 0, 0), awacs: m => radarPlane(m, 0, 0, 0, 0) };
export const MID = { jet: [-.1, 2.385, 0], jetopen: [-.1, 2.385, 0], heli: [-3.6, 2.905, 0], awacs: [-.7, 2.85, 0] }; // centre of the bounding box above the wheels: origin of the loose model
const MAP = { [M.PAINT]: 0, [M.GEL]: 0, [M.RUBBER]: 10, [M.WIRE]: 16 }; // ship surface ids -> object surface ids
const loose = k => m => { const c = MID[k]; if (m.low) m.low = 2; DRAW[k](m); for (let i = 0; i < m.nv; i++) { for (let a = 0; a < 3; a++) m.pos[i * 3 + a] -= c[a]; m.info[i * 4] = MAP[m.info[i * 4]] ?? 0; m.info[i * 4 + 1] = 1; m.info[i * 4 + 2] = 14; } };
export const AIRCRAFT_MODELS = { jet: loose('jet'), jetopen: loose('jetopen'), heli: loose('heli'), awacs: loose('awacs') };
