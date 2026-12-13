/**
 * Racket — the music engine, shared by the server, the big screen and the phones (no DOM here).
 *
 * A song is written as a lead melody plus a chord chart per section, and a style. Everything else
 * is arranged from that: a counter-melody, chords, bass, drums and "bits & bobs" percussion. Each of
 * those six parts becomes a beatmap ("chart") for 3, 4 or 5 lanes (easy / medium / hard).
 *
 * Melody tokens: `E5:1.5` (note, octave, beats), `r:0.5` (rest). A token without `:dur` reuses the
 * last length. `|` is just a bar marker for humans. Chords: `Am7:2`, `N` = no chord; a chord
 * without `:dur` lasts a whole bar.
 */

export type PartId = 'lead' | 'counter' | 'chords' | 'bass' | 'beat' | 'bits';
export type Drum = 'kick' | 'snare' | 'hat' | 'open' | 'crash' | 'tom' | 'clap' | 'bell' | 'shake' | 'honk';
export type Lanes = 3 | 4 | 5;

export interface Note {
  /** Start (beats). */
  b: number;
  /** Length (beats). */
  d: number;
  /** MIDI pitches to sound (empty for percussion). */
  p: number[];
  /** Pitch used to pick a lane (melodic parts). */
  lp: number;
  /** Percussion sounds. */
  k?: Drum[];
}

interface Section { mel: string; chords: string }

export interface SongDef {
  id: string;
  title: string;
  /** Credit line ("Beethoven, 1824 · polka arrangement"). */
  by: string;
  bpm: number;
  beatsPerBar: number;
  /** 1–5. */
  diff: number;
  style: StyleId;
  sections: Record<string, Section>;
  /** Section names in order; `A+12` plays A an octave up. */
  form: string[];
  /** Locked until the band has finished this many songs (unless the host unlocks everything). */
  unlockAfter?: number;
  /** Poster colours. */
  colors: [string, string];
}

export interface Song extends SongDef {
  totalBeats: number;
  /** Seconds per beat. */
  spb: number;
  /** Song length (s), including a short tail. */
  length: number;
  parts: Record<PartId, Note[]>;
  /** Beat where each form section starts. */
  sectionStarts: number[];
}

// ------------------------------------------------------------------ parsing

