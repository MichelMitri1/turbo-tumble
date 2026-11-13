/**
 * Procedural car bodies: the side-view / plan-view curves of a ShapeParams lofted into a smooth
 * hull (fine stations × a ring of ~40 points), with wheel arches cut in, and every triangle given
 * a material by where it sits and which way it faces: paint, glass, black trim, headlights,
 * taillights, grille. Plus mirrors, plates, an interior and detailed wheels.
 */
import * as THREE from 'three';
import type { CarSpec } from '../sim/specs';
import { procShape, type BodyShape } from '../sim/shape';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { CarMaterials } from './materials';

export interface CarModel {
  body: THREE.Group;
  /** Wheel template (axle along +x, outer face +x), one per corner (FL, FR, RL, RR). */
  wheels: THREE.Object3D[];
  shape: BodyShape;
  /** Driver's eye point in car-local space. */
  head: [number, number, number];
}

type Tag = 'paint' | 'glass' | 'trim' | 'head' | 'tail' | 'grille' | 'under' | 'chrome';

export function buildProcCar(spec: CarSpec, mats: CarMaterials): CarModel {
  const p = spec.shape!;
  const shape = procShape(p);
  const R = spec.wheelR;
  const archR = R + 0.055;
  const axles = [spec.frontAxle, spec.rearAxle];
  const archY = (z: number): number => {
    let y = -1;
    for (const za of axles) {
      const d = Math.abs(z - za);
      if (d < archR) y = Math.max(y, R + Math.sqrt(archR * archR - d * d));
    }
    return y;
  };
  // Stations: fine, with the arch edges included.
  const zs: number[] = [];
  const step = 0.035;
  const extra: number[] = [];
  for (const za of axles) {
    const st = shape.at(za);
    const dy = st.yb - R;
    if (dy < archR) {
      const half = Math.sqrt(archR * archR - dy * dy);
      extra.push(za - half, za + half);
    }
  }
  for (let z = p.zF; z <= p.zR + 1e-6; z += step) zs.push(z);
  if (zs[zs.length - 1]! < p.zR - 1e-4) zs.push(p.zR);
  for (const e of extra) {
    const i = zs.findIndex((z) => z > e);
    if (i > 0 && Math.abs(zs[i]! - e) > 0.004 && Math.abs(zs[i - 1]! - e) > 0.004) zs.splice(i, 0, e);
  }
  const wheelIn = spec.wheelW + 0.07;
  const ring = (z: number): [number, number][] => {
    const s = shape.at(z);
    const pts: [number, number][] = [];
    const w = s.w;
    const ya = archY(z);
    const arch = ya > s.yb + 0.005;
    const yA = arch ? Math.min(ya, s.belt - 0.05) : s.yb + 0.05;
    const wIn = Math.max(0.2, w - wheelIn);
    pts.push([0, s.yb], [w * 0.55, s.yb]);
    if (arch) pts.push([wIn, s.yb + 0.01], [wIn, yA - 0.01], [w * 0.985, yA]);
    else pts.push([w * 0.86, s.yb], [w * 0.95, s.yb + 0.015], [w * 0.99, yA]);
    const rows = 6;
    for (let r = 1; r <= rows; r++) {
      const t = r / rows;
      const y = yA + (s.belt - 0.02 - yA) * t;
      pts.push([w * (0.99 + 0.012 * Math.sin(Math.PI * t)), y]);
    }
    pts.push([w * 0.975, s.belt], [w * 0.945, s.belt + 0.012]);
    const rr = Math.min(0.07, (s.top - s.belt) * 0.3);
    const g0x = w * 0.925;
    const g0y = s.belt + 0.02;
    const g1x = s.wTop;
    const g1y = s.top - rr;
    for (let r = 0; r <= 4; r++) {
      const t = r / 4;
      // Slight outward curve of the side glass.
      const bow = Math.sin(Math.PI * t) * 0.015;
      pts.push([g0x + (g1x - g0x) * t + bow, g0y + (g1y - g0y) * t]);
    }
    const crown = s.cabin ? 0.028 : 0.022;
    pts.push([s.wTop * 0.93, s.top - rr * 0.12], [s.wTop * 0.72, s.top + crown * 0.55], [s.wTop * 0.4, s.top + crown * 0.88], [0, s.top + crown]);
    return pts;
  };
  const K = ring(0).length; // half ring
  const ringN = 2 * K - 2;
  const pos: number[] = [];
  for (const z of zs) {
    const h = ring(z);
    // Full ring: right side bottom→top, then left side top→bottom (skip duplicated centres).
    for (let j = 0; j < K; j++) pos.push(h[j]![0], h[j]![1], z);
    for (let j = K - 2; j >= 1; j--) pos.push(-h[j]![0], h[j]![1], z);
  }
  const V = (i: number, j: number) => i * ringN + (((j % ringN) + ringN) % ringN);
  const tris: [number, number, number][] = [];
  const band: number[] = []; // half-ring band (h → h+1) per triangle, −1 for caps
  for (let i = 0; i + 1 < zs.length; i++)
    for (let j = 0; j < ringN; j++) {
      const a = V(i, j),
        b = V(i, j + 1),
        c = V(i + 1, j),
        d = V(i + 1, j + 1);
      // Outward winding: ring goes counter-clockwise seen from the front (−z) … check normal later.
      tris.push([a, c, b], [b, c, d]);
      const h0 = j <= K - 1 ? j : 2 * K - 2 - j;
      const h1 = j + 1 <= K - 1 ? j + 1 : 2 * K - 2 - (j + 1);
      const hb = Math.min(h0, h1);
      band.push(hb, hb);
    }
  // End caps (fan to the ring centre).
  const capCentre = (i: number) => {
    let cx = 0,
      cy = 0;
    for (let j = 0; j < ringN; j++) {
      cy += pos[V(i, j) * 3 + 1]!;
    }
    cy /= ringN;
    pos.push(cx, cy, zs[i]!);
    void cx;
    return pos.length / 3 - 1;
  };
  const cf = capCentre(0);
  const cr = capCentre(zs.length - 1);
  const last = zs.length - 1;
  for (let j = 0; j < ringN; j++) {
    tris.push([cf, V(0, j), V(0, j + 1)]);
    tris.push([cr, V(last, j + 1), V(last, j)]);
    band.push(-1, -1);
  }
  // Fix winding: the body centroid must be behind every face.
  const P = (i: number) => new THREE.Vector3(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
  {
    const [a, b, c] = tris[Math.floor(ringN / 4)]!.map(P) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const mid = a.clone().add(b).add(c).divideScalar(3);
    const out = mid.clone().sub(new THREE.Vector3(0, mid.y, mid.z));
    if (n.dot(out) < 0) for (const t of tris) [t[1], t[2]] = [t[2], t[1]];
  }

  // Classify triangles.
  const [c0, c1, c2, c3] = p.cabin;
  // Half-ring bands: 0–1 underside, 1–4 rocker / arch, 4–11 body side, 11–12 belt,
  // 12–17 glasshouse side, 17–18 roof rail, 18–21 top (windshield / roof / rear glass).
  const B_SIDE = 4,
    B_BELT = 11,
    B_GH = 12,
    B_RAIL = 17,
    B_TOP = 18;
  const tagOf = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, hb: number): Tag => {
    const m = a.clone().add(b).add(c).divideScalar(3);
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    const s = shape.at(m.z);
    if (hb < 0) return m.y < s.yb + 0.09 ? 'trim' : 'paint';
    if (hb < 1) return 'under';
    if (hb < B_SIDE) {
      const ya = archY(m.z);
      return ya > 0 && m.y < ya + 0.01 ? 'under' : 'trim';
    }
    if (hb < B_BELT) {
      if (m.y < s.yb + 0.07) return 'trim';
      if ((n.z < -0.5 && m.z < p.zF + 0.3 && m.y < s.yb + 0.1) || (n.z > 0.5 && m.z > p.zR - 0.3 && m.y < s.yb + 0.11)) return 'trim';
      return 'paint';
    }
    if (!s.cabin) {
      if (p.bed !== undefined && m.z > p.bed && hb >= B_GH) return 'trim';
      return 'paint';
    }
    if (hb < B_GH) return 'trim';
    if (hb < B_RAIL) {
      const aStart = c0 + (c1 - c0) * 0.42;
      const inPillar = p.pillars.some((pz) => Math.abs(m.z - pz) < 0.055);
      const cEnd = c3 - (c3 - c2) * 0.45;
      if (m.z > aStart && m.z < cEnd && !inPillar) return 'glass';
      return inPillar ? 'trim' : 'paint';
    }
    if (hb < B_TOP) return 'paint';
    if (m.z > c0 + 0.03 && m.z < c1 - 0.015) return 'glass';
    if (m.z > c2 + 0.02 && m.z < c3 - 0.03) return 'glass';
    return 'paint';
  };
  const groups = new Map<Tag, number[]>();
  for (let ti = 0; ti < tris.length; ti++) {
    const t = tris[ti]!;
    const tag = tagOf(P(t[0]), P(t[1]), P(t[2]), band[ti]!);
    let g = groups.get(tag);
    if (!g) groups.set(tag, (g = []));
    g.push(...t);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const index: number[] = [];
  const matList: THREE.Material[] = [];
  const matFor: Record<Tag, THREE.Material> = {
    paint: mats.paint,
    glass: mats.glass,
    trim: mats.trim,
    head: mats.headlight,
    tail: mats.taillight,
    grille: mats.grille,
    under: mats.under,
    chrome: mats.chrome,
  };
  for (const [tag, idx] of groups) {
    geo.addGroup(index.length, idx.length, matList.length);
    index.push(...idx);
    matList.push(matFor[tag]);
  }
  geo.setIndex(index);
  geo.computeVertexNormals();
  const body = new THREE.Group();
  const hull = new THREE.Mesh(geo, matList);
  hull.name = 'hull';
  body.add(hull);
  // Headliner / inner panels: the same shell drawn from inside, so the cockpit isn't see-through.
  const liner = new THREE.MeshStandardMaterial({ color: '#2a2a2c', roughness: 0.95, side: THREE.BackSide });
  const glassIn = (mats.glass as THREE.Material).clone();
  glassIn.side = THREE.BackSide;
  const inner = new THREE.Mesh(geo, matList.map((m) => (m === mats.glass ? glassIn : liner)));
  inner.name = 'liner';
  body.add(inner);
  const head = addDetails(body, spec, shape, mats);
  const wheels = [0, 1, 2, 3].map(() => buildWheel(spec, mats));
  return { body, wheels, shape, head };
}

function addDetails(body: THREE.Group, spec: CarSpec, shape: BodyShape, mats: CarMaterials): [number, number, number] {
  const p = spec.shape!;
  const [c0, c1] = p.cabin;
  const box = (sx: number, sy: number, sz: number, mat: THREE.Material, x: number, y: number, z: number, name = 'detail') => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    m.position.set(x, y, z);
    m.name = name;
    body.add(m);
    return m;
  };
  // Mirrors on the door corners.
  const zm = c0 + (c1 - c0) * 0.55 + 0.06;
  const sm = shape.at(zm);
  for (const side of [-1, 1]) {
    const arm = box(0.06, 0.03, 0.08, mats.trim, side * (sm.w + 0.02), sm.belt + 0.05, zm + 0.02);
    arm.rotation.y = side * 0.2;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), mats.paint);
    head.scale.set(1.05, 0.72, 0.62);
    head.position.set(side * (sm.w + 0.1), sm.belt + 0.08, zm + 0.04);
    body.add(head);
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), mats.mirror);
    glass.scale.set(1.1, 0.7, 1);
    glass.position.set(side * (sm.w + 0.1), sm.belt + 0.08, zm + 0.04 + 0.047);
    body.add(glass);
  }
  // Door handles.
  for (const z of [c0 + (c1 - c0) * 0.9 + 0.35, ...(p.pillars.length ? [p.pillars[0]! + 0.45] : [])]) {
    const s = shape.at(z);
    if (!s.cabin) continue;
    for (const side of [-1, 1]) box(0.02, 0.025, 0.13, mats.chrome, side * (s.w + 0.006), s.belt - 0.07, z);
  }
  // Light units and grille, set into the nose and tail surfaces.
  const surfaceZ = (x: number, y: number, front: boolean): number => {
    const step = 0.01;
    if (front) {
      for (let z = p.zF; z < p.zF + 0.8; z += step) {
        const s = shape.at(z);
        if (s.w * 0.985 >= Math.abs(x) && y <= Math.max(s.belt, s.top) && y >= s.yb) return z;
      }
      return p.zF;
    }
    for (let z = p.zR; z > p.zR - 0.8; z -= step) {
      const s = shape.at(z);
      if (s.w * 0.985 >= Math.abs(x) && y <= Math.max(s.belt, s.top) && y >= s.yb) return z;
    }
    return p.zR;
  };
  const unit = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, yaw: number, r = 0.03) => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, h / 2 - 0.002, w / 2 - 0.002)), mat);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    body.add(m);
    return m;
  };
  const nose = shape.at(p.zF + 0.35);
  const yHead = nose.belt - Math.min(0.1, (nose.belt - nose.yb) * 0.3);
  const hw = Math.min(0.34, nose.w * 0.36);
  for (const side of [-1, 1]) {
    const x = side * (nose.w * 0.64);
    const z = surfaceZ(x, yHead, true);
    const yaw = -side * 0.32;
    unit(hw + 0.03, 0.13, 0.1, mats.trim, x, yHead, z + 0.035, yaw, 0.04);
    unit(hw, 0.1, 0.06, mats.headlight, x - side * 0.005, yHead, z + 0.012, yaw, 0.035);
    const refl = unit(hw * 0.32, 0.06, 0.03, mats.chrome, x + side * hw * 0.18, yHead, z - 0.012, yaw, 0.02);
    refl.name = 'detail';
  }
  // Grille + lower intake.
  const yG = nose.yb + (nose.belt - nose.yb) * 0.52;
  const zG = surfaceZ(0, yG, true);
  unit(nose.w * 0.62, (nose.belt - nose.yb) * 0.3, 0.06, mats.grille, 0, yG, zG + 0.02, 0, 0.03);
  const yI = nose.yb + 0.09;
  unit(nose.w * 1.1, 0.07, 0.05, mats.grille, 0, yI, surfaceZ(0, yI, true) + 0.018, 0, 0.025);
  // Tail-light bar.
  const tail = shape.at(p.zR - 0.3);
  const yT = tail.belt - Math.min(0.1, (tail.belt - tail.yb) * 0.25);
  for (const side of [-1, 1]) {
    const x = side * tail.w * 0.62;
    const z = surfaceZ(x, yT, false);
    unit(tail.w * 0.5, 0.11, 0.06, mats.taillight, x, yT, z - 0.015, side * 0.22, 0.03);
  }
  unit(tail.w * 0.7, 0.035, 0.04, mats.taillight, 0, yT, surfaceZ(0, yT, false) - 0.012, 0, 0.012);

  // Number plates.
  const sf = shape.at(p.zF + 0.01);
  const sr = shape.at(p.zR - 0.01);
  box(0.42, 0.11, 0.01, mats.plate, 0, sf.yb + 0.13, p.zF - 0.004, 'plate');
  box(0.42, 0.11, 0.01, mats.plate, 0, sr.yb + 0.2, p.zR + 0.004, 'plate');
  // Exhaust.
  const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 12), mats.chrome);
  ex.rotation.x = Math.PI / 2;
  ex.position.set(spec.track * 0.3, shape.at(p.zR).yb + 0.06, p.zR - 0.05);
  body.add(ex);
  // Interior seen through the glass: dash, seats, wheel.
  const dashZ = c0 + (c1 - c0) * 0.35 + 0.08;
  const seatZ0 = dashZ + 0.95;
  const sd = shape.at(dashZ);
  if (sd.cabin || shape.at(dashZ + 0.3).cabin) {
    const s = shape.at(dashZ + 0.25);
    // Dash: from the windshield base back to the wheel, its top just above the cowl.
    const dz0 = c0 - 0.15,
      dz1 = dashZ + 0.3;
    box(s.w * 1.8, 0.24, dz1 - dz0, mats.interior, 0, s.belt - 0.04, (dz0 + dz1) / 2, 'interior');
    const seatZ = dashZ + 0.95;
    const ss = shape.at(seatZ);
    for (const side of [-1, 1]) {
      box(0.48, 0.12, 0.5, mats.seat, side * ss.w * 0.45, ss.yb + 0.32, seatZ, 'interior');
      const back = box(0.46, 0.62, 0.11, mats.seat, side * ss.w * 0.45, ss.yb + 0.66, seatZ + 0.28, 'interior');
      back.rotation.x = -0.18;
    }
    if (p.pillars.length && shape.at(seatZ + 0.85).cabin) {
      const rs = shape.at(seatZ + 0.85);
      box(rs.w * 1.5, 0.12, 0.48, mats.seat, 0, rs.yb + 0.34, seatZ + 0.85, 'interior');
      box(rs.w * 1.5, 0.55, 0.11, mats.seat, 0, rs.yb + 0.66, seatZ + 1.1, 'interior');
    }
    const sw = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 8, 24), mats.trim);
    sw.position.set(-ss.w * 0.45, s.belt + 0.06, dashZ + 0.42);
    sw.rotation.x = -0.45;
    sw.name = 'interior';
    body.add(sw);
    // Floor / door cards so the inside isn't see-through.
    box(ss.w * 1.9, 0.02, (c1 - c0) + 1.6, mats.interior, 0, ss.yb + 0.14, dashZ + 0.8, 'interior');
  }
  const hs = shape.at(seatZ0 + 0.12);
  return [-hs.w * 0.45, Math.min(hs.yb + 1.12, hs.top - 0.14), seatZ0 + 0.12];
}

