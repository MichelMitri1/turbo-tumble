import * as THREE from 'three';
import { BOARD } from '../sim/board';

/**
 * Where you play — the board at regulation height (bull 1.73 m), the oche 2.37 m out:
 *   stage   the World Stage: a dark arena, a ring light round the board, LED screens with the score,
 *           a crowd in the dark beyond the stage lights
 *   pub     The Local: a wooden cabinet on a brick wall, a warm lamp, a chalk scoreboard
 *   garage  bare concrete, a strip light, pegboard and a toolbox
 * Each returns its scoreboard canvases (redrawn by the game) and its lights.
 */
export type VenueId = 'stage' | 'pub' | 'garage';
export const VENUES: Array<{ id: VenueId; name: string; blurb: string }> = [
  { id: 'stage', name: 'World Stage', blurb: 'The big night: ring light, LED screens, a packed hall.' },
  { id: 'pub', name: 'The Local', blurb: 'Wooden cabinet, chalk scoreboard, a warm lamp.' },
  { id: 'garage', name: 'Garage', blurb: 'Concrete, a strip light and your toolbox.' },
];

export interface Venue {
  group: THREE.Group;
  /** Score screens the game draws on (2D canvases mapped onto the set). */
  screens: Array<{ canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; style: 'led' | 'chalk' | 'white' }>;
  sky: string;
}

function canvasTex(w: number, h: number): { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { canvas, tex };
}

function noiseTex(base: string, spread: number, size = 256, repeat = 4, streak = 0): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  const img = g.getImageData(0, 0, size, size);
  let seed = 11;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const n = (rnd() - 0.5) * spread + (streak ? Math.sin(x * streak + Math.sin(y * 0.05) * 3) * spread * 0.4 : 0);
      img.data[i] = Math.max(0, Math.min(255, img.data[i]! + n));
      img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1]! + n));
      img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2]! + n));
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The oche: a raised strip on the floor 2.37 m from the board face. */
function oche(g: THREE.Group, color: string): void {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.61, 0.038, 0.04), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }));
  m.position.set(0, 0.019, BOARD.oche + 0.02);
  m.receiveShadow = true;
  g.add(m);
}

