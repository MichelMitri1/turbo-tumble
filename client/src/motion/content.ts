/**
 * Motion Sickness house content: motions for when nobody writes one, sparks to get players started,
 * heckles, amendment words and stock speeches for bots when Claude isn't available. All original.
 */
import { bare, words } from './protocol';

export const HOUSE_MOTIONS = [
  'All menus need photos of the food on them',
  'The high school mascot should be really, really scary',
  'We need more spiders',
  'Socks with sandals should be the law',
  'Every town needs a moat',
  'Birthday candles are a fire hazard and must be banned',
  'Pigeons deserve the right to vote',
  'Breakfast for dinner should be mandatory on Tuesdays',
  'All meetings should be held in a hot tub',
  'Cats should have to pay rent',
  'Escalators are just lazy stairs',
  'The library should sell hot dogs',
  'Every car should come with a horn that plays jazz',
  'Kids should run the town on Fridays',
  'Cereal is a soup',
  'Clowns should be allowed in court',
  'The moon is overrated',
  'Ghosts should pay property taxes',
  'Every umbrella needs a cupholder',
  'Pineapple belongs on everything',
  'Mondays should be cancelled',
  'Toddlers should be given tiny briefcases',
  'Napping should be an Olympic sport',
  'All dogs should wear little hats',
  'Elevators need a dance floor',
  'Mayonnaise should be classified as a weapon',
  'Grandmas should be in charge of the army',
  'Fountains should be filled with soup',
  'We need a second Christmas in July',
  'Every house should have a slide instead of stairs',
  'Mimes should be allowed to speak once a year',
  'The town needs a giant statue of a raccoon',
  'Phones should only work while you hop on one foot',
  'Lawns should be replaced with ball pits',
  'Vegetables are just a scam by farmers',
  'Every street should be named after a dog',
  'Pirates had the right idea',
  'Bedtime should be abolished',
  'Sneezing should require a permit',
  'Ducks are secretly in charge',
  'Weddings should end with a wrestling match',
  'The post office should deliver pizza',
  'Every family needs a pet goat',
  'Thunderstorms should come with a warning song',
  'Robots should be allowed to adopt cats',
  'Fireworks should be legal indoors',
  'Every town needs its own volcano',
  'Ketchup should go on ice cream',
  'Teachers should wear capes',
  'Grocery stores need a lazy river',
  'Sand is the worst invention',
  'Haircuts should be decided by coin toss',
  'Babies should be allowed to drive bumper cars',
  'The town clock should run backwards',
  'Every hat should have a propeller',
  'Squirrels are planning something',
  'Picnics should be banned until the ants apologise',
  'Socks should be sold one at a time',
  'Libraries should have a mosh pit',
  'Nobody actually likes jazz',
  'Mustaches should be mandatory for mayors',
  'Garden gnomes deserve a pension',
  'Pillows should be shaped like hot dogs',
  'Recess should be extended to adults',
  'The bus should be pulled by horses again',
  'Tacos are a type of sandwich',
  'Goldfish are smarter than people',
  'Every bathroom should have a doorbell',
  'Hiccups should be treated as a national emergency',
  'The internet was a mistake',
  'Frogs should be given medals',
  'Parking tickets should be paid in cookies',
  'Snowmen have rights too',
  'Every meal should end with a dramatic speech',
  'Bowling alleys should serve fine dining',
  'Clouds should be taxed',
  'We should bring back knights',
  'Musicals should replace the news',
  'Every bike should have a horn that moos',
  'The town flag should be a picture of a sandwich',
];

/** Starters for players who freeze at a blank box (tap to prefill). */
export const SPARKS = [
  'We need more ___', '___ should be illegal', 'Every town needs a ___', '___ deserve the right to vote',
  '___ is overrated', 'All ___ should wear tiny hats', '___ should be mandatory', 'Kids should be in charge of ___',
  '___ is secretly a sandwich', 'The library should sell ___', 'We should replace money with ___', '___ should be taught in school',
];

export const HOUSE_HECKLES = [
  'Source??', 'My cousin agrees!', 'Objection!', 'Think of the ducks!', 'Boo! Hiss!', 'Says who?', 'Louder!',
  'I was promised snacks', 'Hear, hear!', 'That’s just your opinion', 'Ask my mom', 'This is going on my blog',
  'Citation needed', 'What about the bees?', 'Sounds expensive', 'Wrong, but I love it', 'Recount!', 'Order! Order!',
  'Is this on the test?', 'You lost me at hello', 'Facts!', 'Respectfully, no', 'Bold of you', 'Who invited this guy',
];

