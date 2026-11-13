import {
  AdditiveBlending,
  BoxGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import type { LauncherDefinition } from '@shared/types/track';
import type { BuildContext } from '../BuildContext';

/**
 * Launchers (cannons, airlock guns, toy rockets, geysers, springs, light beams, lifts, ski
 * lifts, elevator cages) and levitation fields. The flight is the same arc the simulation
 * flies (along the road's line, `apex` above it), shown by a trail of glowing beads, with a
 * landing pad at the far end.
 */
const UP = new Vector3(0, 1, 0);

/** The arc a launcher carries karts on (same shape as KartSimulation.ride). */
function arcPoint(ctx: BuildContext, l: LauncherDefinition, u: number, out = new Vector3()): Vector3 {
  const slow = l.kind === 'lift' || l.kind === 'skilift' || l.kind === 'elevator' || l.kind === 'beam';
  const h = slow ? l.apex * Math.sin(Math.PI * Math.min(1, u * 1.15)) : l.apex * 4 * u * (1 - u);
  const f = ctx.path.frameAtSplineDistance(ctx.path.startDistance + l.distance + l.length * u);
  return out.copy(f.position).addScaledVector(UP, 1.6 + h);
}

const iron = (): MeshStandardMaterial => new MeshStandardMaterial({ color: '#2a2a30', metalness: 0.8, roughness: 0.35 });
const glow = (c: string, o = 0.5): MeshBasicMaterial => new MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });

export function buildLaunchers(ctx: BuildContext): void {
  const list = ctx.def.launchers ?? [];
  list.forEach((l, i) => buildOne(ctx, l, i));
  buildZones(ctx);
}

