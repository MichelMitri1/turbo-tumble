/** One instanced draw call for every particle: block shards, smoke, flames, crits, splashes, rain, snow. */
import * as T from 'three';
import * as SH from './shaders';
import { U } from './shaders';
import { L } from '../textures';
import { defs, texOf } from '../blocks';
import { DEFAULT_TINT } from '../mesher';
import type { World } from '../world';

const MAX = 3000;
const SMOKE = Array.from({ length: 8 }, (_, i) => L(`p_smoke_${i}`));
const GLYPHS = Array.from({ length: 6 }, (_, i) => L(`p_glyph_${i}`));
const TILE = { sweep: L('p_sweep'), flame: L('p_flame'), crit: L('p_crit'), bubble: L('p_bubble'), splash: L('p_splash'), heart: L('p_heart'), dot: L('p_dot'), rain: L('p_rain'), snow: L('p_snow') };

export class Particles {
  mesh: T.Mesh;
  private n = 0;
  // state
  private p = new Float32Array(MAX * 3); private v = new Float32Array(MAX * 3); private life = new Float32Array(MAX); private max = new Float32Array(MAX);
  private grav = new Float32Array(MAX); private kind = new Uint8Array(MAX); private size0 = new Float32Array(MAX);
  // gpu
  private iPos = new T.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); private iTex = new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private iCol = new T.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); private iMisc = new T.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  private geo = new T.InstancedBufferGeometry();

  constructor(scene: T.Scene) {
    const g = this.geo;
    g.setAttribute('position', new T.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [name, a] of [['iPos', this.iPos], ['iTex', this.iTex], ['iCol', this.iCol], ['iMisc', this.iMisc]] as const) { a.setUsage(T.DynamicDrawUsage); g.setAttribute(name, a); }
    const mat = new T.ShaderMaterial({
      vertexShader: SH.PARTICLE_VERT, fragmentShader: SH.PARTICLE_FRAG, uniforms: { ...U }, transparent: true, depthWrite: false, side: T.DoubleSide,
      blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
    });
    this.mesh = new T.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; scene.add(this.mesh);
    g.instanceCount = 0;
  }
  /** kind: 0 plain, 1 smoke (animated frames, rises), 2 emissive, 3 rain streak, 4 no-collide. */
  private add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grav: number, kind: number, layer: number, u0: number, v0: number, us: number, r: number, g: number, b: number, a = 1): void {
    if (this.n >= MAX) return;
    const i = this.n++, i3 = i * 3, i4 = i * 4;
    this.p[i3] = x; this.p[i3 + 1] = y; this.p[i3 + 2] = z; this.v[i3] = vx; this.v[i3 + 1] = vy; this.v[i3 + 2] = vz;
    this.life[i] = this.max[i] = life; this.grav[i] = grav; this.kind[i] = kind; this.size0[i] = size;
    const t = this.iTex.array, c = this.iCol.array;
    t[i4] = u0; t[i4 + 1] = v0; t[i4 + 2] = us; t[i4 + 3] = layer;
    c[i4] = r; c[i4 + 1] = g; c[i4 + 2] = b; c[i4 + 3] = a;
  }
  private tintOf(v: number): [number, number, number] {
    const d = defs[v >> 4];
    if (d.tint === 4) return [(d.tintColor >> 16) / 255, ((d.tintColor >> 8) & 255) / 255, (d.tintColor & 255) / 255];
    if (d.tint === 0 || d.tintMask) return [1, 1, 1];
    const o = (d.tint - 1) * 3; return [DEFAULT_TINT[o] / 255, DEFAULT_TINT[o + 1] / 255, DEFAULT_TINT[o + 2] / 255];
  }
  /** 4×4×4 shards filling the broken block's volume, each showing a 4px piece of its texture. */
  blockBreak(x: number, y: number, z: number, v: number): void {
    const d = defs[v >> 4], [r, g, b] = this.tintOf(v), layer = texOf(d, v & 15, d.tintMask ? 3 : 4);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) {
      if (Math.random() < 0.45) continue;
      const px = x + (i + 0.5) / 4, py = y + (j + 0.5) / 4, pz = z + (k + 0.5) / 4;
      const vx = (px - x - 0.5) * 2.2 + (Math.random() - 0.5) * 1.2, vy = (py - y - 0.5) * 2.2 + Math.random() * 1.6 + 0.6, vz = (pz - z - 0.5) * 2.2 + (Math.random() - 0.5) * 1.2;
      this.add(px, py, pz, vx, vy, vz, 0.35 + Math.random() * 0.75, 0.1 + Math.random() * 0.08, 20, 0, layer, Math.floor(Math.random() * 13) / 16, Math.floor(Math.random() * 13) / 16, 0.1875 + Math.random() * 0.06, r, g, b);
    }
  }
  /** A few shards flying off the face being mined (or kicked up by sprinting / landing). */
  blockHit(x: number, y: number, z: number, v: number, n = 1, spread = 0.3): void {
    const d = defs[v >> 4], [r, g, b] = this.tintOf(v), layer = texOf(d, v & 15, d.tintMask ? 3 : 4);
    for (let i = 0; i < n; i++) this.add(x + (Math.random() - 0.5) * spread, y + (Math.random() - 0.5) * spread, z + (Math.random() - 0.5) * spread, (Math.random() - 0.5) * 1.6, Math.random() * 1.8 + 0.2, (Math.random() - 0.5) * 1.6, 0.3 + Math.random() * 0.5, 0.09 + Math.random() * 0.05, 20, 0, layer, Math.floor(Math.random() * 13) / 16, Math.floor(Math.random() * 13) / 16, 0.1875, r, g, b);
  }
  itemCrumbs(x: number, y: number, z: number, layer: number, dx: number, dz: number): void {
    for (let i = 0; i < 5; i++) this.add(x, y, z, dx * 1.5 + (Math.random() - 0.5) * 1.5, Math.random() * 1.5 + 0.5, dz * 1.5 + (Math.random() - 0.5) * 1.5, 0.3 + Math.random() * 0.3, 0.07, 18, 4, layer, (4 + Math.floor(Math.random() * 6)) / 16, (4 + Math.floor(Math.random() * 6)) / 16, 0.125, 1, 1, 1);
  }
  smoke(x: number, y: number, z: number, n = 1, shade = 0.25, spread = 0.1, size = 0.22): void {
    for (let i = 0; i < n; i++) { const s = shade * (0.7 + Math.random() * 0.6); this.add(x + (Math.random() - 0.5) * spread, y + (Math.random() - 0.5) * spread, z + (Math.random() - 0.5) * spread, (Math.random() - 0.5) * 0.3, 0.5 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3, 0.6 + Math.random() * 0.9, size * (0.8 + Math.random() * 0.5), -0.2, 1, SMOKE[0], 0, 0, 1, s, s, s); }
  }
  /** Campfire smoke: big, slow puffs that rise for several seconds (higher over hay). */
  campfireSmoke(x: number, y: number, z: number, signal = false): void {
    const s = 0.55 + Math.random() * 0.2; this.add(x, y, z, (Math.random() - 0.5) * 0.08, signal ? 1.6 + Math.random() * 0.4 : 0.9 + Math.random() * 0.3, (Math.random() - 0.5) * 0.08, signal ? 8 + Math.random() * 3 : 4 + Math.random() * 3, 0.5 + Math.random() * 0.3, -0.05, 1, SMOKE[0], 0, 0, 1, s, s, s, 0.85);
  }
  flame(x: number, y: number, z: number): void { this.add(x, y, z, 0, 0.12, 0, 0.5 + Math.random() * 0.4, 0.2, 0, 2, TILE.flame, 0, 0, 1, 1, 1, 1, 2); }
  crit(x: number, y: number, z: number, n = 10): void { for (let i = 0; i < n; i++) this.add(x + (Math.random() - 0.5) * 0.6, y + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, 0.4 + Math.random() * 0.3, 0.16, 6, 2, TILE.crit, 0, 0, 1, 1, 0.92, 0.7, 2); }
  /** Cyan "enchanted hit" stars when enchantments add damage. */
  magicCrit(x: number, y: number, z: number, n = 12): void { for (let i = 0; i < n; i++) this.add(x + (Math.random() - 0.5) * 0.6, y + Math.random() * 0.8, z + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, 0.4 + Math.random() * 0.3, 0.16, 6, 2, TILE.crit, 0, 0, 1, 0.35, 0.85, 1, 2); }
  /** Broad pale arc in front of the player for a sweep attack. */
  sweep(x: number, y: number, z: number, _yaw: number): void { this.add(x, y, z, 0, 0, 0, 0.25, 1.6, 0, 2, TILE.sweep, 0, 0, 1, 1, 1, 1, 1); }
  /** A rune drifting from a bookshelf toward an enchanting table. */
  glyph(x: number, y: number, z: number, tx: number, ty: number, tz: number): void {
    const life = 1.2 + Math.random() * 0.6;
    this.add(x, y, z, (tx - x) / life, (ty - y) / life + 0.5 * life, (tz - z) / life, life, 0.2, 1, 4, GLYPHS[Math.floor(Math.random() * GLYPHS.length)], 0, 0, 1, 0.82, 0.8, 0.95, 0.9);
  }
  /** Experience-bottle / XP sparkle. */
  sparkle(x: number, y: number, z: number, n = 8): void { for (let i = 0; i < n; i++) this.add(x + (Math.random() - 0.5) * 0.8, y + Math.random() * 0.6, z + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5), 1 + Math.random(), (Math.random() - 0.5), 0.6 + Math.random() * 0.4, 0.12, 1.5, 2, TILE.crit, 0, 0, 1, 0.75, 1, 0.3, 1); }
  hearts(x: number, y: number, z: number, n = 5): void { for (let i = 0; i < n; i++) this.add(x + (Math.random() - 0.5), y + Math.random() * 0.6, z + (Math.random() - 0.5), 0, 0.6, 0, 0.9, 0.25, 0, 2, TILE.heart, 0, 0, 1, 1, 1, 1, 2); }
  splash(x: number, y: number, z: number, n = 12, col: [number, number, number] = [0.45, 0.6, 1]): void { for (let i = 0; i < n; i++) this.add(x + (Math.random() - 0.5) * 0.6, y, z + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 2, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 2, 0.5 + Math.random() * 0.4, 0.14, 14, 0, TILE.splash, 0, 0, 1, col[0], col[1], col[2]); }
  /** Paired surface ripples trailing the approaching fish. */
  fishingWake(x: number, y: number, z: number, dx: number, dz: number): void {
    for (const side of [-1, 1]) this.add(x, y, z, dz * side * .8, .02, -dx * side * .8, .35, .12, 0, 4, TILE.splash, 0, 0, 1, .8, .9, 1, .85);
  }
  bubble(x: number, y: number, z: number): void { this.add(x, y, z, (Math.random() - 0.5) * 0.3, 0.9 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3, 0.7 + Math.random(), 0.1, -1, 5, TILE.bubble, 0, 0, 1, 1, 1, 1); }
  explosion(x: number, y: number, z: number, power: number): void {
    for (let i = 0; i < 26 * power; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * Math.PI - Math.PI / 2, r = Math.random() * power, s = 0.55 + Math.random() * 0.45;
      this.add(x + Math.cos(a) * Math.cos(e) * r, y + Math.sin(e) * r, z + Math.sin(a) * Math.cos(e) * r, Math.cos(a) * 2, Math.random() * 2, Math.sin(a) * 2, 0.5 + Math.random() * 1.1, 0.7 + Math.random() * 0.9, -0.3, 1, SMOKE[0], 0, 0, 1, s, s, s);
    }
    for (let i = 0; i < 14; i++) this.add(x + (Math.random() - 0.5) * power, y + (Math.random() - 0.5) * power, z + (Math.random() - 0.5) * power, 0, 0, 0, 0.12 + Math.random() * 0.15, 1.6 + Math.random() * 1.4, 0, 2, SMOKE[1], 0, 0, 1, 1, 0.75, 0.35, 2);
  }
  poof(x: number, y: number, z: number, w: number, h: number): void { for (let i = 0; i < 18; i++) this.add(x + (Math.random() - 0.5) * w, y + Math.random() * h, z + (Math.random() - 0.5) * w, (Math.random() - 0.5) * 0.8, Math.random() * 0.6, (Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.7, 0.3, -0.25, 1, SMOKE[0], 0, 0, 1, 0.95, 0.95, 0.95); }
  /** Weather: spawned in a cylinder around the camera, only in sky-open columns. */
  weather(world: World, cx: number, cy: number, cz: number, amount: number, snow: boolean, dt: number, col: [number, number, number] = [0.75, 0.82, 1]): void {
    const count = Math.floor(amount * (snow ? 260 : 900) * dt + Math.random());
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 14, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = cy + 4 + Math.random() * 8;
      if (world.sky(Math.floor(x), Math.floor(Math.min(127, y)), Math.floor(z)) < 15) continue;
      if (snow) this.add(x, y, z, (Math.random() - 0.5) * 0.6, -1.1 - Math.random() * 0.6, (Math.random() - 0.5) * 0.6, 8, 0.35, 0, 6, TILE.snow, 0, 0, 1, 1, 1, 1, 0.95);
      else this.add(x, y, z, 0, -19 - Math.random() * 4, 0, 1.4, 0.28, 0, 3, TILE.rain, 0, 0, 1, col[0], col[1], col[2], 0.55);
    }
  }
  /** Wind-driven dust or snow sweeping past the camera (sandstorms, blizzards): big soft puffs that don't collide. */
  blown(world: World, cx: number, cy: number, cz: number, wx: number, wz: number, amount: number, dt: number, col: [number, number, number], snow: boolean): void {
    const count = Math.floor(amount * (snow ? 420 : 300) * dt + Math.random());
    for (let i = 0; i < count; i++) {
      // Spawned upwind, so they cross the view.
      const x = cx - wx * 9 + (Math.random() - 0.5) * 26, z = cz - wz * 9 + (Math.random() - 0.5) * 26, y = cy - 3 + Math.random() * 9;
      if (world.sky(Math.floor(x), Math.floor(Math.min(127, Math.max(1, y))), Math.floor(z)) < 15) continue;
      const sp = 9 + Math.random() * 8, s = 0.75 + Math.random() * 0.25;
      if (snow) this.add(x, y, z, wx * sp, -1.5 - Math.random() * 1.5, wz * sp, 2.2, 0.3, 0, 4, TILE.snow, 0, 0, 1, 1, 1, 1, 0.95);
      else this.add(x, y, z, wx * sp, (Math.random() - 0.5) * 1.2, wz * sp, 2.2, 0.9 + Math.random() * 1.3, 0, 4, SMOKE[3 + Math.floor(Math.random() * 3)], 0, 0, 1, col[0] * s, col[1] * s, col[2] * s, 0.5);
    }
  }
  /** Rain driven sideways by a gale (hurricanes). */
  slantRain(world: World, cx: number, cy: number, cz: number, wx: number, wz: number, amount: number, dt: number): void {
    const count = Math.floor(amount * 1300 * dt + Math.random());
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 14, x = cx + Math.cos(a) * r - wx * 4, z = cz + Math.sin(a) * r - wz * 4, y = cy + 3 + Math.random() * 8;
      if (world.sky(Math.floor(x), Math.floor(Math.min(127, y)), Math.floor(z)) < 15) continue;
      this.add(x, y, z, wx * 9, -21 - Math.random() * 4, wz * 9, 1.2, 0.3, 0, 3, TILE.rain, 0, 0, 1, 0.7, 0.78, 0.95, 0.6);
    }
  }
  /** Hailstones: white pellets that fall fast and skitter where they land. */
  hail(world: World, cx: number, cy: number, cz: number, amount: number, dt: number): void {
    const count = Math.floor(amount * 380 * dt + Math.random());
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 13, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = cy + 5 + Math.random() * 7;
      if (world.sky(Math.floor(x), Math.floor(Math.min(127, y)), Math.floor(z)) < 15) continue;
      this.add(x, y, z, (Math.random() - 0.5) * 2, -17 - Math.random() * 5, (Math.random() - 0.5) * 2, 1.6, 0.09 + Math.random() * 0.06, 14, 0, TILE.dot, 0, 0, 1, 0.92, 0.96, 1, 1);
    }
  }
  /** Earthquake: dust shaken up from the ground around the player. */
  quakeDust(world: World, cx: number, cy: number, cz: number, amount: number, dt: number): void {
    const count = Math.floor(amount * 70 * dt + Math.random());
    for (let i = 0; i < count; i++) {
      const x = cx + (Math.random() - 0.5) * 18, z = cz + (Math.random() - 0.5) * 18; let y = Math.floor(cy) + 2;
      while (y > cy - 6 && !defs[world.id(Math.floor(x), y - 1, Math.floor(z))].solid) y--;
      if (defs[world.id(Math.floor(x), y, Math.floor(z))].solid) continue;
      const v = world.get(Math.floor(x), y - 1, Math.floor(z));
      if (Math.random() < 0.5) this.blockHit(x, y + 0.1, z, v, 2, 0.4); else this.smoke(x, y + 0.1, z, 1, 0.5, 0.4, 0.35);
    }
  }
  /** A shooting star: a bright head with a fading tail, high in the sky. */
  meteor(cx: number, cy: number, cz: number): void {
    const a = Math.random() * Math.PI * 2, d = 10 + Math.random() * 34, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, y = cy + 38 + Math.random() * 26;
    const b = a + Math.PI / 2 + (Math.random() - 0.5), sp = 40 + Math.random() * 25, vx = Math.cos(b) * sp, vz = Math.sin(b) * sp, vy = -18 - Math.random() * 14, life = 0.7 + Math.random() * 0.5;
    const warm = Math.random() < 0.3;
    for (let i = 0; i < 9; i++) { const t = i * 0.022; this.add(x - vx * t, y - vy * t, z - vz * t, vx, vy, vz, life * (1 - i * 0.06), (2.2 - i * 0.2) * (0.8 + Math.random() * 0.2), 0, 2, TILE.crit, 0, 0, 1, 1, warm ? 0.8 : 0.95, warm ? 0.55 : 1, 2); }
  }
  // ── Disasters (see disasters.ts) ──
  /** A soft puff of dust, ash or smoke that drifts and passes through blocks. */
  puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, r: number, g: number, b: number, a = 0.6, grav = 0): void {
    this.add(x, y, z, vx, vy, vz, life, size, grav, 4, SMOKE[3 + Math.floor(Math.random() * 3)], 0, 0, 1, r, g, b, a);
  }
  /** A tiny dark dot (insects, ash flakes, embers when emissive). */
  speck(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, r: number, g: number, b: number, glow = false): void {
    this.add(x, y, z, vx, vy, vz, life, size, 0, glow ? 2 : 4, TILE.dot, 0, 0, 1, r, g, b, glow ? 2 : 1);
  }
  /** A piece of a block flung through the air (tornado debris, landslides). */
  chunk(x: number, y: number, z: number, v: number, vx: number, vy: number, vz: number, life: number, size = 0.3, grav = 14, collide = false): void {
    const d = defs[v >> 4]; if (!d) return;
    const [r, g, b] = this.tintOf(v), layer = texOf(d, v & 15, d.tintMask ? 3 : 4);
    this.add(x, y, z, vx, vy, vz, life, size, grav, collide ? 0 : 4, layer, Math.floor(Math.random() * 9) / 16, Math.floor(Math.random() * 9) / 16, 0.4, r, g, b);
  }
  /** A glowing blob (lava bombs, sparks). */
  glow(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number): void {
    this.add(x, y, z, vx, vy, vz, life, size, 0, 2, TILE.flame, 0, 0, 1, 1, 1, 1, 2);
  }
  clear(): void { this.n = 0; this.geo.instanceCount = 0; }

  update(dt: number, world: World): void {
    const P = this.iPos.array, M = this.iMisc.array, Tx = this.iTex.array, C = this.iCol.array;
    for (let i = 0; i < this.n; i++) {
      const i3 = i * 3, i4 = i * 4, k = this.kind[i];
      this.life[i] -= dt;
      let dead = this.life[i] <= 0;
      if (!dead) {
        this.v[i3 + 1] -= this.grav[i] * dt;
        const nx = this.p[i3] + this.v[i3] * dt, ny = this.p[i3 + 1] + this.v[i3 + 1] * dt, nz = this.p[i3 + 2] + this.v[i3 + 2] * dt;
        if (k === 0 || k === 3 || k === 5 || k === 6) {
          const id = world.id(Math.floor(nx), Math.floor(ny), Math.floor(nz)), d = defs[id];
          if (k === 5) { if (d.key !== 'water') dead = true; }
          else if (d.solid || (k !== 0 && d.shape === 'fluid')) {
            if (k === 3) { dead = true; if (Math.random() < 0.3) this.splash(nx, Math.floor(ny) + 1.02, nz, 1, [0.7, 0.8, 1]); }
            else if (k === 6) dead = true;
            else { this.v[i3] *= 0.5; this.v[i3 + 2] *= 0.5; this.v[i3 + 1] = 0; this.p[i3] += this.v[i3] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt; }
          } else { this.p[i3] = nx; this.p[i3 + 1] = ny; this.p[i3 + 2] = nz; }
        } else { this.p[i3] = nx; this.p[i3 + 1] = ny; this.p[i3 + 2] = nz; }
      }
      if (dead) {
        // swap-remove
        const j = --this.n, j3 = j * 3, j4 = j * 4;
        if (i !== j) {
          for (let c = 0; c < 3; c++) { this.p[i3 + c] = this.p[j3 + c]; this.v[i3 + c] = this.v[j3 + c]; }
          for (let c = 0; c < 4; c++) { Tx[i4 + c] = Tx[j4 + c]; C[i4 + c] = C[j4 + c]; }
          this.life[i] = this.life[j]; this.max[i] = this.max[j]; this.grav[i] = this.grav[j]; this.kind[i] = this.kind[j]; this.size0[i] = this.size0[j];
        }
        i--; continue;
      }
      const age = 1 - this.life[i] / this.max[i];
      if (k === 1) Tx[i4 + 3] = SMOKE[Math.min(7, Math.floor(age * 8))];
      P[i3] = this.p[i3]; P[i3 + 1] = this.p[i3 + 1]; P[i3 + 2] = this.p[i3 + 2];
      const bx = Math.floor(this.p[i3]), by = Math.floor(this.p[i3 + 1]), bz = Math.floor(this.p[i3 + 2]);
      M[i3] = this.size0[i] * (k === 2 ? 1 - age * 0.6 : 1);
      M[i3 + 1] = world.blockLight(bx, by, bz) + Math.min(0.9375, world.sky(bx, by, bz) / 16);
      M[i3 + 2] = k === 3 ? 1 : 0;
    }
    this.geo.instanceCount = this.n;
    this.iPos.needsUpdate = this.iMisc.needsUpdate = this.iTex.needsUpdate = this.iCol.needsUpdate = true;
  }
}
