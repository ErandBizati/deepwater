// Steps to the nearest of many places for every spot of a walkable graph, worked out a little each frame; the last finished answer stays in use meanwhile.
export class Flow {
  constructor(nav) { this.N = nav; this.F = null; this.B = new Uint16Array(nav.n); this.Q = new Int32Array(nav.n); this.h = this.t = 0; this.busy = false; this.next = null; }
  start(L) { if (this.busy) { this.next = L; return; } this.B.fill(65535); this.h = this.t = 0; for (const a of L) if (this.B[a]) { this.B[a] = 0; this.Q[this.t++] = a; } this.busy = true; }
  run(n, ms = .2) { if (!this.busy) return; const { B, Q } = this, L = this.N.link, end = performance.now() + ms; while (this.h < this.t && n-- > 0) { if ((n & 127) === 0 && performance.now() > end) break; const a = Q[this.h++], f = B[a] + 1; for (let e = a * 8, z = e + 8; e < z; e++) { const b = L[e]; if (b >= 0 && B[b] > f) { B[b] = f; Q[this.t++] = b; } } } if (this.h >= this.t) { const o = this.F || new Uint16Array(this.N.n); this.F = this.B; this.B = o; this.busy = false; if (this.next) { const L2 = this.next; this.next = null; this.start(L2); } } }
  at(n) { return this.F ? this.F[n] : 65535; }
}
