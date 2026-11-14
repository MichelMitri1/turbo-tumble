/**
 * The open book floating above every nearby enchanting table: it bobs, turns to face a player
 * within three blocks and opens, flipping pages, and otherwise idly spins shut. Bookshelves that
 * power a table send runes drifting into it.
 */
import * as T from 'three';
import { B, defs } from '../blocks';
import { SHELF_OFFSETS } from '../enchant';
import type { World } from '../world';
import type { Particles } from './particles';

const coverGeo = new T.BoxGeometry(6 / 16, 10 / 16, 0.6 / 16).translate(3 / 16, 0, 0);
const pagesGeo = new T.BoxGeometry(5 / 16, 8 / 16, 1 / 16).translate(2.5 / 16, 0, 0);
const leafGeo = new T.PlaneGeometry(5 / 16, 8 / 16).translate(2.5 / 16, 0, 0);
const spineGeo = new T.BoxGeometry(0.6 / 16, 10 / 16, 2.2 / 16);

type Book = {
  x: number; y: number; z: number; group: T.Group; mats: T.MeshBasicMaterial[];
  left: T.Group; right: T.Group; leaf: T.Mesh; pagesL: T.Mesh; pagesR: T.Mesh;
  rot: number; pRot: number; open: number; pOpen: number; flip: number; pFlip: number; flipTarget: number; time: number; seen: boolean;
};
const COVER = 0x6b3a22, PAGE = 0xeee6c8, LEAF = 0xf6efd6;

export class TableBooks {
  private books = new Map<string, Book>();
  private scanT = 0;
  constructor(private scene: T.Scene) {}

  private make(x: number, y: number, z: number): Book {
    const mat = (c: number): T.MeshBasicMaterial => new T.MeshBasicMaterial({ color: c, side: T.DoubleSide });
    const mats = [mat(COVER), mat(PAGE), mat(LEAF), mat(0x4d2814)];
    const group = new T.Group(), left = new T.Group(), right = new T.Group();
    // Spine on the local Y axis; the book faces +X and opens in a V toward the reader.
    const cl = new T.Mesh(coverGeo, mats[0]), cr = new T.Mesh(coverGeo, mats[0]);
    const pagesL = new T.Mesh(pagesGeo, mats[1]), pagesR = new T.Mesh(pagesGeo, mats[1]), leaf = new T.Mesh(leafGeo, mats[2]);
    pagesL.position.set(0.5 / 16, 0, 0.8 / 16); pagesR.position.set(0.5 / 16, 0, -0.8 / 16);
    left.add(cl, pagesL); right.add(cr, pagesR);
    const spine = new T.Mesh(spineGeo, mats[3]); spine.position.x = -0.3 / 16;
    group.add(left, right, leaf, spine);
    group.position.set(x + 0.5, y + 1, z + 0.5);
    this.scene.add(group);
    return { x, y, z, group, mats, left, right, leaf, pagesL, pagesR, rot: 0, pRot: 0, open: 0, pOpen: 0, flip: 0, pFlip: 0, flipTarget: 0, time: Math.random() * 1000, seen: true };
  }
  private drop(k: string, b: Book): void { b.group.removeFromParent(); b.mats.forEach((m) => m.dispose()); this.books.delete(k); }
  clear(): void { for (const [k, b] of this.books) this.drop(k, b); }

  /** 20 Hz: find tables, animate state, and emit runes from the bookshelves that feed them. */
  tick(world: World, px: number, py: number, pz: number, particles: Particles): void {
    if (this.scanT-- <= 0) {
      this.scanT = 10;
      for (const b of this.books.values()) b.seen = false;
      const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
      for (let y = cy - 4; y <= cy + 4; y++) for (let z = cz - 12; z <= cz + 12; z++) for (let x = cx - 12; x <= cx + 12; x++) {
        if (world.id(x, y, z) !== B.enchanting_table) continue;
        const k = `${x},${y},${z}`; const b = this.books.get(k) ?? this.make(x, y, z); this.books.set(k, b); b.seen = true;
      }
      for (const [k, b] of this.books) if (!b.seen || world.id(b.x, b.y, b.z) !== B.enchanting_table) this.drop(k, b);
    }
    for (const b of this.books.values()) {
      b.pRot = b.rot; b.pOpen = b.open; b.pFlip = b.flip; b.time++;
      const dx = px - (b.x + 0.5), dz = pz - (b.z + 0.5), near = dx * dx + dz * dz + (py - b.y) ** 2 < 9;
      let target: number;
      if (near) {
        target = Math.atan2(dz, dx);
        b.open = Math.min(1, b.open + 0.1);
        if (Math.random() < 0.025) b.flipTarget += (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 3));
      } else { target = b.rot + 0.02; b.open = Math.max(0, b.open - 0.1); }
      let d = target - b.rot; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      b.rot += d * 0.4;
      b.flip += Math.max(-0.2, Math.min(0.2, (b.flipTarget - b.flip) * 0.4));
      // Runes from every shelf that actually powers this table (1 in 16 per shelf per tick).
      for (const [ox, oy, oz] of SHELF_OFFSETS) {
        if (Math.random() >= 1 / 16) continue;
        if (world.id(b.x + ox, b.y + oy, b.z + oz) !== B.bookshelf) continue;
        const mid = world.id(b.x + Math.trunc(ox / 2), b.y + oy, b.z + Math.trunc(oz / 2));
        if (mid !== 0 && !(defs[mid].replaceable && !defs[mid].solid)) continue;
        particles.glyph(b.x + ox + 0.5 + (Math.random() - 0.5) * 0.6, b.y + oy + 0.9 + Math.random() * 0.4, b.z + oz + 0.5 + (Math.random() - 0.5) * 0.6, b.x + 0.5, b.y + 1.15, b.z + 0.5);
      }
    }
  }
  render(a: number, world: World): void {
    for (const b of this.books.values()) {
      const t = b.time + a, rot = b.pRot + (b.rot - b.pRot) * a, open = b.pOpen + (b.open - b.pOpen) * a, flip = b.pFlip + (b.flip - b.pFlip) * a;
      // Hovers a little above the table top, bobbing, leaning back so the pages face up at the reader.
      b.group.position.y = b.y + 1.17 + Math.sin(t * 0.1) * 0.03;
      b.group.rotation.set(0, -rot, 0);
      b.group.rotateZ(0.35);
      const spread = 0.08 + open * 1.12;
      b.left.rotation.y = spread; b.right.rotation.y = -spread;
      const page = ((flip % 1) + 1) % 1;
      b.leaf.visible = open > 0.2; b.leaf.rotation.y = spread - page * spread * 2;
      const sky = world.sky(b.x, b.y + 1, b.z) / 15, bl = Math.max(7, world.blockLight(b.x, b.y + 1, b.z)) / 15, l = Math.max(0.3, Math.max(sky * 0.9, bl));
      b.mats[0].color.setHex(COVER).multiplyScalar(l); b.mats[1].color.setHex(PAGE).multiplyScalar(l); b.mats[2].color.setHex(LEAF).multiplyScalar(l); b.mats[3].color.setHex(0x4d2814).multiplyScalar(l);
    }
  }
}
