/** Everything that moves besides the player: dropped items, falling blocks, primed TNT and mobs. */
import * as T from 'three';
import { Body, move, travel, free } from './physics';
import { B, defs, mk, OPAQUE, type Stack } from './blocks';
import { maxStack } from './items';
import { itemGeometry, blockGeometry, buildModel, skinTexture, MOB_SIZE } from './render/models';
import type { Renderer } from './render/renderer';
import type { Particles } from './render/particles';
import type { Sound } from './audio';
import type { Sim } from './sim';
import { OCEANS, BI } from './gen-common';
import { endSpikes } from './structures-dimensions';
import { H, SEA, type World } from './world';

export interface EntityHost {
  world: World; sim: Sim; r: Renderer; particles: Particles; sound: Sound;
  player: { body: Body; alive: boolean; creative: boolean; heldId(): string | null; look?():[number,number,number]; give(s: Stack): number; hurt(n: number, fromX?: number, fromZ?: number, cause?: string): void };
  gateway?():void;
  dragon?: {hp:number;defeated:boolean};
  isNight(): boolean;
  shoot(x:number,y:number,z:number,vx:number,vy:number,vz:number,damage:number,fromPlayer:boolean,element?:'fire'|'breath'):void;
}
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
const wrap = (a: number): number => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export abstract class Entity {
  dead = false; age = 0;
  abstract body: Body; abstract obj: T.Object3D;
  abstract tick(h: EntityHost): void;
  abstract render(a: number, h: EntityHost): void;
  dispose(): void { const materials=new Set<T.Material>();this.obj.traverse(o=>{if(o instanceof T.Mesh){if(Array.isArray(o.material))o.material.forEach(m=>materials.add(m));else materials.add(o.material);}});materials.forEach(m=>m.dispose()); }
  protected lightOf(h: EntityHost, yOff = 0.4): [number, number] {
    const x = Math.floor(this.body.x), y = Math.floor(this.body.y + yOff), z = Math.floor(this.body.z);
    return [h.world.sky(x, y, z) / 15, h.world.blockLight(x, y, z) / 15];
  }
}

export class ItemEntity extends Entity {
  body = new Body(0.25, 0.25); obj = new T.Group(); mat: T.ShaderMaterial; pickupDelay = 10; private phase = Math.random() * 6.28; private flat: boolean; private shown = 0;
  constructor(h: EntityHost, public stack: Stack, x: number, y: number, z: number) {
    super();
    this.body.set(x, y, z);
    this.mat = h.r.makeObjectMaterial();
    this.flat = itemGeometry(stack.id).flat;
    this.rebuild();
  }
  private rebuild(): void {
    const n = this.stack.n, copies = n > 48 ? 5 : n > 32 ? 4 : n > 16 ? 3 : n > 1 ? 2 : 1;
    if (copies === this.shown) return;
    this.shown = copies; this.obj.clear();
    const { geo } = itemGeometry(this.stack.id), s = this.flat ? 0.5 : 0.25;
    for (let i = 0; i < copies; i++) {
      const m = new T.Mesh(geo, this.mat); m.scale.setScalar(s); m.layers.enable(1);
      if (i > 0) m.position.set(this.flat ? 0 : (Math.random() - 0.5) * 0.25, this.flat ? 0 : (Math.random() - 0.5) * 0.2, this.flat ? i * 0.04 : (Math.random() - 0.5) * 0.25);
      this.obj.add(m);
    }
  }
  tick(h: EntityHost): void {
    const b = this.body;if(!h.world.ready(b.x,b.z)){b.px=b.x;b.py=b.y;b.pz=b.z;return;} this.age++;
    b.px = b.x; b.py = b.y; b.pz = b.z;
    if (b.inWater) { b.vy += 0.012; b.vx *= 0.92; b.vz *= 0.92; if (b.vy > 0.06) b.vy = 0.06; } else b.vy -= 0.04;
    if (!free(h.world, b, 0, 0, 0)) { b.y += 0.1; b.vy = 0.1; } else move(h.world, b, b.vx, b.vy, b.vz);
    const f = b.onGround ? 0.6 * 0.98 : 0.98;
    b.vx *= f; b.vz *= f; b.vy *= 0.98;
    if (b.inLava || b.y < -10 || this.age > 6000) { this.dead = true; return; }
    if (this.pickupDelay > 0) { this.pickupDelay--; return; }
    const p = h.player.body;
    if (h.player.alive && Math.abs(b.x - p.x) < 1.3 && Math.abs(b.z - p.z) < 1.3 && b.y > p.y - 0.75 && b.y < p.y + 2.2) {
      const before = this.stack.n, left = h.player.give(this.stack);
      if (left < before) h.sound.play('pop', b.x, b.y, b.z, 0.5, 1.2 + Math.random() * 0.8);
      if (left === 0) this.dead = true; else { this.stack.n = left; this.rebuild(); }
    }
  }
  /** Fold nearby identical stacks into this one. */
  merge(o: ItemEntity): void {
    if (o === this || o.dead || this.dead || o.stack.id !== this.stack.id || o.stack.d !== undefined || this.stack.d !== undefined) return;
    if (this.stack.n + o.stack.n > maxStack(this.stack.id)) return;
    if (Math.abs(o.body.x - this.body.x) > 0.7 || Math.abs(o.body.y - this.body.y) > 0.5 || Math.abs(o.body.z - this.body.z) > 0.7) return;
    this.stack.n += o.stack.n; o.dead = true; this.pickupDelay = Math.max(this.pickupDelay, o.pickupDelay); this.age = Math.min(this.age, o.age); this.rebuild();
  }
  render(a: number, h: EntityHost): void {
    const [x, y, z] = this.body.lerp(a), t = this.age + a;
    this.obj.position.set(x, y + 0.2 + Math.sin(t / 10 + this.phase) * 0.08 + (this.flat ? 0.1 : 0), z);
    this.obj.rotation.y = t / 20 + this.phase;
    const [s, bl] = this.lightOf(h); this.mat.uniforms.uLightOv.value.set(s, bl, 0);
  }
}

