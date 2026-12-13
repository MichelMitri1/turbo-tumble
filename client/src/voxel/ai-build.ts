/**
 * `/ai <request>`: the game server asks Claude for a build plan (boxes, shells, lines and single
 * blocks in the player's own frame: x right, y up, z forward), and the Builder places it a few hundred
 * blocks a tick, bottom layer first. Blocks go through `World.set`, so a realm sees them like any edit.
 */
import { B, defs, mk } from './blocks';
import { FDX, FDZ } from './sim';
import { H, type World } from './world';
import { defaultServerUrl } from '../net/serverUrl';

export type Facing = 'none' | 'front' | 'back' | 'left' | 'right';
export interface AiOp { op: 'fill' | 'hollow' | 'set' | 'line'; block: string; from: number[]; to: number[]; facing: Facing }
export interface AiPlan { say: string; ops: AiOp[] }
/** The player's frame, snapped to the nearest compass direction: origin is the ground block 3 ahead. */
export interface Frame { origin: [number, number, number]; fwd: [number, number]; right: [number, number] }

/** Blocks the AI may use: everything placeable except technical blocks. */
const SKIP = /portal|gateway|bedrock|barrier|spawner|command|structure|jigsaw|light_block|fire$|moving|piston_head|_wall_torch|end_crystal|frosted_ice|infested|budding|test_/;
export const aiBlocks = (): string[] => defs.filter((d) => d.id !== 0 && !SKIP.test(d.key)).map((d) => d.key);

/** Ground level at a column: the first air above the highest solid block below `from`. */
function ground(w: World, x: number, z: number, from: number): number {
  for (let y = Math.min(H - 2, from); y > 1; y--) { const d = defs[w.id(x, y, z)]; if (d.solid && !d.key.includes('leaves') && !d.key.endsWith('_log')) return y + 1; }
  return from;
}
export function frameFor(w: World, px: number, py: number, pz: number, yaw: number): Frame {
  // Player look is (-sin yaw, -cos yaw); snap it to the closest axis.
  const lx = -Math.sin(yaw), lz = -Math.cos(yaw), fwd: [number, number] = Math.abs(lx) > Math.abs(lz) ? [Math.sign(lx), 0] : [0, Math.sign(lz)];
  const right: [number, number] = [-fwd[1], fwd[0]];
  const ox = Math.floor(px) + fwd[0] * 3, oz = Math.floor(pz) + fwd[1] * 3;
  return { origin: [ox, ground(w, ox, oz, Math.floor(py) + 6), oz], fwd, right };
}
const toWorld = (f: Frame, x: number, y: number, z: number): [number, number, number] =>
  [f.origin[0] + f.right[0] * x + f.fwd[0] * z, f.origin[1] + y, f.origin[2] + f.right[1] * x + f.fwd[1] * z];

/** The ground around the build site, as relative heights every 4 blocks (rows = forward, cols = right). */
export function terrain(w: World, f: Frame): string {
  const rows: string[] = [];
  for (let z = 32; z >= -4; z -= 4) {
    const cells: string[] = [];
    for (let x = -16; x <= 16; x += 4) {
      const [wx, , wz] = toWorld(f, x, 0, z), g = ground(w, wx, wz, f.origin[1] + 24) - f.origin[1];
      cells.push(defs[w.id(wx, g + f.origin[1] - 1, wz)].key.includes('water') ? `${g}w` : String(g));
    }
    rows.push(`z=${z}: ${cells.join(' ')}`);
  }
  return `Ground height relative to y=0 (w = water), x from -16 to 16 step 4:\n${rows.join('\n')}`;
}

const dirIndex = (dx: number, dz: number): number => { for (let i = 0; i < 4; i++) if (FDX[i] === dx && FDZ[i] === dz) return i; return 0; };
/** A local facing as the world facing index (FDX/FDZ), or -1 for none. */
function worldFacing(f: Frame, facing: Facing): number {
  const v = facing === 'front' ? [0, 1] : facing === 'back' ? [0, -1] : facing === 'right' ? [1, 0] : facing === 'left' ? [-1, 0] : null;
  if (!v) return -1;
  return dirIndex(f.right[0] * v[0] + f.fwd[0] * v[1], f.right[1] * v[0] + f.fwd[1] * v[1]);
}

