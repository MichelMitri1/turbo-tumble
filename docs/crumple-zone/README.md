# Crumple Zone: what changed and how it was checked

Measured on an Apple M5 Pro (18 CPU cores, 20 GPU cores, 48 GB), macOS, Chrome in headless mode with the real graphics card, 1920×1080, December 2026.

- Pictures from the same spots: [before/](before) and [after/](after)
- The six maps, how they are built and how to change them: [MAPS.md](MAPS.md)
- Car files, names, axes and how to rebuild them: [ASSETS.md](ASSETS.md)

## Problems found first

Recorded by playing the old version in the browser and with a scripted drive of each car.

| Problem | Before | Now |
| --- | --- | --- |
| Cars drive off with no throttle | 6–11 km/h after 15 s, every car. The idling engine kept pushing; a defect, not a torque converter's creep | 0 km/h |
| Car rolls back on a hill in gear | runs away: −17 to −21 km/h after 3 s and still gaining (all but one car) | at most −10 km/h, then slowed by the engine |
| Suspension after a drop | the SUV and van bounced for 5 s and more (10–13 bounces) | every car settles in 0.7–1.2 s, 1–2 bounces |
| A third of the steering at 80 km/h | the car slides 11–80°; the supercar spins | follows the wheel, at most 1° of slide |
| Half of the steering at 140 km/h | slides 19–89° | at most 1° of slide |
| After a hard crash | the body keeps wobbling, up to 1.5 s and a metre to and fro | still within a quarter of a second in most hits, a few centimetres |
| 60 km/h into a wall | 53–72 cm shorter | 37–56 cm shorter, cabin straight |
| Cars sprang back off a wall | at 21–29 % of a 64 km/h impact speed | 11–20 %; real cars give back a tenth to a fifth |
| Dropped on its roof from 1 m | bounced 13–51 cm | 5–11 cm |
| Sliding sideways into a curb | bounced back or rode over it | trips and rolls: tall cars from about 60 km/h, the sedan from 75, sports cars from 85 |
| Wheels shifted in the body in a crash | 5–20 cm, swinging for a while | 1–8 cm, then still; shoved further out than that, they break off |
| Braking took the steering away | the sedan turned 17° in a second from 100 km/h | 50° |
| Four-cylinder hatchback sounded like a V10 | shared clips from other games | its own engine sound for each car |
| Six of seven cars were simple lofted shapes | – | 53 modelled cars with interiors, 46 of them real ([ASSETS.md](ASSETS.md)) |
| AI rivals | any of the cars, whatever their speed | cars close to yours in lap time on that circuit |
| Pinecrest town | 1,672 draw calls | 232 |
| Hill-climb road cut through the banked oval | cars crashed there at speed | road moved, rails open where roads cross |
| Wheels never came off, whatever the crash | 0 at 150 km/h | torn off in hard corner hits, thrown clear, back after a repair |
| A wall hit pushed the wheels back into the body | up to 10 cm | at most 2 cm at 90 km/h |
| A corner hit could tear off the wheel on the far side | – | the wheel that was struck comes off |
| A pickup rolled at 80 km/h | 21 turns | 6 |
| Van, pickup and SUV sank down around a guard rail after a hard hit | up to 26 of about 100 body points on the wrong side | 0; the rail's top edge carries the car |
| A tree between the camera and the car hid it | car out of sight | leaves in the way turn see-through |

## Handling on purpose beyond real tires

With real road-tire grip (about 1 g) the cars felt heavy and hardly turned. Now:

- **Grip**: side grip is 2.3 to 2.65 times a real tire's (`bite` in `sim/specs.ts`) and grows a little with speed. With the key held for one second at 100 km/h the sports cars turn 55–60°, the sedan 53°, the pickup and van 43–44°. Pulling away stays real.
- **Turn-in**: the car is helped to the rate of turn the driver asks for, so it answers at once.
- **Braking**: a real tire has one budget of grip, and full braking uses it up. Here the brakes take little from the steering.
- **Tall cars**: the extra grip fades as they lean, so they slide instead of tipping over.

A hard hit switches all of this off for about a second, and a roll for as long as it lasts (`shaken` in `sim/vehicle.ts`). The car then slides, spins and tumbles with its real weight.

## How a crash behaves

- **Bent metal does not spring back.** Panels and contacts return about a tenth of their push while they move apart.
- **The nose folds, the cabin mostly holds.** The roof is weaker and dents when the car rolls.
- **A wheel sits firmly in its mounting** until a blow bends or breaks it. Slid sideways into a curb, it catches and the car goes over. Driven at a curb, it climbs.

