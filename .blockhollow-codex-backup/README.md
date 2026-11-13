# Blockhollow

Original single-player voxel survival game at `/blockhollow/`, also listed in the arcade hub. See [DETAILS.md](DETAILS.md) for researched behaviours, the implemented feature matrix, limitations and sources.

WASD moves; mouse looks; Space jumps/swims; Shift sprints; C sneaks safely along edges; hold left click to mine; left click attacks; right click places/uses; hold right click to eat; E opens inventory; 1–9/wheel selects a slot; Escape pauses. Creative: F toggles flight, Space rises, Q descends.

Start with logs, craft planks, sticks, a workbench and tools. Place a workbench nearby for advanced recipes. Furnace jobs take time and fuel. Hoe dirt beside water, plant seeds, harvest wheat and craft bread. Chests store supplies; beds set respawn and skip the night when safe.

Graphics quality is under Pause → Graphics & performance. Balanced uses PBR surface maps, shadows and ambient occlusion; Fast reduces view distance and effects. This is WebGL rasterized rendering, not hardware ray tracing.

One world is autosaved in localStorage (`blockhollow-world-v1`). Download/import through the menus. Creating/importing a world replaces the local slot. Existing saves keep generator version 1; new worlds use the expanded biome generator. Saves now preserve tool wear, stations, growth, spawn, creatures and dropped items.

Checks: `node --import tsx tools/blockhollow-test.ts` and `npm run build`.
