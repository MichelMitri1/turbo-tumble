/**
 * Vegetation + small natural features, written through a Blocks interface so the same code grows
 * saplings in the live world and plants forests inside the generator.
 */
import { B, mk, defs, isLeaves, isLog } from './blocks';
import type { Blocks } from './gen-common';

export type Rng = () => number;
const ri = (r: Rng, a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
const soft = (v: number): boolean => v === 0 || defs[v >> 4].replaceable || isLeaves(v >> 4) || (v >> 4) === B.vine || (v >> 4) === B.snow;
const SOIL = new Set([B.grass, B.dirt, B.podzol, B.coarse_dirt, B.mycelium, B.rooted_dirt, B.moss_block, B.mud, B.farmland, B.sand, B.red_sand, B.crimson_nylium, B.warped_nylium, B.netherrack, B.soul_soil, B.end_stone, B.snow_block]);
export const canPlantOn = (id: number): boolean => SOIL.has(id);

function leaf(w: Blocks, x: number, y: number, z: number, lv: number): void { if (soft(w.get(x, y, z))) w.set(x, y, z, lv); }
function clear(w: Blocks, x: number, y0: number, z: number, y1: number, wide = 0): boolean {
  for (let y = y0; y <= y1; y++) for (let dx = -wide; dx <= wide; dx++) for (let dz = -wide; dz <= wide; dz++) { const v = w.get(x + dx, y, z + dz); if (!soft(v) && !isLog(v >> 4)) return false; }
  return true;
}
function blob(w: Blocks, x: number, y: number, z: number, rx: number, ry: number, rz: number, lv: number, r: Rng, fuzz = 0.5): void {
  for (let dy = -ry; dy <= ry; dy++) for (let dz = -rz; dz <= rz; dz++) for (let dx = -rx; dx <= rx; dx++) {
    const d = (dx / (rx + 0.5)) ** 2 + (dy / (ry + 0.5)) ** 2 + (dz / (rz + 0.5)) ** 2;
    if (d < 1 - (d > 0.6 ? r() * fuzz : 0)) leaf(w, x + dx, y + dy, z + dz, lv);
  }
}
function layer(w: Blocks, x: number, y: number, z: number, rad: number, lv: number, r: Rng, corners = 0.5): void {
  for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
    if (Math.abs(dx) === rad && Math.abs(dz) === rad && r() < corners) continue;
    leaf(w, x + dx, y, z + dz, lv);
  }
}
const log = (w: Blocks, x: number, y: number, z: number, v: number): void => { w.set(x, y, z, v); };
function dirtUnder(w: Blocks, x: number, y: number, z: number, to = B.dirt): void { const id = w.get(x, y - 1, z) >> 4; if (id === B.grass || id === B.podzol || id === B.mycelium || id === B.dirt) w.set(x, y - 1, z, mk(to)); }
function vinesAround(w: Blocks, x: number, y0: number, y1: number, z: number, r: Rng, chance: number): void {
  // Hang vines on the exposed faces of logs/leaves between y0..y1.
  for (let y = y0; y <= y1; y++) for (const [dx, dz, bit] of [[0, 1, 4], [-1, 0, 8], [0, -1, 1], [1, 0, 2]]) {
    if (r() > chance) continue;
    const vx = x + dx, vz = z + dz;
    if (w.get(vx, y, vz) !== 0) continue;
    let len = ri(r, 1, 5);
    for (let yy = y; yy > y - len && w.get(vx, yy, vz) === 0; yy--) w.set(vx, yy, vz, mk(B.vine, bit));
  }
}

export type TreeKind = 'oak' | 'fancy_oak' | 'swamp_oak' | 'birch' | 'tall_birch' | 'spruce' | 'pine' | 'mega_spruce' | 'mega_pine' | 'jungle' | 'mega_jungle' | 'jungle_bush' | 'dark_oak' | 'pale_oak' | 'acacia' | 'cherry' | 'mangrove' | 'azalea' | 'huge_red_mushroom' | 'huge_brown_mushroom' | 'crimson_fungus' | 'warped_fungus' | 'chorus';

