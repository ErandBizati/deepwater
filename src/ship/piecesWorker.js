// Off-thread half of pieces.js. The unchanging tables of a kind of ship arrive once, one at a time.
import { pieces } from './pieces.js';
const kinds = new Map(), one = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function rehearse(K) { // the first run of this code is five times slower than the fourth: have it behind us before anything breaks
  const N = K.nx * K.ny * K.nz, I = new Uint8Array(N), O = new Uint8Array(N), nd = Math.ceil(K.nx / 2) * Math.ceil(K.ny / 2) * Math.ceil(K.nz / 2); for (let c = 0; c < N; c++) if (K.mat[c]) { const x = c % K.nx, d = Math.abs(x - (K.nx >> 1)); I[c] = d < 3 ? d * 60 : 255; O[c] = x > K.nx >> 1 ? 1 : 0; }
  for (let i = 0; i < 4; i++) pieces(K, { I, O, dent: new Float32Array(nd * 3).fill(.1), alive: [true, true], mats: [one, one], lv: null });
}
onmessage = e => { const m = e.data; if (m.put) { let K = kinds.get(m.key); if (!K) kinds.set(m.key, K = {}); Object.assign(K, m.put); if ('dry' in m.put && kinds.size < 3) rehearse(K); return; } // dry comes last
  try { const t = performance.now(), r = pieces(kinds.get(m.key), m.job); r.ms = performance.now() - t; postMessage({ id: m.id, r }, [r.s32, r.D, r.dent, ...r.lists.map(l => l.arr), ...r.dry.map(d => d.data)].filter(Boolean).map(a => a.buffer)); } catch (err) { postMessage({ id: m.id, error: String(err?.stack || err) }); } };
