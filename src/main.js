// Deepwater: joins ocean, sky, ships, simulation, world, effects and interface. See DESIGN.md.
import { LOOKS, loadPrefs, savePrefs, clean } from './core/prefs.js';
import { NearPlane } from './core/nearPlane.js';
import { hookShaders, startShaders, shaderStats, packShaders, shaderPhase } from './core/shaders.js';
import { thriftyUploads } from './core/uploads.js';
import * as THREE from 'three';
import { env } from './core/env.js';
import { Hud } from './ui/hud.js';
import { CameraRig } from './core/cameraRig.js';
import { Tools } from './core/tools.js';
import { Pipeline } from './post/pipeline.js';
import { Sky } from './sky/sky.js';
import { Ocean } from './ocean/ocean.js';
import { Terrain } from './world/terrain.js';
import { World } from './sim/world.js';
import { Solids } from './core/solids.js';
import { Factions } from './core/factions.js';
import { BLUEPRINTS } from './ship/blueprints.js';
import { VESSELS } from './ship/catalog.js';
import { VesselView } from './ship/view.js';
import { warmUpAsync } from './sim/warmup.js';
import { prepare } from './ship/lifeWarm.js';
import { breathe } from './core/breathe.js';
import { Effects, hullAnchor } from './fx/effects.js';
import { AudioEngine } from './fx/audio.js';
import { MainMenu } from './ui/menu.js';
import { MultiplayerManager } from './mp/mode.js';

// an opaque canvas: the browser never has to blend the game with the page behind it
const Q = new URLSearchParams(location.search), canvas = document.getElementById('view');
const CTX = c => c.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }) || undefined;
const ctx = CTX(canvas); let linking = { first: Promise.resolve(), all: Promise.resolve(), queued: Promise.resolve(), go() {}, quiet() {} }; if (ctx) { thriftyUploads(ctx); hookShaders(ctx, Q.has('shaders')); if (!Q.has('nolink')) linking = startShaders(); } // before anything else: the driver builds all shaders on its own threads meanwhile

// Version 2 systems plug in here. Each module exports create(G) -> system and TOOLS (toolbar entries). See DESIGN2.md.
const SYSTEMS = [['waterFx', './fx/water.js'], ['weapons', './sim/weapons.js'], ['substances', './sim/substances.js'], ['disasters', './sim/disasters.js'], ['people', './people/people.js'], ['objects', './sim/objects.js'], ['waves', './ocean/waveTool.js'], ['shipLife', './ship/shipLife.js'],
  // version 5, see DESIGN3.md
  ['city', './city/city.js'], ['bodyHealth', './people/health.js'], ['vehicles', './vehicles/vehicles.js'], ['guns', './combat/guns.js'], ['navalWar', './combat/navalWar.js'], ['monsters', './monsters/monsters.js'], ['magic', './magic/magic.js'], ['aliens', './aliens/aliens.js'], ['oddities', './oddities/oddities.js'], ['landTools', './world/landTools.js'], ['fire', './fx/fire/fire.js'], ['streets', './streets/index.js'], ['player', './player/player.js']];
let _loadedMods = 0;
const mods = await Promise.all(SYSTEMS.map(async ([id, path]) => { try { const mod = await import(path); _loadedMods++; window.__dwBoot?.set(0.04 + 0.22 * (_loadedMods / SYSTEMS.length), `Loading systems (${_loadedMods}/${SYSTEMS.length})…`); return { id, mod }; } catch (e) { _loadedMods++; console.warn('system not loaded: ' + id + ': ' + e.message); return null; } }));
if (!mods.some(m => m?.id === 'navalWar')) await import('./combat/plainMounts.js').then(m => m.plainMounts(BLUEPRINTS)).catch(e => console.warn('guns of the warships: ' + e.message)); // nobody draws live mounts: bake them
const extraTools = mods.flatMap(m => m?.mod.TOOLS || []);
const NAMES = { ...Object.fromEntries(VESSELS.map(v => [v[0], v[1]])), liner: 'RMS Titanic', tug: 'Harbour tug' };
const settings = { quality: Q.get('q') || 'ultra', renderScale: Number(Q.get('scale')) || 1, exposure: 0, volume: 0.7, muted: false, rays: Q.get('rays') || 'off', gore: Q.get('gore') || 'full', ...Object.fromEntries(LOOKS.map(k => [k, Q.get(k) || 'on'])) };
env.quality = settings.quality;
// what the player set for good; tests always start from the standard scene
const KINDS = VESSELS.map(v => v[0]).filter(k => k !== 'iceberg'), prefs = Q.has('test') && !Q.has('prefs') ? { start: {} } : loadPrefs(KINDS), keep = () => { if (!Q.has('test') || Q.has('prefs')) savePrefs(prefs); };
const STANDARD = { kind: 'speedboat', timeOfDay: env.timeOfDay, wind: env.wind, cloudCover: env.cloudCover, storm: env.storm }, startScene = () => ({ ...STANDARD, ...prefs.start });
{ const { kind, ...w } = startScene(); Object.assign(env, w); if (prefs.volume !== undefined) settings.volume = prefs.volume; if (prefs.muted !== undefined) settings.muted = prefs.muted; if (prefs.gore && !Q.has('gore')) settings.gore = prefs.gore; for (const k of LOOKS) if (prefs[k] && !Q.has(k)) settings[k] = prefs[k]; }

