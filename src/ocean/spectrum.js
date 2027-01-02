// Wave spectrum and the CPU mirror of the GPU ocean. No three.js import: runs in node too.
// Four cascades with disjoint wavenumber bands. The CPU transforms cascades 0 and 1 completely
// (every wave longer than CUT[1] metres) on the same grid and with the same bilinear filter as the GPU.
export const N = 256;
export const G = 9.81;
export const LENGTHS = [911, 193, 37.3, 7.1];       // tile size, metres (incommensurate)
export const CUTS = [24, 4.2, 0.75, 0.0565];        // shortest wavelength in each cascade
export const LOOP = 1200;                           // s; every frequency is a multiple of 2*pi/LOOP so time can be wrapped
export const W0 = 2 * Math.PI / LOOP;
const TAU = Math.PI * 2;

export function omegaOf(k) {
  const w = Math.sqrt(G * k + 7.3e-5 * k * k * k);
  return Math.max(1, Math.round(w / W0)) * W0;
}

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function lgamma(x) { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (let j = 0; j < 6; j++) s += c[j] / ++y; return -t + Math.log(2.5066282746310005 * s / x); }
const sstep = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

/** Depth attenuation per cascade; d = still-water depth in metres. Same formula in shaders.js. */
export function depthGain(d, out) {
  if (d <= 0) { out[0] = out[1] = 0; return out; } const a = 0.07 * d, b = 0.45 * d;
  out[0] = a > 22 ? 1 : Math.tanh(a); out[1] = b > 22 ? 1 : Math.tanh(b); return out; // beyond 22 it is 1 to the last bit
}

export class Spectrum {
  constructor(seed = 1912) {
    // Mode lists: only modes inside each cascade's band. Gaussians are drawn once so weather changes keep the wave phases.
    const rnd = mulberry(seed);
    this.modes = LENGTHS.map((L, c) => {
      const dk = TAU / L, kMin = c ? TAU / CUTS[c - 1] : 0, kMax = TAU / CUTS[c], idx = [];
      for (let m = 0; m < N; m++) for (let n = 0; n < N; n++) {
        const a = n < N / 2 ? n : n - N, b = m < N / 2 ? m : m - N;
        if (a === -N / 2 || b === -N / 2) continue;
        const k = Math.hypot(a, b) * dk; if (k <= 1e-6 || k <= kMin || k > kMax) continue;
        idx.push(n, m, a, b);
      }
      const cnt = idx.length / 4, o = { cnt, n: new Uint16Array(cnt), m: new Uint16Array(cnt), k: new Float32Array(cnt), w: new Float64Array(cnt), th: new Float32Array(cnt), gr: new Float32Array(cnt), gi: new Float32Array(cnt), dk };
      for (let i = 0; i < cnt; i++) {
        const a = idx[i * 4 + 2], b = idx[i * 4 + 3], k = Math.hypot(a, b) * dk;
        o.n[i] = idx[i * 4]; o.m[i] = idx[i * 4 + 1]; o.k[i] = k; o.w[i] = omegaOf(k); o.th[i] = Math.atan2(b, a);
        const r = Math.sqrt(-2 * Math.log(1 - rnd())), p = TAU * rnd(); o.gr[i] = r * Math.cos(p); o.gi[i] = r * Math.sin(p);
      }
      return o;
    });
    this.b0 = LENGTHS.map(() => new Float32Array(N * N * 2)); // being built
    // GPU upload: 2x2 atlas, texel = (h0(k), conj(h0(-k)))
    this.atlas = new Float32Array(4 * N * N * 4);
    this.bmss = [0, 0, 0, 0]; this.windDir = 0; this.wind = 0;
    this._d = new Float32Array(1025);
  }

