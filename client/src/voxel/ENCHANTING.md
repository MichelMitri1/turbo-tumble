# Enchanting

The enchanting system follows Java Edition rules. The pure logic lives in [enchant.ts](enchant.ts): the registry, table offers, anvil, grindstone, XP curve and damage/protection formulas. Gameplay hooks are in `player.ts`, `entities.ts` and `sim.ts`. The UI is in `ui/screens.ts`, and the floating book in `render/table-books.ts`.

## Experience
- Level curve uses Java values: 2L+7 below level 16, 5L−38 from 16 to 30, 9L−158 above 30. The HUD shows the green bar and level number, which are hidden in creative.
- XP orbs come from:
  - mining ores
  - mobs killed by a player within the last 100 ticks
  - furnace output, paid out when it is taken
  - bottles o' enchanting (3–11 XP)
- Orbs split into Java sizes, merge, drift toward the player and play a chime. A level-up sound plays every 5 levels.
- On death the player drops `min(7 × level, 100)` XP.
- Mending repairs a random damaged equipped item at 2 durability per XP point before any XP is added.

## Enchanting table
- Bookshelves are counted in the 32 Java positions, up to 15. The block between a shelf and the table must be air or replaceable.
- Offer costs use `rand(1..8) + b/2 + rand(0..b)` for the top/middle/bottom slots. With 15 shelves the bottom slot is 30.
- Enchantments are picked by modified level (enchantability ±15%), by weight, and repeat while `rand(50) ≤ L`, respecting exclusivity groups. Treasure enchantments and curses are never offered.
- The player's enchantment seed fixes the offers until the next purchase. Each hover shows one clue enchantment, as in Java.
- Slot n costs n lapis and n levels. Books become enchanted books.
- The floating book bobs, turns to face a player within 3 blocks, opens and flips pages. Runes stream from powering shelves.

## Anvil
- Combines two items, or an item with a book. Can repair with material (25% per unit) and rename.
- Includes all of the following:
  - rarity multipliers, halved for books
  - prior-work penalty (2ⁿ−1)
  - "Too Expensive!" at 40 or more in survival; rename-only costs are capped at 39
  - incompatible-enchantment cost
- Each use has a 12% chance to chip the anvil (anvil → chipped → damaged → destroyed).
- Falling anvils deal 2 damage per block fallen, up to 40, and can chip on landing.

## Grindstone
- Removes every non-curse enchantment and pays back XP. Also combines two of the same item with the durability bonus.

