/** What people set once and expect to stay: how the mouse feels, how wide they see, how loud it is. */
export interface Settings { look: number; aim: number; scope: number; fov: number; volume: number; guns: number; steps: number; motors: number; nature: number; cues: number; shake: number; invert: boolean; hold: boolean; raw: boolean }
const START: Settings = { look: 1, aim: 1, scope: 1, fov: 92, volume: 0.8, guns: 1, steps: 1, motors: 1, nature: 1, cues: 1, shake: 1, invert: false, hold: true, raw: true };
const read = (): Settings => {
  try {
    const raw = JSON.parse(localStorage.getItem('wf:set') ?? '{}') as Record<string, unknown>, out = { ...START } as unknown as Record<string, unknown>;
    for (const k of Object.keys(START)) if (typeof raw[k] === typeof out[k] && raw[k] === raw[k]) out[k] = raw[k];
    return out as unknown as Settings;
  } catch { return { ...START }; }
};
export const settings: Settings = read();
const heard: Array<() => void> = [];
export const onSettings = (f: () => void): void => { heard.push(f); f(); };
export const save = () => { localStorage.setItem('wf:set', JSON.stringify(settings)); for (const f of heard) f(); };
type Slide = [Exclude<keyof Settings, 'invert' | 'hold' | 'raw'>, string, number, number, number, (v: number) => string];
const SLIDES: Slide[] = [
  ['look', 'Look speed', 0.2, 3, 0.05, (v) => v.toFixed(2)], ['aim', 'Aiming speed', 0.2, 2, 0.05, (v) => v.toFixed(2)], ['scope', 'Scope speed', 0.2, 2, 0.05, (v) => v.toFixed(2)],
  ['fov', 'Field of view', 75, 115, 1, (v) => `${v}°`], ['shake', 'Camera shake', 0, 1, 0.1, (v) => `${Math.round(v * 100)}%`], ['volume', 'Volume', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
  ...([['guns', 'Guns and blasts'], ['steps', 'Steps and building'], ['motors', 'Vehicles'], ['nature', 'Wind, animals and trains'], ['cues', 'Hits and alerts']] as const).map(([k, name]) => [k, name, 0, 1.5, 0.05, (v: number) => `${Math.round(v * 100)}%`] as Slide),
];
/** The controls themselves, for the dock and the pause panel. `hear` plays a sample when a level is let go of. */
export function settingsForm(hear: (k: string) => void): HTMLElement {
  const f = document.createElement('form');
  f.className = 'wf-set';
  f.onsubmit = (e) => e.preventDefault();
  f.innerHTML = SLIDES.map(([k, name, lo, hi, step]) => `<label><span>${name}</span><output></output><input type="range" name="${k}" min="${lo}" max="${hi}" step="${step}"></label>`).join('')
    + '<label class="tick"><input type="checkbox" name="hold"><span>Hold the button to aim</span></label><label class="tick"><input type="checkbox" name="raw"><span>Ignore the computer\'s own mouse speed-up</span></label><label class="tick"><input type="checkbox" name="invert"><span>Flip up and down</span></label><button type="button" class="wf-btn" data-reset>Put everything back</button>';
  const show = () => {
    for (const [k, , , , , say] of SLIDES) { const i = f.elements.namedItem(k) as HTMLInputElement; i.value = String(settings[k]); i.parentElement!.querySelector('output')!.textContent = say(settings[k]); i.style.setProperty('--v', String((settings[k] - Number(i.min)) / (Number(i.max) - Number(i.min)))); }
    for (const k of ['hold', 'invert', 'raw'] as const) (f.elements.namedItem(k) as HTMLInputElement).checked = settings[k];
  };
  f.oninput = (e) => { const i = e.target as HTMLInputElement; if (i.type === 'checkbox') settings[i.name as 'hold'] = i.checked; else settings[i.name as 'look'] = Number(i.value); save(); show(); };
  f.querySelector<HTMLButtonElement>('[data-reset]')!.onclick = () => { Object.assign(settings, START); save(); show(); };
  f.onchange = (e) => hear((e.target as HTMLInputElement).name);
  show();
  // Speeds also change from the keyboard; a form that is gone is let go of.
  f.addEventListener('renew', show);
  const w = new WeakRef(f);
  heard.push(() => w.deref()?.dispatchEvent(new Event('renew')));
  return f;
}
