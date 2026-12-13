import type { SavedLocation } from './storage';
/** The player: movement, survival stats, mining, placing, using and fighting. Ticks at 20 Hz. */
import { Body, travel, move, accelerate, free } from './physics';
import { B, defs, mk, SLAB_FULL, OPAQUE, isWaterlike, isLog, isLeaves, type BlockDef, type Stack } from './blocks';
import { items, itemName, durabilityOf } from './items';
import { type Slot, give, take, newChest, newFurnace, newCampfire, doubleChest, type BlockEntity } from './inventory';
import { rayHanging, placeHanging, isHangingItem, CampfireFood } from './decor';
import { CAMPFIRE_COOK } from './items-animals';
import { EQUIP, INVENTORY_SIZE, armorTotals, armorDamage, shieldFaces } from './equipment';
import { chestPlacement, joinChest, chestHalves, chestKey } from './chests';
import { FDX, FDZ, type Sim } from './sim';
import { FishingHook } from './fishing-hook';
import { Orb, Mob, type Entities } from './entities';
import { boatWood, boatSpot } from './boats';
import { interactMob, rally, seat, boostPig, completeTrade, fromBucket, type Interactor } from './creatures';
import { price, covers, type Offer } from './animals';
import { ThrownTrident } from './weapons';
import { crossbowChargeTicks, crossbowStage, crossbowArrowDamage, multishotDir, MULTISHOT_ANGLES, CROSSBOW_SPEED, TRIDENT_SPEED, riptideSpeed, smashDamage, smashKnockback, windBurstLaunch, mobArmorDamage } from './combat';
import type { Particles } from './render/particles';
import type { Sound } from './audio';
import type { Hud } from './ui/hud';
import type { Screens } from './ui/screens';
import { ignitePortal, activateEndPortal } from './portals';
import { strongholds } from './structures-overworld';
import { levelOf, xpToNext, xpForLevel, bonusDamage, protectionFactor, wears, ARTHROPODS, ORE_XP, SHELF_OFFSETS } from './enchant';
import { H, type World, type Hit } from './world';

export interface Ctx {
  world: World; sim: Sim; ents: Entities; particles: Particles; sound: Sound; hud: Hud; screens: Screens;
  blockEntities: Map<string, BlockEntity>;
  isNight(): boolean;
  /** Lie down in the bed at this block. */
  sleep(x: number, y: number, z: number): void;
  /** The Keep Inventory option. */
  keepInventory?(): boolean;
  died(cause: string): void;
  /** Rain falling at a position (Riptide works in rain under open sky). */
  rainAt?(x: number, y: number, z: number): boolean;
  /** Realms: a click on another player's (puppet) mob goes to the dimension's host. */
  netUse?(m: Mob, slot: number): void;
  /** Realms: containers are used by one player at a time; `open` runs once the server says it's free. */
  netOpen?(keys: string[], open: () => void): void;
}
export type Input = { keys: Set<string>; left: boolean; right: boolean; leftHit: boolean; rightHit: boolean };
const SLABS: Record<string, string> = { oak_slab: 'oak_planks', cobblestone_slab: 'cobblestone', stone_brick_slab: 'stone_bricks', brick_slab: 'bricks', sandstone_slab: 'sandstone', ...SLAB_FULL };
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const FACE_TO_FACING = [3, 1, -1, -1, 0, 2];
const FISH_BUCKET: Record<string, string> = { cod_bucket: 'cod', salmon_bucket: 'salmon', tropical_fish_bucket: 'tropical_fish', pufferfish_bucket: 'pufferfish', axolotl_bucket: 'axolotl', tadpole_bucket: 'tadpole' };

export class Player {
  fishing: FishingHook | null = null;
  body = new Body(0.6, 1.8);
  yaw = 0; pitch = 0;
  health = 20; hunger = 20; saturation = 5; exhaustion = 0; air = 300;
  inv: Slot[] = Array<Slot>(INVENTORY_SIZE).fill(null); selected = 0;
  blocking=false;blockTicks=0;shieldCooldown=0;bowCharge=0;private usingOffhand=false;
  creative = false; flying = false; sprinting = false; swimming = false; swim = 0; pSwim = 0; sneaking = false; alive = true;
  spawn: [number, number, number] | null = null;
  lastSpawn: [number, number, number] | null = null;
  lastDeath: SavedLocation | null = null;
  target: Hit | null = null; mineProgress = 0; private mineKey = ''; private mineDelay = 0; private mineTicks = 0;
  swing = 0; swinging = false; pSwing = 0; eat = 0; hurtTime = 0; private invuln = 0; private sinceAttack = 100; private useDelay = 0;
  walk = 0; pWalk = 0; bob = 0; pBob = 0; eye = 1.62; pEye = 1.62; fovMod = 1;
  private foodTimer = 0; private lastW = -100; private lastSpace = -100; private stepDist = 0; private wasInWater = false; private tickN = 0; private wHeld = false; private spaceHeld = false;
  flashTicks = 0;
  /** Experience: whole levels, progress toward the next (0..1), lifetime points, and the enchanting-table seed. */
  xpLevel = 0; xpProgress = 0; xpTotal = 0; enchantSeed = Math.floor(Math.random() * 2147483647);
  /** Anvil the open repair screen belongs to (it may chip when used). */
  anvilAt: [number, number, number] | null = null;
  private orbCd = 0; private lastBlock = ''; private frost = new Map<string, number>();
  /** Riptide spin-attack ticks left. */
  spin = 0;
  /** The mob being ridden (horse, pig, camel, llama). */
  vehicle: Mob | null = null; private sneakHeld = false;
  /** Height a Wind Burst launched from: falling back to it costs no fall damage (Java's impulse rule). */
  private impulseY: number | null = null;
  constructor(private c: Ctx) { this.body.step = 0.6; }
  /** Highest level of an enchantment across worn armor. */
  armorLevel(id: string): number { let l = 0; for (let i = 36; i < 40; i++) l = Math.max(l, levelOf(this.inv[i], id)); return l; }
  addXp(n: number): void {
    if (n <= 0) return;
    const before = this.xpLevel;
    this.xpTotal = Math.min(2147483647, this.xpTotal + n);
    this.xpProgress += n / xpToNext(this.xpLevel);
    while (this.xpProgress >= 1) { this.xpProgress = (this.xpProgress - 1) * xpToNext(this.xpLevel); this.xpLevel++; this.xpProgress /= xpToNext(this.xpLevel); }
    if (this.xpLevel > before && this.xpLevel % 5 === 0) this.c.sound.play('levelup', undefined, undefined, undefined, Math.min(1, 0.25 + this.xpLevel / 40));
  }
  /** Remove whole levels (enchanting, anvil). Progress toward the next level is kept. */
  spendLevels(n: number): void {
    this.xpLevel = Math.max(0, this.xpLevel - n);
    this.xpTotal = xpForLevel(this.xpLevel) + Math.floor(this.xpProgress * xpToNext(this.xpLevel));
  }
  /** An orb touched the player: Mending repairs gear first (2 durability per point), the rest becomes XP. */
  xpPickup(value: number): boolean {
    if (this.orbCd > 0 || !this.alive) return false;
    this.orbCd = 2;
    const slots = [this.selected, EQUIP.offhand, 36, 37, 38, 39].filter((i) => { const s = this.inv[i]; return !!s && (s.d ?? 0) > 0 && levelOf(s, 'mending') > 0; });
    if (slots.length) {
      const s = this.inv[slots[Math.floor(Math.random() * slots.length)]]!, fix = Math.min(value * 2, s.d ?? 0);
      s.d = (s.d ?? 0) - fix; if (!s.d) delete s.d;
      value -= Math.floor(fix / 2); this.c.hud.hotbar(this.inv, this.selected);
    }
    this.c.sound.play('orb', undefined, undefined, undefined, 0.35, 0.55 + Math.random() * 0.9);
    this.addXp(value);
    return true;
  }
  /** Thorns: chance per piece to hurt the attacker (1–4), costing that piece extra durability. */
  thorns(): number {
    let dmg = 0;
    for (let i = 36; i < 40; i++) { const l = levelOf(this.inv[i], 'thorns'); if (l && Math.random() < 0.15 * l) { dmg += l > 10 ? l - 10 : 1 + Math.floor(Math.random() * 4); this.wearSlot(i, 2); } }
    return dmg;
  }
  /** Bookshelves a table at (x,y,z) can draw on: the ring two blocks away with air (or plants) between. */
  shelves(x: number, y: number, z: number): number {
    const w = this.c.world; let n = 0;
    for (const [dx, dy, dz] of SHELF_OFFSETS) {
      if (w.id(x + dx, y + dy, z + dz) !== B.bookshelf) continue;
      const mid = w.id(x + Math.trunc(dx / 2), y + dy, z + Math.trunc(dz / 2));
      if (mid === 0 || (defs[mid].replaceable && !defs[mid].solid && mid !== B.water && mid !== B.lava)) n++;
    }
    return Math.min(15, n);
  }

