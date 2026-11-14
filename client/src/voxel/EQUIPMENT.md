# Armor, offhand, shield and creature additions

The reference is the familiar Java combat/inventory system. The implementation uses original item skins, creature skins and synthesized sounds; this is not a complete 1:1 port of every Minecraft version or mechanic.

## Player equipment

- Helmet, chestplate, leggings and boots have dedicated, type-restricted inventory slots. Place gear there, shift-click from the player inventory, or right-click a held armor item to equip/swap it. The inventory doll and HUD armor row reflect equipped pieces.
- Leather, gold, iron and diamond sets use the standard shaped crafting layouts: 5 material for helmets, 8 chestplates, 7 leggings and 4 boots. Chainmail is available in Creative without a fabricated crafting recipe.
- Armor points, toughness and per-piece durability use the classic Java values. Protection uses `damage × (1 − min(20, max(armor/5, armor − damage/(2+toughness/4)))/25)`. Fall, drowning, starvation, suffocation and void damage bypass armor. Protected damage wears each equipped piece; broken equipment disappears.
- The offhand is a separate slot. F swaps it with the selected hotbar item. It renders on the left and has its own HUD slot. Block placement, buckets, equipping and food can fall back to the offhand when the main-hand item cannot perform that action. F also swaps a hovered inventory slot with the offhand.
- Shields craft from six planks and one iron ingot, have 336 durability, take five ticks to raise, slow movement while raised, and block attacks from the forward half-plane. Rear attacks and environmental damage get through. Blocking a hit of at least 3 damage costs `1 + floor(damage)` durability. Hold right mouse or crouch (Left Shift) to raise a shield in either hand. Crouch blocking takes priority over other hand actions; standing releases it unless right mouse remains held. The first-person shield is smaller and sits below and to the side of the crosshair. Block/container interaction keeps priority.
- Bow and arrow recipes support the skeleton combat system and player use. Holding right mouse charges a bow; release shoots using ammunition from inventory/offhand. Bows have durability, and player-fired arrows can be picked up after lodging in a block.
- The original 36 inventory indices remain unchanged. New slots 36–39 hold boots/leggings/chestplate/helmet; slot 40 is the offhand. Older saves expand with empty slots. Equipment drops on death and persists through ordinary save/reload, including durability.

## New creatures

- Skeletons: 20 health, bone and arrow drops, ranged attacks with a wind-up/cooldown and line-of-sight check, retreat/strafe behavior, and daylight burning. Arrows use swept player/mob intersections and the world's exact block-targeting ray to prevent passing through walls. Shields and armor handle projectile damage through the normal player damage path.
- Spiders: 16 health, eight articulated legs, red emissive eyes, wall climbing, string/occasional spider-eye drops, and daylight neutrality unless provoked or in darkness.
- Cod and salmon: 3 health, swimming with vertical steering and surface/obstacle avoidance, animated tails, flopping and suffocation on land, raw fish drops and furnace cooking. Natural groups spawn in ocean/river water with a separate population cap.
- Creature geometry/skin caches remain shared; model animation state and damage flash remain per entity.

## Reference and scope

Research included Mojang's [Chestplate](https://www.minecraft.net/en-us/article/taking-inventory--chestplate), [Helmet](https://www.minecraft.net/sv-se/article/taking-inventory--helmet), [Leggings](https://www.minecraft.net/pt-br/article/taking-inventory-leggings), [Boots](https://www.minecraft.net/en-us/article/taking-inventory--boots), and [Shield](https://www.minecraft.net/en-us/article/taking-inventory--shield) articles.

Netherite gear and a simplified crafting upgrade were added in the dimension pass; see [PROGRESSION.md](PROGRESSION.md). This does not implement a full smithing interface.

Enchanting was added later; see [ENCHANTING.md](ENCHANTING.md). This pass does not add dyeing, armor trims, turtle armor, copper armor, banner shields, axe shield-disabling, fish buckets, fishing, pufferfish/tropical fish, spider jockeys or equipment on naturally spawned skeletons. Mob AI/projectile spread and shield visuals are simplified; this should not be described as full Minecraft parity.

## Checks

- `node --import tsx tools/bh-equipment-test.ts`: armor recipes and stats, toughness/damage, shield facing/recipe, bow/arrows, old-save expansion, equipment durability preservation and fish cooking.
- `node --import tsx tools/blockhollow-test.ts`: existing terrain, inventory, crafting and gameplay checks.
- Browser: armor reduction/wear, front/rear shield hits, arrow blocking/wall collision, skeleton shooting, spider climbing, fish swimming, inventory slots, equipment save/reload and rendered shader validation.
- `npm run build`: TypeScript and production build.
