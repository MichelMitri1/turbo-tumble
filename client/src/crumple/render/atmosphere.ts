/**
 * Two changes to three.js's own shaders, for every lit material of this page at once:
 *
 * - The sun has two shadow maps. A sharp one follows the camera; a second one covers the whole map
 *   and is drawn only when the map or the sky changes. So a forest, a town or a mesa casts its
 *   shadow at any distance, for the price of a few texture reads.
 * - Haze thickens with distance and thins with height, and glows towards the sun.
 *
 * `Fog.near` carries the height where the haze lies, `Fog.far` the distance where it is thick.
 */
import * as THREE from 'three';

let done = false;
export function patchShaders(): void {
  if (done) return;
  done = true;
  const C = THREE.ShaderChunk as Record<string, string>;
  C.shadowmap_pars_fragment += /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && defined( SHADOWMAP_TYPE_PCF )
  float farShade( vec3 p ) {
    if ( p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0 ) return 1.0;
    vec2 t = 0.9 / directionalLightShadows[ 1 ].shadowMapSize;
    return 0.25 * (
      texture( directionalShadowMap[ 1 ], vec3( p.xy + t * vec2( -0.9, -0.4 ), p.z ) ) +
      texture( directionalShadowMap[ 1 ], vec3( p.xy + t * vec2( 0.4, -0.9 ), p.z ) ) +
      texture( directionalShadowMap[ 1 ], vec3( p.xy + t * vec2( 0.9, 0.4 ), p.z ) ) +
      texture( directionalShadowMap[ 1 ], vec3( p.xy + t * vec2( -0.4, 0.9 ), p.z ) ) );
  }
  float sunShade() {
    vec4 a = vDirectionalShadowCoord[ 0 ];
    vec3 b = vDirectionalShadowCoord[ 1 ].xyz;
    b.z += directionalLightShadows[ 1 ].shadowBias;
    vec2 e = abs( a.xy * 2.0 - 1.0 );
    float t = smoothstep( 0.78, 0.97, max( e.x, e.y ) );
    float n = 1.0, f = 1.0;
    if ( t < 1.0 ) n = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, 1.0, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, a );
    if ( t > 0.0 ) f = farShade( b );
    // Close by, the big map only adds what stands beyond the reach of the sharp one.
    float big = t < 1.0 ? farShade( b - vec3( 0.0, 0.0, directionalLightShadows[ 1 ].shadowRadius ) ) : 1.0;
    return min( mix( n, f, t ), big );
  }
#endif
`;
  const loop = C.lights_fragment_begin!;
  const from = loop.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  if (from < 0) throw new Error('three.js changed its light shader');
  C.lights_fragment_begin = `${loop.slice(0, from)}
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && defined( SHADOWMAP_TYPE_PCF ) && defined( RE_Direct )
  getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  if ( receiveShadow ) directLight.color *= sunShade();
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#elif ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )${loop.slice(from + '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'.length)}`;
  C.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  {
    vec3 haze = fogColor;
    float hd = 1.0;
    #if defined( STANDARD ) && NUM_DIR_LIGHTS > 0
      vec3 fv = - vViewPosition;
      float mid = cameraPosition.y + 0.5 * dot( fv, viewMatrix[ 1 ].xyz ) - fogNear;
      hd = exp( - max( mid, 0.0 ) / 190.0 );
      float glow = max( dot( normalize( fv ), directionalLights[ 0 ].direction ), 0.0 );
      haze += directionalLights[ 0 ].color * ( 0.045 * pow( glow, 5.0 ) + 0.10 * pow( glow, 40.0 ) );
    #endif
    float fd = vFogDepth / fogFar;
    gl_FragColor.rgb = mix( gl_FragColor.rgb, haze, 1.0 - exp( - 2.1 * hd * fd * sqrt( fd ) ) );
  }
#endif
`;
}

const IN = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]];
const OUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]];
const mul = (m: number[][], v: number[]) => m.map((r) => r[0]! * v[0]! + r[1]! * v[1]! + r[2]! * v[2]!);
/** ACES as three.js applies it. */
function aces(c: number[], exposure: number): number[] {
  return mul(OUT, mul(IN, c.map((v) => (v * exposure) / 0.6)).map((v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081)));
}
/** The light that ends up as this colour on screen: the haze then meets the sky picture without a seam. */
export function beforeTone(hex: string, exposure: number): THREE.Color {
  const want = new THREE.Color(hex).toArray();
  const c = want.slice();
  for (let i = 0; i < 60; i++) {
    const got = aces(c, exposure);
    for (let k = 0; k < 3; k++) c[k] = Math.max(1e-4, c[k]! * (want[k]! / Math.max(1e-4, got[k]!)) ** 0.7);
  }
  return new THREE.Color(c[0], c[1], c[2]);
}
