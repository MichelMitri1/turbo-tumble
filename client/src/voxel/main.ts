/** Blockhollow: game loop, world lifecycle, input, saving and the glue between every system. */
import * as T from 'three';
import './styles.css';
import { Renderer, DEFAULTS, type Settings } from './render/renderer';
import { U } from './render/shaders';
import { scheduled, kindFor, FRONT_LIST, WEATHER_TEXT, WEATHER_LOOK, LOCATED, NIGHT_ONLY, type WeatherKind, type Scheduled, type Front } from './weather';
import { Disasters, weak } from './disasters';
import { EQUIP } from './equipment';
import { Particles } from './render/particles';
import { Hand } from './render/hand';
import { TableBooks } from './render/table-books';
import { enchantRandomly, enchantWithLevels, levelOf } from './enchant';
import { tileCanvas, iconUrl } from './render/atlas';
import { renderTiles, tileNames, L } from './textures';
import { free } from './physics';
import { World, SEA, H } from './world';
import { ChunkLoader } from './loader';
import { Sim, FDX, FDZ } from './sim';
import { Entities, ItemEntity, FallingBlock, Tnt, Mob, type MobKind, type EntityHost } from './entities';
import { saveCreature, loadCreature } from './creatures';
import { saveHanging, loadHanging, CampfireFood } from './decor';
import { CAMPFIRE_COOK } from './items-animals';
import { ThrownTrident, Lightning } from './weapons';
import { crossbowChargeTicks } from './combat';
import { Player, type Ctx, type Input } from './player';
import { Sound } from './audio';
import { Hud } from './ui/hud';
import { Screens } from './ui/screens';
import { Menus } from './ui/menus';
import { B, defs, mk, isWaterlike, isLeaves } from './blocks';
import { normalizeInventory } from './equipment';
import { items, itemName } from './items';
import { tickFurnace, type BlockEntity } from './inventory';
import { listWorlds, loadWorld, saveWorld, deleteWorld, type DimensionSave, type WorldMeta, type SaveData, type SavedLocation } from './storage';
import { fillLoot, LOOT_TABLES } from './loot';
import { hashI, rng } from './noise';
import { islandLanding } from './structures-dimensions';
import { buildPortal } from './portals';
import { SPAWNER_MOBS, STRUCTURE_MOBS, type Dim, COLD, DRY, BIOMES } from './gen';
import { Online, type MpGame } from './net/mp';
import { askAi, expand, frameFor, Builder, type AiPlan, type Frame } from './ai-build';
import { Plates } from './plates';
import { profile, remember } from './net/realms-api';
import type { PlayerSave } from './net/protocol';