const G = window.DW = { env, THREE, vessels: [], selected: null, paused: false, timeScale: 1, settings, fps: 0, cpu: {}, systems: [], shaders: { stats: shaderStats, pack: packShaders },
  sim: { wetAt: (x, y, z, out) => G.world?.wetAt(x, y, z, out) || 0 } /* depth below the water that is really there, rooms of ships included; 0 = dry */ };
const callbacks = {
  onTool: (id, power) => G.tools?.set(id, power), onPower: (id, v) => G.tools?.setPower(id, v), onPropKind: k => { if (G.tools) G.tools.propKind = k; },
  onSpawn: kind => (G.shipLife?.ready?.want(kind) ?? Promise.resolve()).catch(() => 0).then((n => () => { if (n === resets) spawnAhead(kind); })(resets)), onWeather: w => setWeather(w), onPreset: (id, v) => setWeather(v, true),
  onPause: p => { G.paused = p; }, onTimeScale: s => { G.timeScale = s; }, onReset: () => reset(), onHardReset: () => hardReset(), onWaves: w => G.ocean?.setWaveControl?.(w), onToolKind: (id, kind) => G.tools?.setKind(id, kind),
  onStart: s => { // null: back to the standard scene
    prefs.start = s ? clean({ start: { ...prefs.start, ...s } }, KINDS).start : {}; keep(); hud.setState({ start: startScene() }); G.shipLife?.ready?.want(startScene().kind)?.catch?.(() => 0);
  },
  onStartNow: () => { const n = resets; (G.shipLife?.ready?.want(startScene().kind) ?? Promise.resolve()).catch(() => 0).then(() => { if (n === resets) hardReset(); }); },
  onCamera: m => G.rig?.setMode(m), onSettings: s => { if ('volume' in s) prefs.volume = s.volume; if ('muted' in s) prefs.muted = s.muted; if ('gore' in s) prefs.gore = s.gore; const looks = LOOKS.filter(k => k in s); for (const k of looks) prefs[k] = s[k]; if ('volume' in s || 'muted' in s || 'gore' in s || looks.length) keep(); if ('renderScale' in s) auto.on = false; applySettings(s); },
  onMenu: () => { if (G.mp?.active && G.mp.state !== 'idle') G.mp.togglePauseMenu(); else G.menu?.show('main'); },
  onVessel: (what, id) => {
    const e = G.vessels.find(x => x.vessel.id === id) || G.selected;
    if (what === 'deselect') { select(null); return; } if (!e) return;
    if (what === 'remove') removeVessel(e);
    else if (what === 'horn') G.audio.horn(e.main().pos, length(e.bp));
    else { select(e); G.rig.setMode(what === 'drive' ? 'chase' : 'orbit'); hud.setState({ camera: G.rig.mode }); }
  },
};
const hud = G.hud = new Hud(document.getElementById('ui'), callbacks, { extraTools, vessels: VESSELS, features: { rays: [['off', 'Off'], ['shadows', 'Shadows'], ['on', 'Full']], gore: true, ...Object.fromEntries(LOOKS.map(k => [k, true])) } });
const paint = () => new Promise(r => { let done = false; const f = () => { if (!done) { done = true; setTimeout(r, 0); } }; requestAnimationFrame(f); setTimeout(f, 60); });
const mark = l => { if (Q.has('test')) console.log('stage', Math.round(performance.now()), '  ' + l); };
const stage = async (progress, label) => { if (Q.has('test')) console.log('stage', Math.round(performance.now()), label); hud.setState({ loading: { progress, label } }); window.__dwBoot?.done(); await paint(); };
const length = bp => bp.nx * bp.cell;

// ------------------------------------------------------------------------------------------------ vessels
function mainBody(v) { let b = v.bodies[0]; for (const x of v.bodies) if (x.alive && (!b.alive || x.mass > b.mass)) b = x; return b; }
const shapes = new Map();
function blueprint(kind) { if (kind === 'iceberg') return BLUEPRINTS.iceberg(1 + (G.bergs = ((G.bergs || 0) % 4) + 1)); if (!shapes.has(kind)) shapes.set(kind, BLUEPRINTS[kind]()); return shapes.get(kind); }

