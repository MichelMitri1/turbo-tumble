import { FilesetResolver, ObjectDetector, PoseLandmarker } from '@mediapipe/tasks-vision';
import { SIG_BINS, type LfPlayer } from './protocol';

/**
 * What the phone's camera sees: people (EfficientDet-Lite0 finds them, even small and far away;
 * MediaPipe Pose adds a skeleton to the nearer ones for precise head / body / limb hitboxes), a
 * distance estimate from their size in the frame, a track id that sticks to each person from frame
 * to frame, and who they are, from the colours they wear.
 */
export interface Box { x: number; y: number; w: number; h: number }
export interface Person {
  track: number;
  /** Normalised to the full camera frame (0..1). */
  box: Box;
  score: number;
  /** Pose landmarks: 33 × (x, y, visibility), full-frame normalised. */
  lm: Float32Array | null;
  /** Metres (estimate). */
  dist: number;
  seenAt: number;
  /** Re-identification: running match score per player id, the winner and when it was last sampled. */
  votes: Map<string, number>;
  who?: string;
  whoScore: number;
  sampledAt: number;
  /** Current colour signature (for the debug overlay). */
  sig?: number[];
}

export type Region = 'head' | 'body' | 'limb';
type Fileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

const VIS = 0.45;
const L = { nose: 0, eyeL: 2, eyeR: 5, earL: 7, earR: 8, shL: 11, shR: 12, elL: 13, elR: 14, wrL: 15, wrR: 16, hipL: 23, hipR: 24, knL: 25, knR: 26, anL: 27, anR: 28 };
const LIMBS: Array<[number, number, number]> = [
  [L.shL, L.elL, 0.17], [L.elL, L.wrL, 0.15], [L.shR, L.elR, 0.17], [L.elR, L.wrR, 0.15],
  [L.hipL, L.knL, 0.22], [L.knL, L.anL, 0.18], [L.hipR, L.knR, 0.22], [L.knR, L.anR, 0.18],
];

export class Vision {
  private fileset: Fileset | null = null;
  private det: ObjectDetector | null = null;
  private pose: PoseLandmarker | null = null;
  /** The frame we analyse (a centre crop of the camera when aiming down sights). */
  readonly work: HTMLCanvasElement | OffscreenCanvas = typeof document === 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
  private readonly wctx = this.work.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  private lastTs = 0;
  private nextTrack = 1;
  people: Person[] = [];
  /** Last detection cost (ms). */
  ms = 0;
  ready = false;
  error = '';
  private crop = 1;

