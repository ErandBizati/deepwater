// The walk over a scene that brings the world matrices up to date, as three.js does it, but without going into what is hidden: nobody draws it, and it is brought up to date in the first picture
// that shows it again, because the walk from the root renews every matrix it meets. What is only hidden from the root and drawn from elsewhere in the same picture (a ship in a hoop) says so with walkHidden. Objects with a walk of their own (bones, cameras, the town) keep it.
import { Object3D } from 'three';
const own = Object3D.prototype.updateMatrixWorld;
function walk(o, force) {
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldNeedsUpdate || force) { if (o.matrixWorldAutoUpdate === true) { if (o.parent === null) o.matrixWorld.copy(o.matrix); else o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix); } o.matrixWorldNeedsUpdate = false; force = true; }
  const L = o.children; for (let i = 0, l = L.length; i < l; i++) { const c = L[i]; if (c.visible === false && c.walkHidden !== true) { if (force) c.matrixWorldNeedsUpdate = true; } else if (c.updateMatrixWorld === own) walk(c, force); else c.updateMatrixWorld(force); }
}
/** For a scene that is drawn from its root every picture. */
export function lean(scene) { if (scene && scene.updateMatrixWorld === own && scene.isScene) scene.updateMatrixWorld = function (force) { walk(this, force); }; }
