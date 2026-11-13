/** Blockhollow: game loop, world lifecycle, input, saving and the glue between every system. */
import * as T from 'three';
import './styles.css';
import { Renderer, DEFAULTS, type Settings } from './render/renderer';
import { U } from './render/shaders';
import { Particles } from './render/particles';
import { Hand } from './render/hand';
import { tileCanvas, iconUrl } from './render/atlas';
import { renderTiles, tileNames, L } from './textures';
import { free } from './physics';
import { World, SEA, H } from './world';
import { ChunkLoader } from './loader';
import { Sim, FDX, FDZ } from './sim';
import { Entities, ItemEntity, FallingBlock, Tnt, Mob, type MobKind, type EntityHost } from './entities';
import { Player, type Ctx, type Input } from './player';
import { Sound } from './audio';
import { Hud } from './ui/hud';
import { Screens } from './ui/screens';
import { Menus } from './ui/menus';
import { B, defs, mk } from './blocks';
import { normalizeInventory } from './equipment';
import { items, itemName } from './items';
import { tickFurnace, type BlockEntity } from './inventory';
import { listWorlds, loadWorld, saveWorld, deleteWorld, type DimensionSave, type WorldMeta, type SaveData } from './storage';
import { fillLoot, LOOT_TABLES } from './loot';
import { hashI, rng } from './noise';
import { islandLanding } from './structures-dimensions';
import { buildPortal } from './portals';
import { SPAWNER_MOBS, STRUCTURE_MOBS, type Dim, COLD, DRY, BIOMES } from './gen';

const q = new URLSearchParams(location.search);
const root = document.querySelector<HTMLDivElement>('#game')!;

if (q.has('atlas')) {
  // Texture sheet for eyeballing every tile and icon.
  document.documentElement.style.overflow = document.body.style.overflow = 'auto'; document.body.style.background = '#3a5a7a'; root.style.cssText = 'position:static;font:10px monospace;color:#fff;padding:8px';
  renderTiles();
  const cell = (el: HTMLElement, n: string): void => { const d = document.createElement('div'); d.style.cssText = 'display:inline-block;margin:3px;text-align:center;width:70px;overflow:hidden;white-space:nowrap'; el.style.cssText = 'width:64px;height:64px;image-rendering:pixelated;display:block'; d.append(el, n); root.append(d); };
  if (q.get('atlas') === 'icons') for (const id of Object.keys(items)) { const i = new Image(); i.src = iconUrl(id); cell(i, id); }
  else tileNames().forEach((n, i) => cell(tileCanvas(i), n));
} else boot();

