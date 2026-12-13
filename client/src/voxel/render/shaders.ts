/**
 * GLSL for Blockhollow's renderer. Everything is lit by the same model:
 *   voxel light (sky + block channels, MC-style curve) + a real shadow-mapped sun/moon,
 *   distance fog that fades into the analytic sky in that exact view direction,
 *   HDR output (alpha = "sky visible" mask for god rays), tone-mapped in post.
 */
import * as T from 'three';

/** Uniforms shared by reference across every material. */
export const U = {
  uTime: { value: 0 }, uFrame: { value: 0 },
  uSunDir: { value: new T.Vector3(0, 1, 0) }, uLightDir: { value: new T.Vector3(0, 1, 0) },
  uSunCol: { value: new T.Color(1, 1, 1) }, uAmbient: { value: new T.Color(0.5, 0.6, 0.8) },
  uZenith: { value: new T.Color() }, uHorizon: { value: new T.Color() }, uSunsetCol: { value: new T.Color(1, 0.45, 0.15) }, uSunset: { value: 0 },
  uFog: { value: new T.Vector4(80, 120, 0.0012, 0) },
  uUnderCol: { value: new T.Color(0.05, 0.2, 0.5) }, uUnder: { value: 0 }, uWaterSurface: { value: 0 },
  uCamPos: { value: new T.Vector3() }, uHeld: { value: 0 }, uFlicker: { value: 1 }, uRain: { value: 0 }, uStars: { value: 0 },
  uShadowMap: { value: null as T.Texture | null }, uShadowMat: { value: new T.Matrix4() }, uShadowOn: { value: 0 }, uShadowTexel: { value: 1 / 2048 },
  uTex: { value: null as T.Texture | null }, uGamma: { value: 1 },
};

const SKY = /* glsl */ `
uniform vec3 uSunDir, uZenith, uHorizon, uSunsetCol, uSunCol;
uniform float uSunset, uRain;
vec3 skyColor(vec3 d) {
  float up = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(uHorizon, uZenith, 1.0 - pow(1.0 - up, 3.5));
  vec2 sxz = normalize(uSunDir.xz + vec2(1e-4)), dxz = normalize(d.xz + vec2(1e-4));
  float az = max(dot(dxz, sxz), 0.0);
  float glow = pow(az, 2.5) * pow(1.0 - abs(d.y), 5.0) * uSunset;
  c = mix(c, uSunsetCol, glow * 0.9);
  float halo = pow(max(dot(d, uSunDir), 0.0), 24.0);
  c += uSunCol * halo * 0.05 * (1.0 - uRain);
  return c;
}`;

