// The small sounds of the interface: every category has its own voice for hover, choose, open and back. All computed here, nothing is loaded.
// They join the game's mixer at its last stage (G.audio.master), so volume and mute hold and they are heard while the game is paused; P.clicks is their own share. Each lasts under half a second and only ever answers the player.
const SR = 32000, T = Math.PI * 2;
// A voice: list of parts. tone: [Hz, level, decay s, start s, glide (end Hz / start Hz), second-order FM depth]; noise: [low Hz, high Hz, level, decay s, start s]
const tone = (f, a, d, t = 0, g = 1, m = 0) => ({ f, a, d, t, g, m }), noise = (lo, hi, a, d, t = 0) => ({ lo, hi, a, d, t });
const V = {
  system: { hover: [tone(1500, .10, .018)], choose: [tone(880, .3, .05), tone(1320, .14, .04)], open: [tone(520, .2, .07), tone(780, .16, .08, .035)], back: [tone(700, .2, .06), tone(470, .16, .07, .03)] },
  // brass bell plate over a knock on teak
  vessels: { hover: [tone(310, .16, .02), noise(200, 1200, .12, .012)], choose: [tone(262, .26, .03), noise(150, 900, .3, .02), tone(1174, .15, .28), tone(2818, .05, .16)], open: [tone(196, .3, .05), noise(120, 700, .3, .03), tone(880, .12, .34, .02), tone(2112, .045, .2, .02)], back: [tone(233, .3, .04), noise(150, 800, .3, .025), tone(174, .16, .05, .05)] },
  // a well-made catch: two dry steel clicks
  weapons: { hover: [noise(2600, 7000, .2, .006), tone(2400, .05, .012)], choose: [noise(1800, 8000, .5, .007), tone(1900, .14, .02), noise(900, 5000, .5, .012, .045), tone(1240, .16, .035, .045)], open: [noise(700, 5000, .4, .02), tone(420, .2, .05), noise(2000, 8000, .5, .008, .09), tone(1650, .13, .03, .09)], back: [noise(1500, 7000, .45, .009), tone(980, .15, .03)] },
  // an ember catching, a drop falling
  elements: { hover: [tone(620, .13, .03, 0, 1.5)], choose: [tone(420, .34, .07, 0, 1.9), noise(1200, 6000, .13, .09, .02)], open: [noise(300, 2400, .4, .12), tone(300, .2, .1, .02, 1.6)], back: [tone(760, .24, .07, 0, .5)] },
  // storm glass: a fingertip on thin glass with the weather far behind it
  disasters: { hover: [tone(1870, .1, .05)], choose: [tone(1396, .2, .2), tone(3350, .06, .1), noise(60, 260, .5, .12)], open: [noise(50, 220, .8, .22), tone(1046, .13, .26, .04), tone(2510, .05, .16, .04)], back: [tone(1046, .16, .14, 0, .96), noise(60, 240, .4, .09)] },
  // three quiet chimes from one chord
  magic: { hover: [tone(1760, .09, .09), tone(2640, .035, .07)], choose: [tone(1174, .17, .26), tone(1760, .13, .28, .05), tone(2349, .1, .3, .1)], open: [tone(587, .16, .3), tone(880, .13, .3, .06), tone(1318, .1, .32, .12)], back: [tone(1174, .13, .18), tone(784, .13, .22, .06)] },
  aliens: { hover: [tone(980, .1, .05, 0, 1.02, .5)], choose: [tone(660, .24, .16, 0, 1.25, .8), tone(1980, .06, .16, .05, .8)], open: [tone(330, .24, .24, 0, 1.5, 1.2), tone(1320, .06, .22, .08, 1.1)], back: [tone(600, .22, .15, 0, .66, .8)] },
  // a music box with one tooth bent
  oddities: { hover: [tone(1568, .12, .05)], choose: [tone(1046, .22, .13), tone(1480, .17, .16, .07)], open: [tone(784, .2, .14), tone(1108, .16, .14, .07), tone(932, .15, .2, .14)], back: [tone(1108, .18, .1), tone(740, .17, .14, .06, .97)] },
  // wood and skin
  people: { hover: [tone(440, .14, .025)], choose: [tone(392, .3, .06), tone(523, .22, .09, .05)], open: [tone(349, .26, .08), tone(440, .2, .1, .05)], back: [tone(440, .24, .06), tone(330, .2, .08, .045)] },
  // an indicator relay
  vehicles: { hover: [noise(1500, 4500, .2, .006)], choose: [noise(900, 4200, .5, .009), tone(740, .16, .02), noise(700, 3000, .4, .01, .07), tone(560, .14, .02, .07)], open: [tone(92, .5, .1, 0, 1.7), noise(500, 2600, .3, .012, .08)], back: [noise(600, 3000, .45, .012), tone(120, .35, .06, 0, .7)] },
  // canvas and a snare without the rattle
  combat: { hover: [noise(300, 1500, .26, .012)], choose: [tone(165, .45, .05, 0, .7), noise(400, 2600, .4, .03)], open: [tone(130, .45, .06, 0, .7), noise(300, 2000, .35, .03), tone(130, .4, .07, .09, .7), noise(300, 2000, .3, .035, .09)], back: [tone(150, .45, .06, 0, .6)] },
  objects: { hover: [noise(250, 1100, .3, .01), tone(260, .1, .02)], choose: [tone(180, .45, .045, 0, .8), noise(200, 1400, .5, .02)], open: [noise(400, 2200, .3, .05), tone(150, .4, .06, .05, .8), noise(200, 1200, .4, .02, .05)], back: [tone(140, .42, .05, 0, .8), noise(200, 900, .3, .02)] },
  // gravel under a boot
  terrain: { hover: [noise(900, 3500, .2, .014)], choose: [noise(500, 3000, .4, .02), noise(700, 4000, .3, .018, .035), noise(400, 2200, .3, .03, .07)], open: [noise(250, 1800, .45, .06), noise(600, 3500, .3, .04, .06)], back: [noise(300, 1800, .4, .04)] },
  handle: { hover: [tone(1250, .1, .014), noise(1800, 5000, .1, .006)], choose: [tone(1046, .2, .035), noise(1500, 5000, .3, .008), tone(1396, .15, .05, .04)], open: [noise(800, 4000, .3, .012), noise(1000, 4500, .3, .012, .045), noise(1200, 5000, .3, .012, .09)], back: [noise(900, 4000, .35, .012), tone(880, .15, .04)] },
};
const LEVEL = { hover: .16, choose: .34, open: .3, back: .26, deny: .3, turn: .1, place: .42 }, EXTRA = { deny: [tone(196, .4, .07), tone(185, .3, .09, .07)], turn: [noise(1600, 5200, .4, .005)], place: [tone(110, .5, .12, 0, .7), noise(300, 2400, .5, .14, .01), tone(880, .1, .3, .04)] };
/** One sound as samples: peak 1, no click at either end. */
export function render(parts) {
  let end = 0; for (const p of parts) end = Math.max(end, p.t + p.d * 5); end = Math.min(.48, end + .01); const n = end * SR | 0, o = new Float32Array(n); let s = 7;
  for (const p of parts) { const i0 = p.t * SR | 0; if (p.f) { let ph = 0; for (let i = i0; i < n; i++) { const t = (i - i0) / SR, e = Math.exp(-t / p.d) * Math.min(1, t / .0012), k = 1 - Math.exp(-t / p.d); ph += T * p.f * (1 + (p.g - 1) * k) / SR; o[i] += Math.sin(ph + p.m * Math.sin(ph * .5)) * p.a * e; } }
    else { const a = 1 - Math.exp(-T * p.hi / SR), b = 1 - Math.exp(-T * p.lo / SR); let l = 0, h = 0; for (let i = i0; i < n; i++) { const t = (i - i0) / SR; s = (s * 16807) % 2147483647; l += (s / 1073741824 - 1 - l) * a; h += (l - h) * b; o[i] += (l - h) * p.a * 2 * Math.exp(-t / p.d) * Math.min(1, t / .0004); } } }
  let m = 0; for (let i = 0; i < n; i++) { o[i] *= Math.min(1, (n - i) / 200); m = Math.max(m, Math.abs(o[i])); } if (m > 0) for (let i = 0; i < n; i++) o[i] /= m; return o;
}
export const VOICES = V, RATE = SR, EXTRAS = EXTRA;
export class Sounds {
  constructor(prefs) { this.prefs = prefs; this.made = new Map(); this.last = {}; this.n = 0; }
  /** what: 'hover' | 'choose' | 'open' | 'back' | 'deny' | 'turn' | 'place'; cat: category of the menu. Silent until the browser lets sound start. */
  play(what, cat = 'system') {
    const A = globalThis.DW?.audio, c = A?.ctx, k = this.prefs.clicks; if (!c || !A.master || c.state !== 'running' || A.muted || !(k > 0)) return false; const t = performance.now(); if (t - (this.last[what] || -999) < (what === 'hover' ? 45 : what === 'turn' ? 55 : 30) || what === 'hover' && t - (this.any || -999) < 90) return false; this.last[what] = t; if (what !== 'hover' && what !== 'turn') this.any = t;
    try {
      const id = EXTRA[what] ? what : (V[cat] ? cat : 'system') + what; let b = this.made.get(id); if (!b) { const o = render(EXTRA[what] || (V[cat] || V.system)[what] || V.system.choose); b = c.createBuffer(1, o.length, SR); b.copyToChannel(o, 0); this.made.set(id, b); }
      const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.playbackRate.value = .985 + .03 * Math.random(); g.gain.value = LEVEL[what] * k * .6; s.connect(g); g.connect(A.master); s.onended = () => { s.disconnect(); g.disconnect(); }; s.start(); this.n++; return true;
    } catch { return false; } // sound must never stop a menu
  }
}
