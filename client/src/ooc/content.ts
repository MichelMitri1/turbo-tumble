/**
 * Out of Context — everything the game says: the honest questions, the places a twister can drop an
 * answer (templates), photo-round settings, the final round's viral posts, and the bots' notebook.
 * All original writing.
 */

/** Innocent questions about yourself. Answers get passed on and put somewhere they don't belong. */
export const QUESTIONS: string[] = [
  'What did you eat for dinner last night?',
  'What’s something you’re weirdly good at?',
  'Describe your morning routine in a few words.',
  'What’s the last thing you bought online?',
  'What would you do with a free afternoon?',
  'What’s in your fridge right now?',
  'Describe your best friend in a few words.',
  'What’s a smell you secretly love?',
  'What do you shout when you stub your toe?',
  'What’s your idea of a perfect weekend?',
  'How do you feel about Mondays?',
  'What’s the best thing about your hometown?',
  'What’s your go-to move on a dance floor?',
  'What would your last meal be?',
  'What’s your hidden talent?',
  'Describe your bedroom in a few words.',
  'What’s the best advice you’ve ever been given?',
  'What do you do when you can’t sleep?',
  'What’s your favourite thing to cook?',
  'What’s a hobby you’d like to try?',
  'How would your friends describe you?',
  'What’s the first thing you do when you get home?',
  'What’s your favourite way to relax?',
  'Describe your dream house.',
  'What’s something that always makes you laugh?',
  'What did you want to be when you grew up?',
  'What’s your guilty pleasure TV show about?',
  'What’s your secret to a good nap?',
  'What do you always forget to pack?',
  'What’s your favourite snack?',
  'What’s the weirdest thing you’ve ever eaten?',
  'What’s your proudest achievement this year?',
  'What’s your favourite smell of summer?',
  'How do you take your coffee?',
  'What’s your favourite word?',
  'What would you name a pet goldfish?',
  'What’s the best gift you ever received?',
  'What’s your morning alarm sound like?',
  'What’s something you could talk about for hours?',
  'What’s your go-to excuse for being late?',
  'Describe your ideal vacation.',
  'What’s your workout routine?',
  'What’s your favourite thing about yourself?',
  'What’s something you’re saving up for?',
  'What’s the last thing that made you cry?',
  'What’s your comfort food?',
  'What’s your favourite thing to do in the shower?',
  'What do you say to a crying baby?',
  'What’s a rule you always follow?',
  'What do you do on a long car ride?',
  'What’s your favourite thing about your job?',
  'What’s your plan for retirement?',
  'Describe your fashion style.',
  'What’s your favourite thing about animals?',
  'What did you do last Saturday?',
  'What’s something you do every single day?',
  'What would you say to your younger self?',
  'What’s the most useful thing you own?',
  'How do you calm down when you’re angry?',
  'What’s your favourite thing to do at a party?',
  'What’s your signature dish?',
  'What do you whisper to your plants?',
  'What’s your favourite childhood memory?',
  'What’s a sound you find relaxing?',
  'What’s your skincare routine?',
  'What would you do if you won the lottery?',
  'What’s your secret ingredient?',
  'What’s your favourite thing about rainy days?',
  'What’s your bedtime routine?',
  'Describe the last dream you remember.',
];

export type AppId = 'review' | 'video' | 'news' | 'chat' | 'sms' | 'dating' | 'interview' | 'forum' | 'board' | 'notify' | 'speech' | 'photo';

export interface Template {
  id: string;
  app: AppId;
  /** Instructions for the twister: what to write in the blank. */
  ask: string;
  /** Placeholder for the blank. */
  hint: string;
  /** Review stars, the person texting, the notice's heading, the post's place … per app. */
  stars?: number;
  contact?: string;
  prefix?: string;
  /** Round 3: the twister also picks a photo. */
  photo?: boolean;
  /** How the narrator reads it (slot, answer, author name). */
  say: (slot: string, answer: string, who: string) => string;
  /** Bots' fallback blanks. */
  stock: string[];
}

const T = (t: Template) => t;

