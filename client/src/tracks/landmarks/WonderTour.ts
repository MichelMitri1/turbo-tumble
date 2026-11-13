import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import type { LandmarkPlacement } from '@shared/types/track';
import { SeededRandom } from '@shared/math/random';
import type { BuildContext } from '../BuildContext';
import { findClearSpot } from './placement';

/**
 * Wonder Tour set pieces:
 *   giantRoom  the giant's house round the course — wallpapered walls, a sunny window, a
 *              ceiling lamp, a rug, and furniture and toys the size of buildings
 *   carnival   a funfair at night — Ferris wheel, big top, carousel, coaster loop, lights
 */
function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}
const std = (color: string, extra: Partial<ConstructorParameters<typeof MeshStandardMaterial>[0]> = {}): MeshStandardMaterial => new MeshStandardMaterial({ color, roughness: 0.6, ...extra });
const box = (w: number, h: number, d: number, m: Material, x: number, y: number, z: number): Mesh => {
  const b = new Mesh(new BoxGeometry(w, h, d), m);
  b.position.set(x, y, z);
  return b;
};

function bounds(ctx: BuildContext): { minX: number; maxX: number; minZ: number; maxZ: number; cx: number; cz: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of ctx.path.samples) {
    minX = Math.min(minX, s.position.x);
    maxX = Math.max(maxX, s.position.x);
    minZ = Math.min(minZ, s.position.z);
    maxZ = Math.max(maxZ, s.position.z);
  }
  return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
}

/** A clear spot of `radius` near a lap fraction, `out` metres off the road. */
function spotNear(ctx: BuildContext, frac: number, side: number, out: number, radius: number): Vector3 | null {
  const f = ctx.path.frameAtSplineDistance(ctx.path.startDistance + frac * ctx.path.length);
  const from = f.position.clone().addScaledVector(f.sample.flatRight, side * (f.wallOffset + out));
  const spot = findClearSpot(ctx, from, radius, { dir: f.sample.flatRight.clone().multiplyScalar(side), margin: 6, maxDist: 260 });
  if (spot) ctx.footprints.push({ x: spot.x, z: spot.z, r: radius });
  return spot;
}

function place(ctx: BuildContext, g: Object3D, at: Vector3, yaw = 0): void {
  g.position.set(at.x, ctx.terrain.sample(at.x, at.z), at.z);
  g.rotation.y = yaw;
  g.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  ctx.add(g);
}

// ---------------------------------------------------------------- the giant's room

