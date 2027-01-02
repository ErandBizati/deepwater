// The mixer. All sounds are computed by the game itself (audio/synth.js, in a worker during loading); there are no recordings.
// One-shots come from handle(event); continuous sources call loop(kind, pos, level 0..1) every frame while they sound and fade by themselves when
// the calls stop. scan(G) reads what the systems do not report. The context is created on the first user gesture (browser rule).
// Principles: ambience is broad noise and never a tone, machines are heard near them and silent when off, steel groans are rare, and a ship breaking up is
// one tumbling roar (loop 'wreck') with a few clear events on top instead of hundreds of cracks.
// Pass {context} (e.g. an OfflineAudioContext) to render without a gesture, as test/ui-audio.html does; await AudioEngine.load() first.
import { load, pick, space } from './audio/bank.js';
import { Motors } from './audio/motors.js';
import { Scape } from './audio/scape.js';
const R = Math.random, rr = (a, b) => a + (b - a) * Math.random(), clamp = (v, a, b) => v < a ? a : v > b ? b : v, C_AIR = 343, C_WATER = 1480, num = (v, d) => Number.isFinite(v) ? v : d;
const xyz = p => p ? [p.x ?? p[0], p.y ?? p[1], p.z ?? p[2]] : null;

const MATTER = { steel: 'steel', metal: 'steel', wood: 'wood', stone: 'stone', concrete: 'stone', rock: 'stone', ice: 'stone', rubber: 'rubber', plastic: 'rubber', glass: 'glass', ceramic: 'glass', soft: 'soft', flesh: 'soft' };
// Continuous sources: [sound, reference distance m, gain, speed]
const LOOPS = {
  fire: ['fire', 24, .75, 1], lava: ['lava', 30, .8, 1], acid: ['fizz', 10, .28, .8], torch: ['burner', 12, .4, 1], freeze: ['fizz', 10, .3, 1.15], hose: ['hose', 14, .55, 1], pour: ['pour', 14, .55, 1], tornado: ['tornado', 240, 1.5, 1], tsunami: ['tsunami', 300, 1.5, 1], whirlpool: ['rush', 100, 1, .75],
  quake: ['quake', 900, 1.1, 1], hail: ['hail', 60, .7, 1], steam: ['fizz', 18, .25, .7], meteor: ['rocket', 240, .9, .8], bubbles: ['bubbles', 36, .7, 1], hum: ['burner', 14, .22, .7], rocket: ['rocket', 60, .9, 1], wreck: ['wreck', 130, 1.1, 1], rush: ['rush', 55, .75, 1],
  gustL: ['rush2', 40, .6, 1], sparkL: ['airSpark', 22, .32, 1], glowL: ['airGlow', 16, .24, 1], darkL: ['airDark', 26, .4, 1], rubbleL: ['rubble', 70, .8, 1], sirenP: ['sirenNear', 60, .5, 1], sirenF: ['sirenFire', 65, .5, 1], sirenA: ['sirenAid', 60, .5, 1],
};
// Small arms: [near sound, gain, speed, far sound, reference m]
const ARMS = { pistol: ['gPistol', .62, 1, 'gFar', 40], smg: ['gPistol', .56, 1.12, 'gFar', 42], carbine: ['gRifle', .72, 1.08, 'gFar', 60], rifle: ['gRifle', .8, .94, 'gFar', 62], shotgun: ['gShot', .9, 1, 'gFarBig', 60], sniper: ['gHeavy', 1, 1, 'gFarBig', 90], lmg: ['gRifle', .78, .9, 'gFar', 66], minigun: ['gRifle', .66, 1.16, 'gFar', 70], rpg: ['rocketGo', .95, 1, 'gFarBig', 75], launcher: ['tube', .8, 1, 'gFar', 40], harpoon: ['tube', .6, 1.3, null, 22], flare: ['tube', .6, 1.15, 'gFar', 34], flintlock: ['gOld', .8, 1, 'gFarBig', 52] };
const HITS = { steel: 'pSteel', metal: 'pSteel', wood: 'pWood', stone: 'pStone', concrete: 'pStone', brick: 'pStone', rock: 'pStone', asphalt: 'pStone', sand: 'pSoft', soil: 'pSoft', grass: 'pSoft', flesh: 'pFlesh', water: 'pWater', glass: 'glass' };
const HALLS = [['street', 'roomStreet'], ['in', 'roomIn'], ['deck', 'roomDeck']];
const POUR = { water: 'hose', lava: 'lava', acid: 'acid', nitrogen: 'freeze', thermite: 'torch', antimatter: 'hum', goo: 'bubbles', foam: 'steam' };
// How many of a kind may start: [how many at once, new ones per second, shortest gap s]. What does not fit is dropped or joins the wreck roar.
const LIMIT = { metal: [3, .55, .16], tear: [1, .22, 1.2], break: [1, .25, 2], glass: [2, .4, .25], splash: [4, 1.3, .12], crash: [2, .35, .9], blow: [1, .3, 1.5], boom: [6, 2.6, .05], gun: [4, 2, .06], thud: [2, .7, .18], knock: [3, 1.6, .1], fire: [1, .5, .8], bolt: [3, 1, .1], misc: [2, .7, .3], shot: [14, 13, .028], dull: [6, 5, .05], pass: [4, 5, .07], step: [4, 4.5, .09], sword: [4, 3, .12], fall: [2, .4, .9], brick: [4, 1.6, .1], old: [6, 3.2, .07] };
// Engine by vessel: [idle sound, running sound, gain idle, gain running, speed factor, reference m]
const ENGINE = { outboard: ['outboardIdle', 'outboard', .16, .85, 1, 9], small: ['dieselIdle', 'diesel', .13, .6, 1.25, 13], big: ['dieselIdle', 'diesel', 0, .38, .82, 34], turbine: [null, 'turbine', 0, .3, 1, 36] };
const KIND = { speedboat: 'outboard', trawler: 'small', tug: 'small', freighter: 'big', tanker: 'big', cruise: 'big', liner: 'turbine', carrier: 'turbine', destroyer: 'turbine', battleship: 'turbine', submarine: 'turbine', sailship: 'none', barge: 'none', rig: 'none', iceberg: 'none' };

export class AudioEngine {
  static load() { return load(); }
  constructor({ context = null, volume = 0.8 } = {}) {
    this.ctx = null; this.volume = volume; this.muted = false; this.maxVoices = 30; this.scape = new Scape(this); this.busyBy = new Map(); this.occT = 0; this.occ = new Map(); this.live = new Set(); this.loops = new Map(); this.beds = new Map(); this.engines = new Map(); this.nukes = []; this.due = []; this.kinds = new Map(); this.held = new Map(); this.spin = new Map(); this.nodes = new Map(); this.floods = new Map(); this.gust = 0; this.buckets = {}; this.fails = 0;
    this.lp = [0, 0, 0]; this.lr = [1, 0, 0]; this.under = 0; this.wind = 5; this.storm = 0; this.ts = 1; this.rate = 1; this.paused = false; this.duck = 0; this.duckT = 1; this.hush = 0; this.wreck = 0; this.wreckP = [0, 0, 0]; this.autoThunder = true; this._t = 0; this._slow = -1; this._gull = rr(8, 25); this._thunder = 8; this._groan = 6; this._flash = -9; this._frames = 0;
    this.ready_ = load(); this.offline = !!context; if (context) this._build(context); else {
      this.ready_.then(() => HALLS.forEach(([k, n], i) => setTimeout(() => { try { this.hall(k, n, true); } catch (e) { this._oops('rooms', e); } }, 150 + 250 * i)));
      try { this._make(); } catch (e) { this._oops('build', e); } // built now, while loading; it only starts with the first gesture
      this._go = () => { try { this._make(); if (!this.ctx) return; this.ctx.resume?.(); if (this.ctx.state === 'running') this._unhook(); } catch (e) { this._oops('start', e); } };
      this._ev = ['pointerdown', 'keydown', 'touchend']; for (const e of this._ev) window.addEventListener(e, this._go, { passive: true });
    }
  }
  _make() { if (this.ctx || this.gone) return; const AC = window.AudioContext || window.webkitAudioContext; if (AC) this._build(new AC({ latencyHint: 'interactive' })); }
  /** Sounds may be started: the context runs (or renders offline). */
  get on() { return !!this.ctx && (this.offline || this.ctx.state === 'running'); }
  _unhook() { if (this._ev) { for (const e of this._ev) window.removeEventListener(e, this._go); this._ev = null; } }
  get ready() { return !!this.ctx && this.ctx.state === 'running'; }
  get voices() { return this.live.size; }
  _oops(where, e) { if (this.fails++ < 8) console.error('sound ' + where, e); } // sound must never stop the game

