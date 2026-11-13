import {
  AdditiveBlending,
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  LineBasicMaterial,
  LineSegments,
  NormalBlending,
  Points,
  ShaderMaterial,
  SRGBColorSpace,
  Vector3,
  type Camera,
} from 'three';
import type { WeatherKind } from '@shared/types/track';
import type { BuildContext } from './BuildContext';

/**
 * Weather and atmosphere: a box of particles that travels with the camera (wrapping
 * round it, so it's always full) — falling petals, pollen, dust, sand streaks, rain
 * and storm sheets, snow, ash, bubbles, fireflies, spores, wisps, sprinkles, ice
 * crystals, stardust, embers — and storm lightning that lights up the whole scene.
 */

/** The camera the weather follows (set by the game each frame). */
export const weatherFocus: { camera: Camera | null } = { camera: null };

interface Spec {
  count: number;
  /** Half-size of the box round the camera (x/z, y). */
  box: [number, number];
  /** Base velocity (m/s) and random spread. */
  vel: [number, number, number];
  spread: number;
  /** Side-to-side flutter amplitude (m/s) and rate. */
  sway: number;
  size: [number, number];
  colors: string[];
  sprite: 'soft' | 'petal' | 'leaf' | 'ring' | 'star' | 'flake' | 'rod';
  additive?: boolean;
  /** Twinkle / blink (fireflies, stardust). */
  blink?: number;
  opacity: number;
  /** Rain: drawn as streaks this long (m) instead of sprites. */
  streak?: number;
}

