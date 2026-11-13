import * as THREE from 'three';
import './styles.css';
import { bindFullscreenButton, installFullscreenKey } from '../ui/fullscreen';
import { COLORS, COLOR_BY_ID, JACK_HEX, SURFACES, SURFACE_BY_ID, type SurfaceId } from './sim/world';
import { releasePoint, throwAt, timeToZ, vel, type Launch } from './sim/flight';
import { naturalWobble, resolveThrow, sealChance, type Outcome } from './sim/physics';
import { BONUS_NAME, Match, type MatchConfig, type MatchEvent, type Mode } from './sim/rules';
import { BOT_LEVELS, botAim, botThrow, type BotLevel } from './sim/bot';
import { StickyView } from './render/view';
import { dartSvg, dartSvgUp } from './render/dart';
import { StickyAudio } from './audio';
import { Hud, esc } from './hud';
import { ThrowInput, type ThrowGesture } from './input';
import { StickyNet } from './net/online';
import { SJ_MAX, type SjBegin, type SjLobby, type SjToss } from './net/protocol';

/**
 * Sticky Jack — suction-cup darts tossed at the floor: throw the black jack, then land your darts
 * closest to it. Kisses, jumpovers and the game-winning jackover; a 3-2-1 target mat; tic-tac-toss.
 * Against bots, friends at one computer, or online / over the LAN. Aim with the mouse, set the arc
 * with the scroll wheel, hold, pull back and flick to toss.
 */