  // ---- graph -------------------------------------------------------------------------------------------------------------------
  _build(c) {
    this.ctx = c; const G = v => { const g = c.createGain(); g.gain.value = v; return g; }, C = (th, knee, ratio, at, rel) => { const d = c.createDynamicsCompressor(); d.threshold.value = th; d.knee.value = knee; d.ratio.value = ratio; d.attack.value = at; d.release.value = rel; return d; }; this.G = G;
    this.master = G(this._level()); const glue = C(-14, 14, 2, .015, .3), g1 = G(1.05), lim = C(-4, 2, 18, .002, .16), g2 = G(1); // the gains take the automatic make-up of the compressors back out
    const soft = c.createWaveShaper(), sc = new Float32Array(2049); for (let i = 0; i < 2049; i++) { const x = (i / 1024 - 1) * 2, a = Math.abs(x); sc[i] = Math.sign(x) * (a < .7 ? a : .7 + .25 * Math.tanh((a - .7) / .25)); } soft.curve = sc; const half = G(.5);
    glue.connect(g1); g1.connect(lim); lim.connect(g2); g2.connect(half); half.connect(soft); soft.connect(this.master); this.master.connect(c.destination); // volume comes last, so quiet settings keep the same mix
    this.water = c.createBiquadFilter(); this.water.type = 'lowpass'; this.water.frequency.value = 20000; this.water.Q.value = .5; const pre = G(1.5); pre.connect(glue); this.water.connect(pre);
    this.world = G(1); this.world.connect(this.water); this.fx = G(1); this.fx.connect(this.world); this.bed = G(1); this.bed.connect(this.world); this.mach = G(1); this.mach.connect(this.world); this.dry = G(1); this.dry.connect(pre); // dry: heard as it is under water
    if (space.ch) this._room(); else space.wait.push(() => { if (this.ctx === c && !this.echo) try { this._room(); } catch (e) { this._oops('echo', e); } });
  }
  /** The echo of open water. A reset gets a fresh one, because a ringing one cannot be stopped. */
  // Two echoes take turns: loading the room into one takes the browser some 20 ms. After a reset the old one rings out unheard and is clean again.
  _room() { if (!space.ch) return; const c = this.ctx, w = this.spare, had = w && c.currentTime > w.t, v = had ? w.v : c.createConvolver(), i = this.G(1), o = this.G(.9); if (had) { v.disconnect(); this.spare = null; } if (!this.ir) { const k = space.sr / c.sampleRate, n = space.ch[0].length / k | 0; this.ir = c.createBuffer(2, n, c.sampleRate); space.ch.forEach((x, q) => { const d = this.ir.getChannelData(q); for (let i = 0; i < n; i++) { const p = i * k, j = p | 0; d[i] = (x[j] + ((x[j + 1] || 0) - x[j]) * (p - j)) * Math.sqrt(k); } }); if (!this.offline) setTimeout(() => { try { this._spare(); } catch (e) { this._oops('echo', e); } }, 1500); } if (!had) { v.normalize = false; v.buffer = this.ir; } i.connect(v); v.connect(o); o.connect(this.world); this.echo = { v, i, o }; }
  _spare() { if (this.spare || !this.ir) return; const v = this.ctx.createConvolver(); v.normalize = false; v.buffer = this.ir; this.spare = { v, o: this.G(0), t: 0 }; }
  /** Shares of the echo by place: { sea, street, in, deck } 0..1. A room is only built while it is heard. */
  rooms(w) {
    const c = this.ctx, x = this.echo; if (!c || !x) return; this._to(x.o.gain, .9 * w.sea, .2); const quiet = c.currentTime < (this.hallOff || 0); for (const [k, name] of HALLS) { const h = this.hall(k, name, w[k] > .04); if (!h) continue; if (h.from !== x.i) { if (quiet) continue; try { h.from?.disconnect(h.v); } catch { /* the echo was renewed */ } x.i.connect(h.v); h.from = x.i; } this._to(h.o.gain, quiet ? 0 : w[k] * (k === 'street' ? .7 : .8), .2); }
  }
  /** One room. Building it takes the browser some 20 ms, so all are built once, one at a time, while the game loads, and kept. */
  hall(k, name, now) {
    const M = this.halls ||= new Map(), had = M.get(k), c = this.ctx; if (had || !now || !c) return had; const b = pick(name); if (!b) return null; const v = c.createConvolver(), o = this.G(0); v.normalize = false; if (b.sampleRate === c.sampleRate) v.buffer = b; else { const r = b.sampleRate / c.sampleRate, n = b.length / r | 0, y = c.createBuffer(2, n, c.sampleRate); for (let q = 0; q < 2; q++) { const s = b.getChannelData(q), d = y.getChannelData(q); for (let i = 0; i < n; i++) { const p = i * r, j = p | 0; d[i] = (s[j] + ((s[j + 1] || 0) - s[j]) * (p - j)) * Math.sqrt(r); } } v.buffer = y; } v.connect(o); o.connect(this.world); const h = { v, o, from: null }; M.set(k, h); return h;
  }
  /** Is there something solid between the ear and p? At most three rays a frame, answers are kept for half a second. */
  blocked(p, d = this._dist(p)) {
    const S = this.game?.solids; if (!S?.raycast || d < 5 || d > 420 || this.under > .5) return false; const k = (p[0] >> 2) + ',' + (p[1] >> 2) + ',' + (p[2] >> 2), o = this.occ.get(k); if (o && this._t - o.t < .5) return o.v; if (this.occT >= 3) return o ? o.v : false; this.occT++; const L = this.lp, u = 1 / d, h = S.raycast(L, [(p[0] - L[0]) * u, (p[1] - L[1]) * u, (p[2] - L[2]) * u], d - Math.min(4, d * .2)), v = !!h && h.dist > .6 && h.kind !== 'person' && h.kind !== 'vehicle' && h.kind !== 'monster'; if (this.occ.size > 120) this.occ.clear(); this.occ.set(k, { t: this._t, v }); return v;
  }
  _to(p, v, k = .12) { p.setTargetAtTime(v, this.ctx.currentTime, k); }

