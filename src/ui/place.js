// Putting ships exactly where the player wants them: a see-through ship of true size follows the pointer (or the mark on the big map), turns, says why she cannot lie there,
// lies down softly along a quay, and is put down with a click. Also moves a ship that is already afloat, and shows the footprint of vehicles and groups of people.
// Drawn over the finished picture, so it is as readable at night and in a flash as at noon; what stands in front of it is read from the depth of the scene.
import { HULLS, NX, NY } from './hulls.js';
import { QUAYS } from '../world/plan.js';
import { SPECS } from '../vehicles/specs.js';
import { remember, shapeOf, geometryOf, ghostMaterial, overMaterial } from './shape.js';
const MAX = 7, TAU = Math.PI * 2, clamp = (x, a, b) => x < a ? a : x > b ? b : x, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h !== undefined) e.innerHTML = h; return e; };
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), cache = new Map();
/** Outline of a kind: { L, B, D, x0, H, w: Float32Array half-breadth at the waterline by station } in metres. Forward is +x. */
export function outline(kind) {
  if (cache.has(kind)) return cache.get(kind); const h = HULLS[kind]; if (!h) return null; const w = Float32Array.from(bytes(h.w), v => v / 255 * h.M), r = bytes(h.h), a = new Uint8Array(NX * NY); let i = 0; for (let k = 0; k < r.length; k += 2) { a.fill(r[k + 1], i, i + r[k]); i += r[k]; }
  let a0 = 0, a1 = NX - 1; while (a0 < NX - 1 && !w[a0]) a0++; while (a1 > a0 && !w[a1]) a1--; const o = { ...h, w, a, a0, a1, dx: h.L / NX }; cache.set(kind, o); return o;
}
/** World heading of a ship (forward = cos, -sin in x, z) as a compass bearing. */
export const bearing = yaw => ((90 - yaw * 57.29578) % 360 + 360) % 360;

