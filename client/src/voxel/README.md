# Blockhollow

Original single-player browser voxel survival game at `/blockhollow/`, also available in the arcade hub.

WASD moves, mouse looks, Space jumps/swims, Left Control sprints, and Left Shift crouches. Crouching raises an equipped shield. Hold left click to mine; click to attack. Right click uses/places; hold to eat, draw a bow or block. E opens inventory, F swaps hands, Q drops an item, and 1–9/wheel selects the hotbar. Escape closes a container or opens the pause menu. Creative: double-tap Space to toggle flight; Space/Shift ascend/descend. F3 shows coordinates, biome and performance information.

Start with logs, planks, sticks, a crafting table and tools. Craft armor and a shield, smelt resources, and prepare for the Nether and End. See [PROGRESSION.md](PROGRESSION.md) for the route through portals, fortresses, Eyes of Ender, strongholds and the dragon fight, plus the implemented biome/structure list and remaining differences. [EQUIPMENT.md](EQUIPMENT.md) covers armor, shields, bows and equipment.

Options control view distance, shaders, shadows, clouds, brightness and sound. Rendering uses WebGL shaders, ambient occlusion, shadows and reflections; it does not use hardware ray tracing. All textures, skins and sounds are original assets.

Multiple named worlds autosave to IndexedDB. New worlds use the expanded 64-biome vocabulary and three dimensions. Older saves retain their original Overworld terrain. Dimension edits, container contents, mobs, drops, inventory, armor and dragon progress persist across travel and saves. Use a new world to explore the complete expanded Overworld.

Validation: `node --import tsx tools/blockhollow-test.ts`, `node --import tsx tools/bh-chest-test.ts`, `node --import tsx tools/bh-equipment-test.ts`, `node --import tsx tools/bh-dimensions-test.ts`, and `npm run build`. Browser scenarios are documented in [PROGRESSION.md](PROGRESSION.md).
