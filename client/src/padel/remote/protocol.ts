/**
 * Padel phone-as-racket: the pairing room between the game (host) and up to two phones.
 * The room relays the WebRTC handshake (phone ↔ game, peer to peer on the home network) and, if a
 * direct link can't be made, the motion itself.
 */
export const PR_ROOM = 'padel-remote';
export const PR_VERSION = 1;

export const PrMsg = {
  Sig: 'pr:sig', // both ways: { to?, from?, data } (WebRTC offer / answer / ICE candidate)
  Motion: 'pr:m', // phone → host (relay fallback): Motion packet
  Ev: 'pr:ev', // host → phone: { k: 'hit', power } … feedback
  Status: 'pr:st', // server → all: { phones: Array<{ id, slot }> }
} as const;

export interface PrJoin {
  version: number;
  role: 'host' | 'phone';
  /** Phone: which player it is (0 = P1, 1 = P2). */
  slot?: 0 | 1;
}

/**
 * Motion packet (phone → game, ~60 per second): [seq, t (ms, phone clock), qx, qy, qz, qw, wx, wy, wz, hand,
 * ax, ay, az] — a: the hand's linear acceleration (m/s², gravity removed) in the centred world frame
 * q: the phone's orientation (device → a level frame whose "north" is the screen you pointed at when
 * centring), w: angular velocity (rad/s, device axes), hand: 1 right / 2 left.
 */
export type MotionPacket = number[];

export interface PrStatus {
  phones: Array<{ id: string; slot: 0 | 1 }>;
}
