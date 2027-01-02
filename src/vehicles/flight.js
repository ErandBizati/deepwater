// Assisted flight. Helicopter: thrust along the mast with attitude hold. Fixed wing: lift from the angle of attack, stall, commanded rates whose authority grows with air speed.
import { clamp, len3 } from '../sim/math.js';
const g = 9.81, { abs, min, max, sin, exp } = Math, RAD = .01745;
const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// Body rates: about forward (+ rolls right), about up (+ turns left), about right (+ lifts the nose).

export function rotorcraft(V, env, h) {
  const s = V.spec, R = V.R, I = V.inp, v = V.vel, m = V.mass, run = (V.driven || V.ai) && V.engine > .05 && !(V.foldK > .01) ? 1 : 0; V.rotor += (run - V.rotor) * min(1, h * (run ? .55 : .35)); V.rot += V.rotor * 42 * h; V.rpm = V.rotor * 6000; V.airspeed = V.speed;
  const rt = smooth(V.rotor, .3, .92), k = min(1, h / s.lag), standing = !!V.cv; V.tilt[0] += ((I.pitch || 0) * .52 - V.tilt[0]) * k; V.tilt[1] += ((I.roll || 0) * .75 - V.tilt[1]) * k; if (rt <= 0) { V.coll = 0; return; }
  const pitch = Math.asin(clamp(R[1], -1, 1)), roll = Math.asin(clamp(-R[7], -1, 1)), J = s.I, q = rt * h * (V.tail ? 1 : .35); // pitch key + = nose down, fly forward
  V.turn(2, clamp((-V.tilt[0] - pitch) * 9 - V.rate(2) * 5.2, -5, 5) * J[2] * q); V.turn(0, clamp((V.tilt[1] - roll) * 9 - V.rate(0) * 5.2, -6, 6) * J[0] * q); V.turn(1, (V.tail ? clamp((-(I.yaw || 0) * s.rates[2] * RAD - V.rate(1)) * 3.6, -4, 4) : 3.2) * J[1] * q);
  const lift = I.lift || 0, ground = 1 + .16 * (1 - smooth(env.floor ? env.floor(V) : 1e9, 1, 8)), climb = lift * s.climb; let a = g + clamp((climb - v[1]) * 1.7, -7, 7); if (standing && lift <= 0) a = g * .45; a /= max(.55, R[4]); V.coll += (a - V.coll) * min(1, h * 6);
  const F = clamp(V.coll, 0, 1.75 * g) * m * rt * ground * (.4 + .6 * V.engine) * h; V.imp(0, 0, 0, R[3] * F, R[4] * F, R[5] * F);
  const top = s.vmax / 3.6, dr = ((g * Math.tan(.52) / top - .06) / top * V.speed + .06) * m * h, sd = V.vs * .28 * m * h; V.imp(0, 0, 0, -v[0] * dr - R[6] * sd, -v[1] * .12 * m * h, -v[2] * dr - R[8] * sd); V.turn(1, -clamp(V.vs * V.vf * .004, -1.2, 1.2) * J[1] * h);
}

