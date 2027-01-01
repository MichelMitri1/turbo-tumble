/** Menu, pause, settings, results, lobby and error screens. Pure DOM: the game acts on callbacks. */
import { CIRCUITS, type CircuitDef } from '../race/circuits';
import { fmtTime } from '../race/rules';
import { CARS, GROUPS, carById, groupOf, torqueAt, type CarSpec, type Group } from '../sim/specs';
import { catmull } from '../world/mapgen';
import { LIGHTS } from '../render/stage';
import { MAPS } from '../world/maps';
import { Input, type Device } from '../input';
import { LEVELS, type LobbyState, type ResultRow } from '../net/protocol';
import { QUALITY, type Quality, type Settings } from '../settings';
import { esc } from './hud';

export type Mode = 'free' | 'race' | 'trial' | 'split' | 'online';
const MODES: [Mode, string, string][] = [
  ['free', 'Free drive', 'Any map, traffic, crash tests, no rules.'],
  ['race', 'Circuit race', 'A grid of AI drivers over a set number of laps.'],
  ['trial', 'Time trial', 'You against your best lap.'],
  ['split', 'Split screen', 'Two players on one screen, each with their own device.'],
  ['online', 'Online', 'Private rooms for up to eight, joined by code.'],
];

export interface Host {
  settings: Settings;
  input: Input;
  save(): void;
  applySettings(): void;
  preview(car: string, paint: string): void;
  start(mode: Mode): void;
  resume(): void;
  restart(): void;
  quit(): void;
  /** Pause-menu actions: repair, spawn, park, traffic+, traffic-, and so on. */
  act(what: string, arg?: string): void;
  pads: Device[];
  // Online.
  createRoom(): void;
  joinRoom(code: string): void;
  leaveRoom(): void;
  lobbySet(p: Record<string, unknown>): void;
  lobbySettings(p: Record<string, unknown>): void;
  lobbyStart(): void;
  lobbyBack(): void;
}

const outline = (pts: [number, number][][], closed: boolean[], cls = ''): string => {
  const lines = pts.map((p, i) => catmull(p, closed[i]!, 12));
  const all = lines.flat();
  const xs = all.map((p) => p[0]),
    zs = all.map((p) => p[1]);
  const x0 = Math.min(...xs),
    z0 = Math.min(...zs);
  const w = Math.max(...xs) - x0,
    h = Math.max(...zs) - z0;
  const k = 100 / Math.max(w, h);
  const d = lines.map((l, i) => `M${l.map(([x, z]) => `${((x - x0) * k + (100 - w * k) / 2).toFixed(1)} ${((z - z0) * k + (100 - h * k) / 2).toFixed(1)}`).join('L')}${closed[i] ? 'Z' : ''}`).join('');
  return `<svg class="shape ${cls}" viewBox="-6 -6 112 112" aria-hidden="true"><path d="${d}"/></svg>`;
};
const mapShape = new Map(MAPS.map((m) => [m.id, outline(m.roads.map((r) => r.pts), m.roads.map((r) => !!r.closed))]));
const circuitShape = new Map(
  CIRCUITS.map((c) => {
    const r = MAPS.find((m) => m.id === c.map)!.roads[c.road]!;
    return [c.id, outline([r.pts], [true], 'solid')];
  }),
);

/** Photograph of a place with its road plan in the corner. */
const scene = (id: string, plan: string): string => `<span class="scene"><img src="/assets/crumple/places/${id}.webp" alt="" width="480" height="270" decoding="async"/>${plan}</span>`;

const power = (c: CarSpec): number => {
  let best = 0;
  for (let rpm = 1000; rpm <= c.engine.redline; rpm += 50) best = Math.max(best, torqueAt(c.engine, rpm) * rpm * 0.10472);
  return Math.round(best / 745.7);
};
const POWER = new Map(CARS.map((c) => [c.id, power(c)]));
const DRIVE = { fwd: 'Front-wheel drive', rwd: 'Rear-wheel drive', awd: 'All-wheel drive' };

export class Screens {
  readonly root: HTMLElement;
  private readonly h: Host;
  mode: Mode;
  open: 'menu' | 'pause' | 'settings' | 'help' | 'garage' | 'results' | 'lobby' | 'error' | 'loading' | 'none' = 'none';
  private under: Screens['open'] = 'none';
  /** Split screen: who holds which device. */
  seats: [Device | null, Device | null] = [null, null];
  private carFor = 0;
  /** Which cars the garage shows. */
  private shelf: Group | 'all' = 'all';
  joinCode = '';
  netNote = '';
  busy = false;
  lobby: LobbyState | null = null;
  me = '';
  private pauseInfo: { free: boolean; repairs: boolean; out: boolean; online: boolean; host: boolean; trial: boolean; v: { abs: boolean; tcs: boolean; esc: boolean; auto: boolean }; traffic: number; car: string; paint: string } | null = null;
  private results: { rows: ResultRow[]; title: string; online: boolean; host: boolean; me: number[] } | null = null;
  private err: { title: string; text: string; retry: (() => void) | null } = { title: '', text: '', retry: null };

