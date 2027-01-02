// The line between the game and the ragdoll solver: gathers commands and surroundings into one stream, sends it off once a frame, takes the answers back.
// Results are always one frame old, with or without a worker, so both ways of running behave the same.
import { Bodies, OP, RES, POOL } from './solve.js';
import { NB } from './skeleton.js';
const SIZE = 1 << 14;
export class Link {
  constructor() { this.I = new Float64Array(SIZE); this.n = 1; this.spareI = [new Float64Array(SIZE), new Float64Array(SIZE)]; this.spareO = [new Float32Array(RES * POOL), new Float32Array(RES * POOL)]; this.O = null; this.count = 0; this.busy = false; this.wait = 0; this.ms = 0; this.dt = 0; this.W = null; this.B = null; this.keys = new Map(); this.decks = new Map(); this.lost = false; this.next = 0;
    if (typeof Worker !== 'undefined' && !globalThis.PEOPLE_SYNC) try { const w = this.W = new Worker(new URL('./bodyWorker.js', import.meta.url), { type: 'module' }); w.onmessage = e => { if (w === this.W) this.answer(e.data); }; w.onerror = () => { if (w === this.W) this.alone(); }; } catch { this.W = null; } if (!this.W) this.B = new Bodies(); }
  answer(m) { if (m.error) { console.warn('people solver: ' + m.error); this.alone(); return; } this.busy = false; this.wait = 0; this.ms = m.ms; this.spareI.push(new Float64Array(m.i)); this.take(new Float32Array(m.o), m.n); }
  take(O, n) { if (this.O) this.spareO.push(this.O); this.O = O; this.count = n; }
  /** Results since the last call, or 0. Each result starts at k * RES in this.O. */
  results() { const n = this.count; this.count = 0; return n; }
  /** The worker is gone: go on with the same solver on this thread. Bodies in flight are lost, the caller stands them up again. */
  alone() { if (!this.W) return; this.W.terminate(); this.W = null; this.B = new Bodies(); this.busy = false; for (const [nav, k] of this.keys) this.B.nav(k, nav); for (const [id, k] of this.decks) this.B.deck(id, k); this.lost = true; this.n = 1; this.spareI.push(new Float64Array(SIZE)); this.spareO.push(new Float32Array(RES * POOL)); }
  deck(nav) { let k = this.keys.get(nav); if (!k) { this.keys.set(nav, k = this.keys.size + 1); if (this.W) this.W.postMessage({ key: k, nav: light(nav) }); else this.B.nav(k, nav); } const id = ++this.next; this.decks.set(id, k); this.W ? this.W.postMessage({ deck: id, key: k }) : this.B.deck(id, k); return id; }
  drop(id) { this.decks.delete(id); this.W ? this.W.postMessage({ deck: id, key: 0 }) : this.B.deck(id, 0); }
  room(k) { if (this.n + k + 2 < this.I.length) return; const I = new Float64Array(Math.max(this.I.length * 2, this.n + k + 64)); I.set(this.I); this.I = I; }
  put(op, a) { this.room(12); this.I[this.n++] = op; this.I[this.n++] = a; }
  num(x) { this.I[this.n++] = x; }
  start(s, gen, dk, bd, o, P, root) { this.room(NB * 4 + 30); this.put(OP.START, s); const I = this.I; let n = this.n; I[n++] = gen; I[n++] = dk; I[n++] = bd; I[n++] = o.x; I[n++] = o.y; I[n++] = o.z; for (let k = 0; k < 4; k++) I[n++] = o.Q[k]; I[n++] = o.sc; I[n++] = o.vx; I[n++] = o.vy; I[n++] = o.vz; I[n++] = o.state; I[n++] = o.life; I[n++] = o.aware; I[n++] = o.nerve; I[n++] = o.breath; I[n++] = o.vest ? 1 : 0; I[n++] = o.slick || 0; for (let k = 0; k < NB * 4; k++) I[n++] = P[k]; for (let k = 0; k < 3; k++) I[n++] = root[k]; this.n = n; }
  kick(s, x, y, z, vary, spin) { this.put(OP.KICK, s); this.num(x); this.num(y); this.num(z); this.num(vary); this.num(spin); }
  hurt(s, dl, dp, max, aware, at) { this.put(OP.HURT, s); this.num(dl); this.num(dp); this.num(max); this.num(aware); this.num(at); }
  body(b) { const I = this.I, M = b.M; for (let k = 0; k < 16; k++) I[this.n++] = M[k]; for (let k = 0; k < 3; k++) I[this.n++] = b.vel[k]; for (let k = 0; k < 3; k++) I[this.n++] = b.ang[k]; for (let k = 0; k < 3; k++) I[this.n++] = b.pos[k]; }
  reframe(s, gen, dk, bd, A, B, still) { this.room(80); this.put(OP.REFRAME, s); this.num(gen); this.num(dk); this.num(bd); this.num((A ? 1 : 0) | (B ? 2 : 0) | (still ? 4 : 0)); if (A) this.body(A); if (B) this.body(B); }
  send(dt) { // everything written since the last call goes out
    const I = this.I; I[this.n++] = OP.END; I[0] = dt; this.n = 1; const O = this.spareO.pop() || new Float32Array(RES * POOL); if (this.W) { this.busy = true; this.W.postMessage({ i: I.buffer, o: O.buffer }, [I.buffer, O.buffer]); this.I = this.spareI.pop() || new Float64Array(SIZE); } else { const n = this.B.run(I, O); this.ms = this.B.ms; this.take(O, n); } }
  dispose() { this.W?.terminate(); this.W = null; }
}
const light = n => ({ r: n.r, s: n.s, nx: n.nx, nz: n.nz, mx: n.mx, mz: n.mz, ox: n.ox, oz: n.oz, start: n.start, lo: n.lo, hi: n.hi, vox: n.vox, n: n.n, cell: n.cell, y: n.y, byCell: n.byCell, list: n.list, rails: n.rails, railN: n.railN });
