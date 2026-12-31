/** A location on screen: baked building, live sun and skylight, sky, shafts of light, props, and light probes for whatever moves. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { LightProbeGenerator } from 'three/examples/jsm/lights/LightProbeGenerator.js';
import type { LevelData, Prop, PropDef } from '../sim/level';
import type { Sim } from '../sim/sim';
import type { Gfx } from './gfx';
import { picture, send } from './tex';
import { bakedPatch, LIT, newSH, noise, probedPatch } from './surface';

export const ASSETS = '/assets/bloodwork/';
const L = `${ASSETS}level/`;
export interface Rig3 {
  sun: { dir: [number, number, number]; color: [number, number, number]; power: number };
  key: { at: [number, number, number]; color: [number, number, number]; power: number } | null;
  glass: [number, number, number];
  glassPower: number;
  exposure: number;
  indoor: boolean;
  fog: [number, number, number, number];
  /** Strength of the lamps (baked for the building, added to the light that moving things receive). */
  lamp?: number;
  dark?: boolean;
}
export interface PlaceData extends LevelData {
  rig: Rig3;
  light: number;
  night?: { rig: Rig3; light: number };
}
interface MatDef {
  tint: [number, number, number];
  scale: number;
  rough: number;
  metal: number;
  tex: string | null;
}
const gltf = new GLTFLoader();
const once = <T>(m: Map<string, Promise<T>>, k: string, f: () => Promise<T>): Promise<T> => m.get(k) ?? (m.set(k, f()), m.get(k)!);
const jsons = new Map<string, Promise<unknown>>(), images = new Map<string, Promise<THREE.Texture>>(), scenes = new Map<string, Promise<THREE.Group>>();
export const json = <T>(f: string): Promise<T> => once(jsons, f, async () => (await fetch(f)).json()) as Promise<T>;
/** (glTF puts v = 0 at the top of the picture, so nothing is flipped except the sky, which has its own mapping.) */
const image = (f: string, srgb: boolean, flip = false): Promise<THREE.Texture> =>
  once(images, f, async () => {
    const t = await picture(f, srgb, flip);
    t.anisotropy = 8;
    return t;
  });
export const model = (f: string): Promise<THREE.Group> => once(scenes, f, async () => (await gltf.loadAsync(f)).scene);

async function surface(name: string, defs: Record<string, MatDef>): Promise<THREE.MeshStandardMaterial> {
  const d = defs[name]!;
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(...d.tint), roughness: d.rough, metalness: d.metal });
  m.name = name;
  if (d.tex) {
    const [a, n, r] = await Promise.all([image(`${L}tex/${d.tex}-d.webp`, true), image(`${L}tex/${d.tex}-n.webp`, false), image(`${L}tex/${d.tex}-a.webp`, false)]);
    m.map = a;
    m.normalMap = n;
    m.roughnessMap = r;
    m.aoMap = r;
  } else if (name === 'signs') m.map = await image(`${L}signs.webp`, true);
  return m;
}

export class Place {
  readonly scene = new THREE.Scene();
  readonly sun: THREE.DirectionalLight;
  readonly key: THREE.SpotLight | null;
  readonly statics = new THREE.Group();
  /** Drawn after the solid world, with its depth at hand. */
  readonly air = new THREE.Scene();
  private beams: THREE.Mesh | null = null;
  private probes: { at: THREE.Vector3; sh: THREE.Vector3[] }[] = [];
  private kinds = new Map<string, { mesh: THREE.InstancedMesh[]; sh: THREE.Vector3[] }>();
  private env: THREE.WebGLRenderTarget | null = null;
  private own: { dispose(): void }[] = [];

