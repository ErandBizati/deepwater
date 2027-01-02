// Magic: thirty-two spells of our own, cast from the camera, from the hand of whoever the player is, or by wizards with a temper. System id: magic.
// spells.js what each spell does · core.js who, at what, and how it is undone · wizard.js the wizard's mind · fx.js, shaders.js, figures.js the picture.
import { Magic, add, sub, unit, dist } from './core.js';
import { SPELLS, ORDER } from './spells.js';
import { MagicFx } from './fx.js';
import { Wizard, LEVEL, STAGES } from './wizard.js';
import { Animator } from '../people/motion/animator.js';
import { loadPack } from '../people/motion/clip.js';
import { INDEX as I } from '../people/motion/rig.js';
import * as K from '../people/motion/quat.js';
const R = Math.random, clamp = K.clamp, PW = { label: 'Power', min: 1, max: 10, def: 5, unit: '' };
const BOOKS = [
  ['magicSky', 'Fire and storm', ['ember', 'star', 'seekers', 'chain', 'gale'], '<path d="M12 21c-4 0-6-2.600-6-5.600 0-3.400 3-4.800 3.600-8.400 2 1 3 2.600 3 4.400.9-.5 1.400-1.400 1.400-2.600 2.400 1.600 4 4 4 6.600 0 3-2 5.600-6 5.600zM18.500 2.500 16 6h3l-2.500 3.500"/>'],
  ['magicSea', 'Ice and sea', ['lance', 'winter', 'wall', 'part', 'deep'], '<path d="M12 2v11M7.500 4.500 12 8l4.500-3.500M7 9.500l5 2.500 5-2.500M3 17c2 0 2-1.500 4.500-1.500S10 17 12 17s2-1.500 4.500-1.500S19 17 21 17M3 21c2 0 2-1.500 4.500-1.500S10 21 12 21s2-1.500 4.500-1.500S19 21 21 21"/>'],
  ['magicEarth', 'Stone', ['quake', 'rampart', 'petrify', 'warden'], '<path d="M3 21h18M5 21l1.500-9L10 9l2 12M12 21l1-14 4-3 2 17M8 14l2 1M15 10l2 .5"/>'],
  ['magicForce', 'Force', ['hand', 'float', 'dome', 'unmake'], '<path d="M8 13V6.500a1.500 1.500 0 0 1 3 0V11M11 10V4.500a1.500 1.500 0 0 1 3 0V11M14 11V6a1.500 1.500 0 0 1 3 0v8c0 4-2 7-5.500 7S6.500 19 5 16l-1.500-3a1.400 1.400 0 0 1 2.500-1.300L8 14M20 3l1.500-1M20.500 7H22M4 5 2.500 4"/>'],
  ['magicSpace', 'Space and time', ['hunger', 'blink', 'gates', 'still'], '<circle cx="12" cy="12" r="3.500"/><path d="M12 3a9 9 0 0 1 9 9M12 21a9 9 0 0 1-9-9M12 6a6 6 0 0 0-6 6M12 18a6 6 0 0 0 6-6"/>'],
  ['magicLife', 'Life and death', ['mend', 'breath', 'raise', 'crew'], '<path d="M12 12c-3-5-8-3.500-8 .5S9 17 12 12zM12 12c3-5 8-3.500 8 .5S15 17 12 12zM12 3v4M12 17v4M10 5h4"/>'],
  ['magicMind', 'Mind and shape', ['strings', 'dread', 'frenzy', 'selves', 'unseen', 'crab'], '<path d="M2 12s3.600-6 10-6 10 6 10 6-3.600 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.800"/><path d="M12 2v2M12 20v2M5 4l1 1.700M19 4l-1 1.700"/>'],
];
const about = id => { const S = SPELLS[id]; return [id, S.name, S.about, PW]; };
export const TOOLS = [...BOOKS.map(([id, name, list, icon]) => ({ id, name, group: 'magic', icon, power: PW, kinds: list.map(about), hint: 'Point and click. More power, more of everything.' })),
  { id: 'wizard', name: 'Wizard', group: 'magic', icon: '<path d="M12 2 7 13h10zM4 14.500c2.500-1.500 13.500-1.500 16 0M8.500 16c0 3 1.500 6 3.500 6s3.500-3 3.500-6M11 7.500l2 1"/>', hint: 'Click where the wizard should stand.', kinds: [['calm', 'Wizard, calm', 'An old wizard who minds their own business'], ['annoyed', 'Wizard, annoyed', 'Sparks at the hands, small spells'], ['angry', 'Wizard, angry', 'Off the ground, in a storm of their own'], ['max', 'Wizard, raging', 'Flies and casts anything at any power'], ['provoke', 'Provoke', 'Click a wizard: every click makes them angrier'], ['soothe', 'Calm down', 'Click a wizard, or anywhere for all of them'], ['target', 'Set on', 'Click a wizard, then whoever or whatever they should hate']] }];

