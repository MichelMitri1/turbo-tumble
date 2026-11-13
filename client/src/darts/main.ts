import * as THREE from 'three';
import './styles.css';
import { bindFullscreenButton, installFullscreenKey } from '../ui/fullscreen';
import { aimPoint, scoreAt } from './sim/board';
import { BOT_LEVELS, botTarget, botThrow, bounceOut, type BotLevel } from './sim/bot';
import { routeLabel } from './sim/checkout';
import { aimVelocity, fly, humanThrow, IDEAL_SPEED, releasePoint, type Launch } from './sim/flight';
import { Match, type MatchConfig, type MatchEvent, type Mode } from './sim/rules';
import { DART_BY_ID, DART_SETS, type DartSet } from './sim/sets';
import { DartsView } from './render/view';
import { VENUES, type VenueId } from './render/venue';
import { DartsAudio, ordinal, words } from './audio';
import { Hud, drawScreens } from './hud';
import { ThrowInput, type ThrowGesture } from './input';
import { DartsNet } from './net/online';
import { DT_MAX, type DtBegin, type DtDart, type DtLobby } from './net/protocol';

/**
 * Darts: 501 / 301 / 701, Cricket and Around the Clock on a regulation board — against bots (Novice to
 * World Class), friends on one computer, or online / over the LAN. Aim with the mouse, pull back and
 * flick to throw; the referee calls every visit.
 */
type Assist = 'easy' | 'normal' | 'pro';
interface Profile {
  name: string;
  dart: string;
  venue: VenueId;
  mode: Mode;
  start: 301 | 501 | 701;
  doubleIn: boolean;
  legs: number;
  sets: number;
  level: BotLevel;
  assist: Assist;
  sens: number;
  volume: number;
  caller: boolean;
  /** Local multiplayer seats (names; bots by level). */
  local: Array<{ name: string; bot: BotLevel | null; dart: string }>;
}
const KEY = 'darts:profile';
const profile: Profile = (() => {
  const d: Profile = { name: 'Player', dart: 'nova', venue: 'stage', mode: 'x01', start: 501, doubleIn: false, legs: 3, sets: 1, level: 'county', assist: 'normal', sens: 1, volume: 0.8, caller: true, local: [{ name: 'Player 1', bot: null, dart: 'nova' }, { name: 'Player 2', bot: null, dart: 'comet' }] };
  try {
    return { ...d, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Profile>) };
  } catch {
    return d;
  }
})();
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(profile));
  } catch {
    /* private mode */
  }
};

/** Per assist: hand sway (m), how much flick speed and line matter. */
const ASSIST: Record<Assist, { sway: number; pace: number; line: number; name: string }> = {
  easy: { sway: 0.0028, pace: 0.015, line: 0.06, name: 'EASY' },
  normal: { sway: 0.0055, pace: 0.035, line: 0.16, name: 'NORMAL' },
  pro: { sway: 0.0095, pace: 0.07, line: 0.32, name: 'PRO' },
};

const root = document.getElementById('game')!;
root.innerHTML = `<canvas class="dt-canvas"></canvas><div class="dt-ui"></div><button class="dt-fs" title="Fullscreen (Ctrl+F)">⛶</button>`;
const canvas = root.querySelector('canvas') as HTMLCanvasElement;
const ui = root.querySelector('.dt-ui') as HTMLDivElement;
bindFullscreenButton(root.querySelector('.dt-fs') as HTMLButtonElement, ['⛶', '⛶']);
installFullscreenKey();
const audio = new DartsAudio();
audio.setVolume(profile.volume);
audio.caller = profile.caller;
const input = new ThrowInput(canvas);
input.sensitivity = 0.00032 * profile.sens;

