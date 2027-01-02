// Fast typed-array mesh builder. One vertex stream for a whole ship; every vertex carries material id, seed, rust/aux, motion id and room.
export const M = { PAINT: 0, HULL: 1, WHITE: 2, WOOD: 3, WIN: 4, PORT: 5, BRASS: 6, RUBBER: 7, CABIN: 8, FLOOR: 9, MACH: 10, GLASS: 11, CORR: 12, ICE: 13, TEXT: 14, LAMP: 15, WIRE: 16, DECK: 17, GEL: 18, CLOTH: 19, GRAVEL: 20, GRATE: 21, DENIM: 22, TORN: 23, WININ: 24 };
const sq = v => Math.round(Math.sqrt(Math.min(1, Math.max(0, v))) * 255); // colours are linear in, stored gamma 2
export const hex = h => [16, 8, 0].map(s => Math.pow(((h >> s) & 255) / 255, 2.2));
const BEVEL = new Set([M.PAINT, M.GEL, M.WOOD, M.CLOTH, M.MACH, M.RUBBER, M.BRASS]);
export class Mesher {
  constructor(cap = 200000) {
    this.cap = cap; this.nv = 0; this.wires = []; this.spans = []; this.group = 0; this.pos = new Float32Array(cap * 3); this.nor = new Int8Array(cap * 4); this.uv = new Float32Array(cap * 2); this.col = new Uint8Array(cap * 4); this.info = new Uint8Array(cap * 4); this.room = new Int16Array(cap);
    this.idx = [new Uint32Array(cap * 2), new Uint32Array(cap * 2), new Uint32Array(6000)]; this.ni = [0, 0, 0]; this.layer = 0;
    this.mat = 0; this.seed = 0; this.aux = 0; this.move = 0; this.rm = -1; this.c = [200, 200, 200]; this.ao = 255; this.bend = null; this.T = null; this.stack = []; this.auxFn = null; this.flip = false; this.panes = []; this.fits = null;
  }
  set(mat, color, o = {}) { this.mat = mat; if (color) this.c = [sq(color[0]), sq(color[1]), sq(color[2])]; this.ao = Math.round((o.ao ?? 1) * 255); this.aux = o.aux ?? 0; this.seed = o.seed ?? 0; this.auxFn = null; return this; }
  // transforms: position + yaw(y) pitch(z) roll(x) + scale
  push(x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0, s = 1, sy = s, sz = s) {
    const cy = Math.cos(yaw), sY = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    // R = Ry(yaw) * Rz(pitch) * Rx(roll)
    const t = [cy * cp * s, (-cy * sp * cr + sY * sr) * sy, (cy * sp * sr + sY * cr) * sz, x, sp * s, cp * cr * sy, -cp * sr * sz, y, -sY * cp * s, (sY * sp * cr + cy * sr) * sy, (-sY * sp * sr + cy * cr) * sz, z];
    this.stack.push(this.T); const p = this.T; let m = t;
    if (p) { m = new Array(12); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) m[r * 4 + c] = p[r * 4] * t[c] + p[r * 4 + 1] * t[4 + c] + p[r * 4 + 2] * t[8 + c] + (c === 3 ? p[r * 4 + 3] : 0); }
    this.T = m; this.det = Math.sign(s * sy * sz); return this;
  }
  pop() { this.T = this.stack.pop(); return this; }
  grow() { const g = (a, C, n) => { const b = new C(a.length * 2); b.set(a); return b; }; this.cap *= 2; this.pos = g(this.pos, Float32Array); this.nor = g(this.nor, Int8Array); this.uv = g(this.uv, Float32Array); this.col = g(this.col, Uint8Array); this.info = g(this.info, Uint8Array); this.room = g(this.room, Int16Array); }
  v(x, y, z, nx, ny, nz, u, w) {
    if (this.nv >= this.cap) this.grow(); const i = this.nv++, t = this.T;
    if (t) { const X = t[0] * x + t[1] * y + t[2] * z + t[3], Y = t[4] * x + t[5] * y + t[6] * z + t[7], Z = t[8] * x + t[9] * y + t[10] * z + t[11], A = t[0] * nx + t[1] * ny + t[2] * nz, B = t[4] * nx + t[5] * ny + t[6] * nz, C = t[8] * nx + t[9] * ny + t[10] * nz; x = X; y = Y; z = Z; nx = A; ny = B; nz = C; }
    if (this.bend) y += this.bend(x);
    let l = Math.sqrt(nx * nx + ny * ny + nz * nz); if (!(l > 1e-9)) { nx = 0; ny = l = 1; nz = 0; } /* a tip without a face: never a zero normal, the shaders normalise it */ l = 127 / l; this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z; this.nor[i * 4] = nx * l; this.nor[i * 4 + 1] = ny * l; this.nor[i * 4 + 2] = nz * l;
    this.uv[i * 2] = u; this.uv[i * 2 + 1] = w; this.col[i * 4] = this.c[0]; this.col[i * 4 + 1] = this.c[1]; this.col[i * 4 + 2] = this.c[2]; this.col[i * 4 + 3] = this.ao;
    this.info[i * 4] = this.mat; this.info[i * 4 + 1] = this.seed; this.info[i * 4 + 2] = this.auxFn ? this.auxFn(x, y, z) : this.aux; this.info[i * 4 + 3] = this.move; this.room[i] = this.rm; return i;
  }
  tri(a, b, c) { const L = this.layer; let I = this.idx[L], n = this.ni[L]; if (n + 3 > I.length) { const g = new Uint32Array(I.length * 2); g.set(I); this.idx[L] = I = g; } I[n] = a; I[n + 1] = b; I[n + 2] = c; this.ni[L] = n + 3; }
  q4(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  quad(a, b, c, d, uv) { // counter-clockwise seen from outside; uv in metres unless given
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const w = Math.hypot(ux, uy, uz), h = Math.hypot(vx, vy, vz), t = uv || [0, 0, w, 0, w, h, 0, h];
    const A = this.v(...a, nx, ny, nz, t[0], t[1]), B = this.v(...b, nx, ny, nz, t[2], t[3]), C = this.v(...c, nx, ny, nz, t[4], t[5]), D = this.v(...d, nx, ny, nz, t[6], t[7]); this.q4(A, B, C, D);
  }
  // flat parallelogram tessellated so dents and cuts follow it. o origin, u,v edge vectors
  sheet(o, u, v, su = 2, sv = 2, uv0 = [0, 0]) {
    const U = Math.hypot(...u), V = Math.hypot(...v), nu = Math.max(1, Math.round(U / su)), nv = Math.max(1, Math.round(V / sv)), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], b = this.nv;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const s = i / nu, t = j / nv; this.v(o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t, n[0], n[1], n[2], uv0[0] + U * s, uv0[1] + V * t); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = b + j * (nu + 1) + i; this.q4(a, a + 1, a + nu + 2, a + nu + 1); }
  }
  box(x, y, z, sx, sy, sz, tess = 1e9, skip = '') {
    const a = sx / 2, b = sy / 2, c = sz / 2, lo = Math.min(sx, sy, sz), hi = Math.max(sx, sy, sz); if (hi <= tess * 1.49 && lo > .035 && hi < 9 && !this.layer && !this.sharp && (skip === '' || skip === 'b') && BEVEL.has(this.mat)) return this.bevel(x, y, z, a, b, c, Math.min(.035, lo * .16), skip === 'b');
    if (!skip.includes('s')) this.sheet([x - a, y - b, z + c], [sx, 0, 0], [0, sy, 0], tess, tess); if (!skip.includes('p')) this.sheet([x + a, y - b, z - c], [-sx, 0, 0], [0, sy, 0], tess, tess);
    if (!skip.includes('f')) this.sheet([x + a, y - b, z + c], [0, 0, -sz], [0, sy, 0], tess, tess); if (!skip.includes('a')) this.sheet([x - a, y - b, z - c], [0, 0, sz], [0, sy, 0], tess, tess);
    if (!skip.includes('t')) this.sheet([x - a, y + b, z + c], [sx, 0, 0], [0, 0, -sz], tess, tess); if (!skip.includes('b')) this.sheet([x - a, y - b, z - c], [sx, 0, 0], [0, 0, sz], tess, tess);
  }
  /** Box with broken edges: the 24 corners keep the normals of their faces, the narrow strips between them shade as a round edge. Same number of vertices as a plain box. open: no underside. */
  bevel(x, y, z, a, b, c, r, open) {
    const H = [a, b, c], V = [], b0 = this.nv; for (let f = 0; f < 6; f++) { const ax = f >> 1, s = f & 1 ? 1 : -1, u = (ax + 1) % 3, v = (ax + 2) % 3; for (let k = 0; k < 4; k++) { const p = [0, 0, 0], n = [0, 0, 0], su = k & 1 ? 1 : -1, sv = k & 2 ? 1 : -1; n[ax] = s; p[ax] = s * H[ax]; p[u] = su * (H[u] - r); p[v] = sv * (H[v] - r); if (open && ax !== 1 && p[1] < 0) p[1] = -H[1]; const up = ax === 1 ? [p[0], p[2]] : [p[ax === 0 ? 2 : 0], p[1]]; V.push(this.v(x + p[0], y + p[1], z + p[2], n[0], n[1], n[2], up[0] + H[ax === 0 ? 2 : 0], up[1] + H[ax === 1 ? 2 : 1])); } }
    const at = (ax, s, q) => { const u = (ax + 1) % 3, v = (ax + 2) % 3; return b0 + ax * 2 + (s > 0 ? 1 : 0) + 0 * u + ((ax * 2 + (s > 0 ? 1 : 0)) * 3) + (q[u] > 0 ? 1 : 0) + (q[v] > 0 ? 2 : 0); };
    for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) { if (open && ax === 1 && s < 0) continue; const i = b0 + (ax * 2 + (s > 0 ? 1 : 0)) * 4; s > 0 ? this.q4(i, i + 1, i + 3, i + 2) : this.q4(i, i + 2, i + 3, i + 1); }
    for (let e = 0; e < 3; e++) { const p = (e + 1) % 3, q = (e + 2) % 3; for (const sp of [-1, 1]) for (const sq of [-1, 1]) { if (open && (p === 1 && sp < 0 || q === 1 && sq < 0)) continue; const A = [0, 0, 0], B = [0, 0, 0]; A[p] = B[p] = sp; A[q] = B[q] = sq; A[e] = -1; B[e] = 1; const a0 = at(p, sp, A), a1 = at(p, sp, B), b1 = at(q, sq, B), c0 = at(q, sq, A); sp * sq > 0 ? this.q4(a0, b1 && c0, b1, a1) : this.q4(a0, a1, b1, c0); } }
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { if (open && sy < 0) continue; const q = [sx, sy, sz], i = at(0, sx, q), j = at(1, sy, q), k = at(2, sz, q); sx * sy * sz > 0 ? this.tri(i, j, k) : this.tri(i, k, j); }
  }
  // rounded-edge box: soft highlights for furniture, consoles, cushions
  rbox(x, y, z, sx, sy, sz, r = 0.05, n = 2, shape = null) {
    const ax = sx / 2 - r, ay = sy / 2 - r, az = sz / 2 - r, N = n + 1, S = 2 * N;
    const face = (f) => { const b = this.nv; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const P = t => t < N ? -1 : 1, Q = t => (t < N ? t / n - 1 : (t - N) / n); let p = f(P(i) , P(j)), d = f(Q(i), Q(j), true);
      const l = Math.hypot(d[0], d[1], d[2]); d = [d[0] / l, d[1] / l, d[2] / l]; let X = p[0] * ax + d[0] * r, Y = p[1] * ay + d[1] * r, Z = p[2] * az + d[2] * r; if (shape) [X, Y, Z] = shape(X, Y, Z); this.v(x + X, y + Y, z + Z, d[0], d[1], d[2], i < N ? X : X, Math.abs(d[1]) > .7 ? Z : Y); }
      for (let j = 0; j < S - 1; j++) for (let i = 0; i < S - 1; i++) { const a = b + j * S + i; this.q4(a, a + 1, a + S + 1, a + S); } };
    face((u, v) => [u, v, 1]); face((u, v) => [-u, v, -1]); face((u, v) => [1, v, -u]); face((u, v) => [-1, v, u]); face((u, v) => [u, 1, -v]); face((u, v) => [u, -1, v]);
  }
  grid(nu, nv, f, uvf, closeU = false, flip = false) { // f(i/nu, j/nv) -> [x,y,z]; smooth normals
    const b = this.nv, W = nu + 1, P = new Float64Array(W * (nv + 1) * 3), Nn = new Float64Array(P.length);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const p = f(i / nu, j / nv), k = (j * W + i) * 3; P[k] = p[0]; P[k + 1] = p[1]; P[k + 2] = p[2]; }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = (j * W + i) * 3, B = a + 3, c = a + W * 3 + 3, d = a + W * 3;
      const ux = P[c] - P[a], uy = P[c + 1] - P[a + 1], uz = P[c + 2] - P[a + 2], vx = P[d] - P[B], vy = P[d + 1] - P[B + 1], vz = P[d + 2] - P[B + 2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (flip) { nx = -nx; ny = -ny; nz = -nz; }
      for (const k of [a, B, c, d]) { Nn[k] += nx; Nn[k + 1] += ny; Nn[k + 2] += nz; } }
    if (closeU) for (let j = 0; j <= nv; j++) { const a = j * W * 3, d = a + nu * 3; for (let t = 0; t < 3; t++) Nn[a + t] = Nn[d + t] = Nn[a + t] + Nn[d + t]; }
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const k = (j * W + i) * 3, t = uvf ? uvf(i / nu, j / nv, P[k], P[k + 1], P[k + 2]) : [i / nu, j / nv]; this.v(P[k], P[k + 1], P[k + 2], Nn[k], Nn[k + 1], Nn[k + 2], t[0], t[1]); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = b + j * W + i; flip ? this.q4(a, a + W, a + W + 1, a + 1) : this.q4(a, a + 1, a + W + 1, a + W); }
    if (this.mat === M.CABIN && this.seed !== 99) { let lo = 1e9; for (let i = b; i < this.nv; i++) lo = Math.min(lo, this.uv[i * 2 + 1]); for (let i = b; i < this.nv; i++) this.uv[i * 2 + 1] -= lo; } // panelling starts at the floor
  }
  // tube swept along points; radii scalar or per point; [rx, rz] squash optional
  sweep(pts, rad, seg = 8, caps = true) {
    const n = pts.length, W = seg + 1, base = this.nv, spar = this.mat === M.WOOD, aux0 = this.aux; if (spar) this.aux = 200; /* a spar or rail: grain along it, no planks */ let px = 0, py = 0, pz = 0, len = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], p = pts[i]; let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
      if (!i) { if (Math.abs(ty) < 0.9) { px = tz; py = 0; pz = -tx; } else { px = 1; py = 0; pz = 0; } } const d = px * tx + py * ty + pz * tz; px -= d * tx; py -= d * ty; pz -= d * tz; const m = Math.hypot(px, py, pz) || 1; px /= m; py /= m; pz /= m;
      const qx = ty * pz - tz * py, qy = tz * px - tx * pz, qz = tx * py - ty * px, r = Array.isArray(rad) ? rad[i] : rad; if (i) len += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]);
      const rn = Array.isArray(rad) && n > 1 ? (rad[Math.max(0, i - 1)] - rad[Math.min(n - 1, i + 1)]) / l : 0;
      for (let k = 0; k <= seg; k++) { const h = k / seg * 6.283185, c = Math.cos(h), s = Math.sin(h), x = px * c + qx * s, y = py * c + qy * s, z = pz * c + qz * s; this.v(p[0] + x * r, p[1] + y * r, p[2] + z * r, x + tx * rn, y + ty * rn, z + tz * rn, spar ? len : h * r, spar ? h * r : len); }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) { const a = base + i * W + k; this.q4(a, a + 1, a + W + 1, a + W); }
    if (caps) for (const e of [0, n - 1]) { const p = pts[e], q = pts[e ? n - 2 : 1], x = p[0] - q[0], y = p[1] - q[1], z = p[2] - q[2], r = Array.isArray(rad) ? rad[e] : rad; if (r < 1e-4) continue; const s = base + e * W, c = this.v(p[0], p[1], p[2], x, y, z, 0, 0), T = this.T, B = this.bend; this.T = null; this.bend = null; const f = this.nv; const nn = [this.nor[c * 4], this.nor[c * 4 + 1], this.nor[c * 4 + 2]];
      for (let k = 0; k <= seg; k++) { const j = (s + k) * 3; this.v(this.pos[j], this.pos[j + 1], this.pos[j + 2], ...nn, r, 0); } this.T = T; this.bend = B; for (let k = 0; k < seg; k++) e ? this.tri(c, f + k, f + k + 1) : this.tri(c, f + k + 1, f + k); }
    this.aux = aux0;
  }
  cyl(a, b, r0, r1 = r0, seg = 10, caps = true) { this.sweep([a, b], [r0, r1], seg, caps); }
  wire(pts, r = 0.012, seg = 3) { const m = this.mat, a = this.aux; this.mat = M.WIRE; this.aux = Math.min(255, Math.round(r * 1000)); const v0 = this.nv; this.sweep(pts, r, seg, false); if (!this.move && !this.layer) this.wires.push(v0, this.nv, seg + 1, this.group); this.mat = m; this.aux = a; }
  /** The same thin round bar as detail of the ship (rails, ladders, nets, whip aerials, boat gear): it goes with the plating it stands on, never parts as a wire. */
  rod(pts, r = 0.012, seg = 3) { const n = this.wires.length; this.wire(pts, r, seg); this.wires.length = n; }
  /** Everything fn draws is one free span between a and b (ship axes): an aerial with its spreaders. It parts as one. */
  span(a, b, fn) { const S = { a, b, v0: this.nv, v1: 0 }; this.spans.push(S); this.group = this.spans.length; fn(); this.group = 0; S.v1 = this.nv; }
  lathe(prof, seg = 16, sx = 1, sz = 1, arc = 6.283185) { // prof [[r,y],...] bottom to top, outward normals
    this.grid(seg, prof.length - 1, (u, v) => { const p = prof[Math.round(v * (prof.length - 1))], h = -u * arc; return [Math.cos(h) * p[0] * sx, p[1], Math.sin(h) * p[0] * sz]; }, (u, v) => { const p = prof[Math.round(v * (prof.length - 1))]; return [u * arc * Math.max(.05, p[0]), p[1]]; }, arc > 6.28);
  }
  dome(r, h, seg = 12, rings = 5, sx = 1, sz = 1) { const p = []; for (let i = 0; i <= rings; i++) { const a = i / rings * 1.5708; p.push([Math.cos(a) * r + 1e-5, Math.sin(a) * h]); } this.lathe(p, seg, sx, sz); }
  disc(c, n, r, seg = 12, uv11 = false) { const p = Math.abs(n[1]) < .9 ? [n[2], 0, -n[0]] : [1, 0, 0], l = Math.hypot(...p), a = p.map(v => v / l), b = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]]; const o = this.v(...c, ...n, 0, 0), f = this.nv; for (let i = 0; i <= seg; i++) { const h = i / seg * 6.283185, C = Math.cos(h), S = Math.sin(h); this.v(c[0] + (a[0] * C + b[0] * S) * r, c[1] + (a[1] * C + b[1] * S) * r, c[2] + (a[2] * C + b[2] * S) * r, ...n, C * (uv11 ? 1 : r), S * (uv11 ? 1 : r)); } for (let i = 0; i < seg; i++) this.tri(o, f + i, f + i + 1); }
  // decal quad on a surface: centre, right vector, up vector (half extents), pushed off the surface; uv -1..1
  decal(c, r, u, off = 0.02) { const n = [r[1] * u[2] - r[2] * u[1], r[2] * u[0] - r[0] * u[2], r[0] * u[1] - r[1] * u[0]], l = off / (Math.hypot(...n) || 1), p = (s, t) => [c[0] + r[0] * s + u[0] * t + n[0] * l, c[1] + r[1] * s + u[1] * t + n[1] * l, c[2] + r[2] * s + u[2] * t + n[2] * l]; this.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), [-1, -1, 1, -1, 1, 1, -1, 1]);
    if (this.mat === M.WIN || this.mat === M.PORT) { // every pane is registered for shattering; panes backed by a room get a twin seen from inside
      const v0 = this.nv - 4, P = this.pos, k = v0 * 3; this.panes.push(v0); if (this.layer || this.rm < 0 || this.move) return;
      const T = this.T, B = this.bend, a = this.aux, mt = this.mat, L = this.layer; this.T = null; this.bend = null; this.layer = 1; this.mat = M.WININ; this.aux = mt === M.PORT ? 1 : 0;
      const g = i => [P[k + i * 3], P[k + i * 3 + 1], P[k + i * 3 + 2]], p0 = g(0), p1 = g(1), p2 = g(2), p3 = g(3), e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]], w = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], q = -(off + .07) / (Math.hypot(...w) || 1), s = p => [p[0] + w[0] * q, p[1] + w[1] * q, p[2] + w[2] * q];
      this.quad(s(p1), s(p0), s(p3), s(p2), [1, -1, -1, -1, -1, 1, 1, 1]); this.T = T; this.bend = B; this.layer = L; this.mat = mt; this.aux = a; } }
  finish(bp, anchor) { // -> typed arrays plus per-triangle and per-vertex anchor cells
    const nv = this.nv, nE = this.ni[0], n = nE + this.ni[1], index = new Uint32Array(n); index.set(this.idx[0].subarray(0, nE)); index.set(this.idx[1].subarray(0, this.ni[1]), nE);
    const { nx, ny, nz, cell, origin } = bp, vc = new Uint32Array(nv), P = this.pos, ic = 1 / cell;
    for (let i = 0; i < nv; i++) { let a = (P[i * 3] - origin[0]) * ic | 0, b = (P[i * 3 + 1] - origin[1]) * ic | 0, c = (P[i * 3 + 2] - origin[2]) * ic | 0; a = a < 0 ? 0 : a >= nx ? nx - 1 : a; b = b < 0 ? 0 : b >= ny ? ny - 1 : b; c = c < 0 ? 0 : c >= nz ? nz - 1 : c; vc[i] = a + nx * (b + ny * c); }
    // interior surfaces learn which room lights them
    const rl = bp.room, C4 = this.col, inner = new Uint8Array(nv), out = new Uint8Array(nv); for (let i = nE; i < n; i++) inner[index[i]] = 1; // only the interior layer is lit by rooms
    const G = new Float32Array(nv * 3); for (let t = nE; t < n; t += 3) { const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3; for (let e = 0; e < 3; e++) { const q = (P[a + e] + P[b + e] + P[c + e]) / 3; G[a + e] += q - P[a + e]; G[b + e] += q - P[b + e]; G[c + e] += q - P[c + e]; } } // a corner looks for its room from inside its own surface, not from the partition it touches
    for (let i = 0; i < nv; i++) if (inner[i]) { const l = Math.hypot(G[i * 3], G[i * 3 + 1], G[i * 3 + 2]), k = l > .05 * cell ? .3 * cell / l : 0; G[i * 3] *= k; G[i * 3 + 1] *= k; G[i * 3 + 2] *= k; }
    if (bp.rooms.length) for (let i = 0; i < nv; i++) { const mt = this.info[i * 4]; if (this.room[i] >= 0) continue; if (!inner[i]) { if (mt === M.HULL || mt === M.WHITE || mt === M.WOOD || mt === M.DECK) out[i] = 1; else continue; } else if (C4[i * 4 + 3] >= 153) continue; const N = this.nor, at = (d, dy = 0) => { const a = Math.floor((P[i * 3] + G[i * 3] + N[i * 4] / 127 * d - origin[0]) * ic), b = Math.floor((P[i * 3 + 1] + G[i * 3 + 1] + N[i * 4 + 1] / 127 * d - origin[1]) * ic) + dy, e = Math.floor((P[i * 3 + 2] + G[i * 3 + 2] + N[i * 4 + 2] / 127 * d - origin[2]) * ic); return a < 0 || b < 0 || e < 0 || a >= nx || b >= ny || e >= nz ? -1 : rl[a + nx * (b + ny * e)]; };
      let r = -1; for (let k = 1; k < 7 && r < 0; k++) { if (!out[i]) r = at(k * .5 * cell); if (r < 0) r = at(-k * .5 * cell); if (r < 0) r = at(-k * .5 * cell, -1); if (r < 0) r = at(-k * .5 * cell, 1); } // the room the surface faces; outer plating: the room behind it, seen on its back
      if (r < 0) { const c = vc[i]; for (const d of [0, nx, -nx, 1, -1, nx * ny, -nx * ny, 2 * nx]) { const e = c + d; if (e >= 0 && e < rl.length && rl[e] >= 0) { r = rl[e]; break; } } } this.room[i] = r; }
    if (bp.rooms.length) for (let k = 0; k < 3; k++) for (let t = 0; t < n; t += 3) { const a = index[t], b = index[t + 1], c = index[t + 2], r = Math.max(this.room[a], this.room[b], this.room[c]); if (r < 0 || t < nE && !out[a]) continue; for (const v of [a, b, c]) if (this.room[v] === -1 && (out[v] || C4[v * 4 + 3] < 153)) this.room[v] = r; } // no corner of a room's wall counts as open air: that lit whole triangles as if they stood outside
    return { glass: this.ni[2] ? this.idx[2].slice(0, this.ni[2]) : null, nv, position: P.slice(0, nv * 3), normal: this.nor.slice(0, nv * 4), uv: this.uv.slice(0, nv * 2), color: this.col.slice(0, nv * 4), info: this.info.slice(0, nv * 4), room: Float32Array.from(this.room.subarray(0, nv), (r, i) => r >= 0 && out[i] ? r + .25 : r), index, exterior: nE, vertCell: vc, panes: Uint32Array.from(this.panes), wires: Int32Array.from(this.wires), spans: this.spans, fits: this.fits };
  }
}
export class Coarse extends Mesher { // the same model with fewer facets, for a distance
  low = true; // false: everything as drawn; 2: aircraft on a deck, where nothing under 20 cm is seen at the change-over
  box(x, y, z, a, b, c, t, k) { if (this.low !== 2) return super.box(x, y, z, a, b, c, t, k); if (Math.max(a, b, c) < .2) return; const q = this.sharp; this.sharp = true; super.box(x, y, z, a, b, c, t, k); this.sharp = q; }
  cyl(a, b, r0, r1 = r0, n = 10, caps = true) { if (this.low === 2 && Math.max(r0, r1) < .06 && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < .25) return; super.cyl(a, b, r0, r1, n, caps); }
  grid(nu, nv, f, uvf, c, fl) { if (!this.low) return super.grid(nu, nv, f, uvf, c, fl); super.grid(nu >= 12 ? Math.max(8, Math.round(nu * .42)) : nu, nv >= 20 ? Math.round(nv * .42) : nv, f, uvf, c, fl); }
  sweep(p, r, s = 8, c = true) { if (!this.low) return super.sweep(p, r, s, c); const m = Array.isArray(r) ? Math.max(...r) : r; if (m < .014) return; if (p.length > 9 && !Array.isArray(r)) p = p.filter((_, i) => i % 2 === 0 || i === p.length - 1); super.sweep(p, r, Math.max(4, Math.round(s * .5)), c); }
  rbox(x, y, z, a, b, c, r, n, sh) { if (!this.low) return super.rbox(x, y, z, a, b, c, r, n, sh); if (Math.max(a, b, c) < .06) return; r > .04 ? super.rbox(x, y, z, a, b, c, r, 1, sh) : this.box(x, y, z, a, b, c); }
}
