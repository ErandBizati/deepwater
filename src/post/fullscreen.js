// Fullscreen pass helpers shared by the sky and post modules.
import * as THREE from 'three';

const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
export const TRIANGLE = geo;

export const PASS_VERT = /* glsl */`precision highp float;
in vec3 position; out vec2 vUv;
void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,1.,1.); }`;

const HEAD = 'precision highp float;precision highp int;precision highp sampler2D;precision highp sampler3D;precision highp samplerCube;\n';

const cam = new THREE.Camera();

/** One fullscreen draw. `mrt` declares n outputs o0..on instead of `o`. */
export class Pass {
  constructor(name, frag, uniforms, opts = {}) {
    const { mrt = 0, ...matOpts } = opts;
    let out = 'layout(location=0) out highp vec4 o;\n';
    if (mrt) { out = ''; for (let i = 0; i < mrt; i++) out += `layout(location=${i}) out highp vec4 o${i};\n`; }
    this.uniforms = uniforms;
    this.material = new THREE.RawShaderMaterial({
      name, glslVersion: THREE.GLSL3, vertexShader: PASS_VERT, fragmentShader: HEAD + 'in vec2 vUv;\n' + out + frag,
      uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...matOpts,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(this.mesh);
  }
  render(renderer, target, layer = 0) {
    renderer.setRenderTarget(target, layer);
    renderer.render(this.scene, cam);
  }
  /** Link without blocking. The bound target matters to the three.js program key, so bind the kind that will be used. */
  compile(renderer, target = null) {
    renderer.setRenderTarget(target);
    return renderer.compileAsync(this.scene, cam);
  }
  dispose() { this.material.dispose(); }
}

export function makeRT(w, h, o = {}) {
  const rt = new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    depthBuffer: false, stencilBuffer: false, generateMipmaps: false, ...o,
  });
  return rt;
}

/** GPU section timer (EXT_disjoint_timer_query_webgl2). `ms` holds a smoothed time per label, `min` the lowest seen. */
export class GpuTimer {
  constructor(renderer) {
    this.gl = renderer.getContext();
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.enabled = false; this.pending = []; this.free = []; this.ms = {}; this.min = {}; this.cur = null;
  }
  begin(label) {
    if (!this.enabled || !this.ext) return; if (this.cur) { this.deep++; return; } this.deep = 0; // an inner section counts towards the outer one
    const q = this.free.pop() || this.gl.createQuery();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q); this.cur = { q, label };
  }
  end() {
    if (!this.cur) return; if (this.deep > 0) { this.deep--; return; }
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.pending.push(this.cur); this.cur = null;
  }
  poll() {
    if (!this.pending.length) return;
    const gl = this.gl, bad = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    while (this.pending.length && gl.getQueryParameter(this.pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
      const { q, label } = this.pending.shift(), v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      this.free.push(q);
      if (bad) continue;
      this.ms[label] = label in this.ms ? this.ms[label] * 0.95 + v * 0.05 : v;
      this.min[label] = Math.min(this.min[label] ?? 1e9, v);
    }
  }
}