export class FallingBlock extends Entity {
  body = new Body(0.98, 0.98); obj: T.Mesh; mat: T.ShaderMaterial;
  constructor(h: EntityHost, public v: number, x: number, y: number, z: number) {
    super(); this.body.set(x + 0.5, y, z + 0.5);
    this.mat = h.r.makeObjectMaterial(); this.obj = new T.Mesh(blockGeometry(v), this.mat); this.obj.layers.enable(1);
  }
  tick(h: EntityHost): void {
    const b = this.body; this.age++;
    b.px = b.x; b.py = b.y; b.pz = b.z;
    b.vy -= 0.04; move(h.world, b, 0, b.vy, 0); b.vy *= 0.98;
    if (b.onGround || this.age > 600) {
      const x = Math.floor(b.x), y = Math.floor(b.y + 0.3), z = Math.floor(b.z), cur = h.world.get(x, y, z), d = defs[cur >> 4];
      this.dead = true;
      if (cur === 0 || (d.replaceable && !d.solid) || d.shape === 'cross') { if (cur !== 0 && d.shape === 'cross') h.sim.pop(x, y, z); h.world.set(x, y, z, this.v); h.sound.block(defs[this.v >> 4].sound, 'place', b.x, b.y, b.z); }
      else h.sim.hooks.drop(x, y, z, { id: defs[this.v >> 4].item, n: 1 });
    }
  }
  render(a: number, h: EntityHost): void { const [x, y, z] = this.body.lerp(a); this.obj.position.set(x, y + 0.5, z); const [s, bl] = this.lightOf(h); this.mat.uniforms.uLightOv.value.set(s, bl, 0); }
}

export class Tnt extends Entity {
  body = new Body(0.98, 0.98); obj: T.Mesh; mat: T.ShaderMaterial;
  constructor(h: EntityHost, x: number, y: number, z: number, public fuse = 80) {
    super(); this.body.set(x + 0.5, y, z + 0.5);
    const a = Math.random() * 6.28; this.body.vx = Math.sin(a) * 0.02; this.body.vz = Math.cos(a) * 0.02; this.body.vy = 0.2;
    this.mat = h.r.makeObjectMaterial(); this.obj = new T.Mesh(blockGeometry(mk(B.tnt)), this.mat); this.obj.layers.enable(1);
    h.sound.play('fuse', x + 0.5, y, z + 0.5);
  }
  tick(h: EntityHost): void {
    const b = this.body; this.age++;
    b.px = b.x; b.py = b.y; b.pz = b.z;
    b.vy -= 0.04; move(h.world, b, b.vx, b.vy, b.vz); b.vy *= 0.98; b.vx *= b.onGround ? 0.7 : 0.98; b.vz *= b.onGround ? 0.7 : 0.98;
    h.particles.smoke(b.x, b.y + 1.1, b.z, 1, 0.3, 0.05, 0.14);
    if (--this.fuse <= 0) { this.dead = true; h.sim.explode(b.x, b.y + 0.5, b.z, 4); }
  }
  render(a: number, h: EntityHost): void {
    const [x, y, z] = this.body.lerp(a); this.obj.position.set(x, y + 0.5, z);
    const swell = this.fuse < 10 ? 1 + (1 - this.fuse / 10) * 0.25 : 1; this.obj.scale.setScalar(swell);
    const [s, bl] = this.lightOf(h); this.mat.uniforms.uLightOv.value.set(s, Math.max(bl, 0.6), 0);
    this.mat.uniforms.uFlash.value.w = Math.floor(this.fuse / 5) % 2 === 0 ? 0.75 : 0;
  }
}

// ── Mobs ─────────────────────────────────────────────────────────────────────────────────────────
/** Swept thrown pearls and elemental projectiles; all positions are bounded to loaded chunks. */
const breathGeo=new T.IcosahedronGeometry(.8,1);
export class Orb extends Entity {
 body=new Body(.2,.2);obj:T.Mesh;private mat:T.ShaderMaterial|T.MeshBasicMaterial;
 constructor(h:EntityHost,public element:'pearl'|'fire'|'breath',x:number,y:number,z:number,vx:number,vy:number,vz:number){super();this.body.set(x,y,z);this.body.vx=vx;this.body.vy=vy;this.body.vz=vz;this.mat=element==='breath'?new T.MeshBasicMaterial({color:0xb46adc,transparent:true,opacity:.8}):h.r.makeObjectMaterial();this.obj=new T.Mesh(element==='breath'?breathGeo:itemGeometry(element==='pearl'?'ender_pearl':'fire_charge').geo,this.mat);this.obj.scale.setScalar(.35);}
 tick(h:EntityHost):void{
  const b=this.body;b.px=b.x;b.py=b.y;b.pz=b.z;if(++this.age>100){this.dead=true;return;}if(!h.world.loaded(b.x,b.z)){this.dead=true;return;}
  const len=Math.hypot(b.vx,b.vy,b.vz)||1,dx=b.vx/len,dy=b.vy/len,dz=b.vz/len,hit=h.world.ray(b.x,b.y,b.z,dx,dy,dz,len);
  let dist=hit?.dist??len,impact=!!hit;const p=h.player.body;
  if(this.element!=='pearl'&&!h.player.creative&&h.player.alive){const t=Math.max(0,Math.min(dist,(p.x-b.x)*dx+(p.y+1-b.y)*dy+(p.z-b.z)*dz));if(Math.hypot(b.x+dx*t-p.x,b.y+dy*t-p.y-1,b.z+dz*t-p.z)<.8){impact=true;dist=t;h.player.hurt(this.element==='fire'?5:6,b.x,b.z,this.element==='fire'?'blaze':'dragon');}}
  b.x+=dx*dist;b.y+=dy*dist;b.z+=dz*dist;
  if(impact){this.dead=true;if(this.element==='pearl'&&hit?.v&&hit.v>>4===B.end_gateway){h.gateway?.();return;}if(this.element==='pearl'){
    if(h.player.alive){const ox=b.x-dx*.6,oz=b.z-dz*.6,oy=b.y-dy*.6;for(const yy of [oy,Math.floor(oy)+1,Math.floor(oy)+2])if(h.world.loaded(ox,oz)&&free(h.world,p,ox-p.x,yy-p.y,oz-p.z)){p.set(ox,yy,oz);p.vx=p.vy=p.vz=p.fallDist=0;h.player.hurt(5,undefined,undefined,'pearl');break;}}
   }else{h.particles.smoke(b.x,b.y,b.z,12,.9,.1,.7);if(hit&&this.element==='fire'){const [nx,ny,nz]=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]][hit.face];if(h.world.get(hit.x+nx,hit.y+ny,hit.z+nz)===0)h.world.set(hit.x+nx,hit.y+ny,hit.z+nz,mk(B.fire));}}
   return;}
  if(this.element==='pearl'){b.vy-=.03;b.vx*=.99;b.vz*=.99;}else if(this.element==='fire')h.particles.flame(b.x,b.y,b.z);else h.particles.smoke(b.x,b.y,b.z,1,.2,.02,.5);
 }
 render(a:number,h:EntityHost):void{const [x,y,z]=this.body.lerp(a);this.obj.position.set(x,y,z);this.obj.rotation.y=(this.age+a)*.3;const [s,l]=this.lightOf(h);if(this.mat instanceof T.ShaderMaterial)this.mat.uniforms.uLightOv.value.set(s,this.element==='fire'?1:l,0);}
}

