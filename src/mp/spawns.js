// Deterministic RNG, multiplayer ship layout generator, and safe survivor spawn resolver.
import { PLACES } from '../ui/map.js';

export function mulberry32(seed) {
  let a = (Number(seed) || 1337) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MATCH_SHIP_KINDS = [
  'liner', 'cruise', 'carrier', 'battleship', 'destroyer',
  'freighter', 'tanker', 'sailship', 'trawler', 'tug', 'rig',
];

const APPROX_LEN = {
  liner: 270, cruise: 292, carrier: 332, battleship: 262, destroyer: 155,
  freighter: 140, tanker: 330, sailship: 58, trawler: 34, tug: 28, rig: 114,
};

const APPROX_DRAFT = {
  liner: 11, cruise: 9, carrier: 12, battleship: 11, destroyer: 7,
  freighter: 9, tanker: 13, sailship: 6, trawler: 5, tug: 5, rig: 15,
};

const CITY_DISTRICT_IDS = ['city', 'strip', 'beach', 'park', 'port', 'marina', 'hook'];

function spotIsClear(G, x, z, radius, minDepth, placed) {
  const T = G.terrain;
  for (let i = 0; i < 13; i++) {
    const a = i * 0.5236;
    const r = i === 0 ? 0 : i < 7 ? radius * 0.55 : radius;
    if (T.heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r) > -minDepth) return false;
  }
  for (const s of placed) {
    const minDist = radius + s.radius + 45;
    if (Math.hypot(x - s.x, z - s.z) < minDist) return false;
  }
  return true;
}

/**
 * Generates a validated fleet of ships placed around the map, deliberately clustering
 * some vessels near each other while guaranteeing deep water and zero hull overlap.
 */
export function generateShipPlan(G, seed, count = 4) {
  const rng = mulberry32(seed);
  const target = Math.max(2, Math.min(6, Math.round(Number(count) || 4)));
  const pool = [...MATCH_SHIP_KINDS];
  const chosen = [];
  for (let i = 0; i < target && pool.length; i++) {
    const idx = Math.floor(rng() * pool.length);
    chosen.push(pool.splice(idx, 1)[0]);
  }

  // Sea lanes off San Marea's coast and outer keys (clear of deep-inland downtown)
  const anchors = [
    [1100, -1450],
    [1500, -700],
    [800, 100],
    [1750, 1000],
    [2250, -2100],
    [350, -400],
    [2400, 400],
  ];

  const placed = [];
  for (let i = 0; i < chosen.length; i++) {
    const kind = chosen[i];
    const len = APPROX_LEN[kind] || 150;
    const draft = APPROX_DRAFT[kind] || 10;
    const radius = len * 0.55;
    const minDepth = draft + 5;
    const yaw = rng() * Math.PI * 2;
    let found = null;

    // Deliberately cluster ~45% of ships after the first near an earlier vessel
    if (placed.length > 0 && (i === 1 || rng() < 0.45)) {
      const base = placed[Math.floor(rng() * placed.length)];
      for (let t = 0; t < 40; t++) {
        const ang = rng() * Math.PI * 2;
        const dist = radius + base.radius + 95 + rng() * 170;
        const x = base.x + Math.cos(ang) * dist;
        const z = base.z + Math.sin(ang) * dist;
        if (spotIsClear(G, x, z, radius, minDepth, placed)) {
          found = { kind, x: Math.round(x), z: Math.round(z), yaw: +yaw.toFixed(3), radius };
          break;
        }
      }
    }

    if (!found) {
      for (let t = 0; t < 80; t++) {
        const anc = anchors[Math.floor(rng() * anchors.length)];
        const x = anc[0] + (rng() - 0.5) * 1600;
        const z = anc[1] + (rng() - 0.5) * 1600;
        if (spotIsClear(G, x, z, radius, minDepth, placed)) {
          found = { kind, x: Math.round(x), z: Math.round(z), yaw: +yaw.toFixed(3), radius };
          break;
        }
      }
    }

    // Fallback ring search around open western sea
    if (!found) {
      for (let r = 200; r <= 2400 && !found; r += 160) {
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2 + rng() * 0.3;
          const x = 900 + Math.cos(a) * r;
          const z = -200 + Math.sin(a) * r;
          if (spotIsClear(G, x, z, radius, minDepth, placed)) {
            found = { kind, x: Math.round(x), z: Math.round(z), yaw: +yaw.toFixed(3), radius };
            break;
          }
        }
      }
    }

    if (found) placed.push(found);
  }

  return placed.map(({ kind, x, z, yaw }) => ({ kind, x, z, yaw }));
}

export function pickCitySpawn(G, rng) {
  const candidates = PLACES.filter(p => CITY_DISTRICT_IDS.includes(p.id));
  const list = candidates.length ? candidates : PLACES;
  const live = G.hud?.live;

  for (let attempt = 0; attempt < 18; attempt++) {
    const place = list[Math.floor(rng() * list.length)];
    const r = 18 + rng() * 115;
    const a = rng() * Math.PI * 2;
    const tx = place.x + Math.cos(a) * r;
    const tz = place.z + Math.sin(a) * r;
    const g = live?.ground?.(tx, tz, 220);
    if (g) {
      const arrived = live?.arrive?.(g) || [g, rng() * Math.PI * 2];
      return {
        pos: arrived[0],
        yaw: arrived[1] ?? rng() * Math.PI * 2,
        zone: 'city',
        label: place.name,
      };
    }
  }

  // Final fallback directly over Crescent Beach / Strip
  const fb = PLACES.find(p => p.id === 'beach') || PLACES[0] || { x: 2905, z: -1400, name: 'Beach' };
  const h = Math.max(0.5, G.terrain?.heightAt?.(fb.x, fb.z) ?? 1.5);
  return { pos: [fb.x, h + 0.25, fb.z], yaw: rng() * Math.PI * 2, zone: 'city', label: fb.name };
}

