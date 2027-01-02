// Shared God Dollars economy used by HostSession, server/mpServer.mjs, and the browser client.
// Size/power scaling uses square-root growth: 1x power = normal cost, 4x power = 2x cost.

export const BUDGET_TIERS = {
  tight: 0.7,
  balanced: 1.0,
  chaos: 1.6,
};

export function computeGodBudget(survivorCount, lives = 3, budgetTier = 'balanced') {
  const n = Math.max(1, Math.floor(Number(survivorCount) || 1));
  const l = Math.max(1, Math.floor(Number(lives) || 1));
  const tierMult = BUDGET_TIERS[budgetTier] ?? 1.0;
  return Math.round((600 + n * 450 + n * Math.max(0, l - 1) * 180) * tierMult);
}

/**
 * Bounty awarded to God when killing a survivor (extra bonus on final elimination).
 */
export function computeKillBounty(budgetTier = 'balanced', isFinalElimination = false) {
  const tierMult = BUDGET_TIERS[budgetTier] ?? 1.0;
  const base = Math.round(250 * tierMult);
  const bonus = isFinalElimination ? Math.round(100 * tierMult) : 0;
  return base + bonus;
}

export function formatDollars(n) {
  const v = Math.max(0, Math.round(Number(n) || 0));
  return `$${v.toLocaleString('en-US')} GD`;
}

const BLOCKED_GOD_TOOLS = new Set(['possess']);

export function isToolAllowedForGod(id) {
  return !BLOCKED_GOD_TOOLS.has(id);
}

const ARSENAL_COST = {
  shells: 100,
  cluster: 120,
  firebomb: 115,
  bunker: 130,
  cruise: 110,
  depth: 95,
  emp: 140,
  railgun: 150,
  moab: 220,
  thermobaric: 210,
  carpet: 240,
  rod: 260,
};

const DISASTER_COST = {
  stop: 0,
  rogue: 90,
  hail: 95,
  storm: 110,
  tornado: 140,
  maelstrom: 140,
  tsunami: 185,
  hurricane: 195,
  meteor: 160,
  shower: 175,
  volcano: 210,
};

const POUR_RATE = {
  water: 15,
  foam: 18,
  oil: 32,
  acid: 40,
  nitrogen: 38,
  sodium: 42,
  lava: 50,
  napalm: 50,
  thermite: 55,
  goo: 85,
  antimatter: 110,
};

const PROP_COST = {
  crate: 25,
  barrel: 30,
  lifebuoy: 25,
  ball: 25,
  lifeboat: 55,
  container: 65,
  container40: 75,
};

const OBJECT_COST = {
  crate: 30,
  barrel: 30,
  anvil: 35,
  safe: 40,
  piano: 40,
  concrete: 45,
  girder: 45,
  car: 55,
  container: 60,
  plane: 75,
  bus: 85,
  boulder: 95,
  wreckingball: 100,
  train: 115,
  tank: 130,
  heli: 145,
  jet: 155,
  jetopen: 155,
  awacs: 160,
};

const WIZARD_COST = {
  soothe: 0,
  provoke: 25,
  target: 25,
  calm: 90,
  annoyed: 130,
  angry: 180,
  max: 260,
};

const ALIEN_CRAFT_COST = {
  leave: 0,
  ride: 90,
  scout: 140,
  abductor: 210,
  strider: 240,
  mothership: 480,
};