export function buildVenue(id: VenueId): Venue {
  const g = new THREE.Group();
  const screens: Venue['screens'] = [];
  const by = BOARD.height;
  if (id === 'stage') {
    // Stage floor, a black wall behind the board, the ring light, LED screens, the hall.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 12), new THREE.MeshStandardMaterial({ color: '#0d0f16', roughness: 0.35, metalness: 0.4 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = 3;
    floor.receiveShadow = true;
    g.add(floor);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(5, 3.4), new THREE.MeshStandardMaterial({ color: '#05060a', roughness: 0.6 }));
    wall.position.set(0, 1.7, -0.04);
    g.add(wall);
    // The ring light: an emissive torus round the board.
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.011, 12, 96), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1.3 }));
    ring.position.set(0, by, 0.12);
    g.add(ring);
    // Accent strips and the event's branding panel.
    const strip = new THREE.MeshStandardMaterial({ color: '#000', emissive: '#e7f53a', emissiveIntensity: 1.6 });
    for (const sx of [-1, 1]) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.03, 2.6, 0.02), strip);
      s.position.set(sx * 0.95, 1.6, -0.02);
      g.add(s);
    }
    // LED screens either side (the live score).
    for (const sx of [-1, 1]) {
      const { canvas, tex } = canvasTex(512, 288);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9), new THREE.MeshBasicMaterial({ map: tex }));
      scr.position.set(sx * 2.1, 2.4, 0.6);
      scr.rotation.y = -sx * 0.35;
      g.add(scr);
      screens.push({ canvas, tex, style: 'led' });
    }
    // The hall: rows of a dim crowd beyond the stage (silhouettes catching the stage light).
    const crowdMat = new THREE.MeshStandardMaterial({ color: '#1a1d27', roughness: 1 });
    const head = new THREE.SphereGeometry(0.11, 8, 6);
    const body = new THREE.BoxGeometry(0.42, 0.55, 0.25);
    const heads = new THREE.InstancedMesh(head, crowdMat, 260);
    const bodies = new THREE.InstancedMesh(body, crowdMat, 260);
    let k = 0;
    const m4 = new THREE.Matrix4();
    let seed = 5;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    for (let row = 0; row < 5; row++)
      for (let i = 0; i < 52 && k < 260; i++, k++) {
        const side = i < 26 ? -1 : 1;
        const x = side * (3.4 + row * 0.75 + rnd() * 0.1);
        const z = 0.6 + (i % 26) * 0.42 + rnd() * 0.1;
        const y = 0.35 + row * 0.35;
        m4.makeTranslation(x, y + 0.3, z);
        bodies.setMatrixAt(k, m4);
        m4.makeTranslation(x + (rnd() - 0.5) * 0.06, y + 0.68, z);
        heads.setMatrixAt(k, m4);
      }
    g.add(heads, bodies);
    // Stage lights: cones of light (fake volumetric beams) and the lamps that make them.
    const beamMat = new THREE.MeshBasicMaterial({ color: '#9fc4ff', transparent: true, opacity: 0.045, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    for (const [x, z, rot] of [[-2.6, 2.2, 0.5], [2.6, 2.2, -0.5], [-1.4, 4.5, 0.25], [1.4, 4.5, -0.25]] as const) {
      const beam = new THREE.Mesh(new THREE.ConeGeometry(0.9, 5, 24, 1, true), beamMat);
      beam.position.set(x, 3.6, z);
      beam.rotation.z = rot;
      g.add(beam);
    }
    oche(g, '#e7f53a');
    return { group: g, screens, sky: '#04050a' };
  }
  if (id === 'pub') {
    const brick = noiseTex('#7a3b2a', 40, 256, 3);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.2), new THREE.MeshStandardMaterial({ map: brick, roughness: 0.95 }));
    wall.position.set(0, 1.6, -0.06);
    g.add(wall);
    // Mortar lines.
    const mortar = new THREE.MeshStandardMaterial({ color: '#b9a891', roughness: 1 });
    for (let y = 0.075; y < 3.2; y += 0.075) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(6, 0.008, 0.002), mortar);
      l.position.set(0, y, -0.055);
      g.add(l);
    }
    const wood = noiseTex('#5a3a22', 36, 256, 2, 0.4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.6 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = 2.5;
    floor.receiveShadow = true;
    g.add(floor);
    // The cabinet: a box round the board with its doors open.
    const cab = new THREE.MeshStandardMaterial({ map: noiseTex('#6b4428', 30, 128, 1, 0.5), roughness: 0.55 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.66, 0.03), cab);
    back.position.set(0, by, -0.05);
    g.add(back);
    for (const sy of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.03, 0.09), cab);
      b.position.set(0, by + sy * 0.33, 0);
      g.add(b);
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.66, 0.09), cab);
      s.position.set(sy * 0.33, by, 0);
      g.add(s);
    }
    // Doors, open, with the chalk scoreboards inside.
    for (const sx of [-1, 1]) {
      const door = new THREE.Group();
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.66, 0.02), cab);
      panel.position.x = sx * 0.165;
      door.add(panel);
      const { canvas, tex } = canvasTex(256, 512);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.6), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
      board.position.set(sx * 0.165, 0, 0.011);
      door.add(board);
      door.position.set(sx * 0.33, by, 0.045);
      door.rotation.y = sx * -1.75;
      g.add(door);
      screens.push({ canvas, tex, style: 'chalk' });
    }
    // A warm lamp over the board.
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.14, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#1f3d2a', side: THREE.DoubleSide, roughness: 0.5 }));
    shade.position.set(0, 2.55, 0.55);
    g.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffd59a', emissiveIntensity: 3 }));
    bulb.position.set(0, 2.5, 0.55);
    g.add(bulb);
    oche(g, '#d9c8a0');
    return { group: g, screens, sky: '#1a0f08' };
  }
  // Garage.
  const conc = noiseTex('#8d8f92', 30, 256, 3);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.2), new THREE.MeshStandardMaterial({ map: conc, roughness: 0.95 }));
  wall.position.set(0, 1.6, -0.06);
  g.add(wall);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ map: noiseTex('#6e6f72', 24, 256, 4), roughness: 0.8 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = 2.5;
  floor.receiveShadow = true;
  g.add(floor);
  // Pegboard and a toolbox.
  const peg = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.8), new THREE.MeshStandardMaterial({ color: '#b48a5a', roughness: 0.9 }));
  peg.position.set(1.4, 1.6, -0.05);
  g.add(peg);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.35, 0.35), new THREE.MeshStandardMaterial({ color: '#b3261e', roughness: 0.5, metalness: 0.4 }));
  box.position.set(-1.5, 0.18, 0.4);
  box.castShadow = true;
  g.add(box);
  const tube = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.03, 0.05), new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#e8f4ff', emissiveIntensity: 2.5 }));
  tube.position.set(0, 2.45, 0.35);
  g.add(tube);
  // A whiteboard for the score.
  const { canvas, tex } = canvasTex(512, 288);
  const wb = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.45), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 }));
  wb.position.set(-1.25, 1.65, -0.045);
  g.add(wb);
  screens.push({ canvas, tex, style: 'white' });
  oche(g, '#e0e0e0');
  return { group: g, screens, sky: '#1b1d22' };
}
