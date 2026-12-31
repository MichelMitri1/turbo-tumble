import './styles.css';
import * as THREE from 'three';
import { AMMO, GUNS, MAT_CAP, SQUAD, TICK, TOOL, type GadgetId, type MatId } from './sim/config';
import { BIT, coneOf, FIT, Game, idle, look, pivot, PIECES, type Ev, type Input, type Order, type Player } from './sim/game';
import { panelAt, READY, turned, type Shape } from './sim/cuts';
import { gadgetSpot, type Gadget } from './sim/gadgets';
import { RIDES, seatAt } from './sim/rides';
import { PackScreen } from './pack';
import { Eye, TILT } from './eye';
import { Yard } from './sim/yard';
import { onSettings, save, settings, settingsForm } from './settings';
import { bindFullscreenButton, isFullscreen, toggleFullscreen } from '../ui/fullscreen';
import { alpine, ground, HAMLETS, inland, roadDist, woods, type Solid } from './sim/island';
import { hitSolid, type Piece } from './sim/world';
import { nameOf } from './labels';
import { Actor, Crowd, dropModel, loadPeople, SKINS, skinOf, type Look } from './render/people';
import { Blocks, daylight, kitMesh, SceneView, studio } from './render/scene';
import type { Stand } from './render/moving';
import { GEAR, Hud, type Mark } from './hud';
import { itemPicture, portrait } from './render/icons';
import { chart } from './render/land';
import { Dock } from './net/online';
import type { Lobby } from './net/protocol';
import { Sound, type Ground } from './audio';

