/**
 * Block behaviour at 20 ticks/s: neighbour updates (support, gravity), flowing water and lava,
 * random ticks (grass spread, crops, saplings, leaf decay, farmland…), and explosions.
 */
import { B, defs, mk, MAX_IDS, OPAQUE, isFluid, isLog, isLeaves, type Stack } from './blocks';
import { tree, type TreeKind } from './features';
import { netherFrame } from './portals';
import { H, type World } from './world';
import { items } from './items';
import { fortuneOre } from './enchant';
/** Two-part or special blocks that Silk Touch can't lift whole. */
const NO_SILK = new Set(['bed', 'spawner', 'budding_amethyst', 'reinforced_deepslate', 'frosted_ice', 'end_portal_frame', 'chorus_plant']);
const FORTUNE_UNIFORM: Record<string, number> = { redstone_ore: 99, deepslate_redstone_ore: 99, glowstone: 4, sea_lantern: 5, melon: 9 };

export interface SimHooks {
  drop(x: number, y: number, z: number, s: Stack): void;
  falling(x: number, y: number, z: number, v: number): void;
  sound(name: string, x: number, y: number, z: number, vol?: number, pitch?: number): void;
  particles(kind: string, x: number, y: number, z: number, v?: number): void;
  primeTnt(x: number, y: number, z: number, fuse: number): void;
  blast(x: number, y: number, z: number, power: number): void;
  removed(x: number, y: number, z: number, v: number): void;
}
const HX = [1, -1, 0, 0], HZ = [0, 0, 1, -1];
/** Facing → direction (0 south, 1 west, 2 north, 3 east). */
export const FDX = [0, -1, 0, 1], FDZ = [1, 0, -1, 0];
const SOIL = new Set([B.grass,B.dirt,B.farmland,B.podzol,B.coarse_dirt,B.rooted_dirt,B.mycelium,B.moss_block,B.mud]);
const isPlant = (id: number): boolean => defs[id].shape === 'cross' || defs[id].shape === 'crop';

export class Sim {
  ticks = 0;
  /** 0 in full daylight … 11 at midnight (subtracted from sky light). */
  skyDarken = 0;
  private queue: number[] = [];
  private sched = new Map<number, number[]>();
  private pending = new Set<string>();
  rand: () => number = Math.random;
  /** Multiplayer: only a dimension's authority grows crops, spreads fire and grass. */
  randomTicks = true;
  /** A heatwave: crops and saplings stop growing. */
  drought = false;
  /** Fluid that stays put (a disaster's moving wall of water): the sim leaves it alone. */
  fixed: ((x: number, y: number, z: number) => boolean) | null = null;

  constructor(public world: World, public hooks: SimHooks) {
    world.onChange = (x, y, z, old, v): void => {
      this.queue.push(x, y, z, x + 1, y, z, x - 1, y, z, x, y + 1, z, x, y - 1, z, x, y, z + 1, x, y, z - 1);
      if (old >> 4 !== v >> 4) hooks.removed(x, y, z, old);
    };
  }
  light(x: number, y: number, z: number): number { return Math.max(this.world.blockLight(x, y, z), this.world.sky(x, y, z) - this.skyDarken); }
  schedule(x: number, y: number, z: number, delay: number): void {
    const k = `${x},${y},${z}`;
    if (this.pending.has(k)) return;
    this.pending.add(k);
    const t = this.ticks + delay;
    let list = this.sched.get(t);
    if (!list) this.sched.set(t, (list = []));
    list.push(x, y, z);
  }