  /** Significant wave height the sea reaches at a given wind (a lively, young sea; 10+ m in a storm). */
  static hsOf(U) { const T = [0, 0.03, 1, 0.1, 3, 0.34, 5, 0.68, 7, 1.12, 10, 1.95, 15, 3.8, 20, 6.3, 25, 9.2, 30, 12, 34, 14]; let i = 0; while (i < T.length - 4 && U > T[i + 2]) i += 2; return T[i + 1] + (T[i + 3] - T[i + 1]) * Math.min(1, (U - T[i]) / (T[i + 2] - T[i])); }
  prepare(wind, dir, chop) {
    const U = Math.min(34, Math.max(0.8, wind)); this.wind = U; this.windDir = dir; this.sMax = 9.8; this.alpha = 1;
    const Hs = Spectrum.hsOf(U), steep = 0.046 + 0.010 * sstep(4, 12, U) - 0.010 * sstep(16, 30, U); this.wp = Math.max(0.47, TAU / Math.sqrt(TAU * Math.max(Hs, 0.12) / (G * steep)));
    { let m = 0; for (let w = this.wp * 0.4; w < this.wp * 6; w += this.wp * 0.02) m += this._jon(w) * this.wp * 0.02; this.alpha = Hs * Hs / 16 / m; }
    // swell: always a little, grows with the wind, crosses the wind sea at an angle
    this.swHs = 0.22 + 0.9 * sstep(4, 20, U); this.swWp = 0.84 - 0.24 * sstep(8, 25, U); this.swDir = dir + 0.6;
    const m0 = 0.3125 * this.swHs * this.swHs, g = 5; this.swA = m0 / (0.65 * Math.pow(g, 0.803) + 0.135) * 1.0; // Goda-style normalisation, close enough
    // match the total mean square slope to Cox & Munk by scaling the short waves
    let low = 0, high = 0; const step = 0.02;
    for (let lk = Math.log(0.01); lk < Math.log(TAU / CUTS[3]); lk += step) {
      const k = Math.exp(lk), w = Math.sqrt(G * k + 7.3e-5 * k * k * k), dwdk = (G + 2.19e-4 * k * k) / (2 * w), s = this._jon(w) * dwdk * k * k * k * step, r = sstep(0.8, 3, k);
      high += s * r; low += s * (1 - r);
    }
    const target = 0.0028 + 0.0050 * U; this.gain = Math.min(3, Math.max(0.12, (target - low) / Math.max(high, 1e-6)));
    this.gain *= 0.12 + 0.88 * sstep(0.5, 4.5, wind);
    // directional normalisation for cos^2s, table over s in 0..16
    for (let i = 0; i <= 1024; i++) { const s = i / 64; this._d[i] = Math.exp((2 * s - 1) * Math.LN2 + 2 * lgamma(s + 1) - lgamma(2 * s + 1)) / Math.PI; }
    this.chop = chop;
  }
  _jon(w) {
    const r = w / this.wp; if (r < 0.3) return 0; const sg = r <= 1 ? 0.07 : 0.09, e = Math.exp(-(r - 1) * (r - 1) / (2 * sg * sg));
    return this.alpha * G * G / (w * w * w * w * w) * Math.exp(-1.25 / (r * r * r * r)) * Math.pow(3.3, e);
  }
  _swell(w) { const r = w / this.swWp; if (r < 0.4 || r > 2.5) return 0; const sg = r <= 1 ? 0.07 : 0.09, e = Math.exp(-(r - 1) * (r - 1) / (2 * sg * sg)); return this.swA / this.swWp * 5 * Math.pow(r, -5) * Math.exp(-1.25 / (r * r * r * r)) * Math.pow(5, e) * 0.25; }

  /** Fill cascade c from the prepared parameters. */
  build(c) {
    const o = this.modes[c], h0 = this.b0[c], dk2 = o.dk * o.dk, D = this._d; let mss = 0, m0 = 0;
    for (let i = 0; i < o.cnt; i++) {
      const k = o.k[i], w = Math.sqrt(G * k + 7.3e-5 * k * k * k), dwdk = (G + 2.19e-4 * k * k) / (2 * w), r = w / this.wp;
      const s = Math.min(16, Math.max(0.9, r < 1 ? 6.97 * Math.pow(r, 4.06) : this.sMax * Math.pow(r, -1.7)));
      const c2 = 0.5 + 0.5 * Math.cos(o.th[i] - this.windDir);
      let S = this._jon(w) * D[(s * 64) | 0] * Math.pow(c2, s) * (1 + (this.gain - 1) * sstep(0.8, 3, k));
      const cs = 0.5 + 0.5 * Math.cos(o.th[i] - this.swDir);
      if (w < this.swWp * 2.5) S += this._swell(w) * D[12 * 64] * Math.pow(cs, 12);
      const P = S * dwdk / k * dk2, a = 0.5 * Math.sqrt(P), j = (o.m[i] * N + o.n[i]) * 2;
      h0[j] = o.gr[i] * a; h0[j + 1] = o.gi[i] * a; mss += P * k * k; m0 += P;
    }
    this.bmss[c] = mss; this['m0' + c] = m0;
    const ox = (c & 1) * N, oy = (c >> 1) * N, A = this.atlas;
    for (let i = 0; i < o.cnt; i++) {
      const n = o.n[i], m = o.m[i], j = (m * N + n) * 2, q = (((N - m) % N) * N + (N - n) % N) * 2, t = ((oy + m) * 2 * N + ox + n) * 4;
      A[t] = h0[j]; A[t + 1] = h0[j + 1]; A[t + 2] = h0[q]; A[t + 3] = -h0[q + 1];
    }
  }
  /** Everything one weather state consists of; the arrays are detached from this object. */
  take() {
    const o = { wind: this.wind, windDir: this.windDir, h0: [this.b0[0], this.b0[1]], atlas: this.atlas, mss: this.bmss.slice(), m0: [this.m00, this.m01, this.m02, this.m03] }; o.hs = 4 * Math.sqrt(o.m0[0] + o.m0[1] + o.m0[2] + o.m0[3]);
    this.b0 = LENGTHS.map(() => new Float32Array(N * N * 2)); this.atlas = new Float32Array(4 * N * N * 4); return o;
  }
  make(wind, dir, chop) { this.prepare(wind, dir, chop); for (let c = 0; c < 4; c++) this.build(c); return this.take(); }
}

