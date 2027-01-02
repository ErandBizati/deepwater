// Shared GLSL. Include as strings. Needs the uniforms from env.u that each chunk declares.
export const NOISE_GLSL = /* glsl */`
#ifndef DW_NOISE
#define DW_NOISE
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float hash13(vec3 p3){p3=fract(p3*.1031);p3+=dot(p3,p3.zyx+31.32);return fract((p3.x+p3.y)*p3.z);}
vec2 hash22(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xx+p3.yz)*p3.zy);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y);}
float vnoise3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash13(i),hash13(i+vec3(1,0,0)),f.x),mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),f.x),mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vnoise(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}
float fbm3(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vnoise3(p);p=p*2.03+5.1;a*=.5;}return s;}
#endif
`;
// vec3 applyAerial(color, camPos, worldPos): the ONLY distance haze in the game.
export const AERIAL_GLSL = /* glsl */`
#ifndef DW_AERIAL
#define DW_AERIAL
uniform vec3 uSunDir; uniform vec3 uHorizonColor; uniform vec3 uSunHaze; uniform float uHazeDensity;
vec3 applyAerial(vec3 col, vec3 cam, vec3 wp){
  vec3 d=wp-cam; float L=length(d); vec3 v=d/max(L,1e-4);
  const float H=900.0;                       // haze scale height
  float a=max(cam.y,0.)/H, b=max(wp.y,0.)/H, k=b-a;
  float avg=abs(k)<1e-3?exp(-a):(exp(-a)-exp(-b))/k;
  float od=uHazeDensity*L*avg;
  vec3 T=exp(-od*vec3(0.85,1.0,1.25));
  float mu=max(dot(v,uSunDir),0.); float ph=pow(mu,8.)*0.6+pow(mu,64.)*0.8;
  return col*T+(uHorizonColor+uSunHaze*ph)*(1.-T);
}
#endif
`;
export const DEPTH_GLSL = /* glsl */`
#ifndef DW_DEPTH
#define DW_DEPTH
uniform float uNear; uniform float uFar;
float viewZ(float d){return uNear*uFar/(uFar-d*(uFar-uNear));} // window depth 0..1 -> positive metres along view axis
#endif
`;
