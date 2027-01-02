// What a poured element comes out of: a foundry ladle for melts, a hoisted pipe for liquids, a fire nozzle with its hose for water.
// One of each, scaled to the stream; opaque and lit like everything else. Nothing is drawn while nothing is poured.
import * as THREE from 'three';
const V3 = THREE.Vector3, UP = new V3(0, 1, 0), X = new V3(1, 0, 0), _a = new V3(), _b = new V3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), CABLE = 26;
// ---- building blocks: everything ends up in one geometry per model, colour + (roughness, metalness, heat) per vertex
class Build {
  constructor() { this.P = []; this.N = []; this.C = []; this.M = []; this.I = []; }
  add(g, col, rough, metal, heat = 0) { const p = g.attributes.position, n = g.attributes.normal, o = this.P.length / 3, h = typeof heat === 'function' ? heat : () => heat; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); this.P.push(x, y, z); this.N.push(n.getX(i), n.getY(i), n.getZ(i)); this.C.push(...col); this.M.push(rough, metal, h(x, y, z)); } const ix = g.index; if (ix) for (let i = 0; i < ix.count; i++) this.I.push(o + ix.getX(i)); else for (let i = 0; i < p.count; i++) this.I.push(o + i); g.dispose(); return this; }
  rod(a, b, r, col, rough, metal, n = 7, heat = 0) { const A = new V3(...a), B = new V3(...b), d = B.clone().sub(A), l = d.length(), g = new THREE.CylinderGeometry(r, r, l, n, 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())); g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); return this.add(g, col, rough, metal, heat); }
  done() { const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n); g.setAttribute('position', f(this.P, 3)); g.setAttribute('normal', f(this.N, 3)); g.setAttribute('color', f(this.C, 3)); g.setAttribute('aM', f(this.M, 3)); g.setIndex(this.I); return g; }
}
const lathe = (pts, n = 40) => { const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), n); g.computeVertexNormals(); return g; };
// unit: the radius of the stream where it leaves. The mouth lies at the origin and faces +x.
function ladle() {
  const B = new Build(), steel = [.085, .080, .076], rust = [.16, .085, .05], brick = [.12, .10, .085], tilt = -1.02, R = 2.35, H = 4.4, m = new THREE.Matrix4(), put = g => { g.translate(-R * .93, -H, 0); g.applyMatrix4(m); return g; }; m.makeRotationZ(tilt); // tipped over its lip: the melt stands level with the mouth
  const shell = [[0, 0], [R * .80, 0], [R * .84, .12], [R * .93, H * .5], [R * .93, H * .5], [R, H - .02], [R * 1.05, H]]; B.add(put(lathe(shell)), steel, .62, .75);
  B.add(put(lathe([[R * 1.05, H], [R * 1.05, H + .10], [R * .90, H + .10], [R * .87, H - .1], [R * .74, .5], [0, .42]])), brick, .95, 0, (x, y) => .55 + .45 * Math.min(1, Math.max(0, 1.2 - y * .3)));
  for (const y of [.55, H * .46, H * .74, H - .22]) B.add(put(lathe([[R * (.80 + .2 * y / H), y - .13], [R * (.90 + .2 * y / H), y - .11], [R * (.90 + .2 * y / H), y + .11], [R * (.80 + .2 * y / H), y + .13]])), rust, .7, .55);
  for (let i = 0; i < 10; i++) { const a = (i + .5) / 10 * 6.283, g = new THREE.BoxGeometry(.13, H * .9, .22); g.translate(R * .98, H * .5, 0); g.rotateY(a); B.add(put(g), steel, .6, .7); }
  { const g = new THREE.CylinderGeometry(.62, .80, 1.5, 12, 1, true, Math.PI, Math.PI); g.rotateZ(-Math.PI / 2); g.translate(R * .93 + .1, H - .12, 0); B.add(put(g), brick, .9, 0, .8); } // the lip
  const c = new V3(-R * .93, -H * .42, 0).applyMatrix4(m), W = R * 1.42, top = 4.6; for (const s of [-1, 1]) { const g = new THREE.CylinderGeometry(.42, .42, .95, 14); g.rotateX(Math.PI / 2); g.translate(c.x, c.y, s * (R + .35)); B.add(g, rust, .5, .8); B.rod([c.x, c.y - .5, s * W], [c.x, c.y + top, s * W], .20, steel, .5, .8, 8); }
  { const g = new THREE.BoxGeometry(.7, .75, W * 2 + .8); g.translate(c.x, c.y + top, 0); B.add(g, [.42, .27, .02], .55, .2); } const e = c.y + top, k = e + 2.1; for (const s of [-1, 1]) B.rod([c.x, e, s * W * .55], [c.x, k, 0], .09, steel, .4, .9, 6);
  { const g = new THREE.CylinderGeometry(.55, .55, .5, 16); g.rotateX(Math.PI / 2); g.translate(c.x, k + .35, 0); B.add(g, [.42, .27, .02], .5, .3); } for (const s of [-.16, .16]) B.rod([c.x, k + .5, s], [c.x, k + CABLE, s], .045, [.05, .05, .05], .5, .8, 5, (x, y) => -Math.min(1, Math.max(0, (y - k - .5) / (CABLE - .5))));
  return B.done();
}
function pipe() { // hoisted riser with a bend, flanges and slings
  const B = new Build(), paint = [.30, .32, .33], dark = [.07, .07, .07], w = 1.16, P = []; const N = 14, bend = 3.1; // centre line: from the mouth (facing down and a little forward) back and up
  for (let i = 0; i <= N; i++) { const t = i / N, a = 1.05 * t; P.push(new V3(-bend * (1 - Math.cos(a)) - .22 * t, bend * Math.sin(a) + .4 * t, 0)); } const e = P[N].clone(), d = P[N].clone().sub(P[N - 1]).normalize(); P.push(e.clone().addScaledVector(d, 7.5));
  const curve = new THREE.CatmullRomCurve3(P, false, 'centripetal'); B.add(new THREE.TubeGeometry(curve, 26, w, 26), paint, .48, .35); { const g = new THREE.TubeGeometry(curve, 26, 1.0, 26), ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const q = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = q; } for (let i = 0; i < g.attributes.normal.array.length; i++) g.attributes.normal.array[i] *= -1; B.add(g, dark, .8, .3); }
  const fl = (t, r, h) => { const p = curve.getPointAt(t), q = curve.getTangentAt(t), g = lathe([[1.0, -h], [r, -h], [r, h], [1.0, h]], 26); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, q)); g.translate(p.x, p.y, p.z); B.add(g, [.16, .155, .15], .42, .8); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, b = new THREE.CylinderGeometry(.085, .085, h * 2.9, 6); b.translate(Math.cos(a) * (r - .17), 0, Math.sin(a) * (r - .17)); b.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, q)); b.translate(p.x, p.y, p.z); B.add(b, dark, .4, .9); } };
  fl(.012, 1.52, .11); fl(.30, 1.62, .13); fl(.335, 1.62, .13); fl(.80, 1.62, .13); const a = curve.getPointAt(.42), b = curve.getPointAt(.92), k = new V3((a.x + b.x) / 2, b.y + 4.6, 0); for (const q of [a, b]) for (const s of [-1, 1]) B.rod([q.x, q.y, s * w * 1.02], [k.x, k.y, 0], .06, dark, .5, .8, 5);
  { const g = new THREE.CylinderGeometry(.42, .42, .4, 14); g.rotateX(Math.PI / 2); g.translate(k.x, k.y + .2, 0); B.add(g, [.42, .27, .02], .5, .3); } B.rod([k.x, k.y + .3, 0], [k.x, k.y + CABLE, 0], .05, dark, .5, .8, 5, (x, y) => -Math.min(1, Math.max(0, (y - k.y - .3) / (CABLE - .3))));
  return B.done();
}
function nozzle() { // along +x
  const B = new Build(), brass = [.62, .42, .14], red = [.36, .022, .015], dark = [.05, .05, .05], t = (pts, c, r, m) => { const g = lathe(pts, 24); g.rotateZ(-Math.PI / 2); B.add(g, c, r, m); };
  t([[.9, -.2], [1, 0], [1.22, 0], [1.22, -.35], [1.12, -.45], [1.5, -3.4], [1.72, -3.5], [1.72, -4.1], [1.5, -4.2]], brass, .25, 1); t([[1.5, -4.2], [1.62, -4.3], [1.62, -7], [1.3, -7.1]], red, .45, .1); t([[1.3, -7.1], [1.9, -7.2], [1.9, -7.9], [1.3, -8]], brass, .3, 1);
  for (const s of [-1, 1]) { B.rod([-5.4, 0, s * 1.6], [-5.9, -.3, s * 3.0], .28, dark, .6, .2); B.rod([-5.9, -.3, s * 3], [-7.4, -.5, s * 3.1], .30, dark, .7, .1); } return B.done();
}
const hose = () => { const B = new Build(), P = [[-7.6, 0, 0], [-10.5, -.3, 0], [-14, -2.4, .4], [-16, -7, 1], [-16.6, -14, 1.2], [-16.4, -30, .8], [-16.4, -60, .8]].map(p => new V3(...p)); B.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P), 60, 1.12, 12), [.30, .24, .16], .9, 0, (x, y) => -Math.min(1, Math.max(0, (-y - 1.5) / 15)) /* negative: fades out towards its far end */); return B.done(); };