export class Arrow extends Entity {
 body=new Body(.12,.12);obj:T.Mesh;private stuck=false;private mat:T.ShaderMaterial;
 constructor(private entities:Entities,x:number,y:number,z:number,vx:number,vy:number,vz:number,private damage:number,private fromPlayer:boolean){super();this.body.set(x,y,z);this.body.vx=vx;this.body.vy=vy;this.body.vz=vz;this.mat=entities.h.r.makeObjectMaterial();this.obj=new T.Mesh(itemGeometry('arrow').geo,this.mat);this.obj.scale.setScalar(.65);this.obj.layers.enable(1);}
 tick(h:EntityHost):void{this.age++;const b=this.body;b.px=b.x;b.py=b.y;b.pz=b.z;if(this.age>1200){this.dead=true;return;}if(this.stuck){if(this.fromPlayer&&this.age>10&&Math.hypot(b.x-h.player.body.x,b.y-h.player.body.y-1,b.z-h.player.body.z)<1.5&&h.player.give({id:'arrow',n:1})===0)this.dead=true;return;}
  const len=Math.hypot(b.vx,b.vy,b.vz);if(len<.0001)return;const dx=b.vx/len,dy=b.vy/len,dz=b.vz/len,wall=h.world.ray(b.x,b.y,b.z,dx,dy,dz,len),reach=wall?wall.dist:len;
  if(this.fromPlayer){const hit=this.entities.rayMob(b.x,b.y,b.z,dx,dy,dz,reach);if(hit){if(hit.mob.kind==='enderman'&&hit.mob.teleport(h)){this.dead=true;return;}hit.mob.hurt(h,this.damage,b.x,b.z,.3);this.dead=true;return;}}
  else if(h.player.alive&&!h.player.creative){const p=h.player.body,lo=[p.x-.3,p.y,p.z-.3],hi=[p.x+.3,p.y+p.h,p.z+.3],o=[b.x,b.y,b.z],d=[dx,dy,dz];let t0=0,t1=reach;for(let a=0;a<3;a++){if(Math.abs(d[a])<1e-8){if(o[a]<lo[a]||o[a]>hi[a]){t1=-1;break;}}else{let a0=(lo[a]-o[a])/d[a],a1=(hi[a]-o[a])/d[a];if(a0>a1)[a0,a1]=[a1,a0];t0=Math.max(t0,a0);t1=Math.min(t1,a1);}}
   if(t0<=t1){h.player.hurt(this.damage,b.x-dx,b.z-dz,'skeleton');this.dead=true;return;}}
  if(wall&&wall.v>>4===B.end_crystal_block){h.world.set(wall.x,wall.y,wall.z,0);this.dead=true;return;}
  if(wall){h.sound.play('arrow_hit',b.x,b.y,b.z,.5);b.x+=dx*Math.max(0,wall.dist-.02);b.y+=dy*Math.max(0,wall.dist-.02);b.z+=dz*Math.max(0,wall.dist-.02);this.stuck=true;return;}
  b.x+=b.vx;b.y+=b.vy;b.z+=b.vz;const drag=h.world.at(b.x,b.y,b.z)>>4===B.water?.6:.99;b.vx*=drag;b.vz*=drag;b.vy=b.vy*drag-.05;
 }
 render(a:number,h:EntityHost):void{const [x,y,z]=this.body.lerp(a);this.obj.position.set(x,y,z);this.obj.rotation.set(0,Math.atan2(this.body.vx,this.body.vz),Math.atan2(this.body.vy,Math.hypot(this.body.vx,this.body.vz))-.8);const [sky,light]=this.lightOf(h);this.mat.uniforms.uLightOv.value.set(sky,light,0);}
}