  held(): Slot { return this.inv[this.usingOffhand?EQUIP.offhand:this.selected]; }
  /** Item id to draw in hand: crossbows show their draw stage or loaded arrow. */
  heldShown(): string | null {
    const s = this.inv[this.selected];
    if (s?.id !== 'crossbow') return s?.id ?? null;
    if (s.ch) return 'crossbow_arrow';
    return this.bowCharge > 0 ? `crossbow_pulling_${crossbowStage(this.bowCharge, levelOf(s, 'quick_charge'))}` : 'crossbow';
  }
  /** Set on fire (lightning) for `ticks`, shortened by Fire Protection. */
  ignite(ticks: number): void { if (!this.creative && !this.body.inWater) this.burning = Math.max(this.burning, Math.round(ticks * (1 - Math.min(1, 0.15 * this.armorLevel('fire_protection'))))); }
  /** Put a stack into an empty slot (a returning trident goes back where it was thrown from). */
  put(slot: number, s: Stack): boolean { if (slot < 0 || slot >= INVENTORY_SIZE || this.inv[slot]) return false; this.inv[slot] = s; this.c.hud.hotbar(this.inv, this.selected); return true; }
  heldId(): string | null { return this.held()?.id ?? null; }
  private shieldSlot():number{return this.heldId()==='shield'?this.selected:this.inv[EQUIP.offhand]?.id==='shield'?EQUIP.offhand:-1;}
  swapHands():void{[this.inv[this.selected],this.inv[EQUIP.offhand]]=[this.inv[EQUIP.offhand],this.inv[this.selected]];this.blocking=false;this.blockTicks=0;this.bowCharge=0;this.eat=0;this.resetMining();this.c.hud.hotbar(this.inv,this.selected);}
  armor():number{return armorTotals(this.inv).points;}
  private wearSlot(index:number,n:number):void{const s=this.inv[index];if(!s||this.creative||!durabilityOf(s.id))return;let k=0;for(let j=0;j<n;j++)if(wears(s,index>=36&&index<40))k++;if(!k)return;s.d=(s.d??0)+k;if(s.d>=durabilityOf(s.id)){this.inv[index]=null;this.c.sound.play('tool_break');this.c.hud.actionbar(`${itemName(s.id)} broke`);}this.c.hud.hotbar(this.inv,this.selected);}
  give(s: Stack): number { const left = give(this.inv, s); if (left !== s.n) this.c.hud.hotbar(this.inv, this.selected); return left; }
  eyePos(a = 1): [number, number, number] { const [x, y, z] = this.body.lerp(a); return [x, y + this.pEye + (this.eye - this.pEye) * a, z]; }
  look(): [number, number, number] { const cp = Math.cos(this.pitch); return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp]; }
  exhaust(n: number): void { if (!this.creative) this.exhaustion += n; }

  // ── Damage ─────────────────────────────────────────────────────────────────────────────────────
  hurt(n: number, fromX?: number, fromZ?: number, cause = 'generic'): void {
    if (this.creative || !this.alive || this.invuln > 0 || n <= 0) return;
    const original=n;
    if(this.blocking&&this.blockTicks>=5&&this.shieldCooldown===0&&fromX!==undefined&&fromZ!==undefined&&shieldFaces(this.yaw,this.body.x,this.body.z,fromX,fromZ)&&!['fire','magma','fall','drown','lava','starve','suffocate','void'].includes(cause)){
      const slot=this.heldId()==='shield'?this.selected:EQUIP.offhand;if(this.inv[slot]?.id==='shield'){if(n>=3)this.wearSlot(slot,1+Math.floor(n));this.c.sound.play('shield_block');this.c.hud.actionbar('Blocked',.6);return;}
    }
    if(!['fall','drown','starve','suffocate','void','pearl'].includes(cause)){const armor=armorTotals(this.inv);n=armorDamage(n,armor.points,armor.toughness);for(let i=36;i<40;i++)if(this.inv[i])this.wearSlot(i,Math.max(1,Math.floor(original/4)));}
    const epf=protectionFactor(this.inv.slice(36,40),cause);if(epf)n*=1-epf/25;
    this.health = Math.max(0, this.health - n); this.invuln = 10; this.hurtTime = 10; this.flashTicks = 12; this.exhaust(0.1);
    this.c.sound.play(cause === 'fall' ? 'fall' : 'hurt');
    if (fromX !== undefined && fromZ !== undefined) {
      const b = this.body; let dx = b.x - fromX, dz = b.z - fromZ; const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
      b.vx = b.vx / 2 + dx * 0.4; b.vz = b.vz / 2 + dz * 0.4; b.vy = Math.min(0.4, b.vy / 2 + 0.36);
    }
    if (this.health <= 0) this.die(cause);
  }
  private die(cause: string): void {
    if (this.fishing) { this.fishing.dead = true; this.fishing.obj.visible = false; this.fishing = null; }
    this.alive = false; this.sprinting = false;this.blocking=false;this.blockTicks=0;this.bowCharge=0; this.eat = 0;
    const b = this.body;
    // Keep Inventory (Options → Weather & Gameplay): nothing is dropped, experience stays.
    const keep = !!this.c.keepInventory?.();
    const pts = keep ? 0 : Math.min(this.xpLevel * 7, 100); if (pts) this.c.ents.xp(b.x, b.y + 0.5, b.z, pts);
    if (!keep) { this.xpLevel = 0; this.xpProgress = 0; this.xpTotal = 0; }
    for (let i = 0; i < INVENTORY_SIZE && !keep; i++) { const s = this.inv[i]; if (s && levelOf(s, 'vanishing_curse')) { this.inv[i] = null; continue; } if (s) this.c.ents.drop(s, b.x, b.y + 1, b.z, (Math.random() - 0.5) * 0.3, 0.25 + Math.random() * 0.2, (Math.random() - 0.5) * 0.3, 40); this.inv[i] = null; }
    this.c.hud.hotbar(this.inv, this.selected);
    this.c.died(cause);
  }
  respawn(x: number, y: number, z: number): void {
    if (this.vehicle) { this.vehicle.rider = false; this.vehicle = null; }
    this.body.set(x, y, z); this.body.vx = this.body.vy = this.body.vz = 0; this.body.fallDist = 0; this.body.h = 1.8; this.swimming = false; this.swim = this.pSwim = 0; this.eye = this.pEye = 1.62;
    this.burning=0;this.health = 20; this.hunger = 20; this.saturation = 5; this.exhaustion = 0; this.air = 300; this.alive = true; this.hurtTime = 0; this.invuln = 60; this.flying = false;
  }

  // ── Tick ───────────────────────────────────────────────────────────────────────────────────────
  tick(inp: Input, active: boolean): void {
    const c = this.c, b = this.body, w = c.world, k = inp.keys; this.tickN++;
    this.pSwing = this.swing; this.pWalk = this.walk; this.pBob = this.bob; this.pEye = this.eye; this.pSwim = this.swim;
    if (this.invuln > 0) this.invuln--; if (this.hurtTime > 0) this.hurtTime--; if (this.flashTicks > 0) this.flashTicks--;
    if (this.useDelay > 0) this.useDelay--;
    if (this.orbCd > 0) this.orbCd--;
    if (this.fishing && (this.fishing.dead || !c.ents.list.includes(this.fishing))) this.fishing = null;
    this.sinceAttack++;if(this.shieldCooldown>0)this.shieldCooldown--;
    const crouchShield=active&&k.has('ShiftLeft')&&!this.flying&&this.shieldSlot()>=0&&this.shieldCooldown===0;
    if(!active||!inp.right&&!crouchShield){this.blocking=false;this.blockTicks=0;}
    if (this.swinging) { this.swing += 1 / 6; if (this.swing >= 1) { this.swing = 0; this.swinging = false; } }
    if (!this.alive) { b.px = b.x; b.py = b.y; b.pz = b.z; return; }
    if (!w.ready(b.x, b.z)) { b.px = b.x; b.py = b.y; b.pz = b.z; return; }

    // Riding: the mount moves itself from our input; shift dismounts.
    if (this.vehicle) {
      const v = this.vehicle, sneak = active && k.has('ShiftLeft');
      if (v.dead || v.deathTime > 0 || !c.ents.list.includes(v) || (sneak && !this.sneakHeld)) this.dismount();
      else {
        v.ctrl.fwd = active ? Number(k.has('KeyW')) - Number(k.has('KeyS')) : 0; v.ctrl.str = active ? Number(k.has('KeyA')) - Number(k.has('KeyD')) : 0;
        v.ctrl.jump = active && k.has('Space'); v.ctrl.yaw = this.yaw + Math.PI;
        this.sneakHeld = sneak; this.sneaking = false; this.sprinting = false; this.swimming = false; b.fallDist = 0;
        this.walk += 0; this.bob *= 0.6;
        this.survive();
        if (active) this.interact(inp); else this.resetMining();
        inp.leftHit = inp.rightHit = false;
        return;
      }
    }
    this.sneakHeld = active && k.has('ShiftLeft');
    // Movement input
    let fwd = 0, str = 0, jump = false;
    if (active) { fwd = Number(k.has('KeyW')) - Number(k.has('KeyS')); str = Number(k.has('KeyD')) - Number(k.has('KeyA')); jump = k.has('Space'); }
    this.sneaking = active && k.has('ShiftLeft') && !this.flying;
    const wNow = fwd > 0;
    if (wNow && !this.wHeld) { if (this.tickN - this.lastW < 7) this.sprinting = true; this.lastW = this.tickN; }
    this.wHeld = wNow;
    if (active && (k.has('ControlLeft') || k.has('KeyR')) && wNow) this.sprinting = true;
    if (!wNow || this.sneaking || this.eat > 0 || this.blocking || b.collidedH || (!this.creative && this.hunger <= 6)) this.sprinting = false;
    if (jump && !this.spaceHeld && this.creative) { if (this.tickN - this.lastSpace < 7) { this.flying = !this.flying; b.vy = 0; this.lastSpace = -100; } else this.lastSpace = this.tickN; }
    this.spaceHeld = jump;
    if (!this.creative) this.flying = false;
    // One source-water block is enough to enter the horizontal swim pose.
    const deep = isWaterlike(w.at(b.x, b.y + 0.65, b.z) >> 4);
    this.swimming = this.sprinting && b.inWater && deep && !this.flying;
    const height = this.swimming ? 0.6 : 1.8;
    if (height < b.h || free(w, b, 0, 0, 0, height)) b.h = height;
    const prone = b.h < 1;
    b.step = prone ? 0 : 0.6;
    this.swim += ((this.swimming ? 1 : 0) - this.swim) * 0.4;
    this.eye += ((prone ? 0.4 : this.sneaking ? 1.54 : 1.62) - this.eye) * 0.65;

    const sx = b.x, sz = b.z, wasGround = b.onGround, fall = b.fallDist;
    if (this.flying) {
      b.px = b.x; b.py = b.y; b.pz = b.z;
      const sp = this.sprinting ? 0.1 : 0.05;
      accelerate(b, str * 0.98, fwd * 0.98, this.yaw, sp);
      b.vy += (Number(jump) - Number(active && k.has('ShiftLeft'))) * 0.15;
      move(w, b, b.vx, b.vy, b.vz);
      b.vx *= 0.91; b.vz *= 0.91; b.vy *= 0.6; b.fallDist = 0;
      if (b.onGround) this.flying = false;
    } else {
      const slow = this.sneaking ? Math.min(1, 0.3 + 0.15 * levelOf(this.inv[37], 'swift_sneak')) : this.eat > 0 || this.blocking || this.bowCharge>0 ? 0.2 : 1, speed = 0.2158 * (this.sprinting ? 1.3 : 1);
      const jumped = jump && b.onGround, soul = levelOf(this.inv[36], 'soul_speed');
      travel(w, b, str * 0.98 * slow, fwd * 0.98 * slow, this.yaw, speed, jump, this.sneaking, { depth: levelOf(this.inv[36], 'depth_strider'), soul, swimming: this.swimming, pitch: this.pitch });
      if (soul && b.onGround && (fwd || str)) { const under = w.id(Math.floor(b.x), Math.floor(b.y - 0.5), Math.floor(b.z)); if ((under === B.soul_sand || under === B.soul_soil) && Math.random() < 0.04) this.wearSlot(36, 1); }
      if (jumped && !b.onGround) {
        if (this.sprinting) { b.vx += -Math.sin(this.yaw) * 0.2; b.vz += -Math.cos(this.yaw) * 0.2; this.exhaust(0.2); } else this.exhaust(0.05);
      }
    }
    const moved = Math.hypot(b.x - sx, b.z - sz);
    if (this.sprinting) this.exhaust(moved * 0.1); else if (b.inWater) this.exhaust(moved * 0.01);
    // Landing
    if (b.onGround && !wasGround) {
      const under = w.at(b.x, b.y - 0.2, b.z);
      const felt = this.impulseY !== null ? Math.min(fall, this.impulseY - b.y) : fall; this.impulseY = null;
      if (felt > 3 && !b.inWater) { this.hurt(Math.ceil(felt - 3), undefined, undefined, 'fall'); c.particles.blockHit(b.x, b.y + 0.1, b.z, under, Math.min(20, Math.floor(fall * 3)), 0.6); }
      if (fall > 0.6 && under) c.sound.block(defs[under >> 4].sound, 'step');
    }
    if (b.onGround || b.inWater || b.onLadder || this.flying) b.fallDist = 0;
    if (b.inWater && !this.wasInWater && b.vy < -0.15) { c.sound.play('splash'); c.particles.splash(b.x, Math.floor(b.y + 1) + 0.9, b.z, 16); }
    this.wasInWater = b.inWater;
    // View bob + footsteps
    const target = b.onGround && !b.inWater && !this.flying ? Math.min(0.1, moved) : 0;
    this.bob += (target - this.bob) * 0.4; this.walk += moved * 0.6;
    if (b.onGround && !b.inWater && moved > 0.01 && !this.sneaking) {
      this.stepDist += moved;
      if (this.stepDist > 1.9) {
        this.stepDist = 0;
        let under = w.at(b.x, b.y - 0.2, b.z); const top = w.at(b.x, b.y + 0.1, b.z);
        if (top >> 4 === B.snow) under = top;
        if (under) { c.sound.block(defs[under >> 4].sound, 'step'); if (this.sprinting) c.particles.blockHit(b.x, b.y + 0.08, b.z, under, 3, 0.4); }
      }
    } else if (b.inWater && moved > 0.02 && this.tickN % 14 === 0) c.sound.play('swim', undefined, undefined, undefined, 0.5);
    this.fovMod += ((this.sprinting ? 1.15 : 1) * (this.flying ? 1.1 : 1) - this.fovMod) * 0.5;

    this.frostWalk();
    if (this.spin > 0) this.spinAttack();
    this.survive();
    if (active) this.interact(inp); else { this.resetMining(); this.eat = 0;this.blocking=false;this.blockTicks=0;this.bowCharge=0; }
    inp.leftHit = inp.rightHit = false;
  }

  private burning=0;
  /** Frost Walker turns still water around the wearer into frosted ice, which cracks and melts in light. */
  private frostWalk(): void {
    const w = this.c.world, b = this.body, fw = levelOf(this.inv[36], 'frost_walker');
    if (fw && b.onGround && !this.flying && !b.inWater) {
      const bx = Math.floor(b.x), by = Math.floor(b.y), bz = Math.floor(b.z), key = `${bx},${by},${bz}`;
      if (key !== this.lastBlock) {
        this.lastBlock = key;
        const r = Math.min(16, 2 + fw);
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dz * dz > r * r) continue;
          const x = bx + dx, y = by - 1, z = bz + dz;
          if (w.get(x, y, z) === mk(B.water) && w.get(x, y + 1, z) === 0) { w.set(x, y, z, mk(B.frosted_ice)); this.frost.set(`${x},${y},${z}`, 20 + Math.floor(Math.random() * 20)); }
        }
      }
    }
    if (!this.frost.size || this.tickN % 2) return;
    for (const [k, t] of this.frost) {
      if (t > 2) { this.frost.set(k, t - 2); continue; }
      const [x, y, z] = k.split(',').map(Number), v = w.get(x, y, z);
      if (v >> 4 !== B.frosted_ice) { this.frost.delete(k); continue; }
      const age = v & 3; let n = 0;
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (w.id(x + ox, y, z + oz) === B.frosted_ice) n++;
      if ((Math.random() < 1 / 3 || n < 4) && this.c.sim.light(x, y + 1, z) > 11 - age) {
        if (age >= 3) { w.set(x, y, z, mk(B.water)); this.frost.delete(k); continue; }
        w.set(x, y, z, mk(B.frosted_ice, age + 1));
      }
      this.frost.set(k, 20 + Math.floor(Math.random() * 20));
    }
  }
  private survive(): void {
    if (this.creative) { this.air = 300; return; }
    const c = this.c, b = this.body, w = c.world, t = this.tickN;
    while (this.exhaustion >= 4) { this.exhaustion -= 4; if (this.saturation > 0) this.saturation = Math.max(0, this.saturation - 1); else this.hunger = Math.max(0, this.hunger - 1); }
    this.foodTimer++;
    if (this.hunger >= 18 && this.health < 20) { if (this.foodTimer >= 80) { this.health = Math.min(20, this.health + 1); this.exhaustion += 6; this.foodTimer = 0; } }
    else if (this.hunger <= 0) { if (this.foodTimer >= 80) { if (this.health > 1) this.hurt(1, undefined, undefined, 'starve'); this.foodTimer = 0; } }
    else this.foodTimer = 0;
    const [ex, ey, ez] = this.eyePos(), head = w.at(ex, ey + 0.1, ez), hid = head >> 4;
    if (isWaterlike(hid)) {
      const resp = levelOf(this.inv[39], 'respiration');
      if (!resp || Math.floor(Math.random() * (resp + 1)) === 0) this.air--;
      if (this.air <= -20) { this.air = 0; this.hurt(2, undefined, undefined, 'drown'); c.particles.bubble(ex, ey, ez); }
      if (t % 12 === 0) c.particles.bubble(ex + (Math.random() - 0.5) * 0.3, ey - 0.1, ez + (Math.random() - 0.5) * 0.3);
    } else this.air = Math.min(300, this.air + 5);
    if (OPAQUE[hid] && t % 10 === 0) this.hurt(1, undefined, undefined, 'suffocate');
    const feet=w.at(b.x,b.y+.1,b.z)>>4,below=w.at(b.x,b.y-.2,b.z)>>4;
    if(b.inWater)this.burning=0;else if(feet===B.fire||feet===B.soul_fire||b.inLava)this.burning=Math.round(160*(1-Math.min(1,.15*this.armorLevel('fire_protection'))));
    if(this.burning>0){this.burning--;if(t%20===0)this.hurt(feet===B.soul_fire?2:1,undefined,undefined,'fire');if(t%4===0)c.particles.flame(b.x+(Math.random()-.5)*.5,b.y+.5,b.z+(Math.random()-.5)*.5);}
    if(below===B.magma_block&&!this.sneaking&&!levelOf(this.inv[36],'frost_walker')&&t%10===0)this.hurt(1,undefined,undefined,'magma');
    if (b.inLava && t % 10 === 0) this.hurt(4, undefined, undefined, 'lava');
    if (t % 10 === 0 && ((w.at(b.x, b.y + 0.1, b.z) >> 4 === B.campfire && w.at(b.x, b.y + 0.1, b.z) & 4) || (w.at(b.x, b.y - 0.05, b.z) >> 4 === B.campfire && w.at(b.x, b.y - 0.05, b.z) & 4))) this.hurt(1, undefined, undefined, 'fire');
    if (t % 10 === 0) {
      const hw = 0.36;
      outer: for (let y = Math.floor(b.y - 0.05); y <= Math.floor(b.y + 1.85); y++) for (let z = Math.floor(b.z - hw); z <= Math.floor(b.z + hw); z++) for (let x = Math.floor(b.x - hw); x <= Math.floor(b.x + hw); x++) {
        if (w.id(x, y, z) === B.cactus) { this.hurt(1, x + 0.5, z + 0.5, 'cactus'); break outer; }
      }
    }
    if (b.y < -30) this.hurt(40, undefined, undefined, 'void');
  }

  // ── Interaction ────────────────────────────────────────────────────────────────────────────────
  resetMining(): void { this.mineProgress = 0; this.mineKey = ''; this.mineTicks = 0; }
  private startSwing(): void { if (!this.swinging || this.swing > 0.5) { this.swing = 0; this.swinging = true; } }
  private damageTool(n: number): void {
    this.wearSlot(this.usingOffhand?EQUIP.offhand:this.selected,n);
  }
  /** Ticks needed to break a block with the held item (Infinity = unbreakable, 0 = instant). */
  breakTime(d: BlockDef): number {
    if (d.hardness < 0) return Infinity;
    if (d.hardness === 0) return 0;
    const t = this.held() && items[this.held()!.id]?.tool, b = this.body;
    const match = !!t && (t.kind === d.tool || (t.kind === 'shears' && (d.key === 'wool' || d.key.endsWith('_leaves'))) || (t.kind === 'sword' && d.key.endsWith('_leaves')));
    const canHarvest = !d.needsTool || (!!t && t.kind === d.tool && t.tier >= d.tier);
    let speed = match ? (t!.kind === 'shears' && d.key.endsWith('_leaves') ? 15 : t!.speed) : 1;
    const eff = levelOf(this.held(), 'efficiency');
    if (eff && speed > 1) speed += eff * eff + 1;
    const [ex, ey, ez] = this.eyePos();
    if (isWaterlike(this.c.world.at(ex, ey, ez) >> 4) && !levelOf(this.inv[39], 'aqua_affinity')) speed /= 5;
    if (!b.onGround && !this.flying) speed /= 5;
    const dmg = speed / d.hardness / (canHarvest ? 30 : 100);
    return dmg >= 1 ? 0 : Math.ceil(1 / dmg);
  }

  private interact(inp: Input): void {
    const c = this.c, w = c.world, [ex, ey, ez] = this.eyePos(), [dx, dy, dz] = this.look();
    const reach = this.creative ? 5 : 4.5;
    this.target = w.ray(ex, ey, ez, dx, dy, dz, reach);
    // Crouch blocking takes priority over attacking/using the main hand, while
    // retaining the same raise delay, direction checks and durability rules.
    if(this.sneaking&&this.shieldSlot()>=0&&this.shieldCooldown===0){
      this.blocking=true;this.blockTicks++;this.eat=0;this.bowCharge=0;this.resetMining();return;
    }
    const hitMob = c.ents.rayMob(ex, ey, ez, dx, dy, dz, 3, this.vehicle ? new Set([this.vehicle]) : undefined);
    // Paintings, item frames and banners: punch to break (or pop the framed item out), right click to frame/turn an item.
    const hd = rayHanging(c.ents, [ex, ey, ez], [dx, dy, dz], this.creative ? 5 : 3);
    const decorFirst = !!hd && (!this.target || hd.dist < this.target.dist) && (!hitMob || hd.dist < hitMob.dist);
    if (decorFirst) {
      this.resetMining();
      if (inp.leftHit && !this.blocking) { this.startSwing(); hd!.e.punch(c.ents.h, this.creative); return; }
      if (inp.rightHit && hd!.e.use(c.ents.h, this.held(), { creative: this.creative, consume: () => this.consume() })) { this.startSwing(); this.useDelay = 4; return; }
      if (inp.left) return;
      this.target = null;
    }
    // Another player first (PvP realms): punch them.
    const peer = c.ents.h.net?.pvp?.(ex, ey, ez, dx, dy, dz, 3) ?? null;
    if (peer && inp.leftHit && !this.blocking && !decorFirst && (!this.target || peer.dist < this.target.dist) && (!hitMob || peer.dist < hitMob.dist)) { this.startSwing(); this.attackPeer(peer); this.resetMining(); return; }
    const mobFirst = hitMob && !decorFirst && (!this.target || hitMob.dist < this.target.dist);
    if (inp.leftHit && !this.blocking) {
      this.startSwing();
      if (mobFirst) { this.attack(hitMob!.mob); this.resetMining(); return; }
      if (!this.target) { this.sinceAttack = 0; c.sound.play('swing', undefined, undefined, undefined, 0.5); }
    }
    if (inp.left && !this.blocking && this.target && !mobFirst) this.mine(this.target, inp.leftHit); else this.resetMining();
    // Right-clicking a mob: feed, tame, shear, milk, saddle, ride, trade, leash, name.
    if (inp.rightHit && mobFirst && this.useMob(hitMob!.mob)) { this.useDelay = 4; this.eat = 0; return; }
    // Carrot on a stick boosts a ridden pig.
    if (inp.rightHit && this.vehicle?.kind === 'pig' && this.heldId() === 'carrot_on_a_stick' && boostPig(this.vehicle)) { this.wearSlot(this.selected, 7); this.startSwing(); return; }
    // Tie a leashed mob to a fence post.
    if (inp.rightHit && this.target && defs[this.target.v >> 4].key.endsWith('fence')) { const led = c.ents.mobs.filter((m) => m.leash === 'player'); if (led.length) { for (const m of led) m.leash = [this.target.x, this.target.y, this.target.z]; c.sound.play('lead'); this.startSwing(); return; } }
    if (this.mineDelay > 0) this.mineDelay--;
    // Right button: use / place / eat
    const main=this.held(),off=this.inv[EQUIP.offhand];
    const rodSlot = main?.id === 'fishing_rod' ? this.selected : off?.id === 'fishing_rod' && (!main || !items[main.id]?.food && !items[main.id]?.block && !items[main.id]?.armor && main.id !== 'bow' && main.id !== 'shield') ? EQUIP.offhand : -1;
    if (rodSlot >= 0 && !(inp.rightHit && this.target && !this.sneaking && this.usable(this.target))) {
      if (inp.rightHit) {
        if (this.fishing && !this.fishing.dead) {
          const damage = this.fishing.retrieve(); this.wearSlot(rodSlot, damage); this.fishing = null;
          c.sound.play('fishing_reel', this.body.x, this.body.y + 1, this.body.z, .5);
        } else {
          this.fishing = c.ents.add(new FishingHook(c.ents, this.inv[rodSlot]!, ex, ey, ez, this.yaw, this.pitch, rodSlot === EQUIP.offhand));
          c.sound.play('fishing_cast', this.body.x, this.body.y + 1, this.body.z, .5);
        }
        this.startSwing(); this.useDelay = 5;
      }
      this.blocking = false; this.bowCharge = 0; this.eat = 0; return;
    }
    const useSlot=(!main||!items[main.id]?.food&&!items[main.id]?.block&&!items[main.id]?.armor&&main.id!=='bow'&&main.id!=='shield')&&off&&items[off.id]?.food?EQUIP.offhand:this.selected;
    const s=this.inv[useSlot],food=s&&items[s.id]?.food;
    if (inp.right && food && (this.hunger < 20 || this.creative) && !(inp.rightHit && this.target && !this.sneaking && this.usable(this.target))) {
      this.eat++;
      if (this.eat > 6 && this.eat % 4 === 0) { c.sound.play('eat'); c.particles.itemCrumbs(ex + dx * 0.4, ey - 0.25 + dy * 0.4, ez + dz * 0.4, items[s!.id].icon, dx, dz); }
      if (this.eat >= 32) {
        this.eat = 0; this.hunger = Math.min(20, this.hunger + food.hunger); this.saturation = Math.min(this.hunger, this.saturation + food.sat);
        if (!this.creative) take(this.inv, useSlot);
        c.sound.play('burp'); c.hud.hotbar(this.inv, this.selected); this.useDelay = 6;
      }
      return;
    }
    this.eat = 0;
    if(inp.rightHit&&this.target&&!this.sneaking&&this.usable(this.target)){this.use();this.bowCharge=0;return;}
    const plainMain=!main||!items[main.id]?.block&&!items[main.id]?.food&&!items[main.id]?.armor&&main.id!=='bow'&&main.id!=='shield';
    const xSlot=main?.id==='crossbow'?this.selected:off?.id==='crossbow'&&plainMain?EQUIP.offhand:-1;
    if(xSlot>=0&&this.crossbow(xSlot,inp))return;
    const tSlot=main?.id==='trident'?this.selected:off?.id==='trident'&&plainMain&&main?.id!=='crossbow'?EQUIP.offhand:-1;
    if(tSlot>=0&&this.trident(tSlot,inp))return;
    const bowSlot=main?.id==='bow'?this.selected:off?.id==='bow'&&(!main||!items[main.id]?.block&&!items[main.id]?.food&&!items[main.id]?.armor)?EQUIP.offhand:-1;
    if(bowSlot>=0){
      if(inp.right){this.bowCharge=Math.min(20,this.bowCharge+1);return;}
      if(this.bowCharge>=3){const f=Math.min(1,(this.bowCharge/20)**2/3+this.bowCharge/20*2/3),arrow=this.inv.findIndex((v,i)=>i<36&&v?.id==='arrow'),bow=this.inv[bowSlot];
        if(this.creative||arrow>=0||off?.id==='arrow'){const infinite=this.creative||levelOf(bow,'infinity')>0,power=levelOf(bow,'power');if(!infinite)take(this.inv,arrow>=0?arrow:EQUIP.offhand);c.ents.shoot(ex,ey-.1,ez,dx*f*3,dy*f*3,dz*f*3,Math.ceil(f*6*(power?1+0.25*(power+1):1)),true,undefined,{kb:levelOf(bow,'punch'),fire:levelOf(bow,'flame')>0,pickup:!infinite});this.wearSlot(bowSlot,1);c.sound.play('arrow_shoot');}}
      this.bowCharge=0;
    }else this.bowCharge=0;
    this.blocking=false;
    const shieldSlot=this.shieldSlot();
    const mainAction=!!main&&(!!items[main.id]?.block||!!items[main.id]?.armor||!!items[main.id]?.food||main.id.includes('bucket')||!!boatWood(main.id)||main.id==='flint_and_steel'||main.id==='eye_of_ender'||main.id==='ender_pearl'||main.id==='experience_bottle'||items[main.id]?.tool?.kind==='hoe');
    if(inp.right&&shieldSlot>=0&&this.shieldCooldown===0&&(!mainAction||main?.id==='shield'||this.blockTicks>0)&&!(this.target&&!this.sneaking&&this.usable(this.target))){this.blocking=true;this.blockTicks++;return;}
    this.blockTicks=0;
    if (inp.right && (inp.rightHit || this.useDelay === 0)) { let used=this.use();if(!used&&off&&main?.id!=='shield'){this.usingOffhand=true;try{used=this.use();}finally{this.usingOffhand=false;}}if(!used&&shieldSlot>=0&&this.shieldCooldown===0){this.blocking=true;this.blockTicks=1;return;}if(used||inp.rightHit)this.useDelay=4; }
  }

  private arrowSlot(): number { const i = this.inv.findIndex((v, k) => k < 36 && v?.id === 'arrow'); return i >= 0 ? i : this.inv[EQUIP.offhand]?.id === 'arrow' ? EQUIP.offhand : -1; }
  /** Crossbow: hold to draw (25 ticks, −5 per Quick Charge), it loads itself; a later click fires. */
  private crossbow(slot: number, inp: Input): boolean {
    const c = this.c, s = this.inv[slot]!, b = this.body;
    if (s.ch) { if (inp.rightHit) { this.fireCrossbow(slot); this.useDelay = 4; } this.bowCharge = 0; return true; }
    if (!inp.right || (!this.creative && this.arrowSlot() < 0)) { this.bowCharge = 0; return false; }
    const qc = levelOf(s, 'quick_charge'), need = crossbowChargeTicks(qc);
    this.bowCharge++;
    if (this.bowCharge === Math.max(1, Math.floor(need * 0.2))) c.sound.play('crossbow_load_start', b.x, b.y + 1, b.z, 0.6, 1 + qc * 0.08);
    if (this.bowCharge === Math.floor(need * 0.5)) c.sound.play('crossbow_load_middle', b.x, b.y + 1, b.z, 0.6, 1 + qc * 0.08);
    if (this.bowCharge >= need) {
      // One arrow is used; Multishot loads three copies of it.
      if (!this.creative) take(this.inv, this.arrowSlot());
      s.ch = levelOf(s, 'multishot') ? 3 : 1; this.bowCharge = 0;
      c.sound.play('crossbow_loaded', b.x, b.y + 1, b.z, 0.8); c.hud.hotbar(this.inv, this.selected);
    }
    return true;
  }
  private fireCrossbow(slot: number): void {
    const c = this.c, s = this.inv[slot]!, n = s.ch ?? 1, [ex, ey, ez] = this.eyePos(), pierce = levelOf(s, 'piercing');
    for (let i = 0; i < n; i++) {
      const [dx, dy, dz] = multishotDir(this.yaw, this.pitch, MULTISHOT_ANGLES[i] ?? 0), j = () => (Math.random() - 0.5) * 0.015;
      c.ents.shoot(ex, ey - 0.1, ez, (dx + j()) * CROSSBOW_SPEED, (dy + j()) * CROSSBOW_SPEED, (dz + j()) * CROSSBOW_SPEED, crossbowArrowDamage(), true, undefined, { pickup: i === 0 && !this.creative, pierce, crit: true });
    }
    delete s.ch; c.sound.play('crossbow_shoot', this.body.x, this.body.y + 1, this.body.z);
    this.wearSlot(slot, n > 1 ? 3 : 1); c.hud.hotbar(this.inv, this.selected);
  }
  /** In water, or in rain under the open sky (Riptide). */
  private wet(): boolean {
    const b = this.body, w = this.c.world;
    return b.inWater || (!!this.c.rainAt?.(b.x, b.y + 1, b.z) && w.sky(Math.floor(b.x), Math.floor(b.y + 1.8), Math.floor(b.z)) === 15);
  }
  /** Trident: hold at least half a second, release to throw (or Riptide-launch when wet). */
  private trident(slot: number, inp: Input): boolean {
    const c = this.c, s = this.inv[slot]!, b = this.body;
    if (inp.right) { this.bowCharge++; return true; }
    const held = this.bowCharge; this.bowCharge = 0;
    // A trident one use from breaking can't be thrown.
    if (held < 10 || (s.d ?? 0) >= durabilityOf('trident') - 1) return false;
    const rip = levelOf(s, 'riptide'), [dx, dy, dz] = this.look();
    if (rip) {
      if (!this.wet()) return true;
      const f = riptideSpeed(rip);
      if (b.onGround) move(c.world, b, 0, 1.2, 0);
      b.vx += dx * f; b.vy += dy * f; b.vz += dz * f; b.fallDist = 0; this.spin = 20;
      this.wearSlot(slot, 1); c.sound.play('trident_riptide', b.x, b.y + 1, b.z);
      for (let i = 0; i < 12; i++) c.particles.bubble(b.x + (Math.random() - 0.5), b.y + Math.random() * 1.8, b.z + (Math.random() - 0.5));
      return true;
    }
    this.wearSlot(slot, 1);
    const t = this.inv[slot]; if (!t) return true;
    const [ex, ey, ez] = this.eyePos(), stack = { ...t, ...(t.e ? { e: { ...t.e } } : {}) };
    c.ents.add(new ThrownTrident(c.ents, stack, ex + dx * 0.3, ey - 0.1, ez + dz * 0.3, dx * TRIDENT_SPEED + b.vx, dy * TRIDENT_SPEED + (b.onGround ? 0 : b.vy), dz * TRIDENT_SPEED + b.vz, true, slot, this.creative));
    if (!this.creative) this.inv[slot] = null;
    c.sound.play('trident_throw', b.x, b.y + 1, b.z); this.startSwing(); c.hud.hotbar(this.inv, this.selected);
    return true;
  }
  /** Riptide spin: the first mob touched takes 8 (+enchantments) and the player rebounds. */
  private spinAttack(): void {
    const c = this.c, b = this.body; this.spin--;
    if (this.tickN % 2 === 0) c.particles.splash(b.x, b.y + 0.9, b.z, 3, [0.7, 0.85, 1]);
    for (const m of c.ents.mobs) {
      const mb = m.body; if (m.deathTime > 0 || m.kind === 'ender_dragon') continue;
      if (Math.abs(mb.x - b.x) > (mb.w + b.w) / 2 + 0.3 || Math.abs(mb.z - b.z) > (mb.w + b.w) / 2 + 0.3 || mb.y > b.y + b.h + 0.3 || mb.y + mb.h < b.y - 0.3) continue;
      const s = this.held()?.id === 'trident' ? this.held() : this.inv[EQUIP.offhand];
      m.lastPlayerHit = m.age;
      if (m.hurt(c.ents.h, mobArmorDamage(m.kind, 8 + bonusDamage(s, m.kind)), b.x, b.z, 0.4)) c.sound.play('trident_hit', mb.x, mb.y + 1, mb.z);
      b.vx *= -0.2; b.vy *= -0.2; b.vz *= -0.2; this.spin = 0; break;
    }
  }
  /** Melee on another player: the same charge, crit and enchantment rules as on a mob; their armor applies on their side. */
  private attackPeer(peer: { hit(dmg: number, fromX: number, fromZ: number, cause: string, fire: number): void }): void {
    const c = this.c, b = this.body, s = this.held(), t = s && items[s.id]?.tool;
    const cool = Math.min(1, this.sinceAttack / ((t?.cooldown ?? 0.25) * 20)), base = t?.damage ?? 1;
    let dmg = base * (0.2 + cool * cool * 0.8);
    const crit = cool > 0.9 && b.vy < 0 && !b.onGround && !b.inWater && !b.onLadder && !this.sprinting && !this.flying;
    if (crit) dmg *= 1.5;
    const fall = b.fallDist; if (s?.id === 'mace' && fall > 1.5 && !this.flying) dmg += smashDamage(fall, levelOf(s, 'density'));
    dmg += bonusDamage(s, 'player') * cool;
    this.sinceAttack = 0;
    const fire = levelOf(s, 'fire_aspect');
    peer.hit(dmg, b.x, b.z, 'player', fire ? 80 * fire : 0);
    c.sound.play('hit'); if (t) this.damageTool(t.kind === 'sword' || s!.id === 'mace' ? 1 : 2);
  }
  private attack(mob: import('./entities').Mob): void {
    const c = this.c, b = this.body, s = this.held(), t = s && items[s.id]?.tool;
    if (mob === this.vehicle) return;
    rally(mob, c.ents.h);
    const cool = Math.min(1, this.sinceAttack / ((t?.cooldown ?? 0.25) * 20)), base = t?.damage ?? 1;
    let dmg = base * (0.2 + cool * cool * 0.8);
    const crit = cool > 0.9 && b.vy < 0 && !b.onGround && !b.inWater && !b.onLadder && !this.sprinting && !this.flying;
    if (crit) dmg *= 1.5;
    // Mace smash: falling more than 1.5 blocks adds damage per block fallen (Density adds more).
    const fall = b.fallDist, smash = s?.id === 'mace' && fall > 1.5 && !this.flying;
    if (smash) dmg += smashDamage(fall, levelOf(s, 'density'));
    // Enchantment damage scales with the attack charge, as in Java.
    const magic = bonusDamage(s, mob.kind) * cool;
    dmg += magic;
    const sprintHit = this.sprinting && cool > 0.9, kb = (sprintHit ? 0.9 : 0.4) + levelOf(s, 'knockback') * 0.5;
    const sweep = !!t && t.kind === 'sword' && s!.id !== 'trident' && cool > 0.9 && !crit && !sprintHit && b.onGround && Math.hypot(b.x - b.px, b.z - b.pz) < 0.2158;
    this.sinceAttack = 0;
    mob.lastPlayerHit = mob.age; mob.looting = levelOf(s, 'looting');
    const targetGrounded = mob.body.onGround;
    if (mob.hurt(c.ents.h, mobArmorDamage(mob.kind, dmg, levelOf(s, 'breach')), b.x, b.z, kb)) {
      if (smash) this.smash(mob, fall, targetGrounded, levelOf(s, 'wind_burst'));
      c.sound.play('hit', mob.body.x, mob.body.y, mob.body.z);
      const fire = levelOf(s, 'fire_aspect'); if (fire) mob.ignite(80 * fire);
      const bane = levelOf(s, 'bane_of_arthropods'); if (bane && ARTHROPODS.has(mob.kind)) mob.slow = 20 + Math.floor(Math.random() * 10 * bane);
      if (magic > 0) c.particles.magicCrit(mob.body.x, mob.body.y + mob.body.h * 0.5, mob.body.z);
      if (sweep) {
        const sw = levelOf(s, 'sweeping_edge'), sd = 1 + base * (sw / (sw + 1)), mb = mob.body;
        for (const o of c.ents.mobs) {
          if (o === mob || o.deathTime > 0 || o.kind === 'ender_dragon') continue;
          const ob = o.body;
          if (Math.abs(ob.x - mb.x) > mb.w / 2 + 1 + ob.w / 2 || Math.abs(ob.z - mb.z) > mb.w / 2 + 1 + ob.w / 2 || ob.y > mb.y + mb.h + 0.25 || ob.y + ob.h < mb.y - 0.25) continue;
          if ((ob.x - b.x) ** 2 + (ob.z - b.z) ** 2 + (ob.y - b.y) ** 2 >= 9) continue;
          o.lastPlayerHit = o.age; o.looting = mob.looting; o.hurt(c.ents.h, mobArmorDamage(o.kind, sd), b.x, b.z, 0.4);
        }
        c.sound.play('sweep'); c.particles.sweep(b.x - Math.sin(this.yaw) * 1.2, b.y + 1.1, b.z - Math.cos(this.yaw) * 1.2, this.yaw);
      }
      if (crit) { c.particles.crit(mob.body.x, mob.body.y + mob.body.h * 0.5, mob.body.z); c.sound.play('crit'); }
      if (this.sprinting && cool > 0.9) { this.sprinting = false; b.vx *= 0.6; b.vz *= 0.6; }
      this.exhaust(0.1);
      if (t) this.damageTool(t.kind === 'sword' || s!.id === 'mace' ? 1 : 2);
    }
  }
  /** After a mace smash: stop the fall (no fall damage), shock nearby mobs away, dust ring, Wind Burst launch. */
  private smash(target: import('./entities').Mob, fall: number, grounded: boolean, wind: number): void {
    const c = this.c, b = this.body, tb = target.body;
    b.vy = 0.01; b.fallDist = 0;
    c.sound.play(grounded ? (fall > 5 ? 'mace_smash_heavy' : 'mace_smash') : 'mace_smash_air', tb.x, tb.y, tb.z);
    const under = c.world.get(Math.floor(tb.x), Math.floor(tb.y - 0.2), Math.floor(tb.z));
    if (grounded && under) for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, r = 0.6 + Math.random() * 1.6; c.particles.blockHit(tb.x + Math.cos(a) * r, tb.y + 0.1, tb.z + Math.sin(a) * r, under, 1, 0.4); }
    for (const o of c.ents.mobs) {
      if (o === target || o.deathTime > 0 || o.kind === 'ender_dragon') continue;
      const ob = o.body, dx = ob.x - tb.x, dz = ob.z - tb.z, d = Math.hypot(dx, ob.y - tb.y, dz), k = smashKnockback(d, fall);
      if (k <= 0) continue;
      const len = Math.hypot(dx, dz) || 1; ob.vx += dx / len * k; ob.vz += dz / len * k; ob.vy = Math.max(ob.vy, 0.7); ob.onGround = false;
    }
    if (wind) {
      b.vy = windBurstLaunch(wind); b.fallDist = 0; this.impulseY = b.y;
      c.sound.play('wind_burst', b.x, b.y, b.z); c.particles.smoke(b.x, b.y + 0.3, b.z, 16, 0.95, 0.6, 0.35);
    }
  }
  /** What a mob click can do to the hand (shared by local clicks and replies from the realm's host). */
  private interactor(slot: number): Interactor {
    const c = this.c, me = this;
    return {
      held: () => this.inv[slot], creative: this.creative, sneaking: this.sneaking,
      consume: () => { if (!me.creative) take(me.inv, slot); c.hud.hotbar(me.inv, me.selected); },
      replaceHeld: (st) => { const cur = me.inv[slot]; if (me.creative) { if (give(me.inv, st)) c.ents.drop(st, me.body.x, me.body.y + 1, me.body.z); } else if (cur && cur.n > 1) { cur.n--; if (give(me.inv, st)) c.ents.drop(st, me.body.x, me.body.y + 1, me.body.z); } else me.inv[slot] = st; c.hud.hotbar(me.inv, me.selected); },
      give: (st) => { if (give(me.inv, st)) c.ents.drop(st, me.body.x, me.body.y + 1, me.body.z); c.hud.hotbar(me.inv, me.selected); },
      wear: (n) => me.wearSlot(slot, n), mount: (v) => me.mount(v), trade: (v) => me.trade(v),
      actionbar: (t) => c.hud.actionbar(t, 2), swing: () => me.startSwing(),
    };
  }
  /** Right-click on a mob through creatures.ts (another player's mob: ask the realm's host). */
  private useMob(m: Mob): boolean {
    const c = this.c, slot = this.selected;
    if (m.puppet && c.netUse) { if (m.deathTime > 0) return false; c.netUse(m, slot); this.startSwing(); return true; }
    const done = interactMob(m, c.ents.h, this.interactor(slot));
    if (done) this.startSwing();
    return done;
  }
  /** The host's answer to a mob click: apply what it did to the hand. */
  applyUse(slot: number, fx: { k: string; s?: Stack; n?: number; t?: string }[]): void {
    const api = this.interactor(slot);
    for (const f of fx) {
      if (f.k === 'consume') api.consume(); else if (f.k === 'replace' && f.s) api.replaceHeld(f.s); else if (f.k === 'give' && f.s) api.give(f.s);
      else if (f.k === 'wear') api.wear(f.n ?? 1); else if (f.k === 'bar' && f.t) api.actionbar(f.t);
    }
  }
  mount(m: Mob): void {
    if (this.vehicle) this.dismount();
    this.vehicle = m; m.rider = true; m.ctrl.yaw = this.yaw + Math.PI; m.walking = false; this.flying = false;
    seat(m, this.c.ents.h); if (m.kind === 'boat') this.c.sound.block('wood', 'place', m.body.x, m.body.y, m.body.z); else this.c.sound.play(m.kind === 'pig' ? 'saddle' : 'horse', m.body.x, m.body.y, m.body.z, 0.6);
  }
  /** Step off to the side of the mount (wherever there is room). */
  dismount(): void {
    const v = this.vehicle; if (!v) return;
    v.rider = false; this.vehicle = null; v.jumpCharge = 0;
    const b = this.body, w = this.c.world;
    for (const [ox, oz] of [[-Math.cos(this.yaw), Math.sin(this.yaw)], [Math.cos(this.yaw), -Math.sin(this.yaw)], [0, 1], [0, -1], [1, 0], [-1, 0], [0, 0]]) {
      const x = v.body.x + ox * (v.body.w / 2 + 0.5), z = v.body.z + oz * (v.body.w / 2 + 0.5);
      for (const y of [v.body.y, v.body.y + 1]) if (free(w, b, x - b.x, y - b.y, z - b.z)) { b.set(x, y, z); b.vx = b.vy = b.vz = 0; return; }
    }
    b.set(v.body.x, v.body.y + v.body.h, v.body.z);
  }
  /** Open the merchant screen for a villager or wandering trader. */
  private trade(m: Mob): void {
    const h = this.c.ents.h;
    this.c.screens.trade({
      title: m.kind === 'wandering_trader' ? 'Wandering Trader' : (m.prof ?? 'villager').replace(/_/g, ' ').replace(/^./, (ch) => ch.toUpperCase()),
      villager: m.kind === 'villager', level: () => m.vlevel, xp: () => m.vxp, offers: () => m.offers,
      price: (o: Offer) => price(o), covers, done: (o: Offer) => completeTrade(m, o, h),
    });
    m.walking = false; m.workT = 0; h.sound.play('villager_trade', m.body.x, m.body.y, m.body.z, 0.8);
  }
  attackCharge(): number { const t = this.held() && items[this.held()!.id]?.tool; return Math.min(1, this.sinceAttack / ((t?.cooldown ?? 0.25) * 20)); }

  private mine(hit: Hit, pressed: boolean): void {
    const c = this.c, w = c.world, d = defs[hit.v >> 4], key = `${hit.x},${hit.y},${hit.z}`;
    if (key !== this.mineKey) { this.mineKey = key; this.mineProgress = 0; this.mineTicks = 0; }
    this.startSwing();
    if (this.creative) { if (pressed || this.mineDelay === 0) { this.breakBlock(hit); this.mineDelay = 6; } return; }
    if (this.mineDelay > 0) return;
    const ticks = this.breakTime(d);
    if (ticks === Infinity) return;
    if (ticks === 0) { this.breakBlock(hit); return; }
    this.mineProgress += 1 / ticks; this.mineTicks++;
    const n = DIRS[hit.face];
    c.particles.blockHit(hit.px + n[0] * 0.06, hit.py + n[1] * 0.06, hit.pz + n[2] * 0.06, hit.v, 1, 0.25);
    if (this.mineTicks % 4 === 1) c.sound.block(d.sound, 'hit', hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    if (this.mineProgress >= 1) { this.breakBlock(hit); this.mineDelay = 5; }
    void w;
  }
  private breakBlock(hit: Hit): void {
    const c = this.c, w = c.world, { x, y, z, v } = hit, d = defs[v >> 4], s = this.held(), t = s && items[s.id]?.tool;
    c.particles.blockBreak(x, y, z, v);
    c.sound.block(d.sound, 'break', x + 0.5, y + 0.5, z + 0.5);
    if (!this.creative) {
      const silk = levelOf(s, 'silk_touch') > 0, drops = c.sim.dropsFor(v, t ? (t.kind === 'sword' ? '' : t.kind) : '', t?.tier ?? 0, { silk, fortune: levelOf(s, 'fortune') });
      for (const st of drops) c.ents.dropAt(x, y, z, st);
      const ore = ORE_XP[d.key];
      if (ore && !silk && (drops.length || d.key === 'spawner')) c.ents.xp(x + 0.5, y + 0.5, z + 0.5, ore[0] + Math.floor(Math.random() * (ore[1] - ore[0] + 1)));
      if (d.hardness > 0 && t) this.damageTool(t.kind === 'sword' ? 2 : 1);
      this.exhaust(0.005);
    }
    const below = w.id(x, y - 1, z);
    w.set(x, y, z, d.waterlogged ? mk(B.water) : d.key === 'ice' && !this.creative && !levelOf(s, 'silk_touch') && (OPAQUE[below] || below === B.water) ? mk(B.water) : 0);
    this.resetMining();
  }

  /** Is the targeted block something you right-click to operate? */
  private usable(hit: Hit): boolean { const id = hit.v >> 4; return id === B.crafting_table || id === B.furnace || id === B.chest || id === B.enchanting_table || id === B.grindstone || id === B.anvil || id === B.chipped_anvil || id === B.damaged_anvil || ((defs[id].key.endsWith('_door')||defs[id].key.endsWith('_trapdoor')||defs[id].key.endsWith('_fence_gate'))&&!defs[id].key.startsWith('iron_')) || id === B.bed || (id === B.tnt && this.heldId() === 'flint_and_steel') || (id === B.campfire && this.campfireUse(hit.v)); }
  /** Right click on a campfire: add raw food, douse it with a shovel or water, or light it. */
  private campfireUse(v: number): boolean { const id = this.heldId() ?? '', lit = !!(v & 4); return (!!CAMPFIRE_COOK[id]) || (lit && (items[id]?.tool?.kind === 'shovel' || id === 'water_bucket')) || (!lit && (id === 'flint_and_steel' || id === 'fire_charge')); }
  private consume(): void { if (!this.creative) { take(this.inv, this.usingOffhand?EQUIP.offhand:this.selected); } this.c.hud.hotbar(this.inv, this.selected); }

  private use(): boolean {
    const c = this.c, w = c.world, hit = this.target, s = this.held(), def = s ? items[s.id] : null;
    if (hit && !this.sneaking && this.usable(hit)) { this.operate(hit); this.startSwing(); return true; }
    if(s&&def?.armor){const index=def.armor.slot;if(!this.creative&&levelOf(this.inv[index],'binding_curse'))return false;[this.inv[this.usingOffhand?EQUIP.offhand:this.selected],this.inv[index]]=[this.inv[index],s];c.sound.play('equip');c.hud.hotbar(this.inv,this.selected);return true;}
    // Boats go on water (aimed through it) or on top of a block, facing where you look.
    const wood = boatWood(def?.id);
    if (wood) {
      const [ex, ey, ez] = this.eyePos(), [dx, dy, dz] = this.look(), fh = w.ray(ex, ey, ez, dx, dy, dz, 5, true), at = fh && boatSpot(c.ents.h, fh);
      if (!at) return false;
      const m = new Mob(c.ents.h, 'boat', at[0], at[1], at[2]); m.variant = wood; m.rebuild(c.ents.h); m.yaw = m.pYaw = this.yaw + Math.PI;
      c.ents.add(m); c.sound.block('wood', 'place', at[0], at[1], at[2]); this.consume(); this.startSwing(); return true;
    }
    // Buckets work on fluids, which the normal target ray ignores.
    if (def && FISH_BUCKET[def.id]) {
      // Empty a mob bucket: water plus the mob it held.
      const [ex, ey, ez] = this.eyePos(), [dx, dy, dz] = this.look(), fh = w.ray(ex, ey, ez, dx, dy, dz, 4.5, true);
      if (!fh) return false;
      const into = defs[fh.v >> 4].replaceable && !defs[fh.v >> 4].solid ? fh : { x: fh.x + DIRS[fh.face][0], y: fh.y + DIRS[fh.face][1], z: fh.z + DIRS[fh.face][2] };
      const cur = w.get(into.x, into.y, into.z); if (cur !== 0 && cur >> 4 !== B.water && defs[cur >> 4].solid) return false;
      if (w.dim !== 'nether') w.set(into.x, into.y, into.z, mk(B.water));
      const m = c.ents.add(new Mob(c.ents.h, FISH_BUCKET[def.id] as Mob['kind'], into.x + 0.5, into.y + 0.1, into.z + 0.5)); fromBucket(m, c.ents.h, s!);
      c.sound.play('bucket', undefined, undefined, undefined, 1, 0.8); this.startSwing();
      if (!this.creative) this.inv[this.usingOffhand ? EQUIP.offhand : this.selected] = { id: 'bucket', n: 1 };
      c.hud.hotbar(this.inv, this.selected); return true;
    }
    if (def && (def.id === 'bucket' || def.id === 'water_bucket' || def.id === 'lava_bucket')) {
      const [ex, ey, ez] = this.eyePos(), [dx, dy, dz] = this.look(), fh = w.ray(ex, ey, ez, dx, dy, dz, 4.5, true);
      if (!fh) return false;
      if (def.id === 'bucket') {
        const id = fh.v >> 4;
        if ((id !== B.water && id !== B.lava) || (fh.v & 15) !== 0) return false;
        w.set(fh.x, fh.y, fh.z, 0); c.sound.play('bucket'); this.startSwing();
        if (!this.creative) { const full = { id: id === B.water ? 'water_bucket' : 'lava_bucket', n: 1 }; if (s!.n === 1) this.inv[this.usingOffhand?EQUIP.offhand:this.selected] = full; else { s!.n--; if (give(this.inv, full)) c.ents.drop(full, this.body.x, this.body.y + 1, this.body.z); } }
        c.hud.hotbar(this.inv, this.selected); return true;
      }
      const tid = fh.v >> 4, into = defs[tid].replaceable && !defs[tid].solid ? fh : { x: fh.x + DIRS[fh.face][0], y: fh.y + DIRS[fh.face][1], z: fh.z + DIRS[fh.face][2] };
      const cur = w.get(into.x, into.y, into.z), cd = defs[cur >> 4];
      if (cur !== 0 && (cd.solid || !cd.replaceable)) return false;
      if(def.id==='water_bucket'&&w.dim==='nether'){c.particles.smoke(into.x+.5,into.y+.5,into.z+.5,8,.5,.2);if(!this.creative)this.inv[this.usingOffhand?EQUIP.offhand:this.selected]={id:'bucket',n:1};this.startSwing();return true;}
      w.set(into.x, into.y, into.z, mk(def.id === 'water_bucket' ? B.water : B.lava)); c.sound.play('bucket', undefined, undefined, undefined, 1, 0.8); this.startSwing();
      if (!this.creative) this.inv[this.usingOffhand?EQUIP.offhand:this.selected] = { id: 'bucket', n: 1 };
      c.hud.hotbar(this.inv, this.selected); return true;
    }
    if(def?.id==='experience_bottle'){const [x,y,z]=this.eyePos(),p=this.pitch+20*Math.PI/180,cp=Math.cos(p),dx=-Math.sin(this.yaw)*cp,dy=Math.sin(p),dz=-Math.cos(this.yaw)*cp;c.ents.add(new Orb(c.ents.h,'bottle',x,y-.1,z,dx*.7+this.body.vx,dy*.7,dz*.7+this.body.vz));c.sound.play('throw');this.consume();this.startSwing();return true;}
    if(def?.id==='ender_pearl'){const [x,y,z]=this.eyePos(),[dx,dy,dz]=this.look();c.ents.add(new Orb(c.ents.h,'pearl',x,y-.1,z,dx*1.5,dy*1.5,dz*1.5));this.consume();this.startSwing();return true;}
    if(def?.id==='eye_of_ender'){
      if(hit&&hit.v>>4===B.end_portal_frame){if(hit.v&4)return false;w.set(hit.x,hit.y,hit.z,hit.v|4);this.consume();activateEndPortal(w,hit.x,hit.y,hit.z);c.sound.play('pop');this.startSwing();return true;}
      if(w.dim!=='overworld'){c.hud.actionbar('The eye only searches in the Overworld');return false;}
      const p=this.body,[x,z]=strongholds(w.seed).sort((a,b)=>Math.hypot(a[0]-p.x,a[1]-p.z)-Math.hypot(b[0]-p.x,b[1]-p.z))[0],dist=Math.hypot(x-p.x,z-p.z),dx=(x-p.x)/(dist||1),dz=(z-p.z)/(dist||1);
      for(let i=1;i<=24;i++)c.particles.smoke(p.x+dx*i*.5,p.y+1.5+Math.sin(i/24*Math.PI)*3,p.z+dz*i*.5,2,.15,.02,.5);
      c.hud.actionbar(dist<16?'The eye sinks toward the stronghold below':`The eye travels ${Math.abs(dx)>.35?(dx>0?'east':'west'):''}${Math.abs(dx)>.35&&Math.abs(dz)>.35?' / ':''}${Math.abs(dz)>.35?(dz>0?'south':'north'):''}`,4);
      this.consume();if(Math.random()>.2)c.ents.dropAt(Math.floor(p.x+dx*12),Math.floor(p.y+2),Math.floor(p.z+dz*12),{id:'eye_of_ender',n:1});this.startSwing();return true;
    }
    if (!hit || !s || !def) return false;
    const tid = hit.v >> 4;
    if (def.tool?.kind === 'hoe' && (tid === B.grass || tid === B.dirt) && hit.face !== 3 && w.get(hit.x, hit.y + 1, hit.z) === 0) {
      w.set(hit.x, hit.y, hit.z, mk(B.farmland)); c.sound.block('gravel', 'place', hit.x, hit.y, hit.z); this.damageTool(1); this.startSwing(); return true;
    }
    if (def.id === 'flint_and_steel') { const n=DIRS[hit.face],x=hit.x+n[0],y=hit.y+n[1],z=hit.z+n[2];if(!ignitePortal(w,x,y,z)&&w.get(x,y,z)===0)w.set(x,y,z,mk(B.fire));c.sound.play('ignite', hit.x, hit.y, hit.z); this.damageTool(1); this.startSwing(); return true; }
    if (isHangingItem(def.id)) { if (!placeHanging(c.ents, hit, def.id, this.yaw)) return false; this.consume(); this.startSwing(); return true; }
    if (def.block === undefined) return false;
    return this.place(hit, def.block, s);
  }

  private operate(hit: Hit): void {
    const c = this.c, w = c.world, { x, y, z, v } = hit, id = v >> 4, key = `${x},${y},${z}`;
    if (id === B.campfire) {
      const held = this.heldId() ?? '', lit = !!(v & 4);
      if (CAMPFIRE_COOK[held]) {
        let be = c.blockEntities.get(key); if (!be || be.type !== 'campfire') c.blockEntities.set(key, (be = newCampfire()));
        const i = be.slots.findIndex((s) => !s); if (i < 0) return;
        be.slots[i] = { id: held, n: 1 }; be.times[i] = 0; this.consume();
        if (!c.ents.list.some((e) => e instanceof CampfireFood && !e.dead && e.x === x && e.y === y && e.z === z)) c.ents.add(new CampfireFood(c.ents.h, x, y, z, () => { const b = c.blockEntities.get(key); return b?.type === 'campfire' ? b : undefined; }));
        c.sound.block('wood', 'place', x + 0.5, y + 0.5, z + 0.5); return;
      }
      if (lit && (items[held]?.tool?.kind === 'shovel' || held === 'water_bucket')) {
        w.set(x, y, z, v & ~4); c.particles.smoke(x + 0.5, y + 0.5, z + 0.5, 12, 0.6, 0.4); c.sound.play('fizz', x + 0.5, y + 0.5, z + 0.5);
        if (held === 'water_bucket') { if (!this.creative) this.inv[this.selected] = { id: 'bucket', n: 1 }; } else this.damageTool(1);
        return;
      }
      if (!lit && (held === 'flint_and_steel' || held === 'fire_charge')) { w.set(x, y, z, v | 4); c.sound.play('ignite', x + 0.5, y + 0.5, z + 0.5); if (held === 'flint_and_steel') this.damageTool(1); else this.consume(); }
      return;
    }
    if (id === B.crafting_table) c.screens.show('crafting');
    else if (id === B.enchanting_table) c.screens.show('enchanting', undefined, { shelves: this.shelves(x, y, z) });
    else if (id === B.anvil || id === B.chipped_anvil || id === B.damaged_anvil) { this.anvilAt = [x, y, z]; c.screens.show('anvil'); }
    else if (id === B.grindstone) c.screens.show('grindstone');
    else if (id === B.furnace) {
      const open = (): void => { if (w.id(x, y, z) !== B.furnace) return; let be = c.blockEntities.get(key); if (!be || be.type !== 'furnace') c.blockEntities.set(key, (be = newFurnace())); c.screens.show('furnace', be); };
      if (c.netOpen) c.netOpen([key], open); else open();
    }
    else if (id === B.chest) {
      const halves = chestHalves(w, x, y, z);
      if (halves.some(p => defs[w.id(p.x, p.y + 1, p.z)].opaque)) return;
      const open = (): void => {
        if (w.id(x, y, z) !== B.chest) return;
        const containers = halves.map(p => {
          const k = chestKey(p); let be = c.blockEntities.get(k);
          if (!be || be.type !== 'chest') { be = newChest(); c.blockEntities.set(k, be); }
          return be;
        });
        c.sound.play('chest', x, y, z);
        c.screens.show('chest', containers.length === 2 ? doubleChest(containers[0], containers[1]) : containers[0]);
      };
      if (c.netOpen) c.netOpen(halves.map((p) => chestKey(p)), open); else open();
    }
    else if (defs[id].key.endsWith('_trapdoor')||defs[id].key.endsWith('_fence_gate')){w.set(x,y,z,v^4);c.sound.play('door',x,y,z);}
    else if (defs[id].door) {
      // Both halves swing together — and so does the other leaf of a double door.
      const m = v & 15, swing = (dx: number, dz: number): void => {
        for (const yy of [y, m & 8 ? y - 1 : y + 1]) { const o = w.get(dx, yy, dz); if (defs[o >> 4].door && ((o ^ v) & 4) === 0) w.set(dx, yy, dz, o ^ 4); }
      };
      const pair = w.doorPartner(x, y, z);
      swing(x, z); if (pair) swing(pair[0], pair[1]);
      c.sound.play('door', x, y, z, 1, m & 4 ? 0.9 : 1.1);
      this.unstick();
    } else if (id === B.tnt) { w.set(x, y, z, 0); c.sim.hooks.primeTnt(x, y, z, 80); c.sound.play('ignite', x, y, z); this.damageTool(1); }
    else if (id === B.bed) {
      if(w.dim!=='overworld'){w.set(x,y,z,0);c.sim.explode(x+.5,y+.5,z+.5,5);return;}
      this.spawn = [x + 0.5, y + 0.6, z + 0.5]; this.lastSpawn = [...this.spawn];
      if (!c.isNight()) { c.hud.actionbar('You can sleep only at night. Respawn point set'); return; }
      if (c.ents.mobs.some((m) => m.stats.hostile && Math.hypot(m.body.x - x, m.body.z - z) < 8 && Math.abs(m.body.y - y) < 5)) { c.hud.actionbar('You may not rest now; there are monsters nearby'); return; }
      c.sleep(x, y, z);
    }
  }

  /** A door just swung into where we stand: step out of it rather than be stuck inside it. */
  private unstick(): void {
    const b = this.body, w = this.c.world;
    if (free(w, b, 0, 0, 0)) return;
    for (let d = 0.0625; d <= 0.75; d += 0.0625) for (const [ox, oz] of [[d, 0], [-d, 0], [0, d], [0, -d]]) if (free(w, b, ox, 0, oz)) { b.set(b.x + ox, b.y, b.z + oz); return; }
  }
  private place(hit: Hit, blockId: number, s: Stack): boolean {
    const c = this.c, w = c.world, d = defs[blockId], n = DIRS[hit.face], td = defs[hit.v >> 4];
    const fy = hit.py - hit.y, facing = ((Math.round((-this.yaw / (Math.PI / 2)) % 4) + 4 + 2) % 4), facePlayer = (facing + 2) & 3;
    // Slab stacking: clicking the open half of a matching slab completes the block.
    if (SLABS[d.key] && hit.v >> 4 === blockId && ((hit.face === 2 && !(hit.v & 1)) || (hit.face === 3 && hit.v & 1))) {
      w.set(hit.x, hit.y, hit.z, mk(B[SLABS[d.key]])); this.placed(d, hit.x, hit.y, hit.z); return true;
    }
    let x = hit.x, y = hit.y, z = hit.z;
    if (!(td.replaceable && !td.solid) && !(hit.v >> 4 === B.snow)) { x += n[0]; y += n[1]; z += n[2]; }
    if (y < 1 || y >= H) return false;
    const cur = w.get(x, y, z), cd = defs[cur >> 4];
    if (SLABS[d.key] && cur >> 4 === blockId) { w.set(x, y, z, mk(B[SLABS[d.key]])); this.placed(d, x, y, z); return true; }
    if (cur !== 0 && !(cd.replaceable && !cd.solid) && cur >> 4 !== B.snow) return false;
    let meta = 0;
    const key = d.key;
    if (isLog(blockId)) meta = hit.face < 2 ? 1 : hit.face > 3 ? 2 : 0;
    else if (isLeaves(blockId)) meta = 1;
    else if (key === 'furnace' || key === 'chest' || key === 'pumpkin' || key === 'jack_o_lantern') meta = facePlayer;
    else if (key === 'campfire') meta = facing | 4;
    else if (key.endsWith('_stairs')) meta = facing | (hit.face === 3 || (hit.face !== 2 && fy > 0.5) ? 4 : 0);
    else if (SLABS[key]) meta = hit.face === 3 || (hit.face !== 2 && fy > 0.5) ? 1 : 0;
    else if (key === 'torch') { if (hit.face === 3) return false; meta = hit.face === 2 ? 0 : FACE_TO_FACING[hit.face] + 1; if (!c.sim.canStay(mk(blockId, meta), x, y, z)) { meta = 0; } }
    else if (key === 'ladder') { if (hit.face === 2 || hit.face === 3) return false; meta = FACE_TO_FACING[hit.face]; }
    else if(key.endsWith('_trapdoor')||key.endsWith('_fence_gate')||key==='end_portal_frame')meta=facing;
    else if(key==='anvil'||key==='chipped_anvil'||key==='damaged_anvil')meta=(facing+1)&3;
    else if (key.endsWith('_door')) meta = facing;
    else if (key === 'bed') meta = facing;
    else if (key === 'lily_pad') {
      const [ex, ey, ez] = this.eyePos(), [dx, dy, dz] = this.look(), fh = w.ray(ex, ey, ez, dx, dy, dz, 4.5, true);
      if (!fh || fh.v >> 4 !== B.water || w.get(fh.x, fh.y + 1, fh.z) !== 0) return false;
      x = fh.x; y = fh.y + 1; z = fh.z;
    }
    const chestPlan = key === 'chest' ? chestPlacement(w, x, y, z, meta) : null;
    if (key === 'chest') { if (!chestPlan) return false; meta = chestPlan.facing | chestPlan.half; }
    const v = mk(blockId, meta);
    if (!c.sim.canStay(v, x, y, z) && !key.endsWith('_door') && key !== 'bed') return false;
    if (key.endsWith('_door')) { if (w.get(x, y + 1, z) !== 0 || !OPAQUE[w.id(x, y - 1, z)]) return false; }
    if (key === 'bed') { const hx = x + FDX[facing], hz = z + FDZ[facing]; if (w.get(hx, y, hz) !== 0 || !defs[w.id(x, y - 1, z)].solid || !defs[w.id(hx, y - 1, hz)].solid) return false; }
    // Don't place solid blocks inside yourself (or mobs).
    if (d.solid && key !== 'lily_pad') {
      const b = this.body, hw = 0.3;
      if (x + 1 > b.x - hw && x < b.x + hw && z + 1 > b.z - hw && z < b.z + hw && y + 1 > b.y && y < b.y + 1.8) {
        w.set(x, y, z, v); const ok = free(w, b, 0, 0, 0); if (!ok) { w.set(x, y, z, cur); return false; }
      }
      for (const m of c.ents.mobs) { const mb = m.body, mw = mb.w / 2; if (x + 1 > mb.x - mw && x < mb.x + mw && z + 1 > mb.z - mw && z < mb.z + mw && y + 1 > mb.y && y < mb.y + mb.h) return false; }
    }
    if (chestPlan) joinChest(w, x, y, z, chestPlan); else w.set(x, y, z, v);
    if (key.endsWith('_door')) w.set(x, y + 1, z, mk(blockId, meta | 8));
    if (key === 'bed') w.set(x + FDX[facing], y, z + FDZ[facing], mk(blockId, meta | 4));
    this.placed(d, x, y, z);
    void s;
    return true;
  }
  private placed(d: BlockDef, x: number, y: number, z: number): void {
    this.c.sound.block(d.sound, 'place', x + 0.5, y + 0.5, z + 0.5); this.startSwing(); this.consume();
  }
  /** Q: toss the held item forward. */
  toss(all: boolean): void {
    const s = this.held(); if (!s || !this.alive) return;
    const n = all ? s.n : 1, [ex, ey, ez] = this.eyePos(), [dx, dy, dz] = this.look();
    this.c.ents.drop({ ...s, n }, ex, ey - 0.3, ez, dx * 0.3, dy * 0.3 + 0.1, dz * 0.3, 40);
    take(this.inv, this.selected, n); this.c.hud.hotbar(this.inv, this.selected); this.startSwing();
  }
  /** Middle click in creative: put the targeted block in hand. */
  pick(): void {
    if (!this.target) return;
    const id = defs[this.target.v >> 4].item, at = this.inv.findIndex((s, i) => i < 9 && s?.id === id);
    if (at >= 0) this.selected = at; else if (this.creative && items[id]) this.inv[this.selected] = { id, n: 1 };
    this.c.hud.hotbar(this.inv, this.selected);
  }
}
