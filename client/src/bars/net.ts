import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../net/serverUrl';
import { BF_ROOM, BF_VERSION, BfMsg, type BfJoin, type BfState, type BfYou } from './protocol';

/**
 * Bar Fight connection. Besides the usual state, it keeps a tight estimate of the server's clock
 * (ping/pong, keeping the fastest round trips) so every phone and the screen agree on when the
 * clock runs out and when the beat drops.
 */
export class BfNet {
  readonly url = defaultServerUrl();
  private readonly sdk = new Client(this.url);
  room: Room | null = null;
  state: BfState | null = null;
  you: BfYou = { verses: [] };
  onFx: ((f: { k: string; name?: string; side?: number }) => void) | null = null;
  onYou: ((y: BfYou) => void) | null = null;
  /** server ms − performance.now(). */
  private offset = 0;
  private samples: Array<{ rtt: number; off: number }> = [];
  private pinger = 0;
  onState: ((s: BfState, prev: BfState | null) => void) | null = null;
  onError: ((msg: string) => void) | null = null;
  onClosed: ((code: number, reason?: string) => void) | null = null;

  /** The server's clock, now (ms). */
  serverNow(): number {
    return performance.now() + this.offset;
  }

  remaining(): number {
    const s = this.state;
    return s && s.deadline ? Math.max(0, s.deadline - this.serverNow()) : 0;
  }

  async create(o: Omit<BfJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.create(BF_ROOM, { ...o, version: BF_VERSION }));
  }

  async join(code: string, o: Omit<BfJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.joinById(code.trim().toUpperCase(), { ...o, version: BF_VERSION }));
  }

  async health(): Promise<{ lan?: string[]; port?: number } | null> {
    try {
      const r = await fetch(`${this.url.replace(/^ws/, 'http')}/health`, { signal: AbortSignal.timeout(2500) });
      return (await r.json()) as { lan?: string[]; port?: number };
    } catch {
      return null;
    }
  }

  send(type: string, msg?: unknown): void {
    this.room?.send(type, msg);
  }

  leave(): void {
    clearInterval(this.pinger);
    void this.room?.leave(true);
    this.room = null;
  }

  private ping(): void {
    this.room?.send('bf:ping', { c: performance.now() });
  }

  private attach(room: Room): void {
    this.room = room;
    room.onMessage('bf:pong', (m: { c: number; s: number }) => {
      const now = performance.now();
      const rtt = now - m.c;
      this.samples.push({ rtt, off: m.s - (m.c + rtt / 2) });
      if (this.samples.length > 16) this.samples.shift();
      // The quickest round trips are the most honest.
      const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 3);
      this.offset = best.reduce((s, x) => s + x.off, 0) / best.length;
    });
    room.onMessage(BfMsg.State, (s: BfState) => {
      if (!this.samples.length) this.offset = s.now - performance.now();
      const prev = this.state;
      this.state = s;
      this.onState?.(s, prev);
    });
    room.onMessage(BfMsg.You, (y: BfYou) => { this.you = y; this.onYou?.(y); });
    room.onMessage(BfMsg.Fx, (f: { k: string; name?: string; side?: number }) => this.onFx?.(f));
    room.onMessage(BfMsg.Error, (m: { msg: string }) => this.onError?.(m.msg));
    room.onLeave((code: number, reason?: string) => {
      if (this.room !== room) return;
      clearInterval(this.pinger);
      this.room = null;
      this.onClosed?.(code, reason);
    });
    room.send(BfMsg.Hello);
    // A burst to lock on, then a steady trickle.
    for (let i = 0; i < 8; i++) setTimeout(() => this.ping(), i * 120);
    this.pinger = window.setInterval(() => this.ping(), 2500);
  }
}

export const errText = (e: unknown) => {
  const m = (e as { message?: string })?.message ?? String(e);
  if (/not found|locked|invalid/i.test(m)) return 'No game with that code. Check the screen and try again.';
  if (/failed to fetch|ECONNREFUSED|network|websocket/i.test(m)) return 'Can’t reach the game server.';
  return m;
};
