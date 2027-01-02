// Mooring lines: springs from fairleads to anchors on the sea bed that pull, stretch and snap. bp.moorings = [{ pos: [local], anchorRadius, k?, breakAt? }]
// vessel.moorings = [{ alive, a: [fairlead, world], b: [anchor, world], tension 0..1 of the breaking load, body, rest }] for drawing and sound.
import { clamp, toWorld, dirToWorld, len3 } from './math.js';
const v3 = [0, 0, 0];
class Mooring {
  resetMoorings() {
    const list = this.bp.moorings || []; this.moorings = []; if (!list.length) return; const b = this.bodies[0], T = this.world.terrain, m = this.bp.mass;
    for (const s of list) {
      const a = toWorld(b.M, s.pos[0], s.pos[1], s.pos[2], [0, 0, 0]), l = Math.hypot(s.pos[0], s.pos[2]) || 1, R = s.anchorRadius || 400; dirToWorld(b.M, s.pos[0] / l, 0, s.pos[2] / l, v3); const x = a[0] + v3[0] * R, z = a[2] + v3[2] * R, y = Math.min(T.heightAt(x, z), a[1] - 5), d = len3(x - a[0], y - a[1], z - a[2]), k = s.k > 0 ? s.k : m * 0.012 / Math.sqrt(list.length);
      this.moorings.push({ alive: true, a, b: [x, y, z], k, rest: d * 0.992, breakAt: s.breakAt > 0 ? s.breakAt : k * d * 0.085, tension: 0, body: 0, chunk: this.nearChunk(s.pos), pos: s.pos });
    }
  }
  pullMoorings(dt) { // called before the bodies step
    for (const m of this.moorings) {
      if (!m.alive) continue; const b = this.bodies[m.body = this.cBody[m.chunk]]; if (!b || !b.alive || b.pending) { if (!b || !b.alive) this.snap(m); continue; } if (this.cS[m.chunk] <= 0) { this.snap(m); continue; }
      toWorld(b.M, m.pos[0], m.pos[1], m.pos[2], m.a); const x = m.b[0] - m.a[0], y = m.b[1] - m.a[1], z = m.b[2] - m.a[2], d = len3(x, y, z) || 1, e = d - m.rest; if (e <= 0) { m.tension = 0; continue; }
      b.velAt(m.a[0], m.a[1], m.a[2], v3); const out = -(v3[0] * x + v3[1] * y + v3[2] * z) / d, F = Math.max(0, m.k * e * (1 + 12 * e / m.rest) + 0.15 * m.k * clamp(out, -4, 8)); m.tension = clamp(F / m.breakAt, 0, 1); if (F > m.breakAt) { this.snap(m); continue; } if (b.asleep) continue; b.force(x / d * F, y / d * F, z / d * F, m.a[0], m.a[1], m.a[2]);
    }
  }
  snap(m) { m.alive = false; m.tension = 0; this.world.emit('mooring', m.a, 1); }
}
export function mixMooring(V) { for (const k of Object.getOwnPropertyNames(Mooring.prototype)) if (k !== 'constructor') V.prototype[k] = Mooring.prototype[k]; }
