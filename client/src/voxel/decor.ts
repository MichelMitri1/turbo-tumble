/**
 * Hanging decorations, as Java's hanging entities: paintings (the largest motif that fits is
 * picked at random), item frames (hold one item, 8 rotations) and banners (standing in 16
 * rotations or on a wall, swaying). They pop off when their support goes, and are saved per dimension.
 * Also the display of food cooking on a campfire.
 */
import * as T from 'three';
import { Body } from './physics';
import { B, defs, type Stack } from './blocks';
import { Entity, type Entities, type EntityHost } from './entities';
import { itemGeometry } from './render/models';
import { decorTexture, MOTIFS, BACK_UV, FRAME_RIM_UV, FRAME_BACK_UV, POLE_UV, CLOTH_UV, cuboid, edgeOf, type Motif } from './render/decor-art';
import type { Hit } from './world';
import type { DecorSave } from './storage';
import type { Campfire } from './inventory';

const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const px = (n: number): number => n / 16;
type Box3 = [number, number, number, number, number, number];
const solidAt = (h: EntityHost, x: number, y: number, z: number): boolean => defs[h.world.id(x, y, z)].solid;
/** Geometry is shared between every decoration of the same shape. */
const geoCache = new Map<string, T.BufferGeometry>();
const cached = (key: string, make: () => T.BufferGeometry): T.BufferGeometry => { let g = geoCache.get(key); if (!g) geoCache.set(key, (g = make())); return g; };
const overlap = (a: Box3, b: Box3): boolean => a[0] < b[3] - 1e-4 && a[3] > b[0] + 1e-4 && a[1] < b[4] - 1e-4 && a[4] > b[1] + 1e-4 && a[2] < b[5] - 1e-4 && a[5] > b[2] + 1e-4;

/** Point local +z along the face normal (floor/ceiling faces tip the object over). */
function orient(o: T.Object3D, face: number): void {
  const n = DIRS[face];
  if (face === 2) o.rotation.set(-Math.PI / 2, 0, 0); else if (face === 3) o.rotation.set(Math.PI / 2, 0, 0); else o.rotation.set(0, Math.atan2(n[0], n[2]), 0);
}
/** The viewer's right when looking at something on a wall facing `face`. */
const rightOf = (face: number): [number, number] => { const n = DIRS[face], a = Math.atan2(n[0], n[2]); return [Math.round(Math.cos(a)), Math.round(-Math.sin(a))]; };

/** Multiplayer: decorations are shared like blocks; only the dimension's authority pops unsupported ones. */
export const decorNet: { authority: boolean; added?(e: Hanging): void; changed?(e: Hanging): void; removed?(e: Hanging): void } = { authority: true };
export abstract class Hanging extends Entity {
  body = new Body(0.5, 0.5); obj = new T.Group(); protected mat: T.ShaderMaterial; private check = 0;
  /** Shared id across players. */
  uid = Math.random().toString(36).slice(2, 12);
  abstract readonly kind: DecorSave['k'];
  constructor(h: EntityHost, public x: number, public y: number, public z: number, public face: number) {
    super(); this.mat = h.r.makeEntityMaterial(decorTexture); this.body.set(x + 0.5, y + 0.25, z + 0.5);
  }
  /** World-space selection/collision box. */
  abstract box(): Box3;
  abstract survives(h: EntityHost): boolean;
  /** What breaking it drops (survival). */
  abstract drops(): Stack[];
  protected abstract breakSound(): string;
  /** Right click; false when nothing happened. */
  use(_h: EntityHost, _held: Stack | null, _act: HangingUser): boolean { return false; }
  /** Left click: break it (dropping itself unless in creative). */
  punch(h: EntityHost, creative: boolean): void { this.breakOff(h, !creative); }
  breakOff(h: EntityHost, drop: boolean): void {
    if (this.dead) return; this.dead = true; decorNet.removed?.(this);
    const b = this.body; h.sound.play(this.breakSound(), b.x, b.y, b.z);
    if (drop) for (const s of this.drops()) h.sim.hooks.drop(this.x, this.y, this.z, s);
  }
  /** Other hanging things it would overlap. */
  protected crowded(h: EntityHost): boolean {
    const me = this.box();
    return h.all?.().some((e) => e !== this && e instanceof Hanging && !e.dead && e.kind !== 'banner' && overlap(me, e.box())) ?? false;
  }
  tick(h: EntityHost): void {
    // Java re-checks its support every 100 ticks; block changes nearby are checked at once (onBlockChange).
    if (++this.check >= 100) { this.check = 0; if (decorNet.authority && !this.survives(h)) this.breakOff(h, true); }
  }
  override onBlockChange(h: EntityHost, x: number, y: number, z: number): void {
    if (!decorNet.authority) return;
    const b = this.box();
    if (x < b[0] - 1.5 || x > b[3] + 0.5 || y < b[1] - 1.5 || y > b[4] + 0.5 || z < b[2] - 1.5 || z > b[5] + 0.5) return;
    if (!this.survives(h)) this.breakOff(h, true);
  }
  override blasted(h: EntityHost): void { if (decorNet.authority) this.breakOff(h, true); }
  render(_a: number, h: EntityHost): void { const [s, bl] = this.lightOf(h, 0.25); this.mat.uniforms.uLightOv.value.set(s, bl); }
  abstract save(): DecorSave;
}
export interface HangingUser { creative: boolean; consume(): void }

