/**
 * Spinnacle — the Grand Gyro's script. Fixed lines, every question, every clue and every rule card are
 * pre-recorded by `node tools/voice-render.mjs spin`; lines with names, players' questions and the
 * Answer Wheel's answers are voiced live.
 */
import { QUESTIONS } from './content';
import { POWER_HOW, POWER_NAMES, Q_HOW, Q_NAMES, type PowerKind, type QType } from './protocol';

export const VOICE = 'am_onyx';

export const LINE = {
  lobby: 'Behold! It is I, the Grand Gyro. Mortals, take out your phones and join my spectacle.',
  ask: 'Before we begin, each of you may ask me one question. Anything at all. The champion will receive my answer. The rest of you will receive nothing. Type it now.',
  intro: 'Welcome to Spinnacle, the trivia spectacular high above the clouds! I am the Grand Gyro: all-knowing, all-spinning, and extremely handsome. Answer my questions to earn slices. Put your slices on my magnificent wheel. Then spin me. Reach twenty thousand points, and you may spin the Winner Wheel.',
  round1: 'Round one! Three questions, then we spin.',
  round2: 'Round two! My pot grows richer.',
  round3: 'The final round! Whoever does best on the last question wins my Power Slice.',
  roundMore: 'Another round! I am not tired. Wheels do not get tired.',
  timeUp: 'Time is up!',
  tally: 'Let us count your slices.',
  place: 'Place your slices on my wheel! Pile them up or spread them out. Gold wedges pay double.',
  placePower: 'Whoever holds the Power Slice, put it somewhere special.',
  empty: 'Nobody is there! The pot rolls over.',
  paid: 'Pay up!',
  x2: 'Double! Magnificent.',
  share: 'Pot share! Neighbours, rejoice.',
  crowd: 'The crowd wedge! The rest of you, vote!',
  skull: 'A skull! How tragic. For you, not for me.',
  power: 'The Power Slice! Choose your power.',
  powerPick: 'Choose wisely.',
  winnerSkull: 'A skull! Not yet, my friend. Not yet.',
  champion: 'We have a champion!',
  oracle: 'As promised, I shall answer your question. Spin the Answer Wheel!',
  podium: 'And as for the rest of your questions…',
  pollDone: 'The crowd has spoken.',
  noSlices: 'No slices for anyone! Disappointing.',
} as const;

export const roundLine = (r: number) => (r === 1 ? LINE.round1 : r === 2 ? LINE.round2 : r === 3 ? LINE.round3 : LINE.roundMore);
export const typeLine = (t: QType) => `${Q_NAMES[t]}! ${Q_HOW[t]}`;
export const powerLine = (k: PowerKind) => `${POWER_NAMES[k]}! ${POWER_HOW[k]}`;
export const clueLine = (c: string) => c;

export const FIXED_LINES: string[] = [...Object.values(LINE)];

/** Lines that carry a player's name, voiced ahead of time in the lobby. */
export const nameLines = (n: string): string[] => [`${n}, spin me!`, `${n}, you have reached twenty thousand! Spin the Winner Wheel!`, `${n} is the champion!`];

export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();
export const speakable = (t: string): string => voiceKey(t).replace(/×/g, 'times ').replace(/…/g, '...').replace(/’/g, "'");

/** Everything tools/voice-render.mjs pre-records for this game. */
export const ALL_LINES: string[] = [
  ...FIXED_LINES,
  ...(Object.keys(Q_NAMES) as QType[]).map(typeLine),
  ...(Object.keys(POWER_NAMES) as PowerKind[]).map(powerLine),
  ...QUESTIONS.map((q) => q.prompt),
  ...QUESTIONS.flatMap((q) => (q.type === 'think' ? q.clues : [])),
];
