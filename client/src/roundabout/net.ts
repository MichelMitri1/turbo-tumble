import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../net/serverUrl';
import { RB_ROOM, RB_VERSION, RbMsg, type RbJoin, type RbState, type RbYou } from './protocol';

/** Roundabout connection (the big screen and the phones both use it). */
export class RbNet {
  readonly url = defaultServerUrl();
  private readonly sdk = new Client(this.url);
  room: Room | null = null;
  state: RbState | null = null;
  you: RbYou = {};
  /** Selfies by player id (data URLs). */
  faces: Record<string, string> = {};
  private offset = 0;
  onState: ((s: RbState, prev: RbState | null) => void) | null = null;
  onYou: ((y: RbYou) => void) | null = null;
  onFaces: (() => void) | null = null;
  onError: ((msg: string) => void) | null = null;
  onClosed: ((code: number, reason?: string) => void) | null = null;

  /** Milliseconds left on the current timer. */
  remaining(): number {
    const s = this.state;
    return s && s.deadline ? Math.max(0, s.deadline - (Date.now() + this.offset)) : 0;
  }

  async create(o: Omit<RbJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.create(RB_ROOM, { ...o, version: RB_VERSION }));
  }

  async join(code: string, o: Omit<RbJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.joinById(code.trim().toUpperCase(), { ...o, version: RB_VERSION }));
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
    void this.room?.leave(true);
    this.room = null;
  }

  private attach(room: Room): void {
    this.room = room;
    room.onMessage(RbMsg.State, (s: RbState) => {
      const sample = s.now - Date.now();
      this.offset = this.state ? this.offset * 0.7 + sample * 0.3 : sample;
      const prev = this.state;
      this.state = s;
      this.onState?.(s, prev);
    });
    room.onMessage(RbMsg.You, (y: RbYou) => {
      this.you = y;
      this.onYou?.(y);
    });
    room.onMessage(RbMsg.Faces, (f: Record<string, string>) => {
      for (const [id, d] of Object.entries(f)) {
        if (d) this.faces[id] = d;
        else delete this.faces[id];
      }
      this.onFaces?.();
    });
    room.onMessage(RbMsg.Error, (m: { msg: string }) => this.onError?.(m.msg));
    room.onLeave((code: number, reason?: string) => {
      if (this.room !== room) return;
      this.room = null;
      this.onClosed?.(code, reason);
    });
    room.send(RbMsg.Hello);
  }
}

export const errText = (e: unknown) => {
  const m = (e as { message?: string })?.message ?? String(e);
  if (/not found|locked|invalid/i.test(m)) return 'No game with that code. Check the screen and try again.';
  if (/failed to fetch|ECONNREFUSED|network|websocket/i.test(m)) return 'Can’t reach the game server.';
  return m;
};