export const MAX_BLOCKS = 120000;
/** Turn a plan into world edits (last write wins), with a count of unknown block names. */
export function expand(plan: AiPlan, f: Frame): { cells: Map<string, number>; unknown: Set<string>; clipped: boolean } {
  const cells = new Map<string, number>(), unknown = new Set<string>(); let clipped = false;
  const put = (x: number, y: number, z: number, v: number): void => {
    if (Math.abs(x) > 64 || Math.abs(z) > 64 || y < -16 || y > 100) { clipped = true; return; }
    const [wx, wy, wz] = toWorld(f, x, y, z);
    if (wy < 1 || wy >= H - 1) { clipped = true; return; }
    if (cells.size >= MAX_BLOCKS && !cells.has(`${wx},${wy},${wz}`)) { clipped = true; return; }
    cells.set(`${wx},${wy},${wz}`, v);
  };
  const num = (a: unknown, i: number): number => { const n = Array.isArray(a) ? Number(a[i]) : NaN; return Number.isFinite(n) ? Math.round(n) : 0; };
  for (const op of plan.ops ?? []) {
    const key = String(op.block ?? '').toLowerCase().replace(/^minecraft:/, '').trim();
    const id = key === 'air' ? 0 : B[key];
    if (id === undefined) { unknown.add(key); continue; }
    const d = defs[id], fi = worldFacing(f, op.facing ?? 'none'), k = d.key;
    let meta = 0;
    if (k.includes('leaves')) meta = 1; // placed leaves never decay
    else if (fi >= 0 && (k.endsWith('_stairs') || k.endsWith('_door') || k === 'bed' || k.endsWith('_trapdoor') || k.endsWith('_fence_gate'))) meta = fi;
    else if (fi >= 0 && (k === 'furnace' || k === 'chest' || k === 'pumpkin' || k === 'jack_o_lantern')) meta = fi;
    else if (fi >= 0 && k.endsWith('_log')) meta = FDX[fi] !== 0 ? 1 : 2;
    const v = id === 0 ? 0 : mk(id, meta);
    const block = (x: number, y: number, z: number): void => {
      put(x, y, z, v);
      if (k.endsWith('_door')) put(x, y + 1, z, mk(id, meta | 8));
      if (k === 'bed' && fi >= 0) { const hx = op.facing === 'right' ? 1 : op.facing === 'left' ? -1 : 0, hz = op.facing === 'front' ? 1 : op.facing === 'back' ? -1 : 0; put(x + hx, y, z + hz, mk(id, meta | 4)); }
    };
    const a = [num(op.from, 0), num(op.from, 1), num(op.from, 2)], b = op.op === 'set' ? a : [num(op.to, 0), num(op.to, 1), num(op.to, 2)];
    const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])], [z0, z1] = [Math.min(a[2], b[2]), Math.max(a[2], b[2])];
    if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > MAX_BLOCKS * 2) { clipped = true; continue; }
    if (op.op === 'line') {
      const n = Math.max(x1 - x0, y1 - y0, z1 - z0, 1);
      for (let i = 0; i <= n; i++) block(Math.round(a[0] + (b[0] - a[0]) * i / n), Math.round(a[1] + (b[1] - a[1]) * i / n), Math.round(a[2] + (b[2] - a[2]) * i / n));
    } else if (op.op === 'hollow') {
      for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const shell = x === x0 || x === x1 || y === y0 || y === y1 || z === z0 || z === z1;
        if (shell) block(x, y, z); else put(x, y, z, 0);
      }
    } else for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) block(x, y, z);
  }
  return { cells, unknown, clipped };
}

/** Places queued blocks over a few seconds, lowest layer first. */
export class Builder {
  private queue: [number, number, number, number][] = [];
  private i = 0;
  constructor(private world: () => World, private fx: (x: number, y: number, z: number, v: number, n: number) => void) {}
  get busy(): boolean { return this.i < this.queue.length; }
  get left(): number { return this.queue.length - this.i; }
  start(cells: Map<string, number>, from: [number, number, number]): number {
    const list: [number, number, number, number][] = [];
    const w = this.world();
    for (const [key, v] of cells) {
      const [x, y, z] = key.split(',').map(Number);
      // A door's top half goes in with its bottom half (alone, either half would pop off).
      if (v && defs[v >> 4].door && v & 8 && cells.get(`${x},${y - 1},${z}`) === (v & ~8)) continue;
      if (w.get(x, y, z) !== v || (v && defs[v >> 4].door && !(v & 8))) list.push([x, y, z, v]);
    }
    // Air first (clearing), then bottom-up, nearest first within a layer.
    const d = (c: [number, number, number, number]): number => Math.hypot(c[0] - from[0], c[2] - from[2]);
    list.sort((a, b) => (a[3] === 0 ? 0 : 1) - (b[3] === 0 ? 0 : 1) || a[1] - b[1] || d(a) - d(b));
    this.queue = [...this.queue.slice(this.i), ...list]; this.i = 0;
    return list.length;
  }
  cancel(): void { this.queue = []; this.i = 0; }
  tick(): void {
    if (!this.busy) return;
    const w = this.world(), n = Math.max(40, Math.ceil(this.queue.length / 120));
    for (let k = 0; k < n && this.i < this.queue.length; k++) {
      const [x, y, z, v] = this.queue[this.i++];
      if (w.ready(x, z)) { w.set(x, y, z, v); if (v && defs[v >> 4].door && !(v & 8)) w.set(x, y + 1, z, v | 8); if (k % 12 === 0) this.fx(x, y, z, v, k); }
    }
    if (!this.busy) this.queue = [];
  }
}

/** Ask the server. Throws with a readable message on failure. */
export async function askAi(prompt: string, f: Frame, w: World, extra: string): Promise<AiPlan> {
  const base = defaultServerUrl().replace(/^ws/, 'http');
  const res = await fetch(`${base}/bh/ai`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(300000),
    body: JSON.stringify({ prompt, blocks: aiBlocks(), context: `${terrain(w, f)}\n${extra}` }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AiPlan> & { error?: string };
  if (!res.ok || data.error) throw new Error(data.error ?? `Server error ${res.status}`);
  return { say: String(data.say ?? ''), ops: Array.isArray(data.ops) ? data.ops : [] };
}
