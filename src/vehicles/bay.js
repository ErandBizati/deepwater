// What stands behind the front of a car when bonnet and bumper are gone: radiator with fins and tanks, fan, hoses, belt drive, slam panel, crash beam.
// Built at load round the two pieces that the models already have (engine block, radiator slab), so it fits every car; body part 0, so it is pushed back with the front.
import * as THREE from 'three';
const METAL = 6, BLACK = 2, MATTE = 18, DARK = 7, WHITE = 13;
/** Adds triangles to P (metres), N, M (material), I. o: first vertex number. */
class Kit {
  constructor(o) { this.o = o; this.P = []; this.N = []; this.M = []; this.I = []; }
  v(p, n, m) { this.P.push(...p); this.N.push(...n); this.M.push(m); return this.o + this.M.length - 1; }
  box(x0, y0, z0, x1, y1, z1, m) { const L = [x0, y0, z0], H = [x1, y1, z1]; for (let a = 0; a < 3; a++) for (const s of [0, 1]) { const b = (a + 1) % 3, c = (a + 2) % 3, n = [0, 0, 0], q = []; n[a] = s ? 1 : -1; for (const [u, w] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const p = [0, 0, 0]; p[a] = s ? H[a] : L[a]; p[b] = u ? H[b] : L[b]; p[c] = w ? H[c] : L[c]; q.push(this.v(p, n, m)); } s ? this.I.push(q[0], q[1], q[2], q[0], q[2], q[3]) : this.I.push(q[0], q[2], q[1], q[0], q[3], q[2]); } }
  /** Pipe through the points, r thick; closed ends. */
  pipe(L, r, m, k = 8) {
    const R = []; let up = [0, 1, 0]; for (let i = 0; i < L.length; i++) { const a = L[Math.max(0, i - 1)], b = L[Math.min(L.length - 1, i + 1)], d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); if (Math.abs(d.y) > .9) up = [1, 0, 0]; const s = new THREE.Vector3().crossVectors(d, new THREE.Vector3(...up)).normalize(), t = new THREE.Vector3().crossVectors(s, d), row = []; for (let q = 0; q < k; q++) { const w = q / k * 6.2832, n = s.clone().multiplyScalar(Math.cos(w)).addScaledVector(t, Math.sin(w)); row.push(this.v([L[i][0] + n.x * r, L[i][1] + n.y * r, L[i][2] + n.z * r], [n.x, n.y, n.z], m)); } R.push(row); if (!i || i === L.length - 1) { const e = i ? 1 : -1, n = [d.x * e, d.y * e, d.z * e], c = this.v(L[i], n, m), ring = row.map((_, q) => this.v(this.P.slice((row[q] - this.o) * 3, (row[q] - this.o) * 3 + 3), n, m)); for (let q = 0; q < k; q++) i ? this.I.push(c, ring[(q + 1) % k], ring[q]) : this.I.push(c, ring[q], ring[(q + 1) % k]); } }
    for (let i = 0; i + 1 < R.length; i++) for (let q = 0; q < k; q++) { const a = R[i][q], b = R[i][(q + 1) % k], c = R[i + 1][q], d = R[i + 1][(q + 1) % k]; this.I.push(a, c, b, b, c, d); }
  }
}
/** The pieces for one car. E engine block, R radiator: [x0, y0, z0, x1, y1, z1]; roof(x): how high the bonnet lets things stand; front: x of the bumper's inside. */
export function bayParts(E, R, roof, front, fine, o = 0) {
  const K = new Kit(o), [ex0, ey0, ez0, ex1, ey1, ez1] = E, [rx0, ry0, rz0, rx1, ry1, rz1] = R, w = rz1 - rz0, h = ry1 - ry0, x = rx1 + .002, top = Math.min(ry1 + .055, roof(rx1)), bx = Math.max(x + .05, Math.min(front - .07, x + .14)), by = ry0 + h * .56;
  K.box(rx0 - .015, ry0 - .01, rz0 - .05, x + .018, Math.min(ry1, top), rz0 + .012, BLACK); K.box(rx0 - .015, ry0 - .01, rz1 - .012, x + .018, Math.min(ry1, top), rz1 + .05, BLACK);
  if (top > ry1 - .03) { K.box(rx0 - .02, top - .03, -.64, x + .03, top, .64, DARK); K.box(x + .022, top - .075, -.64, x + .03, top - .03, .64, DARK); for (const z of [-.5, -.17, .17, .5]) K.box(rx0 - .005, top, z - .03, x + .012, top + .008, z + .03, METAL); K.box(rx0 - .01, top, -.05, x + .035, top + .022, .05, METAL); } // slam panel: folded sheet, rubber stops, the lock
  K.box(bx, by - .05, -.62, bx + .05, by + .05, .62, METAL); for (const s of [-1, 1]) K.box(x - .02, by - .045, s > 0 ? .44 : -.54, bx + .005, by + .045, s > 0 ? .54 : -.44, METAL); // crash beam on its two crush cans
  if (!fine) return K;
  const n = 11; for (let i = 0; i < n; i++) { const y = ry0 + h * (i + .5) / n; if (y > top - .05) break; K.box(x, y - .006, rz0 + .012, x + .007, y + .006, rz1 - .012, METAL); } for (let i = 1; i < 8; i++) K.box(x, ry0, rz0 + w * i / 8 - .003, x + .004, Math.min(ry1, top - .045), rz0 + w * i / 8 + .003, DARK);
  const cy = Math.min(ry0 + h * .48, top - .2), fan = rx0 - .05; K.pipe([[fan, cy, 0], [fan + .045, cy, 0]], .05, MATTE, 10); for (let i = 0; i < 5; i++) { const a = i * 1.2566, c = Math.cos(a), s = Math.sin(a); K.pipe([[fan + .02, cy + c * .04, s * .04], [fan + .03, cy + c * .165, s * .165]], .022, MATTE, 5); } const ring = []; for (let i = 0; i <= 14; i++) ring.push([fan + .02, cy + Math.cos(i * .4488) * .18, Math.sin(i * .4488) * .18]); K.pipe(ring, .012, MATTE, 5);
  const ph = Math.min(ey1 - .06, roof(ex1) - .1), mid = (ex1 + rx0) / 2; K.pipe([[ex1 - .02, ph, -.12], [ex1 + .06, ph + .02, -.13], [mid, ph + .02, -.24], [rx0 - .05, Math.min(ry1 - .07, ph), -.33], [rx0 + .02, Math.min(ry1 - .07, ph), -.34]], .024, BLACK); K.pipe([[ex1 - .02, ey0 + .10, .14], [mid, ey0 + .06, .2], [rx0 - .04, ry0 + .10, .33], [rx0 + .02, ry0 + .10, .34]], .022, BLACK);
  for (const [y, z, r] of [[ey0 + .12, 0, .075], [ey0 + .24, -.13, .045], [ey0 + .23, .14, .05]]) { K.pipe([[ex1 - .01, y, z], [ex1 + .03, y, z]], r, METAL, 12); K.pipe([[ex1 + .03, y, z], [ex1 + .036, y, z]], r * .45, MATTE, 8); }
  const q = Math.min(ey1 + .02, roof(ex1) - .05), bz = Math.min(.66, ez1 + .34); K.box(ex1 - .16, q - .22, bz - .13, ex1 + .02, q - .04, bz, WHITE); K.pipe([[ex1 - .07, q - .05, bz - .065], [ex1 - .07, q - .015, bz - .065]], .03, BLACK); K.pipe([[ex1 - .07, q - .12, bz - .13], [ex1 - .02, q - .10, bz - .2], [rx0 - .02, Math.min(ry1 - .04, q - .1), bz - .16]], .010, BLACK, 6);
  return K;
}
/** Finds engine and radiator of a model (P: xyz in metres, F: material, part, ..) and returns the kit, or null: nothing for lorries, buses, aircraft. */
export function* bay(P, F, parts, fine) {
  const H = parts?.indexOf('hood'), B = parts?.indexOf('bumperF'); if (!(H > 0) || !(B > 0)) return null; const n = F.length >> 2, hood = [], some = []; let hx0 = 9, hx1 = -9, front = -9; for (let i = 0; i < n; i++) { const p = F[i * 4 + 1], x = P[i * 3], m = F[i * 4]; if (p === H) { hood.push(i); if (x < hx0) hx0 = x; if (x > hx1) hx1 = x; } else if (p === B) { if (x > front) front = x; } else if (p === 0 && (m === METAL || m === DARK) && Math.abs(P[i * 3 + 2]) < .49) some.push(i); } if (hx1 < 0) return null; yield;
  const at = (m, w, x0) => { const B = [9, 9, 9, -9, -9, -9]; for (const i of some) if (F[i * 4] === m && Math.abs(P[i * 3 + 2]) < w && P[i * 3] > x0 && P[i * 3] < front - .1 && P[i * 3 + 1] < 1) for (let c = 0; c < 3; c++) { const v = P[i * 3 + c]; if (v < B[c]) B[c] = v; if (v > B[c + 3]) B[c + 3] = v; } return B; };
  const E = at(METAL, .235, hx0 - .1), R = at(DARK, .49, Math.max(E[3], hx1 - .4)); if (!(E[3] - E[0] > .3 && E[3] - E[0] < .8) || !(R[3] - R[0] < .12 && R[5] - R[2] > .8 && R[4] - R[1] > .25)) return null; yield;
  const roof = x => { let y = 9; for (const i of hood) if (Math.abs(P[i * 3] - x) < .12) y = Math.min(y, P[i * 3 + 1]); return (y > 5 ? R[4] + .03 : y) - .03; }; return bayParts(E, R, roof, front, fine, n);
}