export class PourSource {
  constructor() {
    this.group = new THREE.Group(); this.group.visible = false; const u = this.u = { uGo: { value: 0 }, uHeat: { value: new THREE.Color(0, 0, 0) } };
    const mat = this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }); mat.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.vertexShader = 'attribute vec3 aM; varying vec3 vM3;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vM3=aM;'); s.fragmentShader = 'varying vec3 vM3; uniform float uGo; uniform vec3 uHeat;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if(fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))>=uGo*(1.+min(vM3.z,0.))*smoothstep(.7,1.8,length(vViewPosition))) discard;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vM3.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vM3.y;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance+=uHeat*max(vM3.z,0.)*vM3.z;'); }; mat.customProgramCacheKey = () => 'dwpour2';
    const mk = g => { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.visible = false; this.group.add(m); return m; }; this.ladle = mk(ladle()); this.pipe = mk(pipe()); this.nozzle = mk(nozzle()); this.hose = mk(hose()); this.all = [this.ladle, this.pipe, this.nozzle, this.hose];
    this.pos = new V3(); this.dir = new V3(1, 0, 0); this.size = 1; this.go = 0; this.on = 0; this.kind = ''; this.lift = 0; this.swing = 0;
  }
  /** Called every step while something pours. p mouth, v velocity there, r radius of the stream, heat: glow of the lining. */
  set(kind, p, v, r, heat, near) { if (this.kind !== kind) { this.kind = kind; this.all.forEach(m => { m.visible = m === this[kind] || kind === 'nozzle' && m === this.hose; }); this.go = 0; this.swing = .25; } this.pos.set(p[0], p[1], p[2]); this.dir.set(v[0], v[1], v[2]).normalize(); this.size = Math.max(.04, r); this.on = .12; this.lift = 0; this.near = near; if (heat) this.u.uHeat.value.setRGB(heat[0], heat[1], heat[2]); else this.u.uHeat.value.setRGB(0, 0, 0); }
  update(dt, t, sea = 0) {
    if (this.kind === '') return; this.on -= dt; const live = this.on > 0; this.go = Math.max(0, Math.min(1, this.go + dt * (live ? 7 : -1.6))); if (!live) { this.lift += dt * (2 + this.lift * 3); if (this.go <= 0) { this.clear(); return; } } this.u.uGo.value = this.go * this.go * (3 - 2 * this.go) * 1.001; this.swing *= Math.exp(-dt * 1.5); this.group.visible = true;
    const s = this.size, sw = (.012 + .05 * this.swing) * Math.sin(t * 1.7), d = this.dir; for (const m of this.all) { if (!m.visible) continue; m.position.copy(this.pos); m.position.y += this.lift * s; m.scale.setScalar(s); }
    if (this.kind === 'nozzle') { _q.setFromUnitVectors(X, d); this.nozzle.quaternion.copy(_q); _a.set(d.x, 0, d.z); if (_a.lengthSq() < 1e-4) _a.set(1, 0, 0); this.hose.quaternion.setFromUnitVectors(X, _a.normalize()); _b.copy(d).multiplyScalar(-7.6 * s); this.hose.position.copy(this.pos).add(_b); _a.set(-7.6 * s, 0, 0).applyQuaternion(this.hose.quaternion); this.hose.position.sub(_a); if (!this.near) this.hose.scale.y = -s; void sea; } // far away the hose hangs from above like the other sources, near the camera it drops down behind the player
    else { const m = this[this.kind]; m.quaternion.setFromAxisAngle(UP, Math.atan2(-d.z, d.x)); _q2.setFromAxisAngle(X, sw); m.quaternion.multiply(_q2); }
  }
  clear() { this.kind = ''; this.go = this.on = this.lift = 0; this.group.visible = false; for (const m of this.all) m.visible = false; }
}
