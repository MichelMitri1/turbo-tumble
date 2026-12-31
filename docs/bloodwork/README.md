# Bloodwork

A physics sandbox with eight people in a closed-down waterworks, plus a wave mode after dark. This page covers how it was
before the rebuild, how it works now, what is simplified, what was measured, and what is still wrong.
References and licences are in [REFERENCES.md](REFERENCES.md).

## Before and after

Same event, same moment, old version above and new version below. Moments: 0.1, 0.35, 0.8, 1.6, 3 and 6 seconds.

| Event | Stills | Film, before | Film, after |
|---|---|---|---|
| Shove to the chest, 90 N·s | [push.jpg](footage/push.jpg) | [normal](footage/before/push.webm), [slow](footage/before/push-slow.webm) | [normal](footage/after/push.webm), [slow](footage/after/push-slow.webm) |
| Hit in the thigh | [leg.jpg](footage/leg.jpg) | [normal](footage/before/leg.webm), [slow](footage/before/leg-slow.webm) | [normal](footage/after/leg.webm), [slow](footage/after/leg-slow.webm) |
| Hit in the chest | [chest.jpg](footage/chest.jpg) | [normal](footage/before/chest.webm), [slow](footage/before/chest-slow.webm) | [normal](footage/after/chest.webm), [slow](footage/after/chest-slow.webm) |

The "after" films show the first rebuild, before the firmer bodies and the gore described below.

Slow film runs at a fifth of normal speed in the new version and at the old game's own slow-motion setting in the old one.

## What was wrong

| Seen in the old version | Cause |
|---|---|
| A 90 N·s shove barely moved the person | Every body part was pulled to its place in the animation and had its weight carried, as long as one foot was near the ground. Where the weight was over the feet did not matter (`pinStep` in the old `ragdoll.ts`) |
| Hits had little weight | The same pull brought struck parts straight back to the animation |
| Bare, nearly identical figures in a white room | One body per sex, no clothing, and a room built from plain boxes in code |
| Long strings of drops across the floor | Some wounds gave off 260 drops a second, whatever the person was doing (`jets` in the old `blood.ts`) |
| Frames of 50 to 100 ms from four people up | Measured, but not traced to one cause before that code was replaced |

The old version already had catching steps and flinches that depended on the part hit. The rebuild keeps those ideas and makes them matter.

## Firm bodies and gore (31 December 2026)

The first rebuild was still too soft, and its blood was mild on purpose. Both changed on request. Stills: [damage.jpg](footage/gore/damage.jpg)
(close shotgun to the head and to the leg, heavy pistol to the chest, grenade at one metre; 0.1, 0.5, 1.2 and 4 seconds).

**Why bodies were soft**

| Cause | Change |
|---|---|
| A muscle only turned the two parts at its joint, so the rest of the body dragged behind | Each muscle impulse is worked out for everything on both sides of the joint (`drive` in `ragdoll.ts`) |
| Joint limits fought the captured running motion | Working muscles may follow the captured motion past the nominal limit |
| A shot spun the struck part before any joint could react | The blow is shared through the trunk, and the twist is capped (`shake`, `strike`) |
| Limp bodies had no stiffness and folded up | Muscle tone drains away over about a second |
| Joint ends were a gentle push, and dead bodies had none, so gravity wound legs round until the knee pinched | Every joint ends in a hard stop inside the physics engine (`stop` in `ragdoll.ts`). What a blow still wrings past it is turned straight back (`restore`). A body at rest has its joints fixed as they lie |
| A few captured clips turn a foot or hand over for some frames, and reaching for things bent elbows and knees sideways | Clips are repaired when they load (`mend` in `motion.ts`), and every pose is put right before the muscles follow it (`tidy` in `pose.ts`) |
| Limbs went into the trunk or each other | All parts two or more joints apart collide, and wished-for poses are moved clear first (`clear.ts`) |
| Shirts and trousers bent differently at the waist and poked through each other | Layers that lie on each other share their weights (`drape.ts`) |

A joint nobody is working can only take energy out of the body, never add any. An early version without that rule made the dead somersault.

| Measured, four people each | Before | After |
|---|---|---|
| Joints off the captured motion, running | 24.1° | 3.3° |
| Hands off the captured motion, running | 29.7 cm | 7.9 cm |
| Trunk bend, pistol to the chest | 46° | 26° |
| Trunk bend, shotgun to the chest from 6 m | 87° | 55° |
| Head to feet of a dead body, share of height | 29–36% | 67–77% |

The `joints` tests count the time any joint is more than 12° past its range, or any part more than 1.5 cm inside another. Over 13 situations
and eight people that is 1.7% of the time on average and 9.4% at worst, nearly all of it moments during a blow, or while a body is dragged by one leg.

**Damage** (`trauma.ts`, `cut.ts`)

