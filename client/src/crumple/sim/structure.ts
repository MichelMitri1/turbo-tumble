/**
 * Builds a car's node-and-beam skeleton from its body shape: a lattice of mass nodes through the
 * floor, sills, beltline and roof, braced in every cross-section and to the neighbouring ones,
 * with softer crumple zones ahead of and behind the axles. Each wheel hangs from a hub node on
 * two stiff arm beams (a wishbone) and a coilover beam with bump and droop stops.
 */
import { Vector3 } from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import type { BodyShape } from './shape';
import type { CarSpec } from './specs';

/** Global crash tuning (kept in one place for the physics test). */
export const TUNE = { yieldScale: 0.3, damp: 250, harden: 1.5, sideSoft: 0.75 };

export const enum BeamType {
  Body = 0,
  Arm = 1,
  Spring = 2,
}

export interface NodeDef {
  x: number;
  y: number;
  z: number;
  m: number;
  hub: boolean;
  /** Layer tag for debugging / masses. */
  tag: 'floor' | 'sill' | 'belt' | 'hood' | 'roof' | 'hub';
}

export interface BeamDef {
  a: number;
  b: number;
  k: number;
  c: number;
  /** Force at which the beam starts to bend permanently (N). */
  yieldF: number;
  /** Stretch strain at which it tears (0.6 = +60 %). */
  breakStrain: number;
  /** Force at which it tears regardless of strain (arms). */
  breakF: number;
  type: BeamType;
  /** Coilover: rest length, min / max length (bump & droop stops). */
  L0?: number;
  Lmin?: number;
  Lmax?: number;
}

export interface WheelDef {
  hub: number;
  front: boolean;
  right: boolean;
  arms: [number, number];
  spring: number;
  /** Static coilover length (for anti-roll bars). */
  springStatic: number;
}

export interface Structure {
  nodes: NodeDef[];
  beams: BeamDef[];
  wheels: WheelDef[];
  refs: { front: number[]; rear: number[]; left: number[]; right: number[] };
  hull: number[];
  /** Node near the engine air intake (stalls under water) and driver's head (camera). */
  intake: number;
}

