// Player tool: shape the sea by hand. Pull a hill of water up and throw it, launch a rogue wave or a swell train, stir a whirlpool, or press the sea flat.
export const TOOLS = [{
  id: 'wave', name: 'Wave', group: 'handle', icon: '<path d="M2 17c3 0 3-2 6-2s3 2 6 2 3-2 8-2"/><path d="M3 13c2-6 6-9 11-9 4 0 6 2.4 6 5-1.6-2-4-2.2-5.4-1C13 9.5 14 12 17 12"/>',
  power: { label: 'Height', min: 1, max: 40, def: 10, unit: 'm', step: 1 },
  kinds: [['pull', 'Pull', 'Hold and drag a hill of water, let go to throw it'], ['rogue', 'Rogue wave', 'Hold to gather, drag to aim, let go'], ['swell', 'Swell train', 'A set of rolling waves'], ['whirlpool', 'Whirlpool', 'Hold and drag to place it'], ['flat', 'Flatten', 'Press the sea calm']],
  hint: 'Hold on the sea and drag, then let go',
}];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function create(G) {
  let cur = null; const pools = [];
  const alive = o => o.o[1] > 0.5 && o.d[1] < -0.01;
  /** Where the pointer meets mean sea level (the raised water itself must not feed back into the aim). */
  function spot(c, out) {
    const { o, d } = c; let t; if (alive(c)) t = Math.min(-o[1] / d[1], 1800); else if (c.hit) { out[0] = c.hit.point[0]; out[1] = c.hit.point[2]; return true; } else t = 900;
    if (c.hit && c.hit.ground && c.hit.dist < t) t = c.hit.dist; out[0] = o[0] + d[0] * t; out[1] = o[2] + d[2] * t; return Number.isFinite(out[0] + out[1]);
  }
  const wide = h => 9 + h * 1.7, splash = (x, z, h, vx = 0, vz = 0) => { try { G.waterFx?.splash?.({ pos: [x, G.ocean.heightAt(x, z), z], vel: [vx, h * 0.6, vz], radius: wide(h) * 0.5, energy: h * h * 2e4, kind: 'wave' }); } catch { /* another module, optional */ } };
  function press(c) {
    const p = [0, 0]; if (!spot(c, p)) return; const h = clamp(c.power || 10, 1, 40), kind = c.kind || 'pull', oc = G.ocean; if (cur) release(c);
    cur = { kind, h, x: p[0], z: p[1], sx: p[0], sz: p[1], vx: 0, vz: 0, t: 0, dirX: c.d[0], dirZ: c.d[2], w: null };
    if (kind === 'whirlpool') cur.w = oc.addWave({ kind, x: p[0], z: p[1], height: h, width: 35 + h * 6, grow: 5, life: 1e9 });
    else if (kind === 'flat') cur.w = oc.addWave({ kind, x: p[0], z: p[1], height: 0.96, width: 60 + h * 14, grow: 1.2, life: 1e9 });
    else cur.w = oc.addWave({ kind: 'hump', x: p[0], z: p[1], height: 0.1, width: wide(h) * (kind === 'pull' ? 1 : 1.25), grow: 0.01, foam: 0, life: 1e9 });
  }
  function hold(c, dt) {
    if (!cur) return; if (!cur.w.alive) { cur = null; return; } const p = [0, 0]; spot(c, p); cur.t += dt; const o = cur.w.o, h = cur.h = clamp(c.power || cur.h, 1, 40), k = 1 - Math.exp(-dt * 5);
    if (cur.kind === 'rogue' || cur.kind === 'swell') { cur.x = p[0]; cur.z = p[1]; o.height += (h * 0.55 - o.height) * (1 - Math.exp(-dt * 1.6)); return; }
    let mx = (p[0] - o.x) * k, mz = (p[1] - o.z) * k; const m = Math.hypot(mx, mz), lim = (cur.kind === 'pull' ? 45 : 30) * dt; if (m > lim) { mx *= lim / m; mz *= lim / m; } o.x += mx; o.z += mz; const f = 1 - Math.exp(-dt * 6); cur.vx += (mx / dt - cur.vx) * f; cur.vz += (mz / dt - cur.vz) * f;
    if (cur.kind === 'pull') { o.height += (h - o.height) * (1 - Math.exp(-dt * 1.8)); o.width = wide(h); o.foam = clamp((o.height / o.width - 0.35) * 2 + Math.hypot(cur.vx, cur.vz) * 0.03, 0, 1); G.ocean.push(o.x + cur.vx * 0.2, o.z + cur.vz * 0.2, o.width * 0.6, Math.hypot(cur.vx, cur.vz) * o.width * 0.5); }
    else if (cur.kind === 'whirlpool') { o.height = h; o.width = 35 + h * 6; } else o.width = 60 + h * 14;
  }
  function release() {
    if (!cur) return; const s = cur, o = s.w.o, oc = G.ocean; cur = null;
    if (s.kind === 'whirlpool') { s.w.life = oc.time - s.w.t0 + 45; pools.push(s.w); while (pools.length > 2) pools.shift().remove(3); return; }
    if (s.kind === 'flat') { s.w.life = (oc.time - s.w.t0 + 14) / 0.72; return; }
    if (s.kind === 'pull') {
      const v = Math.hypot(s.vx, s.vz), h = o.height; s.w.remove(1.1);
      if (v > 5) { oc.addWave({ kind: 'rogue', x: o.x, z: o.z, dirX: s.vx, dirZ: s.vz, height: h * 0.95, length: Math.max(30, o.width * 3), width: o.width * 2.2, speed: clamp(v * 1.1, 11, 42), grow: 0.9, life: 26 }); splash(o.x, o.z, h * 0.6, s.vx, s.vz); }
      else { oc.addWave({ kind: 'ring', x: o.x, z: o.z, height: h * 0.55, length: o.width * 2, width: o.width * 1.3, grow: 1 }); splash(o.x, o.z, h * 0.5); }
      return;
    }
    let dx = s.x - s.sx, dz = s.z - s.sz; if (Math.hypot(dx, dz) < 8) { dx = s.dirX; dz = s.dirZ; } const g = clamp(0.35 + s.t / 1.2, 0.35, 1), h = s.h * g; s.w.remove(2);
    if (s.kind === 'rogue') oc.addWave({ kind: 'rogue', x: s.sx, z: s.sz, dirX: dx, dirZ: dz, height: h, length: Math.max(45, h * 8), width: Math.max(70, h * 14), grow: 2, life: 45 });
    else oc.addWave({ kind: 'swell', x: s.sx, z: s.sz, dirX: dx, dirZ: dz, height: h, length: Math.max(45, h * 13), width: Math.max(150, h * 32), grow: 3, life: 80, count: 5 });
  }
  // spindrift and spray torn off breaking crests near the camera or the followed ship; a fixed number of tries per second, whatever the frame rate
  const q = {}, P = [0, 0, 0], D = [0, 0, 0], V = [0, 0, 0]; let debt = 0;
  function crests(dt) {
    const oc = G.ocean, fx = G.waterFx, W = oc.waves; if (!fx?.spray || !W.n || !(dt > 0)) { debt = 0; return; } debt = Math.min(debt + dt * 70, 6); const c = G.camera.position, w = oc.u.uWindV.value;
    for (; debt >= 1; debt--) {
      const f = oc.focus && Math.random() < 0.4 ? oc.focus : c, R = f === c ? 260 : 170; if (!W.crest(f.x, f.z, R, q)) continue; const k = Math.min(1, q.b) * clamp(q.A / 14, 0.15, 1.6), y = oc.heightAt(q.x, q.z); if (y < q.A * 0.35 || !Number.isFinite(y)) continue;
      P[0] = q.x; P[1] = y + 0.3; P[2] = q.z; const u = q.c * 0.62, g = w.z * 0.55; V[0] = q.dirX * u + w.x * g; V[1] = 1 + 1.5 * k; V[2] = q.dirZ * u + w.y * g; D[0] = w.x - q.dirX * 0.4; D[1] = 0.75; D[2] = w.y - q.dirZ * 0.4; fx.spray(P, D, 0.6 + 2.6 * k, V);
      if (fx.sheet && Math.random() < 0.10 * k) { const l = 3 + 7 * k, v = 3 + 4 * k, a = [q.x - q.dirZ * -l, y - 0.3, q.z - q.dirX * l], b = [q.x + q.dirZ * -l, y - 0.3, q.z + q.dirX * l]; a[1] = oc.heightAt(a[0], a[2]); b[1] = oc.heightAt(b[0], b[2]); if (Math.abs(a[1] - y) < 4 && Math.abs(b[1] - y) < 4) fx.sheet({ a, b, va: [q.dirX * (u + v), v * 0.8, q.dirZ * (u + v)], duration: 0.35, white: 0.7 }); }
    }
  }
  return { tools: { wave: { press, hold, release } }, step() {}, update(dt) { try { crests(dt); } catch { /* spray belongs to another module */ } }, handle() {}, clear() { cur?.w.remove(0); cur = null; for (const w of pools) w.remove(0); pools.length = 0; } };
}
