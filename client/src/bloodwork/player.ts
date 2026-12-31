/** The player: a capsule that walks, crouches, climbs steps and leans into loose things; or a free camera. */
import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { CHARS, groups, LAYER, type Level, type Surface } from './sim/level';
import { ownerOf } from './sim/ragdoll';
import { clamp, damp } from './sim/math';

const R = 0.28, TALL = 1.78, LOW = 1.22;
export class Player {
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  readonly eye = new Vector3();
  yaw = 0;
  pitch = 0;
  grounded = true;
  crouch = 0;
  fly = false;
  hp = 100;
  hurt = 0;
  speed = 0;
  sprinting = false;
  /** Distance walked, for steps and head movement. */
  stride = 0;
  readonly keys = new Set<string>();
  lookDX = 0;
  lookDY = 0;
  onStep: ((s: Surface, speed: number) => void) | null = null;
  onLand: ((s: Surface, speed: number) => void) | null = null;
  private body: RAPIER.RigidBody;
  private col: RAPIER.Collider;
  private cc: RAPIER.KinematicCharacterController;
  private h = TALL;
  private dip = 0;
  private dipV = 0;
  private smoothY = 0;
  private coyote = 0;
  private acc = 0;
  private from = new Vector3();
  private to = new Vector3();
  /** Someone on their feet whom the player just walked into, and how hard (m/s). */
  bumped: { handle: number; speed: number } | null = null;