const LIGHT = /* glsl */ `
uniform vec3 uLightDir, uAmbient, uUnderCol, uCamPos;
uniform vec4 uFog;
uniform float uWaterSurface, uUnder, uHeld, uFlicker, uTime, uShadowOn, uShadowTexel;
uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowMat;
float curve(float x) { return x / (4.0 - 3.0 * x); }
float shadowAt(vec3 wp, vec3 n, float skyOcc) {
  if (uShadowOn < 0.5) return skyOcc;
  vec4 sc = uShadowMat * vec4(wp + n * 0.07 + uLightDir * 0.03, 1.0);
  vec3 p = sc.xyz * 0.5 + 0.5;
  float edge = max(abs(sc.x), abs(sc.y));
  if (edge >= 1.0 || p.z <= 0.0 || p.z >= 1.0) return skyOcc;
  // Symmetric tent PCF. Bilinear comparison samples overlap, so a moving
  // edge fades across texels instead of individual taps switching abruptly.
  float s = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    float weight = float((x == 0 ? 2 : 1) * (y == 0 ? 2 : 1));
    s += texture(uShadowMap, vec3(p.xy + vec2(float(x), float(y)) * uShadowTexel, p.z)) * weight;
  }
  return mix(s / 16.0, skyOcc, smoothstep(0.82, 1.0, edge));
}
/** albedo (linear) → lit colour. light = (sky, block) in 0..1; shade = classic per-face factor. */
vec3 lit(vec3 albedo, vec2 light, float ao, float shade, vec3 n, float ndl, vec3 wp) {
  float dist = distance(wp, uCamPos);
  float blk = max(light.y, clamp((uHeld - dist * 1.15) / 15.0, 0.0, 1.0));
  float sky = light.x;
  float skyOcc = smoothstep(0.55, 0.98, sky);
  float sh = ndl > 0.0 ? shadowAt(wp, n, skyOcc) * min(1.0, sky * 3.0) : 0.0;
  float aoF = 0.38 + 0.62 * ao, sf = mix(1.0, shade, 0.72);
  vec3 amb = uAmbient * curve(sky) * aoF * sf;
  vec3 sun = uSunCol * ndl * sh * (0.55 + 0.45 * ao);
  vec3 torch = vec3(1.0, 0.63, 0.34) * 1.55 * curve(blk) * uFlicker * aoF * sf;
  torch *= 1.0 - 0.55 * clamp(dot(sun + amb, vec3(0.33)), 0.0, 1.0);
  return albedo * (amb + sun + torch + vec3(0.016, 0.018, 0.026) * aoF * sf);
}
vec3 applyFog(vec3 col, vec3 wp) {
  vec3 v = wp - uCamPos; float d = length(v);
  if (uUnder > 0.5) {
    // Only the part of the view ray below the surface absorbs light.
    float wet = v.y > 0.0 ? d * clamp((uWaterSurface - uCamPos.y) / v.y, 0.0, 1.0) : d;
    return mix(col, uUnderCol, 1.0 - exp(-(uUnder > 1.5 ? d * 1.6 : wet * 0.055)));
  }
  float f = smoothstep(uFog.x, uFog.y, length(v.xz) + max(0.0, -v.y) * 0.0) ;
  f = max(f, 1.0 - exp(-d * uFog.z));
  return mix(col, skyColor(v / max(d, 1e-4)), f);
}`;

const NORMALS = /* glsl */ `
const vec3 NRM[7] = vec3[7](vec3(1,0,0), vec3(-1,0,0), vec3(0,1,0), vec3(0,-1,0), vec3(0,0,1), vec3(0,0,-1), vec3(0,1,0));
const float SHADE[7] = float[7](0.6, 0.6, 1.0, 0.5, 0.8, 0.8, 1.0);`;

const SWAY = /* glsl */ `
vec3 sway(vec3 wp, int flags, float kindWater, float fy) {
  float gust = 1.0 + uRain * 1.6;
  if ((flags & 8) != 0) {
    float t = uTime * 1.6 * gust;
    wp.x += (sin(t + wp.x * 1.1 + wp.z * 0.6) * 0.07 + sin(t * 2.3 + wp.z * 2.1) * 0.025) * gust;
    wp.z += (cos(t * 0.9 + wp.x * 0.7 + wp.z * 1.3) * 0.06) * gust;
  }
  if ((flags & 16) != 0) {
    float t = uTime * gust;
    wp += vec3(sin(t * 1.3 + wp.y * 2.1 + wp.z * 1.7), sin(t * 0.9 + wp.x * 2.3) * 0.5, cos(t * 1.1 + wp.x * 1.9 + wp.y)) * 0.032 * gust;
  }
  if (kindWater > 0.5 && fy > 0.02) wp.y += (sin(uTime * 1.5 + wp.x * 0.9) + cos(uTime * 1.2 + wp.z * 0.8)) * 0.028 - 0.02;
  return wp;
}`;

