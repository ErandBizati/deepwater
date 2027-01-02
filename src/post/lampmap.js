// The city's lamp map holds street lamps, signs and shop fronts in one picture (rgb = root of the light). Here it becomes light on a surface:
// the warm share is a street lamp high up and reaches the lower floors; what is left over is the colour of a sign, which stays close to the sign.
// t = rgb of the map, h = height over the ground in metres. No dependencies: also for the materials of the city.
export const LAMPMAP_GLSL = /* glsl */`
vec3 lampMix(vec3 t,float h){ vec3 l=t*t; const vec3 W=vec3(1.,.64,.336); float w=min(l.r,min(l.g/W.g,l.b/W.b)); vec3 s=max(l-W*w,0.); float u=max(h-2.8,0.),m=max(s.r,max(s.g,s.b)); s=mix(vec3(dot(s,vec3(.3333))),s,.85)*(.42*exp(-u*u*.16)+.012*exp(-h*.12))/(1.+1.6*m); return W*w*exp(-h*h/70.)+s; }
`;