The values are in `TUNE` in `sim/structure.ts`.

## Ways to play

Free drive (everything the old sandbox had: traffic, parked cars, repair, reset, assists, manual gears, slow motion, beam view), circuit race, time trial, two-player split screen, online rooms for up to eight.

**No checkpoints.** A lap counts once the car has gone the whole way round, wherever it drove. In a race that allows cutting across the grass. In a time trial, a lap that leaves the road or uses R does not count.

**Repairs** is a rule of its own, on every setup screen, and off unless someone turns it on. Online the host decides.

- Off: R puts the car back on the road exactly as wrecked as it was. Wheels that came off stay off.
- On: R also repairs it.
- Free drive has its own switch, which starts on. It is also in the pause menu.

With repairs off, AI cars follow the same rule and are towed away when they cannot go on (two wheels gone, or stuck again after three tries). A player in a wreck that gets nowhere is warned after 35 seconds and out after 60, and can give up from the pause menu.

Six circuits: Halvorsen Handling Circuit (2.3 km), Halvorsen Speedbowl (3.8 km), Red Mesa Rallycross (2.3 km, dirt), Port Calder Grand Prix (2.3 km), Autodromo Brisa (2.4 km) and Skarvik Ice Race (1.6 km, snow and ice).

## Online

The server runs the whole race itself, soft bodies included, in a thread per room. Players send only pedals and steering.

- **Own car**: simulated on the player's computer without delay. Each server snapshot is compared with where the car was at that very moment. If they differ, the car is put back to that moment, corrected, and driven forward again from the recorded inputs.
- **Other cars**: moved from snapshots and projected to the present. They are solid.
- **Damage**: a body's new shape is sent only while it is still changing (about 700 bytes, at most four a second). Torn-off wheels are part of the snapshot. Repairs and putting a wreck back on the road are counters, so neither can be missed.
- **Rules**: laps, times, places and recoveries are decided on the server only.

| Line (each way) | Players + AI | Own car off by (median / 95 %) | Other cars off by | Down / up per player | Server |
| --- | --- | --- | --- | --- | --- |
| 60 ± 15 ms, 2 % lost | 2 + 2 | 2.8 / 6.4 cm | 5.5 / 23 cm | 6.4 / 3.3 kB/s | 9 % of a core |
| 120 ± 40 ms, 5 % lost | 2 + 2 | 3.1 / 7.5 cm | 15 / 58 cm | 6.7 / 3.3 kB/s | 9 % |
| 40 ± 10 ms, 1 % lost | 8 + 0 | 2.3 / 5.3 cm | 3.1 / 13 cm | 12.7 / 3.3 kB/s | 18 % |

These lines are simulated inside one program. The browser tests below use a real server on the same computer.

## Tests

`tools/crumple-check.sh` runs all 652 headless checks, eleven for each car and 69 more, in several minutes. After the map overhaul of 2026-12-31 the 69 others were run, and the car checks for four of the 53 cars (car physics did not change). All passed but one: `derby-brisa-8`, where a pickup ends up bent 2 m out of shape after a pile-up. Four more derbies on that circuit passed. `tools/crumple-check.sh '' "sf90 urus"` checks just those cars.

| Checks | What they prove |
| --- | --- |
| drive, feel (every car) | creep, launch, braking, cornering, settling, slide recovery, answer to key presses |
| wall, wheels, tbone | crash energy stays below what the car brought in; wheels stay on at 40 km/h and come off in corner hits from 100 km/h |
| rail (every car) | guard rails at 60–220 km/h and 10–45°, and on the banked oval: never inside a car, no part flies off faster than it should |
| tip, rigid (every car) | hard weaving at 70–160 km/h never tips a car; a crash bends the car and leaves it still |
| turn (every car) | how far each car turns with the key held at 30–200 km/h, the same on full brakes, and how firmly the wheels sit |
| weight (every car) | rebound, crush depth, curb trips and rollovers against figures for real cars |
| wreck (every car) | gas and steering held through nine crashes on the race tracks: no car gains energy, no part takes off |
| putback (every car) | wrecked against a wall, a post and on its roof, then put back without repair: the same damage, nothing stretched, and it still drives |
| derby (9 races) | four reckless drivers ram everybody and are put back every few seconds, repairs off: no body stretches or gains energy |
| pit (AI, idle player, player who reacts) | a firm push on the rear corner turns most cars round, and a quick counter-steer saves about half; a touch, rubbing doors or a straight shunt spins nobody |
| maps (6) | every spawn point is drivable |
| places (6 maps) | nothing solid stands on a road, no road stops short of the one it should join or meets it at another height, buildings neither overlap nor sink into hills, the same map comes out twice |
| traffic (6 maps, 3 runs each) | twelve cars for a minute on the public roads: at most one accident per 15 km |
| rules | laps by distance, shortcuts, reversing over the line, wrong way, recovery, giving up, finishing |
| race, rescue (6 circuits) | six AI cars finish two laps; drivers sent off course get back and finish, with repairs on and off |
| net (7 lines) | the table above, plus a crash with and without repairs and the rally circuit |