function boot(): void {
  const view = document.createElement('div'); root.append(view);
  const r = new Renderer(view), particles = new Particles(r.scene), sound = new Sound(), loader = new ChunkLoader();
  const sleepEl = document.createElement('div'); sleepEl.className = 'sleep'; root.append(sleepEl);
  const hud = new Hud(root);
  const css = document.documentElement.style;
  css.setProperty('--dirt', `url(${tileCanvas(L('dirt')).toDataURL()})`); css.setProperty('--btn', `url(${tileCanvas(L('andesite')).toDataURL()})`);
  const scale = (): void => css.setProperty('--u', `${Math.max(1, Math.min(4, Math.floor(Math.min(innerWidth / 400, innerHeight / 230))))}px`);
  scale();
  /** ?auto=1 lets scripted checks play without pointer lock. */
  const auto = q.has('auto');

  // ── Settings ─────────────────────────────────────────────────────────────────────────────────
  const settings: Settings = { ...DEFAULTS };
  try { Object.assign(settings, JSON.parse(localStorage.getItem('blockhollow-settings') ?? '{}')); } catch { /* defaults */ }
  if (q.has('r')) settings.radius = Number(q.get('r'));
  if (q.has('shaders')) settings.shaders = q.get('shaders') !== '0';
  const applySettings = (): void => { r.apply(settings); sound.setVolumes(settings.volume, settings.music); if (!auto) try { localStorage.setItem('blockhollow-settings', JSON.stringify(settings)); } catch { /* optional */ } };

  // ── World state ──────────────────────────────────────────────────────────────────────────────
  let world = new World('title-screen'), sim: Sim, ents: Entities, player: Player, hand: Hand | null = null;
  let meta: WorldMeta | null = null, state: 'title' | 'loading' | 'playing' = 'title';
  let ticks = 0, raining = false, rain = 0, weatherTimer = 12000, lightning = 0;
  let pendingSave: SaveData | undefined, paused = false, hudHidden = false, debug = false, sleeping = 0, deathMsg = '';
  let dimensions: Partial<Record<Dim,DimensionSave>> = {}, initialized = new Set<string>();
  let portalLinks: NonNullable<SaveData['portalLinks']> = {}, portalTicks=0, portalCooldown=0, traveling=false;
  let generation=2,dragon={hp:200,defeated:false};
  let announcedVictory=false;
  const spawnerTimers=new Map<string,number>();
  const blockEntities = new Map<string, BlockEntity>();
  const input: Input = { keys: new Set(), left: false, right: false, leftHit: false, rightHit: false };
  const dayTime = (): number => ((ticks % 24000) + 24000) % 24000;
  const isNight = (): boolean => { if(world.dim!=='overworld')return true; const t = dayTime(); return t > 12540 && t < 23460; };

  const screens = new Screens(root, {
    get inv() { return player.inv; }, get creative() { return player.creative; },
    drop: (s) => { const [x, y, z] = player.eyePos(), [dx, dy, dz] = player.look(); ents.drop(s, x, y - 0.3, z, dx * 0.3, dy * 0.3 + 0.1, dz * 0.3, 40); },
    sound: (n) => sound.play(n), onOpen: () => releaseMouse(),
    onClose: () => { if (state === 'playing' && !paused && player.alive) lock(); }, changed: () => hud.hotbar(player.inv, player.selected),
  });
  const menus = new Menus(root, {
    settings, applySettings, worlds: listWorlds, click: () => { sound.unlock(); sound.play('click'); },
    play: (m) => void loadWorld(m.id).then((d) => start(m, d)),
    create: (name, seed, mode) => start({ id: `w${Date.now().toString(36)}`, name, seed, mode, created: Date.now(), played: Date.now() }, undefined),
    remove: deleteWorld, resume: () => lock(),
    quit: () => { void save(); state = 'title'; paused = false; hud.el.hidden = true; ents?.clear(); particles.clear(); r.setTarget(0, 0, 0, null, -1); r.fx.set(0, 0.5, 0, 0); setWorld(new World('title-screen')); menus.title(); },
    respawn: () => { const [x, y, z] = respawnPoint(); player.respawn(x, y, z); lock(); },
  });

  function setWorld(w: World): void { r.clearChunks(); world = w; loader.attach(w); w.onUnload = (c) => r.dropChunk(c); }
  setWorld(world);

  const ctx: Ctx = {
    get world() { return world; }, get sim() { return sim; }, get ents() { return ents; }, particles, sound, hud, screens, blockEntities, isNight,
    sleep: () => { sleeping = 1; sleepEl.style.opacity = '1'; },
    died: (cause) => {
      deathMsg = ({ fall: 'You fell from a high place', drown: 'You drowned', lava: 'You tried to swim in lava', zombie: 'You were slain by Zombie', explosion: 'You blew up', cactus: 'You were pricked to death', skeleton:'You were shot by a Skeleton',spider:'You were slain by Spider', starve: 'You starved to death', suffocate: 'You suffocated in a wall', void: 'You fell out of the world' } as Record<string, string>)[cause] ?? 'You died';
      paused = true; screens.close(); if (document.pointerLockElement) document.exitPointerLock(); menus.death(deathMsg);
    },
  };

  function topSolid(x: number, z: number): number { for (let y = H - 1; y > 0; y--) if (defs[world.id(x, y, z)].solid) return y + 1; return SEA + 1; }
  function respawnPoint(): [number, number, number] {
    if(world.dim!=='overworld')switchDimension('overworld');
    const s = player.spawn;
    if(s)world.ensure(Math.floor(s[0])>>4,Math.floor(s[2])>>4,0);
    if (s && world.id(Math.floor(s[0]), Math.floor(s[1]), Math.floor(s[2])) === B.bed){
      for(const dy of [1,0])for(const [dx,dz]of [[0,0],[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]){const x=s[0]+dx,y=Math.floor(s[1])+dy,z=s[2]+dz,b=player.body;if(defs[world.id(Math.floor(x),y-1,Math.floor(z))].solid&&free(world,b,x-b.x,y-b.y,z-b.z))return [x,y,z];}
    }
    if (s) { player.spawn = null; hud.actionbar('Your home bed was missing or obstructed', 5); }
    const [sx, sz] = world.gen.findSpawn();
    world.ensure(sx >> 4, sz >> 4, 0);
    return [sx + 0.5, topSolid(sx, sz), sz + 0.5];
  }

  function snapshotDimension(): void {
    dimensions[world.dim]={edits:world.exportEdits(),blockEntities:[...blockEntities],initialized:[...initialized],drops:ents.list.filter((e):e is ItemEntity=>e instanceof ItemEntity&&!e.dead).map(e=>({stack:{...e.stack},pos:[e.body.x,e.body.y,e.body.z],velocity:[e.body.vx,e.body.vy,e.body.vz],age:e.age,delay:e.pickupDelay})),mobs:ents.mobs.filter(m=>!m.dead&&m.hp>0&&m.kind!=='ender_dragon').map(m=>({kind:m.kind,pos:[m.body.x,m.body.y,m.body.z],hp:m.hp}))};
  }
  function installRuntime(): void {
    const host: EntityHost = { get world() { return world; }, get sim() { return sim; }, r, particles, sound, get player() { return player; }, get dragon(){return dragon;}, gateway:useGateway, isNight,shoot:(...args)=>ents.shoot(...args) };
    sim = new Sim(world, {
      drop: (x, y, z, s) => ents.dropAt(x, y, z, s),
      falling: (x, y, z, v) => { ents.add(new FallingBlock(host, v, x, y, z)); },
      sound: (n, x, y, z, vol, pitch) => sound.play(n, x, y, z, vol, pitch),
      particles: (kind, x, y, z, v) => { if (kind === 'explosion') particles.explosion(x, y, z, v ?? 3); else particles.smoke(x, y, z, 6, 0.8, 0.6); },
      primeTnt: (x, y, z, fuse) => { ents.add(new Tnt(host, x, y, z, fuse)); },
      blast: (x, y, z, power) => {
        ents.blast(x, y, z, power);
        const b = player.body, d = Math.hypot(b.x - x, b.y + 0.9 - y, b.z - z), R = power * 2;
        if (d < R) { const f = 1 - d / R; player.hurt(Math.floor((f * f + f) * 3.5 * power + 1), x, z, 'explosion'); b.vx += ((b.x - x) / (d || 1)) * f; b.vy += f * 0.6; b.vz += ((b.z - z) / (d || 1)) * f; r.fx.z = Math.max(r.fx.z, f); }
      },
      removed: (x, y, z, old) => {
        if(old>>4===B.end_crystal_block){sim.explode(x+.5,y+.5,z+.5,6);}
        const key = `${x},${y},${z}`, be = blockEntities.get(key);
        if (be && old >> 4 !== world.id(x, y, z)) { for (const s of be.slots) if (s) ents.dropAt(x, y, z, s); blockEntities.delete(key); }
      },
    });
    ents = new Entities(host);
    spawnerTimers.clear();
    for(const m of dimensions[world.dim]?.mobs??[]){const mob=new Mob(host,m.kind as MobKind,m.pos[0],m.pos[1],m.pos[2]);mob.hp=m.hp;ents.add(mob);}
    for(const e of dimensions[world.dim]?.drops??[]){const drop=ents.drop(e.stack,e.pos[0],e.pos[1],e.pos[2],e.velocity[0],e.velocity[1],e.velocity[2],e.delay);drop.age=e.age;}
    world.onProvide=(chunk)=>{
      for(let j=0;j<chunk.loot.length;j+=2){const i=chunk.loot[j],x=chunk.cx*16+(i&15),y=i>>8,z=chunk.cz*16+((i>>4)&15),key=`${x},${y},${z}`;
        if(initialized.has(key))continue;initialized.add(key);
        if(chunk.blocks[i]>>4===B.chest&&!blockEntities.has(key))blockEntities.set(key,{type:'chest',slots:fillLoot(LOOT_TABLES[chunk.loot[j+1]],rng(hashI(x,y,z,world.seed)),id=>!!items[id])});
      }
      for(let j=0;j<chunk.marks.length;j+=2){const i=chunk.marks[j],x=chunk.cx*16+(i&15),y=i>>8,z=chunk.cz*16+((i>>4)&15),key=`mob:${x},${y},${z}`;if(initialized.has(key))continue;initialized.add(key);ents.add(new Mob(host,STRUCTURE_MOBS[chunk.marks[j+1]],x+.5,y,z+.5));}
    };
  }
  function tickProgression():void{
    const p=player.body;
    if(world.dim==='end'&&!dragon.defeated&&Math.hypot(p.x,p.z)<220&&!ents.mobs.some(m=>m.kind==='ender_dragon')){const boss=new Mob(ents.h,'ender_dragon',0,86,0);boss.hp=dragon.hp;if(boss.hp<=0)boss.deathTime=1;ents.add(boss);}
    if(dragon.defeated&&!announcedVictory){announcedVictory=true;hud.actionbar('The dragon has fallen! The return portal and outer-island gateway are open.',12);void save();}
    hud.boss(world.dim==='end'&&!dragon.defeated?'Ender Dragon':null,dragon.hp/200);
    const x=Math.floor(p.x),y=Math.floor(p.y),z=Math.floor(p.z);
    if(world.id(x,y,z)===B.stone_pressure_plate){for(let dx=-3;dx<=3;dx++)for(let dz=-3;dz<=3;dz++)for(let dy=-3;dy<=0;dy++)if(world.id(x+dx,y+dy,z+dz)===B.tnt){world.set(x+dx,y+dy,z+dz,0);sim.hooks.primeTnt(x+dx,y+dy,z+dz,10);}}
    if(ticks%20!==0)return;
    for(const c of world.chunks.values()){
      if(!c.lit||Math.abs(c.cx*16+8-p.x)>32||Math.abs(c.cz*16+8-p.z)>32)continue;
      for(let j=0;j<c.spawners.length;j+=2){const i=c.spawners[j],x=c.cx*16+(i&15),y=i>>8,z=c.cz*16+((i>>4)&15);if(world.id(x,y,z)!==B.spawner||Math.hypot(x-p.x,y-p.y,z-p.z)>16)continue;
        const kind=SPAWNER_MOBS[c.spawners[j+1]],key=`${x},${y},${z}`;
        if(sim.light(x,y,z)>(kind==='blaze'?11:7))continue;
        const timer=(spawnerTimers.get(key)??200)-20;spawnerTimers.set(key,timer);if(timer>0)continue;spawnerTimers.set(key,200+Math.floor(Math.random()*600));
        if(ents.mobs.filter(m=>m.kind===kind&&Math.hypot(m.body.x-x,m.body.y-y,m.body.z-z)<12).length>=6)continue;
        for(let n=0;n<4;n++)for(let tries=0;tries<8;tries++){const sx=x+Math.floor(Math.random()*9)-4,sz=z+Math.floor(Math.random()*9)-4,sy=y+Math.floor(Math.random()*3)-1;if(!world.ready(sx,sz)||world.get(sx,sy,sz)!==0||world.get(sx,sy+1,sz)!==0||kind!=='blaze'&&!defs[world.id(sx,sy-1,sz)].solid)continue;ents.add(new Mob(ents.h,kind,sx+.5,sy,sz+.5));particles.smoke(sx+.5,sy+.5,sz+.5,5,.7,.05);break;}
      }
    }

  }
  function switchDimension(dim:Dim): void {
    snapshotDimension();ents.clear();particles.clear();screens.close();
    const w=new World(meta!.seed,dim,generation),saved=dimensions[dim];
    blockEntities.clear();initialized=new Set(saved?.initialized??[]);
    if(saved){w.importEdits(saved.edits);for(const [k,be]of saved.blockEntities)blockEntities.set(k,be);}
    setWorld(w);installRuntime();portalTicks=0;portalCooldown=100;player.resetMining();player.blocking=false;player.bowCharge=0;
  }
  function useGateway():void{
    if(world.dim!=='end'||!dragon.defeated)return;
    const b=player.body,outer=Math.hypot(b.x,b.z)>500;
    const [tx,ty,tz]=outer?[96.5,75,2.5]:islandLanding(world.gen,1200,0),x=Math.floor(tx),y=Math.floor(ty),z=Math.floor(tz);
    world.ensure(x>>4,z>>4,0);
    for(let dz=-2;dz<=2;dz++)for(let dx=-2;dx<=2;dx++)for(let dy=-1;dy<=3;dy++)world.set(x+dx,y+dy,z+dz,dy===-1?mk(B.end_stone):0);
    if(!outer){world.set(x+2,y+1,z,mk(B.end_gateway));world.set(x+2,y,z,mk(B.bedrock));world.set(x+2,y+2,z,mk(B.bedrock));}
    b.set(tx,y,tz);b.vx=b.vy=b.vz=b.fallDist=0;hud.actionbar(outer?'Back to the central island':'The outer End islands',4);
  }
  function travel(dim:Dim):void {
    if(traveling||dim===world.dim)return;traveling=true;
    const b=player.body,from=world.dim,source:[number,number,number]=[b.x,b.y,b.z],linkKey=`${from}:${Math.floor(b.x)},${Math.floor(b.y)},${Math.floor(b.z)}`;
    const linked=Object.entries(portalLinks).find(([k])=>{const [d,xyz]=k.split(':');const p=xyz.split(',').map(Number);return d===from&&Math.hypot(p[0]-b.x,p[1]-b.y,p[2]-b.z)<4;})?.[1];
    switchDimension(dim);
    let x=linked?.pos[0]??Math.floor(b.x*(dim==='nether'?1/8:from==='nether'?8:1)),z=linked?.pos[2]??Math.floor(b.z*(dim==='nether'?1/8:from==='nether'?8:1)),y=linked?.pos[1]??Math.max(34,Math.min(110,world.gen.column(x,z).h+1));
    if(dim==='end'){x=100;z=0;y=49;}
    if(from==='end'&&dim==='overworld'){const p=respawnPoint();[x,y,z]=p;}
    world.ensure(Math.floor(x)>>4,Math.floor(z)>>4,0);
    if(dim==='end'){
      for(let dz=-2;dz<=2;dz++)for(let dx=-2;dx<=2;dx++)for(let dy=-1;dy<=3;dy++)world.set(x+dx,y+dy,z+dz,dy===-1?mk(B.obsidian):0);
      player.yaw=Math.PI/2;
    }else if(from!=='end'){
      let found:[number,number,number]|null=null,best=Infinity;
      for(const c of world.chunks.values())for(let i=0;i<c.blocks.length;i++)if(c.blocks[i]>>4===B.nether_portal){const px=c.cx*16+(i&15),py=i>>8,pz=c.cz*16+((i>>4)&15),dist=Math.hypot(px-x,py-y,pz-z);if(dist<best&&dist<32){best=dist;found=[px,py,pz];}}
      if(found)[x,y,z]=found;else{
        x=Math.floor(x);z=Math.floor(z);y=Math.floor(y);
        for(let dx=-2;dx<=3;dx++)for(let dz=-2;dz<=2;dz++)for(let dy=-2;dy<=4;dy++)world.set(x+dx,y+dy,z+dz,dy<0?mk(B.obsidian):0);
        buildPortal(world,x,y,z);
      }
      portalLinks[linkKey]={dim,pos:[x+.5,y,z+.5]};portalLinks[`${dim}:${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`]={dim:from,pos:source};
    }
    b.set(x+.5,y,z+.5);b.vx=b.vy=b.vz=b.fallDist=0;portalCooldown=100;traveling=false;hud.actionbar(dim==='nether'?'Entering the Nether':dim==='end'?'Entering the End':'Returning to the Overworld',5);void save();
  }

  function start(m: WorldMeta, data: SaveData | undefined): void {
    sound.unlock();
    meta = { ...m, played: Date.now() }; pendingSave = data; state = 'loading'; paused = false;
    ents?.clear(); particles.clear(); blockEntities.clear();
    dragon=data?.dragon??{hp:200,defeated:false};announcedVictory=dragon.defeated;
    generation=data?.generation??(data?1:2);dimensions=data?.dimensions??{};portalLinks=data?.portalLinks??{};portalTicks=portalCooldown=0;
    const dim=data?.dimension??'overworld',saved=dimensions[dim]??(data?{edits:data.edits,blockEntities:data.blockEntities,initialized:[]}:undefined);
    initialized=new Set(saved?.initialized??[]);
    const w = new World(m.seed,dim,generation);
    if (saved) { w.importEdits(saved.edits); for (const [k, be] of saved.blockEntities) blockEntities.set(k, be); }
    setWorld(w);
    installRuntime();
    player = new Player(ctx);
    player.creative = m.mode === 'creative';
    ticks = data?.ticks ?? 0; raining = data?.raining ?? false; rain = data?.rain ?? 0; weatherTimer = data?.weatherTimer ?? 12000 + Math.random() * 24000;
    if (data) {
      const p = data.player;
      player.body.set(p.pos[0], p.pos[1], p.pos[2]); player.yaw = p.yaw; player.pitch = p.pitch; player.health = p.health; player.hunger = p.hunger; player.saturation = p.saturation; player.air = p.air;
      player.inv = normalizeInventory(p.inv); player.selected = p.selected; player.spawn = p.spawn as [number, number, number] | null; player.flying = p.flying;
    } else { const [sx, sz] = w.gen.findSpawn(); player.body.set(sx + 0.5, 200, sz + 0.5); }
    if (!hand) hand = new Hand(r);
    menus.loading('Building terrain', 0);
  }
  function captureSave(): SaveData {
    const b = player.body;
    snapshotDimension();
    const data: SaveData = {
      generation,dimension:world.dim,dimensions,portalLinks,dragon,
      ticks, rain, raining, weatherTimer, edits: world.exportEdits(), blockEntities: [...blockEntities],
      player: { pos: [b.x, b.y, b.z], yaw: player.yaw, pitch: player.pitch, health: player.health, hunger: player.hunger, saturation: player.saturation, air: player.air, inv: player.inv, selected: player.selected, spawn: player.spawn, flying: player.flying },
    };
    return data;
  }
  async function save():Promise<void>{
    if(!meta||state!=='playing'||auto)return;
    const data=captureSave();meta.played=Date.now();
    if (!(await saveWorld(meta, data))) hud.actionbar('Could not save the world (storage full?)', 6);
  }

  // ── Input ────────────────────────────────────────────────────────────────────────────────────
  const canvas = r.three.domElement;
  let intentionalUnlock = false, closeScreenOnEscapeUp = false;
  const active = (): boolean => state === 'playing' && !paused && !screens.open && (auto || document.pointerLockElement === canvas);
  function releaseMouse(): void {
    input.keys.clear(); input.left = input.right = input.leftHit = input.rightHit = false;
    player?.resetMining();if(player){player.blocking=false;player.blockTicks=0;player.bowCharge=0;}
    if (document.pointerLockElement === canvas) { intentionalUnlock = true; document.exitPointerLock(); }
  }
  function lock(): void {
    menus.hide(); paused = false; input.keys.clear(); input.left = input.right = false;
    sound.unlock();
    if (auto) return;
    try { const p = canvas.requestPointerLock() as unknown as Promise<void> | undefined; p?.catch?.(() => hud.actionbar('Click to capture the mouse')); } catch { /* needs a gesture */ }
  }
  function pause(): void { if (state !== 'playing' || paused) return; paused = true; releaseMouse(); void save(); menus.pause(); }
  canvas.addEventListener('mousedown', () => { if (state === 'playing' && !paused && !screens.open && document.pointerLockElement !== canvas) lock(); });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas) {
      if (screens.open || paused) releaseMouse();
      return;
    }
    if (intentionalUnlock) { intentionalUnlock = false; return; }
    if (!auto && state === 'playing' && !paused && !screens.open) pause();
  });
  addEventListener('blur', () => { input.keys.clear(); input.left = input.right = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { void save(); if (active() && !auto) document.exitPointerLock(); } });
  addEventListener('beforeunload', () => void save());
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('resize', () => { r.resize(); scale(); });
  addEventListener('mousemove', (e) => {
    if (!active() || !player.alive || auto) return;
    const s = 0.0022 * settings.sensitivity;
    player.yaw -= e.movementX * s; player.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, player.pitch - e.movementY * s));
  });
  addEventListener('mousedown', (e) => {
    if (!active()) return;
    if (e.button === 0) { input.left = input.leftHit = true; } else if (e.button === 2) { input.right = input.rightHit = true; } else if (e.button === 1) { e.preventDefault(); player.pick(); select(player.selected); }
  });
  addEventListener('mouseup', (e) => { if (e.button === 0) input.left = false; else if (e.button === 2) input.right = false; });
  function select(i: number): void {
    player.selected = i; player.resetMining(); player.eat = 0;player.bowCharge=0;player.blocking=false;player.blockTicks=0; hud.hotbar(player.inv, i);
    const s = player.held(); if (s) hud.itemName(itemName(s.id));
  }
  addEventListener('wheel', (e) => { if (active()) select((player.selected + (e.deltaY > 0 ? 1 : 8)) % 9); }, { passive: true });
  addEventListener('keydown', (e) => {
    if (state !== 'playing' || (e.target as HTMLElement).tagName === 'INPUT') return;
    if (['Space', 'Tab', 'F1', 'F3', 'F5'].includes(e.code)) e.preventDefault();
    if (e.code === 'F1') { hudHidden = !hudHidden; return; }
    if (e.code === 'F3') { debug = !debug; if (!debug) hud.debug(null); return; }
    if (screens.open) {
      if (e.code === 'Escape') { e.preventDefault(); closeScreenOnEscapeUp = true; }
      else if (!e.repeat) screens.key(e);
      return;
    }
    if (paused) { if (e.code === 'Escape' && menus.current === 'pause') lock(); return; }
    if (e.repeat) return;
    if (e.code === 'Escape') { pause(); return; }
    if (e.code === 'KeyE' && player.alive) { screens.show(player.creative ? 'creative' : 'inventory'); return; }
    if (/^Digit[1-9]$/.test(e.code)) { select(Number(e.code.slice(5)) - 1); return; }
    if (e.code === 'KeyF' && active()) {player.swapHands();return;}
    if (e.code === 'KeyQ' && active()) { player.toss(e.ctrlKey); return; }
    input.keys.add(e.code);
  });
  addEventListener('keyup', (e) => {
    input.keys.delete(e.code);
    // Capture after Escape's default unlock action has finished, so closing a
    // container returns directly to gameplay instead of requiring another click.
    if (e.code === 'Escape' && closeScreenOnEscapeUp) {
      closeScreenOnEscapeUp = false; e.preventDefault();
      if (screens.open) screens.close();
    }
  });

  // ── Simulation ───────────────────────────────────────────────────────────────────────────────
  function tick(): void {
    ticks++;
    const b = player.body;
    player.tick(input, active());
    sim.skyDarken = Math.round(11 * (1 - r.dayLight) + rain * 3);
    sim.tick(b.x, b.z);
    ents.tick();tickProgression();
    for (const [key, be] of blockEntities) {
      if (be.type !== 'furnace') continue;
      const [x, y, z] = key.split(',').map(Number), v = world.get(x, y, z);
      if (v >> 4 !== B.furnace) continue;
      const lit = tickFurnace(be);
      if (lit !== !!(v & 4)) world.set(x, y, z, mk(B.furnace, (v & 3) | (lit ? 4 : 0)));
    }
    screens.tick();
    hand?.tick(player.alive ? player.heldId() : null, player.mineProgress > 0);
    // Weather
    if (--weatherTimer <= 0) { raining = !raining; weatherTimer = raining ? 6000 + Math.random() * 9000 : 14000 + Math.random() * 40000; }
    rain += ((raining ? 1 : 0) - rain) * 0.004;
    if (rain > 0.8 && Math.random() < 0.0012) { lightning = 1; setTimeout(() => sound.play('thunder', undefined, undefined, undefined, 0.9), 300 + Math.random() * 1500); }
    // Sleeping: fade out, skip to morning, fade in.
    if (sleeping > 0 && ++sleeping > 60) { ticks += 24000 - dayTime(); raining = false; weatherTimer = 14000 + Math.random() * 40000; sleeping = 0; sleepEl.style.opacity = '0'; player.health = Math.min(20, player.health + 2); hud.actionbar('Good morning'); }
    // Ambient block effects near the player (torch flames, furnace embers, lava pops).
    for (let i = 0; i < 260; i++) {
      const x = Math.floor(b.x + (Math.random() - 0.5) * 28), y = Math.floor(b.y + (Math.random() - 0.5) * 20), z = Math.floor(b.z + (Math.random() - 0.5) * 28), v = world.get(x, y, z), id = v >> 4;
      if (id === B.torch) {
        const m = v & 15; let fx = x + 0.5, fy = y + 0.7, fz = z + 0.5;
        if (m > 0) { fx -= FDX[m - 1] * 0.2; fz -= FDZ[m - 1] * 0.2; fy += 0.16; }
        particles.flame(fx, fy, fz); if (Math.random() < 0.6) particles.smoke(fx, fy + 0.05, fz, 1, 0.12, 0.02, 0.1);
      } else if (id === B.furnace && v & 4) {
        const f = v & 3; particles.flame(x + 0.5 + FDX[f] * 0.52 + FDZ[f] * (Math.random() - 0.5) * 0.6, y + 0.15 + Math.random() * 0.25, z + 0.5 + FDZ[f] * 0.52 + FDX[f] * (Math.random() - 0.5) * 0.6);
        particles.smoke(x + 0.5 + FDX[f] * 0.52, y + 0.5, z + 0.5 + FDZ[f] * 0.52, 1, 0.15, 0.2, 0.12);
      } else if (id === B.lava && world.get(x, y + 1, z) === 0 && Math.random() < 0.08) { particles.flame(x + Math.random(), y + 1, z + Math.random()); particles.smoke(x + 0.5, y + 1, z + 0.5, 1, 0.2); }
    }
    if(portalCooldown>0)portalCooldown--;
    const portal=world.at(b.x,b.y+.4,b.z)>>4,feet=world.at(b.x,b.y-.1,b.z)>>4;
    if(player.alive&&portalCooldown===0){
      if(portal===B.nether_portal){if(++portalTicks>=(player.creative?1:80))travel(world.dim==='nether'?'overworld':'nether');}
      else{portalTicks=0;if(portal===B.end_portal||feet===B.end_portal)travel(world.dim==='end'?'overworld':'end');}
    }
    if (ticks % 600 === 0) void save();
  }

  // ── Frame ────────────────────────────────────────────────────────────────────────────────────
  let last = performance.now(), acc = 0, fps = 60, lagYaw = 0, lagPitch = 0;
  const underCol = new T.Color(), tmp = new T.Color();
  function frame(now: number): void {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now; fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    const cam = r.camera;
    if (state === 'title') {
      // Slow panorama over a default world.
      const a = now * 0.00004, [sx, sz] = world.gen.findSpawn(), gy = world.gen.column(sx, sz).h;
      cam.position.set(sx + 0.5, gy + 14, sz + 0.5); cam.rotation.set(-0.12, a, 0); cam.fov = 75; cam.updateProjectionMatrix();
      world.stream(sx, sz, Math.min(settings.radius, 8), 4); r.meshChunks(world, sx, sz, 6);
      if (hand) hand.root.visible = false;
      r.fx.set(0, 0.9, 0, 0);
      r.setEnvironment(0.14 + ((now * 0.000004) % 0.3), 0, 0, 0, null, 0, dt);
      particles.update(dt, world);
      r.render();
      return;
    }
    const b = player.body;
    world.stream(b.x, b.z, settings.radius, state === 'loading' ? 12 : 4);
    const left = r.meshChunks(world, b.x, b.z, state === 'loading' ? 14 : 5);
    if (state === 'loading') {
      const pcx = Math.floor(b.x) >> 4, pcz = Math.floor(b.z) >> 4, need = Math.min(settings.radius, 3);
      let ready = 0, total = 0;
      for (let dz = -need; dz <= need; dz++) for (let dx = -need; dx <= need; dx++) { total++; if (world.chunk(pcx + dx, pcz + dz)?.meshed) ready++; }
      menus.loading(ready < total ? 'Building terrain' : 'Done', ready / total);
      if (ready === total) {
        if (!pendingSave) { const x = Math.floor(b.x), z = Math.floor(b.z); b.set(x + 0.5, topSolid(x, z), z + 0.5); }
        state = 'playing'; hud.el.hidden = false; hud.hotbar(player.inv, player.selected); r.fx.set(0, 0.5, 0, 0);
        lock();
        hud.actionbar(pendingSave ? `Welcome back to ${meta!.name}` : player.creative ? 'Creative mode: double-tap Space to fly, E for blocks' : 'Punch a tree to get started. E opens your inventory', 6);
        if (pendingSave === undefined) void save();
      }
      r.setEnvironment(0.2, 0, 0, 0, null, 0, dt); cam.position.set(b.x, 90, b.z); r.render();
      return;
    }
    if (!paused) { acc += dt; let n = 0; while (acc >= 0.05 && n++ < 5) { tick(); acc -= 0.05; } if (acc > 0.25) acc = 0; }
    const a = paused ? 1 : acc / 0.05;

    // Camera
    const [ex, ey, ez] = player.eyePos(a);
    cam.position.set(ex, ey, ez); cam.rotation.set(player.pitch, player.yaw, 0);
    const walk = player.pWalk + (player.walk - player.pWalk) * a, bob = settings.bobbing ? player.pBob + (player.bob - player.pBob) * a : 0;
    const bx = Math.sin(walk * Math.PI) * bob * 0.5, by = -Math.abs(Math.cos(walk * Math.PI) * bob);
    cam.translateX(bx); cam.translateY(by);
    cam.rotateZ(Math.sin(walk * Math.PI) * bob * 0.05); cam.rotateX(Math.abs(Math.cos(walk * Math.PI - 0.2) * bob) * 0.08);
    if (player.hurtTime > 0) { const h = (player.hurtTime - a) / 10; cam.rotateZ(Math.sin(h * h * h * h * Math.PI) * 0.24); }
    if (!player.alive) cam.rotateZ(0.5);
    const eyeBlock = world.at(ex, ey, ez) >> 4, under = eyeBlock === B.water ? 1 : eyeBlock === B.lava ? 2 : 0;
    const fov = settings.fov * (under === 1 ? 60 / 70 : 1) * player.fovMod;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 12); cam.updateProjectionMatrix(); }
    sound.listener(ex, ey, ez, player.yaw);

    // Environment
    const col = world.chunk(Math.floor(ex) >> 4, Math.floor(ez) >> 4), ci = (Math.floor(ez) & 15) * 16 + (Math.floor(ex) & 15);
    if (under === 1 && col) underCol.setRGB(col.tint[ci * 9 + 6] / 255, col.tint[ci * 9 + 7] / 255, col.tint[ci * 9 + 8] / 255, T.SRGBColorSpace).multiplyScalar(0.12 + r.dayLight * 0.55);
    else if (under === 2) underCol.setRGB(2.4, 0.5, 0.06);
    const heldDef = player.held() ? items[player.held()!.id] : null, offDef=player.inv[40]?items[player.inv[40]!.id]:null, offLight=offDef?.block!==undefined?defs[offDef.block].emit:0, heldLight = Math.max(offLight, heldDef?.block !== undefined ? defs[heldDef.block].emit : heldDef?.id === 'lava_bucket' ? 15 : 0);
    const biome = col ? col.biome[ci] : 0, wet = (world.dim==='overworld'?rain:0) * (DRY.has(biome) ? 0 : 1);
    r.setEnvironment(dayTime() / 24000, Math.floor(ticks / 24000), wet, under, under ? underCol : null, heldLight, dt, world.dim, BIOMES[biome]);
    if (lightning > 0) { lightning = Math.max(0, lightning - dt * 3.5); U.uAmbient.value.lerp(tmp.setRGB(1.6, 1.7, 2), lightning * 0.8); }
    r.fx.x = under === 1 ? 1 : 0; r.fx.y = 0.5 + (player.health <= 6 && !player.creative ? 0.5 : 0); r.fx.z = Math.max(0, Math.max(r.fx.z - dt * 2.5, player.hurtTime > 0 ? player.hurtTime / 14 : 0));
    if (!player.alive) r.fx.z = 0.9;
    sound.rain(wet > 0.05 && !COLD.has(biome) ? wet * (world.sky(Math.floor(ex), Math.floor(ey), Math.floor(ez)) / 15) * (under ? 0.2 : 1) : 0);
    sound.tickMusic(paused ? 0 : dt, isNight());

    // Target outline + cracks
    const t = player.target;
    if (t && active() && !hudHidden) r.setTarget(t.x, t.y, t.z, world.selection(t.x, t.y, t.z), player.mineProgress > 0 ? Math.floor(player.mineProgress * 10) : -1);
    else r.setTarget(0, 0, 0, null, -1);

    // Entities, particles, hand
    ents.render(a);
    if (!paused) { particles.update(dt, world); if (wet > 0.02) particles.weather(world, ex, ey, ez, wet, COLD.has(biome) || ey > 100, dt); }
    if (hand) {
      hand.root.visible = player.alive && !hudHidden;
      const sw = player.swinging ? player.pSwing + ((player.swing < player.pSwing ? 1 : player.swing) - player.pSwing) * a : 0;
      lagYaw += (player.yaw - lagYaw) * Math.min(1, dt * 14); lagPitch += (player.pitch - lagPitch) * Math.min(1, dt * 14);
      const fx = Math.floor(ex), fy = Math.floor(ey), fz = Math.floor(ez);
      hand.update(cam, sw, player.eat / 32, bx * 0.6, by * 0.6, (player.yaw - lagYaw) * 3, (player.pitch - lagPitch) * 3, world.sky(fx, fy, fz) / 15, Math.max(world.blockLight(fx, fy, fz), heldLight) / 15, now / 1000);
      hand.equipment(player.inv[40]?.id??null,player.blocking,player.heldId()==='shield',world.sky(fx,fy,fz)/15,Math.max(world.blockLight(fx,fy,fz),heldLight)/15);
    }

    // HUD
    hud.el.style.visibility = hudHidden ? 'hidden' : '';
    hud.status(Math.ceil(player.health), player.hunger, player.air, player.creative, ticks, player.flashTicks > 0 && Math.floor(player.flashTicks / 3) % 2 === 0, player.saturation);
    hud.cooldown(player.attackCharge()); hud.update(dt);
    if (debug) {
      const f = ['south (+Z)', 'west (-X)', 'north (-Z)', 'east (+X)'][((Math.round(-player.yaw / (Math.PI / 2)) % 4) + 6) % 4], fx = Math.floor(b.x), fy = Math.floor(b.y), fz = Math.floor(b.z);
      const tl = t ? `\nLooking at: ${defs[t.v >> 4].key} [${t.x} ${t.y} ${t.z}] meta ${t.v & 15}` : '';
      hud.debug(`Blockhollow 1.0 (${Math.round(fps)} fps)\nC: ${r.chunkCount} meshed, ${world.chunks.size} loaded, ${left} queued\nE: ${ents.list.length}  draw calls: ${r.three.info.render.calls}\n\nXYZ: ${b.x.toFixed(3)} / ${b.y.toFixed(5)} / ${b.z.toFixed(3)}\nBlock: ${fx} ${fy} ${fz}\nChunk: ${fx & 15} ${fz & 15} in ${fx >> 4} ${fz >> 4}\nFacing: ${f}\nLight: ${Math.max(world.sky(fx, fy, fz) - sim.skyDarken, world.blockLight(fx, fy, fz))} (${world.sky(fx, fy, fz)} sky, ${world.blockLight(fx, fy, fz)} block)\nBiome: ${BIOMES[world.gen.biomeAt(fx,fy,fz)]} (${world.dim})\nDay ${Math.floor(ticks / 24000)}, time ${dayTime()}${tl}`,
        `Seed: ${world.seedText}\n${meta?.mode === 'creative' ? 'Creative' : 'Survival'}\n${innerWidth}x${innerHeight} @${Math.min(devicePixelRatio, 2).toFixed(2)}x\nShaders ${settings.shaders ? 'on' : 'off'}, shadows ${settings.shadows}`);
    }
    r.render();
  }

  applySettings();
  menus.title();
  requestAnimationFrame(frame);

  // Hooks for automated checks.
  Object.assign(window, { __bh: {
    get state() { return state; }, get player() { return player; }, get world() { return world; }, get ents() { return ents; }, get sim() { return sim; }, r, menus, screens, input, settings, hud,
    start: (seed = 'test', mode: 'survival' | 'creative' = 'creative') => start({ id: 'autotest', name: 'Test', seed, mode, created: 0, played: 0 }, undefined),
    setTime: (t: number) => { ticks = t; }, setRain: (v: boolean) => { raining = v; rain = v ? 1 : 0; weatherTimer = 1e9; }, tick, isNight,
    spawnMob: (kind: Mob['kind'], x: number, y: number, z: number) => ents.add(new Mob(ents.h, kind, x, y, z)),
    unpause: () => { paused = false; menus.hide(); }, get paused() { return paused; }, travel, snapshotDimension, get dimensions(){snapshotDimension();return dimensions;}, get dragon(){return dragon;}, captureSave, restore:(data:SaveData)=>start(meta!,data), mk, B,
  } });
}
