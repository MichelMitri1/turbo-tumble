/**
 * Thrown tridents (Loyalty, Channeling, Impaling) and lightning bolts, following Java Edition.
 * Tridents fly with 0.05 gravity and 0.99 drag (in water too), bounce off what they hit, stick in
 * blocks, and Loyalty pulls them back to the thrower. Bolts strike with a jagged flickering column,
 * hurt and ignite everything within 3 blocks, start fires and convert pigs and villagers.
 */
import * as T from 'three';
import { Body } from './physics';
import { B, defs, mk, type Stack } from './blocks';
import { Entity, Mob, type Entities, type EntityHost } from './entities';
import { itemGeometry } from './render/models';
import { levelOf, AQUATIC } from './enchant';
import { TRIDENT_THROW_DAMAGE, loyaltyPull, mobArmorDamage, LIGHTNING_DAMAGE } from './combat';

const TIP = new T.Vector3(1, 1, 0).normalize(), DIR = new T.Vector3();

export class ThrownTrident extends Entity {
  body = new Body(0.5, 0.5); obj: T.Mesh; private mat: T.ShaderMaterial;
  stuck = false; dealt = false; returning = false;
  private ground = 0; private returnSound = false; private q = new T.Quaternion(); private stuckAt: [number, number, number] = [0, 0, 0];
  readonly loyalty: number;
  /**
   * @param slot  inventory slot it was thrown from (it comes back there if still empty)
   * @param creative thrown in Creative: nothing was taken, so picking it up gives nothing back
   */
  constructor(private ents: Entities, public stack: Stack, x: number, y: number, z: number, vx: number, vy: number, vz: number, public fromPlayer: boolean, public slot = -1, public creative = false) {
    super();
    this.body.set(x, y, z); this.body.vx = vx; this.body.vy = vy; this.body.vz = vz;
    this.mat = ents.h.r.makeObjectMaterial(); this.mat.uniforms.uGlint.value = stack.e && Object.keys(stack.e).length ? 1 : 0;
    this.obj = new T.Mesh(itemGeometry('trident').geo, this.mat); this.obj.scale.setScalar(1.15); this.obj.layers.enable(1);
    this.loyalty = fromPlayer ? levelOf(stack, 'loyalty') : 0;
    this.aim();
  }
  private aim(): void { const b = this.body; DIR.set(b.vx, b.vy, b.vz); if (DIR.lengthSq() > 1e-6) this.q.setFromUnitVectors(TIP, DIR.normalize()); }
  /** Back into the thrower's hands: the original slot if free, otherwise anywhere. */
  private pickup(h: EntityHost): boolean {
    const p = h.player;
    if (!p.alive) return false;
    if (this.creative || !this.fromPlayer) { this.dead = true; return true; }
    if (!p.put?.(this.slot, this.stack) && p.give(this.stack) > 0) return false;
    h.sound.play('pop', this.body.x, this.body.y, this.body.z, 0.5, 1.4); this.dead = true; return true;
  }
  tick(h: EntityHost): void {
    this.age++; const b = this.body, p = h.player; b.px = b.x; b.py = b.y; b.pz = b.z;
    if (!this.fromPlayer && (this.stuck || this.dealt) && this.age > 200) { this.dead = true; return; }
    if (this.loyalty && (this.dealt || (this.stuck && this.ground > 4) || b.y < -20)) this.returning = true;
    if (this.returning) {
      if (!p.alive) { this.returning = false; this.stuck = false; this.dropAsItem(h); return; }
      const [ex, ey, ez] = p.eyePos?.() ?? [p.body.x, p.body.y + 1.6, p.body.z];
      const dx = ex - b.x, dy = ey - b.y, dz = ez - b.z, len = Math.hypot(dx, dy, dz) || 1, k = loyaltyPull(this.loyalty);
      b.y += dy * 0.015 * this.loyalty;
      b.vx = b.vx * 0.95 + dx / len * k; b.vy = b.vy * 0.95 + dy / len * k; b.vz = b.vz * 0.95 + dz / len * k;
      if (!this.returnSound) { this.returnSound = true; h.sound.play('trident_return', b.x, b.y, b.z, 0.8); }
      b.x += b.vx; b.y += b.vy; b.z += b.vz; this.aim();
      if (len < 1.4) this.pickup(h);
      return;
    }
    if (this.stuck) {
      this.ground++;
      // Falls again if the block it is stuck in goes away.
      if (!defs[h.world.id(...this.stuckAt)].solid) { this.stuck = false; b.vx = b.vy = b.vz = 0; }
      else { if (this.fromPlayer && this.age > 10 && Math.hypot(b.x - p.body.x, b.y - p.body.y - 0.9, b.z - p.body.z) < 1.6) this.pickup(h); return; }
    }
    const len = Math.hypot(b.vx, b.vy, b.vz);
    if (len > 1e-4) {
      const dx = b.vx / len, dy = b.vy / len, dz = b.vz / len, wall = h.world.ray(b.x, b.y, b.z, dx, dy, dz, len), reach = wall ? wall.dist : len;
      if (!this.dealt) {
        if (this.fromPlayer) {
          const hit = this.ents.rayMob(b.x, b.y, b.z, dx, dy, dz, reach);
          if (hit && this.strike(h, hit.mob)) return;
        } else if (p.alive && !p.creative) {
          const pb = p.body, t = rayBox(b.x, b.y, b.z, dx, dy, dz, reach, pb.x - 0.3, pb.y, pb.z - 0.3, pb.x + 0.3, pb.y + pb.h, pb.z + 0.3);
          if (t >= 0) { p.hurt(TRIDENT_THROW_DAMAGE, b.x - dx, b.z - dz, 'trident'); this.bounce(h); return; }
        }
      }
      if (wall) {
        b.x += dx * Math.max(0, wall.dist - 0.05); b.y += dy * Math.max(0, wall.dist - 0.05); b.z += dz * Math.max(0, wall.dist - 0.05);
        this.aim(); this.stuck = true; this.ground = 0; this.stuckAt = [wall.x, wall.y, wall.z]; b.vx = b.vy = b.vz = 0;
        h.sound.play('trident_hit_ground', b.x, b.y, b.z, 0.9); return;
      }
    }
    b.x += b.vx; b.y += b.vy; b.z += b.vz;
    // Tridents keep their speed in water (0.99 either way).
    b.vx *= 0.99; b.vz *= 0.99; b.vy = b.vy * 0.99 - 0.05;
    if (h.world.at(b.x, b.y, b.z) >> 4 === B.water && this.age % 2 === 0) h.particles.bubble(b.x, b.y, b.z);
    if (!this.dealt) this.aim();
    if (b.y < -64) { if (!this.loyalty) this.dead = true; }
  }
  private bounce(h: EntityHost): void { const b = this.body; this.dealt = true; b.vx *= -0.01; b.vy *= -0.1; b.vz *= -0.01; h.sound.play('trident_hit', b.x, b.y, b.z); }
  /** Hit a mob: 8 + Impaling vs aquatic mobs; Channeling calls lightning onto it in a thunderstorm. */
  private strike(h: EntityHost, mob: Mob): boolean {
    if (mob.kind === 'enderman' && mob.teleport(h)) return false;
    const imp = levelOf(this.stack, 'impaling'), b = this.body;
    let dmg = TRIDENT_THROW_DAMAGE + (imp && AQUATIC.has(mob.kind) ? 2.5 * imp : 0);
    dmg = mobArmorDamage(mob.kind, dmg);
    mob.lastPlayerHit = mob.age;
    if (!mob.hurt(h, dmg, b.x - b.vx * 4, b.z - b.vz * 4, 0.4)) { this.bounce(h); return true; }
    this.bounce(h);
    const mb = mob.body;
    if (levelOf(this.stack, 'channeling') && h.thundering?.() && h.world.sky(Math.floor(mb.x), Math.floor(mb.y + mb.h), Math.floor(mb.z)) === 15) {
      h.strike?.(mb.x, mb.y, mb.z); h.sound.play('trident_thunder', mb.x, mb.y, mb.z, 1);
    }
    return true;
  }
  private dropAsItem(h: EntityHost): void { if (this.fromPlayer && !this.creative) this.ents.drop(this.stack, this.body.x, this.body.y, this.body.z, 0, 0.1, 0, 10); this.dead = true; void h; }
  render(a: number, h: EntityHost): void {
    const [x, y, z] = this.body.lerp(a); this.obj.position.set(x, y, z); this.obj.quaternion.copy(this.q);
    const [sky, light] = this.lightOf(h, 0); this.mat.uniforms.uLightOv.value.set(sky, light, 0);
  }
}

