# Fishing

Reference: **Minecraft Java Edition 1.21.4**. Java and Bedrock have different fishing loot. This implementation targets the Java tables and server-tick rules below; it does not claim identical random seeds, network timing, or Minecraft's renderer/physics engine.

Right click with a fishing rod to cast; right click again while the bobber dips to reel in the catch. Holding right click does not repeatedly cast/reel. Main hand and offhand rods work. Craft a rod with three diagonal sticks and two strings on the right. Rods have 64 durability and can be enchanted/repaired through the existing systems.

## Loot reference

These are **weights within each category**, not percentages of all catches. Each catch rolls one category, then one entry. Luck changes category weights using `max(0, floor(weight + quality × luck))`; closed water removes treasure and renormalizes the remaining weights.

| Category | Base weight | Quality per Luck of the Sea level |
| --- | ---: | ---: |
| Junk | 10 | -2 |
| Treasure | 5 | +2 |
| Fish | 85 | -1 |

| Fish | Weight |
| --- | ---: |
| Raw cod | 60 |
| Raw salmon | 25 |
| Tropical fish | 2 |
| Pufferfish | 13 |

| Junk | Weight | Special rule |
| --- | ---: | --- |
| Lily pad | 17 | |
| Leather boots | 10 | 0–90% remaining durability |
| Leather | 10 | |
| Bone | 10 | |
| Water bottle | 10 | Java's potion with water contents; stored as `water_bottle` |
| String | 5 | |
| Fishing rod | 2 | 0–90% remaining durability |
| Bowl | 10 | |
| Stick | 5 | |
| Ink sac | 1 | Exactly 10 items |
| Tripwire hook | 10 | |
| Rotten flesh | 10 | |
| Bamboo | 10 | Jungle, Sparse Jungle or Bamboo Jungle only |

Treasure entries have equal weight 1: name tag, saddle, enchanted bow, enchanted fishing rod, enchanted book, nautilus shell. Bows and rods have 0–25% remaining durability and a level-30 enchantment roll. Books also use a level-30 roll. The allowed enchantment set is `#minecraft:on_random_loot`: non-treasure enchantments plus Binding, Vanishing, Frost Walker and Mending. Soul Speed, Swift Sneak and Wind Burst are excluded. Generated gear and books retain their enchantments/damage through pickup, stacking, saves, the anvil and grindstone.

## Mechanics

- Casting launches a colliding projectile, with a red/white bobber and a curved line. It can hook living mobs and dropped items.
- Wait: random 100–600 ticks, minus 100 ticks per Lure level. Nonpositive rolls retry; Lure does not change loot probabilities or the bite window.
- Approach: random 20–80 ticks, with an approaching wake and bubbles. A bite plays a splash sound, emits particles, and pulls the bobber under.
- Bite: 20–40 ticks to reel in. Missing it resets the wait. These timers run at 20 Hz, not frame rate.
- Exposed rain gives a 25% chance of an extra timer step; lack of sky access gives a 50% chance of skipping a step. These modifiers affect wait/approach, not the bite window.
- Open water: four 5×5 layers from one below the bobber to two above it. Each layer must be uniformly air/lily pads or source water with an empty collision shape. Water cannot appear above an air layer. Eligibility is tracked throughout approach/bite; a blocked layer invalidates treasure for that bite even if subsequently cleared. Kelp/seagrass are water, flowing water is not a source.
- Successful reeling launches the item toward the player and creates 1–6 XP at the player. Full inventory leaves the catch in the world.
- Rod damage: loot 1; grounded retrieval 2; hooked item 3; hooked mob 5; empty cast/reel 0. Unbreaking, Mending, creative exemption and breaking use the existing durability/XP systems.
- The cast is discarded when the player dies, leaves the dimension, no longer holds a rod in either hand, leaves loaded terrain, or exceeds 32 blocks from the hook. A grounded hook expires after 1,200 ticks. Hooks are temporary and are not saved.
- Swimming hides both held items. Attacking/mining/using immediately restores the held item, including the first frame of a swing, and suppresses the swim arms while the action plays.

## Sources and validation

Game-data exports (the same files are pinned under `tools/fixtures/fishing-1.21.4`):

- [Root categories and open-water predicate](https://raw.githubusercontent.com/misode/mcmeta/1.21.4-data/data/minecraft/loot_table/gameplay/fishing.json)
- [Fish](https://raw.githubusercontent.com/misode/mcmeta/1.21.4-data/data/minecraft/loot_table/gameplay/fishing/fish.json)
- [Junk](https://raw.githubusercontent.com/misode/mcmeta/1.21.4-data/data/minecraft/loot_table/gameplay/fishing/junk.json)
- [Treasure](https://raw.githubusercontent.com/misode/mcmeta/1.21.4-data/data/minecraft/loot_table/gameplay/fishing/treasure.json)
- [Allowed loot enchantments](https://raw.githubusercontent.com/misode/mcmeta/1.21.4-data/data/minecraft/tags/enchantment/on_random_loot.json)
- [Extracted Java FishingHook implementation: timers, open-water scan, retrieval and wear](https://raw.githubusercontent.com/mahtomedi/minecraft/main/src/main/java/net/minecraft/world/entity/projectile/FishingHook.java)

Checks:

- `node --import tsx tools/bh-fishing-test.ts`: compares every loot entry and property with vanilla fixtures; checks weight boundaries, all drops, 25,000 seeded catches, enchantment exclusions/compatibility, open water, sky, weather, Lure, bite expiry and crafting.
- `PORT=5200 SCRIPT=bh-scn-fishing.mjs node tools/bh-shots.mjs 'r=2'`: real projectile landing, a complete natural bite cycle, catches, XP, rod wear/breakage, offhand, entity pulls, cancellation, and swim item visibility.
