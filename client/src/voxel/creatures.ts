/**
 * Behaviour for animals and villagers on top of the base Mob: breeding and babies, taming and pets,
 * riding, shearing/milking, hunting and fleeing, flying and swimming movement, villager jobs,
 * restocking and levelling, and the right-click interactions. Rules and numbers live in animals.ts.
 */
import * as T from 'three';
import { move, travel } from './physics';
import { B, defs, mk, byKey, type Stack } from './blocks';
import { items } from './items';
import type { Mob, EntityHost, MobKind } from './entities';
import {
  ANIMAL_STATS, ANIMAL_MELEE, BREED_FOOD, TEMPT, LOVE_TICKS, BREED_COOLDOWN, BABY_AGE, feedBaby, breedXp, offspring, TAME, mountTames, HORSE_FOOD, WOLF_FOOD,
  rollHorse, breedHorse, DONKEY_STATS, rideSpeed, HORSE_ARMOR, sheepColor, lambColor, shearCount, woolId, rabbitVariant, wolfVariant, CAT_VARIANTS, HORSE_COLORS,
  LLAMA_COLORS, AXOLOTL_VARIANTS, axolotlBaby, frogVariant, pandaGene, PARROT_VARIANTS, TROPICAL_VARIANTS, WATER_MOBS, AMPHIBIOUS, FLYERS, NEUTRAL, WORKSTATIONS,
  levelFor, levelOffers, traderOffers, restock, DYE_COLORS, type HorseStats, type Offer,
} from './animals';
import { SEA, H, type World } from './world';

const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
const wrap = (a: number): number => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const d2 = (a: Mob, x: number, z: number): number => Math.hypot(a.body.x - x, a.body.z - z);
type Make = (h: EntityHost, kind: MobKind, x: number, y: number, z: number) => Mob;
let make: Make;
/** entities.ts registers the Mob constructor (creatures.ts only imports its type, avoiding a cycle). */
export const setMobFactory = (f: Make): void => { make = f; };

export interface Steer { x: number; z: number; speed: number; y?: number; attack?: Mob; stay?: boolean; away?: boolean }
const ZOMBIES = new Set(['zombie', 'husk', 'drowned', 'zombie_villager']);
const VILLAGER_THREATS = new Set(['zombie', 'husk', 'drowned', 'zombie_villager', 'pillager', 'vindicator', 'evoker', 'witch']);
const PETS = new Set(['wolf', 'cat', 'parrot']);
const HORSES = new Set(['horse', 'donkey', 'mule']);
const TAMEABLE_MOUNTS = new Set(['horse', 'donkey', 'mule', 'llama', 'trader_llama']);
const LEASHABLE = (m: Mob): boolean => !m.stats.hostile && m.kind !== 'boat' && m.kind !== 'villager' && m.kind !== 'wandering_trader' && m.kind !== 'bat' && !WATER_MOBS.has(m.kind) && m.kind !== 'cod' && m.kind !== 'salmon';
const BREEDS_TAMED = new Set(['wolf', 'cat', 'horse', 'donkey', 'llama', 'trader_llama']);
const FISHLIKE = new Set(['squid', 'dolphin', 'pufferfish', 'tropical_fish', 'tadpole']);
export const isFishlike = (k: string): boolean => FISHLIKE.has(k);
export const isCreature = (k: string): boolean => k in ANIMAL_STATS || ['pig', 'cow', 'sheep', 'chicken', 'villager'].includes(k);
/** Rider seat height above the mount's feet. */
const SEAT: Record<string, number> = { boat: -0.35, horse: 0.95, donkey: 0.8, mule: 0.85, pig: 0.55, camel: 1.75, llama: 1.05, trader_llama: 1.05 };

// ── Spawning setup ─────────────────────────────────────────────────────────────────────────────
/** Pick a variant and per-kind state for a freshly spawned (not bred) mob. */
export function initCreature(m: Mob, h: EntityHost): void {
  const biome = h.world.dim === 'overworld' && h.world.ready(m.body.x, m.body.z) ? h.world.gen.biomeName(Math.floor(m.body.x), Math.floor(m.body.z)) : 'Plains';
  const pick = <T>(l: readonly T[]): T => l[Math.floor(Math.random() * l.length)];
  switch (m.kind) {
    case 'sheep': m.variant = sheepColor(); break;
    case 'rabbit': m.variant = rabbitVariant(biome); break;
    case 'wolf': m.variant = wolfVariant(biome); break;
    case 'cat': m.variant = pick(CAT_VARIANTS.filter((v) => v !== 'all_black')); break;
    case 'fox': m.variant = /Snowy/.test(biome) ? 'snow' : 'red'; break;
    case 'parrot': m.variant = pick(PARROT_VARIANTS); break;
    case 'horse': m.variant = pick(HORSE_COLORS); m.horse = rollHorse(); break;
    case 'donkey': case 'mule': m.horse = { ...DONKEY_STATS, hp: 15 + Math.floor(Math.random() * 8) + Math.floor(Math.random() * 9) }; break;
    case 'llama': case 'trader_llama': m.variant = pick(LLAMA_COLORS); m.horse = { hp: 15 + Math.floor(Math.random() * 16), speed: 0.175, jump: 0.5 }; break;
    case 'axolotl': m.variant = pick(AXOLOTL_VARIANTS.filter((v) => v !== 'blue')); break;
    case 'frog': m.variant = frogVariant(biome); break;
    case 'panda': m.variant = pandaGene(); break;
    case 'tropical_fish': m.variant = pick(TROPICAL_VARIANTS); break;
    case 'slime': m.setSize(h, [1, 2, 4][Math.floor(Math.random() * 3)]); break;
    case 'wandering_trader': m.offers = traderOffers(Math.random, (id) => !!items[id]); m.lifeT = 48000; break;
    case 'chicken': m.eggT = 6000 + Math.floor(Math.random() * 6000); break;
    case 'armadillo': m.eggT = 6000 + Math.floor(Math.random() * 6000); break;
  }
  if (m.horse) { m.hp = m.horse.hp; }
  // Some spawns start as babies (5% of zombies, groups of passive animals).
  if (['zombie', 'husk', 'zombie_villager'].includes(m.kind) && Math.random() < 0.05) m.setGrow(h, BABY_AGE);
  if (m.kind === 'villager' && Math.random() < 0.08) m.prof = 'nitwit';
  m.rebuild(h);
}
export const maxHp = (m: Mob): number => m.horse?.hp ?? (m.kind === 'wolf' && m.tamed ? 40 : m.kind === 'slime' ? m.size * m.size : m.stats.hp);

