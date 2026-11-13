/**
 * Character templates for the test subjects (Quaternius CC0 humans from Velora, zombies from Zero Hour).
 * One template per model: the loaded scene in bind pose, normalised to metres, plus the animation clips.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

export interface Template {
  id: string;
  scene: THREE.Group;
  clips: Map<string, THREE.AnimationClip>;
  /** Uniform scale applied to the root so the figure is `height` metres tall in bind pose. */
  scale: number;
  height: number;
  zombie: boolean;
  /** A MakeHuman body (one continuous skinned mesh — tools/human/make-human.mjs), not a Velora model. */
  human: boolean;
  /** Face landmarks of a MakeHuman body (template world space, bind pose). */
  landmarks?: Record<string, THREE.Vector3>;
  /** Eyeball radius of a MakeHuman body (metres). */
  eyeRadius?: number;
  /** Skin / hair textures of a MakeHuman body (tools/human/blender-finish.py), file names under HUMAN_TEX. */
  skin?: HumanSkin;
}

export interface HumanSkin {
  albedo: Record<string, string>;
  normal: Record<string, string>;
  normalRepeat?: Record<string, number>;
  /** Average linear skin colour of each albedo (the game tints it to the subject's tone). */
  avg: Record<string, [number, number, number]>;
  hair?: string;
  brows?: string;
  lashes?: string;
  /** Further haircuts, and the average strand brightness (linear) of each card texture (`<name>Lum`). */
  [card: string]: unknown;
}
export const HUMAN_TEX = '/assets/bloodwork/human/';
/** Card meshes riding on a MakeHuman head (not part of the skin). */
export const PROXY_MATS = new Set(['hair', 'hair2', 'hair3', 'hair4', 'brows', 'lashes']);
const isProxy = (m: THREE.Mesh): boolean => PROXY_MATS.has((m.material as THREE.Material).name);

export const OUTFITS: { id: string; name: string; file: string }[] = [
  // Everyone is a MakeHuman body (CC0); the outfit picks skin tone and underwear.
  { id: 'casual', name: 'Dale', file: '/assets/bloodwork/human-male-detailed.glb' },
  { id: 'hoodie', name: 'Marcus', file: '/assets/bloodwork/human-male-detailed.glb' },
  { id: 'business', name: 'Pale guy', file: '/assets/bloodwork/human-male-detailed.glb' },
  { id: 'worker', name: 'Tanned guy', file: '/assets/bloodwork/human-male-detailed.glb' },
  { id: 'farmer', name: 'Fair guy', file: '/assets/bloodwork/human-male-detailed.glb' },
  { id: 'punk', name: 'Punk', file: '/assets/bloodwork/human-male-detailed.glb' },
  { id: 'woman', name: 'Woman', file: '/assets/bloodwork/human-female-detailed.glb' },
  { id: 'zombie-male', name: 'Zombie', file: '/assets/bloodwork/human-male-detailed.glb' },
  { id: 'zombie-female', name: 'Zombie (female)', file: '/assets/bloodwork/human-female-detailed.glb' },
];

const templates = new Map<string, Promise<Template>>();
let humanClips: Map<string, THREE.AnimationClip> | null = null;
/** Clip sets per human body file (hip track scaled to its legs). */
const bodyClips = new Map<string, Map<string, THREE.AnimationClip>>();
let casualBody = 0;
const VELORA_ANIM = '/assets/velora/people/casual.glb';
async function loadRaw(file: string): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }> {
  const g = await loader.loadAsync(file);
  return { scene: g.scene, animations: g.animations };
}

