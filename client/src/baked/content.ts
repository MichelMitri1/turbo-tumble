/**
 * Half-Baked content, all original: problem templates (one blank each, with a few house fills the bots
 * and the timer use), house invention names and taglines, and the house doodle generator that sketches
 * a contraption when an inventor (or a bot with no writers' room) runs out of time.
 */
import { NAP_H, NAP_W, type Drawing, type Label, type Stroke } from './protocol';

export interface ProblemTpl { t: string; fills: string[] }

/** `___` is the blank the player fills. */
export const PROBLEMS: ProblemTpl[] = [
  { t: 'I can never find my ___.', fills: ['left sock', 'car in a parking garage', 'glasses while I’m wearing them', 'TV remote', 'motivation on Mondays'] },
  { t: 'My neighbor won’t stop ___.', fills: ['practicing the bagpipes at 6 a.m.', 'mowing the lawn in a bathrobe', 'borrowing my ladder', 'waving at me through the window'] },
  { t: 'Every morning, my ___ is too cold.', fills: ['toilet seat', 'coffee', 'side of the bed', 'steering wheel'] },
  { t: 'I always spill ___ on my shirt.', fills: ['spaghetti sauce', 'coffee', 'soup', 'ketchup', 'hot sauce'] },
  { t: 'My cat keeps ___.', fills: ['knocking things off the table', 'sitting on my keyboard', 'screaming at 4 a.m.', 'judging me'] },
  { t: 'I’m tired of ___ in the shower.', fills: ['running out of hot water', 'dropping the soap', 'forgetting my towel', 'getting good ideas with no pen'] },
  { t: 'It takes me forever to ___.', fills: ['fold a fitted sheet', 'untangle my headphones', 'pick a movie', 'parallel park'] },
  { t: 'There’s never enough room for my ___.', fills: ['shoes', 'leftovers in the fridge', 'elbows on a plane', 'hat collection'] },
  { t: 'My kids won’t ___.', fills: ['eat their vegetables', 'go to bed', 'put their shoes on', 'stop asking “why?”'] },
  { t: 'I keep burning my ___.', fills: ['toast', 'tongue on soup', 'fingers on the oven tray', 'eyebrows on the grill'] },
  { t: 'Pigeons keep stealing my ___.', fills: ['sandwich', 'french fries', 'spot on the bench', 'bread crumbs'] },
  { t: 'I hate waiting for ___.', fills: ['the microwave', 'the bus in the rain', 'my nails to dry', 'water to boil'] },
  { t: 'My ___ is always tangled.', fills: ['phone charger', 'garden hose', 'Christmas lights', 'hair after a nap'] },
  { t: 'I can’t reach the ___.', fills: ['top shelf', 'itch in the middle of my back', 'last pickle in the jar', 'light switch from bed'] },
  { t: 'My dog is scared of ___.', fills: ['the vacuum cleaner', 'his own reflection', 'thunder', 'the mail carrier'] },
  { t: 'I always forget ___.', fills: ['where I parked', 'people’s names', 'my umbrella', 'to water the plants', 'my reusable bags'] },
  { t: 'My feet are always ___.', fills: ['freezing', 'sweaty', 'stepping on toy bricks', 'tired by noon'] },
  { t: 'I get bored while ___.', fills: ['waiting in line', 'brushing my teeth', 'on hold with the bank', 'folding laundry'] },
  { t: 'Somebody keeps eating my ___ from the office fridge.', fills: ['yogurt', 'labeled leftovers', 'birthday cake', 'pudding cup'] },
  { t: 'My house plants keep ___.', fills: ['dying', 'growing toward the neighbor’s window', 'getting knocked over', 'attracting fruit flies'] },
  { t: 'I sneeze every time I ___.', fills: ['look at the sun', 'dust the shelves', 'pet a cat', 'eat pepper'] },
  { t: 'My ice cream always ___.', fills: ['melts down my hand', 'falls off the cone', 'gets freezer burn', 'gets stolen by my roommate'] },
  { t: 'Getting out of bed in the ___ is impossible.', fills: ['winter', 'morning', 'middle of a good dream', 'dark'] },
  { t: 'My roommate never ___.', fills: ['does the dishes', 'replaces the toilet paper', 'closes the cupboards', 'knocks'] },
  { t: 'I can’t stop ___ during meetings.', fills: ['yawning', 'doodling', 'thinking about lunch', 'tapping my pen'] },
  { t: 'My umbrella always ___.', fills: ['flips inside out', 'gets left on the bus', 'drips on my shoes', 'disappears when it rains'] },
  { t: 'Seagulls keep ___ at the beach.', fills: ['stealing my chips', 'screaming at me', 'eyeing my sandwich', 'pooping on my towel'] },
  { t: 'I never know what to ___.', fills: ['make for dinner', 'say in a voicemail', 'do with my hands in photos', 'name my wifi'] },
  { t: 'My glasses keep ___.', fills: ['fogging up', 'sliding down my nose', 'getting sat on', 'smudging'] },
  { t: 'I hate ___ in the rain.', fills: ['walking the dog', 'carrying groceries', 'riding my bike', 'getting into the car'] },
  { t: 'My lunch is always ___ by noon.', fills: ['soggy', 'squished', 'eaten by someone else', 'too warm'] },
  { t: 'I keep losing at ___.', fills: ['rock paper scissors', 'board games with my grandma', 'staring contests with my cat', 'hide and seek'] },
  { t: 'My bathroom mirror is always ___.', fills: ['foggy', 'covered in toothpaste', 'judging me', 'too high'] },
  { t: 'I’m scared of ___ in the dark.', fills: ['stepping on the cat', 'stubbing my toe', 'the closet', 'the basement stairs'] },
  { t: 'My car smells like ___.', fills: ['old french fries', 'wet dog', 'a forgotten banana', 'gym socks'] },
  { t: 'I can’t open ___.', fills: ['pickle jars', 'plastic packaging', 'bags of chips quietly', 'child-proof bottles'] },
  { t: 'My hair always ___.', fills: ['frizzes in the humidity', 'looks bad on picture day', 'gets in my food', 'sticks up in the back'] },
  { t: 'People keep ___ me on the train.', fills: ['sneezing on', 'leaning on', 'talking to', 'reading over'] },
  { t: 'I’m always late because of ___.', fills: ['my snooze button', 'traffic', 'looking for my keys', 'one more episode'] },
  { t: 'My garden is overrun by ___.', fills: ['snails', 'weeds', 'rabbits', 'gnomes that I didn’t buy'] },
  { t: 'Doing ___ is so boring.', fills: ['taxes', 'the dishes', 'push-ups', 'the ironing'] },
  { t: 'I get hungry right after ___.', fills: ['brushing my teeth', 'dinner', 'the store closes', 'going to bed'] },
  { t: 'My shoelaces always ___.', fills: ['come untied', 'get soaked in puddles', 'break at the worst time', 'trip me up'] },
  { t: 'There’s always a ___ in my soup.', fills: ['fly', 'hair', 'mystery crunch', 'tiny ladle-sized surprise'] },
  { t: 'Birthday candles are too hard to ___.', fills: ['blow out', 'light', 'keep out of the frosting', 'count after forty'] },
  { t: 'My phone dies whenever ___.', fills: ['I need a map', 'I’m about to win', 'my mom calls', 'I take a photo'] },
  { t: 'I keep stepping in ___.', fills: ['puddles', 'gum', 'mystery wet spots', 'LEGO'] },
  { t: 'Nobody ever laughs at my ___.', fills: ['puns', 'impressions', 'interpretive dance', 'knock-knock jokes'] },
  { t: 'My popcorn always ___.', fills: ['burns', 'has unpopped kernels', 'spills in the car', 'gets stuck in my teeth'] },
  { t: 'I wish I could ___ faster.', fills: ['tie a tie', 'make breakfast', 'fall asleep', 'find a parking spot'] },
  { t: 'My grandpa keeps ___.', fills: ['falling asleep at dinner', 'calling the wrong number', 'telling the same story', 'losing his teeth'] },
  { t: 'It’s too awkward to ___.', fills: ['eat ribs on a date', 'hug a coworker', 'say goodbye twice', 'make small talk in elevators'] },
  { t: 'My toddler puts ___ in his mouth.', fills: ['crayons', 'the dog’s toys', 'sand', 'everything'] },
  { t: 'I always get the squeaky ___.', fills: ['shopping cart', 'chair', 'floorboard', 'office door'] },
  { t: 'The mosquitoes always bite my ___.', fills: ['ankles', 'ears at night', 'knuckles', 'face before photos'] },
  { t: 'My ___ never stays warm.', fills: ['pizza', 'tea', 'bath', 'side of the couch'] },
  { t: 'I can never decide ___.', fills: ['what to order', 'which socks to wear', 'where to sit', 'which line is faster'] },
  { t: 'Wrapping ___ is a nightmare.', fills: ['presents', 'burritos', 'round things', 'a cat for the vet'] },
  { t: 'My goldfish looks ___.', fills: ['bored', 'lonely', 'suspicious', 'hungry all the time'] },
  { t: 'I’m too lazy to ___.', fills: ['get up for the light switch', 'cook', 'walk the dog', 'change channels'] },
];

