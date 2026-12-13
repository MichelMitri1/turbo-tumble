import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../../net/serverUrl';
import { armJoints, type LiveArm, type V3 } from '../sim/arm';
import { armModel, Wrist } from './armmodel';
import { PR_ROOM, PR_VERSION, PrMsg, type MotionPacket, type PrStatus } from './protocol';
import { publicJoinBase } from '../../net/serverUrl';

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
  /** Signalling: the phone's candidates that arrived before its answer was applied. */
  ice: RTCIceCandidateInit[];
  remote: boolean;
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
    const pub = await publicJoinBase();
    if (pub) {
      this.url = `${pub}${path}`;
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
        const p: Phone = { id: want.id, slot, pc: null, dc: null, q: null, w: [0, 0, 0], hand: 1, seq: 0, at: 0, direct: false, rate: 0, n: 0, rateT: performance.now(), pt: 0, off: null, shown: null, shownAt: 0, ice: [], remote: false };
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
    const pc = p.pc;
    if (data.type === 'answer') {
      await pc.setRemoteDescription(data).catch(() => undefined);
      p.remote = true;
      for (const c of p.ice.splice(0)) await pc.addIceCandidate(c).catch(() => undefined);
    } else if (data.candidate !== undefined) {
      // Candidates race the answer: hold them until it's in, or they'd be thrown away (and the link
      // would fall back to going through the server).
      if (p.remote) await pc.addIceCandidate(data).catch(() => undefined);
      else p.ice.push(data);
    }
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
   * The whole live arm from the phone's gyro alone (no camera, no accelerometer — nothing that can
   * jitter or float): a VR-controller arm
   * model — the forearm follows the racket's swing (not its roll) 60 %, the upper arm 30 %, the
   * shoulders turn with it — and the racket head's velocity straight from the gyro.
   */
  arm(slot: number, len: [number, number] | undefined, now = performance.now()): LiveArm | null {
    const p = this.phones[slot];
    if (!p?.q || now - p.at > 400) return null;
    const q = this.orientation(p, now);
    if (!q) return null;
    this.lens[slot] = len;
    // The wrist: moves on with the racket once per frame (the look-ahead below only peeks).
    const wr = this.wrists[slot]!;
    const dtW = this.wristAt[slot] ? Math.min(0.1, (now - this.wristAt[slot]!) / 1000) : 0;
    this.wristAt[slot] = now;
    const dirNow = body(rot(q, [0, 1, 0]));
    // (The look-ahead for the velocity starts from the same wrist state as this frame: taking it from
    // the already-moved wrist would add a speed that isn't there.)
    const h = 0.006;
    const q2 = integrate(q, p.w, h);
    const armNext = wr.peek(body(rot(q2, [0, 1, 0])), dtW + h);
    const armNow = wr.follow(dirNow, dtW);
    const make = (qq: Q, armDir: V3): LiveArm => armModel(body(rot(qq, [0, 1, 0])), body(rot(qq, [0, 0, 1])), p.hand, len, armDir);
    const a = make(q, armNow);
    // Velocity: the arm a few ms on (along the gyro), minus now.
    const j1 = armJoints(a).head;
    const j2 = armJoints(make(q2, armNext)).head;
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
