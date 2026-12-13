# Animals, villagers and trading

This covers the passive and neutral mobs, breeding, taming, riding and villager trading. The numbers follow Java Edition. Creatures that exist only in Minecraft are left out: iron golem, warden, allay, ghast, mooshroom, glow squid, hoglin, strider, sniffer, phantom, vex, ravager, breeze, endermite, bogged and piglin brute.

## Files

| File | Contents |
|---|---|
| `animals.ts` | Pure data and rules, with no Three.js. It has 31 kinds and their stats, breeding foods, taming odds, horse genetics, colour variants, Java villager trade tables for 13 professions × 5 levels, demand pricing, wandering-trader pools and biome spawn weights. |
| `creatures.ts` | Behaviour: `brain()` (flee, follow, tempt, hunt, mate), `tickExtras()` (growth, eggs, grazing, villager jobs and restocks, leads), riding, interactions, death drops, and save/load. It imports only types from `entities.ts`. The Mob constructor comes in through `setMobFactory`. |
| `render/models-animals.ts` | Box models. Variants are keyed `kind.variant`, e.g. `villager.librarian` or `sheep.blue`. |
| `items-animals.ts`, `sprites-animals.ts` | New items, recipes and their icons. |
| `ui/screens.ts` (`trade`) | Merchant screen. Clicking an offer fills the payment slots from the inventory. Shift-clicking the output repeats the trade until payment runs out. |

## Kinds

- **Land:** rabbit, wolf, cat, ocelot, fox, horse, donkey, mule, llama, trader llama, polar bear, panda, goat, camel, armadillo.
- **Flying:** parrot, bat, bee.
- **Water:** squid, dolphin, turtle, axolotl, frog, tadpole, pufferfish, tropical fish.
- **Hostile variants:** husk, stray, zombie villager, slime.
- **Wandering trader.**

## Mechanics

- **Breeding**
  - Feeding an animal its breeding food puts it in love mode for 600 ticks; the breeding cooldown is 6000 ticks.
  - Babies take 24000 ticks to grow up. Feeding a baby speeds its growth by 10%.
  - Breeding gives 1–7 XP.
  - Horse × donkey makes a mule, and mules can't breed.
  - Turtles have 1–4 babies; frogs have 2–5 tadpoles.
- **Sheep:** natural colours use Java's odds, and lamb colours follow the dye-mixing table. Shears give 1–3 wool. Eating grass regrows wool.
- **Taming**
  - Wolves take bones, cats take raw fish, and parrots take seeds.
  - Ocelots gain trust instead of being tamed.
  - Tamed pets sit or stand when clicked, follow the player and teleport to them beyond 12 blocks.
  - Wolves attack whatever the player hits.
- **Horses, donkeys, mules, llamas and camels**
  - You tame them by riding until their temper runs out.
  - Horse stats are rolled as in Java, and foals average both parents with a fresh roll.
  - Saddles and horse armor work. Holding Space charges a jump; on a camel it charges a dash.
  - Pigs are steered with a carrot on a stick.
- **Boats** (`boats.ts`, a Mob of kind `boat` whose variant is the wood, so it saves and syncs like a mount)
  - Five planks in a U make one, in any of 9 woods. Right-click water (or the top of a block) to place it facing where you look; right-click it to get in, Shift to get out.
  - W paddles (8 m/s on water), S backs off, A/D turn and the camera turns with the boat. Momentum is Java's: 0.9 afloat or in the air, and on land the block's slipperiness, so on packed or blue ice it goes much faster.
  - About five quick punches (or one strong hit, or any hit in creative) break it into the boat item. Falling more than 3 blocks onto land wrecks it into 3 planks and 2 sticks; lava burns it.
  - Test: `SCRIPT=bh-scn-boats.mjs node tools/bh-shots.mjs 'auto=1&r=2'`.