export type MobKind = 'villager'|'witch'|'pillager'|'vindicator'|'evoker'|'piglin'|'zombified_piglin'|'wither_skeleton'|'enderman'|'blaze'|'silverfish'|'cave_spider'|'magma_cube'|'guardian'|'shulker'|'ender_dragon' | 'skeleton' | 'spider' | 'cod' | 'salmon' | 'pig' | 'cow' | 'sheep' | 'chicken' | 'zombie' | 'creeper';
const STATS: Record<MobKind, { hp: number; speed: number; hostile: boolean; drops: () => Stack[]; tempt: string }> = {
  ender_dragon:{hp:200,speed:.6,hostile:true,tempt:'',drops:()=>[]},
  enderman:{hp:40,speed:.17,hostile:true,tempt:'',drops:()=>[{id:'ender_pearl',n:Math.floor(Math.random()*2)}]},
  blaze:{hp:20,speed:.1,hostile:true,tempt:'',drops:()=>[{id:'blaze_rod',n:Math.floor(Math.random()*2)}]},
  villager:{hp:20,speed:.05,hostile:false,tempt:'emerald',drops:()=>[]},
  witch:{hp:26,speed:.1,hostile:true,tempt:'',drops:()=>[{id:'redstone',n:1},{id:'glass_bottle',n:1}]},
  pillager:{hp:24,speed:.11,hostile:true,tempt:'',drops:()=>[{id:'arrow',n:2}]},
  vindicator:{hp:24,speed:.13,hostile:true,tempt:'',drops:()=>[{id:'emerald',n:1}]},
  evoker:{hp:24,speed:.11,hostile:true,tempt:'',drops:()=>[{id:'emerald',n:2}]},
  piglin:{hp:16,speed:.11,hostile:true,tempt:'',drops:()=>[{id:'gold_nugget',n:1}]},
  zombified_piglin:{hp:20,speed:.11,hostile:true,tempt:'',drops:()=>[{id:'gold_nugget',n:1},{id:'rotten_flesh',n:1}]},
  wither_skeleton:{hp:20,speed:.12,hostile:true,tempt:'',drops:()=>[{id:'coal',n:1},{id:'bone',n:1}]},
  silverfish:{hp:8,speed:.12,hostile:true,tempt:'',drops:()=>[]},
  cave_spider:{hp:12,speed:.14,hostile:true,tempt:'',drops:()=>[{id:'string',n:1},{id:'spider_eye',n:1}]},
  magma_cube:{hp:16,speed:.12,hostile:true,tempt:'',drops:()=>[{id:'magma_cream',n:Math.floor(Math.random()*2)}]},
  guardian:{hp:30,speed:.08,hostile:true,tempt:'',drops:()=>[{id:'prismarine_shard',n:1}]},
  shulker:{hp:30,speed:0,hostile:true,tempt:'',drops:()=>[{id:'shulker_shell',n:Math.floor(Math.random()*2)}]},
  skeleton:{hp:20,speed:.1,hostile:true,tempt:'',drops:()=>[{id:'bone',n:Math.floor(Math.random()*3)},{id:'arrow',n:Math.floor(Math.random()*3)}]},
  spider:{hp:16,speed:.15,hostile:true,tempt:'',drops:()=>[{id:'string',n:Math.floor(Math.random()*3)},...(Math.random()<.33?[{id:'spider_eye',n:1}]:[])]},
  cod:{hp:3,speed:.06,hostile:false,tempt:'',drops:()=>[{id:'cod',n:1}]},
  salmon:{hp:3,speed:.07,hostile:false,tempt:'',drops:()=>[{id:'salmon',n:1}]},
  pig: { hp: 10, speed: 0.055, hostile: false, tempt: 'wheat', drops: () => [{ id: 'porkchop', n: 1 + Math.floor(Math.random() * 3) }] },
  cow: { hp: 10, speed: 0.045, hostile: false, tempt: 'wheat', drops: () => [{ id: 'beef', n: 1 + Math.floor(Math.random() * 3) }, { id: 'leather', n: Math.floor(Math.random() * 3) }] },
  sheep: { hp: 8, speed: 0.05, hostile: false, tempt: 'wheat', drops: () => [{ id: 'wool', n: 1 }, { id: 'mutton', n: 1 + Math.floor(Math.random() * 2) }] },
  chicken: { hp: 4, speed: 0.055, hostile: false, tempt: 'wheat_seeds', drops: () => [{ id: 'chicken', n: 1 }, { id: 'feather', n: Math.floor(Math.random() * 3) }] },
  zombie: { hp: 20, speed: 0.105, hostile: true, tempt: '', drops: () => [{ id: 'rotten_flesh', n: Math.floor(Math.random() * 3) }] },
  creeper: { hp: 20, speed: 0.11, hostile: true, tempt: '', drops: () => [{ id: 'gunpowder', n: Math.floor(Math.random() * 3) }] },
};