  private constructor(readonly data: PlaceData, readonly gfx: Gfx) {
    const r = data.rig;
    this.sun = new THREE.DirectionalLight(new THREE.Color(...r.sun.color), r.sun.power);
    const [lo, hi] = data.marks.bounds as unknown as [number[], number[]];
    const mid = new THREE.Vector3((lo[0]! + hi[0]!) / 2, 1.5, (lo[2]! + hi[2]!) / 2);
    this.sun.position.copy(mid).addScaledVector(new THREE.Vector3(...r.sun.dir), 40);
    this.sun.target.position.copy(mid);
    this.scene.add(this.sun, this.sun.target);
    this.sun.castShadow = true;
    const s = this.sun.shadow, w = Math.hypot(hi[0]! - lo[0]!, hi[2]! - lo[2]!) / 2 + 0.5;
    Object.assign(s.camera, { left: -w, right: w, top: w * 0.72, bottom: -w * 0.72, near: 5, far: 75 });
    s.bias = -0.0004;
    s.normalBias = 0.03;
    s.radius = 2;
    this.key = null;
    if (r.key) {
      const k = (this.key = new THREE.SpotLight(new THREE.Color(...r.key.color), r.key.power / Math.PI, 24, 1.28, 1, 2));
      k.position.set(...r.key.at);
      k.target.position.set(r.key.at[0], 0, r.key.at[2] + 0.01);
      k.castShadow = true;
      k.shadow.mapSize.set(1024, 1024);
      k.shadow.camera.near = 1.5;
      k.shadow.bias = -0.002;
      k.shadow.radius = 5;
      this.scene.add(k, k.target);
    }
    this.scene.fog = new THREE.FogExp2(new THREE.Color(r.fog[0], r.fog[1], r.fog[2]), r.fog[3]);
    this.scene.background = new THREE.Color(r.fog[0], r.fog[1], r.fog[2]);
    this.scene.add(this.statics);
  }

