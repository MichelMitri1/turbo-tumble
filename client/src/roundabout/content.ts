/**
 * Roundabout — all of the writing. A presenter describes a secret thing using only fill-in-the-blank
 * sentences; every blank takes a word from a short list (the thing's own clue words mixed with decoys).
 *
 * Prompt rows: answer | aliases (;) | difficulty 1-3 | describe (adj) | what it is (kind) | has | where | action (verb)
 * Clue words in each column run vague → specific: bots (and the final round) use them in that order.
 */
export type Cat = 'thing' | 'person' | 'place' | 'story';
export type Slot = 'adj' | 'kind' | 'has' | 'where' | 'verb' | 'guess';
export const CLUE_SLOTS: Exclude<Slot, 'guess'>[] = ['adj', 'kind', 'has', 'where', 'verb'];

export interface Prompt {
  id: string;
  cat: Cat;
  answer: string;
  aliases: string[];
  diff: 1 | 2 | 3;
  words: Record<Exclude<Slot, 'guess'>, string[]>;
}

export interface Template {
  id: string;
  /** Text with {slot} blanks. */
  text: string;
}

export const CATS: Record<Cat, { name: string; icon: string; color: string; they: string }> = {
  thing: { name: 'Thing', icon: '◆', color: '#f4b43a', they: 'a thing' },
  person: { name: 'Person', icon: '●', color: '#ef5a3c', they: 'a person' },
  place: { name: 'Place', icon: '▲', color: '#5cc7a8', they: 'a place' },
  story: { name: 'Story', icon: '■', color: '#8f7cf0', they: 'a story' },
};

export const SLOT_LABEL: Record<Slot, string> = { adj: 'describe', kind: 'what', has: 'feature', where: 'where', verb: 'action', guess: 'a guess' };

export const TEMPLATES: Record<Cat, Template[]> = {
  thing: [
    { id: 't1', text: 'It’s a {adj} {kind}.' },
    { id: 't2', text: 'It’s {adj} and {adj}.' },
    { id: 't3', text: 'It has {has}.' },
    { id: 't4', text: 'You find it in {where}.' },
    { id: 't5', text: 'You use it to {verb}.' },
    { id: 't6', text: 'It’s like {guess}, but {adj}.' },
    { id: 't7', text: 'It’s not {guess}.' },
  ],
  person: [
    { id: 'p1', text: 'They’re a {adj} {kind}.' },
    { id: 'p2', text: 'They’re {adj} and {adj}.' },
    { id: 'p3', text: 'They have {has}.' },
    { id: 'p4', text: 'They’re from {where}.' },
    { id: 'p5', text: 'They like to {verb}.' },
    { id: 'p6', text: 'They’re like {guess}, but {adj}.' },
    { id: 'p7', text: 'They’re not {guess}.' },
  ],
  place: [
    { id: 'l1', text: 'It’s a {adj} {kind}.' },
    { id: 'l2', text: 'It’s {adj} and {adj}.' },
    { id: 'l3', text: 'It has {has}.' },
    { id: 'l4', text: 'It’s in {where}.' },
    { id: 'l5', text: 'People go there to {verb}.' },
    { id: 'l6', text: 'It’s like {guess}, but {adj}.' },
    { id: 'l7', text: 'It’s not {guess}.' },
  ],
  story: [
    { id: 's1', text: 'It’s a {adj} {kind}.' },
    { id: 's2', text: 'It’s {adj} and {adj}.' },
    { id: 's3', text: 'There’s {has} in it.' },
    { id: 's4', text: 'It takes place in {where}.' },
    { id: 's5', text: 'Someone has to {verb}.' },
    { id: 's6', text: 'It’s like {guess}, but {adj}.' },
    { id: 's7', text: 'It’s not {guess}.' },
  ],
};

/** The slots a template asks for, in order. */
export const slotsOf = (t: Template): Slot[] => [...t.text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as Slot);

/** Fill a template; "a" becomes "an" before a vowel. */
export function fillTemplate(t: Template, words: string[]): string {
  let i = 0;
  return t.text.replace(/\{\w+\}/g, () => words[i++] ?? '___').replace(/\ba ([aeiouAEIOU])/g, 'an $1');
}