export class Mob extends Entity {
  body: Body; obj: T.Group; mat: T.ShaderMaterial; parts: Record<string, T.Mesh>;
  private healingBeam?:T.Line;
  private rangedAim=0;private anger=0;private fishAir=300;private goalY=0;
  hp: number; yaw = Math.random() * 6.28; pYaw = 0; headYaw = 0; headPitch = 0;
  hurtTime = 0; deathTime = 0; fuse = 0; attackCd = 0; fire = 0;
  private swing = 0; private amt = 0; private pAmt = 0; private pSwing = 0;
  private goalX = 0; private goalZ = 0; private walking = false; private aiT = 0; private panic = 0; private idleSound = rnd(100, 400);
  get stats(): (typeof STATS)[MobKind] { return STATS[this.kind]; }
  constructor(h: EntityHost, public kind: MobKind, x: number, y: number, z: number) {
    super();
    const [w, hh] = MOB_SIZE[kind];
    this.body = new Body(w, hh); this.body.step = 0.6; this.body.set(x, y, z);
    this.mat = h.r.makeEntityMaterial(skinTexture);this.mat.uniforms.uEyes.value=kind==='spider'?1:0;
    const m = buildModel(kind, this.mat); this.obj = m.group; this.parts = m.parts;
    if(kind==='ender_dragon'){const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(new Float32Array(6),3));this.healingBeam=new T.Line(geo,new T.LineBasicMaterial({color:0xc68ee6,transparent:true,opacity:.65}));this.healingBeam.frustumCulled=false;h.r.scene.add(this.healingBeam);}
    this.hp = this.stats.hp; this.pYaw = this.yaw;
  }
  override dispose():void{super.dispose();if(this.healingBeam){this.healingBeam.removeFromParent();this.healingBeam.geometry.dispose();(this.healingBeam.material as T.Material).dispose();}}
  hurt(h: EntityHost, dmg: number, fromX: number, fromZ: number, kb = 0.4): boolean {
    if (this.hurtTime > 0 || this.deathTime > 0) return false;
    if(this.kind==='spider'||this.kind==='cave_spider'||this.kind==='enderman')this.anger=600;
    this.hp -= dmg;if(this.kind==='ender_dragon'&&h.dragon)h.dragon.hp=Math.max(0,this.hp); this.hurtTime = 10;
    const b = this.body; let dx = b.x - fromX, dz = b.z - fromZ; const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    b.vx = b.vx / 2 + dx * kb; b.vz = b.vz / 2 + dz * kb; b.vy = Math.min(0.4, b.vy / 2 + 0.36); b.onGround = false;
    const voice = this.kind === 'zombie' ? 'zombie_hurt' : this.kind === 'creeper' ? 'creeper_hurt' : this.kind==='skeleton'?'skeleton_hurt':this.kind==='spider'?'spider_hurt':this.kind==='cod'||this.kind==='salmon'?'splash':this.kind;
    if (this.hp <= 0) { this.deathTime = 1; h.sound.play(this.stats.hostile ? 'death' : voice, b.x, b.y, b.z, 1, this.stats.hostile ? 1 : 0.8); }
    else h.sound.play(voice, b.x, b.y, b.z, 1, 1.25);
    if (!this.stats.hostile) { this.panic = 80 + Math.floor(Math.random() * 40); this.aiT = 0; }
    return true;
  }
  teleport(h:EntityHost):boolean{
    const b=this.body,w=h.world;
    for(let i=0;i<24;i++){const x=Math.floor(b.x+rnd(-24,24)),z=Math.floor(b.z+rnd(-24,24));if(!w.ready(x,z))continue;let y=Math.min(H-4,Math.floor(b.y)+8);for(;y>2;y--)if(defs[w.id(x,y-1,z)].solid&&w.get(x,y,z)===0&&w.get(x,y+1,z)===0&&w.get(x,y+2,z)===0)break;if(y<=2)continue;h.particles.smoke(b.x,b.y+1,b.z,10,.7,.1,.6);b.set(x+.5,y,z+.5);h.particles.smoke(b.x,b.y+1,b.z,10,.7,.1,.6);return true;}return false;
  }
  private pickGoal(range: number): void {
    const a = Math.random() * 6.28, d = rnd(3, range);
    this.goalX = this.body.x + Math.cos(a) * d; this.goalZ = this.body.z + Math.sin(a) * d; this.walking = true;
  }
  tick(h: EntityHost): void {
    const b = this.body, w = h.world, p = h.player, st = this.stats; this.age++;
    if(this.kind==='ender_dragon'){this.tickDragon(h);return;}
    this.pYaw = this.yaw; this.pAmt = this.amt; this.pSwing = this.swing;
    if (this.hurtTime > 0) this.hurtTime--;
    if (this.attackCd > 0) this.attackCd--;
    if (!w.ready(b.x, b.z)) return;
    if (this.deathTime > 0) {
      travel(w, b, 0, 0, 0, 0, false, false);
      if (++this.deathTime > 20) {
        this.dead = true; h.particles.poof(b.x, b.y, b.z, b.w, b.h);
        for (const s of st.drops()) if (s.n > 0) h.sim.hooks.drop(Math.floor(b.x), Math.floor(b.y), Math.floor(b.z), s);
      }
      return;
    }
    if(this.kind==='cod'||this.kind==='salmon'){this.tickFish(h);return;}
    if(this.anger>0)this.anger--;
    if(this.kind==='enderman'){const d=Math.hypot(p.body.x-b.x,p.body.y-b.y,p.body.z-b.z),look=p.look?.();if(look&&d<32&&d>0&&(look[0]*(b.x-p.body.x)+look[1]*(b.y+2-p.body.y-1.6)+look[2]*(b.z-p.body.z))/d>.98)this.anger=600;if(b.inWater&&this.age%20===0){this.hurt(h,1,b.x,b.z,0);this.teleport(h);}}
    const dx = p.body.x - b.x, dz = p.body.z - b.z, dy = p.body.y - b.y, dist = Math.hypot(dx, dz);
    let forward = 0, strafe=0, speed = st.speed, jump = false, target = this.yaw;
    const chase = st.hostile && (this.kind!=='enderman'||this.anger>0) && (this.kind!=='spider'&&this.kind!=='cave_spider'||h.isNight()||this.anger>0||h.sim.light(Math.floor(b.x),Math.floor(b.y),Math.floor(b.z))<12) && p.alive && !p.creative && dist < 24 && Math.abs(dy) < 10;
    if (chase) {
      target = Math.atan2(dx, dz); this.headYaw = 0;
      if (this.kind === 'creeper') {
        if (dist < 3 && Math.abs(dy) < 3) { if (this.fuse === 0) h.sound.play('fuse', b.x, b.y, b.z); this.fuse++; }
        else if (this.fuse > 0 && dist > 6) this.fuse = Math.max(0, this.fuse - 1);
        else if (this.fuse > 0) this.fuse++;
        if (this.fuse === 0) forward = 1;
        if (this.fuse >= 30) { this.dead = true; h.sim.explode(b.x, b.y + 0.8, b.z, 3); return; }
      } else if(['skeleton','blaze','pillager','witch','evoker','guardian','shulker'].includes(this.kind)){
        const eye=b.y+1.7,tdx=p.body.x-b.x,tdy=p.body.y+1-eye,tdz=p.body.z-b.z,len=Math.hypot(tdx,tdy,tdz),wall=w.ray(b.x,eye,b.z,tdx/len,tdy/len,tdz/len,len);
        const visible=!wall||wall.dist>=len;
        forward=!visible||dist>13?1:dist<5?-1:0;
        if(visible&&dist>5&&dist<13)strafe=Math.sin(this.age*.025)>0?.35:-.35;
        if(visible&&dist<17&&this.attackCd===0){this.rangedAim++;if(this.rangedAim>=(this.kind==='blaze'?12:20)){this.rangedAim=0;this.attackCd=20;const lead=dist*.018,ax=tdx+rnd(-.2,.2),ay=tdy+lead,az=tdz+rnd(-.2,.2),norm=Math.hypot(ax,ay,az);h.shoot(b.x,eye,b.z,ax/norm*1.6,ay/norm*1.6,az/norm*1.6,4,false,this.kind==='blaze'?'fire':undefined);h.sound.play('arrow_shoot',b.x,eye,b.z,.6,1.3);}}else if(!visible)this.rangedAim=0;
      } else {
        forward = dist > 0.6 ? 1 : 0;
        if (dist < 1.25 && Math.abs(dy) < 1.6 && this.attackCd === 0) { this.attackCd = 20; p.hurt(this.kind==='spider'?2:3, b.x, b.z, this.kind==='spider'?'spider':'zombie'); }
      }
    } else {
      if (this.fuse > 0) this.fuse--;
      const held = p.heldId();
      if (this.panic > 0) {
        this.panic--; speed = st.speed * 1.9;
        if (--this.aiT <= 0 || b.collidedH) { this.pickGoal(8); this.aiT = 25; }
      } else if (st.tempt && held === st.tempt && dist < 9 && p.alive) {
        this.goalX = p.body.x; this.goalZ = p.body.z; this.walking = dist > 2.2; speed = st.speed * 1.25;
      } else if (--this.aiT <= 0) {
        if (Math.random() < 0.55) { this.pickGoal(9); this.aiT = rnd(60, 160); } else { this.walking = false; this.aiT = rnd(40, 140); this.headYaw = dist < 7 ? wrap(Math.atan2(dx, dz) - this.yaw) : rnd(-0.6, 0.6); this.headYaw = Math.max(-1, Math.min(1, this.headYaw)); }
      }
      if (this.walking) {
        const gx = this.goalX - b.x, gz = this.goalZ - b.z;
        if (Math.hypot(gx, gz) < 0.6) this.walking = false;
        else {
          target = Math.atan2(gx, gz); forward = 1; this.headYaw *= 0.8;
          // Don't stroll off cliffs or into deep water.
          const ax = Math.floor(b.x + Math.sin(target) * 1.1), az = Math.floor(b.z + Math.cos(target) * 1.1), fy = Math.floor(b.y);
          let drop = 0; while (drop < 5 && !defs[w.id(ax, fy - 1 - drop, az)].solid && w.id(ax, fy - 1 - drop, az) !== B.water) drop++;
          if (this.panic === 0 && (drop >= 4 || (w.id(ax, fy - 1, az) === B.water && !b.inWater))) { this.walking = false; this.aiT = 20; forward = 0; }
        }
      }
    }
    this.yaw += Math.max(-0.35, Math.min(0.35, wrap(target - this.yaw)));
    if (forward && b.collidedH && b.onGround) jump = true;
    if (b.inWater) jump = true;
    if((this.kind==='spider'||this.kind==='cave_spider')&&b.collidedH)b.vy=.22;
    if(this.kind==='blaze'){b.vy+=(Math.max(-.08,Math.min(.14,(p.body.y+2-b.y)*.03))-b.vy)*.2;b.vy+=.08;h.particles.flame(b.x,b.y+.8,b.z);}
    travel(w, b, strafe, forward, this.yaw + Math.PI, speed, jump, false);
    if (this.kind === 'chicken' && !b.onGround && b.vy < 0) b.vy *= 0.6;
    if (b.onGround && b.fallDist > 3 && this.kind !== 'chicken') this.hurt(h, Math.ceil(b.fallDist - 3), b.x, b.z, 0);
    if (b.onGround || b.inWater) b.fallDist = 0;
    const moved = Math.hypot(b.x - b.px, b.z - b.pz);
    this.amt += (Math.min(1, moved * 8) - this.amt) * 0.4; this.swing += this.amt;
    if (--this.idleSound <= 0) { this.idleSound = rnd(160, 600); if (this.kind !== 'creeper') h.sound.play(this.kind, b.x, b.y, b.z, 0.7); }
    // Zombies burn under open daylight.
    if ((this.kind === 'zombie'||this.kind==='skeleton') && !h.isNight() && !b.inWater && w.sky(Math.floor(b.x), Math.floor(b.y + 1.8), Math.floor(b.z)) === 15 && h.r.rain < 0.5) this.fire = 20;
    if (this.fire > 0) {
      this.fire--; if (b.inWater) this.fire = 0;
      if (this.age % 2 === 0) h.particles.flame(b.x + rnd(-0.3, 0.3), b.y + rnd(0.2, 1.8), b.z + rnd(-0.3, 0.3));
      if (this.age % 20 === 0) { this.hp -= 1; this.hurtTime = 10; h.sound.play(this.kind==='skeleton'?'skeleton_hurt':'zombie_hurt', b.x, b.y, b.z, 0.8); if (this.hp <= 0) this.deathTime = 1; }
    }
    if (b.inLava && !['blaze','magma_cube','piglin','zombified_piglin','wither_skeleton'].includes(this.kind) && this.age % 10 === 0) this.hurt(h, 4, b.x, b.z, 0);
    if (b.y < -20) this.dead = true;
  }
  private tickDragon(h:EntityHost):void {
    const b=this.body,w=h.world,p=h.player.body;b.px=b.x;b.py=b.y;b.pz=b.z;this.pYaw=this.yaw;if(this.hurtTime>0)this.hurtTime--;if(this.attackCd>0)this.attackCd--;
    if(this.deathTime>0){this.deathTime++;b.y+=.04;if(this.age%5===0)h.particles.explosion(b.x+rnd(-3,3),b.y+rnd(0,3),b.z+rnd(-3,3),2);if(this.deathTime>100){this.dead=true;if(h.dragon){h.dragon.hp=0;h.dragon.defeated=true;}w.ensure(0,0,0);for(let z=-2;z<=2;z++)for(let x=-2;x<=2;x++)if(x*x+z*z<7)w.set(x,61,z,mk(B.end_portal));w.set(0,65,0,mk(B.dragon_egg));w.ensure(6,0,0);for(let y=73;y<=77;y++)for(let z=-1;z<=1;z++)for(let x=95;x<=97;x++)if(y===73||y===77||x===96&&z===0)w.set(x,y,z,mk(y===75?B.end_gateway:B.bedrock));}return;}
    const phase=this.age%1000,perch=phase>650&&phase<850,a=this.age*.012;
    let tx=Math.cos(a)*55,tz=Math.sin(a)*55,ty=86+Math.sin(a*.7)*8;
    if(perch){tx=0;tz=0;ty=62;}else if(phase>450&&phase<600){tx=p.x;tz=p.z;ty=p.y+1;}
    const dx=tx-b.x,dy=ty-b.y,dz=tz-b.z,len=Math.hypot(dx,dy,dz),speed=Math.min(.7,len*.045);
    if(len>.01){b.x+=dx/len*speed;b.y+=dy/len*speed;b.z+=dz/len*speed;this.yaw=Math.atan2(dx,dz);}
    if(this.age%10===0&&this.hp<200&&endSpikes(w.seed).some(s=>w.id(s.x,s.top+1,s.z)===B.end_crystal_block)){this.hp=Math.min(200,this.hp+1);}
    if(h.dragon)h.dragon.hp=this.hp;
    if(!h.player.creative&&h.player.alive&&Math.hypot(p.x-b.x,p.y-b.y,p.z-b.z)<7&&this.attackCd===0){h.player.hurt(8,b.x,b.z,'dragon');this.attackCd=20;}
    if(!h.player.creative&&this.age%90===0&&Math.hypot(p.x-b.x,p.z-b.z)<70){const dx=p.x-b.x,dy=p.y+1-b.y,dz=p.z-b.z,d=Math.hypot(dx,dy,dz)||1;h.shoot(b.x,b.y+1,b.z,dx/d*.7,dy/d*.7,dz/d*.7,6,false,'breath');}
  }
  private tickFish(h:EntityHost):void{
    const b=this.body,w=h.world;b.px=b.x;b.py=b.y;b.pz=b.z;const water=w.at(b.x,b.y+b.h*.5,b.z)>>4===B.water;
    if(water){this.fishAir=300;b.inWater=true;
      if(--this.aiT<=0||b.collidedH){this.pickGoal(5);this.goalY=b.y+rnd(-1,1);this.aiT=rnd(30,90);}
      const gx=this.goalX-b.x,gz=this.goalZ-b.z;this.yaw+=Math.max(-.15,Math.min(.15,wrap(Math.atan2(gx,gz)-this.yaw)));
      const nx=b.x+Math.sin(this.yaw)*.65,nz=b.z+Math.cos(this.yaw)*.65;
      if(w.at(nx,b.y+b.h*.5,nz)>>4!==B.water){this.yaw+=.5;this.aiT=0;}
      b.vx+=(Math.sin(this.yaw)*this.stats.speed-b.vx)*.16;b.vz+=(Math.cos(this.yaw)*this.stats.speed-b.vz)*.16;
      b.vy+=(Math.max(-.035,Math.min(.035,(this.goalY-b.y)*.04))-b.vy)*.15;
      if(w.at(b.x,b.y+b.h+.25,b.z)>>4!==B.water)b.vy=Math.min(b.vy,-.025);
      if(w.at(b.x,b.y-.3,b.z)>>4!==B.water)b.vy=Math.max(b.vy,.025);
      move(w,b,b.vx,b.vy,b.vz);b.fallDist=0;
    }else{if(b.onGround){b.vy=.28;b.vx=rnd(-.15,.15);b.vz=rnd(-.15,.15);this.yaw=rnd(0,6.28);h.sound.play('splash',b.x,b.y,b.z,.3);}
      travel(w,b,0,0,0,0,false,false);if(--this.fishAir<=-20){this.fishAir=0;this.hp--;this.hurtTime=8;if(this.hp<=0)this.deathTime=1;}
    }
    this.amt=.5;this.swing+=.8;
  }
  render(a: number, h: EntityHost): void {
    const [x, y, z] = this.body.lerp(a), P = this.parts;
    this.obj.position.set(x, y, z);
    this.obj.rotation.set(0, this.pYaw + wrap(this.yaw - this.pYaw) * a, this.deathTime > 0 ? Math.min(1, (this.deathTime + a) / 14) * Math.PI / 2 : 0);
    const amt = this.pAmt + (this.amt - this.pAmt) * a, sw = (this.pSwing + (this.swing - this.pSwing) * a) * 0.6662, c = Math.cos(sw) * 1.2 * amt;
    if (P.head) { P.head.rotation.y += (this.headYaw - P.head.rotation.y) * 0.2; }
    if (P.leg0) P.leg0.rotation.x = c; if (P.leg1) P.leg1.rotation.x = -c; if (P.leg2) P.leg2.rotation.x = -c; if (P.leg3) P.leg3.rotation.x = c;
    if(this.healingBeam){const spike=endSpikes(h.world.seed).filter(s=>h.world.id(s.x,s.top+1,s.z)===B.end_crystal_block).sort((s,t)=>Math.hypot(s.x-x,s.z-z)-Math.hypot(t.x-x,t.z-z))[0];this.healingBeam.visible=!!spike&&this.deathTime===0;if(spike){const pos=this.healingBeam.geometry.getAttribute('position') as T.BufferAttribute;pos.setXYZ(0,x,y+2,z);pos.setXYZ(1,spike.x+.5,spike.top+1.5,spike.z+.5);pos.needsUpdate=true;}}
    if(this.kind==='ender_dragon'){const f=Math.sin((this.age+a)*.25)*.45;P.wingL.rotation.z=-f;P.wingR.rotation.z=f;for(let i=0;i<4;i++)P[`tail${i}`].rotation.y=Math.sin((this.age+a)*.07-i*.5)*.2;}
    if(this.kind==='blaze')for(let i=0;i<12;i++){const rod=P[`rod${i}`],angle=(this.age+a)*.06+i*Math.PI/2;rod.position.x=Math.sin(angle)*(5+i%3)/16;rod.position.z=Math.cos(angle)*(5+i%3)/16;}
    if(this.kind==='spider'||this.kind==='cave_spider')for(let i=0;i<8;i++){const leg=P[`leg${i}`],sign=i%2===0?-1:1;leg.rotation.z=sign*.3+Math.sin(sw+i)*amt*.15;leg.rotation.y=(Math.floor(i/2)-1.5)*.35+Math.cos(sw+(i%4)*Math.PI/2)*amt*.25;}
    if(this.kind==='cod'||this.kind==='salmon'){if(P.tail)P.tail.rotation.y=Math.sin((this.age+a)*.55)*.5;this.obj.rotation.z=this.body.inWater?0:Math.PI/2;}
    if(this.kind==='skeleton'){P.armR.rotation.x=-Math.PI/2;P.armL.rotation.x=-Math.PI/2;P.armL.rotation.y=.4;for(const [name,part]of Object.entries(P))if(name.startsWith('armR/'))part.rotation.x=Math.PI/2;}
    if (this.kind === 'zombie') { const s = Math.sin((this.age + a) * 0.07) * 0.06; P.armL.rotation.x = -Math.PI / 2 + s + c * 0.15; P.armR.rotation.x = -Math.PI / 2 - s - c * 0.15; }
    if (this.kind === 'chicken') { const flap = this.body.onGround ? 0 : Math.abs(Math.sin((this.age + a) * 1.4)) * 1.2; P.wingL.rotation.z = flap; P.wingR.rotation.z = -flap; }
    let flash = 0, fr = 1, fg = 0.1, fb = 0.1;
    if (this.hurtTime > 0 || this.deathTime > 0) flash = 0.5;
    if (this.fuse > 0) {
      const f = (this.fuse + a) / 30, s = 1 + f * 0.25 + Math.sin(f * 40) * 0.02 * f;
      this.obj.scale.set(s, 1 + f * 0.12, s);
      if (Math.floor(this.fuse / 3) % 2 === 0) { flash = 0.55; fr = fg = fb = 1; }
    } else this.obj.scale.setScalar(1);
    const [s, bl] = this.lightOf(h, this.body.h * 0.6);
    this.mat.uniforms.uLightOv.value.set(s, Math.max(bl, this.fire > 0 ? 0.8 : 0));
    this.mat.uniforms.uFlash.value.set(fr, fg, fb, flash);
  }
}

