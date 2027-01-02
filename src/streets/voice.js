// Who is heard when. Never more than three voices at once, with real pauses in between: a disaster is loud, not constant. Loudness follows the distance; at the far end of a street a shout is just about there.
import { VOICES } from './voices.js';
const { hypot, min, max } = Math, R = Math.random, rr = (a, b) => a + (b - a) * R();
const HOW = { vShout: [.85, 15, 1.5], vScream: [.8, 20, 2], vCall: [.7, 13, 2], vCry: [.5, 7, 3.6], vFar: [.55, 90, 6], vNear: [.6, 34, 4.6] };
export class Voices {
  constructor(D) { this.D = D; this.G = D.G; this.off = new Set(); /* kinds the player does not want at all */ this.clear(); this.said = {}; }
  clear() { this.live = []; this.list = []; this.t = 0; this.next = 0; this.bed = 0; this.act = 0; this.rest = 0; }
  get level() { const v = this.G.hud?.prefs?.voices; return Number.isFinite(v) ? v : 0; /* silent until the player turns it up */ }
  /** Somebody would cry out now. Kept for a moment; whether it is heard is decided in step(). */
  want(kind, p, k = 1) { if (this.list.length > 10 || !p?.pos || this.off.has(kind)) return; const c = this.G.camera.position, d = hypot(p.pos[0] - c.x, p.pos[1] - c.y, p.pos[2] - c.z); if (d > 170 || p.data && (p.data.said || -99) > this.t - 6) return; this.list.push({ kind, p, k, d, t: this.t }); }
  say(kind, pos, k, rate = 1) { const h = HOW[kind], g = h[0] * k * this.level; if (g < .01 || this.off.has(kind)) return false; const A = this.G.audio; if (!A?.play || !A.on && A.on !== undefined) return false; A.play(kind, pos, { gain: g, ref: h[1], wet: kind === 'vFar' ? .5 : .32, pri: 1.1, rate, late: true }); this.live.push(this.t + h[2] / rate); this.said[kind] = (this.said[kind] || 0) + 1; return true; }
  step(dt) {
    this.t += dt; const I = this.D.inc.list; if (!I.length) { if (this.list.length) this.list.length = 0; return; } if ((this.tick = (this.tick || 0) - dt) > 0) return; this.tick = .2; if (!(this.level > 0)) { this.list.length = 0; return; } const t = this.t; this.live = this.live.filter(e => e > t); this.list = this.list.filter(e => t - e.t < 1.2 && !e.p.gone && e.p.awake !== false);
    if (this.rest > t) { this.list.length = 0; return; } if (this.live.length) this.act += .2; if (this.act > 9) { this.act = 0; this.rest = t + rr(3, 7.5); return; }
    if (this.live.length < 3 && t > this.next && this.list.length) { /* the nearest is not always the one; the far ones make the street */ let b = null, bs = -1; for (const e of this.list) { const s = e.k * R() * (30 / (30 + e.d)); if (s > bs) { bs = s; b = e; } } this.list.splice(this.list.indexOf(b), 1); const p = b.p; if (p.data) p.data.said = t; if (this.say(b.kind, [p.pos[0], p.pos[1] + 1.55, p.pos[2]], 1, .93 + (p.id * 37 % 100) / 100 * .15)) this.next = t + rr(.5, 2.4); }
    if (t > this.bed) this.crowd(t);
  }
  /** Many people at once: the ones there are, or, where nobody is played out one by one, the street as it would sound from here. */
  crowd(t) {
    this.bed = t + 1.5; const c = this.G.camera.position; for (const q of this.D.inc.list) { if (!q.hot || q.level < 2 || this.live.length > 2) continue; const D = hypot(q.pos[0] - c.x, q.pos[2] - c.z); if (D > 750 || c.y > 420) continue; let n = 0, x = 0, z = 0; for (const p of this.G.people?.persons || []) { if (p.data?.streets?.q !== q || p.data.streets.what !== 'run' || p.data.streets.wait > 0) continue; n++; x += p.pos[0]; z += p.pos[2]; }
      if (n > 5) { x /= n; z /= n; const d = hypot(x - c.x, z - c.z); if (this.say(d < 55 ? 'vNear' : 'vFar', [x, q.pos[1] + 1.6, z], min(1, .45 + n / 40))) { this.bed = t + rr(6, 13); return; } } else if (D > 170 && t - (q.cried || -99) > 14 && (q.age = this.D.inc.t - q.born) < 90) { q.cried = t; if (this.say('vFar', [q.pos[0], q.pos[1] + 2, q.pos[2]], .75)) { this.bed = t + rr(9, 18); return; } } } void max;
  }
}
export { VOICES };