/** Can a ship of outline o lie at x, z with this heading? -> null, or the reason in a few words. skip: the ship that is being moved. */
export function trouble(G, o, x, z, yaw, skip = null) {
  if (!skip && G.vessels.length >= (G.actions?.maxVessels || MAX)) return `${MAX} ships at most. Remove one first`; const c = Math.cos(yaw), s = Math.sin(yaw), T = G.terrain, need = o.D + .5; let high = -1e9;
  for (let k = 0; k <= 16; k++) { const i = Math.round(o.a0 + (o.a1 - o.a0) * k / 16), lx = o.x0 + (i + .5) * o.dx, b = o.w[i] + .4; for (let q = -1; q <= 1; q++) { const lz = q * b, h = T.heightAt(x + c * lx + s * lz, z - s * lx + c * lz); if (h > high) high = h; } }
  if (!Number.isFinite(high)) return 'Outside the chart'; if (high > -.1) return 'Touches land'; if (high > -need) return `Too shallow: ${(-high).toFixed(high > -10 ? 1 : 0)} m of water, needs ${(need).toFixed(need < 10 ? 1 : 0)} m`;
  const v = meets(G, o, x, z, yaw, skip); if (v) return 'Touches the ' + v; if (G.solids?.sphere) { // quays, piers, the bridge
    for (let k = 0; k <= 12; k++) { const i = Math.round(o.a0 + (o.a1 - o.a0) * k / 12), lx = o.x0 + (i + .5) * o.dx, r = clamp(o.B * .06, .3, 1); for (const q of k % 12 ? [-1, 1] : [0]) { const lz = q * Math.max(0, o.w[i] - r + .1), X = x + c * lx + s * lz, Z = z - s * lx + c * lz; for (const h of G.solids.sphere(X, 1.4, Z, r)) if (h.kind === 'building' || h.kind === 'prop2' || h.kind === 'structure') return 'Touches a quay or pier'; } } } return null;
}
/** The rule main.js uses for two hulls (separating axes of two boxes seen from above), so that a place shown as free is never moved aside. -> name or null */
function meets(G, o, x, z, yaw, skip) {
  const A = [x, z, Math.cos(yaw), -Math.sin(yaw), o.L / 2 + 1, o.B / 2 + 1]; for (const e of G.vessels) if (e !== skip) for (const b of e.vessel.bodies) { if (!b.alive || !b.M) continue; const M = b.M, l = Math.hypot(M[0], M[2]); let hit = true; if (l < .3) hit = Math.hypot(b.pos[0] - x, b.pos[2] - z) < b.radius + A[4]; else {
    const mx = (b.min[0] + b.max[0]) / 2, my = (b.min[1] + b.max[1]) / 2, mz = (b.min[2] + b.max[2]) / 2, B = [M[0] * mx + M[4] * my + M[8] * mz + M[12], M[2] * mx + M[6] * my + M[10] * mz + M[14], M[0] / l, M[2] / l, (b.max[0] - b.min[0]) / 2, (b.max[2] - b.min[2]) / 2], dx = B[0] - x, dz = B[1] - z;
    for (const [ax, az] of [[A[2], A[3]], [-A[3], A[2]], [B[2], B[3]], [-B[3], B[2]]]) { let r = 0; for (const p of [A, B]) r += Math.abs(p[2] * ax + p[3] * az) * p[4] + Math.abs(-p[3] * ax + p[2] * az) * p[5]; if (Math.abs(dx * ax + dz * az) > r) { hit = false; break; } } }
    if (hit) return G.hud?.vessels.find(v => v[0] === e.kind)?.[1].toLowerCase() || 'other ship'; } return null;
}
/** Along a quay: near enough and nearly parallel -> [x, z, yaw] lying a fender's width off it, else null. */
export function alongside(o, x, z, yaw) {
  let best = null, bd = 9; const half = Math.max(...o.w); for (const q of QUAYS) { const dx = q.b[0] - q.a[0], dz = q.b[1] - q.a[1], l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l, t = (x - q.a[0]) * ux + (z - q.a[1]) * uz, off = (x - q.a[0]) * q.water[0] + (z - q.a[1]) * q.water[1], want = half + (o.L < 40 ? 1.2 : 2.6); if (o.D + .5 > q.depth || t < 0 || t > l || Math.abs(off - want) > bd) continue;
    let a = Math.atan2(-uz, ux); if (Math.abs(wrap(a - yaw)) > Math.PI / 2) a += Math.PI; if (Math.abs(wrap(a - yaw)) > .3) continue; bd = Math.abs(off - want); best = [q.a[0] + ux * t + q.water[0] * want, q.a[1] + uz * t + q.water[1] * want, wrap(a)]; } return best;
}
/** Takes a ship with everything on her to another place, upright pieces, damage, water and all. False while she is just breaking up. */
export function moveVessel(G, e, x, z, yaw) {
  const main = e.main(), V = e.vessel; if (!main?.alive || V.bodies.some(b => b.alive && b.pending)) return false; const M = main.M, x0 = M[12], z0 = M[14], turn = yaw - Math.atan2(-M[2], M[0]), c = Math.cos(turn), s = Math.sin(turn), dy = G.ocean.heightAt(x, z) - G.ocean.heightAt(x0, z0), qy = Math.sin(turn / 2), qw = Math.cos(turn / 2), reach = e.len * .75 + 10;
  const put = p => { const a = p[0] - x0, b = p[2] - z0; p[0] = x + c * a + s * b; p[1] += dy; p[2] = z - s * a + c * b; }, spin = q => { const [a, b, d, w] = q; q[0] = qw * a + qy * d; q[1] = qw * b + qy * w; q[2] = qw * d - qy * a; q[3] = qw * w - qy * b; }, still = p => { p.vel[0] = p.vel[1] = p.vel[2] = p.ang[0] = p.ang[1] = p.ang[2] = 0; };
  const I = M.slice(), aboard = p => { const a = p[0] - I[12], b = p[1] - I[13], d = p[2] - I[14], lx = I[0] * a + I[1] * b + I[2] * d, ly = I[4] * a + I[5] * b + I[6] * d, lz = I[8] * a + I[9] * b + I[10] * d; return lx > main.min[0] && lx < main.max[0] && lz > main.min[2] && lz < main.max[2] && ly > -2 && ly < main.max[1] + 12; }; // before she leaves
  const cargo = (G.world.props || []).filter(p => p.alive && !p.held && aboard(p.pos)), cars = (G.vehicles?.list || []).filter(v => v.alive && aboard(v.pos)), me = G.player?.on && G.player.c?.place && aboard(G.player.c.pos) ? Array.from(G.player.c.pos) : null;
  for (const b of V.bodies) if (b.alive && Math.hypot(b.pos[0] - x0, b.pos[2] - z0) < reach) { put(b.pos); spin(b.quat); still(b); for (let i = 0; i < 3; i++) b.prevPos[i] = b.pos[i]; for (let i = 0; i < 4; i++) b.prevQuat[i] = b.quat[i]; b.wake?.(); b.asleep = false; b.gskip = -1; b.pose(); b.render(1); }
  for (const p of cargo) { put(p.pos); spin(p.quat); still(p); p.still = 0; for (const [a, b] of [['p', 'pos'], ['pp', 'pos'], ['q', 'quat'], ['pq', 'quat']]) for (let i = 0; i < p[b].length; i++) p[a][i] = p[b][i]; }
  for (const v of cars) { put(v.pos); spin(v.quat); still(v); for (let i = 0; i < 3; i++) v.pp[i] = v.rpos[i] = v.pos[i]; for (let i = 0; i < 4; i++) v.pq[i] = v.rquat[i] = v.quat[i]; v.wake?.(); }
  for (const p of G.shipLife?.map?.get(e)?.parts || []) if (p.home && p.state === 'ok') p.home = null; // the rig's riser belongs to the new place, or it would tear and blow out
  if (me) { const y = G.player.c.yaw || 0; put(me); G.player.c.place(me, y); }
  V.resetMoorings?.(); V.throttle = 0; V.rudder = 0; if (G.selected === e && G.rig) { G.rig.snap = true; if (G.rig.mode !== 'free') G.pipeline?.cut?.(); } return true;
}

