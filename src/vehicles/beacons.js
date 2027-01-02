// The light of sirens on the street and the houses: one lamp of the light pass (post/glows.js) per vehicle, red and blue in turn, for the nearest few. Nothing runs while no siren is on.
const MAX = 4, REACH = 170, { hypot, sin } = Math;
export class Beacons {
  constructor(sys) { this.sys = sys; this.on = new Map(); this.L = []; }
  clear() { for (const g of this.on.values()) g.remove(); this.on.clear(); }
  update() {
    const S = this.sys, L = this.L; L.length = 0; for (const v of S.list) if (v.siren && !v.dead) L.push(v); if (!L.length && !this.on.size) return; const G = S.G.pipeline?.glows, c = S.G.camera.position; if (!G?.add) return;
    let n = 0; for (const v of L) { const m = v.matrix, d = v._bd = hypot(m[12] - c.x, m[13] - c.y, m[14] - c.z); if (d < REACH) L[n++] = v; } L.length = n; if (n > MAX) { L.sort((a, b) => a._bd - b._bd); L.length = MAX; }
    for (const [v, g] of this.on) if (!L.includes(v)) { g.remove(); this.on.delete(v); }
    const t = S.G.env.u.uTime.value, night = S.night || 0; for (const v of L) { let g = this.on.get(v); if (!g) this.on.set(v, g = G.add({ pos: [0, 0, 0], color: [1, .05, .03], power: 0, size: .5 })); const red = sin(t * 14) > 0, m = v.matrix, s = v.spec, y = (s.bar?.[1] ?? s.H) + .25, x = s.bar?.[0] ?? -.2, z = (red ? -1 : 1) * s.W * .3; for (let i = 0; i < 3; i++) g.pos[i] = m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i]; const C = g.color; C[0] = red ? 1 : .06; C[1] = red ? .05 : .16; C[2] = red ? .03 : 1; g.power = (60 + 340 * night) * (1 - v._bd / REACH); }
  }
}
