/**
 * How clothing and skin follow the body. As delivered, the change from one spine joint to the next happens within a hand's
 * breadth, at a different height for shirt, vest and trousers, and a shirt hem hangs on other joints than the trousers under
 * it: bend over, or lie down, and one goes through the other. Here every layer at the same place moves the same way, and the
 * bend is spread along the whole back.
 */
import type { Vector3 } from 'three';
import { smooth } from './math';

/** Reach and softness of the sharing between layers (m). */
const REACH = 0.045, SOFT = 0.018;

/** Rewrites the weights in place: four joints and weights a vertex, `names` and `bind` as in the rig, `normal` in the bind pose. */
export function drape(pos: ArrayLike<number>, normal: ArrayLike<number>, joint: Uint8Array | Uint16Array, weight: Float32Array, names: readonly string[], bind: readonly Vector3[]): void {
  const at = (n: string): number => names.indexOf(n), pelvis = at('Pelvis'), spine = at('Spine'), chest = at('Spine1'), top = at('Spine2'), thighs = [at('L Thigh'), at('R Thigh')];
  const y1 = bind[spine]!.y, y2 = bind[chest]!.y, mid = (y1 + y2) / 2, lo = y1 - (mid - y1) * 1.35, hi = y2 + (y2 - mid) * 1.2, hips = bind[pelvis]!.y - 0.2;
  const trunk = (j: number): boolean => j === pelvis || j === spine || j === chest || j === top;
  const put = (i: number, all: [number, number][]): void => {
    const w = all.filter((x) => x[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = w.reduce((s, x) => s + x[1], 0);
    for (let k = 0; k < 4; k++) (joint[i * 4 + k] = w[k]?.[0] ?? 0), (weight[i * 4 + k] = (w[k]?.[1] ?? 0) / sum);
  };
  // 1. Trunk weights by height alone.
  const mine: number[] = [], cells = new Map<number, number[]>(), cell = (x: number, y: number, z: number): number => (Math.floor(x / REACH) + 64) * 65536 + (Math.floor(y / REACH) + 64) * 256 + Math.floor(z / REACH) + 64;
  for (let i = 0; i < pos.length / 3; i++) {
    let T = 0, leg = 0;
    for (let k = 0; k < 4; k++) (trunk(joint[i * 4 + k]!) ? (T += weight[i * 4 + k]!) : thighs.includes(joint[i * 4 + k]!) && (leg += weight[i * 4 + k]!));
    const y = pos[i * 3 + 1]!;
    if (T >= 0.02) {
      const up = smooth(lo, mid, y), more = smooth(mid, hi, y), rest: [number, number][] = [];
      for (let k = 0; k < 4; k++) if (!trunk(joint[i * 4 + k]!) && weight[i * 4 + k]! > 0) rest.push([joint[i * 4 + k]!, weight[i * 4 + k]!]);
      put(i, [...rest, [pelvis, T * (1 - up)], [spine, T * up * (1 - more)], [chest, T * up * more]]);
    }
    if (T < 0.02 && !(leg > 0 && y > hips)) continue;
    mine.push(i);
    const c = cell(pos[i * 3]!, y, pos[i * 3 + 2]!);
    (cells.get(c) ?? cells.set(c, []).get(c)!).push(i);
  }
  // 2. Whatever lies on top of each other (same place, facing the same way) moves together.
  const next: [number, number][][] = [];
  for (const i of mine) {
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!, sum = new Map<number, number>();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++)
      for (const o of cells.get(cell(x + a * REACH, y + b * REACH, z + c * REACH)) ?? []) {
        const d = (pos[o * 3]! - x) ** 2 + (pos[o * 3 + 1]! - y) ** 2 + (pos[o * 3 + 2]! - z) ** 2;
        if (d > REACH * REACH || normal[i * 3]! * normal[o * 3]! + normal[i * 3 + 1]! * normal[o * 3 + 1]! + normal[i * 3 + 2]! * normal[o * 3 + 2]! < 0.25) continue;
        const w = Math.exp(-d / (2 * SOFT * SOFT));
        for (let k = 0; k < 4; k++) if (weight[o * 4 + k]! > 0) sum.set(joint[o * 4 + k]!, (sum.get(joint[o * 4 + k]!) ?? 0) + w * weight[o * 4 + k]!);
      }
    next.push([...sum]);
  }
  mine.forEach((i, n) => put(i, next[n]!));
}
