import * as THREE from 'three';
import { GRID, TARGET_RINGS, type Surface, type SurfaceId } from '../sim/world';

/**
 * Where you play — sim metres (x right, y away from you, z up) become three.js (x, z, −y):
 *   kitchen  glossy cream tiles, cabinets and a window at the far wall, sun across the floor
 *   patio    a round glass table on a stone patio at golden hour — lawn, hedge, string lights
 *   rooftop  a taped-off epoxy pad on a roof at night: parapet, water tower, the city all round
 * Plus the printed silicone mats for the Target and Tic-Tac games.
 */
export const W = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

export interface Venue {
  group: THREE.Group;
  sky: THREE.Color;
  fog: [number, number];
  /** Lights that should cast the darts' shadows. */
  key: THREE.DirectionalLight | THREE.SpotLight;
}

let seed = 11;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, colors: string[], size = 1.5): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(rnd() * colors.length)]!;
    g.globalAlpha = 0.15 + rnd() * 0.35;
    g.fillRect(rnd() * w, rnd() * h, size * (0.5 + rnd()), size * (0.5 + rnd()));
  }
  g.globalAlpha = 1;
}

function box(w: number, h: number, d: number, mat: THREE.Material, at: THREE.Vector3, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.copy(at);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

function plane(w: number, d: number, mat: THREE.Material, at: THREE.Vector3): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.copy(at);
  m.receiveShadow = true;
  return m;
}

/** Masking tape: the toss line (and the rooftop pad's border). */
function tape(len: number, at: THREE.Vector3, rotY = 0, color = '#f2dc8a'): THREE.Mesh {
  const tex = canvas(256, 16, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 256, 16);
    speckle(g, 256, 16, 200, ['#ffffff', '#c9b062'], 1);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.048), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = rotY;
  m.position.copy(at);
  m.receiveShadow = true;
  return m;
}

function sun(color: string, intensity: number, from: THREE.Vector3, target: THREE.Vector3, span = 3.5): THREE.DirectionalLight {
  const l = new THREE.DirectionalLight(color, intensity);
  l.position.copy(from);
  l.target.position.copy(target);
  l.castShadow = true;
  l.shadow.mapSize.set(2048, 2048);
  l.shadow.camera.left = -span;
  l.shadow.camera.right = span;
  l.shadow.camera.top = span;
  l.shadow.camera.bottom = -span;
  l.shadow.camera.near = 0.5;
  l.shadow.camera.far = 30;
  l.shadow.bias = -0.0003;
  l.shadow.normalBias = 0.01;
  return l;
}

/** A string of warm bulbs between two points, sagging. */
function stringLights(g: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, n: number, sag: number): void {
  const bulb = new THREE.MeshStandardMaterial({ color: '#fff1c4', emissive: '#ffcf70', emissiveIntensity: 2.4 });
  const geo = new THREE.SphereGeometry(0.03, 10, 8);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    pts.push(a.clone().lerp(b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0)));
  }
  g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#222' })));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const m = new THREE.Mesh(geo, bulb);
    m.position.copy(a.clone().lerp(b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t) - 0.04, 0)));
    g.add(m);
  }
}

function skyDome(top: string, mid: string, bottom: string, stars = 0): THREE.Mesh {
  const tex = canvas(16, 512, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, top);
    gr.addColorStop(0.42, mid);
    gr.addColorStop(0.5, bottom);
    gr.addColorStop(1, bottom);
    g.fillStyle = gr;
    g.fillRect(0, 0, 16, 512);
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(160, 32, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false }));
  if (stars) {
    const p: number[] = [];
    for (let i = 0; i < stars; i++) {
      const th = rnd() * Math.PI * 2;
      const ph = 0.1 + rnd() * 1.2;
      p.push(150 * Math.cos(ph) * Math.cos(th), 150 * Math.sin(ph), 150 * Math.cos(ph) * Math.sin(th));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    m.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: '#dfe8ff', size: 0.6, sizeAttenuation: true, fog: false })));
  }
  return m;
}

