/** Keyboard + gamepad → driver controls and action presses. */
export interface DriveInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: number;
  shiftUp: boolean;
  shiftDown: boolean;
  look: { x: number; y: number };
}

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private padPrev: boolean[] = [];
  private padSteer = 0;
  usingPad = false;
  /** Mouse drag orbit. */
  drag = { active: false, dx: 0, dy: 0, wheel: 0 };

  constructor(el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
      this.usingPad = false;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    el.addEventListener('pointerdown', (e) => {
      if (e.button === 0 || e.button === 2) {
        this.drag.active = true;
        el.setPointerCapture(e.pointerId);
      }
    });
    el.addEventListener('pointerup', () => (this.drag.active = false));
    el.addEventListener('pointermove', (e) => {
      if (!this.drag.active) return;
      this.drag.dx += e.movementX;
      this.drag.dy += e.movementY;
    });
    el.addEventListener('wheel', (e) => (this.drag.wheel += Math.sign(e.deltaY)), { passive: true });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** True once per key press (codes like 'KeyR'); gamepad buttons map to 'Pad<n>'. */
  hit(code: string): boolean {
    if (this.pressed.has(code)) {
      this.pressed.delete(code);
      return true;
    }
    return false;
  }
  down(code: string): boolean {
    return this.keys.has(code);
  }

  endFrame(): void {
    this.pressed.clear();
  }

  read(dt: number): DriveInput {
    const k = (c: string) => (this.keys.has(c) ? 1 : 0);
    let throttle = Math.max(k('KeyW'), k('ArrowUp'));
    let brake = Math.max(k('KeyS'), k('ArrowDown'));
    const steerKey = Math.max(k('KeyD'), k('ArrowRight')) - Math.max(k('KeyA'), k('ArrowLeft'));
    let steer = steerKey;
    let handbrake = k('Space');
    let shiftUp = this.keys.has('KeyE');
    let shiftDown = this.keys.has('KeyQ');
    const look = { x: 0, y: 0 };
    const pad = navigator.getGamepads?.().find((p) => p && p.connected);
    if (pad) {
      const b = (i: number) => pad.buttons[i]?.value ?? 0;
      const ax = (i: number) => pad.axes[i] ?? 0;
      const dz = (v: number, d = 0.08) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));
      const sx = dz(ax(0));
      const any = b(7) > 0.05 || b(6) > 0.05 || Math.abs(sx) > 0 || pad.buttons.some((x) => x.pressed);
      if (any) this.usingPad = true;
      if (this.usingPad) {
        throttle = Math.max(throttle, b(7));
        brake = Math.max(brake, b(6));
        // Slight non-linear steering for precision near centre.
        const target = Math.sign(sx) * Math.pow(Math.abs(sx), 1.4);
        this.padSteer += (target - this.padSteer) * Math.min(1, dt * 18);
        if (steerKey === 0) steer = this.padSteer;
        handbrake = Math.max(handbrake, b(1) > 0.5 ? 1 : 0, b(0) > 0.5 ? 1 : 0);
        shiftUp ||= b(5) > 0.5;
        shiftDown ||= b(4) > 0.5;
        look.x = dz(ax(2), 0.15);
        look.y = dz(ax(3), 0.15);
        pad.buttons.forEach((btn, i) => {
          if (btn.pressed && !this.padPrev[i]) this.pressed.add(`Pad${i}`);
          this.padPrev[i] = btn.pressed;
        });
      }
    }
    return { throttle, brake, steer, handbrake, shiftUp, shiftDown, look };
  }
}
