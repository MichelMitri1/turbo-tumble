import { conj, integrate, mul, type Q, type V } from '../client/src/padel/remote/attitude';

/**
 * A simulated phone in a racket hand, for checking the attitude filter: a ready-position sway with a
 * hard swing every couple of seconds, sampled as a phone's browser hands it over — the gyro at 60 Hz
 * with noise, events a few ms late and jittery, now and then a hitch (samples in a bunch) or a lost
 * sample, and the fused attitude a sample behind.
 */
export interface Estimator {
  reference(q: Q): void;
  gyro(w: V, tEv: number): void;
  q: Q | null;
  t: number;
}

export function simulate(est: Estimator, secs = 40, seed0 = 11, o = { lost: 0.01, hitch: 0.01, jitter: 5 }): { rms: number; max: number; swingRms: number; restRms: number } {
  let seed = seed0;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const P = 1000 / 60;
  const fine = 1; // ms
  const rate = (ms: number): V => {
    const t = ms / 1000;
    const sway: V = [0.25 * Math.sin(t * 1.7), 0.2 * Math.sin(t * 1.1 + 1), 0.3 * Math.cos(t * 0.9)];
    // A swing: 0.22 s, up to ~24 rad/s, about an axis that changes from swing to swing.
    const k = Math.floor(t / 2);
    const u = (t - k * 2 - 1) / 0.22;
    if (u < 0 || u > 1) return sway;
    const a = 24 * Math.sin(Math.PI * u) ** 2 * (k % 2 ? -1 : 1);
    const ph = k * 1.3;
    return [sway[0] + a * 0.5 * Math.cos(ph), sway[1] + a * 0.3 * Math.sin(ph), sway[2] + a * 0.8];
  };
  // The truth, every ms (starting upright-ish, like a racket handle).
  const truth: Q[] = [];
  let q: Q = [Math.sin(0.6), 0, 0, Math.cos(0.6)];
  const n = Math.round((secs * 1000) / fine);
  for (let i = 0; i <= n; i++) {
    truth.push(q);
    q = integrate(q, rate((i + 0.5) * fine), fine / 1000);
  }
  const at = (ms: number): Q => truth[Math.max(0, Math.min(n, Math.round(ms / fine)))]!;
  const out: Array<{ s: number; t: number; q: Q; fast: boolean }> = [];
  let hitch = 0;
  let lastEv = 0;
  for (let k = 1; k * P < secs * 1000 - 50; k++) {
    const s = k * P;
    if (rnd() < o.lost) continue; // lost
    if (rnd() < o.hitch) hitch = s + 25 + rnd() * 20; // the page was busy: this and the next arrive together
    const tEv = Math.max(lastEv + 0.1, hitch > s ? hitch : s + 4 + rnd() * o.jitter);
    lastEv = tEv;
    // The attitude: a sample stale, a little noisy.
    const r = at(s - P);
    est.reference(r.map((x) => x + (rnd() - 0.5) * 0.002) as Q);
    const w = rate(s);
    est.gyro(w.map((x) => x + (rnd() - 0.5) * 0.02) as V, tEv);
    if (est.q && s > 500) out.push({ s, t: est.t, q: est.q, fast: Math.hypot(...w) > 3 });
  }
  // The estimate claims to be the phone at est.t: compare with the truth then (less the link's
  // constant delay, which the game measures and removes).
  const delay = out.reduce((a, o) => a + (o.t - o.s), 0) / out.length;
  let sum = 0, max = 0, sw = 0, swN = 0, re = 0, reN = 0;
  for (const o of out) {
    const d = mul(conj(at(o.t - delay)), o.q);
    const e = 2 * Math.atan2(Math.hypot(d[0], d[1], d[2]), Math.abs(d[3])) * (180 / Math.PI);
    sum += e * e;
    max = Math.max(max, e);
    if (o.fast) (sw += e * e), swN++;
    else (re += e * e), reN++;
  }
  return { rms: Math.sqrt(sum / out.length), max, swingRms: Math.sqrt(sw / Math.max(1, swN)), restRms: Math.sqrt(re / Math.max(1, reN)) };
}
