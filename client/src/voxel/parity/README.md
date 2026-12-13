# Minecraft feature gaps in Blockhollow

Audited **14 November 2026** against **Minecraft Java Edition 26.3**, using its released registry export and official release notes. The older Java 1.21.4 reference still applies specifically to the existing fishing implementation. Newer snapshots, announced future content, mods, Marketplace packs, Education features and Minecraft spin-offs are outside this checklist. Bedrock-specific differences are separated below.

This is a development backlog, not a claim that everything with a familiar name behaves exactly like Minecraft. **Registered**, **obtainable**, **placeable**, **usable**, **saved**, and **correct in multiplayer** are different milestones. A brewing-stand block or an Elytra item in a chest does not establish a brewing or gliding system.

The audit uses the current source, including uncommitted changes. Older scope paragraphs in `PROGRESSION.md`, `ENCHANTING.md` and `MULTIPLAYER.md` are not reliable inventories: some features they call missing now have implementation code. This document records a dated snapshot; update the relevant entries when those changes land.

## How to read this checklist

- **Missing:** no implementation found in the inspected systems.
- **Partial:** some working behavior exists, but the named Minecraft behavior is incomplete or simplified.
- **Catalog:** an entry or visual exists; its gameplay still needs implementation.
- **Verify:** code exists, but exact behavior or an end-to-end path was not established by this source audit. This is not a confirmed absence.
- All unchecked boxes mean work remains. Check one only after the stated behavior, persistence and applicable multiplayer path have been verified.

The catalog appendix accounts for every reference block/item ID and records naming equivalents. It is exhaustive for those registry comparisons. The behavior checklist groups systems and known differences; it cannot certify every possible block state, seed, timing edge case or machine players can construct.

## Contents

