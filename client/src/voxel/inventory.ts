/** Slot/stack logic shared by the player inventory and every container. Pure data, no DOM. */
import type { Stack } from './blocks';
import { items, maxStack, craft, SMELT, SMELT_TICKS } from './items';

export type Slot = Stack | null;
export const same = (a: Slot, b: Slot): boolean => !!a && !!b && a.id === b.id && a.d === undefined && b.d === undefined;
export const clone = (s: Slot): Slot => (s ? { ...s } : null);

/** Merge a stack into slots [from, to): existing stacks first, then empty slots. Returns what did not fit. */
export function insert(slots: Slot[], stack: Stack, from = 0, to = slots.length, reverse = false): number {
  let left = stack.n;
  const max = maxStack(stack.id), order: number[] = [];
  for (let i = from; i < to; i++) order.push(reverse ? to - 1 - (i - from) : i);
  if (stack.d === undefined && max > 1) for (const i of order) {
    const s = slots[i];
    if (!s || s.id !== stack.id || s.d !== undefined || s.n >= max) continue;
    const add = Math.min(left, max - s.n); s.n += add; left -= add;
    if (!left) return 0;
  }
  for (const i of order) {
    if (slots[i]) continue;
    const add = Math.min(left, max); slots[i] = { id: stack.id, n: add, ...(stack.d !== undefined ? { d: stack.d } : {}) }; left -= add;
    if (!left) return 0;
  }
  return left;
}
/** Player pickup order: hotbar (0-8) then main inventory (9-35). */
export const give = (inv: Slot[], stack: Stack): number => insert(inv, stack, 0, 36);
export function count(inv: Slot[], id: string): number { let n = 0; for (const s of inv) if (s?.id === id) n += s.n; return n; }
export function take(inv: Slot[], i: number, n = 1): void { const s = inv[i]; if (!s) return; s.n -= n; if (s.n <= 0) inv[i] = null; }

export type Furnace = { type: 'furnace'; slots: Slot[]; burn: number; burnMax: number; cook: number };
export type Chest = { type: 'chest'; slots: Slot[] };
export type BlockEntity = Furnace | Chest;
export const newFurnace = (): Furnace => ({ type: 'furnace', slots: [null, null, null], burn: 0, burnMax: 0, cook: 0 });
export const newChest = (): Chest => ({ type: 'chest', slots: Array<Slot>(27).fill(null) });

/** Live 54-slot view; assignments and stack moves update the original halves immediately. */
export function doubleChest(left: Chest, right: Chest): Chest {
  const slots = Array<Slot>(54).fill(null);
  for (let i = 0; i < 54; i++) {
    const half = i < 27 ? left.slots : right.slots, index = i % 27;
    Object.defineProperty(slots, i, { enumerable: true, configurable: true, get: () => half[index], set: (s: Slot) => { half[index] = s; } });
  }
  return { type: 'chest', slots };
}

/** One tick of a furnace: slots are [input, fuel, output]. Returns whether it is burning. */
export function tickFurnace(f: Furnace): boolean {
  const [input, fuel, out] = f.slots, result = input ? SMELT[input.id] : undefined;
  const canSmelt = !!result && (!out || (out.id === result && out.n < maxStack(result)));
  if (f.burn > 0) f.burn--;
  if (f.burn === 0 && canSmelt && fuel && items[fuel.id]?.fuel) {
    f.burn = f.burnMax = items[fuel.id].fuel!;
    if (fuel.id === 'lava_bucket') f.slots[1] = { id: 'bucket', n: 1 }; else take(f.slots, 1);
  }
  if (f.burn > 0 && canSmelt) {
    if (++f.cook >= SMELT_TICKS) {
      f.cook = 0;
      take(f.slots, 0);
      if (out) out.n++; else f.slots[2] = { id: result!, n: 1 };
    }
  } else f.cook = f.burn > 0 ? 0 : Math.max(0, f.cook - 2);
  return f.burn > 0;
}

export const craftResult = (grid: Slot[], size: number): Slot => craft(grid.map((s) => s?.id ?? null), size);
/** Use up one of each ingredient (buckets would return containers; none of our recipes need that). */
export function consumeGrid(grid: Slot[]): void { for (let i = 0; i < grid.length; i++) take(grid, i); }
