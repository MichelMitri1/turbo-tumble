/**
 * Spinnacle questions. Seven kinds; the server keeps the answers and only sends them at the reveal.
 * Every list answer carries its accepted spellings.
 */
import type { QType } from './protocol';

export interface PickQ { type: 'pick'; prompt: string; right: string[]; wrong: string[] }
export interface NumberQ { type: 'number'; prompt: string; value: number; unit?: string }
export interface MatchQ { type: 'match'; prompt: string; pairs: Array<[string, string]> }
export interface ThisThatQ { type: 'thisthat'; prompt: string; bins: [string, string]; items: Array<[string, 0 | 1]> }
export interface ListQ { type: 'list' | 'taste'; prompt: string; answers: string[][]; reason?: string }
export interface ThinkQ { type: 'think'; prompt: string; answer: string[]; clues: [string, string, string, string, string] }
export type Question = PickQ | NumberQ | MatchQ | ThisThatQ | ListQ | ThinkQ;

const pick = (prompt: string, right: string[], wrong: string[]): PickQ => ({ type: 'pick', prompt, right, wrong });
const num = (prompt: string, value: number, unit?: string): NumberQ => ({ type: 'number', prompt, value, unit });
const match = (prompt: string, pairs: Array<[string, string]>): MatchQ => ({ type: 'match', prompt, pairs });
const tt = (prompt: string, bins: [string, string], items: Array<[string, 0 | 1]>): ThisThatQ => ({ type: 'thisthat', prompt, bins, items });
const list = (prompt: string, answers: string[], extra: Record<string, string[]> = {}): ListQ =>
  ({ type: 'list', prompt, answers: answers.map((a) => [a, ...(extra[a] ?? [])]) });
const taste = (prompt: string, reason: string, answers: string[], extra: Record<string, string[]> = {}): ListQ =>
  ({ type: 'taste', prompt, reason, answers: answers.map((a) => [a, ...(extra[a] ?? [])]) });
const think = (prompt: string, answer: string[], clues: ThinkQ['clues']): ThinkQ => ({ type: 'think', prompt, answer, clues });

