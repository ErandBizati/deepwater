// Craft without wheels: canopies (rescue parachute, paraglider) and the jet ski. Pure JS, called by physics.js.
import { clamp, len3 } from '../sim/math.js';
const g = 9.81, DT = 1 / 60, { abs, min, max, sin, cos, exp, sqrt, atan } = Math, w3 = [0, 0, 0], o3 = [0, 0, 0];
const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const PTS = [[1.15, .34, -.2], [1.15, .34, .2], [.45, .12, -.36], [.45, .12, .36], [-.45, .10, -.44], [-.45, .10, .44], [-1.3, .12, -.4], [-1.3, .12, .4]];

/** Wing over the pilot: glides along its heading, sinks with it, banks into turns. W dives, S brakes, a hard brake near the ground flares. */
export function canopy(V, env, h) {
  const s = V.spec, v = V.vel, R = V.R, I = V.inp, m = V.mass; if (V.wait > 0) { V.wait -= h; V.open = 0; } else if (!V.folded) V.open = min(1, V.open + h / (s.opens || 1.3)); else V.open = max(0, V.open - h / .9); const o = smooth(V.open, 0, 1), J = s.I, up = v[1], sp = len3(v[0], v[1], v[2]);
  if (o < 1) { const q = .0034 * (1 - o) * sp * h; V.imp(0, 0, 0, -v[0] * m * q, -v[1] * m * q, -v[2] * m * q); } if (o <= 0) { V.turn(0, -V.rate(0) * J[0] * 2 * h); V.turn(2, -V.rate(2) * J[2] * 2 * h); return; }
  const dive = max(0, I.pull || 0), brake = max(0, -(I.pull || 0)), low = env.floor ? V.fh ?? 50 : 50; V.brk = (V.brk || 0) + (brake - (V.brk || 0)) * min(1, h * 3.5); V.fl = clamp((V.fl ?? 1) + (brake > .5 ? -h * .55 : h * .4), 0, 1); // the flare has a store of speed that it uses up
  let fwd = s.glide * (1 + .5 * dive - .45 * V.brk), sink = s.sink * (1 + 1.7 * dive - .12 * V.brk) - V.brk * V.fl * s.sink * 1.0; const wind = env.air ? env.air(V.pos, w3) : (w3[0] = w3[1] = w3[2] = 0, w3), head = Math.atan2(R[2], R[0]), standing = V.hull0 && V.cv; if (!standing) sink -= w3[1];
  if (standing) { const run = I.pull > 0 ? 1 : 0; if (!run || !s.launch) { fwd = 0; } else fwd = s.glide * 1.1; }
  const tx = cos(head) * fwd + (standing ? 0 : w3[0]), tz = sin(head) * fwd + (standing ? 0 : w3[2]), k = (standing ? 1.3 : 1.15) * o * min(1.6, .5 + sp * .06), ex = tx - v[0], ez = tz - v[2], fr = cos(head), sr = sin(head), al = clamp((ex * fr + ez * sr) * k, -22, 22), la = clamp((ez * fr - ex * sr) * k * 2.4, -16, 16), fx = al * fr - la * sr, fz = al * sr + la * fr, roll = Math.asin(clamp(-R[7], -1, 1)), pitch = Math.asin(clamp(R[1], -1, 1));
  let fy = clamp((-sink - up) * (2.4 + 1.6 * V.brk) * o * min(2.2, .6 + sp * .05), -9, 34) + g * o; if (standing) { const q = (v[0] * R[0] + v[2] * R[2]) / s.glide; fy = s.launch && I.pull > 0 ? g * clamp(q * q * 1.25, 0, 1.12) : g * .3 * o; } V.gLoad = fy / g; V.imp(0, 0, 0, fx * m * h, fy * m * h, fz * m * h);
  V.wst = (V.wst || 0) + (clamp(I.steer || 0, -1, 1) - (V.wst || 0)) * min(1, h * 2.6); const w = V.wst * (s.turn || .8) * o, bank = atan(w * max(sp, 4) / g) * .8, ac = (fx * R[0] + fz * R[2]) / g, sway = sin(V.age * 1.7 + V.id) * .02 * o;
  V.turn(1, (-w - V.rate(1)) * 4 * J[1] * h); V.turn(0, ((bank + sway - roll) * 14 * o - V.rate(0) * 4.5) * J[0] * h); V.turn(2, ((clamp(ac * .55, -.5, .5) - pitch) * 14 * o - V.rate(2) * 4.5) * J[2] * h);
  if (standing) { V.turn(0, (-roll * 70 - V.rate(0) * 12) * J[0] * h); V.turn(2, (-pitch * 70 - V.rate(2) * 12) * J[2] * h); } // on their feet
}

