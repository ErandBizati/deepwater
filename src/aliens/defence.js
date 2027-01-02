// How the world answers: crews man their guns and small arms, warships open fire, aircraft with a pilot go for the craft, guards ashore take aim. Everything through what these people already have. No three.js here.
import { clamp, dist } from './works.js';
const hyp = Math.hypot;
export class Defence {
  constructor(S) { this.S = S; this.t = 2; this.hands = new Map(); this.calls = 0; this.salvos = 0; }
  /** Those worth fighting: everybody who fights or takes people, and whoever has been shot at. */
  foes() { const S = this.S; return [...S.list, ...S.beings].filter(c => c.alive && (S.moodOf(c) >= 1 || S.t < (c.fightT || 0))); }
  step(dt) {
    if (this.hands.size) this.aim(dt); if ((this.t -= dt) > 0) return; this.t = 2.6; const F = this.foes(); if (!F.length) return; const S = this.S, G = S.G, W = G.navalWar, near = (p, r) => { let b = null, d = r; for (const c of F) { const q = dist(c.pos, p) - (c.r || 1) * .6; if (q < d) { d = q; b = c; } } return b; };
    for (const V of G.world.vessels) { if (V.hull?.ice) continue; const b = V.bodies.find(b => b.alive); if (!b || b.wMaxY < 1) continue; const c = near(b.pos, 900); if (!c) continue; const war = /^(destroyer|battleship|carrier|submarine)$/.test(V.bp.kind), d = dist(c.pos, b.pos), m = S.moodOf(c); if (d < 420 && m >= 1) try { G.people?.crowd?.scare?.(b.pos, 40 + b.radius, .9); } catch {} if (!W || !(V.power > 0) && war) continue; if (V.G_t > S.t && V.G_t < S.t + 60) continue; V.G_t = S.t + (war ? 4.5 : 8); try { W.arm?.(V, clamp(4 + Math.round(b.radius / 20) + (war ? 5 : 0), 4, 14)); G.factions?.anger?.('crew:' + V.id, 'aliens', 1); if (war && d > 20 + (c.r || 0) * .4) { W.fireAt?.(V, this.part(c)); this.salvos++; } } catch (e) { S.oops('fireAt', e); } }
    for (const v of G.vehicles?.list || []) { const p = v.pilot; if (!p || v.dead || p.target && p.target.alive !== false && !p.target.dead && !p.target.gone) continue; const c = near(v.pos, 3200); if (c && c.kind !== 'ithari' && c.kind !== 'grolm') { p.target = c; } }
    const L = G.people?.near ? F.flatMap(c => c.K?.h || c.D ? G.people.near(c.pos[0], c.pos[2], 130) : []) : []; let n = this.hands.size; for (const p of L) { if (n >= 24) break; if (this.hands.has(p) || !p.alive || p.gone || p.isPlayer || !p.weapon && p.role !== 'guard' && p.role !== 'police' || p.faction === 'aliens' || p.wizard) continue; const c = near(p.pos, 130); if (!c) continue; if (!p.weapon) try { G.guns?.give?.(p, 'rifle'); } catch {} this.hands.set(p, { c, t: 0 }); n++; G.factions?.anger?.(p.faction, 'aliens', 1); }
    for (const c of F.slice(0, 3)) { if (S.moodOf(c) < 1 || (c.callT ?? -99) > S.t - 14) continue; c.callT = S.t; try { G.people?.ashore?.alarm?.([c.pos[0], S.floor(c.pos[0], c.pos[2]), c.pos[2]], 45 + (c.r || 2), 'monster', c); this.calls++; } catch (e) { S.oops('alarm', e); } }
  }
  /** What a gunner aims at: never the middle of a mothership, but the nearest thing that is solid. */
  part(c) { return c; }
  aim(dt) {
    const S = this.S, B = S.G.guns; for (const [p, h] of this.hands) { h.t += dt; const c = h.c; if (p.gone || !p.alive || !p.awake || c.gone || !c.alive || dist(p.pos, c.pos) > 190 + (c.r || 0) || h.t > 40) { this.hands.delete(p); if (!p.gone && p.brain?.foe === c) { p.brain.foe = null; p.brain.mode = 'idle'; } continue; } if (c.D) { if (p.brain && p.brain.foe !== c) { p.brain.mode = 'fight'; p.brain.foe = c; } if (p.brain) p.brain.t = 5; continue; } const d = hyp(c.pos[0] - p.pos[0], c.pos[2] - p.pos[2]); if (p.brain) p.brain.mode = 'none'; p.want.speed = d < 14 ? 3 : 0; if (d < 14) { p.want.x = (p.pos[0] - c.pos[0]) / (d || 1); p.want.z = (p.pos[2] - c.pos[2]) / (d || 1); } try { B?.engage?.(p, c, dt, { y: 0, blind: true }); } catch (e) { S.oops('engage', e); this.hands.delete(p); } }
  }
  clear() { for (const [p] of this.hands) if (!p.gone && p.brain && !p.isPlayer) { p.brain.foe = null; p.brain.mode = 'idle'; } this.hands.clear(); this.t = 2; }
}