/** Rounds 1–2. */
export const TEMPLATES: Template[] = [
  T({ id: 'review1', app: 'review', stars: 1, ask: 'This is a one-star review. What was it reviewing?', hint: 'a product, place or service', say: (s, a, w) => `${w} left a one star review of ${s}. ${a}`, stock: ['Sunny Pines Retirement Home', 'a children’s petting zoo', 'my sister’s wedding', 'the hospital maternity ward', 'a funeral home'] }),
  T({ id: 'review5', app: 'review', stars: 5, ask: 'This is a glowing five-star review. What was it for?', hint: 'a product, place or service', say: (s, a, w) => `${w} gave five stars to ${s}. ${a}`, stock: ['a used-car dealership', 'the county jail', 'Grandma’s new boyfriend', 'an unlicensed dentist'] }),
  T({ id: 'video', app: 'video', ask: 'Someone left this comment on a video. What was the video called?', hint: 'the video’s title', say: (s, a, w) => `On a video called ${s}, ${w} commented: ${a}`, stock: ['Baby’s First Steps (emotional)', 'Live: Volcano Rescue', 'Grandpa’s 90th Birthday Surprise', 'How To Tell Your Kids You’re Moving Out'] }),
  T({ id: 'tutorial', app: 'video', ask: 'This was a comment on a how-to video. How to do what?', hint: 'How to …', prefix: 'How to', say: (s, a, w) => `Under a tutorial on how to ${s}, ${w} wrote: ${a}`, stock: ['comfort a grieving friend', 'propose on a mountain', 'perform CPR', 'babysit twins'] }),
  T({ id: 'news', app: 'news', ask: 'This was a comment on a news story. What was the headline?', hint: 'the headline', say: (s, a, w) => `Headline: ${s}. ${w} commented: ${a}`, stock: ['Local Bakery Closes After 80 Years', 'Zoo Welcomes Baby Panda', 'Town Mayor Resigns In Tears', 'City Bans Pigeons'] }),
  T({ id: 'obit', app: 'news', ask: 'Someone commented this on a local news story about a retirement party. Whose retirement?', hint: 'who retired', prefix: 'Retirement party for', say: (s, a, w) => `At the retirement party for ${s}, ${w} said: ${a}`, stock: ['the school lollipop lady', 'our beloved mail carrier', 'Father Patrick', 'the town’s only vet'] }),
  T({ id: 'family', app: 'chat', ask: 'This was sent to a group chat. What’s the group chat called?', hint: 'the group chat’s name', say: (s, a, w) => `In the group chat ${s}, ${w} wrote: ${a}`, stock: ['Family 💕', 'Church Bake Sale Committee', 'Wedding Planning (Bride & Moms)', 'PTA Moms'] }),
  T({ id: 'work', app: 'chat', ask: 'This was posted in a work chat channel. What’s the channel called?', hint: '#channel-name', prefix: '#', say: (s, a, w) => `In the work channel ${s}, ${w} posted: ${a}`, stock: ['all-company-announcements', 'hr-complaints', 'ceo-birthday-card', 'client-feedback'] }),
  T({ id: 'mom', app: 'sms', contact: 'Mom', ask: 'This was a reply to a text from Mom. What did Mom text?', hint: 'Mom’s text', say: (s, a, w) => `Mom texted: ${s}. And ${w} replied: ${a}`, stock: ['How was the funeral?', 'Did you feed the baby?', 'Your father and I are getting divorced', 'Where is Grandma??'] }),
  T({ id: 'boss', app: 'sms', contact: 'Boss', ask: 'This was a reply to a text from the boss. What did the boss text?', hint: 'the boss’s text', say: (s, a, w) => `The boss texted: ${s}. ${w} replied: ${a}`, stock: ['Why is the office on fire?', 'Where are you? The client is here.', 'Did you take the company car?', 'We need to talk about the security footage'] }),
  T({ id: 'landlord', app: 'sms', contact: 'Landlord', ask: 'This was a reply to a text from the landlord. What did the landlord text?', hint: 'the landlord’s text', say: (s, a, w) => `The landlord texted: ${s}. ${w} replied: ${a}`, stock: ['Why is there water coming through the ceiling?', 'The neighbours say they hear goats', 'Rent was due three weeks ago', 'Who painted the hallway?'] }),
  T({ id: 'ex', app: 'sms', contact: 'Ex 🚫', ask: 'This was a reply to a text from an ex. What did the ex text?', hint: 'the ex’s text', say: (s, a, w) => `Their ex texted: ${s}. ${w} replied: ${a}`, stock: ['I still have your cat', 'Are you at my wedding??', 'Why are you outside my house', 'Do you want your ring back?'] }),
  T({ id: 'dating', app: 'dating', ask: 'This is from a dating profile. What is this person looking for?', hint: 'Looking for …', say: (s, a, w) => `${w}'s dating profile. Looking for: ${s}. About me: ${a}`, stock: ['someone with a big freezer', 'a lawyer, urgently', 'my missing twin', 'a second wife'] }),
  T({ id: 'interview', app: 'interview', ask: 'Someone said this in a job interview. What job were they applying for?', hint: 'the job title', say: (s, a, w) => `In a job interview for ${s}, ${w} said: ${a}`, stock: ['Kindergarten Teacher', 'Airline Pilot', 'Head of Hospital Hygiene', 'Royal Babysitter'] }),
  T({ id: 'forum', app: 'forum', ask: 'This was a reply on a help forum. What did the original post ask?', hint: 'the question someone asked', say: (s, a, w) => `Someone asked: ${s}. ${w}'s top answer: ${a}`, stock: ['How do I tell my wife I crashed her car?', 'My hamster is acting strange, help', 'What do I say at my dad’s wedding?', 'Is this mole normal?'] }),
  T({ id: 'lost', app: 'board', prefix: 'LOST', ask: 'This was pinned to a Lost & Found board. What went missing?', hint: 'what’s missing', say: (s, a, w) => `Lost: ${s}. ${w} wrote: ${a}`, stock: ['my grandmother', 'a wedding ring (not mine)', 'three cows', 'my son at the mall'] }),
  T({ id: 'hoa', app: 'board', prefix: 'NEIGHBOURHOOD NOTICE', ask: 'This was posted on the neighbourhood notice board. What is the notice about?', hint: 'the notice’s title', say: (s, a, w) => `A neighbourhood notice about ${s}. ${w} wrote: ${a}`, stock: ['the smell from number 12', 'the missing garden gnomes', 'Sunday’s silent prayer vigil', 'the new playground'] }),
  T({ id: 'church', app: 'board', prefix: 'PARISH NEWSLETTER', ask: 'This appeared in a church newsletter. What was the article’s title?', hint: 'the article title', say: (s, a, w) => `In the parish newsletter, under ${s}, ${w} wrote: ${a}`, stock: ['Pastor Dan’s Farewell', 'Easter Egg Hunt Results', 'Prayer Requests', 'Choir Auditions'] }),
  T({ id: 'notify', app: 'notify', ask: 'This was a push notification. Which app sent it?', hint: 'the app’s name', say: (s, a) => `A notification from ${s}: ${a}`, stock: ['Baby Monitor Pro', 'Find My Grandma', 'Smart Toilet 3000', 'Hospital Patient Portal'] }),
  T({ id: 'toast', app: 'speech', ask: 'This was said during a speech. What was the occasion?', hint: 'the occasion', say: (s, a, w) => `At ${s}, ${w} raised a glass and said: ${a}`, stock: ['my brother’s wedding', 'Grandpa’s funeral', 'the company Christmas party', 'my daughter’s graduation'] }),
  T({ id: 'acceptance', app: 'speech', ask: 'Someone said this while accepting an award. What was the award?', hint: 'the award', say: (s, a, w) => `Accepting the award for ${s}, ${w} said: ${a}`, stock: ['Employee of the Month', 'Best Kindergarten Teacher', 'Safe Driver of the Year', 'Lifetime Achievement in Dentistry'] }),
  T({ id: 'recipe', app: 'forum', prefix: 'Recipe:', ask: 'This was a comment on a recipe blog. What was the recipe?', hint: 'the dish', say: (s, a, w) => `On a recipe for ${s}, ${w} commented: ${a}`, stock: ['Grandma’s Famous Meatloaf', 'Baby’s First Puree', 'Wedding Cake For 200', 'Vegan Birthday Brownies'] }),
  T({ id: 'support', app: 'chat', prefix: 'Customer support', ask: 'This was typed into a customer support chat. What company?', hint: 'the company', say: (s, a, w) => `Chatting with ${s} customer support, ${w} typed: ${a}`, stock: ['Wedding Dress Express', 'Little Paws Dog Daycare', 'National Organ Donor Registry', 'Sunny Days Funeral Services'] }),
  T({ id: 'yearbook', app: 'board', prefix: 'YEARBOOK QUOTE', ask: 'This ended up as a yearbook quote. Which school?', hint: 'the school', say: (s, a, w) => `${w}'s yearbook quote at ${s}: ${a}`, stock: ['St. Mary’s Primary', 'the Police Academy', 'Clown College', 'Space Camp'] }),
];