  async init(withPose = true): Promise<void> {
    try {
      this.fileset ??= await FilesetResolver.forVisionTasks(`${location.origin}/mediapipe`);
      const fs = this.fileset;
      const make = async <T>(f: (d: 'GPU' | 'CPU') => Promise<T>) => { try { return await f('GPU'); } catch { return f('CPU'); } };
      this.det ??= await make((delegate) => ObjectDetector.createFromOptions(fs, {
        baseOptions: { modelAssetPath: '/assets/live/efficientdet_lite0.tflite', delegate },
        runningMode: 'VIDEO', scoreThreshold: 0.32, categoryAllowlist: ['person'], maxResults: 6,
      }));
      if (withPose) this.pose ??= await make((delegate) => PoseLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: '/assets/padel/pose/pose_landmarker_lite.task', delegate },
        runningMode: 'VIDEO', numPoses: 4, minPoseDetectionConfidence: 0.45, minPosePresenceConfidence: 0.45, minTrackingConfidence: 0.45,
      }));
      this.ready = true;
    } catch (e) {
      this.error = (e as Error).message ?? String(e);
    }
  }

  /** Only the pose model (the colour scan with the front camera). */
  async initPose(): Promise<void> {
    try {
      this.fileset ??= await FilesetResolver.forVisionTasks(`${location.origin}/mediapipe`);
      const fs = this.fileset;
      this.pose ??= await PoseLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: '/assets/padel/pose/pose_landmarker_lite.task', delegate: 'GPU' },
        runningMode: 'VIDEO', numPoses: 1,
      }).catch(() => PoseLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: '/assets/padel/pose/pose_landmarker_lite.task', delegate: 'CPU' },
        runningMode: 'VIDEO', numPoses: 1,
      }));
    } catch (e) {
      this.error = (e as Error).message ?? String(e);
    }
  }

  private ts(): number {
    const t = Math.max(this.lastTs + 1, Math.round(performance.now()));
    this.lastTs = t;
    return t;
  }

  /** Copy the camera frame (centre-cropped by `crop`) into the work canvas. */
  grab(video: HTMLVideoElement | ImageBitmap, crop = 1, width = 640, precropped = false): boolean {
    const isVid = 'videoWidth' in video;
    const vw = isVid ? video.videoWidth : video.width, vh = isVid ? video.videoHeight : video.height;
    if (!vw || !vh || (isVid && video.readyState < 2)) return false;
    this.crop = Math.max(1, crop);
    const w = width, h = Math.round((width * vh) / vw);
    if (this.work.width !== w || this.work.height !== h) { this.work.width = w; this.work.height = h; }
    // A bitmap from the page is already the centre crop.
    const sw = precropped ? vw : vw / this.crop, sh = precropped ? vh : vh / this.crop;
    this.wctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, w, h);
    return true;
  }

  /** Work-canvas normalised → full-frame normalised. */
  private full(n: number): number {
    return 0.5 + (n - 0.5) / this.crop;
  }
  /** Full-frame normalised → work-canvas normalised. */
  private toWork(n: number): number {
    return 0.5 + (n - 0.5) * this.crop;
  }

  /** Run both detectors on the work canvas. `vfov` = the camera frame's vertical field of view (rad). */
  detect(vfov: number, aspect: number): Person[] {
    const t0 = performance.now();
    const found: Array<{ box: Box; score: number; lm: Float32Array | null }> = [];
    const W = this.work.width, H = this.work.height;
    if (this.det) {
      const r = this.det.detectForVideo(this.work as HTMLCanvasElement, this.ts());
      for (const d of r.detections) {
        const b = d.boundingBox;
        if (!b) continue;
        const x0 = this.full(b.originX / W), y0 = this.full(b.originY / H);
        const x1 = this.full((b.originX + b.width) / W), y1 = this.full((b.originY + b.height) / H);
        found.push({ box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, score: d.categories[0]?.score ?? 0.5, lm: null });
      }
    }
    if (this.pose) {
      const r = this.pose.detectForVideo(this.work as HTMLCanvasElement, this.ts());
      for (const lms of r.landmarks) {
        const lm = new Float32Array(33 * 3);
        let x0 = 1, y0 = 1, x1 = 0, y1 = 0, n = 0;
        lms.forEach((p, i) => {
          const x = this.full(p.x), y = this.full(p.y), v = p.visibility ?? 1;
          lm[i * 3] = x; lm[i * 3 + 1] = y; lm[i * 3 + 2] = v;
          if (v > VIS) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); n++; }
        });
        if (n < 4) continue;
        // Landmarks stop at the eyes: grow the box to the top of the head and out to the shoulders.
        const pad = (x1 - x0) * 0.12;
        const pb: Box = { x: x0 - pad, y: y0 - (y1 - y0) * 0.08, w: x1 - x0 + pad * 2, h: (y1 - y0) * 1.1 };
        let best = -1, bestIou = 0.2;
        found.forEach((f, i) => { const u = iou(f.box, pb); if (!f.lm && u > bestIou) { bestIou = u; best = i; } });
        if (best >= 0) found[best]!.lm = lm;
        else found.push({ box: pb, score: 0.5, lm });
      }
    }
    // Track: keep ids (and who-is-who votes) on the same person between frames.
    const now = performance.now();
    const prev = this.people.filter((p) => now - p.seenAt < 600);
    const used = new Set<Person>();
    const out: Person[] = [];
    for (const f of found) {
      let best: Person | undefined, bu = 0.15;
      for (const p of prev) { if (used.has(p)) continue; const u = iou(p.box, f.box); if (u > bu) { bu = u; best = p; } }
      const p: Person = best ?? { track: this.nextTrack++, box: f.box, score: f.score, lm: null, dist: 5, seenAt: now, votes: new Map(), whoScore: 0, sampledAt: 0 };
      if (best) used.add(best);
      p.box = f.box; p.score = f.score; p.lm = f.lm; p.seenAt = now;
      p.dist = distanceOf(p, vfov, aspect);
      out.push(p);
    }
    // Keep briefly-lost people a moment (a missed frame shouldn't drop their name tag).
    for (const p of prev) if (!used.has(p) && now - p.seenAt < 250) out.push(p);
    this.people = out;
    this.ms = performance.now() - t0;
    return out;
  }

  /** Front camera, one person: their pose (for the colour scan). */
  detectPose(): Float32Array | null {
    if (!this.pose) return null;
    const r = this.pose.detectForVideo(this.work as HTMLCanvasElement, this.ts());
    const lms = r.landmarks[0];
    if (!lms) return null;
    const lm = new Float32Array(33 * 3);
    lms.forEach((p, i) => { lm[i * 3] = p.x; lm[i * 3 + 1] = p.y; lm[i * 3 + 2] = p.visibility ?? 1; });
    return lm;
  }

  /** The colours someone in the frame is wearing (their torso), from the work canvas. */
  sample(p: { box: Box; lm: Float32Array | null }, front = false): { sig: number[]; swatch: string[] } | null {
    const r = torso(p, front);
    if (!r) return null;
    const W = this.work.width, H = this.work.height;
    const conv = front ? (n: number) => n : (n: number) => this.toWork(n);
    const x0 = Math.max(0, Math.floor(conv(r.x0) * W)), x1 = Math.min(W, Math.ceil(conv(r.x1) * W));
    const y0 = Math.max(0, Math.floor(conv(r.y0) * H)), y1 = Math.min(H, Math.ceil(conv(r.y1) * H));
    if (x1 - x0 < 3 || y1 - y0 < 3) return null;
    const img = this.wctx.getImageData(x0, y0, x1 - x0, y1 - y0);
    return signature(img.data);
  }

  /**
   * Who is this? Compares their colours with every player's scanned signature. The scores build up
   * over a few samples so the name tag doesn't flicker.
   */
  identify(p: Person, players: Array<Pick<LfPlayer, 'id' | 'sig'>>, now: number): void {
    if (now - p.sampledAt < 450) return;
    p.sampledAt = now;
    const s = this.sample(p);
    if (!s) return;
    p.sig = s.sig;
    for (const pl of players) {
      if (!pl.sig) continue;
      const m = similarity(s.sig, pl.sig);
      p.votes.set(pl.id, (p.votes.get(pl.id) ?? m) * 0.6 + m * 0.4);
    }
    let best = '', bs = 0;
    for (const [id, v] of p.votes) if (players.some((x) => x.id === id) && v > bs) { bs = v; best = id; }
    p.who = best || undefined;
    p.whoScore = bs;
  }
}

