// CPU twin of the large ripple field (512 m, one cell per 4 m), off the main thread. It is fed the same stamps as the GPU field and uses the
// same exact deep-water propagation, so ships can feel wakes and splashes without ever reading anything back from the GPU.
import { OceanCPU } from './spectrum.js';
const N = 128, M = N - 1;
export class WakeField {
  constructor(W) {
    this.W = W; this.e = W / N; this.h = new Float64Array(N * N); this.v = new Float64Array(N * N); this.a = new Float64Array(N * N); this.b = new Float64Array(N * N); this.solid = new Uint8Array(N * N); this.land = false; this.terrain = null; this.x = this.z = NaN;
    this.cos = new Float64Array(N / 2); this.sin = new Float64Array(N / 2); for (let i = 0; i < N / 2; i++) { this.cos[i] = Math.cos(2 * Math.PI * i / N); this.sin[i] = Math.sin(2 * Math.PI * i / N); }
    this.rev = new Uint8Array(N); for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 7; b++) r |= (i >> b & 1) << (6 - b); this.rev[i] = r; }
    this.tab = new Map(); this.k = new Float64Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.k[j * N + i] = Math.hypot(i < N / 2 ? i : i - N, j < N / 2 ? j : j - N) * 2 * Math.PI / W;
  }
  clear() { this.h.fill(0); this.v.fill(0); }
  _line(o, s, dir) { // in-place radix-2 on one row or column of a+ib
    const { a, b, rev, cos, sin } = this; for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { const p = o + i * s, q = o + j * s, x = a[p], y = b[p]; a[p] = a[q]; b[p] = b[q]; a[q] = x; b[q] = y; } }
    for (let L = 1; L < N; L <<= 1) { const st = N / 2 / L; for (let k = 0; k < L; k++) { const c = cos[k * st], d = dir * sin[k * st]; for (let i = k; i < N; i += 2 * L) { const p = o + i * s, q = p + L * s, x = a[q] * c - b[q] * d, y = a[q] * d + b[q] * c; a[q] = a[p] - x; b[q] = b[p] - y; a[p] += x; b[p] += y; } } }
  }
  _table(dt) { // propagation factors; steps are multiples of 1/120 s, so only a few of these ever exist
    const id = Math.round(dt * 120); let t = this.tab.get(id); if (t) return t; t = [new Float64Array(N * N), new Float64Array(N * N), new Float64Array(N * N)];
    for (let p = 0; p < N * N; p++) { const K = this.k[p]; if (!K) continue; const w = Math.sqrt(9.81 * K), D = Math.exp(-dt * (0.035 + 0.012 * K * K)) / (N * N), s = Math.sin(w * dt) * D; t[0][p] = Math.cos(w * dt) * D; t[1][p] = s / w; t[2][p] = s * w; } if (this.tab.size > 40) this.tab.clear(); this.tab.set(id, t); return t;
  }
  _fft(dir) { for (let i = 0; i < N; i++) this._line(i * N, 1, dir); for (let i = 0; i < N; i++) this._line(i, N, dir); }
  _window(x, z) { // land inside the window, by toroidal cell
    if (x === this.x && z === this.z) return; this.x = x; this.z = z; this.land = false; if (!this.terrain) return; const e = this.e;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const l = this._local(i, j), s = OceanCPU.prototype.depthAt.call(this, x + l[0], z + l[1]) < 0.25 ? 1 : 0; this.solid[j * N + i] = s; if (s) this.land = true; }
  }
  _local(i, j) { const W = this.W, u = (i + 0.5) * this.e - this.x, v = (j + 0.5) * this.e - this.z; _l[0] = u - W * Math.round(u / W); _l[1] = v - W * Math.round(v / W); return _l; }
  _stamp(s, i0) {
    const [x, z, l, w, dx, dz, a, kind] = [s[i0], s[i0 + 1], s[i0 + 2], s[i0 + 3], s[i0 + 4], s[i0 + 5], s[i0 + 6], s[i0 + 7]], rx = 2.5 * (Math.abs(dx) * l + Math.abs(dz) * w), rz = 2.5 * (Math.abs(dz) * l + Math.abs(dx) * w), d = Math.min(l, w) > 10 ? 2 : 1, q = d * d / (this.e * this.e), T = kind > 0.5 && kind < 1.5 ? this.v : this.h, zero = kind < 1.5;
    for (let Z = (Math.floor((z - rz) / d) + 0.5) * d; Z < z + rz; Z += d) for (let X = (Math.floor((x - rx) / d) + 0.5) * d; X < x + rx; X += d) {
      const p = ((X - x) * dx + (Z - z) * dz) / l, r0 = ((Z - z) * dx - (X - x) * dz) / w, r = p * p + r0 * r0; if (r > 6.25) continue;
      T[(Math.floor(Z / this.e) & M) * N + (Math.floor(X / this.e) & M)] += Math.exp(-r) * (zero ? 1 - r : 1) * a * q;
    }
  }
  step(x, z, dt, stamps, n) {
    this._window(x, z); const [tc, ts, tw] = this._table(dt),  { a, b, h, v, solid } = this, m0 = dt * 90;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { // the window's absorbing border, and mirror images inside land
      const c = j * N + i, l = this._local(i, j), f = Math.max(Math.abs(l[0]), Math.abs(l[1])) / this.W; let H = h[c], V = v[c];
      if (this.land && solid[c]) { H = V = 0; for (let q = 0; q < 4; q++) { const o = ((j + (q === 2) - (q === 3)) & M) * N + ((i + (q === 0) - (q === 1)) & M); if (!solid[o]) { H = h[o] * 0.5; V = v[o] * 0.5; break; } } }
      let m = f > 0.492 ? 0 : 1; if (m && f > 0.4) { let s = Math.min(1, (f - 0.4) / 0.08); s = s * s * (3 - 2 * s); m = Math.pow(1 - 0.25 * s, m0); } a[c] = H > 12 ? 12 : H < -12 ? -12 : H * m || 0; b[c] = V > 25 ? 25 : V < -25 ? -25 : V * m || 0;
    }
    h.set(a); v.set(b); for (let i = 0; i < n; i++) this._stamp(stamps, i * 8); a.set(h); b.set(v); this._fft(-1);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const p = j * N + i, q = ((N - j) & M) * N + ((N - i) & M); if (q < p) continue;
      const hr = 0.5 * (a[p] + a[q]), hi = 0.5 * (b[p] - b[q]), vr = 0.5 * (b[p] + b[q]), vi = 0.5 * (a[q] - a[p]), c = tc[p], s = ts[p], sw = tw[p];
      const Hr = hr * c + vr * s, Hi = hi * c + vi * s, Vr = vr * c - hr * sw, Vi = vi * c - hi * sw; h[p] = Hr - Vi; v[p] = Hi + Vr; h[q] = Hr + Vi; v[q] = Vr - Hi;
    }
    a.set(h); b.set(v); this._fft(1); h.set(a); v.set(b);
  }
  copy(d) { const { h, v } = this; for (let i = 0; i < N * N; i++) { d[i * 2] = h[i]; d[i * 2 + 1] = v[i]; } return d; }
}
const _l = [0, 0];
if (typeof WorkerGlobalScope !== 'undefined') { let F = null; onmessage = e => {
  const m = e.data; if (m.W) { F = new WakeField(m.W); return; } if ('terrain' in m) { F.terrain = m.terrain; F.x = NaN; return; }
  if (m.patch) { const p = m.patch, T = F.terrain; if (T) for (let j = 0; j < p.h; j++) for (let i = 0; i < p.w; i++) T.data[((p.y + j) * T.w + p.x + i) * T.stride] = p.d[j * p.w + i]; F.x = NaN; return; }
  if (m.clear) F.clear(); F.step(m.x, m.z, m.dt, m.s, m.n); F.copy(m.d); m.s && postMessage({ d: m.d, s: m.s, t: m.t, x: m.x, z: m.z, ep: m.ep }, [m.d.buffer, m.s.buffer]);
}; }