export class Entities {
  list: Entity[] = [];
  private spawnT = 0;
  constructor(public h: EntityHost) {}
  add<E extends Entity>(e: E): E { this.list.push(e); this.h.r.scene.add(e.obj); return e; }
  drop(stack: Stack, x: number, y: number, z: number, vx = 0, vy = 0.2, vz = 0, delay = 10): ItemEntity {
    const e = this.add(new ItemEntity(this.h, { ...stack }, x, y, z));
    e.body.vx = vx; e.body.vy = vy; e.body.vz = vz; e.pickupDelay = delay;
    return e;
  }
  shoot(x:number,y:number,z:number,vx:number,vy:number,vz:number,damage:number,fromPlayer:boolean,element?:'fire'|'breath'):void{if(this.list.filter(e=>e instanceof Arrow).length>=64)return;if(element)this.add(new Orb(this.h,element,x,y,z,vx,vy,vz));else this.add(new Arrow(this,x,y,z,vx,vy,vz,damage,fromPlayer));}
  /** Drop from a broken block: centre of the cell with a little random pop. */
  dropAt(x: number, y: number, z: number, stack: Stack): void { this.drop(stack, x + 0.5 + rnd(-0.2, 0.2), y + 0.4, z + 0.5 + rnd(-0.2, 0.2), rnd(-0.05, 0.05), 0.2, rnd(-0.05, 0.05)); }
  clear(): void { for (const e of this.list){this.h.r.scene.remove(e.obj);e.dispose();} this.list = []; }
  get mobs(): Mob[] { return this.list.filter((e): e is Mob => e instanceof Mob); }

