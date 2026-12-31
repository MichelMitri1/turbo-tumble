/** One player's camera: chase, orbit, hood and driver views, kept out of walls and the ground. */
import * as THREE from 'three';
import type { CarView } from './render/carView';
import type { Statics } from './sim/statics';
import type { Heightfield } from './sim/heightfield';

export const CAM_MODES = ['Chase', 'Orbit', 'Hood', 'Driver'] as const;
const R = new THREE.Matrix4(),
  Q = new THREE.Quaternion(),
  Q2 = new THREE.Quaternion(),
  E = new THREE.Euler(),
  V = new THREE.Vector3();

export class CarCamera {
  readonly cam = new THREE.PerspectiveCamera(58, 1, 0.08, 6000);
  mode = 0;
  /** Baseline field of view from the settings. */
  fov = 58;
  shake = true;
  lookBack = false;
  private yaw = 0;
  private pitch = 0.135;
  private dist = 0;
  private clear = 1;
  private orbitYaw = 0;
  private orbitTimer = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private readonly target = new THREE.Vector3();
  private readonly want = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private fresh = true;
  private kick = 0;
  /** Smoothed acceleration along and across the car (m/s²): the camera hangs back and leans with it. */
  private ax = 0;
  private ay = 0;
  private lastV = 0;
  private t = 0;

  /** Jump to the car instead of gliding there (spawn, recovery, new car). */
  cut(yaw?: number): void {
    this.fresh = true;
    if (yaw !== undefined) this.yaw = yaw;
    this.orbitYaw = 0;
    this.lookYaw = this.lookPitch = 0;
  }

  next(): string {
    this.mode = (this.mode + 1) % CAM_MODES.length;
    this.fresh = true;
    this.lookYaw = this.lookPitch = 0;
    return CAM_MODES[this.mode]!;
  }

  /** Test and photo hook: hold a fixed view round the car. */
  hold(yaw: number, pitch: number, dist: number): void {
    this.mode = 1;
    this.orbitYaw = yaw;
    this.pitch = pitch;
    this.dist = dist;
    this.orbitTimer = 1e9;
    this.fresh = true;
  }

