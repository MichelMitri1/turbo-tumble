import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
} from 'three';
import type { RoomDefinition, RoomStyle } from '@shared/types/track';
import { SeededRandom } from '@shared/math/random';
import type { BuildContext } from '../BuildContext';

/**
 * Indoor stretches: the road runs between walls under a ceiling that follow it — a
 * manor's hall, library, ballroom, portrait gallery and glass conservatory; the brass
 * works of a clock; a space station's white corridors; a mine's rock and timber.
 * (A giant's playroom is one huge room instead: see landmarks/GiantRoom.)
 */
const HEIGHT: Record<RoomStyle, number> = { hall: 12, library: 12, ballroom: 16, gallery: 12, conservatory: 14, playroom: 0, bedroom: 0, clockwork: 16, station: 9, mine: 9 };
const TILE = 10;

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D, rng: SeededRandom) => void, seed = 3): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, new SeededRandom(seed));
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function wallTexture(style: RoomStyle): CanvasTexture {
  return canvas(512, 512, (g, rng) => {
    const W = 512;
    const H = 512;
    switch (style) {
      case 'hall':
      case 'gallery': {
        g.fillStyle = style === 'hall' ? '#5a1a22' : '#24463a';
        g.fillRect(0, 0, W, H);
        // Damask diamonds.
        g.fillStyle = style === 'hall' ? 'rgba(200,120,90,0.18)' : 'rgba(170,210,160,0.15)';
        for (let y = 0; y < H * 0.72; y += 48)
          for (let x = (y / 48) % 2 ? 24 : 0; x < W; x += 48) {
            g.beginPath();
            g.moveTo(x, y - 14);
            g.lineTo(x + 10, y);
            g.lineTo(x, y + 14);
            g.lineTo(x - 10, y);
            g.fill();
          }
        // Wainscot and rail.
        g.fillStyle = '#3a2416';
        g.fillRect(0, H * 0.72, W, H * 0.28);
        g.strokeStyle = '#24160c';
        g.lineWidth = 6;
        for (let x = 10; x < W; x += 128) g.strokeRect(x, H * 0.76, 108, H * 0.2);
        g.fillStyle = '#c8a040';
        g.fillRect(0, H * 0.71, W, 8);
        g.fillRect(0, 0, W, 6);
        if (style === 'gallery') {
          // Portraits in gilt frames.
          for (const x of [64, 320]) {
            g.fillStyle = '#c8a040';
            g.fillRect(x - 8, 100, 144, 200);
            g.fillStyle = rng.pick(['#2a2018', '#1a2430', '#302018']);
            g.fillRect(x, 108, 128, 184);
            g.fillStyle = rng.pick(['#e8c8a8', '#d8b088', '#c89878']);
            g.beginPath();
            g.ellipse(x + 64, 180, 30, 40, 0, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = rng.pick(['#3a2a5a', '#5a1a1a', '#1a3a2a']);
            g.fillRect(x + 20, 230, 88, 62);
          }
        }
        break;
      }
      case 'library': {
        g.fillStyle = '#2a1a10';
        g.fillRect(0, 0, W, H);
        const shelves = 6;
        for (let r = 0; r < shelves; r++) {
          const y0 = (r / shelves) * H + 8;
          const h = H / shelves - 16;
          let x = 4;
          while (x < W - 6) {
            const bw = rng.range(8, 20);
            const bh = h * rng.range(0.72, 1);
            g.fillStyle = rng.pick(['#7a1a1a', '#1a3a5a', '#2a5a2a', '#5a3a1a', '#6a5a2a', '#3a1a4a', '#8a6a3a']);
            g.fillRect(x, y0 + h - bh, bw - 1.5, bh);
            g.fillStyle = 'rgba(232,200,120,0.6)';
            g.fillRect(x + 1, y0 + h - bh + 6, bw - 4, 2);
            x += bw;
          }
          g.fillStyle = '#4a2e1a';
          g.fillRect(0, y0 + h, W, 10);
        }
        break;
      }
      case 'ballroom': {
        g.fillStyle = '#efe4cc';
        g.fillRect(0, 0, W, H);
        for (const x of [0, 256]) {
          // Mirror panel and moulding.
          const gr = g.createLinearGradient(x, 0, x + 256, H);
          gr.addColorStop(0, '#b8c8d8');
          gr.addColorStop(0.5, '#e8f0f8');
          gr.addColorStop(1, '#a8b8c8');
          g.fillStyle = gr;
          g.fillRect(x + 50, 60, 156, 330);
          g.strokeStyle = '#c8a040';
          g.lineWidth = 10;
          g.strokeRect(x + 44, 54, 168, 342);
          g.lineWidth = 4;
          g.strokeRect(x + 30, 420, 196, 70);
        }
        g.fillStyle = '#c8a040';
        g.fillRect(0, 0, W, 14);
        g.fillRect(0, 404, W, 6);
        break;
      }
      case 'conservatory': {
        g.clearRect(0, 0, W, H);
        g.fillStyle = 'rgba(200,240,230,0.12)';
        g.fillRect(0, 0, W, H);
        g.strokeStyle = '#f4f4ee';
        g.lineWidth = 8;
        for (let x = 0; x <= W; x += 128) {
          g.beginPath();
          g.moveTo(x, 0);
          g.lineTo(x, H);
          g.stroke();
        }
        for (let y = 0; y <= H; y += 170) {
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(W, y);
          g.stroke();
        }
        // A planted bed along the foot.
        g.fillStyle = '#3a6a2a';
        for (let i = 0; i < 70; i++) {
          g.beginPath();
          g.ellipse(rng.range(0, W), H - rng.range(10, 70), rng.range(12, 30), rng.range(20, 50), 0, 0, Math.PI * 2);
          g.fill();
        }
        break;
      }
      case 'clockwork': {
        g.fillStyle = '#8a6a2a';
        g.fillRect(0, 0, W, H);
        for (let y = 0; y < H; y += 128)
          for (let x = 0; x < W; x += 128) {
            g.fillStyle = rng.pick(['#9a7a34', '#7a5a22', '#a8843a']);
            g.fillRect(x + 3, y + 3, 122, 122);
            g.fillStyle = '#5a4018';
            for (const [rx, ry] of [[12, 12], [116, 12], [12, 116], [116, 116]]) {
              g.beginPath();
              g.arc(x + rx!, y + ry!, 4, 0, Math.PI * 2);
              g.fill();
            }
          }
        g.fillStyle = '#b8642a';
        g.fillRect(0, H * 0.3, W, 14);
        g.fillRect(0, H * 0.34, W, 8);
        break;
      }
      case 'station': {
        g.fillStyle = '#e4e8ee';
        g.fillRect(0, 0, W, H);
        g.strokeStyle = '#b8c0cc';
        g.lineWidth = 3;
        for (let x = 0; x < W; x += 128) g.strokeRect(x + 2, 2, 124, H - 4);
        g.fillStyle = '#2a6ad8';
        g.fillRect(0, H * 0.78, W, 14);
        for (const x of [24, 280]) {
          g.fillStyle = '#05091a';
          g.beginPath();
          g.roundRect(x, 120, 208, 200, 30);
          g.fill();
          g.fillStyle = '#ffffff';
          for (let i = 0; i < 40; i++) g.fillRect(x + rng.range(10, 198), 120 + rng.range(10, 190), 2, 2);
          g.strokeStyle = '#8a94a4';
          g.lineWidth = 8;
          g.beginPath();
          g.roundRect(x, 120, 208, 200, 30);
          g.stroke();
        }
        break;
      }
      case 'mine': {
        g.fillStyle = '#4a3c30';
        g.fillRect(0, 0, W, H);
        for (let i = 0; i < 2600; i++) {
          g.fillStyle = rng.pick(['#5a4a3a', '#3a2e24', '#6a5644', '#2a221a']);
          g.fillRect(rng.range(0, W), rng.range(0, H), rng.range(2, 10), rng.range(2, 8));
        }
        // Glinting ore.
        for (let i = 0; i < 30; i++) {
          g.fillStyle = rng.pick(['#5affe0', '#ffd24a', '#c87aff']);
          g.beginPath();
          g.arc(rng.range(0, W), rng.range(0, H * 0.8), rng.range(2, 5), 0, Math.PI * 2);
          g.fill();
        }
        break;
      }
      default:
        g.fillStyle = '#888';
        g.fillRect(0, 0, W, H);
    }
  }, style.length * 17);
}

function ceilingTexture(style: RoomStyle): CanvasTexture {
  return canvas(256, 256, (g, rng) => {
    const S = 256;
    switch (style) {
      case 'ballroom': {
        const gr = g.createLinearGradient(0, 0, S, S);
        gr.addColorStop(0, '#8ab8e8');
        gr.addColorStop(1, '#c8e0f8');
        g.fillStyle = gr;
        g.fillRect(0, 0, S, S);
        g.fillStyle = 'rgba(255,255,255,0.7)';
        for (let i = 0; i < 10; i++) {
          g.beginPath();
          g.ellipse(rng.range(0, S), rng.range(0, S), rng.range(20, 50), rng.range(8, 18), 0, 0, Math.PI * 2);
          g.fill();
        }
        g.strokeStyle = '#c8a040';
        g.lineWidth = 10;
        g.strokeRect(0, 0, S, S);
        break;
      }
      case 'conservatory':
        g.clearRect(0, 0, S, S);
        g.strokeStyle = '#f4f4ee';
        g.lineWidth = 6;
        for (let x = 0; x <= S; x += 64) {
          g.beginPath();
          g.moveTo(x, 0);
          g.lineTo(x, S);
          g.stroke();
        }
        break;
      case 'station':
        g.fillStyle = '#d8dde4';
        g.fillRect(0, 0, S, S);
        g.fillStyle = '#ffffff';
        g.fillRect(S * 0.3, 0, S * 0.4, S * 0.18);
        g.strokeStyle = '#a8b0bc';
        g.lineWidth = 3;
        g.strokeRect(2, 2, S - 4, S - 4);
        break;
      case 'clockwork':
        g.fillStyle = '#2a2016';
        g.fillRect(0, 0, S, S);
        g.fillStyle = '#4a3420';
        g.fillRect(0, S * 0.45, S, S * 0.1);
        g.fillRect(S * 0.45, 0, S * 0.1, S);
        break;
      case 'mine':
        g.fillStyle = '#3a2e24';
        g.fillRect(0, 0, S, S);
        for (let i = 0; i < 900; i++) {
          g.fillStyle = rng.pick(['#4a3c30', '#2a221a', '#5a4a3a']);
          g.fillRect(rng.range(0, S), rng.range(0, S), rng.range(2, 8), rng.range(2, 6));
        }
        break;
      default: {
        // Coffered wood.
        g.fillStyle = '#3a2416';
        g.fillRect(0, 0, S, S);
        g.fillStyle = '#4e321e';
        for (const x of [16, 144]) for (const y of [16, 144]) g.fillRect(x, y, 96, 96);
        g.fillStyle = 'rgba(200,160,64,0.6)';
        for (const x of [16, 144]) for (const y of [16, 144]) g.fillRect(x + 44, y + 44, 8, 8);
      }
    }
  }, style.length * 31);
}

function materials(style: RoomStyle): { wall: Material; ceil: Material } {
  const glass = style === 'conservatory';
  const wallMap = wallTexture(style);
  const ceilMap = ceilingTexture(style);
  const emissive = style === 'station';
  return {
    wall: new MeshStandardMaterial({ map: wallMap, roughness: style === 'ballroom' ? 0.35 : style === 'clockwork' ? 0.4 : 0.85, metalness: style === 'clockwork' ? 0.55 : 0, side: DoubleSide, transparent: glass, depthWrite: !glass }),
    ceil: new MeshStandardMaterial({ map: ceilMap, roughness: 0.8, side: DoubleSide, transparent: glass, depthWrite: !glass, ...(emissive ? { emissive: '#ffffff', emissiveMap: ceilMap, emissiveIntensity: 0.35 } : {}) }),
  };
}

/** One room: two wall ribbons and a ceiling ribbon following the road. */
function buildRoom(ctx: BuildContext, room: RoomDefinition, out: Group): void {
  const H = HEIGHT[room.style];
  if (!H) return;
  const step = 2;
  const n = Math.max(2, Math.ceil(room.length / step));
  const frames = Array.from({ length: n + 1 }, (_, i) => ctx.path.frameAtSplineDistance(ctx.path.startDistance + room.distance + (i / n) * room.length));
  // The ceiling clears the highest road nearby (drops and climbs stay under it).
  const ys = frames.map((f) => f.position.y);
  const top = ys.map((_, i) => Math.max(...ys.slice(Math.max(0, i - 10), i + 11)) + H);
  const mats = materials(room.style);
  const wall = (side: number): BufferGeometry => {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let along = 0;
    frames.forEach((f, i) => {
      if (i) along += f.position.distanceTo(frames[i - 1]!.position);
      const off = f.wallOffset + 0.6;
      const x = f.position.x + f.sample.flatRight.x * side * off;
      const z = f.position.z + f.sample.flatRight.z * side * off;
      const y0 = f.position.y - 2;
      pos.push(x, y0, z, x, top[i]!, z);
      uv.push(along / TILE, 0, along / TILE, 1);
      if (i) {
        const a = (i - 1) * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    });
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  };
  const ceiling = (): BufferGeometry => {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let along = 0;
    frames.forEach((f, i) => {
      if (i) along += f.position.distanceTo(frames[i - 1]!.position);
      const off = f.wallOffset + 0.6;
      for (const side of [-1, 1]) pos.push(f.position.x + f.sample.flatRight.x * side * off, top[i]!, f.position.z + f.sample.flatRight.z * side * off);
      uv.push(along / TILE, 0, along / TILE, (off * 2) / TILE);
      if (i) {
        const a = (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  };
  for (const side of [-1, 1]) {
    const m = new Mesh(wall(side), mats.wall);
    m.receiveShadow = true;
    m.renderOrder = room.style === 'conservatory' ? 2 : 0;
    out.add(m);
  }
  const c = new Mesh(ceiling(), mats.ceil);
  c.receiveShadow = true;
  out.add(c);
  fixtures(ctx, room, frames, top, out);
}

/** Chandeliers, gears, light strips, timber frames, lanterns. */
function fixtures(ctx: BuildContext, room: RoomDefinition, frames: ReturnType<BuildContext['path']['frameAtSplineDistance']>[], top: number[], out: Group): void {
  const every = (m: number): number[] => {
    const out: number[] = [];
    for (let i = Math.round(m / 4); i < frames.length; i += Math.round(m / 2)) out.push(i);
    return out;
  };
  const q = new Quaternion();
  const mtx = new Matrix4();
  switch (room.style) {
    case 'hall':
    case 'ballroom':
    case 'gallery':
    case 'library': {
      const gold = new MeshStandardMaterial({ color: '#d8b04a', metalness: 0.9, roughness: 0.25 });
      const bulb = new MeshBasicMaterial({ color: '#ffe8b0' });
      const at = every(room.style === 'ballroom' ? 26 : 36);
      for (const i of at) {
        const f = frames[i]!;
        const ch = new Group();
        ch.position.set(f.position.x, top[i]! - 3.2, f.position.z);
        const ring = new Mesh(new TorusGeometry(room.style === 'ballroom' ? 2.6 : 1.8, 0.14, 6, 24), gold);
        ring.rotation.x = Math.PI / 2;
        ch.add(ring);
        const chain = new Mesh(new CylinderGeometry(0.06, 0.06, 3.2, 4), gold);
        chain.position.y = 1.6;
        ch.add(chain);
        const lights = room.style === 'ballroom' ? 12 : 8;
        for (let k = 0; k < lights; k++) {
          const a = (k / lights) * Math.PI * 2;
          const b = new Mesh(new SphereGeometry(0.22, 8, 6), bulb);
          b.position.set(Math.cos(a) * (room.style === 'ballroom' ? 2.6 : 1.8), 0.35, Math.sin(a) * (room.style === 'ballroom' ? 2.6 : 1.8));
          ch.add(b);
        }
        out.add(ch);
      }
      break;
    }
    case 'clockwork': {
      // Big gears turning on the walls.
      const brass = new MeshStandardMaterial({ color: '#c8963a', metalness: 0.9, roughness: 0.3 });
      const copper = new MeshStandardMaterial({ color: '#b8642a', metalness: 0.9, roughness: 0.35 });
      const gears: Array<{ wheel: Group; speed: number }> = [];
      every(22).forEach((i, k) => {
        const f = frames[i]!;
        const side = k % 2 ? 1 : -1;
        const r = 3 + (k % 3);
        const g = new Group();
        const wheel = new Group();
        g.add(wheel);
        const disc = new Mesh(new CylinderGeometry(r, r, 0.6, 32), k % 2 ? brass : copper);
        disc.rotation.z = Math.PI / 2;
        wheel.add(disc);
        const teeth = Math.round(r * 5);
        for (let t = 0; t < teeth; t++) {
          const a = (t / teeth) * Math.PI * 2;
          const tooth = new Mesh(new BoxGeometry(0.6, 0.9, 0.7), k % 2 ? brass : copper);
          tooth.position.set(0, Math.cos(a) * (r + 0.4), Math.sin(a) * (r + 0.4));
          tooth.rotation.x = -a;
          wheel.add(tooth);
        }
        const hub = new Mesh(new CylinderGeometry(r * 0.25, r * 0.25, 1, 16), copper);
        hub.rotation.z = Math.PI / 2;
        wheel.add(hub);
        g.position.copy(f.position).addScaledVector(f.sample.flatRight, side * (f.wallOffset + 0.1));
        g.position.y = f.position.y + r + 2.5;
        g.quaternion.copy(q.setFromUnitVectors(new Vector3(1, 0, 0), f.sample.flatRight.clone().multiplyScalar(side)));
        out.add(g);
        gears.push({ wheel, speed: (k % 2 ? 1 : -1) * (0.5 / r) * 3 });
      });
      ctx.updatables.push({ update: (_dt, time) => gears.forEach(({ wheel, speed }) => void (wheel.rotation.x = time * speed)) });
      break;
    }
    case 'station': {
      // Light strips across the ceiling.
      const strip = new MeshBasicMaterial({ color: '#e8f4ff' });
      const at = every(8);
      const inst = new InstancedMesh(new BoxGeometry(1, 0.15, 0.6), strip, at.length);
      at.forEach((i, k) => {
        const f = frames[i]!;
        q.setFromUnitVectors(new Vector3(1, 0, 0), f.sample.flatRight);
        inst.setMatrixAt(k, mtx.compose(new Vector3(f.position.x, top[i]! - 0.1, f.position.z), q, new Vector3(f.wallOffset * 1.6, 1, 1)));
      });
      out.add(inst);
      break;
    }
    case 'mine': {
      // Timber frames: two posts and a cap beam every 8 m, lanterns now and then.
      const wood = new MeshStandardMaterial({ color: '#6a4a2a', roughness: 0.95 });
      const at = every(8);
      const posts = new InstancedMesh(new BoxGeometry(0.7, 1, 0.7), wood, at.length * 2);
      const caps = new InstancedMesh(new BoxGeometry(1, 0.8, 0.8), wood, at.length);
      at.forEach((i, k) => {
        const f = frames[i]!;
        const h = top[i]! - f.position.y + 2;
        q.setFromUnitVectors(new Vector3(1, 0, 0), f.sample.flatRight);
        for (const side of [-1, 1]) {
          const p = f.position.clone().addScaledVector(f.sample.flatRight, side * (f.wallOffset + 0.2));
          posts.setMatrixAt(k * 2 + (side > 0 ? 1 : 0), mtx.compose(new Vector3(p.x, f.position.y - 2 + h / 2, p.z), q, new Vector3(1, h, 1)));
        }
        caps.setMatrixAt(k, mtx.compose(new Vector3(f.position.x, top[i]! - 0.4, f.position.z), q, new Vector3((f.wallOffset + 0.6) * 2, 1, 1)));
      });
      out.add(posts, caps);
      const lantern = new MeshBasicMaterial({ color: '#ffc86a' });
      const lat = every(24);
      const lanterns = new InstancedMesh(new BoxGeometry(0.6, 0.9, 0.6), lantern, lat.length);
      lat.forEach((i, k) => {
        const f = frames[i]!;
        const p = f.position.clone().addScaledVector(f.sample.flatRight, (k % 2 ? 1 : -1) * (f.wallOffset - 0.2));
        lanterns.setMatrixAt(k, mtx.makeTranslation(p.x, top[i]! - 2.2, p.z));
      });
      out.add(lanterns);
      break;
    }
    default:
      break;
  }
}

export function buildInteriors(ctx: BuildContext): void {
  const rooms = ctx.def.rooms ?? [];
  if (!rooms.length) return;
  const g = new Group();
  g.name = 'interiors';
  for (const r of rooms) buildRoom(ctx, r, g);
  ctx.add(g);
}