// ── Paintings ───────────────────────────────────────────────────────────────────────────────────
export class Painting extends Hanging {
  readonly kind = 'painting' as const;
  constructor(h: EntityHost, x: number, y: number, z: number, face: number, public motif: Motif) {
    super(h, x, y, z, face);
    const m = new T.Mesh(cached(motif.key, () => cuboid([-motif.w / 2, -motif.h / 2, -px(0.5)], [motif.w, motif.h, px(1)], motif.uv, edgeOf(BACK_UV), BACK_UV)), this.mat);
    m.layers.enable(1); this.obj.add(m);
    const [cx, cy, cz] = this.center(); this.obj.position.set(cx, cy, cz); orient(this.obj, face); this.body.set(cx, cy - 0.25, cz);
  }
  private center(): [number, number, number] {
    const n = DIRS[this.face], [rx, rz] = rightOf(this.face), ow = this.motif.w % 2 === 0 ? 0.5 : 0, oh = this.motif.h % 2 === 0 ? 0.5 : 0, d = 0.5 - px(0.5);
    return [this.x + 0.5 - n[0] * d + rx * ow, this.y + 0.5 + oh, this.z + 0.5 - n[2] * d + rz * ow];
  }
  /** Covered cells: Java centres even sizes half a block to the viewer's right and up. */
  cells(): [number, number, number][] {
    const [rx, rz] = rightOf(this.face), out: [number, number, number][] = [];
    for (let a = -Math.floor((this.motif.w - 1) / 2); a <= Math.floor(this.motif.w / 2); a++) for (let b = -Math.floor((this.motif.h - 1) / 2); b <= Math.floor(this.motif.h / 2); b++) out.push([this.x + rx * a, this.y + b, this.z + rz * a]);
    return out;
  }
  box(): Box3 {
    const [cx, cy, cz] = this.center(), n = DIRS[this.face], hw = this.motif.w / 2, t = px(0.5);
    const ex = n[0] ? t : hw, ez = n[2] ? t : hw;
    return [cx - ex, cy - this.motif.h / 2, cz - ez, cx + ex, cy + this.motif.h / 2, cz + ez];
  }
  survives(h: EntityHost): boolean {
    const n = DIRS[this.face];
    for (const [x, y, z] of this.cells()) if (!solidAt(h, x - n[0], y, z - n[2]) || solidAt(h, x, y, z) || !h.world.ready(x, z)) return false;
    return !this.crowded(h);
  }
  drops(): Stack[] { return [{ id: 'painting', n: 1 }]; }
  protected breakSound(): string { return 'painting_break'; }
  save(): DecorSave { return { id: this.uid, k: 'painting', p: [this.x, this.y, this.z], f: this.face, m: this.motif.key }; }
}