export function loadTemplate(id: string): Promise<Template> {
  let p = templates.get(id);
  if (p) return p;
  const def = OUTFITS.find((o) => o.id === id) ?? OUTFITS[0]!;
  p = (async () => {
    const raw = await loadRaw(def.file);
    const zombie = def.id.startsWith('zombie');
    const human = def.file.includes('/bloodwork/human-');
    let clips = new Map(raw.animations.map((a) => [a.name, a]));
    if (human) {
      // The Velora clips, minus the clavicle slides (they'd put the casual model's shoulders on this one),
      // with the hip track scaled to this body's leg length (the clips hold the casual model's hips at its
      // height: on longer legs that's a crouch, on shorter ones the feet leave the floor).
      if (!humanClips || !casualBody) {
        const c = await loadRaw(VELORA_ANIM);
        humanClips ??= new Map(c.animations.map((a) => [a.name, a]));
        c.scene.traverse((n) => ((n as THREE.Bone).isBone && n.name === 'Body' ? (casualBody = n.position.y) : null));
      }
      let ownBody = 0;
      raw.scene.traverse((n) => ((n as THREE.Bone).isBone && n.name === 'Body' ? (ownBody = n.position.y) : null));
      const k = casualBody && ownBody ? ownBody / casualBody : 1;
      let set = bodyClips.get(def.file);
      if (!set) {
        set = new Map(
          [...humanClips].map(([n, c]) => {
            const cc = c.clone();
            cc.tracks = cc.tracks.filter((t) => !/^Shoulder[LR]\.position$/.test(t.name));
            for (const t of cc.tracks) if (t.name === 'Body.position') t.values = t.values.map((x) => x * k);
            return [n, cc];
          }),
        );
        set.set('Punch', set.get('Punch_Right')!);
        bodyClips.set(def.file, set);
      }
      clips = set;
    } else if (!zombie) {
      // Velora people share one skeleton; only casual.glb carries the animations.
      if (!humanClips) {
        const c = await loadRaw(VELORA_ANIM);
        humanClips = new Map(c.animations.map((a) => [a.name, a]));
      }
      clips = humanClips;
    }
    const scene = raw.scene;
    scene.traverse((n) => {
      const m = n as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) {
        m.frustumCulled = false;
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    // The node transforms are the rest pose (an A-pose). Height from the skinned vertices in it
    // (SkinnedMesh.getVertexPosition already applies the skinning).
    scene.updateMatrixWorld(true);
    let top = -Infinity,
      bottom = Infinity;
    const v = new THREE.Vector3();
    scene.traverse((n) => {
      const m = n as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh || isProxy(m)) return;
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i += 3) {
        m.getVertexPosition(i, v);
        v.applyMatrix4(m.matrixWorld);
        top = Math.max(top, v.y);
        bottom = Math.min(bottom, v.y);
      }
    });
    const female = def.file.includes('female') || def.id === 'woman';
    const height = human ? (female ? 1.66 : 1.78) : zombie ? 1.8 : 1.78;
    const scale = height / Math.max(0.1, top - bottom);
    scene.scale.multiplyScalar(scale);
    scene.position.y -= bottom * scale;
    scene.updateMatrixWorld(true);
    let landmarks: Record<string, THREE.Vector3> | undefined;
    let eyeRadius: number | undefined;
    let skin: HumanSkin | undefined;
    if (human) {
      scene.traverse((n) => {
        if ((n as THREE.Mesh).isMesh && n.userData.skin) skin ??= n.userData.skin as HumanSkin;
      });
      scene.traverse((n) => {
        const lm = (n as THREE.Mesh).isMesh ? (n.userData.landmarks as Record<string, number[] | number> | undefined) : undefined;
        if (!lm || landmarks) return;
        landmarks = {};
        // Blender-refined meshes retain landmarks in original template space, while their
        // mesh node now lives under the armature. Apply only the template normalization.
        const frame = n.userData.landmarkSpace === 'template' ? scene.matrixWorld : n.matrixWorld;
        for (const [k, v] of Object.entries(lm)) if (Array.isArray(v)) landmarks[k] = new THREE.Vector3(...v).applyMatrix4(frame);
        if (typeof lm.eyeRadius === 'number') eyeRadius = lm.eyeRadius * frame.getMaxScaleOnAxis();
      });
    }
    return { id: def.id, scene, clips, scale, height, zombie, human, landmarks, eyeRadius, skin };
  })();
  templates.set(id, p);
  return p;
}

/** A fresh skinned copy of a template (own skeleton, own materials). */
export function instantiate(t: Template): THREE.Group {
  const root = cloneSkinned(t.scene) as THREE.Group;
  root.traverse((n) => {
    const m = n as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
    const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((src) => {
      const mat = (src as THREE.MeshStandardMaterial).clone();
      mat.roughness = Math.max(0.55, mat.roughness ?? 0.8);
      return mat;
    });
    m.material = Array.isArray(m.material) ? mats : mats[0]!;
  });
  root.updateMatrixWorld(true);
  return root;
}

export function bonesOf(root: THREE.Object3D): Map<string, THREE.Bone> {
  const out = new Map<string, THREE.Bone>();
  root.traverse((n) => {
    if ((n as THREE.Bone).isBone && !out.has(n.name)) out.set(n.name, n as THREE.Bone);
  });
  return out;
}

export function skinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((n) => {
    if ((n as THREE.SkinnedMesh).isSkinnedMesh) out.push(n as THREE.SkinnedMesh);
  });
  return out;
}