/** Does the outline of a new hull at this place cut into a hull that is there already? Separating axes of two boxes seen from above. */
function hullsMeet(bp, x, z, yaw) {
  const c = Math.cos(yaw), n = Math.sin(yaw), A = [x, z, c, -n, length(bp) / 2 + 1, bp.nz * bp.cell / 2 + 1];
  for (const e of G.vessels) for (const b of e.vessel.bodies) { if (!b.alive || !b.M) continue; const M = b.M, l = Math.hypot(M[0], M[2]); if (l < .3) { if (Math.hypot(b.pos[0] - x, b.pos[2] - z) < b.radius + A[4]) return true; continue; }
    const mx = (b.min[0] + b.max[0]) / 2, my = (b.min[1] + b.max[1]) / 2, mz = (b.min[2] + b.max[2]) / 2, B = [M[0] * mx + M[4] * my + M[8] * mz + M[12], M[2] * mx + M[6] * my + M[10] * mz + M[14], M[0] / l, M[2] / l, (b.max[0] - b.min[0]) / 2, (b.max[2] - b.min[2]) / 2], dx = B[0] - x, dz = B[1] - z; let apart = false;
    for (const [ax, az] of [[A[2], A[3]], [-A[3], A[2]], [B[2], B[3]], [-B[3], B[2]]]) { let r = 0; for (const o of [A, B]) r += Math.abs(o[2] * ax + o[3] * az) * o[4] + Math.abs(-o[3] * ax + o[2] * az) * o[5]; if (Math.abs(dx * ax + dz * az) > r) { apart = true; break; } } if (!apart) return true; }
  return false;
}
/** Two hulls never begin inside each other: a taken place moves to the nearest free water. No place given: clear of everything, in water deep enough. */
function freePlace(bp, kind, x, z, yaw) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return startPlace(kind); if (!hullsMeet(bp, x, z, yaw)) return [x, z]; const need = Math.min(bp.draft + 1, -G.terrain.heightAt(x, z)), L = length(bp);
  for (let r = 10; r < 900; r += 10) for (let i = 0; i < 16; i++) { const a = yaw + Math.PI / 2 + i / 16 * 6.2832, X = x + Math.cos(a) * r, Z = z - Math.sin(a) * r; if (hullsMeet(bp, X, Z, yaw)) continue; let deep = true; for (const q of [0, -.45, .45]) if (G.terrain.heightAt(X + Math.cos(yaw) * L * q, Z - Math.sin(yaw) * L * q) > -need) deep = false; if (deep) return [X, Z]; }
  return [x, z];
}
function addVessel(kind, x, z, yaw = 0) {
  const bp = blueprint(kind); [x, z] = freePlace(bp, kind, x, z, yaw); const vessel = G.world.spawn(bp, { x, z, yaw }), view = new VesselView(vessel, { renderer: G.renderer });
  G.pipeline.scene.add(view.group); G.pipeline.fxScene.add(view.fxGroup);
  const e = { kind, bp, vessel, view, smoke: [], main: () => mainBody(vessel), beam: bp.nz * bp.cell, len: length(bp), tag: kind };
  e.movers = [];
  for (const f of bp.funnels || []) if (kind !== 'speedboat') {
    const em = G.effects.addEmitter({ kind: 'funnelSmoke', pos: new THREE.Vector3(), dir: new THREE.Vector3(0, 1, 0), rate: 0, size: Math.max(1, f.radius * 1.3) }); if (em) e.smoke.push({ em, f });
  }
  G.vessels.push(e); return e;
}
function removeVessel(e) {
  for (const s of e.smoke) s.em.remove(); G.world.remove(e.vessel); G.pipeline.scene.remove(e.view.group); G.pipeline.fxScene.remove(e.view.fxGroup); e.view.dispose();
  G.vessels.splice(G.vessels.indexOf(e), 1); if (G.selected === e) select(G.vessels[0] || null);
}
function select(e) { G.selected = e; if (!e && G.rig.mode !== 'free') { G.rig.setMode('free'); hud.setState({ camera: 'free' }); } if (!e) hud.setState({ vessel: null, driving: null }); }
function clearSpot(x, z, r, minDepth) {
  for (let i = 0; i < 17; i++) { const a = i * .785, q = i ? (i < 9 ? .5 : 1) * r : 0; if (G.terrain.heightAt(x + Math.cos(a) * q, z + Math.sin(a) * q) > -minDepth) return false; }
  for (const e of G.vessels) for (const b of e.vessel.bodies) if (b.alive && Math.hypot(b.pos[0] - x, b.pos[2] - z) < r + e.len * 0.5) return false; return true;
}
function spawnAhead(kind) {
  if (G.vessels.length >= 7) { hud.toast('Seven vessels at most. Remove one first.'); return null; }
  const bp = blueprint(kind), c = G.camera, f = c.getWorldDirection(new THREE.Vector3()); f.y = 0; f.normalize(); const L = length(bp), yaw = Math.atan2(-f.x, -f.z) , need = bp.draft + 2;
  for (let d = L * 0.75 + 15; d < 2400; d += Math.max(20, L * 0.3)) for (const a of [0, .35, -.35, .8, -.8, 1.4, -1.4]) {
    const ca = Math.cos(a), sa = Math.sin(a), x = c.position.x + (f.x * ca - f.z * sa) * d, z = c.position.z + (f.x * sa + f.z * ca) * d;
    if (clearSpot(x, z, L * 0.55, need)) { const e = addVessel(kind, x, z, yaw); hud.toast(`${NAMES[kind]} added`); if (kind !== 'iceberg') select(e); return e; }
  }
  hud.toast('No water deep enough nearby'); return null;
}
function layout() { // opening scene: speedboat in the turquoise edge, liner in deep water
  const liner = addVessel('liner', 330, -210, 0.35); if (Q.get('ships') === 'liner') { select(liner); return liner; }
  const kind = startScene().kind; if (kind === 'liner') { select(liner); return liner; }
  const [x, z] = startPlace(kind), boat = addVessel(kind, x, z, -0.05); boat.vessel.throttle = 0; select(boat); return boat;
}
function startPlace(kind) { // small craft at the turquoise edge, big ships in the nearest water that is deep and wide enough, clear of the liner
  const bp = blueprint(kind), L = length(bp); if (L < 40) return [800, 70];
  for (let r = 0; r < 3000; r += 50) for (let i = 0, n = r ? 16 : 1; i < n; i++) { const a = i / n * 6.2832, x = 620 + Math.cos(a) * r, z = 90 + Math.sin(a) * r; if (clearSpot(x, z, L * .6 + 25, bp.draft + 4)) return [x, z]; }
  return [-600, 400];
}
// One system failing must never take the game down: it is cleared, and switched off if it keeps failing.
function guard(s, what, ...a) { if (s.off || !s.sys[what]) return; try { s.sys[what](...a); } catch (e) { console.error(s.id + '.' + what, e); s.fails++; try { s.sys.clear?.(); } catch {} if (s.fails > 5) { s.off = true; hud.toast('Something glitched. Use Hard reset to bring everything back.'); } } }
/** Back to the opening scene: throws away every piece of simulation state and rebuilds it, with the player's starting vessel, weather and hour, and the standard wind direction, tool and camera. Only sound and picture settings stay. Reloads the page if even that fails. */
let resets = 0;
function hardReset() {
  resets++;
  try {
    const tryAll = f => { try { f(); } catch (e) { console.warn('hard reset', e.message); } };
    tryAll(() => G.tools.clear()); G.factions.calm(); tryAll(() => G.terrain.restore?.()); for (const s of G.systems) tryAll(() => s.sys.clear?.());
    for (const e of [...G.vessels]) { tryAll(() => { for (const s of e.smoke) s.em.remove(); }); G.pipeline.scene.remove(e.view.group); G.pipeline.fxScene.remove(e.view.fxGroup); tryAll(() => e.view.dispose()); } G.vessels.length = 0; G.selected = null;
    G.world = new World({ ocean: G.ocean, terrain: G.terrain }); G.debris.world = G.world; /* the view of loose things is kept: building it again took 20 ms */
    G.effects.clear(); G.effects.emitters.length = 0; G.bergs = 0; G.ocean.ripples.clear(); G.ocean.clearWaves?.(); tryAll(() => G.sky.clearShock?.());
    env.windDir = OPENING.windDir; { const { kind, ...w } = startScene(); setWeather(w); } G.ocean.settle?.(); G.ocean.clearFoam(); if (auto.on && auto.cut) applySettings({ renderScale: auto.from }); auto.cut = false; auto.t = auto.low = 0; for (const s of G.systems) { s.off = false; s.fails = 0; }
    G.timeScale = 1; G.paused = false; hud.setState({ paused: false, timeScale: 1, camera: 'chase' }); G.rig.reset(); layout(); G.rig.setMode('chase'); G.rig.snap = true; G.pipeline.cut(); hud.toast('Everything reset');
  } catch (e) { console.error(e); location.reload(); }
}
function reset() { G.factions.calm(); try { G.terrain.restore?.(); } catch (e) { console.warn('reset', e.message); } for (const s of G.systems) guard(s, 'clear'); G.ocean.clearWaves?.(); for (const e of [...G.vessels]) removeVessel(e); G.world.clear(); G.effects.clear(); G.tools.clear(); G.ocean.ripples.clear(); G.sky.clearShock?.(); { const w = { height: 1, length: 1, chop: 1, dir: null }; G.ocean.setWaveControl(w); hud.setState({ waves: w }); } setWeather(want); G.ocean.settle?.(); G.ocean.clearFoam(); layout(); G.rig.setMode('chase'); G.rig.snap = true; hud.setState({ camera: 'chase' }); G.pipeline.cut(); }
function prepareMatchScene(shipPlan = [], weather = null) {
  G.factions.calm(); try { G.terrain.restore?.(); } catch (e) { console.warn('mp reset', e.message); }
  for (const s of G.systems) guard(s, 'clear'); G.ocean.clearWaves?.(); for (const e of [...G.vessels]) removeVessel(e);
  G.world.clear(); G.effects.clear(); G.tools.clear(); G.ocean.ripples.clear(); G.sky.clearShock?.();
  { const w = { height: 1, length: 1, chop: 1, dir: null }; G.ocean.setWaveControl(w); hud.setState({ waves: w }); }
  if (weather) setWeather(weather, true); else setWeather(want);
  G.ocean.settle?.(); G.ocean.clearFoam();
  const spawned = []; for (const p of shipPlan) { if (!p?.kind || !BLUEPRINTS[p.kind]) continue; try { spawned.push(addVessel(p.kind, p.x, p.z, p.yaw || 0)); } catch (e) { console.warn('mp ship spawn', p.kind, e.message); } }
  G.selected = null; G.timeScale = 1; G.paused = false; hud.setState({ paused: false, timeScale: 1, vessel: null, driving: null }); G.pipeline.cut(); return spawned;
}