/** Decoys mixed into every word list, per category. */
const ADJ = 'old,new,big,small,famous,scary,funny,fast,slow,loud,quiet,cold,hot,round,tall,tiny,huge,sad,happy,dangerous,expensive,cheap,colorful,dark,bright,soft,hard,sweet,wet,magical,fake,ancient,modern,wooden,metal,green,red,blue,yellow,white,spooky,romantic,silly,smart,strong,brave,evil,cute,sticky,shiny,fancy,messy,lazy,busy,classic,tragic,royal,wild,noisy,heavy,light'.split(',');
export const DECOYS: Record<Cat, Record<Exclude<Slot, 'guess' | 'adj'>, string[]>> = {
  thing: {
    kind: 'tool,toy,food,drink,machine,gadget,vehicle,animal,plant,instrument,piece of clothing,piece of furniture,game,container,snack,weapon,bug,bird,fish,sport'.split(','),
    has: 'wheels,buttons,a handle,legs,a screen,wings,a lid,strings,a tail,a battery,teeth,a cord,keys,a motor,spots,leaves,a hole,a light,laces,feathers'.split(','),
    where: 'the kitchen,the garage,the ocean,a farm,the bathroom,a store,a school,the sky,a museum,the jungle,an office,a bedroom,the desert,a park,a toolbox,a zoo'.split(','),
    verb: 'cook,clean,play,fly,write,eat,drink,sleep,swim,fight,listen,measure,cut,dig,climb,carry,count,dance,talk,hide'.split(','),
  },
  person: {
    kind: 'singer,scientist,king,queen,actor,detective,wizard,pirate,painter,inventor,athlete,cartoon,superhero,villain,explorer,writer,soldier,chef,monster,princess'.split(','),
    has: 'a crown,a hat,a beard,a cape,glasses,a sword,a guitar,a wand,a mask,a ship,a horse,a pipe,a dog,a gun,a mustache,a robe,a shield,a cane,boots,a bow'.split(','),
    where: 'England,France,America,Egypt,Italy,Greece,space,a cartoon,the future,the past,a castle,the ocean,Germany,India,the jungle,a lab'.split(','),
    verb: 'sing,fight,paint,write,invent,dance,rule,fly,explore,act,cook,swim,run,steal,solve crimes,lie,laugh,think,build,teach'.split(','),
  },
  place: {
    kind: 'city,country,building,tower,island,mountain,river,park,museum,bridge,statue,palace,desert,forest,lake,stadium,church,wall,canyon,ocean'.split(','),
    has: 'a clock,beaches,tourists,a crown,snow,pyramids,lights,stairs,water,bridges,boats,animals,trees,shops,a flag,a statue,columns,gardens,canals,rides'.split(','),
    where: 'Europe,Asia,Africa,America,South America,Australia,the ocean,England,France,Italy,Egypt,China,space,the north,the desert,a city'.split(','),
    verb: 'swim,climb,shop,pray,ski,gamble,eat,hike,sightsee,party,surf,study,relax,take photos,ride,watch sports,visit,get married,learn,walk'.split(','),
  },
  story: {
    kind: 'movie,book,fairy tale,play,cartoon,musical,legend,poem,TV show,myth,comic,video game,song,series,fable,epic'.split(','),
    has: 'a dragon,a ship,a wizard,a princess,a monster,a robot,a ghost,a talking animal,a war,a wedding,a car,a witch,a giant,a treasure,a spaceship,a vampire,a dinosaur,a fairy,a ring,a shark'.split(','),
    where: 'space,the ocean,a castle,a forest,the past,the future,a school,a city,a jungle,a kingdom,an island,a house,a ship,Egypt,London,the desert'.split(','),
    verb: 'fight,fall in love,escape,run,sing,steal,fly,swim,survive,grow up,save the world,find something,go home,solve a mystery,win,die,lie,sleep,dance,hide'.split(','),
  },
};
export const DECOY_ADJ = ADJ;

