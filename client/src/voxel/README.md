# Blockhollow

Original browser voxel survival game (singleplayer, plus Realms multiplayer) at `/blockhollow/`, also available in the arcade hub.

Minecraft comparison: [researched feature-gap checklist](parity/README.md), audited against Java Edition 26.3 on 14 November 2026. It separates missing mechanics, partial implementations and catalog-only entries, with complete block/item registry differences.

WASD moves, mouse looks, Space jumps/swims, Left Control sprints (or swims in water at least one block deep), and Left Shift crouches. While swimming, look up/down to steer, Space rises, and Shift dives. Crouching raises an equipped shield. Hold left click to mine; click to attack. Right click uses/places; hold to eat, draw a bow or block. E opens inventory, F swaps hands, Q drops an item, and 1–9/wheel selects the hotbar. Escape closes a container or opens the pause menu. Creative: double-tap Space to toggle flight; Space/Shift ascend/descend. F3 shows coordinates, biome and performance information.

Start with logs, planks, sticks, a crafting table and tools. Craft armor and a shield, smelt resources, and prepare for the Nether and End. See [PROGRESSION.md](PROGRESSION.md) for the route through portals, fortresses, Eyes of Ender, strongholds and the dragon fight, plus the implemented biome/structure list and remaining differences. [EQUIPMENT.md](EQUIPMENT.md) covers armor, shields, bows and equipment.

The Escape menu includes **Return to Last Death** (including its dimension) and **Teleport to Spawn Point**. Spawn travel uses your last set bed location, even if the bed was removed, or world spawn if none was set. Both locations persist in saves; teleporting keeps your current inventory, health, hunger and XP.

Options control view distance, shaders, shadows, clouds, brightness and sound. Rendering uses WebGL shaders, ambient occlusion, shadows and reflections; it does not use hardware ray tracing. All textures, skins and sounds are original assets.

Multiple named worlds autosave to IndexedDB. New worlds use the expanded 64-biome vocabulary and three dimensions. Older saves retain their original Overworld terrain. Dimension edits, container contents, mobs, drops, inventory, armor and dragon progress persist across travel and saves. Use a new world to explore the complete expanded Overworld.

Validation: `node --import tsx tools/blockhollow-test.ts`, `node --import tsx tools/bh-chest-test.ts`, `node --import tsx tools/bh-equipment-test.ts`, `node --import tsx tools/bh-dimensions-test.ts`, and `npm run build`. Browser scenarios are documented in [PROGRESSION.md](PROGRESSION.md).

Fishing: craft a rod from three sticks and two strings. Right click to cast, wait for the splash and bobber dip, then right click to reel in. See [FISHING.md](FISHING.md) for Java 1.21.4 loot tables, mechanics and checks.

Animals and villagers: breed, tame, ride and trade. See [ANIMALS.md](ANIMALS.md) for the full list of mobs, villager professions and trades, and how they differ from Java.

Realms (multiplayer): worlds kept on the game server, shared by a 6-letter code, online through the live site or over LAN with `npm run lan`. See [MULTIPLAYER.md](MULTIPLAYER.md).