// ── Item frames ─────────────────────────────────────────────────────────────────────────────────
export class ItemFrame extends Hanging {
  readonly kind = 'item_frame' as const;
  private itemMat: T.ShaderMaterial; private itemObj = new T.Group(); private shownId: string | null = null;
  constructor(h: EntityHost, x: number, y: number, z: number, face: number, public item: Stack | null = null, public rot = 0) {
    super(h, x, y, z, face);
    this.itemMat = h.r.makeObjectMaterial();
    const parts = [cached('frame0', () => cuboid([px(-5), px(-5), 0], [px(10), px(10), px(0.5)], FRAME_BACK_UV, FRAME_BACK_UV)),
      cached('frame1', () => cuboid([px(-6), px(-6), 0], [px(12), px(1), px(1)], FRAME_RIM_UV)), cached('frame2', () => cuboid([px(-6), px(5), 0], [px(12), px(1), px(1)], FRAME_RIM_UV)),
      cached('frame3', () => cuboid([px(-6), px(-5), 0], [px(1), px(10), px(1)], FRAME_RIM_UV)), cached('frame4', () => cuboid([px(5), px(-5), 0], [px(1), px(10), px(1)], FRAME_RIM_UV))];
    for (const g of parts) { const m = new T.Mesh(g, this.mat); m.layers.enable(1); this.obj.add(m); }
    this.obj.add(this.itemObj);
    const n = DIRS[face]; this.obj.position.set(x + 0.5 - n[0] * 0.5, y + 0.5 - n[1] * 0.5, z + 0.5 - n[2] * 0.5); orient(this.obj, face);
    this.body.set(x + 0.5 - n[0] * 0.45, y + 0.25 - n[1] * 0.45, z + 0.5 - n[2] * 0.45);
    this.refresh();
  }
  private refresh(): void {
    const id = this.item?.id ?? null;
    if (id !== this.shownId) {
      this.shownId = id; this.itemObj.clear();
      if (id) {
        const { geo, flat } = itemGeometry(id), m = new T.Mesh(geo, this.itemMat); m.layers.enable(1);
        m.scale.setScalar(0.5); m.position.z = flat ? px(1) + px(0.25) : 0.25; this.itemObj.add(m);
      }
      this.itemMat.uniforms.uGlint.value = this.item?.e && Object.keys(this.item.e).length ? 1 : 0;
    }
    this.itemObj.rotation.z = -this.rot * Math.PI / 4;
  }
  box(): Box3 {
    const n = DIRS[this.face], cx = this.x + 0.5 - n[0] * (0.5 - px(0.5)), cy = this.y + 0.5 - n[1] * (0.5 - px(0.5)), cz = this.z + 0.5 - n[2] * (0.5 - px(0.5)), s = px(6), t = px(0.5);
    return [cx - (n[0] ? t : s), cy - (n[1] ? t : s), cz - (n[2] ? t : s), cx + (n[0] ? t : s), cy + (n[1] ? t : s), cz + (n[2] ? t : s)];
  }
  survives(h: EntityHost): boolean { const n = DIRS[this.face]; return solidAt(h, this.x - n[0], this.y - n[1], this.z - n[2]) && !solidAt(h, this.x, this.y, this.z) && !this.crowded(h); }
  drops(): Stack[] { return [{ id: 'item_frame', n: 1 }, ...(this.item ? [this.item] : [])]; }
  protected breakSound(): string { return 'item_frame_break'; }
  /** Put the held item in (one of it), or turn the one already there by 45°. */
  override use(h: EntityHost, held: Stack | null, act: HangingUser): boolean {
    const b = this.body;
    if (this.item) { this.rot = (this.rot + 1) & 7; this.refresh(); h.sound.play('item_frame_rotate', b.x, b.y, b.z); decorNet.changed?.(this); return true; }
    if (!held) return false;
    const { n: _n, ...rest } = held; void _n; this.item = { ...rest, n: 1 }; this.rot = 0;
    if (!act.creative) act.consume();
    this.refresh(); h.sound.play('item_frame_add', b.x, b.y, b.z); decorNet.changed?.(this); return true;
  }
  /** Punching takes the item out first; an empty frame breaks. */
  override punch(h: EntityHost, creative: boolean): void {
    if (!this.item) { this.breakOff(h, !creative); return; }
    if (!creative) h.sim.hooks.drop(this.x, this.y, this.z, this.item);
    this.item = null; this.rot = 0; this.refresh(); const b = this.body; h.sound.play('item_frame_remove', b.x, b.y, b.z); decorNet.changed?.(this);
  }
  override render(a: number, h: EntityHost): void { super.render(a, h); const [s, bl] = this.lightOf(h, 0.25); this.itemMat.uniforms.uLightOv.value.set(s, bl, 0); }
  save(): DecorSave { return { id: this.uid, k: 'item_frame', p: [this.x, this.y, this.z], f: this.face, ...(this.item ? { it: this.item } : {}), ...(this.rot ? { r: this.rot } : {}) }; }
}

