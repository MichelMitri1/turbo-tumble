/**
 * Motion Sickness — Mayor Honkworth's script. Fixed lines are pre-recorded by
 * `node tools/voice-render.mjs motion`; motions, names and bots' speeches are voiced live.
 */
export const VOICE = 'bm_fable';

export const LINE = {
  lobby: 'Order! Order! Welcome to the town hall. Grab your phones and take a seat.',
  intro: 'Good evening, citizens. I am Mayor Honkworth, and this meeting is now in session. Tonight, you will each propose a motion. Two of you at a time will argue it out loud, one for, one against. Everybody else: get off your chairs and run to the side you agree with. Halfway through, the floor will change one word of the motion. Debaters, keep up. Every voter on your side when my gavel falls is worth points.',
  write: 'Motions, please! Write a goofy opinion that this town desperately needs to debate.',
  matchup: 'The chair recognises the following motion.',
  pro: 'Arguing for the motion, you have the floor.',
  con: 'And now, against the motion.',
  amend: 'The floor is open for amendments! Citizens, pick one word of the motion and change it.',
  switch: 'The motion has been amended!',
  rebuttal: 'Rebuttals! Defend the new motion, if you dare.',
  vote: 'Final positions, citizens! Three, two, one.',
  tie: 'A perfect tie. Democracy is beautiful and pointless.',
  scores: 'Let us review the minutes.',
  podium: 'This meeting is adjourned!',
  round1: 'Round one! Every citizen debates once.',
  round2: 'Round two! Double points. Keep it civil. Or don’t.',
  round3: 'The emergency session! Triple points. The fate of the town hangs in the balance.',
  final2: 'The final session! Double points, and the last word.',
} as const;

export const FIXED_LINES: string[] = [...Object.values(LINE)];

/** Lines with a player's name, voiced ahead of time in the lobby. */
export const nameLines = (n: string): string[] => [`${n} argues for.`, `${n} argues against.`, `The motion carries! ${n} wins the debate.`, `The motion fails! ${n} wins the debate.`, `${n} is the new mayor of the town!`];

export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();
export const speakable = (t: string): string => voiceKey(t).replace(/…/g, '...');

export const ALL_LINES: string[] = [...FIXED_LINES];
