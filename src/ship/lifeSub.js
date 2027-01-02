// Submarine under command: Q floods the tanks and takes her down, E blows them and brings her up. The ordered depth is held by trim force, the bow planes give
// the angle. Below test depth the hull groans, then gives way (rooms crush one by one, sim/flood.js), and with enough water in her no tank brings her back.
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, R = Math.random, a3 = [0, 0, 0], RHO = 1025, G9 = 9.81;
export class SubLife {
  constructor(G, e, life) { this.G = G; this.e = e; this.life = life; this.order = 0; this.on = false; this.occ = e.vessel.bodies; const s = clamp(e.bp.strength / 3.6e8, .2, 3); this.crush = 35 * s; this.warn = 0; this.f = 0; }
  drive(dt) { // keys, while she is being driven
    const { G, e } = this, V = e.vessel, b = V.bodies[0]; if (G.selected !== e || G.rig?.mode !== 'chase') return; const K = G.rig.keys, dn = K.has('KeyQ'), up = K.has('KeyE'); if (!this.life.subHint) { this.life.subHint = true; G.hud?.toast?.('Q dives, E surfaces'); }
    if (!dn && !up) return; b.wake(); const deep = Math.max(0, this.depth()); if (dn) { if (!this.on) { this.on = true; this.order = deep; this.vent(); } this.order = Math.min(this.order + dt * 4.2, deep + 14, 900); } else if (this.on) { this.order = Math.max(-1, Math.max(this.order - dt * 5, deep - 16)); }
  }
  /** Metres of water over the normal waterline. */
  depth() { const b = this.e.vessel.bodies[0]; return this.G.ocean.heightAt(b.pos[0], b.pos[2]) - (b.pos[1] - b.com[1] + this.e.bp.draft); }
  vent() { const b = this.e.vessel.bodies[0], M = b.M, G = this.G; for (const x of [-32, -12, 12, 30]) { a3[0] = M[0] * x + M[4] * 11 + M[12]; a3[1] = M[1] * x + M[5] * 11 + M[13]; a3[2] = M[2] * x + M[6] * 11 + M[14]; G.effects?.spray?.(a3, [0, 1, 0], 1.5); } G.world.emit('airburst', a3, .5); }
  /** world.forces: body force each substep. */
  force(b, V, dt) {
    if (b.index !== 0 || !this.on) return; const W = b.mass * G9, D = this.depth(), v = b.vel[1], err = D - Math.max(this.order, -1), lift = RHO * G9 * b.subVol - W - (b.floodMass || 0) * G9, res = Math.max(0, RHO * G9 * b.totVol - W), want = clamp(err * .16, -3.4, 3.4), acc = clamp((want - v) * .55, -.9, .9); // m/s of climb asked for
    let F = b.mass * 1.6 * acc - lift; const cap = res * 1.12 + W * .012; F = clamp(F, -cap, Math.max(0, W * .055)); if (V.power < .05) F = 0; // dead boat: only her weight is left this.f += (F - this.f) * Math.min(1, dt * 2.2); b.force(0, this.f, 0); if (b.asleep) b.wake();
    const M = b.M, sp = b.vel[0] * M[0] + b.vel[1] * M[1] + b.vel[2] * M[2], ang = clamp(want * .045 * clamp(Math.abs(sp) / 3 + .25, 0, 1), -.16, .16) * (D > 1 || this.order > 1 ? 1 : 0), e = ang - M[1]; // bow up is M[1] > 0
    const I = b.I[2], zx = M[8], zy = M[9], zz = M[10], w = b.ang[0] * zx + b.ang[1] * zy + b.ang[2] * zz, T = I * clamp(e * .5 - w * .9, -.06, .06); b.torque(zx * T, zy * T, zz * T);
  }
  step(dt) {
    const { G, e } = this, V = e.vessel, b = V.bodies[0]; if (V.bodies !== this.occ) { this.occ = V.bodies; this.on = false; this.order = this.f = 0; } if (!b.alive) { this.on = false; return; } if (!this.on) return; const D = this.depth(); if (this.order <= 0 && D < .6) { this.on = false; this.f = 0; return; }
    if (D > this.crush * .72 && (this.warn -= dt) < 0) { const k = clamp((D / this.crush - .72) / .45, 0, 1); this.warn = 5.5 - 4.2 * k + R(); const x = (R() - .5) * 80, M = b.M; a3[0] = M[0] * x + M[12]; a3[1] = M[1] * x + M[13] + 5; a3[2] = M[2] * x + M[14]; G.world.emit('groan', a3, .7 + 1.4 * k); G.rig?.shake?.(a3, 3 + 8 * k);
      if (k > .35) { const s = R() < .5 ? 1 : -1, n = .10 + .30 * k; V.dentAt?.(x, 5.3 + (R() - .5) * 3, s * 5, 0, 0, -s * n, 5); V.changed = true; } }
    if (D < this.crush * .6) this.told = false;
  }
  update() {} dispose() {}
}
