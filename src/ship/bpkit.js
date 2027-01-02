// Blueprint toolkit (pure JS, runs in node and in the browser): the voxel builder shared by every ship, and a planner that turns
// deck heights, bulkheads and deckhouse blocks into voxels, rooms and openings.
export const MAT = { EMPTY: 0, HULL: 1, DECK: 2, BULKHEAD: 3, SUPER: 4, MACHINE: 5, FUNNEL: 6, KEEL: 7, ICE: 8, CARGO: 9 };
const RHO = 1025;

// Joins voxels that only touch the main structure along an edge or corner (keeps the simulation from shedding them at once) and drops strays.
export function weld(mat, room, nx, ny, nz, most = 60) {
  const n = mat.length, nxy = nx * ny, lab = new Uint8Array(n), st = new Int32Array(n); let sp = 0;
  const nb = (q, f) => { const i = q % nx, j = ((q / nx) | 0) % ny; if (i > 0) f(q - 1); if (i < nx - 1) f(q + 1); if (j > 0) f(q - nx); if (j < ny - 1) f(q + nx); if (q >= nxy) f(q - nxy); if (q < n - nxy) f(q + nxy); };
  const fill = () => { while (sp) nb(st[--sp], d => { if (mat[d] && !lab[d]) { lab[d] = 1; st[sp++] = d; } }); };
  let s0 = -1; for (let j = 0; j < ny && s0 < 0; j++) for (let k = nz >> 1, i = 0; i < nx; i++) if (mat[i + nx * (j + ny * k)]) { s0 = i + (nx >> 1) < nx && mat[(nx >> 1) + nx * (j + ny * k)] ? (nx >> 1) + nx * (j + ny * k) : i + nx * (j + ny * k); break; }
  lab[s0] = 1; st[sp++] = s0; fill();
  let L = []; for (let q = 0; q < n; q++) if (mat[q] && !lab[q]) L.push(q);
  for (let pass = 0; pass < most && L.length; pass++) { let left = 0, was = L.length; for (const q of L) if (!lab[q]) { /* a slanting boom touches corner by corner: one link after the other */ let b = -1; left++; nb(q, d => { if (b < 0 && !mat[d]) nb(d, e => { if (lab[e]) b = d; }); }); if (b >= 0) { mat[b] = mat[q]; room[b] = -1; lab[b] = lab[q] = 1; st[sp++] = b; st[sp++] = q; fill(); } } if (!left) return; L = L.filter(q => !lab[q]); if (L.length < was || most < 60) continue;
    let ok = false; for (const q of L) { if (lab[q]) continue; let b = -1, g = -1; nb(q, d => { if (b < 0 && !mat[d]) nb(d, e => { if (b < 0 && !mat[e]) nb(e, f => { if (b < 0 && lab[f]) { b = d; g = e; } }); }); }); if (b < 0) continue; for (const e of [b, g]) { mat[e] = mat[q]; room[e] = -1; lab[e] = 1; st[sp++] = e; } lab[q] = 1; st[sp++] = q; fill(); ok = true; } if (!ok) break; L = L.filter(q => !lab[q]); } // those that touch at a corner only
  for (let q = 0; q < n; q++) if (mat[q] && !lab[q]) mat[q] = 0;
}
function collect(room, keys, meta, nx, ny) {
  const nxy = nx * ny, tmp = keys.map(k => ({ min: [1e9, 1e9, 1e9], max: [-1, -1, -1], cells: 0, ...meta(k) }));
  for (let q = 0; q < room.length; q++) { const r = room[q]; if (r < 0) continue; const R = tmp[r], p = [q % nx, ((q / nx) | 0) % ny, (q / nxy) | 0]; R.cells++; for (let a = 0; a < 3; a++) { if (p[a] < R.min[a]) R.min[a] = p[a]; if (p[a] > R.max[a]) R.max[a] = p[a]; } }
  const rooms = [], remap = tmp.map(R => R.cells ? rooms.push(R) - 1 : -2); for (let q = 0; q < room.length; q++) if (room[q] >= 0) room[q] = remap[room[q]];
  return { rooms, remap };
}