  static async load(id: string, gfx: Gfx, onStep: (k: number) => void, dark = false): Promise<{ place: Place; kinds: Record<string, PropDef> }> {
    const [day, defs, kinds] = await Promise.all([json<PlaceData>(`${L}${id}.json`), json<Record<string, MatDef>>(`${L}materials.json`), json<Record<string, PropDef>>(`${L}props.json`)]);
    const n = dark ? day.night : undefined, data: PlaceData = n ? { ...day, light: n.light, rig: n.rig } : day;
    onStep(0.1);
    const p = new Place(data, gfx);
    const [building, props, lm] = await Promise.all([model(`${L}${id}.glb`), model(`${L}props.glb`), image(`${L}${id}-${n ? 'night' : 'light'}.webp`, true)]);
    onStep(0.5);
    lm.channel = 1;
    lm.wrapS = lm.wrapT = THREE.ClampToEdgeWrapping;
    lm.anisotropy = 1;
    const r = data.rig;
    const jobs: Promise<void>[] = [];
    building.updateMatrixWorld(true);
    building.traverse((o) => {
      const g = o as THREE.Mesh;
      if (!g.isMesh) return;
      const name = (g.material as THREE.Material).name.replace(/^x_/, '');
      const mesh = new THREE.Mesh(g.geometry);
      mesh.applyMatrix4(g.matrixWorld);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      p.statics.add(mesh);
      if (name === 'glass' || name === 'lamp') {
        const c = name === 'lamp' ? new THREE.Color(1, 0.72, 0.4).multiplyScalar(9) : new THREE.Color(...r.glass).multiplyScalar(r.glassPower);
        const b = new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, fog: false });
        if (name === 'glass')
          b.onBeforeCompile = (s) => {
            // Old panes: each a slightly different grey, soot gathered in the corners.
            s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvW = (modelMatrix*vec4(transformed,1.)).xyz;');
            s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW;${noise}`).replace('#include <map_fragment>', 'vec3 cell = floor(vec3(vW.x*1.58+.05, vW.y*1.72, vW.z*1.6)); diffuseColor.rgb *= (.72+.34*bwH(cell))*(.62+.55*bwN(vW*2.3))*(.82+.3*bwN(vW*11.));');
          };
        mesh.material = b;
        p.own.push(b);
        return;
      }
      mesh.castShadow = mesh.receiveShadow = true;
      jobs.push(
        surface(name, defs).then((m) => {
          m.lightMap = lm;
          m.lightMapIntensity = (data.light ?? 1) * Math.PI;
          m.side = r.indoor ? THREE.DoubleSide : THREE.FrontSide;
          m.shadowSide = THREE.DoubleSide;
          bakedPatch(m);
          mesh.material = m;
          p.own.push(m);
        }),
      );
    });
    // Props: instanced per kind and material.
    props.updateMatrixWorld(true);
    const byKind = new Map<string, THREE.Mesh[]>();
    for (const c of props.children) c.traverse((o) => (o as THREE.Mesh).isMesh && byKind.set(c.name, [...(byKind.get(c.name) ?? []), o as THREE.Mesh]));
    for (const [kind, parts] of byKind) {
      const sh = newSH();
      const e = { mesh: [] as THREE.InstancedMesh[], sh };
      p.kinds.set(kind, e);
      for (const g of parts)
        jobs.push(
          surface((g.material as THREE.Material).name.replace(/^x_/, ''), defs).then((m) => {
            probedPatch(m, sh);
            const im = new THREE.InstancedMesh(g.geometry, m, MAX_PROPS);
            im.castShadow = im.receiveShadow = true;
            im.frustumCulled = false;
            im.count = 0;
            e.mesh.push(im);
            p.scene.add(im);
            p.own.push(m, im);
          }),
        );
    }
    await Promise.all(jobs);
    onStep(0.7);
    const maps = new Set<THREE.Texture>([lm]);
    p.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      for (const t of [m?.map, m?.normalMap, m?.roughnessMap]) if (t) maps.add(t);
    });
    await send(maps, gfx.renderer);
    onStep(0.8);
    if (!r.indoor) await p.sky();
    p.shafts();
    p.setQuality();
    await p.light();
    onStep(1);
    return { place: p, kinds };
  }

  private async sky(): Promise<void> {
    const t = await image(`${L}sky.webp`, true, true);
    t.wrapT = THREE.ClampToEdgeWrapping;
    const d = this.data.rig.sun.dir;
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { t: { value: t }, uSun: { value: new THREE.Vector3(...d) }, uDark: { value: this.data.rig.dark ? 1 : 0 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 vD; uniform sampler2D t; uniform vec3 uSun; uniform float uDark;${noise} void main(){ vec3 d = normalize(vD); float u = fract((atan(d.x,d.z)-atan(uSun.x,uSun.z))/6.2831853+${SUN_U}); float v = clamp((asin(clamp(d.y,-1.,1.))/3.14159265+.5-(1.-${SKY_V}))/${SKY_V},.002,1.);
        vec3 c = textureGrad(t, vec2(u,v), dFdx(vec2(d.x,v)), dFdy(vec2(d.x,v))).rgb; float s = max(dot(d,uSun),0.);
        if (uDark > .5) {
          // A clear night over a lit town: thin cloud, a few stars, the moon.
          float g = dot(c,vec3(.3,.5,.2)), up = clamp(d.y,0.,1.); vec3 q = floor(d*170.), h = fract(d*170.)-.5;
          c = mix(vec3(.040,.040,.052), vec3(.006,.011,.026), smoothstep(0.,.5,up)) + vec3(.030,.040,.062)*smoothstep(.2,.9,g)*(.35+s*1.4);
          c += vec3(.8,.9,1.)*step(.9965,bwH(q))*smoothstep(.32,.05,length(h))*(.15+.6*bwH(q+7.))*smoothstep(.06,.4,up)*(1.-smoothstep(.3,.8,g));
          c += vec3(.75,.85,1.)*(smoothstep(.99988,.99992,s)*1.6+pow(s,700.)*.16+pow(s,40.)*.022);
        } else { c = c*c*.8+c*.75; c += vec3(1.,.72,.42)*(pow(s,900.)*22.+pow(s,24.)*.25); }
        gl_FragColor = vec4(c,1.); }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), m);
    dome.frustumCulled = false;
    dome.renderOrder = -10;
    this.scene.add(dome);
    this.own.push(m, dome.geometry);
  }

  /**
   * Dusty air in the sun: one leaning box of light per window, following the real sun direction. The picture's depth
   * cuts each line of sight where it meets something solid, so people and pumps stand in the light, not behind it.
   */
  private shafts(): void {
    const b = this.data.marks.beams ?? [];
    if (!b.length) return;
    const d = new THREE.Vector3(...this.data.rig.sun.dir).negate(), len = Math.min(13, (b[0]![1]! + 3.9) / -d.y), H = 3.86, W = 0.98;
    const pos: number[] = [], at: number[] = [], ix: number[] = [];
    for (const [x, y, z] of b) {
      const o = pos.length / 3, z0 = z! - 0.3;
      for (const l of [0, len]) for (const h of [0, H]) for (const w of [-W, W]) pos.push(x! + w + d.x * l, y! + h + d.y * l, z0 + d.z * l), at.push(x!, y!, z0);
      for (const f of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) ix.push(o + f[0]!, o + f[1]!, o + f[2]!, o + f[0]!, o + f[2]!, o + f[3]!);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('at', new THREE.Float32BufferAttribute(at, 3));
    g.setIndex(ix);
    const m = new THREE.ShaderMaterial({
      // (Seen from inside as well: the far sides are drawn, whichever way they are wound.)
      transparent: true, depthWrite: false, depthTest: false, side: THREE.BackSide, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, tDepth: { value: null }, uInv: { value: null }, uPx: { value: new THREE.Vector2() }, uD: { value: d }, uL: { value: len }, uCol: { value: this.data.rig.dark ? new THREE.Vector3(0.5, 0.68, 1).multiplyScalar(0.0035) : new THREE.Vector3(1, 0.74, 0.47).multiplyScalar(0.05) } },
      vertexShader: 'attribute vec3 at; varying vec3 vW, vO; void main(){ vW = position; vO = at; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 vW, vO; uniform float uT, uL; uniform highp sampler2D tDepth; uniform mat4 uInv; uniform vec2 uPx; uniform vec3 uD, uCol;${noise}
        vec3 lean(vec3 p){ float l = p.z/uD.z; return vec3(p.x-uD.x*l, p.y-uD.y*l, l); }
        void main(){ vec2 uv = gl_FragCoord.xy*uPx; vec4 q = uInv*vec4(uv*2.-1., texture2D(tDepth,uv).r*2.-1., 1.); float far = length(q.xyz/q.w); vec3 r = normalize(vW-cameraPosition);
          vec3 o = lean(cameraPosition-vO), k = lean(r); k += vec3(lessThan(abs(k),vec3(1e-5)))*1e-5; vec3 lo = vec3(-${W}, 0., 0.), hi = vec3(${W}, ${H}, uL), a = (lo-o)/k, b = (hi-o)/k, n = min(a,b), f = max(a,b);
          float t0 = max(max(n.x,n.y),max(n.z,0.)), t1 = min(min(f.x,f.y),min(f.z,far)); if (t1 <= t0) discard; float s = 0., dt = (t1-t0)/8., j = fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
          for (int i=0;i<8;i++){ float t = t0+(float(i)+j)*dt; vec3 c = o+k*t, w = cameraPosition+r*t; float top = 2.9+sqrt(max(0.,.92-c.x*c.x)); float e = smoothstep(.98,.5,abs(c.x))*smoothstep(0.,.25,c.y)*smoothstep(top,top-.6,c.y)*smoothstep(0.,.4,c.z);
            s += e*(1.-.8*c.z/uL)*(.35+bwN(w*1.3+vec3(uT*.05,uT*.02,0.))*.75+bwN(w*4.1-vec3(0.,uT*.06,uT*.03))*.45)*smoothstep(-.05,.5,w.y)*smoothstep(.2,3.5,t); }
          gl_FragColor = vec4(uCol*min(s*dt,5.), 1.); }`,
    });
    this.beams = new THREE.Mesh(g, m);
    this.beams.frustumCulled = false;
    this.air.add(this.beams);
    this.own.push(g, m);
  }

