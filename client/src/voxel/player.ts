/** The player: movement, survival stats, mining, placing, using and fighting. Ticks at 20 Hz. */
import { Body, travel, move, accelerate, free } from './physics';
import { B, defs, mk, SLAB_FULL, OPAQUE, isLog, isLeaves, type BlockDef, type Stack } from './blocks';
import { items, itemName, durabilityOf } from './items';
import { type Slot, give, take, newChest, newFurnace, doubleChest, type BlockEntity } from './inventory';
import { EQUIP, INVENTORY_SIZE, armorTotals, armorDamage, shieldFaces } from './equipment';
import { chestPlacement, joinChest, chestHalves, chestKey } from './chests';
import { FDX, FDZ, type Sim } from './sim';
import { Orb, type Entities } from './entities';
import type { Particles } from './render/particles';
import type { Sound } from './audio';
import type { Hud } from './ui/hud';
import type { Screens } from './ui/screens';
import { ignitePortal, activateEndPortal } from './portals';
import { strongholds } from './structures-overworld';
import { H, type World, type Hit } from './world';

export interface Ctx {
  world: World; sim: Sim; ents: Entities; particles: Particles; sound: Sound; hud: Hud; screens: Screens;
  blockEntities: Map<string, BlockEntity>;
  isNight(): boolean;
  sleep(): void;
  died(cause: string): void;
}
export type Input = { keys: Set<string>; left: boolean; right: boolean; leftHit: boolean; rightHit: boolean };
const SLABS: Record<string, string> = { oak_slab: 'oak_planks', cobblestone_slab: 'cobblestone', stone_brick_slab: 'stone_bricks', brick_slab: 'bricks', sandstone_slab: 'sandstone', ...SLAB_FULL };
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const FACE_TO_FACING = [3, 1, -1, -1, 0, 2];

export class Player {
  body = new Body(0.6, 1.8);
  yaw = 0; pitch = 0;
  health = 20; hunger = 20; saturation = 5; exhaustion = 0; air = 300;
  inv: Slot[] = Array<Slot>(INVENTORY_SIZE).fill(null); selected = 0;
  blocking=false;blockTicks=0;shieldCooldown=0;bowCharge=0;private usingOffhand=false;
  creative = false; flying = false; sprinting = false; sneaking = false; alive = true;
  spawn: [number, number, number] | null = null;
  target: Hit | null = null; mineProgress = 0; private mineKey = ''; private mineDelay = 0; private mineTicks = 0;
  swing = 0; swinging = false; pSwing = 0; eat = 0; hurtTime = 0; private invuln = 0; private sinceAttack = 100; private useDelay = 0;
  walk = 0; pWalk = 0; bob = 0; pBob = 0; eye = 1.62; pEye = 1.62; fovMod = 1;
  private foodTimer = 0; private lastW = -100; private lastSpace = -100; private stepDist = 0; private wasInWater = false; private tickN = 0; private wHeld = false; private spaceHeld = false;
  flashTicks = 0;
  constructor(private c: Ctx) { this.body.step = 0.6; }