- **Leads:** you can leash a mob and tie it to a fence. The lead snaps beyond 10 blocks.
- **Villagers**
  - A villager claims a free workstation within 8 blocks.
  - Villagers level up through Novice, Apprentice, Journeyman, Expert and Master at 10, 70, 150 and 250 XP.
  - Each level unlocks 2 offers.
  - Villagers restock at their job site twice a day.
  - Demand raises prices.
  - Librarians sell enchanted books, with prices doubled for treasure enchantments.
  - Nitwits and babies shake their heads instead of trading.
- **Wandering trader:** has a spawn chance of 25%, then 50%, then 75%. Two trader llamas follow it, and it leaves after 48000 ticks.
- **Hostile variants and slimes**
  - 80% of desert zombies spawn as husks, and 80% of skeletons in snowy areas under open sky spawn as strays.
  - 5% of zombies spawn as zombie villagers.
  - Villagers killed by zombies have a 50% chance to turn into zombie villagers.
  - Slimes spawn in swamps at night and in slime chunks, and split when they die.
- **Other behaviours**
  - Creepers flee cats and ocelots, and skeletons flee wolves.
  - Foxes sleep during the day, and armadillos roll up when threatened.
  - Goats ram, and drop a horn when they ram a hard block.
  - Bees sting once and then die.
  - Axolotls and dolphins dry out on land.
  - A water bucket scoops up fish, axolotls and tadpoles.
  - Chickens lay eggs every 6000–12000 ticks.
- **Villages:** every house gets its workstation, and some get a cat; desert villages get a camel.

## Decorations and campfires

`decor.ts` (logic) and `render/decor-art.ts` (art atlas and geometry) hold paintings, item frames and banners. Like Java's hanging entities, they are entities rather than blocks, and they are saved per dimension as `decor`.

- **Paintings**
  - There are 46 original procedural pictures in Java's placeable sizes, from 1×1 up to 4×4.
  - Placing one picks at random among the largest pictures that fit the wall.
  - Even sizes are centred half a block to the viewer's right and up, as in Java.
- **Item frames**
  - They go on any face. Right-click puts one item in; clicking again turns it 45°.
  - Punching first takes the item out, then breaks the frame.
- **Banners:** they come in 16 colours (6 matching wool and a stick). They stand on the floor in 16 rotations or hang on walls, and sway with Java's formula.
- **Support:** everything pops off and drops when its supporting block goes, whether broken or blown up.
- **Campfire**
  - It's a block (appended last) with light 15, rising smoke (taller over a hay bale) and fire, and it deals 1 damage to anyone standing in it.
  - It drops 2 charcoal, or itself with Silk Touch.
  - Right-click with raw meat, fish or potato cooks up to 4 items, each taking 600 ticks. When the fire is out, progress slips back.
  - A shovel or water bucket puts it out; flint and steel relights it.
- **Mob buckets:** buckets keep the creature's variant, age, health and name (`Stack.mob`), and the tooltip shows a tropical fish's or axolotl's variant.

## Differences from Java

- There are no turtle egg, frogspawn or bee nest blocks. Turtle babies and tadpoles spawn directly, and bees wander between flowers.
- Donkeys and llamas can't carry chests.
- Villagers don't breed or use beds.
- Arrows don't break paintings or item frames; explosions and losing their support do.
- Banners come in 16 colours but there is no loom, so they can't have patterns.
- Campfires are put out with a shovel or water bucket but are never waterlogged, and there is no soul campfire.
- Banners break with a single punch, where Java takes a moment like a block.

## Tests

- **Headless:** `node --import tsx tools/bh-animals-test.ts`
- **Browser:** `SCRIPT=bh-scn-animals.mjs node tools/bh-shots.mjs 'auto=1&r=2'`. It needs the dev server on port 5199.
- **Decorations browser test:** `SCRIPT=bh-scn-decor.mjs ...` covers paintings, item frames, banners, the campfire, the support check, save/restore and fish buckets.
  - It covers breeding, dyeing, shearing, milking, wolf taming and sitting, horse mounting, taming, saddling and riding, the cod bucket, and a villager taking a job and trading.
  - It also takes gallery screenshots of every kind.
- Set `mob.frozen = true` to stop a mob's AI in screenshots.
