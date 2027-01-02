// Off the main thread: CPU-mirror key frames, and (in a second instance) new weather spectra.
import { Spectrum, OceanCPU } from './spectrum.js';
let sp, cpu;
onmessage = e => {
  const m = e.data;
  if ('seed' in m) { sp = new Spectrum(m.seed ?? undefined); if (!m.builder) cpu = new OceanCPU(sp); }
  else if (m.build) { const o = sp.make(...m.build); o.id = m.id; postMessage(o, [o.atlas.buffer, o.h0[0].buffer, o.h0[1].buffer]); }
  else if (m.h0) cpu.blendTo(m.h0, m.b0t, m.bT);
  else { cpu.next = m.b; cpu.jobT = m.t; for (let u = 0; u < cpu.UNITS; u++) cpu._work(u); const b = cpu.next; cpu.next = null; postMessage({ id: m.id, b }, [b[0].buffer, b[1].buffer]); }
};