/** Grow a tree with its base log at (x, y, z). Returns false if there was no room. */
export function tree(w: Blocks, kind: TreeKind, x: number, y: number, z: number, r: Rng): boolean {
  switch (kind) {
    case 'oak': case 'birch': case 'tall_birch': case 'swamp_oak': {
      const h = kind === 'oak' ? ri(r, 4, 6) : kind === 'birch' ? ri(r, 5, 7) : kind === 'tall_birch' ? ri(r, 8, 10) : ri(r, 5, 8);
      if (!clear(w, x, y + 1, z, y + h + 1)) return false;
      const lg = mk(kind === 'oak' || kind === 'swamp_oak' ? B.oak_log : B.birch_log), lv = mk(kind === 'oak' || kind === 'swamp_oak' ? B.oak_leaves : B.birch_leaves), top = y + h, wide = kind === 'swamp_oak' ? 3 : 2;
      for (let ly = -3; ly <= 1; ly++) {
        if (ly === -3 && kind !== 'swamp_oak') continue;
        const rad = ly < 0 ? wide : 1;
        layer(w, x, top + ly, z, rad, lv, r, ly === 1 ? 1 : 0.5);
      }
      for (let yy = y; yy <= top; yy++) log(w, x, yy, z, lg);
      dirtUnder(w, x, y, z);
      if (kind === 'swamp_oak') vinesAround(w, x, top - 1, top, z, r, 0.25);
      return true;
    }
    case 'fancy_oak': {
      const h = ri(r, 9, 13);
      if (!clear(w, x, y + 1, z, y + h + 1)) return false;
      const lg = mk(B.oak_log), lv = mk(B.oak_leaves);
      for (let yy = y; yy <= y + h; yy++) log(w, x, yy, z, lg);
      blob(w, x, y + h, z, 2, 2, 2, lv, r);
      const n = ri(r, 3, 5);
      for (let i = 0; i < n; i++) {
        const by = y + ri(r, Math.floor(h * 0.4), h - 2), a = r() * Math.PI * 2, len = ri(r, 2, 4);
        let bx = x, bz = z, yy = by;
        for (let k = 0; k < len; k++) { bx += Math.round(Math.cos(a) * 0.8 + (r() - 0.5) * 0.5); bz += Math.round(Math.sin(a) * 0.8 + (r() - 0.5) * 0.5); if (k % 2 === 1) yy++; if (soft(w.get(bx, yy, bz))) log(w, bx, yy, bz, mk(B.oak_log, Math.abs(Math.cos(a)) > 0.7 ? 1 : 2)); }
        blob(w, bx, yy + 1, bz, 2, 2, 2, lv, r);
      }
      dirtUnder(w, x, y, z);
      return true;
    }
    case 'spruce': case 'pine': {
      const h = kind === 'spruce' ? ri(r, 7, 11) : ri(r, 9, 14);
      if (!clear(w, x, y + 1, z, y + h + 1)) return false;
      const lg = mk(B.spruce_log), lv = mk(B.spruce_leaves), top = y + h;
      leaf(w, x, top + 1, z, lv);
      if (kind === 'spruce') {
        let rad = 1;
        for (let yy = top; yy >= y + 2 + ri(r, 0, 1); yy--) {
          for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) if (Math.abs(dx) + Math.abs(dz) <= rad + (rad > 1 ? 1 : 0)) leaf(w, x + dx, yy, z + dz, lv);
          rad = rad === 1 ? Math.min(3, 2 + Math.floor((top - yy) / 5)) : 1;
        }
      } else {
        const crown = ri(r, 3, 5);
        for (let i = 0; i < crown; i++) { const rad = i === 0 ? 1 : i % 2 ? 2 : 1; layer(w, x, top - i, z, rad, lv, r, 0.7); }
      }
      for (let yy = y; yy <= top; yy++) log(w, x, yy, z, lg);
      dirtUnder(w, x, y, z, B.podzol);
      return true;
    }
    case 'mega_spruce': case 'mega_pine': {
      const h = ri(r, 20, 30);
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (!clear(w, x + dx, y + 1, z + dz, y + h + 1)) return false;
      const lg = mk(B.spruce_log), lv = mk(B.spruce_leaves), top = y + h, start = kind === 'mega_spruce' ? Math.floor(h * 0.35) : h - ri(r, 5, 8);
      for (let yy = top + 1; yy >= y + start; yy--) {
        const t = (top - yy) / (h - start), rad = Math.max(1, Math.round((kind === 'mega_spruce' ? 1 + t * 4 : 2 + t * 2) + (((top - yy) % 2) ? 0.6 : -0.6)));
        for (let dz = -rad; dz <= rad + 1; dz++) for (let dx = -rad; dx <= rad + 1; dx++) { const ex = dx - 0.5, ez = dz - 0.5; if (ex * ex + ez * ez <= (rad + 0.4) ** 2) leaf(w, x + dx, yy, z + dz, lv); }
      }
      for (let yy = y; yy <= top; yy++) for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) log(w, x + dx, yy, z + dz, lg);
      for (let dz = -2; dz <= 3; dz++) for (let dx = -2; dx <= 3; dx++) { const id = w.get(x + dx, y - 1, z + dz) >> 4; if ((id === B.grass || id === B.dirt) && r() < 0.8) w.set(x + dx, y - 1, z + dz, mk(B.podzol)); }
      return true;
    }
    case 'jungle': case 'jungle_bush': {
      const h = kind === 'jungle' ? ri(r, 5, 9) : 1;
      if (!clear(w, x, y + 1, z, y + h + 1)) return false;
      const lg = mk(B.jungle_log), lv = mk(kind === 'jungle' ? B.jungle_leaves : B.oak_leaves), top = y + h;
      if (kind === 'jungle') { for (let ly = -2; ly <= 1; ly++) layer(w, x, top + ly, z, ly < 0 ? 2 : 1, lv, r, ly === 1 ? 1 : 0.4); }
      else { layer(w, x, top, z, 2, lv, r, 0.5); layer(w, x, top + 1, z, 1, lv, r, 0.5); }
      for (let yy = y; yy <= top; yy++) log(w, x, yy, z, lg);
      dirtUnder(w, x, y, z);
      if (kind === 'jungle') { vinesAround(w, x, y + 2, top, z, r, 0.3); if (r() < 0.3) { const f = ri(r, 0, 3); const cx = x + [0, -1, 0, 1][f], cz = z + [1, 0, -1, 0][f]; if (w.get(cx, y + 2, cz) === 0) w.set(cx, y + 2, cz, mk(B.cocoa, f)); } }
      return true;
    }
    case 'mega_jungle': {
      const h = ri(r, 20, 30);
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (!clear(w, x + dx, y + 1, z + dz, y + h + 1)) return false;
      const lg = mk(B.jungle_log), lv = mk(B.jungle_leaves), top = y + h;
      for (let yy = y; yy <= top; yy++) for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) log(w, x + dx, yy, z + dz, lg);
      blob(w, x, top, z, 4, 2, 4, lv, r, 0.3); blob(w, x + 1, top + 1, z + 1, 3, 1, 3, lv, r, 0.3);
      for (let yy = y + 6; yy < top - 3; yy += ri(r, 3, 6)) {
        const a = r() * Math.PI * 2, bx = x + Math.round(Math.cos(a) * 3), bz = z + Math.round(Math.sin(a) * 3);
        for (let k = 1; k <= 3; k++) { const px = x + Math.round(Math.cos(a) * k), pz = z + Math.round(Math.sin(a) * k); if (soft(w.get(px, yy, pz))) log(w, px, yy, pz, mk(B.jungle_log, Math.abs(Math.cos(a)) > 0.7 ? 1 : 2)); }
        blob(w, bx, yy + 1, bz, 2, 1, 2, lv, r, 0.4);
      }
      vinesAround(w, x, y + 2, top, z, r, 0.45); vinesAround(w, x + 1, y + 2, top, z + 1, r, 0.45);
      return true;
    }
    case 'dark_oak': case 'pale_oak': {
      const h = ri(r, 6, 8), lg = mk(kind === 'dark_oak' ? B.dark_oak_log : B.pale_oak_log), lv = mk(kind === 'dark_oak' ? B.dark_oak_leaves : B.pale_oak_leaves);
      for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (!clear(w, x + dx, y + 1, z + dz, y + h + 1)) return false;
      const top = y + h;
      for (let yy = y; yy <= top; yy++) for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) log(w, x + dx, yy, z + dz, lg);
      for (let ly = -1; ly <= 1; ly++) { const rad = ly === 1 ? 2 : 3; for (let dz = -rad; dz <= rad + 1; dz++) for (let dx = -rad; dx <= rad + 1; dx++) { if (Math.max(Math.abs(dx - 0.5), Math.abs(dz - 0.5)) > rad + 0.5 - (ly === 0 ? 0 : 0.5) && r() < 0.5) continue; leaf(w, x + dx, top + ly, z + dz, lv); } }
      for (let i = 0; i < 3; i++) { const dx = ri(r, -2, 3), dz = ri(r, -2, 3), yy = top - ri(r, 2, 3); if (soft(w.get(x + dx, yy, z + dz))) { log(w, x + dx, yy, z + dz, lg); layer(w, x + dx, yy + 1, z + dz, 1, lv, r); } }
      dirtUnder(w, x, y, z); dirtUnder(w, x + 1, y, z); dirtUnder(w, x, y, z + 1); dirtUnder(w, x + 1, y, z + 1);
      return true;
    }
    case 'acacia': {
      const h = ri(r, 4, 6), dir = ri(r, 0, 3), ddx = [1, -1, 0, 0][dir], ddz = [0, 0, 1, -1][dir];
      if (!clear(w, x, y + 1, z, y + h + 1)) return false;
      const lv = mk(B.acacia_leaves);
      let tx = x, tz = z, yy = y;
      for (let i = 0; i < h; i++, yy++) { if (i >= h - 2) { tx += ddx; tz += ddz; } log(w, tx, yy, tz, mk(B.acacia_log)); }
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const d = Math.abs(dx) + Math.abs(dz); if (d <= 4 && Math.max(Math.abs(dx), Math.abs(dz)) <= 3 && !(Math.abs(dx) === 3 && Math.abs(dz) === 3)) leaf(w, tx + dx, yy - 1, tz + dz, lv); if (d <= 2) leaf(w, tx + dx, yy, tz + dz, lv); }
      if (r() < 0.5) { const d2 = (dir + 2) & 3, bx = x + [1, -1, 0, 0][d2] * 2, bz = z + [0, 0, 1, -1][d2] * 2, by = y + h - 3; for (let k = 1; k <= 2; k++) log(w, x + [1, -1, 0, 0][d2] * k, by + k - 1, z + [0, 0, 1, -1][d2] * k, mk(B.acacia_log, d2 < 2 ? 1 : 2)); for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) + Math.abs(dz) <= 3) leaf(w, bx + dx, by + 1, bz + dz, lv); leaf(w, bx, by + 2, bz, lv); }
      dirtUnder(w, x, y, z);
      return true;
    }
    case 'cherry': {
      const h = ri(r, 4, 6);
      if (!clear(w, x, y + 1, z, y + h + 4)) return false;
      const lg = mk(B.cherry_log), lv = mk(B.cherry_leaves);
      for (let yy = y; yy <= y + h; yy++) log(w, x, yy, z, lg);
      const n = ri(r, 2, 3);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r(), len = ri(r, 2, 4);
        let bx = x, bz = z, by = y + h;
        for (let k = 0; k < len; k++) { bx += Math.round(Math.cos(a)); bz += Math.round(Math.sin(a)); if (k % 2 === 0) by++; if (soft(w.get(bx, by, bz))) log(w, bx, by, bz, mk(B.cherry_log, Math.abs(Math.cos(a)) > 0.7 ? 1 : 2)); }
        blob(w, bx, by + 1, bz, 3, 2, 3, lv, r, 0.4);
      }
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (r() < 0.12 && w.get(x + dx, y - 1, z + dz) >> 4 === B.grass && w.get(x + dx, y, z + dz) === 0) w.set(x + dx, y, z + dz, mk(B.pink_petals));
      dirtUnder(w, x, y, z);
      return true;
    }
    case 'mangrove': {
      const h = ri(r, 5, 8), base = y + ri(r, 2, 4);
      if (!clear(w, x, y + 1, z, base + h + 1)) return false;
      const lg = mk(B.mangrove_log), lv = mk(B.mangrove_leaves), rt = mk(B.mangrove_roots);
      for (let yy = y; yy < base; yy++) log(w, x, yy, z, rt);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (r() < 0.25) continue; for (let yy = base - 1; yy >= y - 1; yy--) { const v = w.get(x + dx, yy, z + dz); if (!soft(v) && (v >> 4) !== B.water) break; w.set(x + dx, yy, z + dz, rt); } }
      for (let yy = base; yy <= base + h; yy++) log(w, x, yy, z, lg);
      blob(w, x, base + h, z, 3, 2, 3, lv, r, 0.45);
      for (let i = 0; i < 4; i++) { const dx = ri(r, -3, 3), dz = ri(r, -3, 3), yy = base + h - 3; if (w.get(x + dx, yy, z + dz) === 0 && isLeaves(w.get(x + dx, yy + 1, z + dz) >> 4)) w.set(x + dx, yy, z + dz, mk(B.mangrove_propagule)); }
      return true;
    }
    case 'azalea': {
      const h = ri(r, 4, 6);
      if (!clear(w, x, y + 1, z, y + h + 1)) return false;
      const lg = mk(B.oak_log), lv = mk(r() < 0.5 ? B.azalea_leaves : B.flowering_azalea_leaves);
      for (let yy = y; yy <= y + h; yy++) log(w, x, yy, z, lg);
      blob(w, x, y + h, z, 3, 2, 3, lv, r, 0.5);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (w.get(x + dx, y - 1, z + dz) >> 4 !== 0) w.set(x + dx, y - 1, z + dz, mk(B.rooted_dirt));
      return true;
    }
    case 'huge_red_mushroom': case 'huge_brown_mushroom': {
      const h = ri(r, 5, 8), red = kind === 'huge_red_mushroom';
      if (!clear(w, x, y + 1, z, y + h + 1, 1)) return false;
      const stem = mk(B.mushroom_stem), capB = mk(red ? B.red_mushroom_block : B.brown_mushroom_block), top = y + h;
      for (let yy = y; yy < top; yy++) log(w, x, yy, z, stem);
      if (red) {
        for (let ly = -2; ly <= 0; ly++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
          const edge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
          if (ly === 0 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
          if (ly === 0 ? true : edge && !(Math.abs(dx) === 2 && Math.abs(dz) === 2)) leaf(w, x + dx, top + ly, z + dz, capB);
        }
      } else for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (!(Math.abs(dx) === 3 && Math.abs(dz) === 3)) leaf(w, x + dx, top, z + dz, capB);
      return true;
    }
    case 'crimson_fungus': case 'warped_fungus': {
      const h = ri(r, 4, 12), crimson = kind === 'crimson_fungus';
      if (!clear(w, x, y + 1, z, y + h + 2)) return false;
      const stem = mk(crimson ? B.crimson_log : B.warped_log), cap = mk(crimson ? B.nether_wart_block : B.warped_wart_block), top = y + h;
      for (let yy = y; yy <= top; yy++) log(w, x, yy, z, stem);
      const rad = h > 8 ? 3 : 2;
      for (let ly = -2; ly <= 1; ly++) {
        const rr = ly === 1 ? 0 : ly === 0 ? rad - 1 : rad;
        for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) {
          if (Math.abs(dx) === rr && Math.abs(dz) === rr && rr > 1 && r() < 0.6) continue;
          const v = r() < (ly === -2 ? 0.14 : 0.04) ? mk(B.shroomlight) : cap;
          leaf(w, x + dx, top + ly, z + dz, v);
          if (ly === -2 && crimson && r() < 0.3) { let len = ri(r, 1, 4); for (let yy = top - 3; yy > top - 3 - len && w.get(x + dx, yy, z + dz) === 0; yy--) w.set(x + dx, yy, z + dz, mk(B.weeping_vines)); }
        }
      }
      return true;
    }
    case 'chorus': {
      const grow = (px: number, py: number, pz: number, depth: number): void => {
        const h = ri(r, 1, 4);
        for (let i = 0; i < h; i++) { if (w.get(px, py + i, pz) !== 0) return; w.set(px, py + i, pz, mk(B.chorus_plant)); }
        const ty = py + h;
        if (depth >= 4 || r() < 0.25) { if (w.get(px, ty, pz) === 0) w.set(px, ty, pz, mk(B.chorus_flower, 5)); return; }
        const n = ri(r, 1, 3); let any = false;
        for (let i = 0; i < n; i++) { const d = ri(r, 0, 3), nx = px + [1, -1, 0, 0][d], nz = pz + [0, 0, 1, -1][d]; if (w.get(nx, ty - 1, nz) === 0 && w.get(nx, ty - 2, nz) === 0) { any = true; grow(nx, ty - 1, nz, depth + 1); } }
        if (!any && w.get(px, ty, pz) === 0) w.set(px, ty, pz, mk(B.chorus_flower, 5));
      };
      if (w.get(x, y, z) !== 0 || w.get(x, y - 1, z) >> 4 !== B.end_stone) return false;
      grow(x, y, z, 0);
      return true;
    }
  }
  return false;
}

