// Cars in a flood, all but the few nearest to the camera (MOST): they swim with the water through the same buoyancy as near ones (physics.js, sea()), but the level and the current are looked up
// once per car instead of once per ball, and instead of tyres, springs and bodywork a few points touch the ground, the walls and each other. Position, speed and turning stay in the vehicle, so
// (forces twenty times a second, movement in every step) the full simulation simply goes on from there when the camera comes near: nothing jumps.
const { abs, min, max, sqrt, hypot } = Math, T1 = 1 / 60, EVERY = 3, DT = T1 * EVERY, G9 = 9.81, FAR = 130, NEAR = 112, MOST = 8, GND = { gv: [0, 0, 0], ref: null, body: null }, W3 = [0, 0, 0], W3F = [0, 0, 0], p3 = [0, 0, 0];
export class Drift {
  constructor(sys) { this.sys = sys; this.list = []; this.n = 0; this.stamp = 0; this.folk = []; this.wet = []; this.gx = this.gz = this.ox = this.oz = 0; this.lvl = 0; this.li = this.lk = 0; this.w = null; this.water = { flat: true, sea: (x, z) => this.lvl + (x - this.ox) * this.gx + (z - this.oz) * this.gz, stream: () => this.w }; }
  begin() {
    this.list.length = 0; this.n = 0; if (this.sys.tick % 10 === 0) this.rank(); }
  rank() {
    const S = this.sys; this.at = S.tick; /* who gets the full simulation: the nearest few, those with people beside them first; it changes hands only for a clear reason */
    const c = S.G.camera.position, W = this.wet, P = S.G.people?.persons; W.length = 0; for (const v of S.list) { if (v.asleep || v.rail || !(v.sub > .02 || v.adrift)) { v.crowd = false; continue; } const p = v.pos; v.far = hypot(p[0] - c.x, p[1] - c.y, p[2] - c.z); if (v.far > FAR) { v.crowd = false; continue; } if (v.far < 60 && P?.near && P.near(p[0], p[2], v.spec.rad + 4, this.folk).length) v.far *= .6; if (!v.adrift) v.far = v.far * .8 - 3; W.push(v); }
    if (W.length > MOST) W.sort((a, b) => a.far - b.far); for (let i = 0; i < W.length; i++) W[i].crowd = i >= MOST;
  }
  /** Does this one only drift in this tick? It then gets its step here. */
  take(v, d) {
    const S = this.sys, s = v.spec, p = v.pos; if (v.adrift && !v.crowd && d < NEAR && this.at !== S.tick) this.rank(); /* the camera jumped */ if (!v.crowd && d < (v.adrift ? NEAR : FAR) || v.driven || v === S.me || (v.ai || v.occupied) && (v.sub < .3 || v.engine > 0 && !v.crowd) /* with people in it: once the engine is drowned */ || s.cls !== 'car' && s.cls !== 'bike') { return this.off(v); }
    if (v.adrift && (v.id + S.tick) % EVERY) { v.age += T1; v.save(); this.move(v); this.n++; return true; }
    if (v.full > 0) { v.full--; return this.off(v); } const E = S.env, f = E.stream(p[0], p[1] - .4, p[2]); if (!f || (this.lvl = E.sea(p[0], p[2])) < p[1] - s.cg[1] + .1) { return this.off(v); }
    W3[0] = f[0]; W3[1] = f[1]; W3[2] = f[2]; W3F[0] = f[0]; W3F[1] = f[1]; W3F[2] = f[2]; const V = v.vel, w = v.ang; if (hypot(V[0] - W3[0], V[2] - W3[2]) > 12 || abs(V[1]) > 5 || hypot(w[0], w[1], w[2]) > 3) { v.full = 60; return this.off(v); } /* thrown about: the real thing */
    if (!v.adrift) for (const q of v.wheels) q.on = false; const A = v.adrift ||= { g: 0, gx: 0, gz: 0, t: v.id % 8, walls: [], n: 0, idle: 0, x: 1e9, z: 0, lx: 1e9, lz: 0, cx: 1e9, cz: 0, ct: 0 }, P = S.G.people?.persons; if (++A.t % 8 === 0 && !v.crowd && P?.near && P.near(p[0], p[2], s.rad + 4, this.folk).length) { v.full = 48; return this.off(v); }
    this.ox = p[0]; this.oz = p[2]; if (d < 70) { if (A.t % 2 || A.sx === undefined) { const e = 1.5; A.sx = (E.sea(p[0] + e, p[2]) - this.lvl) / e; A.sz = (E.sea(p[0], p[2] + e) - this.lvl) / e; } this.gx = A.sx; this.gz = A.sz; } else this.gx = this.gz = 0; /* it lies on the slope of the wave */ this.w = W3; this.step(v, A, E); this.w = null; this.list.push(v); this.n++; return true;
  }
  off(v) { if (v.adrift) { v.adrift = null; v.ease = 1.6; } return false; }
  step(v, A, E) {
    const V = v.vel, w = v.ang, p = v.pos, s = v.spec; v.age += T1; v.hitJ *= .5; v.save(); v.sea(this.water, hypot(V[0], V[1], V[2]), DT); V[1] -= G9 * DT; v.frame();
    if (abs(p[0] - A.x) + abs(p[2] - A.z) > 1 || A.t % 8 === 0) { A.x = p[0]; A.z = p[2]; A.g = E.h(p[0], p[2]); const e = 1.2, gx = (E.h(p[0] + e, p[2]) - A.g) / e, gz = (E.h(p[0], p[2] + e) - A.g) / e, k = min(1, .6 / (hypot(gx, gz) || 1)); A.gx = gx * k; A.gz = gz * k; }
    const sp = hypot(V[0], V[2]); if ((sp > .15 || A.t % 8 === 0) && (abs(p[0] - A.lx) + abs(p[2] - A.lz) > .18 || A.t % 4 === 0)) this.look(v, A); let down = false; const l = 1 / sqrt(1 + A.gx * A.gx + A.gz * A.gz), nx = -A.gx * l, ny = l, nz = -A.gz * l;
    const gap = (x, y, z) => (A.g + (x - A.x) * A.gx + (z - A.z) * A.gz - y) * l; if (gap(p[0], p[1] - s.rad, p[2]) > 0) for (let it = 0; it < 2; it++) {
      for (const q of v.wheels) if (!q.off) { v.toWorld(q.d.x, 0, q.d.z, p3); const d = gap(p3[0], p3[1], p3[2]); if (d > -.01) { this.touch(v, p3[0], p3[1], p3[2], nx, ny, nz, d, .8); down = true; } }
      if (v.R[4] < .85 || !v.wheels.length || v.wheels[0].off) for (const q of v.sph) if (!q.gone) { v.toWorld(q.x, q.y, q.z, p3); const d = gap(p3[0], p3[1], p3[2]) + q.r; if (d > -.01) { this.touch(v, p3[0] - nx * q.r, p3[1] - ny * q.r, p3[2] - nz * q.r, nx, ny, nz, d, .55); down = true; } } }
    for (let i = 0; i < A.n; i++) { const c = A.walls[i]; v.toWorld(c.lx, s.cg[1], 0, p3); const d = c.r - ((p3[0] - c.x) * c.nx + (p3[1] - c.y) * c.ny + (p3[2] - c.z) * c.nz); if (d > 0) { if (c.v) { /* a boat comes along */ V[0] -= c.vx; V[1] -= c.vy; V[2] -= c.vz; } this.touch(v, p3[0] - c.nx * c.r, p3[1] - c.ny * c.r, p3[2] - c.nz * c.r, c.nx, c.ny, c.nz, d, .3); if (c.v) { V[0] += c.vx; V[1] += c.vy; V[2] += c.vz; } if (c.ny > .5) down = true; } }
    v.on = 0; v.air = 0; v.cv = v.lying = down ? GND : null; const q = v.quat, k = 1 - .04 * DT; for (let i = 0; i < 3; i++) w[i] *= k; this.move(v); v.speed = hypot(V[0], V[1], V[2]); v.vf = v.gvf = v.vs = 0;
    /* aground, and the water too weak to move it on: it stays there */ if (down && v.speed < .35 && abs(w[0]) + abs(w[1]) + abs(w[2]) < .25 && !E.moves(v, W3F)) { if ((A.idle += DT) > (abs(v.R[4]) > .9 ? .8 : 2.5)) { for (let i = 0; i < 3; i++) V[i] = w[i] = 0; v.still = 1; } } else A.idle = 0;
    if (!isFinite(p[0] + p[1] + p[2] + V[0] + V[1] + V[2] + q[3])) { v.nan++; for (let i = 0; i < 3; i++) { p[i] = v.pp[i]; V[i] = w[i] = 0; } for (let i = 0; i < 4; i++) q[i] = v.pq[i]; } v.rest(DT);
  }
  move(v) { const p = v.pos, V = v.vel, w = v.ang, q = v.quat, x = w[0] * T1 / 2, y = w[1] * T1 / 2, z = w[2] * T1 / 2, a = q[0], b = q[1], c = q[2], d = q[3]; for (let i = 0; i < 3; i++) p[i] += V[i] * T1; q[0] += x * d + y * c - z * b; q[1] += y * d + z * a - x * c; q[2] += z * d + x * b - y * a; q[3] -= x * a + y * b + z * c; const m = 1 / sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]); for (let i = 0; i < 4; i++) q[i] *= m; }
  /** One point of contact: stops what goes in, parts slowly, rubs. */
  touch(v, x, y, z, nx, ny, nz, d, mu) {
    const p = v.pos, rx = x - p[0], ry = y - p[1], rz = z - p[2], V = v.vel, A = v.ang, a = V[0] + A[1] * rz - A[2] * ry, b = V[1] + A[2] * rx - A[0] * rz, c = V[2] + A[0] * ry - A[1] * rx, vn = a * nx + b * ny + c * nz, j = (min(.8, max(0, d - .01) * 6) - vn) / v.give(rx, ry, rz, nx, ny, nz); if (j <= 0) return;
    const tx = a - nx * vn, ty = b - ny * vn, tz = c - nz * vn, t = hypot(tx, ty, tz); let f = 0; if (t > 1e-5) f = min(mu * j, t / v.give(rx, ry, rz, tx / t, ty / t, tz / t)) / t; v.imp(rx, ry, rz, nx * j - tx * f, ny * j - ty * f, nz * j - tz * f);
  }
  /** Walls and heaps round front, middle and rear; other vehicles are kept out of it, they meet in end(). */
  look(v, A) {
    const S = this.sys, N = S.nb, s = v.spec, r = s.W * .5, P = v.pos; A.lx = P[0]; A.lz = P[2]; if (abs(P[0] - A.cx) + abs(P[2] - A.cz) < 1.2 && A.t - A.ct < 12) return; /* nothing was near */ A.n = 0; N.of = v; N.n = 0; N.x = P[0]; N.y = P[1]; N.z = P[2]; N.r = 60; A.cx = 1e9;
    let any = false; for (const c of S.G.solids.sphere(P[0], P[1], P[2], s.L / 2 + 1.6, v)) if (c.kind !== 'ground' && c.kind !== 'vehicle' && c.kind !== 'person') { any = true; break; } if (!any) { A.cx = P[0]; A.cz = P[2]; A.ct = A.t; N.of = null; return; }
    for (let i = 0; i < 3; i++) { const lx = (i - 1) * (s.L / 2 - r); v.toWorld(lx, s.cg[1], 0, p3); const x = p3[0], y = p3[1], z = p3[2]; for (const c of S.G.solids.sphere(x, y, z, r + .35, v)) { if (c.kind === 'ground' || c.kind === 'vehicle' || c.kind === 'person' || A.n > 7 || !(c.depth > 0)) continue; const q = A.walls[A.n] ||= {}; A.n++; const k = min(c.depth, r + .3); q.lx = lx; q.r = r; q.vx = c.vx; q.vy = c.vy; q.vz = c.vz; q.v = !!(c.vx || c.vy || c.vz); q.nx = c.nx; q.ny = c.ny; q.nz = c.nz; /* a point on the surface */ q.x = x - c.nx * (r + .35 - k); q.y = y - c.ny * (r + .35 - k); q.z = z - c.nz * (r + .35 - k); } } N.of = null;
  }
  /** Drifting cars push each other and what stands in their way: a row of discs a car, as wide as it is and close enough together that no corner gets between them. */
  end() {
    const L = this.list; if (!L.length) return; const all = this.sys.list; for (const v of L) { v.dk = ++this.stamp; v.dt = this.sys.tick; this.row(v); }
    for (const v of L) for (const o of all) { const x = o.pos[0] - v.pos[0]; if (x > 14 || x < -14) continue; const z = o.pos[2] - v.pos[2], R = (v.spec.L + o.spec.L) / 2; if (x * x + z * z > R * R || o === v || o.dt === this.sys.tick && o.dk > v.dk && o.adrift || o.rail || o.spec.cls === 'canopy' || abs(o.pos[1] - v.pos[1]) > 1.3) continue; if (o.dt !== this.sys.tick) this.row(o); const a = v.disc, b = o.disc, rr = (v.spec.W + o.spec.W) * .5;
      /* the deepest pair, and a second one beside it so that they do not turn into each other */ for (let turn = 0; turn < 2; turn++) { let best = rr * rr, bi = -1, bk = 0; for (let i = 0; i < a.n; i++) for (let k = 0; k < b.n; k++) { if (turn && (i === this.li || k === this.lk)) continue; const u = a[i * 2] - b[k * 2], w = a[i * 2 + 1] - b[k * 2 + 1], d = u * u + w * w; if (d < best) { best = d; bi = i; bk = k; } } if (bi < 0) break; best = sqrt(best); this.li = bi; this.lk = bk; let dx = a[bi * 2] - b[bk * 2], dz = a[bi * 2 + 1] - b[bk * 2 + 1], l = best; if (l < .3) { dx = v.pos[0] - o.pos[0]; dz = v.pos[2] - o.pos[2]; l = hypot(dx, dz); if (l < .01) { dx = l = 1; dz = 0; } }
        const nx = dx / l, nz = dz / l, ax = a[bi * 2] - v.pos[0] - nx * v.spec.W / 2, az = a[bi * 2 + 1] - v.pos[2] - nz * v.spec.W / 2, bx = b[bk * 2] - o.pos[0] + nx * o.spec.W / 2, bz = b[bk * 2 + 1] - o.pos[2] + nz * o.spec.W / 2, vn = (v.vel[0] + v.ang[1] * az - o.vel[0] - o.ang[1] * bz) * nx + (v.vel[2] - v.ang[1] * ax - o.vel[2] + o.ang[1] * bx) * nz, want = min(.8, (rr - best) * 5) - vn; if (want <= 0) continue;
        if (o.asleep && (vn < -.8 || rr - best > .15)) o.wake(); const fix = o.asleep, j = want / (v.give(ax, 0, az, nx, 0, nz) + (fix ? 0 : o.give(bx, 0, bz, nx, 0, nz))); v.imp(ax, 0, az, nx * j, 0, nz * j); if (!fix) o.imp(bx, 0, bz, -nx * j, 0, -nz * j); } }
  }
  row(v) { const s = v.spec, e = max(0, s.L / 2 - s.W / 2), n = min(6, Math.ceil(2 * e / (s.W * .8)) + 1), D = v.disc ||= [], R = v.R, p = v.pos; D.n = n; for (let i = 0; i < n; i++) { const u = n > 1 ? -e + 2 * e * i / (n - 1) : 0; D[i * 2] = p[0] + R[0] * u; D[i * 2 + 1] = p[2] + R[2] * u; } }
}