let renderer: THREE.WebGLRenderer | null = null;
function getRenderer(): THREE.WebGLRenderer {
  if (renderer) return renderer;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  return renderer;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function screen(html: string, cls = ''): HTMLDivElement {
  ui.innerHTML = `<div class="dt-screen ${cls}">${html}</div>`;
  return ui.firstElementChild as HTMLDivElement;
}
function seg<T extends string | number>(id: string, items: Array<[T, string]>, value: T): string {
  return `<div class="dt-seg" id="${id}">${items.map(([v, l]) => `<button data-v="${v}" class="${v === value ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
function bindSeg<T extends string | number>(el: HTMLElement, id: string, set: (v: T) => void, num = false): void {
  el.querySelectorAll(`#${id} button`).forEach((b) =>
    b.addEventListener('click', () => {
      el.querySelectorAll(`#${id} button`).forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      const v = (b as HTMLElement).dataset.v!;
      set((num ? Number(v) : v) as T);
      save();
    }),
  );
}
const LEVEL_ITEMS = (Object.keys(BOT_LEVELS) as BotLevel[]).map((l) => [l, `${BOT_LEVELS[l].name.toUpperCase()} <small>${BOT_LEVELS[l].avg}</small>`] as [BotLevel, string]);

/** The dart, drawn flat for the picker. */
function dartSvg(d: DartSet): string {
  const w = d.flightShape === 'slim' ? 9 : d.flightShape === 'kite' ? 14 : 12;
  const b = d.barrel === 'bomb' ? 'M30 14 Q52 6 74 12 L74 20 Q52 26 30 18 Z' : d.barrel === 'torpedo' ? 'M30 11 L74 13 L74 19 L30 21 Z' : 'M30 12 L74 12 L74 20 L30 20 Z';
  return `<svg viewBox="0 0 170 32" width="170" height="32"><path d="M2 16 L30 15 L30 17 Z" fill="#cfd3d8"/><path d="${b}" fill="${d.barrelColor}"/>${[0, 1, 2, 3, 4, 5, 6].map((k) => `<rect x="${36 + k * 5}" y="11" width="2" height="10" fill="rgba(0,0,0,.35)"/>`).join('')}<rect x="66" y="11" width="3" height="10" fill="${d.accent}"/><rect x="74" y="14" width="40" height="4" fill="${d.shaft}"/><path d="M106 16 L130 ${16 - w} L166 ${16 - w} L166 ${16 + w} L130 ${16 + w} Z" fill="${d.flight[1]}" stroke="${d.flight[0]}" stroke-width="2"/></svg>`;
}

// ------------------------------------------------------------------ menus

function mainMenu(): void {
  game?.stop();
  game = null;
  const el = screen(
    `<div class="dt-logo">DARTS<span>·</span></div>
     <div class="dt-tag">Regulation board · 501 · Cricket · the referee's call</div>
     <div class="dt-menu">
       <button class="dt-btn primary" data-go="play">🎯 PLAY <small>vs a bot</small></button>
       <button class="dt-btn" data-go="local">👥 LOCAL <small>2–4 players, one computer</small></button>
       <button class="dt-btn" data-go="online">🌐 ONLINE <small>with friends · LAN</small></button>
       <button class="dt-btn" data-go="how">❓ HOW TO PLAY</button>
       <button class="dt-btn" data-go="settings">⚙ SETTINGS</button>
       <a class="dt-btn ghost" href="/">← ARCADE</a>
     </div>`,
    'menu',
  );
  el.querySelector('[data-go=play]')!.addEventListener('click', () => setup('bot'));
  el.querySelector('[data-go=local]')!.addEventListener('click', () => setup('local'));
  el.querySelector('[data-go=online]')!.addEventListener('click', onlineMenu);
  el.querySelector('[data-go=how]')!.addEventListener('click', () => howTo(mainMenu));
  el.querySelector('[data-go=settings]')!.addEventListener('click', () => settings(mainMenu));
}

function formatPicker(): string {
  return `<label>GAME</label>${seg('s-mode', [['x01', '301 / 501 / 701'], ['cricket', 'CRICKET'], ['clock', 'AROUND THE CLOCK']], profile.mode)}
    <div id="s-x01" style="${profile.mode === 'x01' ? '' : 'display:none'}"><label>START</label>${seg('s-start', [[301, '301'], [501, '501'], [701, '701']], profile.start)}<label>DOUBLE IN</label>${seg('s-din', [['0', 'STRAIGHT IN'], ['1', 'DOUBLE IN']], profile.doubleIn ? '1' : '0')}</div>
    <label>MATCH</label>${seg('s-legs', [[1, '1 LEG'], [2, 'FIRST TO 2'], [3, 'FIRST TO 3'], [5, 'FIRST TO 5'], [7, 'FIRST TO 7']], profile.legs)}
    <label>SETS</label>${seg('s-sets', [[1, 'LEGS ONLY'], [2, 'FIRST TO 2 SETS'], [3, 'FIRST TO 3 SETS']], profile.sets)}`;
}
function bindFormat(el: HTMLElement): void {
  bindSeg<Mode>(el, 's-mode', (v) => {
    profile.mode = v;
    (el.querySelector('#s-x01') as HTMLElement).style.display = v === 'x01' ? '' : 'none';
  });
  bindSeg<number>(el, 's-start', (v) => (profile.start = v as 301 | 501 | 701), true);
  bindSeg<string>(el, 's-din', (v) => (profile.doubleIn = v === '1'));
  bindSeg<number>(el, 's-legs', (v) => (profile.legs = v), true);
  bindSeg<number>(el, 's-sets', (v) => (profile.sets = v), true);
}
function venuePicker(): string {
  return `<div class="dt-venues">${VENUES.map((v) => `<button class="dt-venue v-${v.id} ${v.id === profile.venue ? 'on' : ''}" data-venue="${v.id}"><b>${v.name}</b><small>${v.blurb}</small></button>`).join('')}</div>`;
}
function dartPicker(id = 'dart', current = profile.dart): string {
  return `<div class="dt-darts" data-picker="${id}">${DART_SETS.map((d) => `<button class="dt-dart ${d.id === current ? 'on' : ''}" data-dart="${d.id}">${dartSvg(d)}<div><b>${d.name}</b> <small>${d.weight} g</small><p>${d.blurb}</p></div></button>`).join('')}</div>`;
}
function bindPickers(el: HTMLElement): void {
  el.querySelectorAll('[data-venue]').forEach((b) =>
    b.addEventListener('click', () => {
      el.querySelectorAll('[data-venue]').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      profile.venue = (b as HTMLElement).dataset.venue as VenueId;
      save();
    }),
  );
  el.querySelectorAll('[data-picker=dart] [data-dart]').forEach((b) =>
    b.addEventListener('click', () => {
      el.querySelectorAll('[data-picker=dart] [data-dart]').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      profile.dart = (b as HTMLElement).dataset.dart!;
      save();
    }),
  );
}

function setup(kind: 'bot' | 'local'): void {
  const localRows = () =>
    profile.local
      .map(
        (p, i) =>
          `<div class="dt-seat"><input data-name="${i}" maxlength="16" value="${esc(p.name)}"><select data-bot="${i}"><option value="">HUMAN</option>${(Object.keys(BOT_LEVELS) as BotLevel[]).map((l) => `<option value="${l}" ${p.bot === l ? 'selected' : ''}>BOT · ${BOT_LEVELS[l].name}</option>`).join('')}</select><select data-sdart="${i}">${DART_SETS.map((d) => `<option value="${d.id}" ${p.dart === d.id ? 'selected' : ''}>${d.name}</option>`).join('')}</select>${profile.local.length > 2 ? `<button class="dt-x" data-del="${i}">✕</button>` : ''}</div>`,
      )
      .join('');
  const el = screen(
    `<h2>${kind === 'bot' ? 'MATCH SETUP' : 'LOCAL MATCH'}</h2>
     <div class="dt-grid">
       <div>
         ${formatPicker()}
         ${kind === 'bot' ? `<label>OPPONENT</label>${seg('s-lvl', LEVEL_ITEMS, profile.level)}` : `<label>PLAYERS <small>(take turns at the mouse)</small></label><div id="s-seats">${localRows()}</div>${profile.local.length < DT_MAX ? '<button class="dt-btn small" data-add>+ ADD A PLAYER</button>' : ''}`}
         <label>VENUE</label>${venuePicker()}
       </div>
       <div><label>${kind === 'bot' ? 'YOUR DARTS' : 'PLAYER 1’S DARTS (others pick beside their name)'}</label>${dartPicker()}</div>
     </div>
     <div class="dt-row-end"><button class="dt-btn ghost" data-back>BACK</button><button class="dt-btn primary" data-start>GAME ON</button></div>`,
    'setup',
  );
  bindFormat(el);
  bindPickers(el);
  if (kind === 'bot') bindSeg<BotLevel>(el, 's-lvl', (v) => (profile.level = v));
  else {
    el.querySelectorAll('[data-name]').forEach((inp) =>
      inp.addEventListener('input', () => {
        const i = Number((inp as HTMLInputElement).dataset.name);
        profile.local[i]!.name = (inp as HTMLInputElement).value.trim().slice(0, 16) || `Player ${i + 1}`;
        save();
      }),
    );
    el.querySelectorAll('[data-bot]').forEach((s) =>
      s.addEventListener('change', () => {
        const i = Number((s as HTMLSelectElement).dataset.bot);
        profile.local[i]!.bot = ((s as HTMLSelectElement).value || null) as BotLevel | null;
        save();
      }),
    );
    el.querySelectorAll('[data-sdart]').forEach((s) =>
      s.addEventListener('change', () => {
        const i = Number((s as HTMLSelectElement).dataset.sdart);
        profile.local[i]!.dart = (s as HTMLSelectElement).value;
        save();
      }),
    );
    el.querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', () => {
        profile.local.splice(Number((b as HTMLElement).dataset.del), 1);
        save();
        setup('local');
      }),
    );
    el.querySelector('[data-add]')?.addEventListener('click', () => {
      profile.local.push({ name: `Player ${profile.local.length + 1}`, bot: null, dart: DART_SETS[profile.local.length % DART_SETS.length]!.id });
      save();
      setup('local');
    });
  }
  el.querySelector('[data-back]')!.addEventListener('click', mainMenu);
  el.querySelector('[data-start]')!.addEventListener('click', () => {
    const seats: Seat[] =
      kind === 'bot'
        ? [
            { name: profile.name, kind: 'me', set: DART_BY_ID[profile.dart] ?? DART_SETS[0]! },
            { name: botName(), kind: 'bot', level: profile.level, set: DART_SETS[(DART_SETS.findIndex((d) => d.id === profile.dart) + 1) % DART_SETS.length]! },
          ]
        : profile.local.map((p, i) => ({ name: p.name, kind: p.bot ? 'bot' : i === 0 ? 'me' : 'human', level: p.bot ?? undefined, set: DART_BY_ID[i === 0 ? profile.dart : p.dart] ?? DART_SETS[0]! }));
    startGame({ cfg: cfgFromProfile(), venue: profile.venue, seats, net: null, mySeat: -1 });
  });
}