  // ---- one-shots ----------------------------------------------------------------------------------------------------------------
  _dist(p) { return Math.hypot(p[0] - this.lp[0], p[1] - this.lp[1], p[2] - this.lp[2]); }
  _pan(p, d) { return d > 1 ? clamp(((p[0] - this.lp[0]) * this.lr[0] + (p[1] - this.lp[1]) * this.lr[1] + (p[2] - this.lp[2]) * this.lr[2]) / d, -1, 1) * .8 * Math.min(1, d / 12) : 0; }
  /** Token bucket per kind of sound: true when this one may start. big ones may borrow. */
  _may(k, s = 1) { const L = LIMIT[k], t = this._t, b = this.buckets[k] || (this.buckets[k] = { n: L[0], t, last: -9, s: 0 }); b.n = Math.min(L[0], b.n + (t - b.t) * L[1]); b.t = t; const loud = s > b.s * 1.7 && s > .8 && b.n > -1; if (t - b.last < L[2] && !(loud && t - b.last > .04)) return false; if (b.n < 1 && !loud) return false; b.n -= 1; b.last = t; b.s = Math.max(s, b.s * .8); return true; }
  /** Plays a sound of the bank at a place. ref: distance at which it has lost half; wet: share of echo; pri: who gives way when there are too many; late: wait for the sound to travel. */
  play(name, p, { gain = 1, ref = 40, wet = .25, pri = 1, rate = 1, late = true, bus = null } = {}) {
    if (!this.on) return null; p ||= this.lp; const d = this._dist(p); if (gain * ref / (ref + d) < .006) return null; const wait = late ? Math.min(d / (this.under > .5 ? C_WATER : C_AIR), 12) : 0;
    if (wait > .035) { if (this.due.length < 160) this.due.push({ t: wait, name, p: [p[0], p[1], p[2]], o: { gain, ref, wet, pri, rate, late: false, bus } }); return null; } return this._start(name, p, d, gain, ref, wet, pri, rate, bus);
  }
  _start(name, p, d, gain, ref, wet, pri, rate, bus) {
    const c = this.ctx, b = pick(name); if (!b || this.paused) return null; const wall = d > 5 && gain * ref / (ref + d) > .02 && this.blocked(p, d), g = gain * ref / (ref + d) * (wall ? .6 : 1), worth = g * pri;
    if (this.live.size >= this.maxVoices) { let low = null; for (const v of this.live) if (!v.gone && (!low || v.worth < low.worth)) low = v; if (!low || low.worth >= worth) return null; this._drop(low, .02); }
    const s = c.createBufferSource(), out = this.G(g), lp = c.createBiquadFilter(), pan = c.createStereoPanner(), v = { s, out, worth, rate: rate * rr(.94, 1.06), gone: false }; s.buffer = b; s.playbackRate.value = v.rate * this.rate; lp.type = 'lowpass'; lp.Q.value = .4; lp.frequency.value = clamp((20000 * Math.exp(-d / 480) + 320 + 60000 / (d + 60)) * (wall ? .11 : 1), 320, 20000); pan.pan.value = this._pan(p, d); // air swallows the highs with distance
    s.connect(lp); lp.connect(out); out.connect(pan); pan.connect(bus || this.fx); let e = null; if (wet > 0 && this.echo) { e = this.G(wet * Math.min(1.6, .5 + d / 260)); pan.connect(e); e.connect(this.echo.i); }
    s.onended = () => { this.live.delete(v); s.disconnect(); lp.disconnect(); out.disconnect(); pan.disconnect(); e?.disconnect(); }; s.start(); this.live.add(v); return v;
  }
  _drop(v, k = .03) { if (v.gone) return; v.gone = true; v.worth = 0; const t = this.ctx.currentTime; v.out.gain.cancelScheduledValues(t); v.out.gain.setTargetAtTime(0, t, k); try { v.s.stop(t + k * 8); } catch {} this.live.delete(v); }
  /** A blast close by presses everything else down for a moment. */
  _press(a, sec) { if (a <= this.duck) return; this.duck = Math.min(a, .92); this.duckT = sec; if (this.ctx) { this._to(this.bed.gain, 1 - this.duck, .03); this._to(this.mach.gain, 1 - this.duck, .03); } }
  _rumble(p, e) { if (!p) return; this.wreckP = [p[0], p[1], p[2]]; this.wreck = Math.min(3, this.wreck + e); }

