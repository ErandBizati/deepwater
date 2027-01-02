// Ships are made ready in a worker while you play, so the first carrier does not stop the game for a second. `want(kind)` puts one first in the queue and
// resolves when it can be added cheaply; a ship that is added without waiting is still built the old synchronous way.
import { BLUEPRINTS } from './blueprints.js';
import { MODELS } from './models.js';
import { prime } from '../sim/hull.js';
import { primeField } from './ice.js';
const ORDER = ['carrier', 'destroyer', 'tanker', 'rig', 'cruise', 'submarine', 'battleship', 'sailship', 'trawler', 'freighter', 'tug', 'barge', 'speedboat', 'liner', 'galleon', 'sloop', 'skiff', 'mothership'];
const BERGS = [2, 3, 4, 5].map(n => 'iceberg:' + n), bergs = new Map(), carve = BLUEPRINTS.iceberg; // main.js takes the four shapes in turn
let started = null; // once per page: blueprints are shared by every game reset
export function prepare(G) {
  if (started) return started; if (G.pipeline) (G.pipeline.warm ||= []).push(camera => { const e = G.vessels.find(e => e.view?.warmDraw && e.kind !== 'iceberg'); if (e) e.view.warmDraw(G.pipeline, camera); }); const queue = [], calls = new Map(); let w = null, busy = null;
  const afloat = k => G.vessels.some(e => e.kind === k), built = new Set(), S = started = { done: [], ms: {}, mb: {}, handMs: 0, t: 0, on: false, finished: false,
    tick(dt) { if (this.on || (this.t += dt) < 1.5) return; this.start(); },
    start() { if (this.on) return; this.on = true; queue.push(...ORDER.filter(k => BLUEPRINTS[k] && !BLUEPRINTS[k].plain && MODELS[k] && !queue.includes(k)), ...BERGS.filter(k => !queue.includes(k))); try { w = new Worker(new URL('./warmWorker.js', import.meta.url), { type: 'module' }); } catch { stop(); return; } w.onerror = stop; w.onmessage = got; next(); },
    /** true when adding this kind needs no heavy work any more */
    has(k) { return this.finished || BLUEPRINTS[k]?.plain || !(ORDER.includes(k) || BERGS.includes(k)) || built.has(k) || afloat(k); },
    want(k) { if (k === 'iceberg') k = 'iceberg:' + (2 + (G.bergs || 0) % 4); if (this.has(k)) return Promise.resolve(); this.start(); if (this.finished) return Promise.resolve(); return new Promise(r => { const L = calls.get(k); if (L) { L.push(r); return; } calls.set(k, [r]); const i = queue.indexOf(k); if (i >= 0) queue.splice(i, 1); if (busy !== k) queue.unshift(k); if (!busy) next(); }); } };
  function settle(k) { const L = calls.get(k); calls.delete(k); if (L) for (const r of L) r(); }
  function stop() { w?.terminate(); w = null; busy = null; S.finished = true; for (const k of [...calls.keys()]) settle(k); }
  function next() { if (busy || !w) return; let k; while ((k = queue.shift()) && afloat(k)) { built.add(k); settle(k); } if (!k) { stop(); return; } busy = k; w.postMessage(k); }
  function got(e) {
    const t = performance.now(), { kind, bp, h, g, f, ms, error, bytes } = e.data; if (bytes) S.mb[kind] = +(bytes / 1048576).toFixed(1); if (error) console.warn('ship ' + kind + ' not prepared: ' + error);
    else if (f) { prime(bp, h); primeField(bp, f); bp.ready = g; bergs.set(bp.seed, bp); BLUEPRINTS.iceberg = n => bergs.get(n ?? 1) || carve(n); S.done.push(kind); S.ms[kind] = Math.round(ms); }
    else if (!afloat(kind)) { prime(bp, h); BLUEPRINTS[kind] = () => bp; const def = MODELS[kind], build = def.build; def.build = (m, b) => { def.build = build; if (b !== bp) return build(m, b); m.nv = g.nv; m.finish = () => g; }; S.done.push(kind); S.ms[kind] = Math.round(ms); }
    built.add(kind); busy = null; S.handMs = Math.max(S.handMs, performance.now() - t); settle(kind); setTimeout(next, 60);
  }
  return S;
}
