// What each poured substance is like as a liquid. Plain data without imports: used by the game and by the fluid worker.
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, ramp = (x, a, b) => clamp((x - a) / (b - a), 0, 1);
// look = shader branch in fx/lava.js. rho0: film thickness it settles to, coh: pull together, fric: drag on a surface (1/s), adh: grip on walls,
// visc: how much neighbours share speed, yield: speed below which it can come to rest.
const K0 = { grav: 9.81, rho0: 1.35, coh: .25, adh: 3, size: 1.12, fric: () => 1.5, visc: () => .06, yield: () => .05, sleep: true, T: 20, fall: 9 };
const def = o => ({ ...K0, ...o });
export const KINDS = [
  def({ id: 'lava', look: 0, T: 1210, rho0: 1.75, coh: .7, adh: 5, fric: T => 2.6 + 34 * ramp(T, 1080, 700) ** 1.5 + 60 * ramp(T, 720, 600), visc: T => .22 + .68 * ramp(T, 1150, 720), yield: T => T > 900 ? .13 : T > 720 ? .22 : .6, size: 1.2 }),
  def({ id: 'acid', look: 1, lump: .2, rho0: 1.15, fric: () => 1.3, adh: 4, yield: () => .1 }),
  def({ id: 'oil', look: 2, lump: .24, rho0: 1.2, fric: () => 2.2, adh: 4, yield: () => .1, visc: () => .25, coh: .5 }),
  def({ id: 'napalm', look: 3, rho0: 1.45, fric: () => 9, adh: 9, visc: () => .4, coh: .8, T: 700 }),
  def({ id: 'nitrogen', look: 4, lump: .2, T: -196, rho0: 1.05, fric: () => .7, adh: 1.5, coh: .1 }),
  def({ id: 'sodium', look: 5, T: 420, rho0: 1.6, fric: () => 1.6, adh: 2, coh: 1.2, visc: () => .1 }),
  def({ id: 'thermite', look: 6, T: 2350, rho0: 2.1, fric: () => 16, adh: 3, visc: () => .3, size: 1.05 }),
  def({ id: 'water', look: 7, lump: .18, rho0: 1.05, fric: () => 2.2, adh: 2, coh: .15, fall: 16 }),
  def({ id: 'goo', look: 8, rho0: 1.6, fric: () => 5, adh: 12, coh: .9, visc: () => .3, climb: true, sleep: false, creep(F, i, dt) { const a = F.seed[i] * 40, t = F.age[i] * .9 + a; F.vx[i] += (Math.sin(t * 1.7 + F.y[i]) + .35) * dt * 9; F.vy[i] += (Math.sin(t * 1.1 + F.x[i] * .7) * .8 + .15) * dt * 9; F.vz[i] += Math.cos(t * 1.3 + F.x[i]) * dt * 9; } }),
  def({ id: 'foam', look: 9, rho0: 2.2, fric: () => 11, adh: 8, coh: .6, visc: () => .5, yield: () => .3, lump: .85, fall: 11 }),
  def({ id: 'antimatter', look: 10, rho0: 1.2, fric: () => 2, adh: 0, coh: 0, visc: () => 0, size: .62, fall: 7 }),
  def({ id: 'steel', look: 11, T: 1560, rho0: 1.7, coh: 1, fric: T => 3 + 40 * ramp(T, 1350, 1000), visc: () => .3, yield: T => T > 1100 ? .03 : .5, size: .85 }),
];