// ── Brain ──────────────────────────────────────────────────────────────────────────────────────
function nearest(m: Mob, h: EntityHost, r: number, ok: (o: Mob) => boolean): Mob | null {
  let best: Mob | null = null, bd = r;
  for (const o of h.mobs?.() ?? []) { if (o === m || o.deathTime > 0 || o.dead || !ok(o)) continue; const d = Math.hypot(o.body.x - m.body.x, o.body.y - m.body.y, o.body.z - m.body.z); if (d < bd) { bd = d; best = o; } }
  return best;
}
const flee = (m: Mob, x: number, z: number, speed = 1.6): Steer => { const dx = m.body.x - x, dz = m.body.z - z, l = Math.hypot(dx, dz) || 1; return { x: m.body.x + dx / l * 6, z: m.body.z + dz / l * 6, speed, away: true }; };
const PREY: Record<string, (o: Mob) => boolean> = {
  wolf: (o) => !o.tamed && (o.kind === 'sheep' || o.kind === 'rabbit' || o.kind === 'fox') || o.kind === 'skeleton' || o.kind === 'stray' || (o.kind === 'turtle' && o.grow < 0),
  fox: (o) => o.kind === 'chicken' || o.kind === 'rabbit' || (o.kind === 'turtle' && o.grow < 0) || o.kind === 'cod' || o.kind === 'salmon' || o.kind === 'tropical_fish',
  cat: (o) => o.kind === 'rabbit' || (o.kind === 'turtle' && o.grow < 0), ocelot: (o) => o.kind === 'chicken' || (o.kind === 'turtle' && o.grow < 0),
  axolotl: (o) => ['cod', 'salmon', 'tropical_fish', 'pufferfish', 'squid', 'tadpole', 'drowned', 'guardian'].includes(o.kind) && o.body.inWater,
  polar_bear: () => false,
};
/** Steering for the current tick, or null to fall back to the base wander/tempt/chase logic. */
export function brain(m: Mob, h: EntityHost, chase: boolean): Steer | null {
  const b = m.body, p = h.player, pd = d2(m, p.body.x, p.body.z), baby = m.grow < 0;
  // Fleeing comes first.
  if (m.kind === 'creeper') { const c = nearest(m, h, 6, (o) => o.kind === 'cat' || o.kind === 'ocelot'); if (c) { m.fuse = 0; return flee(m, c.body.x, c.body.z, 1.4); } return null; }
  if (m.kind === 'skeleton' || m.kind === 'stray') { const wf = nearest(m, h, 6, (o) => o.kind === 'wolf'); if (wf) return flee(m, wf.body.x, wf.body.z, 1.4); return null; }
  if (ZOMBIES.has(m.kind)) {
    // Zombies go for villagers (and baby turtles) when those are closer than the player.
    if (m.target && (m.target.dead || m.target.deathTime > 0 || d2(m, m.target.body.x, m.target.body.z) > 24)) m.target = null;
    if (!m.target && m.age % 20 === 0 && (h.isNight() || m.kind !== 'drowned')) m.target = nearest(m, h, 16, (o) => o.kind === 'villager' || o.kind === 'wandering_trader' || (o.kind === 'turtle' && o.grow < 0));
    if (m.target && (!chase || d2(m, m.target.body.x, m.target.body.z) < pd)) return { x: m.target.body.x, z: m.target.body.z, speed: 1, attack: m.target };
    return null;
  }
  if (m.stats.hostile && m.kind !== 'slime') return null;
  if (m.sitting) return { x: b.x, z: b.z, speed: 0, stay: true };
  if (m.leash === 'player' && pd > 5) return { x: p.body.x, z: p.body.z, speed: 1.5 };
  if (Array.isArray(m.leash) && d2(m, m.leash[0] + 0.5, m.leash[2] + 0.5) > 3.5) return { x: m.leash[0] + 0.5, z: m.leash[2] + 0.5, speed: 1.3 };
  if (m.kind === 'armadillo' && m.rolled > 0) return { x: b.x, z: b.z, speed: 0, stay: true };
  if (m.kind === 'fox' && m.sleepy && !chase) return { x: b.x, z: b.z, speed: 0, stay: true };
  const sneaking = !!p.sneaking;
  if (m.kind === 'rabbit' && pd < 8 && !TEMPT.rabbit.includes(p.heldId() ?? '')) return flee(m, p.body.x, p.body.z, 2.2);
  if (m.kind === 'fox' && !m.trusting && pd < 16 && !sneaking && p.alive) return flee(m, p.body.x, p.body.z, 1.6);
  if ((m.kind === 'ocelot' && !m.trusting || m.kind === 'cat' && !m.tamed) && pd < 7 && !sneaking && !TEMPT[m.kind].includes(p.heldId() ?? '')) return flee(m, p.body.x, p.body.z, m.kind === 'ocelot' ? 2 : 1.4);
  if (m.kind === 'villager' || m.kind === 'wandering_trader') { const z = nearest(m, h, 8, (o) => VILLAGER_THREATS.has(o.kind)); if (z) return flee(m, z.body.x, z.body.z, 1.6); }
  if (['rabbit', 'fox', 'sheep', 'chicken', 'turtle', 'llama'].includes(m.kind) && !m.tamed) { const wf = nearest(m, h, 8, (o) => o.kind === 'wolf' && !o.tamed); if (wf && (m.kind !== 'llama')) return flee(m, wf.body.x, wf.body.z, 1.5); }
  if (m.kind === 'wolf' && !m.tamed) { const l = nearest(m, h, 8, (o) => o.kind === 'llama' || o.kind === 'trader_llama'); if (l) return flee(m, l.body.x, l.body.z, 1.5); }
  // Mob-vs-mob attacks.
  if (m.target && (m.target.dead || m.target.deathTime > 0 || d2(m, m.target.body.x, m.target.body.z) > 20)) m.target = null;
  if (!m.target && !baby && m.age % 40 === 0 && PREY[m.kind] && !(m.kind === 'cat' && m.tamed) && Math.random() < (m.kind === 'wolf' && m.tamed ? 1 : 0.3)) {
    const prey = PREY[m.kind];
    m.target = nearest(m, h, 12, (o) => prey(o) && !(m.tamed && !o.stats.hostile));
    if (m.kind === 'fox' && !h.isNight()) m.target = null;
  }
  if (m.target) return { x: m.target.body.x, z: m.target.body.z, speed: m.kind === 'ocelot' || m.kind === 'cat' ? 1.6 : 1.3, attack: m.target };
  // Polar bear mothers protect their cubs.
  if (m.kind === 'polar_bear' && !baby && p.alive && !p.creative && pd < 8 && nearest(m, h, 8, (o) => o.kind === 'polar_bear' && o.grow < 0)) m.anger = Math.max(m.anger, 100);
  // Love mode: walk to a partner.
  if (m.love > 0 && !baby) {
    const mate = nearest(m, h, 8, (o) => o.love > 0 && o.grow >= 0 && offspring(m.kind, o.kind) !== null && o.kind !== 'mule');
    if (mate) {
      if (d2(m, mate.body.x, mate.body.z) < 1.6 + b.w) { if (++m.loveT >= 60 && mate.loveT >= 60) breed(m, mate, h); return { x: b.x, z: b.z, speed: 0, stay: true }; }
      return { x: mate.body.x, z: mate.body.z, speed: 1 };
    }
  }
  // Trader llamas trail their wandering trader.
  if (m.kind === 'trader_llama' && !m.tamed) { const t = nearest(m, h, 24, (o) => o.kind === 'wandering_trader'); if (t && d2(m, t.body.x, t.body.z) > 4) return { x: t.body.x, z: t.body.z, speed: 1.3 }; }
  // Pets follow and teleport to their owner.
  if (m.tamed && PETS.has(m.kind) && p.alive) {
    if (pd > 12 && !m.sitting) { const ox = p.body.x + rnd(-2, 2), oz = p.body.z + rnd(-2, 2); b.set(ox, p.body.y, oz); }
    else if (pd > 6) return { x: p.body.x, z: p.body.z, speed: m.kind === 'wolf' ? 1.6 : 1.3 };
  }
  // Babies stay near a parent.
  if (baby && !m.stats.hostile) { const mom = nearest(m, h, 16, (o) => o.kind === m.kind && o.grow >= 0); if (mom && d2(m, mom.body.x, mom.body.z) > 3) return { x: mom.body.x, z: mom.body.z, speed: 1.2 }; }
  // Villagers work at their job site during the day.
  if (m.kind === 'villager' && m.job && !h.isNight() && (m.walkJob || Math.random() < 0.004)) {
    m.walkJob = true; if (d2(m, m.job[0] + 0.5, m.job[2] + 0.5) < 1.6) { m.walkJob = false; m.workT = 60; m.headYaw = 0; }
    else return { x: m.job[0] + 0.5, z: m.job[2] + 0.5, speed: 1 };
  }
  if (m.kind === 'villager' && m.workT > 0) { m.workT--; return { x: b.x, z: b.z, speed: 0, stay: true }; }
  // Tempting (lists of items replace the base single-item tempt).
  const held = p.heldId(), tempt = TEMPT[m.kind] ?? (m.kind === 'pig' ? ['carrot', 'potato', 'beetroot', 'carrot_on_a_stick'] : null);
  if (tempt && held && tempt.includes(held) && pd < 10 && p.alive && !m.rider) return { x: p.body.x, z: p.body.z, speed: pd > 2.5 ? 1.2 : 0, stay: pd <= 2.5 };
  return null;
}

