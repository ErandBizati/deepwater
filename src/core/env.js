// Shared state. One instance; every module reads it, the owner named in DESIGN.md writes it.
import * as THREE from 'three';
export const SEA_LEVEL = 0;
export const env = {
  // simulation / weather (written by UI or presets)
  timeOfDay: 16.7,      // hours 0..24
  wind: 7,              // m/s at 10 m
  windDir: 0.6,         // radians, direction wind blows TOWARD, in xz (x=cos, z=sin)
  cloudCover: 0.45,     // 0..1
  storm: 0,             // 0..1, drives rain, dark clouds, lightning
  quality: 'high',      // 'medium' | 'high' | 'ultra'
  time: 0,              // simulated seconds (stops when paused)
  // shared GLSL uniforms: spread the same objects into every custom material: {...env.u, ...own}
  u: {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.4).normalize() }, // surface -> light (sun, or moon at night)
    uSunColor: { value: new THREE.Color(20, 18.5, 16) },   // HDR direct light at sea level (sky module writes)
    uSkyAmbient: { value: new THREE.Color(2.2, 3.0, 4.2) },// average sky radiance (sky module writes)
    uHorizonColor: { value: new THREE.Color(5, 6.5, 8) },  // haze in-scatter away from sun
    uSunHaze: { value: new THREE.Color(6, 5, 3.5) },       // extra in-scatter toward sun
    uHazeDensity: { value: 0.00006 },                      // per metre at sea level
    uEnvCube: { value: null },                             // CubeTexture of the sky incl. clouds, mipmapped
    uResolution: { value: new THREE.Vector2(1, 1) },       // internal render size, px
    uNear: { value: 0.5 }, uFar: { value: 40000 },
    uCamPos: { value: new THREE.Vector3() },
    uNight: { value: 0 },                                  // 0 day .. 1 night
  },
};
