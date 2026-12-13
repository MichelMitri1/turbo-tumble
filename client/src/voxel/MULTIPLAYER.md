# Realms (multiplayer)

Realms are worlds stored on the game server, so friends can play in them together. Each realm has a 6-character code such as `K7QMZP`. Anyone with the code can join, up to 10 players at once.

## Playing

- **Online.** Open the live site and go to **Realms (Multiplayer)**, then **Create Realm**. The realm code appears in the pause menu (Esc). Friends open the same site and use **Realms → Join with Code**. After their first visit, the realm is listed under **Joined Realms**.
- **LAN.** Run `npm run lan` on one computer. Everyone on the same Wi-Fi opens the address shown in the Realms tab, e.g. `http://192.168.1.20:2567/blockhollow/`. Realms made on a LAN server are stored on that computer.
- **Controls.** T, Enter or / opens chat. Holding Tab shows the player list with the realm code.
- **Teleport to a friend.** Press Esc, then **Teleport to Player...**, and pick a name. This works across dimensions. If they're flying, you land on the ground under them. Everyone sees "Alice teleported to Bob" in chat.

## Whose world is whose

- Every browser gets a random player id and a name, stored in `localStorage` under `blockhollow-profile`. Change the name with **Name:** in the Realms tab.
- The Realms tab has two lists. **My Realms** are the realms this player id created; only the owner can delete them. **Joined Realms** are realms whose code this browser has used.
- Inside a realm, each player keeps their own inventory, XP, health, position, dimension, bed spawn and portal links. Leaving and rejoining puts the player back where they were.
- Singleplayer worlds are separate. They live in each browser's IndexedDB, so every person and every browser has its own list.
- The player id is tied to the browser. Clearing site data creates a new id, and that browser stops being the owner of its realms. The realms themselves stay on the server, and friends can still join them by code.

## How it works

| Piece | File |
|---|---|
| Protocol: messages and types, shared with the server | `net/protocol.ts` |
| Realm storage and the HTTP API (`GET/POST /bh/realms`, `POST /bh/realms/delete`) | `server/src/blockhollow/realms.ts` |
| Live room: clock, weather, relaying, authority election, sleep and saving | `server/src/rooms/BlockhollowRoom.ts` |
| Client glue: connection, puppets, block and container sync, chat | `net/mp.ts` |
| Other players' bodies and name tags | `net/avatar.ts` |
| Profile and realm list calls | `net/realms-api.ts` |

### The server

- It stores a realm as one JSON file. The file holds the seed, every block edit per dimension, containers, decorations, the mobs and items last uploaded for each dimension, each player's save, and the dragon.
- It runs the clock and weather, and checks whether every player in the Overworld is asleep.
- It doesn't simulate the world itself.

### Authority

- The player who has been in a dimension longest is its *authority*. The authority's browser runs that dimension's mobs, items, XP orbs, furnaces, campfires, crop and grass growth, fire spread, spawners, spawning and the dragon. It does this around every player in the dimension, because the authority also loads chunks around the other players.
- The authority sends a snapshot of all of these 10 times a second. Other players draw puppets that move to the snapshot positions.
- When a mob ticks, the game's "player" is set to whichever player is nearest that mob. This makes mobs chase, hurt and give pickups to the right person, and the hurt or the item reaches that person over the network.
- When other players hit, click (leads, buckets, shears, name tags, breeding, taming), trade with, drop items near, or spawn mobs, the request goes to the authority, which carries it out. For example, if you click a pig with a lead, the authority leashes it and replies that your lead was used up.
- When the authority leaves a dimension, they upload its mobs and items. The next player in that dimension takes over and turns their puppets into real mobs, with the same ids, names and trades.

### Shared state

- Block edits, container contents (checked every 5 ticks), decorations, explosions (each player takes their own blast damage) and lightning go to everyone in the same dimension. The server saves them.

### Hosting

- The server saves realm files to `REALMS_DIR`, which defaults to `server/data/realms` and is ignored by git.
- On Render's free plan the disk is wiped on every deploy and restart, so realms would be lost. To keep them, add a persistent disk and set `REALMS_DIR` to its mount path, for example `/var/data/realms`.

## Riding, PvP, projectiles and containers

- **Riding.**
  - When you mount a creature run by another player, it is handed to you while you ride, so it responds with no lag. Everyone else sees it move with you.
  - When you get off, it goes back with whatever changed, such as being tamed by riding or losing health.
  - Hits on a mount someone is riding go to the rider's copy.
- **PvP.**
  - It is chosen when the realm is created (on by default). The Realms list says "no PvP" when it's off, and the Tab list shows its state.
  - Melee uses the same charge, crit, Sharpness, Fire Aspect and mace-smash rules as hitting a mob, and arrows hit players in the way. Armor, Protection and shields apply on the victim's side.
  - Deaths are announced in chat, such as "Bob was slain by Alice".
- **Projectiles, falling blocks and lit TNT.**
  - Whoever runs one streams it, so others see a *ghost* that flies on the last known velocity and is corrected 10× a second (`net/ghost.ts`).
  - Ghosts never touch the world. The real blocks, damage and explosion arrive as their own messages.
- **Containers.**
  - Chests (both halves of a double chest) and furnaces are used by one player at a time. If someone else has one open, you see "Alice is using this".
  - The container's final state is sent before it is released, so the next person sees it up to date.
  - Whoever has a furnace open runs its smelting while it's open; otherwise the authority does. Breaking a container closes it for whoever is using it.

## Still different from a dedicated server

- Riding someone else's creature means you simulate it while riding, so a fast mount can briefly look ahead of or behind where the authority's world puts it.
- Campfire cooking slots are still last-write-wins between players, because there is no screen to lock. The authority's copy always ends up winning.
- Fishing bobbers and the fishing line are visible only to the person fishing.

## Tests

- **Browser:** `node tools/bh-mp-test.mjs` opens two browsers with separate profiles in one realm and checks:
  - authority roles, avatars, block edits both ways and puppet mobs
  - a hit reaching the authority, a lead click handled by the authority, and pickups going to the right player
  - item drops, chest sync and chat
  - handover when the authority leaves, and inventory and blocks kept after rejoining
  - separate authorities for the Overworld and the Nether
  - PvP from a punch and an arrow, with the arrow seen as a ghost
  - ghosts of falling sand and TNT, and the crater
  - the chest lock, with the next player seeing the last change
  - riding the host's horse 13 blocks and getting off, with the horse still tamed and named
- It needs the dev client on port 5199 and the game server on port 2567.
