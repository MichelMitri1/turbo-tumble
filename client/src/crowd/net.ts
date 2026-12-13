import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../net/serverUrl';
import { TC_ROOM, TC_VERSION, TcMsg, type TcJoin, type TcState, type TcYou } from './protocol';

/**
 * Tough Crowd connection. Besides the usual state, it keeps a tight estimate of the server's clock
 * (ping/pong, keeping the fastest round trips) so every phone and the screen agree on when the
 * clock runs out, and where the wheel is pointing.
 */
export class TcNet {
  readonly url = defaultServerUrl();
  private readonly sdk = new Client(this.url);
  room: Room | null = null;
  state: TcState | null = null;
  you: TcYou = { jokes: [], offers: [], myWords: [], pickable: [] };
  onYou: ((y: TcYou) => void) | null = null;
  /** server ms − performance.now(). */
  private offset = 0;
  private samples: Array<{ rtt: number; off: number }> = [];
  private pinger = 0;
  onState: ((s: TcState, prev: TcState | null) => void) | null = null;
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

  async create(o: Omit<TcJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.create(TC_ROOM, { ...o, version: TC_VERSION }));
  }

  async join(code: string, o: Omit<TcJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.joinById(code.trim().toUpperCase(), { ...o, version: TC_VERSION }));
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
    this.room?.send('tc:ping', { c: performance.now() });
  }

  private attach(room: Room): void {
    this.room = room;
    room.onMessage('tc:pong', (m: { c: number; s: number }) => {
      const now = performance.now();
      const rtt = now - m.c;
      this.samples.push({ rtt, off: m.s - (m.c + rtt / 2) });
      if (this.samples.length > 16) this.samples.shift();
      // The quickest round trips are the most honest.
      const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 3);
      this.offset = best.reduce((s, x) => s + x.off, 0) / best.length;
    });
    room.onMessage(TcMsg.State, (s: TcState) => {
      if (!this.samples.length) this.offset = s.now - performance.now();
      const prev = this.state;
      this.state = s;
      this.onState?.(s, prev);
    });
    room.onMessage(TcMsg.You, (y: TcYou) => { this.you = y; this.onYou?.(y); });
    room.onMessage(TcMsg.Error, (m: { msg: string }) => this.onError?.(m.msg));
    room.onLeave((code: number, reason?: string) => {
      if (this.room !== room) return;
      clearInterval(this.pinger);
      this.room = null;
      this.onClosed?.(code, reason);
    });
    room.send(TcMsg.Hello);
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
