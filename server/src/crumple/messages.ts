import type { RaceStateMsg, ResultRow } from '../../../client/src/crumple/net/protocol';
import type { RaceEvent } from '../../../client/src/crumple/race/rules';

export type ToWorker =
  | { t: 'build'; circuit: string; laps: number; repairs: boolean; grid: { id: number; name: string; car: string; paint: string; skill: number | null }[] }
  | { t: 'go' }
  | { t: 'input'; id: number; tick: number; aids: number; c: number[] }
  | { t: 'recover'; id: number }
  | { t: 'giveup'; id: number }
  | { t: 'leave'; id: number }
  | { t: 'shapes'; id: number }
  | { t: 'stop' };

export type FromWorker =
  | { t: 'built'; ms: number }
  | { t: 'snap'; bytes: Uint8Array; slack: [number, number][] }
  | { t: 'shape'; id: number; bytes: Uint8Array; own: Uint8Array | null }
  | { t: 'shapeFor'; id: number; bytes: Uint8Array }
  | { t: 'events'; ev: RaceEvent[] }
  | { t: 'state'; s: RaceStateMsg }
  | { t: 'done'; rows: ResultRow[] }
  | { t: 'perf'; load: number; slowest: number; dropped: number; cars: number }
  | { t: 'failed'; msg: string };