export const fillProblem = (tpl: string, fill: string) => tpl.replace('___', fill.trim());

/** House inventions: used when an inventor (or a bot with no writers' room) runs out of time. */
export const HOUSE_NAMES = [
  'The Fix-o-Matic 3000', 'The Gizmotron', 'The Whatchamajig Deluxe', 'The Problem Eater', 'The Contraptionator',
  'The Doodad Supreme', 'The Solvatron', 'The Spring-Loaded Helper', 'The Pocket Butler', 'The Gadget Galaxy',
  'The Thingamabob XL', 'The Auto-Mender', 'The Wonder Widget', 'The Clever Clamp', 'The Happy Hopper',
  'The Turbo Tidy', 'The Brain-in-a-Box', 'The Fixerupper Pro', 'The Mega Muddler', 'The Helpful Hose',
];
export const HOUSE_TAGLINES = [
  'It probably works!', 'Batteries not included. Or required. Or understood.', 'Solves your problem, makes three more.',
  'Now with 40% more springs!', 'Patent pending. Very pending.', 'As seen at the back of a garage!',
  'Ask your doctor if it’s right for you.', 'Because you deserve something.', 'Tested on exactly one cousin.',
  'Mostly harmless.', 'It’s like magic, but louder.', 'Some assembly required. Lots, actually.',
  'Results may vary wildly.', 'The future is half-baked!', 'You won’t believe it’s legal!',
];