/** Jet ski: eight points of the hull carry it, speed lifts it out, the jet pushes and steers only while the pump is under water. */
export function ski(V, env) {
  const s = V.spec, m = V.mass, v = V.vel, R = V.R, I = V.inp, D = V.dp ||= new Float64Array(8).fill(NaN); let n = 0, wet = 0, stern = 0; V.frame(); const f = v[0] * R[0] + v[1] * R[1] + v[2] * R[2], sd = v[0] * R[6] + v[1] * R[7] + v[2] * R[8], pl = smooth(abs(f), 5, 14), side = V.lash || 0;
  for (let i = 0; i < 8; i++) { const p = PTS[i]; V.toWorld(p[0], p[1], p[2], o3); const y = env.sea(o3[0], o3[2]), d = y - o3[1], rate = D[i] === D[i] ? clamp((d - D[i]) / DT, -14, 14) : 0; D[i] = d; if (d <= 0) continue; n++; wet += min(1, d / .3); if (i > 5) stern += .5; const q = m / 8, k = min(d, .55) / s.draft * (1 + .9 * pl), c = min(4, 2.4 + 1.2 * pl) * min(1, d / .1); // spring by draught, damper by how fast it goes in (the moving sea included)
    const a = max(0, (g * k + rate * c)) * (R[4] > .1 ? 1 : .5); V.imp(o3[0] - V.pos[0], o3[1] - V.pos[1], o3[2] - V.pos[2], 0, min(a, 2.6 * g) * q * DT, 0); }
  V.sub = wet / 8 * .4; V.deep = n; V.inSea = n > 0; const live = (V.driven || V.ai) && V.engine > .05, th = live ? clamp(I.throttle, -.35, 1) : 0; V.throttle = V.load = abs(th); V.rpm += ((live ? s.red * (.16 + .8 * abs(th) * (stern ? .55 + .4 * min(1, abs(f) / 25) : 1)) : 0) - V.rpm) * .12; V.jet = 0; if (n) { V.wet = 1; V.still = 0; V.on = 0; }
  if (n) { const w = n / 8, sp = abs(f), dr = (.35 + .16 * sp * (1 - pl) + s.dragK * sp * sp) * w * Math.sign(f) * min(1, sp); V.imp(0, 0, 0, -R[0] * dr * m * DT, 0, -R[2] * dr * m * DT); const lat = clamp(-sd * (2.2 + .05 * sp), -11, 11) * w; V.imp(0, 0, 0, R[6] * lat * m * DT, 0, R[8] * lat * m * DT); V.turn(1, -V.rate(1) * 2.6 * w * s.I[1] * DT); V.turn(0, -V.rate(0) * 3.2 * w * s.I[0] * DT); V.turn(2, -V.rate(2) * 2.2 * w * s.I[2] * DT); }
  if (stern && live) { const T = th * s.push * (I.boost ? 1.12 : 1) * stern * (1 - (f / (s.vmax / 3.6)) ** 2 * .0), st = V.bikeSteer += (clamp(I.steer, -1, 1) * .42 - V.bikeSteer) * .16; V.jet = abs(th) * stern; const fx = R[0] * T, fz = R[2] * T; V.imp(0, 0, 0, fx * m * DT, 0, fz * m * DT); const w = -st / .42 * (s.turn * (.35 + .65 * abs(th))) * smooth(abs(f) + abs(T) * .4, .5, 7); V.turn(1, (w - V.rate(1)) * 3.4 * s.I[1] * DT); const roll = Math.asin(clamp(-R[7], -1, 1)); V.turn(0, ((st / .42) * .42 * smooth(abs(f), 3, 12) - roll) * 16 * s.I[0] * DT); } else V.bikeSteer += (clamp(I.steer, -1, 1) * .42 - V.bikeSteer) * .16;
  if (!n && live) { const q = Math.asin(clamp(R[1], -1, 1)); V.turn(2, (-(I.pitch || 0) * 2.2 - V.rate(2) * 1.4 - q * 1.2) * s.I[2] * DT); V.turn(0, (I.steer * 2.0 - V.rate(0) * 1.2) * s.I[0] * DT); } // in the air the rider moves it
  if (R[4] < .35) { V.over = (V.over || 0) + DT; const a = Math.sign(-R[7]) || 1; if (n) V.turn(0, -a * 9 * s.I[0] * DT); } else V.over = 0; void side; void exp; void sqrt;
}