export const TERRAIN_VERT = /* glsl */ `
attribute vec3 aTex; attribute vec4 aLight; attribute vec4 aTint;
uniform float uTime, uRain; uniform vec3 uLightOv;
varying vec3 vTex; varying vec4 vLight; varying vec3 vTint; varying vec3 vWorld;
flat varying int vKind; flat varying int vFlags; flat varying int vFace;
${SWAY}
void main() {
  int flags = int(aTint.a * 255.0 + 0.5);
  vKind = flags & 7; vFlags = flags; vFace = int(aLight.w * 255.0 + 0.5);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.xyz = sway(wp.xyz, flags, vKind == 3 ? 1.0 : 0.0, fract(position.y));
  vWorld = wp.xyz; vTex = aTex; vTint = aTint.rgb;
  vLight = uLightOv.x >= 0.0 ? vec4(uLightOv.xy, aLight.z, aLight.w) : aLight;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const TERRAIN_FRAG = /* glsl */ `
uniform highp sampler2DArray uTex;
uniform float uFrame, uOpacity, uGlint; uniform vec4 uFlash;
varying vec3 vTex; varying vec4 vLight; varying vec3 vTint; varying vec3 vWorld;
flat varying int vKind; flat varying int vFlags; flat varying int vFace;
${SKY}
${LIGHT}
${NORMALS}
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float layer = floor(vTex.z + 0.5);
  if (vKind == 3 || vKind == 4) layer += uFrame;
  else if ((vFlags & 128) != 0) layer += mod(uFrame, 8.0);
  vec4 tex = texture(uTex, vec3(vTex.xy, layer));
  if ((vKind == 1 || vKind == 5) && tex.a < 0.35) discard;
  vec3 tint = pow(vTint, vec3(2.2));
  float tAmt = vKind == 2 ? clamp((1.0 - tex.a) * 2.2, 0.0, 1.0) : 1.0;
  vec3 albedo = tex.rgb * mix(vec3(1.0), tint, tAmt);
  vec3 n = NRM[vFace]; float shade = SHADE[vFace];
  float ndl = vFace == 6 ? 0.75 : max(dot(n, uLightDir), 0.0);
  vec3 col; float alpha = 0.0;
  if (vKind == 3) {
    // Water: pixel-snapped ripples, Fresnel sky reflection, sun glitter, depth absorption.
    vec3 V = normalize(uCamPos - vWorld);
    vec2 q = floor(vWorld.xz * 16.0) / 16.0;
    float t = uTime * 0.55;
    float h1 = vnoise(q * 1.3 + vec2(t, t * 0.6)), h2 = vnoise(q * 2.9 - vec2(t * 0.8, t));
    vec2 e = vec2(0.0625, 0.0);
    float hx = vnoise((q + e.xy) * 1.3 + vec2(t, t * 0.6)) + vnoise((q + e.xy) * 2.9 - vec2(t * 0.8, t)) * 0.5;
    float hz = vnoise((q + e.yx) * 1.3 + vec2(t, t * 0.6)) + vnoise((q + e.yx) * 2.9 - vec2(t * 0.8, t)) * 0.5;
    float h0 = h1 + h2 * 0.5;
    vec3 wn = vFace == 2 ? normalize(vec3((h0 - hx) * 1.4, 1.0, (h0 - hz) * 1.4)) : n;
    if (!gl_FrontFacing) wn = -wn;
    float depth = vLight.z;
    vec3 body = lit(albedo * mix(0.8, 0.36, depth), vLight.xy, 1.0, 1.0, wn, max(dot(wn, uLightDir), 0.0) * 0.55 + 0.1, vWorld);
    float fres = 0.03 + 0.97 * pow(1.0 - max(dot(wn, V), 0.0), 5.0);
    vec3 R = reflect(-V, wn); R.y = abs(R.y);
    float skyOcc = smoothstep(0.3, 0.9, vLight.x);
    vec3 refl = skyColor(R) * skyOcc;
    float sh = shadowAt(vWorld, vec3(0, 1, 0), skyOcc);
    refl += uSunCol * pow(max(dot(R, uLightDir), 0.0), 380.0) * 26.0 * sh;
    if ((vFlags & 64) != 0) {
      // A tsunami's wall: opaque, dark and churning, white with foam towards the crest.
      if (!gl_FrontFacing) discard;
      float churn = vnoise(vWorld.xz * 0.35 + vec2(0.0, vWorld.y * 0.5) + vec2(uTime * 1.7, -uTime * 2.3)) * 0.6 + vnoise(vWorld.xy * 0.8 + vWorld.zy * 0.8 - uTime * 3.1) * 0.4;
      float foam = vFace == 2 ? smoothstep(0.3, 0.7, churn) : smoothstep(0.78, 0.98, churn);
      // Evenly lit (no shadow map): it's a moving mass of water, and patchy shadows made it look see-through.
      vec3 L = uAmbient * curve(vLight.x) + uSunCol * (0.3 + 0.2 * max(dot(n, uLightDir), 0.0));
      col = mix(vec3(0.035, 0.16, 0.25) * L * 1.5 * (0.85 + 0.3 * churn), vec3(0.85, 0.92, 0.95) * L, foam); alpha = 1.0;
    } else if (gl_FrontFacing) { col = mix(body, refl, fres); alpha = mix(mix(0.8, 0.97, depth), 1.0, fres); }
    else { col = body * 1.3; alpha = 0.12 + fres * 0.2; }
  } else {
    col = lit(albedo, vLight.xy, vLight.z, shade, n, ndl, vWorld);
    if (vKind == 4) col = albedo * 2.6;
    else if (vKind == 5) { float lum = dot(tex.rgb, vec3(0.3, 0.5, 0.2)); col = max(col, albedo * (0.35 + lum * lum * 3.2)); }
    if ((vFlags & 32) != 0 && uUnder < 0.5) {
      // Caustics on anything touching water.
      vec2 q = floor(vWorld.xz * 16.0) / 16.0 + floor(vWorld.y * 16.0) / 16.0 * 0.37;
      float c = vnoise(q * 1.7 + uTime * 0.5) - vnoise(q * 1.7 - uTime * 0.45 + 3.7);
      col *= vec3(0.5, 0.72, 0.92);
      col *= 0.9 + 0.4 * smoothstep(0.0, 0.06, 0.06 - abs(c)) * vLight.x * dot(uSunCol, vec3(0.2));
    }
#ifdef TRANSLUCENT
    alpha = tex.a;
#endif
  }
  col = mix(col, uFlash.rgb, uFlash.a);
  if (uGlint > 0.0) {
    // Enchantment glint: two purple bands scrolling at different angles and speeds.
    float g1 = fract((vTex.x + vTex.y) * 0.5 + uTime * 0.16), g2 = fract((vTex.x * 0.8 - vTex.y) * 0.45 - uTime * 0.1);
    float s = smoothstep(0.0, 0.07, g1) * smoothstep(0.17, 0.07, g1) + 0.6 * smoothstep(0.0, 0.05, g2) * smoothstep(0.12, 0.05, g2);
    col += vec3(0.34, 0.14, 0.7) * (0.12 + s) * uGlint * (0.45 + 0.3 * max(vLight.x, vLight.y));
  }
  col = applyFog(col, vWorld);