// ---- inverse FFT, radix-4 Stockham, vectorised over the second axis (cache friendly) ----
const TW = new Float64Array(N * 2); for (let i = 0; i < N; i++) { TW[2 * i] = Math.cos(TAU * i / N); TW[2 * i + 1] = Math.sin(TAU * i / N); }
function stage(sr, si, dr, di, cols, Ns) { // rows = N; sign +
  const q = N >> 2, st = N / (Ns * 4);
  for (let j = 0; j < q; j++) {
    const jm = j % Ns, o = ((j / Ns) | 0) * Ns * 4 + jm, t = jm * st;
    const w1r = TW[2 * t], w1i = TW[2 * t + 1], w2r = TW[4 * t], w2i = TW[4 * t + 1], w3r = TW[6 * t], w3i = TW[6 * t + 1];
    let a = j * cols, b = a + q * cols, c = b + q * cols, d = c + q * cols, A = o * cols, B = A + Ns * cols, C = B + Ns * cols, D = C + Ns * cols;
    for (let x = 0; x < cols; x++, a++, b++, c++, d++, A++, B++, C++, D++) {
      const ar = sr[a], ai = si[a], br = sr[b] * w1r - si[b] * w1i, bi = sr[b] * w1i + si[b] * w1r, cr = sr[c] * w2r - si[c] * w2i, ci = sr[c] * w2i + si[c] * w2r, er = sr[d] * w3r - si[d] * w3i, ei = sr[d] * w3i + si[d] * w3r;
      const pr = ar + cr, pi = ai + ci, mr = ar - cr, mi = ai - ci, qr = br + er, qi = bi + ei, nr = br - er, ni = bi - ei;
      dr[A] = pr + qr; di[A] = pi + qi; dr[B] = mr - ni; di[B] = mi + nr; dr[C] = pr - qr; di[C] = pi - qi; dr[D] = mr + ni; di[D] = mi - nr;
    }
  }
}

const M = [Math.floor(LENGTHS[0] / CUTS[0]) + 1, Math.floor(LENGTHS[1] / CUTS[1]) + 1], MM = Math.max(M[0], M[1]), COLS = 2 * MM + 1;
export const KEY_DT = 0.1;   // s between CPU key frames; heights are interpolated linearly (error (w dt)^2/8)

