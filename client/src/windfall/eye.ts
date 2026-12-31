import type { GunDef } from './sim/config';
import { settings } from './settings';

/** The hand and the eye: how the mouse turns you, what a shot does to your aim, and how the camera eases from one place to the next. */
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
/** Field of view is set side to side on a 16:9 screen, as people know it; the camera wants it top to bottom. */
export const upright = (across: number) => (Math.atan(Math.tan((across * Math.PI) / 360) * 0.5625) * 360) / Math.PI;
export const TILT = 1.45;
/** Radians for each count off the mouse: straight from the sensor, and after the computer has sped it up. */
const RAW = 0.0015, EASED = 0.0022;

export class Eye {
  /** Recoil as it stands, in radians, up and to the left. It is part of your aim: the crosshair, the camera and the shot all move together. */
  up = 0; side = 0;
  private upTo = 0; private sideTo = 0;
  private quiet = 9; private burst = 0;
  dist = 3.5; fov = upright(settings.fov); roll = 0; pan = 0;
  /** How far the camera is let out: straight in when a wall comes between, gently back out after. */
  private room = 9;
  /** Steps and stoops the camera has yet to follow, in metres. */
  private lift = 0; private dip = 0; private dipV = 0; private duck = 0;
  private wasY = NaN;
  private lastMove = 0; private fresh = true;

  get base(): number { return upright(settings.fov); }
  /** The mouse has just been caught: the first thing it reports is often a jump. */
  caught(): void { this.fresh = true; }
  /** One report from the mouse, as a turn (left, up). Zoomed in it is scaled so that things cross the screen at the same speed. */
  turn(dx: number, dy: number, raw: boolean, aiming: boolean, scoped: boolean): [number, number] {
    const size = Math.hypot(dx, dy);
    // Browsers now and then report one wild jump: nobody goes from rest to that in a single frame.
    if (this.fresh ? size > 180 : size > 700 && this.lastMove < 60) { this.fresh = false; return [0, 0]; }
    this.fresh = false; this.lastMove = size;
    const zoom = Math.tan((this.fov * Math.PI) / 360) / Math.tan((this.base * Math.PI) / 360), k = (raw ? RAW : EASED) * settings.look * (scoped ? settings.scope * zoom : aiming ? settings.aim * zoom : 1);
    return [-dx * k, this.pull(-dy * k * (settings.invert ? -1 : 1))];
  }
  /** Pulling down against the kick takes the kick back first, so when it settles you are still where you were aiming. */
  private pull(up: number): number {
    if (up >= 0 || this.upTo <= 0) return up;
    const eat = Math.min(this.upTo, -up);
    this.upTo -= eat; this.up -= eat;
    return up + eat;
  }
  /** A shot of your own. The side to side of a burst always goes the same way, so it can be learnt. */
  kick(g: GunDef, steady: boolean): void {
    if (this.quiet > 0.35) this.burst = 0;
    const n = this.burst++, k = steady ? 0.7 : 1;
    this.upTo += g.kick[0] * k * (n < 7 ? 1 : 0.55);
    this.sideTo += g.kick[1] * k * (n ? Math.sin(n * 0.85) : 0.3);
    this.quiet = 0;
  }
  /** The kick rises at once and dies away when the trigger is let go. */
  settle(dt: number): void {
    this.quiet += dt;
    const back = Math.exp(-dt * (this.quiet < 0.12 ? 0.8 : this.quiet < 0.24 ? 5 : 10)), chase = 1 - Math.exp(-dt * 45);
    this.upTo *= back; this.sideTo *= back;
    this.up += (this.upTo - this.up) * chase; this.side += (this.sideTo - this.side) * chase;
  }
  /** Knees giving on a landing: the view dips and comes back. The aim does not move. */
  land(v: number): void { this.dipV -= clamp((v - 5) * 0.16, 0, 2.6) * settings.shake; }
  /** How far above where it belongs the camera should sit, given where the head is now. */
  rise(y: number, crouch: boolean, floor: boolean, dt: number): number {
    const go = y - this.wasY, most = 8 * dt;
    if (floor && Number.isFinite(go) && Math.abs(go) < 1.4 && Math.abs(go) > most) this.lift -= go - Math.sign(go) * most;
    this.wasY = y;
    this.lift *= Math.exp(-dt * 13);
    if (Math.abs(this.lift) < 0.002) this.lift = 0;
    this.duck += ((crouch ? 1 : 0) - this.duck) * (1 - Math.exp(-dt * 15));
    if (Math.abs(this.duck - (crouch ? 1 : 0)) < 0.004) this.duck = crouch ? 1 : 0;
    const h = Math.min(dt, 0.033);
    this.dipV += (-this.dip * 190 - this.dipV * 17) * h; this.dip = clamp(this.dip + this.dipV * h, -0.32, 0.1);
    if (Math.abs(this.dip) < 0.001 && Math.abs(this.dipV) < 0.01) this.dip = this.dipV = 0;
    return this.lift + ((crouch ? 1 : 0) - this.duck) * 0.5 + this.dip;
  }
  /** Ease the camera to where this moment wants it: how far back, how much it widens, and how it leans. */
  ease(dt: number, dist: number, zoom: number, wide: number, roll: number, quick: number): void {
    const k = 1 - Math.exp(-dt * quick);
    this.dist += (dist - this.dist) * k;
    const want = (Math.atan((Math.tan((this.base * Math.PI) / 360) * wide) / zoom) * 360) / Math.PI;
    this.fov += (want - this.fov) * k;
    this.roll += (roll * settings.shake - this.roll) * (1 - Math.exp(-dt * 5));
  }
  /** In at once, out slowly. */
  back(free: number, dt: number): number {
    const want = Math.max(0, Math.min(this.dist, free));
    this.room = want < this.room ? want : this.room + (want - this.room) * (1 - Math.exp(-dt * 9));
    return Math.min(this.room, this.dist);
  }
}
