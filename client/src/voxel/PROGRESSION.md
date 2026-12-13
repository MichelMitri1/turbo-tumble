# Dimensions and progression

New worlds use the expanded generator. Existing saves retain their original Overworld terrain; their Nether and End use the new generator. Start a new world to explore the complete new Overworld generation.

## Playing through the dragon fight

1. Gather wood, stone, food, iron and diamonds. Craft armor, a shield, a bow and arrows. Mine obsidian with a diamond pickaxe, or cast it with water and lava.
2. Build an upright obsidian frame with an opening at least two blocks wide and three blocks tall. Corners are optional. Use flint and steel inside it. Stand in the portal for four seconds in Survival. Creative travel is immediate. Destination portals have a cooldown to prevent bouncing between dimensions.
3. Explore the Nether for a fortress. Its bridges contain chest loot, soul-sand wart gardens and active Blaze spawners. Defeat Blazes for rods; craft each rod into two powder. Endermen always drop one pearl. Warped forests are another source of Endermen. Nether travel scales horizontal coordinates by eight.
4. Craft an Eye of Ender from a pearl and Blaze Powder. Use it in the Overworld to send a particle trail toward the nearest stronghold. It normally drops ahead to recover, with a chance of breaking. Near the target it indicates that the stronghold is below.
5. Find the stronghold's portal room and insert Eyes in its twelve inward-facing frames. Some frames generate with Eyes already inserted. A complete ring opens the portal.
6. Enter the End from its obsidian arrival platform. Destroy the ten crystals on the obsidian pillars, including the two caged crystals. They heal the dragon until broken. Arrows and mining can destroy them; their explosions are dangerous nearby.
7. Fight the dragon during its circling, diving and perching phases. Its boss bar tracks health. It can damage nearby players and shoot purple projectiles. The healing beam points to a surviving crystal.
8. Defeating it opens the central return portal, places a dragon egg, and opens an outer-island gateway. Throw a pearl at the gateway to explore the outer islands and their End cities and ships. The return gateway leads back to the central island. The central portal returns to your Overworld bed or world spawn.

Beds explode in the Nether and End. Water placed from a bucket evaporates in the Nether. Soulsand slows walking, cobwebs impede movement, and packed/blue ice retain momentum. Fire, soul fire, lava and magma are hazardous; crouching protects against magma contact.

## Generation

There are 64 biome entries, all covered by reachability checks: 51 Overworld surface regions, three cave regions, five Nether regions and five End regions. Terrain height is 128 blocks. This is an original climate/terrain implementation, not Minecraft's seed generator.

Overworld regions include oceans of different temperatures/depths, frozen coasts/rivers, jungle variants and bamboo, savanna plateaus, badland variants, swamps and mangroves, old-growth conifers/birch, dark forests, pale gardens, cherry groves, meadows, windswept hills and snowy peaks. Underground regions add lush vegetation, dripstone and sculk. The Nether contains wastes, soul-sand valleys, crimson/warped forests and basalt deltas. The End contains the central island, void gap, small islands, highlands, midlands and barrens.

The structure registry contains 22 types:

- Overworld: villages, witch huts, desert pyramids, jungle temples, woodland mansions, dungeons, mineshafts, strongholds, pillager outposts, igloos, ruined portals, shipwrecks, ocean ruins, buried treasure, ocean monuments and ancient cities.
- Nether: fortresses, bastion remnants and fossils.
- End: cities/ships, the ten-pillar arena and the exit fountain.

Structures use seeded placement, rotations, foundations, original templates and loot tables. Neighboring chunks clip the same deterministic structure. Generated loot is initialized once and does not refill after looting, breaking or traveling. Spawners activate near players, respect light thresholds, use delays and cap nearby populations. Desert pyramid pressure plates power the TNT under the floor (see plates.ts). Villagers and several structure guards have original models and basic behaviors.

Each dimension preserves its edits, chest/furnace contents, initialized structures, living mobs and dropped items across travel and save/reload. Inventory, equipment and tool wear travel with the player. Dragon health, destroyed crystals, portal links and victory persist. Worker replies carry a world epoch so old dimension data cannot enter the new world.

## Scope and differences

This is a playable original browser survival implementation. It is **not** a 1:1 Minecraft port. Textures, skins, models, sounds, structure templates, climate noise, spawn rates, loot weights and boss movement are original or simplified. The catalog contains more registered blocks/items than fully implemented systems.

Villager trading/professions, raids, complete mob-specific AI, Warden behavior, potion brewing, enchanting, general redstone circuits, dispenser wiring, minecarts, usable Elytra flight, dragon respawning/credits and the full modern Minecraft biome/structure/mob catalog remain unfinished. End cities can contain Elytra as collectible loot; they do not yet grant gliding. Nether spawners and pearl/powder progression are functional. Jungle temple dispensers are placed architectural blocks; they are not a complete tripwire circuit. Player-built spawner blocks do not yet have a creature-selection UI. Mob animation phases other than dragon health/victory are not serialized. Fire damages players but does not spread through the world.

The existing WebGL shader pipeline is preserved, with dimension-specific sky/fog and animated portal/fire tiles. It does not perform hardware ray tracing. Meshing remains on the main thread; terrain generation uses workers. Shared geometry/skins, bounded spawn counts, chunk unloading and stale-worker rejection limit resource growth.

## Research references

- [Minecraft biome overview](https://help.minecraft.net/hc/en-us/articles/360046470431-Minecraft-Types-of-Biomes) — biome families and dimension distinction.
- [Mojang biome design documentation](https://learn.microsoft.com/en-us/minecraft/creator/documents/biomes/biomeoverview?view=minecraft-bedrock-stable) — climate, terrain, features and entity associations.
- [Nether Wastes](https://www.minecraft.net/en-us/article/around-block--nether-wastes) — Nether terrain and exploration reference.
- [Minecraft's desert](https://www.minecraft.net/en-us/article/desert), [savanna](https://www.minecraft.net/en-us/article/around-block--savanna), [swamp](https://www.minecraft.net/en-us/article/around-block--swamp), [snowy taiga](https://www.minecraft.net/en-us/article/snowy-taiga) — characteristic materials and vegetation.

These references guided the implementation; they do not establish exact game parity.

## Checks

- `node --import tsx tools/bh-dimensions-test.ts`: 64-biome reachability, deterministic generation, legacy terrain identity, structure builders, stronghold targets, all ten crystals, loot tables, Eye crafting and portal validation.
- `SCRIPT=bh-scn-dimensions.mjs node tools/bh-shots.mjs 'auto=1&r=2'`: actual portal travel, inventory/edit preservation, generated fortress/Blaze spawner, stronghold activation/loot, crystal healing, dragon defeat, gateway, save/reload and bounded model atlas.
- Existing core, chest and equipment checks; browser equipment/skin regressions; `npm run build`.
