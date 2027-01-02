// Free, orbit and chase cameras, plus driving input.
import * as THREE from 'three';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export class CameraRig {
  constructor(G, canvas) {
    this.G = G; this.cam = G.camera; this.mode = 'chase'; this.yaw = 0; this.pitch = -0.12; this.dist = 0; this.zoom = 1; this.speed = 25; this.keys = new Set(); this.snap = true; this.shakeAmt = 0; this.vel = new THREE.Vector3(); this.target = new THREE.Vector3(); this.look = new THREE.Vector2(); this.idle = 9; this.t = 0; this.fwd = new THREE.Vector3(); this.heading = 0; this.sp = 0; this.lastSel = null;
    addEventListener('keydown', e => { if (e.defaultPrevented || !this.G.camKeys()) return; if (e.ctrlKey || e.metaKey || e.altKey || e.target?.tagName === 'INPUT' && e.target.type !== 'range') return; if (e.code === 'ShiftLeft' && !e.repeat && this.mode === 'free') this.tapShift(e.timeStamp); this.keys.add(e.code); });
    addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
    let drag = false; canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => { canvas.focus(); if (e.button === 2 || e.button === 1 || (e.button === 0 && G.tools.id === 'look')) { drag = true; canvas.setPointerCapture(e.pointerId); this.moved = 0; } });
    canvas.addEventListener('pointermove', e => { if (!drag) return; this.moved += Math.abs(e.movementX) + Math.abs(e.movementY); this.turn(e.movementX, e.movementY); });
    const up = e => { if (drag) { drag = false; if (e.type === 'pointerup' && e.button === 0 && this.moved < 4) G.tools.pick(e); } }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', e => { e.preventDefault(); const k = Math.exp(clamp(e.deltaY, -200, 200) * 0.0012); if (G.tools.wheel(k)) return; if (this.mode === 'free') this.speed = clamp(this.speed / k, 2, 400); else this.zoom = clamp(this.zoom * k, 0.35, 6); }, { passive: false });
  }
  /** Two quick taps on Shift: about 300 mph through the air until Shift is tapped again. */
  tapShift(t) { if (this.boost) { this.boost = false; this.tapped = -1e9; this.G.hud?.toast?.('Normal camera speed'); } else if (t - (this.tapped ?? -1e9) < 320) { this.boost = true; this.tapped = -1e9; this.G.hud?.toast?.('Fast camera, about 300 mph. Tap Shift to slow down'); } else this.tapped = t; }
  turn(dx, dy) { const s = 0.0028; if (this.mode === 'chase') { this.look.x += dx * s; this.look.y = clamp(this.look.y + dy * s, -0.5, 1.2); this.idle = 0; } else { this.yaw += dx * s; this.pitch = clamp(this.pitch - dy * s, -1.54, 1.54); } }
  setMode(m) {
    if (m !== 'free' && !this.G.selected) this.G.selected = this.G.vessels[0] || null; if (m !== 'free' && !this.G.selected) m = 'free';
    const d = this.cam.getWorldDirection(new THREE.Vector3()); this.yaw = Math.atan2(d.z, d.x); this.pitch = Math.asin(clamp(d.y, -1, 1)); if (m === 'orbit' && this.mode !== 'orbit') this.pitch = Math.min(this.pitch, -0.14);
    this.mode = m; this.boost = false; this.zoom = 1; this.look.set(0, 0); this.snap = m === 'chase' || this.snap; this.G.pipeline?.cut();
  }
  /** As at the start of the game (hard reset). */
  reset() { this.shakeAmt = 0; this.boost = false; this.speed = 25; this.zoom = 1; this.idle = 9; this.vel.set(0, 0, 0); this.look.set(0, 0); this.keys.clear(); this.lastSel = null; this.cam.up.set(0, 1, 0); this.cam.fov = 58; this.cam.updateProjectionMatrix(); }
  shake(p, r) { const d = this.cam.position.distanceTo(_a.set(p[0], p[1], p[2])); this.shakeAmt = Math.min(1.2, this.shakeAmt + clamp(r * 3 / (d + r * 2), 0, 1) * 0.8); }
  axis(a, b, c, d) { return (this.keys.has(a) || this.keys.has(c) ? 1 : 0) - (this.keys.has(b) || this.keys.has(d) ? 1 : 0); }
  drive(dt, sel) {
    for (const e of this.G.vessels) if (e !== sel || this.mode !== 'chase') e.vessel.rudder *= Math.exp(-dt);
    if (!sel || this.mode !== 'chase' || sel.kind === 'iceberg') return; const v = sel.vessel, big = sel.len > 60, t = this.axis('KeyW', 'KeyS', 'ArrowUp', 'ArrowDown'), r = this.axis('KeyD', 'KeyA', 'ArrowRight', 'ArrowLeft');
    if (big) v.throttle = clamp(v.throttle + t * dt * 0.5, -1, 1); // telegraph: stays where it is put
    else { const g = t ? t * (this.keys.has('ShiftLeft') ? 1 : 0.85) : 0; v.throttle += (g - v.throttle) * Math.min(1, dt * (t ? 3 : 1.6)); if (Math.abs(v.throttle) < 0.01) v.throttle = 0; }
    v.rudder += (r - v.rudder) * Math.min(1, dt * (big ? 1.2 : 5));
  }
  update(dt, sel) {
    const c = this.cam, G = this.G; this.t += dt; this.idle += dt; let fov = 58;
    if (this.mode === 'free' || !sel) {
      const cp = Math.cos(this.pitch), f = this.fwd.set(Math.cos(this.yaw) * cp, Math.sin(this.pitch), Math.sin(this.yaw) * cp), r = _a.set(-Math.sin(this.yaw), 0, Math.cos(this.yaw)), sp = Math.max(this.boost ? 134 : 0, this.speed * (this.keys.has('ShiftLeft') ? 4 : 1));
      _b.set(0, 0, 0).addScaledVector(f, this.axis('KeyW', 'KeyS', 'ArrowUp', 'ArrowDown')).addScaledVector(r, this.axis('KeyD', 'KeyA', 'ArrowRight', 'ArrowLeft')); _b.y += this.axis('KeyE', 'KeyQ'); if (_b.lengthSq() > 1) _b.normalize(); this.vel.lerp(_b.multiplyScalar(sp), 1 - Math.exp(-dt * 7)); c.position.addScaledVector(this.vel, dt);
      const g = G.terrain.heightAt(c.position.x, c.position.z) + 0.8; if (c.position.y < g) c.position.y = g; c.position.y = Math.min(c.position.y, 6000); c.up.set(0, 1, 0); c.lookAt(_a.copy(c.position).add(f));
    } else {
      const b = sel.main(), m = b.matrix, P = b.rpos /* where she is drawn; b.pos moves in 60 Hz steps and made her shake against the camera */, L = sel.len; if (sel !== this.lastSel) { this.lastSel = sel; this.snap = true; }
      const small = L < 40, H = sel.bp.draft;
      if (this.mode === 'orbit') {
        const D = Math.max(14, L * 0.72) * this.zoom, cp = Math.cos(this.pitch), f = this.fwd.set(Math.cos(this.yaw) * cp, Math.sin(this.pitch), Math.sin(this.yaw) * cp); _a.set(P[0], P[1] + (small ? 0.8 : L * 0.02), P[2]); if (_a.y < 1 && sel.vessel.bodies.some(x => x.alive && x.wMaxY > 2)) _a.y = 1; /* stay above the sea until the last of her is gone */ if (this.snap) this.target.copy(_a); else this.target.lerp(_a, 1 - Math.exp(-dt * 6)); c.position.copy(this.target).addScaledVector(f, -D);
        if (this.pitch < 0.02 && this.target.y > -4) { const s = G.ocean.heightAt(c.position.x, c.position.z) + 0.9; if (c.position.y < s) c.position.y = s; } c.up.set(0, 1, 0); c.lookAt(this.target);
      } else {
        const h = Math.atan2(m[2], m[0]); let dh = h - this.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); this.heading = this.snap ? h : this.heading + dh * (1 - Math.exp(-dt * (small ? 3.2 : 1.5)));
        if (this.idle > 2.5) this.look.multiplyScalar(Math.exp(-dt * 2)); const sp = this.sp = this.snap ? Math.hypot(b.vel[0], b.vel[2]) : this.sp + (Math.hypot(b.vel[0], b.vel[2]) - this.sp) * (1 - Math.exp(-dt * 6)), k = small ? Math.max(1, L / 11) : 1 /* tug and trawler: far enough back to see over the house */, D = (small ? 10.2 * k * (k > 1 ? 1.1 : 1) + sp * 0.06 : L * 0.78) * this.zoom, up = (small ? 3.0 * k * (k > 1 ? 1.25 : 1) : L * 0.16) * Math.sqrt(this.zoom), y = this.heading + this.look.x, el = this.look.y;
        _a.set(P[0], P[1] - (small ? 0 : H * 0.3), P[2]); if (this.snap) this.target.copy(_a); else { this.target.x = _a.x; this.target.z = _a.z; this.target.y += (_a.y - this.target.y) * (1 - Math.exp(-dt * 4)); }
        _b.set(-Math.cos(y) * D * Math.cos(el), up + Math.sin(el) * D, -Math.sin(y) * D * Math.cos(el)); c.position.copy(this.target).add(_b); const s = G.ocean.heightAt(c.position.x, c.position.z) + (small ? 0.9 : 3); if (this.target.y > -12 && c.position.y < s) c.position.y = s;
        c.up.set(0, 1, 0); c.lookAt(_a.copy(this.target).add(_b.set(Math.cos(y), 0, Math.sin(y)).multiplyScalar(small ? 5 * k : L * 0.2)).setY(this.target.y + (small ? 2.1 * k : L * 0.07))); if (small) { fov = 56 + clamp(sp, 0, 26) * 0.45; const roll = clamp(-m[9], -0.6, 0.6) * 0.16; c.rotateZ(-roll); }
      }
      const g = G.terrain.heightAt(c.position.x, c.position.z) + 0.8; if (c.position.y < g) c.position.y = g; this.snap = false;
    }
    if (this.shakeAmt > 0.002) { const a = this.shakeAmt ** 1.5 * 0.035, t = this.t * 31; c.rotateX(Math.sin(t * 1.1) * a); c.rotateY(Math.sin(t * 1.37 + 2) * a); c.rotateZ(Math.sin(t * 0.83 + 4) * a * 0.7); this.shakeAmt *= Math.exp(-dt * 2.4); }
    if (Math.abs(c.fov - fov) > 0.02) { c.fov += (fov - c.fov) * Math.min(1, dt * 3); c.updateProjectionMatrix(); }
  }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