function buildOne(ctx: BuildContext, l: LauncherDefinition, index: number): void {
  const g = new Group();
  g.name = `launcher:${l.kind}:${index}`;
  const start = ctx.path.frameAtSplineDistance(ctx.path.startDistance + l.distance);
  const end = ctx.path.frameAtSplineDistance(ctx.path.startDistance + l.distance + l.length);
  const pts: Vector3[] = [];
  const N = Math.max(12, Math.round(l.length / 4));
  for (let k = 0; k <= N; k++) pts.push(arcPoint(ctx, l, k / N));
  const curve = new CatmullRomCurve3(pts);
  const accent = { cannon: '#ffb03a', airlock: '#7af0ff', rocket: '#ff5a5a', geyser: '#9ae8ff', spring: '#ffe04a', beam: '#c890ff', lift: '#8affc8', skilift: '#ff6a4a', elevator: '#ffc860' }[l.kind];

  // The flight path: glowing beads (or a full tube for the slow carriers).
  const slow = l.kind === 'lift' || l.kind === 'beam' || l.kind === 'elevator';
  if (slow) {
    const tube = new Mesh(new TubeGeometry(curve, N * 2, l.kind === 'elevator' ? 4.2 : 3.6, 20, false), glow(accent, 0.16));
    g.add(tube);
    const rings = Math.round(l.length / 8);
    const ringGeo = new TorusGeometry(l.kind === 'elevator' ? 4.4 : 3.8, 0.18, 6, 32);
    const ringMat = l.kind === 'elevator' ? new MeshStandardMaterial({ color: '#b8862a', metalness: 0.9, roughness: 0.3 }) : glow(accent, 0.85);
    const ringsMesh = new InstancedMesh(ringGeo, ringMat, rings);
    const m = new Matrix4();
    const q = new Quaternion();
    for (let k = 0; k < rings; k++) {
      const u = (k + 0.5) / rings;
      const p = curve.getPointAt(u);
      const t = curve.getTangentAt(u);
      q.setFromUnitVectors(new Vector3(0, 0, 1), t);
      ringsMesh.setMatrixAt(k, m.compose(p, q, new Vector3(1, 1, 1)));
    }
    g.add(ringsMesh);
    // Motes rising through it.
    const motes = new InstancedMesh(new IcosahedronGeometry(0.25, 0), glow('#ffffff', 0.9), 40);
    g.add(motes);
    const mm = new Matrix4();
    ctx.updatables.push({
      update: (_dt, time) => {
        for (let k = 0; k < 40; k++) {
          const u = (k / 40 + time * 0.08) % 1;
          const p = curve.getPointAt(u);
          p.x += Math.sin(k * 7.1 + time * 2) * 2;
          p.y += Math.cos(k * 3.7 + time * 2.3) * 1.5;
          motes.setMatrixAt(k, mm.makeTranslation(p.x, p.y, p.z));
        }
        motes.instanceMatrix.needsUpdate = true;
      },
    });
  } else {
    const beads = Math.round(l.length / 6);
    const inst = new InstancedMesh(new SphereGeometry(0.45, 8, 6), glow(accent, 0.9), beads);
    const m = new Matrix4();
    for (let k = 0; k < beads; k++) inst.setMatrixAt(k, m.makeTranslation(...curve.getPointAt((k + 0.5) / beads).toArray()));
    g.add(inst);
    // The beads pulse along the arc.
    ctx.updatables.push({
      update: (_dt, time) => {
        (inst.material as MeshBasicMaterial).opacity = 0.55 + 0.4 * Math.sin(time * 6);
      },
    });
  }

  // The mouth.
  const mouth = new Group();
  mouth.position.copy(start.position);
  mouth.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), start.tangent.clone().setY(0).normalize());
  const hw = start.halfWidth;
  switch (l.kind) {
    case 'cannon': {
      // A giant cannon straddling the road: karts drive into the breech and out of the muzzle.
      const barrelMat = iron();
      const barrel = new Mesh(new CylinderGeometry(hw * 0.75, hw * 0.95, 18, 28, 1, true), barrelMat);
      barrel.rotation.x = Math.PI / 2 - 0.45;
      barrel.position.set(0, 4.5, 2);
      mouth.add(barrel);
      const band = new MeshStandardMaterial({ color: '#c8a040', metalness: 0.9, roughness: 0.3 });
      for (const z of [-6, 0, 6]) {
        const r = new Mesh(new TorusGeometry(hw * 0.86 + 0.2, 0.5, 8, 32), band);
        r.position.copy(new Vector3(0, 4.5 + Math.sin(0.45) * z, 2 + Math.cos(0.45) * z));
        r.rotation.x = -0.45;
        mouth.add(r);
      }
      const wheelMat = new MeshStandardMaterial({ color: '#5a3a22', roughness: 0.8 });
      for (const sx of [-1, 1]) {
        const w = new Mesh(new CylinderGeometry(4, 4, 1.2, 20), wheelMat);
        w.rotation.z = Math.PI / 2;
        w.position.set(sx * (hw + 1.5), 4, 0);
        mouth.add(w);
      }
      break;
    }
    case 'airlock': {
      const frame = new MeshStandardMaterial({ color: '#d8dce4', metalness: 0.7, roughness: 0.3 });
      const ring = new Mesh(new TorusGeometry(hw + 1.5, 1, 10, 40), frame);
      ring.position.y = hw * 0.6;
      mouth.add(ring);
      const field = new Mesh(new CylinderGeometry(hw + 1, hw + 1, 0.2, 40), glow('#7af0ff', 0.25));
      field.rotation.x = Math.PI / 2;
      field.position.y = hw * 0.6;
      mouth.add(field);
      for (const sx of [-1, 1]) {
        const light = new Mesh(new BoxGeometry(0.6, 3, 0.6), glow('#ff5a3a', 0.9));
        light.position.set(sx * (hw + 2.6), hw * 0.6, 0);
        mouth.add(light);
      }
      break;
    }
    case 'rocket': {
      // A toy rocket launch rail: striped ramp, fins, a nose cone.
      const red = new MeshStandardMaterial({ color: '#e8283a', roughness: 0.4 });
      const white = new MeshStandardMaterial({ color: '#f4f4f0', roughness: 0.4 });
      for (let k = 0; k < 6; k++) {
        const seg = new Mesh(new BoxGeometry(hw * 2, 0.8, 3), k % 2 ? red : white);
        seg.position.set(0, 0.4 + k * 1.1, -6 + k * 3);
        seg.rotation.x = -0.35;
        mouth.add(seg);
      }
      for (const sx of [-1, 1]) {
        const fin = new Mesh(new ConeGeometry(2.4, 7, 3), red);
        fin.position.set(sx * (hw + 1.5), 3.5, 0);
        mouth.add(fin);
      }
      break;
    }
    case 'geyser': {
      const col = new Mesh(new CylinderGeometry(hw * 0.7, hw * 0.9, l.apex + 18, 24, 1, true), glow('#bff4ff', 0.3));
      col.position.y = (l.apex + 18) / 2;
      mouth.add(col);
      const rim = new Mesh(new TorusGeometry(hw * 0.95, 0.9, 8, 32), new MeshStandardMaterial({ color: '#6a6a62', roughness: 0.9 }));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.3;
      mouth.add(rim);
      ctx.updatables.push({ update: (_dt, time) => void col.scale.set(1 + 0.06 * Math.sin(time * 9), 0.9 + 0.1 * Math.sin(time * 3.1), 1 + 0.06 * Math.cos(time * 8)) });
      break;
    }
    case 'spring': {
      const coilMat = new MeshStandardMaterial({ color: '#c8c8d0', metalness: 0.9, roughness: 0.25 });
      const coils: Mesh[] = [];
      for (let k = 0; k < 5; k++) {
        const c = new Mesh(new TorusGeometry(hw * 0.8, 0.35, 8, 32), coilMat);
        c.rotation.x = Math.PI / 2;
        c.position.y = 0.4 + k * 0.6;
        coils.push(c);
        mouth.add(c);
      }
      const pad = new Mesh(new CylinderGeometry(hw * 0.85, hw * 0.85, 0.4, 32), new MeshStandardMaterial({ color: '#ffe04a', roughness: 0.4 }));
      pad.position.y = 3.4;
      mouth.add(pad);
      ctx.updatables.push({ update: (_dt, time) => void (pad.position.y = 3.2 + Math.abs(Math.sin(time * 4)) * 0.6) });
      break;
    }
    case 'skilift': {
      // Cable from the bottom station to the top, pylons, chairs riding up.
      const cable = new Mesh(new TubeGeometry(curve, N * 2, 0.12, 6, false), new MeshBasicMaterial({ color: '#202020' }));
      cable.position.y = 6;
      g.add(cable);
      const pylon = new MeshStandardMaterial({ color: '#d8342a', metalness: 0.5, roughness: 0.5 });
      // Pylons stand beside the line, an arm reaching over to the cable.
      for (let u = 0.1; u < 1; u += 0.22) {
        const p = curve.getPointAt(u);
        const f = ctx.path.frameAtSplineDistance(ctx.path.startDistance + l.distance + l.length * u);
        const off = f.halfWidth + 4;
        const bx = p.x + f.sample.flatRight.x * off;
        const bz = p.z + f.sample.flatRight.z * off;
        const gy = ctx.def.space ? p.y - 30 : ctx.terrain.sample(bx, bz);
        const h = p.y + 8 - gy;
        const post = new Mesh(new BoxGeometry(0.9, h, 0.9), pylon);
        post.position.set(bx, gy + h / 2, bz);
        const arm = new Mesh(new BoxGeometry(0.5, 0.5, off), pylon);
        arm.position.set((bx + p.x) / 2, p.y + 8, (bz + p.z) / 2);
        arm.lookAt(p.x, p.y + 8, p.z);
        g.add(post, arm);
      }
      const chairs = new InstancedMesh(new BoxGeometry(2.4, 1.4, 1.6), new MeshStandardMaterial({ color: '#2a5ad8' }), 10);
      g.add(chairs);
      const cm = new Matrix4();
      ctx.updatables.push({
        update: (_dt, time) => {
          for (let k = 0; k < 10; k++) {
            const p = curve.getPointAt((k / 10 + time * 0.03) % 1);
            chairs.setMatrixAt(k, cm.makeTranslation(p.x, p.y + 4.4, p.z));
          }
          chairs.instanceMatrix.needsUpdate = true;
        },
      });
      break;
    }
    case 'elevator': {
      // A brass cage platform at the foot of the shaft.
      const brass = new MeshStandardMaterial({ color: '#b8862a', metalness: 0.9, roughness: 0.3 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const post = new Mesh(new BoxGeometry(0.5, 9, 0.5), brass);
        post.position.set(sx * (hw + 0.8), 4.5, sz * 4);
        mouth.add(post);
      }
      const top = new Mesh(new BoxGeometry(hw * 2 + 2, 0.4, 9), brass);
      top.position.y = 9;
      mouth.add(top);
      break;
    }
    case 'beam':
    case 'lift': {
      const pad = new Mesh(new CylinderGeometry(hw, hw, 0.3, 40), glow(accent, 0.6));
      pad.position.y = 0.2;
      mouth.add(pad);
      break;
    }
  }
  mouth.traverse((o: Object3D) => (o.castShadow = true));
  g.add(mouth);

  // Landing pad: chevrons and a soft glowing ring.
  const land = new Group();
  land.position.copy(end.position).addScaledVector(UP, 0.08);
  land.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), end.tangent.clone().setY(0).normalize());
  // Small chevrons painted on the road (flat arrows, pointing on).
  const chevMat = glow(accent, 0.4);
  for (let k = 0; k < 3; k++) {
    const c = new Mesh(new ConeGeometry(1.3, 2, 3), chevMat);
    c.rotation.x = Math.PI / 2;
    c.scale.set(1, 0.04, 1);
    c.position.set(0, 0.06, 4 + k * 2.6);
    land.add(c);
  }
  g.add(land);
  ctx.add(g);
}

