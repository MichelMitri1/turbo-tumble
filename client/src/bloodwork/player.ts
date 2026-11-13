/** First-person player: a kinematic capsule with a character controller, mouse look, noclip, pads. */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { GROUP, groups } from './ragdoll';
import type { World } from './world';

const EYE = 1.62;

export class Player {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = false;
  noclip = false;
  hp = 100;
  hurtT = 0;
  speed = 0;
  private body: RAPIER.RigidBody;
  private col: RAPIER.Collider;
  private cc: RAPIER.KinematicCharacterController;
  private padCd = 0;
  readonly keys = new Set<string>();
  lookDX = 0;
  lookDY = 0;
  onPad: ((label: string) => void) | null = null;

  constructor(private w: World) {
    const world = w.world;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(w.spawn.x, w.spawn.y + 0.9, w.spawn.z));
    this.col = world.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.3).setCollisionGroups(groups(GROUP.PLAYER, GROUP.WORLD | GROUP.PROP)), this.body);
    this.cc = world.createCharacterController(0.02);
    this.cc.enableAutostep(0.45, 0.2, true);
    this.cc.enableSnapToGround(0.3);
    this.cc.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.cc.setApplyImpulsesToDynamicBodies(true);
    this.cc.setCharacterMass(80);
    this.pos.copy(w.spawn);
    // Face the subject.
    const d = w.subjectSpawn.clone().sub(w.spawn);
    this.yaw = Math.atan2(-d.x, -d.z);
  }

  get eye(): THREE.Vector3 {
    return new THREE.Vector3(this.pos.x, this.pos.y + EYE, this.pos.z);
  }
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  look(dx: number, dy: number, sens: number): void {
    this.yaw -= dx * sens;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy * sens));
    this.lookDX += dx;
    this.lookDY += dy;
  }

  teleport(p: THREE.Vector3): void {
    this.pos.copy(p);
    this.vel.set(0, 0, 0);
    this.body.setTranslation({ x: p.x, y: p.y + 0.9, z: p.z }, true);
    this.body.setNextKinematicTranslation({ x: p.x, y: p.y + 0.9, z: p.z });
    this.padCd = 1;
  }

  update(dt: number, moveScale = 1): void {
    const k = this.keys;
    const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const s = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const sprint = k.has('ShiftLeft') || k.has('ShiftRight');
    const sp = (this.noclip ? (sprint ? 16 : 7) : sprint ? 6.4 : 4.1) * moveScale;
    const fx = -Math.sin(this.yaw),
      fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw),
      rz = -Math.sin(this.yaw);
    let wx = fx * f + rx * s,
      wz = fz * f + rz * s;
    const n = Math.hypot(wx, wz);
    if (n > 0) (wx /= n), (wz /= n);
    this.hurtT = Math.max(0, this.hurtT - dt);
    if (this.noclip) {
      const fw = this.forward();
      const up = (k.has('Space') ? 1 : 0) - (k.has('ControlLeft') || k.has('KeyC') ? 1 : 0);
      this.pos.addScaledVector(fw, f * sp * dt).add(new THREE.Vector3(rx * s * sp * dt, up * sp * dt, rz * s * sp * dt));
      this.vel.set(0, 0, 0);
      this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 0.9, z: this.pos.z });
      this.speed = 0;
      return;
    }
    const acc = this.grounded ? 14 : 3;
    this.vel.x += (wx * sp - this.vel.x) * Math.min(1, acc * dt);
    this.vel.z += (wz * sp - this.vel.z) * Math.min(1, acc * dt);
    this.vel.y -= 20 * dt;
    if (this.grounded && k.has('Space')) this.vel.y = 6.2;
    const want = { x: this.vel.x * dt, y: this.vel.y * dt, z: this.vel.z * dt };
    this.cc.computeColliderMovement(this.col, want, undefined, groups(0xffff, GROUP.WORLD | GROUP.PROP));
    const m = this.cc.computedMovement();
    this.grounded = this.cc.computedGrounded();
    if (this.grounded && this.vel.y < 0) this.vel.y = -1;
    if (m.y > want.y + 1e-4 && this.vel.y > 0) this.vel.y = Math.min(this.vel.y, m.y / dt);
    const t = this.body.translation();
    const nt = { x: t.x + m.x, y: t.y + m.y, z: t.z + m.z };
    this.body.setNextKinematicTranslation(nt);
    this.pos.set(nt.x, nt.y - 0.9, nt.z);
    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.pos.y < -30) this.teleport(this.w.spawn);
    // Pads.
    this.padCd -= dt;
    if (this.padCd <= 0)
      for (const p of this.w.pads)
        if (Math.hypot(this.pos.x - p.pos.x, this.pos.z - p.pos.z) < p.r && Math.abs(this.pos.y - p.pos.y) < 0.6) {
          this.teleport(p.to);
          this.onPad?.(p.label);
          break;
        }
  }
}
