/**
 * One player's HUD. Speed and gear carry the most weight, then race position and lap, then the
 * map; damage and assists only speak up when they matter. Diagnostics live in a separate panel.
 */
import type { Circuit } from '../race/circuits';
import { fmtTime, type RacerState, type Standing } from '../race/rules';
import type { Vehicle } from '../sim/vehicle';
import type { BuiltMap } from '../world/mapgen';

export interface HudRace {
  mode: 'race' | 'trial';
  state: RacerState;
  time: number;
  laps: number;
  standings: Standing[];
  held: number;
  colors: Map<number, string>;
}
export interface HudDot {
  x: number;
  z: number;
  color: string;
  me: boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.appendChild(e);
  return e;
};
const set = (e: HTMLElement, t: string) => {
  if (e.textContent !== t) e.textContent = t;
};
const show = (e: HTMLElement, on: boolean) => e.classList.toggle('cz-hidden', !on);

export class Hud {
  readonly root: HTMLDivElement;
  private readonly speed: HTMLElement;
  private readonly unit: HTMLElement;
  private readonly gear: HTMLElement;
  private readonly tach: HTMLCanvasElement;
  private readonly pos: HTMLElement;
  private readonly lap: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly best: HTMLElement;
  private readonly board: HTMLElement;
  private readonly raceBox: HTMLElement;
  private readonly map: HTMLCanvasElement;
  private readonly car: HTMLElement;
  private readonly zones: SVGElement[];
  private readonly wheels: SVGElement[];
  private readonly lamps: HTMLElement;
  private readonly big: HTMLElement;
  private readonly warn: HTMLElement;
  private readonly note: HTMLElement;
  private readonly split: HTMLElement;
  private noteT = 0;
  private splitT = 0;
  private bigT = 0;
  private boardT = 0;
  private path: Path2D | null = null;
  private bounds = { x: 0, z: 0, k: 1 };
  private readonly dpr = Math.min(2, devicePixelRatio || 1);

  constructor(parent: HTMLElement) {
    const r = (this.root = el('div', 'hud', parent));
    r.innerHTML = `
      <div class="hud-race cz-hidden">
        <div class="hud-pos"></div><div class="hud-lap"></div>
        <div class="hud-clock"></div><div class="hud-best"></div>
        <ol class="hud-board"></ol>
      </div>
      <canvas class="hud-map"></canvas>
      <div class="hud-car cz-hidden" role="img" aria-label="Damage">
        <svg viewBox="0 0 60 104"><g>
          <path data-z="0" d="M14 30 L14 14 Q16 4 30 4 Q44 4 46 14 L46 30 Z"/><path data-z="1" d="M14 76 L46 76 L46 92 Q44 99 30 99 Q16 99 14 92 Z"/>
          <path data-z="2" d="M14 32 L29 32 L29 74 L14 74 Z"/><path data-z="3" d="M31 32 L46 32 L46 74 L31 74 Z"/></g>
          <rect data-w="0" x="6" y="17" width="6" height="15" rx="1.5"/><rect data-w="1" x="48" y="17" width="6" height="15" rx="1.5"/>
          <rect data-w="2" x="6" y="74" width="6" height="15" rx="1.5"/><rect data-w="3" x="48" y="74" width="6" height="15" rx="1.5"/></svg>
      </div>
      <div class="hud-dash">
        <canvas class="hud-tach"></canvas>
        <div class="hud-speed"><b></b><span></span></div><div class="hud-gear"></div>
        <div class="hud-lamps"></div>
      </div>
      <div class="hud-big" aria-live="assertive"></div>
      <div class="hud-split"></div>
      <div class="hud-warn cz-hidden" role="alert"></div>
      <div class="hud-note" aria-live="polite"></div>`;
    const q = (s: string) => r.querySelector<HTMLElement>(s)!;
    this.speed = q('.hud-speed b');
    this.unit = q('.hud-speed span');
    this.gear = q('.hud-gear');
    this.tach = q('.hud-tach') as HTMLCanvasElement;
    this.pos = q('.hud-pos');
    this.lap = q('.hud-lap');
    this.clock = q('.hud-clock');
    this.best = q('.hud-best');
    this.board = q('.hud-board');
    this.raceBox = q('.hud-race');
    this.map = q('.hud-map') as HTMLCanvasElement;
    this.car = q('.hud-car');
    this.zones = [...r.querySelectorAll<SVGElement>('[data-z]')];
    this.wheels = [...r.querySelectorAll<SVGElement>('[data-w]')];
    this.lamps = q('.hud-lamps');
    this.big = q('.hud-big');
    this.warn = q('.hud-warn');
    this.note = q('.hud-note');
    this.split = q('.hud-split');
  }

