import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../net/serverUrl';
import { OC_ROOM, OC_VERSION, OcMsg, type OcJoin, type OcState, type OcYou } from './protocol';

/** Out of Context connection (the big screen and the phones both use it). */
export class OocNet {
  readonly url = defaultServerUrl();
  private readonly sdk = new Client(this.url);
  room: Room | null = null;
  state: OcState | null = null;
  you: OcYou = {};
  /** Selfies by player id (data URLs). */
  faces: Record<string, string> = {};
  private offset = 0;
  onState: ((s: OcState, prev: OcState | null) => void) | null = null;
  onYou: ((y: OcYou) => void) | null = null;
  onFaces: (() => void) | null = null;
  onError: ((msg: string) => void) | null = null;
  onClosed: ((code: number, reason?: string) => void) | null = null;

  /** Milliseconds left on the current timer. */
  remaining(): number {
    const s = this.state;
    return s && s.deadline ? Math.max(0, s.deadline - (Date.now() + this.offset)) : 0;
  }

  async create(o: Omit<OcJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.create(OC_ROOM, { ...o, version: OC_VERSION }));
  }

  async join(code: string, o: Omit<OcJoin, 'version'>): Promise<void> {
    this.attach(await this.sdk.joinById(code.trim().toUpperCase(), { ...o, version: OC_VERSION }));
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
    room.onMessage(OcMsg.State, (s: OcState) => {
      const sample = s.now - Date.now();
      this.offset = this.state ? this.offset * 0.7 + sample * 0.3 : sample;
      const prev = this.state;
      this.state = s;
      this.onState?.(s, prev);
    });
    room.onMessage(OcMsg.You, (y: OcYou) => {
      this.you = y;
      this.onYou?.(y);
    });
    room.onMessage(OcMsg.Faces, (f: Record<string, string>) => {
      for (const [id, d] of Object.entries(f)) {
        if (d) this.faces[id] = d;
        else delete this.faces[id];
      }
      this.onFaces?.();
    });
    room.onMessage(OcMsg.Error, (m: { msg: string }) => this.onError?.(m.msg));
    room.onLeave((code: number, reason?: string) => {
      if (this.room !== room) return;
      this.room = null;
      this.onClosed?.(code, reason);
    });
    room.send(OcMsg.Hello);
  }
}

export const errText = (e: unknown) => {
  const m = (e as { message?: string })?.message ?? String(e);
  if (/not found|locked|invalid/i.test(m)) return 'No game with that code. Check the screen and try again.';
  if (/failed to fetch|ECONNREFUSED|network|websocket/i.test(m)) return 'Can’t reach the game server.';
  return m;
};