const NOTE_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midiOf(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  return 12 * (Number(m[3]) + 1) + NOTE_PC[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

const num = (s: string) => (s.includes('/') ? Number(s.split('/')[0]) / Number(s.split('/')[1]) : Number(s));

function parseMelody(src: string, transpose: number): Array<{ b: number; d: number; p: number | null }> {
  const out: Array<{ b: number; d: number; p: number | null }> = [];
  let t = 0;
  let last = 1;
  for (const tok of src.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const [n, dur] = tok.split(':');
    if (dur) last = num(dur);
    out.push({ b: t, d: last, p: n === 'r' ? null : midiOf(n!) + transpose });
    t += last;
  }
  return out;
}

const QUALITY: Record<string, number[]> = {
  '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], dim: [0, 3, 6], sus4: [0, 5, 7], '9': [0, 4, 7, 10],
};

interface Chord { b: number; d: number; root: number; iv: number[] }

function parseChords(src: string, barLen: number): Array<Omit<Chord, 'b'> | { d: number; root: -1; iv: [] }> {
  const out: Array<Omit<Chord, 'b'> | { d: number; root: -1; iv: [] }> = [];
  for (const tok of src.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const [c, dur] = tok.split(':');
    const d = dur ? num(dur) : barLen;
    if (c === 'N') { out.push({ d, root: -1, iv: [] }); continue; }
    const m = /^([A-G][#b]?)(.*)$/.exec(c!);
    if (!m || !(m[2]! in QUALITY)) throw new Error(`bad chord ${c}`);
    out.push({ d, root: midiOf(`${m[1]}4`) % 12, iv: QUALITY[m[2]!]! });
  }
  return out;
}

// ------------------------------------------------------------------ styles

type StyleId = 'disco' | 'polka' | 'rock' | 'waltz' | 'rag' | 'gallop' | 'funk' | 'synthpop';
/** [bar offset (beats), length (beats), degree]. */
type BassHit = [number, number, 'r' | '3' | '5' | '6' | 'b7' | '8'];
interface Style {
  drums: { steps: number; kick: string; snare: string; hat: string; open?: string };
  bass: BassHit[];
  /** Chord part: 'pad' holds each chord, 'arp' breaks it into eighths, else stab offsets [offset, length]. */
  chords: 'pad' | 'arp' | Array<[number, number]>;
  bits: { steps: number; clap?: string; bell?: string; shake?: string; honk?: string };
}

const STYLES: Record<StyleId, Style> = {
  disco: {
    drums: { steps: 8, kick: 'x.x.x.x.', snare: '..x...x.', hat: 'x.x.x.x.', open: '.x.x.x.x' },
    bass: [[0, 0.5, 'r'], [0.5, 0.5, '8'], [1, 0.5, 'r'], [1.5, 0.5, '8'], [2, 0.5, 'r'], [2.5, 0.5, '8'], [3, 0.5, 'r'], [3.5, 0.5, '8']],
    chords: [[0.5, 0.4], [1.5, 0.4], [2.5, 0.4], [3.5, 0.4]],
    bits: { steps: 8, clap: '..x...x.', shake: 'x.x.x.x.', bell: 'x.......' },
  },
  polka: {
    drums: { steps: 8, kick: 'x...x...', snare: '..x...x.', hat: 'x.x.x.x.' },
    bass: [[0, 1, 'r'], [2, 1, '5']],
    chords: [[1, 0.5], [3, 0.5]],
    bits: { steps: 8, bell: 'x...x...', clap: '..x...x.', honk: '.......x' },
  },
  rock: {
    drums: { steps: 8, kick: 'x...x.x.', snare: '..x...x.', hat: 'xxxxxxxx' },
    bass: [[0, 0.5, 'r'], [0.5, 0.5, 'r'], [1, 0.5, 'r'], [1.5, 0.5, 'r'], [2, 0.5, 'r'], [2.5, 0.5, 'r'], [3, 0.5, '5'], [3.5, 0.5, '8']],
    chords: 'pad',
    bits: { steps: 8, clap: '..x...x.', shake: 'x.x.x.x.', honk: 'x.......' },
  },
  waltz: {
    drums: { steps: 6, kick: 'x.....', snare: '..x.x.', hat: 'x.x.x.' },
    bass: [[0, 1.5, 'r'], [2, 1, '5']],
    chords: 'arp',
    bits: { steps: 6, shake: 'x.x.x.', bell: 'x.....', clap: '....x.' },
  },
  rag: {
    drums: { steps: 4, kick: 'x.x.', snare: '.x.x', hat: 'xxxx' },
    bass: [[0, 0.5, 'r'], [1, 0.5, '5']],
    chords: [[0.5, 0.4], [1.5, 0.4]],
    bits: { steps: 4, bell: '.x.x', clap: '...x', honk: 'x...' },
  },
  gallop: {
    drums: { steps: 8, kick: 'x...x...', snare: '....x...', hat: 'x.xxx.xx' },
    bass: [[0, 0.5, 'r'], [0.5, 0.5, '8'], [1, 0.5, '5'], [1.5, 0.5, '8']],
    chords: [[0.5, 0.4], [1.5, 0.4]],
    bits: { steps: 8, shake: 'x.xxx.xx', bell: 'x...x...', honk: '......x.' },
  },
  funk: {
    drums: { steps: 16, kick: 'x..x..x...x..x..', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', open: '..............x.' },
    bass: [[0, 0.5, 'r'], [0.75, 0.25, 'r'], [1.5, 0.5, '8'], [2, 0.25, 'r'], [2.5, 0.5, 'b7'], [3, 0.5, '5'], [3.5, 0.25, '8']],
    chords: [[0.5, 0.25], [1.75, 0.25], [2.5, 0.25], [3.75, 0.25]],
    bits: { steps: 16, bell: 'x.....x...x.....', clap: '....x.......x...', shake: '..x...x...x...x.' },
  },
  synthpop: {
    drums: { steps: 16, kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.' },
    bass: [[0, 0.5, 'r'], [0.5, 0.5, '8'], [1, 0.5, 'r'], [1.5, 0.5, '8'], [2, 0.5, 'r'], [2.5, 0.5, '8'], [3, 0.5, 'r'], [3.5, 0.5, '8']],
    chords: 'arp',
    bits: { steps: 16, clap: '....x.......x...', shake: 'x.x.x.x.x.x.x.x.', honk: '..............x.' },
  },
};

const DEG: Record<BassHit[2], number> = { r: 0, '3': 4, '5': 7, '6': 9, b7: 10, '8': 12 };

// ------------------------------------------------------------------ the setlist

export const SONGS: SongDef[] = [
  {
    id: 'twinkle', title: 'Twinkle, Twinkle', by: 'Traditional · disco arrangement', bpm: 112, beatsPerBar: 4, diff: 1, style: 'disco', colors: ['#ffd23f', '#7b2ff7'],
    sections: {
      A: { mel: 'C5:1 C5 G5 G5 | A5 A5 G5:2 | F5:1 F5 E5 E5 | D5 D5 C5:2', chords: 'C | F:2 C:2 | F:2 C:2 | G:2 C:2' },
      B: { mel: 'G5:1 G5 F5 F5 | E5 E5 D5:2 | G5:1 G5 F5 F5 | E5 E5 D5:2', chords: 'C:2 F:2 | C:2 G:2 | C:2 F:2 | C:2 G:2' },
    },
    form: ['A', 'B', 'A', 'A', 'B', 'A'],
  },
  {
    id: 'neon', title: 'Neon Bus Stop', by: 'Racket original · synth-pop', bpm: 118, beatsPerBar: 4, diff: 2, style: 'synthpop', colors: ['#29e0ff', '#ff2e88'],
    sections: {
      A: { mel: 'E5:1.5 D5:0.5 C5:1 G4:1 | A4:1.5 G4:0.5 E4:2 | F4:1 A4:1 C5:1 E5:1 | D5:3 r:1', chords: 'C | Am | F | G' },
      C: { mel: 'E5:1.5 D5:0.5 C5:1 G4:1 | A4:1.5 C5:0.5 D5:2 | E5:1 D5:1 C5:1 A4:1 | C5:3 r:1', chords: 'C | Am | F | C' },
      B: { mel: 'G5:1 E5:0.5 G5:0.5 A5:1 G5:1 | E5:1 D5:1 C5:2 | A4:1 C5:1 D5:1 E5:1 | D5:2 G4:2', chords: 'C | Am | F | G' },
    },
    form: ['A', 'C', 'B', 'C', 'B', 'C'],
  },
  {
    id: 'ode', title: 'Ode to Joy', by: 'Beethoven, 1824 · polka arrangement', bpm: 116, beatsPerBar: 4, diff: 2, style: 'polka', colors: ['#ff7a29', '#1fb38a'],
    sections: {
      A: { mel: 'E5:1 E5 F5 G5 | G5 F5 E5 D5 | C5 C5 D5 E5 | E5:1.5 D5:0.5 D5:2', chords: 'C | G | C | G' },
      C: { mel: 'E5:1 E5 F5 G5 | G5 F5 E5 D5 | C5 C5 D5 E5 | D5:1.5 C5:0.5 C5:2', chords: 'C | G | C | G:2 C:2' },
      B: { mel: 'D5:1 D5 E5 C5 | D5:1 E5:0.5 F5:0.5 E5:1 C5:1 | D5:1 E5:0.5 F5:0.5 E5:1 D5:1 | C5:1 D5:1 G4:2', chords: 'G | G:2 C:2 | G:2 C:2 | C:2 G:2' },
    },
    form: ['A', 'C', 'B', 'C', 'A', 'C', 'B', 'C'],
  },
  {
    id: 'elise', title: 'Für Elise', by: 'Beethoven, 1810 · music-box waltz', bpm: 176, beatsPerBar: 3, diff: 3, style: 'waltz', colors: ['#c6ff3d', '#ff2e88'],
    sections: {
      P: { mel: 'r:2 E5:0.5 D#5:0.5', chords: 'N:3' },
      A: {
        mel: 'E5:0.5 D#5 E5 B4 D5 C5 | A4:1 r:0.5 C4:0.5 E4 A4 | B4:1 r:0.5 E4:0.5 G#4 B4 | C5:1 r:0.5 E4:0.5 E5 D#5 | E5:0.5 D#5 E5 B4 D5 C5 | A4:1 r:0.5 C4:0.5 E4 A4 | B4:1 r:0.5 E4:0.5 C5 B4 | A4:2 E5:0.5 D#5:0.5',
        chords: 'E:3 | Am:3 | E:3 | Am:3 | E:3 | Am:3 | E:3 | Am:3',
      },
    },
    form: ['P', 'A', 'A', 'A+12', 'A', 'A', 'A+12'],
  },
  {
    id: 'mountain', title: 'Hall of the Mountain King', by: 'Grieg, 1875 · garage rock', bpm: 132, beatsPerBar: 4, diff: 3, style: 'rock', colors: ['#ff4b3e', '#ffd23f'],
    sections: {
      A: { mel: 'A4:0.5 B4 C5 D5 E5 C5 E5:1 | D#5:0.5 B4 D#5:1 D5:0.5 Bb4 D5:1 | A4:0.5 B4 C5 D5 E5 C5 E5 A5 | G5:0.5 E5 C5 E5 G5:2', chords: 'Am | E | Am | C:2 E:2' },
      B: { mel: 'E5:0.5 F#5 G#5 A5 B5 G#5 B5:1 | C6:0.5 G#5 C6:1 B5:0.5 G#5 B5:1 | E5:0.5 F#5 G#5 A5 B5 G#5 B5 C6 | B5:0.5 G#5 E5 G#5 B5:2', chords: 'E | Am:2 E:2 | E | E' },
    },
    form: ['A', 'A', 'B', 'A', 'A', 'B', 'A', 'A'],
  },
  {
    id: 'junkyard', title: 'Junkyard Stomp', by: 'Racket original · funk', bpm: 100, beatsPerBar: 4, diff: 3, style: 'funk', colors: ['#c6ff3d', '#7b2ff7'], unlockAfter: 1,
    sections: {
      A: { mel: 'A4:0.5 r:0.5 C5:0.5 A4:0.5 D5:0.5 r:0.25 E5:0.75 C5:0.5 | G4:0.5 A4:0.5 r:1 C5:0.25 D5:0.25 C5:0.5 A4:1 | A4:0.5 r:0.5 C5:0.5 A4:0.5 D5:0.5 r:0.25 E5:0.75 C5:0.5 | G4:0.5 A4:0.5 C5:0.5 D5:0.5 E5:1 G5:1', chords: 'Am7 | D7 | Am7 | D7' },
      B: { mel: 'E5:1 D5:0.5 C5:0.5 D5:1 C5:0.5 A4:0.5 | C5:2 r:1 G4:0.5 A4:0.5 | E5:1 D5:0.5 C5:0.5 D5:0.5 E5:0.5 G5:1 | A5:3 r:1', chords: 'F | C | F:2 G:2 | Am' },
    },
    form: ['A', 'A', 'B', 'A', 'B', 'A'],
  },
  {
    id: 'entertainer', title: 'The Entertainer', by: 'Scott Joplin, 1902 · ragtime', bpm: 88, beatsPerBar: 2, diff: 4, style: 'rag', colors: ['#ffd23f', '#1fb38a'], unlockAfter: 2,
    sections: {
      P: { mel: 'r:1.5 D5:0.25 D#5:0.25', chords: 'N:2' },
      A: {
        mel: 'E5:0.25 C6:0.5 E5:0.25 C6:0.5 E5:0.25 C6:0.25 | C6:1 C6:0.25 D6 D#6 E6 | C6:0.25 D6 E6:0.5 B5:0.25 D6:0.5 C6:0.25 | C6:1.5 D5:0.25 D#5:0.25 | E5:0.25 C6:0.5 E5:0.25 C6:0.5 E5:0.25 C6:0.25 | C6:1 r:0.5 A5:0.25 G5:0.25 | F#5:0.25 A5 C6 E6:0.5 D6:0.25 C6 A5 | D6:1.5 D5:0.25 D#5:0.25',
        chords: 'C:2 | C:2 | G:1 C:1 | C:2 | C:2 | C:1 A7:1 | D7:2 | G7:2',
      },
    },
    form: ['P', 'A', 'A', 'A', 'A', 'A'],
  },
  {
    id: 'gallop', title: 'William Tell Gallop', by: 'Rossini, 1829 · full gallop', bpm: 150, beatsPerBar: 2, diff: 5, style: 'gallop', colors: ['#29e0ff', '#ff7a29'], unlockAfter: 3,
    sections: {
      A: { mel: 'G4:0.25 G4 G4:0.5 G4:0.25 G4 G4:0.5 | G4:0.25 G4 C5:0.5 D5:0.5 E5:0.5 | G4:0.25 G4 G4:0.5 G4:0.25 G4 G4:0.5 | G4:0.25 G4 E5:0.5 C5:0.5 G4:0.5', chords: 'C:2 | C:2 | C:2 | G:1 C:1' },
      B: { mel: 'C5:0.25 C5 C5:0.5 C5:0.25 C5 C5:0.5 | C5:0.25 C5 F5:0.5 G5:0.5 A5:0.5 | G5:0.25 G5 E5:0.5 C5:0.25 E5 G5:0.5 | F5:0.25 F5 D5:0.5 B4:0.5 G4:0.5', chords: 'C:2 | F:2 | C:2 | G:2' },
    },
    form: ['A', 'A', 'B', 'A', 'A', 'A', 'B', 'A', 'A', 'A', 'B', 'A', 'A', 'A', 'B', 'A'],
  },
];

// ------------------------------------------------------------------ arranging

const cache = new Map<string, Song>();

export function songById(id: string): Song | undefined {
  const def = SONGS.find((s) => s.id === id);
  if (!def) return undefined;
  if (!cache.has(id)) cache.set(id, arrange(def));
  return cache.get(id);
}

/** Put a chord's notes in a comfortable middle register. */
function voice(root: number, iv: number[], lo = 55): number[] {
  return iv.map((i) => {
    let p = root + i;
    while (p < lo) p += 12;
    while (p >= lo + 12) p -= 12;
    return p;
  }).sort((a, b) => a - b);
}

function arrange(def: SongDef): Song {
  const style = STYLES[def.style];
  const mel: Array<{ b: number; d: number; p: number | null }> = [];
  const chords: Chord[] = [];
  const sectionStarts: number[] = [];
  let at = 0;
  for (const name of def.form) {
    const [key, tr] = name.split('+');
    const sec = def.sections[key!]!;
    sectionStarts.push(at);
    const m = parseMelody(sec.mel, Number(tr ?? 0));
    for (const n of m) mel.push({ ...n, b: n.b + at });
    let cb = at;
    for (const c of parseChords(sec.chords, def.beatsPerBar)) {
      if (c.root >= 0) chords.push({ b: cb, d: c.d, root: c.root, iv: c.iv });
      cb += c.d;
    }
    const len = m.reduce((s, n) => Math.max(s, n.b + n.d), 0);
    at += Math.max(len, cb - at);
  }
  const totalBeats = at;
  const bar = def.beatsPerBar;
  const chordAt = (b: number) => chords.find((c) => b >= c.b - 1e-6 && b < c.b + c.d - 1e-6);

  // Lead: the tune.
  const lead: Note[] = mel.filter((n) => n.p !== null).map((n) => ({ b: n.b, d: n.d, p: [n.p!], lp: n.p! }));

  // Counter-melody: a chord tone about a third under the tune, once a beat; repeats merge into holds.
  const counter: Note[] = [];
  for (let b = 0; b < totalBeats; b++) {
    const m = mel.find((n) => n.p !== null && b >= n.b - 1e-6 && b < n.b + n.d - 1e-6);
    const c = chordAt(b);
    if (!m || !c) continue;
    const target = m.p! - 4;
    let best = -1;
    for (let p = target - 7; p <= target + 3; p++) if (c.iv.some((i) => (((p - c.root - i) % 12) + 12) % 12 === 0) && p < m.p! - 2 && (best < 0 || Math.abs(p - target) < Math.abs(best - target))) best = p;
    if (best < 0) continue;
    const prev = counter[counter.length - 1];
    if (prev && prev.p[0] === best && prev.b + prev.d === b && prev.d < 2) prev.d += 1;
    else counter.push({ b, d: 1, p: [best], lp: best });
  }

  // Chords.
  const chordPart: Note[] = [];
  for (const c of chords) {
    const v = voice(c.root, c.iv);
    const lp = 60 + c.root;
    if (style.chords === 'pad') {
      for (let b = c.b; b < c.b + c.d - 1e-6; b += 4) chordPart.push({ b, d: Math.min(4, c.b + c.d - b), p: v, lp });
    } else if (style.chords === 'arp') {
      const seq = [v[0]!, v[1]!, v[2]!, v[0]! + 12, v[2]!, v[1]!];
      for (let i = 0, b = c.b; b < c.b + c.d - 1e-6; b += 0.5, i++) chordPart.push({ b, d: 0.5, p: [seq[i % seq.length]!], lp: seq[i % seq.length]! });
    } else {
      for (let barStart = Math.floor(c.b / bar) * bar; barStart < c.b + c.d; barStart += bar) {
        for (const [o, d] of style.chords) {
          const b = barStart + o;
          if (b >= c.b - 1e-6 && b < c.b + c.d - 1e-6) chordPart.push({ b, d, p: v, lp });
        }
      }
    }
  }

  // Bass.
  const bass: Note[] = [];
  for (let barStart = 0; barStart < totalBeats; barStart += bar) {
    for (const [o, d, deg] of style.bass) {
      const b = barStart + o;
      if (b >= totalBeats) continue;
      const c = chordAt(b);
      if (!c) continue;
      let root = c.root + 36;
      if (root < 40) root += 12;
      const third = c.iv[1] ?? 4;
      const p = root + (deg === '3' ? third : DEG[deg]);
      bass.push({ b, d, p: [p], lp: p });
    }
  }

  // Drums, with a crash at each section and a snare fill into the next.
  const beat: Note[] = [];
  const dr = style.drums;
  const stepLen = bar / dr.steps;
  for (let barStart = 0, barNo = 0; barStart < totalBeats; barStart += bar, barNo++) {
    const sec = sectionStarts.indexOf(barStart) >= 0;
    const lastOfSection = sectionStarts.includes(barStart + bar) || barStart + bar >= totalBeats;
    for (let s = 0; s < dr.steps; s++) {
      const b = barStart + s * stepLen;
      const k: Drum[] = [];
      const fill = lastOfSection && s >= dr.steps / 2 && barStart + bar < totalBeats;
      if (fill) {
        if (s % (dr.steps >= 16 ? 2 : 1) === 0) k.push(s >= dr.steps - 2 ? 'snare' : s % 2 ? 'tom' : 'snare');
      } else {
        if (dr.kick[s] === 'x') k.push('kick');
        if (dr.snare[s] === 'x') k.push('snare');
        if (dr.open?.[s] === 'x') k.push('open');
        else if (dr.hat[s] === 'x') k.push('hat');
      }
      if (s === 0 && sec) k.push('crash');
      if (k.length) beat.push({ b, d: stepLen, p: [], lp: 0, k });
    }
    void barNo;
  }

  // Bits & bobs.
  const bits: Note[] = [];
  const bi = style.bits;
  const bStep = bar / bi.steps;
  for (let barStart = 0; barStart < totalBeats; barStart += bar) {
    for (let s = 0; s < bi.steps; s++) {
      const k: Drum[] = [];
      if (bi.honk?.[s] === 'x') k.push('honk');
      if (bi.clap?.[s] === 'x') k.push('clap');
      if (bi.bell?.[s] === 'x') k.push('bell');
      if (bi.shake?.[s] === 'x') k.push('shake');
      if (k.length) bits.push({ b: barStart + s * bStep, d: bStep, p: [], lp: 0, k });
    }
  }

  const spb = 60 / def.bpm;
  return {
    ...def,
    totalBeats,
    spb,
    length: totalBeats * spb + 2,
    parts: { lead, counter, chords: chordPart, bass, beat, bits },
    sectionStarts,
  };
}

// ------------------------------------------------------------------ parts, instruments

export interface PartInfo { id: PartId; name: string; blurb: string; insts: string[] }

export const PARTS: PartInfo[] = [
  { id: 'lead', name: 'Lead', blurb: 'The tune everybody hums', insts: ['kazoo', 'duck', 'theremin', 'chip', 'whistle'] },
  { id: 'counter', name: 'Counter', blurb: 'A sneaky second tune', insts: ['bottle', 'toypiano', 'steel', 'organ'] },
  { id: 'chords', name: 'Chords', blurb: 'The fancy middle bit', insts: ['accordion', 'glass', 'synth', 'banjo'] },
  { id: 'bass', name: 'Bass', blurb: 'Low and important', insts: ['tuba', 'slap', 'chipbass'] },
  { id: 'beat', name: 'Drums', blurb: 'Hit things in time', insts: ['kit', 'trash', 'beatbox'] },
  { id: 'bits', name: 'Bits & Bobs', blurb: 'Claps, honks and bells', insts: ['claps', 'cowbell', 'horns', 'squeaky'] },
];

export const INSTRUMENTS: Record<string, { name: string; icon: string }> = {
  kazoo: { name: 'Angry Kazoo', icon: '📯' },
  duck: { name: 'Rubber Duck', icon: '🦆' },
  theremin: { name: 'Spooky Theremin', icon: '👻' },
  chip: { name: 'Game Boy-ish', icon: '👾' },
  whistle: { name: 'Lip Whistle', icon: '😗' },
  bottle: { name: 'Blown Bottle', icon: '🍾' },
  toypiano: { name: 'Toy Piano', icon: '🧸' },
  steel: { name: 'Steel Pan', icon: '🥘' },
  organ: { name: 'Church-ish Organ', icon: '⛪' },
  accordion: { name: 'Accordion', icon: '🪗' },
  glass: { name: 'Wet Wine Glasses', icon: '🍷' },
  synth: { name: 'Mall Synth', icon: '🎹' },
  banjo: { name: 'Banjo', icon: '🪕' },
  tuba: { name: 'Tuba Burp', icon: '🎺' },
  slap: { name: 'Slap Bass', icon: '🎸' },
  chipbass: { name: '8-Bit Bass', icon: '🕹️' },
  kit: { name: 'Drum Kit', icon: '🥁' },
  trash: { name: 'Pots & Pans', icon: '🍳' },
  beatbox: { name: 'Beatbox Mouth', icon: '👄' },
  claps: { name: 'Clap Trap', icon: '👏' },
  cowbell: { name: 'More Cowbell', icon: '🔔' },
  horns: { name: 'Bike Horns', icon: '📢' },
  squeaky: { name: 'Squeaky Toys', icon: '🐭' },
};

export const LANE_NAMES: Record<Lanes, string> = { 3: 'Easy', 4: 'Medium', 5: 'Hard' };

// ------------------------------------------------------------------ charts

export interface ChartNote {
  i: number;
  /** Time (s from song start). */
  t: number;
  /** Hold length (s); 0 = tap. */
  h: number;
  /** Length (beats) — what the sound lasts. */
  d: number;
  l: number;
  p: number[];
  k?: Drum[];
}

const DRUM_PRIORITY: Drum[] = ['kick', 'snare', 'crash', 'tom', 'open', 'hat', 'honk', 'clap', 'bell', 'shake'];
const DRUM_LANE: Record<Lanes, Partial<Record<Drum, number>>> = {
  3: { kick: 0, tom: 1, snare: 1, hat: 2, open: 2, crash: 2, honk: 0, clap: 1, bell: 2, shake: 2 },
  4: { kick: 0, snare: 1, tom: 1, hat: 2, open: 3, crash: 3, honk: 0, clap: 1, bell: 2, shake: 3 },
  5: { kick: 0, tom: 1, snare: 2, hat: 3, open: 4, crash: 4, honk: 0, clap: 1, bell: 2, shake: 3 },
};
/** Sounds an easier drum chart keeps. */
const EASY_DRUMS: Record<Lanes, Set<Drum>> = {
  3: new Set(['kick', 'snare', 'crash', 'tom', 'honk', 'clap', 'bell']),
  4: new Set(['kick', 'snare', 'crash', 'tom', 'hat', 'open', 'honk', 'clap', 'bell', 'shake']),
  5: new Set(DRUM_PRIORITY),
};
const MIN_GAP: Record<Lanes, number> = { 3: 0.34, 4: 0.19, 5: 0.095 };

const chartCache = new Map<string, ChartNote[]>();

/** The beatmap for one part at one difficulty. Deterministic: every device builds the same one. */
export function chartFor(songId: string, part: PartId, lanes: Lanes): ChartNote[] {
  const key = `${songId}|${part}|${lanes}`;
  const hit = chartCache.get(key);
  if (hit) return hit;
  const song = songById(songId)!;
  const spb = song.spb;
  let notes = song.parts[part].map((n) => ({ ...n, k: n.k?.filter((k) => EASY_DRUMS[lanes].has(k)) })).filter((n) => !n.k || n.k.length);
  // Thin out by difficulty: notes on the beat win, then the rest where they fit.
  const gap = MIN_GAP[lanes] / spb;
  const onBeat = (b: number) => Math.abs(b - Math.round(b)) < 1e-6;
  const order = [...notes.keys()].sort((a, b) => Number(onBeat(notes[b]!.b)) - Number(onBeat(notes[a]!.b)) || notes[a]!.b - notes[b]!.b);
  const kept: number[] = [];
  for (const i of order) {
    const b = notes[i]!.b;
    if (kept.every((j) => Math.abs(notes[j]!.b - b) >= gap - 1e-6)) kept.push(i);
  }
  notes = kept.sort((a, b) => a - b).map((i) => notes[i]!);
  const out: ChartNote[] = [];
  const window = song.beatsPerBar * 2;
  for (const n of notes) {
    let l: number;
    if (n.k) {
      const main = DRUM_PRIORITY.find((d) => n.k!.includes(d))!;
      l = DRUM_LANE[lanes][main] ?? 0;
    } else {
      const near = notes.filter((m) => !m.k && Math.abs(m.b - n.b) <= window);
      const lo = Math.min(...near.map((m) => m.lp));
      const hi = Math.max(...near.map((m) => m.lp));
      l = hi === lo ? Math.floor(lanes / 2) : Math.round(((n.lp - lo) / (hi - lo)) * (lanes - 1));
    }
    const sec = n.d * spb;
    out.push({ i: out.length, t: n.b * spb, h: !n.k && n.d >= 1 && sec >= 0.45 ? sec * 0.85 : 0, d: n.d, l, p: n.p, ...(n.k ? { k: n.k } : {}) });
  }
  chartCache.set(key, out);
  return out;
}

// ------------------------------------------------------------------ judging and scoring

/** Timing windows (s): perfect, great, ok. */
export const WINDOWS = [0.05, 0.095, 0.15] as const;
/** Judgements: 0 miss, 1 ok, 2 great, 3 perfect. */
export type Judge = 0 | 1 | 2 | 3;
export const JUDGE_WORDS = ['Miss', 'OK', 'Great', 'Perfect'] as const;

export function judgeOffset(off: number): Judge {
  const a = Math.abs(off);
  return a <= WINDOWS[0] ? 3 : a <= WINDOWS[1] ? 2 : a <= WINDOWS[2] ? 1 : 0;
}

export const HEALTH_MAX = 100;
const HEALTH_START = 70;
const DIFF_MULT: Record<Lanes, number> = { 3: 1, 4: 1.3, 5: 1.6 };

/** A player's running performance. Phones run it for instant feedback; the server keeps the official one. */
export class Perf {
  score = 0;
  combo = 0;
  best = 0;
  health = HEALTH_START;
  out = false;
  /** Count per judgement. */
  counts = [0, 0, 0, 0];
  judged = 0;
  constructor(readonly lanes: Lanes, readonly total: number) {}

  /** Combo multiplier ×1–×4; the steps scale with the chart so every part ramps up alike. */
  get mult(): number {
    return Math.min(4, 1 + Math.floor(this.combo / Math.max(4, Math.round(this.total / 16))));
  }

  /** Accuracy 0–1 over the notes judged so far. */
  get accuracy(): number {
    const w = this.counts[1]! * 0.5 + this.counts[2]! * 0.8 + this.counts[3]!;
    return this.judged ? w / this.judged : 0;
  }

  /** Apply one note's judgement (and how much of its hold was kept). Returns the points won. */
  apply(j: Judge, hold = 0, holdBeats = 0): number {
    if (this.out) return 0;
    this.judged++;
    this.counts[j]!++;
    let pts = 0;
    if (j === 0) {
      this.combo = 0;
      this.health = Math.max(0, this.health - (this.lanes === 5 ? 7 : 9));
      if (this.health <= 0) this.out = true;
    } else {
      this.combo++;
      this.best = Math.max(this.best, this.combo);
      this.health = Math.min(HEALTH_MAX, this.health + (j === 3 ? 3 : j === 2 ? 2 : 1));
      // Normalised by note count: a perfect run is worth about the same on any part.
      pts = Math.round((([0, 50, 80, 100][j]! + hold * Math.min(4, holdBeats) * 25) * this.mult * DIFF_MULT[this.lanes] * 30) / Math.max(40, this.total));
    }
    this.score += pts;
    return pts;
  }
}

// ------------------------------------------------------------------ bots

/** A small seeded RNG so a bot's whole performance is the same on every device. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A bot's judgements and timing offsets (ms) for every note, decided up front. */
export function botPlay(chart: ChartNote[], skill: number, seed: number): { j: Judge[]; o: number[] } {
  const r = rng(seed);
  const j: Judge[] = [];
  const o: number[] = [];
  let slump = 0;
  for (let i = 0; i < chart.length; i++) {
    // Dense runs are harder; everyone has a bad patch now and then.
    const dense = i > 0 && chart[i]!.t - chart[i - 1]!.t < 0.16 ? 0.12 : 0;
    if (slump > 0) slump--;
    else if (r() < 0.012 * (1.4 - skill)) slump = 4 + Math.floor(r() * 8);
    const miss = (1 - skill) * 0.32 + dense + (slump ? 0.45 : 0);
    if (r() < miss) { j.push(0); o.push(0); continue; }
    const spread = 18 + (1 - skill) * 110;
    const off = Math.round((r() + r() + r() - 1.5) * spread);
    o.push(off);
    j.push(judgeOffset(off / 1000) || 1);
  }
  return { j, o };
}
