/**
 * Pure Java-Edition numbers for the crossbow, trident and mace (no rendering, so headless tests can import it).
 */
import { armorDamage } from './equipment';

/** Crossbow draw time in ticks: 1.25 s, minus 0.25 s per Quick Charge level. */
export const crossbowChargeTicks = (quickCharge: number): number => Math.max(0, 25 - 5 * quickCharge);
/** Draw-stage sprite (0..2) for a charge in progress. */
export const crossbowStage = (ticks: number, quickCharge: number): number => {
  const f = ticks / Math.max(1, crossbowChargeTicks(quickCharge));
  return f < 0.58 ? 0 : f < 1 ? 1 : 2;
};
/** Crossbow arrows leave at 3.15 blocks/tick; extra Multishot arrows fan out ±10° around the shot. */
export const CROSSBOW_SPEED = 3.15;
export const MULTISHOT_ANGLES = [0, -10, 10];
/** Crossbow arrows are always critical: ceil(speed × 2) plus up to (that / 2 + 2) more. */
export function crossbowArrowDamage(r: () => number = Math.random): number {
  const base = Math.ceil(CROSSBOW_SPEED * 2);
  return base + Math.floor(r() * (Math.floor(base / 2) + 2));
}
/** Rotate a look direction about the camera's up axis by `deg` (how Multishot fans out, even when aiming up or down). */
export function multishotDir(yaw: number, pitch: number, deg: number): [number, number, number] {
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const v = [-Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp], u = [Math.sin(yaw) * sp, cp, Math.cos(yaw) * sp];
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return [v[0] * c + x[0] * s, v[1] * c + x[1] * s, v[2] * c + x[2] * s];
}

/** Thrown trident: 8 damage, Impaling +2.5 per level against aquatic mobs. */
export const TRIDENT_THROW_DAMAGE = 8;
export const TRIDENT_SPEED = 2.5;
/** Riptide launch speed: 3 × (1 + level) / 4 along the look direction. */
export const riptideSpeed = (level: number): number => (3 * (1 + level)) / 4;
/** Loyalty return: velocity blends 5% per level toward the owner each tick. */
export const loyaltyPull = (level: number): number => 0.05 * level;

/** Mace smash bonus: 4/block for the first 3 blocks fallen, 2/block to 8, then 1/block; Density adds 0.5/block per level. */
export function smashDamage(fall: number, density = 0): number {
  if (fall <= 1.5) return 0;
  const base = fall <= 3 ? 4 * fall : fall <= 8 ? 12 + 2 * (fall - 3) : 22 + (fall - 8);
  return base + 0.5 * density * fall;
}
/** Knockback a smash gives a bystander `d` blocks from the target (none past 3.5). */
export const smashKnockback = (d: number, fall: number): number => (d >= 3.5 ? 0 : (3.5 - d) * 0.7 * (fall > 5 ? 2 : 1));
/** Upward launch from a Wind Burst smash (≈ 8 / 12 / 16 blocks high). */
export const windBurstLaunch = (level: number): number => [0, 1.2, 1.48, 1.72][Math.min(3, level)] ?? 0;

/** Natural armor points (the zombie family wears 2). */
export const MOB_ARMOR: Record<string, number> = { zombie: 2, drowned: 2, zombified_piglin: 2, husk: 2, zombie_villager: 2 };
/** Damage after a mob's armor; Breach cuts the armor's effectiveness by 15% per level. */
export function mobArmorDamage(kind: string, dmg: number, breach = 0): number {
  const points = MOB_ARMOR[kind] ?? 0;
  if (!points) return dmg;
  const blocked = dmg - armorDamage(dmg, points, 0);
  return dmg - blocked * Math.max(0, 1 - 0.15 * breach);
}

/** Drowned gear: 6.25% spawn holding a trident; it drops 8.5% (+1% per Looting level), worn. */
export const DROWNED_TRIDENT_SPAWN = 0.0625;
export const drownedTridentDrop = (looting: number): number => 0.085 + 0.01 * looting;
/** Lightning: 5 damage and 8 s of fire to everything within reach of the strike. */
export const LIGHTNING_DAMAGE = 5;
