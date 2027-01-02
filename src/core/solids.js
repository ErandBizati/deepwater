// One question-and-damage layer over everything solid: land, ships, loose objects and whatever a system adds (buildings, vehicles, people, monsters).
// No three import: node tests can load it. See DESIGN3.md, "Solids".
import { toLocal, dirToWorld } from '../sim/math.js';
const l3 = [0, 0, 0], n3 = [0, 0, 0], v3 = [0, 0, 0], DOWN = [0, -1, 0], O3 = [0, 0, 0];
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export class Solids {
  constructor(G) { this.G = G; this.providers = []; this.pool = []; this.n = 0; this.fails = 0; }
  /** p = { id, raycast?(o, d, max) -> hit | null, sphere?(x, y, z, r, add), strike?(s, hit) -> anything truthy when it took the blow, clear? }. hit = { point, normal, dist, kind, ref, mat?, vel? } */
  add(p) { this.providers.push(p); return () => { const i = this.providers.indexOf(p); if (i >= 0) this.providers.splice(i, 1); }; }
  _try(p, f, a, b, c, d, e, g) { try { return p[f](a, b, c, d, e, g); } catch (e) { if (this.fails++ < 20) console.error('solids ' + p.id + '.' + f, e); return null; } }
  terrainNormal(x, z, o = [0, 1, 0]) { const T = this.G.terrain, e = 1, a = T.heightAt(x - e, z) - T.heightAt(x + e, z), b = T.heightAt(x, z - e) - T.heightAt(x, z + e), l = Math.hypot(a, 2 * e, b); o[0] = a / l; o[1] = 2 * e / l; o[2] = b / l; return o; }
  /** Nearest solid thing on a ray (d of length 1). skip: a ref to pass through (the shooter, his car). only: array of kinds. The sea is not solid: ask G.ocean. */
  raycast(o, d, max = 1000, { skip = null, only = null } = {}) {
    let best = null, lim = max; const want = k => !only || only.includes(k);
    if (want('ground')) { const t = this.rayGround(o, d, lim); if (t >= 0) { lim = t; const x = o[0] + d[0] * t, z = o[2] + d[2] * t; best = { point: [x, o[1] + d[1] * t, z], normal: null, dist: t, kind: 'ground', ref: null, mat: 'ground', vel: O3 }; } }
    if (want('vessel') || want('prop')) { const h = this.G.world.raycast(o, d, lim, !want('prop')); if (h && h.dist < lim && (h.vessel ? want('vessel') && h.vessel !== skip : h.prop !== skip)) { lim = h.dist; h.kind = h.vessel ? 'vessel' : 'prop'; h.ref = h.vessel || h.prop; const p = h.point; if (h.vessel) { h.vel = [0, 0, 0]; h.vessel.bodies[h.body].velAt(p[0], p[1], p[2], h.vel); } else h.vel = h.prop.vel; best = h; } }
    for (const p of this.providers) if (p.raycast) { const h = this._try(p, 'raycast', o, d, lim, skip); if (h && h.dist < lim && h.ref !== skip && want(h.kind)) { lim = h.dist; h.vel ||= O3; best = h; } }
    if (best && best.kind === 'ground' && !best.normal) best.normal = this.terrainNormal(best.point[0], best.point[2]); // only when it is the land that was hit
    return best;
  }
  rayGround(o, d, max) { // steps grow with the height above the land, then bisection
    const T = this.G.terrain; const T0 = T.heightAt(o[0], o[2]); let t = 0, h = o[1] - T0; if (h < 0) return -1; const hs = Math.hypot(d[0], d[2]); // T0: straight up or down: one place, one height
    for (let i = 0; i < 400 && t < max; i++) {
      if (d[1] >= 0 && o[1] + d[1] * t > 400) return -1; const s = Math.max(.35, h / (Math.max(0, -d[1]) + hs * 1.6 + .02) * .8), n = Math.min(max, t + s), y = o[1] + d[1] * n - (hs === 0 ? T0 : T.heightAt(o[0] + d[0] * n, o[2] + d[2] * n));
      if (y < 0) { let a = t, b = n; for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (o[1] + d[1] * m < (hs === 0 ? T0 : T.heightAt(o[0] + d[0] * m, o[2] + d[2] * m))) b = m; else a = m; } return b; }
      if (n >= max) return -1; t = n; h = y; } return -1;
  }
  /** What a foot at height y would stand on: highest surface not above y + up, not below y - down. null = nothing there. */
  groundAt(x, y, z, up = .5, down = 3, skip = null) { return this.raycast([x, y + up, z], DOWN, up + down, { skip }); }
  /** Contacts of a sphere, deepest first is NOT promised. Returns an array valid until the next call: { nx, ny, nz (out of the solid), depth, x, y, z, kind, ref, mat, vx, vy, vz }. */
  sphere(x, y, z, r, skip = null) {
    this.n = 0; const G = this.G, add = this._add ||= (nx, ny, nz, depth, px, py, pz, kind, ref, mat, vx = 0, vy = 0, vz = 0) => { if (ref && ref === this.skip || !(depth > 0)) return; const c = this.pool[this.n] ||= {}; this.n++; c.nx = nx; c.ny = ny; c.nz = nz; c.depth = depth; c.x = px; c.y = py; c.z = pz; c.kind = kind; c.ref = ref; c.mat = mat; c.vx = vx; c.vy = vy; c.vz = vz; }; this.skip = skip;
    const g = G.terrain.heightAt(x, z); if (y - r < g + .5) { this.terrainNormal(x, z, n3); const q = (y - g) * n3[1]; add(n3[0], n3[1], n3[2], r - q, x - n3[0] * q, y - n3[1] * q, z - n3[2] * q, 'ground', null, 'ground'); }
    for (const V of G.world.vessels) if (V !== skip) for (const b of V.bodies) if (b.alive && !b.pending) this.hull(V, b, x, y, z, r, add);
    for (const p of G.world.props) if (p.alive && p !== skip && !p.ghost) this.box(p, x, y, z, r, add);
    for (const p of this.providers) if (p.sphere) this._try(p, 'sphere', x, y, z, r, add, skip); this.skip = null;
    const out = this.out ||= []; out.length = this.n; for (let i = 0; i < this.n; i++) out[i] = this.pool[i]; return out;
  }
  hull(V, b, x, y, z, r, add) {
    const A = b.aabb; if (b.age > .05 && (x + r < A[0] - 1 || x - r > A[3] + 1 || y + r < A[1] - 1 || y - r > A[4] + 1 || z + r < A[2] - 1 || z - r > A[5] + 1)) return; V.toRest(b, x, y, z, l3); const bp = V.bp, c = bp.cell, O = bp.origin, { nx, ny, nz } = bp, X = l3[0] - O[0], Y = l3[1] - O[1], Z = l3[2] - O[2];
    const i0 = Math.max(0, Math.floor((X - r) / c)), i1 = Math.min(nx - 1, Math.floor((X + r) / c)), j0 = Math.max(0, Math.floor((Y - r) / c)), j1 = Math.min(ny - 1, Math.floor((Y + r) / c)), k0 = Math.max(0, Math.floor((Z - r) / c)), k1 = Math.min(nz - 1, Math.floor((Z + r) / c));
    let sx = 0, sy = 0, sz = 0, deep = 0, w = 0; for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0, v = i0 + nx * (j + ny * k); i <= i1; i++, v++) { if (!V.integrity[v] || V.owner[v] !== b.index) continue; const dx = X - clamp(X, i * c, i * c + c), dy = Y - clamp(Y, j * c, j * c + c), dz = Z - clamp(Z, k * c, k * c + c), d = Math.hypot(dx, dy, dz); if (d >= r) continue; const p = r - d; if (d > 1e-5) { const q = p / d; sx += dx * q; sy += dy * q; sz += dz * q; } else { sx += X - (i + .5) * c; sy += Y - (j + .5) * c; sz += Z - (k + .5) * c; } if (p > deep) deep = p; w++; }
    if (!w) return; let l = Math.hypot(sx, sy, sz); if (l < 1e-6) { sy = 1; l = 1; } dirToWorld(b.M, sx / l, sy / l, sz / l, n3); const px = x - n3[0] * (r - deep), py = y - n3[1] * (r - deep), pz = z - n3[2] * (r - deep); b.velAt(px, py, pz, v3); add(n3[0], n3[1], n3[2], deep, px, py, pz, 'vessel', V, 'steel', v3[0], v3[1], v3[2]);
  }
  box(p, x, y, z, r, add) { const P = p.p || p.pos, R = p.rad + r; let dx = x - P[0], dy = y - P[1], dz = z - P[2]; if (dx * dx + dy * dy + dz * dz > R * R) return; const [a, b, c, w] = p.quat, s = p.size; // into the box: rotate by the inverse
    const rot = (X, Y, Z, k, o) => { const tx = 2 * (k * b * Z - k * c * Y), ty = 2 * (k * c * X - k * a * Z), tz = 2 * (k * a * Y - k * b * X); o[0] = X + w * tx + (k * b * tz - k * c * ty); o[1] = Y + w * ty + (k * c * tx - k * a * tz); o[2] = Z + w * tz + (k * a * ty - k * b * tx); return o; };
    rot(dx, dy, dz, -1, l3); const hx = s[0] / 2, hy = s[1] / 2, hz = s[2] / 2, qx = clamp(l3[0], -hx, hx), qy = clamp(l3[1], -hy, hy), qz = clamp(l3[2], -hz, hz); let ex = l3[0] - qx, ey = l3[1] - qy, ez = l3[2] - qz, d = Math.hypot(ex, ey, ez), deep; if (d >= r) return;
    if (d > 1e-5) { ex /= d; ey /= d; ez /= d; deep = r - d; } else { const ox = hx - Math.abs(l3[0]), oy = hy - Math.abs(l3[1]), oz = hz - Math.abs(l3[2]), m = Math.min(ox, oy, oz); ex = ey = ez = 0; if (m === ox) ex = Math.sign(l3[0]) || 1; else if (m === oy) ey = Math.sign(l3[1]) || 1; else ez = Math.sign(l3[2]) || 1; deep = r + m; }
    rot(ex, ey, ez, 1, n3); const q = r - deep; add(n3[0], n3[1], n3[2], deep, x - n3[0] * q, y - n3[1] * q, z - n3[2] * q, 'prop', p, p.kind, p.vel[0], p.vel[1], p.vel[2]); }
  /** One blow at one place: a bullet, a car's bumper, a tentacle, a spell bolt. s = { pos, dir (unit), energy J, impulse N s, radius, mat?, what?: 'bullet'|'blade'|'blunt'|'fragment'|'magic'..., by? }. Goes to whoever owns hit (from raycast or sphere). */
  strike(s, hit) {
    if (!hit) return null; if (hit.kind === 'vessel' || hit.kind === 'prop') { if (hit.kind === 'vessel' && s.what !== 'bullet') return this.G.world.strike(s); this.G.world.push(s.pos, [s.dir[0] * s.impulse, s.dir[1] * s.impulse, s.dir[2] * s.impulse]); return true; }
    if (hit.kind === 'ground') return this.G.terrain.strike?.(s) ?? null; for (const p of this.providers) if (p.strike) { const q = this._try(p, 'strike', s, hit); if (q) return q; } return null;
  }
}