function breed(a: Mob, b: Mob, h: EntityHost): void {
  const kind = offspring(a.kind, b.kind) as MobKind | null;
  a.love = b.love = 0; a.loveT = b.loveT = 0; a.breedCd = b.breedCd = BREED_COOLDOWN;
  if (!kind) return;
  const x = (a.body.x + b.body.x) / 2, z = (a.body.z + b.body.z) / 2, y = Math.max(a.body.y, b.body.y);
  const n = kind === 'turtle' ? 1 + Math.floor(Math.random() * 4) : kind === 'frog' ? 2 + Math.floor(Math.random() * 4) : 1;
  for (let i = 0; i < n; i++) {
    // Frogs lay frogspawn that hatches into tadpoles; turtles' eggs hatch into hatchlings.
    const baby = make(h, kind === 'frog' ? 'tadpole' : kind, x + rnd(-0.3, 0.3), y, z + rnd(-0.3, 0.3));
    if (kind !== 'frog') baby.setGrow(h, BABY_AGE);
    if (a.kind === 'sheep') baby.variant = lambColor(a.variant ?? 'white', b.variant ?? 'white');
    else if (kind === 'axolotl') baby.variant = axolotlBaby(a.variant ?? 'lucy', b.variant ?? 'lucy');
    else if (kind === 'mule') baby.variant = undefined;
    else if (kind === 'frog') baby.variant = undefined;
    else if (a.variant || b.variant) baby.variant = Math.random() < 0.5 ? a.variant : b.variant;
    if (a.horse && b.horse) { baby.horse = kind === 'horse' ? breedHorse(a.horse, b.horse) : { ...a.horse }; baby.hp = baby.horse.hp; }
    // Pets bred by the player are born tame; foxes bred by the player trust them.
    if (a.tamed && b.tamed && PETS.has(kind)) baby.tamed = true;
    if (kind === 'fox' || kind === 'ocelot') baby.trusting = true;
    baby.rebuild(h); h.spawn?.(baby);
  }
  h.particles.hearts(x, y + 0.8, z, 7); h.xp?.(x, y + 0.5, z, breedXp());
  h.sound.play(a.kind === 'villager' ? 'villager_yes' : 'pop', x, y, z, 0.6);
}

// ── Per-tick extras ────────────────────────────────────────────────────────────────────────────
export function tickExtras(m: Mob, h: EntityHost): void {
  const b = m.body, w = h.world;
  if (m.grow < 0) { m.grow++; if (m.grow === 0) grewUp(m, h); }
  else if (m.grow > 0) m.grow--;
  if (m.love > 0) { m.love--; if (m.age % 10 === 0) h.particles.hearts(b.x, b.y + b.h + 0.2, b.z, 1); }
  else m.loveT = 0;
  if (m.breedCd > 0) m.breedCd--;
  if (m.age % 200 === 0 && m.hp < maxHp(m) && (m.tamed || m.kind === 'villager')) m.hp = Math.min(maxHp(m), m.hp + 1);
  // Chickens lay an egg every 5–10 minutes; armadillos shed a scute.
  if ((m.kind === 'chicken' || m.kind === 'armadillo') && m.grow >= 0 && --m.eggT <= 0) {
    m.eggT = 6000 + Math.floor(Math.random() * 6000);
    h.sim.hooks.drop(Math.floor(b.x), Math.floor(b.y), Math.floor(b.z), { id: m.kind === 'chicken' ? 'egg' : 'armadillo_scute', n: 1 });
    h.sound.play(m.kind === 'chicken' ? 'chicken_egg' : 'pop', b.x, b.y, b.z, 0.6);
  }
  // Sheep graze: grass under them turns to dirt and the wool grows back (babies grow faster).
  if (m.kind === 'sheep' && m.eat === 0 && Math.random() < (m.grow < 0 ? 1 / 50 : 1 / 1000)) {
    const x = Math.floor(b.x), y = Math.floor(b.y), z = Math.floor(b.z);
    if (w.id(x, y, z) === B.tall_grass || w.id(x, y - 1, z) === B.grass) m.eat = 40;
  }
  if (m.eat > 0 && --m.eat === 4) {
    const x = Math.floor(b.x), y = Math.floor(b.y), z = Math.floor(b.z);
    if (w.id(x, y, z) === B.tall_grass) { h.particles.blockBreak(x, y, z, w.get(x, y, z)); w.set(x, y, z, 0); }
    else if (w.id(x, y - 1, z) === B.grass) { h.particles.blockBreak(x, y - 1, z, w.get(x, y - 1, z)); w.set(x, y - 1, z, mk(B.dirt)); }
    if (m.sheared) { m.sheared = false; m.rebuild(h); }
    if (m.grow < 0) m.grow = feedBaby(m.grow);
  }
  // Armadillos roll up when threatened and peek out again after a while.
  if (m.kind === 'armadillo') {
    const p = h.player, sprinting = !!p.sprinting, close = Math.hypot(p.body.x - b.x, p.body.z - b.z) < 7;
    const threat = (close && (sprinting || p.body.vy < -0.3) && !p.creative) || nearest(m, h, 7, (o) => ZOMBIES.has(o.kind) || o.kind === 'skeleton' || o.kind === 'spider');
    if (threat) m.rolled = 80; else if (m.rolled > 0) m.rolled--;
  }
  // Foxes sleep through the day in shade.
  if (m.kind === 'fox' && m.age % 40 === 0) m.sleepy = !h.isNight() && !m.target && m.panic === 0 && w.sky(Math.floor(b.x), Math.floor(b.y + 1), Math.floor(b.z)) < 15 && Math.random() < 0.9;
  // Bees that stung lose their stinger and die about a minute later; wandering traders leave after 40 minutes.
  if (m.lifeT > 0 && --m.lifeT === 0) { m.dead = true; h.particles.poof(b.x, b.y, b.z, b.w, b.h); }
  // Villagers: pick up a job, level up after trading, restock at their workstation.
  if (m.kind === 'villager') tickVillager(m, h);
  // Leashes: pull the mob in, snap past 10 blocks.
  if (m.leash) {
    const lx = m.leash === 'player' ? h.player.body.x : m.leash[0] + 0.5, ly = m.leash === 'player' ? h.player.body.y + 1 : m.leash[1] + 0.5, lz = m.leash === 'player' ? h.player.body.z : m.leash[2] + 0.5;
    const dx = lx - b.x, dy = ly - b.y, dz = lz - b.z, d = Math.hypot(dx, dy, dz);
    if (Array.isArray(m.leash) && !defs[w.id(m.leash[0], m.leash[1], m.leash[2])].key.endsWith('fence')) { unleash(m, h); }
    else if (d > 10) unleash(m, h);
    else if (d > 6) { const k = (d - 6) * 0.04; b.vx += dx / d * k; b.vy += dy / d * k * 0.5; b.vz += dz / d * k; }
  }
  // Water mobs out of water dry out (axolotls survive five minutes, dolphins two).
  if ((AMPHIBIOUS.has(m.kind) && m.kind === 'axolotl') || m.kind === 'dolphin') {
    if (b.inWater || h.rainAt?.(b.x, b.y + 1, b.z)) m.dry = 0;
    else if (++m.dry > (m.kind === 'axolotl' ? 6000 : 2400) && m.age % 20 === 0) m.hurt(h, 1, b.x, b.z, 0);
  }
  if (m.kind === 'turtle' && m.grow >= 0 && m.home === null) m.home = [b.x, b.z];
}
function grewUp(m: Mob, h: EntityHost): void {
  m.setGrow(h, 0);
  if (m.kind === 'turtle') h.sim.hooks.drop(Math.floor(m.body.x), Math.floor(m.body.y), Math.floor(m.body.z), { id: 'scute', n: 1 });
  if (m.kind === 'tadpole') {
    const biome = h.world.gen.biomeName(Math.floor(m.body.x), Math.floor(m.body.z)), f = make(h, 'frog', m.body.x, m.body.y, m.body.z);
    f.variant = frogVariant(biome); f.rebuild(h); h.spawn?.(f); m.dead = true;
  }
}
export function unleash(m: Mob, h: EntityHost, drop = true): void {
  if (!m.leash) return; m.leash = null;
  if (drop) h.sim.hooks.drop(Math.floor(m.body.x), Math.floor(m.body.y), Math.floor(m.body.z), { id: 'lead', n: 1 });
}