  held(): Slot { return this.inv[this.usingOffhand?EQUIP.offhand:this.selected]; }
  heldId(): string | null { return this.held()?.id ?? null; }
  private shieldSlot():number{return this.heldId()==='shield'?this.selected:this.inv[EQUIP.offhand]?.id==='shield'?EQUIP.offhand:-1;}
  swapHands():void{[this.inv[this.selected],this.inv[EQUIP.offhand]]=[this.inv[EQUIP.offhand],this.inv[this.selected]];this.blocking=false;this.blockTicks=0;this.bowCharge=0;this.eat=0;this.resetMining();this.c.hud.hotbar(this.inv,this.selected);}
  armor():number{return armorTotals(this.inv).points;}
  private wearSlot(index:number,n:number):void{const s=this.inv[index];if(!s||this.creative||!durabilityOf(s.id))return;s.d=(s.d??0)+n;if(s.d>=durabilityOf(s.id)){this.inv[index]=null;this.c.sound.play('tool_break');this.c.hud.actionbar(`${itemName(s.id)} broke`);}this.c.hud.hotbar(this.inv,this.selected);}
  give(s: Stack): number { const left = give(this.inv, s); if (left !== s.n) this.c.hud.hotbar(this.inv, this.selected); return left; }
  eyePos(a = 1): [number, number, number] { const [x, y, z] = this.body.lerp(a); return [x, y + this.pEye + (this.eye - this.pEye) * a, z]; }
  look(): [number, number, number] { const cp = Math.cos(this.pitch); return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp]; }
  private exhaust(n: number): void { if (!this.creative) this.exhaustion += n; }

  // ── Damage ─────────────────────────────────────────────────────────────────────────────────────
  hurt(n: number, fromX?: number, fromZ?: number, cause = 'generic'): void {
    if (this.creative || !this.alive || this.invuln > 0 || n <= 0) return;
    const original=n;
    if(this.blocking&&this.blockTicks>=5&&this.shieldCooldown===0&&fromX!==undefined&&fromZ!==undefined&&shieldFaces(this.yaw,this.body.x,this.body.z,fromX,fromZ)&&!['fire','magma','fall','drown','lava','starve','suffocate','void'].includes(cause)){
      const slot=this.heldId()==='shield'?this.selected:EQUIP.offhand;if(this.inv[slot]?.id==='shield'){if(n>=3)this.wearSlot(slot,1+Math.floor(n));this.c.sound.play('shield_block');this.c.hud.actionbar('Blocked',.6);return;}
    }
    if(!['fall','drown','starve','suffocate','void'].includes(cause)){const armor=armorTotals(this.inv);n=armorDamage(n,armor.points,armor.toughness);for(let i=36;i<40;i++)if(this.inv[i])this.wearSlot(i,Math.max(1,Math.floor(original/4)));}
    this.health = Math.max(0, this.health - n); this.invuln = 10; this.hurtTime = 10; this.flashTicks = 12; this.exhaust(0.1);
    this.c.sound.play(cause === 'fall' ? 'fall' : 'hurt');
    if (fromX !== undefined && fromZ !== undefined) {
      const b = this.body; let dx = b.x - fromX, dz = b.z - fromZ; const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
      b.vx = b.vx / 2 + dx * 0.4; b.vz = b.vz / 2 + dz * 0.4; b.vy = Math.min(0.4, b.vy / 2 + 0.36);
    }
    if (this.health <= 0) this.die(cause);
  }
  private die(cause: string): void {
    this.alive = false; this.sprinting = false;this.blocking=false;this.blockTicks=0;this.bowCharge=0; this.eat = 0;
    const b = this.body;
    for (let i = 0; i < INVENTORY_SIZE; i++) { const s = this.inv[i]; if (s) this.c.ents.drop(s, b.x, b.y + 1, b.z, (Math.random() - 0.5) * 0.3, 0.25 + Math.random() * 0.2, (Math.random() - 0.5) * 0.3, 40); this.inv[i] = null; }
    this.c.hud.hotbar(this.inv, this.selected);
    this.c.died(cause);
  }
  respawn(x: number, y: number, z: number): void {
    this.body.set(x, y, z); this.body.vx = this.body.vy = this.body.vz = 0; this.body.fallDist = 0;
    this.burning=0;this.health = 20; this.hunger = 20; this.saturation = 5; this.exhaustion = 0; this.air = 300; this.alive = true; this.hurtTime = 0; this.invuln = 60; this.flying = false;
  }

  // ── Tick ───────────────────────────────────────────────────────────────────────────────────────
  tick(inp: Input, active: boolean): void {
    const c = this.c, b = this.body, w = c.world, k = inp.keys; this.tickN++;
    this.pSwing = this.swing; this.pWalk = this.walk; this.pBob = this.bob; this.pEye = this.eye;
    if (this.invuln > 0) this.invuln--; if (this.hurtTime > 0) this.hurtTime--; if (this.flashTicks > 0) this.flashTicks--;
    if (this.useDelay > 0) this.useDelay--;
    this.sinceAttack++;if(this.shieldCooldown>0)this.shieldCooldown--;
    const crouchShield=active&&k.has('ShiftLeft')&&!this.flying&&this.shieldSlot()>=0&&this.shieldCooldown===0;
    if(!active||!inp.right&&!crouchShield){this.blocking=false;this.blockTicks=0;}
    if (this.swinging) { this.swing += 1 / 6; if (this.swing >= 1) { this.swing = 0; this.swinging = false; } }
    if (!this.alive) { b.px = b.x; b.py = b.y; b.pz = b.z; return; }
    if (!w.ready(b.x, b.z)) { b.px = b.x; b.py = b.y; b.pz = b.z; return; }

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
    this.eye += ((this.sneaking ? 1.54 : 1.62) - this.eye) * 0.5;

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
      const slow = this.sneaking ? 0.3 : this.eat > 0 || this.blocking || this.bowCharge>0 ? 0.2 : 1, speed = 0.2158 * (this.sprinting ? 1.3 : 1);
      const jumped = jump && b.onGround;
      travel(w, b, str * 0.98 * slow, fwd * 0.98 * slow, this.yaw, speed, jump, this.sneaking);
      if (jumped && !b.onGround) {
        if (this.sprinting) { b.vx += -Math.sin(this.yaw) * 0.2; b.vz += -Math.cos(this.yaw) * 0.2; this.exhaust(0.2); } else this.exhaust(0.05);
      }
    }
    const moved = Math.hypot(b.x - sx, b.z - sz);
    if (this.sprinting) this.exhaust(moved * 0.1); else if (b.inWater) this.exhaust(moved * 0.01);
    // Landing
    if (b.onGround && !wasGround) {
      const under = w.at(b.x, b.y - 0.2, b.z);
      if (fall > 3 && !b.inWater) { this.hurt(Math.ceil(fall - 3), undefined, undefined, 'fall'); c.particles.blockHit(b.x, b.y + 0.1, b.z, under, Math.min(20, Math.floor(fall * 3)), 0.6); }
      if (fall > 0.6 && under) c.sound.block(defs[under >> 4].sound, 'step');
    }
    if (b.onGround || b.inWater || b.onLadder || this.flying) b.fallDist = 0;
    if (b.inWater && !this.wasInWater && b.vy < -0.15) { c.sound.play('splash'); c.particles.splash(b.x, Math.floor(b.y + 1) + 0.9, b.z, 16); }
    this.wasInWater = b.inWater;
    // View bob + footsteps
    const target = b.onGround && !this.flying ? Math.min(0.1, moved) : 0;
    this.bob += (target - this.bob) * 0.4; this.walk += moved * 0.6;
    if (b.onGround && moved > 0.01 && !this.sneaking) {
      this.stepDist += moved;
      if (this.stepDist > 1.9) {
        this.stepDist = 0;
        let under = w.at(b.x, b.y - 0.2, b.z); const top = w.at(b.x, b.y + 0.1, b.z);
        if (top >> 4 === B.snow) under = top;
        if (under) { c.sound.block(defs[under >> 4].sound, 'step'); if (this.sprinting) c.particles.blockHit(b.x, b.y + 0.08, b.z, under, 3, 0.4); }
      }
    } else if (b.inWater && moved > 0.02 && this.tickN % 14 === 0) c.sound.play('swim', undefined, undefined, undefined, 0.5);
    this.fovMod += ((this.sprinting ? 1.15 : 1) * (this.flying ? 1.1 : 1) - this.fovMod) * 0.5;

    this.survive();
    if (active) this.interact(inp); else { this.resetMining(); this.eat = 0;this.blocking=false;this.blockTicks=0;this.bowCharge=0; }
    inp.leftHit = inp.rightHit = false;
  }

  private burning=0;
  private survive(): void {
    if (this.creative) { this.air = 300; return; }
    const c = this.c, b = this.body, w = c.world, t = this.tickN;
    while (this.exhaustion >= 4) { this.exhaustion -= 4; if (this.saturation > 0) this.saturation = Math.max(0, this.saturation - 1); else this.hunger = Math.max(0, this.hunger - 1); }
    this.foodTimer++;
    if (this.hunger >= 18 && this.health < 20) { if (this.foodTimer >= 80) { this.health = Math.min(20, this.health + 1); this.exhaustion += 6; this.foodTimer = 0; } }
    else if (this.hunger <= 0) { if (this.foodTimer >= 80) { if (this.health > 1) this.hurt(1, undefined, undefined, 'starve'); this.foodTimer = 0; } }
    else this.foodTimer = 0;
    const [ex, ey, ez] = this.eyePos(), head = w.at(ex, ey + 0.1, ez), hid = head >> 4;
    if (hid === B.water) {
      if (--this.air <= -20) { this.air = 0; this.hurt(2, undefined, undefined, 'drown'); c.particles.bubble(ex, ey, ez); }
      if (t % 12 === 0) c.particles.bubble(ex + (Math.random() - 0.5) * 0.3, ey - 0.1, ez + (Math.random() - 0.5) * 0.3);
    } else this.air = Math.min(300, this.air + 5);
    if (OPAQUE[hid] && t % 10 === 0) this.hurt(1, undefined, undefined, 'suffocate');
    const feet=w.at(b.x,b.y+.1,b.z)>>4,below=w.at(b.x,b.y-.2,b.z)>>4;
    if(b.inWater)this.burning=0;else if(feet===B.fire||feet===B.soul_fire||b.inLava)this.burning=160;
    if(this.burning>0){this.burning--;if(t%20===0)this.hurt(feet===B.soul_fire?2:1,undefined,undefined,'fire');if(t%4===0)c.particles.flame(b.x+(Math.random()-.5)*.5,b.y+.5,b.z+(Math.random()-.5)*.5);}
    if(below===B.magma_block&&!this.sneaking&&t%10===0)this.hurt(1,undefined,undefined,'magma');
    if (b.inLava && t % 10 === 0) this.hurt(4, undefined, undefined, 'lava');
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
    const [ex, ey, ez] = this.eyePos();
    if (this.c.world.at(ex, ey, ez) >> 4 === B.water) speed /= 5;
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
    const hitMob = c.ents.rayMob(ex, ey, ez, dx, dy, dz, 3);
    const mobFirst = hitMob && (!this.target || hitMob.dist < this.target.dist);
    if (inp.leftHit && !this.blocking) {
      this.startSwing();
      if (mobFirst) { this.attack(hitMob!.mob); this.resetMining(); return; }
      if (!this.target) { this.sinceAttack = 0; c.sound.play('swing', undefined, undefined, undefined, 0.5); }
    }
    if (inp.left && !this.blocking && this.target && !mobFirst) this.mine(this.target, inp.leftHit); else this.resetMining();
    if (this.mineDelay > 0) this.mineDelay--;
    // Right button: use / place / eat
    const main=this.held(),off=this.inv[EQUIP.offhand];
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
    const bowSlot=main?.id==='bow'?this.selected:off?.id==='bow'&&(!main||!items[main.id]?.block&&!items[main.id]?.food&&!items[main.id]?.armor)?EQUIP.offhand:-1;
    if(bowSlot>=0){
      if(inp.right){this.bowCharge=Math.min(20,this.bowCharge+1);return;}
      if(this.bowCharge>=3){const f=Math.min(1,(this.bowCharge/20)**2/3+this.bowCharge/20*2/3),arrow=this.inv.findIndex((v,i)=>i<36&&v?.id==='arrow');
        if(this.creative||arrow>=0||off?.id==='arrow'){if(!this.creative)take(this.inv,arrow>=0?arrow:EQUIP.offhand);c.ents.shoot(ex,ey-.1,ez,dx*f*3,dy*f*3,dz*f*3,Math.ceil(f*6),true);this.wearSlot(bowSlot,1);c.sound.play('arrow_shoot');}}
      this.bowCharge=0;
    }else this.bowCharge=0;
    this.blocking=false;
    const shieldSlot=this.shieldSlot();
    const mainAction=!!main&&(!!items[main.id]?.block||!!items[main.id]?.armor||!!items[main.id]?.food||main.id.includes('bucket')||main.id==='flint_and_steel'||main.id==='eye_of_ender'||main.id==='ender_pearl'||items[main.id]?.tool?.kind==='hoe');
    if(inp.right&&shieldSlot>=0&&this.shieldCooldown===0&&(!mainAction||main?.id==='shield'||this.blockTicks>0)&&!(this.target&&!this.sneaking&&this.usable(this.target))){this.blocking=true;this.blockTicks++;return;}
    this.blockTicks=0;
    if (inp.right && (inp.rightHit || this.useDelay === 0)) { let used=this.use();if(!used&&off&&main?.id!=='shield'){this.usingOffhand=true;try{used=this.use();}finally{this.usingOffhand=false;}}if(!used&&shieldSlot>=0&&this.shieldCooldown===0){this.blocking=true;this.blockTicks=1;return;}if(used||inp.rightHit)this.useDelay=4; }
  }

  private attack(mob: import('./entities').Mob): void {
    const c = this.c, b = this.body, s = this.held(), t = s && items[s.id]?.tool;
    const cool = Math.min(1, this.sinceAttack / ((t?.cooldown ?? 0.25) * 20)), base = t?.damage ?? 1;
    let dmg = base * (0.2 + cool * cool * 0.8);
    const crit = cool > 0.9 && b.vy < 0 && !b.onGround && !b.inWater && !b.onLadder && !this.sprinting && !this.flying;
    if (crit) dmg *= 1.5;
    const kb = this.sprinting && cool > 0.9 ? 0.9 : 0.4;
    this.sinceAttack = 0;
    if (mob.hurt(c.ents.h, dmg, b.x, b.z, kb)) {
      c.sound.play('hit', mob.body.x, mob.body.y, mob.body.z);
      if (crit) { c.particles.crit(mob.body.x, mob.body.y + mob.body.h * 0.5, mob.body.z); c.sound.play('crit'); }
      if (this.sprinting && cool > 0.9) { this.sprinting = false; b.vx *= 0.6; b.vz *= 0.6; }
      this.exhaust(0.1);
      if (t) this.damageTool(t.kind === 'sword' ? 1 : 2);
    }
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
      for (const st of c.sim.dropsFor(v, t ? (t.kind === 'sword' ? '' : t.kind) : '', t?.tier ?? 0)) c.ents.dropAt(x, y, z, st);
      if (d.hardness > 0 && t) this.damageTool(t.kind === 'sword' ? 2 : 1);
      this.exhaust(0.005);
    }
    const below = w.id(x, y - 1, z);
    w.set(x, y, z, d.key === 'ice' && !this.creative && (OPAQUE[below] || below === B.water) ? mk(B.water) : 0);
    this.resetMining();
  }

  /** Is the targeted block something you right-click to operate? */
  private usable(hit: Hit): boolean { const id = hit.v >> 4; return id === B.crafting_table || id === B.furnace || id === B.chest || (defs[id].key.endsWith('_door')||defs[id].key.endsWith('_trapdoor')||defs[id].key.endsWith('_fence_gate')) || id === B.bed || (id === B.tnt && this.heldId() === 'flint_and_steel'); }
  private consume(): void { if (!this.creative) { take(this.inv, this.usingOffhand?EQUIP.offhand:this.selected); } this.c.hud.hotbar(this.inv, this.selected); }

  private use(): boolean {
    const c = this.c, w = c.world, hit = this.target, s = this.held(), def = s ? items[s.id] : null;
    if (hit && !this.sneaking && this.usable(hit)) { this.operate(hit); this.startSwing(); return true; }
    if(s&&def?.armor){const index=def.armor.slot;[this.inv[this.usingOffhand?EQUIP.offhand:this.selected],this.inv[index]]=[this.inv[index],s];c.sound.play('equip');c.hud.hotbar(this.inv,this.selected);return true;}
    // Buckets work on fluids, which the normal target ray ignores.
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
    if (def.block === undefined) return false;
    return this.place(hit, def.block, s);
  }

  private operate(hit: Hit): void {
    const c = this.c, w = c.world, { x, y, z, v } = hit, id = v >> 4, key = `${x},${y},${z}`;
    if (id === B.crafting_table) c.screens.show('crafting');
    else if (id === B.furnace) { let be = c.blockEntities.get(key); if (!be) c.blockEntities.set(key, (be = newFurnace())); c.screens.show('furnace', be); }
    else if (id === B.chest) {
      const halves = chestHalves(w, x, y, z);
      if (halves.some(p => defs[w.id(p.x, p.y + 1, p.z)].opaque)) return;
      const containers = halves.map(p => {
        const k = chestKey(p); let be = c.blockEntities.get(k);
        if (!be || be.type !== 'chest') { be = newChest(); c.blockEntities.set(k, be); }
        return be;
      });
      c.sound.play('chest', x, y, z);
      c.screens.show('chest', containers.length === 2 ? doubleChest(containers[0], containers[1]) : containers[0]);
    }
    else if (defs[id].key.endsWith('_trapdoor')||defs[id].key.endsWith('_fence_gate')){w.set(x,y,z,v^4);c.sound.play('door',x,y,z);}
    else if (defs[id].key.endsWith('_door')) {
      const m = v & 15, oy = m & 8 ? y - 1 : y + 1, o = w.get(x, oy, z);
      w.set(x, y, z, mk(id, m ^ 4)); if (o >> 4 === id) w.set(x, oy, z, mk(id, (o & 15) ^ 4));
      c.sound.play('door', x, y, z, 1, m & 4 ? 0.9 : 1.1);
    } else if (id === B.tnt) { w.set(x, y, z, 0); c.sim.hooks.primeTnt(x, y, z, 80); c.sound.play('ignite', x, y, z); this.damageTool(1); }
    else if (id === B.bed) {
      if(w.dim!=='overworld'){w.set(x,y,z,0);c.sim.explode(x+.5,y+.5,z+.5,5);return;}
      this.spawn = [x + 0.5, y + 0.6, z + 0.5];
      if (!c.isNight()) { c.hud.actionbar('You can sleep only at night. Respawn point set'); return; }
      if (c.ents.mobs.some((m) => m.stats.hostile && Math.hypot(m.body.x - x, m.body.z - z) < 8 && Math.abs(m.body.y - y) < 5)) { c.hud.actionbar('You may not rest now; there are monsters nearby'); return; }
      c.sleep();
    }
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
    else if (key.endsWith('_stairs')) meta = facing | (hit.face === 3 || (hit.face !== 2 && fy > 0.5) ? 4 : 0);
    else if (SLABS[key]) meta = hit.face === 3 || (hit.face !== 2 && fy > 0.5) ? 1 : 0;
    else if (key === 'torch') { if (hit.face === 3) return false; meta = hit.face === 2 ? 0 : FACE_TO_FACING[hit.face] + 1; if (!c.sim.canStay(mk(blockId, meta), x, y, z)) { meta = 0; } }
    else if (key === 'ladder') { if (hit.face === 2 || hit.face === 3) return false; meta = FACE_TO_FACING[hit.face]; }
    else if(key.endsWith('_trapdoor')||key.endsWith('_fence_gate')||key==='end_portal_frame')meta=facing;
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