  constructor(private level: Level, at: Vector3, look: Vector3) {
    const w = level.world;
    this.body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y + TALL / 2, at.z));
    this.col = w.createCollider(RAPIER.ColliderDesc.capsule(TALL / 2 - R, R).setFriction(0.2).setCollisionGroups(groups(LAYER.PLAYER, LAYER.WORLD | LAYER.PROP)), this.body);
    this.cc = w.createCharacterController(0.02);
    this.cc.enableAutostep(0.36, 0.12, true);
    this.cc.enableSnapToGround(0.3);
    this.cc.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    this.cc.setApplyImpulsesToDynamicBodies(true);
    this.cc.setCharacterMass(60);
    this.pos.copy(at);
    this.smoothY = at.y;
    this.yaw = Math.atan2(at.x - look.x, at.z - look.z);
    this.pitch = -0.06;
    this.tick(1 / 60, 0);
    this.from.copy(this.to);
    this.eye.copy(this.to);
  }
  /** Fixed 60 Hz steps with the eye blended between them, so any display rate looks smooth. */
  update(dt: number, move = 1): void {
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= 1 / 60) {
      this.acc -= 1 / 60;
      this.from.copy(this.to);
      this.tick(1 / 60, move);
    }
    this.eye.lerpVectors(this.from, this.to, this.acc * 60);
  }
  forward(out = new Vector3()): Vector3 {
    return out.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
  }
  look(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch - dy, -1.5, 1.5);
    this.lookDX += dx * 400;
    this.lookDY += dy * 400;
  }
  teleport(p: Vector3): void {
    this.pos.copy(p);
    this.smoothY = p.y;
    this.vel.set(0, 0, 0);
    this.place();
    this.to.set(p.x, p.y + this.h - 0.13, p.z);
    this.from.copy(this.to);
  }
  private place(): void {
    this.body.setTranslation({ x: this.pos.x, y: this.pos.y + this.h / 2, z: this.pos.z }, true);
    this.level.world.propagateModifiedBodyPositionsToColliders();
  }
  private under(): Surface {
    const h = this.level.ray(_v.copy(this.pos).setY(this.pos.y + 0.4), _d, 0.9);
    return h?.surface ?? 'concrete';
  }

  private tick(dt: number, move: number): void {
    const k = this.keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const low = !this.fly && (k.has('ControlLeft') || k.has('KeyC'));
    this.hurt = Math.max(0, this.hurt - dt * 0.8);
    this.sprinting = (k.has('ShiftLeft') || k.has('ShiftRight')) && f > 0 && !low;
    const sp = this.fly ? (k.has('ShiftLeft') ? 11 : 4.5) : (this.sprinting ? 5.4 : low ? 1.5 : 3.0) * move;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = -sy * f + cy * s, wz = -cy * f - sy * s;
    const n = Math.hypot(wx, wz);
    if (n > 0) (wx /= n), (wz /= n);
    if (this.fly) {
      const up = (k.has('Space') ? 1 : 0) - (k.has('ControlLeft') || k.has('KeyC') ? 1 : 0), fw = this.forward(_v);
      this.vel.lerp(_w.set(fw.x * f + cy * s, fw.y * f + up, fw.z * f - sy * s).multiplyScalar(sp), damp(9, dt));
      this.pos.addScaledVector(this.vel, dt);
      this.smoothY = this.pos.y;
      this.speed = 0;
      this.to.copy(this.pos).setY(this.pos.y + 1.64);
      this.place();
      return;
    }
    // Crouch only as far back up as there is room.
    let want = low ? LOW : TALL;
    if (want > this.h + 0.01 && this.level.free(_v.copy(this.pos).setY(this.pos.y + this.h - 0.1), _u, 0.75) < want - this.h + 0.14) want = this.h;
    if (Math.abs(want - this.h) > 0.004) {
      this.h += (want - this.h) * damp(12, dt);
      this.col.setHalfHeight(this.h / 2 - R);
      this.place();
    }
    this.crouch = (TALL - this.h) / (TALL - LOW);
    const acc = this.grounded ? (n > 0 ? 9 : 11) : 1.6;
    this.vel.x += (wx * sp - this.vel.x) * damp(acc, dt);
    this.vel.z += (wz * sp - this.vel.z) * damp(acc, dt);
    this.coyote = this.grounded ? 0.1 : this.coyote - dt;
    if (this.coyote > 0 && k.has('Space') && this.vel.y <= 0.1) {
      this.vel.y = 4.3;
      this.coyote = 0;
    }
    this.vel.y -= 12.5 * dt;
    const d = { x: this.vel.x * dt, y: this.vel.y * dt, z: this.vel.z * dt };
    this.cc.computeColliderMovement(this.col, d, undefined, groups(0xffff, LAYER.WORLD | LAYER.PROP | CHARS), (c) => ownerOf(c.handle)?.rag.upright ?? true);
    this.bumped = null;
    for (let i = 0; i < this.cc.numComputedCollisions(); i++) {
      const c = this.cc.computedCollision(i);
      if (c?.collider && ownerOf(c.collider.handle)) this.bumped = { handle: c.collider.handle, speed: Math.hypot(this.vel.x, this.vel.z) };
    }
    const m = this.cc.computedMovement(), was = this.grounded, vy = this.vel.y;
    this.grounded = this.cc.computedGrounded();
    if (this.grounded && this.vel.y < 0) this.vel.y = -0.6;
    if (m.y < d.y - 1e-4 && this.vel.y > 0) this.vel.y = 0;
    this.pos.add(m as Vector3);
    this.place();
    this.speed = Math.hypot(m.x, m.z) / Math.max(dt, 1e-3);
    if (this.grounded && !was && vy < -2) {
      this.dipV -= Math.min(1.6, -vy * 0.16);
      this.onLand?.(this.under(), -vy);
    }
    if (this.grounded) {
      const step = this.sprinting ? 1.25 : low ? 0.6 : 0.78, a = Math.floor(this.stride / step);
      this.stride += this.speed * dt;
      if (Math.floor(this.stride / step) !== a) this.onStep?.(this.under(), this.speed);
    }
    if (this.pos.y < -12) this.teleport(new Vector3(...(this.level.data.marks.start![0] as [number, number, number])));
    // Eyes: steps are smoothed, landings dip, walking sways a little.
    this.smoothY += (this.pos.y - this.smoothY) * (Math.abs(this.pos.y - this.smoothY) > 0.6 ? 1 : damp(16, dt));
    this.dipV += (-150 * this.dip - 17 * this.dipV) * dt;
    this.dip += this.dipV * dt;
    const w = Math.min(1, this.speed / 3) * (this.grounded ? 1 : 0), ph = (this.stride / (this.sprinting ? 1.25 : 0.78)) * Math.PI;
    this.to.set(this.pos.x + cy * Math.sin(ph) * 0.012 * w, this.smoothY + this.h - 0.13 + this.dip - Math.abs(Math.sin(ph)) * 0.022 * w, this.pos.z - sy * Math.sin(ph) * 0.012 * w);
  }
}
const _v = new Vector3(), _w = new Vector3(), _d = new Vector3(0, -1, 0), _u = new Vector3(0, 1, 0);