export function pickShipSpawn(G, rng) {
  const aliveVessels = (G.vessels || []).filter(e => {
    if (e.kind === 'iceberg') return false;
    const b = e.main?.();
    if (!b || !b.alive) return false;
    const sea = G.ocean?.heightAt?.(b.pos[0], b.pos[2]) ?? 0;
    // Upright and reasonably above water
    return b.matrix[5] > 0.5 && b.pos[1] + (e.bp?.ny * e.bp?.cell || 8) * 0.5 > sea + 1.5;
  });

  if (!aliveVessels.length) return null;

  const order = aliveVessels.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }

  for (const e of order) {
    const b = e.main();
    const shipIndex = G.vessels.indexOf(e);
    const label = e.kind ? e.kind[0].toUpperCase() + e.kind.slice(1) : 'Ship';

    // 1. Try ship's own nav deck nodes if already built
    const deck = G.people?.crowd?.decks?.find(d => d.V === e.vessel && !d.dead);
    if (deck?.nav?.x?.length) {
      const n = deck.nav.x.length;
      for (let t = 0; t < 20; t++) {
        const i = Math.floor(rng() * n);
        const lx = deck.nav.x[i], ly = deck.nav.y[i], lz = deck.nav.z[i];
        const m = b.matrix;
        const wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
        const wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
        const wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
        const sea = G.ocean?.heightAt?.(wx, wz) ?? 0;
        if (wy > sea + 0.8) {
          return { pos: [wx, wy + 0.12, wz], yaw: rng() * Math.PI * 2, zone: 'ship', shipId: e.vessel.id, shipIndex, label };
        }
      }
    }

    // 2. Raycast straight down onto the vessel hull/deck immediately (works even before nav mesh finishes)
    const m = b.matrix;
    const len = e.len || 60;
    const beam = e.beam || 14;
    const topY = b.pos[1] + (e.bp ? e.bp.ny * e.bp.cell : 24) + 18;
    for (let t = 0; t < 24; t++) {
      const along = (rng() - 0.5) * len * 0.65;
      const across = (rng() - 0.5) * beam * 0.55;
      const wx = b.pos[0] + m[0] * along + m[8] * across;
      const wz = b.pos[2] + m[2] * along + m[10] * across;
      const hit = G.solids?.groundAt?.(wx, topY, wz, 0.2, 60);
      if (hit && hit.kind === 'vessel' && hit.normal?.[1] > 0.65) {
        const sea = G.ocean?.heightAt?.(hit.point[0], hit.point[2]) ?? 0;
        if (hit.point[1] > sea + 0.8) {
          return {
            pos: [hit.point[0], hit.point[1] + 0.15, hit.point[2]],
            yaw: rng() * Math.PI * 2,
            zone: 'ship',
            shipId: e.vessel.id,
            shipIndex,
            label,
          };
        }
      }
    }

    // 3. Safe geometric top-deck fallback above vessel center
    const sea = G.ocean?.heightAt?.(b.pos[0], b.pos[2]) ?? 0;
    const deckH = Math.max(sea + 3.5, b.pos[1] + (e.bp ? e.bp.ny * e.bp.cell * 0.45 : 6));
    return { pos: [b.pos[0], deckH, b.pos[2]], yaw: rng() * Math.PI * 2, zone: 'ship', shipId: e.vessel.id, shipIndex, label };
  }

  return null;
}

export function resolveSurvivorSpawn(G, spawnMode, seed) {
  const rng = mulberry32(seed);
  const mode = spawnMode === 'city' || spawnMode === 'ship' ? spawnMode : 'random';
  if (mode === 'city') return pickCitySpawn(G, rng);
  if (mode === 'ship') return pickShipSpawn(G, rng) || pickCitySpawn(G, rng);
  // Random: 50/50 split between city and ships (multiple players may land nearby or share a ship)
  if (rng() < 0.5) {
    return pickShipSpawn(G, rng) || pickCitySpawn(G, rng);
  }
  return pickCitySpawn(G, rng);
}

/**
 * Picks a scenic free-camera vantage point for God overlooking the match fleet & coastline.
 */
export function getGodOverview(G) {
  const ships = (G.vessels || []).filter(e => e.kind !== 'iceberg');
  let cx = 1450, cz = -500;
  if (ships.length) {
    cx = 0; cz = 0;
    for (const e of ships) {
      const b = e.main();
      cx += b.pos[0];
      cz += b.pos[2];
    }
    cx /= ships.length;
    cz /= ships.length;
  }
  return {
    pos: [cx - 420, 290, cz + 460],
    yaw: -0.78,
    pitch: -0.45,
  };
}
