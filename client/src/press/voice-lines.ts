/**
 * The narrator's script. Every line here (plus every prompt) is pre-recorded by
 * `node tools/voice-render.mjs press`;
 * anything else (names, answers) is voiced live by the voice worker in the same Kokoro voice.
 */
import { FINAL_PROMPTS, PROMPTS } from './prompts';

export const VOICE = 'af_heart';

export const INTRO_TEXT = [
  '',
  'Each of you gets two prompts on your phone. Write something funny. Then vote for the answer you like best.',
  'Double points this round. Same rules, sharper pencils.',
  'Everyone answers the same prompt. Then hand out your Gold, Silver and Bronze stamps.',
];

export const LINE = {
  intro: ['', `Round One! ${INTRO_TEXT[1]}`, `Round Two! ${INTRO_TEXT[2]}`, `The Front Page! ${INTRO_TEXT[3]}`],
  frontPage: 'The front page. Everyone answers this one.',
  or: 'or',
  copycats: 'Copycats! You both wrote the same thing. No points.',
  tie: 'It’s a tie!',
  stamps: 'Hand out your stamps.',
  noAnswer: 'No answer.',
} as const;

export const FIXED_LINES: string[] = [...LINE.intro.filter(Boolean), LINE.frontPage, LINE.or, LINE.copycats, LINE.tie, LINE.stamps, LINE.noAnswer];

/** Lookup key for a line (whitespace-normalised). */
export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();
/** What actually gets spoken: blanks read as "blank". */
export const speakable = (t: string): string => voiceKey(t).replace(/_{2,}/g, 'blank');

/** Everything tools/voice-render.mjs pre-records for this game. */
export const ALL_LINES: string[] = [...FIXED_LINES, ...PROMPTS, ...FINAL_PROMPTS];
