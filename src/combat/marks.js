// What a round leaves behind: a hole in sheet metal, a dent, splintered wood, a crater in stone, cracked glass, a scuffed ricochet. One instanced mesh, lit like the wall it is on.
// A mark lives in the frame of the thing it is on (hull, vehicle, loose object, wall) and goes when that surface goes.
import * as THREE from 'three';
export const MARK = { hole: 0, dent: 1, wood: 2, stone: 3, glass: 4, graze: 5, soil: 6 }; const CAP = 360, SEE = 130;
/** Size of the whole mark (half its width, m) for a round of diameter d. The hole itself is about a third of it. */
export const sizeOf = (type, d) => { const k = [4.4, 5, 9, 24, 17, 6, 8][type]; /* stone: the picture also holds chips and the dust below, the crater itself is under half of it */ return Math.min([.09, .10, .15, .44, .30, .11, .13][type], Math.max(.016, d * k)); };
/** Mark for a material and what the round did there. '' = none. */
export const typeOf = (stuff, act) => stuff === 'steel' || stuff === 'thin' || stuff === 'car' ? act === 'bounce' ? 5 : act === 'through' ? 0 : 1 : stuff === 'wood' ? 2 : stuff === 'stone' ? 3 : stuff === 'glass' ? 4 : stuff === 'sand' ? 6 : stuff === 'other' ? (act === 'through' ? 0 : 1) : -1;
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), l3 = [0, 0, 0];
function material() {
  const m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, metalness: 1, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aK;\nvarying vec2 vQ; varying vec3 vTx, vTy; flat varying vec2 vK;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = position.xy; vK = aK; vTx = normalize(mat3(viewMatrix) * mat3(instanceMatrix) * vec3(1., 0., 0.)); vTy = normalize(mat3(viewMatrix) * mat3(instanceMatrix) * vec3(0., 1., 0.));').replace('#include <project_vertex>', '#include <project_vertex>\nif (fract(aK.x) > .1) { /* facing stones stand a few centimetres out from the wall that is hit: compare depth as if nearer, the place on the screen stays */ vec4 mk = mvPosition; mk.xyz *= 1. - .16 / max(.4, length(mk.xyz)); vec4 ck = projectionMatrix * mk; gl_Position.z = ck.z / ck.w * gl_Position.w; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vQ; varying vec3 vTx, vTy; flat varying vec2 vK;
float mh(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 97.); }
float mn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mh(i), mh(i + vec2(1, 0)), f.x), mix(mh(i + vec2(0, 1)), mh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `
float sd = vK.y * 57., r = length(vQ), an = atan(vQ.y, vQ.x), jag = mn(vec2(an * 2.2 + sd, sd)) * mn(vec2(sd - an * 5., 3.)) + .35 * mn(vec2(an * 9., sd + 7.)); vec3 mc = vec3(0.); float ma = 0., mm = 0., mr = .8, push = 0.; int k = int(vK.x + .5);
if (k == 0) { float R = .27 + .13 * jag, h = smoothstep(R + .03, R - .03, r), lip = smoothstep(R + .30, R + .02, r), chip = smoothstep(.95, .62, r + .5 * jag); mc = mix(vec3(.075, .07, .066), vec3(.42, .41, .40), lip); mc = mix(mc, vec3(.002), h); ma = max(h, chip * .9); mm = (1. - h) * lip; mr = mix(.75, .32, lip); push = lip * (1. - h) * 1.25; }
else if (k == 1) { float R = .42 + .1 * jag, c = smoothstep(R + .1, R - .22, r), chip = smoothstep(.9, .5, r + .4 * jag); mc = mix(vec3(.08, .075, .07), vec3(.36, .355, .35), c); ma = chip * .92; mm = c; mr = mix(.7, .34, c); push = smoothstep(.62, .3, r) * smoothstep(0., .25, r) * 1.3; }
else if (k == 2) { vec2 q = vQ * vec2(.62, 1.9); float g = mn(vec2(vQ.x * 2.5 + sd, vQ.y * 21. + sd)), f = mn(vec2(vQ.x * 6. - sd, vQ.y * 60.)), tear = smoothstep(.95, .35, length(q) + .75 * g - .12), h = smoothstep(.17, .11, length(vQ * vec2(.8, 1.15)) + .05 * jag); mc = mix(vec3(.38, .25, .125), vec3(.60, .45, .27), f) * (.55 + .6 * g); mc = mix(mc, vec3(.010, .006, .003), h); ma = max(h, tear * .95); mr = .9; push = (g - .5) * 1.2 * tear; }
else if (k == 4) { float h = smoothstep(.09, .06, r + .03 * jag), s1 = abs(fract(an * 1.75 + .16 * mn(vec2(r * 7., sd)) + sd) - .5) * r, ray = smoothstep(.030, .0, s1) * smoothstep(1., .25, r + .5 * mn(vec2(floor(an * 1.75 + sd) * 3.1, sd))), ring = smoothstep(.03, .0, abs(r - .26 - .06 * mn(vec2(an * 3., sd)))) * step(.45, mn(vec2(an * 2., sd + 9.))), frost = smoothstep(.24, .08, r); mc = vec3(.78, .84, .86); mc = mix(mc, vec3(.01), h); ma = max(max(h, frost * .8), max(ray, ring) * .75); mr = .3; }
else if (k == 5) { vec2 q = vQ * vec2(1., 3.4); float w = mn(vec2(vQ.x * 3. + sd, vQ.y * 30.)), c = smoothstep(.95, .5, length(q - vec2(-.1, 0.)) + .5 * w); mc = mix(vec3(.10, .095, .09), vec3(.50, .49, .48), smoothstep(.3, .8, c)); ma = c * .9; mm = smoothstep(.3, .8, c); mr = .3; push = c * .5; }
else { float n = mn(vQ * 5. + sd), c = smoothstep(.95, .35, r + .45 * jag); mc = vec3(.055, .043, .030) * (.6 + .8 * n); ma = c * .75; mr = 1.; push = c * smoothstep(.1, .5, r) * .8; }
if (ma < .015) discard; diffuseColor = vec4(mc, ma);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mr;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mm;')
      .replace('#include <normal_fragment_maps>', '{ vec2 o = r > .001 ? vQ / r : vec2(0.); normal = normalize(normal - (vTx * o.x + vTy * o.y) * push * .75); }');
  }; m.customProgramCacheKey = () => 'combat-marks'; return m;
}
export class Marks {
  constructor(G, group) {
    this.G = G; const set = mat => { const g = new THREE.PlaneGeometry(2, 2), a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 2), 2); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aK', a); const m = new THREE.InstancedMesh(g, mat, CAP); m.count = 0; m.visible = false; m.frustumCulled = false; m.receiveShadow = true; m.matrixAutoUpdate = false; m.renderOrder = 2; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(m); return { m, a, n: 0 }; }; this.any = set(material()); this.rock = set(stone()); this.mesh = this.any.m;
    this.n = 0; this.on = 0; this.at = 0; this.list = Array.from({ length: CAP }, () => ({ on: false, kind: '', v: null, b: null, p: [0, 0, 0], n: [0, 1, 0], x: [1, 0, 0], s: .02, k: 0, seed: 0, t: 0 }));
  }
  /** h = hit from G.solids, type = MARK.*, s = half width in m, dir = flight of the round (a graze lies along it). False = nothing there that keeps a mark. */
  add(h, type, s, dir = null) {
    if (!(type >= 0) || h.inside && type === 4) return false; const K = h.kind, r = h.ref; if (type === 4 && K === 'building' && this.G.city?.indoor) return false; /* the city cracks its own panes */ const q = this.list[this.n % CAP], n = h.normal; let kind = K;
    if (K === 'vessel') { const b = r?.bodies?.[h.body]; if (!b?.matrix) return false; q.b = b; } else if (K === 'vehicle') { if (!r?.toLocal || !r.matrix) return false; } else if (K === 'prop') { if (!r?.q || !r.p) return false; } else if (K === 'building' || K === 'ground') kind = 'fixed'; else return false; this.n++;
    // the way of the grain, of the graze, or any
    Z.fromArray(n).normalize(); if (type === 5 && dir) X.fromArray(dir); else if (type === 2 || type === 3 && Math.abs(Z.y) < .7) X.set(-Z.z, 0, Z.x); else X.set(Math.random() - .5, Math.random() - .5, Math.random() - .5); X.addScaledVector(Z, -X.dot(Z)); if (X.lengthSq() < 1e-4) X.set(Z.y, Z.z, Z.x).cross(Z); X.normalize(); P.fromArray(h.point);
    if (kind === 'vessel') { M.fromArray(q.b.matrix).invert(); P.applyMatrix4(M); X.transformDirection(M); Z.transformDirection(M); } else if (kind === 'vehicle') { r.toLocal(P.x, P.y, P.z, l3); const R = r.R, t = v => { const a = v.x, b = v.y, c = v.z; v.set(R[0] * a + R[1] * b + R[2] * c, R[3] * a + R[4] * b + R[5] * c, R[6] * a + R[7] * b + R[8] * c); }; P.fromArray(l3); t(X); t(Z); } else if (kind === 'prop') { Q.fromArray(r.q).invert(); P.x -= r.p[0]; P.y -= r.p[1]; P.z -= r.p[2]; P.applyQuaternion(Q); X.applyQuaternion(Q); Z.applyQuaternion(Q); }
    q.on = true; q.kind = kind; q.wall = K === 'building'; q.v = r; P.toArray(q.p); X.toArray(q.x); Z.toArray(q.n); q.s = s; q.k = type; q.seed = .02 + .98 * Math.random(); if (type === 3) { q.s = s * (.72 + .6 * Math.random()); if (Math.abs(Z.y) >= .7) q.seed = -q.seed; /* lying flat: no dust runs down */ } q.t = 0; return true;
  }
  /** World matrix of a mark into M, or false when what it is on is gone. */
  place(q) {
    const r = q.v, W = this.G.world; if (q.kind === 'vessel' && (!q.b.alive || !W.vessels.includes(r)) || q.kind === 'vehicle' && (r.gone || r.removed || this.G.vehicles?.list && !this.G.vehicles.list.includes(r)) || q.kind === 'prop' && !r.alive || q.kind === 'fixed' && r?.gone) return false;
    X.fromArray(q.x); Z.fromArray(q.n); Y.crossVectors(Z, X); const o = .004 + q.s * .03; M.makeBasis(X, Y, Z); M.scale(P.setScalar(q.s)); P.fromArray(q.p).addScaledVector(Z, o); M.setPosition(P); if (q.kind === 'vessel') M.premultiply(M2.fromArray(q.b.matrix)); else if (q.kind === 'vehicle') M.premultiply(M2.fromArray(r.matrix)); else if (q.kind === 'prop') { const a = W.alpha ?? 1; Q.fromArray(r.pq); Q2.fromArray(r.q); Q.slerp(Q2, a); P.set(r.pp[0] + (r.p[0] - r.pp[0]) * a, r.pp[1] + (r.p[1] - r.pp[1]) * a, r.pp[2] + (r.p[2] - r.pp[2]) * a); M.premultiply(M2.compose(P, Q, ONE)); } return true;
  }
  /** Is the surface still there? One or two a frame, in turn: a wall that fell takes its marks along. */
  check() { for (let i = 0; i < 24; i++) { const q = this.list[this.at++ % CAP]; if (!q.on || q.kind === 'prop') continue; if (!this.place(q)) { q.on = false; return; } const e = M.elements, x = e[8] / q.s, y = e[9] / q.s, z = e[10] / q.s, h = this.G.solids.raycast([e[12] + x * .3, e[13] + y * .3, e[14] + z * .3], [-x, -y, -z], .5, { skip: null }); if (!h || h.dist > .36 && h.ref === q.v) q.on = false; return; } }
  update(cam) {
    const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z, T = [this.any, this.rock]; if (!this.n) return; for (const t of T) t.n = 0; this.check(); for (const q of this.list) { if (!q.on) continue; if (!this.place(q)) { q.on = false; continue; } const e = M.elements; if (Math.hypot(e[12] - cx, e[13] - cy, e[14] - cz) > SEE + q.s * 400) continue; const t = q.k === 3 ? this.rock : this.any; t.a.array[t.n * 2] = q.k + (q.wall ? .25 : 0); t.a.array[t.n * 2 + 1] = q.seed; t.m.setMatrixAt(t.n++, M); }
    this.on = 0; for (const t of T) { t.m.count = t.n; t.m.visible = t.n > 0; if (t.n) { t.m.instanceMatrix.needsUpdate = true; t.a.needsUpdate = true; } this.on += t.n; }
  }
  clear() { for (const q of this.list) { q.on = false; q.v = q.b = null; } this.n = 0; for (const t of [this.any, this.rock]) { t.m.count = 0; t.m.visible = false; } }
}
/** Broken stone takes the colour and the light of the very wall it is in: the picture is multiplied onto it (1 = unchanged), so it suits every wall, in sun and in shade. */
function stone() {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `attribute vec2 aK; varying vec2 vQ; flat varying vec2 vK; void main() { vQ = position.xy; vK = aK; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; if (fract(aK.x) > .1) { /* facing stones stand a few centimetres out from the wall that is hit */ mv.xyz *= 1. - .16 / max(.4, length(mv.xyz)); vec4 c = projectionMatrix * mv; gl_Position.z = c.z / c.w * gl_Position.w; } }`,
    fragmentShader: `varying vec2 vQ; flat varying vec2 vK;
float mh(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 97.); }
float mn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mh(i), mh(i + vec2(1, 0)), f.x), mix(mh(i + vec2(0, 1)), mh(i + vec2(1, 1)), f.x), f.y); }
void main() { /* no two alike: bowl, paler fresh break around it, chips, hair cracks, dust run down the wall */
  float s0 = abs(vK.y) * 57.; vec4 R4 = vec4(mh(vec2(s0, 1.7)), mh(vec2(s0, 5.3)), mh(vec2(s0, 9.1)), mh(vec2(s0, 13.7))); vec2 q = vQ * 2.4 + vec2(0., .55); float ca = cos(R4.x * 6.28), sa = sin(R4.x * 6.28); vec2 u = mat2(ca, sa, -sa, ca) * q; u.y *= 1. + .8 * R4.y; float rr = length(u); vec2 dv = u / max(rr, .001);
  float R = (.24 + .22 * R4.z) + .52 * mn(dv * 1.5 + s0) * mn(dv * 2.3 - s0) + .22 * mn(dv * 5. + s0 * 2.) - .06, Ro = R + .07 + .48 * mn(dv * 1.9 + s0 * 3.) * mn(dv * 4.6 - s0) + .07 * mn(dv * 13. + s0), n = mn(q * 6. + s0), n2 = mn(q * 21. - s0), n3 = mn(q * 2.3 - s0);
  float c = smoothstep(R + .05, R - .10, rr), sp = smoothstep(Ro + .02, Ro - .03, rr), pit = smoothstep(.26, .03, length(u - (R4.zw - .5) * .34) + .14 * (n - .5)), chip = smoothstep(.80, .84, mn(q * 7.5 + s0 * 1.3)) * smoothstep(1.35, .8, rr), ck = smoothstep(.035, .008, abs(mn(u * 1.7 + s0) - .5)) * smoothstep(1.25, .45, rr) * .55, halo = smoothstep(1.35, .35, rr) * (.25 + .5 * n3);
  float run = vK.y < 0. ? 0. : smoothstep(.05, .35, q.y) * smoothstep(1.7 + 1.1 * R4.w, .5, q.y) * smoothstep(R * 1.15, R * .25, abs(q.x + .12 * (n3 - .5))) * (.15 + .85 * smoothstep(.35, .7, mn(vec2(q.x * 9. + s0, q.y * .7)))) * .5;
  float up = dot(q / max(length(q), .001), vec2(0., -1.)), edge = smoothstep(R * .25, R, rr); /* light falls from above: the upper wall of the bowl is dark, the lower one catches it */
  vec3 m = mix(vec3(1.), vec3(1.24, 1.21, 1.14), max(halo * .8, min(1., run * 1.9))); m = mix(m, vec3(.45, .43, .41), ck); m = mix(m, vec3(1.42, 1.39, 1.32) * (.80 + .26 * n + .16 * n2) * (1. + .16 * up), max(sp, chip * .8) * .92); m = mix(m, vec3(.70, .66, .60) * (.70 + .42 * n + .22 * n2) * (1. - .42 * up * edge), c * (.65 + .35 * R4.w)); m = mix(m, vec3(.13, .12, .11), pit * c * .92);
  float e = smoothstep(1., .9, max(abs(vQ.x), abs(vQ.y))); gl_FragColor = vec4(mix(vec3(1.), m, e) * .5, 1.); }` });
}
