# F1 Top-Down Multiplayer Racer — Project Context

This file describes what we're building. Read it before any work on this project.
Things marked **[OPEN]** haven't been decided yet. Don't pick one quietly; raise it with the user.

## The idea in one paragraph

A **bird's-eye-view (top-down) multiplayer racing game** with **simple visuals** but
**F1 physics and F1 rules**. Each player drives a small car around a real-world F1
circuit. A race weekend runs as a **qualifying session**, then a **starting grid** set by
qualifying times, then a **race** with a proper start procedure, pit stops, tyre choices,
DRS, collisions and maybe weather. The fun comes from racing well: taking the right line,
braking late, defending the inside, timing overtakes. Races are short, "mini races".

## Design pillars

1. **Simple look, deep driving.** Flat 2D shapes (plus an optional, simple low-poly first-person
   view). No fancy animation, sprites or particles. A car is a small coloured shape. A track is a plain strip with kerbs and
   run-off. The depth is in the handling and the rules.
2. **Racecraft matters.** Racing lines, braking points, inside/outside lines, slipstream
   and DRS should all make a real difference. A player who drives a better line should
   be faster.
3. **F1-style, not a full simulation.** Use real F1 ideas (grip, tyre wear, downforce,
   DRS, pit stops) but keep them readable and fun. Choose game feel over strict realism
   when the two conflict.
4. **Easy to pick up.** Handling leans arcade: forgiving grip, traction help, a car that
   would rather understeer than spin. Overdriving still costs time and can end in the
   wall, but driving normally shouldn't be a fight. Off-track surfaces are drivable,
   just slow.
5. **Short sessions.** Short qualifying, short races (a few laps), quick to jump into
   with friends.
6. **Data-driven content.** Tracks (and ideally teams/cars) load from data files, so you
   can add real F1 circuits without changing code.

## Race weekend flow

1. **Welcome → lobby**: opening an invite link shows a welcome screen; the player enters a
   name, gets a colour assigned automatically and joins the lobby. The lobby owner (host)
   picks cars (F1 or GT3, everyone the same), track, laps, weather, qualifying on/off + release gap, mandatory stop, safety car,
   tyre wear, no contact, then starts.
2. **Qualifying**: each player gets **one timed flying lap**. Fastest time takes pole.
   - All players are on track together but **ghosted (no car-to-car collisions)**.
   - Players are released **one at a time, 10–15 s apart** (configurable). Each player
     gets their own countdown before release (player 1 goes, player 2 goes 10 s later,
     etc.) so nobody gets in anyone's way or gets a tow.
   - Each player's run is: **out-lap** (untimed, a practice lap to learn the track and
     build speed) then **one timed flying lap** that starts when they cross the line.
3. **Starting grid**: cars line up in qualifying order, in the F1 staggered 2-wide grid.
4. **Race start**: F1 start procedure. Lights come on one by one (5 red lights), then go
   out after a random delay, and the race starts. Players can rev on the grid. A
   **jump start** (moving before lights out) should be detected and penalised.
5. **Race**: N laps. Pit stops, tyre strategy, DRS, collisions, possible weather.
6. **Results**: finishing order, gaps, fastest lap, penalties. The host can **Play again**
   (same lobby and settings, straight into a new weekend) or go back to the lobby.

## Party mode

Lobby setting **Mode: Party** (`RaceSettings.mode`, default `classic`): the normal race weekend
plus Mario Kart style items (`src/sim/items.ts`, drawing `src/render/items.ts`).
- **Boxes**: 2-4 rows across the track (3-5 boxes each), spread round the lap on the straightest
  stretch near each share of the lap, clear of the start line and of places where another part of
  the track is close (`placeItemBoxes`; clients work the layout out themselves). A box comes back
  4 s after it is hit. You hold **one item**; driving through a box while holding one just breaks it.
- **E** uses it (on the press). Odds by place (`itemOdds`): the leader only gets boost/rocket;
  further back, more hooks and rainbows.
- **17 items** (`ITEM_KINDS`, odds by place in `itemOdds`: the front gets boosts, rockets and
  defence; catch-up items only behind; lightning, blue shell and teleport are rare, near the back):
  - **Boost** 2.5 s push (`Car.push`, 14 kN) and -30% drag, well past top speed.
  - **Rocket** straight from the nose (car speed + 45 m/s, 4 s); harmless into a wall; **Triple
    rockets** = 3 of them, one per press (`charges`). A hit car is **knocked out**: stopped,
    ghosted, restarted on the centreline 2 s later (`Session.knockOut`), keeps its item.
  - **Homing rocket** follows the track (by lap distance, lining up across it) to the car ahead
    (600 m); **Blue shell** does the same, fast, to the leader. They only hit their target and
    fizzle if it pits/finishes/is knocked out.
  - **Hook** (car ahead within 250 m pulled back 1.5 s), **Magnet** (you're pushed towards the car
    ahead, 3 s), **Lightning** (every car ahead slowed 2 s), **Teleport** (to 15 m behind the car
    ahead within 500 m, at its speed, but never past the next timing line, `LapTimer.nextLine`,
    or the lap wouldn't count). With no target they are **wasted** (a message says so), so any
    item can be thrown away; a homing rocket with nobody ahead flies straight.
  - **Rainbow** 6 s: gentle boost, untouchable, knocks out cars it touches. **Ghost** 4 s:
    untouchable, see-through, passes through cars (`collisions.ts` skips it), rockets and drops,
    and steals a random other driver's item. **Shield** 12 s: blocks the next hit of any kind
    (rocket, drop, hook, lightning, rainbow), then gone. **Fresh tyres**: new set of the same
    compound (another compound would dodge the two-compound rule).
  - Dropped 5.5 m behind (`drops`): **Oil** (1.4 s at 30% grip + drag), **Tyre barrier** and
    hidden **Mine** (5 m blast; only its owner sees it) knock out; used up by the first car to hit
    them; **Smoke** is a 13 m cloud drawn over the cars for 8 s. Owner can't hit its own for 0.7 s.
    A rocket meeting a drop destroys both; rainbow smashes through; ghost passes through.
- Bots use them (`BotDriver.wantsItem`): rainbow at once, boost on a straight, rocket with a
  car dead ahead within 90 m, targeted items with a car in reach, defence (drops, shield) with a
  car 8-50 m behind or after 8 s, fresh tyres past 30% wear, ghost when someone holds an item. Items only work in the race phase.
- Network: held item/effects/push in `CarSnap` (only when non-empty), boxes gone + rockets in
  the snapshot (`ItemsSnap`), `useItem` input flag, toasts via `item` events.
- **Looks are realistic** (2D `src/render/items.ts`, 3D `src/render3d/items3d.ts`, looks only): rockets
  are white missiles with bands in the item's colour, swept fins, a burning motor and a lingering white
  smoke trail (the blue one bigger, with wings, flying high with a blue strobe and a shadow far off);
  oil is a wobbly near-black slick with a faint rainbow film; the tyre barrier is four bolted stacks of
  tyres with a red/white conveyor belt on the face following cars hit, and a hit throws its tyres
  bouncing and rolling (no fireball); the mine is a flat olive anti-tank disc; smoke is soft billows.
  Explosions (rockets, mines) flash, roll into dark smoke and leave a **scorch mark** on the road that
  fades over 30 s. Each machine works these out from what it is shown (a rocket or drop that vanished
  went off), so no network change.

## Time trial mode

"Time trial" on the welcome screen (`src/app/timeTrial.ts`, rules in `src/sim/timeTrial.ts`).
Pick any real circuit and a ghost in the menu (track leaderboard shown there), then drive
alone: DRS free in every zone, ERS, no other cars.
- **Every lap is set on the same terms**: it starts from the same rolling start (the
  straightest spot 60-300 m before the line, 45 m/s), on fresh softs and a full ERS battery.
  Crossing the line to finish a lap puts the car straight back there, so nobody carries
  speed out of the last corner into the next lap. Every restart also clears debris off the track.
- **All four wheels off** (`LapTimer.offTrack`; kerbs count as track), or entering the pit
  lane, cancels the lap. A prompt offers **R / ENTER = restart from the start** or keep
  driving. R, ENTER or the Esc menu's **Restart lap** restart at any time (no wait). Esc
  truly pauses (single player).
- **Leaderboard** (`src/net/leaderboard.ts`): best lap per player (random id per browser,
  `f1td.player`). Global when the build has `VITE_SUPABASE_URL` + `VITE_SUPABASE_KEY`
  (free Supabase project "race", schema in `supabase/time_trial.sql`: the public key can only
  read and add laps; deploy reads repo variables `SUPABASE_URL` / `SUPABASE_KEY`; local dev
  reads `.env.local`), otherwise kept in this browser only. Shown on the left in game with
  "Next:" the time to beat. No anti-cheat beyond sane-value checks.
  **Live**: saving a lap broadcasts "a lap was saved" on the Supabase Realtime channel
  `time_trial:<track>` (`Leaderboard.watch`, `@supabase/realtime-js`); everyone on that track
  re-reads the board from the database (never trusting the message) and gets a
  "NEW RECORD: name" notice if the record fell. Fallback reload every 30 s of driving; the local
  board uses the `storage` event between tabs.
- **Ghosts** (`src/sim/ghost.ts`): every personal best is uploaded with a 20 Hz recording, so
  any player's best can be raced. Default: the record lap, which is **your own best once you
  hold the record**. Beating the ghost you picked moves you on to the next player up. **G** cycles
  the top 5 other players, your best, off. Signed in, your best ghost also loads from the board on
  a new device. Drawn see-through in cyan (`GHOST_COLOR`; the player
  is red). The timing delta is against the ghost shown.

- **Medals** (`src/sim/medals.ts`, times in `src/tracks/medals.json`): Author / Gold / Silver /
  Bronze per track, like Trackmania. Gold/silver/bronze are author +4% / +10% / +20%. **Only
  signed-in players earn them**: a medal is worked out from the account's best lap on the board
  (`Leaderboard.bestsOf`), so it is kept with the account on any device, with no extra tables.
  Guests see the times and "sign in to earn medals". Shown in the time trial menu (per track, a
  count of all medals, medal next to each track name) and under the leaderboard in game (✓ won,
  gap to the next one); a lap that wins a better medal says so. Times come from
  `npx tsx scripts/medal-times.ts` (see its header: author = 0.80 x the Hard bot's lap, kept 1.5-3%
  under the world record where there is one). It only fills in tracks without medals: once players
  chase a time it shouldn't move. Note: good players are ~20% faster than the Hard bot (they carry
  far more corner speed), so bot laps alone are not a pace reference.