| Weapon to the chest | Hole | Blood lost in 5 s |
|---|---|---|
| Pistol, 3 m | 0.5 cm | 2% |
| Rifle, 3 m | 2.1 cm | 12% |
| Heavy pistol, 3 m | 2.7 cm | 14% |
| Shotgun, 1.3 m | 6.7 cm | 85% |

- The shotgun depends on distance. To about 3 m it bursts the head, and it can take off a hand, forearm, foot or lower leg. From 7 m it leaves separate pellet holes.
- Arteries run through the neck, trunk and limbs. An opened one spurts with the pulse and weakens as blood runs out.
- Someone who cannot stand crawls. Civilians drag themselves away from the player and rest in between; the infected come for the player's ankles.
- With one leg left, about 6 in 10 civilians and 3 in 10 infected get up and hop until they are too weak, then crawl.
- They leave a trail, and bloody hands leave prints.
- An open arm or leg floods at first, then weakens them slowly. After a shotgun to the shin or foot they last 20 seconds or more, after one to the thigh about 13.
- A grenade within about a metre throws people down and can tear off hands and feet.
- Settings → Blood: **Full** is all of this, **Reduced** has smaller wounds and nothing comes off, **None** draws no blood.

These are game rules tuned to look right. They are not a medical or ballistic model.

## How it works now

Everything runs from fixed steps: 60 decisions and 120 physics steps a second. `client/src/bloodwork/sim/` has no browser code
and can be tested headless; `client/src/bloodwork/render/` draws it.

| System | Principle | Simulated | Approximated | Verified by |
|---|---|---|---|---|
| Bodies (`body.ts`) | Adults have typical shares of mass per limb, and joints have limits | 16 rigid parts with published mass shares, joint cones, hinges and twist limits, muscle strength per joint | The spine is two joints; fingers and faces are posed, not simulated | `stand`, `fall`, `settle` |
| Movement (`motion.ts`) | People change gait without seams | Motion matching over 26,599 captured frames; the physical body is driven towards the chosen pose by joint torques | Upper-body actions such as shielding are posed on top | `move`, `turn` |
| Balance (`ragdoll.ts`, `actor.ts`) | You stay up while your moving weight can still be caught by your feet | Support area from real foot contacts, capture point, catching steps, and falling when no step can reach | A standing assist stands in for the fine ankle and hip control that 16 parts lack. It can never push harder than the ground under the feet could, and it stops with no foot down | `stand`, `impact`, `fall`, `try.sh` |
| Falling | A fall starts from what the body was already doing | Free bodies with reduced muscle tone; arms reach for the ground when awake | Arm reach is a posed goal, not a learnt skill | `fall`, `settle` |
| Getting up | People rise from the way they landed | The closest captured rise is chosen, then followed physically | Only seven captured rises exist | `fall` |
| Crawling (`crawl.ts`) | Hands hold the floor while the body is drawn past them; a working leg pushes | Hands and feet planted on real ground; muscles and friction decide how far each pull gets. Works on ramps, with one arm, round obstacles | The motion is planned, not captured. No crawling up or down stairs | `crawl` |
| Hopping (`actor.ts`, `motion.ts`) | The one foot has to land under the weight | Captured hops, shortened to the speed wanted; balance hops land where the weight is heading | Getting up on one leg follows a two-legged rise with the weight shifted over | `crawl` |
| Hits (`ballistics.ts`, `reactions.ts`) | Push, startle, pain and losing balance are separate things | Momentum goes into the part that was struck; projectiles are swept against the drawn skin | Loss of use per limb is one number | `impact`, `aim`, `hits`, `wounded` |
| Blood (`bleed.ts`, `gore.ts`, `marks.ts`, `trail.ts`) | It leaves the wound, flies, lands and adds up. What is bloody and slides over the floor wipes it | Up to 1,100 drops in the air, pools that grow with the volume that reaches them, stains stored on the clothing, 1,560 marks at most. Trails are unbroken ribbons that follow the spot touching the floor, and thin into streaks as that part runs dry | No fluid simulation: pools are round-ish and do not run downhill. Dragging through a pool does not change the pool | `pile`, `gore`, `crawl` |
| Sound (`audio.ts`) | Material, distance and walls change what you hear | Position, distance, muffling behind walls, different takes, limits per source | Walls muffle by one amount, whatever they are made of | `sound` |

The game does not contain or reproduce Euphoria or any other proprietary animation technology.

**Internal anatomy.** Each body holds a few coarse volumes (for example "long bone" or "spine") that decide how serious a hit is.
They are never drawn and players see only a word such as "shaken". This is game bookkeeping, not a medical model, and it should
not be read as one.

## Measured

MacBook Pro, Apple M5 Pro (20 graphics cores), Chrome, 1920×1080, Pump Hall, everyone running while a rifle fires. The arcade caps at 60 fps,
so 16.7 ms is the floor.