type Assist = 'easy' | 'normal' | 'pro';
interface Profile {
  name: string;
  color: string;
  surface: SurfaceId;
  mode: Mode;
  goal: number;
  games: number;
  level: BotLevel;
  assist: Assist;
  sens: number;
  volume: number;
  announcer: boolean;
  loft: number;
  local: Array<{ name: string; bot: BotLevel | null; color: string }>;
}
const KEY = 'sticky:profile';
const profile: Profile = (() => {
  const d: Profile = { name: 'Player', color: 'cherry', surface: 'kitchen', mode: 'classic', goal: 13, games: 3, level: 'regular', assist: 'normal', sens: 1, volume: 0.8, announcer: true, loft: 40, local: [{ name: 'Player 1', bot: null, color: 'cherry' }, { name: 'Player 2', bot: null, color: 'lagoon' }] };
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

/** Per assist: hand sway (m), how much the flick's pace and line count, how much arc to preview. */
const ASSIST: Record<Assist, { sway: number; pace: number; line: number; arc: number; chance: boolean }> = {
  easy: { sway: 0.008, pace: 0.1, line: 0.08, arc: 1, chance: true },
  normal: { sway: 0.016, pace: 0.2, line: 0.16, arc: 0.35, chance: false },
  pro: { sway: 0.028, pace: 0.35, line: 0.3, arc: 0, chance: false },
};

const root = document.getElementById('game')!;
root.innerHTML = `<canvas class="sj-canvas"></canvas><div class="sj-ui"></div><button class="sj-fs" title="Fullscreen (Ctrl+F)">⛶</button>`;
const canvas = root.querySelector('canvas') as HTMLCanvasElement;
const ui = root.querySelector('.sj-ui') as HTMLDivElement;
bindFullscreenButton(root.querySelector('.sj-fs') as HTMLButtonElement, ['⛶', '⛶']);
installFullscreenKey();
const audio = new StickyAudio();
audio.setVolume(profile.volume);
audio.announcer = profile.announcer;
const input = new ThrowInput(canvas);
input.sensitivity = 0.0012 * profile.sens;
input.loft = profile.loft;

let renderer: THREE.WebGLRenderer | null = null;
function getRenderer(): THREE.WebGLRenderer {
  if (renderer) return renderer;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  return renderer;
}

function screen(html: string, cls = ''): HTMLDivElement {
  ui.innerHTML = `<div class="sj-screen ${cls}">${html}</div>`;
  return ui.firstElementChild as HTMLDivElement;
}
function seg<T extends string | number>(id: string, items: Array<[T, string]>, value: T): string {
  return `<div class="sj-seg" id="${id}">${items.map(([v, l]) => `<button data-v="${v}" class="${v === value ? 'on' : ''}">${l}</button>`).join('')}</div>`;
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
const LEVEL_ITEMS = (Object.keys(BOT_LEVELS) as BotLevel[]).map((l) => [l, `${BOT_LEVELS[l].name.toUpperCase()} <small>${BOT_LEVELS[l].blurb}</small>`] as [BotLevel, string]);
const hexOf = (id: string) => COLOR_BY_ID[id]?.hex ?? COLORS[0]!.hex;

// ------------------------------------------------------------------ menus

function mainMenu(): void {
  game?.stop();
  game = null;
  const el = screen(
    `<div class="sj-logo"><span>STICKY</span><b>JACK</b></div>
     <div class="sj-hero"><span style="--r:-12deg">${dartSvgUp(hexOf('cherry'), false, 110)}</span><span style="--r:0deg">${dartSvgUp(JACK_HEX, true, 130)}</span><span style="--r:10deg">${dartSvgUp(hexOf('lagoon'), false, 110)}</span><span style="--r:-4deg">${dartSvgUp(hexOf('sunny'), false, 100)}</span></div>
     <div class="sj-tag">Suction darts · land closest to the jack · kiss, jump, stick it</div>
     <div class="sj-menu">
       <button class="sj-btn primary" data-go="play">PLAY <small>vs a bot</small></button>
       <button class="sj-btn" data-go="local">LOCAL <small>2–4 players, one computer</small></button>
       <button class="sj-btn" data-go="online">ONLINE <small>with friends · LAN</small></button>
       <button class="sj-btn" data-go="how">HOW TO PLAY</button>
       <button class="sj-btn" data-go="settings">SETTINGS</button>
       <a class="sj-btn ghost" href="/">← ARCADE</a>
     </div>`,
    'menu',
  );
  el.querySelector('[data-go=play]')!.addEventListener('click', () => setup('bot'));
  el.querySelector('[data-go=local]')!.addEventListener('click', () => setup('local'));
  el.querySelector('[data-go=online]')!.addEventListener('click', onlineMenu);
  el.querySelector('[data-go=how]')!.addEventListener('click', () => howTo(mainMenu));
  el.querySelector('[data-go=settings]')!.addEventListener('click', () => settings(mainMenu));
}

function modePicker(): string {
  return `<label>GAME</label>${seg('s-mode', [['classic', 'CLASSIC <small>closest to the jack</small>'], ['target', 'TARGET <small>exactly 21</small>'], ['tictac', 'TIC-TAC-TOSS <small>three in a row</small>']], profile.mode)}
    <div id="s-classic" style="${profile.mode === 'classic' ? '' : 'display:none'}"><label>PLAY TO</label>${seg('s-goal', [[7, '7'], [13, '13'], [21, '21']], profile.goal)}</div>
    <div id="s-tictac" style="${profile.mode === 'tictac' ? '' : 'display:none'}"><label>FIRST TO</label>${seg('s-games', [[1, '1 GAME'], [2, '2 GAMES'], [3, '3 GAMES']], profile.games)}</div>`;
}
function bindMode(el: HTMLElement): void {
  bindSeg<Mode>(el, 's-mode', (v) => {
    profile.mode = v;
    (el.querySelector('#s-classic') as HTMLElement).style.display = v === 'classic' ? '' : 'none';
    (el.querySelector('#s-tictac') as HTMLElement).style.display = v === 'tictac' ? '' : 'none';
  });
  bindSeg<number>(el, 's-goal', (v) => (profile.goal = v), true);
  bindSeg<number>(el, 's-games', (v) => (profile.games = v), true);
}
function surfacePicker(): string {
  return `<div class="sj-venues">${SURFACES.map((s) => `<button class="sj-venue v-${s.id} ${s.id === profile.surface ? 'on' : ''}" data-surface="${s.id}"><b>${s.name}</b><small>${s.blurb}</small></button>`).join('')}</div>`;
}
function colorPicker(id = 'color', current = profile.color): string {
  return `<div class="sj-colors" data-picker="${id}">${COLORS.map((c) => `<button class="sj-color ${c.id === current ? 'on' : ''}" data-color="${c.id}" title="${c.name}">${dartSvg(c.hex, false, 72)}<small>${c.name}</small></button>`).join('')}</div>`;
}
function bindPickers(el: HTMLElement): void {
  el.querySelectorAll('[data-surface]').forEach((b) =>
    b.addEventListener('click', () => {
      el.querySelectorAll('[data-surface]').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      profile.surface = (b as HTMLElement).dataset.surface as SurfaceId;
      save();
    }),
  );
  el.querySelectorAll('[data-picker=color] [data-color]').forEach((b) =>
    b.addEventListener('click', () => {
      el.querySelectorAll('[data-picker=color] [data-color]').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      profile.color = (b as HTMLElement).dataset.color!;
      save();
    }),
  );
}

const BOT_NAMES = ['Suzy Sucker', 'Big Plonk', 'Captain Cup', 'Jackie', 'Thwop Thompson', 'Lob Lobster', 'The Kisser', 'Stickman', 'Auntie Suction', 'Flopsy'];
const botName = () => BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]!;
const cfgFromProfile = (): MatchConfig => ({ mode: profile.mode, goal: profile.mode === 'classic' ? profile.goal : profile.mode === 'tictac' ? profile.games : 21, darts: 3 });
const otherColor = (taken: string[]) => COLORS.find((c) => !taken.includes(c.id))!.id;

function setup(kind: 'bot' | 'local'): void {
  const localRows = () =>
    profile.local
      .map(
        (p, i) =>
          `<div class="sj-seat"><span class="sj-chip" style="--c:${hexOf(i === 0 ? profile.color : p.color)}"></span><input data-name="${i}" maxlength="16" value="${esc(p.name)}"><select data-bot="${i}"><option value="">HUMAN</option>${(Object.keys(BOT_LEVELS) as BotLevel[]).map((l) => `<option value="${l}" ${p.bot === l ? 'selected' : ''}>BOT · ${BOT_LEVELS[l].name}</option>`).join('')}</select>${i > 0 ? `<select data-scolor="${i}">${COLORS.map((c) => `<option value="${c.id}" ${p.color === c.id ? 'selected' : ''}>${c.name}</option>`).join('')}</select>` : '<span class="sj-note">colour →</span>'}${profile.local.length > 2 ? `<button class="sj-x" data-del="${i}">✕</button>` : ''}</div>`,
      )
      .join('');
  const el = screen(
    `<h2>${kind === 'bot' ? 'GAME SETUP' : 'LOCAL GAME'}</h2>
     <div class="sj-grid">
       <div>
         ${modePicker()}
         ${kind === 'bot' ? `<label>OPPONENT</label>${seg('s-lvl', LEVEL_ITEMS, profile.level)}` : `<label>PLAYERS <small>(take turns at the mouse)</small></label><div id="s-seats">${localRows()}</div>${profile.local.length < SJ_MAX ? '<button class="sj-btn small" data-add>+ ADD A PLAYER</button>' : ''}`}
         <label>WHERE</label>${surfacePicker()}
       </div>
       <div><label>${kind === 'bot' ? 'YOUR COLOUR' : 'PLAYER 1’S COLOUR'}</label>${colorPicker()}</div>
     </div>
     <div class="sj-row-end"><button class="sj-btn ghost" data-back>BACK</button><button class="sj-btn primary" data-start>TOSS IT!</button></div>`,
    'setup',
  );
  bindMode(el);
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
    el.querySelectorAll('[data-scolor]').forEach((s) =>
      s.addEventListener('change', () => {
        const i = Number((s as HTMLSelectElement).dataset.scolor);
        profile.local[i]!.color = (s as HTMLSelectElement).value;
        save();
        setup('local');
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
      profile.local.push({ name: `Player ${profile.local.length + 1}`, bot: null, color: otherColor([profile.color, ...profile.local.map((p) => p.color)]) });
      save();
      setup('local');
    });
  }
  el.querySelector('[data-back]')!.addEventListener('click', mainMenu);
  el.querySelector('[data-start]')!.addEventListener('click', () => {
    let seats: Seat[];
    if (kind === 'bot') seats = [{ name: profile.name, kind: 'me', color: profile.color }, { name: botName(), kind: 'bot', level: profile.level, color: otherColor([profile.color]) }];
    else {
      // Everyone needs their own colour: clashes get the next free one.
      const used: string[] = [];
      seats = profile.local.map((p, i) => {
        let c = i === 0 ? profile.color : p.color;
        if (used.includes(c)) c = otherColor(used);
        used.push(c);
        return { name: p.name, kind: p.bot ? 'bot' : i === 0 ? 'me' : 'human', level: p.bot ?? undefined, color: c };
      });
    }
    startGame({ cfg: cfgFromProfile(), surface: profile.surface, seats, net: null, mySeat: -1 });
  });
}

function howTo(back: () => void): void {
  const el = screen(
    `<h2>HOW TO PLAY</h2>
     <div class="sj-how">
       <div><h3>TOSS</h3><p>Click to grab the mouse. <b>Move</b> to aim the ring on the floor.</p>
       <ul><li><b>Hold the button, pull back, flick forward</b> — let go of the flick and the dart flies. The flick's speed is the toss's length: your usual flick is right (the game learns it), harder goes long, softer drops short. A crooked flick pulls it sideways and tips the dart.</li>
       <li><b>The arc</b> (scroll wheel or Q / E): a flat <b>dart</b> toss arrives at a shallow angle and often skids off; a high <b>lob</b> comes down cup-first and sticks — on a table, lob.</li>
       <li><b>V</b> looks down on the darts. <b>Space</b> tosses with the keyboard (arrows to aim).</li></ul></div>
       <div><h3>CLASSIC</h3><ul><li>Throw the black <b>jack</b> first. Then everyone tosses their three darts in turn — they must <b>stick</b> to count.</li>
       <li>Closest to the jack wins the round: <b>1 point</b> for each of your darts closer than anyone else's best. First to 13.</li>
       <li><b>Kiss +2</b> (cups touching) · <b>Jackiss +3</b> (touching the jack) · <b>French kiss +3</b> (wrapped round a stem) · <b>Jumpover +9</b> — stuck on top of a dart, and its owner goes back to <b>0</b> · <b>Jackover</b> — on top of the jack — <b>wins the game</b>. Knock the jack flat and the round ends (closest +1, and a Jackquake +1 if you stuck).</li></ul></div>
       <div><h3>TARGET · TIC-TAC-TOSS</h3><ul><li><b>Target</b>: rings 3 / 2 / 1 (on a line counts the lower). Three darts a visit; reach <b>exactly 21</b> — over and the visit doesn't count. All three stick +1, kiss +1, French +2, jumpover +3.</li>
       <li><b>Tic-tac-toss</b>: one dart each in turn on a 4 × 4 grid; <b>three in a row</b> wins. A dart in a taken square comes off. Kiss an opponent's dart off; a jumpover clears all of theirs.</li></ul></div>
     </div>
     <div class="sj-row-end"><button class="sj-btn primary" data-back>GOT IT</button></div>`,
    'how',
  );
  el.querySelector('[data-back]')!.addEventListener('click', back);
}

function settings(back: () => void): void {
  const el = screen(
    `<h2>SETTINGS</h2>
     <div class="sj-form">
       <label>NAME <input id="o-name" maxlength="16" value="${esc(profile.name)}"></label>
       <label>TOSSING</label>${seg('o-assist', [['easy', 'EASY · full arc guide'], ['normal', 'NORMAL'], ['pro', 'PRO · no guide']], profile.assist)}
       <label>AIM SENSITIVITY <input id="o-sens" type="range" min="0.4" max="2.5" step="0.05" value="${profile.sens}"><output>${profile.sens.toFixed(2)}×</output></label>
       <label>ANNOUNCER</label>${seg('o-ann', [['1', 'ON'], ['0', 'OFF']], profile.announcer ? '1' : '0')}
       <label>VOLUME <input id="o-vol" type="range" min="0" max="1" step="0.05" value="${profile.volume}"></label>
     </div>
     <div class="sj-row-end"><button class="sj-btn primary" data-back>DONE</button></div>`,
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
    input.sensitivity = 0.0012 * profile.sens;
    el.querySelector('output')!.textContent = `${profile.sens.toFixed(2)}×`;
    save();
  });
  bindSeg<string>(el, 'o-ann', (v) => {
    profile.announcer = v === '1';
    audio.announcer = profile.announcer;
  });
  const vol = el.querySelector('#o-vol') as HTMLInputElement;
  vol.addEventListener('input', () => {
    profile.volume = Number(vol.value);
    audio.setVolume(profile.volume);
    save();
  });
  el.querySelector('[data-back]')!.addEventListener('click', back);
}

// ------------------------------------------------------------------ the game

interface Seat {
  name: string;
  kind: 'me' | 'human' | 'bot' | 'remote';
  level?: BotLevel;
  color: string;
}
interface GameOpts {
  cfg: MatchConfig;
  surface: SurfaceId;
  seats: Seat[];
  net: StickyNet | null;
  mySeat: number;
}

let game: Game | null = null;

class Game {
  readonly match: Match;
  private readonly view: StickyView;
  private readonly hud: Hud;
  private raf = 0;
  private last = performance.now();
  private t = 0;
  private aim: [number, number];
  /** A toss is in the air / settling / being measured: nobody throws. */
  private busy = false;
  private freeAt = 0;
  private botAt = 2;
  private overAt = 0;
  private paused = false;
  private readonly names: string[];
  private readonly hexes: string[];
  /** Online: tosses from the server waiting their turn; my own toss in the air awaiting its outcome. */
  private queue: SjToss[] = [];
  private ownFlying = false;
  private ownOutcome: Outcome | null = null;
  private lastGesture: { pace: number; lateral: number } | null = null;
  /** Round-end measuring (until this time): the tags to draw. */
  private measureUntil = 0;
  private measureTags: Array<{ x: number; y: number; dist: number; hex: string; best: boolean }> = [];
  private afterPause: (() => void) | null = null;
  private looking = false;

  constructor(private readonly o: GameOpts) {
    this.names = o.seats.map((s) => s.name);
    this.hexes = o.seats.map((s) => hexOf(s.color));
    const surface = SURFACE_BY_ID[o.surface];
    this.match = new Match(o.cfg, this.names, surface);
    this.aim = [...surface.home];
    this.view = new StickyView(surface, getRenderer());
    this.view.setMat(o.cfg.mode === 'classic' ? null : o.cfg.mode, this.match.mat);
    ui.innerHTML = '';
    this.hud = new Hud(ui);
    addEventListener('resize', this.resize);
    addEventListener('keydown', this.onKey);
    this.resize();
    audio.ambience(o.surface);
    const first = this.names[this.match.current]!;
    const what = o.cfg.mode === 'classic' ? `${first} throws the jack` : `${first} to throw first`;
    this.hud.callout(o.cfg.mode === 'classic' ? 'TOSS IT!' : o.cfg.mode === 'target' ? 'EXACTLY 21' : 'TIC-TAC-TOSS', what, 2.2);
    audio.say(`${what}!`);
    this.botAt = 2.6;
    this.raf = requestAnimationFrame(this.loop);
    if (import.meta.env.DEV) (window as unknown as { __sticky: unknown }).__sticky = this;
  }

  private resize = (): void => {
    getRenderer().setSize(innerWidth, innerHeight, false);
    this.view.setAspect(innerWidth / innerHeight);
  };
  private onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' || e.code === 'KeyP') this.togglePause();
    if (e.code === 'KeyV' && !this.paused) this.looking = !this.looking;
  };

  private togglePause(): void {
    if (this.paused) {
      ui.querySelector('.sj-pause')?.remove();
      this.paused = false;
      return;
    }
    this.paused = true;
    document.exitPointerLock?.();
    const el = document.createElement('div');
    el.className = 'sj-pause';
    el.innerHTML = `<div class="sj-panel"><h2>PAUSED</h2><button class="sj-btn primary" data-r>RESUME</button><button class="sj-btn ghost" data-q>QUIT GAME</button></div>`;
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
  private humanTurn(): boolean {
    if (this.o.net) return this.match.current === this.o.mySeat && !this.ownFlying;
    const s = this.seat();
    return s.kind === 'me' || s.kind === 'human';
  }

  private sway(): [number, number] {
    const t = this.t;
    const a = ASSIST[profile.assist].sway;
    return [((Math.sin(t * 1.1) + 0.6 * Math.sin(t * 2.7 + 1) + 0.3 * Math.sin(t * 6.1 + 2)) / 1.9) * a, ((Math.cos(t * 0.9) + 0.6 * Math.sin(t * 2.1 + 0.5) + 0.3 * Math.sin(t * 5.3 + 1.4)) / 1.9) * a];
  }

  /** Where the hand is, and the clean toss from it at the current aim and arc. */
  private plannedLaunch(): Launch {
    const [sx, sy] = this.sway();
    return throwAt(releasePoint(), [this.aim[0] + sx, this.aim[1] + sy, this.match.surface.z], input.loft, 1, 0);
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.paused) this.step(dt);
    this.hud.update(this.match, dt, this.names, this.hexes, this.extra());
    getRenderer().render(this.view.scene, this.view.camera);
  };

  private step(dt: number): void {
    this.t += dt;
    const m = this.match;
    const s = m.surface;
    if (this.busy && !this.view.flightBusy && this.freeAt && this.t >= this.freeAt) {
      this.freeAt = 0;
      const next = this.afterPause;
      this.afterPause = null;
      next?.();
      this.busy = false;
      this.botAt = this.t + 1.1;
    }
    const mine = this.humanTurn() && !this.busy && m.winner < 0;
    input.enabled = mine;
    const [ax, ay] = input.takeAim(dt);
    if (mine) {
      this.aim[0] = Math.max(-1.9, Math.min(1.9, this.aim[0] + ax));
      this.aim[1] = Math.max(1.0, Math.min(4.6, this.aim[1] + ay));
      profile.loft = input.loft;
    }
    const plan = this.plannedLaunch();
    const [sx, sy] = this.sway();
    const a = ASSIST[profile.assist];
    // The view: at the line, or (V / measuring) looking down.
    if (this.measureUntil > this.t) {
      /* the measure view holds */
    } else if (mine && this.looking) {
      const j = m.jack;
      const [cx, cy] = j ? [j.x, j.y] : m.cfg.mode === 'classic' ? [this.aim[0], this.aim[1]] : m.mat;
      this.view.overView(cx, cy, 1.1);
    } else if (this.view.mode === 'over' && !this.busy) this.view.aimView();
    this.view.setAim(this.aim[0] + sx, this.aim[1] + sy, mine, a.sway * 1.6, plan, a.arc);
    // On Easy, the arc gauge says how likely a clean toss sticks.
    let chance: number | null = null;
    if (a.chance) {
      const tEnd = timeToZ(plan, s.z);
      const v = vel(plan, tEnd);
      const tilt = (Math.atan2(Math.hypot(v[0], v[1]), -v[2]) * 180) / Math.PI;
      chance = sealChance(tilt + naturalWobble(tEnd) * 0.8, Math.hypot(...v), s.grip);
    }
    this.hud.setLoft(input.loft, mine, chance);
    this.view.holdDart(mine ? (m.throwingJack ? JACK_HEX : this.hexes[m.current]!) : null, m.throwingJack, input.draw);
    const g = input.take();
    if (g && mine) this.throwHuman(g);
    // Bots (local; online the server throws for them).
    if (!this.o.net && !this.busy && m.winner < 0 && this.seat().kind === 'bot' && this.t >= this.botAt) this.throwBot();
    // While a bot lines up, look where it'll go.
    if (!this.busy && this.seat().kind === 'bot' && m.winner < 0 && this.view.mode === 'aim') {
      const j = m.jack;
      this.view.lookAt(j ? j.x : s.home[0], j ? j.y : s.home[1]);
    }
    if (this.o.net && !this.view.flightBusy && !this.busy && this.queue.length) this.playRemote(this.queue.shift()!);
    if (m.winner >= 0 && this.overAt && this.t >= this.overAt) {
      this.overAt = 0;
      this.end();
    }
    this.view.update(dt);
    // Measuring tags follow the camera.
    if (this.measureUntil > this.t && this.measureTags.length) {
      this.hud.setTags(
        this.measureTags.map((tg) => {
          const [px, py] = this.view.project(tg.x, tg.y, s.z + 0.14, innerWidth, innerHeight);
          return { x: px, y: py, text: `${(tg.dist * 100).toFixed(1)} cm`, hex: tg.hex, best: tg.best };
        }),
      );
    } else if (this.measureTags.length) {
      this.measureTags = [];
      this.hud.setTags([]);
    }
    const me = this.humanTurn() && m.winner < 0 && !this.busy;
    this.hud.setHint(
      me && !input.locked && !('ontouchstart' in window)
        ? 'Click to grab the mouse · aim, scroll for the arc, then hold, pull back and flick'
        : me && m.throwingJack
          ? `${this.names[m.current]}, throw the jack — it has to stick`
          : me
            ? `${this.names[m.current]}, your toss${m.cfg.mode !== 'tictac' ? ` · ${m.dartsLeft(m.current)} left` : ''} · V to look`
            : '',
    );
  }

  private extra(): string {
    const m = this.match;
    if (m.cfg.mode === 'target') return m.winner < 0 ? `${this.names[m.current]} needs <b>${21 - m.players[m.current]!.score}</b>` : '';
    return '';
  }

  private throwHuman(g: ThrowGesture): void {
    const a = ASSIST[profile.assist];
    const [sx, sy] = this.sway();
    const pace = 1 + Math.max(-0.6, Math.min(0.8, g.speed - 1)) * a.pace;
    const lateral = g.lateral * a.line;
    const launch = throwAt(releasePoint(), [this.aim[0] + sx, this.aim[1] + sy, this.match.surface.z], input.loft, pace, lateral);
    // A crooked flick also tips the dart (it twists off the fingers).
    const wobble: [number, number] = [g.lateral * a.line * 1.2, 0];
    this.lastGesture = { pace: g.speed, lateral: g.lateral };
    save();
    this.view.aimView();
    this.looking = false;
    if (this.o.net) {
      this.ownFlying = true;
      this.ownOutcome = null;
      this.o.net.toss({ p0: launch.p0, v: launch.v, wobble });
      // Fly now; the server's outcome lands it (usually long before it gets there).
      const guess = timeToZ(launch, this.match.surface.z);
      this.fly(this.match.current, launch, guess, () => {
        const o = this.ownOutcome;
        if (!o) return null;
        this.ownOutcome = null;
        this.ownFlying = false;
        return o;
      });
      return;
    }
    const o = resolveThrow(this.match.pieces, this.match.surface, launch, wobble, Math.random);
    this.fly(this.match.current, launch, o.tHit, () => o);
  }

  private throwBot(): void {
    const s = this.seat();
    const level = s.level ?? 'regular';
    const aim = botAim(this.match, level, Math.random);
    const t = botThrow(this.match, aim, level, Math.random);
    const o = resolveThrow(this.match.pieces, this.match.surface, t.launch, t.wobble, Math.random);
    this.fly(this.match.current, t.launch, o.tHit, () => o);
  }

  /** Fly a toss; at contact `outcome()` says what happened (null: not known yet — it waits). */
  private fly(seat: number, launch: Launch, tEnd: number, outcome: () => Outcome | null): void {
    this.busy = true;
    const jack = this.match.throwingJack;
    audio.whoosh();
    this.view.throwDart(this.match.nextPieceId, jack ? JACK_HEX : this.hexes[seat]!, jack, launch, tEnd, () => {
      const o = outcome();
      if (o) this.landed(o);
      return o;
    });
  }

  /** Online: the server's toss. Mine (flying here) just needs its outcome; others fly first. */
  onServerToss(t: SjToss): void {
    if (t.seat === this.o.mySeat && this.ownFlying && this.seat(t.seat).kind !== 'bot') {
      this.ownOutcome = t.outcome;
      return;
    }
    this.queue.push(t);
  }

  private playRemote(t: SjToss): void {
    const o = t.outcome;
    this.fly(t.seat, o.launch, o.tHit, () => o);
  }

  /** Contact: sounds, then the rules. */
  private landed(o: Outcome): void {
    const m = this.match;
    const seat = m.current;
    const human = this.o.net ? seat === this.o.mySeat : this.seat(seat).kind !== 'bot';
    if (o.hit === 'stem') audio.bonk();
    if (o.stuck) audio.thwop(Math.min(1.2, o.speed / 6), m.surface.id === 'patio');
    else if (o.hit !== 'stem') audio.slap();
    if (o.knocked.length) setTimeout(() => audio.flop(), 350);
    if (o.peel) setTimeout(() => (audio.pock(), setTimeout(() => audio.flop(), 300)), o.peel * 1000);
    if (human && this.lastGesture) {
      const result = o.stuck ? (o.peel ? 'stuck… then peeled off' : o.on >= 0 ? 'STUCK ON TOP!' : 'stuck') : o.hit === 'miss' ? 'missed the surface' : o.hit === 'stem' ? 'clipped a dart' : o.tilt > 40 ? 'too flat — skidded off' : 'bounced off';
      this.hud.showThrow(1 + (this.lastGesture.pace - 1), this.lastGesture.lateral, o.tilt, result);
      this.lastGesture = null;
    }
    const ev = m.apply(o);
    // Settle time before the next toss (a peel plays out first).
    this.freeAt = this.t + 0.75 + (o.peel ? o.peel + 0.4 : 0);
    for (const e of ev) this.event(e, seat);
    if (m.winner >= 0) this.overAt = this.t + 3.6;
  }

  private event(e: MatchEvent, thrower: number): void {
    const m = this.match;
    const name = this.names[thrower]!;
    switch (e.k) {
      case 'throw':
        if (!e.jack && e.peel) setTimeout(() => this.hud.callout('PEELED OFF', '', 1.1), e.outcome.peel * 1000);
        break;
      case 'jack':
        if (e.ok) {
          this.hud.callout('JACK SET', `${name} tosses first`, 1.4);
          // Aim just short of the jack to start with.
          const j = m.jack;
          if (j) this.aim = [j.x, j.y - 0.09];
        }
        else {
          this.hud.callout('JACK MISSED', `${this.names[m.current]} tries`, 1.5);
          audio.groan();
        }
        break;
      case 'bonus': {
        const label = BONUS_NAME[e.bonus];
        const big = e.bonus === 'jumpover' || e.bonus === 'jackover';
        this.hud.callout(e.bonus === 'jackover' ? 'JACKOVER!' : `${label}${e.pts ? ` +${e.pts}` : ''}`, e.bonus === 'jackover' ? `${name} wins it on top of the jack!` : name, big ? 2.6 : 1.6, big ? 'big' : 'bonus');
        audio.say(e.bonus === 'jackover' ? 'Jackover! That is the game!' : e.bonus === 'jumpover' ? 'Jumpover!' : e.bonus === 'french' ? 'French kiss!' : e.bonus === 'jackiss' ? 'Jack kiss!' : e.bonus === 'jackquake' ? 'Jackquake!' : e.bonus === 'allstuck' ? 'All three!' : 'Kiss!', true);
        audio.ding();
        audio.cheer(big);
        break;
      }
      case 'reset':
        setTimeout(() => this.hud.callout(`${this.names[e.seat]} BACK TO 0`, `jumped by ${this.names[e.by]}`, 2.2, 'big'), 1700);
        break;
      case 'removed':
        setTimeout(() => this.view.remove(e.ids), 700);
        break;
      case 'claim':
        audio.ding();
        break;
      case 'round': {
        // Up over the jack to measure, then the darts come up.
        const j = e.jack;
        if (j) {
          this.view.overView(j.x, j.y, 0.75 + Math.min(0.6, Math.max(0, ...e.closest.map((c) => c.dist)) * 1.2));
          this.view.measure(j, e.closest.map((c, i) => ({ x: c.x, y: c.y, hex: this.hexes[c.seat]!, best: i === 0 && e.winner >= 0 })));
          this.measureTags = e.closest.map((c, i) => ({ x: c.x, y: c.y, dist: c.dist, hex: this.hexes[c.seat]!, best: i === 0 && e.winner >= 0 }));
        }
        this.measureUntil = this.t + 4;
        const head = e.jackFell ? 'JACK DOWN!' : e.winner >= 0 ? `${this.names[e.winner]} +${e.pts}` : 'NO SCORE';
        const sub = e.winner >= 0 ? (e.jackFell ? `${this.names[e.winner]} was closest: +1` : `${e.pts} dart${e.pts === 1 ? '' : 's'} closer than anyone`) : e.closest.length ? 'too close to call' : 'nobody stuck one';
        setTimeout(() => {
          this.hud.callout(head, sub, 2.4, 'big');
          if (e.winner >= 0) audio.say(e.jackFell ? `Jack down! ${this.names[e.winner]} takes one.` : `${this.names[e.winner]}, ${e.pts === 1 ? 'one point' : `${e.pts} points`}.`);
        }, 1100);
        this.freeAt = this.t + 4.4;
        this.afterPause = () => {
          this.view.remove('all');
          this.view.aimView();
          this.measureUntil = 0;
          if (m.winner < 0) {
            const nx = this.names[m.current]!;
            this.hud.callout(`ROUND ${m.round}`, `${nx} throws the jack`, 1.6);
          }
        };
        break;
      }
      case 'visit':
        this.hud.callout(e.bust ? 'BUST' : `+${e.pts}`, e.bust ? `${name} stays on ${e.total}` : `${name} on ${e.total}`, 1.8, e.bust ? '' : 'bonus');
        if (e.bust) audio.groan();
        else audio.say(`${e.pts}. ${name} on ${e.total}.`);
        if (m.winner < 0) {
          this.freeAt = this.t + 2.2;
          this.afterPause = () => this.view.remove('all');
        }
        break;
      case 'game':
        this.hud.callout(e.draw ? 'DRAW' : 'THREE IN A ROW!', e.draw ? 'board full — again' : this.names[e.winner]!, 2.4, 'big');
        if (!e.draw) {
          audio.cheer(true);
          audio.say(`Three in a row! ${this.names[e.winner]}!`, true);
        }
        if (m.winner < 0) {
          this.freeAt = this.t + 3;
          this.afterPause = () => this.view.remove('all');
        }
        break;
      case 'match':
        setTimeout(() => {
          this.hud.callout(`${this.names[e.winner]} WINS`, '', 3, 'big');
          audio.say(`${this.names[e.winner]} wins!`, true);
          audio.cheer(true);
        }, 900);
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
      .map((p, i) => `<tr class="${i === win ? 'win' : ''}"><td><span class="sj-chip" style="--c:${this.hexes[i]}"></span>${esc(this.names[i]!)}</td><td>${m.cfg.mode === 'tictac' ? `${p.games} games` : p.score}</td><td>${p.stats.throws ? Math.round((p.stats.stuck / p.stats.throws) * 100) : 0}%</td><td>${p.stats.bonuses}</td><td>${m.cfg.mode === 'classic' ? p.stats.roundsWon : '—'}</td><td>${p.stats.best || '—'}</td></tr>`)
      .join('');
    const el = document.createElement('div');
    el.className = 'sj-pause';
    el.innerHTML = `<div class="sj-panel end"><div class="sj-result ${mine ? 'win' : 'lose'}">${mine ? 'YOU WIN!' : `${esc(this.names[win]!)} WINS`}</div><table class="sj-stats"><tr><th></th><th>SCORE</th><th>STUCK</th><th>BONUSES</th><th>ROUNDS</th><th>BEST</th></tr>${rows}</table><button class="sj-btn primary" data-a>${this.o.net ? 'BACK TO LOBBY' : 'PLAY AGAIN'}</button><button class="sj-btn ghost" data-m>MAIN MENU</button></div>`;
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
    input.enabled = false;
    document.exitPointerLock?.();
    audio.ambience(null);
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.hud.dispose();
    this.view.dispose();
  }
}

function startGame(o: GameOpts): void {
  game?.stop();
  void audio.init().then(() => audio.ambience(o.surface));
  game = new Game(o);
}

// ------------------------------------------------------------------ online

function onlineMenu(): void {
  const el = screen(
    `<h2>ONLINE</h2>
     <p class="sj-note" id="o-status">Checking the server…</p>
     <div class="sj-form">
       <label>YOUR NAME <input id="o-name" maxlength="16" value="${esc(profile.name)}"></label>
       <label>YOUR COLOUR</label>${colorPicker()}
       <div class="sj-menu">
         <button class="sj-btn primary" data-c>CREATE A ROOM</button>
         <button class="sj-btn" data-q>QUICK MATCH</button>
         <label>JOIN WITH A CODE <input id="o-code" maxlength="8" placeholder="ABCD"></label>
         <button class="sj-btn" data-j>JOIN</button>
       </div>
     </div>
     <div class="sj-row-end"><button class="sj-btn ghost" data-back>BACK</button></div>`,
    'online',
  );
  bindPickers(el);
  const n = new StickyNet();
  void n.probe().then((p) => {
    const s = el.querySelector('#o-status');
    if (s) s.textContent = p.ok ? (p.lan ? `LAN server · friends on your network join at ${p.lan.map((a) => `http://${a}:${location.port || 80}/sticky-jack/`).join(' or ')}` : 'Server online.') : 'Server offline — start it to play online.';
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
  el.querySelector('[data-c]')!.addEventListener('click', () => void go(() => n.create(profile.name, profile.color)));
  el.querySelector('[data-q]')!.addEventListener('click', () => void go(() => n.quick(profile.name, profile.color)));
  el.querySelector('[data-j]')!.addEventListener('click', () => void go(() => n.join((el.querySelector('#o-code') as HTMLInputElement).value, profile.name, profile.color)));
  el.querySelector('[data-back]')!.addEventListener('click', () => {
    void n.leave();
    mainMenu();
  });
}

function wire(n: StickyNet): void {
  n.onLobby = (l) => {
    if (!game) lobbyScreen(n, l);
  };
  n.onBegin = (b) => beginOnline(n, b);
  n.onToss = (t) => game?.onServerToss(t);
  n.onError = (msg) => alert(msg);
  n.onClosed = (reason) => {
    game?.stop();
    game = null;
    mainMenu();
    if (reason) alert(reason);
  };
}

function lobbyScreen(n: StickyNet, l: SjLobby | null = n.lobby): void {
  if (!l) return;
  const host = l.hostId === n.sessionId;
  const c = l.config;
  const modeName = c.mode === 'classic' ? `Classic to ${c.goal}` : c.mode === 'target' ? 'Target · exactly 21' : `Tic-tac-toss · first to ${c.goal}`;
  const el = screen(
    `<h2>ROOM <span class="sj-code">${l.code}</span></h2>
     <p class="sj-note">Share the code. ${l.lan ? '(LAN)' : ''}</p>
     <div class="sj-lobby">${l.players.map((p) => `<div class="sj-lp ${p.id === n.sessionId ? 'me' : ''}">${dartSvg(hexOf(p.color), false, 70)}<b>${esc(p.name)}</b>${p.id === l.hostId ? ' · HOST' : ''}${p.connected ? '' : ' · reconnecting'}</div>`).join('')}${Array.from({ length: c.bots }, (_, i) => `<div class="sj-lp bot">🤖 <b>Bot ${i + 1}</b> · ${BOT_LEVELS[c.level].name}</div>`).join('')}</div>
     ${
       host
         ? `<div class="sj-form"><label>GAME</label>${seg('l-mode', [['classic', 'CLASSIC'], ['target', 'TARGET'], ['tictac', 'TIC-TAC-TOSS']], c.mode)}${c.mode === 'classic' ? `<label>PLAY TO</label>${seg('l-goal', [[7, '7'], [13, '13'], [21, '21']], c.goal)}` : c.mode === 'tictac' ? `<label>FIRST TO</label>${seg('l-goal', [[1, '1 GAME'], [2, '2'], [3, '3']], c.goal)}` : ''}<label>BOTS</label>${seg('l-bots', [[0, 'NONE'], [1, '1'], [2, '2'], [3, '3']], c.bots)}<label>BOT LEVEL</label>${seg('l-lvl', LEVEL_ITEMS, c.level)}<label>WHERE</label>${seg('l-surface', SURFACES.map((s) => [s.id, s.name.toUpperCase()] as [SurfaceId, string]), c.surface)}</div>`
         : `<p class="sj-note">${modeName} · ${SURFACE_BY_ID[c.surface].name}. Waiting for the host…</p>`
     }
     <div class="sj-row-end"><button class="sj-btn ghost" data-leave>LEAVE</button>${host ? '<button class="sj-btn primary" data-start>TOSS IT!</button>' : ''}</div>`,
    'lobby',
  );
  if (host) {
    bindSeg<Mode>(el, 'l-mode', (v) => n.config({ mode: v }));
    if (el.querySelector('#l-goal')) bindSeg<number>(el, 'l-goal', (v) => n.config({ goal: v }), true);
    bindSeg<number>(el, 'l-bots', (v) => n.config({ bots: v }), true);
    bindSeg<BotLevel>(el, 'l-lvl', (v) => n.config({ level: v }));
    bindSeg<SurfaceId>(el, 'l-surface', (v) => n.config({ surface: v }));
    el.querySelector('[data-start]')!.addEventListener('click', () => n.start());
  }
  el.querySelector('[data-leave]')!.addEventListener('click', () => {
    void n.leave();
    mainMenu();
  });
}

function beginOnline(n: StickyNet, b: SjBegin): void {
  const mySeat = b.seats.findIndex((s) => s.id === n.sessionId);
  const seats: Seat[] = b.seats.map((s, i) => ({ name: s.name, kind: s.bot ? 'bot' : i === mySeat ? 'me' : 'remote', level: s.level, color: s.color }));
  startGame({ cfg: { mode: b.config.mode, goal: b.config.goal, darts: 3 }, surface: b.config.surface, seats, net: n, mySeat });
}

mainMenu();