const q = new URLSearchParams(location.search);
const plates = new Plates();
/** Loot enchanting: books always carry a random enchantment; some structures enchant their gear. */
function enchantLoot(table: string, s: NonNullable<import('./inventory').Slot>, r: () => number): NonNullable<import('./inventory').Slot> {
  if (s.id === 'enchanted_book') return enchantRandomly(r, { id: 'book', n: 1 });
  const gear = !!items[s.id]?.armor || !!items[s.id]?.tool || s.id === 'bow' || s.id === 'crossbow' || s.id === 'fishing_rod';
  if (!gear) return s;
  if (table === 'end_city' || table === 'end_ship') return enchantWithLevels(r, s, 20 + Math.floor(r() * 20), true);
  if (table === 'bastion_other' || table === 'bastion_treasure') return enchantRandomly(r, s);
  if (['ruined_portal', 'shipwreck_supply', 'underwater_ruin', 'woodland_mansion', 'ancient_city'].includes(table)) return enchantRandomly(r, s);
  if (table === 'stronghold_corridor' || table === 'desert_pyramid' || table === 'jungle_temple' || table === 'simple_dungeon') return r() < 0.5 ? enchantWithLevels(r, s, 30, true) : s;
  return s;
}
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
  const r = new Renderer(view), particles = new Particles(r.scene), sound = new Sound(), loader = new ChunkLoader(), books = new TableBooks(r.scene);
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
  // Thunder runs on its own timer (as in Java); a storm needs it and rain together.
  let thunder = false, thunderTimer = 12000 + Math.random() * 168000;
  const thundering = (): boolean => settings.wxThunder && world.dim === 'overworld' && raining && thunder && rain > 0.6;
  // Severe weather (see weather.ts): what's happening where the player stands, refreshed every tick.
  const WX_SWITCH: Record<WeatherKind, keyof Settings> = { sandstorm: 'wxSandstorm', hurricane: 'wxHurricane', hail: 'wxHail', blizzard: 'wxBlizzard', fog: 'wxFog', quake: 'wxQuake', meteors: 'wxMeteors',
    tornado: 'wxTornado', volcano: 'wxVolcano', flood: 'wxFlood', sinkhole: 'wxSinkhole', avalanche: 'wxAvalanche', landslide: 'wxAvalanche', wildfire: 'wxWildfire', heatwave: 'wxHeatwave', acid: 'wxAcid', locusts: 'wxLocusts', lightning: 'wxLightning', bloodmoon: 'wxBloodMoon', eclipse: 'wxEclipse', aurora: 'wxAurora' };
  let wx: { kind: WeatherKind; k: number; wind: [number, number] } | null = null, wxSeen = '', exposure = 0;
  /** Test hook: force a kind of weather (null: back to the schedule). */
  let wxForce: WeatherKind | null = null, wxForceAt = 0, wxSched: Scheduled | null = null;
  function forecast(): typeof wx {
    wxSched = null;
    if (world.dim !== 'overworld') return null;
    if (wxForce) { const age = ticks - wxForceAt; wxSched = { front: wxForce as Front, k: Math.min(1, age / 40), wind: [0.8, 0.6], age, dur: 520, slot: -1 }; return { kind: wxForce, k: 1, wind: [0.8, 0.6] }; }
    // Pick only among the disasters switched on (as they'd be here: a storm is a sandstorm in the desert).
    const biome = world.gen.column(Math.floor(player.body.x), Math.floor(player.body.z)).biome, dry = DRY.has(biome), cold = COLD.has(biome);
    const on = (f: Front): boolean => { const k = kindFor(f, dry, cold); return !!k && !!settings[WX_SWITCH[k]]; };
    const s = scheduled(world.seed, ticks, on, FRONT_LIST.filter(on).join());
    if (!s) return null;
    const kind = kindFor(s.front, dry, cold);
    if (!kind || !settings[WX_SWITCH[kind]] || (NIGHT_ONLY.has(kind) && !isNight()) || (kind === 'meteors' && raining)) return null;
    wxSched = s;
    return { kind, k: s.k, wind: s.wind };
  }
  const disasters = new Disasters({
    get world() { return world; }, get ents() { return ents; }, get player() { return player; }, particles, sound, r,
    me: () => mp?.sid ?? '', authority: () => !mp || mp.authority,
    get send() { return mp ? (m: Parameters<NonNullable<Online['site']>>[0]) => mp!.site(m) : undefined; },
    strike: (x, z) => { if (!world.ready(x, z)) return; let y = H - 2; while (y > 1 && world.get(x, y - 1, z) === 0) y--; ents.add(new Lightning(ents, x + 0.5, y, z + 0.5)); },
    raining: () => raining, actionbar: (t, sec) => hud.actionbar(t, sec),
    keep: (x, y, z) => blockEntities.has(`${x},${y},${z}`), explode: (x, y, z, p) => sim.explode(x, y, z, p, false), fling,
  });
  /** A block torn loose and hurled: it flies, hits whoever is in the way and lands as a block. */
  function fling(x: number, y: number, z: number, v: number, vx: number, vy: number, vz: number): boolean {
    if (!v || ents.list.reduce((n, e) => n + (e instanceof FallingBlock ? 1 : 0), 0) > 220) return false;
    const f = new FallingBlock(ents.h, v, Math.floor(x), y, Math.floor(z)); f.body.vx = vx; f.body.vy = vy; f.body.vz = vz; f.thrown = true; ents.add(f); return true;
  }
  /** Meteorites on their way down: start, end, launch tick and flight time. */
  let falling: number[][] = [];
  /** Where the player is while asleep (on the bed) and where they lay down from. */
  let sleepBed: [number, number, number] | null = null, sleepFrom: [number, number, number] | null = null;
  let pendingSave: SaveData | undefined, paused = false, hudHidden = false, debug = false, sleeping = 0, deathMsg = '';
  let dimensions: Partial<Record<Dim,DimensionSave>> = {}, initialized = new Set<string>();
  let portalLinks: NonNullable<SaveData['portalLinks']> = {}, portalTicks=0, portalCooldown=0, traveling=false;
  let generation=2,dragon={hp:200,defeated:false};
  let announcedVictory=false;
  /** Realms: the live connection while playing in one. */
  let mp: Online | null = null;
  const spawnerTimers=new Map<string,number>();
  const blockEntities = new Map<string, BlockEntity>();
  const input: Input = { keys: new Set(), left: false, right: false, leftHit: false, rightHit: false };
  const dayTime = (): number => ((ticks % 24000) + 24000) % 24000;
  const rainAt = (x: number, y: number, z: number): boolean => settings.wxRain && world.dim === 'overworld' && raining && !DRY.has(world.gen.column(Math.floor(x), Math.floor(z)).biome) && !COLD.has(world.gen.column(Math.floor(x), Math.floor(z)).biome) && y <= 100;
  const isNight = (): boolean => { if(world.dim!=='overworld')return true; const t = dayTime(); return (t > 12540 && t < 23460) || (wx?.kind === 'eclipse' && wx.k > 0.5); };

  const screens = new Screens(root, {
    get inv() { return player.inv; }, get creative() { return player.creative; },
    drop: (s) => { const [x, y, z] = player.eyePos(), [dx, dy, dz] = player.look(); ents.drop(s, x, y - 0.3, z, dx * 0.3, dy * 0.3 + 0.1, dz * 0.3, 40); },
    sound: (n) => sound.play(n), onOpen: () => releaseMouse(),
    xp: () => ({ level: player.xpLevel, seed: player.enchantSeed }),
    spendLevels: (n, table) => {
      if (!player.creative) player.spendLevels(n);
      if (table) { player.enchantSeed = Math.floor(Math.random() * 2147483647); sound.play('enchant'); }
    },
    awardXp: (n) => { const b = player.body; ents.xp(b.x, b.y + 0.5, b.z, n); },
    anvilUsed: () => {
      const at = player.anvilAt; if (!at) return;
      const [x, y, z] = at, v = world.get(x, y, z), stages = [B.anvil, B.chipped_anvil, B.damaged_anvil], i = stages.indexOf(v >> 4);
      if (i < 0) return;
      if (!player.creative && Math.random() < 0.12) {
        if (i === 2) { world.set(x, y, z, 0); sound.play('anvil_break', x + 0.5, y + 0.5, z + 0.5); particles.blockBreak(x, y, z, v); screens.close(); return; }
        world.set(x, y, z, mk(stages[i + 1], v & 15));
      }
      sound.play('anvil_use', x + 0.5, y + 0.5, z + 0.5);
    },
    onClose: () => { mp?.screenClosed(); if (state === 'playing' && !paused && player.alive) lock(); }, changed: () => hud.hotbar(player.inv, player.selected),
  });
  const menus = new Menus(root, {
    settings, applySettings, worlds: listWorlds, click: () => { sound.unlock(); sound.play('click'); },
    play: (m) => void loadWorld(m.id).then((d) => start(m, d)),
    create: (name, seed, mode) => start({ id: `w${Date.now().toString(36)}`, name, seed, mode, created: Date.now(), played: Date.now() }, undefined),
    remove: deleteWorld, resume: () => lock(),
    joinRealm: (code) => joinRealm(code),
    get hasLastDeath() { return !!player?.lastDeath; },
    teleportToLastDeath: () => { if (player.lastDeath) teleportToPoint(player.lastDeath, 'Returned to your last death location'); },
    teleportToSpawn: () => teleportToSpawn(),
    get online() { return mp ? { code: mp.welcome.realm.id, lan: mp.lan } : null; },
    players: () => mp?.players() ?? [],
    teleportToPlayer: (sid: string) => {
      const t = mp?.locate(sid);
      if (!t) { hud.actionbar('Can\'t find them right now', 4); menus.toPlayer(); return; }
      const from = world.dim, at = [player.body.x, player.body.y, player.body.z].join();
      teleportToPoint({ dim: t.dim, pos: t.pos }, `Teleported to ${t.name}`, true);
      if (world.dim !== from || [player.body.x, player.body.y, player.body.z].join() !== at) mp?.announce(`teleported to ${t.name}`);
    },
    quit: () => { void save(); if (mp) { const m = mp; mp = null; void m.leave(); } state = 'title'; paused = false; hud.el.hidden = true; ents?.clear(); books.clear(); particles.clear(); r.setTarget(0, 0, 0, null, -1); r.fx.set(0, 0.5, 0, 0); setWorld(new World('title-screen')); menus.title(); },
    respawn: (atDeath) => {
      const back = atDeath ? player.lastDeath : null, [x, y, z] = respawnPoint();
      player.respawn(x, y, z); lock();
      if (back) teleportToPoint(back, 'Back where you died — careful');
    },
  });

  function setWorld(w: World): void { r.clearChunks(); world = w; loader.attach(w); w.onUnload = (c) => r.dropChunk(c); }
  setWorld(world);

  const ctx: Ctx = {
    get world() { return world; }, get sim() { return sim; }, get ents() { return ents; }, particles, sound, hud, screens, blockEntities, isNight,
    sleep: (x, y, z) => {
      // Into the bed: you lie there (and are seen lying there) until morning or until you get up.
      const b = player.body; sleepFrom = [b.x, b.y, b.z]; sleepBed = [x + 0.5, y + 0.5625, z + 0.5];
      sleeping = 1; sleepEl.style.opacity = '1'; mp?.sleep(true);
    },
    keepInventory: () => settings.keepInventory,
    get netUse() { return mp ? (m: Mob, slot: number) => mp!.netUse(m, slot) : undefined; },
    get netOpen() { return mp ? (keys: string[], open: () => void) => mp!.netOpen(keys, open) : undefined; },
    rainAt: (x, y, z) => rainAt(x, y, z),
    died: (cause) => {
      const b = player.body; player.lastDeath = { dim: world.dim, pos: [b.x, b.y, b.z] };
      const slain: Record<string, string> = { zombie: 'Zombie', spider: 'Spider', cave_spider: 'Cave Spider', enderman: 'Enderman', piglin: 'Piglin', zombified_piglin: 'Zombified Piglin', wither_skeleton: 'Wither Skeleton', vindicator: 'Vindicator', silverfish: 'Silverfish', magma_cube: 'Magma Cube', creeper: 'Creeper', drowned: 'Drowned' };
      deathMsg = ({ fall: 'You fell from a high place', drown: 'You drowned', lava: 'You tried to swim in lava', explosion: 'You blew up', anvil: 'You were squashed by a falling anvil', cactus: 'You were pricked to death', skeleton:'You were shot by a Skeleton', blaze: 'You were fireballed by Blaze', dragon: 'You were slain by Ender Dragon', pearl: 'You hit the ground too hard', fire: 'You burned to death', magma: 'You discovered the floor was lava', starve: 'You starved to death', suffocate: 'You suffocated in a wall', void: 'You fell out of the world', lightning: 'You were struck by lightning', debris: 'You were hit by flying debris', tornado: 'You were torn apart by a tornado', heat: 'You died of heatstroke', locusts: 'You were eaten by locusts', quake: 'You were crushed in an earthquake', freeze: 'You froze to death in a blizzard', sandstorm: 'You were flayed by a sandstorm', hurricane: 'You were killed by hurricane debris', hail: 'You were pelted to death by hail', volcano: 'You were hit by a lava bomb', acid: 'You dissolved in acid rain', avalanche: 'You were buried by an avalanche', landslide: 'You were buried in a landslide', wave: 'You were swept away by a tsunami', trident: 'You were impaled by Drowned' } as Record<string, string>)[cause] ?? (slain[cause] ? `You were slain by ${slain[cause]}` : 'You died');
      const by = /^(player|arrow):(.+)$/.exec(cause); if (by) deathMsg = by[1] === 'arrow' ? `You were shot by ${by[2]}` : `You were slain by ${by[2]}`;
      mp?.died(deathMsg);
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

  /** Menu travel keeps inventory, health and XP; unlike respawning it only moves the player. */
  function teleportToPoint(point: SavedLocation, message: string, toGround = false): void {
    if (state !== 'playing' || !player.alive) return;
    const origin = { dim: world.dim, pos: [player.body.x, player.body.y, player.body.z] as [number, number, number] };
    player.dismount();
    if (player.fishing) { player.fishing.dead = true; player.fishing.obj.visible = false; player.fishing = null; }
    if (point.dim !== world.dim) switchDimension(point.dim);
    const [x, y, z] = point.pos, b = player.body;
    world.ensure(Math.floor(x) >> 4, Math.floor(z) >> 4, 1);
    // Keep the exact destination when clear; step just above/aside if blocks were placed there.
    let landing: [number, number, number] | null = null;
    for (const dy of [0, 1, 2, 3]) {
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (free(world, b, x + dx - b.x, y + dy - b.y, z + dz - b.z, 1.8)) { landing = [x + dx, y + dy, z + dz]; break; }
      }
      if (landing) break;
    }
    if (!landing) {
      if (world.dim !== origin.dim) switchDimension(origin.dim);
      b.set(...origin.pos); hud.actionbar('That destination is obstructed', 4); menus.pause(); return;
    }
    // Next to someone flying high: land on the ground under them, not in the air.
    if (toGround && !player.creative) { const [lx, , lz] = landing, fx = Math.floor(lx), fz = Math.floor(lz); let y = Math.floor(landing[1]); const stop = Math.max(1, y - 80); while (y > stop && !defs[world.id(fx, y - 1, fz)].solid && !isWaterlike(world.id(fx, y - 1, fz)) && world.id(fx, y - 1, fz) !== B.lava) y--; if (y > stop) landing[1] = y; }
    b.set(...landing); b.vx = b.vy = b.vz = b.fallDist = 0; b.h = 1.8;
    b.onGround = b.collidedH = b.inWater = b.inLava = b.onLadder = false;
    player.sprinting = player.swimming = player.sneaking = false;
    player.swim = player.pSwim = player.bob = player.pBob = 0; player.eye = player.pEye = 1.62;
    player.resetMining(); player.blocking = false; player.blockTicks = player.bowCharge = player.eat = 0;
    input.leftHit = input.rightHit = false; portalTicks = 0; portalCooldown = 100;
    lock(); hud.actionbar(message, 4); void save();
  }
  function teleportToSpawn(): void {
    if (state !== 'playing' || !player.alive) return;
    const spawn = player.spawn ?? player.lastSpawn;
    if (spawn) teleportToPoint({ dim: 'overworld', pos: [spawn[0], Math.floor(spawn[1]) + 1, spawn[2]] }, 'Teleported to your set spawn point');
    else {
      if (world.dim !== 'overworld') switchDimension('overworld');
      const [x, z] = world.gen.findSpawn(); world.ensure(x >> 4, z >> 4, 1);
      teleportToPoint({ dim: 'overworld', pos: [x + 0.5, topSolid(x, z), z + 0.5] }, 'Teleported to world spawn (no set spawn point)');
    }
  }

  function snapshotDimension(): void {
    dimensions[world.dim]={edits:world.exportEdits(),blockEntities:[...blockEntities],initialized:[...initialized],drops:[...ents.list.filter((e):e is ItemEntity=>e instanceof ItemEntity&&!e.dead).map(e=>({stack:{...e.stack},pos:[e.body.x,e.body.y,e.body.z],velocity:[e.body.vx,e.body.vy,e.body.vz],age:e.age,delay:e.pickupDelay})),
      // A thrown trident is kept as an item lying where it was.
      ...ents.list.filter((e):e is ThrownTrident=>e instanceof ThrownTrident&&!e.dead&&e.fromPlayer&&!e.creative).map(e=>({stack:{...e.stack},pos:[e.body.x,Math.max(e.body.y,1),e.body.z],velocity:[0,0,0],age:0,delay:0}))],mobs:ents.mobs.filter(m=>!m.dead&&m.hp>0&&m.kind!=='ender_dragon').map(m=>{const x=saveCreature(m);return {kind:m.kind,pos:[m.body.x,m.body.y,m.body.z],hp:m.hp,...(m.held?{held:m.held}:{}),...(Object.keys(x).length?{x}:{})};}),decor:saveHanging(ents)};
  }
  function installRuntime(): void {
    const host: EntityHost = { rainAt, time: () => ticks, ...(mp ? { net: mp.net, focusFor: (e) => mp?.focusFor(e) } : {}), mobs: () => ents.mobs, all: () => ents.list, xp: (x, y, z, n) => ents.xp(x, y, z, n), get world() { return world; }, get sim() { return sim; }, r, particles, sound, get player() { return mp?.focus ?? player; }, get dragon(){return dragon;}, gateway:useGateway, isNight, surge: () => !wx || wx.k < 0.3 ? 0 : wx.kind === 'bloodmoon' ? 2 : wx.kind === 'eclipse' || wx.kind === 'fog' ? 1 : 0, shoot:(...args)=>ents.shoot(...args),
      thundering, flash: () => { lightning = 1; },
      strike: (x, y, z) => { ents.add(new Lightning(ents, x, y, z)); },
      spawn: (m) => { ents.add(m); },
      throwTrident: (_m, x, y, z, vx, vy, vz) => { ents.add(new ThrownTrident(ents, { id: 'trident', n: 1 }, x, y, z, vx, vy, vz, false)); } };
    sim = new Sim(world, {
      drop: (x, y, z, s) => ents.dropAt(x, y, z, s),
      falling: (x, y, z, v) => { ents.add(new FallingBlock(host, v, x, y, z)); },
      sound: (n, x, y, z, vol, pitch) => sound.play(n, x, y, z, vol, pitch),
      particles: (kind, x, y, z, v) => { if (kind === 'explosion') particles.explosion(x, y, z, v ?? 3); else particles.smoke(x, y, z, 6, 0.8, 0.6); },
      primeTnt: (x, y, z, fuse) => { ents.add(new Tnt(host, x, y, z, fuse)); },
      blast: (x, y, z, power) => { ents.blast(x, y, z, power); blastPlayer(x, y, z, power); mp?.fx({ k: 'boom', x, y, z, p: power }); },
      removed: (x, y, z, old) => {
        // Another player's edit: they handle the explosion and the spilled contents.
        const remote = world.remote;
        if(old>>4===B.end_crystal_block&&!remote){sim.explode(x+.5,y+.5,z+.5,6);}
        const key = `${x},${y},${z}`, be = blockEntities.get(key);
        if (be && old >> 4 !== world.id(x, y, z)) { if (!remote) for (const s of be.slots) if (s) ents.dropAt(x, y, z, s); blockEntities.delete(key); }
        for (const e of ents.list) e.onBlockChange?.(host, x, y, z);
      },
    });
    ents = new Entities(host); plates.reset();
    spawnerTimers.clear();
    if (!mp) for(const m of dimensions[world.dim]?.mobs??[]){const mob=new Mob(host,m.kind as MobKind,m.pos[0],m.pos[1],m.pos[2]);loadCreature(mob,host,m.x);mob.hp=m.hp;if(m.kind==='drowned')mob.hold(host,m.held??null);ents.add(mob);}
    loadHanging(ents, dimensions[world.dim]?.decor);
    for (const [key, be] of blockEntities) if (be.type === 'campfire' && be.slots.some((s) => s)) { const [x, y, z] = key.split(',').map(Number); ents.add(new CampfireFood(host, x, y, z, () => { const b = blockEntities.get(key); return b?.type === 'campfire' ? b : undefined; })); }
    if (!mp) for(const e of dimensions[world.dim]?.drops??[]){const drop=ents.drop(e.stack,e.pos[0],e.pos[1],e.pos[2],e.velocity[0],e.velocity[1],e.velocity[2],e.delay);drop.age=e.age;}
    world.onProvide=(chunk)=>{
      for(let j=0;j<chunk.loot.length;j+=2){const i=chunk.loot[j],x=chunk.cx*16+(i&15),y=i>>8,z=chunk.cz*16+((i>>4)&15),key=`${x},${y},${z}`;
        if(initialized.has(key))continue;initialized.add(key);
        if(chunk.blocks[i]>>4===B.chest&&!blockEntities.has(key)){const table=LOOT_TABLES[chunk.loot[j+1]],r=rng(hashI(x,y,z,world.seed));blockEntities.set(key,{type:'chest',slots:fillLoot(table,r,id=>!!items[id]).map(s=>s&&enchantLoot(table,s,r))});mp?.baseline(key);}
      }
      for(let j=0;j<chunk.marks.length;j+=2){const i=chunk.marks[j],x=chunk.cx*16+(i&15),y=i>>8,z=chunk.cz*16+((i>>4)&15),key=`mob:${x},${y},${z}`;if(mp&&!mp.authority)continue;if(initialized.has(key))continue;initialized.add(key);ents.add(new Mob(host,STRUCTURE_MOBS[chunk.marks[j+1]],x+.5,y,z+.5));}
    };
  }
  function tickProgression():void{
    const p=player.body;
    const runs=!mp||mp.authority;
    if(runs&&world.dim==='end'&&!dragon.defeated&&Math.hypot(p.x,p.z)<220&&!ents.mobs.some(m=>m.kind==='ender_dragon')){const boss=new Mob(ents.h,'ender_dragon',0,86,0);boss.hp=dragon.hp;if(boss.hp<=0)boss.deathTime=1;ents.add(boss);}
    if(dragon.defeated&&!announcedVictory){announcedVictory=true;hud.actionbar('The dragon has fallen! The return portal and outer-island gateway are open.',12);void save();}
    hud.boss(world.dim==='end'&&!dragon.defeated?'Ender Dragon':null,dragon.hp/200);
    if(ticks%20!==0||!runs)return;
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
    player.dismount();
    mp?.leavingDim();
    snapshotDimension();ents.clear();particles.clear();books.clear();screens.close();
    if(mp)dimensions[dim]=mp.dimSave(dim,dimensions[dim]?.initialized);
    const w=new World(meta!.seed,dim,generation),saved=dimensions[dim];
    blockEntities.clear();initialized=new Set(saved?.initialized??[]);
    if(saved){w.importEdits(saved.edits);for(const [k,be]of saved.blockEntities)blockEntities.set(k,be);}
    setWorld(w);installRuntime();mp?.hookWorld();portalTicks=0;portalCooldown=100;player.resetMining();player.blocking=false;player.bowCharge=0;
  }
  function useGateway():void{
    if(world.dim!=='end'||!dragon.defeated)return;
    const b=player.body,outer=Math.hypot(b.x,b.z)>500;
    const [tx,ty,tz]=outer?[96.5,75,4.5]:islandLanding(world.gen,1200,0),x=Math.floor(tx),y=Math.floor(ty),z=Math.floor(tz);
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
    world.ensure(Math.floor(x)>>4,Math.floor(z)>>4,dim==='end'||from==='end'?0:2);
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
    if (data?.player) {
      const p = data.player;
      player.body.set(p.pos[0], p.pos[1], p.pos[2]); player.yaw = p.yaw; player.pitch = p.pitch; player.health = p.health; player.hunger = p.hunger; player.saturation = p.saturation; player.air = p.air;
      player.inv = normalizeInventory(p.inv); player.selected = p.selected; player.xpLevel = p.xpLevel ?? 0; player.xpProgress = p.xpProgress ?? 0; player.xpTotal = p.xpTotal ?? 0; if (p.enchantSeed !== undefined) player.enchantSeed = p.enchantSeed; player.spawn = p.spawn as [number, number, number] | null; player.lastSpawn = (p.lastSpawn ?? p.spawn) as [number, number, number] | null; player.lastDeath = p.lastDeath ?? null; player.flying = p.flying;
    } else { const [sx, sz] = w.gen.findSpawn(); player.body.set(sx + 0.5, 200, sz + 0.5); }
    if (!hand) hand = new Hand(r);
    menus.loading('Building terrain', 0);
  }
  /** Join a realm by code: connect, then build the world from what the server keeps. */
  async function joinRealm(code: string): Promise<void> {
    const me = profile();
    menus.loading('Connecting to the realm', 0.1);
    let net: Online;
    try { net = await Online.connect(code, me); } catch (e) { menus.realms(String((e as Error)?.message ?? e).replace(/^Error:\s*/, '')); return; }
    const w = net.welcome, you = w.you;
    if (w.realm.owner !== me.pid) remember(w.realm.id);
    mp = net;
    const dims: Partial<Record<Dim, DimensionSave>> = {};
    for (const d of ['overworld', 'nether', 'end'] as Dim[]) dims[d] = net.dimSave(d);
    const data = {
      generation: w.realm.generation, dimension: you?.dim ?? 'overworld', dimensions: dims, portalLinks: you?.portalLinks ?? {}, dragon: { ...w.dragon },
      ticks: w.ticks, rain: w.raining ? 1 : 0, raining: w.raining, weatherTimer: 1e9, edits: [], blockEntities: [],
      player: you ? { ...you, inv: you.inv as SaveData['player']['inv'], spawn: you.spawn as [number, number, number] | null } : undefined,
    } as unknown as SaveData;
    start({ id: `realm-${w.realm.id}`, name: w.realm.name, seed: w.realm.seed, mode: w.realm.mode, created: 0, played: Date.now() }, data);
    thunder = w.thunder; thunderTimer = 1e9;
    net.attach(game);
  }
  function blastPlayer(x: number, y: number, z: number, power: number): void {
    const b = player.body, d = Math.hypot(b.x - x, b.y + 0.9 - y, b.z - z), R = power * 2;
    if (d < R) { const f = 1 - d / R, kb = f * (1 - Math.min(1, 0.15 * player.armorLevel('blast_protection'))); player.hurt(Math.floor((f * f + f) * 3.5 * power + 1), x, z, 'explosion'); b.vx += ((b.x - x) / (d || 1)) * kb; b.vy += kb * 0.6; b.vz += ((b.z - z) / (d || 1)) * kb; r.fx.z = Math.max(r.fx.z, f); }
  }
  function playerSave(): PlayerSave {
    const b = player.body;
    return { dim: world.dim, pos: [b.x, b.y, b.z], yaw: player.yaw, pitch: player.pitch, health: player.health, hunger: player.hunger, saturation: player.saturation, air: player.air, inv: player.inv as PlayerSave['inv'], selected: player.selected, spawn: player.spawn, lastSpawn: player.lastSpawn, lastDeath: player.lastDeath, flying: player.flying, xpLevel: player.xpLevel, xpProgress: player.xpProgress, xpTotal: player.xpTotal, enchantSeed: player.enchantSeed, portalLinks };
  }
  const wake = (): void => {
    sleeping = 0; sleepEl.style.opacity = '0';
    if (sleepFrom && player.alive) { const b = player.body; b.set(sleepFrom[0], sleepFrom[1], sleepFrom[2]); b.vx = b.vy = b.vz = 0; b.fallDist = 0; }
    sleepFrom = sleepBed = null;
  };
  const game: MpGame = {
    get world() { return world; }, get ents() { return ents; }, get sim() { return sim; }, get player() { return player; },
    blockEntities, get initialized() { return initialized; }, get dragon() { return dragon; }, get sleeping() { return sleeping > 0; },
    r, particles, sound, hud, screens, root,
    clock: (t, rn, th) => { if (Math.abs(t - ticks) > 20) ticks = t; raining = rn; thunder = th; weatherTimer = thunderTimer = 1e9; },
    morning: (t) => { ticks = t; raining = false; if (sleeping > 0) { wake(); player.health = Math.min(20, player.health + 2); hud.actionbar('Good morning'); } },
    blastPlayer, playerSave, site: (from, m) => disasters.heard(from, m), gone: (sid) => disasters.drop(sid),
    closed: (reason) => {
      if (!mp) return;
      mp = null; state = 'title'; paused = false; hud.el.hidden = true; screens.close(); ents?.clear(); books.clear(); particles.clear();
      if (document.pointerLockElement) document.exitPointerLock();
      r.setTarget(0, 0, 0, null, -1); r.fx.set(0, 0.5, 0, 0); setWorld(new World('title-screen')); menus.realms(reason);
    },
    releaseMouse: () => releaseMouse(), lock: () => lock(), command: (t) => command(t),
  };
  // ── Chat commands (/ai) ─────────────────────────────────────────────────────────────────────────
  // Realms have their own chat; single-player gets this one (T, / or Enter).
  const escHtml = (t: string): string => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const chat = (() => {
    const el = document.createElement('div'); el.className = 'bh-chat';
    el.innerHTML = '<div class="log"></div><input maxlength="600" spellcheck="false" autocomplete="off" hidden>';
    const log = el.querySelector<HTMLElement>('.log')!, inp = el.querySelector('input')!, lines: { el: HTMLElement; t: number }[] = [];
    let isOpen = false;
    const close = (): void => { if (!isOpen) return; isOpen = false; inp.blur(); inp.hidden = true; el.classList.remove('open'); for (const l of lines) l.t = performance.now() - 5000; lock(); };
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { const t = inp.value.trim(); close(); if (t && !command(t)) line(t.startsWith('/') ? '<span class="sys">Unknown command. Try /ai build a small oak cabin</span>' : `&lt;${escHtml(profile().name)}&gt; ${escHtml(t)}`); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    const line = (html: string): void => {
      const d = document.createElement('div'); d.innerHTML = html; log.append(d); lines.push({ el: d, t: performance.now() });
      while (lines.length > 60) lines.shift()!.el.remove();
      log.scrollTop = log.scrollHeight;
    };
    return {
      el, line, get open() { return isOpen; },
      show(prefix: string): void { if (isOpen) return; isOpen = true; releaseMouse(); el.classList.add('open'); inp.hidden = false; inp.value = prefix; setTimeout(() => inp.focus(), 0); for (const l of lines) l.el.classList.remove('fade'); },
      fade(): void { for (const l of lines) if (!isOpen && performance.now() - l.t > 10000) l.el.classList.add('fade'); },
    };
  })();
  root.append(chat.el);
  const say = (html: string): void => { if (mp) mp.print(html); else chat.line(html); };
  const builder = new Builder(() => world, (x, y, z, v, k) => { if (v) { particles.blockHit(x + 0.5, y + 0.5, z + 0.5, v, 2, 0.3); if (k % 48 === 0) sound.block(defs[v >> 4].sound, 'place', x, y, z); } });
  let aiBusy = false, aiUndo: Map<string, number> | null = null;
  /** Build a plan in the given frame (also used by tests); returns how many blocks it changes. */
  function aiApply(plan: AiPlan, f: Frame): number {
    const { cells, unknown, clipped } = expand(plan, f);
    aiUndo = new Map([...cells.keys()].map((k) => { const [x, y, z] = k.split(',').map(Number); return [k, world.get(x, y, z)]; }));
    const n = builder.start(cells, f.origin);
    if (plan.say) say(`<span class="ai">[AI] ${escHtml(plan.say)}</span>`);
    if (n) say(`<span class="sys">Building ${n.toLocaleString()} blocks… (/ai undo to take it back)</span>`);
    if (unknown.size) say(`<span class="sys">Skipped unknown blocks: ${escHtml([...unknown].slice(0, 6).join(', '))}</span>`);
    if (clipped) say('<span class="sys">Part of it was out of range and left out.</span>');
    return n;
  }
  function command(t: string): boolean {
    const m = /^\/ai(?:\s+([\s\S]*))?$/i.exec(t.trim());
    if (!m) return false;
    const q = (m[1] ?? '').trim(), low = q.toLowerCase();
    if (!q || low === 'help') { say('<span class="sys">/ai &lt;what to build&gt; — e.g. /ai build a two-storey spruce house with a balcony. Also /ai undo and /ai stop.</span>'); return true; }
    if (low === 'stop') { builder.cancel(); say('<span class="sys">Stopped building.</span>'); return true; }
    if (low === 'undo') { if (!aiUndo) say('<span class="sys">Nothing to undo.</span>'); else { builder.cancel(); const n = builder.start(aiUndo, [Math.floor(player.body.x), 0, Math.floor(player.body.z)]); aiUndo = null; say(`<span class="sys">Undoing the last build (${n.toLocaleString()} blocks).</span>`); } return true; }
    if (aiBusy) { say('<span class="sys">Still working on your last request…</span>'); return true; }
    if (!player?.alive) return true;
    const b = player.body, f = frameFor(world, b.x, b.y, b.z, player.yaw), w0 = world;
    const biome = world.dim === 'overworld' ? BIOMES[world.gen.column(Math.floor(b.x), Math.floor(b.z)).biome] ?? '' : '';
    aiBusy = true; say(`<span class="sys">The AI is planning “${escHtml(q.slice(0, 80))}”…</span>`); mp?.announce(`asked the AI: ${q.slice(0, 120)}`);
    askAi(q, f, world, `Dimension: ${world.dim}${biome ? `, biome: ${biome}` : ''}. Time: ${isNight() ? 'night' : 'day'}.`)
      .then((plan) => { if (world !== w0) return; if (!plan.ops.length && !plan.say) say('<span class="sys">The AI had nothing to build.</span>'); else aiApply(plan, f); })
      .catch((e: unknown) => say(`<span class="sys">AI: ${escHtml(e instanceof Error ? e.message : String(e))}</span>`))
      .finally(() => { aiBusy = false; });
    return true;
  }
  function captureSave(): SaveData {
    const b = player.body;
    snapshotDimension();
    const data: SaveData = {
      generation,dimension:world.dim,dimensions,portalLinks,dragon,
      ticks, rain, raining, weatherTimer, edits: world.exportEdits(), blockEntities: [...blockEntities],
      player: { pos: [b.x, b.y, b.z], yaw: player.yaw, pitch: player.pitch, health: player.health, hunger: player.hunger, saturation: player.saturation, air: player.air, inv: player.inv, selected: player.selected, spawn: player.spawn, lastSpawn: player.lastSpawn, lastDeath: player.lastDeath, flying: player.flying, xpLevel: player.xpLevel, xpProgress: player.xpProgress, xpTotal: player.xpTotal, enchantSeed: player.enchantSeed },
    };
    return data;
  }
  async function save():Promise<void>{
    if(mp){if(state==='playing')mp.savePlayer();return;}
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
  addEventListener('wheel', (e) => { if (active() && settings.wheel) select((player.selected + (e.deltaY > 0 ? 1 : 8)) % 9); }, { passive: true });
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
    if (paused) { if (e.code === 'Escape' && menus.current === 'pause') lock(); else if (e.code === 'Escape' && menus.current === 'to-player') menus.pause(); return; }
    if (e.repeat) return;
    if (e.code === 'Escape') { pause(); return; }
    if (e.code === 'KeyE' && player.alive) { screens.show(player.creative ? 'creative' : 'inventory'); return; }
    if (/^Digit[1-9]$/.test(e.code)) { select(Number(e.code.slice(5)) - 1); return; }
    if (e.code === 'KeyF' && active()) {player.swapHands();return;}
    if (e.code === 'KeyQ' && active()) { player.toss(e.ctrlKey); return; }
    if (mp && (e.code === 'KeyT' || e.code === 'Slash' || e.code === 'Enter')) { e.preventDefault(); mp.openChat(e.code === 'Slash' ? '/' : ''); return; }
    if (!mp && (e.code === 'KeyT' || e.code === 'Slash' || e.code === 'Enter')) { e.preventDefault(); input.keys.clear(); chat.show(e.code === 'Slash' ? '/' : ''); return; }
    if (mp && e.code === 'Tab') { mp.showTab(true); return; }
    input.keys.add(e.code);
  });
  addEventListener('keyup', (e) => {
    input.keys.delete(e.code);
    if (e.code === 'Tab') mp?.showTab(false);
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
    ents.tick();tickProgression();if(!mp||mp.authority)plates.tick({ents,players:mp?mp.net.players():player.alive?[player.body]:[],tick:ticks});mp?.tick(); builder.tick(); if (ticks % 20 === 0) chat.fade();
    for (const [key, be] of blockEntities) {
      if (mp && !mp.ticksBe(key)) continue;
      if (be.type === 'campfire') {
        // Lit: each item cooks for 600 ticks, then pops out cooked. Unlit: progress slips back 2 per tick.
        const [x, y, z] = key.split(',').map(Number), v = world.get(x, y, z);
        if (v >> 4 !== B.campfire) continue;
        be.slots.forEach((s, i) => {
          if (!s) return;
          if (!(v & 4)) { be.times[i] = Math.max(0, be.times[i] - 2); return; }
          if (++be.times[i] >= 600) { const out = CAMPFIRE_COOK[s.id]; be.slots[i] = null; be.times[i] = 0; if (out) ents.drop({ id: out, n: 1 }, x + 0.5, y + 1, z + 0.5, 0, 0.2, 0); }
        });
        continue;
      }
      if (be.type !== 'furnace') continue;
      const [x, y, z] = key.split(',').map(Number), v = world.get(x, y, z);
      if (v >> 4 !== B.furnace) continue;
      const lit = tickFurnace(be);
      if (lit !== !!(v & 4)) world.set(x, y, z, mk(B.furnace, (v & 3) | (lit ? 4 : 0)));
    }
    screens.tick();
    books.tick(world, b.x, b.y, b.z, particles);
    hand?.tick(player.alive ? player.heldShown() : null, player.mineProgress > 0);
    hand?.glint(!!player.held()?.e, !!player.inv[40]?.e);
    // Weather
    if (!mp && --weatherTimer <= 0) { raining = !raining; weatherTimer = raining ? 6000 + Math.random() * 9000 : 14000 + Math.random() * 40000; }
    rain += ((raining ? 1 : 0) - rain) * 0.004;
    if (!mp && --thunderTimer <= 0) { thunder = !thunder; thunderTimer = thunder ? 3600 + Math.random() * 12000 : 12000 + Math.random() * 168000; }
    // Thunderstorms: bolts strike the highest block at random spots around the player.
    if (thundering() && (!mp || mp.authority) && Math.random() < 0.004) {
      const a = Math.random() * Math.PI * 2, d = 8 + Math.random() * 88, x = Math.floor(b.x + Math.cos(a) * d), z = Math.floor(b.z + Math.sin(a) * d);
      if (world.ready(x, z) && !DRY.has(world.gen.column(x, z).biome) && !COLD.has(world.gen.column(x, z).biome)) { let y = H - 2; while (y > 1 && world.get(x, y - 1, z) === 0) y--; ents.add(new Lightning(ents, x + 0.5, y, z + 0.5)); }
    }
    // Severe weather: wind that shoves you about in the open, hail on a bare head, the ground shaking.
    wx = forecast();
    sim.drought = wx?.kind === 'heatwave';
    sim.fixed ??= (x, y, z) => disasters.fixed(x, y, z);
    disasters.tick(wx, wxSched);
    if (!wx) wxSeen = '';
    else {
      if (wxSeen !== wx.kind) { wxSeen = wx.kind; hud.actionbar(disasters.text(wx.kind) ?? WEATHER_TEXT[wx.kind], 6); }
      const k = wx.k, open = world.sky(Math.floor(b.x), Math.floor(Math.min(H - 1, b.y + 1.7)), Math.floor(b.z)) === 15, moved = player.alive && !player.creative && !sleeping;
      /** Somewhere near you: the top block of a random column. */
      const nearby = (r: number): [number, number, number] | null => { const x = Math.floor(b.x + (Math.random() - 0.5) * 2 * r), z = Math.floor(b.z + (Math.random() - 0.5) * 2 * r); if (!world.ready(x, z)) return null; let y = Math.min(H - 2, world.gen.column(x, z).h + 24); while (y > 1 && world.get(x, y, z) === 0) y--; return [x, y, z]; };
      const keep = (x: number, y: number, z: number): boolean => blockEntities.has(`${x},${y},${z}`);
      const flimsy = (id: number): boolean => isLeaves(id) || defs[id].shape === 'cross' || defs[id].shape === 'crop' || id === B.glass || id === B.glass_pane || id === B.snow;
      if (wx.kind === 'hurricane' || wx.kind === 'sandstorm' || wx.kind === 'blizzard') {
        if (open && moved) {
          const push = (wx.kind === 'hurricane' ? 0.045 : 0.022) * k * (0.6 + 0.4 * Math.sin(ticks * 0.07)); b.vx += wx.wind[0] * push; b.vz += wx.wind[1] * push;
          // Flying debris, sand that flays the skin, cold that cuts to the bone.
          if (k > 0.5 && ticks % (wx.kind === 'hurricane' ? 60 : 90) === 0) player.hurt(1, b.x - wx.wind[0], b.z - wx.wind[1], wx.kind === 'blizzard' ? 'freeze' : wx.kind === 'sandstorm' ? 'sandstorm' : 'hurricane');
          if (wx.kind === 'blizzard' && k > 0.5) player.exhaust(0.02);
        }
        if (ticks % 45 === 0) sound.play(wx.kind === 'hurricane' ? 'wind_howl' : 'wind_gust', undefined, undefined, undefined, k * (open ? 1.3 : 0.45), 0.8 + Math.random() * 0.4);
        // A hurricane strips the trees and smashes the windows, and throws down bolts of its own.
        if (wx.kind === 'hurricane' && k > 0.4 && ticks % 2 === 0) for (let i = 0; i < 3; i++) {
          const c = nearby(26); if (!c) continue; const [x, y, z] = c, v = world.get(x, y, z), id = v >> 4;
          if (!flimsy(id) || keep(x, y, z) || world.sky(x, y + 1, z) < 15) continue;
          world.set(x, y, z, 0); particles.chunk(x + 0.5, y + 0.5, z + 0.5, v, wx.wind[0] * 14, 3 + Math.random() * 4, wx.wind[1] * 14, 2, 0.35, 6);
        }
        // Gusts that pick you up off your feet and throw you.
        if (wx.kind === 'hurricane' && open && moved && k > 0.5 && Math.random() < 0.012) { b.vy = 0.9 + Math.random() * 0.5; b.vx += wx.wind[0] * (0.8 + Math.random() * 0.6); b.vz += wx.wind[1] * (0.8 + Math.random() * 0.6); sound.play('wind_howl', undefined, undefined, undefined, 1.2, 1.3); }
        if (wx.kind === 'hurricane' && k > 0.5 && ticks % 5 === 0) for (const m of ents.mobs) if (!m.puppet && Math.random() < 0.02 && world.sky(Math.floor(m.body.x), Math.floor(m.body.y + 1), Math.floor(m.body.z)) === 15) { m.body.vy = 0.9; m.body.vx += wx.wind[0]; m.body.vz += wx.wind[1]; }
        // Roofs, walls and trees torn apart and the pieces flung down the wind.
        if (wx.kind === 'hurricane' && k > 0.5 && ticks % 3 === 0) {
          const c = nearby(30);
          if (c) { const [x, y, z] = c, v = world.get(x, y, z), id = v >> 4; if (weak(id) && !keep(x, y, z) && world.sky(x, y + 1, z) === 15 && id !== B.dirt && id !== B.grass && id !== B.sand && id !== B.gravel && id !== B.coarse_dirt && !flimsy(id)) { world.set(x, y, z, 0); fling(x, y + 1, z, v, wx.wind[0] * (0.9 + Math.random() * 0.6), 0.6 + Math.random() * 0.5, wx.wind[1] * (0.9 + Math.random() * 0.6)); } }
        }
        if (wx.kind === 'hurricane' && k > 0.5 && Math.random() < 0.006) { lightning = 1; setTimeout(() => sound.play('thunder', undefined, undefined, undefined, 0.7), 300 + Math.random() * 1600); }
        if (wx.kind === 'hurricane' && k > 0.5 && Math.random() < 0.012 && (!mp || mp.authority)) { const c = nearby(50); if (c) ents.add(new Lightning(ents, c[0] + 0.5, c[1] + 1, c[2] + 0.5)); }
      } else if (wx.kind === 'hail') {
        if (ticks % 5 === 0) sound.play('hail', undefined, undefined, undefined, k * (open ? 0.9 : 0.3), 0.8 + Math.random() * 0.5);
        // Stones the size of fists: they hurt even through a helmet.
        if (open && moved && k > 0.4 && ticks % (player.inv[EQUIP.helmet] ? 40 : 25) === 0) player.hurt(player.inv[EQUIP.helmet] ? 1 : 2, undefined, undefined, 'hail');
        if (k > 0.4 && ticks % 3 === 0) for (let i = 0; i < 3; i++) {
          const c = nearby(24); if (!c) continue; const [x, y, z] = c, v = world.get(x, y, z), id = v >> 4;
          if (!flimsy(id) || keep(x, y, z) || world.sky(x, y + 1, z) < 15) continue;
          world.set(x, y, z, 0); particles.blockHit(x + 0.5, y + 0.5, z + 0.5, v, 6, 0.5);
        }
      } else if (wx.kind === 'quake') {
        if (ticks % 20 === 0) sound.play('quake', undefined, undefined, undefined, 0.6 + k * 0.9, 0.85 + Math.random() * 0.3);
        if (ticks % 37 === 0) sound.play('rockslide', undefined, undefined, undefined, 0.5 + k * 0.6);
        if (b.onGround && moved) { b.vx += (Math.random() - 0.5) * 0.22 * k; b.vz += (Math.random() - 0.5) * 0.22 * k; if (Math.random() < 0.05 * k) b.vy = 0.3; }
        // Falling rubble.
        if (moved && k > 0.6 && ticks % 50 === 0) player.hurt(1, undefined, undefined, 'quake');
        if (k > 0.3) {
          // Trees and buildings come down…
          for (let i = 0; i < 4; i++) {
            const c = nearby(30); if (!c) continue; const [x, y, z] = c, v = world.get(x, y, z), id = v >> 4;
            if (!weak(id) || keep(x, y, z) || id === B.dirt || id === B.grass || id === B.sand || id === B.gravel || id === B.coarse_dirt) continue;
            world.set(x, y, z, 0);
            if (isLeaves(id) || !fling(x, y, z, v, (Math.random() - 0.5) * 0.4, 0.4, (Math.random() - 0.5) * 0.4)) particles.chunk(x + 0.5, y + 0.5, z + 0.5, v, (Math.random() - 0.5) * 4, 2, (Math.random() - 0.5) * 4, 2, 0.4, 14, true);
          }
          // …and the earth splits open in long, deep fissures.
          if (ticks % 45 === 0) {
            const a = Math.random() * Math.PI * 2, d = 4 + Math.random() * 24, len = 10 + Math.random() * 12, dx = Math.cos(a + 1.6 + Math.random()), dz = Math.sin(a + 1.6 + Math.random());
            const sx = b.x + Math.cos(a) * d - dx * len / 2, sz = b.z + Math.sin(a) * d - dz * len / 2, deep = 5 + Math.floor(Math.random() * 6);
            for (let t = 0; t <= len; t += 0.5) for (let o = -1; o <= (t > 2 && t < len - 2 ? 1 : 0); o++) {
              const x = Math.floor(sx + dx * t - dz * o * 0.7), z = Math.floor(sz + dz * t + dx * o * 0.7); if (!world.ready(x, z)) continue;
              let y = Math.min(H - 2, world.gen.column(x, z).h + 24); while (y > 1 && world.get(x, y, z) === 0) y--;
              const depth = Math.round(deep * Math.sin(Math.PI * t / len)) + 1;
              for (let yy = y; yy > Math.max(5, y - depth); yy--) { const id = world.id(x, yy, z); if (id && id !== B.bedrock && id !== B.water && id !== B.lava && !keep(x, yy, z)) world.set(x, yy, z, 0); }
              if (Math.random() < 0.3) particles.puff(x + 0.5, y + 1, z + 0.5, 0, 2, 0, 1.4, 1.6, 0.5, 0.46, 0.4, 0.6);
            }
            sound.play('rockslide', sx, b.y, sz, 1.6);
          }
        }
      } else if (wx.kind === 'meteors' && k > 0.3 && Math.random() < 0.045 * k) {
        // Meteorites: a streak of fire out of the sky, and a crater where it lands.
        const a = Math.random() * Math.PI * 2, d = 8 + Math.random() * 62, ex = Math.floor(b.x + Math.cos(a) * d), ez = Math.floor(b.z + Math.sin(a) * d);
        if (world.ready(ex, ez)) {
          let ey = H - 2; while (ey > 1 && world.get(ex, ey - 1, ez) === 0) ey--;
          const c = Math.random() * Math.PI * 2;
          falling.push([ex + Math.cos(c) * 70, ey + 110, ez + Math.sin(c) * 70, ex + 0.5, ey, ez + 0.5, ticks, 26 + Math.floor(Math.random() * 10)]);
          sound.play('wind_gust', ex, ey + 30, ez, 1.5, 1.6);
        }
      }
    }
    if (falling.length) falling = falling.filter(([sx, sy, sz, ex, ey, ez, t0, T]) => {
      const u = (ticks - t0) / T;
      if (u < 1) {
        const x = sx + (ex - sx) * u, y = sy + (ey - sy) * u, z = sz + (ez - sz) * u;
        particles.glow(x, y, z, 0, 0, 0, 0.3, 3.2); particles.puff(x, y, z, 0, 0, 0, 2.5, 2.5, 0.25, 0.22, 0.2, 0.7);
        for (let i = 0; i < 3; i++) particles.speck(x, y, z, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, 1, 0.25, 1, 0.6, 0.2, true);
        return true;
      }
      const p = 3.5 + Math.random() * 2.5;
      sim.explode(ex, ey + 0.5, ez, p, false);
      for (let i = 0; i < 7; i++) { const e = Math.random() * Math.PI * 2, m = Math.random(); fling(ex, ey + 1, ez, mk(m < 0.3 ? B.magma_block : m < 0.6 ? B.cobblestone : m < 0.8 ? B.dirt : B.obsidian), Math.cos(e) * (0.4 + Math.random() * 0.5), 0.7 + Math.random() * 0.6, Math.sin(e) * (0.4 + Math.random() * 0.5)); }
      const fx = Math.floor(ex), fz = Math.floor(ez); let fy = ey; while (fy > 2 && world.get(fx, fy - 1, fz) === 0) fy--;
      world.set(fx, fy - 1, fz, mk(B.magma_block)); world.set(fx, fy, fz, mk(Math.random() < 0.5 ? B.obsidian : B.magma_block));
      for (let i = 0; i < 4; i++) { const x = fx + Math.floor((Math.random() - 0.5) * p * 2), z = fz + Math.floor((Math.random() - 0.5) * p * 2); let y = fy + 4; while (y > 2 && world.get(x, y - 1, z) === 0) y--; if (world.get(x, y, z) === 0 && defs[world.id(x, y - 1, z)].solid) world.set(x, y, z, mk(B.fire)); }
      return false;
    });
    // In bed: you stay there.
    if (sleeping > 0 && sleepBed) { b.set(sleepBed[0], sleepBed[1], sleepBed[2]); b.vx = b.vy = b.vz = 0; b.fallDist = 0; }
    // Sleeping: fade out, skip to morning, fade in.
    // Realms: everyone in the Overworld has to sleep; the server calls the morning.
    if (mp && sleeping > 0) {
      if (sleeping < 61) sleeping++;
      if (sleeping % 40 === 0 || sleeping === 61) hud.actionbar('In bed… the night passes once everyone in the Overworld is in bed (Shift to get up)', 2);
      if (player.hurtTime > 0 || !player.alive || input.keys.has('ShiftLeft') || input.keys.has('KeyW')) { wake(); mp.sleep(false); }
    } else if (sleeping > 0 && ++sleeping > 60) { ticks += 24000 - dayTime(); raining = false; weatherTimer = 14000 + Math.random() * 40000; wake(); player.health = Math.min(20, player.health + 2); hud.actionbar('Good morning'); }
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
      } else if (id === B.campfire && v & 4) {
        // Smoke rises in a tall column (taller still over a hay bale: a signal fire); the logs crackle.
        if (Math.random() < 0.5) particles.campfireSmoke(x + 0.5 + (Math.random() - 0.5) * 0.4, y + 0.5, z + 0.5 + (Math.random() - 0.5) * 0.4, world.id(x, y - 1, z) === B.hay_block);
        if (Math.random() < 0.1) sound.play('campfire_crackle', x + 0.5, y + 0.5, z + 0.5, 0.6);
        if (Math.random() < 0.3) particles.flame(x + 0.3 + Math.random() * 0.4, y + 0.4, z + 0.3 + Math.random() * 0.4);
      } else if (id === B.fire && Math.random() < 0.3) { particles.smoke(x + 0.5, y + 0.8, z + 0.5, 1, 0.2, 0.4, 0.4); if (Math.random() < 0.08) sound.play('campfire_crackle', x + 0.5, y + 0.5, z + 0.5, 0.7); }
      else if (id === B.lava && world.get(x, y + 1, z) === 0 && Math.random() < 0.08) { particles.flame(x + Math.random(), y + 1, z + Math.random()); particles.smoke(x + 0.5, y + 1, z + 0.5, 1, 0.2); }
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
        if (!pendingSave?.player) { const x = Math.floor(b.x), z = Math.floor(b.z); b.set(x + 0.5, topSolid(x, z), z + 0.5); }
        state = 'playing'; hud.el.hidden = false; hud.hotbar(player.inv, player.selected); r.fx.set(0, 0.5, 0, 0);
        lock();
        hud.actionbar(mp ? `Welcome to ${meta!.name}` : pendingSave ? `Welcome back to ${meta!.name}` : player.creative ? 'Creative mode: double-tap Space to fly, E for blocks' : 'Punch a tree to get started. E opens your inventory', 6);
        if (pendingSave === undefined || mp) void save();
      }
      r.setEnvironment(0.2, 0, 0, 0, null, 0, dt); cam.position.set(b.x, 90, b.z); r.render();
      return;
    }
    if (!paused) { acc += dt; let n = 0; while (acc >= 0.05 && n++ < 5) { tick(); acc -= 0.05; } if (acc > 0.25) acc = 0; }
    // A boat turns its rider with it (smoothly, every frame).
    if (!paused && player.vehicle?.kind === 'boat') player.yaw += player.vehicle.spin * dt * 20;
    const a = paused ? 1 : acc / 0.05;

    // Camera
    const [ex, ey, ez] = player.eyePos(a);
    cam.position.set(ex, ey, ez); cam.rotation.set(player.pitch, player.yaw, 0);
    // How much of the weather reaches you (none of the dust or fog follows you down a mine).
    exposure += (world.sky(Math.floor(ex), Math.floor(Math.min(H - 1, ey)), Math.floor(ez)) / 15 - exposure) * Math.min(1, dt * 2);
    const walk = player.pWalk + (player.walk - player.pWalk) * a, bob = settings.bobbing ? player.pBob + (player.bob - player.pBob) * a : 0;
    const bx = Math.sin(walk * Math.PI) * bob * 0.5, by = -Math.abs(Math.cos(walk * Math.PI) * bob);
    cam.translateX(bx); cam.translateY(by);
    cam.rotateZ(Math.sin(walk * Math.PI) * bob * 0.05); cam.rotateX(Math.abs(Math.cos(walk * Math.PI - 0.2) * bob) * 0.08);
    if (player.hurtTime > 0) { const h = (player.hurtTime - a) / 10; cam.rotateZ(Math.sin(h * h * h * h * Math.PI) * 0.24); }
    if (!player.alive) cam.rotateZ(0.5);
    // An earthquake shakes the view hard; a hurricane buffets it.
    if (wx && !paused) {
      const sh = (wx.kind === 'quake' ? 0.1 * wx.k : wx.kind === 'hurricane' ? 0.012 * wx.k * exposure : 0) + disasters.shake;
      if (sh) { cam.position.x += Math.sin(now * 0.047) * sh; cam.position.y += Math.sin(now * 0.061 + 1) * sh * 0.7; cam.position.z += Math.sin(now * 0.053 + 2) * sh; cam.rotateZ(Math.sin(now * 0.039) * sh * 0.25); }
    }
    const eyeBlock = world.at(ex, ey, ez) >> 4, under = isWaterlike(eyeBlock) ? 1 : eyeBlock === B.lava ? 2 : 0;
    let surface = Math.floor(ey);
    if (under === 1) while (surface < H && isWaterlike(world.id(Math.floor(ex), surface, Math.floor(ez)))) surface++;
    U.uWaterSurface.value = surface - 1 / 9;
    const swim = player.pSwim + (player.swim - player.pSwim) * a;
    const swimPhase = walk * 9;
    cam.rotateZ(Math.sin(swimPhase) * 0.025 * swim);
    const fov = settings.fov * (under === 1 ? 60 / 70 : 1) * player.fovMod;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 12); cam.updateProjectionMatrix(); }
    sound.listener(ex, ey, ez, player.yaw);

    // Environment
    const col = world.chunk(Math.floor(ex) >> 4, Math.floor(ez) >> 4), ci = (Math.floor(ez) & 15) * 16 + (Math.floor(ex) & 15);
    if (under === 1 && col) underCol.setRGB(col.tint[ci * 9 + 6] / 255, col.tint[ci * 9 + 7] / 255, col.tint[ci * 9 + 8] / 255, T.SRGBColorSpace).multiplyScalar(0.12 + r.dayLight * 0.55);
    else if (under === 2) underCol.setRGB(2.4, 0.5, 0.06);
    const heldDef = player.held() ? items[player.held()!.id] : null, offDef=player.inv[40]?items[player.inv[40]!.id]:null, offLight=offDef?.block!==undefined?defs[offDef.block].emit:0, heldLight = Math.max(offLight, heldDef?.block !== undefined ? defs[heldDef.block].emit : heldDef?.id === 'lava_bucket' ? 15 : 0);
    const biome = col ? col.biome[ci] : 0;
    // Rain as the sky has it — plus a hurricane's or a hailstorm's own downpour.
    const wet = Math.max(settings.wxRain ? (world.dim==='overworld'?rain:0) * (DRY.has(biome) ? 0 : 1) : 0, wx?.kind === 'hurricane' || wx?.kind === 'acid' || wx?.kind === 'lightning' ? wx.k : wx?.kind === 'tornado' ? wx.k * 0.7 : wx?.kind === 'flood' ? wx.k * 0.3 : wx?.kind === 'hail' ? wx.k * 0.45 : 0);
    r.setEnvironment((dayTime() + (paused ? 0 : a)) / 24000, Math.floor(ticks / 24000), wet, under, under ? underCol : null, heldLight, dt, world.dim, BIOMES[biome]);
    if (wx) {
      // The storm's own air: its colour over the sky and the distance, thicker fog, a dimmer sun.
      if (wx.kind === 'eclipse' || wx.kind === 'bloodmoon') r.skyEvent(wx.kind, wx.k);
      const look = WEATHER_LOOK[wx.kind], s = wx.k * (wx.kind === 'quake' || wx.kind === 'bloodmoon' ? 1 : exposure) * (LOCATED.has(wx.kind) ? disasters.near : 1), light = wx.kind === 'bloodmoon' ? 0.5 : 0.1 + r.dayLight * 0.9;
      if (look.fog > 0) {
        tmp.setRGB(look.tint[0] * light, look.tint[1] * light, look.tint[2] * light);
        U.uHorizon.value.lerp(tmp, Math.min(1, s * 0.92)); U.uZenith.value.lerp(tmp, Math.min(1, s * 0.85));
        U.uFog.value.z += look.fog * s; U.uSunCol.value.multiplyScalar(Math.max(0, 1 - Math.min(1, s) * (wx.kind === 'heatwave' || wx.kind === 'bloodmoon' ? look.dim : 0.4 + look.dim))); U.uAmbient.value.multiplyScalar(1 - look.dim * s * 0.6); U.uStars.value *= 1 - s;
      }
    }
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
    ents.render(a); books.render(a, world); mp?.render(a); disasters.render(a, wx);
    if (!paused) {
      particles.update(dt, world);
      if (wx?.kind === 'hurricane') particles.slantRain(world, ex, ey, ez, wx.wind[0], wx.wind[1], wx.k, dt);
      else if (wet > 0.02) particles.weather(world, ex, ey, ez, wet, wx?.kind !== 'acid' && (COLD.has(biome) || ey > 100), dt, wx?.kind === 'acid' ? [0.62, 1, 0.35] : undefined);
      if (wx?.kind === 'sandstorm') particles.blown(world, ex, ey, ez, wx.wind[0], wx.wind[1], wx.k, dt, [0.86, 0.68, 0.42], false);
      else if (wx?.kind === 'blizzard') { particles.blown(world, ex, ey, ez, wx.wind[0], wx.wind[1], wx.k, dt, [1, 1, 1], true); particles.blown(world, ex, ey, ez, wx.wind[0], wx.wind[1], wx.k * 0.35, dt, [0.95, 0.97, 1], false); }
      else if (wx?.kind === 'hail') particles.hail(world, ex, ey, ez, wx.k, dt);
      else if (wx?.kind === 'quake') particles.quakeDust(world, b.x, b.y, b.z, wx.k, dt);
      else if (wx?.kind === 'meteors' && Math.random() < dt * 1.5 * wx.k) particles.meteor(ex, ey, ez);
    }
    if (hand) {
      hand.root.visible = player.alive && !hudHidden;
      const sw = player.swinging ? player.pSwing + ((player.swing < player.pSwing ? 1 : player.swing) - player.pSwing) * a : 0;
      lagYaw += (player.yaw - lagYaw) * Math.min(1, dt * 14); lagPitch += (player.pitch - lagPitch) * Math.min(1, dt * 14);
      const fx = Math.floor(ex), fy = Math.floor(ey), fz = Math.floor(ez);
      { const hs = player.heldShown(); hand.pose = !player.alive ? '' : hs === 'trident' && player.bowCharge > 0 ? 'trident' : hs?.startsWith('crossbow_pulling') ? 'crossbow' : hs === 'crossbow_arrow' ? 'aim' : ''; hand.poseT = hand.pose === 'crossbow' ? player.bowCharge / Math.max(1, crossbowChargeTicks(levelOf(player.held(), 'quick_charge'))) : player.bowCharge / 10; }
      hand.update(cam, sw, player.eat / 32, bx * 0.6, by * 0.6, (player.yaw - lagYaw) * 3, (player.pitch - lagPitch) * 3, world.sky(fx, fy, fz) / 15, Math.max(world.blockLight(fx, fy, fz), heldLight) / 15, now / 1000, swim, swimPhase, player.swinging || input.left || input.right || player.blocking || player.eat > 0 || player.bowCharge > 0, player.heldShown());
      hand.equipment(player.inv[40]?.id??null,player.blocking,player.heldId()==='shield',world.sky(fx,fy,fz)/15,Math.max(world.blockLight(fx,fy,fz),heldLight)/15);
    }

    // HUD
    hud.el.style.visibility = hudHidden ? 'hidden' : '';
    hud.xp(player.xpLevel, player.xpProgress, player.creative);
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
    get state() { return state; }, get player() { return player; }, get world() { return world; }, get ents() { return ents; }, get sim() { return sim; }, r, menus, screens, input, settings, hud, particles, books,
    start: (seed = 'test', mode: 'survival' | 'creative' = 'creative') => start({ id: 'autotest', name: 'Test', seed, mode, created: 0, played: 0 }, undefined),
    setTime: (t: number) => { ticks = t; }, setRain: (v: boolean) => { raining = v; rain = v ? 1 : 0; weatherTimer = 1e9; }, tick, isNight,
    setWeather: (k: WeatherKind | null) => { wxForce = k; wxForceAt = ticks; }, disasters, get weather() { return wx; }, wake,
    setThunder: (v: boolean) => { thunder = v; thunderTimer = 1e9; }, get thundering() { return thundering(); }, strike: (x: number, y: number, z: number) => ents.add(new Lightning(ents, x, y, z)),
    spawnMob: (kind: Mob['kind'], x: number, y: number, z: number) => ents.add(new Mob(ents.h, kind, x, y, z)),
    command, aiBuild: (plan: AiPlan) => aiApply(plan, frameFor(world, player.body.x, player.body.y, player.body.z, player.yaw)), get aiBuilding() { return builder.busy; },
    unpause: () => { paused = false; menus.hide(); }, get paused() { return paused; }, travel, snapshotDimension, get dimensions(){snapshotDimension();return dimensions;}, get dragon(){return dragon;}, captureSave, restore:(data:SaveData)=>start(meta!,data), mk, B, defs, joinRealm, get mp() { return mp; }, blockEntities,
  } });
}