/** Round 3 (Picture This): the twister picks one of four photos too. */
export const PHOTO_TEMPLATES: Template[] = [
  T({ id: 'p-group', app: 'photo', photo: true, ask: 'Pick a photo. This was posted with it in an online group. What’s the group called?', hint: 'the group’s name', say: (s, a, w) => `Posted in the group ${s}, ${w} wrote: ${a}`, stock: ['Proud Parents Network', 'Lost Pets of Springfield', 'Church Volunteers', 'Grief Support Circle'] }),
  T({ id: 'p-review', app: 'review', photo: true, stars: 1, ask: 'Pick a photo. It’s from a one-star review. What was being reviewed?', hint: 'a product, place or service', say: (s, a, w) => `A one star review of ${s}, with photo. ${w} wrote: ${a}`, stock: ['our wedding venue', 'the children’s hospital', 'a luxury spa', 'my honeymoon'] }),
  T({ id: 'p-dating', app: 'dating', photo: true, ask: 'Pick a photo for this dating profile. What is this person looking for?', hint: 'Looking for …', say: (s, a, w) => `${w}'s dating profile, looking for ${s}. About me: ${a}`, stock: ['someone who won’t ask questions', 'a fresh start', 'my next ex', 'a third partner'] }),
  T({ id: 'p-news', app: 'news', photo: true, ask: 'Pick a photo for this news story. What’s the headline?', hint: 'the headline', say: (s, a, w) => `Breaking news: ${s}. ${w} told reporters: ${a}`, stock: ['Local Wedding Ends In Chaos', 'Police Seek Witnesses', 'Zoo Escape: Residents Warned', 'Town Fair Cancelled'] }),
  T({ id: 'p-memorial', app: 'photo', photo: true, prefix: 'In memory of', ask: 'Pick a photo. This was posted as a tribute. Who (or what) is it in memory of?', hint: 'In memory of …', say: (s, a, w) => `In memory of ${s}, ${w} posted: ${a}`, stock: ['Biscuit the hamster', 'our old minivan', 'Uncle Ray’s toupee', 'the office microwave'] }),
  T({ id: 'p-listing', app: 'review', photo: true, stars: 0, prefix: 'FOR SALE', ask: 'Pick a photo. This was a for-sale listing. What’s for sale?', hint: 'the item', say: (s, a, w) => `For sale: ${s}. The seller, ${w}, says: ${a}`, stock: ['my wedding dress (worn once)', 'a haunted doll', 'my brother’s car (he doesn’t know)', 'a slightly used coffin'] }),
];