- **Car classes** (`src/sim/carClass.ts`): **F1**, **GT3** and **Hypercar** (below) (`GT3_CAR` in `carParams.ts`: 1300 kg,
  365 kW at the wheels, downforce twice a real GT3's ~600 kg at 250 km/h (`downforceCoef` 2.4: on half-scale tracks fast corners are twice as tight, and players found it would hardly turn at speed), grip 20% over a real GT3's 1.55 g (`mu` 1.86: at the real
  figure players found it wouldn't turn), tougher; no DRS, no ERS, flags on the class). Picked at the top of the
  time trial menu (remembered, `f1td.tt.class`). **In every other mode too, never mixed**: a race is all
  one class (`RaceSettings.carClass`, lobby setting "Cars", so races vs bots, online and party; last
  choice in `f1td.class`, also used by the Practice and Open road pickers). Bots plan with the class's
  params, the safety car's pace follows it, clients get the gearbox and tyre state in `CarSnap.ty`
  (`Car.tyreState`, for prediction), and the pit crew has per-class wheels and spots (`wheelsOf`,
  `crewSpots`). Cars with the tyre model need gentler pit handling: bots move over and brake from
  further out, the autopilot looks further and steers less at speed (`pit.ts`). Each class is its own
  time trial category: laps, ghosts and "driven" are kept under `boardKey` (F1: the track id as before, others
  `track@gt3`, no database change), and GT3 medals are in `src/tracks/medals-gt3.json` (F1 author x
  the Hard bot's GT3/F1 lap ratio, 1.34-1.52x, close to the real ~1.35x since the GT3 got 20% more grip (redone for every track then); redone again after the downforce was doubled; the GT3 laps set before each change were cleared (board: `supabase/gt3_grip_reset.sql` then `supabase/gt3_aero_reset.sql`, each run once; browsers: `CLEARS` in `adjustTimes.ts`); `npx tsx scripts/class-medals.ts gt3`; compare with
  `scripts/class-laps.ts`). Garage medal counts and medal skins stay F1 only. The ideal line is searched per
  class (see Ideal racing line). Drawn top-down by `src/render/drawGt3.ts`.
  **GT3 driving** (`CarParams.dynamics`, `Car.tyreStep`; F1 keeps the simple grip model): a real two-axle
  tyre model with slip angles, a tyre curve that peaks then falls off, weight transfer, load sensitivity,
  slip-based ABS and traction control, a six-speed gearbox with a power curve (`Car.gear`, `Car.revs`, used
  by the HUD, wheel display, shift lights and sound). Measured with `npx tsx scripts/gt3-bench.ts` against
  the real cars (`gt3Physics.test.ts`): 0-100 3.7 s, 0-200 9 s, 294 km/h; with the game's extra grip and downforce 200-0 in 74 m, 1.85 g slow and
  ~3.1 g at 250 km/h (real cars: 94 m, 1.5 g, 1.9 g). Keyboard aids, as a slip-angle model was once too hard on keys: full steering asks
  for the limit of the tyres (speed-sensitive, `steerSlip`), caster turns the front wheels into a slide
  (`selfAlign`, only past `alignFrom` of the peak slip: following the small slide of a normal corner swung the car back the other way when a key was let go, so players kept steering), the rear's ABS backs off first. **Stability assist** (`balance`, `catchFrom`/`catchGain`; a per-player setting, "GT3 stability assist", `Settings.assist`,
  on by default, sent as an input flag bit; off = the wheels go where the keys say, a loose car that spins like the original): the front is never asked for more turning than the rear can follow, so braking, lifting or a rear wheel on a kerb/grass with full lock held pushes wide instead of spinning, and a rear slide gets opposite lock; not after a hit (`upset`), so hard hits still spin it. ABS counts a tyre past its peak as fully used. **Wheelspin and traction control**: power beyond the rear tyres' grip spins the wheels up (`Car.wheelspin`, m/s at the tread; `wheelMass`, `spinPeak`), a spinning tyre gives less drive and less side grip (`spinLateral`), and the revs show it. TC cuts the power in short pulses once the spin passes its setting (`tcSlip` off / low / high; `tcCutPower`, `tcHookUp`): an orange TC light on the HUD speed panel and the wheel display's TC tag, and a stutter in the engine sound (`Car.tcActive` / `tcCutting`, synced in `CarSnap.ty`). The setting is per player, Settings "GT3 traction control" (`Settings.tc`, default high), sent to the host in two spare input flag bits (`packInput`, protocol 12); bots use high. Even with TC off the steering aid keeps the car from swapping ends: TC off just wastes drive. Hard bot laps ~0.5% slower than before wheelspin. Tests drive every key combination in dry/worn/wet/kerb/grass, and laps on keys held 8 times a second. Steer still
  means a share of the max yaw, so `BotDriver` and `LineDriver` work unchanged; they plan with `planGrip`.
  **3D** (`src/render3d/gt3Model.ts`, `Gt3Model implements Car3d` like `CarModel`): the painted body
  is one smooth shell (`src/render3d/gt3Skin.ts`: bonnet, fender humps you see from the seat, wide
  rear haunches, ducktail; shape from `halfWidth` / `topHeight`) with glossy paint and the livery on a
  canvas texture wrapped round it (`paintLivery`: an unwrap of the shell plus front and rear faces;
  chevron colour splits with accent lines, stripes, carbon sills with a pinstripe, vents and louvres,
  LED headlights, light bar, hexagon number plates; accent colour `accentOf` in `livery.ts`, also
  the splitter lip, gurney flap and brake calipers). Splitter with canards, side skirts, diffuser,
  two-element swan-neck wing, black ten-spoke wheels. The top-down car (`drawGt3.ts`) follows the
  same design. Inside (own car only) a left-hand-drive race cockpit:
  roll cage with padding, window net, bucket seat with head wings and a six-point harness, door foam,
  switch panel, fire extinguisher, interior mirror, GT wheel with the display on the dash
  (`SteeringWheel(livery, GT3_COCKPIT)`; the arms' IK takes a `Cockpit` layout). Its own cameras
  (`camsFor` / `camNames`: roof, bonnet, bumper cams) and debris (splitter, wing). ~59 draw calls in
  the cockpit. Paint and glass reflect a small painted sky per day/dusk/night (`paintReflections`, no extra
  draw calls; the paint with a Fresnel falloff, the glass off from inside). Vents stand proud of the paint
  (`addVents`), race fittings in `addFittings` (bonnet pins, tow straps, quick-fill, air jack), slicks with
  rolled shoulders and sidewall lettering tinted by compound. Total length ~4.9 m with splitter and wing.
- **Hypercar** (class `lmh`, `HYPERCAR_CAR` in `carParams.ts`): a Le Mans Hypercar (GR010, 499P, 963):
  1030 kg, 400 kW plus the hybrid, ~340 km/h, 0-100 in 2.7 s (`npx tsx scripts/gt3-bench.ts lmh`). The GT3's
  tyre model, aids and settings (TC, stability assist; seven-speed gearbox), grip +20% over real like the
  GT3 (`mu` 2.1), `downforceCoef` 3.4. **Hybrid boost = the class's ERS** (Shift, Auto ERS works) but only
  above 190 km/h like the real front-axle rule (`CarClass.ersFrom`, checked in `RaceWorld`, `autoErs`
  and open road). **No DRS.** Hard bot laps 1.18-1.27x the F1 and ~0.87x the GT3
  (`npx tsx scripts/class-laps.ts`; real cars ~1.15x F1). Medals in `src/tracks/medals-lmh.json`
  (`scripts/class-medals.ts lmh`). Drawn top-down by `src/render/drawLmh.ts` (fenders over the wheels,
  low nose, bubble canopy, fin, full-width wing); damage diagram and debris use the GT3's closed-body
  versions. **3D** (`src/render3d/lmhModel.ts`, `LmhModel implements Car3d`): one lofted, vertex-coloured
  shell (glossy, reflecting like the GT3's paint) with the livery painted per face; the canopy is its own
  grid so the glass edges are clean, and the shell's top has a matching hole under it so the cockpit
  shows; fin, splitter and wing (`lmhSplitterGeometry`, `lmhRearWingGeometry`, also the debris). Details: louvres over the wheels, fender exits and sidepod intakes with slats, dark nose intakes, glowing LED headlight slashes and a full-width tail light bar (`lightsGeometry`, unlit material), race numbers on the fin and doors (`numberTexture`), endplates sitting on the rear fenders.
  Right-hand drive cockpit: carbon tub, lying-back seat, harness, switch panel, GT wheel
  (`LMH_COCKPIT`) and a rear-view screen at the top of the windscreen (no rear window). Cameras
  `LMH_CAMS` (roof, low nose, splitter, fin). Wheels, tyres and materials shared with the GT3 model.
- **Drift** (class `drift`, `DRIFT_CAR` in `carParams.ts`): a pro drift car (Formula Drift style), just another
  class: lap times, own boards and medals (`medals-drift.json`, full length in `medals-full.json`), any mode. 1250 kg,
  600 kW, five speeds to ~265 km/h, little downforce, 0.95 rad of steering lock. **Space is a handbrake** (`CarClass.handbrake`,
  `TyreDynamics.handbrake`: rear wheels lock, no drive, the rear keeps 30% of its side grip); `RaceWorld` maps the DRS
  button to it, so no protocol change; bots, Auto DRS and the line robot never pull it. The GT3's tyre model with a
  **drift assist** (only for cars with `unwind`, the GT3 / Hypercar are unchanged): the stability assist lets the rear
  slide as far as the steering asks (`Car.catchAt`: `catchFrom` 4.5 x peak slip, ~35 degrees, held full lock; less as
  the keys let go, so letting go straightens it), unwinds the counter-steer early as a slide straightens (`unwind`,
  using the last step's signed slip, synced as the 10th `TyreState` value) so it doesn't snap the other way, eases the
  power past that angle, and lets the front ask 3x more while the handbrake is pulled. TC: high = grip (bots, laps),
  low slides on the power, off = full drift; **the assist's largest slide follows the TC setting** (`driftAngle`:
  ~12 / 19 / 26 degrees high / low / off; on keys every tap is full lock, so asking for the full angle on every tap
  made it hard to drive: players said so), and a tapped key counts as held for a moment (`Car.steerHeld`, synced as the
  11th `TyreState` value). The assist's power ease is capped at 1 (it used to multiply the drive up to 4x below the
  angle, lighting up the rears); its cuts go deeper than the GT3's (600 kW). Held flat at full lock it
  swings between drift and grip every ~1.7 s (a driver feathers it). Hard bots are clean on all 60 tracks, ~9% slower
  than the GT3 (`planGrip` 0.75). Tests: `src/physics/driftCar.test.ts`. **Its own look**, built on the GT3's
  shell and cockpit: 2D `src/render/drawDrift.ts`; 3D `Gt3Model` with `{ drift: true }` (riveted carbon overfenders
  on every arch, wheels further out, gold deep-dish six-spokes and fatter rears, the intercooler in an open grille, a
  heat extractor in the bonnet, side-exit exhausts ahead of the right rear wheel, louvres over the rear window, a deep
  flat lip `driftLipGeometry` and a tall wing on straight uprights with big square endplates `driftWingGeometry`, also
  the debris; front wheels turn 0.6 rad at full steer). Livery `paintLivery(..., drift)`: a slash raked over the bonnet
  and down the front wings in the front colour, the rear quarters torn off in a zigzag in the pods colour, number
  roundels, DRIFT on the tail. GT3 cameras, with the wing cam over its taller wing (`DRIFT_CAMS`). No garage cars;
  no ideal line searched (the F1 line at its speeds).
- **Loaded car bodies** (`src/render3d/customBody.ts`, how-to in `public/models/README.md`): drop
  `public/models/gt3.glb` / `lmh.glb` (e.g. from Sketchfab) to replace the built-in GT3 / Hypercar body
  in 3D, looks only. Its wheels are hidden (by name) and ours kept; it is turned to face forward (names
  front/rear, else the wider tyres are the rear), scaled so its axles sit on ours, merged per material,
  look-alike materials share a draw call, PBR redone as Phong, the interior left off other cars (`DEFAULT_DROP`), untextured
  "paint" materials tinted to the livery (a textured one is the model's livery, kept). Model files are gitignored
  (size, licences); the Porsche 992 GT3 R tried first: 142k triangles, 19 draw calls. Inside: when the model's steering wheel is found
  (`STEER` names, `findCockpit`: centre and lean), your own car keeps the model's interior (`DEFAULT_DROP` parts,
  left off other cars), the cockpit cameras sit where the game's GT driver sits from their wheel, the model's wheel
  turns with the game's (whose rim and dash display are hidden; gloves and arms kept), and mirror materials show
  the rear view (`mirrorUvs` remaps their UVs). Without a wheel found: built-in body and cockpit inside. The bolted-on cameras are moved onto the loaded body (`fittedCams` in `view3d.ts`). Optional
  `models.json` overrides (turn, scale, lift, hide, tint). Draco and Meshopt files load. No file = built-in.
  **Several per class**: `models.json` lists an array per class (files in `gt3/`, `lmh/`, each with an `id` from
  `src/cosmetics/cars.ts`). **They are garage cars** (see Garage): your car is the one you drive in that class (built-in
  if none), other players show theirs, bots a random one by a hash of their id; **K** (3D view, open road) cycles the
  cars you own and the built-in one (`cycleOwnModel`), only the classes on screen are loaded
  in the background, a few seconds after the 3D view opens (one at a time, yours first, 0.8 s apart: each takes 0.06-0.23 s
  to prepare on the main thread); until a model is ready a car shows one that is (never the built-in body after the first).
  **A car is rebuilt only when its own model changes** (`customBodyKey` in the view's key): rebuilding every car whenever
  any model loaded froze a full grid for over a second. Far cars (>45 m, `THREE.LOD`) draw only parts over 0.6 m (a few
  fewer draw calls). A 10-car GT3 grid: ~250-320 draw calls, ~0.8-0.96 M triangles, 60 fps on the dev PC. **Seat** (`seatView`): the solid parts (not glass) are cut by
  the upright plane through the driver's head and, for eye spots on a grid under a roof, the clear pitch band through
  the windscreen is measured; the eye comes from the widest band; the view is framed like a sim (horizon 38% down, bottom edge at the wheel's middle, fov 54-80). Glass (by name, or
  transmission, which Phong lacks) is made clear. Wheels are split into four corners by position (some models merge them into one mesh). Tested
  with 7 GT3s and 2 Hypercars, **published** with credits (CC BY 4.0 by their Sketchfab authors: `public/models/CREDITS.md`,
  `author` in `models.json`, named in the K toast). Shrunk 287 -> 35 MB with `npx @gltf-transform/cli@4 resize --width 1024
  --height 1024`, then `webp`, then `draco`, run separately; never `optimize` (its geometry steps broke the axle fit,
  ~1.4x too big). Originals kept at `D:/Users/rotem/car-models-original`. Shop pictures: `public/models/thumbs/<id>.webp`.
  **Top-down too**: each car has a picture from straight above (`public/models/top/<id>.webp`, + `sprites.json`),
  rendered from the model fitted to our axles by the dev page `/car-sprites.html` (`src/tools/carSprites.ts`, saved
  through a dev-server-only route in `vite.config.ts`; **rerun it after adding or changing a model**). `drawCar`
  draws it (`look.model`, `src/render/carSprites.ts`) over the game's own steering wheels, the built-in GT3 / Hypercar
  until it loads. Who shows which car is one function for 2D and 3D (`shownCarModel` in `cars.ts`; bots by a hash
  of their id). Models are prepared a few ms at a time between frames (`prepareBodySliced`): preparing in one go
  froze the game 130-255 ms per car; now under ~80 ms.
- **Full length** (`src/track/fullLength.ts`): the menu's "Track length: Normal / Full length" (remembered,
  `f1td.tt.length`) drives the circuit at its real size. Each track file says how much it was scaled down
  (`"scale"`: 0.5 mostly, 0.6-0.8 for some, Monaco 1), and `fullLengthDef` scales the centreline, DRS zones,
  pit lane and heights back up (heights too, so gradients stay real). **Width stays the game's** (21 m mostly),
  as do the scenery and landmarks (placed by share of the lap). Laps are 1-2 minutes; the F1 reaches ~360 km/h.
  Its own leaderboards, ghosts and "driven" under `track~full` (`lengthKey`; then `@gt3` as usual, no database
  change); Monaco is already real size, so it keeps one board. Medals in `src/tracks/medals-full.json` per class
  (`npx tsx scripts/full-medals.ts <class>`: the normal author time x the Hard bot's full/normal lap ratio, 1.3-1.8x),
  kept apart so medal skins and counts stay on the normal tracks. No ideal lines searched yet at full length
  (the bots' line is used). Time trial only for now; races could follow as a lobby setting.
- **Track list** (time trial menu, `showTimeTrialMenu`): a searchable list instead of a dropdown,
  with filters All / Not driven / Driven. A track counts as **driven** if you have a lap on the
  board (`bestsOf`, any device, guests too) or started it in this browser (`markTrackDriven`,
  `f1td.tt.driven.<playerId>`); the others get a green **NEW** tag. Each row shows your best and
  medal (signed in). Drive/Back stay pinned at the bottom of the card.

## Draw a track mode

"Draw a track" on the welcome screen (`src/app/drawTrack.ts`, geometry in `src/track/sketch.ts`,
saved list in `src/tracks/drawn.ts`): outline a circuit freehand in a box, and it is made into one
that drives like the real ones. **One screen** (players found four steps of options annoying):
1. **Draw** in one stroke (the drawing direction is the racing direction) and pick a lap length
   (1.8-4.0 km, default 2.6; real ones here are 1.8-4.7). `sketchToCircuit`: the hand's jitter is
   smoothed out, it is scaled to the length, wobbly straights (100 m+ turning under ~12 degrees per
   60 m) are laid straight, no corner is tighter than a 16 m radius (real hairpins here: 15-19 m),
   parts of the lap closer than 33 m centre to centre are pushed apart (except where it crosses itself).
   **Crossing itself makes a bridge**: the stretch drawn later goes over (`TrackDef.bridges`: the
   control point the pen started at, and whether the lap runs against the drawing, so moving the
   start line or reversing never swaps them). Several through one spot stack: ground, 7.5 m, 15 m
   (`applyElevation` in `track.ts` raises each deck until it clears whatever is under it, higher
   decks get longer ramps; Suzuka's crossover goes through the same code, unchanged). Problems:
   crossings flatter than 35 degrees, bridges that can't clear or need ramps over 10% (crossings
   too close, a loop too tight), parts still too close, no straight for the start and pits.
   **They are fixed, not refused** (`fixSketch`, players found drawings too often turned down): a flat
   crossing is bent square (`squareCrossing`: both roads turned apart to 50 degrees, bulging either
   side), one that stays flat or can't be bridged is swapped for two corners (`uncross`, a 2-opt move:
   the lap turns back along the other road, still one loop), parts too close are pushed harder apart,
   then the lap is made longer (to 4 km); where every straight passes a bridge the pit lane takes the
   clear part of one (`clearStretchStart`, an explicit `pit` from/to). The note says what was changed.
   It runs a step at a time (`fixSketchSteps`, ~0.1-2 s) so the page stays responsive. Only "not a
   loop" and the rare drawing it can't fix are left with red rings. `npx tsx scripts/sketch-stress.ts
   [count] [seed] [-v]` runs random complex drawings through it (200: 104 work as drawn, 95 fixed, 1 not).
   **Crossroads** (`TrackDef.crossroads`: positions of crossings that are level, `Track.crossroads`): tap a
   crossing's tag (BRIDGE / CROSSROADS) or set "Crossings" to switch; the fixer also makes a crossing that
   can't be bridged (45 degrees or squarer) a crossroads before lengthening or swapping. Both roads are laid
   flat at one height over ~24 m and eased back into the hills (`flattenCrossroads`; the one drawn on top 4 cm
   higher so 3D never flickers). Each road's edge lines, kerbs, run-off and walls stop short of the other road
   (`clearR` / `clearL`, 2D `trackGraphics.ts`, 3D `trackMesh.ts` and `wallShown`); a yellow box junction is
   painted (`crossroadsBox`). Cars on the two roads collide there (`Track.atCrossroads` in
   `resolveCollisions`), never penalised (who had the right of way is unclear). Bots give way to a car on the
   other road that gets there first (`BotDriver.giveWay`: slow to arrive after it, or stop short if it's in
   it). The grid and pits keep 90 m away. Physics walls stay per stretch, so a car running wide in the middle
   meets its own road's (invisible) wall there.
   **Try again** clears the box; **Surprise me** draws a random twisty circuit (`randomSketch`,
   3.0-3.8 km, rerolled until it works and, if it can, has a bridge; half the time its crossings are crossroads).
   Cars on and under a bridge never touch (`onOtherStretches`). 2D: decks with parapets and a
   shadow (`TrackGraphics.drawDecks`), drawn again over cars underneath; 3D: Suzuka's deck,
   parapets and pillars.
2. **Everything else is automatic**: the start line two thirds along the longest straight with room
   for the pits and off any bridge (`startCandidates`, `startOnBridge`: the grid and pit lane must be
   clear of bridges and the roads under them), the pit side where there is room, up to 3 DRS zones
   on the longest straights (150-700 m, `drsProblem`), a random setting (`SETTINGS`), gentle hills
   (`makeElevation`). Only the lap length and a name are asked (`startFor` picks the start).
3. **OK: drive it** saves it and goes straight into practice in the class last driven (no car
   picker); "Save for later" goes to the list.
Saved in this browser (`f1td.drawnTracks`, up to 30, ids `drawn-<time>`), listed in the lobby and
practice as "name (drawn)"; online the host sends the whole track file, so friends needn't have it.
From the list: Drive (practice, straight in), Race bots, Party race, Race friends (lobby). Not in time
trial (no leaderboards for them). Tests (`sketch.test.ts`): drawn shapes come out within the limits,
a Hard bot laps one cleanly (an infinity and a three-way star too), the later stroke is on top
whatever the start and direction, three roads stack, bots race a full weekend with stops over and
under a bridge.

## Open road mode

"Open road" on the welcome screen (`src/app/openRoad.ts`, world and driving in `src/sim/openRoad/`,
drawing in `src/render3d/openRoad/`, wind and music in `src/audio/ambient.ts`): a calm drive with an
F1 or GT3 (picked in the menu; GT3 has its own calm steering and autopilot pace) through endless natural scenery. No track, timer or rivals; trees, rocks, buildings and fences are solid. 3D only, solo, offline.
Separate from `GameScreen` / `RaceWorld` / `Track`; it shares the real `Car` through `CarWorld`.
- **Maps** (`biomes.ts`, all data): Green Hills, Alpine Pass, Frozen North, Red Canyon, Autumn
  Woods, Sunset Coast, and The Long Way (each landscape fades into the next, `LEG_LENGTH` 9 km).
  Each run gets a random seed; the world is a function of the seed, so nothing is stored.
- **Road** (`road.ts`): x only ever increases (heading within `MAX_HEADING`, ~81°), so it can't cross
  itself and the nearest point can be found quickly: a hairpin swings from one side through straight
  ahead to the other. It ends 6 km behind the start. Height follows the valley floor with limited grade
  and vertical curve. **Nothing is placed by rule, the land and noise decide**: how twisty a stretch is
  comes from noise (`Land.twist`, skewing each biome's straight/radius/angle ranges from open to
  twisty), with kinks, sweepers, double apexes (`SAME_WAY`) and straights that drift (`DRIFT_RADIUS`).
  **Hairpins** appear only where the land ahead is too steep to drive up (`steepness` over the biome's
  `zigFrom`): the road zigzags, each hairpin and leg its own, until it eases off. Check the mix with the
  test "is a real mix", per map.
- **Hills** (`Land.hillLift`, `hilly` in each biome): regions of open and hilly country from noise, part
  of the floor so road and land agree. Between zigzag legs the land blends the two legs' heights
  (`otherStretch`), so there's no step halfway.
- **Fences** (`Road.fence`, drawn in `roadMesh.ts`, kind per biome: rail, wood, wire): over big hills,
  round the outside of tight bends and along drops, with chevrons on hairpins and warning signs before
  tight bends. **Solid** (`OpenRoadDrive.hitFences`): a touch slides along, over 17 m/s into it is a
  crash; a car already outside one isn't stopped by it.
- **Farms** (`farms.ts`, shapes in `render3d/openRoad/farmModels.ts`, `farms` in each biome): out in the
  distance, on gentle ground: crops are the ground's colours (`Land.color`), no trees in fields or yards
  (`plantsIn`), buildings in the plant tiles (no extra draw calls) and solid; field fences, bales and
  animals drawn close up only and not solid.
- **Land** (`land.ts`): mountains and mesas are masked by distance from the road (it runs up a valley);
  the ground banks to the road's edge (cuttings, embankments). `height` takes the grid size, as coarse
  tiles must sit lower beside the road. The coast's sea is on the right, sloping away from beside the road.
- **Driving** (`drive.ts`): race car power, grip, ERS and DRS numbers. DRS is free anywhere and closes
  on braking. Off-road is slow but drivable; under water for 1.2 s puts you back on the road.
  **Trees and rocks are solid** (`plants.ts`: `plantsIn` is the one list of what stands where, for
  drawing and physics alike; only trunks and whole rocks, branches are overhead; shrubs and grass are
  soft). Over 9 m/s along the hit is a crash: stopped, damage shows, 1.4 s with a fade, then back on
  the road stopped, 40 m behind the nearest point, repaired. Slower just bumps off. Road posts aren't solid. **Steering at speed is softened on the input only**
  (`CALM_STEER_SHARE` 0.2 by 85 m/s, `CALM_STEER_RATE` 10): the rate must stay quick, as a slow one
  feeds a weave. Full lock at 288 km/h is a ~400 m radius, so tight bends need a lift and hairpins real braking. The test
  drives on/off keys looked at 8 times a second, flat out.
- **Autopilot** (`RoadPilot`, **F**): W/S set the pace, steering takes over. The tests drive with it too.
- **Cameras**: the same 8 as the race's 3D view (`CAMS`, cockpit by default, remembered in `f1td.cam3d`
  with it): C cycles, or the Camera button bottom right opens the list.
- **Music** is off by default (N, remembered); the wind is always on with the sound.
- **Keys**: C camera, M mirror, T time of day, H hide HUD, N music, F autopilot, R back on the road,
  hold Q look back, Esc menu ("New road", "Change scenery"). Saved: `f1td.openroad.music` / `.km`.
- **Rendering** (`view.ts`): quadtree terrain tiles (`terrainTiles.ts`), road chunks (`roadMesh.ts`),
  merged plant tiles with far/near detail (`flora.ts`), sky, water and motes shaders (`atmosphere.ts`).
  Meshes use local coordinates so long drives stay precise. 113-172 draw calls in chase view (72 in the
  cockpit), over the first-person budget of ~50: the car model alone is 51. Dev: `window.f1road`.

## Ideal racing line (driving aid)

**L** (or Settings: "Ideal racing line") paints the fastest line on the track, in 2D (from just
behind the car to ~320 m ahead, `src/render/idealLine.ts`) and 3D (a ribbon on the road for the whole
lap, `src/render3d/idealLine3d.ts`): **green** full throttle, **yellow** hold the corner, **red**
brake. Off by default (`Settings.idealLine`), any mode.
- **The line** (`src/sim/ai/idealLine.ts`): minimum curvature (curvature squared per metre of line,
  not the bots' second differences, which counted the inside of corners as cheap and cut tight
  apexes), solved on an 8 m grid by Gauss-Newton steps, each a bounded least-squares problem
  (`boxQP`, active set + dense Cholesky). Through fast corners it is one wide arc, like the record
  holders drive. Curvature for the speeds comes from the coarse points (resampling adds ripples).
- **Speeds** (`idealSpeeds`): cornering limit with a share of the grip, braking worked backwards
  with grip shared with cornering (as `Car.step` does). **Cues** (`cues`): an acceleration pass
  (engine + ERS) finds the speed really reached, so red starts at the real braking point.
- **Per track** (`src/tracks/ideal-lines.json`, made by `npx tsx scripts/ideal-lines.ts [id ...]`,
  ~15-70 s a track): edge margin (0.2-1 m: onto the kerbs), corner and brake shares are searched by
  driving laps in the real physics with `LineDriver` (time trial, must stay clean). The stored
  offsets are the line; tracks without one (custom, or no clean lap) use the bots' line. Rerun it
  for a track whose shape or width changes (the offsets must match its sample count).
- The robot's laps are mostly 2-10% off the author medals (Estoril, Watkins Glen, Interlagos ~15%;
  Imola, Sochi, Jeddah, Miami beat them): good players still beat it, but it is far quicker than the
  bots' line (Silverstone 45.3 vs ~51 s). Eleven tracks (Mosport the latest) only got a clean lap with the gentler fallback
  settings (1.4-2 m margin, 90-94% grip), so their lines keep further from the edges.
- **Per class** (`--class gt3|lmh`, files `ideal-lines-gt3.json` / `-lmh.json`; `--out` lets several runs go side by
  side, merged afterwards): searched in that car's physics with its own grid (margins 0.6-1.4 m, corner 0.9-1.05,
  **brake 0.5-0.8**: with the tyre model the robot needs to plan braking much earlier than the F1, and the F1's
  settings ran off on 47 of 60 tracks in the GT3, 24 in the Hypercar). GT3 58/60 clean (Mexico and Adelaide fall
  back to the F1 line at GT3 speeds), Hypercar 60/60; robot laps median 11% (GT3) / 7% (Hypercar) off the author medals.

## Garage (coins, skins, medals)

"Garage" on the welcome screen (`src/app/garage.ts`): tabs **Daily**, **Skins**, **Medals**. The
coin balance shows in the account bar, with a red dot when today's reward or spin is waiting.
- **Signed-in only**, kept in the database: `supabase/economy.sql` (run after `accounts.sql`),
  client `src/net/wallet.ts`. Tables are closed to the public key; RPCs `get_wallet`,
  `claim_daily`, `daily_spin`, `buy_skin`, `equip_skin` do all the sums (row locked, so no
  double claims). Days are **UTC**.
- **Daily reward**: 50/60/70/80/100/120 coins, **day 7 = 300** (weekly bonus), then the week
  repeats; missing a day restarts at day 1.
- **Daily spin** (one free a day; odds shown in the menu, picked by the server): 25 (28%), 50
  (25%), 100 (18%), 150 (10%), 250 (7%), 500 (2%), **2× next daily** (5%), **spin again** (3%),
  **free common/rare skin you don't own** (2%, else 500 coins).
- **Skins** (`src/cosmetics/skins.ts`): shop common 300 / rare 750 / epic 1500 (prices also in
  `skin_shop`; `skins.test.ts` keeps SQL and TS in sync, also rewards and spin odds). **Medal
  skins** count a medal towards every lower one: Bronze 10 bronze+, Silver 15 silver+, Gold 20
  gold+, Author 5 author, Perfectionist author on every track (60). They're worked out from the
  board like medals, so the database lets any `medal-*` id be equipped (not checked there).
- **Cars** tab (`src/cosmetics/cars.ts`): the real GT3 / Hypercar bodies (Loaded car bodies) for 600-2000 coins,
  one driven per class, free to go back to the built-in car (which wears your skin). Database: `car_shop` table,
  `wallets.car_gt3` / `car_lmh`, RPCs `buy_car`, `equip_car` (in `economy.sql`, rerun it; bought cars go in `owned`);
  `cars.test.ts` keeps SQL, TS and `models.json` in sync. Cached per account (`f1td.cars.<id>`), sent in `hello`
  (`cars`, one per class, `cleanCars`) -> `PlayerInfo.cars` -> `Racer.cars` -> `CarView.model`. Looks only, 3D only.
- The equipped skin is cached per account (`f1td.skin.<id>`) so a game starts without waiting,
  sent in `hello` (and the host's constructor), checked with `isSkinId`, carried in
  `PlayerInfo.skin` → `Racer.skin`, and drawn by `drawCar(..., { livery })` for everyone. The lobby
  colour stays the identity on the minimap and name tags; the rainbow item overrides the skin.
  Liveries can have `checks` (chequered pattern) and `shine` (metallic sheen).

## Accounts

`src/net/accounts.ts`, schema `supabase/accounts.sql` (run after `time_trial.sql`). Username +
password only, **no email** (Supabase email sending was a pain), so passwords can't be reset:
after signing up or changing a password a "Save your password now" screen must be confirmed.
Rules (client and database): username 3-16 of `A-Z a-z 0-9 _ . -`, password 8-72 chars with a
letter and a number. Passwords are bcrypt-hashed in Postgres (pgcrypto); sign-in returns a
random session token (stored hashed), kept in `f1td.account`. The tables are closed to the public
key; everything goes through RPC functions (`sign_up`, `sign_in`, `sign_out`, `whoami`,
`change_password`, `submit_lap`). Ten wrong passwords lock an account for 5 minutes. Signed in,
`playerId()` is the account id, the name is the username, and laps are saved with `submit_lap`
so nobody else can post under an account (guests can't insert account ids). Guests still play.

## First-person view (test)

**The plan for first-person F1 (goals, rules, roadmap) is in `docs/first-person-plan.md`: read it
before working on the 3D side.** For now it's a **test button** in the game (bottom right:
"Test 3D view", then "Camera" opens a list of cameras), not a game mode or a menu option.
Offered in time trial, practice and races (bots or online, party mode too; each player picks their
own view; `GameDriver.firstPerson`).

**V** switches to a 3D first-person view (`src/render3d/`, three.js, loaded only
when first used so the top-down game doesn't download it). It is **only a renderer**: the same
`RaceWorld` simulation drives the car, so speed, braking, DRS, ERS, grip and wall hits are
exactly the same as the top-down game. The 2D canvas stays on top and keeps the whole HUD.
- **Cameras** (C cycles, remembered in `f1td.cam3d`; the view in `f1td.view`; `CAMS` in
  `view3d.ts`): cockpit (halo, steering wheel with a live speed / DRS / ERS display), cockpit
  without the halo (its centre bar blocks the view), T-cam above the airbox, nose cam, front-wing
  cam, rear-wing cam, chase cam, far chase cam.
- **The F1 car** (`src/render3d/f1Body.ts`, used by `CarModel`): lofted shapes (cross-sections eased
  along the car), smooth-shaded below a 40 degree crease (`smoothNormals`, also after dents). **The front (nose,
  monocoque ahead of the cockpit, two-element front wing, front arms) stays the original straight-sided design:
  the player preferred it to a rounded 2022 nose.** Behind it: sidepods with an undercut, inlet and downwash ramp,
  coke-bottle engine cover with a narrow airbox, T-cam and fin, shaped floor with edge wings and a diffuser, rear
  wing whose tips roll into the endplates (DRS flap hinged at its trailing edge, `FLAP_HINGE`), beam wing, faired
  rear wishbones and pull rods, slim mirror pods whose back face frames the glass, low-profile tyres on 18 inch five-spoke rims. ~11k triangles a car. Dents use
  smooth value noise (`DENT_CELL` 0.14 m). Dev page `/car-view.html` shows any built-in car from six angles
  (`?class=`, `?color=`, `?damage=f,r,l,r`, `?drs`, `?eye=x,y,z`).
- **Cockpit kit** (`src/render3d/cockpitKit.ts`, shared by every car): each steering wheel is one rounded
  vertex-coloured mesh (F1: shaped body, rubber grips, buttons and rotaries, clutch paddles and the quick-release hub, plus one see-through plane of printed labels like the real wheels, `f1WheelLabels`: ERS, RADIO, PIT, N, OK, DRS, MARK, BOX, the dials' names and position ticks; the display is boxed with a DRS tile, KPH and a labelled ERS bar; GT: suede rim, carbon plate, lit
  buttons), gloves with rounded fingers, blade paddles, and a **carbon weave** on everything painted `CARBON`
  (`carbonWeave`: a shader tweak on the body materials, fades out with distance, no extra draw calls). Switch
  panels are labelled textures (`switchPanel`: GT3/drift on the console, Hypercar left of the wheel); the F1
  has head pads, a harness and the bulkhead (`f1CockpitGeometry`). The drift car has a **hydraulic handbrake**
  (`Cockpit.handbrake`, `WheelInfo.handbrake`): Space moves the right hand off the wheel to yank the lever.
  Cockpit draw calls: F1 ~33, Hypercar ~47, GT3/drift ~52.
- **Driver's hands** (`SteeringWheel` in `carModel.ts`, own car only): arms in the team colour
  and white gloves that never leave the grips. The wheel angle follows the radius the car is
  really turning (`wheelAngle`: yaw rate / speed, plus a little input), so a hairpin is ~2 rad and
  the arms cross like real drivers', a fast corner a few degrees. Arms are two-bone IK
  (`armJoints`, tested to stay inside the cockpit); fingers flick the paddles on gear changes
  (right up, left down), right thumb presses on DRS, left thumb held while ERS is on.
- **Rear-view mirror** (M toggles): one small render (512x128, every other frame) of what's
  behind, shown on the car's wing mirrors from inside the cockpit and as a mirror at the top of
  the screen from the other cameras.
- **Races**: other cars see-through where 2D shows them as ghosts (qualifying, parked), the safety
  car (silver, flashing light bar), name tags over cars (`View3D.project`). Start lights and
  everything else come from the 2D HUD on top.
- **Track** (`trackMesh.ts`): built from the physics' own centreline samples, so the walls stand
  exactly where cars hit them. Ground layers are side-by-side bands, never stacked; each ground
  triangle is wound to face up on its own (bands fold over on the inside of tight corners).
  **Land** (`terrain.ts`, 20 m grid): meets the road's height beside the track, and every grid
  corner of a cell the track (road to walls, pit lane) touches is pushed under that road, so land
  never shows through; `heightAt` matches the drawn triangles. Beyond the grid a flat frame
  (`outskirts`), never a plane under everything (it buried roads lower than average, Eau Rouge).
  Cars and cameras use `Track.roadHeight` (blended between samples, like the road mesh); your own
  car pitches exactly with the camera. Check with `npx tsx scripts/check-3d.ts`. **Nothing on the road**: the dev page `/scene-check.html` (`src/tools/sceneCheck.ts`, `?tracks=a,b` (drawn ids saved in the browser too), `?all` lists run-off too) builds every track's 3D world and reports anything solid 0.2-2.5 m high inside the walls (console: `done: 0 bad`); run it after scenery changes. On the inside of tight corners a sample's wall can land on ground drivable for its neighbours (physics only meets the nearest sample's wall), so those wall pieces, hoardings and fences are left out (`wallShown` in `trackMesh.ts`): they stood up to 2 m onto the road at hairpin apexes on 28 tracks. **Scenery** (`scenery3d.ts`): instanced trees, grandstands with
  a crowd, pit garages, brake boards, start gantry, hills, sky dome.
- **Keep it light**: flat-shaded low-poly, no shadows or post-processing, fog limits the draw
  distance, pixel ratio capped at 1.25. Two passes: the world (near plane 0.5 m, so far ground
  never flickers), then your own car (near plane 2 cm).
- **Look Behind**: hold **Q** (camera above the driver's head, looking back).
- **What makes each circuit recognisable** (`src/render3d/landmarks.ts`): a `"scenery"` block in
  the track file (`SceneryDef` in `src/track/types.ts`), looks only, never physics. `sky`
  (day / dusk / night: floodlight masts, lit windows), `land` (desert / dunes / forest), `alps`,
  `mountain` and `sea` (compass direction), `city` (skyline ring), and `landmarks` placed by
  **share of the lap** (0-1) and side: tunnel (Monaco), water with boats (Monaco harbour, Montreal
  basin, Albert Park lake), crossover (Suzuka: the later stretch rises 7.5 m over a bridge; cars
  and cameras follow the road height, `View3D.heightAt`), hotel over the track (Yas Marina), wheel
  (Suzuka, Singapore Flyer), sphere (Las Vegas: a live LED show in one shader, `sphereShow.ts`: an eye
  that looks round and blinks, the Earth turning, a smiley, fireworks, 10 s each, facing the nearest track),
  tower (COTA's observation tower with its red streamers), pagoda (Indianapolis), flames (Baku's towers), sands (Marina Bay Sands),
  walls (Baku's old city), strip (Las Vegas), stadium (Mexico's Foro Sol), sign (Wall of
  Champions), wallText (small words on the wall itself, in 2D in the run-off beside it: the joke at Suzuka's 130R). **Monaco** (`src/render3d/riviera.ts`): pastel apartment blocks with shutters, balconies with people and shop awnings right behind the barriers (`facades`, one instanced mesh), the Casino with towers, dome, gardens and fountain at Casino Square (`casino`; its gardens keep stands out), the Rock with the palace, cathedral and old town (`rock`), a pool on a deck over the harbour (`pool`), palm rows (`palms`, 2 draw calls), and a harbour of yachts moored stern-to plus superyachts with helipads further out (all boats in the merged mesh). Monaco chase view ~125 draw calls (was 120). Facades have a `style`: `riviera` or `downtown` (brick, stone and glass, up to `size` m tall), each style one draw call, with a lit-window glow map at night; downtown streets and palms line Singapore, Baku, Valencia, Long Beach, Adelaide, Detroit and Phoenix (palms at Miami). **Country circuits** (`src/render3d/countryside.ts`): `village` (houses with gabled roofs, windows and chimneys round a church with a spire; the whole village is kept clear of forest), `turbines` (wind turbines whose rotors turn, two instanced meshes, ≤14 per track) and `castle` (curtain walls, towers and a keep with a flag on a hill: the Nürburg). Villages at Spa, Imola, Monza, Mugello, Red Bull Ring, Hungaroring, Magny-Cours and other old circuits; turbines at Paul Ricard, Reims, Zandvoort, Jerez, Istanbul, Buddh, Anderstorp; palms at the desert and tropical tracks (Jeddah's whole corniche: 307 palms, +3 draw calls). A `from` 0 `to` 1 range is the whole lap. **Real trees** (`src/render3d/trees3d.ts`): every track has a `flora` (temperate, alpine, boreal, pine, dunes, mediterranean, desert, semiarid, eucalyptus, tropical, eastasia) that sets which kinds grow there (spruce, Scots pine, stone pine, cypress, poplar, birch, oak, olive, palm, scrub, acacia, eucalyptus, rain tree); never a kind that doesn't grow in that region. **Where** they stand comes from OpenStreetMap where we can line the circuit up (`scripts/osm-trees.ts` with bacinger's GeoJSON, like `elevation.ts`; files `src/tracks/trees/<id>.json`, `src/track/treeMap.ts`, loaded on demand): woods by leaf type planted thickly within 140 m of the wall and thinned beyond (≤5500 map trees), parks sparse, scrub, orchards in rows, and every mapped single tree / tree row where it really is (Albert Park, Monza, Bahrain...). Open farmland stays open (a few hedgerow trees). The 2D view draws the same map (`Scenery` with a `TreeMap`, tiles redrawn once it loads). Tracks traced from OSM without a kept GeoJSON (Brands Hatch, Jerez...) were fitted to the map first (below). One draw call per tree kind plus one for all trunks. Hockenheim (71% forest, 5300 trees): 119 draw calls, 16.7 ms frames. Map data © OpenStreetMap contributors (ODbL). **Real lakes and rivers** come from the same files (cover `water`: natural=water, riverbanks, reservoirs; not the sea, whose coastline is a line): `waterOf(track, map)` gives each connected lake a level a metre under the lowest road beside it, the land dips under it, trees and stands keep out, drawn as flat quads per row run (3D, one mesh) and in 2D; ponds under 6 cells are left out. 54 of the 60 tracks' files have water (Albert Park's lake, Montreal's river and basin, Rio's lagoon, Baku's bay, the Detroit River...). Overpass's main server often fails: the scripts retry and switch to a mirror (`OVERPASS_URL` picks the first one); run one track per call so a failure doesn't stop the rest. **Tracks without a kept trace** are lined up with `scripts/fit-osm.ts` (rough centre, raceways or streets from Overpass, shift searched; writes `fit-<id>` features with the origin that `osm-trees.ts` reads): all 20 fitted to 1-9.5 m (Reims needed `--search 2000`), kept in `scripts/fitted-osm.geojson`, so every real track has a tree file. **Real places, really placed**: `scripts/geo-landmark.ts <geojson> <track> <lat> <lon>` turns a real spot into a landmark's `at` / `side` / distance past the wall, so these stand where they really are (`src/render3d/venues.ts`, merged mesh): `arena` (Miami's stadium inside the loop), `dome` (Montreal's Biosphère, a wire lattice over a see-through skin, +2 draw calls), `roof` (Yas Island's red theme-park roof, no names or logos). **Skylines**: `city` is `true` (towers all round: Baku, Mexico City, São Paulo...) or a compass direction (Detroit, Long Beach), and `downtown` `{x, y, size, tall}` is a real downtown at its real spot (Melbourne over the lake, Montreal across the river, Adelaide, Madrid's four towers), pulled in to 1.9 km and drawn unfogged but hazed towards the sky (one more instanced mesh). Miami, Indianapolis and Valencia have no tall towers (none there). **Old track** (`scenery.ruins`, `scripts/osm-ruins.ts <geojson> <track> <feature> <name regex>`, drawn by `src/render3d/ruins3d.ts` in the merged mesh): Monza's 1955 banked oval from OpenStreetMap's ways (Sopraelevata Nord / Sud, the back straight), weathered concrete banked up on the outside of its curves by curvature, carried over the road course on its real bridges (7 m over the road), left out where it shares the main straight, and never solid inside a wall unless it passes 5 m or more overhead (then a thin deck with an underside). Looks only. **Real horizon** (`scripts/horizon.ts`, SRTM 90 m via OpenTopoData): `scenery.horizon` holds how high the land rises above the horizon every 10° (1000 x tan, out to ~34 km, Earth's curve allowed for); `Scenery3d.addSkyline` draws it as one unfogged ridge ring matching those angles (Monaco's cliffs, the Alps over the Red Bull Ring, the Ardennes at Spa, nothing at Miami, Bahrain or Zandvoort). Without it, the old made-up hills. The made-up snowy `mountain` cones went from Barcelona, Rio and Mugello (their real hills show now); Fuji and Sochi keep theirs (the real snowy peaks). Big landmarks move further out until clear of every part of the track, and warn in
  the console if there's no room. Every real circuit but Silverstone, Donington and the test track has a
  block (Hockenheim's Motodrom is a stadium).
  Note: Monaco's start line and pits in the track file are at Casino Square, not on the real
  start straight (corners match the real lap from there).
- **Party items** (`items3d.ts`, from the same `ItemView` / `ItemState` the 2D view draws): Mario Kart
  style boxes (see-through rainbow cubes with a "?", spinning, bobbing, glowing; they shatter when hit
  and pop back in), rockets and blue shells with smoke trails, oil / tyre barrier / mine (owner only) /
  smoke cloud you can't see through, and effects on the car's own model: boost flames, shield bubble,
  rainbow paint + sparkles, magnet on the nose with field lines, oil swirls, lightning bolt from the
  sky, the hook on a cable caught on the rear wing, nearly invisible ghost cars, explosions, teleport
  flashes, knocked-out cars spinning (own car: camera shake). Name tags hide inside smoke. Repeated
  things are instanced; effects are camera-facing quads in a few shared meshes (~10 draw calls).
- **Pit stops**: painted boxes, name boards, box lights and the crew at work (see Pit stops).
- **Wheel display**: 15 shift lights (green, red, blue; all flash at the shift point, `shiftLights`
  from `engineRpm`), gear big in the middle, speed to the right, tyre + wear and live delta in a small
  row. Messages take over the top (`wheelNote` in `render/messages.ts`: SC, SC IN, GREEN, +5s, PB, PIT;
  BOX blinks only when the HUD's banner would show, `boxCalled`: near the pit entry, and never for 30 s
  after a reset). Flags on the lights (`ledColors`): all flash yellow under the SC, green at the
  restart; the two end lights flash blue when DRS is ready. Gloves and trim follow the skin.
- **Wheel feel**: sliding after a hit, the driver catches it with opposite lock (`wheelAngle` slip +
  upset). Kerbs and hits only vibrate the wheel and hands with the head movement setting on (players
  didn't like it while steering).
- **Head movement** (`feel.ts`, `HeadMotion`; Settings "3D view: head moves...", `headMotion`,
  **off by default**: a steady view is easier to drive, and handling is never affected): g-forces
  push the head on a spring (forward under braking, out of corners), kerbs drum, gravel shakes,
  a hit (`Car.upset` jumping) jolts it. Bolted-on cameras only shake.
- **Race look** (`View3D.setRace`): start lights on the gantry (`Scenery3d.setStartLights`), and
  wetness: grey sky and fog, duller light, darker road; rain falling round the camera (streaks
  towards you at speed) while it is wet or getting wetter (not while drying); spray behind cars
  (`rain3d.ts`); drops on the visor in the cockpit cameras, blown outwards at speed (`Visor`).
  The 2D rain overlay is top-down only.
- **Tyres** (`tyreFx3d.ts`, `particles3d.ts`): the physics has no lockups or wheelspin, so these are
  read from the inputs: smoke on some hard stops (fronts, rolled per stop), launches (rears) and
  slides; dark rubber on the road that builds up over a race (ring of 3000 quads, cleared on a new
  race); dust off the road and stones from gravel; a faint veil of hot air from the exhaust (a veil,
  not true refraction: no post-processing). Wet roads hardly smoke and take no rubber.
- **Marshals** (`marshals3d.ts`): posts round the lap wave yellow under the SC and green at the
  restart; one past the line waves the chequered flag from the leader's last lap.
- **Car lights** (`carLights3d.ts`): night and dusk: pools of light ahead, tail lights and their red
  reflections on the road; wet: the blinking rain light and its reflection.
- **The finish** (3D only): taking the flag holds the camera on your car for 4.5 s with a hand off
  the wheel (`raisedHand`: fist pump for a win, else a wave) and P1 on the display. When the race
  ends, a 10 s podium (`celebration3d.ts`: steps, confetti, fireworks; ENTER skips) comes before the
  results. In the top-down view results show straight away.
- **Replay** (`app/replay.ts`, "Watch last lap" on the results): every car at 20 Hz for the last
  150 s, on each machine for itself. Opens in 3D from your last lap: ← → change car, C camera,
  ENTER back.
- **Race day extras** (all looks only, budget: a few draw calls, nothing per car, made on first use,
  no work while idle; particles and sparks skip their loop and upload when empty):
  **team radio** on the wheel as a lap ends (`radioLine`); **sparks and carbon dust** on hits (from jumps
  in `Car.upset`, so clients see them); **backfires** when lifting at speed; **worn tyres** go dusty and
  **marbles** (`trackLife3d.ts`, one Points mesh, more shown as the race goes on) gather off the line;
  **grid crew** (`raceDay3d.ts`, umbrellas in the wet, walk off when the lights start); **fly-over** at
  lights out; **the sun sinks** through a day race (light, sky and fog warm, shadows slide out;
  `setRace` only touches them in 40 steps) with **clouds** (one textured disc); **TV cameras** in replays
  (`tvCamera.ts`: trackside, helicopter, tracking; C goes on through the onboard cameras); a **fly-around**
  behind the tyre picker until you're ready (`tourShot`); **"Best moment"** on the results (`noteMoments`:
  real overtakes and big hits, slow motion on the TV cameras).
- **Brake discs** glow orange after big stops (`brakeHeat`, from each car's synced brake and
  speed). **Sparks** (`sparks3d.ts`) from the floor at top speed and in compressions (the road's
  vertical curve, as `Car.step` weighs the car). Drivers' helmets (with a visor) turn into
  corners and lean out of them; other cars have a small steering wheel.

## Sound & settings

- `src/audio/sound.ts`: recordings in `public/sounds/` (named in `sounds.json`, see its README) are
  used when present (engine loops pitched to the revs and crossfaded); anything missing is
  synthesized with Web Audio. Sound follows the car
  the camera is on: V6 engine (revs from speed and gear, drop on upshifts, rev on the grid,
  pops on lift-off, limiter bounce), turbo, ERS whine, wind, tyre squeal, kerb/gravel rumble,
  hits, and beeps: DRS available, DRS flap open/close, pit limiter on/off, each start light.
  Muted while paused, in a hidden tab or off the game screen.
- **Engine recording**: `engine-10500.wav` and `engine-11500.wav` are two steady-revs stretches cut from a
  2026 Audi onboard (the source mp3 stays local, gitignored), pitch-flattened, looped with a crossfade,
  one copy each (detuned copies of the same recording sounded washy). The game's F1 revs (9000-11800)
  barely need pitching. The GT3 uses them pitched down (no GT recording yet).
- `src/app/settings.ts` (`f1td.settings`): sound on/off, volume, engine sounds (on by default since the
  recording; a player who turned them off before keeps them off), beeps, and the
  **big live delta** (top centre, green ahead / red behind, against your best or the ghost).
  On the welcome screen (Settings) and in the Esc menu.

## Driving & physics

Top-down 2D car physics that feels like an F1 car:

- **Throttle / brake / steering**, with acceleration that drops off at higher speed and
  strong braking.
- **Grip model**: grip comes from weight + downforce and is shared between braking/
  accelerating and cornering. Steering sets a turn rate, capped by the tightest turn the
  tyres can hold at the current speed. Too fast for a corner = the car runs wide (onto
  grass/gravel, maybe into the wall); it does **not** spin. This was chosen after a
  slip-angle tyre model proved too hard to control on a keyboard.
- **Racing line matters**: corner speed depends on the radius actually driven, so the classic
  wide-in, apex, wide-out line is faster than the middle of the road, and hugging the
  inside is slowest (tested in `src/sim/ai/lines.test.ts`). The bots' line minimises
  curvature (4th-order smoothing), not length.
- **Downforce**: more grip at high speed and less in slow corners, so fast corners and
  hairpins feel different.
- **Hills (real elevation)**: track files carry real terrain heights (`"elevation"`, every 10 m
  of the lap, from SRTM via `scripts/elevation.ts`; real gradients, so heights are scaled like
  the track; a cubic B-spline between the points, and side-by-side stretches evened out by
  `scripts/level-heights.ts` so the data's buildings don't stand one on a 20 m wall). The weight
  change uses the vertical curve over ~80 m (real dips and crests, not data bumps). Physics (both views): gravity along the slope (slower uphill, longer braking
  downhill), and the road's vertical curve changes the car's weight on the tyres: lighter over
  crests, heavier in dips like Eau Rouge (`Track.slope`, `Car.step`; weight 0.3-1.8x, downforce
  unaffected). A stopped car with no throttle doesn't roll. Bots plan for it (`speedProfile`).
  Top-down shows climbs darker and descents lighter. Suzuka's crossover bridge is part of the
  heights too (the later stretch is 7.5 m over the earlier one). Not yet: Fuji, Valencia,
  Yeongam, Buddh (traced from OpenStreetMap, not in the source data) are flat.
  **Lap times**: hills changed laps by up to ~1% (`scripts/elevation-ratios.ts`, Hard bot flat vs
  hilly; `src/tracks/elevation-ratios.json`). Times on the 18 tracks that changed by 0.2%+ were
  rescaled rather than reset: medal times, times kept in the browser (`src/net/adjustTimes.ts`,
  once) and the global board (`supabase/elevation_adjust.sql`, run once in Supabase after
  deploying; ghosts replay stretched to match). The 3D ground fix (smoother hills, evened-out heights)
  moved four more by 0.4%+ (Monaco -1.3%, Baku -0.7%, Magny-Cours -0.5%, Spa +0.4%): a second
  step on top, `src/tracks/ground-ratios.json` (`ADJUSTMENTS` in `adjustTimes.ts`, medals via
  `scripts/ground-adjust.ts`, board via `supabase/ground_adjust.sql`, run after
  `elevation_adjust.sql`). Do the same for any later physics change that moves lap times: add
  a step, never edit an old one (browsers and the board may already have applied it).
- **Slipstream**: following within 60 m behind another car (and up to 4 m to the side,
  so it holds while pulling out to pass) lowers drag, up to 35%.
- **DRS**: in marked DRS zones, a player within ~1 second of the car ahead (at the
  detection point) can open DRS for a top-speed boost. DRS closes on braking. Disabled
  on lap 1 and in the wet (real rules). Cars in the pit lane or wrecked don't count at
  detection and can't open DRS. When open, the whole rear wing is drawn bright green.
  In a zone the HUD shows "press SPACE", or why not: "not within 1 s", "from lap 2",
  "off: rain", "off: safety car" (`DrsHint` in `src/sim/world.ts`).
  **Fairness**: every track's zones are worth 0.4-1.2 s a lap to a Hard bot (tested in
  `src/sim/drs.test.ts`; currently 0.54-1.01 s). Full bot races on every map check that
  each car crossing a detection line gets DRS exactly when it is within 1 s and past lap
  1, and a network test checks a client's DRS reaches the host and back.
- **Surfaces**: track (full grip), kerbs (slightly less), grass/gravel/dirt (drivable
  but slower with less grip; you can always drive back onto the track), walls/barriers
  (collision).
- **Walls**: a car only meets the walls of the stretch of track it is on (`Track.wallContact`),
  so where two parts of a track run close together (Baku's castle section next to the
  main straight) it can't be pushed through onto the other one.
- **Track width**: 21 m (wider than real F1 tracks, ~12-15 m): at half scale with keyboard
  steering, narrower tracks made it too easy to hit the walls and each other.
- **Track scale**: keep tracks compact. Laps should be roughly 30–60 s, so real circuits
  are scaled down rather than built at full size.
- **Camera**: follows the car and zooms out a little with speed. **Default: fixed north-up
  map.** Press **C** for the optional rotating view (the map turns so you always drive up),
  remembered between games. The rotating view must stay opt-in: a turning map is
  disorienting for some players and can cause motion sickness.
- **Tyres**: **Soft / Medium / Hard / Intermediate / Wet** (`src/sim/tyres.ts`). Life (laps to
  the 75% cliff, `tyreLife`) is a **share of the race** so every race length has a strategy:
  S 50%, M 75%, H 110%, I 80%, W 100%, but **never under S 4 / M 6 / H 9 / I 6 / W 7.5 laps**
  (also the life outside races). Dry grip S 1.025 / M 1.0 / H 0.975. Grip drops slowly with
  wear, then sharply past the cliff. A lap at the limit (`PUSHING_LOAD`) wears exactly the
  listed rate, so the life shown is what a fast player gets; gentle driving saves up to 25%,
  sliding / going off cost a little (max 1.5x). Rain tyres wear double on a dry track.
  **Balance** (`npx tsx scripts/tyre-strategy.ts`, test `tyreBalance.test.ts`): with the
  two-compound rule all one-stop pairings are within ~0-3 s; without it the best no-stop
  tyre wins (softs only in races of ~5 laps), as a stop costs 15-27 s.
  **Host setting "Tyre wear"** (on by default); always off in races under 5 laps without a
  mandatory stop (`Session.tyreWear`).
- **Brake boards** (150 / 100 / 50 m; 150 only after a long fast stretch) are drawn before slow corners that
  follow a fast stretch. **They are foam and smashable** (`src/render/trackProps.ts`, looks only, never
  physics): a car hitting one throws it tumbling ahead (lighter than the car, so faster), it bounces, slides
  and lies flat, shedding foam crumbs; over 32 m/s a board snaps in two. Boards fly far (a 50 m/s hit throws one ~140 m, 85 m/s ~280 m) and can clear the wall when high enough. Orange foam blocks sit at chicanes
  (inside of the first apex, or in the escape road straight on where the inside has no room, like Monza).
  Walls stop them. Marshals stand them back up 18 s later once no car is within 70 m; a new race resets them.
  Each machine works it out from the cars it shows (`GameScreen.knockProps`, every car not ghosted by an
  item, not in the pits; qualifying cars too). Drawn live in 2D (`drawProps`, no longer baked into the
  tiles) and instanced in 3D (`props3d.ts`: one draw call per board number, one for blocks, one for crumbs;
  the boards were two meshes each before). A soft foam whump (`GameAudio.foam`) near the followed car.
  Tests: `trackProps.test.ts`.
- **[OPEN]** Fuel load / car getting lighter over the race? (Probably skip at first.)
- **ERS boost** button with a battery meter (see Controls).
- **Auto ERS / Auto DRS** (Settings, off by default, `Settings.autoErs` / `autoDrs`, applied in
  `GameScreen.driveAids`, so they just press Shift / Space for the player and need no network
  change). Auto DRS holds the button, so it opens wherever the rules allow. Auto ERS
  (`src/sim/autoErs.ts`) deploys only where extra power adds drive (F1: above ~190 km/h, under
  that the car is traction-limited), worth (extra accel / speed) x time to the ideal line's next
  braking point against how empty the battery is, and always with a full battery. Measured with
  `npx tsx scripts/ers-bench.ts`: ~0.67 s/lap vs ~0.53 holding Shift on every straight, 0.21 the bots' rule.

## Controls

About 7 race keys, like the handful of buttons an F1 driver really uses on the wheel.
No handbrake: F1 cars don't have one, and drifting comes from overdriving the grip.

| Action | Key | Notes |
|---|---|---|
| Throttle / brake / steer | **W A S D** and **arrow keys** (both work) | Keyboard is on/off, so throttle and steering ramp smoothly in code |
| DRS (drift car: handbrake) | **Space** | Drift car: hold for the handbrake. Others: press once (or hold): opens in a DRS zone when allowed (within 1 s at detection in races) and stays open to the end of the zone or until you brake. A press up to 0.75 s before the zone counts. The HUD says why when it isn't allowed |
| ERS boost | **Shift** (hold) | Extra power from a battery meter that drains while used and recharges under braking |
| Pit limiter | **P** | Forced on by the pit autopilot anyway; no speeding penalty |
| Tyre choice | **1-5** (Soft / Medium / Hard / Inter / Wet) | Next tyres for the pit stop; on the grid it picks starting tyres |
| Camera view | **C** | Fixed map (default) or rotating (you always drive up) |
| Switch driver | **← / →** (or A / D) | Spectating only: after your qualifying lap, once you've finished, or when you joined late |
| Use item (party mode) | **E** | Fires on the press |
| Ideal racing line | **L** | Green throttle, yellow hold the corner, red brake (also in Settings) |
| Ghost | **G** | Practice (and drawn tracks): your best lap this session as a cyan see-through car, from the second lap (`PracticeDriver`); time trial: cycles the ghosts |
| First-person view | **V** | A test (also the button bottom right); then **C** cycles the 8 cameras, **M** mirror on/off, hold **Q** to look behind |
| Reset to track | **R** | 5 s wait, no penalty. Qualifying: back to pit exit |
| Menu | **Esc** | No real pause online; just opens the menu |
| Mouse driving | **click the track** | Car steers towards the cursor (full lock 25° off its heading, `GameScreen.mouseSteer`); left button throttle, right brake, middle DRS; keys still work. Pressing a steering key switches back to the keyboard, so a resting mouse never steers (`Mouse` in `src/game/input.ts`) |

The timing tower is always shown (no Tab needed).

**Controller** (`src/game/gamepad.ts`, Xbox layout via the browser's standard mapping, any mode):
RT throttle and LT brake (analog), left stick steering (analog, dead zone + curve, `stickToSteer`),
merged into `Keyboard.driverInput`. Every other button sends the key it stands for as a real
keydown/keyup on the document (`BUTTON_KEYS`: A DRS, X ERS, B item, Y camera, RB R, LB Q, View
Enter, Menu Esc, L3 V, R3 P, D-pad arrows), so new keys need no controller code. While a menu
(`#ui .screen`, tyre picker included) is up, the D-pad / stick moves focus between its buttons
(`moveFocus`, nearest in that direction), A presses, B or Menu clicks Resume/Back. A toast on
connect, and a "Controller connected" bar bottom centre while one is (`showBar`). Analog values go over the network as they are (`packInput`).

- Keys should be **rebindable** later.
- Note: the 2026 F1 rules replaced DRS with active aero plus a manual-override boost. We
  keep **DRS + ERS** because it's well known and fun in a top-down game.

## Rules to enforce

- **Start**: 4 s on the grid (held still), then 5 red lights 1 s apart, then lights out
  after 0.5-2.5 s. Moving forwards more than 1 m before lights out = **+5 s jump start**.
  No reversing on the grid.
- **Track limits: none.** Running wide never gives a warning, a deleted lap or a penalty
  (players found it too punishing). Grass and gravel slow the car hard, so cutting never
  pays. `LapTimer.offTrack` (all four wheels past the edge; kerbs count as track) is still
  tracked, e.g. to check bots stay on the road.
- **Timing**: three equal sectors; a lap only counts if the car passes every sector line
  in order (no faking laps by reversing). Uses simulation time, not wall-clock time.
- Pit lane speed limit (enforced by the autopilot, no penalty).
- DRS rules (as above).
- **Mandatory pit stop**: every car must pit at least once and use at least two
  different dry compounds (as in real F1 dry races). A car that doesn't gets **+30 s**
  at the finish. Only in dry races, and only when the host enables it.
- **Finish**: when the leader completes the laps, everyone else finishes on their next
  line crossing (or 60 s later). Results order = race time + penalties.
- **Collision penalties, fairly assigned.** Only the driver **at fault** gets penalised,
  never the victim. The game decides fault with simple checks:
  - Who hit whom: the car whose front hits the other car's rear or side is the likely
    culprit.
  - Closing speed: the faster car running into a slower car ahead is at fault.
  - Position before contact: the car that was clearly ahead/alongside and holding its
    line counts as the victim.
  - Divebombs: a car that brakes far too late and slides into someone gets penalised.
  - Unclear or racing incidents (both partly at fault, light contact) get **no
    penalty**. When unsure, don't penalise.
  - Penalties are time penalties (e.g. +5 s / +10 s) shown to everyone with a short
    reason.
  - **Implemented** in `src/sim/collisions.ts` (`judge`), using each car's track position
    over the last 1.5 s: wrong-way driver is at fault; on a straight, a car that **moved
    across in front** of another less than 0.8 s before being hit is at fault (not the car
    that hit it); a car that **moved sideways into a car alongside** (front wheels level
    with its middle) is at fault; a car turning in on one that is *not* alongside is only
    blamed on the other car if it came >6 m/s faster (a dive-bomb), else racing incident;
    otherwise nose into gearbox = car behind; nose into side while closing >2 m/s faster =
    the hitter; everything else = racing incident. The penalty reason says which.
    **The car in front is almost never at fault for being hit from behind**, even while braking
    or drifting over to its line: it's only blamed for "moved across in front" if it cut
    across on a straight less than ~a car length (11 m centre to centre) ahead, under 0.8 s
    before the hit. In a corner, a car turning in only owes room to a car properly alongside
    (front wheels past its middle). "Wrong way" means moving backwards, so a spun car that
    is hit is never blamed. Only hits over 11 m/s (~40 km/h closing) are judged. A driver's
    first **two** minor at-fault hits are **warnings**; after that +5 s. Hits over 18 m/s: +5 s
    at once; wrecking the victim: +10 s. A pair is judged at most once every 3 s.
- **Safety car** (`src/sim/safetyCar.ts`, rules in `Session.updateSafetyCar`; host setting,
  on by default). A **wreck** brings it out (max 2 per race, 60 s apart, never once anyone
  is on the last lap). It appears 150 m ahead of the leader and drives the racing line at
  an easy pace (70% grip, max 160 km/h), slowing to 80 km/h if the field is far behind
  (e.g. everyone pitting). It is not a racer: no physics, no collisions.
  - While out: **no overtaking**, **no passing the SC**, **DRS off**. Breaking either rule is
    **+5 s, at most once per driver per safety car**. Passing a car under 22 km/h
    (`SC_SLOW_CAR`) or one that has been under 60% of the SC's pace in the last 3 s (`holdingUp`, so
    a brake test never gets the car behind fined, bot or player), anything in the pits, or a car that left the pits under 5 s ago is fine. Pit lane open, and the race engineer
    says box for a **cheap stop** if a stop is still owed or tyres are 40%+ worn.
  - **"SC in this lap"** after at least 25 s once no car is still wrecked and the whole
    field has queued up behind it (after 60 s, just the leader; after 90 s, regardless).
    Lights go out and it turns into the pit entry. **Restart at the line**: each car may
    overtake once it crosses it. DRS is back a lap after the restart.
  - Bots queue at the SC's pace (so nobody brakes mid-corner), in single file on the line of
    the car ahead (on a different line through a hairpin they'd get ahead without passing),
    never overtake under it (any car ahead, wherever it is across the track), and take the
    cheap stop. Tested with a slow human off the racing line in `safetyCar.test.ts`. Clients get its state in `SessionSnap` and its position in
    each 20 Hz snapshot. Drawn as a silver road car with a flashing amber light bar.
  - Why it's worth having even though everyone can reset: it bunches the field (gaps
    vanish, so restarts are a fight), makes a cheap pit stop a strategy call, and makes a
    crash matter to everyone.
- **[LATER]** Virtual safety car.
- **[OPEN]** Blue flags?

## Collisions

- Cars collide with each other (oriented-box SAT + impulses with spin) and with walls.
  Car-to-car hits count 60% as hard as wall hits for damage. Off in qualifying (ghosts).
- **No contact** (host setting, off by default): in the race, cars pass through each other (no
  hits, damage or collision penalties); slipstream, DRS and the safety car still work. Cars
  overlapping another one are drawn see-through (yours too) while they pass (`overlapping` in
  `src/app/game.ts`).
- **Carrying too much speed into a corner should end badly**: the car runs wide,
  off the track onto grass/gravel (which slows it hard and has little grip), and can
  end up in the wall.
- **Per-part damage** (`CarParts` in `src/physics/car.ts`), where the hit lands decides
  the part: **front wing** (understeer: up to -40% turning grip), **rear wing** (-45%
  downforce, -12% power), **left/right side** (more drag, -15% grip, and the car pulls
  towards the damaged side). Overall damage = the worst part. Shown as a green/yellow/red
  car diagram under the minimap.
- **Visual damage** on the car itself (looks only, from `Car.parts`, so the same for everyone;
  shows from 8%): 2D (`drawCar` `parts`) bare carbon patches and scratches on the damaged side,
  nose or tail, more of them the worse it is; wings twisted back on the side that took the hit,
  with a crack, losing that endplate past 45% (front) / 50% (rear); wheels knocked out of line
  past 40% side damage. 3D (`CarModel.setDamage`): the body mesh dented in (`dentAt`: sidepods
  cave in, the nose crumples back, the tail pushed in; uneven but a function of position only, so
  faces stay joined; rebuilt only when damage changes by 5%), carbon scuffs on the panels, wings
  drooping and twisted on their mounts, wheels leaning and turned out of line.
- **Hit reactions** (`Car.upset`, 0-1): a hit over 5 m/s along the normal (walls count 60%)
  unsettles the car for up to ~0.8 s: 65% less sideways grip and the steering barely holds the
  rotation, so the push and spin from the impulse play out (a T-bone shoves the car across the
  track, a hit on a rear corner spins it) before the tyres bite again. Sent in `CarSnap.up`.
- **Parts come off only in the biggest hits** (`Car.impact`, `Car.lost` bits `LOST_*`): front
  wing from 13 m/s at the nose (a car-to-car hit counts 60%, so ~78 km/h closing), rear wing from
  15 m/s at the back, a wheel (and the car is out) from a 19 m/s side hit or any wreck (above 30%
  over the crash speed, both wheels on that side). A lost wing works as a fully broken one (0.8)
  until a pit stop or reset repairs it; 2-4 carbon shards from 9 m/s. HUD: "FRONT WING GONE · box
  for a new one". Drawn without the part in 2D (`drawCar` `lost`) and 3D (`CarModel.setLost`).
- **Debris** (`src/sim/debris.ts`, `RaceWorld.debris`, max 48): the part flies off with the car's
  speed plus a kick outwards and up, bounces (wheels hop and roll far), slides to a stop (3x
  quicker on grass/gravel), bounces off walls, and is cleared after **30 s** (fades/shrinks the
  last 2 s). Cars knock it on; a hit over 6 m/s damages the car where it touched (wing up to 0.12,
  wheel up to 0.22 + upset and a sideways kick), once per piece per 0.8 s, never knocking parts
  off. Shards are harmless. Pieces in the air over 0.8 m pass over cars; cars in the pits, parked,
  wrecked or party-mode ghosts miss it. **Bots steer round** wings and wheels on their path
  (`BotDriver.avoidDebris`, 2.6 m clearance, seen 30 m + 1.6 s ahead; easy bots 1.1 s). Host only;
  clients get it in each snapshot (`DebrisSnap`) and move it on between them. Drawn by
  `src/render/debris.ts` and `src/render3d/debris3d.ts`. Tests: `src/sim/debris.test.ts`.
- Below the crash threshold, a damaged car **always stays drivable enough to reach the
  pits**. Normal damage has a cap and never stops the car. Repairs happen at a pit stop
  (and add time to the stop).
- Pit boxes are spread over the lane (about 13 m apart at Silverstone) and the autopilot
  only moves over into its box at the last moment, so a car parked in the box before
  never blocks it (this jammed the lane when the whole field pitted under the SC).
- **Big crashes wreck the car** (above a set impact speed). Then **R** (for every player,
  online too): in a race, back on the centreline where you crashed (never off the road; beside it or a
  few metres back if a car is there, `Session.clearSpot`), repaired; in qualifying,
  back to the pit exit (a timed lap in progress is lost). Always a **5 s wait** as a ghost,
  never a penalty (practice too). Bots reset
  themselves 2 s after wrecking. Leaving the race counts as DNF.

## Pit stops

- The pit lane runs alongside the **start/finish straight** (and gentle bends either side),
  like real circuits. Track files can set the real side: `"pit": {"side": "right"}`
  (Silverstone: right). Without it, the side with more room is used.
- A pit wall separates the lane from the track, with openings at the entry and exit.
- **Entering**: drive into the lane through the entry opening. No speeding penalty (players
  found it annoying): the autopilot brakes you to 80. From then on the car **drives itself** to the
  driver's own box (one box per car, 10 boxes), with the limiter on.
- **The stop**: 3-4 s stationary (3 s + up to 1 s crew variation, deterministic), plus
  5 s per 100% damage for repairs. The tyres chosen with keys 1-5 are fitted, but **a stop
  always changes compound** (`pitTyre`): picking the set already on the car fits the nearest
  other one (S→M, M→H, H→M, I↔W), so a stop on any lap counts for the mandatory stop.
- **Leaving**: the driver drives off; the pit limiter (80 km/h) stays forced on until the
  car is past the lane.
- **No contact in the pits**: a car in the pits (driving in, stopped, or leaving until it's past
  the lane end) passes through every other car (`resolveCollisions` skips it), so a busy lane or
  a car rejoining never causes a crash. Drawn see-through while it overlaps another car.
- **Pit stop animation** (`src/render/pitStops.ts`, looks only, from each car's pit phase so it is
  the same on every client): the crew walk out of the garage as the car comes in (carriers holding
  the new tyres), jack it up, wheel guns flicker, old tyres carried off and the new compound shows
  on the car, the box light goes red then green, release smoke and rubber, crew walk back. Drawn
  top-down (`src/render/pitCrew.ts`) and in 3D (`src/render3d/pit3d.ts`, instanced, with a name
  board and light post per box). 3D crew (`src/render3d/crew3d.ts`) have jointed arms and legs,
  posed by `CrewAction` (`crewPose`): stride out, stand by, kneel with a shaking wheel gun, hold a
  tyre, hands on the car, brace on the jack, cheer the car away (tested to stay on the ground). Boxes are painted in the team colour with a stop bar and the
  driver's three letters; the lane has a line between the fast lane and the box lane, and "80".
- **Race engineer** (`src/sim/strategy.ts`): the HUD shows a pit window for the mandatory
  stop (from tyre life and laps left) and a "BOX THIS LAP" banner near the pit entry
  only when it makes sense: middle-to-end of the window, tyres >70% worn, damage >30%, or
  the wrong tyres for the weather. Never every lap.
- Logic: `src/sim/pit.ts`; lane geometry: `buildPitLane` in `src/track/track.ts`.

## Weather

- Host setting: **Dry**, **Wet**, **Rain later** (dry, then wet over 60 s starting ~45% into
  the session) or **Drying** (wet, dries from ~35%). Track wetness 0-1.
- Wetness changes tyre grip (slicks are poor in the wet, inters/wets good), disables DRS
  at 30%+, and draws a rain overlay.

## Tracks

- Tracks must be **importable from data files**, so real F1 circuits can be added
  without code changes.
- A track file should hold at least: centreline/racing surface shape, track width, start/finish
  line, starting grid slots, sector lines, DRS detection + activation zones, pit lane
  path + pit boxes + speed-limit zone, track-limit boundaries, and surface regions
  (kerbs, grass, gravel, walls).
- **We design the tracks ourselves**, based on real F1 circuits.
- Format: **JSON**. The core is a **centreline** (a list of points, smoothed into a
  spline) with a **width per point**. Everything else (kerbs, sectors, DRS zones, pit
  lane, grid slots) is placed relative to the centreline, by distance along it.
- To make tracks: the **track editor** at `/editor.html` (`npm run dev`, then open
  http://localhost:5173/editor.html). Trace over a circuit image or import GeoJSON, drag
  points, set the start point/direction, export JSON into `src/tracks/` and register it in
  `src/tracks/index.ts`. "Test drive" opens the game with `?track=custom`.
- Real circuit layouts come from **bacinger/f1-circuits** (MIT) GeoJSON, scaled to about
  0.5 (0.4 made slow corners too tight to drive). Tracks: Silverstone (3 DRS zones), Bahrain (3 DRS
  zones like the real one), Albert Park (4 DRS zones), Monaco (full scale, 13.5 m wide, 3 DRS zones,
  pits left), COTA (2 zones, pits left), Spa (2 zones, pits left), Baku (0.8 scale, 13 m wide for the
  castle section, 2 zones, pits left), Yas Marina (2 zones, pits right; no exit tunnel).
  **All 24 circuits of the 2026 calendar** are in (`src/tracks/index.ts`, calendar order;
  tests run on every one via `REAL_TRACK_IDS`). Exceptions to 0.5 scale / 21 m: Miami and
  Montreal 0.6 scale, 16.5 m (their close sections would overlap); Hungaroring 0.6 (DRS was
  worth too little on its short straights); Jeddah 16.5 m; Zandvoort and Suzuka 18.5 m;
  Shanghai 19.5 m, Monaco 13.5 m, Baku 13 m (any wider and walls reach other parts of the track). Where
  the real pit side had no room, the other side is used. Suzuka is a figure of eight: the
  two roads cross at the bridge, so each car tracks which stretch it's on
  (`Car.trackIndex`, `Track.query` hint; kept through resets and while held still), and
  cars on different stretches of the lap never collide (`onOtherStretches`: one goes over
  the bridge, the other under). Bots ignore cars on other stretches too.
  **30 circuits from earlier seasons** too (listed after the calendar in `TRACKS`): Imola, Hockenheim
  (0.6 scale, 18.5 m: its hairpin folded onto itself at 0.5), Nürburgring, Sepang, Istanbul Park,
  Portimão, Paul Ricard (the GeoJSON ran backwards; reversed to the real clockwise direction),
  Mugello, Estoril, Indianapolis (F1 road course), Magny-Cours (0.6 scale: at 0.5
  its walls reached another part of the track), Sochi, Jacarepaguá, Buenos Aires (0.6
  scale, DRS was worth too little at 0.5), Kyalami (current anticlockwise layout, 3 DRS zones),
  Watkins Glen, and four traced from OpenStreetMap (not in bacinger's data): Fuji, Valencia
  (street circuit; two short gaps in the OSM ways bridged straight), Yeongam (Korea), Buddh (India).
  Ten more traced from OpenStreetMap with `scripts/osm-circuit.ts` (finds the lap among a circuit's
  raceway ways; its GeoJSON also feeds `scripts/elevation.ts`, so these have real hills): Brands Hatch
  (GP loop), Jerez, Zolder, Donington Park (GP, Melbourne Loop), Dijon-Prenois, Jarama, Anderstorp,
  Mosport, Aida (TI Circuit) and Bahrain Outer (2020 Sakhir GP). All at **0.6 scale** (at 0.5 DRS
  was worth under 0.4 s) except Bahrain Outer (0.5); 3-4 DRS zones each on the bot's full-throttle
  runs. OSM has today's layouts: Jarama is the 3.9 km circuit, Zolder has its later chicanes. Start
  lines moved up the straight at Brands Hatch, Jerez and Anderstorp (the time trial rolling start
  needs straight road behind the line; Anderstorp's real pits are away from the start).
  Mont-Tremblant (0.6, the 1968/70 layout without the later chicane) the same way.
  **Old street and public-road layouts** are routed along OSM's roads with `scripts/osm-streets.ts`
  (the shortest drive through a list of points in lap order; see its header): **Adelaide** (1985-95
  GP layout with Rundle Road and the full Brabham Straight; OSM's own relation is the shorter
  Supercars one; 0.6), **Long Beach** (1976-81 layout reconstructed from history, as no full map was
  found: Ocean Boulevard, down Linden, Shoreline Drive, Queen's Hairpin at Chestnut Place, back on
  Seaside Way and up Pine; today's streets, so ~2.9 vs 3.25 km; the east hairpin uses today's
  infield road with its tightest corner rounded off; 0.7) and **Reims-Gueux** (1954-72 triangle:
  D27 pits, D26 bypass, the 1953 link to Muizon, back on the N31 to Thillois; the rebuilt N31
  junction makes Muizon a little shorter, 7.9 vs 8.3 km; 0.5; DRS zones set by hand, the auto ones
  covered whole 2 km straights, worth 4 s). Long Beach starts on Ocean Boulevard (the 1976-77 start;
  Shoreline Drive's curve sent the time trial rolling start off). **Detroit** (1983-88, anticlockwise:
  riverfront start, Atwater, St. Antoine, Jefferson, Beaubien, Congress, Brush, Larned under the
  building, Washington, Civic Center Drive, Atwater tunnel under Hart Plaza; the pit straight is today's
  Riverwalk, `--prefer`; the ramp to Civic Center Drive is gone, `--link`; 3.7 vs 4.0 km; 0.6, 18.5 m)
  and **Phoenix** (1991 layout: Jefferson, 1st, Jackson, 3rd, Madison to a hairpin at 7th, back on
  Jefferson, across the car park to Washington, 3rd Ave, Adams, 5th Ave; Madison east of 3rd is built
  over and linked straight; 4th Ave instead of the built-over end of 5th; 3.77 vs 3.72 km; 0.6, 18.5 m).
  Their heights come from USGS bare earth (`elevation.ts --dataset ned10m`), as SRTM saw downtown
  buildings (Detroit came out 64 m, the real range is 8 m); Long Beach too (30 m → 9 m).
  Menus list tracks **A-Z by name** (`trackChoices`).
  Import new circuits with
  `scripts/import-track.ts` (see its header).
  For DRS zones on new tracks, use the full-throttle sections from
  `npx tsx scripts/track-report.ts <id>` (start ~40 m in, end at the braking point), and
  check the "worth" figure stays in the fair band. Zones mostly follow the real circuits;
  game-only extras: Silverstone's Hamilton Straight, and Monaco's tunnel and Beau Rivage
  (its real main-straight zone alone was worth nothing).
- **Track review (Oct 2026)**: shapes match the real circuits; at half scale the share of
  the lap at full throttle (58-71%) is close to real F1, so straights were not stretched.
- Rendering is simple: grey track, red/white kerbs, green grass, beige gravel, and the
  start/finish line, DRS zone markers and pit lane drawn plainly.
- **Trackside in 3D** (`src/render3d/trackside3d.ts`, every circuit, built once): sponsor hoardings on the
  wall faces (made-up brands, one atlas texture, lit at night), catch fences in front of every grandstand,
  round gravel traps on the outside of corners and over the pit wall (alpha-tested wire, one mesh), sponsor
  footbridges over the longest straights (one, two on laps over 4.5 km), TV camera towers on scaffolding at
  corners, the paddock (race control tower, two rows of motorhomes in team colours), big screens with a live
  timing page, and spectator car parks (instanced parked cars). Plain shapes go into the scenery's merged
  mesh; the rest is 4 draw calls. Trees keep out of it all (`Trackside3d.blocked`). Measured with the boards
  instanced: Silverstone/Monaco/Spa chase view 117-120 draw calls (was 122-129), +4-7% triangles, render CPU
  ~1.3-1.4 ms a frame (same), +3 textures (~2 MB).
- **Scenery** (`src/render/scenery.ts`, game only): grandstands with a crowd on the main
  straight and outside up to 4 big braking zones, pit garages, tyre walls, tree clumps and
  lighter grass patches. Static, built once per track (~0.1-0.2 s), drawn per visible cell,
  always clear of the walls and pit lane. Keep it light: no animation.

## Cars & teams

- Each car is a **small, simple top-down shape** (rectangle/wedge with a nose and
  wheels at most). It must be small relative to the track so there's room to race
  side by side and overtake.
- Players can pick a **team** (real F1 team colours) or a **custom colour**.
  **[OPEN]** Teams, free colours, or both.
- **All cars have identical performance** (for now). Team choice is only cosmetic.
- **Liveries** (`src/render/livery.ts`): each of the 10 lobby colours is painted as a
  team-inspired scheme (e.g. papaya with anthracite sidepods, silver/black with teal),
  colours and shapes only, no names/logos/sponsors. The colour stays the player's
  identity on the minimap and name tags. Every car also has a floor edge, two-element
  front wing with endplates, sidepod inlets, halo + helmet, mirrors, tyre sidewalls in
  the compound colour, a green rear wing with DRS open and a blinking rain light in the
  wet (`src/render/drawCar.ts`). A car is only ~35 px long, so details stay bold.
- Show a name/number label above each car.

## Multiplayer

- **Online, friends only.** A player creates a lobby and shares an **invite link/code**.
  Friends open it in their browser and join. No accounts, no matchmaking.
- **No dedicated server.** The user does not want to host or pay for anything:
  - **Host-authoritative peer-to-peer**: the lobby creator's browser is the host. It
    runs the real simulation (physics, collisions, lap timing, penalties) and sends
    state to the others. Other players send only their inputs.
  - Transport: **WebRTC data channels via PeerJS** (free public PeerServer for the
    introduction only). Invite link = `?join=<6-char code>`. Nothing to deploy ourselves.
  - Clients use **prediction + interpolation** so their own car feels instant even with
    latency to the host.
  - **Ping display**: the host pings each player once a second (`HostGame.tickNet`, from the
    race loop and a lobby timer) and reads WebRTC stats to see if the link is direct or
    **relayed** (PeerJS falls back to its public TURN servers in the EU/US, which adds a lot
    of ping even between neighbours). Everyone gets everyone's numbers (`net` message):
    shown in the lobby ("42 ms · direct"), in the timing tower (orange "R 140" = relayed) and
    as your own ping top right. Green < 60 ms, yellow < 120, red above.
  - **Two channels per player** (`src/net/peer.ts`): PeerJS's reliable one for the lobby, start,
    timing and events, and a **fast** one (a negotiated RTCDataChannel, id 100, unordered, never
    resent; `Connection.sendFast`) for snapshots, inputs and pings, so one lost packet doesn't hold
    up everything after it. Inputs are packed (`packInput`, ~20 bytes) and each packet repeats the
    last 8 unacknowledged ones; the host ignores ones it has seen. Clients drop snapshots older
    than the last. Snapshot numbers are rounded (mm). The host drains an input backlog that
    persists (queue never under 2 for 60 steps) so a player's car doesn't lag behind their keys.
    `LoopbackNetwork` can drop and reorder fast messages for tests.
  - Caveat: some strict networks block P2P without a TURN relay. Acceptable for a
    friends game; could add a free TURN option later if needed.
- The game itself is static files, deployable free to **GitHub Pages** (or similar).
- If the host leaves, the race ends (host migration is out of scope for now). A client
  who disconnects mid-race is retired (DNF).
- **Spectating** (`src/app/spectate.ts`, `GameScreen.updateSpectating`): someone who joins
  after the weekend has started gets the track and every car straight away and watches
  (they're in the lobby, so they race in the next weekend; only a full lobby turns people
  away). Drivers also spectate while waiting for their qualifying run, once it's done,
  and once they've finished the race. **← / →** (or A / D) switch between the cars out on
  track (everyone, if nobody is); the camera and HUD (speed, tyres, DRS, timing) follow
  that car, with a "SPECTATING name" banner. If the watched car parks, the view moves on.
- **Max 10 players** per race, bots included.
- **Bots** (`src/sim/ai/`): the host adds them in the lobby (Easy / Medium / Hard), or uses
  "Race against bots" on the welcome screen (offline, starts with 5 bots). They follow a
  minimum-curvature racing line with a planned speed profile (pace: Easy 74%, Medium 86%,
  Hard 95% of grip in the F1; cars on the tyre model have their own, `TyreDynamics.botPace`: GT3 66/81/95%,
  Hypercar 70/84/100%, drift 68/80/95%, as near the limit they stop getting faster and Medium drove like Hard;
  every class has Easy ~10% and Medium ~3-5% off Hard, checked by `npx tsx scripts/bot-skill.ts` and
  `botSkill.test.ts`; Hard and Medium clean on all 60 tracks in every class). In those cars bots also
  feed the throttle in (`feed`), backing off when the rears spin up or slide (`Car.rearSlip`) before TC has to cut, follow by braking distance (as close as they could still stop from, so equal cars race
  within DRS range), keep safe gaps (measured directly, not just along the track, so hairpins work), overtake
  when there is room (never starting a pass once braking for a corner: no dive-bombs),
  never box from the grid, never steer towards a car alongside (more room the faster they're
  closing sideways) or move across in front of a car close behind, defend with **one move
  per straight** (Medium/Hard only, made early, covering the inside of the next braking
  corner, held until braking), hold their grid column
  for 4 s at the start, use DRS/ERS, pit using the race engineer, change to wets in the
  rain, reverse out if stuck, and press R if still stuck after 8 s. Bots run only on the host. `src/sim/bot.ts` is a
  simpler driver used by older tests.
- Dev server only: `window.f1game` is the running game (any mode; `f1game.driver.world()`),
  and the offline/host race is `window.f1host` in the browser console (e.g.
  `f1host.session.world.racers[2].car.retired = true` to trigger the safety car).
- Code: `src/net/` — `host.ts` (lobby + authoritative session, snapshots 20 Hz,
  timing/standings 4 Hz), `client.ts` (mirror world, own-car prediction + reconciliation,
  interpolation 100 ms behind for other cars), `protocol.ts`, `peer.ts` (PeerJS),
  `transport.ts` (interfaces + in-memory `LoopbackNetwork` used by tests).
- The game loop keeps simulating in background tabs (a worker timer), because the host's
  browser runs the race for everyone.
- Session flow (qualifying → grid → lights → race → finished): `src/sim/session.ts`.
- **Deploy**: `.github/workflows/deploy.yml` builds and publishes to GitHub Pages on
  every push to main, once Pages is enabled (Settings → Pages → Source: GitHub Actions).

## Tech stack

- **TypeScript**, running in the browser.
- **HTML5 Canvas 2D** for rendering (flat shapes; no game engine needed).
- **Vite** for dev server + build.
- **Custom top-down car physics** (our own grip model), hand-rolled collisions.
- Networking: WebRTC via PeerJS (see Multiplayer).
- **Fixed-timestep simulation at 120 Hz**, kept separate from rendering, so the host
  simulation stays deterministic and clients can predict their own car.
- Godot was considered and rejected: the visuals don't need an engine, and a browser
  invite link is easiest with plain web tech.

## HUD (keep it minimal)

Speed, gear (optional), current position, lap X/Y, current/last/best lap time, gap to
car ahead/behind, tyre compound + wear, DRS available/active indicator, a small
minimap/timing tower, and penalty notices.

## Out of scope (for now)

- Detailed graphics, animations, 3D, cinematic cameras. (Simple flat liveries are in.)
- Full simulation-level physics (tyre temperature, setups, etc.) unless added later.
- Career mode, championships. Possible later additions.

## Testing

- `npm test` runs Vitest. Keep game rules (timing, physics behaviour) covered by tests,
  especially anything the host will rely on in multiplayer.

## Git workflow

- Remote: `origin` → https://github.com/eck123main/car (GitHub).
- **Commit often**: one commit per small, working change. Push to GitHub after each
  commit.
- Commit messages: short, plain, imperative, e.g. `Add car steering`, `Fix lap timer
  reset`. No long descriptions needed.
- Don't commit broken builds to `main`. Use a feature branch for bigger or experimental
  work and merge it when it works.
- Keep `node_modules/`, build output (`dist/`) and editor files out of git via
  `.gitignore`.

## Build order (status)

1. ✅ Single-player car driving.
2. ✅ Track JSON format + loader, track editor, Silverstone.
3. ✅ Lap timing, sectors, track limits.
4. ✅ Tyres, wear, ERS, DRS, slipstream.
5. ✅ Pit lane + pit stops + tyre choice.
6. ✅ Multiplayer: welcome screen, lobby, host settings, synced race.
7. ✅ Qualifying → grid → start lights → race → results.
8. ✅ Weather, collision penalties, car-to-car damage.

Possible next: more real circuits, safety car, per-part/visual damage, bots, rebindable
keys, TURN relay for strict networks, tuning top speed vs. the half-size tracks.
