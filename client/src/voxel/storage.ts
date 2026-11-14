/** World saves in IndexedDB (edits can outgrow localStorage quickly). */
import type { Dim } from './gen-common';
import type { Slot, BlockEntity } from './inventory';

export type SavedLocation = { dim: Dim; pos: [number, number, number] };

export type WorldMeta = { id: string; name: string; seed: string; mode: 'survival' | 'creative'; created: number; played: number };
/** A hanging decoration: kind, cell, face, painting motif, framed item + rotation, banner colour. */
export type DecorSave = { id?: string; k: 'painting' | 'item_frame' | 'banner'; p: number[]; f: number; m?: string; it?: NonNullable<Slot>; r?: number; c?: string };
export type DimensionSave = { decor?: DecorSave[]; edits: [number, number[]][]; blockEntities: [string, BlockEntity][]; initialized: string[]; drops?: {stack:NonNullable<Slot>;pos:number[];velocity:number[];age:number;delay:number}[]; mobs?: {kind:string;pos:number[];hp:number;held?:string;x?:Record<string,unknown>}[] };
export type SaveData = {
  generation?: number; dimension?: Dim; dimensions?: Partial<Record<Dim, DimensionSave>>;
  dragon?: { hp:number; defeated:boolean }; portalLinks?: Record<string,{dim:Dim;pos:[number,number,number]}>;
  ticks: number; rain: number; weatherTimer: number; raining: boolean;
  player: { pos: number[]; yaw: number; pitch: number; health: number; hunger: number; saturation: number; air: number; inv: Slot[]; selected: number; spawn: number[] | null; lastSpawn?: number[] | null; lastDeath?: SavedLocation | null; flying: boolean; xpLevel?: number; xpProgress?: number; xpTotal?: number; enchantSeed?: number };
  edits: [number, number[]][]; blockEntities: [string, BlockEntity][];
};
let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  return (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('blockhollow', 1);
    r.onupgradeneeded = (): void => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('data'); };
    r.onsuccess = (): void => res(r.result); r.onerror = (): void => rej(r.error);
  }));
}
function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return db().then((d) => new Promise<T>((res, rej) => { const rq = fn(d.transaction(store, mode).objectStore(store)); rq.onsuccess = (): void => res(rq.result as T); rq.onerror = (): void => rej(rq.error); }));
}
export const listWorlds = (): Promise<WorldMeta[]> => run<WorldMeta[]>('meta', 'readonly', (s) => s.getAll()).then((l) => l.sort((a, b) => b.played - a.played)).catch(() => []);
export const loadWorld = (id: string): Promise<SaveData | undefined> => run<SaveData | undefined>('data', 'readonly', (s) => s.get(id)).catch(() => undefined);
export async function saveWorld(meta: WorldMeta, data: SaveData): Promise<boolean> {
  try { await run('meta', 'readwrite', (s) => s.put(meta)); await run('data', 'readwrite', (s) => s.put(data, meta.id)); return true; } catch { return false; }
}
export async function deleteWorld(id: string): Promise<void> { try { await run('meta', 'readwrite', (s) => s.delete(id)); await run('data', 'readwrite', (s) => s.delete(id)); } catch { /* nothing to delete */ } }