  /** Items a block yields. `tool` is the held item's tool kind; `tier` its harvest tier. */
  dropsFor(v: number, tool = '', tier = 0, ench?: { silk?: boolean; fortune?: number }): Stack[] {
    const d = defs[v >> 4];
    if (d.needsTool && (tool !== d.tool || tier < d.tier)) return [];
    if (ench?.silk && items[d.key]?.block === d.id && !NO_SILK.has(d.key) && !d.key.endsWith('_door')) return [{ id: d.key, n: 1 }];
    let out = d.drops ? d.drops(v & 15, tool, this.rand).filter((s) => s.n > 0) : d.item === 'air' ? [] : [{ id: d.item, n: 1 }];
    const f = ench?.fortune ?? 0;
    if (f > 0) {
      if (d.key === 'gravel') out = [{ id: this.rand() < [0.1, 0.14, 0.25, 1][Math.min(3, f)] ? 'flint' : 'gravel', n: 1 }];
      else if (d.key in FORTUNE_UNIFORM) out = out.map((s) => ({ ...s, n: Math.min(s.n + Math.floor(this.rand() * (f + 1)), d.key.includes('redstone') ? 99 : FORTUNE_UNIFORM[d.key]) }));
      else if (d.key.endsWith('_ore') || d.key === 'amethyst_cluster') out = out.map((s) => s.id === d.key ? s : { ...s, n: s.n * fortuneOre(f, this.rand) });
    }
    return out;
  }
  /** Remove a block as if broken by the world (no tool), spilling drops. */
  pop(x: number, y: number, z: number, drop = true): void {
    const v = this.world.get(x, y, z);
    if (v === 0) return;
    // Knocked off (lost its support): drops as if mined with the right tool, as in Java.
    const d = defs[v >> 4];
    if (drop) for (const s of this.dropsFor(v, d.needsTool && d.tool === 'pickaxe' ? 'pickaxe' : '', d.tier)) this.hooks.drop(x, y, z, s);
    this.world.set(x, y, z, 0);
  }