// spec: {name,kind,cell,dims,origin,region(x,y,z), solid(x,y,z,i,j,k,reg)->mat|0, room(x,y,z)->key|null, meta(key)->{name,permeability}, extra(put), vents:[[keyA,keyB|-1,area,y,x,z]], draft, comY}
export function build(s) {
  const [nx, ny, nz] = s.dims, c = s.cell, o = s.origin, nxy = nx * ny, n = nxy * nz;
  const mat = new Uint8Array(n), room = new Int16Array(n).fill(-1), reg = new Uint8Array(n);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
    reg[i + nx * (j + ny * k)] = s.region(o[0] + (i + .5) * c, o[1] + (j + .5) * c, o[2] + (k + .5) * c, i, j, k);
  const keys = [], ids = new Map();
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = i + nx * (j + ny * k), r = reg[q]; if (!r) continue;
    const x = o[0] + (i + .5) * c, y = o[1] + (j + .5) * c, z = o[2] + (k + .5) * c;
    const open = s.openTop && s.openTop(x, y, z);
    const e = i === 0 || i === nx - 1 || k === 0 || k === nz - 1 || j === 0 || j === ny - 1 || !reg[q - 1] || !reg[q + 1] || !reg[q - nxy] || !reg[q + nxy] || !reg[q - nx] || (!open && !reg[q + nx]);
    let m = s.solid(x, y, z, i, j, k, r) || 0;
    if (!m && e) m = j < ny - 1 && !reg[q + nx] ? MAT.DECK : r === 2 ? MAT.SUPER : MAT.HULL;
    if (m) { mat[q] = m; continue; }
    const key = s.room(x, y, z, i, j, k); if (key == null) { mat[q] = MAT.DECK; continue; }
    let id = ids.get(key);
    if (id === undefined) { id = keys.length; ids.set(key, id); keys.push(key); }
    room[q] = id;
  }
  if (s.autowall) for (let k = 0, q = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) { // plate between neighbouring rooms the plan left open to each other
    const r = room[q]; if (r < 0) continue; let t; if (j + 1 < ny && (t = room[q + nx]) >= 0 && t !== r) { mat[q] = MAT.DECK; room[q] = -1; } else if (i + 1 < nx && (t = room[q + 1]) >= 0 && t !== r || k + 1 < nz && (t = room[q + nxy]) >= 0 && t !== r) { mat[q] = MAT.BULKHEAD; room[q] = -1; } }
  // displacement at the design draft, centre of buoyancy, waterplane
  let vol = 0, mx = 0, my = 0, mz = 0, wa = 0, wx = 0, wxx = 0, wzz = 0; const jw = Math.ceil((s.draft - o[1]) / c - 1e-6) - 1, v = c * c * c;
  for (let q = 0; q < n; q++) { if (!reg[q]) continue; const i = q % nx, j = ((q / nx) | 0) % ny, k = (q / nxy) | 0, f = Math.min(1, Math.max(0, (s.draft - (o[1] + j * c)) / c)); if (!f) continue;
    const x = o[0] + (i + .5) * c, z = o[2] + (k + .5) * c; vol += v * f; mx += v * f * x; my += v * f * (o[1] + (j + f * .5) * c); mz += v * f * z; if (j === jw) { wa += c * c; wx += x * c * c; wxx += x * x * c * c; wzz += z * z * c * c; } }
  if (s.extra) s.extra((x, y, z, m) => { const i = Math.floor((x - o[0]) / c), j = Math.floor((y - o[1]) / c), k = Math.floor((z - o[2]) / c); if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return; const q = i + nx * (j + ny * k); if (!mat[q]) { mat[q] = m; room[q] = -1; } });
  weld(mat, room, nx, ny, nz);
  const { rooms, remap } = collect(room, keys, s.meta, nx, ny);
  const vents = []; for (const [a, b, area, y, x = 0, z = 0] of s.vents) { const A = remap[ids.get(a)], B = b === -1 ? -1 : remap[ids.get(b)]; if (A >= 0 && B >= -1 && A !== B) vents.push({ a: A, b: B, area, y, x, z }); }
  const kb = my / vol, bm = wzz / vol, com = [mx / vol, s.comY, 0];
  const bp = { name: s.name, kind: s.kind, cell: c, nx, ny, nz, origin: o, mat, room, rooms, vents, mass: vol * RHO, draft: s.draft, com, strength: s.strength,
    props: s.props, rudder: s.rudder || null, funnels: s.funnels || [], lights: s.lights || [], maxSpeed: s.maxSpeed, displacement: vol, gm: kb + bm - s.comY, waterplane: wa, ...(typeof s.more === "object" ? s.more : {}) };
  if (typeof s.more === "function") s.more(bp, key => { const v = remap[ids.get(key)]; return v >= 0 ? v : -1; });
  return bp;
}


