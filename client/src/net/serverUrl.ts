import { DEFAULT_SERVER_PORT } from '@shared/net/port';

/**
 * Where the game server lives: ?server=host:port, else the page's host on :2567
 * in development, else this same origin (the server also serves the built game).
 * Kept apart from NetClient so the menu can show it without loading the SDK.
 */
export function defaultServerUrl(): string {
  const q = new URLSearchParams(location.search).get('server');
  if (q) return q.includes('://') ? q : `ws://${q}`;
  const secure = location.protocol === 'https:';
  // Dev through `npm run share`'s public tunnel: the tunnel's door passes the game server's routes on.
  if (import.meta.env.DEV && !isPrivateHost(location.hostname)) return `${secure ? 'wss' : 'ws'}://${location.host}`;
  if (import.meta.env.DEV) return `${secure ? 'wss' : 'ws'}://${location.hostname}:${DEFAULT_SERVER_PORT}`;
  return `${secure ? 'wss' : 'ws'}://${location.host}`;
}

/** This computer or the home network (as opposed to a public address like a tunnel's). */
export function isPrivateHost(host: string): boolean {
  return /^(localhost|127\.|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(host) || host.endsWith('.local');
}

/**
 * Dev only: the public address `npm run share` is serving this computer on, if it's running — so a
 * QR code works for phones on mobile data or another Wi-Fi, not just the home network.
 */
export async function publicJoinBase(): Promise<string | null> {
  if (!import.meta.env.DEV) return null;
  try {
    const r = (await (await fetch('/__lan')).json()) as { public?: string | null };
    return r.public ? r.public.replace(/\/$/, '') : null;
  } catch {
    return null;
  }
}