export function wing(V, env, h) {
  const s = V.spec, R = V.R, I = V.inp, v = V.vel, m = V.mass, J = s.I, run = (V.driven || V.ai) && V.engine > .05; V.thr = run ? clamp(V.thr + (I.throttle || 0) * h * .7, 0, 1) : max(0, V.thr - h * .4); V.throttle = V.thr; V.pow += (V.thr - V.pow) * min(1, h * (s.prop ? 3 : 1.1)); V.rpm = V.pow * 2700; V.rot += (run ? 4 + V.pow * 60 : V.pow * 60) * h;
  const f = V.vf, sp = max(V.speed, .1), u = v[0] * R[3] + v[1] * R[4] + v[2] * R[5], al = V.aoa = Math.atan2(-u, max(abs(f), .5)), be = Math.atan2(V.vs, max(abs(f), .5)), rho = 1.2 * exp(-max(0, V.pos[1]) / 9000), q = .5 * rho * sp * sp, st = s.stall * RAD, stall = V.stalled = sp > 8 ? smooth(abs(al), st, st * 1.45) : 0, gear = V.gearK > .5 ? 1 : 0;
  const CL = clamp((s.clA * al + (s.prop ? .32 : .16) * (1 + .35 * gear)) * (1 - stall) + sin(2 * al) * .8 * stall, -1.7, 2.1) * (V.wingL + V.wingR) / 2 * (1 - (V.foldK || 0)), CD = s.cd0 * (1 + 1.2 * gear + 6 * (I.brake || 0)) + s.ind * CL * CL + 1.1 * sin(al) ** 2 * stall, L = clamp(q * s.area * CL, -5 * m * g, 9.5 * m * g), top = s.vmax / 3.6;
  const ab = I.boost && !s.prop ? 1.45 : 1; let T = s.prop ? min(s.thrust, s.power * .78 / max(f, 8)) * V.pow : s.thrust * V.pow * ab * (.75 + .25 * rho / 1.2); T *= smooth(top * 1.02 - f, 0, top * .08) * clamp(V.engine * 1.3, 0, 1); V.burner = ab > 1 && V.pow > .9 ? 1 : 0; V.airspeed = f; V.gLoad = L / (m * g);
  // lift acts across the flight path, drag along it
  const ix = v[0] / sp, iy = v[1] / sp, iz = v[2] / sp, d = R[3] * ix + R[4] * iy + R[5] * iz; let ux = R[3] - ix * d, uy = R[4] - iy * d, uz = R[5] - iz * d; const n = 1 / (len3(ux, uy, uz) || 1); ux *= n; uy *= n; uz *= n; const F = L * h, D = min(q * s.area * CD * h, m * sp * .3), P = T * h, S = -clamp(be, -.6, .6) * q * s.area * .55 * h;
  V.imp(0, 0, 0, ux * F - ix * D + R[0] * P + R[6] * S, uy * F - iy * D + R[1] * P + R[7] * S, uz * F - iz * D + R[2] * P + R[8] * S);
  const au = clamp((f / (s.authority || (s.prop ? 27 : 62))) ** 2, 0, 1) * (1 - .75 * stall), k = 1 / max(s.lag, .08), roll = Math.asin(clamp(-R[7], -1, 1)), on = V.on > 1, gl = 9 * g / max(f, 30), pull = clamp(-(I.pitch || 0), -1, 1); // pitch key + = nose down
  // what the pilot asks for; hands off, the nose follows the path (trimmed), and a bank turns the aircraft
  const over = pull * al > 0 ? 1 - smooth(abs(al), st * .7, st * 1.02) : 1, wantP = pull * min(s.rates[0] * RAD, gl) * over + (L / (m * max(f, 30)) - g * R[4] / max(f, 30)) * .6, wantR = (I.roll || 0) * s.rates[1] * RAD, wantY = -(I.yaw || 0) * s.rates[2] * RAD - (on ? 0 : g / max(f, 25) * sin(roll) * .8);
  V.turn(2, (clamp((wantP - V.rate(2)) * k, -9, 9) * au - al * q * s.area * (s.prop ? .5 : .12) / J[2] * (I.pitch ? .15 : 1)) * J[2] * h); V.turn(0, (clamp((wantR - V.rate(0)) * k, -26, 26) * au + (V.wingL - V.wingR) * q * s.area * .6 / J[0]) * J[0] * h); V.turn(1, (clamp((wantY - V.rate(1)) * k * .5, -3, 3) * au - be * q * s.area * .9 / J[1]) * J[1] * h);
  V.gearK += clamp(V.gearDown - V.gearK, -h / 2, h / 2); const gv = V.on ? V.gvf : f; for (const W of V.wheels) { W.drv = 0; W.brk = ((I.brake || 0) * s.brake + (!V.thr && abs(gv) < .8 ? .5 : 0)) * m * g / 3 * W.d.r; W.lock = !V.thr && abs(gv) < .8; }
  if (V.hook > 0 && s.hook && on && V.wheels[1].body && V.vf > 2) { const G = V.wheels[1].gv, x = v[0] - G[0], y = v[1] - G[1], z = v[2] - G[2], r = len3(x, y, z); if (V.wire || (V.wire = r > 28)) { if (!V.wireAt) { const b = V.wheels[1].body, M = b.M, p = V.toWorld(-6.7, .1, 0, [0, 0, 0]), l = [0, 1, 2].map(i => M[i * 4] * (p[0] - M[12]) + M[i * 4 + 1] * (p[1] - M[13]) + M[i * 4 + 2] * (p[2] - M[14])), fx = R[0] * M[0] + R[1] * M[1] + R[2] * M[2], fz = R[0] * M[8] + R[1] * M[9] + R[2] * M[10]; V.wireAt = { body: b, ends: [-13, 13].map(q => [l[0] - fz * q, l[1], l[2] + fx * q]) }; } const a = min(32 * h, r) * m / (r || 1); V.imp(0, 0, 0, -x * a, -y * a, -z * a); V.thr = 0; if (r < 1.2) { V.wire = false; V.hook = 0; V.wireAt = null; } } } else { V.wire = false; V.wireAt = null; } // arrester wire
}