With a browser (`node tools/crumple-online-test.mjs race|lobby|drop`, needs the page and a game server; `CIRCUIT=harbour` races elsewhere):

- **race**: two separate Chromes, room code, ready, a full race with two AI cars, the same results on both, rematch, leaving. Both players saw the same car in the same place, 2 cm apart on average and within 4 cm nine times out of ten.
- **lobby**: wrong code, full room, old version, race already started, no server; guests cannot change the race; the host leaving hands over the room.
- **drop**: a connection dies mid-race and comes back; a crash shows on both screens with the same damage, and so does what R does next: a wreck back on the road, or with `REPAIRS=1` a repaired car; the host closes the window and the other player still finishes.

`node tools/cz-shots.mjs "x=1" cz-scn-split.mjs` checks split screen: each device drives only its own car, and an unplugged pad pauses the game. The gamepads in it are made up by the test.

## Speed

Frame budget at 60 frames a second is 16.7 ms. `node tools/crumple-perf-test.mjs`:

| Scene | Setting | Late frames | Script (physics) | Graphics | Draw calls | Memory |
| --- | --- | --- | --- | --- | --- | --- |
| Race, 8 cars | Medium | 0 of 420 | 7.5 ms (6.1) | 3.4 ms | 223 | 141 MB |
| | High | 1 | 7.9 ms (6.1) | 5.4 ms | 276 | 190 MB |
| Split screen, 4 cars | High | 0 | 5.9 ms (2.9) | 11.1 ms | 584 | 166 MB |
| Proving Grounds, 7 cars | High | 0 | 6.9 ms (5.4) | 6.6 ms | 178 | 163 MB |
| Pinecrest, 7 cars | High | 0 | 7.2 ms (5.1) | 10.1 ms | 368 | 210 MB |
| Red Mesa, 7 cars | High | 0 | 6.9 ms (5.2) | 11.2 ms | 325 | 189 MB |
| Port Calder, 7 cars | High | 0 | 7.7 ms (5.4) | 12.4 ms | 339 | 287 MB |
| Costa Brisa, 7 cars | High | 0 | 7.1 ms (5.3) | 11.2 ms | 288 | 215 MB |
| Skarvik, 7 cars | High | 0 | 6.5 ms (4.7) | 12.9 ms | 375 | 194 MB |

Physics is the larger part on the script side, and graphics settings do not reduce it. On a slow computer, fewer rivals or less traffic helps most.

## Known limits

- **Sounds are simulated, not recorded.** Engines are computed from firing order, pipes and intake. They were compared with real recordings by measurement, not by ear.
- The maps cost the graphics card about three times what the old ones did. Port Calder is the heaviest (4.4 million triangles on High, 2.9 on Low).
- Speed was measured on one fast computer only. Nothing was tried on an ordinary laptop.
- Split screen was tested with simulated gamepads, online play on one computer and over simulated lines. Real pads and a real internet connection are still to be tried.
- A server that cannot keep up slows the race down for everybody. Eight cars take 18 % of one M5 Pro core; a small rented server has far less.
- On a bad line, other players' cars are at times half a metre from where they really are.
- Cars have no texture images: paint, rubber and glass are computed in the shader. So there is no texture compression to speak of.
- Thrown sideways at 80 km/h a car rolls about four times, at 110 km/h five, and at most seven and nine. Real cars mostly stop sooner.
- Real cars are close to the originals, not exact copies. Power, weight, size and gearing are published figures; grip is raised for all of them, as described above.
- Heavy vehicles can go over a guard rail at 150 km/h and more. Rails do not bend.
- Doors, hood and trunk crumple with the body but do not open or fall off.
- With repairs on, the AI does not repair light damage; a bent AI car limps on unless it gets stuck.
- A piece of bodywork that is torn off disappears; only wheels lie on the road as parts of their own.
- `concept.glb` and `basis/` are no longer used by the game. They are left in place.