export const shuffled = <T>(a: readonly T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  return b;
};
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!;
const r = (a: number, b: number) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ drawing helpers (also used to turn Claude's shapes into strokes)

/** A wobbly hand-drawn polyline through the points (flat x,y). */
export function wobble(pts: number[], amp = 3): number[] {
  const out: number[] = [];
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const [x0, y0, x1, y1] = [pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.ceil(len / 22));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      const j = k === 0 || k === n ? 0 : amp;
      out.push(Math.round(x0 + (x1 - x0) * t + r(-j, j)), Math.round(y0 + (y1 - y0) * t + r(-j, j)));
    }
  }
  return out;
}
export function circlePts(cx: number, cy: number, rx: number, ry = rx, from = 0, to = Math.PI * 2): number[] {
  const n = Math.max(10, Math.round((Math.max(rx, ry) * Math.abs(to - from)) / 14));
  const out: number[] = [];
  const j = r(-0.04, 0.04);
  for (let k = 0; k <= n; k++) {
    const a = from + ((to - from) * k) / n + j;
    const w = 1 + r(-0.03, 0.03);
    out.push(Math.round(cx + Math.cos(a) * rx * w), Math.round(cy + Math.sin(a) * ry * w));
  }
  return out;
}
export const rectPts = (x: number, y: number, w: number, h: number) => wobble([x, y, x + w, y, x + w, y + h, x, y + h, x, y - 2]);
export function arrowStrokes(x0: number, y0: number, x1: number, y1: number, c: number, w = 0): Stroke[] {
  const a = Math.atan2(y1 - y0, x1 - x0);
  const h = 26;
  return [
    { c, w, p: wobble([x0, y0, x1, y1], 2) },
    { c, w, p: [Math.round(x1 - Math.cos(a - 0.45) * h), Math.round(y1 - Math.sin(a - 0.45) * h), Math.round(x1), Math.round(y1), Math.round(x1 - Math.cos(a + 0.45) * h), Math.round(y1 - Math.sin(a + 0.45) * h)] },
  ];
}

