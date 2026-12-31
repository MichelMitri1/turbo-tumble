import * as THREE from 'three';
import { leaves, nature } from './library';
import { cardMaterial } from './surface';

/** Pictures of every tree for the far distance, taken once from the models themselves. */
const KINDS = ['oak0', 'oak1', 'birch0', 'birch1', 'spruce0', 'spruce1', 'thorn0'], PX = 256, WIDE = 0.72;
let made: { mat: THREE.Material; geo: Map<string, THREE.BufferGeometry> } | null = null;
export function treeCards(r: THREE.WebGLRenderer): { mat: THREE.Material; geo: Map<string, THREE.BufferGeometry> } {
  if (made) return made;
  const rt = new THREE.WebGLRenderTarget(PX * KINDS.length, PX * 1.5, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.NoColorSpace, samples: 4 }), s = new THREE.Scene(), cam = new THREE.OrthographicCamera(-WIDE, KINDS.length * WIDE * 2 - WIDE, 1.08, -1.08 + 0, 0.1, 20), geo = new Map<string, THREE.BufferGeometry>();
  const VERT = 'attribute vec4 color; varying vec2 u; varying float k; varying float up; void main(){ u = uv; k = color.r; up = normal.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  // Square-rooted, so eight bits are enough for the dark insides of a crown.
  const leaf = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { t: { value: leaves } }, vertexShader: VERT, fragmentShader: 'uniform sampler2D t; varying vec2 u; varying float k; varying float up; void main(){ vec4 c = texture2D(t, u); if (c.a < 0.42) discard; gl_FragColor = vec4(sqrt(c.rgb * mix(0.45, 1.12, k) * mix(0.8, 1.1, up * 0.5 + 0.5)), 1.0); }' });
  const bark = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: 'varying float k; void main(){ gl_FragColor = vec4(sqrt(vec3(0.17, 0.12, 0.085) * mix(0.6, 1.0, k)), 1.0); }' });
  KINDS.forEach((n, i) => {
    const l = nature.get(n)![0]!, x = i * WIDE * 2;
    for (const [g, m] of [[l.bark, bark], [l.leaf, leaf]] as const) if (g) { const o = new THREE.Mesh(g, m); o.position.x = x; o.frustumCulled = false; s.add(o); }
    const q = new THREE.PlaneGeometry(WIDE * 2, 1.08).translate(0, 0.54, 0), uv = q.getAttribute('uv') as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (i + 0.01 + uv.getX(k) * 0.98) / KINDS.length, 0.5 + uv.getY(k) * 0.5);
    geo.set(n, q);
  });
  cam.position.z = 8;
  const old = r.getClearAlpha(), col = r.getClearColor(new THREE.Color()).clone(), was = r.getRenderTarget();
  r.setRenderTarget(rt); r.setClearColor(0x5a4a24, 0); r.clear(); r.render(s, cam); r.setRenderTarget(was); r.setClearColor(col, old);
  rt.texture.anisotropy = 4;
  const mat = cardMaterial(rt.texture), base = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, rr) => { base.call(mat, sh, rr); sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'vec4 tc = texture2D(map, vMapUv); tc.rgb /= max(tc.a, 0.2); diffuseColor *= vec4(tc.rgb * tc.rgb, tc.a);'); };
  return (made = { mat, geo });
}