- [Current implementation and evidence](#evidence-in-this-repository)
- [World generation and structures](#1-world-generation-exploration-and-structures)
- [Redstone and automation](#2-redstone-machines-and-item-automation)
- [Workstations and storage](#3-workstations-containers-and-crafting)
- [Potions and survival](#4-potions-status-effects-and-survival)
- [Combat and bosses](#5-combat-bosses-and-progression)
- [Mobs and villages](#6-mobs-ai-and-village-life)
- [Travel and useful items](#7-travel-tools-equipment-and-useful-items)
- [Blocks and environment](#8-blocks-farming-fluids-and-environment)
- [Modes, menus and technical gameplay](#9-menus-progression-ui-modes-and-technical-gameplay)
- [Multiplayer](#10-multiplayer-and-server-operation)
- [Later released updates](#11-released-updates-newer-than-the-original-1214-reference)
- [Bedrock and platform scope](#12-bedrock-specific-and-platform-scope)
- [Suggested implementation order](#suggested-implementation-order)
- [Complete catalog differences and audit data](#catalog-audit)

## Evidence in this repository

| Area inspected | Source |
| --- | --- |
| Block catalog, shapes and encoded states | [`blocks.ts`](../blocks.ts), [`blocks-more.ts`](../blocks-more.ts), [`wood-kinds.ts`](../wood-kinds.ts) |
| Item catalog, recipes and food | [`items.ts`](../items.ts), [`items-more.ts`](../items-more.ts), [`items-animals.ts`](../items-animals.ts) |
| Movement, damage and right-click actions | [`physics.ts`](../physics.ts), [`player.ts`](../player.ts) |
| Block updates, fluids, growth and explosions | [`sim.ts`](../sim.ts) |
| Mobs, spawning and creature interactions | [`entities.ts`](../entities.ts), [`animals.ts`](../animals.ts), [`creatures.ts`](../creatures.ts) |
| Weapons, enchantments and fishing | [`weapons.ts`](../weapons.ts), [`combat.ts`](../combat.ts), [`enchant.ts`](../enchant.ts), [`fishing.ts`](../fishing.ts), [`fishing-hook.ts`](../fishing-hook.ts) |
| Terrain, dimensions, structures and loot | [`gen.ts`](../gen.ts), [`gen-common.ts`](../gen-common.ts), [`structures-overworld.ts`](../structures-overworld.ts), [`structures-dimensions.ts`](../structures-dimensions.ts), [`loot.ts`](../loot.ts), [`portals.ts`](../portals.ts) |
| Menus, containers, saving and decorations | [`ui/screens.ts`](../ui/screens.ts), [`ui/menus.ts`](../ui/menus.ts), [`inventory.ts`](../inventory.ts), [`storage.ts`](../storage.ts), [`decor.ts`](../decor.ts) |
| Rendering, controls and multiplayer | [`main.ts`](../main.ts), [`render/renderer.ts`](../render/renderer.ts), [`net/mp.ts`](../net/mp.ts), [`BlockhollowRoom.ts`](../../../../server/src/rooms/BlockhollowRoom.ts) |

### Features already present; do not restart them

Survival and Creative; crafting and timed furnaces; single/double chests; hunger, air and common hazards; sprinting, crouching, swimming and Creative flight; armor, shields and bows; crossbow loading and enchantments; thrown tridents with Loyalty/Channeling and Riptide movement; Mace crafting/smash attacks and associated enchantment effects; XP, enchanting, anvil and grindstone; fishing; three dimensions and a dragon progression route; original biome/structure generation; breeding, taming, leads and several rideable animals; villager professions/trading; paintings, frames, colored banners and cooking campfires; local saves; realm multiplayer. Newer multiplayer source also contains PvP, container locking, mount control and transient-entity replication: treat their full parity as **Verify/Partial**, not wholly absent.

These features still appear below where a specific missing part remains. See the existing [equipment](../EQUIPMENT.md), [animals](../ANIMALS.md), [enchanting](../ENCHANTING.md), [fishing](../FISHING.md) and [multiplayer](../MULTIPLAYER.md) documents for their implemented subsets.

## 1. World generation, exploration and structures

Minecraft's generation/height reference: [Caves & Cliffs Part II release](https://feedback.minecraft.net/hc/en-us/articles/4415128577293-Minecraft-Java-Edition-1-18). Modern structure additions: [Trails & Tales](https://feedback.minecraft.net/hc/en-us/articles/16499677456781-Minecraft-Java-Edition-1-20-Trails-Tales), [Tricky Trials](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21), [Wilderness Bound](https://www.minecraft.net/en-us/article/minecraft-java-edition-26-3).

- [ ] **Partial — world height and depth:** replace the 128-block `0..127` world with dimension-appropriate build/generation ranges; modern Overworld terrain extends below zero. Audit chunk indices, lighting, saves, workers and structures together.
- [ ] **Partial — terrain and seeds:** Minecraft-equivalent climate/noise, terrain shaping, surface rules, caves, carvers, aquifers, ore veins, distribution and feature placement. Existing seeds use an original generator and do not reproduce Minecraft worlds.
- [ ] **Missing — Dappled Forest and Sulfur Caves:** add their actual terrain, vegetation, materials, creatures and ambient behavior, not just biome names.
- [ ] **Missing — The Void preset biome:** relevant to custom/Superflat worlds, not a missing ordinary survival destination.
- [ ] **Partial — existing biomes:** verify vegetation, geology, spawn tables, precipitation, altitude behavior, ambience and sub-biome transitions for all registered regions.
- [ ] **Missing — Trail Ruins:** archaeological structures with brushable loot and restoration materials.
- [ ] **Missing — Trial Chambers:** room layouts, hazards, encounter rules, spawner/vault progression and normal/ominous rewards.
- [ ] **Missing — Abandoned Camps:** the biome-specific variants added in 26.3.
- [ ] **Partial — existing structures:** replace or explicitly retain original templates; verify biome variants, starts, spacing, loot, occupants and traps. A custom mansion or fortress is not exact template parity.
- [ ] **Partial — structure variants:** beached shipwrecks, warm/cold ocean ruins, mesa mineshafts, ruined-portal variants and village variants need individual behavior/layout checks.
- [ ] **Partial — natural features:** audit fossils, monster rooms, desert wells, geodes, springs, exposed ores, lakes, mushrooms, fallen trees, icebergs and vegetation patches separately from the structure registry.
- [ ] **Partial — generated loot:** compare every chest, archaeology, mob, barter and special-event table against the chosen version. Existing generic/original tables and fixed mob drops are not a complete match.
- [ ] **Missing — explorer maps and discovery:** actual cartographic markers and destination selection, including modern camp/village maps.
- [ ] **Missing — world types:** Superflat customization, Large Biomes, Amplified, single-biome worlds and developer/debug worlds.
- [ ] **Missing — world-border controls:** boundary behavior and configurable size/center/damage.
- [ ] **Partial — simulation distance and chunk lifecycle:** separate visible/simulated chunks; verify spawn/portal/forced chunk loading and unloaded-entity behavior.

## 2. Redstone, machines and item automation

Reference: [Mojang's redstone introduction](https://www.minecraft.net/en-us/creator/article/redstone), [Redstone Dust](https://www.minecraft.net/en-us/article/redstone-dust), and the [Crafter introduction](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21). `sim.ts` currently handles support, gravity, fluids, random ticks and explosions; it has no general signal network.

- [ ] **Missing — redstone network:** placeable wire, levels 0–15, connections, attenuation and strong/weak power.
- [x] **Pressure plates** (plates.ts): stone, every wood, light/heavy weighted, Java detection rules (stone = players and mobs, wood = any entity, weighted = entity count) and 20/10-tick checks. With no redstone dust yet, a plate directly powers the blocks beside it and beside the solid block under it: doors, trapdoors and fence gates open, TNT lights. Iron doors and iron trapdoors open only this way.
- [ ] **Missing — other signal sources:** levers, buttons, redstone torches, redstone blocks, tripwire, daylight detectors, and redstone dust to carry a signal.
- [ ] **Missing — logic:** repeaters with delay/locking, comparators with read/compare/subtract modes, observers and scheduled signal updates.
- [ ] **Catalog/Partial — pistons:** extension/retraction, sticky pistons, block movement, limits and slime/honey interactions. A piston cube is registered but has no actuator logic.
- [ ] **Missing — hopper transport:** inventory, transfer cooldowns, item suction, directional output and locking.
- [ ] **Catalog — dispenser:** nine-slot inventory, pulsed activation and item-specific behavior. The jungle-temple dispenser is architectural.
- [ ] **Missing — dropper:** item ejection and inventory insertion.
- [ ] **Missing — Crafter:** selectable slots, automatic recipe execution, signal triggering and output handling.
- [ ] **Missing — analog inventory signals:** container fullness, lecterns, frames, composters, cakes and other comparator sources.
- [ ] **Missing — powered mechanisms:** lamps, copper bulbs, powered doors/trapdoors/gates, bells and rail controls.
- [ ] **Catalog — note blocks and jukeboxes:** playable instruments, pitch, music-disc insertion/ejection and redstone interactions.
- [ ] **Missing — sculk vibrations:** sensors, calibrated sensors, shriekers, wool occlusion, catalysts and experience-driven spreading.
- [ ] **Missing — lightning-rod redirection and signal output:** a lightning attack effect is not a working lightning-rod system.
- [ ] **Missing — Java update semantics:** establish block-event ordering, scheduled ticks, quasi-connectivity and piston timing if technical-build compatibility is intended.
- [ ] **Missing — complete automation loops:** functioning crop harvesters, item sorters, auto-smelters and machine-driven farms require the above systems together.

## 3. Workstations, containers and crafting

Source evidence: `inventory.ts` persists only furnace, chest and campfire container types; `ui/screens.ts` has no brewing, smithing, loom, cartography or stonecutting screen. Minecraft references: [brewing stand](https://www.minecraft.net/nl-nl/article/taking-inventory--brewing-stand), [smithing and trims](https://feedback.minecraft.net/hc/en-us/articles/16499677456781-Minecraft-Java-Edition-1-20-Trails-Tales).

- [ ] **Catalog — brewing stand:** fuel, ingredient/bottle slots, recipes, brew time, output and saving.
- [ ] **Catalog — blast furnace/smoker:** actual specialized cooking, speed, fuel and XP handling. Their villager-workstation role does not implement their player use.
- [ ] **Catalog — smithing table:** Netherite upgrades using templates, armor trims and copying/consuming templates.
- [ ] **Catalog — stonecutter:** dedicated recipe selection, material conversion and output costs.
- [ ] **Catalog — loom:** banner-pattern layers, dyes, pattern items and saved designs.
- [ ] **Catalog — cartography table:** scaling, copying, locking and map handling.
- [ ] **Catalog — lectern:** book insertion, page navigation, removal and comparator output.
- [ ] **Catalog — barrel:** openable storage, inventory persistence and directional placement.
- [ ] **Missing — Ender Chest:** shared per-player storage, cross-dimension persistence and appropriate drops.
- [ ] **Missing — shulker boxes:** retain contents as items; colored variants, placement, opening clearance and nesting rules.
- [ ] **Missing — bundles:** mixed-item capacity, nested item data, selection, emptying and dyed variants.
- [ ] **Missing — copper chests and shelves:** their storage/equipment-transfer behavior, not just the block families.
- [ ] **Missing — decorated pots/chiseled bookshelves:** contained items, decorations/books, insertion/removal and signal output.
- [ ] **Partial — crafting rules:** recipe-by-recipe audit, remaining ingredients/container returns, tag alternatives, repair/dye/special recipes and inventory overflow. The current recipe count is not a parity score.
- [ ] **Partial — inventory actions:** verify drag distribution, double-click collection, number-key transfers, hotbar/offhand operations, creative pick-with-data and container interaction parity.
- [ ] **Missing — programmable content:** data-defined recipes, loot conditions, tags and world/server data packs.
**Not a gap — fletching table:** vanilla Java does not provide a normal player crafting interface for it; its profession role is the relevant implemented behavior.

## 4. Potions, status effects and survival

Reference: [Mojang potion guide](https://www.minecraft.net/en-us/article/taking-inventory--potion); exact Java effect/potion IDs are listed in the catalog appendix. Bedrock-only potion claims from mixed-edition guides must not be imported into the Java target.

- [ ] **Missing — general status-effect engine:** duration, amplifier, refresh/stacking rules, particles, HUD, save/reload and multiplayer synchronization.
- [ ] **Missing — brewed potion families:** awkward/mundane/thick bases; ingredient effects; stronger/longer/corrupted variants; fuel and ingredients.
- [ ] **Missing — splash/lingering potions and effect clouds:** area/distance application, lingering duration and entity interactions.
- [ ] **Missing — tipped/spectral arrows:** effect metadata, crafting and glowing behavior.
- [ ] **Missing — milk consumption and clearing effects:** milking cows/goats already gives an item; drinking it and preserving/replacing the bucket need implementation.
- [ ] **Catalog — golden/enchanted golden apples:** hunger alone is insufficient; add their timed beneficial effects and consumption rules.
- [ ] **Catalog/Partial — special food:** pufferfish, rotten flesh, raw chicken, suspicious stew, honey bottles and poisonous potatoes need their specific effects; verify bowl/bottle returns.
- [ ] **Catalog — Totem of Undying:** either-hand activation on lethal damage, consumption, recovery effects and visual/audio cue. Its item is already registered.
- [ ] **Missing — beacon:** valid pyramid, activation, payment, selectable effects, tiers and beam behavior.
- [ ] **Missing — conduit:** valid frame, activation, underwater effects and hostile-target behavior.
- [ ] **Partial — hazards:** powder-snow freezing/leather protection, stalactite/stalagmite damage, hot/cold environmental interactions and bubble-column movement.
- [ ] **Missing — sleep debt and phantoms:** insomnia tracking, reset rules and mob spawning.
- [ ] **Partial — difficulty rules:** Peaceful/Easy/Normal/Hard behavior, damage, hunger limits, zombie conversion odds and local/regional difficulty.
- [ ] **Partial — eating/healing:** audit natural regeneration rates, exhaustion costs, movement/use slowdown and difficulty-dependent starvation.
- [ ] **Catalog — chorus fruit:** random safe teleport, cooldown and teleport restrictions; eating it currently uses the generic food path.
- [ ] **Partial — damage rules:** source-specific armor/enchantment interactions, fire resistance, explosions/exposure, fall handling and entity cramming.

## 5. Combat, bosses and progression

References: [Tricky Trials](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21), [Totem](https://www.minecraft.net/en-us/article/taking-inventory--totem-undying), and [Nether Star/Wither progression](https://www.minecraft.net/en-us/article/taking-inventory--nether-star).

- [ ] **Missing — Wither encounter:** soul-sand/soil-and-skull summoning, initial charge/explosion, skull projectiles, phases, invulnerability rules, boss bar, loot and persistence.
- [ ] **Partial — dragon encounter:** exact phases/pathing, multipart hitboxes, breath cloud, damage rules and XP behavior. A playable original fight already exists.
- [ ] **Missing — dragon respawn:** four placed End crystals, pillar/crystal rebuilding, respawn sequence and repeat rewards.
- [ ] **Missing — End Poem/credits flow:** first completion and return-to-world behavior.
- [ ] **Missing — raids and omen progression:** patrol captains, Bad/Raid Omen, waves, raiders, raid bar, victory/defeat, Hero of the Village and rewards.
- [ ] **Missing — Trial Chamber combat loop:** trial spawners, cooldowns, multiplayer scaling, vault keys, ominous bottles, ominous trials and loot.
- [ ] **Partial — Mace progression/parity:** the Mace, crafting, smash damage, Density, Breach and Wind Burst have code. Finish the normal Breeze/Trial Chamber/ominous-vault acquisition route for its parts; verify mob and PvP behavior, effect values and fall-reset edge cases. Do not reimplement the existing weapon.
- [ ] **Missing — wind charges:** throwable/dispensed charges, knockback, environmental interaction and Breeze variants.
- [ ] **Missing — spear weapons/Lunge:** all equipment tiers, charge/jab behavior, movement-dependent damage, mounted attacks and the added enchantment.
- [ ] **Partial — crossbow:** loading, Multishot, Quick Charge and Piercing exist; firework ammunition, effect-arrow metadata and full entity/PvP interactions need individual checks.
- [ ] **Partial — trident:** throwing, return, weather use and Riptide exist; verify all aquatic targets, lightning conversions, rod interaction, return ownership and multiplayer cases.
- [ ] **Partial — shield:** verify disable behavior, piercing/projectile rules, explosion handling, decorative patterns and timing across multiplayer clients.
- [ ] **Partial — mob combat:** creature-specific weapons, armor, drops, targeting, knockback immunity, baby/jockey variants and equipment pick-up are not complete for every mob.
- [ ] **Partial — enchanting:** full 26.3 catalog, exact option pools, availability by source, loot/trade restrictions, item applicability and every effect need verification. Existing 42 enchantments and tables are substantial implementation, not a missing subsystem.
- [ ] **Partial — loot sources:** audit skulls, discs, rare equipment, player-kill rules and Looting by mob. For example, the Wither Skeleton's current fixed drops do not establish skull acquisition.

## 6. Mobs, AI and village life

The exact unmatched entity IDs appear in the appendix. The ordinary missing mobs include the Wither, Warden, golems, Allay, Ghast/Happy Ghast, Mooshroom, Glow Squid, Hoglin/Zoglin, Strider, Sniffer, Phantom, Vex, Ravager, Breeze, Bogged, Elder Guardian, Endermite, Piglin Brute and Creaking, plus later-release mobs. Existing animals and villagers should be extended rather than replaced.

References: [The Wild Update](https://feedback.minecraft.net/hc/en-us/articles/6731464524941-Minecraft-Java-Edition-1-19), [Garden Awakens](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21-4), and the later-release section below.

- [ ] **Missing — Warden:** vibration/smell sensing, anger, emergence/digging, Darkness, sonic attack and shrieker spawning. A Deep Dark biome and sculk block do not implement it.
- [ ] **Missing — Creaking:** gaze-dependent movement, heart linkage, nighttime activation, damage feedback and resin loop.
- [ ] **Missing — Iron/Snow Golems:** player/village construction, protection and their special attacks/interactions.
- [ ] **Missing — Copper Golem:** construction, oxidizing/waxing/statue stages and item sorting.
- [ ] **Missing — Allay:** item selection/pickup/delivery, note-block association and duplication.
- [ ] **Missing — Ghast and Happy Ghast:** Nether combat, dried-ghast hydration, ghastlings, harnesses and aerial passenger behavior.
- [ ] **Missing — Hoglin/Zoglin/Strider/Piglin Brute:** spawning, food/fear/anger, conversion, lava transport and combat rules.
- [ ] **Missing — Sniffer:** eggs, digging, ancient seeds and growth.
- [ ] **Missing — Elder Guardian:** monument spawning, special attack/effect and drops.
- [ ] **Missing — Phantom, Endermite, Vex and Ravager:** spawning/summoning, movement, targeting and drops.
- [ ] **Missing — Breeze and Bogged:** Trial Chamber/swamp spawning, projectiles/effects, movement and loot.
- [ ] **Missing — Mooshroom and Glow Squid:** variants, conversion, milking/stew and luminous interactions.
- [ ] **Missing — Skeleton/Zombie Horses and newer mounts:** traps/riders, taming/equipment, water behavior and naturally spawning variants appropriate to 26.3.
- [ ] **Partial — Villager lifecycle:** beds/home claiming, breeding, food sharing, schedules, pathfinding, panic and village population.
- [ ] **Partial — reputation:** gossip, curing discounts, hero discounts, price behavior and defending villages. Profession/level trading is already present.
- [ ] **Partial — Zombie Villager curing:** Weakness plus golden apple, conversion timing and retained trades.
- [ ] **Missing — Piglin bartering:** gold inspection, barter table, pickup/anger rules, baby differences and dimension conversion.
- [ ] **Partial — witches/evokers/guardians/shulkers:** their current shared ranged path fires generic arrows; add potion drinking/throwing, fangs/Vex, beams, homing bullets and associated effects respectively.
- [ ] **Partial — animal lifecycles:** turtle nests/eggs/hatching, frogspawn/metamorphosis, bee nest/hive occupation, honey production and pollination. Directly spawning babies is not these systems.
- [ ] **Partial — pets:** owner-specific following/teleporting/protection, collars, wolf armor, inventory/armor damage and multiplayer ownership.
- [ ] **Partial — mounts:** donkey/mule/llama chest inventories, caravans, passenger limits, camel second seat and equipment management.
- [ ] **Partial — species behavior:** dolphins' treasure-leading/Grace, axolotl playing dead, frogs producing froglights, fox held items, panda genetics/actions, goat horns and parrot mimicry require complete per-species checks.
- [ ] **Partial — mob variants:** climate-dependent pigs/cows/chickens, complete tropical-fish combinations, updated babies and their sounds. Existing variant arrays are smaller/different in several places.
- [ ] **Partial — spawning/AI:** creature-specific habitat/light/height rules, despawning, mob caps, persistence, navigation, group behavior and jockeys. Existing population caps and steering are simplified.

## 7. Travel, tools, equipment and useful items

References: [Elytra](https://www.minecraft.net/en-us/article/taking-inventory--elytra), [Minecart](https://www.minecraft.net/en-us/article/taking-inventory--minecart), [Explorer Map](https://www.minecraft.net/en-us/article/taking-inventory--explorer-map).

- [ ] **Catalog — Elytra:** equipping, starting/stopping gliding, aerodynamics, collision damage, durability and landing.
- [ ] **Missing — fireworks:** crafting with stars/dyes/shapes, launching, Elytra propulsion and crossbow use.
- [x] **Boats** (`boats.ts`): 9 woods, U-shaped recipe, placement on water or land, buoyancy, W/S paddling and A/D turning with Java momentum (0.9 afloat, block slipperiness on land, so ice is fast), break on 5 punches or a fall over 3 blocks, realm sync as a mount.
- [ ] **Missing — chest boats, bamboo rafts, mob passengers and a second seat.**
- [ ] **Catalog/Missing — rail travel:** minecarts and their storage/furnace/hopper/TNT/command variants, curved/sloped tracks and powered/detector/activator rails.
- [ ] **Catalog — compass/clock:** live direction/time, wrong-dimension behavior and item-frame rendering.
- [ ] **Missing — lodestones/recovery compass:** binding, last-death position and associated item data.
- [ ] **Catalog — maps:** terrain sampling, exploration, scaling, locking, copying, markers, frames and multiplayer locations. A map sprite/trade is not a rendered map.
- [ ] **Catalog — writable/written books:** text editor, pages, signing, copying, reading and lectern use.
- [ ] **Missing — spyglass:** zoom, overlay, use state and acquisition/crafting.
- [ ] **Catalog/Partial — goat horns:** playing their distinct instruments and cooldowns; current horn drops alone are insufficient.
- [ ] **Missing — brush/archaeology:** timed brushing, suspicious sand/gravel, break behavior, pottery sherds and archaeology loot.
- [ ] **Missing — respawn anchor:** glowstone charge, Nether spawn, use outside the Nether and depletion.
- [ ] **Partial — End crystals:** portable item placement, general explosion behavior, dragon respawn and synchronized state; the arena's crystal blocks already function.
- [ ] **Partial — spawn eggs:** usable creative spawning and type/data handling, not just an automated test spawn hook.
- [ ] **Partial — fishing:** the implemented Java 1.21.4 loot/timing reference is intentionally older; compare 26.3 changes, all edge cases, visuals and multiplayer instead of labelling fishing absent.

## 8. Blocks, farming, fluids and environment

The appendix lists individual missing registrations, including every color/material/shape variant. This checklist describes behavior that can be missing even when a registration exists.

- [ ] **Missing/Partial — complete building families:** stripped/all-bark wood, Bamboo wood/mosaic, Poplar, walls, polished/chiseled/cracked variants, colored beds/candles/glazed terracotta, storage blocks and later Copper/Tuff/Resin/Sulfur/Cinnabar families.
- [ ] **Partial — placement/state rules:** attachment support, facing, connections, stair shapes, slab combinations, door/trapdoor halves, wall variants and correct drops for every block.
- [ ] **Missing — signs/hanging signs:** editable text on both sides, dyes, glow ink, waxing and persistence.
- [ ] **Partial — decorative systems:** patterned banners/loom, glow frames, armor stands, pots and player/mob heads. Plain frames, paintings and 16-color banners already work with original art.
- [ ] **Catalog — cake:** placeable cake with individual slices, hunger-dependent eating, comparator behavior and candle variants; current cake is a generic food item.
- [ ] **Missing — candles:** counts, lighting/extinguishing, waterlogging and candle cakes.
- [ ] **Missing — flower pots:** planting/removal, supported plants and appropriate drops.
- [ ] **Missing — copper lifecycle:** oxidation/waxing, axe scraping, lightning changes and every shape/state combination.
- [ ] **Missing — shearing/stripping transformations:** axe stripping, shovel paths and appropriate transformations beyond the existing crop-hoe path.
- [ ] **Partial — crop growth:** melon/pumpkin stems and fruits, cocoa, berries, vines, bamboo, kelp, fungi, chorus, torchflowers and pitcher plants need complete planting/growth/harvest rules.
- [ ] **Missing — composting:** fill levels, accepted ingredients, output bone meal and automation.
- [ ] **Partial — bone meal:** valid target behavior, tree/fungus growth and crop/vegetation outcomes.
- [ ] **Missing — honey production:** hive/nest occupants, fill levels, harvesting, smoke protection, bottles/combs and aggression.
- [ ] **Missing — cauldrons:** water/lava/powder-snow contents, filling, rain/dripstone interaction and washing/dye-related Java uses.
- [ ] **Partial — amethyst/geodes:** budding growth stages, support faces, harvest yields and interaction sounds.
- [ ] **Partial — dripstone:** growth, pointed shapes, falling damage and cauldron filling.
- [ ] **Missing — sponge absorption/wet sponge:** water removal, radius/limits, drying and drops.
- [ ] **Partial — waterlogging:** general fluid-plus-block states. Underwater plants work, but arbitrary slabs/stairs/fences/signs do not retain fluid state.
- [ ] **Missing — bubble columns:** source-water requirements, soul sand/magma direction, entity/item acceleration and breath effects.
- [ ] **Partial — fluid rules:** exact source conversion, flow distances/delays, mixing outcomes, bucket interaction and dimension differences.
- [ ] **Missing — fire simulation:** flammability, spread, burning out, rain extinguishing and fire game rules. Existing fire damages/ignites entities but `sim.ts` has no spreading-fire tick path.
- [ ] **Partial — snow/ice/weather:** accumulation, freezing/melting, biome/height transitions, thunder behavior and lightning interactions.
- [ ] **Missing — reactive environment:** coral drying, farmland trampling, grass/dirt paths, mycelium/nylium/moss spreading, sculk infection and infested-block release need individual checks/implementation.
- [ ] **Partial — gravity and destruction:** falling blocks, anvils, TNT and explosions exist; audit fluid displacement, landing, supported blocks and resistance/exposure rules.
- [ ] **Partial — world visuals/audio:** biome-specific ambience, leaf/litter/firefly particles, fog transitions, map colors, underwater visuals and material feedback. Original assets are intentional; copying Minecraft textures/music is not a required gameplay feature.

## 9. Menus, progression UI, modes and technical gameplay

- [ ] **Missing — Adventure/Spectator/Hardcore:** mode-specific interaction rules, spectator movement/targets and permanent-death workflow.
- [ ] **Missing — difficulty settings and game rules:** a complete editable ruleset instead of fixed survival constants. Reference rule IDs are included in the audit data.
- [ ] **Missing — advancements:** triggers, persistent completion/progress, rewards, notifications and the advancement tree. The catalog has every non-recipe advancement ID.
- [ ] **Missing — statistics:** mined/crafted/used/broken items, mob kills, deaths, distance, play time and the statistics screen.
- [ ] **Missing — command system:** parser, permissions, selectors and world/entity/inventory/rule commands. A slash chat shortcut or `window.__bh` test API is not this feature.
- [ ] **Missing — scoreboards, teams and boss-bar commands:** persistent objectives, display slots, criteria and team rules.
- [ ] **Missing — command/structure/jigsaw/test blocks:** configuration screens, data storage and execution/generation workflows; these are creative/operator features, not normal survival loot.
- [ ] **Missing — data/resource packs:** load/validate/enable packs, data-driven behaviors and user-defined world content.
- [ ] **Partial — world management:** export/import, backups, migration, reset/recreation, settings and recovery outside the browser's local storage/realm files.
- [ ] **Missing — player-facing access/debug options:** rebindable controls, complete accessibility options, narrator/subtitles, language selection, UI scaling and configurable input modes.
- [ ] **Missing — perspectives and presentation:** third-person/front view, player equipment rendering, skins/capes and Minecraft-style camera options.
- [ ] **Partial — creative inventory:** search/tabs, saved hotbars, complete palette, spawn tools and pick-block-with-data semantics.
- [ ] **Partial — recipe discovery/book:** unlock rules, filtering, placement/matching and all modern recipe types.
- [ ] **Missing — player locator bar/friends integration:** later Java multiplayer/navigation features, subject to product scope.

## 10. Multiplayer and server operation

This is Blockhollow's own Colyseus protocol and realm implementation, not Mojang's subscription product or the Minecraft wire protocol. Inspect [`net/mp.ts`](../net/mp.ts), [`net/protocol.ts`](../net/protocol.ts) and [`BlockhollowRoom.ts`](../../../../server/src/rooms/BlockhollowRoom.ts); they are newer than some gaps in `MULTIPLAYER.md`.

- [ ] **Partial — authority model:** vanilla-like authoritative simulation/validation; the current realm server largely relays client/authority results rather than running the whole world.
- [ ] **Partial — concurrent containers:** locking now exists; verify ownership, reopen/disconnect, loss/retry and every multi-block/container case rather than retaining the obsolete last-writer-wins description.
- [ ] **Partial — mounts and ownership:** remote mounting/control now has code; verify handoff, passengers, pet owners, leads and dimension transfer.
- [ ] **Partial — projectiles and transient entities:** replication now has code; verify arrows, tridents, pearls, fishing bobbers/lines, TNT, lightning and falling blocks end to end.
- [ ] **Partial — PvP:** melee/arrow hit relaying and realm toggles exist; verify every damage source, shields/armor/enchantments, player equipment, death and drops.
- [ ] **Partial — shared machines and events:** consistent simulation across chunks/dimensions, authority changes, offline progression, dragon/boss events and simultaneous interaction.
- [ ] **Missing — complete server administration:** authenticated identity/ownership, operator roles, whitelist/bans/kicks, moderation, permissions and configurable gameplay rules.
- [ ] **Missing — server ecosystem compatibility:** Minecraft protocol, vanilla world import/export, server list/query/RCON/management workflows and standard pack distribution. These are separate product decisions, not implied by having multiplayer.
- [ ] **Partial — account-independent saves:** moving between browsers/devices, authenticated recovery, backup/restore and persistence through hosting restarts.
- [ ] **Verify — newer server content:** inventory validation, chunk edits, trading, pickups, disconnect/rejoin, death/respawn and synchronization under latency must be tested as behaviors, not inferred from message names.

## 11. Released updates newer than the original 1.21.4 reference

These are released-version gaps, not a list of snapshot announcements. Catalog IDs below were checked against the 26.3 export.

| Release | Missing or incomplete content to track | Official reference |
| --- | --- | --- |
| 1.21 / Tricky Trials | Trial Chambers, Breeze, Bogged, trial/ominous spawners and vaults, keys/bottles, wind charges, copper/tuff blocks, trims and special effects. Mace combat/crafting exists; its normal Trial Chamber acquisition route is incomplete. | [1.21 release](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21) |
| 1.21.2 / Bundles | Bundle storage and dyed variants; do not confuse inventory stacks with bundles. | [Bundles of Bravery](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21-2) |
| 1.21.4 / Garden Awakens | Pale Garden/pale oak names exist; Creaking/heart, resin loop, pale moss/hanging moss and eyeblossom behavior remain missing. | [1.21.4 release](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21-4) |
| 1.21.5 / Spring to Life | Climate variants/sounds, egg variants, new vegetation, leaf particles, desert ambience and changed trades/recipes need comparison with the existing animal system. | [1.21.5 release](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21-5) |
| 1.21.6–1.21.8 / Chase the Skies | Dried/Happy Ghast lifecycle, harnesses, shared aerial travel, locator bar, lead changes, craftable saddles and updated equipment/recipes. | [1.21.6 release](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21-6) |
| 1.21.9 / Copper Age | Copper Golem, oxidizing statues/chests, equipment, decorations and shelf behavior. Copper ingots alone do not cover this. | [1.21.9 release](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21-9) |
| 1.21.11 / Mounts of Mayhem | Spears/Lunge, Nautilus/Zombie Nautilus and armor, Camel Husk/Parched, natural Zombie Horses and Netherite Horse Armor. | [1.21.11 release](https://www.minecraft.net/en-us/article/minecraft-java-edition-1-21-11) |
| 26.1 / Tiny Takeover | Updated baby models/sounds, Golden Dandelion age control, craftable name tags and changed recipes. | [26.1 release](https://www.minecraft.net/en-us/article/minecraft-java-edition-26-1) |
| 26.2 / Chaos Cubed | Sulfur Caves/Cubes, Sulfur/Cinnabar families, absorbable-block physics, related buckets, music and friends UI. | [26.2 release](https://www.minecraft.net/en-us/article/minecraft-java-edition-26-2) |
| 26.3 / Wilderness Bound | Dappled Forest, Poplar family, shelf mushrooms/red shrubs, abandoned camps/maps, cushions/straw beds and wool/concrete stair/slab variants. | [26.3 release](https://www.minecraft.net/en-us/article/minecraft-java-edition-26-3) |

## 12. Bedrock-specific and platform scope

The Java catalog is the baseline. Do not silently merge both editions' mechanics or count removed, Education-only or modded content as vanilla Java gaps. If "Minecraft parity" is intended to include Bedrock too, track a separate target with its own version and tests.

- [ ] **Separate target — cross-platform input/UI:** touch/controller support and platform-specific menus for the voxel game.
- [ ] **Separate target — Bedrock gameplay differences:** combat/offhand limitations, redstone update behavior, piston rules, spawning, cauldrons/dye/potion handling and edition-specific inventories/recipes.
- [ ] **Separate target — Bedrock networking/world formats:** dedicated-server protocol, crossplay and compatible save/pack formats.
- [ ] **Separate target — Bedrock rendering/features:** Vibrant Visuals/device support where applicable; existing WebGL shaders are a different renderer.
- [ ] **Product decision — Marketplace, achievements, account services and subscriptions:** not ordinary missing survival mechanics and not supplied by this codebase's similarly named Realms feature.

## Suggested implementation order

1. Finish registered-but-unusable systems first: status effects/brewing, smithing, useful storage, maps, Elytra and proper special-item consumption.
2. Build redstone, container automation and transport foundations before adding machines that depend on them.
3. Add missing progression encounters: Wither/beacons, raids, archaeology, Trial Chambers/Mace acquisition and dragon respawn.
4. Complete creature-specific AI, village life, pets and mount inventories before expanding every cosmetic variant.
5. Expand missing materials/biomes and later-release families, with migrations for block IDs and saves.
6. Add advancements, commands/rules, world management and administrator tooling.
7. Validate every finished system in singleplayer, save/reload and realm multiplayer before marking it complete.

This ordering is an engineering recommendation based on current dependencies, not an official Minecraft progression sequence.

## Catalog audit

The following appendix is generated from the **26.3 registry export** and the current runtime block/item registries, with explicit aliases for Blockhollow names and its decoration entities. It records presence, not behavior, recipe availability, loot correctness or a game-completion percentage. Unsupported internal/debug blocks are kept visible and labeled by context rather than silently omitted.

Reference: [versioned Minecraft registry export](https://raw.githubusercontent.com/misode/mcmeta/26.3-summary/registries/data.json). This is extracted game data maintained by the mcmeta project, not a Mojang feature specification. Official release notes above provide the release/feature context.

<!-- GENERATED_CATALOG -->

### Counts and interpretation

| Registry | Minecraft 26.3 | Local registrations | Unmatched after aliases |
| --- | ---: | ---: | ---: |
| Blocks | 1286 | 533 | 725 |
| Items | 1658 | 755 | 917 |
| Biomes | 67 | 64 | 3 |
| Enchantments | 43 | 42 | 1 |

Local code also has **58 declared mob kinds**, **22 structure families** and **472 crafting recipes**. Minecraft's entity registry includes projectiles, vehicles and technical entities; its structure registry splits biome variants. Those totals are not directly comparable to local family counts. Registered items include animation/alias entries.

The automatic item comparison found **593 missing item IDs that are also missing block IDs** and **324 additional item IDs**, for **917 total unmatched items**. The first group is already spelled out in the block section; the second group is listed separately below.

### Explicit equivalents; not reported as wholly missing

| Minecraft ID | Local representation |
| --- | --- |
| `grass_block` | `grass` (registration/state representation only) |
| `white_wool` | `wool` (registration/state representation only) |
| `red_bed` | `bed` (registration/state representation only) |
| `short_grass` | `tall_grass` (registration/state representation only) |
| `tall_grass` | `tall_grass_double` (registration/state representation only) |
| `large_fern` | `large_fern_double` (registration/state representation only) |
| `crimson_stem` | `crimson_log` (registration/state representation only) |
| `warped_stem` | `warped_log` (registration/state representation only) |
| `iron_chain` | `chain` (registration/state representation only) |
| `wall_torch` | `torch` (registration/state representation only) |
| `kelp_plant` | `kelp` (registration/state representation only) |
| `cave_vines_plant` | `cave_vines` (registration/state representation only) |
| `twisting_vines_plant` | `twisting_vines` (registration/state representation only) |
| `weeping_vines_plant` | `weeping_vines` (registration/state representation only) |
| `lapis_lazuli` | `lapis` (registration/state representation only) |
| `cooked_beef` | `steak` (registration/state representation only) |
| `turtle_scute` | `scute` (registration/state representation only) |
| All 16 standing/wall banner colors | `decor.ts` hanging/standing entities and banner items; pattern mechanics remain missing |
| Some vanilla block entities | Derived portal/enchanting/spawner behavior rather than a matching serialized Java block-entity object; see checklist |
| End crystal, thrown Eye, dragon projectile, leash knot | Block/particle/projectile/attachment approximations; see checklist |

<details>
<summary>Missing block registrations (725)</summary>

Every unmatched block ID is listed, including wall/potted/internal variants. An existing item-only placeholder does not count as a placeable block. A listed block may also need the system described above.

- `acacia_button`, `acacia_hanging_sign`, `acacia_pressure_plate`, `acacia_sapling`, `acacia_shelf`, `acacia_sign`, `acacia_wall_hanging_sign`, `acacia_wall_sign`
- `acacia_wood`, `activator_rail`, `andesite_wall`, `attached_melon_stem`, `attached_pumpkin_stem`, `bamboo_block`, `bamboo_button`, `bamboo_door`
- `bamboo_fence`, `bamboo_fence_gate`, `bamboo_hanging_sign`, `bamboo_mosaic`, `bamboo_mosaic_slab`, `bamboo_mosaic_stairs`, `bamboo_planks`, `bamboo_pressure_plate`
- `bamboo_sapling`, `bamboo_shelf`, `bamboo_sign`, `bamboo_slab`, `bamboo_stairs`, `bamboo_trapdoor`, `bamboo_wall_hanging_sign`, `bamboo_wall_sign`
- `barrier`, `beacon`, `bee_nest`, `big_dripleaf`, `big_dripleaf_stem`, `birch_button`, `birch_hanging_sign`, `birch_pressure_plate`
- `birch_shelf`, `birch_sign`, `birch_wall_hanging_sign`, `birch_wall_sign`, `birch_wood`, `black_bed`, `black_candle`, `black_candle_cake`
- `black_concrete_slab`, `black_concrete_stairs`, `black_glazed_terracotta`, `black_shulker_box`, `black_wool_slab`, `black_wool_stairs`, `blackstone_wall`, `blue_bed`
- `blue_candle`, `blue_candle_cake`, `blue_concrete_slab`, `blue_concrete_stairs`, `blue_glazed_terracotta`, `blue_shulker_box`, `blue_wool_slab`, `blue_wool_stairs`
- `brain_coral_wall_fan`, `brick_wall`, `brown_bed`, `brown_candle`, `brown_candle_cake`, `brown_concrete_slab`, `brown_concrete_stairs`, `brown_glazed_terracotta`
- `brown_shulker_box`, `brown_wool_slab`, `brown_wool_stairs`, `bubble_column`, `bubble_coral_wall_fan`, `bush`, `cactus_flower`, `cake`
- `calibrated_sculk_sensor`, `candle`, `candle_cake`, `carved_pumpkin`, `cave_air`, `chain_command_block`, `cherry_button`, `cherry_hanging_sign`
- `cherry_pressure_plate`, `cherry_shelf`, `cherry_sign`, `cherry_wall_hanging_sign`, `cherry_wall_sign`, `cherry_wood`, `chiseled_bookshelf`, `chiseled_cinnabar`
- `chiseled_copper`, `chiseled_deepslate`, `chiseled_nether_bricks`, `chiseled_polished_blackstone`, `chiseled_red_sandstone`, `chiseled_resin_bricks`, `chiseled_sulfur`, `chiseled_tuff`
- `chiseled_tuff_bricks`, `cinnabar`, `cinnabar_brick_slab`, `cinnabar_brick_stairs`, `cinnabar_brick_wall`, `cinnabar_bricks`, `cinnabar_slab`, `cinnabar_stairs`
- `cinnabar_wall`, `closed_eyeblossom`, `coal_block`, `cobbled_deepslate_wall`, `command_block`, `comparator`, `conduit`, `copper_bars`
- `copper_block`, `copper_bulb`, `copper_chain`, `copper_chest`, `copper_door`, `copper_golem_statue`, `copper_grate`, `copper_lantern`
- `copper_torch`, `copper_trapdoor`, `copper_wall_torch`, `cracked_deepslate_bricks`, `cracked_deepslate_tiles`, `cracked_polished_blackstone_bricks`, `crafter`, `creaking_heart`
- `creeper_head`, `creeper_wall_head`, `crimson_button`, `crimson_hanging_sign`, `crimson_hyphae`, `crimson_pressure_plate`, `crimson_shelf`, `crimson_sign`
- `crimson_wall_hanging_sign`, `crimson_wall_sign`, `cut_copper`, `cut_copper_slab`, `cut_copper_stairs`, `cut_red_sandstone_slab`, `cut_sandstone_slab`, `cyan_bed`
- `cyan_candle`, `cyan_candle_cake`, `cyan_concrete_slab`, `cyan_concrete_stairs`, `cyan_glazed_terracotta`, `cyan_shulker_box`, `cyan_wool_slab`, `cyan_wool_stairs`
- `dark_oak_button`, `dark_oak_hanging_sign`, `dark_oak_pressure_plate`, `dark_oak_shelf`, `dark_oak_sign`, `dark_oak_wall_hanging_sign`, `dark_oak_wall_sign`, `dark_oak_wood`
- `daylight_detector`, `dead_brain_coral`, `dead_brain_coral_block`, `dead_brain_coral_fan`, `dead_brain_coral_wall_fan`, `dead_bubble_coral`, `dead_bubble_coral_block`, `dead_bubble_coral_fan`
- `dead_bubble_coral_wall_fan`, `dead_fire_coral`, `dead_fire_coral_block`, `dead_fire_coral_fan`, `dead_fire_coral_wall_fan`, `dead_horn_coral`, `dead_horn_coral_block`, `dead_horn_coral_fan`
- `dead_horn_coral_wall_fan`, `dead_tube_coral`, `dead_tube_coral_block`, `dead_tube_coral_fan`, `dead_tube_coral_wall_fan`, `decorated_pot`, `deepslate_brick_wall`, `deepslate_tile_wall`
- `detector_rail`, `diorite_wall`, `dragon_head`, `dragon_wall_head`, `dried_ghast`, `dried_kelp_block`, `dropper`, `emerald_block`
- `end_stone_brick_wall`, `ender_chest`, `exposed_chiseled_copper`, `exposed_copper`, `exposed_copper_bars`, `exposed_copper_bulb`, `exposed_copper_chain`, `exposed_copper_chest`
- `exposed_copper_door`, `exposed_copper_golem_statue`, `exposed_copper_grate`, `exposed_copper_lantern`, `exposed_copper_trapdoor`, `exposed_cut_copper`, `exposed_cut_copper_slab`, `exposed_cut_copper_stairs`
- `exposed_lightning_rod`, `fire_coral_wall_fan`, `firefly_bush`, `flower_pot`, `frogspawn`, `golden_dandelion`, `granite_wall`, `gray_bed`
- `gray_candle`, `gray_candle_cake`, `gray_concrete_slab`, `gray_concrete_stairs`, `gray_glazed_terracotta`, `gray_shulker_box`, `gray_wool_slab`, `gray_wool_stairs`
- `green_bed`, `green_candle`, `green_candle_cake`, `green_concrete_slab`, `green_concrete_stairs`, `green_glazed_terracotta`, `green_shulker_box`, `green_wool_slab`
- `green_wool_stairs`, `heavy_core`, `heavy_weighted_pressure_plate`, `honey_block`, `honeycomb_block`, `hopper`, `horn_coral_wall_fan`, `infested_chiseled_stone_bricks`
- `infested_cobblestone`, `infested_cracked_stone_bricks`, `infested_deepslate`, `infested_mossy_stone_bricks`, `infested_stone`, `infested_stone_bricks`, `iron_door`, `iron_trapdoor`
- `jigsaw`, `jungle_button`, `jungle_hanging_sign`, `jungle_pressure_plate`, `jungle_shelf`, `jungle_sign`, `jungle_wall_hanging_sign`, `jungle_wall_sign`
- `jungle_wood`, `lapis_block`, `large_amethyst_bud`, `lava_cauldron`, `leaf_litter`, `lever`, `light`, `light_blue_bed`
- `light_blue_candle`, `light_blue_candle_cake`, `light_blue_concrete_slab`, `light_blue_concrete_stairs`, `light_blue_glazed_terracotta`, `light_blue_shulker_box`, `light_blue_wool_slab`, `light_blue_wool_stairs`
- `light_gray_bed`, `light_gray_candle`, `light_gray_candle_cake`, `light_gray_concrete_slab`, `light_gray_concrete_stairs`, `light_gray_glazed_terracotta`, `light_gray_shulker_box`, `light_gray_wool_slab`
- `light_gray_wool_stairs`, `light_weighted_pressure_plate`, `lightning_rod`, `lime_bed`, `lime_candle`, `lime_candle_cake`, `lime_concrete_slab`, `lime_concrete_stairs`
- `lime_glazed_terracotta`, `lime_shulker_box`, `lime_wool_slab`, `lime_wool_stairs`, `magenta_bed`, `magenta_candle`, `magenta_candle_cake`, `magenta_concrete_slab`
- `magenta_concrete_stairs`, `magenta_glazed_terracotta`, `magenta_shulker_box`, `magenta_wool_slab`, `magenta_wool_stairs`, `mangrove_button`, `mangrove_hanging_sign`, `mangrove_pressure_plate`
- `mangrove_shelf`, `mangrove_sign`, `mangrove_wall_hanging_sign`, `mangrove_wall_sign`, `mangrove_wood`, `medium_amethyst_bud`, `melon_stem`, `mossy_cobblestone_wall`
- `mossy_stone_brick_wall`, `moving_piston`, `mud_brick_slab`, `mud_brick_stairs`, `mud_brick_wall`, `mud_bricks`, `muddy_mangrove_roots`, `nether_brick_wall`
- `netherite_block`, `oak_button`, `oak_hanging_sign`, `oak_pressure_plate`, `oak_shelf`, `oak_sign`, `oak_wall_hanging_sign`, `oak_wall_sign`
- `oak_wood`, `observer`, `ochre_froglight`, `open_eyeblossom`, `orange_bed`, `orange_candle`, `orange_candle_cake`, `orange_concrete_slab`
- `orange_concrete_stairs`, `orange_glazed_terracotta`, `orange_poplar_leaves`, `orange_shulker_box`, `orange_tulip`, `orange_wool_slab`, `orange_wool_stairs`, `oxidized_chiseled_copper`
- `oxidized_copper`, `oxidized_copper_bars`, `oxidized_copper_bulb`, `oxidized_copper_chain`, `oxidized_copper_chest`, `oxidized_copper_door`, `oxidized_copper_golem_statue`, `oxidized_copper_grate`
- `oxidized_copper_lantern`, `oxidized_copper_trapdoor`, `oxidized_cut_copper`, `oxidized_cut_copper_slab`, `oxidized_cut_copper_stairs`, `oxidized_lightning_rod`, `packed_mud`, `pale_hanging_moss`
- `pale_moss_block`, `pale_moss_carpet`, `pale_oak_button`, `pale_oak_hanging_sign`, `pale_oak_pressure_plate`, `pale_oak_shelf`, `pale_oak_sign`, `pale_oak_wall_hanging_sign`
- `pale_oak_wall_sign`, `pale_oak_wood`, `pearlescent_froglight`, `petrified_oak_slab`, `piglin_head`, `piglin_wall_head`, `pink_bed`, `pink_candle`
- `pink_candle_cake`, `pink_concrete_slab`, `pink_concrete_stairs`, `pink_glazed_terracotta`, `pink_shulker_box`, `pink_wool_slab`, `pink_wool_stairs`, `piston_head`
- `pitcher_crop`, `pitcher_plant`, `player_head`, `player_wall_head`, `polished_andesite`, `polished_andesite_slab`, `polished_andesite_stairs`, `polished_blackstone`
- `polished_blackstone_brick_wall`, `polished_blackstone_button`, `polished_blackstone_pressure_plate`, `polished_blackstone_slab`, `polished_blackstone_stairs`, `polished_blackstone_wall`, `polished_cinnabar`, `polished_cinnabar_slab`
- `polished_cinnabar_stairs`, `polished_cinnabar_wall`, `polished_deepslate_wall`, `polished_diorite`, `polished_diorite_slab`, `polished_diorite_stairs`, `polished_granite`, `polished_granite_slab`
- `polished_granite_stairs`, `polished_sulfur`, `polished_sulfur_slab`, `polished_sulfur_stairs`, `polished_sulfur_wall`, `polished_tuff`, `polished_tuff_slab`, `polished_tuff_stairs`
- `polished_tuff_wall`, `poplar_button`, `poplar_door`, `poplar_fence`, `poplar_fence_gate`, `poplar_hanging_sign`, `poplar_log`, `poplar_planks`
- `poplar_pressure_plate`, `poplar_sapling`, `poplar_shelf`, `poplar_sign`, `poplar_slab`, `poplar_stairs`, `poplar_trapdoor`, `poplar_wall_hanging_sign`
- `poplar_wall_sign`, `poplar_wood`, `potent_sulfur`, `potted_acacia_sapling`, `potted_allium`, `potted_azalea_bush`, `potted_azure_bluet`, `potted_bamboo`
- `potted_birch_sapling`, `potted_blue_orchid`, `potted_brown_mushroom`, `potted_cactus`, `potted_cherry_sapling`, `potted_closed_eyeblossom`, `potted_cornflower`, `potted_crimson_fungus`
- `potted_crimson_roots`, `potted_dandelion`, `potted_dark_oak_sapling`, `potted_dead_bush`, `potted_fern`, `potted_flowering_azalea_bush`, `potted_golden_dandelion`, `potted_jungle_sapling`
- `potted_lily_of_the_valley`, `potted_mangrove_propagule`, `potted_oak_sapling`, `potted_open_eyeblossom`, `potted_orange_tulip`, `potted_oxeye_daisy`, `potted_pale_oak_sapling`, `potted_pink_tulip`
- `potted_poplar_sapling`, `potted_poppy`, `potted_red_mushroom`, `potted_red_tulip`, `potted_spruce_sapling`, `potted_torchflower`, `potted_warped_fungus`, `potted_warped_roots`
- `potted_white_tulip`, `potted_wither_rose`, `powder_snow_cauldron`, `powered_rail`, `prismarine_wall`, `pumpkin_stem`, `purple_bed`, `purple_candle`
- `purple_candle_cake`, `purple_concrete_slab`, `purple_concrete_stairs`, `purple_glazed_terracotta`, `purple_shulker_box`, `purple_wool_slab`, `purple_wool_stairs`, `quartz_bricks`
- `raw_copper_block`, `raw_gold_block`, `raw_iron_block`, `red_candle`, `red_candle_cake`, `red_concrete_slab`, `red_concrete_stairs`, `red_glazed_terracotta`
- `red_nether_brick_wall`, `red_poplar_leaves`, `red_sandstone_wall`, `red_shrub`, `red_shulker_box`, `red_wool_slab`, `red_wool_stairs`, `redstone_block`
- `redstone_lamp`, `redstone_torch`, `redstone_wall_torch`, `redstone_wire`, `repeater`, `repeating_command_block`, `resin_block`, `resin_brick_slab`
- `resin_brick_stairs`, `resin_brick_wall`, `resin_bricks`, `resin_clump`, `respawn_anchor`, `sandstone_wall`, `sculk_sensor`, `sculk_shrieker`
- `sculk_vein`, `shelf_mushroom`, `short_dry_grass`, `shulker_box`, `skeleton_skull`, `skeleton_wall_skull`, `slime_block`, `small_amethyst_bud`
- `small_dripleaf`, `smooth_basalt`, `smooth_quartz`, `smooth_quartz_slab`, `smooth_quartz_stairs`, `smooth_red_sandstone_slab`, `smooth_red_sandstone_stairs`, `sniffer_egg`
- `soul_campfire`, `soul_wall_torch`, `spruce_button`, `spruce_hanging_sign`, `spruce_pressure_plate`, `spruce_shelf`, `spruce_sign`, `spruce_wall_hanging_sign`
- `spruce_wall_sign`, `spruce_wood`, `sticky_piston`, `stone_button`, `straw_bed`, `stripped_acacia_log`, `stripped_acacia_wood`, `stripped_bamboo_block`
- `stripped_birch_log`, `stripped_birch_wood`, `stripped_cherry_log`, `stripped_cherry_wood`, `stripped_crimson_hyphae`, `stripped_crimson_stem`, `stripped_dark_oak_log`, `stripped_dark_oak_wood`
- `stripped_jungle_log`, `stripped_jungle_wood`, `stripped_mangrove_log`, `stripped_mangrove_wood`, `stripped_oak_log`, `stripped_oak_wood`, `stripped_pale_oak_log`, `stripped_pale_oak_wood`
- `stripped_poplar_log`, `stripped_poplar_wood`, `stripped_spruce_log`, `stripped_spruce_wood`, `stripped_warped_hyphae`, `stripped_warped_stem`, `structure_block`, `structure_void`
- `sulfur`, `sulfur_brick_slab`, `sulfur_brick_stairs`, `sulfur_brick_wall`, `sulfur_bricks`, `sulfur_slab`, `sulfur_spike`, `sulfur_stairs`
- `sulfur_wall`, `suspicious_gravel`, `suspicious_sand`, `tall_dry_grass`, `tall_seagrass`, `test_block`, `test_instance_block`, `tinted_glass`
- `torchflower_crop`, `trapped_chest`, `trial_spawner`, `tripwire`, `tripwire_hook`, `tube_coral_wall_fan`, `tuff_brick_slab`, `tuff_brick_stairs`
- `tuff_brick_wall`, `tuff_bricks`, `tuff_slab`, `tuff_stairs`, `tuff_wall`, `turtle_egg`, `vault`, `verdant_froglight`
- `void_air`, `warped_button`, `warped_hanging_sign`, `warped_hyphae`, `warped_pressure_plate`, `warped_shelf`, `warped_sign`, `warped_wall_hanging_sign`
- `warped_wall_sign`, `water_cauldron`, `waxed_chiseled_copper`, `waxed_copper_bars`, `waxed_copper_block`, `waxed_copper_bulb`, `waxed_copper_chain`, `waxed_copper_chest`
- `waxed_copper_door`, `waxed_copper_golem_statue`, `waxed_copper_grate`, `waxed_copper_lantern`, `waxed_copper_trapdoor`, `waxed_cut_copper`, `waxed_cut_copper_slab`, `waxed_cut_copper_stairs`
- `waxed_exposed_chiseled_copper`, `waxed_exposed_copper`, `waxed_exposed_copper_bars`, `waxed_exposed_copper_bulb`, `waxed_exposed_copper_chain`, `waxed_exposed_copper_chest`, `waxed_exposed_copper_door`, `waxed_exposed_copper_golem_statue`
- `waxed_exposed_copper_grate`, `waxed_exposed_copper_lantern`, `waxed_exposed_copper_trapdoor`, `waxed_exposed_cut_copper`, `waxed_exposed_cut_copper_slab`, `waxed_exposed_cut_copper_stairs`, `waxed_exposed_lightning_rod`, `waxed_lightning_rod`
- `waxed_oxidized_chiseled_copper`, `waxed_oxidized_copper`, `waxed_oxidized_copper_bars`, `waxed_oxidized_copper_bulb`, `waxed_oxidized_copper_chain`, `waxed_oxidized_copper_chest`, `waxed_oxidized_copper_door`, `waxed_oxidized_copper_golem_statue`
- `waxed_oxidized_copper_grate`, `waxed_oxidized_copper_lantern`, `waxed_oxidized_copper_trapdoor`, `waxed_oxidized_cut_copper`, `waxed_oxidized_cut_copper_slab`, `waxed_oxidized_cut_copper_stairs`, `waxed_oxidized_lightning_rod`, `waxed_weathered_chiseled_copper`
- `waxed_weathered_copper`, `waxed_weathered_copper_bars`, `waxed_weathered_copper_bulb`, `waxed_weathered_copper_chain`, `waxed_weathered_copper_chest`, `waxed_weathered_copper_door`, `waxed_weathered_copper_golem_statue`, `waxed_weathered_copper_grate`
- `waxed_weathered_copper_lantern`, `waxed_weathered_copper_trapdoor`, `waxed_weathered_cut_copper`, `waxed_weathered_cut_copper_slab`, `waxed_weathered_cut_copper_stairs`, `waxed_weathered_lightning_rod`, `weathered_chiseled_copper`, `weathered_copper`
- `weathered_copper_bars`, `weathered_copper_bulb`, `weathered_copper_chain`, `weathered_copper_chest`, `weathered_copper_door`, `weathered_copper_golem_statue`, `weathered_copper_grate`, `weathered_copper_lantern`
- `weathered_copper_trapdoor`, `weathered_cut_copper`, `weathered_cut_copper_slab`, `weathered_cut_copper_stairs`, `weathered_lightning_rod`, `white_bed`, `white_candle`, `white_candle_cake`
- `white_concrete_slab`, `white_concrete_stairs`, `white_glazed_terracotta`, `white_shulker_box`, `white_wool_slab`, `white_wool_stairs`, `wildflowers`, `wither_skeleton_skull`
- `wither_skeleton_wall_skull`, `yellow_bed`, `yellow_candle`, `yellow_candle_cake`, `yellow_concrete_slab`, `yellow_concrete_stairs`, `yellow_glazed_terracotta`, `yellow_poplar_leaves`
- `yellow_shulker_box`, `yellow_wool_slab`, `yellow_wool_stairs`, `zombie_head`, `zombie_wall_head`

</details>

<details>
<summary>Missing item registrations also listed as blocks (593)</summary>

This is the exact item subset of the missing-block list, so no missing item is implied only by a family name.

- `acacia_button`, `acacia_hanging_sign`, `acacia_pressure_plate`, `acacia_sapling`, `acacia_shelf`, `acacia_sign`, `acacia_wood`, `activator_rail`
- `andesite_wall`, `bamboo_block`, `bamboo_button`, `bamboo_door`, `bamboo_fence`, `bamboo_fence_gate`, `bamboo_hanging_sign`, `bamboo_mosaic`
- `bamboo_mosaic_slab`, `bamboo_mosaic_stairs`, `bamboo_planks`, `bamboo_pressure_plate`, `bamboo_shelf`, `bamboo_sign`, `bamboo_slab`, `bamboo_stairs`
- `bamboo_trapdoor`, `barrier`, `beacon`, `bee_nest`, `big_dripleaf`, `birch_button`, `birch_hanging_sign`, `birch_pressure_plate`
- `birch_shelf`, `birch_sign`, `birch_wood`, `black_bed`, `black_candle`, `black_concrete_slab`, `black_concrete_stairs`, `black_glazed_terracotta`
- `black_shulker_box`, `black_wool_slab`, `black_wool_stairs`, `blackstone_wall`, `blue_bed`, `blue_candle`, `blue_concrete_slab`, `blue_concrete_stairs`
- `blue_glazed_terracotta`, `blue_shulker_box`, `blue_wool_slab`, `blue_wool_stairs`, `brick_wall`, `brown_bed`, `brown_candle`, `brown_concrete_slab`
- `brown_concrete_stairs`, `brown_glazed_terracotta`, `brown_shulker_box`, `brown_wool_slab`, `brown_wool_stairs`, `bush`, `cactus_flower`, `calibrated_sculk_sensor`
- `candle`, `carved_pumpkin`, `chain_command_block`, `cherry_button`, `cherry_hanging_sign`, `cherry_pressure_plate`, `cherry_shelf`, `cherry_sign`
- `cherry_wood`, `chiseled_bookshelf`, `chiseled_cinnabar`, `chiseled_copper`, `chiseled_deepslate`, `chiseled_nether_bricks`, `chiseled_polished_blackstone`, `chiseled_red_sandstone`
- `chiseled_resin_bricks`, `chiseled_sulfur`, `chiseled_tuff`, `chiseled_tuff_bricks`, `cinnabar`, `cinnabar_brick_slab`, `cinnabar_brick_stairs`, `cinnabar_brick_wall`
- `cinnabar_bricks`, `cinnabar_slab`, `cinnabar_stairs`, `cinnabar_wall`, `closed_eyeblossom`, `coal_block`, `cobbled_deepslate_wall`, `command_block`
- `comparator`, `conduit`, `copper_bars`, `copper_bulb`, `copper_chain`, `copper_chest`, `copper_door`, `copper_golem_statue`
- `copper_grate`, `copper_lantern`, `copper_torch`, `copper_trapdoor`, `cracked_deepslate_bricks`, `cracked_deepslate_tiles`, `cracked_polished_blackstone_bricks`, `crafter`
- `creaking_heart`, `creeper_head`, `crimson_button`, `crimson_hanging_sign`, `crimson_hyphae`, `crimson_pressure_plate`, `crimson_shelf`, `crimson_sign`
- `cut_copper`, `cut_copper_slab`, `cut_copper_stairs`, `cut_red_sandstone_slab`, `cut_sandstone_slab`, `cyan_bed`, `cyan_candle`, `cyan_concrete_slab`
- `cyan_concrete_stairs`, `cyan_glazed_terracotta`, `cyan_shulker_box`, `cyan_wool_slab`, `cyan_wool_stairs`, `dark_oak_button`, `dark_oak_hanging_sign`, `dark_oak_pressure_plate`
- `dark_oak_shelf`, `dark_oak_sign`, `dark_oak_wood`, `daylight_detector`, `dead_brain_coral`, `dead_brain_coral_block`, `dead_brain_coral_fan`, `dead_bubble_coral`
- `dead_bubble_coral_block`, `dead_bubble_coral_fan`, `dead_fire_coral`, `dead_fire_coral_block`, `dead_fire_coral_fan`, `dead_horn_coral`, `dead_horn_coral_block`, `dead_horn_coral_fan`
- `dead_tube_coral`, `dead_tube_coral_block`, `dead_tube_coral_fan`, `decorated_pot`, `deepslate_brick_wall`, `deepslate_tile_wall`, `detector_rail`, `diorite_wall`
- `dragon_head`, `dried_ghast`, `dropper`, `end_stone_brick_wall`, `ender_chest`, `exposed_chiseled_copper`, `exposed_copper`, `exposed_copper_bars`
- `exposed_copper_bulb`, `exposed_copper_chain`, `exposed_copper_chest`, `exposed_copper_door`, `exposed_copper_golem_statue`, `exposed_copper_grate`, `exposed_copper_lantern`, `exposed_copper_trapdoor`
- `exposed_cut_copper`, `exposed_cut_copper_slab`, `exposed_cut_copper_stairs`, `exposed_lightning_rod`, `firefly_bush`, `flower_pot`, `frogspawn`, `golden_dandelion`
- `granite_wall`, `gray_bed`, `gray_candle`, `gray_concrete_slab`, `gray_concrete_stairs`, `gray_glazed_terracotta`, `gray_shulker_box`, `gray_wool_slab`
- `gray_wool_stairs`, `green_bed`, `green_candle`, `green_concrete_slab`, `green_concrete_stairs`, `green_glazed_terracotta`, `green_shulker_box`, `green_wool_slab`
- `green_wool_stairs`, `heavy_weighted_pressure_plate`, `honey_block`, `honeycomb_block`, `hopper`, `infested_chiseled_stone_bricks`, `infested_cobblestone`, `infested_cracked_stone_bricks`
- `infested_deepslate`, `infested_mossy_stone_bricks`, `infested_stone`, `infested_stone_bricks`, `iron_door`, `iron_trapdoor`, `jigsaw`, `jungle_button`
- `jungle_hanging_sign`, `jungle_pressure_plate`, `jungle_shelf`, `jungle_sign`, `jungle_wood`, `lapis_block`, `large_amethyst_bud`, `leaf_litter`
- `lever`, `light`, `light_blue_bed`, `light_blue_candle`, `light_blue_concrete_slab`, `light_blue_concrete_stairs`, `light_blue_glazed_terracotta`, `light_blue_shulker_box`
- `light_blue_wool_slab`, `light_blue_wool_stairs`, `light_gray_bed`, `light_gray_candle`, `light_gray_concrete_slab`, `light_gray_concrete_stairs`, `light_gray_glazed_terracotta`, `light_gray_shulker_box`
- `light_gray_wool_slab`, `light_gray_wool_stairs`, `light_weighted_pressure_plate`, `lightning_rod`, `lime_bed`, `lime_candle`, `lime_concrete_slab`, `lime_concrete_stairs`
- `lime_glazed_terracotta`, `lime_shulker_box`, `lime_wool_slab`, `lime_wool_stairs`, `magenta_bed`, `magenta_candle`, `magenta_concrete_slab`, `magenta_concrete_stairs`
- `magenta_glazed_terracotta`, `magenta_shulker_box`, `magenta_wool_slab`, `magenta_wool_stairs`, `mangrove_button`, `mangrove_hanging_sign`, `mangrove_pressure_plate`, `mangrove_shelf`
- `mangrove_sign`, `mangrove_wood`, `medium_amethyst_bud`, `mossy_cobblestone_wall`, `mossy_stone_brick_wall`, `mud_brick_slab`, `mud_brick_stairs`, `mud_brick_wall`
- `muddy_mangrove_roots`, `nether_brick_wall`, `netherite_block`, `oak_button`, `oak_hanging_sign`, `oak_pressure_plate`, `oak_shelf`, `oak_sign`
- `oak_wood`, `observer`, `ochre_froglight`, `open_eyeblossom`, `orange_bed`, `orange_candle`, `orange_concrete_slab`, `orange_concrete_stairs`
- `orange_glazed_terracotta`, `orange_poplar_leaves`, `orange_shulker_box`, `orange_tulip`, `orange_wool_slab`, `orange_wool_stairs`, `oxidized_chiseled_copper`, `oxidized_copper`
- `oxidized_copper_bars`, `oxidized_copper_bulb`, `oxidized_copper_chain`, `oxidized_copper_chest`, `oxidized_copper_door`, `oxidized_copper_golem_statue`, `oxidized_copper_grate`, `oxidized_copper_lantern`
- `oxidized_copper_trapdoor`, `oxidized_cut_copper`, `oxidized_cut_copper_slab`, `oxidized_cut_copper_stairs`, `oxidized_lightning_rod`, `pale_hanging_moss`, `pale_moss_block`, `pale_moss_carpet`
- `pale_oak_button`, `pale_oak_hanging_sign`, `pale_oak_pressure_plate`, `pale_oak_shelf`, `pale_oak_sign`, `pale_oak_wood`, `pearlescent_froglight`, `petrified_oak_slab`
- `piglin_head`, `pink_bed`, `pink_candle`, `pink_concrete_slab`, `pink_concrete_stairs`, `pink_glazed_terracotta`, `pink_shulker_box`, `pink_wool_slab`
- `pink_wool_stairs`, `player_head`, `polished_andesite`, `polished_andesite_slab`, `polished_andesite_stairs`, `polished_blackstone`, `polished_blackstone_brick_wall`, `polished_blackstone_button`
- `polished_blackstone_pressure_plate`, `polished_blackstone_slab`, `polished_blackstone_stairs`, `polished_blackstone_wall`, `polished_cinnabar`, `polished_cinnabar_slab`, `polished_cinnabar_stairs`, `polished_cinnabar_wall`
- `polished_deepslate_wall`, `polished_diorite`, `polished_diorite_slab`, `polished_diorite_stairs`, `polished_granite`, `polished_granite_slab`, `polished_granite_stairs`, `polished_sulfur`
- `polished_sulfur_slab`, `polished_sulfur_stairs`, `polished_sulfur_wall`, `polished_tuff`, `polished_tuff_slab`, `polished_tuff_stairs`, `polished_tuff_wall`, `poplar_button`
- `poplar_door`, `poplar_fence`, `poplar_fence_gate`, `poplar_hanging_sign`, `poplar_log`, `poplar_planks`, `poplar_pressure_plate`, `poplar_sapling`
- `poplar_shelf`, `poplar_sign`, `poplar_slab`, `poplar_stairs`, `poplar_trapdoor`, `poplar_wood`, `potent_sulfur`, `powered_rail`
- `prismarine_wall`, `purple_bed`, `purple_candle`, `purple_concrete_slab`, `purple_concrete_stairs`, `purple_glazed_terracotta`, `purple_shulker_box`, `purple_wool_slab`
- `purple_wool_stairs`, `quartz_bricks`, `raw_copper_block`, `raw_gold_block`, `raw_iron_block`, `red_candle`, `red_concrete_slab`, `red_concrete_stairs`
- `red_glazed_terracotta`, `red_nether_brick_wall`, `red_poplar_leaves`, `red_sandstone_wall`, `red_shrub`, `red_shulker_box`, `red_wool_slab`, `red_wool_stairs`
- `redstone_block`, `redstone_lamp`, `redstone_torch`, `repeater`, `repeating_command_block`, `resin_block`, `resin_brick_slab`, `resin_brick_stairs`
- `resin_brick_wall`, `resin_bricks`, `resin_clump`, `respawn_anchor`, `sandstone_wall`, `sculk_sensor`, `sculk_shrieker`, `sculk_vein`
- `shelf_mushroom`, `short_dry_grass`, `shulker_box`, `skeleton_skull`, `slime_block`, `small_amethyst_bud`, `small_dripleaf`, `smooth_quartz`
- `smooth_quartz_slab`, `smooth_quartz_stairs`, `smooth_red_sandstone_slab`, `smooth_red_sandstone_stairs`, `sniffer_egg`, `soul_campfire`, `spruce_button`, `spruce_hanging_sign`
- `spruce_pressure_plate`, `spruce_shelf`, `spruce_sign`, `spruce_wood`, `sticky_piston`, `stone_button`, `straw_bed`, `stripped_acacia_log`
- `stripped_acacia_wood`, `stripped_bamboo_block`, `stripped_birch_log`, `stripped_birch_wood`, `stripped_cherry_log`, `stripped_cherry_wood`, `stripped_crimson_hyphae`, `stripped_crimson_stem`
- `stripped_dark_oak_log`, `stripped_dark_oak_wood`, `stripped_jungle_log`, `stripped_jungle_wood`, `stripped_mangrove_log`, `stripped_mangrove_wood`, `stripped_oak_log`, `stripped_oak_wood`
- `stripped_pale_oak_log`, `stripped_pale_oak_wood`, `stripped_poplar_log`, `stripped_poplar_wood`, `stripped_spruce_log`, `stripped_spruce_wood`, `stripped_warped_hyphae`, `stripped_warped_stem`
- `structure_block`, `structure_void`, `sulfur`, `sulfur_brick_slab`, `sulfur_brick_stairs`, `sulfur_brick_wall`, `sulfur_bricks`, `sulfur_slab`
- `sulfur_spike`, `sulfur_stairs`, `sulfur_wall`, `suspicious_gravel`, `suspicious_sand`, `tall_dry_grass`, `test_block`, `test_instance_block`
- `tinted_glass`, `trapped_chest`, `trial_spawner`, `tuff_brick_slab`, `tuff_brick_stairs`, `tuff_brick_wall`, `tuff_bricks`, `tuff_slab`
- `tuff_stairs`, `tuff_wall`, `turtle_egg`, `vault`, `verdant_froglight`, `warped_button`, `warped_hanging_sign`, `warped_hyphae`
- `warped_pressure_plate`, `warped_shelf`, `warped_sign`, `waxed_chiseled_copper`, `waxed_copper_bars`, `waxed_copper_block`, `waxed_copper_bulb`, `waxed_copper_chain`
- `waxed_copper_chest`, `waxed_copper_door`, `waxed_copper_golem_statue`, `waxed_copper_grate`, `waxed_copper_lantern`, `waxed_copper_trapdoor`, `waxed_cut_copper`, `waxed_cut_copper_slab`
- `waxed_cut_copper_stairs`, `waxed_exposed_chiseled_copper`, `waxed_exposed_copper`, `waxed_exposed_copper_bars`, `waxed_exposed_copper_bulb`, `waxed_exposed_copper_chain`, `waxed_exposed_copper_chest`, `waxed_exposed_copper_door`
- `waxed_exposed_copper_golem_statue`, `waxed_exposed_copper_grate`, `waxed_exposed_copper_lantern`, `waxed_exposed_copper_trapdoor`, `waxed_exposed_cut_copper`, `waxed_exposed_cut_copper_slab`, `waxed_exposed_cut_copper_stairs`, `waxed_exposed_lightning_rod`
- `waxed_lightning_rod`, `waxed_oxidized_chiseled_copper`, `waxed_oxidized_copper`, `waxed_oxidized_copper_bars`, `waxed_oxidized_copper_bulb`, `waxed_oxidized_copper_chain`, `waxed_oxidized_copper_chest`, `waxed_oxidized_copper_door`
- `waxed_oxidized_copper_golem_statue`, `waxed_oxidized_copper_grate`, `waxed_oxidized_copper_lantern`, `waxed_oxidized_copper_trapdoor`, `waxed_oxidized_cut_copper`, `waxed_oxidized_cut_copper_slab`, `waxed_oxidized_cut_copper_stairs`, `waxed_oxidized_lightning_rod`
- `waxed_weathered_chiseled_copper`, `waxed_weathered_copper`, `waxed_weathered_copper_bars`, `waxed_weathered_copper_bulb`, `waxed_weathered_copper_chain`, `waxed_weathered_copper_chest`, `waxed_weathered_copper_door`, `waxed_weathered_copper_golem_statue`
- `waxed_weathered_copper_grate`, `waxed_weathered_copper_lantern`, `waxed_weathered_copper_trapdoor`, `waxed_weathered_cut_copper`, `waxed_weathered_cut_copper_slab`, `waxed_weathered_cut_copper_stairs`, `waxed_weathered_lightning_rod`, `weathered_chiseled_copper`
- `weathered_copper`, `weathered_copper_bars`, `weathered_copper_bulb`, `weathered_copper_chain`, `weathered_copper_chest`, `weathered_copper_door`, `weathered_copper_golem_statue`, `weathered_copper_grate`
- `weathered_copper_lantern`, `weathered_copper_trapdoor`, `weathered_cut_copper`, `weathered_cut_copper_slab`, `weathered_cut_copper_stairs`, `weathered_lightning_rod`, `white_bed`, `white_candle`
- `white_concrete_slab`, `white_concrete_stairs`, `white_glazed_terracotta`, `white_shulker_box`, `white_wool_slab`, `white_wool_stairs`, `wildflowers`, `yellow_bed`
- `yellow_candle`, `yellow_concrete_slab`, `yellow_concrete_stairs`, `yellow_glazed_terracotta`, `yellow_poplar_leaves`, `yellow_shulker_box`, `yellow_wool_slab`, `yellow_wool_stairs`
- `zombie_head`

</details>

<details>
<summary>Additional missing item registrations (324)</summary>

Includes spawn eggs, tools, vehicles, consumables, templates, sherds, music discs and equipment variants. Spawn eggs for an already implemented mob remain separate missing items.

- `abandoned_camp_map`, `acacia_boat`, `acacia_chest_boat`, `air`, `allay_spawn_egg`, `angler_pottery_sherd`, `archer_pottery_sherd`, `armadillo_spawn_egg`
- `armor_stand`, `arms_up_pottery_sherd`, `axolotl_spawn_egg`, `bamboo_chest_raft`, `bamboo_raft`, `bat_spawn_egg`, `bee_spawn_egg`, `beetroot_soup`
- `birch_boat`, `birch_chest_boat`, `black_bundle`, `black_cushion`, `black_harness`, `blade_pottery_sherd`, `blaze_spawn_egg`, `blue_bundle`
- `blue_cushion`, `blue_egg`, `blue_harness`, `bogged_spawn_egg`, `bolt_armor_trim_smithing_template`, `bordure_indented_banner_pattern`, `breeze_spawn_egg`, `brewer_pottery_sherd`
- `brown_bundle`, `brown_cushion`, `brown_egg`, `brown_harness`, `brush`, `bundle`, `buried_ancient_city_map`, `buried_mineshaft_map`
- `buried_treasure_map`, `buried_trial_chambers_map`, `burn_pottery_sherd`, `camel_husk_spawn_egg`, `camel_spawn_egg`, `cat_spawn_egg`, `cave_spider_spawn_egg`, `cherry_boat`
- `cherry_chest_boat`, `chest_minecart`, `chicken_spawn_egg`, `chorus_plant`, `coast_armor_trim_smithing_template`, `cod_spawn_egg`, `command_block_minecart`, `copper_axe`
- `copper_boots`, `copper_chestplate`, `copper_golem_spawn_egg`, `copper_helmet`, `copper_hoe`, `copper_horse_armor`, `copper_leggings`, `copper_nautilus_armor`
- `copper_nugget`, `copper_pickaxe`, `copper_shovel`, `copper_spear`, `copper_sword`, `cow_spawn_egg`, `creaking_spawn_egg`, `creeper_banner_pattern`
- `creeper_spawn_egg`, `cyan_bundle`, `cyan_cushion`, `cyan_harness`, `danger_pottery_sherd`, `dark_oak_boat`, `dark_oak_chest_boat`, `debug_stick`
- `desert_pyramid_map`, `desert_village_map`, `diamond_nautilus_armor`, `diamond_spear`, `dirt_path`, `disc_fragment_5`, `dolphin_spawn_egg`, `donkey_spawn_egg`
- `drowned_spawn_egg`, `dune_armor_trim_smithing_template`, `echo_shard`, `elder_guardian_spawn_egg`, `enchanted_golden_apple`, `ender_dragon_spawn_egg`, `ender_eye`, `enderman_spawn_egg`
- `endermite_spawn_egg`, `evoker_spawn_egg`, `explorer_pottery_sherd`, `eye_armor_trim_smithing_template`, `farmland`, `fermented_spider_eye`, `field_masoned_banner_pattern`, `filled_map`
- `firework_rocket`, `firework_star`, `flow_armor_trim_smithing_template`, `flow_banner_pattern`, `flow_pottery_sherd`, `flower_banner_pattern`, `fox_spawn_egg`, `friend_pottery_sherd`
- `frog_spawn_egg`, `furnace_minecart`, `ghast_spawn_egg`, `glow_item_frame`, `glow_squid_spawn_egg`, `glowstone_dust`, `goat_spawn_egg`, `golden_nautilus_armor`
- `golden_spear`, `gray_bundle`, `gray_cushion`, `gray_harness`, `green_bundle`, `green_cushion`, `green_harness`, `guardian_spawn_egg`
- `guster_banner_pattern`, `guster_pottery_sherd`, `happy_ghast_spawn_egg`, `heart_pottery_sherd`, `heartbreak_pottery_sherd`, `hoglin_spawn_egg`, `honey_bottle`, `hopper_minecart`
- `horse_spawn_egg`, `host_armor_trim_smithing_template`, `howl_pottery_sherd`, `husk_spawn_egg`, `iron_golem_spawn_egg`, `iron_nautilus_armor`, `iron_spear`, `jungle_boat`
- `jungle_chest_boat`, `jungle_pyramid_map`, `kelp`, `knowledge_book`, `large_fern`, `light_blue_bundle`, `light_blue_cushion`, `light_blue_harness`
- `light_gray_bundle`, `light_gray_cushion`, `light_gray_harness`, `lime_bundle`, `lime_cushion`, `lime_harness`, `lingering_potion`, `llama_spawn_egg`
- `magenta_bundle`, `magenta_cushion`, `magenta_harness`, `magma_cube_spawn_egg`, `mangrove_boat`, `mangrove_chest_boat`, `minecart`, `miner_pottery_sherd`
- `mojang_banner_pattern`, `mooshroom_spawn_egg`, `mourner_pottery_sherd`, `mule_spawn_egg`, `music_disc_11`, `music_disc_13`, `music_disc_5`, `music_disc_blocks`
- `music_disc_bounce`, `music_disc_cat`, `music_disc_chirp`, `music_disc_creator`, `music_disc_creator_music_box`, `music_disc_far`, `music_disc_lava_chicken`, `music_disc_mall`
- `music_disc_mellohi`, `music_disc_otherside`, `music_disc_pigstep`, `music_disc_precipice`, `music_disc_relic`, `music_disc_stal`, `music_disc_strad`, `music_disc_tears`
- `music_disc_wait`, `music_disc_ward`, `nautilus_spawn_egg`, `netherite_horse_armor`, `netherite_nautilus_armor`, `netherite_spear`, `netherite_upgrade_smithing_template`, `oak_boat`
- `oak_chest_boat`, `ocean_monument_map`, `ocelot_spawn_egg`, `ominous_bottle`, `ominous_trial_key`, `orange_bundle`, `orange_cushion`, `orange_harness`
- `pale_oak_boat`, `pale_oak_chest_boat`, `panda_spawn_egg`, `parched_spawn_egg`, `parrot_spawn_egg`, `phantom_spawn_egg`, `pig_spawn_egg`, `piglin_banner_pattern`
- `piglin_brute_spawn_egg`, `piglin_spawn_egg`, `pillager_spawn_egg`, `pink_bundle`, `pink_cushion`, `pink_harness`, `pitcher_pod`, `plains_village_map`
- `plenty_pottery_sherd`, `poisonous_potato`, `polar_bear_spawn_egg`, `poplar_boat`, `poplar_chest_boat`, `potion`, `powder_snow_bucket`, `prize_pottery_sherd`
- `pufferfish_spawn_egg`, `purple_bundle`, `purple_cushion`, `purple_harness`, `rabbit_spawn_egg`, `raiser_armor_trim_smithing_template`, `ravager_spawn_egg`, `recovery_compass`
- `red_bundle`, `red_cushion`, `red_harness`, `resin_brick`, `rib_armor_trim_smithing_template`, `salmon_spawn_egg`, `savanna_village_map`, `scrape_pottery_sherd`
- `sentry_armor_trim_smithing_template`, `shaper_armor_trim_smithing_template`, `sheaf_pottery_sherd`, `sheep_spawn_egg`, `shelter_pottery_sherd`, `shulker_spawn_egg`, `silence_armor_trim_smithing_template`, `silverfish_spawn_egg`
- `skeleton_horse_spawn_egg`, `skeleton_spawn_egg`, `skull_banner_pattern`, `skull_pottery_sherd`, `slime_spawn_egg`, `sniffer_spawn_egg`, `snort_pottery_sherd`, `snout_armor_trim_smithing_template`
- `snow_golem_spawn_egg`, `snowball`, `snowy_village_map`, `spectral_arrow`, `spider_spawn_egg`, `spire_armor_trim_smithing_template`, `splash_potion`, `spruce_boat`
- `spruce_chest_boat`, `spyglass`, `squid_spawn_egg`, `stone_spear`, `stray_spawn_egg`, `strider_spawn_egg`, `sulfur_cube_bucket`, `sulfur_cube_spawn_egg`
- `swamp_hut_map`, `tadpole_spawn_egg`, `taiga_village_map`, `tide_armor_trim_smithing_template`, `tipped_arrow`, `tnt_minecart`, `torchflower_seeds`, `trader_llama_spawn_egg`
- `trial_key`, `tropical_fish_spawn_egg`, `turtle_helmet`, `turtle_spawn_egg`, `vex_armor_trim_smithing_template`, `vex_spawn_egg`, `villager_spawn_egg`, `vindicator_spawn_egg`
- `wandering_trader_spawn_egg`, `ward_armor_trim_smithing_template`, `warden_spawn_egg`, `warm_ocean_ruins_map`, `warped_fungus_on_a_stick`, `wayfinder_armor_trim_smithing_template`, `white_bundle`, `white_cushion`
- `white_harness`, `wild_armor_trim_smithing_template`, `wind_charge`, `witch_spawn_egg`, `wither_skeleton_spawn_egg`, `wither_spawn_egg`, `wolf_armor`, `wolf_spawn_egg`
- `wooden_spear`, `woodland_mansion_map`, `written_book`, `yellow_bundle`, `yellow_cushion`, `yellow_harness`, `zoglin_spawn_egg`, `zombie_horse_spawn_egg`
- `zombie_nautilus_spawn_egg`, `zombie_spawn_egg`, `zombie_villager_spawn_egg`, `zombified_piglin_spawn_egg`

</details>

<details>
<summary>Missing ordinary mob kinds (30)</summary>

Absent from the declared MobKind/animal-kind set. Presence of related drops or a similar mob does not establish the entity.

- `allay`, `bogged`, `breeze`, `camel_husk`, `copper_golem`, `creaking`, `elder_guardian`, `endermite`
- `ghast`, `glow_squid`, `happy_ghast`, `hoglin`, `iron_golem`, `mooshroom`, `nautilus`, `parched`
- `phantom`, `piglin_brute`, `ravager`, `skeleton_horse`, `sniffer`, `snow_golem`, `strider`, `sulfur_cube`
- `vex`, `warden`, `wither`, `zoglin`, `zombie_horse`, `zombie_nautilus`

</details>

<details>
<summary>Command-only mob kinds absent from the local catalog (2)</summary>

These are not missing naturally spawning survival mobs.

- `giant`, `illusioner`

</details>

<details>
<summary>Other unmatched entity types (53)</summary>

Vehicles, projectiles, decorative/technical entities and effect clouds. Existing generic projectile or particle stand-ins are discussed in the checklist; a type name is not an exact behavior specification.

- `acacia_boat`, `acacia_chest_boat`, `area_effect_cloud`, `armor_stand`, `bamboo_chest_raft`, `bamboo_raft`, `birch_boat`, `birch_chest_boat`
- `block_display`, `breeze_wind_charge`, `cherry_boat`, `cherry_chest_boat`, `chest_minecart`, `command_block_minecart`, `cushion`, `dark_oak_boat`
- `dark_oak_chest_boat`, `egg`, `evoker_fangs`, `fireball`, `firework_rocket`, `furnace_minecart`, `glow_item_frame`, `hopper_minecart`
- `interaction`, `item_display`, `jungle_boat`, `jungle_chest_boat`, `lingering_potion`, `llama_spit`, `mangrove_boat`, `mangrove_chest_boat`
- `mannequin`, `marker`, `minecart`, `oak_boat`, `oak_chest_boat`, `ominous_item_spawner`, `pale_oak_boat`, `pale_oak_chest_boat`
- `poplar_boat`, `poplar_chest_boat`, `shulker_bullet`, `snowball`, `spawner_minecart`, `spectral_arrow`, `splash_potion`, `spruce_boat`
- `spruce_chest_boat`, `text_display`, `tnt_minecart`, `wind_charge`, `wither_skull`

</details>

<details>
<summary>Biomes without a local name equivalent (3)</summary>

The Void is a preset/debug-world biome; the other two are ordinary released world-generation additions.

- `dappled_forest`, `sulfur_caves`, `the_void`

</details>

<details>
<summary>Structures without a local family equivalent (20)</summary>

Other structure variants map to existing broad families but remain Partial until layout/placement/loot are checked. Monster rooms and desert wells are features, not necessarily entries in this registry.

- `abandoned_camp_bamboo_jungle`, `abandoned_camp_birch_forest`, `abandoned_camp_cherry_grove`, `abandoned_camp_dappled_forest`, `abandoned_camp_flower_forest`, `abandoned_camp_forest`, `abandoned_camp_meadow`, `abandoned_camp_old_growth_birch_forest`
- `abandoned_camp_old_growth_pine_taiga`, `abandoned_camp_old_growth_spruce_taiga`, `abandoned_camp_pale_garden`, `abandoned_camp_savanna`, `abandoned_camp_snowy_taiga`, `abandoned_camp_sparse_jungle`, `abandoned_camp_swamp`, `abandoned_camp_taiga`
- `abandoned_camp_windswept_forest`, `abandoned_camp_wooded_badlands`, `trail_ruins`, `trial_chambers`

</details>

<details>
<summary>Missing enchantment registrations (1)</summary>

Existing enchantments still require the effect/source checks above.

- `lunge`

</details>

<details>
<summary>Minecraft status-effect IDs needing a general engine (40)</summary>

This does not mean that hunger meters, natural healing, burning or an isolated mob slowdown are absent; they do not constitute the general timed-effect system.

- `absorption`, `bad_omen`, `blindness`, `breath_of_the_nautilus`, `conduit_power`, `darkness`, `dolphins_grace`, `fire_resistance`
- `glowing`, `haste`, `health_boost`, `hero_of_the_village`, `hunger`, `infested`, `instant_damage`, `instant_health`
- `invisibility`, `jump_boost`, `levitation`, `luck`, `mining_fatigue`, `nausea`, `night_vision`, `oozing`
- `poison`, `raid_omen`, `regeneration`, `resistance`, `saturation`, `slow_falling`, `slowness`, `speed`
- `strength`, `trial_omen`, `unluck`, `water_breathing`, `weakness`, `weaving`, `wind_charged`, `wither`

</details>

<details>
<summary>Potion definitions needing brewing/consumption support (46)</summary>

Water already exists as the water_bottle item. These are potion definitions/variants, not a claim that every potion has a unique registered item.

- `awkward`, `fire_resistance`, `harming`, `healing`, `infested`, `invisibility`, `leaping`, `long_fire_resistance`
- `long_invisibility`, `long_leaping`, `long_night_vision`, `long_poison`, `long_regeneration`, `long_slow_falling`, `long_slowness`, `long_strength`
- `long_swiftness`, `long_turtle_master`, `long_water_breathing`, `long_weakness`, `luck`, `mundane`, `night_vision`, `oozing`
- `poison`, `regeneration`, `slow_falling`, `slowness`, `strength`, `strong_harming`, `strong_healing`, `strong_leaping`
- `strong_poison`, `strong_regeneration`, `strong_slowness`, `strong_strength`, `strong_swiftness`, `strong_turtle_master`, `swiftness`, `thick`
- `turtle_master`, `water`, `water_breathing`, `weakness`, `weaving`, `wind_charged`

</details>

<details>
<summary>Menus without a corresponding local player interface (17)</summary>

Generic row-count containers count as unmatched layouts, not necessarily separate gameplay systems. Crafting, enchanting, anvil, grindstone, trading, furnace and 27/54-slot chest interfaces already exist.

- `beacon`, `blast_furnace`, `brewing_stand`, `cartography_table`, `crafter_3x3`, `generic_3x3`, `generic_9x1`, `generic_9x2`
- `generic_9x4`, `generic_9x5`, `hopper`, `lectern`, `loom`, `shulker_box`, `smithing`, `smoker`
- `stonecutter`

</details>

<details>
<summary>Block-entity types without a corresponding general implementation (41)</summary>

Some of these blocks exist as decoration or villager job sites. Registration is not inventory, active logic or saved block-entity data.

- `barrel`, `beacon`, `beehive`, `bell`, `blast_furnace`, `brewing_stand`, `brushable_block`, `calibrated_sculk_sensor`
- `chiseled_bookshelf`, `command_block`, `comparator`, `conduit`, `copper_golem_statue`, `crafter`, `creaking_heart`, `daylight_detector`
- `decorated_pot`, `dispenser`, `dropper`, `ender_chest`, `hanging_sign`, `hopper`, `jigsaw`, `jukebox`
- `lectern`, `piston`, `potent_sulfur`, `sculk_catalyst`, `sculk_sensor`, `sculk_shrieker`, `shelf`, `shulker_box`
- `sign`, `skull`, `smoker`, `structure_block`, `test_block`, `test_instance_block`, `trapped_chest`, `trial_spawner`
- `vault`

</details>

<details>
<summary>Non-recipe advancement IDs needing a progression system (126)</summary>

Recipe-unlock advancements are excluded from this display; recipe discovery is a separate checklist item.

- `adventure/adventuring_time`, `adventure/arbalistic`, `adventure/avoid_vibration`, `adventure/blowback`, `adventure/brush_armadillo`, `adventure/bullseye`, `adventure/craft_decorated_pot_using_only_sherds`, `adventure/crafters_crafting_crafters`
- `adventure/fall_from_world_height`, `adventure/heart_transplanter`, `adventure/hero_of_the_village`, `adventure/honey_block_slide`, `adventure/kill_a_mob`, `adventure/kill_all_mobs`, `adventure/kill_mob_near_sculk_catalyst`, `adventure/lighten_up`
- `adventure/lightning_rod_with_villager_no_fire`, `adventure/minecraft_trials_edition`, `adventure/ol_betsy`, `adventure/overoverkill`, `adventure/play_jukebox_in_meadows`, `adventure/read_power_of_chiseled_bookshelf`, `adventure/revaulting`, `adventure/root`
- `adventure/salvage_sherd`, `adventure/shoot_arrow`, `adventure/sleep_in_bed`, `adventure/sniper_duel`, `adventure/spear_many_mobs`, `adventure/spyglass_at_dragon`, `adventure/spyglass_at_ghast`, `adventure/spyglass_at_parrot`
- `adventure/summon_iron_golem`, `adventure/throw_trident`, `adventure/totem_of_undying`, `adventure/trade`, `adventure/trade_at_world_height`, `adventure/trim_with_all_exclusive_armor_patterns`, `adventure/trim_with_any_armor_pattern`, `adventure/two_birds_one_arrow`
- `adventure/under_lock_and_key`, `adventure/use_lodestone`, `adventure/very_very_frightening`, `adventure/voluntary_exile`, `adventure/walk_on_powder_snow_with_leather_boots`, `adventure/who_needs_rockets`, `adventure/whos_the_pillager_now`, `end/dragon_breath`
- `end/dragon_egg`, `end/elytra`, `end/enter_end_gateway`, `end/find_end_city`, `end/kill_dragon`, `end/levitate`, `end/respawn_dragon`, `end/root`
- `husbandry/allay_deliver_cake_to_note_block`, `husbandry/allay_deliver_item_to_player`, `husbandry/axolotl_in_a_bucket`, `husbandry/balanced_diet`, `husbandry/bred_all_animals`, `husbandry/breed_an_animal`, `husbandry/complete_catalogue`, `husbandry/feed_snifflet`
- `husbandry/fishy_business`, `husbandry/froglights`, `husbandry/kill_axolotl_target`, `husbandry/leash_all_frog_variants`, `husbandry/make_a_sign_glow`, `husbandry/obtain_netherite_hoe`, `husbandry/obtain_sniffer_egg`, `husbandry/place_dried_ghast_in_water`
- `husbandry/plant_any_sniffer_seed`, `husbandry/plant_seed`, `husbandry/remove_wolf_armor`, `husbandry/repair_wolf_armor`, `husbandry/ride_a_boat_with_a_goat`, `husbandry/root`, `husbandry/safely_harvest_honey`, `husbandry/silk_touch_nest`
- `husbandry/tactical_fishing`, `husbandry/tadpole_in_a_bucket`, `husbandry/tame_an_animal`, `husbandry/uh_oh`, `husbandry/wax_off`, `husbandry/wax_on`, `husbandry/whole_pack`, `nether/all_effects`
- `nether/all_potions`, `nether/brew_potion`, `nether/charge_respawn_anchor`, `nether/create_beacon`, `nether/create_full_beacon`, `nether/distract_piglin`, `nether/explore_nether`, `nether/fast_travel`
- `nether/find_bastion`, `nether/find_fortress`, `nether/get_wither_skull`, `nether/loot_bastion`, `nether/netherite_armor`, `nether/obtain_ancient_debris`, `nether/obtain_blaze_rod`, `nether/obtain_crying_obsidian`
- `nether/return_to_sender`, `nether/ride_strider`, `nether/ride_strider_in_overworld_lava`, `nether/root`, `nether/summon_wither`, `nether/uneasy_alliance`, `story/cure_zombie_villager`, `story/deflect_arrow`
- `story/enchant_item`, `story/enter_the_end`, `story/enter_the_nether`, `story/follow_ender_eye`, `story/form_obsidian`, `story/iron_tools`, `story/lava_bucket`, `story/mine_diamond`
- `story/mine_stone`, `story/obtain_armor`, `story/root`, `story/shiny_gear`, `story/smelt_iron`, `story/upgrade_tools`

</details>

<details>
<summary>Minecraft game-rule IDs not exposed as a complete configurable ruleset (59)</summary>

A matching hardcoded behavior or a realm PvP toggle is not the full game-rule interface. Individual rules need separate semantics/permission checks.

- `advance_time`, `advance_weather`, `allow_entering_nether_using_portals`, `block_drops`, `block_explosion_drop_decay`, `command_block_output`, `command_blocks_work`, `drowning_damage`
- `elytra_movement_check`, `ender_pearls_vanish_on_death`, `entity_drops`, `fall_damage`, `fire_damage`, `fire_spread_radius_around_player`, `forgive_dead_players`, `freeze_damage`
- `global_sound_events`, `immediate_respawn`, `keep_inventory`, `lava_source_conversion`, `limited_crafting`, `locator_bar`, `log_admin_commands`, `max_block_modifications`
- `max_command_forks`, `max_command_sequence_length`, `max_entity_cramming`, `max_minecart_speed`, `max_snow_accumulation_height`, `mob_drops`, `mob_explosion_drop_decay`, `mob_griefing`
- `natural_health_regeneration`, `player_movement_check`, `players_nether_portal_creative_delay`, `players_nether_portal_default_delay`, `players_sleeping_percentage`, `projectiles_can_break_blocks`, `pvp`, `raids`
- `random_tick_speed`, `reduced_debug_info`, `respawn_radius`, `send_command_feedback`, `show_advancement_messages`, `show_death_messages`, `spawn_mobs`, `spawn_monsters`
- `spawn_patrols`, `spawn_phantoms`, `spawn_wandering_traders`, `spawn_wardens`, `spawner_blocks_work`, `spectators_generate_chunks`, `spread_vines`, `tnt_explodes`
- `tnt_explosion_drop_decay`, `universal_anger`, `water_source_conversion`

</details>

<details>
<summary>Catalog warning: Minecraft block names with local item-only entries (12)</summary>

These are especially important false-positive matches in an item census: e.g. a registered cake/placeholder material may not be placeable or usable as its Minecraft block. Wheat is an intentional crop/item split: wheat_seeds already plants the crop; it is not a missing crop system.

- `cake`, `copper_block`, `dried_kelp_block`, `emerald_block`, `heavy_core`, `mud_bricks`, `packed_mud`, `pitcher_plant`
- `smooth_basalt`, `tripwire_hook`, `wheat`, `wither_skeleton_skull`

</details>

### Audit snapshot and refresh

Reference file SHA-256: `2e092bc461886f1af5a24727af4ba6a6839768a7cf2e1410b8cae495987f7dc0`. The versioned export was retrieved on 14 November 2026. The matching source used for this appendix is stored in [catalog-audit.json](catalog-audit.json) as reference ID arrays, local ID arrays, aliases and computed differences, so the counts can be inspected without a live web request.

Refresh by importing the live `defs`, `items`, `BIOMES`, `ANIMAL_KINDS`, `ENCHANT_IDS` and structure `REGISTRY`, parsing the literal additions to `MobKind`, fetching a named release export, and recomputing set differences with the aliases above. Then inspect interaction handlers, block updates, AI, saves and network paths manually. A string search or registry match alone is not enough to mark a behavior complete.

### Completion rule

For each checked feature, record the target edition/version, acquisition/recipe, placement or use, state transitions, damage/loot/XP, inventory edge cases, save/reload, unloaded-chunk/dimension behavior, rendering/audio, and multiplayer ownership/synchronization. Record remaining differences explicitly. Documentation-only auditing does not establish that existing gameplay passed runtime tests.
