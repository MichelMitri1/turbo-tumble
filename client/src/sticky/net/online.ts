import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../../net/serverUrl';
import { SJ_ROOM, SJ_VERSION, SjMsg, type SjBegin, type SjConfig, type SjJoin, type SjLobby, type SjThrow, type SjToss } from './protocol';

/** Sticky Jack room connection: lobby, start, tosses (reliable, in order). */
export class StickyNet {
  readonly url = defaultServerUrl();
  private readonly sdk = new Client(this.url);
  room: Room | null = null;
  lobby: SjLobby | null = null;
  lan = false;
  onLobby: ((l: SjLobby) => void) | null = null;
  onBegin: ((b: SjBegin) => void) | null = null;
  onToss: ((t: SjToss) => void) | null = null;
  onError: ((msg: string) => void) | null = null;
  onClosed: ((reason?: string) => void) | null = null;

  get sessionId(): string {
    return this.room?.sessionId ?? '';
  }

  async probe(): Promise<{ ok: boolean; lan: string[] | null }> {
    try {
      const res = await fetch(`${this.url.replace(/^ws/, 'http')}/health`, { signal: AbortSignal.timeout(2500) });
      const info = (await res.json()) as { lan?: string[] };
      return { ok: res.ok, lan: info.lan ?? null };
    } catch {
      return { ok: false, lan: null };
    }
  }

  async create(name: string, color: string): Promise<void> {
    const o: SjJoin = { version: SJ_VERSION, name, color, visibility: 'private' };
    this.attach(await this.sdk.create(SJ_ROOM, o));
  }
  async quick(name: string, color: string): Promise<void> {
    const o: SjJoin = { version: SJ_VERSION, name, color, visibility: 'public' };
    this.attach(await this.sdk.joinOrCreate(SJ_ROOM, o));
  }
  async join(code: string, name: string, color: string): Promise<void> {
    const o: SjJoin = { version: SJ_VERSION, name, color };
    this.attach(await this.sdk.joinById(code.trim().toUpperCase(), o));
  }

  private attach(room: Room): void {
    this.room = room;
    room.onMessage(SjMsg.Lobby, (l: SjLobby) => {
      this.lobby = l;
      this.lan = l.lan;
      this.onLobby?.(l);
    });
    room.onMessage(SjMsg.Begin, (b: SjBegin) => this.onBegin?.(b));
    room.onMessage(SjMsg.Toss, (t: SjToss) => this.onToss?.(t));
    room.onMessage(SjMsg.Error, (m: { msg: string }) => this.onError?.(m.msg));
    room.onLeave((code: number, reason?: string) => {
      this.room = null;
      this.onClosed?.(reason || (code >= 4000 ? `Disconnected (${code})` : undefined));
    });
    room.send(SjMsg.Hello);
  }

  toss(t: SjThrow): void {
    this.room?.send(SjMsg.Throw, t);
  }
  config(c: Partial<SjConfig>): void {
    this.room?.send(SjMsg.Config, c);
  }
  start(): void {
    this.room?.send(SjMsg.Start);
  }
  async leave(): Promise<void> {
    const r = this.room;
    this.room = null;
    if (r) await r.leave(true).catch(() => undefined);
  }
}
