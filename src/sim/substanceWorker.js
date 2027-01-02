// Neighbour search, pressure and viscosity of the poured liquids, beside the main thread. In: drops; out: how far each one is pushed.
import { Fluid, IO } from './substanceFluid.js';
import { KINDS } from './substanceKinds.js';
let F = null, pairs = [];
const cb = { pair(i, j) { if (i < j && pairs.length < 1200) pairs.push(i, j); } };
onmessage = e => {
  const d = e.data; if (d.max) { F = new Fluid(d.max); postMessage({ ready: 1 }); return; } const A = d.io, n = F.n = d.n; let p = 0;
  for (let i = 0; i < n; i++, p += IO) { F.x[i] = A[p]; F.y[i] = A[p + 1]; F.z[i] = A[p + 2]; F.vx[i] = A[p + 3]; F.vy[i] = A[p + 4]; F.vz[i] = A[p + 5]; F.T[i] = A[p + 6]; F.den[i] = A[p + 7]; F.kind[i] = A[p + 8]; const c = A[p + 9]; F.cls[i] = c & 3; F.sl[i] = c >> 2 & 1; F.fl[i] = c >> 3 & 1; F.ld[i] = c >> 4 & 1; F.fr[i] = A[p + 10]; F.seed[i] = A[p + 11]; }
  pairs = []; const t = performance.now(); F.solve(d.dt, KINDS, cb); p = 0; for (let i = 0; i < n; i++, p += IO) { A[p] = F.x[i] - A[p]; A[p + 1] = F.y[i] - A[p + 1]; A[p + 2] = F.z[i] - A[p + 2]; A[p + 3] = F.den[i]; A[p + 4] = F.fl[i]; }
  postMessage({ io: A, n, gen: d.gen, awake: F.awake, pairs, ms: performance.now() - t }, [A.buffer]);
};
