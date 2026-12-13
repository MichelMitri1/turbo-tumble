import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../net/serverUrl';
import { PP_ROOM, PP_VERSION, PpMsg, type PpJoin, type PpState, type PpYou } from './protocol';

/** Punchline Press connection (the big screen and the phones both use it). */
export class PressNet {
  readonly url = defaultServerUrl();
  private readonly sdk = new Client(this.url);
  room: Room | null = null;
  state: PpState | null = null;
  you: PpYou = { prompts: [] };
  /** Server clock − local clock (ms). */
  private offset = 0;
  onState: ((s: PpState, prev: PpState | null) => void) | null = null;
  onYou: ((y: PpYou) => void) | null = null;
  onError: ((msg: string) => void) | null = null;
  onClosed: ((code: number, reason?: string) => void) | null = null;

  get sessionId(): string {
    return this.room?.sessionId ?? '';
  }

  /** Milliseconds left on the current phase's timer. */
  remaining(): number {
    const s = this.state;
    return s && s.deadline ? Math.max(0, s.deadline - (Date.now() + this.offset)) : 0;
  }

  async create(o: Omit<PpJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.create(PP_ROOM, { ...o, version: PP_VERSION }));
  }

  async join(code: string, o: Omit<PpJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.joinById(code.trim().toUpperCase(), { ...o, version: PP_VERSION }));
  }

  /** Where phones can reach this server (LAN mode advertises its addresses). */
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
    void this.room?.leave(true);
    this.room = null;
  }

  private attach(room: Room): void {
    this.room = room;
    room.onMessage(PpMsg.State, (s: PpState) => {
      const sample = s.now - Date.now();
      // Smooth the offset; a late packet only nudges it.
      this.offset = this.state ? this.offset * 0.7 + sample * 0.3 : sample;
      const prev = this.state;
      this.state = s;
      this.onState?.(s, prev);
    });
    room.onMessage(PpMsg.You, (y: PpYou) => {
      this.you = y;
      this.onYou?.(y);
    });
    room.onMessage(PpMsg.Error, (m: { msg: string }) => this.onError?.(m.msg));
    room.onLeave((code: number, reason?: string) => {
      if (this.room !== room) return;
      this.room = null;
      this.onClosed?.(code, reason);
    });
    room.send(PpMsg.Hello);
  }
}

/** Server errors come back as Error objects with the room's message. */
export const errText = (e: unknown) => {
  const m = (e as { message?: string })?.message ?? String(e);
  if (/not found|locked|invalid/i.test(m)) return 'No game with that code. Check the screen and try again.';
  if (/failed to fetch|ECONNREFUSED|network|websocket/i.test(m)) return 'Can’t reach the game server.';
  return m;
};
