/** Original pixel paintings for the existing box creatures. No downloaded skin assets. */
import { hashI } from '../noise';
export type Face = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';
export type Pixel = (x: number, y: number, color: number) => void;
export type Paint = (face: Face, w: number, h: number, set: Pixel) => void;
const shade = (color: number, amount: number): number => (Math.round(((color >> 16) & 255) * amount) << 16) | (Math.round(((color >> 8) & 255) * amount) << 8) | Math.round((color & 255) * amount);

/** Paint surface structure before each model's hand-placed facial features. */
export function paintMobSkin(kind: string, part: string, face: Face, w: number, h: number, set: Pixel): void {
  const seed = hashI(kind.length, part.length, face.charCodeAt(0), 6179);
  const noise = (x: number, y: number, scale = 1): number => hashI(Math.floor(x / scale), Math.floor(y / scale), seed, 927) / 4294967296;
  const body = part === 'body', leg = part.startsWith('leg'), head = part === 'head';
  const side = face !== 'top' && face !== 'bottom';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = noise(x, y), patch = noise(x, y, 2);
    if (kind === 'pig' && (body || leg || head)) {
      const skin = face === 'bottom' ? 0xd99191 : 0xeda7a1;
      set(x, y, shade(skin, n > .8 ? .94 : n < .13 ? 1.04 : 1));
      if (body && side && y > h - 3) set(x, y, shade(0xe6a19c, .98 + n * .04));
      if (leg && (face === 'bottom' || side && y >= h - 2)) set(x, y, y === h - 1 ? 0xa96f6b : 0xc88c86);
      if (body && face === 'back' && x === Math.floor(w / 2) && y >= 3 && y <= 5) set(x, y, 0xcf8580);
    } else if (kind === 'cow' && (body || head || leg)) {
      const hide = patch > .64 ? (n > .6 ? 0xe7e4d9 : 0xf3f0e6) : (n > .7 ? 0x574333 : 0x443528);
      set(x, y, hide);
      if (leg && (face === 'bottom' || side && y >= h - 2)) set(x, y, noise(x, y) > .5 ? 0x55534e : 0x77736b);
    } else if (kind === 'sheep' && body) {
      // Small interlocking wool tufts, with dark undersides and bright crowns.
      const tuftY = (y + (Math.floor(x / 3) & 1)) % 3, tuftX = x % 3;
      set(x, y, tuftY === 2 ? 0xd7d7ce : tuftX === 0 ? 0xe5e5dc : n > .7 ? 0xf8f7ed : 0xefeee5);
      if (face === 'bottom') set(x, y, shade(0xe4e2d8, .95 + n * .04));
    } else if (kind === 'chicken' && (body || part.startsWith('wing'))) {
      const feather = y % 3 === 2 && x % 2 === 0 ? 0xd9ded7 : n > .7 ? 0xfaf9ed : 0xeeeee4;
      set(x, y, feather);
    } else if (kind === 'zombie') {
      if (head || part.startsWith('arm')) {
        set(x, y, patch < .2 ? 0x4c6940 : patch > .8 ? 0x72915a : n > .5 ? 0x62834e : 0x5a7b48);
        if (head && face === 'back' && y < 3) set(x, y, patch > .45 ? 0x435538 : 0x526a40);
      }
      if (body || part.startsWith('arm') && (face === 'top' || y < 4)) {
        set(x, y, shade(0x348b8e, .9 + n * .16));
        if (side && x === w - 1) set(x, y, 0x286e76);
        if (body && side && y >= h - 2) set(x, y, (x + y) % 3 === 0 ? 0x354878 : 0x2d747f);
        if (body && face === 'back' && x > 1 && x < w - 2 && y >= 4 && y <= 6) set(x, y, n > .5 ? 0x2a727a : 0x307e83);
      }
      if (leg) {
        set(x, y, shade(0x4c527f, .86 + n * .19));
        if (side && y === 6 && x > 0 && x < w - 1) set(x, y, 0x454866);
        if (face === 'bottom' || side && y >= h - 2) set(x, y, n > .5 ? 0x454744 : 0x51534d);
      }
    } else if(kind==='skeleton'){
      set(x,y,n>.8?0xe2e0d0:n<.17?0xa5aa9b:0xc8caba);
      if(part.includes('bow'))set(x,y,n>.5?0x9d7949:0x765232);if(part.includes('string'))set(x,y,0xcfd1bd);
    } else if(kind==='spider'){
      set(x,y,patch>.6?0x453c35:0x302b28);if(body&&side&&y%3===0)set(x,y,0x554637);
    } else if(kind==='cod'||kind==='salmon'){
      const color=kind==='cod'?0xb6a77e:0xb25e52;
      if(body)set(x,y,shade(color,(face==='top'?.7:face==='bottom'?1.2:1)*(n>.7?1.07:.96)));
    } else if (kind === 'creeper') {
      const green = [0x335e29, 0x497a32, 0x649744, 0x82b757, 0xa1c87a, 0xc1d69b];
      const index = Math.min(green.length - 1, Math.floor(patch * green.length));
      set(x, y, shade(green[index], .93 + n * .12));
      if (leg && side && y >= h - 1) set(x, y, x % 2 === 0 ? 0x303d28 : 0x52743a);
    }
  }
}
