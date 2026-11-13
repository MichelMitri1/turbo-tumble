import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../../net/serverUrl';
import { ARM, armJoints, type LiveArm, type V3 } from '../sim/arm';
import { armModel, solveArm, Wrist } from './armmodel';
import { HandMotion } from './motion';
import { HandFusion } from './fusion';
import { PR_ROOM, PR_VERSION, PrMsg, type MotionPacket, type PrStatus } from './protocol';

/**
 * The game's side of phone-as-racket: opens the pairing room (its code / URL go in the QR), offers
 * each phone a direct WebRTC data channel, and turns the phone's orientation into the racket's angle
 * in your body frame — carried forward over the link's few milliseconds by the phone's own gyro.
 */
type Q = [number, number, number, number];

interface Phone {
  id: string;
  slot: 0 | 1;
  pc: RTCPeerConnection | null;
  dc: RTCDataChannel | null;
  /** Latest orientation (centred: x = right, y = towards the screen, z = up), angular velocity (device, rad/s). */
  q: Q | null;
  w: [number, number, number];
  hand: 1 | 2;
  seq: number;
  at: number;
  direct: boolean;
  rate: number;
  n: number;
  rateT: number;
  /** The sample's time on the phone's clock (ms), and phone clock → ours (least-delayed arrival). */
  pt: number;
  off: number | null;
  /** What we last showed (smoothed), and when. */
  shown: Q | null;
  shownAt: number;
}

export interface PhoneRacket {
  /** Racket shaft and face normal, body frame (right, up, towards the net). */
  dir: V3;
  normal: V3;
  hand: 1 | 2;
}

function mul(a: Q, b: Q): Q {
  return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
}
function rot(q: Q, v: V3): V3 {
  const p = mul(mul(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]);
  return [p[0], p[1], p[2]];
}
/** Turn q by the body-fixed angular velocity w for dt seconds. */
function integrate(q: Q, w: [number, number, number], dt: number): Q {
  const a = Math.hypot(...w) * dt;
  if (a < 1e-6) return q;
  const s = Math.sin(a / 2) / (a / dt);
  const r = mul(q, [w[0] * s, w[1] * s, w[2] * s, Math.cos(a / 2)]);
  const l = Math.hypot(...r);
  return [r[0] / l, r[1] / l, r[2] / l, r[3] / l];
}

/** Centred world (x right, y towards the screen, z up) → body frame (right, up, towards the net). */
const body = (v: V3): V3 => [v[0], v[2], v[1]];

function slerpQ(a: Q, b0: Q, k: number): Q {
  let b = b0;
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) {
    b = [-b[0], -b[1], -b[2], -b[3]];
    d = -d;
  }
  if (d > 0.9995) {
    const r: Q = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
    const l = Math.hypot(...r);
    return [r[0] / l, r[1] / l, r[2] / l, r[3] / l];
  }
  const th = Math.acos(d);
  const s0 = Math.sin((1 - k) * th) / Math.sin(th);
  const s1 = Math.sin(k * th) / Math.sin(th);
  return [a[0] * s0 + b[0] * s1, a[1] * s0 + b[1] * s1, a[2] * s0 + b[2] * s1, a[3] * s0 + b[3] * s1];
}

export class PhoneLink {
  code = '';
  /** What the QR code opens on the phone (null: no https route — see `why`). */
  url: string | null = null;
  why = '';
  readonly phones: Array<Phone | null> = [null, null];
  /** Per player: the hand's position, fused from the camera and this phone's accelerometer (6DOF). */
  readonly fusion = [new HandFusion(), new HandFusion()];
  /** Per player: the hand's own movement from the accelerometer, on top of the arm model (phone only). */
  readonly motion = [new HandMotion(), new HandMotion()];
  /** Per player: the wrist (takes up small racket turns without moving the arm). */
  private readonly wrists = [new Wrist(), new Wrist()];
  private readonly wristAt = [0, 0];
  /** The arm lengths each player was last drawn with (first person uses a real arm's). */
  private readonly lens: Array<[number, number] | undefined> = [undefined, undefined];
  onChange: (() => void) | null = null;
  private room: Room | null = null;
  private opening: Promise<void> | null = null;