/** Photo subjects: id → what it shows (bots pick by description). Images in /ooc/photos/<id>.webp. */
export const PHOTOS: Record<string, string> = {
  armor: 'three suits of armour', beach: 'a packed old-time beach', bedroom: 'a tidy motel bedroom', bowling: 'a bowling alley',
  candles: 'a birthday cake with candles', cat: 'a cat in a cardboard box', citybus: 'a city bus', clown: 'a rainbow clown wig',
  couch: 'a sofa abandoned in the street', cow: 'a cow under a tree', cruise: 'a cruise ship behind a car park', cubicle: 'a grand red courthouse',
  dentist: 'an empty dentist’s chair', dinosaur: 'a dinosaur skeleton', ferris: 'a matchstick Eiffel Tower and ferris wheel', fireworks: 'a firework going off',
  flamingo: 'a flamingo', fridge: 'a pile of groceries', gnome: 'a shelf of garden gnomes', goat: 'goats on a farm',
  hamster: 'a hamster', hotdog: 'a pig in a blanket', hottub: 'an indoor wave pool', laundromat: 'a laundromat',
  lighthouse: 'a lighthouse on a cliff', llama: 'a llama behind barbed wire', mannequin: 'mannequins in suits', meeting: 'an empty office being moved out',
  microphone: 'a gold microphone', minivan: 'a coastguard van', parrot: 'a parrot chewing a bike', pigeon: 'pigeons in a tree',
  pool: 'a swimming pool', pug: 'a pug wrapped in a blanket', sandals: 'feet in sparkly sandals', sheep: 'a ram on a mountain',
  snowman: 'a knitted snowman', spaghetti: 'a plate of spaghetti', statue: 'a marble statue', toast: 'toast popping out of a toaster',
  vending: 'a lime-green vending machine',
};