/** Levitation fields: arches of light over the road and motes drifting up. */
function buildZones(ctx: BuildContext): void {
  const zones = ctx.def.zones ?? [];
  if (!zones.length) return;
  const archMat = glow('#b890ff', 0.55);
  const moteMat = glow('#e8d8ff', 0.95);
  for (const z of zones) {
    const g = new Group();
    g.name = 'levitation';
    const arches = Math.max(2, Math.round(z.length / 18));
    for (let k = 0; k < arches; k++) {
      const f = ctx.path.frameAtSplineDistance(ctx.path.startDistance + z.distance + ((k + 0.5) / arches) * z.length);
      const a = new Mesh(new TorusGeometry(f.halfWidth + 1.5, 0.22, 6, 40, Math.PI), archMat);
      a.position.copy(f.position);
      a.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), f.tangent.clone().setY(0).normalize());
      g.add(a);
    }
    const n = Math.round(z.length * 1.2);
    const motes = new InstancedMesh(new IcosahedronGeometry(0.3, 0), moteMat, n);
    // Where each mote rises from (fixed), and its phase.
    const seeds = Array.from({ length: n }, (_, i) => {
      const f = ctx.path.frameAtSplineDistance(ctx.path.startDistance + z.distance + (i / n) * z.length);
      return { p: f.position.clone().addScaledVector(f.sample.flatRight, Math.sin(i * 12.9898) * f.halfWidth), ph: (i * 0.618) % 1 };
    });
    g.add(motes);
    const m = new Matrix4();
    ctx.updatables.push({
      update: (_dt, time) => {
        for (let i = 0; i < n; i++) {
          const s = seeds[i]!;
          m.makeTranslation(s.p.x, s.p.y + ((s.ph + time * 0.12) % 1) * 9, s.p.z);
          motes.setMatrixAt(i, m);
        }
        motes.instanceMatrix.needsUpdate = true;
      },
    });
    ctx.add(g);
  }
}
