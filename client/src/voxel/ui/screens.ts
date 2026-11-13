/**
 * Container screens: survival inventory (2×2 crafting), crafting table (3×3), furnace, chest and
 * the creative palette. Click rules follow the classics: left = all, right = half / one,
 * shift = quick-move, 1-9 = swap with hotbar, click outside = drop.
 */
import type { Stack } from '../blocks';
import { items, maxStack, itemName, SMELT, durabilityOf } from '../items';
import { type Slot, same, insert, craftResult, consumeGrid, type Furnace, type Chest } from '../inventory';
import { EQUIP } from '../equipment';
import { iconUrl } from '../render/atlas';

type Kind = 'inv' | 'craft' | 'result' | 'input' | 'fuel' | 'output' | 'chest' | 'palette' | 'trash' | 'armor' | 'offhand';
type Ref = { arr: Slot[]; i: number; kind: Kind; x: number; y: number; el?: HTMLElement };
export interface ScreenHost {
  inv: Slot[];
  creative: boolean;
  drop(stack: Stack): void;
  sound(name: string): void;
  onOpen(): void;
  onClose(): void;
  changed(): void;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export function slotHtml(s: Slot): string {
  if (!s) return '';
  const dur = durabilityOf(s.id) && s.d ? 1 - s.d / durabilityOf(s.id) : -1;
  return `<img src="${iconUrl(s.id)}" alt="" draggable="false">${s.n > 1 ? `<b>${s.n}</b>` : ''}${dur >= 0 ? `<i class="dur"><u style="width:${((Math.round(dur * 13) / 13) * 100).toFixed(1)}%;background:hsl(${Math.round(dur * 120)} 100% 45%)"></u></i>` : ''}`;
}

export class Screens {
  open: '' | 'inventory' | 'crafting' | 'furnace' | 'chest' | 'creative' = '';
  cursor: Slot = null;
  private root: HTMLElement; private panel!: HTMLElement; private cursorEl: HTMLElement; private tip: HTMLElement;
  private refs: Ref[] = []; private grid: Slot[] = []; private gridSize = 2; private result: Slot[] = [null]; private trash: Slot[] = [null];
  private furnace: Furnace | null = null; private palette: Slot[] = []; private scroll = 0;
  private hover: Ref | null = null; private mx = 0; private my = 0;

  constructor(parent: HTMLElement, private host: ScreenHost) {
    this.root = document.createElement('div'); this.root.className = 'bh-screen'; this.root.hidden = true;
    this.cursorEl = document.createElement('div'); this.cursorEl.className = 'bh-cursor slot-item';
    this.tip = document.createElement('div'); this.tip.className = 'bh-tip'; this.tip.hidden = true;
    parent.append(this.root);
    this.root.addEventListener('mousemove', (e) => { this.mx = e.clientX; this.my = e.clientY; this.place(); });
    this.root.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const el = (e.target as HTMLElement).closest<HTMLElement>('.slot');
      const ref = el ? this.refs[Number(el.dataset.i)] : null;
      if (ref) this.click(ref, e.button, e.shiftKey);
      else if (!(e.target as HTMLElement).closest('.panel') && this.cursor) {
        if (e.button === 2) { this.host.drop({ ...this.cursor, n: 1 }); if (--this.cursor.n <= 0) this.cursor = null; } else { this.host.drop(this.cursor); this.cursor = null; }
      }
      this.refresh();
    });
    this.root.addEventListener('wheel', (e) => { if (this.open === 'creative') { this.scroll = Math.max(0, Math.min(Math.ceil(this.palette.length / 9) - 5, this.scroll + Math.sign(e.deltaY))); this.build(); } }, { passive: true });
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ── Opening ────────────────────────────────────────────────────────────────────────────────────
  show(kind: Screens['open'], be?: Furnace | Chest): void {
    this.open = kind; this.furnace = be?.type === 'furnace' ? be : null; this.scroll = 0;
    this.gridSize = kind === 'crafting' ? 3 : 2; this.grid = Array<Slot>(this.gridSize * this.gridSize).fill(null); this.result = [null];
    if (kind === 'creative' && !this.palette.length) this.palette = Object.keys(items).map((id) => ({ id, n: 1 }));
    this.chest = be?.type === 'chest' ? be.slots : null;
    this.root.hidden = false;
    this.build();
    this.host.onOpen();
  }
  private chest: Slot[] | null = null;
  close(): void {
    if (!this.open) return;
    const back = (s: Slot): void => { if (!s) return; const left = insert(this.host.inv, s, 0, 36); if (left) this.host.drop({ ...s, n: left }); };
    back(this.cursor); this.cursor = null;
    this.grid.forEach(back); this.grid = [];
    this.open = ''; this.root.hidden = true; this.root.innerHTML = ''; this.hover = null;
    this.host.changed(); this.host.onClose();
  }

