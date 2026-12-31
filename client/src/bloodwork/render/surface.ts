/** Shared lighting for everything solid: baked light on the building, interpolated light probes on what moves. */
import * as THREE from 'three';

export const noise = /* glsl */ `
float bwH(vec3 p){ p = fract(p*.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float bwN(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(mix(mix(bwH(i),bwH(i+vec3(1,0,0)),f.x),mix(bwH(i+vec3(0,1,0)),bwH(i+vec3(1,1,0)),f.x),f.y),mix(mix(bwH(i+vec3(0,0,1)),bwH(i+vec3(1,0,1)),f.x),mix(bwH(i+vec3(0,1,1)),bwH(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

/** Average brightness of the reflections, so that dim corners do not mirror a bright room. Set once per location. */
export const LIT = { env: { value: 1 } };

/** Walls and floors: baked light instead of the environment's diffuse part; tiling broken up by large soft stains. */
export function bakedPatch(m: THREE.MeshStandardMaterial, macro = 0.16): void {
  m.onBeforeCompile = (s) => {
    s.uniforms.uEnvAvg = LIT.env;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvW = (modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform float uEnvAvg;${noise}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\nfloat mc = bwN(vW*.55)*.6+bwN(vW*1.9)*.4; diffuseColor.rgb *= 1.+${macro.toFixed(3)}*(mc-.5)*2.;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor*(1.18-.36*mc), .05, 1.);')
      // Fine relief that is smaller than a pixel turns into roughness instead of glitter.
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ vec3 dn = fwidth(normal); roughnessFactor = min(1., sqrt(roughnessFactor*roughnessFactor+min(.45, dot(dn,dn)*.9))); }')
      .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace(/iblIrradiance \+= getIBLIrradiance\( geometryNormal \);/, ''))
      .replace('#include <lights_fragment_end>', `float bwL = dot(irradiance, vec3(.2126,.7152,.0722)); radiance *= clamp(bwL/uEnvAvg, .02, 1.6);\n#include <lights_fragment_end>`);
  };
  m.customProgramCacheKey = () => `baked${macro}`;
}
/** SH irradiance in world space, nine colours. */
export const shGLSL = /* glsl */ `
uniform vec3 uSH[9];
vec3 bwSH(vec3 n){ return max(vec3(0.), uSH[0]*.886227+2.*.511664*(uSH[1]*n.y+uSH[2]*n.z+uSH[3]*n.x)+2.*.429043*(uSH[4]*n.x*n.y+uSH[5]*n.y*n.z+uSH[7]*n.x*n.z)+uSH[6]*(.743125*n.z*n.z-.247708)+.429043*uSH[8]*(n.x*n.x-n.y*n.y)); }`;
export const probeMaps = THREE.ShaderChunk.lights_fragment_maps.replace(/iblIrradiance \+= getIBLIrradiance\( geometryNormal \);/, 'vec3 bwE = bwSH(inverseTransformDirection(geometryNormal, viewMatrix)); irradiance += bwE;');
export const probeEnd = `float bwL = dot(bwE, vec3(.2126,.7152,.0722)); radiance *= clamp(bwL/uEnvAvg, .03, 1.6);\n#include <lights_fragment_end>`;
export const newSH = (): THREE.Vector3[] => Array.from({ length: 9 }, () => new THREE.Vector3());

/** Loose props: probe light, otherwise plain. Instances of one kind share the light of the nearest probe group. */
export function probedPatch(m: THREE.MeshStandardMaterial, sh: THREE.Vector3[]): void {
  m.onBeforeCompile = (s) => {
    s.uniforms.uEnvAvg = LIT.env;
    s.uniforms.uSH = { value: sh };
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uEnvAvg;${shGLSL}`).replace('#include <lights_fragment_maps>', probeMaps).replace('#include <lights_fragment_end>', probeEnd);
  };
  m.customProgramCacheKey = () => 'probed';
}
