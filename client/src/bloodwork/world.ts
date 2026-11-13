/**
 * The physics world and the two maps: the Lab (an indoor test room with a raised platform, tables
 * and loose props) and the Impact Site (an outdoor tower with drop platforms at 2–16 m, a long ramp,
 * crash mats and a concrete wall). Static geometry is also kept as oriented boxes so blood drops
 * and decals can hit it without asking the physics engine.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { GROUP, groups } from './ragdoll';

export interface StaticBox {
  center: THREE.Vector3;
  half: THREE.Vector3;
  q: THREE.Quaternion;
  qi: THREE.Quaternion;
}

export interface Prop {
  body: RAPIER.RigidBody;
  mesh: THREE.Object3D;
  kind: string;
}

export interface Pad {
  pos: THREE.Vector3;
  r: number;
  to: THREE.Vector3;
  label: string;
}

export type MapId = 'lab' | 'impact';
export const MAP_NAMES: Record<MapId, string> = { lab: 'The Lab', impact: 'Impact Site' };

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function noise(g: CanvasRenderingContext2D, w: number, h: number, amt: number, n = 6000): void {
  for (let i = 0; i < n; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * amt})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

const TEX = {
  tile: () =>
    canvasTex(512, 512, (g) => {
      g.fillStyle = '#c9ccd0';
      g.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          const k = 196 + Math.random() * 14;
          g.fillStyle = `rgb(${k},${k + 2},${k + 5})`;
          g.fillRect(x * 128 + 2, y * 128 + 2, 124, 124);
        }
      noise(g, 512, 512, 0.06);
      g.fillStyle = '#8d9196';
      for (let i = 0; i <= 4; i++) {
        g.fillRect(i * 128 - 1, 0, 3, 512);
        g.fillRect(0, i * 128 - 1, 512, 3);
      }
    }),
  concrete: () =>
    canvasTex(512, 512, (g) => {
      g.fillStyle = '#8b8a86';
      g.fillRect(0, 0, 512, 512);
      noise(g, 512, 512, 0.12, 30000);
      for (let i = 0; i < 40; i++) {
        g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
        g.beginPath();
        g.arc(Math.random() * 512, Math.random() * 512, 20 + Math.random() * 80, 0, 7);
        g.fill();
      }
      g.strokeStyle = 'rgba(40,40,40,0.35)';
      g.lineWidth = 2;
      g.strokeRect(1, 1, 510, 510);
    }),
  wall: () =>
    canvasTex(512, 512, (g) => {
      g.fillStyle = '#dfe2e3';
      g.fillRect(0, 0, 512, 512);
      noise(g, 512, 512, 0.04, 8000);
      g.fillStyle = '#b9bec2';
      g.fillRect(0, 0, 512, 4);
      g.fillRect(0, 0, 4, 512);
      g.fillStyle = '#2f6f8f';
      g.fillRect(0, 440, 512, 22);
    }),
  steel: () =>
    canvasTex(256, 256, (g) => {
      g.fillStyle = '#5c6066';
      g.fillRect(0, 0, 256, 256);
      noise(g, 256, 256, 0.1, 6000);
      g.strokeStyle = 'rgba(0,0,0,0.25)';
      for (let i = 0; i < 256; i += 32) {
        g.beginPath();
        g.moveTo(0, i);
        g.lineTo(256, i);
        g.stroke();
      }
    }),
  stripes: () =>
    canvasTex(256, 64, (g) => {
      g.fillStyle = '#f2c230';
      g.fillRect(0, 0, 256, 64);
      g.fillStyle = '#1b1b1b';
      for (let x = -64; x < 320; x += 64) {
        g.beginPath();
        g.moveTo(x, 64);
        g.lineTo(x + 32, 64);
        g.lineTo(x + 64, 0);
        g.lineTo(x + 32, 0);
        g.fill();
      }
    }),
  wood: () =>
    canvasTex(256, 256, (g) => {
      g.fillStyle = '#9b7146';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 60; i++) {
        g.strokeStyle = `rgba(60,35,15,${0.1 + Math.random() * 0.2})`;
        g.beginPath();
        const y = Math.random() * 256;
        g.moveTo(0, y);
        g.bezierCurveTo(80, y + 6, 170, y - 6, 256, y + 3);
        g.stroke();
      }
      g.strokeStyle = '#5a3b1c';
      g.lineWidth = 6;
      g.strokeRect(3, 3, 250, 250);
    }),
  mat: () =>
    canvasTex(256, 256, (g) => {
      g.fillStyle = '#2d55a8';
      g.fillRect(0, 0, 256, 256);
      noise(g, 256, 256, 0.08, 4000);
      g.strokeStyle = '#1d3a78';
      g.lineWidth = 8;
      g.strokeRect(4, 4, 248, 248);
    }),
};

export function label(text: string, color = '#111', bg = 'rgba(0,0,0,0)', w = 512, h = 128): THREE.CanvasTexture {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = color;
    g.font = `700 ${Math.round(h * 0.62)}px 'Barlow Condensed', Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4);
  });
}

export class World {
  readonly world: RAPIER.World;
  readonly group = new THREE.Group();
  readonly statics: StaticBox[] = [];
  readonly staticHandles = new Set<number>();
  readonly props: Prop[] = [];
  readonly pads: Pad[] = [];
  spawn = new THREE.Vector3(0, 0, 6);
  subjectSpawn = new THREE.Vector3(0, 0, 0);
  readonly events = new RAPIER.EventQueue(true);
  id: MapId;
  private mats = new Map<string, THREE.Material>();
  outdoor = false;

  /** `build` replaces the map builder (other games reuse the physics + blood plumbing with their own maps). */
  constructor(id: MapId, build?: (w: World) => void) {
    this.id = id;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 120;
    this.world.numSolverIterations = 8;
    if (build) build(this);
    else if (id === 'lab') this.buildLab();
    else this.buildImpact();
  }

  private mat(key: string): THREE.Material {
    let m = this.mats.get(key);
    if (m) return m;
    const T = (t: THREE.Texture, rx: number, ry = rx): THREE.Texture => {
      t.repeat.set(rx, ry);
      return t;
    };
    switch (key) {
      case 'tile':
        m = new THREE.MeshStandardMaterial({ map: T(TEX.tile(), 18, 12), roughness: 0.35, metalness: 0.05 });
        break;
      case 'wall':
        m = new THREE.MeshStandardMaterial({ map: T(TEX.wall(), 8, 1), roughness: 0.85 });
        break;
      case 'concrete':
        m = new THREE.MeshStandardMaterial({ map: T(TEX.concrete(), 30, 30), roughness: 0.92 });
        break;
      case 'concreteS':
        m = new THREE.MeshStandardMaterial({ map: T(TEX.concrete(), 2, 2), roughness: 0.92 });
        break;
      case 'steel':
        m = new THREE.MeshStandardMaterial({ map: T(TEX.steel(), 2, 2), roughness: 0.5, metalness: 0.6 });
        break;
      case 'stripes':
        m = new THREE.MeshStandardMaterial({ map: T(TEX.stripes(), 4, 1), roughness: 0.6 });
        break;
      case 'wood':
        m = new THREE.MeshStandardMaterial({ map: TEX.wood(), roughness: 0.8 });
        break;
      case 'mat':
        m = new THREE.MeshStandardMaterial({ map: TEX.mat(), roughness: 0.95 });
        break;
      case 'barrel':
        m = new THREE.MeshStandardMaterial({ color: '#b2392b', roughness: 0.45, metalness: 0.5 });
        break;
      case 'cone':
        m = new THREE.MeshStandardMaterial({ color: '#ff6a1a', roughness: 0.6 });
        break;
      case 'tabletop':
        m = new THREE.MeshStandardMaterial({ color: '#c4c8cc', roughness: 0.25, metalness: 0.85 });
        break;
      case 'light':
        m = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#f4f8ff', emissiveIntensity: 2.2 });
        break;
      case 'pad':
        m = new THREE.MeshStandardMaterial({ color: '#16c47a', emissive: '#0a8f55', emissiveIntensity: 0.9, roughness: 0.4 });
        break;
      default:
        m = new THREE.MeshStandardMaterial({ color: key, roughness: 0.8 });
    }
    this.mats.set(key, m);
    return m;
  }

  /** A static box (physics + render + blood surface). Rotation optional. */
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, mat: string, rot?: THREE.Euler, opts: { shadow?: boolean; noRender?: boolean; uv?: number } = {}): THREE.Mesh | null {
    const q = rot ? new THREE.Quaternion().setFromEuler(rot) : new THREE.Quaternion();
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, cy, cz).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }));
    const col = this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.9).setCollisionGroups(groups(GROUP.WORLD, 0xffff)), body);
    this.staticHandles.add(col.handle);
    this.statics.push({ center: new THREE.Vector3(cx, cy, cz), half: new THREE.Vector3(hx, hy, hz), q, qi: q.clone().invert() });
    if (opts.noRender) return null;
    const geo = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
    if (opts.uv) {
      // World-scaled UVs so textures don't stretch on long boxes.
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        const nx = Math.abs(nrm.getX(i)),
          ny = Math.abs(nrm.getY(i));
        const x = pos.getX(i),
          y = pos.getY(i),
          z = pos.getZ(i);
        const [u, v] = nx > 0.5 ? [z, y] : ny > 0.5 ? [x, z] : [x, y];
        uv.setXY(i, u / opts.uv, v / opts.uv);
      }
    }
    const mesh = new THREE.Mesh(geo, this.mat(mat));
    mesh.position.set(cx, cy, cz);
    mesh.quaternion.copy(q);
    mesh.castShadow = opts.shadow !== false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  prop(kind: 'crate' | 'barrel' | 'cone' | 'mat' | 'plank' | 'chair', x: number, y: number, z: number, yaw = 0): Prop {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setLinearDamping(0.1).setAngularDamping(0.3).setCcdEnabled(true),
    );
    const g = groups(GROUP.PROP, 0xffff);
    let mesh: THREE.Object3D;
    const add = (d: RAPIER.ColliderDesc, m: number) => this.world.createCollider(d.setMass(m).setCollisionGroups(g).setFriction(0.7), body);
    switch (kind) {
      case 'crate': {
        add(RAPIER.ColliderDesc.cuboid(0.35, 0.35, 0.35), 18);
        mesh = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.7), this.mat('wood'));
        break;
      }
      case 'barrel': {
        add(RAPIER.ColliderDesc.cylinder(0.45, 0.3), 25);
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 20), this.mat('barrel'));
        break;
      }
      case 'cone': {
        add(RAPIER.ColliderDesc.cone(0.35, 0.18), 1.5);
        mesh = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.7, 16), this.mat('cone'));
        break;
      }
      case 'mat': {
        add(RAPIER.ColliderDesc.cuboid(1.2, 0.2, 1.0).setRestitution(0).setFriction(1.2), 30);
        mesh = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.4, 2.0), this.mat('mat'));
        break;
      }
      case 'plank': {
        add(RAPIER.ColliderDesc.cuboid(1.4, 0.03, 0.15), 8);
        mesh = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.06, 0.3), this.mat('wood'));
        break;
      }
      case 'chair': {
        add(RAPIER.ColliderDesc.cuboid(0.23, 0.03, 0.23).setTranslation(0, 0.45, 0), 3);
        add(RAPIER.ColliderDesc.cuboid(0.23, 0.25, 0.02).setTranslation(0, 0.72, -0.22), 2);
        for (const [lx, lz] of [
          [-0.2, -0.2],
          [0.2, -0.2],
          [-0.2, 0.2],
          [0.2, 0.2],
        ] as const)
          add(RAPIER.ColliderDesc.cuboid(0.02, 0.22, 0.02).setTranslation(lx, 0.22, lz), 0.5);
        const grp = new THREE.Group();
        const m = this.mat('steel');
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.46), this.mat('#3a5f8a'));
        seat.position.y = 0.45;
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.04), this.mat('#3a5f8a'));
        back.position.set(0, 0.72, -0.22);
        grp.add(seat, back);
        for (const [lx, lz] of [
          [-0.2, -0.2],
          [0.2, -0.2],
          [-0.2, 0.2],
          [0.2, 0.2],
        ] as const) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.44, 0.04), m);
          leg.position.set(lx, 0.22, lz);
          grp.add(leg);
        }
        mesh = grp;
        break;
      }
    }
    mesh.traverse((n) => {
      if ((n as THREE.Mesh).isMesh) {
        n.castShadow = true;
        n.receiveShadow = true;
      }
    });
    this.group.add(mesh);
    const p: Prop = { body, mesh, kind };
    this.props.push(p);
    return p;
  }

  private sign(text: string, x: number, y: number, z: number, w: number, h: number, ry = 0, color = '#1a1d22', bg = 'rgba(255,255,255,0.0)'): void {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: label(text, color, bg, 1024, Math.round((1024 * h) / w)), transparent: true, roughness: 0.8 }));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    this.group.add(m);
  }

  // ───────────────────────────── maps ─────────────────────────────

  private buildLab(): void {
    const W = 18,
      D = 12,
      Hh = 7;
    this.box(0, -0.5, 0, W, 0.5, D, 'tile');
    this.box(0, Hh / 2, -D - 0.25, W + 0.5, Hh / 2, 0.25, 'wall', undefined, { uv: 7 });
    this.box(0, Hh / 2, D + 0.25, W + 0.5, Hh / 2, 0.25, 'wall', undefined, { uv: 7 });
    this.box(-W - 0.25, Hh / 2, 0, 0.25, Hh / 2, D, 'wall', undefined, { uv: 7 });
    this.box(W + 0.25, Hh / 2, 0, 0.25, Hh / 2, D, 'wall', undefined, { uv: 7 });
    // Ceiling (doesn't cast shadows so the key light still reaches the floor) with light panels.
    this.box(0, Hh + 0.25, 0, W + 0.5, 0.25, D + 0.5, '#9aa0a6', undefined, { shadow: false });
    for (let x = -12; x <= 12; x += 6)
      for (const z of [-6, 0, 6]) {
        const l = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 0.7), this.mat('light'));
        l.position.set(x, Hh - 0.03, z);
        this.group.add(l);
      }
    // Raised platform with stairs (2.5 m) along the back wall.
    const ph = 2.5;
    this.box(-10, ph / 2, -9, 5, ph / 2, 3, 'concreteS', undefined, { uv: 3 });
    this.box(-10, ph + 0.02, -6.05, 5, 0.04, 0.06, 'stripes');
    // Stairs beside the platform, climbing towards the back wall.
    const steps = 10;
    for (let k = 0; k < steps; k++) {
      const h = ((k + 1) * ph) / steps;
      this.box(-6, h / 2, -1.3 - k * 0.5, 0.6, h / 2, 0.25, 'concreteS', undefined, { uv: 2 });
    }
    // Railing on the platform's side.
    this.box(-15, ph + 0.5, -9, 0.04, 0.5, 3, 'steel');
    // Steel tables.
    for (const [x, z] of [
      [6, -8],
      [11, -8],
    ] as const) {
      this.box(x, 0.92, z, 1.1, 0.04, 0.55, 'tabletop');
      for (const [lx, lz] of [
        [-1, -0.45],
        [1, -0.45],
        [-1, 0.45],
        [1, 0.45],
      ] as const)
        this.box(x + lx, 0.45, z + lz, 0.03, 0.45, 0.03, 'steel');
    }
    // A low concrete divider and a pillar to throw people into.
    this.box(8, 0.5, 4, 3, 0.5, 0.25, 'concreteS', undefined, { uv: 2 });
    this.box(-8, Hh / 2, 5, 0.5, Hh / 2, 0.5, 'concreteS', undefined, { uv: 2 });
    // Floor markings: the spawn spot.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.85, 48), new THREE.MeshBasicMaterial({ color: '#f2c230' }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.003, 0);
    this.group.add(ring);
    this.sign('BLOODWORK  ·  TEST LAB 3', 0, 4.6, -D + 0.01, 9, 0.9, 0, '#2f6f8f');
    this.sign('SUBJECT', 0, 0.004, 1.2, 1.4, 0.35, 0, '#a07c10');
    // Props.
    this.prop('crate', 4, 0.35, 2);
    this.prop('crate', 4.1, 1.05, 2.05, 0.3);
    this.prop('crate', 5, 0.35, 2.6, 0.5);
    this.prop('barrel', -5, 0.45, 2);
    this.prop('barrel', -5.7, 0.45, 2.4);
    this.prop('mat', 10, 0.2, 7);
    this.prop('chair', 2.5, 0, -3);
    this.prop('chair', -2.5, 0, -3, 0.6);
    this.prop('plank', 0, 0.05, -5);
    for (let i = 0; i < 4; i++) this.prop('cone', -12 + i * 0.8, 0.35, 8);
    this.spawn.set(0, 0, 6);
    this.subjectSpawn.set(0, 0, 0);
  }

  private buildImpact(): void {
    this.outdoor = true;
    const G = 70;
    this.box(0, -0.5, 0, G, 0.5, G, 'concrete');
    // The drop tower: a steel core with platforms sticking out towards +z.
    const tx = 0,
      tz = -8;
    this.box(tx, 9, tz, 2, 9, 2, 'steel');
    const heights = [2, 4, 8, 12, 16];
    for (const h of heights) {
      const pz = tz + 2 + 1.6;
      this.box(tx, h - 0.15, pz, 2, 0.15, 1.6, 'steel');
      this.box(tx, h + 0.0, pz + 1.55, 2, 0.02, 0.06, 'stripes', undefined, { shadow: false });
      // Side rails.
      this.box(tx - 2, h + 0.55, pz, 0.04, 0.55, 1.6, 'steel');
      this.box(tx + 2, h + 0.55, pz, 0.04, 0.55, 1.6, 'steel');
      this.sign(`${h} m`, tx + 2.3, h + 0.6, pz, 1.4, 0.7, Math.PI / 2, '#f2c230', 'rgba(20,20,20,0.85)');
      // Pads: ground → platform and platform → ground.
      const padX = tx - 9 + heights.indexOf(h) * 2.2;
      this.pads.push({ pos: new THREE.Vector3(padX, 0, 4), r: 0.7, to: new THREE.Vector3(tx, h + 0.1, pz - 0.6), label: `${h} m` });
      this.pads.push({ pos: new THREE.Vector3(tx - 1.2, h, pz - 0.8), r: 0.45, to: new THREE.Vector3(padX, 0.1, 6), label: 'Down' });
      this.sign(`${h} m`, padX, 0.01, 5.2, 1.6, 0.5, 0, '#16c47a');
    }
    this.subjectSpawn.set(tx, 16, tz + 3.4);
    // Ramp: 10 m high, 30° slope, down towards −x, with a kicker at the bottom.
    const rh = 10,
      ang = (30 * Math.PI) / 180;
    const len = rh / Math.sin(ang);
    const rx = -20,
      rz = 8;
    this.box(rx + 3, rh / 2, rz, 2, rh / 2, 2, 'steel');
    this.box(rx + 3, rh + 0.05, rz, 2, 0.05, 2, 'steel');
    this.box(rx + 1 - (Math.cos(ang) * len) / 2, rh / 2, rz, len / 2, 0.15, 2, 'steel', new THREE.Euler(0, 0, ang));
    this.box(rx + 1 - Math.cos(ang) * len - 1.2, 0.3, rz, 1.4, 0.15, 2, 'steel', new THREE.Euler(0, 0, -0.35));
    this.pads.push({ pos: new THREE.Vector3(rx + 6.5, 0, rz + 4), r: 0.7, to: new THREE.Vector3(rx + 3.5, rh + 0.2, rz), label: 'Ramp' });
    this.pads.push({ pos: new THREE.Vector3(rx + 4.2, rh, rz + 1.3), r: 0.45, to: new THREE.Vector3(rx + 7.5, 0.1, rz + 5), label: 'Down' });
    this.sign('RAMP', rx + 6.5, 0.01, rz + 5.2, 1.6, 0.5, 0, '#16c47a');
    // Concrete wall and barriers.
    this.box(18, 2, 0, 0.6, 2, 8, 'concreteS', undefined, { uv: 2 });
    for (let i = 0; i < 4; i++) this.box(10 + i * 1.6, 0.45, 14, 0.75, 0.45, 0.3, 'concreteS', undefined, { uv: 2 });
    // Crash mats under the 4 m and 8 m drops, props around.
    this.prop('mat', 1.2, 0.2, -1.5);
    this.prop('mat', -1.4, 0.2, -1.2, 0.2);
    for (let i = 0; i < 5; i++) this.prop('crate', 8 + (i % 2) * 0.8, 0.35 + Math.floor(i / 2) * 0.72, -6);
    this.prop('barrel', 12, 0.45, -4);
    this.prop('barrel', 12.7, 0.45, -3.6);
    this.prop('plank', 6, 0.05, 6);
    for (let i = 0; i < 6; i++) this.prop('cone', -6 + i * 1.2, 0.35, 12);
    this.spawn.set(0, 0, 10);
    // Pads' visuals.
    for (const p of this.pads) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, 0.04, 32), this.mat('pad'));
      m.position.copy(p.pos).add(new THREE.Vector3(0, 0.02, 0));
      this.group.add(m);
    }
  }

  /** Static-box ray test for blood drops / decals: returns distance, point normal. */
  rayStatic(o: THREE.Vector3, d: THREE.Vector3, max: number, outN: THREE.Vector3): number {
    let best = max;
    const lo = _a,
      ld = _b;
    for (const b of this.statics) {
      lo.copy(o).sub(b.center).applyQuaternion(b.qi);
      ld.copy(d).applyQuaternion(b.qi);
      let tmin = -Infinity,
        tmax = Infinity,
        axis = -1,
        sgn = 1;
      let miss = false;
      for (let k = 0; k < 3; k++) {
        const oo = lo.getComponent(k),
          dd = ld.getComponent(k),
          h = b.half.getComponent(k);
        if (Math.abs(dd) < 1e-9) {
          if (oo < -h || oo > h) {
            miss = true;
            break;
          }
          continue;
        }
        let t1 = (-h - oo) / dd,
          t2 = (h - oo) / dd;
        let s = -1;
        if (t1 > t2) {
          const t = t1;
          t1 = t2;
          t2 = t;
          s = 1;
        }
        if (t1 > tmin) {
          tmin = t1;
          axis = k;
          sgn = s;
        }
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) {
          miss = true;
          break;
        }
      }
      if (miss || tmin < 0 || tmin >= best || axis < 0) continue;
      best = tmin;
      outN.set(0, 0, 0).setComponent(axis, sgn).applyQuaternion(b.q);
    }
    return best < max ? best : -1;
  }

  syncProps(): void {
    for (const p of this.props) {
      const t = p.body.translation(),
        r = p.body.rotation();
      p.mesh.position.set(t.x, t.y, t.z);
      p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }

  propOf(handle: number): Prop | undefined {
    const c = this.world.getCollider(handle);
    const b = c?.parent();
    return b ? this.props.find((p) => p.body.handle === b.handle) : undefined;
  }

  dispose(): void {
    this.world.free();
    this.group.traverse((n) => {
      const m = n as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
}

const _a = new THREE.Vector3(),
  _b = new THREE.Vector3();
