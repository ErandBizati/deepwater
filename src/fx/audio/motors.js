// Sound of everything that drives and flies, from loops of the bank (bank2.js) instead of bare oscillators. Same interface as the vehicles' own VehicleSound, which it extends: whatever that class learns later still works.
import { VehicleSound } from '../../vehicles/sound.js';
const { min, max, abs, hypot, exp, random } = Math, clamp = (x, a, b) => x < a ? a : x > b ? b : x, rr = (a, b) => a + (b - a) * random();
// engine: bank name, firings per second of the three layers, cylinders fired per turn, level
const ENG = { i4: ['i4_', [27, 73, 160], 2, .5], v6: ['v6_', [38, 110, 260], 3, .5], v8: ['v8_', [46, 130, 290], 4, .6], die: ['die_', [31, 62, 105], 3, .62], twin: ['twin_', [13, 38, 74], 1, .6], bike: ['bike_', [40, 170, 360], 2, .5] };
const OF = { sedan: 'i4', taxi: 'i4', van: 'i4', sports: 'v6', suv: 'v6', patrol: 'v6', pickup: 'v8', muscle: 'v8', bus: 'die', truck: 'die', sportbike: 'bike', cruiser: 'twin', jetski: 'twin' };
export class Motors extends VehicleSound {
  constructor(G) { super(G); this.map = new Map(); this.st = new Map(); this.ray = 0; }
  // ---- one-shots
  crash(p, s, m) { if (!this.may('c', .09)) return; const g = clamp(s / 15, .15, 1.3) * clamp(m / 1500, .5, 1.5); if (s > 5) this.shot('crumple', p, { gain: g * .85, ref: 20 + s * 1.5, pri: 2.2, rate: rr(1, 1.2) - clamp(s, 0, 25) * .012, wet: .35 }); else this.shot('hit0', p, { gain: g * .7, ref: 14, rate: rr(.9, 1.2) }); if (s > 7 && this.may('cg', .3)) this.shot('glass', p, { gain: g * .4, ref: 18, rate: rr(1, 1.2) }); }
  scrape(p, s) { if (this.may('s', .3)) this.shot('scuff', p, { gain: clamp(s * .035, .06, .35), ref: 12, rate: rr(.85, 1.15) }); }
  pop(p) { this.shot('backfire', p, { gain: .6, ref: 20, rate: .8 }); }
  gun(p) { if (this.may('g', .5)) this.shot('ciws', p, { gain: .55, ref: 90, rate: rr(.97, 1.03), pri: 2 }); }
  launch(p) { this.shot('rocketGo', p, { gain: .7, ref: 80, pri: 2 }); }
  stop() { for (const v of this.voices) { v.set?.(v.out.gain, 0, .05); v.v = null; } }
  update() { }
  // ---- continuous
  feed(sys, A, dt) {
    if (!A.on) return; this.ear = A.lp; const L = A.lp, me = sys.me, near = this.near ||= []; near.length = 0; this.el = (this.el || 0) + (dt || 0);
    if (this.el < .045 && !A.offline) return; const el = this.el; this.el = 0;
    for (const v of sys.list) { const cls = v.spec.cls, run = v === me || v.rail || v.auto || v.ai || cls === 'heli' && v.rotor > .05 || v.siren || v.horn || v.speed > 1.5; if (!run || v.dead && v.speed < 1.5) continue; const d = v === me ? 0 : hypot(v.pos[0] - L[0], v.pos[1] - L[1], v.pos[2] - L[2]), reach = cls === 'heli' ? 1600 : cls === 'plane' ? v.spec.prop ? 900 : 4000 : v.siren ? 500 : 140; if (d < reach) near.push({ d, v, w: (cls === 'heli' || cls === 'plane' ? 6 : v.siren ? 4 : 1) / (6 + d) + (v === me ? 9 : 0) }); }
    near.sort((a, b) => b.w - a.w); if (near.length > 6) near.length = 6; const live = new Set(); for (const { d, v } of near) { const id = v.sid ??= 'v' + (this.nid = (this.nid || 0) + 1); live.add(id); this.one(sys, A, v, id, d, v === me, el); }
    for (const [k] of this.map) if (!live.has(k.slice(0, k.indexOf('|')))) A._run(this.map, k, '', A.mach, 0, el, { k: .12 }); for (const id of this.st.keys()) if (!live.has(id)) this.st.delete(id);
  }
  one(sys, A, v, id, d, mine, el) {
    const S = v.spec, cls = S.cls, L = A.lp, slow = A.rate || 1, inside = mine && sys.cam.inside; let q = this.st.get(id); if (!q) this.st.set(id, q = { rpm: 0, load: 0, gear: v.gear, occ: 1, sq: 0, mach: 0, d }); const vr = d > 3 ? -(v.vel[0] * (v.pos[0] - L[0]) + v.vel[1] * (v.pos[1] - L[1]) + v.vel[2] * (v.pos[2] - L[2])) / d : 0, dop = clamp(343 / (343 - clamp(vr, -220, 220)), .65, 1.75), pan = mine ? 0 : A._pan(v.pos, d);
    if (!mine && (this.ray = (this.ray + 1) % 4) === 0) q.occ += ((A.blocked?.(v.pos, d) ? .35 : 1) - q.occ) * .5; if (mine) q.occ = 1; const air = clamp(20000 * exp(-d / 420) + 300, 300, 20000) * q.occ * (inside ? .32 : 1), out = (g, ref) => (mine ? inside ? .7 : 1 : ref / (ref + d)) * g * (.4 + .6 * q.occ);
    const put = (k, name, g, rate = 1, cut = air) => A._run(this.map, id + '|' + k, name, A.mach, g, el, { pan, cut: min(cut, air), rate: clamp(rate * dop * slow, .25, 3), k: .06 });
    const on = v.engine > .03 && !v.dead && (mine || v.rail || v.ai || v.auto), sp = v.speed || 0, thr = clamp(abs(v.throttle || 0) || v.load || 0, 0, 1);
    if (OF[v.kind] || cls === 'car' || cls === 'bike' || cls === 'ski') { if (!S.pedal) this.engine(v, q, put, out, on, thr, el, mine, S, air); else if (sp > 1.5 && v.on && this.may('ch' + id, max(.09, .5 / sp))) this.shot('chain', v.pos, { gain: .05, ref: 5, wet: 0 }); this.tyres(v, q, put, out, sp, S, el); }
    else if (cls === 'heli') { const r = clamp(v.rotor || 0, 0, 1.1), far = clamp((d - 60) / 300, 0, 1), work = .75 + .35 * clamp(abs(v.inp?.lift || 0), 0, 1); put('n', 'rotorNear', r > .04 ? out(.95 * r * r * work * (1 - far * .75), 60) : 0, max(.12, r), 7000); put('f', 'rotorFar', r > .04 ? out(1.25 * r * r * work * (.25 + far), 170) : 0, max(.12, r)); put('w', 'jetWhine', r > .04 ? out(.10 * r, 25) : 0, .45 + .35 * r, 5200); }
    else if (cls === 'plane' && S.prop) { const p = max(v.pow || 0, on ? .14 : 0); put('p', 'propel', p > .01 ? out(.8 * (.35 + .65 * p), 40) : 0, .42 + .62 * p, 900 + 7000 * p); put('a', 'rush2', mine ? clamp(sp / 75, 0, 1) ** 2 * .4 : 0, .8 + sp / 160); }
    else if (cls === 'plane') { const p = v.pow || 0, b = v.burner || 0, far = clamp((d - 250) / 1200, 0, 1), behind = d > 5 ? clamp(.65 - .35 * ((v.pos[0] - L[0]) * -v.R[0] + (v.pos[2] - L[2]) * -v.R[2]) / d, .3, 1) : .8; const run = p > .01 || mine && on; put('r', 'jetRoar', run ? out((.16 + .85 * p) * (1 - far * .8) * behind, 130) : 0, .72 + .45 * p, 1400 + 9000 * p); put('b', 'jetBurn', b > .03 ? out(b * 1.0 * (1 - far * .5), 190) : 0, .9 + .2 * b); put('w', 'jetWhine', run ? out(.2 * (.3 + p) * (1.35 - behind), 45) : 0, .55 + .65 * p); put('f', 'jetFar', run ? out(1.1 * far * (.2 + p + b * .6), 700) : 0, .8 + .3 * p); put('a', 'rush2', mine ? clamp(sp / 260, 0, 1) ** 1.6 * .5 : 0, .8 + sp / 420); this.mach(v, q, d, mine, sp); if (v.gearDown !== q.leg) { if (q.leg !== undefined && this.may('gl', 1)) this.shot('gearLeg', v.pos, { gain: .35, ref: 10 }); q.leg = v.gearDown; } }
    else if (cls === 'canopy') { if (v.open > .3 && !q.op) { q.op = 1; this.shot('canopy', v.pos, { gain: .6, ref: 14 }); } put('a', 'rush2', out(clamp(sp / 22, .08, 1) * .3, 9), .8 + sp / 60); }
    put('s', v.kind === 'fireengine' ? 'sirenFire' : v.kind === 'ambulance' ? 'sirenAid' : 'sirenNear', v.siren && !v.quiet && !v.dead ? out(.5, 60) : 0, 1, 5200); if (v.horn && !v.dead && !q.horn) this.shot(S.pedal ? 'bell' : S.mass > 8000 ? 'hornT' : 'horn4', v.pos, { gain: S.pedal ? .25 : .5, ref: 30, pri: 1.6, late: false }); if (v.horn && this.may('hn' + id, .8)) q.horn = 0; else q.horn = v.horn;
  }
  engine(v, q, put, out, on, thr, el, mine, S, air) {
    const E = ENG[OF[v.kind] || 'i4'], [nm, F, per, lvl] = E, red = S.red || 6000, want = on ? max(S.red ? red * .11 : 700, v.rpm || 0) : 0; q.rpm += (want - q.rpm) * min(1, el * 22); q.load += (thr - q.load) * min(1, el * 12);
    if (v.gear !== q.gear) { if (mine && on && this.may('sh', .25) && v.gear > 0) { this.shot('shift', v.pos, { gain: .16, ref: 6, late: false, wet: .05 }); if (v.gear > q.gear && q.load > .7 && (v.kind === 'sports' || v.kind === 'sportbike')) this.shot('blowoff', v.pos, { gain: .13, ref: 6, late: false, wet: .05 }); else if (v.gear < q.gear && v.kind === 'muscle' && random() < .5) this.shot('backfire', v.pos, { gain: .22, ref: 12, late: false }); } q.gear = v.gear; }
    // equal-power blend between the two layers whose own speed is nearest
    const f = q.rpm / 60 * per * (.995 + .01 * random()); const x = f > 0 ? Math.log(max(f, 1)) : 0, a = Math.log(F[0]), b = Math.log(F[1]), c = Math.log(F[2]), w = [clamp((b - x) / (b - a), 0, 1), 0, clamp((x - b) / (c - b), 0, 1)]; w[1] = max(0, 1 - w[0] - w[2]); const rel = clamp(q.rpm / red, 0, 1.05), g = on && f > 2 ? lvl * (.30 + .45 * q.load + .28 * rel) * (S.mass > 8000 ? 1.15 : 1) : 0, cut = (420 + 3000 * rel + 7500 * q.load * (.35 + .65 * rel)) * (mine ? 1 : .8), ref = S.mass > 8000 ? 15 : OF[v.kind] === 'v8' || S.cls === 'bike' ? 11 : 8;
    for (let i = 0; i < 3; i++) { const r = f / F[i]; put('e' + i, nm + i, r > .3 && r < 2.9 ? out(g * Math.sqrt(w[i]), ref) : 0, r, cut); }
    if (S.cls === 'ski') { put('j', 'hose', on ? out(.35 * (v.jet || thr), 12) : 0, .8 + .4 * rel); }
  }
  tyres(v, q, put, out, sp, S, el) {
    if (S.cls === 'ski') { put('h', 'wash', v.inSea ? out(clamp(sp / 20, 0, 1) * .5, 14) : 0, .8 + sp / 45); return; } let sl = 0; for (const w of v.wheels || []) if (w.slip > sl) sl = w.slip; q.sq += ((v.on ? clamp((sl - .12) * 1.25, 0, 1) : 0) - q.sq) * min(1, el * 14); const road = v.onRoad, h = v.on ? clamp(sp / 42, 0, 1) : 0;
    put('k', 'skid', road && q.sq > .04 ? out(q.sq * .34, 16) : 0, .86 + .2 * q.sq + min(sp, 40) * .003); put('d', 'skidDirt', !road && v.on ? out(clamp(h * .55 + q.sq * .5, 0, .8) * .55, 12) : 0, .8 + .35 * h); put('r', 'roll', road ? out(h ** 1.4 * .34 * (S.pedal ? .4 : 1), 9) : 0, .7 + .5 * h, 700 + 5000 * h); put('a', 'rush2', v === this.G.vehicles?.me ? clamp((sp - 12) / 55, 0, 1) ** 1.5 * (S.cls === 'bike' ? .5 : .28) : 0, .8 + sp / 120);
  }
  /** The cone of a jet faster than sound sweeps over the listener: one double crack. */
  mach(v, q, d, mine, sp) { if (mine) { if (sp > 344 && q.mach <= 344 && this.may('mb', 3)) this.shot('boomSonic', v.pos, { gain: .3, ref: 30, late: false }); q.mach = sp; return; } if (sp > 344) { const L = this.ear, x = L[0] - v.pos[0], y = L[1] - v.pos[1], z = L[2] - v.pos[2], ahead = (x * v.vel[0] + y * v.vel[1] + z * v.vel[2]) / sp, side = Math.sqrt(max(0, d * d - ahead * ahead)), m = sp / 343, inn = -ahead > side * Math.sqrt(m * m - 1); if (inn && q.cone === false && d < 3500) this.shot('boomSonic', L, { gain: clamp(700 / (120 + d), .25, 1.5), ref: 1e5, pri: 4, late: false, wet: .6 }); q.cone = inn; } else q.cone = undefined; }
}
