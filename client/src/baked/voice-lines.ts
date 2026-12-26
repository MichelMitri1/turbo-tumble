/**
 * Half-Baked — Mister Moolah's script. Fixed lines are pre-recorded by
 * `node tools/voice-render.mjs baked`; problems, product names and lines with names are voiced live.
 */
export const VOICE = 'bm_lewis';

export const LINE = {
  lobby: 'Welcome, welcome, to the Expo of Tomorrow! Grab your phones, inventors. Fortunes await.',
  intro: 'Good evening, inventors! I am Mister Moolah, and I have money to burn. Tonight you will write the world’s problems, solve each other’s with dazzling inventions, and pitch them to this room of savvy investors. Hit your funding goal, and everybody gets rich. Mostly me.',
  problems: 'First, the problems! Finish each sentence with an everyday annoyance that desperately needs an invention.',
  choose: 'Now choose a problem to solve. Pick the one that sparks genius. Or at least a spark.',
  draw: 'To the drawing board! Sketch your invention on the napkin, then give it a name and a tagline that sells.',
  finalPick: 'The finale! Our inventor in last place gets to choose one problem for everybody to solve.',
  finalDraw: 'Everybody solves the same problem this time. May the best gadget win!',
  pitchIntro: 'Pitch time! Inventors, present your creations. Investors, react away.',
  invest: 'Investors, open your wallets! Place your chips on your favourite inventions. Not your own, you rascals.',
  funding: 'Let’s see who got funded.',
  scores: 'A quick look at the balance sheet.',
  podium: 'What a night! The markets are closed.',
  host: 'Allow me.',
  noFunding: 'Not funded. Back to the garage!',
  funded: 'Fully funded!',
  round1: 'Round one! Write problems, invent solutions, and pitch them to the room.',
  round2: 'Round two! The stakes are doubled. So are my expectations.',
  round3: 'The grand finale! One problem, every inventor, and the biggest chips of the night.',
} as const;

export const FIXED_LINES: string[] = [...Object.values(LINE)];

/** Lines that carry a player's name, voiced ahead of time in the lobby. */
export const nameLines = (n: string): string[] => [`${n}, the floor is yours!`, `${n} is choosing the final problem.`, `${n} is the tycoon of tomorrow!`];

export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();
export const speakable = (t: string): string => voiceKey(t).replace(/_{2,}/g, 'blank').replace(/…/g, '...').replace(/\$([\d,]+)/g, '$1 dollars');

/** Everything tools/voice-render.mjs pre-records for this game. */
export const ALL_LINES: string[] = [...FIXED_LINES];
