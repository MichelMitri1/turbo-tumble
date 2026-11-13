import { Room, ServerError, type Client } from '@colyseus/core';
import { PR_VERSION, PrMsg, type PrJoin, type PrStatus } from '../../../client/src/padel/remote/protocol';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';

/**
 * Padel phone-as-racket pairing: the game creates the room (its code goes in the QR), phones join
 * it. The room passes the WebRTC handshake between them (then motion flows phone → game directly,
 * peer to peer), relays motion itself if that link can't be made, and sends hits back to the phone.
 */
export class PadelRemoteRoom extends Room {
  override maxClients = 3;
  private hostId = '';
  private phones = new Map<string, 0 | 1>();

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    this.onMessage(PrMsg.Sig, (client, m: { to?: string; data?: unknown } | undefined) => {
      if (!m || typeof m !== 'object') return;
      if (client.sessionId === this.hostId) {
        const to = this.clients.find((c) => c.sessionId === m.to);
        to?.send(PrMsg.Sig, { from: this.hostId, data: m.data });
      } else this.host()?.send(PrMsg.Sig, { from: client.sessionId, data: m.data });
    });
    this.onMessage(PrMsg.Motion, (client, m: unknown) => {
      const slot = this.phones.get(client.sessionId);
      if (slot === undefined || !Array.isArray(m) || m.length > 16) return;
      this.host()?.send(PrMsg.Motion, { slot, m });
    });
    this.onMessage(PrMsg.Ev, (client, m: { slot?: number } | undefined) => {
      if (client.sessionId !== this.hostId || !m) return;
      for (const [id, slot] of this.phones) if (m.slot === undefined || m.slot === slot) this.clients.find((c) => c.sessionId === id)?.send(PrMsg.Ev, m);
    });
  }

  private host(): Client | undefined {
    return this.clients.find((c) => c.sessionId === this.hostId);
  }

  override onJoin(client: Client, o: PrJoin): void {
    if (o?.version !== PR_VERSION) throw new ServerError(4000, 'Version mismatch — refresh the page.');
    if (o.role === 'host') {
      if (this.hostId) throw new ServerError(4001, 'This room already has a game.');
      this.hostId = client.sessionId;
    } else {
      const taken = new Set(this.phones.values());
      const want = o.slot === 1 ? 1 : 0;
      const slot = !taken.has(want) ? want : !taken.has(0) ? 0 : !taken.has(1) ? 1 : -1;
      if (slot < 0) throw new ServerError(4002, 'Two phones are already connected.');
      this.phones.set(client.sessionId, slot as 0 | 1);
    }
    this.status();
  }

  override onLeave(client: Client): void {
    this.phones.delete(client.sessionId);
    if (client.sessionId === this.hostId) {
      this.hostId = '';
      // No game any more: the phones have nothing to talk to.
      for (const c of this.clients) c.leave(4003);
    }
    this.status();
  }

  override onDispose(): void {
    releaseRoomCode(this.roomId);
  }

  private status(): void {
    const s: PrStatus = { phones: [...this.phones].map(([id, slot]) => ({ id, slot })) };
    this.broadcast(PrMsg.Status, s);
  }
}
