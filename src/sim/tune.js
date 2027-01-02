// Shared simulation constants.
export const TUNE = {
  vessel: 0.5,                                // share of its walls a room needs to hold air or water
  leak: 0.18, vent: 2, brokenRate: 1.7,      // open fraction of a destroyed wall voxel (plates tear, they do not vanish)
  cd: 0.6, airLock: 0.35,
  zetaHeave: 0.28, zetaPitch: 0.3, zetaRoll: 0.07,
  crackRate: 2.2,     // m/s of crack depth at the moment capacity is reached
  maxBodies: 18, allBodies: 40, bodyVoxels: 60, compBudget: 10000, shred: 64, seen: 90, hang: 500, // seen: integrity from which plating is drawn: a piece of up to `hang` cells does not hang on less. shred: what still ties whole sections of a hull together
  hingeStrip: 0.08, hingeTime: 9, hingeAngle: 0.32, hingeForce: 1.2, hingeYield: 0.06, // share of the depth left as hinge, seconds, radians, x weight of the lighter half
  gripPoint: 0.12,    // share of a grab force that hangs on the frames at the hand
  yieldAt: 0.96, creepAt: 0.62, driftMix: 0.2, driftCut: 0.95, snapAt: 3.2, foldRate: 0.03, foldAngle: 0.085, flex: 2, // share of capacity where the girder yields, where it snaps at once, rad/s per 15% overload, rad before it tears, elastic exaggeration
};