// ── Banners ─────────────────────────────────────────────────────────────────────────────────────
export class Banner extends Hanging {
  readonly kind = 'banner' as const;
  private cloth = new T.Group(); private phase: number;
  /** `face` 2 = standing (rotation in 16ths of a turn), otherwise hung on the wall facing `face`. */
  constructor(h: EntityHost, x: number, y: number, z: number, face: number, public color: string, public rot16 = 0) {
    super(h, x, y, z, face);
    const cloth = CLOTH_UV[color] ?? CLOTH_UV.white, add = (g: T.BufferGeometry, to: T.Object3D): void => { const m = new T.Mesh(g, this.mat); m.layers.enable(1); to.add(m); };
    const flag = cached(`flag:${color}`, () => cuboid([px(-10), px(-40), 0], [px(20), px(40), px(1)], cloth, edgeOf(cloth)));
    add(flag, this.cloth); this.obj.add(this.cloth);
    if (face === 2) {
      add(cached('pole', () => cuboid([px(-1), 0, px(-1)], [px(2), px(44), px(2)], POLE_UV)), this.obj);
      add(cached('bar', () => cuboid([px(-10), px(42), px(-1)], [px(20), px(2), px(2)], POLE_UV)), this.obj);
      this.cloth.position.set(0, px(42), px(1));
      this.obj.position.set(x + 0.5, y, z + 0.5); this.obj.rotation.set(0, rot16 * Math.PI / 8, 0);
    } else {
      const n = DIRS[face];
      add(cached('wallbar', () => cuboid([px(-10), px(6), 0], [px(20), px(2), px(2)], POLE_UV)), this.obj);
      this.cloth.position.set(0, px(6), px(1));
      this.obj.position.set(x + 0.5 - n[0] * 0.5, y + 0.5, z + 0.5 - n[2] * 0.5); orient(this.obj, face);
    }
    this.phase = ((x * 7 + y * 87 + z * 13) % 100 + 100) % 100;
  }
  /** Java's banner shapes: the block cell only (the flag above/below can't be clicked). */
  box(): Box3 {
    const { x, y, z } = this;
    if (this.face === 2) return [x + px(4), y, z + px(4), x + px(12), y + 1, z + px(12)];
    const n = DIRS[this.face], t = px(2), lo = y, hi = y + px(12.5);
    const cx = x + 0.5 - n[0] * (0.5 - t / 2), cz = z + 0.5 - n[2] * (0.5 - t / 2);
    return [cx - (n[0] ? t / 2 : 0.5), lo, cz - (n[2] ? t / 2 : 0.5), cx + (n[0] ? t / 2 : 0.5), hi, cz + (n[2] ? t / 2 : 0.5)];
  }
  survives(h: EntityHost): boolean {
    if (solidAt(h, this.x, this.y, this.z)) return false;
    if (this.face === 2) return solidAt(h, this.x, this.y - 1, this.z);
    const n = DIRS[this.face]; return solidAt(h, this.x - n[0], this.y, this.z - n[2]);
  }
  drops(): Stack[] { return [{ id: `${this.color}_banner`, n: 1 }]; }
  protected breakSound(): string { return 'painting_break'; }
  override render(a: number, h: EntityHost): void {
    super.render(a, h);
    // Java's sway: (-0.0125 + 0.01·cos(2π·t/100))·π around the top edge.
    const t = (h.time?.() ?? 0) + a + this.phase; this.cloth.rotation.x = (-0.0125 + 0.01 * Math.cos((2 * Math.PI * t) / 100)) * Math.PI;
  }
  save(): DecorSave { return { id: this.uid, k: 'banner', p: [this.x, this.y, this.z], f: this.face, c: this.color, ...(this.rot16 ? { r: this.rot16 } : {}) }; }
}