  handle(e) { if (this.on && e) try { this._handle(e); } catch (x) { this._oops(e.type, x); } }
  _handle(e) {
    const p = xyz(e.pos), s = num(e.strength, 1);
    switch (e.type) {
      case 'explosion': this.explosion(p, clamp(Number.isFinite(e.radius) ? e.radius / 8 : s, .2, 6)); break;
      case 'impact': { if (e.blade) { if (this._may('sword', s)) this.play(e.what === 'wood' ? 'pWood' : R() < .4 ? 'swordSlide' : 'sword', p, { gain: .36, ref: 16, wet: .3 }); break; } if (s <= .5 && HITS[e.what] && !e.prop && !e.energy) { this.bulletHit(p, e.what, s); break; } const w = MATTER[e.what || e.mat] || (this._inCity(p) ? 'stone' : 'steel'); w === 'steel' ? this.clang(p, clamp(s, .02, 3)) : this.knock(p, clamp(s, .02, 3), w); break; }
      case 'break': if (this._inCity(p)) { this.collapse(p, s); break; } this.breakUp(p, clamp(s, .3, 3)); break;
      case 'breach': this._rumble(p, .1); if (this._may('blow', s)) this.play('blow', p, { gain: .5 * Math.min(s, 1.5), ref: 24 }); break;
      case 'splash': this.splash(p, clamp(s, .03, 5), !!e.slam); break;
      case 'groan': case 'bend': if (this._inCity(p)) { if (s > .5 && this._may('brick', s)) this.play('timber', p, { gain: .4 * clamp(s, .4, 1.4), ref: 28, wet: .35, rate: rr(.7, .95) }); break; } if (s >= .75) this.groan(p, clamp(s, .1, 3)); if (s > .7) this._rumble(p, .11 * Math.min(s, 2)); break; // sent again and again while a hull folds: that is the roar's job
      case 'airburst': if (this._may('blow', s)) this.play('blow', p, { gain: .55 * clamp(s, .3, 1.8), ref: 20 + 12 * Math.min(s, 3), rate: 1.1 - .12 * Math.min(s, 3) }); break;
      case 'lightning': this.bolt(p, clamp(s, .2, 2)); break;
      case 'nuke': this.nuke(p, clamp(num(e.yieldKt, s), .01, 1e6), e.burst); break;
      case 'glass': this.glass(p, clamp(s, .1, 3)); break;
      case 'dent': this.clang(p, clamp(s * .8, .1, 2)); break;
      case 'tear': this.tear(p, clamp(s, .2, 3)); break;
      case 'ignite': if (this._may('fire', s)) this.play('whoosh', p, { gain: .6 * clamp(s, .4, 1.6), ref: 22 + 14 * Math.min(s, 3), rate: 1.15 - .12 * Math.min(s, 3) }); break;
      case 'melt': if (this._may('misc')) this.play('hissShot', p, { gain: .25, ref: 12 }); break;
      case 'spill': this._hold('pour', p, clamp(Math.sqrt(Math.max(s, 0)) * .5, .1, .8), .45); break; // sent four times a second
      case 'body': this.thud(p, clamp(s, .1, 2)); break;
      case 'mooring': if (this._may('misc')) this.play('snap', p, { gain: .9, ref: 60, wet: .5, pri: 2 }); break;
      case 'gunshot': if (!/^x-/.test(e.weapon || '')) this.gunshot(p, e); break;
      case 'ricochet': if (this._may('dull', s)) this.play(R() < .4 ? 'rico' : HITS[e.what] || 'pSteel', p, { gain: .3, ref: 14, wet: .3, pri: .8 }); break;
      case 'reload': this.play('reload', p, { gain: .22, ref: 6, wet: .1, late: false }); break; case 'dry': this.play('dry1', p, { gain: .2, ref: 5, wet: .05, late: false }); break; case 'throw': this.play('swing', p, { gain: .16, ref: 6, wet: .05 }); break; case 'rummage': if (this._may('misc')) this.play('draw', p, { gain: .25, ref: 7 }); break;
      case 'sword': case 'clash': if (this._may('sword', s)) this.play(R() < .4 ? 'swordSlide' : 'sword', p, { gain: .36, ref: 16, wet: .3 }); break; case 'swing': if (this._may('sword', .5)) this.play('swing', p, { gain: .14, ref: 6, wet: .05 }); break; case 'punch': case 'blow': if (this._may('dull', s)) this.play('punch', p, { gain: .32, ref: 8, wet: .08 }); break;
      case 'land': this.play('st_wood', p, { gain: .4, ref: 9, wet: .1, rate: .8 }); break; case 'snap': this.play('whip', p, { gain: .5, ref: 18, wet: .2 }); break; case 'plunder': if (this._may('misc')) this.play('draw', p, { gain: .4, ref: 16, rate: .7 }); break; case 'crash': if (this._may('fall', s)) this.play('crumple', p, { gain: .8 * clamp(s, .4, 1.4), ref: 45, wet: .4, rate: .75, pri: 2 }); break;
      case 'boarding': this.play(/grap|start|line/.test(e.what || 'start') ? 'grapple' : 'creak', p, { gain: .5, ref: 32, wet: .35, pri: 1.6 }); break; case 'surrender': case 'abandon': if (this._may('misc')) this.play('sail', p, { gain: .5, ref: 40, wet: .4 }); break; case 'splashdown': if (this._may('splash', s)) this.play('splash1', p, { gain: .6, ref: 24 }); break;
      case 'ciws': if (this._may('gun', 1)) this.play('ciws', p, { gain: .7, ref: 110, wet: .45, pri: 2 }); break; case 'collapse': this.collapse(p, s); break; case 'monster': this.scape.monster(e); break;
      case 'gun': if (e.caliber !== undefined) { this.cannon(p, s, e); break; } if (this._may('gun', s)) { this.play('gun', p, { gain: .95 * clamp(s, .3, 1.6), ref: 170, wet: .5, pri: 2.5 }); this._press(.55 * 120 / (120 + this._dist(p || this.lp)), .7); } break;
      case 'launch': if (this._may('misc')) this.play(e.weapon === 'missile' ? 'missileUp' : e.weapon === 'pod' ? 'rocketGo' : 'launch', p, { gain: .8, ref: 110, wet: .4, pri: 2, late: true }); break;
      case 'quake': this._hold('quake', p, .5 * clamp(s, .2, 2), 3); break;
      case 'meteor': this.explosion(p, clamp(s, .3, 6)); break;
      // 'scream' has no sound on purpose: a computed voice is worse than none
    }
  }
  /** On dry land the thing that breaks is a building, not a hull. */
  _inCity(p) { const T = this.game?.terrain; if (!p || !T?.heightAt) return false; if (T.heightAt(p[0], p[2]) < .4) return false; for (const e of this.game.vessels || []) { const b = e.main?.(); if (b && Math.hypot(b.pos[0] - p[0], b.pos[2] - p[2]) < e.len * .55) return false; } return true; }
  collapse(p, s = 1) { if (s < .55) { if (this._may('brick', s)) this.play(R() < .7 ? 'crackStone' : 'timber', p, { gain: .55 * (.5 + s), ref: 26, wet: .4, rate: rr(.9, 1.15) }); return; } if (!this._may('fall', s)) return; const big = s > 1.4; this.play(big ? 'fall2' : 'fall1', p, { gain: big ? 1.3 : .95 * (.6 + .4 * s), ref: big ? 150 : 70, wet: .5, pri: 3, rate: rr(.92, 1.06) }); this._hold('rubbleL', p, clamp(.3 + .35 * s, .3, 1), big ? 5 : 2.2); if (big) this.due.push({ t: this._dist(p || this.lp) / C_AIR, press: .35 * 150 / (150 + this._dist(p || this.lp)), sec: 1.4 }); }
  /** Near: the full report. Far: the dull far one. Automatic fire of one gun thins out instead of stacking up. A round that passes snaps first. */
  gunshot(p, e) {
    if (!p) return; const a = ARMS[e.weapon] || (e.cls === 'blade' ? null : e.cls === 'throw' ? null : ARMS.rifle); if (!a) { if (this._may('sword', .5)) this.play('swing', p, { gain: .16, ref: 6, wet: .05 }); return; } const [n, g, r, f, ref] = a, d = this._dist(p), far = f ? clamp((d - 90) / 260, 0, 1) : 0, mine = d < 6; if (!mine && !this._may('shot', 1)) return; const dense = this.busyBy, t = this._t, l = dense.get(n) || { t: 0, k: 0 }; l.k = Math.max(0, l.k - (t - l.t) * 5) + 1; l.t = t; dense.set(n, l); const thin = 1 / Math.sqrt(1 + Math.max(0, l.k - 2) * .28);
    if (far < 1) this.play(n, p, { gain: g * thin * Math.sqrt(1 - far) * (mine ? .82 : 1), ref, wet: .5, pri: mine ? 3 : 1.7, rate: r * rr(.97, 1.03) }); if (far > 0) this.play(f, p, { gain: g * .9 * thin * Math.sqrt(far), ref: ref * 3.2, wet: .55, pri: 1.2, rate: r * rr(.94, 1.06) }); if (mine && R() < .6 && /gRifle|gPistol/.test(n)) this.due.push({ t: rr(.28, .45), name: 'case1', p: [p[0] + rr(-1, 1), p[1] - 1.3, p[2] + rr(-1, 1)], o: { gain: .05, ref: 4, wet: .05, late: false } });
    if (mine && g > .7) this._press(.16, .25); const y = e.by?.yaw, D = e.dir || (Number.isFinite(y) ? [Math.cos(y) * .999, (this.lp[1] - p[1]) / Math.max(d, 1), Math.sin(y) * .999] : null); if (!mine && D && e.weapon !== 'launcher') { const L = this.lp, u = (L[0] - p[0]) * D[0] + (L[1] - p[1]) * D[1] + (L[2] - p[2]) * D[2]; if (u > 8) { const x = p[0] + D[0] * u, y = p[1] + D[1] * u, z = p[2] + D[2] * u, m = Math.hypot(x - L[0], y - L[1], z - L[2]); if (m < 9 && this._may('pass', 1)) this.due.push({ t: u / 700, name: /gPistol|gOld|gShot/.test(n) ? 'whip' : 'crackle1', p: [x, y, z], o: { gain: .4 * (1 - m / 12), ref: 6, wet: .15, late: false, pri: 1.6 } }); } }
  }
  bulletHit(p, what, s) { if (!this._may('dull', s)) return; this.play(HITS[what] || 'pStone', p, { gain: .24 + .3 * Math.min(s, 1), ref: 11, wet: .2, pri: .8, rate: rr(.92, 1.1) }); }
  /** Ship's guns by calibre in mm; old = black powder. */
  cannon(p, s, e) { const old = e.old, big = e.caliber > 200, small = e.caliber < 60 && !old; if (!this._may(old ? 'old' : 'gun', s)) return; const d = this._dist(p || this.lp), far = clamp((d - 350) / 700, 0, 1), n = old ? 'cannonOld' : big ? 'cannonBig' : small ? 'gHeavy' : 'cannonNew', ref = big ? 280 : small ? 90 : old ? 130 : 170, g = (old ? .85 : big ? 1.4 : small ? .8 : .95) * clamp(s, .5, 1.4); if (far < 1) this.play(n, p, { gain: g * Math.sqrt(1 - far), ref, wet: .5, pri: 2.5, rate: rr(.94, 1.05) }); if (far > 0) this.play('cannonFar', p, { gain: g * Math.sqrt(far), ref: ref * 2, wet: .55, pri: 1.8, rate: big ? .8 : rr(.95, 1.12) }); if (!small) this._press((big ? .6 : .42) * 120 / (120 + d), .6); }
  explosion(p, k) {
    p ||= this.lp; if (!this._may('boom', k)) return; const d = this._dist(p), wet = p[1] < -1, i = k < .7 ? 0 : k < 1.6 ? 1 : k < 3.2 ? 2 : 3, ref = 95 * Math.pow(k, .6), gain = [.62, .82, 1.35, 2.6][i], far = clamp((d - 250) / 650, 0, 1), rate = 1.08 - .06 * (k - [.45, 1.1, 2.3, 4.2][i]) / (i + 1);
    if (wet) this.play('boomSea', p, { gain: gain * .95, ref, wet: .3, pri: 3, rate }); else { if (far < 1) this.play('boom' + i, p, { gain: gain * Math.sqrt(1 - far), ref, wet: .45, pri: 3, rate }); if (far > 0) this.play('boomFar', p, { gain: gain * 1.2 * Math.sqrt(far), ref: ref * 1.4, wet: .6, pri: 2.5, rate: rate * (1.12 - i * .1) }); }
    if (d < 900 * Math.sqrt(k)) this.due.push({ t: d / C_AIR, press: clamp(1.15 * ref / (ref + d), 0, .85), sec: .6 + .35 * i });
  }
  /** Silence with the flash; the blast is heard when its front arrives (see _fronts). */
  nuke(p, kt, burst) { if (!p) return; if (this.nukes.length > 5) this.nukes.shift(); this.nukes.push({ p, kt, burst, t: 0, front: null }); this.hush = 1; }
  _fronts(dt, fronts) { // the front that belongs to each blast; without one, plain speed of sound
    for (let i = this.nukes.length - 1; i >= 0; i--) { const n = this.nukes[i], p = n.p; n.t += dt; if (!n.front && fronts) for (const f of fronts) if ((!f.water || this.under > .5) && Math.abs(f.x - p[0]) + Math.abs(f.z - p[2]) < 60 && f.r < 3000) { n.front = f; break; }
      const f = n.front, d = this._dist(p); if (f ? f.r >= d || n.t > d / 200 + 2 : n.t >= d / C_AIR) { this.nukes.splice(i, 1); this.nukeBoom(p, n.kt, n.burst); } }
  }
  nukeBoom(p, kt, burst) { const d = this._dist(p), Q = Math.cbrt(kt), ref = 2300 * Q + 700, near = clamp(1.6 - d / (1500 * Q + 900), 0, 1), rate = clamp(1.12 * Math.pow(kt / 15, -.045), .8, 1.3), o = { late: false, pri: 9, ref, wet: .35, bus: this.world };
    if (near > 0) this.play('nukeNear', p, { ...o, gain: 3.4 * Math.sqrt(near), rate }); if (near < 1) this.play('nukeFar', p, { ...o, gain: 3 * Math.sqrt(1 - near), rate }); if (burst === 'underwater') this.play('crash', p, { ...o, gain: 1.6, rate: .6 }); const a = ref / (ref + d); this.duck = 0; this._press(.6 + .32 * a, 2.5 + 4 * a); this.hush = 0; this.shock = 1; }
  bolt(p, s) { if (this._t - this._flash < .3 && !p) return; this._flash = this._t; p ||= [this.lp[0] + rr(-1, 1) * 2500, 500, this.lp[2] + rr(-1, 1) * 2500]; if (!this._may('bolt', s)) return; const d = this._dist(p); if (d < 1500) this.play('thunderNear', p, { gain: 1.9 * clamp(s, .5, 1.4), ref: 480, wet: .5, pri: 3 }); else this.thunder(p, s); if (d < 500) this.due.push({ t: d / C_AIR, press: .6, sec: 1 }); }
  thunder(p, s = 1) { this.play('thunderFar', p, { gain: .95 * clamp(s, .4, 1.4), ref: 2200, wet: .4, pri: 2, rate: rr(.88, 1.12) }); }
  clang(p, s) { // steel on steel
    if (s < .07) return; if (!this._may('metal', s)) { this._rumble(p, .07 * s); return; } const i = s < .3 ? 0 : s < 1.05 ? 1 : 2; this.play('hit' + i, p, { gain: [.32, .6, .9][i] * (.55 + .55 * Math.min(s, 1.6)), ref: [13, 26, 48][i], wet: .3, pri: 1 + i * .3 }); if (i > 1) this._rumble(p, .15); }
  tear(p, s) { this._rumble(p, .2 * s); if (this._may('tear', s)) this.play('tear', p, { gain: .5 * clamp(s, .4, 1.5), ref: 34, wet: .35, pri: 1.6, rate: 1.1 - .15 * Math.min(s, 2) }); }
  /** Strained steel. One groan for the whole scene, then a long rest. */
  groan(p, s) { if (this._groan > 0) return; this._groan = rr(16, 34); this.play('groan', p, { gain: .5 * clamp(s, .6, 1.5), ref: 55, wet: .5, pri: 1.8, rate: rr(.85, 1.12) }); }
  breakUp(p, s) { this._rumble(p, 1.6 * s); if (!this._may('break', s)) return; this.play('break', p, { gain: 1.15 * Math.min(1.3, .6 + .5 * s), ref: 130, wet: .45, pri: 4, rate: 1.1 - .12 * s }); this.due.push({ t: this._dist(p || this.lp) / C_AIR, press: .4, sec: 1.2 }); }
  glass(p, s) { if (this._may('glass', s)) this.play('glass', p, { gain: .42 * clamp(s, .4, 1.6), ref: 18 + 8 * s, wet: .3, pri: 1.2 }); }
  thud(p, s) { if (this._may('thud', s)) this.play('thud', p, { gain: .4 * clamp(s, .3, 1.3), ref: 9, wet: .08, pri: .8 }); }
  /** Something solid landing: what = steel | wood | stone | rubber | glass | soft. */
  knock(p, s, what) { if (what === 'glass') return this.glass(p, s); if (what === 'soft') return this.thud(p, s); if (what === 'steel') return this.clang(p, s); if (s < .04 || !this._may('knock', s)) return; const w = what === 'wood' ? (s > .6 ? 'wood1' : 'wood0') : what === 'rubber' ? 'rubber' : 'stone'; this.play(w, p, { gain: .55 * (.5 + .6 * Math.min(s, 1.4)), ref: 14 + 12 * Math.min(s, 2), wet: .2, rate: 1.15 - .2 * Math.min(s, 1.5) }); }
  splash(p, s, slam) { if (slam || s > 2.2) { if (s < .3) return; if (this._may('crash', s)) this.play('crash', p, { gain: .8 * clamp(.4 + .4 * s, .4, 1.5), ref: 36 + 14 * Math.min(s, 3), wet: .2, pri: 1.5, rate: 1.12 - .1 * Math.min(s, 3) }); return; } if (!this._may('splash', s)) return; const i = s < .4 ? 0 : s < 1.2 ? 1 : 2; this.play('splash' + i, p, { gain: [.36, .65, .95][i] * (.06 + .94 * Math.min(1.2, s / [.3, .8, 1.8][i])), ref: [10, 20, 38][i], wet: .12, pri: .9 + .3 * i }); }
  gull() { const a = R() * 6.28, d = rr(50, 170); this.play('gull', [this.lp[0] + Math.cos(a) * d, this.lp[1] + rr(12, 40), this.lp[2] + Math.sin(a) * d], { gain: .2, ref: 45, wet: .7, pri: .5, late: false }); }
  /** size = vessel length in metres. */
  horn(p, size = 200) { if (this.on) try { p = xyz(p); size > 150 ? this.play('hornL', p, { gain: .95, ref: 230, wet: .4, pri: 3, rate: clamp(1.16 - size / 1700, .9, 1.12) }) : size > 24 ? this.play('hornM', p, { gain: .8, ref: 130, wet: .35, pri: 3, rate: clamp(1.45 - size / 260, .88, 1.35) }) : this.play('hornS', p, { gain: .55, ref: 55, wet: .25, pri: 3 }); } catch (e) { this._oops('horn', e); } }

