/**
 * Slingularity — Quasar Quinn's script. Fixed lines are pre-recorded by
 * `node tools/voice-render.mjs sling`; lines with player names are voiced live.
 */
import { ALIENS, GAUNTLETS, POWERS, type AlienKind, type GauntletId } from './game';

export const VOICE = 'am_fenrir';

export const LINE = {
  lobby: 'Greetings, Earthlings! Welcome to Slingularity, the most dangerous game show in eleven galaxies! Grab your phones and step into the dome.',
  select: 'Pick your gauntlet, contestants! Three lives, three gauntlets, and absolutely no refunds.',
  tutorialStart: 'First time in the dome? Let’s learn how not to die.',
  level: ['Level one! Fling yourselves!', 'Level two! Here they come!', 'Level three! Keep flinging!', 'Level four! The final level of this gauntlet!'],
  clear: 'Level cleared! The crowd goes wild!',
  clearKo: 'Level cleared, but somebody was still floating. That costs you a life!',
  fail: 'Everybody’s floating! That’s a life gone.',
  gauntletEnd: 'Gauntlet survived! But the show must go on!',
  over: 'Out of lives! Game over, Earthlings. Thanks for dying on Slingularity!',
  won: 'You survived the whole series! Unbelievable! Somebody check the ratings!',
  tutorialDone: 'Tutorial complete! You are now legally qualified to be flung at aliens.',
  prize: 'Look at that, a brand new prize!',
  newAlien: 'Uh oh. Something new is in the dome.',
  power: 'Power up! The whole team gets it!',
  results: 'Let’s see how much you earned for the studio!',
} as const;

export const gauntletLine = (g: GauntletId) => (g === 'tutorial' ? 'Welcome to the Tutorial!' : g === 'hell' ? 'Welcome to HELL. Good luck.' : `Welcome to the ${GAUNTLETS[g].name} gauntlet!`);
export const alienLine = (k: AlienKind) => `Meet the ${ALIENS[k].name}! ${ALIENS[k].blurb}`;
export const powerLine = (k: keyof typeof POWERS) => `${POWERS[k].name}!`;
export const nameLines = (n: string): string[] => [`${n} is floating! Somebody bump them!`, `${n} is the crowd favourite!`];

export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();
export const speakable = (t: string): string => voiceKey(t).replace(/…/g, '...');

export const ALL_LINES: string[] = [
  ...Object.values(LINE).flat(),
  ...(Object.keys(GAUNTLETS) as GauntletId[]).map(gauntletLine),
  ...(Object.keys(ALIENS) as AlienKind[]).filter((k) => k !== 'glopling').map(alienLine),
  ...(Object.keys(POWERS) as Array<keyof typeof POWERS>).map(powerLine),
];