  setQuality(): void {
    const p = this.gfx.preset;
    const s = this.sun.shadow;
    if (s.mapSize.x !== p.shadow) {
      s.mapSize.set(p.shadow, Math.round(p.shadow * 0.72));
      s.map?.dispose();
      (s as { map: unknown }).map = null;
    }
    if (this.key) this.key.castShadow = p.key;
    if (this.beams) this.beams.visible = p.beams;
  }

  /** Take the light of the finished room from a few dozen places, once: reflections and probes. */
  private async light(): Promise<void> {
    const r = this.gfx.renderer, hide = [this.beams, ...[...this.kinds.values()].flatMap((k) => k.mesh)];
    const vis = hide.map((h) => h?.visible);
    hide.forEach((h) => h && (h.visible = false));
    const [lo, hi] = this.data.marks.bounds as unknown as [number[], number[]];
    const big = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: false }), cam = new THREE.CubeCamera(0.05, 120, big);
    cam.position.set((lo[0]! + hi[0]!) / 2, 2.1, (lo[2]! + hi[2]!) / 2 + 0.6);
    LIT.env.value = 1;
    cam.update(r, this.scene);
    const pm = new THREE.PMREMGenerator(r);
    this.env = pm.fromCubemap(big.texture);
    pm.dispose();
    this.scene.environment = this.env.texture;
    const avg = async (rt: THREE.WebGLCubeRenderTarget): Promise<THREE.Vector3[]> => (await LightProbeGenerator.fromCubeRenderTarget(r, rt)).sh.coefficients;
    const c0 = await avg(big);
    LIT.env.value = Math.max(0.02, (c0[0]!.x * 0.2126 + c0[0]!.y * 0.7152 + c0[0]!.z * 0.0722) * 0.886);
    big.dispose();
    const small = new THREE.WebGLCubeRenderTarget(24, { type: THREE.HalfFloatType, generateMipmaps: false }), sc = new THREE.CubeCamera(0.05, 120, small);
    const auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    for (const q of this.data.marks.probes ?? []) {
      sc.position.set(...q);
      sc.updateMatrixWorld();
      sc.update(r, this.scene);
      this.probes.push({ at: new THREE.Vector3(...q), sh: await avg(small) });
    }
    r.shadowMap.autoUpdate = auto;
    small.dispose();
    hide.forEach((h, i) => h && (h.visible = vis[i]!));
  }
  /** Light arriving at a spot: a distance-weighted blend of the nearest probes (floors count as far away). */
  sample(at: THREE.Vector3, out: THREE.Vector3[]): void {
    let sum = 0;
    for (const v of out) v.set(0, 0, 0);
    for (const p of this.probes) {
      const d2 = (p.at.x - at.x) ** 2 + (p.at.z - at.z) ** 2 + 5 * (p.at.y - at.y) ** 2, w = 1 / (d2 * d2 + 0.4);
      sum += w;
      p.sh.forEach((c, i) => out[i]!.addScaledVector(c, w));
    }
    for (const v of out) v.divideScalar(sum || 1);
    // The lamps themselves are too small for the probes to see: add the nearest ones as they would shine there.
    const P = this.data.rig.lamp ?? 0;
    for (const l of this.data.marks.lamps ?? []) {
      const x = l[0]! - at.x, y = l[1]! - 0.07 - at.y, z = l[2]! - at.z, d2 = x * x + y * y + z * z;
      if (y < 0.1 || d2 > 90) continue;
      const d = Math.sqrt(d2), k = ((P / (4 * Math.PI * d2)) * THREE.MathUtils.smoothstep(y / d, 0.2, 0.55) * (1 - d2 / 90));
      _v.set(k, k * 0.72, k * 0.42);
      THREE.SphericalHarmonics3.getBasisAt(_d.set(x / d, y / d, z / d), _sh as unknown as number[]);
      for (let i = 0; i < 9; i++) out[i]!.addScaledVector(_v, _sh[i]!);
    }
  }

  update(sim: Sim, dt: number): void {
    if (this.beams) (this.beams.material as THREE.ShaderMaterial).uniforms.uT!.value += dt;
    const n = new Map<string, number>();
    for (const p of sim.level.props) {
      const k = this.kinds.get(p.kind);
      if (!k) continue;
      const i = n.get(p.kind) ?? 0;
      if (i >= MAX_PROPS) continue;
      n.set(p.kind, i + 1);
      sim.propPose(p, _p, _q);
      _m.compose(_p, _q, _one);
      for (const m of k.mesh) m.setMatrixAt(i, _m);
      if (i === 0) _first.set(p.kind, _p.clone());
    }
    for (const [kind, k] of this.kinds) {
      const c = n.get(kind) ?? 0;
      for (const m of k.mesh) {
        m.count = c;
        m.instanceMatrix.needsUpdate = true;
      }
      const f = _first.get(kind);
      if (f && c) this.sample(f, k.sh);
    }
  }
  warm(): void {
    for (const k of this.kinds.values()) for (const m of k.mesh) m.count = Math.max(1, m.count);
  }
  dispose(): void {
    for (const o of this.own) o.dispose();
    this.env?.dispose();
    this.sun.shadow.map?.dispose();
    this.key?.shadow.map?.dispose();
    this.scene.clear();
  }
}
const MAX_PROPS = 48;
/** Where the sun sits in the sky picture (fraction of its width) and how much of the full sphere it covers. */
const SUN_U = '0.595', SKY_V = '0.57617';
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _sh = new Array<number>(9).fill(0);
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1), _first = new Map<string, THREE.Vector3>();
export type { Prop };