function iou(a: Box, b: Box): number {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const u = a.w * a.h + b.w * b.h - i;
  return u > 0 ? i / u : 0;
}

const vis = (lm: Float32Array, i: number) => lm[i * 3 + 2]! > VIS;
const px = (lm: Float32Array, i: number, aspect: number) => [lm[i * 3]! * aspect, lm[i * 3 + 1]!] as const;

/** Shoulder width in frame-height units (x scaled by aspect), or 0. */
function shoulderW(lm: Float32Array, aspect: number): number {
  if (!vis(lm, L.shL) || !vis(lm, L.shR)) return 0;
  const [ax, ay] = px(lm, L.shL, aspect), [bx, by] = px(lm, L.shR, aspect);
  return Math.hypot(ax - bx, ay - by);
}

/** Distance (m) from apparent size: torso length, else shoulders, else the whole box. */
function distanceOf(p: Person, vfov: number, aspect: number): number {
  const k = (real: number, frac: number) => real / Math.tan(Math.max(1e-3, frac * vfov));
  const lm = p.lm;
  let d = 0;
  if (lm && vis(lm, L.shL) && vis(lm, L.shR) && vis(lm, L.hipL) && vis(lm, L.hipR)) {
    const sx = (lm[L.shL * 3]! + lm[L.shR * 3]!) / 2 * aspect, sy = (lm[L.shL * 3 + 1]! + lm[L.shR * 3 + 1]!) / 2;
    const hx = (lm[L.hipL * 3]! + lm[L.hipR * 3]!) / 2 * aspect, hy = (lm[L.hipL * 3 + 1]! + lm[L.hipR * 3 + 1]!) / 2;
    d = k(0.5, Math.hypot(sx - hx, sy - hy));
  } else if (lm && shoulderW(lm, aspect) > 0) d = k(0.4, shoulderW(lm, aspect));
  else {
    const b = p.box;
    const whole = b.y > 0.02 && b.y + b.h < 0.98;
    d = whole ? k(1.7, b.h) : k(0.48, b.w * aspect);
  }
  return Math.max(0.5, Math.min(40, d));
}

