/** Player settings, kept in localStorage. */
export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export interface QualityPreset {
  /** Upper bound for the device pixel ratio, and a scale on top of it. */
  maxRatio: number;
  scale: number;
  shadow: number;
  shadowRange: number;
  /** Multiplies the distances at which cars and trees drop detail. */
  lod: number;
  treeFar: number;
  grass: number;
  particles: number;
}

export const QUALITY: Record<Quality, QualityPreset> = {
  low: { maxRatio: 1, scale: 0.75, shadow: 1024, shadowRange: 38, lod: 0.55, treeFar: 550, grass: 0, particles: 160 },
  medium: { maxRatio: 1, scale: 1, shadow: 2048, shadowRange: 48, lod: 0.8, treeFar: 900, grass: 0.5, particles: 360 },
  high: { maxRatio: 1.5, scale: 1, shadow: 2048, shadowRange: 52, lod: 1, treeFar: 1300, grass: 1, particles: 600 },
  ultra: { maxRatio: 2, scale: 1, shadow: 4096, shadowRange: 70, lod: 1.6, treeFar: 1800, grass: 1.4, particles: 900 },
};

export interface Settings {
  quality: Quality;
  /** Lower the resolution by itself when the frame rate drops. */
  autoScale: boolean;
  mph: boolean;
  master: number;
  engine: number;
  effects: number;
  ambience: number;
  fov: number;
  shake: boolean;
  abs: boolean;
  tcs: boolean;
  esc: boolean;
  steerAssist: boolean;
  autoGearbox: boolean;
  name: string;
  // Last choices in the menu.
  mode: string;
  map: string;
  circuit: string;
  car: string;
  paint: string;
  car2: string;
  sky: string;
  version: number;
  traffic: number;
  laps: number;
  rivals: number;
  level: number;
  /** Back on the road also means repaired: in races and time trials, and in free drive. */
  repairs: boolean;
  freeRepairs: boolean;
  bests: Record<string, { time: number; car: string }>;
}

export const DEFAULTS: Settings = {
  quality: 'high',
  autoScale: true,
  mph: false,
  master: 0.8,
  engine: 0.8,
  effects: 0.9,
  ambience: 0.6,
  fov: 58,
  shake: true,
  abs: true,
  tcs: true,
  esc: true,
  steerAssist: true,
  autoGearbox: true,
  name: '',
  mode: 'free',
  map: 'proving',
  circuit: 'handling',
  car: 'sf90',
  paint: '',
  car2: 'kestrel',
  sky: 'auto',
  traffic: 6,
  laps: 3,
  rivals: 5,
  level: 1,
  repairs: false,
  freeRepairs: true,
  bests: {},
  version: 2,
};

const KEY = 'crumple-zone-settings';

export function loadSettings(): Settings {
  try {
    const old = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    // Every map has a light of its own since version 2; before, all of them were seen by day.
    if ((old.version ?? 1) < 2) delete old.sky;
    return { ...DEFAULTS, ...old, version: 2 };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private windows may refuse storage: settings then last for the visit.
  }
}
