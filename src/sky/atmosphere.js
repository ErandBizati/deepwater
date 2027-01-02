// Rayleigh / Mie / ozone atmosphere after Hillaire 2020. The transmittance and multiple-scattering tables are
// computed once on the CPU, so the GPU sky and the CPU light values (sun colour, ambient, haze) share one model.
import * as THREE from 'three';

const R0 = 6360, R1 = 6460;                          // km
const RAY = [5.802e-3, 13.558e-3, 33.1e-3], HR = 8;  // scattering per km
const MIE_S = 3.996e-3, MIE_E = 8.396e-3, HM = 1.2;
const OZO = [0.650e-3, 1.881e-3, 0.085e-3];
const ALBEDO = 0.12;                                 // sea and sand, average
export const MIE_G = 0.8;
export const OBSERVER_KM = 0.15;
const TW = 256, TH = 64, MS = 32;
const Hg = Math.sqrt(R1 * R1 - R0 * R0);

const dens = (h, o) => { h = Math.max(h, 0); o[0] = Math.exp(-h / HR); o[1] = Math.exp(-h / HM); o[2] = Math.max(0, 1 - Math.abs(h - 25) / 15); return o; };
const exitTop = (r, mu) => -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + R1 * R1));
const hitGround = (r, mu) => mu < 0 && r * r * (mu * mu - 1) + R0 * R0 >= 0;