export class OceanCPU {
  constructor(spectrum) {
    this.sp = spectrum; this.t = 0; const z0 = [new Float32Array(N * N * 2), new Float32Array(N * N * 2)]; this.h0A = z0; this.h0B = z0; this.b0t = -1e9; this.bT = 1; // spectrum blend A -> B over wave time b0t .. b0t+bT
    // look-up time controls, same numbers as the GPU uniforms: tile coordinates = x*inv + off, height gain, horizontal gain, crest sharpening, group phases
    this.inv = [1 / LENGTHS[0], 1 / LENGTHS[1]]; this.off = [0, 0, 0, 0]; this.gain = [1, 1]; this.lam = [1, 1]; this.sharp = 0; this.gp = [0, 0]; this.waves = null; this.rip = null; this._v = [0, 0, 0];
    const g = () => [new Float32Array(N * N * 4), new Float32Array(N * N * 4)];
    this.a = g(); this.b = g(); this.next = g(); this.f = 0; this.tA = -1; this.jobT = 0;
    this.small = [0, 1].map(() => [new Float32Array(N * COLS), new Float32Array(N * COLS)]);
    this.big = [0, 1].map(() => [new Float32Array(N * N), new Float32Array(N * N)]);
    // half-plane mode lists
    this.lists = [0, 1].map(c => { const o = spectrum.modes[c], l = []; for (let i = 0; i < o.cnt; i++) { const a = o.n[i] < 128 ? o.n[i] : o.n[i] - N, b = o.m[i] < 128 ? o.m[i] : o.m[i] - N; if (a > 0 || (a === 0 && b > 0)) l.push(i); } return Int32Array.from(l); });
    this.UNITS = 3 * 11; this.unit = 0; this.ready = false;
    this.terrain = null; this._g = [1, 1]; this._gd = NaN; /* the depth _g was worked out for */ this._p = [0, 0, 0]; this._q = [0, 0, 0]; this._e = [0, 0, 0]; this.surf = 0; this.time = 0; this.rate = 1; this._d = 1e4; this._E = 1;
  }
  // One key frame = three packed complex transforms: h0+iDx0, h1+iDx1, Dz0+iDz1; each split in 11 small units.
  _work(u) {
    const f = (u / 11) | 0, s = u % 11, S = this.small, B = this.big;
    if (s === 0) { S[0][0].fill(0); S[0][1].fill(0); if (f === 2) { this._fill(0, 2); this._fill(1, 3); } else this._fill(f, 1); }
    else if (s <= 4) { const p = (s - 1) & 1; stage(S[p][0], S[p][1], S[1 - p][0], S[1 - p][1], COLS, 4 ** (s - 1)); }
    else if (s === 5) { // transpose into sparse rows
      const [r, i] = S[0], [R, I] = B[0]; R.fill(0); I.fill(0);
      for (let c = 0; c < COLS; c++) { const row = ((c - MM + N) % N) * N; for (let z = 0; z < N; z++) { R[row + z] = r[z * COLS + c]; I[row + z] = i[z * COLS + c]; } }
    } else if (s <= 9) { const p = (s - 6) & 1; stage(B[p][0], B[p][1], B[1 - p][0], B[1 - p][1], N, 4 ** (s - 6)); }
    else { const [r, i] = B[0], n = this.next, e = N * N; if (f < 2) { const o = n[f]; for (let j = 0; j < e; j++) { o[4 * j] = r[j]; o[4 * j + 1] = i[j]; } } else { const o = n[0], p = n[1]; for (let j = 0; j < e; j++) { o[4 * j + 2] = r[j]; p[4 * j + 2] = i[j]; } } }
  }
  _fill(c, mode) { // mode 1: h + i*Dx ; 2: Dz ; 3: i*Dz
    const o = this.sp.modes[c], hA = this.h0A[c], hB = this.h0B[c], l = this.lists[c], [R, I] = this.small[0], t = ((this.jobT % LOOP) + LOOP) % LOOP, mx = Math.min(1, Math.max(0, (this.jobT - this.b0t) / this.bT)), mA = 1 - mx;
    for (let q = 0; q < l.length; q++) {
      const i = l[q], n = o.n[i], m = o.m[i], j = (m * N + n) * 2, jj = (((N - m) % N) * N + (N - n) % N) * 2, ph = o.w[i] * t, cs = Math.cos(ph), sn = Math.sin(ph);
      // h = h0(k) e^{-iwt} + conj(h0(-k)) e^{iwt}
      const p = hA[j] * mA + hB[j] * mx, r = hA[j + 1] * mA + hB[j + 1] * mx, u = hA[jj] * mA + hB[jj] * mx, v = -(hA[jj + 1] * mA + hB[jj + 1] * mx);
      const hr = p * cs + r * sn + u * cs - v * sn, hi = r * cs - p * sn + v * cs + u * sn;
      const a = n < 128 ? n : n - N, b = m < 128 ? m : m - N, inv = 1 / Math.hypot(a, b);
      const kk = (mode === 1 ? a : b) * inv, dr = -hi * kk, di = hr * kk;   // D = i k/|k| h (gain applied at look-up)
      const s1 = m * COLS + a + MM, s2 = ((N - m) % N) * COLS - a + MM;
      if (mode === 1) { R[s1] += hr - di; I[s1] += hi + dr; R[s2] += hr + di; I[s2] += -hi + dr; }
      else if (mode === 2) { R[s1] += dr; I[s1] += di; R[s2] += dr; I[s2] -= di; }
      else { R[s1] -= di; I[s1] += dr; R[s2] += di; I[s2] += dr; }
    }
  }
  _key(t) { this.jobT = t; for (let u = 0; u < this.UNITS; u++) this._work(u); const x = this.b; this.b = this.next; this.next = x; }
  reset(t) { // synchronous, two keys
    this.tA = Math.floor(t / KEY_DT) * KEY_DT; this._key(this.tA); const x = this.a; this.a = this.b; this.b = x; this._key(this.tA + KEY_DT);
    this.jobT = this.tA + 2 * KEY_DT; this.unit = 0; this.ready = true; this._lerp(t);
  }
  /** Move key-frame transforms to a worker (browser only). Keys are made well ahead; if they are late all the same, the last two are carried on a little, never computed in the frame. */
  startWorker(seed) {
    try { const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); this.pool = [0, 1, 2, 3].map(() => [new Float32Array(N * N * 4), new Float32Array(N * N * 4)]); this.q = []; this.ep = 0; this.late = 0; this.skip = 0; this.exact = false; // exact: tests that step many frames in one go compute late keys at once
      w.onmessage = e => { const m = e.data; if (m.id === this.ep) this.q.push(m.b); else this.pool.push(m.b); if (this.worker) this._ask(); };
      w.onerror = () => { this.worker = null; this.jobT = this.tA + 2 * KEY_DT; this.unit = 0; }; w.postMessage({ seed }); this.worker = w; } catch { this.worker = null; }
  }
  /** Fade from the current spectrum to a new one; t0 may lie in the past to switch at once (call reset after that). */
  blendTo(h0, t0, T) { this.h0A = this.h0B; this.h0B = h0; this.b0t = t0; this.bT = T; if (this.worker) this.worker.postMessage({ h0, b0t: t0, bT: T }); }
  _ask() { while (this.pool.length && this.askT < (this.skip || this.tA) + 5.5 * KEY_DT) { const b = this.pool.pop(); this.worker.postMessage({ id: this.ep, t: this.askT, b }, [b[0].buffer, b[1].buffer]); this.askT += KEY_DT; } }
  _restart(t) { this.resets = (this.resets | 0) + 1; this.reset(t); if (this.worker) { this.ep++; this.skip = 0; this.pool.push(...this.q); this.q.length = 0; this.askT = this.tA + 2 * KEY_DT; this._ask(); } }
  update(t) {
    const W = this.worker;
    if (!this.ready || t < this.tA - 1e-6 || (!W && t > this.tA + 4 * KEY_DT)) { this._restart(t); return; }
    if (W && this.skip) { if (this.q.length < 2) { this._lerp(t); return; } this.pool.push(this.a, this.b); this.a = this.q.shift(); this.b = this.q.shift(); this.tA = this.skip; this.skip = 0; this._ask(); }
    if (W && t > this.tA + 2.5 * KEY_DT + this.q.length * KEY_DT) { // far behind (a stall, a starved worker): start again a little ahead of now, and hold the last surface until it arrives; the frame never waits
      if (this.exact) { this._restart(t); return; } this.behind = (this.behind | 0) + 1; this.ep++; this.pool.push(...this.q); this.q.length = 0; this.skip = this.askT = Math.floor(t / KEY_DT) * KEY_DT; this._ask(); this._lerp(t); return;
    }
    while (t >= this.tA + KEY_DT) {
      if (W) { if (!this.q.length) { if (this.exact) { this._restart(t); return; } this.late++; break; } const x = this.a; this.a = this.b; this.b = this.q.shift(); this.pool.push(x); this.tA += KEY_DT; this._ask(); continue; }
      while (this.unit < this.UNITS) this._work(this.unit++); const x = this.a; this.a = this.b; this.b = this.next; this.next = x; this.tA += KEY_DT; this.jobT = this.tA + 2 * KEY_DT; this.unit = 0;
    }
    if (!W) { const want = Math.min(this.UNITS, Math.ceil((t - this.tA) / KEY_DT * this.UNITS + 1)); while (this.unit < want) this._work(this.unit++); }
    this._lerp(t);
  }
  _lerp(t) { this.t = t; this.f = Math.min(2.5, Math.max(0, (t - this.tA) / KEY_DT)); } // key frames are blended at look-up: only a few thousand of the 131072 nodes are ever read
  setTerrain(data, w, h, stride, info) { this.terrain = data ? { data, w, h, stride, ...info } : null; }
  depthAt(x, z) {
    const T = this.terrain; if (!T) return 1e4;
    let u = (x - T.originX) / T.size * T.w - 0.5, v = (z - T.originZ) / T.size * T.h - 0.5;
    u = u < 0 ? 0 : u > T.w - 1.001 ? T.w - 1.001 : u; v = v < 0 ? 0 : v > T.h - 1.001 ? T.h - 1.001 : v;
    const i = u | 0, j = v | 0, a = u - i, b = v - j, s = T.stride, k = (j * T.w + i) * s, l = k + T.w * s, D = T.data;
    return -(((D[k] * (1 - a) + D[k + s] * a) * (1 - b) + (D[l] * (1 - a) + D[l + s] * a) * b) * T.scale + T.bias);
  }
  _surf(d, x, z) { // shoaling breakers, same formula as surfH() in shaders.js
    const gx = (this.depthAt(x + 4, z) - this.depthAt(x - 4, z)) * 0.125, gz = (this.depthAt(x, z + 4) - this.depthAt(x, z - 4)) * 0.125, gate = sstep(0.006, 0.02, Math.hypot(gx, gz)); if (!gate) return 0;
    const c = 0.5 + 0.5 * Math.cos(14.3 * Math.sqrt(d) + 0.8976 * this.time + 1.6 * Math.sin(x * 0.021 + z * 0.013) + 1.1 * Math.sin(z * 0.037 - x * 0.009));
    return gate * this.surf * sstep(0, 0.45, d) * (1 - sstep(1, 2.6, d)) * (c * c * c - 0.31);
  }
  _grid(set, c, x, z, g, out) {
    const s = this.inv[c] * N; let u = x * s + this.off[2 * c] * N, v = z * s + this.off[2 * c + 1] * N; const fu = Math.floor(u), fv = Math.floor(v); u -= fu; v -= fv;
    const i = (fu & 255) << 8, i1 = ((fu + 1) & 255) << 8, j = fv & 255, j1 = (fv + 1) & 255, D = set[c]; g *= this.gain[c]; const l = g * this.lam[c];
    const a = (i | j) << 2, b = (i1 | j) << 2, e = (i | j1) << 2, d = (i1 | j1) << 2, wa = (1 - u) * (1 - v), wb = u * (1 - v), we = (1 - u) * v, wd = u * v;
    out[0] += (D[a] * wa + D[b] * wb + D[e] * we + D[d] * wd) * g; out[1] += (D[a + 1] * wa + D[b + 1] * wb + D[e + 1] * we + D[d + 1] * wd) * l; out[2] += (D[a + 2] * wa + D[b + 2] * wb + D[e + 2] * we + D[d + 2] * wd) * l;
  }
  _now(c, x, z, g, out) { // the same, blended between the two key frames
    const s = this.inv[c] * N; let u = x * s + this.off[2 * c] * N, v = z * s + this.off[2 * c + 1] * N; const fu = Math.floor(u), fv = Math.floor(v); u -= fu; v -= fv;
    const i = (fu & 255) << 8, i1 = ((fu + 1) & 255) << 8, j = fv & 255, j1 = (fv + 1) & 255, A = this.a[c], B = this.b[c], f = this.f, F = 1 - f; g *= this.gain[c]; const l = g * this.lam[c];
    const a = (i | j) << 2, b = (i1 | j) << 2, e = (i | j1) << 2, d = (i1 | j1) << 2, wa = (1 - u) * (1 - v), wb = u * (1 - v), we = (1 - u) * v, wd = u * v;
    out[0] += ((A[a] * wa + A[b] * wb + A[e] * we + A[d] * wd) * F + (B[a] * wa + B[b] * wb + B[e] * we + B[d] * wd) * f) * g;
    out[1] += ((A[a + 1] * wa + A[b + 1] * wb + A[e + 1] * we + A[d + 1] * wd) * F + (B[a + 1] * wa + B[b + 1] * wb + B[e + 1] * we + B[d + 1] * wd) * f) * l;
    out[2] += ((A[a + 2] * wa + A[b + 2] * wb + A[e + 2] * we + A[d + 2] * wd) * F + (B[a + 2] * wa + B[b + 2] * wb + B[e + 2] * we + B[d + 2] * wd) * f) * l;
  }
  /** Slow large-scale variation of the wave height (sets of bigger waves, calmer patches) times the Flatten tool. */
  groupAt(x, z) { let e = 1 + 0.17 * Math.sin(0.0047 * x + 0.0031 * z - this.gp[0]) + 0.17 * Math.sin(-0.0029 * x + 0.0056 * z + this.gp[1]); if (this.waves && this.waves.calm) e *= this.waves.calmAt(x, z); return e; }
  /** displacement (h, Dx, Dz) of the weather sea at an undisplaced point; E = groupAt */
  disp(x, z, out, set = null, E = 1) {
    out[0] = out[1] = out[2] = 0; let g0 = E, g1 = E, d = 1e4;
    if (this.terrain) { d = this.depthAt(x, z); if (d !== this._gd) { depthGain(d, this._g); this._gd = d; } g0 *= this._g[0]; g1 *= this._g[1]; if (this._g[1] === 0) { this._d = d; return out; } } this._d = d;
    if (set) { this._grid(set, 0, x, z, g0, out); this._grid(set, 1, x, z, g1, out); } else { this._now(0, x, z, g0, out); this._now(1, x, z, g1, out); } out[0] += this.sharp * out[0] * out[0];
    if (d < 2.6 && !set) out[0] += this._surf(d, x, z); return out;
  }
  /** Which undisplaced point has come to (x, z), and how high it stands. Begins at what was found close by a moment ago (place and slope, 2 m cells) and makes a Newton step with the slopes of the
   *  table squares it has read anyway, so one look or two are enough. The memory only gives the start: how good the answer is depends on the rest that is left. Steep water goes the long way (_slow). */
  _solve(x, z) {
    const M = this._mem ||= new Float64Array(4096 * 9).fill(1e9), h0 = (Math.imul(Math.floor(x * .5), 73856093) ^ Math.imul(Math.floor(z * .5), 19349663)), m0 = ((h0 ^ h0 >>> 13) & 4095) * 9, T = this.terrain;
    const E = this._E = this.groupAt(x, z), S = this.inv, O = this.off, s0 = S[0] * N, s1 = S[1] * N, o0 = O[0] * N, o1 = O[1] * N, o2 = O[2] * N, o3 = O[3] * N, A0 = this.a[0], B0 = this.b[0], A1 = this.a[1], B1 = this.b[1], f = this.f, F = 1 - f, G0 = this.gain[0], G1 = this.gain[1], L0 = this.lam[0], L1 = this.lam[1], K = this._g;
    let a = x, b = z, g0 = E * G0, g1 = E * G1, d = 1e4; { const u = x - M[m0], v = z - M[m0 + 1], t = this.t - M[m0 + 2]; if (u < 3 && u > -3 && v < 3 && v > -3 && t < .5 && t > -.5) { a -= M[m0 + 3] + M[m0 + 5] * u + M[m0 + 6] * v; b -= M[m0 + 4] + M[m0 + 7] * u + M[m0 + 8] * v; } }
    for (let i = 0; i < 4; i++) {
      if (T) { d = this.depthAt(a, b); if (d < 8) return this._slow(x, z); if (d !== this._gd) { depthGain(d, K); this._gd = d; } g0 = E * K[0] * G0; g1 = E * K[1] * G1; }
      let u = a * s0 + o0, v = b * s0 + o1, m = Math.floor(u), n = Math.floor(v), q, r, k, l, p, w; u -= m; v -= n; q = (m & 255) << 8; r = ((m + 1) & 255) << 8; k = n & 255; l = (n + 1) & 255; const i0 = (q | k) << 2, i1 = (r | k) << 2, i2 = (q | l) << 2, i3 = (r | l) << 2, l0 = g0 * L0, l1 = g1 * L1, u0 = u, v0 = v;
      p = A0[i0] * F + B0[i0] * f; q = A0[i1] * F + B0[i1] * f - p; r = A0[i2] * F + B0[i2] * f; w = A0[i3] * F + B0[i3] * f - r - q; r -= p; let H = (p + q * u + (r + w * u) * v) * g0, Hx = (q + w * v) * g0 * s0, Hz = (r + w * u) * g0 * s0;
      p = A0[i0 + 1] * F + B0[i0 + 1] * f; q = A0[i1 + 1] * F + B0[i1 + 1] * f - p; r = A0[i2 + 1] * F + B0[i2 + 1] * f; w = A0[i3 + 1] * F + B0[i3 + 1] * f - r - q; r -= p; let X = (p + q * u + (r + w * u) * v) * l0, Xx = (q + w * v) * l0 * s0, Xz = (r + w * u) * l0 * s0;
      p = A0[i0 + 2] * F + B0[i0 + 2] * f; q = A0[i1 + 2] * F + B0[i1 + 2] * f - p; r = A0[i2 + 2] * F + B0[i2 + 2] * f; w = A0[i3 + 2] * F + B0[i3 + 2] * f - r - q; r -= p; let Z = (p + q * u + (r + w * u) * v) * l0, Zx = (q + w * v) * l0 * s0, Zz = (r + w * u) * l0 * s0;
      u = a * s1 + o2; v = b * s1 + o3; m = Math.floor(u); n = Math.floor(v); u -= m; v -= n; q = (m & 255) << 8; r = ((m + 1) & 255) << 8; k = n & 255; l = (n + 1) & 255; const j0 = (q | k) << 2, j1 = (r | k) << 2, j2 = (q | l) << 2, j3 = (r | l) << 2;
      p = A1[j0] * F + B1[j0] * f; q = A1[j1] * F + B1[j1] * f - p; r = A1[j2] * F + B1[j2] * f; w = A1[j3] * F + B1[j3] * f - r - q; r -= p; H += (p + q * u + (r + w * u) * v) * g1; Hx += (q + w * v) * g1 * s1; Hz += (r + w * u) * g1 * s1;
      p = A1[j0 + 1] * F + B1[j0 + 1] * f; q = A1[j1 + 1] * F + B1[j1 + 1] * f - p; r = A1[j2 + 1] * F + B1[j2 + 1] * f; w = A1[j3 + 1] * F + B1[j3 + 1] * f - r - q; r -= p; X += (p + q * u + (r + w * u) * v) * l1; Xx += (q + w * v) * l1 * s1; Xz += (r + w * u) * l1 * s1;
      p = A1[j0 + 2] * F + B1[j0 + 2] * f; q = A1[j1 + 2] * F + B1[j1 + 2] * f - p; r = A1[j2 + 2] * F + B1[j2 + 2] * f; w = A1[j3 + 2] * F + B1[j3 + 2] * f - r - q; r -= p; Z += (p + q * u + (r + w * u) * v) * l1; Zx += (q + w * v) * l1 * s1; Zz += (r + w * u) * l1 * s1;
      const xx = 1 + Xx, zz = 1 + Zz, det = xx * zz - Xz * Zx; if (!(det > .45)) return this._slow(x, z); const rx = x - X - a, rz = z - Z - b, c = 1 / det, da = (zz * rx - Xz * rz) * c, db = (xx * rz - Zx * rx) * c, e = da * da + db * db; a += da; b += db; if (e > 25e-6) { if (e > 4e-3) continue; /* inside its squares the table is all but flat and the step is right; over an edge it is not */ const c0 = u0 + da * s0, c1 = v0 + db * s0, c2 = u + da * s1, c3 = v + db * s1; if (c0 < 0 || c0 > 1 || c1 < 0 || c1 > 1 || c2 < 0 || c2 > 1 || c3 < 0 || c3 > 1) continue; }
      H += Hx * da + Hz * db; H += this.sharp * H * H; const o = this._p; o[0] = H; o[1] = x - a; o[2] = z - b; this._d = d; this._x0 = a; this._z0 = b;
      M[m0] = x; M[m0 + 1] = z; M[m0 + 2] = this.t; M[m0 + 3] = o[1]; M[m0 + 4] = o[2]; M[m0 + 5] = 1 - zz * c; M[m0 + 6] = Xz * c; M[m0 + 7] = Zx * c; M[m0 + 8] = 1 - xx * c; return o; }
    return this._slow(x, z);
  }
  _slow(x, z) { // fixed point: x0 + D(x0) = x. The two look-ups are written out here (same sums as _now and disp, in the same order): the way across in every round, the height only once, at the end
    const p = this._p, E = this._E = this.groupAt(x, z), T = this.terrain, S = this.inv, O = this.off, s0 = S[0] * N, s1 = S[1] * N, o0 = O[0] * N, o1 = O[1] * N, o2 = O[2] * N, o3 = O[3] * N, A0 = this.a[0], B0 = this.b[0], A1 = this.a[1], B1 = this.b[1], f = this.f, F = 1 - f, G0 = this.gain[0], G1 = this.gain[1], L0 = this.lam[0], L1 = this.lam[1], K = this._g;
    let a = x, b = z, ex = 0, ez = 0, g0 = E * G0, g1 = E * G1, d = 1e4, dry = false, i0 = 0, i1 = 0, i2 = 0, i3 = 0, wa = 0, wb = 0, wc = 0, wd = 0, j0 = 0, j1 = 0, j2 = 0, j3 = 0, va = 0, vb = 0, vc = 0, vd = 0, X = 0, Z = 0;
    for (let i = 0; ; i++) { // damped fixed point with a secant step along the residual; one or two rounds are enough in ordinary seas
      if (T) { d = this.depthAt(a, b); if (d !== this._gd) { depthGain(d, K); this._gd = d; } g0 = E * K[0] * G0; g1 = E * K[1] * G1; dry = K[1] === 0; }
      if (dry) X = Z = 0; else {
        let u = a * s0 + o0, v = b * s0 + o1, m = Math.floor(u), n = Math.floor(v), q, r, k, l; u -= m; v -= n; q = (m & 255) << 8; r = ((m + 1) & 255) << 8; k = n & 255; l = (n + 1) & 255; i0 = (q | k) << 2; i1 = (r | k) << 2; i2 = (q | l) << 2; i3 = (r | l) << 2; wa = (1 - u) * (1 - v); wb = u * (1 - v); wc = (1 - u) * v; wd = u * v;
        u = a * s1 + o2; v = b * s1 + o3; m = Math.floor(u); n = Math.floor(v); u -= m; v -= n; q = (m & 255) << 8; r = ((m + 1) & 255) << 8; k = n & 255; l = (n + 1) & 255; j0 = (q | k) << 2; j1 = (r | k) << 2; j2 = (q | l) << 2; j3 = (r | l) << 2; va = (1 - u) * (1 - v); vb = u * (1 - v); vc = (1 - u) * v; vd = u * v; const l0 = g0 * L0, l1 = g1 * L1;
        X = ((A0[i0 + 1] * wa + A0[i1 + 1] * wb + A0[i2 + 1] * wc + A0[i3 + 1] * wd) * F + (B0[i0 + 1] * wa + B0[i1 + 1] * wb + B0[i2 + 1] * wc + B0[i3 + 1] * wd) * f) * l0 + ((A1[j0 + 1] * va + A1[j1 + 1] * vb + A1[j2 + 1] * vc + A1[j3 + 1] * vd) * F + (B1[j0 + 1] * va + B1[j1 + 1] * vb + B1[j2 + 1] * vc + B1[j3 + 1] * vd) * f) * l1;
        Z = ((A0[i0 + 2] * wa + A0[i1 + 2] * wb + A0[i2 + 2] * wc + A0[i3 + 2] * wd) * F + (B0[i0 + 2] * wa + B0[i1 + 2] * wb + B0[i2 + 2] * wc + B0[i3 + 2] * wd) * f) * l0 + ((A1[j0 + 2] * va + A1[j1 + 2] * vb + A1[j2 + 2] * vc + A1[j3 + 2] * vd) * F + (B1[j0 + 2] * va + B1[j1 + 2] * vb + B1[j2 + 2] * vc + B1[j3 + 2] * vd) * f) * l1; }
      if (i === 6) break; const rx = x - X - a, rz = z - Z - b, e = rx * rx + rz * rz; if (e < 4e-5) break; let k = 1; if (i) { const n = ex * ex + ez * ez, q = (rx * ex + rz * ez) / n; k = q > 0.1 ? 1 / (1 - Math.min(q, 0.7)) : q < -0.2 ? 1 / (1 - Math.max(q, -1.5)) : 1; } ex = rx * k; ez = rz * k; a += ex; b += ez; if (k !== 1) { ex = rx; ez = rz; }
    }
    let h = 0; if (!dry) { h = ((A0[i0] * wa + A0[i1] * wb + A0[i2] * wc + A0[i3] * wd) * F + (B0[i0] * wa + B0[i1] * wb + B0[i2] * wc + B0[i3] * wd) * f) * g0 + ((A1[j0] * va + A1[j1] * vb + A1[j2] * vc + A1[j3] * vd) * F + (B1[j0] * va + B1[j1] * vb + B1[j2] * vc + B1[j3] * vd) * f) * g1; h += this.sharp * h * h; if (d < 2.6) h += this._surf(d, a, b); }
    p[0] = h; p[1] = X; p[2] = Z; this._d = d; this._x0 = a; this._z0 = b; return p;
  }
  _extra(x, z) { let y = 0; if (this.waves && this.waves.n) y = this._hx === x && this._hz === z && !this.waves.deps ? this._hy : this.waves.height(x, z, this._d); this._hx = NaN; /* good for one use: sample() asks again without the lean */ if (this.rip) y += this.rip.at(x, z); return y; }
  _ride(x, z) { const w = this.waves; this._hx = NaN; /* the wave sum found on the way is used again by _extra */ if (w && w.leans && w.near(x, z)) { this._hy = w.height(x, z, this.terrain ? this.depthAt(x, z) : 1e4); this._hx = x; this._hz = z; if (w.px || w.pz) return this._solve(x - w.px, z - w.pz); } return this._solve(x, z); } // the weather sea is carried along by a leaning crest
  heightAt(x, z) { const y = this._ride(x, z)[0]; return this.rip || (this.waves && this.waves.n) ? y + this._extra(x, z) : y; }
  sample(x, z, o) {
    o.y = this._ride(x, z)[0]; const a = this._x0, b = this._z0, p = this._p, q = this._q, E = 0.75, c = null, g = this._E, dep = this._d;
    this.disp(a + E, b, p, c, g); this.disp(a - E, b, q, c, g); const ax = 2 * E + p[1] - q[1], ay = p[0] - q[0], az = p[2] - q[2];
    this.disp(a, b + E, p, c, g); this.disp(a, b - E, q, c, g); const bx = p[1] - q[1], by = p[0] - q[0], bz = 2 * E + p[2] - q[2];
    let nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax; const l = 1 / (Math.hypot(nx, ny, nz) || 1);
    if (ny < 0) { nx = 0; ny = 1 / l; nz = 0; }
    o.nx = nx * l; o.ny = ny * l; o.nz = nz * l;
    this.disp(a, b, p, this.b, g); this.disp(a, b, q, this.a, g); const r = this.rate / KEY_DT; o.vx = (p[1] - q[1]) * r; o.vy = (p[0] - q[0]) * r; o.vz = (p[2] - q[2]) * r;
    if (this.rip || (this.waves && this.waves.n)) {
      this._d = dep; const w = this.waves, wn = w && w.n, h0 = this.rip ? this.rip.at(x, z) : 0; let y = 0; if (wn) { y = this._hx === x && this._hz === z && !w.deps ? this._hy : w.height(x, z, dep); this._hx = NaN; } o.y += this.rip ? y + h0 : y;
      if (wn) { this.waves.velocity(x, z, dep, this._v, w.px || w.pz ? NaN : y); y = w.hn; w.noLean = true; } if (this.rip) y += h0; /* now without the lean */ const sx = (this._extra(x + 0.5, z) - y) * 2, sz = (this._extra(x, z + 0.5) - y) * 2, k = 1 / Math.max(o.ny, 0.15); if (wn) w.noLean = false;
      const X = o.nx * k - sx, Z = o.nz * k - sz, m = 1 / Math.sqrt(1 + X * X + Z * Z); o.nx = X * m; o.ny = m; o.nz = Z * m;
      if (wn) { const v = this._v; o.vx += v[0]; o.vy += v[1]; o.vz += v[2]; } if (this.rip) o.vy += this.rip.rate(x, z);
    }
    return o;
  }
}