// ── Villagers ──────────────────────────────────────────────────────────────────────────────────
function tickVillager(m: Mob, h: EntityHost): void {
  const b = m.body, w = h.world;
  if (m.grow < 0 || m.prof === 'nitwit') return;
  // Unemployed villagers claim the nearest free workstation within 8 blocks.
  if (m.job && m.age % 100 === 0) {
    const id = w.id(m.job[0], m.job[1], m.job[2]);
    if (!WORKSTATIONS[defs[id].key] || WORKSTATIONS[defs[id].key] !== m.prof) { m.job = undefined; if (m.vxp === 0) { m.prof = undefined; m.offers = []; m.rebuild(h); } }
  }
  if (!m.job && m.age % 60 === 7) {
    const taken = new Set((h.mobs?.() ?? []).filter((o) => o !== m && o.job).map((o) => o.job!.join(',')));
    let best: [number, number, number] | null = null, bd = 1e9;
    for (let y = -3; y <= 3; y++) for (let z = -8; z <= 8; z++) for (let x = -8; x <= 8; x++) {
      const X = Math.floor(b.x) + x, Y = Math.floor(b.y) + y, Z = Math.floor(b.z) + z, prof = WORKSTATIONS[defs[w.id(X, Y, Z)].key];
      if (!prof || (m.prof && m.vxp > 0 && prof !== m.prof) || taken.has(`${X},${Y},${Z}`)) continue;
      const d = x * x + y * y + z * z; if (d < bd) { bd = d; best = [X, Y, Z]; }
    }
    if (best) {
      const prof = WORKSTATIONS[defs[w.id(best[0], best[1], best[2])].key];
      m.job = best;
      if (m.prof !== prof) { m.prof = prof; m.vlevel = 1; m.vxp = 0; m.offers = levelOffers(prof, 1, Math.random, (id) => !!items[id]); m.rebuild(h); }
      h.particles.sparkle(b.x, b.y + 2, b.z, 6); h.sound.play('villager_work', b.x, b.y, b.z, 0.7);
    }
  }
  if (m.levelUpT > 0 && --m.levelUpT === 0) {
    const lvl = Math.min(5, levelFor(m.vxp));
    while (m.vlevel < lvl) { m.vlevel++; m.offers.push(...levelOffers(m.prof!, m.vlevel, Math.random, (id) => !!items[id])); }
    h.particles.sparkle(b.x, b.y + 1.5, b.z, 14); h.sound.play('villager_yes', b.x, b.y, b.z);
  }
  // Restock up to twice a day while working at the job site.
  const day = Math.floor((h.time?.() ?? 0) / 24000);
  if (m.restockDay !== day) { m.restockDay = day; m.restocks = 0; }
  if (m.job && m.workT > 0 && m.restocks < 2 && m.offers.some((o) => o.uses > 0) && (h.time?.() ?? 0) - m.lastRestock > 2400) {
    for (const o of m.offers) restock(o); m.restocks++; m.lastRestock = h.time?.() ?? 0; h.sound.play('villager_work', b.x, b.y, b.z, 0.7);
  }
}
/** Pay for an offer: true when the trade went through (the screen moves the items). */
export function completeTrade(m: Mob, o: Offer, h: EntityHost): void {
  o.uses++; m.vxp += o.xp;
  if (m.kind === 'villager' && m.prof && levelFor(m.vxp) > m.vlevel && m.vlevel < 5) m.levelUpT = 40;
  h.xp?.(m.body.x, m.body.y + 1, m.body.z, 3 + Math.floor(Math.random() * 4));
  h.sound.play('villager_yes', m.body.x, m.body.y, m.body.z, 0.8);
}

// ── Movement ───────────────────────────────────────────────────────────────────────────────────
/** Movement for flyers, swimmers, hoppers and ridden mounts; false leaves it to the base walk. */
export function moveSpecial(m: Mob, h: EntityHost, forward: number, steer: Steer | null): boolean {
  const b = m.body, w = h.world, k = m.kind;
  if (m.rider) { ride(m, h); return true; }
  if (FLYERS.has(k)) return fly(m, h, steer);
  if (AMPHIBIOUS.has(k) && b.inWater) {
    b.px = b.x; b.py = b.y; b.pz = b.z;
    const sp = (k === 'turtle' ? 0.06 : k === 'frog' ? 0.07 : 0.08) * (forward ? 1 : 0), ty = steer?.y ?? (m.target ? m.target.body.y - b.y : Math.sin(m.age * 0.01) * 0.5);
    b.vx += (Math.sin(m.yaw) * sp - b.vx) * 0.15; b.vz += (Math.cos(m.yaw) * sp - b.vz) * 0.15; b.vy += (Math.max(-0.04, Math.min(0.05, ty * 0.03)) - b.vy) * 0.15;
    if (forward && b.collidedH) b.vy = 0.15;
    move(w, b, b.vx, b.vy, b.vz); b.fallDist = 0; return true;
  }
  if (k === 'rabbit' || k === 'slime' || (k === 'frog' && !b.inWater)) {
    // Hoppers only move while airborne.
    const big = k === 'slime' ? m.size : 1;
    if (b.onGround) { b.vx *= 0.3; b.vz *= 0.3; if (forward && --m.hopT <= 0) { m.hopT = k === 'slime' ? 10 + Math.floor(Math.random() * 20) : k === 'frog' ? 20 + Math.floor(Math.random() * 40) : 4; b.vy = k === 'slime' ? 0.42 + 0.05 * big : k === 'frog' ? 0.45 : 0.36; const s = k === 'slime' ? 0.12 + 0.03 * big : k === 'frog' ? 0.18 : m.stats.speed * (steer?.speed ?? 1) * 2.3; b.vx = Math.sin(m.yaw) * s; b.vz = Math.cos(m.yaw) * s; if (k === 'slime') h.sound.play('slime', b.x, b.y, b.z, 0.4 * big, 1.6 / big); } }
    travel(w, b, 0, 0, 0, 0, false, false);
    if (b.onGround && k === 'slime' && m.wasAir) h.particles.blockHit(b.x, b.y + 0.05, b.z, mk(B.slime_block ?? B.grass), 4 * big, 0.25 * big);
    m.wasAir = !b.onGround; return true;
  }
  return false;
}
function fly(m: Mob, h: EntityHost, steer: Steer | null): boolean {
  const b = m.body, w = h.world, k = m.kind;
  // Parrots perch (sit) on the ground when idle or told to sit.
  if (k === 'parrot' && (m.sitting || (b.onGround && !steer && Math.random() < 0.97))) return false;
  b.px = b.x; b.py = b.y; b.pz = b.z;
  if (k === 'bat' && m.hanging) {
    b.vx = b.vy = b.vz = 0;
    const p = h.player.body;
    if (!defs[w.id(Math.floor(b.x), Math.floor(b.y + b.h + 0.1), Math.floor(b.z))].solid || (Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) < 4 && !h.player.creative) || Math.random() < 0.002) m.hanging = false;
    return true;
  }
  if (--m.aiT <= 0 || b.collidedH || !steer && Math.hypot(m.goalX - b.x, m.goalZ - b.z) < 1) {
    m.aiT = k === 'bat' ? 10 + Math.floor(Math.random() * 20) : 40 + Math.floor(Math.random() * 60);
    const a = Math.random() * 6.28, r = k === 'bat' ? 4 : 7; m.goalX = b.x + Math.cos(a) * r; m.goalZ = b.z + Math.sin(a) * r;
    const ground = groundBelow(w, b.x, b.y, b.z); m.goalY = k === 'bat' ? b.y + rnd(-2, 2.2) : ground + rnd(1.5, 4);
    if (k === 'bee') { const f = flowerNear(w, b.x, b.y, b.z); if (f) { m.goalX = f[0] + 0.5; m.goalY = f[1] + 0.6; m.goalZ = f[2] + 0.5; } }
  }
  let gx = m.goalX, gy = m.goalY, gz = m.goalZ;
  if (steer) { gx = steer.x; gz = steer.z; gy = (steer.attack ? steer.attack.body.y + steer.attack.body.h * 0.6 : steer.y ?? h.player.body.y + 1.6); }
  if (k === 'bee' && m.anger > 0) { gx = h.player.body.x; gy = h.player.body.y + 1; gz = h.player.body.z; }
  const dx = gx - b.x, dy = gy - b.y, dz = gz - b.z, len = Math.hypot(dx, dy, dz) || 1, sp = k === 'bat' ? 0.1 : k === 'bee' ? (m.anger > 0 ? 0.1 : 0.05) : 0.08;
  b.vx += (dx / len * sp - b.vx) * 0.1; b.vy += (dy / len * sp - b.vy) * 0.1; b.vz += (dz / len * sp - b.vz) * 0.1;
  if (Math.hypot(dx, dz) > 0.2) m.yaw += Math.max(-0.3, Math.min(0.3, wrap(Math.atan2(dx, dz) - m.yaw)));
  move(w, b, b.vx, b.vy, b.vz); b.fallDist = 0;
  // Bats hang upside down from dark ceilings.
  if (k === 'bat' && Math.random() < 0.01 && defs[w.id(Math.floor(b.x), Math.floor(b.y + b.h + 0.1), Math.floor(b.z))].solid) m.hanging = true;
  if (k === 'bee' && m.age % 10 === 0 && Math.random() < 0.3 && w.id(Math.floor(b.x), Math.floor(b.y - 0.4), Math.floor(b.z)) !== 0 && isFlower(w.id(Math.floor(b.x), Math.floor(b.y - 0.4), Math.floor(b.z)))) h.particles.sparkle(b.x, b.y, b.z, 1);
  return true;
}
const FLOWER_IDS = new Set(['dandelion', 'poppy', 'cornflower', 'oxeye_daisy', 'allium', 'tulip', 'blue_orchid', 'azure_bluet', 'lily_of_the_valley', 'sunflower', 'lilac', 'rose_bush', 'peony', 'pink_petals', 'red_tulip']);
const isFlower = (id: number): boolean => FLOWER_IDS.has(defs[id]?.key);
function flowerNear(w: World, x: number, y: number, z: number): [number, number, number] | null {
  for (let i = 0; i < 12; i++) { const X = Math.floor(x + rnd(-6, 6)), Z = Math.floor(z + rnd(-6, 6)); for (let Y = Math.floor(y) + 3; Y > Math.floor(y) - 5; Y--) if (isFlower(w.id(X, Y, Z))) return [X, Y, Z]; }
  return null;
}
function groundBelow(w: World, x: number, y: number, z: number): number { let Y = Math.floor(y); while (Y > 1 && !defs[w.id(Math.floor(x), Y - 1, Math.floor(z))].solid && Y > y - 12) Y--; return Y; }

