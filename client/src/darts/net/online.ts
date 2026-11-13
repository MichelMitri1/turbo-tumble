import { Client, type Room } from '@colyseus/sdk';
import { defaultServerUrl } from '../../net/serverUrl';
import { DT_ROOM, DT_VERSION, DtMsg, type DtBegin, type DtConfig, type DtDart, type DtJoin, type DtLobby, type DtThrow } from './protocol';

/** Darts room connection: lobby, start, darts (reliable — a dart is never dropped). */
export class DartsNet {
  readonly url = defaultServerUrl();
  private readonly sdk = new Client(this.url);
  room: Room | null = null;
  lobby: DtLobby | null = null;
  lan = false;
  onLobby: ((l: DtLobby) => void) | null = null;
  onBegin: ((b: DtBegin) => void) | null = null;
  onDart: ((d: DtDart) => void) | null = null;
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

  async create(name: string, dart: string): Promise<void> {
    const o: DtJoin = { version: DT_VERSION, name, dart, visibility: 'private' };
    this.attach(await this.sdk.create(DT_ROOM, o));
  }
  async quick(name: string, dart: string): Promise<void> {
    const o: DtJoin = { version: DT_VERSION, name, dart, visibility: 'public' };
    this.attach(await this.sdk.joinOrCreate(DT_ROOM, o));
  }
  async join(code: string, name: string, dart: string): Promise<void> {
    const o: DtJoin = { version: DT_VERSION, name, dart };
    this.attach(await this.sdk.joinById(code.trim().toUpperCase(), o));
  }

  private attach(room: Room): void {
    this.room = room;
    room.onMessage(DtMsg.Lobby, (l: DtLobby) => {
      this.lobby = l;
      this.lan = l.lan;
      this.onLobby?.(l);
    });
    room.onMessage(DtMsg.Begin, (b: DtBegin) => this.onBegin?.(b));
    room.onMessage(DtMsg.Dart, (d: DtDart) => this.onDart?.(d));
    room.onMessage(DtMsg.Error, (m: { msg: string }) => this.onError?.(m.msg));
    room.onLeave((code: number, reason?: string) => {
      this.room = null;
      this.onClosed?.(reason || (code >= 4000 ? `Disconnected (${code})` : undefined));
    });
    room.send(DtMsg.Hello);
  }

  throwDart(t: DtThrow): void {
    this.room?.send(DtMsg.Throw, t);
  }
  config(c: Partial<DtConfig>): void {
    this.room?.send(DtMsg.Config, c);
  }
  start(): void {
    this.room?.send(DtMsg.Start);
  }
  async leave(): Promise<void> {
    const r = this.room;
    this.room = null;
    if (r) await r.leave(true).catch(() => undefined);
  }
}
