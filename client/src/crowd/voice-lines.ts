/**
 * Tough Crowd — Admiral Squawk's script. Fixed lines and every category are pre-recorded by
 * `node tools/voice-render.mjs crowd`; jokes the Admiral reads and lines with names are voiced live.
 */
import { CATEGORIES } from './content';

export const VOICE = 'am_puck';

export const LINE = {
  lobby: 'Ahoy! Welcome aboard the S.S. Tough Crowd. Grab your phones and come on deck.',
  intro: 'Welcome aboard the Tough Crowd, the only showboat where the audience bites back! I’m Admiral Squawk, your captain of comedy. Tonight you write the jokes, you tell the jokes, and this crowd decides who sinks. First, let’s fill the joke pot.',
  words: 'Throw some words in the pot! Give me things that fit the category.',
  write: 'The writers’ room is open! Pick a setup, pick a word from the pot, and finish it with your best punchline.',
  round1: 'Round one: Showtime! Pick a joke, then tell it head to head. Read it out loud like you mean it. The crowd votes for the funnier one.',
  round2: 'Round two: Top That! Every one of you rewrote somebody else’s punchline. Same setup, two punchlines. May the funnier one win.',
  round3: 'The grand finale! Pick your best joke of the night. Everybody performs, everybody votes, and every vote counts double.',
  topWrite: 'Now top somebody else’s joke. Same setup, your punchline. Make it funnier.',
  vote: 'Crowd, vote now!',
  ovation: 'A standing ovation!',
  tie: 'It’s a tie!',
  crickets: 'Crickets. Tough crowd.',
  scores: 'Let’s check the scoreboard.',
  podium: 'Land ho! That’s the show, folks.',
} as const;

export const categoryLine = (prompt: string) => `The category is: ${prompt}.`;

export const FIXED_LINES: string[] = [...Object.values(LINE)];

/** Lines that carry a player's name, voiced ahead of time in the lobby. */
export const nameLines = (n: string): string[] => [`${n}, you’re up!`, `${n} takes it!`, `${n} is the funniest comic on the river!`];

export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();
export const speakable = (t: string): string => voiceKey(t).replace(/_{2,}/g, 'blank').replace(/…/g, '...');

/** Everything tools/voice-render.mjs pre-records for this game. */
export const ALL_LINES: string[] = [...FIXED_LINES, ...CATEGORIES.map((c) => categoryLine(c.prompt))];
