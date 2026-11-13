import * as THREE from 'three';

export interface CarMaterials {
  paint: THREE.MeshPhysicalMaterial;
  glass: THREE.MeshPhysicalMaterial;
  trim: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  taillight: THREE.MeshStandardMaterial;
  grille: THREE.MeshStandardMaterial;
  under: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  mirror: THREE.MeshStandardMaterial;
  plate: THREE.MeshStandardMaterial;
  interior: THREE.MeshStandardMaterial;
  seat: THREE.MeshStandardMaterial;
  tire: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  rimInner: THREE.MeshStandardMaterial;
  disc: THREE.MeshStandardMaterial;
  caliper: THREE.MeshStandardMaterial;
}

let plateTex: THREE.Texture | null = null;
function plateTexture(): THREE.Texture {
  if (plateTex) return plateTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2f2ea';
  g.fillRect(0, 0, 256, 64);
  g.strokeStyle = '#223';
  g.lineWidth = 4;
  g.strokeRect(3, 3, 250, 58);
  g.fillStyle = '#1d2a55';
  g.fillRect(6, 6, 26, 52);
  g.fillStyle = '#111';
  g.font = 'bold 40px "Barlow Condensed", Arial';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const L = 'ABCDEFGHJKLMNPRSTVWXYZ';
  const r = () => L[Math.floor(Math.random() * L.length)]!;
  g.fillText(`${r()}${r()} ${Math.floor(100 + Math.random() * 899)} ${r()}${r()}`, 142, 34);
  plateTex = new THREE.CanvasTexture(c);
  plateTex.colorSpace = THREE.SRGBColorSpace;
  return plateTex;
}

export function makeCarMaterials(paint: string): CarMaterials {
  return {
    paint: new THREE.MeshPhysicalMaterial({ color: paint, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.04 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#0d1318', metalness: 0.1, roughness: 0.03, transparent: true, opacity: 0.72, clearcoat: 1, clearcoatRoughness: 0, envMapIntensity: 1.6 }),
    trim: new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.6, metalness: 0.1 }),
    headlight: new THREE.MeshStandardMaterial({ color: '#dfe8f0', roughness: 0.08, metalness: 0.6, emissive: '#fff7e0', emissiveIntensity: 0.5 }),
    taillight: new THREE.MeshStandardMaterial({ color: '#5a0508', roughness: 0.15, metalness: 0.2, emissive: '#ff1a10', emissiveIntensity: 0.35 }),
    grille: new THREE.MeshStandardMaterial({ color: '#0b0c0e', roughness: 0.45, metalness: 0.5 }),
    under: new THREE.MeshStandardMaterial({ color: '#0e0f11', roughness: 0.95 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#d9dde2', roughness: 0.08, metalness: 1 }),
    mirror: new THREE.MeshStandardMaterial({ color: '#c8d4dc', roughness: 0.02, metalness: 1 }),
    plate: new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.5 }),
    interior: new THREE.MeshStandardMaterial({ color: '#1c1b1d', roughness: 0.85 }),
    seat: new THREE.MeshStandardMaterial({ color: '#2a2627', roughness: 0.9 }),
    tire: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.92 }),
    rim: new THREE.MeshStandardMaterial({ color: '#c5c9cf', roughness: 0.22, metalness: 0.95 }),
    rimInner: new THREE.MeshStandardMaterial({ color: '#5a5d62', roughness: 0.5, metalness: 0.8, side: THREE.DoubleSide }),
    disc: new THREE.MeshStandardMaterial({ color: '#6d6a68', roughness: 0.45, metalness: 0.9 }),
    caliper: new THREE.MeshStandardMaterial({ color: '#b3161b', roughness: 0.4, metalness: 0.3 }),
  };
}

/**
 * Crumpled-metal shading for skinned car bodies: where a vertex has been pushed away from its
 * rest place, the surface normal blends to the true (faceted) geometric normal, so dents read
 * as creases instead of staying smoothly lit.
 */
export function addDentShading(m: THREE.Material): void {
  if ((m as { __dent?: boolean }).__dent) return;
  (m as { __dent?: boolean }).__dent = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vDent;')
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\nvDent = length(transformed - position);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vDent;').replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
      {
        float dk = smoothstep(0.025, 0.09, vDent);
        if (dk > 0.0) {
          vec3 fn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          normal = normalize(mix(normal, fn, dk * 0.85));
          nonPerturbedNormal = normal;
        }
      }`,
    );
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => key() + '|dent';
  m.needsUpdate = true;
}
