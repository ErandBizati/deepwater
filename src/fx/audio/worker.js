// Computes the sound bank away from the picture. One message per finished sound.
import { LIST, render } from './synth.js';
for (const [name, i] of LIST) { const { sr, ch } = render(name, i); postMessage({ name, i, sr, ch }, ch.map(c => c.buffer)); }
postMessage({ done: true }); close();
