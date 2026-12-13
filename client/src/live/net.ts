import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../net/serverUrl';
import { LF_ROOM, LF_VERSION, LfMsg, type LfEv, type LfJoin, type LfState, type LfYou } from './protocol';

/** Live Fire connection: state, your private bits, game events, and a server-clock estimate. */
export class LfNet {
  readonly url = defaultServerUrl();
  private readonly sdk = new Client(this.url);
  room: Room | null = null;
  state: LfState | null = null;
  you: LfYou | null = null;
  private offset = 0;
  private samples: Array<{ rtt: number; off: number }> = [];
  private pinger = 0;
  onState: ((s: LfState, prev: LfState | null) => void) | null = null;
  onYou: ((y: LfYou) => void) | null = null;
  onEv: ((e: LfEv) => void) | null = null;
  onError: ((msg: string) => void) | null = null;
  onClosed: ((code: number, reason?: string) => void) | null = null;

  serverNow(): number {
    return performance.now() + this.offset;
  }
  /** performance.now() for a server timestamp. */
  local(serverMs: number): number {
    return serverMs - this.offset;
  }
  remaining(): number {
    const s = this.state;
    return s && s.deadline ? Math.max(0, s.deadline - this.serverNow()) : 0;
  }

  async create(o: Omit<LfJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.create(LF_ROOM, { ...o, version: LF_VERSION }));
  }
  async join(code: string, o: Omit<LfJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.joinById(code.trim().toUpperCase(), { ...o, version: LF_VERSION }));
  }

  send(type: string, msg?: unknown): void {
    this.room?.send(type, msg);
  }

  leave(): void {
    clearInterval(this.pinger);
    void this.room?.leave(true);
    this.room = null;
  }

  private attach(room: Room): void {
    this.room = room;
    room.onMessage(LfMsg.Pong, (m: { c: number; s: number }) => {
      const rtt = performance.now() - m.c;
      this.samples.push({ rtt, off: m.s - (m.c + rtt / 2) });
      if (this.samples.length > 16) this.samples.shift();
      const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 3);
      this.offset = best.reduce((s, x) => s + x.off, 0) / best.length;
    });
    room.onMessage(LfMsg.State, (s: LfState) => {
      if (!this.samples.length) this.offset = s.now - performance.now();
      const prev = this.state;
      this.state = s;
      this.onState?.(s, prev);
    });
    room.onMessage(LfMsg.You, (y: LfYou) => { this.you = y; this.onYou?.(y); });
    room.onMessage(LfMsg.Ev, (e: LfEv) => this.onEv?.(e));
    room.onMessage(LfMsg.Error, (m: { msg: string }) => this.onError?.(m.msg));
    room.onLeave((code: number, reason?: string) => {
      if (this.room !== room) return;
      clearInterval(this.pinger);
      this.room = null;
      this.onClosed?.(code, reason);
    });
    room.send(LfMsg.Hello);
    for (let i = 0; i < 8; i++) setTimeout(() => this.room?.send(LfMsg.Ping, { c: performance.now() }), i * 120);
    this.pinger = window.setInterval(() => this.room?.send(LfMsg.Ping, { c: performance.now() }), 3000);
  }
}

export const errText = (e: unknown) => {
  const m = (e as { message?: string })?.message ?? String(e);
  if (/not found|locked|invalid/i.test(m)) return 'No match with that code. Check the screen and try again.';
  if (/failed to fetch|ECONNREFUSED|network|websocket/i.test(m)) return 'Can’t reach the game server.';
  return m;
};
