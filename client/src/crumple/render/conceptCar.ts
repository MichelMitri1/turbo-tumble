/**
 * The hero car: Khronos "Car Concept" (CC BY 4.0, from a CC0 model by Unity Fan). Loaded once,
 * normalised to car-local axes (x right, y up, −z forward, ground at y = 0, mid-wheelbase at
 * z = 0), wheels split off, and the body shape measured from its vertices so the node lattice
 * fits the panels.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { CarSpec } from '../sim/specs';
import { sampledShape, type Station } from '../sim/shape';
import type { CarModel } from './procCar';

let template: Promise<THREE.Group> | null = null;

export function loadConceptTemplate(renderer: THREE.WebGLRenderer): Promise<THREE.Group> {
  if (template) return template;
  const ktx2 = new KTX2Loader().setTranscoderPath('/assets/crumple/basis/').detectSupport(renderer);
  const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  template = loader.loadAsync('/assets/crumple/concept.glb').then((g) => g.scene);
  return template;
}

/** Float copies of every attribute (meshopt-quantised ints can't take a transform). */
function floatGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) {
    const a = attr as THREE.BufferAttribute;
    const n = a.count;
    const s = a.itemSize;
    const out = new Float32Array(n * s);
    for (let i = 0; i < n; i++) for (let k = 0; k < s; k++) out[i * s + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, s));
  }
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
  for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  return g;
}