/** What is heard. Every school has its own voices, made from the sounds the game has: [name, gain, distance, pitch]. */
const VOICE = {
  fire: { wind: [['whoosh', .5, 12, .7]], cast: [['launch', .55, 30, 1.25], ['whoosh', .8, 26, .8]], loop: ['fire', 1] }, storm: { wind: [['hissShot', .4, 12, 1.5]], cast: [['snap', .8, 40, 1.2]], hit: [['thunderNear', .8, 120, 1.25], ['snap', .8, 40, .8]], ping: [['snap', .22, 10, 1.9]], omen: [['thunderFar', .9, 300, 1.1]], loop: ['hum', 1.6] },
  bright: { wind: [['glass', .18, 9, 1.9]], cast: [['whoosh', .5, 18, 1.7]], ping: [['glass', .4, 16, 1.7]], hit: [['glass', .5, 20, 1.3]] }, ice: { wind: [['hissShot', .4, 10, 1.1]], cast: [['whoosh', .6, 20, 1.4], ['glass', .25, 14, 1.5]], hit: [['glass', .8, 30, .75], ['snap', .6, 36, .7]], loop: ['freeze', 1] },
  water: { wind: [['whoosh', .5, 24, .5]], cast: [['blow', .8, 50, .8]], hit: [['crash', 1.2, 110, .75]], loop: ['rush', 1.6] }, stone: { wind: [['stone', .4, 14, .7]], cast: [['stone', .8, 30, .7]], hit: [['stone', 1.1, 60, .55], ['boom0', .5, 70, .8]], loop: ['quake', .5] },
  deep: { wind: [['groan', .5, 60, .6]], cast: [['boomFar', .8, 160, .7]], hit: [['boom2', .9, 160, .6]], omen: [['groan', .9, 160, .45], ['thunderFar', .5, 400, .7]], loop: ['whirlpool', 1.2], fall: ['meteor', 1.3] }, hum: { wind: [['whoosh', .3, 10, .45]], cast: [['whoosh', .9, 30, .6]], hit: [['thud', 1, 30, .6]], loop: ['hum', 1.8] },
  gate: { wind: [['whoosh', .4, 12, 2]], cast: [['snap', .4, 20, .55]], hit: [['whoosh', .9, 26, .5], ['glass', .25, 16, .6]], ping: [['whoosh', .7, 20, 1.5]], loop: ['hum', 1] }, ray: { wind: [['whoosh', .6, 20, 2.1]], cast: [['snap', .9, 40, .5]], hit: [['hissShot', .7, 20, .8]], loop: ['torch', 2], burn: ['torch', 2.4] },
  time: { wind: [['glass', .2, 20, .5]], cast: [['whoosh', .8, 40, 1.6]], hit: [['boomFar', .8, 80, .5], ['glass', .5, 40, .45]], loop: ['hum', 1.2] }, life: { wind: [['whoosh', .3, 10, 1.3]], cast: [['whoosh', .5, 18, 1.8]], hit: [['glass', .3, 20, 2.1], ['whoosh', .5, 24, 1.2]], ping: [['glass', .22, 12, 2.3]] },
  grave: { wind: [['groan', .4, 24, 1.3]], cast: [['whoosh', .5, 24, .45]], hit: [['knock', .8, 20, 1.2]], ping: [['wood1', .5, 16, .9]], omen: [['groan', .8, 60, .7]], loop: ['steam', 1.2] }, mind: { wind: [['whoosh', .3, 10, 1.6]], cast: [['whoosh', .4, 14, 2.2]], hit: [['glass', .35, 18, .8]] }, dread: { wind: [['groan', .5, 40, .8]], cast: [['whoosh', .6, 30, .4]], hit: [['blow', .7, 40, .5]], omen: [['groan', 1, 90, .5], ['boomFar', .5, 100, .5]], loop: ['steam', 1] },
  mirror: { wind: [['glass', .2, 12, 1.4]], cast: [['whoosh', .4, 14, 1.9]], hit: [['whoosh', .6, 20, 1.5]], ping: [['glass', .3, 14, 1.8]] }, wind: { wind: [['whoosh', .6, 24, .6]], cast: [['blow', .8, 60, .6]], loop: ['tornado', .8] }, glass: { hit: [['glass', .9, 34, .9]] },
};
function sound(G) { return (what, school, p, k) => { const A = G.audio, v = VOICE[school] || VOICE.bright; if (!A || !p) return; const l = v[what]; if (what === 'loop') { const q = v.loop; if (q) A.loop?.(q[0], p, q[1] * (typeof k === 'number' ? k : 1)); } else if (school === 'deep' && what === 'fall' || what === 'burn') { if (l) A.loop?.(l[0], p, l[1]); } else if (l) for (const [n, g, ref, rate] of l) A.play?.(n, p, { gain: g * (what === 'wind' ? .8 : 1), ref, rate: rate * (.95 + .1 * R()), wet: .4, pri: what === 'hit' ? 2 : 1.2, late: what !== 'wind' }); }; }

