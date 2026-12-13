/**
 * Tough Crowd — the writers' room. A show starts with a category; everyone throws in words for it.
 * Jokes are built from a setup template plus one of those words, and the player writes the punchline.
 * Everything here is original.
 */
export interface Category { prompt: string; words: string[] }

export const CATEGORIES: Category[] = [
  { prompt: 'Something you’d find in a junk drawer', words: ['rubber band', 'dead battery', 'takeout menu', 'mystery key', 'bent fork', 'birthday candle', 'expired coupon', 'tiny screwdriver', 'phone charger', 'single chopstick'] },
  { prompt: 'Something on a cruise ship', words: ['buffet', 'life jacket', 'shuffleboard', 'hot tub', 'captain’s hat', 'seasick pill', 'conga line', 'deck chair', 'sunburn', 'karaoke night'] },
  { prompt: 'Something at a wedding', words: ['bouquet', 'best man', 'cake topper', 'open bar', 'flower girl', 'dance floor', 'toast', 'veil', 'uncle who cries', 'DJ'] },
  { prompt: 'A job', words: ['dentist', 'lifeguard', 'mime', 'plumber', 'astronaut', 'mall Santa', 'librarian', 'magician', 'tax accountant', 'pilot'] },
  { prompt: 'An animal', words: ['goose', 'raccoon', 'llama', 'octopus', 'pigeon', 'sloth', 'flamingo', 'hamster', 'possum', 'walrus'] },
  { prompt: 'Something at the gym', words: ['treadmill', 'protein shake', 'sweatband', 'kettlebell', 'yoga mat', 'mirror selfie', 'locker room', 'personal trainer', 'rowing machine', 'gym sock'] },
  { prompt: 'A food', words: ['casserole', 'burrito', 'meatloaf', 'pickle', 'fruitcake', 'hot dog', 'tofu', 'lasagna', 'nacho', 'soup'] },
  { prompt: 'Something in a kid’s bedroom', words: ['nightlight', 'action figure', 'bunk bed', 'crayon', 'stuffed animal', 'toy brick', 'glow-in-the-dark star', 'piggy bank', 'toy drum', 'sticker'] },
  { prompt: 'Something at the doctor’s office', words: ['waiting room', 'tongue depressor', 'stethoscope', 'paper gown', 'lollipop', 'flu shot', 'clipboard', 'old magazine', 'receptionist', 'X-ray'] },
  { prompt: 'Something at the beach', words: ['seagull', 'sandcastle', 'sunscreen', 'flip-flop', 'metal detector', 'jellyfish', 'beach umbrella', 'volleyball', 'crab', 'lifeguard tower'] },
  { prompt: 'Something in a garage', words: ['lawnmower', 'toolbox', 'ladder', 'paint can', 'old bicycle', 'spare tire', 'workbench', 'leaf blower', 'extension cord', 'mystery box'] },
  { prompt: 'Something in outer space', words: ['asteroid', 'space suit', 'alien', 'black hole', 'rocket', 'moon rock', 'satellite', 'space ice cream', 'comet', 'robot'] },
  { prompt: 'Something at school', words: ['hall pass', 'detention', 'lunch lady', 'gym class', 'pop quiz', 'yearbook', 'locker', 'field trip', 'glue stick', 'substitute teacher'] },
  { prompt: 'Something at a fancy restaurant', words: ['sommelier', 'cloth napkin', 'tiny portion', 'foam', 'truffle', 'finger bowl', 'tasting menu', 'snooty waiter', 'oyster', 'bread basket'] },
  { prompt: 'Something on a farm', words: ['tractor', 'scarecrow', 'rooster', 'hay bale', 'pig', 'barn', 'milk pail', 'goat', 'pitchfork', 'cornfield'] },
  { prompt: 'Something in a bathroom', words: ['plunger', 'rubber duck', 'shower cap', 'bath mat', 'loofah', 'toilet brush', 'scale', 'toothbrush', 'hair dryer', 'bath bomb'] },
  { prompt: 'Something at the office', words: ['stapler', 'printer', 'water cooler', 'conference call', 'spreadsheet', 'swivel chair', 'sticky note', 'coffee mug', 'performance review', 'fax machine'] },
  { prompt: 'Something a pirate owns', words: ['treasure map', 'parrot', 'eye patch', 'peg leg', 'cannon', 'plank', 'barrel', 'spyglass', 'cutlass', 'hook'] },
  { prompt: 'Something at a birthday party', words: ['piñata', 'party hat', 'balloon animal', 'clown', 'cake', 'goodie bag', 'magician', 'candle', 'kazoo', 'bouncy castle'] },
  { prompt: 'Something you take camping', words: ['tent', 'marshmallow', 'sleeping bag', 'campfire', 'bug spray', 'canoe', 'compass', 'flashlight', 'trail mix', 'pocket knife'] },
  { prompt: 'Something a superhero has', words: ['cape', 'sidekick', 'secret lair', 'utility belt', 'mask', 'arch-nemesis', 'spandex suit', 'laser vision', 'catchphrase', 'origin story'] },
  { prompt: 'Something at grandma’s house', words: ['doily', 'candy dish', 'recliner', 'cuckoo clock', 'porcelain cat', 'plastic sofa cover', 'knitting needle', 'photo album', 'hard candy', 'crossword'] },
  { prompt: 'Something at a theme park', words: ['roller coaster', 'churro', 'mascot', 'gift shop', 'waterslide', 'bumper car', 'funnel cake', 'fast pass', 'Ferris wheel', 'souvenir hat'] },
  { prompt: 'A musical instrument', words: ['tuba', 'banjo', 'triangle', 'accordion', 'recorder', 'bagpipe', 'kazoo', 'harp', 'cowbell', 'ukulele'] },
  { prompt: 'Something at a garage sale', words: ['lava lamp', 'VHS tape', 'bread maker', 'exercise bike', 'lamp shade', 'board game', 'fondue set', 'velvet painting', 'rocking horse', 'waffle iron'] },
  { prompt: 'Something in a fairy tale', words: ['dragon', 'glass slipper', 'magic bean', 'wicked witch', 'frog prince', 'castle', 'poisoned apple', 'talking mirror', 'troll', 'fairy godmother'] },
  { prompt: 'Something at the airport', words: ['security line', 'neck pillow', 'baggage claim', 'moving walkway', 'duty-free perfume', 'boarding pass', 'gate agent', 'carry-on', 'delayed flight', 'pilot'] },
  { prompt: 'Something in a haunted house', words: ['creaky stair', 'portrait', 'candelabra', 'ghost', 'cobweb', 'trapdoor', 'rocking chair', 'music box', 'attic', 'raven'] },
  { prompt: 'Something at a sleepover', words: ['sleeping bag', 'pillow fight', 'scary story', 'popcorn', 'prank call', 'flashlight', 'truth or dare', 'face mask', 'pizza', 'nail polish'] },
  { prompt: 'Something at a car wash', words: ['sponge', 'giant brush', 'air freshener', 'wax', 'soap foam', 'vacuum', 'tip jar', 'wiper blade', 'hubcap', 'inflatable tube man'] },
];

