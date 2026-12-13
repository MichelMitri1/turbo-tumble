/**
 * Bar Fight's writing material, all original: first lines that end in a blank (with the kind of word
 * that goes there), a rhyming vocabulary the suggestions and the bots draw from, the lines bots and
 * "Write for me" use, skyline signs and headlines. Shared by the server and the phones.
 */

export type Cat = 'food' | 'animal' | 'body' | 'object' | 'clothing' | 'place' | 'vehicle';
export const CAT_LABEL: Record<Cat, string> = {
  food: 'a food',
  animal: 'an animal',
  body: 'a body part',
  object: 'a thing in your house',
  clothing: 'something you wear',
  place: 'a place',
  vehicle: 'a vehicle',
};

/** Words that rhyme with each other, tagged with what they are. */
const G = (s: string): Array<[string, Cat]> => s.split(',').map((x) => { const [w, c] = x.trim().split(':'); return [w!, c as Cat]; });
export const RHYMES: Array<Array<[string, Cat]>> = [
  G('cheese:food, knees:body, keys:object, bees:animal, fleas:animal, peas:food, skis:vehicle, trees:place'),
  G('cake:food, snake:animal, lake:place, steak:food, rake:object, milkshake:food, pancake:food'),
  G('car:vehicle, guitar:object, jar:object, bar:place, caviar:food, candy bar:food, cookie jar:object'),
  G('rice:food, mice:animal, dice:object, ice:food, lice:animal'),
  G('bug:animal, rug:object, mug:object, pug:animal, slug:animal'),
  G('pot:object, yacht:vehicle, parking lot:place, apricot:food, robot:object, flowerpot:object'),
  G('spoon:object, raccoon:animal, balloon:object, moon:place, baboon:animal, macaroon:food, saloon:place, spittoon:object'),
  G('train:vehicle, brain:body, crane:vehicle, plane:vehicle, Spain:place, drain:object, candy cane:food'),
  G('socks:clothing, box:object, fox:animal, lox:food, mailbox:object, ox:animal'),
  G('pants:clothing, ants:animal, underpants:clothing, France:place, plants:object'),
  G('cat:animal, hat:clothing, bat:animal, rat:animal, doormat:object, baseball bat:object'),
  G('dog:animal, frog:animal, hog:animal, log:object, bog:place, hot dog:food, warthog:animal'),
  G('fish:food, dish:object, knish:food, jellyfish:animal, goldfish:animal, catfish:animal'),
  G('boot:clothing, fruit:food, suit:clothing, flute:object, newt:animal, parachute:object, jumpsuit:clothing'),
  G('bread:food, bed:object, head:body, shed:place, sled:vehicle, forehead:body, gingerbread:food'),
  G('grill:object, hill:place, windowsill:object, dill:food, drill:object, gill:body'),
  G('tea:food, knee:body, flea:animal, TV:object, sea:place, DMV:place, chimpanzee:animal, bumblebee:animal'),
  G('tray:object, buffet:place, soufflé:food, bouquet:object, hay:food, blue jay:animal, highway:place'),
  G('crown:clothing, town:place, gown:clothing, downtown:place'),
  G('sock:clothing, clock:object, lock:object, wok:object, dock:place, peacock:animal, smock:clothing'),
  G('nose:body, toes:body, clothes:clothing, rose:object, hose:object, crows:animal, garden hose:object'),
  G('snail:animal, whale:animal, nail:body, pail:object, quail:animal, jail:place, kale:food, ponytail:body'),
  G('meat:food, feet:body, seat:object, street:place, sheet:object, wheat:food, parakeet:animal, beet:food'),
  G('pie:food, tie:clothing, fly:animal, bow tie:clothing, french fry:food, sky:place, eye:body, thigh:body, butterfly:animal'),
  G('pickle:food, nickel:object, popsicle:food, tricycle:vehicle, icicle:food'),
  G('banana:food, bandana:clothing, iguana:animal, piranha:animal, Montana:place, cabana:place'),
  G('mozzarella:food, umbrella:object'),
  G('glass:object, grass:place, bass:animal, class:place'),
  G('chair:object, bear:animal, hair:body, pear:food, underwear:clothing, county fair:place, teddy bear:object'),
  G('canoe:vehicle, shoe:clothing, zoo:place, kangaroo:animal, stew:food, glue:object, igloo:place, cockatoo:animal, barbecue:food, tofu:food'),
  G('bus:vehicle, octopus:animal, platypus:animal, asparagus:food, hippopotamus:animal'),
  G('truck:vehicle, duck:animal, hockey puck:object, rubber duck:object, woodchuck:animal'),
  G('boat:vehicle, goat:animal, coat:clothing, throat:body, moat:place, root beer float:food, raincoat:clothing'),
  G('pizza:food, Ibiza:place'),
  G('taco:food, nacho:food, gelato:food, potato:food, tomato:food, burrito:food'),
  G('noodle:food, poodle:animal, strudel:food, doodle:object, labradoodle:animal'),
  G('waffle:food, falafel:food'),
  G('spaghetti:food, confetti:object, yeti:animal, machete:object'),
  G('coconut:food, chestnut:food, walnut:food'),
  G('elbow:body, Jell-O:food, marshmallow:food, cello:object, bungalow:place'),
  G('scooter:vehicle, computer:object, rooster:animal'),
  G('blender:object, fender:vehicle, suspenders:clothing'),
  G('laundromat:place, wombat:animal, thermostat:object'),
];

