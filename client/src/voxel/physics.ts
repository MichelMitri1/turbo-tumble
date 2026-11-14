/**
 * Tick-based (20 Hz) AABB physics shared by the player, mobs, item drops and falling blocks.
 * Constants follow the familiar feel: 0.08 gravity, 0.98 drag, 0.42 jump, 0.6 step-up.
 */
import { B, defs, isWaterlike } from './blocks';
import type { World } from './world';

export class Body {
  x = 0; y = 0; z = 0; px = 0; py = 0; pz = 0;
  vx = 0; vy = 0; vz = 0;
  onGround = false; collidedH = false; inWater = false; inLava = false; onLadder = false;
  step = 0; fallDist = 0;
  constructor(public w: number, public h: number) {}
  set(x: number, y: number, z: number): void { this.x = this.px = x; this.y = this.py = y; this.z = this.pz = z; }
  lerp(a: number): [number, number, number] { return [this.px + (this.x - this.px) * a, this.py + (this.y - this.py) * a, this.pz + (this.z - this.pz) * a]; }
}

const bx: number[] = [];
function clip(axis: number, d: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  const E = 1e-7;
  for (let i = 0; i < bx.length; i += 6) {
    if (axis === 1) {
      if (x1 <= bx[i] + E || x0 >= bx[i + 3] - E || z1 <= bx[i + 2] + E || z0 >= bx[i + 5] - E) continue;
      if (d > 0 && y1 <= bx[i + 1] + E) d = Math.min(d, bx[i + 1] - y1); else if (d < 0 && y0 >= bx[i + 4] - E) d = Math.max(d, bx[i + 4] - y0);
    } else if (axis === 0) {
      if (y1 <= bx[i + 1] + E || y0 >= bx[i + 4] - E || z1 <= bx[i + 2] + E || z0 >= bx[i + 5] - E) continue;
      if (d > 0 && x1 <= bx[i] + E) d = Math.min(d, bx[i] - x1); else if (d < 0 && x0 >= bx[i + 3] - E) d = Math.max(d, bx[i + 3] - x0);
    } else {
      if (x1 <= bx[i] + E || x0 >= bx[i + 3] - E || y1 <= bx[i + 1] + E || y0 >= bx[i + 4] - E) continue;
      if (d > 0 && z1 <= bx[i + 2] + E) d = Math.min(d, bx[i + 2] - z1); else if (d < 0 && z0 >= bx[i + 5] - E) d = Math.max(d, bx[i + 5] - z0);
    }
  }
  return d;
}
function sweep(b: Body, dx: number, dy: number, dz: number): [number, number, number] {
  const hw = b.w / 2;
  let x0 = b.x - hw, y0 = b.y, z0 = b.z - hw, x1 = b.x + hw, y1 = b.y + b.h, z1 = b.z + hw;
  const ry = clip(1, dy, x0, y0, z0, x1, y1, z1); y0 += ry; y1 += ry;
  const rx = clip(0, dx, x0, y0, z0, x1, y1, z1); x0 += rx; x1 += rx;
  const rz = clip(2, dz, x0, y0, z0, x1, y1, z1);
  return [rx, ry, rz];
}
/** True if nothing solid overlaps the body's box at an offset. */
export function free(world: World, b: Body, ox: number, oy: number, oz: number, h = b.h): boolean {
  const hw = b.w / 2 - 1e-4, out: number[] = [];
  world.boxes(b.x + ox - hw, b.y + oy, b.z + oz - hw, b.x + ox + hw, b.y + oy + h, b.z + oz + hw, out);
  for (let i = 0; i < out.length; i += 6) if (b.x + ox + hw > out[i] && b.x + ox - hw < out[i + 3] && b.y + oy + h > out[i + 1] + 1e-4 && b.y + oy < out[i + 4] - 1e-4 && b.z + oz + hw > out[i + 2] && b.z + oz - hw < out[i + 5]) return false;
  return true;
}