/** Where a match runs: here in the page, or on the server (net/online.ts). */
export interface Session {
  game: Game;
  me: number;
  /** One 30 Hz tick. */
  tick(input: Input): void;
  /** Something done once: recutting a piece, or sorting the pack. */
  order(o: Order): void;
  close(): void;
  readonly online: boolean;
  /** Set in the practice yard. */
  readonly yard?: Yard;
  /** Why the match stopped, once it has. */
  lost?: string;
  /** Who the camera is on, so the server sends their surroundings. */
  watch?: number;
}
const root = document.getElementById('game')!;
const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.info.autoReset = true;
root.append(renderer.domElement);
const camera = new THREE.PerspectiveCamera(74, 1, 0.09, 14000);
const sound = new Sound();
onSettings(() => { sound.setVolume(settings.volume); for (const k of ['guns', 'steps', 'motors', 'nature', 'cues'] as const) sound.setLevel(k, settings[k]); });
const store = { get name() { return localStorage.getItem('wf:name') ?? ''; }, set name(v: string) { localStorage.setItem('wf:name', v); }, get squads() { return localStorage.getItem('wf:squads') === '1'; }, set squads(v: boolean) { localStorage.setItem('wf:squads', v ? '1' : '0'); }, get skin() { return Number(localStorage.getItem('wf:skin') ?? 3); }, set skin(v: number) { localStorage.setItem('wf:skin', String(v)); } };
function fit(): void {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
fit();

/** Whether the mouse now speaks to us directly, without the computer speeding it up. */
let rawMouse = false, asking = false;
/** Take the mouse. Straight from the sensor where the browser allows it, since a speed-up makes the same flick land in different places. */
async function catchMouse(): Promise<void> {
  const c = renderer.domElement as HTMLCanvasElement & { requestPointerLock(o?: { unadjustedMovement?: boolean }): Promise<void> | void };
  if (document.pointerLockElement === c || asking) return;
  asking = true;
  try {
    if (settings.raw) try { await c.requestPointerLock({ unadjustedMovement: true }); rawMouse = true; return; } catch (e) { if ((e as DOMException).name !== 'NotSupportedError') return; }
    rawMouse = false;
    await c.requestPointerLock();
  } catch { /* Refused for now: the match asks again by itself. */ } finally { asking = false; }
}

class LocalSession implements Session {
  readonly online = false;
  readonly me = 0;
  readonly game: Game;
  constructor(seed: number, size = 1) { this.game = new Game(seed, [{ name: store.name || 'You', skin: store.skin, bot: false }], size); }
  tick(i: Input): void { const p = this.game.players[0]!; p.input = i; p.lag = 2 - i.k; this.game.step(); }
  order(o: Order): void { this.game.order(this.game.players[0]!, o); }
  close(): void {}
}

/** The same, with targets to shoot at and nobody else about. */
class YardSession extends LocalSession {
  readonly yard = new Yard(this.game);
  /** Which speed the mouse is on: null through a scope, where it is different again. */
  sight: 'look' | 'aim' | null = 'look';
  override tick(i: Input): void { this.yard.before(); const n = this.game.events.length; super.tick(i); this.yard.after(n, this.sight); }
}

/** Macs keep F11 for themselves more often than not. */
const FULL_KEY = /Mac/.test(navigator.platform) ? '⌘F' : 'F11';
/** Two buttons, one for the dock and one for the pause panel, made once so their labels always keep up. */
const fullButton = (cls: string) => { const b = document.createElement('button'); b.className = cls; bindFullscreenButton(b, ['Fullscreen', 'Leave fullscreen']); b.title = FULL_KEY; return b; };
const fullDock = fullButton('wf-btn wf-full'), fullPause = fullButton('wf-btn');
addEventListener('keydown', (e) => {
  if (e.code !== 'F11' && !(e.code === 'KeyF' && e.metaKey)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!e.repeat) toggleFullscreen();
}, { capture: true });
// Crouching is Ctrl, and Ctrl with W would close the tab: in fullscreen the page may keep both, along with Esc.
document.addEventListener('fullscreenchange', () => { if (isFullscreen()) void (navigator as Navigator & { keyboard?: { lock?: (k: string[]) => Promise<void> } }).keyboard?.lock?.(['Escape', 'KeyW', 'KeyT', 'KeyN', 'Tab']).catch(() => undefined); });

const SPOT = new THREE.Vector3();
const PIECE_KEYS: Record<string, number> = { KeyQ: 1, KeyF: 2, KeyC: 3, KeyV: 4 };
export class Match {
  readonly view: SceneView;
  readonly crowd: Crowd;
  readonly hud: Hud;
  readonly keys = new Set<string>();
  input: Input = idle();
  /** Presses between ticks, so a quick tap is never lost. */
  private taps = 0;
  private acc = 0;
  /** Set by tests to look from a fixed place: x, y, z, yaw, pitch, field of view. */
  pose: number[] | null = null;
  private from = new Map<number, Look>();
  private stopped = false;
  readonly eye = new Eye();
  /** Which contraption is in hand, 0–3. */
  private gearAt: GadgetId = 0;
  /** Where the trigger was pulled: the angles, and how far the picture was between two ticks. */
  private click: { yaw: number; pitch: number; k: number } | null = null;
  /** How far the last picture was between two ticks. */
  private shown = 1;
  private aiming = false;
  private emotes = false;
  /** Vehicles one tick ago, which way the one we ride pointed last frame, and how long the mouse has lain still. */
  private stood: Stand[] = [];
  private carYaw: number | null = null;
  private still = 0;
  /** Contraptions we have been told of: news of one going says only its number. */
  private known = new Map<number, Gadget>();
  /** Things to happen a moment from now. */
  private later: Array<{ t: number; f: () => void }> = [];
  private downs = 0;
  private slid = 0;
  private warm = false;
  private step = 0;
  private strides = new Map<number, number>();
  /** What the plate under the crosshair is showing, and how much longer it stays. */
  private struck = { id: -1, t: 0 };
  private was = { mode: 'ferry' as Player['mode'], floor: true, vy: 0, slide: 0, using: 0, flung: -1 };
  private bed = 0;
  private ended: HTMLElement | null = null;
  readonly bag: PackScreen;
  private pause: HTMLElement | null = null;
  private held = false;
  /** The mouse has been ours at some point, so it may be asked for again without a click. */
  private caught = false;
  /** We let go of it ourselves, for a screen that needs pointing: no reason to pause. */
  private lent = false;
  private again = 0;
  /** When the pointer last moved on a screen that needs one. */
  private stirred = 0;
  /** The piece being recut: what is wanted, how it stands, and whether the stroke in hand saws or mends. */
  private fit: { id: number; cut: number; rise: Piece['rise']; hot: number; paint: -1 | 0 | 1 } | null = null;
  private watch = -1;
  private flag: Mark | null = null;
  /** Markers squadmates have planted, by who planted them. */
  private flags = new Map<number, Mark>();
  private beat = 0;
  private fps = 60;
  private off: Array<() => void> = [];

  constructor(readonly session: Session, private leave: () => void) {
    const g = session.game;
    this.view = new SceneView(g, renderer);
    this.view.dropModel = dropModel;
    this.crowd = new Crowd(this.view.scene);
    this.hud = new Hud(root, g.world.island, { item: (i) => itemPicture(renderer, i), face: (k) => portrait(renderer, k), chart }, g.size > 1 ? g.players.filter((p) => p.team === this.me.team) : [], session.me);
    this.bag = new PackScreen(root, (l) => itemPicture(renderer, l), (o) => { session.order(o); sound.play(o.o === 'move' ? 'plan' : 'toss'); }, () => this.openBag(false), GEAR);
    this.hud.onMark = (m) => this.plant(m && { ...m, y: Math.max(0, ground(m.x, m.z)) });
    this.view.heard = (what, x, _y, z) => sound.play(what, ...this.hear(x, z));
    this.view.life.call = (what, x, _y, z) => { if (what !== 'creak') sound.play(what, ...this.hear(x, z)); };
    this.crowd.onHand = (i, what) => { const p = g.players[i]!, [d, pan] = i === session.me ? [0, 0] : this.hear(p.x, p.z); if (d < 30) sound.play(what as 'rack', d, pan); };
    this.crowd.onTip = (id, x, y, z, k) => this.view.trails.tip(id, x, y, z, k);
    this.crowd.onFade = (x, y, z) => this.view.whirl(x, y, z);
    for (const q of g.world.gadgets.values()) this.known.set(q.id, q);
    for (const d of g.drops.values()) this.view.addDrop(d);
    for (const p of g.world.pieces.values()) this.view.addPiece(p);
    g.events = [];
    const me = this.me;
    this.input.yaw = me.yaw;
    this.input.pitch = -0.25;
    const on = <K extends keyof WindowEventMap>(k: K, f: (e: WindowEventMap[K]) => void) => { addEventListener(k, f); this.off.push(() => removeEventListener(k, f)); };
    on('keydown', (e) => { if (this.playing && !/^(Escape|Meta|Alt|F\d)/.test(e.code)) this.grab(); if (!e.repeat) this.key(e.code); if (/^(Space|Tab|F\d|Digit|Control|Alt)/.test(e.code) || e.ctrlKey) e.preventDefault(); });
    on('keyup', (e) => this.keys.delete(e.code));
    on('blur', () => { this.keys.clear(); this.aiming = false; if (this.caught && this.playing) this.rest(); });
    on('mousedown', (e) => {
      if (this.ended || this.hud.mapOpen || this.bag.open || this.pause) return;
      // The very first click only takes the mouse. After that a click counts, whether or not the browser has handed it back yet.
      if (document.pointerLockElement !== renderer.domElement) { this.grab(); if (!this.caught) return; }
      if (this.me.mode === 'out') { if (e.button === 0) this.nextWatch(); return; }
      if (e.button === 1) { e.preventDefault(); this.point(); return; }
      if (this.fit && e.button === 2) { this.fit.cut = 0; sound.play('chalk'); return; }
      this.keys.add(`Mouse${e.button}`);
      if (this.fit) return;
      if (e.button === 0) {
        if (this.me.mode === 'ride' && !this.me.seat) { session.order({ o: 'honk' }); return; }
        this.taps |= BIT.fire;
        // Nothing in it and nothing to put in it: a click, and say what is missing.
        const it = this.me.slot ? this.me.items[this.me.slot - 1] : null;
        if (it?.k === 'gun' && !it.mag && !this.me.ammo[GUNS[it.id]!.ammo] && !this.input.piece) { sound.play('dry'); this.hud.say('', `Out of ${AMMO[GUNS[it.id]!.ammo].name.toLowerCase()} rounds`, 1.4); }
        // Exactly what was in the crosshair as the button went down, however long the tick takes to come.
        this.click ??= { ...this.aimed(), k: this.shown };
      }
      if (e.button === 2) { if (this.input.piece) this.nextMat(); else if (!settings.hold) this.aiming = !this.aiming; }
    });
    on('mouseup', (e) => this.keys.delete(`Mouse${e.button}`));
    on('contextmenu', (e) => e.preventDefault());
    on('mousemove', (e) => {
      if (!this.playing) { if (e.movementX || e.movementY) this.stirred = performance.now(); return; }
      const mine = document.pointerLockElement === renderer.domElement;
      if (!mine && !this.caught) return;
      const it = this.me.slot ? this.me.items[this.me.slot - 1] : null, aim = this.sighting, [a, b] = this.eye.turn(e.movementX, e.movementY, mine && rawMouse, aim, aim && it?.k === 'gun' && it.id === 'heron');
      this.input.yaw += a;
      this.input.pitch = Math.max(-TILT, Math.min(TILT, this.input.pitch + b));
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 1) this.still = 0;
    });
    const lock = () => {
      const on = document.pointerLockElement === renderer.domElement;
      if (on) { this.caught = true; this.eye.caught(); if (this.bag.open || this.hud.mapOpen || this.ended) this.lend(); else this.resume(); }
      else if (this.held && !this.lent && this.playing) this.rest();
      if (!on) this.lent = false;
      this.held = on;
    };
    document.addEventListener('pointerlockchange', lock);
    this.off.push(() => document.removeEventListener('pointerlockchange', lock));
    on('wheel', (e) => { if (this.hud.mapOpen || this.bag.open) return; if (this.fit) { this.ready(e.deltaY > 0 ? 1 : -1); return; } if (this.input.piece === 5) { this.nextGear(e.deltaY > 0 ? 1 : 3); return; } const n = 6; this.input.piece = 0; this.input.slot = (this.input.slot + (e.deltaY > 0 ? 1 : n - 1)) % n; });
    if (session.yard) this.hud.say('Practice yard', 'Nobody shoots back', 4); else this.hud.say('Windfall', 'Pick your spot, then jump', 4);
    sound.play('horn');
  }
  /** Set our own marker, and tell the squad. */
  private plant(m: Mark | null): void {
    this.flag = m;
    if (this.session.game.size > 1 && this.me.mode !== 'out') this.session.order({ o: 'mark', at: m && [m.x, m.y, m.z] });
  }
  get me(): Player { return this.session.game.players[this.session.me]!; }
  /** Down the sights: the button is held, or was pressed once, as you like it. */
  private get sighting(): boolean { return !this.me.down && this.me.helps < 0 && (settings.hold ? this.keys.has('Mouse2') : this.aiming) && !this.input.piece && !this.fit && !this.bag.open; }
  /** The aim as it stands, recoil and all. If the camera is still catching up with a step, it is turned a hair so the shot meets the crosshair. */
  private aimed(): { yaw: number; pitch: number } {
    const e = this.eye, yaw = this.input.yaw + e.side, pitch = Math.max(-TILT, Math.min(TILT, this.input.pitch + e.up)), me = this.me;
    if (Math.abs(this.off0) < 0.015 || me.mode === 'out') return { yaw, pitch };
    const d = look(yaw, pitch), l = this.at(me), o = pivot({ x: l.x, y: l.y, z: l.z, crouch: me.crouch }, yaw), h = this.session.game.world.ray(o[0], o[1] + this.off0, o[2], d[0], d[1], d[2], 220, true), t = Math.max(3, h.t);
    return { yaw, pitch: Math.atan2(d[1] * t + this.off0, Math.hypot(d[0], d[2]) * t) };
  }
  private off0 = 0;
  private nextGear(step = 1): void { const kit = this.me.kit; for (let k = 1; k <= 4; k++) { const n = ((this.gearAt + step * k) % 4) as GadgetId; if (kit[n] || k === 4) { if (n !== this.gearAt) sound.play('plan'); this.gearAt = n; return; } } }
  /** Bring out the contraptions, starting with one you have. */
  private gear(): void {
    if (this.input.piece === 5) { this.input.piece = 0; return; }
    if (!this.me.kit.some((n) => n)) { this.hud.say('', 'No contraptions yet. Look for plates, pads and braziers on the ground and in strongboxes', 2.6); return; }
    this.input.piece = 5; this.fit = null; this.aiming = false;
    if (!this.me.kit[this.gearAt]) this.nextGear();
    sound.play('plan');
  }
  private nextMat(): void { if (this.input.piece === 5) { this.nextGear(); return; } for (let k = 1; k <= 3; k++) { const m = (((this.input.mat as MatId) + k) % 3) as MatId; if (this.me.mats[m] || k === 3) { this.input.mat = m; return; } } }
  private key(code: string): void {
    if (code === 'Escape') { this.back(); return; }
    // On the ground there is little you can do: crawl, look at the chart, point, or stop holding on.
    if (this.me.down) { if (code === 'KeyX') { this.session.order({ o: 'yield' }); return; } if (!/^(Key[WASDMBY]|Bracket)/.test(code) || code === 'KeyY') return; }
    if (code === 'Tab' || code === 'KeyI') { this.openBag(!this.bag.open); return; }
    if (this.bag.open && this.bag.key(code)) return;
    if (code === 'KeyU' && this.session.yard) { this.tuneHand(); return; }
    if (code === 'KeyT') { this.recut(); return; }
    if (this.fit && code === 'KeyR') { const f = this.fit, p = this.fitting(); if (p) { if (p.piece === 'ramp') f.rise = ([0, 3, 4, 2, 1, 0, 0, 0, 0] as const)[f.rise]!; else f.cut = turned(p.piece, f.cut); sound.play('chalk'); } return; }
    const riding = this.me.mode === 'ride', digit = Number(/^Digit([1-6])$/.exec(code)?.[1] ?? 0);
    if (code === 'BracketLeft' || code === 'BracketRight') { settings.look = Math.max(0.2, Math.min(3, Math.round((settings.look + (code === 'BracketLeft' ? -0.05 : 0.05)) * 100) / 100)); save(); this.hud.say('', `Look speed ${settings.look.toFixed(2)}`, 1.2); return; }
    if (code === 'KeyY') { this.emotes = !this.emotes; return; }
    if (this.emotes && digit) { this.emotes = false; if (digit <= 4) this.session.order({ o: 'emote', n: digit }); return; }
    if (riding && code === 'KeyC') { this.session.order({ o: 'seat' }); return; }
    if (riding && (PIECE_KEYS[code] || code === 'KeyH')) return;
    if (code === 'KeyH') { this.gear(); return; }
    this.keys.add(code);
    if (code === 'Space') this.taps |= BIT.jump;
    if (code === 'KeyE') this.taps |= BIT.use;
    if (code === 'KeyR') this.taps |= BIT.reload;
    if (code === 'KeyX') this.taps |= BIT.drop;
    if (code === 'KeyM') this.chartRoom(!this.hud.mapOpen);
    if (code === 'KeyB') this.point();
    if (code === 'KeyG') this.nextMat();
    const piece = PIECE_KEYS[code];
    if (piece || digit) { this.fit = null; this.aiming = false; }
    if (piece) { sound.play('plan'); this.input.piece = this.input.piece === piece ? 0 : piece; if (this.input.piece && this.me.mats[this.input.mat as MatId] < 10) this.nextMat(); }
    if (digit) { this.input.slot = digit - 1; this.input.piece = 0; }
  }
  /** The full chart needs the mouse pointer back while it is open. */
  private chartRoom(on: boolean): void {
    if (on) this.bag.toggle(false);
    this.hud.toggleMap(on);
    this.mouse(!on);
  }
  /** Lend the mouse to a screen, or take it back. */
  private mouse(back: boolean): void { this.fit = null; if (!back) { this.keys.clear(); this.aiming = false; this.stirred = 0; this.lend(); } else if (!this.ended) this.grab(); this.veil(); }
  private lend(): void { if (document.pointerLockElement) { this.lent = true; document.exitPointerLock(); } }
  private grab(): void { void catchMouse(); }
  /** In the match itself, with nothing open that needs a pointer. */
  private get playing(): boolean { return !this.pause && !this.ended && !this.stopped && !this.bag.open && !this.hud.mapOpen; }
  private veil(): void { const c = document.documentElement.classList; c.toggle('wf-play', this.playing); c.toggle('wf-still', !this.playing && performance.now() - this.stirred > 2500); }
  /** No pointer on screen while playing, whatever the browser does with the mouse; if it was taken from us, ask for it back until it comes. */
  private keepMouse(dt: number): void {
    this.veil();
    if (this.playing && this.caught && !document.pointerLockElement && document.hasFocus() && (this.again -= dt) < 0) { this.again = 0.15; this.grab(); }
  }
  openBag(on: boolean): void {
    if (on === this.bag.open || (on && (this.ended || this.me.mode === 'out' || this.me.down))) return;
    if (on) this.hud.toggleMap(false);
    this.bag.update(this.me);
    this.bag.toggle(on, this.me.slot);
    sound.play('plan');
    this.mouse(!on);
  }
  /** Esc steps back out of whatever is open, then lets go of the mouse. */
  private back(): void { if (this.emotes) this.emotes = false; else if (this.fit) this.fit = null; else if (this.bag.open) this.openBag(false); else if (this.hud.mapOpen) this.chartRoom(false); else if (this.pause) { this.resume(); this.grab(); } else { this.rest(); document.exitPointerLock(); } }
  /** The mouse is free: the match goes on, so say so, and offer the way out. */
  private rest(): void {
    if (this.pause) return;
    this.keys.clear();
    this.fit = null;
    this.stirred = 0;
    const e = (this.pause = document.createElement('div'));
    e.className = 'wf-pause';
    e.innerHTML = '<h2>Catching your breath</h2><p>The match goes on without you, so mind the Squall.</p><button class="wf-btn main" data-a="on">Keep playing</button><button class="wf-btn" data-a="leave">Back to the dock</button>';
    e.children[2]!.after(fullPause, settingsForm((k) => { sound.unlock(); sound.sample(k); }));
    e.onclick = (q) => { const a = (q.target as HTMLElement).dataset.a; if (a === 'on') { this.resume(); this.grab(); } if (a === 'leave') this.leave(); };
    root.append(e);
  }
  private resume(): void { this.pause?.remove(); this.pause = null; if (!this.stopped) this.veil(); }

  private ours = (owner: number): boolean => this.session.game.players[owner]!.team === this.me.team;
  private fitting(): Piece | null { return (this.fit && (this.session.game.world.solids.get(this.fit.id) as Piece | undefined)) ?? null; }
  /** Start on whatever of yours is in the sights, or finish what you started. */
  private recut(): void {
    const me = this.me, g = this.session.game;
    if (this.fit) {
      const { id, cut, rise } = this.fit, p = this.fitting();
      this.fit = null;
      if (p && (cut !== p.cut || rise !== p.rise)) this.session.order({ o: 'cut', id, cut, rise });
      return;
    }
    if (me.mode !== 'ground' || me.down || this.bag.open || this.hud.mapOpen) return;
    const p = g.world.aimed(pivot(me, this.input.yaw), look(this.input.yaw, this.input.pitch), FIT + 1, this.ours);
    if (!p) { this.hud.say('', 'Look at something you built, then press T to recut it', 2); return; }
    this.input.piece = 0;
    this.fit = { id: p.id, cut: p.cut, rise: p.rise, hot: -1, paint: -1 };
    sound.play('plan');
  }
  private ready(step: number): void {
    const f = this.fit!, p = this.fitting();
    if (!p) return;
    const list = READY[p.piece], at = list.findIndex((q) => q.cut === f.cut);
    f.cut = list[(Math.max(0, at) + step + list.length) % list.length]!.cut;
    sound.play('chalk');
  }
  /** Follow the sights over the piece; while the button is down, every panel crossed is sawn out, or put back. */
  private chalk(me: Player, yaw: number, pitch: number): void {
    const f = this.fit, p = this.fitting();
    if (f && (!p || me.mode !== 'ground' || Math.hypot(Math.max(p.x0 - me.x, 0, me.x - p.x1), Math.max(p.z0 - me.z, 0, me.z - p.z1)) > FIT)) this.fit = null;
    if (!this.fit || !f || !p) { this.view.showCut(null); this.hud.recutting(null); return; }
    const s: Shape = { x0: p.x0, y0: p.y0, z0: p.z0, x1: p.x1, y1: p.y1, z1: p.z1, piece: p.piece, rise: f.rise, cut: f.cut }, o = pivot(me, yaw), d = look(yaw, pitch), t = hitSolid({ ...p, rise: f.rise }, ...o, ...d, 14);
    f.hot = t < 14 ? panelAt(s, o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t) : -1;
    if (!this.keys.has('Mouse0')) f.paint = -1;
    else if (f.hot >= 0) {
      if (f.paint < 0) f.paint = (f.cut >> f.hot) & 1 ? 0 : 1;
      const was = f.cut;
      s.cut = f.cut = f.paint ? f.cut | (1 << f.hot) : f.cut & ~(1 << f.hot);
      if (was !== f.cut) sound.play('chalk');
    }
    this.view.showCut(s, p, f.hot, this.session.game.time);
    this.hud.recutting(s);
  }
  /** Plant the marker where you are looking; look at it again to take it away. */
  private point(): void {
    const me = this.me, o = pivot(me, this.input.yaw), d = look(this.input.yaw, this.input.pitch), h = this.session.game.world.ray(o[0], o[1], o[2], d[0], d[1], d[2], 900, false);
    if (h.t >= 900) return;
    const m = { x: o[0] + d[0] * h.t, y: o[1] + d[1] * h.t, z: o[2] + d[2] * h.t };
    this.plant(this.flag && Math.hypot(this.flag.x - m.x, this.flag.z - m.z) < 5 ? null : m);
  }
  private squad(): Player[] { return this.session.game.players.filter((p) => p.team === this.me.team); }
  /** Whoever is left of the squad first, then anyone. */
  private nextWatch(): void {
    const all = this.session.game.players.filter((p) => p.mode !== 'out'), mine = all.filter((p) => p.team === this.me.team), from = mine.length ? mine : all, i = from.findIndex((p) => p.idx === this.watch);
    this.watch = from[(i + 1) % Math.max(1, from.length)]?.idx ?? this.watch;
  }
  private toScreen = (x: number, y: number, z: number): [number, number] | null => {
    const v = SPOT.set(x, y, z).project(camera);
    return v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05 ? null : [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
  };
  private sample(): Input {
    const k = this.keys, i = this.input, h = (c: string) => (k.has(c) ? 1 : 0);
    i.seq++;
    // The last of one kind is down: on to the next, or back to what was in hand.
    if (i.piece === 5 && !this.me.kit[this.gearAt]) { if (this.me.kit.some((n) => n)) this.nextGear(); else i.piece = 0; }
    i.mx = h('KeyD') - h('KeyA');
    i.mz = h('KeyW') - h('KeyS');
    const busy = !!this.fit || this.bag.open, aim = this.sighting, at = this.aimed(), c = this.click;
    i.bits = this.taps | (h('Space') ? BIT.jump : 0) | (h('ShiftLeft') && !aim ? BIT.sprint : 0) | (h('ControlLeft') || h('KeyZ') ? BIT.crouch : 0) | (aim ? BIT.aim : 0) | (h('Mouse0') && !busy ? BIT.fire : 0);
    const pulled = c && this.taps & BIT.fire;
    this.taps = 0; this.click = null;
    return { ...i, yaw: pulled ? c.yaw : at.yaw, pitch: pulled ? c.pitch : at.pitch, k: pulled ? c.k : this.shown, mat: i.piece === 5 ? this.gearAt : i.mat };
  }
  private at = (p: Player): Look => {
    const f = this.from.get(p.idx), k = this.acc / TICK;
    const mine = p.idx === this.session.me, e = this.eye, up = Math.max(-TILT, Math.min(TILT, this.input.pitch + e.up)), car = p.mode === 'ride' ? this.view.fleet.posed[p.ride] : undefined;
    const yaw = mine && p.mode !== 'out' ? this.input.yaw + e.side : f ? f.yaw + Math.atan2(Math.sin(p.yaw - f.yaw), Math.cos(p.yaw - f.yaw)) * k : p.yaw;
    if (car) { const [x, y, z] = seatAt(car, p.seat); return { x, y, z, yaw, pitch: mine ? up : p.pitch }; }
    if (!f || Math.hypot(p.x - f.x, p.z - f.z) > 12) return { x: p.x, y: p.y, z: p.z, yaw, pitch: mine ? up : p.pitch };
    return { x: f.x + (p.x - f.x) * k, y: f.y + (p.y - f.y) * k, z: f.z + (p.z - f.z) * k, yaw, pitch: mine ? up : f.pitch + (p.pitch - f.pitch) * k };
  };
  private hear(x: number, z: number): [number, number] {
    const dx = x - camera.position.x, dz = z - camera.position.z, d = Math.hypot(dx, dz);
    return [d, d > 1 ? (Math.cos(this.input.yaw) * dx - Math.sin(this.input.yaw) * dz) / d : 0];
  }
  private handle(e: Ev): void {
    const g = this.session.game, me = this.session.me, v = this.view;
    switch (e.e) {
      case 'shot': {
        const a = this.crowd.actors.get(e.p), from = a ? a.muzzle.clone() : new THREE.Vector3(...e.o), mine = e.p === me, def = GUNS[e.gun]!;
        a?.fired();
        if (e.to[0]) { const t = e.to[0], q = Math.hypot(t[0] - from.x, t[1] - from.y, t[2] - from.z) || 1; v.muzzle(from, [(t[0] - from.x) / q, (t[1] - from.y) / q, (t[2] - from.z) / q], e.gun === 'gatepost' ? 1.6 : e.gun === 'heron' ? 1.4 : 1); }
        const [d, pan] = mine ? [0, 0] : this.hear(e.o[0], e.o[2]);
        sound.shot(e.gun, d, pan);
        if (d < 220) e.to.forEach((t, i) => { v.tracer(from, t, e.gun === 'heron' ? 0.034 : e.gun === 'gatepost' ? 0.010 : e.gun === 'kettle' ? 0 : 0.019); if (d < 90) v.strike(t, from, e.m[i] ?? 5); });
        // Someone's shot going past your ear.
        if (!mine && e.to[0] && this.me.mode !== 'out') {
          const t = e.to[0], c = camera.position, ux = t[0] - e.o[0], uy = t[1] - e.o[1], uz = t[2] - e.o[2], n = ux * ux + uy * uy + uz * uz || 1, w = Math.max(0, Math.min(1, ((c.x - e.o[0]) * ux + (c.y - e.o[1]) * uy + (c.z - e.o[2]) * uz) / n));
          if (w > 0.05 && Math.hypot(e.o[0] + ux * w - c.x, e.o[1] + uy * w - c.y, e.o[2] + uz * w - c.z) < 2.6) sound.play('whizz', 0, pan);
        }
        if (a && d < 40 && e.gun !== 'kettle') {
          const spit = () => { if (a.root.parent) v.eject(a.port, a.root.rotation.y, e.gun === 'gatepost' ? 'shell' : 'casing', a.root.position.y); }, wait = e.gun === 'gatepost' ? 0.34 : e.gun === 'heron' ? 0.5 : 0;
          if (wait) this.later.push({ t: wait, f: spit }); else spit();
        }
        if (mine) this.eye.kick(def, this.me.crouch && this.me.onFloor);
        return;
      }
      case 'swing': {
        this.crowd.actors.get(e.p)?.swung();
        const p = g.players[e.p]!, [d, pan] = this.hear(p.x, p.z), mine = e.p === me;
        if (e.hit !== 2 || !e.at) { sound.play('swing', d, pan); if (mine) v.seam(null); return; }
        const s = e.id === undefined ? undefined : g.world.solids.get(e.id), clean = !!e.streak;
        sound.play((['chop', 'brick', 'metal'] as const)[e.mat ?? 0]!, d, pan);
        if (d < 60) { v.chips(e.at, [p.x, p.y + 1.4, p.z], e.mat ?? 0, clean); if (e.id !== undefined) v.shake(e.id, e.at[0] - p.x, e.at[2] - p.z); if (s?.kind === 'tree') sound.play('leaves', d, pan); }
        if (clean) sound.seam(e.streak!, d, pan);
        if (mine) {
          v.seam(e.seam ?? null);
          this.struck = { id: e.id ?? -1, t: 2.4 };
          this.jolt = clean ? 1 : 0.55;
          const at = this.toScreen(...e.at);
          if (e.gain || !(s && (s as Piece).slot)) this.hud.gain(e.mat ?? 0, e.gain ?? 0, e.streak ?? 0, this.me.mats[e.mat ?? 0]! >= MAT_CAP, (at?.[0] ?? innerWidth / 2) + 22, (at?.[1] ?? innerHeight / 2) - 26);
        }
        return;
      }
      case 'hit': {
        if (e.p === me) { const b = e.by >= 0 && e.by !== me ? g.players[e.by]! : null; this.hud.hurtFlash(b?.x, b?.z); sound.play('hurt'); this.jolt = Math.max(this.jolt, Math.min(1.6, e.dmg / 28)); }
        if (e.by === me && e.p !== me) {
          const s = new THREE.Vector3(...e.at).project(camera);
          this.hud.hit(e.dmg, e.head, e.shield, ((s.x + 1) / 2) * innerWidth + 24, ((1 - s.y) / 2) * innerHeight - 20);
          sound.play(e.head ? 'head' : e.shield ? 'ward' : 'hit');
        }
        { const b = e.by >= 0 ? g.players[e.by]! : null, q = g.players[e.p]!; if (b && b !== q) this.crowd.actors.get(e.p)?.struck(q.x - b.x, q.z - b.z, Math.min(1.6, 0.5 + e.dmg / 50)); }
        v.puff(...e.at, e.shield ? 0x8fdcec : 0xf3e3bf, e.shield ? 9 : 5);
        return;
      }
      case 'out':
        this.hud.out(g, e.p, e.by, e.how, me);
        if (e.by === me && e.p !== me) { this.hud.downed(g.players[e.p]!.name, `${++this.downs} knocked out`); sound.play('knock'); }
        this.flags.delete(e.p);
        { const q = g.players[e.p]!; if (e.p !== me) sound.play('thud', ...this.hear(q.x, q.z)); }
        if (e.p === me) { this.watch = e.by; sound.play('lose'); if (this.hud.mapOpen) this.hud.toggleMap(false); if (this.bag.open) this.openBag(false); this.fit = null; }
        if (g.players[e.p]!.team === this.me.team) {
          const left = this.squad().filter((p) => p.mode !== 'out');
          // Those of yours still on the ground go with the last one standing.
          if (left.every((p) => p.down)) { if (!left.length) this.finish(false, e.place); }
          else if (e.p === me) { const up = left.filter((p) => !p.down); this.watch = up[0]!.idx; this.hud.say('You are out', `${up.length === 1 ? `${up[0]!.name} is` : `${up.length} of your squad are`} still standing`, 4); }
        }
        return;
      case 'down': {
        const q = g.players[e.p]!, [d, pan] = this.hear(q.x, q.z), ours = q.team === this.me.team;
        const yard = !!this.session.yard;
        if (!yard) this.hud.winded(g, e.p, e.by, me, false);
        if (e.by === me && e.p !== me) { this.hud.downed(yard ? 'Down' : q.name, yard ? 'back in a moment' : 'winded, squad still standing'); sound.play('head'); }
        if (d < 60) { sound.play('thud', d, pan); v.scuff(q.x, q.y, q.z, 8, 2); }
        if (e.p === me) { sound.play('lose'); this.jolt = Math.max(this.jolt, 2.2); this.beat = 0.8; if (this.bag.open) this.openBag(false); this.fit = null; this.aiming = false; this.emotes = false; this.input.piece = 0; }
        else if (ours) { sound.play('lose'); this.hud.say(`${q.name} is winded`, 'Get to them and press E to help them up', 3.4); }
        return;
      }
      case 'help': { if (e.who < 0) return; const q = g.players[e.p]!; sound.play('help', ...this.hear(q.x, q.z)); if (e.p === me) { this.aiming = false; this.input.piece = 0; this.fit = null; } return; }
      case 'up': {
        const q = g.players[e.p]!, [d, pan] = this.hear(q.x, q.z);
        if (q.team === this.me.team) { this.hud.winded(g, e.p, e.by, me, true); sound.play('up', Math.min(d, 20), pan); }
        if (d < 60) v.puff(q.x, q.y + 0.9, q.z, 0xf6d98a, 10);
        if (e.p === me) this.hud.say('Back on your feet', 'Patch yourself up before you go again', 2.6);
        return;
      }
      case 'mark': {
        if (e.p === me || g.players[e.p]!.team !== this.me.team) return;
        if (e.at) { this.flags.set(e.p, { x: e.at[0], y: e.at[1], z: e.at[2] }); sound.play('plan'); } else this.flags.delete(e.p);
        return;
      }
      case 'win': if (e.p === me) { sound.play('win'); this.finish(true, 1); } return;
      case 'build': { v.raise(e.piece); if (e.piece.owner === me) this.crowd.actors.get(me)?.swung(); const [d, pan] = this.hear(e.piece.x0, e.piece.z0); sound.play('build', d, pan); if (d < 80) v.puff((e.piece.x0 + e.piece.x1) / 2, e.piece.y0 + 0.4, (e.piece.z0 + e.piece.z1) / 2, 0xe8d8b4, 5); return; }
      case 'gone': {
        // It has already left the world, so go by where its pieces were drawn.
        const at = v.where(e.ids[0]!), [d, pan] = at ? this.hear(at.x, at.z) : [14, 0];
        sound.play(at?.tree ? 'fell' : 'break', d, pan);
        if (e.ids.length > 2) sound.play('break', d + 6, pan);
        v.gone(e.ids);
        return;
      }
      case 'boom': { v.boom(e.at, e.r); const [d, pan] = this.hear(e.at[0], e.at[2]); sound.play('boom', d * 0.4, pan); this.jolt = Math.max(this.jolt, 3.2 / (1 + (d / 9) ** 2)); return; }
      case 'chest': this.crowd.actors.get(e.p)?.opening(); v.openChest(e.i); return;
      case 'drop': { const by = e.d.by === undefined ? null : g.players[e.d.by]!; if (by && by.mode === 'ground') this.crowd.actors.get(by.idx)?.gesture('toss'); v.addDrop(e.d, by ?? undefined); return; }
      case 'door': {
        const p = g.world.solids.get(e.id) as Piece | undefined;
        v.swing(e.id, e.k, e.way);
        this.crowd.actors.get(e.p)?.gesture('push');
        if (p) sound.play(e.way ? 'open' : 'shut', ...this.hear((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2));
        return;
      }
      case 'cut': {
        const p = g.world.solids.get(e.id) as Piece | undefined;
        if (!p) return;
        const [d, pan] = this.hear((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2);
        v.recut(p, d < 60);
        sound.play('saw', d, pan);
        return;
      }
      case 'took': v.removeDrop(e.id); this.crowd.actors.get(e.p)?.gesture('take'); if (e.p === me) sound.play('pick'); return;
      case 'cured': if (e.p === me) sound.play('drink'); return;
      case 'squall': this.hud.say(e.closing ? 'The Squall is closing' : 'The Squall has settled', e.closing ? 'Get inside the dashed ring' : ''); if (e.closing) sound.play('horn'); return;
      case 'dent': { const s = g.world.solids.get(e.id); if (s) v.dent(s); return; }
      case 'set': { this.known.set(e.g.id, e.g); v.gear.set(e.g.id, g.time); sound.play('board', ...this.hear(e.g.x, e.g.z)); this.crowd.actors.get(e.g.owner)?.gesture('place'); return; }
      case 'unset': { const q = this.known.get(e.id); this.known.delete(e.id); if (q) { v.gear.unset(q); const [d, pan] = this.hear(q.x, q.z); if (d < 60) sound.play('break', d + 4, pan); } return; }
      case 'spring': {
        const q = this.known.get(e.id); if (!q) return;
        const [d, pan] = this.hear(q.x, q.z), a = this.crowd.actors.get(e.p);
        v.gear.spring(e.id, e.k, g.time);
        if (e.k < 2) { sound.play(e.k ? 'thorns' : 'click', d, pan); return; }
        sound.play(q.kind === 1 ? 'gust' : 'spring', d, pan);
        if (q.kind === 1) { v.gust(q.x, q.y, q.z); a?.flung(); } else v.scuff(q.x, q.y + 0.2, q.z, 6, 2);
        if (e.p === me) this.jolt = Math.max(this.jolt, 0.8);
        return;
      }
      case 'ride': {
        const r = g.world.rides[e.id]!, [d, pan] = this.hear(r.x, r.z), into = e.seat >= 0;
        sound.play('board', d, pan);
        if (e.p !== me) return;
        this.aiming = false; this.input.piece = 0; this.fit = null; this.keys.delete('Mouse0');
        if (into && e.was < 0) { this.carYaw = null; this.still = 9; this.hud.say(RIDES[r.kind]!.name, e.seat ? 'Lean out and shoot, or press C to change seats' : 'Shift lets the steam out, Space holds the brake', 2.6); }
        return;
      }
      case 'wreck': { const r = g.world.rides[e.id]!; v.scuff(r.x, r.y + 0.3, r.z, 14, 5, 0x5a4a40); return; }
      case 'ram': { v.fleet.ram(e.id, e.v); const [d, pan] = this.hear(e.at[0], e.at[2]); sound.play('crash', d + Math.max(0, 14 - e.v), pan); v.strike(e.at, camera.position, 2); v.scuff(...e.at, 8, 3); if (this.me.ride === e.id && this.me.mode === 'ride') this.jolt = Math.max(this.jolt, Math.min(3, e.v * 0.18)); return; }
      case 'honk': { const r = g.world.rides[e.id]!; v.fleet.honk(e.id); sound.play('honk', ...this.hear(r.x, r.z)); return; }
      case 'emote': { const p = g.players[e.p]!; if (e.n) sound.play('emote', ...this.hear(p.x, p.z)); return; }
    }
  }
  /** Take the yard's advice on how fast the mouse should be. */
  private tuneHand(): void {
    const h = this.session.yard!.hand, k = (['look', 'aim'] as const).find((q) => (h.advice(q)?.by ?? 1) !== 1);
    if (!k) return;
    settings[k] = Math.max(0.2, Math.min(k === 'look' ? 3 : 2, Math.round(settings[k] * h.advice(k)!.by * 100) / 100));
    h.found[k].length = 0;
    save(); sound.play('up');
    this.hud.say('', `${k === 'look' ? 'Look' : 'Aiming'} speed ${settings[k].toFixed(2)}`, 1.6);
  }
  private finish(won: boolean, place: number, why = ''): void {
    if (this.ended) return;
    const squad = this.session.game.size > 1;
    this.hud.toggleMap(false);
    this.bag.toggle(false);
    this.resume();
    this.fit = null;
    const e = (this.ended = document.createElement('div'));
    e.className = 'wf-end';
    e.innerHTML = why ? `<h2>${why}</h2><p>${this.me.kills} knocked out</p><button class="wf-btn main" data-a="leave">Back to the dock</button>` : `<h2>${won ? (squad ? 'Last squad standing' : 'Last one standing') : `${squad ? 'Your squad finished' : 'Finished'} ${place}${['th', 'st', 'nd', 'rd'][place % 100 > 10 && place % 100 < 14 ? 0 : place % 10] ?? 'th'}`}</h2><p>${squad ? `${this.squad().reduce((n, p) => n + p.kills, 0)} knocked out between you, ${this.me.kills} by you` : `${this.me.kills} knocked out`}</p>${won ? '' : '<button class="wf-btn" data-a="watch">Keep watching</button>'}<button class="wf-btn main" data-a="leave">Back to the dock</button>`;
    e.onclick = (ev) => { const a = (ev.target as HTMLElement).dataset.a; if (a === 'watch') e.classList.add('wf-min'), (e.style.background = 'none'), (e.style.placeContent = 'end center'), (e.style.paddingBottom = '24px'), e.querySelectorAll('h2,p,[data-a=watch]').forEach((q) => q.remove()); if (a === 'leave') this.leave(); };
    document.exitPointerLock();
    root.append(e);
  }

  /** Your sights: name and health of what you strike, or of anything close, damaged or built. */
  private sight(me: Player, yaw: number, pitch: number, dt: number): void {
    const w = this.session.game.world, st = this.struck;
    st.t -= dt;
    let s = null as Solid | null;
    this.warm = false;
    if (me.mode === 'ground') {
      const o = pivot(me, yaw), d = look(yaw, pitch), h = w.ray(o[0], o[1], o[2], d[0], d[1], d[2], 260, true), q = h.t < 40 ? h.solid : null, b = this.session.game.bodyRay(me, o, d, h.t);
      this.warm = !!b && b.p.team !== me.team;
      if (q && (h.t < TOOL.range + 1.6 || q.hp < q.max || ((q as Piece).slot && h.t < 24))) s = q;
      if (!s && st.t > 0) s = w.solids.get(st.id) ?? null;
    }
    const p = s as Piece | null;
    this.hud.target(this.fit ? null : s && { id: s.id, name: nameOf(s, w.island), hp: s.hp, max: s.max, mat: s.mat }, !!p?.slot && this.ours(p.owner) && Math.hypot(Math.max(p.x0 - me.x, 0, me.x - p.x1), Math.max(p.z0 - me.z, 0, me.z - p.z1)) < FIT);
  }
  private under(x: number, y: number, z: number): Ground {
    const s = this.session.game.world.footing(x, z, y);
    // Indoors the finish of the floor decides: boards, carpet, steel, or stone and tile.
    if (s?.ax === 2 && s.fa) return [13, 20, 21, 22, 30].includes(s.fa) ? 'wood' : s.fa === 28 ? 'soft' : s.fa === 27 || s.fa === 18 ? 'metal' : 'hard';
    if (s) return s.kind === 'rock' ? 'hard' : s.kind === 'awning' || s.kind === 'prop' || s.kind === 'crate' ? (s.mat === 2 ? 'metal' : 'wood') : s.surf === 0 ? 'wood' : s.surf === 2 ? 'metal' : s.surf === 12 ? 'snow' : 'hard';
    return y > 48 && alpine(x, z) > 0.3 ? 'snow' : roadDist(x, z) < 3.6 || Math.hypot(x - 60, z + 70) < 92 ? 'gravel' : 'soft';
  }
  /** Birdsong inland, surf by the shore, wind in the trees, steam by the engine, cloth by the flags. */
  private beds(x: number, y: number, z: number): void {
    const shore = inland(x, z), high = Math.max(0, y - ground(x, z)), low = Math.max(0, 1 - high / 60), e = this.view.life.engine, wood = woods(x, z), town = HAMLETS.some((h) => Math.hypot(h.x - x, h.z - z) < 45) || Math.hypot(x - 60, z + 70) < 90;
    sound.setBed('surf', 0.42 * low * Math.max(0, Math.min(1, 1 - (shore - 5) / 75)) * Math.max(0.25, Math.min(1, 1 + (shore + 60) / 200)));
    sound.setBed('birds', 0.30 * low * Math.min(1, Math.max(0, (shore - 20) / 60)) * (0.4 + 0.6 * wood) * (alpine(x, z) > 0.4 ? 0.15 : 1));
    sound.setBed('boughs', 0.05 + 0.20 * low * wood + Math.max(0, Math.min(0.12, (y - 40) / 300)));
    sound.setBed('flag', town ? 0.07 * low : 0);
    sound.setBed('steam', 0.4 / (1 + (Math.hypot(e.x - x, e.y - y, e.z - z) / 9) ** 2));
  }
  /** A knock of the camera when the hook bites. */
  private jolt = 0;
  private ears = 0;

  frame(dt: number): void {
    if (this.stopped) return;
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.04;
    this.keepMouse(dt);
    const s = this.session, g = s.game, v = this.view, e = this.eye, inp = this.input;
    if (s.yard) { s.yard.watch(performance.now() / 1000, inp.yaw); this.hud.practice(s.yard, settings); }
    this.acc = Math.min(this.acc + dt, 0.2);
    while (this.acc >= TICK) {
      this.acc -= TICK;
      for (const p of g.players) this.from.set(p.idx, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch });
      this.stood = g.world.rides.map((r) => ({ x: r.x, y: r.y, z: r.z, yaw: r.yaw, pitch: r.pitch, roll: r.roll, steer: r.steer }));
      s.tick(this.sample());
      const ev = g.events;
      g.events = [];
      for (const q of ev) this.handle(q);
    }
    const now = g.time + this.acc;
    this.shown = this.acc / TICK;
    if (this.later.length) { for (const q of this.later) if ((q.t -= dt) <= 0) q.f(); this.later = this.later.filter((q) => q.t > 0); }
    if (s.lost && !this.ended) this.finish(false, 0, s.lost);
    v.fleet.pose(this.stood, this.shown, dt, now);
    e.settle(dt);
    const me = this.me;
    let who = me;
    if (me.mode === 'out') { const w = g.players[this.watch]; if (!w || w.mode === 'out') this.nextWatch(); who = g.players[this.watch] ?? me; }
    s.watch = who.idx;
    const mine = who === me, car = who.mode === 'ride' ? v.fleet.posed[who.ride] : undefined, driving = !!car && who.seat === 0;
    // ---- what you ride carries your view round with it; leave the mouse alone and it settles behind
    if (mine && car) {
      const wrap = (n: number) => Math.atan2(Math.sin(n), Math.cos(n)), fast = Math.hypot(car.vx, car.vz);
      if (this.carYaw !== null) inp.yaw += wrap(car.yaw - this.carYaw);
      this.carYaw = car.yaw; this.still += dt;
      const pull = driving && this.still > 1.1 ? (fast > 1.5 ? 2.4 : this.still > 9 && this.still < 10.2 ? 5 : 0) : 0;
      if (pull) { const k = 1 - Math.exp(-dt * pull); inp.yaw += wrap(car.yaw - inp.yaw) * k; inp.pitch += (-0.17 - inp.pitch) * k; }
    } else this.carYaw = null;
    const l = this.at(who), yaw = l.yaw, pitch = l.pitch, speed = Math.hypot(who.vx, who.vz);
    const it = who.slot && !who.down && who.helps < 0 ? who.items[who.slot - 1] : null, gun = it?.k === 'gun' && !driving ? GUNS[it.id]! : null;
    const aim = mine && !!gun && this.sighting && (who.mode === 'ground' || !!car), scoped = aim && gun.id === 'heron' && !who.reload;
    const dive = who.mode === 'dive', kite = who.mode === 'kite', ferry = who.mode === 'ferry', steep = dive ? Math.max(0, Math.min(1, (-who.vy - 25) / 11)) : 0, sliding = who.mode === 'ground' && who.slide > 0, run = who.onFloor && speed > 5.5 && who.mode === 'ground', bank = kite || dive ? this.crowd.actors.get(who.idx)?.bank ?? 0 : 0;
    e.ease(dt, ferry ? 34 : driving ? [7.2, 9.0, 6.0][car.kind]! + speed * 0.05 : car ? 4.4 : kite ? 7.6 : dive ? 6.2 + steep * 1.4 : scoped ? 0 : aim ? 1.35 : inp.piece && mine ? 4.1 : 3.5,
      aim && !(gun.id === 'heron' && !scoped) ? gun.zoom : 1, driving ? 1 + 0.17 * Math.min(1, speed / 30) : dive ? 1.05 + 0.18 * steep : kite ? 1.06 : sliding ? 1.10 : run && !aim ? 1.05 : 1,
      kite || dive ? -bank * 0.30 : driving ? -car.steer * Math.min(1, speed / 16) * 0.05 : sliding ? 0.018 : 0, aim || e.dist < 2.4 ? 19 : kite || dive || driving ? 5 : 11);
    const pv: [number, number, number] = ferry ? [l.x, l.y + 4, l.z] : driving ? [car.x, car.y + RIDES[car.kind]!.top + 0.95, car.z] : pivot({ x: l.x, y: l.y, z: l.z, crouch: who.crouch }, yaw), d = look(yaw, pitch);
    const lift = e.rise(l.y, who.crouch, who.onFloor || driving, dt);
    this.off0 = ferry || kite || dive ? 0 : lift;
    pv[1] += this.off0;
    const wall = ferry ? { t: 99 } : g.world.ray(pv[0], pv[1], pv[2], -d[0], -d[1], -d[2], e.dist + 0.25, false);
    let back = ferry ? e.dist : e.back(Math.max(0.12, wall.t - 0.2), dt);
    if (s instanceof YardSession) s.sight = scoped ? null : aim ? 'aim' : 'look';
    if (scoped) back = Math.min(back, e.dist);
    // Indoors it stays indoors, rather than slipping out through a window.
    if (!ferry && v.indoors(pv[0], pv[1], pv[2])) while (back > 0.3 && !v.indoors(pv[0] - d[0] * back, pv[1] - d[1] * back, pv[2] - d[2] * back)) back -= 0.1;
    // Close to the ground it comes in rather than up, or the crosshair would leave the line of fire.
    while (back > 0.3 && pv[1] - d[1] * back < ground(pv[0] - d[0] * back, pv[2] - d[2] * back) + 0.22) back -= 0.12;
    this.jolt *= Math.exp(-dt * 11);
    // A knock leans the picture and shoves it back; it never turns it, so what is in the crosshair stays there.
    const knock = this.jolt * settings.shake;
    camera.position.set(pv[0] - d[0] * (back + knock * 0.03), pv[1] - d[1] * (back + knock * 0.03) - knock * 0.012, pv[2] - d[2] * (back + knock * 0.03));
    camera.position.y = Math.max(camera.position.y, 0.3);
    camera.rotation.set(pitch, yaw, e.roll + knock * 0.011 * Math.cos(now * 38), 'YXZ');
    if (Math.abs(camera.fov - e.fov) > 0.01) { camera.fov = e.fov; camera.updateProjectionMatrix(); }

    if (this.pose) { const [x, y, z, a, b, f] = this.pose as [number, number, number, number, number, number]; camera.position.set(x, y, z); camera.rotation.set(b, a, 0, 'YXZ'); camera.fov = f; camera.updateProjectionMatrix(); e.fov = f; }
    const piece = mine && !car && !who.down && who.helps < 0 ? inp.piece : 0, on = me.mode === 'ground' && mine;
    this.crowd.update(g.players, this.at, camera.position, who.idx, dt, mine ? (this.fit ? 1 : piece === 5 ? 5 + this.gearAt : piece) : who.input.piece, (x, z, y) => g.world.support(x, z, y), v.fleet.posed);
    this.crowd.actors.get(who.idx)?.hide(!this.pose && !driving && ((scoped && e.dist < 0.7) || back < 0.3));
    v.showGhost(on && piece > 0 && piece < 5 && me.mats[inp.mat as MatId] >= 10 ? g.world.plan(PIECES[piece - 1]!, me.x, me.y, me.z, yaw, pitch) : null);
    v.showGear(on && piece === 5 && me.kit[this.gearAt] ? gadgetSpot(g.world, this.gearAt, pivot(me, yaw), d, me.y, yaw) : null);
    this.chalk(me, yaw, pitch);
    this.bag.update(me);
    v.update(dt, camera, new THREE.Vector3(l.x, l.y, l.z), now);
    this.noises(who, l, dt, speed);
    if (mine && !this.ended) this.sight(me, yaw, pitch, dt); else { this.hud.target(null); this.warm = false; }
    const dust = Math.hypot(l.x - g.squall.x, l.z - g.squall.z) > g.squall.r;
    sound.setWind(dive || kite ? Math.min(0.55, 0.10 - who.vy * 0.012 + Math.abs(bank) * 0.14) : driving ? Math.min(0.24, speed * 0.008) : dust ? 0.3 : 0.03);
    const cone = gun ? coneOf(who, gun, aim) : 0;
    this.hud.update(g, who, dt, {
      piece, mat: inp.mat as MatId, gear: this.gearAt, spread: (Math.tan(cone) / Math.tan((e.fov * Math.PI) / 360)) * innerHeight * 0.5, kind: gun ? gun.id : '', aim, warm: this.warm, scope: scoped && e.dist < 0.7,
      car: car ? { kind: car.kind, v: speed, hp: car.hp / RIDES[car.kind]!.hp, steam: car.steam, driver: driving, free: car.seats.includes(-1) } : null, emotes: this.emotes, dust,
      yaw, fps: Math.round(this.fps / 5) * 5, mark: this.flag, marks: [...this.flags].map(([p, m]) => ({ p, ...m })), crowd: g.sides, spectating: !mine, screen: this.toScreen,
    });
    v.render(camera, now);
  }
  /** Everything heard because somebody moved: feet, slides, landings, the kite, engines. */
  private noises(who: Player, l: Look, dt: number, speed: number): void {
    const g = this.session.game, v = this.view, b = this.was, mine = who === this.me, wet = l.y < -0.2;
    if (who.onFloor && speed > 1 && who.mode === 'ground' && !who.slide) {
      this.step += dt * speed;
      if (this.step > (speed > 5 ? 1.75 : 1.25)) { this.step = 0; if (wet) { sound.play('splash'); v.scuff(l.x, l.y, l.z, 5, 1.4); } else sound.step(this.under(l.x, l.y, l.z), who.crouch ? 0.3 : speed > 5 ? 0.9 : 0.62); }
    }
    if (who.slide > 0 && who.mode === 'ground') { if (b.slide <= 0) sound.play('slide'); if ((this.slid -= dt) < 0) { this.slid = 0.05; v.scuff(l.x, l.y, l.z, 2, 1.3); } }
    if (mine && who.mode !== b.mode) {
      if (who.mode === 'dive') sound.play('swing');
      if (who.mode === 'kite') sound.play('kite');
      if (b.mode === 'kite' && who.mode === 'ground') { v.scuff(l.x, l.y, l.z, 10, 2.2); this.eye.land(9); sound.play('thud', 0); }
    }
    if (mine && who.mode === 'ground' && b.mode === 'ground') {
      if (!who.onFloor && b.floor && who.vy > 2 && who.vy < 9) sound.play('jump');
      if (who.onFloor && !b.floor) {
        this.eye.land(-b.vy);
        if (wet) sound.play('splash'); else sound.step(this.under(l.x, l.y, l.z), 1.1);
        if (b.vy < -7) v.scuff(l.x, l.y, l.z, Math.min(14, Math.round(-b.vy)), Math.min(3, -b.vy * 0.17));
        if (b.vy < -9) sound.play('thud', 0);
      }
    }
    if (mine && who.using > 0 && b.using <= 0) sound.play('emote');
    // Your own heart, quicker as you fade.
    if (mine && who.down && (this.beat -= dt) < 0) { this.beat = 0.62 + who.hp * 0.007; sound.play('beat'); }
    this.was = { mode: who.mode, floor: who.onFloor, vy: who.vy, slide: who.slide, using: who.using, flung: who.flung };
    // Other people can be heard coming.
    for (const p of g.players) {
      if (p === who || p.mode !== 'ground' || !p.onFloor || Math.abs(p.x - l.x) > 32 || Math.abs(p.z - l.z) > 32) continue;
      const q = Math.hypot(p.vx, p.vz), k = q < 1 ? 0 : (this.strides.get(p.idx) ?? 0) + dt * q;
      if (p.slide > 0) { if (Math.random() < dt * 20) v.scuff(p.x, p.y, p.z, 2, 1.3); continue; }
      this.strides.set(p.idx, k > 1.75 ? 0 : k);
      if (k > 1.75) { const [d, pan] = this.hear(p.x, p.z); if (p.y < -0.2) { sound.play('splash', d, pan); v.scuff(p.x, p.y, p.z, 4, 1.3); } else sound.step(this.under(p.x, p.y, p.z), p.crouch ? 0.35 : 1.15, d, pan); }
    }
    if ((this.ears -= dt) < 0) {
      this.ears = 0.06;
      sound.engines(g.world.rides.filter((r) => r.seats[0]! >= 0 && r.hp > 0 && Math.abs(r.x - l.x) < 120 && Math.abs(r.z - l.z) < 120).map((r) => { const [d, pan] = this.hear(r.x, r.z), i = g.players[r.seats[0]!]!.input; return { id: r.id, kind: r.kind, d: r.id === who.ride && who.mode === 'ride' ? 0 : d, pan, v: Math.hypot(r.vx, r.vz), push: i.mz > 0 ? (r.steam < 0.98 && i.bits & BIT.sprint ? 1 : 0.6) : 0 }; }));
    }
    if ((this.bed -= dt) < 0) { this.bed = 0.4; this.beds(camera.position.x, camera.position.y, camera.position.z); }
  }
  close(): void {
    this.stopped = true;
    for (const k of ['birds', 'boughs', 'surf', 'steam', 'flag'] as const) sound.setBed(k, 0);
    sound.setWind(0);
    sound.engines([]);
    for (const f of this.off) f();
    document.documentElement.classList.remove('wf-play', 'wf-still');
    this.hud.dispose();
    this.bag.dispose();
    this.resume();
    this.ended?.remove();
    this.session.close();
    for (const a of this.crowd.actors.values()) a.dispose();
    this.view.scene.traverse((o) => { const m = o as THREE.InstancedMesh; if (m.isInstancedMesh) m.dispose(); });
    document.exitPointerLock();
  }
}

/** The dock: name, outfit, and the way into a match. */
class Menu {
  private box = document.createElement('div');
  private scene = new THREE.Scene();
  private actor: Actor | null = null;
  private pose: Player;
  private t = 0;
  private shown = 0;
  constructor(private go: (how: 'solo' | 'yard' | 'quick' | 'host' | 'join', code: string) => Promise<void>) {
    this.pose = new Game(1, []).players[0]!;
    Object.assign(this.pose, { mode: 'ground', onFloor: true, vx: 0, vz: 0, slot: 0, bot: null });
    // The dock: planks over the water, a few things waiting to be loaded.
    const s = this.scene, sun = daylight(s, renderer), c = sun.shadow.camera, deck = new Blocks(60, true);
    s.fog = new THREE.Fog(0x7590a4, 0.004, 0.03);
    c.left = c.bottom = -7; c.right = c.top = 7; c.near = 1; c.far = 40;
    sun.position.set(6, 9, 11);
    let id = 0;
    const plank = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, surf: number, col: number) => deck.add({ id: id++, x0, y0, z0, x1, y1, z1, rise: 0, mat: 0, hp: 1, max: 1, tint: 0, kind: 'slab', surf, inn: 0 }, col);
    for (let i = 0; i < 26; i++) plank(-4.6 + i * 0.36, -0.09, -4.2 + (i % 3) * 0.05, -4.26 + i * 0.36, 0, 2.4 + (i % 4) * 0.04, 0, [0xb08a62, 0xa57f58, 0xb8946c][i % 3]!);
    for (const [x, z] of [[-3.6, -3.6], [3.6, -3.6], [-3.6, 1.6], [3.6, 1.6]] as const) plank(x - 0.17, -2, z - 0.17, x + 0.17, 0.85, z + 0.17, 0, 0x7a5a40);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0c3f49, roughness: 0.16 }));
    sea.position.y = -0.9;
    s.add(deck.group, sea);
    for (const [k, x, z, r] of [['barrels', -2.35, -1.7, 0.4], ['crate', 2.5, -2.0, 0.3], ['streetlamp', -3.2, -2.9, 0.5], ['trunk', 1.35, -1.5, -0.45], ['trunklid', 1.35, -1.5, -0.45], ['skiff', 5.6, -3.4, 0.5]] as const) { const m = kitMesh(k); m.position.set(x, k === 'skiff' ? -0.85 : 0, z); m.rotation.y = r; s.add(m); }
    this.box.className = 'wf-menu';
    this.box.innerHTML = `<section class="wf-panel"><h1>Windfall</h1><p>A hundred people jump off a flying ferry. The Squall closes in. One is left standing.</p>
<label>Your name<input id="wf-name" maxlength="16" autocomplete="off" placeholder="You"></label>
<div class="wf-sides" role="group" aria-label="Sides"><button data-side="0">On your own</button><button data-side="1">Squads of ${SQUAD}</button></div>
<button class="wf-btn main" data-go="solo">Play with 99 bots</button>
<button class="wf-btn" data-go="quick">Find an online lobby</button>
<div class="wf-row"><button class="wf-btn" data-go="host">Host with friends</button><button class="wf-btn" data-go="yard">Practice yard</button></div>
<div class="wf-row"><label>Room code<input id="wf-code" maxlength="6" autocomplete="off" autocapitalize="characters"></label><button class="wf-btn" data-go="join" style="align-self:end">Join room</button></div>
<div class="wf-err" role="status"></div>
<details class="wf-more"><summary>Aim, sound and view</summary></details><div class="wf-keys"><b>WASD</b><span>Move, Shift to sprint, Ctrl to crouch or slide</span><b>Mouse</b><span>Left to use, right to aim</span><b>1–6</b><span>Hook and your five items</span><b>Q F C V</b><span>Wall, floor, ramp, roof</span><b>G</b><span>Switch building material</span><b>H</b><span>Traps, pads and braziers, G for the next</span><b>E R X</b><span>Take, drive or help a mate up, reload, drop</span><b>Tab</b><span>Open your pack</span><b>T</b><span>Recut something you built</span><b>M B</b><span>Chart, place a marker</span><b>Y [ ]</b><span>Do a turn, slower or faster look</span><b>${FULL_KEY}</b><span>Fullscreen</span></div></section>
<section class="wf-locker"><header><h2>Locker</h2><span id="wf-worn"></span></header><div class="wf-skins">${SKINS.map((k, i) => `<button data-skin="${i}"><img alt="">${k.name}<i style="background:linear-gradient(100deg,${k.a} 58%,${k.b} 58%)"></i></button>`).join('')}</div></section>`;
    this.box.append(fullDock);
    this.box.querySelector('.wf-more')!.append(settingsForm((k) => { sound.unlock(); sound.sample(k); }));
    root.append(this.box);
    const name = this.box.querySelector<HTMLInputElement>('#wf-name')!;
    name.value = store.name;
    name.onchange = () => (store.name = name.value.trim());
    this.box.onclick = (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      sound.unlock();
      if (b.dataset.side) { store.squads = b.dataset.side === '1'; this.sides(); }
      if (b.dataset.skin) { store.skin = Number(b.dataset.skin); this.wear(); }
      if (b.dataset.go) {
        store.name = name.value.trim();
        this.box.querySelectorAll('button').forEach((q) => (q.disabled = true));
        void this.go(b.dataset.go as 'solo', this.box.querySelector<HTMLInputElement>('#wf-code')!.value.trim().toUpperCase()).catch((err: Error) => { this.box.querySelector('.wf-err')!.textContent = err.message || 'Could not reach the server.'; this.box.querySelectorAll('button').forEach((q) => (q.disabled = false)); });
      }
    };
    this.sides();
    this.wear();
  }
  private sides(): void { this.box.querySelector('[data-go=quick]')!.textContent = store.squads ? 'Find an online squad' : 'Find an online lobby'; this.box.querySelectorAll<HTMLElement>('[data-side]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.side === '1') === store.squads))); }
  private wear(): void {
    this.actor?.dispose();
    this.actor = new Actor(skinOf(store.skin));
    this.actor.rest = true;
    this.scene.add(this.actor.root);
    this.box.querySelectorAll<HTMLElement>('[data-skin]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.skin) === store.skin)));
    this.box.querySelector('#wf-worn')!.textContent = `Wearing ${skinOf(store.skin).name}`;
  }
  frame(dt: number): void {
    this.t += dt;
    // One outfit photographed per frame, so the dock opens at once.
    if (this.shown < SKINS.length) { this.box.querySelector<HTMLImageElement>(`[data-skin="${this.shown}"] img`)!.src = portrait(renderer, this.shown); this.shown++; }
    this.actor?.update(this.pose, { x: 0, y: 0, z: 0, yaw: Math.PI + Math.sin(this.t * 0.35) * 0.55, pitch: 0 }, dt, 0);
    const wide = innerWidth > 760;
    camera.fov = 38;
    camera.position.set(wide ? -0.62 : 0, 1.12, 5.5);
    camera.rotation.set(wide ? -0.185 : -0.06, 0, 0);
    camera.updateProjectionMatrix();
    studio(renderer).post.render(this.scene, camera, this.t);
  }
  say(text: string): void { this.box.querySelector('.wf-err')!.textContent = text; }
  /** The panel while a lobby fills. */
  waiting(d: Dock): void {
    const p = document.createElement('section');
    p.className = 'wf-wait';
    p.innerHTML = '<h2></h2><p class="wf-code"></p><div class="wf-who"></div><p class="wf-fill"></p><label class="tick" hidden><input type="checkbox" data-w="doors"><span>Let other people join</span></label><div class="wf-row"><button class="wf-btn main" data-w="go">Leave now</button><button class="wf-btn" data-w="back">Back out</button></div>';
    const q = <T extends HTMLElement = HTMLElement>(s: string) => p.querySelector<T>(s)!;
    d.onLobby = (l) => {
      const n = l.people.length, mine = l.people.find((k) => k.id === d.me)?.side ?? 0, host = l.hosted && l.host === d.me;
      q('h2').textContent = l.open ? `The ferry leaves in ${l.left}` : 'Waiting on the dock';
      q('.wf-code').innerHTML = l.hosted ? `Room code <b>${d.code}</b>` : '';
      const name = (k: Lobby['people'][number]) => { const e = document.createElement('li'); e.textContent = k.name; if (k.id === d.me) e.className = 'me'; return e; };
      if (!l.squads) { const u = document.createElement('ul'); u.append(...l.people.map(name)); q('.wf-who').replaceChildren(u); }
      else {
        // Your own squad first, then the others; one more, empty, for whoever wants to start afresh.
        const used = [...new Set(l.people.map((k) => k.side))].sort((a, b) => (a === mine ? -1 : b === mine ? 1 : a - b));
        let spare = 0; while (used.includes(spare)) spare++;
        const boxes = used.map((side) => {
          const e = document.createElement('section'), u = document.createElement('ul'), who = l.people.filter((k) => k.side === side);
          e.innerHTML = `<h3>${side === mine ? 'Your squad' : 'Another squad'}</h3>`;
          const free = SQUAD - who.length;
          u.append(...who.map(name));
          if (free) u.append(Object.assign(document.createElement('li'), { className: 'bot', textContent: side === mine ? `${free} ${free === 1 ? 'place' : 'places'} left, or ${free === 1 ? 'a bot' : 'bots'}` : `${free} ${free === 1 ? 'place' : 'places'} left` }));
          if (side !== mine && who.length < SQUAD) e.firstElementChild!.append(Object.assign(document.createElement('button'), { className: 'wf-btn', textContent: 'Join them' }));
          e.querySelector('button')?.setAttribute('data-squad', String(side));
          e.append(u);
          return e;
        });
        if (l.people.filter((k) => k.side === mine).length > 1 && spare < 25) boxes.push(Object.assign(document.createElement('section'), { innerHTML: `<button class="wf-btn" data-squad="${spare}">Start another squad</button>` }));
        q('.wf-who').replaceChildren(...boxes);
      }
      q('.wf-fill').textContent = `${n} ${n === 1 ? 'person' : 'people'} and ${100 - n} bots${l.squads ? `, in squads of ${SQUAD}` : ''}`;
      q('[data-w=go]').hidden = !host;
      q('.tick').hidden = !host;
      q<HTMLInputElement>('[data-w=doors]').checked = l.open;
    };
    p.onclick = (e) => { const t = e.target as HTMLElement, w = t.dataset.w; if (t.dataset.squad) d.side(Number(t.dataset.squad)); if (w === 'go') d.go(); if (w === 'doors') d.doors((t as HTMLInputElement).checked); if (w === 'back') { d.leave(); openMenu(); } };
    this.box.querySelector('.wf-panel')!.replaceWith(p);
  }
  close(): void { this.actor?.dispose(); this.box.remove(); }
}

let screen: Match | Menu | null = null;
export function startMatch(s: Session): Match {
  screen?.close();
  const m = new Match(s, openMenu);
  if (s.yard) Object.assign(m.input, { slot: 1, yaw: Yard.yaw, pitch: -0.04 });
  screen = m;
  Object.assign(window, { __wf: { match: m, renderer, post: studio(renderer).post, camera, BIT, MAT_CAP } });
  return m;
}
function openMenu(): void {
  screen?.close();
  const menu: Menu = (screen = new Menu(async (how, code) => {
    if (how === 'yard') { startMatch(new YardSession(1077)); void catchMouse(); return; }
    if (how === 'solo') { startMatch(new LocalSession((Math.random() * 1e9) | 0, store.squads ? SQUAD : 1)); void catchMouse(); return; }
    const d = new Dock();
    await d.enter(how, code, store.name || 'You', store.skin, store.squads);
    menu.waiting(d);
    d.onStart = (s) => { startMatch(s); void catchMouse(); };
    d.onClosed = (why) => { if (screen === menu) { openMenu(); (screen as Menu).say(why); } };
  }));
}
const load = document.createElement('div');
load.className = 'wf-load';
load.textContent = 'Raising the ferry';
root.append(load);
void loadPeople((f) => (load.textContent = `Raising the ferry ${Math.round(f * 100)}%`)).then(() => {
  load.remove();
  if (params.has('yard')) startMatch(new YardSession(1077));
  else if (params.has('solo')) startMatch(new LocalSession(Number(params.get('solo')) || 1077, params.has('squads') ? SQUAD : 1));
  else openMenu();
  let last = performance.now();
  renderer.setAnimationLoop((now) => { const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now; screen?.frame(dt); if (params.get('pace') !== '0') studio(renderer).post.pace(dt); });
}).catch((e: Error) => { console.error(e); load.textContent = `Could not load: ${e.message}`; root.append(load); });