export function buildGiantRoom(ctx: BuildContext, _p: LandmarkPlacement): void {
  const rng = new SeededRandom(ctx.def.terrain.seed + 21);
  const b = bounds(ctx);
  const W = b.maxX - b.minX + 340;
  const D = b.maxZ - b.minZ + 340;
  const H = 320;
  // The room: wallpaper inside a huge box, skirting boards, a window full of sky, a ceiling lamp.
  const paper = tex(256, 256, (g) => {
    g.fillStyle = '#f4e4c8';
    g.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 64) {
      g.fillStyle = '#e8c8a0';
      g.fillRect(x, 0, 28, 256);
      g.fillStyle = '#d8a8b8';
      for (let y = 16; y < 256; y += 64) {
        g.beginPath();
        g.arc(x + 46, y, 6, 0, Math.PI * 2);
        g.fill();
      }
    }
  }, [W / 40, H / 40]);
  const room = new Mesh(new BoxGeometry(W, H, D), new MeshStandardMaterial({ map: paper, side: BackSide, roughness: 0.9 }));
  room.position.set(b.cx, H / 2 - 4, b.cz);
  room.receiveShadow = true;
  ctx.add(room);
  const skirting = std('#f8f4ec');
  [box(W, 14, 3, skirting, b.cx, 3, b.cz - D / 2 + 1.5), box(W, 14, 3, skirting, b.cx, 3, b.cz + D / 2 - 1.5), box(3, 14, D, skirting, b.cx - W / 2 + 1.5, 3, b.cz), box(3, 14, D, skirting, b.cx + W / 2 - 1.5, 3, b.cz)].forEach((m) => ctx.add(m));
  const sky = tex(64, 256, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#4a90e8');
    gr.addColorStop(1, '#cfe8ff');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 256);
  });
  const win = new Mesh(new PlaneGeometry(W * 0.3, H * 0.45), new MeshBasicMaterial({ map: sky }));
  win.position.set(b.cx, H * 0.5, b.cz - D / 2 + 2);
  ctx.add(win);
  const frameMat = std('#ffffff');
  [box(W * 0.3 + 10, 8, 4, frameMat, b.cx, H * 0.5 - H * 0.225, b.cz - D / 2 + 3), box(W * 0.3 + 10, 8, 4, frameMat, b.cx, H * 0.5 + H * 0.225, b.cz - D / 2 + 3), box(6, H * 0.45, 4, frameMat, b.cx, H * 0.5, b.cz - D / 2 + 3)].forEach((m) => ctx.add(m));
  const shade = new Mesh(new ConeGeometry(40, 30, 32, 1, true), std('#f4d8a8', { side: 2, emissive: '#ffd890', emissiveIntensity: 0.6 }));
  shade.position.set(b.cx, H - 40, b.cz);
  ctx.add(shade);
  ctx.add(new Mesh(new CylinderGeometry(1.2, 1.2, 40, 6), std('#333')).translateX(b.cx).translateY(H - 10).translateZ(b.cz));
  // A big round rug in the middle.
  const rug = tex(512, 512, (g) => {
    for (let r = 256; r > 0; r -= 32) {
      g.fillStyle = (r / 32) % 2 ? '#c84a5a' : '#f4d8a0';
      g.beginPath();
      g.arc(256, 256, r, 0, Math.PI * 2);
      g.fill();
    }
  });
  const rugMesh = new Mesh(new CircleGeometry(Math.min(W, D) * 0.28, 64), std('#ffffff', { map: rug, roughness: 1 }));
  rugMesh.rotation.x = -Math.PI / 2;
  rugMesh.position.set(b.cx, 0.62, b.cz);
  rugMesh.receiveShadow = true;
  ctx.add(rugMesh);

  // Furniture and toys round the course.
  const wood = std('#a8703e');
  const darkWood = std('#6a4426');
  const pieces: Array<[number, number, number, (g: Group) => void]> = [
    // [lap fraction, side, radius, builder]
    [0.12, 1, 46, (g) => {
      // Bed: frame, mattress, quilt, pillows, headboard.
      g.add(box(80, 10, 50, darkWood, 0, 5, 0), box(78, 8, 48, std('#f4f4f4'), 0, 14, 0), box(60, 2, 50, std('#5a8ae8'), 8, 19, 0), box(14, 6, 18, std('#ffffff'), -32, 21, -12), box(14, 6, 18, std('#ffffff'), -32, 21, 12), box(4, 40, 50, darkWood, -40, 20, 0));
    }],
    [0.3, -1, 40, (g) => {
      // Table with a lamp and a mug on it.
      for (const [x, z] of [[-26, -16], [26, -16], [-26, 16], [26, 16]]) g.add(box(3, 34, 3, wood, x!, 17, z!));
      g.add(box(60, 3, 38, wood, 0, 35, 0));
      g.add(box(8, 10, 8, std('#e84a4a'), 14, 41.5, 6));
      const lamp = new Mesh(new ConeGeometry(8, 9, 24, 1, true), std('#fff0c8', { emissive: '#ffd890', emissiveIntensity: 0.8, side: 2 }));
      lamp.position.set(-14, 52, -6);
      g.add(box(1, 16, 1, std('#333'), -14, 44, -6), lamp);
    }],
    [0.45, 1, 26, (g) => {
      // Alphabet blocks, stacked.
      const letters = ['A', 'B', 'C', 'K', 'Z'];
      const cols = ['#e84a4a', '#3a8ae8', '#ffd23a', '#4ac85a', '#c86aff'];
      let y = 0;
      for (let i = 0; i < 4; i++) {
        const s = 14 - i * 1.5;
        const t = tex(128, 128, (c) => {
          c.fillStyle = cols[i]!;
          c.fillRect(0, 0, 128, 128);
          c.strokeStyle = '#ffffff';
          c.lineWidth = 10;
          c.strokeRect(6, 6, 116, 116);
          c.fillStyle = '#ffffff';
          c.font = '900 90px "Arial Black", sans-serif';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(letters[i]!, 64, 70);
        });
        const blk = box(s, s, s, std('#ffffff', { map: t }), rng.range(-3, 3), y + s / 2, rng.range(-3, 3));
        blk.rotation.y = rng.range(-0.5, 0.5);
        g.add(blk);
        y += s;
      }
      g.add(box(13, 13, 13, std(cols[4]!), 20, 6.5, 6));
    }],
    [0.6, -1, 18, (g) => {
      // A striped beach ball.
      const t = tex(256, 128, (c) => {
        const cs = ['#ff4a4a', '#ffffff', '#3a8ae8', '#ffd23a', '#ffffff', '#4ac85a'];
        cs.forEach((col, i) => {
          c.fillStyle = col;
          c.fillRect((i * 256) / 6, 0, 256 / 6 + 1, 128);
        });
      });
      const ball = new Mesh(new SphereGeometry(13, 32, 24), std('#ffffff', { map: t, roughness: 0.35 }));
      ball.position.y = 13;
      ball.rotation.z = 0.4;
      g.add(ball);
    }],
    [0.72, 1, 26, (g) => {
      // A stack of books.
      const cols = ['#7a1a1a', '#1a3a6a', '#2a6a2a', '#8a6a2a'];
      let y = 0;
      cols.forEach((c, i) => {
        const h = 5 + (i % 2) * 2;
        const bk = box(34 - i * 2, h, 24 - i, std(c), 0, y + h / 2, 0);
        bk.rotation.y = rng.range(-0.25, 0.25);
        g.add(bk, box(32 - i * 2, h - 1, 0.5, std('#f4ecd8'), 0, y + h / 2, (24 - i) / 2 + 0.2));
        y += h;
      });
    }],
    [0.85, -1, 22, (g) => {
      // Teddy bear.
      const fur = std('#a8703a', { roughness: 1 });
      const add = (r: number, x: number, y: number, z: number, m: Material = fur): void => {
        const sp = new Mesh(new SphereGeometry(r, 24, 18), m);
        sp.position.set(x, y, z);
        g.add(sp);
      };
      add(11, 0, 11, 0);
      add(8, 0, 27, 0);
      add(3, -6, 34, 0);
      add(3, 6, 34, 0);
      add(3, 0, 25, 7, std('#e8c8a0'));
      add(4.5, -10, 5, 6);
      add(4.5, 10, 5, 6);
      add(0.9, -2.8, 29, 7, std('#111'));
      add(0.9, 2.8, 29, 7, std('#111'));
    }],
    [0.95, 1, 30, (g) => {
      // Crayons lying about.
      const cols = ['#e84a4a', '#3a8ae8', '#ffd23a', '#4ac85a'];
      cols.forEach((c, i) => {
        const cr = new Group();
        const body = new Mesh(new CylinderGeometry(2.4, 2.4, 40, 12), std(c));
        body.rotation.z = Math.PI / 2;
        const tip = new Mesh(new ConeGeometry(2.4, 7, 12), std(c));
        tip.rotation.z = -Math.PI / 2;
        tip.position.x = 23.5;
        cr.add(body, tip);
        cr.position.set(0, 2.4, i * 6 - 9);
        cr.rotation.y = rng.range(-0.3, 0.3);
        g.add(cr);
      });
    }],
  ];
  for (const [frac, side, radius, build] of pieces) {
    const at = spotNear(ctx, frac, side, radius + 12, radius);
    if (!at) continue;
    const g = new Group();
    build(g);
    place(ctx, g, at, rng.range(0, Math.PI * 2));
  }
}