// ---------------------------------------------------------------- kitchen

function kitchen(g: THREE.Group, s: Surface): Venue['key'] {
  const tiles = canvas(
    512,
    512,
    (c) => {
      c.fillStyle = '#9a958c';
      c.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 2; y++)
        for (let x = 0; x < 2; x++) {
          const tint = 214 + Math.floor(rnd() * 10);
          c.fillStyle = `rgb(${tint},${tint - 6},${tint - 16})`;
          c.fillRect(x * 256 + 3, y * 256 + 3, 250, 250);
          speckle(c, 256, 256, 0, []);
          for (let i = 0; i < 700; i++) {
            c.fillStyle = rnd() < 0.5 ? 'rgba(170,150,120,0.18)' : 'rgba(255,255,255,0.25)';
            c.fillRect(x * 256 + 3 + rnd() * 250, y * 256 + 3 + rnd() * 250, 2, 2);
          }
        }
    },
    [7, 10],
  );
  const floor = plane(4.4, 6.6, new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.16, metalness: 0.0 }), W(0, 1.6, 0));
  g.add(floor);
  const wallMat = new THREE.MeshStandardMaterial({ color: '#cfd8c4', roughness: 0.9 });
  const back = 4.9;
  // Walls.
  const wb = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.7), wallMat);
  wb.position.copy(W(0, back, 1.35));
  wb.receiveShadow = true;
  g.add(wb);
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 2.7), wallMat);
    w.position.copy(W(sx * 2.2, 1.6, 1.35));
    w.rotation.y = -sx * (Math.PI / 2);
    w.receiveShadow = true;
    g.add(w);
    g.add(box(0.02, 0.1, 6.6, new THREE.MeshStandardMaterial({ color: '#f3f1ea' }), W(sx * 2.19, 1.6, 0.05)));
  }
  // Cabinets along the back wall: base units, a counter, uppers, the fridge.
  const cab = new THREE.MeshStandardMaterial({ color: '#2f4b5e', roughness: 0.55 });
  const counter = new THREE.MeshStandardMaterial({ color: '#efece6', roughness: 0.25 });
  const handle = new THREE.MeshStandardMaterial({ color: '#c9a86a', metalness: 1, roughness: 0.3 });
  for (let i = 0; i < 5; i++) {
    const x = -1.95 + 0.6 * i + 0.3;
    g.add(box(0.58, 0.86, 0.6, cab, W(x, back - 0.3, 0.45)));
    g.add(box(0.12, 0.012, 0.012, handle, W(x, back - 0.605, 0.78), false));
    g.add(box(0.58, 0.7, 0.34, cab, W(x, back - 0.17, 1.85)));
  }
  g.add(box(3.02, 0.04, 0.64, counter, W(-0.65, back - 0.32, 0.9)));
  g.add(box(0.1, 0.08, 0.6, new THREE.MeshStandardMaterial({ color: '#1d2a33' }), W(-0.65, back - 0.3, 0.04)));
  const steel = new THREE.MeshStandardMaterial({ color: '#c9ccd0', metalness: 0.85, roughness: 0.28 });
  g.add(box(0.8, 1.95, 0.7, steel, W(1.75, back - 0.36, 0.975)));
  g.add(box(0.02, 0.5, 0.02, handle, W(1.42, back - 0.72, 1.25), false));
  // The window over the sink (bright daylight outside).
  const glass = new THREE.MeshBasicMaterial({ color: '#dff1ff' });
  const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.75), glass);
  win.position.copy(W(-0.65, back - 0.01, 1.42));
  g.add(win);
  const frame = new THREE.MeshStandardMaterial({ color: '#f6f4ee' });
  g.add(box(1.18, 0.05, 0.05, frame, W(-0.65, back - 0.02, 1.8)), box(1.18, 0.05, 0.05, frame, W(-0.65, back - 0.02, 1.04)), box(0.04, 0.75, 0.05, frame, W(-0.65, back - 0.02, 1.42)));
  // A table and chairs at the side, a rug behind you, a plant.
  const wood = new THREE.MeshStandardMaterial({ color: '#a8754a', roughness: 0.6 });
  g.add(box(0.9, 0.04, 0.9, wood, W(-1.65, 0.6, 0.74)));
  for (const [dx, dy] of [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38]]) g.add(box(0.04, 0.72, 0.04, wood, W(-1.65 + dx!, 0.6 + dy!, 0.36)));
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.32, 16), new THREE.MeshStandardMaterial({ color: '#c66b4a', roughness: 0.8 }));
  pot.position.copy(W(1.9, 1.0, 0.16));
  pot.castShadow = true;
  g.add(pot);
  const leaves = new THREE.MeshStandardMaterial({ color: '#3f7d3a', roughness: 0.8 });
  for (let i = 0; i < 9; i++) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.14 + rnd() * 0.06, 10, 8), leaves);
    l.position.copy(W(1.9 + (rnd() - 0.5) * 0.3, 1.0 + (rnd() - 0.5) * 0.3, 0.45 + rnd() * 0.45));
    l.castShadow = true;
    g.add(l);
  }
  const rug = canvas(256, 128, (c) => {
    c.fillStyle = '#8c3b2e';
    c.fillRect(0, 0, 256, 128);
    c.strokeStyle = '#e9c27c';
    c.lineWidth = 6;
    c.strokeRect(10, 10, 236, 108);
    c.strokeStyle = '#2f4b5e';
    c.strokeRect(24, 24, 208, 80);
    speckle(c, 256, 128, 1200, ['#5d2219', '#b5574a'], 2);
  });
  g.add(plane(1.6, 0.9, new THREE.MeshStandardMaterial({ map: rug, roughness: 1 }), W(0, -0.75, 0.003)));
  // A pendant over the play area.
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.22, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#1d2a33', side: THREE.DoubleSide, roughness: 0.4 }));
  shade.position.copy(W(0, 2.6, 2.28));
  g.add(shade);
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: '#fff3d0' })).translateX(0).translateY(2.18).translateZ(-2.6));
  g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([W(0, 2.6, 2.39), W(0, 2.6, 2.7)]), new THREE.LineBasicMaterial({ color: '#111' })));
  const pendant = new THREE.PointLight('#ffd9a0', 3.2, 6, 1.6);
  pendant.position.copy(W(0, 2.6, 2.1));
  g.add(pendant);
  g.add(new THREE.HemisphereLight('#f5f7ff', '#8a7a62', 0.7));
  // Sun through a window on the right: long light across the tiles.
  const key = sun('#fff0d6', 1.9, W(4.5, 1.2, 4.2), W(0, s.home[1], 0));
  g.add(key, key.target);
  g.add(tape(0.9, W(0, 0, 0.002)));
  return key;
}

