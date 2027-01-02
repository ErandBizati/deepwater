// The camera's near plane. At 0.5 m one step of the depth buffer is 10 cm at 900 m and 27 cm at 1500 m: seen from high up, streets, kerbs and lawns flicker through each other.
// High up and with free air around the eye it moves out to 6 m. It comes back at once when anything gets close, and goes out slowly. No three.js here: tests load it.
export const NEAR = { min: .5, max: 6, from: 100, per: .015, reach: 14, roof: 14 /* masts and tanks above the top of a house */, grow: 1.2 };
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, hyp = Math.hypot;
/** Metres to the nearest thing round p that could be cut, never more than NEAR.reach. seaY: water below. */
export function freeAir(G, p, seaY = 0) {
  const R = NEAR.reach, x = p[0], y = p[1], z = p[2]; let d = Math.min(R, y - Math.max(seaY, G.terrain?.heightAt(x, z) ?? -1e9) - 20 /* trees, poles, boats */); if (d <= 0) return 0;
  const box = (b, up) => { const c = Math.cos(b.yaw || 0), s = Math.sin(b.yaw || 0), X = x - b.x, Z = z - b.z, B = b.W ? null : b.box /* a house has a method of that name */, W = B ? B[0] : b.W / 2, D = B ? B[2] : b.D / 2, H = B ? B[1] : b.top; return hyp(Math.max(0, Math.abs(c * X - s * Z) - W), Math.max(0, Math.abs(s * X + c * Z) - D), Math.max(0, y - b.y - H - up, b.y - y)); };
  const C = G.city; if (C?.near && y < 420) { for (const b of C.near(x, z, R)) if (!b.gone) d = Math.min(d, y - b.y > b.top ? Math.max(box(b, NEAR.roof), Math.min(R, y - b.y - b.top) * .5) : box(b, 0)); const HC = 32; if (C.hash) for (let i = -1; i < 2; i++) for (let k = -1; k < 2; k++) for (const o of C.hash.get((Math.floor(x / HC) + i + 4096) * 8192 + Math.floor(z / HC) + k + 4096)?.i || []) { if (!o.alive) continue; if (o.box) { if (o.y + o.box[1] > y - R) d = Math.min(d, box(o, 0)); } else if (o.y + (o.D?.tall || o.D?.h || 0) > y - R) d = Math.min(d, Math.max(0, hyp(x - o.x, z - o.z) - (o.R || 2))); } }
  const W = G.world; if (W) { for (const V of W.vessels) for (const b of V.bodies) if (b.alive) { const A = b.aabb; if (A) d = Math.min(d, hyp(Math.max(0, A[0] - x, x - A[3]), Math.max(0, A[1] - y, y - A[4]), Math.max(0, A[2] - z, z - A[5]))); } for (const L of [W.props, W.debris]) for (const q of L) { const P = q.p || q.pos; if (P && Math.abs(P[1] - y) < 40) d = Math.min(d, Math.max(0, hyp(P[0] - x, P[1] - y, P[2] - z) - (q.rad || 1))); } }
  const add = (nx, ny, nz, depth) => { if (depth > 0) d = Math.min(d, Math.max(0, R - depth)); }; for (const p of G.solids?.providers || []) if (p.sphere && p.id !== 'city' && p.id !== 'tree') try { p.sphere(x, y, z, R, add, null); } catch { d = 0; }
  for (const v of G.vehicles?.list || []) { const P = v.pos; if (P && Math.abs(P[1] - y) < 60) d = Math.min(d, Math.max(0, hyp(P[0] - x, P[1] - y, P[2] - z) - Math.max(v.spec?.L || 5, v.spec?.span || v.spec?.W || 2) * .6)); }
  return d > 0 ? d : 0; // also when something without a place gave no number
}
export class NearPlane {
  constructor(G) { this.G = G; this.at = NEAR.min; this.base = NEAR.min; }
  /** After every camera has had its say, before the picture. A cockpit, a person's eye or anything else under 15 cm keeps its own. */
  update(camera, seaY, real) {
    if (!(camera.near > 0)) camera.near = NEAR.min; if (camera.near !== this.at) this.base = Math.min(camera.near, NEAR.min); const p = camera.position; let n = this.base; // somebody else wrote it
    if (this.base >= .15) { const high = NEAR.min + (p.y - NEAR.from) * NEAR.per; if (high > this.base + .05) { const t = Math.tan(camera.fov * Math.PI / 360), cut = .85 / Math.sqrt(1 + t * t * (1 + camera.aspect * camera.aspect)); /* the corners of the plane are farther off than its middle */ n = clamp(freeAir(this.G, [p.x, p.y, p.z], seaY) * cut, this.base, Math.min(NEAR.max, high)); } }
    if (n > this.at) n = Math.min(n, Math.max(this.at, this.base) * (1 + NEAR.grow * Math.min(.1, real))); this.at = n; if (camera.near !== n) { camera.near = n; camera.updateProjectionMatrix(); }
  }
}