/** Moves somebody with the recorded gaits and lets them make the gestures of the spells, on the ground and in the air. */
class Mover {
  constructor(p, clips, m) { this.p = p; this.m = m; this.A = new Animator(clips); this.yaw = p.ryaw; this.own = 0; this.w = 0; this.tilt = [0, 0]; this.a4 = new Float64Array(4); this.inp = { vx: 0, vz: 0, yawRate: 0, mode: 'ground', vy: 0, wind: 0, crouch: false, landV: 0, stepped: 0, place: [0, 0, 0, 0], look: null, ground: (x, z) => this.sole(x, z) }; }
  sole(x, z) { const p = this.p; if (this.up) return 0; const c = Math.cos(p.ryaw), s = Math.sin(p.ryaw), X = p.rpos[0] + x * c - z * s, Z = p.rpos[2] + x * s + z * c, g = p.M.S.groundAt(X, p.rpos[1], Z, .5, .6, p); return g ? g.point[1] - p.rpos[1] : null; }
  perform(name, sec, o) { return this.A.perform(name, sec, o); }
  endAct() { this.A.endAct(); }
  update(q, dt, pose) {
    const p = this.p, i = this.inp, W = p.wizard, up = this.up = !!W?.flying; if (p.state !== 'stand') { p.own(pose); this.own = .3; return; } const C = Math.cos(p.ryaw), S = Math.sin(p.ryaw), V = p.rel, fx = V[0] * C + V[2] * S, fz = -V[0] * S + V[2] * C; i.vx = up ? 0 : fx; i.vz = up ? 0 : fz; if (dt > 0) { i.yawRate = up ? 0 : K.wrap(p.ryaw - this.yaw) / dt; this.yaw = p.ryaw; }
    const L = i.place, r = p.ref, a = p.G.world.alpha ?? 1; if (r) { for (let e = 0; e < 3; e++) L[e] = p.locPrev[e] + (p.loc[e] - p.locPrev[e]) * a; L[3] = p.locYaw; } else { L[0] = up ? 0 : p.rpos[0]; L[1] = up ? 0 : p.rpos[1]; L[2] = up ? 0 : p.rpos[2]; L[3] = up ? 0 : p.ryaw; } if (this.own > 0) { p.begin(.3); this.own = 0; }
    this.A.update(Math.max(1e-4, dt), i); pose.q.set(this.A.out.q); for (let e = 0; e < 3; e++) pose.p[e] = this.A.out.p[e]; const k = 1 - Math.exp(-dt * 3.5); this.w += ((up ? 1 : 0) - this.w) * k; if (this.w < .01) return;
    const t = this.m.t, w = this.w, raging = W?.stage === 3 ? 1 : .35, sp = clamp(fx / 13, -.6, 1), bend = (b, x, y, z) => { K.exp([x, y, z], 0, this.a4, 0); K.mul(pose.q, b * 4, this.a4, 0, pose.q, b * 4); }; this.tilt[0] += (clamp(fx / 13, -.4, .8) - this.tilt[0]) * k; this.tilt[1] += (clamp(fz / 13, -.6, .6) - this.tilt[1]) * k; // legs hang and trail, the body lies into the flight
    bend(I.thighL, w * (.10 + .30 * raging * Math.max(0, sp) + .05 * Math.sin(t * 1.3)), 0, 0); bend(I.thighR, w * (-.28 * raging - .06 * Math.sin(t * 1.3 + 1) + .2 * Math.max(0, sp)), 0, 0); bend(I.shinL, w * (.28 + .3 * raging), 0, 0); bend(I.shinR, w * (.35 + .75 * raging), 0, 0); bend(I.footL, w * .65, 0, 0); bend(I.footR, w * .7, 0, 0); if (!this.A.act) { const l = w * (.18 + .3 * raging); bend(I.upperarmL, 0, 0, l); bend(I.upperarmR, 0, 0, -l); }
    const x = this.tilt[1] * .5 * w, z = -this.tilt[0] * .75 * w, h = .95; K.axis(0, 0, 1, z, this.a4); K.mul(this.a4, 0, pose.q, 0, pose.q, 0); K.axis(1, 0, 0, x, this.a4); K.mul(this.a4, 0, pose.q, 0, pose.q, 0); pose.p[0] += (pose.p[1] - h) * Math.sin(-z); void x;
  }
  dispose() {}
}