// ---------------------------------------------------------------- patio

function patio(g: THREE.Group, s: Surface): Venue['key'] {
  const grass = canvas(
    256,
    256,
    (c) => {
      c.fillStyle = '#4c7a2f';
      c.fillRect(0, 0, 256, 256);
      speckle(c, 256, 256, 9000, ['#3b6524', '#5f9138', '#6fa443', '#2f5520'], 2);
    },
    [30, 30],
  );
  g.add(plane(60, 60, new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }), W(0, 3, -0.005)));
  const stone = canvas(
    512,
    512,
    (c) => {
      c.fillStyle = '#8f877a';
      c.fillRect(0, 0, 512, 512);
      const sizes = [[0, 0, 300, 200], [300, 0, 212, 200], [0, 200, 180, 312], [180, 200, 332, 150], [180, 350, 332, 162]];
      for (const [x, y, w, h] of sizes) {
        const t = 180 + Math.floor(rnd() * 30);
        c.fillStyle = `rgb(${t},${t - 10},${t - 24})`;
        c.fillRect(x! + 4, y! + 4, w! - 8, h! - 8);
      }
      speckle(c, 512, 512, 6000, ['#6f675a', '#d6cdbb', '#9e9482'], 2);
    },
    [3, 3],
  );
  g.add(plane(5, 5.6, new THREE.MeshStandardMaterial({ map: stone, roughness: 0.9 }), W(0, 1.6, 0)));
  // The glass table.
  const sh = s.shape.kind === 'disc' ? s.shape : { cx: 0, cy: 2.35, r: 0.6 };
  const top = new THREE.Mesh(
    new THREE.CylinderGeometry(sh.r, sh.r, 0.012, 64),
    new THREE.MeshPhysicalMaterial({ color: '#cfeee8', roughness: 0.04, metalness: 0, transmission: 0.85, thickness: 0.012, transparent: true, opacity: 0.55, ior: 1.5, clearcoat: 1 }),
  );
  top.position.copy(W(sh.cx, sh.cy, s.z - 0.006));
  top.receiveShadow = true;
  g.add(top);
  const metal = new THREE.MeshStandardMaterial({ color: '#2b2b2e', metalness: 0.8, roughness: 0.35 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(sh.r, 0.012, 8, 64), metal);
  ring.rotation.x = Math.PI / 2;
  ring.position.copy(W(sh.cx, sh.cy, s.z - 0.018));
  g.add(ring);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, s.z, 10), metal);
    leg.position.copy(W(sh.cx + Math.cos(a) * sh.r * 0.85, sh.cy + Math.sin(a) * sh.r * 0.85, s.z / 2));
    leg.castShadow = true;
    g.add(leg);
  }
  // Chairs round the far side, a closed parasol, the hedge, trees.
  const wicker = new THREE.MeshStandardMaterial({ color: '#d8c49a', roughness: 0.9 });
  for (const a of [Math.PI * 0.2, Math.PI * 0.5, Math.PI * 0.8]) {
    const cx = sh.cx + Math.cos(a) * (sh.r + 0.45);
    const cy = sh.cy + Math.sin(a) * (sh.r + 0.45);
    const ch = new THREE.Group();
    ch.add(box(0.46, 0.05, 0.46, wicker, new THREE.Vector3(0, 0.45, 0)));
    ch.add(box(0.46, 0.5, 0.05, wicker, new THREE.Vector3(0, 0.72, -0.22)));
    for (const [dx, dz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) ch.add(box(0.03, 0.45, 0.03, metal, new THREE.Vector3(dx!, 0.225, dz!)));
    ch.position.copy(W(cx, cy, 0));
    ch.rotation.y = Math.atan2(cx - sh.cx, -(cy - sh.cy)) + Math.PI;
    g.add(ch);
  }
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 8), metal);
  pole.position.copy(W(1.6, 3.1, 1.2));
  g.add(pole);
  const furl = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.1, 12), new THREE.MeshStandardMaterial({ color: '#f1e3c4', roughness: 0.8 }));
  furl.position.copy(W(1.6, 3.1, 1.75));
  furl.rotation.x = Math.PI;
  furl.castShadow = true;
  g.add(furl);
  const hedge = canvas(128, 128, (c) => {
    c.fillStyle = '#2c5a24';
    c.fillRect(0, 0, 128, 128);
    speckle(c, 128, 128, 3000, ['#1f4419', '#3d7a2e', '#4f8f3a'], 3);
  }, [8, 1]);
  const hedgeMat = new THREE.MeshStandardMaterial({ map: hedge, roughness: 1 });
  g.add(box(12, 1.3, 0.8, hedgeMat, W(0, 6.2, 0.65)));
  for (const sx of [-1, 1]) {
    const h = box(0.8, 1.3, 8, hedgeMat, W(sx * 4.6, 2.5, 0.65));
    g.add(h);
  }
  const bark = new THREE.MeshStandardMaterial({ color: '#5a4030', roughness: 1 });
  const foliage = new THREE.MeshStandardMaterial({ color: '#3d6e2c', roughness: 1 });
  for (const [x, y, r] of [[-5.5, 9, 1.8], [4.5, 10, 2.2], [9, 6, 1.6], [-9, 5, 2]] as const) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 3, 8), bark);
    t.position.copy(W(x, y, 1.5));
    g.add(t);
    const f = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), foliage);
    f.position.copy(W(x, y, 3 + r * 0.7));
    f.castShadow = true;
    g.add(f);
  }
  // String lights from the house corner to the trees.
  stringLights(g, W(-2.4, -0.4, 2.6), W(-1.2, 5.6, 2.4), 18, 0.35);
  stringLights(g, W(2.4, -0.4, 2.6), W(1.2, 5.6, 2.4), 18, 0.35);
  g.add(skyDome('#3c5ea8', '#f7a46b', '#ffd9a0'));
  g.add(new THREE.HemisphereLight('#ffd7b0', '#4c6a33', 0.9));
  const key = sun('#ffc58a', 3.0, W(-6, 9, 3.6), W(0, sh.cy, 0.74), 3);
  g.add(key, key.target);
  // Warm bounce from the low sun.
  const fill = new THREE.PointLight('#ffb070', 2, 8);
  fill.position.copy(W(0, 0.5, 2.2));
  g.add(fill);
  g.add(tape(0.9, W(0, 0, 0.003), 0, '#e8e2d2'));
  return key;
}