// ---------------------------------------------------------------- the funfair

export function buildCarnival(ctx: BuildContext, _p: LandmarkPlacement): void {
  const rng = new SeededRandom(ctx.def.terrain.seed + 33);
  const bulb = (c: string): MeshBasicMaterial => new MeshBasicMaterial({ color: c });
  const steel = std('#d8d8e0', { metalness: 0.7, roughness: 0.3 });

  // Ferris wheel.
  const fw = spotNear(ctx, 0.3, 1, 70, 44);
  if (fw) {
    const g = new Group();
    const wheel = new Group();
    const R = 40;
    wheel.add(new Mesh(new TorusGeometry(R, 0.8, 8, 64), steel), new Mesh(new TorusGeometry(R * 0.4, 0.6, 8, 40), steel));
    const cabins: Mesh[] = [];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const spoke = new Mesh(new BoxGeometry(0.5, R, 0.5), steel);
      spoke.position.set((Math.cos(a) * R) / 2, (Math.sin(a) * R) / 2, 0);
      spoke.rotation.z = a - Math.PI / 2;
      wheel.add(spoke);
      const lamp = new Mesh(new SphereGeometry(0.9, 8, 6), bulb(['#ff4aa8', '#ffd23a', '#4ae8ff'][k % 3]!));
      lamp.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
      wheel.add(lamp);
      const cab = new Mesh(new BoxGeometry(4, 4, 4), std(['#e84a4a', '#3a8ae8', '#ffd23a', '#4ac85a'][k % 4]!));
      cab.position.set(Math.cos(a) * R, Math.sin(a) * R - 3, 0);
      cabins.push(cab);
      wheel.add(cab);
    }
    wheel.position.y = R + 8;
    g.add(wheel);
    for (const sx of [-1, 1]) {
      const leg = new Mesh(new BoxGeometry(1.4, R + 12, 1.4), steel);
      leg.position.set(sx * 12, (R + 8) / 2, 4);
      leg.rotation.z = sx * 0.28;
      const leg2 = leg.clone();
      leg2.position.z = -4;
      g.add(leg, leg2);
    }
    place(ctx, g, fw, rng.range(0, Math.PI));
    ctx.updatables.push({
      update: (_dt, time) => {
        wheel.rotation.z = time * 0.12;
        for (const c of cabins) c.rotation.z = -wheel.rotation.z;
      },
    });
  }

  // Big top.
  const bt = spotNear(ctx, 0.62, -1, 50, 38);
  if (bt) {
    const g = new Group();
    const stripes = tex(256, 64, (c) => {
      for (let i = 0; i < 16; i++) {
        c.fillStyle = i % 2 ? '#ffffff' : '#e8283a';
        c.fillRect(i * 16, 0, 16, 64);
      }
    });
    const wall = new Mesh(new CylinderGeometry(34, 34, 14, 48, 1, true), std('#ffffff', { map: stripes, side: 2 }));
    wall.position.y = 7;
    const roof = new Mesh(new ConeGeometry(38, 26, 48, 1, true), std('#ffffff', { map: stripes, side: 2 }));
    roof.position.y = 27;
    const flag = new Mesh(new ConeGeometry(2, 6, 3), std('#ffd23a'));
    flag.position.y = 43;
    g.add(wall, roof, flag);
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const l = new Mesh(new SphereGeometry(0.6, 6, 4), bulb(k % 2 ? '#ffd23a' : '#ffffff'));
      l.position.set(Math.cos(a) * 35, 14.5, Math.sin(a) * 35);
      g.add(l);
    }
    place(ctx, g, bt);
  }

  // Carousel.
  const cs = spotNear(ctx, 0.8, 1, 30, 16);
  if (cs) {
    const g = new Group();
    const spin = new Group();
    spin.add(new Mesh(new CylinderGeometry(13, 13, 1, 40), std('#f4e8c8')));
    const canopy = new Mesh(new ConeGeometry(15, 6, 40, 1, true), std('#e8283a', { side: 2 }));
    canopy.position.y = 10;
    spin.add(canopy);
    const horses: Mesh[] = [];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const pole = new Mesh(new CylinderGeometry(0.2, 0.2, 9, 6), std('#d8b04a', { metalness: 0.8 }));
      pole.position.set(Math.cos(a) * 10, 5, Math.sin(a) * 10);
      const horse = new Mesh(new BoxGeometry(1.2, 2, 3.4), std(['#ffffff', '#ffd8e8', '#d8ecff'][k % 3]!));
      horse.position.set(Math.cos(a) * 10, 3, Math.sin(a) * 10);
      horse.rotation.y = -a;
      horses.push(horse);
      spin.add(pole, horse);
    }
    g.add(spin, new Mesh(new CylinderGeometry(1.5, 1.5, 10, 12), std('#d8b04a', { metalness: 0.8 })).translateY(5));
    place(ctx, g, cs);
    ctx.updatables.push({
      update: (_dt, time) => {
        spin.rotation.y = time * 0.5;
        horses.forEach((h, k) => (h.position.y = 3 + Math.sin(time * 2 + k) * 0.8));
      },
    });
  }

  // A coaster loop sculpture.
  const cl = spotNear(ctx, 0.05, -1, 40, 26);
  if (cl) {
    const g = new Group();
    const loop = new Mesh(new TorusGeometry(18, 0.9, 8, 48), std('#4ae8ff', { metalness: 0.5 }));
    loop.position.y = 22;
    g.add(loop);
    for (const sx of [-1, 1]) g.add(box(1.2, 22, 1.2, steel, sx * 10, 11, 0));
    place(ctx, g, cl, rng.range(0, Math.PI));
  }
}