/** A wheel: tire (profiled lathe), alloy rim (style by spec), brake disc and caliper. Axle +x. */
export function buildWheel(spec: CarSpec, mats: CarMaterials): THREE.Object3D {
  const R = spec.wheelR;
  const W = spec.wheelW;
  const rimR = R * (spec.id === 'ridgeback' ? 0.58 : 0.66);
  const g = new THREE.Group();
  // Tire profile (x = radius, y = axial), lathe around y then rotate to x.
  const prof: THREE.Vector2[] = [];
  const hw = W / 2;
  const segs = 14;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = -Math.PI / 2 + Math.PI * t;
    const y = Math.sin(a) * hw;
    // Square-ish shoulder.
    const r = rimR + (R - rimR) * Math.pow(Math.cos(a), 0.28);
    prof.push(new THREE.Vector2(Math.max(rimR, r), y));
  }
  const tireGeo = new THREE.LatheGeometry(prof, 48);
  tireGeo.rotateZ(-Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, mats.tire);
  g.add(tire);
  // Rim: barrel + face with spokes.
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR, W * 0.92, 32, 1, true), mats.rimInner);
  barrel.rotation.z = Math.PI / 2;
  g.add(barrel);
  const face = new THREE.Group();
  face.position.x = W * 0.36;
  g.add(face);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.97, R * 0.025, 8, 40), mats.rim);
  lip.rotation.y = Math.PI / 2;
  face.add(lip);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.22, rimR * 0.26, 0.05, 20), mats.rim);
  hub.rotation.z = Math.PI / 2;
  face.add(hub);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.1, rimR * 0.1, 0.06, 16), mats.chrome);
  cap.rotation.z = Math.PI / 2;
  cap.position.x = 0.012;
  face.add(cap);
  const style = spec.rimStyle;
  const spokes = [5, 10, 6, 5, 8][style] ?? 5;
  const spokeW = [0.2, 0.08, 0.13, 0.11, 0.18][style] ?? 0.15;
  const twin = style === 3;
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    for (const off of twin ? [-0.09, 0.09] : [0]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.035, rimR * 0.78, rimR * spokeW), mats.rim);
      sp.position.set(-0.005, Math.cos(a + off) * rimR * 0.57, Math.sin(a + off) * rimR * 0.57);
      sp.rotation.x = -(a + off);
      face.add(sp);
    }
  }
  if (style === 4) {
    // Steel-look disc for trucks.
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.85, rimR * 0.85, 0.02, 32), mats.rim);
    disc.rotation.z = Math.PI / 2;
    disc.position.x = -0.02;
    face.add(disc);
  }
  // Brakes.
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.82, rimR * 0.82, 0.028, 32), mats.disc);
  disc.rotation.z = Math.PI / 2;
  disc.position.x = -W * 0.05;
  g.add(disc);
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.07, rimR * 0.45, rimR * 0.3), mats.caliper);
  caliper.position.set(-W * 0.02, rimR * 0.62, 0);
  caliper.name = 'caliper';
  g.add(caliper);
  return g;
}
