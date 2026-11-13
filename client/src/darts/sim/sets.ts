/** The dart sets (data only — the server needs it too; the models are in render/dart.ts). */
export interface DartSet {
  id: string;
  name: string;
  /** Grams (heavier darts hold their line better, see humanThrow). */
  weight: number;
  barrel: 'straight' | 'torpedo' | 'bomb';
  barrelColor: string;
  accent: string;
  shaft: string;
  flight: [string, string];
  flightShape: 'standard' | 'slim' | 'kite';
  blurb: string;
}

export const DART_SETS: DartSet[] = [
  { id: 'nova', name: 'Nova 90%', weight: 22, barrel: 'straight', barrelColor: '#5d6168', accent: '#e7f53a', shaft: '#202226', flight: ['#121417', '#e7f53a'], flightShape: 'standard', blurb: 'Slim straight barrel, ring grip. The all-rounder.' },
  { id: 'comet', name: 'Comet 95%', weight: 24, barrel: 'torpedo', barrelColor: '#40444c', accent: '#3d8bff', shaft: '#3d8bff', flight: ['#0d2a5c', '#3d8bff'], flightShape: 'slim', blurb: 'Front-loaded torpedo: heavy, steady, pro choice.' },
  { id: 'ember', name: 'Ember 80%', weight: 18, barrel: 'bomb', barrelColor: '#7a6a5a', accent: '#ff5a3c', shaft: '#ff5a3c', flight: ['#2a0c06', '#ff5a3c'], flightShape: 'kite', blurb: 'Light bomb barrel — fast, but every flick shows.' },
  { id: 'onyx', name: 'Onyx 97%', weight: 26, barrel: 'straight', barrelColor: '#2a2c30', accent: '#d4b26a', shaft: '#111111', flight: ['#111111', '#d4b26a'], flightShape: 'standard', blurb: 'Heavy black tungsten. Hard to throw badly.' },
];
export const DART_BY_ID = Object.fromEntries(DART_SETS.map((d) => [d.id, d])) as Record<string, DartSet>;