export async function create(G) {
  const fx = new MagicFx(G), m = new Magic(G, fx, sound(G)); let clips = null; loadPack().then(c => { clips = c; }).catch(e => console.info('magic: plain gestures', e.message)); let grains = 10, drawing = false, sel = null, dream = null, hov = null;
  m.animate = p => { if (clips && !p.anim?.magic) { const a = new Mover(p, clips, m); a.magic = true; a.rises = false; p.anim = a; } };
  // ---- the player's hand
  const me = () => { const P = G.player; return P?.on && P.person && G.control === 'foot' ? P.person : null; };
  const aimFrom = c => { const p = me(), h = m.ray(c.o, c.d, 1500, p); return h || { point: add(c.o, c.d, 120), normal: c.d.map(x => -x), dist: 120, kind: 'air', ref: null }; };
  const caster = (c, h) => { const p = me(), cam = G.camera; if (p?.health) return p; const f = () => { if (p) { const e = cam.matrixWorld.elements; return [p.pos[0] + e[0] * .3 + c.d[0] * .5, p.pos[1] + 1.4, p.pos[2] + e[2] * .3 + c.d[2] * .5]; } const e = cam.matrixWorld.elements; return [e[12] - e[8] * 2.2 + e[0] * .75 - e[4] * .55, e[13] - e[9] * 2.2 + e[1] * .75 - e[5] * .55, e[14] - e[10] * 2.2 + e[2] * .75 - e[6] * .55]; }; if (p || h.dist < 75) return { from: f, faction: 'player' }; const q = add(add(h.point, c.d, -48), [0, 1, 0], 6); return { pos: q, from: () => q, faction: 'player' }; };
  let held = null, reach = 0; const press = c => { const h = aimFrom(c), id = c.kind, S = SPELLS[id]; if (!S) return; held?.release(); reach = h.dist; held = m.cast(id, caster(c, h), h, c.power ?? 5); if (held && !S.hold) held = null; if (S.hold) hold(c); };
  const hold = c => { if (!held) return; const q = held.cast; if (q.over) { held = null; return; } const id = q.id; if (id === 'hand') { const o = m.hand(q), t = add(c.o, c.d, reach), r = sub(t, o); q.dirAim = unit(r); q.reach = dist(t, o); if (!q.fired) held.aim(aimFrom(c)); return; } held.aim(aimFrom(c)); };
  const release = () => { held?.release(); held = null; }, wheel = (c, k) => { if (!held || held.cast.id !== 'hand') return false; reach = clamp(reach * k, 2.5, 600); return true; };
  const hover = c => { const S = SPELLS[c.kind]; if (!S) return; const h = aimFrom(c); if (h.kind !== 'air') hov = { p: h.point, n: h.normal, c: S.col, r: clamp(h.dist * .018, .22, 5) }; };
  const wizardAt = c => { const h = aimFrom(c), p = h.kind === 'person' ? m.who(h) : null; if (p?.wizard) return p; let b = null, bd = 3; for (const w of m.wizards) { const d = dist(m.heart(w.p), h.point); if (d < bd) { bd = d; b = w.p; } } return b; };
  function wizard(o = {}) {
    if (m.wizards.length > 11) { G.hud?.toast?.('That is enough wizards'); return null; } const w = new Wizard(m, 0), p = G.people?.spawn?.({ pos: o.pos, yaw: o.yaw ?? R() * 6.28, role: 'wizard', faction: 'wizard', brain: w, look: { kind: 'wizard', build: .35, ...o.look } }); if (!p) { G.hud?.toast?.('No room for another person'); return null; } p.faction = 'wizard:' + p.id; w.bind(p); w.mode = 'idle'; m.wizards.push(w); m.spawned.add(p); m.animate(p); const a = typeof o.anger === 'string' ? LEVEL[o.anger] ?? 0 : o.anger || 0; if (a) { w.provoke(a); w.anger = a; } if (o.target) w.at(o.target, Math.max(a, .3)); return p;
  }
  const tool = c => { const k = c.kind || 'calm', h = aimFrom(c); if (k in LEVEL) { if (h.kind === 'air') return; const p = wizard({ pos: [h.point[0], h.point[1] + .05, h.point[2]], yaw: Math.atan2(-c.d[2], -c.d[0]), anger: k }); if (p) sel = p; return; }
    const p = wizardAt(c); if (k === 'provoke') { if (!p) { G.hud?.toast?.('Point at a wizard'); return; } sel = p; const a = me(); p.wizard.provoke(.27, a); G.hud?.toast?.('The wizard is ' + STAGES[p.wizard.stage]); } else if (k === 'soothe') { for (const w of p ? [p.wizard] : m.wizards) w.calm(); G.hud?.toast?.(p ? 'The wizard calms down' : 'All wizards calm down'); }
    else if (k === 'target') { if (p && (!dream || dream.gone || dream === p)) { dream = p; G.hud?.toast?.('Now click whoever they should hate'); return; } const w = dream && !dream.gone ? dream : sel && !sel.gone ? sel : m.wizards.at(-1)?.p; if (!w) { G.hud?.toast?.('There is no wizard yet'); return; } const t = p && p !== w ? p : h.vessel || m.who(h) || (h.kind === 'monster' || h.kind === 'vehicle' ? h.ref : null); if (!t) { G.hud?.toast?.('Point at a person, a ship or another wizard'); return; } w.wizard.at(t, .62); if (t.wizard) t.wizard.at(w, .5); dream = null; G.hud?.toast?.('The wizard has found an enemy'); } };
  const book = { press, hold, release, wheel, hover }, tools = { wizard: { press: tool } }; for (const b of BOOKS) tools[b[0]] = book;
  return {
    group: fx.group, fxGroup: fx.fxGroup, tools, core: m, fx, SPELLS, ORDER, TOOLS,
    /** cast(spell, caster | [x, y, z], aim, power 1..10) -> { aim(a), release(), cancel() }. caster: a Person, a point, or { pos, from(), faction }. aim: a point, a hit of G.solids.raycast, a person or a thing. */
    cast(id, who, aim, power = 5, o) { return m.cast(id, Array.isArray(who) ? { pos: who, faction: 'player' } : who || { from: () => { const c = G.camera.position; return [c.x, c.y - .5, c.z]; }, faction: 'player' }, aim, power, o); },
    /** wizard({ pos, yaw, anger: 'calm' | 'annoyed' | 'angry' | 'max' | 0..1, target, look }) -> Person with .wizard { anger, stage, provoke(k, by), at(target), calm() } */
    wizard, get wizards() { return m.wizards; }, get list() { return m.live; }, get cpu() { return m.cpu; }, stop() { for (const c of [...m.casts]) m.stop(c); },
    step(dt) { for (const p of m.spawned) if (p.data?.made === 'warden' && !p.anim?.magic) m.animate(p); for (const w of m.wizards) if (!w.p.anim?.magic && !w.p.isPlayer && !w.p.anim?.frozen) m.animate(w.p); m.step(dt); if (held && held.cast.over) held = null; },
    update(dt, camera) { if (!drawing && !m.busy() && !hov && !grains) return; fx.begin(dt <= 0); let last = false; if (grains) { const c = camera.position, e = camera.matrixWorld.elements; fx.fig.grains([c.x - e[8] * 9, c.y - e[9] * 9, c.z - e[10] * 9]); last = !--grains; } if (hov) { fx.glyph(10, add(hov.p, hov.n, .06), hov.r, hov.c, .55, { n: hov.n, seed: 1 }); hov = null; } if (dt > 0 || m.busy()) m.draw(dt); fx.end(dt, camera); drawing = last /* one more round, or the specks of the warm-up stay in the picture and the shadows for good */ || m.busy() || fx.st.max > 0 || fx.mo.max > 0 || fx.gl.geo.instanceCount > 0 || fx.comp.visible; },
    /** What a full stop looks like: everything gone, everybody as they were. */
    clear() { held = null; sel = dream = hov = null; m.clear(); drawing = false; },
  };
}
