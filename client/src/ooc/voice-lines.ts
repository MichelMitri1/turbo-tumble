/**
 * Out of Context — the host's script. Every fixed line, question and viral caption is pre-recorded by
 * `node tools/voice-render.mjs ooc`; posts, names and answers are voiced live in the same voice.
 */
import { QUESTIONS, VIRALS } from './content';

export const VOICE = 'af_heart';

export const LINE = {
  intro: [
    '',
    'Welcome to Out of Context! First, everyone answers a simple question about themselves. Be honest. What could possibly go wrong?',
    'Round two. Same idea, double the points. Your words, their context.',
    'Picture this. This time you’ll also pick a photo to go with someone’s words. Triple points.',
    'Final round: Trending. Everyone replies to the same post. Write the top comment, then hand out your likes.',
  ],
  answer: 'Answer the question on your phone. Keep it honest.',
  twist: 'Now for the fun part. You’ve each been handed someone else’s answer. Put it somewhere it really does not belong.',
  twistPhoto: 'Pick a photo, fill in the blank, and make it look as bad as possible.',
  show: 'Let’s see what the internet did with your words.',
  vote: 'Vote for the post that does the most damage. You can’t vote for your own twist.',
  results: 'Now. What did they actually say?',
  question: 'The question was:',
  noVotes: 'Nobody voted for that one.',
  trending: 'And that one’s trending!',
  scores: 'Here’s the damage so far.',
  finalPost: 'This just went viral. Write the top comment.',
  likes: 'Hand out your likes. Three each. Not on your own comment.',
  finalResults: 'Let’s see the comments section.',
  noAnswer: 'Autocorrect filled that one in.',
} as const;

export const FIXED_LINES: string[] = [
  ...LINE.intro.filter(Boolean), LINE.answer, LINE.twist, LINE.twistPhoto, LINE.show, LINE.vote, LINE.results, LINE.question,
  LINE.noVotes, LINE.trending, LINE.scores, LINE.finalPost, LINE.likes, LINE.finalResults, LINE.noAnswer,
];

/** Lines that carry a player's name, voiced ahead of time in the lobby. */
export const nameLines = (n: string): string[] => [`${n} twisted that one.`, `${n} is in the lead.`, `Top comment goes to ${n}!`, `And the winner is ${n}!`];

export const voiceKey = (t: string): string => t.replace(/\s+/g, ' ').trim();
export const speakable = (t: string): string => voiceKey(t).replace(/_{2,}/g, 'blank');

/** Everything tools/voice-render.mjs pre-records for this game. */
export const ALL_LINES: string[] = [...FIXED_LINES, ...QUESTIONS, ...VIRALS.map((v) => v.caption)];