  /** Place inside the window: fractions of width and height. */
  place(x: number, y: number, w: number, h: number): void {
    Object.assign(this.root.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` });
    this.root.classList.toggle('small', w < 1 || h < 1);
  }

  toast(t: string, ms = 2200): void {
    set(this.note, t);
    this.note.classList.add('on');
    this.noteT = ms / 1000;
  }
  /** Countdown digits, GO, final lap, finishing place. */
  shout(t: string, s = 1, cls = ''): void {
    set(this.big, t);
    this.big.className = `hud-big on ${cls}`;
    this.bigT = s;
  }
  delta(time: number, d: number | null, label: string): void {
    this.split.innerHTML = `<span>${label}</span> <b>${fmtTime(time)}</b>${d === null ? '' : ` <i class="${d <= 0 ? 'up' : 'down'}">${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(3)}</i>`}`;
    this.split.classList.add('on');
    this.splitT = 2.6;
  }

  setTrack(c: Circuit | null, map: BuiltMap): void {
    const p = new Path2D();
    let x0 = 1e9,
      x1 = -1e9,
      z0 = 1e9,
      z1 = -1e9;
    const line = (X: Float32Array, Z: Float32Array, n: number, closed: boolean) => {
      for (let i = 0; i < n; i += 3) {
        const x = X[i]!,
          z = Z[i]!;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        z0 = Math.min(z0, z);
        z1 = Math.max(z1, z);
        if (i) p.lineTo(x, z);
        else p.moveTo(x, z);
      }
      if (closed) p.closePath();
    };
    if (c) line(c.x, c.z, c.n, true);
    else for (const r of map.roads) line(r.x, r.z, r.n, r.closed);
    this.path = p;
    this.bounds = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, k: c ? 1 / Math.max(x1 - x0, z1 - z0) : 0 };
  }

  update(dt: number, v: Vehicle, mph: boolean, lightsOn: boolean, race: HudRace | null, dots: HudDot[]): void {
    const kmh = Math.abs(v.fwdSpeed) * 3.6;
    set(this.speed, String(Math.round(mph ? kmh / 1.609 : kmh)));
    set(this.unit, mph ? 'mph' : 'km/h');
    set(this.gear, v.gear === -1 ? 'R' : v.gear === 0 ? 'N' : String(v.gear));
    this.drawTach(v);
    // Only what differs from normal gets a lamp.
    const L: string[] = [];
    if (!v.autoGearbox) L.push('MANUAL');
    if (!v.abs) L.push('ABS OFF');
    if (!v.tcs) L.push('TC OFF');
    if (!v.esc) L.push('ESC OFF');
    if (lightsOn) L.push('LIGHTS');
    if (!v.engineOn) L.push('ENGINE OFF');
    set(this.lamps, L.join('   '));
    show(this.car, v.damage > 2500);
    if (v.damage > 2500) {
      this.zones.forEach((z, i) => z.setAttribute('data-k', String(Math.min(4, Math.floor(v.zoneDamage[i]! / 14000)))));
      this.wheels.forEach((z, i) => {
        const w = v.wheels[i]!;
        z.setAttribute('data-k', w.detached ? '5' : Math.abs(w.toe) > 0.05 ? '4' : Math.abs(w.toe) > 0.02 ? '2' : '0');
      });
    }
    show(this.raceBox, !!race);
    let warn = '';
    if (race) {
      const s = race.state;
      const trial = race.mode === 'trial';
      this.pos.innerHTML === '' && (this.pos.innerHTML = '<b></b><span></span>');
      set(this.pos.firstElementChild as HTMLElement, trial ? fmtTime(s.started ? race.time - s.lapStart : 0) : String(s.place));
      set(this.pos.lastElementChild as HTMLElement, trial ? '' : `/${race.standings.length}`);
      this.pos.classList.toggle('trial', trial);
      this.pos.classList.toggle('void', trial && s.invalid);
      set(this.lap, trial ? (s.started ? `Lap ${s.lap + 1}${s.invalid ? ', not counted' : ''}` : 'Out lap') : `Lap ${Math.min(race.laps, s.lap + 1)} of ${race.laps}`);
      set(this.clock, trial ? '' : fmtTime(Math.max(0, s.finish ?? race.time)));
      set(this.best, Number.isFinite(s.best) ? `Best ${fmtTime(s.best)}` : '');
      this.boardT -= dt;
      if (this.boardT <= 0 && !trial) {
        this.boardT = 0.4;
        this.board.innerHTML = race.standings
          .map((p) => {
            const gap = race.time <= 0 ? '' : p.place === 1 ? (p.finish !== null ? fmtTime(p.finish) : '') : p.dnf ? 'out' : p.gapIsTime ? `+${p.gap.toFixed(1)}` : `+${Math.round(p.gap)} m`;
            return `<li class="${p.id === s.id ? 'me' : ''}"><i style="background:${race.colors.get(p.id) ?? '#888'}"></i><span>${esc(p.name)}</span><em>${gap}</em></li>`;
          })
          .join('');
      }
      if (trial) this.board.innerHTML = '';
      if (s.dnf) warn = race.time < 0 ? '' : 'Out of the race';
      else if (race.held > 0) warn = 'Back on the road';
      else if (s.stuck) warn = 'Get moving, or you are out of the race';
      else if (s.wrongWay) warn = 'Wrong way';
    }
    show(this.warn, !!warn);
    if (warn) set(this.warn, warn);
    this.drawMap(dots, v, !!race);
    if (this.noteT > 0 && (this.noteT -= dt) <= 0) this.note.classList.remove('on');
    if (this.splitT > 0 && (this.splitT -= dt) <= 0) this.split.classList.remove('on');
    if (this.bigT > 0 && (this.bigT -= dt) <= 0) this.big.classList.remove('on');
  }

  private fit(c: HTMLCanvasElement): CanvasRenderingContext2D | null {
    const w = Math.round(c.clientWidth * this.dpr),
      h = Math.round(c.clientHeight * this.dpr);
    if (!w || !h) return null;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    return g;
  }

  /** Rev counter as a ruler: ticks per 1000 rpm, red past the line. */
  private drawTach(v: Vehicle): void {
    const g = this.fit(this.tach);
    if (!g) return;
    const W = this.tach.width,
      H = this.tach.height;
    const red = v.spec.engine.redline,
      max = Math.ceil((red * 1.06) / 1000) * 1000;
    // Electric motors turn two or three times as fast: coarser ticks.
    const step = red > 12000 ? 1000 : 250;
    const n = max / step;
    const w = W / n;
    const on = (v.rpm / max) * n;
    for (let i = 0; i < n; i++) {
      const rpm = i * step;
      const major = i % 4 === 0;
      const h = major ? H : H * 0.62;
      const hot = rpm >= red * 0.94;
      g.fillStyle = i < on ? (hot ? '#ff4a2e' : v.rpm > red * 0.9 ? '#ffb03a' : '#f4f3ee') : hot ? 'rgba(255,74,46,.4)' : 'rgba(244,243,238,.24)';
      g.fillRect(i * w + w * 0.18, H - h, w * 0.64, h);
    }
  }

  private drawMap(dots: HudDot[], v: Vehicle, race: boolean): void {
    const g = this.fit(this.map);
    if (!g || !this.path) return;
    const W = this.map.width,
      H = this.map.height;
    const f = v.frame;
    const B = this.bounds;
    g.save();
    let k: number;
    if (race && B.k) {
      // Whole circuit, north up.
      k = B.k * Math.min(W, H) * 0.86;
      g.translate(W / 2, H / 2);
      g.scale(k, k);
      g.translate(-B.x, -B.z);
    } else {
      // Around the car, heading up.
      k = Math.min(W, H) / 620;
      g.beginPath();
      g.arc(W / 2, H / 2, Math.min(W, H) / 2 - 2, 0, 7);
      g.fillStyle = 'rgba(14,16,19,.5)';
      g.fill();
      g.clip();
      g.translate(W / 2, H * 0.6);
      g.rotate(-Math.atan2(f.fx, -f.fz));
      g.scale(k, k);
      g.translate(-f.ox, -f.oz);
    }
    g.lineJoin = 'round';
    g.lineWidth = (5.5 * this.dpr) / k;
    g.strokeStyle = 'rgba(14,16,19,.75)';
    g.stroke(this.path);
    g.lineWidth = (2.6 * this.dpr) / k;
    g.strokeStyle = '#f4f3ee';
    g.stroke(this.path);
    for (const d of [...dots].sort((a, b) => Number(a.me) - Number(b.me))) {
      g.beginPath();
      g.arc(d.x, d.z, ((d.me ? 5 : 3.6) * this.dpr) / k, 0, 7);
      g.fillStyle = d.color;
      g.fill();
      g.lineWidth = ((d.me ? 2 : 1) * this.dpr) / k;
      g.strokeStyle = d.me ? '#fff' : 'rgba(14,16,19,.9)';
      g.stroke();
    }
    g.restore();
  }

  dispose(): void {
    this.root.remove();
  }
}

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
