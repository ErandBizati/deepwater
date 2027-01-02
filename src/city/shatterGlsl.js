// How strong a wave must be for glass, and the question the facade shader asks for every window. See shatter.js.
export const FRONTS = 4, ZONES = 3; /* ZONES: rings of total destruction at once, zone.js */
/** pa: pressure (Pa) that defines strength 1; a pane is out for sure at `out[1]` times, cracked for sure at crack[1]; back: share that reaches the far side of a house; rows baked per picture */
export const SHATTER = { pa: 5000, out: [.8, 1.8], crack: [.42, 1], back: .69, rows: 24, near: 110, houses: 16 };
export const paneGlsl = ({ X0, X1, Z0, Z1 }) => /* glsl */`uniform sampler2D uPaneT; uniform vec4 uFront[${FRONTS}],uFrontB[${FRONTS}]; uniform int uFrontN;
float paneLoss(vec3 p,vec3 n,float h){ vec4 m=textureLod(uPaneT,(p.xz-vec2(${X0}.,${Z0}.))/vec2(${X1 - X0}.,${Z1 - Z0}.),0.); float v=m.b*2.5; if(v>0.&&dot(n.xz,m.rg*2.-1.)>.05) v*=${SHATTER.back}; for(int i=0;i<uFrontN;i++){ vec3 e=p-uFront[i].xyz; float r=max(length(e),.01); if(r>uFront[i].w) continue; float w=uFrontB[i].x/max(1.,r); if(dot(n.xz,e.xz)/r>.05) w*=${SHATTER.back}; v=max(v,w); } return h<smoothstep(${SHATTER.out[0]},${SHATTER.out[1]},v)?2.:h<smoothstep(${SHATTER.crack[0]},1.,v)?1.:0.; }
`;