/** Replacement words the house (and dumb bots) use to amend a motion. */
export const AMEND_WORDS = [
  'spicy', 'haunted', 'tiny', 'enormous', 'naked', 'sentient', 'wet', 'invisible', 'angry', 'fancy', 'radioactive',
  'clowns', 'goats', 'pirates', 'grandmas', 'robots', 'ghosts', 'ducks', 'lasers', 'pudding', 'socks', 'raccoons',
  'cheese', 'hotter', 'louder', 'sticky', 'Victorian', 'buttered', 'feral', 'glittery', 'underwater', 'medieval',
];

const STOP = new Set(['a', 'an', 'the', 'of', 'to', 'in', 'on', 'be', 'is', 'are', 'and', 'or', 'for', 'should', 'need', 'needs', 'we', 'it', 'its', 'with', 'by', 'at', 'as', 'all', 'every', 'have', 'has', 'was', 'were', 'than', 'that', 'this', 'just', 'only', 'their', 'our', 'your', 'my', 'more', 'less', 'until']);
export const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!;
export function shuffled<T>(a: readonly T[]): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j]!, r[i]!]; }
  return r;
}

/** A word worth swapping: not a little word. */
export function houseAmend(motion: string): { i: number; w: string } {
  const ws = words(motion);
  const good = ws.map((w, i) => ({ w: bare(w), i })).filter((x) => x.w.length > 2 && !STOP.has(x.w.toLowerCase()));
  const at = good.length ? pick(good).i : Math.max(0, ws.length - 1);
  let w = pick(AMEND_WORDS);
  if (w.toLowerCase() === bare(ws[at] ?? '').toLowerCase()) w = pick(AMEND_WORDS);
  return { i: at, w };
}

const FOR_OPEN = [
  'Friends, neighbours, fellow taxpayers. {M}. My grandmother believed it, and she lived to be ninety-four. Coincidence? I think not.',
  'Look around you. Look at this town. Now imagine it if {m}. Better, right? I rest my case. Actually, I don’t. I have more.',
  'I didn’t come here to make friends. I came here because {m}, and somebody has to say it.',
  'Scientists agree. Well, one scientist. He’s my uncle. And he says {m}.',
  'Picture your children. Picture their little faces when they find out that {m}. Pure joy. Vote for joy.',
];
const CON_OPEN = [
  'Absolutely not. {M}? That is exactly what they want you to think. And who are they? Exactly.',
  'I have lived in this town for forty years, and never once have I thought that {m}. Not once. Not even on a Tuesday.',
  'My opponent says {m}. My opponent also wears their shoes in the bath. Think about it.',
  'Let me tell you what happens if {m}. Chaos. Riots. Geese everywhere. Is that what you want?',
  'Folks, this is a slippery slope. Today {m}. Tomorrow? Who knows. Probably something worse.',
];
const FOR_REBUT = [
  'They changed the motion, and guess what? I’m still right. {M}. Even more now.',
  'Honestly? This new version is better. {M}. I would die on this hill. It’s a nice hill.',
  'An amendment! How convenient for my opponent. But {m}, and you all know it in your hearts.',
];
const CON_REBUT = [
  '{M}? Now it’s even worse! This is madness, and I will not stand for it. I will, however, sit for it.',
  'You heard the amendment. {M}. Say it out loud and tell me that doesn’t sound unhinged.',
  'My opponent is clearly fine with the idea that {m}. I am not. Choose wisely, neighbours.',
];

const fill = (tpl: string, motion: string) => {
  const m = motion.replace(/[.!?]+$/, '');
  return tpl.replace('{M}', m.charAt(0).toUpperCase() + m.slice(1)).replace('{m}', m.charAt(0).toLowerCase() + m.slice(1));
};
export const houseSpeech = (side: 'pro' | 'con', rebuttal: boolean, motion: string) =>
  fill(pick(rebuttal ? (side === 'pro' ? FOR_REBUT : CON_REBUT) : side === 'pro' ? FOR_OPEN : CON_OPEN), motion);
