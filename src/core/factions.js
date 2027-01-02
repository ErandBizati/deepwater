// Who is angry at whom. Anger 0..1 per pair, both ways; hostile from .5. Cools slowly unless war was declared.
export class Factions {
  constructor() { this.m = new Map(); this.subs = []; this.now = 0; this.tr = new Map(); }
  /** Peace was made a moment ago: the last bullets still land, but nobody starts it all again over them. */
  truce(a, b) { return this.tr.size > 0 && this.tr.get(this.key(a, b)) > this.now; }
  key(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  level(a, b) { return a === b ? 0 : this.m.get(this.key(a, b))?.v || 0; }
  hostile(a, b) { return this.level(a, b) >= .5; }
  anger(a, b, amount = 1, war = false) { if (!a || !b || a === b) return 0; const k = this.key(a, b); if (war) this.tr.delete(k); else if (this.truce(a, b)) return this.level(a, b); const q = this.m.get(k) || { a, b, v: 0, war: false }, was = q.v; q.v = Math.min(1, q.v + amount); q.war ||= war; q.t = 0; this.m.set(k, q); if (was < .5 && q.v >= .5) this.tell(a, b, true); return q.v; }
  peace(a, b) { const k = this.key(a, b), was = this.hostile(a, b); this.m.delete(k); if (was) { this.tr.set(k, this.now + 20); this.tell(a, b, false); } }
  drop(a) { for (const [k, q] of [...this.m]) if (q.a === a || q.b === a) { this.m.delete(k); if (q.v >= .5) this.tell(q.a, q.b, false); } }
  enemies(a, out = []) { out.length = 0; for (const q of this.m.values()) if (q.v >= .5) { if (q.a === a) out.push(q.b); else if (q.b === a) out.push(q.a); } return out; }
  step(dt) { this.now += dt; if (this.tr.size) for (const [k, t] of this.tr) if (t <= this.now) this.tr.delete(k); for (const [k, q] of this.m) { q.t += dt; if (q.war || q.t < 45) continue; const was = q.v; q.v -= dt * .01; if (was >= .5 && q.v < .5) this.tell(q.a, q.b, false); if (q.v <= 0) this.m.delete(k); } }
  on(fn) { this.subs.push(fn); return () => { const i = this.subs.indexOf(fn); if (i >= 0) this.subs.splice(i, 1); }; }
  tell(a, b, war) { for (const f of this.subs) try { f(a, b, war); } catch (e) { console.error('factions', e); } }
  calm() { this.m.clear(); this.tr.clear(); }
}