const BOT_NAMES = ['Steady Eddie', 'The Hammer', 'Jackpot', 'The Viking', 'Bully Boy', 'Snakebite', 'The Power', 'Cool Hand', 'The Machine', 'Mighty Mike'];
const botName = () => BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]!;
const cfgFromProfile = (): MatchConfig => ({ mode: profile.mode, start: profile.start, doubleIn: profile.doubleIn, legs: profile.legs, sets: profile.sets });

function howTo(back: () => void): void {
  const el = screen(
    `<h2>HOW TO PLAY</h2>
     <div class="dt-how">
       <div><h3>🎯 THROW</h3><p>Click the board to grab the mouse. <b>Move</b> to aim — your hand sways a little, so pick your moment.</p>
       <ul><li><b>Hold the button, pull back, and flick forward</b> (up the screen). Let go of the flick and the dart flies.</li>
       <li><b>Pace</b>: the flick's speed is the dart's. Too soft lands low, too hard flies high. Your usual flick is the right pace — the game learns it — so <b>throw the same way every time</b>.</li>
       <li><b>Line</b>: flick straight up; a crooked flick pulls the dart sideways. Heavier darts hold their line better.</li>
       <li><b>Space</b> throws a clean dart (arrow keys to aim). Scroll to zoom.</li></ul></div>
       <div><h3>📐 501</h3><ul><li>Start on 501 (or 301 / 701); three darts a visit. The outer ring doubles, the inner ring trebles; the bull is 50, its ring 25.</li>
       <li>You must finish <b>exactly on a double</b> (the bull counts). Go below zero, leave 1, or reach 0 without a double: <b>bust</b> — the visit doesn't count.</li>
       <li>On a finish, the scoreboard shows the route (e.g. <b>T20 T20 BULL</b> for 170).</li></ul></div>
       <div><h3>🏏 CRICKET · 🕐 CLOCK</h3><ul><li><b>Cricket</b>: 15–20 and the bull. Three marks close a number (a double is 2, a treble 3); hit a number you've closed and they haven't to score it. Close everything with the most points to win.</li>
       <li><b>Around the Clock</b>: hit 1, 2, 3 … 20 in order, then the bull.</li></ul></div>
     </div>
     <div class="dt-row-end"><button class="dt-btn primary" data-back>GOT IT</button></div>`,
    'how',
  );
  el.querySelector('[data-back]')!.addEventListener('click', back);
}