export class Atmosphere {
  constructor() {
    this.trans = new Float32Array(TW * TH * 3);
    this.ms = new Float32Array(MS * MS * 3);
    this._buildTransmittance(); this._buildMultiScatter();
    this.transTex = this._tex(this.trans, TW, TH); this.msTex = this._tex(this.ms, MS, MS);
  }
  _tex(src, w, h) {
    const n = w * h, d = new Uint16Array(n * 4), f = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) d[i * 4 + c] = f(src[i * 3 + c]); d[i * 4 + 3] = f(1); }
    const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
  }
  _buildTransmittance() {
    const o = [0, 0, 0], N = 40;
    for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
      const rho = Hg * j / (TH - 1), r = Math.sqrt(rho * rho + R0 * R0), dmin = R1 - r, dmax = rho + Hg;
      const d = dmin + (dmax - dmin) * i / (TW - 1);
      const mu = d < 1e-6 ? 1 : Math.min(1, Math.max(-1, (Hg * Hg - rho * rho - d * d) / (2 * r * d)));
      let a = 0, b = 0, c = 0; const ds = d / N;
      for (let s = 0; s < N; s++) { const t = (s + 0.5) * ds, rr = Math.sqrt(r * r + t * t + 2 * r * mu * t); dens(rr - R0, o); a += o[0]; b += o[1]; c += o[2]; }
      for (let k = 0; k < 3; k++) this.trans[(j * TW + i) * 3 + k] = Math.exp(-ds * (RAY[k] * a + MIE_E * b + OZO[k] * c));
    }
  }
  static _bil(a, w, h, u, v, out) {
    u = Math.min(1, Math.max(0, u)) * (w - 1); v = Math.min(1, Math.max(0, v)) * (h - 1);
    const i = Math.min(w - 2, u | 0), j = Math.min(h - 2, v | 0), fu = u - i, fv = v - j, p = (j * w + i) * 3, q = p + w * 3;
    for (let k = 0; k < 3; k++) out[k] = (a[p + k] * (1 - fu) + a[p + 3 + k] * fu) * (1 - fv) + (a[q + k] * (1 - fu) + a[q + 3 + k] * fu) * fv;
    return out;
  }
  /** Transmittance to space from altitude h (km) toward zenith cosine mu, with a soft planet shadow edge. */
  transmittance(h, mu, out) {
    const r = R0 + Math.max(h, 1e-4), rho = Math.sqrt(r * r - R0 * R0), d = exitTop(r, mu), dmin = R1 - r, dmax = rho + Hg;
    Atmosphere._bil(this.trans, TW, TH, (d - dmin) / (dmax - dmin), rho / Hg, out);
    const muH = -rho / r, x = Math.min(1, Math.max(0, (mu - muH + 0.0047) / 0.0094)), s = x * x * (3 - 2 * x);
    out[0] *= s; out[1] *= s; out[2] *= s; return out;
  }
  _buildMultiScatter() {
    const o = [0, 0, 0], T = [0, 0, 0], Z = 4, A = 6, N = 11;
    for (let j = 0; j < MS; j++) for (let i = 0; i < MS; i++) {
      const mus = -1 + 2 * i / (MS - 1), sx = Math.sqrt(1 - mus * mus), h = 0.01 + 99.9 * (j / (MS - 1)) ** 2, r = R0 + h;
      const L = [0, 0, 0], F = [0, 0, 0];
      for (let z = 0; z < Z; z++) for (let a = 0; a < A; a++) {
        const mu = -1 + 2 * (z + 0.5) / Z, sn = Math.sqrt(1 - mu * mu), ph = (a + 0.5) / A * Math.PI, cx = sn * Math.cos(ph);
        const ground = hitGround(r, mu), len = ground ? -r * mu - Math.sqrt(r * r * (mu * mu - 1) + R0 * R0) : exitTop(r, mu), ds = len / N, thr = [1, 1, 1];
        for (let s = 0; s < N; s++) {
          const t = (s + 0.5) * ds, rr = Math.sqrt(r * r + t * t + 2 * r * mu * t), ms = (r * mus + t * (cx * sx + mu * mus)) / rr;
          dens(rr - R0, o); this.transmittance(rr - R0, ms, T);
          for (let k = 0; k < 3; k++) {
            const sc = RAY[k] * o[0] + MIE_S * o[1], ex = RAY[k] * o[0] + MIE_E * o[1] + OZO[k] * o[2], st = Math.exp(-ex * ds), f = ex > 1e-9 ? (1 - st) / ex : ds;
            L[k] += thr[k] * sc * T[k] * f / (4 * Math.PI); F[k] += thr[k] * sc * f; thr[k] *= st;
          }
        }
        if (ground) {
          const ms = (r * mus + len * (cx * sx + mu * mus)) / R0;
          if (ms > 0) { this.transmittance(0, ms, T); for (let k = 0; k < 3; k++) L[k] += thr[k] * T[k] * ms * ALBEDO / Math.PI; }
        }
      }
      for (let k = 0; k < 3; k++) { const f = F[k] / (Z * A); this.ms[(j * MS + i) * 3 + k] = L[k] / (Z * A) / (1 - Math.min(f, 0.95)); }
    }
  }
  /** Sky radiance for unit light irradiance. dirs: view y, cos(angle to light), light y. */
  radiance(vy, cosA, ly, out, mieGain = 1) {
    const o = [0, 0, 0], T = [0, 0, 0], M = [0, 0, 0], N = 18, r = R0 + OBSERVER_KM, len = exitTop(r, Math.max(vy, 0)), thr = [1, 1, 1];
    const pr = 3 / (16 * Math.PI) * (1 + cosA * cosA), g = MIE_G, pm = mieGain * phaseM(cosA, g);
    out[0] = out[1] = out[2] = 0; vy = Math.max(vy, 0);
    let t0 = 0;
    for (let s = 0; s < N; s++) {
      const t1 = len * ((s + 1) / N) ** 2, t = (t0 + t1) / 2, ds = t1 - t0; t0 = t1;
      const rr = Math.sqrt(r * r + t * t + 2 * r * vy * t), ms = (r * ly + t * cosA) / rr;
      dens(rr - R0, o); this.transmittance(rr - R0, ms, T);
      Atmosphere._bil(this.ms, MS, MS, ms * 0.5 + 0.5, Math.sqrt(Math.max(0, rr - R0) / 100), M);
      for (let k = 0; k < 3; k++) {
        const sr = RAY[k] * o[0], sm = MIE_S * o[1], ex = sr + MIE_E * o[1] + OZO[k] * o[2], st = Math.exp(-ex * ds), f = (1 - st) / Math.max(ex, 1e-9);
        out[k] += thr[k] * f * ((sr * pr + sm * pm) * T[k] + (sr + sm) * M[k]); thr[k] *= st;
      }
    }
    return out;
  }
}
const phaseM = (c, g) => 3 / (8 * Math.PI) * (1 - g * g) * (1 + c * c) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * c, 1.5));

export const SKYVIEW_W = 256, SKYVIEW_H = 112;