export function buildConceptCar(spec: CarSpec, tpl: THREE.Group, paint: string): CarModel {
  const scene = tpl.clone(true);
  scene.updateMatrixWorld(true);
  // Wheels by name.
  const wheelNodes: Record<string, THREE.Object3D> = {};
  scene.traverse((o) => {
    if (/^Wheel(Front|Rear)(L|R)$/.test(o.name)) wheelNodes[o.name] = o;
  });
  const wp = (n: string) => wheelNodes[n]!.getWorldPosition(new THREE.Vector3());
  const fMid = wp('WheelFrontL').add(wp('WheelFrontR')).multiplyScalar(0.5);
  const rMid = wp('WheelRearL').add(wp('WheelRearR')).multiplyScalar(0.5);
  const fwd = fMid.clone().sub(rMid).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  up.sub(fwd.clone().multiplyScalar(up.dot(fwd))).normalize();
  const right = fwd.clone().cross(up).normalize();
  // Rows of the rotation: car-local = R · (world − centre).
  const rot = new THREE.Matrix4().makeBasis(right, up, fwd.clone().negate()).transpose();
  const centre = fMid.clone().add(rMid).multiplyScalar(0.5);
  // Tire radius from the tire mesh bounds.
  let radius = spec.wheelR;
  const tireMesh = wheelNodes['WheelFrontL']!.children.find((c) => (c as THREE.Mesh).isMesh && c.name === '') as THREE.Mesh | undefined;
  if (tireMesh) {
    const b = new THREE.Box3().setFromObject(tireMesh);
    const s = b.getSize(new THREE.Vector3());
    radius = Math.max(s.x, s.y, s.z) / 2;
  }
  const centreLocalY = centre.clone().applyMatrix4(rot).y;
  const toLocal = new THREE.Matrix4().makeTranslation(0, radius, 0).multiply(rot).multiply(new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z));
  void centreLocalY;
  const wheelLocal = (n: string) => wp(n).applyMatrix4(toLocal);
  const fl = wheelLocal('WheelFrontL');
  const fr = wheelLocal('WheelFrontR');
  const rl = wheelLocal('WheelRearL');
  // Measured geometry overrides the spec.
  spec.frontAxle = fl.z;
  spec.rearAxle = rl.z;
  spec.track = Math.abs(fl.x - fr.x) * 0.98;
  spec.wheelR = radius;

  const body = new THREE.Group();
  const wheelsByCorner: THREE.Object3D[] = [new THREE.Group(), new THREE.Group(), new THREE.Group(), new THREE.Group()];
  const cornerOf = (o: THREE.Object3D): number => {
    let p: THREE.Object3D | null = o;
    while (p) {
      const m = /^Wheel(Front|Rear)(L|R)$/.exec(p.name);
      if (m) {
        const local = wheelLocal(p.name);
        return (m[1] === 'Front' ? 0 : 2) + (local.x > 0 ? 1 : 0);
      }
      p = p.parent;
    }
    return -1;
  };
  const paintColor = new THREE.Color(paint);
  const accent = paintColor.clone().multiplyScalar(0.55);
  const matCache = new Map<THREE.Material, THREE.Material>();
  const fixMat = (m: THREE.Material): THREE.Material => {
    let c = matCache.get(m);
    if (c) return c;
    c = m.clone();
    const pm = c as THREE.MeshPhysicalMaterial;
    if (/^Paint 1/.test(m.name)) pm.color.copy(paintColor);
    else if (/^Paint 2/.test(m.name)) pm.color.copy(accent);
    if (/Glass/.test(m.name)) {
      // Transmission is expensive with many cars; a tinted transparent glass reads the same.
      pm.transmission = 0;
      pm.transparent = true;
      pm.opacity = 0.55;
      pm.color.set('#1a2026');
      pm.roughness = 0.02;
      pm.metalness = 0.1;
      pm.depthWrite = false;
    }
    matCache.set(m, c);
    return c;
  };
  const vertsY: number[] = [];
  const allPts: THREE.Vector3[] = [];
  const glassPts: THREE.Vector3[] = [];
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const corner = cornerOf(mesh);
    const geo = floatGeometry(mesh.geometry);
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(fixMat);
    if (corner >= 0) {
      // Wheel parts: relative to the hub, axle along x.
      const hubName = ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR'].find((n) => cornerOf(mesh) === (n.includes('Front') ? 0 : 2) + (wheelLocal(n).x > 0 ? 1 : 0))!;
      const hub = wheelLocal(hubName);
      geo.applyMatrix4(new THREE.Matrix4().makeTranslation(-hub.x, -hub.y, -hub.z).multiply(toLocal).multiply(mesh.matrixWorld));
      const m = new THREE.Mesh(geo, mats.length === 1 ? mats[0]! : mats);
      m.name = /Brake(Pad)/.test(mesh.name) ? 'caliper' : 'wheelpart';
      m.castShadow = true;
      wheelsByCorner[corner]!.add(m);
      return;
    }
    if (mesh.name === 'BodyWindshieldWipers') return; // decimated; hides fine without
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toLocal, mesh.matrixWorld));
    const m = new THREE.Mesh(geo, mats.length === 1 ? mats[0]! : mats);
    m.name = mesh.name;
    body.add(m);
    const pa = geo.attributes.position as THREE.BufferAttribute;
    const glass = mats.some((x) => /Glass/.test(x.name));
    const interior = /^Interior/.test(mesh.name);
    for (let i = 0; i < pa.count; i += 3) {
      const v = new THREE.Vector3(pa.getX(i), pa.getY(i), pa.getZ(i));
      if (!interior) allPts.push(v);
      if (glass) glassPts.push(v);
      vertsY.push(v.y);
    }
  });
  // Body shape from the vertices.
  let zF = Infinity,
    zR = -Infinity;
  for (const v of allPts) {
    zF = Math.min(zF, v.z);
    zR = Math.max(zR, v.z);
  }
  const stations: Station[] = [];
  const pct = (a: number[], q: number) => {
    if (!a.length) return 0;
    a.sort((x, y) => x - y);
    return a[Math.min(a.length - 1, Math.floor(q * (a.length - 1)))]!;
  };
  for (let z = zF + 0.02; z <= zR - 0.02 + 1e-6; z += 0.1) {
    const near = allPts.filter((v) => Math.abs(v.z - z) < 0.06);
    const gl = glassPts.filter((v) => Math.abs(v.z - z) < 0.06);
    const ys = near.map((v) => v.y);
    const yb = Math.max(0.12, pct(ys.slice(), 0.03));
    const top = pct(ys.slice(), 0.995);
    const belt = gl.length > 20 ? Math.max(yb + 0.2, pct(gl.map((v) => v.y), 0.03)) : top - 0.02;
    const w = pct(near.filter((v) => v.y < belt - 0.02).map((v) => Math.abs(v.x)), 0.97);
    const wTop = pct(near.filter((v) => v.y > top - 0.1).map((v) => Math.abs(v.x)), 0.95);
    stations.push({ z, yb, belt: Math.min(belt, top - 0.015), top, w: Math.max(0.3, w), wTop: Math.max(0.2, wTop), cabin: gl.length > 20 && top > belt + 0.12 });
  }
  void vertsY;
  const shape = sampledShape(stations);
  for (const w of wheelsByCorner) w.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).castShadow = true) : null));
  return { body, wheels: wheelsByCorner, shape, head: [0, 0.97, -0.3] };
}
