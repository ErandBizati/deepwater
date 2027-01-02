// Trunks (and boulders) as solid things: found on a coarse grid, hit by G.solids, broken by a blow, then the whole tree goes over about its foot, lies where it stops and can be driven into. Fire strips the crown.
// The fallen and the burnt state live in the plant's own eight numbers, so any number of trees can lie about without a mesh of their own: lean = 8 * direction (0..63) + 4 + angle; hue + 8 * burnt (0..32).
const G9 = 9.81, CS = 16, TAU = Math.PI * 2, clamp = (x, a, b) => x < a ? a : x > b ? b : x, hyp = Math.hypot;
const REST = { palm: .5, royal: .7, sabal: .7, gumbo: 2.1, broad: 1.7 }, NEED = 45e3; // J that break a trunk of 17 cm radius; grows with the square
export const leanOf = v => v > 3 ? { dir: Math.floor(v / 8) / 64 * TAU, th: v - Math.floor(v / 8) * 8 - 4 } : null;
const code = (dir, th) => (Math.round(((dir % TAU + TAU) % TAU) / TAU * 64) & 63) * 8 + 4 + clamp(th, 0, 1.75);
const O3 = [0, 0, 0], c2 = [0, 0];
export class Trees {
  constructor(flora) {
    this.F = flora; this.cells = new Map(); this.falling = []; this.down = []; this.fires = []; this.n = 0; this.solids = null; this.fx = null; this.axes = new Map();
    for (const k in flora.sp) { const sp = flora.sp[k]; if (!sp.trunk && k !== 'rock') continue; (sp.vs || []).forEach((v, a) => { v.axis = sp.trunk ? this.axis(k, a + 1, sp) : null; for (let i = 0; i < v.n0; i++) this.put(sp, v, i); }); }
  }
  /** where the middle of the trunk runs, read from the model: x, z every half metre */
  axis(k, v, sp) {
    if (sp.prop) return new Float32Array(8); const P = this.F.P, L = P.J.kinds[k], q = L[(v - 1) % L.length][1], n = Math.ceil(sp.trunk[1] * 2) + 1, A = new Float32Array(n * 2); let cx = 0, cz = 0;
    for (let j = 0; j < n; j++) { let sx = 0, sz = 0, w = 0; for (let i = q.ov; i < q.ov + q.v; i++) { const l = P.fx[i * 4 + 3]; if (l !== 0 && l !== 1 && l !== 18 && l !== 19 && l !== 20) continue; const y = P.pos[i * 3 + 1]; if (Math.abs(y - j * .5) > .55) continue; const x = P.pos[i * 3], z = P.pos[i * 3 + 2]; if (hyp(x - cx, z - cz) > sp.trunk[0] * 2.6 + .15) continue; sx += x; sz += z; w++; } if (w > 3) { cx = sx / w; cz = sz / w; } A[j * 2] = cx; A[j * 2 + 1] = cz; } return A;
  }
  put(sp, v, i) { const D = v.data, o = i * 8, key = Math.floor(D[o] / CS) * 4096 + Math.floor(D[o + 2] / CS), t = { kind: 'tree', sp, v, i, dmg: 0, live: i >= v.n0 }; let c = this.cells.get(key); if (!c) this.cells.set(key, c = []); c.push(t); this.n++; return t; }
  /** middle of the trunk at height y above its foot, in the world */
  mid(t, y, out = c2) { const D = t.v.data, o = t.i * 8, s = D[o + 3], A = t.v.axis, u = clamp(y / s * 2, 0, A.length / 2 - 1.001), j = u | 0, f = u - j, x = (A[j * 2] + (A[j * 2 + 2] - A[j * 2]) * f) * s, z = (A[j * 2 + 1] + (A[j * 2 + 3] - A[j * 2 + 1]) * f) * s, c = Math.cos(D[o + 4]), n = Math.sin(D[o + 4]), la = D[o + 7] * 6.2831, k = D[o + 5] * y; out[0] = D[o] + c * x - n * z + Math.cos(la) * k; out[1] = D[o + 2] + n * x + c * z + Math.sin(la) * k; return out; }
  up(t) { const D = t.v.data, o = t.i * 8; return D[o + 3] > 0 && D[o + 5] < 3 && !this.flat(D[o], D[o + 2]); }
  flat(x, z) { const L = this.F.hf.burns; if (!L?.length) return false; for (const q of L) if (q.k > .5 && hyp(x - q.f.x, z - q.f.z) < q.fall * .6) return true; return false; }
  hit(t, p, n, dist) { return { point: p, normal: n, dist, kind: 'tree', ref: t, mat: t.sp.trunk ? 'wood' : 'stone', vel: O3 }; }
  ray1(t, o, d, max) {
    const D = t.v.data, q = t.i * 8, s = D[q + 3], gy = D[q + 1];
    if (!t.sp.trunk) { const R = s * .9, X = o[0] - D[q], Y = (o[1] - gy) / .72, Z = o[2] - D[q + 2], dy = d[1] / .72, a = d[0] * d[0] + dy * dy + d[2] * d[2], b = X * d[0] + Y * dy + Z * d[2], c = X * X + Y * Y + Z * Z - R * R, h = b * b - a * c; if (h < 0) return null; const u = (-b - Math.sqrt(h)) / a; if (!(u > 0 && u < max)) return null; const p = [o[0] + d[0] * u, o[1] + d[1] * u, o[2] + d[2] * u], n = [p[0] - D[q], (p[1] - gy) / .52, p[2] - D[q + 2]], l = hyp(...n) || 1; return this.hit(t, p, n.map(e => e / l), u); }
    const w = d[0] * d[0] + d[2] * d[2]; if (w < 4e-4) return null; const H = t.sp.trunk[1] * s, R = t.sp.trunk[0] * s; let u = ((D[q] - o[0]) * d[0] + (D[q + 2] - o[2]) * d[2]) / w, C;
    for (let k = 0; k < 3; k++) { C = this.mid(t, clamp(o[1] + d[1] * u - gy, 0, H)); u = ((C[0] - o[0]) * d[0] + (C[1] - o[2]) * d[2]) / w; } const X = o[0] + d[0] * u - C[0], Z = o[2] + d[2] * u - C[1], e = X * X + Z * Z; if (e > R * R) return null; u -= Math.sqrt((R * R - e) / w); if (!(u > 0 && u < max)) return null; const y = o[1] + d[1] * u; if (y < gy - .2 || y > gy + H) return null; const p = [o[0] + d[0] * u, y, o[2] + d[2] * u], n = [(p[0] - C[0]) / R, 0, (p[2] - C[1]) / R]; return this.hit(t, p, n, u);
  }
  raycast(o, d, max, skip) {
    let best = null; const w = hyp(d[0], d[2]); max = Math.min(max, 1600); for (const f of this.down) { const h = this.rayLog(f, o, d, best ? best.dist : max); if (h && f.t !== skip) best = h; }
    // grid walk, only while the ray is low enough to meet a trunk
    let x = Math.floor(o[0] / CS), z = Math.floor(o[2] / CS); const test = () => { const c = this.cells.get(x * 4096 + z); if (c) for (const t of c) if (t !== skip && this.up(t)) { const h = this.ray1(t, o, d, best ? best.dist : max); if (h) best = h; } };
    if (w < 1e-3) { test(); return best; } const sx = d[0] > 0 ? 1 : -1, sz = d[2] > 0 ? 1 : -1, ax = Math.abs(CS / d[0]), az = Math.abs(CS / d[2]); let tx = d[0] ? ((x + (sx > 0)) * CS - o[0]) / d[0] : 1e9, tz = d[2] ? ((z + (sz > 0)) * CS - o[2]) / d[2] : 1e9, u = 0;
    for (let k = 0; k < 240; k++) { const y = o[1] + d[1] * u; if (d[1] >= 0 && y > 160) break; test(); u = Math.min(tx, tz); if (u > (best ? best.dist : max)) break; if (tx < tz) { x += sx; tx += ax; } else { z += sz; tz += az; } } return best;
  }
  sphere(X, Y, Z, r, add) {
    const x0 = Math.floor((X - r - 1.5) / CS), x1 = Math.floor((X + r + 1.5) / CS), z0 = Math.floor((Z - r - 1.5) / CS), z1 = Math.floor((Z + r + 1.5) / CS);
    for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) { const c = this.cells.get(a * 4096 + b); if (c) for (const t of c) { const D = t.v.data, o = t.i * 8, s = D[o + 3]; if (!(s > 0)) continue; if (Math.abs(D[o] - X) > r + 4 || Math.abs(D[o + 2] - Z) > r + 4) continue; const y = Y - D[o + 1];
      if (!t.sp.trunk) { const R = s * .9, dx = X - D[o], dy = y / .72, dz = Z - D[o + 2], l = hyp(dx, dy, dz) || 1e-3, deep = R + r - l; if (deep > 0) { const nx = dx / l, ny = dy / l, nz = dz / l; add(nx, ny, nz, deep, X - nx * r, Y - ny * r, Z - nz * r, 'tree', t, 'stone'); } continue; }
      const H = t.sp.trunk[1] * s; if (y < -r || y > H + r || !this.up(t)) continue; const C = this.mid(t, clamp(y, 0, H)), dx = X - C[0], dz = Z - C[1], l = hyp(dx, dz) || 1e-3, deep = t.sp.trunk[0] * s + r - l; if (deep > 0) add(dx / l, 0, dz / l, deep, X - dx / l * r, Y, Z - dz / l * r, 'tree', t, 'wood'); } }
    // light things that lie on the ground stop nobody; a trunk counts again once it lies still
    for (const f of this.down) { if (f.t.sp.prop || this.falling.includes(f)) continue; { const D = f.t.v.data, o = f.t.i * 8, a = D[o] - X, b = D[o + 1] + f.R * .6 - Y, c = D[o + 2] - Z, q = f.L + f.R + r + .1; if (a * a + b * b + c * c > q * q) continue; } const [A, B] = this.ends(f), R = f.R + r, ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], q = clamp(((X - A[0]) * ux + (Y - A[1]) * uy + (Z - A[2]) * uz) / (ux * ux + uy * uy + uz * uz), 0, 1), dx = X - A[0] - ux * q, dy = Y - A[1] - uy * q, dz = Z - A[2] - uz * q, l = hyp(dx, dy, dz) || 1e-3; if (l < R) add(dx / l, dy / l, dz / l, R - l, X - dx / l * r, Y - dy / l * r, Z - dz / l * r, 'tree', f.t, 'wood'); }
  }
  ends(f) { const D = f.t.v.data, o = f.t.i * 8, c = Math.cos(f.th), s = Math.sin(f.th); f.A ||= [0, 0, 0]; f.B ||= [0, 0, 0]; f.A[0] = D[o]; f.A[1] = D[o + 1] + f.R * .6; f.A[2] = D[o + 2]; f.B[0] = f.A[0] + f.dx * s * f.L; f.B[1] = f.A[1] + c * f.L; f.B[2] = f.A[2] + f.dz * s * f.L; return [f.A, f.B]; }
  rayLog(f, o, d, max) { const [A, B] = this.ends(f), R = f.R, bx = B[0] - A[0], by = B[1] - A[1], bz = B[2] - A[2], x = o[0] - A[0], y = o[1] - A[1], z = o[2] - A[2], bb = bx * bx + by * by + bz * bz, bd = bx * d[0] + by * d[1] + bz * d[2], bo = bx * x + by * y + bz * z, a = bb - bd * bd, b = bb * (x * d[0] + y * d[1] + z * d[2]) - bo * bd, c = bb * (x * x + y * y + z * z) - bo * bo - R * R * bb, h = b * b - a * c; if (h < 0 || a < 1e-6) return null; const u = (-b - Math.sqrt(h)) / a, e = bo + u * bd; if (!(u > 0 && u < max && e > 0 && e < bb)) return null; const p = [o[0] + d[0] * u, o[1] + d[1] * u, o[2] + d[2] * u], k = e / bb; return this.hit(f.t, p, [(p[0] - A[0] - bx * k) / R, (p[1] - A[1] - by * k) / R, (p[2] - A[2] - bz * k) / R], u); }
  need(t) { return t.sp.need || NEED * (t.sp.trunk[0] * t.v.data[t.i * 8 + 3] / .17) ** 2; }
  /** the blow of G.solids.strike */
  strike(s, hit) {
    const t = hit?.ref; if (hit?.kind !== 'tree' || !t?.sp) return null; if (!t.sp.trunk) return true; const D = t.v.data, o = t.i * 8, E = s.energy || 0; if (/burn|fire|flame|lava/.test((s.what || '') + (s.mat || ''))) this.light(t); if (!(D[o + 3] > 0) || D[o + 5] > 3) return true;
    const N = this.need(t); t.dmg = t.dmg * .985 + E * (s.what === 'bullet' ? .5 : .35); if (E > N || t.dmg > N) this.fell(t, s.dir || [1, 0, 0], s.impulse || 0); else if (E > 3e3) this.fx?.chips?.(hit.point || [D[o], D[o + 1] + 1, D[o + 2]], E / N); return true;
  }
  /** t goes over along dir; J: impulse (N s) */
  fell(t, dir, J = 0) {
    const { sp, v, i } = t, D = v.data, o = i * 8; if (!sp.trunk || !(D[o + 3] > 0) || D[o + 5] > 3) return false; this.F.keep(v, i); let l = hyp(dir[0], dir[2]), a = l > .05 ? Math.atan2(dir[2], dir[0]) : Math.random() * TAU; a = Math.round(a / TAU * 64) / 64 * TAU; const s = D[o + 3], L = sp.trunk[1] * s, m = sp.trunk[2] * s * s, th = clamp(D[o + 5] * Math.cos(D[o + 7] * 6.2831 - a), .03, .3);
    const f = { t, a, dx: Math.cos(a), dz: Math.sin(a), th, w: clamp(J / m * 1.4 / L, .12, 1.5), L, m, R: sp.trunk[0] * s, rest: (sp.prop ? .12 : REST[sp.k] || .6) * s, n: 0, age: 0, seen: null }; D[o + 5] = code(a, th); this.falling.push(f); this.down.push(f); if (this.down.length > 70) { const q = this.down.findIndex(e => !this.falling.includes(e)); if (q >= 0) this.down.splice(q, 1); }
    this.F.force = true; if (!sp.prop) this.F.plant('stump', D[o], D[o + 2], f.R / .2, 0, D[o + 1]); this.fx?.crack?.([D[o], D[o + 1] + .5, D[o + 2]], m); return true;
  }
  near(x, z, r, fn) { for (let a = Math.floor((x - r) / CS); a <= Math.floor((x + r) / CS); a++) for (let b = Math.floor((z - r) / CS); b <= Math.floor((z + r) / CS); b++) for (const t of this.cells.get(a * 4096 + b) || []) { const D = t.v.data, o = t.i * 8, d = hyp(D[o] - x, D[o + 2] - z); if (d < r && D[o + 3] > 0) fn(t, D, o, d); } }
  /** everything within r is pushed over by something big that comes through: a beast's leg, a landslide, a hull. energy: J it can spend on one trunk */
  sweep(x, z, r, dir, energy = 1e7) { let n = 0; this.near(x, z, r, (t, D, o) => { if (t.sp.trunk && D[o + 5] < 3 && energy > this.need(t) && this.fell(t, dir || [D[o] - x, 0, D[o + 2] - z], energy / 60)) n++; }); return n; }
  /** World event 'explosion': trunks break near it, the crowns further out catch fire. Call before the ground gets its crater. */
  blast(e) {
    const S = Math.max(0, +e.strength || 0), [x, y, z] = e.pos, R = 2.4 * S ** .8 + 1.2; if (S < .25 || e.type === 'nuke') return; let hot = 0;
    this.near(x, z, R * 2.2, (t, D, o, d) => { if (!t.sp.trunk) return; const q = hyp(d, Math.max(0, y - D[o + 1] - t.sp.trunk[1] * D[o + 3])); if (q < R * (.75 + .5 * D[o + 7])) this.fell(t, [D[o] - x, 0, D[o + 2] - z], 500 * S * (1.4 - q / R)); if (S > .6 && q < R * 1.7 && hot < 4 && D[o + 7] > .35) { hot++; this.light(t); } });
  }
  /** sets trees within r alight; returns how many */
  ignite(x, z, r = 3) { let n = 0; this.near(x, z, r, t => { if (t.sp.trunk && this.light(t)) n++; }); return n; }
  light(t) { if (t.sp.prop || t.burn || this.fires.length >= 14) return false; const D = t.v.data, o = t.i * 8; if (D[o + 6] > 4) return false; t.burn = 1; this.F.keep(t.v, t.i); this.fires.push({ t, h: D[o + 6], u: 0, sent: false, spread: 2.5 + 3 * Math.random() }); return true; }
  update(dt) {
    if (!(dt > 0)) return; const F = this.F, T = F.hf; dt = Math.min(dt, .05); F.fast = this.falling.length > 0;
    for (let k = this.falling.length; k--;) { const f = this.falling[k], D = f.t.v.data, o = f.t.i * 8; f.age += dt; if (!(D[o + 3] > 0)) { this.falling.splice(k, 1); continue; } f.w += 1.5 * G9 / f.L * Math.sin(f.th) * dt; f.w *= Math.exp(-dt * .25); f.th += f.w * dt; const s = Math.sin(f.th), c = Math.cos(f.th), tx = D[o] + f.dx * s * f.L, tz = D[o + 2] + f.dz * s * f.L, ty = D[o + 1] + c * f.L, g = Math.max(T.heightAt(tx, tz), -1) + f.rest * Math.min(1, s * 1.2);
      if (f.w > .3 && this.solids) { const h = this.solids.raycast([D[o], D[o + 1] + .9, D[o + 2]], [f.dx * s, c, f.dz * s], f.L, { skip: f.t }); if (h && h.kind !== 'ground' && h.ref !== f.seen) { f.seen = h.ref; const v = f.w * (h.dist + .5), m = f.m * .4; this.solids.strike({ pos: h.point, dir: [f.dx * c, -s, f.dz * c], energy: .5 * m * v * v, impulse: m * v, radius: .3, mat: 'wood', what: 'fall', by: null }, h); if (/building|vessel|vehicle/.test(h.kind)) { f.w *= -.12; if (++f.n > 3) f.w = 0; } } }
      let low = ty < g; for (const q of [.3, .55, .8]) if (!low && f.age > .1 && D[o + 1] + c * f.L * q + f.R < T.heightAt(D[o] + f.dx * s * f.L * q, D[o + 2] + f.dz * s * f.L * q) + f.R * .6) low = true; // a rise in the ground carries the trunk
      if (low || f.th > 1.72) { if (f.w > .5) this.fx?.thud?.([tx, g, tz], f, D[o + 1]); f.th -= f.w * dt; f.w *= -.18; if (Math.abs(f.w) < .08 || ++f.n > 5) f.w = 0; } if (!f.w && f.age > .2 || f.age > 12) this.falling.splice(k, 1); D[o + 5] = code(f.a, f.th); F.force = true; }
    for (let k = this.fires.length; k--;) { const q = this.fires[k], t = q.t, D = t.v.data, o = t.i * 8; if (!(D[o + 3] > 0)) { this.fires.splice(k, 1); continue; } if (!q.sent) { q.sent = true; const s = D[o + 3], H = t.sp.trunk[1] * s * (D[o + 5] > 3 ? .2 : .85), m = this.mid(t, D[o + 5] > 3 ? 0 : H); T.onFire?.([[m[0], D[o + 1] + H, m[1], (t.sp.k === 'broad' || t.sp.k === 'gumbo' ? 1.1 : .7) * s + .3]]); }
      const n0 = Math.floor(q.u * 32); q.u = Math.min(1, q.u + dt / 11); const n = Math.floor(q.u * 32); if (n !== n0) { D[o + 6] = q.h + 8 * n; F.force = true; } if ((q.spread -= dt) < 0) { q.spread = 1e9; this.near(D[o], D[o + 2], 7, e => { if (e !== t && e.sp.trunk && Math.random() < .3) this.light(e); }); } if (q.u >= 1) { this.fires.splice(k, 1); const f = this.down.find(e => e.t === t); if (f && !this.falling.includes(f)) { f.rest = f.R; f.w = .05; f.n = 0; f.age = 0; this.falling.push(f); } else if (Math.random() < .4) this.fell(t, [Math.random() - .5, 0, Math.random() - .5], 0); } }
  }
  /** the first morning again; Flora.restore puts the numbers back */
  reset() { this.falling.length = this.down.length = this.fires.length = 0; this.F.fast = false; for (const [k, c] of this.cells) { let live = false; for (const t of c) { t.dmg = 0; t.burn = 0; live ||= t.live; } if (live) this.cells.set(k, c.filter(t => !t.live)); } }
}
