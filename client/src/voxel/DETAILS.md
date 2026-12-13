# Gameplay detail pass

Current dimension, biome, structure and boss behavior is documented in [PROGRESSION.md](PROGRESSION.md). Equipment details are in [EQUIPMENT.md](EQUIPMENT.md). This is an original browser voxel game; it does not claim complete Java or Bedrock parity.

## Core behavior

| Area | Implementation |
| --- | --- |
| Mining | Ten progressive crack overlays; reset on target/tool changes and menus; material-specific tool speeds and harvest tiers; air/water penalties; tool wear; block debris and physical drops. |
| Combat | Charge meter, reduced rapid-hit damage, falling criticals, sprint knockback, damage immunity, armor/toughness, directional shields and bow projectiles. |
| Movement | Sprint/hunger gate, crouch edge protection and camera lowering, collision against slabs/stairs/doors/fences, swimming, ladders, fall damage, slippery ice, soulsand and cobweb slowing. |
| Survival | Timed eating, saturation/exhaustion/hunger, healing/starvation, breath and drowning, cactus/fire/lava/magma hazards, suffocation and void damage. |
| World | 128-block height, deterministic chunk generation, worker pool, separate sky/block light flood fill, block edits and flowing fluids. Unsupported gravity blocks become falling entities. Leaf decay and tree growth are bounded approximations. |
| Inventory | Slot/cursor stacks, crafting grids and recipe book, timed furnaces, paired chests with 54 shared slots, equipment slots and offhand. Opening menus releases the cursor; closing returns to mouse look. |
| Recipe book | Green book button in the inventory and crafting table (ui/recipe-book.ts): every crafting and smelting recipe in tabs (all, building, tools & combat, food & misc, smelting), search, and a "Can make" filter for what your inventory covers. Makeable recipes come first; red ones show what's missing or that they need a crafting table. Click one to see its pattern (multi-item ingredients cycle) and, if you can make it, fill the grid; shift-click fills a full stack. Enchanted, damaged or renamed items are never used. Test: tools/bh-scn-book.mjs. |
| Environment | Overworld day/night, weather, climate-dependent precipitation and tints; Nether and End sky/fog; animated fire/portals; sun and moon respect terrain occlusion. |
| Performance | Bounded generation/lighting work, chunk unloading, DDA targeting, face culling, shared geometry and texture atlases, pooled particles, population caps and stale-worker rejection. Chunk meshing remains synchronous. |

## Research

- [Mojang biome overview](https://learn.microsoft.com/en-us/minecraft/creator/documents/biomes/biomeoverview?view=minecraft-bedrock-stable) — climate, terrain, vegetation and spawn associations.
- [Minecraft sand](https://www.minecraft.net/en-us/article/block-week-sand) — gravity-sensitive materials.
- [Mojang critical-hit issue](https://bugs.mojang.com/browse/MC/issues/MC-211708) — falling strike reference. Combat here uses its own tested rules.
- [Microsoft PBR overview](https://learn.microsoft.com/en-us/minecraft/creator/documents/vibrantvisuals/pbroverview?view=minecraft-bedrock-stable), [Three.js WebGL renderer](https://threejs.org/docs/pages/WebGLRenderer.html) — material maps and raster rendering constraints.

See the progression document for current validation commands and explicit unfinished systems. Its scope notes supersede the older handoff's feature claims.