const LABELS = ['patented gizmo', 'safety valve', 'extra springs', 'emergency button', 'turbo', 'hamster wheel', 'do not touch', 'magnets!', 'solar flap', 'snack slot', 'off switch (broken)', 'tube', 'brain chip', 'hydraulics', 'bell', 'whirligig', 'secret sauce', 'flux thingy', 'cup holder', 'remote'];

/** The house doodle: a body, a few attachments, arrows and labels. Different every time. */
export function houseDoodle(): Drawing {
  const s: Stroke[] = [];
  const l: Label[] = [];
  const cx = r(400, 600), cy = r(360, 430);
  const bw = r(220, 340), bh = r(150, 230);
  const body = pick(['box', 'blob', 'can']);
  if (body === 'box') s.push({ c: 0, w: 1, p: rectPts(cx - bw / 2, cy - bh / 2, bw, bh) });
  else if (body === 'blob') s.push({ c: 0, w: 1, p: circlePts(cx, cy, bw / 2, bh / 2) });
  else {
    s.push({ c: 0, w: 1, p: circlePts(cx, cy - bh / 2, bw / 2, 30) });
    s.push({ c: 0, w: 1, p: wobble([cx - bw / 2, cy - bh / 2, cx - bw / 2, cy + bh / 2]) });
    s.push({ c: 0, w: 1, p: wobble([cx + bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2]) });
    s.push({ c: 0, w: 1, p: circlePts(cx, cy + bh / 2, bw / 2, 30, 0, Math.PI) });
  }
  // Fill a little highlighter for colour.
  if (Math.random() < 0.7) s.push({ c: 4, w: 2, p: wobble([cx - bw / 3, cy + bh / 5, cx + bw / 3, cy + bh / 5], 6) });
  const parts = shuffled(['wheels', 'antenna', 'funnel', 'arm', 'spring', 'propeller', 'pipe', 'dial', 'legs']).slice(0, 3 + Math.floor(Math.random() * 2));
  for (const part of parts) {
    const c = pick([0, 0, 1, 2, 3]);
    if (part === 'wheels') { for (const dx of [-bw / 3, bw / 3]) { s.push({ c: 0, w: 1, p: circlePts(cx + dx, cy + bh / 2 + 34, 34) }); s.push({ c: 0, w: 0, p: circlePts(cx + dx, cy + bh / 2 + 34, 6) }); } }
    if (part === 'antenna') { s.push({ c: 0, w: 0, p: wobble([cx + bw / 4, cy - bh / 2, cx + bw / 4 + 20, cy - bh / 2 - 110]) }); s.push({ c: 1, w: 1, p: circlePts(cx + bw / 4 + 20, cy - bh / 2 - 122, 12) }); }
    if (part === 'funnel') { const x = cx - bw / 4; const y = cy - bh / 2; s.push({ c, w: 1, p: wobble([x - 60, y - 110, x - 12, y, x + 12, y, x + 60, y - 110, x - 60, y - 110]) }); }
    if (part === 'arm') { const x = cx + bw / 2, y = cy; s.push({ c: 0, w: 1, p: wobble([x, y, x + 90, y - 40, x + 150, y + 20]) }); s.push({ c, w: 1, p: circlePts(x + 165, y + 30, 18) }); }
    if (part === 'spring') { const x = cx - bw / 2; const pts: number[] = []; for (let k = 0; k <= 12; k++) pts.push(Math.round(x - 10 - k * 11), Math.round(cy + (k % 2 ? -26 : 26))); s.push({ c: 0, w: 0, p: pts }); s.push({ c, w: 1, p: rectPts(x - 175, cy - 40, 40, 80) }); }
    if (part === 'propeller') { const x = cx, y = cy - bh / 2 - 40; s.push({ c: 0, w: 0, p: wobble([x, cy - bh / 2, x, y]) }); s.push({ c, w: 1, p: circlePts(x - 50, y, 50, 14) }); s.push({ c, w: 1, p: circlePts(x + 50, y, 50, 14) }); }
    if (part === 'pipe') { const y = cy - bh / 4; s.push({ c, w: 1, p: wobble([cx - bw / 2, y, cx - bw / 2 - 120, y, cx - bw / 2 - 120, y + 160]) }); s.push({ c: 2, w: 0, p: wobble([cx - bw / 2 - 128, y + 180, cx - bw / 2 - 118, y + 205]) }); }
    if (part === 'dial') { s.push({ c: 0, w: 0, p: circlePts(cx + bw / 5, cy - bh / 6, 30) }); s.push({ c: 1, w: 0, p: wobble([cx + bw / 5, cy - bh / 6, cx + bw / 5 + 18, cy - bh / 6 - 18]) }); }
    if (part === 'legs') { for (const dx of [-bw / 3, bw / 3]) s.push({ c: 0, w: 1, p: wobble([cx + dx, cy + bh / 2, cx + dx + r(-30, 30), cy + bh / 2 + 110, cx + dx + 40, cy + bh / 2 + 112]) }); }
  }
  // Labels with arrows.
  const spots = shuffled([[90, 90], [800, 90], [90, 640], [780, 650], [820, 360]]).slice(0, 2 + Math.floor(Math.random() * 2));
  for (const [lx, ly] of spots) {
    const t = pick(LABELS);
    if (l.some((x) => x.t === t)) continue;
    l.push({ x: lx!, y: ly!, t, c: 2 });
    s.push(...arrowStrokes(lx! + 60, ly! + (ly! < 300 ? 25 : -35), cx + (lx! < 500 ? -bw / 4 : bw / 4), cy + (ly! < 300 ? -bh / 3 : bh / 3), 2));
  }
  return { s: s.map((x) => ({ ...x, p: x.p.map((v, i) => Math.max(0, Math.min(i % 2 ? NAP_H : NAP_W, v))) })), l };
}

