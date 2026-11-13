/** Chest pairing rules. Facing occupies bits 0–1; bits 2–3 identify the joined half. */
import { B, mk } from './blocks';
import type { World } from './world';
export const CHEST_LEFT = 4, CHEST_RIGHT = 8;
const RX = [1, 0, -1, 0], RZ = [0, 1, 0, -1];
export type ChestPos = { x: number; y: number; z: number };
export const chestKey = (p: ChestPos): string => `${p.x},${p.y},${p.z}`;
export function chestPartnerOffset(meta: number): [number, number] {
  const sign = meta & CHEST_LEFT ? 1 : meta & CHEST_RIGHT ? -1 : 0;
  return [RX[meta & 3] * sign, RZ[meta & 3] * sign];
}
export function chestPartner(w: World, x: number, y: number, z: number): ChestPos | null {
  const v = w.get(x, y, z), meta = v & 15;
  if (v >> 4 !== B.chest || !(meta & 12)) return null;
  const [dx, dz] = chestPartnerOffset(meta), p = { x: x + dx, y, z: z + dz }, other = w.get(p.x, y, p.z);
  const opposite = meta & CHEST_LEFT ? CHEST_RIGHT : CHEST_LEFT;
  return other >> 4 === B.chest && (other & 15) === ((meta & 3) | opposite) ? p : null;
}
/** Use the existing chest's facing, and never grow a pair into a triple/L-shaped container. */
export function chestPlacement(w: World, x: number, y: number, z: number, facing: number): { facing: number; partner: ChestPos | null; half: number } | null {
  const neighbours: ChestPos[] = [];
  for (let f = 0; f < 4; f++) { const p = { x: x + RX[f], y, z: z + RZ[f] }; if (w.id(p.x, y, p.z) === B.chest) neighbours.push(p); }
  if (neighbours.length > 1 || neighbours.some(p => !!(w.get(p.x, y, p.z) & 12))) return null;
  const p = neighbours[0];
  if (!p) return { facing, partner: null, half: 0 };
  const f = w.get(p.x, y, p.z) & 3, dx = p.x - x, dz = p.z - z;
  if (dx * RX[f] + dz * RZ[f] === 0) return { facing, partner: null, half: 0 };
  return { facing: f, partner: p, half: dx === RX[f] && dz === RZ[f] ? CHEST_LEFT : CHEST_RIGHT };
}
/** Called only after placement collision/support checks have passed. */
export function joinChest(w: World, x: number, y: number, z: number, plan: NonNullable<ReturnType<typeof chestPlacement>>): void {
  w.set(x, y, z, mk(B.chest, plan.facing | plan.half));
  if (plan.partner) w.set(plan.partner.x, y, plan.partner.z, mk(B.chest, plan.facing | (plan.half === CHEST_LEFT ? CHEST_RIGHT : CHEST_LEFT)));
}
/** Stable left-first storage order, independent of which half the player clicked. */
export function chestHalves(w: World, x: number, y: number, z: number): ChestPos[] {
  const here = { x, y, z }, partner = chestPartner(w, x, y, z);
  return partner ? w.get(x, y, z) & CHEST_LEFT ? [here, partner] : [partner, here] : [here];
}