/** Grow from a sapling block at (x, y, z) in the live world. */
export function growSapling(w: Blocks, id: number, x: number, y: number, z: number, r: Rng): boolean {
  const kind: Record<number, TreeKind> = { [B.oak_sapling]: 'oak', [B.birch_sapling]: 'birch', [B.spruce_sapling]: 'spruce', [B.jungle_sapling]: 'jungle', [B.dark_oak_sapling]: 'dark_oak', [B.cherry_sapling]: 'cherry', [B.pale_oak_sapling]: 'pale_oak', [B.mangrove_propagule]: 'mangrove', [B.crimson_fungus]: 'crimson_fungus', [B.warped_fungus]: 'warped_fungus', [B.red_mushroom]: 'huge_red_mushroom', [B.brown_mushroom]: 'huge_brown_mushroom', [B.azalea]: 'azalea', [B.flowering_azalea]: 'azalea' };
  const k = kind[id];
  if (!k) return false;
  // 2×2 trees need four saplings.
  if (k === 'dark_oak' || k === 'pale_oak') {
    for (const [ox, oz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) { const ok = [[0, 0], [1, 0], [0, 1], [1, 1]].every(([dx, dz]) => w.get(x + ox + dx, y, z + oz + dz) >> 4 === id); if (ok) { for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) w.set(x + ox + dx, y, z + oz + dz, 0); if (tree(w, k, x + ox, y, z + oz, r)) return true; for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) w.set(x + ox + dx, y, z + oz + dz, mk(id)); return false; } }
    return false;
  }
  w.set(x, y, z, 0);
  if (k === 'spruce' && r() < 0.3) { /* lone spruce saplings can become pines */ }
  if (tree(w, k === 'oak' && r() < 0.1 ? 'fancy_oak' : k, x, y, z, r)) return true;
  w.set(x, y, z, mk(id));
  return false;
}

/** Natural tree mix per biome (weights). */
export const BIOME_TREES: Record<number, [TreeKind, number][]> = {};
export function treeFor(table: [TreeKind, number][], r: Rng): TreeKind {
  let total = 0; for (const [, wgt] of table) total += wgt;
  let t = r() * total;
  for (const [k, wgt] of table) { t -= wgt; if (t <= 0) return k; }
  return table[0][0];
}
