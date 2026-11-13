import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  RingGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
} from 'three';
import type { LandmarkPlacement } from '@shared/types/track';
import { SeededRandom } from '@shared/math/random';
import type { BuildContext } from '../BuildContext';
import { placeSetPiece, roadClearance } from './placement';

/**
 * World Tour II set pieces:
 *   ringPlanet      a banded gas giant with rings (or the Earth, seen from the Moon) in the sky
 *   blackHole       a black hole with a blazing, turning accretion disk and a photon ring
 *   candy           giant lollipops and candy canes round the course
 *   standingStones  a ring of tall weathered stones with lintels
 */

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const posed = (m: Mesh, x: number, y: number, z: number): Mesh => {
  m.position.set(x, y, z);
  return m;
};

/** Centre of the course and how far out the sky objects hang. */
function courseCentre(ctx: BuildContext): { c: Vector3; low: number; R: number } {
  const s = ctx.path.samples;
  const c = new Vector3();
  let low = Infinity;
  for (const p of s) {
    c.add(p.position);
    low = Math.min(low, p.position.y);
  }
  c.divideScalar(s.length);
  return { c, low, R: Math.max(700, ctx.terrain.def.size * 0.55) };
}

export function buildRingPlanet(ctx: BuildContext, p: LandmarkPlacement): void {
  const kind = String(p.params?.kind ?? 'giant');
  const rng = new SeededRandom(ctx.def.terrain.seed + 77);
  const { c, R } = courseCentre(ctx);
  const g = new Group();
  const earth = kind === 'earth';
  const radius = earth ? 120 : 260;
  const tex = canvas(512, 256, (x) => {
    if (earth) {
      x.fillStyle = '#1a4aa8';
      x.fillRect(0, 0, 512, 256);
      x.fillStyle = '#3a8a4a';
      for (let i = 0; i < 14; i++) {
        x.beginPath();
        x.ellipse(rng.range(0, 512), rng.range(50, 206), rng.range(20, 70), rng.range(14, 40), rng.range(0, 3), 0, Math.PI * 2);
        x.fill();
      }
      x.fillStyle = 'rgba(255,255,255,0.75)';
      for (let i = 0; i < 40; i++) {
        x.beginPath();
        x.ellipse(rng.range(0, 512), rng.range(10, 246), rng.range(20, 90), rng.range(3, 10), rng.range(-0.3, 0.3), 0, Math.PI * 2);
        x.fill();
      }
      x.fillStyle = '#f4f8ff';
      x.fillRect(0, 0, 512, 16);
      x.fillRect(0, 240, 512, 16);
    } else {
      const bands = ['#e8c89a', '#c8955a', '#f2dcb4', '#a86a3a', '#e0b07a', '#d8a870', '#f4e4c8', '#b8784a'];
      let y = 0;
      while (y < 256) {
        const h = rng.range(8, 30);
        x.fillStyle = rng.pick(bands);
        x.fillRect(0, y, 512, h + 1);
        y += h;
      }
      x.globalAlpha = 0.25;
      for (let i = 0; i < 200; i++) {
        x.fillStyle = rng.pick(bands);
        x.fillRect(rng.range(0, 512), rng.range(0, 256), rng.range(20, 120), rng.range(1, 3));
      }
      x.globalAlpha = 1;
      x.fillStyle = '#c8603a';
      x.beginPath();
      x.ellipse(340, 160, 26, 12, 0, 0, Math.PI * 2);
      x.fill();
    }
  });
  const ball = new Mesh(new SphereGeometry(radius, 48, 32), new MeshBasicMaterial({ map: tex, fog: false }));
  g.add(ball);
  // Night side: a shadow shell, a thin atmosphere glow.
  const shade = new Mesh(new SphereGeometry(radius * 1.002, 48, 32, Math.PI * 0.15, Math.PI), new MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.55, fog: false, depthWrite: false }));
  g.add(shade);
  const glow = new Mesh(new SphereGeometry(radius * 1.06, 32, 20), new MeshBasicMaterial({ color: earth ? '#6ab8ff' : '#ffd8a0', transparent: true, opacity: 0.18, blending: AdditiveBlending, side: DoubleSide, fog: false, depthWrite: false }));
  g.add(glow);
  if (!earth) {
    const ringTex = canvas(512, 8, (x) => {
      for (let i = 0; i < 512; i++) {
        const a = 0.35 + 0.6 * Math.abs(Math.sin(i * 0.05) * Math.sin(i * 0.013 + 1));
        x.fillStyle = `rgba(${200 + rng.range(-20, 30)},${170 + rng.range(-20, 30)},${130 + rng.range(-20, 30)},${i > 300 && i < 320 ? 0.05 : a})`;
        x.fillRect(i, 0, 1, 8);
      }
    });
    const geo = new RingGeometry(radius * 1.35, radius * 2.3, 128, 1);
    // Radial UVs so the texture runs across the ring.
    const pos = geo.attributes.position!;
    const uv = geo.attributes.uv!;
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getY(i));
      uv.setXY(i, (r - radius * 1.35) / (radius * 0.95), 0.5);
    }
    const ring = new Mesh(geo, new MeshBasicMaterial({ map: ringTex, transparent: true, side: DoubleSide, fog: false, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2 + 0.38;
    ring.rotation.y = 0.2;
    g.add(ring);
  }
  const a = rng.range(0, Math.PI * 2);
  g.position.set(c.x + Math.cos(a) * R * 1.3, c.y + (earth ? 260 : 330), c.z + Math.sin(a) * R * 1.3);
  g.rotation.z = 0.25;
  ctx.add(g);
  ctx.updatables.push({ update: (_dt, time) => void (ball.rotation.y = time * 0.01) });
}

export function buildBlackHole(ctx: BuildContext, _p: LandmarkPlacement): void {
  const { c, R } = courseCentre(ctx);
  const g = new Group();
  const r = 110;
  g.add(new Mesh(new SphereGeometry(r, 48, 32), new MeshBasicMaterial({ color: '#000000', fog: false })));
  const diskTex = canvas(512, 64, (x) => {
    const gr = x.createLinearGradient(0, 0, 512, 0);
    gr.addColorStop(0, 'rgba(255,255,240,1)');
    gr.addColorStop(0.12, 'rgba(255,220,140,1)');
    gr.addColorStop(0.4, 'rgba(255,130,40,0.9)');
    gr.addColorStop(0.75, 'rgba(180,40,20,0.45)');
    gr.addColorStop(1, 'rgba(60,10,10,0)');
    x.fillStyle = gr;
    x.fillRect(0, 0, 512, 64);
    // Streaks so the spin reads.
    for (let i = 0; i < 260; i++) {
      x.fillStyle = `rgba(255,${180 + Math.round(Math.random() * 70)},120,${Math.random() * 0.35})`;
      x.fillRect(Math.random() * 512, Math.random() * 64, Math.random() * 60, 1);
    }
  });
  const disks: Mesh[] = [];
  for (const [inner, outer, tilt] of [[r * 1.25, r * 3.6, 0.32], [r * 1.05, r * 1.6, -1.2]] as const) {
    const geo = new RingGeometry(inner, outer, 160, 1);
    const pos = geo.attributes.position!;
    const uv = geo.attributes.uv!;
    for (let i = 0; i < pos.count; i++) {
      const rr = Math.hypot(pos.getX(i), pos.getY(i));
      const ang = Math.atan2(pos.getY(i), pos.getX(i));
      uv.setXY(i, (rr - inner) / (outer - inner), (ang / (Math.PI * 2)) * 6);
    }
    diskTex.wrapT = RepeatWrapping;
    const m = new Mesh(geo, new MeshBasicMaterial({ map: diskTex, transparent: true, side: DoubleSide, blending: AdditiveBlending, fog: false, depthWrite: false }));
    m.rotation.x = -Math.PI / 2 + tilt;
    g.add(m);
    disks.push(m);
  }
  // Photon ring.
  g.add(new Mesh(new SphereGeometry(r * 1.08, 40, 24), new MeshBasicMaterial({ color: '#ffd8a0', transparent: true, opacity: 0.22, blending: AdditiveBlending, side: DoubleSide, fog: false, depthWrite: false })));
  g.position.set(c.x + R * 0.9, c.y + 240, c.z - R * 0.7);
  ctx.add(g);
  ctx.updatables.push({
    update: (_dt, time) => {
      disks[0]!.rotation.z = time * 0.08;
      disks[1]!.rotation.z = -time * 0.12;
    },
  });
}

export function buildCandy(ctx: BuildContext, p: LandmarkPlacement): void {
  const rng = new SeededRandom(ctx.def.terrain.seed + 5);
  const count = Number(p.params?.count ?? 12);
  const swirl = (a: string, b: string): CanvasTexture =>
    canvas(256, 256, (x) => {
      for (let i = 0; i < 18; i++) {
        x.fillStyle = i % 2 ? a : b;
        x.beginPath();
        x.moveTo(128, 128);
        x.arc(128, 128, 128, (i / 18) * Math.PI * 2, ((i + 1) / 18) * Math.PI * 2 + 0.6);
        x.fill();
      }
    });
  const stripe = canvas(64, 256, (x) => {
    x.fillStyle = '#ffffff';
    x.fillRect(0, 0, 64, 256);
    x.fillStyle = '#e8283a';
    for (let y = -64; y < 256; y += 32) {
      x.beginPath();
      x.moveTo(0, y);
      x.lineTo(64, y + 32);
      x.lineTo(64, y + 48);
      x.lineTo(0, y + 16);
      x.fill();
    }
  });
  stripe.wrapS = stripe.wrapT = RepeatWrapping;
  stripe.repeat.set(1, 6);
  const stick = new MeshStandardMaterial({ color: '#fff8f0', roughness: 0.4 });
  const swirls = [swirl('#ff4aa8', '#ffffff'), swirl('#4ac8ff', '#ffffff'), swirl('#ffd23a', '#ff6a3a'), swirl('#8a4aff', '#ffe0ff')].map((t) => new MeshStandardMaterial({ map: t, roughness: 0.25, metalness: 0.05 }));
  const caneMat = new MeshStandardMaterial({ map: stripe, roughness: 0.3 });
  const s = ctx.path.samples;
  let placed = 0;
  for (let tries = 0; tries < count * 30 && placed < count; tries++) {
    const base = s[rng.int(0, s.length - 1)]!;
    const side = rng.chance(0.5) ? 1 : -1;
    const out = rng.range(18, 70);
    const x = base.position.x + base.flatRight.x * side * (base.wallOffset + out);
    const z = base.position.z + base.flatRight.z * side * (base.wallOffset + out);
    if (roadClearance(ctx, x, z) < 12) continue;
    if (ctx.footprints.some((f) => Math.hypot(f.x - x, f.z - z) < f.r + 10)) continue;
    const y = ctx.terrain.sample(x, z);
    const h = rng.range(12, 22);
    const g = new Group();
    if (rng.chance(0.6)) {
      g.add(posed(new Mesh(new CylinderGeometry(0.5, 0.5, h, 10), stick), 0, h / 2, 0));
      const rad = rng.range(4, 7);
      const disc = new Mesh(new CylinderGeometry(rad, rad, 1.4, 32), [swirls[placed % swirls.length]!, swirls[placed % swirls.length]!, swirls[placed % swirls.length]!]);
      disc.rotation.x = Math.PI / 2;
      disc.position.y = h + rad * 0.8;
      g.add(disc);
    } else {
      const curve = new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(0, h, 0), new Vector3(0, h + 3, 0), new Vector3(2.5, h + 4.5, 0), new Vector3(5, h + 3, 0), new Vector3(5.2, h + 0.5, 0)]);
      g.add(new Mesh(new TubeGeometry(curve, 48, 0.9, 12), caneMat));
    }
    g.position.set(x, y, z);
    g.rotation.y = rng.range(0, Math.PI * 2);
    g.traverse((o) => (o.castShadow = true));
    ctx.add(g);
    ctx.footprints.push({ x, z, r: 8 });
    placed++;
  }
}

