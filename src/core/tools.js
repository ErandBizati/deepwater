// Player tools: grab, bomb, missile, torpedo, cutter, push, props, repair, and the handlers systems register (see register()).
import * as THREE from 'three';
import { GrabView } from './grabView.js';
/** Grab slider 1..100 % -> world.grabStrength 0.01..10. 40 % is the old maximum (1), 100 % is ten times that; the low end stays gentle. */
export const grabStrength = p => Math.min(10, 0.01 + 9.99 * Math.pow(Math.min(100, Math.max(0, p)) / 100, 2.515));
export class Tools {
  constructor(G, canvas) {
    this.G = G; this.id = 'look'; this.power = { grab: 40, bomb: 9, missile: 7, torpedo: 11, cutter: 1, push: 35, repair: 12 }; this.custom = {}; this.kinds = {}; this.over = false; this.grabber = null; this.fails = 0; this.propKind = 'crate'; this.down = false; this.ndc = new THREE.Vector2(); this.ray = new THREE.Raycaster(); this.shots = []; this.group = new THREE.Group(); G.pipeline.scene.add(this.group); this.grabDist = 0; this.lastRay = null; this.gate = null; this._overrideRay = null;
    const steel = new THREE.MeshStandardMaterial({ color: 0x59636a, metalness: 0.7, roughness: 0.35 }), red = new THREE.MeshStandardMaterial({ color: 0xb3261e, roughness: 0.5 });
    const body = (r, l) => { const g = new THREE.Group(), a = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 16), steel), b = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.02, r * 1.02, l * 0.12, 16), red); a.rotation.z = b.rotation.z = -Math.PI / 2; b.position.x = l * 0.3; g.add(a, b); for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(r * 2, r * 2.6, r * 0.12), steel); f.position.x = -l * 0.5; f.rotation.x = i * Math.PI / 2; f.translateY(r * 1.6); g.add(f); } g.visible = false; this.group.add(g); return g; };
    this.pool = { missile: Array.from({ length: 6 }, () => body(0.16, 2)), torpedo: Array.from({ length: 6 }, () => body(0.27, 5)) };
    this.canvas = canvas; canvas.addEventListener('pointerdown', e => { if (e.button !== 0 || this.id === 'look') return; this.aim(e); this.down = true; this.pid = e.pointerId; try { canvas.setPointerCapture(e.pointerId); } catch {} this.press(); });
    canvas.addEventListener('pointermove', e => { this.over = true; this.aim(e); }); canvas.addEventListener('pointerleave', () => { this.over = false; });
    const up = e => { if (e.type === 'pointercancel' || e.button === 0) this.stop(); }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); addEventListener('blur', () => this.stop());
    this.view = new GrabView(G, this); // drawn after the camera has moved, so it never swims against the picture
    G.systems.push({ id: 'grabView', sys: this.view, fails: 0, off: false });
  }
  /** Ends whatever the pressed tool is doing: every way out (button up, tool change, window blur, reset) comes through here. */
  stop() { const wasDown = this.down; if (wasDown) this.call('release'); if (wasDown && this.gate) this.gate('release', this._eventInfo()); this.down = false; this.lastRay = this.lastHit = null; this.letGo(); }
  letGo() { this.gripped = false; const g = this.grabber; this.grabber = null; if (g) try { g.release?.(); } catch (e) { console.error('grab release', e); } if (this.G.world?.held) this.G.world.release(); }
  /** A handler that throws loses that one call, never the frame. */
  call(what, ...a) { const h = this.custom[this.id]; if (!h?.[what]) return undefined; try { return h[what](this.ctx(), ...a); } catch (e) { if (this.fails++ < 20) console.error('tool ' + this.id + '.' + what, e); return undefined; } }
  set(id, p) { this.stop(); this.id = id; if (Number.isFinite(p)) this.power[id] = p; this.canvas.style.cursor = id === 'look' ? '' : id === 'grab' ? 'grab' : 'crosshair'; }
  /** Systems add tools: handler { press(c), hold(c, dt), release(c), hover(c) every frame while idle, wheel(c, k) -> true when used }, c = { o, d, hit, power, kind, G }. */
  register(id, h) { this.custom[id] = h; }
  setKind(id, k) { this.kinds[id] = k; }
  ctx(id = this.id) { const { o, d } = this.dir(), hit = this.target(o, d); if (hit) this.lastHit = hit.point; return { o, d, hit, power: this.power[id] ?? this.G.hud?.powerOf?.(id), kind: this.kinds[id] ?? this.G.hud?.s?.kinds?.[id], G: this.G }; }
  setPower(id, v) { this.power[id] = v; if (id === 'grab') this.G.world.grabStrength = grabStrength(v); }
  aim(e) { this.ndc.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); }
  dir() { if (this._overrideRay) return this._overrideRay; this.ray.setFromCamera(this.ndc, this.G.camera); const r = this.ray.ray; return { o: r.origin.toArray(), d: r.direction.toArray() }; }
  _eventInfo(dt = 0) { const { o, d } = this.dir(), id = this.id, kind = this.kinds[id] ?? (id === 'prop' ? this.propKind : this.G.hud?.s?.kinds?.[id]) ?? '', power = this.power[id] ?? this.G.hud?.powerOf?.(id) ?? null; return { id, kind, power, dt, o, d }; }
  /** Executes a validated remote tool event from multiplayer without re-entering gate(). */
  applyRemote(ev) {
    if (!ev || !ev.id || ev.id === 'look') return;
    const prevId = this.id, prevKind = this.kinds[ev.id], prevPower = this.power[ev.id], prevProp = this.propKind, prevGate = this.gate, prevRay = this._overrideRay;
    const phase = ev.phase || 'press';
    try {
      this.gate = null;
      this.id = ev.id;
      if (ev.kind) { this.kinds[ev.id] = ev.kind; if (ev.id === 'prop') this.propKind = ev.kind; }
      if (Number.isFinite(Number(ev.power))) this.power[ev.id] = Number(ev.power);
      if (Array.isArray(ev.o) && Array.isArray(ev.d)) this._overrideRay = { o: ev.o.slice(0, 3), d: ev.d.slice(0, 3) };
      const { o, d } = this.dir();
      const hit = ev.hit || this.target(o, d);
      if (this.custom[ev.id]) {
        const h = this.custom[ev.id];
        const ctx = { o, d, hit, power: this.power[ev.id] ?? this.G.hud?.powerOf?.(ev.id), kind: this.kinds[ev.id] ?? this.G.hud?.s?.kinds?.[ev.id], G: this.G };
        if (phase === 'press' && h.press) h.press(ctx);
        else if (phase === 'hold' && h.hold) h.hold(ctx, Number(ev.dt) || 0.016);
        else if (phase === 'release' && h.release) h.release(ctx);
      } else if (phase === 'press') {
        const G = this.G;
        if (ev.id === 'missile') this.fire('missile', o, d, hit);
        else if (hit) {
          const p = hit.point;
          if (ev.id === 'bomb') { const k = hit.sea ? 1.2 : Math.min(1, this.power.bomb * 0.12); G.world.explode([p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k], this.power.bomb, 1); }
          else if (ev.id === 'torpedo') this.fire('torpedo', o, d, hit);
          else if (ev.id === 'prop') G.world.spawnProp(this.propKind, [p[0], p[1] + 4, p[2]], [0, 0, 0]);
          else if (ev.id === 'repair' && hit.vessel) G.world.repair(hit.vessel);
        }
      } else if (phase === 'hold' && (ev.id === 'push' || ev.id === 'cutter')) {
        const dt = Number(ev.dt) || 0.016, G = this.G;
        if (ev.id === 'push') {
          const q = this.solid(o, d, 1500), h = q && !q.vessel && !q.prop ? null : q;
          if (q?.kind === 'building' || q?.kind === 'prop2') G.city?.shove?.(q, d, this.power.push, dt);
          else if (G.people?.shove?.(o, d, 80 + this.power.push * 7, q ? q.dist + .5 : 200)) {}
          else if (h) { const mass = h.vessel ? h.vessel.bodies[h.body?.index ?? h.body].mass : h.prop.mass, J = mass * this.power.push * 0.0014 * dt * 60 * 0.6; G.world.push(h.point, [d[0] * J, d[1] * J * 0.4, d[2] * J]); }
        } else if (ev.id === 'cutter' && hit) {
          const w = this.power.cutter, a = Math.max(0, hit.dist - 25), b = hit.dist + 45;
          const A = [o[0] + d[0] * a, o[1] + d[1] * a, o[2] + d[2] * a], B = [o[0] + d[0] * b, o[1] + d[1] * b, o[2] + d[2] * b];
          if (hit.kind === 'building' || hit.kind === 'prop2') G.city?.cut?.(A, B, w * 0.5); else G.world.cut(A, B, w * 0.5);
        }
      }
    } catch (e) {
      if (this.fails++ < 20) console.error('remote tool ' + ev.id + '.' + phase, e);
    } finally {
      this._overrideRay = prevRay;
      this.gate = prevGate;
      this.id = prevId;
      if (prevKind === undefined) delete this.kinds[ev.id]; else this.kinds[ev.id] = prevKind;
      if (prevPower === undefined) delete this.power[ev.id]; else this.power[ev.id] = prevPower;
      this.propKind = prevProp;
    }
  }
  wheel(k) { if (this.id === 'grab' && this.down && (this.grabber || this.G.world.held)) { this.grabDist = Math.max(3, this.grabDist * k); return true; } if (this.custom[this.id]?.wheel) return this.call('wheel', k) === true; return false; }
  /** Nearest thing the hand can take: ships and props, or anything a system offers through raycast() + grab() (people). */
  graspable(o, d, max = 1500) {
    let best = this.G.world.raycast(o, d, max), by = null; for (const s of this.G.systems) if (!s.off && s.sys.raycast && s.sys.grab) { let h = null; try { h = s.sys.raycast(o, d, best ? best.dist : max); } catch (e) { if (this.fails++ < 20) console.error(s.id + '.raycast', e); } if (h && (!best || h.dist < best.dist)) { best = h; by = s.sys; } }
    if (best) { best.by = by; const w = this.G.ocean.heightAt(best.point[0], best.point[2]); best.wet = best.point[1] < w; } return best;
  }
  /** Nearest solid thing on a ray: ships, loose objects, buildings, vehicles, people, monsters, land. Whoever is being played is passed through. */
  solid(o, d, max) { const G = this.G; if (!G.solids) return G.world.raycast(o, d, max); const P = G.player, h = G.solids.raycast(o, d, max, { skip: P?.on ? P.person || null : null }); if (h && h.kind === 'ground') h.ground = true; return h; }
  /** First thing under the pointer: anything solid, or the sea. */
  target(o, d, max = 3000) {
    const G = this.G, h = this.solid(o, d, max); let lim = h ? h.dist : max, t = 0, s = 0.5; const above = o[1] > G.ocean.heightAt(o[0], o[2]);
    while (t < lim) { const n = t + s, x = o[0] + d[0] * n, y = o[1] + d[1] * n, z = o[2] + d[2] * n, g = G.terrain.heightAt(x, z), w = above ? G.ocean.heightAt(x, z) : -1e9, f = Math.max(g, w);
      if (y < f) { let a = t, b = n; for (let i = 0; i < 8; i++) { const m = (a + b) / 2, X = o[0] + d[0] * m, Z = o[2] + d[2] * m; if (o[1] + d[1] * m < Math.max(G.terrain.heightAt(X, Z), above ? G.ocean.heightAt(X, Z) : -1e9)) b = m; else a = m; } if (b < lim) return { point: [o[0] + d[0] * b, o[1] + d[1] * b, o[2] + d[2] * b], dist: b, normal: [0, 1, 0], sea: w > g, ground: g >= w }; break; }
      t = n; s = Math.max(0.5, Math.min(30, Math.abs(y - f) * 0.4)); }
    return h;
  }
  pick(e) { this.aim(e); const { o, d } = this.dir(), h = this.target(o, d, 4000), C = this.G.city; C?.select?.(h?.kind === 'building' ? h : null); if (h && h.vessel) { const v = this.G.vessels.find(x => x.vessel === h.vessel); if (v) this.G.actions.select(v); } }
  /** Every third frame: which building is under the pointer (the city draws its outline and panel). */
  lookAt() {
    const C = this.G.city; if (!C?.hover || (this.lookN = (this.lookN | 0) + 1) % 3) return; const free = this.over && !this.down && !this.G.player?.on; if (!free) { if (this.looked) { this.looked = false; C.hover(null); } return; }
    const { o, d } = this.dir(), h = this.solid(o, d, 4000), w = h && h.kind === 'building'; if (w || this.looked) C.hover(w ? h : null); this.looked = !!w;
  }
  press() {
    if (this.gate && !this.gate('press', this._eventInfo())) { this.down = false; return; }
    if (this.custom[this.id]) { this.call('press'); return; }
    const G = this.G, { o, d } = this.dir(), h = this.target(o, d);
    if (this.id === 'grab') { const q = this.graspable(o, d), S = G.world.grabStrength = grabStrength(this.power.grab); if (!q) return; this.grabDist = q.dist; if (q.by) { if (q.by.grab(q, S) !== false) this.grabber = q.by; } else G.world.grab(q); this.canvas.style.cursor = 'grabbing'; return; }
    if (this.id === 'missile') { this.fire('missile', o, d, h); return; } if (!h) return; const p = h.point;
    if (this.id === 'bomb') { const k = h.sea ? 1.2 : Math.min(1, this.power.bomb * 0.12); G.world.explode([p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k], this.power.bomb, 1); }
    else if (this.id === 'torpedo') this.fire('torpedo', o, d, h);
    else if (this.id === 'prop') { if (G.world.props.reduce((n, p) => n + (p.kind !== 'container' && p.kind !== 'container40'), 0) > 150) { G.hud.toast('That is enough loose props'); return; } G.world.spawnProp(this.propKind, [p[0], p[1] + 4, p[2]], [0, 0, 0]); }
    else if (this.id === 'repair') { if (h.vessel) { G.world.repair(h.vessel); G.hud.toast('Repaired'); } else G.hud.toast('Point at a vessel to repair it'); }
  }
  fire(kind, o, d, h) {
    const G = this.G, m = this.pool[kind].find(x => !x.visible); if (!m) return; const s = { kind, m, r: this.power[kind], t: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), aim: h ? h.point.slice() : null, em: null };
    if (kind === 'missile') { s.p.fromArray(o).addScaledVector(_v.fromArray(d), 3); s.p.y -= 0.7; s.v.fromArray(d).multiplyScalar(60); if (h && h.dist < 12) { G.world.explode(h.point, s.r, 1); return; } s.em = G.effects.addEmitter({ kind: 'steam', pos: s.p.clone(), dir: _v.clone().negate(), rate: 2.2, size: 0.5 }); }
    else {
      _v.set(s.aim[0] - o[0], 0, s.aim[2] - o[2]); const D = _v.length(); _v.normalize(); const run = Math.max(20, Math.min(D - 12, 260)); s.p.set(s.aim[0] - _v.x * Math.min(run, D), 0, s.aim[2] - _v.z * Math.min(run, D)); let keel = 4; if (h.vessel) keel = Math.min(5, h.vessel.bp.draft * 0.6); s.keel = Math.max(0.4, Math.min(keel, -G.terrain.heightAt(s.p.x, s.p.z) - 0.8)); if (G.terrain.heightAt(s.p.x, s.p.z) > -1) { G.hud.toast('Not enough water for a torpedo here'); return; }
      s.p.y = G.ocean.heightAt(s.p.x, s.p.z) - s.keel; s.v.copy(_v).multiplyScalar(24); s.em = G.effects.addEmitter({ kind: 'bubbles', pos: s.p.clone(), dir: new THREE.Vector3(0, 1, 0), rate: 1.5, size: 0.8 }); G.world.emit('splash', [s.p.x, 0, s.p.z], 1);
    }
    m.visible = true; this.shots.push(s);
  }
  end(s, boom) { s.m.visible = false; if (s.em) s.em.remove(); if (boom) this.G.world.explode([s.p.x, s.p.y, s.p.z], s.r, s.kind === 'torpedo' ? 1.3 : 1); }
  clear() { for (const s of this.shots) try { this.end(s, false); } catch {} this.shots.length = 0; this.stop(); this.view.clear(); this.G.audio?.clear?.(); for (const k in this.pool) for (const m of this.pool[k]) m.visible = false; }
  update(real, dt) {
    try { this.G.audio?.scan?.(this.G, dt); } catch (e) { if (this.fails++ < 20) console.error('sound scan', e); } const G = this.G, cu = this.custom[this.id];
    if (this.down && dt > 0 && this.gate && !this.gate('hold', this._eventInfo(dt))) { this.stop(); return; }
    if (cu) { if (this.down) { if (dt > 0) this.call('hold', dt); } else if (cu.hover && this.over) this.call('hover'); } if (this.down && !cu) {
      const { o, d } = this.dir();
      if (this.id === 'grab') { if (this.grabber || G.world.held) { const t = [o[0] + d[0] * this.grabDist, o[1] + d[1] * this.grabDist, o[2] + d[2] * this.grabDist]; if (this.grabber) { try { this.grabber.dragTo?.(t, G.world.grabStrength); } catch (e) { console.error('grab', e); this.letGo(); } } else G.world.dragTo(t); this.gripped = true; } else if (this.gripped) { this.gripped = false; this.canvas.style.cursor = 'grab'; G.hud.toast('The grip tore out'); } }
      else if (this.id === 'push' && dt > 0) { const q = this.solid(o, d, 1500), h = q && !q.vessel && !q.prop ? null : q; if (q?.kind === 'building' || q?.kind === 'prop2') G.city?.shove?.(q, d, this.power.push, dt); else if (G.people?.shove?.(o, d, 80 + this.power.push * 7, q ? q.dist + .5 : 200)) { /* a person was in the way and took it */ } else if (h) { const mass = h.vessel ? h.vessel.bodies[h.body?.index ?? h.body].mass : h.prop.mass, J = mass * this.power.push * 0.0014 * dt * 60 * 0.6; G.world.push(h.point, [d[0] * J, d[1] * J * 0.4, d[2] * J]); } }
      else if (this.id === 'cutter') { // slices along the stroke, right through
        const l = this.lastRay && this.lastRay.d, w = this.power.cutter, h = this.solid(o, d, 1500), wall = h && (h.kind === 'building' || h.kind === 'prop2');
        if (h) { this.lastHit = h.point; let n = 1; if (l) { const a = Math.hypot(d[0] - l[0], d[1] - l[1], d[2] - l[2]) * h.dist; n = Math.min(12, Math.max(1, Math.ceil(a / Math.max(0.6, w)))); }
          for (let i = 1; i <= n; i++) { const k = i / n, q = l ? [l[0] + (d[0] - l[0]) * k, l[1] + (d[1] - l[1]) * k, l[2] + (d[2] - l[2]) * k] : d, a = Math.max(0, h.dist - 25), b = h.dist + 45; const A = [o[0] + q[0] * a, o[1] + q[1] * a, o[2] + q[2] * a], B = [o[0] + q[0] * b, o[1] + q[1] * b, o[2] + q[2] * b]; if (wall) G.city?.cut?.(A, B, w * 0.5); else G.world.cut(A, B, w * 0.5); }
          this.sparkAt = (this.sparkAt || 0) - real; if (this.sparkAt <= 0) { this.sparkAt = 0.07; G.effects.handle({ type: 'impact', pos: h.point, strength: 0.35, normal: h.normal }); } }
        this.lastRay = h ? { d } : null;
      }
    }
    this.lookAt(); if (dt <= 0) return;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]; s.t += dt; if (s.kind === 'missile') s.v.multiplyScalar(1 + dt * 1.6).clampLength(0, 190); else { const y = G.ocean.heightAt(s.p.x, s.p.z) - s.keel; s.v.y = (y - s.p.y) * 2; }
      const L = s.v.length() * dt, d = _v.copy(s.v).normalize().toArray(), o = s.p.toArray(); let hit = this.solid(o, d, L + 0.5), boom = !!hit; if (hit) s.p.fromArray(hit.point).addScaledVector(_v, Math.min(1.2, s.r * 0.12)); else s.p.addScaledVector(s.v, dt);
      if (!boom && s.p.y < G.terrain.heightAt(s.p.x, s.p.z) + 0.2) boom = true; if (!boom && s.kind === 'missile' && s.p.y < G.ocean.heightAt(s.p.x, s.p.z) - 0.5) boom = true;
      s.m.position.copy(s.p); s.m.quaternion.setFromUnitVectors(X, _v.copy(s.v).normalize()); if (s.em) s.em.pos.copy(s.p); if (s.kind === 'torpedo') G.ocean.wake(s.p.x, s.p.z, d[0], d[2], 1.2, 6, 0.6);
      if (boom || s.t > (s.kind === 'missile' ? 14 : 22)) { this.end(s, boom); this.shots.splice(i, 1); }
    }
  }
}
const _v = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0);
