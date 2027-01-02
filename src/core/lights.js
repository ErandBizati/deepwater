// Point lights are a fixed set (muzzle flashes, fires, lightning, spells), dark most of the time. three.js writes the whole surface model out once per light, dark or not.
// Here it is a real loop that passes over dark lights: the same picture, a fraction of the pixel cost, and shaders that build several times faster. Import before any material is made.
import * as THREE from 'three';
const C = THREE.ShaderChunk, a = C.lights_fragment_begin.indexOf('#if ( NUM_POINT_LIGHTS > 0 )'), b = C.lights_fragment_begin.indexOf('#if ( NUM_SPOT_LIGHTS > 0 )');
if (a > 0 && b > a && !C.lights_fragment_begin.includes('dwLamp')) C.lights_fragment_begin = C.lights_fragment_begin.slice(0, a) + `#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	for ( int dwLamp = 0; dwLamp < NUM_POINT_LIGHTS; dwLamp ++ ) {
		vec3 dwLampC = pointLights[ dwLamp ].color;
		if ( dwLampC.r + dwLampC.g + dwLampC.b > 0. ) {
			PointLight pointLight = pointLights[ dwLamp ];
			getPointLightInfo( pointLight, geometryPosition, directLight );
			directLight.color /= 1. + max( directLight.color.r, max( directLight.color.g, directLight.color.b ) ) / 140.; // at most seven suns: a fire at arm's length must not burn the picture out
			RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	}
#endif
` + C.lights_fragment_begin.slice(b);

// What a surface is made of goes into the alpha of the opaque picture (a 32 bit float), for the light and mirror passes of post/light.js: alpha >= 2, almost 30 bits.
// high part: roughness 8 levels (square), 1 bit "lit by the street lamps already" (DW_LAMPLIT), mirror strength 16 (square root), share of the sky that the material let through 4, brightness of the surface colour 14 (square root).
// low 16 bits: the way the surface faces (world, octahedron 8 + 8), with its relief and the smooth curve of paint that the depth picture does not know.
// Alpha below .5 still means "a person" (-tag keeps what the skin and cloth are made of) and 1 "nothing known" (sky, own shaders).
export const TAG_GLSL = /* glsl */`
struct Surf{ bool ok,lamp; float rough,spec,occ,alb; };
Surf surf(float a){ float b=abs(a); if(!(b>=2.)) return Surf(false,false,1.,0.,a<.5?.5:0.,a<.5?.3:0.); uint p=(floatBitsToUint(b)-0x40000000u)>>16; float f=float((p>>4)&15u)/15.,r=(float(p&7u)+.5)/8.; return Surf(true,(p&8u)!=0u,r*r,f*f,float((p>>8)&3u)/3.,pow(float(p>>10)/13.,2.)); }
vec3 surfNj(float a,vec2 j){ uint p=floatBitsToUint(abs(a)); vec2 e=(vec2(float(p&255u),float((p>>8)&255u))+j)/255.*2.-1.; vec3 n=vec3(e.x,1.-abs(e.x)-abs(e.y),e.y); if(n.y<0.) n.xz=(1.-abs(n.zx))*vec2(n.x>=0.?1.:-1.,n.z>=0.?1.:-1.); return normalize(n); }
vec3 surfN(float a){ return surfNj(a,vec2(0.)); }
`;
if (!C.opaque_fragment.includes('dwTag')) C.opaque_fragment = C.opaque_fragment.replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', `float dwTag = diffuseColor.a;
#if defined( OPAQUE ) && defined( STANDARD ) && defined( RE_IndirectSpecular )
	{ const vec3 dwY = vec3( .2126, .7152, .0722 ); float dwR = material.roughness, dwF = dot( material.specularColorBlended * material.dfg.x + material.specularF90 * material.dfg.y, dwY ), dwS = dot( reflectedLight.indirectSpecular, dwY );
	#ifdef USE_CLEARCOAT
		if ( material.clearcoat > .3 ) { dwR = material.clearcoatRoughness; dwF += material.clearcoat * dot( F_Schlick( material.clearcoatF0, material.clearcoatF90, saturate( dot( geometryClearcoatNormal, geometryViewDir ) ) ), dwY ); dwS += material.clearcoat * dot( clearcoatSpecularIndirect, dwY ); }
	#endif
	float dwO = dwS / max( dot( radiance, dwY ) * dwF, 1e-6 ), dwA = dot( material.diffuseContribution, dwY );
	float dwT = 0.; // the few steps of the tag are rounded by chance, anew in every frame: smooth paint shows no contour lines
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
		dwT = fract( directionalLightShadows[ 0 ].shadowRadius );
	#endif
	float dwN = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) + dwT ), dwN2 = fract( dwN * 57.31 + .37 ), dwN3 = fract( dwN * 131.7 + .11 );
	uint dwP = uint( sqrt( clamp( dwR, 0., .99 ) ) * 8. ) + 16u * uint( sqrt( clamp( dwF, 0., 1. ) ) * 15. + min( dwN2, .999 ) ) + 256u * uint( clamp( dwO, 0., 1. ) * 3. + min( dwN, .999 ) ) + 1024u * uint( sqrt( clamp( dwA, 0., 1. ) ) * 13. + min( dwN3, .999 ) );
	#ifdef DW_LAMPLIT
		dwP += 8u;
	#endif
	vec3 dwNw = inverseTransformDirection( normal, viewMatrix );
	#ifdef USE_CLEARCOAT
		if ( material.clearcoat > .3 ) dwNw = inverseTransformDirection( geometryClearcoatNormal, viewMatrix );
	#endif
	dwNw /= max( abs( dwNw.x ) + abs( dwNw.y ) + abs( dwNw.z ), 1e-6 ); vec2 dwE = dwNw.y >= 0. ? dwNw.xz : ( 1. - abs( dwNw.zx ) ) * vec2( dwNw.x >= 0. ? 1. : - 1., dwNw.z >= 0. ? 1. : - 1. ); uvec2 dwQ = uvec2( clamp( dwE * .5 + .5, 0., 1. ) * 255. + min( vec2( dwN3, dwN2 ), .999 ) );
	dwTag = uintBitsToFloat( 0x40000000u + ( min( dwP, 14335u ) << 16 ) + ( dwQ.y << 8 ) + dwQ.x ); }