#ifdef TRANSLUCENT
  gl_FragColor = vec4(col, alpha * uOpacity);
#else
  gl_FragColor = vec4(col, 0.0);
#endif
}`;

export const DEPTH_VERT = /* glsl */ `
attribute vec3 aTex; attribute vec4 aTint;
uniform float uTime, uRain;
varying vec3 vTex; flat varying int vKind;
${SWAY}
void main() {
  int flags = int(aTint.a * 255.0 + 0.5);
  vKind = flags & 7; vTex = aTex;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.xyz = sway(wp.xyz, flags, 0.0, 0.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
export const DEPTH_FRAG = /* glsl */ `
uniform highp sampler2DArray uTex;
varying vec3 vTex; flat varying int vKind;
void main() {
  if (vKind == 1 && texture(uTex, vec3(vTex.xy, floor(vTex.z + 0.5))).a < 0.35) discard;
  gl_FragColor = vec4(1.0);
}`;

/** Box-model entities (mobs, the player's arm) with a regular 2D skin. */
export const ENTITY_VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vWorld; varying vec3 vN;
void main() {
  vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
export const ENTITY_FRAG = /* glsl */ `
uniform sampler2D uMap; uniform float uEyes; uniform vec2 uLightOv; uniform vec4 uFlash; uniform float uNoFog;
varying vec2 vUv; varying vec3 vWorld; varying vec3 vN;
${SKY}
${LIGHT}
void main() {
  vec4 tex = texture2D(uMap, vUv);
  if (tex.a < 0.5) discard;
  vec3 n = normalize(vN);
  float shade = 0.62 + 0.38 * (n.y * 0.5 + 0.5) + abs(n.z) * 0.08;
  vec3 col = lit(tex.rgb, uLightOv, 1.0, clamp(shade, 0.0, 1.0), n, max(dot(n, uLightDir), 0.0), vWorld);
  if(uEyes > 0.5 && tex.r > 0.5 && tex.g < 0.4 && tex.b < 0.4) col = max(col, tex.rgb * 0.85);
  if(uEyes > 1.5 && tex.r < 0.6 && tex.g > 0.85 && tex.b > 0.85) col = max(col, tex.rgb * 0.9);
  col = mix(col, uFlash.rgb, uFlash.a);
  if (uNoFog < 0.5) col = applyFog(col, vWorld);
  gl_FragColor = vec4(col, 0.0);
}`;

export const PARTICLE_VERT = /* glsl */ `
attribute vec3 iPos; attribute vec4 iTex; attribute vec4 iCol; attribute vec3 iMisc;
varying vec3 vTex; varying vec4 vCol; varying vec3 vWorld; varying vec2 vLight;
void main() {
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = iMisc.z > 0.5 ? vec3(0, 1, 0) : vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = iPos + (right * position.x + up * position.y * (iMisc.z > 0.5 ? 6.0 : 1.0)) * iMisc.x;
  vWorld = wp; vCol = iCol; vLight = vec2(fract(iMisc.y) * 1.0667, floor(iMisc.y) / 15.0);
  vTex = vec3(iTex.xy + (position.xy * vec2(1, -1) + 0.5) * iTex.z, iTex.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
export const PARTICLE_FRAG = /* glsl */ `
uniform highp sampler2DArray uTex;
varying vec3 vTex; varying vec4 vCol; varying vec3 vWorld; varying vec2 vLight;
${SKY}
${LIGHT}
void main() {
  vec4 tex = texture(uTex, vTex);
  if (tex.a < 0.3) discard;
  vec3 albedo = tex.rgb * vCol.rgb;
  vec3 col = vCol.a > 1.5 ? albedo * 2.4 : lit(albedo, vLight, 1.0, 1.0, vec3(0, 1, 0), 0.6, vWorld);
  col = applyFog(col, vWorld);
  gl_FragColor = vec4(col, min(1.0, vCol.a) * tex.a);
}`;

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`;
export const SKY_FRAG = /* glsl */ `
uniform float uStars, uTime; uniform mat3 uStarRot; uniform float uUnder, uWaterSurface; uniform vec3 uUnderCol, uCamPos;
varying vec3 vDir;
${SKY}
float hash3(vec3 p) { p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d);
  if (uStars > 0.01) {
    vec3 s = uStarRot * d, g = floor(s * 230.0);
    float hsh = hash3(g);
    float star = step(0.99915, hsh) * (0.55 + 0.45 * sin(uTime * (1.0 + hsh * 3.0) + hsh * 80.0));
    float big = step(0.99988, hsh);
    c += vec3(0.85, 0.9, 1.0) * (star * 0.9 + big * 1.2) * uStars * smoothstep(-0.05, 0.25, d.y);
  }
  if (uUnder > 1.5) c = uUnderCol;
  else if (uUnder > 0.5) {
    float wet = max(0.0, uWaterSurface - uCamPos.y) / max(d.y, 0.01);
    c = mix(c, uUnderCol, 1.0 - exp(-wet * 0.055));
  }
  gl_FragColor = vec4(c, 1.0);
}`;

export const CLOUD_VERT = /* glsl */ `
attribute float aShade; varying float vShade; varying vec3 vWorld;
void main() { vShade = aShade; vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
export const CLOUD_FRAG = /* glsl */ `
uniform vec3 uCloudCol, uCamPos; uniform float uCloudFar;
varying float vShade; varying vec3 vWorld;
${SKY}
void main() {
  vec3 v = vWorld - uCamPos; float d = length(v.xz);
  vec3 col = uCloudCol * vShade;
  float fade = smoothstep(uCloudFar * 0.55, uCloudFar, d);
  col = mix(col, skyColor(normalize(v)), fade);
  gl_FragColor = vec4(col, (1.0 - fade) * 0.86);
}`;

export const FS_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D uSrc; uniform vec2 uTexel; varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0) * uTexel; c += min(texture2D(uSrc, vUv + o).rgb, vec3(24.0)); }
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(1.5, 3.2, l), 1.0);
}`;
export const BLUR_FRAG = /* glsl */ `
uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uSpread; varying vec2 vUv;
void main() {
  vec2 o = uTexel * uSpread;
  vec3 c = texture2D(uSrc, vUv).rgb * 4.0;
  c += (texture2D(uSrc, vUv + vec2(o.x, 0)).rgb + texture2D(uSrc, vUv - vec2(o.x, 0)).rgb + texture2D(uSrc, vUv + vec2(0, o.y)).rgb + texture2D(uSrc, vUv - vec2(0, o.y)).rgb) * 2.0;
  c += texture2D(uSrc, vUv + o).rgb + texture2D(uSrc, vUv - o).rgb + texture2D(uSrc, vUv + vec2(o.x, -o.y)).rgb + texture2D(uSrc, vUv + vec2(-o.x, o.y)).rgb;
  gl_FragColor = vec4(c / 16.0, 1.0);
}`;
export const RAYS_FRAG = /* glsl */ `
uniform sampler2D uSrc; uniform vec2 uSun; uniform float uAmount; varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 dir = (uSun - vUv); float len = length(dir);
  vec2 stepv = dir / 28.0 * min(1.0, 0.7 / max(len, 1e-3));
  vec2 p = vUv + stepv * hash(vUv * 913.0);
  float acc = 0.0, w = 1.0;
  for (int i = 0; i < 28; i++) { acc += texture2D(uSrc, p).a * w; w *= 0.955; p += stepv; }
  float fall = smoothstep(1.25, 0.0, len);
  gl_FragColor = vec4(vec3(acc / 15.5 * fall * uAmount), 1.0);
}`;
export const FINAL_FRAG = /* glsl */ `
uniform sampler2D uSrc, uBloom, uRays; uniform vec3 uRayCol, uTint; uniform vec4 uFx; uniform float uTime, uExposure, uBloomAmt, uGamma;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 uv = vUv;
  // uFx: x underwater wobble, y vignette, z damage flash, w darkness (sleep / death fade)
  if (uFx.x > 0.0) uv += vec2(sin(uv.y * 24.0 + uTime * 2.2), cos(uv.x * 20.0 + uTime * 1.9)) * 0.0028 * uFx.x;
  vec3 c = texture2D(uSrc, uv).rgb;
  c += texture2D(uBloom, uv).rgb * uBloomAmt;
  c += texture2D(uRays, uv).rgb * uRayCol;
  c *= uExposure;
  c = aces(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.16);
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  c = pow(c, vec3(1.0 / uGamma));
  c *= uTint;
  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * uFx.y;
  c = mix(c, vec3(0.55, 0.02, 0.02), uFx.z * smoothstep(0.15, 0.75, length(q)));
  c *= 1.0 - uFx.w;
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}`;
