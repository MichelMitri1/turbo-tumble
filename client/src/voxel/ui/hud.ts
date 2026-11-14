/** Heads-up display: hotbar, hearts, hunger, bubbles, crosshair, item name, action bar, F3 text. */
import { HUD } from '../sprites';
import { spriteCanvas } from '../render/atlas';
import { armorTotals } from '../equipment';
import type { Slot } from '../inventory';
import { slotHtml } from './screens';

export class Hud {
  el: HTMLElement; private bossEl:HTMLElement;
  private bar: HTMLElement; private sel: HTMLElement; private slots: HTMLElement[] = [];
  private offhand:HTMLElement; private armor:CanvasRenderingContext2D; private armorPoints=0;
  private hearts: CanvasRenderingContext2D; private food: CanvasRenderingContext2D; private air: CanvasRenderingContext2D;
  private nameEl: HTMLElement; private action: HTMLElement; private dbg: HTMLElement; private dbgR: HTMLElement; private cool: HTMLElement; private stats: HTMLElement;
  private sprites: Record<string, HTMLCanvasElement> = {};
  private nameTimer = 0; private actionTimer = 0; private lastKey = '';

  boss(name:string|null,health:number):void{this.bossEl.hidden=!name;this.bossEl.querySelector('span')!.textContent=name??'';(this.bossEl.querySelector('i') as HTMLElement).style.width=`${Math.max(0,Math.min(1,health))*100}%`;}
  constructor(parent: HTMLElement) {
    for (const [k, s] of Object.entries(HUD)) this.sprites[k] = spriteCanvas(s);
    this.el = document.createElement('div'); this.el.className = 'bh-hud'; this.el.hidden = true;
    this.el.innerHTML = `<div class="cross"></div><div class="cool"><i></i></div>
      <pre class="dbg"></pre><pre class="dbg right"></pre>
      <div class="action"></div><div class="iname"></div>
      <div class="xpbar"><i></i></div><span class="xplvl"></span>
      <div class="stats"><canvas class="armor" width="81" height="9"></canvas><canvas class="hearts" width="81" height="11"></canvas><canvas class="food" width="81" height="11"></canvas><canvas class="air" width="81" height="9"></canvas></div>
      <div class="hotbar"><div class="offhand hslot slot-item"></div><div class="sel"></div>${Array.from({ length: 9 }, () => '<div class="hslot slot-item"></div>').join('')}</div>`;
    parent.append(this.el);
    this.bossEl=document.createElement('div');this.bossEl.className='bossbar';this.bossEl.hidden=true;this.bossEl.innerHTML='<span></span><div><i></i></div>';this.el.append(this.bossEl);
    const q = <E extends HTMLElement>(s: string): E => this.el.querySelector<E>(s)!;
    this.bar = q('.hotbar'); this.sel = q('.sel'); this.slots = [...this.el.querySelectorAll<HTMLElement>('.hslot:not(.offhand)')];
    this.offhand=q('.offhand');this.armor=q<HTMLCanvasElement>('.armor').getContext('2d')!;
    this.hearts = q<HTMLCanvasElement>('.hearts').getContext('2d')!; this.food = q<HTMLCanvasElement>('.food').getContext('2d')!; this.air = q<HTMLCanvasElement>('.air').getContext('2d')!;
    this.nameEl = q('.iname'); this.action = q('.action'); this.dbg = q('.dbg'); this.dbgR = q('.dbg.right'); this.cool = q('.cool'); this.stats = q('.stats');
    void this.bar;
  }
  hotbar(inv: Slot[], selected: number): void {
    for (let i = 0; i < 9; i++) { const html = slotHtml(inv[i]); if (this.slots[i].dataset.h !== html) { this.slots[i].innerHTML = html; this.slots[i].dataset.h = html; } }
    this.sel.style.setProperty('--i', String(selected));
    const html=slotHtml(inv[40]);this.offhand.hidden=!inv[40];if(this.offhand.dataset.h!==html){this.offhand.innerHTML=html;this.offhand.dataset.h=html;}this.armorPoints=armorTotals(inv).points;
  }
  /** `tick` drives the low-health shake; `flash` blinks the heart outlines after damage. */
  status(health: number, hunger: number, air: number, creative: boolean, tick: number, flash: boolean, saturation: number): void {
    this.stats.style.display = creative ? 'none' : '';
    if (creative) return;
    const key = `${this.armorPoints}|${health}|${hunger}|${air}|${flash}|${health <= 4 || saturation <= 0 ? tick : 0}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const h = this.hearts, f = this.food, a = this.air, S = this.sprites;
    h.clearRect(0, 0, 81, 11); f.clearRect(0, 0, 81, 11); a.clearRect(0, 0, 81, 9);
    for (let i = 0; i < 10; i++) {
      const jy = 1 + (health <= 4 ? Math.round(Math.random() * 2 - 1) : 0), x = i * 8;
      h.drawImage(flash ? S.heart_flash : S.heart_empty, x, jy);
      if (health >= i * 2 + 2) h.drawImage(S.heart_full, x, jy); else if (health >= i * 2 + 1) h.drawImage(S.heart_half, x, jy);
      const fy = 1 + (saturation <= 0 && tick % (hunger * 3 + 1) === 0 ? Math.round(Math.random() * 2 - 1) : 0), fx = 72 - i * 8;
      f.save(); f.translate(fx + 9, fy); f.scale(-1, 1);
      f.drawImage(S.food_empty, 0, 0);
      if (hunger >= i * 2 + 2) f.drawImage(S.food_full, 0, 0); else if (hunger >= i * 2 + 1) f.drawImage(S.food_half, 0, 0);
      f.restore();
    }
    const ar=this.armor;ar.clearRect(0,0,81,9);if(this.armorPoints>0)for(let i=0;i<10;i++){ar.globalAlpha=this.armorPoints>=i*2+2?1:this.armorPoints===i*2+1?.65:.2;ar.drawImage(S.armor,i*8,0);}ar.globalAlpha=1;
    if (air < 300) {
      const full = Math.ceil(((air - 2) * 10) / 300), pop = Math.ceil((air * 10) / 300) - full;
      for (let i = 0; i < full + pop; i++) a.drawImage(i < full ? S.bubble : S.bubble_pop, 72 - i * 8, 0);
    }
  }
  private xpKey = '';
  /** Experience bar and green level number (hidden in Creative, like the hunger bar). */
  xp(level: number, progress: number, creative: boolean): void {
    const key = creative ? 'c' : `${level}|${Math.floor(progress * 180)}`;
    if (key === this.xpKey) return;
    this.xpKey = key;
    const bar = this.el.querySelector<HTMLElement>('.xpbar')!, lvl = this.el.querySelector<HTMLElement>('.xplvl')!;
    bar.hidden = creative; lvl.textContent = creative || level <= 0 ? '' : String(level);
    (bar.firstElementChild as HTMLElement).style.width = `calc(var(--u) * ${Math.floor(Math.max(0, Math.min(1, progress)) * 180)})`;
  }
  itemName(name: string): void { this.nameEl.textContent = name; this.nameEl.style.opacity = '1'; this.nameTimer = 2.2; }
  actionbar(text: string, seconds = 3): void { this.action.textContent = text; this.action.style.opacity = '1'; this.actionTimer = seconds; }
  cooldown(p: number): void { this.cool.style.opacity = p < 1 ? '1' : '0'; (this.cool.firstElementChild as HTMLElement).style.width = `${Math.round(p * 16) * 6.25}%`; }
  debug(left: string | null, right = ''): void { this.dbg.hidden = this.dbgR.hidden = left === null; if (left !== null) { this.dbg.textContent = left; this.dbgR.textContent = right; } }
  update(dt: number): void {
    if (this.nameTimer > 0) { this.nameTimer -= dt; if (this.nameTimer < 0.5) this.nameEl.style.opacity = String(Math.max(0, this.nameTimer * 2)); }
    if (this.actionTimer > 0) { this.actionTimer -= dt; if (this.actionTimer < 0.5) this.action.style.opacity = String(Math.max(0, this.actionTimer * 2)); }
  }
}