  private build(): void {
    const refs: Ref[] = (this.refs = []), inv = this.host.inv;
    const add = (arr: Slot[], i: number, kind: Kind, x: number, y: number): void => { refs.push({ arr, i, kind, x, y }); };
    let title = '', extra = '', h = 166;
    const playerRows = (y: number): void => {
      for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) add(inv, 9 + r * 9 + c, 'inv', 8 + c * 18, y + r * 18);
      for (let c = 0; c < 9; c++) add(inv, c, 'inv', 8 + c * 18, y + 58);
    };
    if (this.open === 'inventory') {
      title = '<span class="lbl" style="--x:97;--y:8">Crafting</span>';
      extra = '<div class="doll" style="--x:26;--y:8"><canvas width="16" height="32"></canvas></div><div class="arrow" style="--x:134;--y:28"></div>';
      for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) add(this.grid, r * 2 + c, 'craft', 98 + c * 18, 18 + r * 18);
      add(this.result, 0, 'result', 154, 28); playerRows(84);
      [39,38,37,36].forEach((i,row)=>add(inv,i,'armor',8,8+row*18));add(inv,EQUIP.offhand,'offhand',77,62);
    } else if (this.open === 'crafting') {
      title = '<span class="lbl" style="--x:29;--y:6">Crafting</span><span class="lbl" style="--x:8;--y:73">Inventory</span>';
      extra = '<div class="arrow" style="--x:90;--y:35"></div>';
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) add(this.grid, r * 3 + c, 'craft', 30 + c * 18, 17 + r * 18);
      add(this.result, 0, 'result', 124, 35); playerRows(84);
    } else if (this.open === 'furnace' && this.furnace) {
      title = '<span class="lbl" style="--x:68;--y:6">Furnace</span><span class="lbl" style="--x:8;--y:73">Inventory</span>';
      extra = '<div class="flame" style="--x:57;--y:37"><i></i></div><div class="arrow" style="--x:79;--y:35"><i></i></div>';
      add(this.furnace.slots, 0, 'input', 56, 17); add(this.furnace.slots, 1, 'fuel', 56, 53); add(this.furnace.slots, 2, 'output', 116, 35); playerRows(84);
    } else if (this.open === 'chest' && this.chest) {
      const rows = this.chest.length / 9, offset = (rows - 3) * 18;
      h = 166 + offset;
      title = `<span class="lbl" style="--x:8;--y:6">${rows === 6 ? 'Large Chest' : 'Chest'}</span><span class="lbl" style="--x:8;--y:${73 + offset}">Inventory</span>`;
      for (let r = 0; r < rows; r++) for (let c = 0; c < 9; c++) add(this.chest, r * 9 + c, 'chest', 8 + c * 18, 18 + r * 18);
      playerRows(84 + offset);
    } else if (this.open === 'creative') {
      title = '<span class="lbl" style="--x:8;--y:6">Creative Inventory</span>'; h = 136;
      for (let r = 0; r < 5; r++) for (let c = 0; c < 9; c++) { const i = (this.scroll + r) * 9 + c; if (i < this.palette.length) add(this.palette, i, 'palette', 8 + c * 18, 18 + r * 18); }
      for (let c = 0; c < 9; c++) add(inv, c, 'inv', 8 + c * 18, 112);
      add(this.trash, 0, 'trash', 173, 112);
      [39,38,37,36].forEach((i,row)=>add(inv,i,'armor',196,18+row*18));add(inv,EQUIP.offhand,'offhand',196,112);
      const rows = Math.max(1, Math.ceil(this.palette.length / 9) - 5);
      extra = `<div class="scroll" style="--x:174;--y:18"><i style="top:calc(${(this.scroll / rows) * 73} * var(--u))"></i></div>`;
    }
    const w = this.open === 'creative' ? 218 : 176;
    this.root.innerHTML = `<div class="panel" style="--w:${w};--h:${h}">${title}${extra}${refs.map((r, i) => `<div class="slot ${r.kind}" data-i="${i}" style="--x:${r.x - 1};--y:${r.y - 1}"><div class="slot-item"></div>${r.kind==='armor'||r.kind==='offhand'?`<img class="slot-ghost" alt="" src="${iconUrl(r.kind==='offhand'?'shield':`iron_${['boots','leggings','chestplate','helmet'][r.i-36]}`)}">`:''}</div>`).join('')}</div>`;
    this.root.append(this.cursorEl, this.tip);
    this.panel = this.root.firstElementChild as HTMLElement;
    this.panel.querySelectorAll<HTMLElement>('.slot').forEach((el, i) => {
      refs[i].el = el.firstElementChild as HTMLElement;
      el.addEventListener('mouseenter', () => { this.hover = refs[i]; this.place(); });
      el.addEventListener('mouseleave', () => { if (this.hover === refs[i]) this.hover = null; this.place(); });
    });
    const doll = this.panel.querySelector<HTMLCanvasElement>('.doll canvas');
    if (doll) drawDoll(doll);
    this.refresh();
  }

  // ── Interaction ────────────────────────────────────────────────────────────────────────────────
  private accepts(ref: Ref, s: Stack): boolean {
    if (ref.kind === 'result' || ref.kind === 'output' || ref.kind === 'palette') return false;
    if (ref.kind === 'armor') return items[s.id]?.armor?.slot === ref.i;
    if (ref.kind === 'fuel') return !!items[s.id]?.fuel;
    return true;
  }
  private click(ref: Ref, button: number, shift: boolean): void {
    const cur = ref.arr[ref.i];
    if (ref.kind === 'palette') {
      if (button === 1) return;
      if (shift && cur) { insert(this.host.inv, { id: cur.id, n: maxStack(cur.id) }, 0, 9); }
      else if (this.cursor) { if (cur && this.cursor.id === cur.id && this.cursor.n < maxStack(cur.id)) this.cursor.n++; else this.cursor = null; }
      else if (cur) this.cursor = { id: cur.id, n: button === 2 ? 1 : maxStack(cur.id) };
      this.host.sound('click'); return;
    }
    if (ref.kind === 'trash') { if (shift) { for (let i = 0; i < 36; i++) this.host.inv[i] = null; } this.cursor = null; return; }
    if (ref.kind === 'result') {
      if (!cur) return;
      if (shift) {
        for (let guard = 0; guard < 64; guard++) {
          const out = craftResult(this.grid, this.gridSize);
          if (!out || out.id !== cur.id) break;
          const probe = this.host.inv.map((s) => (s ? { ...s } : null));
          if (insert(probe, out, 0, 36, true) > 0) break;
          insert(this.host.inv, out, 0, 36, true); consumeGrid(this.grid);
        }
      } else if (!this.cursor) { this.cursor = { ...cur }; consumeGrid(this.grid); }
      else if (same(this.cursor, cur) && this.cursor.n + cur.n <= maxStack(cur.id)) { this.cursor.n += cur.n; consumeGrid(this.grid); }
      this.host.sound('click');
      return;
    }
    if (shift) { this.quickMove(ref); return; }
    const c = this.cursor;
    if (button === 0) {
      if (c && cur && same(c, cur) && this.accepts(ref, c)) { const add = Math.min(c.n, maxStack(c.id) - cur.n); cur.n += add; c.n -= add; if (!c.n) this.cursor = null; }
      else if (c && !this.accepts(ref, c)) { if (!cur) return; if (same(c, cur) && c.n + cur.n <= maxStack(c.id)) { c.n += cur.n; ref.arr[ref.i] = null; } }
      else { ref.arr[ref.i] = c; this.cursor = cur; }
    } else if (button === 2) {
      if (c && this.accepts(ref, c) && (!cur || (same(c, cur) && cur.n < maxStack(c.id)))) { if (cur) cur.n++; else ref.arr[ref.i] = { ...c, n: 1 }; if (--c.n <= 0) this.cursor = null; }
      else if (!c && cur) { const half = Math.ceil(cur.n / 2); this.cursor = { ...cur, n: half }; cur.n -= half; if (!cur.n) ref.arr[ref.i] = null; }
      else if (c && cur && this.accepts(ref, c)) { ref.arr[ref.i] = c; this.cursor = cur; }
    }
  }
  private quickMove(ref: Ref): void {
    const s = ref.arr[ref.i];
    if (!s) return;
    const inv = this.host.inv, put = (arr: Slot[], from: number, to: number, reverse = false): void => { const left = insert(arr, s, from, to, reverse); if (left) s.n = left; else ref.arr[ref.i] = null; };
    if (ref.arr !== inv) { put(inv, 0, 36, true); return; }
    if(ref.i>=36){put(inv,0,36);return;}
    const equip=items[s.id]?.armor?.slot??(s.id==='shield'?EQUIP.offhand:-1);
    if(equip>=36&&!inv[equip]&&(this.open==='inventory'||this.open==='creative')){put(inv,equip,equip+1);return;}
    if (this.open === 'chest' && this.chest) put(this.chest, 0, this.chest.length);
    else if (this.open === 'furnace' && this.furnace) {
      if (SMELT[s.id]) put(this.furnace.slots, 0, 1); else if (items[s.id]?.fuel) put(this.furnace.slots, 1, 2); else if (ref.i < 9) put(inv, 9, 36); else put(inv, 0, 9);
    } else if (ref.i < 9) put(inv, 9, 36); else put(inv, 0, 9);
  }
  key(e: KeyboardEvent): boolean {
    if (!this.open) return false;
    if (e.code === 'Escape' || e.code === 'KeyE') { this.close(); return true; }
    const h = this.hover;
    if(e.code==='KeyF'&&h&&h.kind!=='result'&&h.kind!=='output'&&h.kind!=='palette'&&h.kind!=='trash'){const inv=this.host.inv,off=inv[EQUIP.offhand];if(!off||this.accepts(h,off)){inv[EQUIP.offhand]=h.arr[h.i];h.arr[h.i]=off;this.refresh();}return true;}
    if (h && /^Digit[1-9]$/.test(e.code) && h.kind !== 'palette' && h.kind !== 'trash') {
      const hb = Number(e.code.slice(5)) - 1, inv = this.host.inv, a = h.arr[h.i], b = inv[hb];
      if(!this.accepts(h,b??{id:'',n:0})&&b)return true;
      if (h.kind === 'result') { if (a && !b) { inv[hb] = { ...a }; consumeGrid(this.grid); } }
      else if (!(b && !this.accepts(h, b))) { h.arr[h.i] = b; inv[hb] = a; }
      this.refresh();
    } else if (h && e.code === 'KeyQ' && h.kind !== 'palette' && h.kind !== 'result') {
      const s = h.arr[h.i];
      if (s) { const n = e.ctrlKey ? s.n : 1; this.host.drop({ ...s, n }); s.n -= n; if (s.n <= 0) h.arr[h.i] = null; this.refresh(); }
    }
    return true;
  }

  // ── Rendering ──────────────────────────────────────────────────────────────────────────────────
  refresh(): void {
    if (!this.open) return;
    if (this.open === 'inventory' || this.open === 'crafting') this.result[0] = craftResult(this.grid, this.gridSize);
    for (const r of this.refs) { const html = slotHtml(r.arr[r.i]); if (r.el && r.el.dataset.h !== html) { r.el.innerHTML = html; r.el.dataset.h = html; } }
    const doll=this.panel.querySelector<HTMLCanvasElement>('.doll canvas');if(doll)drawDoll(doll,this.host.inv);
    this.cursorEl.innerHTML = slotHtml(this.cursor);
    this.place();
    this.host.changed();
  }
  /** Called every tick while open (furnace progress). */
  tick(): void {
    if (this.open !== 'furnace' || !this.furnace) return;
    const f = this.furnace, flame = this.panel.querySelector<HTMLElement>('.flame i'), arrow = this.panel.querySelector<HTMLElement>('.arrow i');
    if (flame) flame.style.height = `${f.burnMax ? Math.ceil((f.burn / f.burnMax) * 13) * 100 / 13 : 0}%`;
    if (arrow) arrow.style.width = `${Math.floor((f.cook / 200) * 22) * 100 / 22}%`;
    for (const r of this.refs) if (r.arr === f.slots) { const html = slotHtml(r.arr[r.i]); if (r.el && r.el.dataset.h !== html) { r.el.innerHTML = html; r.el.dataset.h = html; } }
  }
  private place(): void {
    this.cursorEl.style.transform = `translate(${this.mx}px, ${this.my}px)`;
    this.cursorEl.style.display = this.cursor ? '' : 'none';
    const s = this.hover ? this.hover.arr[this.hover.i] : null;
    if (s && !this.cursor) {
      const def = items[s.id];
      let html = esc(itemName(s.id));
      if (def?.tool && def.tool.damage > 1) html += `<small>${def.tool.damage} Attack Damage</small>`;
      if (durabilityOf(s.id)) html += `<small>Durability: ${durabilityOf(s.id)-(s.d??0)} / ${durabilityOf(s.id)}</small>`;
      if(def?.armor)html+=`<small>+${def.armor.points} Armor${def.armor.toughness?` · +${def.armor.toughness} Toughness`:''}</small>`;
      if (def?.food) html += `<small>Restores ${def.food.hunger / 2} hunger</small>`;
      this.tip.innerHTML = html; this.tip.hidden = false;
      this.tip.style.transform = `translate(${Math.min(innerWidth - this.tip.offsetWidth - 8, this.mx + 14)}px, ${Math.max(4, this.my - 30)}px)`;
    } else this.tip.hidden = true;
  }
}