// ── Placing, picking, saving ────────────────────────────────────────────────────────────────────
const isBanner = (id: string): boolean => id.endsWith('_banner') && !id.endsWith('_pattern');
export const isHangingItem = (id: string): boolean => id === 'painting' || id === 'item_frame' || isBanner(id);
/** Place a painting / item frame / banner against the clicked face. `yaw` orients standing banners. */
export function placeHanging(ents: Entities, hit: Hit, id: string, yaw: number): boolean {
  const h = ents.h, n = DIRS[hit.face], x = hit.x + n[0], y = hit.y + n[1], z = hit.z + n[2];
  if (solidAt(h, x, y, z)) return false;
  if (id === 'painting') {
    if (hit.face === 2 || hit.face === 3) return false;
    let best: Painting[] = [], area = 0;
    for (const m of MOTIFS) {
      const p = new Painting(h, x, y, z, hit.face, m), a = m.w * m.h;
      if (a < area || !p.survives(h)) { p.dispose(); continue; }
      if (a > area) { for (const o of best) o.dispose(); best = []; area = a; }
      best.push(p);
    }
    if (!best.length) return false;
    const pick = best[Math.floor(Math.random() * best.length)];
    for (const o of best) if (o !== pick) o.dispose();
    ents.add(pick); decorNet.added?.(pick); h.sound.play('painting_place', x + 0.5, y + 0.5, z + 0.5); return true;
  }
  if (id === 'item_frame') {
    const f = new ItemFrame(h, x, y, z, hit.face);
    if (!f.survives(h)) { f.dispose(); return false; }
    ents.add(f); decorNet.added?.(f); h.sound.play('item_frame_place', x + 0.5, y + 0.5, z + 0.5); return true;
  }
  if (isBanner(id)) {
    if (hit.face === 3) return false;
    const color = id.slice(0, -'_banner'.length), rot16 = ((Math.round(yaw / (Math.PI / 8)) % 16) + 16) % 16;
    const b = new Banner(h, x, y, z, hit.face, color, hit.face === 2 ? rot16 : 0);
    if (!b.survives(h)) { b.dispose(); return false; }
    ents.add(b); decorNet.added?.(b); h.sound.block('cloth', 'place', x + 0.5, y + 0.5, z + 0.5); return true;
  }
  return false;
}
/** Nearest hanging decoration on a ray within reach. */
export function rayHanging(ents: Entities, o: number[], d: number[], reach: number): { e: Hanging; dist: number } | null {
  let best: { e: Hanging; dist: number } | null = null;
  for (const e of ents.list) {
    if (!(e instanceof Hanging) || e.dead) continue;
    const b = e.box(); let t0 = 0, t1 = reach, ok = true;
    for (let a = 0; a < 3 && ok; a++) {
      const lo = b[a] - 0.02, hi = b[a + 3] + 0.02;
      if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo || o[a] > hi) ok = false; continue; }
      let ta = (lo - o[a]) / d[a], tb = (hi - o[a]) / d[a]; if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) ok = false;
    }
    if (ok && (!best || t0 < best.dist)) best = { e, dist: t0 };
  }
  return best;
}
export const saveHanging = (ents: Entities): DecorSave[] => ents.list.filter((e): e is Hanging => e instanceof Hanging && !e.dead).map((e) => e.save());
export function loadHanging(ents: Entities, list: DecorSave[] | undefined): void {
  const h = ents.h;
  for (const d of list ?? []) {
    const [x, y, z] = d.p;
    let e: Hanging | null = null;
    if (d.k === 'painting') { const m = MOTIFS.find((q) => q.key === d.m) ?? MOTIFS[0]; e = new Painting(h, x, y, z, d.f, m); }
    else if (d.k === 'item_frame') e = new ItemFrame(h, x, y, z, d.f, d.it ?? null, d.r ?? 0);
    else if (d.k === 'banner') e = new Banner(h, x, y, z, d.f, d.c ?? 'white', d.r ?? 0);
    if (e) { if (d.id) e.uid = d.id; ents.add(e); }
  }
}

// ── Campfire food ───────────────────────────────────────────────────────────────────────────────
/** Draws the (up to four) items cooking on a campfire; dies when the campfire does. */
export class CampfireFood extends Entity {
  body = new Body(0.5, 0.5); obj = new T.Group(); private mat: T.ShaderMaterial; private shown = '';
  constructor(h: EntityHost, public x: number, public y: number, public z: number, private get: () => Campfire | undefined) {
    super(); this.mat = h.r.makeObjectMaterial(); this.body.set(x + 0.5, y + 0.5, z + 0.5); this.obj.position.set(x + 0.5, y, z + 0.5);
  }
  tick(h: EntityHost): void { const be = this.get(); if (!be || h.world.id(this.x, this.y, this.z) !== B.campfire || be.slots.every((s) => !s)) this.dead = true; }
  render(_a: number, h: EntityHost): void {
    const be = this.get(); if (!be) return;
    const key = be.slots.map((s) => s?.id ?? '').join(',');
    if (key !== this.shown) {
      this.shown = key; this.obj.clear();
      const facing = h.world.get(this.x, this.y, this.z) & 3;
      be.slots.forEach((s, i) => {
        if (!s) return;
        // Java: one item per side, lying flat on the logs, turned to face outwards.
        const dir = (i + facing) & 3, a = dir * Math.PI / 2, m = new T.Mesh(itemGeometry(s.id).geo, this.mat);
        m.layers.enable(1); m.scale.setScalar(0.375);
        const ox = [-0.3125, 0.3125, 0.3125, -0.3125][dir], oz = [-0.3125, -0.3125, 0.3125, 0.3125][dir];
        m.position.set(ox, 0.44921875, oz); m.rotation.set(-Math.PI / 2, 0, a + Math.PI / 4, 'YXZ'); this.obj.add(m);
      });
    }
    const [s, bl] = this.lightOf(h, 0.5); this.mat.uniforms.uLightOv.value.set(s, Math.max(bl, 0.9), 0);
  }
}
