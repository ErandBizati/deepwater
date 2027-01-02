// The containers a ship carries on deck. In the simulation they are cargo cells of the ship, lashed down: a container is either aboard, whole (its walls buckle with the dents), or it has come off: then its
// cells go, with their weight, and a real box (props.js) of the same colour and mass slides, falls, crumples, floats and sinks in its place. Nothing is ever drawn of half a container.
// What lets them go: their own cells or what they stand on is shot away; the hand takes one; or the lashings of a column give, because the ship heels, is shaken, rammed or goes under.
import { F } from '../ship/hull.js';
import { clamp } from './math.js';
import { makeProp, dentProp } from './props.js';
/** Kinds of ship with loose boxes on deck: { x, y, z centre, c colour } in the order of the numbers in the drawing (m.rm = -1000 - i), and the height below which no cell belongs to them. */
export const STACKS = { freighter: { L: F.stacks, low: 11 }, barge: { L: [{ x: -23.2, y: 5.8, z: -2.6, sx: 6.06, sy: 2.59, sz: 2.44, c: 6 }], low: 3, near: 1.12 } };
let dice = null; /* the world's own generator, so that a run repeats */
const AT = [0, 0, 0], VE = [0, 0, 0], R = () => dice.random(), PER_STEP = 2, G9 = 9.81, EVERY = 6, H = EVERY / 60;
/** Loose boxes: from full on, a box torn off becomes wall panels; more than busy moving at once and the next column waits for them. */
export const LIMIT = { full: 170, busy: 100, pressed: 60 }; // pressed: while another ship lies against her. A hundred boxes between two hulls took 11 ms a step, sixty take 6
export const isBox = p => p.kind === 'container' || p.kind === 'container40';
export function loose(W) { let n = 0, a = 0; for (const p of W.props) if (p.alive && isBox(p)) { n++; if (!p.zz) a++; } loose.awake = a; return n; } loose.awake = 0;
/** Room for more: what has sunk out of sight goes first, the oldest before the others. */
export function thin(W, n) { for (const p of W.props) { if (n < LIMIT.full) return n; if (p.alive && isBox(p) && !p.held && p.p[1] < -45) { p.alive = false; n--; } } return n; }
/** A loaded box floats low in the water, and sinks when enough has run in: some in half a minute, some after many. */
export function load(P, mass, W) { dice = W; P.mass = mass; P.dens = clamp(.42 + mass / 34000 * .4 + .12 * R(), .45, .93); P.leak = .0011 + .007 * R() * R(); return P; }
/** For the drawing (ship/prep.js): what is drawn where a box stands belongs to the deck under it, so a hatch cover is not torn when the box on it goes; the box itself is drawn whole or not at all. */
export function deckUnder(bp, A) { const D = STACKS[bp.kind]; if (!D) return A; const C = new Cargo({ bp }, D), to = new Map(), { nx, mat } = bp; for (const L of C.cells) for (const v of L) { let u = v; while (u >= nx && (mat[u] === 9 && C.at.has(u) || !mat[u])) u -= nx; /* one layer down */ if (mat[u] && !C.at.has(u)) to.set(v, u); } for (let v = 0; v < A.length; v++) { const u = to.get(A[v]); if (u !== undefined) A[v] = u; } return A; }
const noise = i => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
export class Cargo {
  constructor(V, D = STACKS[V.bp.kind]) {
    const bp = V.bp, c = bp.cell, O = bp.origin, { nx, ny, nz, mat } = bp, S = this.S = D.L; this.V = V; this.n = S.length; this.gone = new Uint8Array(S.length); this.bits = new Uint32Array(5); this.ver = 0; this.seen = -1; this.left = false; this.out = new Array(S.length).fill(null); this.cells = S.map(() => []); this.under = S.map(() => []); this.below = S.map(s => S.findIndex(q => q.x === s.x && q.z === s.z && Math.abs(q.y - s.y + 2.6) < .3));
    for (let k = 0, v = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, v++) { if (!mat[v]) continue; const x = O[0] + (i + .5) * c, y = O[1] + (j + .5) * c, z = O[2] + (k + .5) * c; if (y < D.low) continue; let best = D.near || 1.5, at = -1; for (let q = 0; q < S.length; q++) { const s = S[q], dx = Math.abs(x - s.x) / 3.03, dz = Math.abs(z - s.z) / 1.22; if (dx > 1.5 || dz > 1.5) continue; const d = Math.max(dx, dz, Math.abs(y - s.y) / 1.3); if (mat[v] === 9 && d < best) { best = d; at = q; } if (mat[v] !== 9 && this.below[q] < 0 && dx < 1 && dz < 1 && y < s.y - 1 && y > s.y - 3.6) this.under[q].push(v); } if (at >= 0) this.cells[at].push(v); }
    this.at = new Map(); this.cells.forEach((L, q) => { for (const v of L) this.at.set(v, q); });
    // columns: boxes one on another, held to the deck by their lashings. hold = the pull in m/s2 beyond friction at which these part; the outer ones stand in wind and spray, the high ones pull hardest
    const by = new Map(), wide = Math.max(...S.map(s => Math.abs(s.z))); S.forEach((s, q) => { const k = s.x + ',' + s.z, C = by.get(k) || by.set(k, { x: s.x, z: s.z, y: s.y, L: [], hold: 0, hold0: 0, off: false, pull: 0, dx: 0, dz: 0 }).get(k); C.L.push(q); C.y = Math.min(C.y, s.y); }); this.cols = [...by.values()]; this.cols.forEach((C, i) => { C.L.sort((a, b) => S[a].y - S[b].y); C.hold0 = C.hold = 1.7 + 3.6 * noise(i) - .25 * (C.L.length - 1) - (wide > 3 && Math.abs(C.z) > wide - .5 ? .5 : 0); });
    this.felt = []; this.due = []; this.wait = 0; this.calm = 0;
  }
  /** Ten times a second: what the lashings feel. Costs a few microseconds while the ship lies quiet. */
  lash(W) {
    const V = this.V, B = V.bodies; let some = false;
    for (let i = 0; i < B.length; i++) { const b = B[i]; if (!b.alive || b.pending) { this.felt[i] = null; continue; } const f = this.felt[i], v = b.vel, w = b.ang, p = b.pos, M = b.M;
      if (!f || Math.abs(p[0] - f.p[0] - v[0] * H) + Math.abs(p[1] - f.p[1] - v[1] * H) + Math.abs(p[2] - f.p[2] - v[2] * H) > 3) { this.felt[i] = { v: [...v], w: [...w], p: [...p], a: [0, 0, 0], t: [0, 0, 0], g: [0, G9, 0], max: 0, turn: 0, low: false }; continue; } /* new, or put somewhere else */
      const k = .25; for (let a = 0; a < 3; a++) { f.a[a] += (clamp((v[a] - f.v[a]) / H, -90, 90) - f.a[a]) * k; f.t[a] += (clamp((w[a] - f.w[a]) / H, -9, 9) - f.t[a]) * k; f.v[a] = v[a]; f.w[a] = w[a]; f.p[a] = p[a]; } /* a short knock is taken up by the slack in the chains: it counts with its change of speed */
      const x = f.a[0], y = f.a[1] + G9, z = f.a[2]; f.g[0] = M[0] * x + M[1] * y + M[2] * z; f.g[1] = M[4] * x + M[5] * y + M[6] * z; f.g[2] = M[8] * x + M[9] * y + M[10] * z; f.turn = Math.hypot(f.t[0], f.t[1], f.t[2]) * b.radius; f.max = Math.hypot(f.g[0], f.g[2]) + f.turn - .45 * Math.max(0, f.g[1]) + Math.max(0, -f.g[1]);
      f.low = b.wMinY < 0 && (M[5] < .8 || b.floodMass > .15 * b.mass || M[13] + M[5] * 14 < 3); if (f.max > 1 || f.low) some = true; }
    if (!some && !this.wait) return; const I = V.integrity, ow = V.owner; this.wait = 0; if (W.time < this.calm) return;
    for (const C of this.cols) { if (C.off) continue; let top = -1; for (const q of C.L) if (!this.gone[q] && this.cells[q].length) top = q; if (top < 0) { C.off = true; continue; } let u = -1; for (const v of this.cells[top]) if (I[v]) { u = v; break; } if (u < 0) continue; const f = this.felt[ow[u]], b = B[ow[u]]; if (!f || f.max <= 1 && !f.low) continue;
      let gx = f.g[0], gy = f.g[1], gz = f.g[2]; const M = b.M; if (f.turn > .5) { const X = C.x - b.com[0], Y = C.y - b.com[1], Z = C.z - b.com[2], t = f.t, a = M[0] * t[0] + M[1] * t[1] + M[2] * t[2], e = M[4] * t[0] + M[5] * t[1] + M[6] * t[2], c = M[8] * t[0] + M[9] * t[1] + M[10] * t[2]; gx += e * Z - c * Y; gy += c * X - a * Z; gz += a * Y - e * X; }
      if (f.low) { V.restToWorld(b, C.x, C.y, C.z, AT); const wet = clamp((W.ocean.heightAt(AT[0], AT[2]) - AT[1]) / 2.6 + .5, 0, 1); if (wet > 0) { const up = G9 * 1.5 * wet; gx -= M[1] * up; gy -= M[5] * up; gz -= M[9] * up; } } /* under water they pull upwards */
      C.pull = Math.hypot(gx, gz) - .45 * Math.max(0, gy) + Math.max(0, -gy); C.dx = gx; C.dz = gz; if (C.pull > C.hold && !this.due.includes(C)) this.due.push(C); }
    this.due.sort((a, b) => a.pull - a.hold - b.pull + b.hold); this.wait = this.due.length;
  }
  /** The lashings of one column part: its boxes are loose from now on, and the columns next to it have lost a neighbour that held them, or get its weight. */
  part(C, W) {
    C.off = true; const l = Math.hypot(C.dx, C.dz) || 1, ux = -C.dx / l, uz = -C.dz / l; for (const N of this.cols) { if (N.off || N === C) continue; const x = N.x - C.x, z = N.z - C.z; if (Math.abs(x) > 6.6 || Math.abs(z) > 2.7 || x && z) continue; N.hold *= x * ux + z * uz > 1 ? .6 : .85; }
    for (const q of C.L) if (!this.gone[q]) this.release(q, W, 1); this.flag(); W.emit('impact', AT, .25);
  }
  /** The hand takes the box this cell belongs to out of its stack: the loose object, or null when it is no box on deck. What stood on it falls. */
  take(v, W) { const q = this.at.get(v); if (q === undefined || this.gone[q]) return null; const P = this.release(q, W, 1); this.flag(); return P; }
  flag() { this.bits.fill(0); for (let q = 0; q < this.n; q++) if (this.gone[q]) this.bits[q >> 5] |= 1 << (q & 31); this.ver++; }
  /** Another ship of some size alongside or in her side? */
  pressed(W) { const L = this.V.bodies[0], A = L?.aabb; if (!A || !L.alive) return false; for (const V of W.vessels) { if (V === this.V) continue; for (const b of V.bodies) { const B = b.aabb; if (b.alive && b.mass > .05 * L.mass && B[0] < A[3] && B[3] > A[0] && B[1] < A[4] && B[4] > A[1] && B[2] < A[5] && B[5] > A[2]) return true; } } return false; }
  step(W) {
    const V = this.V; if ((W.tick + V.id) % EVERY === 0) { this.lash(W); this.jam = this.due.length > 0 && (loose(W), loose.awake >= (this.pressed(W) ? LIMIT.pressed : LIMIT.busy)); } if (this.due.length && !this.jam && (W.tick + V.id) % 3 === 0) { const C = this.due.pop(); if (!C.off) this.part(C, W); } /* one column every third step */ if (V.version === this.seen && !this.left) return; this.seen = V.version; this.left = false; const I = V.integrity, ow = V.owner, solid = this.solid || (this.solid = new Map()); solid.clear(); let n = 0, ch = false;
    for (let q = 0; q < this.n; q++) {
      const L = this.cells[q]; if (!L.length) continue; let live = 0, sum = 0, o = -1, mixed = false; for (let i = 0; i < L.length; i++) { const v = L[i]; if (!I[v]) continue; live++; sum += I[v]; if (o < 0) o = ow[v]; else if (o !== ow[v]) mixed = true; }
      if (!live) { if (!this.gone[q]) { this.gone[q] = 1; ch = true; } continue; } if (this.gone[q]) { if (live === L.length) { this.gone[q] = 0; ch = true; this.back(q); } continue; }
      let off = live < L.length * .9 || sum < live * 118 || mixed; const w = this.below[q]; if (!off && w >= 0) off = !!this.gone[w]; if (!off && w < 0 && this.under[q].length) { let k = 0; for (const v of this.under[q]) if (I[v]) k++; off = k < this.under[q].length * .4; }
      if (!off && V.bodies.length > 1 && o > 0) { let s = solid.get(o); if (s === undefined) { s = V.bodies[o].solids < 1500 ? this.only(o) : false; solid.set(o, s); } off = s; } // a loose stack is not one piece
      if (!off) continue; if (n >= PER_STEP) { this.left = true; continue; } n++; ch = true; this.release(q, W, live / L.length);
    }
    if (ch) this.flag();
  }
  /** The ship was made whole: the box is in its place again, so the loose one goes. */
  back(q) { const P = this.out[q]; if (P) { P.alive = false; this.out[q] = null; } for (const C of this.cols) if (C.L.includes(q)) { C.off = false; C.hold = C.hold0; } this.felt.length = this.due.length = 0; this.calm = this.V.world?.time + 8 || 0; } /* fresh lashings hold while she rights herself */
  /** Repair: what was about to part is fast again, also where no box had gone yet. */
  relash(W) { for (const C of this.cols) { C.off = false; C.hold = C.hold0; } this.felt.length = this.due.length = 0; this.calm = W.time + 8; this.seen = -1; }
  only(o) { const { bp, integrity: I, owner: w } = this.V; for (let v = 0; v < I.length; v++) if (I[v] && w[v] === o && bp.mat[v] !== 9) return false; return true; }
  release(q, W, whole) {
    const V = this.V, s = this.S[q], L = this.cells[q], I = V.integrity, h = V.hull; let b = null; for (const v of L) if (I[v]) { b = V.bodies[V.owner[v]]; break; } this.gone[q] = 1; if (!b) return null;
    V.restToWorld(b, s.x, s.y, s.z, AT); b.velAt(AT[0], AT[1], AT[2], VE); let m = 0; const quiet = V.quiet; V.quiet = true; for (const v of L) { const c = h.chunkOf[v]; m += h.w0[c] / h.solid0[c]; if (I[v]) V.kill(v); } V.quiet = quiet; V.version++; // m: what the ship is lighter by
    dice = W; const n = thin(W, loose(W)), pos = AT.slice(), vel = VE.slice(), B = W.blown, near = B && W.time - B.t < 1.5 ? B : null; let dx = 0, dy = 0, dz = 0, k = 0; if (near) { dx = pos[0] - near.p[0]; dy = pos[1] - near.p[1]; dz = pos[2] - near.p[2]; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; k = clamp(1.25 - l / (near.R * 2), 0, 1) * Math.min(19, 5 + near.R * .5) * (.6 + .6 * R()); }
    vel[0] += dx * k; vel[1] += Math.max(.25, dy) * k; vel[2] += dz * k;
    if (n >= LIMIT.full || V.doomed && n > 30 || near && k > 14 && R() < .35) { for (let i = 0; i < (W.debris.length > 50 ? 1 : 2); i++) W.addDebris(1, [pos[0] + (R() - .5) * 4, pos[1] + R(), pos[2] + (R() - .5) * 1.5], b.quat, [2 + 3 * R(), .08, 2.2], [vel[0] + (R() - .5) * 5, vel[1] + 3 * R(), vel[2] + (R() - .5) * 5], 900); return null; } // burst: wall panels
    const P = load(makeProp('container', pos, vel, { quat: Array.from(b.quat), ang: [b.ang[0] + (R() - .5) * k * .22, b.ang[1] + (R() - .5) * k * .12, b.ang[2] + (R() - .5) * k * .22] }), clamp(m, 5000, 34000), W); P.tint = s.c; if (V.doomed) P.free = true; W.props.push(P); this.out[q] = P;
    const e = k * 2.2e4 + (1 - whole) * 2e5; for (let i = 0; i < 2 && e > 4e4; i++) dentProp(P, pos[0] - dx * 1.2 + (R() - .5) * 3.4 * b.M[0], pos[1] - dy * 1.2 + (R() - .5), pos[2] - dz * 1.2 + (R() - .5) * 3.4 * b.M[2], e * (.6 + .8 * R())); if (near) P.burnt = Math.min(.55, k * .03 * R() * 1.4); return P;
  }
}