// ---------------------------------------------------------------- rooftop

function rooftop(g: THREE.Group, s: Surface): Venue['key'] {
  const conc = canvas(
    256,
    256,
    (c) => {
      c.fillStyle = '#4a4c52';
      c.fillRect(0, 0, 256, 256);
      speckle(c, 256, 256, 8000, ['#3a3c41', '#5c5f66', '#6a6c72'], 2);
    },
    [10, 10],
  );
  g.add(plane(16, 16, new THREE.MeshStandardMaterial({ map: conc, roughness: 0.95 }), W(0, 3, 0)));
  // The epoxy pad: deep slate, polished.
  const sh = s.shape.kind === 'rect' ? s.shape : { cx: 0, cy: 3, hw: 1.2, hd: 1.2 };
  const pad = canvas(512, 512, (c) => {
    const gr = c.createRadialGradient(256, 256, 40, 256, 256, 360);
    gr.addColorStop(0, '#2a3a52');
    gr.addColorStop(1, '#1b2536');
    c.fillStyle = gr;
    c.fillRect(0, 0, 512, 512);
    speckle(c, 512, 512, 2500, ['#3e5274', '#121a26', '#58709a'], 1.5);
  });
  g.add(plane(sh.hw * 2, sh.hd * 2, new THREE.MeshPhysicalMaterial({ map: pad, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.32 }), W(sh.cx, sh.cy, 0.002)));
  const tc = '#f5c518';
  g.add(tape(sh.hw * 2 + 0.05, W(sh.cx, sh.cy - sh.hd, 0.004), 0, tc), tape(sh.hw * 2 + 0.05, W(sh.cx, sh.cy + sh.hd, 0.004), 0, tc));
  g.add(tape(sh.hd * 2 + 0.05, W(sh.cx - sh.hw, sh.cy, 0.004), Math.PI / 2, tc), tape(sh.hd * 2 + 0.05, W(sh.cx + sh.hw, sh.cy, 0.004), Math.PI / 2, tc));
  g.add(tape(0.9, W(0, 0, 0.004), 0, '#ffffff'));
  // Parapet, HVAC units, a water tower.
  const brick = new THREE.MeshStandardMaterial({ color: '#5b4238', roughness: 0.9 });
  g.add(box(16, 0.9, 0.3, brick, W(0, 8, 0.45)));
  for (const sx of [-1, 1]) g.add(box(0.3, 0.9, 12, brick, W(sx * 5, 2.5, 0.45)));
  const steel = new THREE.MeshStandardMaterial({ color: '#8b9097', metalness: 0.6, roughness: 0.5 });
  g.add(box(1.2, 0.9, 0.9, steel, W(-3.4, 5.5, 0.45)), box(1.0, 0.7, 0.8, steel, W(3.3, 6.2, 0.35)));
  const wood = new THREE.MeshStandardMaterial({ color: '#6b4a32', roughness: 0.9 });
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.2, 20), wood);
  tank.position.copy(W(4.2, 11, 4.4));
  g.add(tank);
  const roofc = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.9, 20), new THREE.MeshStandardMaterial({ color: '#2f2f33' }));
  roofc.position.copy(W(4.2, 11, 5.95));
  g.add(roofc);
  for (const [dx, dy] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) g.add(box(0.08, 3.3, 0.08, steel, W(4.2 + dx!, 11 + dy!, 1.65)));
  // The city: blocks with lit windows all round.
  const winTex = canvas(64, 128, (c) => {
    c.fillStyle = '#0b0f18';
    c.fillRect(0, 0, 64, 128);
    for (let y = 2; y < 128; y += 6)
      for (let x = 2; x < 64; x += 5) {
        if (rnd() < 0.42) {
          c.fillStyle = rnd() < 0.7 ? '#ffd38a' : rnd() < 0.5 ? '#bfe0ff' : '#ffb35c';
          c.globalAlpha = 0.5 + rnd() * 0.5;
          c.fillRect(x, y, 3, 3);
        }
      }
    c.globalAlpha = 1;
  });
  for (let i = 0; i < 140; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 22 + rnd() * 70;
    const h = 8 + rnd() * rnd() * 70;
    const w = 6 + rnd() * 10;
    const t = winTex.clone();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(w / 6, h / 12);
    t.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshStandardMaterial({ color: '#0c0f16', emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.9, roughness: 0.8 }));
    m.position.set(Math.cos(a) * d, h / 2 - 14, Math.sin(a) * d - 3);
    g.add(m);
  }
  // A neon sign on the parapet.
  const neon = canvas(512, 128, (c) => {
    c.fillStyle = 'rgba(0,0,0,0)';
    c.clearRect(0, 0, 512, 128);
    c.font = '700 84px "Fredoka", "Arial Rounded MT Bold", sans-serif';
    c.textAlign = 'center';
    c.shadowColor = '#ff4fa3';
    c.shadowBlur = 24;
    c.fillStyle = '#ffd6ec';
    c.fillText('STICKY JACK', 256, 92);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: neon, transparent: true, fog: false }));
  sign.position.copy(W(0, 7.84, 1.35));
  g.add(sign);
  const pink = new THREE.PointLight('#ff4fa3', 3, 6);
  pink.position.copy(W(0, 7.4, 1.4));
  g.add(pink);
  // String lights across, poles at the corners.
  for (const [ax, bx] of [[-3, 3]]) {
    stringLights(g, W(ax!, 1.2, 2.6), W(bx!, 1.2, 2.6), 16, 0.3);
    stringLights(g, W(ax!, 4.8, 2.6), W(bx!, 4.8, 2.6), 16, 0.3);
    stringLights(g, W(ax!, 1.2, 2.6), W(ax!, 4.8, 2.6), 12, 0.25);
    stringLights(g, W(bx!, 1.2, 2.6), W(bx!, 4.8, 2.6), 12, 0.25);
  }
  for (const [x, y] of [[-3, 1.2], [3, 1.2], [-3, 4.8], [3, 4.8]]) g.add(box(0.05, 2.6, 0.05, steel, W(x!, y!, 1.3)));
  for (const [x, y] of [[-1.6, 2], [1.6, 2], [0, 4.2]]) {
    const l = new THREE.PointLight('#ffc77a', 2.2, 5, 1.5);
    l.position.copy(W(x!, y!, 2.3));
    g.add(l);
  }
  g.add(skyDome('#04060d', '#101a33', '#1d2440', 600));
  g.add(new THREE.HemisphereLight('#3a4a7a', '#120f14', 0.55));
  // A floodlight on the pad (the darts' shadows).
  const key = new THREE.SpotLight('#fff1dc', 30, 14, 0.5, 0.7, 1.3);
  key.position.copy(W(-2.6, 4.2, 4.2));
  key.target.position.copy(W(sh.cx, sh.cy, 0));
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0003;
  g.add(key, key.target);
  return key;
}