  update(dt: number, view: CarView, look: { x: number; y: number }, drag: { active: boolean; dx: number; dy: number; wheel: number } | null, statics: Statics, hf: Heightfield): void {
    const v = view.vehicle,
      f = v.frame,
      cam = this.cam;
    this.t += dt;
    const heading = Math.atan2(-f.fx, -f.fz);
    const mode = CAM_MODES[this.mode]!;
    const S = v.spec.shape;
    const len = S.zR - S.zF;
    const mdx = (drag?.dx ?? 0) + look.x * dt * 600,
      mdy = (drag?.dy ?? 0) + look.y * dt * 400;
    const wheel = drag?.wheel ?? 0;
    if (drag) drag.dx = drag.dy = drag.wheel = 0;
    // Impacts jolt the camera a little; more would hide the crash.
    if (this.shake && v.crashEnergy > 1500) this.kick = Math.min(0.12, this.kick + Math.log10(v.crashEnergy / 1000) * 0.02);
    this.kick *= Math.max(0, 1 - dt * 7);
    const jx = this.kick * Math.sin(this.t * 71),
      jy = this.kick * Math.sin(this.t * 53 + 1);

    if (mode === 'Chase' || mode === 'Orbit') {
      if (!this.dist) this.dist = len + 2.1;
      this.dist = Math.max(3, Math.min(40, this.dist * (1 + wheel * 0.1)));
      if (Math.abs(mdx) + Math.abs(mdy) > 0) {
        this.orbitYaw -= mdx * 0.005;
        this.pitch = Math.max(-0.15, Math.min(1.35, this.pitch + mdy * 0.004));
        this.orbitTimer = 2.5;
      }
      const upright = f.uy > 0.3;
      V.set(f.ox, f.oy + (upright ? 0.88 : 0.6), f.oz);
      if (this.fresh) this.target.copy(V);
      else {
        // The aim point follows closely along the ground and more softly up and down.
        this.target.x = V.x;
        this.target.z = V.z;
        this.target.y += (V.y - this.target.y) * Math.min(1, dt * 14);
      }
      if (mode === 'Chase') {
        // Look where the car is going: a blend of nose and direction of travel shows slides.
        let want = heading;
        if (v.speed > 6 && v.fwdSpeed > 0) {
          const r = v.st.refs.rear[1]! * 3;
          const travel = Math.atan2(-v.vel[r]!, -v.vel[r + 2]!);
          const slip = Math.atan2(Math.sin(travel - heading), Math.cos(travel - heading));
          want += Math.max(-0.5, Math.min(0.5, slip)) * 0.35;
        }
        const diff = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
        this.yaw += this.fresh ? diff : diff * (1 - Math.exp(-dt * (3.2 + Math.min(3, v.speed * 0.08))));
        if (this.orbitTimer > 0) this.orbitTimer -= dt;
        else {
          this.orbitYaw *= Math.max(0, 1 - dt * 2);
          this.pitch += (0.135 - this.pitch) * Math.min(1, dt * 1.5);
        }
      } else this.yaw = 0;
      const yaw = this.yaw + this.orbitYaw + (this.lookBack ? Math.PI : 0);
      const chase = mode === 'Chase' && !this.fresh && dt > 0;
      if (chase) {
        const r = v.st.refs.rear[1]! * 3,
          q = v.st.refs.front[1]! * 3;
        const turn = ((v.vel[q]! - v.vel[r]!) * f.rx + (v.vel[q + 2]! - v.vel[r + 2]!) * f.rz) / (v.spec.rearAxle - v.spec.frontAxle);
        const along = Math.max(-14, Math.min(14, (v.fwdSpeed - this.lastV) / dt));
        this.ax += (along - this.ax) * (1 - Math.exp(-dt * 3.5));
        this.ay += (Math.max(-12, Math.min(12, turn * v.fwdSpeed)) - this.ay) * (1 - Math.exp(-dt * 4));
      } else if (this.fresh) this.ax = this.ay = 0;
      this.lastV = v.fwdSpeed;
      const lean = mode === 'Chase' && !this.lookBack ? 1 : 0;
      const dist = this.dist * (S.top.reduce((m, p) => Math.max(m, p[1]), 0) > 1.75 ? 1.12 : 1) + this.ax * 0.055 * lean;
      const cp = Math.cos(this.pitch);
      this.want.set(Math.sin(yaw) * cp * dist, Math.sin(this.pitch) * dist + 0.35, Math.cos(yaw) * cp * dist);
      // Keep on this side of walls and decks: pull in at once, ease back out.
      const hit = statics.segment(this.target.x, this.target.y, this.target.z, this.want.x, this.want.y, this.want.z);
      const free = hit < 1 ? Math.max(0.22, hit - 0.4 / dist) : 1;
      this.clear = free < this.clear || this.fresh ? free : this.clear + (free - this.clear) * Math.min(1, dt * 3);
      cam.position.copy(this.target).addScaledVector(this.want, this.clear);
      // Stay above the ground between car and camera, not only below the lens.
      let gy = hf.height(cam.position.x, cam.position.z) + 0.5;
      const mx = (cam.position.x + this.target.x) / 2,
        mz = (cam.position.z + this.target.z) / 2;
      gy = Math.max(gy, 2 * (hf.height(mx, mz) + 0.35) - this.target.y);
      if (cam.position.y < gy) cam.position.y = gy;
      cam.position.x += jx * 0.4;
      cam.position.y += jy * 0.4;
      cam.up.set(0, 1, 0);
      cam.lookAt(this.target);
      cam.rotateZ(-this.ay * 0.0016 * lean);
      cam.fov = this.fov + Math.min(13, v.speed * 0.17);
      cam.near = 0.12;
    } else {
      this.lookYaw = Math.max(-2.4, Math.min(2.4, this.lookYaw - mdx * 0.004));
      this.lookPitch = Math.max(-0.9, Math.min(0.9, this.lookPitch - mdy * 0.004));
      if (!drag?.active && !look.x && !look.y) {
        this.lookYaw *= Math.max(0, 1 - dt * 3);
        this.lookPitch *= Math.max(0, 1 - dt * 3);
      }
      const hood = mode === 'Hood';
      if (hood) {
        const base = S.cabin[0];
        const y = S.top.reduce((b, p) => (Math.abs(p[0] - base) < Math.abs(b[0] - base) ? p : b), S.top[0]!)[1];
        V.set(0, y + 0.2, base - 0.12);
      } else V.copy(view.eye);
      R.set(f.rx, f.ux, -f.fx, 0, f.ry, f.uy, -f.fy, 0, f.rz, f.uz, -f.fz, 0, 0, 0, 0, 1);
      V.applyMatrix4(R);
      cam.position.set(f.ox + V.x, f.oy + V.y, f.oz + V.z);
      Q.setFromRotationMatrix(R);
      // The head is steadier than the chassis.
      if (this.fresh) this.quat.copy(Q);
      else this.quat.slerp(Q, 1 - Math.exp(-dt * 26));
      const yaw = this.lookYaw - (hood ? 0 : v.steer * 0.16) + (this.lookBack ? Math.PI : 0);
      cam.quaternion.copy(this.quat).multiply(Q2.setFromEuler(E.set(this.lookPitch - 0.05 + jy * 0.1, yaw + jx * 0.1, 0, 'YXZ')));
      cam.fov = hood ? this.fov + 6 : this.fov + 8;
      cam.near = hood ? 0.1 : 0.05;
    }
    this.fresh = false;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
