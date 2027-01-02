// Lawns and wild grass at eye height: small crossed cards of real blades on a wrapped grid that follows the camera, in two rings. The vertex shader reads height, cover and the ground's own colour patches from the maps, so grass and soil always agree.
import * as THREE from 'three';
import { worldMaterial, depthFirst } from './material.js';
import { HEIGHT_VS, DET } from './bake.js';
import { CELL } from './layout.js';
import { LY, rng } from './leaves.js';
import { WIND_GLSL } from './flora.js';
/** Colour patches of the ground: x = large scale, y = middle scale, z = bare soil 0..1. Same numbers in ground.js. */
export const TONE_GLSL = /* glsl */`vec3 toneOf(vec4 m1,vec4 m2,vec4 m3){ float mac=(m1.b-.35)*1.3+(m2.b-.45)*.8, mid=m3.a+m2.a-.8; return vec3(mac,mid,smoothstep(.62,.95,.46+mid*.95-mac*.4)); }
vec3 wildTone(vec3 t){ return mix(vec3(.062,.092,.019),vec3(.185,.182,.056),clamp(.42+t.x*1.1+t.y*.8,0.,1.)); } vec3 lawnTone(vec3 t){ return mix(vec3(.050,.088,.016),vec3(.125,.158,.038),clamp(.42+t.x*.9+t.y*.45,0.,1.)); }`;
const CUT = 'float ly=floor(vT.x+.5); vec4 tx=texture(uLeaf,vec3(vU,ly)); vec2 dt=max(abs(dFdx(vU)),abs(dFdy(vU)))*LEAFRES; float lod=max(0.,log2(max(max(dt.x,dt.y),1e-4))); if(tx.a*(1.+min(lod,5.)*.30)<.42) discard;';
/** Grass of the city (city/lawn.js): 160 m around the eye, half a metre fine; null while there is no city. */
export const town = { uTown: { value: null }, uTownOn: { value: 0 } };
class Ring {
  constructor(o, uni, leaf) {
    const far = !!o.far;
    const r = rng(o.seed), P = [], F = [], N = [], I = []; for (let c = 0; c < o.cards; c++) { const a = c * 2.4 + r(), s = r(), b = P.length / 3; for (let k = 0; k < 3; k++) for (const x of [-.5, .5]) { P.push(x, k / 2, c); N.push(0, 1, 0); F.push(a, s, r(), 0); } I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2, b + 2, b + 3, b + 4, b + 3, b + 5, b + 4); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aFx', new THREE.Float32BufferAttribute(F, 4)); g.setIndex(I); const n = o.n, S = o.step, id = new Float32Array(n * n * 4); for (let i = 0; i < n * n; i++) id.set([(i % n + r()) * S, (Math.floor(i / n) + r()) * S, r(), r()], i * 4); this.R = n * S / 2;
    // the same cells sorted into tiles; each frame only the tiles that can show a blade are sent
    let TILE = far ? 8 : 6; while (n % TILE) TILE++; this.T = TILE; const m = this.m = n / TILE, all = this.all = new Float32Array(id.length); let w = 0; for (let tz = 0; tz < m; tz++) for (let tx = 0; tx < m; tx++) for (let k = 0; k < TILE; k++) for (let i = 0; i < TILE; i++, w += 4) { const q = ((tz * TILE + k) * n + tx * TILE + i) * 4; for (let a = 0; a < 4; a++) all[w + a] = id[q + a]; }
    this.S = S; this.far = far; this.sent = new Int16Array(m * m).fill(-1); this.pick = new Int16Array(m * m); this.nSent = 0; this.cell = new THREE.InstancedBufferAttribute(new Float32Array(all.length), 4); this.cell.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iCell', this.cell); g.instanceCount = 0;
    this.uC = { value: new THREE.Vector3() }; this.material = worldMaterial({ name: 'turf', params: { side: THREE.DoubleSide }, trans: true, uniforms: { ...uni, ...town, uBC: this.uC, uStep: { value: S }, uRing: { value: new THREE.Vector4(n * S, this.R, o.wide, o.far ? 1 : 0) } }, defines: { LEAFRES: leaf + '.' },
      vPars: `attribute vec4 iCell,aFx; uniform vec3 uBC,uBA; uniform vec4 uRing,uWho; uniform float uRA,uStep; uniform sampler2D uMaskT,uCoverT; uniform highp sampler2D uTown; uniform float uTownOn; float lh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); } float ln2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(lh(i),lh(i+vec2(1,0)),f.x),mix(lh(i+vec2(0,1)),lh(i+vec2(1,1)),f.x),f.y); } uniform mediump sampler2DArray uDetail; varying vec2 vU; varying vec4 vT; varying vec3 vC; ${HEIGHT_VS} ${TONE_GLSL} ${WIND_GLSL}`,
      vMain: /* glsl */`vec2 b=iCell.xy+floor((uBC.xz-iCell.xy)/uRing.x+.5)*uRing.x; float ds=distance(b,uBC.xz), da=distance(b,uBA.xz);
        #define NEAR (uRing.w<.5)
        // most cells of a ring carry nothing (roads, water, the other ring's part): they stop here, before the dear reads
        float kRing=NEAR?1.-smoothstep(uRA*.74,uRA*.98,da):smoothstep(uRA*.62,uRA*.92,da)*(1.-smoothstep(uRing.y*.60,uRing.y*.97,ds)); vec2 gu=groundUV(b); vec4 cv=vec4(1.); if(kRing>=.04) cv=textureLod(uCoverT,gu,0.); float hard=smoothstep(.12,.42,max(max(cv.a,cv.b),cv.g)); vec4 tw=vec4(0.); if(uTownOn>.5&&kRing>=.04){ tw=textureLod(uTown,b/160.,0.); vec2 ti=floor(b/16.); if(abs(tw.a-(mod(ti.x*7.+ti.y*13.,50.)+1.))>.5) tw=vec4(0.); if(tw.a>.5){ /* the city knows better: lawn or none; the edge runs straight between the texels */ vec2 gq=b*2.-.5, gi=floor(gq), gf=gq-gi; float ed=mix(mix(textureLod(uTown,(gi+.5)/320.,0.).r,textureLod(uTown,(gi+vec2(1.5,.5))/320.,0.).r,gf.x),mix(textureLod(uTown,(gi+vec2(.5,1.5))/320.,0.).r,textureLod(uTown,(gi+1.5)/320.,0.).r,gf.x),gf.y); tw.r=step(.09,ed); tw.b=clamp(1.-ed/.55,0.,1.); hard=1.-tw.r; cv.r=1.; } }
        if((1.-hard)*kRing<.04){ dwPos=vec3(b.x,-900.,b.y); vU=vec2(0.); vT=vec4(0.); vC=vec3(0.); objectNormal=vec3(0.,1.,0.); } else {
        float gh=tw.a>.5?tw.g:groundH(b); vec4 mk=textureLod(uMaskT,gu,0.); vec2 b2=vec2(.76484*b.x-.64422*b.y,.64422*b.x+.76484*b.y), b3=vec2(-.32329*b.x-.94630*b.y,.94630*b.x-.32329*b.y);
        vec3 tn=toneOf(textureLod(uDetail,vec3(b/310.,${DET.LITTER}.),0.),textureLod(uDetail,vec3(b2/137.,${DET.ROCK}.),0.),textureLod(uDetail,vec3(b3/39.,${DET.RIPPLE}.),0.));
        float mow=smoothstep(.35,.7,cv.r), wild=smoothstep(.30,.62,mk.g+(iCell.z-.5)*.35)*step(.9,gh)*(1.-smoothstep(.35,.7,mk.r)), lush=sin(b.x*.21+sin(b.y*.17)*2.)*sin(b.y*.19+1.3*sin(b.x*.11));
        if(tw.a>.5) wild=0.; float cov=max(wild*(1.-smoothstep(.25,.75,tn.z+(iCell.w-.5)*.5)*.9),mow)*(1.-hard); float card=position.z, layer=${LY.TUFT}., h2=fract(iCell.w*7.13+card*.377), h3=fract(iCell.z*11.7+card*.61);
        float H=mix((.15+.26*h2*h2)*(1.+.45*lush)*(1.+.8*smoothstep(.8,.45,mk.g)),.045+.045*h2,mow), W=mix(H*1.15+.16,.34,mow)*uRing.z; float worn=0., dry=0.; if(tw.a>.5){ /* thin and yellow in places, long along walls and paths */ float n1=ln2(b*.31+21.), n2=ln2(b*.13+3.)*.7+ln2(b*.9)*.3; worn=smoothstep(.70,.84,n1); dry=smoothstep(.48,.80,n2); H=(.055+.060*h2+.03*ln2(b*.55))*(1.-.45*worn)+tw.b*tw.b*(.05+.11*h3); W=.30*uRing.z; cov*=1.-worn*step(.35,fract(iCell.z*5.3+card*.31)); } bool flat_=false;
        float bed=sin(b.x*.13+4.)*sin(b.y*.11+1.7*sin(b.x*.07))+.5*sin(b.x*.61+b.y*.47); if(card<.5&&iCell.w>mix(.72-.35*smoothstep(.35,1.,bed),.985,mow)){ layer=${LY.FLOWERS}.; H=mix(H*.9+.10,.09,mow); W=mix(H*1.05,.14,mow)*mix(1.,1.4,uRing.w); }
        if(NEAR&&card>1.5&&card<2.5&&mow<.3&&iCell.z>.74-.25*tn.z){ flat_=true; layer=${LY.LITTER}.; cov=wild*(1.-hard); }
        float k=cov*kRing; if(k<.04) k=0.;
        float a=iCell.z*6.283+aFx.x; vec2 sd=vec2(cos(a),sin(a)), fd=vec2(-sd.y,sd.x), off=vec2(cos(a*3.7),sin(a*3.7))*sqrt(h3)*uStep*.75, at=b+off; vec3 base=vec3(at.x,gh-.012,at.y);
        if(flat_){ vec2 p=at+(sd*position.x+fd*(position.y-.5))*.62; dwPos=vec3(p.x,groundH(p)+.014,p.y); if(k<=0.) dwPos=vec3(b.x,-900.,b.y); }
        else { float v=position.y; H*=min(1.,k*1.6); dwPos=base+vec3(sd.x,0.,sd.y)*position.x*W+vec3(0.,v*H,0.)+vec3(fd.x,0.,fd.y)*v*v*H*(.18+.35*h3); dwPos=windSway(dwPos,base,v,v*H*2.0,iCell.z,H*1.5);
         if(uWho.w>0.){ vec2 q=base.xz-uWho.xz; float d=length(q); if(abs(base.y-uWho.y)<2.2) dwPos.xz+=q/max(d,.05)*smoothstep(.55,.15,d)*v*H*.9, dwPos.y-=smoothstep(.55,.15,d)*v*H*.55; } if(k<=0.) dwPos=vec3(b.x,-900.,b.y); }
        vU=vec2(position.x*(layer==${LY.TUFT}.?mix(.80,.50,mow):1.)+.5,position.y); vT=vec4(layer,iCell.w,mow,flat_?0.:1.); vC=mix(wildTone(tn),lawnTone(tn),mow)*(.82+.36*h3)*(flat_?1.:mix(.46,1.16,position.y)); if(tw.a>.5) vC=1.6*mix(mix(vec3(.052,.098,.020),vec3(.092,.136,.034),ln2(b*.07)*.6+.4*h2),vec3(.215,.190,.080),clamp(dry*.55+worn*.3+.25*step(.86,h3),0.,1.))*(.80+.40*h3)*mix(.50,1.20,position.y); objectNormal=normalize(vec3(fd.x*.22,1.,fd.y*.22)); }`,
      depth: true, depthPars: 'uniform mediump sampler2DArray uLeaf; varying vec2 vU; varying vec4 vT;\n', depthFrag: CUT, fPars: 'uniform mediump sampler2DArray uLeaf; varying vec2 vU; varying vec4 vT; varying vec3 vC;', fSurf: /* glsl */`${CUT}
        vec3 c=tx.rgb*tx.rgb, g=c/vec3(.088,.104,.030)*vC; if(ly==${LY.LITTER}.) g=c*(.6+.6*vT.y); if(ly==${LY.FLOWERS}.&&tx.b>.62){ float hs=fract(vT.y*37.+floor(vWP.x*.09)*.37+floor(vWP.z*.09)*.61); g=c*(hs<.40?vec3(.90,.62,.04):hs<.66?vec3(.90,.88,.80):hs<.86?vec3(.60,.20,.55):vec3(.80,.14,.08)); }
        diffuseColor.rgb=g; dwTrans=g*vec3(1.25,1.15,.5)*vT.w*mix(.75,.45,vT.z); dwRough=.85; dwSpec=.12; dwAO=mix(.55,1.,vU.y);`, fNormal: ' ' });
    const M = this.mesh = new THREE.Mesh(g, this.material); M.frustumCulled = false; M.receiveShadow = true; M.name = o.far ? 'grassFar' : 'grass';
  }
}
const PAD = .9; // how far a card reaches out of its cell, metres
/** Can grass grow anywhere in this square? Same limits as in the vertex shader, on all map cells its reading can touch; remembered until the ground is changed. */
const grown = new Map(); let grownV = -1;
function grows(T, x0, z0, w) {
  if (grownV !== (T.version | 0) || grown.size > 60000) { grown.clear(); grownV = T.version | 0; } const key = Math.round(x0 / w) * 65536 + Math.round(z0 / w) + (w > 3 ? 4e9 : 0); let v = grown.get(key); if (v !== undefined) return v;
  let hard = true, bare = true; for (let z = z0 - 2 * CELL; z <= z0 + w + 2 * CELL + .01; z += CELL) for (let x = x0 - 2 * CELL; x <= x0 + w + 2 * CELL + .01; x += CELL) { if (Math.max(T.coverAt(x, z, 1), T.coverAt(x, z, 2), T.coverAt(x, z, 3)) < 109) hard = false; if (T.maskAt(x, z, 1) > 30 || T.coverAt(x, z, 0) > 87) bare = false; if (!hard && !bare) { grown.set(key, true); return true; } }
  grown.set(key, false); return false;
}
const FR = new THREE.Frustum(), PV = new THREE.Matrix4();
export class Turf {
  constructor(q, leaf) { grown.clear(); const n = { medium: [70, 80], high: [96, 112], ultra: [112, 132] }[q] || [96, 112], uni = { uBA: { value: new THREE.Vector3() }, uRA: { value: 0 } }; this.near = new Ring({ seed: 6, cards: 7, n: n[0], step: .25, wide: 1 }, uni, leaf); this.far = new Ring({ seed: 7, cards: 4, n: n[1], step: .60, wide: 1.9, far: true }, uni, leaf); uni.uRA.value = this.near.R; this.uBA = uni.uBA.value; this.group = new THREE.Group(); this.group.name = 'turf'; this.near.mesh.renderOrder = 1; this.far.mesh.renderOrder = 2; for (const r of [this.near, this.far]) depthFirst(r.mesh, .5); this.group.add(this.near.mesh, this.far.mesh); }
  update(camera, hf) {
    const e = camera.matrixWorld.elements, x = e[12], z = e[14], l = Math.hypot(e[8], e[10]) || 1, fx = -e[8] / l, fz = -e[10] / l, k = Math.min(1, l * 1.2), alt = e[13] - hf.heightAt(x, z), any = R => { for (let i = 0; i <= 3; i++) for (let j = -1; j <= 1; j++) { const X = x + (fx * i * .6 - fz * j * .6) * R, Z = z + (fz * i * .6 + fx * j * .6) * R; if (hf.maskAt(X, Z, 1) > 55 || hf.coverAt(X, Z, 0) > 70) return true; } return false; };
    for (const r of [this.near, this.far]) { r.uC.value.set(x + fx * k * r.R * .72, 0, z + fz * k * r.R * .72); r.mesh.visible = alt < r.R * (r === this.near ? .9 : .7) && any(r.R); } this.uBA.copy(this.near.uC.value); PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert()); FR.setFromProjectionMatrix(PV); for (const r of [this.near, this.far]) if (r.mesh.visible) this.tiles(r, hf, e[13]);
  }
  /** Picks the tiles of a ring that are in the picture, in its reach and on ground that can carry grass. A tile keeps its place in the world while the ring moves on. */
  tiles(r, hf, eye) {
    const { m, S, T: TILE } = r, w = TILE * S, L = m * w, cx = r.uC.value.x, cz = r.uC.value.z, ax = this.uBA.x, az = this.uBA.z, RA = this.near.R, P = FR.planes, y0 = hf.heightAt(cx, cz), lo = Math.min(y0, eye) - 40, hi = Math.max(y0, eye) + 40; let n = 0, same = true;
    for (let tz = 0; tz < m; tz++) for (let tx = 0; tx < m; tx++) {
      // the cells of one tile can lie on both ends of the ring: then both places count
      const a0 = Math.floor((cx - tx * w) / L + .5), a1 = Math.floor((cx - tx * w - w) / L + .5), b0 = Math.floor((cz - tz * w) / L + .5), b1 = Math.floor((cz - tz * w - w) / L + .5); let on = false;
      for (let a = a1; a <= a0 && !on; a++) for (let b = b1; b <= b0 && !on; b++) {
        const x0 = tx * w + a * L, z0 = tz * w + b * L, x1 = x0 + w, z1 = z0 + w; const nx = Math.max(x0 - ax, 0, ax - x1), nz = Math.max(z0 - az, 0, az - z1), dn = Math.hypot(nx, nz), df = Math.hypot(Math.max(ax - x0, x1 - ax), Math.max(az - z0, z1 - az));
        if (r.far ? df < RA * .62 || Math.hypot(Math.max(x0 - cx, 0, cx - x1), Math.max(z0 - cz, 0, cz - z1)) > r.R * .97 : dn > RA * .98) continue;
        let seen = true; for (let k = 0; k < 6 && seen; k++) { const q = P[k], N = q.normal; if (N.x * (N.x > 0 ? x1 + PAD + S : x0 - PAD - S) + N.y * (N.y > 0 ? hi : lo) + N.z * (N.z > 0 ? z1 + PAD + S : z0 - PAD - S) + q.constant < 0) seen = false; }
        if (seen && grows(hf, x0, z0, w)) on = true;
      }
      if (on) { const t = tz * m + tx; if (r.sent[n] !== t) same = false; r.pick[n++] = t; }
    }
    r.mesh.geometry.instanceCount = n * TILE * TILE; if (!n) { r.mesh.visible = false; return; } if (same && n <= r.nSent) return;
    const z = TILE * TILE * 4, A = r.cell.array; for (let i = 0; i < n; i++) { const t = r.pick[i]; if (r.sent[i] === t) continue; r.sent[i] = t; for (let k = 0, p = i * z, q = t * z; k < z; k++) A[p + k] = r.all[q + k]; } r.nSent = n; r.cell.clearUpdateRanges(); r.cell.addUpdateRange(0, n * z); r.cell.needsUpdate = true;
  }
  dispose() { for (const r of [this.near, this.far]) { r.mesh.geometry.dispose(); r.material.dispose(); } }
}
