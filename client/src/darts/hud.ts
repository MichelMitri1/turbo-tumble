import { label } from './sim/board';
import { routeLabel } from './sim/checkout';
import { CRICKET, Match } from './sim/rules';
import type { Venue } from './render/venue';

/**
 * The darts overlay — a TV broadcast scoreboard: players with sets / legs / what's left, the throw
 * dot, 3-dart averages, the visit dart by dart, the checkout route when you're on a finish, Cricket's
 * marks board, big calls (180!, GAME SHOT) and, after each of your throws, how the flick went.
 */
export class Hud {
  readonly el: HTMLDivElement;
  private readonly board: HTMLDivElement;
  private readonly visit: HTMLDivElement;
  private readonly call: HTMLDivElement;
  private readonly sub: HTMLDivElement;
  private readonly flick: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private key = '';
  private callT = 0;
  private flickT = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'dt-hud';
    this.el.innerHTML = `<div class="dt-board"></div><div class="dt-visit"></div><div class="dt-call"></div><div class="dt-sub"></div><div class="dt-flick"></div><div class="dt-hint"></div>`;
    parent.appendChild(this.el);
    this.board = this.el.querySelector('.dt-board')!;
    this.visit = this.el.querySelector('.dt-visit')!;
    this.call = this.el.querySelector('.dt-call')!;
    this.sub = this.el.querySelector('.dt-sub')!;
    this.flick = this.el.querySelector('.dt-flick')!;
    this.hint = this.el.querySelector('.dt-hint')!;
  }

  callout(text: string, sub = '', secs = 1.8, big = false): void {
    this.call.textContent = text;
    this.sub.textContent = sub;
    this.call.classList.toggle('big', big);
    this.call.classList.add('show');
    this.sub.classList.toggle('show', !!sub);
    this.callT = secs;
  }

  setHint(text: string): void {
    this.hint.textContent = text;
    this.hint.classList.toggle('show', !!text);
  }

  /** How the flick went: speed vs your usual, and its line. */
  showFlick(speed: number, lateral: number): void {
    const pct = Math.round((speed - 1) * 100);
    const deg = (lateral * 180) / Math.PI;
    const s = Math.abs(pct) < 8 ? 'perfect pace' : pct > 0 ? `${pct}% hard — lands high` : `${-pct}% soft — lands low`;
    const l = Math.abs(deg) < 3 ? 'straight' : `${Math.abs(deg).toFixed(0)}° ${deg > 0 ? 'right' : 'left'}`;
    this.flick.innerHTML = `<div class="dt-meter"><i style="left:${Math.max(2, Math.min(98, 50 + pct * 1.2))}%"></i><b></b></div><span>${s} · ${l}</span>`;
    this.flick.classList.add('show');
    this.flickT = 2.2;
  }

  update(m: Match, dt: number, names: string[]): void {
    const cfg = m.cfg;
    const key = JSON.stringify([m.players.map((p) => [p.score, p.legs, p.sets, p.points, p.next, p.marks, p.stats.darts]), m.current, m.visit.length, m.winner]);
    if (key !== this.key) {
      this.key = key;
      const sets = cfg.sets > 1;
      const head = cfg.mode === 'x01' ? `${cfg.start}${cfg.doubleIn ? ' · DOUBLE IN' : ''}` : cfg.mode === 'cricket' ? 'CRICKET' : 'AROUND THE CLOCK';
      const fmt = sets ? `FIRST TO ${cfg.sets} SETS` : `FIRST TO ${cfg.legs} LEG${cfg.legs > 1 ? 'S' : ''}`;
      const rows = m.players
        .map((p, i) => {
          const avg = Match.average(p.stats);
          const big = cfg.mode === 'x01' ? p.score : cfg.mode === 'cricket' ? p.points : p.next > 21 ? '✓' : p.next > 20 ? 'BULL' : p.next;
          const darts = i === m.current ? [0, 1, 2].map((k) => `<i class="${k < m.visit.length ? 'used' : ''}"></i>`).join('') : '';
          return `<div class="dt-row ${i === m.current ? 'on' : ''}"><span class="dt-dot">${i === m.current ? '●' : ''}</span><span class="dt-name">${esc(names[i] ?? p.name)}</span>${sets ? `<span class="dt-n">${p.sets}</span>` : ''}<span class="dt-n">${p.legs}</span><span class="dt-score">${big}</span><span class="dt-avg">${cfg.mode === 'cricket' ? `${avg.toFixed(2)} MPR` : cfg.mode === 'x01' ? `${avg.toFixed(1)}` : ''}</span><span class="dt-darts">${darts}</span></div>`;
        })
        .join('');
      let extra = '';
      if (cfg.mode === 'cricket') {
        const mark = (n: number) => (n >= 3 ? '⊗' : n === 2 ? '✕' : n === 1 ? '/' : '');
        extra = `<div class="dt-cricket">${CRICKET.map((n) => `<div><span>${m.players[0] ? mark(m.players[0].marks[n] ?? 0) : ''}</span><b>${n === 25 ? 'B' : n}</b><span>${m.players[1] ? mark(m.players[1].marks[n] ?? 0) : ''}</span></div>`).join('')}</div>`;
      }
      this.board.innerHTML = `<div class="dt-head">${head}<span>${fmt}</span></div><div class="dt-cols">${sets ? '<span>S</span>' : ''}<span>L</span></div>${rows}${extra}`;
      // The visit, dart by dart, and the route home when you're on a finish.
      const me = m.me;
      const darts = m.visit.map((d) => `<span>${d.bounced ? 'OUT' : d.hit.score === 0 ? '—' : label(d.hit)}</span>`).join('');
      const left = 3 - m.visit.length;
      const rt = cfg.mode === 'x01' && me.inPlay && m.winner < 0 ? routeLabel(me.score, left) : null;
      this.visit.innerHTML = `${darts}${rt ? `<em>${rt}</em>` : ''}`;
      this.visit.classList.toggle('show', m.visit.length > 0 || !!rt);
    }
    if (this.callT > 0) {
      this.callT -= dt;
      if (this.callT <= 0) {
        this.call.classList.remove('show');
        this.sub.classList.remove('show');
      }
    }
    if (this.flickT > 0) {
      this.flickT -= dt;
      if (this.flickT <= 0) this.flick.classList.remove('show');
    }
  }

  dispose(): void {
    this.el.remove();
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Draw the venue's scoreboards: LED walls, chalkboards, a whiteboard. */
export function drawScreens(v: Venue, m: Match, names: string[]): void {
  for (const s of v.screens) {
    const c = s.canvas;
    const g = c.getContext('2d')!;
    const W = c.width;
    const H = c.height;
    if (s.style === 'chalk') {
      g.fillStyle = '#1d2a22';
      g.fillRect(0, 0, W, H);
      g.fillStyle = 'rgba(240,240,230,0.9)';
      g.font = `600 ${W * 0.12}px "Comic Sans MS", "Chalkboard SE", cursive`;
      g.textAlign = 'center';
      m.players.slice(0, 2).forEach((p, i) => {
        const x = W / 2;
        const y = H * (0.18 + i * 0.45);
        g.font = `600 ${W * 0.11}px "Comic Sans MS", "Chalkboard SE", cursive`;
        g.fillText((names[i] ?? p.name).slice(0, 9), x, y);
        g.font = `700 ${W * 0.22}px "Comic Sans MS", "Chalkboard SE", cursive`;
        g.fillText(String(m.cfg.mode === 'x01' ? p.score : m.cfg.mode === 'cricket' ? p.points : Math.min(p.next, 21) === 21 ? 'B' : p.next), x, y + H * 0.18);
      });
    } else {
      const dark = s.style === 'led';
      g.fillStyle = dark ? '#05070d' : '#f4f4f2';
      g.fillRect(0, 0, W, H);
      g.textAlign = 'left';
      m.players.slice(0, 4).forEach((p, i) => {
        const y = H * (0.16 + i * (0.7 / Math.max(2, m.players.length)) + 0.12);
        g.fillStyle = i === m.current ? (dark ? '#e7f53a' : '#1a56c8') : dark ? '#ffffff' : '#222';
        g.font = `700 ${H * 0.14}px "Barlow Condensed", sans-serif`;
        g.fillText(`${i === m.current ? '▸ ' : ''}${(names[i] ?? p.name).slice(0, 12)}`, W * 0.06, y);
        g.textAlign = 'right';
        g.font = `800 ${H * 0.22}px "Barlow Condensed", sans-serif`;
        g.fillText(String(m.cfg.mode === 'x01' ? p.score : m.cfg.mode === 'cricket' ? p.points : p.next > 20 ? 'BULL' : p.next), W * 0.94, y + H * 0.02);
        g.textAlign = 'left';
      });
    }
    s.tex.needsUpdate = true;
  }
}