// ------------------------------------------------------------------------------------------------ settings
const OPENING = { windDir: env.windDir };
const want = { timeOfDay: env.timeOfDay, wind: env.wind, cloudCover: env.cloudCover, storm: env.storm };
function setWeather(w, preset) {
  for (const k in want) if (Number.isFinite(w[k])) { want[k] = w[k]; env[k] = w[k]; }
  G.ocean.setWeather(env.wind, env.windDir, 1); if (preset) G.pipeline.cut(); hud.setState({ windDir: env.windDir, weather: { ...want } });
}
function applySettings(s) {
  Object.assign(settings, s); env.quality = settings.quality; const q = settings.quality, o = G.pipeline.options;
  o.exposureBias = settings.exposure; o.ao = q !== 'medium'; G.pipeline.tune?.(settings); const ms = q === 'medium' ? 2048 : 4096, sh = G.pipeline.sun.shadow; if (sh.mapSize.x !== ms) { sh.mapSize.set(ms, ms); sh.map?.dispose(); sh.map = null; }
  if (G.ocean) G.ocean.options.rays = settings.rays !== 'off' && settings.rays; // 'shadows' or 'on'
  if ('volume' in s) G.audio.setVolume(settings.volume); if ('muted' in s) G.audio.mute(settings.muted); resize(); hud.setState({ settings: { ...settings } });
}
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 1.5), w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr); G.pipeline.setSize(w, h, settings.renderScale); G.camera.aspect = innerWidth / innerHeight; G.camera.updateProjectionMatrix();
}