/** Every word of a category, with its rhyme group. */
export const WORDS: Record<Cat, Array<{ w: string; g: number }>> = { food: [], animal: [], body: [], object: [], clothing: [], place: [], vehicle: [] };
RHYMES.forEach((grp, g) => { for (const [w, c] of grp) if (w && WORDS[c]) WORDS[c].push({ w, g }); });
const groupOf = new Map<string, number>();
RHYMES.forEach((grp, g) => { for (const [w] of grp) if (grp.length > 1) groupOf.set(w.toLowerCase(), g); });

/** First lines. `{opp}` becomes the opponent's name; the player's word goes on the end. */
export const FIRST_LINES: Array<{ a: string; cat: Cat }> = [
  { a: 'I came to battle {opp} with a pocket full of', cat: 'food' },
  { a: 'My rhymes so hot they melt a giant block of', cat: 'food' },
  { a: '{opp} raps like a toddler with a plate of', cat: 'food' },
  { a: 'I wake up every morning and I eat a pound of', cat: 'food' },
  { a: 'I’m the head chef on this beat and I’m serving', cat: 'food' },
  { a: '{opp}, your mama called, she wants her bag of', cat: 'food' },
  { a: 'They pay me in gold, {opp} gets paid in', cat: 'food' },
  { a: 'Step to me, {opp}, you’ll get smacked with a', cat: 'food' },
  { a: '{opp}, you dance like a confused little', cat: 'animal' },
  { a: 'I roar like a lion, you squeak like a', cat: 'animal' },
  { a: 'My crew’s so wild we keep a pet', cat: 'animal' },
  { a: '{opp} got stage fright, shaking like a wet', cat: 'animal' },
  { a: 'I’m the king of the jungle, {opp}’s just a', cat: 'animal' },
  { a: 'Your best verse was ghostwritten by a', cat: 'animal' },
  { a: 'I’m so smooth they want to insure my', cat: 'body' },
  { a: '{opp}, you got something weird growing out your', cat: 'body' },
  { a: 'I flex so hard I pulled a muscle in my', cat: 'body' },
  { a: 'The ladies all scream when they see my', cat: 'body' },
  { a: '{opp}, step back, I can smell your', cat: 'body' },
  { a: '{opp}, your rhymes belong in the trash with an old', cat: 'object' },
  { a: 'My flow’s so cold I keep it in a', cat: 'object' },
  { a: '{opp} got knocked out by a flying', cat: 'object' },
  { a: 'I spit so hard I broke my grandma’s', cat: 'object' },
  { a: 'You call that a mic? {opp}, that’s a', cat: 'object' },
  { a: 'I’m dripping in style, check out my golden', cat: 'clothing' },
  { a: '{opp}, nobody asked to see your dirty', cat: 'clothing' },
  { a: 'I’m so fresh I iron my', cat: 'clothing' },
  { a: '{opp} showed up to the battle in a borrowed', cat: 'clothing' },
  { a: 'Born and raised on the mean streets of', cat: 'place' },
  { a: '{opp}, they banned you from the', cat: 'place' },
  { a: 'I’m the biggest star in the whole', cat: 'place' },
  { a: 'They built a statue of me down in', cat: 'place' },
  { a: '{opp}, go cry about it at the', cat: 'place' },
  { a: 'You can’t keep up, I’m faster than a', cat: 'vehicle' },
  { a: '{opp}, you rolled in late on a busted', cat: 'vehicle' },
  { a: 'I pull up to the party riding on a', cat: 'vehicle' },
  { a: 'My rhymes hit harder than a runaway', cat: 'vehicle' },
];