export const QUESTIONS: Question[] = [
  // ------------------------------------------------------------------ Pick ’Em
  pick('Which of these are planets in our solar system?', ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Neptune'], ['Pluto', 'Ceres', 'Titan', 'Europa', 'The Moon', 'Sirius']),
  pick('Which of these animals are mammals?', ['Dolphin', 'Bat', 'Platypus', 'Blue whale', 'Kangaroo', 'Hedgehog'], ['Penguin', 'Shark', 'Crocodile', 'Salamander', 'Ostrich', 'Octopus']),
  pick('Which of these countries are in South America?', ['Peru', 'Chile', 'Colombia', 'Uruguay', 'Paraguay', 'Ecuador'], ['Panama', 'Costa Rica', 'Honduras', 'Mexico', 'Cuba', 'Guatemala']),
  pick('Which of these are noble gases?', ['Helium', 'Neon', 'Argon', 'Krypton', 'Xenon', 'Radon'], ['Hydrogen', 'Nitrogen', 'Oxygen', 'Chlorine', 'Fluorine', 'Lithium']),
  pick('Which of these are fruits, botanically speaking?', ['Tomato', 'Cucumber', 'Pumpkin', 'Avocado', 'Eggplant', 'Bell pepper'], ['Carrot', 'Potato', 'Celery', 'Onion', 'Lettuce', 'Broccoli']),
  pick('Which of these did Vincent van Gogh paint?', ['The Starry Night', 'Sunflowers', 'The Potato Eaters', 'Café Terrace at Night', 'Irises', 'Wheatfield with Crows'], ['The Scream', 'Water Lilies', 'Guernica', 'The Persistence of Memory', 'Girl with a Pearl Earring', 'The Birth of Venus']),
  pick('Which of these are official languages of Switzerland?', ['German', 'French', 'Italian', 'Romansh'], ['Dutch', 'Spanish', 'Portuguese', 'English', 'Swedish', 'Danish', 'Polish', 'Flemish']),
  pick('Which of these are bones in the human body?', ['Femur', 'Tibia', 'Ulna', 'Radius', 'Patella', 'Clavicle', 'Sternum'], ['Larynx', 'Aorta', 'Cornea', 'Pancreas', 'Thyroid']),
  pick('Which of these are chess pieces?', ['King', 'Queen', 'Rook', 'Bishop', 'Knight', 'Pawn'], ['Jack', 'Duke', 'Archer', 'Joker', 'Prince', 'Wizard']),
  pick('Which of these cities are national capitals?', ['Canberra', 'Ottawa', 'Brasília', 'Nairobi', 'Wellington', 'Bern'], ['Sydney', 'Toronto', 'Rio de Janeiro', 'Lagos', 'Auckland', 'Zurich']),
  pick('Which of these are woodwind instruments?', ['Flute', 'Clarinet', 'Oboe', 'Bassoon', 'Saxophone', 'Piccolo'], ['Trumpet', 'Trombone', 'Tuba', 'French horn', 'Violin', 'Xylophone']),
  pick('Which of these are prime numbers?', ['2', '3', '17', '29', '41', '53'], ['1', '9', '21', '27', '39', '51']),
  pick('Which of these are breeds of dog?', ['Beagle', 'Dachshund', 'Corgi', 'Samoyed', 'Whippet', 'Basenji'], ['Siamese', 'Maine Coon', 'Clydesdale', 'Merino', 'Angora', 'Bengal']),
  pick('Which of these are in the human eye?', ['Iris', 'Pupil', 'Retina', 'Cornea', 'Lens'], ['Cochlea', 'Anvil', 'Alveoli', 'Femur', 'Septum', 'Uvula', 'Tonsil']),

  // ------------------------------------------------------------------ Ballpark
  num('How many keys are on a standard piano?', 88, 'keys'),
  num('In what year did the Titanic sink?', 1912),
  num('How many bones are in the adult human body?', 206, 'bones'),
  num('How tall is the Eiffel Tower, in metres, to the tip?', 330, 'metres'),
  num('How many minutes are there in a week?', 10080, 'minutes'),
  num('In what year did people first walk on the Moon?', 1969),
  num('How many countries are members of the United Nations?', 193, 'countries'),
  num('How many hearts does an octopus have?', 3, 'hearts'),
  num('At sea level, water boils at how many degrees Fahrenheit?', 212, '°F'),
  num('How many days does Mars take to go once around the Sun?', 687, 'Earth days'),
  num('How many teeth does an adult usually have, wisdom teeth included?', 32, 'teeth'),
  num('How many kilometres long is a marathon? Round down.', 42, 'km'),
  num('How many squares are on a chessboard? Just the small ones.', 64, 'squares'),
  num('In what year did the Berlin Wall fall?', 1989),

  // ------------------------------------------------------------------ Matchmaker
  match('Match each country to its capital.', [['Japan', 'Tokyo'], ['Egypt', 'Cairo'], ['Canada', 'Ottawa'], ['Kenya', 'Nairobi'], ['Peru', 'Lima'], ['Norway', 'Oslo']]),
  match('Match each element to its symbol.', [['Gold', 'Au'], ['Silver', 'Ag'], ['Iron', 'Fe'], ['Lead', 'Pb'], ['Sodium', 'Na'], ['Potassium', 'K']]),
  match('Match the baby animal to the grown-up.', [['Kid', 'Goat'], ['Joey', 'Kangaroo'], ['Cygnet', 'Swan'], ['Leveret', 'Hare'], ['Owlet', 'Owl'], ['Eaglet', 'Eagle']]),
  match('Match the author to the book.', [['George Orwell', '1984'], ['Harper Lee', 'To Kill a Mockingbird'], ['Mary Shelley', 'Frankenstein'], ['Herman Melville', 'Moby-Dick'], ['J. R. R. Tolkien', 'The Hobbit'], ['Jane Austen', 'Pride and Prejudice']]),
  match('Match the planet to its biggest moon.', [['Earth', 'The Moon'], ['Jupiter', 'Ganymede'], ['Saturn', 'Titan'], ['Neptune', 'Triton'], ['Mars', 'Phobos'], ['Uranus', 'Titania']]),
  match('Match the currency to the country.', [['Yen', 'Japan'], ['Rupee', 'India'], ['Peso', 'Mexico'], ['Rand', 'South Africa'], ['Won', 'South Korea'], ['Krona', 'Sweden']]),
  match('Match the sport to how many players a team has in play.', [['Soccer', '11'], ['Basketball', '5'], ['Volleyball', '6'], ['Baseball', '9'], ['Rugby union', '15'], ['Water polo', '7']]),
  match('Match the landmark to its city.', [['Colosseum', 'Rome'], ['Sagrada Família', 'Barcelona'], ['Big Ben', 'London'], ['Christ the Redeemer', 'Rio de Janeiro'], ['Brandenburg Gate', 'Berlin'], ['Golden Gate Bridge', 'San Francisco']]),
  match('Match the “thank you” to its language.', [['Gracias', 'Spanish'], ['Danke', 'German'], ['Merci', 'French'], ['Arigatō', 'Japanese'], ['Grazie', 'Italian'], ['Obrigado', 'Portuguese']]),

  // ------------------------------------------------------------------ This or That
  tt('Pasta shape or sports car?', ['Pasta', 'Sports car'], [['Fusilli', 0], ['Lamborghini', 1], ['Farfalle', 0], ['Maserati', 1], ['Rigatoni', 0], ['Pagani', 1], ['Orecchiette', 0], ['Ferrari', 1], ['Pappardelle', 0], ['Alfa Romeo', 1], ['Tortellini', 0], ['Lancia', 1]]),
  tt('Cheese or dance?', ['Cheese', 'Dance'], [['Gouda', 0], ['Tango', 1], ['Brie', 0], ['Foxtrot', 1], ['Manchego', 0], ['Waltz', 1], ['Gruyère', 0], ['Mambo', 1], ['Halloumi', 0], ['Polka', 1], ['Roquefort', 0], ['Rumba', 1]]),
  tt('Programming language or coffee drink?', ['Code', 'Coffee'], [['Kotlin', 0], ['Macchiato', 1], ['Haskell', 0], ['Cortado', 1], ['Fortran', 0], ['Ristretto', 1], ['Ruby', 0], ['Affogato', 1], ['Perl', 0], ['Americano', 1], ['Pascal', 0], ['Lungo', 1]]),
  tt('Mammal or bird?', ['Mammal', 'Bird'], [['Ocelot', 0], ['Emu', 1], ['Dugong', 0], ['Kiwi', 1], ['Pangolin', 0], ['Hoatzin', 1], ['Tapir', 0], ['Toucan', 1], ['Okapi', 0], ['Cassowary', 1], ['Quokka', 0], ['Albatross', 1]]),
  tt('Moon of Jupiter or Shakespeare character?', ['Jupiter moon', 'Shakespeare'], [['Io', 0], ['Iago', 1], ['Europa', 0], ['Banquo', 1], ['Callisto', 0], ['Malvolio', 1], ['Ganymede', 0], ['Prospero', 1], ['Amalthea', 0], ['Horatio', 1], ['Himalia', 0], ['Benvolio', 1]]),
  tt('Font or wine grape?', ['Font', 'Grape'], [['Helvetica', 0], ['Merlot', 1], ['Garamond', 0], ['Riesling', 1], ['Futura', 0], ['Malbec', 1], ['Verdana', 0], ['Syrah', 1], ['Baskerville', 0], ['Chardonnay', 1], ['Tahoma', 0], ['Grenache', 1]]),
  tt('Invented before or after 1900?', ['Before 1900', 'After 1900'], [['Telephone', 0], ['Television', 1], ['Light bulb', 0], ['Airplane', 1], ['Typewriter', 0], ['Microwave oven', 1], ['Dynamite', 0], ['Zipper', 1], ['Photograph', 0], ['Sliced bread', 1], ['Stethoscope', 0], ['Ballpoint pen', 1]]),
  tt('Constellation or spice?', ['Constellation', 'Spice'], [['Orion', 0], ['Cumin', 1], ['Lyra', 0], ['Saffron', 1], ['Cassiopeia', 0], ['Turmeric', 1], ['Draco', 0], ['Paprika', 1], ['Pegasus', 0], ['Cardamom', 1], ['Andromeda', 0], ['Nutmeg', 1]]),

  // ------------------------------------------------------------------ Fill the List
  list('Name the planets in our solar system.', ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune']),
  list('Name the colours of the rainbow.', ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Indigo', 'Violet'], { Violet: ['Purple'] }),
  list('Name a continent.', ['Africa', 'Antarctica', 'Asia', 'Australia', 'Europe', 'North America', 'South America'], { Australia: ['Oceania', 'Australasia'] }),
  list('Name a country that borders France.', ['Belgium', 'Luxembourg', 'Germany', 'Switzerland', 'Italy', 'Monaco', 'Spain', 'Andorra', 'Brazil', 'Suriname']),
  list('Name a Beatle.', ['John Lennon', 'Paul McCartney', 'George Harrison', 'Ringo Starr', 'Pete Best', 'Stuart Sutcliffe'], { 'John Lennon': ['John', 'Lennon'], 'Paul McCartney': ['Paul', 'McCartney'], 'George Harrison': ['George', 'Harrison'], 'Ringo Starr': ['Ringo', 'Starr'], 'Pete Best': ['Pete'], 'Stuart Sutcliffe': ['Stuart', 'Stu', 'Sutcliffe'] }),
  list('Name an ocean.', ['Pacific', 'Atlantic', 'Indian', 'Arctic', 'Southern'], { Southern: ['Antarctic'] }),
  list('Name a noble gas.', ['Helium', 'Neon', 'Argon', 'Krypton', 'Xenon', 'Radon', 'Oganesson']),
  list('Name a US state that starts with M.', ['Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana']),
  list('Name a letter of the Greek alphabet.', ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa', 'Lambda', 'Mu', 'Nu', 'Xi', 'Omicron', 'Pi', 'Rho', 'Sigma', 'Tau', 'Upsilon', 'Phi', 'Chi', 'Psi', 'Omega']),
  list('Name an animal of the Chinese zodiac.', ['Rat', 'Ox', 'Tiger', 'Rabbit', 'Dragon', 'Snake', 'Horse', 'Goat', 'Monkey', 'Rooster', 'Dog', 'Pig'], { Goat: ['Sheep', 'Ram'], Rooster: ['Chicken', 'Hen'], Ox: ['Cow', 'Bull', 'Buffalo'], Rabbit: ['Hare'], Pig: ['Boar'] }),
  list('Name a country that begins with the letter I.', ['Iceland', 'India', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy', 'Ivory Coast'], { 'Ivory Coast': ['Cote d Ivoire', 'Côte d’Ivoire'] }),
  list('Name a piece on a chessboard.', ['King', 'Queen', 'Rook', 'Bishop', 'Knight', 'Pawn'], { Rook: ['Castle'] }),

  // ------------------------------------------------------------------ Gyro’s Taste
  taste('Name a pizza topping the Gyro approves of.', 'Only round toppings. Obviously.', ['Pepperoni', 'Olive', 'Tomato', 'Meatball', 'Onion', 'Jalapeño', 'Pineapple', 'Mozzarella'], { Onion: ['Onion rings'], 'Jalapeño': ['Jalapeno'], Pineapple: ['Pineapple rings'], Mozzarella: ['Mozzarella balls', 'Bocconcini'] }),
  taste('Name a sport the Gyro would watch.', 'Only sports with a round ball.', ['Soccer', 'Basketball', 'Tennis', 'Golf', 'Volleyball', 'Baseball', 'Cricket', 'Bowling', 'Pool', 'Table tennis', 'Water polo', 'Dodgeball', 'Handball'], { Soccer: ['Football'], Pool: ['Billiards', 'Snooker'], 'Table tennis': ['Ping pong'] }),
  taste('Name a breakfast food the Gyro enjoys.', 'Round foods only. He can relate.', ['Pancake', 'Doughnut', 'Bagel', 'Egg', 'Muffin', 'Crumpet', 'Orange', 'Grapefruit', 'Blueberry', 'Sausage patty'], { Doughnut: ['Donut'], Egg: ['Fried egg', 'Eggs'], Muffin: ['English muffin'] }),
  taste('Name a planet the Gyro respects.', 'Only planets with rings. He feels a kinship.', ['Saturn', 'Jupiter', 'Uranus', 'Neptune']),
  taste('Name a musical instrument the Gyro likes.', 'Only instruments with something round on them.', ['Drum', 'Tambourine', 'Banjo', 'Gong', 'Cymbal', 'Timpani', 'French horn', 'Tuba', 'Sousaphone', 'Bongo'], { Drum: ['Drums', 'Drum kit'], Timpani: ['Kettle drum'], Bongo: ['Bongos'] }),
  taste('Name a vehicle the Gyro would ride in.', 'Anything with wheels. He likes to support his family.', ['Car', 'Bus', 'Bicycle', 'Train', 'Truck', 'Motorcycle', 'Skateboard', 'Scooter', 'Tram', 'Taxi', 'Van', 'Unicycle', 'Tricycle', 'Roller skates', 'Tractor', 'Wagon'], { Bicycle: ['Bike'], Truck: ['Lorry'], Motorcycle: ['Motorbike'], Tram: ['Streetcar', 'Trolley'], Taxi: ['Cab'] }),
  taste('Name a day of the week the Gyro likes.', 'Only days with the letter N in them. Don’t ask.', ['Monday', 'Wednesday', 'Sunday']),
  taste('Name a fruit the Gyro would eat.', 'Round fruit only. He does not trust a banana.', ['Apple', 'Orange', 'Grape', 'Cherry', 'Peach', 'Plum', 'Melon', 'Watermelon', 'Grapefruit', 'Lime', 'Blueberry', 'Coconut', 'Lychee', 'Tangerine', 'Clementine', 'Apricot', 'Nectarine', 'Pomegranate', 'Cranberry'], { Melon: ['Cantaloupe', 'Honeydew'], Tangerine: ['Mandarin'] }),

  // ------------------------------------------------------------------ Mind Reader
  think('I’m thinking of something in space.', ['Pluto'], ['I’m very far away.', 'I’m quite small.', 'I was demoted in 2006.', 'A cartoon dog shares my name.', 'I used to be the ninth planet.']),
  think('I’m thinking of something in your kitchen.', ['Honey'], ['I almost never spoil.', 'Jars of me were found in ancient Egyptian tombs.', 'I’m sticky and golden.', 'Bears are famous for loving me.', 'Bees make me.']),
  think('I’m thinking of a famous landmark.', ['Eiffel Tower', 'Eiffel', 'Tour Eiffel'], ['I’m made of iron.', 'I was built for a world’s fair in 1889.', 'Some people once called me an eyesore.', 'I get repainted every few years.', 'I’m the most famous thing in Paris.']),
  think('I’m thinking of an animal.', ['Penguin'], ['I always look dressed for a fancy dinner.', 'I can’t fly, but I swim beautifully.', 'Almost all of my kind live in the Southern Hemisphere.', 'One of my types is named after an emperor.', 'I waddle across Antarctic ice.']),
  think('I’m thinking of something in the sky.', ['Moon', 'The Moon'], ['I have no light of my own.', 'I pull the tides around.', 'Twelve people have walked on me.', 'I have phases.', 'I go around the Earth.']),
  think('I’m thinking of a game.', ['Chess'], ['I’m well over a thousand years old.', 'A computer beat my world champion in 1997.', 'I’m played on 64 squares.', 'I end in checkmate.', 'I have kings, queens, bishops and knights.']),
  think('I’m thinking of a food.', ['Pizza'], ['I’m often delivered.', 'Naples says it invented me.', 'I’m cut into slices.', 'Margherita is a classic version of me.', 'Dough, tomato sauce and melted cheese.']),
  think('I’m thinking of something in nature.', ['Volcano'], ['I can sleep for centuries.', 'Krakatoa is a famous one of me.', 'I’m a mountain with a temper.', 'Lava comes out of me.', 'I erupt.']),
  think('I’m thinking of an everyday object.', ['Umbrella', 'Brolly'], ['I fold up small.', 'I’m a bad thing to hold in a thunderstorm.', 'A famous nanny flies with me.', 'I have spokes, a bit like a wheel.', 'You open me when it rains.']),
  think('I’m thinking of something you might see outside.', ['Rainbow'], ['I’m made of light.', 'You can never reach my end.', 'Legend says gold is buried at my end.', 'I have seven colours.', 'I often show up after rain.']),
  think('I’m thinking of a musical instrument.', ['Piano', 'Pianoforte'], ['I’m about three hundred years old.', 'My name means “soft” in Italian.', 'Little hammers inside me hit strings.', 'I usually have 88 keys.', 'My keys are black and white.']),
];

export const byType = (t: QType) => QUESTIONS.filter((q) => q.type === t);

/** Questions to the Gyro for bots, and for everyone when the host turns off writing your own. */
export const STOCK_ASKS = [
  'Will I ever find my missing sock?',
  'Is a hot dog a sandwich?',
  'Who in this room is secretly a robot?',
  'When will I finally learn to cook?',
  'What should I name my next pet?',
  'How many pancakes is too many pancakes?',
  'Should I quit my job and become a pirate?',
  'Where did I leave my keys?',
  'Will it rain on my birthday?',
  'Who will win the next game night?',
  'Why do cats knock things off tables?',
  'What is the meaning of life?',
  'Am I the funniest person here?',
  'Will my plants survive this week?',
  'Does my dog actually like me?',
  'Should I get bangs?',
];

const pickOf = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)]!;
export const shuffled = <T>(a: readonly T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  return b;
};

/** The Answer Wheel's eight slots for a question, chosen by how the question is asked. */
export function answerSlots(q: string, names: string[]): string[] {
  const t = q.trim().toLowerCase();
  if (/^who\b|^whom\b|^whose\b/.test(t) && names.length) {
    const ppl = shuffled(names);
    const out: string[] = [];
    for (let i = 0; out.length < 8; i++) out.push(i < ppl.length ? ppl[i]! : pickOf(['Nobody', 'Everybody', 'Your mum', 'A pigeon', 'Me, the Gyro']));
    return shuffled(out).map((x) => x.toUpperCase());
  }
  if (/^when\b|what time|what year/.test(t)) return shuffled(['Tomorrow', 'Next Tuesday', 'In 7 years', 'Never', 'At dawn', 'When pigs fly', 'It already happened', 'Soon. Very soon.']).map((x) => x.toUpperCase());
  if (/^where\b/.test(t)) return shuffled(['Under the couch', 'Behind you', 'In the fridge', 'Ohio', 'The Moon', 'In your heart', 'Your other pocket', 'Nowhere']).map((x) => x.toUpperCase());
  if (/^how (many|much|long|old|far|tall)\b/.test(t)) return shuffled(['Zero', 'Three', 'Seven', 'Twelve', 'A hundred', 'A million', 'Too many', 'Just one']).map((x) => x.toUpperCase());
  if (/^why\b/.test(t)) return shuffled(['Because of soup', 'Taxes', 'Love', 'Science', 'Gravity', 'Destiny', 'Nobody knows', 'Ask your cat']).map((x) => x.toUpperCase());
  if (/^(will|is|am|are|do|does|did|can|could|should|would|has|have|was|were|shall|must)\b/.test(t)) return shuffled(['Yes', 'No', 'Absolutely', 'Never', 'Probably', 'Doubtful', 'Ask again Tuesday', 'Obviously']).map((x) => x.toUpperCase());
  return shuffled(['Pancakes', 'A bigger hat', 'Purple', 'The ocean', 'Your best friend', 'Patience', 'More cheese', 'A nap']).map((x) => x.toUpperCase());
}

/** What the Gyro says to the questions of people who didn't win. */
export const BRUSH_OFFS = [
  'No.',
  'Ask again when you win.',
  'The Gyro does not answer runners-up.',
  'Absolutely not telling.',
  'Hmm. Yes? No. Maybe.',
  'Figure it out yourself.',
  'That is between you and your toaster.',
  'Next question.',
  'The Gyro is on his lunch break.',
  'I could tell you. I won’t.',
];