function settings(back: () => void): void {
  const el = screen(
    `<h2>SETTINGS</h2>
     <div class="dt-form">
       <label>NAME <input id="o-name" maxlength="16" value="${esc(profile.name)}"></label>
       <label>THROWING</label>${seg('o-assist', [['easy', 'EASY · steady hand'], ['normal', 'NORMAL'], ['pro', 'PRO · every flick counts']], profile.assist)}
       <label>AIM SENSITIVITY <input id="o-sens" type="range" min="0.4" max="2.5" step="0.05" value="${profile.sens}"><output>${profile.sens.toFixed(2)}×</output></label>
       <label>REFEREE'S CALL</label>${seg('o-caller', [['1', 'ON'], ['0', 'OFF']], profile.caller ? '1' : '0')}
       <label>VOLUME <input id="o-vol" type="range" min="0" max="1" step="0.05" value="${profile.volume}"></label>
     </div>
     <div class="dt-row-end"><button class="dt-btn primary" data-back>DONE</button></div>`,
    'settings',
  );
  const name = el.querySelector('#o-name') as HTMLInputElement;
  name.addEventListener('input', () => {
    profile.name = name.value.trim().slice(0, 16) || 'Player';
    save();
  });
  bindSeg<Assist>(el, 'o-assist', (v) => (profile.assist = v));
  const sens = el.querySelector('#o-sens') as HTMLInputElement;
  sens.addEventListener('input', () => {
    profile.sens = Number(sens.value);
    input.sensitivity = 0.00032 * profile.sens;
    el.querySelector('output')!.textContent = `${profile.sens.toFixed(2)}×`;
    save();
  });
  bindSeg<string>(el, 'o-caller', (v) => {
    profile.caller = v === '1';
    audio.caller = profile.caller;
  });
  const vol = el.querySelector('#o-vol') as HTMLInputElement;
  vol.addEventListener('input', () => {
    profile.volume = Number(vol.value);
    audio.setVolume(profile.volume);
    save();
  });
  el.querySelector('[data-back]')!.addEventListener('click', back);
}

// ------------------------------------------------------------------ the match

interface Seat {
  name: string;
  /** me: this computer's main player; human: another person at this computer; bot; remote (online). */
  kind: 'me' | 'human' | 'bot' | 'remote';
  level?: BotLevel;
  set: DartSet;
}
interface GameOpts {
  cfg: MatchConfig;
  venue: VenueId;
  seats: Seat[];
  net: DartsNet | null;
  /** Online: which seat is this browser. */
  mySeat: number;
}

let game: Game | null = null;

class Game {
  readonly match: Match;
  private readonly view: DartsView;
  private readonly hud: Hud;
  private raf = 0;
  private last = performance.now();
  private t = 0;
  private aim: [number, number] = aimPoint({ num: 20, mult: 3 });
  /** A dart is flying / the visit is being looked at: nobody throws. */
  private busy = false;
  private betweenUntil = 0;
  private botAt = 2;
  private overAt = 0;
  private paused = false;
  private readonly names: string[];
  /** Online: darts from the server waiting their turn (applied in order, after any flight). */
  private queue: DtDart[] = [];
  /** Online: my own dart is flying (thrown here) and its server copy should only be applied. */
  private ownFlying = false;
  private ownEcho: DtDart | null = null;
  private clearPending = false;

