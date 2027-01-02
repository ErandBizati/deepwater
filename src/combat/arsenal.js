// What ships fight with: gun mounts, launchers, tubes. Numbers only, invented for the game. No three import.
// piv: trunnion in the mount's frame, tips: barrel ends from the trunnion at zero elevation, turn/lift rad/s, arc: half angle round the rest direction, load: seconds between shots, v0: chosen for arcs one can follow with the eye
const R = Math.PI / 180;
export const GUNS = {
  big: { name: 'main turret', cal: 380, v0: 275, turn: 9 * R, lift: 7 * R, lo: -4 * R, hi: 38 * R, arc: 148 * R, load: 11, piv: [4.4, 1.8, 0], tips: [[17, 0, -3], [17, 0, 0], [17, 0, 3]], rest: .07, stagger: .16, min: 60, max: 2600, err: .011, E: 1.1e8, J: 5e4, blast: [5.4, 1.15], heavy: 1, foot: 5.5, boom: 1.5, recoil: 1.5 },
  twin: { name: 'secondary mount', cal: 130, v0: 300, turn: 24 * R, lift: 18 * R, lo: -6 * R, hi: 60 * R, arc: 78 * R, load: 5.5, piv: [1.2, 1.6, 0], tips: [[5.3, 0, -.55], [5.3, 0, .55]], rest: .23, stagger: .12, min: 30, max: 1900, err: .012, E: 9e6, J: 9e3, blast: [2.4, .9], foot: 2, boom: .8, recoil: .6 },
  gun: { name: 'deck gun', cal: 127, v0: 330, turn: 32 * R, lift: 24 * R, lo: -7 * R, hi: 62 * R, arc: 150 * R, load: 2.4, piv: [1, 1.6, 0], tips: [[7, 0, 0]], rest: .06, stagger: 0, min: 25, max: 2200, err: .008, E: 1.2e7, J: 1e4, blast: [2.8, 1], foot: 2, boom: .85, recoil: .6 },
  quad40: { name: 'light battery', cal: 40, v0: 420, turn: 55 * R, lift: 45 * R, lo: -8 * R, hi: 80 * R, arc: 118 * R, load: .28, piv: [.2, 1.4, 0], tips: [[2.95, 0, -.6], [2.95, 0, .36], [2.95, 0, -.36], [2.95, 0, .6]], one: true, rest: .374, stagger: 0, min: 8, max: 1100, err: .014, E: 4e5, J: 500, blast: null, foot: 1, boom: .35, recoil: .2, clip: 14, pause: 2.4, light: 1, aa: .05, tracer: 1 },
  ciws: { name: 'close-in gun', cal: 20, v0: 620, turn: 115 * R, lift: 115 * R, lo: -18 * R, hi: 85 * R, arc: 160 * R, load: .034, piv: [.4, 1.25, 0], tips: [[1.7, .08, 0]], rest: .05, stagger: 0, min: 4, max: 900, err: .009, E: 5e4, J: 90, blast: null, foot: .9, boom: .3, recoil: 0, clip: 70, pause: 1.5, light: 1, aa: .9, tracer: 1, burstSound: 1 },
  pintle: { name: 'pintle gun', cal: 13, v0: 560, turn: 130 * R, lift: 110 * R, lo: -25 * R, hi: 60 * R, arc: 170 * R, load: .11, piv: [0, 1.15, 0], tips: [[1.35, .02, 0]], rest: 0, stagger: 0, min: 2, max: 700, err: .015, E: 1.6e4, J: 40, blast: null, foot: .4, boom: .3, recoil: .05, clip: 18, pause: 1.2, light: 1, aa: .05, tracer: 1, manned: 1 },
  cannon: { name: 'broadside gun', cal: 140, v0: 150, turn: 10 * R, lift: 11 * R, lo: -7 * R, hi: 16 * R, arc: 24 * R, load: 10, tol: .03, piv: [.1, .75, 0], tips: [[1.75, 0, 0]], rest: .02, stagger: 0, min: 8, max: 420, err: .02, E: 6.5e5, J: 2600, blast: null, foot: 1, boom: .8, recoil: .9, old: 1, manned: 1, ball: .16 },
  chaser: { name: 'swivel gun', cal: 60, v0: 170, turn: 70 * R, lift: 50 * R, lo: -30 * R, hi: 35 * R, arc: 120 * R, load: 5, piv: [0, 1.05, 0], tips: [[.95, 0, 0]], rest: .1, stagger: 0, min: 3, max: 200, err: .02, E: 9e4, J: 300, blast: null, foot: .3, boom: .4, recoil: .15, old: 1, manned: 1, light: 1, ball: .06, grape: 9 },
};
export const STORES = {
  missile: { name: 'sea skimmer', speed: 165, blast: [6.4, 1.25], E: 4e7, load: 9, min: 170, max: 4000, gun: false },
  torpedo: { name: 'torpedo', speed: 27, blast: [8.4, 1.3], load: 26, min: 90, max: 1700, run: 95 },
  charge: { name: 'depth charge', blast: [9, 1.2], load: 2.2, max: 130 },
  pod: { name: 'rocket pod', speed: 130, blast: [3.4, .9], E: 3e6, load: .45, min: 25, max: 480 },
};
/** Launchers by ship kind: { k: store, p: where, d: direction it leaves in, n: rounds on board, every?: seconds } */
export const LAUNCH = {
  destroyer: [{ k: 'missile', p: [37, 11.2, 0], d: [0, 1, 0], n: 24 }, { k: 'missile', p: [-37, 16.6, 0], d: [0, 1, 0], n: 12 }, { k: 'torpedo', p: [-28, 11, 9.6], d: [.2, 0, 1], n: 6 }, { k: 'torpedo', p: [-28, 11, -9.6], d: [.2, 0, -1], n: 6 }, { k: 'charge', p: [-78.5, 10.5, 0], d: [-1, .3, 0], n: 40 }],
  carrier: [{ k: 'missile', p: [122.4, 28, -24], d: [.3, .6, -1], n: 8 }, { k: 'missile', p: [-147.6, 28, 25], d: [-.3, .6, 1], n: 8 }],
  submarine: [{ k: 'torpedo', p: [57, 4.6, 1.5], d: [1, 0, 0], n: 10, every: 13 }, { k: 'torpedo', p: [57, 4.6, -1.5], d: [1, 0, 0], n: 10, every: 13 }],
};
/** How far a ship of this kind likes to fight, and her nature. */
export const STYLE = { battleship: { range: 620, beam: 1 }, destroyer: { range: 520, beam: .8 }, carrier: { range: 1400, beam: .5, shy: 1 }, submarine: { range: 520, beam: 0, sub: 1 }, sailship: { range: 95, beam: 1, sail: 1 }, galleon: { range: 90, beam: 1, sail: 1, board: 1 }, sloop: { range: 70, beam: 1, sail: 1, board: 1 }, skiff: { range: 30, beam: .9, board: 1, swarm: 1 }, mothership: { range: 200, beam: .7, board: 0 }, speedboat: { range: 38, beam: 1, swarm: 1 } };
/** Guns of a ship: from her blueprint; the old sailing ship has hers in the hull drawing. */
export function mountsOf(bp) {
  if (bp.mounts) return bp.mounts; if (bp.kind === 'sailship') { const L = []; for (let x = -16; x < 19.3; x += 3.2) for (const s of [1, -1]) L.push({ k: 'cannon', p: [x, 6.4, s * 4.9], yaw: -s * Math.PI / 2, hidden: true }); return L; } return [];
}
export const armed = bp => mountsOf(bp).some(g => !GUNS[g.k].light) || !!LAUNCH[bp.kind];