| People | Old, 95th / 99th percentile | New, 95th / 99th percentile | New, simulation | New, graphics chip on Full / Light |
|---|---|---|---|---|
| 1 | worst single frame 117 ms | 16.8 / 16.8 ms | 0.7 ms | 13.9 / 3.0 ms |
| 4 | 99th: 49.9 ms | 16.8 / 16.8 ms | 1.6 ms | 13.8 / 3.1 ms |
| 8 | 50 / 83 ms | 16.7 / 16.8 ms | 2.3 ms | 14.2 / 3.2 ms |
| 12 | 50 / 83.4 ms | 16.7 / 16.8 ms | 3.2 ms | 14.4 / 3.5 ms |

- **Supported:** 12 people, which is also the limit in the game (`MAX_PEOPLE`).
- **Full** draws at 2880×1620 and leaves about 2 ms spare on this machine. Slower computers should use Balanced or Light.
- No other hardware was tested.
- With gore: a shotgun blast from 1.2 m into somebody four times a second, 12 people, Full: 99th percentile 16.8 ms, simulation 2.7 ms (worst 7.5), graphics chip about 16 ms. That is close to the limit; Light needs about 5 ms.
- After the joint and trail work, with gore, 12 people: 99th percentile still 16.8 ms, simulation 3.6 ms. The graphics chip read 17–26 ms on Full in those runs, but other programs were using it at the time. A hundred metres of trail filling the view added about 1.6 ms.
- Crawling costs little more than walking: 12 people crawling take 3.0 ms a step, walking 2.1, hopping 2.5 (measured without the browser).
- Opening the game takes one 100 ms frame as the menu closes. A reset takes one 33 ms frame.

## Tests

```
tools/bloodwork/test.sh            # about 15 s, no browser: 19 test groups with fixed seeds
node tools/bw-check.mjs            # real page, mouse and keyboard; needs a dev server (BASE=http://localhost:5199)
tools/bloodwork/roam-all.sh 30     # how often people fall without a reason, per way of moving
node tools/bw-film.mjs new push <folder>     # film a case
node tools/bloodwork/look.mjs out.png crawl haul    # pictures of a case (TOP=3 from above)
node tools/bloodwork/joints.mjs out.png m08,f14 knee dead    # joints close up, from four sides
```

| Asked for | Covered by |
|---|---|
| Standing, walking, running, turning, crouching | `stand`, `move`, `turn` |
| Hit direction and region | `impact` (4 directions, 6 round and region pairs), `aim` (480 shots), `hits` (1,600 shots), `wounded` |
| Falls on floor, slope, stairs, against a wall and crates | `fall`, `settle` |
| Several people with props and grenades | `soak-hall`, `soak-yard` (12 people, 40 s each) |
| Unstable joints, overlap, energy gain, missed hits | `stand`, `move`, `fall`, `settle`, `hits` |
| Bodies keep their shape; damage by weapon, distance and place | `firm`, `gore` |
| Joints in range, no part inside another | `joints-0` to `joints-3` (13 situations, all eight people, also while dragged); `strain.ts` for the details |
| Losing a leg: crawling, hopping, ramps, the infected | `crawl` (headless), `crawl` (page: shotgun, handprints, blood trail, bite) |
| Repeated visits and resets, memory | `repeat`, `visits` (8), `pile` (30 resets) |
| Light and full graphics, both places, both hours | `looks` |

All of them pass. Of 1,600 test shots, 1,134 met the body and none was missed.

## Known problems

- **Stairs.** After a fall on stairs, people can need two or three tries to get up.
- **Falls without a cause.** Calm walking about 0.5 a minute per person, running away 0.2, and the fastest infected 1.2.
- **Shin hits.** The hand braces on the thigh, because the shin is out of reach while standing.
- **Heads and limbs come off at fixed places**, a little varied, not exactly where the shot went in. The trunk cannot be cut through.
- **One leg.** Getting up takes about 7 seconds. A few people topple while doing it, or later when hopping round things, and then crawl or try again.
- **Crawling** stops at stairs and edges, so an infected without legs cannot follow the player up or down.
- **Joints under great force.** A close blast, or dragging a body round by one leg, can still wring an arm or shin past its range for a moment before it is turned back. A hand trapped under its owner can dip up to 7 cm into the floor for a fraction of a second.
- **Clothing** is part of the body's mesh. It bends with the body but does not hang or flap.
- **Gun models, hands and gunshots** are shared with Zero Hour and were not remade.
- **Sound** was checked by measuring levels, clipping and repetition. Nobody has listened to the mix yet.

## Building the assets

Editable Blender files are in `assets-src/bloodwork/`. `tools/bloodwork/fetch-sources.py` downloads every outside source, checks it
against `sources.json`, and lists the build commands in order. Bake one place at a time.
