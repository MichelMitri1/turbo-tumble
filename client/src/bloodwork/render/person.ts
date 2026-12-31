/**
 * People on screen. Geometry has three levels of detail; all three share one skeleton that the simulation
 * drives directly. Stains live on the bind pose, so they stay where they are on cloth and skin however the
 * body moves.
 */
import * as THREE from 'three';
import { picture } from './tex';
import { drape } from '../sim/drape';
import { Body, type PersonData } from '../sim/body';
import { HitSkin, Rig } from '../sim/rig';
import type { Actor } from '../sim/actor';
import type { Shape } from '../sim/sim';
import { ASSETS, json, model, type Place } from './place';
import { LIT, newSH, noise, probeEnd, probeMaps, shGLSL } from './surface';
import { across, cutFace, fleshGLSL, fleshMaterial } from './flesh';
import { jointOfPart, outline, splitSkin, type Cut } from '../sim/cut';
import { MAX_HOLES, type Hole } from '../sim/trauma';

export const CAST = [
  { id: 'm08', name: 'Tom' }, { id: 'f08', name: 'Ines' }, { id: 'm12', name: 'Darren' }, { id: 'f14', name: 'Ruth' }, { id: 'm05', name: 'Callum' }, { id: 'm06', name: 'Joss' }, { id: 'f05', name: 'Helen' }, { id: 'm14', name: 'Walter' },
] as const;
export type PersonId = (typeof CAST)[number]['id'];
const DIR = `${ASSETS}people/`;
const HOLES = MAX_HOLES;

export interface Look extends Shape {
  id: PersonId;
  lods: { geo: THREE.BufferGeometry; kind: 'body' | 'head' | 'hair'; grid: Grid }[][];
  tex: Record<string, THREE.Texture>;
  joints: string[];
}
const looks = new Map<string, Promise<Look>>();
export const person = (id: PersonId): Promise<Look> => looks.get(id) ?? (looks.set(id, load(id)), looks.get(id)!);

async function load(id: PersonId): Promise<Look> {
  const get = async (n: string, srgb: boolean): Promise<THREE.Texture> => {
    const t = await picture(`${DIR}${id}-${n}.webp`, srgb);
    t.anisotropy = 4;
    return t;
  };
  const [data, scene, body, bodyN, bodyM, head, headN, hair] = await Promise.all([json<PersonData>(`${DIR}${id}.json`), model(`${DIR}${id}.glb`), get('body', true), get('body-n', false), get('body-m', false), get('head', true), get('head-n', false), get('hair', true).catch(() => null)]);
  const b = new Body(data), rig = new Rig(b);
  const lods: Look['lods'] = [[], [], []];
  let hit: HitSkin | null = null;
  const pos: number[] = [], joint: number[] = [], weight: number[] = [], index: number[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    let n: THREE.Object3D = m;
    while (n.parent && !/lod\d/.test(n.name)) n = n.parent;
    const lod = Number(/lod(\d)/.exec(n.name)?.[1] ?? 0);
    const kind = { body: 'body', head: 'head', opacity: 'hair' }[(m.material as THREE.Material).name] as 'body' | 'head' | 'hair';
    const g = m.geometry;
    // Joint numbers of the file → the rig's own order.
    const map = m.skeleton.bones.map((x) => rig.index.get(x.name.replace(/_/g, ' ')) ?? rig.index.get(x.name) ?? 0);
    const si = g.getAttribute('skinIndex') as THREE.BufferAttribute, a = new Uint8Array(si.count * 4);
    for (let i = 0; i < a.length; i++) a[i] = map[si.array[i]!]!;
    if (kind === 'body') drape(g.getAttribute('position').array, g.getAttribute('normal').array, a, g.getAttribute('skinWeight').array as Float32Array, rig.names, rig.bind);
    g.setAttribute('skinIndex', new THREE.BufferAttribute(a, 4));
    lods[lod]!.push({ geo: g, kind, grid: new Grid(g.getAttribute('position').array as Float32Array) });
    if (lod === 1 && kind !== 'hair') {
      const o3 = pos.length / 3;
      pos.push(...(g.getAttribute('position').array as Float32Array));
      joint.push(...a);
      weight.push(...(g.getAttribute('skinWeight').array as Float32Array));
      for (const i of g.index!.array) index.push(i + o3);
    }
  });
  hit = new HitSkin({ pos: new Float32Array(pos), joint: new Uint16Array(joint), weight: new Float32Array(weight), index: new Uint32Array(index) });
  return { id, body: b, skin: hit, lods, tex: { body, bodyN, bodyM, head, headN, ...(hair ? { hair } : {}) }, joints: rig.names };
}

