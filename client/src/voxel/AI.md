# /ai — building with Claude

Type `/ai <what to build>` in chat (T, / or Enter; in single-player too). Example: `/ai build a two-storey spruce house with a balcony and a garden`.

- `/ai undo` puts back what the last build replaced. `/ai stop` stops a build in progress. `/ai` alone shows help.
- The build goes 3 blocks in front of you, lined up with the way you face, and rises from the bottom layer up over a few seconds.
- In a realm, everyone sees the blocks (they're normal edits), and chat shows "<name> asked the AI: …".
- Builds are free in survival too.

## How it works

1. `ai-build.ts` (client): `frameFor` snaps your facing to a compass direction and picks the origin. `terrain` sketches the ground heights around it. `askAi` POSTs the request, the block names (`aiBlocks`) and that sketch to `/bh/ai`.
2. `server/src/blockhollow/ai.ts`: calls Claude (`claude-haiku-5-5` by default, about 1¢ a build; effort medium, streamed) with a JSON-schema structured output. The plan is `{ say, ops: [{ op: fill|hollow|set|line, block, from, to, facing }] }` in the player's frame (x right, y up, z forward). The rules and the block list are prompt-cached; refusals use the server-side `fallbacks: "default"` on models that have it (not Haiku).
3. Client: `expand` turns the ops into world cells (leaves are made persistent; stairs, doors, beds, logs and furnaces get their facing; doors and beds get both halves). The `Builder` places about 40+ blocks a tick, clearing first and then bottom-up, and places door halves together.

## Setup

- The server needs `ANTHROPIC_API_KEY` (Render: Environment tab; locally: export it before `npm run dev`). Without it, `/ai` replies that it isn't set up.
- Optional: `BH_AI_MODEL` (default `claude-haiku-5-5`; `claude-sonnet-5-5` or `claude-opus-5-5` build better and cost more) and `BH_AI_PER_HOUR` (default 30 requests per address an hour; one at a time per address).
- Limits: 120 000 blocks per build, 64 blocks out sideways, -16..100 up and down.

## Tests

`SCRIPT=bh-scn-ai.mjs node tools/bh-shots.mjs 'auto=1&r=4'` builds a hand-written plan (no network), checks the door, walls, logs and base, undoes it, and checks the reply that the real command gets from the server.