const SPECS: Record<WeatherKind, Spec> = {
  petals: { count: 900, box: [45, 22], vel: [1.2, -1.4, 0.6], spread: 0.6, sway: 1.4, size: [0.35, 0.6], colors: ['#ffc4dc', '#ffb0d0', '#ffe4ee', '#ff9cc4'], sprite: 'petal', opacity: 0.95 },
  pollen: { count: 700, box: [40, 14], vel: [0.4, 0.15, 0.2], spread: 0.4, sway: 0.8, size: [0.12, 0.22], colors: ['#fff2a0', '#ffe070', '#ffffff'], sprite: 'soft', additive: true, blink: 0.3, opacity: 0.9 },
  dust: { count: 900, box: [50, 10], vel: [3, 0.2, 1], spread: 1.2, sway: 0.6, size: [0.5, 1.4], colors: ['#d8b070', '#c8a060', '#e8c890'], sprite: 'soft', opacity: 0.32 },
  fireflies: { count: 380, box: [40, 10], vel: [0, 0.1, 0], spread: 0.5, sway: 1, size: [0.18, 0.3], colors: ['#d8ff6a', '#ffef7a', '#a8ff8a'], sprite: 'soft', additive: true, blink: 1, opacity: 1 },
  sand: { count: 1400, box: [45, 6], vel: [11, 0.3, 2], spread: 3, sway: 0.4, size: [0.15, 0.32], colors: ['#e8a870', '#d89060', '#f0c090'], sprite: 'soft', opacity: 0.55 },
  leaves: { count: 600, box: [45, 20], vel: [0.8, -1.6, 0.4], spread: 0.7, sway: 1.8, size: [0.4, 0.7], colors: ['#8ac84a', '#a8d860', '#6aa83a', '#c8d880'], sprite: 'leaf', opacity: 0.95 },
  rain: { count: 2200, box: [40, 22], vel: [1.2, -22, 0.6], spread: 1.5, sway: 0, size: [1, 1], colors: ['#c8d8e8'], sprite: 'rod', opacity: 0.35, streak: 0.9 },
  storm: { count: 4200, box: [42, 22], vel: [9, -30, 4], spread: 3, sway: 0, size: [1, 1], colors: ['#b8c8d8'], sprite: 'rod', opacity: 0.45, streak: 1.4 },
  mist: { count: 160, box: [60, 6], vel: [0.6, 0, 0.3], spread: 0.3, sway: 0.2, size: [9, 16], colors: ['#ffe8f0', '#f0e0f0'], sprite: 'soft', opacity: 0.12 },
  wisps: { count: 140, box: [45, 10], vel: [0, 0.3, 0], spread: 0.8, sway: 1.6, size: [0.5, 1.1], colors: ['#8affe8', '#c88aff', '#6ad8ff'], sprite: 'soft', additive: true, blink: 0.6, opacity: 0.9 },
  sprinkles: { count: 900, box: [40, 20], vel: [0.2, -2.2, 0.1], spread: 0.6, sway: 0.8, size: [0.22, 0.34], colors: ['#ff4aa8', '#4ac8ff', '#ffd23a', '#7ad84a', '#ffffff', '#b07aff'], sprite: 'rod', opacity: 1 },
  spores: { count: 700, box: [40, 16], vel: [0, 0.5, 0], spread: 0.4, sway: 0.7, size: [0.15, 0.32], colors: ['#3affd8', '#c87aff', '#8affa8'], sprite: 'soft', additive: true, blink: 0.5, opacity: 1 },
  snow: { count: 2000, box: [45, 22], vel: [0.8, -3, 0.3], spread: 0.8, sway: 0.9, size: [0.2, 0.42], colors: ['#ffffff', '#eaf4ff'], sprite: 'flake', opacity: 0.95 },
  ash: { count: 1400, box: [45, 22], vel: [1.5, -1.5, 0.8], spread: 0.7, sway: 0.9, size: [0.2, 0.45], colors: ['#8a8480', '#b8b0aa', '#5a5450'], sprite: 'flake', opacity: 0.85 },
  bubbles: { count: 600, box: [40, 18], vel: [0, 2.2, 0], spread: 0.8, sway: 0.7, size: [0.2, 0.6], colors: ['#e8faff', '#c8f0ff'], sprite: 'ring', opacity: 0.8 },
  ice: { count: 900, box: [50, 20], vel: [2, -0.4, 1], spread: 1, sway: 0.4, size: [0.2, 0.5], colors: ['#e8f8ff', '#bfe8ff', '#ffffff'], sprite: 'star', additive: true, blink: 0.8, opacity: 1 },
  stardust: { count: 1100, box: [55, 25], vel: [0.3, 0.1, 0.2], spread: 0.3, sway: 0.3, size: [0.15, 0.35], colors: ['#ffffff', '#ffb8ff', '#9ad8ff', '#fff0a8'], sprite: 'star', additive: true, blink: 1, opacity: 1 },
  motes: { count: 500, box: [40, 14], vel: [0.15, 0.05, 0.1], spread: 0.2, sway: 0.3, size: [0.1, 0.22], colors: ['#fff4d8', '#ffe8b8'], sprite: 'soft', additive: true, blink: 0.4, opacity: 0.7 },
  confetti: { count: 900, box: [40, 22], vel: [0.4, -2.4, 0.2], spread: 0.8, sway: 1.6, size: [0.25, 0.45], colors: ['#ff3a6a', '#ffd23a', '#3ad8ff', '#7aff6a', '#c86aff', '#ffffff'], sprite: 'rod', opacity: 1 },
  embers: { count: 900, box: [45, 18], vel: [3, 1.2, 1.5], spread: 1.4, sway: 0.6, size: [0.15, 0.32], colors: ['#ffb040', '#ff7020', '#ffe080'], sprite: 'soft', additive: true, blink: 0.5, opacity: 1 },
};