## Effects
- **Melee:** Sharpness, Smite, Bane of Arthropods (adds Slowness), Knockback, Fire Aspect, Looting, Sweeping Edge (sweep attack), plus magic-crit particles.
- **Bow:** Power, Punch, Flame, and Infinity (arrows can't be picked up).
- **Armor:**
  - Protection, Fire, Blast and Projectile Protection, Feather Falling (EPF capped at 20). Blast Protection also reduces explosion knockback.
  - Thorns, Respiration, Aqua Affinity, Depth Strider, Frost Walker (frosted ice, magma immunity), Soul Speed (wears boots), Swift Sneak.
- **Fishing:** Luck of the Sea changes category weights; Lure shortens the wait. Fishing treasure supports Mending and the Java random-loot enchantment set. See [FISHING.md](FISHING.md).
- **Tools:** Efficiency (eff²+1), Silk Touch, Fortune (ore formula and gravel flint), Unbreaking.
- **Curses:**
  - Curse of Binding blocks taking armor off.
  - Curse of Vanishing deletes the item on death.
- **Glint:** enchanted items glint in slots, in hand and as dropped items. Tooltips show rarity colour, italic custom names and enchantment lines, with curses in red.
- **Loot:** chests roll enchanted books and gear with Java-style random enchantments.

## Crossbow, trident and mace
The pure numbers are in [combat.ts](combat.ts). Thrown tridents and lightning bolts are in [weapons.ts](weapons.ts).

- **Crossbow:**
  - Recipe: sticks, an iron ingot, string and a tripwire hook.
  - Hold right-click to draw. It takes 25 ticks, and Quick Charge removes 5 per level. The crossbow loads itself; click again to fire.
  - The sprite shows three draw stages and the loaded arrow. The hand uses Java's first-person charge and aim poses, and the tooltip shows "Projectile: [Arrow]".
  - Arrows are always critical (7–11 damage) and fly at 3.15 blocks/tick.
  - **Multishot** loads 3 arrows for the price of 1, fires them ±10° around the camera's up axis, uses 3 durability, and only the centre arrow can be picked up.
  - **Piercing** passes through level + 1 mobs.
- **Trident:**
  - Comes from drowned: 6.25% spawn holding one, and it drops 8.5% of the time (+1% per Looting level), already worn.
  - Melee does 9 damage.
  - Hold right-click at least 10 ticks, then release to throw. It does 8 damage, uses 0.05 gravity and 0.99 drag (in water too), bounces off what it hits and sticks in blocks.
  - A trident one use from breaking can't be thrown.
  - **Loyalty** returns it to the slot it was thrown from.
  - **Impaling** adds 2.5 per level against aquatic mobs.
  - **Channeling** calls lightning onto the target in a thunderstorm, under open sky.
  - **Riptide:**
    - Works only in water, or in rain under open sky.
    - Launches you at 3 × (1 + level) / 4, with a 20-tick spin attack doing 8 damage.
    - Riptide tridents can't be thrown.
- **Mace:**
  - Recipe: a heavy core above a breeze rod. 6 damage, 1.67 s attack cooldown, 500 durability.
  - **Smash attack**, when falling more than 1.5 blocks:
    - Adds 4 per block for the first 3 blocks, 2 per block up to 8, then 1 per block.
    - Cancels the fall and knocks nearby mobs back (double past 5 blocks).
  - **Density** adds 0.5 per block fallen per level.
  - **Breach** cuts the target's armor effectiveness by 15% per level. Zombies, drowned and zombified piglins wear Java's natural 2 armor.
  - **Wind Burst** throws you back up (about 8/12/16 blocks). Falling back to where you launched from costs no fall damage, so smashes can chain.
  - It accepts Smite, Bane of Arthropods and Fire Aspect at the anvil, but not Sharpness.
- **Drowned:**
  - Spawn on ocean floors (rivers more rarely) at night or in deep water.
  - Hunt players who are in water by day, and on land at night.
  - Swim at their target and throw their trident from range. They burn in daylight and drop copper ingots.
  - Zombies held underwater for 45 s become drowned.
- **Lightning:**
  - Thunder runs on its own Java-style timer, and a storm needs it together with rain.
  - During storms, bolts strike the ground around the player. Sky flashes now come only from real bolts.
  - A bolt does 5 damage and sets 8 s of fire to everything within 3 blocks, starts fires, turns pigs into zombified piglins and villagers into witches, and flickers 1–3 times.
- **Not like Java:** trial chambers, breezes and vaults don't exist yet. Heavy cores and breeze rods are found in ancient city chests, and breeze rods also in end city chests.

## Checks
- `node --import tsx tools/bh-enchant-test.ts`: registry, XP curve, table costs/offers, anvil and grindstone rules, Silk Touch/Fortune drops, stack merging, furnace XP.
- `node --import tsx tools/bh-weapons-test.ts`: crossbow charge/Multishot/damage/recipe, trident numbers, mace smash/Density/Breach/Wind Burst, drowned odds, loot.
- `SCRIPT=bh-scn-weapons.mjs node tools/bh-shots.mjs 'auto=1&r=2'`:
  - loading Multishot and Quick Charge, and a Piercing IV line
  - Impaling, Loyalty and Channeling, and a lightning conversion
  - Riptide in water versus on dry land
  - a mace smash with Wind Burst, and drowned
- `SCRIPT=bh-scn-enchant.mjs node tools/bh-shots.mjs 'auto=1&r=2'`: in-game table with 15 shelves, anvil rename/combine, grindstone, XP orbs from a kill, HUD glint and the book close-up.