/* ------------------------------------------------------------------------------------------------ deck and bulkhead planner
o: { name, kind, cell, dims, origin, draft, comY, strength, maxSpeed, props, rudder, funnels, lights, more,
  w(x,y,side)            half breadth of the hull on side +1 / -1 (or hb(x,y) when symmetric)
  Y: [floor of the lowest space, ..., weather deck], sheer(x)?, ramp(y)?, top(x)? = number of levels standing at x (default all)
  bulk: [x, bow to stern], comp: [names], lname: [level names], parts(c,l) -> [z of longitudinal bulkheads], key(c,l,p) -> name of a tall or merged space
  tight(key) -> no doors or stairs, wt = first level with doors through the transverse bulkheads, perm(key)
  blocks: [{ name, x:[a,b], z:[a,b], Y:[floor.. roof], cut:[x..], inside(x,y,z)? }], machines: [[x0,x1,y0,y1,z0,z1,mat?]], vents, extra(put) }
Two neighbouring cells with the same key share one space, so decks and bulkheads between them simply vanish. */
export function planShip(o) {
  const c = o.cell, [nx, ny, nz] = o.dims, O = o.origin, Y = o.Y, nL = Y.length - 1, w = o.w || ((x, y) => o.hb(x, y)), sheer = o.sheer || (() => 0), ramp = o.ramp || (() => 1), nC = o.bulk.length + 1;
  const X = i => O[0] + (i + .5) * c, compI = x => { let n = 0; while (n < nC - 1 && x < o.bulk[n]) n++; return n; }, topL = o.top || (() => nL);
  const parts = Array.from({ length: nC }, (_, a) => Array.from({ length: nL }, (_, l) => o.parts ? o.parts(a, l) || [] : [])), partAt = (a, l, z) => { const P = parts[a][l]; let p = 0; while (p < P.length && z > P[p]) p++; return p; };
  const info = new Map(), keys = parts.map((A, a) => A.map((P, l) => Array.from({ length: P.length + 1 }, (_, p) => { const k = (o.key && o.key(a, l, p)) || `${a}.${l}.${p}`; if (!info.has(k)) info.set(k, { c: a, l, p, n: P.length }); return k; })));
  const yL = (l, x) => { const s = sheer(x); return Math.round((Y[l] + (s ? s * ramp(Y[l]) : 0)) / c) * c; }, blocks = o.blocks || [];
  const compX = a => [a === nC - 1 ? O[0] : o.bulk[a], a === 0 ? O[0] + nx * c : o.bulk[a - 1]], keyAt = (a, l, z) => keys[a][l][partAt(a, l, z)];
  const plan = { ...o, w, nL, nC, compI, parts, partAt, keys, yL, compX, keyAt, topL, info };
  plan.blueprint = () => {
    const jt = Array.from({ length: nL + 1 }, (_, l) => Int16Array.from({ length: nx }, (_, i) => Math.round((yL(l, X(i)) - O[1]) / c))), cI = Uint8Array.from({ length: nx }, (_, i) => compI(X(i))), tl = Uint8Array.from({ length: nx }, (_, i) => topL(X(i)));
    const wp = new Float32Array(nx * ny), ws = new Float32Array(nx * ny), lv = new Uint8Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = i + nx * j, y = O[1] + (j + .5) * c; if (j < jt[tl[i]][i]) { ws[q] = w(X(i), y, 1); wp[q] = w(X(i), y, -1); } let l = 0; while (l < nL - 1 && j >= jt[l + 1][i]) l++; lv[q] = l; }
    const bk = new Uint8Array(nx * ny * nz), zk = Float64Array.from({ length: nz }, (_, k) => O[2] + (k + .5) * c), bi = o.bulk.map(x => Math.floor((x - O[0]) / c)), wall = new Int8Array(nx).fill(-1); bi.forEach((i, n) => { wall[i] = n; });
    const BY = blocks.map(b => b.Y.map(y => Math.round((y - O[1]) / c))), seg = (b, x) => { let s = 0; if (b.cut) while (s < b.cut.length && x < b.cut[s]) s++; return s; };
    const blockAt = (x, y, z, j) => { for (let n = 0; n < blocks.length; n++) { const b = blocks[n], J = BY[n]; if (j >= J[0] && j < J[J.length - 1] && x > b.x[0] && x < b.x[1] && z > b.z[0] && z < b.z[1] && (!b.inside || b.inside(x, y, z))) return n + 1; } return 0; };
    const vents = [...(o.vents || [])], tight = o.tight || (() => false), wt = o.wt ?? nL - 1, mid = (a, b) => (a + b) / 2;
    for (let a = 0; a < nC; a++) { const [x0, x1] = compX(a), x = mid(x0, x1), Q = (l, p) => { const S = [-1e3, ...parts[a][l], 1e3]; return mid(Math.max(-9, S[p] ?? 0), Math.min(9, S[p + 1] ?? 0)); };
      for (let l = 0; l < topL(x); l++) { const K = keys[a][l], P = p => Q(l, p); K.forEach((k, p) => { if (tight(k)) return; if (l + 1 < topL(x)) { const up = keyAt(a, l + 1, P(p)); if (up !== k && !tight(up)) vents.push([k, up, 1.6, Y[l + 1], x, P(p)]); } else if (!blocks.some(b => b.x[0] < x && b.x[1] > x && Math.abs(b.Y[0] - yL(l + 1, x)) < c)) vents.push([k, -1, .7, yL(l + 1, x) + .3, x, P(p)]);
        if (p + 1 < K.length && K[p + 1] !== k && !tight(K[p + 1])) vents.push([k, K[p + 1], 2, Y[l] + .1, x, parts[a][l][p]]); if (l >= wt && a + 1 < nC && l < topL(compX(a + 1)[0] + 2)) { const k2 = keyAt(a + 1, l, P(p)); if (k2 !== k && !tight(k2)) vents.push([k, k2, 3.5, Y[l] + .1, o.bulk[a], P(p)]); } }); } }
    blocks.forEach((b, n) => { const S = (b.cut || []).length + 1, xs = [b.x[1], ...(b.cut || []), b.x[0]], z = mid(...b.z); for (let l = 0; l + 1 < b.Y.length; l++) for (let s = 0; s < S; s++) { const k = `B${n}.${l}.${s}`, x = mid(xs[s], xs[s + 1]); if (l + 2 < b.Y.length) vents.push([k, `B${n}.${l + 1}.${s}`, 1.5, b.Y[l + 1], x, z]); if (s + 1 < S) vents.push([k, `B${n}.${l}.${s + 1}`, 3, b.Y[l] + .1, xs[s + 1], z]); vents.push([k, -1, b.air || .9, b.Y[l] + .9, x, b.z[1]]);
      if (!l) { const h = compI(x), t = topL(x) - 1; if (Math.abs(b.Y[0] - yL(t + 1, x)) < c * 1.5) { const u = keyAt(h, t, z); if (!tight(u)) vents.push([k, u, 1.5, b.Y[0], x, z]); } else blocks.forEach((d, e) => { if (e !== n && Math.abs(d.Y[d.Y.length - 1] - b.Y[0]) < c * .6 && x > d.x[0] && x < d.x[1]) vents.push([k, `B${e}.${d.Y.length - 2}.${seg(d, x)}`, 1.5, b.Y[0], x, z]); }); } } });
    const M = o.machines || [];
    return build({ name: o.name, kind: o.kind, cell: c, dims: o.dims, origin: O, draft: o.draft, comY: o.comY, strength: o.strength, maxSpeed: o.maxSpeed, props: o.props || [], rudder: o.rudder, funnels: o.funnels, lights: o.lights, more: o.more, vents, extra: o.extra, autowall: true,
      region(x, y, z, i, j, k) { const q = i + nx * j; if (z > 0 ? z < ws[q] : -z < wp[q]) return 1; if (o.region) { const r = o.region(x, y, z, i, j, k); if (r) return r; } const b = blockAt(x, y, z, j); if (b) { bk[q + nx * ny * k] = b; return 2; } return 0; },
      solid(x, y, z, i, j, k, r) {
        const q = i + nx * (j + ny * k), b = r === 2 ? bk[q] : 0;
        if (b) { const J = BY[b - 1]; for (let n = 1; n < J.length; n++) if (j === J[n] - 1) return MAT.SUPER; if (i && bk[q - 1] && bk[q - 1] !== b || k && bk[q - nx * ny] && bk[q - nx * ny] !== b) return MAT.SUPER; const B = blocks[b - 1]; if (B.cut && seg(B, x) !== seg(B, x + c)) return MAT.SUPER; if (B.solid) return B.solid; for (const h of M) if (x > h[0] && x < h[1] && y > h[2] && y < h[3] && z > h[4] && z < h[5]) return h[6] || MAT.MACHINE; return 0; }
        if (o.solid) { const m = o.solid(x, y, z, i, j, k, r); if (m) return m; }
        const l = lv[i + nx * j], a = cI[i]; if (j < jt[0][i]) return j === 0 ? (Math.abs(z) < c * 1.6 ? MAT.KEEL : MAT.HULL) : MAT.DECK;
        const p = partAt(a, l, z), K = keys[a][l][p]; if (j === jt[l + 1][i] - 1) { if (l + 1 >= tl[i] || keyAt(a, l + 1, z) !== K) return MAT.DECK; }
        const n = wall[i]; if (n >= 0 && keyAt(n, l, z) !== keyAt(n + 1, l, z)) return MAT.BULKHEAD; const Z = parts[a][l]; for (let g = 0; g < Z.length; g++) if (Math.floor((Z[g] - O[2]) / c) === k && keys[a][l][g] !== keys[a][l][g + 1]) return MAT.BULKHEAD;
        for (const h of M) if (x > h[0] && x < h[1] && y > h[2] && y < h[3] && z > h[4] && z < h[5]) return h[6] || MAT.MACHINE; return 0;
      },
      room(x, y, z, i, j, k) { const b = bk[i + nx * (j + ny * k)]; if (b) { const J = BY[b - 1]; let l = 0; while (l < J.length - 2 && j >= J[l + 1]) l++; return `B${b - 1}.${l}.${seg(blocks[b - 1], x)}`; } if (o.room) { const r = o.room(x, y, z, i, j, k); if (r) return r; } const l = lv[i + nx * j]; return keyAt(cI[i], l, z); },
      meta(key) { const b = key.match(/^B(\d+)\.(\d+)\.(\d+)$/); if (b) { const B = blocks[+b[1]], n = B.Y.length - 1; return { name: B.names ? B.names[+b[2]] || B.name : B.name + (n > 1 ? ` level ${+b[2] + 1}` : '') + (B.cut ? ` section ${+b[3] + 1}` : ''), permeability: .95, deck: B.name, comp: -1 }; }
        if (o.meta) { const m = o.meta(key); if (m) return m; } const e = info.get(key), side = e.n ? (e.n === 1 ? [' port', ' starboard'] : e.n === 2 ? [' port wing', '', ' starboard wing'] : [' port wing', ' port', ' starboard', ' starboard wing'])[e.p] ?? '' : ''; const cn = o.comp?.[e.c] || `Section ${e.c + 1}`, ln = o.lname?.[e.l] || `Level ${e.l + 1}`; return { name: `${ln}, ${cn.toLowerCase()}${side}`, permeability: e.l < 2 ? .75 : .92, deck: ln, comp: e.c }; } });
  };
  return plan;
}
