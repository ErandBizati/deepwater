// Off-thread building of walkable graphs, so that they never cost a frame.
import { buildNav } from './nav.js';
const move = o => { const T = []; const f = x => { if (ArrayBuffer.isView(x)) T.push(x.buffer); else if (x && typeof x === 'object') for (const k in x) f(x[k]); }; f(o); return [...new Set(T)]; };
onmessage = e => { const m = e.data; try { const it = buildNav(m.bp, m.mesh, 1e9); let s; do s = it.next(); while (!s.done); postMessage({ id: m.id, r: s.value }, move(s.value)); } catch (x) { postMessage({ id: m.id, error: x.message }); } };
