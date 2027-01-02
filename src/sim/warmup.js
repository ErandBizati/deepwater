// Runs a small throw-away vessel through damage, flooding, break-up and collision so the JIT has compiled the hot paths
// before play. Call once while loading (about 3 s without a blueprint on a busy machine); it touches no other state.
import { World } from './world.js';
import { breathe } from '../core/breathe.js';
function hulk() {
  const nx = 60, ny = 9, nz = 15, N = nx * ny * nz, mat = new Uint8Array(N), room = new Int16Array(N).fill(-1), rooms = [];
  for (let k = 0, v = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, v++) { mat[v] = j === 0 || j === ny - 1 || k === 0 || k === nz - 1 || i === 0 || i === nx - 1 ? 1 : i % 10 === 0 ? 3 : 0; if (!mat[v]) room[v] = Math.floor(i / 10); }
  for (let c = 0; c < 6; c++) rooms.push({ name: '', min: [c * 10 + 1, 1, 1], max: [Math.min(nx - 2, c * 10 + 9), ny - 2, nz - 2], permeability: 0.9 });
  return { name: 'warm-up', kind: 'barge', cell: 1, nx, ny, nz, origin: [-30, 0, -7.5], mat, room, rooms, vents: [], mass: 60 * 15 * 4 * 1025, draft: 4, com: [0, 3.5, 0], strength: 1, props: [{ pos: [-29, 1, 0], radius: 1, maxThrust: 3e5 }], rudder: { pos: [-29, 1, 0] }, funnels: [], lights: [], maxSpeed: 8 };
}
export function warmUp(blueprint) { for (const _ of rehearse(blueprint)); }
/** The same in slices of about ms, so a loading screen keeps moving: await warmUpAsync(bp, 10, share => ...) */
export async function warmUpAsync(blueprint, ms = 10, progress = null, small = true) {
  let t = performance.now(), n = 0; const all = 5 * 137 + (blueprint ? 4 * 46 : 0); for (const _ of rehearse(blueprint, small)) { n++; if (performance.now() - t < ms) continue; progress?.(Math.min(1, n / all)); await breathe(); t = performance.now(); }
}
function* rehearse(blueprint, small = true) { // pass the liner to rehearse the full-size break-up too (1 to 4 s more)
  const s = { y: 0 }, ocean = { heightAt: (x, z) => Math.sin(x * 0.1) * 0.3, sample(x, z, o) { o.y = 0; o.nx = 0; o.ny = 1; o.nz = 0; o.vx = o.vy = o.vz = 0; return o; } }, w = new World({ ocean, terrain: { heightAt: () => -14 } }), bp = hulk();
  if (small) for (let n = 0; n < 5; n++) {
    const a = w.spawn(bp, { x: 0, z: 0, yaw: 0 }), b = w.spawn(bp, { x: 0, z: 18, yaw: 0.2 }); b.bodies[0].vel[2] = -9; a.throttle = 1; for (let i = 0; i < 6; i++) w.spawnProp('crate', [i * 4 - 10, 7, 0]);
    for (let i = 0; i < 45; i++) { w.step(1 / 60); yield; } w.explode([10, -2, 7], 5, 1); w.raycast([0, 30, 0], [0, -1, 0], 60); for (let i = 0; i < 6; i++) w.strike({ pos: [i * 6 - 15, 5, 0], dir: [0, -1, 0], energy: 10 ** (5 + i * .6), radius: .5 + i * .3, impulse: 1e4 }); a.erode(4, 5, 0, 2, 60, 'cut'); w.grabStrength = 6; w.grab(w.raycast([-15, 30, 0], [0, -1, 0], 60)); w.dragTo([-15, 14, 0]); for (let i = 0; i < 12; i++) { w.step(1 / 60); yield; } w.release(); { const f = { x: 0, y: 5, z: -60, yieldKt: 1, peakAt: () => 3e4 * (n + 1) }; for (let r = 0; r < 120; r += 6) { w.shock(f, r, r + 6, 1 / 60); w.step(1 / 60); yield; } } for (let y = -8; y < 9; y++) w.cut([0, y, -30], [0, y, 30], 1); for (let i = 0; i < 60; i++) { w.step(1 / 60); yield; } w.repair(a); w.clear();
  }
  if (blueprint) for (let n = 0; n < 4; n++) { const v = w.spawn(blueprint, { x: 0, z: 0, yaw: 0 }); for (let i = 0; i < 6; i++) { w.step(1 / 60); yield; } for (let y = -14; y < 40; y++) w.cut([20 - n * 12, y, -20], [20 - n * 12, y, 20], 1); for (let i = 0; i < 24; i++) { w.step(1 / 60); yield; } w.explode([v.bodies[0].pos[0], 0, 12], 8, 1); for (let i = 0; i < 16; i++) { w.step(1 / 60); yield; } w.clear(); }
}
