/**
 * Hillbreaker's valley: the giant stands at the mouth of a horseshoe ridge (rock you can smash loose),
 * a flat meadow with a village in front (−z), mountains far off. Real metres — people are 1.7 m tall,
 * the giant is `S`× that. The flat ground is a Bloodwork static box (so blood pools on it), the ridge a
 * trimesh; huts are static boxes, trees fixed bodies you can rip out.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { GROUP, groups } from '../bloodwork/ragdoll';
import type { World } from '../bloodwork/world';

/** Giant scale: 1 m of the player's body = S m of the world. */
export const S = 10;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Ridge height around the giant's start spot (0 on the meadow). */
export function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  // Bearing from +z (behind the giant): the ridge wraps the back and sides, open towards the village (−z).
  const a = Math.abs(Math.atan2(x, z));
  const open = 1 - smooth(1.75, 2.35, a);
  const ridge = Math.exp(-(((r - 8.5) / 3.2) ** 2)) * 7.5 * open;
  const bumps = 1 + 0.22 * Math.sin(x * 0.9 + 1.3) * Math.cos(z * 0.7 - 0.4) + 0.15 * Math.sin(x * 2.1 - z * 1.7);
  // Two rocky knolls out in the meadow (more to smash, cover for villagers).
  const k1 = 3.2 * Math.exp(-(((x + 17) ** 2 + (z + 20) ** 2) / 18));
  const k2 = 2.6 * Math.exp(-(((x - 20) ** 2 + (z + 34) ** 2) / 14));
  const h = ridge * bumps + k1 + k2;
  return h < 0.04 ? 0 : h;
}

/** Ground normal (finite differences). */
export function normalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.25;
  return out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
}

/** Rock (smashable) where the ground rises; dirt clods on the meadow. */
export const isRock = (x: number, z: number): boolean => heightAt(x, z) > 0.6;

export interface Tree {
  body: RAPIER.RigidBody;
  mesh: THREE.Group;
  height: number;
  uprooted: boolean;
}

export interface Valley {
  trees: Tree[];
  huts: THREE.Vector3[];
  /** Where villagers live (spawn points). */
  homes: THREE.Vector3[];
}

