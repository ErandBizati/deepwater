// Turns a ship's visible mesh into a small volume: colour of the nearest surface + distance to it (rgb, a). Runs in a worker; see rays.js.
const models = new Map(); let D;
function base(m) { // paint and area per cell from the outside triangles
  const { NX, NY, NZ } = D, N = NX * NY * NZ, P = m.position, C = m.color, F = m.info, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const [s, n] of m.parts) for (let i = s; i < s + n; i++) { const v = m.index[i] * 3; for (let a = 0; a < 3; a++) { const x = P[v + a]; if (x < lo[a]) lo[a] = x; if (x > hi[a]) hi[a] = x; } }
  const h = Math.max((hi[0] - lo[0]) / (NX - 6), (hi[1] - lo[1]) / (NY - 6), (hi[2] - lo[2]) / (NZ - 6), 0.05), o = [0, 1, 2].map(a => (lo[a] + hi[a]) / 2 - h * [NX, NY, NZ][a] / 2), A = new Float32Array(N), R = new Float32Array(N * 3), c = [0, 0, 0];
  for (const [s, n] of m.parts) for (let i = s; i < s + n; i += 3) {
    const a = m.index[i], b = m.index[i + 1], d = m.index[i + 2], ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2], ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az, wx = P[d * 3] - ax, wy = P[d * 3 + 1] - ay, wz = P[d * 3 + 2] - az;
    const area = 0.5 * Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx); if (!(area > 0)) continue; const id = F[a * 4]; if (id === 16) continue;
    const q = Math.max(1, Math.min(600, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(wx, wy, wz), Math.hypot(ux - wx, uy - wy, uz - wz)) / (0.6 * h)))), e = area / (q * q);
    for (let k = 0; k < 3; k++) c[k] = (C[a * 4 + k] / 255) ** 2; if (id === 4 || id === 5 || id === 11) { c[0] = 0.05; c[1] = 0.06; c[2] = 0.07; }
    for (let x = 0; x < q; x++) for (let y = 0; y < q - x; y++) for (let t = 0; t < (x + y < q - 1 ? 2 : 1); t++) { // centres of the q*q small triangles
      const f = (x + (t ? 2 / 3 : 1 / 3)) / q, g = (y + (t ? 2 / 3 : 1 / 3)) / q, py = ay + uy * f + wy * g, v = ((ax + ux * f + wx * g - o[0]) / h | 0) + NX * (((py - o[1]) / h | 0) + NY * ((az + uz * f + wz * g - o[2]) / h | 0));
      A[v] += e; const boot = id === 1 && py < m.paint[0]; for (let k = 0; k < 3; k++) R[v * 3 + k] += e * (boot ? m.boot[k] : c[k]); }
  }
  const need = 0.25 * h * h; for (let v = 0; v < N; v++) if (A[v] >= need) { for (let k = 0; k < 3; k++) R[v * 3 + k] /= A[v]; } else A[v] = 0; // thin things (rails, wires) are left out: they would grow into beams
  return { h, o, A, R };
}
function build(j) {
  const { NX, NY, NZ, REACH } = D, N = NX * NY * NZ, B = models.get(j.kind), { h, o, A, R } = B, NXY = NX * NY, seed = new Int32Array(N).fill(-1), dist = new Float32Array(N).fill(1e9), out = new Uint8Array(N * 4), wreck = [0.05, 0.035, 0.028];
  const V = j.V; let col = null; if (V) col = new Uint8Array(N); // 1: the ship's own cell shows here (inside of a broken ship)
  for (let v = 0; v < N; v++) {
    let on = A[v] > 0; if (V) { const x = v % NX, y = (v / NX | 0) % NY, z = v / NXY | 0, i = Math.floor((o[0] + (x + .5) * h - V.o[0]) / V.c), k = Math.floor((o[1] + (y + .5) * h - V.o[1]) / V.c), l = Math.floor((o[2] + (z + .5) * h - V.o[2]) / V.c); let had = 0, live = 0, own = 0;
      for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const p = i + a, q = k + b, r = l + c; if (p < 0 || q < 0 || r < 0 || p >= V.n[0] || q >= V.n[1] || r >= V.n[2]) continue; const w = p + V.n[0] * (q + V.n[1] * r); if (!V.mat[w]) continue; const near = a * a + b * b + c * c < 2; if (near) had++; if (V.I[w]) { if (V.W[w] === j.body) own++; if (near) live++; } }
      const inside = i >= 0 && k >= 0 && l >= 0 && i < V.n[0] && k < V.n[1] && l < V.n[2], w = inside ? i + V.n[0] * (k + V.n[1] * l) : -1; const cell = w >= 0 && V.mat[w] && V.I[w] && V.W[w] === j.body;
      if (on && had && live * 3 < had) on = false; if (on && V.split && !own) { on = false; if (!had && k >= V.n[1]) on = false; } if (!on && cell && V.mat[w] !== 1) { on = true; col[v] = 1; } }
    if (on) { seed[v] = v; dist[v] = 0; } }
  const O = []; for (let c = -1; c < 1; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { if (c === 0 && (b > 0 || (b === 0 && a >= 0))) continue; O.push([a, b, c, a + NX * b + NXY * c]); }
  for (let s = 0; s < 2; s++) for (let n = 0; n < N; n++) { const v = s ? N - 1 - n : n, x = v % NX, y = (v / NX | 0) % NY, z = v / NXY | 0; let d = dist[v], b = seed[v]; if (d === 0) continue; // nearest surface cell, handed on from neighbour to neighbour, forwards and back
    for (const [a, c, e, q] of O) { const X = s ? x - a : x + a, Y = s ? y - c : y + c, Z = s ? z - e : z + e; if (X < 0 || Y < 0 || Z < 0 || X >= NX || Y >= NY || Z >= NZ) continue; const g = seed[s ? v - q : v + q]; if (g < 0) continue; const f = (g % NX - x) ** 2 + ((g / NX | 0) % NY - y) ** 2 + ((g / NXY | 0) - z) ** 2; if (f < d) { d = f; b = g; } } dist[v] = d; seed[v] = b; }
  for (let v = 0; v < N; v++) { const g = seed[v]; if (g >= 0) for (let k = 0; k < 3; k++) out[v * 4 + k] = Math.sqrt(Math.min(1, col && col[g] ? wreck[k] : R[g * 3 + k])) * 255; out[v * 4 + 3] = Math.min(255, Math.sqrt(dist[v]) / REACH * 255); }
  return { id: j.id, data: out, h, o };
}
onmessage = e => { const j = e.data; if (j.D) D = j.D; else if (j.model) models.set(j.kind, base(j.model)); else { const r = build(j); postMessage(r, [r.data.buffer]); } };