// ------------------------------------------------------------------------------------------------ frame
// three.js drops a shader's source and program with the last material that uses it, then gives the same source a new number: the next ship, or the first leak after a reset, would link it all again (seconds).
// So one finished material per shader source stays for good (its source keeps its number), and every program gets one use too many. All others are freed as usual.
const kept = new WeakSet(), sources = new Set(), dispose = THREE.Material.prototype.dispose; let keptN = -1;
THREE.Material.prototype.dispose = function () { if (this.isShaderMaterial && G.renderer?.properties.get(this).currentProgram) { const k = this.vertexShader + this.fragmentShader; if (!sources.has(k)) { sources.add(k); return; } } dispose.call(this); };
function keepPrograms() { const L = G.renderer.info.programs; if (L.length === keptN) return; keptN = L.length; for (const p of L) if (!kept.has(p)) { kept.add(p); p.usedTimes++; } }
const v3 = new THREE.Vector3(), w3 = new THREE.Vector3(), prevOpaque = { set: false };
const local = (m, x, y, z, o) => o.set(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
const fwdSpeed = b => { const m = b.matrix; return b.vel[0] * m[0] + b.vel[1] * m[1] + b.vel[2] * m[2]; };

function wakes(e, dt) {
  const b = e.vessel.bodies[0], bp = e.bp, power = e.vessel.power; const m = b.matrix, alive = b.alive;
  for (const s of e.smoke) { local(m, ...s.f.pos, v3); const above = v3.y > G.ocean.heightAt(v3.x, v3.z) + 0.5 && m[5] > 0.5 && power > 0.05 && funnelOk(e, s.f); s.em.pos.copy(v3); s.em.dir.set(m[4], m[5], m[6]); s.em.rate = above ? 0.35 + 0.8 * Math.abs(e.vessel.throttle) : 0; }
  if (!alive || !dt || e.kind === 'iceberg') return; const vx = b.vel[0], vz = b.vel[2], sp = Math.hypot(vx, vz), hl = Math.hypot(m[0], m[2]);
  if (hl > 0.5 && Math.abs(b.pos[1] - G.ocean.heightAt(b.pos[0], b.pos[2])) < 3 + bp.draft) G.ocean.pushHull(b.pos[0], b.pos[2], m[0] / hl, m[2] / hl, e.len, e.beam, bp.draft, vx, b.vel[1], vz);
  if (sp < 0.6) return;
  const dx = vx / sp, dz = vz / sp, sx = bp.origin[0] + bp.cell * (e.kind === 'speedboat' ? -1 : bp.nx * 0.04), dir = fwdSpeed(b) >= 0 ? 1 : -1; local(m, sx * dir, bp.draft, 0, v3);
  const surf = G.ocean.heightAt(v3.x, v3.z); if (Math.abs(v3.y - surf) > 2.5 + bp.draft * 0.3) return; // airborne or sunk
  const small = e.kind === 'speedboat', width = small ? 2.6 : e.beam * 0.8; G.ocean.wake(v3.x, v3.z, dx, dz, width, sp, small ? 1 : 0.35 + 0.5 * Math.abs(e.vessel.throttle));
  const bow = bp.origin[0] + e.len; // hulls make their own spray (fx/water.js); only the bow foam trail is laid here
  if (!small && sp > 2.5 && e.beam <= 7.5) { /* on big ships this laid a solid white lid around the stem; their bow foam comes from waterFx */ local(m, bow * 0.97 * dir, bp.draft, 0, v3); G.ocean.wake(v3.x, v3.z, dx, dz, e.beam * 0.4, sp, 0.6); }
}
function funnelOk(e, f) { const bp = e.bp, i = Math.floor((f.pos[0] - bp.origin[0]) / bp.cell), k = Math.floor((f.pos[2] - bp.origin[2]) / bp.cell), n = Math.ceil(f.radius / bp.cell) + 1; const j0 = Math.floor((f.pos[1] - bp.origin[1]) / bp.cell) - 2;
  let c = 0; for (let a = -n; a <= n; a++) for (let d = -n; d <= n; d++) for (let j = j0 - 3; j <= j0; j++) { const x = i + a, z = k + d; if (x < 0 || z < 0 || x >= bp.nx || z >= bp.nz || j < 0 || j >= bp.ny) continue; const q = x + bp.nx * (j + bp.ny * z); if (e.vessel.integrity[q] && e.vessel.owner[q] === 0) c++; } return c > 3; }

function events() {
  const E = G.world.events; for (const ev of E) {
    if (ev.type === 'explosion') { ev.radius = ev.strength * 8; const h = G.ocean.heightAt(ev.pos[0], ev.pos[2]), d = Math.abs(ev.pos[1] - h); if (d < ev.radius * 1.5 && G.terrain.heightAt(ev.pos[0], ev.pos[2]) < h) G.ocean.disturb(ev.pos[0], ev.pos[2], ev.radius * 0.9, -Math.min(2.5, ev.radius * 0.16)); G.rig.shake(ev.pos, ev.radius); }
    else if (ev.type === 'splash' && !G.waterFx) G.ocean.disturb(ev.pos[0], ev.pos[2], 1 + ev.strength * 2, -0.25 * Math.min(4, ev.strength));
    else if (ev.type === 'break') G.rig.shake(ev.pos, 14);
    G.effects.handle(ev); G.audio.handle(ev);
    for (const s of G.systems) guard(s, 'handle', ev);
  } E.length = 0;
}

let hudAt = 0; const hudState = { fps: 0, vessel: null, driving: null };
function status(e) {
  const v = e.vessel, bp = e.bp, b = e.main(), m = b.matrix, W = length(bp), H = bp.ny * bp.cell; let water = 0, cap = 0;
  if (!e.roomBoxes) { let top = 1; for (const r of bp.rooms) top = Math.max(top, r.max[1] + 1); e.roomTop = top; e.roomBoxes = bp.rooms.map(r => ({ x: r.min[0] / bp.nx, y: r.min[1] / top, w: (r.max[0] - r.min[0] + 1) / bp.nx, h: (r.max[1] - r.min[1] + 1) / top, fill: 0, breached: false })); }
  v.rooms.forEach((r, i) => { water += r.volume; cap += r.capacity; const q = e.roomBoxes[i]; if (q) q.fill = r.capacity > 0 ? r.volume / r.capacity : 0; });
  const f = cap ? water / cap : 0, pieces = v.bodies.filter(x => x.alive && x.mass > bp.mass * 0.03).length, top = local(m, b.com[0], bp.draft + 3, 0, v3).y, sea = G.ocean.heightAt(b.pos[0], b.pos[2]);
  const trim = -Math.asin(Math.max(-1, Math.min(1, m[1]))) * 57.3, list = -Math.asin(Math.max(-1, Math.min(1, m[9]))) * 57.3; const stress = typeof v.stress === 'number' ? v.stress : 0;
  let state = 'Afloat', level = 0; if (e.kind === 'iceberg') state = pieces > 1 ? 'Broken up' : 'Drifting'; else if (e.bp.submersible && top < sea - 6 && f < .02) state = 'Submerged'; else if (top < sea - 6) { state = 'Sunk'; level = 2; } else if (pieces > 1) { state = 'Broken in two'; level = 2; } else if (Math.abs(list) > 60) { state = 'Capsized'; level = 2; } else if (f > 0.25 || (Math.abs(trim) > 5 && f > 0.03)) { state = 'Sinking'; level = 2; } else if (stress > 0.85) { state = 'Hull straining'; level = 2; } else if (f > 0.015) { state = 'Taking on water'; level = 1; }
  return { id: v.id, name: NAMES[e.kind], state, level, speed: fwdSpeed(b), list, trim, water: water * 1.025, rooms: e.roomBoxes, stress: v.stressStations, waterline: bp.draft / (e.roomTop * bp.cell) };
}

// If the frame rate stays low, lower the internal resolution a step (never raises it; off once the player picks a scale).
const auto = { on: !Q.has('scale') && !Q.has('test'), t: 0, low: 0, cut: false, from: 1 }; G.auto = auto;
function autoScale(dt) {
  if (!auto.on || G.paused || document.hidden || dt > 0.25) return; auto.t += dt; if (auto.t < 4) return; if (G.fps < 50) auto.low += dt; else auto.low = Math.max(0, auto.low - dt * 2);
  if (auto.low > 4 && settings.renderScale > 0.76) { auto.low = 0; auto.t = 0; if (!auto.cut) { auto.cut = true; auto.from = settings.renderScale; } applySettings({ renderScale: Math.round((settings.renderScale - 0.1) * 100) / 100 }); }
}
const MAX_DT = 4 / 60; // the most the ships can catch up in one frame; sea, weather and people never run ahead of them
let last = 0, tNow = 0, fpsAcc = 0, fpsN = 0, slow = 0;
let perTick = 0; // ms of one simulation tick lately. Heavy moments run a little slower instead of catching up with four ticks at once, which makes the next frame slow too (12-28)
const most = () => G.brake === false || !(perTick > 0) ? MAX_DT : Math.min(MAX_DT, Math.max(2, 28 / perTick) / 60);
function frame(now) {
  requestAnimationFrame(frame); let real = Math.min(0.1, Math.max(0.0001, (now - last) / 1000)); const raw = (now - last) / 1000; last = now; fpsAcc += raw; if (++fpsN >= 20) { G.fps = fpsN / fpsAcc; fpsAcc = fpsN = 0; }
  autoScale(raw); const t0 = performance.now(), dt = G.paused ? 0 : Math.min(most(), real * G.timeScale); tNow += dt; env.time = tNow; env.u.uTime.value = tNow;
  const { world, ocean, sky, terrain, effects, audio, pipeline, camera, rig, tools, debris } = G;
  ocean.update(tNow, dt); rig.drive(real, G.selected); tools.update(real, dt); world.step(dt); if (dt > 0) { G.factions.step(dt); for (const s of G.systems) guard(s, 'step', dt); } const t1 = performance.now(); G.cpu.sim = t1 - t0; if (dt > .008) { const m = G.cpu.sim / (dt * 60); perTick += (m - perTick) * (m > perTick ? .8 /* at once: a blast is over before a slow mean has noticed it */ : .08); }
  events(); for (const e of G.vessels) { e.view.update(dt); wakes(e, dt); } debris.update(dt); const t2 = performance.now(); G.cpu.views = t2 - t1;
  rig.update(real, G.selected); camera.updateMatrixWorld(); for (const s of G.systems) guard(s, 'update', dt, camera, real);
  G.mp?.update(dt, real);
  const cp = camera.position, seaY = ocean.heightAt(cp.x, cp.z); let under = cp.y < seaY; pipeline.waterHeight = seaY; pipeline.underwater = Math.min(1, Math.max(0, (seaY - cp.y + 0.35) / 0.35));
  let inn = null; for (const e of G.vessels) if (e.view.interior) inn = e.view.interior; if (inn) { pipeline.waterHeight = null; pipeline.underwater = 0; under = cp.y < inn.level; } // inside a hull the room's own water counts, not the sea
  (G.nearPlane ||= new NearPlane(G)).update(camera, seaY, real); // high up it moves out, or streets flicker through kerbs
  // shadow focus and extent follow what is being looked at
  const sel = G.selected; if (sel && rig.mode !== 'free') { const b = sel.main(); pipeline.focus.set(b.rpos[0], Math.max(-20, b.rpos[1]), b.rpos[2]); pipeline.shadowExtent = sel.len > 100 ? Math.max(100, sel.len * 0.62) : 48; }
  else { camera.getWorldDirection(v3); const r = Math.min(170, Math.max(60, cp.y * 1.5)); pipeline.focus.copy(cp).addScaledVector(v3.setY(0).normalize(), r * 0.7).setY(0); pipeline.shadowExtent = r > 100 ? 170 : 110; }
  sky.update(dt, camera); ocean.setCloudShadow(sky.shadowUniforms); { const B = ocean.u.uBody, w = sky.blast.key ? 1 : 0; B.value += (w - B.value) * Math.min(1, dt * 5); if (Math.abs(w - B.value) < .01) B.value = w; } terrain.update(dt, camera, pipeline.focus);
  dry.length = 0; const near = G.vessels.slice().sort((a, b) => dist(a, cp) - dist(b, cp)); for (const e of near) for (const d of e.view.dryVolumes()) dry.push(d); ocean.setDryVolumes(dry);
  pipeline.movers.length = 0; for (const e of near) for (const b of e.vessel.bodies) if (b.alive && pipeline.movers.length < 6) pipeline.movers.push(mover(e, b));
  { const free = rig.mode === 'free' || !sel, ff = free ? G.monsters?.foamFocus?.(cp) : null; ocean.focus.set(ff ? ff.X : free ? cp.x : sel.main().rpos[0], 0, ff ? ff.Z : free ? cp.z : sel.main().rpos[2]); } ocean.follow(camera); effects.update(dt, camera);
  const right = v3.setFromMatrixColumn(camera.matrixWorld, 0); audio.update({ listenerPos: [cp.x, cp.y, cp.z], listenerRight: [right.x, right.y, right.z], wind: env.wind, storm: env.storm, underwater: under ? 1 : 0, night: env.u.uNight.value, paused: G.paused, timeScale: G.timeScale, dt: real, vessels: sounds() });
  const t3 = performance.now(); G.cpu.update = t3 - t2; pipeline.render(camera, real); keepPrograms(); G.cpu.render = performance.now() - t3; G.cpu.total = performance.now() - t0;
  if (now - hudAt > 100) { hudAt = now; hudState.fps = G.fps; hudState.vessel = sel ? status(sel) : null; if (sel && rig.mode === 'chase') { const b = sel.main(), m = b.matrix; hudState.driving = { speed: fwdSpeed(b), throttle: sel.vessel.throttle, rudder: sel.vessel.rudder, heading: Math.atan2(m[0], -m[2]) * 57.2958 }; } else hudState.driving = null; hudState.crosshair = false; hud.setState(hudState); }
  G.frames = (G.frames || 0) + 1; if (G.frames === 4) window.__ready = true;
}
const dry = [], dist = (e, p) => { const b = e.main(); return Math.hypot(b.pos[0] - p.x, b.pos[2] - p.z) - e.len * 0.5; };
function mover(e, b) { const bp = e.bp; let q = e.movers[b.index]; if (!q) q = e.movers[b.index] = { matrix: new THREE.Matrix4(), center: new THREE.Vector3(bp.origin[0] + bp.nx * bp.cell / 2, bp.origin[1] + bp.ny * bp.cell / 2, bp.origin[2] + bp.nz * bp.cell / 2), half: new THREE.Vector3(bp.nx, bp.ny, bp.nz).multiplyScalar(bp.cell / 2 + 0.02) }; q.matrix.fromArray(b.matrix); return q; }
const soundList = []; function sounds() { soundList.length = 0; for (const e of G.vessels) if (e.kind !== 'iceberg') { const b = e.main(); soundList.push({ id: e.vessel.id, pos: b.pos, throttle: e.vessel.engineOn === false ? 0 : e.vessel.throttle * e.vessel.power, speed: Math.abs(fwdSpeed(b)), size: e.len, stress: typeof e.vessel.stress === 'number' ? e.vessel.stress : 0, dead: e.vessel.power <= 0 }); } return soundList; }

// ------------------------------------------------------------------------------------------------ start
async function start() {
  G.booting = true; await stage(0.03, 'Starting the graphics engine');
  const renderer = G.renderer = new THREE.WebGLRenderer({ canvas, context: ctx, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }); renderer.info.autoReset = true;
  if (Q.has('debug')) renderer.debug.checkShaderErrors = true; else renderer.debug.checkShaderErrors = Q.has('test');
  const camera = G.camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.5, 40000); const pipeline = G.pipeline = new Pipeline(renderer);
  // files and the ships (in a worker) are under way while the first shaders are built
  for (const m of mods) try { m?.mod.early?.(); } catch (e) { console.warn(m.id + ' early: ' + e.message); } linking.first.then(n => mark(n + ' first shaders built')); linking.all.then(n => mark(n + ' shaders built'));
  const quick = Q.has('nowarm'), hulls = quick ? null : prepare(G), hull = quick ? null : Promise.all(['liner', startScene().kind].map(k => hulls.want(k))).catch(() => 0);
  await Promise.race([linking.first, new Promise(r => setTimeout(r, 12000))]);
  await stage(0.1, 'Building the sky'); G.sky = pipeline.sky = new Sky(renderer);
  await stage(0.2, 'Raising the sea'); G.ocean = new Ocean(renderer); G.ocean.rayVessels = G.vessels; G.ocean.options.undersideFog = false; G.ocean.setWeather(env.wind, env.windDir, 1); if (!G.ocean.focus) G.ocean.focus = new THREE.Vector3(); pipeline.oceanScene.add(G.ocean.mesh); G.ocean.setSceneTextures(pipeline.rtOpaque.texture, pipeline.depthTexture);
  await stage(0.32, 'Shaping the islands'); const terrain = G.terrain = new Terrain(renderer); terrain.ocean = G.ocean; terrain.fronts = () => G.world?.fronts; await terrain.ready; pipeline.scene.add(terrain.group); (pipeline.warm ||= []).push(c => terrain.warm(pipeline, c)); if (terrain.fxGroup) pipeline.fxScene.add(terrain.fxGroup); G.ocean.setTerrain(terrain.heightTexture, terrain.info);
  linking.go(); // the islands read back from the card, and would wait behind all these
  await stage(0.5, 'Mixing smoke and spray'); const effects = G.effects = new Effects({ renderer, depthTexture: pipeline.depthTexture, heightAt: (x, z) => G.ocean.heightAt(x, z) }); pipeline.fxScene.add(effects.group); effects.ground = (x, z) => G.terrain.heightAt(x, z); effects.anchor = hullAnchor(() => G.world.vessels); for (const l of effects.lights) pipeline.scene.add(l);
  G.audio = new AudioEngine(); G.world = new World({ ocean: G.ocean, terrain }); G.solids = new Solids(G); G.factions = new Factions(); G.control = 'ship'; G.camKeys = () => G.control === 'ship' || G.control === 'camera'; G.ocean.update(0, 0);
  await stage(0.62, 'Building the city'); const dv = await import('./ship/debrisView.js').catch(() => null); G.makeDebris = () => dv ? new dv.DebrisView(G.world, { renderer }) : { group: new THREE.Group(), update() {} }; G.debris = G.makeDebris(); pipeline.scene.add(G.debris.group);  G.tools = new Tools(G, canvas); G.rig = new CameraRig(G, canvas);
  await linking.queued; let _initI = 0; for (const m of mods) if (m) { _initI++; hud.setState({ loading: { progress: 0.62 + 0.09 * (_initI / mods.length), label: 'Loading ' + m.id + '…' } }); if (m.id === 'city') linking.quiet(); const sys = await m.mod.create(G); G[m.id] = sys; G.systems.push({ id: m.id, sys, fails: 0, off: false }); if (sys.group) pipeline.scene.add(sys.group); if (sys.fxGroup) pipeline.fxScene.add(sys.fxGroup); for (const k in sys.tools || {}) G.tools.register(k, sys.tools[k]); mark(m.id); }
  linking.quiet(); if (!quick) { await stage(0.72, 'Laying down the ships'); await hull; mark('liner built'); await warmUpAsync(blueprint('liner'), 10); mark('physics warmed'); } // not earlier: while the driver builds shaders on every core, the rehearsal takes five times as long
  const boat = layout(); mark('layout');
  G.actions = { addVessel, removeVessel, select, setWeather, reset, hardReset, prepareMatchScene, spawnAhead, applySettings }; applySettings(settings); setWeather(want); G.rig.setMode('chase'); G.rig.snap = true; G.rig.update(0.016, boat);
  G.mp = new MultiplayerManager(G); G.menu = new MainMenu(G);
  shaderPhase(2); await stage(0.78, 'Preparing the light'); if (G.sky.compileAsync) await G.sky.compileAsync(); G.sky.update(0, camera); await stage(0.86, 'Preparing the shaders'); for (const e of G.vessels) if (e.view.makeFlood && !e.view.fx && e.view.parts?.length && e.bp?.rooms?.length) { e.view.makeFlood(); break; } // the first leak must not be the moment its shaders are built
  await pipeline.compileAsync(camera, mark);
  // explosions, disasters and spells are not in the opening picture: with a full shader cache they are drawn once now, otherwise as soon as the driver has built them, behind the running game
  let built = false; const all = linking.all.then(() => { built = true; }); await breathe(); await breathe(); const rest = async () => { shaderPhase(3); await pipeline.finish(camera, built0); shaderPhase(2); mark('the rest drawn once'); G.warmed = true; }; const built0 = built; if (built) await rest(); G.booting = false;
  await stage(1, 'Ready'); addEventListener('resize', resize); hud.setState({ loading: null, camera: 'chase', tool: 'look', settings: { ...settings }, weather: { ...want }, start: startScene() }); if (!Q.has('test')) G.menu.show('main'); canvas.focus(); last = performance.now(); requestAnimationFrame(frame); if (!built0) all.then(rest).catch(e => console.warn('late shaders: ' + e.message));
}
start().catch(e => { console.error(e); window.__failed = true; window.__dwBoot?.fail(e.message || String(e)); hud.setState({ loading: { progress: 0, label: 'Could not start: ' + e.message } }); });