export class Placer {
  constructor(hud) {
    this.hud = hud; this.on = false; this.x = this.z = this.yaw = 0; this.why = null; this.snapped = false; this.keep = false; this.px = innerWidth / 2; this.py = innerHeight / 2; this.held = new Set(); this.rest = 0; this.jobs = 0; this.cpu = 0; this.show = [0, 0, 0]; this.stamp = 0; this.turnTool = null;
    const b = this.box = el('section', 'dw-g dw-place'); b.dataset.cat = 'vessels'; b.hidden = true; b.setAttribute('aria-label', 'Place a ship'); this.ti = el('b'); this.st = el('span', 'why'); this.hd = el('output'); const t = el('div', 'txt'); t.append(this.ti, this.st);
    const hold = (ic, l, d) => { const x = hud._btn(ic, l, e => { if (!e.detail) this.turn(d * 5); }, { cls: 'ic', key: d > 0 ? 'Q' : 'E' }), stop = () => this.held.delete(d > 0 ? 'KeyQ' : 'KeyE'); x.addEventListener('pointerdown', () => this.held.add(d > 0 ? 'KeyQ' : 'KeyE')); for (const n of ['pointerup', 'pointerleave', 'pointercancel']) x.addEventListener(n, stop); return x; };
    this.bKeep = hud._btn(null, 'Stay here and place several. Holding Ctrl does the same', () => this.setKeep(!this.keep), { text: 'Several' }); this.bMap = hud._btn('map', 'Choose the spot on the big map', () => hud.live.map.toggle(!hud.live.map.open), { cls: 'ic', key: 'N' }); this.bPut = hud._btn(null, 'Put her down here', () => this.put(false), { text: 'Place', cls: 'main', key: 'Enter' });
    b.append(t, hold('left', 'Turn to the left', 1), this.hd, hold('right', 'Turn to the right', -1), el('span', 'dw-sep'), this.bKeep, this.bMap, this.bPut, hud._btn('close', 'Cancel', () => this.cancel(), { cls: 'ic', key: 'Esc' })); this.tip = el('p', 'tip', '<kbd>Click</kbd>place <kbd>Wheel</kbd><kbd>Q E</kbd>turn <kbd>Shift</kbd>fine <kbd>Ctrl</kbd>several <kbd>Drag</kbd>look <kbd>Right click</kbd>cancel'); b.append(this.tip); hud.ui.append(b);
    // seen before the tools, the cameras and the player's own handlers; only for the scene itself and only while something is being placed
    this.ev = [['pointerdown', e => this.down(e)], ['pointermove', e => this.moved(e)], ['pointerup', e => this.up(e)], ['pointercancel', () => { this.drag = null; }], ['contextmenu', e => { if (!this.busy(e)) return; this.eat(e); if (!this.swung && !(this.drag?.n > 5)) this.cancel(); }], ['wheel', e => this.wheel(e)], ['keydown', e => this.key(e)], ['keyup', e => { this.held.delete(e.code); if (/^Shift/.test(e.code)) { this.held.delete('fine'); this.fine = null; } }], ['blur', () => { this.held.clear(); this.fine = null; this.drag = null; }]]; for (const [n, f] of this.ev) addEventListener(n, f, { capture: true, passive: false });
  }
  dispose() { for (const [n, f] of this.ev) removeEventListener(n, f, { capture: true }); this.end(); }
  get G() { return this.hud.live?.G; }
  scene(e) { return e.target === this.G?.renderer?.domElement; }
  kindOf(kind) { return kind === 'iceberg' ? 'iceberg:' + (2 + (this.G?.bergs || 0) % 4) : kind; }
  /** kind: a ship of the catalogue. o = { move: vessel entry, at: [x, z], map: true } */
  begin(kind, o = {}) {
    const G = this.G, h = outline(this.kindOf(kind)); if (!G || !G.actions || !h) return false; this.end(true); const hud = this.hud, name = hud.vessels.find(v => v[0] === kind)?.[1] || kind; this.kind = kind; this.name = name; this.o = h; this.move = o.move || null; this.on = true; this.fresh = true; this.rx = NaN; this.berg = G.bergs;
    if (this.move) { const M = this.move.main().M; this.yaw = Math.atan2(-M[2], M[0]); } else { const e = G.camera.matrixWorld.elements; this.yaw = Math.round(Math.atan2(-e[2], e[0]) / (Math.PI / 12)) * (Math.PI / 12); } // broadside to the eye, on a round figure
    G.shipLife?.ready?.want?.(kind)?.catch?.(() => 0); // she is made ready while the player looks for a place
    this.ti.textContent = this.move ? 'Move the ' + name.toLowerCase() : name; this.bPut.querySelector('span').textContent = this.move ? 'Move here' : 'Place'; this.bKeep.hidden = !!this.move; this.box.hidden = false; hud.root.classList.add('placing'); if (hud.open) hud.toggle(hud.open, false); this.setKeep(false); G.tools?.stop?.();
    if (o.at || o.map) { hud.live.map.toggle(true); this.set(...(o.at || [hud.live.map.view.x, hud.live.map.view.z])); } else { this.rise(); this.follow(); } this.show[0] = this.x; this.show[1] = this.z; this.show[2] = this.yaw; this.paint(true); if (!hud.live.map.open) this.ghost(); return true;
  }
  setKeep(on) { this.keep = on; this.bKeep.classList.toggle('on', on); this.bKeep.setAttribute('aria-pressed', on); }
  /** From behind a small boat a big ship cannot be laid out: the camera goes up and back while she is in the hand, and returns afterwards. */
  rise() { const G = this.G, R = G.rig; if (R.mode === 'free' || this.hud.play || !G.selected || this.eye) return; this.eye = { mode: R.mode, zoom: R.zoom, pitch: R.pitch, yaw: R.yaw, sel: G.selected }; if (R.mode === 'chase') R.setMode('orbit'); this.eye.to = Math.max(R.zoom, (this.o.L * 1.25 + 55) / Math.max(14, G.selected.len * .72)); }
  sink() { const e = this.eye, R = this.G?.rig; this.eye = null; if (!e || R.mode !== 'orbit') return; if (e.mode === 'chase') R.setMode('chase'); R.zoom = e.zoom; if (e.mode === 'orbit') R.pitch = e.pitch; }
  end(quiet) { if (!this.on) return; this.on = false; this.sink(); this.box.hidden = true; this.held.clear(); this.drag = this.fine = null; this.hud.root.classList.remove('placing'); if (this.mesh) this.mesh.visible = this.line.visible = false; this.drop(); if (!quiet && this.hud.live.map.open) this.hud.live.map.toggle(false); const m = this.hud.live?.map; if (m) m.putting?.(); }
  /** Esc: one step back, to the list of ships. Right click: simply stops. */
  cancel(back) { if (!this.on) return; const moving = this.move; this.end(); this.hud.sound('back', 'vessels'); if (back && !moving) this.hud.toggle('spawn', true); }
  // ---- the pointer
  /** Where the pointer meets the still sea (not the swell, or the ship would swim about under a resting hand); far out it stops at four kilometres. */
  spot() {
    const G = this.G, c = G.camera, V = this.v ||= c.position.clone(), o = c.position; V.set(this.px / innerWidth * 2 - 1, 1 - this.py / innerHeight * 2, .5).unproject(c).sub(o).normalize(); const f = V.y < -1e-4 && o.y > 0 ? Math.min(-o.y / V.y, 4000 / Math.max(1e-3, Math.hypot(V.x, V.z))) : 4000 / Math.max(1e-3, Math.hypot(V.x, V.z)); const B = this.ball = this.move ? null : G.world.aimGlobe?.(o.toArray(), V.toArray()) || null; if (B) { B.globe.age = Math.min(B.globe.age, B.globe.T - 8); return [B.point[0], B.point[2]]; } const h = Math.hypot(V.x, V.z) || 1e-3, near = o.y < this.o.L * .3 ? (this.o.L * .6 + 12) / h : 0, g = Math.max(f, near); /* not around the eye */ return [o.x + V.x * g, o.z + V.z * g];
  }
  follow() { const p = this.spot(); if (this.held.has('fine')) { this.fine ||= [p, [this.x, this.z]]; const [a, b] = this.fine; this.set(b[0] + (p[0] - a[0]) * .15, b[1] + (p[1] - a[1]) * .15); } else { this.fine = null; this.set(p[0], p[1]); } }
  set(x, z, again) { if (!again && Math.abs(x - this.rx) + Math.abs(z - this.rz) < .02 && ++this.rest % 15) return; this.rx = x; this.rz = z; this.rest = 0; this.settle(this.fresh || !(this.third = ((this.third || 0) + 1) % 3)); }
  /** Raw wish -> place: along a quay when close, then the check (while she follows the pointer, every third frame; always before she is put down). */
  settle(check = true) { if (this.hud.live.map.open) this.ball = null; const B = this.ball; if (B) { this.snapped = false; this.x = B.point[0]; this.z = B.point[2]; this.lie = this.yaw; this.why = null; this.stamp++; return; } const a = this.held.has('fine') ? null : alongside(this.o, this.rx, this.rz, this.yaw); this.snapped = !!a; this.x = a ? a[0] : this.rx; this.z = a ? a[1] : this.rz; this.lie = a ? a[2] : this.yaw; if (check) this.why = trouble(this.G, this.o, this.x, this.z, this.lie, this.move); this.stamp++; }
  turn(deg) { if (!this.on) return; this.yaw = wrap(this.yaw + deg / 57.29578); this.hud.sound('turn'); this.settle(); this.paint(); }
  busy(e) { return this.on && this.scene(e); }
  eat(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  down(e) { if (!this.busy(e)) return; this.eat(e); this.drag = { b: e.button, n: 0 }; e.target.focus?.(); try { e.target.setPointerCapture(e.pointerId); } catch { /* a made-up pointer */ } }
  moved(e) {
    if (this.G && this.scene(e)) { this.px = e.clientX; this.py = e.clientY; } if (!this.busy(e)) return; this.G.tools.aim?.(e); const d = this.drag; if (!d) return; e.stopImmediatePropagation(); d.n += Math.abs(e.movementX) + Math.abs(e.movementY); if (d.n > 5) { const G = this.G; (this.hud.play && G.player?.on ? G.player.cam : G.rig).turn(e.movementX, e.movementY); }
  }
  up(e) { if (!this.busy(e)) return; this.eat(e); const d = this.drag; this.drag = null; this.swung = !!d && d.n > 5; if (!d || d.n > 5) return; if (d.b === 2) this.cancel(); else if (d.b === 0) { this.follow(); this.put(e.ctrlKey || e.metaKey); } }
  wheel(e) {
    if (!this.G || !this.scene(e)) return; if (this.on) { this.eat(e); this.turn((e.deltaY > 0 ? -1 : 1) * (e.shiftKey ? 1 : 5) * (Math.abs(e.deltaY) < 30 ? .4 : 1)); return; } // shift makes some mice report sideways
    const f = this.aim; if (f?.L && this.foot && !e.ctrlKey) { this.eat(e); this.fy = wrap((this.fy ?? 0) + (e.deltaY > 0 ? 1 : -1) * (e.shiftKey ? 2 : 10) / 57.29578); this.hud.sound('turn'); }
  }
  key(e) {
    if (!this.on || e.target?.tagName === 'INPUT' && e.target.type !== 'range') return; const c = e.code, map = this.hud.live.map.open; if (/^Shift/.test(c)) { this.held.add('fine'); return; } if (e.altKey || (e.ctrlKey || e.metaKey) && c !== 'Enter') return;
    if (c === 'KeyQ' || c === 'KeyE') { this.eat(e); if (!e.repeat) this.held.add(c); } else if (c === 'Enter' || c === 'NumpadEnter') { if (e.target?.tagName === 'BUTTON') return; /* that button is meant */ this.eat(e); if (!e.repeat) this.put(e.ctrlKey || e.metaKey); } else if (c === 'Escape') { this.eat(e); if (map && !this.fromMap) this.hud.live.map.toggle(false); else this.cancel(true); } else if (c === 'KeyV' || c === 'KeyF') { this.eat(e); this.cancel(true); }
  }
  // ---- putting down
  async put(more) {
    if (!this.on) return; const G = this.G, hud = this.hud; this.settle(); if (this.why) { hud.sound('deny'); hud.toast(this.why); this.box.classList.remove('no'); void this.box.offsetWidth; this.box.classList.add('no'); return; } const { x, z, lie: yaw, kind, name, move, o, ball } = this, W = G.world, n = this.resets || 0; more ||= this.keep;
    if (move) { if (moveVessel(G, move, x, z, yaw)) { hud.sound('place'); hud.toast(`${name} moved`); this.end(); } else hud.toast('She is breaking up. Try again in a moment'); return; }
    if (!more) this.end(); else { this.jobs++; } hud.sound('place'); try { await G.shipLife?.ready?.want?.(kind); } catch { /* then she is built the slow way */ } if (more) this.jobs--; if (G.world !== W || n !== (this.resets || 0)) return; // the scene was reset meanwhile
    if (ball) { if (G.vessels.length >= (G.actions.maxVessels || MAX)) { hud.toast(`${MAX} ships at most. Remove one first`); return; } if (!W.globes.includes(ball.globe)) { hud.toast('The ball of water is gone'); return; } } const why = ball ? null : trouble(G, o, x, z, yaw); if (why) { hud.toast(why); return; } const e = G.actions.addVessel(kind, x, z, yaw); if (ball) W.putOnGlobe(e.vessel, ball.globe, ball.n, yaw); /* one that is too heavy pricks it and falls */ hud.prefs.used('ship:' + kind); hud.toast(`${name} placed`); if (kind !== 'iceberg' && !more) G.actions.select(e); if (more && this.on) { if (kind === 'iceberg') this.o = outline(this.kindOf(kind)); this.meshOf = null; this.settle(); this.paint(true); } return e;
  }
  /** The words on the bar. */
  paint(all) {
    if (!this.on) return; const d = Math.round(bearing(this.lie)) % 360, w = this.why || (this.ball ? 'On the ball of water' : this.snapped ? 'Alongside the quay' : `Clear water, ${Math.round(-this.G.terrain.heightAt(this.x, this.z))} m deep`), k = d + w; if (!all && k === this._k) return; this._k = k; this.hd.textContent = String(d).padStart(3, '0') + '°'; this.st.textContent = w; this.box.classList.toggle('bad', !!this.why); this.bPut.disabled = !!this.why; this.hud.live.map.putting?.();
  }
  // ---- the picture
  /** The see-through ship and her waterline, built once per kind (some 2 ms). */
  ghost() {
    const T = this.G.THREE, key = this.kindOf(this.kind); if (this.meshOf === key) { if (!this.real) this.true_(T, key); return; } this.meshOf = key; this.drop(); const o = outline(key); if (!this.stage) this.build(T);
    const P = [], N = [], Q = (a, b, c, d, n) => { for (const p of [a, b, c, a, c, d]) { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); } }, hy = o.H / NY, dx = o.dx, B = (i, j) => i < 0 || j < 0 || i >= NX || j >= NY ? 0 : o.a[i + NX * j] / 255 * o.M, near = (a, b) => b > 0 && Math.abs(a - b) < Math.max(a, b) * .38;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const b = B(i, j); if (!b) continue; const L = B(i - 1, j), R = B(i + 1, j), D = B(i, j - 1), U = B(i, j + 1), l = near(b, L) ? (L - b) / 2 : 0, r = near(b, R) ? (R - b) / 2 : 0, d = near(b, D) ? (D - b) / 2 : 0, u = near(b, U) ? (U - b) / 2 : 0, x0 = o.x0 + i * dx, x1 = x0 + dx, y0 = j * hy, y1 = y0 + hy, m = Math.hypot((r - l) / dx, (u - d) / hy, 1), nx = -(r - l) / dx / m, ny = -(u - d) / hy / m, nz = 1 / m;
      const p = (x, y, z) => [x, y, z], c00 = b + l + d, c10 = b + r + d, c11 = b + r + u, c01 = b + l + u; Q(p(x0, y0, c00), p(x1, y0, c10), p(x1, y1, c11), p(x0, y1, c01), [nx, ny, nz]); Q(p(x1, y0, -c10), p(x0, y0, -c00), p(x0, y1, -c01), p(x1, y1, -c11), [nx, ny, -nz]);
      if (!near(b, U) && b > U) Q(p(x0, y1, b), p(x1, y1, b), p(x1, y1, -b), p(x0, y1, -b), [0, 1, 0]); if (!near(b, R) && b > R) Q(p(x1, y0, b), p(x1, y0, -b), p(x1, y1, -b), p(x1, y1, b), [1, 0, 0]); if (!near(b, L) && b > L) Q(p(x0, y0, -b), p(x0, y0, b), p(x0, y1, b), p(x0, y1, -b), [-1, 0, 0]); }
    const g = this.mesh.geometry; g.dispose(); const n = this.mesh.geometry = new T.BufferGeometry(); n.setAttribute('position', new T.Float32BufferAttribute(P, 3)); n.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); this.tris = P.length / 9;
    const ring = []; for (let i = o.a0; i <= o.a1; i++) ring.push([o.x0 + (i + .5) * dx, Math.max(.05, i > o.a0 && i < o.a1 ? (o.w[i - 1] + o.w[i] * 2 + o.w[i + 1]) / 4 : o.w[i])]); const pts = [[o.x0 + o.a0 * dx, 0], ...ring, [o.x0 + (o.a1 + 1) * dx, 0], ...ring.reverse().map(p => [p[0], -p[1]])]; const f = o.x0 + (o.a1 + 1) * dx, a = Math.max(1.5, o.L * .035); this.ribbon(this.line, [pts, [[f + a, a * .9], [f + a * 2, 0], [f + a, -a * .9]]], [true, false]);
  }
  /** Her own mesh instead of the plain outline, as soon as the worker has it. */
  true_(T, key) {
    if ((this.look = (this.look || 0) + 1) % 8 !== 1) return; const s = shapeOf(this.G, key); if (!s) return; if (!this.ship) { const U = { ...this.U, uR: { value: new T.Vector2(1, 1) }, uMy: { value: .3 }, uT: { value: null } }; this.sU = U; this.ship = new T.Mesh(new T.BufferGeometry(), ghostMaterial(T, U, this.occ)); this.over = new T.Mesh(new T.PlaneGeometry(2, 2), overMaterial(T, U)); this.stageA = new T.Scene(); this.stageB = new T.Scene(); this.ship.frustumCulled = this.over.frustumCulled = false; this.stageA.add(this.ship); this.stageB.add(this.over); this.none = new T.Color(0); }
    this.ship.geometry.dispose(); this.ship.geometry = geometryOf(T, s); this.keel = s.bp.origin[1]; this.real = key; this.tris = this.ship.geometry.index.count / 3;
  }
  /** Nothing of it stays on the graphics card once she is out of the hand. */
  drop() { this.real = null; this.ship?.geometry.dispose(); if (this.ship) this.ship.geometry = new this.G.THREE.BufferGeometry(); this.rt?.dispose(); this.rt = null; }
  build(T) {
    this.stage = new T.Scene(); this.stage.matrixWorldAutoUpdate = true; const U = this.U = { uC: { value: new T.Color() }, uA: { value: 1 }, uSea: { value: 0 }, uD: { value: null }, uR: { value: new T.Vector2(1, 1) }, uN: { value: new T.Vector2(.5, 4e4) }, uPx: { value: .002 } }, occ = 'uniform sampler2D uD; uniform vec2 uR,uN; varying float vW; float seen(){ float d=textureLod(uD,gl_FragCoord.xy/uR,0.).r; float z=uN.x*uN.y/(uN.y-d*(uN.y-uN.x)); return smoothstep(-1.5-vW*.004,-.2,z-vW); }'; this.occ = occ; const opt = { uniforms: U, transparent: true, depthTest: false, depthWrite: false, toneMapped: false };
    this.mat = new T.ShaderMaterial({ ...opt, vertexShader: 'varying vec3 vN,vP; varying float vW; void main(){ vec4 p=modelMatrix*vec4(position,1.); vP=p.xyz; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*p; vW=gl_Position.w; }', fragmentShader: `precision highp float; varying vec3 vN,vP; uniform vec3 uC; uniform float uA,uSea; ${occ} void main(){ vec3 v=normalize(cameraPosition-vP), n=normalize(vN); float f=1.-abs(dot(n,v)), up=.5+.5*n.y; float top=smoothstep(.5,.9,n.y), a=.36+.12*top+.42*f*f*f; float under=smoothstep(.15,-.15,vP.y-uSea); a*=mix(1.,.3,under)*mix(.12,1.,seen())*uA; gl_FragColor=vec4(mix(uC*(.4+.22*up+.2*max(0.,dot(n,normalize(vec3(.6,.3,.5))))),mix(uC,vec3(1.),.28),top),a); }` });
    this.lineMat = new T.ShaderMaterial({ ...opt, side: T.DoubleSide, vertexShader: 'attribute vec3 aN; varying float vS,vW; uniform float uPx; void main(){ vec4 p=modelMatrix*vec4(position,1.); vec4 c=viewMatrix*p; float w=max(.03,-c.z*uPx*2.1); p.xz+=(mat2(modelMatrix[0].xz,modelMatrix[2].xz)*aN.xy)*aN.z*w; vS=aN.z; gl_Position=projectionMatrix*viewMatrix*p; vW=gl_Position.w; }', fragmentShader: `precision highp float; varying float vS; uniform vec3 uC; uniform float uA; ${occ} void main(){ float e=abs(vS), a=1.-smoothstep(1.-fwidth(vS)*1.2,1.,e); gl_FragColor=vec4(mix(uC,vec3(1.),.35),a*mix(.35,1.,seen())*uA); }` });
    this.mesh = new T.Mesh(new T.BufferGeometry(), this.mat); this.line = new T.Mesh(new T.BufferGeometry(), this.lineMat); this.foot = new T.Mesh(new T.BufferGeometry(), this.lineMat); for (const m of [this.mesh, this.line, this.foot]) { m.frustumCulled = false; m.visible = false; this.stage.add(m); } this.line.renderOrder = this.foot.renderOrder = 1; this.good = new T.Color(.45, .93, 1); this.bad = new T.Color(1, .3, .22);
  }
  /** Flat lines of a constant width on screen. paths: lists of [x, z]; loop: closed or not */
  ribbon(mesh, paths, loop) {
    const P = [], N = [], I = [], T = this.G.THREE; paths.forEach((L, k) => { const n = L.length, at = P.length / 3; L.forEach((p, i) => { const a = L[loop[k] ? (i - 1 + n) % n : Math.max(0, i - 1)], b = L[loop[k] ? (i + 1) % n : Math.min(n - 1, i + 1)], l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1, x = (p[0] - a[0]) / l1 + (b[0] - p[0]) / l2, z = (p[1] - a[1]) / l1 + (b[1] - p[1]) / l2, l = Math.hypot(x, z) || 1, m = Math.min(1.6, 2 / l); for (const s of [-1, 1]) { P.push(p[0], 0, p[1]); N.push(-z / l * m, x / l * m, s); } if (i < n - 1 || loop[k]) { const q = at + i * 2, r = at + (i + 1) % n * 2; I.push(q, q + 1, r, r, q + 1, r + 1); } }); });
    mesh.geometry.dispose(); const g = mesh.geometry = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('aN', new T.Float32BufferAttribute(N, 3)); g.setIndex(I);
  }
  /** Footprint of the tool in hand on the ground: { L, W } turns with the wheel, { r } is a ring. */
  footprint() { const h = this.hud, t = h.tool(), k = h.s.kinds[t.id]; if (t.id === 'vehicles') { const s = SPECS[k]; return s ? { L: s.L, W: s.W, ski: s.cls === 'ski' } : null; } if (t.id === 'people') return k === 'ragdoll' ? null : { r: Math.max(.6, Math.sqrt(h.powerOf('people') || 10) * .9) }; if (t.id === 'monster' && t.power?.show && k !== 'stop') { const v = h.powerOf('monster'), i = k + v; if (this.mk !== i) { this.mk = i; this.mr = +(/([\d.]+) m\b/.exec(t.power.show(v, k))?.[1] || 0) / 2; } return this.mr > 0 ? { r: this.mr } : null; } const f = t.foot && (t.foot[k] || t.foot); return f && (f.r > 0 || f.L > 0 && f.W > 0) ? f : null; }
  /** The owners' tools stay as they are: their press gets the heading that is shown. */
  adopt() { const T = this.G.tools; for (const id in T.custom) { const h = T.custom[id]; if (h.dwTurn || !h.press) continue; h.dwTurn = true; const press = h.press; h.press = (c, ...a) => { const f = this.aim; if (f?.L && this.fy !== undefined && this.footOn) { c.yaw = this.fy; if (id === 'vehicles' && c.hit?.kind !== 'vehicle') { const y = this.fy - .9; c.d = [Math.cos(y), c.d[1], Math.sin(y)]; } } return press.call(h, c, ...a); }; } }
  /** Once a frame. */
  update(real) {
    const G = this.G, map = this.hud.live.map.open; if (!((this.beat = (this.beat || 0) + 1) % 50)) remember(G); if (this.on) {
      const E = this.eye, R = G.rig; if (E && R.mode === 'orbit' && !map) { const k = 1 - Math.exp(-real * 7); R.zoom += (E.to - R.zoom) * k; if (!E.done) { const d = -.55 - R.pitch; if (d > -.02 || this.drag) E.done = true; else R.pitch += d * k; } } const q = (this.held.has('KeyQ') ? 1 : 0) - (this.held.has('KeyE') ? 1 : 0); if (q) { this.yaw = wrap(this.yaw + q * real * (this.held.has('fine') ? .12 : 1)); this.settle(); if ((this.tick = (this.tick || 0) + real) > .09) { this.tick = 0; this.hud.sound('turn'); } } if (!map) this.follow(); else if ((this.slow = (this.slow || 0) + real) > .3) { this.slow = 0; this.settle(); } this.paint(); if (!map) this.ghost();
      const S = this.show, k = 1 - Math.exp(-real * 24); if (Math.hypot(S[0] - this.x, S[1] - this.z) > 600 || this.fresh) { S[0] = this.x; S[1] = this.z; S[2] = this.lie; this.fresh = false; } S[0] += (this.x - S[0]) * k; S[1] += (this.z - S[1]) * k; S[2] += wrap(this.lie - S[2]) * k; if (this.mesh && !map) { const y = G.ocean.heightAt(S[0], S[1]) * (this.o.L > 60 ? .2 : .7); this.sea = y; this.mesh.position.set(S[0], y - this.o.D, S[1]); this.line.position.set(S[0], y + .12, S[1]); if (this.ball) { const n = this.ball.n, q = G.world.globeQuat(n, S[2]), p = this.ball.point, D = this.o.D; this.sea = -1e4; this.mesh.position.set(p[0] - n[0] * D, p[1] - n[1] * D, p[2] - n[2] * D); this.line.position.set(p[0] + n[0] * .3, p[1] + n[1] * .3, p[2] + n[2] * .3); this.mesh.quaternion.set(...q); this.line.quaternion.set(...q); } else { this.mesh.rotation.set(0, S[2], 0); this.line.rotation.set(0, S[2], 0); } }
    }
    // vehicles and people: their footprint under the pointer
    this.footOn = false; const T = G.tools; if (!this.on && T && T.id !== 'look' && T.id !== 'grab' && T.over && !map && !this.hud.play && G.THREE && (this.aim = this.footprint())) {
      if (!this.n_) { this.n_ = 1; this.adopt(); } const { o, d } = T.dir(); if ((this.f2 = (this.f2 || 0) + 1) % 2 || !this.hit) this.hit = T.target(o, d); const h = this.hit; if (h) { if (!this.stage) this.build(G.THREE); if (!this.foot.visible) this.footKey = null; const f = this.aim, key = f.r ? 'r' + f.r.toFixed(1) : f.L + 'x' + f.W; if (key !== this.footKey) { this.footKey = key; if (f.r) this.ribbon(this.foot, [Array.from({ length: 48 }, (_, i) => [Math.cos(i / 48 * TAU) * f.r, Math.sin(i / 48 * TAU) * f.r])], [true]); else { const a = f.L / 2, b = f.W / 2, n = Math.min(b, a) * .7; this.ribbon(this.foot, [[[-a, -b], [a, -b], [a, b], [-a, b]], [[a - n * .4, -n * .7], [a + n * .8, 0], [a - n * .4, n * .7]]], [true, false]); } }
        this.fy ??= Math.atan2(d[2], d[0]) + .9; this.footOn = true; this.foot.position.set(h.point[0], h.point[1] + .08, h.point[2]); this.foot.rotation.y = f.r ? 0 : -this.fy; this.footBad = !!f.L && this.hud.tool().id === 'vehicles' && (f.ski ? !h.sea : !!h.sea || (h.normal?.[1] ?? 1) < .5); } } else this.hit = null;
  }
  /** After the game's own picture. */
  draw() {
    const ship = this.on && !this.hud.live.map.open && !!this.mesh; if (!ship && !this.footOn || !this.stage) return; const G = this.G, r = G.renderer, p = G.pipeline, c = G.camera, U = this.U; this.mesh.visible = this.line.visible = ship; this.foot.visible = !ship && this.footOn; const bad = ship ? this.why : this.footBad; U.uC.value.copy(bad ? this.bad : this.good); U.uSea.value = this.sea || 0; U.uD.value = p.depthTexture; U.uN.value.set(c.near, c.far); r.getDrawingBufferSize(U.uR.value); U.uPx.value = 2 * Math.tan(c.fov * .0087266) / U.uR.value.y;
    const a = r.autoClear, t = r.getRenderTarget(), s = r.shadowMap.needsUpdate; r.autoClear = false; if (ship && this.real) { // first her nearest surfaces on a sheet of their own, then the sheet over the picture
      this.mesh.visible = false; const T = G.THREE, R = U.uR.value, k = Math.min(1, 2560 / R.x), w = Math.round(R.x * k), h = Math.round(R.y * k), S = this.sU; if (!this.rt || this.rt.width !== w || this.rt.height !== h) { this.rt?.dispose(); this.rt = new T.WebGLRenderTarget(w, h, { samples: 4 }); } this.ship.quaternion.copy(this.mesh.quaternion); this.ship.position.set(0, -this.keel, 0).applyQuaternion(this.ship.quaternion).add(this.mesh.position); S.uR.value.set(w, h); S.uT.value = this.rt.texture; S.uMy.value = Math.max(.06, Math.min(1, Math.hypot(c.position.x - this.ship.position.x, c.position.y, c.position.z - this.ship.position.z) * U.uPx.value * 1.3)); const cc = r.getClearColor(this.cc ||= new T.Color()), ca = r.getClearAlpha(); r.setRenderTarget(this.rt); r.setClearColor(this.none, 0); r.clear(); r.render(this.stageA, c); r.setClearColor(cc, ca); r.setRenderTarget(null); r.render(this.stageB, c); }
    r.setRenderTarget(null); r.render(this.stage, c); r.setRenderTarget(t); r.autoClear = a; r.shadowMap.needsUpdate = s;
  }
  clear() { this.resets = (this.resets || 0) + 1; this.end(); this.hit = null; this.footOn = false; }
}
