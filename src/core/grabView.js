// Shows where a tool acts. Grab: a ring lying on the exact surface point, a glowing handle that stays on it, a beam to where it is being
// pulled, and a load meter. Other tools: a ring at the aim point, at real blast or cut size where there is one.
// Drawn on a 2D overlay after the camera moved: readable at any exposure, at night, in a flash and at any distance.
import * as THREE from 'three';
const v = new THREE.Vector3(), n3 = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), TAU = Math.PI * 2, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const SEA = [79, 209, 224], WARN = [255, 193, 99], BAD = [255, 122, 107], mix = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
const colour = l => l < .5 ? SEA : l < .85 ? mix(SEA, WARN, (l - .5) / .35) : mix(WARN, BAD, clamp((l - .85) / .15, 0, 1)), rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mass = kg => kg >= 1e7 ? Math.round(kg / 1e6).toLocaleString('en-US') + ',000 t' : kg >= 1e5 ? Math.round(kg / 1e3).toLocaleString('en-US') + ' t' : kg >= 1e3 ? (kg / 1e3).toFixed(1) + ' t' : Math.round(kg) + ' kg';
const title = s => s.charAt(0).toUpperCase() + s.slice(1).replace(/([a-z])([A-Z_])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();

export class GrabView {
  constructor(G, tools) {
    this.G = G; this.tools = tools; this.load = 0; this.full = 0; this.t = 0; this.dirty = false; this.w = this.h = 0; this.text = {}; this.held = false; this.grip = [0, 0, 0]; this.aimAt = [0, 0, 0];
    const root = G.hud?.root || document.body, c = this.cv = document.createElement('canvas'); c.className = 'dw-aim'; root.prepend(c); this.g = c.getContext('2d');
    const tag = this.tag = document.createElement('div'); tag.className = 'dw-g dw-load-tag'; tag.hidden = true; tag.innerHTML = '<div><span></span><b></b></div><i></i><small hidden>Too heavy. Raise the strength.</small>'; root.append(tag); [this.tName, this.tVal, this.tBar, this.tMore] = ['span', 'b', 'i', 'small'].map(q => tag.querySelector(q));
  }
  clear() { this.load = this.full = 0; this.held = false; this.tag.hidden = true; this.wipe(); }
  wipe() { if (this.dirty) { this.g.clearRect(0, 0, innerWidth, innerHeight); this.dirty = false; } }
  put(node, key, val) { if (this.text[key] !== val) { if (String(this.text[key]).length !== val.length) this.tw = 0; this.text[key] = val; node.textContent = val; } }
  /** World point -> screen pixels in out[0], out[1]; false when behind the camera. */
  px(x, y, z, out) { v.set(x, y, z).applyMatrix4(this.cam.matrixWorldInverse); const e = this.cam.projectionMatrix.elements; if (v.z > -this.cam.near) return false; out[0] = (v.x * e[0] / -v.z * .5 + .5) * this.w; out[1] = (.5 - v.y * e[5] / -v.z * .5) * this.h; return Number.isFinite(out[0] + out[1]); }
  /** What is held right now -> grip point, target, load and label. Works from the documented `held` fields and falls back to the body matrices. */
  read() {
    const G = this.G, by = this.tools.grabber, H = by ? by.held : G.world.held; if (by && H === undefined) return null; if (!H) return null; const g = this.grip, a = this.aimAt; let kg = 0, name = H.name || '';
    if (H.point) { g[0] = H.point[0]; g[1] = H.point[1]; g[2] = H.point[2]; }
    const V = H.vessel, p = H.prop, l = H.local; if (V) { const b = V.bodies[Number.isInteger(H.body) ? H.body : V.owner[H.voxel]] || V.bodies[0], m = b.matrix; g[0] = m[0] * l[0] + m[4] * l[1] + m[8] * l[2] + m[12]; g[1] = m[1] * l[0] + m[5] * l[1] + m[9] * l[2] + m[13]; g[2] = m[2] * l[0] + m[6] * l[1] + m[10] * l[2] + m[14]; kg = b.mass; if (!name) { const e = G.vessels.find(e => e.vessel === V); name = b.index ? 'Wreckage' : e ? G.hud.vessels?.find(q => q[0] === e.kind)?.[1] || title(e.kind) : 'Ship'; } }
    else if (p) { if (!H.point) for (let i = 0; i < 3; i++) g[i] = (p.pos || p.p)[i] - (l ? l[i] : 0); kg = p.mass || 0; if (!name) name = title(p.name || p.kind || 'Object'); }
    if (H.mass) kg = H.mass; const T = H.target || this.tools.lastTarget || g; a[0] = T[0]; a[1] = T[1]; a[2] = T[2];
    const d = Math.hypot(a[0] - g[0], a[1] - g[1], a[2] - g[2]); return { load: clamp(Number.isFinite(H.load) ? H.load : d / 12, 0, 1), kg, name, d };
  }
  // ring of radius r (metres) around c in the plane with normal n, as a path
  ring(c, n, r, lift = 0) {
    n3.set(n[0], n[1], n[2]); if (!(n3.lengthSq() > .01)) n3.set(0, 1, 0); n3.normalize(); t1.set(Math.abs(n3.y) > .9 ? 1 : 0, Math.abs(n3.y) > .9 ? 0 : 1, 0).cross(n3).normalize(); t2.crossVectors(n3, t1); const g = this.g, q = this.q || (this.q = [0, 0]); let on = false; g.beginPath();
    for (let i = 0; i <= 40; i++) { const a = i / 40 * TAU, s = Math.sin(a) * r, k = Math.cos(a) * r; if (!this.px(c[0] + t1.x * k + t2.x * s + n3.x * lift, c[1] + t1.y * k + t2.y * s + n3.y * lift, c[2] + t1.z * k + t2.z * s + n3.z * lift, q)) { on = false; continue; } on ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); on = true; }
  }
  stroke(c, w, a = 1) { const g = this.g; g.strokeStyle = 'rgba(4,18,26,' + .5 * a + ')'; g.lineWidth = w + 2.5; g.stroke(); g.strokeStyle = rgba(c, .28 * a); g.lineWidth = w + 7; g.stroke(); g.strokeStyle = rgba(c, a); g.lineWidth = w; g.stroke(); }
  glow(x, y, r, c, a) { const g = this.g, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, rgba(c, a)); q.addColorStop(.35, rgba(c, a * .4)); q.addColorStop(1, rgba(c, 0)); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); }
  dot(x, y, r, c) { const g = this.g; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = rgba(c, 1); g.stroke(); }
  /** metres per pixel at a distance */
  mpp(p) { return 2 * Math.max(.5, Math.hypot(p[0] - this.cam.position.x, p[1] - this.cam.position.y, p[2] - this.cam.position.z)) * Math.tan(this.cam.fov * Math.PI / 360) / this.h; }

  update(dt, camera, real = 1 / 60) {
    const T = this.tools, G = this.G, held = T.id === 'grab' && T.down ? this.read() : null, hover = !held && T.id !== 'look' && T.over && !(T.down && T.id === 'grab') && G.hud?.visible !== false && !T.custom[T.id]?.ownMarker;
    if (T.id === 'grab') { const cur = held ? 'grabbing' : 'grab'; if (T.canvas.style.cursor !== cur) T.canvas.style.cursor = cur; }
    if (!held) { if (!this.tag.hidden) this.tag.hidden = true; this.held = false; this.load = this.full = 0; } if (!held && !hover) { this.wipe(); return; }
    this.cam = camera; this.t += real; const W = innerWidth, H = innerHeight, k = Math.min(devicePixelRatio || 1, 2), c = this.cv, g = this.g; if (this.w !== W || this.h !== H || this.k !== k) { this.w = W; this.h = H; this.k = k; c.width = W * k; c.height = H * k; } g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H); this.dirty = true; g.lineCap = g.lineJoin = 'round';
    if (held) this.drawHeld(held, real); else this.drawAim();
  }
  drawHeld(h, real) {
    const g = this.g, a = [0, 0], b = [0, 0], G0 = this.grip, A = this.aimAt; this.load += (h.load - this.load) * Math.min(1, real * 10); this.full = this.load > .97 && h.d > 2 ? this.full + real : 0; const l = this.load, c = colour(l), okA = this.px(G0[0], G0[1], G0[2], a), okB = this.px(A[0], A[1], A[2], b);
    if (okA && okB) { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      if (L > 3) { // beam: soft wide body, bright core, pulses running towards the pull; it thins as it is stretched
        const w = clamp(4.5 - L / 260 + l * 1.5, 1.6, 6), gr = g.createLinearGradient(a[0], a[1], b[0], b[1]); gr.addColorStop(0, rgba(c, .95)); gr.addColorStop(1, rgba(c, .55)); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.strokeStyle = 'rgba(4,18,26,.42)'; g.lineWidth = w + 3; g.stroke(); g.strokeStyle = rgba(c, .22); g.lineWidth = w * 4; g.stroke(); g.strokeStyle = gr; g.lineWidth = w; g.stroke(); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = Math.max(1, w * .34); g.stroke();
        const gap = 34, off = this.t * (60 + 160 * l) % gap; for (let s = off; s < L; s += gap) { g.beginPath(); g.arc(a[0] + dx * s / L, a[1] + dy * s / L, w * .75, 0, TAU); g.fillStyle = '#fff'; g.fill(); } } }
    if (okB) { g.beginPath(); g.arc(b[0], b[1], 9, 0, TAU); this.stroke(c, 1.6, .9); } // where it is being pulled to
    if (okA) { const m = this.mpp(G0), hit = this.n || [0, 1, 0]; this.glow(a[0], a[1], 34 + 10 * l, c, .55); this.ring(G0, [this.cam.position.x - G0[0], this.cam.position.y - G0[1], this.cam.position.z - G0[2]], m * (15 + 2 * Math.sin(this.t * 5)), 0); this.stroke(c, 2.2); this.dot(a[0], a[1], 5.5, c); }
    const s = okA ? a : okB ? b : null; if (this.tag.hidden !== !s) this.tag.hidden = !s; if (!s) return;
    this.put(this.tName, 'n', h.name + (h.kg ? ' · ' + mass(h.kg) : '')); this.put(this.tVal, 'v', Math.round(l * 100) + '%'); const q = l.toFixed(2); if (this.text.q !== q) { this.text.q = q; this.tBar.style.setProperty('--l', q); this.tBar.style.setProperty('--c', rgba(c, 1)); } const more = this.full > .7 && this.tools.power.grab < 100; if (this.tMore.hidden === more) { this.tMore.hidden = !more; this.tw = 0; }
    const w = this.tw || (this.tw = this.tag.offsetWidth), // measured only when the text changed length
      tx = s[0] + 30 + w > this.w - 12 ? s[0] - 30 - w : s[0] + 30; this.tag.style.transform = `translate(${Math.round(clamp(tx, 12, this.w - w - 12))}px,${Math.round(clamp(s[1] - 22, 12, this.h - 80))}px)`;
  }
  drawAim() {
    const T = this.tools, { o, d } = T.dir(), id = T.id, grab = id === 'grab', h = grab ? T.graspable(o, d) : T.target(o, d); if (!h) return; const p = h.point, a = [0, 0]; if (!this.px(p[0], p[1], p[2], a)) return; const m = this.mpp(p), n = h.normal || [0, 1, 0], pw = T.power[id] ?? 0;
    if (grab) { const pulse = 1 + .08 * Math.sin(this.t * 4); this.glow(a[0], a[1], 26, SEA, .45); this.ring(p, n, m * 15 * pulse, m * 1.5); this.stroke(SEA, 2.2); this.dot(a[0], a[1], 3.5, SEA); return; }
    const c = h.vessel || h.prop ? WARN : [255, 255, 255]; if (id === 'bomb' || id === 'missile' || id === 'torpedo') { if (pw / m > 16) { this.g.setLineDash([7, 7]); this.ring(p, h.sea || h.ground ? [0, 1, 0] : [this.cam.position.x - p[0], this.cam.position.y - p[1], this.cam.position.z - p[2]], pw, 0); this.stroke(c, 1.5, .8); this.g.setLineDash([]); } }
    this.ring(p, n, m * 9, m); this.stroke(c, 1.6, .9); this.dot(a[0], a[1], 2, c);
  }
}
