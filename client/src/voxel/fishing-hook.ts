/** Cast projectile, floating bobber, bite cues, line and reeling. */
import * as T from 'three';
import { Entity, ItemEntity, Mob, type Entities, type EntityHost } from './entities';
import { Body, move } from './physics';
import { B, isWaterlike, type Stack } from './blocks';
import { levelOf } from './enchant';
import { FishingClock, fishingJungle, fishingLoot, fishingOpenWater, fishingSky } from './fishing';
import type { World } from './world';

const bobGeo = new T.BoxGeometry(.16, .16, .16);
const tipGeo = new T.BoxGeometry(.055, .12, .055);
export class FishingHook extends Entity {
  body = new Body(.25, .25);
  obj = new T.Group();
  readonly clock: FishingClock;
  readonly luck: number;
  state: 'flying' | 'bobbing' | 'hooked' = 'flying';
  hooked: Entity | null = null;
  private groundTicks = 0;
  private outOfWater = 0;
  private world: World;
  private bob = new T.Group();
  private line: T.Line;
  private linePositions = new T.Float32BufferAttribute(new Float32Array(17 * 3), 3);
  private red: T.MeshBasicMaterial;
  private white: T.MeshBasicMaterial;
  private side: number;
  constructor(private ents: Entities, rod: Stack, x: number, y: number, z: number, yaw: number, pitch: number, offhand = false) {
    super(); this.world = ents.h.world; this.side = offhand ? -1 : 1;
    this.clock = new FishingClock(levelOf(rod, 'lure')); this.luck = levelOf(rod, 'luck_of_the_sea');
    const b = this.body, vertical = Math.max(-5, Math.min(5, Math.tan(pitch))), length = Math.hypot(1, vertical);
    const force = (): number => .6 / length + .5 + (Math.random() - Math.random()) * .0103365;
    b.set(x + Math.cos(yaw) * .3 * this.side, y, z - Math.sin(yaw) * .3 * this.side);
    b.vx = -Math.sin(yaw) * force(); b.vy = vertical * force(); b.vz = -Math.cos(yaw) * force();
    this.red = new T.MeshBasicMaterial({ color: 0xd83c32 }); this.white = new T.MeshBasicMaterial({ color: 0xf3e7ce });
    this.bob.add(new T.Mesh(bobGeo, this.red));
    const tip = new T.Mesh(tipGeo, this.white); tip.position.y = .12; this.bob.add(tip);
    const lower = new T.Mesh(tipGeo, this.white); lower.position.y = -.12; this.bob.add(lower);
    const geo = new T.BufferGeometry(); geo.setAttribute('position', this.linePositions);
    this.line = new T.Line(geo, new T.LineBasicMaterial({ color: 0x222124 })); this.line.frustumCulled = false;
    this.obj.add(this.bob, this.line); this.obj.frustumCulled = false;
  }
  override dispose(): void {
    super.dispose(); this.line.geometry.dispose(); (this.line.material as T.Material).dispose();
  }
  private ownerValid(h: EntityHost): boolean {
    const p = h.player, b = this.body;
    return p.alive && h.world === this.world && (p.heldId() === 'fishing_rod' || p.inv?.[40]?.id === 'fishing_rod') && Math.hypot(b.x - p.body.x, b.y - p.body.y, b.z - p.body.z) <= 32 && h.world.loaded(b.x, b.z);
  }
  tick(h: EntityHost): void {
    const b = this.body, w = h.world;
    b.px = b.x; b.py = b.y; b.pz = b.z; this.age++;
    if (!this.ownerValid(h)) { this.dead = true; return; }
    if (this.hooked) {
      if (!this.hooked.dead) { const t = this.hooked.body; b.x = t.x; b.y = t.y + t.h * .8; b.z = t.z; return; }
      this.hooked = null; this.state = 'flying';
    }
    if (b.onGround) { if (++this.groundTicks >= 1200) this.dead = true; } else this.groundTicks = 0;
    let wet = isWaterlike(w.at(b.x, b.y, b.z) >> 4);
    if (this.state === 'flying') {
      // Substeps prevent a fast cast passing through plants, walls or thin water.
      const steps = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy, b.vz) / .1));
      const vx = b.vx / steps, vy = b.vy / steps, vz = b.vz / steps;
      for (let i = 0; i < steps; i++) {
        const target = this.ents.list.find(e => e !== this && !e.dead && (e instanceof ItemEntity || e instanceof Mob) && Math.abs(e.body.x - b.x) < e.body.w / 2 + .125 && Math.abs(e.body.z - b.z) < e.body.w / 2 + .125 && b.y >= e.body.y - .125 && b.y <= e.body.y + e.body.h + .125);
        if (target) { this.hooked = target; this.state = 'hooked'; b.vx = b.vy = b.vz = 0; return; }
        move(w, b, vx, vy, vz);
        wet = isWaterlike(w.at(b.x, b.y, b.z) >> 4);
        if (wet) {
          this.state = 'bobbing'; b.vx *= .3; b.vy *= .2; b.vz *= .3;
          h.particles.splash(b.x, b.y + .1, b.z, 3); break;
        }
        if (b.collidedH || b.onGround) { b.vx = b.vy = b.vz = 0; break; }
      }
      if (!wet) b.vy -= .03;
    } else {
      if (wet) {
        this.outOfWater = Math.max(0, this.outOfWater - 1);
        const x = Math.floor(b.x), y = Math.floor(b.y), z = Math.floor(b.z), v = w.get(x, y, z);
        const surface = y + (isWaterlike(w.id(x, y + 1, z)) ? 1 : v >> 4 !== B.water || (v & 15) === 0 || (v & 15) >= 8 ? 8 / 9 : (8 - (v & 15)) / 9);
        let dy = b.y + b.vy - surface;
        if (Math.abs(dy) < .01) dy += Math.sign(dy) * .1;
        b.vx *= .9; b.vz *= .9; b.vy -= dy * Math.random() * .2;
        const wasBiting = this.clock.bite > 0;
        const sky = fishingSky(w, x, y + 1, z);
        const phase = this.clock.tick(sky, sky && !!h.rainAt?.(x, y + 1, z), () => this.outOfWater < 10 && fishingOpenWater(w, x, y, z));
        if (phase === 'bite') {
          if (!wasBiting) {
            b.vy = -.4 * (.6 + Math.random() * .4);
            h.sound.play('fishing_bite', b.x, b.y, b.z, .25);
            h.particles.splash(b.x, surface, b.z, 6);
            for (let i = 0; i < 4; i++) h.particles.bubble(b.x, surface - .1, b.z);
          } else b.vy -= .1 * Math.random() * Math.random();
        } else if (phase === 'approach') {
          const d = this.clock.approach * .1, a = this.clock.angle;
          const px = b.x + Math.sin(a) * d, pz = b.z + Math.cos(a) * d;
          if (isWaterlike(w.at(px, surface - .1, pz) >> 4)) {
            h.particles.fishingWake(px, surface + .01, pz, Math.sin(a), Math.cos(a));
            if (Math.random() < .15) h.particles.bubble(px, surface - .1, pz);
          }
        } else if (phase === 'wait') {
          const t = this.clock.wait, chance = .15 + (t < 20 ? (20 - t) * .05 : t < 40 ? (40 - t) * .02 : t < 60 ? (60 - t) * .01 : 0);
          if (Math.random() < chance) {
            const a = Math.random() * Math.PI * 2, d = 2.5 + Math.random() * 3.5, px = b.x + Math.sin(a) * d, pz = b.z + Math.cos(a) * d;
            if (isWaterlike(w.at(px, surface - .1, pz) >> 4)) h.particles.splash(px, surface, pz, 2 + Math.floor(Math.random() * 2));
          }
        }
      } else { this.outOfWater = Math.min(10, this.outOfWater + 1); b.vy -= .03; if (this.outOfWater >= 10) this.clock.openWater = false; }
      move(w, b, b.vx, b.vy, b.vz);
    }
    b.vx *= .92; b.vy *= .92; b.vz *= .92;
  }
  /** Return rod damage; casting/empty retrieval cost zero, loot 1, ground 2,
   * hooked dropped item 3, hooked living mob 5. Unbreaking is applied by Player. */
  retrieve(): number {
    const h = this.ents.h, b = this.body, p = h.player.body;
    if (this.dead || !this.ownerValid(h)) { this.dead = true; return 0; }
    let damage = 0;
    const dx = p.x - b.x, dy = p.y - b.y, dz = p.z - b.z;
    if (this.hooked && !this.hooked.dead) {
      this.hooked.body.vx += dx * .1; this.hooked.body.vy += dy * .1; this.hooked.body.vz += dz * .1;
      damage = this.hooked instanceof ItemEntity ? 3 : 5;
    } else if (this.clock.bite > 0) {
      const x = Math.floor(b.x), z = Math.floor(b.z);
      const loot = fishingLoot(Math.random, this.luck, this.clock.openWater, fishingJungle(h.world.gen.biomeName(x, z)));
      this.ents.drop(loot, b.x, b.y, b.z, dx * .1, dy * .1 + Math.sqrt(Math.hypot(dx, dy, dz)) * .08, dz * .1);
      this.ents.xp(p.x, p.y + .5, p.z + .5, 1 + Math.floor(Math.random() * 6));
      damage = 1;
    }
    if (b.onGround) damage = 2;
    this.dead = true; this.obj.visible = false;
    return damage;
  }
  render(a: number, h: EntityHost): void {
    const [x, y, z] = this.body.lerp(a); this.bob.position.set(x, y, z);
    const p = h.player, eye = p.eyePos?.(a) ?? [p.body.x, p.body.y + 1.62, p.body.z];
    const cam = h.r.camera, hand = new T.Vector3(.38 * this.side, -.28, -.6).applyQuaternion(cam.quaternion).add(new T.Vector3(...eye));
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      this.linePositions.setXYZ(i, hand.x + (x - hand.x) * t, hand.y + (y - hand.y) * (t * t + t) * .5 + .04, hand.z + (z - hand.z) * t);
    }
    this.linePositions.needsUpdate = true;
    const light = .3 + h.world.sky(Math.floor(x), Math.floor(y + 1), Math.floor(z)) / 15 * .7;
    this.red.color.setRGB(.7 * light, .06 * light, .03 * light); this.white.color.setRGB(light, light * .9, light * .75);
  }
}