/** The little paper-doll in the inventory: front view of the player skin. */
function drawDoll(c: HTMLCanvasElement,inv:Slot[]=[]): void {
  const g = c.getContext('2d')!, px = (x: number, y: number, w: number, h: number, col: string): void => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  px(4, 0, 8, 8, '#c68e6f'); px(4, 0, 8, 3, '#4a3020'); px(4, 3, 1, 2, '#4a3020'); px(11, 3, 1, 2, '#4a3020');
  px(5, 4, 2, 1, '#ffffff'); px(9, 4, 2, 1, '#ffffff'); px(6, 4, 1, 1, '#3a5fc8'); px(9, 4, 1, 1, '#3a5fc8'); px(7, 5, 2, 1, '#a8705a'); px(6, 6, 4, 1, '#7a4a3a');
  px(4, 8, 8, 12, '#3f9a8f'); px(4, 8, 8, 1, '#56b5a9'); px(7, 8, 2, 2, '#c68e6f');
  px(0, 8, 4, 12, '#c68e6f'); px(12, 8, 4, 12, '#c68e6f'); px(0, 8, 4, 4, '#3f9a8f'); px(12, 8, 4, 4, '#3f9a8f');
  px(4, 20, 8, 12, '#3d4aa8'); px(8, 20, 1, 12, '#33408f'); px(4, 30, 8, 2, '#5a5a5a');
  for(let i=36;i<40;i++){const a=inv[i]&&items[inv[i]!.id]?.armor;if(!a)continue;const color=`#${a.color.toString(16).padStart(6,'0')}`;
   if(i===39){px(4,0,8,3,color);px(4,3,1,4,color);px(11,3,1,4,color);}
   if(i===38){px(4,8,8,11,color);px(0,8,4,5,color);px(12,8,4,5,color);px(7,8,2,2,'#495659');}
   if(i===37){px(4,20,8,3,color);px(4,23,4,5,color);px(8,23,4,5,color);}
   if(i===36){px(4,27,4,5,color);px(8,27,4,5,color);}
  }

}