  get open(): boolean {
    return !!this.room;
  }

  /** Open the pairing room (once). */
  async start(): Promise<void> {
    if (this.room) return;
    if (this.opening) return this.opening;
    this.opening = (async () => {
      const sdk = new Client(defaultServerUrl());
      const room = await sdk.create(PR_ROOM, { version: PR_VERSION, role: 'host' });
      this.room = room;
      this.code = room.roomId;
      room.onMessage(PrMsg.Status, (s: PrStatus) => this.status(s));
      room.onMessage(PrMsg.Sig, (m: { from: string; data: RTCSessionDescriptionInit & RTCIceCandidateInit }) => void this.signal(m.from, m.data));
      room.onMessage(PrMsg.Motion, (m: { slot: number; m: MotionPacket }) => {
        const p = this.phones[m.slot];
        if (p && !p.direct) this.packet(p, m.m);
      });
      room.onLeave(() => {
        this.room = null;
        this.phones.fill(null);
        this.onChange?.();
      });
      await this.makeUrl();
      this.onChange?.();
    })();
    try {
      await this.opening;
    } finally {
      this.opening = null;
    }
  }

  /** The phone needs an https page: this site if it is https, else the dev server's https door. */
  private async makeUrl(): Promise<void> {
    const path = `/padel/remote/?code=${this.code}`;
    if (location.protocol === 'https:') {
      this.url = `${location.origin}${path}`;
      return;
    }
    try {
      const r = (await (await fetch('/__lan')).json()) as { ips: string[]; httpsPort: number };
      const ip = r.ips[0];
      if (ip && r.httpsPort) {
        const base = `https://${ip}:${r.httpsPort}`;
        this.url = `${base}${path}&server=${encodeURIComponent(`wss://${ip}:${r.httpsPort}`)}`;
        return;
      }
      this.why = 'The https address for phones isn’t running (it needs openssl on this computer).';
    } catch {
      this.why = 'Phones need the https site — open the game from your Render address, or run it with `npm run dev` on this computer.';
    }
    this.url = null;
  }

  close(): void {
    for (const p of this.phones) p?.pc?.close();
    this.phones.fill(null);
    void this.room?.leave(true).catch(() => undefined);
    this.room = null;
  }

  private status(s: PrStatus): void {
    for (let slot = 0 as 0 | 1; slot < 2; slot++) {
      const want = s.phones.find((p) => p.slot === slot);
      const have = this.phones[slot];
      if (have && have.id !== want?.id) {
        have.pc?.close();
        this.phones[slot] = null;
      }
      if (want && !this.phones[slot]) {
        const p: Phone = { id: want.id, slot, pc: null, dc: null, q: null, w: [0, 0, 0], hand: 1, seq: 0, at: 0, direct: false, rate: 0, n: 0, rateT: performance.now(), pt: 0, off: null, shown: null, shownAt: 0 };
        this.phones[slot] = p;
        void this.offer(p);
      }
    }
    this.onChange?.();
  }

  /** Offer the phone a direct data channel (unordered, no retransmits: only the newest motion matters). */
  private async offer(p: Phone): Promise<void> {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    p.pc = pc;
    const dc = pc.createDataChannel('m', { ordered: false, maxRetransmits: 0 });
    dc.onopen = () => {
      p.dc = dc;
      p.direct = true;
      this.onChange?.();
    };
    dc.onclose = () => {
      p.dc = null;
      p.direct = false;
      this.onChange?.();
    };
    dc.onmessage = (e) => {
      try {
        this.packet(p, JSON.parse(String(e.data)) as MotionPacket);
      } catch {
        /* junk */
      }
    };
    pc.onicecandidate = (e) => e.candidate && this.room?.send(PrMsg.Sig, { to: p.id, data: e.candidate.toJSON() });
    await pc.setLocalDescription(await pc.createOffer());
    this.room?.send(PrMsg.Sig, { to: p.id, data: pc.localDescription?.toJSON() });
  }

