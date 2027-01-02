// The finished sounds as AudioBuffers. They are computed in a worker while the game loads and wrapped one message at a time, so that neither
// loading nor the first sound stalls a frame. A sound that is not ready yet is simply left out.
import { BANK, LIST, render } from './synth.js';
const have = new Map(), last = new Map(); let started = null; export const space = { ch: null, sr: 0, wait: [] };
function store(name, i, sr, ch) { if (name === 'space') { space.ch = ch; space.sr = sr; for (const f of space.wait) f(); space.wait.length = 0; return; } const b = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: sr }); ch.forEach((c, k) => b.copyToChannel(c, k)); if (!have.has(name)) have.set(name, []); have.get(name)[i] = b; }
function slices(done, from = 0) { const next = k => { while (k < LIST.length && have.get(LIST[k][0])?.[LIST[k][1]]) k++; if (k >= LIST.length) return done(); try { const { sr, ch } = render(...LIST[k]); store(...LIST[k], sr, ch); } catch (e) { console.warn('sound', LIST[k][0], e.message); } setTimeout(() => next(k + 1), 30); }; setTimeout(() => next(from), 0); }
/** Starts making the sounds (once); the promise resolves when all are there. */
export function load() {
  return started ||= new Promise(done => { let w = null, alive = true; const fall = why => { if (!alive) return; alive = false; w?.terminate(); console.warn('sound worker: ' + why); slices(done); };
    try { w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.onerror = e => { e.preventDefault?.(); fall(e.message || 'failed'); }; w.onmessage = ({ data: d }) => { if (!alive) return; if (d.done) { alive = false; w.terminate(); performance.mark?.('sounds ready'); done(); } else try { store(d.name, d.i, d.sr, d.ch); } catch (e) { console.warn('sound', d.name, e.message); } }; } catch (e) { fall(e.message); } });
}
/** One of the variants, never the same twice in a row when there is a choice. */
export function pick(name) { const a = have.get(name); if (!a) return null; const ok = a.filter(Boolean), n = ok.length; if (n < 2) return ok[0] || null; let i = Math.random() * n | 0; if (i === last.get(name)) i = (i + 1) % n; last.set(name, i); return ok[i]; }
export const names = () => Object.keys(BANK).filter(k => k !== 'space');