/** The final round: a viral post everyone comments on. */
export interface Viral { photo: string; poster: string; caption: string }
export const VIRALS: Viral[] = [
  { photo: 'goat', poster: 'Brenda K.', caption: 'Finally met my new business partner. Big things coming.' },
  { photo: 'cow', poster: 'Dairy Dave', caption: 'She said yes!!' },
  { photo: 'llama', poster: 'Hilltop Petting Zoo', caption: 'Our llama Kevin has been promoted to Head of Customer Experience.' },
  { photo: 'cat', poster: 'Marcy P.', caption: 'He has been sitting like this since the divorce.' },
  { photo: 'toast', poster: 'Chef Lorenzo', caption: 'My restaurant opens tomorrow. Any feedback before the critics arrive?' },
  { photo: 'snowman', poster: 'Gary from accounting', caption: 'Built a replacement for my ex. Honestly an upgrade.' },
  { photo: 'gnome', poster: 'Neighbourhood Watch', caption: 'He was found in a different garden again. Third time this week.' },
  { photo: 'mannequin', poster: 'Uncle Phil', caption: 'Proud to introduce my new girlfriend to the family at Thanksgiving.' },
  { photo: 'flamingo', poster: 'Tanya 🌴', caption: 'This is where I’ll be while my husband does the taxes.' },
  { photo: 'sheep', poster: 'Farmer Joan', caption: 'Hired security. He works nights.' },
  { photo: 'dinosaur', poster: 'Natural History Museum', caption: 'Our oldest employee is retiring this week. Say something nice!' },
  { photo: 'pigeon', poster: 'City Council', caption: 'Meet our new mayor.' },
  { photo: 'hamster', poster: 'Lisa M.', caption: 'Who wants to adopt my new roommate? He’s very clean actually.' },
  { photo: 'dentist', poster: 'Dr. Smile Family Dental', caption: 'We’re hiring! No experience necessary.' },
  { photo: 'laundromat', poster: 'Kevin 🙃', caption: 'Moved into my new apartment today. Thoughts?' },
  { photo: 'pug', poster: 'Biscuit’s Mom', caption: 'He’s handling the news better than expected.' },
  { photo: 'couch', poster: 'Free Stuff Group', caption: 'FREE couch. Only slightly haunted. Must collect today.' },
  { photo: 'hotdog', poster: 'Sausage Kings', caption: 'Our new wedding menu. Book now for spring!' },
  { photo: 'armor', poster: 'Derek, 34', caption: 'Wore this to my first day at the new job. Thoughts?' },
];

/** Bot answers to any question: vague enough to twist, specific enough to be funny. */
export const STOCK_ANSWERS: string[] = [
  'Honestly? Every single day.', 'I cried a little, not gonna lie', 'My mom said it was fine', 'Only when nobody’s watching',
  'Three times, and I’d do it again', 'Lots of butter. Like, a LOT.', 'I just lie on the floor', 'It smells amazing, trust me',
  'I keep it in the freezer', 'A little too much, apparently', 'With my bare hands', 'It took four hours but worth it',
  'I don’t talk about it anymore', 'Loud. Very loud.', 'Mostly naked, if I’m honest', 'Ask my neighbours',
  'I bring a spare one just in case', 'Whatever my therapist says', 'Slowly and with a lot of eye contact', 'It’s still in the car',
  'I call it Steve', 'I scream into a pillow', 'A tiny bit every morning', 'Pretty sure it was legal',
  'I lick it first', 'It went better than expected', 'Grandma taught me', 'I wear a helmet for it',
  'I put it in a little box', 'Never on a Sunday', 'It keeps me young', 'I’m not allowed back there',
  'Microwave, three minutes, no lid', 'Gently. Then all at once.', 'I just hum until it stops', 'My cat helps',
  'Two of them, side by side', 'I keep the receipts', 'Wet, but worth it', 'I bury it in the garden',
  'With the lights off', 'I’ve done it since I was six', 'It’s a family secret', 'Only the left one',
  'Until somebody calls the police', 'Lots of stretching first', 'I still dream about it', 'I give it a little kiss',
];

/** Bot comments for the final round. */
export const STOCK_COMMENTS: string[] = [
  'This is the content I pay my internet bill for', 'Mods, please explain', 'Not the reply I expected to write today',
  'My lawyer has advised me not to comment', 'I’ve read this six times and I’m still confused', 'Congrats to the happy couple',
  'Ok but where are his shoes', 'He looks exactly like my second husband', 'Sharing this with my pastor',
  'Me in the group photo vs me in real life', 'I would die for him', 'Respectfully: no', 'The comments are going to be wild',
  'Who let you have a phone', 'Can’t believe this is legal', 'Unfollowing, re-following, unfollowing again',
];

export const BOT_NAMES = ['Lurker_99', 'Mod Squad', 'Captcha', 'Reply Guy', 'Buffering', 'Ctrl Z', 'Ping', 'Cookie Banner', 'Wi-Fi Kev', 'Spam Filter'];

export const templateById = (id: string): Template | undefined => TEMPLATES.find((t) => t.id === id) ?? PHOTO_TEMPLATES.find((t) => t.id === id);