/** A ridden mount: the rider's input steers horses (and pigs with a carrot on a stick); llamas just wander. */
function ride(m: Mob, h: EntityHost): void {
  const b = m.body, w = h.world, c = m.ctrl, p = h.player;
  let fwd = 0, str = 0, speed = m.stats.speed;
  if (HORSES.has(m.kind) || m.kind === 'camel') {
    if (m.tamed || m.kind === 'camel') {
      m.yaw = c.yaw; fwd = c.fwd > 0 ? 1 : c.fwd < 0 ? -0.25 : 0; str = c.str * 0.5;
      speed = m.kind === 'camel' ? rideSpeed(0.09) : rideSpeed(m.horse?.speed ?? 0.225);
      if (m.kind === 'camel' && m.dashT > 0) { m.dashT--; }
      // Hold jump to charge (up to 1 s), release to leap; camels dash forward instead.
      if (c.jump && b.onGround) m.jumpCharge = Math.min(1, m.jumpCharge + 0.1);
      else if (m.jumpCharge > 0 && b.onGround) {
        const pw = m.jumpCharge >= 0.9 ? 1 : 0.4 + m.jumpCharge * 0.6;
        if (m.kind === 'camel') { if (m.dashT === 0) { b.vx += Math.sin(m.yaw) * 1.4 * pw; b.vz += Math.cos(m.yaw) * 1.4 * pw; b.vy = 0.4; m.dashT = 55; h.sound.play('camel_dash', b.x, b.y, b.z); } }
        else { b.vy = (m.horse?.jump ?? 0.5) * pw; if (fwd > 0) { b.vx += Math.sin(m.yaw) * 0.4 * pw; b.vz += Math.cos(m.yaw) * 0.4 * pw; } h.sound.play('horse_jump', b.x, b.y, b.z, 0.6); }
        m.jumpCharge = 0; b.onGround = false;
      }
    } else if (++m.buckT > 20 + Math.floor(Math.random() * 40)) {
      // Taming: every mount attempt either tames the horse or raises its temper and throws the rider.
      m.buckT = 0;
      if (mountTames(m.temper, m.kind)) { m.tamed = true; h.particles.hearts(b.x, b.y + b.h, b.z, 7); h.sound.play('horse', b.x, b.y, b.z); }
      else { m.temper = Math.min(100, m.temper + 5); h.particles.smoke(b.x, b.y + b.h, b.z, 8, 0.7, 0.2); h.sound.play('horse_angry', b.x, b.y, b.z); p.dismount?.(); b.vy = 0.3; }
    }
  } else if (m.kind === 'pig') {
    if (p.heldId() === 'carrot_on_a_stick') { m.yaw += Math.max(-0.2, Math.min(0.2, wrap(c.yaw - m.yaw))); fwd = 1; speed = 0.25 * (1 + (m.boostT > 0 ? Math.sin(m.boostT / 140 * Math.PI) * 1.4 : 0)); if (m.boostT > 0) m.boostT--; }
  } else if (m.kind === 'llama' || m.kind === 'trader_llama') {
    if (!m.tamed && ++m.buckT > 30) { m.buckT = 0; if (mountTames(m.temper, m.kind)) { m.tamed = true; h.particles.hearts(b.x, b.y + b.h, b.z, 7); } else { m.temper = Math.min(30, m.temper + 5); h.particles.smoke(b.x, b.y + b.h, b.z, 8, 0.7, 0.2); p.dismount?.(); } }
  }
  if (fwd || str) m.yaw = c.yaw;
  travel(w, b, str, fwd, m.yaw + Math.PI, speed, (fwd !== 0 && b.collidedH && b.onGround) || b.inWater, false);
  if (b.onGround && b.fallDist > (m.horse ? 3 + (m.horse.jump * 6) : 3)) m.hurt(h, Math.ceil(b.fallDist - 3 - (m.horse ? m.horse.jump * 6 : 0)), b.x, b.z, 0);
  if (b.onGround || b.inWater) b.fallDist = 0;
  seat(m, h);
}
/** Put the rider on the saddle (called after the mount moved, so the camera never lags). */
export function seat(m: Mob, h: EntityHost): void {
  const b = m.body, pb = h.player.body, y = SEAT[m.kind] ?? b.h * 0.75;
  pb.x = b.x; pb.y = b.y + y; pb.z = b.z; pb.px = b.px; pb.py = b.py + y; pb.pz = b.pz; pb.vx = pb.vy = pb.vz = 0; pb.fallDist = 0; pb.onGround = true;
}

