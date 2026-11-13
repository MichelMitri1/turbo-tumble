/**
 * Throwing with the mouse (or a finger): move to aim; hold the button, pull back, and flick forward —
 * the flick's speed is the dart's speed (too slow lands low, too fast flies high) and its line is the
 * dart's line (a crooked flick pulls it sideways). The "right" speed is your own: it adapts to your
 * usual flick, so what counts is throwing the same way every time — like real darts.
 * Space throws a clean dart (aim with the arrow keys) for keyboard players.
 */
export interface ThrowGesture {
  /** Flick speed relative to your usual one (1 = your normal throw). */
  speed: number;
  /** Sideways angle of the flick (radians; + = to the right). */
  lateral: number;
}

export class ThrowInput {
  /** Aim movement since the last read (board metres). */
  private aimDx = 0;
  private aimDy = 0;
  /** Board metres per pixel of mouse movement. */
  sensitivity = 0.00032;
  enabled = false;
  /** 0 … 1 while a throw is being drawn back (for the dart in hand). */
  draw = 0;
  /** Your usual flick speed (px/s), learnt. */
  private usual = 1500;
  private down = false;
  private pulled = 0;
  private samples: Array<{ t: number; dx: number; dy: number }> = [];
  private pending: ThrowGesture | null = null;
  private keys = new Set<string>();

  constructor(private readonly el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse' && document.pointerLockElement !== el) {
        void el.requestPointerLock?.();
        return;
      }
      if (e.button !== 0) return;
      this.down = true;
      this.pulled = 0;
      this.samples = [];
      el.setPointerCapture?.(e.pointerId);
    });
    addEventListener('pointermove', (e) => this.onMove(e));
    addEventListener('pointerup', () => this.release());
    addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'Space' && this.enabled) {
        // A keyboard throw is a decent one, not a perfect one: a little pace and line, like any throw.
        const g = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;
        this.pending = { speed: 1 + g() * 0.06, lateral: g() * 0.03 };
        e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  get locked(): boolean {
    return document.pointerLockElement === this.el;
  }

  private onMove(e: PointerEvent): void {
    if (!this.enabled) return;
    const touch = e.pointerType !== 'mouse';
    if (!touch && !this.locked) return;
    const mx = touch ? e.movementX || 0 : e.movementX;
    const my = touch ? e.movementY || 0 : e.movementY;
    if (!this.down) {
      // Aiming.
      this.aimDx += mx * this.sensitivity;
      this.aimDy -= my * this.sensitivity;
      return;
    }
    // Throwing: pull back (down), then flick forward (up).
    const now = performance.now();
    this.samples.push({ t: now, dx: mx, dy: my });
    while (this.samples.length && now - this.samples[0]!.t > 90) this.samples.shift();
    this.pulled += my;
    this.draw = Math.max(0, Math.min(1, this.pulled / 140));
    // Pushed forward past where the pull started: that's the release.
    if (this.pulled < -20 && this.flickSpeed() > 300) this.release();
  }

  private flickSpeed(): number {
    const s = this.samples;
    if (s.length < 2) return 0;
    const dt = Math.max(8, s[s.length - 1]!.t - s[0]!.t) / 1000;
    const up = -s.reduce((a, x) => a + x.dy, 0);
    return up / dt;
  }

  private release(): void {
    if (!this.down) return;
    this.down = false;
    this.draw = 0;
    const sp = this.flickSpeed();
    if (sp < 250) return; // no real flick: nothing thrown
    const s = this.samples;
    const dx = s.reduce((a, x) => a + x.dx, 0);
    const dy = -s.reduce((a, x) => a + x.dy, 0);
    const lateral = Math.atan2(dx, Math.max(1, dy));
    const speed = sp / this.usual;
    // Learn the player's usual flick (slowly: one odd throw doesn't move it).
    this.usual += (sp - this.usual) * 0.12;
    this.pending = { speed, lateral };
  }

  /** Aim movement since the last call (keyboard arrows too). */
  takeAim(dt: number): [number, number] {
    let x = this.aimDx;
    let y = this.aimDy;
    this.aimDx = this.aimDy = 0;
    const k = 0.08 * dt;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) x -= k;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) x += k;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) y += k;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) y -= k;
    return [x, y];
  }

  /** A finished throw, if there is one. */
  take(): ThrowGesture | null {
    const p = this.pending;
    this.pending = null;
    return p;
  }

  get drawing(): boolean {
    return this.down;
  }
}