/** Sky-view table: o0 = Rayleigh + multiple scattering of both lights (moon Mie included), o1 = sun Mie without phase. */
export const SKYVIEW_FRAG = /* glsl */`
uniform sampler2D uTrans,uMs; uniform vec3 uSunTrue,uMoonDir,uSunE,uMoonE; uniform float uGain;
const float R0=6360.,R1=6460.,PI=3.14159265;
const vec3 RAY=vec3(5.802e-3,13.558e-3,33.1e-3),OZO=vec3(.650e-3,1.881e-3,.085e-3);
vec3 trans(float r,float mu){
  float Hg=sqrt(R1*R1-R0*R0),rho=sqrt(max(r*r-R0*R0,0.)),d=-r*mu+sqrt(max(0.,r*r*(mu*mu-1.)+R1*R1)),dmin=R1-r,dmax=rho+Hg;
  vec2 uv=vec2((d-dmin)/(dmax-dmin),rho/Hg); uv=(uv*vec2(${TW - 1}.,${TH - 1}.)+.5)/vec2(${TW}.,${TH}.);
  return textureLod(uTrans,uv,0.).rgb*smoothstep(-.0047,.0047,mu+rho/r);
}
vec3 multi(float h,float mu){vec2 uv=vec2(mu*.5+.5,sqrt(max(h,0.)/100.));return textureLod(uMs,(uv*${MS - 1}.+.5)/${MS}.,0.).rgb;}
float phaseM(float c,float g){return 3./(8.*PI)*(1.-g*g)*(1.+c*c)/((2.+g*g)*pow(1.+g*g-2.*g*c,1.5));}
void main(){
  float az=vUv.x*2.*PI,ey=clamp((vUv.y*${SKYVIEW_H}.-.5)/${SKYVIEW_H - 1}.,0.,1.),e=ey*ey*PI*.5; vec3 d=vec3(cos(az)*cos(e),sin(e),sin(az)*cos(e));
  float r=R0+${OBSERVER_KM.toFixed(3)},len=-r*d.y+sqrt(max(0.,r*r*(d.y*d.y-1.)+R1*R1));
  float cs=dot(d,uSunTrue),cm=dot(d,uMoonDir),ps=3./(16.*PI)*(1.+cs*cs),pm=3./(16.*PI)*(1.+cm*cm),mm=phaseM(cm,.76);
  vec3 L=vec3(0),M=vec3(0),thr=vec3(1); float t0=0.; const float N=36.;
  for(float s=0.;s<N;s+=1.){
    float t1=len*pow((s+1.)/N,2.),t=(t0+t1)*.5,ds=t1-t0; t0=t1;
    float rr=sqrt(r*r+t*t+2.*r*d.y*t),h=rr-R0,a=(r*uSunTrue.y+t*cs)/rr,b=(r*uMoonDir.y+t*cm)/rr;
    vec3 sr=RAY*exp(-h/8.); float me=exp(-h/1.2),sm=3.996e-3*me; vec3 ex=sr+8.396e-3*me+OZO*max(0.,1.-abs(h-25.)/15.);
    vec3 st=exp(-ex*ds),f=thr*(1.-st)/max(ex,vec3(1e-9));
    vec3 Ts=trans(rr,a)*uSunE,Tm=trans(rr,b)*uMoonE;
    L+=f*(sr*(ps*Ts+pm*Tm)+sm*mm*Tm+(sr+sm)*(multi(h,a)*uSunE+multi(h,b)*uMoonE));
    M+=f*sm*Ts; thr*=st;
  }
  o0=vec4(L*uGain,1); o1=vec4(M*uGain,1);
}`;

/** vec3 skyView(dir, sunTrue): clear-sky radiance above the horizon, without sun disc. */
export const SKYVIEW_GLSL = /* glsl */`
uniform sampler2D uSkyA,uSkyB; uniform vec3 uSunTrue;
vec3 skyView(vec3 d){
  vec2 uv=vec2(atan(d.z,d.x)/6.2831853,sqrt(asin(clamp(d.y,0.,1.))/1.5707963));
  uv.y=(uv.y*${SKYVIEW_H - 1}.+.5)/${SKYVIEW_H}.;
  float c=dot(d,uSunTrue); const float g=${MIE_G};
  float p=.1193662*(1.-g*g)*(1.+c*c)/((2.+g*g)*pow(1.+g*g-2.*g*c,1.5));
  return textureLod(uSkyA,uv,0.).rgb+textureLod(uSkyB,uv,0.).rgb*p;
}`;