function spriteTexture(kind: Spec['sprite']): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.translate(32, 32);
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#ffffff';
  switch (kind) {
    case 'soft': {
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 30);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.35, 'rgba(255,255,255,0.6)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(-32, -32, 64, 64);
      break;
    }
    case 'petal':
      g.beginPath();
      g.ellipse(0, 0, 26, 14, 0.5, 0, Math.PI * 2);
      g.fill();
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.arc(-22, -12, 8, 0, Math.PI * 2);
      g.fill();
      break;
    case 'leaf':
      g.beginPath();
      g.moveTo(-28, 0);
      g.quadraticCurveTo(0, -16, 28, 0);
      g.quadraticCurveTo(0, 16, -28, 0);
      g.fill();
      break;
    case 'ring':
      g.lineWidth = 4;
      g.beginPath();
      g.arc(0, 0, 24, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 0.5;
      g.beginPath();
      g.arc(-9, -9, 6, 0, Math.PI * 2);
      g.fill();
      break;
    case 'star':
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 ? 6 : 30;
        const a = (i / 8) * Math.PI * 2;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
      break;
    case 'flake': {
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 30);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.6, 'rgba(255,255,255,0.9)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, 30, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case 'rod':
      g.fillRect(-6, -26, 12, 52);
      break;
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Points with per-particle size, colour and twinkle (screen-space sprites, distance-scaled). */
function pointsMaterial(spec: Spec): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { map: { value: spriteTexture(spec.sprite) }, time: { value: 0 }, opacity: { value: spec.opacity }, scale: { value: 600 } },
    vertexShader: `
      attribute float size; attribute vec3 tint; attribute float phase; attribute float spin;
      uniform float time; uniform float scale;
      varying vec3 vTint; varying float vBlink; varying float vSpin;
      void main() {
        vTint = tint;
        vBlink = ${spec.blink ? `1.0 - ${spec.blink.toFixed(2)} * (0.5 + 0.5 * sin(time * (1.5 + phase * 3.0) + phase * 40.0))` : '1.0'};
        vSpin = spin + time * (phase - 0.5) * 3.0;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * scale / max(1.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D map; uniform float opacity;
      varying vec3 vTint; varying float vBlink; varying float vSpin;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float c = cos(vSpin), s = sin(vSpin);
        p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
        vec4 t = texture2D(map, p);
        float a = t.a * opacity * vBlink;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vTint * t.rgb, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: spec.additive ? AdditiveBlending : NormalBlending,
    fog: false,
  });
}

export function buildWeather(ctx: BuildContext): void {
  const kind = ctx.def.weather;
  if (kind) buildParticles(ctx, SPECS[kind]);
  if (ctx.def.lightning) buildLightning(ctx);
}

function buildParticles(ctx: BuildContext, spec: Spec): void {
  const n = spec.count;
  const [bx, by] = spec.box;
  const pos = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const phase = new Float32Array(n);
  const size = new Float32Array(n);
  const tint = new Float32Array(n * 3);
  const spin = new Float32Array(n);
  const col = new Color();
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (Math.random() * 2 - 1) * bx;
    pos[i * 3 + 1] = (Math.random() * 2 - 1) * by;
    pos[i * 3 + 2] = (Math.random() * 2 - 1) * bx;
    vel[i * 3] = spec.vel[0] + (Math.random() - 0.5) * spec.spread;
    vel[i * 3 + 1] = spec.vel[1] * (0.75 + Math.random() * 0.5) + (Math.random() - 0.5) * spec.spread * 0.3;
    vel[i * 3 + 2] = spec.vel[2] + (Math.random() - 0.5) * spec.spread;
    phase[i] = Math.random();
    size[i] = spec.size[0] + Math.random() * (spec.size[1] - spec.size[0]);
    // Written straight to the screen (no colour-space pass in this shader): sRGB as is.
    col.set(spec.colors[i % spec.colors.length]!);
    tint.set([col.r, col.g, col.b], i * 3);
    spin[i] = Math.random() * 6.28;
  }
  const centre = new Vector3();
  const focus = new Vector3();
  let obj: Points | LineSegments;
  let line: Float32Array | null = null;
  const geo = new BufferGeometry();
  if (spec.streak) {
    // Rain: a short line per drop along its fall.
    line = new Float32Array(n * 6);
    geo.setAttribute('position', new BufferAttribute(line, 3));
    obj = new LineSegments(geo, new LineBasicMaterial({ color: spec.colors[0], transparent: true, opacity: spec.opacity, depthWrite: false, fog: false }));
  } else {
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('size', new BufferAttribute(size, 1));
    geo.setAttribute('tint', new BufferAttribute(tint, 3));
    geo.setAttribute('phase', new BufferAttribute(phase, 1));
    geo.setAttribute('spin', new BufferAttribute(spin, 1));
    obj = new Points(geo, pointsMaterial(spec));
  }
  obj.frustumCulled = false;
  obj.renderOrder = 5;
  obj.name = 'weather';
  ctx.add(obj);
  let started = false;
  ctx.updatables.push({
    update: (dt, time) => {
      const cam = weatherFocus.camera;
      if (!cam) return;
      cam.getWorldPosition(focus);
      // The box sits round (and a little ahead of) the camera.
      if (!started) {
        centre.copy(focus);
        started = true;
      }
      centre.copy(focus);
      obj.position.copy(centre);
      const step = Math.min(dt, 0.05);
      for (let i = 0; i < n; i++) {
        const k = i * 3;
        const ph = phase[i]!;
        const sway = spec.sway ? Math.sin(time * (0.8 + ph) + ph * 30) * spec.sway : 0;
        pos[k] = pos[k]! + (vel[k]! + sway) * step;
        pos[k + 1] = pos[k + 1]! + vel[k + 1]! * step;
        pos[k + 2] = pos[k + 2]! + (vel[k + 2]! + sway * 0.6) * step;
        // Wrap inside the box (the box moved with the camera: particles stay world-fixed-ish).
        for (const [a, h] of [[k, bx], [k + 1, by], [k + 2, bx]] as const) {
          if (pos[a]! > h) pos[a] = pos[a]! - 2 * h;
          else if (pos[a]! < -h) pos[a] = pos[a]! + 2 * h;
        }
      }
      if (line) {
        const len = spec.streak!;
        for (let i = 0; i < n; i++) {
          const k = i * 3;
          const vx = vel[k]!;
          const vy = vel[k + 1]!;
          const vz = vel[k + 2]!;
          const l = Math.hypot(vx, vy, vz) || 1;
          line[i * 6] = pos[k]!;
          line[i * 6 + 1] = pos[k + 1]!;
          line[i * 6 + 2] = pos[k + 2]!;
          line[i * 6 + 3] = pos[k]! - (vx / l) * len;
          line[i * 6 + 4] = pos[k + 1]! - (vy / l) * len;
          line[i * 6 + 5] = pos[k + 2]! - (vz / l) * len;
        }
      } else (obj.material as ShaderMaterial).uniforms.time!.value = time;
      (geo.attributes.position as BufferAttribute).needsUpdate = true;
    },
  });
}

/** Storm lightning: the whole scene flashes white (a double strike now and then). */
function buildLightning(ctx: BuildContext): void {
  const flash = new AmbientLight('#dfe8ff', 0);
  flash.name = 'lightning';
  ctx.add(flash);
  let next = 4 + Math.random() * 6;
  let t = -1;
  let double = false;
  ctx.updatables.push({
    update: (dt) => {
      next -= dt;
      if (next <= 0) {
        t = 0;
        double = Math.random() < 0.5;
        next = 6 + Math.random() * 9;
      }
      if (t < 0) return;
      t += dt;
      // Sharp strike, a flicker, (maybe) a second strike, then gone.
      const pulse = (at: number, w: number) => Math.max(0, 1 - Math.abs(t - at) / w);
      flash.intensity = 5 * Math.max(pulse(0.04, 0.06), 0.6 * pulse(0.16, 0.05), double ? pulse(0.32, 0.07) : 0);
      if (t > 0.5) {
        t = -1;
        flash.intensity = 0;
      }
    },
  });
}