/** Slab test of a ray against an axis-aligned box: distance, or -1 on a miss. */
export function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  const o = [ox, oy, oz], d = [dx, dy, dz], lo = [x0, y0, z0], hi = [x1, y1, z1];
  let t0 = 0, t1 = reach;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) return -1; continue; }
    let ta = (lo[a] - o[a]) / d[a], tb = (hi[a] - o[a]) / d[a]; if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) return -1;
  }
  return t0;
}

// ── Lightning ────────────────────────────────────────────────────────────────────────────────────
const boltMats = [0.22, 0.35, 0.6, 0.95].map((o) => new T.MeshBasicMaterial({ color: 0xc8d0ff, transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
const unitBox = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

export class Lightning extends Entity {
  body = new Body(0.1, 0.1); obj = new T.Group();
  private life = 2; private flashes = 1 + Math.floor(Math.random() * 3);
  private hit = new Set<Mob>(); private playerHit = false;
  constructor(private ents: Entities, x: number, y: number, z: number, public visualOnly = false) {
    super(); this.body.set(x, y, z); this.body.px = x; this.body.py = y; this.body.pz = z; this.build();
  }
  /** Java-style bolt: four nested glowing layers following one jagged path, with a few side branches. */
  private build(): void {
    this.obj.clear();
    const seg = 10, rise = 9, path: [number, number][] = [[0, 0]];
    for (let i = 1; i <= seg; i++) { const [px, pz] = path[i - 1]; path.push([px + (Math.random() - 0.5) * 2.2, pz + (Math.random() - 0.5) * 2.2]); }
    const piece = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w: number, layer: number): void => {
      const m = new T.Mesh(unitBox, boltMats[layer]), len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
      m.position.set(x0, y0, z0); m.scale.set(w, len, w);
      m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize());
      this.obj.add(m);
    };
    for (let layer = 0; layer < 4; layer++) {
      const w = 0.12 + (3 - layer) * 0.14;
      for (let i = 0; i < seg; i++) piece(path[i][0], i * rise, path[i][1], path[i + 1][0], (i + 1) * rise, path[i + 1][1], w, layer);
      // Branches peel off the lower part of the bolt.
      if (layer > 0) for (let k = 0; k < 2; k++) {
        const i = 1 + Math.floor(Math.random() * 4), [bx, bz] = path[i]; let x = bx, z = bz, y = i * rise;
        for (let j = 0; j < 3; j++) { const nx = x + (Math.random() - 0.5) * 3, nz = z + (Math.random() - 0.5) * 3, ny = y + rise * 0.6; piece(x, y, z, nx, ny, nz, w * 0.6, layer); x = nx; z = nz; y = ny; }
      }
    }
  }
  private effects(h: EntityHost): void {
    const b = this.body, w = h.world;
    // Fire where it lands and on up to four blocks around it.
    for (let i = 0; i < 5; i++) {
      const x = Math.floor(b.x) + (i ? Math.floor(Math.random() * 3) - 1 : 0), z = Math.floor(b.z) + (i ? Math.floor(Math.random() * 3) - 1 : 0);
      for (let y = Math.floor(b.y) + 1; y >= Math.floor(b.y) - 1; y--) {
        if (w.get(x, y, z) === 0 && defs[w.id(x, y - 1, z)].solid) { w.set(x, y, z, mk(B.fire)); break; }
      }
    }
  }
  private zap(h: EntityHost): void {
    const b = this.body, p = h.player;
    for (const m of this.ents.mobs) {
      if (this.hit.has(m) || m.deathTime > 0 || m.kind === 'ender_dragon') continue;
      const mb = m.body;
      if (Math.abs(mb.x - b.x) > 3 + mb.w / 2 || Math.abs(mb.z - b.z) > 3 + mb.w / 2 || mb.y > b.y + 6 || mb.y + mb.h < b.y - 3) continue;
      this.hit.add(m);
      const into = m.kind === 'pig' ? 'zombified_piglin' : m.kind === 'villager' ? 'witch' : null;
      if (into) { m.dead = true; const n = this.ents.add(new Mob(h, into, mb.x, mb.y, mb.z)); n.yaw = m.yaw; h.particles.smoke(mb.x, mb.y + 1, mb.z, 12, 0.3, 0.3); continue; }
      if (m.kind === 'creeper') m.charged = true;
      m.hurtTime = 0; m.hurt(h, LIGHTNING_DAMAGE, b.x, b.z, 0); m.ignite(160);
    }
    const pb = p.body;
    if (!this.playerHit && p.alive && Math.abs(pb.x - b.x) < 3.3 && Math.abs(pb.z - b.z) < 3.3 && pb.y < b.y + 6 && pb.y + pb.h > b.y - 3) {
      this.playerHit = true; p.hurt(LIGHTNING_DAMAGE, undefined, undefined, 'lightning'); p.ignite?.(160);
    }
  }
  tick(h: EntityHost): void {
    this.age++;
    if (this.life === 2) {
      const p = h.player.body, d = Math.hypot(p.x - this.body.x, p.z - this.body.z);
      h.flash?.();
      h.sound.play('lightning_impact', this.body.x, this.body.y, this.body.z, 1.2);
      // Thunder rolls in a moment later the further away it struck.
      setTimeout(() => h.sound.play('thunder', undefined, undefined, undefined, Math.max(0.35, 1 - d / 160)), Math.min(2500, d * 12));
      if (!this.visualOnly) this.effects(h);
    }
    this.life--;
    if (this.life < 0) {
      if (this.flashes === 0) { this.dead = true; return; }
      if (this.life < -Math.floor(Math.random() * 10)) { this.flashes--; this.life = 1; this.build(); if (!this.visualOnly && Math.random() < 0.5) this.effects(h); h.flash?.(); }
    }
    if (this.life >= 0 && !this.visualOnly) this.zap(h);
  }
  render(_a: number, _h: EntityHost): void { const b = this.body; this.obj.position.set(b.x, b.y, b.z); this.obj.visible = this.life >= 0; }
  override dispose(): void { this.obj.clear(); }
}