  // ---- continuous sources ---------------------------------------------------------------------------------------------------------
  /** Call every frame while something sounds (names: LOOPS above). Several of one kind add up. */
  loop(kind, pos, level = 1) {
    const D = LOOPS[kind]; if (!D || !this.on || !(level > 0) || !pos) return; const x = pos.x ?? pos[0], y = pos.y ?? pos[1], z = pos.z ?? pos[2], dx = x - this.lp[0], dy = y - this.lp[1], dz = z - this.lp[2], d = Math.hypot(dx, dy, dz), g = Math.min(level, 3) * D[1] / (D[1] + d); if (!(g > .003)) return;
    let e = this.loops.get(kind); if (!e) { e = { sum: 0, pan: 0, far: 0, n: null }; this.loops.set(kind, e); } e.near = Math.min(e.near ?? 1e9, d); e.sum += g * g; e.pan += g * g * (d > 1 ? (dx * this.lr[0] + dy * this.lr[1] + dz * this.lr[2]) / d : 0); e.far += g * g * d;
  }
  /** Keeps a loop going for some game seconds after an event. */
  _hold(kind, p, level, sec) { this.held.set(kind, { p: p || [...this.lp], level, t: sec }); }
  /** A running loop of the bank: source, muffling, level, place. Starts at a random point and fades in. */
  _node(name, bus) { const b = pick(name); if (!b) return null; const c = this.ctx, s = c.createBufferSource(), lp = c.createBiquadFilter(), g = this.G(0), pan = c.createStereoPanner(); s.buffer = b; s.loop = true; lp.type = 'lowpass'; lp.Q.value = .4; lp.frequency.value = 20000; s.connect(lp); lp.connect(g); g.connect(pan); pan.connect(bus); s.start(0, R() * b.duration * .98); return { s, lp, g, pan, idle: 0, v: 0, r: 1, stop() { s.stop(); s.disconnect(); lp.disconnect(); g.disconnect(); pan.disconnect(); } }; }
  /** Sets level, pan, muffling, speed of a loop kept in map m under key; made when first needed, removed after three silent seconds. */
  _run(m, key, name, bus, v, el, { pan = 0, cut = 20000, rate = 1, k = .15 } = {}) {
    let n = m.get(key); if (!n) { if (v < .002) return; n = this._node(name, bus); if (!n) return; m.set(key, n); n.s.playbackRate.value = rate; n.lp.frequency.value = cut; n.pan.pan.value = pan; }
    if (v < .002) { n.idle += el; if (n.v) { this._to(n.g.gain, 0, k); n.v = 0; } if (n.idle > 3) { n.stop(); m.delete(key); } return; } n.idle = 0; if (Math.abs(v - n.v) > .002) { this._to(n.g.gain, v, k); n.v = v; } this._to(n.pan.pan, pan, .12); this._to(n.lp.frequency, cut, .15); if (Math.abs(rate - n.r) > .002) { this._to(n.s.playbackRate, rate, .1); n.r = rate; }
  }
  _loops(frames, el) { for (const [k, e] of this.loops) { let dp = 1; if (e.near < 1e8) { const v = e.was === undefined ? 0 : clamp((e.near - e.was) / Math.max(el, .02), -160, 160); e.v = (e.v || 0) + (Math.abs(v) < 150 ? (v - (e.v || 0)) * .3 : 0); dp = C_AIR / (C_AIR + e.v); e.was = e.near; } else e.was = undefined; e.near = 1e9; const D = LOOPS[k], q = Math.min(1.4, Math.sqrt(e.sum / Math.max(1, frames))); this._run(this.nodes, k, D[0], this.fx, q > .003 ? q * D[2] : 0, el, q > .003 ? { pan: clamp(e.pan / e.sum, -1, 1) * .7, cut: clamp(20000 * Math.exp(-e.far / e.sum / 480) + 320, 320, 20000), rate: D[3] * this.rate * dp, k: .14 } : { k: .25 }); e.sum = e.pan = e.far = 0; } }