/** Setup templates: `{a}` becomes the word with "a"/"an"/"some", `{w}` the bare word. */
export const SETUPS: string[] = [
  'My therapist says I need to let go of my {w}.',
  'You know a date is going badly when they pull out {a}.',
  'My grandma left me her {w} in her will.',
  'What’s the difference between {a} and my ex?',
  'Scientists finally figured out what {a} is actually for.',
  'Never trust {a}.',
  'I joined a support group for people addicted to {w}.',
  'My new diet only lets me eat {w}.',
  'If my {w} could talk, it would say…',
  'I got fired from the {w} factory.',
  'My dog ate my {w}.',
  'I put “{w} expert” on my résumé.',
  'Things got weird at the {w} museum.',
  'My horoscope said, “Beware of {a}.”',
  'I named my boat after my {w}.',
  'My doctor says I’m allergic to {w}.',
  'I tried to sell my {w} online.',
  'You haven’t really lived until you’ve seen {a} at three in the morning.',
  'My landlord just banned {w} from the building.',
  'In high school I was voted Most Likely to Marry {a}.',
  'Breaking news: a local man was arrested for impersonating {a}.',
  'I finally got over my fear of {w}.',
  'My GPS tried to route me through {a}.',
  'The secret ingredient in my chili is {a}.',
  'Our wedding was ruined by {a}.',
  'I asked for a raise and my boss handed me {a}.',
  'My last relationship ended because of {a}.',
  'They say money can’t buy happiness, but it can buy {a}.',
  'I’ve been practicing my {w} impression.',
  'My smart fridge ordered {a} without asking me.',
  'Every family has that one uncle with {a}.',
  'My fortune cookie said, “You will soon meet {a}.”',
  'The worst thing to find in your sandwich: {a}.',
  'I tried meditating, but I kept thinking about {w}.',
  'The real reason the dinosaurs went extinct: {a}.',
  'My dating profile says I’m really into {w}.',
  'Police are looking for a suspect described as “basically {a}.”',
  'I brought {a} to show-and-tell.',
  'My parents still don’t know about the {w}.',
  'I’m writing a self-help book about {w}.',
  'My neighbor keeps borrowing my {w}.',
  'What do {a} and my cooking have in common?',
  'I tried to bring {a} through airport security.',
  'The captain just made an announcement about {a}.',
  'Nobody warned me about {w} before I got married.',
  'Last night I dreamed I was {a}.',
  'The only thing scarier than a clown is {a}.',
  'My life coach told me to think of myself as {a}.',
  'I accidentally sent my boss a photo of {a}.',
  'You can tell a lot about a person by their {w}.',
  'My cat has a weird relationship with my {w}.',
  'I just got a tattoo of {a}.',
  'At my funeral, I want {a}.',
  'HR just sent an email about the {w}.',
  'In my next life, I’m coming back as {a}.',
  'I bought {a} to impress my crush.',
  'The museum’s newest exhibit is {a}.',
  'My kid’s first word was “{w}.”',
  'I was kicked out of the library for {a}.',
  'Why did the {w} cross the road?',
];