// ── Mob-vs-mob combat ──────────────────────────────────────────────────────────────────────────
/** Melee another mob when in reach; true when a swing landed. */
export function strike(m: Mob, t: Mob, h: EntityHost): boolean {
  const reach = m.body.w / 2 + t.body.w / 2 + 0.6;
  if (m.attackCd > 0 || Math.hypot(t.body.x - m.body.x, t.body.z - m.body.z) > reach || Math.abs(t.body.y - m.body.y) > 2) return false;
  m.attackCd = 20;
  const dmg = ANIMAL_MELEE[m.kind as keyof typeof ANIMAL_MELEE] ?? (ZOMBIES.has(m.kind) ? 3 : 2);
  const wasAlive = t.hp > 0;
  t.hurt(h, dmg, m.body.x, m.body.z, 0.4);
  if (t.kind === 'villager' && wasAlive && t.hp <= 0 && ZOMBIES.has(m.kind) && Math.random() < 0.5) {
    // On Normal, half of the villagers killed by zombies rise again as zombie villagers.
    t.dead = true; const z = make(h, 'zombie_villager', t.body.x, t.body.y, t.body.z); z.prof = t.prof; z.rebuild(h); h.spawn?.(z); h.sound.play('zombie', t.body.x, t.body.y, t.body.z);
  }
  if (t.hp <= 0) m.target = null;
  return true;
}
/** A tamed wolf joins in when the player is hit by, or hits, another mob. */
export function rally(target: Mob, h: EntityHost): void {
  if (target.tamed) return;
  for (const o of h.mobs?.() ?? []) if (o.kind === 'wolf' && o.tamed && !o.sitting && o !== target && Math.hypot(o.body.x - h.player.body.x, o.body.z - h.player.body.z) < 16 && target.kind !== 'creeper') o.target = target;
}
/** Neutral mobs remember who hit them, and some call for help. */
export function provoked(m: Mob, h: EntityHost): void {
  if (m.tamed && m.kind === 'wolf') return;
  if (NEUTRAL.has(m.kind) && !(m.kind === 'panda' && m.variant !== 'aggressive')) m.anger = 400 + Math.floor(Math.random() * 400);
  if (m.kind === 'wolf' || m.kind === 'bee' || m.kind === 'polar_bear') for (const o of h.mobs?.() ?? []) if (o.kind === m.kind && !o.tamed && o !== m && Math.hypot(o.body.x - m.body.x, o.body.z - m.body.z) < 12) o.anger = Math.max(o.anger, 400);
  if (m.kind === 'armadillo') m.rolled = 120;
  if (m.kind === 'pufferfish') m.puff = 60;
  if (m.kind === 'villager' && m.grow >= 0) h.sound.play('villager_hurt', m.body.x, m.body.y, m.body.z);
  if (m.kind === 'axolotl' && m.hp < 6 && Math.random() < 0.33) m.rolled = 200;
}
/** Slimes split into 2–4 smaller ones; a fully grown baby turtle drops a scute. */
export function onDeath(m: Mob, h: EntityHost): void {
  if (m.kind === 'slime' && m.size > 1) for (let i = 0, n = 2 + Math.floor(Math.random() * 3); i < n; i++) { const s = make(h, 'slime', m.body.x + rnd(-0.4, 0.4), m.body.y + 0.3, m.body.z + rnd(-0.4, 0.4)); s.setSize(h, m.size / 2); s.rebuild(h); h.spawn?.(s); }
  if (m.leash) unleash(m, h);
  if (m.saddled) h.sim.hooks.drop(Math.floor(m.body.x), Math.floor(m.body.y), Math.floor(m.body.z), { id: 'saddle', n: 1 });
  if (m.hArmor) h.sim.hooks.drop(Math.floor(m.body.x), Math.floor(m.body.y), Math.floor(m.body.z), { id: m.hArmor, n: 1 });
  if (m.kind === 'slime' && m.size === 1) h.sim.hooks.drop(Math.floor(m.body.x), Math.floor(m.body.y), Math.floor(m.body.z), { id: 'slime_ball', n: Math.floor(Math.random() * 3) });
}
/** Damage a neutral/hostile animal deals to the player per hit (slimes by size, bees sting once). */
export function playerHit(m: Mob, h: EntityHost): number {
  if (m.kind === 'slime') return m.size === 1 ? 0 : m.size === 2 ? 2 : 4;
  if (m.kind === 'bee') { m.anger = 0; m.stung = true; m.lifeT = 600 + Math.floor(Math.random() * 600); }
  if (m.kind === 'husk') h.player.exhaust?.(0.1 * 30);
  if (m.kind === 'goat') { const p = h.player.body, dx = p.x - m.body.x, dz = p.z - m.body.z, l = Math.hypot(dx, dz) || 1; p.vx += dx / l * 1.2; p.vz += dz / l * 1.2; p.vy += 0.4; h.sound.play('goat_ram', m.body.x, m.body.y, m.body.z); m.anger = 0; }
  return ANIMAL_MELEE[m.kind as keyof typeof ANIMAL_MELEE] ?? 3;
}
/** Goats ram every 30–300 s: charge the nearest player/mob; hitting a hard block snaps off a horn. */
export function goatTick(m: Mob, h: EntityHost): void {
  if (m.kind !== 'goat' || m.grow < 0) return;
  if (m.ramT > 0) { m.ramT--; return; }
  if (m.anger === 0 && Math.random() < 0.01) {
    m.ramT = 600 + Math.floor(Math.random() * 5400);
    const p = h.player; if (p.alive && !p.creative && Math.hypot(p.body.x - m.body.x, p.body.z - m.body.z) < 16) m.anger = 60;
  }
  if (m.anger > 0 && m.body.collidedH && m.horns > 0) {
    const fx = Math.floor(m.body.x + Math.sin(m.yaw) * 0.8), fz = Math.floor(m.body.z + Math.cos(m.yaw) * 0.8), id = h.world.id(fx, Math.floor(m.body.y + 0.5), fz), key = defs[id].key;
    if (/log|stone|ore|packed_ice|copper|deepslate/.test(key)) { m.horns--; m.anger = 0; h.sim.hooks.drop(fx, Math.floor(m.body.y + 1), fz, { id: 'goat_horn', n: 1 }); h.sound.play('goat_ram', m.body.x, m.body.y, m.body.z); }
  }
}

