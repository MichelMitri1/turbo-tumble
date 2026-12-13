import * as THREE from 'three';

/**
 * The phone's sensors: where it's pointing (deviceorientation → a camera quaternion, Y up, the rear
 * camera looking down −Z) and how much its owner is moving (devicemotion → a step counter and a
 * "moving" level for weapon spread). Rotation only: a web page on an iPhone can't track position.
 */
type Perm = { requestPermission?: () => Promise<string> };

export async function requestMotion(): Promise<string | null> {
  try {
    for (const E of [DeviceOrientationEvent as unknown as Perm, DeviceMotionEvent as unknown as Perm]) {
      if (E?.requestPermission && (await E.requestPermission()) !== 'granted') return 'Motion access was refused. Allow it in Safari (aA → Website Settings) and reload.';
    }
  } catch (e) {
    return `Motion access failed: ${(e as Error).message}${window.isSecureContext ? '' : ' (the page must be https)'}`;
  }
  return null;
}

const D2R = Math.PI / 180;
const zee = new THREE.Vector3(0, 0, 1);
const euler = new THREE.Euler();
const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
const fwd = new THREE.Vector3();

export function screenAngle(): number {
  const a = screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0;
  return (a * D2R) as number;
}

export class Orientation {
  /** Smoothed camera attitude. */
  readonly q = new THREE.Quaternion();
  private readonly raw = new THREE.Quaternion();
  ok = false;
  lastT = 0;
  /** Manual attitude (desktop / tests): yaw, pitch in radians. */
  manual: { yaw: number; pitch: number } | null = null;

  start(): void {
    addEventListener('deviceorientation', (e) => {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      euler.set(e.beta * D2R, e.alpha * D2R, -e.gamma * D2R, 'YXZ');
      this.raw.setFromEuler(euler).multiply(q1).multiply(q0.setFromAxisAngle(zee, -screenAngle()));
      if (!this.ok) this.q.copy(this.raw);
      this.ok = true;
      this.lastT = performance.now();
    });
  }

  /** Per frame: ease towards the latest reading (the sensor runs at ~60 Hz with some jitter). */
  update(dt: number): void {
    if (this.manual) {
      euler.set(this.manual.pitch, this.manual.yaw, 0, 'YXZ');
      this.q.setFromEuler(euler);
      this.ok = true;
      return;
    }
    if (!this.ok) return;
    this.q.slerp(this.raw, 1 - Math.exp(-dt * 30));
  }

  /** Heading (rad, around Y; 0 = −Z) and pitch (rad, up positive) of where the camera looks. */
  aim(): { yaw: number; pitch: number } {
    fwd.set(0, 0, -1).applyQuaternion(this.q);
    return { yaw: Math.atan2(-fwd.x, -fwd.z), pitch: Math.asin(Math.max(-1, Math.min(1, fwd.y))) };
  }
}

/**
 * Steps from the accelerometer: a peak in |a| above gravity, at most ~4 a second. Plus a smoothed
 * "moving" level (0..1) from the jerkiness of the signal.
 */
export class Motion {
  steps = 0;
  moving = 0;
  /** Sharp flick (a throw / reload gesture): set when the rotation rate spikes. */
  flickAt = 0;
  private lp = 9.81;
  private hp = 0;
  private above = false;
  private lastStep = 0;
  private lastT = 0;

  start(): void {
    addEventListener('devicemotion', (e) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      const now = performance.now();
      const dt = this.lastT ? Math.min(0.1, (now - this.lastT) / 1000) : 0.016;
      this.lastT = now;
      const mag = Math.hypot(a.x, a.y, a.z);
      this.lp += (mag - this.lp) * Math.min(1, dt * 1.5);
      const d = mag - this.lp;
      this.hp += (d - this.hp) * Math.min(1, dt * 18);
      this.moving += (Math.min(1, Math.abs(this.hp) / 3) - this.moving) * Math.min(1, dt * 3);
      if (!this.above && this.hp > 1.6 && now - this.lastStep > 260) {
        this.above = true;
        this.lastStep = now;
        this.steps++;
      } else if (this.above && this.hp < 0.4) this.above = false;
      const r = e.rotationRate;
      if (r && Math.hypot(r.alpha ?? 0, r.beta ?? 0, r.gamma ?? 0) > 520) this.flickAt = now;
    });
  }
}

/** Keep the screen on while playing. */
export async function keepAwake(): Promise<void> {
  try {
    await (navigator as unknown as { wakeLock?: { request(t: string): Promise<unknown> } }).wakeLock?.request('screen');
  } catch {
    /* not allowed */
  }
}
