/**
 * Which device axis each of rotationRate's alpha / beta / gamma turns about. The spec's text long said
 * z / x / y; browsers ship x / y / z. Getting it wrong scrambles every swing, so it isn't assumed: it's
 * learnt by comparing the gyro with how the phone's own attitude is actually turning.
 *   map 0: alpha → x, beta → y, gamma → z      map 1: beta → x, gamma → y, alpha → z
 */
type Q = [number, number, number, number]; // x, y, z, w
type V = [number, number, number];

export const mapGyro = (g: V, map: number, sign = 1): V => (map === 0 ? [g[0] * sign, g[1] * sign, g[2] * sign] : [g[1] * sign, g[2] * sign, g[0] * sign]);

export class GyroAxes {
  private readonly score = [0, 0];
  private n = 0;
  private prev: Q | null = null;
  private prevT = 0;
  /** True once the readings have clearly agreed with one mapping. */
  sure = false;

  constructor(
    public map: 0 | 1 = 0,
    public sign: 1 | -1 = 1,
  ) {}

  /**
   * One attitude sample (device → world, at `t` ms) with the latest raw gyro reading (alpha, beta,
   * gamma in rad/s). The turn between two attitude samples is the phone's true angular velocity (slow
   * and a little late, but unambiguous): whichever reading of the gyro keeps agreeing with it is the
   * right one. Returns true when the mapping just changed.
   */
  feed(ref: Q, t: number, g: V): boolean {
    const p = this.prev;
    const dt = (t - this.prevT) / 1000;
    this.prev = ref;
    this.prevT = t;
    if (!p || dt < 0.004 || dt > 0.1) return false;
    // conj(prev) * ref: the turn in the device's own axes.
    let d: Q = [
      p[3] * ref[0] - p[0] * ref[3] - p[1] * ref[2] + p[2] * ref[1],
      p[3] * ref[1] + p[0] * ref[2] - p[1] * ref[3] - p[2] * ref[0],
      p[3] * ref[2] - p[0] * ref[1] + p[1] * ref[0] - p[2] * ref[3],
      p[3] * ref[3] + p[0] * ref[0] + p[1] * ref[1] + p[2] * ref[2],
    ];
    if (d[3] < 0) d = [-d[0], -d[1], -d[2], -d[3]];
    const wr: V = [(2 * d[0]) / dt, (2 * d[1]) / dt, (2 * d[2]) / dt];
    const lr = Math.hypot(...wr);
    const lg = Math.hypot(...g);
    // Only clear, plausible turning counts (the attitude's angles jump about with the phone held upright).
    if (lr < 0.7 || lr > 12 || lg < 0.7 || lr > lg * 2.2 || lg > lr * 2.2) return false;
    for (const m of [0, 1]) {
      const c = mapGyro(g, m);
      this.score[m] = this.score[m]! * 0.995 + (wr[0] * c[0] + wr[1] * c[1] + wr[2] * c[2]) / (lr * lg);
    }
    if (++this.n < 25) return false;
    const best = Math.abs(this.score[0]!) >= Math.abs(this.score[1]!) ? 0 : 1;
    const top = Math.abs(this.score[best]!);
    if (top < 8 || top < Math.abs(this.score[1 - best]!) * 1.5 + 3) return false;
    const sign = this.score[best]! > 0 ? 1 : -1;
    this.sure = true;
    if (best === this.map && sign === this.sign) return false;
    this.map = best;
    this.sign = sign;
    return true;
  }
}