  tick(): void {
    const h = this.h, list = this.list;
    for (const e of list) if (!e.dead) e.tick(h);
    if (h.sim.ticks % 20 === 0) { const its = list.filter((e): e is ItemEntity => e instanceof ItemEntity); for (const a of its) for (const b of its) a.merge(b); }
    for (let i = list.length - 1; i >= 0; i--) if (list[i].dead) { h.r.scene.remove(list[i].obj);list[i].dispose(); list.splice(i, 1); }
    if (++this.spawnT % 10 === 0) this.spawn();
  }
  render(a: number): void { for (const e of this.list) e.render(a, this.h); }

  private spawn(): void {
    const h = this.h, w = h.world, p = h.player.body, mobs = this.mobs;
    let hostile = 0, passive = 0, fish=0;
    for (const m of mobs) {
      if(m.kind==='ender_dragon')continue;
      const d = Math.hypot(m.body.x - p.x, m.body.z - p.z);
      if (d > 96 || (m.stats.hostile && d > 54 && Math.random() < 0.05)) { m.dead = true; continue; }
      if(m.kind==='cod'||m.kind==='salmon')fish++;else if (m.stats.hostile) hostile++; else passive++;
    }
    const at = (min: number, max: number): [number, number] => { const a = Math.random() * 6.28, d = rnd(min, max); return [Math.floor(p.x + Math.cos(a) * d), Math.floor(p.z + Math.sin(a) * d)]; };
    const roomy = (x: number, y: number, z: number): boolean => !!OPAQUE[w.id(x, y - 1, z)] && w.get(x, y, z) === 0 && w.get(x, y + 1, z) === 0;
    if(w.dim!=='overworld'){if(hostile<12){const [x,z]=at(24,44);if(w.ready(x,z)){let y=w.gen.column(x,z).h+1;if(roomy(x,y,z))this.add(new Mob(h,w.dim==='end'?'enderman':w.gen.biomeName(x,z)==='Warped Forest'?'enderman':Math.random()<.6?'zombified_piglin':'magma_cube',x+.5,y,z+.5));}}return;}
    if(fish<12&&Math.random()<.45){const [x,z]=at(8,36);if(w.ready(x,z)){const biome=w.gen.biomeName(x,z);if(biome==='River'||biome==='Frozen River'||OCEANS.has(w.gen.column(x,z).biome))for(let y=SEA-1;y>SEA-12;y--)if(w.id(x,y,z)===B.water&&w.id(x,y-1,z)===B.water){for(let i=0;i<Math.min(3,12-fish);i++)if(w.id(x+i,y,z)===B.water)this.add(new Mob(h,w.gen.column(x,z).biome===BI.RIVER||biome==='Frozen River'?'salmon':'cod',x+i+.5,y+.2,z+.5));break;}}}
    if (passive < 10 && Math.random() < 0.35) {
      const [x, z] = at(16, 56);
      if (!w.ready(x, z)) return;
      let y = H - 2; while (y > SEA && w.id(x, y - 1, z) !== B.grass) y--;
      if (y > SEA && roomy(x, y, z) && w.sky(x, y, z) >= 13) {
        const biome = w.gen.biomeName(x, z), pool: MobKind[] = biome === 'Desert' || biome === 'Badlands' ? [] : ['pig', 'cow', 'sheep', 'chicken'];
        if (!pool.length) return;
        const kind = pool[Math.floor(Math.random() * pool.length)], n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) { const ox = x + Math.floor(rnd(-3, 4)), oz = z + Math.floor(rnd(-3, 4)); let oy = y + 3; while (oy > y - 4 && !roomy(ox, oy, oz)) oy--; if (roomy(ox, oy, oz)) this.add(new Mob(h, kind, ox + 0.5, oy, oz + 0.5)); }
      }
    }
    if (hostile < 12 && !h.player.creative) {
      for (let tries = 0; tries < 6; tries++) {
        const [x, z] = at(24, 44);
        if (!w.ready(x, z)) continue;
        const y = 6 + Math.floor(Math.random() * 80);
        if (!roomy(x, y, z) || w.blockLight(x, y, z) > 0) continue;
        if (!h.isNight() && w.sky(x, y, z) > 7) continue;
        if (h.isNight() && w.sky(x, y, z) < 4 && Math.random() < 0.5) continue;
        this.add(new Mob(h, (['zombie','skeleton','spider','creeper','enderman'] as MobKind[])[Math.floor(Math.random()*5)], x + 0.5, y, z + 0.5));
        break;
      }
    }
  }

  /** Nearest mob hit by a ray, within reach. */
  rayMob(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number): { mob: Mob; dist: number } | null {
    let best: { mob: Mob; dist: number } | null = null;
    for (const e of this.list) {
      if (!(e instanceof Mob) || e.deathTime > 0) continue;
      const b = e.body, hw = b.w / 2 + 0.1, lo = [b.x - hw, b.y, b.z - hw], hi = [b.x + hw, b.y + b.h, b.z + hw], o = [ox, oy, oz], d = [dx, dy, dz];
      let t0 = 0, t1 = reach, ok = true;
      for (let a = 0; a < 3 && ok; a++) {
        if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo[a] || o[a] > hi[a]) ok = false; continue; }
        let ta = (lo[a] - o[a]) / d[a], tb = (hi[a] - o[a]) / d[a]; if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) ok = false;
      }
      if (ok && (!best || t0 < best.dist)) best = { mob: e, dist: t0 };
    }
    return best;
  }
  /** Explosion damage + knockback for everything nearby (the player is handled by the caller). */
  blast(x: number, y: number, z: number, power: number): void {
    for (const e of this.list) {
      const b = e.body, d = Math.hypot(b.x - x, b.y + b.h / 2 - y, b.z - z), R = power * 2;
      if (d > R) continue;
      const f = 1 - d / R, nx = (b.x - x) / (d || 1), ny = (b.y + b.h / 2 - y) / (d || 1), nz = (b.z - z) / (d || 1);
      b.vx += nx * f * 0.9; b.vy += ny * f * 0.9 + 0.1; b.vz += nz * f * 0.9;
      if (e instanceof Mob) e.hurt(this.h, Math.floor((f * f + f) * 3.5 * power + 1), x, z, f);
    }
  }
}
