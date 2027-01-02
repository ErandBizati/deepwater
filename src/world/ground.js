// Terrain surface: CDLOD quadtree (one instanced draw, no cracks) + layered procedural material.
import * as THREE from 'three';
import { RES, CELL, ORIGIN_X, ORIGIN_Z, SIZE } from './layout.js';
import { HEIGHT_VS, DET } from './bake.js';
import { worldMaterial } from './material.js';
import { TONE_GLSL } from './turf.js';
const N = 32, LEAF = 64, LEVELS = 9, MAXI = 900, D = DET;
const FRAG_PARS = /* glsl */`
${TONE_GLSL}
uniform vec4 uWind; uniform sampler2D uNormT, uMaskT, uCoverT; uniform float uDetL;
#ifdef DEEP // tile wholly under the sea, seen from above it: the moving water hides what the costly anisotropic filter adds
float dwL; vec4 det(float l,vec2 uv,float k){return textureLod(uDetail,vec3(uv,l),dwL+k);}
#else
vec4 det(float l,vec2 uv,float k){return texture(uDetail,vec3(uv,l));}
#endif
vec2 rot(vec2 p,float a){float s=sin(a),c=cos(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
vec4 tri(vec3 q,vec3 a,float k){return det(${D.ROCK}.,q.xz,k)*a.y+det(${D.ROCK}.,q.zy,k)*a.x+det(${D.ROCK}.,q.xy,k)*a.z;}
`;
const SURF = /* glsl */`
#ifdef DEEP
 { vec3 a=dFdx(vWP),b=dFdy(vWP); float x=dot(a,a),y=dot(b,b),M=max(x,y),m=max(min(x,y),M*.0625); dwL=.25*log2(max(M*m,1e-16))+uDetL; } // between the long and the short side of the pixel
#endif
 vec2 p=vWP.xz; float h=vWP.y, dist=length(cameraPosition-vWP);
 vec2 guv=(p-vec2(${ORIGIN_X}.,${ORIGIN_Z}.))/${SIZE}.; vec4 nt=texture(uNormT,guv), mk=texture(uMaskT,guv);
 vec3 mn; mn.xz=nt.xy*2.-1.; mn.y=sqrt(max(1.-dot(mn.xz,mn.xz),.02)); float steep=1.-mn.y;
 // large scale variation from the detail array read at low frequency: breaks up every tile
 vec4 m1=det(${D.LITTER}.,p/310.,-8.276), m2=det(${D.ROCK}.,rot(p,.7)/137.,-7.098), m3=det(${D.RIPPLE}.,rot(p,1.9)/39.,-5.285);
 vec3 tone=toneOf(m1,m2,m3); m3.b=m3.a; float mac=tone.x, mid=tone.y;
 // --- sand
 float foam=0.;
 float wn=mac*.35+mid*.3; vec2 q=p+vec2(m2.a,m1.a)*1.3; float near=1.-smoothstep(45.,190.,dist);
 vec4 r1=det(${D.RIPPLE}.,rot(q,.35)/5.3,-2.406), r2=det(${D.GRAIN}.,p/1.9,-0.926), s1=det(${D.SEA}.,rot(q,-.5)/6.1,-2.609), s2=det(${D.SEA}.,rot(q,.25)/19.,-4.248);
 float under=smoothstep(.15,-.5,h), foot=smoothstep(.25,.8,m3.a+mac*.3)*(1.-under);
 // the last thin sheet of every wave: same clock and phase as the surf in the sea shader, fast up, slow back; behind it the sand stays dark and glossy
 float sph=fract((.8976*uTime+1.6*sin(p.x*.021+p.y*.013)+1.1*sin(p.y*.037-p.x*.009))*.159155+mid*.05), run=sph<.28?sin(sph*5.61):1.-pow((sph-.28)/.72,1.35), top=(.16+.014*min(uWind.z,22.))*(.8+.5*(mac*.5+mid*.4+.4)), swash=.03+top*run;
 float film=smoothstep(swash+.012,swash-.02,h)*(1.-under), wet=max(film,1.-smoothstep(top+.04,top+.24,h)), damp=1.-smoothstep(.55,1.15,h+wn);
 vec3 sand=mix(vec3(.58,.475,.335),vec3(.70,.60,.45),saturate(.5+wn*1.4+r2.a*.3-.15)); sand*=.80+.28*r2.a+.12*r1.b;
 sand=mix(sand,vec3(.72,.67,.555)*(.90+.14*s1.b*near+.10*mac),under*.8);
 sand*=mix(vec3(1.),vec3(.80,.77,.72),damp*(1.-under)); sand*=mix(vec3(1.),vec3(.62,.59,.55),wet*(1.-under));
 // wrack line: dark strands of dried weed left at the last high tide
 float sl=max(length(mn.xz),.012); vec4 str=det(${D.GRASS}.,rot(p,.2)/1.7,-0.766), st2=det(${D.ROCK}.,p/3.3,-1.722); float wl=(h-(1.02+.10*sin(p.y*.11+m2.a*7.)+.16*mac))/sl; // metres up the beach
 float clump=st2.b*.75+m3.b*.6+str.b*.5; float wr=smoothstep(1.1,.15,abs(wl+(m3.b-.4)*2.2))*smoothstep(.80,1.12,clump); wr=max(wr,smoothstep(.5,.05,abs(wl+3.1+(m2.b-.4)*3.))*smoothstep(.95,1.25,clump)*.8); wr*=smoothstep(.35,.15,steep)*(1.-under);
 vec4 db=det(${D.LITTER}.,rot(p,1.3)/1.15,-0.202); float lt0=det(${D.LITTER}.,rot(p,.4)/2.9,-1.536).b; wr*=smoothstep(.30,.46,db.b*.8+str.b*.25)*smoothstep(.34,.56,m3.a*.7+m1.a*.35); wr*=smoothstep(.35,.75,m2.a*.6+lt0*.6); sand=mix(sand,vec3(.17,.125,.08)*(.45+1.2*db.a),wr*.55);
 #ifndef DEEP
 if(h>-.2&&h<1.2&&dist<240.){ float e=(swash-h)/sl, lc=det(${D.CORAL}.,rot(p,.6)/1.3+vec2(0.,run*.12),-.4).b, l2=det(${D.CORAL}.,p/.47,.9).a, back=smoothstep(.28,1.,sph); // metres behind the front
  float fo=smoothstep(-.05,.05,e)*smoothstep(.34,.08,e)*(.95-.55*back)*(.55+.6*lc); fo=max(fo,smoothstep(.0,.3,e)*smoothstep(4.5,.3,e)*smoothstep(.56+.16*back,.70+.16*back,lc*.75+l2*.35)*(.8-.5*back)); fo*=smoothstep(.35,.15,steep)*smoothstep(240.,120.,dist); sand=mix(sand,vec3(.80,.82,.80),saturate(fo)); foam=fo; }
 #endif
 vec2 sn=(r1.xy*2.-1.)*(1.-film*.8)*(.65*(1.-wet)*(1.-under)*(1.-foot*.6))+(r2.xy*2.-1.)*(.35+.6*foot)*(1.-wet*.75)+((s1.xy*2.-1.)*.62+(s2.xy*2.-1.)*.22)*under*(.25+.75*near);
 // --- vegetation floor
 float veg=mk.g; vec4 g1=det(${D.LAWN}.,p/1.9,-.926), g2=det(${D.LAWN}.,rot(p,.8)/6.7,-2.744), lt=det(${D.LITTER}.,rot(p,.4)/2.9,-1.536);
 float blade=(.22+1.45*g1.a*mix(1.,g2.a*2.,.5))*(.72+.4*g1.b); vec3 grass=wildTone(tone)*blade; grass=mix(grass,vec3(.235,.195,.095)*blade,smoothstep(.45,.9,mid*.7+m1.a*.8)*.35);
 vec3 soil=mix(vec3(.070,.050,.032),vec3(.165,.118,.070),lt.a)*(.5+.75*lt.b); { vec4 dl=det(${D.LITTER}.,rot(p,2.1)/.83,.27); soil=mix(soil,mix(vec3(.17,.10,.045),vec3(.24,.185,.09),dl.a)*(.45+dl.b),smoothstep(.42,.62,dl.b+m3.a*.25-.08)*.8); } // dead leaves lie on the bare spots
 float bare=smoothstep(.30,.70,tone.z+(g1.b-.45)*.5+(lt.b-.4)*.3); vec3 vg=mix(grass,soil,bare*.92);
 float vb=smoothstep(.30,.58,veg+(g1.b-.45)*.45+mid*.22)*smoothstep(.02,.2,veg); float rim=vb*(1.-vb)*4.;
 // --- rock (triplanar)
 vec3 an=pow(abs(mn),vec3(4.)); an/=an.x+an.y+an.z; vec3 rp=vWP+vec3(m2.a,0.,m1.a)*2.;
 vec4 ry=det(${D.ROCK}.,rp.xz/3.4,-1.766), rx=det(${D.ROCK}.,rp.zy/3.4,-1.766), rz=det(${D.ROCK}.,rp.xy/3.4,-1.766), rl=tri(rp.zyx/19.+.3,an.zyx,-4.248), rf=tri(rp/.83,an,0.269); rf=mix(vec4(.5,.5,.55,.5),rf,1.-smoothstep(12.,45.,dist));
 vec4 rk=ry*an.y+rx*an.x+rz*an.z; float strata=.5+.5*sin(vWP.y*5.2+m2.b*9.+rl.b*4.);
 vec3 rock=mix(vec3(.15,.130,.098),vec3(.43,.38,.285),saturate(rk.b*.9+strata*.18*(1.-an.y)+mac*.4))*(.38+.85*rl.b+.2*rk.a)*(.7+.55*rf.b);
 rock*=1.-.62*smoothstep(.62,.30,rk.b*.55+rl.b*.45)*steep*1.6; rock=mix(rock,rock*vec3(.80,.62,.42),smoothstep(.45,.7,rl.a)*.55); float tide=smoothstep(1.15,.25,h+rk.b*.5)*smoothstep(-.9,-.1,h); rock=mix(rock,rock*vec3(.26,.25,.20),tide);              // black algae zone
 rock=mix(rock,rock*vec3(.72,.80,.42)+vec3(.0,.012,.0),smoothstep(-.1,-.8,h)*.7);
 rock=mix(rock,rock*vec3(.60,.62,.44),smoothstep(1.6,3.6,h)*smoothstep(.35,.8,m2.a+rl.a*.5-.2)*.8); rock*=1.-.5*smoothstep(.5,.15,rl.b)-.35*smoothstep(.35,.1,rk.b);
 { float fl=(1.-smoothstep(.1,.5,steep))*smoothstep(.2,.9,h), pit=smoothstep(.62,.30,rf.b*.55+rk.a*.45); rock*=mix(1.,(.62+.62*rk.b)*(1.-.72*pit),fl); } // level rock on land: pitted limestone, dark in the holes
 float rb=smoothstep(.34,.60,mk.r+(rk.b-.45)*.45+smoothstep(.12,.42,steep)*.75);
 // --- sea life covers
 vec4 co=det(${D.CORAL}.,p/2.3,-1.202), c2=det(${D.CORAL}.,rot(p,1.)/7.7,-2.945); vec3 reef=mix(vec3(.20,.165,.11),vec3(.40,.33,.21),ry.a*.6+rl.b*.5); reef=mix(reef,vec3(.34,.12,.15),smoothstep(.52,.66,c2.a+m3.a*.2-.1)*.8); reef=mix(reef,vec3(.42,.30,.07),smoothstep(.60,.70,co.a*.5+rl.a*.6)*.7); reef=mix(reef,vec3(.13,.17,.06),smoothstep(.45,.65,g1.a+m2.a*.3-.15)*.75); reef*=(.45+.75*ry.b+.25*co.b)*(.55+.85*rf.b);
 float cb=smoothstep(.18,.5,mk.a+(co.b-.5)*.4+(m3.b-.5)*.4)*smoothstep(.0,.12,mk.a), gb=smoothstep(.25,.65,mk.b+(g1.b-.4)*.5+mid*.35)*smoothstep(.0,.15,mk.b)*(1.-cb);
 vec3 sg=mix(vec3(.042,.062,.022),vec3(.105,.115,.045),g1.a*.7+g2.a*.4)*(.6+.6*g1.b);
 vec3 c=sand; c=mix(c,sg,gb*.92); c=mix(c,soil*1.1,rim*.35); c=mix(c,vg,vb); c=mix(c,rock,rb); c=mix(c,reef,cb*(1.-rb*.4));
 #ifndef DEEP
 vec4 cv=texture(uCoverT,guv); float lawn=smoothstep(.30,.62,cv.r+(g1.b-.45)*.3), pave=smoothstep(.12,.42,cv.g+(m3.b-.5)*.12), dug=smoothstep(.22,.62,cv.a+(lt.b-.4)*.35+(m3.b-.5)*.3), soot=smoothstep(.08,.55,cv.b+(m2.a-.5)*.35+(lt.b-.4)*.25)*step(.01,cv.b);
 { float mow=.5+.5*sin((p.x*.8+p.y*.6)*.9); vec3 tf=lawnTone(tone)*blade; tf*=mix(1.,.90+.14*mow,1.-smoothstep(60.,260.,dist)); tf=mix(tf,vec3(.26,.215,.115)*(.7+.5*g2.a),smoothstep(.62,.95,mid*.8+m1.a*.7)*.28); c=mix(c,tf,lawn*(1.-rb)); }
 { vec4 k1=det(${D.CONCRETE}.,p/4.3,-2.104); vec3 gr=mix(vec3(.37,.325,.25),vec3(.56,.505,.40),r2.a*.7+m3.a*.3)*(.72+.42*r2.b)*(.82+.3*mac); gr=mix(gr,vec3(.40,.385,.35)*(.3+1.4*k1.a)*(.85+.25*mac),smoothstep(.62,.85,cv.g)); c=mix(c,gr,pave*(1.-rb)); }
 { vec3 so=mix(soil*.9,sand*vec3(.66,.60,.52),smoothstep(2.4,.6,h))*(.55+.6*rk.b); c=mix(c,so,dug*(1.-rb*.7)); c=mix(c,c*.12+vec3(.007,.006,.005),soot*.92); }
 #endif
 diffuseColor.rgb=c;
 vec2 dn=sn*(1.-wr*.5); dn=mix(dn,mix((g1.xy*2.-1.)*.8+(g2.xy*2.-1.)*.4,(lt.xy*2.-1.)*1.1,bare*vb),max(vb,gb)); dn=mix(dn,(rf.xy*2.-1.)*.8+(rk.xy*2.-1.)*1.5+(rl.xy*2.-1.)*.8,rb); dn=mix(dn,(rf.xy*2.-1.)*.9+(ry.xy*2.-1.)*1.3+(rl.xy*2.-1.)*.9+(co.xy*2.-1.)*.4,cb*(1.-rb*.4));
 #ifndef DEEP
 dn=mix(dn,(g1.xy*2.-1.)*.75,lawn*(1.-rb)); dn=mix(dn,(r2.xy*2.-1.)*.5,pave*(1.-rb)); dn=mix(dn,(rk.xy*2.-1.)*1.2+(lt.xy*2.-1.)*.9,dug*(1.-rb*.7));
 #endif
 dn*=1.-smoothstep(60.,420.,dist)*.55;
 dwN=normalize(mn+vec3(dn.x,0.,dn.y)*mix(1.,.8,steep)+vec3(0.,dn.x*an.x+cos(vWP.y*5.2+m2.b*9.)*.35*steep,0.)*rb*.8);
 dwRough=mix(mix(.93,.90,vb),.86,rb); dwRough=mix(dwRough,mix(.30,.07,film*(1.-foam)),wet*(1.-under)*(1.-vb)*(1.-wr)*(1.-rb*.5)); dwRough=mix(dwRough,.95,under);
 dwAO=mix(1.,nt.z,.85)*mix(1.,.45+.6*rk.b,rb)*mix(1.,.55+.5*g1.b,vb)*mix(1.,.5+.6*co.b,cb); diffuseColor.rgb*=mix(1.,dwAO,.35);
`;
export class Ground {
  constructor(hf) {
    this.hf = hf;
    const g = new THREE.InstancedBufferGeometry(), pos = [], idx = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pos.push(i, 0, j);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx);
    this.inst = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iNode', this.inst); g.instanceCount = 0;
    this.uCam = { value: new THREE.Vector3() };
    const make = deep => worldMaterial({
      name: deep ? 'groundDeep' : 'ground', defines: deep ? { DEEP: 1 } : {}, under: true, uniforms: { uGCam: this.uCam, uDetL: { value: Math.log2(hf.cfg.det) } },
      vPars: `attribute vec4 iNode; uniform vec3 uGCam; ${HEIGHT_VS}`,
      vMain: `float cell=iNode.z/${N}.; vec2 g=position.xz, w=iNode.xy+g*cell; float h0=groundH(w); float ds=distance(uGCam,vec3(w.x,h0,w.y));
        float k=clamp((ds-iNode.w*.62)/(iNode.w*.33),0.,1.); g-=fract(g*.5)*2.*k; w=iNode.xy+g*cell; dwPos=vec3(w.x,groundH(w),w.y); objectNormal=vec3(0.,1.,0.);`,
      fPars: FRAG_PARS, fSurf: SURF, fNormal: 'normal=normalize((viewMatrix*vec4(dwN,0.)).xyz);',
    });
    this.material = make(false); const mesh = this.mesh = new THREE.Mesh(g, this.material); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.name = 'ground'; mesh.renderOrder = 3; /* after plants and lawn, which hide much of it */
    const g2 = new THREE.InstancedBufferGeometry(); for (const k of ['position', 'normal']) g2.setAttribute(k, g.attributes[k]); g2.setIndex(g.index); this.inst2 = new THREE.InstancedBufferAttribute(new Float32Array(MAXI * 4), 4).setUsage(THREE.DynamicDrawUsage); g2.setAttribute('iNode', this.inst2); g2.instanceCount = 0;
    const deep = this.deep = new THREE.Mesh(g2, make(true)); deep.frustumCulled = false; deep.receiveShadow = true; deep.name = 'groundDeep'; this.count2 = 0;
    // min/max pyramid for culling (leaf = 32 texels)
    this.range = []; for (let l = 0; l < LEVELS; l++) this.range.push(170 * 2 ** l);
    this.mm = []; const n0 = RES / 32; let a = new Float32Array(n0 * n0 * 2);
    for (let j = 0; j < n0; j++) for (let i = 0; i < n0; i++) { let lo = 1e9, hi = -1e9; for (let y = 0; y <= 32; y += 2) for (let x = 0; x <= 32; x += 2) { const v = hf.height[Math.min(RES - 1, j * 32 + y) * RES + Math.min(RES - 1, i * 32 + x)]; if (v < lo) lo = v; if (v > hi) hi = v; } a[(j * n0 + i) * 2] = lo - 1.5; a[(j * n0 + i) * 2 + 1] = hi + 1.5; }
    this.mm.push({ n: n0, a }); while (this.mm.at(-1).n > 1) { const p = this.mm.at(-1), n = p.n / 2, b = new Float32Array(n * n * 2); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let lo = 1e9, hi = -1e9; for (let k = 0; k < 4; k++) { const o = ((j * 2 + (k >> 1)) * p.n + i * 2 + (k & 1)) * 2; lo = Math.min(lo, p.a[o]); hi = Math.max(hi, p.a[o + 1]); } b[(j * n + i) * 2] = lo; b[(j * n + i) * 2 + 1] = hi; } this.mm.push({ n, a: b }); }
    this.top = 25; this.fr = new THREE.Frustum(); this.m4 = new THREE.Matrix4(); this.box = new THREE.Box3(); this.count = 0;
  }
  /** culling boxes again after an edit of the texels x0..x1, y0..y1 */
  remeasure(x0, y0, x1, y1) {
    const H = this.hf.height; let a0 = Math.max(0, (x0 - 1) >> 5), b0 = Math.max(0, (y0 - 1) >> 5), p = this.mm[0], a1 = Math.min(p.n - 1, x1 >> 5), b1 = Math.min(p.n - 1, y1 >> 5);
    for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) { let lo = 1e9, hi = -1e9; for (let y = 0; y <= 32; y++) { const o = Math.min(RES - 1, j * 32 + y) * RES; for (let x = 0; x <= 32; x++) { const v = H[o + Math.min(RES - 1, i * 32 + x)]; if (v < lo) lo = v; if (v > hi) hi = v; } } p.a[(j * p.n + i) * 2] = lo - 1.5; p.a[(j * p.n + i) * 2 + 1] = hi + 1.5; if (hi + 2 > this.top) this.top = hi + 2; }
    for (let l = 1; l < this.mm.length; l++) { const q = this.mm[l]; a0 >>= 1; b0 >>= 1; a1 >>= 1; b1 >>= 1; for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) { let lo = 1e9, hi = -1e9; for (let k = 0; k < 4; k++) { const o = ((j * 2 + (k >> 1)) * p.n + i * 2 + (k & 1)) * 2; lo = Math.min(lo, p.a[o]); hi = Math.max(hi, p.a[o + 1]); } q.a[(j * q.n + i) * 2] = lo; q.a[(j * q.n + i) * 2 + 1] = hi; } p = q; }
  }
  bounds(l, x, z) { const i = Math.round((x - ORIGIN_X - 1) / (LEAF << l)), j = Math.round((z - ORIGIN_Z - 1) / (LEAF << l)), p = this.mm[l]; const b = this.box; let lo = -142, hi = -138;
    if (p && i >= 0 && j >= 0 && i < p.n && j < p.n) { lo = p.a[(j * p.n + i) * 2]; hi = p.a[(j * p.n + i) * 2 + 1]; } if (l >= 7) { lo = -166; hi = this.top; }
    b.min.set(x, lo, z); b.max.set(x + (LEAF << l), hi, z + (LEAF << l)); return b; }
  visit(l, x, z) {
    const b = this.bounds(l, x, z), c = this.uCam.value; if (!this.fr.intersectsBox(b) || (b.max.y < -55 && c.y > 1.2)) return; // deep sea floor cannot be seen through the surface
    const s = LEAF << l, r = l > 0 ? this.range[l - 1] : 0;
    const dx = Math.max(b.min.x - c.x, 0, c.x - b.max.x), dy = Math.max(b.min.y - c.y, 0, c.y - b.max.y), dz = Math.max(b.min.z - c.z, 0, c.z - b.max.z);
    if (l > 0 && dx * dx + dy * dy + dz * dz < r * r) { const h = s / 2; this.visit(l - 1, x, z); this.visit(l - 1, x + h, z); this.visit(l - 1, x, z + h); this.visit(l - 1, x + h, z + h); return; }
    if (b.max.y < .3 && c.y > 1.2 && !this.plain) { if (this.count2 < MAXI) { const a = this.inst2.array, o = this.count2++ * 4; a[o] = x; a[o + 1] = z; a[o + 2] = s; a[o + 3] = this.range[l]; } return; }
    if (this.count < MAXI) { const a = this.inst.array, o = this.count++ * 4; a[o] = x; a[o + 1] = z; a[o + 2] = s; a[o + 3] = this.range[l]; }
  }
  update(camera) {
    this.uCam.value.setFromMatrixPosition(camera.matrixWorld); this.fr.setFromProjectionMatrix(this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.count = this.count2 = 0; const S = LEAF << (LEVELS - 1), x0 = ORIGIN_X + 1 + SIZE / 2 - S / 2, z0 = ORIGIN_Z + 1 + SIZE / 2 - S / 2; this.visit(LEVELS - 1, x0, z0);
    this.inst.clearUpdateRanges(); this.inst.addUpdateRange(0, this.count * 4); this.inst.needsUpdate = true; this.mesh.geometry.instanceCount = this.count; this.mesh.visible = this.count > 0;
    this.inst2.clearUpdateRanges(); this.inst2.addUpdateRange(0, this.count2 * 4); this.inst2.needsUpdate = true; this.deep.geometry.instanceCount = this.count2; this.deep.visible = this.count2 > 0;
  }
  dispose() { for (const m of [this.mesh, this.deep]) { m.geometry.dispose(); m.material.dispose(); } }
}