function noiseTex(size: number, base: string, spots: string[], n: number, r: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < n; i++) {
    g.fillStyle = spots[i % spots.length]!;
    g.globalAlpha = 0.25 + Math.random() * 0.35;
    const x = Math.random() * size,
      y = Math.random() * size,
      rr = r * (0.4 + Math.random());
    g.beginPath();
    g.ellipse(x, y, rr, rr * (0.5 + Math.random()), Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildValley(w: World): Valley {
  w.outdoor = true;
  const R = 130;
  // Flat meadow: physics + blood surface only (the terrain mesh draws it).
  w.box(0, -0.5, 0, R, 0.5, R, '#5f8a3a', undefined, { noRender: true });

  // ── Terrain mesh (meadow + ridge + far mountains), vertex-coloured, grass texture on top.
  const N = 240;
  const geo = new THREE.PlaneGeometry(R * 2, R * 2, N, N).rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const grass = new THREE.Color('#6d9a3e'),
    grass2 = new THREE.Color('#87ad4a'),
    rock = new THREE.Color('#8a8578'),
    rock2 = new THREE.Color('#6e6a60'),
    dirt = new THREE.Color('#8b6d47'),
    c = new THREE.Color();
  const nrm = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i);
    const r = Math.hypot(x, z);
    // Mountains beyond the meadow (visual only — nobody gets that far).
    const az = Math.atan2(x, z);
    // Ridged peaks: |sin| folds make sharp crests.
    const far = smooth(92, 128, r) * (22 + 16 * Math.sin(az * 5) + 10 * (1 - Math.abs(Math.sin(az * 11 + 1))) * 2 + 5 * Math.sin(x * 0.21) * Math.cos(z * 0.17));
    const h = heightAt(x, z) + Math.max(0, far);
    pos.setY(i, h);
    normalAt(x, z, nrm);
    const steep = 1 - nrm.y;
    c.copy(grass).lerp(grass2, 0.5 + 0.5 * Math.sin(x * 0.13) * Math.cos(z * 0.11));
    // Ridge: rock where it's steep or high, mossy grass on gentle slopes, streaky strata.
    if (h > 0.3) {
      const strata = 0.5 + 0.5 * Math.sin(h * 3.1 + Math.sin(x * 0.7) * 0.8);
      c.lerp(strata > 0.5 ? rock : rock2, Math.min(1, Math.max(0, (h - 0.6) * 0.35 + steep * 3.2 - 0.25)));
    }
    // Dirt paths between the huts.
    const path = Math.abs(x - 6 * Math.sin(z * 0.08)) < 1.6 && z < -6 && z > -80 ? 1 : 0;
    if (path && h < 0.05) c.lerp(dirt, 0.75);
    if (far > 1) {
      c.lerp(new THREE.Color('#4f6a3a'), Math.min(1, far / 8));
      c.lerp(new THREE.Color('#7d7f7c'), Math.min(1, Math.max(0, (far - 10) / 10 + steep)));
      if (far > 36) c.lerp(new THREE.Color('#f4f6f8'), Math.min(1, (far - 36) / 6));
    }
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  // UVs in metres / 4 for the detail texture.
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 4, pos.getZ(i) / 4);
  const tex = noiseTex(256, '#d8d8d8', ['#ffffff', '#b8b8b8', '#c8c8c8'], 900, 6);
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: tex, roughness: 0.95 }));
  ground.receiveShadow = true;
  w.group.add(ground);

  // ── Ridge physics: a trimesh over the region where the ground rises (meadow parts sunk 5 cm below the slab).
  const PR = 26,
    PN = 104;
  const pv = new Float32Array((PN + 1) * (PN + 1) * 3);
  for (let j = 0; j <= PN; j++)
    for (let i = 0; i <= PN; i++) {
      const x = -PR + (i / PN) * PR * 2,
        z = -PR - 14 + (j / PN) * PR * 2;
      const h = heightAt(x, z);
      const k = (j * (PN + 1) + i) * 3;
      pv[k] = x;
      pv[k + 1] = h > 0 ? h : -0.05;
      pv[k + 2] = z;
    }
  const idx: number[] = [];
  for (let j = 0; j < PN; j++)
    for (let i = 0; i < PN; i++) {
      const a = j * (PN + 1) + i,
        b = a + 1,
        d = a + PN + 1,
        e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  const tb = w.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const tc = w.world.createCollider(RAPIER.ColliderDesc.trimesh(pv, new Uint32Array(idx)).setFriction(0.9).setCollisionGroups(groups(GROUP.WORLD, 0xffff)), tb);
  w.staticHandles.add(tc.handle);
  // The far knolls too.
  for (const [kx, kz, kr] of [
    [-17, -20, 6],
    [20, -34, 5.5],
  ] as const) {
    const M = 24;
    const v = new Float32Array((M + 1) * (M + 1) * 3);
    for (let j = 0; j <= M; j++)
      for (let i = 0; i <= M; i++) {
        const x = kx - kr + (i / M) * kr * 2,
          z = kz - kr + (j / M) * kr * 2;
        const h = heightAt(x, z);
        const k = (j * (M + 1) + i) * 3;
        v[k] = x;
        v[k + 1] = h > 0 ? h : -0.05;
        v[k + 2] = z;
      }
    const ii: number[] = [];
    for (let j = 0; j < M; j++)
      for (let i = 0; i < M; i++) {
        const a = j * (M + 1) + i;
        ii.push(a, a + M + 1, a + 1, a + 1, a + M + 1, a + M + 2);
      }
    const c2 = w.world.createCollider(RAPIER.ColliderDesc.trimesh(v, new Uint32Array(ii)).setFriction(0.9).setCollisionGroups(groups(GROUP.WORLD, 0xffff)), w.world.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
    w.staticHandles.add(c2.handle);
  }

  // ── Village: huts (static boxes so blood splashes on them), a well, fences.
  const huts: THREE.Vector3[] = [];
  const homes: THREE.Vector3[] = [];
  const wallM = new THREE.MeshStandardMaterial({ map: noiseTex(128, '#cdb48a', ['#b89c70', '#e0caa0'], 300, 5), roughness: 0.9 });
  const roofM = new THREE.MeshStandardMaterial({ map: noiseTex(128, '#a5662f', ['#8c5222', '#c27a3c'], 400, 4), roughness: 0.85, flatShading: true });
  const doorM = new THREE.MeshStandardMaterial({ color: '#5a3a1e', roughness: 0.8 });
  const HUTS: [number, number, number][] = [
    [-9, -22, 0.3],
    [7, -26, -0.4],
    [-4, -36, 0.1],
    [14, -40, 0.6],
    [-15, -44, -0.2],
    [3, -50, 0.25],
    [-8, -58, 0.7],
    [16, -58, -0.5],
    [-22, -30, 0.9],
    [26, -22, -0.8],
  ];
  for (const [x, z, yaw] of HUTS) {
    const hx = 2.2 + Math.random() * 0.8,
      hz = 1.8 + Math.random() * 0.6,
      hh = 1.4;
    const rot = new THREE.Euler(0, yaw, 0);
    const m = w.box(x, hh, z, hx, hh, hz, '#cdb48a', rot);
    if (m) m.material = wallM;
    // Roof: a prism (render only; the box below is the physics).
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, hx * 1.25, 1.9, 4, 1), roofM);
    roof.scale.set(1, 1, hz / hx);
    roof.rotation.set(0, yaw + Math.PI / 4, 0);
    roof.position.set(x, hh * 2 + 0.95, z);
    roof.castShadow = roof.receiveShadow = true;
    w.group.add(roof);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.8, 0.06), doorM);
    door.position.set(x, 0.9, z).add(new THREE.Vector3(0, 0, -hz - 0.02).applyEuler(rot));
    door.rotation.y = yaw;
    w.group.add(door);
    huts.push(new THREE.Vector3(x, 0, z));
    homes.push(new THREE.Vector3(x, 0, z).add(new THREE.Vector3(0, 0, -hz - 2.2).applyEuler(rot)));
  }
  // Well in the square.
  const wellM = new THREE.MeshStandardMaterial({ color: '#9a958a', roughness: 0.9 });
  w.box(0, 0.45, -32, 0.9, 0.45, 0.9, '#9a958a');
  const well = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.95, 16, 1, true), wellM);
  well.position.set(0, 0.47, -32);
  w.group.add(well);
  homes.push(new THREE.Vector3(2.5, 0, -30), new THREE.Vector3(-2.5, 0, -34), new THREE.Vector3(0, 0, -44));
  // Fences.
  const fenceM = '#7a5a36';
  for (let i = 0; i < 9; i++) w.box(-26 + i * 2.1, 0.5, -64, 1.0, 0.06, 0.05, fenceM, undefined, { shadow: true });
  for (let i = 0; i < 10; i++) w.box(-26 + i * 2.1 - 1, 0.5, -64, 0.06, 0.5, 0.06, fenceM);

  // ── Trees (fixed until ripped out).
  const trees: Tree[] = [];
  const trunkM = new THREE.MeshStandardMaterial({ color: '#6a4a2c', roughness: 0.95 });
  const leafM = [new THREE.MeshStandardMaterial({ color: '#3f7a32', roughness: 0.9, flatShading: true }), new THREE.MeshStandardMaterial({ color: '#4f8a3a', roughness: 0.9, flatShading: true })];
  const spots: [number, number][] = [];
  for (let k = 0; k < 140 && spots.length < 34; k++) {
    const a = Math.random() * Math.PI * 2,
      r = 12 + Math.random() * 70;
    const x = Math.sin(a) * r,
      z = -Math.abs(Math.cos(a) * r) - 4;
    if (heightAt(x, z) > 0.01) continue;
    if (HUTS.some(([hx, hz]) => Math.hypot(hx - x, hz - z) < 5.5) || Math.hypot(x, z + 32) < 5 || Math.abs(x - 6 * Math.sin(z * 0.08)) < 2.5) continue;
    if (spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 4)) continue;
    spots.push([x, z]);
  }
  for (const [x, z] of spots) {
    const h = 5 + Math.random() * 4,
      tr = 0.18 + h * 0.025;
    const mesh = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(tr * 0.7, tr, h, 8), trunkM);
    trunk.position.y = 0; // (centred on the body)
    mesh.add(trunk);
    const pine = Math.random() < 0.5;
    for (let l = 0; l < (pine ? 3 : 1); l++) {
      const g = pine ? new THREE.ConeGeometry(h * (0.32 - l * 0.07), h * 0.42, 8) : new THREE.IcosahedronGeometry(h * 0.3, 1);
      const leaves = new THREE.Mesh(g, leafM[(Math.random() * 2) | 0]!);
      leaves.position.y = pine ? h * (0.05 + l * 0.18) : h * 0.32;
      leaves.scale.set(1, pine ? 1 : 0.85, 1);
      mesh.add(leaves);
    }
    mesh.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o.castShadow = true), (o.receiveShadow = true)) : null));
    mesh.position.set(x, h / 2, z);
    mesh.rotation.y = Math.random() * 6;
    mesh.userData.prop = true;
    w.group.add(mesh);
    const body = w.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, h / 2, z).setRotation({ x: 0, y: Math.sin(mesh.rotation.y / 2), z: 0, w: Math.cos(mesh.rotation.y / 2) }));
    // Trunk + crown (mass when it becomes dynamic: a ~1 t trunk).
    w.world.createCollider(RAPIER.ColliderDesc.cylinder(h / 2, tr).setMass(700).setFriction(0.8).setCollisionGroups(groups(GROUP.PROP, 0xffff)), body);
    w.world.createCollider(
      RAPIER.ColliderDesc.ball(h * 0.26)
        .setTranslation(0, h * 0.3, 0)
        .setMass(250)
        .setCollisionGroups(groups(GROUP.PROP, 0xffff)),
      body,
    );
    trees.push({ body, mesh, height: h, uprooted: false });
  }
  // Clouds (simple puffs).
  const cloudM = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.9, flatShading: true });
  for (let i = 0; i < 14; i++) {
    const cl = new THREE.Group();
    for (let k = 0; k < 5; k++) {
      const p = new THREE.Mesh(new THREE.IcosahedronGeometry(6 + Math.random() * 6, 1), cloudM);
      p.position.set(k * 7 - 14, Math.random() * 3, Math.random() * 6);
      cl.add(p);
    }
    const a = Math.random() * Math.PI * 2;
    cl.position.set(Math.sin(a) * (140 + Math.random() * 120), 70 + Math.random() * 40, Math.cos(a) * (140 + Math.random() * 120));
    cl.scale.y = 0.45;
    cl.userData.prop = true;
    w.group.add(cl);
  }
  w.spawn.set(0, 0, 0);
  w.subjectSpawn.set(0, 0, -30);
  return { trees, huts, homes };
}