export function buildStandingStones(ctx: BuildContext, p: LandmarkPlacement): void {
  const at = placeSetPiece(ctx, p, 26);
  if (!at) return;
  const rng = new SeededRandom(ctx.def.terrain.seed + 9);
  const mat = new MeshStandardMaterial({ color: '#8a8a86', roughness: 0.95, flatShading: true });
  const moss = new Color('#6a7a4a');
  const g = new Group();
  const n = 12;
  const tops: Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const h = rng.range(7, 10);
    const st = new Mesh(new BoxGeometry(rng.range(2.2, 3), h, rng.range(1.2, 1.8)), mat.clone());
    (st.material as MeshStandardMaterial).color.lerp(moss, rng.range(0, 0.35));
    st.position.set(Math.cos(a) * 18, h / 2 - 0.5, Math.sin(a) * 18);
    st.rotation.set(rng.range(-0.06, 0.06), -a + Math.PI / 2, rng.range(-0.06, 0.06));
    g.add(st);
    tops.push(new Vector3(st.position.x, h, st.position.z));
  }
  // Lintels across some neighbouring pairs.
  for (let i = 0; i < n; i += 2) {
    const a0 = tops[i]!;
    const a1 = tops[(i + 1) % n]!;
    const mid = a0.clone().add(a1).multiplyScalar(0.5);
    const lin = new Mesh(new BoxGeometry(a0.distanceTo(a1) + 2.5, 1.2, 1.6), mat);
    lin.position.set(mid.x, Math.min(a0.y, a1.y) + 0.5, mid.z);
    lin.rotation.y = -Math.atan2(a1.z - a0.z, a1.x - a0.x);
    g.add(lin);
  }
  g.add(posed(new Mesh(new BoxGeometry(4, 1.2, 2), mat), 0, 0.4, 0));
  g.position.copy(at.position);
  g.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  ctx.add(g);
}