  /** Reads what is going on from the systems that do not call loop() themselves. Called by tools.js once a frame; dt is game time. */
  scan(G, dt) { if (this.on) try { this._scan(G, dt); } catch (e) { this._oops('scan', e); } }
  /** Hooks into the systems whose own sounds are replaced; done once per system object. */
  _adopt(G) {
    this.game = G; this.occT = 0; const V = G.vehicles; if (V && !(V.noise instanceof Motors)) { try { V.noise?.stop?.(); for (const v of V.noise?.voices || []) v.kill?.(); } catch { /* it had not started */ } V.noise = new Motors(G); if (V.traffic && 'noise' in V.traffic) V.traffic.noise = V.noise; }
    const M = G.magic?.core; if (M && !M.dwSound && typeof M.sound === 'function') { const was = M.sound.bind(M); M.dwSound = true; M.sound = (what, school, p, k) => { try { if (this.on && this.scape.spell(what, school, p, k)) return; } catch (e) { this._oops('spell', e); } return was(what, school, p, k); }; }
    const B = G.monsters?.voice; if (B && !B.dwQuiet) { B.dwQuiet = true; try { B.stop?.(); } catch { /* silent already */ } B.cry = () => 0; B.update = () => 0; }
  }
  _scan(G, dt) { this._adopt(G); if (dt > 0) try { this.scape.people(G, Math.min(dt, .1)); } catch (e) { this._oops('people', e); } const D = G.disasters, S = G.substances, T = G.tools, lp = this.lp, P = this._p || (this._p = [0, 0, 0]), at = (x, y, z) => { P[0] = x; P[1] = y; P[2] = z; return P; };
    if (G.sky && !G.sky.onLightning && 'onLightning' in G.sky) G.sky.onLightning = f => { if (this.ctx && f.strength > .15) { this._skyOwn = true; if (this._t - this._flash > .3) this.bolt([f.x, 600, f.z], clamp(f.strength, .4, 1.2)); } };
    if (dt > 0) {
      if (D?.active?.length && !D.sound) for (const e of D.active) { const l = num(e.s, 1) * (.35 + (e.l || 5) * .085); if (!(l > .01)) continue; const y = Math.min(lp[1], 120); switch (e.kind) {
        case 'tornado': case 'tsunami': case 'quake': this.loop(e.kind, at(e.x, y, e.z), l); break; case 'maelstrom': this.loop('whirlpool', at(e.x, 0, e.z), l); break; case 'methane': this.loop('bubbles', at(e.x, 0, e.z), l * 1.3); break;
        case 'volcano': this.loop('lava', at(e.x, 0, e.z), l); this.loop('quake', at(e.x, 0, e.z), l * .4); break; case 'hurricane': this.gust = l; break; case 'hail': this.loop('hail', at(lp[0], lp[1], lp[2] + 8), l * .7); break; } }
      if (D?.rocks?.length) { let near = null, nd = 1e9; for (const r of D.rocks) if (r.kind === 'meteor') { const d = Math.abs(r.p[0] - lp[0]) + Math.abs(r.p[1] - lp[1]) + Math.abs(r.p[2] - lp[2]); if (d < nd) { nd = d; near = r; } } if (near) this.loop('meteor', near.p, Math.min(1.3, .35 + near.r * .12)); }
      if (S?.levels && !S.sound) { const v = S.levels, a = S.lights?.[0]?.position, b = S.lights?.[1]?.position, h = T?.lastHit; if (v.fire > .01 && a) this.loop('fire', a, .25 + Math.sqrt(v.fire)); if (v.lava > .01 && b) this.loop('lava', b, .2 + Math.sqrt(v.lava)); const q = h || a; if (q) { if (v.acid > .01) this.loop('acid', q, .2 + v.acid); if (v.cryo > .01) this.loop('freeze', q, .2 + v.cryo * .8); if (v.steam > .02) this.loop('steam', q, v.steam); } }
      if (T?.down && T.lastHit) { const k = T.kinds?.[T.id] ?? G.hud?.s?.kinds?.[T.id]; if (T.id === 'pour') this.loop(POUR[k] || 'pour', T.lastHit, k === 'water' ? 1 : .6); else if (T.id === 'torch') this.loop(k === 'freeze' ? 'freeze' : 'torch', T.lastHit, .9); else if (T.id === 'cutter') this.loop('torch', T.lastHit, .6); }
      { let q = null, qd = 1e9; const see = p => { const d = this._dist(xyz(p)); if (d < qd) { qd = d; q = p; } }; for (const s of T?.shots || []) if (s.kind === 'missile') see(s.p); for (const s of G.weapons?.shots || []) if (s.trail === 'steam' && !s.g && !(s.wait > 0)) see(s.p); if (q) this.loop('rocket', q, 1); }
      if ((this._wet = (this._wet || 0) + dt) > .25) { const h = this._wet; this._wet = 0; for (const e of G.vessels || []) { const V = e.vessel; this.kinds.set(V.id, { kind: e.kind, on: V.engineOn !== false }); if (!V.rooms?.length) continue; let q = 0; for (const r of V.rooms) q += r.volume; const f = this.floods.get(V.id) || { q, in: 0 }; f.in += (Math.max(0, (q - f.q) / h) - f.in) * .4; f.q = q; f.pos = e.main?.()?.pos || V.bodies?.[0]?.pos; this.floods.set(V.id, f); } if (this.floods.size > (G.vessels?.length || 0) + 4) this.floods.clear(); }
      if (this.floods) for (const f of this.floods.values()) if (f.in > .3 && f.pos) this.loop('rush', f.pos, 1 - Math.exp(-Math.sqrt(f.in) / 7)); // water pouring into a hull, by cubic metres a second
      for (const [k, q] of this.held) { this.loop(k, q.p, q.level); if ((q.t -= dt) <= 0) this.held.delete(k); }
      if (this.wreck > .02) { if ((this._ebb = (this._ebb || 0) - dt) < 0) { this._ebb = rr(1.2, 4.5); this._ebbTo = this._ebbTo > .5 ? rr(.12, .4) : rr(.6, 1); } this._ebbV = (this._ebbV ?? .8) + (this._ebbTo - (this._ebbV ?? .8)) * Math.min(1, dt * 1.6); this.loop('wreck', this.wreckP, (1 - Math.exp(-this.wreck * .5)) * Math.max(this._ebbV, Math.min(1, this.wreck - 1))); } // it comes in heaves, not as one steady noise
    } if (this.nukes.length) this._fronts(dt, G.world?.fronts); for (const s of G.systems || []) if (!s.off && s.sys?.sound) try { s.sys.sound(this, dt); } catch (e) { this._oops(s.id + '.sound', e); } this._scans = (this._scans || 0) + 1; }
  /** Reset: everything stops now, echoes and engines included; the sea fades back in by itself. */
  clear() { this.nukes.length = this.due.length = 0; this.buckets = {}; this.loops.clear(); this.kinds.clear(); this.floods.clear(); this.held.clear(); this.spin.clear(); this.duck = this.shock = this.hush = this.wreck = this.gust = 0; this._groan = 6; if (!this.ctx) return; try {
    for (const v of [...this.live]) this._drop(v, .03); this.scape.clear(); this.occ.clear(); this.busyBy.clear(); for (const m of [this.nodes, this.engines, this.beds, this.game?.vehicles?.noise?.map]) if (m) { for (const n of m.values()) { this._to(n.g.gain, 0, .03); setTimeout(() => { try { n.stop(); } catch {} }, 400); } m.clear(); }
    this.hallOff = this.ctx.currentTime + 2; for (const h of this.halls?.values() || []) this._to(h.o.gain, 0, .03); const x = this.echo; if (x) { this._to(x.o.gain, 0, .03); setTimeout(() => { x.i.disconnect(); const w = this.spare; if (w) { w.v.disconnect(); w.o.disconnect(); } this.spare = { v: x.v, o: x.o, t: this.ctx.currentTime + this.ir.duration + .3 }; }, 400); this._room(); } } catch (e) { this._oops('clear', e); } }

