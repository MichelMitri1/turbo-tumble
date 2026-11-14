/**
 * Realms over HTTP (list / create / delete) and this browser's player profile. Each person gets a
 * random player id kept in localStorage: it is how realms know who owns them and whose inventory is
 * whose. The name shows above your head and in chat.
 */
import { defaultServerUrl } from '../../net/serverUrl';
import { REALM_CODE, type RealmInfo } from './protocol';

export interface Profile { pid: string; name: string; joined: string[] }
const KEY = 'blockhollow-profile';

export function profile(): Profile {
  let p: Partial<Profile> = {};
  try { p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Profile>; } catch { /* fresh */ }
  if (typeof p.pid !== 'string' || !/^[a-z0-9]{8,40}$/i.test(p.pid)) p.pid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join('');
  if (typeof p.name !== 'string' || !p.name.trim()) p.name = `Player${Math.floor(Math.random() * 900 + 100)}`;
  const out: Profile = { pid: p.pid, name: p.name.slice(0, 16), joined: Array.isArray(p.joined) ? p.joined.filter((c) => REALM_CODE.test(c)).slice(0, 50) : [] };
  saveProfile(out);
  return out;
}
export function saveProfile(p: Profile): void { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ } }
/** Remember a realm someone shared with you (or forget it). */
export function remember(code: string, on = true): void {
  const p = profile(); p.joined = p.joined.filter((c) => c !== code); if (on) p.joined.unshift(code); saveProfile(p);
}

const base = (): string => defaultServerUrl().replace(/^ws/, 'http');
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}${path}`, { ...init, headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(6000) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Server error ${res.status}`);
  return data;
}
export async function listRealms(): Promise<RealmInfo[]> {
  const p = profile();
  return call<RealmInfo[]>(`/bh/realms?pid=${p.pid}&codes=${p.joined.join(',')}`);
}
export async function createRealm(name: string, seed: string, mode: 'survival' | 'creative', pvp = true): Promise<RealmInfo> {
  const p = profile();
  return call<RealmInfo>('/bh/realms', { method: 'POST', body: JSON.stringify({ pid: p.pid, ownerName: p.name, name, seed, mode, pvp }) });
}
export async function deleteRealm(id: string): Promise<void> {
  await call('/bh/realms/delete', { method: 'POST', body: JSON.stringify({ pid: profile().pid, id }) });
}
/** Is the server up, and is it a LAN server (with the addresses friends can open)? */
export async function probe(): Promise<{ ok: boolean; lan: string[] | null; url: string }> {
  try {
    const res = await fetch(`${base()}/health`, { signal: AbortSignal.timeout(2500) });
    const info = (await res.json()) as { lan?: string[]; port?: number };
    return { ok: res.ok, lan: info.lan ? info.lan.map((ip) => `http://${ip}:${info.port ?? 2567}/blockhollow/`) : null, url: base() };
  } catch { return { ok: false, lan: null, url: base() }; }
}
