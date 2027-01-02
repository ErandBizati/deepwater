// The link between the interface and the running game (window.DW): follows what the player is doing, applies the settings of prefs.js, takes over people, travels. Joins G.systems by itself when the game is ready; without a game (test pages) it stays idle.
import { Map2, PLACES } from './map.js';
import { ROADS } from '../world/plan.js';
import { Field } from './field.js';
import { WarPanel } from './war.js';
import { Placer } from './place.js';
import { nearestNode, netOf } from '../people/brain.js';
const AIR = /^(heli|jet)$/;
export class Live {
  constructor(hud) { this.hud = hud; this.G = null; this.place = new Placer(hud); this.map = new Map2(hud); this.field = new Field(hud); this.war = new WarPanel(hud); this.gun = null; this.cpu = 0; this.scanT = 0; this.H = { x: 0, z: 0, a: 0, r: 700 }; hud.prefs.on(k => this.apply(k)); this.sys = { update: (dt, cam, real) => this.update(dt, cam, real), clear: () => this.clear(), handle: () => 0 }; this.lock = null; }
  dispose() { this.place.dispose(); if (this.off) this.off(); if (this.G) { const i = this.G.systems?.findIndex(s => s.sys === this.sys); if (i >= 0) this.G.systems.splice(i, 1); } }
  ready() { const G = globalThis.DW; if (!G || this.G || !G.systems) return; this.G = this.map.G = G; G.systems.push({ id: 'interface', sys: this.sys, fails: 0, off: false }); this.wrap(); for (const k of ['crowd', 'traffic', 'fov', 'bloom', 'grain']) this.apply(k); this.map.size(); this.off = G.terrain?.onEdit?.((a, b, c, d, shape) => { if (shape !== false) this.stale = 1.5; }); this.hud.setMode(G.control || 'ship'); this.field.hint('ship', 12); this.begin(); }
  /** Settings that sit between the mouse and the cameras: instance methods are wrapped, the owners' files stay as they are. */
  wrap() {
    const G = this.G, P = this.hud.prefs, hud = this.hud, over = (o, n, f) => { if (!o || typeof o[n] !== 'function') return; const was = o[n].bind(o); o[n] = f(was); }, sens = w => (x, y) => w(x * P.sense, y * P.sense * (P.invertY ? -1 : 1)); over(G.rig, 'turn', sens); over(G.player?.cam, 'turn', sens); over(G.vehicles?.cam, 'look', sens);
    over(G.rig, 'shake', w => (p, r) => { if (P.shake > 0) { const a = G.rig.shakeAmt; w(p, r); G.rig.shakeAmt = Math.min(1.2, a + (G.rig.shakeAmt - a) * P.shake); } }); for (const c of [G.player?.cam, G.vehicles?.cam]) over(c, 'hit', w => x => w(x * P.shake));
    const cam = G.camera; if (cam) { const w = cam.updateProjectionMatrix; cam.updateProjectionMatrix = function () { const f = this.fov, k = P.fov; if (k !== 1) this.fov = Math.min(110, Math.atan(Math.tan(f * .0087266) * k) / .0087266); w.call(this); this.fov = f; }; }
    const pl = G.player; if (pl) { for (const n of ['take', 'release']) over(pl, n, w => (...a) => { const h = hud._hold; hud._hold = true; try { return w(...a); } finally { hud._hold = h; this.mode(); } }); over(pl.hud, 'say', w => t => { w(t); this.field.say(!t || t.length > 58 ? '' : t); }); over(pl.hud, 'gun', w => s => { w(s); this.gun = s || null; }); over(pl.hud, 'open', w => (...a) => { w(...a); hud.sound(this.ringOn ? 'choose' : 'open', 'weapons'); this.ringOn = true; }); over(pl.hud, 'pick', w => i => { const was = pl.hud.sel; w(i); if (was >= 0 && i !== was) hud.sound('hover', 'weapons'); }); over(pl.hud, 'close', w => () => { if (this.ringOn) hud.sound('choose', 'weapons'); this.ringOn = false; w(); }); pl.hud.root?.classList.add('quiet'); }
    over(G.pipeline, 'render', w => (...a) => { const r = w(...a); try { this.place.draw(); } catch (e) { if (!this.bad) { this.bad = true; console.error('placing', e); } } return r; }); // the see-through ship goes over the finished picture
    // a click on the scene while the tools are open on foot: fold them, take the mouse back, nothing is fired
    const cv = G.renderer?.domElement; this.lock = () => { try { cv?.requestPointerLock?.()?.catch?.(() => 0); } catch { /* the browser wants a click first */ } };
  }
  apply(k) {
    const G = this.G, P = this.hud.prefs; if (!G) return; if (k === 'fov') G.camera?.updateProjectionMatrix(); else if (k === 'crowd') { const a = G.people?.ashore?.amb; if (a) { this.want0 ??= a.want; a.want = Math.round(this.want0 * P.crowd); } } else if (k === 'traffic') { const t = G.vehicles?.traffic; if (t) { this.mov0 ??= t.moving; t.moving = Math.round(this.mov0 * P.traffic); if (t.lot && Number.isFinite(t.lot.max)) { this.lot0 ??= t.lot.max; t.lot.max = Math.round(this.lot0 * Math.min(1.25, P.traffic)); } } }
    else if (k === 'bloom' || k === 'grain') { const o = G.pipeline?.options; if (!o) return; const u = this.final(); if (u && !u.dwSet) { u.dwSet = true; const v = u.value, set = v.set; v.set = (a, b, c, d) => set.call(v, a * P.bloom, b, c, d * P.grain); } }
  }
  /** uOpt of the last pass: x = strength of bloom, w = lens and grain. */
  final() { const p = this.G.pipeline; return p.p?.final?.uniforms?.uOpt || Object.values(p).find(x => x?.final?.uniforms?.uOpt)?.final.uniforms.uOpt; }
  mine() { const G = this.G; return G.selected && (G.rig?.mode !== 'free' || G.player?.acts?.helm) ? G.selected : null; }
  person() { const G = this.G; return G.player?.on ? G.player.p : G.vehicles?.me ? G.vehicles.person : null; }
  kind() { return this.G.tools.kinds?.guns ?? this.hud.s.kinds.guns; }
  /** Middle, heading and reach of the small map. */
  here() {
    const G = this.G, H = this.H; if (!G) return H; const m = this.hud.mode, v = G.vehicles?.me, e = this.mine(), c = G.camera, f = c.matrixWorld.elements; H.a = Math.atan2(-f[10], -f[8]); H.face = H.a; H.ship = false;
    if (v && this.hud.play && m !== 'foot') { H.x = v.matrix?.[12] ?? v.pos[0]; H.z = v.matrix?.[14] ?? v.pos[2]; H.face = Math.atan2(v.R[2], v.R[0]); H.r = AIR.test(m) ? 1100 : 190 + Math.min(220, (v.speed || 0) * 7); } else if (m === 'foot' && G.player?.on) { const d = G.player.d.pos; H.x = d[0]; H.z = d[2]; H.face = G.player.d.yaw; H.r = 150; } else if (e) { const b = e.main(); H.x = b.rpos[0]; H.z = b.rpos[2]; H.r = 420 + e.len * 2.2; H.ship = true; H.face = Math.atan2(b.matrix[2], b.matrix[0]); } else { H.x = c.position.x; H.z = c.position.z; H.r = 500 + Math.min(900, Math.max(0, c.position.y) * 2); } return H;
  }
  mode() { const G = this.G; if (!G) return; const was = this.hud.mode, m = G.control === 'camera' ? 'camera' : G.control || 'ship'; if (m === was) return; this.hud.setMode(m); this.field.hint(m === 'camera' ? '' : m); }
  opened(tray) { const P = this.G?.player; if (!P) return; this.free(tray && this.hud.play); }
  /** Give the mouse to the page without letting go of the person, or take it back. */
  free(on) { const G = this.G; if (!G || !this.hud.play) return; if (on) { if (G.player) { G.player.locked = false; G.player.keys?.clear?.(); G.player.unpress?.(); } if (document.pointerLockElement) document.exitPointerLock?.(); } else if (!this.hud.tray && !this.map.open && !G.test) this.lock?.(); }
  /** A tool or kind was chosen in the interface. */
  chose(t) { const k = t.kinds ? this.hud.s.kinds[t.id] : null; if (t.group) this.hud.prefs.used(t.id + (k ? ':' + k : '')); const P = this.G?.player; if (P?.on && !this.busy && this.hud.play && P.tool !== t.id && this.hud.tray) { this.busy = true; try { P.equip(t.id, k || undefined); } finally { this.busy = false; } } }
  // ---- taking over somebody
  ray() { const G = this.G, c = G.camera, n = G.tools.ndc || { x: 0, y: 0 }, V = c.position.clone().set(n.x, n.y, .5).unproject(c).sub(c.position).normalize(); return [[c.position.x, c.position.y, c.position.z], [V.x, V.y, V.z]]; }
  /** The person under the pointer, else the nearest one, else a new one on firm ground close by. */
  takeNearest() {
    const G = this.G, P = G?.player; if (!P || P.on) return null; const pe = G.people, [o, d] = this.ray(), hit = G.solids?.raycast?.(o, d, 1500), q = G.tools.over !== false ? pe?.raycast?.(o, d, 1500) : null; let who = q && (!hit || q.dist <= hit.dist + .6) ? q.who || pe.lift?.(q) : null;
    if (!who) { const e = this.mine(), at = e ? e.main().pos : [G.camera.position.x, 0, G.camera.position.z], reach = e ? e.len * .6 + 20 : 70; let b = 1e9; for (const p of pe?.persons?.list || pe?.near?.(at[0], at[2], reach) || []) { if (!p.pos || p.alive === false || p.isPlayer || p.gone) continue; const D = Math.hypot(p.pos[0] - at[0], p.pos[2] - at[2]); if (D < reach && D < b) { b = D; who = p; } } const C = pe?.crowd; if (C?.wx) { let bi = -1; for (let i = 0; i < C.top; i++) { if (!C.st[i] || C.life?.[i] <= 0 || C.st[i] === 13) continue; const D = Math.hypot(C.wx[i] - at[0], C.wz[i] - at[2]); if (D < reach && D < b) { b = D; bi = i; } } if (bi >= 0) { const l = pe.lift?.(bi); if (l) who = l; } } }
    if (!who) { const h = hit && !hit.sea && hit.normal?.[1] > .5 && hit.dist < 400 ? hit.point : null; who = { pos: h || this.ground(G.camera.position.x, G.camera.position.z), yaw: Math.atan2(d[2], d[0]) }; if (!who.pos) { this.hud.toast('Nobody near. Point at a person, a deck or the ground'); return null; } }
    const r = P.take(who); this.mode(); return r;
  }
  /** Somewhere to stand near a point: a pavement if there is one, otherwise clear dry ground. */
  ground(x, z, far = 260) {
    const G = this.G, S = G.solids, T = G.terrain, clear = (X, Z, y0) => { const h = y0 ?? T.heightAt(X, Z); if (h < .25) return null; const g = S.groundAt(X, h + .6, Z, 1.2, 4), y = g ? g.point[1] : h; for (const k of [.5, 1.3]) for (const c of S.sphere(X, y + k, Z, .3, null) || []) if (c.depth > .03 && c.ny < .7) return null; return [X, y + .05, Z]; };
    try { const N = netOf(G), i = N?.n ? nearestNode(N, x, z, far) : -1; if (i >= 0) { const p = clear(N.x[i], N.z[i], N.y[i]); if (p && Math.hypot(p[0] - x, p[2] - z) < 90) return p; } } catch { /* no pavements here */ } for (let r = 0; r < far; r += 6) for (let i = 0, n = r ? 12 : 1; i < n; i++) { const a = i / n * 6.2832 + r, p = clear(x + Math.cos(a) * r, z + Math.sin(a) * r); if (p) return p; } return null;
  }
  // ---- going places
  /** A place to arrive: open sky and a few metres of room, looking the way that is open. -> [pos, yaw] */
  arrive(g) {
    const S = this.G.solids; if (!S?.raycast) return [g, 0]; let best = null; for (let i = 0; i < 25; i++) { const r = i ? 5 * Math.ceil(i / 8) : 0, w = i * .785 + r, q = i ? S.groundAt?.(g[0] + Math.cos(w) * r, g[1], g[2] + Math.sin(w) * r, 2.5, 4) : null, c = i ? q && q.normal?.[1] > .8 ? q.point : null : g; if (!c) continue; const o = [c[0], c[1] + 1.1, c[2]]; let near = 60, x = 0, z = 0, far = 0, dir = 0; for (let k = 0; k < 16; k++) { const a = k * .3927, d = Math.min(60, S.raycast(o, [Math.cos(a), 0, Math.sin(a)], 60)?.dist ?? 60); near = Math.min(near, d); x += Math.cos(a) * d; z += Math.sin(a) * d; } dir = Math.atan2(z, x); for (let k = -3; k <= 3; k++) { const a = dir + k * .3, d = Math.min(60, S.raycast(o, [Math.cos(a), 0, Math.sin(a)], 60)?.dist ?? 60) - Math.abs(k); if (d > far) { far = d; x = a; } } const v = Math.min(near, 4) * 3 + far * .15 + (S.raycast(o, [0, 1, 0], 14) ? 0 : 8) - r * .3; if (!best || v > best[2]) best = [c, x, v]; if (!i && v > 27) break; }
    return best || [g, 0];
  }
  travel(p, foot) {
    const G = this.G, P = G.player, V = G.vehicles, v = V?.me, name = p.name || 'there'; if (v && !foot && this.hud.play && this.hud.mode !== 'foot') { const kind = v.kind || v.spec.id || v.spec.kind, who = V.person, air = AIR.test(this.hud.mode) && !v.on; let at, yaw = 0; if (air) { const c = v.pos[1]; at = [p.x, Math.max(c, Math.max(0, G.terrain.heightAt(p.x, p.z)) + 180), p.z]; yaw = V.heading(v); } else { const g = this.ground(p.x, p.z); if (!g) return this.no(); const r = this.road(g[0], g[2]); at = r ? [r[0], r[1] + .15, r[2]] : g; yaw = r ? r[3] : 0; } const vel = air ? v.vel.slice() : [0, 0, 0], n = kind && V.spawn(kind, at, yaw, { vel }); if (!n) return this.no(); if (air && n.vel) for (let i = 0; i < 3; i++) n.vel[i] = vel[i]; const seat = n.seats.find(s => s.id === V.seat?.id) || n.seats[0], old = v; V.exit(who, { land: true }); if (who?.sit && !who.solo) for (let i = 0; i < 3; i++) who.pos[i] = at[i]; V.enter(who, n, seat); V.remove?.(old); V.cam.cut = true; G.pipeline?.cut?.(); this.after(name); return true; }
    if (P?.on && this.hud.mode === 'foot' || foot) { const g0 = this.ground(p.x, p.z); if (!g0) return this.no(); const [g, yaw] = this.arrive(g0); if (!P.on) P.take({ pos: g, yaw }); else { P.cam.yaw = yaw; const q = P.p; if (q.ref) q.detach?.(); P.acts.reset(); P.c.place(g, P.cam.yaw); if (!q.solo) for (let i = 0; i < 3; i++) { q.pos[i] = g[i]; if (q.prev) q.prev[i] = g[i]; if (q.rpos) q.rpos[i] = g[i]; } P.cam.cut?.(); G.pipeline?.cut?.(); } this.mode(); this.after(name); this.free(false); return true; }
    const c = G.camera.position, h = Math.max(0, G.terrain.heightAt(p.x, p.z)), up = G.solids.groundAt(p.x, h + 320, p.z, 0, 330)?.point[1] ?? h; G.rig.setMode('free'); this.hud.setState({ camera: 'free' }); c.set(p.x - 60, Math.max(h, up) + 45, p.z + 60); G.rig.yaw = -Math.PI / 4; G.rig.pitch = -.42; G.rig.vel?.set(0, 0, 0); G.pipeline?.cut?.(); this.after(name); return true;
  }
  road(x, z) { let b = null, bd = 80; const E = ROADS?.edges || []; for (const e of E) for (let i = 1; i < e.pts.length; i++) { const p = e.pts[i - 1], q = e.pts[i], D = Math.hypot((p[0] + q[0]) / 2 - x, (p[1] + q[1]) / 2 - z); if (D < bd) { bd = D; const a = Math.atan2(q[1] - p[1], q[0] - p[0]), o = Math.min(3, (e.width || 8) / 4); b = [(p[0] + q[0]) / 2 - Math.sin(a) * o, (p[2] + q[2]) / 2, (p[1] + q[1]) / 2 + Math.cos(a) * o, a]; } } return b; }
  no() { this.hud.toast('No firm ground there'); return false; }
  after(n) { this.map.pick = null; this.hud.toast(n); }
  // ---- beginning
  begin() { if (this.G?.mp?.active) return; const w = this.hud.prefs.start; if (w === 'ship' || !this.G?.player) return; const p = PLACES.find(q => q.id === (w === 'city' ? 'strip' : 'beach')) || PLACES[0]; this.want = { p, t: 0 }; }
  clear() { this.place.clear(); this.map.pick = null; this.hud.map_ = null; this.map.toggle(false); this.map.redo(); this.gun = null; this.field.say(''); this.stale = 0; queueMicrotask(() => { this.hud.setTool?.('look'); this.hud.setMode(this.G.control || 'ship'); this.field.hint('ship', 8); this.begin(); }); }
  resize() { this.map.size(); if (this.map.open) this.map.paint(); }
  update(dt, cam, real) {
    const t0 = performance.now(), G = this.G; real = Math.min(.1, real || .016); this.mode(); if (this.want && G.mp?.active) this.want = null; if (this.want && (this.want.t += real) > .4) { const p = this.want.p; this.want = null; if (!G.player.on) this.travel({ ...p }, true); } if (this.stale > 0 && (this.stale -= real) <= 0) this.map.redo(); this.map.bake(this.map.open ? 5 : 1.2);
    if ((this.scanT -= real) <= 0) { this.scanT = .2; this.map.scan(); if (this.map.open) this.map.paint(); } this.place.update(real); this.field.update(real, this); this.war.update(real, this); if (this.hud.visible && !(this.n = (this.n || 0) + 1 & 1)) this.map.draw(this.ring()); const ms = performance.now() - t0; this.cpu += (ms - this.cpu) * .05;
  }
  ring() { const p = this.person(), h = p?.health; if (this.hud.play && h) { const a = Math.max(0, Math.min(1, (h.aware ?? 1) * (1 - .45 * Math.min(1, h.pain || 0)))), b = Math.max(0, Math.min(1, ((h.volume ?? 1) - .5) / .5)), o = this.R ||= {}; o.a = p.alive === false ? 0 : a; o.b = b; o.ca = a > .5 ? '#86e3b0' : a > .25 ? '#ffc163' : '#ff7a6b'; o.cb = b > .4 ? '#e8606a' : '#ff3d3d'; return o; } return null; }
}