/** House punchlines for bots when nobody smarter is around. They work after almost any setup. */
export const STOCK_PUNCH: string[] = [
  'And that’s why I’m no longer allowed at the petting zoo.',
  'Long story short, I’m the mayor now.',
  'My lawyer has advised me not to finish this joke.',
  'It’s still cheaper than therapy.',
  'Which explains the restraining order.',
  'So now I owe a goose forty dollars.',
  'Turns out it was my uncle the whole time.',
  'Anyway, that’s how I lost custody of the ferret.',
  'Honestly? Best Tuesday of my life.',
  'Now we only communicate through interpretive dance.',
  'I’d say more, but witness protection is listening.',
  'The fire department knows me by name now.',
  'The worst part? It was my idea.',
  'That’s the last time I take advice from a fortune cookie.',
  'And that, kids, is why we don’t have a microwave.',
  'My mom still brings it up every Thanksgiving.',
  'I’ve been banned from three different supermarkets.',
  'It was in that moment I knew I’d peaked.',
  'Now I have a podcast about it.',
  'The pigeons saw everything.',
  'Honestly, it explains a lot about my twenties.',
  'Five stars. Would panic again.',
  'I’m told the smell fades by spring.',
  'And yet somehow I’m the weird one.',
  'Which is a long way of saying I’m single.',
  'They gave me a plaque. And a court date.',
  'My therapist took notes. Then took a vacation.',
  'We don’t talk about it at family reunions.',
  'And that’s why the raccoons respect me.',
  'Spoiler: insurance did not cover it.',
  'I’m still paying it off.',
  'Now it follows me on social media.',
  'Somewhere, a goat is laughing at me.',
  'That’s not a metaphor. That actually happened.',
  'Which is why I sleep with one eye open and a waffle iron.',
  'My ancestors are deeply disappointed.',
  'The judge called it creative, but not in a nice way.',
  'I’d do it again, but the coast guard said no.',
  'And that’s how I became a cautionary tale.',
  'In my defense, it was a full moon.',
  'Now I’m legally required to announce myself at bakeries.',
  'It still sends me birthday cards.',
  'The neighbors started a petition. I signed it.',
  'Turns out you can’t return a feeling.',
  'Nobody clapped. Not even the dolphin.',
  'Three words: never, again, Tuesday.',
  'My bank flagged it as “emotionally suspicious.”',
  'I’m not crying, I’m just very hydrated.',
];

const PLURAL = /[^s]s$/i;
/** The word with its article: "an octopus", "some fireworks", "a goose". */
export function withArticle(w: string): string {
  const t = w.trim();
  if (/^(the|my|your|his|her|our|their|some|a|an)\s/i.test(t)) return t;
  if (PLURAL.test(t) && !/(us|is)$/i.test(t)) return `some ${t}`;
  if (/^(uni|use|eu|one)/i.test(t)) return `a ${t}`;
  return /^[aeiou]/i.test(t) || /^(hour|honest)/i.test(t) ? `an ${t}` : `a ${t}`;
}

/** Fill a setup with a word. Words starting a sentence get a capital. */
export function fillSetup(tpl: string, w: string): string {
  const out = tpl.replace('{a}', withArticle(w)).replace('{w}', w.trim());
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** The setup as the phone shows it before a word is chosen. */
export const blankSetup = (tpl: string) => tpl.replace('{a}', '____').replace('{w}', '____');

export function shuffled<T>(a: T[], r: () => number = Math.random): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  return b;
}