/** Move with collision. `edge` keeps a sneaking body from walking off ledges. */
export function move(world: World, b: Body, dx: number, dy: number, dz: number, edge = false): void {
  if (edge && b.onGround) {
    const s = 0.05;
    while (dx !== 0 && free(world, b, dx, -0.6, 0)) dx = Math.abs(dx) <= s ? 0 : dx - Math.sign(dx) * s;
    while (dz !== 0 && free(world, b, 0, -0.6, dz)) dz = Math.abs(dz) <= s ? 0 : dz - Math.sign(dz) * s;
    while (dx !== 0 && dz !== 0 && free(world, b, dx, -0.6, dz)) { dx = Math.abs(dx) <= s ? 0 : dx - Math.sign(dx) * s; dz = Math.abs(dz) <= s ? 0 : dz - Math.sign(dz) * s; }
  }
  const hw = b.w / 2, st = b.step;
  world.boxes(b.x - hw + Math.min(0, dx) - 0.01, b.y + Math.min(0, dy) - 0.01, b.z - hw + Math.min(0, dz) - 0.01, b.x + hw + Math.max(0, dx) + 0.01, b.y + b.h + Math.max(0, dy, st) + 0.01, b.z + hw + Math.max(0, dz) + 0.01, bx);
  let [rx, ry, rz] = sweep(b, dx, dy, dz);
  const landed = dy < 0 && ry !== dy;
  if (st > 0 && (b.onGround || landed) && (rx !== dx || rz !== dz)) {
    // Try again from a stepped-up position and keep whichever travels further.
    const sx = b.x, sy = b.y, sz = b.z;
    const up = clip(1, st, sx - hw, sy, sz - hw, sx + hw, sy + b.h, sz + hw);
    b.y += up;
    const [ux, , uz] = sweep(b, dx, 0, dz);
    b.x += ux; b.z += uz;
    const down = clip(1, -up + Math.min(0, dy), b.x - hw, b.y, b.z - hw, b.x + hw, b.y + b.h, b.z + hw);
    b.x = sx; b.y = sy; b.z = sz;
    if (ux * ux + uz * uz > rx * rx + rz * rz + 1e-9) { rx = ux; rz = uz; ry = up + down; }
  }
  b.x += rx; b.y += ry; b.z += rz;
  b.collidedH = Math.abs(rx - dx) > 1e-6 || Math.abs(rz - dz) > 1e-6;
  const yBlocked = Math.abs(ry - dy) > 1e-6;
  b.onGround = dy < 0 && yBlocked;
  if (Math.abs(rx - dx) > 1e-6) b.vx = 0;
  if (Math.abs(rz - dz) > 1e-6) b.vz = 0;
  if (yBlocked) b.vy = 0;
  if (ry < 0) b.fallDist -= ry;
  // Fluids / ladders
  b.inWater = b.inLava = b.onLadder = false;
  for (let y = Math.floor(b.y + 0.05); y <= Math.floor(b.y + b.h * 0.6); y++) for (let z = Math.floor(b.z - hw + 0.05); z <= Math.floor(b.z + hw - 0.05); z++) for (let x = Math.floor(b.x - hw + 0.05); x <= Math.floor(b.x + hw - 0.05); x++) {
    const id = world.id(x, y, z);
    if (isWaterlike(id)) b.inWater = true; else if (id === B.lava) b.inLava = true;
  }
  const feet = world.id(Math.floor(b.x), Math.floor(b.y + 0.1), Math.floor(b.z));
  if (defs[feet].climbable) b.onLadder = true;
  if (b.inWater || b.onLadder) b.fallDist = 0;
}

/** Apply input acceleration in the body's yaw frame. */
export function accelerate(b: Body, strafe: number, forward: number, yaw: number, a: number): void {
  let len = Math.hypot(strafe, forward);
  if (len < 1e-4) return;
  len = a / Math.max(len, 1);
  strafe *= len; forward *= len;
  const s = Math.sin(yaw), c = Math.cos(yaw);
  b.vx += strafe * c - forward * s; b.vz += -forward * c - strafe * s;
}

/** One tick of walking / swimming / climbing. `speed` is blocks-per-tick top walking speed. */
/** `mods`: Depth Strider / Soul Speed levels of the mover's boots. */
export function travel(world: World, b: Body, strafe: number, forward: number, yaw: number, speed: number, jump: boolean, sneak: boolean, mods?: { depth?: number; soul?: number; swimming?: boolean; pitch?: number }): void {
  b.px = b.x; b.py = b.y; b.pz = b.z;
  if (b.inWater || b.inLava) {
    const swimming = b.inWater && mods?.swimming;
    // Depth Strider blends water friction/acceleration toward walking values.
    let ds = b.inWater ? Math.min(3, mods?.depth ?? 0) / 3 : 0; if (!b.onGround) ds *= 0.5;
    const swimA = 0.02 * (speed / 0.2158);
    accelerate(b, strafe, forward * (swimming ? Math.cos(mods?.pitch ?? 0) : 1), yaw, swimming ? 0.045 + ds * 0.015 : swimA + (speed * 0.4633 - swimA) * ds);
    if (swimming) b.vy += Math.sin(mods?.pitch ?? 0) * forward * 0.045 - b.vy * 0.08;
    if (sneak) b.vy -= 0.04;
    if (jump) b.vy += 0.04;
    const wasY = b.y;
    move(world, b, b.vx, b.vy, b.vz);
    const drag = b.inLava ? 0.5 : swimming ? 0.9 : 0.8 + (0.546 - 0.8) * ds;
    b.vx *= drag; b.vy *= b.inLava ? 0.5 : 0.8; b.vz *= drag; b.vy -= swimming ? 0.002 : 0.02;
    if (b.collidedH && free(world, b, b.vx, b.vy + 0.6 - b.y + wasY, b.vz)) b.vy = 0.3;
    return;
  }
  const below = world.id(Math.floor(b.x), Math.floor(b.y - 0.5), Math.floor(b.z));
  const slip = b.onGround ? ([B.ice,B.packed_ice].includes(below) ? 0.98 : below===B.blue_ice?.989:0.6) * 0.91 : 0.91;
  const a = b.onGround ? speed * 0.4633 * Math.pow(0.546 / slip, 3) : 0.02 * (speed / 0.2158);
  const soulBlock = below === B.soul_sand || below === B.soul_soil, soul = soulBlock ? mods?.soul ?? 0 : 0;
  accelerate(b, strafe, forward, yaw, a * (soul ? 1 + 0.3 * (1 + 0.35 * soul) : below === B.soul_sand ? .4 : 1));
  if(world.at(b.x,b.y+.1,b.z)>>4===B.cobweb||world.at(b.x,b.y+1,b.z)>>4===B.cobweb){b.vx*=.25;b.vz*=.25;b.vy*=.05;}
  if (b.onLadder) {
    b.vx = Math.max(-0.15, Math.min(0.15, b.vx)); b.vz = Math.max(-0.15, Math.min(0.15, b.vz));
    b.vy = Math.max(b.vy, -0.15);
    if (sneak && b.vy < 0) b.vy = 0;
  }
  if (jump && b.onGround) { b.vy = 0.42; b.onGround = false; }
  move(world, b, b.vx, b.vy, b.vz, sneak);
  if (b.onLadder && (b.collidedH || jump)) b.vy = 0.2;
  b.vy = (b.vy - 0.08) * 0.98;
  b.vx *= slip; b.vz *= slip;
}