  constructor(parent: HTMLElement, h: Host) {
    this.h = h;
    this.root = document.createElement('div');
    this.root.className = 'scr';
    parent.appendChild(this.root);
    this.mode = (MODES.some((m) => m[0] === h.settings.mode) ? h.settings.mode : 'free') as Mode;
    this.root.addEventListener('click', (e) => this.click(e));
    this.root.addEventListener('input', (e) => this.changed(e));
    this.root.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.joinCode.length === 4) h.joinRoom(this.joinCode);
    });
  }

  show(s: Screens['open']): void {
    this.open = s;
    this.render();
  }
  hide(): void {
    this.show('none');
  }

  // ---------------------------------------------------------------- data in
  pause(info: NonNullable<Screens['pauseInfo']>): void {
    this.pauseInfo = info;
    this.show('pause');
  }
  finish(rows: ResultRow[], title: string, me: number[], online = false, host = false): void {
    this.results = { rows, title, online, host, me };
    this.show('results');
  }
  fail(title: string, text: string, retry: (() => void) | null = null): void {
    this.err = { title, text, retry };
    this.show('error');
  }
  loading(text: string, share: number): void {
    if (this.open !== 'loading') {
      this.open = 'loading';
      this.root.innerHTML = `<div class="scr-load" role="status"><h2>Crumple Zone</h2><p></p><div class="ruler"><i></i></div></div>`;
      this.root.className = 'scr on load';
    }
    this.root.querySelector('p')!.textContent = text;
    (this.root.querySelector('.ruler i') as HTMLElement).style.width = `${Math.round(share * 100)}%`;
  }
  setLobby(l: LobbyState | null, me: string): void {
    this.lobby = l;
    this.me = me;
    if (this.open === 'lobby') this.render();
  }

  // ---------------------------------------------------------------- render
  render(): void {
    const keep = document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement) ? document.activeElement.dataset.k : undefined;
    const scroll = this.root.querySelector('.panel')?.scrollTop ?? 0;
    this.root.className = `scr ${this.open === 'none' ? '' : 'on'} ${this.open}`;
    const f: Partial<Record<Screens['open'], () => string>> = { menu: () => this.menu(), pause: () => this.pauseHtml(), settings: () => this.settingsHtml(), help: () => this.help(), garage: () => this.garage(), results: () => this.resultsHtml(), lobby: () => this.lobbyHtml(), error: () => this.errorHtml() };
    this.root.innerHTML = f[this.open]?.() ?? '';
    const p = this.root.querySelector('.panel');
    if (p) p.scrollTop = scroll;
    if (keep) this.root.querySelector<HTMLElement>(`[data-k="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true });
    if (this.open === 'menu' || this.open === 'lobby') this.sendPreview();
  }

  private sendPreview(): void {
    const s = this.h.settings;
    if (this.open === 'lobby') {
      const p = this.lobby?.players.find((q) => q.key === this.me);
      if (p) this.h.preview(p.car, p.paint);
      return;
    }
    const second = this.mode === 'split' && this.carFor === 1;
    const c = carById(second ? s.car2 : s.car);
    this.h.preview(c.id, second ? c.paints[1 % c.paints.length]! : s.paint && c.paints.includes(s.paint) ? s.paint : c.paints[0]!);
  }

  private b(act: string, label: string, o: { cls?: string; on?: boolean; off?: boolean; arg?: string; title?: string } = {}): string {
    return `<button type="button" data-act="${act}" ${o.arg !== undefined ? `data-arg="${esc(o.arg)}"` : ''} data-k="${act}:${esc(o.arg ?? '')}" class="${o.cls ?? ''} ${o.on ? 'on' : ''}" ${o.on !== undefined ? `aria-pressed="${o.on}"` : ''} ${o.off ? 'disabled' : ''} ${o.title ? `aria-label="${esc(o.title)}"` : ''}>${label}</button>`;
  }
  private step(name: string, label: string, v: number | string): string {
    return `<div class="step"><span>${label}</span><div>${this.b('step', '−', { arg: `${name}-`, title: `${label}: less` })}<b>${v}</b>${this.b('step', '+', { arg: `${name}+`, title: `${label}: more` })}</div></div>`;
  }
  private seg(name: string, label: string, opts: [string, string][], cur: string): string {
    return `<div class="step"><span>${label}</span><div class="seg">${opts.map(([v, t]) => this.b('seg', t, { arg: `${name}=${v}`, on: v === cur })).join('')}</div></div>`;
  }
  /** Whether R repairs. `free`: free drive has a choice of its own. */
  private mending(name: string, on: boolean, free = false): string {
    const what = free ? (on ? 'R repairs the car on the spot.' : 'R puts the car back on the road, damage and all.') : on ? 'R puts a crashed car back on the road, repaired.' : 'R puts a crashed car back on the road, damage and all.';
    return `${this.seg(name, 'Repairs', [['0', 'Off'], ['1', 'On']], on ? '1' : '0')}<p class="hint">${what}</p>`;
  }
  private circuits(cur: string, act = 'circuit', off = false): string {
    const bests = this.h.settings.bests;
    const tile = (c: CircuitDef) =>
      `<button type="button" class="card ${c.id === cur ? 'on' : ''}" aria-pressed="${c.id === cur}" data-act="${act}" data-arg="${c.id}" data-k="${act}:${c.id}" ${off ? 'disabled' : ''}>${scene(c.id, circuitShape.get(c.id)!)}<b>${c.name}</b></button>`;
    const now = CIRCUITS.find((c) => c.id === cur) ?? CIRCUITS[0]!;
    const best = bests[now.id];
    return `<div class="cards">${CIRCUITS.map(tile).join('')}</div><p class="about">${now.blurb}${best ? ` <span class="best">Best lap ${fmtTime(best.time)}, ${carById(best.car).name}.</span>` : ''}</p>`;
  }

  private picker(id: string, paint: string, head = ''): string {
    const c = carById(id);
    return `<div class="picker">
      ${head}
      <div class="pick-name">${this.b('car', '‹', { arg: '-1', title: 'Previous car', cls: 'arrow' })}<div><b>${c.name}</b><small>${c.klass}</small></div>${this.b('car', '›', { arg: '1', title: 'Next car', cls: 'arrow' })}</div>
      ${this.b('garage', `All ${CARS.length} cars`, { cls: 'all' })}
      <dl><div><dt>Power</dt><dd>${POWER.get(c.id)} hp</dd></div><div><dt>Weight</dt><dd>${Math.round(c.mass)} kg</dd></div><div><dt>Drive</dt><dd>${DRIVE[c.drive]}</dd></div></dl>
      <p>${c.blurb}</p>
      <div class="dots" role="group" aria-label="Paint">${c.paints.map((p) => `<button type="button" class="dot ${p === paint ? 'on' : ''}" aria-pressed="${p === paint}" style="--c:${p}" data-act="paint" data-arg="${p}" data-k="paint:${p}" aria-label="Paint ${p}"></button>`).join('')}</div>
    </div>`;
  }

  /** The car this screen is choosing: ours, player 2's, or the one being driven. */
  private current(): string {
    const from = this.open === 'garage' ? this.under : this.open;
    if (from === 'pause') return this.pauseInfo!.car;
    if (from === 'lobby') return this.lobby?.players.find((p) => p.key === this.me)?.car ?? this.h.settings.car;
    return this.carFor && this.mode === 'split' ? this.h.settings.car2 : this.h.settings.car;
  }

  private garage(): string {
    const cur = this.current();
    const shelves = (Object.keys(GROUPS) as Group[]).filter((g) => this.shelf === 'all' || this.shelf === g);
    const tile = (c: CarSpec) => `<button type="button" class="tile ${c.id === cur ? 'on' : ''}" aria-pressed="${c.id === cur}" data-act="pick" data-arg="${c.id}" data-k="pick:${c.id}"><img src="/assets/crumple/thumbs/${c.id}.webp" alt="" width="320" height="180" loading="lazy" decoding="async"/><b>${c.name}</b><small>${POWER.get(c.id)} hp, ${Math.round(c.mass)} kg</small></button>`;
    return `<section class="dialog garage" role="dialog" aria-modal="true" aria-label="Choose a car"><header><h2>Choose a car</h2>${this.b('done', 'Close')}</header>
      <div class="modes" role="group" aria-label="Show">${this.b('shelf', 'All', { arg: 'all', on: this.shelf === 'all' })}${(Object.keys(GROUPS) as Group[]).map((g) => this.b('shelf', GROUPS[g], { arg: g, on: this.shelf === g })).join('')}</div>
      <div class="shelves">${shelves.map((g) => `${this.shelf === 'all' ? `<h3>${GROUPS[g]}</h3>` : ''}<div class="tiles">${CARS.filter((c) => groupOf(c) === g).map(tile).join('')}</div>`).join('')}</div></section>`;
  }

  /** Put a car in the hands of whoever is choosing. */
  private take(id: string): void {
    const s = this.h.settings;
    const c = carById(id);
    if (this.open === 'pause') return this.h.act('car', c.id);
    if (this.open !== 'lobby' && this.carFor && this.mode === 'split') s.car2 = c.id;
    else {
      s.car = c.id;
      s.paint = c.paints[0]!;
    }
    this.h.save();
    if (this.open === 'lobby') return this.h.lobbySet({ car: c.id, paint: c.paints[0] });
    this.render();
  }

  private menu(): string {
    const s = this.h.settings;
    const m = this.mode;
    let body = '';
    let go = '';
    if (m === 'free') {
      body = `<div class="cards">${MAPS.map((q) => `<button type="button" class="card ${q.id === s.map ? 'on' : ''}" aria-pressed="${q.id === s.map}" data-act="map" data-arg="${q.id}" data-k="map:${q.id}">${scene(q.id, mapShape.get(q.id)!)}<b>${q.name}</b></button>`).join('')}</div>
        <p class="about">${(MAPS.find((q) => q.id === s.map) ?? MAPS[0]!).blurb}</p>
        ${this.step('traffic', 'Traffic', s.traffic)}
        ${this.seg('sky', 'Light', LIGHTS, s.sky)}${this.mending('freeRepairs', s.freeRepairs, true)}`;
      go = this.b('go', 'Drive', { cls: 'go' });
    } else if (m === 'race') {
      body = `${this.circuits(s.circuit)}${this.step('laps', 'Laps', s.laps)}${this.step('rivals', 'Rivals', s.rivals)}${this.seg('level', 'Rivals drive', LEVELS.map((l, i) => [String(i), l]), String(s.level))}${this.mending('repairs', s.repairs)}`;
      go = this.b('go', 'Start race', { cls: 'go' });
    } else if (m === 'trial') {
      body = `${this.circuits(s.circuit)}<p class="hint">Laps count from the start line. Leaving the track or being put back voids the lap.</p>${this.mending('repairs', s.repairs)}`;
      go = this.b('go', 'Start time trial', { cls: 'go' });
    } else if (m === 'split') {
      const seat = (i: 0 | 1) => {
        const d = this.seats[i];
        const c = carById(i ? s.car2 : s.car);
        return `<div class="seat ${d ? 'on' : ''}"><b>Player ${i + 1}</b><span>${d ? Input.label(d) : 'Press Enter on the keyboard or A on a gamepad'}</span>${d ? this.b('unseat', 'Release', { arg: String(i) }) : ''}${this.b('carfor', c.name, { arg: String(i), on: this.carFor === i, title: `Choose car for player ${i + 1}` })}</div>`;
      };
      body = `<div class="seats">${seat(0)}${seat(1)}</div>${this.circuits(s.circuit)}${this.step('laps', 'Laps', s.laps)}${this.step('rivals', 'AI rivals', s.rivals)}${this.seg('level', 'Rivals drive', LEVELS.map((l, i) => [String(i), l]), String(s.level))}${this.mending('repairs', s.repairs)}`;
      const ready = this.seats[0] && this.seats[1];
      go = this.b('go', ready ? 'Start race' : 'Both players need a device', { cls: 'go', off: !ready });
    } else {
      body = `<label class="field">Your name<input data-in="name" data-k="name" maxlength="14" autocomplete="nickname" value="${esc(s.name)}" placeholder="Driver"/></label>
        ${this.b('create', 'Create a room', { cls: 'wide', off: this.busy })}
        <form class="join"><label class="field">Room code<input data-in="code" data-k="code" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false" value="${esc(this.joinCode)}" placeholder="ABCD"/></label>
        <button type="submit" data-k="join" ${this.busy || this.joinCode.length !== 4 ? 'disabled' : ''}>Join</button></form>
        <p class="hint ${this.netNote ? 'bad' : ''}" role="status">${this.netNote ? esc(this.netNote) : this.busy ? 'Connecting…' : 'Share the four-letter code and race together. The server runs the race.'}</p>`;
    }
    const second = m === 'split' && this.carFor === 1;
    const c = carById(second ? s.car2 : s.car);
    const paint = second ? c.paints[1 % c.paints.length]! : c.paints.includes(s.paint) ? s.paint : c.paints[0]!;
    return `<header class="top"><h1>Crumple<b>Zone</b></h1><nav>${this.b('help', 'Controls')}${this.b('settings', 'Settings')}<a href="/">Arcade</a></nav></header>
      <main class="panel"><div class="modes" role="tablist">${MODES.map(([k, t]) => `<button type="button" role="tab" aria-selected="${k === m}" class="${k === m ? 'on' : ''}" data-act="mode" data-arg="${k}" data-k="mode:${k}">${t}</button>`).join('')}</div>
      <p class="lead">${MODES.find((q) => q[0] === m)![2]}</p>${body}</main>
      <footer class="bar">${go}</footer>
      ${this.picker(c.id, paint, m === 'split' ? `<p class="who">Player ${this.carFor + 1}'s car</p>` : '')}`;
  }

  private lobbyHtml(): string {
    const l = this.lobby;
    if (!l) return '<main class="panel"><p class="lead">Connecting…</p></main>';
    const me = l.players.find((p) => p.key === this.me);
    const host = !!me?.host;
    const people = l.players.filter((p) => !p.ai);
    const waiting = people.filter((p) => !p.ready && !p.host && p.connected).length;
    const st = l.settings;
    return `<header class="top"><h1>Crumple<b>Zone</b></h1><nav>${this.b('settings', 'Settings')}${this.b('leave', 'Leave room')}</nav></header>
      <main class="panel"><div class="code"><span>Room code</span><b>${esc(l.code)}</b>${this.b('copy', 'Copy')}</div>
      <ul class="people">${l.players
        .map((p) => `<li class="${p.key === this.me ? 'me' : ''} ${p.connected ? '' : 'gone'}"><i style="background:${esc(p.paint)}"></i><span><b>${esc(p.name)}</b><small>${carById(p.car).name}</small></span><em class="${p.ready || p.host || p.ai ? 'ok' : ''}">${!p.connected ? 'Reconnecting' : p.ai ? 'AI' : p.host ? 'Host' : p.ready ? 'Ready' : 'Choosing'}</em></li>`)
        .join('')}</ul>
      <p class="hint">${people.length} of 8 players${l.phase === 'racing' || l.phase === 'loading' ? '. A race is under way.' : ''}</p>
      ${this.circuits(st.circuit, 'lcircuit', !host)}
      ${host ? `${this.step('l.laps', 'Laps', st.laps)}${this.step('l.ai', 'AI drivers', st.ai)}${this.seg('l.level', 'AI drive', LEVELS.map((t, i) => [String(i), t]), String(st.level))}${this.mending('l.repairs', st.repairs)}` : `<p class="hint">${st.laps} laps${st.ai ? `, ${st.ai} AI drivers (${LEVELS[st.level]!.toLowerCase()})` : ''}, repairs ${st.repairs ? 'on' : 'off'}. The host sets the race.</p>`}
      </main>
      <footer class="bar">${host ? this.b('lstart', waiting ? `Waiting for ${waiting} ${waiting === 1 ? 'player' : 'players'}` : 'Start race', { cls: 'go', off: waiting > 0 || l.phase !== 'lobby' }) : this.b('ready', me?.ready ? 'Ready. Tap to change' : 'Ready up', { cls: 'go', on: !!me?.ready })}</footer>
      ${me ? this.picker(me.car, me.paint) : ''}`;
  }

  private pauseHtml(): string {
    const p = this.pauseInfo!;
    const car = carById(p.car);
    const tog = (k: string, t: string, on: boolean) => this.b('do', `${t}: ${on ? 'on' : 'off'}`, { arg: k, on });
    return `<section class="dialog" role="dialog" aria-modal="true" aria-label="Paused"><h2>${p.online ? 'Menu' : 'Paused'}</h2>
      ${p.online ? '<p class="hint">The race goes on while this is open.</p>' : ''}
      <div class="col">${this.b('resume', p.online ? 'Back to the race' : 'Resume', { cls: 'go' })}
      ${p.free || (p.online && !p.host) ? '' : this.b('restart', p.trial ? 'Restart from the grid' : p.online ? 'Restart race for everyone' : 'Restart race')}
      ${p.free ? '' : this.b('do', p.repairs ? 'Repair and put me back on the road' : 'Put me back on the road', { arg: 'recover' })}
      ${p.free || p.trial || p.out ? '' : this.b('do', 'Give up this race', { arg: 'giveup' })}</div>
      ${
        p.free
          ? `<h3>Vehicle</h3><div class="row now"><img src="/assets/crumple/thumbs/${car.id}.webp" alt="" width="128" height="72"/><b>${car.name}</b>${this.b('garage', 'Change car')}</div>
        <div class="dots">${car.paints.map((c) => `<button type="button" class="dot ${c === p.paint ? 'on' : ''}" style="--c:${c}" data-act="do" data-arg="paint:${c}" data-k="do:paint:${c}" aria-label="Paint ${c}"></button>`).join('')}</div>
        <h3>World</h3><div class="row">${this.b('do', p.repairs ? 'Repair here' : 'Back on the road', { arg: 'repair' })}${this.b('do', 'Next spawn point', { arg: 'spawn' })}${this.b('do', 'Park a car ahead', { arg: 'park' })}${this.b('do', 'Add traffic', { arg: 'traffic+' })}${this.b('do', `Remove traffic (${p.traffic})`, { arg: 'traffic-', off: !p.traffic })}${this.b('do', `Repairs: ${p.repairs ? 'on' : 'off'}`, { arg: 'repairs', on: p.repairs })}</div>
        <div class="row">${LIGHTS.map(([k, t]) => this.b('do', t, { arg: `sky:${k}`, on: this.h.settings.sky === k })).join('')}</div>`
          : ''
      }
      <h3>Assists</h3><div class="row">${tog('abs', 'ABS', p.v.abs)}${tog('tcs', 'Traction control', p.v.tcs)}${tog('esc', 'Stability control', p.v.esc)}${this.b('do', `Gearbox: ${p.v.auto ? 'automatic' : 'manual'}`, { arg: 'gear', on: p.v.auto })}</div>
      <div class="row end">${this.b('settings', 'Settings')}${this.b('help', 'Controls')}${this.b('quit', p.online ? 'Leave room' : 'Quit to menu')}</div></section>`;
  }

  private settingsHtml(): string {
    const s = this.h.settings;
    const range = (k: keyof Settings, t: string, a: number, b: number, st: number, unit = '') => `<label class="range"><span>${t}</span><input type="range" data-in="${k}" data-k="${k}" min="${a}" max="${b}" step="${st}" value="${s[k] as number}"/><b>${unit === '%' ? Math.round((s[k] as number) * 100) : (s[k] as number)}${unit}</b></label>`;
    const tick = (k: keyof Settings, t: string) => `<label class="tick"><input type="checkbox" data-in="${k}" data-k="${k}" ${s[k] ? 'checked' : ''}/>${t}</label>`;
    return `<section class="dialog" role="dialog" aria-modal="true" aria-label="Settings"><h2>Settings</h2>
      <h3>Graphics</h3>${this.seg('quality', 'Quality', (Object.keys(QUALITY) as Quality[]).map((q) => [q, q[0]!.toUpperCase() + q.slice(1)]), s.quality)}
      ${tick('autoScale', 'Lower the resolution when the frame rate drops')}
      <h3>Camera and units</h3>${range('fov', 'Field of view', 48, 75, 1, '°')}${tick('shake', 'Camera moves with impacts')}${tick('mph', 'Speed in mph')}
      <h3>Sound</h3>${range('master', 'Overall', 0, 1, 0.05, '%')}${range('engine', 'Engine', 0, 1, 0.05, '%')}${range('effects', 'Tires and crashes', 0, 1, 0.05, '%')}${range('ambience', 'Wind and surroundings', 0, 1, 0.05, '%')}
      <h3>Assists for new cars</h3>${tick('abs', 'Anti-lock brakes')}${tick('tcs', 'Traction control')}${tick('esc', 'Stability control')}${tick('steerAssist', 'Counter-steer help')}${tick('autoGearbox', 'Automatic gearbox')}
      <div class="row end">${this.b('done', 'Done', { cls: 'go' })}</div></section>`;
  }

  private help(): string {
    const rows: [string, string, string][] = [
      ['Throttle, brake', 'W S or ↑ ↓', 'RT, LT'],
      ['Steer', 'A D or ← →', 'Left stick'],
      ['Handbrake', 'Space', 'A or B'],
      ['Reverse', 'Hold brake when stopped', 'Hold LT when stopped'],
      ['Shift (manual)', 'Q E', 'LB RB'],
      ['Back on the road (repaired, if repairs are on)', 'R', 'Y'],
      ['Back to spawn, next spawn', 'Shift+R, Backspace', ''],
      ['Camera, look back', 'C, V', 'View, left stick press'],
      ['Look around, zoom', 'Mouse drag, wheel', 'Right stick'],
      ['Lights, horn, engine', 'L, H, N', 'D-pad up'],
      ['Gearbox auto or manual', 'M', ''],
      ['Traction control, ABS', 'T, Y', ''],
      ['Park a car ahead (free drive)', 'P', ''],
      ['Slow motion', '[ and ]', ''],
      ['Freeze physics', 'J', ''],
      ['Beam view, diagnostics', 'B, F3', ''],
      ['Units', 'U', ''],
      ['Pause', 'Esc', 'Menu'],
    ];
    return `<section class="dialog" role="dialog" aria-modal="true" aria-label="Controls"><h2>Controls</h2><table><thead><tr><th></th><th>Keyboard</th><th>Gamepad</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table><div class="row end">${this.b('done', 'Done', { cls: 'go' })}</div></section>`;
  }

  private resultsHtml(): string {
    const r = this.results!;
    const lead = r.rows[0]?.finish ?? null;
    return `<section class="dialog results" role="dialog" aria-modal="true" aria-label="Results"><h2>${esc(r.title)}</h2>
      <table><thead><tr><th>Place</th><th>Driver</th><th>Car</th><th>Time</th><th>Best lap</th></tr></thead><tbody>${r.rows
        .map((p) => `<tr class="${r.me.includes(p.id) ? 'me' : ''}"><td>${p.dnf || p.finish === null ? '–' : p.place}</td><td><i style="background:${esc(p.paint)}"></i>${esc(p.name)}</td><td>${carById(p.car).name}</td><td>${p.dnf ? 'Did not finish' : p.finish === null ? 'Still racing' : p.place === 1 || lead === null ? fmtTime(p.finish ?? Infinity) : `+${((p.finish ?? 0) - lead).toFixed(3)}`}</td><td>${p.best === null ? '–' : fmtTime(p.best)}</td></tr>`)
        .join('')}</tbody></table>
      <div class="row end">${r.online ? `${this.b('leave', 'Leave room')}${r.host ? `${this.b('lback', 'Back to lobby')}${this.b('lstart', 'Race again', { cls: 'go' })}` : '<p class="hint">Waiting for the host to start the next race.</p>'}` : `${this.b('quit', 'Change setup')}${this.b('restart', 'Race again', { cls: 'go' })}`}</div></section>`;
  }

  private errorHtml(): string {
    return `<section class="dialog" role="alertdialog" aria-modal="true" aria-label="Problem"><h2>${esc(this.err.title)}</h2><p>${esc(this.err.text)}</p><div class="row end">${this.b('quit', 'Back to menu')}${this.err.retry ? this.b('retry', 'Try again', { cls: 'go' }) : ''}</div></section>`;
  }

  // ---------------------------------------------------------------- events
  private click(e: Event): void {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!t || (t as HTMLButtonElement).disabled) return;
    this.run(t.dataset.act!, t.dataset.arg ?? '');
  }

  private run(act: string, arg: string): void {
    const h = this.h,
      s = h.settings;
    const inLobby = this.open === 'lobby';
    const done = () => {
      h.save();
      this.render();
    };
    switch (act) {
      case 'mode':
        this.mode = arg as Mode;
        s.mode = arg;
        this.netNote = '';
        this.carFor = 0;
        return done();
      case 'map':
        s.map = arg;
        return done();
      case 'circuit':
        s.circuit = arg;
        return done();
      case 'lcircuit':
        return h.lobbySettings({ circuit: arg });
      case 'go':
        h.save();
        return h.start(this.mode);
      case 'car': {
        const d = Number(arg);
        const cur = this.current();
        return this.take(CARS[(CARS.findIndex((q) => q.id === cur) + d + CARS.length) % CARS.length]!.id);
      }
      case 'garage':
        this.under = this.open;
        this.show('garage');
        this.root.querySelector<HTMLElement>('.tile.on')?.scrollIntoView({ block: 'center' });
        return;
      case 'shelf':
        this.shelf = arg as Group | 'all';
        this.render();
        this.root.querySelector('.shelves')?.scrollTo(0, 0);
        return;
      case 'pick':
        this.show(this.under);
        return this.take(arg);
      case 'paint':
        if (inLobby) return h.lobbySet({ paint: arg });
        s.paint = arg;
        return done();
      case 'carfor':
        this.carFor = Number(arg);
        return done();
      case 'unseat':
        this.seats[Number(arg) as 0 | 1] = null;
        return this.render();
      case 'step': {
        const up = arg.endsWith('+') ? 1 : -1;
        const k = arg.slice(0, -1);
        const lim: Record<string, [number, number]> = { traffic: [0, 12], laps: [1, 20], rivals: [this.mode === 'split' ? 0 : 1, this.mode === 'split' ? 6 : 7], 'l.laps': [1, 20], 'l.ai': [0, 7] };
        const [a, b] = lim[k]!;
        if (k.startsWith('l.')) {
          const f = k.slice(2) as 'laps' | 'ai';
          return h.lobbySettings({ [f]: Math.max(a, Math.min(b, (this.lobby?.settings[f] ?? 0) + up)) });
        }
        const o = s as unknown as Record<string, number>;
        o[k] = Math.max(a, Math.min(b, o[k]! + up));
        return done();
      }
      case 'seg': {
        const [k, v] = arg.split('=') as [string, string];
        if (k === 'l.level') return h.lobbySettings({ level: Number(v) });
        if (k === 'l.repairs') return h.lobbySettings({ repairs: v === '1' });
        if (k === 'repairs' || k === 'freeRepairs') {
          s[k] = v === '1';
          return done();
        }
        if (k === 'level') s.level = Number(v);
        else (s as unknown as Record<string, string>)[k] = v;
        if (k === 'quality') h.applySettings();
        return done();
      }
      case 'settings':
      case 'help':
        this.under = this.open;
        return this.show(act);
      case 'done':
        h.save();
        h.applySettings();
        return this.show(this.under);
      case 'resume':
        return h.resume();
      case 'restart':
        return h.restart();
      case 'quit':
        return this.lobby ? h.leaveRoom() : h.quit();
      case 'retry':
        return this.err.retry?.();
      case 'do':
        return h.act(...(arg.split(':') as [string, string?]));
      case 'create':
        return h.createRoom();
      case 'leave':
        return h.leaveRoom();
      case 'ready':
        return h.lobbySet({ ready: !this.lobby?.players.find((p) => p.key === this.me)?.ready });
      case 'lstart':
        return h.lobbyStart();
      case 'lback':
        return h.lobbyBack();
      case 'copy':
        void navigator.clipboard?.writeText(this.lobby?.code ?? '');
        (this.root.querySelector('[data-act="copy"]') as HTMLElement).textContent = 'Copied';
        return;
    }
  }

  private changed(e: Event): void {
    const t = e.target as HTMLInputElement;
    const k = t.dataset.in;
    if (!k) return;
    const s = this.h.settings;
    if (k === 'code') {
      this.joinCode = t.value = t.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      this.netNote = '';
      (this.root.querySelector('[data-k="join"]') as HTMLButtonElement).disabled = this.busy || this.joinCode.length !== 4;
      return;
    }
    if (k === 'name') s.name = t.value.trim();
    else if (t.type === 'checkbox') (s as unknown as Record<string, boolean>)[k] = t.checked;
    else {
      (s as unknown as Record<string, number>)[k] = Number(t.value);
      const b = t.nextElementSibling;
      if (b) b.textContent = k === 'fov' ? `${t.value}°` : `${Math.round(Number(t.value) * 100)}%`;
      this.h.applySettings();
    }
    this.h.save();
  }

  /** Split screen: a device asks for a seat. */
  claim(d: Device): void {
    if (this.open !== 'menu' || this.mode !== 'split' || this.seats.includes(d)) return;
    const i = this.seats.indexOf(null);
    if (i < 0) return;
    this.seats[i as 0 | 1] = d;
    this.render();
  }
  /** Unplugged pads give up their seat. */
  checkSeats(): void {
    let gone = false;
    this.seats.forEach((d, i) => {
      if (d && !this.h.input.connected(d)) {
        this.seats[i as 0 | 1] = null;
        gone = true;
      }
    });
    if (gone && this.open === 'menu') this.render();
  }

  /** Gamepad in menus: d-pad moves the focus to the nearest control that way, A presses, B goes back. */
  pad(hits: Set<number>): void {
    if (this.open === 'none' || this.open === 'loading' || !hits.size) return;
    if (hits.has(1) || hits.has(9)) {
      if (this.open === 'settings' || this.open === 'help' || this.open === 'garage') return this.run('done', '');
      if (this.open === 'pause') return this.h.resume();
    }
    const cur = document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement) ? document.activeElement : null;
    if (hits.has(0) && cur) return cur.click();
    const dir = hits.has(12) ? [0, -1] : hits.has(13) ? [0, 1] : hits.has(14) ? [-1, 0] : hits.has(15) ? [1, 0] : null;
    if (!dir) return;
    if (cur instanceof HTMLInputElement && cur.type === 'range' && dir[0]) {
      cur.value = String(Number(cur.value) + dir[0]! * Number(cur.step));
      cur.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const items = [...this.root.querySelectorAll<HTMLElement>('button:not(:disabled), input, a')].filter((q) => q.offsetParent);
    if (!cur) return (this.root.querySelector<HTMLElement>('.go:not(:disabled)') ?? items[0])?.focus();
    const a = cur.getBoundingClientRect();
    let best: HTMLElement | null = null,
      bd = 1e9;
    for (const q of items) {
      if (q === cur) continue;
      const b = q.getBoundingClientRect();
      const dx = b.x + b.width / 2 - a.x - a.width / 2,
        dy = b.y + b.height / 2 - a.y - a.height / 2;
      const along = dx * dir[0]! + dy * dir[1]!;
      if (along < 4) continue;
      const d = along + 2.5 * Math.abs(dir[0] ? dy : dx);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    best?.focus();
    best?.scrollIntoView({ block: 'nearest' });
  }
}
