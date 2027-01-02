/** Vertex data that nobody reads again: the page's own copy goes as soon as the card has it. Only for shapes that are never disposed and uploaded a second time, never changed and never read by game code. */
const gone = function () { this.array = null; };
export function freeAfterUpload(geometry, names = Object.keys(geometry.attributes)) {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere(); if (!geometry.boundingBox) geometry.computeBoundingBox(); // three.js asks for them later, even for what is never culled
  for (const n of names) { const a = geometry.attributes[n]; if (a && !a.isInstancedBufferAttribute) (a.isInterleavedBufferAttribute ? a.data : a).onUploadCallback = gone; }
  if (geometry.index) geometry.index.onUploadCallback = gone; return geometry;
}