export function houseInvention(): { name: string; tagline: string; d: Drawing } {
  return { name: pick(HOUSE_NAMES), tagline: pick(HOUSE_TAGLINES), d: houseDoodle() };
}

/** A shape as Claude describes it (0..100 units), turned into napkin strokes. */
export interface Shape { k: 'line' | 'poly' | 'circle' | 'rect' | 'arrow' | 'text'; c: number; n: number[]; t?: string }

export function shapesToDrawing(shapes: Shape[]): Drawing {
  const s: Stroke[] = [];
  const l: Label[] = [];
  const X = (v: number) => Math.max(0, Math.min(NAP_W, Math.round((v / 100) * NAP_W)));
  const Y = (v: number) => Math.max(0, Math.min(NAP_H, Math.round((v / 100) * NAP_H)));
  for (const sh of shapes.slice(0, 80)) {
    const c = Number.isInteger(sh.c) && sh.c >= 0 && sh.c < 5 ? sh.c : 0;
    const n = (sh.n ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v));
    const w = c === 4 ? 2 : 1;
    if ((sh.k === 'line' || sh.k === 'poly') && n.length >= 4) {
      const pts: number[] = [];
      for (let i = 0; i + 1 < n.length; i += 2) pts.push(X(n[i]!), Y(n[i + 1]!));
      s.push({ c, w, p: wobble(pts, 2) });
    } else if (sh.k === 'arrow' && n.length >= 4) s.push(...arrowStrokes(X(n[0]!), Y(n[1]!), X(n[2]!), Y(n[3]!), c));
    else if (sh.k === 'circle' && n.length >= 3) s.push({ c, w, p: circlePts(X(n[0]!), Y(n[1]!), (n[2]! / 100) * NAP_W, (n[3] ?? n[2]!) / 100 * NAP_W) });
    else if (sh.k === 'rect' && n.length >= 4) s.push({ c, w, p: rectPts(X(n[0]!), Y(n[1]!), (n[2]! / 100) * NAP_W, (n[3]! / 100) * NAP_H) });
    else if (sh.k === 'text' && n.length >= 2 && sh.t) l.push({ x: X(n[0]!), y: Y(n[1]!), t: sh.t.slice(0, 22), c: c === 4 ? 0 : c });
  }
  return { s, l: l.slice(0, 12) };
}