const ALIEN_CRAFT_DEF_SIZE = {
  ride: 12,
  scout: 12,
  abductor: 44,
  strider: 26,
  mothership: 420,
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Square-root scaling: returns 1 at power === base, 2 at power === 4 * base.
 */
export function sqrtScale(power, base, minMult = 0.25, maxMult = 10) {
  if (power === null || power === undefined || power === '') return 1;
  const p = Number(power);
  if (!Number.isFinite(p) || base <= 0) return 1;
  return clamp(Math.sqrt(Math.max(0.01, p) / base), minMult, maxMult);
}

/**
 * Returns integer God Dollars cost for a tool invocation.
 * phase: 'press' (instant charge) | 'hold' (continuous charge for dt seconds) | 'release' (0)
 */
export function toolCost(id, kind = '', power = null, phase = 'press', dt = 0) {
  if (!id || id === 'look' || phase === 'release') return 0;
  if (!isToolAllowedForGod(id)) return 0;

  const p = power !== null && power !== undefined && power !== '' && Number.isFinite(Number(power)) ? Number(power) : null;
  const k = String(kind || '');
  const dur = phase === 'hold' ? Math.max(0, Number(dt) || 0) : 0;

  // Free utility / cleanup actions
  if (id === 'disaster' && k === 'stop') return 0;
  if (id === 'oddAway') return 0;
  if (id === 'alienCraft' && k === 'leave') return 0;
  if (id === 'repair') return phase === 'press' ? 25 : 0;
  if (id === 'medic') return phase === 'press' ? 20 : 0;

  // Continuous-hold built-ins
  if (id === 'grab') {
    if (phase === 'press') return 25;
    return Math.round(15 * sqrtScale(p, 40) * dur);
  }
  if (id === 'push') {
    if (phase === 'press') return 0;
    return Math.round(20 * sqrtScale(p, 35) * dur);
  }
  if (id === 'cutter') {
    if (phase === 'press') return 0;
    return Math.round(32 * sqrtScale(p, 1) * dur);
  }

  // Conventional built-in weapons
  if (id === 'bomb') {
    if (phase !== 'press') return 0;
    return Math.round(70 * sqrtScale(p, 9));
  }
  if (id === 'missile') {
    if (phase !== 'press') return 0;
    return Math.round(75 * sqrtScale(p, 7));
  }
  if (id === 'torpedo') {
    if (phase !== 'press') return 0;
    return Math.round(90 * sqrtScale(p, 11));
  }
  if (id === 'prop') {
    if (phase !== 'press') return 0;
    return PROP_COST[k] ?? 40;
  }

  // Nuclear weapons (base $420 at 20 kt, 2x at 80 kt, capped at 10x = $4,200)
  if (id === 'nuke') {
    if (phase !== 'press') return 0;
    return Math.round(420 * sqrtScale(p, 20, 0.2, 10));
  }

  // Heavy arsenal (strength 0.25..4x: 1x = base, 4x = 2x base)
  if (id === 'arsenal') {
    if (phase !== 'press') return 0;
    const base = ARSENAL_COST[k] ?? 140;
    return Math.round(base * sqrtScale(p, 1));
  }

  // Lightning & disasters (power 1..10: 1 = 1x, 4 = 2x, 9 = 3x)
  if (id === 'lightning') {
    const mult = sqrtScale(p, 1);
    if (phase === 'press') return Math.round(22 * mult);
    return Math.round(30 * mult * dur);
  }
  if (id === 'disaster') {
    if (phase !== 'press') return 0;
    const base = DISASTER_COST[k] ?? 140;
    return Math.round(base * sqrtScale(p, 1));
  }

  // Fluids / substances (pour) & heat/freeze ray (torch)
  if (id === 'pour') {
    const rate = POUR_RATE[k] ?? 40;
    const perSec = rate * sqrtScale(p, 40);
    if (phase === 'press') return Math.max(5, Math.round(perSec * 0.2));
    return Math.round(perSec * dur);
  }
  if (id === 'torch') {
    const perSec = 42 * sqrtScale(p, 50);
    if (phase === 'press') return Math.max(5, Math.round(perSec * 0.2));
    return Math.round(perSec * dur);
  }

  // Ocean waves (height 1..40m: 10m = $110, 40m = $220)
  if (id === 'wave') {
    if (phase !== 'press') return 0;
    if (k === 'flat') return 20;
    return Math.round(110 * sqrtScale(p, 10));
  }

  // Monsters (size/rage 1..10: 1 = $145, 4 = $290, 10 = $459)
  if (id === 'monster') {
    if (phase !== 'press') return 0;
    return Math.round(145 * sqrtScale(p, 1));
  }

  // Magic books & wizard
  if (id === 'wizard') {
    if (phase !== 'press') return 0;
    return WIZARD_COST[k] ?? 130;
  }
  if (id.startsWith('magic')) {
    if (phase !== 'press') return 0;
    return Math.round(65 * sqrtScale(p, 1));
  }

  // Aliens
  if (id === 'alienCraft') {
    if (phase !== 'press') return 0;
    const base = ALIEN_CRAFT_COST[k] ?? 180;
    const defSize = ALIEN_CRAFT_DEF_SIZE[k] ?? 20;
    return Math.round(base * sqrtScale(p, defSize));
  }
  if (id === 'alienBeam') {
    const mult = sqrtScale(p, 1);
    if (k === 'back') return phase === 'press' ? Math.round(45 * mult) : 0;
    if (phase === 'press') return 20;
    return Math.round(32 * mult * dur);
  }
  if (id === 'alienArms') {
    if (phase !== 'press') return 0;
    const base = k === 'doom' ? 180 : 70;
    return Math.round(base * sqrtScale(p, 1));
  }
  if (id === 'alienFolk') return phase === 'press' ? 95 : 0;
  if (id === 'alienMood') return phase === 'press' ? 35 : 0;

  // Oddities
  if (id === 'oddPlace' || id === 'oddLife' || id === 'oddThing') {
    if (phase !== 'press') return 0;
    return Math.round(85 * sqrtScale(p, 1));
  }
  if (id === 'oddSize') {
    if (phase !== 'press' || k === 'back') return 0;
    return Math.round(60 * sqrtScale(p, 1));
  }

  // Dropped/thrown objects (size 0.3..4x: 1x = base, 4x = 2x base)
  if (id === 'object') {
    if (phase !== 'press') return 0;
    const base = OBJECT_COST[k] ?? 55;
    return Math.round(base * sqrtScale(p, 1));
  }

  // Combat, vehicles, people, land tools
  if (id === 'guns') {
    if (phase === 'press') return 15;
    return Math.round(30 * dur);
  }
  if (id === 'supply') return phase === 'press' ? 45 : 0;
  if (id === 'war') return phase === 'press' ? 60 : 0;
  if (id === 'pirates') return phase === 'press' ? 140 : 0;
  if (id === 'vehicles') return phase === 'press' ? 75 : 0;
  if (id === 'people') {
    if (phase !== 'press') return 0;
    return Math.round(45 * sqrtScale(p, 12));
  }
  if (id === 'land') {
    if (phase === 'press') return 20;
    return Math.round(36 * sqrtScale(p, 30) * dur);
  }
  if (id === 'landform') {
    if (phase !== 'press') return 0;
    return Math.round(115 * sqrtScale(p, 110));
  }
  if (id === 'landpaint' || id === 'tree') {
    if (phase === 'press') return 15;
    return Math.round(18 * sqrtScale(p, 24) * dur);
  }

  // Safe non-zero fallback so unknown tools are never accidentally free
  return phase === 'press' ? 50 : Math.round(25 * dur);
}

/**
 * Returns formatted cost label for God's bottom tool strip.
 */
export function toolCostLabel(id, kind = '', power = null) {
  if (!id || id === 'look') return 'Free';
  if (!isToolAllowedForGod(id)) return 'Locked';
  const press = toolCost(id, kind, power, 'press', 0);
  const perSec = toolCost(id, kind, power, 'hold', 1);
  if (press === 0 && perSec === 0) return 'Free';
  if (perSec > 0 && press > 0) return `$${press} + $${perSec}/s`;
  if (perSec > 0) return `$${perSec}/s`;
  return `$${press} GD`;
}