#endif
gl_FragColor = vec4( outgoingLight, dwTag );`);

// Soft sun shadows. sun.shadow.radius >= 8 switches them on, its fraction turns the pattern from frame to frame (the temporal filter blends the turns).
// The sun is a disc, so the edge of a shadow is as wide as what throws it is far away. The map can only be asked "is something nearer than this?", so the distance is felt for at four heights, then the edge is sampled that wide.
const SOFT = `if ( frustumTest && shadowRadius >= 8. ) {
	const float K = .033; // edge width in the map per unit of depth: three times the tangent of the sun's half angle, twice the real one for humid air
	float phi = fract( interleavedGradientNoise( gl_FragCoord.xy ) + fract( shadowRadius ) ) * PI2, wide = 0.; vec2 t = 1. / shadowMapSize;
	for ( int i = 0; i < 4; i ++ ) { float r = i == 0 ? 2.5 : i == 1 ? 6. : i == 2 ? 14. : 32.; float an = phi + float( i ) * 2.4; vec2 d = vec2( cos( an ), sin( an ) ) * r * t * .7; float z = shadowCoord.z - r * t.x / K * .8;
		float o = 2. - textureLod( shadowMap, vec3( shadowCoord.xy + d, z ), 0. ) - textureLod( shadowMap, vec3( shadowCoord.xy - d, z ), 0. ); wide = max( wide, min( o, 1. ) * r ); }
	float R = max( 1.7, wide ), s = 0., z = shadowCoord.z - wide * t.x / K * .06; int n = wide > 5. ? 9 : 5;
	for ( int i = 0; i < 9; i ++ ) { if ( i >= n ) break; s += textureLod( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, n, phi ) * R * t, z ), 0. ); }
	shadow = s / float( n );
} else if ( frustumTest ) {`;
if (!C.shadowmap_pars_fragment.includes('float wide')) { const S0 = C.shadowmap_pars_fragment, i = S0.indexOf('if ( frustumTest ) {'); C.shadowmap_pars_fragment = S0.slice(0, i) + SOFT + S0.slice(i + 'if ( frustumTest ) {'.length); }
