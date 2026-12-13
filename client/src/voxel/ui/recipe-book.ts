/**
 * The recipe book beside the inventory and crafting table: every crafting and smelting recipe,
 * searchable, in tabs, with a filter for what you can make right now. Clicking a recipe you can make
 * fills the crafting grid with its ingredients (shift: as many as you can), like Java's book.
 */
import type { Stack } from '../blocks';
import { items, recipes, SMELT, TAGS, itemName, maxStack, durabilityOf, type Recipe } from '../items';
import type { Slot } from '../inventory';

type Tab = 'all' | 'build' | 'tools' | 'misc' | 'smelt';
export type Entry = { kind: 'craft'; r: Recipe; out: Stack; wants: string[]; tab: Tab } | { kind: 'smelt'; input: string; out: Stack; wants: string[]; tab: Tab };
/** ok: you can make it here; missing: not enough ingredients; table: needs the 3×3 crafting table. */
export type Status = 'ok' | 'missing' | 'table';

const TABS: [Tab, string, string][] = [['all', 'compass', 'All Recipes'], ['build', 'bricks', 'Building Blocks'], ['tools', 'iron_pickaxe', 'Tools & Combat'], ['misc', 'bread', 'Food & Miscellaneous'], ['smelt', 'furnace', 'Smelting']];
const COLS = 7, ROWS = 4, PAGE = COLS * ROWS;

const tabOf = (id: string): Tab => {
  const d = items[id];
  if (!d) return 'misc';
  if (d.tool || d.armor || durabilityOf(id) || /arrow|shield|tnt|bow/.test(id)) return 'tools';
  return d.block !== undefined ? 'build' : 'misc';
};
/** Every recipe once, crafting first, then smelting. */
function allEntries(): Entry[] {
  const out: Entry[] = [], seen = new Set<string>();
  for (const r of recipes) {
    if (!items[r.out.id]) continue;
    const key = `${r.out.id}|${JSON.stringify(r.rows ?? r.any)}`;
    if (seen.has(key)) continue; seen.add(key);
    out.push({ kind: 'craft', r, out: r.out, wants: r.rows ? r.rows.flat().filter(Boolean) : [...r.any!], tab: tabOf(r.out.id) });
  }
  for (const [input, res] of Object.entries(SMELT)) if (items[input] && items[res]) out.push({ kind: 'smelt', input, out: { id: res, n: 1 }, wants: [input], tab: 'smelt' });
  return out;
}

const plain = (s: Slot): s is Stack => !!s && !s.e && !s.d && !s.name;
/** What you hold that a recipe can use (plain stacks only: never your enchanted or worn gear). */
export function countItems(...lists: Slot[][]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lists) for (const s of l) if (plain(s)) m.set(s.id, (m.get(s.id) ?? 0) + s.n);
  return m;
}
const label = (want: string): string => (want[0] === '#' ? `any ${want.slice(1).replace(/_/g, ' ')}` : itemName(want));
/**
 * Pick a concrete item for each ingredient, `times` over, from `have`. Exact items first, then tags
 * (each tag takes whichever matching item you have most of).
 */
export function plan(wants: string[], have: Map<string, number>, times = 1): { picks: string[]; missing: Map<string, number> } {
  const left = new Map(have), picks: string[] = Array(wants.length).fill(''), missing = new Map<string, number>();
  const take = (i: number, id: string): void => { picks[i] = id; left.set(id, (left.get(id) ?? 0) - times); };
  wants.forEach((w, i) => { if (w[0] !== '#') { if ((left.get(w) ?? 0) >= times) take(i, w); else missing.set(w, (missing.get(w) ?? 0) + 1); } });
  wants.forEach((w, i) => {
    if (w[0] !== '#') return;
    let best = '', most = 0;
    for (const id of TAGS[w] ?? []) { const n = left.get(id) ?? 0; if (n > most) { most = n; best = id; } }
    if (most >= times) take(i, best); else missing.set(w, (missing.get(w) ?? 0) + 1);
  });
  return { picks, missing };
}
/** How many times you could make it at once (each grid cell holds one stack). */
export function maxTimes(wants: string[], have: Map<string, number>): number {
  let best = 0;
  for (let t = 1; t <= 64; t++) { const p = plan(wants, have, t); if (p.missing.size || p.picks.some((id) => t > maxStack(id))) break; best = t; }
  return best;
}
const fits = (e: Entry, size: number): boolean => e.kind === 'smelt' || (e.r.rows ? e.r.rows.length <= size && e.r.rows[0].length <= size : e.r.any!.length <= size * size);

export interface BookHost {
  /** The grid size of the open screen (2 or 3), and everything the player could craft from. */
  size(): number;
  have(): Map<string, number>;
  /** Fill the crafting grid with this recipe (max: as many as possible). */
  fill(e: Entry, max: boolean): void;
  hover(): void;
  slotHtml(s: Slot): string;
}

export class RecipeBook {
  open = false;
  private tab: Tab = 'all'; private craftable = false; private query = ''; private page = 0;
  private sel: Entry | null = null; private hovered: Entry | null = null; private hoverTab: Tab | null = null;
  private entries: Entry[] | null = null; private shown: { e: Entry; s: Status }[] = [];
  private el: HTMLElement | null = null; private timer = 0;

