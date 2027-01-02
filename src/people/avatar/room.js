// The light of the room a person is in: rooms of a ship (the same numbers its walls and furniture use: view.js roomData, material.js dwLamps) and shops one can walk into in town.
// roomOf(G, x, y, z, o): o = [indoors 0..1, daylight through the openings, lamps (below 0: ceiling strips of a shop)]
const LX = 4.2, LZ = 3.4, l = [0, 0, 0], ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
function ship(e, x, y, z, o) {
  const V = e.vessel, bp = e.bp, D = e.view?.roomData; if (!V?.toRest || !D || !bp?.room || !bp.rooms?.length) return false; const c = bp.cell, O = bp.origin, { nx, ny, nz } = bp;
  for (const b of V.bodies) {
    const A = b.aabb; if (!b.alive || b.pending || A && b.age > .05 && (x < A[0] || x > A[3] || y < A[1] || y > A[4] || z < A[2] || z > A[5])) continue; V.toRest(b, x, y, z, l);
    const i = Math.floor((l[0] - O[0]) / c), k = Math.floor((l[2] - O[2]) / c); if (i < 0 || k < 0 || i >= nx || k >= nz) continue; let r = -1;
    for (const h of [0, .5, -.5]) { const j = Math.floor((l[1] + h - O[1]) / c); if (j < 0 || j >= ny) continue; const v = i + nx * (j + ny * k), q = bp.room[v]; if (q >= 0 && (!V.owner || V.owner[v] === b.index || !bp.mat[v])) { r = q; break; } }
    if (r < 0 || r * 4 + 2 >= D.length) continue; const up = Math.max(.3, D[r * 4 + 2] - l[1] - .25), at = .42 / (1 + Math.max(up - 3, 0) * .7), a = Math.floor(l[0] / LX - .5), g = Math.floor(l[2] / LZ - .5); let s = 0;
    for (let q = 0; q < 4; q++) { const dx = (a + (q & 1) + .5) * LX - l[0], dz = (g + (q >> 1) + .5) * LZ - l[2]; s += 1 / (1 + (dx * dx + dz * dz + up * up) * at); }
    o[0] = 1; o[1] = D[r * 4 + 1]; o[2] = s * D[r * 4] * (V.power ?? 1); return true;
  } return false;
}
export function roomOf(G, x, y, z, o) {
  o[0] = o[1] = o[2] = 0; if (G.vessels) for (const e of G.vessels) if (e.kind !== 'iceberg' && ship(e, x, y, z, o)) return o;
  const C = G.city; if (!C?.near || x < 1650) return o;
  for (const b of C.near(x, z, 2)) { if (!b.enter || b.gone || b.alive === false || y < b.y - .5 || y > b.y + 5) continue; const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z, X = c * dx - s * dz, Z = s * dx + c * dz; if (Math.abs(X) > b.W / 2 || Math.abs(Z) > b.D / 2) continue;
    let on = 1; for (const q of C.outs || []) if (q) on *= ss(q.r * .9, q.r, Math.hypot(x - q.x, z - q.z)); const d = Math.max(0, Z + b.D / 2); o[0] = ss(0, 1, d); o[1] = .12 + .5 / (1 + d * d * .12); o[2] = -Math.max(.001, on); return o; } return o;
}