export function buildVenue(s: Surface): Venue {
  seed = 11;
  const g = new THREE.Group();
  let key: Venue['key'];
  let sky: THREE.Color;
  let fog: [number, number];
  if (s.id === 'kitchen') {
    key = kitchen(g, s);
    sky = new THREE.Color('#dfe6ee');
    fog = [12, 30];
  } else if (s.id === 'patio') {
    key = patio(g, s);
    sky = new THREE.Color('#f2b585');
    fog = [18, 90];
  } else {
    key = rooftop(g, s);
    sky = new THREE.Color('#0a0e1a');
    fog = [30, 140];
  }
  return { group: g, sky, fog, key };
}

/** The printed silicone mats: the 3-2-1 target, the 4 × 4 tic-tac grid. */
export function matMesh(kind: 'target' | 'tictac', at: [number, number], z: number): THREE.Mesh {
  const size = kind === 'target' ? 0.76 : GRID.n * GRID.cell + 0.08;
  const tex = canvas(1024, 1024, (c) => {
    const px = 1024 / size;
    c.fillStyle = '#f6f1e6';
    c.beginPath();
    c.roundRect(0, 0, 1024, 1024, 60);
    c.fill();
    if (kind === 'target') {
      const cols = ['#2f6fd6', '#f6f1e6', '#e8352b'];
      const rings = [...TARGET_RINGS].reverse();
      rings.forEach((r, i) => {
        c.fillStyle = cols[i]!;
        c.beginPath();
        c.arc(512, 512, r.r * px, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#1b1b1f';
        c.lineWidth = 5;
        c.stroke();
      });
      c.font = '700 70px "Fredoka", "Arial Rounded MT Bold", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#ffffff';
      c.fillText('3', 512, 512);
      c.fillStyle = '#1b1b1f';
      c.fillText('2', 512, 512 - ((TARGET_RINGS[0]!.r + TARGET_RINGS[1]!.r) / 2) * px);
      c.fillStyle = '#ffffff';
      c.fillText('1', 512, 512 - ((TARGET_RINGS[1]!.r + TARGET_RINGS[2]!.r) / 2) * px);
    } else {
      const cell = GRID.cell * px;
      const o = 512 - (GRID.n * cell) / 2;
      for (let y = 0; y < GRID.n; y++)
        for (let x = 0; x < GRID.n; x++) {
          c.fillStyle = (x + y) % 2 ? '#e6dccb' : '#f6f1e6';
          c.fillRect(o + x * cell, o + y * cell, cell, cell);
        }
      c.strokeStyle = '#1b1b1f';
      c.lineWidth = 8;
      for (let i = 0; i <= GRID.n; i++) {
        c.beginPath();
        c.moveTo(o + i * cell, o);
        c.lineTo(o + i * cell, o + GRID.n * cell);
        c.moveTo(o, o + i * cell);
        c.lineTo(o + GRID.n * cell, o + i * cell);
        c.stroke();
      }
    }
    c.font = '600 34px "Fredoka", "Arial Rounded MT Bold", sans-serif';
    c.textAlign = 'center';
    c.fillStyle = 'rgba(27,27,31,0.55)';
    c.fillText(kind === 'target' ? 'TARGET · EXACTLY 21' : 'TIC · TAC · TOSS', 512, 1000);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, transparent: true }));
  m.rotation.x = -Math.PI / 2;
  m.position.copy(W(at[0], at[1], z + 0.0025));
  m.receiveShadow = true;
  return m;
}

export type { SurfaceId };
