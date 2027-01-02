// Asks the worker; falls back to doing the work here (time sliced for the graph) when workers are not available.
import { buildNav } from './nav.js';
let W = null, dead = false, id = 0; const wait = new Map();
function worker(k) { if (dead) return null; W ||= []; if (!W[k]) try { const w = W[k] = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.onmessage = e => { const p = wait.get(e.data.id); wait.delete(e.data.id); if (p) e.data.error ? p.no(Error(e.data.error)) : p.yes(e.data.r); }; w.onerror = () => { dead = true; for (const p of wait.values()) p.no(Error('worker')); wait.clear(); }; } catch { dead = true; return null; } return W[k]; }
const ask = (k, m) => new Promise((yes, no) => { const w = worker(k); if (!w) { no(Error('no worker')); return; } m.id = ++id; wait.set(m.id, { yes, no }); w.postMessage(m); });
const idle = () => new Promise(r => setTimeout(r, 12));
const cache = new WeakMap();
/** Promise of the nav of a blueprint; the same one for every ship of that kind. */
export function nav(bp, g) {
  let p = cache.get(bp); if (p) return p; const b = { cell: bp.cell, nx: bp.nx, ny: bp.ny, nz: bp.nz, origin: [...bp.origin], mat: bp.mat, room: bp.room }, m = g ? { position: g.position, index: g.index, info: g.info, vertCell: g.vertCell } : null;
  p = ask(0, { bp: b, mesh: m }).catch(async () => { const it = buildNav(b, m, 3); let s; for (;;) { s = it.next(); if (s.done) return s.value; await idle(); } }); cache.set(bp, p); return p;
}