/** Vertices by 2.5 cm cell of the bind pose, so that a spot of blood finds the few it touches. */
class Grid {
  private cells = new Map<number, number[]>();
  constructor(readonly pos: Float32Array) {
    for (let i = 0; i < pos.length / 3; i++) {
      const k = this.key(Math.floor(pos[i * 3]! / CELL), Math.floor(pos[i * 3 + 1]! / CELL), Math.floor(pos[i * 3 + 2]! / CELL)), l = this.cells.get(k);
      l ? l.push(i) : this.cells.set(k, [i]);
    }
  }
  private key(x: number, y: number, z: number): number {
    return (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512);
  }
  near(p: THREE.Vector3, r: number, f: (i: number, d: number) => void): void {
    const a = (x: number): number => Math.floor((x - r) / CELL), b = (x: number): number => Math.floor((x + r) / CELL);
    for (let x = a(p.x); x <= b(p.x); x++) for (let y = a(p.y); y <= b(p.y); y++) for (let z = a(p.z); z <= b(p.z); z++)
      for (const i of this.cells.get(this.key(x, y, z)) ?? []) {
        const d = Math.hypot(this.pos[i * 3]! - p.x, this.pos[i * 3 + 1]! - p.y, this.pos[i * 3 + 2]! - p.z);
        if (d <= r) f(i, d);
      }
  }
}
const CELL = 0.025;

