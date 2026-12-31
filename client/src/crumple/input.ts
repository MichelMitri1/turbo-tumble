/**
 * Keyboard and gamepads. Alone, one driver may use anything that is plugged in; in split screen
 * every player holds exactly one device and nothing else reaches their car.
 */
import type { Controls } from './sim/vehicle';

/** 'any' = everything (solo), 'keys' = whole keyboard, 'pad0' … = that gamepad. */
export type Device = 'any' | 'keys' | `pad${number}`;

export interface DriveInput extends Controls {
  look: { x: number; y: number };
}

/** Actions besides driving, with their key and gamepad button. */
const ACTIONS = {
  pause: ['Escape', 9],
  recover: ['KeyR', 3],
  camera: ['KeyC', 8],
  lights: ['KeyL', 12],
  back: ['KeyV', 10],
} as const satisfies Record<string, readonly [string, number]>;
export type Action = keyof typeof ACTIONS;

const dead = (v: number, d: number) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));

interface Hand {
  steer: number;
  keySteer: number;
}

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private padNow = new Map<number, boolean[]>();
  private padHit = new Map<number, Set<number>>();
  private hands = new Map<Device, Hand>();
  /** Which kind of device was touched last (for on-screen hints). */
  last: Device = 'keys';
  /** Mouse drag orbit. */
  drag = { active: false, dx: 0, dy: 0, wheel: 0 };
  onPads: (() => void) | null = null;

  constructor(el: HTMLElement) {
    addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') && e.code !== 'Escape') return;
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'F1', 'F3'].includes(e.code) && !(t instanceof HTMLButtonElement)) e.preventDefault();
      this.last = 'keys';
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('gamepadconnected', () => this.onPads?.());
    addEventListener('gamepaddisconnected', () => this.onPads?.());
    el.addEventListener('pointerdown', (e) => {
      if (e.button === 0 || e.button === 2) {
        this.drag.active = true;
        el.setPointerCapture(e.pointerId);
      }
    });
    el.addEventListener('pointerup', () => (this.drag.active = false));
    el.addEventListener('pointercancel', () => (this.drag.active = false));
    el.addEventListener('pointermove', (e) => {
      if (!this.drag.active) return;
      this.drag.dx += e.movementX;
      this.drag.dy += e.movementY;
    });
    el.addEventListener('wheel', (e) => (this.drag.wheel += Math.sign(e.deltaY)), { passive: true });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  pads(): Gamepad[] {
    return (navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p && p.connected);
  }

  /** Read the gamepads once at the start of a frame. */
  poll(): void {
    for (const p of this.pads()) {
      const prev = this.padNow.get(p.index) ?? [];
      const hits = new Set<number>();
      const now = p.buttons.map((b, i) => {
        const on = b.pressed || b.value > 0.5;
        if (on && !prev[i]) hits.add(i);
        return on;
      });
      if (hits.size) this.last = `pad${p.index}`;
      this.padNow.set(p.index, now);
      this.padHit.set(p.index, hits);
    }
  }

  /** True once per key press (codes like 'KeyR'). */
  hit(code: string): boolean {
    return this.pressed.delete(code);
  }
  down(code: string): boolean {
    return this.keys.has(code);
  }
  /** Gamepad buttons pressed this frame on any pad (menus). */
  padHits(): Set<number> {
    const s = new Set<number>();
    for (const h of this.padHit.values()) for (const b of h) s.add(b);
    return s;
  }
  /** Pad index of a button press this frame, for joining split screen. */
  padPressing(button: number): number | null {
    for (const [i, h] of this.padHit) if (h.has(button)) return i;
    return null;
  }

  action(d: Device, a: Action): boolean {
    const [key, btn] = ACTIONS[a];
    if ((d === 'any' || d === 'keys') && this.hit(key)) return true;
    for (const [i, h] of this.padHit) if ((d === 'any' || d === `pad${i}`) && h.delete(btn)) return true;
    return false;
  }

  endFrame(): void {
    this.pressed.clear();
    this.padHit.clear();
  }

  connected(d: Device): boolean {
    return d === 'any' || d === 'keys' || this.pads().some((p) => d === `pad${p.index}`);
  }

  read(d: Device, dt: number): DriveInput {
    const out: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: 0, shiftUp: false, shiftDown: false, look: { x: 0, y: 0 } };
    let h = this.hands.get(d);
    if (!h) this.hands.set(d, (h = { steer: 0, keySteer: 0 }));
    if (d === 'any' || d === 'keys') {
      const k = (...c: string[]) => (c.some((q) => this.keys.has(q)) ? 1 : 0);
      out.throttle = k('KeyW', 'ArrowUp');
      out.brake = k('KeyS', 'ArrowDown');
      out.handbrake = k('Space');
      out.shiftUp = !!k('KeyE');
      out.shiftDown = !!k('KeyQ');
      out.steer = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    }
    for (const p of this.pads()) {
      if (d !== 'any' && d !== `pad${p.index}`) continue;
      const b = (i: number) => p.buttons[i]?.value ?? 0;
      const sx = dead(p.axes[0] ?? 0, 0.08);
      // Finer near the centre.
      const want = Math.sign(sx) * Math.abs(sx) ** 1.4;
      h.steer += (want - h.steer) * Math.min(1, dt * 18);
      if (out.steer === 0) out.steer = Math.abs(h.steer) < 0.004 ? 0 : h.steer;
      out.throttle = Math.max(out.throttle, b(7));
      out.brake = Math.max(out.brake, b(6));
      out.handbrake = Math.max(out.handbrake, b(0) > 0.5 || b(1) > 0.5 ? 1 : 0);
      out.shiftUp ||= b(5) > 0.5;
      out.shiftDown ||= b(4) > 0.5;
      out.look.x += dead(p.axes[2] ?? 0, 0.15);
      out.look.y += dead(p.axes[3] ?? 0, 0.15);
      if (d === 'any' && (b(7) > 0.1 || Math.abs(sx) > 0.2)) this.last = `pad${p.index}`;
    }
    return out;
  }

  static label(d: Device): string {
    return d === 'keys' ? 'Keyboard' : d === 'any' ? 'Any device' : `Gamepad ${Number(d.slice(3)) + 1}`;
  }
}
