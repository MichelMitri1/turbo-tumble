/**
 * One race in a thread of its own, so 2 kHz of soft-body physics never holds up the other games on
 * this server. Ticks follow the wall clock; if the machine cannot keep up the race runs slower for
 * everybody instead of falling apart.
 */
import { parentPort } from 'node:worker_threads';
import { RaceHost } from '../../../client/src/crumple/net/host';
import type { Entry } from '../../../client/src/crumple/race/session';
import { TICK_DT } from '../../../client/src/crumple/sim/world';
import type { FromWorker, ToWorker } from './messages';

const port = parentPort!;
const say = (m: FromWorker, move: ArrayBuffer[] = []) => port.postMessage(m, move);
let host: RaceHost | null = null;
let running = false;
let due = 0;
let busy = 0,
  ticks = 0,
  slowest = 0,
  dropped = 0;

port.on('message', (m: ToWorker) => {
  try {
    if (m.t === 'build') {
      running = false;
      const t0 = performance.now();
      host = new RaceHost(m.circuit, m.laps, m.grid as Entry[], {
        snap: (bytes, slack) => say({ t: 'snap', bytes, slack: [...slack] }),
        shape: (id, bytes, own) => say({ t: 'shape', id, bytes, own }),
        events: (ev) => say({ t: 'events', ev }),
        state: (s) => say({ t: 'state', s }),
        done: (rows) => say({ t: 'done', rows }),
      }, m.repairs);
      say({ t: 'built', ms: Math.round(performance.now() - t0) });
    } else if (m.t === 'go') {
      host?.start();
      running = true;
      due = performance.now();
    } else if (m.t === 'input') host?.input(m.id, m.tick, m.aids, m.c);
    else if (m.t === 'recover') host?.recover(m.id);
    else if (m.t === 'giveup') host?.giveUp(m.id);
    else if (m.t === 'leave') host?.leave(m.id);
    else if (m.t === 'shapes') for (const bytes of host?.shapes(m.id) ?? []) say({ t: 'shapeFor', id: m.id, bytes });
    else if (m.t === 'stop') {
      running = false;
      host = null;
    }
  } catch (e) {
    running = false;
    say({ t: 'failed', msg: e instanceof Error ? (e.stack ?? e.message) : String(e) });
  }
});

setInterval(() => {
  if (!running || !host) return;
  const now = performance.now();
  // A stall is not caught up in one go: time the race lost stays lost.
  if (now - due > 200) {
    dropped += Math.floor((now - due) / (TICK_DT * 1000));
    due = now - TICK_DT * 1000;
  }
  while (due <= now) {
    due += TICK_DT * 1000;
    const t0 = performance.now();
    try {
      host.step();
    } catch (e) {
      running = false;
      say({ t: 'failed', msg: e instanceof Error ? (e.stack ?? e.message) : String(e) });
      return;
    }
    const ms = performance.now() - t0;
    busy += ms;
    slowest = Math.max(slowest, ms);
    if (++ticks >= 500) {
      say({ t: 'perf', load: busy / (ticks * TICK_DT * 1000), slowest, dropped, cars: host.S.racers.filter((r) => !r.gone).length });
      busy = ticks = slowest = dropped = 0;
    }
    if (performance.now() - now > 100) break;
  }
}, 4);
