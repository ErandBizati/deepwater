// The water in the streets, off the main thread (see tide.js, tideCalc.js).
import { Desk } from './tideCalc.js';
const D = new Desk(); onmessage = e => { const r = D.answer(e.data); postMessage(r, [r.eta.buffer, r.u.buffer, r.w.buffer, r.pic.buffer, ...(r.mud ? [r.mud.buffer, r.marks.buffer] : [])]); };
