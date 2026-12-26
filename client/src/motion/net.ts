import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../net/serverUrl';
import { MS_ROOM, MS_VERSION, MsMsg, type MsJoin, type MsState, type MsYou } from './protocol';


/**
 * Motion Sickness connection: state, the private `ms:you`, everyone's spot on the floor, the bots'
 * speeches (screens only), reactions, and a tight estimate of the server's clock so every timer agrees.
 */
export class MsNet {
  readonly url = defaultServerUrl();
  private readonly sdk = new Client(this.url);
  room: Room | null = null;
  state: MsState | null = null;
  you: MsYou = { left: 0 };
  /** Where everyone stands on the floor: −1 FOR … +1 AGAINST. */
  leans: Record<string, number> = {};
  onLeans: ((l: Record<string, number>) => void) | null = null;
  onLines: ((lines: Array<{ t: string; who: string }>) => void) | null = null;
  onReact: ((p: string, k: number) => void) | null = null;
  onYou: ((y: MsYou) => void) | null = null;
  /** server ms − performance.now(). */
  private offset = 0;
  private samples: Array<{ rtt: number; off: number }> = [];
  private pinger = 0;
  onState: ((s: MsState, prev: MsState | null) => void) | null = null;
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

  async create(o: Omit<MsJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.create(MS_ROOM, { ...o, version: MS_VERSION }));
  }

  async join(code: string, o: Omit<MsJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.joinById(code.trim().toUpperCase(), { ...o, version: MS_VERSION }));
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
    this.room?.send('ms:ping', { c: performance.now() });
  }

  private attach(room: Room): void {
    this.room = room;
    room.onMessage('ms:pong', (m: { c: number; s: number }) => {
      const now = performance.now();
      const rtt = now - m.c;
      this.samples.push({ rtt, off: m.s - (m.c + rtt / 2) });
      if (this.samples.length > 16) this.samples.shift();
      // The quickest round trips are the most honest.
      const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 3);
      this.offset = best.reduce((s, x) => s + x.off, 0) / best.length;
    });
    room.onMessage(MsMsg.State, (s: MsState) => {
      if (!this.samples.length) this.offset = s.now - performance.now();
      const prev = this.state;
      this.state = s;
      this.onState?.(s, prev);
    });
    room.onMessage(MsMsg.You, (y: MsYou) => { this.you = y; this.onYou?.(y); });
    room.onMessage(MsMsg.Leans, (l: Record<string, number>) => { this.leans = l; this.onLeans?.(l); });
    room.onMessage(MsMsg.Lines, (m: { lines: Array<{ t: string; who: string }> }) => this.onLines?.(m.lines));
    room.onMessage(MsMsg.React, (m: { p: string; k: number }) => this.onReact?.(m.p, m.k));
    room.onMessage(MsMsg.Error, (m: { msg: string }) => this.onError?.(m.msg));
    room.onLeave((code: number, reason?: string) => {
      if (this.room !== room) return;
      clearInterval(this.pinger);
      this.room = null;
      this.onClosed?.(code, reason);
    });
    room.send(MsMsg.Hello);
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
