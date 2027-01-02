// Only used when navalWar.js could not be loaded: nobody draws the live gun mounts then, so the warships get theirs baked into the hull's mesh, as before.
export function plainMounts(BLUEPRINTS, kinds = ['battleship', 'destroyer', 'carrier']) {
  for (const k of kinds) { const make = BLUEPRINTS[k]; if (!make || make.plain) continue; const f = (...a) => { const bp = make(...a); bp.liveMounts = false; return bp; }; f.plain = true; /* lifeWarm.js leaves these to the page: its worker knows nothing of this */ BLUEPRINTS[k] = f; }
}