  private async signal(from: string, data: RTCSessionDescriptionInit & RTCIceCandidateInit): Promise<void> {
    const p = this.phones.find((x) => x?.id === from);
    if (!p?.pc) return;
    if (data.type === 'answer') await p.pc.setRemoteDescription(data).catch(() => undefined);
    else if (data.candidate !== undefined) await p.pc.addIceCandidate(data).catch(() => undefined);
  }

  private packet(p: Phone, m: MotionPacket): void {
    if (!Array.isArray(m) || m.length < 10 || !(m[0]! > p.seq)) return;
    const q: Q = [m[2]!, m[3]!, m[4]!, m[5]!];
    const l = Math.hypot(...q);
    if (!Number.isFinite(l) || l < 0.5) return;
    p.seq = m[0]!;
    p.q = [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
    p.w = [m[6]!, m[7]!, m[8]!].map((x) => (Number.isFinite(x) ? Math.max(-60, Math.min(60, x)) : 0)) as [number, number, number];
    p.hand = m[9] === 2 ? 2 : 1;
    p.at = performance.now();
    // Map the phone's clock onto ours: the fastest delivery bounds the offset (drifting up slowly).
    const pt = Number(m[1]);
    if (Number.isFinite(pt)) {
      const off = p.at - pt;
      p.off = p.off === null || pt < p.pt ? off : Math.min(p.off + (pt - p.pt) * 0.0005, off);
      p.pt = pt;
    }
    // The hand's acceleration → the position filter (at the moment it was measured, on our clock).
    if (m.length >= 13 && p.off !== null) {
      const a: V3 = [Number(m[10]), Number(m[11]), Number(m[12])];
      if (a.every((x) => Number.isFinite(x) && Math.abs(x) < 120)) {
        const ab = body(a);
        this.fusion[p.slot]!.accel(ab, pt + p.off);
        // The motion layer compares it with the arm model's own movement at this very sample.
        const mo = this.motion[p.slot]!;
        mo.spin = Math.hypot(...p.w);
        const dirS = body(rot(p.q, [0, 1, 0]));
        const model = armModel(dirS, body(rot(p.q, [0, 0, 1])), p.hand, this.lens[p.slot], this.wrists[p.slot]!.peek(dirS, 0));
        mo.sample(ab, armJoints(model).wrist, pt / 1000);
      }
    }
    p.n++;
    if (p.at - p.rateT > 1000) {
      p.rate = (p.n * 1000) / (p.at - p.rateT);
      p.n = 0;
      p.rateT = p.at;
      this.onChange?.();
    }
  }

  /** Is player `slot` swinging a phone right now? */
  live(slot: number): boolean {
    const p = this.phones[slot];
    return !!p?.q && performance.now() - p.at < 400;
  }

  /**
   * The phone's orientation at our time `now`: the latest sample carried forward by its gyro to the
   * same moment on the phone's clock (plus the sensor's own ~12 ms), then lightly smoothed so a late
   * or dropped packet can never show as a twitch.
   */
  private orientation(p: Phone, now: number): Q | null {
    if (!p.q) return null;
    const phoneNow = p.off !== null ? now - p.off : p.pt + (now - p.at);
    // To the moment this frame will actually be on screen: the sample's age, the sensor's own ~12 ms,
    // and part of the display's (more would overshoot when you stop a swing dead).
    const ahead = Math.max(0, Math.min(0.08, (phoneNow - p.pt) / 1000 + 0.022));
    const q = integrate(p.q, p.w, ahead);
    if (!p.shown || now - p.shownAt > 100) p.shown = q;
    else {
      // Glide: what we show turns on the gyro every frame by itself, and only eases onto each fresh
      // sample's estimate — so a sample arriving can never show as a step.
      const dt = (now - p.shownAt) / 1000;
      if (dt > 0) p.shown = slerpQ(integrate(p.shown, p.w, dt), q, 1 - Math.exp(-dt / 0.012));
    }
    p.shownAt = now;
    return p.shown;
  }

  /** The racket's spin (rad/s, about body-frame axes as a world vector in body order) — for its tip speed. */
  spin(slot: number): V3 | null {
    const p = this.phones[slot];
    if (!p?.q) return null;
    return body(rot(p.q, p.w));
  }

  /** The racket's angle now (body frame), from player `slot`'s phone. */
  racket(slot: number, now = performance.now()): PhoneRacket | null {
    const p = this.phones[slot];
    if (!p?.q || now - p.at > 400) return null;
    const q = this.orientation(p, now);
    if (!q) return null;
    return { dir: body(rot(q, [0, 1, 0])), normal: body(rot(q, [0, 0, 1])), hand: p.hand };
  }

  /**
   * The whole live arm from the phone (no camera needed, nothing to jitter): a VR-controller arm
   * model — the forearm follows the racket's swing (not its roll) 60 %, the upper arm 30 %, the
   * shoulders turn with it — and the racket head's velocity straight from the gyro.
   */
  arm(slot: number, len: [number, number] | undefined, now = performance.now()): LiveArm | null {
    const p = this.phones[slot];
    if (!p?.q || now - p.at > 400) return null;
    const q = this.orientation(p, now);
    if (!q) return null;
    this.lens[slot] = len;
    const mo = this.motion[slot]!;
    const ahead = p.off !== null ? (now - p.off - p.pt) / 1000 : 0;
    const off = mo.at(ahead);
    // The arm model from the racket's angle, plus the hand's own movement (accelerometer), the elbow
    // re-solved so the arm stays natural.
    // The wrist: moves on with the racket once per frame (the look-ahead below only peeks).
    const wr = this.wrists[slot]!;
    const dtW = this.wristAt[slot] ? Math.min(0.1, (now - this.wristAt[slot]!) / 1000) : 0;
    this.wristAt[slot] = now;
    const dirNow = body(rot(q, [0, 1, 0]));
    const armNow = wr.follow(dirNow, dtW);
    const make = (qq: Q, r: V3, armDir?: V3): LiveArm => {
      const d = body(rot(qq, [0, 1, 0]));
      const m = armModel(d, body(rot(qq, [0, 0, 1])), p.hand, len, armDir ?? wr.peek(d, 0));
      if (Math.hypot(...r) < 1e-4) return m;
      const j = armJoints(m);
      const l1 = len?.[0] ?? ARM.upper;
      const l2 = len?.[1] ?? ARM.fore;
      const { upper, fore } = solveArm(j.shoulder, [j.wrist[0] + r[0], j.wrist[1] + r[1], j.wrist[2] + r[2]], l1, l2, m.upper);
      return { ...m, upper, fore };
    };
    const a = make(q, off, armNow);
    // Velocity: the arm a few ms on (along the gyro, and the hand's own motion), minus now.
    const h = 0.006;
    const a2 = make(integrate(q, p.w, h), [off[0] + mo.v[0] * h, off[1] + mo.v[1] * h, off[2] + mo.v[2] * h]);
    const j1 = armJoints(a).head;
    const j2 = armJoints(a2).head;
    a.vel = [(j2[0] - j1[0]) / h, (j2[1] - j1[1]) / h, (j2[2] - j1[2]) / h];
    return a;
  }

  /** Feedback to the phone: a click (and a flash) when its racket hits the ball. */
  hit(slot: number, power: number): void {
    this.room?.send(PrMsg.Ev, { slot, k: 'hit', power: Math.round(power * 100) / 100 });
  }

  /** "P1 · direct · 60 Hz" for the UI. */
  describe(slot: number): string {
    const p = this.phones[slot];
    if (!p) return 'not connected';
    if (!p.q) return 'connected — tap START on the phone';
    return `${p.direct ? 'direct' : 'via server'} · ${Math.round(p.rate)} Hz`;
  }
}