/** Second lines that end in a rhyme word (bots, house lines). Any noun fits the slot. */
export const BOT_ENDS: string[] = [
  'You’re the mayor of the town of {r}',
  'My rhymes hit harder than a truck full of {r}',
  'Your flow is weaker than a sandwich made of {r}',
  'I’m a legend, you’re a footnote about {r}',
  'Go home and write a love song to your {r}',
  'Your whole career smells like old {r}',
  'I roll deep, you roll around with {r}',
  'Even your grandma raps better than a {r}',
  'You got knocked out by a pile of {r}',
  'I’m on fire, you’re a soggy {r}',
  'Every time you rap a little angel eats a {r}',
  'Your fans all left to go and stare at a {r}',
  'I’m the champion, you’re the runner-up to a {r}',
  'Your verse was so bad that it scared a {r}',
  'Bow down, kid, I’m the emperor of {r}',
  'Call me a genius, call you a {r}',
  'You battle like a sleepy little {r}',
  'I’m stacking up trophies, you’re stacking up {r}',
  'Your best friend is literally a {r}',
  'Nobody’s scared of you, not even a {r}',
  'I eat mics for breakfast, you eat {r}',
  'Your beat’s so slow it lost a race to a {r}',
  'Take your rhymes back to the land of {r}',
  'You’re not a rapper, you’re a talking {r}',
];

/** "Write for me": a random line, as the classic button does (it won't rhyme). */
export const HOUSE_LINES: string[] = [
  'I’m the greatest rapper since the invention of soup',
  'Robots don’t sweat but I’m sweating right now',
  'My lawyer says I can’t finish this sentence',
  'Microphone check, one two, is this thing on',
  'Yeah, uh, that’s what I said, uh huh',
  'I’ll be honest, I didn’t prepare for this',
  'The beat is so loud that I forgot my name',
  'Remember to drink water and call your mother',
  'My battery’s at nine percent, so let’s keep it short',
  'Somebody please tell me what a rhyme is',
  'I downloaded this verse off the internet',
  'This line is sponsored by a local mattress store',
];

/** Three suggestions for a first line's blank. */
export function suggestions(cat: Cat, n = 3): string[] {
  return shuffled(WORDS[cat]).slice(0, n).map((x) => x.w);
}

