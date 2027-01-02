// Everything on the ships that lives: deck aircraft that break loose, the rig's flare, wells and moorings, lights at night, the diving submarine, sails,
// and ships prepared in the background so that adding one does not stop the game. Plug-in contract: DESIGN2.md. Costs nothing while no such ship is afloat.
import * as THREE from 'three';
import { env } from '../core/env.js';
import { DeckAir } from './lifeAir.js';
import { ShipLights } from './lifeLights.js';
import { Flames } from './lifeFlame.js';
import { RigLife, wire, wireScrap } from './lifeRig.js';
import { LooseWires } from './lifeWires.js';
import { SubLife } from './lifeSub.js';
import { SailLife, sailScrap } from './lifeSails.js';
import { prepare } from './lifeWarm.js';
import { setVeil } from './material.js';
export const TOOLS = [];
export class ShipLife {
  constructor(G) {
    this.G = G; this.group = new THREE.Group(); this.fxGroup = new THREE.Group(); this.lights = new ShipLights(G); this.flames = new Flames(); this.fxGroup.add(this.flames.mesh, this.lights.mesh); this.loose = new LooseWires(G, wire()); this.group.add(this.loose.mesh); this.map = new Map(); this.list = []; this.pullers = []; this.subHint = false; this.cpu = { step: 0, update: 0 };
    this.push = (b, V, dt) => { for (const L of this.pullers) if (L.e.vessel === V) (L.sub || L.sails).force(b, V, dt); };
  }
  sync() { // the fleet changed
    const E = this.G.vessels; for (const [e, L] of this.map) if (!E.includes(e)) { this.free(L); this.map.delete(e); }
    for (const e of E) if (!this.map.has(e)) { const L = { e, lights: this.lights.attach(e), parts: [] }, bp = e.bp; if (bp.aircraft?.length && bp.aircraft[0].model) L.parts.push(L.air = new DeckAir(this.G, e)); if (bp.flare || bp.wellhead) L.parts.push(L.rig = new RigLife(this.G, e, this)); if (bp.submersible) L.parts.push(L.sub = new SubLife(this.G, e, this)); if (e.kind === 'sailship') L.parts.push(L.sails = new SailLife(this.G, e, this)); this.map.set(e, L); }
    this.list = [...this.map.values()]; this.live = this.list.filter(L => L.parts.length); this.pullers = this.list.filter(L => L.sub || L.sails); this.nV = E.length; this.last = E[E.length - 1];
  }
  free(L) { for (const p of L.parts) p.dispose(); }
  watch() { const E = this.G.vessels; if (E.length !== this.nV || E[E.length - 1] !== this.last || this.list.length && !E.includes(this.list[0].e)) this.sync(); const F = this.G.world.forces, i = F.indexOf(this.push), need = this.pullers.some(L => L.sails || L.sub.on); if (need && i < 0) F.push(this.push); else if (!need && i >= 0) F.splice(i, 1); }
  step(dt) { this.watch(); if (!this.live.length) return; const t = performance.now(); for (const L of this.live) for (const p of L.parts) p.step(dt); this.cpu.step = performance.now() - t; }
  update(dt, camera, real) {
    setVeil(); this.watch(); if (real) this.ready.tick(real); const t = performance.now(); this.flames.begin(); for (const L of this.live) { if (L.sub) L.sub.drive(dt); for (const p of L.parts) p.update(dt, camera); } this.flames.end(); this.loose.update(dt, camera, this.G.vessels); this.lights.update(real || dt, camera, this.list, env.u.uNight.value); this.cpu.update = performance.now() - t;
  }
  handle(ev) { if (ev.type !== 'explosion' || !this.live?.length) return; for (const L of this.live) for (const p of L.parts) p.handle?.(ev); }
  /** The heat of a nuclear burst, at the moment of the light. */
  flash(f) { if (this.live) for (const L of this.live) for (const p of L.parts) p.flash?.(f); }
  clear() { for (const L of this.list) this.free(L); this.map.clear(); this.list = []; this.live = []; this.pullers = []; this.nV = -1; this.last = null; const F = this.G.world?.forces, i = F ? F.indexOf(this.push) : -1; if (i >= 0) F.splice(i, 1); this.flames.begin(); this.flames.end(); this.lights.clear(); this.loose.clear(); }
}
export function create(G) { const s = new ShipLife(G); s.nV = -1; s.live = []; if (G.pipeline) { // drawn once with everything else behind the loading screen (before the ships' own warm-up in prepare, which renders the scene), then taken out; the materials are kept
    const L = [sailScrap(), wireScrap()]; s.scraps = L; for (const o of L) { o.frustumCulled = false; o.name = 'warm'; s.group.add(o); } }
  s.ready = prepare(G); if (s.scraps) (G.pipeline.warm ||= []).push(() => { for (const o of s.scraps) { o.removeFromParent(); o.geometry.dispose(); } }); return s; }
