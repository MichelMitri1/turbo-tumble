import { GRID } from './sim/world';
import type { Match } from './sim/rules';

/**
 * The overlay: the scoreboard (colour, name, score to the goal, darts left), big calls (KISS +2,
 * JUMPOVER!), the arc gauge, how each toss went, and — at a round's end — distance tags in cm.
 */
export class Hud {
  readonly el: HTMLDivElement;
  private readonly board: HTMLDivElement;
  private readonly call: HTMLDivElement;
  private readonly sub: HTMLDivElement;
  private readonly read: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private readonly loft: HTMLDivElement;
  private readonly tags: HTMLDivElement;
  private key = '';
  private callT = 0;
  private readT = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'sj-hud';
    this.el.innerHTML = `<div class="sj-board"></div><div class="sj-tags"></div><div class="sj-call"></div><div class="sj-sub"></div><div class="sj-read"></div><div class="sj-loft"></div><div class="sj-hint"></div>`;
    parent.appendChild(this.el);
    const q = (c: string) => this.el.querySelector(c) as HTMLDivElement;
    this.board = q('.sj-board');
    this.call = q('.sj-call');
    this.sub = q('.sj-sub');
    this.read = q('.sj-read');
    this.hint = q('.sj-hint');
    this.loft = q('.sj-loft');
    this.tags = q('.sj-tags');
  }

  callout(text: string, sub = '', secs = 1.8, cls = ''): void {
    this.call.textContent = text;
    this.sub.textContent = sub;
    this.call.className = `sj-call show ${cls}`;
    this.sub.classList.toggle('show', !!sub);
    this.callT = secs;
  }

  setHint(text: string): void {
    if (this.hint.textContent !== text) this.hint.textContent = text;
    this.hint.classList.toggle('show', !!text);
  }

  /** The arc gauge: loft (deg) and, on Easy, the chance a clean toss sticks. */
  setLoft(deg: number, show: boolean, chance: number | null): void {
    this.loft.classList.toggle('show', show);
    if (!show) return;
    const name = deg < 15 ? 'DART' : deg < 35 ? 'ARC' : deg < 52 ? 'HIGH ARC' : 'LOB';
    const a = (deg * Math.PI) / 180;
    const x = 12 + Math.cos(a) * 58;
    const y = 70 - Math.sin(a) * 58;
    this.loft.innerHTML = `<svg viewBox="0 0 80 80" width="80" height="80"><path d="M12 70 A58 58 0 0 1 ${12 + Math.cos(1.22) * 58} ${70 - Math.sin(1.22) * 58}" stroke="rgba(255,255,255,.25)" stroke-width="6" fill="none" stroke-linecap="round"/><line x1="12" y1="70" x2="${x}" y2="${y}" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="5" fill="#ffd23f"/></svg><div><b>${Math.round(deg)}°</b><span>${name}</span>${chance !== null ? `<em>${Math.round(chance * 100)}% stick</em>` : ''}<small>scroll · Q / E</small></div>`;
  }

  /** How the toss went. */
  showThrow(pace: number, lateral: number, tilt: number, result: string): void {
    const pct = Math.round((pace - 1) * 100);
    const deg = (lateral * 180) / Math.PI;
    const s = Math.abs(pct) < 6 ? 'good pace' : pct > 0 ? `${pct}% hard — long` : `${-pct}% soft — short`;
    const l = Math.abs(deg) < 3 ? 'straight' : `${Math.abs(deg).toFixed(0)}° ${deg > 0 ? 'right' : 'left'}`;
    this.read.innerHTML = `<div class="sj-meter"><i style="left:${Math.max(2, Math.min(98, 50 + pct * 1.4))}%"></i><b></b></div><span>${s} · ${l} · landed ${Math.round(tilt)}° off upright — <b>${result}</b></span>`;
    this.read.classList.add('show');
    this.readT = 2.6;
  }

  /** Distance tags (screen px) — cleared with an empty list. */
  setTags(tags: Array<{ x: number; y: number; text: string; hex: string; best: boolean }>): void {
    this.tags.innerHTML = tags.map((t) => `<div class="sj-dtag ${t.best ? 'best' : ''}" style="left:${t.x}px;top:${t.y}px;--c:${t.hex}">${t.text}</div>`).join('');
  }

  update(m: Match, dt: number, names: string[], colors: string[], extra: string): void {
    const cfg = m.cfg;
    const key = JSON.stringify([m.players.map((p) => [p.score, p.thrown, p.games]), m.current, m.phase, m.winner, m.round, extra, m.cfg.mode === 'tictac' ? m.cells() : 0]);
    if (key !== this.key) {
      this.key = key;
      const head = cfg.mode === 'classic' ? `CLASSIC · FIRST TO ${cfg.goal}` : cfg.mode === 'target' ? 'TARGET · EXACTLY 21' : `TIC-TAC-TOSS · FIRST TO ${cfg.goal}`;
      const rows = m.players
        .map((p, i) => {
          const on = i === m.current && m.winner < 0;
          const pips = cfg.mode === 'tictac' ? '' : Array.from({ length: cfg.darts }, (_, k) => `<i class="${k < p.thrown ? 'used' : ''}" style="--c:${colors[i]}"></i>`).join('');
          const score = cfg.mode === 'tictac' ? p.games : p.score;
          const jack = on && m.throwingJack ? '<span class="sj-jack">JACK</span>' : '';
          return `<div class="sj-row ${on ? 'on' : ''}"><span class="sj-chip" style="--c:${colors[i]}"></span><span class="sj-name">${esc(names[i] ?? p.name)}</span>${jack}<span class="sj-pips">${pips}</span><span class="sj-score">${score}</span></div>`;
        })
        .join('');
      let mini = '';
      if (cfg.mode === 'tictac') {
        const c = m.cells();
        mini = `<div class="sj-mini">${c.map((o) => `<i style="${o >= 0 ? `background:${colors[o]}` : ''}"></i>`).join('')}</div>`;
      }
      this.board.innerHTML = `<div class="sj-head">${head}<span>${cfg.mode === 'tictac' ? `GAME ${m.round}` : `ROUND ${m.round}`}</span></div>${rows}${mini}${extra ? `<div class="sj-extra">${extra}</div>` : ''}`;
      this.board.style.setProperty('--grid', String(GRID.n));
    }
    if (this.callT > 0) {
      this.callT -= dt;
      if (this.callT <= 0) {
        this.call.classList.remove('show');
        this.sub.classList.remove('show');
      }
    }
    if (this.readT > 0) {
      this.readT -= dt;
      if (this.readT <= 0) this.read.classList.remove('show');
    }
  }

  dispose(): void {
    this.el.remove();
  }
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
