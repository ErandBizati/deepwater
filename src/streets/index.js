// A disaster in the city that feels like one. G.disaster: report(kind, pos, size, by) from anybody; the rest is found out by looking (events, G.city, G.fire, G.monsters).
//   incidents.js what is going on    ways.js ways out and in    folk.js the people in the street    services.js police, fire brigade, ambulances
//   voices.js + voice.js who is heard    signs.js alarms, power cuts, paper, ash    gear.js hoses, stretchers, barriers
// kinds: explosion (strength) collapse (radius) fire (MW) crash shots attack monster (size) flood (radius) nuke (kt) quake hurt storm falling.  Costs nothing while nothing happens.
import * as THREE from 'three';
import { Incidents } from './incidents.js';
import { Escape, onRoad, surface } from './ways.js';
import { Services } from './services.js';
import { Folk } from './folk.js';
import { Voices } from './voice.js';
import { Gear } from './gear.js';
import { Signs } from './signs.js';
import { netOf } from '../people/brain.js';
import { coast, groundY, ROADS } from '../world/plan.js';
const { hypot, min, max } = Math, R = Math.random;
export const ashore = (p, far = 45) => p && p[0] > 1500 && coast(p[0], p[2]) > -far;
const SEA = 280; // what comes out of the water this close to a street concerns the town
class Disaster {
  constructor(G) { this.G = G; this.on = true; this.inc = new Incidents({ onNew: q => this.born(q), onOver: q => this.over(q) }); this.serv = new Services(this); this.folk = new Folk(this); this.voices = new Voices(this); this.gear = new Gear(this); this.signs = new Signs(this); this.group = new THREE.Group(); this.group.add(this.gear.group, this.signs.mesh); this.t = 0; this.poll = 0; this.cpu = 0; this.stat = { saved: 0 }; this.shutAt = new Map(); this.stand = null; this.foot = (x, z) => surface(G, x, z); this.ground = (x, z) => G.terrain?.heightAt?.(x, z) ?? groundY(x, z); }
  get active() { return this.inc.list.length > 0; }
  clear() { this.serv.clear(); this.folk.clear(); this.inc.clear(); this.voices.clear(); this.gear.clear(); this.signs.clear(); this.shutAt.clear(); this.poll = 0; this.stat.saved = 0; }
  report(kind, pos, size = 1, by = null) { if (!this.on) return null; const p = pos && (pos.x !== undefined ? [pos.x, pos.y, pos.z] : pos); return ashore(p) ? this.inc.report(kind, p, size, by) : null; }
  lies(p, q) { return p.alive && !p.isPlayer && (p.state === 'down' || p.state === 'crawl' || p.pinned) && hypot(p.pos[0] - q.pos[0], p.pos[2] - q.pos[2]) < q.r + 60; }
  /** Goes to somebody lying near by with nobody beside them, and stays until the medics take over. */
  kneel(b, M, r) {
    const p = b.p; let o = null, od = r; M.each(p.pos[0], p.pos[2], r, q => { if (q === p || !q.alive || q.gone || q.isPlayer || q.pinned || q.data.carried || q.state !== 'down' && q.state !== 'crawl' || q.stands && q.awake) return; const w = q.helped; if (w && w !== p && w.awake && !w.gone && w.brain?.pat === q) return; const d = hypot(q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]); if (d < od) { od = d; o = q; } });
    if (!o || (this.G.fire?.heatAt?.(o.pos) ?? 0) > 2.5 || (this.G.city?.danger?.(o.pos)?.level ?? 0) > .5) return false; b.release(); b.pat = o; o.helped = p; b.mode = 'help'; b.t = 80; p.acting = null; p.phone = 0; return true;
  }
  covers(pos) { return this.inc.list.length > 0 && this.serv.covers(pos); }
  /** From Brain.step: do we steer this person? */
  lead(b, h, M) { const s = b.p.data.streets; if (!s && !this.inc.list.length) return false; try { return s?.unit ? this.serv.work(b, h, M, s) : b.p.data.carried && this.serv.waits(b) || this.folk.lead(b, h, M); } catch (e) { b.p.data.streets = null; if ((this.oops = (this.oops || 0) + 1) < 6) console.error('streets', e); return false; } }
  born(q) { q.way = new Escape(); q.wayT = -9; } over(q) { /* whoever still lies there is not forgotten: the medics on foot get a call for each */ for (const p of this.G.people?.persons || []) if (this.lies(p, q)) this.G.people.ashore?.aid?.call?.(p.pos, 'hurt'); for (const p of this.G.people?.persons || []) if (p.data?.streets?.q === q && !p.data.streets.unit) { p.data.streets.over = true; p.data.streets.rest ??= 3 + R() * 25; } }
  // ------------------------------------------------------------------------------------------------ what happened
  handle(e) {
    const p = e.pos; if (!p || !this.on) return; const s = e.strength || 0; switch (e.type) {
      case 'explosion': if (e.yieldKt) this.report('nuke', p, e.yieldKt, e.by); else if (s > .12 && this.report('explosion', p, min(14, s), e.by)) this.signs.bang(p, 25 + 30 * min(3, s)); break;
      case 'nuke': this.report('nuke', p, e.yieldKt || s ** 3, e.by); break; case 'collapse': this.report('collapse', p, e.radius || 8 + s * 6, e.by); break; case 'crash': if (s > .8) this.report('crash', p, s, e.by); break;
      case 'gunshot': case 'shot': if (e.by?.role !== 'guard' && (this.shotT || -9) < this.t - .5) { this.shotT = this.t; this.report('shots', p, 1, e.by); } break; case 'death': if (e.by && e.by.role !== 'guard') this.report('attack', p, 1, e.by); break; case 'quake': if (s > 1.5 && (this.quakeT || -9) < this.t - 5) { this.quakeT = this.t; this.report('quake', p, s); } break; case 'meteor': this.report('explosion', p, 2 + s * 3); break; case 'glass': if (this.inc.list.length && s > .4) this.signs.shop(p); break; default: } }
  /** What nobody reports: seen by looking round once a second. */
  look() {
    const G = this.G, I = this.inc; for (const m of G.monsters?.list || []) { if (m.alive === false) continue; const p = m.at?.() || m.pos; this.beast(m, p, m.size || 3); }
    /* aliens that mean harm: ships and beings; from the calm ones nobody runs because of us */ const A = G.aliens; if (A?.list) { let n = 0; for (const c of [...A.beings || [], ...A.list]) { if (n > 5 || !c.alive || c.gone || !c.pos || !this.angry(c)) continue; if (this.beast(c, c.pos, c.r ? min(12, 3 + c.r * .2) : 2)) n++; } }
    for (const s of G.city?.destroy?.collapse?.list || []) if (!s.rest && s.rad > 4 && !s.told) { s.told = true; this.report('collapse', s.pos, min(60, s.rad)); } for (const f of G.fire?.sources || []) if (f.Q > .8 && !I.at([f.x, 0, f.z], 25)) this.report('fire', [f.x, f.y, f.z], f.Q);
    const T = G.city?.tide; if (T?.seen) for (let i = 0; i < 14; i++) { const n = ROADS.nodes[R() * ROADS.nodes.length | 0], d = T.depthAt(n[0], n[1]); if (d > .4) { const q = I.at([n[0], 0, n[1]]); if (q && q.has('flood')) q.last = I.t; else this.report('flood', [n[0], n[2] || 0, n[1]], 90 + 40 * d); break; } } }
  angry(c) { const S = c.S; return c.kind !== undefined && ((S?.moodOf?.(c) ?? c.mood ?? 0) >= 1 || (S?.t ?? 0) < (c.fightT || 0)); }
  /** Something big that moves: the danger goes with it. From the sea it counts where it comes nearest to a street. */
  beast(m, p, size) { const I = this.inc; if (!ashore(p, SEA)) return false; let x = p[0], z = p[2]; if (coast(x, z) < 0) { const h = onRoad(x, z, SEA + 40); if (!h) return false; const d = hypot(h.x - x, h.z - z), k = max(0, 1 - 45 / (d || 1)); x += (h.x - x) * k; z += (h.z - z) * k; } const at = [x, this.ground(x, z), z], q = I.list.find(q => q.by === m) || I.list.find(q => q.band?.has(m)); if (q) { if (q.by === m) { q.pos[0] = x; q.pos[1] = at[1]; q.pos[2] = z; } q.last = I.t; return true; } const n = I.report('monster', at, size, null); if (n) { if (!n.by || n.by.alive === false) n.by = m; (n.band ||= new Set()).add(m); } return !!n; }
  /** Everybody here whom the police have to fight. */
  foes(q, r) { const L = [], G = this.G, x = q.pos[0], z = q.pos[2]; for (const m of G.monsters?.targets?.(x, z, r + 60) || []) L.push(m); if (q.band) for (const m of q.band) if (m.alive && !m.gone && !L.length || m.alive && m.faction === 'aliens') L.push(m); for (const p of G.people?.persons || []) if (p.alive && p.awake && !p.isPlayer && p.role !== 'civil' && p.role !== 'guard' && G.factions?.hostile?.('guards', p.faction) && hypot(p.pos[0] - x, p.pos[2] - z) < r) L.push(p); return L; }
  /** More than pistols can do anything about: the police stop fighting, get people out and hold a wider ring. */
  hopeless(q, foes) { if (!foes) { q.fought = 0; q.lostCause = false; return; } q.fought = (q.fought || 0) + max(1, this.inc.list.length) * (this.serv.units.some(u => u.q === q && u.what === 'police' && u.st === 'there') ? 1 : 0); const big = q.by?.parts || (q.by?.size || 0) > 6 || (q.by?.r || 0) > 8; if ((q.fell || 0) > 2 || big && q.fought > 25 || q.fought > 100) q.lostCause = true; }
  probe(q) {
    const G = this.G, x = q.pos[0], z = q.pos[2]; let f = 0; for (const s of G.fire?.sources || []) if (s.Q > .05 && hypot(s.x - x, s.z - z) < q.r + 35) f += s.Q; q.fire = f; const F = this.foes(q, q.r + 10), by = q.by; let foes = F.length; if (by && !F.includes(by) && by.alive !== false && !by.gone && by.health && by.role !== 'guard' && by.pos && G.factions?.hostile?.('guards', by.faction) && hypot(by.pos[0] - x, by.pos[2] - z) < q.r + 80 && !by.isPlayer) foes++; q.foes = foes; this.hopeless(q, foes); if (foes && q.level < 3) this.inc.report('attack', q.pos, 1);
    let hurt = 0; for (const p of G.people?.persons || []) if (this.lies(p, q)) { hurt++; if (p.awake && R() < .07) this.voices.want(p.health?.pain > .7 && R() < .4 ? 'vScream' : 'vCry', p, 1.1); } q.hurt = hurt; if (hurt && q.level < 2 && !q.told) { q.told = true; this.inc.report('hurt', q.pos, 1); } let fall = false; for (const s of G.city?.destroy?.collapse?.list || []) if (!s.rest && hypot(s.pos[0] - x, s.pos[2] - z) < q.r + 20) fall = true; q.falling = fall; let w = hurt; q.care = this.serv.units.some(u => u.q === q && u.pat); for (const u of this.serv.units) if (u.q === q && (u.pat || u.lift || u.st === 'there' && u.t < 45)) w++; /* nobody has been here yet: it does not simply blow over */ if (q.level > 1 && this.inc.t - q.born < 200 && !this.serv.units.some(u => u.q === q && u.st !== 'drive') && !q.seen) w++; q.work = w; q.bad = null; }
  // ------------------------------------------------------------------------------------------------ asked by the others
  wet(q, p) { const T = this.G.city?.tide; return !!(q.has('flood') && T?.seen !== false && T?.depthAt && T.depthAt(p[0], p[2]) > .2); }
  hot(q) { return q.fire > .25; }
  /** The i-th fire from here, as [x, y, z]. */
  source(q, pos, i = 0) { const L = []; for (const s of this.G.fire?.sources || []) if (s.Q > .08 && hypot(s.x - q.pos[0], s.z - q.pos[2]) < q.r + 40) L.push(s); if (!L.length) return null; L.sort((a, b) => hypot(a.x - pos[0], a.z - pos[2]) - hypot(b.x - pos[0], b.z - pos[2])); const s = L[i % min(L.length, 3)]; return [s.x, s.y, s.z]; }
  ruins(q) { const t = this.inc.t; if (!q.ruin || t - q.ruinT > 6) { q.ruin = (this.G.city?.trouble?.(q.pos, min(180, q.r + 40), 8) || []).filter(o => o.state !== 'burning'); q.ruinT = t; } return q.ruin; }
  /** One question for everybody in the same corner of the town. */
  refuge(q, pos) { const k = (pos[0] / 60 | 0) + ',' + (pos[2] / 60 | 0), m = q.doors ||= new Map(); if (!m.has(k)) m.set(k, (q.asked = (q.asked || 0) + 1) > 12 ? null : this.G.city?.refuge?.(pos, q.pos, 90) || null); return m.get(k); }
  /** Is the street here cut? Then a car is no use. */
  shut(pos) { const C = this.G.city, h = onRoad(pos[0], pos[2], 40); if (!h) return true; if (!C?.blocked) return false; let o = this.shutAt.get(h.index); if (!o || o.t < this.inc.t - 3) this.shutAt.set(h.index, o = { t: this.inc.t, v: C.blocked(h.index)?.pass === false }); return o.v; }
  // ------------------------------------------------------------------------------------------------ frame
  ways(dt) { /* one slice of one incident's ways a frame */ const N = netOf(this.G); if (!N?.n) return; const I = this.inc.list; let j = null; for (const q of I) if (q.way.job) j = q; if (!j) for (const q of I) if (q.hot && this.inc.t - q.wayT > 2.5 && q.way.stale(N, q)) { q.wayT = this.inc.t; const T = this.G.city?.tide; q.way.start(N, q.pos, q.r, { avoid: this.avoid(q), flood: q.has('flood') && T?.seen ? (x, z) => T.depthAt(x, z) : null }); j = q; break; } j?.way.run(.22); void dt; }
  avoid(q) { const A = []; for (const s of (this.G.fire?.sources || []).slice(0, 8)) if (s.Q > .5) A.push({ x: s.x, z: s.z, r: 10 + 4 * Math.sqrt(s.Q) }); for (const o of this.inc.list) if (o !== q && o.hot) A.push({ x: o.pos[0], z: o.pos[2], r: o.r }); return A; }
  step(dt) {
    if (!this.on || !(dt > 0)) return; this.t += dt; const near = this.G.camera.position.x > 700; if ((this.poll -= dt) <= 0) { this.poll = this.inc.list.length ? 1 : 1.5; if (near || this.inc.list.length) this.look(); if (near) this.serv.stations(1); } if (!this.inc.list.length && !this.serv.units.length && !this.signs.rings.length) { this.cpu = 0; return; }
    const t0 = performance.now(); this.inc.step(dt, q => this.probe(q)); this.ways(dt); this.serv.step(dt); this.sirens(); this.bars(); if ((this.al = (this.al || 0) - dt) <= 0) { this.al = 1; const T = this.G.vehicles?.traffic; if (T?.near) for (const q of this.inc.list) if (q.hot && q.level > 1) T.alarm(q.pos, min(130, q.r * 1.05), 1.4); } this.voices.step(dt); this.signs.step(dt); this.cpu = performance.now() - t0;
  }
  /** Units that are still only a number are heard coming; the nearest two. */
  sirens() { const A = this.G.audio, c = this.G.camera.position; if (!A?.loop) return; let n = 0; for (const u of this.serv.units) { if (u.v || u.st !== 'drive' || u.wait > 0 || n > 1) continue; const d = hypot(u.o.x - c.x, u.o.z - c.z); if (d > 900) continue; n++; A.loop(u.what === 'fire' ? 'sirenF' : u.what === 'aid' ? 'sirenA' : 'sirenP', [u.o.x, u.o.y + 2, u.o.z], .5); } }
  /** The police shut the street behind them. */
  bars() { for (const u of this.serv.units) if (u.what === 'police' && u.st === 'there' && u.v && u.out && !u.bars && u.t > 7) { const v = u.v, q = u.q, h = onRoad(v.pos[0], v.pos[2], 30); u.bars = []; if (!h) continue; const w = h.edge.width / 2 - .6, dx = h.dir[0], dz = h.dir[1], f = (v.pos[0] - q.pos[0]) * dx + (v.pos[2] - q.pos[2]) * dz >= 0 ? 1 : -1, cx = h.x + dx * f * (v.spec.L / 2 + 3), cz = h.z + dz * f * (v.spec.L / 2 + 3); for (let e = -w + 1.1; e <= w - 1; e += 2.7) { const x = cx - dz * e, z = cz + dx * e; u.bars.push([x, this.foot(x, z), z, Math.atan2(dx, -dz) + (R() - .5) * .16]); } } }
  update(dt) { if (!this.on) return; if (this.serv.units.length || this.gear.group.children.some(m => m.visible)) { const g = this.foot; for (const u of this.serv.units) if (u.what === 'fire' && u.v) for (const p of u.crew) if (p.data.streets?.job === 'hose' && !p.gone) this.gear.hose(u, p, g); this.gear.draw(g); } this.signs.update(dt); void max; }
}
export function create(G) { const D = new Disaster(G); G.disaster = D; return D; }