  // ── Per tick ───────────────────────────────────────────────────────────────────────────────────
  tick(px: number, pz: number): void {
    this.ticks++;
    const due = this.sched.get(this.ticks);
    if (due) {
      this.sched.delete(this.ticks);
      for (let i = 0; i < due.length; i += 3) { this.pending.delete(`${due[i]},${due[i + 1]},${due[i + 2]}`); this.fluid(due[i], due[i + 1], due[i + 2]); }
    }
    const q = this.queue; this.queue = [];
    for (let i = 0; i < q.length && i < 9000; i += 3) this.update(q[i], q[i + 1], q[i + 2]);
    if (q.length > 9000) this.queue = q.slice(9000).concat(this.queue);
    // Random ticks: 3 per 16³ section in the 7×7 chunks around the player.
    if (!this.randomTicks) return;
    const pcx = Math.floor(px) >> 4, pcz = Math.floor(pz) >> 4, w = this.world;
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const c = w.chunk(pcx + dx, pcz + dz);
      if (!c?.lit) continue;
      for (let s = 0; s < 24; s++) {
        const lx = (this.rand() * 16) | 0, lz = (this.rand() * 16) | 0, y = (((s / 3) | 0) << 4) + ((this.rand() * 16) | 0), v = c.blocks[(y << 8) | (lz << 4) | lx];
        if (v !== 0 && TICKS[v >> 4]) this.randomTick(c.cx * 16 + lx, y, c.cz * 16 + lz, v);
      }
    }
  }

  private solidTop(x: number, y: number, z: number): boolean {
    const v = this.world.get(x, y, z), id = v >> 4;
    return !!OPAQUE[id] || id === B.glass || id === B.farmland || (defs[id].key.endsWith('_slab') && (v & 1) === 1) || (defs[id].key.endsWith('_stairs') && (v & 4) === 4) || id === B.oak_fence;
  }
  /** Can this block stay where it is? */
  canStay(v: number, x: number, y: number, z: number): boolean {
    const w = this.world, id = v >> 4, m = v & 15, below = w.id(x, y - 1, z),key=defs[id].key;
    if(id===B.nether_portal)return !!netherFrame(w,x,y,z,m&1);
    if(id===B.fire||id===B.soul_fire)return defs[below].solid||HX.some((dx,i)=>defs[w.id(x+dx,y,z+HZ[i])].solid);
    if(id===B.carrots||id===B.potatoes||id===B.beetroots)return below===B.farmland;
    if(id===B.nether_wart)return below===B.soul_sand;
    if(id===B.crimson_fungus||id===B.crimson_roots)return below===B.crimson_nylium||below===B.netherrack||SOIL.has(below);
    if(id===B.warped_fungus||id===B.warped_roots||id===B.nether_sprouts)return below===B.warped_nylium||below===B.netherrack||SOIL.has(below);
    if(id===B.kelp||id===B.seagrass||key.includes('coral')&&defs[id].shape==='cross')return defs[below].solid||below===B.kelp;
    if(id===B.cave_vines)return w.id(x,y+1,z)===B.cave_vines||defs[w.id(x,y+1,z)].solid;
    if(id===B.vine||id===B.glow_lichen||id===B.hanging_roots||id===B.pointed_dripstone||id===B.chorus_plant||id===B.chorus_flower)return true;
    if(id===B.bamboo)return below===B.bamboo||SOIL.has(below)||below===B.sand;
    if(key.endsWith('_pressure_plate'))return this.solidTop(x,y-1,z)||defs[below].key.endsWith('_fence');
    if(key.endsWith('_door'))return m&8?w.id(x,y-1,z)===id:this.solidTop(x,y-1,z)&&w.id(x,y+1,z)===id;
    if (id === B.torch) return m === 0 ? this.solidTop(x, y - 1, z) : !!OPAQUE[w.id(x - FDX[m - 1], y, z - FDZ[m - 1])];
    if (id === B.ladder) return !!OPAQUE[w.id(x - FDX[m & 3], y, z - FDZ[m & 3])];
    if (id === B.wheat) return below === B.farmland;
    if (id === B.sugar_cane) return below === B.sugar_cane || ((below === B.grass || below === B.dirt || below === B.sand) && HX.some((dx, i) => w.id(x + dx, y - 1, z + HZ[i]) === B.water));
    if (id === B.cactus) return (below === B.cactus || below === B.sand || below === B.red_sand) && HX.every((dx, i) => { const n = w.id(x + dx, y, z + HZ[i]); return n === 0 || !defs[n].solid; });
    if (id === B.dead_bush) return below === B.sand || below === B.red_sand || below === B.terracotta || SOIL.has(below);
    if (id === B.red_mushroom || id === B.brown_mushroom) return !!OPAQUE[below];
    if (id === B.lily_pad) return below === B.water;
    if (id === B.snow) return !!OPAQUE[below] || isLeaves(below);
    if (id === B.bed) { const f = m & 3, s = m & 4 ? -1 : 1; return w.id(x + FDX[f] * s, y, z + FDZ[f] * s) === B.bed; }
    if (isPlant(id)) return SOIL.has(below);
    return true;
  }
  private update(x: number, y: number, z: number): void {
    const w = this.world, v = w.get(x, y, z), id = v >> 4;
    if (id === 0) return;
    const d = defs[id];
    if (d.shape === 'fluid') { this.schedule(x, y, z, id === B.water ? 5 : 30); return; }
    if (d.gravity) {
      const b = w.get(x, y - 1, z), bd = defs[b >> 4];
      if (y > 1 && (b === 0 || bd.shape === 'fluid' || (!bd.solid && bd.replaceable))) { w.set(x, y, z, 0); this.hooks.falling(x, y, z, v); }
      return;
    }
    if (id === B.farmland) { const up = w.id(x, y + 1, z); if (OPAQUE[up] || defs[up].gravity) w.set(x, y, z, mk(B.dirt)); return; }
    if (!this.canStay(v, x, y, z)) {
      // Doors and beds are one item across two cells; only one half drops it.
      this.pop(x, y, z, !(d.door && (v & 8)));
    }
  }

  // ── Fluids ─────────────────────────────────────────────────────────────────────────────────────
  private flowable(v: number): boolean {
    const id = v >> 4;
    if (id === 0) return true;
    const d = defs[id];
    return !d.solid && d.shape !== 'fluid' && !d.climbable && !d.door;
  }
  private into(x: number, y: number, z: number, id: number, level: number, down: boolean): void {
    const w = this.world, cur = w.get(x, y, z), cid = cur >> 4;
    if (isFluid(cid) && cid !== id) {
      const res = id === B.water ? ((cur & 15) === 0 ? B.obsidian : B.cobblestone) : down ? B.stone : B.cobblestone;
      w.set(x, y, z, mk(res));
      this.hooks.sound('fizz', x + 0.5, y + 0.5, z + 0.5); this.hooks.particles('smoke', x + 0.5, y + 1, z + 0.5);
      return;
    }
    if (cur !== 0 && cid !== id) for (const s of this.dropsFor(cur)) this.hooks.drop(x, y, z, s);
    w.set(x, y, z, mk(id, level));
  }
  private holeCost(x: number, y: number, z: number, id: number, depth: number, from: number, max: number): number {
    let best = 99;
    for (let d = 0; d < 4; d++) {
      if (d === (from ^ 1)) continue;
      const nx = x + HX[d], nz = z + HZ[d], nv = this.world.get(nx, y, nz);
      if (!this.flowable(nv) && !(nv >> 4 === id && (nv & 15) !== 0)) continue;
      const bv = this.world.get(nx, y - 1, nz);
      if (this.flowable(bv) || bv >> 4 === id) return depth;
      if (depth < max) best = Math.min(best, this.holeCost(nx, y, nz, id, depth + 1, d, max));
    }
    return best;
  }
  private fluid(x: number, y: number, z: number): void {
    const w = this.world, v = w.get(x, y, z), id = v >> 4;
    if (!isFluid(id) || this.fixed?.(x, y, z)) return;
    const water = id === B.water, step = water ? 1 : 2;
    let m = v & 15;
    if (m !== 0) {
      let min = 99, src = 0;
      for (let d = 0; d < 4; d++) { const nv = w.get(x + HX[d], y, z + HZ[d]); if (nv >> 4 === id) { const nm = nv & 15; if (nm === 0) src++; min = Math.min(min, nm >= 8 ? 0 : nm); } }
      let nl = min + step;
      if (w.id(x, y + 1, z) === id) nl = 8; else if (nl > 7) nl = -1;
      if (water && src >= 2) { const b = w.get(x, y - 1, z); if (OPAQUE[b >> 4] || (b >> 4 === id && (b & 15) === 0)) nl = 0; }
      if (nl !== m) { if (nl < 0) { w.set(x, y, z, 0); return; } w.set(x, y, z, mk(id, nl)); m = nl; }
    }
    const bv = w.get(x, y - 1, z), bid = bv >> 4;
    let down = false;
    if (y > 1 && (this.flowable(bv) || (isFluid(bid) && bid !== id))) { this.into(x, y - 1, z, id, 8, true); down = true; }
    else if (bid === id) { down = true; if ((bv & 15) !== 0 && (bv & 15) < 8) w.set(x, y - 1, z, mk(id, 8)); }
    if (down && m !== 0) return;
    const next = (m >= 8 ? 0 : m) + step;
    if (next > 7) return;
    const max = water ? 4 : 2, costs = [99, 99, 99, 99];
    let best = 99;
    for (let d = 0; d < 4; d++) {
      const nx = x + HX[d], nz = z + HZ[d], nv = w.get(nx, y, nz), nid = nv >> 4;
      const ok = this.flowable(nv) || (nid === id && (nv & 15) !== 0 && (nv & 15) < 8 && (nv & 15) > next) || (isFluid(nid) && nid !== id);
      if (!ok) continue;
      const b2 = w.get(nx, y - 1, nz);
      costs[d] = this.flowable(b2) || b2 >> 4 === id ? 0 : this.holeCost(nx, y, nz, id, 1, d, max);
      if (costs[d] === 99) costs[d] = 50;
      best = Math.min(best, costs[d]);
    }
    for (let d = 0; d < 4; d++) if (costs[d] === best && best < 99) this.into(x + HX[d], y, z + HZ[d], id, next, false);
  }

  // ── Random ticks ───────────────────────────────────────────────────────────────────────────────
  private randomTick(x: number, y: number, z: number, v: number): void {
    const w = this.world, id = v >> 4, r = this.rand;
    if (id === B.frosted_ice) { if (this.light(x, y + 1, z) > 11 - (v & 3)) w.set(x, y, z, (v & 3) >= 3 ? mk(B.water) : v + 1); return; }
    if (id === B.grass) {
      const up = w.get(x, y + 1, z), uid = up >> 4;
      if (OPAQUE[uid] || isFluid(uid) || (this.light(x, y + 1, z) < 4 && defs[uid].opacity > 2)) { w.set(x, y, z, mk(B.dirt)); return; }
      if (this.light(x, y + 1, z) < 9) return;
      for (let i = 0; i < 4; i++) {
        const nx = x + ((r() * 3) | 0) - 1, ny = y + ((r() * 5) | 0) - 3, nz = z + ((r() * 3) | 0) - 1;
        if (w.id(nx, ny, nz) !== B.dirt) continue;
        const a = w.id(nx, ny + 1, nz);
        if (!OPAQUE[a] && !isFluid(a) && this.light(nx, ny + 1, nz) >= 4) w.set(nx, ny, nz, mk(B.grass));
      }
    } else if ([B.wheat,B.carrots,B.potatoes,B.beetroots,B.nether_wart].includes(id)) {
      const stage = v & 15;
      const max=id===B.beetroots||id===B.nether_wart?3:7;
      if (stage >= max || this.drought || id!==B.nether_wart&&this.light(x, y, z) < 9) return;
      const wet = (w.get(x, y - 1, z) & 15) === 1;
      if (r() < (wet ? 0.3 : 0.1)) w.set(x, y, z, mk(id, stage + 1));
    } else if (id === B.farmland) {
      let near = false;
      for (let dz = -4; dz <= 4 && !near; dz++) for (let dx = -4; dx <= 4; dx++) if (w.id(x + dx, y, z + dz) === B.water || w.id(x + dx, y + 1, z + dz) === B.water) { near = true; break; }
      const m = v & 15;
      if (near) { if (m !== 1) w.set(x, y, z, mk(B.farmland, 1)); }
      else if (m === 1) w.set(x, y, z, mk(B.farmland, 0));
      else if (![B.wheat,B.carrots,B.potatoes,B.beetroots].includes(w.id(x,y+1,z))) w.set(x, y, z, mk(B.dirt));
    } else if (defs[id].key.endsWith('_sapling')||id===B.mangrove_propagule) {
      if (!this.drought && this.light(x, y + 1, z) >= 9 && r() < 0.15) this.growTree(x, y, z, defs[id].key.replace('_sapling','').replace('_propagule',''));
    } else if (isLeaves(id)) {
      if ((v & 15) === 0 && !this.nearLog(x, y, z)) this.pop(x, y, z);
    } else if (id === B.sugar_cane || id === B.cactus) {
      if (w.get(x, y + 1, z) !== 0 || r() > 0.12) return;
      let n = 1; while (w.id(x, y - n, z) === id) n++;
      if (n < 3) w.set(x, y + 1, z, mk(id));
    } else if (id === B.ice || id === B.snow) {
      if (w.blockLight(x, y, z) > 11 || w.blockLight(x, y + 1, z) > 11) w.set(x, y, z, id === B.ice ? mk(B.water) : 0);
    }
  }
  private nearLog(x: number, y: number, z: number): boolean {
    // Breadth-first through connected leaves, up to 5 steps (same reach as the original game's distance property).
    const w = this.world, seen = new Set<number>(), key = (a: number, b: number, c: number): number => ((a - x + 8) * 17 + (b - y + 8)) * 17 + (c - z + 8);
    let front = [x, y, z];
    seen.add(key(x, y, z));
    for (let dist = 0; dist < 5; dist++) {
      const next: number[] = [];
      for (let i = 0; i < front.length; i += 3) for (let d = 0; d < 6; d++) {
        const nx = front[i] + [1, -1, 0, 0, 0, 0][d], ny = front[i + 1] + [0, 0, 1, -1, 0, 0][d], nz = front[i + 2] + [0, 0, 0, 0, 1, -1][d], k = key(nx, ny, nz);
        if (seen.has(k)) continue;
        seen.add(k);
        const id = w.id(nx, ny, nz);
        if (isLog(id)) return true;
        if (isLeaves(id)) next.push(nx, ny, nz);
      }
      front = next;
    }
    return false;
  }
  growTree(x: number, y: number, z: number, kind: string): boolean {
    const w = this.world, r = this.rand, spruce = kind === 'spruce';
    if(!['oak','birch','spruce'].includes(kind)){if(y+18>=H)return false;for(let yy=y+1;yy<y+8;yy++)if(w.id(x,yy,z)!==0&&!isLeaves(w.id(x,yy,z)))return false;w.set(x,y,z,0);tree(w,kind as TreeKind,x,y,z,r);return true;}
    const th = (kind === 'oak' ? 4 : kind === 'birch' ? 5 : 6) + ((r() * 3) | 0), top = y + th - 1;
    if (top + 2 >= H) return false;
    for (let yy = y + 1; yy <= top + 1; yy++) { const id = w.id(x, yy, z); if (id !== 0 && !isLeaves(id)) return false; }
    const log = mk(B[`${kind}_log`]), lv = mk(B[`${kind}_leaves`]);
    const leaf = (ax: number, ay: number, az: number): void => { const id = w.id(ax, ay, az); if (id === 0 || defs[id].replaceable) w.set(ax, ay, az, lv); };
    w.set(x, y, z, log);
    if (spruce) {
      leaf(x, top + 1, z);
      let rad = 1;
      for (let yy = top; yy >= y + 2; yy--) {
        for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) if ((dx || dz) && Math.abs(dx) + Math.abs(dz) <= rad + (rad > 1 ? 1 : 0)) leaf(x + dx, yy, z + dz);
        rad = rad === 1 ? 2 : 1;
      }
    } else {
      for (let ly = -2; ly <= 1; ly++) {
        const rad = ly < 0 ? 2 : 1;
        for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
          if ((!dx && !dz && ly < 1) || (Math.abs(dx) === rad && Math.abs(dz) === rad && (ly === 1 || r() < 0.5))) continue;
          leaf(x + dx, top + ly, z + dz);
        }
      }
    }
    for (let yy = y + 1; yy <= top; yy++) w.set(x, yy, z, log);
    if (w.id(x, y - 1, z) === B.grass) w.set(x, y - 1, z, mk(B.dirt));
    return true;
  }

  // ── Explosions ─────────────────────────────────────────────────────────────────────────────────
  explode(x: number, y: number, z: number, power: number, drops = true): void {
    const w = this.world, R = Math.ceil(power * 1.4), cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
    this.hooks.sound('explode', x, y, z, 1, 0.8 + this.rand() * 0.3);
    this.hooks.particles('explosion', x, y, z, power);
    for (let dy = -R; dy <= R; dy++) for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const dist = Math.hypot(dx, dy, dz);
      if (dist > power * (0.85 + this.rand() * 0.5)) continue;
      const bx = cx + dx, by = cy + dy, bz = cz + dz, v = w.get(bx, by, bz), id = v >> 4;
      if (id === 0 || isFluid(id)) continue;
      const hard = defs[id].hardness;
      if (hard < 0 || hard * 0.9 > (power * 1.3 - dist) * 3.2) continue;
      if (id === B.tnt) { w.set(bx, by, bz, 0); this.hooks.primeTnt(bx, by, bz, 10 + ((this.rand() * 20) | 0)); continue; }
      if (drops && this.rand() < 1 / power) for (const s of this.dropsFor(v, defs[id].tool, 4)) this.hooks.drop(bx, by, bz, s);
      w.set(bx, by, bz, 0);
    }
    this.hooks.blast(x, y, z, power);
  }
}
const TICKS = new Uint8Array(MAX_IDS);
for (const k of ['grass', 'wheat', 'farmland', 'oak_sapling', 'birch_sapling', 'spruce_sapling', 'oak_leaves', 'birch_leaves', 'spruce_leaves', 'acacia_leaves', 'sugar_cane', 'cactus', 'ice', 'snow', 'frosted_ice']) TICKS[B[k]] = 1;

for(const d of defs)if(d.key.endsWith('_sapling')||isLeaves(d.id)||['mangrove_propagule','carrots','potatoes','beetroots','nether_wart'].includes(d.key))TICKS[d.id]=1;
