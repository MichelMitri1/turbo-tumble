/**
 * What another player is simulating that we only need to see: arrows, tridents, pearls and
 * fireballs in flight, falling sand/gravel/anvils and lit TNT. The owner streams adds, moves and
 * removals; a ghost flies on its last velocity between updates and never touches the world (the
 * owner's blocks, damage and explosions arrive as their own messages).
 */
import * as T from 'three';
import { Entity, Arrow, Orb, FallingBlock, Tnt, type EntityHost } from '../entities';
import { ThrownTrident } from '../weapons';
import { Body, move } from '../physics';
import { itemGeometry, blockGeometry } from '../render/models';
import { defs, mk, B } from '../blocks';

export type GhostKind = 'arrow' | 'trident' | 'orb' | 'falling' | 'tnt';
/** How an owned entity is described to others (null: not shown to others). */
export function ghostOf(e: Entity): { t: GhostKind; look: string | number } | null {
  if (e instanceof Arrow) return { t: 'arrow', look: '' };
  if (e instanceof ThrownTrident) return { t: 'trident', look: e.stack.e && Object.keys(e.stack.e).length ? 1 : 0 };
  if (e instanceof Orb) return { t: 'orb', look: e.element };
  if (e instanceof FallingBlock) return { t: 'falling', look: e.v };
  if (e instanceof Tnt) return { t: 'tnt', look: e.fuse };
  return null;
}
const breathGeo = new T.IcosahedronGeometry(0.8, 1);

export class Ghost extends Entity {
  body: Body; obj: T.Mesh; private mat: T.ShaderMaterial | T.MeshBasicMaterial;
  private tx: number; private ty: number; private tz: number; private fuse = 0; private rot = 0; private pitch = 0;
  constructor(h: EntityHost, public kind: GhostKind, look: string | number, x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    super();
    const solid = kind === 'falling' || kind === 'tnt';
    this.body = new Body(solid ? 0.98 : 0.2, solid ? 0.98 : 0.2); this.body.set(x, y, z); this.body.vx = vx; this.body.vy = vy; this.body.vz = vz;
    this.tx = x; this.ty = y; this.tz = z;
    if (kind === 'orb' && look === 'breath') { this.mat = new T.MeshBasicMaterial({ color: 0xb46adc, transparent: true, opacity: 0.8 }); this.obj = new T.Mesh(breathGeo, this.mat); this.obj.scale.setScalar(0.35); return; }
    const m = h.r.makeObjectMaterial(); this.mat = m;
    if (kind === 'falling') this.obj = new T.Mesh(blockGeometry(Number(look)), m);
    else if (kind === 'tnt') { this.obj = new T.Mesh(blockGeometry(mk(B.tnt)), m); this.fuse = Number(look) || 80; }
    else if (kind === 'trident') { this.obj = new T.Mesh(itemGeometry('trident').geo, m); this.obj.scale.setScalar(1.15); if (look) m.uniforms.uGlint.value = 1; }
    else if (kind === 'orb') { this.obj = new T.Mesh(itemGeometry(look === 'pearl' ? 'ender_pearl' : look === 'bottle' ? 'experience_bottle' : 'fire_charge').geo, m); this.obj.scale.setScalar(0.35); }
    else { this.obj = new T.Mesh(itemGeometry('arrow').geo, m); this.obj.scale.setScalar(0.65); }
    this.obj.layers.enable(1);
  }
  /** The owner's latest position and velocity. */
  setMove(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const b = this.body; this.tx = x; this.ty = y; this.tz = z; b.vx = vx; b.vy = vy; b.vz = vz;
    if (Math.hypot(x - b.x, y - b.y, z - b.z) > 6) b.set(x, y, z);
  }
  tick(h: EntityHost): void {
    const b = this.body; this.age++; b.px = b.x; b.py = b.y; b.pz = b.z;
    if (this.age > 1300) { this.dead = true; return; }
    if (this.kind === 'falling' || this.kind === 'tnt') {
      move(h.world, b, b.vx, b.vy, b.vz); b.vy = b.onGround ? 0 : b.vy - 0.04;
      if (this.kind === 'tnt') { this.fuse = Math.max(0, this.fuse - 1); h.particles.smoke(b.x, b.y + 1.1, b.z, 1, 0.3, 0.05, 0.14); }
    } else {
      const nx = b.x + b.vx, ny = b.y + b.vy, nz = b.z + b.vz;
      if (defs[h.world.id(Math.floor(nx), Math.floor(ny), Math.floor(nz))]?.solid) { b.vx = b.vy = b.vz = 0; }
      else { b.x = nx; b.y = ny; b.z = nz; }
      if (this.kind === 'orb') { if (this.age % 2 === 0) h.particles.smoke(b.x, b.y, b.z, 1, 0.2, 0.02, 0.4); }
    }
    // Ease toward the owner's position (it is a step ahead of our prediction).
    this.tx += b.vx; this.ty += b.vy; this.tz += b.vz;
    b.x += (this.tx - b.x) * 0.3; b.y += (this.ty - b.y) * 0.3; b.z += (this.tz - b.z) * 0.3;
  }
  render(a: number, h: EntityHost): void {
    const [x, y, z] = this.body.lerp(a), b = this.body, solid = this.kind === 'falling' || this.kind === 'tnt';
    this.obj.position.set(x, y + (solid ? 0.5 : 0), z);
    if (this.kind === 'arrow' || this.kind === 'trident') {
      if (Math.hypot(b.vx, b.vy, b.vz) > 0.01) { this.rot = Math.atan2(b.vx, b.vz); this.pitch = Math.atan2(b.vy, Math.hypot(b.vx, b.vz)); }
      this.obj.rotation.set(0, this.rot, this.pitch - 0.8);
    } else if (this.kind === 'orb') this.obj.rotation.y = (this.age + a) * 0.3;
    if (this.mat instanceof T.ShaderMaterial) {
      const [s, bl] = this.lightOf(h); this.mat.uniforms.uLightOv.value.set(s, this.kind === 'tnt' ? Math.max(bl, 0.6) : bl, 0);
      if (this.kind === 'tnt') { this.obj.scale.setScalar(this.fuse < 10 ? 1 + (1 - this.fuse / 10) * 0.25 : 1); this.mat.uniforms.uFlash.value.w = Math.floor(this.fuse / 5) % 2 === 0 ? 0.75 : 0; }
    }
  }
  kill(): void { this.dead = true; }
  override dispose(): void { this.mat.dispose(); }
}