// ── Right-click interactions ───────────────────────────────────────────────────────────────────
/** What a mob bucket remembers (Java's bucket entity data: variant, age, health; the name rides on the item). */
export function bucketData(m: Mob): NonNullable<Stack['mob']> {
  const o: NonNullable<Stack['mob']> = { hp: m.hp };
  if (m.variant !== undefined && m.variant !== null) o.variant = String(m.variant);
  if (m.grow) o.grow = m.grow;
  return o;
}
/** Release a bucketed mob: restore what the bucket remembered. */
export function fromBucket(m: Mob, h: EntityHost, s: Stack): void {
  const d = s.mob; m.trusting = true; if (s.name) m.customName = s.name;
  if (!d) return;
  if (d.variant !== undefined) { m.variant = d.variant; m.rebuild(h); }
  if (d.grow) m.setGrow(h, d.grow);
  if (d.hp) m.hp = Math.min(d.hp, maxHp(m));
}
export interface Interactor {
  held(): Stack | null; creative: boolean; sneaking: boolean;
  consume(): void; replaceHeld(s: Stack): void; give(s: Stack): void; wear(n: number): void;
  mount(m: Mob): void; trade(m: Mob): void; actionbar(t: string): void; swing(): void;
}
const love = (m: Mob, h: EntityHost): void => { m.love = LOVE_TICKS; h.particles.hearts(m.body.x, m.body.y + m.body.h, m.body.z, 5); };
const eatSound = (m: Mob, h: EntityHost): void => h.sound.play('eat', m.body.x, m.body.y, m.body.z, 0.7);
/** True when the click did something (so the hand doesn't also use the item). */
export function interactMob(m: Mob, h: EntityHost, p: Interactor): boolean {
  if (m.deathTime > 0) return false;
  const s = p.held(), id = s?.id ?? '', b = m.body, baby = m.grow < 0;
  if (id === 'name_tag' && s?.name && m.kind !== 'ender_dragon') { m.customName = s.name; p.consume(); return true; }
  // Boats: click to get in (not while sneaking, and only one rider).
  if (m.kind === 'boat') { if (m.rider || p.sneaking) return false; p.mount(m); return true; }
  if (id === 'lead' && !m.leash && LEASHABLE(m)) { m.leash = 'player'; p.consume(); h.sound.play('lead', b.x, b.y, b.z); return true; }
  if (m.leash === 'player') { unleash(m, h, false); p.give({ id: 'lead', n: 1 }); h.sound.play('lead', b.x, b.y, b.z); return true; }
  if (m.kind === 'villager' || m.kind === 'wandering_trader') {
    if (baby || !m.offers.length || m.prof === 'nitwit') { m.shake = 20; h.sound.play('villager_no', b.x, b.y, b.z); return true; }
    p.trade(m); return true;
  }
  // Buckets: milk cows and goats, scoop fish/axolotls/tadpoles.
  if (id === 'bucket' && (m.kind === 'cow' || m.kind === 'goat') && !baby) { p.replaceHeld({ id: 'milk_bucket', n: 1 }); h.sound.play('milk', b.x, b.y, b.z); return true; }
  const scoop: Record<string, string> = { cod: 'cod_bucket', salmon: 'salmon_bucket', tropical_fish: 'tropical_fish_bucket', pufferfish: 'pufferfish_bucket', axolotl: 'axolotl_bucket', tadpole: 'tadpole_bucket' };
  if (id === 'water_bucket' && scoop[m.kind]) { p.replaceHeld({ id: scoop[m.kind], n: 1, ...(m.customName ? { name: m.customName } : {}), mob: bucketData(m) }); m.dead = true; h.sound.play('bucket', b.x, b.y, b.z); return true; }
  if (id === 'shears' && m.kind === 'sheep' && !m.sheared && !baby) {
    m.sheared = true; m.rebuild(h);
    for (let i = 0, n = shearCount(); i < n; i++) h.sim.hooks.drop(Math.floor(b.x), Math.floor(b.y + 1), Math.floor(b.z), { id: woolId(m.variant ?? 'white'), n: 1 });
    p.wear(1); h.sound.play('shear', b.x, b.y, b.z); return true;
  }
  if (id.endsWith('_dye') && m.kind === 'sheep' && !m.sheared) { const c = id.slice(0, -4); if (DYE_COLORS.includes(c as never) && m.variant !== c) { m.variant = c; m.rebuild(h); p.consume(); return true; } }
  // Taming.
  const tame = TAME[m.kind];
  if (tame && tame.items.includes(id) && !m.tamed && !m.trusting && m.anger === 0) {
    p.consume(); eatSound(m, h);
    if (Math.random() < tame.chance) {
      if (m.kind === 'ocelot') m.trusting = true; else { m.tamed = true; m.sitting = true; if (m.kind === 'wolf') m.hp = 40; }
      h.particles.hearts(b.x, b.y + b.h, b.z, 7); h.sound.play(m.kind === 'wolf' ? 'wolf_tamed' : m.kind === 'cat' ? 'cat' : 'pop', b.x, b.y, b.z);
    } else h.particles.smoke(b.x, b.y + b.h, b.z, 7, 0.5, 0.2, 0.3);
    m.target = null; return true;
  }
  // Wolves heal on meat before falling in love.
  if (m.kind === 'wolf' && m.tamed && WOLF_FOOD[id] && m.hp < maxHp(m)) { m.hp = Math.min(maxHp(m), m.hp + WOLF_FOOD[id]); p.consume(); eatSound(m, h); return true; }
  // Horses: food heals, grows foals and raises temper.
  if (HORSES.has(m.kind) && HORSE_FOOD[id] && !(m.tamed && !baby && BREED_FOOD[m.kind]?.includes(id) && m.love === 0 && m.breedCd === 0)) {
    const [hp, grow, temper] = HORSE_FOOD[id];
    if (m.hp >= maxHp(m) && !baby && (m.tamed || temper === 0)) return false;
    m.hp = Math.min(maxHp(m), m.hp + hp); if (baby) m.grow = Math.min(0, m.grow + grow); if (!m.tamed) m.temper = Math.min(100, m.temper + temper);
    p.consume(); eatSound(m, h); return true;
  }
  // Breeding food: love mode for adults, growth for babies.
  const food = BREED_FOOD[m.kind] ?? ({ pig: ['carrot', 'potato', 'beetroot'], cow: ['wheat'], sheep: ['wheat'], chicken: ['wheat_seeds', 'melon_seeds', 'pumpkin_seeds', 'beetroot_seeds'] } as Record<string, string[]>)[m.kind];
  if (food?.includes(id)) {
    if (baby) { m.grow = feedBaby(m.grow); p.consume(); eatSound(m, h); h.particles.sparkle(b.x, b.y + b.h, b.z, 4); return true; }
    if (BREEDS_TAMED.has(m.kind) && !m.tamed) return false;
    if (m.love > 0 || m.breedCd > 0) return false;
    p.consume(); eatSound(m, h); love(m, h); if (id === 'tropical_fish_bucket') p.give({ id: 'water_bucket', n: 1 }); return true;
  }
  // Saddles and horse armor.
  if (id === 'saddle' && !m.saddled && !baby && (m.kind === 'pig' || m.kind === 'camel' || (HORSES.has(m.kind) && m.tamed))) { m.saddled = true; m.rebuild(h); p.consume(); h.sound.play('saddle', b.x, b.y, b.z); return true; }
  if (HORSE_ARMOR[id] && m.kind === 'horse' && m.tamed && !baby) { if (m.hArmor) p.give({ id: m.hArmor, n: 1 }); m.hArmor = id; m.rebuild(h); p.consume(); h.sound.play('equip', b.x, b.y, b.z); return true; }
  // Sitting pets.
  if (m.tamed && PETS.has(m.kind) && !p.sneaking) { m.sitting = !m.sitting; m.target = null; b.vx = b.vz = 0; return true; }
  // Mounting.
  if (!baby && !p.sneaking && (TAMEABLE_MOUNTS.has(m.kind) || ((m.kind === 'pig' || m.kind === 'camel') && m.saddled))) {
    if (TAMEABLE_MOUNTS.has(m.kind) && !m.tamed) m.buckT = 0;
    else if (HORSES.has(m.kind) && !m.saddled) { p.actionbar('A saddle is needed to steer'); return true; }
    p.mount(m); return true;
  }
  return false;
}
/** Carrot on a stick: a boost for a ridden pig (7 durability). */
export function boostPig(m: Mob): boolean { if (m.kind !== 'pig' || m.boostT > 0) return false; m.boostT = 140 + Math.floor(Math.random() * 841) % 140; return true; }