interface Shared {
  uSH: { value: THREE.Vector3[] };
  uS: { value: THREE.Vector4[] };
  uN: { value: THREE.Vector4[] };
  uD: { value: THREE.Vector4[] };
  /** Soaked radius, depth, kind (0 hole, 1 slit), seed; and the long axis of a slit. */
  uH: { value: THREE.Vector4[] };
  uA: { value: THREE.Vector3[] };
  uCount: { value: number };
  uPale: { value: number };
  uEye: { value: THREE.Vector3[] };
}
function material(kind: 'body' | 'head' | 'hair', look: Look, u: Shared): THREE.MeshStandardMaterial {
  const t = look.tex;
  const m = new THREE.MeshStandardMaterial(
    kind === 'body' ? { map: t.body, normalMap: t.bodyN, roughnessMap: t.bodyM, roughness: 1, metalness: 0 } : kind === 'head' ? { map: t.head, normalMap: t.headN, roughness: 0.56, metalness: 0 } : { map: t.hair, roughness: 0.55, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.32, alphaToCoverage: true },
  );
  if (kind !== 'hair') m.normalScale.set(0.9, 0.9);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uEnvAvg: LIT.env });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 aBlood; varying vec3 vRest; varying vec3 vRestN; varying vec2 vBlood; uniform vec4 uS[${HOLES}], uN[${HOLES}], uH[${HOLES}]; uniform int uCount;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvRest = position; vRestN = normal; vBlood = aBlood;
        ${kind === 'hair' ? '' : 'for (int i=0;i<uCount;i++) { if (uS[i].w < .011 || uH[i].z > .5 || dot(normal,uN[i].xyz) < -.25) continue; float k = 1.-distance(position,uS[i].xyz)/(uS[i].w*1.12); if (k > 0.) transformed -= uN[i].xyz*uH[i].y*smoothstep(0.,.7,k); }'}`);
    let f = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRest; varying vec3 vRestN; varying vec2 vBlood; uniform float uEnvAvg, uPale; uniform vec4 uS[${HOLES}], uN[${HOLES}], uD[${HOLES}], uH[${HOLES}]; uniform vec3 uA[${HOLES}]; uniform int uCount; uniform vec3 uEye[2]; float bwWet = 0., bwStain = 0., bwSkin = 0., bwIn = 0., bwRough = .3, bwHt = 0.;${shGLSL}${noise}${fleshGLSL}`);
    f = f.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      ${kind === 'body' ? 'vec3 mk = texture2D(roughnessMap, vRoughnessMapUv).rgb; bwSkin = mk.b;' : kind === 'head' ? 'bwSkin = 1.;' : ''}
      { float g = dot(diffuseColor.rgb, vec3(.3,.59,.11)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(g)*vec3(.80,.86,.74)*.92, uPale*(.25+.6*bwSkin)); }
      float nz = 0.; if (uCount > 0 || vBlood.x > .02) nz = bwN(vRest*34.)*.62+bwN(vRest*95.)*.28+bwN(vRest*420.)*.1;
      // Soaked through or spattered: thick in the middle, broken up at the edge.
      if (vBlood.x > .02) { bwStain = smoothstep(.34,.60, vBlood.x+(nz-.5)*.85); bwWet = vBlood.y; }
      float hR = .02, core = 0.;
      for (int i=0;i<uCount;i++) { vec3 d = vRest-uS[i].xyz; float R = uS[i].w, soak = uH[i].x, far = max(soak,R)+uD[i].w; if (dot(vRestN,uN[i].xyz) < -.25 || dot(d,d) > far*far*1.8) continue;
        float run = clamp(dot(d,uD[i].xyz),0.,uD[i].w); vec3 e = d-uD[i].xyz*run; float t = run/max(uD[i].w,.001), r = soak*(1.-.72*smoothstep(.1,.8,t)), l = length(e)+(nz-.5)*max(r,.008)*.62;
        // Cloth soaks outwards: solid in the middle, thinning through the weave at the rim.
        float a = (1.-smoothstep(r*.55, r*1.12, l)); a = mix(a*a*(3.-2.*a), step(.45,a)*.9+a*.1, bwSkin); if (a > bwStain) { bwStain = a; bwWet = max(bwWet, uN[i].w); }
        float k; if (uH[i].z > .5) { float q = dot(d,uA[i]), w = length(d-uA[i]*q-uN[i].xyz*dot(d,uN[i].xyz)); k = 1.-max(w/(.0052*max(.05,1.-q*q/(R*R))), abs(q)/R); } else k = 1.-(length(d)+(bwN(vRest*(26.+.9/R)+uH[i].w*9.)-.5)*R*.75)/R;
        if (k > bwIn) { bwIn = k; hR = R; } core = max(core, 1.-smoothstep(R*1.05, R*1.55, length(d)+(nz-.5)*R*.5)); }
      ${kind === 'hair' ? 'if (bwIn > .0) discard;' : ''}
      vec3 fresh = vec3(.135,.0052,.0038), dry = vec3(.052,.010,.0065), bl = mix(dry, fresh, bwWet), soaked = diffuseColor.rgb*.045+bl*.82, film = mix(diffuseColor.rgb*vec3(.55,.07,.055), bl, .7);
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(soaked, film, bwSkin), bwStain*.96); diffuseColor.rgb *= 1.-.72*core;
      ${kind === 'hair' ? '' : `if (bwIn > 0.) { float fh, fw; vec3 fl = bwFlesh(bwIn, hR, vRest, fh, fw); float small = 1.-smoothstep(.009,.014,hR), in1 = smoothstep(0.,.10,bwIn);
        fl = mix(fl, mix(vec3(.12,.006,.004), vec3(.010,.0012,.001), smoothstep(.1,.45,bwIn)), small); diffuseColor.rgb = mix(diffuseColor.rgb, fl, in1); bwRough = fw; bwHt = -hR*(small > .5 ? .5 : .75)*smoothstep(0.,.8,bwIn)+fh*(1.-small)*in1; bwSkin *= 1.-in1; }`}`,
    );
    f = f.replace(
      '#include <roughnessmap_fragment>',
      kind === 'body'
        ? 'float roughnessFactor = mix(mk.g, mix(mk.g*.5, .3, bwWet), bwStain*bwWet*.9); roughnessFactor = mix(roughnessFactor, bwRough, smoothstep(0.,.1,bwIn));'
        : kind === 'head'
          ? 'float roughnessFactor = roughness*(.86+.22*bwN(vRest*240.)); { float e = min(distance(vRest,uEye[0]), distance(vRest,uEye[1])); roughnessFactor = mix(.07, roughnessFactor, smoothstep(.0128,.0142,e)); } roughnessFactor = mix(roughnessFactor, .2, bwStain*bwWet); roughnessFactor = mix(roughnessFactor, bwRough, smoothstep(0.,.1,bwIn));'
          : 'float roughnessFactor = roughness;',
    );
    if (kind !== 'hair') f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ float hx = dFdx(bwHt), hy = dFdy(bwHt); if (bwIn > 0.) normal = bwBump(-vViewPosition, normal, hx, hy, faceDirection); }');
    // Light travels a little way through skin: shadow edges go warm instead of grey.
    f = f.replace('#include <lights_fragment_maps>', probeMaps).replace('#include <lights_fragment_end>', kind === 'hair' ? `radiance *= .22;\n${probeEnd}` : probeEnd);
    f = f.replace('#include <opaque_fragment>', kind === 'hair' ? '#include <opaque_fragment>' : 'float bwRim = pow(1.-abs(dot(normal, normalize(vViewPosition))), 3.); outgoingLight += diffuseColor.rgb*bwE*RECIPROCAL_PI*bwSkin*vec3(.30,.09,.05)*(1.-uPale)*(.55+bwRim) + diffuseColor.rgb*bwE*RECIPROCAL_PI*(1.-bwSkin)*bwRim*.35;\n#include <opaque_fragment>');
    s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `person-${kind}`;
  return m;
}

/** What the eye sees of one hole: the blood in the cloth round it, spreading. */
interface Stain {
  hole: Hole;
  soak: number;
  run: number;
  down: THREE.Vector3;
  wet: number;
  t: number;
}
/** A trickle finding its way down the body. */
interface Trickle {
  at: THREE.Vector3;
  normal: THREE.Vector3;
  joint: number;
  left: number;
  r: number;
  t: number;
}

export class PersonView {
  readonly group = new THREE.Group();
  private readonly lods: THREE.SkinnedMesh[][] = [];
  private readonly skeleton: THREE.Skeleton;
  private readonly sh = newSH();
  private readonly shGoal = newSH();
  private stains: Stain[] = [];
  private readonly trickles: Trickle[] = [];
  private readonly geos: THREE.BufferGeometry[][] = [];
  private readonly blood: THREE.BufferAttribute[][] = [];
  private readonly faces: { mesh: THREE.Mesh; joint: number }[] = [];
  private flesh: THREE.MeshStandardMaterial | null = null;
  private seen = -1;
  private bloody = false;
  private paint = 0;
  private readonly mats: THREE.Material[] = [];
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 1.35);
  private readonly u: Shared;
  private lod = -1;
  private first = true;

  constructor(readonly actor: Actor, readonly look: Look, readonly place: Place) {
    const V4 = (): THREE.Vector4[] => Array.from({ length: HOLES }, () => new THREE.Vector4());
    const eye = (n: string): THREE.Vector3 => actor.rig.bind[actor.rig.index.get(n)!]!.clone();
    this.u = { uSH: { value: this.sh }, uS: { value: V4() }, uN: { value: V4() }, uD: { value: V4() }, uH: { value: V4() }, uA: { value: Array.from({ length: HOLES }, () => new THREE.Vector3()) }, uCount: { value: 0 }, uPale: { value: actor.infected ? 1 : 0 }, uEye: { value: [eye('LEye'), eye('REye')] } };
    const mats = { body: material('body', look, this.u), head: material('head', look, this.u), hair: look.tex.hair ? material('hair', look, this.u) : null };
    this.mats.push(mats.body, mats.head, ...(mats.hair ? [mats.hair] : []));
    // One skeleton, whose matrices are written straight from the simulation.
    this.skeleton = new THREE.Skeleton(actor.rig.names.map(() => _bone));
    this.skeleton.computeBoneTexture();
    this.skeleton.update = (): void => undefined;
    for (const parts of look.lods) {
      const list: THREE.SkinnedMesh[] = [], geos: THREE.BufferGeometry[] = [], blood: THREE.BufferAttribute[] = [];
      for (const p of parts) {
        const mt = mats[p.kind];
        // Everyone of a kind shares the shape; the blood on it is their own.
        const own = new THREE.BufferGeometry(), b = new THREE.BufferAttribute(new Uint8Array(p.geo.getAttribute('position').count * 2), 2, true);
        for (const k of Object.keys(p.geo.attributes)) own.setAttribute(k, p.geo.getAttribute(k));
        own.setIndex(p.geo.index);
        own.setAttribute('aBlood', b);
        geos.push(own);
        blood.push(b);
        if (!mt) continue;
        const m = new THREE.SkinnedMesh(own, mt);
        m.userData.part = geos.length - 1;
        m.bindMode = THREE.DetachedBindMode;
        m.bind(this.skeleton, new THREE.Matrix4());
        m.boundingSphere = this.sphere;
        m.castShadow = p.kind !== 'hair';
        m.receiveShadow = true;
        m.matrixAutoUpdate = false;
        m.visible = false;
        list.push(m);
        this.group.add(m);
      }
      this.lods.push(list);
      this.geos.push(geos);
      this.blood.push(blood);
    }
    place.scene.add(this.group);
  }

  /** Down, for a patch of the body as it is now, along its surface in the bind pose; returns how steep it is. */
  private down(joint: number, normal: THREE.Vector3, out: THREE.Vector3): number {
    out.set(0, -1, 0).applyQuaternion(_q.copy(this.actor.rig.q[joint]!).invert());
    out.addScaledVector(normal, -out.dot(normal));
    const l = out.length();
    if (l > 1e-3) out.divideScalar(l);
    return l;
  }
  /** Blood on cloth or skin round a bind-pose spot. */
  soak(at: THREE.Vector3, r: number, much: number): void {
    this.bloody = true;
    this.look.lods.forEach((ps, l) => ps.forEach((p, k) => {
      const b = this.blood[l]![k]!, a = b.array as Uint8Array, reach = Math.max(r, [0.012, 0.022, 0.04][l]!);
      p.grid.near(at, reach, (i, d) => {
        const add = much * (1 - 0.75 * (d / reach) ** 2) * 255;
        a[i * 2] = Math.min(255, a[i * 2]! + add);
        a[i * 2 + 1] = 255;
      });
    }));
    this.dirty = true;
  }
  private dirty = false;
  /** Start a trickle at a hole. */
  trickle(h: Hole): void {
    if (this.trickles.length >= 14) return;
    const s = Math.max(0.006, h.r * 0.8), at = h.rest.clone().add(_v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(s * 2));
    this.trickles.push({ at, normal: h.normal.clone(), joint: h.joint, left: 0.12 + 0.75 * Math.random() * Math.min(1, 0.25 + h.flow * 30), r: 0.006 + Math.min(0.016, h.r * 0.35), t: 0 });
  }
  private flow(dt: number): void {
    for (let k = this.trickles.length - 1; k >= 0; k--) {
      const w = this.trickles[k]!;
      if ((w.t -= dt) > 0) continue;
      w.t = 0.055 + 0.05 * Math.random();
      const steep = this.down(w.joint, w.normal, _d);
      if (steep < 0.12 || w.left <= 0) {
        this.trickles.splice(k, 1);
        continue;
      }
      const step = 0.011;
      w.at.addScaledVector(_d, step);
      w.at.x += (Math.random() - 0.5) * 0.004;
      w.at.z += (Math.random() - 0.5) * 0.004;
      w.left -= step;
      // Back onto the skin, and on with whatever carries it there.
      let best = 9, bi = -1, bk = 0;
      this.look.lods[0]!.forEach((p, i) => p.kind !== 'hair' && p.grid.near(w.at, 0.03, (v, d) => void (d < best && ((best = d), (bi = v), (bk = i)))));
      if (bi < 0) {
        this.trickles.splice(k, 1);
        continue;
      }
      const g = this.geos[0]![bk]!, q = g.getAttribute('position'), n = g.getAttribute('normal'), ji = g.getAttribute('skinIndex'), jw = g.getAttribute('skinWeight');
      w.at.lerp(_v.fromBufferAttribute(q as THREE.BufferAttribute, bi), 0.4);
      w.normal.fromBufferAttribute(n as THREE.BufferAttribute, bi);
      let jb = 0;
      for (let c = 1; c < 4; c++) if (jw.getComponent(bi, c) > jw.getComponent(bi, jb)) jb = c;
      w.joint = ji.getComponent(bi, jb);
      this.soak(w.at, w.r * (0.8 + 0.5 * Math.random()), 0.5);
    }
  }

  /** Something came off: the skin parts along the cut, and both sides get a raw face. */
  cut(c: Cut): void {
    const names = this.actor.rig.names, [x, y] = across(c.n);
    const arrays = (g: THREE.BufferGeometry): { pos: Float32Array; joint: ArrayLike<number>; weight: Float32Array; index: ArrayLike<number> } => ({ pos: g.getAttribute('position').array as Float32Array, joint: g.getAttribute('skinIndex').array, weight: g.getAttribute('skinWeight').array as Float32Array, index: g.index!.array });
    const solid = this.geos[0]!.filter((_, k) => this.look.lods[0]![k]!.kind !== 'hair');
    const r = outline(solid.map(arrays), names, c, x, y);
    this.geos.forEach((gs, l) => gs.forEach((g, k) => {
      const q = splitSkin(arrays(g), names, c), o = new THREE.BufferGeometry();
      for (const n of Object.keys(g.attributes)) o.setAttribute(n, g.getAttribute(n));
      o.setAttribute('skinIndex', new THREE.BufferAttribute(Uint8Array.from(q.joint), 4));
      o.setAttribute('skinWeight', new THREE.BufferAttribute(q.weight, 4));
      o.setIndex(new THREE.BufferAttribute(q.index, 1));
      const old = g;
      gs[k] = o;
      for (const m of this.lods[l]!) if (m.userData.part === k) m.geometry = o;
      this.release(old, l, k, o);
    }));
    this.flesh ??= fleshMaterial(this.sh);
    const face = (side: 1 | -1, joint: string): void => {
      const mesh = new THREE.Mesh(cutFace(c, r, x, y, side), this.flesh!);
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.faces.push({ mesh, joint: names.indexOf(joint) });
    };
    face(1, c.falls < 0 ? 'Head' : jointOfPart(c.holds));
    if (c.falls >= 0) face(-1, jointOfPart(c.falls));
    this.sphere.radius = 60;
    // Everything round the edge is wet.
    for (let i = 0; i < r.length; i++) {
      const w = ((i + 0.5) / r.length) * Math.PI * 2;
      for (const d of c.falls < 0 ? [-0.012, -0.035] : [-0.05, -0.018, 0.018, 0.05]) this.soak(_v.copy(c.at).addScaledVector(x, Math.cos(w) * r[i]!).addScaledVector(y, Math.sin(w) * r[i]!).addScaledVector(c.n, d * (0.6 + 0.8 * Math.random())), 0.02, 0.75 - 6 * Math.abs(d));
    }
  }
  /** Give back what belongs to this person only; the shape itself is shared. */
  private release(g: THREE.BufferGeometry, l: number, k: number, keep: THREE.BufferGeometry | null): void {
    const base = this.look.lods[l]![k]!.geo;
    for (const n of Object.keys(g.attributes)) if (g.getAttribute(n) === base.getAttribute(n) || (keep && g.getAttribute(n) === keep.getAttribute(n))) g.deleteAttribute(n);
    if (g.index === base.index) g.setIndex(null);
    g.dispose();
  }
  clean(): void {
    this.trickles.length = 0;
    for (const s of this.stains) (s.soak = s.hole.r * 1.2), (s.run = 0);
    if (!this.bloody) return;
    this.bloody = false;
    for (const l of this.blood) for (const b of l) ((b.array as Uint8Array).fill(0), (b.needsUpdate = true));
  }
  get stained(): number {
    return this.stains.length;
  }

  update(dt: number, cam: THREE.Vector3, lodK: number): void {
    const { rig } = this.actor, M = this.skeleton.boneMatrices!;
    for (let j = 0; j < rig.q.length; j++) {
      const q = rig.q[j]!, p = rig.p[j]!, b = rig.bind[j]!;
      const x2 = q.x + q.x, y2 = q.y + q.y, z2 = q.z + q.z, xx = q.x * x2, xy = q.x * y2, xz = q.x * z2, yy = q.y * y2, yz = q.y * z2, zz = q.z * z2, wx = q.w * x2, wy = q.w * y2, wz = q.w * z2;
      const o = j * 16;
      const a0 = 1 - yy - zz, a1 = xy + wz, a2 = xz - wy, a4 = xy - wz, a5 = 1 - xx - zz, a6 = yz + wx, a8 = xz + wy, a9 = yz - wx, a10 = 1 - xx - yy;
      M[o] = a0; M[o + 1] = a1; M[o + 2] = a2; M[o + 3] = 0;
      M[o + 4] = a4; M[o + 5] = a5; M[o + 6] = a6; M[o + 7] = 0;
      M[o + 8] = a8; M[o + 9] = a9; M[o + 10] = a10; M[o + 11] = 0;
      M[o + 12] = p.x - (a0 * b.x + a4 * b.y + a8 * b.z);
      M[o + 13] = p.y - (a1 * b.x + a5 * b.y + a9 * b.z);
      M[o + 14] = p.z - (a2 * b.x + a6 * b.y + a10 * b.z);
      M[o + 15] = 1;
    }
    this.skeleton.boneTexture!.needsUpdate = true;
    const c = rig.p[rig.index.get('Spine')!]!;
    this.sphere.center.copy(c);
    const d = c.distanceTo(cam) / lodK, l = d < (this.lod === 0 ? 7.5 : 6.5) ? 0 : d < (this.lod === 1 ? 19 : 17) ? 1 : 2;
    if (l !== this.lod) {
      this.lod = l;
      this.lods.forEach((ms, i) => ms.forEach((m) => (m.visible = i === l)));
    }
    this.place.sample(c, this.shGoal);
    const k = this.first ? 1 : 1 - Math.exp(-dt * 6);
    this.first = false;
    this.sh.forEach((v, i) => v.lerp(this.shGoal[i]!, k));
    this.u.uPale.value += ((this.actor.infected ? 1 : this.actor.cond.gone ? 0.28 : 0) - this.u.uPale.value) * Math.min(1, dt * 0.4);
    for (const f of this.faces) f.mesh.matrix.fromArray(M, f.joint * 16);
    if (this.faces.length) for (const f of this.faces) f.mesh.matrixWorldNeedsUpdate = true;
    this.wounds(dt);
  }
  /** 0 off, 0.4 reduced, 1 all of it. */
  amount = 1;
  private wounds(dt: number): void {
    const T = this.actor.trauma, open = this.amount > 0 ? T.holes.filter((h) => h.kind !== 'stump') : [];
    if (this.seen !== T.version || open.length !== this.stains.length) {
      this.seen = T.version;
      this.stains = open.map((h) => this.stains.find((s) => s.hole === h) ?? { hole: h, soak: h.r * 1.1, run: 0, down: new THREE.Vector3(), wet: 1, t: Math.random() });
    }
    const pump = 0.25 + 0.75 * T.pump;
    this.stains.forEach((s, i) => {
      const h = s.hole, runny = h.dressed ? 0 : h.flow * pump, goal = h.r * 1.35 + Math.min(0.085, 0.01 + Math.sqrt(h.flow) * 0.42) * this.amount;
      s.soak += (goal - s.soak) * (1 - Math.exp(-dt * 0.55));
      if (s.run === 0) s.t = 0.5 + Math.random();
      const steep = this.down(h.joint, h.normal, _d);
      s.down.copy(_d);
      s.run += ((goal * 1.5 * steep) - s.run) * (1 - Math.exp(-dt * 0.3));
      s.wet = runny > 0.0008 ? 1 : Math.max(0, s.wet - dt / 60);
      if (runny > 0.001 && (s.t -= dt * this.amount) < 0) {
        s.t = Math.min(3, 0.012 / runny) * (0.5 + Math.random());
        this.trickle(h);
      }
      this.u.uS.value[i]!.set(h.rest.x, h.rest.y, h.rest.z, h.r);
      this.u.uN.value[i]!.set(h.normal.x, h.normal.y, h.normal.z, s.wet);
      this.u.uD.value[i]!.set(s.down.x, s.down.y, s.down.z, s.run);
      this.u.uH.value[i]!.set(s.soak, h.deep, h.kind === 'slit' ? 1 : 0, (h.id * 0.37) % 1);
      if (h.along) this.u.uA.value[i]!.copy(h.along);
    });
    this.u.uCount.value = this.stains.length;
    if (this.amount > 0) for (const h of T.holes) if (h.kind === 'stump' && !h.dressed && T.pump > 0.1 && Math.random() < dt * 5 * this.amount) this.trickle(h);
    this.flow(dt);
    if (this.dirty && (this.paint -= dt) <= 0) {
      this.paint = 0.09;
      this.dirty = false;
      for (const l of this.blood) for (const b of l) b.needsUpdate = true;
    }
  }
  /** Shader warm-up: every level of detail drawn once. */
  warm(on: boolean): void {
    this.lods.forEach((ms, i) => ms.forEach((m) => (m.visible = on || i === this.lod)));
  }
  dispose(): void {
    this.place.scene.remove(this.group);
    this.skeleton.dispose();
    this.geos.forEach((gs, l) => gs.forEach((g, k) => this.release(g, l, k, null)));
    for (const f of this.faces) f.mesh.geometry.dispose();
    this.flesh?.dispose();
    for (const m of this.mats) m.dispose();
  }
}
const _bone = new THREE.Bone(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _d = new THREE.Vector3();