/** Where someone's shirt is (full-frame normalised). The front camera's selfie has no hips: take below the shoulders. */
function torso(p: { box: Box; lm: Float32Array | null }, front: boolean): { x0: number; y0: number; x1: number; y1: number } | null {
  const lm = p.lm;
  if (lm && vis(lm, L.shL) && vis(lm, L.shR)) {
    const ax = lm[L.shL * 3]!, ay = lm[L.shL * 3 + 1]!, bx = lm[L.shR * 3]!, by = lm[L.shR * 3 + 1]!;
    const xl = Math.min(ax, bx), xr = Math.max(ax, bx), w = xr - xl;
    const top = Math.max(ay, by);
    let bottom: number;
    if (vis(lm, L.hipL) && vis(lm, L.hipR)) bottom = Math.min(lm[L.hipL * 3 + 1]!, lm[L.hipR * 3 + 1]!);
    else bottom = front ? 0.98 : top + w * 1.2;
    const h = bottom - top;
    if (h <= 0.01 || w <= 0.01) return null;
    return { x0: xl + w * 0.22, x1: xr - w * 0.22, y0: top + h * 0.15, y1: top + h * (front ? 0.85 : 0.7) };
  }
  if (front) return { x0: 0.3, x1: 0.7, y0: 0.72, y1: 0.97 };
  const b = p.box;
  return { x0: b.x + b.w * 0.32, x1: b.x + b.w * 0.68, y0: b.y + b.h * 0.22, y1: b.y + b.h * 0.42 };
}

// ------------------------------------------------------------------ colour signatures

/** 16 hue bins weighted by saturation, plus black / dark grey / light grey / white. */
export function signature(d: Uint8ClampedArray): { sig: number[]; swatch: string[] } {
  const hist = new Float64Array(SIG_BINS);
  const rgb = new Float64Array(SIG_BINS * 3);
  const cnt = new Float64Array(SIG_BINS);
  for (let i = 0; i < d.length; i += 8) {
    const r = d[i]! / 255, g = d[i + 1]! / 255, b = d[i + 2]! / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), v = max, c = max - min;
    const s = max > 0 ? c / max : 0;
    let bin: number, w = 1;
    if (v < 0.16) bin = 16;
    else if (s < 0.24) bin = v < 0.42 ? 17 : v < 0.72 ? 18 : 19;
    else {
      let h = 0;
      if (max === r) h = ((g - b) / c) % 6;
      else if (max === g) h = (b - r) / c + 2;
      else h = (r - g) / c + 4;
      h = (h * 60 + 360) % 360;
      bin = Math.floor(h / 22.5) % 16;
      w = 0.5 + s;
    }
    hist[bin]! += w;
    rgb[bin * 3]! += d[i]!; rgb[bin * 3 + 1]! += d[i + 1]!; rgb[bin * 3 + 2]! += d[i + 2]!;
    cnt[bin]!++;
  }
  const sum = hist.reduce((a, b) => a + b, 0) || 1;
  const sig = Array.from(hist, (x) => x / sum);
  const top = sig.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]).filter(([v]) => v > 0.08).slice(0, 3);
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  const swatch = top.map(([, i]) => `#${hex(rgb[i * 3]! / cnt[i]!)}${hex(rgb[i * 3 + 1]! / cnt[i]!)}${hex(rgb[i * 3 + 2]! / cnt[i]!)}`);
  return { sig, swatch };
}

/** Neighbouring hues share a little (lighting shifts hue), greys stay put. */
function soften(a: number[]): number[] {
  const o = a.slice();
  for (let i = 0; i < 16; i++) o[i] = a[i]! * 0.6 + a[(i + 15) % 16]! * 0.2 + a[(i + 1) % 16]! * 0.2;
  // A dim room drags light greys darker: blend adjacent grey levels too.
  for (let i = 16; i < 20; i++) o[i] = a[i]! * 0.7 + (a[i - 1] ?? 0) * (i > 16 ? 0.15 : 0) + (a[i + 1] ?? 0) * (i < 19 ? 0.15 : 0);
  return o;
}

/** Bhattacharyya coefficient of two signatures (1 = same colours). */
export function similarity(a: number[], b: number[]): number {
  const x = soften(a), y = soften(b);
  const sx = x.reduce((p, q) => p + q, 0) || 1, sy = y.reduce((p, q) => p + q, 0) || 1;
  let s = 0;
  for (let i = 0; i < SIG_BINS; i++) s += Math.sqrt((x[i]! / sx) * (y[i]! / sy));
  return s;
}

