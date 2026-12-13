import { chartFor, songById, botPlay, PARTS, type ChartNote, type PartId, type Lanes, type Song } from './music';
import { Synth } from './synth';
import { COUNT_IN, type RkState } from './protocol';

/**
 * Schedules a band's worth of notes ahead of time on an AudioContext, lined up to the server
 * clock. Used for the backing during a song (screen, or the VIP's phone when there's no screen),
 * the tap-along click and the playback after the song.
 */
export interface Track {
  inst: string;
  chart: ChartNote[];
  /** Per note: '0' sour miss, '-' silent, else play. Missing = play everything. */
  j?: string;
  /** Per-note timing offsets (ms), for the playback's human feel. */
  o?: number[];
  vel?: number;
  /** Called (at roughly the right moment) when this track sounds a note. */
  onNote?: (n: ChartNote, ok: boolean) => void;
}

const DEFAULT_INST: Record<PartId, string> = { lead: 'whistle', counter: 'toypiano', chords: 'accordion', bass: 'tuba', beat: 'kit', bits: 'claps' };
const BACK_VEL: Record<PartId, number> = { lead: 0.55, counter: 0.45, chords: 0.38, bass: 0.6, beat: 0.6, bits: 0.42 };

export class Scheduler {
  private next: number[];
  private timer = 0;
  private origin = 0;
  private clicks = 0;
  private stopped = false;
  private ui: Array<{ at: number; f: () => void }> = [];

  /**
   * `songT0` returns the AudioContext time of song time 0 right now (it may be re-measured as
   * clocks drift). `clicks` = count-in clicks before beat 0.
   */
  constructor(private synth: Synth, private tracks: Track[], private songT0: () => number, private spb: number, clicks = 0) {
    this.next = tracks.map(() => 0);
    this.origin = songT0();
    this.clicks = clicks;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 50);
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.timer);
  }

  private tick(): void {
    if (this.stopped) return;
    const ctx = this.synth.ctx;
    const o = this.songT0();
    if (Math.abs(o - this.origin) > 0.03) this.origin = o;
    const now = ctx.currentTime;
    const horizon = now + 0.3;
    // Count-in.
    while (this.clicks > 0) {
      const at = this.origin - this.clicks * this.spb;
      if (at > horizon) break;
      if (at > now - 0.05) this.synth.click(at, this.clicks === COUNT_IN);
      this.clicks--;
    }
    this.tracks.forEach((tr, k) => {
      while (this.next[k]! < tr.chart.length) {
        const n = tr.chart[this.next[k]!]!;
        const off = (tr.o?.[n.i] ?? 0) / 1000;
        const at = this.origin + n.t + off;
        if (at > horizon) break;
        this.next[k]!++;
        if (at < now - 0.05) continue;
        const j = tr.j?.[n.i];
        if (j === '-') continue;
        const ok = j !== '0';
        if (ok) this.synth.play(tr.inst, n, at, Math.max(0.12, n.d * this.spb * 0.92), tr.vel ?? 0.8);
        else this.synth.sour(tr.inst, n, at);
        if (tr.onNote) this.ui.push({ at, f: () => tr.onNote!(n, ok) });
      }
    });
    // UI callbacks, fired at (about) the moment they sound.
    if (this.ui.length) {
      const due = this.ui.filter((u) => u.at <= now + 0.02);
      if (due.length) {
        this.ui = this.ui.filter((u) => u.at > now + 0.02);
        for (const u of due) u.f();
      }
    }
  }
}

/** AudioContext time of server time `serverMs`, compensating for the output delay. */
export function ctxTimeOf(ctx: AudioContext, serverNow: number, serverMs: number): number {
  const lat = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  return ctx.currentTime + (serverMs - serverNow) / 1000 - lat;
}

/** Parts nobody in this song is playing (the backing fills them in). */
export function freeParts(s: RkState): PartId[] {
  const taken = new Set(s.players.filter((p) => !p.sitting && p.pick).map((p) => p.pick!.part));
  return PARTS.map((p) => p.id).filter((p) => !taken.has(p));
}

/** The backing for the song in play: unclaimed parts in full, plus the bots' performances. */
export function backingTracks(s: RkState, onBot?: (id: string, n: ChartNote, ok: boolean) => void): Track[] {
  const song = songById(s.song!)!;
  const tracks: Track[] = freeParts(s).map((p) => ({ inst: DEFAULT_INST[p], chart: chartFor(song.id, p, 5), vel: BACK_VEL[p] }));
  for (const p of s.players) {
    const b = s.bots?.[p.id];
    if (!p.bot || p.sitting || !p.pick || !b) continue;
    const chart = chartFor(song.id, p.pick.part, p.pick.lanes);
    const plan = botPlay(chart, b.skill, b.seed);
    tracks.push({ inst: p.pick.inst, chart, j: plan.j.join(''), o: plan.o, vel: BACK_VEL[p.pick.part] + 0.15, onNote: onBot ? (n, ok) => onBot(p.id, n, ok) : undefined });
  }
  return tracks;
}

/** The whole band, as it actually played (from the results). */
export function playbackTracks(s: RkState, onNote?: (id: string, n: ChartNote, ok: boolean) => void): Track[] {
  const song = songById(s.song!)!;
  const res = s.results ?? [];
  const taken = new Set(res.map((r) => r.pick.part));
  const tracks: Track[] = PARTS.filter((p) => !taken.has(p.id)).map((p) => ({ inst: DEFAULT_INST[p.id], chart: chartFor(song.id, p.id, 5), vel: BACK_VEL[p.id] * 0.8 }));
  for (const r of res) {
    tracks.push({ inst: r.pick.inst, chart: chartFor(song.id, r.pick.part, r.pick.lanes as Lanes), j: r.j, o: r.o, vel: BACK_VEL[r.pick.part] + 0.2, onNote: onNote ? (n, ok) => onNote(r.id, n, ok) : undefined });
  }
  return tracks;
}

/** When the playback's first beat lands (server ms), given the playback phase's deadline. */
export const PLAYBACK_LEAD = 3200;
export function playbackStart(s: RkState, song: Song): number {
  return s.deadline - (song.length * 1000 + 7000) + PLAYBACK_LEAD;
}

/** Tap-along grid: a click every beat at SYNC_BPM, on server-clock multiples. */
export function syncBeatMs(bpm: number): number {
  return 60000 / bpm;
}

/** Shared AudioContext + synth for a page. */
let shared: { ctx: AudioContext; synth: Synth; master: GainNode } | null = null;
export function audio(level = 0.85): { ctx: AudioContext; synth: Synth; master: GainNode } {
  if (!shared) {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const master = ctx.createGain();
    master.connect(ctx.destination);
    shared = { ctx, synth: new Synth(ctx, master, level), master };
  }
  if (shared.ctx.state === 'suspended') void shared.ctx.resume();
  return shared;
}