export function buildStructure(spec: CarSpec, shape: BodyShape): Structure {
  const nodes: NodeDef[] = [];
  const beams: BeamDef[] = [];
  const S = spec.strength;
  // Stations: key z's plus fills every ≤ 0.48 m.
  const keys = [shape.zF + 0.04, spec.frontAxle - 0.42, spec.frontAxle, spec.frontAxle + 0.42, spec.rearAxle - 0.42, spec.rearAxle, spec.rearAxle + 0.42, shape.zR - 0.04].sort((a, b) => a - b);
  const zs: number[] = [];
  for (let i = 0; i < keys.length; i++) {
    const z = keys[i]!;
    if (i > 0) {
      const prev = zs[zs.length - 1]!;
      const gap = z - prev;
      if (gap < 0.12) continue;
      const fill = Math.ceil(gap / 0.48) - 1;
      for (let f = 1; f <= fill; f++) zs.push(prev + (gap * f) / (fill + 1));
    }
    zs.push(z);
  }
  const stations: { z: number; ids: number[]; floor: [number, number, number]; belt: [number, number]; cabin: boolean }[] = [];
  const add = (x: number, y: number, z: number, tag: NodeDef['tag']): number => {
    nodes.push({ x, y, z, m: 1, hub: false, tag });
    return nodes.length - 1;
  };
  for (const z of zs) {
    const st = shape.at(z);
    const ids: number[] = [];
    const yF = st.yb + 0.03;
    const fl = add(-st.w * 0.8, yF, z, 'floor');
    const fc = add(0, yF - 0.01, z, 'floor');
    const fr = add(st.w * 0.8, yF, z, 'floor');
    ids.push(fl, fc, fr);
    const ySill = st.yb + (st.belt - st.yb) * 0.45;
    ids.push(add(-st.w * 0.99, ySill, z, 'sill'), add(st.w * 0.99, ySill, z, 'sill'));
    const bl = add(-st.w * 0.96, st.belt, z, 'belt');
    const br = add(st.w * 0.96, st.belt, z, 'belt');
    ids.push(bl, br);
    if (st.cabin) {
      ids.push(add(-st.wTop * 0.94, st.top, z, 'roof'), add(st.wTop * 0.94, st.top, z, 'roof'));
    } else {
      ids.push(add(0, st.top + 0.01, z, 'hood'));
    }
    stations.push({ z, ids, floor: [fl, fc, fr], belt: [bl, br], cabin: st.cabin });
  }
  const zoneOf = (z: number): 'front' | 'rear' | 'mid' => (z < spec.frontAxle + 0.15 ? 'front' : z > spec.rearAxle - 0.15 ? 'rear' : 'mid');
  const bodyBeam = (a: number, b: number) => {
    const A = nodes[a]!;
    const B = nodes[b]!;
    const L = Math.hypot(A.x - B.x, A.y - B.y, A.z - B.z);
    if (L < 0.05) return;
    const zone = zoneOf((A.z + B.z) / 2);
    const roof = A.tag === 'roof' || B.tag === 'roof';
    const floor = A.tag === 'floor' && B.tag === 'floor';
    const k = (floor ? 9e5 : 6.5e5) / Math.max(0.35, L);
    let y: number;
    if (roof) y = 2.6e4;
    else if (zone === 'front') y = floor ? 4.2e4 : 2.4e4;
    else if (zone === 'rear') y = floor ? 3.8e4 : 2.2e4;
    else y = floor ? 1.1e5 : 4.8e4;
    // Cabin cross members (door beams, B-pillar ties) give far more sideways than lengthways.
    if (zone === 'mid' && !roof) y *= 1 - (floor ? 0.5 : TUNE.sideSoft) * (Math.abs(A.x - B.x) / L);
    beams.push({ a, b, k, c: TUNE.damp, yieldF: y * S * TUNE.yieldScale, breakStrain: 0.55, breakF: Infinity, type: BeamType.Body });
  };
  for (let s = 0; s < stations.length; s++) {
    const ids = stations[s]!.ids;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) bodyBeam(ids[i]!, ids[j]!);
    if (s === 0) continue;
    const prev = stations[s - 1]!.ids;
    for (const a of prev)
      for (const b of ids) {
        const A = nodes[a]!;
        const B = nodes[b]!;
        const L = Math.hypot(A.x - B.x, A.y - B.y, A.z - B.z);
        const dz = Math.abs(A.z - B.z);
        if (L < dz * 1.0001 + 0.02 || L < Math.max(1.05, dz * 2.1)) bodyBeam(a, b);
      }
  }
  // Two stations apart along the floor and belt: stiffens long spans against folding.
  for (let s = 2; s < stations.length; s++) {
    const A = stations[s - 2]!;
    const B = stations[s]!;
    for (let k = 0; k < 3; k++) bodyBeam(A.floor[k]!, B.floor[k]!);
    for (let k = 0; k < 2; k++) bodyBeam(A.belt[k]!, B.belt[k]!);
  }

  // Masses: floor heaviest, roof lightest, engine bay loaded.
  const hubMass = 16 + spec.wheelR * 34;
  const bodyMass = spec.mass - hubMass * 4;
  const cabinStart = stations.find((s) => s.cabin)?.z ?? 0;
  const W = nodes.map((n) => {
    let w = n.tag === 'floor' ? 1.7 : n.tag === 'sill' ? 1.1 : n.tag === 'roof' ? 0.45 : 0.85;
    const engineAhead = spec.engineFront > 0.45;
    if (engineAhead ? n.z < cabinStart : n.z > spec.rearAxle - 0.6) w *= 1 + 1.1 * (engineAhead ? spec.engineFront : 1 - spec.engineFront);
    return w;
  });
  const wSum = W.reduce((a, b) => a + b, 0);
  nodes.forEach((n, i) => (n.m = (W[i]! / wSum) * bodyMass));

  // Suspension.
  const stationAt = (z: number) => stations.reduce((best, s) => (Math.abs(s.z - z) < Math.abs(best.z - z) ? s : best), stations[0]!);
  let zCG = 0;
  nodes.forEach((n) => (zCG += n.z * n.m));
  zCG /= bodyMass;
  const wheelbase = spec.rearAxle - spec.frontAxle;
  const frontLoad = (spec.mass * 9.81 * (spec.rearAxle - zCG)) / wheelbase / 2;
  const rearLoad = (spec.mass * 9.81 * (zCG - spec.frontAxle)) / wheelbase / 2;
  const wheels: WheelDef[] = [];
  for (const front of [true, false])
    for (const right of [false, true]) {
      const z = front ? spec.frontAxle : spec.rearAxle;
      const x = (right ? 1 : -1) * spec.track * 0.5;
      const hub = nodes.length;
      nodes.push({ x, y: spec.wheelR, z, m: hubMass, hub: true, tag: 'hub' });
      const sA = stationAt(z - 0.42);
      const sB = stationAt(z + 0.42);
      const sC = stationAt(z);
      const armA = beams.length;
      for (const st of [sA, sB]) {
        const a = st.floor[1];
        const A = nodes[a]!;
        const L = Math.hypot(A.x - x, A.y - spec.wheelR, A.z - z);
        beams.push({ a, b: hub, k: 2.2e6 / Math.max(0.5, L), c: 600, yieldF: 9e4 * S, breakStrain: 0.25, breakF: 1.35e5 * S, type: BeamType.Arm });
      }
      const top = sC.belt[right ? 1 : 0];
      const T = nodes[top]!;
      const Lg = Math.hypot(T.x - x, T.y - spec.wheelR, T.z - z);
      const cosA = Math.abs(T.y - spec.wheelR) / Lg;
      const k = spec.spring[front ? 0 : 1];
      const load = (front ? frontLoad : rearLoad) - hubMass * 9.81;
      const L0 = Lg + load / cosA / k;
      const spring = beams.length;
      beams.push({ a: top, b: hub, k, c: spec.damp[front ? 0 : 1], yieldF: Infinity, breakStrain: 2, breakF: 1.6e5 * S, type: BeamType.Spring, L0, Lmin: Lg - spec.travel, Lmax: Lg + spec.travel * 0.9 });
      wheels.push({ hub, front, right, arms: [armA, armA + 1], spring, springStatic: Lg });
    }

  const fa = stationAt(spec.frontAxle);
  const ra = stationAt(spec.rearAxle);
  const refs = { front: [...fa.floor], rear: [...ra.floor], left: [fa.floor[0], ra.floor[0]], right: [fa.floor[2], ra.floor[2]] };

  // Collision hull: convex hull of the body nodes.
  const pts = nodes.map((n) => new Vector3(n.x, n.y, n.z));
  const idx = new Map<Vector3, number>();
  pts.forEach((p, i) => {
    if (!nodes[i]!.hub) idx.set(p, i);
  });
  const hull = new ConvexHull().setFromPoints(pts.filter((_, i) => !nodes[i]!.hub));
  const tris: number[] = [];
  for (const f of hull.faces) {
    let e = f.edge;
    const loop: number[] = [];
    do {
      loop.push(idx.get(e.head().point)!);
      e = e.next;
    } while (e !== f.edge);
    for (let i = 1; i + 1 < loop.length; i++) tris.push(loop[0]!, loop[i]!, loop[i + 1]!);
  }
  const intake = stations[1]!.ids[stations[1]!.ids.length - 1]!;
  return { nodes, beams, wheels, refs, hull: tris, intake };
}