  constructor(private readonly o: GameOpts) {
    this.names = o.seats.map((s) => s.name);
    this.match = new Match(o.cfg, this.names);
    this.view = new DartsView(o.venue);
    ui.innerHTML = '';
    this.hud = new Hud(ui);
    addEventListener('resize', this.resize);
    addEventListener('keydown', this.onKey);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.resize();
    audio.crowdOn(o.venue === 'stage' ? 0.14 : o.venue === 'pub' ? 0.06 : 0);
    drawScreens(this.view.venue, this.match, this.names);
    const first = this.names[this.match.current]!;
    this.hud.callout('GAME ON', `${first} to throw first`, 2.2);
    audio.call(`${first} to throw first. Game on!`);
    this.stepUp(2.4);
    this.raf = requestAnimationFrame(this.loop);
    if (import.meta.env.DEV) (window as unknown as { __darts: unknown }).__darts = this;
  }

  private resize = (): void => {
    getRenderer().setSize(innerWidth, innerHeight, false);
    this.view.setAspect(innerWidth / innerHeight);
  };
  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.view.zoom(e.deltaY);
  };
  private onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' || e.code === 'KeyP') this.togglePause();
  };

  private togglePause(): void {
    if (this.paused) {
      ui.querySelector('.dt-pause')?.remove();
      this.paused = false;
      return;
    }
    this.paused = true;
    document.exitPointerLock?.();
    const el = document.createElement('div');
    el.className = 'dt-pause';
    el.innerHTML = `<div class="dt-panel"><h2>PAUSED</h2><button class="dt-btn primary" data-r>RESUME</button><button class="dt-btn ghost" data-q>QUIT MATCH</button></div>`;
    ui.appendChild(el);
    el.querySelector('[data-r]')!.addEventListener('click', () => this.togglePause());
    el.querySelector('[data-q]')!.addEventListener('click', () => {
      void this.o.net?.leave();
      mainMenu();
    });
  }

  private seat(i = this.match.current): Seat {
    return this.o.seats[i]!;
  }

  /** Whose hands are on the mouse now (this computer's players, when it's their turn). */
  private humanTurn(): boolean {
    const s = this.seat();
    if (this.o.net) return this.match.current === this.o.mySeat && !this.ownFlying;
    return s.kind === 'me' || s.kind === 'human';
  }

  private sway(): [number, number] {
    const t = this.t;
    const a = ASSIST[profile.assist].sway;
    return [((Math.sin(t * 1.3) + 0.6 * Math.sin(t * 2.9 + 1) + 0.3 * Math.sin(t * 7.1 + 2)) / 1.9) * a, ((Math.cos(t * 1.1) + 0.6 * Math.sin(t * 2.3 + 0.5) + 0.3 * Math.sin(t * 6.3 + 1.4)) / 1.9) * a];
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.paused) {
      this.t += dt;
      const m = this.match;
      const mine = this.humanTurn() && !this.busy && m.winner < 0;
      input.enabled = mine;
      const [ax, ay] = input.takeAim(dt);
      if (mine) {
        this.aim[0] = Math.max(-0.3, Math.min(0.3, this.aim[0] + ax));
        this.aim[1] = Math.max(-0.3, Math.min(0.3, this.aim[1] + ay));
      }
      const [sx, sy] = this.sway();
      this.view.setAim(this.aim[0] + sx, this.aim[1] + sy, mine, ASSIST[profile.assist].sway * 1.4);
      this.view.holdDart(mine ? this.seat().set : null, input.draw);
      const g = input.take();
      if (g && mine) this.throwHuman(g);
      // Bots (local games: the server throws for them online).
      if (!this.o.net && !this.busy && m.winner < 0 && this.seat().kind === 'bot' && this.t >= this.botAt) this.throwBot();
      // Online darts waiting their turn.
      if (this.o.net && !this.view.flightBusy && this.queue.length) this.playRemote(this.queue.shift()!);
      // The pause after a visit: darts out, next thrower up.
      if (this.betweenUntil && this.t >= this.betweenUntil) {
        this.betweenUntil = 0;
        this.view.clear();
        this.clearPending = false;
        this.busy = false;
        if (m.winner < 0) this.stepUp(0.9);
      }
      if (m.winner >= 0 && this.overAt && this.t >= this.overAt) {
        this.overAt = 0;
        this.end();
      }
      this.view.update(dt);
      const me = this.humanTurn() && m.winner < 0;
      this.hud.setHint(me && !input.locked && !this.busy ? 'Click the board to grab the mouse · aim, then hold, pull back and flick to throw' : me && !this.busy && m.visit.length === 0 ? `${this.names[m.current]}, your throw` : '');
    }
    this.hud.update(this.match, dt, this.names);
    getRenderer().render(this.view.scene, this.view.camera);
  };

  /** A new visit: the referee's "you require …" when it's on, and the bot's first dart timing. */
  private stepUp(botDelay: number): void {
    const m = this.match;
    const p = m.me;
    this.botAt = this.t + botDelay;
    if (m.cfg.mode === 'x01' && p.inPlay && p.score <= 170 && routeLabel(p.score, 3)) {
      setTimeout(() => audio.call(`${this.names[m.current]}, you require ${words(p.score)}`), 500);
    }
    // Aim back at the treble 20 (or this mode's natural target) for a human's new visit.
    if (this.humanTurn()) this.aim = aimPoint(m.cfg.mode === 'clock' ? { num: Math.min(20, p.next), mult: 1 } : { num: 20, mult: 3 });
  }

  private throwHuman(g: ThrowGesture): void {
    const a = ASSIST[profile.assist];
    const [sx, sy] = this.sway();
    const target: [number, number] = [this.aim[0] + sx, this.aim[1] + sy];
    const speed = IDEAL_SPEED * (1 + Math.max(-0.6, Math.min(0.8, g.speed - 1)) * a.pace * 10);
    const launch = humanThrow(target, speed, g.lateral * a.line, this.seat().set.weight);
    const hit = scoreAt(launch.impact[0], launch.impact[1]);
    const bounced = bounceOut(hit, Math.random);
    this.hud.showFlick(g.speed, g.lateral);
    if (this.o.net) {
      this.ownFlying = true;
      this.o.net.throwDart({ x: launch.impact[0], y: launch.impact[1], bounced, flight: { p0: launch.p0, v: launch.v, t: launch.t } });
      this.flyDart(launch, this.seat().set, bounced, () => {
        this.ownFlying = false;
        if (this.ownEcho) {
          const e = this.ownEcho;
          this.ownEcho = null;
          this.apply(e.x, e.y, e.bounced);
        } else this.busy = true; // waiting for the server's copy
      });
      return;
    }
    this.flyDart(launch, this.seat().set, bounced, () => this.apply(launch.impact[0], launch.impact[1], bounced));
  }

  private throwBot(): void {
    const s = this.seat();
    const t = botTarget(this.match);
    const d = botThrow(t, s.level ?? 'county', Math.random);
    const p0 = releasePoint();
    const launch = fly(p0, aimVelocity(p0, [d.x, d.y]));
    this.flyDart(launch, s.set, d.bounced, () => this.apply(d.x, d.y, d.bounced));
  }

  private flyDart(launch: Launch, set: DartSet, bounced: boolean, landed: () => void): void {
    if (this.clearPending) {
      this.view.clear();
      this.clearPending = false;
    }
    this.busy = true;
    audio.swish();
    this.view.throwDart(launch, set, bounced, () => {
      if (bounced) {
        audio.clink();
        setTimeout(() => audio.clatter(), 380);
      } else audio.thud();
      landed();
    });
  }

  /** Online: the server's dart. Mine (thrown here) only needs applying; others fly first. */
  onServerDart(d: DtDart): void {
    if (d.seat === this.o.mySeat && this.o.seats[d.seat]?.kind !== 'bot') {
      if (this.ownFlying) this.ownEcho = d;
      else this.apply(d.x, d.y, d.bounced);
      return;
    }
    this.queue.push(d);
  }

  private playRemote(d: DtDart): void {
    const launch = fly(d.flight.p0, d.flight.v);
    // The server's spot is the truth (the flight is only for show): land exactly there.
    launch.impact = [d.x, d.y];
    this.flyDart(launch, this.seat(d.seat).set, d.bounced, () => this.apply(d.x, d.y, d.bounced));
  }

  /** The dart has landed: score it and run the match's events (calls, the board, the HUD). */
  private apply(x: number, y: number, bounced: boolean): void {
    const m = this.match;
    const thrower = m.current;
    const ev = m.dart(x, y, scoreAt(x, y), bounced);
    let visitEnd = false;
    const legWon = ev.some((e) => e.k === 'leg');
    for (const e of ev) this.event(e, thrower, legWon);
    for (const e of ev) if (e.k === 'visit' || e.k === 'leg') visitEnd = true;
    drawScreens(this.view.venue, m, this.names);
    if (!visitEnd) {
      this.busy = false;
      this.botAt = this.t + 0.95;
      return;
    }
    // A look at the darts, then they come out.
    this.busy = true;
    const leg = ev.some((e) => e.k === 'leg');
    this.betweenUntil = this.t + (leg ? 2.8 : 1.5);
    this.clearPending = true;
    if (m.winner >= 0) this.overAt = this.t + 3.5;
  }

  private event(e: MatchEvent, thrower: number, legWon: boolean): void {
    const m = this.match;
    const name = this.names[thrower]!;
    switch (e.k) {
      case 'dart':
        if (e.bounced) this.hud.callout('BOUNCE OUT', '', 1);
        break;
      case 'visit':
        if (m.cfg.mode !== 'x01') break;
        if (e.bust) {
          this.hud.callout('NO SCORE', 'Bust', 1.4);
          audio.call('No score');
          audio.groan();
        } else if (!legWon) {
          const big = e.total === 180;
          this.hud.callout(String(e.total), big ? 'ONE HUNDRED AND EIGHTY!' : e.total >= 140 ? 'TON-FORTY' : e.total >= 100 ? 'TON' : '', big ? 2.6 : 1.4, big);
          audio.call(big ? 'One hundred and eighty!' : words(e.total), big);
          if (e.total >= 140) audio.cheer(big);
        }
        break;
      case 'leg': {
        const legNo = m.players.reduce((a, q) => a + q.legs, 0);
        this.hud.callout('GAME SHOT', m.cfg.mode === 'x01' ? `${name} · ${e.checkout} checkout · ${e.darts} darts` : name, 2.6, true);
        if (m.winner < 0) audio.call(`Game shot! And the ${ordinal(Math.max(1, legNo))} leg, ${name}.`);
        audio.cheer(e.checkout >= 100);
        break;
      }
      case 'set':
        setTimeout(() => this.hud.callout('SET', name, 2), 1400);
        break;
      case 'match':
        audio.call(`Game shot, and the match! ${name}!`);
        audio.cheer(true);
        break;
    }
  }

  private end(): void {
    document.exitPointerLock?.();
    input.enabled = false;
    const m = this.match;
    const win = m.winner;
    const mine = this.o.net ? win === this.o.mySeat : this.seat(win).kind === 'me' || this.seat(win).kind === 'human';
    const rows = m.players
      .map((p, i) => `<tr class="${i === win ? 'win' : ''}"><td>${esc(this.names[i]!)}</td><td>${m.cfg.sets > 1 ? `${p.sets} sets` : `${p.legs} legs`}</td><td>${Match.average(p.stats).toFixed(m.cfg.mode === 'cricket' ? 2 : 1)}</td><td>${p.stats.max}</td><td>${p.stats.tons}</td><td>${p.stats.highFinish || '—'}</td><td>${p.stats.checkoutTries ? Math.round((p.stats.checkouts / p.stats.checkoutTries) * 100) + '%' : '—'}</td><td>${p.stats.bestLeg || '—'}</td></tr>`)
      .join('');
    const el = document.createElement('div');
    el.className = 'dt-pause';
    el.innerHTML = `<div class="dt-panel end"><div class="dt-result ${mine ? 'win' : 'lose'}">${mine ? 'GAME SHOT — YOU WIN' : `${esc(this.names[win]!)} WINS`}</div><table class="dt-stats"><tr><th></th><th></th><th>${m.cfg.mode === 'cricket' ? 'MPR' : 'AVG'}</th><th>180s</th><th>100+</th><th>HIGH OUT</th><th>CHECKOUT</th><th>BEST LEG</th></tr>${rows}</table><button class="dt-btn primary" data-a>${this.o.net ? 'BACK TO LOBBY' : 'PLAY AGAIN'}</button><button class="dt-btn ghost" data-m>MAIN MENU</button></div>`;
    ui.appendChild(el);
    el.querySelector('[data-a]')!.addEventListener('click', () => {
      if (this.o.net) {
        const n = this.o.net;
        this.stop();
        game = null;
        lobbyScreen(n);
      } else startGame({ ...this.o });
    });
    el.querySelector('[data-m]')!.addEventListener('click', () => {
      void this.o.net?.leave();
      mainMenu();
    });
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    removeEventListener('resize', this.resize);
    removeEventListener('keydown', this.onKey);
    canvas.removeEventListener('wheel', this.onWheel);
    input.enabled = false;
    document.exitPointerLock?.();
    audio.crowdOn(0);
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.hud.dispose();
    this.view.dispose();
  }
}