/** A bot's verse: a word from the category, and a second line ending in a rhyme for it. */
export function botVerse(cat: Cat, avoid: Set<string>): { word: string; b: string } {
  const pool = shuffled(WORDS[cat].filter((x) => RHYMES[x.g]!.length > 1 && !avoid.has(x.w)));
  const pick = pool[0] ?? WORDS[cat][0]!;
  avoid.add(pick.w);
  const mates = RHYMES[pick.g]!.map(([w]) => w).filter((w) => w !== pick.w);
  const r = mates[Math.floor(Math.random() * mates.length)] ?? pick.w;
  const end = BOT_ENDS[Math.floor(Math.random() * BOT_ENDS.length)]!;
  // "a {r}" doesn't fit a plural ("a bees").
  const plural = /[^s]s$/.test(r) && !/(us|is|ss)$/.test(r);
  return { word: pick.w, b: (plural ? end.replace(/ a \{r\}/, ' {r}') : end).replace('{r}', r) };
}

/** A house line for "Write for me" or a player who ran out of time. */
export const houseLine = () => HOUSE_LINES[Math.floor(Math.random() * HOUSE_LINES.length)]!;

/** Do two words rhyme by our vocabulary (or by their endings)? Used for the screen's rhyme flash. */
export function rhymes(word: string, line: string): boolean {
  const last = (t: string) => t.toLowerCase().replace(/[^a-z\s'-]/g, '').trim().split(/\s+/).pop() ?? '';
  const a = last(word), b = last(line);
  if (!a || !b || a === b) return false;
  const ga = groupOf.get(word.toLowerCase().trim()) ?? groupOf.get(a);
  if (ga !== undefined) {
    if (RHYMES[ga]!.some(([w]) => last(w) === b)) return true;
  }
  const tail = (s: string) => s.replace(/^.*?([aeiouy]+[^aeiouy]*)$/, '$1');
  return tail(a).length >= 2 && tail(a) === tail(b);
}

export const fillOpp = (a: string, opp: string) => a.replace(/\{opp\}/g, opp);

/** Skyline signs: the city's buildings get new names every game. */
export const SIGNS = [
  'HOTEL OKAY', 'GUS’S BAGELS', 'MEGA MATTRESS', 'TOWER OF POWER', 'DISCOUNT LAWYERS', 'NOODLE PALACE', 'BEEF & BEEF',
  'DENTIST?', 'PAWN KING', 'LASER TAG', 'TAXES R FUN', 'SUSHI SUSHI', 'THE BIG SPOON', 'PIGEON BANK', 'MOTEL MAYBE',
  'WAFFLE TOWER', 'NO PARKING', 'CHEAP WIGS', 'SOCK EMPORIUM', 'KARAOKE', 'BOWL-O-RAMA', 'TOOTH TOWER',
];
/** "Headline" reaction: the news ticker. `{n}` is who pressed it. */
export const HEADLINES = [
  'LOCAL ROBOT CLAIMS IT IS “NOT A TOASTER”',
  'PIGEONS ORGANIZE, DEMAND BETTER BEATS',
  'MAYOR CANCELS GRAVITY FOR THE NIGHT',
  '{n} SPOTTED DANCING ON A WATER TOWER',
  'SCIENTISTS CONFIRM: THAT RHYME WAS ILLEGAL',
  'CITY RUNS OUT OF FIRE EMOJIS',
  'BREAKING: {n} WANTS EVERYONE TO KNOW THEY ARE HERE',
  'TRAFFIC JAM CAUSED BY SICK BEAT',
  'MAN WHO SAID “I COULD DO THAT” CANNOT DO THAT',
  'ROOFTOP NOISE COMPLAINTS UP 900%',
  'BAGEL SHOP RENAMED IN HONOR OF {n}',
  'WEATHER: 100% CHANCE OF BARS',
];

/** Family-friendly mode: lines are bleeped. */
const BAD = ['fuck', 'shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'asshole', 'bastard', 'slut', 'whore', 'nigga', 'nigger', 'fag', 'retard', 'twat', 'wank', 'piss', 'damn', 'crap'];
const BAD_RE = new RegExp(`\\b\\w*(${BAD.join('|')})\\w*\\b`, 'gi');
export const censor = (t: string) => t.replace(BAD_RE, (m) => m[0] + '*'.repeat(Math.max(2, m.length - 1)));

export function shuffled<T>(a: readonly T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  return b;
}
