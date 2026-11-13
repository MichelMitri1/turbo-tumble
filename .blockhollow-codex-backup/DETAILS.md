# Gameplay detail pass — implementation and research

This is a researched implementation pass in an original browser voxel game. It does **not** reproduce all of Minecraft, nor claim Java/Bedrock parity. Rules below describe what this code actually does.

## Research used

- [Mojang's biome overview](https://learn.microsoft.com/en-us/minecraft/creator/documents/biomes/biomeoverview?view=minecraft-bedrock-stable): climate, surface composition, terrain, decorative features, and entity associations are separate concerns. The new generator uses temperature, moisture, continental noise, ridges and river noise rather than a single biome threshold.
- [Desert](https://www.minecraft.net/en-us/article/desert), [Savanna](https://www.minecraft.net/en-us/article/around-block--savanna), [Swamp](https://www.minecraft.net/en-us/article/around-block--swamp), [Snowy taiga](https://www.minecraft.net/en-us/article/snowy-taiga), and [Badlands](https://www.minecraft.net/tr-tr/article/around-block--badlands): references for sand/cactus, dry savannas and broad canopies, wetland plants and clay, conifers/cold climates, and layered red terrain. These are simplified here; associated Minecraft structures and creatures are not all implemented.
- [Sand](https://www.minecraft.net/en-us/article/block-week-sand): gravity-sensitive blocks.
- [Mojang critical-hit issue](https://bugs.mojang.com/browse/MC/issues/MC-211708): falling strikes and special-hit particles. The game implements its own testable falling/charge/sprint/water/flying rules, not a complete combat port.
- [Microsoft PBR overview](https://learn.microsoft.com/en-us/minecraft/creator/documents/vibrantvisuals/pbroverview?view=minecraft-bedrock-stable), [Three.js standard materials](https://threejs.org/docs/pages/MeshStandardMaterial.html), [WebGL renderer](https://threejs.org/docs/pages/WebGLRenderer.html): physically based surface maps and rendering constraints. PBR maps do not themselves enable hardware ray tracing.

## Implemented

| Area | Details |
| --- | --- |
| Mining | Ten progressive pixel crack overlays on the block; reset on release, target/tool change, menus and completion; hit debris and break bursts; material-sensitive footsteps/taps; axes and shovels speed matching materials; airborne/underwater mining penalty; pickaxe harvest tiers; tools wear out and show durability bars. |
| Combat | Attack charge meter; reduced damage for early repeated hits; 1.5× fully charged falling criticals, excluding grounded, ascending, swimming, flying and sprinting states; critical particles/sound; sprint knockback; hit flash; attack swing; damage immunity interval. |
| Movement | Sprint FOV transition and hunger gate; C to sneak slowly with edge protection and lowered camera; distance-based fall damage; water cushions falls; swimming; breath depletion/refill, drowning and underwater tint; cactus contact damage and suffocation. |
| Food | Hold right click to eat; eating takes time and slows movement; switching items/releasing cancels; saturation and exhaustion precede visible hunger loss; sprinting, jumping, mining, combat and healing spend energy; walking/standing do not drain food. |
| Biomes | 13 regions: meadow, forest, birch forest, taiga, snowfields, desert, savanna, swamp, badlands, mountains, ocean, river, beach. Four trunk types and canopy profiles; region-specific foliage/water tint; cacti, dead bushes, flowers, tall grass, reeds, lily pads; sandstone, clay, red sand, layered terracotta, ice and exposed peaks. |
| Weather | Seed/time-based weather cycle; rain or snow according to climate; no precipitation in desert/savanna/badlands; cloudier lighting; precipitation checks overhead cover. Fast quality disables precipitation particles. |
| Block behaviour | Edited unsupported sand/red sand/gravel fall with bounded work per update; unsupported plants disappear; harvested ice becomes water; glass breaks without a drop; nearby unsupported leaves decay after logging; planted saplings grow where there is overhead clearance. |
| Farming | Grass can yield seeds; hoe dirt/grass; plant wheat on farmland; nearby water and open sky are required; wheat matures over about 90 seconds of active simulation; harvest wheat/seeds and craft bread. |
| Stations | Nearby workbench gates advanced recipes; timed furnace jobs consume input and coal and produce collectable output; one coal processes a batch of up to eight; chest deposit/withdraw; beds set spawn and skip night unless hostiles are nearby. |
| Creatures | Sheep/pig/cow appearance variants and hostile walkers; animals panic/flee after hits and follow held wheat; knockback respects terrain; sheep drop wool for beds; active hostile walkers burn in exposed daylight. |
| Drops and saves | Rotating physical drops with pickup delay and attraction; five-minute despawn; bounded population. Save/restore inventory, durability, saturation, exhaustion, chest/furnace state, growth timers, spawn, day, remaining creatures and dropped items. Old saves without a generator version retain the original terrain generator. |
| Graphics | Procedural color, normal, roughness and emissive atlases; PBR lighting; voxel-corner ambient occlusion; filtered directional shadows; prefiltered sky reflections; four nearby glowstone lights; fast/balanced/rich quality selector. No hardware ray tracing or world-reflected ray/path tracing. |
| Performance | Cached terrain columns and ground heights; bounded chunk work and unloading; DDA voxel targeting instead of tiny-step ray sampling; face culling; shared texture atlases; cached crack stages; 256 pooled instanced debris particles; capped drops/lights/weather; quality-dependent view radius, DPR, normals and shadows. Chunk meshing remains synchronous, so a single expensive chunk can exceed its scheduling budget. |

## Deliberate simplifications / still missing

- No Nether/End, bosses, structures/villages, redstone, pistons, portals, enchanting, armor, bows, boats, minecarts, multiplayer, or full block/item/recipe catalog.
- No full fluid simulation, lava/fire spread, block-light flood fill, voxel skylight propagation, dynamic world reflections or hardware ray tracing.
- Terrain remains 64 blocks tall; ores, caves and climate use a compact original generator. Cold coastline freezing, river transitions and swamp placement are simplified.
- Only four creature kinds; no breeding, complex navigation, complete biome spawning tables, or ongoing spawn/despawn ecology. Persisted creatures do not respawn when every creature has been killed.
- Bed and workstations currently use full-block shapes; no directional block state, slab/stair collision, doors, or chest-lid animations.
- Inventory uses quantities by item type, not Minecraft's stack/slot/cursor system. Multiple same-type tools use the active tool's durability until it breaks; used tools cannot be deposited into chests.
- Furnace timing/fuel is a simplified batch model. Crop growth is accelerated and requires open sky; no growth stages between young and ripe, farmland moisture decay or trampling.
- Leaf support and decay are a bounded approximation. Falling sand is a block update, not a moving entity.
- Textures and synthesized sounds are original procedural assets, not Minecraft asset files.

## Validation

`node --import tsx tools/blockhollow-test.ts` verifies deterministic generation, chunk boundaries, persistence, bedrock/height limits, ray placement, meshing, all 13 biome classifications, combat critical exclusions, charge scaling, fall damage, hunger/saturation, falling sand, crop hydration and legacy generation.

Browser checks verified progressive cracks/reset, axe durability, physical drop/pickup, a real descending jump critical, furnace fuel/input/output and save/reload, and quality selection. Production validation: `npm run build`.