function startGame(o: GameOpts): void {
  game?.stop();
  void audio.init().then(() => audio.crowdOn(o.venue === 'stage' ? 0.14 : o.venue === 'pub' ? 0.06 : 0));
  game = new Game(o);
}

// ------------------------------------------------------------------ online

function onlineMenu(): void {
  const el = screen(
    `<h2>ONLINE</h2>
     <p class="dt-note" id="o-status">Checking the server…</p>
     <div class="dt-form">
       <label>YOUR NAME <input id="o-name" maxlength="16" value="${esc(profile.name)}"></label>
       <label>YOUR DARTS</label>${dartPicker()}
       <div class="dt-menu">
         <button class="dt-btn primary" data-c>CREATE A ROOM</button>
         <button class="dt-btn" data-q>QUICK MATCH</button>
         <label>JOIN WITH A CODE <input id="o-code" maxlength="8" placeholder="ABCD"></label>
         <button class="dt-btn" data-j>JOIN</button>
       </div>
     </div>
     <div class="dt-row-end"><button class="dt-btn ghost" data-back>BACK</button></div>`,
    'online',
  );
  bindPickers(el);
  const n = new DartsNet();
  void n.probe().then((p) => {
    const s = el.querySelector('#o-status');
    if (s) s.textContent = p.ok ? (p.lan ? `LAN server · friends on your network join at ${p.lan.map((a) => `http://${a}:${location.port || 80}/darts/`).join(' or ')}` : 'Server online.') : 'Server offline — start it to play online.';
  });
  const name = el.querySelector('#o-name') as HTMLInputElement;
  name.addEventListener('input', () => {
    profile.name = name.value.trim().slice(0, 16) || 'Player';
    save();
  });
  const go = async (fn: () => Promise<void>) => {
    try {
      wire(n);
      await fn();
    } catch (e) {
      const s = el.querySelector('#o-status');
      if (s) s.textContent = `Couldn't connect: ${(e as Error).message}`;
    }
  };
  el.querySelector('[data-c]')!.addEventListener('click', () => void go(() => n.create(profile.name, profile.dart)));
  el.querySelector('[data-q]')!.addEventListener('click', () => void go(() => n.quick(profile.name, profile.dart)));
  el.querySelector('[data-j]')!.addEventListener('click', () => void go(() => n.join((el.querySelector('#o-code') as HTMLInputElement).value, profile.name, profile.dart)));
  el.querySelector('[data-back]')!.addEventListener('click', () => {
    void n.leave();
    mainMenu();
  });
}

function wire(n: DartsNet): void {
  n.onLobby = (l) => {
    if (!game) lobbyScreen(n, l);
  };
  n.onBegin = (b) => beginOnline(n, b);
  n.onDart = (d) => game?.onServerDart(d);
  n.onError = (msg) => alert(msg);
  n.onClosed = (reason) => {
    game?.stop();
    game = null;
    mainMenu();
    if (reason) alert(reason);
  };
}

function lobbyScreen(n: DartsNet, l: DtLobby | null = n.lobby): void {
  if (!l) return;
  const host = l.hostId === n.sessionId;
  const c = l.config;
  const el = screen(
    `<h2>ROOM <span class="dt-code">${l.code}</span></h2>
     <p class="dt-note">Share the code. ${l.lan ? '(LAN)' : ''}</p>
     <div class="dt-lobby">${l.players.map((p) => `<div class="dt-lp ${p.id === n.sessionId ? 'me' : ''}">${dartSvg(DART_BY_ID[p.dart] ?? DART_SETS[0]!)}<b>${esc(p.name)}</b>${p.id === l.hostId ? ' · HOST' : ''}${p.connected ? '' : ' · reconnecting'}</div>`).join('')}${Array.from({ length: c.bots }, (_, i) => `<div class="dt-lp bot">🤖 <b>Bot ${i + 1}</b> · ${BOT_LEVELS[c.level].name}</div>`).join('')}</div>
     ${
       host
         ? `<div class="dt-form"><label>GAME</label>${seg('l-mode', [['x01', '501'], ['cricket', 'CRICKET'], ['clock', 'CLOCK']], c.mode)}<label>MATCH</label>${seg('l-legs', [[1, '1 LEG'], [3, 'FIRST TO 3'], [5, 'FIRST TO 5']], c.legs)}<label>BOTS</label>${seg('l-bots', [[0, 'NONE'], [1, '1'], [2, '2'], [3, '3']], c.bots)}<label>BOT LEVEL</label>${seg('l-lvl', LEVEL_ITEMS, c.level)}<label>VENUE</label>${seg('l-venue', VENUES.map((v) => [v.id, v.name.toUpperCase()] as [VenueId, string]), c.venue)}</div>`
         : `<p class="dt-note">${c.mode === 'x01' ? c.start : c.mode.toUpperCase()} · first to ${c.legs} · ${VENUES.find((v) => v.id === c.venue)?.name}. Waiting for the host…</p>`
     }
     <div class="dt-row-end"><button class="dt-btn ghost" data-leave>LEAVE</button>${host ? '<button class="dt-btn primary" data-start>GAME ON</button>' : ''}</div>`,
    'lobby',
  );
  if (host) {
    bindSeg<Mode>(el, 'l-mode', (v) => n.config({ mode: v, start: 501 }));
    bindSeg<number>(el, 'l-legs', (v) => n.config({ legs: v }), true);
    bindSeg<number>(el, 'l-bots', (v) => n.config({ bots: v }), true);
    bindSeg<BotLevel>(el, 'l-lvl', (v) => n.config({ level: v }));
    bindSeg<VenueId>(el, 'l-venue', (v) => n.config({ venue: v }));
    el.querySelector('[data-start]')!.addEventListener('click', () => n.start());
  }
  el.querySelector('[data-leave]')!.addEventListener('click', () => {
    void n.leave();
    mainMenu();
  });
}

function beginOnline(n: DartsNet, b: DtBegin): void {
  const mySeat = b.seats.findIndex((s) => s.id === n.sessionId);
  const seats: Seat[] = b.seats.map((s, i) => ({ name: s.name, kind: s.bot ? 'bot' : i === mySeat ? 'me' : 'remote', level: s.level, set: DART_BY_ID[s.dart] ?? DART_SETS[0]! }));
  startGame({ cfg: { mode: b.config.mode, start: b.config.start, doubleIn: b.config.doubleIn, legs: b.config.legs, sets: b.config.sets }, venue: b.config.venue, seats, net: n, mySeat });
}

mainMenu();
