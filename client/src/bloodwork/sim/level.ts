/**
 * The physical world: fixed scenery (boxes and convex pieces with a surface material) and movable props.
 * Collision layers are explicit: WORLD (scenery), PROP (loose things), PLAYER (the camera's own body) and
 * one bit per character. Projectiles query WORLD | PROP | characters and never the player.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';

export const LAYER = { WORLD: 1, PROP: 2, PLAYER: 4, FX: 8 } as const;
const CHAR0 = 4; // character bits 4…15
export const charBit = (slot: number): number => 1 << (CHAR0 + (slot % 12));
export const CHARS = 0xfff0;
export const groups = (member: number, filter: number): number => (((member & 0xffff) << 16) | (filter & 0xffff)) >>> 0;
/** Queries that see only scenery and props. */
export const SOLID = groups(0xffff, LAYER.WORLD | LAYER.PROP);
export const SHOT = groups(0xffff, LAYER.WORLD | LAYER.PROP | CHARS);

export type Surface = 'tile' | 'concrete' | 'wood' | 'metal' | 'brick' | 'mat' | 'earth' | 'glass' | 'body';
/** Friction, bounce, how thirsty the surface is (stains) and how far a rifle round goes in (m). */
export const SURFACE: Record<Surface, { friction: number; bounce: number; absorb: number; pierce: number }> = {
  tile: { friction: 0.62, bounce: 0.05, absorb: 0.05, pierce: 0.02 },
  concrete: { friction: 0.85, bounce: 0.03, absorb: 0.7, pierce: 0.04 },
  wood: { friction: 0.7, bounce: 0.08, absorb: 0.55, pierce: 0.16 },
  metal: { friction: 0.55, bounce: 0.06, absorb: 0, pierce: 0.006 },
  brick: { friction: 0.85, bounce: 0.03, absorb: 0.75, pierce: 0.05 },
  mat: { friction: 1.0, bounce: 0, absorb: 0.4, pierce: 0.5 },
  earth: { friction: 0.9, bounce: 0, absorb: 1, pierce: 0.2 },
  glass: { friction: 0.4, bounce: 0.05, absorb: 0, pierce: 0.05 },
  body: { friction: 0.6, bounce: 0, absorb: 0.8, pierce: 0.4 },
};

export interface Shape {
  /** Box half sizes, or convex hull points, or a cylinder [half height, radius]. */
  box?: [number, number, number];
  hull?: number[];
  cyl?: [number, number];
  at?: [number, number, number];
  q?: [number, number, number, number];
  s?: Surface;
}
export interface PropDef {
  mass: number;
  surface: Surface;
  shapes: Shape[];
}
export interface LevelData {
  id: string;
  name: string;
  solids: Shape[];
  props: { kind: string; at: [number, number, number]; yaw: number }[];
  /** Named places: player start, first person, wander points, light probes… */
  marks: Record<string, [number, number, number][]>;
}

export interface Prop {
  kind: string;
  body: RAPIER.RigidBody;
  surface: Surface;
  mass: number;
}
export interface Hit {
  point: Vector3;
  normal: Vector3;
  t: number;
  handle: number;
  surface: Surface;
  prop: Prop | null;
}

export const H = 1 / 120;

export class Level {
  readonly world: RAPIER.World;
  readonly events = new RAPIER.EventQueue(true);
  readonly surface = new Map<number, Surface>();
  readonly props: Prop[] = [];
  readonly propOf = new Map<number, Prop>();

  constructor(readonly data: LevelData, readonly kinds: Record<string, PropDef>) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = H;
    this.world.numSolverIterations = 6;
    for (const s of data.solids) this.solid(s);
    for (const p of data.props) this.addProp(p.kind, new Vector3(...p.at), p.yaw);
    this.world.step();
  }

  private desc(s: Shape): RAPIER.ColliderDesc | null {
    const d = s.box ? RAPIER.ColliderDesc.cuboid(...s.box) : s.cyl ? RAPIER.ColliderDesc.cylinder(...s.cyl) : RAPIER.ColliderDesc.convexHull(new Float32Array(s.hull!));
    if (!d) return null;
    if (s.at) d.setTranslation(...s.at);
    if (s.q) d.setRotation({ x: s.q[0], y: s.q[1], z: s.q[2], w: s.q[3] });
    return d;
  }
  solid(s: Shape): void {
    const d = this.desc(s);
    if (!d) return;
    const m = s.s ?? 'concrete';
    const c = this.world.createCollider(d.setFriction(SURFACE[m].friction).setRestitution(SURFACE[m].bounce).setCollisionGroups(groups(LAYER.WORLD, 0xffff)));
    this.surface.set(c.handle, m);
  }
  addProp(kind: string, at: Vector3, yaw = 0): Prop | null {
    const k = this.kinds[kind];
    if (!k) return null;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setLinearDamping(0.08).setAngularDamping(0.25).setCcdEnabled(true),
    );
    const p: Prop = { kind, body, surface: k.surface, mass: k.mass };
    for (const s of k.shapes) {
      const d = this.desc(s);
      if (!d) continue;
      const m = s.s ?? k.surface;
      const c = this.world.createCollider(
        d.setMass(k.mass / k.shapes.length).setFriction(SURFACE[m].friction).setRestitution(SURFACE[m].bounce + 0.05).setCollisionGroups(groups(LAYER.PROP, 0xffff)).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(k.mass * 40),
        body,
      );
      this.surface.set(c.handle, m);
      this.propOf.set(c.handle, p);
    }
    this.props.push(p);
    return p;
  }
  removeProp(p: Prop): void {
    for (let i = 0; i < p.body.numColliders(); i++) {
      const h = p.body.collider(i).handle;
      this.surface.delete(h);
      this.propOf.delete(h);
    }
    this.world.removeRigidBody(p.body);
    this.props.splice(this.props.indexOf(p), 1);
  }

  /** Nearest scenery / prop along a ray. */
  ray(o: Vector3, d: Vector3, max: number, mask = SOLID, skip?: RAPIER.RigidBody): Hit | null {
    const h = this.world.castRayAndGetNormal(new RAPIER.Ray(o, d), max, true, undefined, mask, undefined, skip);
    if (!h) return null;
    const handle = h.collider.handle;
    return { point: o.clone().addScaledVector(d, h.timeOfImpact), normal: new Vector3(h.normal.x, h.normal.y, h.normal.z), t: h.timeOfImpact, handle, surface: this.surface.get(handle) ?? 'body', prop: this.propOf.get(handle) ?? null };
  }
  /** Ground height under a point, or null over a drop. */
  ground(x: number, y: number, z: number, drop = 2.5): number | null {
    const h = this.world.castRay(_ray(x, y, z), drop, true, undefined, SOLID);
    return h ? y - h.timeOfImpact : null;
  }
  free(o: Vector3, d: Vector3, max: number): number {
    const h = this.world.castRay(new RAPIER.Ray(o, d), max, true, undefined, SOLID);
    return h ? h.timeOfImpact : max;
  }
  dispose(): void {
    this.events.free();
    this.world.free();
  }
}
const _r = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
const _ray = (x: number, y: number, z: number): RAPIER.Ray => ((_r.origin.x = x), (_r.origin.y = y), (_r.origin.z = z), _r);
export const tmpQ = new Quaternion();
