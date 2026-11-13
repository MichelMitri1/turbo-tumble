/**
 * Every game on the site. Adding one: give it a folder with its own index.html
 * (e.g. client/my-game/index.html), list that page in vite.config.ts, then add
 * an entry here.
 */
export interface GameEntry {
  id: string;
  title: string;
  tagline: string;
  /** Page URL; omitted while the game is still in the works. */
  href?: string;
  /** Short chips shown on the card. */
  tags: string[];
  /** Card art: a gameplay screenshot (16:9, in public/), or a big emoji over a two-colour gradient. */
  art: { image?: string; emoji: string; from: string; to: string };
}

export const GAMES: GameEntry[] = [
  {
    id: 'turbo-tumble',
    title: 'Turbo Tumble',
    tagline: 'Kart racing with items, 58 tracks in 14 Grand Prix cups — cannons, lifts, haunted manors, the Moon — and online races.',
    href: '/turbo-tumble/',
    tags: ['Racing', '1–4 local', 'Online'],
    art: { image: '/assets/hub/turbo-tumble.webp', emoji: '🏎️', from: '#ff8c1a', to: '#ff4f9a' },
  },
  {
    id: 'crownfall-arena',
    title: 'Crownfall Arena',
    tagline: 'Real-time 3D card battles: 122 animated cards, two lanes, three crowns.',
    href: '/arena-crown/',
    tags: ['Strategy', 'vs AI', 'Online · LAN', '122 cards'],
    art: { image: '/assets/hub/crownfall-arena.webp', emoji: '👑', from: '#3fd8ff', to: '#9b4dff' },
  },
  {
    id: 'kitten-kaboom',
    title: 'Kitten Kaboom',
    tagline: 'Draw cards, dodge kittens, survive Armageddon. The explosive party card game.',
    href: '/kitten-kaboom/',
    tags: ['Cards', 'vs Bots', 'Online · LAN', '2–5 players'],
    art: { image: '/assets/hub/kitten-kaboom.webp', emoji: '💣', from: '#ff8c1a', to: '#b0122c' },
  },
  {
    id: 'boostball',
    title: 'Boostball',
    tagline: 'Rocket-powered car soccer: boost, jump, flip, aerial. Real game physics at 120 Hz.',
    href: '/boostball/',
    tags: ['Sports', 'vs Bots', 'Online · LAN', 'PS4 pad'],
    art: { image: '/assets/hub/boostball.webp', emoji: '🚀', from: '#3d86ff', to: '#ff8a1f' },
  },
  {
    id: 'last-card',
    title: 'Last Card',
    tagline: 'Match colours, dump your hand, shout LAST CARD! The classic colour-matching card game.',
    href: '/last-card/',
    tags: ['Cards', 'vs Bots', 'Online · LAN', '2–8 players'],
    art: { image: '/assets/hub/last-card.webp', emoji: '🃏', from: '#e8262f', to: '#1f6fd6' },
  },
  {
    id: 'arba3meyeh',
    title: '400 · أربعمية',
    tagline: 'The Lebanese partnership trick-taker: bid your tricks, hearts are trump, first team to 41 wins.',
    href: '/arba3meyeh/',
    tags: ['Cards', 'vs Bots', 'Online · LAN', '2 v 2'],
    art: { image: '/assets/hub/arba3meyeh.webp', emoji: '♥️', from: '#0b4f2c', to: '#a3172b' },
  },
  {
    id: 'corner-pocket',
    title: 'Corner Pocket',
    tagline: '8-ball pool with real ball physics: spin, draw, follow, english. Pot your group, then the 8.',
    href: '/corner-pocket/',
    tags: ['Pool', 'vs Bot', 'Online · LAN', '1v1'],
    art: { image: '/assets/hub/corner-pocket.webp', emoji: '🎱', from: '#16854a', to: '#5a2a12' },
  },
  {
    id: 'zero-hour',
    title: 'Zero Hour',
    tagline: 'Fast multiplayer FPS: 18 guns, 16 perks, 10 killstreaks up to the Tactical Nuke, 14 maps, Hardpoint, 4-player splitscreen — plus round-based Zombies with the box, perks and Pack-a-Punch.',
    href: '/zero-hour/',
    tags: ['FPS', 'vs Bots', 'Zombies', 'Online · LAN', '9 v 9'],
    art: { image: '/assets/hub/zero-hour.webp', emoji: '🎯', from: '#3a4a2a', to: '#c4f24a' },
  },
  {
    id: 'jackaroo',
    title: 'Jackaroo',
    tagline: 'The Gulf marble race (جاكارو): play cards, hop marbles round a 3D wooden board, capture rivals, bring your team home.',
    href: '/jackaroo/',
    tags: ['Board', 'Teams 2v2', 'vs Bots', 'Online · LAN'],
    art: { image: '/assets/hub/jackaroo.webp', emoji: '🔵', from: '#8a4a1f', to: '#0d5c63' },
  },
  {
    id: 'matchday',
    title: 'Matchday 27',
    tagline: 'Eleven-a-side football: rated squads, FC-style passing and shooting, broadcast camera, crowd and commentary.',
    href: '/matchday/',
    tags: ['Football', 'vs CPU', 'Online · LAN', 'up to 4 v 4'],
    art: { image: '/assets/hub/matchday.webp', emoji: '⚽', from: '#0b6b2e', to: '#0a1f44' },
  },
  {
    id: 'starfall',
    title: 'Starfall',
    tagline: 'Do your tasks, find the bodies, vote out the impostor — or be one. 3 maps, 39 task minigames, vents and sabotages.',
    href: '/starfall/',
    tags: ['Social deduction', 'vs Bots', 'Online · LAN', '4–15 players'],
    art: { image: '/assets/hub/starfall.webp', emoji: '🧑‍🚀', from: '#132f4d', to: '#c51111' },
  },
  {
    id: 'starfall-3d',
    title: 'Starfall 3D',
    tagline: 'Starfall in first person: walk the corridors at eye level, do tasks, vent, vote — and play with 2D players online.',
    href: '/starfall-3d/',
    tags: ['First-person 3D', 'Social deduction', 'vs Bots', 'Online · LAN'],
    art: { image: '/assets/hub/starfall-3d.webp', emoji: '🧑‍🚀', from: '#1b2a4a', to: '#c51111' },
  },
  {
    id: 'velora',
    title: 'Velora: After Hours',
    tagline: 'Open-world crime sandbox: steal any car, shop for guns, rob stores, outrun 5-star police chases across Velora City.',
    href: '/velora/',
    tags: ['Open world', 'Cars · Guns · Cops', 'Third-person', 'Controller'],
    art: { image: '/assets/hub/velora.webp', emoji: '🌆', from: '#143e49', to: '#d9a45c' },
  },
  {
    id: 'padel',
    title: 'Padel',
    tagline: 'Regulation glass court, real rules and real racket shapes. Swing with your mouse: the stroke is the shot. Smash it por tres.',
    href: '/padel/',
    tags: ['Sports', 'vs Bots', 'Online · LAN', '2 v 2'],
    art: { image: '/assets/hub/padel.webp', emoji: '🎾', from: '#1e5fd6', to: '#0b2a4a' },
  },
  {
    id: 'darts',
    title: 'Darts',
    tagline: '501, Cricket and Around the Clock on a regulation board. Flick to throw, the referee calls every visit — ONE HUNDRED AND EIGHTY!',
    href: '/darts/',
    tags: ['Sports', 'vs Bots', 'Online · LAN', '1–4 players'],
    art: { image: '/assets/hub/darts.webp', emoji: '🎯', from: '#c8231e', to: '#0b0b0d' },
  },
  {
    id: 'sticky-jack',
    title: 'Sticky Jack',
    tagline: 'Suction darts tossed at the floor: land closest to the jack. Kiss for +2, jump a dart for +9 and send them back to zero — or stick one on the jack and win.',
    href: '/sticky-jack/',
    tags: ['Party', 'vs Bots', 'Online · LAN', '2–4 players'],
    art: { image: '/assets/hub/sticky-jack.webp', emoji: '🥢', from: '#ff5fa8', to: '#1b1430' },
  },
  {
    id: 'crumple-zone',
    title: 'Crumple Zone',
    tagline: 'Soft-body driving sandbox: every car is a node-and-beam structure at 2000 Hz. Real crumple zones, torn-off wheels, a banked oval, a mountain interstate with traffic, a desert.',
    href: '/crumple-zone/',
    tags: ['Driving sim', 'Soft-body', 'AI traffic', '3 maps'],
    art: { image: '/assets/hub/crumple-zone.webp', emoji: '💥', from: '#ff7a1a', to: '#1b1f26' },
  },
  {
    id: 'fizzbox',
    title: 'Fizzbox',
    tagline: 'Falling-sand chemistry lab in 2D or full 3D: 67 elements that melt, boil, burn, conduct and explode. Air pressure, heat flow, circuits, fission, life.',
    href: '/fizzbox/',
    tags: ['Sandbox', 'Physics', '2D · 3D', '67 elements'],
    art: { image: '/assets/hub/fizzbox.webp', emoji: '⚗️', from: '#7cf2c4', to: '#10131b' },
  },
  {
    id: 'bloodwork',
    title: 'Bloodwork',
    tagline: 'Gory ragdoll injury sandbox: a test subject with bones, organs, arteries and nerves. Shoot, stab, drop and blow him up, then watch him bleed out on the monitor. Zombie waves too.',
    href: '/bloodwork/',
    tags: ['Sandbox', 'Ragdoll', 'Gore', 'Zombies'],
    art: { image: '/assets/hub/bloodwork.webp', emoji: '🩸', from: '#c42020', to: '#0b0c0e' },
  },
  {
    id: 'hillbreaker',
    title: 'Hillbreaker',
    tagline: 'VR giant: smash the hillside for boulders, rip up trees, grab tiny villagers and throw it all. Bloodwork ragdolls break bones, lose limbs and bleed. Plays on screen too.',
    href: '/hillbreaker/',
    tags: ['VR', 'Sandbox', 'Ragdoll', 'Gore'],
    art: { image: '/assets/hub/hillbreaker.webp', emoji: '🗿', from: '#6d9a3e', to: '#2a1806' },
  },
  {
    id: 'blockhollow',
    title: 'Blockhollow',
    tagline: 'An endless voxel wilderness. Mine, craft, build a home, and survive the night. Seeded biomes, caves, creatures, and creative flight.',
    href: '/blockhollow/',
    tags: ['Survival', 'Creative', 'Voxel', 'Single player'],
    art: { emoji: '🌳', from: '#8caa59', to: '#263d29' },
  },
];
