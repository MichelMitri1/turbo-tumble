/**
 * Bar Fight — DJ Static's script. Fixed lines are pre-recorded by `node tools/voice-render.mjs bars`;
 * lines with names are voiced live. The Beatbots' raps are voiced live in each robot's own voice.
 */
export const VOICE = 'am_michael';

export const LINE = {
  lobby: 'Yo, yo, yo! DJ Static, live from the rooftop. Grab your phones and plug in.',
  intro: 'Welcome to Bar Fight, the only rap battle where the rappers are kitchen appliances! I’m DJ Static. Every round you battle one opponent. On your phone, finish a line with your own words, then write a line that rhymes with it. Do that twice. Your robot raps it over my beat. The crowd smashes fire or boo, then everybody else votes. Three rounds. Let’s get it!',
  house: 'Odd number of rappers tonight, so my old buddy Glitch is jumping in.',
  round1: 'Round one! Matchups are random. Get writing!',
  round2: 'Round two! New opponents, and the points just tripled.',
  round3: 'Final round! Matchups by the standings. Neighbors on the scoreboard, face to face, for the biggest points of the night.',
  write: 'Pens out! Fill in the blank, then write a line that rhymes with it. Two verses. Go!',
  battle: 'Battle time!',
  drop: 'Drop the beat!',
  answer: 'Now, the response!',
  vote: 'Everybody else, vote now! Who had the better bars?',
  tieCheers: 'It’s a tie! The cheers break it.',
  tieCoin: 'A dead tie! Let’s flip a coin.',
  scores: 'Let’s check the standings.',
  podium: 'That’s the night! Put your hands up for the champion of the rooftop!',
} as const;

export const FIXED_LINES: string[] = [...Object.values(LINE)];

/** Lines with a player's name, voiced ahead of time in the lobby. */
export const nameLines = (n: string): string[] => [`${n} takes the battle!`, `${n} is the champion of the rooftop!`];
export const versusLine = (a: string, b: string) => `${a}, versus, ${b}!`;

export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();
export const speakable = (t: string): string => voiceKey(t).replace(/…/g, '...');

/** Everything tools/voice-render.mjs pre-records for this game. */
export const ALL_LINES: string[] = [...FIXED_LINES];