// ── Rendering ──────────────────────────────────────────────────────────────────────────────────
const labelCache = new Map<string, T.Texture>();
function label(text: string): T.Sprite {
  let tex = labelCache.get(text);
  if (!tex) {
    const c = document.createElement('canvas'), g = c.getContext('2d')!; g.font = '28px monospace'; const w = Math.ceil(g.measureText(text).width) + 16; c.width = w; c.height = 40;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, w, 40); g.font = '28px monospace'; g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(text, 8, 21);
    tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; labelCache.set(text, tex);
  }
  const s = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: true, transparent: true })); const img = tex.image as HTMLCanvasElement; s.scale.set(img.width / 40 * 0.25, 0.25, 1); return s;
}
/** Poses, part visibility and extras (name tag, leash) for the creatures. */
export function renderCreature(m: Mob, a: number, h: EntityHost, P: Record<string, T.Mesh>, amt: number, sw: number): void {
  const t = m.age + a, k = m.kind, baby = m.grow < 0, b = m.body;
  const s = baby ? (k === 'villager' || k === 'zombie' || k === 'husk' || k === 'zombie_villager' ? 0.5 : 0.55) : 1, ss = k === 'slime' ? m.size : 1;
  m.obj.scale.setScalar(s * ss);
  if (P.head && baby && k !== 'villager') P.head.scale.setScalar(1.45);
  if (P.collar) P.collar.visible = m.tamed;
  if (P.saddle) P.saddle.visible = m.saddled;
  if (P.armor) P.armor.visible = !!m.hArmor;
  if (P.chest) P.chest.visible = false;
  if (P.skin && P.body && k === 'sheep') P.body.visible = !m.sheared;
  if (k === 'sheep' && P.head) P.head.rotation.x = m.eat > 0 ? (m.eat > 36 || m.eat < 8 ? 0.6 : 0.9 + Math.sin(t * 0.8) * 0.15) : 0;
  if ((k === 'villager' || k === 'wandering_trader' || k === 'zombie_villager') && P.armL && P.armR) {
    if (k === 'zombie_villager') { P.armL.rotation.x = P.armR.rotation.x = -Math.PI / 2; }
    else { P.armL.rotation.x = P.armR.rotation.x = -0.75; P.armL.rotation.z = 0.25; P.armR.rotation.z = -0.25; }
    if (P.head && m.shake > 0) { m.shake--; P.head.rotation.y = Math.sin(t * 1.6) * 0.5; }
  }
  if (k === 'wolf' || k === 'cat' || k === 'ocelot' || k === 'fox') {
    if (P.tail) P.tail.rotation.x = k === 'wolf' ? (m.anger > 0 ? 0.3 : m.tamed ? 1.5 - (1 - m.hp / maxHp(m)) * 1.2 : 0.9) + Math.sin(t * 0.3) * amt * 0.3 : k === 'fox' ? 0.3 : 1.1 + Math.sin(t * 0.1) * 0.1;
    if (m.sitting || (k === 'fox' && m.sleepy)) { for (const i of [2, 3]) if (P[`leg${i}`]) P[`leg${i}`].rotation.x = Math.PI / 2; if (P.body) P.body.rotation.x = k === 'fox' ? 0 : -0.5; if (k === 'fox' && P.head) P.head.rotation.x = 0.4; m.obj.position.y -= k === 'fox' ? 0.2 : 0.12; }
    else if (P.body) P.body.rotation.x = 0;
  }
  if (k === 'parrot' || k === 'bat' || k === 'bee') {
    const flying = !b.onGround || k === 'bee', f = flying ? Math.sin(t * (k === 'bee' ? 2.6 : 1.2)) * (k === 'bat' ? 1 : 0.9) : 0;
    if (P.wingL) { if (k === 'bee') { P.wingL.rotation.z = f * 0.5; P.wingR.rotation.z = -f * 0.5; } else { P.wingL.rotation.z = -Math.abs(f) - 0.1; P.wingR.rotation.z = Math.abs(f) + 0.1; } }
    if (k === 'bat') { m.obj.rotation.x = m.hanging ? Math.PI : 0; if (m.hanging) { m.obj.position.y += b.h; P.wingL.rotation.z = -0.1; P.wingR.rotation.z = 0.1; } }
    if (k === 'bee') { m.obj.position.y += Math.sin(t * 0.25) * 0.04; if (P.stinger) P.stinger.visible = !m.stung; }
  }
  if (HORSES.has(k) || k === 'llama' || k === 'trader_llama' || k === 'camel') {
    if (P.tail) P.tail.rotation.x = 0.4 + Math.sin(t * 0.08) * 0.1;
    if (P.head) P.head.rotation.x = m.rider && !m.tamed ? -0.5 + Math.sin(t * 0.9) * 0.3 : amt > 0.5 ? 0.15 : 0.05;
    if (m.rider && !m.tamed && HORSES.has(k)) m.obj.rotation.x = -0.35 - Math.abs(Math.sin(t * 0.25)) * 0.25;
  }
  if (k === 'squid') { const open = Math.sin(t * 0.2) * 0.3 + 0.3; for (let i = 0; i < 8; i++) { const tn = P[`tent${i}`], ang = i / 8 * Math.PI * 2; tn.rotation.x = Math.cos(ang) * open; tn.rotation.z = -Math.sin(ang) * open; } m.obj.rotation.x = b.inWater ? -0.6 + Math.sin(t * 0.05) * 0.2 : 0; }
  if (k === 'dolphin' && P.tail) { P.tail.rotation.x = Math.sin(t * 0.4) * 0.3; m.obj.rotation.x = -Math.max(-0.8, Math.min(0.8, (b.y - b.py) * 6)); }
  if ((k === 'tropical_fish' || k === 'pufferfish' || k === 'tadpole') && P.tail) P.tail.rotation.y = Math.sin(t * 0.6) * 0.5;
  if (k === 'pufferfish') m.obj.scale.setScalar(m.puff > 40 ? 1.7 : m.puff > 0 ? 1.3 : 1);
  if ((k === 'tropical_fish' || k === 'pufferfish' || k === 'tadpole') && !b.inWater) m.obj.rotation.z = Math.PI / 2;
  if (k === 'axolotl') { if (P.tail) P.tail.rotation.y = Math.sin(t * (b.inWater ? 0.4 : 0.15)) * 0.4; if (m.rolled > 0) { m.obj.rotation.z = Math.PI; m.obj.position.y += 0.3; } }
  if (k === 'armadillo') { const rolled = m.rolled > 0; for (const n of ['head', 'tail', 'leg0', 'leg1', 'leg2', 'leg3']) if (P[n]) P[n].visible = !rolled; if (P.body) { P.body.scale.set(1, rolled ? 1 : 1, rolled ? 0.75 : 1); } }
  if (k === 'slime') { const sq = b.onGround ? 1 : 1 + Math.min(0.3, Math.abs(b.vy) * 0.6); m.obj.scale.set(s * ss / Math.sqrt(sq), s * ss * sq, s * ss / Math.sqrt(sq)); }
  if (k === 'frog' || k === 'rabbit') { const air = !b.onGround && !b.inWater; for (const i of [2, 3]) if (P[`leg${i}`]) P[`leg${i}`].rotation.x = air ? -0.9 : 0; for (const i of [0, 1]) if (P[`leg${i}`]) P[`leg${i}`].rotation.x = air ? 0.6 : 0; }
  if (k === 'panda' && m.variant === 'lazy' && amt < 0.1 && P.body) { m.obj.rotation.z = Math.sin(t * 0.01) > 0.6 ? Math.PI / 2 : 0; }
  if (k === 'polar_bear' && m.anger > 0 && Math.hypot(h.player.body.x - b.x, h.player.body.z - b.z) < 3) m.obj.rotation.x = -0.6;
  if (k === 'goat' && m.anger > 0 && P.head) P.head.rotation.x = 0.6;
  void sw;
  // Name tag above the head; leash rope to the player's hand or the fence knot.
  if (m.customName) { if (!m.nameSprite || m.nameSprite.userData.text !== m.customName) { m.nameSprite?.removeFromParent(); m.nameSprite = label(m.customName); m.nameSprite.userData.text = m.customName; h.r.scene.add(m.nameSprite); } m.nameSprite.position.set(m.obj.position.x, m.obj.position.y + b.h * s * ss + 0.35, m.obj.position.z); }
  if (m.leash) {
    if (!m.leashLine) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(3 * 9), 3)); m.leashLine = new T.Line(g, new T.LineBasicMaterial({ color: 0x6a4a2a })); m.leashLine.frustumCulled = false; h.r.scene.add(m.leashLine); }
    const [px, py, pz] = m.leash === 'player' ? h.player.body.lerp(a) : [m.leash[0] + 0.5, m.leash[1] + 0.5, m.leash[2] + 0.5];
    const hy = m.leash === 'player' ? py + 1.1 : py, pos = m.leashLine.geometry.getAttribute('position') as T.BufferAttribute, ox = m.obj.position.x, oy = m.obj.position.y + b.h * s * 0.7, oz = m.obj.position.z;
    for (let i = 0; i < 9; i++) { const f = i / 8, sag = Math.sin(f * Math.PI) * 0.35 * Math.max(0, 1 - Math.hypot(px - ox, pz - oz) / 9); pos.setXYZ(i, ox + (px - ox) * f, oy + (hy - oy) * f - sag, oz + (pz - oz) * f); }
    pos.needsUpdate = true; m.leashLine.visible = true;
  } else if (m.leashLine) m.leashLine.visible = false;
}
export function disposeCreature(m: Mob): void {
  m.nameSprite?.removeFromParent(); (m.nameSprite?.material as T.Material | undefined)?.dispose();
  if (m.leashLine) { m.leashLine.removeFromParent(); m.leashLine.geometry.dispose(); (m.leashLine.material as T.Material).dispose(); }
}

// ── Saving ─────────────────────────────────────────────────────────────────────────────────────
const SAVE_KEYS = ['variant', 'grow', 'love', 'breedCd', 'tamed', 'sitting', 'trusting', 'saddled', 'hArmor', 'temper', 'horse', 'sheared', 'eggT', 'customName', 'prof', 'vxp', 'vlevel', 'offers', 'job', 'restockDay', 'restocks', 'lastRestock', 'size', 'lifeT', 'horns', 'stung', 'home'] as const;
export function saveCreature(m: Mob): Record<string, unknown> {
  const o: Record<string, unknown> = {}, src = m as unknown as Record<string, unknown>;
  for (const k of SAVE_KEYS) { const v = src[k]; if (v !== undefined && v !== null && v !== 0 && v !== false && !(Array.isArray(v) && !v.length)) o[k] = v; }
  if (Array.isArray(m.leash)) o.leash = m.leash; else if (m.leash === 'player') o.leash = 'player';
  if (m.kind === 'boat') o.yaw = m.yaw;
  return o;
}
export function loadCreature(m: Mob, h: EntityHost, o: Record<string, unknown> | undefined): void {
  if (!o) return;
  const dst = m as unknown as Record<string, unknown>;
  for (const k of SAVE_KEYS) if (k in o) dst[k] = o[k];
  if (o.leash) m.leash = o.leash as Mob['leash'];
  if (typeof o.yaw === 'number') { m.yaw = m.pYaw = o.yaw; }
  if (m.kind === 'slime') m.setSize(h, m.size);
  m.setGrow(h, m.grow); m.rebuild(h);
}
export type { HorseStats, Offer };
export { H, SEA, byKey };
