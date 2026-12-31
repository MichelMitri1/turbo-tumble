/** Menus and the in-game overlay. Enamel station signs: cream, oxblood and iron green, set in Cabin. */
import type { Quality } from './render/gfx';
import { CAST, type PersonId } from './render/person';
import type { Mode, PlaceId } from './session';

export interface Settings {
  place: PlaceId;
  mode: Mode;
  hour: 'evening' | 'night';
  people: number;
  quality: Quality;
  blood: 'off' | 'reduced' | 'standard';
  volume: number;
  voices: number;
  ambience: number;
  sens: number;
  fov: number;
  sway: boolean;
  hints: boolean;
}
export const DEFAULTS: Settings = { place: 'hall', mode: 'free', hour: 'evening', people: 1, quality: 'medium', blood: 'standard', volume: 0.8, voices: 0.7, ambience: 0.7, sens: 1, fov: 72, sway: true, hints: true };

const S = (d: string): string => `<svg viewBox="0 0 32 32" aria-hidden="true">${d}</svg>`;
export const ICONS: Record<string, string> = {
  hand: S('<path d="M10 17V8.5a1.8 1.8 0 0 1 3.6 0V14V6.6a1.8 1.8 0 0 1 3.6 0V14V7.6a1.8 1.8 0 0 1 3.6 0V15v-4.4a1.7 1.7 0 0 1 3.4 0V19c0 5-3 8-7.4 8-3.700 0-5.500-1.600-7.200-4.600L6.300 17.600c-.9-1.700 1.300-3 2.500-1.700z"/>'),
  pistol: S('<path d="M4 9h22.500l1 2v3.500H16.500l-1 2.500h-4l-2.200 7.500H4.800L7 15H4z"/>'),
  heavy: S('<path d="M3 8h25l1 2v5H18l-1.500 3.500h-4.500L9.700 25.500H4.300L6.600 15H3zM20 6.500h3V8h-3z"/>'),
  shotgun: S('<path d="M2 11.500h28V14H18v2.600h-7.400L4.500 22H2z"/><path d="M19.500 15.200h7v2.200h-7z"/>'),
  rifle: S('<path d="M1.500 13 8 11.500h13V10h1.500v1.500H30.500v1.800H22V15h-4.500l1.800 7h-3.400L14 16h-2l-1.500 4H8l1-4.300L1.500 18z"/>'),
  long: S('<path d="M1.500 15 8 13.500h22.500V15H20v1.800h-6.500L12 20H9.500l.6-3.200L1.500 19.500z"/><path d="M10.500 9.500h9V12h-9zM12 12h1.500v1.500H12zm4.500 0H18v1.500h-1.500z"/>'),
  knife: S('<path d="M27.500 4.500c.6 6-4.300 11.500-10.500 14.500l-3-3zM12.800 17.200l2.500 2.500-1.300 1.300-.8-.4-5.400 6-3-3 6-5.400-.4-.8z"/>'),
  grenade: S('<path d="M12.500 5h6v3h-6zM19.500 5.500l5 2.500v7h-1.700V9.500L19 8.400zM15.500 9.500c4.700 0 7.500 3.700 7.500 8.700s-3 8.800-7.500 8.800S8 23.200 8 18.200s2.800-8.700 7.500-8.700z"/>'),
  aid: S('<path d="M5 9h22v16H5zM12 5.500h8V9h-2V7.500h-4V9h-2z"/><path class="cut" d="M14.500 12.500h3V15.500h3v3h-3v3h-3v-3h-3v-3h3z"/>'),
  place: S('<path d="M16 4.500a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM11.500 12h9l1 7.500h-2.500L18.300 25h-4.600L13 19.500h-2.500z"/><path d="M7 26.500h18V28H7z"/>'),
};
export const PLACES: { id: PlaceId; name: string; line: string }[] = [
  { id: 'hall', name: 'Pump Hall', line: 'Tiled floor, gallery stairs, late sun' },
  { id: 'yard', name: 'Goods Yard', line: 'Cobbles, ramp, steps and loading dock' },
];
const PROPS: [string, string][] = [['crate', 'Crate'], ['box', 'Small box'], ['drum', 'Steel drum'], ['pallet', 'Pallet'], ['sack', 'Sack'], ['chair', 'Chair'], ['stool', 'Stool'], ['bucket', 'Bucket'], ['bottle', 'Gas bottle'], ['plank', 'Plank']];
const KEYS: [string, string][] = [
  ['W A S D', 'Move'], ['Shift', 'Run'], ['C or Ctrl', 'Crouch'], ['Space', 'Jump'], ['1 – 9, 0, wheel', 'Choose what is in hand'], ['Left button', 'Use it'], ['Right button', 'Aim, or push someone away'], ['R', 'Reload'],
  ['Q', 'Pick a person or thing to place'], ['T', 'Slow motion'], ['F', 'Freeze time'], ['X', 'Clean up'], ['N', 'Another person'], ['Backspace', 'Send home whoever you look at'], ['L', 'Start the scene over'], ['V', 'Free camera'], ['H', 'Hide the overlay'], ['Esc', 'Pause'],
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
type Screen = 'main' | 'settings' | 'keys' | 'pause' | 'over' | null;

export class Ui {
  readonly root = el('div', 'bw');
  private menu = el('main', 'bw-menu');
  private load = el('div', 'bw-load', '<div><b>Bloodwork</b><span></span><i><u></u></i></div>');
  private hud = el('div', 'bw-hud');
  private dot = el('div', 'bw-dot');
  private who = el('div', 'bw-who');
  private bar = el('div', 'bw-bar');
  private ammo = el('div', 'bw-ammo');
  private toastE = el('div', 'bw-toast');
  private state = el('div', 'bw-state');
  private hint = el('div', 'bw-hint');
  private wave = el('div', 'bw-wave');
  private scope = el('div', 'bw-scope');
  private wheel = el('div', 'bw-pick');
  private fps = el('div', 'bw-fps');
  private slots: HTMLElement[] = [];
  private barT = 0;
  private toastT = 0;
  private cache = new Map<HTMLElement, string>();
  screen: Screen = 'main';
  private back: Screen = 'main';
  onStart: () => void = () => undefined;
  onResume: () => void = () => undefined;
  onLeave: () => void = () => undefined;
  onReset: () => void = () => undefined;
  onSetting: (k: keyof Settings) => void = () => undefined;
  onPick: (k: { person?: PersonId; prop?: string }) => void = () => undefined;
  onClick: () => void = () => undefined;
  hidden = false;

  constructor(readonly s: Settings, tools: { icon: string; name: string }[]) {
    this.hud.append(this.dot, this.who, this.bar, this.ammo, this.state, this.wave, this.hint, this.fps);
    tools.forEach((t, i) => {
      const b = el('span', '', `${ICONS[t.icon]}<kbd>${(i + 1) % 10}</kbd>`);
      b.title = t.name;
      this.slots.push(b);
      this.bar.append(b);
    });
    this.wheel.innerHTML = `<div class="plate"><h2>Place</h2><h3>People</h3><div class="grid">${CAST.map((c) => `<button data-p="${c.id}">${c.name}</button>`).join('')}</div><h3>Things</h3><div class="grid">${PROPS.map(([k, n]) => `<button data-o="${k}">${n}</button>`).join('')}</div></div>`;
    this.wheel.hidden = true;
    this.wheel.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b) this.onPick(b.dataset.p ? { person: b.dataset.p as PersonId } : { prop: b.dataset.o! });
    });
    this.root.append(this.scope, this.hud, this.toastE, this.wheel, this.menu, this.load);
    document.body.append(this.root);
    this.toastE.setAttribute('role', 'status');
    this.menu.addEventListener('click', (e) => this.click((e.target as HTMLElement).closest('[data-do],[data-set]')));
    this.menu.addEventListener('input', (e) => {
      const i = e.target as HTMLInputElement, k = i.dataset.range as keyof Settings;
      if (!k) return;
      (this.s as unknown as Record<string, unknown>)[k] = Number(i.value);
      i.nextElementSibling!.textContent = this.shown(k);
      this.save(k);
    });
    this.hud.hidden = true;
    this.scope.hidden = true;
  }
  private save(k: keyof Settings): void {
    try {
      localStorage.setItem('bloodwork-settings', JSON.stringify(this.s));
    } catch {
      /* private window */
    }
    this.onSetting(k);
  }
  static read(): Settings {
    try {
      const o = JSON.parse(localStorage.getItem('bloodwork-settings') ?? '{}') as Partial<Settings>, s = { ...DEFAULTS };
      for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) if (typeof o[k] === typeof DEFAULTS[k]) (s as Record<string, unknown>)[k] = o[k];
      if (!PLACES.some((p) => p.id === s.place)) s.place = 'hall';
      return s;
    } catch {
      return { ...DEFAULTS };
    }
  }
  private shown(k: keyof Settings): string {
    const v = this.s[k] as number;
    return k === 'fov' ? `${v}°` : k === 'sens' ? `${v.toFixed(2)}×` : k === 'people' ? String(v) : `${Math.round(v * 100)} %`;
  }
  private click(b: Element | null): void {
    if (!(b instanceof HTMLElement)) return;
    this.onClick();
    if (b.dataset.set) {
      const [k, v] = b.dataset.set.split(':') as [keyof Settings, string];
      (this.s as unknown as Record<string, unknown>)[k] = v === 'true' ? true : v === 'false' ? false : v;
      this.save(k);
      const at = b.dataset.set;
      this.draw();
      this.menu.querySelector<HTMLElement>(`[data-set="${at}"]`)?.focus();
      return;
    }
    const d = b.dataset.do;
    if (d === 'start') this.onStart();
    else if (d === 'resume') this.onResume();
    else if (d === 'reset') this.onReset();
    else if (d === 'leave') this.onLeave();
    else if (d === 'settings' || d === 'keys') this.show(d);
    else if (d === 'back') this.show(this.back);
  }
  private pick(k: keyof Settings, o: [string, string, string?][]): string {
    return `<div class="seg" role="group">${o.map(([v, n, sub]) => `<button data-set="${k}:${v}" aria-pressed="${String(this.s[k]) === v}">${n}${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
  }
  private range(k: keyof Settings, label: string, min: number, max: number, step: number): string {
    return `<label class="row"><span>${label}</span><input type="range" data-range="${k}" min="${min}" max="${max}" step="${step}" value="${this.s[k]}"><output>${this.shown(k)}</output></label>`;
  }
  show(s: Screen): void {
    if ((s === 'settings' || s === 'keys') && this.screen !== 'settings' && this.screen !== 'keys') this.back = this.screen;
    this.screen = s;
    this.draw();
    this.menu.querySelector<HTMLElement>('.go')?.focus();
  }
  result = '';
  private draw(): void {
    const s = this.screen;
    this.menu.hidden = !s;
    this.menu.dataset.screen = s ?? '';
    if (!s) return;
    const head = '<header><p>Harrow Street Waterworks</p><h1>Bloodwork</h1></header>', done = '<button class="go" data-do="back">Done</button>';
    const more = '<button data-do="settings">Settings</button><button data-do="keys">Controls</button>';
    this.menu.innerHTML = `<section class="plate">${
      s === 'main'
        ? `${head}<h2>Where</h2>${this.pick('place', PLACES.map((p) => [p.id, p.name, p.line]))}<h2>What</h2>${this.pick('mode', [['free', 'Free play', 'Your scene, your pace'], ['night', 'Night shift', 'Hold out against the infected']])}${this.s.mode === 'free' ? `<h2>When</h2>${this.pick('hour', [['evening', 'Evening', 'Low sun'], ['night', 'After dark', 'Lamps and a moon']])}` + this.range('people', 'People to begin with', 0, 8, 1) : ''}<nav><button class="go" data-do="start">Open the gates</button>${more}<a href="/">Back to the arcade</a></nav>`
        : s === 'pause'
          ? `${head}<nav><button class="go" data-do="resume">Carry on</button><button data-do="reset">Start the scene over</button>${more}<button data-do="leave">Leave for the main menu</button></nav>`
          : s === 'over'
            ? `${head}<h2>Shift over</h2><p class="big">${this.result}</p><nav><button class="go" data-do="reset">Try again</button><button data-do="leave">Main menu</button></nav>`
            : s === 'keys'
              ? `<header><p>Bloodwork</p><h1>Controls</h1></header><dl>${KEYS.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl><nav>${done}</nav>`
              : `<header><p>Bloodwork</p><h1>Settings</h1></header><h2>Picture</h2>${this.pick('quality', [['low', 'Light'], ['medium', 'Balanced'], ['high', 'Full']])}${this.range('fov', 'Field of view', 60, 95, 1)}<div class="row"><span>Head movement</span>${this.pick('sway', [['true', 'On'], ['false', 'Off']])}</div><h2>Blood</h2>${this.pick('blood', [['off', 'None'], ['reduced', 'Reduced'], ['standard', 'Full']])}<h2>Sound</h2>${this.range('volume', 'Overall', 0, 1, 0.05)}${this.range('voices', 'Voices', 0, 1, 0.05)}${this.range('ambience', 'Background', 0, 1, 0.05)}<h2>Play</h2>${this.range('sens', 'Mouse speed', 0.2, 3, 0.05)}<div class="row"><span>Hints</span>${this.pick('hints', [['true', 'On'], ['false', 'Off']])}</div><nav>${done}</nav>`
    }</section>`;
  }

  loading(k: number | null, text = ''): void {
    this.load.classList.toggle('off', k === null);
    if (k === null) return;
    this.load.querySelector('span')!.textContent = text;
    this.load.querySelector<HTMLElement>('u')!.style.transform = `scaleX(${Math.min(1, k)})`;
  }
  playing(on: boolean): void {
    this.hud.hidden = !on || this.hidden;
    if (!on) this.scope.hidden = true;
  }
  get picking(): boolean {
    return !this.wheel.hidden;
  }
  openPick(on: boolean): void {
    this.wheel.hidden = !on;
    if (on) this.wheel.querySelector('button')!.focus();
  }
  toast(t: string, sec = 1.6): void {
    this.toastE.textContent = t;
    this.toastE.classList.add('on');
    this.toastT = sec;
  }
  select(i: number): void {
    this.slots.forEach((s, k) => s.classList.toggle('on', k === i));
    this.bar.classList.add('on');
    this.barT = 2.6;
  }
  private put(e: HTMLElement, t: string): void {
    if (this.cache.get(e) === t) return;
    this.cache.set(e, t);
    e.innerHTML = t;
  }
  update(dt: number, d: { name: string; ammo: string; hint: string; who: string; state: string; spread: number; scope: boolean; wave: string; hp: number | null; fps: string }): void {
    if ((this.barT -= dt) < 0) this.bar.classList.remove('on');
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) this.toastE.classList.remove('on');
    this.put(this.ammo, `<b>${d.ammo}</b><span>${d.name}</span>`);
    this.put(this.hint, this.s.hints ? d.hint : '');
    this.put(this.who, d.who);
    this.put(this.state, d.state);
    this.put(this.wave, d.wave ? `<span>${d.wave}</span><i><u style="transform:scaleX(${((d.hp ?? 100) / 100).toFixed(2)})"></u></i>` : '');
    this.put(this.fps, d.fps);
    this.scope.hidden = !d.scope;
    this.dot.style.setProperty('--r', `${(3 + d.spread * 26).toFixed(1)}px`);
    this.dot.hidden = d.scope;
  }
}
