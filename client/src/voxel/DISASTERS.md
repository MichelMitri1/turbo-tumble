# Natural disasters

A disaster hits every 30 seconds (each lasts about 20–27 s). The schedule comes only from the world seed and the clock (`weather.ts`), so everyone in a realm gets the same disaster at the same moment. Every event ends before the next 30-second slot starts, but what it did stays: nothing is rebuilt or drained afterwards (fires do burn out, and lava from a volcano sets as rock), and the same kind never comes twice in a row. Each kind has an on/off switch in **Options → Weather & Gameplay**, and the pick is made only among the ones that are on (as they'd be where you stand: a storm front counts as a sandstorm in the desert), so turning some off doesn't leave gaps. With only one on, it can repeat. Players in a realm with different switches can get different disasters in the same slot.

What you get depends on where you stand: a storm front is a sandstorm in dry biomes, a blizzard in cold ones and a hurricane elsewhere. Meteor showers, blood moons and auroras are only scheduled when the whole event falls at night, and heatwaves and eclipses only by day.

| Disaster | What happens |
|---|---|
| Sandstorm / hurricane / blizzard | Wind that throws you about in the open, and 1 damage every 3–4.5 s from debris, sand or cold. A hurricane wheels a huge spiral of cloud across the sky, picks you (and mobs) up in gusts, tears roofs, walls and trees apart and flings the pieces down the wind, smashes glass and calls down real lightning. |
| Hailstorm | 2 damage every 1.25 s, or 1 every 2 s with a helmet. It smashes glass, leaves, plants and crops. |
| Fog bank | Thick fog, and at night up to twice as many monsters. |
| Earthquake | Violent shaking that knocks you about. Trees and buildings topple (the blocks fall), fissures 10–22 blocks long and up to 11 deep split the ground, and falling rubble hurts. |
| Meteor shower | Meteorites streak down within 70 blocks and blow out craters (power 3.5–6) of magma and obsidian, hurling rock and setting fires. |
| **Tornado** | A funnel 24 blocks wide crosses 140 blocks, right over where you stood. Within 26 blocks it plucks you off your feet; at the funnel it whirls you up about 75 blocks (to near the top of the world) and flings you out. Debris does 2 damage every half second. It rips up trees, plants, buildings (not stone or containers) and the topsoil at its core, and hurls the blocks far away. |
| **Volcano** | A cone up to 44 blocks tall and 68 across bursts out of the ground 50–62 blocks away. Lava bombs rain down for 100 blocks around, 40% of them on where you stood: each one explodes, throws rock, can leave a pool of lava and sets fires. Ten rivers of lava run down the flanks and out over the land. At the end the lava sets as basalt, blackstone and magma; the mountain stays. |
| **Tsunami** | Near the sea, a solid, churning wall of water up to 40 blocks high and 280 wide rolls in off the sea and 60 blocks inland, too wide to outrun sideways. It smashes trees, plants and wooden buildings and hurls the wreckage ahead. If it catches you it slams you (7 damage), swallows you and carries you along inside it (1 damage every half second, and you can drown). The low ground it leaves stays flooded. |
| **Flash flood** | Inland, water rises up to 8 blocks over the lowest third of the ground, with a current, and stays. |
| **Sinkhole** | After 4 seconds of cracking, the ground right under you caves in, its surface tumbling down into a pit 9–15 blocks across and 26–40 deep, with a lava lake at the bottom that stays. |
| **Avalanche / landslide** | Snow, or dirt, gravel and boulders, comes down from the highest ground within 80 blocks in a front 112 blocks wide that runs 80 blocks past you, faster than you can run. It flattens trees and buildings and buries the whole path up to 4 deep. If it catches you it knocks you down (5 damage), pins you and buries you where you stand. |
| **Wildfire** | Fire breaks out 8–16 blocks away and races downwind, with embers that jump 9 blocks, over up to 95 blocks. It burns the land bare and sets you alight if you get close. Every fire goes out at the end. |
| **Heatwave** | In the sun, out of the water, you starve quickly and take 1 damage every 3.5 s. Grass and leaves catch fire, crops wither to dead bushes, water evaporates and snow and ice melt. |
| **Acid rain** | 2 damage every 1.5 s outdoors; mobs outdoors take it too. It dissolves trees, plants, wood, glass and wool, and burns grass to coarse dirt. |
| **Locust swarm** | A huge cloud circles close by. Inside it you are bitten (1 damage a second) and grow hungry, and it strips crops, plants, leaves and hay. |
| **Lightning storm** | About one bolt a second, a third of them within 6 blocks of you. Some charge creepers (a 6-power explosion). Their fires go out after 6–14 s. |
| **Blood Moon** | A red moon. Up to 40 monsters (instead of 12) spawn four times as fast, with double health and double drops. |
| **Solar eclipse** | The day goes dark and up to twice as many monsters spawn; undead stop burning. |
| **Aurora** | Green and purple curtains in the night sky. You regain 1 health every 3 s outdoors. |

## How it works

- **Schedule.** `weather.ts`: `scheduled(seed, ticks)` gives the front, its strength, age, length and slot. `kindFor(front, dry, cold)` decides what that front is at your biome.
- **Location.** `disasters.ts`: disasters in `LOCATED` happen at a *site*, a point on a 32-block grid next to where you stood when the event started.
  - The tornado's path, the volcano's spot and its lava bombs, the sinkhole and the slide path all come from the seed, the slot and the site. Every client works them out the same way.
- **The tsunami's wall** is drawn by every client for itself with `World.setFast` (no lighting, saving or network) as water level 15, which the mesher marks (`F_FLAT`) and the shader draws as opaque churning water. `Sim.fixed` keeps the sim from spreading it. Only what it smashes, and the flood it leaves near the site (64 blocks), are real edits. It moves every 3 ticks so each chunk is re-meshed less often.
- **Flying blocks.** `fling()` in `main.ts` throws a `FallingBlock` with a velocity (`thrown`: it hurts what it hits) that lands as a block. At most 220 are in the air at once. They're local to the client that throws them; only where they land is synced.
- **Realms.**
  - Each player sends their site (`Fx 'site'`).
  - Players who share a site share one disaster. The player with the lowest id is the only one who changes blocks, and those changes reach everyone as normal block edits.
  - The dimension's authority pushes mobs and items. Each player applies effects to themselves.
- **Hooks in other files.**
  - `Sim.drought` (heatwave crops).
  - `EntityHost.surge` (blood moon spawns).
  - `Mob.charged` and `Mob.blood`, which are synced to other players' copies as look flags 2048 and 4096.
  - `Renderer.skyEvent` (eclipse disc, red moon).
  - New sounds in `audio.ts`.

## Tests

- **Tsunami close-up.** `SCRIPT=bh-scn-wave.mjs node tools/bh-shots.mjs 'auto=1&r=6'` finds a coast, photographs the wall from 45 blocks inland (also frozen, once the meshes have caught up) and logs mesh time per frame.

- **All disasters.** `SCRIPT=bh-scn-disasters.mjs TIMEOUT=900000 node tools/bh-shots.mjs 'auto=1&r=4'` (add `ONLY=tornado,volcano` to pick some). For each disaster it:
  - forces it at a new spot;
  - takes photos from a raised point;
  - counts the blocks it changed;
  - runs to the end and checks that no lava, flood water or fire is left.
- **Realms.** `node tools/bh-mp-test.mjs` checks that two players at one spot share one tornado: one block editor, and one funnel on each screen.