  constructor(private host: BookHost) {
    try { const s = JSON.parse(localStorage.getItem('blockhollow-book') ?? '{}'); this.open = !!s.open; this.craftable = !!s.craftable; } catch { /* defaults */ }
  }
  private save(): void { try { localStorage.setItem('blockhollow-book', JSON.stringify({ open: this.open, craftable: this.craftable })); } catch { /* optional */ } }
  toggle(): void { this.open = !this.open; this.save(); }

  status(e: Entry, have = this.host.have()): Status {
    if (!fits(e, this.host.size())) return 'table';
    return plan(e.wants, have).missing.size ? 'missing' : 'ok';
  }

  /** The book's panel, placed before the screen's own panel. */
  html(): string {
    if (!this.open) return '';
    return `<div class="panel book" style="--w:154;--h:226"><span class="lbl" style="--x:8;--y:6">Recipe Book</span>`
      + `<input class="book-search" style="--x:6;--y:17" maxlength="40" spellcheck="false" placeholder="Search…" value="${this.query.replace(/"/g, '&quot;')}">`
      + `<div class="book-filter${this.craftable ? ' on' : ''}" style="--x:112;--y:17"></div>`
      + TABS.map(([t, icon], k) => `<div class="book-tab${t === this.tab ? ' sel' : ''}" data-tab="${t}" style="--x:${6 + k * 24};--y:33">${this.host.slotHtml({ id: icon, n: 1 })}</div>`).join('')
      + '<div class="book-body"></div></div>';
  }
  /** Wire up the panel after the screen's HTML went in. */
  mount(root: HTMLElement): void {
    this.el = root.querySelector<HTMLElement>('.panel.book');
    clearInterval(this.timer);
    if (!this.el) return;
    const search = this.el.querySelector<HTMLInputElement>('.book-search')!;
    search.addEventListener('input', () => { this.query = search.value; this.page = 0; this.render(); });
    search.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.code === 'Escape' || e.code === 'Enter') search.blur(); });
    this.el.querySelectorAll<HTMLElement>('.book-tab').forEach((t) => {
      t.addEventListener('mouseenter', () => { this.hoverTab = t.dataset.tab as Tab; this.host.hover(); });
      t.addEventListener('mouseleave', () => { this.hoverTab = null; this.host.hover(); });
    });
    // Ingredients that accept several items (any planks…) cycle through them, as in Java.
    this.timer = window.setInterval(() => { if (this.el?.isConnected) this.renderPreview(); else clearInterval(this.timer); }, 1000);
    this.render();
  }
  close(): void { clearInterval(this.timer); this.el = null; this.hovered = null; this.hoverTab = null; }

  /** A click inside the book. Returns true if it was handled. */
  click(target: HTMLElement, shift: boolean): boolean {
    if (!this.el || !this.el.contains(target)) return false;
    const tab = target.closest<HTMLElement>('.book-tab');
    if (tab) { this.tab = tab.dataset.tab as Tab; this.page = 0; this.el.querySelectorAll('.book-tab').forEach((t) => t.classList.toggle('sel', t === tab)); this.render(); return true; }
    if (target.closest('.book-filter')) { this.craftable = !this.craftable; this.save(); this.page = 0; this.el.querySelector('.book-filter')!.classList.toggle('on', this.craftable); this.render(); this.host.hover(); return true; }
    const pg = target.closest<HTMLElement>('.book-page');
    if (pg) { this.turn(Number(pg.dataset.d)); return true; }
    const rb = target.closest<HTMLElement>('.rb');
    if (rb) {
      const it = this.shown[Number(rb.dataset.e)];
      if (it) { this.sel = it.e; if (it.s === 'ok' && it.e.kind === 'craft') this.host.fill(it.e, shift); this.render(); }
      return true;
    }
    return true;
  }
  wheel(target: HTMLElement, dy: number): boolean {
    if (!this.el || !this.el.contains(target)) return false;
    this.turn(Math.sign(dy)); return true;
  }
  private turn(d: number): void { const pages = Math.max(1, Math.ceil(this.shown.length / PAGE)); this.page = Math.max(0, Math.min(pages - 1, this.page + d)); this.render(); }

  /** Redraw the list and preview (the inventory changed, or the filters did). */
  render(): void {
    const body = this.el?.querySelector<HTMLElement>('.book-body');
    if (!body) return;
    this.entries ??= allEntries();
    const have = this.host.have(), q = this.query.trim().toLowerCase();
    const list = this.entries
      .filter((e) => (this.tab === 'all' || e.tab === this.tab) && (!q || itemName(e.out.id).toLowerCase().includes(q)))
      .map((e) => ({ e, s: this.status(e, have) }))
      .filter((x) => !this.craftable || x.s === 'ok');
    // What you can make comes first.
    this.shown = [...list.filter((x) => x.s === 'ok'), ...list.filter((x) => x.s !== 'ok')];
    const pages = Math.max(1, Math.ceil(this.shown.length / PAGE));
    this.page = Math.min(this.page, pages - 1);
    let html = this.shown.slice(this.page * PAGE, (this.page + 1) * PAGE).map((x, k) => {
      const i = this.page * PAGE + k;
      return `<div class="rb ${x.s}${x.e === this.sel ? ' sel' : ''}${x.e.kind === 'smelt' ? ' smelt' : ''}" data-e="${i}" style="--x:${7 + (k % COLS) * 20};--y:${56 + Math.floor(k / COLS) * 20}"><div class="slot-item">${this.host.slotHtml(x.e.out)}</div></div>`;
    }).join('');
    if (!this.shown.length) html += `<span class="book-empty" style="--x:10;--y:${86}">${this.craftable ? 'Nothing you can make yet' : 'No recipes found'}</span>`;
    html += `<div class="book-page${this.page ? '' : ' off'}" data-d="-1" style="--x:42;--y:138">◀</div><span class="book-pages" style="--x:56;--y:139">${this.page + 1}/${pages}</span><div class="book-page${this.page < pages - 1 ? '' : ' off'}" data-d="1" style="--x:100;--y:138">▶</div>`;
    html += '<div class="book-preview"></div>';
    body.innerHTML = html;
    body.querySelectorAll<HTMLElement>('.rb').forEach((el) => {
      el.addEventListener('mouseenter', () => { this.hovered = this.shown[Number(el.dataset.e)]?.e ?? null; this.host.hover(); });
      el.addEventListener('mouseleave', () => { this.hovered = null; this.host.hover(); });
    });
    this.renderPreview();
  }

  /** The selected recipe drawn out: the 3×3 pattern (or furnace) and what it makes. */
  private renderPreview(): void {
    const pv = this.el?.querySelector<HTMLElement>('.book-preview');
    if (!pv) return;
    const e = this.sel, cyc = Math.floor(Date.now() / 1000);
    const show = (want: string): string => { if (!want) return ''; const opts = want[0] === '#' ? TAGS[want] ?? [] : [want]; return this.host.slotHtml({ id: opts[cyc % Math.max(1, opts.length)], n: 1 }); };
    const cell = (x: number, y: number, inner: string, cls = ''): string => `<div class="slot pv ${cls}" style="--x:${x};--y:${y}"><div class="slot-item">${inner}</div></div>`;
    if (!e) { pv.innerHTML = '<span class="book-note" style="--x:10;--y:164">Click a recipe to see how<br>it’s made. Click one you can<br>make to fill the grid; shift-<br>click fills it for a full stack.</span>'; return; }
    let html = '';
    if (e.kind === 'craft') {
      const rows = e.r.rows ?? [0, 1, 2].map((y) => [0, 1, 2].map((x) => e.r.any![y * 3 + x] ?? ''));
      for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) html += cell(14 + x * 18, 152 + y * 18, show(rows[y]?.[x] ?? ''));
      html += '<div class="arrow" style="--x:74;--y:171"></div>' + cell(106, 167, this.host.slotHtml(e.out), 'big');
    } else {
      html += cell(36, 152, show(e.input)) + '<div class="flame lit" style="--x:37;--y:171"><i></i></div>' + cell(36, 188, this.host.slotHtml({ id: 'coal', n: 1 }), 'fuelpv');
      html += '<div class="arrow" style="--x:74;--y:171"></div>' + cell(106, 167, this.host.slotHtml(e.out), 'big');
    }
    const s = this.status(e), note = e.kind === 'smelt' ? 'Smelt it in a furnace' : s === 'table' ? 'Needs a crafting table' : s === 'ok' ? 'You can make this' : `Missing: ${[...plan(e.wants, this.host.have()).missing].map(([w, n]) => `${n}× ${label(w)}`).join(', ')}`;
    html += `<span class="book-note ${s}" style="--x:8;--y:210">${note}</span>`;
    pv.innerHTML = html;
  }

  /** Tooltip for whatever in the book is under the mouse ('' for nothing). */
  tip(esc: (s: string) => string): string {
    if (this.hoverTab) return esc(TABS.find((t) => t[0] === this.hoverTab)![2]);
    const e = this.hovered;
    if (!e) return '';
    const count = new Map<string, number>(); for (const w of e.wants) count.set(w, (count.get(w) ?? 0) + 1);
    let html = `<span>${esc(itemName(e.out.id))}${e.out.n > 1 ? ` ×${e.out.n}` : ''}</span>`;
    html += `<small>${[...count].map(([w, n]) => `${n}× ${esc(label(w))}`).join(', ')}${e.kind === 'smelt' ? ' + fuel' : ''}</small>`;
    const s = this.status(e);
    if (e.kind === 'smelt') html += '<small>Smelt it in a furnace</small>';
    else if (s === 'table') html += '<small class="bad">Needs a crafting table</small>';
    else if (s === 'missing') html += `<small class="bad">Missing: ${[...plan(e.wants, this.host.have()).missing].map(([w, n]) => `${n}× ${esc(label(w))}`).join(', ')}</small>`;
    else html += '<small class="good">Click to fill the grid · shift-click for a full stack</small>';
    return html;
  }
}