const ROWS: Record<Cat, string> = {
  thing: `
Toothbrush||1|small,plastic,wet,minty|tool,stick,brush|bristles,a handle,toothpaste|the bathroom,a cup,your mouth|clean,brush,smile
Umbrella||1|folding,wet,black,pointy|tool,cover,shield|a handle,a canopy,spokes|the rain,a hallway,a bag|stay dry,open,cover
Bicycle|bike|1|fast,metal,two-wheeled,green|vehicle,machine,ride|wheels,pedals,a bell|the street,a garage,a park|ride,pedal,race
Pizza||1|hot,round,cheesy,greasy|food,dinner,pie|cheese,slices,a crust|Italy,a box,an oven|eat,share,deliver
Banana||1|yellow,soft,sweet,curved|food,fruit,snack|a peel,spots,a stem|the jungle,a bunch,a lunchbox|eat,peel,slip
Guitar||1|wooden,loud,musical,acoustic|instrument,box,machine|strings,a neck,frets|a band,a stage,a campfire|play,strum,sing
Rubber Duck|duck;rubber ducky|1|yellow,cute,squeaky,floating|toy,bird,friend|a beak,a squeak,a bath|the bathroom,a tub,water|float,squeak,play
Smartphone|phone;cell phone;iphone;mobile phone|1|modern,smart,expensive,glowing|gadget,machine,computer|a screen,apps,a camera|your pocket,a store,a case|call,text,scroll
Pillow||1|soft,white,fluffy,square|piece of furniture,cushion,bag|feathers,a case,stuffing|a bedroom,a bed,a couch|sleep,rest,fight
Popcorn||1|salty,crunchy,buttery,white|food,snack,seed|butter,kernels,a bucket|a movie,a microwave,a cinema|eat,pop,share
Snowman|snow man|2|cold,white,round,frozen|statue,figure,friend|a carrot,a scarf,buttons|the snow,a yard,winter|build,melt,stand
Toilet Paper|toilet roll|2|soft,white,rolled,thin|paper,roll,product|squares,a tube,sheets|the bathroom,a store,a stall|wipe,roll,hoard
Hammer||1|heavy,metal,hard,wooden|tool,weapon,stick|a handle,a head,a claw|a toolbox,the garage,a workshop|build,hit,smash
Ice Cream|icecream|1|cold,sweet,creamy,melting|food,dessert,treat|a cone,sprinkles,flavors|a freezer,a truck,summer|eat,lick,melt
Treasure Chest|treasure;chest|2|old,heavy,wooden,locked|container,box,prize|a lock,gold,jewels|an island,a ship,the ocean|hide,dig,open
Volcano||2|hot,huge,dangerous,smoking|mountain,hill,disaster|lava,a crater,ash|an island,Hawaii,the ground|erupt,burn,explode
Lightbulb|light bulb;bulb|2|bright,glass,round,hot|gadget,light,idea|a filament,a socket,electricity|a lamp,the ceiling,a house|light,glow,think
Skateboard||2|wooden,fast,cool,flat|toy,vehicle,board|wheels,a deck,grip tape|a park,a ramp,the street|ride,roll,jump
Paperclip|paper clip|2|tiny,metal,bendy,silver|tool,wire,clip|a loop,two bends,a curve|an office,a desk,a drawer|hold,clip,bend
Balloon||1|round,light,colorful,floating|toy,bag,bubble|air,a string,a knot|a party,the sky,a birthday|float,pop,fly
Crown||2|gold,shiny,royal,heavy|hat,jewelry,symbol|jewels,points,diamonds|a castle,a palace,a head|rule,wear,shine
Clock||1|round,ticking,loud,old|machine,gadget,timer|hands,numbers,a face|a wall,a kitchen,a tower|count,tick,wake up
Spaghetti|pasta|1|long,thin,hot,saucy|food,noodle,dinner|sauce,meatballs,a fork|Italy,a plate,a pot|eat,slurp,twirl
Telescope||3|long,expensive,metal,scientific|tool,tube,instrument|lenses,a tripod,a lens|an observatory,a roof,a ship|look,see,watch stars
Piano||2|huge,heavy,wooden,musical|instrument,machine,piece of furniture|keys,pedals,strings|a concert,a living room,a stage|play,practice,compose
Sunglasses|shades|1|dark,cool,cheap,shiny|piece of clothing,accessory,glasses|lenses,frames,two arms|the beach,your face,summer|see,look cool,hide
Parachute||3|huge,light,colorful,safe|bag,cloth,gear|strings,a pack,straps|the sky,a plane,an army|fall,float,jump
Fire Extinguisher|extinguisher|3|red,heavy,metal,emergency|tool,tank,bottle|a hose,a pin,foam|a wall,a kitchen,a school|spray,save,put out fires
Kite||2|light,colorful,flying,paper|toy,flyer,frame|a tail,a string,sticks|the sky,a beach,a park|fly,run,glide
Lawn Mower|lawnmower;mower|2|loud,heavy,green,noisy|machine,tool,vehicle|a blade,wheels,a motor|the garage,a yard,a garden|cut,push,trim`,
  person: `
Albert Einstein|einstein|1|smart,old,German,genius|scientist,thinker,professor|wild hair,a mustache,a chalkboard|Germany,America,a lab|think,teach,invent
Cleopatra||2|royal,ancient,powerful,beautiful|queen,ruler,pharaoh|a crown,eyeliner,a snake|Egypt,Africa,the past|rule,charm,lie
Santa Claus|santa;father christmas;st nick;saint nick|1|jolly,old,fat,magical|giant,legend,toymaker|a beard,a sleigh,reindeer|the North Pole,a chimney,winter|give,fly,laugh
Sherlock Holmes|sherlock;holmes|2|smart,British,clever,odd|detective,genius,investigator|a pipe,a hat,a violin|England,London,Baker Street|solve crimes,think,smoke
William Shakespeare|shakespeare|2|ancient,English,poetic,famous|writer,poet,playwright|a quill,a ruff,a theatre|England,the past,London|write,act,rhyme
Napoleon|napoleon bonaparte;bonaparte|2|short,French,proud,powerful|ruler,soldier,emperor|a hat,an army,a horse|France,Europe,the past|fight,rule,conquer
Abraham Lincoln|lincoln;abe lincoln;honest abe|2|tall,honest,famous,bearded|king,leader,president|a top hat,a beard,a penny|America,the past,Kentucky|rule,talk,free
Dracula|count dracula|1|evil,pale,ancient,scary|monster,vampire,count|fangs,a cape,a coffin|a castle,Transylvania,the night|bite,fly,hide
Mona Lisa||3|famous,smiling,old,mysterious|painting,woman,portrait|a smile,a frame,no eyebrows|Italy,France,a museum|smile,sit,stare
Robin Hood||1|brave,green,clever,generous|hero,outlaw,archer|a bow,arrows,a feathered hat|England,a forest,Sherwood|steal,shoot,give
Leonardo da Vinci|da vinci;leonardo|3|smart,Italian,old,artistic|painter,inventor,genius|a beard,notebooks,flying machines|Italy,the past,Florence|paint,invent,draw
Michael Jordan|jordan|2|tall,fast,famous,American|athlete,player,legend|a jersey,sneakers,a basketball|America,Chicago,a court|jump,dunk,win
Cinderella||1|poor,kind,pretty,royal|princess,servant,girl|a glass slipper,a pumpkin,a fairy godmother|a castle,a kingdom,a ball|dance,clean,lose a shoe
Julius Caesar|caesar|3|ancient,powerful,Roman,doomed|ruler,emperor,general|a toga,laurel leaves,an army|Italy,Rome,the past|rule,fight,get stabbed
Elvis Presley|elvis|2|famous,American,handsome,dead|singer,king,star|sideburns,a guitar,a white suit|America,Memphis,Las Vegas|sing,dance,shake
Tarzan||2|strong,wild,loud,brave|man,hero,hunter|a loincloth,apes,vines|the jungle,Africa,a treehouse|swing,yell,climb
Marie Curie|curie|3|smart,Polish,brave,glowing|scientist,chemist,genius|a lab coat,test tubes,two prizes|France,Poland,a lab|research,discover,glow
Frankenstein's Monster|frankenstein;frankensteins monster;the monster|2|green,huge,scary,sewn|monster,creation,giant|bolts,stitches,flat head|a castle,a lab,the past|walk,groan,scare
Neil Armstrong|armstrong|2|brave,American,famous,calm|astronaut,pilot,explorer|a spacesuit,a helmet,a rocket|America,space,the moon|fly,walk,explore
Mozart|wolfgang amadeus mozart;amadeus|3|young,Austrian,genius,musical|composer,writer,musician|a wig,a piano,a quill|Austria,Europe,the past|compose,play,write music
King Arthur|arthur|2|royal,brave,legendary,noble|king,knight,leader|a sword,a round table,a crown|England,a castle,Camelot|rule,fight,quest
Mermaid|the little mermaid;ariel|1|beautiful,wet,magical,shiny|monster,legend,fishwoman|a tail,scales,shells|the ocean,a rock,the sea|swim,sing,splash
Pinocchio||2|wooden,small,lying,naughty|puppet,boy,toy|a long nose,strings,a cricket|Italy,a workshop,a whale|lie,grow,dance
Zeus||2|ancient,powerful,angry,godly|god,king,ruler|lightning,a beard,a throne|Greece,the sky,Olympus|rule,throw lightning,cheat
Captain Hook|captain hook;hook|2|evil,British,angry,fancy|pirate,captain,villain|a hook,a ship,a feathered hat|the ocean,Neverland,a ship|fight,sail,chase
Joan of Arc|joan;jeanne d arc|3|brave,French,young,holy|soldier,saint,hero|armor,a sword,a banner|France,the past,a battlefield|fight,pray,lead
Bigfoot|sasquatch;big foot|1|hairy,huge,shy,blurry|monster,legend,ape|big feet,fur,footprints|a forest,America,the mountains|hide,walk,stomp
Tooth Fairy|the tooth fairy|1|tiny,magical,sweet,secret|fairy,legend,collector|wings,a wand,coins|a bedroom,a pillow,the night|fly,trade,collect
Thomas Edison|edison|3|smart,American,busy,old|inventor,scientist,businessman|lightbulbs,a lab,patents|America,New Jersey,a lab|invent,build,test`,
  place: `
Eiffel Tower|the eiffel tower|1|tall,metal,French,pointy|tower,building,landmark|lights,stairs,a view|Paris,France,Europe|climb,kiss,look
Great Wall of China|the great wall;great wall|1|long,ancient,huge,stone|wall,building,landmark|towers,bricks,steps|China,Asia,the mountains|walk,hike,defend
Hawaii||1|hot,sunny,tropical,green|island,state,beach|volcanoes,beaches,flowers|the ocean,America,the Pacific|surf,relax,dance
The Moon|moon|1|round,white,far,dusty|rock,place,satellite|craters,footprints,a flag|space,the sky,the night|walk,land,look
Las Vegas|vegas|2|bright,loud,rich,hot|city,town,party|casinos,lights,shows|America,the desert,Nevada|gamble,party,get married
Antarctica||2|cold,white,huge,empty|continent,land,desert|ice,penguins,snow|the south,the ocean,the bottom|explore,freeze,study
The Pyramids|pyramids;pyramids of giza;great pyramid|1|ancient,huge,stone,pointy|building,tomb,landmark|pharaohs,mummies,sand|Egypt,the desert,Africa|explore,visit,bury
Disneyland|disney world;disney|1|happy,magical,expensive,colorful|park,kingdom,resort|rides,a castle,mice|America,California,Florida|ride,play,meet characters
Statue of Liberty|lady liberty;liberty|1|green,tall,famous,copper|statue,landmark,woman|a torch,a crown,a book|New York,America,an island|visit,climb,welcome
Mount Everest|everest|2|tall,cold,dangerous,snowy|mountain,peak,landmark|snow,climbers,a summit|Asia,Nepal,the Himalayas|climb,hike,freeze
Venice||2|old,wet,romantic,Italian|city,town,island|canals,gondolas,bridges|Italy,Europe,the sea|ride,kiss,sightsee
Hollywood||2|famous,sunny,fancy,American|city,town,neighborhood|a sign,stars,studios|California,America,Los Angeles|act,film,party
The Sahara|sahara;sahara desert|2|hot,dry,huge,sandy|desert,land,sea of sand|sand,camels,dunes|Africa,the north,Egypt|walk,ride,sweat
Amazon Rainforest|amazon;the amazon;rainforest|2|green,wet,wild,huge|forest,jungle,river|trees,parrots,snakes|South America,Brazil,the equator|explore,hike,get lost
Hogwarts||2|magical,old,stone,secret|school,castle,building|wizards,ghosts,a lake|Scotland,a book,a story|learn,fly,cast spells
Mars||2|red,dusty,far,cold|planet,world,rock|robots,craters,two moons|space,the sky,the solar system|explore,land,live
Niagara Falls|niagara|2|wet,loud,huge,beautiful|waterfall,river,landmark|water,boats,mist|America,Canada,the border|look,ride,get married
Atlantis||3|lost,ancient,wet,legendary|city,island,kingdom|ruins,columns,merpeople|the ocean,the sea,a legend|swim,search,sink
Times Square|times sq|2|bright,loud,busy,famous|square,street,neighborhood|screens,crowds,a ball drop|New York,America,a city|shop,party,celebrate
Stonehenge||3|ancient,stone,mysterious,round|monument,circle,ruin|big rocks,druids,a circle|England,a field,Britain|visit,pray,wonder
The North Pole|north pole|1|cold,white,frozen,snowy|place,point,land|ice,elves,polar bears|the north,the top,the Arctic|freeze,explore,make toys
The White House|white house|2|white,famous,fancy,guarded|house,building,office|a lawn,guards,an oval office|America,Washington,a city|work,live,rule
Australia||1|hot,huge,sunny,wild|country,continent,island|kangaroos,beaches,koalas|the south,the ocean,the Pacific|surf,hike,hop
Colosseum|the colosseum;coliseum|2|ancient,round,stone,broken|stadium,building,ruin|arches,lions,columns|Italy,Rome,Europe|fight,watch sports,visit
Grand Canyon|the grand canyon|2|huge,red,deep,dry|canyon,valley,park|cliffs,a river,mules|America,Arizona,the desert|hike,look,raft
Big Ben||3|tall,old,British,loud|tower,clock,building|a clock,a bell,four faces|London,England,a river|ring,tick,visit
Mount Rushmore|rushmore|3|huge,stone,American,carved|mountain,monument,sculpture|faces,presidents,noses|America,South Dakota,the hills|visit,carve,look
Area 51|area fifty one|3|secret,guarded,dry,mysterious|base,building,place|aliens,UFOs,guards|America,Nevada,the desert|hide,spy,test`,
  story: `
Titanic||1|sad,romantic,long,cold|movie,disaster,love story|a ship,an iceberg,a necklace|the ocean,the past,a ship|fall in love,sink,survive
Romeo and Juliet|romeo & juliet|1|romantic,tragic,old,Italian|play,love story,poem|poison,a balcony,a feud|Italy,Verona,the past|fall in love,die,sneak
Jaws||2|scary,wet,old,bloody|movie,thriller,horror|a shark,a boat,a beach|the ocean,an island,summer|swim,hunt,survive
The Wizard of Oz|wizard of oz;oz|1|magical,colorful,old,musical|movie,book,fairy tale|a witch,a tin man,ruby slippers|Kansas,Oz,a tornado|go home,follow a road,sing
Frankenstein||2|scary,old,gothic,sad|book,horror,monster story|a monster,a scientist,lightning|a lab,a castle,the past|create,run,escape
Star Wars||1|epic,old,exciting,famous|movie,series,space opera|spaceships,a dark lord,lightsabers|space,a galaxy,a desert|fight,fly,save the world
Harry Potter||1|magical,British,famous,long|book,series,movie|a wizard,a scar,a wand|a castle,England,a school|learn,cast spells,fight
Snow White||1|old,sweet,magical,classic|fairy tale,cartoon,movie|a poisoned apple,seven dwarfs,a mirror|a forest,a castle,a cottage|sleep,eat,hide
Jurassic Park||2|scary,exciting,big,wild|movie,book,thriller|dinosaurs,a fence,a jeep|an island,a park,a jungle|run,escape,survive
Toy Story||1|funny,colorful,sweet,animated|movie,cartoon,series|toys,a cowboy,a space ranger|a bedroom,a house,a toy store|play,go home,escape
The Lion King|lion king|1|sad,musical,animated,African|movie,cartoon,musical|lions,a warthog,a rock|Africa,the savanna,a kingdom|rule,run,sing
Peter Pan||1|magical,young,flying,old|fairy tale,book,cartoon|a fairy,a pirate,a crocodile|Neverland,London,an island|fly,fight,never grow up
Little Red Riding Hood|red riding hood|1|scary,old,classic,short|fairy tale,story,fable|a wolf,a basket,a grandma|a forest,a cottage,the woods|walk,trick,eat
Noah's Ark|noahs ark;noah|2|old,holy,wet,long|story,legend,myth|animals,a boat,a flood|the ocean,the past,a mountain|build,sail,survive
Hamlet||3|tragic,old,Danish,dark|play,tragedy,poem|a ghost,a skull,a prince|Denmark,a castle,the past|think,fight,die
Treasure Island||3|old,exciting,salty,classic|book,adventure,novel|pirates,a map,a parrot|an island,the ocean,a ship|sail,dig,find something
Alice in Wonderland|alice|1|weird,magical,old,colorful|book,cartoon,fairy tale|a rabbit,a cat,a queen|Wonderland,a rabbit hole,a garden|fall,grow,chase
Sleeping Beauty||2|magical,sleepy,romantic,classic|fairy tale,cartoon,ballet|a spinning wheel,a dragon,a curse|a castle,a forest,a kingdom|sleep,kiss,wake up
King Kong||2|huge,old,sad,wild|movie,monster story,legend|a giant ape,a building,planes|New York,an island,a city|climb,fall,roar
The Odyssey|odyssey|3|ancient,epic,Greek,long|poem,myth,legend|a cyclops,sirens,a ship|Greece,the ocean,an island|sail,go home,trick
Beauty and the Beast|beauty & the beast|1|romantic,magical,musical,French|fairy tale,cartoon,movie|a rose,a beast,a teapot|France,a castle,a village|fall in love,dance,read
Home Alone||1|funny,Christmas,silly,American|movie,comedy,family film|burglars,traps,a kid|a house,Chicago,Christmas|defend,trick,hide
The Three Little Pigs|three little pigs|1|short,classic,silly,old|fairy tale,fable,story|pigs,a wolf,houses|a farm,a forest,a house|build,blow,hide
Finding Nemo|nemo|1|wet,funny,sweet,animated|movie,cartoon,adventure|fish,a shark,a turtle|the ocean,Australia,a reef|swim,search,find something
Godzilla||2|huge,scary,old,Japanese|movie,monster story,series|a lizard,radiation,tanks|Japan,Tokyo,the ocean|stomp,roar,destroy
Jack and the Beanstalk|jack & the beanstalk|1|tall,magical,classic,old|fairy tale,fable,story|a giant,beans,a goose|the sky,a castle,a farm|climb,steal,run
The Little Mermaid|little mermaid|2|wet,musical,romantic,sad|fairy tale,cartoon,movie|a mermaid,a sea witch,a crab|the ocean,a castle,a kingdom|sing,swim,trade`,
};

function parse(cat: Cat): Prompt[] {
  return ROWS[cat].trim().split('\n').map((row, i) => {
    const [answer, aliases, diff, adj, kind, has, where, verb] = row.split('|');
    const list = (s?: string) => (s ?? '').split(',').map((w) => w.trim()).filter(Boolean);
    return {
      id: `${cat[0]}${i}`,
      cat,
      answer: answer!,
      aliases: list(aliases?.replace(/;/g, ',')),
      diff: Math.max(1, Math.min(3, Number(diff) || 2)) as 1 | 2 | 3,
      words: { adj: [...new Set(list(adj))], kind: list(kind), has: list(has), where: list(where), verb: list(verb) },
    };
  });
}

export const PROMPTS: Prompt[] = (['thing', 'person', 'place', 'story'] as Cat[]).flatMap(parse);
export const promptById = (id: string) => PROMPTS.find((p) => p.id === id);

export const BOT_NAMES = ['Mumbles', 'Thesaurus Rex', 'Uhh Pat', 'Wordsworth', 'Gabby', 'Half Clue', 'Hint Hint', 'Tip-of-Tongue', 'Vague Vic', 'Synonym Sal'];