  // ---- every frame -----------------------------------------------------------------------------------------------------------------
  // vessels: [{id,pos,throttle -1..1,speed m/s,size m, flow? 0..1 water rushing in, stress? 0..1, dead?}]; dt is real time, timeScale 0.05..4
  update(o) { if (this.on) try { this._update(o); } catch (e) { this._oops('update', e); } }
  _update({ listenerPos, listenerRight, wind = 5, storm = 0, underwater = 0, night = 0, vessels = [], paused = false, timeScale = 1, dt = 1 / 60 }) {
    this._t += dt; const gt = paused ? 0 : dt * timeScale; if (listenerPos) { const p = xyz(listenerPos); if (Number.isFinite(p[0] + p[1] + p[2])) this.lp = p; } if (listenerRight) this.lr = xyz(listenerRight);
    if (paused !== this.paused) { this.paused = paused; this._freeze(paused); } if (timeScale !== this.ts) { this.ts = timeScale; const r = timeScale < 1 ? Math.max(.42, Math.pow(timeScale, .32)) : Math.min(1.45, Math.pow(timeScale, .27)); this.rate = r; if (!paused) for (const v of this.live) this._to(v.s.playbackRate, v.rate * r, .08); } // slow motion: deeper and longer, never below an octave and a bit
    for (let i = 0; i < this.due.length;) { const q = this.due[i]; if ((q.t -= gt) > 0 || paused) { i++; continue; } this.due.splice(i, 1); if (q.press) this._press(q.press, q.sec); else this.play(q.name, q.p, q.o); }
    this._frames++; if (!(this._t - this._slow > .06)) return; const el = this._slow < 0 ? .06 : Math.min(.5, this._t - this._slow); this._slow = this._t; const frames = this._frames; this._frames = 0; if (paused) return;
    const u = this.under = clamp(+underwater, 0, 1), h = Math.max(this.lp[1], 0), low = 1 / (1 + h / 55), slow = this.rate < 1 ? this.rate : 1, bedRate = Math.sqrt(this.rate); let w = clamp(wind / 24, 0, 1.5); if (this.gust > .01) { w = Math.max(w, .8 + this.gust * .7); this.gust *= Math.exp(-el * 2); }
    this._groan -= el; this.wreck *= Math.exp(-el * Math.max(this.ts, .15) * .5); this.duck *= Math.exp(-el / this.duckT); if (this.hush > 0) this.hush = this.nukes.length ? Math.max(.55, this.hush - el * .06) : 0; const calm = (1 - this.duck) * (1 - .8 * this.hush);
    this._to(this.bed.gain, calm, this.hush > .5 ? .12 : .2); this._to(this.mach.gain, calm, .15); if (this.duck < .1) this.shock = 0; this._to(this.fx.gain, (1 - .85 * this.hush) * (this.shock ? 1 - .75 * this.duck : 1), .12); /* a nuclear flash hushes everything, its shock drowns everything */ this._to(this.water.frequency, u > .5 ? 520 : slow < 1 ? 2500 + 17500 * (slow - .42) / .58 : 20000, .06);
    this._loops(this._scans || frames, el); this._scans = 0;
    // the sea, wind and rain: broad noise only
    const B = (k, name, v, r = 1, bus = this.bed) => this._run(this.beds, k, name, bus, v, el, { rate: r * bedRate, k: .5 }), air = 1 - u * .75, rough = clamp((w - .28) / .5, 0, 1); let near = 1e9, nv = null; for (const v of vessels) { const p = xyz(v.pos), d = Math.max(0, this._dist(p) - v.size * .38); if (d < near) { near = d; nv = p; } }
    const inn = 1 - .75 * (this.shut || 0); B('sea', 'sea', inn * (.05 + .16 * Math.min(w, .6)) * Math.sqrt(1 - rough * .8) * (.35 + .65 * low) * air); B('rough', 'seaRough', rough * (.1 + .15 * w) * (.45 + .55 * low) * air); B('lap', 'lap', nv ? .15 * (.6 + .8 * Math.min(w, .6)) * (1 - rough * .6) * 14 / (14 + near) * (.3 + .7 * low) * air : 0);
    B('wind', 'wind', clamp(.018 + .2 * w * w, 0, .26) * (1 - rough * .5) * (.7 + .3 * Math.min(h / 40, 1)) * air); B('gale', 'gale', clamp((w - .5) / .7, 0, 1) * .27 * (.75 + .25 * Math.min(h / 40, 1)) * air); B('rain', 'rain', clamp((storm - .25) / .65, 0, 1) * .16 * air); B('under', 'under', u > .5 ? .16 : 0, 1, this.dry);
    if (this.game && !this.quietScape) this.scape.update(this.game, el, { night, storm, wind, underwater: u, gt });
    this._machines(vessels, el);
    if ((this._gull -= el * Math.min(this.ts, 1)) < 0) { this._gull = rr(30, 95); if (storm < .3 && wind < 14 && u < .5 && !(night > .3)) this.gull(); }
    if (this.autoThunder && !this._skyOwn && storm > .6 && (this._thunder -= el) < 0) { this._thunder = rr(14, 34) / storm; this.thunder([this.lp[0] + rr(-1, 1) * 3500, 500, this.lp[2] + rr(-1, 1) * 3500], .5 + storm * .4); }
  }
  _freeze(on) { this._to(this.world.gain, on ? 0 : 1, on ? .04 : .12); this._to(this.dry.gain, on ? 0 : 1, .05); const t = this.ctx.currentTime; for (const v of this.live) { const p = v.s.playbackRate; p.cancelScheduledValues(t); p.setValueAtTime(on ? v.rate * this.rate : 0, t); if (on) p.setValueAtTime(0, t + .3); else p.setValueAtTime(v.rate * this.rate, t + .01); } } // sounds stand still while faded out and go on where they were
  _machines(vessels, el) {
    const seen = new Set(), list = []; let flow = 0, fp = null; for (const v of vessels) { const p = xyz(v.pos), d = Math.max(this._dist(p) - v.size * .3, 1), k = this.kinds.get(v.id), type = k ? KIND[k.kind] || 'big' : v.size < 18 ? 'outboard' : v.size < 45 ? 'small' : v.size < 200 ? 'big' : 'turbine'; if (v.flow > flow) { flow = v.flow; fp = p; } if ((v.stress || 0) > .93 && R() < el * .1) this.groan(p, .8); if (d < 1500) list.push({ v, p, d, type, on: !(v.dead || (k && !k.on)) }); }
    if (fp) this.loop('rush', fp, flow); list.sort((a, b) => a.d / (a.v.size + 20) - b.d / (b.v.size + 20)); if (list.length > 5) list.length = 5;
    for (const { v, p, d, type, on } of list) { const th = on ? Math.abs(v.throttle || 0) : 0, sp = Math.abs(v.speed || 0), pan = this._pan(p, d) * .9, cut = clamp(20000 * Math.exp(-d / 260) + 350, 350, 20000), S = this.spin; let q = S.get(v.id); if (!q) S.set(v.id, q = { rpm: 0, rest: 0, j: 0 }); q.j += (rr(-1, 1) - q.j) * .25; const hunt = 1 + q.j * .022; /* revs never stand quite still */ const small = v.size < 18, lag = small ? 3.2 : .7; q.rpm += (th - q.rpm) * Math.min(1, el * this.ts * lag); q.rest = th < .02 && sp < 1 ? q.rest + el : 0;
      const w = Math.min(1, sp / (small ? 16 : 9)); this._run(this.engines, v.id + 'w', 'wash', this.mach, w * w * (small ? .3 : .34) * (small ? 10 : 45) / ((small ? 10 : 45) + d), el, { pan, cut, rate: (small ? .9 + .35 * w : .75 + .2 * w) * this.rate }); // water along the hull
      const E = ENGINE[type]; if (!E) continue; const [i0, r0, gi, gr, sf, ref] = E, att = ref / (ref + d), run = clamp((q.rpm - .06) / .3, 0, 1), load = .55 + .45 * clamp(th - sp / (small ? 45 : 25), 0, 1), idle = on && i0 ? gi * (1 - run) * (q.rest > 6 ? Math.max(.35, 1 - (q.rest - 6) / 10) : 1) : 0; seen.add(v.id);
      if (i0) this._run(this.engines, v.id + 'i', i0, this.mach, idle * att, el, { pan, cut: cut * .5, rate: sf * (1 + q.rpm * 1.6) * hunt * this.rate }); this._run(this.engines, v.id + 'r', r0, this.mach, run * gr * (.35 + .65 * q.rpm) * load * att, el, { pan, cut: Math.min(cut, small ? 900 + 6500 * load * q.rpm : 500 + 2600 * load * q.rpm), rate: sf * (small ? .42 + .62 * q.rpm + Math.min(sp, 25) * .004 : .72 + .34 * q.rpm) * hunt * this.rate }); }
    const ids = new Set(list.map(q => String(q.v.id))); for (const [k, n] of this.engines) if (!ids.has(k.slice(0, -1))) this._run(this.engines, k, '', this.mach, 0, el); if (this.spin?.size > 40) this.spin.clear();
  }

  // ---- volume ----------------------------------------------------------------------------------------------------------------------
  _level() { return this.muted ? 0 : Math.pow(clamp(this.volume, 0, 1), 1.6); } // evenly spaced to the ear along the slider
  _out() { if (this.ctx) this._to(this.master.gain, this._level(), .03); }
  setVolume(v) { this.volume = clamp(num(+v, this.volume), 0, 1); this._out(); }
  mute(m = !this.muted) { this.muted = !!m; this._out(); return this.muted; }
  dispose() { this.gone = true; this._unhook(); for (const m of [this.nodes, this.engines, this.beds]) if (m) for (const n of m.values()) try { n.stop(); } catch {} this.ctx?.close?.(); this.ctx = null; }
}
