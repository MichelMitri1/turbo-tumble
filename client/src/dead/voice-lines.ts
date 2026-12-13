/**
 * Dead Wrong — Mister Stitches' script. Fixed lines, every question, every answer and every final
 * category are pre-recorded by `node tools/voice-render.mjs dead`; lines with names are voiced live.
 */
import { FINAL_SETS, TRIVIA } from './content';
import { FLOOR_INFO, type FloorKind } from './protocol';

export const VOICE = 'bm_george';

const NUM = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

export const LINE = {
  intro: 'Welcome, welcome, to Dead Wrong! I’m Mister Stitches, and this is my funhouse. The rules are simple. Answer my questions right, and you earn money. Answer them wrong, and you come with me to the Back Room. Don’t worry. Most people come back. As ghosts.',
  last: 'Last question. Make it count.',
  allRight: 'Everybody got it right. How very disappointing.',
  toBack: 'Wrong! Off to the Back Room with you.',
  ghosts: 'Ghosts, don’t sulk. You can still answer and earn money. And you can haunt the living.',
  survivedAll: 'Everybody survived. I’ll get you next time.',
  someDead: 'Oh dear. Somebody isn’t coming back.',
  finalIntro: 'This is it. The final round. Everyone races for the exit. I’ll name a category and show you three things. Pick every one that fits. Right picks move you forward. Wrong picks cancel them out. Get it exactly right for a bonus step. Whoever is in front gets one option fewer. Ghosts! Catch up with a living player, and you steal their body. Only the living can escape.',
  allDead: 'Everyone is dead. Well, that’s no fun. The richest corpse gets one more chance.',
  moved: 'Let’s see who moved.',
  swap: 'A body has been stolen!',
  noWinner: 'Nobody made it out. I’ll keep you all, then.',
  lobby: 'Come in, come in. Grab your phones and join the show.',
} as const;

export const qLine = (n: number, total: number) => (n === total ? LINE.last : `Question ${NUM[n - 1] ?? n}.`);
export const answerLine = (a: string) => `The answer is ${a}.`;
export const floorLine = (k: FloorKind) => `${FLOOR_INFO[k].name}. ${FLOOR_INFO[k].rules}`;

export const FIXED_LINES: string[] = [
  ...Object.values(LINE),
  ...NUM.map((n) => `Question ${n}.`),
  ...(Object.keys(FLOOR_INFO) as FloorKind[]).map(floorLine),
];

/** Lines that carry a player's name, voiced ahead of time in the lobby. */
export const nameLines = (n: string): string[] => [`${n}, you’re dead.`, `${n} survived.`, `${n} escaped! ${n} wins!`, `${n} is going to the Back Room.`];

export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();
export const speakable = (t: string): string => voiceKey(t).replace(/_{2,}/g, 'blank').replace(/×/g, 'times').replace(/−/g, 'minus');

/** Everything tools/voice-render.mjs pre-records for this game. */
export const ALL_LINES: string[] = [
  ...FIXED_LINES,
  ...TRIVIA.map((t) => t.q),
  ...TRIVIA.map((t) => answerLine(t.a[0])),
  ...FINAL_SETS.map((f) => f.prompt),
];
