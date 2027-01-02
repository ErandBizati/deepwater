// Solves the ragdolls off the main thread: numbers in, numbers out, buffers go back and forth.
import { Bodies, warm } from './solve.js'; import { CLIP, sample } from './clips.js'; import { NB } from './skeleton.js';
const B = new Bodies(); { const P = new Float64Array(NB * 4), r = [0, 0, 0]; sample(CLIP.idle, 0, P, r); warm(P, r); }
onmessage = e => { const m = e.data; try { if (m.nav) { B.nav(m.key, m.nav); return; } if (m.deck !== undefined) { B.deck(m.deck, m.key); return; } const I = new Float64Array(m.i), O = new Float32Array(m.o), n = B.run(I, O); postMessage({ n, ms: B.ms, i: m.i, o: m.o }, [m.i, m.o]); } catch (x) { postMessage({ error: x.message + ' ' + x.stack }); } };