// ------------------------------------------------------------------ hitboxes

/** Is the point (full-frame normalised) on this person, and where? */
export function hitRegion(p: Person, x: number, y: number, aspect: number): Region | null {
  const b = p.box;
  if (x < b.x - b.w * 0.1 || x > b.x + b.w * 1.1 || y < b.y - b.h * 0.05 || y > b.y + b.h * 1.02) return null;
  const lm = p.lm;
  const u = x * aspect, v = y;
  if (lm) {
    let sw = shoulderW(lm, aspect);
    if (!sw) sw = b.w * aspect * 0.45;
    // Head: the face points, or above the shoulders.
    const hp = [L.nose, L.eyeL, L.eyeR, L.earL, L.earR].filter((i) => vis(lm, i));
    let hx: number, hy: number, hr: number;
    if (hp.length) {
      hx = hp.reduce((s, i) => s + lm[i * 3]! * aspect, 0) / hp.length;
      hy = hp.reduce((s, i) => s + lm[i * 3 + 1]!, 0) / hp.length;
      const ear = vis(lm, L.earL) && vis(lm, L.earR) ? Math.hypot((lm[L.earL * 3]! - lm[L.earR * 3]!) * aspect, lm[L.earL * 3 + 1]! - lm[L.earR * 3 + 1]!) : 0;
      hr = Math.max(ear * 0.8, sw * 0.3);
      hy -= hr * 0.15;
    } else if (vis(lm, L.shL) && vis(lm, L.shR)) {
      hx = (lm[L.shL * 3]! + lm[L.shR * 3]!) / 2 * aspect;
      hy = (lm[L.shL * 3 + 1]! + lm[L.shR * 3 + 1]!) / 2 - sw * 0.7;
      hr = sw * 0.32;
    } else { hx = (b.x + b.w / 2) * aspect; hy = b.y + b.h * 0.09; hr = b.w * aspect * 0.2; }
    if (Math.hypot(u - hx, (v - hy) * 0.9) < hr) return 'head';
    // Torso: shoulders → hips, a little wider than the joints.
    if (vis(lm, L.shL) && vis(lm, L.shR)) {
      const a = px(lm, L.shL, aspect), c = px(lm, L.shR, aspect);
      const down = vis(lm, L.hipL) && vis(lm, L.hipR);
      const d = down ? px(lm, L.hipL, aspect) : ([a[0], a[1] + sw * 1.3] as const);
      const e = down ? px(lm, L.hipR, aspect) : ([c[0], c[1] + sw * 1.3] as const);
      if (inQuad(u, v, [a, c, e, d], 1.18)) return 'body';
    }
    for (const [i, j, r] of LIMBS) {
      if (!vis(lm, i) || !vis(lm, j)) continue;
      const [ax, ay] = px(lm, i, aspect), [bx, by] = px(lm, j, aspect);
      if (segDist(u, v, ax, ay, bx, by) < sw * r * 1.25) return 'limb';
    }
    return null;
  }
  // Just a box: head on top, then the torso, then legs.
  const cx = b.x + b.w / 2;
  if (Math.hypot((x - cx) * aspect / (b.w * aspect * 0.2), (y - (b.y + b.h * 0.085)) / (b.h * 0.08)) < 1) return 'head';
  if (Math.abs(x - cx) < b.w * 0.34 && y > b.y + b.h * 0.15 && y < b.y + b.h * 0.56) return 'body';
  if (Math.abs(x - cx) < b.w * 0.42 && y >= b.y + b.h * 0.15) return 'limb';
  return null;
}

function inQuad(u: number, v: number, pts: ReadonlyArray<readonly [number, number]>, grow: number): boolean {
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4, cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  const q = pts.map(([x, y]) => [cx + (x - cx) * grow, cy + (y - cy) * grow] as const);
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const [xi, yi] = q[i]!, [xj, yj] = q[j]!;
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segDist(px0: number, py0: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px0 - ax) * dx + (py0 - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px0 - (ax + t * dx), py0 - (ay + t * dy));
}

/** The person under a point: the nearest one if they overlap. */
export function personAt(people: Person[], x: number, y: number, aspect: number): { p: Person; region: Region } | null {
  let best: { p: Person; region: Region } | null = null;
  for (const p of people) {
    const r = hitRegion(p, x, y, aspect);
    if (r && (!best || p.dist < best.p.dist)) best = { p, region: r };
  }
  return best;
}
