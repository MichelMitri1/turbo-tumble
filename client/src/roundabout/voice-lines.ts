/**
 * Roundabout — the host's script. Fixed lines and "It was …!" for every prompt are pre-recorded by
 * `node tools/voice-render.mjs roundabout`; sentences, guesses and names are voiced live.
 */
import { PROMPTS, type Cat } from './content';

export const VOICE = 'af_heart';

export const LINE = {
  intro: [
    '',
    'Welcome to Roundabout! One of you gets a secret. You describe it, but only with the words I give you. Everyone else, shout out guesses on your phones. The quicker it falls, the more you both score.',
    'Round two! Same rules, double points. Use their wrong guesses. That’s what they’re for.',
  ],
  final: 'Final round! This time I describe, and you all guess at once. First to get it scores the most. Three to go.',
  pick: 'is up. Pick something to describe.',
  pickGeneric: 'Pick something to describe.',
  start: 'Go!',
  timeUp: 'Time’s up!',
  gaveUp: 'They gave up.',
  nobody: 'Nobody got it.',
  scores: 'Here’s where everybody stands.',
  rapidNext: 'Next one.',
  close: 'Ooh, close!',
} as const;

export const CAT_LINE: Record<Cat, string> = {
  thing: 'It’s a thing.',
  person: 'It’s a person.',
  place: 'It’s a place.',
  story: 'It’s a story.',
};

export const itWas = (answer: string) => `It was ${answer}!`;

export const FIXED_LINES: string[] = [
  ...LINE.intro.filter(Boolean), LINE.final, LINE.pickGeneric, LINE.start, LINE.timeUp, LINE.gaveUp, LINE.nobody, LINE.scores, LINE.rapidNext, LINE.close,
  ...Object.values(CAT_LINE),
];

/** Lines that carry a player's name, voiced ahead of time in the lobby. */
export const nameLines = (n: string): string[] => [`${n} ${LINE.pick}`, `${n} got it!`, `${n} is in the lead.`, `And the winner is ${n}!`];

export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();
export const speakable = (t: string): string => voiceKey(t).replace(/_{2,}/g, 'blank');

/** Everything tools/voice-render.mjs pre-records for this game. */
export const ALL_LINES: string[] = [...FIXED_LINES, ...PROMPTS.map((p) => itWas(p.answer))];

